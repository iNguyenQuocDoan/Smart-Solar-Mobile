import type { ContractTechnicalReviewView, TechnicalReviewStateView } from '@/lib/api/businessV3'
import type { Tone } from '@/lib/status'

// Business V4: kỹ thuật viên kiểm hợp đồng, bổ sung thông tin còn thiếu rồi "Hoàn tất để ký" (submit). PENDING_REVIEW nay là đã hoàn
// tất, mở cho hai bên ký; APPROVED là quản lý đã ký xác nhận; RETURNED là quản lý từ chối (kèm lý do), sửa rồi hoàn tất lại. Không
// có bước quản lý duyệt trước khi thu tiền nữa. Hợp đồng cũ (đặt cọc trước) có `status` null. Không import giá trị qua "@/" để
// chạy được bằng node --test

const STATUSES: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Chưa hoàn tất', tone: 'danger' },
  PENDING_REVIEW: { label: 'Đã hoàn tất, chờ ký', tone: 'info' },
  APPROVED: { label: 'Đã ký đủ hai bên', tone: 'success' },
  RETURNED: { label: 'Quản lý từ chối', tone: 'danger' },
}
export const reviewStatus = (status: string | null) =>
  status === null
    ? { label: 'Hợp đồng cũ', tone: 'neutral' as Tone }
    : (STATUSES[status] ?? { label: status, tone: 'neutral' as Tone })

type Review = Pick<TechnicalReviewStateView, 'status' | 'approvalCurrent'>

/** Đã hoàn tất đúng bản hiện tại (hoặc đã ký xác nhận); hợp đồng cũ không qua bước này */
export const reviewFinalized = (review: Review | null | undefined) =>
  Boolean(review) &&
  (review!.status === null ||
    review!.status === 'APPROVED' ||
    (review!.status === 'PENDING_REVIEW' && review!.approvalCurrent))

/** Bước "Hoàn tất hợp đồng" trong các bước tại công trình */
export function reviewStepText(review: Review & { reason: string | null }): { detail: string; done: boolean } {
  if (review.status === null) return { detail: 'Hợp đồng cũ, không qua bước hoàn tất trong app.', done: true }
  if (review.status === 'APPROVED') return { detail: 'Khách và Smart Solar đã ký hợp đồng.', done: true }
  if (review.status === 'PENDING_REVIEW' && review.approvalCurrent)
    return { detail: 'Đã hoàn tất. Khách đọc và ký trong app của khách.', done: true }
  if (review.status === 'PENDING_REVIEW')
    return { detail: 'Hợp đồng đã đổi sau khi gửi. Bấm Gửi cho khách để khách ký lại.', done: false }
  if (review.status === 'RETURNED')
    return {
      detail: `Quản lý từ chối${review.reason ? `: ${review.reason}` : ''}. Sửa rồi bấm Gửi cho khách; hai bên ký lại bản mới.`,
      done: false,
    }
  return { detail: 'Kiểm tra hợp đồng, bổ sung thông tin còn thiếu rồi bấm Gửi cho khách.', done: false }
}

type ErrorLike = { code?: string | null; details?: unknown }

const listOf = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

/**
 * Câu báo khi hoàn tất lỗi, kèm chi tiết backend gửi: mục khảo sát còn thiếu (`missingAssessment`), dòng thiếu chính sách bảo hành
 * (`missingPolicyLines`). null: dùng câu chung của mã lỗi
 */
export function finalizeErrorText(error: unknown): string | null {
  const e = (typeof error === 'object' && error !== null ? error : {}) as ErrorLike
  const details = (e.details && typeof e.details === 'object' ? e.details : {}) as Record<string, unknown>
  switch (e.code) {
    case 'CONTRACT_SURVEY_NOT_FEASIBLE': {
      const missing = listOf(details.missingAssessment)
      return missing.length
        ? `Biên bản khảo sát còn thiếu đánh giá: ${missing.join(', ')}. Bổ sung biên bản khảo sát trước.`
        : 'Khảo sát chưa đủ điều kiện lắp đặt nên không hoàn tất được hợp đồng.'
    }
    case 'CONTRACT_WARRANTY_POLICY_MISSING': {
      const lines = listOf(details.missingPolicyLines)
      return `Còn hạng mục chưa có chính sách bảo hành${lines.length ? `: ${lines.join(', ')}` : ''}. Quản trị kích hoạt chính sách trên web rồi bấm Hoàn tất lại.`
    }
    case 'CONTRACT_STALE_REVISION':
      return 'Hợp đồng vừa được cập nhật ở nơi khác. Đã tải lại bản mới, kiểm tra rồi bấm lại.'
    case 'CONTRACT_INVALID_STATE':
      return 'Khách đã ký bản này nên không hoàn tất lại được; chỉ quản lý từ chối được lúc này. Đã tải lại.'
    default:
      return null
  }
}

// ---------- Thông tin bổ sung ----------
// Backend nhận một bảng tên mục → chữ, không cố định mục nào; chỉ nhận mục hợp đồng còn thiếu

export const SUPPLEMENT_MAX = 30
export const SUPPLEMENT_VALUE_MAX = 500
export const SUPPLEMENT_KEY_MAX = 50
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,49}$/
const FORBIDDEN = new Set(
  'price unitprice amount total totalamount discount tax quantity warranty warrantymonths terms'.split(' '),
)

export type SupplementRow = { key: string; value: string }

export const supplementRows = (supplement: unknown): SupplementRow[] =>
  supplement && typeof supplement === 'object'
    ? Object.entries(supplement).map(([key, value]) => ({
        key,
        value: typeof value === 'string' ? value : String(value),
      }))
    : []

/** Lỗi đầu tiên, null khi lưu được. `customer`: phần khách hàng đã có trong hợp đồng, không ghi đè được */
export function supplementError(rows: SupplementRow[], customer: unknown): string | null {
  if (rows.length > SUPPLEMENT_MAX) return `Tối đa ${SUPPLEMENT_MAX} mục.`
  const known = new Set(
    Object.entries((customer && typeof customer === 'object' ? customer : {}) as Record<string, unknown>)
      .filter(([, value]) => value != null)
      .map(([key]) => key.toLowerCase()),
  )
  const seen = new Set<string>()
  for (const row of rows) {
    const key = row.key.trim()
    if (!KEY_PATTERN.test(key)) return `Tên mục "${key}" chỉ gồm chữ không dấu, số, dấu _ và bắt đầu bằng chữ.`
    if (seen.has(key)) return `Mục "${key}" bị trùng.`
    seen.add(key)
    if (known.has(key.toLowerCase())) return `Hợp đồng đã có "${key}" nên không ghi lại được.`
    if (FORBIDDEN.has(key.replaceAll('_', '').toLowerCase()))
      return `Không ghi "${key}" ở đây được: giá, số lượng, bảo hành lấy từ báo giá và chính sách.`
    const value = row.value.trim()
    if (!value) return `Ghi nội dung cho mục "${key}", hoặc bỏ mục này.`
    if (value.length > SUPPLEMENT_VALUE_MAX) return `Mục "${key}" tối đa ${SUPPLEMENT_VALUE_MAX} ký tự.`
  }
  return null
}

/** Mục gợi ý khi bổ sung hợp đồng */
/** Khoá backend có nhãn trong PDF (eaea35b), không dùng khoá tự đặt */
export const SUPPLEMENT_PRESETS = ['identityDocumentNumber', 'representativeName'] as const
export type SupplementPreset = (typeof SUPPLEMENT_PRESETS)[number]

const normalizeKey = (key: string) => key.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/**
 * Khoá cùng nghĩa với từng mục gợi ý: hợp đồng soạn trước (trên web hay bản app cũ) có thể đã ghi số giấy tờ / người đại diện
 * dưới tên khác. Đã có một khoá cùng nghĩa thì không gợi ý thêm mục đó nữa
 */
const PRESET_ALIASES: Record<SupplementPreset, readonly string[]> = {
  identityDocumentNumber: [
    'identityDocumentNumber',
    'identityNumber',
    'identityDocument',
    'idNumber',
    'citizenId',
    'citizenIdNumber',
  ],
  representativeName: ['representativeName', 'representative'],
}

/** Hàng `rows` đã có mục gợi ý `preset` (đúng khoá hoặc khoá cùng nghĩa, không phân biệt hoa thường / dấu _) */
export function hasPreset(rows: readonly Pick<SupplementRow, 'key'>[], preset: SupplementPreset) {
  const aliases = new Set(PRESET_ALIASES[preset].map(normalizeKey))
  return rows.some((r) => aliases.has(normalizeKey(r.key)))
}

/** Mục gợi ý còn thêm được: bỏ mục đã có dưới bất kỳ khoá cùng nghĩa nào */
export const missingPresets = (rows: readonly Pick<SupplementRow, 'key'>[]) =>
  SUPPLEMENT_PRESETS.filter((preset) => !hasPreset(rows, preset))

/** Họ tên khách trong hợp đồng (`customer.customerName`), để điền sẵn người đại diện; trống khi không có */
export function customerFullName(customer: unknown) {
  const name = customer && typeof customer === 'object' ? (customer as Record<string, unknown>).customerName : null
  return typeof name === 'string' ? name.trim() : ''
}

/** Giá trị điền sẵn của một mục vừa thêm: người đại diện mặc định là chính khách hàng */
export const supplementDefault = (key: string, customer: unknown) =>
  key === 'representativeName' ? customerFullName(customer) : ''

export const supplementBody = (rows: SupplementRow[]) =>
  rows.length ? Object.fromEntries(rows.map((r) => [r.key.trim(), r.value.trim()])) : null

/** Phần đã sửa trên máy chưa lưu */
export const supplementChanged = (rows: SupplementRow[], view: Pick<ContractTechnicalReviewView, 'supplement'>) =>
  JSON.stringify(supplementBody(rows)) !== JSON.stringify(supplementBody(supplementRows(view.supplement)))
