import { useState } from 'react'
import { Alert, Linking, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { PaymentQr } from '@/components/payment/PaymentQr'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, KeyValue, QueryState, StatusText } from '@/components/ui'
import { useCustomerInstallment, useCustomerInstallmentWrite } from '@/hooks/contracts'
import { customerContractService } from '@/lib/api/services'
import type { InstallmentPaymentView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import {
  RECONCILIATION_TEXT,
  installmentName,
  installmentStateMeta,
  isReconciling,
  paidText,
  paymentErrorMessage,
} from '@/lib/payment/display'
import {
  canCancelInstallment,
  cashReceiptUnderReview,
  isCheckoutUrl,
  isVerifiedInstallmentPaid,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Khách trả một khoản của hợp đồng 30/70 trong app (Business V4): khoản 30% sau khi hai bên đã ký, khoản 70% khi đến hạn sau nghiệm
// thu. PayOS mở trang thanh toán như cũ; tiền mặt thì kỹ thuật viên sẽ xác nhận khi nhận tiền (không có phiếu thu, không chờ duyệt).
// "Đã trả" chỉ hiện khi backend báo PAID; quay lại từ trang PayOS chưa phải đã trả

export function CustomerInstallment({ contractId, sequence }: { contractId: string; sequence: 1 | 2 }) {
  const query = useCustomerInstallment(contractId, sequence)
  const view = query.data
  if (!view) return <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
  return <InstallmentBody view={view} checking={query.isFetching} onCheck={() => void query.refetch()} />
}

function InstallmentBody({
  view,
  checking,
  onCheck,
}: {
  view: InstallmentPaymentView
  checking: boolean
  onCheck: () => void
}) {
  const theme = useAppTheme()
  const [error, setError] = useState<string | null>(null)
  const start = useCustomerInstallmentWrite(view.contractId, (method: 'ONLINE' | 'CASH') =>
    customerContractService.startInstallment(view.contractId, view.sequence, method),
  )
  const cancel = useCustomerInstallmentWrite(view.contractId, () =>
    customerContractService.cancelInstallment(view.contractId, view.sequence),
  )
  const busy = start.isPending || cancel.isPending
  const state = installmentStateMeta(view.paymentState)
  const name = installmentName(view)
  const amount = formatMoney(view.amount)
  const attempt = view.current

  async function run(work: () => Promise<unknown>) {
    if (busy) return
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(paymentErrorMessage(e))
    }
  }

  async function openCheckout(url: string) {
    try {
      await Linking.openURL(url)
    } catch {
      setError('Không mở được trang PayOS. Thử lại sau ít phút.')
    }
  }

  return (
    <View style={styles.stack}>
      <View style={styles.row}>
        <Text style={[styles.name, { color: theme.text }]}>
          {name}: {amount}
        </Text>
        <StatusText tone={view.overdue ? 'danger' : state.tone}>{view.overdue ? 'Quá hạn' : state.label}</StatusText>
      </View>
      {view.dueAt && !isVerifiedInstallmentPaid(view) ? (
        <Text style={[styles.meta, { color: view.overdue ? theme.danger : theme.textMuted }]}>
          Hạn trả {formatMoment(view.dueAt)}
        </Text>
      ) : null}

      {isVerifiedInstallmentPaid(view) ? (
        <Callout tone="success" title={`Đã trả ${amount}`}>
          {paidText(view)}
        </Callout>
      ) : view.paymentState === 'AWAITING_PAYMENT' ? (
        <View style={styles.stack}>
          <Button
            label="Trả qua PayOS"
            icon="card-outline"
            loading={start.isPending && start.variables === 'ONLINE'}
            disabled={busy}
            onPress={() => void run(() => start.mutateAsync('ONLINE'))}
          />
          <Button
            label="Trả tiền mặt cho kỹ thuật viên"
            icon="cash-outline"
            variant="secondary"
            loading={start.isPending && start.variables === 'CASH'}
            disabled={busy}
            onPress={() =>
              Alert.alert(
                'Trả tiền mặt?',
                `${name} ${amount}. Kỹ thuật viên sẽ xác nhận thanh toán sau khi nhận tiền mặt.`,
                [
                  { text: 'Đóng', style: 'cancel' },
                  { text: 'Chọn tiền mặt', onPress: () => void run(() => start.mutateAsync('CASH')) },
                ],
              )
            }
          />
        </View>
      ) : view.paymentState === 'ONLINE_IN_PROGRESS' && attempt ? (
        <View style={styles.stack}>
          {isCheckoutUrl(attempt.checkoutUrl) ? (
            <Button
              label="Mở trang thanh toán PayOS"
              icon="open-outline"
              onPress={() => void openCheckout(attempt.checkoutUrl!)}
            />
          ) : (
            <Note tone="warning">PayOS chưa trả link cho lần này. Bấm Kiểm tra lại sau ít phút.</Note>
          )}
          {attempt.qrCode ? (
            <PaymentQr value={attempt.qrCode} label={`Mã QR thanh toán ${formatMoney(attempt.amount)}`} />
          ) : null}
          <View style={styles.facts}>
            <KeyValue label="Mã đơn PayOS" value={String(attempt.orderCode)} />
            <KeyValue label="Hạn thanh toán" value={formatMoment(attempt.expiresAt)} />
          </View>
          <Button
            label={checking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}
            icon="refresh"
            variant="secondary"
            disabled={checking}
            onPress={onCheck}
          />
          <Note>
            Trả trên trang PayOS rồi quay lại ứng dụng; trạng thái tự cập nhật khi PayOS xác nhận đã nhận tiền.
          </Note>
        </View>
      ) : view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? (
        <Note>Bạn chọn trả tiền mặt {amount}. Kỹ thuật viên sẽ xác nhận thanh toán sau khi nhận tiền mặt.</Note>
      ) : attempt && isReconciling(attempt.status) ? (
        <Note tone="warning">{RECONCILIATION_TEXT}</Note>
      ) : (
        <Note>Khoản này chưa trả được lúc này.</Note>
      )}

      {canCancelInstallment(view) ? (
        cashReceiptUnderReview(view) ? (
          <Note>Khoản này có phiếu thu tiền mặt gửi từ trước nên chưa đổi cách trả được.</Note>
        ) : (
          <Button
            label={view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? 'Đổi cách trả' : 'Huỷ để đổi cách trả'}
            icon="close-circle-outline"
            variant="quiet"
            compact
            loading={cancel.isPending}
            disabled={busy}
            onPress={() => void run(() => cancel.mutateAsync(undefined))}
          />
        )
      ) : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  name: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  facts: { gap: 4 },
})
