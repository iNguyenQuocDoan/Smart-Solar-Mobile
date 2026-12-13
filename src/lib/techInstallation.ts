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

/**
 * Báo cáo cần ít nhất một tấm pin và một inverter (trừ khi công trình không bắt buộc). Từ backend 9b9a1c5 luật này chỉ còn cho hợp đồng cũ
 * không có thiết bị danh mục: hợp đồng có thiết bị thì hoàn thành đúng thiết bị đã ký (có thể chỉ một thiết bị, như mua thay thế)
 */
export const missingAssetTypes = (
  v: Pick<View, 'assets' | 'requiresPanelAndInverterAssets'>,
  contracted?: Pick<ContractedEquipment, 'items'> | null,
) =>
  v.requiresPanelAndInverterAssets === false || hasSignedEquipment(contracted)
    ? []
    : ['PANEL', 'INVERTER'].filter((type) => !v.assets.some((a) => a.assetType === type))

/**
 * Đang lắp khác hợp đồng đã ký (backend 9b9a1c5 bỏ duyệt đổi thiết bị): phải lắp và ghi đúng sản phẩm, số lượng của hợp đồng. Duyệt cũ
 * (SUBSTITUTION_APPROVED) chỉ còn là lịch sử của công trình đã bàn giao
 */
export const contractMismatch = (v: Pick<View, 'equipment'>) => v.equipment?.status === 'CONTRACT_MISMATCH'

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
  if (canWork(v) && ready && contractMismatch(v))
    return { text: 'Thiết bị chưa khớp hợp đồng: lắp và ghi đúng sản phẩm, số lượng đã ký.', tone: 'info' }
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

/** Loại thiết bị theo dõi từng chiếc và mã loại sản phẩm danh mục của nó (AssetMatchesProduct của backend) */
const TRACKED_PRODUCT: Record<string, string> = {
  PANEL: 'SOLAR_PANEL',
  INVERTER: 'INVERTER',
  BATTERY: 'BATTERY',
  METER: 'METER',
}
export const isTrackedAsset = (assetType: string) => assetType in TRACKED_PRODUCT

/**
 * Sản phẩm hợp với loại thiết bị: tấm pin là SOLAR_PANEL, inverter là INVERTER, pin lưu trữ là BATTERY, đồng hồ điện là METER; thiết bị
 * khác không được là dịch vụ hay một loại thiết bị theo dõi
 */
export function productFitsAsset(assetType: string, productType: string | null | undefined) {
  const type = (productType ?? '').trim().toUpperCase()
  if (!type) return false
  const tracked = TRACKED_PRODUCT[assetType]
  if (tracked) return type === tracked
  return !SERVICE_TYPES.has(type) && !Object.values(TRACKED_PRODUCT).includes(type)
}

/** Hợp đồng đã ký có thiết bị danh mục: thiết bị lắp phải đúng sản phẩm, số lượng đó (không đổi sang sản phẩm khác) */
export const hasSignedEquipment = (contracted: Pick<ContractedEquipment, 'items'> | null | undefined) =>
  (contracted?.items ?? []).some((i) => i.trackingKind !== 'MATERIAL' && limitedAssetType(i.productType) !== null)

/**
 * Sản phẩm chọn được khi ghi thiết bị. Hợp đồng có thiết bị danh mục thì tấm pin / inverter / pin lưu trữ / đồng hồ điện chỉ là sản phẩm
 * hợp đồng cùng loại (backend 409 INSTALLATION_EQUIPMENT_NOT_CONTRACTED); hợp đồng cũ không có thiết bị danh mục thì mọi sản phẩm đang
 * bán hợp loại. Thiết bị khác: hàng đang bán không phải dịch vụ hay thiết bị theo dõi
 */
export function productsForAsset(
  products: readonly Product[],
  assetType: string,
  contracted: Pick<ContractedEquipment, 'items'> | null | undefined,
) {
  const signed = isTrackedAsset(assetType) && hasSignedEquipment(contracted)
  const allowed = new Set(
    (contracted?.items ?? []).filter((i) => limitedAssetType(i.productType) === assetType).map((i) => i.productId),
  )
  return products.filter(
    (p) =>
      p.id &&
      productFitsAsset(assetType, p.productType) &&
      (signed ? allowed.has(p.id) : !p.status || p.status.trim().toUpperCase() === 'ACTIVE'),
  )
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
// Bám AuthorizedQuantityProblemAsync, SignedEquipmentDifferencesAsync và ReportCompletionAsync của backend 9b9a1c5: hợp đồng đã ký cố
// định sản phẩm và số lượng của tấm pin, inverter, pin lưu trữ, đồng hồ điện; mỗi sản phẩm không ghi quá số hợp đồng, không ghi sản
// phẩm ngoài hợp đồng, báo hoàn thành cần đúng đủ số. Báo hoàn thành cần mọi tấm pin, inverter có serial riêng; lô đếm số chỉ là ghi tạm

type Asset = View['assets'][number]

const SERIAL_TYPES = ['PANEL', 'INVERTER'] as const
const PRODUCT_ASSET_TYPE: Record<string, string> = {
  SOLAR_PANEL: 'PANEL',
  INVERTER: 'INVERTER',
  BATTERY: 'BATTERY',
  METER: 'METER',
}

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
 * Số ghi của một sản phẩm hợp đồng (CorrectionQuantityProblemAsync / AuthorizedQuantityProblemAsync tính theo từng sản phẩm). Hợp đồng
 * cũ không có thiết bị danh mục, hoặc thiết bị khác (không theo dõi) thì không giới hạn; thiết bị theo dõi mà sản phẩm không có trong
 * hợp đồng thì không ghi thêm được (`authorized` 0)
 */
export function productQuota(
  assets: readonly Pick<Asset, 'assetType' | 'serialNumber' | 'quantity' | 'productId'>[],
  contracted: Pick<ContractedEquipment, 'items'> | null | undefined,
  assetType: string,
  productId: string | null,
): TypeQuota {
  const mine = productId ? assets.filter((a) => a.productId === productId) : []
  const registered = mine.reduce((sum, a) => sum + a.quantity, 0)
  const serialized = mine.filter((a) => a.serialNumber).reduce((sum, a) => sum + a.quantity, 0)
  const line = productId
    ? (contracted?.items ?? []).find((i) => i.productId === productId && limitedAssetType(i.productType) === assetType)
    : undefined
  const authorized =
    !isTrackedAsset(assetType) || !hasSignedEquipment(contracted)
      ? null
      : line
        ? Math.floor(line.contractedQuantity)
        : 0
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
 * Sửa một dòng thiết bị: backend chỉ từ chối khi làm tổng của sản phẩm vượt hợp đồng và lớn hơn trước khi sửa (giảm số ghi quá của dữ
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
 * Hiện nút "Ghi thiết bị" trên thẻ: sản phẩm còn ghi mới được và chưa đủ số hợp đồng của chính sản phẩm đó. Thẻ ngoài hợp đồng chỉ ghi
 * thêm được khi là thiết bị khác (không theo dõi) hoặc hợp đồng cũ không có thiết bị danh mục
 */
export function cardCanRegister(
  card: Pick<EquipmentCard, 'registrable' | 'contracted' | 'registered' | 'assetType'>,
  signed: boolean,
) {
  if (!card.registrable) return false
  if (card.contracted !== null) return card.registered < Math.floor(card.contracted)
  return !signed || !isTrackedAsset(card.assetType)
}

/** Một chênh lệch với hợp đồng đã ký (`details.differences[]` của INSTALLATION_CONTRACTED_EQUIPMENT_MISMATCH) */
export type EquipmentDifference = {
  productId: string
  productType: string
  name: string | null
  contractedQuantity: number
  installedQuantity: number
}

/**
 * Chênh lệch giữa thiết bị đã ghi và hợp đồng đã ký, như SignedEquipmentDifferencesAsync: sản phẩm hợp đồng ghi khác số, hoặc thiết bị
 * theo dõi không phải sản phẩm hợp đồng. Hợp đồng cũ không có thiết bị danh mục thì không so
 */
export function signedDifferences(
  assets: readonly Pick<Asset, 'assetType' | 'quantity' | 'productId' | 'model'>[],
  contracted: Pick<ContractedEquipment, 'items'> | null | undefined,
): EquipmentDifference[] {
  if (!hasSignedEquipment(contracted)) return []
  const lines = (contracted?.items ?? []).filter((i) => limitedAssetType(i.productType) !== null)
  const tracked = assets.filter((a) => isTrackedAsset(a.assetType))
  const differences: EquipmentDifference[] = lines
    .map((i) => ({
      productId: i.productId,
      productType: i.productType,
      name: i.name,
      contractedQuantity: Math.floor(i.contractedQuantity),
      installedQuantity: tracked.filter((a) => a.productId === i.productId).reduce((sum, a) => sum + a.quantity, 0),
    }))
    .filter((d) => d.installedQuantity !== d.contractedQuantity)
  const outside = new Map<string, EquipmentDifference>()
  for (const a of tracked) {
    if (a.productId && lines.some((i) => i.productId === a.productId)) continue
    const key = `${a.productId ?? ''}|${a.assetType}`
    const d = outside.get(key) ?? {
      productId: a.productId ?? '',
      productType: a.assetType,
      name: a.model,
      contractedQuantity: 0,
      installedQuantity: 0,
    }
    outside.set(key, { ...d, installedQuantity: d.installedQuantity + a.quantity })
  }
  return [...differences, ...outside.values()]
}

/** "Tấm pin 550W: hợp đồng 10, đã ghi 8" cho từng chênh lệch */
export const differenceText = (d: EquipmentDifference) =>
  `${d.name?.trim() || d.productType}: hợp đồng ${d.contractedQuantity.toLocaleString('vi-VN')}, đã ghi ${d.installedQuantity.toLocaleString('vi-VN')}`

/** `details.differences` của lỗi INSTALLATION_CONTRACTED_EQUIPMENT_MISMATCH; rỗng khi không đọc được */
export function mismatchDifferences(details: unknown): EquipmentDifference[] {
  const list = details && typeof details === 'object' ? (details as { differences?: unknown }).differences : null
  if (!Array.isArray(list)) return []
  return list.flatMap((x: unknown) => {
    if (!x || typeof x !== 'object') return []
    const d = x as Record<string, unknown>
    if (typeof d.contractedQuantity !== 'number' || typeof d.installedQuantity !== 'number') return []
    return [
      {
        productId: typeof d.productId === 'string' ? d.productId : '',
        productType: typeof d.productType === 'string' ? d.productType : '',
        name: typeof d.name === 'string' ? d.name : null,
        contractedQuantity: d.contractedQuantity,
        installedQuantity: d.installedQuantity,
      },
    ]
  })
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
 * Điều kiện báo hoàn thành, theo thứ tự backend kiểm: ảnh lượt này, có tấm pin và inverter (chỉ hợp đồng cũ), đúng sản phẩm và số lượng
 * của hợp đồng đã ký, mọi tấm pin / inverter có serial. Vật tư không chặn (backend không bắt), chỉ nhắc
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
  const missing = missingAssetTypes(view, contracted)
  if (view.requiresPanelAndInverterAssets !== false && !hasSignedEquipment(contracted))
    checks.push({
      key: 'assets',
      ok: missing.length === 0,
      blocking: true,
      text: missing.length === 0 ? 'Đã ghi tấm pin và inverter' : `Chưa ghi ${missing.map(typeWord).join(', ')}`,
    })
  const items = contracted?.items ?? null
  if (hasSignedEquipment(contracted)) {
    const differences = signedDifferences(view.assets, contracted)
    checks.push(
      differences.length === 0
        ? { key: 'contract', ok: true, blocking: true, text: 'Thiết bị đúng sản phẩm và số lượng hợp đồng' }
        : {
            key: 'contract',
            ok: false,
            blocking: true,
            text: `Chưa khớp hợp đồng. ${differences.map(differenceText).join('; ')}`,
          },
    )
  } else if (contractMismatch(view))
    checks.push({ key: 'contract', ok: false, blocking: true, text: 'Thiết bị chưa khớp hợp đồng đã ký' })
  const quotas = SERIAL_TYPES.map((type) => typeQuota(view.assets, items, type))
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
