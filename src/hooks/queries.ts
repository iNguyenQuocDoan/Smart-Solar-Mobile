import {
  skipToken,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import {
  assessmentService,
  customerService,
  installationService,
  notificationService,
  techInstallationService,
  visitService,
  repairQuotationService,
  serviceRequestService,
  productService,
  technicianService,
} from '@/lib/api/services'
import type {
  ContractedEquipment,
  AfterSalesVisit,
  ServiceRequest,
  CustomerDispatch,
  CustomerNotification,
  CustomerAcceptanceRequest,
  CustomerProject,
  CustomerProposal,
  CustomerRequest,
  InstallationProject,
  PreferredWindow,
  ProjectHandover,
} from '@/lib/api/types'
import { ONLINE_POLL_MS, installmentPollMs, pollWithBackoff } from '@/lib/payment/rules'
import { paymentState } from '@/lib/serviceQuotation'
import { canBook, isActiveDispatch } from '@/lib/status'

export const keys = {
  customerRequests: ['customer-requests'] as const,
  customerRequest: (id: string) => ['customer-requests', id] as const,
  dispatch: (id: string) => ['customer-requests', id, 'dispatch'] as const,
  mySites: ['assessment', 'sites'] as const,
  myDrafts: ['assessment', 'drafts'] as const,
  slots: (siteId: string, date: string) => ['survey-slots', siteId, date] as const,
  /** Gốc chung của việc chờ nhận, việc của tôi và lịch ngày */
  techJobs: ['technician-jobs'] as const,
  techMine: ['technician-jobs', 'mine'] as const,
  techOpen: ['technician-jobs', 'open'] as const,
  schedule: (date: string) => ['technician-jobs', 'schedule', date] as const,
  techJob: (id: string) => ['technician-job', id] as const,
  installations: ['technician-installations'] as const,
  installation: (id: string) => ['technician-installations', id] as const,
  contracted: (id: string) => ['technician-installations', id, 'contracted'] as const,
  visits: ['technician-visits'] as const,
  visit: (id: string) => ['technician-visits', id] as const,
  pickups: (visitId: string) => ['technician-visits', visitId, 'pickups'] as const,
  visitWarranty: (visitId: string) => ['technician-visits', visitId, 'warranty'] as const,
  damagedDevices: (visitId: string) => ['technician-visits', visitId, 'damaged-devices'] as const,
  repairPayment: (visitId: string, quotationId: string) =>
    ['technician-visits', visitId, 'quotation-payment', quotationId] as const,
  /** Yêu cầu kèm dòng báo giá, từ câu trả lời của lệnh ghi gần nhất: kỹ thuật viên không có đường đọc riêng */
  repairRequest: (requestId: string) => ['technician-repair-request', requestId] as const,
  serviceRequests: ['service-requests'] as const,
  serviceRequest: (id: string) => ['service-requests', id] as const,
  repairWarranties: (id: string) => ['service-requests', id, 'repair-warranties'] as const,
  warranty: (projectId: string) => ['warranty', projectId] as const,
  products: (search: string) => ['products', search] as const,
  product: (id: string) => ['products', 'detail', id] as const,
  communes: ['communes', '79'] as const,
  notifications: ['customer-notifications'] as const,
  projects: ['customer-projects'] as const,
  project: (id: string) => ['customer-projects', id, 'detail'] as const,
  handover: (id: string) => ['customer-projects', id, 'handover'] as const,
  energy: (id: string) => ['customer-projects', id, 'energy'] as const,
}

/** Danh mục phường, xã ít đổi nên tải một lần mỗi lần mở app */
export function useHcmCommunes() {
  return useQuery({
    queryKey: keys.communes,
    queryFn: assessmentService.listCommunes,
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

/** Tự tải lại để số đỏ trên tab cập nhật khi kỹ thuật viên nhận lịch hay lịch đổi */
export function useCustomerRequests() {
  return useQuery({ queryKey: keys.customerRequests, queryFn: customerService.listRequests, refetchInterval: 60_000 })
}

export function useCustomerRequest(id: string) {
  return useQuery({
    queryKey: keys.customerRequest(id),
    queryFn: () => customerService.getRequest(id),
    enabled: Boolean(id),
  })
}

export function useSurveySlots(siteId: string, date: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.slots(siteId, date),
    queryFn: () => customerService.getSlots(siteId, date),
    enabled,
  })
}

export function useBookingMutation(id: string, mode: 'book' | 'reschedule') {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ startsAt, note }: { startsAt: string; note: string }) =>
      mode === 'book' ? customerService.book(id, startsAt, note) : customerService.reschedule(id, startsAt, note),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.customerRequests }),
        client.invalidateQueries({ queryKey: keys.customerRequest(id) }),
      ])
    },
  })
}

export function useCancelBooking(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => customerService.cancel(id),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.customerRequests }),
        client.invalidateQueries({ queryKey: keys.customerRequest(id) }),
      ])
    },
  })
}

export function useWithdrawRequest(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => customerService.withdraw(id),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.customerRequests }),
        client.invalidateQueries({ queryKey: keys.customerRequest(id) }),
      ])
    },
  })
}

/**
 * Địa điểm và bản nháp lưu trên tài khoản, để mở tiếp việc làm ở máy khác. Màn đánh giá tạo địa điểm, bản nháp
 * mà không qua cache nên mỗi lần hiện danh sách đều tải lại
 */
export function useMySites(enabled: boolean) {
  return useQuery({ queryKey: keys.mySites, queryFn: assessmentService.listSites, enabled, staleTime: 0 })
}

export function useMyDrafts(enabled: boolean) {
  return useQuery({ queryKey: keys.myDrafts, queryFn: assessmentService.listDrafts, enabled, staleTime: 0 })
}

/** Chưa có hay đã xong thì không tự tải lại; đang chờ nhân viên hoặc chờ khách trả lời (đề xuất có hạn) thì mỗi phút */
const dispatchRefetch = (query: { state: { data?: CustomerDispatch | null } }) =>
  isActiveDispatch(query.state.data?.status) ? 60_000 : false

/** Yêu cầu xếp kỹ thuật viên của khách, cùng cache với danh sách */
export function useCustomerDispatch(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.dispatch(id),
    queryFn: () => customerService.getDispatch(id),
    enabled: Boolean(id) && enabled,
    refetchInterval: dispatchRefetch,
  })
}

// Hàm cố định để useQueries chỉ dựng lại Map khi dữ liệu đổi
function byRequest(results: UseQueryResult<CustomerDispatch | null>[]) {
  const dispatches = new Map<string, CustomerDispatch>()
  for (const r of results) if (r.data) dispatches.set(r.data.surveyRequestId, r.data)
  return { dispatches, pending: results.some((r) => r.isPending) }
}

/**
 * Yêu cầu xếp kỹ thuật viên của các yêu cầu chưa có lịch, cho danh sách và số đỏ (danh sách chưa có trạng thái này).
 * Tab và màn danh sách dùng chung khoá nên mỗi yêu cầu chỉ một lệnh; kết quả giữ 5 phút để chuyển tab không hỏi lại.
 * Thao tác điều phối tự tải lại khoá này. shortcut: vẫn mỗi yêu cầu một lệnh vì backend chưa có API gộp
 */
export function useCustomerDispatches(requests: CustomerRequest[] | undefined) {
  return useQueries({
    queries: (requests ?? []).filter(canBook).map((r) => ({
      queryKey: keys.dispatch(r.surveyRequestId),
      queryFn: () => customerService.getDispatch(r.surveyRequestId),
      staleTime: 5 * 60_000,
      refetchInterval: dispatchRefetch,
    })),
    combine: byRequest,
  })
}

/** Mọi thao tác điều phối (kể cả lỗi) tải lại yêu cầu vì nhân viên cũng đang sửa */
function useDispatchMutation<Vars>(id: string, action: (vars: Vars) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: action,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.customerRequests }),
        client.invalidateQueries({ queryKey: keys.customerRequest(id) }),
      ])
    },
  })
}

export function useCreateDispatch(id: string) {
  return useDispatchMutation(id, ({ windows, note }: { windows: PreferredWindow[]; note: string }) =>
    customerService.createDispatch(id, windows, note),
  )
}

export function useAnswerProposal(id: string) {
  return useDispatchMutation(id, ({ proposal, accept }: { proposal: CustomerProposal; accept: boolean }) =>
    accept
      ? customerService.acceptProposal(id, proposal.proposalId, proposal.revision)
      : customerService.declineProposal(id, proposal.proposalId, proposal.revision),
  )
}

export function useCancelDispatch(id: string) {
  return useDispatchMutation(id, () => customerService.cancelDispatch(id))
}

/** Lịch mới khách đặt hiện ra mà không cần kéo xuống tải lại */
const JOBS_REFRESH_MS = 60_000

export function useTechJobs() {
  return useQuery({
    queryKey: keys.techMine,
    queryFn: technicianService.listAppointments,
    refetchInterval: JOBS_REFRESH_MS,
  })
}

export function useOpenJobs() {
  return useQuery({ queryKey: keys.techOpen, queryFn: technicianService.listOpen, refetchInterval: JOBS_REFRESH_MS })
}

export function useTechJob(id: string) {
  return useQuery({
    queryKey: keys.techJob(id),
    queryFn: () => technicianService.getAppointment(id),
    enabled: Boolean(id),
  })
}

// Nhận hay trả việc đều đổi cả việc chờ nhận, việc của tôi và lịch ngày. Chi tiết việc vừa trả không tải lại vì đã hết quyền xem
function useRefreshTechJobs() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: keys.techJobs })
}

export function useAcceptJob() {
  const refresh = useRefreshTechJobs()
  return useMutation({
    mutationFn: ({ id, revision }: { id: string; revision: number }) => technicianService.accept(id, revision),
    onSettled: refresh,
  })
}

export function useReleaseJob(id: string) {
  const refresh = useRefreshTechJobs()
  return useMutation({ mutationFn: (reason: string) => technicianService.release(id, reason), onSettled: refresh })
}

export function useTechSchedule(date: string) {
  return useQuery({ queryKey: keys.schedule(date), queryFn: () => technicianService.schedule(date) })
}

export function useProducts(search: string) {
  return useQuery({ queryKey: keys.products(search), queryFn: () => productService.list(search) })
}

export function useProduct(id: string) {
  return useQuery({ queryKey: keys.product(id), queryFn: () => productService.get(id), enabled: Boolean(id) })
}

export function useMyProjects() {
  return useQuery({ queryKey: keys.projects, queryFn: installationService.listProjects })
}

/** Một công trình của khách; trong lúc tải thì hiện tạm bản đã có trong danh sách */
export function useMyProject(id: string) {
  const client = useQueryClient()
  return useQuery({
    queryKey: keys.project(id),
    queryFn: () => installationService.getProject(id),
    enabled: Boolean(id),
    placeholderData: () => client.getQueryData<CustomerProject[]>(keys.projects)?.find((p) => p.projectId === id),
  })
}

/**
 * Khách nghiệm thu lượt đang chờ. Backend trả công trình mới; nghiệm thu xong thì hợp đồng (khoản 70%), bảo hành, thông báo đều đổi
 * nên tải lại mọi dữ liệu của khách
 */
export function useDecideAcceptance(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: CustomerAcceptanceRequest) => installationService.decideAcceptance(id, body),
    onSuccess: (project) => {
      client.setQueryData(keys.project(id), project)
      void client.invalidateQueries({ queryKey: keys.projects })
      void client.invalidateQueries({ queryKey: keys.warranty(id) })
      void client.invalidateQueries({ queryKey: keys.notifications })
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'customer' })
    },
  })
}

/** Biên bản bàn giao của một công trình, chỉ khi đã bàn giao */
export function useHandover(project: CustomerProject | undefined) {
  return useQuery({
    queryKey: keys.handover(project?.projectId ?? ''),
    queryFn: () => installationService.getHandover(project?.projectId ?? ''),
    enabled: project?.status === 'COMPLETED',
  })
}

/** Biên bản bàn giao của mọi công trình đã bàn giao, theo mã công trình */
export function useHandovers(projects: CustomerProject[] | undefined) {
  const done = (projects ?? []).filter((p) => p.status === 'COMPLETED')
  return useQueries({
    queries: done.map((p) => ({
      queryKey: keys.handover(p.projectId),
      queryFn: () => installationService.getHandover(p.projectId),
    })),
    combine: (results) => ({
      handovers: new Map(
        results.flatMap((r) => (r.data ? [[r.data.projectId, r.data] as [string, ProjectHandover]] : [])),
      ),
      pending: results.some((r) => r.isPending),
      error: results.find((r) => r.error)?.error ?? null,
    }),
  })
}

/**
 * Sản lượng dự kiến (mô phỏng) và khối `measured` của thiết bị đo. Thiết bị có thể được gắn trước khi bàn giao nên tải cho mọi
 * công trình chưa huỷ
 */
export function useEnergy(project: CustomerProject) {
  return useQuery({
    queryKey: keys.energy(project.projectId),
    queryFn: () => installationService.getEnergy(project.projectId),
    enabled: project.status !== 'CANCELLED',
  })
}

/** Tự tải lại để số đỏ cập nhật khi quản lý giao việc mới */
export function useTechInstallations() {
  return useQuery({
    queryKey: keys.installations,
    queryFn: techInstallationService.list,
    refetchInterval: JOBS_REFRESH_MS,
  })
}

export function useTechInstallation(id: string) {
  return useQuery({
    queryKey: keys.installation(id),
    queryFn: () => techInstallationService.get(id),
    enabled: Boolean(id),
  })
}

/** Mọi lệnh trả lại công trình mới: đặt vào cache; xong (kể cả lỗi 409) thì tải lại danh sách và chi tiết */
export function useInstallationWrite<V>(id: string, write: (vars: V) => Promise<InstallationProject>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData(keys.installation(id), view),
    onSettled: () => client.invalidateQueries({ queryKey: keys.installations }),
  })
}

/** Hợp đồng so với thực tế: thiết bị đã lắp và vật tư đã dùng */
export function useContractedEquipment(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.contracted(id),
    queryFn: () => techInstallationService.contracted(id),
    enabled: Boolean(id) && enabled,
  })
}

/** Lệnh vật tư trả về bảng hợp đồng / thực tế: đặt vào cache, chi tiết công trình đổi revision nên tải lại; lỗi thì tải lại cả hai */
export function useMaterialWrite<V>(id: string, write: (vars: V) => Promise<ContractedEquipment>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => {
      client.setQueryData(keys.contracted(id), view)
      void client.invalidateQueries({ queryKey: keys.installation(id), exact: true })
    },
    onError: () => void client.invalidateQueries({ queryKey: keys.installation(id) }),
  })
}

/** Thông báo của khách, tự tải lại mỗi phút để số trên chuông cập nhật */
export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: keys.notifications,
    queryFn: notificationService.list,
    refetchInterval: 60_000,
    enabled,
  })
}

/** Đánh dấu đã đọc, ghi `readAt` vào danh sách đang có để số trên chuông giảm ngay */
export function useMarkNotificationRead() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: notificationService.markRead,
    onSuccess: (view) =>
      client.setQueryData<CustomerNotification[]>(keys.notifications, (list) =>
        list?.map((n) => (n.notificationId === view.notificationId ? { ...n, readAt: view.readAt } : n)),
      ),
  })
}

export function useVisits() {
  return useQuery({ queryKey: keys.visits, queryFn: visitService.list, refetchInterval: JOBS_REFRESH_MS })
}

export function useVisit(id: string) {
  return useQuery({ queryKey: keys.visit(id), queryFn: () => visitService.get(id), enabled: Boolean(id) })
}

/** Lệnh ghi trả lại buổi hẹn mới: đặt vào cache, xong thì tải lại danh sách */
export function useVisitWrite<V>(id: string, write: (vars: V) => Promise<AfterSalesVisit>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData(keys.visit(id), view),
    onSettled: () => client.invalidateQueries({ queryKey: keys.visits }),
  })
}

/** Bảo hành theo hợp đồng và trạng thái yêu cầu; đang chờ tại công trình thì hỏi lại mỗi 30 giây */
export function useVisitWarranty(visitId: string, { enabled, waiting }: { enabled: boolean; waiting: boolean }) {
  return useQuery({
    queryKey: keys.visitWarranty(visitId),
    queryFn: () => visitService.warrantyContext(visitId),
    enabled: enabled && Boolean(visitId),
    refetchInterval: waiting ? 30_000 : false,
  })
}

/** Thiết bị hư của công trình và việc tiếp theo; nằm dưới khoá của buổi hẹn nên tải lại cùng buổi hẹn */
export function useDamagedDevices(visitId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.damagedDevices(visitId),
    queryFn: () => visitService.damagedDevices(visitId),
    enabled: enabled && Boolean(visitId),
  })
}

/** Phiếu nhận thiết bị của yêu cầu có buổi hẹn này */
export function usePickups(visitId: string) {
  return useQuery({ queryKey: keys.pickups(visitId), queryFn: () => visitService.pickups(visitId) })
}

/** Lệnh trên phiếu nhận / thiết bị: tải lại phiếu và buổi hẹn (thiết bị của công trình đổi theo) */
export function usePickupWrite<V, R>(visitId: string, write: (vars: V) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSettled: () => client.invalidateQueries({ queryKey: keys.visit(visitId) }),
  })
}

/** Yêu cầu kèm từng dòng báo giá mà lệnh ghi gần nhất trả về; mở lại app thì không còn (backend không có đường đọc) */
export function useRepairRequest(requestId: string) {
  return useQuery<ServiceRequest>({ queryKey: keys.repairRequest(requestId), queryFn: skipToken, gcTime: Infinity })
}

export function useRepairPayment(visitId: string, quotationId: string) {
  return useQuery({
    queryKey: keys.repairPayment(visitId, quotationId),
    queryFn: async () => {
      const view = await repairQuotationService.payment(quotationId)
      return { ...view, paymentState: paymentState(view) }
    },
    refetchInterval: (q) =>
      pollWithBackoff(
        q.state.data?.paymentState === 'SETTLING' ? ONLINE_POLL_MS : installmentPollMs(q.state.data),
        q.state.error,
      ),
  })
}

/** Lệnh báo giá / thu tiền của kỹ thuật viên: giữ yêu cầu trả về để hiện từng dòng, rồi tải lại buổi hẹn và thanh toán */
export function useRepairWrite<V, R>(
  visit: Pick<AfterSalesVisit, 'visitId' | 'requestId'>,
  write: (vars: V) => Promise<R>,
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => {
      const request = view as Partial<ServiceRequest> | null
      if (request?.requestId === visit.requestId && request.quotations)
        client.setQueryData(keys.repairRequest(visit.requestId), request as ServiceRequest)
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.visits }),
  })
}

export function useServiceRequests() {
  return useQuery({ queryKey: keys.serviceRequests, queryFn: serviceRequestService.list, refetchInterval: 60_000 })
}

export function useServiceRequest(id: string) {
  return useQuery({
    queryKey: keys.serviceRequest(id),
    queryFn: () => serviceRequestService.get(id),
    enabled: Boolean(id),
  })
}

/** Cam kết bảo hành của từng phần đã sửa xong */
export function useRepairWarranties(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.repairWarranties(id),
    queryFn: () => serviceRequestService.repairWarranties(id),
    enabled: enabled && Boolean(id),
  })
}

/** Thiết bị của công trình có mã để chọn thiết bị nghi bị lỗi */
export function useWarranty(projectId: string) {
  return useQuery({
    queryKey: keys.warranty(projectId),
    queryFn: () => serviceRequestService.warranty(projectId),
    enabled: Boolean(projectId),
  })
}

/** Lệnh của khách trên một yêu cầu: kết quả là yêu cầu mới thì đặt vào cache; luôn tải lại yêu cầu và danh sách */
export function useServiceRequestWrite<V, R>(id: string, write: (vars: V) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => {
      // Lệnh trên phiếu nhận trả về phiếu; view yêu cầu không có phiếu nhận nên giữ phiếu đang có
      const request = view as Partial<ServiceRequest>
      if (request.requestId === id && request.visits)
        client.setQueryData<ServiceRequest>(keys.serviceRequest(id), (old) => ({
          ...(view as ServiceRequest),
          equipmentPickups: old?.equipmentPickups ?? [],
        }))
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.serviceRequests }),
  })
}
