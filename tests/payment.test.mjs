import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import { allocationText, depositStepText, paidText, submitErrorText } from '../src/lib/payment/display.ts'
import {
  agreementWithdrawal,
  canCancelInstallment,
  canOpenInstallment,
  canSubmitReceipt,
  cashReceiptUnderReview,
  collectedAtValue,
  formatCountdown,
  installmentPollMs,
  isCheckoutUrl,
  isVerifiedInstallmentPaid,
  normalizeTime,
  pollWithBackoff,
  receiptFormErrors,
  secondsLeft,
  submitFailure,
  technicianReceiptStep,
} from '../src/lib/payment/rules.ts'

const attempt = (extra = {}) => ({
  paymentAttemptId: 'pa1',
  contractId: 'c1',
  orderCode: 123456,
  amount: 30_000_000,
  currency: 'VND',
  status: 'PENDING',
  checkoutUrl: 'https://pay.payos.vn/web/abc',
  qrCode: '000201010212...',
  expiresAt: '2026-12-02T08:15:00Z',
  paidAt: null,
  createdAt: '2026-12-02T08:00:00Z',
  method: 'ONLINE',
  ...extra,
})

const receipt = (extra = {}) => ({
  cashReceiptId: 'r1',
  paymentAttemptId: 'pa1',
  contractId: 'c1',
  contractInstallmentId: 'i1',
  amount: 30_000_000,
  receiptNumber: 'PT-001',
  collectedByUserId: 'u1',
  collectedAt: '2026-12-02T08:05:00Z',
  evidenceFileId: 'f1',
  note: null,
  status: 'SUBMITTED',
  submittedAt: '2026-12-02T08:06:00Z',
  reviewedByUserId: null,
  reviewedAt: null,
  reviewReason: null,
  revision: 1,
  ...extra,
})

const view = (extra = {}) => ({
  contractId: 'c1',
  contractNumber: 'HD-001',
  installmentId: 'i1',
  sequence: 1,
  kind: 'DEPOSIT',
  amount: 30_000_000,
  currency: 'VND',
  installmentStatus: 'DUE',
  dueAt: null,
  overdue: false,
  paidAt: null,
  paidLate: false,
  paymentState: 'AWAITING_PAYMENT',
  current: null,
  attempts: [],
  cashReceipts: [],
  currentCashReceipt: null,
  ...extra,
})

const cash = (receiptExtra) =>
  view({
    paymentState: 'AWAITING_CASH_CONFIRMATION',
    current: attempt({ method: 'CASH', qrCode: null, checkoutUrl: null, expiresAt: null }),
    currentCashReceipt: receiptExtra ? receipt(receiptExtra) : null,
    cashReceipts: receiptExtra ? [receipt(receiptExtra)] : [],
  })

test('mở, huỷ, đã trả theo trạng thái backend', () => {
  assert.equal(canOpenInstallment(view()), true)
  assert.equal(canOpenInstallment(view({ paymentState: 'NOT_PAYABLE' })), false)
  assert.equal(canCancelInstallment(view({ paymentState: 'ONLINE_IN_PROGRESS' })), true)
  assert.equal(canCancelInstallment(cash()), true)
  assert.equal(isVerifiedInstallmentPaid(view({ paymentState: 'PAID', installmentStatus: 'PAID' })), true)
  // Trang PayOS chuyển về hay lần trả đã PAID mà khoản chưa ghi PAID thì chưa coi là đã trả
  assert.equal(isVerifiedInstallmentPaid(view({ paymentState: 'PAID', installmentStatus: 'DUE' })), false)
})

test('khách đổi ý: được khi chưa mở thanh toán và chưa nhận tiền', () => {
  assert.equal(agreementWithdrawal(view()), 'allowed')
  assert.equal(agreementWithdrawal(null), 'allowed')
  assert.equal(agreementWithdrawal(view({ paymentState: 'ONLINE_IN_PROGRESS' })), 'payment-open')
  assert.equal(agreementWithdrawal(cash()), 'payment-open')
  assert.equal(agreementWithdrawal(view({ paymentState: 'PAID', installmentStatus: 'PAID' })), 'deposit-paid')
})

test('phiếu thu: chụp, đã gửi, bị yêu cầu bổ sung, máy chủ cũ', () => {
  assert.equal(technicianReceiptStep(cash()), 'capture')
  assert.equal(canSubmitReceipt(cash()), true)
  assert.equal(technicianReceiptStep(cash({ status: 'SUBMITTED' })), 'submitted')
  assert.equal(canSubmitReceipt(cash({ status: 'SUBMITTED' })), false)
  assert.equal(cashReceiptUnderReview(cash({ status: 'SUBMITTED' })), true)
  assert.equal(technicianReceiptStep(cash({ status: 'REJECTED', reviewReason: 'Ảnh mờ' })), 'rejected')
  assert.equal(canSubmitReceipt(cash({ status: 'REJECTED' })), true)
  // Phiếu của lần thanh toán khác thì không tính
  assert.equal(technicianReceiptStep(cash({ status: 'SUBMITTED', paymentAttemptId: 'khác' })), 'capture')
  assert.equal(technicianReceiptStep({ ...cash(), cashReceipts: undefined }), 'unsupported')
  assert.equal(technicianReceiptStep(view()), 'none')
})

test('nhịp hỏi lại: QR 4 giây, phiếu chờ 15 giây, bị yêu cầu bổ sung thì thôi, 429 thì giãn', () => {
  assert.equal(installmentPollMs(view({ paymentState: 'ONLINE_IN_PROGRESS' })), 4_000)
  assert.equal(installmentPollMs(cash({ status: 'SUBMITTED' })), 15_000)
  assert.equal(installmentPollMs(cash({ status: 'REJECTED' })), false)
  assert.equal(installmentPollMs(cash()), 60_000)
  assert.equal(installmentPollMs(view()), false)
  assert.equal(pollWithBackoff(4_000, { status: 429, retryAfter: 90 }), 90_000)
  assert.equal(pollWithBackoff(4_000, { status: 429 }), 60_000)
  assert.equal(pollWithBackoff(4_000, null), 4_000)
  assert.equal(pollWithBackoff(false, { status: 429 }), false)
})

test('mã QR: hạn còn lại, đếm ngược, chỉ mở link https', () => {
  const now = Date.parse('2026-12-02T08:00:00Z')
  assert.equal(secondsLeft('2026-12-02T08:14:05Z', now), 845)
  assert.equal(secondsLeft('2026-12-02T07:00:00Z', now), 0)
  assert.equal(secondsLeft(null, now), null)
  assert.equal(formatCountdown(845), '14:05')
  assert.equal(formatCountdown(3725), '1:02:05')
  assert.equal(isCheckoutUrl('https://pay.payos.vn/web/abc'), true)
  assert.equal(isCheckoutUrl('http://pay.payos.vn'), false)
  assert.equal(isCheckoutUrl('javascript:alert(1)'), false)
  assert.equal(isCheckoutUrl(null), false)
})

test('form phiếu thu: số phiếu, ảnh, giờ thu', () => {
  const now = Date.parse('2026-12-02T08:00:00Z') // 15:00 giờ Việt Nam
  const opts = { now, today: '2026-12-02', cashChosenAt: '2026-12-02T07:00:00Z' }
  const form = { receiptNumber: ' PT-001 ', note: '', collectedTime: '', hasEvidence: true }
  assert.deepEqual(receiptFormErrors(form, opts), {})
  assert.deepEqual(Object.keys(receiptFormErrors({ ...form, receiptNumber: ' ', hasEvidence: false }, opts)), [
    'receiptNumber',
    'evidence',
  ])
  assert.equal(normalizeTime('9:5'), null)
  assert.equal(normalizeTime('9.05'), '09:05')
  assert.equal(normalizeTime('1430'), '14:30')
  assert.equal(normalizeTime('25:00'), null)
  assert.equal(collectedAtValue('14:30', '2026-12-02'), '2026-12-02T14:30:00+07:00')
  assert.equal(collectedAtValue('', '2026-12-02'), null)
  assert.equal(receiptFormErrors({ ...form, collectedTime: '14:50' }, opts).collectedAt, undefined)
  assert.match(receiptFormErrors({ ...form, collectedTime: '16:00' }, opts).collectedAt, /sau giờ hiện tại/)
  assert.match(receiptFormErrors({ ...form, collectedTime: '13:00' }, opts).collectedAt, /trước lúc chọn/)
  assert.match(receiptFormErrors({ ...form, collectedTime: 'abc' }, opts).collectedAt, /14:30/)
})

test('lỗi khi gửi phiếu thu: việc phải làm tiếp', () => {
  assert.deepEqual(submitFailure(new ApiError('x', 0)), { action: 'ambiguous' })
  assert.deepEqual(submitFailure(new ApiError('x', 429, null, 30)), { action: 'rate-limited', seconds: 30 })
  assert.equal(submitFailure(new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_DUPLICATE')).action, 'fields')
  assert.equal(submitFailure(new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_EVIDENCE_REUSED')).action, 'replace-evidence')
  assert.equal(submitFailure(new ApiError('x', 409, 'FILE_OBJECT_MISSING')).action, 'reupload')
  assert.equal(submitFailure(new ApiError('x', 409, 'PAYMENT_ALREADY_PAID')).action, 'reload-close')
  assert.equal(submitFailure(new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_ATTEMPT_MISMATCH')).action, 'reload-retry')
  const fields = submitFailure(
    new ApiError('x', 400, 'VALIDATION_FAILED', null, { receiptNumber: ['Quá dài'], collectedAt: ['Sai giờ'] }),
  )
  assert.deepEqual(fields, { action: 'fields', fields: { receiptNumber: 'Quá dài', collectedAt: 'Sai giờ' } })
  assert.equal(
    submitFailure(new ApiError('x', 400, 'VALIDATION_FAILED', null, { paymentAttemptId: ['Sai'] })).action,
    'reload-retry',
  )
  const reused = new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_EVIDENCE_REUSED')
  assert.match(submitErrorText(reused, submitFailure(reused)), /Chụp lại phiếu thu/)
})

// Intl chèn khoảng trắng không ngắt trước ký hiệu tiền
const plain = (text) => text.replace(/\s/g, ' ')

test('bước thu 30%: câu theo trạng thái, đã nhận khi backend báo PAID', () => {
  const awaiting = depositStepText(view())
  assert.equal(plain(awaiting.detail), 'Thu 30.000.000 ₫ bằng mã QR hoặc tiền mặt.')
  assert.equal(awaiting.done, false)
  assert.match(depositStepText(view({ paymentState: 'ONLINE_IN_PROGRESS' })).detail, /quét mã QR/)
  assert.match(depositStepText(cash()).detail, /Chụp phiếu thu/)
  assert.match(depositStepText(cash({ status: 'SUBMITTED' })).detail, /chờ kinh doanh/)
  const paid = view({
    paymentState: 'PAID',
    installmentStatus: 'PAID',
    paidAt: '2026-12-02T08:10:00Z',
    current: attempt({ method: 'CASH' }),
    currentCashReceipt: receipt({ status: 'ACCEPTED' }),
  })
  assert.equal(depositStepText(paid).done, true)
  assert.equal(paidText(paid), 'Kinh doanh đã xác nhận phiếu thu PT-001 lúc 02/12 15:10.')
  assert.equal(allocationText(null), null)
  assert.equal(
    plain(allocationText({ sequence: 1, amount: 31, installation: 30, maintenancePackages: 1, disasterPackages: 0 })),
    'Gồm chi phí lắp đặt 30 ₫, gói bảo trì 1 ₫.',
  )
})

test('lỗi khi gửi phiếu thu: lỗi máy chủ không bị báo là mạng yếu', () => {
  const server = new ApiError('x', 500)
  assert.match(submitErrorText(server, submitFailure(server)), /lỗi máy chủ 500, không phải do mạng/)
  const offline = new ApiError('x', 0)
  assert.match(submitErrorText(offline, submitFailure(offline)), /mất kết nối hoặc mạng chậm/)
})
