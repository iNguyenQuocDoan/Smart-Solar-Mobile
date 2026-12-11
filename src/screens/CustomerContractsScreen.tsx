import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { BackButton, ListRow, PageHeader, PagedList, QueryState, Screen, StateView, StatusText } from '@/components/ui'
import { useMyContracts } from '@/hooks/packages'
import { contractStatus } from '@/lib/contract/signing'
import { useAppTheme } from '@/theme/theme'

// Hợp đồng của khách, hợp đồng chờ ký lên đầu

export function CustomerContractsScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const query = useMyContracts()
  const list = [...(query.data ?? [])].sort(
    (a, b) => Number(b.status === 'AWAITING_SIGNATURE') - Number(a.status === 'AWAITING_SIGNATURE'),
  )
  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer'))} />
      <PageHeader title="Hợp đồng" />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {query.isSuccess && list.length === 0 ? (
        <StateView title="Chưa có hợp đồng" description="Hợp đồng được lập khi bạn đồng ý báo giá tại công trình." />
      ) : null}
      {list.length > 0 ? (
        <PagedList items={list} noun="hợp đồng">
          {(rows) =>
            rows.map((c, i) => {
              const status = contractStatus(c.status)
              return (
                <ListRow
                  key={c.contractId}
                  last={i === rows.length - 1}
                  accessibilityLabel={`Xem hợp đồng ${c.contractNumber}, ${status.label}`}
                  onPress={() => router.push({ pathname: '/customer/contracts/[id]', params: { id: c.contractId } })}
                >
                  <View style={styles.copy}>
                    <Text style={[styles.name, { color: theme.text }]}>Hợp đồng {c.contractNumber}</Text>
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
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
})
