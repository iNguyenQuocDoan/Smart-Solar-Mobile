// Luật của khối "Hợp đồng và thực tế" trên app kỹ thuật viên (thiết bị đã lắp, vật tư đã dùng), giống
// smart-solar/src/features/installations/materialRules.ts. Không import giá trị qua "@/" để chạy node --test.

export const MATERIAL_QUANTITY_MAX = 1_000_000
export const MATERIAL_TEXT_MAX = 300
const DECIMALS_MAX = 3

const EQUIPMENT_TYPES = new Set(['SOLAR_PANEL', 'INVERTER', 'BATTERY', 'METER'])
const SERVICE_TYPES = new Set(['INSTALLATION_LABOR', 'TRANSPORT', 'OTHER_SERVICE'])

/** Vật tư là mọi loại sản phẩm không phải thiết bị theo dõi và không phải dịch vụ (backend phân loại theo mã loại) */
export function isMaterialProductType(productType: string | null | undefined) {
  const type = (productType ?? '').trim().toUpperCase()
  return type !== '' && !EQUIPMENT_TYPES.has(type) && !SERVICE_TYPES.has(type)
}

/** Số người dùng gõ ("25,5" hoặc "25.5") thành số; sai thì kèm câu báo lỗi */
export function parseQuantity(text: string): { value: number | null; error: string | null } {
  const raw = text.trim().replace(',', '.')
  if (!raw) return { value: null, error: 'Nhập số lượng thực tế, không dùng thì nhập 0.' }
  if (!/^\d+(\.\d+)?$/.test(raw)) return { value: null, error: 'Chỉ nhập số, ví dụ 25,5.' }
  if ((raw.split('.')[1] ?? '').length > DECIMALS_MAX) return { value: null, error: 'Tối đa 3 chữ số sau dấu phẩy.' }
  const value = Number(raw)
  if (value > MATERIAL_QUANTITY_MAX) return { value: null, error: 'Tối đa 1.000.000.' }
  return { value, error: null }
}

export const formatQuantity = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: DECIMALS_MAX })

/** "+5", "-4,5", "0" */
export function formatDifference(value: number) {
  if (value === 0) return '0'
  return `${value > 0 ? '+' : '-'}${formatQuantity(Math.abs(value))}`
}

/** Số trong ô nhập khi sửa: dấu phẩy thập phân như cách đọc */
export const quantityInputValue = (value: number) => String(value).replace('.', ',')

const BLOCKED_TEXT: Record<string, string> = {
  INSTALLATION_ASSIGNMENT_NOT_ACCEPTED: 'Nhận việc trước rồi mới ghi được.',
  INSTALLATION_INVALID_STATE:
    'Chỉ ghi, sửa được khi đang lắp đặt hoặc đang sửa lại. Sau khi gửi báo cáo hoàn thành, số liệu được giữ nguyên.',
  INSTALLATION_REWORK_SCHEDULE_REQUIRED: 'Chờ quản lý xếp lịch sửa lại rồi mới sửa được.',
}

/** Câu báo cho kỹ thuật viên khi chưa sửa được; quản lý (FORBIDDEN) chỉ xem nên không báo */
export function modifyBlockedText(reason: string | null | undefined) {
  if (!reason || reason === 'FORBIDDEN') return null
  return BLOCKED_TEXT[reason] ?? 'Chưa ghi, sửa được lúc này.'
}

/**
 * Idempotency-Key cho một lần bấm Lưu: thân lệnh như lần trước (thử lại sau lỗi mạng) thì giữ khoá cũ, khác thì khoá mới.
 * `next` sinh khoá (crypto.randomUUID khi chạy thật)
 */
export function keyForAttempt(
  previous: { key: string; body: string } | null,
  body: string,
  next: () => string,
): { key: string; body: string } {
  return previous && previous.body === body ? previous : { key: next(), body }
}

type AssetLike = {
  assetType: string
  productId: string | null
  manufacturer: string
  model: string
  serialNumber: string | null
  positionCode: string | null
  quantity: number
}

/** Thân lệnh sửa một dòng thiết bị: giữ nguyên mọi giá trị khác, không gửi bảo hành (backend lấy theo danh mục) */
export function assetCorrectionBody(
  asset: AssetLike,
  change: { quantity: number; positionCode: string },
  revision: number,
  reason: string,
) {
  return {
    revision,
    assetType: asset.assetType,
    productId: asset.productId,
    manufacturer: asset.manufacturer,
    model: asset.model,
    serialNumber: asset.serialNumber,
    positionCode: change.positionCode.trim() || null,
    quantity: asset.serialNumber ? 1 : change.quantity,
    reason: reason.trim(),
  }
}

/** Số thiết bị của một lô khi sửa: nguyên dương; lô có serial luôn là 1 */
export function lotQuantityError(text: string, max = 10_000) {
  const raw = text.trim()
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max)
    return `Nhập số nguyên từ 1 đến ${max.toLocaleString('vi-VN')}.`
  return null
}

/** Khoá cho một lần bấm ghi: UUID khi máy có crypto.randomUUID, không thì chuỗi ngẫu nhiên đủ dài, đúng ký tự backend nhận */
export function newIdempotencyKey() {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}
