import type { ContractWarrantyItemView, ContractWarrantyScheduleView } from '@/lib/api/businessV3'
import type { Tone } from '@/lib/status'

// Nhãn của cam kết bảo hành chụp vào hợp đồng. Chỉ đọc đúng phần backend trả: không suy ra quyền lợi từ danh mục hay từ ngày còn hạn.
// Không import giá trị qua "@/" để chạy được bằng node --test

const WARRANTY_TYPES: Record<string, string> = {
  MANUFACTURER: 'Bảo hành của hãng',
  WARRANTY_EXTENSION: 'Gia hạn bảo hành',
  INSTALLATION_WORKMANSHIP: 'Bảo hành thi công',
  REPAIR_WORKMANSHIP: 'Bảo hành phần sửa',
  DISASTER_PROTECTION: 'Gói bảo vệ thiên tai',
}
export const warrantyTypeLabel = (type: string | null | undefined) => (type ? (WARRANTY_TYPES[type] ?? type) : '—')

const START_RULES: Record<string, string> = {
  INSTALLATION_ACCEPTANCE: 'từ khi khách nghiệm thu công trình',
  MANUFACTURER_ACTIVATION: 'từ khi kích hoạt với hãng',
  HANDOVER: 'từ khi bàn giao',
  REPAIR_COMPLETION: 'từ khi sửa xong',
}

const REMEDIES: Record<string, string> = {
  REPAIR: 'sửa chữa',
  REPLACEMENT: 'thay thiết bị',
  PARTS: 'linh kiện',
  LABOR: 'nhân công',
  TRANSPORT: 'vận chuyển',
}
/** "linh kiện, nhân công"; rỗng thì null */
export const remediesText = (remedies: string[] | null | undefined) =>
  remedies?.length ? remedies.map((r) => REMEDIES[r] ?? r).join(', ') : null

export const isPolicyMissing = (item: Pick<ContractWarrantyItemView, 'status'>) => item.status === 'POLICY_MISSING'

export const providerText = (item: Pick<ContractWarrantyItemView, 'provider' | 'providerName'>) =>
  item.providerName ??
  (item.provider === 'SMARTSOLAR' ? 'Smart Solar' : item.provider === 'MANUFACTURER' ? 'Hãng' : '—')

export function durationText(item: Pick<ContractWarrantyItemView, 'durationMonths' | 'startRule'>) {
  if (item.durationMonths == null) return 'Chưa ghi thời hạn'
  return [`${item.durationMonths} tháng`, item.startRule ? (START_RULES[item.startRule] ?? item.startRule) : null]
    .filter(Boolean)
    .join(', ')
}

/** Tình trạng cả bảng: hợp đồng cũ (chưa ghi) khác với thiếu chính sách */
export function scheduleState(schedule: Pick<ContractWarrantyScheduleView, 'state' | 'missingPolicyLines'>): {
  text: string
  tone: Tone
} {
  if (schedule.state === 'COMPLETE') return { text: 'Đủ cam kết bảo hành cho mọi hạng mục.', tone: 'success' }
  if (schedule.state === 'INCOMPLETE')
    return {
      text: `Thiếu chính sách bảo hành: ${schedule.missingPolicyLines.join(', ') || 'một số hạng mục'}.`,
      tone: 'danger',
    }
  return { text: 'Hợp đồng chưa ghi cam kết bảo hành theo từng thiết bị.', tone: 'neutral' }
}
