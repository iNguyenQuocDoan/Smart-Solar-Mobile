import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import {
  assignToPages,
  canFinalizeSignature,
  canStartSignature,
  currentPages,
  currentSignatureSet,
  pageCountError,
  parseVnDate,
  signatureErrorMessage,
  signatureStepText,
  signedOnError,
  vnDate,
} from '../src/lib/payment/signature.ts'

const set = (extra = {}) => ({
  signatureSetId: 's1',
  contractId: 'c1',
  version: 1,
  status: 'UPLOADING',
  expectedPageCount: 3,
  uploadedPageCount: 1,
  missingPages: [2, 3],
  signedOn: null,
  note: null,
  createdAt: '2026-12-02T08:00:00Z',
  finalizedAt: null,
  revision: 2,
  pages: [],
  ...extra,
})

const contract = (plan = {}, extra = {}) => ({
  contractId: 'c1',
  contractNumber: 'HD-001',
  version: 1,
  status: 'AWAITING_SIGNATURE',
  paymentPlan: {
    stage: 'DEPOSIT_VERIFIED',
    total: 100,
    depositPaid: true,
    paperSigned: false,
    readyForInstallation: false,
    signature: null,
    ...plan,
  },
  ...extra,
})

test('bắt đầu ký: đã nhận 30%, hợp đồng chờ ký, chưa chốt', () => {
  assert.equal(canStartSignature(contract()), true)
  assert.equal(canStartSignature(contract({ depositPaid: false })), false)
  assert.equal(canStartSignature(contract({}, { status: 'DRAFT' })), false)
  assert.equal(canStartSignature(contract({ signature: set({ status: 'FINALIZED' }) })), false)
  assert.equal(canStartSignature({ status: 'AWAITING_SIGNATURE', paymentPlan: null }), false)
})

test('lần tải đang dùng và trang hiện hành', () => {
  const old = set({ signatureSetId: 'old', status: 'SUPERSEDED' })
  assert.equal(currentSignatureSet([old, set()], contract()).signatureSetId, 's1')
  assert.equal(currentSignatureSet([old], contract({ signature: set({ signatureSetId: 'x' }) })).signatureSetId, 'x')
  assert.equal(currentSignatureSet(undefined, contract()), null)
  const pages = [
    { pageNumber: 2, replacedAt: null },
    { pageNumber: 1, replacedAt: '2026-12-02T08:10:00Z' },
    { pageNumber: 1, replacedAt: null },
  ]
  assert.deepEqual(
    currentPages(pages).map((p) => p.pageNumber),
    [1, 2],
  )
})

test('chốt khi đủ trang', () => {
  assert.equal(canFinalizeSignature(set()), false)
  assert.equal(canFinalizeSignature(set({ uploadedPageCount: 3, missingPages: [] })), true)
  assert.equal(canFinalizeSignature(set({ uploadedPageCount: 3, missingPages: [], status: 'FINALIZED' })), false)
})

test('số trang, ngày ký kiểu Việt Nam', () => {
  assert.equal(pageCountError(''), 'Ghi số trang của hợp đồng giấy.')
  assert.equal(pageCountError('3'), null)
  assert.match(pageCountError('51'), /1 tới 50/)
  assert.match(pageCountError('2.5'), /1 tới 50/)
  assert.equal(parseVnDate('2/12/2026'), '2026-12-02')
  assert.equal(parseVnDate('02-12-2026'), '2026-12-02')
  assert.equal(parseVnDate('31/02/2026'), null)
  assert.equal(parseVnDate('2026-12-02'), null)
  assert.equal(vnDate('2026-12-02'), '02/12/2026')
  assert.equal(signedOnError('', '2026-12-02'), null)
  assert.equal(signedOnError('01/12/2026', '2026-12-02'), null)
  assert.equal(signedOnError('03/12/2026', '2026-12-02'), 'Ngày ký không sau hôm nay.')
  assert.match(signedOnError('hôm qua', '2026-12-02'), /02\/12\/2026/)
})

test('xếp ảnh vào trang: trang thiếu trước, trang được chọn để thay, ảnh thừa', () => {
  const missing = assignToPages(['a', 'b', 'c'], { expected: 4, filled: [1, 3] })
  assert.deepEqual(
    missing.assigned.map((x) => [x.item, x.pageNumber]),
    [
      ['a', 2],
      ['b', 4],
    ],
  )
  assert.deepEqual(missing.extra, ['c'])
  const replace = assignToPages(['a'], { expected: 4, filled: [1, 2, 3], startPage: 2 })
  assert.deepEqual(replace.assigned, [{ item: 'a', pageNumber: 2 }])
})

test('câu lỗi và bước ký hợp đồng giấy', () => {
  const incomplete = new ApiError('x', 409, 'CONTRACT_SIGNED_PAGES_INCOMPLETE', null, null, { missingPages: [2, 3] })
  assert.equal(signatureErrorMessage(incomplete), 'Còn thiếu trang 2, 3 nên chưa chốt được.')
  assert.match(signatureErrorMessage(new ApiError('x', 409, 'CONTRACT_DEPOSIT_REQUIRED')), /30%/)
  assert.equal(signatureStepText(contract({ depositPaid: false }), null).done, false)
  assert.match(signatureStepText(contract(), null).detail, /In hợp đồng/)
  assert.equal(signatureStepText(contract(), set()).detail, 'Đã chụp 1/3 trang. Đủ trang thì chốt.')
  const done = signatureStepText(contract(), set({ status: 'FINALIZED', finalizedAt: '2026-12-02T09:00:00Z' }))
  assert.deepEqual(done, { detail: 'Đã chốt 3 trang lúc 02/12 16:00.', done: true })
})
