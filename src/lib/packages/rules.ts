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
// Ứng dụng bán hai loại (backend 97b8329): bảo vệ thiên tai luôn bảo vệ mọi tấm đủ điều kiện của hợp đồng (không chọn tấm, không
// nhập số lượng; backend tính bộ tấm và số tiền) và gia hạn bảo hành (đúng một tấm có serial mỗi đơn). Cả hai gia hạn kỳ được theo
// `renewableSubscriptionIds`. Gói bảo trì đã mua trước đây chỉ để xem.
// Không import giá trị qua "@/" để chạy được bằng node --test

export const DISASTER_KIND = 'DISASTER_PROTECTION'
/** Gói bảo trì định kỳ: đã ngừng bán, không còn lượt hay đặt lịch; kỳ đã mua chỉ để xem */
export const MAINTENANCE_KIND = 'MAINTENANCE'
/** Gia hạn bảo hành theo tấm pin: mỗi đơn đúng một tấm có serial còn bảo hành nhà sản xuất; gia hạn kỳ giữ đúng tấm đó */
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

/** Hai loại khách mua được đều gia hạn kỳ được (gia hạn bảo hành từ backend 96e3608); gói bảo trì cũ thì không */
export const canRenewKind = (kind: string) => isSellableKind(kind)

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
 * Mã gói của đơn theo loại: bảo vệ thiên tai gửi `disasterPackageId`, gia hạn bảo hành gửi `warrantyExtensionPackageId` (không kèm
 * `disasterPackageId`). Gói bảo trì định kỳ đã ngừng bán (backend bỏ `maintenancePackageId`)
 */
const packageIds = (
  kind: string,
  packageId: string,
): Pick<PackagePurchaseRequest, 'disasterPackageId' | 'warrantyExtensionPackageId'> =>
  kind === WARRANTY_EXTENSION_KIND
    ? { warrantyExtensionPackageId: packageId }
    : { disasterPackageId: kind === DISASTER_KIND ? packageId : null }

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

/** Body kỹ thuật viên đặt bảo vệ thiên tai hộ khách: mọi tấm đủ điều kiện, không `targetAssets` / `quantity` */
export const technicianDisasterOrderBody = (input: {
  packageId: string
  paymentMethod: PaymentMethod
}): TechnicianPackageOrderRequest => ({ disasterPackageId: input.packageId, paymentMethod: input.paymentMethod })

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
 * Body mua bảo vệ thiên tai theo tấm pin (backend 1f6e019): luôn bảo vệ mọi tấm đủ điều kiện của hợp đồng nên không gửi
 * `targetAssets` hay `quantity` (backend tự tính bộ tấm và số tiền); không gộp với hợp đồng
 */
export function disasterPurchaseBody(input: {
  contractId: string
  packageId: string
  paymentMethod: PaymentMethod
}): PackagePurchaseRequest {
  return {
    contractId: input.contractId,
    disasterPackageId: input.packageId,
    includeContract: false,
    paymentMethod: input.paymentMethod,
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

/**
 * Body gia hạn một kỳ PANEL (giữ `renewsSubscriptionId`, không bao giờ bỏ để mua mới): không gửi `targetAssets` / `quantity`.
 * Bảo vệ thiên tai: kỳ mới bảo vệ toàn bộ bộ tấm đủ điều kiện hiện tại. Gia hạn bảo hành: đúng tấm của kỳ đang gia hạn. Kỳ mới bắt
 * đầu đúng lúc kỳ cũ hết
 */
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
 * Bảo vệ thiên tai cho cả hợp đồng: số tấm N backend tính (`activePanelUnits`) và số còn mua được (`availableUnits`, bằng N khi
 * chưa tấm nào có kỳ khác, không thì 0). Số tiền tạm tính = đơn giá × N; số phải trả là số trên đơn backend tạo
 */
export function disasterOrder(view: Pick<PanelEligibilityView, 'kinds'>, unitPrice: number) {
  const capacity = kindCapacity(view, DISASTER_KIND)
  const units = capacity?.availableUnits ?? 0
  return { units, eligibleUnits: capacity?.activePanelUnits ?? 0, total: unitPrice * units }
}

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
