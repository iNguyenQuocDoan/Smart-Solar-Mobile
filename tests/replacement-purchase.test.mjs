import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canStartReplacementPurchase,
  isOpenPurchase,
  ownedByOther,
  purchaseContractStatus,
  purchaseSurveyStatus,
  startPurchaseErrorText,
} from '../src/lib/replacementPurchase.ts'

const visit = { purpose: 'REPAIR', status: 'IN_PROGRESS', assignmentStatus: 'ACCEPTED' }
const receipt = { status: 'CONFIRMED' }
const item = {
  repairOutcome: 'NOT_REPAIRED',
  replacement: null,
  status: 'UNDER_REPAIR',
  unrepairedReturnAuthorizedAt: '2026-12-12T01:00:00Z',
}

test('mua thiết bị thay thế: chỉ hiện khi đủ điều kiện của backend', () => {
  assert.equal(canStartReplacementPurchase(visit, receipt, item), true)
  assert.equal(
    canStartReplacementPurchase({ ...visit, purpose: 'REWORK' }, receipt, { ...item, status: 'RETURNED' }),
    true,
  )
  assert.equal(canStartReplacementPurchase({ ...visit, purpose: 'INSPECTION' }, receipt, item), false)
  assert.equal(canStartReplacementPurchase({ ...visit, status: 'SCHEDULED' }, receipt, item), false)
  assert.equal(canStartReplacementPurchase({ ...visit, assignmentStatus: 'PENDING' }, receipt, item), false)
  assert.equal(canStartReplacementPurchase(visit, { status: 'PENDING_ACKNOWLEDGEMENT' }, item), false)
  assert.equal(canStartReplacementPurchase(visit, receipt, { ...item, unrepairedReturnAuthorizedAt: null }), false)
  assert.equal(canStartReplacementPurchase(visit, receipt, { ...item, repairOutcome: 'REPAIRED' }), false)
  assert.equal(canStartReplacementPurchase(visit, receipt, { ...item, replacement: { model: 'X' } }), false)
  assert.equal(canStartReplacementPurchase(visit, receipt, { ...item, status: 'CANCELLED' }), false)
})

test('mua thiết bị thay thế: lần mua đang mở, chủ lịch khảo sát, nhãn lạ và lỗi', () => {
  const fact = { surveyRequestStatus: 'Scheduled', appointmentTechnicianUserId: 'tech-a' }
  assert.equal(isOpenPurchase(fact), true)
  assert.equal(isOpenPurchase({ ...fact, surveyRequestStatus: 'Cancelled' }), false)
  assert.equal(isOpenPurchase(null), false)
  assert.equal(ownedByOther(fact, 'tech-b'), true)
  assert.equal(ownedByOther(fact, 'tech-a'), false)
  assert.equal(purchaseSurveyStatus('Weird').label, 'Không xác định')
  assert.equal(purchaseContractStatus('WEIRD'), 'Không xác định')
  assert.equal(purchaseContractStatus(null), null)
  assert.match(startPurchaseErrorText('AFTER_SALES_TECHNICIAN_UNAVAILABLE'), /lịch khảo sát khác/)
  assert.equal(startPurchaseErrorText('OTHER'), null)
})
