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
import { reviewCleared, reviewStepText } from '@/lib/contract/review'
import { techSignStepText, usesPaperFlow } from '@/lib/contract/signing'
import { formatMoment } from '@/lib/format'
import { depositStepText } from '@/lib/payment/display'
import { DEPOSIT_SEQUENCE, isVerifiedInstallmentPaid } from '@/lib/payment/rules'
import { signatureStepText } from '@/lib/payment/signature'
import { quotationStepText } from '@/lib/quotation/display'
import { quotationStage } from '@/lib/quotation/rules'
import { liveSchedule, scheduleStepText } from '@/lib/schedule/rules'
import { installationStepText } from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Tiến độ làm việc tại công trình: Khảo sát → Báo giá → Duyệt hợp đồng → Thu 30% → Ký hợp đồng (khách ký tại chỗ trên máy kỹ thuật
// viên hoặc trong app của khách; bản giấy chỉ cho hợp đồng cũ) → Hẹn ngày thi công → Lắp đặt. Mỗi bước nói việc tiếp theo và mở màn
// của bước đó. Hẹn ngày làm được ngay khi đã nhận 30%, song song với ký hợp đồng; lịch được xác nhận thì
// backend lập dự án thi công, bắt đầu / ảnh / thiết bị / báo cáo làm ở màn công trình (cùng màn của mục Lắp đặt)

const WORKING_STATUSES = new Set(['ACCEPTED', 'ASSIGNED', 'COMPLETED'])

type StepState = 'done' | 'current' | 'todo'

export function JobSteps({ job }: { job: TechnicianJob }) {
  const router = useRouter()
  const working = WORKING_STATUSES.has(job.status)
  const survey = useOnsiteSurvey(job.appointmentId, { enabled: working })
  const view = survey.data ?? null
  const completed = job.status === 'COMPLETED' || view?.status === 'COMPLETED'
  const quotes = useTechQuotations(job.surveyRequestId, { enabled: working && completed })
  const contractId = quotes.data?.find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const deposit = useInstallmentPayment(contractId, DEPOSIT_SEQUENCE, { enabled: working })
  const depositPaid = isVerifiedInstallmentPaid(deposit.data)
  const review = useTechnicalReview(contractId, { enabled: working })
  const reviewStep = review.data ? reviewStepText(review.data.review) : null
  // Hợp đồng chỉ cần đọc khi đã nhận 30% (lúc đó mới ký)
  const contract = useContract(contractId, { enabled: working && depositPaid })
  const signing = useTechSigning(contractId, { enabled: working && depositPaid })
  const schedules = useContractSchedules(contractId, { enabled: working && depositPaid })
  const live = liveSchedule(schedules.data)
  // Lịch được xác nhận thì backend lập dự án thi công và giao cho mình; chỉ đọc khi đã có dự án
  const projectId = working && depositPaid ? (live?.projectId ?? '') : ''
  const project = useTechInstallation(projectId)
  if (!working) return null

  const started = completed || view?.status === 'IN_PROGRESS'
  const openSurvey = () => router.push({ pathname: '/tech/job/[id]/survey', params: { id: job.appointmentId } })
  const openQuote = () => router.push({ pathname: '/tech/job/[id]/quote', params: { id: job.appointmentId } })
  const openReview = () => router.push({ pathname: '/tech/job/[id]/review', params: { id: job.appointmentId } })
  const openPayment = () => router.push({ pathname: '/tech/job/[id]/payment', params: { id: job.appointmentId } })
  const openContract = () => router.push({ pathname: '/tech/job/[id]/contract', params: { id: job.appointmentId } })
  const openSchedule = () => router.push({ pathname: '/tech/job/[id]/schedule', params: { id: job.appointmentId } })
  const stage = quotes.data ? quotationStage(quotes.data, view?.data.installationFeasibility) : null
  const quote = stage ? quotationStepText(stage) : null
  const agreed = stage?.kind === 'accepted'
  const depositStep = deposit.data ? depositStepText(deposit.data) : null
  const cleared = depositPaid || reviewCleared(review.data?.review)
  const paperSet = contract.data?.paymentPlan?.signature ?? null
  // Hợp đồng mới ký trong app; bản giấy (chụp từng trang) chỉ cho hợp đồng cũ hoặc bản giấy đã làm
  const paper = usesPaperFlow(signing.data, paperSet !== null && paperSet.status !== 'SUPERSEDED')
  const signed =
    signing.data && !paper
      ? techSignStepText(signing.data)
      : contract.data
        ? signatureStepText(contract.data, paperSet)
        : null
  const awaitingCustomer = !paper && signing.data?.state === 'AWAITING_CUSTOMER_SIGNATURE'
  const openProject = () => router.push({ pathname: '/tech/installation/[id]', params: { id: projectId } } as Href)
  const plan = schedules.data ? scheduleStepText(live) : null
  const install = project.data ? installationStepText(project.data) : null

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
            onPress={openQuote}
          />
        ) : completed && quotes.error ? (
          <Button label="Thử lại" variant="secondary" compact onPress={() => void quotes.refetch()} />
        ) : null}
      </Step>
      <Step
        index={3}
        title="Duyệt hợp đồng"
        state={!agreed || !contractId ? 'todo' : cleared ? 'done' : 'current'}
        detail={
          !agreed || !contractId
            ? 'Khách đồng ý báo giá thì hợp đồng được lập. Kiểm tra rồi gửi quản lý duyệt.'
            : review.isPending
              ? 'Đang tải hợp đồng…'
              : review.error
                ? review.error.message
                : (reviewStep?.detail ?? '')
        }
      >
        {agreed && contractId && review.data ? (
          <Button
            label={
              review.data.allowedActions.canSubmit && !cleared
                ? 'Kiểm tra và gửi duyệt'
                : 'Xem hợp đồng và kết quả duyệt'
            }
            icon="shield-checkmark-outline"
            variant={review.data.allowedActions.canSubmit && !cleared ? 'primary' : 'secondary'}
            onPress={openReview}
          />
        ) : review.error ? (
          <Button label="Thử lại" variant="secondary" compact onPress={() => void review.refetch()} />
        ) : null}
      </Step>
      <Step
        index={4}
        title="Thu 30%"
        state={!agreed || !cleared ? 'todo' : depositStep?.done ? 'done' : 'current'}
        detail={
          !agreed || (contractId && !cleared)
            ? 'Thu tại chỗ khi quản lý đã duyệt hợp đồng.'
            : !contractId
              ? 'Báo giá này chưa có hợp đồng 30/70. Xử lý trên web Smart Solar.'
              : deposit.isPending
                ? 'Đang tải khoản 30%…'
                : deposit.error
                  ? deposit.error.message
                  : (depositStep?.detail ?? 'Thu bằng mã QR hoặc tiền mặt.')
        }
      >
        {agreed && contractId && cleared ? (
          <Button
            label={depositStep?.done ? 'Xem khoản 30%' : 'Thu 30%'}
            icon={depositStep?.done ? 'checkmark-done-outline' : 'cash-outline'}
            variant={depositStep?.done ? 'secondary' : 'primary'}
            onPress={openPayment}
          />
        ) : null}
      </Step>
      <Step
        index={5}
        title="Ký hợp đồng"
        state={!depositPaid ? 'todo' : signed?.done ? 'done' : 'current'}
        detail={
          !depositPaid
            ? 'Sau khi khoản 30% được xác minh: khách ký tại chỗ trên máy bạn, hoặc ký trong app của khách.'
            : contract.isPending
              ? 'Đang tải hợp đồng…'
              : contract.error
                ? contract.error.message
                : (signed?.detail ?? 'Mở hợp đồng cho khách ký.')
        }
      >
        {depositPaid && contractId ? (
          <Button
            label={
              signed?.done
                ? 'Xem hợp đồng đã ký'
                : paper
                  ? 'Chụp hợp đồng giấy'
                  : awaitingCustomer
                    ? 'Mở hợp đồng cho khách ký'
                    : 'Xem tiến độ ký'
            }
            icon={
              paper && !signed?.done ? 'camera-outline' : awaitingCustomer ? 'create-outline' : 'document-text-outline'
            }
            variant={signed?.done || (!paper && !awaitingCustomer) ? 'secondary' : 'primary'}
            onPress={openContract}
          />
        ) : null}
      </Step>
      <Step
        index={6}
        title="Hẹn ngày thi công"
        state={!depositPaid ? 'todo' : plan?.done ? 'done' : 'current'}
        detail={
          !depositPaid
            ? 'Hẹn được khi khoản 30% đã được xác minh, làm song song với ký hợp đồng.'
            : schedules.isPending
              ? 'Đang tải lịch thi công…'
              : schedules.error
                ? schedules.error.message
                : (plan?.detail ?? 'Thống nhất ngày với khách rồi ghi lại.')
        }
      >
        {depositPaid && contractId ? (
          <Button
            label={plan?.done ? 'Xem lịch thi công' : 'Hẹn ngày thi công'}
            icon="calendar-outline"
            variant={plan?.done ? 'secondary' : 'primary'}
            onPress={openSchedule}
          />
        ) : null}
      </Step>
      <Step
        index={7}
        title="Lắp đặt"
        state={!projectId ? 'todo' : install?.done ? 'done' : 'current'}
        detail={
          !projectId
            ? 'Lịch thi công được xác nhận (sau khi ký hợp đồng) thì dự án thi công được lập. Bắt đầu lắp đặt từ đây.'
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
