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

// Đã gửi kết quả kiểm tra và ở lại công trình: mọi hạng mục được phép làm thì "Bắt đầu làm" ngay trong buổi (không ghi thời gian dự
// kiến), không thì kết thúc buổi để Smart Solar hẹn buổi sửa

export function OnSiteWait({
  visit,
  requestStatus,
  purchases = 0,
}: {
  visit: AfterSalesVisit
  requestStatus: string | undefined
  /** Hạng mục thay có phí còn chờ khách quyết định mua */
  purchases?: number
}) {
  const theme = useAppTheme()
  const [parts, setParts] = useState(false)
  const [ending, setEnding] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const proceed = useVisitWrite(visit.visitId, () => visitService.continueRepair(visit.visitId, parts))
  const finish = useVisitWrite(visit.visitId, () => visitService.finishWaiting(visit.visitId, note.trim() || null))
  const busy = proceed.isPending || finish.isPending
  const ready = requestStatus === 'READY_FOR_WORK'

  function start() {
    const problem = continueError(parts, visit, Date.now())
    if (problem) return setError(problem)
    setError('')
    proceed.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
  }

  function stop() {
    Alert.alert('Kết thúc buổi?', 'Smart Solar sẽ hẹn một buổi sửa khác.', [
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
      <Text style={[styles.body, { color: theme.text }]}>{waitText(requestStatus, purchases)}</Text>
      {ready ? (
        <>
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
            label="Bắt đầu làm"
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
