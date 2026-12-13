import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import { allocationText, confirmErrorText, depositStepText, paidText } from '../src/lib/payment/display.ts'
import {
  agreementWithdrawal,
  canCancelInstallment,
  canConfirmCash,
  canOpenInstallment,
  cashConfirmBody,
  cashFormErrors,
  confirmFailure,
  expectedAmount,
  formatCountdown,
  installmentPollMs,
  isCheckoutUrl,
  isVerifiedInstallmentPaid,
  normalizeTime,
  pollWithBackoff,
  secondsLeft,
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
  ...extra,
})

const cash = () =>
  view({
    paymentState: 'AWAITING_CASH_CONFIRMATION',
    current: attempt({ method: 'CASH', qrCode: null, checkoutUrl: null, expiresAt: null }),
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

test('tiền mặt: kỹ thuật viên xác nhận trực tiếp khi lần trả tiền mặt còn mở, không phiếu thu', () => {
  assert.equal(canConfirmCash(cash()), true)
  assert.equal(canConfirmCash(view()), false)
  assert.equal(canConfirmCash(view({ paymentState: 'ONLINE_IN_PROGRESS', current: attempt() })), false)
  assert.equal(canConfirmCash({ ...cash(), current: attempt({ method: 'CASH', status: 'CANCELLED' }) }), false)
  // Không còn trường phiếu thu trong JSON: lần trả tiền mặt còn mở thì huỷ / đổi cách trả được
  assert.equal(canCancelInstallment(cash()), true)
  assert.equal('currentCashReceipt' in cash() || 'cashReceipts' in cash(), false)
  // Lựa chọn tiền mặt vừa đổi ở nơi khác (409): đọc lại khoản, không gửi lại lệnh cũ
  assert.deepEqual(confirmFailure(new ApiError('x', 409, 'PAYMENT_CASH_SELECTED')), { action: 'reload' })
  assert.deepEqual(confirmFailure(new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_CONTEXT_MISMATCH')), {
    action: 'reload',
  })
})

test('nhịp hỏi lại: QR 4 giây, chờ tiền mặt 1 phút, 429 thì giãn', () => {
  assert.equal(installmentPollMs(view({ paymentState: 'ONLINE_IN_PROGRESS' })), 4_000)
  assert.equal(installmentPollMs(cash()), 60_000)
  assert.equal(installmentPollMs(cash({ status: 'SUBMITTED' })), 60_000)
  assert.equal(installmentPollMs(view()), false)
  assert.equal(installmentPollMs(view({ paymentState: 'NOT_PAYABLE' })), false)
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

test('xác nhận tiền mặt: mã tham chiếu ≤ 100, ghi chú ≤ 500, ô trống không gửi', () => {
  assert.deepEqual(cashFormErrors({ reference: '', note: '' }), {})
  assert.deepEqual(Object.keys(cashFormErrors({ reference: 'x'.repeat(101), note: 'y'.repeat(501) })), [
    'paymentReference',
    'note',
  ])
  assert.deepEqual(cashFormErrors({ reference: 'x'.repeat(100), note: 'y'.repeat(500) }), {})
  assert.deepEqual(cashConfirmBody('pa1', 30_000_000, { reference: '  ', note: '' }), {
    paymentAttemptId: 'pa1',
    amount: 30_000_000,
  })
  assert.deepEqual(cashConfirmBody('pa1', 30_000_000, { reference: ' PT-9 ', note: ' Đủ tiền ' }), {
    paymentAttemptId: 'pa1',
    amount: 30_000_000,
    paymentReference: 'PT-9',
    note: 'Đủ tiền',
  })
  assert.equal(normalizeTime('9:5'), null)
  assert.equal(normalizeTime('9.05'), '09:05')
  assert.equal(normalizeTime('1430'), '14:30')
  assert.equal(normalizeTime('25:00'), null)
})

test('lỗi khi xác nhận tiền mặt: việc phải làm tiếp', () => {
  assert.deepEqual(confirmFailure(new ApiError('x', 0)), { action: 'ambiguous' })
  assert.deepEqual(confirmFailure(new ApiError('x', 502)), { action: 'ambiguous' })
  assert.deepEqual(confirmFailure(new ApiError('x', 429, null, 30)), { action: 'rate-limited', seconds: 30 })
  assert.deepEqual(confirmFailure(new ApiError('x', 503, 'SCHEMA_NOT_READY')), { action: 'unavailable' })
  assert.deepEqual(confirmFailure(new ApiError('x', 410, 'ENDPOINT_RETIRED')), { action: 'retired' })
  assert.deepEqual(confirmFailure(new ApiError('x', 403, 'FORBIDDEN')), { action: 'forbidden' })
  assert.deepEqual(confirmFailure(new ApiError('x', 404, 'PAYMENT_ATTEMPT_NOT_FOUND')), { action: 'reload' })
  assert.deepEqual(confirmFailure(new ApiError('x', 404, 'CONTRACT_NOT_FOUND')), { action: 'gone' })
  for (const code of [
    'PAYMENT_CASH_NOT_SELECTED',
    'PAYMENT_ALREADY_PAID',
    'PAYMENT_CASH_AMOUNT_MISMATCH',
    'PAYMENT_CASH_ITEM_NOT_PAYABLE',
    'CONTRACT_INSTALLMENT_NOT_PAYABLE',
  ])
    assert.equal(confirmFailure(new ApiError('x', 409, code)).action, 'reload', code)
  const duplicate = confirmFailure(new ApiError('x', 409, 'PAYMENT_CASH_RECEIPT_DUPLICATE'))
  assert.equal(duplicate.action, 'fields')
  assert.match(duplicate.fields.paymentReference, /đã dùng/)
  assert.deepEqual(
    confirmFailure(new ApiError('x', 400, 'VALIDATION_FAILED', null, { PaymentReference: ['Quá dài'] })),
    { action: 'fields', fields: { paymentReference: 'Quá dài' } },
  )
  // Mã lần trả hay số tiền sai: khoản đã đổi, tải lại chứ không gửi lại
  assert.equal(
    confirmFailure(new ApiError('x', 400, 'VALIDATION_FAILED', null, { paymentAttemptId: ['Sai'] })).action,
    'reload',
  )
  assert.equal(
    confirmFailure(new ApiError('x', 400, 'VALIDATION_FAILED', null, { amount: ['Bắt buộc'] })).action,
    'reload',
  )
})

// Intl chèn khoảng trắng không ngắt trước ký hiệu tiền
const plain = (text) => text.replace(/\s/g, ' ')

test('câu lỗi xác nhận tiền mặt: số phải thu, lỗi máy chủ kèm mã tra cứu, không phải mạng', () => {
  const mismatch = new ApiError('x', 409, 'PAYMENT_CASH_AMOUNT_MISMATCH', null, null, {
    expected: 30000000,
    received: 1,
  })
  assert.equal(expectedAmount(mismatch), 30_000_000)
  assert.match(plain(confirmErrorText(mismatch, confirmFailure(mismatch))), /Số tiền phải đúng 30\.000\.000 ₫/)
  const server = new ApiError('x', 500, null, null, null, null, null, 'trace-1')
  assert.match(confirmErrorText(server, confirmFailure(server)), /lỗi máy chủ 500, không phải do mạng/)
  assert.match(confirmErrorText(server, confirmFailure(server)), /Mã tra cứu: trace-1/)
  const offline = new ApiError('x', 0)
  assert.match(confirmErrorText(offline, confirmFailure(offline)), /mất kết nối hoặc mạng chậm/)
  const retired = new ApiError('x', 410, 'ENDPOINT_RETIRED')
  assert.ok(confirmErrorText(retired, confirmFailure(retired)).length > 0)
})

test('bước thu 30%: câu theo trạng thái, đã nhận khi backend báo PAID', () => {
  const awaiting = depositStepText(view())
  assert.equal(plain(awaiting.detail), 'Thu 30.000.000 ₫ bằng mã QR hoặc tiền mặt.')
  assert.equal(awaiting.done, false)
  assert.match(depositStepText(view({ paymentState: 'ONLINE_IN_PROGRESS' })).detail, /qua PayOS/)
  assert.match(depositStepText(cash()).detail, /xác nhận đã nhận tiền mặt/)
  // Business V4: khoản 30% chưa thu được khi hai bên chưa ký; không suy từ trạng thái hợp đồng
  assert.match(depositStepText(view({ paymentState: 'NOT_PAYABLE' })).detail, /khách và Smart Solar đã ký/)
  assert.match(
    depositStepText(view({ paymentState: 'NOT_PAYABLE', kind: 'BALANCE', sequence: 2 })).detail,
    /nghiệm thu/,
  )
  const confirmed = view({
    paymentState: 'PAID',
    installmentStatus: 'PAID',
    paidAt: '2026-12-02T08:10:00Z',
    current: attempt({ method: 'CASH', providerReference: 'CASH-123456' }),
  })
  assert.equal(paidText(confirmed), 'Đã xác nhận nhận tiền mặt, mã tham chiếu CASH-123456 lúc 02/12 15:10.')
  assert.equal(allocationText(null), null)
  assert.equal(
    plain(allocationText({ sequence: 1, amount: 31, installation: 30, maintenancePackages: 1, disasterPackages: 0 })),
    'Gồm chi phí lắp đặt 30 ₫, gói bảo trì 1 ₫.',
  )
})
