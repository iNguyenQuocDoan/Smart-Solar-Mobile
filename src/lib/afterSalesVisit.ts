import type { AfterSalesVisit } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Buổi hẹn bảo hành, sửa chữa, bảo trì của kỹ thuật viên. Bám TechnicianServiceHandlers của backend và luật trên web.
// Điện thoại làm phần lõi tại công trình và mang thiết bị đi sửa; ở lại sửa luôn, báo giá sửa chữa, thu tiền làm trên web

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

export type ItemDraft = { key: number; assetId: string; description: string; diagnosis: string; requiredParts: string }

let keySeed = 0
export function newItem(): ItemDraft {
  keySeed += 1
  return { key: keySeed, assetId: '', description: '', diagnosis: '', requiredParts: '' }
}

export type InspectionDraft = { report: string; noFault: boolean; items: ItemDraft[] }

/** Cần mô tả; hoặc không lỗi, hoặc ít nhất một hạng mục đủ tên và chẩn đoán */
export function inspectionError(d: InspectionDraft): string | null {
  if (!d.report.trim()) return 'Ghi bạn đã kiểm tra gì và thấy gì.'
  if (d.report.trim().length > REPORT_MAX) return `Kết quả kiểm tra tối đa ${REPORT_MAX} ký tự.`
  if (d.noFault) return null
  if (d.items.length === 0) return 'Thêm ít nhất một hạng mục hỏng, hoặc chọn Không phát hiện lỗi.'
  for (const item of d.items) {
    if (!item.description.trim() || !item.diagnosis.trim()) return 'Mỗi hạng mục cần ghi tên và chẩn đoán.'
    if (item.description.trim().length > ITEM_DESCRIPTION_MAX)
      return `Tên hạng mục tối đa ${ITEM_DESCRIPTION_MAX} ký tự.`
    if (item.diagnosis.trim().length > ITEM_DIAGNOSIS_MAX) return `Chẩn đoán tối đa ${ITEM_DIAGNOSIS_MAX} ký tự.`
    if (item.requiredParts.trim().length > ITEM_PARTS_MAX) return `Vật tư cần tối đa ${ITEM_PARTS_MAX} ký tự.`
  }
  return null
}

/** Không ở lại sửa luôn: phần đó làm trên web */
export const inspectionBody = (d: InspectionDraft) => ({
  report: d.report.trim(),
  noFaultFound: d.noFault,
  items: d.noFault
    ? []
    : d.items.map((i) => ({
        assetId: i.assetId || null,
        description: i.description.trim(),
        diagnosis: i.diagnosis.trim(),
        requiredParts: i.requiredParts.trim() || null,
      })),
  stayOnSite: false,
})

export type ResultDraft = { workResult: string; partsUsed: string }

/** Hạng mục được phép làm cần báo kết quả; hạng mục có thiết bị đang mang đi sửa báo ở buổi lắp lại */
export const reportableItems = (v: Pick<Visit, 'items'>, offSite: Set<string>) =>
  v.items.filter((i) => i.status === 'AUTHORIZED' && !offSite.has(i.itemId))

/** Kết quả từng hạng mục được phép làm; không ghi thay thiết bị (làm trên web) */
export const workReportBody = (
  v: Pick<Visit, 'items'>,
  report: string,
  results: Record<string, ResultDraft>,
  findingNote: string,
  offSite: Set<string> = new Set(),
) => ({
  report: report.trim(),
  results: reportableItems(v, offSite).map((i) => ({
    itemId: i.itemId,
    workResult: results[i.itemId]?.workResult.trim() || null,
    partsUsed: results[i.itemId]?.partsUsed.trim() || null,
  })),
  replacements: [],
  findingNote: findingNote.trim() || null,
})
