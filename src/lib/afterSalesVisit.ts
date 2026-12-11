import type { ServiceItemDiagnosisView } from '@/lib/api/businessV3'
import type { AfterSalesVisit } from '@/lib/api/types'
import type { Tone } from '@/lib/status'
import { diagnosisError, diagnosisFields, emptyDiagnosis, type DiagnosisDraft } from './diagnosis.ts'

// Buổi hẹn bảo hành, sửa chữa, bảo trì của kỹ thuật viên. Bám TechnicianServiceHandlers của backend và luật trên web.
// Kiểm tra kèm mã lỗi, ở lại sửa luôn, mang thiết bị đi sửa, thay thiết bị; báo giá và thu tiền ở serviceQuotation.ts

type Visit = AfterSalesVisit

export const REPORT_MAX = 4000
export const ITEM_DESCRIPTION_MAX = 500
export const ITEM_DIAGNOSIS_MAX = 2000
export const ITEM_PARTS_MAX = 1000
export const NOTE_MAX = 500
/** Backend cho bắt đầu và báo khách vắng sớm nhất 2 giờ trước giờ hẹn */
const EARLY_START_MS = 2 * 60 * 60 * 1000

export const VISIT_PURPOSES: Record<string, string> = {
  INSPECTION: 'Kiểm tra',
  REPAIR: 'Sửa chữa',
  MAINTENANCE: 'Bảo trì',
  REWORK: 'Làm lại',
}

const REQUEST_KINDS: Record<string, string> = {
  FAULT: 'Báo lỗi',
  MAINTENANCE: 'Bảo trì theo gói',
  ONE_TIME_MAINTENANCE: 'Bảo trì lẻ',
}

const VISIT_STATUSES: Record<string, { label: string; tone: Tone }> = {
  SCHEDULED: { label: 'Đã hẹn', tone: 'info' },
  IN_PROGRESS: { label: 'Đang làm', tone: 'info' },
  REPORTED: { label: 'Đã báo cáo', tone: 'neutral' },
  CUSTOMER_ABSENT: { label: 'Khách vắng', tone: 'neutral' },
  DECLINED: { label: 'Bạn đã từ chối', tone: 'neutral' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
}

const ITEM_STATUSES: Record<string, { label: string; tone: Tone }> = {
  OPEN: { label: 'Chờ xử lý', tone: 'info' },
  QUOTED: { label: 'Đã báo giá', tone: 'info' },
  AUTHORIZED: { label: 'Được làm', tone: 'success' },
  DECLINED: { label: 'Không làm', tone: 'neutral' },
  DONE: { label: 'Đã làm', tone: 'neutral' },
}

export const requestKindLabel = (kind: string) => REQUEST_KINDS[kind] ?? kind
export const itemStatus = (status: string) => ITEM_STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }

export const awaitsAnswer = (v: Pick<Visit, 'status' | 'assignmentStatus'>) =>
  v.status === 'SCHEDULED' && v.assignmentStatus === 'PENDING'

const isOpen = (v: Pick<Visit, 'status'>) => v.status === 'SCHEDULED' || v.status === 'IN_PROGRESS'

export type VisitGroup = 'pending' | 'active' | 'done'

export function visitGroup(v: Pick<Visit, 'status' | 'assignmentStatus'>): VisitGroup {
  if (awaitsAnswer(v)) return 'pending'
  return isOpen(v) && v.assignmentStatus === 'ACCEPTED' ? 'active' : 'done'
}

export function visitStatus(v: Pick<Visit, 'status' | 'assignmentStatus' | 'waitingOnSite'>): {
  label: string
  tone: Tone
} {
  if (awaitsAnswer(v)) return { label: 'Chờ bạn nhận', tone: 'danger' }
  if (v.status === 'SCHEDULED') return { label: 'Đã nhận, chờ tới giờ', tone: 'success' }
  if (v.waitingOnSite) return { label: 'Chờ tại công trình', tone: 'info' }
  return VISIT_STATUSES[v.status] ?? { label: v.status, tone: 'neutral' }
}

export const startOpensAt = (v: Pick<Visit, 'startsAt'>) => new Date(new Date(v.startsAt).getTime() - EARLY_START_MS)

/** Lý do chưa bắt đầu được (và chưa báo khách vắng được), null khi được */
export function startBlocker(
  v: Pick<Visit, 'startsAt' | 'customerConfirmationRequired' | 'customerConfirmedAt'>,
  now: number,
) {
  if (v.customerConfirmationRequired && !v.customerConfirmedAt) return 'Khách chưa xác nhận giờ hẹn này.'
  if (now < startOpensAt(v).getTime()) return 'early'
  return null
}

/** Ảnh gắn vào chính buổi này: báo cáo cần ít nhất một, ảnh của buổi trước không tính */
export const ownPhotos = (v: Pick<Visit, 'visitId' | 'evidence'>) =>
  v.evidence.filter((e) => !e.visitId || e.visitId === v.visitId)

/** Đã nhận, chưa bắt đầu */
export const canStart = (v: Visit) => v.status === 'SCHEDULED' && v.assignmentStatus === 'ACCEPTED'
export const canReportInspection = (v: Visit) =>
  v.purpose === 'INSPECTION' && v.status === 'IN_PROGRESS' && !v.waitingOnSite
export const canReportWork = (v: Visit) => v.purpose !== 'INSPECTION' && v.status === 'IN_PROGRESS'
/** Khách vắng: buổi đã nhận, chưa báo cáo */
export const canReportAbsence = (v: Visit) => v.assignmentStatus === 'ACCEPTED' && isOpen(v) && !v.waitingOnSite

export type ItemDraft = DiagnosisDraft & {
  key: number
  assetId: string
  description: string
  diagnosis: string
  requiredParts: string
}

let keySeed = 0
export function newItem(): ItemDraft {
  keySeed += 1
  return { ...emptyDiagnosis(), key: keySeed, assetId: '', description: '', diagnosis: '', requiredParts: '' }
}

export type InspectionDraft = { report: string; noFault: boolean; items: ItemDraft[]; stayOnSite: boolean }

export function itemError(item: ItemDraft): string | null {
  if (!item.description.trim() || !item.diagnosis.trim()) return 'Mỗi hạng mục cần ghi tên và chẩn đoán.'
  if (item.description.trim().length > ITEM_DESCRIPTION_MAX) return `Tên hạng mục tối đa ${ITEM_DESCRIPTION_MAX} ký tự.`
  if (item.diagnosis.trim().length > ITEM_DIAGNOSIS_MAX) return `Chẩn đoán tối đa ${ITEM_DIAGNOSIS_MAX} ký tự.`
  if (item.requiredParts.trim().length > ITEM_PARTS_MAX) return `Vật tư cần tối đa ${ITEM_PARTS_MAX} ký tự.`
  return diagnosisError(item)
}

export const itemBody = (i: ItemDraft) => ({
  assetId: i.assetId || null,
  description: i.description.trim(),
  diagnosis: i.diagnosis.trim(),
  requiredParts: i.requiredParts.trim() || null,
  ...diagnosisFields(i),
})

/** Cần mô tả; hoặc không lỗi, hoặc ít nhất một hạng mục đủ tên, chẩn đoán và mã lỗi (hoặc ghi chưa xác định) */
export function inspectionError(d: InspectionDraft): string | null {
  if (!d.report.trim()) return 'Ghi bạn đã kiểm tra gì và thấy gì.'
  if (d.report.trim().length > REPORT_MAX) return `Kết quả kiểm tra tối đa ${REPORT_MAX} ký tự.`
  if (d.noFault) return null
  if (d.items.length === 0) return 'Thêm ít nhất một hạng mục hỏng, hoặc chọn Không phát hiện lỗi.'
  for (const item of d.items) {
    const problem = itemError(item)
    if (problem) return problem
  }
  return null
}

/** `stayOnSite`: chờ tại công trình để sửa luôn khi được duyệt; không phát hiện lỗi thì không có gì để chờ */
export const inspectionBody = (d: InspectionDraft) => ({
  report: d.report.trim(),
  noFaultFound: d.noFault,
  items: d.noFault ? [] : d.items.map(itemBody),
  stayOnSite: !d.noFault && d.stayOnSite,
})

/** Thêm hạng mục phát hiện khi đang sửa; backend kiểm lại loại yêu cầu */
export const canAddItem = (v: Pick<Visit, 'purpose' | 'status' | 'requestKind'>) =>
  v.status === 'IN_PROGRESS' &&
  (v.purpose === 'REPAIR' ||
    v.purpose === 'REWORK' ||
    (v.purpose === 'MAINTENANCE' && v.requestKind === 'ONE_TIME_MAINTENANCE'))

const WAIT_TEXT: Record<string, string> = {
  AWAITING_DECISION: 'Chờ quản lý xét chi phí từng hạng mục.',
  AWAITING_QUOTATION: 'Quản lý đã xét xong. Lập báo giá phần khách phải trả.',
  AWAITING_CUSTOMER: 'Chờ khách trả lời hoặc trả tiền báo giá.',
  READY_FOR_WORK: 'Mọi hạng mục đã được làm. Ghi thời gian dự kiến rồi sửa luôn.',
}
/** Đang chờ tại công trình: việc tiếp theo theo trạng thái yêu cầu */
export const waitText = (requestStatus: string | undefined) =>
  (requestStatus && WAIT_TEXT[requestStatus]) ?? 'Đã gửi kết quả kiểm tra, đang chờ tại công trình để sửa luôn.'

export const CONTINUE_MAX_MINUTES = 480

/** Sửa luôn trong buổi: việc phải xong trước giờ kết thúc buổi hẹn */
export function continueError(minutes: string, visit: Pick<Visit, 'endsAt'>, now: number): string | null {
  const n = Number(minutes.trim())
  if (!Number.isInteger(n) || n < 1 || n > CONTINUE_MAX_MINUTES)
    return `Ghi số phút dự kiến, từ 1 đến ${CONTINUE_MAX_MINUTES}.`
  if (now + n * 60_000 > Date.parse(visit.endsAt))
    return 'Thời gian còn lại của buổi không đủ để sửa. Kết thúc buổi, quản lý sẽ hẹn buổi sửa.'
  return null
}

export type ResultDraft = { workResult: string; partsUsed: string }

/** Hạng mục được phép làm cần báo kết quả; hạng mục có thiết bị đang mang đi sửa báo ở buổi lắp lại */
export const reportableItems = (v: Pick<Visit, 'items'>, offSite: Set<string>) =>
  v.items.filter((i) => i.status === 'AUTHORIZED' && !offSite.has(i.itemId))

/** `productId`: sản phẩm danh mục khách đã mua, để thiết bị mới có bảo hành của chính nó; thay theo bảo hành thì không cần */
export type ReplacementDraft = {
  manufacturer: string
  model: string
  serialNumber: string
  specifications: string
  productId: string | null
}

export const DEVICE_TEXT_MAX = 100
export const SPECIFICATIONS_MAX = 500

/** Hạng mục quản lý đã duyệt thay thiết bị: báo cáo phải ghi thiết bị mới đã lắp */
export function replaceableItems(
  v: Pick<Visit, 'items'>,
  diagnoses: Pick<ServiceItemDiagnosisView, 'itemId' | 'repairMethod' | 'repairMethodApproved'>[],
  offSite: Set<string>,
) {
  const approved = new Set(
    diagnoses.filter((d) => d.repairMethod === 'REPLACEMENT' && d.repairMethodApproved).map((d) => d.itemId),
  )
  return reportableItems(v, offSite).filter((i) => i.assetId && approved.has(i.itemId))
}

/** Thiết bị mới lắp: đủ hãng, model, serial; serial không trùng nhau */
export function replacementError(
  items: { itemId: string; description: string }[],
  drafts: Record<string, ReplacementDraft>,
): string | null {
  const serials = new Set<string>()
  for (const item of items) {
    const d = drafts[item.itemId]
    if (!d) return `Ghi thiết bị mới đã lắp cho "${item.description}". Chưa lắp xong thì chưa gửi báo cáo.`
    const parts = [d.manufacturer, d.model, d.serialNumber].map((x) => x.trim())
    if (parts.some((x) => !x)) return `Ghi đủ hãng, model và serial thiết bị mới của "${item.description}".`
    if (parts.some((x) => x.length > DEVICE_TEXT_MAX)) return `Hãng, model, serial tối đa ${DEVICE_TEXT_MAX} ký tự.`
    if (d.specifications.trim().length > SPECIFICATIONS_MAX) return `Thông số tối đa ${SPECIFICATIONS_MAX} ký tự.`
    const serial = d.serialNumber.trim().toUpperCase()
    if (serials.has(serial)) return 'Hai thiết bị mới không thể cùng serial.'
    serials.add(serial)
  }
  return null
}

/** Kết quả từng hạng mục được phép làm, kèm thiết bị mới của hạng mục được duyệt thay */
export const workReportBody = (
  v: Pick<Visit, 'items'>,
  report: string,
  results: Record<string, ResultDraft>,
  findingNote: string,
  offSite: Set<string> = new Set(),
  replacements: Record<string, ReplacementDraft> = {},
) => ({
  report: report.trim(),
  results: reportableItems(v, offSite).map((i) => ({
    itemId: i.itemId,
    workResult: results[i.itemId]?.workResult.trim() || null,
    partsUsed: results[i.itemId]?.partsUsed.trim() || null,
  })),
  replacements: reportableItems(v, offSite).flatMap((i) => {
    const d = replacements[i.itemId]
    return i.assetId && d
      ? [
          {
            replacedAssetId: i.assetId,
            manufacturer: d.manufacturer.trim(),
            model: d.model.trim(),
            serialNumber: d.serialNumber.trim(),
            specifications: d.specifications.trim() || null,
            productId: d.productId,
          },
        ]
      : []
  }),
  findingNote: findingNote.trim() || null,
})
