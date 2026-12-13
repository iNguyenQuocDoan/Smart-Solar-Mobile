import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import { disclosureFields, technicianDisclosureText } from '../src/lib/packages/disclosure.ts'
import {
  KIND_CATEGORIES,
  benefitFacts,
  extendPanelStatusText,
  isWarrantyIneligibleError,
  isWarrantyReselectError,
  manufacturerWarrantyText,
  purchaseBlockText,
  scopeText,
  subscriptionMeta,
  termText,
  warrantyErrorMessage,
} from '../src/lib/packages/display.ts'
import {
  DISASTER_KIND,
  SELLABLE_KINDS,
  WARRANTY_EXTENSION_KIND,
  canRenewKind,
  disasterCatalog,
  disasterPurchaseBody,
  isExtendablePanel,
  kindCatalog,
  legacyPurchaseBody,
  mayRenew,
  renewalBody,
  sellableKind,
  singlePanelError,
  singlePanelSelection,
  splitSubscriptions,
  technicianWarrantyOrderBody,
  warrantyExtensionPurchaseBody,
  warrantyTermState,
} from '../src/lib/packages/rules.ts'

// Gia hạn bảo hành theo một tấm pin (backend a82c8bb) và hồi quy luồng bảo vệ thiên tai

const WE = WARRANTY_EXTENSION_KIND
const D = DISASTER_KIND

const pkg = (extra = {}) => ({
  packageId: 'we12',
  kind: WE,
  name: 'Gia hạn bảo hành 12 tháng',
  description: null,
  price: 300_000,
  durationMonths: 12,
  visitMonths: [],
  coveredDisasterTypes: [],
  coveragePercent: null,
  perIncidentLimit: null,
  termLimit: null,
  isActive: true,
  revision: 1,
  imageUrl: null,
  pricingUnit: 'PER_PANEL',
  ...extra,
})

/** Tấm có serial; `we` là số tấm còn gia hạn được backend trả (0 khi hết bảo hành nhà sản xuất hoặc đã gia hạn) */
const panel = (assetId, { we = 1, weHeld = 0, ...extra } = {}) => ({
  assetId,
  manufacturer: 'JA Solar',
  model: 'JAM72',
  serialNumber: `SN-${assetId}`,
  isLot: false,
  quantity: 1,
  positionCode: null,
  coverage: [
    { kind: D, heldUnits: 0, availableUnits: 1 },
    { kind: WE, heldUnits: weHeld, availableUnits: we },
  ],
  ...extra,
})

const lot = (assetId, quantity = 6) => panel(assetId, { we: 0, serialNumber: null, isLot: true, quantity })

const sub = (extra = {}) => ({
  subscriptionId: 'w1',
  contractId: 'c1',
  projectId: 'pr1',
  kind: WE,
  status: 'PAID',
  packageName: 'Gia hạn bảo hành 12 tháng',
  price: 300_000,
  durationMonths: 12,
  visitMonths: [],
  coveredDisasterTypes: [],
  coveragePercent: null,
  perIncidentLimit: null,
  termLimit: null,
  startsAt: '2031-06-01T00:00:00+07:00',
  endsAt: '2032-06-01T00:00:00+07:00',
  coverageStartsAt: null,
  supportReserved: 0,
  supportConsumed: 0,
  supportAvailable: null,
  checkoutExpiresAt: null,
  currentPaymentAttemptId: null,
  paidAt: '2026-12-13T09:00:00+07:00',
  cancellationRequestedAt: null,
  coverageScope: 'PANEL',
  unitPrice: 300_000,
  coveredUnits: 1,
  coveredPanels: [],
  contractServicePackageId: null,
  renewsSubscriptionId: null,
  ...extra,
})

const NOW = Date.parse('2026-12-13T10:00:00+07:00')

// ---------- Danh mục ----------

test('gia hạn bảo hành: danh mục theo loại; hai nhóm mua được; tham số loại lạ quay về bảo vệ thiên tai', () => {
  const list = [
    pkg(),
    pkg({ packageId: 'we-off', isActive: false }),
    pkg({ packageId: 'd1', kind: D }),
    pkg({ packageId: 'm1', kind: 'MAINTENANCE' }),
  ]
  assert.deepEqual(
    kindCatalog(WE, list).map((p) => p.packageId),
    ['we12'],
  )
  assert.deepEqual(
    disasterCatalog(list).map((p) => p.packageId),
    ['d1'],
  )
  assert.deepEqual([...SELLABLE_KINDS], [D, WE])
  assert.equal(
    kindCatalog('MAINTENANCE', list).length,
    1,
    'chỉ lọc theo loại; màn hình không bao giờ hỏi loại MAINTENANCE',
  )
  assert.equal(sellableKind(WE), WE)
  assert.equal(sellableKind([WE]), WE)
  assert.equal(sellableKind('MAINTENANCE'), D)
  assert.equal(sellableKind(undefined), D)
  assert.equal(KIND_CATEGORIES[WE].label, 'Gia hạn bảo hành')
  assert.equal(KIND_CATEGORIES[D].label, 'Bảo vệ thiên tai')
  const facts = benefitFacts(pkg())
  assert.equal(facts[0].label, 'Thời hạn gia hạn')
  assert.equal(
    facts.some((f) => /Thiên tai|Tỷ lệ hỗ trợ/.test(f.label)),
    false,
  )
})

// ---------- Chọn đúng một tấm ----------

test('gia hạn bảo hành: chỉ tấm có serial mà backend báo còn gia hạn được mới chọn được', () => {
  assert.equal(isExtendablePanel(panel('a1')), true)
  assert.equal(isExtendablePanel(panel('expired', { we: 0 })), false)
  assert.equal(isExtendablePanel(panel('held', { we: 0, weHeld: 1 })), false)
  assert.equal(isExtendablePanel(lot('lot')), false)
  assert.equal(isExtendablePanel(panel('noserial', { serialNumber: null })), false)
  // Lô mà backend lỡ báo còn chỗ cũng không chọn được: phải là một tấm có serial
  assert.equal(isExtendablePanel(panel('badlot', { isLot: true, quantity: 4, we: 4 })), false)
  assert.match(extendPanelStatusText(panel('a1')), /gia hạn được/)
  assert.match(extendPanelStatusText(lot('lot')), /không ghi serial/)
  assert.match(extendPanelStatusText(panel('held', { we: 0, weHeld: 1 })), /Đã gia hạn/)
  assert.match(extendPanelStatusText(panel('expired', { we: 0 })), /không còn bảo hành của nhà sản xuất/)
})

test('gia hạn bảo hành: lựa chọn một tấm: thiếu tấm, tấm lạ, tấm không đủ điều kiện đều bị chặn', () => {
  const panels = [panel('a1'), panel('a2'), panel('expired', { we: 0 }), lot('lot')]
  assert.match(singlePanelError(panels, null), /Chọn một tấm/)
  assert.match(singlePanelError(panels, ''), /Chọn một tấm/)
  assert.match(singlePanelError(panels, 'gone'), /không còn trong danh sách/)
  assert.match(singlePanelError(panels, 'expired'), /không gia hạn bảo hành được/)
  assert.match(singlePanelError(panels, 'lot'), /không gia hạn bảo hành được/)
  assert.equal(singlePanelError(panels, 'a2'), null)
  assert.deepEqual(singlePanelSelection('a2'), { a2: 1 })
  assert.deepEqual(singlePanelSelection(null), {})
})

// ---------- Body ----------

test('gia hạn bảo hành: body mua đúng một tấm, quantity 1, không kèm hợp đồng / gói khác / gia hạn kỳ', () => {
  const body = warrantyExtensionPurchaseBody({
    contractId: 'c1',
    packageId: 'we12',
    assetId: 'a2',
    paymentMethod: 'ONLINE',
  })
  assert.deepEqual(body, {
    contractId: 'c1',
    warrantyExtensionPackageId: 'we12',
    includeContract: false,
    paymentMethod: 'ONLINE',
    quantity: 1,
    targetAssets: [{ assetId: 'a2', units: 1 }],
  })
  assert.equal('disasterPackageId' in body, false)
  assert.equal('renewsSubscriptionId' in body, false)
  assert.equal(
    warrantyExtensionPurchaseBody({ contractId: 'c1', packageId: 'we12', assetId: 'a2', paymentMethod: 'CASH' })
      .paymentMethod,
    'CASH',
  )
})

test('gia hạn bảo hành: thiếu tấm thì không có body (không bao giờ gửi đơn mặc định mọi tấm)', () => {
  assert.equal(
    warrantyExtensionPurchaseBody({ contractId: 'c1', packageId: 'we12', assetId: null, paymentMethod: 'ONLINE' }),
    null,
  )
  assert.equal(
    warrantyExtensionPurchaseBody({ contractId: 'c1', packageId: 'we12', assetId: '', paymentMethod: 'ONLINE' }),
    null,
  )
  assert.equal(
    warrantyExtensionPurchaseBody({ contractId: '', packageId: 'we12', assetId: 'a1', paymentMethod: 'ONLINE' }),
    null,
  )
  assert.equal(technicianWarrantyOrderBody({ packageId: 'we12', assetId: null, paymentMethod: 'ONLINE' }), null)
})

test('gia hạn bảo hành: đơn kỹ thuật viên đặt hộ: một gói gia hạn, một tấm, không có trường đồng ý công bố', () => {
  const body = technicianWarrantyOrderBody({ packageId: 'we12', assetId: 'a1', paymentMethod: 'CASH' })
  assert.deepEqual(body, {
    warrantyExtensionPackageId: 'we12',
    paymentMethod: 'CASH',
    quantity: 1,
    targetAssets: [{ assetId: 'a1', units: 1 }],
  })
  for (const field of [
    'disasterPackageId',
    'contractId',
    'includeContract',
    'renewsSubscriptionId',
    'offSiteDisclosureToken',
    'offSiteDisclosureAcknowledged',
  ])
    assert.equal(field in body, false, field)
  assert.match(
    technicianDisclosureText('SERVICE_PACKAGE_DISCLOSURE_ACKNOWLEDGEMENT_REQUIRED'),
    /không xác nhận thay khách/,
  )
  assert.match(technicianDisclosureText('SERVICE_PACKAGE_DISCLOSURE_CHANGED'), /xác nhận lại/)
  assert.match(technicianDisclosureText('SERVICE_PACKAGE_DISCLOSURE_CHANGED'), /Thử lại/)
})

test('gia hạn bảo hành: tấm ở ngoài công trình: đơn của khách chỉ kèm đồng ý khi khách tự tích', () => {
  const d = { acknowledgementRequired: true, disclosureToken: 'tok', devices: [], acknowledgementStatement: 'x' }
  const body = warrantyExtensionPurchaseBody({
    contractId: 'c1',
    packageId: 'we12',
    assetId: 'a1',
    paymentMethod: 'ONLINE',
  })
  assert.deepEqual({ ...body, ...disclosureFields(d, false) }, body)
  assert.deepEqual(
    { ...body, ...disclosureFields(d, true) },
    { ...body, offSiteDisclosureToken: 'tok', offSiteDisclosureAcknowledged: true },
  )
})

// ---------- Lỗi ----------

test('gia hạn bảo hành: nhiều tấm, tấm sai, trùng kỳ, hết bảo hành: câu riêng, bỏ tấm đã chọn và tải lại', () => {
  const multi = new ApiError('x', 400, 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED', null, null, {
    eligibleUnits: 3,
    requestedPanels: 3,
  })
  assert.match(warrantyErrorMessage(multi), /chỉ cho đúng một tấm pin \(đơn vừa gửi có 3 tấm\)/)
  assert.equal(isWarrantyReselectError(multi), true)

  const quantity = new ApiError('x', 400, 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED', null, null, { assetId: 'a1' })
  assert.match(warrantyErrorMessage(quantity), /không còn hợp lệ cho gia hạn bảo hành/)
  assert.equal(isWarrantyReselectError(quantity), true)

  const overlap = new ApiError('x', 409, 'SERVICE_SUBSCRIPTION_OVERLAP')
  assert.match(warrantyErrorMessage(overlap), /đã được gia hạn bảo hành/)
  assert.equal(isWarrantyReselectError(overlap), true)

  const ineligible = new ApiError('x', 409, 'AFTER_SALES_INVALID_STATE', null, null, { assetId: 'a1' })
  assert.equal(isWarrantyIneligibleError(ineligible), true)
  assert.match(warrantyErrorMessage(ineligible), /không còn bảo hành của nhà sản xuất/)
  assert.equal(isWarrantyReselectError(ineligible), true)

  // Hợp đồng chưa thanh toán đủ (không có assetId): không phải lỗi tấm, giữ lựa chọn
  const notPaid = new ApiError('x', 409, 'AFTER_SALES_INVALID_STATE')
  assert.equal(isWarrantyIneligibleError(notPaid), false)
  assert.equal(isWarrantyReselectError(notPaid), false)

  const combined = new ApiError('x', 400, 'AFTER_SALES_VALIDATION_FAILED')
  assert.match(warrantyErrorMessage(combined), /mua riêng/)
  assert.equal(isWarrantyReselectError(new ApiError('x', 409, 'PAYMENT_CASH_SELECTED')), false)
  assert.match(purchaseBlockText('sold-out', WE), /Không còn tấm pin nào gia hạn bảo hành được/)
})

// ---------- Gia hạn kỳ ----------

test('gia hạn bảo hành: gia hạn kỳ (backend 96e3608): cùng tấm, renewsSubscriptionId, không cần chọn tấm', () => {
  assert.equal(canRenewKind(WE), true)
  assert.equal(canRenewKind(D), true)
  assert.equal(canRenewKind('MAINTENANCE'), false)
  const active = sub({ status: 'ACTIVE', startsAt: '2026-01-01T00:00:00+07:00', endsAt: '2027-06-01T00:00:00+07:00' })
  assert.equal(canRenewKind(active.kind) && mayRenew(active, NOW), true)
  // Tới / qua ngày kết thúc thì không có nút gia hạn (backend từ chối AFTER_SALES_INVALID_STATE)
  const ended = { ...active, endsAt: '2026-01-02T00:00:00+07:00' }
  assert.equal(mayRenew(ended, NOW), false)
  const body = renewalBody({
    contractId: 'c1',
    kind: WE,
    packageId: 'we1',
    renewsSubscriptionId: 's-we',
    paymentMethod: 'ONLINE',
  })
  assert.deepEqual(body, {
    contractId: 'c1',
    warrantyExtensionPackageId: 'we1',
    includeContract: false,
    paymentMethod: 'ONLINE',
    renewsSubscriptionId: 's-we',
  })
  assert.equal('disasterPackageId' in body || 'targetAssets' in body || 'quantity' in body, false)
})

// ---------- Ngày và trạng thái ----------

test('gia hạn bảo hành: đã trả mà kỳ ở tương lai là "Đã thanh toán, chưa hiệu lực", không bao giờ "Đang hiệu lực"', () => {
  const future = sub()
  assert.equal(warrantyTermState(future, NOW), 'paid-not-effective')
  assert.equal(subscriptionMeta(future, NOW).label, 'Đã thanh toán, chưa hiệu lực')
  assert.match(termText(future, NOW), /Bảo hành của nhà sản xuất còn tới/)
  assert.match(termText(future, NOW), /phần gia hạn có hiệu lực/)
  // Backend lỡ báo ACTIVE trước ngày bắt đầu: vẫn chưa coi là đang hiệu lực
  assert.equal(subscriptionMeta({ ...future, status: 'ACTIVE' }, NOW).label, 'Đã thanh toán, chưa hiệu lực')
  // Chưa trả tiền
  const unpaid = sub({ status: 'AWAITING_PAYMENT', startsAt: null, endsAt: null, paidAt: null })
  assert.equal(warrantyTermState(unpaid, NOW), 'awaiting-payment')
  assert.equal(subscriptionMeta(unpaid, NOW).label, 'Chờ thanh toán')
  // Đang hiệu lực
  const running = sub({ status: 'ACTIVE', startsAt: '2026-06-01T00:00:00+07:00', endsAt: '2027-06-01T00:00:00+07:00' })
  assert.equal(subscriptionMeta(running, NOW).label, 'Đang hiệu lực')
  assert.match(termText(running, NOW), /Bảo hành của nhà sản xuất đã kết thúc/)
  // Hết hiệu lực theo trạng thái hoặc theo ngày
  assert.equal(subscriptionMeta(sub({ status: 'EXPIRED' }), NOW).label, 'Hết hiệu lực')
  assert.equal(
    subscriptionMeta(
      sub({ status: 'ACTIVE', startsAt: '2025-01-01T00:00:00+07:00', endsAt: '2026-01-01T00:00:00+07:00' }),
      NOW,
    ).label,
    'Hết hiệu lực',
  )
  // Huỷ / chờ duyệt huỷ giữ nhãn chung
  assert.equal(subscriptionMeta(sub({ status: 'CANCELLED' }), NOW).label, 'Đã huỷ')
  // Bảo vệ thiên tai giữ nhãn theo trạng thái như cũ
  assert.equal(subscriptionMeta({ ...future, kind: D }, NOW).label, 'Đã thanh toán, chờ bắt đầu')
  assert.match(scopeText(future), /^Gia hạn bảo hành 1 tấm pin/)
  assert.match(manufacturerWarrantyText({ warrantyEndsAt: '2031-06-01T00:00:00+07:00' }), /^Bảo hành nhà sản xuất đến /)
  assert.match(manufacturerWarrantyText(null), /Chưa đọc được/)
})

test('gói đã mua: gia hạn bảo hành nhóm riêng, tách khỏi bảo trì và bảo vệ thiên tai', () => {
  const list = [
    sub({ subscriptionId: 'we-old', status: 'EXPIRED' }),
    sub({ subscriptionId: 'we-new', status: 'AWAITING_PAYMENT' }),
    sub({ subscriptionId: 'm', kind: 'MAINTENANCE', status: 'ACTIVE' }),
    sub({ subscriptionId: 'd', kind: D, status: 'ACTIVE' }),
  ]
  const { disaster, warranty, history } = splitSubscriptions(list)
  assert.deepEqual(
    warranty.map((s) => s.subscriptionId),
    ['we-new', 'we-old'],
  )
  assert.deepEqual(
    disaster.map((s) => s.subscriptionId),
    ['d'],
  )
  assert.deepEqual(
    history.map((s) => s.subscriptionId),
    ['m'],
  )
})

// ---------- Hồi quy bảo vệ thiên tai ----------

test('hồi quy bảo vệ thiên tai: body cả hợp đồng, gói cũ và gia hạn kỳ giữ nguyên, không có trường gia hạn bảo hành', () => {
  const panelBody = disasterPurchaseBody({ contractId: 'c1', packageId: 'd1', paymentMethod: 'ONLINE' })
  assert.deepEqual(panelBody, {
    contractId: 'c1',
    disasterPackageId: 'd1',
    includeContract: false,
    paymentMethod: 'ONLINE',
  })
  const renewal = renewalBody({
    contractId: 'c1',
    kind: D,
    packageId: 'd1',
    renewsSubscriptionId: 's-old',
    paymentMethod: 'CASH',
  })
  assert.deepEqual(renewal, {
    contractId: 'c1',
    disasterPackageId: 'd1',
    includeContract: false,
    paymentMethod: 'CASH',
    renewsSubscriptionId: 's-old',
  })
  const legacy = legacyPurchaseBody({ contractId: 'c1', kind: D, packageId: 'old', paymentMethod: 'ONLINE' })
  for (const body of [panelBody, renewal, legacy]) assert.equal('warrantyExtensionPackageId' in body, false)
})

test('hồi quy giỏ báo giá: gia hạn bảo hành không vào giỏ gói đi kèm (chỉ bảo vệ thiên tai)', async () => {
  const { BUNDLED_KINDS } = await import('../src/lib/quotation/rules.ts')
  assert.equal(BUNDLED_KINDS.includes(WE), false)
  assert.deepEqual([...BUNDLED_KINDS], [D])
})
