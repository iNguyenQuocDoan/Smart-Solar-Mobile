import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { FormField, Note, TextBox } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, KeyValue } from '@/components/ui'
import type { CashConfirmRequest, CashReceiptView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import { confirmErrorText } from '@/lib/payment/display'
import {
  CASH_NOTE_MAX,
  CASH_REFERENCE_MAX,
  cashConfirmBody,
  cashFormErrors,
  confirmFailure,
  type CashErrors,
} from '@/lib/payment/rules'

// Business V4: kỹ thuật viên được giao xác nhận đã nhận đủ tiền mặt bằng một lệnh, khoản thành đã trả ngay. Số tiền là số phải thu
// backend trả, chỉ đọc; mã tham chiếu và ghi chú không bắt buộc. Không chụp phiếu thu, không chờ kinh doanh. Dùng chung cho khoản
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
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<CashErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [waitUntil, setWaitUntil] = useState(0)
  const inFlight = useRef(false)
  const legacy = target.legacyReceipt

  async function send() {
    if (inFlight.current || Date.now() < waitUntil) return
    const form = { reference, note }
    const found = cashFormErrors(form)
    setErrors(found)
    setError(null)
    if (Object.keys(found).length > 0) return
    inFlight.current = true
    setBusy(true)
    try {
      await confirm(cashConfirmBody(target.paymentAttemptId, target.amount, form))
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
      <Note tone="warning">
        Chỉ bấm xác nhận khi đã nhận đủ {formatMoney(target.amount)}. Xác nhận xong không sửa được.
      </Note>
      {errors.amount ? <Note tone="danger">{errors.amount}</Note> : null}
      <FormField
        label="Mã tham chiếu (không bắt buộc)"
        hint="Số phiếu thu giấy nếu có. Bỏ trống thì hệ thống tự ghi mã."
        error={errors.paymentReference}
      >
        <TextBox
          label="Mã tham chiếu"
          value={reference}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={CASH_REFERENCE_MAX}
          editable={!busy}
          invalid={Boolean(errors.paymentReference)}
          onChangeText={(text) => {
            setReference(text)
            setErrors((e) => ({ ...e, paymentReference: undefined }))
          }}
        />
      </FormField>
      <FormField label="Ghi chú (không bắt buộc)" error={errors.note}>
        <TextBox
          label="Ghi chú"
          value={note}
          multiline
          maxLength={CASH_NOTE_MAX}
          editable={!busy}
          invalid={Boolean(errors.note)}
          onChangeText={(text) => {
            setNote(text)
            setErrors((e) => ({ ...e, note: undefined }))
          }}
        />
      </FormField>
      {error ? <Note tone="danger">{error}</Note> : null}
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  facts: { gap: 4 },
})
