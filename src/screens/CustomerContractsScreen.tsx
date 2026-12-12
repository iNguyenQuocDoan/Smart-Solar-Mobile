import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { BackButton, ListRow, PageHeader, PagedList, QueryState, Screen, StateView, StatusText } from '@/components/ui'
import { useSigningStates } from '@/hooks/contracts'
import { useMyContracts } from '@/hooks/packages'
import { contractRowStatus } from '@/lib/contract/plan'
import { useAppTheme } from '@/theme/theme'

// Hợp đồng của khách; hợp đồng cần khách làm (chờ bạn ký, chờ đặt cọc 30%, khoản 70% đến hạn) lên đầu. Business V4: hợp đồng chờ khách
// ký vẫn ở trạng thái DRAFT nên đọc thêm gói ký của các hợp đồng 30/70 đang DRAFT để biết. Chạm vào hợp đồng để đọc và ký

export function CustomerContractsScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const query = useMyContracts()
  const contracts = query.data ?? []
  const signing = useSigningStates(
    contracts.filter((c) => c.paymentPlan && c.status === 'DRAFT').map((c) => c.contractId),
  )
  const list = contracts
    .map((c) => ({ contract: c, status: contractRowStatus(c, signing.get(c.contractId)) }))
    .sort((a, b) => Number(b.status.todo) - Number(a.status.todo))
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
            rows.map(({ contract: c, status }, i) => {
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
                    {signing.get(c.contractId) === 'AWAITING_CUSTOMER_SIGNATURE' ? (
                      <Text style={[styles.hint, { color: theme.textMuted }]}>Chạm để đọc và ký hợp đồng</Text>
                    ) : null}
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
  hint: { fontSize: 13, lineHeight: 18 },
})
