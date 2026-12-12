import type { ContractedEquipment, ContractedItem, InstallationProject, Product } from '@/lib/api/types'
import type { Tone } from '@/lib/status'
import { dateOf, formatDay, formatMoment } from './format.ts'

// Công trình lắp đặt theo góc nhìn kỹ thuật viên phụ trách (phần của khách ở lib/installation.ts). Điều kiện bám kiểm tra của backend (RegisterAssetsAsync, ...),
// giống web: nhận / từ chối cần phân công PENDING; bắt đầu, ảnh, thiết bị, báo cáo cần phân công ACCEPTED

type View = InstallationProject

export const REASON_MAX = 500
export const REPORT_MAX = 8000

const STATUS_LABELS: Record<string, string> = {
  PENDING_ASSIGNMENT: 'Chờ xếp kỹ thuật viên',
  PENDING_TECHNICIAN_ACCEPTANCE: 'Chờ bạn nhận việc',
  SCHEDULED: 'Đã nhận, chờ lắp đặt',
  IN_PROGRESS: 'Đang lắp đặt',
  PENDING_CUSTOMER_ACCEPTANCE: 'Chờ khách nghiệm thu',
  REWORK_REQUIRED: 'Cần sửa lại',
  COMPLETED: 'Đã bàn giao',
  CANCELLED: 'Đã huỷ',
}

const STATUS_TONES: Record<string, Tone> = {
  PENDING_TECHNICIAN_ACCEPTANCE: 'danger',
  SCHEDULED: 'success',
  IN_PROGRESS: 'info',
  PENDING_CUSTOMER_ACCEPTANCE: 'info',
  REWORK_REQUIRED: 'danger',
}

export const ASSET_TYPES = [
  { value: 'PANEL', label: 'Tấm pin' },
  { value: 'INVERTER', label: 'Inverter' },
  { value: 'BATTERY', label: 'Pin lưu trữ' },
  { value: 'METER', label: 'Đồng hồ điện' },
  { value: 'OTHER', label: 'Thiết bị khác' },
] as const

/** Lý do chưa bắt đầu được (StartConditionsView.BlockedReason / startBlockedReason / mã lỗi của POST …/start) */
const START_BLOCKED: Record<string, string> = {
  INSTALLATION_CONTRACT_NOT_PAID: 'Hợp đồng chưa hoàn tất ký kết hoặc thanh toán đặt cọc.',
  INSTALLATION_SURVEY_NOT_VALID: 'Khảo sát chưa đủ điều kiện lắp đặt.',
  INSTALLATION_ASSIGNMENT_NOT_ACCEPTED: 'Chưa xác nhận nhiệm vụ.',
  INSTALLATION_INVALID_STATE: 'Dự án chưa ở trạng thái cho phép bắt đầu.',
}

/** Lý do chặn hiện tại theo backend: ưu tiên `startBlockedReason` (gồm cả phân công / trạng thái) */
export const startBlockedCode = (v: Pick<View, 'canStart' | 'startBlockedReason' | 'startConditions'>) =>
  v.canStart ? null : (v.startBlockedReason ?? v.startConditions?.blockedReason ?? 'INSTALLATION_INVALID_STATE')

/** Nút "Bắt đầu lắp đặt" bấm được: backend báo `canStart` cho phân công đang chờ lắp đặt của mình */
export const canStartInstallation = (v: View) => awaitsStart(v) && v.canStart

/** Chờ mình trả lời. Công trình đang làm mà quản lý đổi sang mình thì trạng thái công trình vẫn là IN_PROGRESS */
export const awaitsAnswer = (v: Pick<View, 'myAssignmentStatus'>) => v.myAssignmentStatus === 'PENDING'

export function installationStatus(v: Pick<View, 'myAssignmentStatus' | 'status'>) {
  const status = awaitsAnswer(v) ? 'PENDING_TECHNICIAN_ACCEPTANCE' : v.status
  return { label: STATUS_LABELS[status] ?? status, tone: STATUS_TONES[status] ?? ('neutral' as Tone) }
}

export type InstallationGroup = 'pending' | 'active' | 'done'

export function installationGroup(v: Pick<View, 'myAssignmentStatus' | 'status'>): InstallationGroup {
  if (awaitsAnswer(v)) return 'pending'
  if (v.myAssignmentStatus === 'COMPLETED' || v.status === 'COMPLETED' || v.status === 'CANCELLED') return 'done'
  return 'active'
}

/** Việc kỹ thuật viên phải làm ngay: trả lời phân công, hoặc sửa lại theo yêu cầu */
export const needsAction = (v: Pick<View, 'myAssignmentStatus' | 'status'>) =>
  awaitsAnswer(v) || (v.myAssignmentStatus === 'ACCEPTED' && v.status === 'REWORK_REQUIRED')

/** Backend từ chối nhận việc khi khung giờ được giao đã qua */
export const assignmentEnded = (v: Pick<View, 'endsAt'>, now: number) => new Date(v.endsAt).getTime() <= now

export const awaitsStart = (v: View) => v.myAssignmentStatus === 'ACCEPTED' && v.status === 'SCHEDULED'

/** Đang làm: thêm ảnh, ghi thiết bị, gửi báo cáo */
export const canWork = (v: View) =>
  v.myAssignmentStatus === 'ACCEPTED' && (v.status === 'IN_PROGRESS' || v.status === 'REWORK_REQUIRED')

/** Hiện ảnh và thiết bị khi đã bắt đầu hoặc đã có dữ liệu */
export const showsWork = (v: View) => Boolean(v.startedAt) || v.evidence.length > 0 || v.assets.length > 0

export const roundPhotoCount = (v: View) => v.evidence.filter((e) => e.round === v.currentRound).length

export const startBlockedText = (code: string | null | undefined) =>
  code ? (START_BLOCKED[code] ?? 'Chưa bắt đầu lắp đặt được.') : null

/** Câu báo khi POST …/start bị từ chối; null với lỗi không thuộc điều kiện bắt đầu */
export const startErrorText = (code: string | null | undefined) => (code ? (START_BLOCKED[code] ?? null) : null)

/** Báo cáo cần ít nhất một tấm pin và một inverter (trừ khi công trình không bắt buộc) */
export const missingAssetTypes = (v: Pick<View, 'assets' | 'requiresPanelAndInverterAssets'>) =>
  v.requiresPanelAndInverterAssets === false
    ? []
    : ['PANEL', 'INVERTER'].filter((type) => !v.assets.some((a) => a.assetType === type))

/** Thiết bị lắp khác hợp đồng chưa được quản lý duyệt thì backend chưa nhận báo cáo */
export const awaitsSubstitutionApproval = (v: Pick<View, 'equipment'>) =>
  v.equipment?.status === 'SUBSTITUTION_APPROVAL_REQUIRED'

/** Lần sửa lại gần nhất */
export const latestRework = (v: Pick<View, 'acceptances'>) =>
  [...v.acceptances].reverse().find((a) => a.decision === 'REWORK_REQUESTED') ?? null

/** Việc tiếp theo của kỹ thuật viên, đỏ khi phải làm ngay */
/** Câu nhắc việc tiếp theo; chuỗi rỗng khi trạng thái và nút trên màn đã nói đủ */
export function nextStep(v: View, now: number): { text: string; tone: Tone } {
  if (awaitsAnswer(v))
    return assignmentEnded(v, now)
      ? { text: 'Quá khung giờ được giao, báo quản lý xếp lại hoặc từ chối.', tone: 'warning' }
      : { text: '', tone: 'danger' }
  if (v.status === 'SCHEDULED') {
    const code = startBlockedCode(v)
    return code === null ? { text: '', tone: 'danger' } : { text: startBlockedText(code)!, tone: 'info' }
  }
  const ready = roundPhotoCount(v) > 0 && missingAssetTypes(v).length === 0
  if (canWork(v) && ready && awaitsSubstitutionApproval(v))
    return { text: 'Thiết bị chưa khớp hợp đồng: ghi đủ hoặc chờ quản lý duyệt.', tone: 'info' }
  if (v.status === 'REWORK_REQUIRED') {
    const rework = latestRework(v)
    const who = rework?.decidedBy === 'STAFF' ? 'Quản lý trả về' : 'Khách yêu cầu sửa'
    return {
      text: `${who}${rework?.reason ? `: ${rework.reason}` : ''}. Chụp ảnh lượt ${v.currentRound} rồi gửi lại báo cáo.`,
      tone: 'danger',
    }
  }
  return { text: '', tone: 'neutral' }
}

export type InstallationStep = { detail: string; done: boolean; action: string; primary: boolean }

/** Bước "Lắp đặt" trong các bước tại công trình. Lịch thi công được xác nhận thì backend lập dự án và phân công kỹ thuật viên đã hẹn;
 * bắt đầu, ảnh, thiết bị, báo cáo làm ở màn công trình. `primary` khi đang đến lượt mình làm */
export function installationStepText(v: View): InstallationStep {
  const open = (detail: string, primary: boolean): InstallationStep => ({
    detail,
    done: false,
    action: 'Mở công trình',
    primary,
  })
  if (awaitsAnswer(v))
    return {
      detail: `Được giao lắp đặt ${formatMoment(v.startsAt)} đến ${formatMoment(v.endsAt)}. Nhận hoặc từ chối việc.`,
      done: false,
      action: 'Trả lời phân công',
      primary: true,
    }
  switch (v.status) {
    case 'SCHEDULED':
      if (canStartInstallation(v))
        return open(`Lắp đặt từ ${formatDay(dateOf(v.startsAt))}. Tới công trình thì bấm "Bắt đầu lắp đặt".`, true)
      return open(startBlockedText(startBlockedCode(v)) ?? 'Chưa bắt đầu được.', false)
    case 'IN_PROGRESS':
      return open(
        `Đang lắp đặt từ ${formatMoment(v.startedAt)}. Thêm ảnh, ghi thiết bị rồi gửi báo cáo hoàn thành.`,
        true,
      )
    case 'REWORK_REQUIRED':
      return open(nextStep(v, 0).text, true)
    case 'PENDING_CUSTOMER_ACCEPTANCE':
      return {
        detail: `Đã gửi báo cáo lúc ${formatMoment(v.acceptanceRequestedAt)}, chờ khách nghiệm thu.`,
        done: false,
        action: 'Xem công trình',
        primary: false,
      }
    case 'COMPLETED':
      return {
        detail: `Khách đã nghiệm thu${v.completedAt ? ` lúc ${formatMoment(v.completedAt)}` : ''}.`,
        done: true,
        action: 'Xem công trình',
        primary: false,
      }
    default:
      return { detail: `${installationStatus(v).label}.`, done: false, action: 'Xem công trình', primary: false }
  }
}

const SERVICE_TYPES = new Set(['INSTALLATION_LABOR', 'TRANSPORT', 'OTHER_SERVICE'])

/** Sản phẩm hợp với loại thiết bị: tấm pin là SOLAR_PANEL, inverter là INVERTER, loại khác là hàng không phải dịch vụ */
export function productFitsAsset(assetType: string, productType: string | null | undefined) {
  const type = (productType ?? '').trim().toUpperCase()
  if (!type) return false
  if (assetType === 'PANEL') return type === 'SOLAR_PANEL'
  if (assetType === 'INVERTER') return type === 'INVERTER'
  return !SERVICE_TYPES.has(type)
}

/** Sản phẩm đang bán hợp loại, thiết bị trong hợp đồng lên đầu */
export function productsForAsset(products: readonly Product[], assetType: string, contractedIds: readonly string[]) {
  const contracted = new Set(contractedIds)
  return products
    .filter(
      (p) =>
        p.id && (!p.status || p.status.trim().toUpperCase() === 'ACTIVE') && productFitsAsset(assetType, p.productType),
    )
    .sort((a, b) => Number(!contracted.has(a.id!)) - Number(!contracted.has(b.id!)))
}

/** Hãng và model của một sản phẩm danh mục khi ghi thiết bị, như web: model trống thì lấy tên, rồi mã */
export function catalogIdentity(product: {
  brand?: string | null
  model?: string | null
  name?: string | null
  sku?: string | null
}) {
  return {
    manufacturer: product.brand?.trim() || '',
    model: product.model?.trim() || product.name?.trim() || product.sku?.trim() || '',
  }
}

// ---------- Số lượng theo hợp đồng, serial, điều kiện báo hoàn thành ----------
// Bám AuthorizedQuantityProblemAsync và ReportCompletionAsync của backend 0ff75df: mỗi loại tấm pin / inverter có trong hợp đồng
// không được ghi quá tổng số của loại đó (đổi model chỉ là thay thế, không cộng thêm); hợp đồng không có loại đó thì không giới hạn.
// Báo hoàn thành cần mọi tấm pin, inverter có serial riêng; lô đếm số chỉ là ghi tạm

type Asset = View['assets'][number]

const SERIAL_TYPES = ['PANEL', 'INVERTER'] as const
const PRODUCT_ASSET_TYPE: Record<string, string> = { SOLAR_PANEL: 'PANEL', INVERTER: 'INVERTER' }

/** Loại thiết bị bị giới hạn theo hợp đồng của một mã loại sản phẩm; null với loại khác */
export const limitedAssetType = (productType: string | null | undefined) =>
  PRODUCT_ASSET_TYPE[(productType ?? '').trim().toUpperCase()] ?? null

export type TypeQuota = {
  assetType: string
  /** Tổng số theo hợp đồng (làm tròn xuống); null là không giới hạn hoặc chưa tải được hợp đồng */
  authorized: number | null
  /** Số thiết bị đã ghi, lô tính đủ số lượng */
  registered: number
  /** Số thiết bị đã có serial riêng */
  serialized: number
  /** Số thiết bị còn trong lô đếm số */
  unidentified: number
  /** Còn được ghi thêm; âm là đang ghi quá (dữ liệu cũ) */
  remaining: number | null
}

export function typeQuota(
  assets: readonly Pick<Asset, 'assetType' | 'serialNumber' | 'quantity'>[],
  items: readonly Pick<ContractedItem, 'productType' | 'contractedQuantity'>[] | null,
  assetType: string,
): TypeQuota {
  const mine = assets.filter((a) => a.assetType === assetType)
  const registered = mine.reduce((sum, a) => sum + a.quantity, 0)
  const serialized = mine.filter((a) => a.serialNumber).reduce((sum, a) => sum + a.quantity, 0)
  const contracted = (items ?? []).filter((i) => limitedAssetType(i.productType) === assetType)
  const authorized =
    items && contracted.length > 0 ? Math.floor(contracted.reduce((sum, i) => sum + i.contractedQuantity, 0)) : null
  return {
    assetType,
    authorized,
    registered,
    serialized,
    unidentified: registered - serialized,
    remaining: authorized === null ? null : authorized - registered,
  }
}

/**
 * Sửa một dòng thiết bị: backend chỉ từ chối khi làm tổng của loại vượt hợp đồng và lớn hơn trước khi sửa (giảm số ghi quá của dữ
 * liệu cũ luôn được). Trả câu báo lỗi hoặc null
 */
export function correctionQuantityError(quota: TypeQuota, before: number, after: number) {
  if (quota.authorized === null) return null
  const will = quota.registered - before + after
  return will > quota.authorized && will > quota.registered
    ? `Hợp đồng cho phép ${quota.authorized}, sửa thành ${after} thì tổng là ${will}.`
    : null
}

/** Một thẻ thiết bị trên màn: một sản phẩm của hợp đồng, hoặc thiết bị ghi ngoài hợp đồng */
export type EquipmentCard = {
  key: string
  assetType: string
  productId: string | null
  name: string
  manufacturer: string
  model: string
  unit: string
  warrantyMonths: number | null
  /** Số theo hợp đồng của sản phẩm này; null khi ngoài hợp đồng */
  contracted: number | null
  registered: number
  serialized: number
  unidentified: number
  rows: Asset[]
  /** Ghi mới được (sản phẩm còn trong danh mục) */
  registrable: boolean
}

/**
 * Hiện nút "Ghi thiết bị" trên thẻ: sản phẩm còn ghi mới được, loại chưa hết số hợp đồng (`remaining` của tấm pin / inverter; null là
 * loại không giới hạn) và thẻ chưa đủ số hợp đồng của chính sản phẩm đó. Thiết bị ghi thêm ngoài số hợp đồng (pin lưu trữ dự phòng…)
 * vẫn ghi được bằng "Ghi thiết bị khác"; backend chỉ chặn vượt số với tấm pin và inverter
 */
export function cardCanRegister(
  card: Pick<EquipmentCard, 'registrable' | 'contracted' | 'registered'>,
  remaining: number | null,
) {
  if (!card.registrable) return false
  if (remaining !== null && remaining <= 0) return false
  return card.contracted === null || card.registered < card.contracted
}

function cardFromRows(
  key: string,
  rows: Asset[],
  base: Omit<EquipmentCard, 'key' | 'rows' | 'registered' | 'serialized' | 'unidentified'>,
): EquipmentCard {
  const registered = rows.reduce((sum, a) => sum + a.quantity, 0)
  const serialized = rows.filter((a) => a.serialNumber).reduce((sum, a) => sum + a.quantity, 0)
  return { key, rows, registered, serialized, unidentified: registered - serialized, ...base }
}

type CatalogEntry = Pick<Product, 'id' | 'brand' | 'model' | 'name' | 'sku'>

/**
 * Hãng, model ghi cho một sản phẩm hợp đồng: theo danh mục như web (hãng cùng serial là khoá chống trùng, hai bên phải ghi giống nhau),
 * danh mục chưa tải thì theo dòng báo giá, rồi theo thiết bị đã ghi. Hãng vẫn trống thì hộp ghi cho nhập tay
 */
function contractedIdentity(item: ContractedItem, catalog: CatalogEntry | undefined, row: Asset | undefined) {
  const fromCatalog = catalog ? catalogIdentity(catalog) : null
  return {
    manufacturer: fromCatalog?.manufacturer || item.brand?.trim() || row?.manufacturer.trim() || '',
    model: fromCatalog?.model || item.model?.trim() || row?.model.trim() || catalogIdentity(item).model,
  }
}

/**
 * Thẻ theo sản phẩm hợp đồng (thiết bị, không phải vật tư) rồi tới thiết bị ngoài hợp đồng; chưa tải được hợp đồng thì theo dòng đã ghi.
 * `catalog`: sản phẩm danh mục đã tải, để lấy hãng / model như web
 */
export function equipmentCards(
  assets: readonly Asset[],
  contracted: ContractedEquipment | null | undefined,
  catalog: readonly CatalogEntry[] = [],
): EquipmentCard[] {
  const byId = new Map(catalog.filter((p) => p.id).map((p) => [p.id!, p] as const))
  const used = new Set<string>()
  const cards: EquipmentCard[] = []
  for (const item of contracted?.items ?? []) {
    if (item.trackingKind === 'MATERIAL') continue
    const rows = assets.filter((a) => a.productId === item.productId)
    rows.forEach((a) => used.add(a.assetId))
    const identity = contractedIdentity(item, byId.get(item.productId), rows[0])
    cards.push(
      cardFromRows(`product:${item.productId}`, rows, {
        assetType: item.assetType ?? limitedAssetType(item.productType) ?? 'OTHER',
        productId: item.productId,
        name: item.name,
        manufacturer: identity.manufacturer,
        model: identity.model,
        unit: item.unit,
        warrantyMonths: item.warrantyMonths ?? null,
        contracted: item.contractedQuantity,
        registrable: item.registrable !== false && item.inCatalog !== false,
      }),
    )
  }
  const groups = new Map<string, Asset[]>()
  for (const a of assets) {
    if (used.has(a.assetId)) continue
    const key = a.productId ? `product:${a.productId}` : `other:${a.assetType}|${a.manufacturer}|${a.model}`
    groups.set(key, [...(groups.get(key) ?? []), a])
  }
  for (const [key, rows] of groups) {
    const first = rows[0]!
    cards.push(
      cardFromRows(key, rows, {
        assetType: first.assetType,
        productId: first.productId,
        name: `${first.manufacturer} ${first.model}`.trim(),
        manufacturer: first.manufacturer,
        model: first.model,
        unit: '',
        warrantyMonths: first.warrantyMonths,
        contracted: null,
        registrable: Boolean(first.productId),
      }),
    )
  }
  return cards
}

export type CompletionCheck = { key: string; ok: boolean; blocking: boolean; text: string }

const typeWord = (assetType: string) => (assetType === 'PANEL' ? 'tấm pin' : 'inverter')

/** "4 tấm pin, 1 inverter" */
export function unitsText(counts: readonly { assetType: string; units: number }[]) {
  return counts
    .filter((c) => c.units > 0)
    .map((c) => `${c.units.toLocaleString('vi-VN')} ${typeWord(c.assetType)}`)
    .join(', ')
}

/**
 * Điều kiện báo hoàn thành, theo thứ tự backend kiểm: ảnh lượt này, có tấm pin và inverter, thiết bị khác hợp đồng đã được duyệt,
 * không vượt số lượng, mọi tấm pin / inverter có serial. Vật tư không chặn (backend không bắt), chỉ nhắc
 */
export function completionChecklist(view: View, contracted: ContractedEquipment | null | undefined): CompletionCheck[] {
  const checks: CompletionCheck[] = []
  const photos = roundPhotoCount(view)
  checks.push({
    key: 'photos',
    ok: photos > 0,
    blocking: true,
    text: photos > 0 ? `Ảnh lượt ${view.currentRound}: ${photos}` : `Chưa có ảnh lượt ${view.currentRound}`,
  })
  const missing = missingAssetTypes(view)
  if (view.requiresPanelAndInverterAssets !== false)
    checks.push({
      key: 'assets',
      ok: missing.length === 0,
      blocking: true,
      text: missing.length === 0 ? 'Đã ghi tấm pin và inverter' : `Chưa ghi ${missing.map(typeWord).join(', ')}`,
    })
  if (view.equipment?.status === 'SUBSTITUTION_APPROVAL_REQUIRED')
    checks.push({ key: 'substitution', ok: false, blocking: true, text: 'Thiết bị khác hợp đồng, chờ quản lý duyệt' })
  else if (view.equipment?.status === 'SUBSTITUTION_APPROVED')
    checks.push({ key: 'substitution', ok: true, blocking: true, text: 'Quản lý đã duyệt thiết bị thay' })
  const items = contracted?.items ?? null
  const quotas = SERIAL_TYPES.map((type) => typeQuota(view.assets, items, type))
  for (const q of quotas)
    if (q.remaining !== null && q.remaining < 0)
      checks.push({
        key: `quantity:${q.assetType}`,
        ok: false,
        blocking: true,
        text: `Ghi ${q.registered} ${typeWord(q.assetType)}, hợp đồng ${q.authorized}: sửa hoặc xoá dòng ghi nhầm`,
      })
  const unidentified = unitsText(quotas.map((q) => ({ assetType: q.assetType, units: q.unidentified })))
  if (unidentified)
    checks.push({ key: 'serials', ok: false, blocking: true, text: `Còn ${unidentified} chưa có serial` })
  else if (quotas.some((q) => q.registered > 0))
    checks.push({ key: 'serials', ok: true, blocking: true, text: 'Tấm pin, inverter đều có serial' })
  const materials = (items ?? []).filter((i) => i.trackingKind === 'MATERIAL')
  if (materials.length > 0) {
    const open = materials.filter((i) => i.actualQuantity === null).length
    checks.push({
      key: 'materials',
      ok: open === 0,
      blocking: false,
      text: open === 0 ? 'Đã ghi vật tư' : `Còn ${open} vật tư chưa ghi số dùng (không bắt buộc)`,
    })
  }
  return checks
}

/** Gửi được báo cáo khi mọi điều kiện bắt buộc đã đạt (nội dung báo cáo kiểm riêng) */
export const completionReady = (checks: readonly CompletionCheck[]) => checks.every((c) => c.ok || !c.blocking)

/** Lô đếm số của tấm pin / inverter (phải bổ sung serial trước khi báo hoàn thành) */
export const temporaryLots = (assets: readonly Asset[]) =>
  assets.filter((a) => !a.serialNumber && (SERIAL_TYPES as readonly string[]).includes(a.assetType))
