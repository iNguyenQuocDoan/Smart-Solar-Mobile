import type { CashConfirmRequest, CashReceiptView, InstallmentPaymentView } from '@/lib/api/types'

// Luật thu từng khoản (30% / 70%) của hợp đồng 30/70, đơn gói và báo giá sửa chữa trả tiền mặt. Chỉ "đã trả" khi backend báo PAID;
// trang PayOS chuyển về, khách nói đã quét, hay hợp đồng đã ký đều không đủ. Business V4: kỹ thuật viên được giao xác nhận đã nhận
// tiền mặt bằng một lệnh và khoản thành đã trả ngay (không chụp phiếu thu, không chờ kinh doanh). Chỉ để bật / tắt nút; backend
// vẫn kiểm lại. Không import giá trị qua "@/" để chạy được bằng node --test

/** Khoản 30% luôn là khoản số 1, khoản 70% là khoản số 2 */
export const DEPOSIT_SEQUENCE = 1
export const BALANCE_SEQUENCE = 2

/** Mã tham chiếu (số phiếu thu giấy nếu có) và ghi chú khi xác nhận tiền mặt */
export const CASH_REFERENCE_MAX = 100
export const CASH_NOTE_MAX = 500

/** Hỏi lại khi khách đang quét mã (backend đối soát với PayOS mỗi lần đọc) */
export const ONLINE_POLL_MS = 4_000
/** Hỏi lại khi chờ xác nhận tiền mặt (khách có thể đổi cách trả, kỹ thuật viên xác nhận ở máy khác) */
export const CASH_POLL_MS = 60_000
/** Bị giới hạn số lần (429) mà backend không gửi Retry-After */
export const RATE_LIMIT_BACKOFF_MS = 60_000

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

// ---------- Tiền mặt ----------

type CashView = Pick<InstallmentPaymentView, 'paymentState' | 'current' | 'currentCashReceipt' | 'cashReceipts'>

/** Phiếu thu cũ của lần trả đang mở (bỏ phiếu của lần khác nếu có) */
export function currentReceipt(view: CashView | null | undefined): CashReceiptView | null {
  const receipt = view?.currentCashReceipt ?? null
  if (!receipt) return null
  const attemptId = view?.current?.paymentAttemptId
  return attemptId && receipt.paymentAttemptId !== attemptId ? null : receipt
}

/**
 * Phiếu thu gửi trước Business V4 còn mở (SUBMITTED): khách đã báo trả. Trong lúc đó không huỷ / đổi sang PayOS được (backend 409
 * PAYMENT_CASH_RECEIPT_UNDER_REVIEW); kỹ thuật viên xác nhận đã nhận tiền thì phiếu được đóng
 */
export const legacyOpenReceipt = (view: CashView | null | undefined) => {
  const receipt = currentReceipt(view)
  return view?.paymentState === 'AWAITING_CASH_CONFIRMATION' && receipt?.status === 'SUBMITTED' ? receipt : null
}

export const cashReceiptUnderReview = (view: CashView | null | undefined) => legacyOpenReceipt(view) !== null

/** Khoản đã trả bằng phiếu thu cũ kinh doanh đã xác nhận (trước V4) */
export function acceptedReceipt(view: CashView | null | undefined) {
  const receipt = currentReceipt(view)
  return view?.paymentState === 'PAID' && receipt?.status === 'ACCEPTED' ? receipt : null
}

const OPEN_ATTEMPT = ['PENDING', 'PROCESSING']

/** Xác nhận đã nhận tiền mặt được: khoản đang chờ tiền mặt và lần trả tiền mặt còn mở */
export const canConfirmCash = (
  view: { paymentState: string; current: { method: string; status: string } | null } | null | undefined,
) =>
  view?.paymentState === 'AWAITING_CASH_CONFIRMATION' &&
  view.current?.method === 'CASH' &&
  OPEN_ATTEMPT.includes(view.current.status)

/** Mọi phiếu thu cũ, mới nhất trước (chỉ để xem) */
export const receiptHistory = (view: Pick<InstallmentPaymentView, 'cashReceipts'> | null | undefined) =>
  [...(view?.cashReceipts ?? [])].sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))

// ---------- Nhịp hỏi lại ----------

/** QR đang chờ: 4 giây; chờ tiền mặt: 1 phút; còn lại thôi hỏi */
export function installmentPollMs(
  view: Pick<InstallmentPaymentView, 'paymentState'> | null | undefined,
): number | false {
  if (view?.paymentState === 'ONLINE_IN_PROGRESS') return ONLINE_POLL_MS
  if (view?.paymentState === 'AWAITING_CASH_CONFIRMATION') return CASH_POLL_MS
  return false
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

// ---------- Giờ gõ tay (lịch thi công dùng chung) ----------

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

// ---------- Xác nhận đã nhận tiền mặt ----------

export type CashForm = { reference: string; note: string }
export type CashField = 'amount' | 'paymentReference' | 'note'
export type CashErrors = Partial<Record<CashField, string>>

/** Mã tham chiếu và ghi chú đều không bắt buộc; chỉ kiểm độ dài */
export function cashFormErrors(form: CashForm): CashErrors {
  const errors: CashErrors = {}
  if (form.reference.trim().length > CASH_REFERENCE_MAX)
    errors.paymentReference = `Mã tham chiếu tối đa ${CASH_REFERENCE_MAX} ký tự.`
  if (form.note.trim().length > CASH_NOTE_MAX) errors.note = `Ghi chú tối đa ${CASH_NOTE_MAX} ký tự.`
  return errors
}

/** Số tiền luôn là số phải thu backend trả (không cho sửa); ô trống thì không gửi */
export function cashConfirmBody(paymentAttemptId: string, amount: number, form: CashForm): CashConfirmRequest {
  const reference = form.reference.trim()
  const note = form.note.trim()
  return {
    paymentAttemptId,
    amount,
    ...(reference ? { paymentReference: reference } : {}),
    ...(note ? { note } : {}),
  }
}

type ErrorLike = {
  status?: number
  code?: string | null
  fieldErrors?: Record<string, string | string[]> | null
  details?: unknown
  retryAfter?: number | null
}

const asError = (error: unknown): ErrorLike => (typeof error === 'object' && error !== null ? (error as ErrorLike) : {})
const firstMessage = (value: unknown) =>
  typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined

/** Khoản đã đổi so với màn đang mở: tải lại, không gửi lại lệnh cũ */
const RELOAD_CODES = new Set([
  'PAYMENT_CASH_NOT_SELECTED',
  'PAYMENT_ALREADY_PAID',
  'PAYMENT_CASH_RECEIPT_CONTEXT_MISMATCH',
  'PAYMENT_CASH_AMOUNT_MISMATCH',
  'PAYMENT_CASH_ITEM_NOT_PAYABLE',
  'PAYMENT_ATTEMPT_NOT_FOUND',
  'CONTRACT_INSTALLMENT_ALREADY_PAID',
  'CONTRACT_INSTALLMENT_NOT_PAYABLE',
])

const CASH_FIELDS: CashField[] = ['amount', 'paymentReference', 'note']

export type ConfirmFailure =
  /** Lỗi từng ô (VALIDATION_FAILED, mã tham chiếu đã dùng) */
  | { action: 'fields'; fields: CashErrors }
  /** Khoản đã đổi (huỷ, hết hạn, người khác đã xác nhận, số tiền đổi): tải lại */
  | { action: 'reload' }
  /** Mất mạng, quá giờ, lỗi máy chủ: chưa biết đã ghi chưa, đọc lại khoản trước khi bấm lại */
  | { action: 'ambiguous' }
  | { action: 'rate-limited'; seconds: number }
  | { action: 'unavailable' }
  /** 404: không phụ trách khoản này */
  | { action: 'gone' }
  | { action: 'forbidden' }
  /** 410: ứng dụng đang gọi đường cũ */
  | { action: 'retired' }
  | { action: 'message' }

export function confirmFailure(error: unknown): ConfirmFailure {
  const e = asError(error)
  const code = e.code ?? null
  const status = e.status ?? 0
  if (status === 429) return { action: 'rate-limited', seconds: e.retryAfter ?? 60 }
  if (code === 'ENDPOINT_RETIRED' || status === 410) return { action: 'retired' }
  if (code === 'SCHEMA_NOT_READY' || code === 'FEATURE_PENDING_MIGRATION' || status === 503)
    return { action: 'unavailable' }
  if (code === 'PAYMENT_CASH_RECEIPT_DUPLICATE')
    return { action: 'fields', fields: { paymentReference: 'Mã tham chiếu này đã dùng. Đổi mã khác hoặc để trống.' } }
  if (code === 'VALIDATION_FAILED' || status === 400) {
    // Lỗi từng ô có thể ở `fieldErrors` hoặc `details`
    const sources = [e.fieldErrors ?? {}, (e.details && typeof e.details === 'object' ? e.details : {}) as object]
    const fields: CashErrors = {}
    for (const source of sources)
      for (const [key, value] of Object.entries(source)) {
        const field = CASH_FIELDS.find((f) => f.toLowerCase() === key.toLowerCase())
        const text = firstMessage(value)
        if (field && text && !fields[field]) fields[field] = text
      }
    const attemptChanged = sources.some((source) =>
      Object.keys(source).some((k) => k.toLowerCase() === 'paymentattemptid'),
    )
    if (attemptChanged || fields.amount) return { action: 'reload' }
    if (Object.keys(fields).length > 0) return { action: 'fields', fields }
    return { action: 'message' }
  }
  if (code && RELOAD_CODES.has(code)) return { action: 'reload' }
  if (status === 403) return { action: 'forbidden' }
  if (status === 404) return { action: 'gone' }
  if (status === 0 || status === 408 || status >= 500) return { action: 'ambiguous' }
  return { action: 'message' }
}

/** Số tiền backend mong đợi khi báo PAYMENT_CASH_AMOUNT_MISMATCH (`details.expected`) */
export function expectedAmount(error: unknown): number | null {
  const details = asError(error).details as { expected?: unknown } | null | undefined
  const value = details && typeof details === 'object' ? Number(details.expected) : NaN
  return Number.isFinite(value) ? value : null
}
