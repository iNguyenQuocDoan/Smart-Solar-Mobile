import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { Button, Field, Panel, SectionTitle } from '@/components/ui'
import { useDecideAcceptance } from '@/hooks/queries'
import { ApiError } from '@/lib/api/errors'
import type { CustomerProject } from '@/lib/api/types'
import {
  CONTRACT_MISMATCH_TEXT,
  acceptanceBody,
  acceptanceErrorText,
  acceptanceNeedsReload,
  equipmentMismatch,
  REWORK_REASON_MAX,
  reworkReasonError,
} from '@/lib/customerAcceptance'
import { useAppTheme } from '@/theme/theme'

// Khách nghiệm thu công trình kỹ thuật viên đã báo hoàn thành: một nút chính "Nghiệm thu", hoặc "Yêu cầu sửa lại" kèm việc cần sửa.
// Kết quả là bản backend trả về; lỗi do dữ liệu cũ thì tải lại công trình

export function CustomerAcceptance({ project, reload }: { project: CustomerProject; reload: () => void }) {
  const theme = useAppTheme()
  const decide = useDecideAcceptance(project.projectId)
  const [rework, setRework] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = decide.isPending

  function send(decision: 'ACCEPT' | 'REQUEST_REWORK') {
    if (busy) return
    setError(null)
    decide.mutate(acceptanceBody(decision, reason, project.revision), {
      onError: (e) => {
        const code = e instanceof ApiError ? e.code : null
        if (acceptanceNeedsReload(code)) reload()
        if (e instanceof ApiError && e.fieldErrors?.reason) setReasonError('Ghi rõ chỗ cần sửa, tối đa 2000 ký tự.')
        setError(acceptanceErrorText(code) ?? (e instanceof Error ? e.message : 'Vui lòng thử lại.'))
      },
    })
  }

  function askAccept() {
    Alert.alert(
      'Nghiệm thu công trình?',
      'Bạn xác nhận công trình đã lắp đặt đúng và nhận bàn giao. Bảo hành thiết bị bắt đầu tính từ lúc này; sau đó bạn thanh toán khoản 70%.',
      [
        { text: 'Xem lại', style: 'cancel' },
        { text: 'Nghiệm thu', onPress: () => send('ACCEPT') },
      ],
    )
  }

  function sendRework() {
    const problem = reworkReasonError(reason)
    setReasonError(problem)
    if (!problem) send('REQUEST_REWORK')
  }

  return (
    <Panel>
      <SectionTitle>Nghiệm thu</SectionTitle>
      <Text style={[styles.body, { color: theme.text }]}>
        Kỹ thuật viên đã báo lắp xong. Kiểm tra công trình, ảnh thi công và thiết bị rồi nghiệm thu.
      </Text>
      {equipmentMismatch(project) ? (
        <Text style={[styles.body, { color: theme.warning }]}>{CONTRACT_MISMATCH_TEXT}</Text>
      ) : null}
      {rework ? (
        <View style={styles.stack}>
          <Field
            label="Chỗ cần sửa"
            value={reason}
            onChangeText={(value) => {
              setReason(value)
              setReasonError(null)
              setError(null)
            }}
            multiline
            maxLength={REWORK_REASON_MAX}
            editable={!busy}
            placeholder="Ví dụ: tấm pin dãy 2 lệch, chưa đi ống luồn dây ở tường"
            error={reasonError ?? undefined}
          />
          {error ? <Note tone="danger">{error}</Note> : null}
          <View style={styles.actions}>
            <Button
              label="Thôi"
              variant="secondary"
              compact
              disabled={busy}
              onPress={() => {
                setRework(false)
                setReasonError(null)
                setError(null)
              }}
            />
            <Button
              label="Gửi yêu cầu sửa"
              icon="send-outline"
              variant="danger"
              compact
              loading={busy}
              disabled={busy}
              onPress={sendRework}
            />
          </View>
        </View>
      ) : (
        <View style={styles.stack}>
          {error ? <Note tone="danger">{error}</Note> : null}
          <Button label="Nghiệm thu" icon="checkmark-done-outline" loading={busy} disabled={busy} onPress={askAccept} />
          <Button
            label="Yêu cầu sửa lại"
            icon="construct-outline"
            variant="secondary"
            disabled={busy}
            onPress={() => {
              setError(null)
              setRework(true)
            }}
          />
        </View>
      )}
    </Panel>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  body: { fontSize: 14, lineHeight: 20 },
})
