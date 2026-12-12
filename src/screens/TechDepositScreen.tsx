import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CashConfirmSheet } from '@/components/payment/CashConfirmSheet'
import { CashPanel, QrBlock } from '@/components/payment/CollectPayment'
import { Callout } from '@/components/quotation/QuotationContent'
import {
  BackButton,
  Button,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { keys, useTechJob } from '@/hooks/queries'
import {
  techJobKeys,
  useCancelInstallment,
  useConfirmInstallmentCash,
  useContract,
  useInstallmentPayment,
  useStartInstallment,
  useTechQuotations,
} from '@/hooks/techJob'
import { techInstallmentService } from '@/lib/api/services'
import type { ContractView, InstallmentPaymentView } from '@/lib/api/types'
import { planStage } from '@/lib/contract/plan'
import { formatMoment, formatMoney } from '@/lib/format'
import {
  allocationText,
  attemptMethodLabel,
  attemptStatusLabel,
  installmentName,
  installmentStateMeta,
  paidText,
  paymentErrorMessage,
  receiptStatusLabel,
} from '@/lib/payment/display'
import {
  BALANCE_SEQUENCE,
  canCancelInstallment,
  canConfirmCash,
  cashReceiptUnderReview,
  DEPOSIT_SEQUENCE,
  isVerifiedInstallmentPaid,
  legacyOpenReceipt,
  receiptHistory,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Thu khoản 30% (sau khi khách và Smart Solar đã ký, Business V4) hoặc khoản 70% (sau khi khách nghiệm thu) của hợp đồng 30/70. Hiện mã QR
// PayOS cho khách quét, hoặc ghi khách trả tiền mặt rồi kỹ thuật viên xác nhận đã nhận tiền bằng một lệnh. Thu được hay chưa theo đúng
// `paymentState` backend trả (không suy từ trạng thái ký); "Đã nhận" chỉ hiện khi backend báo PAID. Hợp đồng cũ đặt cọc trước
// (AWAITING_SIGNATURE) backend vẫn mở khoản 30% trước khi ký. `seq=2` mở khoản 70%

export function TechDepositScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const { id, seq } = useLocalSearchParams<{ id: string; seq?: string }>()
  const appointmentId = id ?? ''
  const sequence = seq === String(BALANCE_SEQUENCE) ? BALANCE_SEQUENCE : DEPOSIT_SEQUENCE
  const job = useTechJob(appointmentId)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const accepted = (quotes.data ?? []).find((q) => q.status === 'ACCEPTED' && q.contractId) ?? null
  const contractId = accepted?.contractId ?? null
  const deposit = useInstallmentPayment(contractId, sequence, { poll: true })
  const contract = useContract(contractId)
  const start = useStartInstallment()
  const cancel = useCancelInstallment()
  const confirmCash = useConfirmInstallmentCash()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const view = deposit.data
  const title = sequence === BALANCE_SEQUENCE ? 'Thu 70%' : 'Thu 30%'
  const busy = start.isPending || cancel.isPending
  const loading = job.isPending || quotes.isPending || (Boolean(contractId) && deposit.isPending)
  const loadError = job.error ?? quotes.error ?? (contractId ? deposit.error : null)

  // Lần hỏi lại thấy backend đã ghi PAID (PayOS xác minh, kỹ thuật viên xác nhận tiền mặt): báo một lần, tải lại hợp đồng, báo giá và việc
  const lastState = useRef<string | null>(null)
  const paymentState = view?.paymentState ?? null
  const legacyPaper = contract.data?.status === 'AWAITING_SIGNATURE'
  useEffect(() => {
    const before = lastState.current
    lastState.current = paymentState
    if (paymentState !== 'PAID' || before === 'PAID' || before === null) return
    void client.invalidateQueries({ queryKey: techJobKeys.allQuotations })
    void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
    if (contractId) void client.invalidateQueries({ queryKey: techJobKeys.contract(contractId) })
    if (sequence === BALANCE_SEQUENCE) {
      Alert.alert('Đã nhận khoản 70%', 'Hợp đồng đã trả đủ.')
      return
    }
    const next = legacyPaper
      ? { text: 'Mở phần ký hợp đồng', pathname: '/tech/job/[id]/contract' as const }
      : { text: 'Hẹn ngày thi công', pathname: '/tech/job/[id]/schedule' as const }
    Alert.alert(
      'Đã nhận khoản 30%',
      legacyPaper
        ? 'Bước tiếp theo: khách ký bản in rồi bạn chụp từng trang.'
        : 'Bước tiếp theo: hẹn ngày thi công với khách.',
      [
        { text: 'Để sau', style: 'cancel' },
        { text: next.text, onPress: () => router.push({ pathname: next.pathname, params: { id: appointmentId } }) },
      ],
    )
  }, [paymentState, client, appointmentId, router, contractId, sequence, legacyPaper])

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) {
      void deposit.refetch()
      void contract.refetch()
    }
  }

  async function open(method: 'ONLINE' | 'CASH') {
    if (!contractId || busy) return
    setError(null)
    setNotice(null)
    try {
      await start.mutateAsync({ contractId, sequence, method })
      if (method === 'CASH') setNotice('Đã ghi khách trả tiền mặt. Nhận đủ tiền rồi bấm xác nhận đã nhận tiền mặt.')
    } catch (e) {
      setError(paymentErrorMessage(e))
    }
  }

  function askCash(v: InstallmentPaymentView) {
    Alert.alert(
      'Khách trả tiền mặt?',
      `${installmentName(v)} ${formatMoney(v.amount)}. Chọn tiền mặt chưa phải đã trả: nhận đủ tiền rồi bạn bấm xác nhận đã nhận tiền mặt, khoản này mới được ghi đã trả.`,
      [
        { text: 'Đóng', style: 'cancel' },
        { text: 'Ghi trả tiền mặt', onPress: () => void open('CASH') },
      ],
    )
  }

  async function stop(v: InstallmentPaymentView) {
    if (!contractId || busy) return
    setError(null)
    setNotice(null)
    try {
      await cancel.mutateAsync({ contractId, sequence })
      setNotice(
        v.paymentState === 'AWAITING_CASH_CONFIRMATION' ? 'Đã bỏ chọn tiền mặt.' : 'Đã huỷ mã QR. Chọn lại cách trả.',
      )
    } catch (e) {
      setError(paymentErrorMessage(e))
    }
  }

  const state = view ? installmentStateMeta(view.paymentState) : null
  const allocation = view ? allocationText(view.allocation) : null

  return (
    <Screen refreshing={deposit.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.heading}>
        <PageHeader title={title} description={job.data?.property.name} />
        {view && state ? (
          <View style={styles.metaRow}>
            <StatusText tone={view.overdue ? 'danger' : state.tone}>
              {view.overdue ? 'Quá hạn' : state.label}
            </StatusText>
            <Text style={[styles.code, { color: theme.textMuted }]}>Hợp đồng {view.contractNumber}</Text>
          </View>
        ) : null}
      </View>
      <QueryState loading={loading} error={loadError} onRetry={refresh} />

      {loading || loadError ? null : !contractId ? (
        <StateView
          title="Chưa có hợp đồng 30/70"
          description="Ghi khách đồng ý báo giá trước. Hệ thống lập hợp đồng 30/70 ngay lúc đó, rồi mới thu khoản 30%."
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
      ) : view ? (
        <>
          <View style={styles.amountBlock}>
            <Text style={[styles.body, { color: theme.textMuted }]}>{installmentName(view)}</Text>
            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(view.amount)}</Text>
            {view.contractTotal ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                Tổng hợp đồng {formatMoney(view.contractTotal)}: 30% sau khi hai bên ký, 70% trong 72 giờ sau khi khách
                nghiệm thu.
              </Text>
            ) : null}
            {view.dueAt && !isVerifiedInstallmentPaid(view) ? (
              <Text style={[styles.meta, { color: view.overdue ? theme.danger : theme.textMuted }]}>
                Hạn trả {formatMoment(view.dueAt)}
              </Text>
            ) : null}
            {allocation ? <Text style={[styles.meta, { color: theme.textMuted }]}>{allocation}</Text> : null}
          </View>

          {notice ? <Note tone="success">{notice}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}

          {isVerifiedInstallmentPaid(view) ? (
            <PaidNext view={view} contract={contract.data ?? null} appointmentId={appointmentId} />
          ) : view.paymentState === 'NOT_PAYABLE' ? (
            <NotPayable view={view} contract={contract.data ?? null} appointmentId={appointmentId} />
          ) : view.paymentState === 'AWAITING_PAYMENT' ? (
            <View style={styles.stack}>
              <Text style={[styles.body, { color: theme.text }]}>
                Khách trả {formatMoney(view.amount)} bằng mã QR hoặc tiền mặt. Chỉ coi là đã nhận khi màn này báo đã
                nhận.
              </Text>
              <Button
                label="Hiện mã QR"
                icon="qr-code-outline"
                loading={start.isPending && start.variables?.method === 'ONLINE'}
                disabled={busy}
                onPress={() => void open('ONLINE')}
              />
              <Button
                label="Khách trả tiền mặt"
                icon="cash-outline"
                variant="secondary"
                loading={start.isPending && start.variables?.method === 'CASH'}
                disabled={busy}
                onPress={() => askCash(view)}
              />
            </View>
          ) : view.paymentState === 'ONLINE_IN_PROGRESS' ? (
            view.current ? (
              <QrBlock attempt={view.current} checking={deposit.isFetching} onCheck={() => void deposit.refetch()} />
            ) : null
          ) : view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? (
            <CashPanel
              amount={view.amount}
              legacyReceipt={legacyOpenReceipt(view)}
              evidenceUrl={(receiptId) =>
                techInstallmentService.receiptEvidenceUrl(view.contractId, view.sequence, receiptId)
              }
              canConfirm={canConfirmCash(view)}
              onConfirm={() => setConfirming(true)}
            />
          ) : (
            <Text style={[styles.body, { color: theme.textMuted }]}>Khoản này chưa trả được lúc này.</Text>
          )}

          {canCancelInstallment(view) && !cashReceiptUnderReview(view) ? (
            <View style={styles.stack}>
              <Button
                label={view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? 'Bỏ chọn tiền mặt' : 'Huỷ mã QR'}
                icon="close-circle-outline"
                variant="danger"
                loading={cancel.isPending}
                disabled={busy}
                onPress={() => void stop(view)}
              />
              <Note>Muốn đổi cách trả thì huỷ lần đang mở trước.</Note>
            </View>
          ) : null}

          {view.attempts.length > 0 ? <Attempts view={view} /> : null}
          {receiptHistory(view).length > 1 ? <ReceiptHistory view={view} /> : null}

          {confirming && canConfirmCash(view) && view.current ? (
            <CashConfirmSheet
              target={{
                paymentAttemptId: view.current.paymentAttemptId,
                amount: view.amount,
                legacyReceipt: legacyOpenReceipt(view),
              }}
              facts={[
                { label: 'Hợp đồng', value: view.contractNumber },
                { label: 'Khoản thu', value: installmentName(view) },
              ]}
              confirm={(body) =>
                confirmCash.mutateAsync({ contractId: view.contractId, sequence: view.sequence, body })
              }
              reload={async () => (await deposit.refetch()).data?.paymentState === 'PAID'}
              onClose={() => setConfirming(false)}
              onConfirmed={(message) => {
                setConfirming(false)
                setNotice(message)
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  )
}

/** Đã nhận: bước tiếp theo theo hợp đồng (hẹn thi công; hợp đồng cũ đặt cọc trước thì ký bản giấy) */
function PaidNext({
  view,
  contract: c,
  appointmentId,
}: {
  view: InstallmentPaymentView
  contract: ContractView | null
  appointmentId: string
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const legacyPaper = c?.status === 'AWAITING_SIGNATURE'
  const next =
    view.sequence === BALANCE_SEQUENCE
      ? null
      : legacyPaper
        ? {
            label: 'Mở phần ký hợp đồng',
            icon: 'document-text-outline' as const,
            pathname: '/tech/job/[id]/contract' as const,
          }
        : {
            label: 'Hẹn ngày thi công',
            icon: 'calendar-outline' as const,
            pathname: '/tech/job/[id]/schedule' as const,
          }
  return (
    <Callout tone="success" title={`Đã nhận ${formatMoney(view.amount)}`}>
      <Text style={[styles.body, { color: theme.textMuted }]}>
        {paidText(view)}
        {view.sequence === BALANCE_SEQUENCE
          ? ' Hợp đồng đã trả đủ.'
          : legacyPaper
            ? ' Bước tiếp theo: khách ký bản in rồi bạn chụp từng trang.'
            : ' Bước tiếp theo: hẹn ngày thi công với khách.'}
      </Text>
      {next ? (
        <Button
          label={next.label}
          icon={next.icon}
          onPress={() => router.push({ pathname: next.pathname, params: { id: appointmentId } })}
        />
      ) : null}
    </Callout>
  )
}

/** Chưa thu được: khoản 30% chờ hai bên ký, khoản 70% chờ khách nghiệm thu. Theo đúng tình trạng backend trả */
function NotPayable({
  view,
  contract: c,
  appointmentId,
}: {
  view: InstallmentPaymentView
  contract: ContractView | null
  appointmentId: string
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const stage = c?.paymentPlan?.stage ?? null
  if (view.sequence === BALANCE_SEQUENCE)
    return (
      <Callout tone="info" title="Chưa thu khoản 70%">
        <Text style={[styles.body, { color: theme.textMuted }]}>
          Khoản 70% mở khi khách nghiệm thu công trình, khách trả trong 72 giờ.
          {stage ? ` Hợp đồng: ${planStage(stage).label.toLowerCase()}.` : ''}
        </Text>
      </Callout>
    )
  return (
    <Callout tone="info" title="Chưa thu khoản 30%">
      <Text style={[styles.body, { color: theme.textMuted }]}>
        Khoản 30% thu được khi khách đã ký trong app và quản lý Smart Solar đã ký xác nhận.
        {stage ? ` Hợp đồng: ${planStage(stage).label.toLowerCase()}.` : ''}
      </Text>
      <Button
        label="Xem tiến độ ký"
        icon="create-outline"
        variant="secondary"
        compact
        onPress={() => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } })}
      />
    </Callout>
  )
}

function Attempts({ view }: { view: InstallmentPaymentView }) {
  const theme = useAppTheme()
  return (
    <Panel>
      <SectionTitle>Các lần thanh toán ({view.attempts.length})</SectionTitle>
      {view.attempts.map((a) => (
        <View key={a.paymentAttemptId} style={styles.attempt}>
          <View style={styles.attemptTop}>
            <Text style={[styles.body, styles.strong, { color: theme.text }]}>
              {attemptMethodLabel(a.method)}, mã {a.orderCode}
            </Text>
            <Text style={[styles.body, styles.tabular, { color: theme.text }]}>{formatMoney(a.amount)}</Text>
          </View>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            {attemptStatusLabel(a.status)}, tạo lúc {formatMoment(a.createdAt)}
            {a.paidAt ? `, trả lúc ${formatMoment(a.paidAt)}` : ''}
          </Text>
        </View>
      ))}
    </Panel>
  )
}

function ReceiptHistory({ view }: { view: InstallmentPaymentView }) {
  const theme = useAppTheme()
  const history = receiptHistory(view)
  return (
    <Panel>
      <SectionTitle>Các lần gửi phiếu thu ({history.length})</SectionTitle>
      {history.map((r) => (
        <View key={r.cashReceiptId} style={styles.attempt}>
          <Text style={[styles.body, styles.strong, { color: theme.text }]}>Phiếu {r.receiptNumber}</Text>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            {receiptStatusLabel(r.status)}, gửi lúc {formatMoment(r.submittedAt)}
          </Text>
          {r.status === 'REJECTED' && r.reviewReason ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Lý do: {r.reviewReason}</Text>
          ) : null}
        </View>
      ))}
    </Panel>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  code: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  amountBlock: { gap: 2 },
  amount: { fontSize: 30, lineHeight: 38, fontWeight: '700', fontVariant: ['tabular-nums'] },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  tabular: { fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
  stack: { gap: 10 },
  facts: { gap: 4 },
  row: { flexDirection: 'row', gap: 8 },
  attempt: { gap: 2, paddingVertical: 4 },
  attemptTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
})
