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
  payments: { sequence: number; kind: string; amount: number }[]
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
  warranty: { ...schedule, items: c.warrantySchedule },
})

const DETAIL_LABELS: Record<string, string> = {
  customerName: 'Khách hàng',
  customerPhone: 'Điện thoại',
  customerEmail: 'Email',
  propertyName: 'Công trình',
  streetLine: 'Địa chỉ',
  district: 'Quận, huyện',
  province: 'Tỉnh, thành',
  identityDocument: 'Giấy tờ tuỳ thân',
  representative: 'Người đại diện',
  siteAccess: 'Lối vào công trình',
}
export const detailLabel = (key: string) => DETAIL_LABELS[key] ?? key

/** Bảng JSON lưu sẵn thành các dòng nhãn / chữ, giữ cả mục app chưa biết tên; bỏ mục trống */
export const detailRows = (value: unknown): { key: string; label: string; text: string }[] =>
  value && typeof value === 'object'
    ? Object.entries(value)
        .filter(([, v]) => v !== null && v !== '')
        .map(([key, v]) => ({
          key,
          label: detailLabel(key),
          text: typeof v === 'object' ? JSON.stringify(v) : String(v),
        }))
    : []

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
