// Thiết bị mang đi sửa (luồng 3, backend PR #27): luật chép từ web, chạy trên app kỹ thuật viên và khách
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  expectedReturnSerial,
  hasEquipmentAway,
  identifiableLots,
  isUnrepairedReturn,
  offSiteItemIds,
  onSite,
  pickupAwaitingCustomer,
  pickupBody,
  pickupCandidates,
  pickupError,
  pickupItemState,
  returnableItems,
  serialCheckText,
  serialPhotosError,
} from '../src/lib/pickup.ts'

const PHOTO = { uri: 'file:///a.jpg' }
const asset = (id, extra = {}) => ({
  assetId: id,
  assetType: 'INVERTER',
  manufacturer: 'Sungrow',
  model: 'SG10',
  serialNumber: `SN-${id}`,
  status: 'ACTIVE',
  quantity: 1,
  ...extra,
})
const item = (id, extra = {}) => ({
  itemId: id,
  assetId: null,
  status: 'AUTHORIZED',
  diagnosis: 'Không lên nguồn',
  ...extra,
})
const pickupItem = (id, extra = {}) => ({
  pickupItemId: id,
  serviceItemId: `item-${id}`,
  assetId: `asset-${id}`,
  originalSerialNumber: `SN-${id}`,
  status: 'UNDER_REPAIR',
  repairOutcome: null,
  replacement: null,
  label: null,
  ...extra,
})
const receipt = (status, items, visitId = 'v1') => ({ receiptId: `r-${status}`, visitId, status, items })
const repairVisit = (extra = {}) => ({
  visitId: 'v1',
  purpose: 'REPAIR',
  status: 'IN_PROGRESS',
  assignmentStatus: 'ACCEPTED',
  items: [],
  assets: [],
  ...extra,
})

test('pickupCandidates: chỉ buổi sửa đang làm, hạng mục được làm, thiết bị có serial chưa mang đi', () => {
  const v = repairVisit({
    items: [
      item('i1', { assetId: 'a1' }),
      item('i2', { assetId: 'a2' }),
      item('i3', { status: 'OPEN', assetId: 'a1' }),
      // Hạng mục không gắn thiết bị (thi công): backend không cho mang đi
      item('i4', { assetId: null }),
    ],
    assets: [asset('a1'), asset('a2'), asset('lot', { serialNumber: null, quantity: 9 })],
  })
  const list = pickupCandidates(v, [])
  assert.deepEqual(
    list.map((c) => [c.item.itemId, c.devices.map((d) => d.assetId)]),
    [
      ['i1', ['a1']],
      ['i2', ['a2']],
    ],
  )
  assert.deepEqual(pickupCandidates({ ...v, purpose: 'INSPECTION' }, []), [])
  assert.deepEqual(pickupCandidates({ ...v, status: 'SCHEDULED' }, []), [])
  // Thiết bị đang ở phiếu khác không mang đi lần nữa
  const busy = [receipt('CONFIRMED', [pickupItem('x', { assetId: 'a2', serviceItemId: 'other' })])]
  assert.deepEqual(
    pickupCandidates(v, busy)[1].devices.map((d) => d.assetId),
    [],
  )
})

test('pickupCandidates: hạng mục gắn lô lấy thiết bị cùng loại đã tách khỏi lô', () => {
  const v = repairVisit({
    items: [item('i1', { assetId: 'lot' })],
    assets: [asset('lot', { serialNumber: null }), asset('a1'), asset('b1', { model: 'Khác' })],
  })
  assert.deepEqual(
    pickupCandidates(v, [])[0].devices.map((d) => d.assetId),
    ['a1'],
  )
})

test('pickupCandidates: kỹ thuật viên tự quyết mang đi, không cần duyệt cách sửa; chỉ cần mã lỗi đã phân loại', () => {
  const v = repairVisit({ items: [item('i1', { assetId: 'a1' })], assets: [asset('a1')] })
  const diagnosis = (diagnosisState, repairMethod = 'ON_SITE') => [
    { itemId: 'i1', diagnosisState, repairMethod, repairMethodApproved: false },
  ]
  // Đang sửa tại chỗ mà thấy cần mang đi: vẫn mang đi được
  assert.equal(pickupCandidates(v, [], diagnosis('CLASSIFIED')).length, 1)
  assert.equal(pickupCandidates(v, [], diagnosis('CLASSIFIED', 'OFF_SITE')).length, 1)
  assert.equal(pickupCandidates(v, [], diagnosis('UNRESOLVED')).length, 0)
  assert.equal(pickupCandidates(v, [], diagnosis('CORRECTION_REQUIRED')).length, 0)
  // Hạng mục cũ, ghi trước khi có mã lỗi
  assert.equal(pickupCandidates(v, [], diagnosis(null)).length, 1)
})

test('returnableItems: phiếu khách đã xác nhận, đã sửa xong, có thiết bị thay thế hoặc trả nguyên trạng', () => {
  const receipts = [
    receipt('CONFIRMED', [
      pickupItem('a', { repairOutcome: 'REPAIRED' }),
      pickupItem('b', { repairOutcome: 'NOT_REPAIRED' }),
      pickupItem('c', { repairOutcome: 'REPLACED_BY_MANUFACTURER', replacement: { serialNumber: 'NEW-1' } }),
      pickupItem('d', { status: 'RETURNED', repairOutcome: 'REPAIRED' }),
    ]),
    receipt('PENDING_ACKNOWLEDGEMENT', [pickupItem('e', { repairOutcome: 'REPAIRED' })]),
  ]
  assert.deepEqual(
    returnableItems(repairVisit(), receipts).map((x) => x.item.pickupItemId),
    ['a', 'b', 'c'],
  )
  assert.equal(expectedReturnSerial(receipts[0].items[1]), 'SN-b')
  assert.equal(isUnrepairedReturn(receipts[0].items[1]), true)
  assert.equal(isUnrepairedReturn(receipts[0].items[0]), false)
  assert.deepEqual(returnableItems(repairVisit({ purpose: 'MAINTENANCE' }), receipts), [])
  assert.equal(expectedReturnSerial(receipts[0].items[0]), 'SN-a')
  assert.equal(expectedReturnSerial(receipts[0].items[2]), 'NEW-1')
})

test('chặn báo cáo và nghiệm thu khi thiết bị còn ở ngoài', () => {
  const pending = [receipt('PENDING_ACKNOWLEDGEMENT', [pickupItem('a')])]
  assert.equal(pickupAwaitingCustomer(pending, 'v1'), true)
  assert.equal(pickupAwaitingCustomer(pending, 'v2'), false)
  assert.deepEqual([...offSiteItemIds(pending)], ['item-a'])
  assert.equal(hasEquipmentAway(pending), true)
  assert.equal(hasEquipmentAway([receipt('CANCELLED', [pickupItem('a')])]), false)
  assert.equal(hasEquipmentAway([receipt('CONFIRMED', [pickupItem('a', { status: 'RETURNED' })])]), false)
})

test('pickupItemState: cùng câu cho mọi vai trò', () => {
  assert.equal(pickupItemState(pickupItem('a'), { status: 'PENDING_ACKNOWLEDGEMENT' }).label, 'Chờ khách xác nhận giao')
  assert.equal(
    pickupItemState(pickupItem('a', { repairOutcome: 'REPAIRED' }), { status: 'CONFIRMED' }).label,
    'Đã sửa xong, chờ lắp lại',
  )
  assert.equal(pickupItemState(pickupItem('a', { status: 'RETURNED' }), { status: 'CONFIRMED' }).tone, 'success')
  assert.match(
    pickupItemState(pickupItem('a', { status: 'RETURNED', repairOutcome: 'NOT_REPAIRED' }), { status: 'CONFIRMED' })
      .label,
    /chưa sửa/,
  )
  assert.equal(pickupItemState(pickupItem('a'), { status: 'CANCELLED' }).label, 'Không mang đi')
  assert.equal(
    pickupItemState(pickupItem('a', { label: 'Đang bảo hành' }), { status: 'CONFIRMED' }).label,
    'Đang bảo hành',
  )
})

test('pickupError + pickupBody: đủ ảnh, tên nơi sửa, xác nhận đã nhận', () => {
  const device = {
    itemId: 'i1',
    assetId: 'a1',
    physicalCondition: ' Khung xước ',
    reportedFault: 'Mất nguồn',
    devicePhoto: PHOTO,
    labelPhoto: PHOTO,
  }
  const draft = {
    destinationType: 'MANUFACTURER',
    destinationName: ' Sungrow VN ',
    notes: '',
    acknowledged: true,
    devices: [device],
  }
  assert.equal(pickupError(draft), null)
  assert.equal(pickupError({ ...draft, devices: [] }), 'Chọn ít nhất một thiết bị mang đi.')
  assert.match(pickupError({ ...draft, devices: [{ ...device, labelPhoto: null }] }), /ảnh tem serial/)
  assert.match(pickupError({ ...draft, devices: [device, { ...device, itemId: 'i2' }] }), /hai lần/)
  assert.match(pickupError({ ...draft, destinationName: '  ' }), /tên hãng/)
  assert.match(pickupError({ ...draft, acknowledged: false }), /Xác nhận/)
  const body = pickupBody(draft, [['f1', 'f2']])
  assert.deepEqual(body.items[0], {
    assetId: 'a1',
    serviceItemId: 'i1',
    physicalCondition: 'Khung xước',
    reportedFault: 'Mất nguồn',
    equipmentPhotoFileId: 'f1',
    serialLabelPhotoFileId: 'f2',
  })
  assert.equal(body.destinationName, 'Sungrow VN')
  assert.equal(body.notes, null)
  assert.throws(() => pickupBody(draft, []))
})

test('serialPhotosError, lô tách được, kiểm serial', () => {
  const ok = { serial: 'SN-1', devicePhoto: PHOTO, labelPhoto: PHOTO, note: '' }
  assert.equal(serialPhotosError(ok), null)
  assert.match(serialPhotosError({ ...ok, serial: ' ' }), /Gõ serial/)
  assert.match(serialPhotosError({ ...ok, serial: 'x'.repeat(101) }), /tối đa 100/)
  assert.match(serialPhotosError({ ...ok, devicePhoto: null }), /ảnh thiết bị/)
  assert.deepEqual(
    identifiableLots([
      asset('a'),
      asset('l', { serialNumber: null }),
      asset('old', { serialNumber: null, status: 'REPLACED' }),
    ]).map((a) => a.assetId),
    ['l'],
  )
  assert.equal(onSite({ status: 'IN_PROGRESS', assignmentStatus: 'ACCEPTED' }), true)
  assert.equal(onSite({ status: 'SCHEDULED', assignmentStatus: 'ACCEPTED' }), false)
  assert.equal(serialCheckText({ result: 'MATCH', serialNumber: 'S', asset: asset('a') }).tone, 'success')
  assert.equal(serialCheckText({ result: 'OTHER_INSTALLATION', serialNumber: 'S', asset: null }).tone, 'danger')
  assert.equal(serialCheckText({ result: 'NOT_REGISTERED', serialNumber: 'S', asset: null }).tone, 'warning')
})
