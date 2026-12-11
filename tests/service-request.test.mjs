// Yêu cầu bảo hành, sửa chữa của khách trên app (luồng 3)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notificationTarget } from '../src/lib/notifications.ts'
import {
  byRank,
  faultError,
  incidentAt,
  nextStep,
  requestStatus,
  visitAwaitingCustomer,
} from '../src/lib/serviceRequest.ts'

const fmt = (a, b) => `${a}-${b}`
const request = (extra = {}) => ({
  requestId: 'r1',
  status: 'SUBMITTED',
  visits: [],
  quotations: [],
  equipmentPickups: [],
  outcome: null,
  cancellationRequestedAt: null,
  cancellationReason: null,
  createdAt: '2026-12-01T00:00:00Z',
  ...extra,
})
const visit = (extra = {}) => ({
  visitId: 'v1',
  purpose: 'REPAIR',
  status: 'SCHEDULED',
  assignmentStatus: 'ACCEPTED',
  technicianName: 'An',
  startsAt: 'S',
  endsAt: 'E',
  customerConfirmationRequired: false,
  customerConfirmedAt: null,
  ...extra,
})

test('nextStep: phiếu nhận chờ khách đứng trước mọi việc khác', () => {
  const r = request({
    status: 'IN_PROGRESS',
    equipmentPickups: [{ status: 'PENDING_ACKNOWLEDGEMENT', items: [] }],
    visits: [visit({ status: 'IN_PROGRESS' })],
  })
  assert.equal(nextStep(r, fmt).title, 'Bạn cần xác nhận phiếu nhận thiết bị')
  assert.equal(nextStep(r, fmt).tone, 'danger')
  assert.equal(requestStatus(r).tone, 'danger')
})

test('nextStep: thiết bị đang ở nơi sửa, xác nhận lịch, nghiệm thu, báo giá trên web', () => {
  const away = request({
    status: 'READY_FOR_WORK',
    equipmentPickups: [{ status: 'CONFIRMED', items: [{ status: 'UNDER_REPAIR' }] }],
  })
  assert.equal(nextStep(away, fmt).title, 'Thiết bị đang được sửa')
  const confirm = request({ status: 'SCHEDULED', visits: [visit({ customerConfirmationRequired: true })] })
  assert.equal(nextStep(confirm, fmt).title, 'Bạn cần xác nhận lịch hẹn')
  assert.ok(visitAwaitingCustomer(confirm))
  assert.equal(
    visitAwaitingCustomer(
      request({ visits: [visit({ customerConfirmationRequired: true, customerConfirmedAt: 'x' })] }),
    ),
    null,
  )
  assert.equal(nextStep(request({ status: 'PENDING_CUSTOMER_ACCEPTANCE' }), fmt).title, 'Bạn cần nghiệm thu')
  assert.match(nextStep(request({ status: 'AWAITING_CUSTOMER', quotations: [{ status: 'ISSUED' }] }), fmt).body, /web/)
  assert.equal(nextStep(request({ status: 'SCHEDULED', visits: [visit()] }), fmt).body, 'S-E')
  assert.equal(nextStep(request({ status: 'COMPLETED', outcome: 'REPAIRED' }), fmt).body, 'Đã sửa xong')
})

test('byRank: việc của khách trước, đã đóng cuối', () => {
  const list = [
    request({ requestId: 'done', status: 'COMPLETED' }),
    request({ requestId: 'open', status: 'SUBMITTED', createdAt: '2026-12-02T00:00:00Z' }),
    request({ requestId: 'todo', status: 'PENDING_CUSTOMER_ACCEPTANCE' }),
  ].sort(byRank)
  assert.deepEqual(
    list.map((r) => r.requestId),
    ['todo', 'open', 'done'],
  )
})

test('faultError: chọn công trình, mô tả 5 đến 2000 ký tự', () => {
  assert.equal(faultError({ projectId: '', description: 'Mất điện' }), 'Chọn công trình.')
  assert.match(faultError({ projectId: 'p', description: ' abc ' }), /ít nhất 5/)
  assert.match(faultError({ projectId: 'p', description: 'x'.repeat(2001) }), /tối đa 2000/)
  assert.equal(faultError({ projectId: 'p', description: 'Biến tần báo lỗi' }), null)
})

test('incidentAt: ngày thật, không ở tương lai, giờ Việt Nam', () => {
  const now = Date.parse('2026-12-11T10:00:00+07:00')
  assert.equal(incidentAt('5/9/2026', '', now), '2026-09-05T00:00:00+07:00')
  assert.equal(incidentAt('11/12/2026', '9:30', now), '2026-12-11T09:30:00+07:00')
  assert.equal(incidentAt('11/12/2026', '11:00', now), null)
  assert.equal(incidentAt('31/02/2026', '', now), null)
  assert.equal(incidentAt('2026-09-05', '', now), null)
  assert.equal(incidentAt('5/9/2026', '25:00', now), null)
})

test('thông báo có requestId mở yêu cầu bảo hành trong app', () => {
  assert.equal(notificationTarget('EQUIPMENT_PICKUP_ACKNOWLEDGEMENT_REQUESTED', 'r 1'), '/customer/service/r%201')
  assert.equal(notificationTarget('PACKAGE_EXPIRING', null), '/customer/packages?tab=mine')
})
