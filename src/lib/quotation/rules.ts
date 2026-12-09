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
 * Tạo giỏ mới: khảo sát kết luận lắp được, chưa có giỏ nháp, và chưa có bản nào đang chờ / đã đồng ý / khách muốn sửa / khách
 * không đồng ý (những bản đó trả lời bằng bản sửa). Bản nháp cũ của kinh doanh không chặn: backend đóng nó khi tạo giỏ
 */
export function canCreateCart(list: Cart[], feasibility: string | null | undefined) {
  if (feasibility === 'NOT_FEASIBLE') return false
  return !list.some(
    (q) => isTechnicianDraft(q) || ['ISSUED', 'ACCEPTED', 'REVISION_REQUESTED', 'REJECTED'].includes(q.status),
  )
}

/**
 * Lập bản sửa từ bản đã chốt, khách muốn sửa hoặc khách không đồng ý; bản khách đã đồng ý là cuối cùng. Không lập khi đã có bản
 * nháp hoặc đã có bản mới làm từ bản này (backend: QUOTATION_DRAFT_EXISTS, QUOTATION_CANNOT_REVISE)
 */
export function canReviseCart(q: Cart, list: Cart[], feasibility?: string | null) {
  if (feasibility === 'NOT_FEASIBLE') return false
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
  if (feasibility === 'NOT_FEASIBLE') reasons.push('Biên bản khảo sát kết luận không lắp được.')
  if (q.lines.length === 0) reasons.push('Thêm ít nhất một sản phẩm.')
  return reasons
}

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

/** Loại hàng nên có trong một báo giá lắp đặt; backend không bắt buộc nên chỉ nhắc */
export const CART_EXPECTED_TYPES = ['SOLAR_PANEL', 'INVERTER', 'INSTALLATION_LABOR'] as const

/** Loại hàng còn thiếu trong giỏ. Backend ghi mã loại sản phẩm vào `description` của dòng giỏ */
export function missingCartTypes(q: Pick<QuotationView, 'lines'>) {
  const present = new Set(q.lines.map((l) => (l.description ?? '').trim().toUpperCase()))
  return CART_EXPECTED_TYPES.filter((type) => !present.has(type))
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

/** Hai loại gói, mỗi loại tối đa một gói trên một bản báo giá; bảo trì trước, thiên tai sau */
export const BUNDLED_KINDS = ['MAINTENANCE', 'DISASTER_PROTECTION'] as const
export type BundledKind = (typeof BUNDLED_KINDS)[number]

type Packages = Pick<QuotationView, 'servicePackages'>

/** Máy chủ đã chạy bản có gói đi kèm: báo giá có mảng `servicePackages` */
export const supportsServicePackages = (q: Packages) => Array.isArray(q.servicePackages)

export const quotationPackages = (q: Packages): QuotationServicePackageView[] =>
  Array.isArray(q.servicePackages) ? q.servicePackages : []

export const hasServicePackages = (q: Packages) => quotationPackages(q).length > 0

export const packageOfKind = (q: Packages, kind: string) => quotationPackages(q).find((p) => p.kind === kind) ?? null

/**
 * Loại gói kỹ thuật viên được chọn / đổi trên báo giá: chỉ gói bảo vệ thiên tai (luồng 4). Ứng dụng không bán gói bảo trì;
 * backend và web vẫn giữ loại này
 */
export const SELLABLE_BUNDLED_KINDS = ['DISASTER_PROTECTION'] as const

export const isSellableBundledKind = (kind: string) => (SELLABLE_BUNDLED_KINDS as readonly string[]).includes(kind)

/**
 * Dòng gói hiện trên giỏ: loại bán được, cộng gói bảo trì đã gắn từ trước (hiện để không giấu tiền khỏi tổng, chỉ bỏ được, không
 * chọn / đổi được)
 */
export const editorKinds = (q: Packages): BundledKind[] =>
  BUNDLED_KINDS.filter((kind) => isSellableBundledKind(kind) || packageOfKind(q, kind) !== null)

/** Gói theo thứ tự loại (bảo trì trước) */
export function packagesInKindOrder<T extends { kind: string }>(list: T[]) {
  const rank = (kind: string) => {
    const i = (BUNDLED_KINDS as readonly string[]).indexOf(kind)
    return i === -1 ? BUNDLED_KINDS.length : i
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

/** Số tấm pin để gắn gói: số nguyên dương do backend tính, không thì null */
export function validPanelQuantity(q: Pick<QuotationView, 'panelQuantity'>) {
  const n = q.panelQuantity
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null
}

/** Vì sao chưa gắn được gói: `none` không có dòng tấm pin, `fractional` tổng tấm pin lẻ. Backend vẫn quyết định */
export function panelQuantityProblem(q: Pick<QuotationView, 'panelQuantity' | 'lines'>): 'none' | 'fractional' | null {
  if (validPanelQuantity(q) !== null) return null
  const panels = q.lines.filter((l) => l.productId && (l.description ?? '').trim().toUpperCase() === 'SOLAR_PANEL')
  const sum = Math.round(panels.reduce((s, l) => s + l.quantity, 0) * 1000) / 1000
  return panels.length > 0 && sum > 0 && !Number.isInteger(sum) ? 'fractional' : 'none'
}

/**
 * Gói đi kèm sửa được chỉ trên giỏ nháp của kỹ thuật viên, khi máy chủ có gói đi kèm. Chọn / đổi gói cần số tấm pin hợp lệ; bỏ gói
 * thì luôn được (để gỡ gói trước khi bỏ tấm pin cuối cùng). `serverMissing`: giỏ nháp nhưng máy chủ chưa có gói đi kèm
 */
export function packageEditing(
  q: Pick<QuotationView, 'status' | 'origin' | 'servicePackages' | 'panelQuantity' | 'lines'>,
) {
  const draft = isTechnicianDraft(q)
  const editable = draft && supportsServicePackages(q)
  const problem = editable ? panelQuantityProblem(q) : null
  return { editable, canSelect: editable && problem === null, problem, serverMissing: draft && !editable }
}

/** Gói chọn được: đang bán, tính theo tấm pin và đúng loại (danh mục của kỹ thuật viên đã lọc, kiểm thêm cho chắc) */
export const isSelectablePackage = (p: { kind: string; isActive: boolean; pricingUnit?: string }, kind: string) =>
  p.kind === kind && p.isActive && (p.pricingUnit ?? 'PER_PANEL') === 'PER_PANEL'

/** Nút của một gói trong danh sách chọn: gói đang gắn thì không chọn lại, loại đã có gói thì là đổi gói */
export function pickAction(current: Pick<QuotationServicePackageView, 'packageId'> | null, packageId: string) {
  if (!current) return 'select' as const
  return current.packageId === packageId ? ('current' as const) : ('replace' as const)
}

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
  if (feasibility === 'NOT_FEASIBLE') return { kind: 'not-feasible' }
  return { kind: 'none', canCreate: canCreateCart(list, feasibility) }
}
