import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  installationGroup,
  installationStepText,
  lotRequest,
  missingAssetTypes,
  needsAction,
  nextStep,
  productsForAsset,
  validateLot,
} from '../src/lib/techInstallation.ts'

const base = {
  status: 'IN_PROGRESS',
  myAssignmentStatus: 'ACCEPTED',
  startsAt: '2026-11-20T08:00:00+07:00',
  endsAt: '2026-11-21T17:00:00+07:00',
  startedAt: '2026-11-20T08:10:00+07:00',
  currentRound: 1,
  canStart: false,
  startBlockedReason: null,
  evidence: [],
  assets: [],
  acceptances: [],
  equipment: null,
}

test('nhóm và việc cần làm theo phân công của mình', () => {
  assert.equal(installationGroup({ ...base, myAssignmentStatus: 'PENDING' }), 'pending')
  assert.equal(installationGroup(base), 'active')
  assert.equal(installationGroup({ ...base, status: 'COMPLETED' }), 'done')
  assert.equal(needsAction({ ...base, myAssignmentStatus: 'PENDING' }), true)
  assert.equal(needsAction({ ...base, status: 'REWORK_REQUIRED' }), true)
  assert.equal(needsAction(base), false)
})

test('báo cáo cần tấm pin và inverter, trừ khi công trình không bắt buộc', () => {
  assert.deepEqual(missingAssetTypes(base), ['PANEL', 'INVERTER'])
  assert.deepEqual(missingAssetTypes({ ...base, assets: [{ assetType: 'PANEL' }] }), ['INVERTER'])
  assert.deepEqual(missingAssetTypes({ ...base, requiresPanelAndInverterAssets: false }), [])
})

test('việc tiếp theo: nhận việc quá hạn, sửa lại kèm lý do', () => {
  const late = nextStep({ ...base, myAssignmentStatus: 'PENDING' }, Date.parse('2026-11-22T00:00:00+07:00'))
  assert.equal(late.tone, 'warning')
  const rework = nextStep(
    {
      ...base,
      status: 'REWORK_REQUIRED',
      currentRound: 2,
      acceptances: [{ decision: 'REWORK_REQUESTED', decidedBy: 'STAFF', reason: 'thiếu ảnh tủ điện' }],
    },
    0,
  )
  assert.match(rework.text, /thiếu ảnh tủ điện/)
  assert.match(rework.text, /lượt 2/)
})

test('bước Lắp đặt: trả lời phân công, bắt đầu, đang làm, chờ nghiệm thu, xong', () => {
  const scheduled = { ...base, status: 'SCHEDULED', startedAt: null }
  const answer = installationStepText({ ...scheduled, myAssignmentStatus: 'PENDING' })
  assert.equal(answer.action, 'Trả lời phân công')
  assert.equal(answer.primary, true)
  const ready = installationStepText({ ...scheduled, canStart: true })
  assert.match(ready.detail, /Bắt đầu lắp đặt/)
  assert.deepEqual([ready.action, ready.primary, ready.done], ['Mở công trình', true, false])
  const early = installationStepText({ ...scheduled, startBlockedReason: 'INSTALLATION_TOO_EARLY_TO_START' })
  assert.match(early.detail, /^Lắp đặt từ Thứ Sáu, 20\/11\/2026/)
  assert.equal(early.primary, false)
  const expired = installationStepText({ ...scheduled, startBlockedReason: 'INSTALLATION_SCHEDULE_EXPIRED' })
  assert.match(expired.detail, /hết khung giờ/)
  assert.match(installationStepText(base).detail, /^Đang lắp đặt từ 20\/11 08:10/)
  const waiting = installationStepText({
    ...base,
    status: 'PENDING_CUSTOMER_ACCEPTANCE',
    acceptanceRequestedAt: '2026-11-21T16:00:00+07:00',
  })
  assert.deepEqual([waiting.action, waiting.primary], ['Xem công trình', false])
  const done = installationStepText({ ...base, status: 'COMPLETED', completedAt: '2026-11-22T09:00:00+07:00' })
  assert.deepEqual([done.detail, done.done], ['Khách đã nghiệm thu lúc 22/11 09:00.', true])
})

test('lô thiết bị: chọn sản phẩm đúng loại, số lượng nguyên, hãng và model lấy từ danh mục', () => {
  const products = [
    { id: 'inv', productType: 'INVERTER', status: 'ACTIVE' },
    { id: 'p1', productType: 'SOLAR_PANEL', status: 'ACTIVE' },
    { id: 'p2', productType: 'SOLAR_PANEL', status: 'ACTIVE' },
    { id: 'p3', productType: 'SOLAR_PANEL', status: 'INACTIVE' },
    { id: 'lab', productType: 'INSTALLATION_LABOR', status: 'ACTIVE' },
  ]
  assert.deepEqual(
    productsForAsset(products, 'PANEL', ['p2']).map((p) => p.id),
    ['p2', 'p1'],
  )
  assert.deepEqual(
    productsForAsset(products, 'OTHER', []).map((p) => p.id),
    ['inv', 'p1', 'p2'],
  )
  assert.ok(validateLot({ assetType: 'PANEL', productId: null, quantity: '', warrantyMonths: '' }).productId)
  assert.ok(validateLot({ assetType: 'PANEL', productId: 'p1', quantity: '1,5', warrantyMonths: '' }).quantity)
  assert.ok(validateLot({ assetType: 'PANEL', productId: 'p1', quantity: '2', warrantyMonths: '601' }).warrantyMonths)
  const lot = { assetType: 'PANEL', productId: 'p1', quantity: '24', warrantyMonths: '144' }
  assert.deepEqual(validateLot(lot), {})
  assert.deepEqual(lotRequest(lot, { brand: ' JA ', model: null, name: 'Tấm JA 600W', sku: 'JA' }), {
    assetType: 'PANEL',
    productId: 'p1',
    manufacturer: 'JA',
    model: 'Tấm JA 600W',
    serialNumber: null,
    positionCode: null,
    warrantyMonths: 144,
    quantity: 24,
  })
})
