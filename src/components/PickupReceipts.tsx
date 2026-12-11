import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { KeyValue, ListRow, StatusText } from '@/components/ui'
import type { PickupItem, PickupReceipt } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { destinationLabel, pickupItemState, receiptStatus } from '@/lib/pickup'
import { useAppTheme } from '@/theme/theme'

// Phiếu nhận thiết bị mang đi sửa, mới nhất trước. Khách và kỹ thuật viên gắn nút của mình vào phiếu và từng thiết bị

export function PickupReceipts({
  receipts,
  receiptActions,
  itemActions,
}: {
  receipts: PickupReceipt[]
  receiptActions?: (receipt: PickupReceipt) => ReactNode
  itemActions?: (receipt: PickupReceipt, item: PickupItem) => ReactNode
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
})
