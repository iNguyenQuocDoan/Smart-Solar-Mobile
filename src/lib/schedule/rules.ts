import type { ContractView, InstallationScheduleRequest, InstallationScheduleView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatAppointment, formatMoment, dateOf } from '../format.ts'
import { normalizeTime } from '../payment/rules.ts'
import type { Tone } from '../status.ts'

// Lịch thi công kỹ thuật viên đã khảo sát thống nhất với khách. Port từ features/installation-schedules/scheduleRules.ts và
// scheduleDisplay.ts của web, giữ nguyên hành vi. Chỉ để bật / tắt nút và báo lỗi trước khi gửi; backend vẫn kiểm lại giờ làm, lịch
// nghỉ, khu vực, việc khác. Chỉ import tương đối để chạy được bằng node --test

/** Ghi chú, lý do: backend cắt ở 500 ký tự */
export const SCHEDULE_NOTE_MAX = 500
/** Khung trống xem tối đa 31 ngày một lần; một lần thi công 1–60 ngày */
export const AVAILABILITY_MAX_DAYS = 31
export const AVAILABILITY_DURATION_MAX_DAYS = 60

type Schedule = Pick<InstallationScheduleView, 'status'>

/** Lịch đang hiệu lực (mỗi hợp đồng nhiều nhất một): dự kiến, đã xác nhận, phải hẹn lại */
export const isLiveSchedule = (s: Schedule) =>
  s.status === 'PLANNED' || s.status === 'CONFIRMED' || s.status === 'RESCHEDULE_REQUIRED'

/** Lịch đang hiệu lực trong lịch sử của một hợp đồng (backend trả mới nhất trước) */
export const liveSchedule = <T extends Schedule>(history: T[] | undefined): T | null =>
  history?.find(isLiveSchedule) ?? null

/**
 * Hợp đồng 30/70 hẹn được ngày khi khoản 30% đã trả (`paymentPlan.depositPaid`), như backend. Business V4: hợp đồng đã ký (SIGNED) vẫn
 * có thể đang chờ đặt cọc nên không suy từ trạng thái ký. Hợp đồng cũ đặt cọc trước (AWAITING_SIGNATURE): lịch dự kiến tới khi ký giấy
 */
const PLAN_SCHEDULABLE = ['AWAITING_SIGNATURE', 'SIGNED', 'PAID']
export const isSchedulableContract = (c: Pick<ContractView, 'status' | 'paymentPlan'> | null | undefined) =>
  Boolean(c?.paymentPlan?.depositPaid) && PLAN_SCHEDULABLE.includes(c!.status)

/** Dự án thi công đã bắt đầu / đã huỷ thì không đổi lịch ở đây */
const STARTED_PROJECT = ['IN_PROGRESS', 'REWORK_REQUIRED', 'PENDING_CUSTOMER_ACCEPTANCE', 'COMPLETED', 'CANCELLED']
export const projectLocksSchedule = (projectStatus: string | null | undefined) =>
  projectStatus != null && STARTED_PROJECT.includes(projectStatus)

/** Huỷ ở đây chỉ lịch dự kiến hoặc phải hẹn lại; lịch đã xác nhận là phân công của dự án thi công, quản lý xử lý */
export const canCancelSchedule = (s: Schedule | null | undefined) =>
  s?.status === 'PLANNED' || s?.status === 'RESCHEDULE_REQUIRED'

// ---------- Form hẹn ngày ----------

export type ScheduleForm = {
  /** YYYY-MM-DD giờ Việt Nam */
  date: string
  /** HH:mm (gõ tay, đọc bằng normalizeTime) */
  startTime: string
  endDate: string
  endTime: string
  agreementNote: string
  reason: string
}

/** "2026-11-29" + "08:00" hiểu là giờ Việt Nam */
export const vnIso = (date: string, time: string) => `${date}T${time}:00+07:00`

export type ScheduleErrors = Partial<Record<keyof ScheduleForm, string>>

/**
 * Lỗi của form hẹn ngày. `changing`: đã có lịch đang hiệu lực, đổi thì bắt buộc lý do. Giờ bắt đầu phải ở tương lai và trước giờ
 * kết thúc; số ngày tối đa của một lần thi công là cài đặt của quản trị nên để backend kiểm
 */
export function scheduleFormErrors(form: ScheduleForm, changing: boolean, now = Date.now()): ScheduleErrors {
  const errors: ScheduleErrors = {}
  const start = normalizeTime(form.startTime)
  const end = normalizeTime(form.endTime)
  if (!form.date || !start) errors.startTime = 'Ghi giờ bắt đầu dạng 08:00.'
  if (!form.endDate || !end) errors.endTime = 'Ghi giờ kết thúc dạng 17:00.'
  if (start && end && form.date && form.endDate) {
    const from = Date.parse(vnIso(form.date, start))
    const to = Date.parse(vnIso(form.endDate, end))
    if (from <= now) errors.date = 'Giờ bắt đầu phải ở tương lai.'
    if (to <= from) errors.endDate = 'Giờ kết thúc phải sau giờ bắt đầu.'
  }
  const note = form.agreementNote.trim()
  if (!note) errors.agreementNote = 'Ghi khách đồng ý ngày này thế nào và lúc nào.'
  else if (note.length > SCHEDULE_NOTE_MAX) errors.agreementNote = `Tối đa ${SCHEDULE_NOTE_MAX} ký tự.`
  const reason = form.reason.trim()
  if (changing && !reason) errors.reason = 'Ghi lý do đổi ngày.'
  else if (reason.length > SCHEDULE_NOTE_MAX) errors.reason = `Tối đa ${SCHEDULE_NOTE_MAX} ký tự.`
  return errors
}

/** Body gửi lên: đổi lịch đang có thì kèm lý do và `expectedRevision` của lịch đó */
export function scheduleBody(
  form: ScheduleForm,
  live: Pick<InstallationScheduleView, 'revision'> | null,
): InstallationScheduleRequest {
  return {
    startsAt: vnIso(form.date, normalizeTime(form.startTime) ?? form.startTime),
    endsAt: vnIso(form.endDate, normalizeTime(form.endTime) ?? form.endTime),
    customerAgreementNote: form.agreementNote.trim(),
    reason: live ? form.reason.trim() : null,
    expectedRevision: live ? live.revision : null,
  }
}

/** Lý do huỷ lịch: bắt buộc, tối đa 500 ký tự */
export function cancelReasonError(text: string) {
  if (!text.trim()) return 'Ghi lý do huỷ lịch.'
  return text.trim().length > SCHEDULE_NOTE_MAX ? `Tối đa ${SCHEDULE_NOTE_MAX} ký tự.` : null
}

/** Số ngày thi công để xem khung trống: 1–60 */
export const durationError = (days: number) =>
  Number.isInteger(days) && days >= 1 && days <= AVAILABILITY_DURATION_MAX_DAYS
    ? null
    : `Số ngày thi công từ 1 đến ${AVAILABILITY_DURATION_MAX_DAYS}.`

const vnParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** "2026-11-25" và "08:00" theo giờ Việt Nam của một mốc ISO, bất kể múi giờ của máy */
export function vnDateTime(iso: string) {
  const parts = Object.fromEntries(vnParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** Khung trống đã chọn đổ vào các ô ngày giờ của form (khung không giữ chỗ, backend kiểm lại lúc ghi) */
export function slotToForm(slot: { startsAt: string; endsAt: string }) {
  const start = vnDateTime(slot.startsAt)
  const end = vnDateTime(slot.endsAt)
  return { date: start.date, startTime: start.time, endDate: end.date, endTime: end.time }
}

// ---------- Nhãn và câu ----------

const STATUSES: Record<string, { label: string; tone: Tone }> = {
  PLANNED: { label: 'Dự kiến, chưa xác nhận', tone: 'info' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'success' },
  RESCHEDULE_REQUIRED: { label: 'Phải hẹn lại', tone: 'danger' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
}

export const scheduleStatusMeta = (status: string) => STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }

/** "Thứ Bảy, 29/11/2026, 08:00–17:00", hoặc hai mốc khi kéo qua nhiều ngày */
export function scheduleWhen(s: Pick<InstallationScheduleView, 'startsAt' | 'endsAt'>) {
  if (dateOf(s.startsAt) === dateOf(s.endsAt)) return formatAppointment(s.startsAt, s.endsAt)
  return `${formatMoment(s.startsAt)} – ${formatMoment(s.endsAt)}`
}

const RESCHEDULE_REASONS: Record<string, string> = {
  TECHNICIAN_UNAVAILABLE: 'Bạn không còn rảnh hoặc không còn nhận được khoảng thời gian này.',
  INVALID_SCHEDULE:
    'Khoảng thời gian không còn hợp lệ (thường là đã qua giờ bắt đầu trước khi hợp đồng sẵn sàng thi công).',
  COVERAGE_CHANGED:
    'Khu vực của công trình đã đổi; cần quản lý cho phép giao ngoài khu vực hoặc chọn kỹ thuật viên khác.',
  PROJECT_NOT_ASSIGNABLE: 'Dự án thi công đã được giao cho người khác hoặc không giao lại được; quản lý quyết định.',
}

export const rescheduleReasonText = (code: string | null | undefined) =>
  code ? (RESCHEDULE_REASONS[code] ?? 'Lịch không xác nhận được, cần hẹn ngày khác.') : 'Cần hẹn ngày khác.'

/** Lý do huỷ do hệ thống ghi khi đổi lịch ("REPLACED: <lý do>") viết lại cho người đọc */
export function cancellationText(reason: string | null | undefined) {
  if (!reason) return null
  return reason.startsWith('REPLACED:') ? `Đổi sang lịch mới: ${reason.slice('REPLACED:'.length).trim()}` : reason
}

const INELIGIBLE: Record<string, string> = {
  TECHNICIAN_INACTIVE: 'tài khoản không hoạt động',
  TECHNICIAN_SCHEDULING_DISABLED: 'đang tắt nhận lịch',
  TECHNICIAN_OUTSIDE_ZONE: 'không thuộc khu vực của công trình',
  OUTSIDE_WORKING_HOURS: 'ngoài giờ làm',
  TECHNICIAN_ON_LEAVE: 'đang nghỉ',
  TECHNICIAN_SCHEDULE_CONFLICT: 'trùng lịch khác',
  DAILY_LIMIT_REACHED: 'đã đủ số lịch trong ngày',
  SCHEDULE_CONFLICT: 'trùng lịch khác',
  PLANNED_CONFLICT: 'đã hẹn thi công công trình khác trong khoảng này',
}

/** Câu lỗi khi ghi / đổi / huỷ lịch; không nhận được khoảng giờ thì ghi rõ vì sao (`details.reason`) */
export function scheduleErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return error.retryAfter
        ? `Bạn thao tác quá nhanh. Thử lại sau ${error.retryAfter} giây.`
        : 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.'
    if (error.code === 'INSTALLATION_SCHEDULE_TECHNICIAN_INELIGIBLE') {
      const reason = (error.details as { reason?: unknown } | null)?.reason
      const text = typeof reason === 'string' ? INELIGIBLE[reason] : undefined
      if (text) return `Bạn không nhận được khoảng thời gian này: ${text}. Chọn giờ khác.`
    }
    return (error.code && messageForCode(error.code)) || error.message
  }
  return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

/** Vì sao không nhận được một khung trống: backend trả mã hoặc câu tiếng Anh, không hiện nguyên văn */
export function slotReasonText(reason: string | null | undefined) {
  if (!reason) return null
  const code = INELIGIBLE[reason]
  if (code) return code.charAt(0).toUpperCase() + code.slice(1)
  if (/already has (an|another) installation (planned|agreed)/i.test(reason))
    return 'Bạn đã có lịch thi công khác trong khoảng này'
  if (/must be in the future/i.test(reason)) return 'Đã qua giờ bắt đầu'
  const horizon = /within (\d+) days/i.exec(reason)
  if (horizon) return `Chỉ hẹn được trong ${horizon[1]} ngày tới`
  const span = /at most (\d+) local days/i.exec(reason)
  if (span) return `Một lần thi công dài tối đa ${span[1]} ngày`
  return 'Không nhận được khung này'
}

/** Bước "Hẹn ngày thi công" trong các bước tại công trình */
export function scheduleStepText(live: InstallationScheduleView | null): { detail: string; done: boolean } {
  if (!live) return { detail: 'Thống nhất ngày với khách rồi ghi lại.', done: false }
  const when = scheduleWhen(live)
  if (live.status === 'CONFIRMED') return { detail: `Đã xác nhận: ${when}.`, done: true }
  if (live.status === 'RESCHEDULE_REQUIRED')
    return { detail: `Phải hẹn lại. ${rescheduleReasonText(live.rescheduleReasonCode)}`, done: false }
  if (live.awaitingContractSignature)
    return { detail: `Dự kiến ${when}. Ký xong hợp đồng thì lịch được xác nhận.`, done: false }
  return { detail: `Dự kiến ${when}. Hệ thống đang xác nhận.`, done: false }
}
