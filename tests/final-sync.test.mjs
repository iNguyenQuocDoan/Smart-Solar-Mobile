import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiErrorFrom } from '../src/lib/api/errors.ts'
import { sessionEnded } from '../src/lib/auth/session.ts'
import { notificationLabel, notificationTarget } from '../src/lib/notifications.ts'

// Đồng bộ backend 97b8329: hạn tuyệt đối của phiên, thông báo khảo sát / hợp đồng bị trả về, giờ khảo sát hết đặt được

test('phiên đăng nhập: quá refreshTokenExpiresAt thì không làm mới nữa; không có hạn thì để backend quyết', () => {
  const end = '2026-12-13T10:00:00+07:00'
  assert.equal(sessionEnded(end, Date.parse('2026-12-13T09:59:59+07:00')), false)
  assert.equal(sessionEnded(end, Date.parse('2026-12-13T10:00:00+07:00')), true)
  assert.equal(sessionEnded(end, Date.parse('2026-12-14T00:00:00+07:00')), true)
  assert.equal(sessionEnded(null, Date.now()), false)
  assert.equal(sessionEnded('không phải ngày', Date.now()), false)
  const expired = apiErrorFrom(401, { isSuccess: false, error: { code: 'AUTH_REFRESH_TOKEN_INVALID', message: 'x' } })
  assert.equal(expired.code, 'AUTH_REFRESH_TOKEN_INVALID')
  assert.match(expired.message, /hết hạn/)
})

test('thông báo: khảo sát không đủ điều kiện mở danh sách yêu cầu; hợp đồng chưa được phê duyệt', () => {
  assert.match(notificationLabel('SURVEY_NOT_FEASIBLE'), /chưa đủ điều kiện lắp đặt/)
  assert.equal(notificationTarget('SURVEY_NOT_FEASIBLE'), '/customer/requests')
  assert.match(notificationLabel('CONTRACT_RETURNED_FOR_CORRECTION'), /chưa được phê duyệt/)
  assert.equal(notificationTarget('CONTRACT_RETURNED_FOR_CORRECTION'), '/customer/contracts')
})

test('đặt giờ khảo sát: INVALID_BOOKING_TIME có câu mời chọn giờ khác', () => {
  const error = apiErrorFrom(400, {
    isSuccess: false,
    error: { code: 'INVALID_BOOKING_TIME', message: 'must be more than 120 minutes' },
  })
  assert.equal(error.message, 'Khung giờ này không còn khả dụng, vui lòng chọn giờ khác')
})
