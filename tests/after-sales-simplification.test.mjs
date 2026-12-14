// Đồng bộ backend 9b9a1c5: tự xét bảo hành, ghi dữ kiện, tiến trình 3 bước của khách, đặt lịch lắp lại, gói đã mua, thiết bị đúng
// hợp đồng đã ký, báo giá phải có thiết bị danh mục, khách cá nhân không ghi thông tin doanh nghiệp
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  emptyFact,
  entitlementLabel,
  factBody,
  factError,
  factNeedsEvidence,
  factWarrantyTypes,
  factsFor,
  missingInformationText,
  reasonsText,
} from '../src/lib/diagnosis.ts'
import {
  claimStatus,
  futureMoment,
  itemCoverageText,
  nextStep,
  returnBookingError,
  stageProgress,
  stageText,
} from '../src/lib/serviceRequest.ts'
import { notRepairedState } from '../src/lib/pickup.ts'
import { cartIssueBlockers, hasInstallationEquipment } from '../src/lib/quotation/rules.ts'
import { isCorporateKey, supplementBody } from '../src/lib/contract/review.ts'
import { productQuota } from '../src/lib/techInstallation.ts'
import { entitlementStateMeta } from '../src/lib/packages/display.ts'
import { messageForCode } from '../src/lib/api/errors.ts'
import { notificationLabel } from '../src/lib/notifications.ts'

test('kết quả tự xét: được bảo hành, khách trả, cần bổ sung; không có "chờ quản lý"', () => {
  assert.equal(entitlementLabel('DECIDED', 'MANUFACTURER_WARRANTY').label, 'Được bảo hành')
  assert.match(entitlementLabel('DECIDED', 'CHARGEABLE').action, /báo giá/)
  assert.equal(entitlementLabel('INSUFFICIENT_INFORMATION', 'PENDING').tone, 'warning')
  assert.equal(entitlementLabel(null, 'PENDING'), null)
  for (const o of ['DECIDED', 'INSUFFICIENT_INFORMATION', 'DIAGNOSIS_UNRESOLVED', 'AWAITING_CLAIM_DECISION']) {
    const label = entitlementLabel(o, 'MANUFACTURER_WARRANTY')
    if (label) assert.doesNotMatch(`${label.label} ${label.action ?? ''}`, /quản lý/i)
  }
  const typeLabel = (t) => (t === 'MANUFACTURER' ? 'Bảo hành hãng' : t)
  const texts = missingInformationText(['repairMethod', 'MANUFACTURER: something else'], typeLabel)
  assert.match(texts[0], /cách sửa/)
  assert.match(texts[1], /^Bảo hành hãng — /)
  assert.deepEqual(missingInformationText(null, typeLabel), [])
})

const classified = (extra = {}) => ({
  status: 'OPEN',
  coverage: 'PENDING',
  diagnosisState: 'CLASSIFIED',
  assetId: 'a1',
  evaluation: {
    candidates: [
      { warrantyType: 'MANUFACTURER', policySnapshotId: 's1', conditions: 'Lắp đúng', exclusions: 'Thiên tai' },
      { warrantyType: 'INSTALLATION', policySnapshotId: null },
    ],
  },
  replacementEvaluation: null,
  replacementEligibilityResult: null,
  ...extra,
})

test('ghi dữ kiện: chỉ loại bảo hành có điều khoản; dữ kiện đổi mới khi có xét đổi mới', () => {
  assert.deepEqual(factWarrantyTypes(classified()), ['MANUFACTURER'])
  assert.deepEqual(factsFor(classified(), 'MANUFACTURER'), ['CONDITIONS', 'EXCLUSIONS', 'EVIDENCE'])
  const replace = classified({ replacementEligibilityResult: 'INSUFFICIENT_INFORMATION' })
  assert.deepEqual(factsFor(replace, 'MANUFACTURER'), [
    'CONDITIONS',
    'EXCLUSIONS',
    'EVIDENCE',
    'DEFECT_CAUSE',
    'REPLACE_CONDITIONS',
    'REPLACE_EXCLUSIONS',
  ])
  // Đã xét xong bảo hành (hãng): chỉ còn dữ kiện đổi mới
  const decided = classified({
    coverage: 'MANUFACTURER_WARRANTY',
    replacementEligibilityResult: 'INSUFFICIENT_INFORMATION',
  })
  assert.deepEqual(factsFor(decided, 'MANUFACTURER'), [
    'EVIDENCE',
    'DEFECT_CAUSE',
    'REPLACE_CONDITIONS',
    'REPLACE_EXCLUSIONS',
  ])
  assert.deepEqual(factWarrantyTypes(classified({ diagnosisState: 'UNRESOLVED' })), [])
})

test('ghi dữ kiện: kết quả SUFFICIENT / PRODUCT_DEFECT cần ảnh; lý do bắt buộc; gửi revision', () => {
  assert.equal(factNeedsEvidence('EVIDENCE', 'SUFFICIENT'), true)
  assert.equal(factNeedsEvidence('DEFECT_CAUSE', 'PRODUCT_DEFECT'), true)
  assert.equal(factNeedsEvidence('CONDITIONS', 'SATISFIED'), false)
  const draft = { ...emptyFact('MANUFACTURER'), fact: 'EVIDENCE', outcome: 'SUFFICIENT', reason: ' thấy cháy ' }
  assert.match(factError(draft), /ảnh/)
  assert.match(factError({ ...draft, evidenceIds: ['e1'], reason: ' ' }), /lý do/)
  assert.match(factError({ ...draft, outcome: 'X' }), /kết quả/)
  assert.match(factError({ ...draft, evidenceIds: Array.from({ length: 21 }, (_, i) => `e${i}`) }), /tối đa 20/)
  assert.equal(factError({ ...draft, evidenceIds: ['e1'] }), null)
  assert.deepEqual(factBody({ ...draft, evidenceIds: ['e1', 'e1'] }, 7), {
    warrantyType: 'MANUFACTURER',
    fact: 'EVIDENCE',
    outcome: 'SUFFICIENT',
    evidenceIds: ['e1'],
    reason: 'thấy cháy',
    expectedRevision: 7,
  })
})

test('tiến trình khách: theo stage / stageStep / stageDetail của backend, không tự suy ra', () => {
  const p = stageProgress({ stage: 'REPAIR', stageStep: 2, stageDetail: 'QUOTATION', status: 'AWAITING_QUOTATION' })
  assert.deepEqual(
    p.steps.map((s) => [s.label, s.state]),
    [
      ['Kiểm tra', 'done'],
      ['Sửa chữa', 'current'],
      ['Nghiệm thu', 'todo'],
    ],
  )
  assert.equal(p.detail, 'Báo giá')
  assert.equal(
    stageText({
      stage: 'REPAIR',
      stageStep: 2,
      stageDetail: 'CUSTOMER_APPROVAL_AND_PAYMENT',
      status: 'AWAITING_CUSTOMER',
    }),
    'Bước 2/3: Sửa chữa, Thanh toán',
  )
  assert.equal(
    stageText({ stage: 'INSPECTION', stageStep: 1, stageDetail: null, status: 'SUBMITTED' }),
    'Bước 1/3: Kiểm tra',
  )
  assert.equal(stageProgress({ stage: 'CLOSED', stageStep: 0, stageDetail: null, status: 'CANCELLED' }), null)
  assert.equal(stageProgress({ status: 'SUBMITTED' }), null)
  const done = stageProgress({ stage: 'ACCEPTANCE', stageStep: 3, stageDetail: null, status: 'COMPLETED' })
  assert.equal(done.steps[2].state, 'done')
})

test('khách: đang bổ sung thông tin thì không hiện giá hay "chờ duyệt"', () => {
  assert.equal(
    itemCoverageText({ coverage: 'PENDING', entitlementOutcome: 'INSUFFICIENT_INFORMATION' }),
    'Kỹ thuật viên đang bổ sung thông tin bảo hành',
  )
  assert.equal(itemCoverageText({ coverage: 'CHARGEABLE', entitlementOutcome: 'DECIDED' }), 'Bạn trả tiền')
  const request = {
    status: 'AWAITING_DECISION',
    quotations: [],
    visits: [],
    equipmentPickups: [],
    items: [{ entitlementOutcome: 'INSUFFICIENT_INFORMATION' }],
  }
  const step = nextStep(request, () => '')
  assert.equal(step.title, 'Kỹ thuật viên đang bổ sung thông tin bảo hành')
  assert.doesNotMatch(step.title, /quản lý/i)
})

test('đặt lịch lắp lại: chọn thiết bị, giờ ở tương lai, ghi chú ≤ 500', () => {
  const now = Date.parse('2026-12-13T10:00:00+07:00')
  assert.equal(futureMoment('20/12/2026', '8:30', now), '2026-12-20T08:30:00+07:00')
  assert.equal(futureMoment('13/12/2026', '09:00', now), null)
  assert.equal(futureMoment('31/2/2027', '09:00', now), null)
  assert.equal(futureMoment('20/12/2026', '', now), null)
  assert.match(returnBookingError({ pickupItemIds: [], preferredStartsAt: 'x', note: '' }), /thiết bị/)
  assert.match(returnBookingError({ pickupItemIds: ['p'], preferredStartsAt: null, note: '' }), /tương lai/)
  assert.match(returnBookingError({ pickupItemIds: ['p'], preferredStartsAt: 'x', note: 'a'.repeat(501) }), /500/)
  assert.equal(returnBookingError({ pickupItemIds: ['p'], preferredStartsAt: 'x', note: '' }), null)
})

test('thiết bị không sửa được: theo replacementBlocker, không còn "đề xuất thay thế có phí"', () => {
  assert.match(notRepairedState({ replacementBlocker: 'AWAITING_REPLACEMENT_DEVICE' }).label, /đổi mới miễn phí/)
  assert.match(notRepairedState({ replacementBlocker: 'ENTITLEMENT_INFORMATION_REQUIRED' }).label, /xác minh/)
  assert.match(notRepairedState({ replacementBlocker: 'RESOLUTION_REQUIRED' }).label, /không thuộc diện/)
  assert.match(
    notRepairedState({ replacementBlocker: 'RESOLUTION_REQUIRED', unrepairedReturnAuthorizedAt: '2026-12-01' }).label,
    /nguyên trạng/,
  )
})

test('báo giá lắp đặt mới phải có thiết bị danh mục (QUOTATION_EQUIPMENT_REQUIRED)', () => {
  assert.equal(hasInstallationEquipment([{ productId: 'p', description: 'SOLAR_PANEL' }]), true)
  assert.equal(hasInstallationEquipment([{ productId: 'p', description: 'INSTALLATION_LABOR' }]), false)
  assert.equal(hasInstallationEquipment([{ productId: null, description: 'INVERTER' }]), false)
  const labourOnly = {
    status: 'DRAFT',
    origin: 'TECHNICIAN',
    lines: [{ productId: 'lab', description: 'INSTALLATION_LABOR', quantity: 1, unitPrice: 1, lineTotal: 1 }],
  }
  assert.ok(cartIssueBlockers(labourOnly).some((b) => /thiết bị trong danh mục/.test(b)))
  const withPanel = { ...labourOnly, lines: [...labourOnly.lines, { productId: 'p', description: 'SOLAR_PANEL' }] }
  assert.deepEqual(cartIssueBlockers(withPanel), [])
})

test('khách cá nhân: không ghi tên công ty, mã số thuế, người đại diện', () => {
  for (const key of ['companyName', 'taxCode', 'representativeName', 'businessRegistrationNumber'])
    assert.equal(isCorporateKey(key), true)
  assert.equal(isCorporateKey('address'), false)
  assert.deepEqual(supplementBody([{ key: 'companyName', value: 'ACME' }]), null)
})

test('số còn ghi được theo từng sản phẩm đã ký; ngoài hợp đồng là 0', () => {
  const signed = {
    items: [{ productId: 'p1', productType: 'SOLAR_PANEL', trackingKind: 'EQUIPMENT', contractedQuantity: 10 }],
  }
  const assets = [{ assetType: 'PANEL', productId: 'p1', serialNumber: 'S1', quantity: 4 }]
  const quota = productQuota(assets, signed, 'PANEL', 'p1')
  assert.deepEqual([quota.authorized, quota.registered], [10, 4])
  assert.equal(productQuota(assets, signed, 'PANEL', 'p2').authorized, 0)
  assert.equal(productQuota(assets, null, 'PANEL', 'p1').authorized, null)
})

test('gói đã mua: trạng thái hiệu lực theo entitlementState', () => {
  const pkg = (entitlementState, extra = {}) => ({
    kind: 'DISASTER_PROTECTION',
    status: 'ACTIVE',
    startsAt: '2026-01-01',
    endsAt: '2027-01-01',
    entitlementState,
    waitingPeriodEndsAt: null,
    ...extra,
  })
  assert.equal(entitlementStateMeta(pkg('ACTIVE')).label, 'Đang hiệu lực')
  assert.equal(entitlementStateMeta(pkg('PENDING_PAYMENT')).label, 'Chờ thanh toán')
  assert.match(
    entitlementStateMeta(pkg('WAITING_PERIOD', { waitingPeriodEndsAt: '2026-12-20T00:00:00+07:00' })).label,
    /^Trong thời gian chờ đến /,
  )
})

// ---------- Backend f302d0d: dữ kiện không bắt buộc, thiên tai tự xét, chỉ danh mục hành chính hiện hành ----------

test('cần bổ sung thông tin: hướng tới ảnh / cách sửa và xét lại, không bắt xác nhận dữ kiện', () => {
  const action = entitlementLabel('INSUFFICIENT_INFORMATION', 'PENDING').action
  assert.match(action, /Xét lại bảo hành/)
  assert.doesNotMatch(action, /dữ kiện|quản lý/i)
  assert.match(entitlementLabel('AWAITING_CLAIM_DECISION', 'PENDING').label, /dữ liệu cũ/)
})

test('thiên tai tự xét: thiếu ảnh thiệt hại thì nhắc chụp ảnh; không còn chờ duyệt', () => {
  const [text] = missingInformationText(['DISASTER_PROTECTION: visit evidence (photos) of the damage'], (t) => t)
  assert.match(text, /ảnh hiện trạng thiệt hại/)
  assert.equal(reasonsText({ reasonCodes: ['DISASTER_CLAIM_PENDING'] }), 'Chờ ảnh hiện trạng thiệt hại')
  assert.match(reasonsText({ reasonCodes: ['CONDITIONS_UNCONFIRMED'] }), /đánh giá cũ/)
  assert.doesNotMatch(claimStatus({ status: 'SUBMITTED' }).label, /duyệt/)
  assert.match(notificationLabel('CLAIM_DECIDED'), /tự động/)
})

test('phường, xã cũ bị từ chối: câu báo chọn phường, xã hiện hành', () => {
  assert.match(messageForCode('ADMINISTRATIVE_LOCATION_SUPERSEDED'), /hiện hành/)
})
