import type { ExcludedPanelView, OffSiteDisclosure, PackageDisclosureView, PanelAssetView } from '@/lib/api/types'
import { ApiError } from '../api/errors.ts'
import type { PanelSelection } from './rules.ts'

// Mua gói cho tấm pin đang được mang đi kiểm tra / sửa (backend eaea35b, mục 3). Backend công bố tình trạng từng tấm (câu `message`
// và token băm đúng nội dung đó); khách phải tự tích ô đồng ý, không chọn sẵn. Đổi lựa chọn hoặc backend báo bản công bố đã đổi thì
// bỏ đồng ý cũ và đọc lại. Thanh toán không bao giờ được coi là đã đồng ý. Chỉ import tương đối để chạy được bằng node --test

/** 409 của lệnh mua: `details` là bản công bố mới, phải cho khách đọc và đồng ý lại */
export const DISCLOSURE_CODES = new Set([
  'SERVICE_PACKAGE_DISCLOSURE_ACKNOWLEDGEMENT_REQUIRED',
  'SERVICE_PACKAGE_DISCLOSURE_CHANGED',
])

/** Các tấm đang ở ngoài công trình nằm trong lựa chọn */
export const offSiteSelected = (
  panels: readonly Pick<PanelAssetView, 'assetId' | 'offSite'>[],
  selection: PanelSelection,
) => panels.filter((p) => p.offSite && (selection[p.assetId] ?? 0) > 0)

const isDisclosure = (value: unknown): value is PackageDisclosureView =>
  Boolean(value) &&
  typeof value === 'object' &&
  Array.isArray((value as PackageDisclosureView).devices) &&
  typeof (value as PackageDisclosureView).acknowledgementStatement === 'string'

/** Bản công bố mới trong lỗi 409 của lệnh mua; null nếu không phải lỗi đó hoặc thiếu `details` */
export function disclosureFromError(error: unknown): PackageDisclosureView | null {
  if (!(error instanceof ApiError) || !error.code || !DISCLOSURE_CODES.has(error.code)) return null
  return isDisclosure(error.details) ? error.details : null
}

/** Cần khách tích đồng ý trước khi gửi đơn */
export const needsConsent = (d: PackageDisclosureView | null | undefined) =>
  Boolean(d?.acknowledgementRequired && d.disclosureToken)

/** Hai trường thêm vào đơn mua: chỉ gửi khi bản công bố cần đồng ý và khách đã tự tích */
export function disclosureFields(d: PackageDisclosureView | null | undefined, consent: boolean) {
  if (!d || !needsConsent(d) || !consent) return {}
  return { offSiteDisclosureToken: d.disclosureToken!, offSiteDisclosureAcknowledged: true as const }
}

export const disclosureErrorText = (code: string | null | undefined) =>
  code === 'SERVICE_PACKAGE_DISCLOSURE_CHANGED'
    ? 'Tình trạng thiết bị hoặc lựa chọn vừa thay đổi. Đọc lại thông báo bên dưới và xác nhận lại.'
    : 'Cần bạn đọc và xác nhận thông báo về thiết bị đang sửa chữa trước khi đặt mua.'

/**
 * Kỹ thuật viên đặt gói hộ khách mà có tấm đang ở ngoài công trình: kỹ thuật viên không xác nhận thay khách. Khách tự đọc và xác
 * nhận thông báo trên tài khoản của mình, rồi kỹ thuật viên bấm thử lại (backend dùng đúng lần xác nhận đó của khách)
 */
export const technicianDisclosureText = (code: string | null | undefined) =>
  code === 'SERVICE_PACKAGE_DISCLOSURE_CHANGED'
    ? 'Tình trạng thiết bị vừa thay đổi nên lần xác nhận trước của khách không còn dùng được. Khách cần đọc và xác nhận lại thông báo bên dưới trên tài khoản của mình; bạn không xác nhận thay khách được. Sau khi khách xác nhận, bấm Thử lại.'
    : 'Tấm pin đã chọn đang ở ngoài công trình. Khách cần tự đọc và xác nhận thông báo bên dưới trên tài khoản của mình; bạn không xác nhận thay khách được. Sau khi khách xác nhận, bấm Thử lại.'

const REPAIR_STATUSES: Record<string, string> = {
  AWAITING_PICKUP_ACKNOWLEDGEMENT: 'Chờ xác nhận phiếu nhận thiết bị',
  UNDER_REPAIR: 'Đang kiểm tra, sửa chữa',
  REPAIRED_AWAITING_RETURN: 'Đã sửa xong, chờ lắp lại',
}
export const offSiteStatusLabel = (code: string) => REPAIR_STATUSES[code] ?? 'Không xác định'

export const offSiteName = (d: Pick<OffSiteDisclosure, 'productName' | 'manufacturer' | 'model'>) =>
  d.productName?.trim() || [d.manufacturer, d.model].filter(Boolean).join(' ') || 'Tấm pin'

const EXCLUDED_REASONS: Record<string, string> = {
  NOT_REPAIRED: 'Không sửa được',
  REPLACEMENT_APPROVED: 'Đã duyệt thay thiết bị khác',
  NON_OPERATIONAL: 'Không còn hoạt động',
  PENDING_ACCEPTANCE: 'Thiết bị mới đang chờ nghiệm thu',
  REPLACED: 'Đã được thay',
}
export const excludedReasonLabel = (reason: string) => EXCLUDED_REASONS[reason] ?? 'Không xác định'

export const excludedPanelText = (p: Pick<ExcludedPanelView, 'serialNumber' | 'quantity' | 'reason'>) =>
  `${p.serialNumber ? `Tấm pin serial ${p.serialNumber}` : `Lô ${p.quantity} tấm`}: ${excludedReasonLabel(p.reason)}`
