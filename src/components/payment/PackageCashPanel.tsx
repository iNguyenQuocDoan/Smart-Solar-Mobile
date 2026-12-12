import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CashConfirmSheet } from '@/components/payment/CashConfirmSheet'
import { CashPanel } from '@/components/payment/CollectPayment'
import { Button, KeyValue, Panel, SectionTitle } from '@/components/ui'
import { useConfirmPackageCash, usePackagePayments } from '@/hooks/techJob'
import { ApiError } from '@/lib/api/client'
import { techPackagePaymentService } from '@/lib/api/services'
import type { PackagePaymentView } from '@/lib/api/types'
import { formatMoney } from '@/lib/format'
import { bundledKindLabel } from '@/lib/packages/display'
import { paymentErrorMessage } from '@/lib/payment/display'
import { canConfirmCash, legacyOpenReceipt } from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Gói (bảo vệ thiên tai…) khách mua riêng và chọn trả tiền mặt cho kỹ thuật viên của công trình (Business V4): kỹ thuật viên nhận đủ
// tiền rồi xác nhận bằng một lệnh, gói được kích hoạt ngay. Không có đơn chờ thì không hiện gì; kỹ thuật viên không phụ trách công
// trình (404 / 403) cũng không hiện. Phiếu thu gửi từ trước V4 chỉ để xem

const cashView = (o: PackagePaymentView) => ({
  paymentState: o.paymentState,
  current: o.payment,
  currentCashReceipt: o.currentCashReceipt,
  cashReceipts: o.cashReceipts ?? [],
})

const packagesText = (o: PackagePaymentView) => o.packages.map((p) => p.packageName).join(', ') || 'Gói dịch vụ'

export function PackageCashPanel({ projectId }: { projectId: string }) {
  const theme = useAppTheme()
  const list = usePackagePayments(projectId)
  const confirm = useConfirmPackageCash(projectId)
  const [target, setTarget] = useState<PackagePaymentView | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const orders = list.data ?? []
  const hidden = list.error instanceof ApiError && (list.error.status === 404 || list.error.status === 403)

  if (hidden || list.isPending || (orders.length === 0 && !notice && !list.error)) return null

  return (
    <Panel>
      <SectionTitle detail={orders.length > 0 ? `${orders.length} đơn` : undefined}>
        Gói khách trả tiền mặt
      </SectionTitle>
      {notice ? <Note tone="success">{notice}</Note> : null}
      {list.error ? (
        <>
          <Note tone="danger">{paymentErrorMessage(list.error)}</Note>
          <Button label="Thử lại" variant="secondary" compact onPress={() => void list.refetch()} />
        </>
      ) : null}
      {orders.map((order) => (
        <View key={order.paymentAttemptId} style={[styles.order, { borderTopColor: theme.border }]}>
          {order.packages.map((p) => (
            <View key={p.subscriptionId} style={styles.line}>
              <Text style={[styles.body, styles.fill, { color: theme.text }]}>
                {p.packageName}
                <Text style={{ color: theme.textMuted }}>
                  {` · ${bundledKindLabel(p.kind)}${p.coveredUnits ? `, ${p.coveredUnits} tấm pin` : ''}`}
                </Text>
              </Text>
              <Text style={[styles.body, styles.tabular, { color: theme.text }]}>{formatMoney(p.price)}</Text>
            </View>
          ))}
          <KeyValue label="Mã đơn" value={String(order.payment.orderCode)} />
          <CashPanel
            amount={order.amount}
            legacyReceipt={legacyOpenReceipt(cashView(order))}
            evidenceUrl={(receiptId) =>
              techPackagePaymentService.receiptEvidenceUrl(projectId, order.paymentAttemptId, receiptId)
            }
            canConfirm={canConfirmCash(cashView(order))}
            onConfirm={() => {
              setNotice(null)
              setTarget(order)
            }}
          />
        </View>
      ))}
      {target ? (
        <CashConfirmSheet
          target={{
            paymentAttemptId: target.paymentAttemptId,
            amount: target.amount,
            legacyReceipt: legacyOpenReceipt(cashView(target)),
          }}
          facts={[
            { label: 'Gói', value: packagesText(target) },
            { label: 'Mã đơn', value: String(target.payment.orderCode) },
          ]}
          confirm={(body) => confirm.mutateAsync({ attemptId: target.paymentAttemptId, body })}
          reload={async () => {
            const view = await techPackagePaymentService.get(projectId, target.paymentAttemptId)
            void list.refetch()
            return view.paymentState === 'PAID'
          }}
          onClose={() => setTarget(null)}
          onConfirmed={(message) => {
            setTarget(null)
            setNotice(`${message} Gói của khách được kích hoạt.`)
          }}
        />
      ) : null}
    </Panel>
  )
}

const styles = StyleSheet.create({
  order: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 6 },
  line: { flexDirection: 'row', gap: 12, alignItems: 'baseline' },
  fill: { flex: 1 },
  body: { fontSize: 15, lineHeight: 22 },
  tabular: { fontVariant: ['tabular-nums'] },
})
