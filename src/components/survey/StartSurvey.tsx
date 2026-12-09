import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Button } from '@/components/ui'
import { Note } from '@/components/form'
import { useStartSurvey } from '@/hooks/techJob'
import type { TechnicianJob } from '@/lib/api/types'

// "Bắt đầu khảo sát": tới công trình thì bấm để backend ghi giờ bắt đầu. Như StartSurvey trên web, không tự khoá nút theo giờ:
// số phút được bắt đầu sớm do quản trị đặt (onsiteSurvey.earlyStartMinutes) và kỹ thuật viên không đọc được. Backend kiểm khi bấm,
// sớm quá thì báo ONSITE_SURVEY_TOO_EARLY ngay dưới nút

export function StartSurvey({ job, onStarted }: { job: TechnicianJob; onStarted?: () => void }) {
  const start = useStartSurvey(job.appointmentId)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    setError(null)
    try {
      await start.mutateAsync()
      onStarted?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Vui lòng thử lại.')
    }
  }

  return (
    <View style={styles.block}>
      <Button label="Bắt đầu khảo sát" icon="play" loading={start.isPending} onPress={() => void run()} />
      <Note>Tới công trình thì bấm để ghi giờ bắt đầu.</Note>
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: 10 },
})
