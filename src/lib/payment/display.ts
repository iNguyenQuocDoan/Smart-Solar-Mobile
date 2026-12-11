import type { InstallmentAllocation, InstallmentPaymentView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatMoment, formatMoney } from '../format.ts'
import type { Tone } from '../status.ts'
import { acceptedReceipt, isVerifiedInstallmentPaid, technicianReceiptStep, type SubmitFailure } from './rules.ts'

// Nhãn và câu của phần thu khoản 30% / 70% trên máy kỹ thuật viên. Port từ common/paymentPlan.ts, paymentPlanDisplay.ts và
// cashReceiptDisplay.ts của web. Chỉ import tương đối để chạy được bằng node --test

const STATES: Record<string, { label: string; tone: Tone }> = {
  NOT_PAYABLE: { label: 'Chưa trả được', tone: 'neutral' },
  AWAITING_PAYMENT: { label: 'Chờ thanh toán', tone: 'danger' },
  ONLINE_IN_PROGRESS: { label: 'Đang chờ khách quét mã', tone: 'info' },
  AWAITING_CASH_CONFIRMATION: { label: 'Chờ kinh doanh xác nhận tiền mặt', tone: 'info' },
  PAID: { label: 'Đã trả', tone: 'success' },
}

export const installmentStateMeta = (state: string | null | undefined) =>
  (state ? STATES[state] : undefined) ?? { label: state ?? '—', tone: 'neutral' as Tone }

const KINDS: Record<string, string> = { DEPOSIT: 'Khoản 30%', BALANCE: 'Khoản 70%' }
export const installmentName = (i: Pick<InstallmentPaymentView, 'kind' | 'sequence'>) =>
  KINDS[i.kind] ?? `Khoản ${i.sequence}`

const ATTEMPT_STATUSES: Record<string, string> = {
  PENDING: 'Chờ khách trả tiền',
  PROCESSING: 'PayOS đang xử lý',
  PAID: 'Đã nhận tiền',
  CANCELLED: 'Đã huỷ',
  EXPIRED: 'Hết hạn',
  FAILED: 'Không tạo được link',
  REVIEW_REQUIRED: 'Cần kiểm tra: số tiền không khớp',
  REFUND_REQUIRED: 'Cần hoàn tiền: trả hai lần',
}
export const attemptStatusLabel = (status: string) => ATTEMPT_STATUSES[status] ?? status
export const attemptMethodLabel = (method: string) => (method === 'CASH' ? 'Tiền mặt' : 'Mã QR PayOS')

/** Nhãn phiếu thu cho kỹ thuật viên */
export function receiptStatusLabel(status: string | null | undefined) {
  if (status === 'SUBMITTED') return 'Đã gửi phiếu thu, chờ kinh doanh xác nhận'
  if (status === 'ACCEPTED') return 'Kinh doanh đã xác nhận phiếu thu'
  if (status === 'REJECTED') return 'Kinh doanh yêu cầu bổ sung'
  if (status === 'WITHDRAWN') return 'Đã đóng'
  return status ?? '—'
}

/** "Gồm chi phí lắp đặt X, gói bảo trì Y." khi hợp đồng có gói đi kèm */
export function allocationText(allocation: InstallmentAllocation | null | undefined) {
  if (!allocation) return null
  const parts = [
    `chi phí lắp đặt ${formatMoney(allocation.installation)}`,
    allocation.maintenancePackages > 0 && `gói bảo trì ${formatMoney(allocation.maintenancePackages)}`,
    allocation.disasterPackages > 0 && `gói bảo vệ thiên tai ${formatMoney(allocation.disasterPackages)}`,
  ].filter(Boolean)
  return `Gồm ${parts.join(', ')}.`
}

/** Đã nhận tiền thế nào: PayOS hay phiếu thu kinh doanh đã xác nhận */
export function paidText(view: InstallmentPaymentView) {
  const receipt = acceptedReceipt(view)
  const how = receipt
    ? `Kinh doanh đã xác nhận phiếu thu ${receipt.receiptNumber}`
    : view.current?.method === 'CASH'
      ? 'Kinh doanh đã xác nhận tiền mặt'
      : 'PayOS đã xác nhận'
  return `${how}${view.paidAt ? ` lúc ${formatMoment(view.paidAt)}` : ''}${view.paidLate ? '. Trả sau hạn.' : '.'}`
}

const rateLimited = (seconds: number | null | undefined) =>
  seconds ? `Bạn thao tác quá nhanh. Thử lại sau ${seconds} giây.` : 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.'

/** Câu lỗi của lệnh mở / huỷ thanh toán, đọc khoản */
export function paymentErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return rateLimited(error.retryAfter)
    return (error.code && messageForCode(error.code)) || error.message
  }
  return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

const UNAVAILABLE =
  'Hệ thống đang cập nhật nên tạm thời chưa dùng được phiếu thu. Giữ phiếu thu giấy, thử lại sau ít phút.'

/** Câu báo khi gửi phiếu thu lỗi; lỗi từng ô hiện cạnh ô, câu chung chỉ nhắc kiểm tra */
export function submitErrorText(error: unknown, failure: SubmitFailure) {
  const code = error instanceof ApiError ? error.code : null
  switch (failure.action) {
    case 'fields':
      return 'Kiểm tra lại các ô được đánh dấu.'
    case 'replace-evidence':
      return code === 'FILE_NOT_OWNED'
        ? 'Ảnh này do tài khoản khác tải lên nên không dùng được. Chụp lại phiếu thu.'
        : ((code && messageForCode(code)) ?? 'Ảnh này không dùng được cho khoản này. Chụp ảnh khác.')
    case 'reupload':
      return 'Ảnh đã tải lên không còn dùng được. Bấm gửi lại để tải ảnh lên lần nữa.'
    case 'reload-retry':
    case 'reload-close':
      return (code && messageForCode(code)) ?? 'Khoản này vừa thay đổi. Đã tải lại.'
    case 'ambiguous':
      // Lỗi máy chủ (5xx) không phải do mạng: nói rõ để không đổ cho mạng yếu
      return error instanceof ApiError && error.status >= 500
        ? `Hệ thống báo lỗi khi nhận phiếu thu (lỗi máy chủ ${error.status}, không phải do mạng). Đã tải lại trạng thái; khoản chưa có phiếu đang chờ thì gửi lại, vẫn lỗi thì báo quản trị hệ thống.`
        : 'Chưa rõ phiếu thu đã tới hệ thống chưa (mất kết nối hoặc mạng chậm). Đã tải lại trạng thái; khoản chưa có phiếu đang chờ thì gửi lại.'
    case 'rate-limited':
      return rateLimited(failure.seconds)
    case 'unavailable':
      return UNAVAILABLE
    case 'support':
      return 'Số tiền phải thu của khoản này đã đổi so với lúc chọn tiền mặt nên chưa gửi được phiếu thu. Báo quản lý hoặc bộ phận hỗ trợ.'
    case 'forbidden':
      return 'Tài khoản của bạn không được gửi phiếu thu cho khoản này.'
    case 'gone':
      return (code && messageForCode(code)) ?? 'Không tìm thấy khoản này, hoặc bạn không còn phụ trách hợp đồng.'
    default:
      return paymentErrorMessage(error)
  }
}

/** Câu báo khi tải ảnh phiếu thu lên lỗi */
export function uploadErrorText(error: unknown) {
  if (!(error instanceof ApiError)) return 'Chưa tải được ảnh phiếu thu lên. Thử lại.'
  if (error.status === 429) return rateLimited(error.retryAfter ?? 60)
  if (error.code === 'SCHEMA_NOT_READY' || error.code === 'FEATURE_PENDING_MIGRATION') return UNAVAILABLE
  if (error.code === 'FILE_UPLOAD_NOT_ALLOWED')
    return 'Tài khoản của bạn chưa được tải ảnh phiếu thu lên. Báo kinh doanh xác nhận tiền mặt trực tiếp.'
  return error.message
}

/** Bước "Thu 30%" trong các bước tại công trình: câu tình trạng và đã xong chưa */
export function depositStepText(view: InstallmentPaymentView): { detail: string; done: boolean } {
  const amount = formatMoney(view.amount)
  if (isVerifiedInstallmentPaid(view)) return { detail: `Đã nhận ${amount}. ${paidText(view)}`, done: true }
  switch (view.paymentState) {
    case 'AWAITING_PAYMENT':
      return { detail: `Thu ${amount} bằng mã QR hoặc tiền mặt.`, done: false }
    case 'ONLINE_IN_PROGRESS':
      return { detail: `Đang chờ khách quét mã QR ${amount}.`, done: false }
    case 'AWAITING_CASH_CONFIRMATION': {
      const step = technicianReceiptStep(view)
      if (step === 'submitted') return { detail: 'Đã gửi phiếu thu, chờ kinh doanh xác nhận.', done: false }
      if (step === 'rejected') return { detail: 'Kinh doanh yêu cầu bổ sung phiếu thu.', done: false }
      if (step === 'capture')
        return { detail: `Khách trả tiền mặt ${amount}. Chụp phiếu thu gửi kinh doanh.`, done: false }
      return { detail: 'Chờ kinh doanh xác nhận tiền mặt.', done: false }
    }
    default:
      return { detail: 'Khoản này chưa trả được lúc này.', done: false }
  }
}
