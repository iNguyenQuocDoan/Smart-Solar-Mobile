import type {
  ApprovedConfigurationView,
  ContractTechnicalReviewView,
  ContractWarrantyScheduleView,
  SigningContentView,
  SurveyConclusionView,
} from '@/lib/api/businessV3'
import type { PreSurveyEstimate } from '@/lib/api/types'

// Nội dung hợp đồng để đọc: từ bản đã khoá để ký (signingContent) hoặc từ bản đang soạn. App chỉ xếp lại cho dễ đọc, không tính lại
// số nào, không lấy từ danh mục hôm nay. Không import giá trị qua "@/" để chạy được bằng node --test

export type ContractContentData = {
  company: SigningContentView['company']
  customer: unknown
  survey: SurveyConclusionView | null
  estimate: PreSurveyEstimate | null
  configuration: ApprovedConfigurationView | null
  totalAmount: number
  installationTotal: number | null
  servicePackagesTotal: number | null
  installationWarrantyMonths: number | null
  pricing: unknown
  payments: PaymentObligation[]
  /** Nội dung đã khoá để ký (signingContent), không phải bản đang soạn */
  frozen: boolean
  warranty: ContractWarrantyScheduleView
  terms: string | null
  supplement: unknown
}

const shared = (c: ContractTechnicalReviewView | SigningContentView) => ({
  customer: c.customer,
  survey: c.technicalSurvey,
  estimate: c.estimatedProduction,
  totalAmount: c.totalAmount,
  installationTotal: c.installationTotal,
  servicePackagesTotal: c.servicePackagesTotal,
  installationWarrantyMonths: c.installationWarrantyMonths,
  pricing: c.pricing,
  terms: c.terms,
  supplement: c.supplement,
})

export const contentOfReview = (c: ContractTechnicalReviewView): ContractContentData => ({
  ...shared(c),
  company: null,
  configuration: c.approvedConfiguration,
  payments: c.paymentTerms,
  frozen: false,
  warranty: c.warrantySchedule,
})

/** `schedule`: tình trạng bảng bảo hành backend đã kết luận; các dòng lấy đúng từ nội dung được ký */
export const contentOfSigning = (
  c: SigningContentView,
  schedule: ContractWarrantyScheduleView,
): ContractContentData => ({
  ...shared(c),
  company: c.company,
  configuration: c.configuration,
  payments: c.paymentObligations,
  frozen: true,
  warranty: { ...schedule, items: c.warrantySchedule },
})

// Nhãn tiếng Việt như PDF của backend (ContractPresentation.cs, eaea35b); khớp không phân biệt hoa thường, "_" hay "-"
const LABELS: Record<string, string> = {
  customerName: 'Họ và tên khách hàng',
  customerPhone: 'Số điện thoại khách hàng',
  customerEmail: 'Email khách hàng',
  propertyName: 'Tên công trình',
  province: 'Tỉnh/Thành phố',
  district: 'Quận/Huyện',
  ward: 'Phường/Xã',
  commune: 'Phường/Xã',
  streetLine: 'Số nhà, đường',
  address: 'Địa chỉ',
  representativeName: 'Người đại diện',
  representativeTitle: 'Chức vụ người đại diện',
  representativePosition: 'Chức vụ người đại diện',
  representativePhone: 'Số điện thoại người đại diện',
  representativeEmail: 'Email người đại diện',
  authorizationDocument: 'Giấy ủy quyền',
  authorizationNumber: 'Số giấy ủy quyền',
  identityDocumentType: 'Loại giấy tờ tùy thân',
  identityDocumentNumber: 'Số định danh cá nhân/CCCD',
  identityNumber: 'Số định danh cá nhân/CCCD',
  identityIssuedAt: 'Ngày cấp giấy tờ tùy thân',
  identityIssuedDate: 'Ngày cấp giấy tờ tùy thân',
  identityIssuedBy: 'Nơi cấp giấy tờ tùy thân',
  idNumber: 'Số định danh cá nhân/CCCD',
  citizenId: 'Số định danh cá nhân/CCCD',
  citizenIdNumber: 'Số định danh cá nhân/CCCD',
  passportNumber: 'Số hộ chiếu',
  dateOfBirth: 'Ngày sinh',
  birthDate: 'Ngày sinh',
  permanentAddress: 'Địa chỉ thường trú',
  taxCode: 'Mã số thuế',
  companyName: 'Tên doanh nghiệp',
  businessRegistrationNumber: 'Số đăng ký kinh doanh',
  contactName: 'Người liên hệ',
  contactPhone: 'Số điện thoại liên hệ',
  contactEmail: 'Email liên hệ',
  email: 'Email',
  phone: 'Số điện thoại',
  siteAccess: 'Lối vào công trình',
  siteAccessNotes: 'Ghi chú lối vào công trình',
  bankAccount: 'Số tài khoản ngân hàng',
  bankAccountNumber: 'Số tài khoản ngân hàng',
  bankAccountName: 'Chủ tài khoản ngân hàng',
  bankName: 'Ngân hàng',
  invoiceName: 'Tên xuất hóa đơn',
  invoiceAddress: 'Địa chỉ xuất hóa đơn',
  invoiceEmail: 'Email nhận hóa đơn',
  note: 'Ghi chú',
  notes: 'Ghi chú',
  // khoá app từng dùng cho hợp đồng soạn trước eaea35b
  identityDocument: 'Giấy tờ tùy thân',
  representative: 'Người đại diện',
}
const normalize = (key: string) => key.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
const NORMALIZED = new Map(Object.entries(LABELS).map(([key, label]) => [normalize(key), label]))
export const OTHER_DETAIL_LABEL = 'Thông tin bổ sung khác'
export const detailLabel = (key: string) => NORMALIZED.get(normalize(key)) ?? OTHER_DETAIL_LABEL

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Bảng JSON lưu sẵn thành các dòng nhãn / chữ; mục chưa có nhãn hiện là "Thông tin bổ sung khác"; bỏ mục trống và mã định danh nội bộ */
export const detailRows = (value: unknown): { key: string; label: string; text: string }[] =>
  value && typeof value === 'object'
    ? Object.entries(value)
        .filter(([, v]) => v !== null && v !== '' && !(typeof v === 'string' && UUID.test(v.trim())))
        .map(([key, v]) => ({
          key,
          label: detailLabel(key),
          text: typeof v === 'object' ? JSON.stringify(v) : String(v),
        }))
    : []

export type PaymentObligation = {
  sequence: number
  kind: string
  amount: number
  /** Nội dung ký từ eaea35b: AFTER_BOTH_SIGNATURES | WITHIN_HOURS_AFTER_ACCEPTANCE */
  dueRule?: string | null
  dueText?: string | null
}

export const LEGACY_PAYMENT_TIMING = 'Theo các điều khoản thanh toán trong phần điều khoản hợp đồng đã ký'
const DRAFT_PAYMENT_TIMING = 'Theo các điều khoản thanh toán trong phần điều khoản hợp đồng'

/** Thời điểm phải trả của một khoản: chữ backend ghi trong nội dung ký; nội dung khoá trước eaea35b không có thì dẫn về điều khoản */
export const paymentTiming = (p: PaymentObligation, frozen: boolean) =>
  p.dueText?.trim() ? p.dueText.trim() : frozen ? LEGACY_PAYMENT_TIMING : DRAFT_PAYMENT_TIMING

const KIND_LABELS: Record<string, string> = { DEPOSIT: 'Đặt cọc', BALANCE: 'Phần còn lại' }
export const paymentKindLabel = (p: PaymentObligation) => KIND_LABELS[p.kind] ?? `Khoản ${p.sequence}`

export type PricingLine = {
  lineNumber: number
  name: string
  unit?: string | null
  quantity: number
  unitPrice: number
  lineTotal: number
}
export type PricingPackage = {
  kind: string
  packageName: string
  unitPrice: number
  quantity: number
  totalAmount: number
  durationMonths: number
}
export type Pricing = {
  lines: PricingLine[]
  servicePackages: PricingPackage[]
  laborCost?: number | null
  transportCost?: number | null
  otherServiceCost?: number | null
  discountAmount?: number | null
  taxRatePercent?: number | null
  taxAmount?: number | null
}

/** Bảng giá chụp trong hợp đồng; hợp đồng cũ có thể thiếu từng phần */
export function pricingOf(value: unknown): Pricing {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Pricing>
  return {
    ...raw,
    lines: Array.isArray(raw.lines) ? raw.lines : [],
    servicePackages: Array.isArray(raw.servicePackages) ? raw.servicePackages : [],
  }
}

/** Khoá số định danh trong phần bổ sung (khoá chuẩn trước, rồi khoá cũ), như ContractCustomerIdentity của backend */
const IDENTITY_KEYS = ['identityNumber', 'identityDocumentNumber', 'idNumber', 'citizenId', 'citizenIdNumber']

/**
 * Bên mua trong bản xem trước: thông tin khách hàng của hợp đồng và đúng một dòng Số định danh cá nhân/CCCD lấy từ phần bổ sung. Như
 * PDF của backend 97b8329: không còn mục "Thông tin bổ sung" hay bảng "Người đại diện"; phần bổ sung vẫn nằm nguyên trong nội dung ký
 */
export function customerRows(customer: unknown, supplement: unknown) {
  const rows = detailRows(customer)
  if (rows.some((r) => IDENTITY_KEYS.some((k) => k.toLowerCase() === r.key.toLowerCase()))) return rows
  const entries = supplement && typeof supplement === 'object' ? Object.entries(supplement) : []
  for (const key of IDENTITY_KEYS) {
    const hit = entries.find(([k, v]) => k.toLowerCase() === key.toLowerCase() && typeof v === 'string' && v.trim())
    if (hit)
      return [...rows, { key: 'identityNumber', label: 'Số định danh cá nhân/CCCD', text: String(hit[1]).trim() }]
  }
  return rows
}

const SIGNATORY_TITLES: Record<string, string> = {
  'technical manager': 'Quản lý kỹ thuật',
  manager: 'Quản lý',
  director: 'Giám đốc',
  'general director': 'Tổng giám đốc',
  administrator: 'Quản trị viên',
}

/** Chức danh người ký của SmartSolar bằng tiếng Việt (ContractPresentation.SignatoryTitle); chức danh khác giữ nguyên như đã nhập */
export function signatoryTitleText(title: string | null | undefined) {
  const key = (title ?? '').trim().split(/\s+/).join(' ')
  if (!key) return 'Đại diện SmartSolar'
  return SIGNATORY_TITLES[key.toLowerCase()] ?? key
}

/**
 * Điều khoản thành các đoạn: dòng viết hoa toàn bộ (vd. "CĂN CỨ PHÁP LÝ") là tiêu đề; chữ giữ nguyên như backend gửi, không thêm
 * hay bớt câu nào
 */
export function termsBlocks(terms: string | null | undefined): { heading: boolean; text: string }[] {
  return (terms ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({ heading: /\p{L}/u.test(text) && text === text.toLocaleUpperCase('vi-VN'), text }))
}
