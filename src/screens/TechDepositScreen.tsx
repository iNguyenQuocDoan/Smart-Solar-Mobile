import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CashReceiptCapture } from '@/components/payment/CashReceiptCapture'
import { QrBlock, ReceiptPanel } from '@/components/payment/CollectPayment'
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
import { useTechnicalReview } from '@/hooks/contracts'
import { keys, useTechJob } from '@/hooks/queries'
import {
  techJobKeys,
  useCancelInstallment,
  useInstallmentPayment,
  useStartInstallment,
  useSubmitCashReceipt,
  useTechQuotations,
} from '@/hooks/techJob'
import { techInstallmentService } from '@/lib/api/services'
import type { InstallmentPaymentView } from '@/lib/api/types'
import { reviewCleared, reviewStepText } from '@/lib/contract/review'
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
  canCancelInstallment,
  canSubmitReceipt,
  cashReceiptUnderReview,
  DEPOSIT_SEQUENCE,
  isVerifiedInstallmentPaid,
  receiptHistory,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Bước 4 tại công trình: thu khoản 30% của hợp đồng 30/70, sau khi quản lý duyệt kỹ thuật hợp đồng. Hiện mã QR PayOS cho khách quét, hoặc ghi
// khách trả tiền mặt rồi chụp phiếu thu gửi kinh doanh xác nhận. "Đã nhận" chỉ hiện khi backend báo PAID. Như
// InstallmentPaymentBlock.tsx, TechnicianCashReceiptPanel.tsx của web (trang hợp đồng của kỹ thuật viên)

export function TechDepositScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const accepted = (quotes.data ?? []).find((q) => q.status === 'ACCEPTED' && q.contractId) ?? null
  const contractId = accepted?.contractId ?? null
  const deposit = useInstallmentPayment(contractId, DEPOSIT_SEQUENCE, { poll: true })
  const review = useTechnicalReview(contractId)
  // Chưa đọc được tình trạng duyệt thì không mở thu tiền; backend cũng chặn
  const cleared = reviewCleared(review.data?.review)
  const start = useStartInstallment()
  const cancel = useCancelInstallment()
  const submitReceipt = useSubmitCashReceipt()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [capturing, setCapturing] = useState(false)
  const view = deposit.data
  const busy = start.isPending || cancel.isPending
  const loading = job.isPending || quotes.isPending || (Boolean(contractId) && deposit.isPending)
  const loadError = job.error ?? quotes.error ?? (contractId ? deposit.error : null)

  // Lần hỏi lại thấy backend đã ghi PAID (PayOS xác minh, kinh doanh xác nhận phiếu thu): báo một lần, tải lại báo giá và việc
  const lastState = useRef<string | null>(null)
  const paymentState = view?.paymentState ?? null
  useEffect(() => {
    const before = lastState.current
    lastState.current = paymentState
    if (paymentState !== 'PAID' || before === 'PAID' || before === null) return
    void client.invalidateQueries({ queryKey: techJobKeys.allQuotations })
    void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
    Alert.alert('Đã nhận khoản 30%', 'Bước tiếp theo: khách ký trong app của khách, hoặc ký bản in rồi bạn chụp.', [
      { text: 'Để sau', style: 'cancel' },
      {
        text: 'Mở phần ký hợp đồng',
        onPress: () => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } }),
      },
    ])
  }, [paymentState, client, appointmentId, router])

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) {
      void deposit.refetch()
      void review.refetch()
    }
  }

  async function open(method: 'ONLINE' | 'CASH') {
    if (!contractId || busy) return
    setError(null)
    setNotice(null)
    try {
      await start.mutateAsync({ contractId, sequence: DEPOSIT_SEQUENCE, method })
      if (method === 'CASH') setNotice('Đã ghi khách trả tiền mặt. Nhận đủ tiền rồi chụp phiếu thu gửi kinh doanh.')
    } catch (e) {
      setError(paymentErrorMessage(e))
    }
  }

  function askCash(v: InstallmentPaymentView) {
    Alert.alert(
      'Khách trả tiền mặt?',
      `${installmentName(v)} ${formatMoney(v.amount)}. Chọn tiền mặt chưa phải đã trả: bạn nhận tiền, chụp phiếu thu gửi kinh doanh; kinh doanh xác nhận thì khoản này mới được ghi đã trả.`,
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
      await cancel.mutateAsync({ contractId, sequence: DEPOSIT_SEQUENCE })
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
        <PageHeader title="Thu 30%" description={job.data?.property.name} />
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
                Tổng hợp đồng {formatMoney(view.contractTotal)}, trả 30% bây giờ, 70% sau khi khách nghiệm thu.
              </Text>
            ) : null}
            {allocation ? <Text style={[styles.meta, { color: theme.textMuted }]}>{allocation}</Text> : null}
          </View>

          {notice ? <Note tone="success">{notice}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}

          {isVerifiedInstallmentPaid(view) ? (
            <Callout tone="success" title={`Đã nhận ${formatMoney(view.amount)}`}>
              <Text style={[styles.body, { color: theme.textMuted }]}>
                {paidText(view)} Bước tiếp theo: khách ký trong app của khách, hoặc ký bản in rồi bạn chụp từng trang.
              </Text>
              <Button
                label="Mở phần ký hợp đồng"
                icon="document-text-outline"
                onPress={() => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } })}
              />
            </Callout>
          ) : !cleared ? (
            <Callout tone="info" title="Chờ quản lý duyệt hợp đồng">
              <Text style={[styles.body, { color: theme.textMuted }]}>
                {review.data ? reviewStepText(review.data.review).detail : (review.error?.message ?? 'Đang tải…')}
              </Text>
              <Button
                label="Mở phần duyệt hợp đồng"
                icon="shield-checkmark-outline"
                variant="secondary"
                compact
                onPress={() => router.push({ pathname: '/tech/job/[id]/review', params: { id: appointmentId } })}
              />
            </Callout>
          ) : view.paymentState === 'AWAITING_PAYMENT' ? (
            <View style={styles.stack}>
              <Text style={[styles.body, { color: theme.text }]}>
                Khách đọc đủ điều khoản hợp đồng rồi trả 30% bằng mã QR hoặc tiền mặt. Có tiền được xác minh mới cho
                khách ký hợp đồng.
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
            <ReceiptPanel
              view={view}
              amount={view.amount}
              evidenceUrl={(receiptId) =>
                techInstallmentService.receiptEvidenceUrl(view.contractId, view.sequence, receiptId)
              }
              onCapture={() => setCapturing(true)}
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

          {capturing && canSubmitReceipt(view) ? (
            <CashReceiptCapture
              view={view}
              facts={[
                { label: 'Hợp đồng', value: view.contractNumber },
                { label: 'Khoản thu', value: installmentName(view) },
                { label: 'Số tiền đã thu', value: formatMoney(view.amount) },
              ]}
              submit={(body) =>
                submitReceipt.mutateAsync({ contractId: view.contractId, sequence: view.sequence, body })
              }
              reload={async () => (await deposit.refetch()).data}
              onClose={() => setCapturing(false)}
              onSent={(message) => {
                setCapturing(false)
                setNotice(message)
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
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
