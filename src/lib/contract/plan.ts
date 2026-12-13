import type { ContractPaymentPlanView } from '@/lib/api/types'
import type { Tone } from '@/lib/status'
import { contractStatus } from './signing.ts'

// Giai đoạn của kế hoạch 30/70 (Business V4): ký trước, đặt cọc 30% sau khi hai bên đã ký, lắp đặt khi đã đặt cọc, 70% thanh toán
// sau khi khách nghiệm thu (hạn thực tế đọc `dueAt` backend trả). Chỉ đọc `stage` backend trả: hợp đồng đã ký chưa có nghĩa là đã đặt cọc. Không import
// giá trị qua "@/" để chạy được bằng node --test

const STAGES: Record<string, { label: string; tone: Tone }> = {
  DRAFT_CREATED: { label: 'Chưa ký xong', tone: 'neutral' },
  SIGNED_AWAITING_DEPOSIT: { label: 'Đã ký, chờ đặt cọc 30%', tone: 'danger' },
  DEPOSIT_VERIFIED: { label: 'Đã đặt cọc 30%, chờ ký', tone: 'info' },
  READY_FOR_INSTALLATION: { label: 'Đã đặt cọc, sẵn sàng thi công', tone: 'success' },
  BALANCE_DUE: { label: 'Khoản 70% đến hạn', tone: 'danger' },
  BALANCE_OVERDUE: { label: 'Khoản 70% quá hạn', tone: 'danger' },
  FULLY_PAID: { label: 'Đã trả đủ', tone: 'success' },
  DISCARDED: { label: 'Đã huỷ', tone: 'neutral' },
}

export const planStage = (stage: string | null | undefined) =>
  (stage ? STAGES[stage] : undefined) ?? { label: stage ?? '—', tone: 'neutral' as Tone }

/** Hợp đồng cũ đặt cọc trước: trả 30% trước rồi ký bản giấy (backend báo DRAFT_CREATED như hợp đồng mới chưa ký) */
const legacyDepositFirst = (plan: Pick<ContractPaymentPlanView, 'stage'> | null | undefined, status?: string | null) =>
  plan?.stage === 'DRAFT_CREATED' && status === 'AWAITING_SIGNATURE'

/**
 * Khoản khách trả được lúc này: 30% khi hai bên đã ký (hợp đồng cũ đặt cọc trước: 30% trước khi ký), 70% khi đến hạn / quá hạn;
 * null là chưa có gì để trả. Trả được thật hay chưa vẫn theo `paymentState` của khoản
 */
export function payableSequence(
  plan: Pick<ContractPaymentPlanView, 'stage'> | null | undefined,
  contractStatus?: string | null,
): 1 | 2 | null {
  if (plan?.stage === 'SIGNED_AWAITING_DEPOSIT' || legacyDepositFirst(plan, contractStatus)) return 1
  if (plan?.stage === 'BALANCE_DUE' || plan?.stage === 'BALANCE_OVERDUE') return 2
  return null
}

/** Câu ngắn cho khách theo giai đoạn */
export function planStageText(
  plan: Pick<ContractPaymentPlanView, 'stage'> | null | undefined,
  contractStatus?: string | null,
): string | null {
  if (legacyDepositFirst(plan, contractStatus))
    return 'Hợp đồng này đặt cọc 30% trước, rồi ký bản giấy với kỹ thuật viên.'
  switch (plan?.stage) {
    case 'DRAFT_CREATED':
      return 'Khoản 30% mở sau khi bạn và Smart Solar đã ký hợp đồng.'
    case 'SIGNED_AWAITING_DEPOSIT':
      return 'Hợp đồng đã ký đủ hai bên. Đặt cọc 30% để Smart Solar hẹn ngày thi công.'
    case 'DEPOSIT_VERIFIED':
      return 'Đã nhận khoản 30%. Hợp đồng này ký bản giấy với kỹ thuật viên.'
    case 'READY_FOR_INSTALLATION':
      return 'Đã nhận khoản 30%. Khoản 70% mở khi bạn nghiệm thu công trình.'
    case 'BALANCE_DUE':
      return 'Bạn đã nghiệm thu. Trả khoản 70% trước hạn bên dưới.'
    case 'BALANCE_OVERDUE':
      return 'Khoản 70% đã quá hạn. Trả ngay bên dưới.'
    case 'FULLY_PAID':
      return 'Đã trả đủ hợp đồng.'
    default:
      return null
  }
}

/**
 * Một dòng trong danh sách hợp đồng của khách: tình trạng và có việc khách cần làm không (đưa lên đầu). Business V4: hợp đồng chờ khách
 * ký vẫn ở `status` DRAFT nên cần `signing` (trạng thái gói ký, nếu đã đọc) để biết khách cần ký; thu được hay không theo giai đoạn
 */
export function contractRowStatus(
  c: { status: string; paymentPlan?: Pick<ContractPaymentPlanView, 'stage'> | null },
  signing?: string | null,
): { label: string; tone: Tone; todo: boolean } {
  if (signing === 'AWAITING_CUSTOMER_SIGNATURE') return { label: 'Chờ bạn ký', tone: 'danger', todo: true }
  if (signing === 'AWAITING_COMPANY_SIGNATURE')
    return { label: 'Bạn đã ký, chờ Smart Solar ký xác nhận', tone: 'info', todo: false }
  const sequence = payableSequence(c.paymentPlan, c.status)
  if (sequence === 1) return { label: 'Chờ đặt cọc 30%', tone: 'danger', todo: true }
  if (sequence === 2) return { ...planStage(c.paymentPlan?.stage), todo: true }
  // Hợp đồng cũ chờ ký bản giấy với kỹ thuật viên
  if (c.status === 'AWAITING_SIGNATURE') return { ...contractStatus(c.status), todo: true }
  return { ...contractStatus(c.status), todo: false }
}
