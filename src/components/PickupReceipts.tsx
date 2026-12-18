import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { KeyValue, ListRow, StatusText } from '@/components/ui'
import type { PickupItem, PickupReceipt, ReplacementPurchaseFact } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { destinationLabel, pickupItemState, receiptStatus } from '@/lib/pickup'
import {
  purchaseAppointmentStatus,
  purchaseContractStatus,
  purchaseQuotationStatus,
  purchaseSurveyStatus,
} from '@/lib/replacementPurchase'
import { useAppTheme } from '@/theme/theme'

// Phiếu nhận thiết bị mang đi sửa, mới nhất trước. Khách và kỹ thuật viên gắn nút của mình vào phiếu và từng thiết bị

/**
 * Lần khách mua thiết bị mới thay cho thiết bị này: hợp đồng mới (B) riêng, thanh toán và bảo hành riêng. Hợp đồng gốc và thiết bị cũ
 * không đổi. Ô chưa tới bước thì không hiện
 */
export function ReplacementPurchaseInfo({
  purchase,
  action,
}: {
  purchase: ReplacementPurchaseFact
  action?: ReactNode
}) {
  const theme = useAppTheme()
  const survey = purchaseSurveyStatus(purchase.surveyRequestStatus)
  const appointment = purchaseAppointmentStatus(purchase.appointmentStatus)
  const quotation = purchaseQuotationStatus(purchase.quotationStatus)
  const contract = purchaseContractStatus(purchase.contractStatus)
  return (
    <View style={[styles.purchase, { borderTopColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>Thông tin mua thiết bị thay thế</Text>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Thiết bị mới thuộc hợp đồng mới, thanh toán và bảo hành riêng. Hợp đồng gốc và thiết bị cũ giữ nguyên.
      </Text>
      {!purchase.pickupItemId ? <KeyValue label="Nguồn" value="Mở tại công trình, không có phiếu nhận" /> : null}
      <KeyValue label="Khảo sát" value={<StatusText tone={survey.tone}>{survey.label}</StatusText>} />
      {appointment ? <KeyValue label="Lịch khảo sát" value={appointment} /> : null}
      {quotation ? <KeyValue label="Báo giá" value={quotation} /> : null}
      {purchase.contractNumber ? <KeyValue label="Hợp đồng mới" value={purchase.contractNumber} /> : null}
      {contract ? <KeyValue label="Trạng thái hợp đồng mới" value={contract} /> : null}
      <KeyValue label="Bắt đầu lúc" value={formatMoment(purchase.openedAt)} />
      {action}
    </View>
  )
}

export function PickupReceipts({
  receipts,
  receiptActions,
  itemActions,
  purchaseAction,
}: {
  receipts: PickupReceipt[]
  receiptActions?: (receipt: PickupReceipt) => ReactNode
  itemActions?: (receipt: PickupReceipt, item: PickupItem) => ReactNode
  /** Nút mở chi tiết của lần mua thay thế mà người xem được phép xem */
  purchaseAction?: (purchase: ReplacementPurchaseFact) => ReactNode
}) {
  const theme = useAppTheme()
  const list = [...receipts].reverse()
  return (
    <View>
      {list.map((r, index) => {
        const status = receiptStatus(r.status)
        return (
          <ListRow key={r.receiptId} last={index === list.length - 1} style={styles.receipt}>
            <View style={styles.head}>
              <Text style={[styles.title, { color: theme.text }]}>Phiếu {r.receiptNumber}</Text>
              <StatusText tone={status.tone}>{status.label}</StatusText>
            </View>
            <KeyValue label="Nơi sửa" value={`${destinationLabel(r.destinationType)}: ${r.destinationName}`} />
            <KeyValue label="Ngày mang đi" value={formatMoment(r.pickedUpAt)} />
            {r.technicianName ? <KeyValue label="Kỹ thuật viên" value={r.technicianName} /> : null}
            {r.expectedReturnAt ? <KeyValue label="Dự kiến trả" value={formatMoment(r.expectedReturnAt)} /> : null}
            {r.customerAcknowledgedAt ? (
              <KeyValue label="Khách xác nhận lúc" value={formatMoment(r.customerAcknowledgedAt)} />
            ) : null}
            {r.notes ? <KeyValue label="Ghi chú" value={r.notes} /> : null}
            {r.cancellationReason ? <KeyValue label="Lý do rút phiếu" value={r.cancellationReason} /> : null}
            {r.items.map((item) => {
              const state = pickupItemState(item, r)
              return (
                <View key={item.pickupItemId} style={[styles.item, { borderColor: theme.border }]}>
                  <Text style={[styles.name, { color: theme.text }]}>
                    {item.manufacturer} {item.model}, serial {item.originalSerialNumber}
                  </Text>
                  <StatusText tone={state.tone}>{state.label}</StatusText>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>
                    Tình trạng bên ngoài: {item.physicalCondition}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>Lỗi: {item.reportedFault}</Text>
                  {item.receivedBackAt && item.status === 'UNDER_REPAIR' ? (
                    <Text style={[styles.meta, { color: theme.textMuted }]}>
                      Đã về Smart Solar lúc {formatMoment(item.receivedBackAt)}
                    </Text>
                  ) : null}
                  {item.progressNote ? (
                    <Text style={[styles.meta, { color: theme.textMuted }]}>Smart Solar ghi: {item.progressNote}</Text>
                  ) : null}
                  {item.replacement ? (
                    <Text style={[styles.meta, { color: theme.text }]}>
                      Thiết bị thay thế: {item.replacement.manufacturer} {item.replacement.model}, serial{' '}
                      {item.replacement.serialNumber}
                      {item.replacement.specifications ? `, ${item.replacement.specifications}` : ''}
                      {item.replacement.reason ? `. Lý do: ${item.replacement.reason}` : ''}
                    </Text>
                  ) : null}
                  {item.reinstalledAt ? (
                    <Text style={[styles.meta, { color: theme.textMuted }]}>
                      {item.repairOutcome === 'NOT_REPAIRED' ? 'Trả lại lúc' : 'Lắp lại lúc'}{' '}
                      {formatMoment(item.reinstalledAt)}, serial {item.returnedSerialNumber}
                    </Text>
                  ) : null}
                  {item.replacementPurchase ? (
                    <ReplacementPurchaseInfo
                      purchase={item.replacementPurchase}
                      action={purchaseAction?.(item.replacementPurchase)}
                    />
                  ) : null}
                  {itemActions?.(r, item)}
                </View>
              )
            })}
            {receiptActions?.(r)}
          </ListRow>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  receipt: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  item: { gap: 2, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, padding: 8 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  purchase: { gap: 2, marginTop: 6, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth },
})
