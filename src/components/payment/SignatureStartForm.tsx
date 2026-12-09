import { useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { FormField, Note, NumberBox, TextBox } from '@/components/form'
import { Button } from '@/components/ui'
import { useStartSignature } from '@/hooks/techJob'
import type { SignatureSetView } from '@/lib/api/types'
import { todayVn } from '@/lib/format'
import {
  pageCountError,
  parseVnDate,
  SIGNATURE_NOTE_MAX,
  SIGNED_PAGES_MAX,
  signatureErrorMessage,
  signatureNoteError,
  signedOnError,
  vnDate,
} from '@/lib/payment/signature'

// Ghi số trang của hợp đồng giấy để bắt đầu chụp, hoặc đổi số trang khi đang chụp (các trang đã chụp chuyển vào lịch sử). Như
// StartForm trong SignatureSetPanel.tsx của web

export function SignatureStartForm({
  contractId,
  current,
  onDone,
  onCancel,
}: {
  contractId: string
  /** Lần đang chụp khi đổi số trang; null là bắt đầu */
  current: SignatureSetView | null
  onDone: () => void
  onCancel?: () => void
}) {
  const start = useStartSignature()
  const [count, setCount] = useState(current ? String(current.expectedPageCount) : '')
  const [signedOn, setSignedOn] = useState(() => vnDate(todayVn()))
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ count?: string; signedOn?: string; note?: string }>({})
  const [error, setError] = useState<string | null>(null)

  async function send() {
    try {
      await start.mutateAsync({
        contractId,
        body: {
          expectedPageCount: Number(count.trim()),
          signedOn: parseVnDate(signedOn),
          note: note.trim() || null,
        },
      })
      onDone()
    } catch (e) {
      setError(signatureErrorMessage(e))
    }
  }

  function submit() {
    setError(null)
    const next = {
      count: pageCountError(count) ?? undefined,
      signedOn: signedOnError(signedOn, todayVn()) ?? undefined,
      note: signatureNoteError(note) ?? undefined,
    }
    setErrors(next)
    if (next.count || next.signedOn || next.note) return
    const restarting = current !== null && current.uploadedPageCount > 0 && Number(count) !== current.expectedPageCount
    if (!restarting) return void send()
    Alert.alert(
      `Đổi số trang từ ${current.expectedPageCount} thành ${Number(count)}?`,
      `${current.uploadedPageCount} trang đã chụp sẽ chuyển vào lịch sử và không thuộc bộ trang mới. Bạn phải chụp lại đủ ${Number(count)} trang.`,
      [
        { text: 'Giữ số trang cũ', style: 'cancel' },
        { text: 'Đổi số trang', style: 'destructive', onPress: () => void send() },
      ],
    )
  }

  return (
    <View style={styles.stack}>
      <FormField
        label="Số trang của hợp đồng giấy"
        required
        error={errors.count}
        hint={`Từ 1 tới ${SIGNED_PAGES_MAX} trang.`}
      >
        <NumberBox
          label="Số trang của hợp đồng giấy"
          keyboardType="number-pad"
          unit="trang"
          value={count}
          editable={!start.isPending}
          invalid={Boolean(errors.count)}
          onChangeText={(text) => {
            setCount(text)
            setErrors((e) => ({ ...e, count: undefined }))
          }}
        />
      </FormField>
      <FormField label="Ngày ký trên giấy (không bắt buộc)" error={errors.signedOn} hint="Dạng ngày/tháng/năm.">
        <TextBox
          label="Ngày ký trên giấy"
          value={signedOn}
          placeholder="02/12/2026"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          editable={!start.isPending}
          invalid={Boolean(errors.signedOn)}
          onChangeText={(text) => {
            setSignedOn(text)
            setErrors((e) => ({ ...e, signedOn: undefined }))
          }}
        />
      </FormField>
      <FormField label="Ghi chú (không bắt buộc)" error={errors.note}>
        <TextBox
          label="Ghi chú"
          multiline
          value={note}
          maxLength={SIGNATURE_NOTE_MAX}
          placeholder="Ví dụ: Ký tại nhà khách, có mặt chủ nhà."
          editable={!start.isPending}
          onChangeText={setNote}
        />
      </FormField>
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={styles.row}>
        {onCancel ? <Button label="Huỷ" variant="secondary" disabled={start.isPending} onPress={onCancel} /> : null}
        <View style={styles.fill}>
          <Button
            label={current ? 'Đổi số trang' : 'Bắt đầu chụp các trang'}
            icon="camera-outline"
            loading={start.isPending}
            onPress={submit}
          />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  row: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
})
