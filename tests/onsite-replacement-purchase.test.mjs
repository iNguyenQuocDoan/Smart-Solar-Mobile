import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  blockerText,
  byUrgency,
  canRecordDamage,
  canWorkOnDamage,
  damageBody,
  damageError,
  damageWriteErrorText,
  declineBody,
  declineError,
  hasAppointment,
  nextActionInfo,
  purchaseBody,
  visitEvidence,
} from '../src/lib/damagedDevice.ts'
import {
  awaitingPurchase,
  customKinds,
  isReplacementSale,
  isWholeDevice,
  issueErrorText,
  lacksCatalogParts,
  quotableItems,
  quotationBody,
  quotationError,
  repairProducts,
} from '../src/lib/serviceQuotation.ts'
import { waitText, workReportBody, workReportErrorText } from '../src/lib/afterSalesVisit.ts'
import { hasDeviceStory, isOpenPurchase, purchaseOriginLabel } from '../src/lib/replacementPurchase.ts'
import { outcomeLabel } from '../src/lib/serviceRequest.ts'
import { notificationLabel, notificationTarget } from '../src/lib/notifications.ts'
import { benefitFacts, benefitText } from '../src/lib/packages/display.ts'
import { messageForCode } from '../src/lib/api/errors.ts'

// Thiết bị hư và mua thay thế tại công trình (backend 9bff5a9): dữ liệu giả, không gọi máy chủ

const device = (patch = {}) => ({
  assetId: 'a1',
  assetType: 'PANEL',
  manufacturer: 'Jinko',
  model: 'JKM550',
  serialNumber: 'PAN-001',
  status: 'ACTIVE',
  nonOperationalSince: null,
  nonOperationalReason: null,
  itemId: 'i1',
  faultCode: 'PV-GLASS',
  diagnosisState: 'CLASSIFIED',
  repairMethod: 'REPLACEMENT',
  coverage: 'CHARGEABLE',
  itemStatus: 'OPEN',
  replacementEligibilityResult: 'NOT_ELIGIBLE',
  nextAction: 'RECORD_DAMAGE',
  purchaseBlockerCode: 'AFTER_SALES_DAMAGE_NOT_RECORDED',
  purchaseBlocker: 'Record the device damaged condition first.',
  replacementPurchase: null,
  ...patch,
})

const item = (patch = {}) => ({
  itemId: 'i1',
  assetId: 'a1',
  description: 'Tấm pin vỡ kính',
  diagnosis: 'Vỡ kính',
  requiredParts: null,
  coverage: 'CHARGEABLE',
  status: 'OPEN',
  workResult: null,
  partsUsed: null,
  payableRemedies: null,
  ...patch,
})

// ---------- Ghi hư hỏng: bằng chứng, quyền, serial ----------

test('chỉ ghi hư hỏng trong buổi đã nhận đang làm; buổi kiểm tra phải đang chờ tại công trình', () => {
  const base = { purpose: 'REPAIR', status: 'IN_PROGRESS', assignmentStatus: 'ACCEPTED', waitingOnSite: false }
  assert.equal(canWorkOnDamage(base), true)
  assert.equal(canWorkOnDamage({ ...base, assignmentStatus: 'PENDING' }), false)
  assert.equal(canWorkOnDamage({ ...base, status: 'SCHEDULED' }), false)
  assert.equal(canWorkOnDamage({ ...base, status: 'REPORTED' }), false)
  assert.equal(canWorkOnDamage({ ...base, purpose: 'INSPECTION' }), false)
  assert.equal(canWorkOnDamage({ ...base, purpose: 'INSPECTION', waitingOnSite: true }), true)
})

test('serial phải khớp đúng thiết bị (không phân biệt hoa thường), đủ tình trạng, nguyên nhân và 1–10 ảnh', () => {
  const ok = { serialNumber: ' pan-001 ', physicalCondition: 'Kính vỡ', reason: 'Cành cây rơi', evidenceIds: ['e1'] }
  assert.equal(damageError(device(), ok), null)
  assert.match(damageError(device(), { ...ok, serialNumber: '' }), /serial/)
  assert.match(damageError(device(), { ...ok, serialNumber: 'PAN-002' }), /không khớp/)
  assert.match(damageError(device(), { ...ok, physicalCondition: ' ' }), /tình trạng/)
  assert.match(damageError(device(), { ...ok, reason: '' }), /vì sao/)
  assert.match(damageError(device(), { ...ok, evidenceIds: [] }), /ít nhất một ảnh/)
  const eleven = Array.from({ length: 11 }, (_, i) => `e${i}`)
  assert.match(damageError(device(), { ...ok, evidenceIds: eleven }), /tối đa 10/)
  // Ảnh chọn trùng chỉ tính một lần và chỉ gửi một lần
  assert.deepEqual(damageBody(device(), { ...ok, evidenceIds: ['e1', 'e1'] }), {
    serialNumber: 'pan-001',
    itemId: 'i1',
    physicalCondition: 'Kính vỡ',
    reason: 'Cành cây rơi',
    evidenceIds: ['e1'],
  })
})

test('chỉ ảnh của chính buổi này được chọn làm bằng chứng', () => {
  const v = {
    visitId: 'v2',
    evidence: [
      { evidenceId: 'old', visitId: 'v1', caption: null, addedAt: '' },
      { evidenceId: 'mine', visitId: 'v2', caption: null, addedAt: '' },
    ],
  }
  assert.deepEqual(
    visitEvidence(v).map((e) => e.evidenceId),
    ['mine'],
  )
})

test('ghi / cập nhật hư hỏng: thiết bị đang dùng có serial, hạng mục đã chẩn đoán, chưa có lần mua đang mở', () => {
  assert.equal(canRecordDamage(device()), true)
  assert.equal(canRecordDamage(device({ diagnosisState: 'UNRESOLVED' })), true)
  // Hạng mục cũ chưa chẩn đoán: phải thêm hạng mục có mã lỗi trước
  assert.equal(canRecordDamage(device({ diagnosisState: null })), false)
  assert.equal(canRecordDamage(device({ diagnosisState: 'CORRECTION_REQUIRED' })), false)
  assert.equal(canRecordDamage(device({ itemId: null })), false)
  assert.equal(canRecordDamage(device({ serialNumber: null })), false)
  assert.equal(canRecordDamage(device({ status: 'REPLACED', nextAction: 'REPLACED' })), false)
  assert.equal(canRecordDamage(device({ nextAction: 'CONTINUE_PURCHASE' })), false)
})

// ---------- Việc tiếp theo do backend tính ----------

test('nextAction lấy đúng của backend; DISASTER_SUPPORTED_WORK đã ngừng không bao giờ là việc đang mở', () => {
  assert.equal(nextActionInfo('OFFER_REPLACEMENT_PURCHASE').label, 'Mời khách mua thiết bị thay thế')
  assert.equal(nextActionInfo('FREE_REPLACEMENT').label, 'Bảo hành thay thiết bị')
  assert.equal(nextActionInfo('SUPPLY_ENTITLEMENT_FACTS').label, 'Chờ xét bảo hành')
  assert.equal(nextActionInfo('DISASTER_SUPPORTED_WORK').label, nextActionInfo('NONE').label)
  assert.equal(nextActionInfo('SOMETHING_NEW').label, nextActionInfo('NONE').label)
  for (const a of [
    'RECORD_DAMAGE',
    'COMPLETE_DIAGNOSIS',
    'REPAIR',
    'AFTER_SALES_QUOTATION',
    'CONTINUE_PURCHASE',
    'REPLACED',
  ])
    assert.notEqual(nextActionInfo(a).label, nextActionInfo('NONE').label, a)
})

test('lý do chưa mua được là của backend, đổi sang tiếng Việt; mã lạ giữ câu backend', () => {
  assert.match(blockerText(device()), /Chưa ghi hư hỏng/)
  assert.match(
    blockerText(device({ purchaseBlockerCode: 'AFTER_SALES_ENTITLEMENT_UNRESOLVED' })),
    /chưa được quyết định/,
  )
  assert.equal(blockerText(device({ purchaseBlockerCode: 'X_NEW', purchaseBlocker: 'raw' })), 'raw')
  assert.equal(blockerText(device({ purchaseBlockerCode: null, purchaseBlocker: null })), null)
})

test('nhiều thiết bị: việc cần làm lên trước, đã thay xuống cuối; lịch khảo sát lấy của backend', () => {
  const list = [
    device({ assetId: 'r', nextAction: 'REPLACED' }),
    device({ assetId: 'c', nextAction: 'CONTINUE_PURCHASE' }),
    device({ assetId: 'o', nextAction: 'OFFER_REPLACEMENT_PURCHASE' }),
  ].sort(byUrgency)
  assert.deepEqual(
    list.map((d) => d.assetId),
    ['o', 'c', 'r'],
  )
  assert.equal(hasAppointment('00000000-0000-0000-0000-000000000000'), false)
  assert.equal(hasAppointment(null), false)
  assert.equal(hasAppointment('3f2b1c6e-1111-4c4c-9a9a-0123456789ab'), true)
})

// ---------- Đồng ý / từ chối mua ----------

test('đồng ý luôn gửi customerAgreed true; từ chối bắt buộc lý do', () => {
  assert.deepEqual(purchaseBody(device(), '  '), { itemId: 'i1', customerAgreed: true, note: null })
  assert.deepEqual(purchaseBody(device(), ' Khách chọn trả góp '), {
    itemId: 'i1',
    customerAgreed: true,
    note: 'Khách chọn trả góp',
  })
  assert.match(declineError('  '), /lý do/)
  assert.equal(declineError('Để tháng sau'), null)
  assert.deepEqual(declineBody(device(), ' Để tháng sau '), { itemId: 'i1', reason: 'Để tháng sau' })
})

test('lỗi khi ghi hư hỏng / mở / từ chối mua có câu tiếng Việt cụ thể', () => {
  for (const code of [
    'AFTER_SALES_ASSET_NOT_FOUND',
    'SERVICE_ITEM_NOT_FOUND',
    'SERVICE_EVIDENCE_NOT_FOUND',
    'AFTER_SALES_INVALID_STATE',
    'AFTER_SALES_DAMAGE_NOT_RECORDED',
    'AFTER_SALES_DIAGNOSIS_UNRESOLVED',
    'AFTER_SALES_REPAIR_POSSIBLE',
    'AFTER_SALES_ENTITLEMENT_UNRESOLVED',
    'AFTER_SALES_FREE_REPLACEMENT_APPLICABLE',
    'AFTER_SALES_REPLACEMENT_PURCHASE_EXISTS',
    'AFTER_SALES_EQUIPMENT_OFF_SITE',
    'AFTER_SALES_ASSET_NOT_SERIALISED',
    'AFTER_SALES_REASON_REQUIRED',
    'AFTER_SALES_TECHNICIAN_UNAVAILABLE',
  ])
    assert.ok(damageWriteErrorText(code), code)
  assert.equal(damageWriteErrorText('UNKNOWN'), null)
})

// ---------- Báo giá sửa chữa: hạng mục thay có phí, bảo hành một phần ----------

test('hạng mục thay có phí: khách trả, gói thiên tai cũ, hoặc bảo hành một phần để thiết bị cho khách trả', () => {
  assert.equal(isReplacementSale(item(), 'REPLACEMENT'), true)
  assert.equal(isReplacementSale(item({ coverage: 'DISASTER_PROTECTION' }), 'REPLACEMENT'), true)
  assert.equal(
    isReplacementSale(item({ coverage: 'MANUFACTURER_WARRANTY', payableRemedies: ['REPLACEMENT'] }), 'REPLACEMENT'),
    true,
  )
  // Bảo hành một phần chỉ để nhân công cho khách trả: thay theo bảo hành, báo giá nhân công
  assert.equal(
    isReplacementSale(item({ coverage: 'MANUFACTURER_WARRANTY', payableRemedies: ['LABOR'] }), 'REPLACEMENT'),
    false,
  )
  assert.equal(isReplacementSale(item(), 'ON_SITE'), false)
  assert.equal(isReplacementSale(item({ coverage: 'MANUFACTURER_WARRANTY' }), 'REPLACEMENT'), false)
})

test('không bắt báo giá hạng mục thay có phí còn mở; sửa thường và báo giá cũ vẫn báo giá được', () => {
  const methods = [
    { itemId: 'sale', repairMethod: 'REPLACEMENT' },
    { itemId: 'repair', repairMethod: 'ON_SITE' },
    { itemId: 'old', repairMethod: 'REPLACEMENT' },
    { itemId: 'labor', repairMethod: 'REPLACEMENT' },
  ]
  const items = [
    item({ itemId: 'sale' }),
    item({ itemId: 'repair' }),
    item({ itemId: 'old', status: 'QUOTED' }),
    item({ itemId: 'labor', coverage: 'MANUFACTURER_WARRANTY', payableRemedies: ['LABOR'] }),
    item({ itemId: 'free', coverage: 'MANUFACTURER_WARRANTY' }),
    item({ itemId: 'bought', status: 'DECLINED' }),
  ]
  assert.deepEqual(
    quotableItems(items, methods).map((i) => i.itemId),
    ['repair', 'old', 'labor'],
  )
  assert.deepEqual(
    awaitingPurchase(items, methods).map((i) => i.itemId),
    ['sale'],
  )
})

test('khoản tự ghi chỉ nhân công / vận chuyển; không có PARTS mặc định', () => {
  assert.deepEqual(customKinds(item()), ['LABOR', 'TRANSPORT'])
  assert.deepEqual(customKinds(item({ payableRemedies: ['LABOR'] })), ['LABOR'])
  // Phần khách trả chỉ là linh kiện: không có khoản tự ghi nào, linh kiện chọn từ danh mục
  assert.deepEqual(customKinds(item({ payableRemedies: ['PARTS'] })), [])
  const custom = { key: '1', productId: null, name: 'Cầu dao', unitPrice: '200000', quantity: '1', kind: 'PARTS' }
  assert.match(quotationError([item()], { i1: [custom] }), /nhân công hoặc vận chuyển/)
  const labor = { ...custom, name: 'Công thay cầu dao', kind: 'LABOR' }
  assert.equal(quotationError([item()], { i1: [labor] }), null)
  assert.deepEqual(quotationBody([item()], { i1: [labor] }, '').lines[0].customComponents, [
    { name: 'Công thay cầu dao', quantity: 1, unitPrice: 200000, kind: 'LABOR' },
  ])
})

test('danh mục sửa chữa bỏ thiết bị nguyên chiếc theo đúng mã loại, bỏ sản phẩm chưa có giá', () => {
  const catalog = [
    { id: 'p1', productType: 'SOLAR_PANEL', unitPrice: 3_000_000 },
    { id: 'p2', productType: ' inverter ', unitPrice: 9_000_000 },
    { id: 'p3', productType: 'BATTERY', unitPrice: 20_000_000 },
    { id: 'p4', productType: 'METER', unitPrice: 1_000_000 },
    { id: 'p5', productType: 'BREAKER', unitPrice: 250_000 },
    { id: 'p6', productType: 'CABLE', unitPrice: 0 },
    { id: 'p7', productType: 'INSTALLATION_LABOR', unitPrice: 500_000 },
    { id: 'p8', productType: 'TRANSPORT', unitPrice: 300_000 },
    // Tên giống thiết bị nhưng mã loại là vật tư: phân loại theo mã, không theo tên
    { id: 'p9', name: 'Tấm pin mini', productType: 'CONNECTOR', unitPrice: 50_000 },
  ]
  assert.equal(isWholeDevice('solar_panel'), true)
  assert.equal(isWholeDevice('PANEL_FRAME'), false)
  assert.deepEqual(
    repairProducts(catalog, item()).map((p) => p.id),
    ['p5', 'p7', 'p8', 'p9'],
  )
  assert.deepEqual(
    repairProducts(catalog, item({ payableRemedies: ['LABOR'] })).map((p) => p.id),
    ['p7'],
  )
  assert.equal(lacksCatalogParts(catalog, item()), false)
  assert.equal(lacksCatalogParts(catalog.slice(0, 4), item()), true)
  // Chỉ phần nhân công: không cần linh kiện trong danh mục
  assert.equal(lacksCatalogParts([], item({ payableRemedies: ['LABOR'] })), false)
})

test('lỗi gửi báo giá mới của backend có câu riêng', () => {
  assert.match(
    issueErrorText('AFTER_SALES_VALIDATION_FAILED', { customComponents: ['x'] }),
    /nhân công hoặc vận chuyển/,
  )
  assert.equal(issueErrorText('AFTER_SALES_VALIDATION_FAILED', { lines: ['x'] }), null)
  assert.match(issueErrorText('AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE', null), /Thiết bị hư hỏng/)
  assert.match(issueErrorText('AFTER_SALES_PARTS_REQUIRE_CATALOG_PRICING', null), /danh mục/)
  assert.match(issueErrorText('AFTER_SALES_DISASTER_REPLACEMENT_EXCLUDED', null), /không hỗ trợ thiết bị mới/)
  for (const code of [
    'AFTER_SALES_DISASTER_REPLACEMENT_EXCLUDED',
    'AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE',
    'AFTER_SALES_PARTS_REQUIRE_CATALOG_PRICING',
    'AFTER_SALES_DAMAGE_NOT_RECORDED',
    'AFTER_SALES_REPAIR_POSSIBLE',
    'AFTER_SALES_ENTITLEMENT_UNRESOLVED',
    'AFTER_SALES_FREE_REPLACEMENT_APPLICABLE',
    'AFTER_SALES_DISASTER_PROTECTION_APPLICABLE',
    'SERVICE_EVIDENCE_NOT_FOUND',
  ])
    assert.ok(messageForCode(code), code)
})

// ---------- Báo cáo công việc ----------

test('báo cáo không ghi hạng mục đã mua / khách từ chối là đã sửa; thay thiết bị chưa duyệt có câu rõ', () => {
  const v = {
    items: [
      item({ itemId: 'fix', status: 'AUTHORIZED', coverage: 'MANUFACTURER_WARRANTY' }),
      item({ itemId: 'bought', status: 'DECLINED' }),
    ],
  }
  const body = workReportBody(v, 'Đã thay cầu dao', {}, '', new Set(), {}, 'COMPLETED')
  assert.deepEqual(
    body.results.map((r) => r.itemId),
    ['fix'],
  )
  assert.deepEqual(body.replacements, [])
  assert.match(workReportErrorText('AFTER_SALES_REPAIR_METHOD_NOT_APPROVED'), /hợp đồng mới/)
  assert.equal(workReportErrorText('OTHER'), null)
})

test('chờ tại công trình: còn hạng mục thay có phí thì mời khách mua, không nói "mọi hạng mục"', () => {
  assert.match(waitText('READY_FOR_WORK', 2), /2 hạng mục phải thay thiết bị có phí/)
  assert.match(waitText('READY_FOR_WORK', 0), /Mọi hạng mục/)
  assert.match(waitText('NOT_COMPLETED'), /mua thiết bị thay thế/)
  assert.match(waitText('CANCELLED'), /Không tính tiền/)
})

// ---------- Khách: thiết bị, lần mua, thông báo, gói ----------

test('lần mua tại công trình không có phiếu nhận: vẫn đọc được, nguồn rõ ràng', () => {
  const fact = {
    surveyRequestId: 's1',
    pickupItemId: null,
    serviceRequestId: 'r1',
    surveyRequestStatus: 'Scheduled',
    appointmentId: 'ap1',
    appointmentTechnicianUserId: 't1',
    appointmentStatus: 'ACCEPTED',
    quotationId: null,
    quotationStatus: null,
    contractId: null,
    contractNumber: null,
    contractStatus: null,
    openedAt: '2026-12-18T10:00:00+07:00',
    assetId: 'a1',
    serviceItemId: 'i1',
  }
  assert.equal(isOpenPurchase(fact), true)
  assert.equal(isOpenPurchase({ ...fact, surveyRequestStatus: 'Closed' }), false)
  assert.match(purchaseOriginLabel('ON_SITE'), /tại công trình/)
  assert.match(purchaseOriginLabel('OFF_SITE'), /mang đi sửa/)
  assert.equal(purchaseOriginLabel(null), null)
})

test('dòng thiết bị của khách chỉ hiện khi hư, có lần mua hoặc đã được thay', () => {
  assert.equal(hasDeviceStory({}), false)
  assert.equal(hasDeviceStory({ nonOperationalSince: '2026-12-18T10:00:00+07:00' }), true)
  assert.equal(hasDeviceStory({ replacementPurchase: { surveyRequestId: 's1' } }), true)
  assert.equal(hasDeviceStory({ replacedByAssetId: 'a2' }), true)
})

test('kết quả REPLACEMENT_PURCHASE và thông báo REPLACEMENT_PURCHASE_OPENED có nhãn, mở đúng yêu cầu', () => {
  assert.match(outcomeLabel('REPLACEMENT_PURCHASE'), /hợp đồng mới/)
  assert.match(notificationLabel('REPLACEMENT_PURCHASE_OPENED'), /thay thế/)
  assert.equal(notificationTarget('REPLACEMENT_PURCHASE_OPENED', 'r1'), '/customer/service/r1')
})

test('gói bảo vệ thiên tai nói rõ không hỗ trợ thiết bị mới; không tự tính khoản hỗ trợ', () => {
  const pkg = {
    kind: 'DISASTER_PROTECTION',
    durationMonths: 12,
    visitMonths: [],
    coveredDisasterTypes: ['STORM'],
    coveragePercent: 50,
    perIncidentLimit: null,
    termLimit: null,
  }
  const facts = benefitFacts(pkg)
  assert.ok(facts.some((f) => f.label === 'Không hỗ trợ' && /thiết bị mới/.test(f.value)))
  assert.ok(facts.some((f) => /chi phí sửa chữa/.test(f.value)))
  assert.match(benefitText({ ...pkg }), /Không hỗ trợ chi phí mua thiết bị mới/)
})
