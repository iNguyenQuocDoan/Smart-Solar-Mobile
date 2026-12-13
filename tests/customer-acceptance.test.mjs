import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  acceptanceBody,
  acceptanceErrorText,
  acceptanceNeedsReload,
  canDecideAcceptance,
  reworkReasonError,
} from '../src/lib/customerAcceptance.ts'

const pending = {
  round: 1,
  requestedAt: '2026-12-12T08:00:00Z',
  completionReport: 'Xong',
  decision: 'PENDING',
  decidedAt: null,
  reason: null,
}

test('nghiệm thu chỉ khi đã báo hoàn thành và còn lượt chờ', () => {
  assert.equal(canDecideAcceptance({ status: 'PENDING_CUSTOMER_ACCEPTANCE', acceptances: [pending] }), true)
  assert.equal(canDecideAcceptance({ status: 'PENDING_CUSTOMER_ACCEPTANCE', acceptances: [] }), false)
  assert.equal(canDecideAcceptance({ status: 'IN_PROGRESS', acceptances: [pending] }), false)
  assert.equal(canDecideAcceptance({ status: 'COMPLETED', acceptances: [{ ...pending, decision: 'ACCEPTED' }] }), false)
})

test('thân lệnh: đồng ý không gửi lý do, yêu cầu sửa gửi lý do và revision', () => {
  assert.deepEqual(acceptanceBody('ACCEPT', 'bất kỳ', 4), { decision: 'ACCEPT', reason: null, expectedRevision: 4 })
  assert.deepEqual(acceptanceBody('REQUEST_REWORK', '  Lệch tấm pin ', undefined), {
    decision: 'REQUEST_REWORK',
    reason: 'Lệch tấm pin',
    expectedRevision: null,
  })
  assert.match(reworkReasonError('   '), /chỗ cần sửa/)
  assert.equal(reworkReasonError('x'.repeat(2001)), 'Tối đa 2000 ký tự.')
  assert.equal(reworkReasonError('Lệch tấm pin'), null)
})

test('lỗi nghiệm thu: câu cho khách, dữ liệu cũ thì tải lại', () => {
  assert.match(acceptanceErrorText('INSTALLATION_CONTRACTED_EQUIPMENT_MISMATCH'), /hợp đồng/)
  // Mã cũ đã bỏ ở backend 9b9a1c5: không còn câu riêng
  assert.equal(acceptanceErrorText('INSTALLATION_SUBSTITUTION_APPROVAL_REQUIRED'), null)
  assert.equal(acceptanceErrorText('VALIDATION_FAILED'), null)
  assert.equal(acceptanceNeedsReload('INSTALLATION_STALE_REVISION'), true)
  assert.equal(acceptanceNeedsReload('INSTALLATION_INVALID_STATE'), true)
  assert.equal(acceptanceNeedsReload('INSTALLATION_CONTRACTED_EQUIPMENT_MISMATCH'), false)
})
