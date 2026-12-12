import type { InstallmentAllocation, InstallmentPaymentView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatMoment, formatMoney } from '../format.ts'
import type { Tone } from '../status.ts'
import {
  acceptedReceipt,
  expectedAmount,
  isVerifiedInstallmentPaid,
  legacyOpenReceipt,
  type ConfirmFailure,
} from './rules.ts'

// Nhãn và câu của phần thu từng khoản 30% / 70% và xác nhận tiền mặt. Chỉ import tương đối để chạy được bằng node --test

const STATES: Record<string, { label: string; tone: Tone }> = {
  NOT_PAYABLE: { label: 'Chưa trả được', tone: 'neutral' },
  AWAITING_PAYMENT: { label: 'Chờ thanh toán', tone: 'danger' },
  ONLINE_IN_PROGRESS: { label: 'Đang chờ trả qua PayOS', tone: 'info' },
  AWAITING_CASH_CONFIRMATION: { label: 'Chờ xác nhận tiền mặt', tone: 'info' },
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
  // Tiền đã nhận nhưng chưa áp dụng (sai số tiền, trả hai lần). Không có hoàn tiền trong ứng dụng; REFUND_REQUIRED chỉ còn ở dữ
  // liệu cũ và hiện như REVIEW_REQUIRED
  REVIEW_REQUIRED: 'Đã nhận tiền, đang đối soát',
  REFUND_REQUIRED: 'Đã nhận tiền, đang đối soát',
}

/** Lần thanh toán đã nhận tiền nhưng chưa áp dụng: chỉ báo đang đối soát, không hứa hoàn tiền */
export const isReconciling = (status: string | null | undefined) =>
  status === 'REVIEW_REQUIRED' || status === 'REFUND_REQUIRED'
export const RECONCILIATION_TEXT = 'SmartSolar đã nhận khoản tiền, đang được đối soát.'
export const attemptStatusLabel = (status: string) => ATTEMPT_STATUSES[status] ?? status
export const attemptMethodLabel = (method: string) => (method === 'CASH' ? 'Tiền mặt' : 'Mã QR PayOS')

/** Nhãn phiếu thu cũ (trước Business V4), chỉ để xem */
export function receiptStatusLabel(status: string | null | undefined) {
  if (status === 'SUBMITTED') return 'Phiếu thu gửi từ trước, chưa đóng'
  if (status === 'ACCEPTED') return 'Kinh doanh đã xác nhận phiếu thu'
  if (status === 'REJECTED') return 'Phiếu thu đã bị trả lại'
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

/** Đã nhận tiền thế nào: PayOS, kỹ thuật viên xác nhận tiền mặt (V4), hay phiếu thu cũ kinh doanh đã xác nhận */
export function paidText(view: InstallmentPaymentView) {
  const receipt = acceptedReceipt(view)
  const reference = view.current?.providerReference
  const how = receipt
    ? `Kinh doanh đã xác nhận phiếu thu ${receipt.receiptNumber}`
    : view.current?.method === 'CASH'
      ? `Đã xác nhận nhận tiền mặt${reference ? `, mã tham chiếu ${reference}` : ''}`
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

/** Mã tra cứu của lỗi máy chủ để báo hỗ trợ (không chứa dữ liệu của khách) */
const traceText = (error: unknown) =>
  error instanceof ApiError && error.traceId ? ` Mã tra cứu: ${error.traceId}.` : ''

/** Câu báo khi xác nhận tiền mặt lỗi; lỗi từng ô hiện cạnh ô, câu chung chỉ nhắc kiểm tra */
export function confirmErrorText(error: unknown, failure: ConfirmFailure) {
  const code = error instanceof ApiError ? error.code : null
  switch (failure.action) {
    case 'fields':
      return 'Kiểm tra lại các ô được đánh dấu.'
    case 'reload': {
      const expected = code === 'PAYMENT_CASH_AMOUNT_MISMATCH' ? expectedAmount(error) : null
      if (expected !== null) return `Số tiền phải đúng ${formatMoney(expected)}. Đã tải lại số phải thu.`
      return (code && messageForCode(code)) ?? 'Khoản này vừa thay đổi. Đã tải lại.'
    }
    case 'ambiguous':
      return error instanceof ApiError && error.status >= 500
        ? `Hệ thống báo lỗi khi ghi (lỗi máy chủ ${error.status}, không phải do mạng). Đã tải lại trạng thái; khoản còn chờ thì bấm xác nhận lại.${traceText(error)}`
        : 'Chưa rõ lệnh xác nhận đã tới hệ thống chưa (mất kết nối hoặc mạng chậm). Đã tải lại trạng thái; khoản còn chờ thì bấm xác nhận lại.'
    case 'rate-limited':
      return rateLimited(failure.seconds)
    case 'unavailable':
      return 'Hệ thống đang cập nhật nên tạm thời chưa xác nhận được. Giữ tiền đã nhận, thử lại sau ít phút.'
    case 'gone':
      return 'Không tìm thấy khoản này, hoặc bạn không phải kỹ thuật viên được giao thu khoản này.'
    case 'forbidden':
      return 'Tài khoản của bạn không được xác nhận tiền mặt cho khoản này.'
    case 'retired':
      return messageForCode('ENDPOINT_RETIRED')!
    default:
      return `${paymentErrorMessage(error)}${traceText(error)}`
  }
}

/** Bước thu một khoản trong các bước tại công trình: câu tình trạng và đã xong chưa */
export function depositStepText(view: InstallmentPaymentView): { detail: string; done: boolean } {
  const amount = formatMoney(view.amount)
  if (isVerifiedInstallmentPaid(view)) return { detail: `Đã nhận ${amount}. ${paidText(view)}`, done: true }
  switch (view.paymentState) {
    case 'AWAITING_PAYMENT':
      return { detail: `Thu ${amount} bằng mã QR hoặc tiền mặt.`, done: false }
    case 'ONLINE_IN_PROGRESS':
      return { detail: `Đang chờ khách trả ${amount} qua PayOS.`, done: false }
    case 'AWAITING_CASH_CONFIRMATION':
      return legacyOpenReceipt(view)
        ? {
            detail: `Khách đã báo trả tiền mặt (phiếu thu ${legacyOpenReceipt(view)!.receiptNumber}). Nhận đủ tiền rồi xác nhận.`,
            done: false,
          }
        : { detail: `Khách trả tiền mặt ${amount}. Nhận đủ tiền rồi xác nhận đã nhận tiền mặt.`, done: false }
    default:
      return {
        detail:
          view.kind === 'BALANCE'
            ? 'Khoản 70% mở khi khách nghiệm thu công trình.'
            : 'Thu được khi khách và Smart Solar đã ký hợp đồng.',
        done: false,
      }
  }
}
