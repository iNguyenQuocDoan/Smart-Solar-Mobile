import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Alert, Linking, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CashReceiptCapture } from '@/components/payment/CashReceiptCapture'
import { PaymentQr } from '@/components/payment/PaymentQr'
import { Callout } from '@/components/quotation/QuotationContent'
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
import { keys, useTechJob } from '@/hooks/queries'
import {
  techJobKeys,
  useCancelInstallment,
  useInstallmentPayment,
  useStartInstallment,
  useTechQuotations,
} from '@/hooks/techJob'
import { techInstallmentService } from '@/lib/api/services'
import type { InstallmentPaymentView } from '@/lib/api/types'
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
  currentReceipt,
  DEPOSIT_SEQUENCE,
  formatCountdown,
  isCheckoutUrl,
  isVerifiedInstallmentPaid,
  receiptHistory,
  secondsLeft,
  technicianReceiptStep,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Bước 3 tại công trình: thu khoản 30% của hợp đồng 30/70 lập lúc khách đồng ý báo giá. Hiện mã QR PayOS cho khách quét, hoặc ghi
// khách trả tiền mặt rồi chụp phiếu thu gửi kinh doanh xác nhận. "Đã nhận" chỉ hiện khi backend báo PAID. Như
// InstallmentPaymentBlock.tsx, TechnicianCashReceiptPanel.tsx của web (trang hợp đồng của kỹ thuật viên)

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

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
  const start = useStartInstallment()
  const cancel = useCancelInstallment()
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
    Alert.alert('Đã nhận khoản 30%', 'Bước tiếp theo: in hợp đồng cho khách ký, rồi chụp từng trang.', [
      { text: 'Để sau', style: 'cancel' },
      {
        text: 'Chụp hợp đồng giấy',
        onPress: () => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } }),
      },
    ])
  }, [paymentState, client, appointmentId, router])

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) void deposit.refetch()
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
                {paidText(view)} Bước tiếp theo: in hợp đồng cho khách ký, rồi chụp từng trang.
              </Text>
              <Button
                label="Chụp hợp đồng giấy"
                icon="camera-outline"
                onPress={() => router.push({ pathname: '/tech/job/[id]/contract', params: { id: appointmentId } })}
              />
            </Callout>
          ) : view.paymentState === 'AWAITING_PAYMENT' ? (
            <View style={styles.stack}>
              <Text style={[styles.body, { color: theme.text }]}>
                Khách đọc đủ điều khoản hợp đồng rồi trả 30% bằng mã QR hoặc tiền mặt. Có tiền được xác minh mới cho
                khách ký hợp đồng giấy.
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
            <QrBlock view={view} checking={deposit.isFetching} onCheck={() => void deposit.refetch()} />
          ) : view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? (
            <ReceiptPanel view={view} onCapture={() => setCapturing(true)} />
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

function QrBlock({
  view,
  checking,
  onCheck,
}: {
  view: InstallmentPaymentView
  checking: boolean
  onCheck: () => void
}) {
  const theme = useAppTheme()
  const attempt = view.current
  const now = useNow(Boolean(attempt?.expiresAt))
  if (!attempt) return null
  const left = secondsLeft(attempt.expiresAt, now)
  return (
    <View style={styles.stack}>
      {attempt.qrCode ? (
        <PaymentQr value={attempt.qrCode} label={`Mã QR thanh toán ${formatMoney(attempt.amount)}`} />
      ) : (
        <Text style={[styles.body, { color: theme.textMuted }]}>
          Chưa có mã QR. Mở trang thanh toán bằng nút bên dưới.
        </Text>
      )}
      <Text style={[styles.body, styles.center, { color: theme.text }]}>
        Khách quét mã bằng ứng dụng ngân hàng, không cần đăng nhập Smart Solar.
      </Text>
      <View style={styles.facts}>
        <KeyValue label="Số tiền" value={formatMoney(attempt.amount)} />
        <KeyValue label="Mã đơn" value={String(attempt.orderCode)} />
        <KeyValue
          label="Hết hạn"
          value={`${formatMoment(attempt.expiresAt)}${left !== null && left > 0 ? `, còn ${formatCountdown(left)}` : ''}`}
        />
      </View>
      {left === 0 ? <Note tone="warning">Mã QR đã hết hạn. Huỷ mã QR rồi tạo mã mới.</Note> : null}
      <View style={styles.row}>
        {isCheckoutUrl(attempt.checkoutUrl) ? (
          <View style={styles.fill}>
            <Button
              label="Mở trang thanh toán"
              icon="open-outline"
              variant="secondary"
              onPress={() => void Linking.openURL(attempt.checkoutUrl!)}
            />
          </View>
        ) : null}
        <View style={styles.fill}>
          <Button label="Kiểm tra lại" icon="refresh" variant="secondary" loading={checking} onPress={onCheck} />
        </View>
      </View>
      <Note>Trạng thái tự cập nhật vài giây một lần. Chỉ coi là đã nhận khi màn này báo đã nhận.</Note>
    </View>
  )
}

/** Tiền mặt đang chờ: chụp / gửi phiếu thu, xem phiếu đã gửi, lý do bị yêu cầu bổ sung */
function ReceiptPanel({ view, onCapture }: { view: InstallmentPaymentView; onCapture: () => void }) {
  const theme = useAppTheme()
  const step = technicianReceiptStep(view)
  const receipt = currentReceipt(view)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function openEvidence(receiptId: string) {
    setError(null)
    setOpening(true)
    try {
      const link = await techInstallmentService.receiptEvidenceUrl(view.contractId, view.sequence, receiptId)
      await Linking.openURL(link.url)
    } catch (e) {
      setError(paymentErrorMessage(e))
    } finally {
      setOpening(false)
    }
  }

  return (
    <View style={styles.stack}>
      {step === 'capture' ? (
        <Text style={[styles.body, { color: theme.text }]}>
          Khách trả tiền mặt {formatMoney(view.amount)}. Nhận đủ tiền, ghi phiếu thu giấy rồi chụp gửi kinh doanh.
        </Text>
      ) : null}
      {step === 'unsupported' ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>
          Chờ kinh doanh xác nhận đã thu (đúng số tiền, số phiếu thu, ảnh phiếu thu).
        </Text>
      ) : null}
      {step === 'submitted' && receipt ? (
        <View style={styles.stack}>
          <StatusText tone="info">{receiptStatusLabel(receipt.status)}</StatusText>
          <View style={styles.facts}>
            <KeyValue label="Số phiếu thu" value={receipt.receiptNumber} />
            <KeyValue label="Thu tiền lúc" value={formatMoment(receipt.collectedAt)} />
            <KeyValue label="Gửi lúc" value={formatMoment(receipt.submittedAt)} />
          </View>
          <Button
            label="Xem ảnh phiếu thu"
            icon="image-outline"
            variant="secondary"
            compact
            loading={opening}
            onPress={() => void openEvidence(receipt.cashReceiptId)}
          />
          <Note>Khoản này chưa được ghi đã trả. Trạng thái tự cập nhật khi kinh doanh xác nhận.</Note>
        </View>
      ) : null}
      {step === 'rejected' && receipt ? (
        <Callout tone="danger" title={`Kinh doanh yêu cầu bổ sung phiếu thu ${receipt.receiptNumber}`}>
          {`${receipt.reviewReason ?? 'Gửi lại phiếu thu.'}${receipt.reviewedAt ? `\nXét lúc ${formatMoment(receipt.reviewedAt)}.` : ''}`}
        </Callout>
      ) : null}
      {canSubmitReceipt(view) ? (
        <Button
          label={step === 'rejected' ? 'Gửi lại phiếu thu' : 'Chụp phiếu thu'}
          icon="camera-outline"
          onPress={onCapture}
        />
      ) : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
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
