import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { FormField, Note, TextBox } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Callout } from '@/components/quotation/QuotationContent'
import { ScheduleFormSheet } from '@/components/schedule/ScheduleForm'
import {
  BackButton,
  Button,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { useTechJob } from '@/hooks/queries'
import { useCancelSchedule, useContract, useContractSchedules, useTechQuotations } from '@/hooks/techJob'
import type { InstallationScheduleView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import {
  cancellationText,
  cancelReasonError,
  canCancelSchedule,
  isSchedulableContract,
  liveSchedule,
  projectLocksSchedule,
  rescheduleReasonText,
  SCHEDULE_NOTE_MAX,
  scheduleErrorMessage,
  scheduleStatusMeta,
  scheduleWhen,
} from '@/lib/schedule/rules'
import { useAppTheme } from '@/theme/theme'

// Bước 6 tại công trình: hẹn ngày thi công đã thống nhất trực tiếp với khách, từ khi đã nhận khoản 30% (Business V4: sau khi hai bên
// đã ký). Hợp đồng cũ chưa ký xong bản giấy thì lịch chỉ là dự kiến; ký xong hệ thống tự xác nhận, lập dự án thi công và phân công. Như TechScheduleCard.tsx,
// TechContractSchedulePanel.tsx của web

export function TechInstallScheduleScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const contractId = (quotes.data ?? []).find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const contract = useContract(contractId)
  const schedulable = isSchedulableContract(contract.data)
  const schedules = useContractSchedules(contractId, { enabled: schedulable })
  const [planning, setPlanning] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const c = contract.data
  const history = schedules.data ?? []
  const live = liveSchedule(history)
  const status = live ? scheduleStatusMeta(live.status) : null
  const locked = projectLocksSchedule(live?.projectStatus)
  const loading =
    job.isPending ||
    quotes.isPending ||
    (Boolean(contractId) && contract.isPending) ||
    (schedulable && schedules.isPending)
  const loadError =
    job.error ?? quotes.error ?? (contractId ? contract.error : null) ?? (schedulable ? schedules.error : null)
  const openContract = () => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } })

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) void contract.refetch()
    if (schedulable) void schedules.refetch()
  }

  return (
    <Screen refreshing={schedules.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.heading}>
        <PageHeader title="Lịch thi công" description={job.data?.property.name} />
        {c ? (
          <View style={styles.metaRow}>
            {status ? <StatusText tone={status.tone}>{status.label}</StatusText> : null}
            <Text style={[styles.code, { color: theme.textMuted }]}>Hợp đồng {c.contractNumber}</Text>
          </View>
        ) : null}
      </View>
      <QueryState loading={loading} error={loadError} onRetry={refresh} />
      {notice ? <Note tone="success">{notice}</Note> : null}

      {loading || loadError ? null : !contractId || !c ? (
        <StateView
          title="Chưa có hợp đồng 30/70"
          description="Ghi khách đồng ý báo giá và thu khoản 30% trước, rồi mới hẹn ngày thi công."
          action={
            <Button
              label="Mở báo giá"
              icon="calculator-outline"
              variant="secondary"
              compact
              onPress={() => router.push({ pathname: '/tech/job/[id]/quote', params: { id: appointmentId } })}
            />
          }
        />
      ) : !schedulable ? (
        <StateView
          title="Chưa hẹn được ngày"
          description={
            c.paymentPlan && !c.paymentPlan.depositPaid
              ? 'Hẹn ngày thi công được khi khoản 30% đã được xác minh.'
              : 'Hợp đồng chưa ở bước hẹn được ngày thi công. Kéo xuống để tải lại; vẫn vậy thì báo kinh doanh.'
          }
          action={
            c.paymentPlan && !c.paymentPlan.depositPaid ? (
              <Button
                label="Thu 30%"
                icon="cash-outline"
                variant="secondary"
                compact
                onPress={() => router.push({ pathname: '/tech/job/[id]/payment', params: { id: appointmentId } })}
              />
            ) : undefined
          }
        />
      ) : (
        <View style={styles.stack}>
          {live ? (
            <View style={styles.liveBlock}>
              <Text style={[styles.when, { color: theme.text }]}>{scheduleWhen(live)}</Text>
              <KeyValue label="Kỹ thuật viên" value={live.technicianName || '—'} />
              <KeyValue label="Ghi lúc" value={formatMoment(live.createdAt)} />
              <KeyValue label="Khách đồng ý" value={live.customerAgreementNote || '—'} />
              {live.changeReason ? <KeyValue label="Lý do đổi" value={live.changeReason} /> : null}
            </View>
          ) : (
            <Text style={[styles.body, { color: theme.textMuted }]}>
              Chưa hẹn ngày. Thống nhất ngày với khách rồi ghi lại ở đây.
            </Text>
          )}

          {live?.customerChangeRequestNote ? (
            <Callout tone="warning" title={`Khách xin đổi ngày lúc ${formatMoment(live.customerChangeRequestedAt)}`}>
              {live.customerChangeRequestNote}
            </Callout>
          ) : null}
          {live?.status === 'PLANNED' && live.awaitingContractSignature ? (
            <Callout tone="info" title="Lịch dự kiến, chờ ký xong hợp đồng">
              <Text style={[styles.body, { color: theme.textMuted }]}>
                Hợp đồng đủ chữ ký trong app, hoặc chốt đủ trang hợp đồng giấy, thì lịch được xác nhận tự động.
              </Text>
              <Button
                label="Mở phần ký hợp đồng"
                icon="document-text-outline"
                variant="secondary"
                compact
                onPress={openContract}
              />
            </Callout>
          ) : live?.status === 'PLANNED' ? (
            <Callout tone="info" title="Lịch dự kiến, hệ thống đang xác nhận">
              Hợp đồng đã sẵn sàng thi công; lịch được xác nhận trong ít phút. Kéo xuống để tải lại.
            </Callout>
          ) : live?.status === 'RESCHEDULE_REQUIRED' ? (
            <Callout tone="danger" title="Lịch không xác nhận được, cần hẹn lại">
              {rescheduleReasonText(live.rescheduleReasonCode)}
            </Callout>
          ) : live?.status === 'CONFIRMED' ? (
            <Callout
              tone="success"
              title={`Đã xác nhận${live.confirmedAt ? ` lúc ${formatMoment(live.confirmedAt)}` : ''}`}
            >
              <Text style={[styles.body, { color: theme.textMuted }]}>
                Dự án thi công đã được lập. Bắt đầu, ảnh, thiết bị và báo cáo hoàn thành làm ở mục Lắp đặt.
              </Text>
              {live.projectId ? (
                <Button
                  label="Mở công trình"
                  icon="construct-outline"
                  compact
                  onPress={() =>
                    router.push({ pathname: '/tech/installation/[id]', params: { id: live.projectId! } } as Href)
                  }
                />
              ) : null}
            </Callout>
          ) : null}

          {locked ? (
            <Note>Đã bắt đầu thi công nên không đổi lịch ở đây.</Note>
          ) : (
            <Button
              label={live ? 'Đổi ngày' : 'Hẹn ngày thi công'}
              icon="calendar-outline"
              variant={live ? 'secondary' : 'primary'}
              onPress={() => {
                setNotice(null)
                setPlanning(true)
              }}
            />
          )}
          {canCancelSchedule(live) ? (
            <Button
              label="Huỷ lịch"
              icon="close-circle-outline"
              variant="danger"
              compact
              onPress={() => {
                setNotice(null)
                setCancelling(true)
              }}
            />
          ) : null}

          {history.length > 1 || (history.length === 1 && !live) ? <History history={history} /> : null}
        </View>
      )}

      {planning && c ? (
        <ScheduleFormSheet
          contractId={c.contractId}
          contractNumber={c.contractNumber}
          live={live}
          onClose={() => setPlanning(false)}
          onSaved={(message) => {
            setPlanning(false)
            setNotice(message)
          }}
        />
      ) : null}
      {c && live ? (
        <CancelSheet
          visible={cancelling}
          contractId={c.contractId}
          schedule={live}
          onClose={() => setCancelling(false)}
          onDone={() => {
            setCancelling(false)
            setNotice('Đã huỷ lịch thi công. Gọi khách hẹn ngày mới rồi ghi lại.')
          }}
        />
      ) : null}
    </Screen>
  )
}

/** Huỷ lịch dự kiến / phải hẹn lại, lý do bắt buộc (khách nhận thông báo lịch bị huỷ) */
function CancelSheet({
  visible,
  contractId,
  schedule,
  onClose,
  onDone,
}: {
  visible: boolean
  contractId: string
  schedule: InstallationScheduleView
  onClose: () => void
  onDone: () => void
}) {
  const theme = useAppTheme()
  const cancel = useCancelSchedule()
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    const problem = cancelReasonError(reason)
    setReasonError(problem)
    if (problem) return
    try {
      await cancel.mutateAsync({ contractId, scheduleId: schedule.scheduleId, reason: reason.trim() })
      setReason('')
      onDone()
    } catch (e) {
      setError(scheduleErrorMessage(e))
    }
  }

  return (
    <BottomSheet
      visible={visible}
      title="Huỷ lịch thi công?"
      busy={cancel.isPending}
      onClose={onClose}
      footer={
        <>
          <Button label="Đóng" variant="secondary" disabled={cancel.isPending} onPress={onClose} />
          <View style={styles.fill}>
            <Button label="Huỷ lịch" variant="danger" loading={cancel.isPending} onPress={() => void submit()} />
          </View>
        </>
      }
    >
      <Text style={[styles.body, { color: theme.textMuted }]}>
        {scheduleWhen(schedule)}. Khách nhận thông báo lịch bị huỷ. Gọi khách hẹn ngày mới rồi ghi lại.
      </Text>
      <FormField label="Lý do huỷ" required error={reasonError ?? undefined}>
        <TextBox
          label="Lý do huỷ"
          multiline
          value={reason}
          maxLength={SCHEDULE_NOTE_MAX}
          editable={!cancel.isPending}
          invalid={Boolean(reasonError)}
          onChangeText={(text) => {
            setReason(text)
            setReasonError(null)
          }}
        />
      </FormField>
      {error ? <Note tone="danger">{error}</Note> : null}
    </BottomSheet>
  )
}

/** Lịch sử hẹn, mới nhất trước; lịch đã huỷ / đã thay vẫn giữ để biết vì sao đổi */
function History({ history }: { history: InstallationScheduleView[] }) {
  const theme = useAppTheme()
  return (
    <Panel>
      <SectionTitle>Lịch sử hẹn ({history.length})</SectionTitle>
      {history.map((s) => {
        const meta = scheduleStatusMeta(s.status)
        const cancelled = s.status === 'CANCELLED' ? cancellationText(s.cancellationReason) : null
        return (
          <View key={s.scheduleId} style={styles.historyRow}>
            <Text style={[styles.body, styles.strong, { color: theme.text }]}>{scheduleWhen(s)}</Text>
            <StatusText tone={meta.tone}>{meta.label}</StatusText>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {s.technicianName || 'Kỹ thuật viên'}, ghi lúc {formatMoment(s.createdAt)}
            </Text>
            {s.changeReason ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>Lý do đổi: {s.changeReason}</Text>
            ) : null}
            {s.status === 'RESCHEDULE_REQUIRED' ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {rescheduleReasonText(s.rescheduleReasonCode)}
              </Text>
            ) : null}
            {cancelled ? <Text style={[styles.meta, { color: theme.textMuted }]}>{cancelled}</Text> : null}
          </View>
        )
      })}
    </Panel>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  code: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  stack: { gap: 12 },
  liveBlock: { gap: 6 },
  when: { fontSize: 18, lineHeight: 25, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  historyRow: { gap: 2, paddingVertical: 6 },
})
