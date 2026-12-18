import type { ServiceItemDiagnosisView } from '@/lib/api/businessV3'
import type { AfterSalesVisit, ServiceItem } from '@/lib/api/types'
import type { Tone } from '@/lib/status'
import { diagnosisError, diagnosisFields, emptyDiagnosis, type DiagnosisDraft } from './diagnosis.ts'

// Buổi hẹn bảo hành, sửa chữa, bảo trì của kỹ thuật viên. Bám TechnicianServiceHandlers của backend 9b9a1c5 và luật trên web.
// Kiểm tra kèm mã lỗi, ở lại rồi "Bắt đầu làm", mang thiết bị đi sửa, thay thiết bị; báo giá và thu tiền ở serviceQuotation.ts.
// Kỹ thuật viên ghi dữ kiện, backend tự quyết định bảo hành và đổi mới miễn phí: không có bước chờ quản lý duyệt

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

/** `stayOnSite`: ở lại công trình để bắt đầu làm ngay khi mọi hạng mục được phép làm; không phát hiện lỗi thì không có gì để chờ */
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
  AWAITING_DECISION: 'Còn hạng mục cần bổ sung thông tin bảo hành. Ghi dữ kiện ở phần Hạng mục; hệ thống tự xét lại.',
  AWAITING_QUOTATION: 'Có hạng mục không thuộc bảo hành. Lập báo giá phần khách phải trả.',
  AWAITING_CUSTOMER: 'Chờ khách đồng ý và trả tiền báo giá.',
  READY_FOR_WORK: 'Mọi hạng mục đã được phép làm. Xác nhận đủ vật tư rồi bấm Bắt đầu làm.',
  // 9bff5a9: mọi hạng mục đã khép lại bằng mua thay thế (NOT_COMPLETED / REPLACEMENT_PURCHASE) hoặc khách từ chối hết (CANCELLED)
  NOT_COMPLETED: 'Yêu cầu đã đóng: khách mua thiết bị thay thế theo hợp đồng mới. Làm tiếp khảo sát của lần mua.',
  CANCELLED: 'Yêu cầu đã huỷ: khách không đồng ý làm hạng mục nào. Không tính tiền.',
}
/**
 * Đang chờ tại công trình: việc tiếp theo theo trạng thái yêu cầu. `purchases`: số hạng mục thay có phí còn chờ khách quyết định mua
 * (yêu cầu chỉ còn những hạng mục này thì là READY_FOR_WORK, không phải chờ báo giá)
 */
export const waitText = (requestStatus: string | undefined, purchases = 0) =>
  purchases > 0 && requestStatus === 'READY_FOR_WORK'
    ? `Còn ${purchases} hạng mục phải thay thiết bị có phí: hỏi khách có mua thiết bị mới không ở mục Thiết bị hư hỏng. Hạng mục khác đã được phép làm.`
    : ((requestStatus && WAIT_TEXT[requestStatus]) ?? 'Đã gửi kết quả kiểm tra, đang ở lại công trình.')

/**
 * "Bắt đầu làm" trong buổi kiểm tra (backend 9b9a1c5): không ghi thời gian dự kiến; chỉ cần đủ vật tư và buổi hẹn chưa hết giờ. Giờ
 * bắt đầu và giờ xong thực tế do backend ghi lúc bấm và lúc báo hoàn thành
 */
export function continueError(partsAvailable: boolean, visit: Pick<Visit, 'endsAt'>, now: number): string | null {
  if (now >= Date.parse(visit.endsAt))
    return 'Đã hết giờ của buổi hẹn này. Kết thúc buổi, Smart Solar sẽ hẹn buổi sửa riêng.'
  if (!partsAvailable) return 'Xác nhận có đủ vật tư, hoặc kết thúc buổi.'
  return null
}

/** Nhãn nút báo kết quả theo mục đích buổi */
export const finishLabel = (purpose: string) =>
  purpose === 'INSPECTION'
    ? 'Hoàn thành kiểm tra'
    : purpose === 'MAINTENANCE'
      ? 'Hoàn thành bảo trì'
      : 'Hoàn thành sửa chữa'

/** Kết quả một hạng mục được phép làm (ghi khi buổi làm xong) */
export type ResultDraft = { workResult: string; partsUsed: string }

/**
 * Kết quả cả buổi (quyết định của chủ dự án f302d0d: không có báo cáo từng phần). COMPLETED: mọi hạng mục được phép làm đã xong, gửi
 * hết trong `results`. NOT_COMPLETED: chưa sửa được, không ghi hạng mục nào là xong (`results` rỗng, backend giữ AUTHORIZED để hẹn lại
 * hoặc mang đi sửa), bắt buộc ghi lý do
 */
export type WorkOutcome = 'COMPLETED' | 'NOT_COMPLETED'

/** Hạng mục được phép làm cần báo kết quả; hạng mục có thiết bị đang mang đi sửa báo ở buổi lắp lại */
export const reportableItems = (v: Pick<Visit, 'items'>, offSite: Set<string>) =>
  v.items.filter((i) => i.status === 'AUTHORIZED' && !offSite.has(i.itemId))

/**
 * Thiết bị mới lắp thay thiết bị hỏng. Thay miễn phí (bảo hành): luôn đúng sản phẩm danh mục của thiết bị cũ, chỉ ghi serial (backend lấy
 * sản phẩm, hãng, model của thiết bị cũ). Thay có trả tiền: `productId` là sản phẩm khách mua (cùng loại thiết bị), hãng / model theo
 * danh mục; không chọn sản phẩm thì ghi tay hãng, model
 */
export type ReplacementDraft = {
  manufacturer: string
  model: string
  serialNumber: string
  specifications: string
  productId: string | null
}

export const DEVICE_TEXT_MAX = 100
export const SPECIFICATIONS_MAX = 500

/** Hạng mục được phép thay thiết bị (cách sửa REPLACEMENT đã được chấp nhận khi xét bảo hành): báo cáo phải ghi thiết bị mới đã lắp */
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

/** Thay có trả tiền (chi phí khách trả hoặc gói thiên tai hỗ trợ): chọn sản phẩm khách mua; còn lại là thay miễn phí đúng sản phẩm cũ */
export const purchasedReplacement = (item: Pick<ServiceItem, 'coverage'>) =>
  item.coverage === 'CHARGEABLE' || item.coverage === 'DISASTER_PROTECTION'

/** Thiết bị mới lắp: có serial (và hãng, model khi thay có trả tiền mà không chọn sản phẩm); serial không trùng nhau */
export function replacementError(
  items: { itemId: string; description: string; coverage: string }[],
  drafts: Record<string, ReplacementDraft>,
): string | null {
  const serials = new Set<string>()
  for (const item of items) {
    const d = drafts[item.itemId]
    if (!d) return `Ghi thiết bị mới đã lắp cho "${item.description}". Chưa lắp xong thì chưa gửi báo cáo.`
    const typed = purchasedReplacement(item) && !d.productId
    const parts = (typed ? [d.manufacturer, d.model, d.serialNumber] : [d.serialNumber]).map((x) => x.trim())
    if (parts.some((x) => !x))
      return typed
        ? `Ghi đủ hãng, model và serial thiết bị mới của "${item.description}", hoặc chọn sản phẩm khách mua.`
        : `Ghi serial thiết bị mới của "${item.description}".`
    if (parts.some((x) => x.length > DEVICE_TEXT_MAX)) return `Hãng, model, serial tối đa ${DEVICE_TEXT_MAX} ký tự.`
    if (d.specifications.trim().length > SPECIFICATIONS_MAX) return `Thông số tối đa ${SPECIFICATIONS_MAX} ký tự.`
    const serial = d.serialNumber.trim().toUpperCase()
    if (serials.has(serial)) return 'Hai thiết bị mới không thể cùng serial.'
    serials.add(serial)
  }
  return null
}

/** Có hạng mục được phép làm thì phải chọn kết quả buổi; chưa sửa được thì ghi lý do và việc còn lại */
export function workResultError(
  v: Pick<Visit, 'items'>,
  outcome: WorkOutcome | null,
  findingNote: string,
  offSite: Set<string>,
): string | null {
  if (reportableItems(v, offSite).length === 0) return null
  if (!outcome) return 'Chọn kết quả buổi làm: đã làm xong tất cả, hoặc chưa sửa được.'
  if (outcome === 'NOT_COMPLETED' && !findingNote.trim())
    return 'Chưa sửa được: ghi lý do và việc còn lại vào ô Chưa sửa được vì sao.'
  return null
}

/**
 * Thân báo cáo công việc. Làm xong: `results` gồm mọi hạng mục được phép làm, kèm thiết bị mới đã lắp. Chưa sửa được: `results` và
 * `replacements` rỗng (không ghi việc chưa làm là đã sửa). Thay miễn phí không gửi sản phẩm, hãng, model (backend lấy của thiết bị cũ)
 */
export const workReportBody = (
  v: Pick<Visit, 'items'>,
  report: string,
  results: Record<string, ResultDraft>,
  findingNote: string,
  offSite: Set<string> = new Set(),
  replacements: Record<string, ReplacementDraft> = {},
  outcome: WorkOutcome = 'COMPLETED',
) => {
  const done = outcome === 'COMPLETED' ? reportableItems(v, offSite) : []
  return workBody(report, done, results, findingNote, replacements)
}

const workBody = (
  report: string,
  done: ServiceItem[],
  results: Record<string, ResultDraft>,
  findingNote: string,
  replacements: Record<string, ReplacementDraft>,
) => ({
  report: report.trim(),
  results: done.map((i) => ({
    itemId: i.itemId,
    workResult: results[i.itemId]?.workResult.trim() || null,
    partsUsed: results[i.itemId]?.partsUsed.trim() || null,
  })),
  replacements: done.flatMap((i) => {
    const d = replacements[i.itemId]
    if (!i.assetId || !d) return []
    const purchased = purchasedReplacement(i)
    const typed = purchased && !d.productId
    return [
      {
        replacedAssetId: i.assetId,
        manufacturer: typed ? d.manufacturer.trim() : null,
        model: typed ? d.model.trim() : null,
        serialNumber: d.serialNumber.trim(),
        specifications: d.specifications.trim() || null,
        productId: purchased ? d.productId : null,
      },
    ]
  }),
  findingNote: findingNote.trim() || null,
})

/** AFTER_SALES_REPLACEMENT_PRODUCT_BLOCKED: `details.reason` thành câu báo; null khi không phải lỗi này */
export function replacementBlockedText(code: string | null | undefined, details: unknown): string | null {
  if (code !== 'AFTER_SALES_REPLACEMENT_PRODUCT_BLOCKED') return null
  const reason = details && typeof details === 'object' ? (details as { reason?: unknown }).reason : null
  if (reason === 'ORIGINAL_PRODUCT_UNKNOWN')
    return 'Thiết bị cũ không gắn sản phẩm danh mục nên không xác định được thiết bị thay miễn phí. Báo văn phòng Smart Solar; không thay bằng sản phẩm khác.'
  if (reason === 'ORIGINAL_PRODUCT_UNAVAILABLE')
    return 'Sản phẩm của thiết bị cũ không còn trong danh mục nên chưa thay miễn phí được. Báo văn phòng Smart Solar; không thay bằng sản phẩm khác.'
  return null
}

/**
 * Câu báo khi gửi báo cáo công việc lỗi; null thì dùng câu chung. Thay thiết bị trong báo cáo chỉ khi hạng mục của thiết bị đó được duyệt
 * thay và được phép làm (hoặc hạng mục cũ đã bán / bảo hành thay trước đây). Thiết bị khách mua mới lắp theo hợp đồng mới, không ghi ở đây
 */
export function workReportErrorText(code: string | null | undefined): string | null {
  if (code === 'AFTER_SALES_REPAIR_METHOD_NOT_APPROVED')
    return 'Không ghi thay thiết bị được: thiết bị này không có hạng mục được duyệt thay và được phép làm. Thiết bị khách mua mới thì lắp theo hợp đồng mới, không ghi ở báo cáo này. Bỏ phần thay thiết bị hoặc báo văn phòng Smart Solar.'
  if (code === 'AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE')
    return 'Thiết bị phải thay có phí: khách mua thiết bị mới ở mục Thiết bị hư hỏng, không ghi thay trong báo cáo sửa chữa.'
  return null
}
