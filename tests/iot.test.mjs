import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chartOutages,
  chartPoints,
  chartRuns,
  connectionMeta,
  estimatedPowerW,
  formatDuration,
  formatEnergy,
  formatWatts,
  formatAmps,
  formatAxisTime,
  formatReadingTime,
  historySearch,
  iotErrorMessage,
  isMonitoringUnavailable,
  isNoBinding,
  isStale,
  latestPollMs,
  mergeHistory,
  nearestPoint,
  nextHistoryCursor,
  nextLatestPollMs,
  niceTicks,
  outageAt,
  NOT_MEASURED_TEXT,
  pollAfterErrorMs,
  quantityText,
  shiftDay,
  simulatedEnergy,
  timelineLayout,
  valueRange,
  vnDayEnd,
  vnDayStart,
  vnToday,
} from '../src/lib/iot.ts'

const reading = (id, receivedAt, currentAmps) => ({ readingId: id, deviceId: 'ESP32-001', receivedAt, currentAmps })

// ---------- Nhịp hỏi lại ----------

test('ONLINE hỏi lại theo chu kỳ gửi của thiết bị, mặc định 10 giây', () => {
  assert.equal(latestPollMs('ONLINE', 10), 10_000)
  assert.equal(latestPollMs('ONLINE', undefined), 10_000)
  assert.equal(latestPollMs('ONLINE', 15), 15_000)
})

test('không bao giờ hỏi nhanh hơn 10 giây', () => {
  assert.equal(latestPollMs('ONLINE', 2), 10_000)
  assert.equal(latestPollMs('ONLINE', 0), 10_000)
  assert.equal(latestPollMs('ONLINE', -5), 10_000)
  assert.equal(latestPollMs('ONLINE', Number.NaN), 10_000)
})

test('OFFLINE và NO_DATA giãn ra khoảng 30 giây', () => {
  assert.equal(latestPollMs('OFFLINE', 10), 30_000)
  assert.equal(latestPollMs('NO_DATA', 10), 30_000)
  assert.equal(latestPollMs('OFFLINE', 20), 60_000)
})

test('thiết bị bị khoá, chưa gắn hay chưa biết trạng thái thì không hỏi', () => {
  assert.equal(latestPollMs('DISABLED', 10), false)
  assert.equal(latestPollMs('UNASSIGNED', 10), false)
  assert.equal(latestPollMs(null, 10), false)
})

test('429 chờ theo Retry-After, không nhanh hơn 10 giây; thiếu header thì chờ 60 giây', () => {
  assert.equal(pollAfterErrorMs({ status: 429, retryAfter: 42 }), 42_000)
  assert.equal(pollAfterErrorMs({ status: 429, retryAfter: 1 }), 10_000)
  assert.equal(pollAfterErrorMs({ status: 429, retryAfter: null }), 60_000)
})

test('lỗi 4xx khác thì dừng hỏi', () => {
  for (const status of [400, 401, 403, 404]) assert.equal(pollAfterErrorMs({ status }), false, String(status))
})

test('mất mạng hay 5xx thì hỏi thưa lại, theo Retry-After nếu có', () => {
  assert.equal(pollAfterErrorMs({ status: 0 }), 30_000)
  assert.equal(pollAfterErrorMs({ status: 503, retryAfter: 45 }), 45_000)
  assert.equal(pollAfterErrorMs({ status: 500 }), 30_000)
})

test('công trình không còn thiết bị (data null) thì dừng; chưa có dữ liệu thì chưa hẹn', () => {
  assert.equal(nextLatestPollMs({ status: 'success', data: null }, 10), false)
  assert.equal(nextLatestPollMs({ status: 'pending', data: undefined }, 10), false)
  assert.equal(nextLatestPollMs({ status: 'success', data: { connectionStatus: 'ONLINE' } }, 10), 10_000)
  assert.equal(nextLatestPollMs({ status: 'success', data: { connectionStatus: 'DISABLED' } }, 10), false)
  assert.equal(
    nextLatestPollMs({ status: 'error', data: { connectionStatus: 'ONLINE' }, error: { status: 404 } }, 10),
    false,
  )
})

test('số đo cũ hơn ngưỡng mất kết nối không còn là số hiện tại', () => {
  const now = Date.parse('2026-11-20T07:00:40Z')
  assert.equal(isStale('2026-11-20T07:00:30Z', 30, now), false)
  assert.equal(isStale('2026-11-20T07:00:05Z', 30, now), true)
  assert.equal(isStale('không phải ngày', 30, now), true)
})

// ---------- Hiện số ----------

test('dòng điện giữ đúng dấu và mọi chữ số thập phân', () => {
  assert.equal(formatAmps(0.2145), '0,2145 A')
  assert.equal(formatAmps(-0.2145), '-0,2145 A')
  assert.equal(formatAmps(-12.5), '-12,5 A')
  assert.equal(formatAmps(-0.123456789), '-0,123456789 A')
  assert.equal(formatAmps(30), '30 A')
  assert.equal(formatAmps(0), '0 A')
  assert.equal(formatAmps(-0.0000001), '-0,0000001 A')
})

test('đại lượng NOT_AVAILABLE hiện "Chưa đo được", không bao giờ là 0', () => {
  assert.equal(quantityText({ status: 'NOT_AVAILABLE', value: null, unit: 'W' }), NOT_MEASURED_TEXT)
  assert.equal(quantityText({ status: 'NOT_AVAILABLE', value: null, unit: 'kWh' }), NOT_MEASURED_TEXT)
  assert.equal(quantityText({ status: 'MEASURED', value: null, unit: 'W' }), NOT_MEASURED_TEXT)
  assert.equal(quantityText(null), NOT_MEASURED_TEXT)
  assert.equal(quantityText(undefined), NOT_MEASURED_TEXT)
  assert.equal(quantityText({ status: 'MEASURED', value: -0.5, unit: 'A' }), '-0,5 A')
})

test('nhãn trạng thái kết nối giống web', () => {
  assert.equal(connectionMeta('ONLINE').label, 'Đang kết nối')
  assert.equal(connectionMeta('OFFLINE').label, 'Mất kết nối')
  assert.equal(connectionMeta('NO_DATA').label, 'Chưa có số đo')
  assert.equal(connectionMeta('DISABLED').label, 'Thiết bị bị khoá')
  assert.notEqual(connectionMeta('SOMETHING_NEW').label, 'SOMETHING_NEW')
})

test('giờ đo theo giờ Việt Nam, có giây', () => {
  assert.equal(formatReadingTime('2026-11-15T07:00:10.1234567+00:00'), '14:00:10 15/11/2026')
  assert.equal(formatReadingTime('2026-11-15T17:30:05Z'), '00:30:05 16/11/2026')
  assert.equal(formatReadingTime(null), '—')
})

// ---------- Lịch sử ----------

test('gộp trang lịch sử theo readingId, giữ thứ tự mới nhất trước', () => {
  const page1 = { items: [reading('c', '2026-11-20T07:00:30Z', 1), reading('b', '2026-11-20T07:00:20Z', 2)] }
  const page2 = { items: [reading('b', '2026-11-20T07:00:20Z', 2), reading('a', '2026-11-20T07:00:10Z', 3)] }
  assert.deepEqual(
    mergeHistory([page1, page2]).map((r) => r.readingId),
    ['c', 'b', 'a'],
  )
  assert.deepEqual(mergeHistory([]), [])
})

test('điểm biểu đồ xếp tăng dần theo thời gian thật, chỉ gồm điểm backend trả', () => {
  const points = chartPoints([
    reading('c', '2026-11-20T07:00:30Z', -1.5),
    reading('a', '2026-11-20T07:00:10Z', 0.25),
    reading('b', '2026-11-20T07:00:20Z', 0),
  ])
  assert.deepEqual(
    points.map((p) => p.readingId),
    ['a', 'b', 'c'],
  )
  assert.deepEqual(
    points.map((p) => p.currentAmps),
    [0.25, 0, -1.5],
  )
  assert.equal(points[0].at, Date.parse('2026-11-20T07:00:10Z'))
})

test('khoảng thiếu số đo không được nối, cũng không thêm điểm', () => {
  const points = chartPoints([
    reading('a', '2026-11-20T07:00:00Z', 1),
    reading('b', '2026-11-20T07:00:10Z', 1),
    reading('c', '2026-11-20T07:05:00Z', 1),
    reading('d', '2026-11-20T07:05:10Z', 1),
  ])
  const runs = chartRuns(points, 30_000)
  assert.deepEqual(
    runs.map((run) => run.map((p) => p.readingId)),
    [
      ['a', 'b'],
      ['c', 'd'],
    ],
  )
  assert.equal(runs.flat().length, points.length)
})

test('mất kết nối: mỗi khoảng quá ngưỡng là một lần, đang mất thì kéo tới lúc kiểm tra', () => {
  const points = chartPoints([
    reading('a', '2026-11-20T07:00:00Z', 1),
    reading('b', '2026-11-20T07:00:10Z', 1),
    reading('c', '2026-11-20T07:05:00Z', 1),
    reading('d', '2026-11-20T07:05:30Z', 1),
  ])
  const at = (iso) => Date.parse(iso)
  // Đúng 30 giây chưa tính là mất kết nối, như ngưỡng OFFLINE của backend
  assert.deepEqual(chartOutages(points, 30_000), [
    { from: at('2026-11-20T07:00:10Z'), to: at('2026-11-20T07:05:00Z'), ongoing: false },
  ])
  const now = at('2026-11-20T08:00:00Z')
  assert.deepEqual(chartOutages(points, 30_000, now).at(-1), { from: at('2026-11-20T07:05:30Z'), to: now, ongoing: true })
  assert.equal(chartOutages(points, 30_000, at('2026-11-20T07:05:00Z')).length, 1)
  assert.deepEqual(chartOutages([], 30_000, now), [])

  const outages = [
    { from: 0, to: 10, ongoing: false },
    { from: 100, to: 101, ongoing: false },
  ]
  const span = (o) => ({ x0: o.from, x1: o.to })
  assert.equal(outageAt(outages, span, 5), outages[0])
  assert.equal(outageAt(outages, span, 50), null)
  // Khoảng hẹp 1 px được nới ra 8 px để chạm trúng
  assert.equal(outageAt(outages, span, 104), outages[1])
  assert.equal(outageAt(outages, span, 106), null)
})

test('trục dọc luôn gồm 0 để thấy số âm', () => {
  assert.deepEqual(valueRange(chartPoints([reading('a', '2026-11-20T07:00:00Z', -2)])), { min: -2, max: 0 })
  assert.deepEqual(valueRange(chartPoints([reading('a', '2026-11-20T07:00:00Z', 3)])), { min: 0, max: 3 })
})

test('nextBefore gửi lại nguyên văn làm before và được mã hoá', () => {
  const nextBefore = '2026-11-15T06:43:20.1234567+00:00'
  const cursor = nextHistoryCursor({ hasMore: true, nextBefore })
  assert.equal(cursor, nextBefore)
  const search = historySearch({ before: cursor, limit: 100 })
  assert.equal(search, '?before=2026-11-15T06%3A43%3A20.1234567%2B00%3A00&limit=100')
  assert.equal(new URLSearchParams(search).get('before'), nextBefore)
  assert.equal(nextHistoryCursor({ hasMore: false, nextBefore: null }), undefined)
})

test('lọc theo ngày gửi from / to theo giờ Việt Nam', () => {
  const search = new URLSearchParams(historySearch({ from: vnDayStart('2026-11-19'), to: vnDayEnd('2026-11-19') }))
  // Đầu / cuối ngày 19/11 giờ Việt Nam, gửi dạng UTC
  assert.equal(search.get('from'), '2026-11-18T17:00:00.000Z')
  assert.equal(search.get('to'), '2026-11-19T16:59:59.999Z')
  assert.equal(search.get('limit'), '100')
  assert.equal(vnToday(Date.parse('2026-11-19T17:30:00Z')), '2026-11-20')
  assert.equal(shiftDay('2026-11-30', 1), '2026-12-01')
})

// ---------- Lỗi ----------

test('IOT_BINDING_NOT_FOUND là trạng thái chưa gắn, không phải lỗi', () => {
  assert.equal(isNoBinding({ status: 404, code: 'IOT_BINDING_NOT_FOUND' }), true)
  assert.equal(isNoBinding({ status: 404, code: 'INSTALLATION_PROJECT_NOT_FOUND' }), false)
})

test('mỗi mã lỗi có câu tiếng Việt riêng', () => {
  assert.equal(iotErrorMessage({ status: 404, code: 'INSTALLATION_PROJECT_NOT_FOUND' }), 'Không tìm thấy công trình.')
  assert.match(iotErrorMessage({ status: 403, code: 'AUTH_FORBIDDEN' }), /không phải tài khoản khách hàng/)
  assert.match(iotErrorMessage({ status: 400, code: 'IOT_VALIDATION_FAILED' }), /Khoảng ngày hoặc số dòng/)
  assert.match(iotErrorMessage({ status: 429, code: 'AUTH_TOO_MANY_REQUESTS', retryAfter: 17 }), /17 giây/)
  assert.match(iotErrorMessage({ status: 0, code: null }), /Mất kết nối mạng/)
  for (const code of ['FEATURE_PENDING_MIGRATION', 'SCHEMA_NOT_READY', 'IOT_STORAGE_UNAVAILABLE']) {
    assert.equal(isMonitoringUnavailable({ status: 503, code }), true, code)
    assert.match(iotErrorMessage({ status: 503, code }), /Chưa xem được số đo/, code)
  }
})

test('trục dọc chia vạch tròn, phủ trọn dữ liệu và có vạch 0', () => {
  assert.deepEqual(niceTicks(-0.292, 0.5577), {
    min: -0.5,
    max: 0.75,
    step: 0.25,
    ticks: [-0.5, -0.25, 0, 0.25, 0.5, 0.75],
  })
  assert.deepEqual(niceTicks(0, 12).ticks, [0, 5, 10, 15])
  assert.deepEqual(niceTicks(-1, 1).ticks, [-1, -0.5, 0, 0.5, 1])
})

test('khoảng nghỉ nhiều giờ được thu lại, mỗi đợt đo đủ rộng để thấy', () => {
  const points = chartPoints([
    reading('a', '2026-11-24T00:36:00Z', 0.1),
    reading('b', '2026-11-24T00:40:00Z', 0.2),
    reading('c', '2026-11-24T18:40:00Z', 0.3),
    reading('d', '2026-11-24T18:41:00Z', 0.4),
  ])
  const { sessions, x } = timelineLayout(points, 300, { breakAfterMs: 600_000, breakPx: 16, minSessionPx: 32 })
  assert.equal(sessions.length, 2)
  // 4 phút và 1 phút: chia theo tỉ lệ thời gian thật, đợt ngắn vẫn được tối thiểu 32 px
  assert.ok(sessions[1].x1 - sessions[1].x0 >= 32 - 1e-9)
  assert.ok(Math.abs(sessions[1].x1 - 300) < 1e-9)
  assert.equal(sessions[1].x0 - sessions[0].x1, 16)
  assert.equal(x(points[0].at), 0)
  assert.ok(x(points[2].at) > x(points[1].at))
  assert.equal(nearestPoint(points, x, 299), points[3])
  assert.equal(nearestPoint(points, x, 1), points[0])
})

test('một đợt đo liền thì vẽ theo giờ thật trên cả bề ngang', () => {
  const points = chartPoints([reading('a', '2026-11-24T07:00:00Z', 1), reading('b', '2026-11-24T07:00:20Z', 1)])
  const { sessions, x } = timelineLayout(points, 200, { breakAfterMs: 600_000 })
  assert.deepEqual(
    sessions.map((s) => [s.x0, s.x1]),
    [[0, 200]],
  )
  assert.equal(x(points[1].at), 200)
})

test('nhãn giờ: có giây khi vẽ vài phút, bỏ giây khi hơn một giờ', () => {
  const at = Date.parse('2026-11-24T11:41:48Z')
  assert.equal(formatAxisTime(at, 120_000), '18:41:48')
  assert.equal(formatAxisTime(at, 7_200_000), '18:41')
  assert.equal(formatAxisTime(at, 2 * 86_400_000), '24/11 18:41')
})

test('công suất ước tính = 5 V × dòng điện, dòng âm không tính là công suất phát', () => {
  assert.equal(estimatedPowerW(0.2534), 5 * 0.2534)
  assert.equal(formatWatts(estimatedPowerW(0.2534)), '1,27 W')
  assert.equal(estimatedPowerW(-0.292), 0)
  assert.equal(estimatedPowerW(Number.NaN), 0)
})

test('điện năng mô phỏng chỉ cộng các khoảng giữa hai số đo liền nhau, bỏ khoảng mất kết nối', () => {
  const readings = [
    reading('c', '2026-11-24T07:00:20Z', -0.5),
    reading('a', '2026-11-24T07:00:00Z', 0.2),
    reading('b', '2026-11-24T07:00:10Z', 0.4),
    // Nghỉ 2 giờ: không cộng, không nội suy
    reading('d', '2026-11-24T09:00:20Z', 1),
    reading('e', '2026-11-24T09:00:30Z', 1),
  ]
  const energy = simulatedEnergy(readings, { maxGapMs: 30_000 })
  // 1 W × 10 s + 2 W × 10 s + 5 W × 10 s = 80 Ws; khoảng sau số đo âm là khoảng nghỉ 2 giờ nên bỏ
  assert.ok(Math.abs(energy.wh - 80 / 3600) < 1e-12)
  assert.ok(Math.abs(energy.kwh - 80 / 3600 / 1000) < 1e-15)
  assert.equal(energy.intervals, 3)
  assert.equal(energy.coveredMs, 30_000)
  // Dòng âm vẫn tính thời gian có số đo nhưng góp 0 W
  const negative = simulatedEnergy(
    [reading('x', '2026-11-24T07:00:00Z', -0.5), reading('y', '2026-11-24T07:00:10Z', 1)],
    { maxGapMs: 30_000 },
  )
  assert.deepEqual(negative, { wh: 0, kwh: 0, intervals: 1, coveredMs: 10_000 })
})

test('chưa có hai số đo liền nhau thì không có điện năng tích lũy', () => {
  assert.equal(simulatedEnergy([], { maxGapMs: 30_000 }), null)
  assert.equal(simulatedEnergy([reading('a', '2026-11-24T07:00:00Z', 1)], { maxGapMs: 30_000 }), null)
  assert.equal(
    simulatedEnergy([reading('a', '2026-11-24T07:00:00Z', 1), reading('b', '2026-11-24T08:00:00Z', 1)], {
      maxGapMs: 30_000,
    }),
    null,
  )
})

test('điện năng nhỏ vẫn hiện số có nghĩa, không làm tròn thành 0', () => {
  assert.equal(formatEnergy(0.000153, 'kWh'), '0,000153 kWh')
  assert.equal(formatEnergy(0.153, 'Wh'), '0,153 Wh')
  assert.equal(formatEnergy(12.345, 'kWh'), '12,35 kWh')
  assert.equal(formatEnergy(0, 'kWh'), '0 kWh')
  assert.equal(formatDuration(18 * 60_000), '18 phút')
  assert.equal(formatDuration(125 * 60_000), '2 giờ 5 phút')
  assert.equal(formatDuration(20_000), 'dưới 1 phút')
})
