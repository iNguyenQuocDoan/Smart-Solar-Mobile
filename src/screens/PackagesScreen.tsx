import Ionicons from '@expo/vector-icons/Ionicons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import {
  BackButton,
  Button,
  ChoiceGroup,
  ListRow,
  PageHeader,
  PagedList,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
  TabBar,
} from '@/components/ui'
import { useMyContracts, usePackageCatalog, useSubscriptions } from '@/hooks/packages'
import type { CustomerPackageView, PackageSubscriptionView } from '@/lib/api/types'
import { formatMoney } from '@/lib/format'
import {
  KIND_CATEGORIES,
  bundledKindLabel,
  contractNumberOf,
  formatDurationMonths,
  packageErrorMessage,
  scopeText,
  entitlementStateMeta,
  subscriptionMeta,
  unitPriceText,
} from '@/lib/packages/display'
import {
  SELLABLE_KINDS,
  WARRANTY_EXTENSION_KIND,
  isSellableKind,
  pendingAttempt,
  sellableKind,
  splitSubscriptions,
  type SellableKind,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Gói theo tấm pin của khách: hai tab trong trang (gói đang bán, gói của tôi), không thêm thanh tab thứ hai. Gói đang bán chia hai
// nhóm (bảo vệ thiên tai, gia hạn bảo hành), mỗi nhóm đọc danh mục riêng theo loại. Gói bảo trì không bán trên ứng dụng; gói bảo
// trì đã mua trước đây chỉ hiện để xem

type Tab = 'catalog' | 'mine'
const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'catalog', label: 'Gói đang bán' },
  { value: 'mine', label: 'Gói của tôi' },
]
const CATEGORY_OPTIONS = SELLABLE_KINDS.map((kind) => ({ value: kind, label: KIND_CATEGORIES[kind].label }))

export function PackagesScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const params = useLocalSearchParams<{ tab?: string; kind?: string }>()
  const [tab, setTab] = useState<Tab>(params.tab === 'mine' ? 'mine' : 'catalog')
  const [kind, setKind] = useState<SellableKind>(sellableKind(params.kind))
  const catalog = usePackageCatalog(kind)
  const subscriptions = useSubscriptions()
  const waiting = (subscriptions.data ?? []).filter((s) => isSellableKind(s.kind) && pendingAttempt(s))
  const active = tab === 'catalog' ? catalog : subscriptions

  return (
    <Screen refreshing={active.isRefetching} onRefresh={() => void active.refetch()}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer'))} />
      <PageHeader
        title="Gói dịch vụ tấm pin"
        description="Bảo vệ thiên tai và gia hạn bảo hành, mua theo tấm pin sau khi công trình đã bàn giao."
        alert={waiting.length > 0 ? `${waiting.length} đơn đang chờ thanh toán` : undefined}
      />
      {waiting.length > 0 ? (
        <Button
          label="Tiếp tục thanh toán"
          icon="card-outline"
          variant="secondary"
          compact
          onPress={() =>
            router.push({ pathname: '/customer/packages/payment/[id]', params: { id: pendingAttempt(waiting[0]!)! } })
          }
        />
      ) : null}
      <TabBar tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'catalog' ? (
        <View style={styles.stack}>
          <ChoiceGroup label="Loại gói" value={kind} options={CATEGORY_OPTIONS} onChange={setKind} />
          <Text style={[styles.meta, { color: theme.textMuted }]}>{KIND_CATEGORIES[kind].intro}</Text>
          <Catalog kind={kind} query={catalog} />
        </View>
      ) : (
        <Mine query={subscriptions} />
      )}
    </Screen>
  )
}

function Catalog({ kind, query }: { kind: SellableKind; query: ReturnType<typeof usePackageCatalog> }) {
  const theme = useAppTheme()
  const router = useRouter()
  const list = query.data ?? []
  if (query.isPending || query.error)
    return (
      <QueryState
        loading={query.isPending}
        error={query.error ? new Error(packageErrorMessage(query.error)) : null}
        onRetry={() => void query.refetch()}
      />
    )
  if (list.length === 0)
    return (
      <StateView
        title={KIND_CATEGORIES[kind].empty}
        description="Smart Solar chưa mở bán gói nào. Kéo xuống hoặc bấm tải lại để xem lại sau."
        action={
          <Button label="Tải lại" icon="refresh" variant="secondary" compact onPress={() => void query.refetch()} />
        }
      />
    )
  return (
    <View>
      {list.map((p: CustomerPackageView, i) => (
        <ListRow
          key={p.packageId}
          last={i === list.length - 1}
          accessibilityLabel={`Xem ${p.name}`}
          onPress={() =>
            router.push({ pathname: '/customer/packages/package/[id]', params: { id: p.packageId, kind } })
          }
        >
          <View style={styles.copy}>
            <Text style={[styles.name, { color: theme.text }]}>{p.name}</Text>
            <Text style={[styles.strong, { color: theme.text }]}>{unitPriceText(p.price, p.pricingUnit)}</Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {kind === WARRANTY_EXTENSION_KIND
                ? `Gia hạn ${formatDurationMonths(p.durationMonths)}, một tấm pin mỗi đơn`
                : `${formatDurationMonths(p.durationMonths)}${p.coveragePercent != null ? `, hỗ trợ ${p.coveragePercent}% chi phí sửa chữa` : ''}`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textSubtle} />
        </ListRow>
      ))}
    </View>
  )
}

function Mine({ query }: { query: ReturnType<typeof useSubscriptions> }) {
  const contracts = useMyContracts()
  const numbers = new Map((contracts.data ?? []).map((c) => [c.contractId, c.contractNumber]))
  const { disaster, warranty, history } = splitSubscriptions(query.data ?? [])
  if (query.isPending || query.error)
    return (
      <QueryState
        loading={query.isPending}
        error={query.error ? new Error(packageErrorMessage(query.error)) : null}
        onRetry={() => void query.refetch()}
      />
    )
  return (
    <View style={styles.stack}>
      {disaster.length === 0 && warranty.length === 0 ? (
        <StateView
          title="Bạn chưa mua gói nào"
          description="Chọn gói ở tab Gói đang bán. Gói chỉ có hiệu lực khi Smart Solar xác nhận đã nhận tiền."
        />
      ) : null}
      {disaster.length > 0 ? (
        <View style={styles.stack}>
          <SectionTitle>Bảo vệ thiên tai</SectionTitle>
          <PagedList items={disaster} noun="gói">
            {(rows) =>
              rows.map((s, i) => (
                <SubscriptionRow key={s.subscriptionId} s={s} numbers={numbers} last={i === rows.length - 1} />
              ))
            }
          </PagedList>
        </View>
      ) : null}
      {warranty.length > 0 ? (
        <View style={styles.stack}>
          <SectionTitle detail="Mỗi kỳ gia hạn một tấm pin, nối tiếp bảo hành của nhà sản xuất.">
            Gia hạn bảo hành
          </SectionTitle>
          <PagedList items={warranty} noun="gói">
            {(rows) =>
              rows.map((s, i) => (
                <SubscriptionRow key={s.subscriptionId} s={s} numbers={numbers} last={i === rows.length - 1} />
              ))
            }
          </PagedList>
        </View>
      ) : null}
      {history.length > 0 ? (
        <View style={styles.stack}>
          <SectionTitle detail="Gói bảo trì định kỳ đã ngừng bán. Các gói này chỉ để xem.">
            Gói bảo trì đã mua
          </SectionTitle>
          {history.map((s, i) => (
            <SubscriptionRow key={s.subscriptionId} s={s} numbers={numbers} last={i === history.length - 1} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function SubscriptionRow({
  s,
  numbers,
  last,
}: {
  s: PackageSubscriptionView
  numbers: ReadonlyMap<string, string>
  last: boolean
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const status = subscriptionMeta(s)
  return (
    <ListRow
      last={last}
      accessibilityLabel={`Xem ${s.packageName}, ${status.label}`}
      onPress={() =>
        router.push({ pathname: '/customer/packages/subscription/[id]', params: { id: s.subscriptionId } })
      }
    >
      <View style={styles.copy}>
        <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
          {s.packageName}
        </Text>
        <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
          {bundledKindLabel(s.kind)}, hợp đồng {contractNumberOf(numbers, s.contractId)}, {formatMoney(s.price)}
        </Text>
        <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
          {scopeText(s)}
        </Text>
        <StatusText tone={status.tone}>{status.label}</StatusText>
        {s.entitlementState ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Hiệu lực bảo vệ: {entitlementStateMeta(s).label}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSubtle} />
    </ListRow>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  copy: { flex: 1, gap: 1 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  strong: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
})
