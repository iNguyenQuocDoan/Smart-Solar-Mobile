import Ionicons from '@expo/vector-icons/Ionicons'
import { useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, KeyValue } from '@/components/ui'
import type { CashConfirmRequest, CashReceiptView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import { confirmErrorText } from '@/lib/payment/display'
import { cashConfirmBody, confirmFailure, type CashErrors } from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Business V4: kỹ thuật viên được giao xác nhận đã nhận đủ tiền mặt bằng một lệnh, khoản thành đã trả ngay. Số tiền là số phải thu
// backend trả, chỉ đọc; phải tích đã nhận đủ mới bấm được. Không gửi mã tham chiếu, ghi chú (backend tự ghi mã). Không chụp phiếu thu,
// không chờ kinh doanh. Dùng chung cho khoản
// 30% / 70% của hợp đồng, báo giá sửa chữa và đơn gói. Bấm hai lần chỉ gửi một lệnh; mất mạng giữa chừng thì đọc lại khoản trước khi
// cho bấm lại (gửi lại đúng lệnh đã thành công thì backend trả lại đúng khoản đã trả, không ghi hai lần)

export type CashTarget = {
  /** Lần trả tiền mặt đang mở */
  paymentAttemptId: string
  /** Số phải thu, gửi nguyên */
  amount: number
  /** Phiếu thu cũ (trước V4) còn mở: khách đã báo trả */
  legacyReceipt: CashReceiptView | null
}

export function CashConfirmSheet({
  target,
  facts,
  confirm,
  reload,
  onClose,
  onConfirmed,
}: {
  target: CashTarget
  /** Thu của ai, khoản nào */
  facts: { label: string; value: string }[]
  confirm: (body: CashConfirmRequest) => Promise<unknown>
  /** Đọc lại khoản; trả true khi khoản đã được ghi đã trả */
  reload: () => Promise<boolean>
  onClose: () => void
  onConfirmed: (message: string) => void
}) {
  const theme = useAppTheme()
  const [received, setReceived] = useState(false)
  const [errors, setErrors] = useState<CashErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [waitUntil, setWaitUntil] = useState(0)
  const inFlight = useRef(false)
  const legacy = target.legacyReceipt

  async function send() {
    if (inFlight.current || Date.now() < waitUntil || !received) return
    setErrors({})
    setError(null)
    inFlight.current = true
    setBusy(true)
    try {
      await confirm(cashConfirmBody(target.paymentAttemptId, target.amount, { reference: '', note: '' }))
      onConfirmed(`Đã xác nhận nhận ${formatMoney(target.amount)} tiền mặt. Khoản đã được ghi đã trả.`)
    } catch (e) {
      const failure = confirmFailure(e)
      const text = confirmErrorText(e, failure)
      if (failure.action === 'fields') {
        setErrors(failure.fields)
        setError(text)
      } else if (failure.action === 'rate-limited') {
        setWaitUntil(Date.now() + failure.seconds * 1000)
        setError(text)
      } else if (failure.action === 'reload' || failure.action === 'ambiguous') {
        // Lệnh trước có thể đã ghi (mất mạng lúc nhận trả lời) hoặc người khác đã xác nhận: thấy đã trả thì coi như xong
        const paid = await reload().catch(() => false)
        if (paid) onConfirmed('Khoản này đã được ghi đã trả.')
        else setError(text)
      } else setError(text)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      visible
      title="Xác nhận đã nhận tiền mặt"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button label="Đóng" variant="secondary" disabled={busy} onPress={onClose} />
          <View style={styles.fill}>
            <Button
              label="Xác nhận đã nhận tiền mặt"
              icon="checkmark-circle-outline"
              loading={busy}
              disabled={busy || !received}
              onPress={() => void send()}
            />
          </View>
        </>
      }
    >
      <View style={styles.facts}>
        {facts.map((f) => (
          <KeyValue key={f.label} label={f.label} value={f.value} />
        ))}
        <KeyValue label="Số tiền nhận" value={formatMoney(target.amount)} />
      </View>
      {legacy ? (
        <Callout tone="info" title="Khách đã báo trả tiền mặt">
          {`Phiếu thu ${legacy.receiptNumber}, ${formatMoney(legacy.amount)}, gửi lúc ${formatMoment(legacy.submittedAt)}. Xác nhận thì phiếu này được đóng.`}
        </Callout>
      ) : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: received, disabled: busy }}
        disabled={busy}
        onPress={() => setReceived(!received)}
        style={styles.consent}
      >
        <Ionicons
          name={received ? 'checkbox' : 'square-outline'}
          size={24}
          color={received ? theme.brandText : theme.textMuted}
        />
        <Text style={[styles.consentText, { color: theme.text }]}>
          Tôi đã nhận đủ {formatMoney(target.amount)} tiền mặt. Xác nhận xong không sửa được.
        </Text>
      </Pressable>
      {errors.amount ? <Note tone="danger">{errors.amount}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  facts: { gap: 4 },
  consent: { flexDirection: 'row', gap: 10, minHeight: 44, alignItems: 'flex-start' },
  consentText: { flex: 1, fontSize: 15, lineHeight: 22 },
})
