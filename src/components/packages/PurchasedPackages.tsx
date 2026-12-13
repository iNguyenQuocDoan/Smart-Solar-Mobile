import { StyleSheet, Text, View } from 'react-native'
import { StatusText } from '@/components/ui'
import type { PackageSubscriptionView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { coveredPanelLabel, entitlementStateMeta, purchasedKindLabel } from '@/lib/packages/display'
import { useAppTheme } from '@/theme/theme'

// "Gói dịch vụ đã mua" của công trình, đặt cạnh (không gộp vào) bảo hành gốc và đổi mới miễn phí. Hiệu lực theo `entitlementState`
// backend tính; kỳ gói không cộng vào bảo hành của nhà sản xuất. Gói theo tấm pin chỉ liệt kê đúng các tấm gói bảo vệ

export function PurchasedPackages({ packages }: { packages: readonly PackageSubscriptionView[] | null | undefined }) {
  const theme = useAppTheme()
  const list = packages ?? []
  if (list.length === 0)
    return <Text style={[styles.meta, { color: theme.textMuted }]}>Công trình chưa mua gói dịch vụ nào.</Text>
  return (
    <View style={styles.list}>
      {list.map((s) => {
        const state = entitlementStateMeta(s)
        const panels = s.coverageScope === 'PANEL' ? (s.coveredPanels ?? []) : []
        return (
          <View key={s.subscriptionId} style={styles.item}>
            <View style={styles.head}>
              <Text style={[styles.name, styles.flex, { color: theme.text }]}>{s.packageName}</Text>
              <StatusText tone={state.tone}>{state.label}</StatusText>
            </View>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {[
                purchasedKindLabel(s.kind),
                s.paidAt ? `trả ${formatMoment(s.paidAt)}` : null,
                s.startsAt && s.endsAt ? `kỳ ${formatMoment(s.startsAt)} đến ${formatMoment(s.endsAt)}` : null,
              ]
                .filter(Boolean)
                .join(', ')}
            </Text>
            {s.coverageScope !== 'PANEL' ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>Áp dụng cho toàn bộ công trình.</Text>
            ) : null}
            {panels.map((a) => (
              <Text key={a.allocationId} style={[styles.meta, { color: theme.textMuted }]}>
                • {coveredPanelLabel(a)}
                {a.assetStatus === 'REPLACED' ? ' (đã được thay, giữ làm lịch sử)' : ''}
              </Text>
            ))}
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  item: { gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
})
