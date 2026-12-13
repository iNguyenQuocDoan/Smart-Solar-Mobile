import { useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { PaymentQr } from '@/components/payment/PaymentQr'
import { Button, KeyValue } from '@/components/ui'
import type { PaymentAttemptView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import { formatCountdown, isCheckoutUrl, secondsLeft } from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Mã QR đang mở và tiền mặt chờ xác nhận của một khoản kỹ thuật viên thu tại công trình: 30% / 70% hợp đồng, báo giá sửa chữa, đơn gói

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

/** Tiền mặt đang chờ: kỹ thuật viên nhận đủ tiền rồi bấm xác nhận, khoản thành đã trả ngay (không phiếu thu, không chờ duyệt) */
export function CashPanel({
  amount,
  canConfirm,
  onConfirm,
}: {
  amount: number
  canConfirm: boolean
  onConfirm: () => void
}) {
  const theme = useAppTheme()
  return (
    <View style={styles.stack}>
      <Text style={[styles.body, { color: theme.text }]}>
        Khách trả tiền mặt {formatMoney(amount)}. Nhận đủ tiền rồi bấm xác nhận; khoản được ghi đã trả ngay.
      </Text>
      {canConfirm ? <Button label="Xác nhận đã nhận tiền mặt" icon="cash-outline" onPress={onConfirm} /> : null}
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
