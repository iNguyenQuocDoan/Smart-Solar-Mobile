import assert from 'node:assert/strict'
import { test } from 'node:test'
import { latestSigningCode, notificationLabel, notificationTarget, signingCodeOf } from '../src/lib/notifications.ts'

test('thông báo: nhãn tiếng Việt theo loại, mở màn có trong app', () => {
  assert.equal(notificationLabel('SURVEY_APPOINTMENT_CONFIRMED'), 'Đã có kỹ thuật viên nhận lịch khảo sát')
  assert.equal(notificationLabel('SOMETHING_NEW'), 'Có cập nhật mới')
  assert.equal(notificationTarget('SURVEY_APPOINTMENT_RESCHEDULED'), '/customer/requests')
  assert.equal(notificationTarget('INSTALLATION_STARTED'), '/customer')
  assert.equal(notificationTarget('INSTALLATION_SCHEDULE_CHANGED'), null)
  assert.equal(notificationTarget('CONTRACT_BALANCE_DUE'), '/customer/contracts')
  assert.equal(notificationTarget('PACKAGE_EXPIRING'), '/customer/packages?tab=mine')
  assert.equal(notificationTarget('MAINTENANCE_DUE'), null)
})

test('thông báo hợp đồng mở đúng hợp đồng; mã ký tại công trình đọc từ câu, hết hạn thì ẩn', () => {
  assert.equal(notificationTarget('CONTRACT_SIGNATURE_REQUESTED', null, 'c 1'), '/customer/contracts/c%201')
  assert.equal(notificationTarget('CONTRACT_SIGNATURE_REQUESTED'), '/customer/contracts')
  assert.equal(notificationLabel('CONTRACT_SIGNATURE_REQUESTED'), 'Hợp đồng đã sẵn sàng, mời bạn đọc và ký')
  assert.equal(notificationLabel('CONTRACT_ONSITE_SIGNING_CODE'), 'Mã xác nhận ký hợp đồng tại công trình')
  // Số hợp đồng cũng có 6 số liền: chỉ lấy mã sau dấu hai chấm
  const message =
    'Mã xác nhận ký hợp đồng HD-2026-123456 tại công trình: 048213. Mã dùng một lần, hết hạn sau 10 phút. Chỉ đọc mã cho kỹ thuật viên…'
  const n = { type: 'CONTRACT_ONSITE_SIGNING_CODE', message, createdAt: '2026-12-11T10:00:00Z', contractId: 'c1' }
  const sent = Date.parse(n.createdAt)
  assert.deepEqual(signingCodeOf(n, sent + 60_000), { code: '048213', expiresAt: sent + 600_000 })
  assert.equal(signingCodeOf(n, sent + 600_000), null)
  assert.equal(signingCodeOf({ ...n, type: 'CONTRACT_SIGNED_ONSITE' }, sent), null)
  const older = { ...n, createdAt: '2026-12-11T09:58:00Z', message: message.replace('048213', '111111') }
  assert.equal(latestSigningCode([older, n], 'c1', sent + 1000).code, '048213')
  assert.equal(latestSigningCode([older, n], 'c2', sent + 1000), null)
  assert.equal(latestSigningCode(undefined, 'c1', sent), null)
})
