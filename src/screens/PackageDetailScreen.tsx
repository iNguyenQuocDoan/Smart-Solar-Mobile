import { useLocalSearchParams, useRouter } from 'expo-router'
import { Image, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { BackButton, Button, KeyValue, PageHeader, Panel, QueryState, Screen, StateView } from '@/components/ui'
import { usePackageCatalog } from '@/hooks/packages'
import { benefitFacts, bundledKindLabel, packageErrorMessage, unitPriceText } from '@/lib/packages/display'
import { WARRANTY_EXTENSION_KIND, isPerPanelPackage, sellableKind } from '@/lib/packages/rules'
import { isCheckoutUrl } from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Chi tiết một gói đang bán (bảo vệ thiên tai hoặc gia hạn bảo hành): giá, quyền lợi, cách mua. Không có API đọc riêng một gói nên
// đọc từ danh mục của đúng loại trong đường dẫn

export function PackageDetailScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const params = useLocalSearchParams<{ id: string; kind?: string }>()
  const id = params.id
  const kind = sellableKind(params.kind)
  const catalog = usePackageCatalog(kind)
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
  const warranty = kind === WARRANTY_EXTENSION_KIND
  return (
    <Screen
      refreshing={catalog.isRefetching}
      onRefresh={() => void catalog.refetch()}
      footer={
        <Button
          label="Mua gói này"
          icon="cart-outline"
          onPress={() => router.push({ pathname: '/customer/packages/buy/[id]', params: { id: pkg.packageId, kind } })}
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
          {warranty ? (
            <>
              <Note>
                Mỗi đơn gia hạn đúng một tấm pin có serial còn bảo hành của nhà sản xuất. Lô không ghi serial không gia
                hạn được.
              </Note>
              <Note>
                Phần gia hạn bắt đầu khi bảo hành của nhà sản xuất của tấm đó kết thúc, không tính khoảng thời gian
                trước khi bạn thanh toán.
              </Note>
              <Note>Gia hạn bảo hành mua riêng, không gộp với hợp đồng hay gói khác và không tự gia hạn kỳ sau.</Note>
            </>
          ) : (
            <Note>
              {perPanel
                ? 'Tính tiền theo số tấm pin bạn chọn bảo vệ. Hạn mức hỗ trợ là của cả kỳ, không nhân theo số tấm.'
                : 'Gói áp dụng cho toàn bộ công trình, một giá cho cả hệ thống.'}
            </Note>
          )}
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
