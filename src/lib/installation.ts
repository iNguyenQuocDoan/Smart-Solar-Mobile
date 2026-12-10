import type { Tone } from '@/lib/status'
import { shortCode } from '@/lib/format'

// Công trình lắp đặt và thiết bị của khách, nhãn theo cổng khách hàng trên web

// Đỏ là việc khách phải làm (nghiệm thu)
const PROJECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING_ASSIGNMENT: { label: 'Đang xếp kỹ thuật viên', tone: 'info' },
  PENDING_TECHNICIAN_ACCEPTANCE: { label: 'Chờ kỹ thuật viên nhận việc', tone: 'info' },
  SCHEDULED: { label: 'Đã lên lịch lắp đặt', tone: 'info' },
  IN_PROGRESS: { label: 'Đang lắp đặt', tone: 'info' },
  PENDING_CUSTOMER_ACCEPTANCE: { label: 'Chờ bạn nghiệm thu', tone: 'danger' },
  REWORK_REQUIRED: { label: 'Đang sửa lại theo yêu cầu', tone: 'warning' },
  COMPLETED: { label: 'Đã bàn giao', tone: 'success' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
}

// Bước tiếp theo khách cần biết; nghiệm thu chỉ có trên web
const PROJECT_NEXT: Record<string, string> = {
  PENDING_ASSIGNMENT: 'Smart Solar báo lịch lắp đặt cho bạn.',
  PENDING_TECHNICIAN_ACCEPTANCE: 'Smart Solar báo lịch lắp đặt cho bạn.',
  SCHEDULED: 'Kỹ thuật viên tới lắp theo lịch trên.',
  IN_PROGRESS: 'Lắp xong, bạn được mời nghiệm thu.',
  PENDING_CUSTOMER_ACCEPTANCE: 'Nghiệm thu công trình trên web Smart Solar.',
  REWORK_REQUIRED: 'Sửa xong, bạn được mời nghiệm thu lại.',
}

export const projectNextStep = (status: string) => PROJECT_NEXT[status] ?? null

export function projectStatus(status: string) {
  return PROJECT_STATUS[status] ?? { label: 'Đang xử lý', tone: 'info' as Tone }
}

// Kết quả từng lần nghiệm thu; lần đang chờ đã báo đỏ ở trạng thái công trình nên ở đây là info
const ACCEPTANCE_DECISIONS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ nghiệm thu', tone: 'info' },
  ACCEPTED: { label: 'Đã nghiệm thu', tone: 'success' },
  REWORK_REQUESTED: { label: 'Yêu cầu sửa lại', tone: 'neutral' },
}

/** Quản lý trả báo cáo về thì ghi rõ để khách không tưởng mình đã yêu cầu sửa */
export function acceptanceDecision(a: { decision: string; decidedBy?: string | null }) {
  if (a.decision === 'REWORK_REQUESTED' && a.decidedBy === 'STAFF')
    return { label: 'Quản lý trả về để sửa', tone: 'neutral' as Tone }
  return ACCEPTANCE_DECISIONS[a.decision] ?? { label: 'Đã xử lý', tone: 'neutral' as Tone }
}

const ASSET_TYPES: Record<string, string> = {
  PANEL: 'Tấm pin',
  INVERTER: 'Inverter',
  BATTERY: 'Pin lưu trữ',
  METER: 'Đồng hồ điện',
  OTHER: 'Thiết bị khác',
}

/** Số thiết bị thật: một lô ghi theo số lượng tính đủ số đã đếm */
export const assetUnits = (assets: readonly { quantity: number }[]) => assets.reduce((sum, a) => sum + a.quantity, 0)

export function assetTypeLabel(type: string) {
  return ASSET_TYPES[type] ?? 'Thiết bị khác'
}

/** Khách không thấy tên công trình nên gọi theo mã */
export function projectTitle(projectId: string) {
  return `Công trình ${shortCode(projectId)}`
}

const oneDecimal = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

export function formatKwp(value: number) {
  return `${oneDecimal.format(value)} kWp`
}

export function formatKwhPerYear(value: number) {
  return `${whole.format(value)} kWh/năm`
}
