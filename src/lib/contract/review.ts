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

type ErrorLike = { code?: string | null; details?: unknown; fieldErrors?: unknown }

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
    case 'CONTRACT_CUSTOMER_IDENTITY_VALIDATION_FAILED': {
      // Backend gửi lỗi từng mục trong `details` (theo handoff) hoặc `fieldErrors`; đọc cả hai, không hiện số định danh
      const fields = {
        ...((e.fieldErrors && typeof e.fieldErrors === 'object' ? e.fieldErrors : {}) as object),
        ...details,
      } as Record<string, unknown>
      const parts: string[] = []
      if (fields.identityNumber) parts.push(`nhập ${IDENTITY_LABEL} gồm đúng 12 chữ số rồi lưu`)
      if (fields.customerName)
        parts.push('tài khoản của khách chưa có họ tên: khách cập nhật hồ sơ trong app của khách')
      return `Chưa gửi được cho khách: ${parts.length ? parts.join('; ') : `kiểm tra ${IDENTITY_LABEL} và họ tên khách`}. Sau đó bấm Gửi cho khách lại.`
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
// Backend nhận một bảng tên mục → chữ (thay cả bảng mỗi lần lưu), chỉ nhận mục hợp đồng còn thiếu. Từ backend 17bde5f: họ tên khách
// luôn lấy từ tài khoản (`customer.customerName`, chỉ đọc), không bao giờ gửi; thông tin định danh duy nhất nhập tay là
// `identityNumber` "Số định danh cá nhân/CCCD": đúng 12 chữ số, gửi dạng chuỗi để giữ số 0 đầu, bỏ khoảng trắng. Khoá cũ cùng nghĩa
// (identityDocumentNumber, idNumber, citizenId, citizenIdNumber) đọc như `identityNumber` và gửi lại dưới khoá này

export const SUPPLEMENT_MAX = 30
export const SUPPLEMENT_VALUE_MAX = 500
export const SUPPLEMENT_KEY_MAX = 50
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,49}$/
const FORBIDDEN = new Set(
  'price unitprice amount total totalamount discount tax quantity warranty warrantymonths terms'.split(' '),
)

/** Khoá số định danh và nhãn in trên hợp đồng (ContractCustomerIdentity của backend) */
export const IDENTITY_KEY = 'identityNumber'
export const IDENTITY_LABEL = 'Số định danh cá nhân/CCCD'
export const FULL_NAME_LABEL = 'Họ và tên khách hàng'
const IDENTITY_ALIASES = ['identityNumber', 'identityDocumentNumber', 'idNumber', 'citizenId', 'citizenIdNumber'].map(
  (k) => k.toLowerCase(),
)
/** Khoá sẽ thay họ tên của tài khoản: backend từ chối, ứng dụng không bao giờ gửi */
const NAME_KEYS = ['customerName', 'customerFullName', 'fullName', 'name'].map((k) => k.toLowerCase())

/**
 * Khoá thông tin doanh nghiệp: Smart Solar chỉ phục vụ khách cá nhân (B2C, backend 9b9a1c5), PUT …/supplement trả 400 VALIDATION_FAILED.
 * Bảng nháp còn khoá này thì ứng dụng bỏ khỏi ô nhập (lần lưu sau gửi cả bảng nên khoá mất; backend cũng tự bỏ lúc hoàn tất). Hợp đồng
 * đã ký không đổi
 */
const CORPORATE_KEYS = [
  'companyName',
  'businessName',
  'enterpriseName',
  'taxCode',
  'taxNumber',
  'businessRegistrationNumber',
  'representativeName',
  'representativeTitle',
  'representativePosition',
  'representativePhone',
  'representativeEmail',
].map((k) => k.toLowerCase())

export const isIdentityKey = (key: string) => IDENTITY_ALIASES.includes(key.trim().toLowerCase())
export const isCorporateKey = (key: string) => CORPORATE_KEYS.includes(key.trim().toLowerCase())
export const isNameKey = (key: string) => NAME_KEYS.includes(key.trim().toLowerCase())

export type SupplementRow = { key: string; value: string }

/**
 * Bảng đã lưu thành các dòng: số định danh (dưới bất kỳ khoá cũ nào) thành một dòng `identityNumber` duy nhất, bỏ khoá họ tên (họ tên
 * lấy từ tài khoản). Thứ tự các mục khác giữ nguyên
 */
export function supplementRows(supplement: unknown): SupplementRow[] {
  if (!supplement || typeof supplement !== 'object') return []
  const rows: SupplementRow[] = []
  let identity: string | null = null
  for (const [key, raw] of Object.entries(supplement)) {
    const value = typeof raw === 'string' ? raw : String(raw)
    if (isNameKey(key) || isCorporateKey(key)) continue
    if (isIdentityKey(key)) {
      // Khoá chuẩn ưu tiên, rồi tới khoá cũ (như backend đọc)
      if (identity === null || key === IDENTITY_KEY) identity = value
      continue
    }
    rows.push({ key, value })
  }
  return identity === null ? rows : [{ key: IDENTITY_KEY, value: identity }, ...rows]
}

/** Số định danh đang nhập (chữ gốc, chưa bỏ khoảng trắng) */
export const identityValue = (rows: readonly SupplementRow[]) => rows.find((r) => r.key === IDENTITY_KEY)?.value ?? ''

/** Đặt số định danh: một dòng `identityNumber` ở đầu bảng; chuỗi rỗng thì bỏ dòng */
export function withIdentity(rows: readonly SupplementRow[], value: string): SupplementRow[] {
  const others = rows.filter((r) => r.key !== IDENTITY_KEY)
  return value === '' ? others : [{ key: IDENTITY_KEY, value }, ...others]
}

/** Các mục khác ngoài số định danh (sửa / bỏ được như trước) */
export const otherRows = (rows: readonly SupplementRow[]) => rows.filter((r) => r.key !== IDENTITY_KEY)

/** Số định danh chuẩn: bỏ khoảng trắng, đúng 12 chữ số; null khi không hợp lệ */
export function normalizeIdentity(value: string | null | undefined): string | null {
  const digits = (value ?? '').replaceAll(' ', '').trim()
  return /^[0-9]{12}$/.test(digits) ? digits : null
}

/** Lỗi ô số định danh; `required` khi sắp gửi cho khách (backend bắt buộc lúc hoàn tất) */
export function identityError(value: string, required = false): string | null {
  if (!value.trim()) return required ? `Nhập ${IDENTITY_LABEL} (12 chữ số) trước khi gửi cho khách.` : null
  return normalizeIdentity(value) ? null : `${IDENTITY_LABEL} gồm đúng 12 chữ số.`
}

/** Lỗi đầu tiên, null khi lưu được. `customer`: phần khách hàng đã có trong hợp đồng, không ghi đè được */
export function supplementError(rows: SupplementRow[], customer: unknown): string | null {
  if (rows.length > SUPPLEMENT_MAX) return `Tối đa ${SUPPLEMENT_MAX} mục.`
  const identity = identityError(identityValue(rows))
  if (identity) return identity
  const known = new Set(
    Object.entries((customer && typeof customer === 'object' ? customer : {}) as Record<string, unknown>)
      .filter(([, value]) => value != null)
      .map(([key]) => key.toLowerCase()),
  )
  const seen = new Set<string>()
  for (const row of otherRows(rows)) {
    const key = row.key.trim()
    if (!KEY_PATTERN.test(key)) return `Tên mục "${key}" chỉ gồm chữ không dấu, số, dấu _ và bắt đầu bằng chữ.`
    if (seen.has(key)) return `Mục "${key}" bị trùng.`
    seen.add(key)
    if (isNameKey(key)) return 'Họ tên khách lấy từ tài khoản của khách, không ghi ở đây.'
    if (isIdentityKey(key)) return `Chỉ ghi ${IDENTITY_LABEL} một lần.`
    if (isCorporateKey(key)) return 'Smart Solar chỉ ký với khách cá nhân: không ghi thông tin doanh nghiệp.'
    if (known.has(key.toLowerCase())) return `Hợp đồng đã có "${key}" nên không ghi lại được.`
    if (FORBIDDEN.has(key.replaceAll('_', '').toLowerCase()))
      return `Không ghi "${key}" ở đây được: giá, số lượng, bảo hành lấy từ báo giá và chính sách.`
    const value = row.value.trim()
    if (!value) return `Ghi nội dung cho mục "${key}", hoặc bỏ mục này.`
    if (value.length > SUPPLEMENT_VALUE_MAX) return `Mục "${key}" tối đa ${SUPPLEMENT_VALUE_MAX} ký tự.`
  }
  return null
}

/** Họ tên khách trong hợp đồng (`customer.customerName`, lấy từ tài khoản), chỉ để hiện; trống khi không có */
export function customerFullName(customer: unknown) {
  const name = customer && typeof customer === 'object' ? (customer as Record<string, unknown>).customerName : null
  return typeof name === 'string' ? name.trim() : ''
}

/**
 * Bảng gửi đi (thay cả bảng đã lưu): số định danh luôn gửi lại dưới `identityNumber` (bỏ khoảng trắng, dạng chuỗi), không bao giờ
 * kèm họ tên
 */
export function supplementBody(rows: SupplementRow[]) {
  const entries = rows
    .filter((r) => !isNameKey(r.key) && !isCorporateKey(r.key))
    .map((r) => [r.key.trim(), r.key === IDENTITY_KEY ? r.value.replaceAll(' ', '').trim() : r.value.trim()] as const)
    .filter(([key, value]) => key !== IDENTITY_KEY || value !== '')
  return entries.length ? Object.fromEntries(entries) : null
}

/** Phần đã sửa trên máy chưa lưu */
export const supplementChanged = (rows: SupplementRow[], view: Pick<ContractTechnicalReviewView, 'supplement'>) =>
  JSON.stringify(supplementBody(rows)) !== JSON.stringify(supplementBody(supplementRows(view.supplement)))
