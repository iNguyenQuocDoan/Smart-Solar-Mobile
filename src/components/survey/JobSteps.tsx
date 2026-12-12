import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter, type Href } from 'expo-router'
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Button, Panel, SectionTitle } from '@/components/ui'
import { Note } from '@/components/form'
import { StartSurvey } from '@/components/survey/StartSurvey'
import { useTechnicalReview, useTechSigning } from '@/hooks/contracts'
import { useTechInstallation } from '@/hooks/queries'
import {
  useContract,
  useContractSchedules,
  useInstallmentPayment,
  useOnsiteSurvey,
  useTechQuotations,
} from '@/hooks/techJob'
import type { TechnicianJob } from '@/lib/api/types'
import { reviewStepText } from '@/lib/contract/review'
import { techSignStepText, usesPaperFlow } from '@/lib/contract/signing'
import { formatMoment } from '@/lib/format'
import { depositStepText } from '@/lib/payment/display'
import { BALANCE_SEQUENCE, DEPOSIT_SEQUENCE, isVerifiedInstallmentPaid } from '@/lib/payment/rules'
import { signatureStepText } from '@/lib/payment/signature'
import { quotationStepText } from '@/lib/quotation/display'
import { quotationStage } from '@/lib/quotation/rules'
import { liveSchedule, scheduleStepText } from '@/lib/schedule/rules'
import { installationStepText } from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Tiến độ làm việc tại công trình (Business V4): Khảo sát → Báo giá → Hoàn tất hợp đồng → Ký hợp đồng (khách ký trong app của khách,
// quản lý Smart Solar ký xác nhận) → Thu 30% (khi hai bên đã ký) → Hẹn ngày thi công (khi đã nhận 30%) → Lắp đặt → Thu 70% (khách
// nghiệm thu thì đến hạn trong 72 giờ). Mỗi bước nói việc tiếp theo và mở màn của bước đó. Thu được hay chưa theo đúng tình trạng
// khoản backend trả, không suy từ trạng thái ký. Hợp đồng cũ đặt cọc trước (AWAITING_SIGNATURE): thu 30% trước, rồi ký bản giấy

const WORKING_STATUSES = new Set(['ACCEPTED', 'ASSIGNED', 'COMPLETED'])
const BALANCE_STAGES = new Set(['BALANCE_DUE', 'BALANCE_OVERDUE', 'FULLY_PAID'])

type StepState = 'done' | 'current' | 'todo'

export function JobSteps({ job }: { job: TechnicianJob }) {
  const router = useRouter()
  const working = WORKING_STATUSES.has(job.status)
  const survey = useOnsiteSurvey(job.appointmentId, { enabled: working })
  const view = survey.data ?? null
  const completed = job.status === 'COMPLETED' || view?.status === 'COMPLETED'
  const quotes = useTechQuotations(job.surveyRequestId, { enabled: working && completed })
  const contractId = quotes.data?.find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const contract = useContract(contractId, { enabled: working })
  const plan = contract.data?.paymentPlan ?? null
  const review = useTechnicalReview(contractId, { enabled: working })
  const signing = useTechSigning(contractId, { enabled: working })
  const deposit = useInstallmentPayment(contractId, DEPOSIT_SEQUENCE, { enabled: working })
  const depositPaid = Boolean(plan?.depositPaid) || isVerifiedInstallmentPaid(deposit.data)
  // Khoản 70% chỉ đọc khi kế hoạch đã tới lúc thu 70%
  const balanceOpen = BALANCE_STAGES.has(plan?.stage ?? '')
  const balance = useInstallmentPayment(contractId, BALANCE_SEQUENCE, { enabled: working && balanceOpen })
  const schedules = useContractSchedules(contractId, { enabled: working && depositPaid })
  const live = liveSchedule(schedules.data)
  // Lịch được xác nhận thì backend lập dự án thi công và giao cho mình; chỉ đọc khi đã có dự án
  const projectId = working && depositPaid ? (live?.projectId ?? '') : ''
  const project = useTechInstallation(projectId)
  if (!working) return null

  const started = completed || view?.status === 'IN_PROGRESS'
  const open = (
    pathname:
      | '/tech/job/[id]/survey'
      | '/tech/job/[id]/quote'
      | '/tech/job/[id]/review'
      | '/tech/job/[id]/contract'
      | '/tech/job/[id]/schedule',
  ) => router.push({ pathname, params: { id: job.appointmentId } })
  const openPayment = (sequence: number) =>
    router.push({
      pathname: '/tech/job/[id]/payment',
      params:
        sequence === BALANCE_SEQUENCE ? { id: job.appointmentId, seq: String(sequence) } : { id: job.appointmentId },
    })
  const openSurvey = () => open('/tech/job/[id]/survey')
  const stage = quotes.data ? quotationStage(quotes.data, view?.data.installationFeasibility) : null
  const quote = stage ? quotationStepText(stage) : null
  const agreed = stage?.kind === 'accepted'
  const hasContract = agreed && Boolean(contractId)
  // Hợp đồng cũ đặt cọc trước ký bản giấy sau khi nhận 30%; hợp đồng mới ký trong app trước rồi mới thu 30%
  const legacyPaper = contract.data?.status === 'AWAITING_SIGNATURE'
  const reviewStep = review.data ? reviewStepText(review.data.review) : null
  const finalized = legacyPaper || Boolean(reviewStep?.done)
  const paperSet = plan?.signature ?? null
  const paper = usesPaperFlow(contract.data?.status, signing.data)
  const signed = paper
    ? contract.data
      ? signatureStepText(contract.data, paperSet)
      : null
    : signing.data
      ? techSignStepText(signing.data)
      : null
  const depositStep = deposit.data ? depositStepText(deposit.data) : null
  const depositPayable = Boolean(deposit.data) && deposit.data!.paymentState !== 'NOT_PAYABLE'
  const balanceStep = balance.data ? depositStepText(balance.data) : null
  const openProject = () => router.push({ pathname: '/tech/installation/[id]', params: { id: projectId } } as Href)
  const schedule = schedules.data ? scheduleStepText(live) : null
  const install = project.data ? installationStepText(project.data) : null
  const signTodo = !hasContract || (paper ? !depositPaid : !finalized)

  return (
    <Panel>
      <SectionTitle>Các bước tại công trình</SectionTitle>
      <Step
        index={1}
        title="Khảo sát"
        state={completed ? 'done' : 'current'}
        detail={
          completed
            ? `Đã hoàn thành${view?.completedAt ? ` lúc ${formatMoment(view.completedAt)}` : ''}.`
            : started
              ? `Đang khảo sát từ ${formatMoment(view?.startedAt)}.`
              : 'Chưa bắt đầu.'
        }
      >
        {survey.isPending ? null : survey.error ? (
          <Note tone="danger">{survey.error.message}</Note>
        ) : started ? (
          <Button
            label={completed ? 'Xem biên bản' : 'Mở biên bản khảo sát'}
            icon="document-text-outline"
            variant={completed ? 'secondary' : 'primary'}
            onPress={openSurvey}
          />
        ) : (
          <StartSurvey job={job} onStarted={openSurvey} />
        )}
      </Step>
      <Step
        index={2}
        title="Báo giá"
        state={!completed ? 'todo' : quote?.done ? 'done' : 'current'}
        detail={
          !completed
            ? 'Mở khi khảo sát xong.'
            : quotes.isPending
              ? 'Đang tải báo giá…'
              : quotes.error
                ? quotes.error.message
                : (quote?.detail ?? 'Lập từ vật tư đã chốt trong biên bản.')
        }
      >
        {completed && quote?.action ? (
          <Button
            label={quote.action}
            icon={quote.done ? 'receipt-outline' : 'calculator-outline'}
            variant={quote.done ? 'secondary' : 'primary'}
            onPress={() => open('/tech/job/[id]/quote')}
          />
        ) : completed && quotes.error ? (
          <Button label="Thử lại" variant="secondary" compact onPress={() => void quotes.refetch()} />
        ) : null}
      </Step>
      <Step
        index={3}
        title="Hoàn tất hợp đồng"
        state={!hasContract ? 'todo' : finalized ? 'done' : 'current'}
        detail={
          !agreed || !contractId
            ? 'Khách đồng ý báo giá thì hợp đồng được lập. Kiểm tra, bổ sung rồi bấm Hoàn tất để ký.'
            : legacyPaper
              ? 'Hợp đồng cũ (đặt cọc trước), ký bản giấy.'
              : review.isPending
                ? 'Đang tải hợp đồng…'
                : review.error
                  ? review.error.message
                  : (reviewStep?.detail ?? '')
        }
      >
        {hasContract && review.data && !legacyPaper ? (
          <Button
            label={review.data.allowedActions.canSubmit && !finalized ? 'Hoàn tất để ký' : 'Xem hợp đồng'}
            icon="checkmark-done-outline"
            variant={review.data.allowedActions.canSubmit && !finalized ? 'primary' : 'secondary'}
            onPress={() => open('/tech/job/[id]/review')}
          />
        ) : hasContract && review.error ? (
          <Button label="Thử lại" variant="secondary" compact onPress={() => void review.refetch()} />
        ) : null}
      </Step>
      <Step
        index={4}
        title="Ký hợp đồng"
        state={signTodo ? 'todo' : signed?.done ? 'done' : 'current'}
        detail={
          !hasContract
            ? 'Khách ký trong app của khách, rồi quản lý Smart Solar ký xác nhận.'
            : paper && !depositPaid
              ? 'Hợp đồng cũ: thu 30% trước, rồi khách ký bản in và bạn chụp từng trang.'
              : !paper && !finalized
                ? 'Hoàn tất hợp đồng thì khách nhận thông báo mời ký trong app của khách.'
                : (paper ? contract : signing).isPending
                  ? 'Đang tải tiến độ ký…'
                  : ((paper ? contract : signing).error?.message ?? signed?.detail ?? '')
        }
      >
        {!signTodo && contractId ? (
          <Button
            label={signed?.done ? 'Xem hợp đồng đã ký' : paper ? 'Chụp hợp đồng giấy' : 'Xem tiến độ ký'}
            icon={paper && !signed?.done ? 'camera-outline' : 'document-text-outline'}
            variant={paper && !signed?.done ? 'primary' : 'secondary'}
            onPress={() => open('/tech/job/[id]/contract')}
          />
        ) : null}
      </Step>
      <Step
        index={5}
        title="Thu 30%"
        state={!hasContract ? 'todo' : depositPaid ? 'done' : depositPayable ? 'current' : 'todo'}
        detail={
          !agreed
            ? 'Thu khi khách và Smart Solar đã ký hợp đồng.'
            : !contractId
              ? 'Báo giá này chưa có hợp đồng 30/70. Xử lý trên web Smart Solar.'
              : deposit.isPending
                ? 'Đang tải khoản 30%…'
                : deposit.error
                  ? deposit.error.message
                  : (depositStep?.detail ?? 'Thu bằng mã QR hoặc tiền mặt.')
        }
      >
        {hasContract && (depositPaid || depositPayable) ? (
          <Button
            label={depositPaid ? 'Xem khoản 30%' : 'Thu 30%'}
            icon={depositPaid ? 'checkmark-done-outline' : 'cash-outline'}
            variant={depositPaid ? 'secondary' : 'primary'}
            onPress={() => openPayment(DEPOSIT_SEQUENCE)}
          />
        ) : null}
      </Step>
      <Step
        index={6}
        title="Hẹn ngày thi công"
        state={!depositPaid ? 'todo' : schedule?.done ? 'done' : 'current'}
        detail={
          !depositPaid
            ? 'Hẹn được khi đã nhận khoản 30%.'
            : schedules.isPending
              ? 'Đang tải lịch thi công…'
              : schedules.error
                ? schedules.error.message
                : (schedule?.detail ?? 'Thống nhất ngày với khách rồi ghi lại.')
        }
      >
        {depositPaid && contractId ? (
          <Button
            label={schedule?.done ? 'Xem lịch thi công' : 'Hẹn ngày thi công'}
            icon="calendar-outline"
            variant={schedule?.done ? 'secondary' : 'primary'}
            onPress={() => open('/tech/job/[id]/schedule')}
          />
        ) : null}
      </Step>
      <Step
        index={7}
        title="Lắp đặt"
        state={!projectId ? 'todo' : install?.done ? 'done' : 'current'}
        detail={
          !projectId
            ? 'Lịch thi công được xác nhận thì dự án thi công được lập. Bắt đầu lắp đặt từ đây.'
            : project.isPending
              ? 'Đang tải công trình…'
              : project.error
                ? project.error.message
                : (install?.detail ?? '')
        }
      >
        {projectId && install ? (
          <Button
            label={install.action}
            icon={install.done ? 'checkmark-done-outline' : 'construct-outline'}
            variant={install.primary ? 'primary' : 'secondary'}
            onPress={openProject}
          />
        ) : projectId && project.error ? (
          <Button label="Thử lại" variant="secondary" compact onPress={() => void project.refetch()} />
        ) : null}
      </Step>
      <Step
        index={8}
        title="Thu 70%"
        state={!balanceOpen ? 'todo' : balanceStep?.done || plan?.stage === 'FULLY_PAID' ? 'done' : 'current'}
        detail={
          !balanceOpen
            ? 'Khách nghiệm thu công trình thì khoản 70% đến hạn, khách trả trong 72 giờ.'
            : balance.isPending
              ? 'Đang tải khoản 70%…'
              : balance.error
                ? balance.error.message
                : (balanceStep?.detail ?? '')
        }
      >
        {balanceOpen && contractId ? (
          <Button
            label={balanceStep?.done ? 'Xem khoản 70%' : 'Thu 70%'}
            icon={balanceStep?.done ? 'checkmark-done-outline' : 'cash-outline'}
            variant={balanceStep?.done ? 'secondary' : 'primary'}
            onPress={() => openPayment(BALANCE_SEQUENCE)}
          />
        ) : null}
      </Step>
    </Panel>
  )
}

function Step({
  index,
  title,
  state,
  detail,
  children,
}: {
  index: number
  title: string
  state: StepState
  detail: string
  children?: ReactNode
}) {
  const theme = useAppTheme()
  const color = state === 'done' ? theme.success : state === 'current' ? theme.brandText : theme.textMuted
  return (
    <View style={styles.step} accessible={!children} accessibilityLabel={`Bước ${index}, ${title}. ${detail}`}>
      <Ionicons
        name={state === 'done' ? 'checkmark-circle' : state === 'current' ? 'ellipse' : 'ellipse-outline'}
        size={22}
        color={color}
      />
      <View style={styles.copy}>
        <Text style={[styles.title, { color: state === 'todo' ? theme.textMuted : theme.text }]}>
          {index}. {title}
        </Text>
        <Text style={[styles.detail, { color: theme.textMuted }]}>{detail}</Text>
        {children ? <View style={styles.action}>{children}</View> : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  detail: { fontSize: 14, lineHeight: 20 },
  action: { marginTop: 8 },
})
