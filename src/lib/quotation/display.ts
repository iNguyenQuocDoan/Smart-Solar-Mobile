import type { OnSiteDecision, QuotationLineView, QuotationView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatMoment, formatMoney } from '../format.ts'
import { productTypeLabel } from '../product.ts'
import type { Tone } from '../status.ts'
import { issuePackageProblems, quotationPackages, type QuotationStage } from './rules.ts'

// Nhãn, định dạng và câu lỗi của báo giá lắp đặt trên máy kỹ thuật viên. Port từ quotationDisplay.ts, bundledPackageDisplay.ts
// và common/quotation.ts của web. Chỉ import tương đối để chạy được bằng node --test

/** Nhãn của nhân viên: việc tiếp theo là của kỹ thuật viên hay của khách */
const STATUSES: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  ISSUED: { label: 'Đã chốt giá, chờ khách quyết định', tone: 'info' },
  ACCEPTED: { label: 'Khách đã đồng ý', tone: 'success' },
  REVISION_REQUESTED: { label: 'Khách muốn sửa', tone: 'warning' },
  SUPERSEDED: { label: 'Đã có bản mới', tone: 'neutral' },
  REJECTED: { label: 'Khách không đồng ý', tone: 'neutral' },
  CANCELLED: { label: 'Đã đóng', tone: 'neutral' },
}

/** Bản đang chờ khách mà biên bản khảo sát đã đổi hoặc đã quá hạn thì ghi điều đó thay cho trạng thái */
export function quotationStatusMeta(q: Pick<QuotationView, 'status' | 'isExpired' | 'surveyChanged'>) {
  if (q.status === 'ISSUED' && q.surveyChanged)
    return { label: 'Biên bản khảo sát đã đổi', tone: 'warning' as Tone }
  if (q.status === 'ISSUED' && q.isExpired) return { label: 'Hết hạn', tone: 'warning' as Tone }
  return STATUSES[q.status] ?? { label: q.status, tone: 'neutral' as Tone }
}

/** "QT-20261022-ABC234, bản 2" */
export const quotationTitle = (q: Pick<QuotationView, 'quoteNumber' | 'version'>) => `${q.quoteNumber}, bản ${q.version}`

export const formatQuotationMoney = (amount: number) => formatMoney(amount)

const quantityFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 })
export const formatQuantity = (quantity: number) => quantityFormat.format(quantity)

const percentFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
export const formatPercent = (value: number) => `${percentFormat.format(value)}%`

/** "02/12/2026": hạn hiệu lực là một ngày theo giờ Việt Nam */
export function formatValidUntil(iso: string | null | undefined) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

/** Loại sản phẩm của dòng giỏ: backend ghi mã loại ("SOLAR_PANEL") vào mô tả dòng */
export function lineTypeLabel(line: { description: string | null }) {
  const code = (line.description ?? '').trim().toUpperCase()
  if (!/^[A-Z_]+$/.test(code)) return null
  const label = productTypeLabel(code)
  return label === code ? null : label
}

/** Mô tả dòng để hiện; mã loại sản phẩm và mã kiểu "MATERIAL" của báo giá cũ không phải chữ cho người đọc */
export function lineDescription(line: { description: string | null }) {
  const text = line.description?.trim()
  if (!text || /^[A-Z_]+$/.test(text)) return null
  return text
}

/** "Tấm pin, Huawei, SUN2000-5KTL, mã INV-5K" */
export const lineIdentity = (line: Pick<QuotationLineView, 'brand' | 'model' | 'sku' | 'description'>) =>
  [lineTypeLabel(line), line.brand, line.model, line.sku && `mã ${line.sku}`].filter(Boolean).join(', ')

/** Loại hàng còn thiếu, đọc cho người */
export const expectedTypeLabel = (type: string) => productTypeLabel(type) ?? type

// ---------- Gói dịch vụ đi kèm ----------

const BUNDLED_KIND_LABELS: Record<string, string> = {
  MAINTENANCE: 'Gói bảo trì',
  DISASTER_PROTECTION: 'Gói bảo vệ thiên tai',
}
export const bundledKindLabel = (kind: string) => BUNDLED_KIND_LABELS[kind] ?? kind

const DISASTER_TYPES: Record<string, string> = { STORM: 'Bão', FLOOD: 'Lũ lụt', LIGHTNING: 'Sét' }

/** "12 tháng", "2 năm" */
export const formatDurationMonths = (months: number) => (months % 12 === 0 ? `${months / 12} năm` : `${months} tháng`)

type Benefits = {
  kind: string
  durationMonths: number
  visitMonths: number[]
  coveredDisasterTypes: string[]
  coveragePercent: number | null
  perIncidentLimit: number | null
  termLimit: number | null
}

/**
 * Quyền lợi của một gói trong một câu: thời hạn, lịch bảo trì / thiên tai được bảo vệ và hạn mức. Lượt bảo trì và hạn mức là của cả
 * kỳ, không nhân với số tấm pin
 */
export function packageBenefitText(p: Benefits) {
  const term = `thời hạn ${formatDurationMonths(p.durationMonths)}`
  if (p.kind === 'MAINTENANCE') {
    const months = [...p.visitMonths].sort((a, b) => a - b)
    return months.length > 0 ? `${term}, ${months.length} lượt bảo trì mỗi kỳ vào tháng ${months.join(', ')}` : term
  }
  const types = p.coveredDisasterTypes.map((t) => DISASTER_TYPES[t] ?? t).join(', ')
  return [
    term,
    types && `bảo vệ ${types.toLowerCase()}`,
    p.coveragePercent != null && `hỗ trợ ${formatPercent(p.coveragePercent)}`,
    p.perIncidentLimit != null && `tối đa ${formatMoney(p.perIncidentLimit)} mỗi sự cố`,
    p.termLimit != null && `${formatMoney(p.termLimit)} mỗi kỳ`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** Lý do chưa chọn / đổi gói được */
export function panelProblemText(problem: 'none' | 'fractional' | null) {
  if (problem === 'fractional')
    return 'Số lượng tấm pin phải là số nguyên để chọn gói dịch vụ. Sửa số lượng các dòng tấm pin.'
  if (problem === 'none') return 'Thêm tấm pin vào báo giá để chọn gói dịch vụ: giá gói tính theo số tấm pin.'
  return null
}

export const PACKAGE_TAX_NOTE = 'Giá gói = giá danh mục, không cộng thêm thuế báo giá.'

// ---------- Câu lỗi ----------

// Câu riêng cho giỏ báo giá của kỹ thuật viên, rõ hơn câu chung trong bảng lỗi
const CART_ERRORS: Record<string, string> = {
  QUOTATION_PRICE_MISSING:
    'Có sản phẩm chưa có giá trong danh mục nên chưa chốt được. Bỏ dòng đó hoặc nhờ quản trị cập nhật giá sản phẩm.',
  QUOTATION_PRODUCT_UNAVAILABLE: 'Sản phẩm này đã ngừng bán hoặc không bán bằng VND. Chọn sản phẩm khác.',
  QUOTATION_SURVEY_NOT_FOUND: 'Bạn không phải kỹ thuật viên đã khảo sát yêu cầu này nên không làm báo giá được.',
  QUOTATION_INVALID_LINE: 'Dòng hàng chưa hợp lệ: số lượng lớn hơn 0, tối đa 100.000, hoặc giỏ đã đủ 100 dòng.',
  QUOTATION_NOT_FOUND: 'Không tìm thấy báo giá, hoặc bạn không phải kỹ thuật viên đã khảo sát yêu cầu này.',
  QUOTATION_NO_ELIGIBLE_PANELS:
    'Báo giá cần có tấm pin hợp lệ để áp dụng gói dịch vụ. Muốn bỏ hết tấm pin thì bỏ các gói dịch vụ đi kèm trước.',
  QUOTATION_INVALID_PANEL_QUANTITY:
    'Số lượng tấm pin phải là số nguyên hợp lệ. Sửa số lượng các dòng tấm pin, hoặc bỏ gói dịch vụ đi kèm trước.',
  QUOTATION_SERVICE_PACKAGE_INACTIVE: 'Gói dịch vụ này không còn được cung cấp. Bỏ hoặc đổi sang gói khác.',
  QUOTATION_SERVICE_PACKAGE_INCOMPATIBLE: 'Gói dịch vụ không tương thích với báo giá. Chọn gói khác cùng loại.',
  QUOTATION_SERVICE_PACKAGE_NOT_FOUND: 'Không tìm thấy gói dịch vụ đã chọn. Đã tải lại, kiểm tra rồi thử lại.',
}

/** Câu lỗi của lệnh báo giá, kèm số giây phải chờ khi bị giới hạn số lần */
export function quotationErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return error.retryAfter
        ? `Bạn thao tác quá nhanh. Thử lại sau ${error.retryAfter} giây.`
        : 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.'
    return (error.code && (CART_ERRORS[error.code] ?? messageForCode(error.code))) || error.message
  }
  return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

const PACKAGE_PROBLEMS: Record<string, string> = {
  QUOTATION_SERVICE_PACKAGE_INACTIVE: 'gói đã ngừng bán',
  QUOTATION_SERVICE_PACKAGE_INCOMPATIBLE: 'gói không còn tính theo tấm pin hoặc không đúng loại',
  QUOTATION_SERVICE_PACKAGE_NOT_FOUND: 'gói không còn trong danh mục',
}

/** Loại gói bị chặn khi chốt báo giá, để tô đỏ đúng dòng gói */
export const blockedKindsOf = (error: unknown) =>
  error instanceof ApiError ? issuePackageProblems(error.details).map((p) => p.kind) : []

/** Câu lỗi của lệnh chốt báo giá: gói đi kèm chặn thì kể từng gói và việc phải làm */
export function issueErrorMessage(error: unknown, q: Pick<QuotationView, 'servicePackages'>) {
  const problems = error instanceof ApiError ? issuePackageProblems(error.details) : []
  if (problems.length === 0) return quotationErrorMessage(error)
  const list = problems
    .map((p) => {
      const name = quotationPackages(q).find((x) => x.packageId === p.packageId || x.kind === p.kind)?.packageName
      const what = (p.code && PACKAGE_PROBLEMS[p.code]) ?? 'gói không còn bán được'
      return `${bundledKindLabel(p.kind)}${name ? ` "${name}"` : ''}: ${what}`
    })
    .join('; ')
  return `Chưa chốt được báo giá vì gói dịch vụ đi kèm không còn bán được: ${list}. Bỏ hoặc đổi gói đó rồi chốt lại.`
}

// ---------- Ghi quyết định của khách ----------

export const DECISION_TEXT: Record<
  OnSiteDecision,
  { title: string; confirm: string; noteLabel: string; placeholder: string; done: string }
> = {
  AGREED: {
    title: 'Khách đồng ý báo giá?',
    confirm: 'Khách đồng ý',
    noteLabel: 'Ghi chú (không bắt buộc)',
    placeholder: 'Ví dụ: Khách đồng ý tại nhà, có mặt cả hai vợ chồng.',
    done: 'Đã ghi khách đồng ý.',
  },
  DECLINED: {
    title: 'Khách không đồng ý báo giá?',
    confirm: 'Ghi không đồng ý',
    noteLabel: 'Khách nói gì',
    placeholder: 'Ví dụ: Khách thấy giá cao hơn dự tính.',
    done: 'Đã ghi khách không đồng ý. Không phát sinh thanh toán.',
  },
  REVISION_NEEDED: {
    title: 'Khách muốn sửa báo giá?',
    confirm: 'Ghi muốn sửa',
    noteLabel: 'Khách muốn sửa gì',
    placeholder: 'Ví dụ: Khách muốn đổi sang inverter 3 pha.',
    done: 'Đã ghi khách muốn sửa. Lập bản sửa rồi chốt lại.',
  },
}

// ---------- Bước "Báo giá" trong các bước tại công trình ----------

/** Câu tình trạng và nhãn nút của bước báo giá; `action` null là không có gì để mở */
export function quotationStepText(stage: QuotationStage): { detail: string; action: string | null; done: boolean } {
  switch (stage.kind) {
    case 'not-feasible':
      return { detail: 'Biên bản kết luận không lắp được nên không lập báo giá.', action: null, done: false }
    case 'none':
      return {
        detail: 'Lập từ vật tư đã chốt trong biên bản.',
        action: stage.canCreate ? 'Lập báo giá' : 'Xem báo giá',
        done: false,
      }
    case 'draft':
      return {
        detail: stage.lines
          ? `Bản nháp, ${stage.lines} dòng. Chốt giá rồi trình bày cho khách.`
          : 'Bản nháp chưa có sản phẩm.',
        action: 'Mở báo giá',
        done: false,
      }
    case 'issued':
      return {
        detail: stage.surveyChanged
          ? 'Biên bản khảo sát đã được bổ sung sau khi chốt giá. Lập bản sửa.'
          : stage.expired
            ? 'Báo giá đã hết hạn. Lập bản sửa để lấy giá hiện tại.'
            : 'Đã chốt giá, chờ khách quyết định.',
        action: stage.agreeable ? 'Trình bày cho khách' : 'Mở báo giá',
        done: false,
      }
    case 'revision-requested':
      return { detail: 'Khách muốn sửa. Lập bản sửa rồi chốt lại.', action: 'Mở báo giá', done: false }
    case 'rejected':
      return { detail: 'Khách không đồng ý.', action: 'Xem báo giá', done: false }
    case 'accepted':
      return {
        detail: `Khách đồng ý${stage.acceptedAt ? ` lúc ${formatMoment(stage.acceptedAt)}` : ''}.`,
        action: 'Xem báo giá',
        done: true,
      }
  }
}
