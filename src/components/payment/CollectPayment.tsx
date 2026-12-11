import { useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import type { CashView } from '@/components/payment/CashReceiptCapture'
import { PaymentQr } from '@/components/payment/PaymentQr'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, KeyValue, StatusText } from '@/components/ui'
import type { PaymentAttemptView, SignedFileUrl } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import { paymentErrorMessage, receiptStatusLabel } from '@/lib/payment/display'
import {
  canSubmitReceipt,
  currentReceipt,
  formatCountdown,
  isCheckoutUrl,
  secondsLeft,
  technicianReceiptStep,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Mã QR đang mở và phiếu thu tiền mặt của một khoản kỹ thuật viên thu tại công trình: 30% hợp đồng hoặc báo giá sửa chữa

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

export function QrBlock({
  attempt,
  checking,
  onCheck,
}: {
  attempt: PaymentAttemptView
  checking: boolean
  onCheck: () => void
}) {
  const theme = useAppTheme()
  const now = useNow(Boolean(attempt.expiresAt))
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
export function ReceiptPanel({
  view,
  amount,
  evidenceUrl,
  onCapture,
}: {
  view: CashView
  amount: number
  /** Link xem ảnh phiếu thu đã gửi, chỉ xin khi bấm xem */
  evidenceUrl: (receiptId: string) => Promise<SignedFileUrl>
  onCapture: () => void
}) {
  const theme = useAppTheme()
  const step = technicianReceiptStep(view)
  const receipt = currentReceipt(view)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function openEvidence(receiptId: string) {
    setError(null)
    setOpening(true)
    try {
      await Linking.openURL((await evidenceUrl(receiptId)).url)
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
          Khách trả tiền mặt {formatMoney(amount)}. Nhận đủ tiền, ghi phiếu thu giấy rồi chụp gửi kinh doanh.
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { fontSize: 15, lineHeight: 22 },
  center: { textAlign: 'center' },
  stack: { gap: 10 },
  facts: { gap: 4 },
  row: { flexDirection: 'row', gap: 8 },
})
