// Chẩn đoán có mã lỗi, sửa luôn trong buổi, thay thiết bị và báo giá sửa chữa của kỹ thuật viên (Business V3)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  continueError,
  inspectionBody,
  inspectionError,
  newItem,
  replaceableItems,
  replacementError,
  workReportBody,
} from '../src/lib/afterSalesVisit.ts'
import { canCorrect, correctionBody, faultScopes, missingConditions, needsCorrection } from '../src/lib/diagnosis.ts'
import {
  allowedKinds,
  canQuote,
  componentsTotal,
  paymentState,
  productKind,
  quotableItems,
  quotationBody,
  quotationError,
  quotationIds,
} from '../src/lib/serviceQuotation.ts'

const draft = (extra = {}) => ({
  ...newItem(),
  description: 'Inverter',
  diagnosis: 'Không lên nguồn',
  faultCode: 'INV-1',
  repairMethod: 'ON_SITE',
  ...extra,
})
const inspection = (items, extra = {}) => ({ report: 'Đã đo', noFault: false, items, stayOnSite: true, ...extra })

test('kiểm tra: cần mã lỗi, hoặc chưa xác định kèm hiện trạng', () => {
  assert.equal(inspectionError(inspection([draft()])), null)
  assert.match(inspectionError(inspection([draft({ faultCode: '' })])), /mã lỗi/)
  assert.match(inspectionError(inspection([draft({ repairMethod: '' })])), /cách sửa/)
  assert.match(inspectionError(inspection([draft({ unresolved: true })])), /hiện trạng/)
  assert.equal(
    inspectionError(inspection([draft({ unresolved: true, observedCondition: 'Đèn đỏ', repairMethod: '' })])),
    null,
  )
})

test('inspectionBody: chưa xác định thì không gửi mã lỗi; không lỗi thì không chờ tại chỗ', () => {
  const body = inspectionBody(inspection([draft({ unresolved: true, observedCondition: ' Đèn đỏ ' })]))
  assert.equal(body.stayOnSite, true)
  assert.equal(body.items[0].faultCode, null)
  assert.equal(body.items[0].unresolved, true)
  assert.equal(body.items[0].observedCondition, 'Đèn đỏ')
  assert.equal('key' in body.items[0], false)
  const clean = inspectionBody(inspection([draft()], { noFault: true }))
  assert.deepEqual([clean.items, clean.stayOnSite], [[], false])
})

test('mã lỗi theo loại thiết bị, không có thiết bị thì chỉ lỗi thi công', () => {
  assert.deepEqual(faultScopes({ assetType: 'INVERTER' }), ['INVERTER', 'INSTALLATION'])
  assert.deepEqual(faultScopes({ assetType: 'OTHER' }), ['INSTALLATION'])
  assert.deepEqual(faultScopes(null), ['INSTALLATION'])
})

test('chẩn đoán lại: chỉ hạng mục mở chưa được quyết định chi phí', () => {
  const item = { status: 'OPEN', coverage: 'PENDING', diagnosisState: 'CORRECTION_REQUIRED' }
  assert.equal(needsCorrection(item), true)
  assert.equal(needsCorrection({ ...item, diagnosisState: 'UNRESOLVED' }), false)
  assert.equal(canCorrect({ ...item, coverage: 'CHARGEABLE' }), false)
  assert.equal(canCorrect({ ...item, diagnosisState: null }), false)
  assert.equal(correctionBody(draft(), ' Hỏng nguồn ').diagnosis, 'Hỏng nguồn')
})

test('missingConditions: giữ nguyên nội dung chính sách', () => {
  assert.deepEqual(missingConditions({ missingConditions: ['CONDITIONS: Lắp trong nhà', 'lạ'] }), [
    'Điều kiện: Lắp trong nhà',
    'lạ',
  ])
})

test('sửa luôn: số phút hợp lệ và xong trước giờ kết thúc buổi', () => {
  const visit = { endsAt: '2026-12-11T12:00:00+07:00' }
  const now = Date.parse('2026-12-11T11:00:00+07:00')
  assert.equal(continueError('60', visit, now), null)
  assert.match(continueError('61', visit, now), /không đủ/)
  for (const bad of ['', '0', '481', '1.5', 'abc']) assert.match(continueError(bad, visit, now), /số phút/)
})

const service = (itemId, extra = {}) => ({
  itemId,
  assetId: 'a1',
  description: 'Inverter',
  status: 'AUTHORIZED',
  coverage: 'CHARGEABLE',
  ...extra,
})

test('thay thiết bị: chỉ hạng mục quản lý đã duyệt, đủ serial và không trùng', () => {
  const visit = { items: [service('i1'), service('i2', { assetId: 'a2' })] }
  const diagnoses = [
    { itemId: 'i1', repairMethod: 'REPLACEMENT', repairMethodApproved: true },
    { itemId: 'i2', repairMethod: 'REPLACEMENT', repairMethodApproved: false },
  ]
  const items = replaceableItems(visit, diagnoses, new Set())
  assert.deepEqual(
    items.map((i) => i.itemId),
    ['i1'],
  )
  const device = { manufacturer: 'Sungrow', model: 'SG10', serialNumber: ' sn1 ', specifications: '', productId: 'p1' }
  assert.match(replacementError(items, {}), /thiết bị mới/)
  assert.equal(replacementError(items, { i1: device }), null)
  assert.match(replacementError(visit.items, { i1: device, i2: { ...device, serialNumber: 'SN1' } }), /cùng serial/)
  const body = workReportBody(visit, 'xong', {}, '', new Set(), { i1: device })
  assert.deepEqual(body.replacements, [
    {
      replacedAssetId: 'a1',
      manufacturer: 'Sungrow',
      model: 'SG10',
      serialNumber: 'sn1',
      specifications: null,
      productId: 'p1',
    },
  ])
})

const part = (extra = {}) => ({
  key: '1',
  productId: null,
  name: 'Quạt',
  unitPrice: '1.500.000',
  quantity: '2',
  kind: 'PARTS',
  ...extra,
})

test('báo giá: chỉ phần khách trả, không gửi tổng tiền', () => {
  const items = quotableItems([
    service('i1', { status: 'OPEN' }),
    service('i2', { status: 'OPEN', coverage: 'MANUFACTURER_WARRANTY', payableRemedies: ['LABOR', 'TRANSPORT'] }),
    service('i3', { status: 'OPEN', coverage: 'MANUFACTURER_WARRANTY' }),
    service('i4', { status: 'DONE' }),
  ])
  assert.deepEqual(
    items.map((i) => i.itemId),
    ['i1', 'i2'],
  )
  assert.deepEqual(allowedKinds(items[1]), ['LABOR', 'TRANSPORT'])
  const labor = part({ key: '2', name: 'Công', kind: 'LABOR', unitPrice: '200000', quantity: '1,5' })
  assert.match(quotationError(items, { i1: [part()] }), /ít nhất một khoản/)
  assert.match(quotationError(items, { i1: [part()], i2: [part()] }), /bảo hành chịu/)
  assert.match(quotationError(items, { i1: [part({ unitPrice: '0' })], i2: [labor] }), /đơn giá/)
  assert.match(quotationError(items, { i1: [part({ quantity: 'x' })], i2: [labor] }), /Số lượng/)
  const twice = [part({ productId: 'p' }), part({ productId: 'p' })]
  assert.match(quotationError(items, { i1: twice, i2: [labor] }), /một lần/)

  const lines = { i1: [part(), part({ productId: 'p', quantity: '3' })], i2: [labor] }
  assert.equal(quotationError(items, lines), null)
  const body = quotationBody(items, lines, ' ')
  assert.deepEqual(body.lines[0].components, [{ productId: 'p', quantity: 3 }])
  assert.deepEqual(body.lines[0].customComponents, [{ name: 'Quạt', quantity: 2, unitPrice: 1500000, kind: 'PARTS' }])
  assert.equal(body.lines[1].customComponents[0].quantity, 1.5)
  assert.deepEqual([body.repairWarrantyMonths, body.note], [null, null])
  assert.equal(JSON.stringify(body).includes('otal'), false)
  assert.equal(componentsTotal([part(), labor]), 3_300_000)
})

test('loại chi phí của sản phẩm danh mục như backend', () => {
  assert.equal(productKind('TRANSPORT'), 'TRANSPORT')
  assert.equal(productKind('INSTALLATION_LABOR'), 'LABOR')
  assert.equal(productKind('SOLAR_PANEL'), 'PARTS')
})

test('khi nào báo giá được; mỗi báo giá hiện một lần', () => {
  assert.equal(canQuote('AWAITING_QUOTATION', 'FAULT'), true)
  assert.equal(canQuote('AWAITING_QUOTATION', 'MAINTENANCE'), false)
  assert.equal(canQuote('AWAITING_DECISION', 'FAULT'), false)
  assert.equal(canQuote(undefined, 'FAULT'), false)
  const q = (quotationId, status = 'QUOTED') => ({ quotationId, status })
  assert.deepEqual(quotationIds([q('a'), q('a'), q(null), q('b', 'DECLINED')]), ['a'])
})

test('paymentState: chỉ PAID khi báo giá đã PAID; 0 đồng thì không mở thanh toán', () => {
  const view = (quotationStatus, current = null, nothingToPay = false) =>
    paymentState({ quotationStatus, nothingToPay, current })
  const attempt = (status, method = 'ONLINE') => ({ status, method })
  assert.equal(view('ISSUED'), 'NOT_PAYABLE')
  assert.equal(view('ACCEPTED', null, true), 'NOT_PAYABLE')
  assert.equal(view('ACCEPTED'), 'AWAITING_PAYMENT')
  assert.equal(view('ACCEPTED', attempt('EXPIRED')), 'AWAITING_PAYMENT')
  assert.equal(view('ACCEPTED', attempt('PENDING')), 'ONLINE_IN_PROGRESS')
  assert.equal(view('ACCEPTED', attempt('PENDING', 'CASH')), 'AWAITING_CASH_CONFIRMATION')
  assert.equal(view('ACCEPTED', attempt('PAID')), 'SETTLING')
  assert.equal(view('ACCEPTED', attempt('REFUND_REQUIRED')), 'NOT_PAYABLE')
  assert.equal(view('PAID', attempt('PAID')), 'PAID')
})
