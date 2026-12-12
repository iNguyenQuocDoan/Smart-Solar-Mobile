import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { Button } from '@/components/ui'
import { keys, useInstallationWrite } from '@/hooks/queries'
import { ApiError } from '@/lib/api/errors'
import { techInstallationService } from '@/lib/api/services'
import type { InstallationProject } from '@/lib/api/types'
import { canStartInstallation, startBlockedCode, startBlockedText, startErrorText } from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Bắt đầu thi công: một lệnh POST …/start không có thân. Backend kiểm hợp đồng (ký đủ, đã đặt cọc), khảo sát Lắp được và phân
// công đã nhận; app chỉ đọc `canStart` / `startBlockedReason`. "Đang lắp đặt" chỉ hiện khi backend trả về

function errorText(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === 'INSTALLATION_PROJECT_NOT_FOUND')
      return 'Bạn không còn là kỹ thuật viên của phân công hiện tại. Kéo xuống để tải lại.'
    const known = startErrorText(e.code)
    if (known) return known
  }
  return e instanceof Error ? e.message : 'Vui lòng thử lại.'
}

export function StartInstallation({ view }: { view: InstallationProject }) {
  const theme = useAppTheme()
  const client = useQueryClient()
  const start = useInstallationWrite(view.projectId, () => techInstallationService.start(view.projectId))
  const [error, setError] = useState('')
  const ready = canStartInstallation(view)
  const blocked = ready ? null : startBlockedText(startBlockedCode(view))

  function submit() {
    if (start.isPending || !ready) return
    setError('')
    start
      .mutateAsync(undefined)
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => {
        // Lịch thi công mang trạng thái dự án: đã bắt đầu thì màn hẹn ngày khoá "Đổi ngày". Bị từ chối thì điều kiện đã đổi
        void client.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'installation-schedules' })
        void client.invalidateQueries({ queryKey: keys.installation(view.projectId), exact: true })
      })
  }

  return (
    <View style={styles.stack}>
      {blocked ? <Note tone="warning">{blocked}</Note> : null}
      <Button
        label="Bắt đầu lắp đặt"
        icon="play-outline"
        loading={start.isPending}
        disabled={!ready || start.isPending}
        onPress={submit}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.error, { color: theme.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
})
