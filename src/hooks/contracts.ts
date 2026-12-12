import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import type { SigningPackageView } from '@/lib/api/businessV3'
import { contractSigningService, techReviewService, techSigningService } from '@/lib/api/services'
import { finalDocumentPollMs } from '@/lib/contract/signing'
import { techJobKeys } from '@/hooks/techJob'

// Hợp đồng trong app: khách đọc, ký tay, rút, trả lời đề nghị ký lại; kỹ thuật viên bổ sung và gửi duyệt kỹ thuật. Quay lại app thì
// các truy vấn đang mở tự tải lại (focusManager ở app/_layout). Lệnh ghi không tự gửi lại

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
    // Đang chờ quản lý duyệt: mỗi phút
    refetchInterval: (q) => (q.state.data?.review.status === 'PENDING_REVIEW' ? 60_000 : false),
  })
}

const techSigningKey = (contractId: string) => [...techJobKeys.contract(contractId), 'signing'] as const

/**
 * Gói ký như kỹ thuật viên thấy: nội dung đã duyệt, trạng thái, chữ ký. Đang chờ khách hoặc Smart Solar ký thì hỏi lại mỗi 30 giây
 * để thấy tiến độ. Kỹ thuật viên không ký thay khách: ký tại chỗ cần mã khách nhận trong tài khoản của khách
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

/** Gửi khách ký, ký tại chỗ: đặt gói mới vào cache, xong (kể cả lỗi) thì tải lại hợp đồng */
export function useTechSigningWrite<V>(contractId: string, write: (vars: V) => Promise<SigningPackageView>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (view) => client.setQueryData(techSigningKey(contractId), view),
    onSettled: () => client.invalidateQueries({ queryKey: techJobKeys.contract(contractId) }),
  })
}

/** Bổ sung / gửi duyệt: trả lại bản mới; xong thì tải lại hợp đồng và khoản 30% (duyệt xong mới trả được) */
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
