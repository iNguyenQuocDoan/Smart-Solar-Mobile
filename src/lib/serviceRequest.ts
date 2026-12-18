import type { ServiceItem, ServiceRequest, ServiceRequestSummary, ServiceVisit } from '@/lib/api/types'
import { RETURN_NOTE_MAX, hasEquipmentAway } from './pickup.ts'
import { normalizeTime } from './payment/rules.ts'
import type { DisasterClaimView } from '@/lib/api/businessV3'
import type { Tone } from '@/lib/status'

// Yêu cầu bảo hành, sửa chữa, bảo trì của khách, nhãn và việc tiếp theo chép từ web (smart-solar serviceDisplay.ts). Điện thoại
// làm phần báo lỗi, xác nhận lịch, xác nhận giao và nhận lại thiết bị, xem báo giá, nghiệm thu; khách tự duyệt và trả tiền trên web

export const DESCRIPTION_MIN = 5
export const DESCRIPTION_MAX = 2000
export const REASON_MAX = 1000
export const MAX_FAULT_PHOTOS = 10

const KINDS: Record<string, string> = {
  FAULT: 'Báo lỗi',
  MAINTENANCE: 'Bảo trì theo gói',
  ONE_TIME_MAINTENANCE: 'Bảo trì lẻ',
}

const STATUSES: Record<string, string> = {
  SUBMITTED: 'Chờ xếp lịch',
  SCHEDULED: 'Đã có lịch hẹn',
  IN_PROGRESS: 'Kỹ thuật viên đang làm',
  AWAITING_DECISION: 'Đang xét bảo hành',
  AWAITING_QUOTATION: 'Chờ báo giá',
  AWAITING_CUSTOMER: 'Chờ duyệt và thanh toán báo giá',
  READY_FOR_WORK: 'Chờ xếp lịch làm',
  PENDING_CUSTOMER_ACCEPTANCE: 'Chờ bạn nghiệm thu',
  DISPUTED: 'Bạn chưa đồng ý kết quả',
  REWORK_REQUIRED: 'Chờ làm lại',
  COMPLETED: 'Hoàn thành',
  NOT_COMPLETED: 'Không hoàn thành',
  CANCELLED: 'Đã huỷ',
  CLOSED_DUPLICATE: 'Trùng yêu cầu khác',
}

const OUTCOMES: Record<string, string> = {
  NO_FAULT_FOUND: 'Không phát hiện lỗi',
  REPAIRED: 'Đã sửa xong',
  MAINTENANCE_DONE: 'Đã bảo trì xong',
  CUSTOMER_ABSENT: 'Khách vắng nhà',
  // 9bff5a9: thiết bị không sửa, khách mua thiết bị mới theo hợp đồng mới (yêu cầu này NOT_COMPLETED, không phải đã sửa)
  REPLACEMENT_PURCHASE: 'Không sửa: bạn mua thiết bị mới thay thế theo hợp đồng mới',
}

const PURPOSES: Record<string, string> = {
  INSPECTION: 'Kiểm tra',
  REPAIR: 'Sửa chữa',
  MAINTENANCE: 'Bảo trì',
  REWORK: 'Làm lại',
}

const COVERAGES: Record<string, string> = {
  PENDING: 'Đang xét bảo hành',
  INSTALLATION_WARRANTY: 'Bảo hành lắp đặt',
  REPAIR_WARRANTY: 'Bảo hành sửa chữa',
  DISASTER_PROTECTION: 'Gói bảo vệ thiên tai',
  MANUFACTURER_WARRANTY: 'Bảo hành của hãng',
  WARRANTY_EXTENSION: 'Gia hạn bảo hành',
  CHARGEABLE: 'Bạn trả tiền',
}

const FINAL = ['COMPLETED', 'NOT_COMPLETED', 'CANCELLED', 'CLOSED_DUPLICATE']

export const requestKindLabel = (kind: string) => KINDS[kind] ?? kind
export const outcomeLabel = (outcome: string) => OUTCOMES[outcome] ?? outcome
export const visitPurposeLabel = (purpose: string) => PURPOSES[purpose] ?? purpose
export const coverageLabel = (coverage: string) => COVERAGES[coverage] ?? coverage
/** Cho nhân viên: "Khách trả" thay vì "Bạn trả tiền" */
export const staffCoverageLabel = (coverage: string) =>
  coverage === 'CHARGEABLE' ? 'Khách trả tiền' : coverageLabel(coverage)

type RequestLike = Pick<ServiceRequest, 'status'> & Partial<Pick<ServiceRequest, 'equipmentPickups' | 'visits'>>

/** Khách phải làm: nghiệm thu, duyệt báo giá, xác nhận phiếu nhận, xác nhận giờ hẹn */
export function customerTodo(r: RequestLike) {
  if (r.status === 'PENDING_CUSTOMER_ACCEPTANCE' || r.status === 'AWAITING_CUSTOMER') return true
  if ((r.equipmentPickups ?? []).some((p) => p.status === 'PENDING_ACKNOWLEDGEMENT')) return true
  return r.visits ? visitAwaitingCustomer({ visits: r.visits }) !== null : false
}

export function requestStatus(r: RequestLike): { label: string; tone: Tone } {
  const label = STATUSES[r.status] ?? r.status
  if (customerTodo(r)) return { label, tone: 'danger' }
  if (r.status === 'COMPLETED') return { label, tone: 'success' }
  if (FINAL.includes(r.status)) return { label, tone: 'neutral' }
  return { label, tone: 'info' }
}

/** Việc cần làm lên đầu, rồi yêu cầu đang mở, đã đóng xuống cuối; cùng nhóm thì mới gửi lên trước */
export function byRank(a: RequestLike & { createdAt: string }, b: RequestLike & { createdAt: string }) {
  const rank = (r: RequestLike) => (customerTodo(r) ? 0 : FINAL.includes(r.status) ? 2 : 1)
  return rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt)
}

/** Buổi hẹn đang mở: đã hẹn hoặc đang làm */
export const openVisit = (r: Pick<ServiceRequest, 'visits'>) =>
  r.visits.find((v) => v.status === 'SCHEDULED' || v.status === 'IN_PROGRESS') ?? null

/** Buổi hẹn khách phải xác nhận (giờ hẹn khác giờ khách chọn) */
export function visitAwaitingCustomer(r: Pick<ServiceRequest, 'visits'>): ServiceVisit | null {
  const visit = openVisit(r)
  return visit && visit.status === 'SCHEDULED' && visit.customerConfirmationRequired && !visit.customerConfirmedAt
    ? visit
    : null
}

/** Buổi hẹn mới nhất có báo cáo, để khách đọc trước khi nghiệm thu */
export const lastReport = (r: Pick<ServiceRequest, 'visits'>) => [...r.visits].reverse().find((v) => v.report) ?? null

export type NextStep = { tone: Tone; title: string; body?: string }

/** Đỏ khi khách phải làm, xanh dương khi chờ Smart Solar, xanh lá khi đã ổn */
export function nextStep(r: ServiceRequest, formatAppointment: (start: string, end: string) => string): NextStep {
  const visit = openVisit(r)
  const quotation = r.quotations.find((q) => q.status === 'ISSUED' || q.status === 'ACCEPTED')
  if (r.status === 'COMPLETED')
    return { tone: 'success', title: 'Đã hoàn thành', body: r.outcome ? outcomeLabel(r.outcome) : undefined }
  if (r.status === 'CANCELLED')
    return { tone: 'neutral', title: 'Yêu cầu đã huỷ', body: r.cancellationReason ?? undefined }
  if (r.status === 'NOT_COMPLETED')
    return { tone: 'neutral', title: 'Không hoàn thành', body: r.outcome ? outcomeLabel(r.outcome) : undefined }
  if (r.status === 'CLOSED_DUPLICATE') return { tone: 'neutral', title: 'Đã gộp vào một yêu cầu khác của bạn' }
  if (r.cancellationRequestedAt) return { tone: 'info', title: 'Smart Solar đang xét yêu cầu huỷ của bạn' }
  if ((r.equipmentPickups ?? []).some((p) => p.status === 'PENDING_ACKNOWLEDGEMENT'))
    return {
      tone: 'danger',
      title: 'Bạn cần xác nhận phiếu nhận thiết bị',
      body: 'Kỹ thuật viên mang thiết bị đi sửa. Kiểm serial, tình trạng rồi xác nhận.',
    }
  if (visitAwaitingCustomer(r))
    return { tone: 'danger', title: 'Bạn cần xác nhận lịch hẹn', body: 'Giờ hẹn khác giờ bạn chọn.' }
  if (quotation?.status === 'ISSUED' || quotation?.status === 'ACCEPTED')
    return {
      tone: 'danger',
      title: quotation.status === 'ISSUED' ? 'Bạn cần duyệt báo giá' : 'Bạn cần thanh toán báo giá',
      body: 'Xem báo giá bên dưới. Trả lời và trả tiền với kỹ thuật viên tại chỗ, hoặc làm trên web Smart Solar.',
    }
  switch (r.status) {
    case 'PENDING_CUSTOMER_ACCEPTANCE':
      return {
        tone: 'danger',
        title: 'Bạn cần nghiệm thu',
        body: 'Đọc báo cáo của kỹ thuật viên rồi chọn Đồng ý kết quả hoặc Chưa đạt.',
      }
    case 'SUBMITTED':
      return { tone: 'info', title: 'Smart Solar đang xếp kỹ thuật viên' }
    case 'SCHEDULED':
      if (!visit) return { tone: 'info', title: 'Đã có lịch hẹn' }
      return visit.assignmentStatus === 'ACCEPTED'
        ? {
            tone: 'success',
            title: `${visit.technicianName ?? 'Kỹ thuật viên'} sẽ tới ${visitPurposeLabel(visit.purpose).toLowerCase()}`,
            body: formatAppointment(visit.startsAt, visit.endsAt),
          }
        : { tone: 'info', title: 'Chờ kỹ thuật viên nhận lịch', body: formatAppointment(visit.startsAt, visit.endsAt) }
    case 'IN_PROGRESS':
      return { tone: 'info', title: 'Kỹ thuật viên đang làm tại công trình' }
    case 'AWAITING_DECISION':
      return r.items.some((i) => i.entitlementOutcome === 'INSUFFICIENT_INFORMATION')
        ? { tone: 'info', title: INSUFFICIENT_TEXT }
        : { tone: 'info', title: 'Smart Solar đang xét lỗi nào được bảo hành' }
    case 'AWAITING_QUOTATION':
      return { tone: 'info', title: 'Smart Solar đang lập báo giá' }
    case 'READY_FOR_WORK':
      return hasEquipmentAway(r.equipmentPickups ?? [])
        ? { tone: 'info', title: 'Thiết bị đang được sửa', body: 'Thiết bị về thì Smart Solar hẹn lịch lắp lại.' }
        : { tone: 'info', title: 'Smart Solar đang xếp lịch làm' }
    case 'DISPUTED':
      return { tone: 'info', title: 'Smart Solar đang xem ý kiến của bạn về kết quả' }
    case 'REWORK_REQUIRED':
      return { tone: 'info', title: 'Smart Solar sẽ hẹn lịch làm lại' }
    default:
      return { tone: 'neutral', title: requestStatus(r).label }
  }
}

export const INSUFFICIENT_TEXT = 'Kỹ thuật viên đang bổ sung thông tin bảo hành'

/** Bảo hành của một hạng mục cho khách: đang bổ sung thông tin thì không hiện giá, không hiện "chờ duyệt" */
export function itemCoverageText(item: Pick<ServiceItem, 'coverage' | 'entitlementOutcome'>): string {
  if (item.coverage === 'PENDING' && item.entitlementOutcome === 'INSUFFICIENT_INFORMATION') return INSUFFICIENT_TEXT
  return coverageLabel(item.coverage)
}

/** Hạng mục còn chờ xét (chưa có giá cho khách) */
export const itemUndecided = (item: Pick<ServiceItem, 'coverage'>) => item.coverage === 'PENDING'

const STAGES = [
  { stage: 'INSPECTION', label: 'Kiểm tra' },
  { stage: 'REPAIR', label: 'Sửa chữa' },
  { stage: 'ACCEPTANCE', label: 'Nghiệm thu' },
] as const

const STAGE_DETAILS: Record<string, string> = {
  ENTITLEMENT_EVALUATION: 'Đang xét bảo hành',
  QUOTATION: 'Báo giá',
  CUSTOMER_APPROVAL_AND_PAYMENT: 'Thanh toán',
  READY_TO_START: 'Chờ xếp lịch làm',
  REWORK: 'Làm lại',
  DISPUTE: 'Đang xem ý kiến của bạn',
}

export type StageStep = { label: string; state: 'done' | 'current' | 'todo' }

/**
 * Tiến trình 1 Kiểm tra → 2 Sửa chữa → 3 Nghiệm thu theo `stage` / `stageStep` / `stageDetail` backend tính, không tự suy ra. Bước phụ
 * (Báo giá, Thanh toán…) hiện dưới bước đang làm. null khi máy chủ không gửi hoặc yêu cầu đã đóng (CLOSED)
 */
export function stageProgress(
  r: Pick<ServiceRequestSummary, 'stage' | 'stageStep' | 'stageDetail' | 'status'>,
): { steps: StageStep[]; detail: string | null } | null {
  const step = r.stageStep ?? 0
  if (!r.stage || r.stage === 'CLOSED' || step < 1) return null
  const finished = r.status === 'COMPLETED' || r.status === 'NOT_COMPLETED'
  return {
    steps: STAGES.map((s, i) => ({
      label: s.label,
      state: i + 1 < step || (finished && i + 1 === step) ? 'done' : i + 1 === step ? 'current' : 'todo',
    })),
    detail: r.stageDetail ? (STAGE_DETAILS[r.stageDetail] ?? null) : null,
  }
}

/** Một dòng cho danh sách: "Bước 2/3: Sửa chữa, Báo giá"; null khi không có tiến trình */
export function stageText(r: Pick<ServiceRequestSummary, 'stage' | 'stageStep' | 'stageDetail' | 'status'>) {
  const progress = stageProgress(r)
  if (!progress) return null
  const step = r.stageStep ?? 0
  const current = progress.steps[step - 1]?.label ?? ''
  return `Bước ${step}/3: ${current}${progress.detail ? `, ${progress.detail}` : ''}`
}

/** Đặt lịch lắp lại thiết bị đã sửa / thiết bị thay thế: chọn ít nhất một thiết bị, giờ mong muốn ở tương lai, ghi chú ≤ 500 */
export function returnBookingError(d: { pickupItemIds: string[]; preferredStartsAt: string | null; note: string }) {
  if (d.pickupItemIds.length === 0) return 'Chọn thiết bị cần lắp lại.'
  if (!d.preferredStartsAt) return 'Nhập ngày giờ mong muốn ở tương lai, ví dụ 20/12/2026 và 08:30.'
  if (d.note.trim().length > RETURN_NOTE_MAX) return `Ghi chú tối đa ${RETURN_NOTE_MAX} ký tự.`
  return null
}

/** "20/12/2026" và "08:30" thành giờ Việt Nam ở tương lai; null khi sai hoặc đã qua */
export function futureMoment(date: string, time: string, now: number): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim())
  const clock = normalizeTime(time)
  if (!match || !clock) return null
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  const iso = `${check.toISOString().slice(0, 10)}T${clock}:00+07:00`
  return Date.parse(iso) > now ? iso : null
}

export const DISASTERS: Record<string, string> = { STORM: 'Bão', FLOOD: 'Ngập lụt', LIGHTNING: 'Sét' }

const CLAIM_STATUSES: Record<string, { label: string; tone: Tone }> = {
  NOT_ELIGIBLE: { label: 'Không đủ điều kiện hỗ trợ', tone: 'neutral' },
  // f302d0d: hệ thống tự xét sau khi kỹ thuật viên kiểm tra và chụp ảnh thiệt hại, không có bước duyệt
  SUBMITTED: { label: 'Chờ kỹ thuật viên kiểm tra và chụp ảnh thiệt hại', tone: 'info' },
  APPROVED: { label: 'Được hỗ trợ', tone: 'success' },
  REJECTED: { label: 'Không được hỗ trợ', tone: 'neutral' },
  RECONSIDERATION_REQUESTED: { label: 'Đang xét lại', tone: 'info' },
}
export const claimStatus = (claim: Pick<DisasterClaimView, 'status'>) =>
  CLAIM_STATUSES[claim.status] ?? { label: claim.status, tone: 'neutral' as Tone }

/** "5/9/2026" và giờ "14:30" (bỏ trống là 0 giờ) thành giờ Việt Nam; null khi sai ngày, sai giờ hoặc ở tương lai */
export function incidentAt(date: string, time: string, now: number): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim())
  const clock = time.trim() ? normalizeTime(time) : '00:00'
  if (!match || !clock) return null
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])]
  // 31/2 bị Date đẩy sang tháng sau nên so lại từng phần
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  const iso = `${check.toISOString().slice(0, 10)}T${clock}:00+07:00`
  return Date.parse(iso) <= now ? iso : null
}

/** Mô tả lỗi: ít nhất 5 ký tự như backend */
export function faultError(d: { projectId: string; description: string }): string | null {
  if (!d.projectId) return 'Chọn công trình.'
  const text = d.description.trim()
  if (text.length < DESCRIPTION_MIN) return `Mô tả lỗi ít nhất ${DESCRIPTION_MIN} ký tự.`
  if (text.length > DESCRIPTION_MAX) return `Mô tả tối đa ${DESCRIPTION_MAX} ký tự.`
  return null
}
