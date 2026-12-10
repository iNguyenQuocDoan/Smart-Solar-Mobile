import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { ProjectAssetRows } from '@/components/ProjectAssets'
import { useHandovers, useMyProjects } from '@/hooks/queries'
import { assetUnits, projectTitle } from '@/lib/installation'
import { Button, PageHeader, QueryState, Screen, SectionTitle, StateView } from '@/components/ui'

// Thiết bị đã lắp ở các công trình của khách, hạn bảo hành theo biên bản bàn giao

export function DevicesScreen() {
  const router = useRouter()
  const projects = useMyProjects()
  const { handovers, pending, error } = useHandovers(projects.data)
  const withAssets = (projects.data ?? []).filter((p) => p.status !== 'CANCELLED' && p.assets.length > 0)
  return (
    <Screen refreshing={projects.isRefetching} onRefresh={() => void projects.refetch()}>
      <PageHeader
        title="Thiết bị"
        action={
          withAssets.some((p) => p.handoverAt) ? (
            <Button
              label="Báo lỗi"
              icon="warning-outline"
              variant="danger"
              compact
              onPress={() => router.push('/customer/service/new')}
            />
          ) : undefined
        }
      />
      <QueryState
        loading={projects.isPending || pending}
        error={projects.error ?? error}
        onRetry={() => void projects.refetch()}
      />
      {projects.data && !pending && withAssets.length === 0 ? (
        <StateView title="Chưa có thiết bị nào được lắp" />
      ) : null}
      {!pending
        ? withAssets.map((p) => {
            return (
              <View key={p.projectId}>
                <SectionTitle detail={`${assetUnits(p.assets)} thiết bị`}>{projectTitle(p.projectId)}</SectionTitle>
                <ProjectAssetRows assets={p.assets} handover={handovers.get(p.projectId)} />
              </View>
            )
          })
        : null}
    </Screen>
  )
}
