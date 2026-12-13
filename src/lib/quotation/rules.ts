import type { OnSiteDecision, QuotationServicePackageView, QuotationView } from '@/lib/api/types'

// Luật báo giá lắp đặt của kỹ thuật viên, port từ features/quotations/quotationRules.ts và bundledPackageRules.ts của web, giữ
// nguyên hành vi. Chỉ để bật / tắt nút và giải thích; backend vẫn kiểm lại. Không import giá trị qua "@/" để chạy được bằng
// node --test

/** Một dòng của giỏ: lớn hơn 0, tối đa 100 000, tới 3 chữ số thập phân; giỏ tối đa 100 dòng */
export const CART_MAX_QUANTITY = 100_000
export const CART_MAX_LINES = 100
/** Ghi chú của quyết định tại công trình: backend cắt ở 1000 ký tự */
export const DECISION_NOTE_MAX = 1000

type Cart = Pick<QuotationView, 'quotationId' | 'status' | 'origin' | 'version' | 'previousQuotationId'>

const newestFirst = <T extends Pick<QuotationView, 'version'>>(list: T[]) =>
  [...list].sort((a, b) => b.version - a.version)

/** Giỏ nháp của kỹ thuật viên; bản nháp cũ của kinh doanh / tự động thì kỹ thuật viên không sửa được */
export const isTechnicianDraft = (q: Pick<QuotationView, 'status' | 'origin'>) =>
  q.status === 'DRAFT' && q.origin === 'TECHNICIAN'

/** Bản đang có hiệu lực với khách: chờ quyết định, khách đồng ý, khách muốn sửa */
const isLive = (q: Pick<QuotationView, 'status'>) =>
  q.status === 'ISSUED' || q.status === 'ACCEPTED' || q.status === 'REVISION_REQUESTED'

/** Bản đang làm: giỏ nháp nếu có, không thì bản đang hiệu lực, không nữa thì bản mới nhất */
export function workingQuotation<T extends Cart>(list: T[]): T | null {
  const sorted = newestFirst(list)
  return sorted.find(isTechnicianDraft) ?? sorted.find(isLive) ?? sorted[0] ?? null
}

/** Bản đã chốt (hoặc đã có quyết định của khách) để xem; giỏ nháp và bản đã thay / đã đóng thì không */
export const isIssuedView = (q: Pick<QuotationView, 'status'>) =>
  q.status !== 'DRAFT' && q.status !== 'CANCELLED' && q.status !== 'SUPERSEDED'

/**
 * Chỉ biên bản FEASIBLE mới lập báo giá được (backend: QUOTATION_SURVEY_NOT_FEASIBLE). NOT_FEASIBLE, chưa hoàn thành (null) và
 * kết luận "có điều kiện" của biên bản cũ đều chặn. `undefined` là chưa tải biên bản: để backend quyết
 */
export const surveyBlocksQuotation = (feasibility: string | null | undefined) =>
  feasibility !== undefined && feasibility !== 'FEASIBLE'

/**
 * Tạo giỏ mới: khảo sát kết luận lắp được, chưa có giỏ nháp, và chưa có bản nào đang chờ / đã đồng ý / khách muốn sửa / khách
 * không đồng ý (những bản đó trả lời bằng bản sửa). Bản nháp cũ của kinh doanh không chặn: backend đóng nó khi tạo giỏ
 */
export function canCreateCart(list: Cart[], feasibility: string | null | undefined) {
  if (surveyBlocksQuotation(feasibility)) return false
  return !list.some(
    (q) => isTechnicianDraft(q) || ['ISSUED', 'ACCEPTED', 'REVISION_REQUESTED', 'REJECTED'].includes(q.status),
  )
}

/**
 * Lập bản sửa từ bản đã chốt, khách muốn sửa hoặc khách không đồng ý; bản khách đã đồng ý là cuối cùng. Không lập khi đã có bản
 * nháp hoặc đã có bản mới làm từ bản này (backend: QUOTATION_DRAFT_EXISTS, QUOTATION_CANNOT_REVISE)
 */
export function canReviseCart(q: Cart, list: Cart[], feasibility?: string | null) {
  if (surveyBlocksQuotation(feasibility)) return false
  if (!['ISSUED', 'REVISION_REQUESTED', 'REJECTED'].includes(q.status)) return false
  if (list.some((other) => other.status === 'DRAFT')) return false
  return !list.some((other) => other.previousQuotationId === q.quotationId)
}

/** Lý do chưa chốt được một giỏ nháp; rỗng là chốt được (backend còn định giá lại từng dòng lúc chốt) */
export function cartIssueBlockers(
  q: Pick<QuotationView, 'status' | 'origin' | 'lines'>,
  feasibility?: string | null,
): string[] {
  if (!isTechnicianDraft(q)) return []
  const reasons: string[] = []
  if (surveyBlocksQuotation(feasibility)) reasons.push('Khảo sát chưa đủ điều kiện lắp đặt.')
  if (q.lines.length === 0) reasons.push('Thêm ít nhất một sản phẩm.')
  else if (!hasInstallationEquipment(q.lines))
    reasons.push('Thêm ít nhất một thiết bị trong danh mục: tấm pin, inverter, pin lưu trữ hoặc đồng hồ điện.')
  return reasons
}

/** Loại sản phẩm là thiết bị theo dõi từng chiếc (TrackedEquipmentTypes của backend) */
const EQUIPMENT_TYPES = ['SOLAR_PANEL', 'INVERTER', 'BATTERY', 'METER']

/**
 * Báo giá lắp đặt phải có ít nhất một dòng thiết bị trong danh mục (backend 9b9a1c5: chốt giỏ trả 409 QUOTATION_EQUIPMENT_REQUIRED, hoàn
 * tất hợp đồng trả 409 CONTRACT_EQUIPMENT_REQUIRED). Giỏ ghi mã loại sản phẩm vào `description`; dòng tự ghi (không có sản phẩm) không tính
 */
export const hasInstallationEquipment = (
  lines: readonly Pick<QuotationView['lines'][number], 'productId' | 'description'>[],
) => lines.some((l) => l.productId && EQUIPMENT_TYPES.includes((l.description ?? '').trim().toUpperCase()))

const CART_SERVICE_TYPES = ['INSTALLATION_LABOR', 'TRANSPORT', 'OTHER_SERVICE']

/** Thiết bị đếm theo cái (tấm pin, inverter); dịch vụ như nhân công theo kWp thì có số lẻ */
export const isCountedType = (type: string | null | undefined) =>
  !CART_SERVICE_TYPES.includes((type ?? '').trim().toUpperCase())

/** Số lượng của một dòng: lớn hơn 0, tối đa 100 000; thiết bị là số nguyên, dịch vụ tới 3 chữ số thập phân */
export function cartQuantityError(value: number, counted = false): string | null {
  if (!Number.isFinite(value) || value <= 0) return 'Số lượng phải lớn hơn 0.'
  if (value > CART_MAX_QUANTITY) return `Số lượng tối đa ${CART_MAX_QUANTITY.toLocaleString('vi-VN')}.`
  if (counted && !Number.isInteger(value)) return 'Thiết bị nhập số nguyên.'
  if (Math.round(value * 1000) / 1000 !== value) return 'Số lượng có tối đa 3 chữ số thập phân.'
  return null
}

/** Số lượng sau khi thêm lại một sản phẩm đã có trong giỏ (backend cộng dồn vào dòng cũ) */
export function addedQuantity(
  lines: Pick<QuotationView['lines'][number], 'productId' | 'quantity'>[],
  productId: string,
  quantity: number,
) {
  const same = lines.find((l) => l.productId === productId)
  return same ? same.quantity + quantity : quantity
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * Dòng không định giá được lúc chốt (400 QUOTATION_PRICE_MISSING, `details.items`): sản phẩm ngừng bán, chưa có giá danh mục hoặc
 * không bán bằng VND. Trả mã dòng để tô đỏ đúng dòng
 */
export function priceProblemLineIds(details: unknown): string[] {
  if (!isRecord(details) || !Array.isArray(details.items)) return []
  return details.items
    .map((item) => (isRecord(item) ? item.lineId : null))
    .filter((id): id is string => typeof id === 'string')
}

type BomLine = { productId: string; quantity: number }
type SellableProduct = {
  id?: string | null
  name?: string | null
  status?: string | null
  unitPrice?: number | null
  currency?: string | null
}

/** Sản phẩm vào giỏ được: đang bán, có giá VND (backend: QUOTATION_PRODUCT_UNAVAILABLE, QUOTATION_PRICE_MISSING) */
export const isCartSellable = (p: SellableProduct) =>
  (p.status ?? '').trim().toUpperCase() === 'ACTIVE' &&
  (p.currency ?? 'VND').toUpperCase() === 'VND' &&
  (p.unitPrice ?? 0) > 0

/**
 * Dòng lấy từ bảng vật tư và dịch vụ của biên bản khảo sát sang giỏ. Bỏ sản phẩm đã có trong giỏ (thêm lại thì backend cộng dồn,
 * làm sai số lượng kỹ thuật viên đã chỉnh), gộp sản phẩm trùng, giữ trong số dòng còn trống. `skipped`: tên sản phẩm không vào
 * giỏ được (ngừng bán, chưa có giá, không còn trong danh mục)
 */
export function bomCartPlan(
  bom: { materials?: BomLine[] | null; serviceItems?: BomLine[] | null } | null | undefined,
  lines: Pick<QuotationView['lines'][number], 'productId'>[],
  catalog: SellableProduct[],
) {
  const inCart = new Set(lines.map((l) => l.productId).filter(Boolean))
  const byId = new Map(catalog.filter((p) => p.id).map((p) => [p.id!, p]))
  const merged = new Map<string, number>()
  for (const item of [...(bom?.materials ?? []), ...(bom?.serviceItems ?? [])]) {
    if (!item.productId || !(item.quantity > 0) || inCart.has(item.productId)) continue
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity)
  }
  const items: BomLine[] = []
  const skipped: string[] = []
  for (const [productId, quantity] of merged) {
    const product = byId.get(productId)
    if (product && isCartSellable(product)) items.push({ productId, quantity: Math.round(quantity * 1000) / 1000 })
    else skipped.push(product?.name || 'Sản phẩm không còn trong danh mục')
  }
  const room = Math.max(0, CART_MAX_LINES - lines.length)
  return { items: items.slice(0, room), skipped, overflow: Math.max(0, items.length - room) }
}

// ---------- Trình bày và ghi quyết định tại công trình ----------

/** Ghi "khách đồng ý": bản đã chốt (ISSUED), còn hạn, biên bản khảo sát chưa đổi sau khi lập (`canAccept` của backend) */
export const canRecordAgreed = (q: Pick<QuotationView, 'status' | 'canAccept'>) => q.status === 'ISSUED' && q.canAccept

/** Ghi chú của quyết định: bắt buộc khi không đồng ý / muốn sửa, tối đa 1000 ký tự */
export function decisionNoteError(decision: OnSiteDecision, note: string): string | null {
  const text = note.trim()
  if (text.length > DECISION_NOTE_MAX) return `Tối đa ${DECISION_NOTE_MAX} ký tự.`
  if (decision !== 'AGREED' && !text) return 'Ghi điều khách nói để lần sau làm đúng ý khách.'
  return null
}

/** "DECLINED_ON_SITE: khách thấy đắt" → "khách thấy đắt" */
export const declineNote = (closeReason: string | null | undefined) =>
  closeReason ? closeReason.replace(/^DECLINED_ON_SITE:\s*/, '') || null : null

/** Lỗi do bản vừa đổi ở nơi khác: danh sách đã tải lại, để người dùng tự làm lại, không gửi lại lệnh cũ */
export const isStaleQuotationError = (code: string | null | undefined) =>
  code === 'QUOTATION_STALE_REVISION' || code === 'QUOTATION_NOT_DRAFT' || code === 'QUOTATION_DRAFT_EXISTS'

// ---------- Gói dịch vụ đi kèm (tính theo tấm pin) ----------

/** Loại gói giỏ báo giá còn nhận (backend a82c8bb): chỉ bảo vệ thiên tai. Gói bảo trì định kỳ đã ngừng bán */
export const BUNDLED_KINDS = ['DISASTER_PROTECTION'] as const
export type BundledKind = (typeof BUNDLED_KINDS)[number]

/** Gói bảo trì định kỳ chọn từ trước trên bản nháp: chỉ hiện và bỏ được (DELETE), không chọn mới */
export const RETIRED_BUNDLED_KIND = 'MAINTENANCE'

type Packages = Pick<QuotationView, 'servicePackages'>

/** Máy chủ đã chạy bản có gói đi kèm: báo giá có mảng `servicePackages` */
export const supportsServicePackages = (q: Packages) => Array.isArray(q.servicePackages)

export const quotationPackages = (q: Packages): QuotationServicePackageView[] =>
  Array.isArray(q.servicePackages) ? q.servicePackages : []

export const hasServicePackages = (q: Packages) => quotationPackages(q).length > 0

export const packageOfKind = (q: Packages, kind: string) => quotationPackages(q).find((p) => p.kind === kind) ?? null

/** Bản nháp còn giữ gói bảo trì định kỳ chọn từ trước: kỹ thuật viên bỏ đi được */
export const retiredPackageOnDraft = (q: Packages & Pick<QuotationView, 'status'>) =>
  q.status === 'DRAFT' ? packageOfKind(q, RETIRED_BUNDLED_KIND) : null

/** Gói theo thứ tự hiện: gói bảo trì cũ (nếu có) trước, rồi các loại còn bán */
export function packagesInKindOrder<T extends { kind: string }>(list: T[]) {
  const order: readonly string[] = [RETIRED_BUNDLED_KIND, ...BUNDLED_KINDS]
  const rank = (kind: string) => {
    const i = order.indexOf(kind)
    return i === -1 ? order.length : i
  }
  return [...list].sort((a, b) => rank(a.kind) - rank(b.kind))
}

type Totals = Pick<
  QuotationView,
  | 'totalAmount'
  | 'installationTotal'
  | 'maintenancePackagesTotal'
  | 'disasterPackagesTotal'
  | 'servicePackagesTotal'
  | 'grandTotal'
>

/**
 * Các tổng của báo giá, đúng số backend trả. `totalAmount` là chi phí lắp đặt (dòng hàng + thuế báo giá); số trình bày cho khách
 * là `grandTotal`. Máy chủ cũ không có các trường gói: khi đó tổng cho khách chính là `totalAmount`
 */
export function quotationAmounts(q: Totals) {
  return {
    installation: q.installationTotal ?? q.totalAmount,
    maintenance: q.maintenancePackagesTotal ?? 0,
    disaster: q.disasterPackagesTotal ?? 0,
    packages: q.servicePackagesTotal ?? 0,
    grand: q.grandTotal ?? q.totalAmount,
  }
}

/** Tổng giá trị báo giá trình bày cho khách */
export const customerTotal = (q: Pick<QuotationView, 'totalAmount' | 'grandTotal'>) => q.grandTotal ?? q.totalAmount

export type IssuePackageProblem = { kind: string; packageId: string | null; code: string | null }

/** Gói chặn việc chốt báo giá (`details.packages[{ kind, packageId, code }]`): ngừng bán, đổi đơn vị tính, không còn trong danh mục */
export function issuePackageProblems(details: unknown): IssuePackageProblem[] {
  if (!isRecord(details) || !Array.isArray(details.packages)) return []
  return details.packages
    .filter(isRecord)
    .map((p) => ({ kind: str(p.kind) ?? '', packageId: str(p.packageId), code: str(p.code) }))
}

// ---------- Bước "Báo giá" trong các bước tại công trình ----------

export type QuotationStage =
  | { kind: 'not-feasible' }
  | { kind: 'none'; canCreate: boolean }
  | { kind: 'draft'; lines: number }
  | { kind: 'issued'; agreeable: boolean; expired: boolean; surveyChanged: boolean }
  | { kind: 'revision-requested' }
  | { kind: 'rejected' }
  | { kind: 'accepted'; acceptedAt: string | null; hasContract: boolean }

/** Bước báo giá đang ở đâu, theo danh sách báo giá của yêu cầu và kết luận lắp đặt của biên bản */
export function quotationStage(list: QuotationView[], feasibility: string | null | undefined): QuotationStage {
  const q = workingQuotation(list)
  if (q && isTechnicianDraft(q)) return { kind: 'draft', lines: q.lines.length }
  if (q && q.status === 'ISSUED')
    return { kind: 'issued', agreeable: canRecordAgreed(q), expired: q.isExpired, surveyChanged: q.surveyChanged }
  if (q && q.status === 'REVISION_REQUESTED') return { kind: 'revision-requested' }
  if (q && q.status === 'REJECTED') return { kind: 'rejected' }
  if (q && q.status === 'ACCEPTED')
    return { kind: 'accepted', acceptedAt: q.acceptedAt, hasContract: Boolean(q.contractId) }
  if (surveyBlocksQuotation(feasibility)) return { kind: 'not-feasible' }
  return { kind: 'none', canCreate: canCreateCart(list, feasibility) }
}
