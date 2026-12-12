import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createEventDeduper,
  parseRealtimeEnvelope,
  realtimeHubUrl,
  reconnectDelayMs,
  shouldRefetch,
  tokenExpiring,
} from '../src/lib/realtime.ts'

test('địa chỉ hub lấy từ gốc API, có thể đặt riêng', () => {
  assert.equal(realtimeHubUrl('https://160-187-1-242.sslip.io/api'), 'https://160-187-1-242.sslip.io/hubs/realtime')
  assert.equal(realtimeHubUrl('http://10.0.2.2:8080/api/'), 'http://10.0.2.2:8080/hubs/realtime')
  assert.equal(realtimeHubUrl('https://x.vn'), 'https://x.vn/hubs/realtime')
  assert.equal(realtimeHubUrl('https://x.vn/api', ' https://rt.x.vn/hubs/realtime '), 'https://rt.x.vn/hubs/realtime')
  assert.equal(realtimeHubUrl('https://x.vn/api', ''), 'https://x.vn/hubs/realtime')
})

test('phong bì: chỉ nhận đúng dạng, bỏ trùng theo eventId', () => {
  const raw = {
    version: 1,
    eventId: 'e1',
    eventType: 'NotificationCreated',
    source: 'IN_APP',
    notificationType: 'CONTRACT_SIGNED_IN_APP',
    resourceType: 'Notification',
    resourceId: 'e1',
    occurredAt: '2026-12-12T03:15:00Z',
  }
  assert.equal(parseRealtimeEnvelope(raw).notificationType, 'CONTRACT_SIGNED_IN_APP')
  assert.equal(parseRealtimeEnvelope({ ...raw, resourceId: null }).resourceId, null)
  assert.equal(parseRealtimeEnvelope({ ...raw, eventId: '' }), null)
  assert.equal(parseRealtimeEnvelope({ ...raw, version: '1' }), null)
  assert.equal(parseRealtimeEnvelope('chuỗi'), null)
  assert.equal(parseRealtimeEnvelope(null), null)
  const isNew = createEventDeduper(2)
  assert.equal(isNew('a'), true)
  assert.equal(isNew('a'), false)
  assert.equal(isNew('b'), true)
  assert.equal(isNew('c'), true)
  // Chỉ nhớ 2 mã gần nhất
  assert.equal(isNew('a'), true)
})

test('tải lại theo vai trò; đánh dấu đã đọc chỉ làm mới danh sách thông báo', () => {
  const created = { eventType: 'NotificationCreated' }
  assert.equal(shouldRefetch(['customer', 'u1', 'contract', 'c1', 'detail'], 'customer', created), true)
  assert.equal(shouldRefetch(['customer-notifications'], 'customer', created), true)
  assert.equal(shouldRefetch(['technician-contract', 'c1'], 'customer', created), false)
  assert.equal(shouldRefetch(['technician-installment', 'c1', 1], 'technician', created), true)
  assert.equal(shouldRefetch(['technician-package-payments', 'p1'], 'technician', null), true)
  assert.equal(shouldRefetch(['products', 'catalog'], 'technician', created), false)
  assert.equal(shouldRefetch(['customer', 'u1'], 'technician', created), false)
  const read = { eventType: 'NotificationRead' }
  assert.equal(shouldRefetch(['customer-notifications'], 'customer', read), true)
  assert.equal(shouldRefetch(['customer', 'u1', 'contract', 'c1'], 'customer', read), false)
  assert.equal(shouldRefetch([], 'customer', null), false)
})

test('kết nối lại thưa dần; token sắp hết hạn thì làm mới trước', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(reconnectDelayMs), [0, 2_000, 10_000, 30_000, 60_000, 60_000])
  const now = Date.parse('2026-12-12T03:00:00Z')
  const exp = now / 1000
  assert.equal(tokenExpiring(exp + 3600, now), false)
  assert.equal(tokenExpiring(exp + 30, now), true)
  assert.equal(tokenExpiring(exp - 10, now), true)
  assert.equal(tokenExpiring(undefined, now), true)
})
