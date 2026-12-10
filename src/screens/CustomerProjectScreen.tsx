import { useLocalSearchParams, useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { PhotoGrid } from '@/components/Photos'
import { ProjectAssetRows } from '@/components/ProjectAssets'
import { EnergyRows } from '@/components/ProjectEnergy'
import {
  BackButton,
  Button,
  KeyValue,
  ListRow,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StatusText,
} from '@/components/ui'
import { useHandover, useMyProject } from '@/hooks/queries'
import { installationService } from '@/lib/api/services'
import type { CustomerProject, ProjectAcceptance } from '@/lib/api/types'
import { formatAppointment, formatMoment } from '@/lib/format'
import { acceptanceDecision, assetUnits, projectNextStep, projectStatus, projectTitle } from '@/lib/installation'
import { useAppTheme } from '@/theme/theme'

// Trang một công trình của khách, chỉ xem: tình hình, lịch, thiết bị đã lắp (hạn bảo hành theo biên bản bàn giao), ảnh thi
// công và các lần nghiệm thu. Sản lượng dự kiến, thiết bị đo như ở Tổng quan. Nghiệm thu vẫn làm trên web như cổng khách hàng; ở đây chỉ nói bước tiếp theo

function Progress({ project }: { project: CustomerProject }) {
  const status = projectStatus(project.status)
  const next = projectNextStep(project.status)
  return (
    <Panel>
      <SectionTitle>Tình hình</SectionTitle>
      <KeyValue label="Trạng thái" value={<StatusText tone={status.tone}>{status.label}</StatusText>} />
      {next ? <KeyValue label="Tiếp theo" value={next} /> : null}
      {project.scheduledStartsAt && project.scheduledEndsAt ? (
        <KeyValue label="Lịch lắp đặt" value={formatAppointment(project.scheduledStartsAt, project.scheduledEndsAt)} />
      ) : null}
      {project.technicianName ? <KeyValue label="Kỹ thuật viên" value={project.technicianName} /> : null}
      {project.startedAt ? <KeyValue label="Bắt đầu lắp" value={formatMoment(project.startedAt)} /> : null}
      {project.acceptanceRequestedAt ? (
        <KeyValue label="Báo hoàn thành" value={formatMoment(project.acceptanceRequestedAt)} />
      ) : null}
      {project.handoverAt ? <KeyValue label="Bàn giao" value={formatMoment(project.handoverAt)} /> : null}
      {project.cancelledAt ? <KeyValue label="Huỷ lúc" value={formatMoment(project.cancelledAt)} /> : null}
      <EnergyRows project={project} />
    </Panel>
  )
}

function Acceptances({ acceptances }: { acceptances: ProjectAcceptance[] }) {
  const theme = useAppTheme()
  // Lần mới nhất lên đầu
  const rounds = [...acceptances].sort((a, b) => b.round - a.round)
  return (
    <Panel>
      <SectionTitle detail={`${rounds.length} lần`}>Nghiệm thu</SectionTitle>
      {rounds.map((a, i) => {
        const decision = acceptanceDecision(a)
        return (
          <ListRow key={a.round} last={i === rounds.length - 1} style={styles.top}>
            <View style={styles.flex}>
              <View style={styles.row}>
                <Text style={[styles.name, { color: theme.text }]}>Lần {a.round}</Text>
                <StatusText tone={decision.tone}>{decision.label}</StatusText>
              </View>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                Báo hoàn thành {formatMoment(a.requestedAt)}
              </Text>
              {a.completionReport ? (
                <Text style={[styles.body, { color: theme.text }]}>{a.completionReport}</Text>
              ) : null}
              {a.decidedAt ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>Quyết định {formatMoment(a.decidedAt)}</Text>
              ) : null}
              {a.reason ? <Text style={[styles.body, { color: theme.text }]}>Lý do: {a.reason}</Text> : null}
            </View>
          </ListRow>
        )
      })}
    </Panel>
  )
}

export function CustomerProjectScreen() {
  const router = useRouter()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const query = useMyProject(id)
  const p = query.data
  const handover = useHandover(p)
  const evidence = p?.evidence ?? []
  const acceptances = p?.acceptances ?? []
  return (
    <Screen
      refreshing={query.isRefetching && !query.isPlaceholderData}
      onRefresh={() => {
        void query.refetch()
        if (p?.status === 'COMPLETED') void handover.refetch()
      }}
    >
      <BackButton
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer'))}
        label="Về tổng quan"
      />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {p ? (
        <>
          <PageHeader title={projectTitle(p.projectId)} />
          <Progress project={p} />
          {p.assets.length > 0 ? (
            <Panel>
              <SectionTitle detail={`${assetUnits(p.assets)} thiết bị`}>Thiết bị đã lắp</SectionTitle>
              <ProjectAssetRows assets={p.assets} handover={handover.data} />
            </Panel>
          ) : null}
          {evidence.length > 0 ? (
            <Panel>
              <SectionTitle detail={`${evidence.length} ảnh`}>Ảnh thi công</SectionTitle>
              <PhotoGrid
                items={evidence.map((e) => ({
                  id: e.evidenceId,
                  label: e.caption || formatMoment(e.addedAt),
                  fetchUrl: () => installationService.photoUrl(p.projectId, e.evidenceId),
                }))}
              />
            </Panel>
          ) : null}
          {acceptances.length > 0 ? <Acceptances acceptances={acceptances} /> : null}
          {p.handoverAt ? (
            <View style={styles.actions}>
              <Button
                label="Báo lỗi"
                icon="warning-outline"
                variant="danger"
                compact
                onPress={() => router.push({ pathname: '/customer/service/new', params: { projectId: p.projectId } })}
              />
              <Button
                label="Gói bảo vệ thiên tai"
                icon="umbrella-outline"
                variant="secondary"
                compact
                onPress={() => router.push('/customer/packages')}
              />
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  top: { alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
