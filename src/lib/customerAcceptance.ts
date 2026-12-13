import type { CustomerAcceptanceRequest, CustomerProject } from '@/lib/api/types'

// Nghiệm thu công trình của khách (backend: InstallationCustomerAcceptance). Chỉ lượt đang chờ (PENDING_CUSTOMER_ACCEPTANCE) mới nghiệm
// thu được; đồng ý thì bàn giao, bảo hành bắt đầu tính và khoản 70% đến hạn (hạn đọc `dueAt` backend trả). Không đồng ý thì ghi việc cần sửa.
// Chỉ import kiểu để chạy được bằng node --test

export const REWORK_REASON_MAX = 2000

/** Nút nghiệm thu chỉ hiện khi kỹ thuật viên đã báo hoàn thành và còn lượt chờ khách */
export const canDecideAcceptance = (p: Pick<CustomerProject, 'status' | 'acceptances'>) =>
  p.status === 'PENDING_CUSTOMER_ACCEPTANCE' && (p.acceptances ?? []).some((a) => a.decision === 'PENDING')

/** Lỗi của lý do yêu cầu sửa lại; null khi gửi được */
export function reworkReasonError(reason: string) {
  const text = reason.trim()
  if (!text) return 'Ghi rõ chỗ cần sửa để kỹ thuật viên xử lý.'
  if (text.length > REWORK_REASON_MAX) return `Tối đa ${REWORK_REASON_MAX} ký tự.`
  return null
}

export function acceptanceBody(
  decision: CustomerAcceptanceRequest['decision'],
  reason: string,
  revision: number | undefined,
): CustomerAcceptanceRequest {
  return {
    decision,
    reason: decision === 'ACCEPT' ? null : reason.trim(),
    expectedRevision: revision ?? null,
  }
}

const ERRORS: Record<string, string> = {
  INSTALLATION_SUBSTITUTION_APPROVAL_REQUIRED:
    'Thiết bị đã lắp khác hợp đồng và Smart Solar chưa duyệt thay đổi. Bạn nghiệm thu được sau khi Smart Solar duyệt.',
  INSTALLATION_INVALID_STATE: 'Công trình vừa đổi trạng thái nên chưa nghiệm thu được. Đã tải lại.',
  INSTALLATION_STALE_REVISION: 'Công trình vừa được cập nhật. Đã tải lại, xem lại rồi nghiệm thu.',
}

/** Câu báo lỗi riêng cho khách; null thì dùng câu chung của mã lỗi */
export const acceptanceErrorText = (code: string | null | undefined) => (code ? (ERRORS[code] ?? null) : null)

/** Lỗi khiến dữ liệu trên máy đã cũ: tải lại công trình */
export const acceptanceNeedsReload = (code: string | null | undefined) =>
  code === 'INSTALLATION_INVALID_STATE' || code === 'INSTALLATION_STALE_REVISION'
