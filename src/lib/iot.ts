import type { IotMeasuredQuantity, IotReading, IotReadingHistory } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Luật giám sát IoT phía khách, bám IotTelemetryHandlers của backend 7d27054 và iotRules.ts của web. Chỉ để hiện và để hẹn giờ
// hỏi lại; số đo luôn là số backend trả. Chỉ import kiểu để chạy được bằng `node --test`

export const IOT_DEFAULTS = {
  /** IotMonitoring:ExpectedReportIntervalSeconds */
  reportIntervalSeconds: 10,
  /** IotMonitoring:OfflineAfterSeconds */
  offlineAfterSeconds: 30,
  /** Số dòng lịch sử mỗi lần tải; backend nhận 1–500 */
  historyPageSize: 100,
  historyLimitMax: 500,
} as const

/** Không bao giờ hỏi lại nhanh hơn 10 giây: cả màn phải dưới hạn mức 60 lần đọc IoT / phút / người */
export const MIN_POLL_SECONDS = 10
/** Mất kết nối / chưa có số đo: hỏi thưa hơn, chờ thiết bị gửi lại */
export const SLOW_POLL_SECONDS = 30
/** 429 không kèm Retry-After: chờ một phút như firmware */
export const DEFAULT_RATE_LIMIT_WAIT_SECONDS = 60

export const NOT_BOUND_TEXT = 'Công trình chưa gắn thiết bị đo'
export const NOT_MEASURED_TEXT = 'Chưa đo được'
export const MONITORING_UNAVAILABLE_TEXT = 'Chưa xem được số đo, thử lại sau.'

type ConnectionMeta = { label: string; tone: Tone }

/** Nhãn trạng thái kết nối, giống web (Solar-client src/common/iot.ts) */
const CONNECTION: Record<string, ConnectionMeta> = {
  ONLINE: { label: 'Đang kết nối', tone: 'success' },
  OFFLINE: { label: 'Mất kết nối', tone: 'warning' },
  NO_DATA: { label: 'Chưa có số đo', tone: 'info' },
  UNASSIGNED: { label: 'Chưa gắn công trình', tone: 'neutral' },
  DISABLED: { label: 'Thiết bị bị khoá', tone: 'danger' },
}

export function connectionMeta(status: string | null | undefined): ConnectionMeta {
  return (status ? CONNECTION[status] : undefined) ?? { label: 'Không rõ trạng thái', tone: 'neutral' }
}

// ---------- Hỏi lại số đo mới nhất ----------

/**
 * Nhịp hỏi lại theo chu kỳ gửi của thiết bị (mặc định 10 giây, không nhanh hơn 10 giây). OFFLINE / NO_DATA thì giãn ra khoảng 30
 * giây. Thiết bị bị khoá hay chưa gắn thì không hỏi nữa
 */
export function latestPollMs(
  connectionStatus: string | null | undefined,
  expectedReportIntervalSeconds: number | null | undefined,
): number | false {
  if (!connectionStatus || connectionStatus === 'DISABLED' || connectionStatus === 'UNASSIGNED') return false
  const interval = Math.max(
    MIN_POLL_SECONDS,
    finiteOr(expectedReportIntervalSeconds, IOT_DEFAULTS.reportIntervalSeconds),
  )
  if (connectionStatus === 'ONLINE') return interval * 1000
  return Math.max(SLOW_POLL_SECONDS, interval * 3) * 1000
}

type ErrorLike = { status?: number | null; code?: string | null; message?: string; retryAfter?: number | null }

const asError = (error: unknown): ErrorLike | null =>
  error && typeof error === 'object' && 'status' in error ? (error as ErrorLike) : null

/**
 * Sau một lần hỏi lỗi: 429 chờ đúng Retry-After (không gọi dồn); lỗi 4xx khác thì dừng hẳn; mất mạng hay 5xx thì thử lại thưa,
 * theo Retry-After nếu server có gửi
 */
export function pollAfterErrorMs(error: unknown): number | false {
  const e = asError(error)
  const status = e?.status ?? 0
  const wait = e?.retryAfter
  if (status === 429) return Math.max(MIN_POLL_SECONDS, wait ?? DEFAULT_RATE_LIMIT_WAIT_SECONDS) * 1000
  if (status >= 400 && status < 500) return false
  return Math.max(SLOW_POLL_SECONDS, wait ?? 0) * 1000
}

/**
 * Hẹn lần hỏi tiếp theo từ trạng thái query: lỗi thì theo `pollAfterErrorMs`; `data === null` là công trình không còn thiết bị
 * (404 IOT_BINDING_NOT_FOUND) nên dừng; còn lại theo trạng thái kết nối
 */
export function nextLatestPollMs(
  state: { status: string; data?: { connectionStatus: string } | null; error?: unknown },
  expectedReportIntervalSeconds: number | null | undefined,
): number | false {
  if (state.status === 'error') return pollAfterErrorMs(state.error)
  if (state.data === null) return false
  if (state.data === undefined) return false
  return latestPollMs(state.data.connectionStatus, expectedReportIntervalSeconds)
}

/** Lỗi không nên tự thử lại ngay: lỗi dữ liệu, quyền, không tìm thấy, quá hạn mức */
export const isFinalReadError = (error: unknown) => {
  const status = asError(error)?.status ?? 0
  return status >= 400 && status < 500
}

/** `…/device`, `…/readings/latest` trả 404 IOT_BINDING_NOT_FOUND khi công trình không có thiết bị: không phải lỗi */
export const isNoBinding = (error: unknown) => {
  const e = asError(error)
  return e?.status === 404 && e.code === 'IOT_BINDING_NOT_FOUND'
}

/** Số đo cũ hơn ngưỡng mất kết nối thì không gọi là "hiện tại" dù trạng thái chưa kịp đổi */
export function isStale(receivedAt: string, offlineAfterSeconds: number | null | undefined, now = Date.now()) {
  const at = Date.parse(receivedAt)
  const limit = finiteOr(offlineAfterSeconds, IOT_DEFAULTS.offlineAfterSeconds)
  return Number.isNaN(at) || now - at > limit * 1000
}

// ---------- Hiện số ----------

/**
 * "-0,2145 A": giữ đúng dấu như cảm biến đo (âm là kẹp ngược chiều), không làm tròn: in đúng các chữ số của số backend trả, chỉ
 * đổi dấu chấm thập phân thành dấu phẩy
 */
export function formatAmps(value: number) {
  return `${formatSigned(value)} A`
}

function formatSigned(value: number) {
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  let digits = String(abs)
  if (digits.includes('e')) digits = abs.toFixed(20).replace(/0+$/, '').replace(/\.$/, '')
  return `${value < 0 ? '-' : ''}${digits.replace('.', ',')}`
}

/** Một đại lượng của khối `measured`: chưa đo được thì ghi rõ, không bao giờ hiện 0 thay cho null, không tự tính W hay kWh */
export function quantityText(q: IotMeasuredQuantity | null | undefined): string {
  if (!q || q.status !== 'MEASURED' || q.value === null || q.value === undefined) return NOT_MEASURED_TEXT
  return `${formatSigned(q.value)} ${q.unit}`
}

const VN_OFFSET_MS = 7 * 3600_000
const pad = (n: number) => String(n).padStart(2, '0')

/** Việt Nam không đổi giờ theo mùa nên giờ VN = UTC+7 */
function vnParts(ms: number) {
  const d = new Date(ms + VN_OFFSET_MS)
  return {
    year: d.getUTCFullYear(),
    month: pad(d.getUTCMonth() + 1),
    day: pad(d.getUTCDate()),
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  }
}

/** "14:05:10 19/11/2026" theo giờ Việt Nam, có giây vì thiết bị gửi 10 giây / lần */
export function formatReadingTime(iso: string | null | undefined) {
  const ms = iso ? Date.parse(iso) : Number.NaN
  if (Number.isNaN(ms)) return '—'
  const p = vnParts(ms)
  return `${p.time} ${p.day}/${p.month}/${p.year}`
}

/** Nhãn trục thời gian: "14:05:10" khi vẽ vài phút, "14:05" khi vẽ hơn một giờ, "19/11 14:05" khi hơn một ngày */
export function formatAxisTime(ms: number, spanMs: number) {
  const p = vnParts(ms)
  if (spanMs > 86_400_000) return `${p.day}/${p.month} ${p.time.slice(0, 5)}`
  return spanMs > 3_600_000 ? p.time.slice(0, 5) : p.time
}

/** "12 giây trước": chỉ để đọc nhanh, trạng thái kết nối vẫn theo backend */
export function formatAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return `${seconds} giây trước`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} giờ trước`
  return `${Math.floor(seconds / 86_400)} ngày trước`
}

// ---------- Lịch sử ----------

/** Gộp các trang lịch sử (mới nhất trước) theo `readingId`: tải lại hay trang chồng nhau cũng không lặp số đo */
export function mergeHistory(pages: readonly Pick<IotReadingHistory, 'items'>[]): IotReading[] {
  const seen = new Set<string>()
  const out: IotReading[] = []
  for (const page of pages)
    for (const r of page.items) {
      if (seen.has(r.readingId)) continue
      seen.add(r.readingId)
      out.push(r)
    }
  return out
}

export type ChartPoint = { readingId: string; at: number; currentAmps: number }

/** Điểm của biểu đồ: đúng các số đo backend trả, xếp theo thời gian tăng dần; không thêm điểm nào */
export function chartPoints(readings: readonly IotReading[]): ChartPoint[] {
  return readings
    .map((r) => ({ readingId: r.readingId, at: Date.parse(r.receivedAt), currentAmps: r.currentAmps }))
    .filter((p) => !Number.isNaN(p.at) && Number.isFinite(p.currentAmps))
    .sort((a, b) => a.at - b.at)
}

/**
 * Chia các điểm (đã xếp tăng dần) thành những đoạn liền: hai số đo cách nhau quá `maxGapMs` thì không nối, để khoảng thiếu số đo
 * hiện ra là khoảng trống chứ không phải một đường nội suy
 */
export function chartRuns(points: readonly ChartPoint[], maxGapMs: number): ChartPoint[][] {
  const runs: ChartPoint[][] = []
  let run: ChartPoint[] = []
  for (const p of points) {
    const prev = run[run.length - 1]
    if (prev && p.at - prev.at > maxGapMs) {
      runs.push(run)
      run = []
    }
    run.push(p)
  }
  if (run.length) runs.push(run)
  return runs
}

/** Một khoảng mất kết nối trên biểu đồ. `ongoing`: thiết bị vẫn đang mất kết nối tới lúc kiểm tra gần nhất */
export type ChartOutage = { from: number; to: number; ongoing: boolean }

/**
 * Các khoảng mất kết nối: hai số đo liền nhau cách quá `maxGapMs` (đúng ngưỡng backend báo OFFLINE). `offlineUntil`: thiết bị
 * đang mất kết nối từ số đo cuối tới mốc này (lúc hỏi trạng thái gần nhất); bỏ qua nếu không sau số đo cuối
 */
export function chartOutages(
  points: readonly ChartPoint[],
  maxGapMs: number,
  offlineUntil?: number | null,
): ChartOutage[] {
  const outages: ChartOutage[] = []
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!
    const next = points[i]!
    if (next.at - prev.at > maxGapMs) outages.push({ from: prev.at, to: next.at, ongoing: false })
  }
  const last = points[points.length - 1]
  if (last && offlineUntil != null && offlineUntil > last.at)
    outages.push({ from: last.at, to: offlineUntil, ongoing: true })
  return outages
}

/** Khoảng mất kết nối nằm dưới vị trí `px`; khoảng hẹp hơn `minPx` được nới ra hai bên cho dễ chạm trúng */
export function outageAt(
  outages: readonly ChartOutage[],
  span: (o: ChartOutage) => { x0: number; x1: number },
  px: number,
  minPx = 8,
) {
  return (
    outages.find((o) => {
      const { x0, x1 } = span(o)
      const pad = Math.max(0, (minPx - (x1 - x0)) / 2)
      return px > x0 - pad && px < x1 + pad
    }) ?? null
  )
}

/** Khoảng giá trị của trục dọc, luôn gồm 0 để thấy rõ số âm hay dương */
export function valueRange(points: readonly ChartPoint[]) {
  let min = 0
  let max = 0
  for (const p of points) {
    if (p.currentAmps < min) min = p.currentAmps
    if (p.currentAmps > max) max = p.currentAmps
  }
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

/**
 * Vạch chia "tròn" cho trục dọc (bước 1, 2, 2,5 hoặc 5 × 10ⁿ), phủ trọn [min, max] và luôn có vạch 0. Nhãn như 0,25 A dễ đọc hơn
 * 0,5577 A (giá trị lớn nhất thật vẫn đọc được khi chạm vào biểu đồ)
 */
export function niceTicks(min: number, max: number, target = 4) {
  const range = max - min || 1
  const raw = range / target
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => s >= raw * (1 - 1e-9))!
  const clean = (v: number) => Number(v.toFixed(10))
  const low = clean(Math.floor(min / step + 1e-9) * step)
  const high = clean(Math.ceil(max / step - 1e-9) * step)
  const ticks: number[] = []
  for (let v = low; v <= high + step / 2; v = clean(v + step)) ticks.push(v)
  return { min: low, max: high, step, ticks }
}

export type TimelineSession = { from: number; to: number; x0: number; x1: number }

/**
 * Trục thời gian của biểu đồ. Thiết bị hay tắt nhiều giờ (ban đêm, mất điện): vẽ thẳng theo giờ thì số đo dồn thành hai vạch ở
 * hai mép. Khoảng không có số đo dài hơn `breakAfterMs` được thu lại thành một khe `breakPx` có đánh dấu ngắt, mỗi đợt đo
 * có ít nhất `minSessionPx` để còn thấy được. Trong một đợt, thời gian vẫn tỉ lệ thật
 */
export function timelineLayout(
  points: readonly ChartPoint[],
  width: number,
  { breakAfterMs, breakPx = 16, minSessionPx = 32 }: { breakAfterMs: number; breakPx?: number; minSessionPx?: number },
) {
  const groups = chartRuns(points, breakAfterMs)
  const available = Math.max(0, width - breakPx * Math.max(0, groups.length - 1))
  const durations = groups.map((g) => g[g.length - 1]!.at - g[0]!.at)
  const total = durations.reduce((a, b) => a + b, 0)
  const floor = Math.min(minSessionPx, available / Math.max(1, groups.length))
  let widths = durations.map((d) => (total > 0 ? (available * d) / total : available / groups.length))
  // Đợt quá ngắn được nâng lên `floor`, phần thêm lấy bớt của các đợt dài theo tỉ lệ
  const short = widths.map((w) => w < floor)
  const extra = widths.reduce((sum, w, i) => sum + (short[i] ? floor - w : 0), 0)
  const longTotal = widths.reduce((sum, w, i) => sum + (short[i] ? 0 : w), 0)
  widths = widths.map((w, i) => (short[i] ? floor : longTotal > 0 ? w - (extra * w) / longTotal : w))

  let cursor = 0
  const sessions: TimelineSession[] = groups.map((g, i) => {
    const session = { from: g[0]!.at, to: g[g.length - 1]!.at, x0: cursor, x1: cursor + widths[i]! }
    cursor += widths[i]! + breakPx
    return session
  })

  function x(at: number) {
    const s = sessions.find((it) => at <= it.to) ?? sessions[sessions.length - 1]
    if (!s) return width / 2
    if (s.to === s.from) return (s.x0 + s.x1) / 2
    return s.x0 + ((Math.min(Math.max(at, s.from), s.to) - s.from) / (s.to - s.from)) * (s.x1 - s.x0)
  }
  return { sessions, x }
}

/** Số đo gần vị trí `px` nhất trên trục ngang (chạm vào biểu đồ để đọc) */
export function nearestPoint(points: readonly ChartPoint[], x: (at: number) => number, px: number) {
  let best: ChartPoint | null = null
  let distance = Infinity
  for (const p of points) {
    const d = Math.abs(x(p.at) - px)
    if (d < distance) {
      distance = d
      best = p
    }
  }
  return best
}

export type HistoryQuery = { from?: string; to?: string; before?: string; limit?: number }

/**
 * Query string của `…/readings`. Mọi giá trị được mã hoá: `nextBefore` có dạng "…+00:00" và dấu "+" để trần sẽ thành dấu cách
 */
export function historySearch({ from, to, before, limit = IOT_DEFAULTS.historyPageSize }: HistoryQuery) {
  const parts: string[] = []
  if (from) parts.push(`from=${encodeURIComponent(from)}`)
  if (to) parts.push(`to=${encodeURIComponent(to)}`)
  if (before) parts.push(`before=${encodeURIComponent(before)}`)
  parts.push(`limit=${encodeURIComponent(String(limit))}`)
  return `?${parts.join('&')}`
}

/** Trang sau dùng đúng `nextBefore` của trang trước; hết trang thì undefined */
export const nextHistoryCursor = (page: Pick<IotReadingHistory, 'hasMore' | 'nextBefore'>) =>
  page.hasMore && page.nextBefore ? page.nextBefore : undefined

// ---------- Công suất, điện năng mô phỏng (mạch thử nghiệm DC) ----------
// Thiết bị chỉ đo dòng điện. Công suất và điện năng ở đây là ƯỚC TÍNH cho mạch thử nghiệm DC với điện áp giả định, không phải
// sản lượng điện mặt trời đo được. Dòng âm (kẹp ngược chiều, chưa hiệu chỉnh) không được tính là công suất phát

/** Điện áp giả định của mạch thử nghiệm DC */
export const SIMULATED_VOLTAGE_V = 5

/** Công suất ước tính P = U × I; dòng âm tính là 0 W */
export function estimatedPowerW(currentAmps: number, voltageV = SIMULATED_VOLTAGE_V) {
  return Number.isFinite(currentAmps) && currentAmps > 0 ? voltageV * currentAmps : 0
}

export type SimulatedEnergy = {
  wh: number
  kwh: number
  /** Số khoảng giữa hai số đo liền nhau được cộng vào */
  intervals: number
  /** Tổng thời gian có số đo liền mạch (không tính khoảng thiết bị mất kết nối) */
  coveredMs: number
}

/**
 * Điện năng mô phỏng từ các số đo thật (không cần xếp sẵn): mỗi khoảng giữa hai số đo liền nhau cộng P × Δt, P lấy theo số đo
 * đầu khoảng. Khoảng dài hơn `maxGapMs` (thiết bị mất kết nối) không cộng, để không tự bịa điện năng cho lúc không có số đo.
 * Null khi chưa có khoảng nào (dưới hai số đo liền nhau): không đủ dữ liệu để tích lũy
 */
export function simulatedEnergy(
  readings: readonly Pick<IotReading, 'receivedAt' | 'currentAmps'>[],
  { maxGapMs, voltageV = SIMULATED_VOLTAGE_V }: { maxGapMs: number; voltageV?: number },
): SimulatedEnergy | null {
  const points = readings
    .map((r) => ({ at: Date.parse(r.receivedAt), amps: r.currentAmps }))
    .filter((p) => !Number.isNaN(p.at) && Number.isFinite(p.amps))
    .sort((a, b) => a.at - b.at)
  let wh = 0
  let intervals = 0
  let coveredMs = 0
  for (let i = 1; i < points.length; i++) {
    const dt = points[i]!.at - points[i - 1]!.at
    if (dt <= 0 || dt > maxGapMs) continue
    wh += (estimatedPowerW(points[i - 1]!.amps, voltageV) * dt) / 3_600_000
    intervals++
    coveredMs += dt
  }
  return intervals ? { wh, kwh: wh / 1000, intervals, coveredMs } : null
}

const watts = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const smallEnergy = new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 3 })
const largeEnergy = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

/** "1,27 W", tối đa 2 chữ số thập phân */
export const formatWatts = (value: number) => `${watts.format(value)} W`

/** Mạch thử nghiệm chỉ tạo vài Wh mỗi ngày: dưới 1 kWh giữ 3 chữ số có nghĩa (0,000153 kWh) thay vì làm tròn thành 0 */
export function formatEnergy(value: number, unit: 'kWh' | 'Wh') {
  if (value === 0) return `0 ${unit}`
  return `${(Math.abs(value) < 1 ? smallEnergy : largeEnergy).format(value)} ${unit}`
}

/** "18 phút", "2 giờ 5 phút" */
export function formatDuration(ms: number) {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return 'dưới 1 phút'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h} giờ${m ? ` ${m} phút` : ''}` : `${m} phút`
}

/** "2026-11-19" theo giờ Việt Nam thành mốc đầu / cuối ngày gửi làm `from` / `to` */
// Gửi dạng UTC ("…Z"): cùng một thời điểm, nhưng backend (PostgreSQL timestamptz) trả 500 khi nhận mốc có offset +07:00
export const vnDayStart = (date: string) => new Date(`${date}T00:00:00+07:00`).toISOString()
export const vnDayEnd = (date: string) => new Date(`${date}T23:59:59.999+07:00`).toISOString()

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD */
export function vnToday(now = Date.now()) {
  const p = vnParts(now)
  return `${p.year}-${p.month}-${p.day}`
}

export function shiftDay(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

// ---------- Lỗi ----------

const UNAVAILABLE_CODES = new Set(['FEATURE_PENDING_MIGRATION', 'SCHEMA_NOT_READY', 'IOT_STORAGE_UNAVAILABLE'])

/** 503 của giám sát: không hiện số thay thế nào */
export function isMonitoringUnavailable(error: unknown) {
  const e = asError(error)
  return e?.status === 503 || (e?.code != null && UNAVAILABLE_CODES.has(e.code))
}

/** Câu lỗi tiếng Việt của các màn giám sát */
export function iotErrorMessage(error: unknown): string {
  const e = asError(error)
  if (!e) return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
  if (e.status === 0) return 'Mất kết nối mạng. Kiểm tra mạng rồi thử lại.'
  if (isNoBinding(e)) return `${NOT_BOUND_TEXT}.`
  if (e.code === 'INSTALLATION_PROJECT_NOT_FOUND') return 'Không tìm thấy công trình.'
  if (e.status === 403 || e.code === 'AUTH_FORBIDDEN')
    return 'Tài khoản đang đăng nhập không phải tài khoản khách hàng nên không xem được số đo.'
  if (e.code === 'IOT_VALIDATION_FAILED' || e.status === 400) return 'Khoảng ngày hoặc số dòng cần tải chưa hợp lệ.'
  if (e.status === 429)
    return e.retryAfter
      ? `Bạn xem số đo quá nhanh. Ứng dụng sẽ thử lại sau ${e.retryAfter} giây.`
      : 'Bạn xem số đo quá nhanh. Chờ một lát rồi thử lại.'
  if (isMonitoringUnavailable(e)) return MONITORING_UNAVAILABLE_TEXT
  return e.message || 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

function finiteOr(value: number | null | undefined, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}
