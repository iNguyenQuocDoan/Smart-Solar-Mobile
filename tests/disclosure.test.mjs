import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import {
  disclosureFields,
  disclosureFromError,
  excludedPanelText,
  needsConsent,
  offSiteSelected,
  offSiteStatusLabel,
} from '../src/lib/packages/disclosure.ts'

const disclosure = {
  contractId: 'c',
  contractNumber: 'HD-1',
  devices: [{ assetId: 'a1', message: 'Thiết bị đang sửa' }],
  version: 'OFFSITE_PACKAGE_DISCLOSURE_V1',
  disclosureToken: 'f'.repeat(64),
  acknowledgementStatement: 'Tôi đã đọc',
  acknowledgementRequired: true,
}

test('công bố tấm pin ở ngoài công trình: chỉ gửi đồng ý khi khách tự tích', () => {
  assert.equal(needsConsent(disclosure), true)
  assert.deepEqual(disclosureFields(disclosure, false), {})
  assert.deepEqual(disclosureFields(disclosure, true), {
    offSiteDisclosureToken: 'f'.repeat(64),
    offSiteDisclosureAcknowledged: true,
  })
  const none = { ...disclosure, devices: [], disclosureToken: null, acknowledgementRequired: false }
  assert.equal(needsConsent(none), false)
  assert.deepEqual(disclosureFields(none, true), {})
})

test('công bố: lấy bản mới trong lỗi 409, bỏ qua lỗi khác', () => {
  const changed = new ApiError('x', 409, 'SERVICE_PACKAGE_DISCLOSURE_CHANGED', null, null, disclosure)
  assert.equal(disclosureFromError(changed), disclosure)
  const required = new ApiError('x', 409, 'SERVICE_PACKAGE_DISCLOSURE_ACKNOWLEDGEMENT_REQUIRED', null, null, null)
  assert.equal(disclosureFromError(required), null)
  assert.equal(disclosureFromError(new ApiError('x', 400, 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED')), null)
})

test('công bố: tấm đã chọn đang ở ngoài, nhãn trạng thái và lý do loại', () => {
  const panels = [
    { assetId: 'a1', offSite: { repairStatus: 'UNDER_REPAIR' } },
    { assetId: 'a2', offSite: null },
    { assetId: 'a3', offSite: { repairStatus: 'UNDER_REPAIR' } },
  ]
  assert.deepEqual(
    offSiteSelected(panels, { a1: 1, a2: 1, a3: 0 }).map((p) => p.assetId),
    ['a1'],
  )
  assert.equal(offSiteStatusLabel('REPAIRED_AWAITING_RETURN'), 'Đã sửa xong, chờ lắp lại')
  assert.equal(offSiteStatusLabel('X'), 'Không xác định')
  assert.equal(
    excludedPanelText({ serialNumber: 'S1', quantity: 1, reason: 'NOT_REPAIRED' }),
    'Tấm pin serial S1: Không sửa được',
  )
  assert.equal(excludedPanelText({ serialNumber: null, quantity: 4, reason: 'ZZZ' }), 'Lô 4 tấm: Không xác định')
})
