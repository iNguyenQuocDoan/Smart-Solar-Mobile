import type { PickedImage } from '@/lib/api/files'
import type { ServiceItemDiagnosisView } from '@/lib/api/businessV3'
import type { InstalledAsset, PickupItem, PickupReceipt, ServiceItem } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Thiết bị mang đi sửa / bảo hành, chép luật từ web (smart-solar pickupRules.ts): kỹ thuật viên lập phiếu nhận trong buổi sửa,
// khách xác nhận, Smart Solar ghi kết quả sửa trên web, backend tự xét đổi mới miễn phí, khách đặt lịch và kỹ thuật viên lắp lại. Giới hạn chữ theo backend

export const PICKUP_MAX_ITEMS = 50
export const DESTINATION_NAME_MAX = 200
export const CONDITION_MAX = 500
export const FAULT_MAX = 1000
export const PICKUP_NOTES_MAX = 1000
export const CANCEL_REASON_MAX = 500
export const SERIAL_MAX = 100
export const RETURN_NOTE_MAX = 500
export const ACK_NOTE_MAX = 500

export const DESTINATIONS: Record<string, string> = {
  MANUFACTURER: 'Hãng sản xuất',
  SERVICE_CENTER: 'Trung tâm bảo hành',
  COMPANY_WORKSHOP: 'Xưởng Smart Solar',
}

export const destinationLabel = (type: string) => DESTINATIONS[type] ?? type

export function receiptStatus(status: string): { label: string; tone: Tone } {
  if (status === 'PENDING_ACKNOWLEDGEMENT') return { label: 'Chờ khách xác nhận', tone: 'warning' }
  if (status === 'CONFIRMED') return { label: 'Khách đã xác nhận', tone: 'info' }
  if (status === 'CANCELLED') return { label: 'Đã rút phiếu', tone: 'neutral' }
  return { label: status, tone: 'neutral' }
}

/** Tình trạng một thiết bị của phiếu, cùng câu cho khách và kỹ thuật viên */
export function pickupItemState(
  item: PickupItem,
  receipt: Pick<PickupReceipt, 'status'>,
): { label: string; tone: Tone } {
  if (item.status === 'CANCELLED' || receipt.status === 'CANCELLED') return { label: 'Không mang đi', tone: 'neutral' }
  if (item.status === 'RETURNED')
    return item.repairOutcome === 'NOT_REPAIRED'
      ? { label: 'Đã trả lại nguyên trạng, chưa sửa', tone: 'neutral' }
      : { label: 'Đã lắp lại', tone: 'success' }
  if (item.status === 'REPLACED') return { label: 'Đã lắp thiết bị thay thế', tone: 'success' }
  if (receipt.status === 'PENDING_ACKNOWLEDGEMENT') return { label: 'Chờ khách xác nhận giao', tone: 'warning' }
  const booked = item.returnBookedAt ? ', đã đặt lịch lắp' : ''
  if (item.repairOutcome === 'REPAIRED') return { label: `Đã sửa xong, chờ lắp lại${booked}`, tone: 'info' }
  if (item.repairOutcome === 'REPLACED_BY_MANUFACTURER' || item.replacement)
    return { label: `Đã có thiết bị thay thế, chờ lắp${booked}`, tone: 'info' }
  if (item.repairOutcome === 'NOT_REPAIRED') return notRepairedState(item)
  return { label: item.label ?? 'Đang ở nơi sửa', tone: 'info' }
}

/**
 * Không sửa được, theo `replacementBlocker` backend tự tính: được đổi mới miễn phí (chờ thiết bị thay cùng sản phẩm), đang xác minh
 * điều kiện đổi mới (kỹ thuật viên ghi dữ kiện), hoặc không được đổi mới (trả nguyên trạng, khách mua thiết bị mới qua khảo sát)
 */
export function notRepairedState(item: Pick<PickupItem, 'replacementBlocker' | 'unrepairedReturnAuthorizedAt'>): {
  label: string
  tone: Tone
} {
  if (item.replacementBlocker === 'AWAITING_REPLACEMENT_DEVICE')
    return { label: 'Được đổi mới miễn phí, chờ thiết bị thay thế', tone: 'info' }
  if (item.replacementBlocker === 'ENTITLEMENT_INFORMATION_REQUIRED')
    return { label: 'Không sửa được, đang xác minh điều kiện đổi mới', tone: 'warning' }
  if (item.unrepairedReturnAuthorizedAt) return { label: 'Không sửa được, sẽ trả lại nguyên trạng', tone: 'warning' }
  if (item.replacementBlocker === 'RESOLUTION_REQUIRED')
    return { label: 'Không sửa được, không thuộc diện đổi mới miễn phí', tone: 'warning' }
  return { label: 'Không sửa được, Smart Solar đang xử lý', tone: 'warning' }
}

/** Serial phải thấy trên thiết bị mang về: serial cũ, hoặc serial thiết bị thay thế đã ghi nhận */
export const expectedReturnSerial = (
  item: Pick<PickupItem, 'repairOutcome' | 'replacement' | 'originalSerialNumber'>,
) =>
  item.repairOutcome === 'REPLACED_BY_MANUFACTURER' && item.replacement
    ? item.replacement.serialNumber
    : item.originalSerialNumber

const awayItems = (receipts: PickupReceipt[]) =>
  receipts.filter((r) => r.status !== 'CANCELLED').flatMap((r) => r.items.filter((i) => i.status === 'UNDER_REPAIR'))

/** Hạng mục có thiết bị đang ở nơi sửa (kể cả phiếu chờ khách xác nhận): chưa báo kết quả được */
export const offSiteItemIds = (receipts: PickupReceipt[]) => new Set(awayItems(receipts).map((i) => i.serviceItemId))

/** Hạng mục đã lắp thiết bị thay thế qua phiếu nhận: báo cáo công việc không ghi thiết bị mới lần nữa */
export const swappedItemIds = (receipts: PickupReceipt[]) =>
  new Set(receipts.flatMap((r) => r.items.filter((i) => i.status === 'REPLACED').map((i) => i.serviceItemId)))

const offSiteAssetIds = (receipts: PickupReceipt[]) => new Set(awayItems(receipts).map((i) => i.assetId))

/** Yêu cầu còn thiết bị chưa lắp lại: không huỷ, không nghiệm thu được */
export const hasEquipmentAway = (receipts: PickupReceipt[]) => awayItems(receipts).length > 0

/** Phiếu của buổi này còn chờ khách xác nhận: chưa gửi báo cáo được */
export const pickupAwaitingCustomer = (receipts: PickupReceipt[], visitId: string) =>
  receipts.some((r) => r.visitId === visitId && r.status === 'PENDING_ACKNOWLEDGEMENT')

type VisitLike = { purpose: string; status: string; assignmentStatus: string | null }

const startedRepair = (v: VisitLike) =>
  (v.purpose === 'REPAIR' || v.purpose === 'REWORK') && v.status === 'IN_PROGRESS' && v.assignmentStatus === 'ACCEPTED'

/** Đang ở công trình (buổi đã bắt đầu, mọi loại buổi): tách thiết bị khỏi lô, kiểm serial */
export const onSite = (v: VisitLike) => v.status === 'IN_PROGRESS' && v.assignmentStatus === 'ACCEPTED'

/** Dòng ghi theo số lượng, chưa có serial từng chiếc */
export const isLot = (asset: Pick<InstalledAsset, 'serialNumber'>) => asset.serialNumber === null

export const identifiableLots = (assets: InstalledAsset[]) => assets.filter((a) => isLot(a) && a.status === 'ACTIVE')

export type PickupCandidate = { item: ServiceItem; devices: InstalledAsset[] }

/**
 * Hạng mục đã được phép làm và thiết bị có serial mang đi được cho từng hạng mục, đúng luật backend (từ 2026-12-12): kỹ thuật viên tự
 * quyết định mang đi, không cần duyệt cách sửa. Hạng mục phải gắn thiết bị (hạng mục thi công thì không mang đi được) và chẩn đoán
 * theo mã lỗi đã phân loại (CLASSIFIED). Hạng mục gắn một lô thì là các thiết bị cùng loại, hãng, model đã tách khỏi lô
 */
export function pickupCandidates(
  v: VisitLike & { items: ServiceItem[]; assets: InstalledAsset[] },
  receipts: PickupReceipt[],
  diagnoses: Pick<ServiceItemDiagnosisView, 'itemId' | 'diagnosisState'>[] = [],
): PickupCandidate[] {
  if (!startedRepair(v)) return []
  const busyItems = offSiteItemIds(receipts)
  const busyAssets = offSiteAssetIds(receipts)
  const serialised = v.assets.filter((a) => !isLot(a) && a.status === 'ACTIVE' && !busyAssets.has(a.assetId))
  // Chẩn đoán chưa phân loại (chưa có mã lỗi, cần chẩn đoán lại) thì backend trả DIAGNOSIS_UNRESOLVED
  const refused = new Set(
    diagnoses.filter((d) => d.diagnosisState && d.diagnosisState !== 'CLASSIFIED').map((d) => d.itemId),
  )
  return v.items
    .filter(
      (item) =>
        item.status === 'AUTHORIZED' && item.assetId && !busyItems.has(item.itemId) && !refused.has(item.itemId),
    )
    .map((item) => {
      const linked = v.assets.find((a) => a.assetId === item.assetId)
      if (!linked) return { item, devices: [] }
      if (!isLot(linked)) return { item, devices: serialised.filter((a) => a.assetId === linked.assetId) }
      const sameKind = (a: InstalledAsset) =>
        a.assetType === linked.assetType && a.manufacturer === linked.manufacturer && a.model === linked.model
      return { item, devices: serialised.filter(sameKind) }
    })
}

/**
 * Trả thiết bị cũ chưa sửa được khi không thuộc diện đổi mới miễn phí. Smart Solar cho phép trước
 * (`unrepairedReturnAuthorizedAt`); backend vẫn chặn nếu chưa
 */
export const isUnrepairedReturn = (item: Pick<PickupItem, 'repairOutcome' | 'replacement'>) =>
  item.repairOutcome === 'NOT_REPAIRED' && !item.replacement

/** Thiết bị đã về (hoặc có thiết bị thay thế) chờ lắp lại, hoặc trả nguyên trạng, trong buổi sửa đang làm */
export function returnableItems(v: VisitLike, receipts: PickupReceipt[]) {
  if (!startedRepair(v)) return []
  return receipts
    .filter((r) => r.status === 'CONFIRMED')
    .flatMap((r) =>
      r.items
        .filter(
          (i) =>
            i.status === 'UNDER_REPAIR' &&
            (i.repairOutcome === 'REPAIRED' || i.repairOutcome === 'REPLACED_BY_MANUFACTURER' || isUnrepairedReturn(i)),
        )
        .map((item) => ({ receipt: r, item })),
    )
}

// Kỹ thuật viên lập phiếu nhận

export type PickupDeviceDraft = {
  itemId: string
  assetId: string
  physicalCondition: string
  reportedFault: string
  devicePhoto: PickedImage | null
  labelPhoto: PickedImage | null
}

export type PickupDraft = {
  destinationType: string
  destinationName: string
  notes: string
  /** YYYY-MM-DD, rỗng là chưa biết */
  expectedReturnDate?: string
  acknowledged: boolean
  devices: PickupDeviceDraft[]
}

/** Lỗi đầu tiên của phiếu, null khi gửi được */
export function pickupError(d: PickupDraft): string | null {
  if (d.devices.length === 0) return 'Chọn ít nhất một thiết bị mang đi.'
  if (d.devices.length > PICKUP_MAX_ITEMS) return `Một phiếu tối đa ${PICKUP_MAX_ITEMS} thiết bị.`
  if (new Set(d.devices.map((x) => x.assetId)).size !== d.devices.length) return 'Một thiết bị được chọn hai lần.'
  for (const x of d.devices) {
    if (!x.assetId) return 'Chọn thiết bị cho mỗi hạng mục đã đánh dấu.'
    if (!x.physicalCondition.trim() || x.physicalCondition.trim().length > CONDITION_MAX)
      return `Ghi tình trạng bên ngoài của từng thiết bị (tối đa ${CONDITION_MAX} ký tự).`
    if (!x.reportedFault.trim() || x.reportedFault.trim().length > FAULT_MAX)
      return `Ghi lỗi của từng thiết bị (tối đa ${FAULT_MAX} ký tự).`
    if (!x.devicePhoto || !x.labelPhoto) return 'Mỗi thiết bị cần ảnh thiết bị và ảnh tem serial.'
  }
  if (!DESTINATIONS[d.destinationType]) return 'Chọn nơi gửi sửa.'
  const name = d.destinationName.trim()
  if (!name) return 'Ghi tên hãng, trung tâm hoặc xưởng.'
  if (name.length > DESTINATION_NAME_MAX) return `Tên nơi sửa tối đa ${DESTINATION_NAME_MAX} ký tự.`
  if (d.notes.trim().length > PICKUP_NOTES_MAX) return `Ghi chú tối đa ${PICKUP_NOTES_MAX} ký tự.`
  if (!d.acknowledged) return 'Xác nhận bạn nhận các thiết bị trong phiếu.'
  return null
}

/** Thân lệnh lập phiếu; `photoIds[i]` là [ảnh thiết bị, ảnh tem] đã tải lên của thiết bị thứ i */
export function pickupBody(d: PickupDraft, photoIds: [string, string][]) {
  return {
    destinationType: d.destinationType,
    destinationName: d.destinationName.trim(),
    expectedReturnAt: d.expectedReturnDate ? `${d.expectedReturnDate}T17:00:00+07:00` : null,
    notes: d.notes.trim() || null,
    technicianAcknowledged: d.acknowledged,
    items: d.devices.map((x, i) => {
      const ids = photoIds[i]
      if (!ids) throw new Error(`Missing photos of device ${i}`)
      return {
        assetId: x.assetId,
        serviceItemId: x.itemId,
        physicalCondition: x.physicalCondition.trim(),
        reportedFault: x.reportedFault.trim(),
        equipmentPhotoFileId: ids[0],
        serialLabelPhotoFileId: ids[1],
      }
    }),
  }
}

// Kỹ thuật viên lắp lại, tách thiết bị khỏi lô

export type SerialPhotosDraft = {
  serial: string
  devicePhoto: PickedImage | null
  labelPhoto: PickedImage | null
  note: string
}

export function serialPhotosError(d: SerialPhotosDraft): string | null {
  const serial = d.serial.trim()
  if (!serial) return 'Gõ serial đọc trên tem của thiết bị.'
  if (serial.length > SERIAL_MAX) return `Serial tối đa ${SERIAL_MAX} ký tự.`
  if (!d.devicePhoto || !d.labelPhoto) return 'Cần ảnh thiết bị và ảnh tem serial.'
  if (d.note.trim().length > RETURN_NOTE_MAX) return `Ghi chú tối đa ${RETURN_NOTE_MAX} ký tự.`
  return null
}

/** Câu cho kết quả kiểm serial */
export function serialCheckText(view: {
  result: string
  serialNumber: string
  asset: Pick<InstalledAsset, 'manufacturer' | 'model' | 'offSiteLabel'> | null
}): { tone: Tone; text: string } {
  if (view.result === 'MATCH' && view.asset)
    return {
      tone: 'success',
      text: `Khớp: ${view.asset.manufacturer} ${view.asset.model}${view.asset.offSiteLabel ? `, ${view.asset.offSiteLabel.toLowerCase()}` : ''}.`,
    }
  if (view.result === 'OTHER_INSTALLATION')
    return {
      tone: 'danger',
      text: `Serial ${view.serialNumber} thuộc công trình khác. Không xử lý thiết bị này ở đây.`,
    }
  return {
    tone: 'warning',
    text: `Serial ${view.serialNumber} chưa có trong hệ thống. Thiết bị trong lô ghi theo số lượng thì tách khỏi lô.`,
  }
}
