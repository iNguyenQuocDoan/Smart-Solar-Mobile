import { useLocalSearchParams, useRouter } from 'expo-router'
import { Alert, Linking, StyleSheet, View } from 'react-native'
import { Note } from '@/components/form'
import { BackButton, Button, KeyValue, PageHeader, Panel, QueryState, Screen, StatusText } from '@/components/ui'
import { usePackagePayment } from '@/hooks/packages'
import { formatMoment, formatMoney } from '@/lib/format'
import { packageErrorMessage, paymentOutcome, paymentStatusMeta } from '@/lib/packages/display'
import { isPayableAttempt } from '@/lib/packages/rules'
import { isCheckoutUrl } from '@/lib/payment/rules'

// Trạng thái một lần thanh toán gói (PayOS hoặc tiền mặt), như PaymentDialog.tsx của web. Chỉ đọc trạng thái backend trả: không
// suy ra "đã thanh toán" từ việc tạo đơn, mở trang PayOS hay quay lại app. Tiền mặt không có link hay mã QR, chỉ chờ kỹ thuật
// viên của công trình xác nhận khi nhận tiền. Rời app rồi quay lại thì hỏi lại ngay; mở lại app thì vào lại từ Gói của tôi

export function PackagePaymentScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const query = usePackagePayment(id)
  const attempt = query.data
  const cash = attempt?.method === 'CASH'
  const toMine = () => router.replace({ pathname: '/customer/packages', params: { tab: 'mine' } })

  async function openCheckout(url: string) {
    try {
      await Linking.openURL(url)
    } catch {
      Alert.alert('Không mở được trang PayOS', 'Thử lại, hoặc mở Gói của tôi trên web để thanh toán.')
    }
  }

  if (!attempt)
    return (
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <BackButton onPress={toMine} label="Về Gói của tôi" />
        <PageHeader title="Thanh toán gói" />
        <QueryState
          loading={query.isPending}
          error={query.error ? new Error(packageErrorMessage(query.error)) : null}
          onRetry={() => void query.refetch()}
        />
      </Screen>
    )

  const status = paymentStatusMeta(attempt.status, attempt.method)
  const payable = isPayableAttempt(attempt.status)
  const outcome = payable ? null : paymentOutcome(attempt)
  const checking = query.isFetching

  return (
    <Screen
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      footer={
        payable ? (
          <View style={styles.footer}>
            {!cash && isCheckoutUrl(attempt.checkoutUrl) ? (
              <Button
                label="Mở trang thanh toán PayOS"
                icon="open-outline"
                onPress={() => void openCheckout(attempt.checkoutUrl!)}
              />
            ) : null}
            <Button
              label={checking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}
              icon="refresh"
              variant="secondary"
              disabled={checking}
              onPress={() => void query.refetch()}
            />
          </View>
        ) : (
          <Button label="Xem Gói của tôi" icon="shield-checkmark-outline" onPress={toMine} />
        )
      }
    >
      <BackButton onPress={toMine} label="Về Gói của tôi" />
      <PageHeader title={cash ? 'Trả tiền mặt' : 'Thanh toán qua PayOS'} />
      <Panel>
        <KeyValue label="Số tiền" value={formatMoney(attempt.amount)} />
        {cash ? (
          <KeyValue label="Cách trả" value="Tiền mặt" />
        ) : (
          <>
            <KeyValue label="Mã đơn PayOS" value={String(attempt.orderCode)} />
            <KeyValue label="Hạn thanh toán" value={formatMoment(attempt.expiresAt)} />
          </>
        )}
        <KeyValue label="Trạng thái" value={<StatusText tone={status.tone}>{status.label}</StatusText>} />
        {attempt.paidAt ? <KeyValue label="Đã nhận lúc" value={formatMoment(attempt.paidAt)} /> : null}
      </Panel>
      <Panel>
        {payable && cash ? (
          <Note>
            Trả tiền mặt cho kỹ thuật viên của công trình. Kỹ thuật viên sẽ xác nhận thanh toán sau khi nhận tiền mặt;
            trạng thái tự cập nhật lúc đó và gói chưa có hiệu lực trước lúc đó.
          </Note>
        ) : payable && isCheckoutUrl(attempt.checkoutUrl) ? (
          <Note>
            Trả tiền trên trang PayOS rồi quay lại ứng dụng; trạng thái tự cập nhật khi PayOS xác nhận đã nhận tiền.
            Quay lại từ trang PayOS chưa có nghĩa là đã trả.
          </Note>
        ) : payable ? (
          <Note tone="warning">PayOS chưa trả link cho đơn này. Bấm Kiểm tra lại sau ít phút.</Note>
        ) : outcome ? (
          <Note tone={outcome.tone}>{outcome.text}</Note>
        ) : null}
        {query.error && !checking ? <Note tone="danger">{packageErrorMessage(query.error)}</Note> : null}
      </Panel>
    </Screen>
  )
}

const styles = StyleSheet.create({ footer: { gap: 8 } })
