import type { ContractTechnicalReviewView, TechnicalReviewStateView } from '@/lib/api/businessV3'
import type { Tone } from '@/lib/status'

// Duyệt kỹ thuật hợp đồng trước khi thu 30%: kỹ thuật viên bổ sung thông tin, gửi duyệt; quản lý duyệt hoặc trả về trên web.
// Không import giá trị qua "@/" để chạy được bằng node --test

const STATUSES: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Chưa gửi duyệt', tone: 'danger' },
  PENDING_REVIEW: { label: 'Chờ quản lý duyệt', tone: 'info' },
  APPROVED: { label: 'Quản lý đã duyệt', tone: 'success' },
  RETURNED: { label: 'Quản lý trả về', tone: 'danger' },
}
export const reviewStatus = (status: string | null) =>
  status === null
    ? { label: 'Không cần duyệt', tone: 'neutral' as Tone }
    : (STATUSES[status] ?? { label: status, tone: 'neutral' as Tone })

type Review = Pick<TechnicalReviewStateView, 'status' | 'approvalCurrent'>

/** Thu 30% được: quản lý đã duyệt đúng bản hiện tại, hoặc hợp đồng lập trước khi có bước duyệt (`status` null) */
export const reviewCleared = (review: Review | null | undefined) =>
  Boolean(review) && (review!.status === null || (review!.status === 'APPROVED' && review!.approvalCurrent))

/** Bước "Duyệt kỹ thuật" trong các bước tại công trình */
export function reviewStepText(review: Review & { reason: string | null }): { detail: string; done: boolean } {
  if (review.status === null) return { detail: 'Hợp đồng cũ, không qua bước duyệt kỹ thuật.', done: true }
  if (reviewCleared(review)) return { detail: 'Quản lý đã duyệt. Thu 30% được.', done: true }
  if (review.status === 'APPROVED')
    return { detail: 'Hợp đồng đã đổi sau khi duyệt. Gửi quản lý duyệt lại.', done: false }
  if (review.status === 'PENDING_REVIEW')
    return { detail: 'Đã gửi, chờ quản lý duyệt. Duyệt xong mới thu 30%.', done: false }
  if (review.status === 'RETURNED')
    return { detail: `Quản lý trả về${review.reason ? `: ${review.reason}` : ''}. Sửa rồi gửi lại.`, done: false }
  return { detail: 'Kiểm tra hợp đồng, bổ sung thông tin còn thiếu rồi gửi quản lý duyệt.', done: false }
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

export const supplementBody = (rows: SupplementRow[]) =>
  rows.length ? Object.fromEntries(rows.map((r) => [r.key.trim(), r.value.trim()])) : null

/** Phần đã sửa trên máy chưa lưu */
export const supplementChanged = (rows: SupplementRow[], view: Pick<ContractTechnicalReviewView, 'supplement'>) =>
  JSON.stringify(supplementBody(rows)) !== JSON.stringify(supplementBody(supplementRows(view.supplement)))
