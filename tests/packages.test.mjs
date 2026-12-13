import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import {
  AMBIGUOUS_PURCHASE_TEXT,
  RESELECT_CODES,
  isAmbiguousFailure,
  packageErrorMessage,
  panelLabel,
  paymentOutcome,
  paymentStatusMeta,
  purchaseBlockText,
  scopeText,
  subscriptionStatusMeta,
  unitPriceText,
} from '../src/lib/packages/display.ts'
import {
  canCancel,
  disasterCatalog,
  hasSelectionErrors,
  isPayableAttempt,
  isRenewable,
  legacyPurchaseBody,
  mayRenew,
  panelPurchaseBody,
  parseUnits,
  paymentPollMs,
  pendingAttempt,
  perPanelPackagesOfKind,
  purchaseBlock,
  purchaseContracts,
  renewalBody,
  renewalPackage,
  renewalPanels,
  selectionErrors,
  selectionUnits,
  splitSubscriptions,
} from '../src/lib/packages/rules.ts'

const D = 'DISASTER_PROTECTION'

const pkg = (extra = {}) => ({
  packageId: 'p1',
  kind: D,
  name: 'Bảo vệ thiên tai 12 tháng',
  description: null,
  price: 700_000,
  durationMonths: 12,
  visitMonths: [],
  coveredDisasterTypes: ['STORM', 'FLOOD'],
  coveragePercent: 80,
  perIncidentLimit: 10_000_000,
  termLimit: 20_000_000,
  isActive: true,
  revision: 1,
  imageUrl: null,
  pricingUnit: 'PER_PANEL',
  ...extra,
})

const panel = (assetId, extra = {}) => ({
  assetId,
  manufacturer: 'JA Solar',
  model: 'JAM72',
  serialNumber: `SN-${assetId}`,
  isLot: false,
  quantity: 1,
  positionCode: null,
  coverage: [{ kind: D, heldUnits: 0, availableUnits: 1 }],
  ...extra,
})

const coverage = (extra = {}) => ({
  contractId: 'c1',
  projectId: 'pr1',
  contractFullyPaid: true,
  handedOver: true,
  canPurchase: true,
  reason: null,
  panels: [
    panel('a1'),
    panel('a2', { coverage: [{ kind: D, heldUnits: 1, availableUnits: 0 }] }),
    panel('lot', {
      serialNumber: null,
      isLot: true,
      quantity: 10,
      coverage: [{ kind: D, heldUnits: 4, availableUnits: 6 }],
    }),
  ],
  kinds: [
    {
      kind: D,
      activePanelUnits: 12,
      heldUnits: 5,
      availableUnits: 7,
      blocker: null,
      renewableSubscriptionIds: ['s-old'],
    },
  ],
  perPanelPackages: [pkg(), pkg({ packageId: 'p2', name: 'Gói cũ', isActive: false })],
  ...extra,
})

const sub = (extra = {}) => ({
  subscriptionId: 's1',
  contractId: 'c1',
  projectId: 'pr1',
  kind: D,
  status: 'ACTIVE',
  packageName: 'Bảo vệ thiên tai 12 tháng',
  price: 1_400_000,
  durationMonths: 12,
  visitMonths: [],
  coveredDisasterTypes: ['STORM'],
  coveragePercent: 80,
  perIncidentLimit: null,
  termLimit: null,
  startsAt: '2026-01-01T00:00:00+07:00',
  endsAt: '2027-01-01T00:00:00+07:00',
  coverageStartsAt: '2026-01-15T00:00:00+07:00',
  supportReserved: 0,
  supportConsumed: 0,
  supportAvailable: null,
  checkoutExpiresAt: null,
  currentPaymentAttemptId: null,
  paidAt: null,
  cancellationRequestedAt: null,
  coverageScope: 'PANEL',
  unitPrice: 700_000,
  coveredUnits: 2,
  coveredPanels: [],
  contractServicePackageId: null,
  renewsSubscriptionId: null,
  ...extra,
})

test('gói thiên tai: danh mục: chỉ gói bảo vệ thiên tai đang bán, không thêm gói', () => {
  const list = [pkg(), pkg({ packageId: 'm', kind: 'MAINTENANCE' }), pkg({ packageId: 'off', isActive: false })]
  assert.deepEqual(
    disasterCatalog(list).map((p) => p.packageId),
    ['p1'],
  )
  assert.deepEqual(disasterCatalog([]), [])
  assert.equal(unitPriceText(700_000, 'PER_PANEL').endsWith('/tấm pin'), true)
  assert.equal(unitPriceText(2_000_000, 'PER_INSTALLATION_LEGACY').endsWith('/hệ thống'), true)
})

test('gói thiên tai: hợp đồng chọn được: theo tấm pin bỏ bản đã thay; gói cũ chỉ hợp đồng đã thanh toán', () => {
  const contracts = [
    { contractId: 'a', status: 'PAID' },
    { contractId: 'b', status: 'SIGNED' },
    { contractId: 'c', status: 'SUPERSEDED' },
  ]
  assert.deepEqual(
    purchaseContracts(contracts, true).map((c) => c.contractId),
    ['a', 'b'],
  )
  assert.deepEqual(
    purchaseContracts(contracts, false).map((c) => c.contractId),
    ['a'],
  )
})

test('gói thiên tai: chặn mua theo cờ backend', () => {
  assert.equal(purchaseBlock(coverage(), D), null)
  assert.equal(purchaseBlock(coverage({ contractFullyPaid: false }), D), 'not-paid')
  assert.equal(purchaseBlock(coverage({ handedOver: false }), D), 'not-handed-over')
  assert.equal(purchaseBlock(coverage({ reason: 'The installation was cancelled.' }), D), 'cancelled')
  assert.equal(purchaseBlock(coverage({ panels: [] }), D), 'no-panels')
  assert.equal(purchaseBlock(coverage({ kinds: [] }), D), 'sold-out')
  const blocked = coverage().kinds.map((k) => ({ ...k, blocker: 'Installation-wide term in force', availableUnits: 0 }))
  assert.equal(purchaseBlock(coverage({ kinds: blocked }), D), 'kind-blocked')
  const soldOut = coverage().kinds.map((k) => ({ ...k, availableUnits: 0 }))
  assert.equal(purchaseBlock(coverage({ kinds: soldOut }), D), 'sold-out')
  assert.match(purchaseBlockText('not-handed-over', D), /bàn giao/)
})

test('gói thiên tai: chọn tấm pin: giới hạn từng dòng và tổng theo số backend trả', () => {
  const view = coverage()
  assert.equal(hasSelectionErrors(selectionErrors(view, D, {})), true)
  assert.equal(selectionErrors(view, D, {}).total, 'Chọn ít nhất một tấm pin.')
  assert.equal(hasSelectionErrors(selectionErrors(view, D, { a1: 1, lot: 6 })), false)
  assert.match(selectionErrors(view, D, { lot: 7 }).rows.lot, /tối đa 6/)
  assert.match(selectionErrors(view, D, { a2: 1 }).rows.a2, /không còn mua thêm/)
  assert.match(selectionErrors(view, D, { lot: Number.NaN }).rows.lot, /số nguyên/)
  assert.match(selectionErrors(view, D, { gone: 1 }).rows.gone, /không còn trong danh sách/)
  const tight = coverage({ kinds: [{ ...view.kinds[0], availableUnits: 3 }] })
  assert.match(selectionErrors(tight, D, { a1: 1, lot: 6 }).total, /chỉ còn mua được 3 tấm/)
  assert.equal(selectionUnits({ a1: 1, lot: 6, x: 0, y: Number.NaN }), 7)
  assert.equal(parseUnits(''), 0)
  assert.equal(parseUnits(' 4 '), 4)
  assert.ok(Number.isNaN(parseUnits('2.5')))
  assert.ok(Number.isNaN(parseUnits('-1')))
})

test('gói thiên tai: body mua theo tấm pin: includeContract false, quantity = tổng, mỗi tấm một lần', () => {
  const body = panelPurchaseBody({
    contractId: 'c1',
    kind: D,
    packageId: 'p1',
    selection: { a1: 1, lot: 6, a2: 0 },
    paymentMethod: 'ONLINE',
  })
  assert.deepEqual(body, {
    contractId: 'c1',
    disasterPackageId: 'p1',
    includeContract: false,
    paymentMethod: 'ONLINE',
    quantity: 7,
    targetAssets: [
      { assetId: 'a1', units: 1 },
      { assetId: 'lot', units: 6 },
    ],
  })
})

test('gói thiên tai: body gói cũ không kèm quantity / targetAssets / renewsSubscriptionId', () => {
  const body = legacyPurchaseBody({ contractId: 'c1', kind: D, packageId: 'old', paymentMethod: 'CASH' })
  assert.deepEqual(body, {
    contractId: 'c1',
    disasterPackageId: 'old',
    includeContract: false,
    paymentMethod: 'CASH',
  })
  assert.equal('quantity' in body || 'targetAssets' in body || 'renewsSubscriptionId' in body, false)
})

test('gói thiên tai: thanh toán: chỉ PAID của backend là đã trả; tiền mặt không có QR, hỏi thưa', () => {
  assert.equal(isPayableAttempt('PENDING'), true)
  assert.equal(isPayableAttempt('PROCESSING'), true)
  assert.equal(isPayableAttempt('PAID'), false)
  assert.equal(paymentPollMs({ status: 'PENDING', method: 'ONLINE' }), 10_000)
  assert.equal(paymentPollMs({ status: 'PENDING', method: 'CASH' }), 60_000)
  assert.equal(paymentPollMs({ status: 'PAID', method: 'ONLINE' }), false)
  assert.equal(paymentPollMs(undefined), false)
  assert.equal(paymentOutcome({ status: 'PENDING', method: 'ONLINE' }), null)
  assert.equal(paymentOutcome({ status: 'PAID', method: 'CASH' }).tone, 'success')
  assert.match(paymentOutcome({ status: 'PAID', method: 'CASH' }).text, /Kỹ thuật viên đã xác nhận nhận tiền mặt/)
  assert.equal(paymentStatusMeta('PENDING', 'CASH').label, 'Chờ kỹ thuật viên xác nhận nhận tiền')
  assert.equal(paymentStatusMeta('PENDING', 'ONLINE').label, 'Chờ thanh toán')
  assert.equal(paymentOutcome({ status: 'REVIEW_REQUIRED', method: 'ONLINE' }).tone, 'warning')
})

test('gói thiên tai: đơn chờ trả mở lại được sau khi rời app; đơn đã xong thì không', () => {
  assert.equal(pendingAttempt(sub({ status: 'AWAITING_PAYMENT', currentPaymentAttemptId: 'pa1' })), 'pa1')
  assert.equal(pendingAttempt(sub({ status: 'PAID', currentPaymentAttemptId: 'pa1' })), null)
  assert.equal(subscriptionStatusMeta('AWAITING_PAYMENT').tone, 'danger')
  assert.equal(subscriptionStatusMeta('ACTIVE').label, 'Đang hiệu lực')
})

test('gói thiên tai: gói của tôi: gói thiên tai tách khỏi gói bảo trì cũ, việc cần làm lên đầu', () => {
  const list = [
    sub({ subscriptionId: 'x', status: 'EXPIRED' }),
    sub({ subscriptionId: 'm', kind: 'MAINTENANCE', status: 'ACTIVE' }),
    sub({ subscriptionId: 'y', status: 'AWAITING_PAYMENT' }),
  ]
  const { disaster, history } = splitSubscriptions(list)
  assert.deepEqual(
    disaster.map((s) => s.subscriptionId),
    ['y', 'x'],
  )
  assert.deepEqual(
    history.map((s) => s.subscriptionId),
    ['m'],
  )
  assert.match(scopeText(sub()), /Bảo vệ 2 tấm pin/)
  assert.equal(scopeText(sub({ coverageScope: 'INSTALLATION' })), 'Áp dụng cho toàn bộ công trình.')
})

test('gói thiên tai: gia hạn: chỉ kỳ PANEL còn hiệu lực; được hay không theo renewableSubscriptionIds', () => {
  const now = Date.parse('2026-06-01T00:00:00+07:00')
  assert.equal(mayRenew(sub(), now), true)
  assert.equal(mayRenew(sub({ coverageScope: 'INSTALLATION' }), now), false)
  assert.equal(mayRenew(sub({ status: 'AWAITING_PAYMENT' }), now), false)
  assert.equal(mayRenew(sub({ endsAt: '2026-05-01T00:00:00+07:00' }), now), false)
  assert.equal(isRenewable(coverage(), D, 's-old'), true)
  assert.equal(isRenewable(coverage(), D, 's1'), false)
  const sellable = perPanelPackagesOfKind(coverage(), D)
  assert.deepEqual(
    sellable.map((p) => p.packageId),
    ['p1'],
  )
  assert.equal(renewalPackage(sellable, '', 'Bảo vệ thiên tai 12 tháng')?.packageId, 'p1')
  assert.equal(renewalPackage([], '', 'x'), undefined)
})

test('gói thiên tai: body gia hạn: có renewsSubscriptionId, không targetAssets; tấm đã thay không gia hạn', () => {
  const body = renewalBody({
    contractId: 'c1',
    kind: D,
    packageId: 'p1',
    renewsSubscriptionId: 's1',
    paymentMethod: 'ONLINE',
  })
  assert.equal(body.renewsSubscriptionId, 's1')
  assert.equal(body.includeContract, false)
  assert.equal('targetAssets' in body || 'quantity' in body, false)
  const allocation = (id, status, units = 1) => ({
    allocationId: id,
    assetId: id,
    unitCount: units,
    manufacturer: 'JA',
    model: 'M',
    serialNumber: null,
    isLot: units > 1,
    assetStatus: status,
  })
  const r = renewalPanels(
    sub({ coveredPanels: [allocation('a', 'ACTIVE'), allocation('b', 'REPLACED'), allocation('c', 'ACTIVE', 3)] }),
  )
  assert.equal(r.units, 4)
  assert.equal(r.dropped, 1)
})

test('gói thiên tai: huỷ: chỉ đơn chưa trả tiền; gói đã trả báo không huỷ được', () => {
  assert.equal(canCancel(sub({ status: 'AWAITING_PAYMENT' })), true)
  assert.equal(canCancel(sub({ status: 'CHECKOUT_EXPIRED' })), true)
  for (const status of ['PAID', 'ACTIVE', 'CANCELLATION_REQUESTED', 'EXPIRED', 'CANCELLED'])
    assert.equal(canCancel(sub({ status })), false, status)
  const paid = new ApiError('x', 409, 'AFTER_SALES_PAID_CANCELLATION_UNSUPPORTED')
  assert.match(packageErrorMessage(paid), /không huỷ được/)
})

test('gói thiên tai: lỗi mua: chọn lại tấm khi trùng; không rõ kết quả thì không tự gửi lại', () => {
  assert.equal(RESELECT_CODES.has('SERVICE_SUBSCRIPTION_OVERLAP'), true)
  assert.equal(RESELECT_CODES.has('SERVICE_PANEL_SELECTION_VALIDATION_FAILED'), true)
  assert.equal(isAmbiguousFailure(new ApiError('x', 0)), true)
  assert.equal(isAmbiguousFailure(new ApiError('x', 503)), true)
  assert.equal(isAmbiguousFailure(new ApiError('x', 409, 'SERVICE_SUBSCRIPTION_OVERLAP')), false)
  assert.match(AMBIGUOUS_PURCHASE_TEXT, /Gói của tôi/)
  assert.match(packageErrorMessage(new ApiError('x', 429, null, 30)), /30 giây/)
  assert.match(packageErrorMessage(new ApiError('x', 404, 'AFTER_SALES_PROJECT_NOT_FOUND')), /không tìm thấy hợp đồng/i)
  assert.equal(
    panelLabel({
      manufacturer: 'JA Solar',
      model: 'JAM72',
      serialNumber: null,
      isLot: true,
      quantity: 10,
      positionCode: 'B',
    }),
    'JA Solar JAM72, lô 10 tấm, không ghi serial, vị trí B',
  )
})

test('gói đã mua: bảo trì định kỳ chỉ để xem, gia hạn bảo hành tách nhóm riêng, đã trả chưa bắt đầu không báo đang hiệu lực', async () => {
  const { benefitText, termText, subscriptionStatusMeta: meta } = await import('../src/lib/packages/display.ts')
  const { splitSubscriptions } = await import('../src/lib/packages/rules.ts')
  const maintenance = sub({ kind: 'MAINTENANCE', status: 'ACTIVE', visitMonths: [6, 12] })
  assert.equal('remainingVisits' in maintenance, false)
  assert.match(benefitText(maintenance), /2 lượt bảo trì mỗi kỳ, vào tháng 6, 12\. Gói đã ngừng/)
  const extension = sub({
    kind: 'WARRANTY_EXTENSION',
    status: 'PAID',
    durationMonths: 24,
    startsAt: '2036-01-01T00:00:00+07:00',
    endsAt: '2038-01-01T00:00:00+07:00',
  })
  assert.notEqual(meta(extension.status).label, 'Đang hiệu lực')
  assert.match(termText(extension), /Đã thanh toán\. Bảo hành của nhà sản xuất còn tới/)
  assert.doesNotMatch(termText(extension), /đang hiệu lực/)
  assert.doesNotMatch(benefitText(extension), /thiên tai|Hỗ trợ/)
  const { disaster, warranty, history } = splitSubscriptions([maintenance, extension, sub()])
  assert.equal(disaster.length, 1)
  assert.deepEqual(warranty, [extension])
  assert.deepEqual(history, [maintenance])
})
