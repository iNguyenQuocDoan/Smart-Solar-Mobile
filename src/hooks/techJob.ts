import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'
import { keys } from '@/hooks/queries'
import { isStaleRevisionError } from '@/lib/api/errors'
import {
  onsiteSurveyService,
  productService,
  techContractService,
  techInstallmentService,
  techPackageOrderService,
  techPackagePaymentService,
  techQuotationService,
  techScheduleService,
} from '@/lib/api/services'
import type {
  CashConfirmRequest,
  InstallationScheduleRequest,
  InstallmentPaymentView,
  OnSiteDecision,
  OnSiteSurveyRequest,
  OnSiteSurveyView,
  PackagePaymentView,
  QuotationView,
  TechnicianPackageOrderRequest,
} from '@/lib/api/types'
import { paymentPollMs } from '@/lib/packages/rules'
import { CASH_POLL_MS, installmentPollMs, pollWithBackoff } from '@/lib/payment/rules'
import { ownAttachmentChanged, surveyUploads } from '@/lib/onsiteSurvey/surveyUpload'
import type { UploadSource } from '@/lib/onsiteSurvey/uploadQueue'

// Hook của luồng làm việc tại công trình: khảo sát, ảnh, báo giá, thu tiền. Cùng kiểu với hooks/queries.ts

export const techJobKeys = {
  survey: (appointmentId: string) => ['onsite-survey', appointmentId] as const,
  attachmentUrl: (appointmentId: string, attachmentId: string) =>
    ['onsite-survey', appointmentId, 'attachment-url', attachmentId] as const,
  catalog: ['products', 'catalog'] as const,
  quotations: (surveyRequestId: string) => ['technician-quotations', surveyRequestId] as const,
  allQuotations: ['technician-quotations'] as const,
  installment: (contractId: string, sequence: number) => ['technician-installment', contractId, sequence] as const,
  contract: (contractId: string) => ['technician-contract', contractId] as const,
  packagePayments: (projectId: string) => ['technician-package-payments', projectId] as const,
  packagePayment: (projectId: string, attemptId: string) =>
    ['technician-package-payments', projectId, attemptId] as const,
  panelCoverage: (projectId: string) => ['technician-panel-coverage', projectId] as const,
  signatureSets: (contractId: string) => ['technician-contract', contractId, 'signature-sets'] as const,
  schedules: (contractId: string) => ['technician-contract', contractId, 'installation-schedules'] as const,
  availability: (contractId: string, from: string, to: string, days: number) =>
    ['technician-installation-availability', contractId, from, to, days] as const,
}

/** Biên bản của lịch đã nhận; null khi chưa bắt đầu hay lưu lần nào */
export function useOnsiteSurvey(appointmentId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: techJobKeys.survey(appointmentId),
    queryFn: () => onsiteSurveyService.get(appointmentId),
    enabled: enabled && Boolean(appointmentId),
  })
}

/** Danh mục để chọn vật tư và dòng báo giá. Ít đổi trong một buổi khảo sát nên giữ 5 phút */
export function useCatalog() {
  return useQuery({ queryKey: techJobKeys.catalog, queryFn: productService.catalog, staleTime: 5 * 60_000 })
}

// Mọi lệnh ghi trả lại cả biên bản: đặt thẳng vào cache. Biên bản đã đổi ở nơi khác (revision cũ) thì tải lại;
// màn hình báo người dùng và giữ phần đang nhập, không gửi lại lệnh cũ
function useSurveyMutation<TVars>(
  appointmentId: string,
  mutationFn: (vars: TVars) => Promise<OnSiteSurveyView>,
  { refreshJob = false, ownAttachment = false }: { refreshJob?: boolean; ownAttachment?: boolean } = {},
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    // Thêm / xoá ảnh tăng `revision`: báo màn đang sửa số đo để nâng `revision` gốc theo
    onSuccess: (view) =>
      ownAttachment ? ownAttachmentChanged(view) : client.setQueryData(techJobKeys.survey(appointmentId), view),
    onError: (error) => {
      if (isStaleRevisionError(error)) void client.invalidateQueries({ queryKey: techJobKeys.survey(appointmentId) })
    },
    // Bắt đầu / hoàn thành đổi trạng thái lịch hẹn nên tải lại việc của kỹ thuật viên
    onSettled: refreshJob
      ? () => {
          void client.invalidateQueries({ queryKey: keys.techJobs })
          void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
        }
      : undefined,
  })
}

export function useStartSurvey(appointmentId: string) {
  return useSurveyMutation<void>(appointmentId, () => onsiteSurveyService.start(appointmentId), { refreshJob: true })
}

export function useSaveSurvey(appointmentId: string) {
  return useSurveyMutation<OnSiteSurveyRequest>(appointmentId, (body) => onsiteSurveyService.save(appointmentId, body))
}

export function useCompleteSurvey(appointmentId: string) {
  return useSurveyMutation<number>(appointmentId, (revision) => onsiteSurveyService.complete(appointmentId, revision), {
    refreshJob: true,
  })
}

/** Bổ sung biên bản đã hoàn thành: tạo phiên bản mới, backend kết luận lại khả năng lắp đặt */
export function useAmendSurvey(appointmentId: string) {
  return useSurveyMutation<{ revision: number; reason: string; changes: OnSiteSurveyRequest }>(
    appointmentId,
    (body) => onsiteSurveyService.amend(appointmentId, body),
    { refreshJob: true },
  )
}

export function useRemoveSurveyFile(appointmentId: string) {
  return useSurveyMutation<string>(
    appointmentId,
    (attachmentId) => onsiteSurveyService.removeAttachment(appointmentId, attachmentId),
    { ownAttachment: true },
  )
}

/** Link xem ảnh / tài liệu (ký sẵn, có hạn). Giữ tới gần lúc hết hạn rồi xin lại */
export function useAttachmentUrl(appointmentId: string, attachmentId: string) {
  return useQuery({
    queryKey: techJobKeys.attachmentUrl(appointmentId, attachmentId),
    queryFn: () => onsiteSurveyService.attachmentUrl(appointmentId, attachmentId),
    staleTime: (query) => {
      const expiresAt = Date.parse(query.state.data?.expiresAt ?? '')
      return Number.isNaN(expiresAt) ? 60_000 : Math.max(0, expiresAt - Date.now() - 60_000)
    },
  })
}

/** Tệp đang chờ, đang tải hoặc lỗi của một biên bản. Hàng đợi nằm ngoài màn nên chuyển phần hay rời màn vẫn tải tiếp */
export function useSurveyUploads(appointmentId: string) {
  const all = useSyncExternalStore(surveyUploads.subscribe, surveyUploads.getSnapshot)
  const items = useMemo(() => all.filter((item) => item.appointmentId === appointmentId), [all, appointmentId])
  return useMemo(
    () => ({
      items,
      add: (category: string, sources: UploadSource[]) => surveyUploads.add(appointmentId, category, sources),
      retry: surveyUploads.retry,
      discard: surveyUploads.discard,
    }),
    [items, appointmentId],
  )
}

export type SurveyUploads = ReturnType<typeof useSurveyUploads>

// ---------- Báo giá lắp đặt ----------
// Lệnh ghi thành công thì thay ngay bản đó trong danh sách; xong (kể cả lỗi 409 vì bản vừa đổi ở nơi khác) thì tải lại để lệnh
// sau luôn dùng `revision` mới nhất. Không tự gửi lại lệnh cũ. Như hooks/useTechnicianQuotations.ts của web

/** Mọi bản báo giá của yêu cầu mình đã khảo sát */
export function useTechQuotations(surveyRequestId: string | undefined, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: techJobKeys.quotations(surveyRequestId ?? ''),
    queryFn: () => techQuotationService.list(surveyRequestId!),
    enabled: enabled && Boolean(surveyRequestId),
  })
}

/** Khoá chung của mọi lệnh ghi giỏ: lệnh sau cần `revision` do lệnh trước trả về, nên các nút ghi khoá khi đang ghi */
const CART_WRITE_KEY = ['technician-cart-write'] as const

/** Đang có lệnh ghi báo giá nào chạy (dòng hàng, gói, chốt, ghi quyết định) */
export function useCartWriting() {
  return useIsMutating({ mutationKey: CART_WRITE_KEY }) > 0
}

function useCartWrite<V>(write: (vars: V) => Promise<QuotationView>) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: CART_WRITE_KEY,
    mutationFn: write,
    onSuccess: (view) =>
      client.setQueryData<QuotationView[]>(techJobKeys.quotations(view.surveyRequestId), (list) =>
        list?.some((q) => q.quotationId === view.quotationId)
          ? list.map((q) => (q.quotationId === view.quotationId ? view : q))
          : [...(list ?? []), view],
      ),
    onSettled: () => client.invalidateQueries({ queryKey: techJobKeys.allQuotations }),
  })
}

export function useCreateCart() {
  return useCartWrite((surveyRequestId: string) => techQuotationService.createCart(surveyRequestId))
}

type LineVars = { quotationId: string; revision: number }

export function useAddCartLine() {
  return useCartWrite(
    ({ quotationId, revision, productId, quantity }: LineVars & { productId: string; quantity: number }) =>
      techQuotationService.addLine(quotationId, revision, productId, quantity),
  )
}

export function useUpdateCartLine() {
  return useCartWrite(({ quotationId, revision, lineId, quantity }: LineVars & { lineId: string; quantity: number }) =>
    techQuotationService.updateLine(quotationId, lineId, revision, quantity),
  )
}

export function useRemoveCartLine() {
  return useCartWrite(({ quotationId, revision, lineId }: LineVars & { lineId: string }) =>
    techQuotationService.removeLine(quotationId, lineId, revision),
  )
}

export function useRemoveCartPackage() {
  return useCartWrite(({ quotationId, revision, kind }: LineVars & { kind: string }) =>
    techQuotationService.removeServicePackage(quotationId, kind, revision),
  )
}

export function useIssueCart() {
  return useCartWrite(({ quotationId, revision }: LineVars) => techQuotationService.issue(quotationId, revision))
}

export function useReviseCart() {
  return useCartWrite((quotationId: string) => techQuotationService.revise(quotationId))
}

/** Khách đồng ý thì backend lập (hoặc trả lại) đúng một hợp đồng 30/70; khách đổi ý trước khi trả 30% thì hợp đồng đó bị huỷ */
export function useOnSiteDecision() {
  return useCartWrite(
    ({ quotationId, revision, decision, note }: LineVars & { decision: OnSiteDecision; note: string | null }) =>
      techQuotationService.decide(quotationId, decision, revision, note),
  )
}

// ---------- Thu từng khoản của hợp đồng 30/70 ----------
// Như hooks/usePaymentPlan.ts của web. Mở / huỷ / xác nhận tiền mặt bị giới hạn số lần nên chỉ gọi khi bấm, không tự gửi lại

/**
 * Trạng thái thanh toán một khoản. `poll`: hỏi lại khi khách đang quét mã (4 giây) hoặc chờ tiền mặt (1 phút); bị giới hạn số lần
 * thì giãn theo Retry-After. Chỉ màn thu tiền hỏi lại, các nơi khác chỉ đọc một lần (tín hiệu realtime cũng làm tải lại)
 */
export function useInstallmentPayment(
  contractId: string | null | undefined,
  sequence: number,
  { enabled = true, poll = false }: { enabled?: boolean; poll?: boolean } = {},
) {
  return useQuery({
    queryKey: techJobKeys.installment(contractId ?? '', sequence),
    queryFn: () => techInstallmentService.get(contractId!, sequence),
    enabled: enabled && Boolean(contractId),
    refetchInterval: poll ? (query) => pollWithBackoff(installmentPollMs(query.state.data), query.state.error) : false,
  })
}

/**
 * Lệnh ghi trả lại cả khoản: đặt thẳng vào cache; xong thì tải lại khoản, báo giá (trạng thái đồng ý / đổi ý phụ thuộc khoản) và hợp
 * đồng (giai đoạn của kế hoạch 30/70, lịch thi công đổi theo khoản)
 */
function useInstallmentWrite<V extends { contractId: string; sequence: number }>(
  write: (vars: V) => Promise<InstallmentPaymentView>,
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData(techJobKeys.installment(view.contractId, view.sequence), view),
    onSettled: (_data, _error, vars) =>
      Promise.all([
        client.invalidateQueries({ queryKey: techJobKeys.installment(vars.contractId, vars.sequence) }),
        client.invalidateQueries({ queryKey: techJobKeys.allQuotations }),
        client.invalidateQueries({ queryKey: techJobKeys.contract(vars.contractId) }),
      ]),
  })
}

type InstallmentVars = { contractId: string; sequence: number }

export function useStartInstallment() {
  return useInstallmentWrite(({ contractId, sequence, method }: InstallmentVars & { method: 'ONLINE' | 'CASH' }) =>
    techInstallmentService.start(contractId, sequence, method),
  )
}

export function useCancelInstallment() {
  return useInstallmentWrite(({ contractId, sequence }: InstallmentVars) =>
    techInstallmentService.cancel(contractId, sequence),
  )
}

/** Xác nhận đã nhận tiền mặt của lần đang mở (Business V4): khoản thành đã trả ngay */
export function useConfirmInstallmentCash() {
  return useInstallmentWrite(({ contractId, sequence, body }: InstallmentVars & { body: CashConfirmRequest }) =>
    techInstallmentService.confirmCash(contractId, sequence, body),
  )
}

// ---------- Hợp đồng giấy đã ký ----------

/** Hợp đồng (trạng thái, đã nhận 30% chưa, lần tải trang ký đang dùng) */
export function useContract(contractId: string | null | undefined, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: techJobKeys.contract(contractId ?? ''),
    queryFn: () => techContractService.get(contractId!),
    enabled: enabled && Boolean(contractId),
  })
}

/** Mọi lần tải trang hợp đồng giấy */
export function useSignatureSets(
  contractId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: techJobKeys.signatureSets(contractId ?? ''),
    queryFn: () => techContractService.signatureSets(contractId!),
    enabled: enabled && Boolean(contractId),
  })
}

/**
 * Lệnh ghi trên một hợp đồng (số trang, gắn trang, chốt, ghi / huỷ lịch): xong thì tải lại mọi thứ dưới khoá của hợp đồng (hợp
 * đồng, các lần tải trang, lịch thi công), vì chốt hợp đồng giấy đổi trạng thái hợp đồng và tự xác nhận lịch
 */
function useContractWrite<V extends { contractId: string }, R>(write: (vars: V) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSettled: (_data, _error, vars) => client.invalidateQueries({ queryKey: techJobKeys.contract(vars.contractId) }),
  })
}

export function useStartSignature() {
  return useContractWrite(
    ({
      contractId,
      body,
    }: {
      contractId: string
      body: { expectedPageCount: number; signedOn: string | null; note: string | null }
    }) => techContractService.startSignature(contractId, body),
  )
}

export function usePutSignedPage() {
  return useContractWrite(
    ({ contractId, pageNumber, fileId }: { contractId: string; pageNumber: number; fileId: string }) =>
      techContractService.putPage(contractId, pageNumber, fileId),
  )
}

export function useFinalizeSignature() {
  return useContractWrite(({ contractId, expectedRevision }: { contractId: string; expectedRevision: number }) =>
    techContractService.finalize(contractId, expectedRevision),
  )
}

// ---------- Lịch thi công ----------
// Lịch nằm dưới khoá của hợp đồng: ghi lịch, chốt hợp đồng giấy (tự xác nhận lịch) đều tải lại cùng lúc

/** Lịch sử lịch thi công của hợp đồng, mới nhất trước */
export function useContractSchedules(
  contractId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: techJobKeys.schedules(contractId ?? ''),
    queryFn: () => techScheduleService.list(contractId!),
    enabled: enabled && Boolean(contractId),
  })
}

/** Khung trống của mình; chỉ hỏi khi bấm "Xem khung trống" (backend giới hạn 15 lần / phút), không tự hỏi lại */
export function useScheduleAvailability(
  contractId: string,
  args: { from: string; to: string; durationDays: number } | null,
) {
  return useQuery({
    queryKey: techJobKeys.availability(contractId, args?.from ?? '', args?.to ?? '', args?.durationDays ?? 0),
    queryFn: () => techScheduleService.availability(contractId, args!.from, args!.to, args!.durationDays),
    enabled: args !== null,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function useProposeSchedule() {
  return useContractWrite(({ contractId, body }: { contractId: string; body: InstallationScheduleRequest }) =>
    techScheduleService.propose(contractId, body),
  )
}

export function useCancelSchedule() {
  return useContractWrite(({ scheduleId, reason }: { contractId: string; scheduleId: string; reason: string }) =>
    techScheduleService.cancel(scheduleId, reason),
  )
}

/**
 * Đơn gói khách chọn trả tiền mặt của một công trình, đang chờ kỹ thuật viên xác nhận (Business V4). Còn đơn chờ thì hỏi lại mỗi phút
 * (realtime cũng báo tải lại); kỹ thuật viên không phụ trách công trình nhận 404
 */
export function usePackagePayments(
  projectId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: techJobKeys.packagePayments(projectId ?? ''),
    queryFn: () => techPackagePaymentService.list(projectId!),
    enabled: enabled && Boolean(projectId),
    refetchInterval: (query) => (query.state.data?.length ? pollWithBackoff(CASH_POLL_MS, query.state.error) : false),
  })
}

/** Tấm pin của công trình và gói theo tấm pin đang bán, để kỹ thuật viên đặt gói hộ khách; đọc mới mỗi lần mở */
export function useTechPanelCoverage(
  projectId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: techJobKeys.panelCoverage(projectId ?? ''),
    queryFn: () => techPackageOrderService.panelCoverage(projectId!),
    enabled: enabled && Boolean(projectId),
    staleTime: 0,
  })
}

/** Kỹ thuật viên đặt gói hộ khách: chỉ tạo đơn chờ trả; xong (hay lỗi) thì tải lại tấm pin và đơn tiền mặt chờ xác nhận */
export function useTechPackageOrder(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: TechnicianPackageOrderRequest) => techPackageOrderService.order(projectId, body),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: techJobKeys.panelCoverage(projectId) }),
        client.invalidateQueries({ queryKey: techJobKeys.packagePayments(projectId) }),
      ]),
  })
}

/** Một đơn gói kỹ thuật viên vừa đặt: hỏi lại khi link PayOS còn mở; chỉ coi là đã trả khi backend báo PAID */
export function useTechPackageOrderPayment(projectId: string, attemptId: string | null | undefined) {
  return useQuery({
    queryKey: techJobKeys.packagePayment(projectId, attemptId ?? ''),
    queryFn: () => techPackagePaymentService.get(projectId, attemptId!),
    enabled: Boolean(projectId && attemptId),
    staleTime: 0,
    refetchInterval: (q) => pollWithBackoff(paymentPollMs(q.state.data?.payment), q.state.error),
  })
}

/** Xác nhận đã nhận tiền mặt của một đơn gói; xong (hay lỗi) thì tải lại danh sách đơn chờ */
export function useConfirmPackageCash(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ attemptId, body }: { attemptId: string; body: CashConfirmRequest }): Promise<PackagePaymentView> =>
      techPackagePaymentService.confirmCash(projectId, attemptId, body),
    onSettled: () => client.invalidateQueries({ queryKey: techJobKeys.packagePayments(projectId) }),
  })
}
