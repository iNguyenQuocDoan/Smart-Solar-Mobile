import type { ServiceQuotationPaymentView, ServiceQuotationView } from '@/lib/api/businessV3'
import type { ServiceItem } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Báo giá sửa chữa kỹ thuật viên lập tại công trình (ServiceQuotationTechnicianPricing.cs, ServiceQuotationOnSite.cs): chỉ phần khách
// phải trả, phần bảo hành chịu không được tính tiền. Giá sản phẩm, tổng tiền và số khách trả do backend tính; số cộng trên máy chỉ để
// xem trước. Không import giá trị qua "@/" để chạy được bằng node --test

export const MAX_COMPONENTS = 20
export const COMPONENT_NAME_MAX = 200
export const MAX_QUANTITY = 10_000
export const QUOTATION_NOTE_MAX = 1000

/** Nhãn của mọi loại khoản, kể cả PARTS để đọc báo giá cũ */
export const COMPONENT_KINDS: Record<string, string> = {
  PARTS: 'Linh kiện, vật tư',
  LABOR: 'Nhân công',
  TRANSPORT: 'Vận chuyển',
}

/**
 * Khoản tự ghi chỉ là nhân công hoặc vận chuyển (9bff5a9: PARTS tự ghi bị từ chối 400 `customComponents`). Mọi linh kiện, vật tư là sản
 * phẩm danh mục có giá, phân loại theo mã loại sản phẩm, không theo tên
 */
export const CUSTOM_KINDS = ['LABOR', 'TRANSPORT'] as const

/** Thiết bị nguyên chiếc (theo dõi từng máy): không bao giờ là linh kiện sửa chữa, thay thì khách mua theo hợp đồng mới */
export const WHOLE_DEVICE_TYPES = ['SOLAR_PANEL', 'INVERTER', 'BATTERY', 'METER'] as const
export const isWholeDevice = (productType: string | null | undefined) =>
  (WHOLE_DEVICE_TYPES as readonly string[]).includes((productType ?? '').trim().toUpperCase())

/** Cách sửa của từng hạng mục (bối cảnh bảo hành của buổi); view hạng mục của buổi không có cách sửa */
export type MethodSource = readonly { itemId: string; repairMethod: string | null }[]

/**
 * Hạng mục thay thiết bị khách phải trả tiền thiết bị (như ItemCoverages.IsReplacementSale): cách sửa Thay thiết bị và chi phí khách trả
 * hoặc gói thiên tai (quyết định cũ) không có phần bảo hành, hoặc bảo hành một phần để thiết bị (REPLACEMENT) cho khách trả. Bảo hành
 * một phần chỉ để nhân công (LABOR) cho khách trả là thay theo bảo hành, vẫn báo giá phần nhân công
 */
export function isReplacementSale(
  item: Pick<ServiceItem, 'coverage' | 'payableRemedies'>,
  repairMethod: string | null | undefined,
) {
  if (repairMethod !== 'REPLACEMENT') return false
  const payable = item.payableRemedies ?? []
  if (payable.length === 0) return item.coverage === 'CHARGEABLE' || item.coverage === 'DISASTER_PROTECTION'
  return payable.includes('REPLACEMENT')
}

const methodOf = (methods: MethodSource, itemId: string) =>
  methods.find((m) => m.itemId === itemId)?.repairMethod ?? null

/** Hạng mục thay có phí còn mở: không báo giá, khách mua thiết bị mới ở mục Thiết bị hư hỏng */
export const awaitingPurchase = (items: ServiceItem[], methods: MethodSource) =>
  items.filter((i) => i.status === 'OPEN' && isReplacementSale(i, methodOf(methods, i.itemId)))

const KIND_OF_REMEDY: Record<string, string> = {
  REPAIR: 'LABOR',
  LABOR: 'LABOR',
  PARTS: 'PARTS',
  REPLACEMENT: 'PARTS',
  TRANSPORT: 'TRANSPORT',
}

const needsQuotation = (i: ServiceItem) =>
  i.coverage === 'CHARGEABLE' || i.coverage === 'DISASTER_PROTECTION' || Boolean(i.payableRemedies?.length)

/**
 * Hạng mục cần báo giá (như backend AwaitsQuotation): khách trả, hỗ trợ thiên tai, hoặc bảo hành chỉ chịu một phần; còn mở, trừ hạng
 * mục thay có phí (khách mua theo hợp đồng mới). Hạng mục đang ở báo giá cũ (QUOTED) vẫn báo giá lại được
 */
export const quotableItems = (items: ServiceItem[], methods: MethodSource = []) =>
  items.filter(
    (i) =>
      needsQuotation(i) &&
      (i.status === 'QUOTED' || (i.status === 'OPEN' && !isReplacementSale(i, methodOf(methods, i.itemId)))),
  )

/** Loại chi phí được tính tiền của một hạng mục; bảo hành một phần thì chỉ phần khách trả */
export function allowedKinds(item: Pick<ServiceItem, 'payableRemedies'>): string[] {
  if (!item.payableRemedies?.length) return Object.keys(COMPONENT_KINDS)
  return [...new Set(item.payableRemedies.map((r) => KIND_OF_REMEDY[r] ?? 'PARTS'))]
}

/** Loại được ghi tay của một hạng mục: nhân công, vận chuyển trong phần khách trả; không có PARTS */
export const customKinds = (item: Pick<ServiceItem, 'payableRemedies'>) =>
  allowedKinds(item).filter((k) => (CUSTOM_KINDS as readonly string[]).includes(k))

const SERVICE_TYPES = ['INSTALLATION_LABOR', 'OTHER_SERVICE']
/** Sản phẩm danh mục được tính vào loại chi phí nào (như backend) */
export function productKind(productType: string | null | undefined) {
  const type = (productType ?? '').trim().toUpperCase()
  return type === 'TRANSPORT' ? 'TRANSPORT' : SERVICE_TYPES.includes(type) ? 'LABOR' : 'PARTS'
}

/** Sản phẩm danh mục chọn được cho một hạng mục: đúng phần khách trả, có giá, không phải thiết bị nguyên chiếc */
export const repairProducts = <P extends { productType?: string | null; unitPrice?: number | null }>(
  products: readonly P[],
  item: Pick<ServiceItem, 'payableRemedies'>,
) =>
  products.filter(
    (p) =>
      !isWholeDevice(p.productType) &&
      allowedKinds(item).includes(productKind(p.productType)) &&
      typeof p.unitPrice === 'number' &&
      p.unitPrice > 0,
  )

/** Danh mục không có linh kiện, vật tư nào có giá dùng được cho phần khách trả này */
export const lacksCatalogParts = <P extends { productType?: string | null; unitPrice?: number | null }>(
  products: readonly P[],
  item: Pick<ServiceItem, 'payableRemedies'>,
) =>
  allowedKinds(item).includes('PARTS') &&
  !repairProducts(products, item).some((p) => productKind(p.productType) === 'PARTS')

/** Một khoản của báo giá: sản phẩm danh mục (`productId`, giá chỉ để xem) hoặc khoản tự ghi giá */
export type ComponentDraft = {
  key: string
  productId: string | null
  name: string
  unitPrice: string
  quantity: string
  kind: string
}

/** Số lượng: "1,5" hoặc "1.5" */
const quantityOf = (text: string) => {
  const raw = text.trim().replace(',', '.')
  return raw === '' ? NaN : Number(raw)
}
/** Số tiền VND: "1.500.000" hay "1500000" */
export const vndOf = (text: string) => {
  const raw = text.replace(/[.,\s]/g, '')
  return /^\d+$/.test(raw) ? Number(raw) : NaN
}

/** Cộng xem trước của một hạng mục; NaN khi còn ô chưa đúng */
export const componentsTotal = (components: ComponentDraft[]) =>
  components.reduce((sum, c) => sum + Math.round(quantityOf(c.quantity) * vndOf(c.unitPrice)), 0)

export function quotationError(items: ServiceItem[], draft: Record<string, ComponentDraft[]>): string | null {
  if (items.length === 0) return 'Không có hạng mục nào cần báo giá.'
  for (const item of items) {
    const components = draft[item.itemId] ?? []
    if (components.length === 0) return `Thêm ít nhất một khoản cho "${item.description}".`
    if (components.length > MAX_COMPONENTS) return `Một hạng mục tối đa ${MAX_COMPONENTS} khoản.`
    const allowed = allowedKinds(item)
    const products = components.flatMap((c) => (c.productId ? [c.productId] : []))
    if (new Set(products).size !== products.length)
      return 'Mỗi sản phẩm ghi một lần cho một hạng mục, cộng số lượng lại.'
    for (const c of components) {
      const name = c.name.trim()
      if (!name) return 'Ghi tên cho mỗi khoản tự nhập.'
      if (name.length > COMPONENT_NAME_MAX) return `Tên khoản tối đa ${COMPONENT_NAME_MAX} ký tự.`
      const quantity = quantityOf(c.quantity)
      if (!(quantity > 0 && quantity <= MAX_QUANTITY)) return `Số lượng của "${name}" phải lớn hơn 0.`
      if (!c.productId && !(vndOf(c.unitPrice) > 0)) return `Ghi đơn giá của "${name}", số tiền chẵn đồng.`
      if (!c.productId && !(CUSTOM_KINDS as readonly string[]).includes(c.kind))
        return `"${name}": khoản tự ghi chỉ là nhân công hoặc vận chuyển. Linh kiện, vật tư chọn từ danh mục.`
      if (!allowed.includes(c.kind))
        return `"${name}" thuộc phần bảo hành chịu của hạng mục "${item.description}", không tính tiền khách.`
    }
  }
  return null
}

/** Không gửi tổng tiền; thời hạn bảo hành phần sửa do backend lấy từ chính sách */
export const quotationBody = (items: ServiceItem[], draft: Record<string, ComponentDraft[]>, note: string) => ({
  lines: items.map((item) => {
    const components = draft[item.itemId] ?? []
    return {
      itemId: item.itemId,
      components: components
        .filter((c) => c.productId)
        .map((c) => ({ productId: c.productId, quantity: quantityOf(c.quantity) })),
      customComponents: components
        .filter((c) => !c.productId)
        .map((c) => ({
          name: c.name.trim(),
          quantity: quantityOf(c.quantity),
          unitPrice: vndOf(c.unitPrice),
          kind: c.kind,
        })),
      description: null,
    }
  }),
  repairWarrantyMonths: null,
  note: note.trim() || null,
})

/** Yêu cầu đang ở bước lập / chờ khách trả lời báo giá. Gửi lại khi đang chờ khách thì thay bản cũ */
export const canQuote = (requestStatus: string | undefined, requestKind: string) =>
  requestKind !== 'MAINTENANCE' && (requestStatus === 'AWAITING_QUOTATION' || requestStatus === 'AWAITING_CUSTOMER')

/** Mã báo giá hiện tại của các hạng mục, mỗi báo giá một lần */
export const quotationIds = (items: Pick<ServiceItem, 'quotationId' | 'status'>[]) => [
  ...new Set(items.flatMap((i) => (i.quotationId && i.status !== 'DECLINED' ? [i.quotationId] : []))),
]

const STATUSES: Record<string, { label: string; tone: Tone }> = {
  ISSUED: { label: 'Chờ khách trả lời', tone: 'info' },
  ACCEPTED: { label: 'Khách đã đồng ý', tone: 'info' },
  PAID: { label: 'Đã thanh toán', tone: 'success' },
  REJECTED: { label: 'Khách từ chối', tone: 'neutral' },
  SUPERSEDED: { label: 'Đã thay bằng bản mới', tone: 'neutral' },
  EXPIRED: { label: 'Hết hạn', tone: 'neutral' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
}
export const quotationStatus = (status: string) => STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }

/** Bản mới nhất trước; bản đã bị thay thì bỏ */
export const visibleQuotations = (quotations: ServiceQuotationView[]) =>
  quotations.filter((q) => q.status !== 'SUPERSEDED').sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))

/**
 * Thanh toán báo giá theo cùng các trạng thái của khoản 30% để dùng chung luật tiền mặt và nhịp hỏi lại. SETTLING: tiền đã nhận,
 * backend chưa ghi vào báo giá; NOT_PAYABLE: chưa đồng ý, hết hạn, hoặc không phải trả gì
 */
export function paymentState(
  view: Pick<ServiceQuotationPaymentView, 'quotationStatus' | 'nothingToPay' | 'current'>,
): string {
  if (view.quotationStatus === 'PAID') return 'PAID'
  if (view.quotationStatus !== 'ACCEPTED' || view.nothingToPay) return 'NOT_PAYABLE'
  const attempt = view.current
  if (attempt?.status === 'PAID') return 'SETTLING'
  if (attempt?.status === 'REVIEW_REQUIRED' || attempt?.status === 'REFUND_REQUIRED') return 'NOT_PAYABLE'
  if (attempt?.status === 'PENDING' || attempt?.status === 'PROCESSING')
    return attempt.method === 'CASH' ? 'AWAITING_CASH_CONFIRMATION' : 'ONLINE_IN_PROGRESS'
  return 'AWAITING_PAYMENT'
}

/** Câu báo khi gửi báo giá lỗi; null thì dùng câu chung của mã lỗi */
export function issueErrorText(
  code: string | null | undefined,
  fieldErrors: Record<string, string[]> | null | undefined,
): string | null {
  if (code === 'AFTER_SALES_VALIDATION_FAILED' && fieldErrors?.customComponents)
    return 'Khoản tự ghi chỉ là nhân công hoặc vận chuyển. Bỏ khoản linh kiện tự ghi, chọn linh kiện, vật tư từ danh mục.'
  if (code === 'AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE')
    return 'Báo giá có thiết bị nguyên chiếc hoặc hạng mục phải thay thiết bị có phí. Thiết bị mới khách mua theo hợp đồng mới ở mục Thiết bị hư hỏng; báo giá sửa chữa chỉ gồm việc sửa.'
  if (code === 'AFTER_SALES_PARTS_REQUIRE_CATALOG_PRICING')
    return 'Linh kiện chỉ tính giá theo danh mục do kỹ thuật viên chọn. Chọn linh kiện, vật tư từ danh mục.'
  if (code === 'AFTER_SALES_DISASTER_REPLACEMENT_EXCLUDED')
    return 'Gói bảo vệ thiên tai chỉ hỗ trợ chi phí sửa chữa, không hỗ trợ thiết bị mới thay thế.'
  return null
}
