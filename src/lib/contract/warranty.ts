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

// Nhãn như ContractPresentation.cs của backend (97b8329), để màn hình và PDF cùng chữ
const START_RULES: Record<string, string> = {
  INSTALLATION_ACCEPTANCE: 'Kể từ ngày nghiệm thu công trình',
  MANUFACTURER_ACTIVATION: 'Kể từ ngày kích hoạt bảo hành của nhà sản xuất',
  HANDOVER: 'Kể từ ngày bàn giao công trình',
  REPAIR_COMPLETION: 'Kể từ ngày hoàn thành sửa chữa',
}
/** "Kể từ ngày nghiệm thu công trình"; chưa ghi / mã lạ thì null */
export const startRuleLabel = (rule: string | null | undefined) => (rule ? (START_RULES[rule] ?? null) : null)

const REMEDIES: Record<string, string> = {
  REPAIR: 'Sửa chữa',
  REPLACEMENT: 'Thay thế',
  PARTS: 'Linh kiện, vật tư',
  LABOR: 'Nhân công',
  TRANSPORT: 'Vận chuyển',
}
/** "Sửa chữa, Nhân công"; rỗng thì null */
export const remediesText = (remedies: string[] | null | undefined) =>
  remedies?.length ? remedies.map((r) => REMEDIES[r] ?? r).join(', ') : null

/** Số tháng hai chữ số như hợp đồng: "02 tháng", "24 tháng", "120 tháng" */
export const monthsText = (months: number) => `${String(months).padStart(2, '0')} tháng`

export const isPolicyMissing = (item: Pick<ContractWarrantyItemView, 'status'>) => item.status === 'POLICY_MISSING'

export const providerText = (item: Pick<ContractWarrantyItemView, 'provider' | 'providerName'>) =>
  item.providerName ??
  (item.provider === 'SMARTSOLAR' ? 'Smart Solar' : item.provider === 'MANUFACTURER' ? 'Hãng' : '—')

export function durationText(item: Pick<ContractWarrantyItemView, 'durationMonths' | 'startRule'>) {
  if (item.durationMonths == null) return 'Chưa ghi thời hạn'
  const start = startRuleLabel(item.startRule)
  return [monthsText(item.durationMonths), start ? start.charAt(0).toLowerCase() + start.slice(1) : null]
    .filter(Boolean)
    .join(' ')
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

// Thứ tự nhóm trong lịch bảo hành: thiết bị của hãng trước, rồi phần thi công, phần sửa; loại khác theo thứ tự backend trả
const CATEGORY_ORDER = [
  'MANUFACTURER',
  'WARRANTY_EXTENSION',
  'INSTALLATION_WORKMANSHIP',
  'REPAIR_WORKMANSHIP',
  'DISASTER_PROTECTION',
]

export type WarrantyGroup<T> = { category: string; label: string; items: T[] }

/** Gom các dòng theo loại bảo hành, giữ thứ tự dòng trong từng nhóm */
export function warrantyGroups<T extends Pick<ContractWarrantyItemView, 'category'>>(items: T[]): WarrantyGroup<T>[] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const list = groups.get(item.category)
    if (list) list.push(item)
    else groups.set(item.category, [item])
  }
  const rank = (category: string) => {
    const i = CATEGORY_ORDER.indexOf(category)
    return i === -1 ? CATEGORY_ORDER.length : i
  }
  return [...groups.entries()]
    .map(([category, list], index) => ({ category, list, index }))
    .sort((a, b) => rank(a.category) - rank(b.category) || a.index - b.index)
    .map(({ category, list }) => ({ category, label: warrantyTypeLabel(category), items: list }))
}

/** Tên lỗi, không bao giờ in mã lỗi (mã là nội bộ); rỗng thì null */
export const faultsText = (faults: { code: string; name: string }[] | null | undefined, separator = '; ') =>
  faults?.length ? faults.map((f) => f.name || 'Không xác định').join(separator) : null

type Row = { label: string; value: string }

const joinText = (...parts: (string | null | undefined)[]) => {
  const text = parts.map((p) => p?.trim()).filter(Boolean)
  return text.length ? text.join(' ') : null
}
const withDot = (text: string | null) => (text && !/[.!?:]$/.test(text) ? `${text}.` : text)

/**
 * "Chính sách bảo hành" của một dòng, đúng năm dòng như hợp đồng (backend 97b8329 §11.2), chỉ tên, không mã lỗi, mã / phiên bản
 * chính sách hay nguồn: Thời hạn bảo hành; Thời điểm bắt đầu; Hạng mục bảo hành (+ phương thức khắc phục); Điều kiện bảo hành (+ hồ
 * sơ cần có); Trường hợp loại trừ (lỗi loại trừ + điều khoản loại trừ). Dòng chưa ghi thì bỏ
 */
export function warrantyRows(
  item: Pick<
    ContractWarrantyItemView,
    | 'durationMonths'
    | 'startRule'
    | 'coveredFaults'
    | 'remedyScope'
    | 'conditions'
    | 'requiredEvidence'
    | 'excludedFaults'
    | 'exclusions'
  >,
): Row[] {
  const remedies = remediesText(item.remedyScope)
  const evidence = item.requiredEvidence?.trim()
  const rows: [string, string | null][] = [
    ['Thời hạn bảo hành', item.durationMonths != null ? monthsText(item.durationMonths) : null],
    ['Thời điểm bắt đầu', startRuleLabel(item.startRule)],
    [
      'Hạng mục bảo hành',
      joinText(withDot(faultsText(item.coveredFaults)), remedies ? `Phương thức khắc phục: ${remedies}.` : null),
    ],
    [
      'Điều kiện bảo hành',
      joinText(withDot(item.conditions?.trim() || null), evidence ? `Hồ sơ cần có: ${withDot(evidence)}` : null),
    ],
    [
      'Trường hợp loại trừ',
      joinText(withDot(faultsText(item.excludedFaults)), withDot(item.exclusions?.trim() || null)),
    ],
  ]
  return rows.filter((r): r is [string, string] => Boolean(r[1])).map(([label, value]) => ({ label, value }))
}

/** Điều kiện đổi mới mặc định khi chính sách không ghi (như PDF của backend) */
const REPLACEMENT_CONDITIONS = 'Lỗi do nhà sản xuất được xác nhận, có đủ bằng chứng và được SmartSolar phê duyệt.'

/** Dòng có mục "Chính sách đổi mới miễn phí": chỉ thiết bị của hãng; phần thi công không có đổi mới miễn phí riêng */
export const hasReplacementSection = (item: Pick<ContractWarrantyItemView, 'category'>) =>
  item.category === 'MANUFACTURER'

/**
 * "Chính sách đổi mới miễn phí" của dòng thiết bị của hãng, đúng theo bản chụp trong hợp đồng (không bao giờ tự ghi 2 tháng):
 * - INDEPENDENT có `replacementDurationMonths` n: Thời hạn đổi mới "n tháng kể từ …" (theo quy tắc bắt đầu của bảo hành), Hạng mục,
 *   Điều kiện, Trường hợp loại trừ;
 * - INDEPENDENT không có thời hạn: "Không áp dụng";
 * - LEGACY_REMEDY_SCOPE (hoặc hợp đồng cũ chưa có mô hình): không có thời hạn đổi mới; chỉ thay thế qua phương thức "Thay thế" của
 *   bảo hành nếu có
 */
export function replacementRows(
  item: Pick<
    ContractWarrantyItemView,
    | 'category'
    | 'startRule'
    | 'remedyScope'
    | 'replacementTermsModel'
    | 'replacementDurationMonths'
    | 'replacementEligibleFaults'
    | 'replacementConditions'
    | 'replacementExclusions'
  >,
): Row[] {
  if (!hasReplacementSection(item)) return []
  if (item.replacementTermsModel === 'INDEPENDENT') {
    if (item.replacementDurationMonths == null) return [{ label: 'Đổi mới miễn phí', value: 'Không áp dụng' }]
    const start = startRuleLabel(item.startRule)
    const from = start
      ? start.charAt(0).toLowerCase() + start.slice(1)
      : 'kể từ thời điểm bắt đầu bảo hành của thiết bị'
    return [
      { label: 'Thời hạn đổi mới', value: `${monthsText(item.replacementDurationMonths)} ${from}` },
      { label: 'Hạng mục đổi mới', value: faultsText(item.replacementEligibleFaults) ?? '-' },
      { label: 'Điều kiện đổi mới', value: item.replacementConditions?.trim() || REPLACEMENT_CONDITIONS },
      { label: 'Trường hợp loại trừ', value: item.replacementExclusions?.trim() || '-' },
    ]
  }
  return [
    {
      label: 'Đổi mới miễn phí',
      value: item.remedyScope?.includes('REPLACEMENT')
        ? 'Không có thời hạn đổi mới riêng. Việc thay thế thiết bị được thực hiện theo phương thức khắc phục "Thay thế" của chính sách bảo hành nêu trên.'
        : 'Không áp dụng: chính sách bảo hành của thiết bị không có phương thức thay thế.',
    },
  ]
}
