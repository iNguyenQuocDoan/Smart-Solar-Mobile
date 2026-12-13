import type {
  CustomerContractSummary,
  TechnicianPackageOrderRequest,
  CustomerPackageView,
  KindCapacityView,
  PackagePurchaseRequest,
  PackageSubscriptionView,
  PanelAssetView,
  PanelEligibilityView,
} from '@/lib/api/types'

// Gói theo tấm pin mua riêng của khách (luồng 4). Port từ features/after-sales/panelCoverageRules.ts, afterSalesDisplay.ts và
// common/afterSales.ts của web, giữ nguyên hành vi. Số tấm còn mua được, gia hạn được hay không là số backend trả (panel-coverage);
// máy chỉ cộng số tấm khách chọn. Gói chỉ có hiệu lực khi backend báo lần thanh toán PAID, không bao giờ tự coi là đã kích hoạt.
// Ứng dụng bán hai loại: bảo vệ thiên tai (nhiều tấm, gia hạn được) và gia hạn bảo hành (đúng một tấm có serial mỗi đơn, không gia
// hạn được vì backend từ chối `warrantyExtensionPackageId` cùng `renewsSubscriptionId`). Gói bảo trì đã mua trước đây chỉ để xem.
// Không import giá trị qua "@/" để chạy được bằng node --test

export const DISASTER_KIND = 'DISASTER_PROTECTION'
/** Gói bảo trì định kỳ: đã ngừng bán, không còn lượt hay đặt lịch; kỳ đã mua chỉ để xem */
export const MAINTENANCE_KIND = 'MAINTENANCE'
/** Gia hạn bảo hành theo tấm pin: mỗi đơn đúng một tấm có serial còn bảo hành nhà sản xuất; không gia hạn kỳ */
export const WARRANTY_EXTENSION_KIND = 'WARRANTY_EXTENSION'

/** Hai loại gói khách mua được trên ứng dụng, theo thứ tự hiện */
export const SELLABLE_KINDS = [DISASTER_KIND, WARRANTY_EXTENSION_KIND] as const
export type SellableKind = (typeof SELLABLE_KINDS)[number]

export const isSellableKind = (kind: string | null | undefined): kind is SellableKind =>
  kind === DISASTER_KIND || kind === WARRANTY_EXTENSION_KIND

/** Loại gói trong tham số đường dẫn; thiếu hoặc lạ thì là bảo vệ thiên tai (đường dẫn cũ không có `kind`) */
export const sellableKind = (param: string | string[] | null | undefined): SellableKind => {
  const value = Array.isArray(param) ? param[0] : param
  return isSellableKind(value) ? value : DISASTER_KIND
}

/** Chỉ gói bảo vệ thiên tai gia hạn được kỳ; gia hạn bảo hành không có đường gia hạn ở backend */
export const canRenewKind = (kind: string) => kind === DISASTER_KIND

export type PaymentMethod = 'ONLINE' | 'CASH'

export const PURCHASE_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'ONLINE', label: 'PayOS' },
  { value: 'CASH', label: 'Tiền mặt' },
]

/** Lý do huỷ: backend chỉ giữ 500 ký tự đầu */
export const CANCEL_REASON_MAX = 500

// ---------- Danh mục gói ----------

export const isPerPanelPackage = (p: { pricingUnit?: string | null }) => p.pricingUnit === 'PER_PANEL'

/** Gói đang bán của một loại, theo đúng danh sách backend trả (không thêm, không đổi giá) */
export const kindCatalog = <T extends Pick<CustomerPackageView, 'kind' | 'isActive'>>(
  kind: string,
  list: readonly T[],
) => list.filter((p) => p.kind === kind && p.isActive)

/** Gói bảo vệ thiên tai đang bán */
export const disasterCatalog = <T extends Pick<CustomerPackageView, 'kind' | 'isActive'>>(list: readonly T[]) =>
  kindCatalog(DISASTER_KIND, list)

// ---------- Hợp đồng chọn để mua ----------

/**
 * Hợp đồng chọn được khi mua gói. Gói theo tấm pin: mọi hợp đồng trừ bản đã có phụ lục thay (SUPERSEDED) và bản nháp đã huỷ;
 * panel-coverage nói tiếp có mua được không. Gói theo hệ thống (cũ): chỉ hợp đồng đã thanh toán, vì ứng dụng không gộp tiền
 * hợp đồng vào đơn mua gói
 */
export function purchaseContracts<T extends Pick<CustomerContractSummary, 'status'>>(
  contracts: readonly T[],
  perPanel: boolean,
): T[] {
  return contracts.filter((c) =>
    perPanel ? c.status !== 'SUPERSEDED' && c.status !== 'DISCARDED' : c.status === 'PAID',
  )
}

// ---------- Chọn tấm pin ----------

/** assetId → số tấm muốn bảo vệ của dòng đó (0 là không chọn). Mỗi dòng chỉ một khoá nên không thể trùng dòng */
export type PanelSelection = Record<string, number>

export const kindCapacity = (view: Pick<PanelEligibilityView, 'kinds'>, kind: string): KindCapacityView | null =>
  view.kinds.find((k) => k.kind === kind) ?? null

/** Số tấm còn mua được của một dòng tấm pin cho một loại gói (backend tính; thiếu thì 0) */
export const panelAvailable = (panel: Pick<PanelAssetView, 'coverage'>, kind: string) =>
  panel.coverage.find((c) => c.kind === kind)?.availableUnits ?? 0

export const panelHeld = (panel: Pick<PanelAssetView, 'coverage'>, kind: string) =>
  panel.coverage.find((c) => c.kind === kind)?.heldUnits ?? 0

/** Tổng số tấm đã chọn (dòng 0 tấm không tính) */
export const selectionUnits = (selection: PanelSelection) =>
  Object.values(selection).reduce((sum, units) => sum + (units > 0 ? units : 0), 0)

/** Dòng tấm pin gửi đi: bỏ dòng 0 tấm, mỗi tài sản một lần */
export const targetAssets = (selection: PanelSelection) =>
  Object.entries(selection)
    .filter(([, units]) => units > 0)
    .map(([assetId, units]) => ({ assetId, units }))

/** Ô số tấm của một lô: rỗng là 0; chữ không phải số nguyên thì NaN để báo lỗi dòng */
export function parseUnits(text: string) {
  const value = text.trim()
  if (!value) return 0
  return /^\d+$/.test(value) ? Number(value) : Number.NaN
}

export type SelectionErrors = { rows: Record<string, string>; total: string | null }

/**
 * Lỗi của lựa chọn tấm pin theo giới hạn backend trả: mỗi dòng là số nguyên từ 1 tới số tấm còn mua được của dòng; tài sản phải
 * là tấm pin đang hoạt động của công trình; tổng ít nhất 1 tấm và không quá số còn mua được của loại gói
 */
export function selectionErrors(
  view: Pick<PanelEligibilityView, 'panels' | 'kinds'>,
  kind: string,
  selection: PanelSelection,
): SelectionErrors {
  const rows: Record<string, string> = {}
  for (const [assetId, units] of Object.entries(selection)) {
    if (units === 0) continue
    const panel = view.panels.find((p) => p.assetId === assetId)
    if (!panel) {
      rows[assetId] = 'Tấm pin này không còn trong danh sách của công trình.'
      continue
    }
    const available = panelAvailable(panel, kind)
    if (!Number.isInteger(units) || units < 1) rows[assetId] = 'Số tấm là số nguyên từ 1 trở lên.'
    else if (available === 0) rows[assetId] = 'Tấm pin này không còn mua thêm được gói loại này.'
    else if (units > available) rows[assetId] = `Chỉ còn mua được tối đa ${available} tấm.`
  }
  const total = selectionUnits(selection)
  const capacity = kindCapacity(view, kind)?.availableUnits ?? 0
  return {
    rows,
    total:
      total < 1
        ? 'Chọn ít nhất một tấm pin.'
        : total > capacity
          ? `Công trình chỉ còn mua được ${capacity} tấm cho loại gói này.`
          : null,
  }
}

export const hasSelectionErrors = (e: SelectionErrors) => Object.keys(e.rows).length > 0 || e.total !== null

// ---------- Gia hạn bảo hành: đúng một tấm ----------

/**
 * Tấm chọn được để gia hạn bảo hành: tấm có serial (không phải lô) mà backend báo còn mua được loại này. Backend chỉ để
 * `availableUnits` > 0 cho tấm còn bảo hành nhà sản xuất; máy không tự đoán hạn bảo hành
 */
export const isExtendablePanel = (panel: Pick<PanelAssetView, 'isLot' | 'serialNumber' | 'quantity' | 'coverage'>) =>
  !panel.isLot &&
  Boolean(panel.serialNumber) &&
  panel.quantity === 1 &&
  panelAvailable(panel, WARRANTY_EXTENSION_KIND) > 0

/** Lý do một lựa chọn gia hạn bảo hành không gửi được; null là đúng một tấm hợp lệ */
export function singlePanelError(
  panels: readonly Pick<PanelAssetView, 'assetId' | 'isLot' | 'serialNumber' | 'quantity' | 'coverage'>[],
  assetId: string | null | undefined,
): string | null {
  if (!assetId) return 'Chọn một tấm pin cần gia hạn bảo hành.'
  const panel = panels.find((p) => p.assetId === assetId)
  if (!panel) return 'Tấm pin này không còn trong danh sách của công trình. Chọn lại.'
  if (!isExtendablePanel(panel)) return 'Tấm pin này không gia hạn bảo hành được. Chọn tấm khác.'
  return null
}

/** Lựa chọn một tấm dưới dạng PanelSelection (dùng chung bản công bố tấm ở ngoài công trình) */
export const singlePanelSelection = (assetId: string | null | undefined): PanelSelection =>
  assetId ? { [assetId]: 1 } : {}

// ---------- Body gửi đi ----------

/**
 * Mã gói của đơn bảo vệ thiên tai (và mọi body cũ dùng chung hàm này). Gói bảo trì định kỳ đã ngừng bán (backend bỏ
 * `maintenancePackageId`); gia hạn bảo hành có body riêng (`warrantyExtensionPurchaseBody`)
 */
const packageIds = (kind: string, packageId: string) => ({
  disasterPackageId: kind === DISASTER_KIND ? packageId : null,
})

/**
 * Body mua gia hạn bảo hành cho đúng một tấm: không kèm hợp đồng, không gói khác, không gia hạn kỳ; `quantity` 1 và một dòng
 * `targetAssets` 1 tấm. Trả null khi chưa chọn tấm, để không bao giờ gửi đơn mặc định "mọi tấm"
 */
export function warrantyExtensionPurchaseBody(input: {
  contractId: string
  packageId: string
  assetId: string | null | undefined
  paymentMethod: PaymentMethod
}): PackagePurchaseRequest | null {
  if (!input.contractId || !input.packageId || !input.assetId) return null
  return {
    contractId: input.contractId,
    warrantyExtensionPackageId: input.packageId,
    includeContract: false,
    paymentMethod: input.paymentMethod,
    quantity: 1,
    targetAssets: [{ assetId: input.assetId, units: 1 }],
  }
}

/**
 * Body kỹ thuật viên đặt gia hạn bảo hành hộ khách: đúng một tấm, giá do backend tính, không có trường đồng ý công bố (khách phải
 * tự xác nhận). Trả null khi chưa chọn tấm
 */
export function technicianWarrantyOrderBody(input: {
  packageId: string
  assetId: string | null | undefined
  paymentMethod: PaymentMethod
}): TechnicianPackageOrderRequest | null {
  if (!input.packageId || !input.assetId) return null
  return {
    warrantyExtensionPackageId: input.packageId,
    paymentMethod: input.paymentMethod,
    quantity: 1,
    targetAssets: [{ assetId: input.assetId, units: 1 }],
  }
}

/**
 * Body mua gói PER_PANEL cho các tấm đã chọn: `includeContract` luôn false (không gộp với hợp đồng), `quantity` = tổng `units`,
 * mỗi dòng tấm pin một lần
 */
export function panelPurchaseBody(input: {
  contractId: string
  kind: string
  packageId: string
  selection: PanelSelection
  paymentMethod: PaymentMethod
}): PackagePurchaseRequest {
  return {
    contractId: input.contractId,
    ...packageIds(input.kind, input.packageId),
    includeContract: false,
    paymentMethod: input.paymentMethod,
    quantity: selectionUnits(input.selection),
    targetAssets: targetAssets(input.selection),
  }
}

/**
 * Body mua gói theo hệ thống (PER_INSTALLATION_LEGACY), chỉ khi backend còn bán: không bao giờ kèm `quantity`, `targetAssets`,
 * `renewsSubscriptionId` (backend trả 400 SERVICE_PACKAGE_PRICING_UNIT_VALIDATION_FAILED). Ứng dụng không gộp tiền hợp đồng
 */
export function legacyPurchaseBody(input: {
  contractId: string
  kind: string
  packageId: string
  paymentMethod: PaymentMethod
}): PackagePurchaseRequest {
  return {
    contractId: input.contractId,
    ...packageIds(input.kind, input.packageId),
    includeContract: false,
    paymentMethod: input.paymentMethod,
  }
}

/** Body gia hạn một kỳ PANEL: backend lấy các tấm của kỳ đó (không gửi `targetAssets`), kỳ mới bắt đầu khi kỳ cũ hết */
export function renewalBody(input: {
  contractId: string
  kind: string
  packageId: string
  renewsSubscriptionId: string
  paymentMethod: PaymentMethod
}): PackagePurchaseRequest {
  return {
    contractId: input.contractId,
    ...packageIds(input.kind, input.packageId),
    includeContract: false,
    paymentMethod: input.paymentMethod,
    renewsSubscriptionId: input.renewsSubscriptionId,
  }
}

// ---------- Mua được không ----------

export type PurchaseBlock = 'not-paid' | 'not-handed-over' | 'cancelled' | 'no-panels' | 'kind-blocked' | 'sold-out'

/**
 * Vì sao chưa mua được gói loại này cho công trình, theo đúng cờ backend trả: hợp đồng chưa trả đủ, chưa bàn giao, công trình đã
 * huỷ, chưa có tấm pin, loại gói bị chặn (`blocker`), hết tấm còn mua được. null là mua được
 */
export function purchaseBlock(
  view: Pick<PanelEligibilityView, 'contractFullyPaid' | 'handedOver' | 'reason' | 'panels' | 'kinds'>,
  kind: string,
): PurchaseBlock | null {
  if (!view.contractFullyPaid) return 'not-paid'
  if (!view.handedOver) return 'not-handed-over'
  if (view.reason && /cancelled/i.test(view.reason)) return 'cancelled'
  if (view.panels.length === 0) return 'no-panels'
  const capacity = kindCapacity(view, kind)
  if (!capacity) return 'sold-out'
  if (capacity.blocker) return 'kind-blocked'
  return capacity.availableUnits > 0 ? null : 'sold-out'
}

// ---------- Gia hạn ----------

/** Kỳ gói đang giữ quyền lợi theo backend (SubscriptionStatuses.HoldsTerm) */
const HOLDS_TERM = ['PAID', 'ACTIVE', 'CANCELLATION_REQUESTED']

/**
 * Có nên hiện nút gia hạn: kỳ PANEL đang giữ quyền lợi và còn ngày kết thúc phía trước. Gia hạn được thật hay không vẫn theo
 * `renewableSubscriptionIds` của backend lúc mở màn gia hạn
 */
export function mayRenew(
  s: Pick<PackageSubscriptionView, 'coverageScope' | 'status' | 'endsAt'>,
  now = Date.now(),
): boolean {
  if (s.coverageScope !== 'PANEL' || !HOLDS_TERM.includes(s.status) || !s.endsAt) return false
  return Date.parse(s.endsAt) > now
}

/** Kỳ này có trong danh sách gia hạn được của loại gói đó không */
export const isRenewable = (view: Pick<PanelEligibilityView, 'kinds'>, kind: string, subscriptionId: string) =>
  kindCapacity(view, kind)?.renewableSubscriptionIds.includes(subscriptionId) ?? false

/** Gói PER_PANEL đang bán của một loại, để gia hạn */
export const perPanelPackagesOfKind = (view: Pick<PanelEligibilityView, 'perPanelPackages'>, kind: string) =>
  view.perPanelPackages.filter((p) => p.kind === kind && p.isActive)

/** Gói gia hạn mặc định: gói khách chọn, không thì gói cùng tên kỳ đang gia hạn nếu còn bán, không thì gói duy nhất */
export function renewalPackage<T extends { packageId: string; name: string }>(
  packages: readonly T[],
  picked: string,
  currentName: string | null | undefined,
): T | undefined {
  return (
    packages.find((p) => p.packageId === picked) ??
    packages.find((p) => p.name === currentName) ??
    (packages.length === 1 ? packages[0] : undefined)
  )
}

/** Tấm còn hoạt động của kỳ cũ (backend chỉ gia hạn các tấm này) và số tấm đã thay bị bỏ */
export function renewalPanels(s: Pick<PackageSubscriptionView, 'coveredPanels'>) {
  const all = s.coveredPanels ?? []
  const panels = all.filter((a) => a.assetStatus === 'ACTIVE')
  return {
    panels,
    units: panels.reduce((sum, a) => sum + a.unitCount, 0),
    dropped: all.length - panels.length,
  }
}

// ---------- Gói của tôi ----------

/**
 * Khách tự huỷ được chỉ đơn chưa trả tiền (huỷ ngay). Gói đã trả tiền thì huỷ là xin hoàn tiền, hệ thống không làm nên không mở
 * (backend trả 409 AFTER_SALES_PAID_CANCELLATION_UNSUPPORTED)
 */
export const canCancel = (s: Pick<PackageSubscriptionView, 'status'>) =>
  s.status === 'AWAITING_PAYMENT' || s.status === 'CHECKOUT_EXPIRED'

/** Lần thanh toán còn mở của đơn chờ trả tiền (để mở lại sau khi rời app hoặc khởi động lại) */
export const pendingAttempt = (s: Pick<PackageSubscriptionView, 'status' | 'currentPaymentAttemptId'>) =>
  s.status === 'AWAITING_PAYMENT' ? s.currentPaymentAttemptId : null

// Việc khách cần làm lên đầu, rồi gói đang có hiệu lực, đã xong xuống cuối
const RANK: Record<string, number> = {
  AWAITING_PAYMENT: 0,
  ACTIVE: 1,
  PAID: 2,
  CANCELLATION_REQUESTED: 3,
  CHECKOUT_EXPIRED: 4,
  EXPIRED: 5,
  CANCELLED: 6,
}

export const bySubscriptionRank = <T extends { status: string }>(a: T, b: T) =>
  (RANK[a.status] ?? 7) - (RANK[b.status] ?? 7)

/**
 * Kỳ gói bảo vệ thiên tai, kỳ gia hạn bảo hành (hai loại khách mua và thao tác được) và kỳ gói khác (bảo trì cũ, chỉ xem); việc cần
 * làm lên đầu
 */
export function splitSubscriptions<T extends { kind: string; status: string }>(list: readonly T[]) {
  const sorted = [...list].sort(bySubscriptionRank)
  return {
    disaster: sorted.filter((s) => s.kind === DISASTER_KIND),
    warranty: sorted.filter((s) => s.kind === WARRANTY_EXTENSION_KIND),
    history: sorted.filter((s) => !isSellableKind(s.kind)),
  }
}

/**
 * Trạng thái hiện cho một kỳ gia hạn bảo hành theo ngày backend ghi: chỉ "đang hiệu lực" khi backend báo ACTIVE và đã tới ngày bắt
 * đầu; đã trả mà chưa tới ngày là "đã thanh toán, chưa hiệu lực"; qua ngày kết thúc là hết hiệu lực. Không bao giờ coi là có hiệu
 * lực trước khi thanh toán
 */
export function warrantyTermState(
  s: Pick<PackageSubscriptionView, 'status' | 'startsAt' | 'endsAt'>,
  now = Date.now(),
): 'awaiting-payment' | 'paid-not-effective' | 'effective' | 'ended' | 'other' {
  if (s.status === 'AWAITING_PAYMENT') return 'awaiting-payment'
  const ends = s.endsAt ? Date.parse(s.endsAt) : Number.NaN
  if (s.status === 'EXPIRED') return 'ended'
  if (s.status !== 'PAID' && s.status !== 'ACTIVE') return 'other'
  if (Number.isFinite(ends) && ends <= now) return 'ended'
  const starts = s.startsAt ? Date.parse(s.startsAt) : Number.NaN
  if (s.status === 'ACTIVE' && Number.isFinite(starts) && starts <= now) return 'effective'
  return 'paid-not-effective'
}

// ---------- Thanh toán ----------

/** Link còn trả tiền được (PaymentStatuses.Payable); backend chỉ đối soát với PayOS khi link ở các trạng thái này */
export const isPayableAttempt = (status: string | null | undefined) => status === 'PENDING' || status === 'PROCESSING'

/** Hỏi lại khi link PayOS còn mở (backend đối soát với PayOS mỗi lần đọc) */
export const ONLINE_PAYMENT_POLL_MS = 10_000
/** Tiền mặt chỉ đổi khi kỹ thuật viên xác nhận: hỏi thưa hơn để không tốn hạn mức gọi */
export const CASH_PAYMENT_POLL_MS = 60_000

/** Nhịp hỏi lại một lần thanh toán: chỉ khi còn trả được; đã xong thì thôi */
export function paymentPollMs(attempt: { status: string; method: string } | null | undefined): number | false {
  if (!attempt || !isPayableAttempt(attempt.status)) return false
  return attempt.method === 'CASH' ? CASH_PAYMENT_POLL_MS : ONLINE_PAYMENT_POLL_MS
}
