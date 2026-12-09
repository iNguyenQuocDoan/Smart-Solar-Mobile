import type { CashReceiptView, InstallmentPaymentView } from '@/lib/api/types'

// Luật thu khoản 30% (và 70%) của hợp đồng 30/70 trên máy kỹ thuật viên, port từ features/payment-plan/paymentPlanRules.ts và
// features/cash-receipts/cashReceiptRules.ts của web, giữ nguyên hành vi. Chỉ "đã trả" khi backend báo PAID; trang PayOS chuyển
// về hay khách nói đã quét đều không đủ. Gửi phiếu thu tiền mặt chưa phải đã trả. Chỉ để bật / tắt nút; backend vẫn kiểm lại.
// Không import giá trị qua "@/" để chạy được bằng node --test

/** Khoản 30% luôn là khoản số 1 */
export const DEPOSIT_SEQUENCE = 1

export const RECEIPT_NUMBER_MAX = 100
export const RECEIPT_NOTE_MAX = 500
/** Máy lệch giờ: backend nhận giờ thu muộn hơn giờ hiện tại tối đa 5 phút */
export const COLLECTED_AT_SKEW_MS = 5 * 60_000

/** Hỏi lại khi khách đang quét mã (backend đối soát với PayOS mỗi lần đọc) */
export const ONLINE_POLL_MS = 4_000
/** Hỏi lại khi chờ xác nhận tiền mặt mà chưa gửi phiếu thu */
export const CASH_POLL_MS = 60_000
/** Hỏi lại khi phiếu thu đang chờ kinh doanh */
export const RECEIPT_SUBMITTED_POLL_MS = 15_000
/** Bị giới hạn số lần (429) mà backend không gửi Retry-After */
export const RATE_LIMIT_BACKOFF_MS = 60_000

type View = Pick<InstallmentPaymentView, 'paymentState' | 'current' | 'currentCashReceipt' | 'cashReceipts'>

// ---------- Mở / huỷ / đã trả ----------

/** Mở được thanh toán: backend báo AWAITING_PAYMENT */
export const canOpenInstallment = (view: Pick<InstallmentPaymentView, 'paymentState'> | null | undefined) =>
  view?.paymentState === 'AWAITING_PAYMENT'

/** Huỷ được lần đang mở (đổi cách trả hoặc dừng) */
export const canCancelInstallment = (view: Pick<InstallmentPaymentView, 'paymentState'> | null | undefined) =>
  view?.paymentState === 'ONLINE_IN_PROGRESS' || view?.paymentState === 'AWAITING_CASH_CONFIRMATION'

/** Chỉ báo "đã trả" khi backend trả PAID cho cả khoản */
export const isVerifiedInstallmentPaid = (
  view: Pick<InstallmentPaymentView, 'paymentState' | 'installmentStatus'> | null | undefined,
) => view?.paymentState === 'PAID' && view.installmentStatus === 'PAID'

/**
 * Ghi "khách muốn sửa" / "khách đổi ý" cho báo giá đã đồng ý được khi chưa mở thanh toán khoản 30% và chưa nhận tiền (backend:
 * QUOTATION_PAYMENT_STARTED). Chưa đọc được khoản thì để backend quyết định
 */
export function agreementWithdrawal(
  deposit: Pick<InstallmentPaymentView, 'paymentState' | 'installmentStatus'> | null | undefined,
): 'allowed' | 'payment-open' | 'deposit-paid' {
  if (deposit?.paymentState === 'PAID' || deposit?.installmentStatus === 'PAID') return 'deposit-paid'
  if (deposit?.paymentState === 'ONLINE_IN_PROGRESS' || deposit?.paymentState === 'AWAITING_CASH_CONFIRMATION')
    return 'payment-open'
  return 'allowed'
}

/** Link trang thanh toán chỉ mở khi là https */
export function isCheckoutUrl(url: string | null | undefined): url is string {
  if (!url) return false
  return /^https:\/\/[^\s]+$/i.test(url.trim())
}

/** Số giây còn lại tới `expiresAt`; null khi không có hạn */
export function secondsLeft(expiresAt: string | null | undefined, now: number): number | null {
  if (!expiresAt) return null
  const at = Date.parse(expiresAt)
  return Number.isNaN(at) ? 0 : Math.max(0, Math.floor((at - now) / 1000))
}

/** "14:05" hoặc "1:02:05" */
export function formatCountdown(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

// ---------- Phiếu thu tiền mặt ----------

/** Máy chủ đã có phiếu thu: đường của kỹ thuật viên luôn trả `cashReceipts` là mảng (rỗng khi chưa gửi) */
export const receiptsSupported = (view: Pick<InstallmentPaymentView, 'cashReceipts'> | null | undefined) =>
  Array.isArray(view?.cashReceipts)

/** Phiếu thu của lần thanh toán đang mở (bỏ phiếu của lần khác nếu có) */
export function currentReceipt(view: View | null | undefined): CashReceiptView | null {
  const receipt = view?.currentCashReceipt ?? null
  if (!receipt) return null
  const attemptId = view?.current?.paymentAttemptId
  return attemptId && receipt.paymentAttemptId !== attemptId ? null : receipt
}

/** Phiếu thu đang chờ kinh doanh: không bỏ chọn tiền mặt được (backend 409 PAYMENT_CASH_RECEIPT_UNDER_REVIEW) */
export const cashReceiptUnderReview = (view: View | null | undefined) =>
  view?.paymentState === 'AWAITING_CASH_CONFIRMATION' && currentReceipt(view)?.status === 'SUBMITTED'

/** Khoản đã trả bằng phiếu thu kỹ thuật viên gửi và kinh doanh đã xác nhận */
export function acceptedReceipt(view: View | null | undefined) {
  const receipt = currentReceipt(view)
  return view?.paymentState === 'PAID' && receipt?.status === 'ACCEPTED' ? receipt : null
}

/**
 * Bước của kỹ thuật viên trên khoản đang chờ tiền mặt: `unsupported` máy chủ chưa có phiếu thu; `capture` chưa gửi; `submitted`
 * đã gửi, chờ kinh doanh; `rejected` bị yêu cầu bổ sung; `accepted` đã xác nhận; `none` không ở bước tiền mặt
 */
export type ReceiptStep = 'unsupported' | 'capture' | 'submitted' | 'rejected' | 'accepted' | 'none'

export function technicianReceiptStep(view: View | null | undefined): ReceiptStep {
  if (!view) return 'none'
  if (view.paymentState === 'PAID') return acceptedReceipt(view) ? 'accepted' : 'none'
  if (view.paymentState !== 'AWAITING_CASH_CONFIRMATION' || !view.current) return 'none'
  if (!receiptsSupported(view)) return 'unsupported'
  const receipt = currentReceipt(view)
  if (receipt?.status === 'SUBMITTED') return 'submitted'
  if (receipt?.status === 'REJECTED') return 'rejected'
  if (receipt?.status === 'ACCEPTED') return 'accepted'
  return 'capture'
}

/** Gửi (lại) phiếu thu được: chưa có phiếu đang chờ, chưa trả */
export const canSubmitReceipt = (view: View | null | undefined) => {
  const step = technicianReceiptStep(view)
  return step === 'capture' || step === 'rejected'
}

/** Mọi phiếu đã gửi, mới nhất trước */
export const receiptHistory = (view: Pick<InstallmentPaymentView, 'cashReceipts'> | null | undefined) =>
  [...(view?.cashReceipts ?? [])].sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))

// ---------- Nhịp hỏi lại ----------

/** QR đang chờ: 4 giây; phiếu thu đang chờ: 15 giây; bị yêu cầu bổ sung: thôi hỏi; chờ tiền mặt chưa gửi phiếu: 1 phút */
export function installmentPollMs(view: View | null | undefined): number | false {
  if (!view) return false
  if (view.paymentState === 'ONLINE_IN_PROGRESS') return ONLINE_POLL_MS
  if (view.paymentState !== 'AWAITING_CASH_CONFIRMATION') return false
  if (receiptsSupported(view)) {
    const status = currentReceipt(view)?.status
    if (status === 'SUBMITTED') return RECEIPT_SUBMITTED_POLL_MS
    if (status === 'REJECTED') return false
  }
  return CASH_POLL_MS
}

/** Bị giới hạn số lần thì chờ theo Retry-After (ít nhất 60 giây) để không dồn thêm lệnh */
export function pollWithBackoff(base: number | false, error: unknown) {
  if (base === false) return false
  const e = (typeof error === 'object' && error !== null ? error : {}) as {
    status?: number
    retryAfter?: number | null
  }
  if (e.status !== 429) return base
  return Math.max(base, (e.retryAfter ?? 0) * 1000, RATE_LIMIT_BACKOFF_MS)
}

// ---------- Form gửi phiếu thu ----------

export type ReceiptForm = {
  receiptNumber: string
  note: string
  /** HH:mm hôm nay (giờ Việt Nam); rỗng là "lúc gửi" */
  collectedTime: string
  hasEvidence: boolean
}

export type ReceiptField = 'receiptNumber' | 'evidence' | 'collectedAt' | 'note'
export type ReceiptErrors = Partial<Record<ReceiptField, string>>

/** "9:5", "09.05", "0905" → "09:05"; không đọc được thì null */
export function normalizeTime(text: string) {
  const raw = text.trim().replace(/[.hH]/g, ':')
  const match = /^(\d{1,2}):?(\d{2})$/.exec(raw)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h > 23 || m > 59) return null
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Giờ thu dạng ISO giờ Việt Nam để gửi; null khi bỏ trống (backend lấy giờ gửi) */
export function collectedAtValue(collectedTime: string, today: string) {
  const time = normalizeTime(collectedTime)
  return time ? `${today}T${time}:00+07:00` : null
}

/**
 * Lỗi của form trước khi tải ảnh: số phiếu 1–100 ký tự, ghi chú ≤ 500, có ảnh, giờ thu (nếu ghi) đúng dạng, không sau giờ hiện tại
 * quá 5 phút và không trước lúc chọn tiền mặt (`cashChosenAt`)
 */
export function receiptFormErrors(
  form: ReceiptForm,
  { now, today, cashChosenAt }: { now: number; today: string; cashChosenAt: string | null | undefined },
): ReceiptErrors {
  const errors: ReceiptErrors = {}
  const number = form.receiptNumber.trim()
  if (!number) errors.receiptNumber = 'Ghi số in trên phiếu thu.'
  else if (number.length > RECEIPT_NUMBER_MAX) errors.receiptNumber = `Số phiếu thu tối đa ${RECEIPT_NUMBER_MAX} ký tự.`
  if (!form.hasEvidence) errors.evidence = 'Chụp hoặc chọn ảnh phiếu thu.'
  if (form.note.trim().length > RECEIPT_NOTE_MAX) errors.note = `Ghi chú tối đa ${RECEIPT_NOTE_MAX} ký tự.`
  if (form.collectedTime.trim()) {
    const value = collectedAtValue(form.collectedTime, today)
    if (!value) errors.collectedAt = 'Ghi giờ dạng 14:30, hoặc bỏ trống.'
    else {
      const at = Date.parse(value)
      if (at > now + COLLECTED_AT_SKEW_MS) errors.collectedAt = 'Thời điểm thu tiền không được sau giờ hiện tại.'
      else if (cashChosenAt && at < Date.parse(cashChosenAt) - 60_000)
        errors.collectedAt = 'Thời điểm thu tiền không được trước lúc chọn trả tiền mặt.'
    }
  }
  return errors
}

// ---------- Lỗi khi gửi phiếu thu ----------

type ErrorLike = {
  status?: number
  code?: string | null
  fieldErrors?: Record<string, string | string[]> | null
  retryAfter?: number | null
}

const asError = (error: unknown): ErrorLike => (typeof error === 'object' && error !== null ? (error as ErrorLike) : {})
const firstMessage = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** Tệp đã đăng ký mà không dùng được nữa: lần gửi sau tải lại đúng ảnh đã chọn */
const REUPLOAD_CODES = new Set([
  'FILE_NOT_FOUND',
  'FILE_NOT_VERIFIED',
  'FILE_WRONG_PURPOSE',
  'FILE_OBJECT_MISSING',
  'FILE_CONTENT_CHANGED',
])

/** Khoản đã đổi trạng thái: tải lại, đóng hộp gửi */
const RELOAD_CLOSE_CODES = new Set([
  'PAYMENT_CASH_RECEIPT_ALREADY_SUBMITTED',
  'PAYMENT_CASH_NOT_SELECTED',
  'PAYMENT_ALREADY_PAID',
  'CONTRACT_INSTALLMENT_ALREADY_PAID',
  'PAYMENT_CASH_RECEIPT_CONTEXT_MISMATCH',
  'CONTRACT_INSTALLMENT_NOT_PAYABLE',
  'PAYMENT_ATTEMPT_NOT_FOUND',
])

const RECEIPT_FIELDS: Record<string, ReceiptField> = {
  receiptNumber: 'receiptNumber',
  evidenceFileId: 'evidence',
  collectedAt: 'collectedAt',
  note: 'note',
}

export type SubmitFailure =
  /** Lỗi từng ô (VALIDATION_FAILED, số phiếu trùng) */
  | { action: 'fields'; fields: ReceiptErrors }
  /** Ảnh không dùng được cho phiếu này: bỏ ảnh, chụp ảnh khác */
  | { action: 'replace-evidence' }
  /** Tệp đã đăng ký hỏng / mất: giữ ảnh, lần gửi sau tải lại */
  | { action: 'reupload' }
  /** Lần trả tiền mặt đã đổi: tải lại khoản, giữ ảnh đã tải */
  | { action: 'reload-retry' }
  /** Khoản đã đổi trạng thái: tải lại, đóng hộp */
  | { action: 'reload-close' }
  /** Mất mạng, quá giờ, lỗi hệ thống: chưa biết đã gửi chưa, đọc lại khoản trước khi gửi lại */
  | { action: 'ambiguous' }
  | { action: 'rate-limited'; seconds: number }
  | { action: 'unavailable' }
  | { action: 'support' }
  | { action: 'forbidden' }
  | { action: 'gone' }
  | { action: 'message' }

export function submitFailure(error: unknown): SubmitFailure {
  const e = asError(error)
  const code = e.code ?? null
  const status = e.status ?? 0
  if (status === 429) return { action: 'rate-limited', seconds: e.retryAfter ?? 60 }
  if (code === 'SCHEMA_NOT_READY' || code === 'FEATURE_PENDING_MIGRATION') return { action: 'unavailable' }
  if (code === 'VALIDATION_FAILED') {
    const fields: ReceiptErrors = {}
    for (const [key, message] of Object.entries(e.fieldErrors ?? {})) {
      const field = RECEIPT_FIELDS[key]
      const text = firstMessage(message)
      if (field && text && !fields[field]) fields[field] = text
    }
    if (e.fieldErrors?.paymentAttemptId && Object.keys(fields).length === 0) return { action: 'reload-retry' }
    return { action: 'fields', fields }
  }
  if (code === 'PAYMENT_CASH_RECEIPT_DUPLICATE')
    return { action: 'fields', fields: { receiptNumber: 'Số phiếu thu này đã dùng cho một lần thanh toán khác.' } }
  if (code === 'PAYMENT_CASH_RECEIPT_EVIDENCE_REUSED' || code === 'FILE_NOT_OWNED')
    return { action: 'replace-evidence' }
  if (code && REUPLOAD_CODES.has(code)) return { action: 'reupload' }
  if (code === 'PAYMENT_CASH_RECEIPT_ATTEMPT_MISMATCH') return { action: 'reload-retry' }
  if (code && RELOAD_CLOSE_CODES.has(code)) return { action: 'reload-close' }
  if (code === 'PAYMENT_CASH_AMOUNT_MISMATCH') return { action: 'support' }
  if (status === 403) return { action: 'forbidden' }
  if (status === 404) return { action: 'gone' }
  if (status === 0 || status === 408 || status >= 500) return { action: 'ambiguous' }
  return { action: 'message' }
}
