import type {
  CoverageAllocationView,
  CustomerPaymentAttemptView,
  InstalledAsset,
  PackageSubscriptionView,
  PanelAssetView,
} from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatMoment, formatMoney, shortCode } from '../format.ts'
import { bundledKindLabel, formatDurationMonths, formatPercent } from '../quotation/display.ts'
import type { Tone } from '../status.ts'
import {
  DISASTER_KIND,
  MAINTENANCE_KIND,
  WARRANTY_EXTENSION_KIND,
  isExtendablePanel,
  panelHeld,
  warrantyTermState,
  type PurchaseBlock,
  type SellableKind,
} from './rules.ts'

// Nhãn và câu của gói bảo vệ thiên tai mua riêng. Port từ common/afterSales.ts, common/servicePackages.ts, afterSalesDisplay.ts,
// servicePackageDisplay.ts, SubscriptionList.tsx và PaymentDialog.tsx của web. Chỉ import tương đối để chạy được bằng node --test

export { bundledKindLabel, formatDurationMonths }

/** Tên chung của luồng 4 */
export const DISASTER_LABEL = 'Gói bảo vệ thiên tai'
export const WARRANTY_EXTENSION_LABEL = 'Gia hạn bảo hành'

/** Hai nhóm gói khách mua được: tên nhóm, câu giới thiệu, câu khi chưa có gói đang bán */
export const KIND_CATEGORIES: Record<SellableKind, { label: string; intro: string; empty: string }> = {
  [DISASTER_KIND]: {
    label: 'Bảo vệ thiên tai',
    intro:
      'Hỗ trợ chi phí sửa chữa tấm pin khi bão, lũ, sét; không hỗ trợ mua thiết bị mới thay thế. Mua theo từng tấm pin sau khi công trình đã bàn giao.',
    empty: 'Chưa có gói bảo vệ thiên tai đang bán',
  },
  [WARRANTY_EXTENSION_KIND]: {
    label: WARRANTY_EXTENSION_LABEL,
    intro:
      'Kéo dài bảo hành của nhà sản xuất cho một tấm pin có serial còn bảo hành. Kỳ gia hạn bắt đầu khi bảo hành của nhà sản xuất kết thúc.',
    empty: 'Chưa có gói gia hạn bảo hành đang bán',
  },
}

const DISASTER_TYPES: Record<string, string> = { STORM: 'Bão', FLOOD: 'Lũ lụt', LIGHTNING: 'Sét' }

/** "Bão, Lũ lụt, Sét"; mã lạ in nguyên mã */
export const disasterTypesLabel = (types: readonly string[]) =>
  types.length > 0 ? types.map((t) => DISASTER_TYPES[t] ?? t).join(', ') : '—'

/** "700.000 ₫/tấm pin", "2.000.000 ₫/hệ thống" */
export function unitPriceText(amount: number | null | undefined, unit: string | null | undefined) {
  if (amount == null) return '—'
  return `${formatMoney(amount)}${unit === 'PER_PANEL' ? '/tấm pin' : '/hệ thống'}`
}

const percentText = (value: number | null | undefined) => (value == null ? '—' : formatPercent(value))
const limitText = (value: number | null | undefined) => (value == null ? 'không giới hạn' : formatMoney(value))

type Benefits = {
  kind: string
  durationMonths: number
  visitMonths: number[]
  coveredDisasterTypes: string[]
  coveragePercent: number | null
  perIncidentLimit: number | null
  termLimit: number | null
}

/** Quyền lợi của một gói (danh mục hoặc bản chụp lúc mua). Hạn mức là của cả kỳ, không nhân với số tấm pin */
export function benefitFacts(p: Benefits): { label: string; value: string }[] {
  const term = { label: 'Thời hạn', value: formatDurationMonths(p.durationMonths) }
  if (p.kind === WARRANTY_EXTENSION_KIND)
    return [
      { label: 'Thời hạn gia hạn', value: formatDurationMonths(p.durationMonths) },
      { label: 'Bắt đầu', value: 'Khi bảo hành của nhà sản xuất của tấm pin kết thúc' },
      { label: 'Áp dụng', value: 'Một tấm pin có serial, còn bảo hành của nhà sản xuất, mỗi đơn' },
    ]
  if (p.kind === MAINTENANCE_KIND) {
    const months = [...p.visitMonths].sort((a, b) => a - b)
    return [
      term,
      {
        label: 'Lịch bảo trì',
        value: months.length > 0 ? `${months.length} lượt mỗi kỳ, vào tháng ${months.join(', ')}` : '—',
      },
    ]
  }
  return [
    term,
    { label: 'Thiên tai', value: disasterTypesLabel(p.coveredDisasterTypes) },
    { label: 'Tỷ lệ hỗ trợ', value: `${percentText(p.coveragePercent)} chi phí sửa chữa được duyệt` },
    { label: 'Mỗi sự cố', value: `tối đa ${limitText(p.perIncidentLimit)}` },
    { label: 'Mỗi kỳ', value: `tối đa ${limitText(p.termLimit)}` },
    { label: 'Không hỗ trợ', value: DISASTER_EXCLUSION },
  ]
}

/**
 * Gói bảo vệ thiên tai chỉ hỗ trợ chi phí sửa chữa đủ điều kiện (9bff5a9); không bao giờ là tiền mua thiết bị mới. Câu cố định, không tự tính
 * khoản hỗ trợ. Mô tả và điều khoản của gói vẫn hiện đúng như backend trả (đã kèm câu loại trừ)
 */
export const DISASTER_EXCLUSION = 'Chi phí mua thiết bị mới để thay thế thiết bị hư'

// ---------- Tấm pin ----------

/** "JA Solar JAM72, S/N 12345, vị trí A-01"; lô: "JA Solar JAM72, lô 10 tấm, không ghi serial" */
export function panelLabel(
  p: Pick<PanelAssetView, 'manufacturer' | 'model' | 'serialNumber' | 'isLot' | 'quantity' | 'positionCode'>,
) {
  const name = [p.manufacturer, p.model].filter(Boolean).join(' ') || 'Tấm pin'
  const identity = p.isLot || !p.serialNumber ? `lô ${p.quantity} tấm, không ghi serial` : `S/N ${p.serialNumber}`
  return [name, identity, p.positionCode && `vị trí ${p.positionCode}`].filter(Boolean).join(', ')
}

/** Tấm pin được một kỳ PANEL bảo vệ */
export function coveredPanelLabel(a: CoverageAllocationView) {
  const name = [a.manufacturer, a.model].filter(Boolean).join(' ') || 'Tấm pin'
  const identity = a.isLot || !a.serialNumber ? `${a.unitCount} tấm của lô` : `S/N ${a.serialNumber}`
  return `${name}, ${identity}`
}

/** Tình trạng một dòng tấm pin khi chọn mua */
export function panelStatusText(p: Pick<PanelAssetView, 'isLot' | 'quantity'>, available: number, held: number) {
  if (available === 0) return held > 0 ? 'Đã có gói loại này' : 'Không mua thêm được'
  if (p.isLot) return `Còn ${available}/${p.quantity} tấm mua được${held > 0 ? `, ${held} tấm đã có gói` : ''}`
  return 'Chưa có gói loại này'
}

/** Tình trạng một tấm khi chọn gia hạn bảo hành (theo số backend trả, không tự đoán hạn bảo hành) */
export function extendPanelStatusText(
  p: Pick<PanelAssetView, 'isLot' | 'serialNumber' | 'quantity' | 'coverage'>,
): string {
  if (isExtendablePanel(p)) return 'Còn bảo hành của nhà sản xuất, gia hạn được'
  if (p.isLot || !p.serialNumber) return 'Lô không ghi serial, không gia hạn bảo hành được'
  if (panelHeld(p, WARRANTY_EXTENSION_KIND) > 0) return 'Đã gia hạn hoặc đang có đơn gia hạn chờ thanh toán'
  return 'Không gia hạn được: không còn bảo hành của nhà sản xuất'
}

/** Hạn bảo hành của nhà sản xuất của một tấm, theo sổ thiết bị đã lắp; chưa ghi thì nói chưa có */
export function manufacturerWarrantyText(asset: Pick<InstalledAsset, 'warrantyEndsAt'> | null | undefined) {
  return asset?.warrantyEndsAt
    ? `Bảo hành nhà sản xuất đến ${formatMoment(asset.warrantyEndsAt)}`
    : 'Chưa đọc được hạn bảo hành của nhà sản xuất'
}

/**
 * Lý do backend chặn mua một loại gói (`kinds[].blocker`, câu tiếng Anh) đổi sang câu cho khách. Bảo vệ thiên tai cho cả hợp đồng
 * có thêm hai lý do: số tấm đã ghi nhiều hơn hợp đồng (chờ nhân viên đối soát) và hợp đồng đã có một phần tấm được kỳ khác bảo vệ.
 * Câu lạ thì nói chung là đang tạm chặn, không đoán thêm
 */
export function kindBlockerText(blocker: string | null | undefined, kind: string) {
  const label = bundledKindLabel(kind).toLowerCase()
  const text = blocker ?? ''
  if (/must reconcile/i.test(text))
    return `Số tấm pin đã ghi nhận nhiều hơn số tấm trong hợp đồng. Smart Solar cần đối soát thiết bị trước khi bán ${label}.`
  if (/already covered by another disaster term/i.test(text))
    return `Một phần tấm pin của hợp đồng đang có ${label} khác. ${label.charAt(0).toUpperCase()}${label.slice(1)} bảo vệ cả hợp đồng: gia hạn kỳ đang có cho cả hợp đồng, hoặc mua khi kỳ đó hết.`
  if (/installation-wide/i.test(text)) return `Công trình đang có ${label} áp dụng cho toàn bộ hệ thống.`
  if (/not provisioned/i.test(text))
    return `${label.charAt(0).toUpperCase()}${label.slice(1)} đi kèm hợp đồng đang chờ đối soát.`
  return `Chưa mua thêm được ${label} cho công trình này lúc này.`
}

/** Câu cho việc chưa mua được gói (cờ backend trả, xem rules.purchaseBlock); `blocker` là lý do backend khi bị chặn theo loại */
export function purchaseBlockText(block: PurchaseBlock, kind: string, blocker?: string | null) {
  const label = bundledKindLabel(kind).toLowerCase()
  switch (block) {
    case 'not-paid':
      return 'Hợp đồng lắp đặt cần được thanh toán đủ trước khi mua gói theo tấm pin.'
    case 'not-handed-over':
      return 'Hệ thống chưa hoàn tất bàn giao. Gói theo tấm pin mua sau khi công trình đã bàn giao.'
    case 'cancelled':
      return 'Công trình đã huỷ nên không mua gói được.'
    case 'no-panels':
      return 'Công trình chưa có tấm pin nào đang hoạt động trong sổ thiết bị đã lắp.'
    case 'kind-blocked':
      return kindBlockerText(blocker, kind)
    case 'sold-out':
      return kind === WARRANTY_EXTENSION_KIND
        ? 'Không còn tấm pin nào gia hạn bảo hành được: tấm cần có serial, còn bảo hành của nhà sản xuất và chưa được gia hạn.'
        : `Mọi tấm pin của công trình đã có ${label} trong thời gian này. Gia hạn kỳ đang có ở Gói của tôi.`
  }
}

// ---------- Hợp đồng ----------

const CONTRACT_STATUSES: Record<string, string> = {
  DRAFT: 'bản nháp',
  ISSUED: 'đang chuẩn bị',
  AWAITING_SIGNATURE: 'chờ bạn ký',
  UNDER_REVIEW: 'đang kiểm tra bản ký',
  SIGNATURE_REJECTED: 'cần ký lại',
  SIGNED: 'chờ thanh toán',
  PAID: 'đã thanh toán',
  SUPERSEDED: 'đã có bản mới',
  DISCARDED: 'đã huỷ',
}

export const contractOptionLabel = (c: { contractNumber: string; status: string }) =>
  `Hợp đồng ${c.contractNumber} (${CONTRACT_STATUSES[c.status] ?? c.status})`

/** Số hợp đồng; chưa đọc được thì mã ngắn */
export const contractNumberOf = (numbers: ReadonlyMap<string, string>, contractId: string) =>
  numbers.get(contractId) ?? shortCode(contractId)

// ---------- Gói đã mua ----------

// Đỏ chỉ cho việc khách phải làm (thanh toán đơn đang chờ)
const SUBSCRIPTION_STATUSES: Record<string, { label: string; tone: Tone }> = {
  AWAITING_PAYMENT: { label: 'Chờ thanh toán', tone: 'danger' },
  CHECKOUT_EXPIRED: { label: 'Hết hạn thanh toán', tone: 'neutral' },
  PAID: { label: 'Đã thanh toán, chờ bắt đầu', tone: 'info' },
  ACTIVE: { label: 'Đang hiệu lực', tone: 'success' },
  EXPIRED: { label: 'Đã hết hạn', tone: 'neutral' },
  CANCELLATION_REQUESTED: { label: 'Chờ duyệt huỷ', tone: 'info' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
}

export const subscriptionStatusMeta = (status: string) =>
  SUBSCRIPTION_STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }

const WARRANTY_TERM_STATES: Partial<Record<ReturnType<typeof warrantyTermState>, { label: string; tone: Tone }>> = {
  'paid-not-effective': { label: 'Đã thanh toán, chưa hiệu lực', tone: 'info' },
  effective: { label: 'Đang hiệu lực', tone: 'success' },
  ended: { label: 'Hết hiệu lực', tone: 'neutral' },
}

/** Trạng thái hiện của một kỳ: gia hạn bảo hành theo ngày backend ghi (rules.warrantyTermState), loại khác theo trạng thái */
export function subscriptionMeta(
  s: Pick<PackageSubscriptionView, 'kind' | 'status' | 'startsAt' | 'endsAt'>,
  now = Date.now(),
) {
  if (s.kind === WARRANTY_EXTENSION_KIND) {
    const meta = WARRANTY_TERM_STATES[warrantyTermState(s, now)]
    if (meta) return meta
  }
  return subscriptionStatusMeta(s.status)
}

const ENTITLEMENT_STATES: Record<string, { label: string; tone: Tone }> = {
  PENDING_PAYMENT: { label: 'Chờ thanh toán', tone: 'warning' },
  NOT_YET_EFFECTIVE: { label: 'Đã mua, chưa hiệu lực', tone: 'info' },
  WAITING_PERIOD: { label: 'Trong thời gian chờ', tone: 'info' },
  ACTIVE: { label: 'Đang hiệu lực', tone: 'success' },
  EXPIRED: { label: 'Hết hạn', tone: 'neutral' },
  INACTIVE: { label: 'Không hiệu lực', tone: 'neutral' },
}

/**
 * Gói có đang bảo vệ không, theo `entitlementState` backend tính (9b9a1c5); chỉ ACTIVE là đang hiệu lực. Thời gian chờ ghi kèm ngày hết
 * chờ. Máy chủ cũ không gửi thì theo trạng thái của kỳ
 */
export function entitlementStateMeta(
  s: Pick<
    PackageSubscriptionView,
    'kind' | 'status' | 'startsAt' | 'endsAt' | 'entitlementState' | 'waitingPeriodEndsAt'
  >,
  now = Date.now(),
): { label: string; tone: Tone } {
  const meta = s.entitlementState ? ENTITLEMENT_STATES[s.entitlementState] : undefined
  if (!meta) return subscriptionMeta(s, now)
  if (s.entitlementState === 'WAITING_PERIOD' && s.waitingPeriodEndsAt)
    return { ...meta, label: `Trong thời gian chờ đến ${formatMoment(s.waitingPeriodEndsAt)}` }
  return meta
}

/** Tên loại gói đã mua */
export const purchasedKindLabel = (kind: string) =>
  kind === WARRANTY_EXTENSION_KIND
    ? WARRANTY_EXTENSION_LABEL
    : kind === DISASTER_KIND
      ? DISASTER_LABEL
      : kind === MAINTENANCE_KIND
        ? 'Bảo trì định kỳ (đã ngừng)'
        : kind

const range = (s: Pick<PackageSubscriptionView, 'startsAt' | 'endsAt'>) =>
  `${formatMoment(s.startsAt)} đến ${formatMoment(s.endsAt)}`

/** Câu kỳ gia hạn bảo hành: tách bảo hành của nhà sản xuất (tới ngày bắt đầu) và phần đã mua (từ ngày bắt đầu tới ngày kết thúc) */
function warrantyTermText(s: PackageSubscriptionView, now: number) {
  const state = warrantyTermState(s, now)
  if (state === 'paid-not-effective')
    return s.startsAt
      ? `Đã thanh toán. Bảo hành của nhà sản xuất còn tới ${formatMoment(s.startsAt)}; phần gia hạn có hiệu lực ${range(s)}.`
      : 'Đã thanh toán. Phần gia hạn chưa có ngày bắt đầu.'
  if (state === 'effective') return `Phần gia hạn đang hiệu lực ${range(s)}. Bảo hành của nhà sản xuất đã kết thúc.`
  if (state === 'ended') return `Phần gia hạn đã hết hiệu lực (${range(s)}).`
  return null
}

/** Một câu về kỳ của gói, chỉ dùng ngày backend đã ghi; chưa có ngày thì nói điều kiện còn thiếu */
export function termText(s: PackageSubscriptionView, now = Date.now()) {
  if (s.kind === WARRANTY_EXTENSION_KIND) {
    const text = warrantyTermText(s, now)
    if (text) return text
  }
  switch (s.status) {
    case 'AWAITING_PAYMENT':
      return `Trả qua PayOS trước ${formatMoment(s.checkoutExpiresAt)}. Đã chọn tiền mặt thì kỹ thuật viên sẽ xác nhận khi nhận tiền.`
    case 'CHECKOUT_EXPIRED':
      return 'Link thanh toán đã hết hạn. Mua lại nếu bạn vẫn cần gói.'
    case 'PAID':
      // Đã trả nhưng kỳ chưa bắt đầu: không coi là đang hiệu lực. Ngày là của backend
      return s.startsAt
        ? `Kỳ ${range(s)}, nối tiếp kỳ đang hiệu lực.`
        : 'Kỳ của gói bắt đầu khi công trình được bàn giao.'
    case 'ACTIVE':
      return s.kind === MAINTENANCE_KIND
        ? `Kỳ ${range(s)}.`
        : `Kỳ ${range(s)}. Bảo vệ từ ${formatMoment(s.coverageStartsAt)}.`
    case 'CANCELLATION_REQUESTED':
      return `Đã gửi yêu cầu huỷ lúc ${formatMoment(s.cancellationRequestedAt)}, chờ quản lý duyệt.`
    case 'EXPIRED':
      return `Kỳ ${range(s)}.`
    default:
      return null
  }
}

/** Quyền lợi đã chụp lúc mua, một câu */
export function benefitText(s: PackageSubscriptionView) {
  if (s.kind === MAINTENANCE_KIND) {
    const months = [...s.visitMonths].sort((a, b) => a - b)
    // Lịch sử của gói bảo trì định kỳ đã ngừng: không còn lượt, không đặt lịch được
    return `${months.length} lượt bảo trì mỗi kỳ${months.length > 0 ? `, vào tháng ${months.join(', ')}` : ''}. Gói đã ngừng, chỉ còn để xem.`
  }
  if (s.kind === WARRANTY_EXTENSION_KIND)
    return `Gia hạn bảo hành của nhà sản xuất ${formatDurationMonths(s.durationMonths)} cho một tấm pin, nối tiếp bảo hành của nhà sản xuất.`
  const parts = [`Hỗ trợ ${percentText(s.coveragePercent)} chi phí sửa chữa được duyệt`]
  if (s.perIncidentLimit != null) parts.push(`tối đa ${formatMoney(s.perIncidentLimit)} mỗi sự cố`)
  if (s.termLimit != null) parts.push(`${formatMoney(s.termLimit)} mỗi kỳ`)
  return `${parts.join(', ')}. ${disasterTypesLabel(s.coveredDisasterTypes)}. Không hỗ trợ chi phí mua thiết bị mới thay thế.`
}

/** Gói đến từ đâu: đi kèm hợp đồng lắp đặt, gia hạn kỳ trước, hay mua riêng */
export function originText(s: Pick<PackageSubscriptionView, 'contractServicePackageId' | 'renewsSubscriptionId'>) {
  if (s.contractServicePackageId) return 'đi kèm hợp đồng lắp đặt'
  if (s.renewsSubscriptionId) return 'gia hạn kỳ trước'
  return 'mua riêng'
}

/** Kỳ PANEL chỉ bảo vệ các tấm được phân bổ; kỳ cũ bảo vệ cả công trình */
export function scopeText(
  s: Pick<PackageSubscriptionView, 'coverageScope' | 'coveredUnits' | 'coveredPanels' | 'unitPrice'> & {
    kind?: string
  },
) {
  if (s.coverageScope !== 'PANEL') return 'Áp dụng cho toàn bộ công trình.'
  const units = s.coveredUnits ?? (s.coveredPanels ?? []).reduce((sum, a) => sum + a.unitCount, 0)
  const verb = s.kind === WARRANTY_EXTENSION_KIND ? 'Gia hạn bảo hành' : 'Bảo vệ'
  return `${verb} ${units} tấm pin, đơn giá ${unitPriceText(s.unitPrice, 'PER_PANEL')}.`
}

/** Hạn mức kỳ còn lại của gói đang hiệu lực; null khi không áp dụng */
export function supportText(s: PackageSubscriptionView) {
  if (s.status !== 'ACTIVE' || s.supportAvailable == null) return null
  const reserved = s.supportReserved > 0 ? `, đang giữ ${formatMoney(s.supportReserved)} cho báo giá sửa chữa` : ''
  return `Hạn mức kỳ còn ${formatMoney(s.supportAvailable)}${reserved}.`
}

// ---------- Thanh toán ----------

const PAYMENT_STATUSES: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ thanh toán', tone: 'danger' },
  PROCESSING: { label: 'PayOS đang xử lý', tone: 'info' },
  PAID: { label: 'PayOS đã xác nhận nhận tiền', tone: 'success' },
  CANCELLED: { label: 'Link đã huỷ', tone: 'neutral' },
  EXPIRED: { label: 'Link đã hết hạn', tone: 'neutral' },
  FAILED: { label: 'Không tạo được link', tone: 'neutral' },
  // REFUND_REQUIRED chỉ còn ở dữ liệu cũ: hiện như REVIEW_REQUIRED, không hứa hoàn tiền
  REVIEW_REQUIRED: { label: 'Đã nhận tiền, đang đối soát', tone: 'warning' },
  REFUND_REQUIRED: { label: 'Đã nhận tiền, đang đối soát', tone: 'warning' },
}

/** Lần trả tiền mặt: chỉ thành đã trả khi kỹ thuật viên của công trình xác nhận đã nhận tiền */
const CASH_STATUSES: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ kỹ thuật viên xác nhận nhận tiền', tone: 'info' },
  PAID: { label: 'Kỹ thuật viên đã xác nhận nhận tiền', tone: 'success' },
  CANCELLED: { label: 'Đã bỏ chọn tiền mặt', tone: 'neutral' },
}

export function paymentStatusMeta(status: string, method?: string | null) {
  if (method === 'CASH' && CASH_STATUSES[status]) return CASH_STATUSES[status]
  return PAYMENT_STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }
}

/** Câu kết quả của lần thanh toán đã xong theo trạng thái backend; null khi còn đang chờ */
export function paymentOutcome(
  attempt: Pick<CustomerPaymentAttemptView, 'status' | 'method'>,
): { tone: 'success' | 'warning' | 'danger' | 'muted'; text: string } | null {
  const cash = attempt.method === 'CASH'
  switch (attempt.status) {
    case 'PAID':
      return {
        tone: 'success',
        text: `${cash ? 'Kỹ thuật viên đã xác nhận nhận tiền mặt.' : 'PayOS đã xác nhận nhận tiền.'} Gói của bạn đã được ghi nhận.`,
      }
    case 'FAILED':
      return { tone: 'danger', text: 'Không tạo được link thanh toán cho đơn này. Huỷ đơn ở Gói của tôi rồi mua lại.' }
    case 'CANCELLED':
    case 'EXPIRED':
      return {
        tone: 'muted',
        text: `${cash ? 'Lần trả tiền mặt này đã huỷ.' : 'Link này không còn dùng được.'} Nếu vẫn cần gói, mua lại ở Gói đang bán.`,
      }
    case 'REVIEW_REQUIRED':
    case 'REFUND_REQUIRED':
      // Tiền chưa được áp vào gói (ví dụ bộ tấm đổi giữa lúc tạo đơn và lúc trả): gói chưa có hiệu lực
      return {
        tone: 'warning',
        text: 'SmartSolar đã nhận khoản tiền, đang được đối soát. Gói chưa có hiệu lực cho tới khi đối soát xong.',
      }
    default:
      return null
  }
}

// ---------- Lỗi ----------

// Câu riêng của luồng mua gói, rõ hơn câu chung trong bảng lỗi
const PACKAGE_ERRORS: Record<string, string> = {
  SERVICE_PACKAGE_NOT_FOUND: 'Không tìm thấy gói này. Danh sách gói đã được tải lại.',
  SERVICE_PACKAGE_INACTIVE: 'Gói này đã ngừng bán. Danh sách gói đã được tải lại.',
  SERVICE_SUBSCRIPTION_NOT_FOUND: 'Không tìm thấy gói đã mua.',
  SERVICE_SUBSCRIPTION_OVERLAP:
    'Tấm pin đã có hoặc đang được giữ chỗ bởi gói cùng loại trong thời gian tương ứng, hoặc bộ tấm pin vừa thay đổi. Thông tin tấm pin đã được tải lại.',
  SERVICE_PANEL_SELECTION_VALIDATION_FAILED:
    'Bộ tấm pin của công trình vừa thay đổi hoặc không còn tấm đủ điều kiện. Thông tin tấm pin đã được tải lại, kiểm tra rồi đặt lại.',
  SERVICE_PACKAGE_PRICING_UNIT_VALIDATION_FAILED:
    'Gói tính theo tấm và gói cho cả công trình phải mua riêng. Kiểm tra lại gói và số tấm.',
  AFTER_SALES_NOT_HANDED_OVER: 'Hệ thống chưa hoàn tất bàn giao.',
  AFTER_SALES_INVALID_STATE:
    'Trạng thái hiện tại không cho phép thao tác này: hợp đồng chưa thanh toán đủ, số tấm pin cần Smart Solar đối soát, hoặc kỳ gia hạn không còn hiệu lực.',
  AFTER_SALES_PROJECT_NOT_FOUND: 'Không tìm thấy hợp đồng này trong tài khoản của bạn.',
  AFTER_SALES_PAID_CANCELLATION_UNSUPPORTED:
    'Gói đã thanh toán không huỷ được trên ứng dụng. Liên hệ Smart Solar nếu cần hỗ trợ.',
  AFTER_SALES_REASON_REQUIRED: 'Ghi lý do huỷ.',
  PAYMENT_CHECKOUT_IN_PROGRESS:
    'Đang có một lần thanh toán chưa xong cho gói cùng loại. Thanh toán hoặc huỷ đơn đó ở Gói của tôi trước.',
  PAYMENT_CASH_SELECTED:
    'Đã chọn trả tiền mặt cho một đơn gói cùng loại. Chờ kỹ thuật viên xác nhận khi nhận tiền, hoặc huỷ đơn đó trước.',
}

/** Lỗi mua / gia hạn đã đổi danh sách tấm pin: bỏ lựa chọn cũ, tải lại panel-coverage */
export const RESELECT_CODES = new Set(['SERVICE_SUBSCRIPTION_OVERLAP', 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED'])

/** Gói vừa ngừng bán / không còn: tải lại danh mục */
export const CATALOG_CODES = new Set(['SERVICE_PACKAGE_NOT_FOUND', 'SERVICE_PACKAGE_INACTIVE'])

/** Mất mạng, quá giờ, lỗi máy chủ: chưa biết đơn đã tạo chưa */
export const isAmbiguousFailure = (error: unknown) =>
  error instanceof ApiError && (error.status === 0 || error.status === 408 || error.status >= 500)

const detailNumber = (details: unknown, key: string) => {
  if (!details || typeof details !== 'object') return null
  const value = (details as Record<string, unknown>)[key]
  return typeof value === 'number' ? value : null
}

const detailString = (details: unknown, key: string) => {
  if (!details || typeof details !== 'object') return null
  const value = (details as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

/** Backend báo tấm đã chọn không còn bảo hành của nhà sản xuất (409 AFTER_SALES_INVALID_STATE kèm `details.assetId`) */
export const isWarrantyIneligibleError = (error: unknown) =>
  error instanceof ApiError &&
  error.code === 'AFTER_SALES_INVALID_STATE' &&
  detailString(error.details, 'assetId') !== null

/** Lỗi mua gia hạn bảo hành làm danh sách tấm cũ không còn đúng: bỏ tấm đã chọn, tải lại tấm pin. Không tự chọn tấm khác */
export const isWarrantyReselectError = (error: unknown) =>
  (error instanceof ApiError && error.code != null && RESELECT_CODES.has(error.code)) ||
  isWarrantyIneligibleError(error)

/** Câu lỗi riêng của đơn gia hạn bảo hành; lỗi khác dùng câu chung của luồng mua gói */
export function warrantyErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED') {
      const requested = detailNumber(error.details, 'requestedPanels')
      if (requested !== null && requested !== 1)
        return `Mỗi đơn gia hạn bảo hành chỉ cho đúng một tấm pin (đơn vừa gửi có ${requested} tấm). Danh sách tấm pin đã được tải lại, chọn lại một tấm.`
      return 'Tấm pin đã chọn không còn hợp lệ cho gia hạn bảo hành. Danh sách tấm pin đã được tải lại, chọn lại một tấm.'
    }
    if (error.code === 'SERVICE_SUBSCRIPTION_OVERLAP')
      return 'Tấm pin này đã được gia hạn bảo hành hoặc đang có đơn gia hạn chờ thanh toán. Danh sách tấm pin đã được tải lại.'
    if (isWarrantyIneligibleError(error))
      return 'Tấm pin này không còn bảo hành của nhà sản xuất nên không gia hạn được. Danh sách tấm pin đã được tải lại.'
    if (error.code === 'AFTER_SALES_VALIDATION_FAILED')
      return 'Gia hạn bảo hành phải mua riêng: không kèm thanh toán hợp đồng, gói khác hay gia hạn kỳ trước.'
  }
  return packageErrorMessage(error)
}

export function packageErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return error.retryAfter
        ? `Bạn thao tác quá nhanh. Thử lại sau ${error.retryAfter} giây.`
        : 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.'
    return (error.code && (PACKAGE_ERRORS[error.code] ?? messageForCode(error.code))) || error.message
  }
  return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

/**
 * Lỗi gia hạn kỳ: kỳ đã tới / qua ngày kết thúc thì phải mua mới (409 AFTER_SALES_INVALID_STATE), kỳ đã được gia hạn (409
 * SERVICE_SUBSCRIPTION_OVERLAP). Không bao giờ tự bỏ `renewsSubscriptionId` để gửi lại thành đơn mua mới
 */
export function renewalErrorMessage(error: unknown, kind: string) {
  if (error instanceof ApiError) {
    if (error.code === 'AFTER_SALES_INVALID_STATE')
      return 'Kỳ này không còn gia hạn được (đã tới hoặc đã qua ngày kết thúc, hoặc không còn đủ điều kiện). Mua gói mới ở Gói đang bán nếu vẫn cần.'
    if (error.code === 'SERVICE_SUBSCRIPTION_OVERLAP')
      return 'Kỳ này đã được gia hạn: đang có đơn gia hạn chờ thanh toán hoặc đã trả. Xem ở Gói của tôi.'
    if (error.code === 'SERVICE_PANEL_SELECTION_VALIDATION_FAILED' && kind === WARRANTY_EXTENSION_KIND)
      return 'Tấm pin của kỳ này không còn gia hạn bảo hành được. Thông tin đã được tải lại.'
  }
  return kind === WARRANTY_EXTENSION_KIND ? warrantyErrorMessage(error) : packageErrorMessage(error)
}

/** Câu khi gửi đơn mua mà không rõ kết quả: không tự gửi lại để tránh tạo hai đơn */
export const AMBIGUOUS_PURCHASE_TEXT =
  'Chưa rõ đơn đã tới hệ thống chưa (mất kết nối hoặc hệ thống chậm). Xem Gói của tôi trước khi mua lại để không tạo hai đơn.'
