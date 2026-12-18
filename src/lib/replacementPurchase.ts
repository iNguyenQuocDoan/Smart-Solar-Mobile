import type { PickupItem, PickupReceipt, ReplacementPurchaseFact } from '@/lib/api/types'
import type { Tone } from './status.ts'

// Khách mua thiết bị mới thay cho thiết bị mang đi sửa mà không sửa được (backend eaea35b, mục 1). Lần mua là một hợp đồng lắp
// đặt mới (hợp đồng B) chạy đúng luồng khảo sát → báo giá → hợp đồng → ký → đặt cọc → lắp → nghiệm thu → 70%. Hợp đồng gốc (A)
// và thiết bị cũ không đổi; trả thiết bị cũ cho khách vẫn làm riêng. Chỉ import kiểu để chạy được bằng node --test

type VisitLike = { purpose: string; status: string; assignmentStatus: string | null }

/** Lần mua còn đang chạy (yêu cầu khảo sát chưa đóng / huỷ) */
export const isOpenPurchase = (p: ReplacementPurchaseFact | null | undefined): p is ReplacementPurchaseFact =>
  Boolean(p) && p!.surveyRequestStatus !== 'Closed' && p!.surveyRequestStatus !== 'Cancelled'

/**
 * Hiện "Khách mua thiết bị thay thế": buổi sửa / sửa lại đã nhận và đang làm, phiếu nhận khách đã xác nhận, thiết bị không sửa được,
 * không thuộc diện đổi mới miễn phí và đã được cho trả nguyên trạng, không có thiết bị thay, đang được trả hoặc đã trả. Backend vẫn là bên quyết định
 */
export function canStartReplacementPurchase(
  visit: VisitLike,
  receipt: Pick<PickupReceipt, 'status'>,
  item: Pick<PickupItem, 'repairOutcome' | 'replacement' | 'status' | 'unrepairedReturnAuthorizedAt'>,
) {
  const started =
    (visit.purpose === 'REPAIR' || visit.purpose === 'REWORK') &&
    visit.status === 'IN_PROGRESS' &&
    visit.assignmentStatus === 'ACCEPTED'
  return (
    started &&
    receipt.status === 'CONFIRMED' &&
    item.repairOutcome === 'NOT_REPAIRED' &&
    Boolean(item.unrepairedReturnAuthorizedAt) &&
    !item.replacement &&
    (item.status === 'UNDER_REPAIR' || item.status === 'RETURNED')
  )
}

/** Lịch khảo sát của lần mua thuộc kỹ thuật viên khác: chỉ xem, không mở khảo sát */
export const ownedByOther = (p: ReplacementPurchaseFact, userId: string | null | undefined) =>
  Boolean(p.appointmentTechnicianUserId && userId && p.appointmentTechnicianUserId !== userId)

const SURVEY_STATUSES: Record<string, { label: string; tone: Tone }> = {
  Pending: { label: 'Chờ xếp lịch khảo sát', tone: 'info' },
  Scheduled: { label: 'Đã có lịch khảo sát', tone: 'info' },
  Completed: { label: 'Đã khảo sát', tone: 'success' },
  Cancelled: { label: 'Khách đã rút', tone: 'neutral' },
  Closed: { label: 'Đã đóng', tone: 'neutral' },
}
export const purchaseSurveyStatus = (status: string) =>
  SURVEY_STATUSES[status] ?? { label: 'Không xác định', tone: 'neutral' as Tone }

const APPOINTMENT_STATUSES: Record<string, string> = {
  PENDING_ACCEPTANCE: 'Chờ kỹ thuật viên nhận',
  ESCALATED: 'Đang xếp lại kỹ thuật viên',
  ACCEPTED: 'Kỹ thuật viên đã nhận',
  ASSIGNED: 'Đã giao kỹ thuật viên',
  COMPLETED: 'Đã khảo sát',
  CANCELLED: 'Đã huỷ',
}
export const purchaseAppointmentStatus = (status: string | null) =>
  status ? (APPOINTMENT_STATUSES[status] ?? 'Không xác định') : null

const QUOTATION_STATUSES: Record<string, string> = {
  DRAFT: 'Đang lập báo giá',
  ISSUED: 'Đã gửi báo giá, chờ khách quyết định',
  ACCEPTED: 'Khách đã đồng ý',
  REVISION_REQUESTED: 'Khách muốn sửa báo giá',
  SUPERSEDED: 'Đã có bản mới',
  REJECTED: 'Khách không đồng ý',
  CANCELLED: 'Đã đóng',
}
export const purchaseQuotationStatus = (status: string | null) =>
  status ? (QUOTATION_STATUSES[status] ?? 'Không xác định') : null

const CONTRACT_STATUSES: Record<string, string> = {
  DRAFT: 'Đang hoàn tất, chờ ký',
  SIGNED: 'Đã ký',
  PAID: 'Đã trả đủ',
  SUPERSEDED: 'Đã thay bằng bản khác',
  DISCARDED: 'Đã huỷ',
}
export const purchaseContractStatus = (status: string | null) =>
  status ? (CONTRACT_STATUSES[status] ?? 'Không xác định') : null

/** Câu báo lỗi khi mở lần mua; null thì dùng câu chung của mã lỗi */
const START_ERRORS: Record<string, string> = {
  SERVICE_VISIT_NOT_FOUND: 'Buổi này không còn là của bạn. Kéo xuống để tải lại.',
  EQUIPMENT_PICKUP_ITEM_NOT_FOUND: 'Thiết bị này không thuộc yêu cầu của buổi này. Kéo xuống để tải lại.',
  AFTER_SALES_INVALID_STATE:
    'Chưa mở được: buổi chưa bắt đầu, không phải buổi sửa, hoặc thiết bị chưa được cho trả nguyên trạng (còn đang xét đổi mới miễn phí). Đã tải lại.',
  AFTER_SALES_REPLACEMENT_PURCHASE_EXISTS:
    'Thiết bị này đã được mua thay thế theo cách cũ (báo giá thay thế đã trả tiền).',
  AFTER_SALES_TECHNICIAN_UNAVAILABLE:
    'Bạn đang có một lịch khảo sát khác trong giờ tới. Hoàn tất hoặc dời lịch đó rồi thử lại.',
}
export const startPurchaseErrorText = (code: string | null | undefined) => (code ? (START_ERRORS[code] ?? null) : null)

const ORIGINS: Record<string, string> = {
  ON_SITE: 'Mở khi kỹ thuật viên kiểm tra tại công trình',
  OFF_SITE: 'Mở sau khi thiết bị mang đi sửa không sửa được',
}
/** Nguồn của lần mua (9bff5a9); lần mua tại công trình không có phiếu nhận thiết bị */
export const purchaseOriginLabel = (origin: string | null | undefined) =>
  origin ? (ORIGINS[origin] ?? 'Không xác định') : null

/** Dòng thiết bị của khách có gì về hư hỏng / mua thay thế để hiện */
export const hasDeviceStory = (a: {
  nonOperationalSince?: string | null
  replacementPurchase?: unknown
  replacedByAssetId?: string | null
}) => Boolean(a.nonOperationalSince || a.replacementPurchase || a.replacedByAssetId)
