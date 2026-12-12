import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import type { SigningPackageView } from '@/lib/api/businessV3'
import type { InstallmentPaymentView } from '@/lib/api/types'
import {
  contractSigningService,
  customerContractService,
  techReviewService,
  techSigningService,
} from '@/lib/api/services'
import { finalDocumentPollMs } from '@/lib/contract/signing'
import { installmentPollMs, pollWithBackoff } from '@/lib/payment/rules'
import { techJobKeys } from '@/hooks/techJob'

// Hợp đồng trong app (Business V4): kỹ thuật viên bổ sung rồi hoàn tất để ký; khách đọc, ký tay, rút, trả lời đề nghị ký lại, đặt
// cọc 30% sau khi hai bên đã ký và trả 70% khi đến hạn. Quay lại app thì các truy vấn đang mở tự tải lại (focusManager ở
// app/_layout); tín hiệu realtime cũng làm tải lại. Lệnh ghi không tự gửi lại

const contractKey = (userId: string, contractId: string) => ['customer', userId, 'contract', contractId] as const

/** Khoá gắn với tài khoản khách đang đăng nhập; phiên khác thì không gọi API của khách */
function useCustomerContractKey(contractId: string) {
  const { session } = useAuth()
  const customer = session?.role === 'customer' ? session.userId : null
  const key = useMemo(() => contractKey(customer ?? 'none', contractId), [customer, contractId])
  return { key, enabled: customer !== null && Boolean(contractId) }
}

/** Gói ký: nội dung hợp đồng, mục còn thiếu, chữ ký. Luôn tải lại khi mở màn để không ký bản cũ */
export function useSigningPackage(contractId: string) {
  const { key, enabled } = useCustomerContractKey(contractId)
  return useQuery({
    queryKey: [...key, 'signing'],
    queryFn: () => contractSigningService.get(contractId),
    enabled,
    staleTime: 0,
    // Chờ Smart Solar ký: mỗi phút
    refetchInterval: (q) => (q.state.data?.state === 'AWAITING_COMPANY_SIGNATURE' ? 60_000 : false),
  })
}

/**
 * Trạng thái gói ký của nhiều hợp đồng (danh sách hợp đồng: biết hợp đồng nào đang chờ khách ký). Cùng khoá với màn hợp đồng nên mở
 * màn không phải tải lại; lỗi thì danh sách hiện theo trạng thái hợp đồng
 */
export function useSigningStates(contractIds: string[]) {
  const { session } = useAuth()
  const customer = session?.role === 'customer' ? session.userId : null
  const results = useQueries({
    queries: contractIds.map((contractId) => ({
      queryKey: [...contractKey(customer ?? 'none', contractId), 'signing'],
      queryFn: () => contractSigningService.get(contractId),
      enabled: customer !== null,
    })),
  })
  return new Map(contractIds.map((id, i) => [id, results[i]?.data?.state ?? null] as const))
}

export function useContractWarranty(contractId: string) {
  const { key, enabled } = useCustomerContractKey(contractId)
  return useQuery({
    queryKey: [...key, 'warranty'],
    queryFn: () => contractSigningService.warrantySchedule(contractId),
    enabled,
  })
}

export function useFinalDocument(contractId: string, signedInApp: boolean) {
  const { key, enabled } = useCustomerContractKey(contractId)
  return useQuery({
    queryKey: [...key, 'final-document'],
    queryFn: () => contractSigningService.finalDocument(contractId),
    enabled: enabled && signedInApp,
    retry: false,
    refetchInterval: (q) => finalDocumentPollMs(q.state.data, q.state.dataUpdateCount),
  })
}

/** Hợp đồng của khách kèm kế hoạch 30/70 (`paymentPlan.stage` quyết định khoản nào trả được) */
export function useCustomerContract(contractId: string) {
  const { key, enabled } = useCustomerContractKey(contractId)
  return useQuery({
    queryKey: [...key, 'detail'],
    queryFn: () => customerContractService.get(contractId),
    enabled,
  })
}

/** Một khoản của khách; hỏi lại khi đang trả qua PayOS (4 giây) hoặc chờ kỹ thuật viên xác nhận tiền mặt (1 phút) */
export function useCustomerInstallment(contractId: string, sequence: number | null) {
  const { key, enabled } = useCustomerContractKey(contractId)
  return useQuery({
    queryKey: [...key, 'installment', sequence ?? 0],
    queryFn: () => customerContractService.installment(contractId, sequence!),
    enabled: enabled && sequence !== null,
    refetchInterval: (q) => pollWithBackoff(installmentPollMs(q.state.data), q.state.error),
  })
}

/** Mở / huỷ thanh toán một khoản: đặt khoản mới vào cache, xong (kể cả lỗi) thì tải lại hợp đồng và kế hoạch */
export function useCustomerInstallmentWrite<V>(
  contractId: string,
  write: (vars: V) => Promise<InstallmentPaymentView>,
) {
  const client = useQueryClient()
  const { key } = useCustomerContractKey(contractId)
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData([...key, 'installment', view.sequence], view),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })
}

/** Lệnh của khách trên gói ký: đặt gói mới vào cache, xong (kể cả lỗi) thì tải lại mọi thứ của hợp đồng */
export function useSigningWrite<V>(contractId: string, write: (vars: V) => Promise<SigningPackageView>) {
  const client = useQueryClient()
  const { key } = useCustomerContractKey(contractId)
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData([...key, 'signing'], view),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })
}

// ---------- Kỹ thuật viên ----------

const reviewKey = (contractId: string) => [...techJobKeys.contract(contractId), 'technical-review'] as const

export function useTechnicalReview(contractId: string | null | undefined, { enabled = true } = {}) {
  return useQuery({
    queryKey: reviewKey(contractId ?? ''),
    queryFn: () => techReviewService.get(contractId!),
    enabled: enabled && Boolean(contractId),
    // Đã hoàn tất, đang chờ khách / quản lý ký (hoặc quản lý từ chối): mỗi phút
    refetchInterval: (q) => (q.state.data?.review.status === 'PENDING_REVIEW' ? 60_000 : false),
  })
}

const techSigningKey = (contractId: string) => [...techJobKeys.contract(contractId), 'signing'] as const

/**
 * Gói ký như kỹ thuật viên thấy (chỉ đọc): nội dung đã hoàn tất, trạng thái, chữ ký, lý do chưa ký được. Đang chờ khách hoặc quản lý
 * ký thì hỏi lại mỗi 30 giây để thấy tiến độ. Kỹ thuật viên không ký thay ai
 */
export function useTechSigning(contractId: string | null | undefined, { enabled = true } = {}) {
  return useQuery({
    queryKey: techSigningKey(contractId ?? ''),
    queryFn: () => techReviewService.signing(contractId!),
    enabled: enabled && Boolean(contractId),
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.state === 'AWAITING_CUSTOMER_SIGNATURE' || q.state.data?.state === 'AWAITING_COMPANY_SIGNATURE'
        ? 30_000
        : false,
  })
}

export function useTechFinalDocument(contractId: string, signedInApp: boolean) {
  return useQuery({
    queryKey: [...techSigningKey(contractId), 'final-document'],
    queryFn: () => techSigningService.finalDocument(contractId),
    enabled: signedInApp && Boolean(contractId),
    retry: false,
    refetchInterval: (q) => finalDocumentPollMs(q.state.data, q.state.dataUpdateCount),
  })
}

/** Bổ sung / hoàn tất để ký: trả lại bản mới; xong (kể cả lỗi, ví dụ lệch revision) thì tải lại hợp đồng, gói ký và khoản 30% */
export function useReviewWrite<V>(contractId: string, write: (vars: V) => ReturnType<typeof techReviewService.get>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData(reviewKey(contractId), view),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: techJobKeys.contract(contractId) }),
        client.invalidateQueries({ queryKey: techJobKeys.installment(contractId, 1) }),
      ]),
  })
}
