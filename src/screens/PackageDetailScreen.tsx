import { useLocalSearchParams, useRouter } from 'expo-router'
import { Image, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { BackButton, Button, KeyValue, PageHeader, Panel, QueryState, Screen, StateView } from '@/components/ui'
import { useDisasterPackages } from '@/hooks/packages'
import { benefitFacts, bundledKindLabel, packageErrorMessage, unitPriceText } from '@/lib/packages/display'
import { isPerPanelPackage } from '@/lib/packages/rules'
import { isCheckoutUrl } from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Chi tiết một gói bảo vệ thiên tai đang bán: giá, quyền lợi, cách mua. Không có API đọc riêng một gói nên đọc từ danh mục

export function PackageDetailScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const catalog = useDisasterPackages()
  const pkg = catalog.data?.find((p) => p.packageId === id)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/customer/packages'))

  if (!pkg)
    return (
      <Screen refreshing={catalog.isRefetching} onRefresh={() => void catalog.refetch()}>
        <BackButton onPress={back} />
        <QueryState
          loading={catalog.isPending}
          error={catalog.error ? new Error(packageErrorMessage(catalog.error)) : null}
          onRetry={() => void catalog.refetch()}
        />
        {catalog.isSuccess ? (
          <StateView
            title="Gói này không còn bán"
            description="Smart Solar đã ngừng bán hoặc đổi gói. Xem các gói đang bán."
            action={<Button label="Về danh sách gói" variant="secondary" compact onPress={back} />}
          />
        ) : null}
      </Screen>
    )

  const perPanel = isPerPanelPackage(pkg)
  return (
    <Screen
      refreshing={catalog.isRefetching}
      onRefresh={() => void catalog.refetch()}
      footer={
        <Button
          label="Mua gói này"
          icon="cart-outline"
          onPress={() => router.push({ pathname: '/customer/packages/buy/[id]', params: { id: pkg.packageId } })}
        />
      }
    >
      <BackButton onPress={back} />
      <PageHeader title={pkg.name} description={bundledKindLabel(pkg.kind)} />
      {pkg.imageUrl && isCheckoutUrl(pkg.imageUrl) ? (
        <Image
          source={{ uri: pkg.imageUrl }}
          style={[styles.image, { backgroundColor: theme.surface }]}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      ) : null}
      <Text style={[styles.price, { color: theme.text }]}>{unitPriceText(pkg.price, pkg.pricingUnit)}</Text>
      {pkg.description ? <Text style={[styles.body, { color: theme.text }]}>{pkg.description}</Text> : null}
      <Panel>
        {benefitFacts(pkg).map((f) => (
          <KeyValue key={f.label} label={f.label} value={f.value} />
        ))}
      </Panel>
      <Panel>
        <View style={styles.notes}>
          <Note>
            {perPanel
              ? 'Tính tiền theo số tấm pin bạn chọn bảo vệ. Hạn mức hỗ trợ là của cả kỳ, không nhân theo số tấm.'
              : 'Gói áp dụng cho toàn bộ công trình, một giá cho cả hệ thống.'}
          </Note>
          <Note>
            Mua cho công trình đã thanh toán đủ hợp đồng và đã bàn giao. Trả trước toàn bộ qua PayOS hoặc tiền mặt.
          </Note>
          <Note>Gói chỉ có hiệu lực khi Smart Solar xác nhận đã nhận tiền.</Note>
        </View>
      </Panel>
    </Screen>
  )
}

const styles = StyleSheet.create({
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: 6 },
  price: { fontSize: 18, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  body: { fontSize: 14, lineHeight: 20 },
  notes: { gap: 6 },
})
