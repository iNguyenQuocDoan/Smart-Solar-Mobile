import { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Button, ChoiceGroup, Field, Panel, SectionTitle } from '@/components/ui'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { useVisitWrite } from '@/hooks/queries'
import { NOTE_MAX, continueError, waitText } from '@/lib/afterSalesVisit'
import { visitService } from '@/lib/api/services'
import type { AfterSalesVisit } from '@/lib/api/types'
import { formatTime } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Đã gửi kết quả kiểm tra và ở lại công trình: được làm thì sửa luôn trong buổi, không thì kết thúc buổi để quản lý hẹn buổi sửa

export function OnSiteWait({ visit, requestStatus }: { visit: AfterSalesVisit; requestStatus: string | undefined }) {
  const theme = useAppTheme()
  const [minutes, setMinutes] = useState('')
  const [parts, setParts] = useState(false)
  const [ending, setEnding] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const proceed = useVisitWrite(visit.visitId, () =>
    visitService.continueRepair(visit.visitId, Number(minutes.trim()), parts),
  )
  const finish = useVisitWrite(visit.visitId, () => visitService.finishWaiting(visit.visitId, note.trim() || null))
  const busy = proceed.isPending || finish.isPending
  const ready = requestStatus === 'READY_FOR_WORK'

  function start() {
    const problem =
      continueError(minutes, visit, Date.now()) ?? (parts ? null : 'Xác nhận có đủ vật tư, hoặc kết thúc buổi.')
    if (problem) return setError(problem)
    setError('')
    proceed.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
  }

  function stop() {
    Alert.alert('Kết thúc buổi?', 'Quản lý sẽ hẹn một buổi sửa khác.', [
      { text: 'Xem lại', style: 'cancel' },
      {
        text: 'Kết thúc buổi',
        onPress: () => {
          setError('')
          finish.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
        },
      },
    ])
  }

  return (
    <Panel>
      <SectionTitle detail={`Buổi hẹn kết thúc lúc ${formatTime(visit.endsAt)}`}>Chờ tại công trình</SectionTitle>
      <Text style={[styles.body, { color: theme.text }]}>{waitText(requestStatus)}</Text>
      {ready ? (
        <>
          <Field
            label="Thời gian sửa dự kiến (phút)"
            value={minutes}
            onChangeText={(value) => {
              setMinutes(value)
              setError('')
            }}
            keyboardType="number-pad"
            maxLength={3}
            editable={!busy}
          />
          <ChoiceGroup
            label="Vật tư"
            value={parts ? 'yes' : null}
            options={[{ value: 'yes', label: 'Có đủ vật tư để làm ngay' }]}
            disabled={busy}
            onChange={() => {
              setParts((x) => !x)
              setError('')
            }}
          />
          <Button
            label="Sửa luôn"
            icon="construct-outline"
            loading={proceed.isPending}
            disabled={busy}
            onPress={start}
          />
        </>
      ) : null}
      {ending ? (
        <>
          <Field label="Ghi chú (không bắt buộc)" value={note} onChangeText={setNote} maxLength={NOTE_MAX} />
          <View style={styles.actions}>
            <Button label="Thôi" variant="secondary" compact disabled={busy} onPress={() => setEnding(false)} />
            <Button label="Kết thúc buổi" variant="danger" compact loading={finish.isPending} onPress={stop} />
          </View>
        </>
      ) : (
        <Button
          label="Không chờ nữa"
          icon="exit-outline"
          variant="secondary"
          compact
          disabled={busy}
          onPress={() => setEnding(true)}
        />
      )}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </Panel>
  )
}
