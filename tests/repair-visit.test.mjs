// Chẩn đoán có mã lỗi, sửa luôn trong buổi, thay thiết bị và báo giá sửa chữa của kỹ thuật viên (Business V3)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  continueError,
  finishLabel,
  inspectionBody,
  inspectionError,
  newItem,
  replaceableItems,
  replacementBlockedText,
  replacementError,
  workReportBody,
  workResultError,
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

test('sửa luôn: không còn ô ước tính phút; cần đủ vật tư và buổi chưa hết giờ (9b9a1c5)', () => {
  const visit = { endsAt: '2026-12-11T12:00:00+07:00' }
  const now = Date.parse('2026-12-11T11:00:00+07:00')
  assert.equal(continueError(true, visit, now), null)
  assert.match(continueError(false, visit, now), /vật tư/)
  assert.match(continueError(true, visit, Date.parse('2026-12-11T12:00:00+07:00')), /hết giờ/)
  assert.equal(finishLabel('INSPECTION'), 'Hoàn thành kiểm tra')
  assert.equal(finishLabel('REPAIR'), 'Hoàn thành sửa chữa')
  assert.equal(finishLabel('MAINTENANCE'), 'Hoàn thành bảo trì')
})

const service = (itemId, extra = {}) => ({
  itemId,
  assetId: 'a1',
  description: 'Inverter',
  status: 'AUTHORIZED',
  coverage: 'CHARGEABLE',
  ...extra,
})

test('thay thiết bị: chỉ hạng mục có cách thay đã chấp nhận, đủ serial và không trùng', () => {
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
  // Chưa sửa được: không gửi kết quả, không gửi thiết bị mới
  const failed = workReportBody(visit, 'xong', {}, 'thiếu linh kiện', new Set(), { i1: device }, 'NOT_COMPLETED')
  assert.deepEqual([failed.results, failed.replacements], [[], []])
  const done = { workResult: ' ok ', partsUsed: '' }
  const body = workReportBody(visit, 'xong', { i1: done }, '', new Set(), { i1: device })
  // Làm xong: mọi hạng mục được phép làm đều gửi
  assert.deepEqual(body.results, [
    { itemId: 'i1', workResult: 'ok', partsUsed: null },
    { itemId: 'i2', workResult: null, partsUsed: null },
  ])
  // Khách mua, đã chọn sản phẩm: hãng, model lấy theo sản phẩm ở backend
  assert.deepEqual(body.replacements, [
    {
      replacedAssetId: 'a1',
      manufacturer: null,
      model: null,
      serialNumber: 'sn1',
      specifications: null,
      productId: 'p1',
    },
  ])
  const typed = { ...device, productId: null }
  assert.deepEqual(workReportBody(visit, 'xong', { i1: done }, '', new Set(), { i1: typed }).replacements[0], {
    replacedAssetId: 'a1',
    manufacturer: 'Sungrow',
    model: 'SG10',
    serialNumber: 'sn1',
    specifications: null,
    productId: null,
  })
  assert.match(replacementError(items, { i1: { ...typed, model: ' ' } }), /hãng, model và serial/)
})

test('thay miễn phí: chỉ serial; không gửi sản phẩm, hãng, model (backend lấy của thiết bị cũ)', () => {
  const visit = { items: [service('i1', { coverage: 'MANUFACTURER_WARRANTY' })] }
  const free = { manufacturer: '', model: '', serialNumber: 'NEW1', specifications: '', productId: 'other' }
  assert.equal(replacementError(visit.items, { i1: free }), null)
  assert.match(replacementError(visit.items, { i1: { ...free, serialNumber: '' } }), /serial/)
  const body = workReportBody(visit, 'xong', { i1: { workResult: '', partsUsed: '' } }, '', new Set(), {
    i1: free,
  })
  assert.deepEqual(body.replacements, [
    {
      replacedAssetId: 'a1',
      manufacturer: null,
      model: null,
      serialNumber: 'NEW1',
      specifications: null,
      productId: null,
    },
  ])
  assert.match(
    replacementBlockedText('AFTER_SALES_REPLACEMENT_PRODUCT_BLOCKED', { reason: 'ORIGINAL_PRODUCT_UNKNOWN' }),
    /không thay/,
  )
  assert.match(
    replacementBlockedText('AFTER_SALES_REPLACEMENT_PRODUCT_BLOCKED', { reason: 'ORIGINAL_PRODUCT_UNAVAILABLE' }),
    /không còn trong danh mục/,
  )
  assert.equal(replacementBlockedText('AFTER_SALES_DUPLICATE_SERIAL', null), null)
})

test('hoàn thành sửa chữa: một kết quả cho cả buổi, không báo từng phần (f302d0d)', () => {
  const visit = { items: [service('i1'), service('i2', { assetId: 'a2' })] }
  assert.match(workResultError(visit, null, '', new Set()), /Chọn kết quả buổi làm/)
  assert.equal(workResultError(visit, 'COMPLETED', '', new Set()), null)
  assert.match(workResultError(visit, 'NOT_COMPLETED', ' ', new Set()), /Chưa sửa được vì sao/)
  assert.equal(workResultError(visit, 'NOT_COMPLETED', 'thiếu linh kiện', new Set()), null)
  // Buổi chỉ lắp lại thiết bị đã về: không có hạng mục cần chọn kết quả
  assert.equal(workResultError(visit, null, '', new Set(['i1', 'i2'])), null)
  const completed = workReportBody(visit, 'xong', {}, '', new Set(['i2']))
  assert.deepEqual(
    completed.results.map((r) => r.itemId),
    ['i1'],
  )
  const failed = workReportBody(visit, 'đã thử', {}, ' thiếu linh kiện ', new Set(), {}, 'NOT_COMPLETED')
  assert.deepEqual(failed.results, [])
  assert.equal(failed.findingNote, 'thiếu linh kiện')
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
  // 9bff5a9: khoản tự ghi chỉ là nhân công / vận chuyển; linh kiện là sản phẩm danh mục
  const laborLine = (extra = {}) => part({ name: 'Công thay quạt', kind: 'LABOR', ...extra })
  assert.match(quotationError(items, { i1: [laborLine()] }), /ít nhất một khoản/)
  assert.match(quotationError(items, { i1: [laborLine()], i2: [part({ productId: 'q' })] }), /bảo hành chịu/)
  assert.match(quotationError(items, { i1: [part()], i2: [labor] }), /nhân công hoặc vận chuyển/)
  assert.match(quotationError(items, { i1: [laborLine({ unitPrice: '0' })], i2: [labor] }), /đơn giá/)
  assert.match(quotationError(items, { i1: [laborLine({ quantity: 'x' })], i2: [labor] }), /Số lượng/)
  const twice = [part({ productId: 'p' }), part({ productId: 'p' })]
  assert.match(quotationError(items, { i1: twice, i2: [labor] }), /một lần/)

  const lines = { i1: [laborLine(), part({ productId: 'p', quantity: '3' })], i2: [labor] }
  assert.equal(quotationError(items, lines), null)
  const body = quotationBody(items, lines, ' ')
  assert.deepEqual(body.lines[0].components, [{ productId: 'p', quantity: 3 }])
  assert.deepEqual(body.lines[0].customComponents, [
    { name: 'Công thay quạt', quantity: 2, unitPrice: 1500000, kind: 'LABOR' },
  ])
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
