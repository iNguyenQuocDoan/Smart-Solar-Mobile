import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button, StatusText } from '@/components/ui'
import type { ContractWarrantyItemView, ContractWarrantyScheduleView } from '@/lib/api/businessV3'
import {
  durationText,
  faultsText,
  isPolicyMissing,
  policyText,
  providerText,
  remediesText,
  scheduleState,
  warrantyGroups,
  warrantyTypeLabel,
} from '@/lib/contract/warranty'
import { productTypeLabel } from '@/lib/product'
import { useAppTheme } from '@/theme/theme'

// Cam kết bảo hành chụp vào hợp đồng, gom theo loại (hãng, gia hạn, thi công, phần sửa…), từng thiết bị và phần thi công. Thiếu chính
// sách (INCOMPLETE, kèm dòng thiếu), hợp đồng chưa ghi (NOT_RECORDED) và đã ghi đủ (COMPLETE) là ba tình trạng khác nhau, không suy ra
// quyền lợi từ cái nào. Điều khoản dài (phạm vi, điều kiện, lỗi được bảo hành…) nằm sau nút Xem chi tiết để danh sách gọn

export function WarrantySchedule({ schedule }: { schedule: ContractWarrantyScheduleView }) {
  const theme = useAppTheme()
  const state = scheduleState(schedule)
  return (
    <View style={styles.stack}>
      <StatusText tone={state.tone}>{state.text}</StatusText>
      {warrantyGroups(schedule.items).map((group) => (
        <View key={group.category} style={styles.stack}>
          <Text style={[styles.groupTitle, { color: theme.textMuted }]} accessibilityRole="header">
            {group.label} ({group.items.length})
          </Text>
          {group.items.map((item) => (
            <WarrantyItem key={item.warrantyItemId} item={item} />
          ))}
        </View>
      ))}
    </View>
  )
}

function WarrantyItem({ item }: { item: ContractWarrantyItemView }) {
  const theme = useAppTheme()
  const [open, setOpen] = useState(false)
  const missing = isPolicyMissing(item)
  const identity = [item.manufacturer, item.model].filter(Boolean).join(' ')
  const codes = [item.sku ? `Mã hàng ${item.sku}` : null, item.lineNumber != null ? `dòng ${item.lineNumber}` : null]
    .filter(Boolean)
    .join(', ')
  const title = `${item.name}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`
  const summary = `${warrantyTypeLabel(item.category)}${missing ? '' : `, ${providerText(item)}, ${durationText(item)}`}`
  const details = [
    ['Loại thiết bị', item.productType ? productTypeLabel(item.productType) : null],
    ['Bên bảo hành', missing ? null : providerText(item)],
    ['Thời hạn', missing ? null : durationText(item)],
    ['Chính sách', policyText(item)],
    ['Phạm vi', remediesText(item.remedyScope)],
    ['Điều kiện', item.conditions],
    ['Không bảo hành', item.exclusions],
    ['Cần có khi yêu cầu', item.requiredEvidence],
    ['Lỗi được bảo hành', faultsText(item.coveredFaults)],
    ['Lỗi loại trừ', faultsText(item.excludedFaults)],
    ['Nguồn chính sách', item.sourceReference],
  ].filter(([, text]) => text)
  return (
    <View style={[styles.item, { borderTopColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>{title}</Text>
      {identity ? <Text style={[styles.meta, { color: theme.textMuted }]}>{identity}</Text> : null}
      {codes ? <Text style={[styles.meta, { color: theme.textMuted }]}>{codes}</Text> : null}
      <Text style={[styles.body, { color: theme.text }]}>{summary}</Text>
      {missing ? <StatusText tone="danger">Chưa có chính sách bảo hành</StatusText> : null}
      {details.length > 0 ? (
        <>
          <Button
            label="Xem chi tiết"
            icon="document-text-outline"
            variant="quiet"
            compact
            hint={`Điều khoản bảo hành của ${item.name}`}
            onPress={() => setOpen(true)}
          />
          <BottomSheet
            visible={open}
            title={title}
            onClose={() => setOpen(false)}
            footer={
              <View style={styles.flex}>
                <Button label="Đóng" variant="secondary" onPress={() => setOpen(false)} />
              </View>
            }
          >
            <View style={styles.group}>
              {identity ? <Text style={[styles.meta, { color: theme.textMuted }]}>{identity}</Text> : null}
              {codes ? <Text style={[styles.meta, { color: theme.textMuted }]}>{codes}</Text> : null}
              <Text style={[styles.body, { color: theme.text }]}>{warrantyTypeLabel(item.category)}</Text>
              {missing ? <StatusText tone="danger">Chưa có chính sách bảo hành</StatusText> : null}
            </View>
            {details.map(([label, text]) => (
              <View key={label} style={styles.group}>
                <Text style={[styles.label, { color: theme.textMuted }]}>{label}</Text>
                <Text style={[styles.body, { color: theme.text }]}>{text}</Text>
              </View>
            ))}
          </BottomSheet>
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 2 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  groupTitle: { fontSize: 13, lineHeight: 18, fontWeight: '700', textTransform: 'uppercase', marginTop: 4 },
  group: { gap: 2 },
  flex: { flex: 1 },
})
