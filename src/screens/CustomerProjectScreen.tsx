import { useLocalSearchParams, useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { WarrantySchedule } from '@/components/contract/WarrantySchedule'
import { CustomerAcceptance } from '@/components/installation/CustomerAcceptance'
import { PurchasedPackages } from '@/components/packages/PurchasedPackages'
import { DamagedAssets } from '@/components/DamagedAssets'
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
import { useContractWarranty } from '@/hooks/contracts'
import { useHandover, useMyProject, useWarranty } from '@/hooks/queries'
import { installationService } from '@/lib/api/services'
import type { CustomerProject, ProjectAcceptance } from '@/lib/api/types'
import { canDecideAcceptance } from '@/lib/customerAcceptance'
import { dateOf, formatAppointment, formatDate, formatMoment } from '@/lib/format'
import {
  acceptanceDecision,
  assetTypeLabel,
  assetUnits,
  projectNextStep,
  projectStatus,
  projectTitle,
} from '@/lib/installation'
import { useAppTheme } from '@/theme/theme'

// Trang một công trình của khách: tình hình, lịch, thiết bị đã lắp (hạn bảo hành theo biên bản bàn giao), ảnh thi công và các lần
// nghiệm thu. Kỹ thuật viên báo hoàn thành thì khách nghiệm thu hoặc yêu cầu sửa lại ngay tại đây. Sản lượng dự kiến, thiết bị đo như ở Tổng quan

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

/** Thiết bị đã thay sau bàn giao: thiết bị mới, thiết bị cũ nó thay, hạn bảo hành của thiết bị mới */
function Replacements({ projectId }: { projectId: string }) {
  const theme = useAppTheme()
  const assets = useWarranty(projectId).data?.assets ?? []
  const replaced = assets.filter((a) => a.replacesAssetId)
  if (replaced.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Thiết bị đã thay</SectionTitle>
      {replaced.map((a, i) => {
        const old = assets.find((x) => x.assetId === a.replacesAssetId)
        return (
          <ListRow key={a.assetId} last={i === replaced.length - 1} style={styles.top}>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: theme.text }]}>
                {assetTypeLabel(a.assetType)} {a.manufacturer} {a.model}
              </Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>Serial {a.serialNumber ?? 'không ghi'}</Text>
              {old ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  Thay {old.manufacturer} {old.model}
                  {old.serialNumber ? `, serial ${old.serialNumber}` : ''}
                </Text>
              ) : null}
              <Text style={[styles.meta, { color: theme.text }]}>
                {a.status === 'PENDING_ACCEPTANCE'
                  ? 'Chờ bạn nghiệm thu'
                  : a.warrantyEndsAt
                    ? `Bảo hành đến ${formatDate(dateOf(a.warrantyEndsAt))}`
                    : 'Chưa ghi hạn bảo hành'}
              </Text>
            </View>
          </ListRow>
        )
      })}
    </Panel>
  )
}

/** Cam kết ghi trong hợp đồng; còn hạn chưa có nghĩa lỗi nào cũng được bảo hành */
function WarrantyCommitments({ contractId }: { contractId: string }) {
  const router = useRouter()
  const warranty = useContractWarranty(contractId)
  return (
    <Panel>
      <SectionTitle detail="Lỗi nào được bảo hành do Smart Solar xét sau khi kiểm tra">Cam kết bảo hành</SectionTitle>
      <QueryState loading={warranty.isPending} error={warranty.error} onRetry={() => void warranty.refetch()} />
      {warranty.data ? <WarrantySchedule schedule={warranty.data} /> : null}
      <Button
        label="Xem hợp đồng"
        icon="document-text-outline"
        variant="secondary"
        compact
        onPress={() => router.push({ pathname: '/customer/contracts/[id]', params: { id: contractId } })}
      />
    </Panel>
  )
}

/** Gói đã mua tách riêng khỏi bảo hành gốc và đổi mới miễn phí: kỳ gói không cộng vào bảo hành của hãng */
function ProjectPackages({ projectId }: { projectId: string }) {
  const subscriptions = useWarranty(projectId).data?.subscriptions
  if (!subscriptions) return null
  return (
    <Panel>
      <SectionTitle>Gói dịch vụ đã mua</SectionTitle>
      <PurchasedPackages packages={subscriptions} />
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
          {canDecideAcceptance(p) ? <CustomerAcceptance project={p} reload={() => void query.refetch()} /> : null}
          {p.assets.length > 0 ? (
            <Panel>
              <SectionTitle detail={`${assetUnits(p.assets)} thiết bị`}>Thiết bị đã lắp</SectionTitle>
              <ProjectAssetRows assets={p.assets} handover={handover.data} />
            </Panel>
          ) : null}
          {p.handoverAt ? <Replacements projectId={p.projectId} /> : null}
          {p.handoverAt ? <DamagedAssets projectId={p.projectId} /> : null}
          <WarrantyCommitments contractId={p.contractId} />
          {p.handoverAt ? <ProjectPackages projectId={p.projectId} /> : null}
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
                label="Gói dịch vụ tấm pin"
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
