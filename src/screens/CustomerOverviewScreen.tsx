import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { EnergyRows } from '@/components/ProjectEnergy'
import { useMyProjects } from '@/hooks/queries'
import type { CustomerProject } from '@/lib/api/types'
import { dateOf, formatAppointment, formatDay } from '@/lib/format'
import { assetUnits, projectNextStep, projectStatus, projectTitle } from '@/lib/installation'
import {
  Button,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  SCREEN_PADDING,
  Screen,
  StateView,
  StatusText,
} from '@/components/ui'
import { useAppTheme } from '@/theme/theme'

// Tổng quan của khách: công trình lắp đặt, sản lượng dự kiến theo mô phỏng và trạng thái thiết bị đo. Chạm phần đầu công
// trình (hoặc nút Xem chi tiết) để mở trang công trình: lịch, thiết bị, ảnh thi công, nghiệm thu

function ProjectPanel({ project }: { project: CustomerProject }) {
  const router = useRouter()
  const theme = useAppTheme()
  const status = projectStatus(project.status)
  const next = projectNextStep(project.status)
  const title = projectTitle(project.projectId)
  const open = () => router.push({ pathname: '/customer/project/[id]', params: { id: project.projectId } })
  return (
    <Panel>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${status.label}`}
        accessibilityHint="Mở trang công trình"
        onPress={open}
        style={({ pressed }) => [styles.summary, pressed && { backgroundColor: theme.surfacePressed }]}
      >
        <View style={styles.heading}>
          <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
          {project.assets.length > 0 ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>{assetUnits(project.assets)} thiết bị</Text>
          ) : null}
          <Ionicons name="chevron-forward" size={20} color={theme.textMuted} />
        </View>
        <KeyValue label="Trạng thái" value={<StatusText tone={status.tone}>{status.label}</StatusText>} />
        {project.handoverAt ? (
          <KeyValue label="Bàn giao" value={formatDay(dateOf(project.handoverAt))} />
        ) : project.scheduledStartsAt && project.scheduledEndsAt ? (
          <KeyValue
            label="Lịch lắp đặt"
            value={formatAppointment(project.scheduledStartsAt, project.scheduledEndsAt)}
          />
        ) : null}
        {project.technicianName ? <KeyValue label="Kỹ thuật viên" value={project.technicianName} /> : null}
        {next ? <KeyValue label="Tiếp theo" value={next} /> : null}
      </Pressable>
      <EnergyRows project={project} />
      <View style={styles.actions}>
        <Button label="Xem chi tiết" icon="document-text-outline" variant="secondary" compact onPress={open} />
        {project.handoverAt ? (
          <Button
            label="Gói bảo vệ thiên tai"
            icon="umbrella-outline"
            variant="secondary"
            compact
            onPress={() => router.push('/customer/packages')}
          />
        ) : null}
      </View>
    </Panel>
  )
}

export function CustomerOverviewScreen() {
  const router = useRouter()
  const projects = useMyProjects()
  const list = (projects.data ?? []).filter((p) => p.status !== 'CANCELLED')
  return (
    <Screen refreshing={projects.isRefetching} onRefresh={() => void projects.refetch()}>
      <PageHeader title="Tổng quan" />
      <QueryState loading={projects.isPending} error={projects.error} onRetry={() => void projects.refetch()} />
      {projects.data && list.length === 0 ? (
        <StateView
          title="Chưa có công trình lắp đặt"
          action={<Button label="Xem yêu cầu khảo sát" compact onPress={() => router.push('./requests')} />}
        />
      ) : null}
      {list.map((p) => (
        <ProjectPanel key={p.projectId} project={p} />
      ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  summary: { gap: 10, marginHorizontal: -SCREEN_PADDING, paddingHorizontal: SCREEN_PADDING, paddingVertical: 4 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
