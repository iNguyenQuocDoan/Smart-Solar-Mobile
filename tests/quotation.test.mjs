import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, apiErrorFrom } from '../src/lib/api/errors.ts'
import {
  issueErrorMessage,
  lineIdentity,
  quotationErrorMessage,
  quotationStatusMeta,
  quotationStepText,
} from '../src/lib/quotation/display.ts'
import {
  addedQuantity,
  bomCartPlan,
  canCreateCart,
  canRecordAgreed,
  canReviseCart,
  cartIssueBlockers,
  cartQuantityError,
  customerTotal,
  decisionNoteError,
  declineNote,
  priceProblemLineIds,
  quotationStage,
  workingQuotation,
} from '../src/lib/quotation/rules.ts'

const line = (extra = {}) => ({
  lineId: 'l1',
  lineNumber: 1,
  productId: 'p1',
  sku: 'PV-550',
  name: 'Tấm pin 550W',
  brand: 'JA Solar',
  model: 'JAM72',
  unit: 'tấm',
  quantity: 10,
  unitPrice: 1_200_000,
  catalogUnitPrice: 1_200_000,
  lineTotal: 12_000_000,
  description: 'SOLAR_PANEL',
  ...extra,
})

const quote = (extra = {}) => ({
  quotationId: 'q1',
  quoteNumber: 'QT-20261202-ABC123',
  surveyRequestId: 's1',
  version: 1,
  previousQuotationId: null,
  status: 'DRAFT',
  currency: 'VND',
  lines: [],
  equipmentSubtotal: 0,
  laborCost: 0,
  transportCost: 0,
  otherServiceCost: 0,
  subtotal: 0,
  discountAmount: 0,
  taxRatePercent: 8,
  taxAmount: 0,
  totalAmount: 0,
  validUntil: null,
  isExpired: false,
  canAccept: false,
  terms: null,
  notes: null,
  issuedAt: null,
  acceptedAt: null,
  revisionReason: null,
  revision: 1,
  origin: 'TECHNICIAN',
  surveyChanged: false,
  closedAt: null,
  closeReason: null,
  contractId: null,
  servicePackages: [],
  panelQuantity: null,
  grandTotal: null,
  ...extra,
})

test('bản đang làm: giỏ nháp trước, rồi bản đang hiệu lực, rồi bản mới nhất', () => {
  const issued = quote({ quotationId: 'a', version: 1, status: 'ISSUED' })
  const draft = quote({ quotationId: 'b', version: 2, status: 'DRAFT', previousQuotationId: 'a' })
  const legacy = quote({ quotationId: 'c', version: 3, status: 'DRAFT', origin: 'SALES' })
  assert.equal(workingQuotation([issued, draft]).quotationId, 'b')
  assert.equal(workingQuotation([issued, legacy]).quotationId, 'a')
  assert.equal(workingQuotation([quote({ status: 'SUPERSEDED' })]).status, 'SUPERSEDED')
  assert.equal(workingQuotation([]), null)
})

test('lập giỏ mới và lập bản sửa theo trạng thái các bản', () => {
  assert.equal(canCreateCart([], 'FEASIBLE'), true)
  assert.equal(canCreateCart([], 'NOT_FEASIBLE'), false)
  assert.equal(canCreateCart([quote({ origin: 'SALES' })], 'FEASIBLE'), true)
  assert.equal(canCreateCart([quote()], 'FEASIBLE'), false)
  assert.equal(canCreateCart([quote({ status: 'REJECTED' })], null), false)

  const issued = quote({ quotationId: 'a', status: 'ISSUED' })
  assert.equal(canReviseCart(issued, [issued]), true)
  assert.equal(canReviseCart(issued, [issued, quote({ quotationId: 'b', version: 2 })]), false)
  assert.equal(canReviseCart(quote({ status: 'ACCEPTED' }), []), false)
  const replaced = quote({ quotationId: 'b', status: 'ISSUED', previousQuotationId: 'a' })
  assert.equal(canReviseCart(issued, [issued, replaced]), false)
})

test('chốt giỏ: cần ít nhất một dòng và công trình lắp được', () => {
  assert.deepEqual(cartIssueBlockers(quote(), 'FEASIBLE'), ['Thêm ít nhất một sản phẩm.'])
  assert.deepEqual(cartIssueBlockers(quote({ lines: [line()] }), 'FEASIBLE'), [])
  assert.equal(cartIssueBlockers(quote({ lines: [line()] }), 'NOT_FEASIBLE').length, 1)
  assert.deepEqual(cartIssueBlockers(quote({ status: 'ISSUED' })), [])
})

test('số lượng một dòng: thiết bị số nguyên, dịch vụ tới 3 số lẻ, cộng dồn khi thêm lại', () => {
  assert.equal(cartQuantityError(2, true), null)
  assert.equal(cartQuantityError(2.5, true), 'Thiết bị nhập số nguyên.')
  assert.equal(cartQuantityError(2.5, false), null)
  assert.equal(cartQuantityError(1.2345, false), 'Số lượng có tối đa 3 chữ số thập phân.')
  assert.equal(cartQuantityError(0), 'Số lượng phải lớn hơn 0.')
  assert.equal(cartQuantityError(Number.NaN), 'Số lượng phải lớn hơn 0.')
  assert.match(cartQuantityError(100_001), /tối đa/)
  assert.equal(addedQuantity([line()], 'p1', 2), 12)
  assert.equal(addedQuantity([line()], 'p2', 2), 2)
})

test('lấy từ bảng vật tư: bỏ sản phẩm đã có, gộp trùng, bỏ qua sản phẩm không bán được', () => {
  const catalog = [
    { id: 'p1', name: 'Tấm pin', status: 'ACTIVE', unitPrice: 1, currency: 'VND' },
    { id: 'p2', name: 'Inverter', status: 'ACTIVE', unitPrice: 1, currency: 'VND' },
    { id: 'p3', name: 'Cáp cũ', status: 'INACTIVE', unitPrice: 1 },
    { id: 's1', name: 'Nhân công', status: 'ACTIVE', unitPrice: 0 },
  ]
  const bom = {
    materials: [
      { productId: 'p1', quantity: 10 },
      { productId: 'p2', quantity: 1 },
      { productId: 'p2', quantity: 1 },
      { productId: 'p3', quantity: 5 },
    ],
    serviceItems: [{ productId: 's1', quantity: 5.5 }],
  }
  const plan = bomCartPlan(bom, [line()], catalog)
  assert.deepEqual(plan.items, [{ productId: 'p2', quantity: 2 }])
  assert.deepEqual(plan.skipped, ['Cáp cũ', 'Nhân công'])
  assert.equal(plan.overflow, 0)
  assert.deepEqual(bomCartPlan(null, [], catalog).items, [])
})

test('dòng không định giá được lúc chốt', () => {
  assert.deepEqual(priceProblemLineIds({ items: [{ lineId: 'l1' }, { productId: 'x' }] }), ['l1'])
  assert.deepEqual(priceProblemLineIds(null), [])
})

test('ghi quyết định: đồng ý cần canAccept, không đồng ý / muốn sửa phải ghi chú', () => {
  assert.equal(canRecordAgreed(quote({ status: 'ISSUED', canAccept: true })), true)
  assert.equal(canRecordAgreed(quote({ status: 'ISSUED', canAccept: false })), false)
  assert.equal(decisionNoteError('AGREED', ''), null)
  assert.match(decisionNoteError('DECLINED', '  '), /Ghi điều khách nói/)
  assert.equal(decisionNoteError('REVISION_NEEDED', 'Đổi inverter'), null)
  assert.equal(decisionNoteError('AGREED', 'x'.repeat(1001)), 'Tối đa 1000 ký tự.')
  assert.equal(declineNote('DECLINED_ON_SITE: khách thấy đắt'), 'khách thấy đắt')
  assert.equal(declineNote(null), null)
})

test('tổng cho khách là grandTotal', () => {
  assert.equal(customerTotal(quote({ totalAmount: 100, grandTotal: 150 })), 150)
  assert.equal(customerTotal(quote({ totalAmount: 100, grandTotal: null })), 100)
})

test('bước báo giá: câu và nút theo trạng thái báo giá', () => {
  assert.deepEqual(quotationStepText(quotationStage([], 'FEASIBLE')), {
    detail: 'Lập từ vật tư đã chốt trong biên bản.',
    action: 'Lập báo giá',
    done: false,
  })
  assert.equal(quotationStage([], 'NOT_FEASIBLE').kind, 'not-feasible')
  assert.equal(quotationStepText(quotationStage([], 'NOT_FEASIBLE')).action, null)
  assert.match(quotationStepText(quotationStage([quote({ lines: [line()] })], 'FEASIBLE')).detail, /1 dòng/)
  const issued = quote({ status: 'ISSUED', canAccept: true })
  assert.equal(quotationStepText(quotationStage([issued], 'FEASIBLE')).action, 'Trình bày cho khách')
  const expired = quote({ status: 'ISSUED', isExpired: true })
  assert.match(quotationStepText(quotationStage([expired], 'FEASIBLE')).detail, /hết hạn/)
  const accepted = quote({ status: 'ACCEPTED', acceptedAt: '2026-12-02T03:00:00Z', contractId: 'c1' })
  const step = quotationStepText(quotationStage([accepted], 'FEASIBLE'))
  assert.equal(step.done, true)
  assert.equal(step.detail, 'Khách đồng ý lúc 02/12 10:00.')
})

test('nhãn trạng thái, nhận dạng dòng và câu lỗi', () => {
  assert.equal(quotationStatusMeta(quote({ status: 'ISSUED', isExpired: true })).label, 'Hết hạn')
  assert.equal(quotationStatusMeta(quote({ status: 'ISSUED', surveyChanged: true })).tone, 'warning')
  assert.equal(quotationStatusMeta(quote({ status: 'ACCEPTED' })).tone, 'success')
  assert.equal(lineIdentity(line()), 'Tấm pin, JA Solar, JAM72, mã PV-550')
  assert.match(quotationErrorMessage(new ApiError('x', 400, 'QUOTATION_PRICE_MISSING')), /chưa có giá/)
  assert.match(quotationErrorMessage(new ApiError('x', 429, null, 30)), /30 giây/)
  const blocked = new ApiError('x', 409, 'QUOTATION_SERVICE_PACKAGE_INACTIVE', null, null, {
    packages: [{ kind: 'MAINTENANCE', packageId: 'pk1', code: 'QUOTATION_SERVICE_PACKAGE_INACTIVE' }],
  })
  const q = quote({ servicePackages: [{ kind: 'MAINTENANCE', packageId: 'pk1', packageName: 'Bảo trì cơ bản' }] })
  assert.match(issueErrorMessage(blocked, q), /Gói bảo trì "Bảo trì cơ bản": gói đã ngừng bán/)
})

test('khách đồng ý: lỗi lập hợp đồng báo đúng lý do, không phải câu 400 chung', () => {
  const warranty = apiErrorFrom(400, {
    isSuccess: false,
    error: { code: 'CONTRACT_WARRANTY_REQUIRED', message: 'No default installation warranty is configured' },
  })
  assert.match(quotationErrorMessage(warranty), /bảo hành lắp đặt mặc định/)
  assert.notEqual(quotationErrorMessage(warranty), 'Dữ liệu gửi lên chưa hợp lệ.')
  const existing = apiErrorFrom(409, { isSuccess: false, error: { code: 'CONTRACT_ALREADY_EXISTS', message: 'x' } })
  assert.match(quotationErrorMessage(existing), /đã có hợp đồng/)
})

test('giỏ báo giá: chỉ còn chọn gói bảo vệ thiên tai; gói bảo trì chọn từ trước trên bản nháp chỉ bỏ được', async () => {
  const { BUNDLED_KINDS, retiredPackageOnDraft, packagesInKindOrder } = await import('../src/lib/quotation/rules.ts')
  assert.deepEqual([...BUNDLED_KINDS], ['DISASTER_PROTECTION'])
  const maintenance = { kind: 'MAINTENANCE', packageName: 'Bảo trì 2 lần/năm' }
  const disaster = { kind: 'DISASTER_PROTECTION', packageName: 'Thiên tai' }
  assert.equal(retiredPackageOnDraft({ status: 'DRAFT', servicePackages: [disaster, maintenance] }), maintenance)
  assert.equal(retiredPackageOnDraft({ status: 'ISSUED', servicePackages: [maintenance] }), null)
  assert.equal(retiredPackageOnDraft({ status: 'DRAFT', servicePackages: [disaster] }), null)
  assert.deepEqual(
    packagesInKindOrder([disaster, maintenance]).map((p) => p.kind),
    ['MAINTENANCE', 'DISASTER_PROTECTION'],
  )
})
