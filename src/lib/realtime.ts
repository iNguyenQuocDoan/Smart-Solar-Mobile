// Realtime của backend (SignalR, hub /hubs/realtime, phương thức `realtime`): chỉ là tín hiệu "có thay đổi, tải lại", không mang nội dung,
// số tiền hay hợp đồng. Nguồn sự thật vẫn là REST: mỗi tín hiệu và mỗi lần kết nối lại thì tải lại các danh sách / màn đang mở của vai
// trò. Bỏ tín hiệu trùng theo `eventId`. Không import giá trị qua "@/" để chạy được bằng node --test

export const REALTIME_METHOD = 'realtime'

export type RealtimeEnvelope = {
  version: number
  eventId: string
  /** NotificationCreated | NotificationRead */
  eventType: string
  /** IN_APP | SCHEDULING | DISPATCH */
  source: string
  notificationType: string
  resourceType: string
  resourceId: string | null
  occurredAt: string
}

/**
 * Địa chỉ hub: `EXPO_PUBLIC_REALTIME_URL` nếu có, nếu không thì gốc của API (bỏ `/api` ở cuối) + `/hubs/realtime`.
 * https://host/api → https://host/hubs/realtime
 */
export function realtimeHubUrl(apiUrl: string, override?: string | null) {
  if (override?.trim()) return override.trim()
  const base = apiUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '')
  return `${base}/hubs/realtime`
}

const text = (value: unknown) => (typeof value === 'string' && value.length > 0 ? value : null)

/** Đọc phong bì backend gửi; sai dạng thì null (bỏ qua, không làm hỏng kết nối) */
export function parseRealtimeEnvelope(raw: unknown): RealtimeEnvelope | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const eventId = text(r.eventId)
  const eventType = text(r.eventType)
  if (typeof r.version !== 'number' || r.version < 1 || !eventId || !eventType) return null
  return {
    version: r.version,
    eventId,
    eventType,
    source: text(r.source) ?? '',
    notificationType: text(r.notificationType) ?? '',
    resourceType: text(r.resourceType) ?? '',
    resourceId: text(r.resourceId),
    occurredAt: text(r.occurredAt) ?? '',
  }
}

/** Nhớ các `eventId` gần nhất; trả true khi tín hiệu mới (chưa gặp) */
export function createEventDeduper(max = 200) {
  const seen = new Set<string>()
  return (eventId: string) => {
    if (seen.has(eventId)) return false
    seen.add(eventId)
    if (seen.size > max) seen.delete(seen.values().next().value as string)
    return true
  }
}

// Gốc khoá truy vấn tải lại theo vai trò. Danh mục ít đổi (sản phẩm, phường xã, lỗi chẩn đoán) và link ảnh có hạn không nằm ở đây
const CUSTOMER_ROOTS = new Set([
  'customer-notifications',
  'customer',
  'customer-requests',
  'customer-projects',
  'service-requests',
  'warranty',
])
const TECHNICIAN_ROOTS = new Set([
  'technician-jobs',
  'technician-job',
  'technician-installations',
  'technician-visits',
  'technician-contract',
  'technician-installment',
  'technician-quotations',
  'technician-package-payments',
  'technician-repair-request',
  // Biên bản khảo sát: điều kiện đã xác nhận, phiên bản mới sau bổ sung
  'onsite-survey',
])
const NOTIFICATION_ROOT = 'customer-notifications'

/** Truy vấn này có tải lại khi có tín hiệu không. Đánh dấu đã đọc chỉ làm mới danh sách thông báo (đồng bộ máy khác) */
export function shouldRefetch(
  queryKey: readonly unknown[],
  role: string,
  envelope: Pick<RealtimeEnvelope, 'eventType'> | null,
) {
  const root = typeof queryKey[0] === 'string' ? queryKey[0] : ''
  if (envelope?.eventType === 'NotificationRead') return root === NOTIFICATION_ROOT
  if (role === 'customer') return CUSTOMER_ROOTS.has(root)
  if (role === 'technician') return TECHNICIAN_ROOTS.has(root)
  return false
}

/** Chờ trước lần kết nối lại thứ `attempt` (từ 0): 0 s, 2 s, 10 s, 30 s rồi 60 s */
export function reconnectDelayMs(attempt: number) {
  return [0, 2_000, 10_000, 30_000][attempt] ?? 60_000
}

/** Token còn dưới chừng này giây thì làm mới trước khi kết nối */
export const TOKEN_REFRESH_LEEWAY_S = 60

/** Token hết hạn (theo `exp`, giây) trong vòng `leeway` giây kể từ `now` (ms) */
export const tokenExpiring = (exp: number | null | undefined, now: number, leeway = TOKEN_REFRESH_LEEWAY_S) =>
  typeof exp !== 'number' || exp * 1000 - now < leeway * 1000
