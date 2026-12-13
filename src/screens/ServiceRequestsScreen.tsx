import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import {
  BackButton,
  Button,
  ListRow,
  PageHeader,
  PagedList,
  QueryState,
  Screen,
  StateView,
  StatusText,
} from '@/components/ui'
import { useServiceRequests } from '@/hooks/queries'
import { formatMoment } from '@/lib/format'
import { projectTitle } from '@/lib/installation'
import { byRank, requestKindLabel, requestStatus, stageText } from '@/lib/serviceRequest'
import { useAppTheme } from '@/theme/theme'

// Yêu cầu bảo hành, sửa chữa, bảo trì của khách, việc khách cần làm lên đầu

export function ServiceRequestsScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const query = useServiceRequests()
  const list = [...(query.data ?? [])].sort(byRank)
  const report = () => router.push('/customer/service/new')
  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer'))} />
      <PageHeader
        title="Bảo hành, sửa chữa"
        action={<Button label="Báo lỗi" icon="warning-outline" variant="danger" compact onPress={report} />}
      />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {query.isSuccess && list.length === 0 ? <StateView title="Chưa có yêu cầu bảo hành, sửa chữa" /> : null}
      {list.length > 0 ? (
        <PagedList items={list} noun="yêu cầu">
          {(rows) =>
            rows.map((r, i) => {
              const status = requestStatus(r)
              return (
                <ListRow
                  key={r.requestId}
                  last={i === rows.length - 1}
                  accessibilityLabel={`Xem yêu cầu ${r.requestNumber}`}
                  onPress={() => router.push({ pathname: '/customer/service/[id]', params: { id: r.requestId } })}
                >
                  <View style={styles.copy}>
                    <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                      {requestKindLabel(r.kind)} {r.requestNumber}
                    </Text>
                    <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
                      {projectTitle(r.projectId)}, gửi {formatMoment(r.createdAt)}
                    </Text>
                    <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
                      {r.description}
                    </Text>
                    {stageText(r) ? (
                      <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
                        {stageText(r)}
                      </Text>
                    ) : null}
                    <StatusText tone={status.tone}>{status.label}</StatusText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.textSubtle} />
                </ListRow>
              )
            })
          }
        </PagedList>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  copy: { flex: 1, gap: 1 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
})
