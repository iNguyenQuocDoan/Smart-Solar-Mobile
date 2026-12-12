import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import {
  canCancelSchedule,
  cancellationText,
  cancelReasonError,
  durationError,
  isSchedulableContract,
  liveSchedule,
  projectLocksSchedule,
  scheduleBody,
  scheduleErrorMessage,
  scheduleFormErrors,
  scheduleStepText,
  scheduleWhen,
  slotReasonText,
  slotToForm,
} from '../src/lib/schedule/rules.ts'

const schedule = (extra = {}) => ({
  scheduleId: 'sc1',
  contractId: 'c1',
  contractNumber: 'HD-001',
  contractStatus: 'AWAITING_SIGNATURE',
  propertyName: 'Nhà anh Minh',
  technicianUserId: 'u1',
  technicianName: 'Phúc',
  startsAt: '2026-12-10T08:00:00+07:00',
  endsAt: '2026-12-10T17:00:00+07:00',
  status: 'PLANNED',
  isConfirmed: false,
  customerAgreementNote: 'Khách đồng ý tại nhà',
  changeReason: null,
  projectId: null,
  projectStatus: null,
  confirmedAt: null,
  rescheduleReasonCode: null,
  customerChangeRequestedAt: null,
  customerChangeRequestNote: null,
  cancelledAt: null,
  cancellationReason: null,
  createdAt: '2026-12-02T08:00:00Z',
  revision: 4,
  awaitingPayment: false,
  awaitingContractSignature: true,
  ...extra,
})

const plan = {
  stage: 'DEPOSIT_VERIFIED',
  total: 1,
  depositPaid: true,
  paperSigned: false,
  readyForInstallation: false,
  signature: null,
}

test('lịch đang hiệu lực, hẹn được, khoá khi đã thi công, huỷ được', () => {
  const cancelled = schedule({ scheduleId: 'old', status: 'CANCELLED' })
  assert.equal(liveSchedule([schedule(), cancelled]).scheduleId, 'sc1')
  assert.equal(liveSchedule([cancelled]), null)
  assert.equal(liveSchedule(undefined), null)
  assert.equal(isSchedulableContract({ status: 'AWAITING_SIGNATURE', paymentPlan: plan }), true)
  assert.equal(isSchedulableContract({ status: 'DRAFT', paymentPlan: plan }), false)
  assert.equal(isSchedulableContract({ status: 'SIGNED', paymentPlan: null }), false)
  // Business V4: đã ký đủ hai bên nhưng chưa đặt cọc thì chưa hẹn được
  const awaitingDeposit = { ...plan, stage: 'SIGNED_AWAITING_DEPOSIT', depositPaid: false }
  assert.equal(isSchedulableContract({ status: 'SIGNED', paymentPlan: awaitingDeposit }), false)
  const ready = { ...plan, stage: 'READY_FOR_INSTALLATION', readyForInstallation: true }
  assert.equal(isSchedulableContract({ status: 'SIGNED', paymentPlan: ready }), true)
  assert.equal(projectLocksSchedule('IN_PROGRESS'), true)
  assert.equal(projectLocksSchedule('ASSIGNED'), false)
  assert.equal(projectLocksSchedule(null), false)
  assert.equal(canCancelSchedule(schedule()), true)
  assert.equal(canCancelSchedule(schedule({ status: 'CONFIRMED' })), false)
})

test('form hẹn ngày: giờ đúng dạng, ở tương lai, kết thúc sau bắt đầu, lý do khi đổi', () => {
  const now = Date.parse('2026-12-02T08:00:00Z')
  const form = {
    date: '2026-12-10',
    startTime: '8:00',
    endDate: '2026-12-10',
    endTime: '17:00',
    agreementNote: 'Khách đồng ý qua điện thoại',
    reason: '',
  }
  assert.deepEqual(scheduleFormErrors({ ...form, startTime: '08:00' }, false, now), {})
  assert.equal(scheduleFormErrors({ ...form, startTime: '8h' }, false, now).startTime, 'Ghi giờ bắt đầu dạng 08:00.')
  assert.equal(
    scheduleFormErrors({ ...form, startTime: '08:00', date: '2026-12-01' }, false, now).date,
    'Giờ bắt đầu phải ở tương lai.',
  )
  assert.equal(
    scheduleFormErrors({ ...form, startTime: '08:00', endTime: '07:00' }, false, now).endDate,
    'Giờ kết thúc phải sau giờ bắt đầu.',
  )
  assert.match(
    scheduleFormErrors({ ...form, startTime: '08:00', agreementNote: ' ' }, false, now).agreementNote,
    /đồng ý/,
  )
  assert.equal(scheduleFormErrors({ ...form, startTime: '08:00' }, true, now).reason, 'Ghi lý do đổi ngày.')
  assert.deepEqual(scheduleBody({ ...form, startTime: '8.00', reason: ' Khách bận ' }, { revision: 4 }), {
    startsAt: '2026-12-10T08:00:00+07:00',
    endsAt: '2026-12-10T17:00:00+07:00',
    customerAgreementNote: 'Khách đồng ý qua điện thoại',
    reason: 'Khách bận',
    expectedRevision: 4,
  })
  assert.equal(scheduleBody({ ...form, startTime: '08:00' }, null).expectedRevision, null)
  assert.equal(cancelReasonError(''), 'Ghi lý do huỷ lịch.')
  assert.equal(durationError(1), null)
  assert.match(durationError(61), /1 đến 60/)
})

test('khung trống: đổ vào form theo giờ Việt Nam, lý do không nhận được', () => {
  assert.deepEqual(slotToForm({ startsAt: '2026-12-10T01:00:00Z', endsAt: '2026-12-11T10:00:00Z' }), {
    date: '2026-12-10',
    startTime: '08:00',
    endDate: '2026-12-11',
    endTime: '17:00',
  })
  assert.equal(slotReasonText('TECHNICIAN_ON_LEAVE'), 'Đang nghỉ')
  assert.equal(
    slotReasonText('Technician already has another installation planned'),
    'Bạn đã có lịch thi công khác trong khoảng này',
  )
  assert.equal(slotReasonText('Must be within 60 days'), 'Chỉ hẹn được trong 60 ngày tới')
  assert.equal(slotReasonText(null), null)
})

test('câu hiển thị: thời gian, lý do huỷ, lỗi, bước hẹn ngày', () => {
  assert.equal(scheduleWhen(schedule()), 'Thứ Năm, 10/12/2026, 08:00–17:00')
  assert.equal(scheduleWhen(schedule({ endsAt: '2026-12-11T17:00:00+07:00' })), '10/12 08:00 – 11/12 17:00')
  assert.equal(cancellationText('REPLACED: Khách bận'), 'Đổi sang lịch mới: Khách bận')
  const ineligible = new ApiError('x', 409, 'INSTALLATION_SCHEDULE_TECHNICIAN_INELIGIBLE', null, null, {
    reason: 'OUTSIDE_WORKING_HOURS',
  })
  assert.equal(
    scheduleErrorMessage(ineligible),
    'Bạn không nhận được khoảng thời gian này: ngoài giờ làm. Chọn giờ khác.',
  )
  assert.deepEqual(scheduleStepText(null), { detail: 'Thống nhất ngày với khách rồi ghi lại.', done: false })
  assert.match(scheduleStepText(schedule()).detail, /Ký xong hợp đồng thì lịch được xác nhận/)
  assert.equal(scheduleStepText(schedule({ status: 'CONFIRMED', awaitingContractSignature: false })).done, true)
  assert.match(
    scheduleStepText(schedule({ status: 'RESCHEDULE_REQUIRED', rescheduleReasonCode: 'TECHNICIAN_UNAVAILABLE' }))
      .detail,
    /Phải hẹn lại/,
  )
})
