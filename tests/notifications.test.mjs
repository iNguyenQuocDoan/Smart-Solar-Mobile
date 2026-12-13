import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notificationLabel, notificationTarget } from '../src/lib/notifications.ts'

test('thông báo: nhãn tiếng Việt theo loại, mở màn có trong app', () => {
  assert.equal(notificationLabel('SURVEY_APPOINTMENT_CONFIRMED'), 'Đã có kỹ thuật viên nhận lịch khảo sát')
  assert.equal(notificationLabel('SOMETHING_NEW'), 'Có cập nhật mới')
  assert.equal(notificationTarget('SURVEY_APPOINTMENT_RESCHEDULED'), '/customer/requests')
  assert.equal(notificationTarget('INSTALLATION_STARTED'), '/customer')
  assert.equal(notificationTarget('INSTALLATION_SCHEDULE_CHANGED'), null)
  assert.equal(notificationTarget('CONTRACT_BALANCE_DUE'), '/customer/contracts')
  assert.equal(notificationTarget('PACKAGE_EXPIRING'), '/customer/packages?tab=mine')
  assert.equal(notificationTarget('MAINTENANCE_DUE'), null)
  // Bảo trì định kỳ, đề xuất ngày thi công đã ngừng: thông báo cũ chỉ để đọc, không mời làm tiếp
  assert.doesNotMatch(notificationLabel('MAINTENANCE_DUE'), /đặt lịch/)
  assert.equal(notificationTarget('INSTALLATION_SLOTS_OFFERED'), null)
  // Business V4: mời ký sau khi kỹ thuật viên hoàn tất, sửa lại sau khi quản lý từ chối; thông báo không có mã hợp đồng nên mở danh sách
  assert.equal(notificationLabel('CONTRACT_READY_FOR_SIGNATURE'), 'Hợp đồng đã sẵn sàng, mời bạn đọc và ký')
  assert.match(notificationLabel('CONTRACT_RETURNED_FOR_CORRECTION'), /chưa được phê duyệt.*ký lại/)
  assert.equal(notificationTarget('CONTRACT_READY_FOR_SIGNATURE'), '/customer/contracts')
})
