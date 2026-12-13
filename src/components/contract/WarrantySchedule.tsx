import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button, StatusText } from '@/components/ui'
import type { ContractWarrantyItemView, ContractWarrantyScheduleView } from '@/lib/api/businessV3'
import {
  durationText,
  isPolicyMissing,
  providerText,
  replacementRows,
  scheduleState,
  warrantyGroups,
  warrantyRows,
  warrantyTypeLabel,
} from '@/lib/contract/warranty'
import { productTypeLabel } from '@/lib/product'
import { useAppTheme } from '@/theme/theme'

// Cam kết bảo hành chụp vào hợp đồng, gom theo loại (hãng, gia hạn, thi công, phần sửa…), từng thiết bị và phần thi công. Thiếu chính
// sách (INCOMPLETE, kèm dòng thiếu), hợp đồng chưa ghi (NOT_RECORDED) và đã ghi đủ (COMPLETE) là ba tình trạng khác nhau, không suy ra
// quyền lợi từ cái nào. Điều khoản dài nằm sau nút Xem chi tiết: "Chính sách bảo hành" (năm dòng) và, với thiết bị của hãng,
// "Chính sách đổi mới miễn phí" theo bản chụp trong hợp đồng (backend 97b8329 §11.2). Không in mã lỗi, mã / phiên bản chính sách hay
// nguồn chính sách (nội bộ)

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
  const title = `${item.name}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`
  const summary = `${warrantyTypeLabel(item.category)}${missing ? '' : `, ${providerText(item)}, ${durationText(item)}`}`
  const device = [
    { label: 'Loại thiết bị', value: item.productType ? productTypeLabel(item.productType) : null },
    { label: 'Đơn vị bảo hành', value: missing ? null : providerText(item) },
  ].filter((r): r is { label: string; value: string } => Boolean(r.value))
  const warranty = missing ? [] : warrantyRows(item)
  const replacement = missing ? [] : replacementRows(item)
  const sections = [
    { title: null, rows: device },
    { title: 'Chính sách bảo hành', rows: warranty },
    { title: 'Chính sách đổi mới miễn phí', rows: replacement },
  ].filter((section) => section.rows.length > 0)
  const details = warranty.length + replacement.length > 0 ? sections : []
  return (
    <View style={[styles.item, { borderTopColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>{title}</Text>
      {identity ? <Text style={[styles.meta, { color: theme.textMuted }]}>{identity}</Text> : null}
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
              <Text style={[styles.body, { color: theme.text }]}>{warrantyTypeLabel(item.category)}</Text>
              {missing ? <StatusText tone="danger">Chưa có chính sách bảo hành</StatusText> : null}
            </View>
            {details.map((section) => (
              <View key={section.title ?? 'device'} style={styles.section}>
                {section.title ? (
                  <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                    {section.title}
                  </Text>
                ) : null}
                {section.rows.map((row) => (
                  <View key={row.label} style={styles.group}>
                    <Text style={[styles.label, { color: theme.textMuted }]}>{row.label}</Text>
                    <Text style={[styles.body, { color: theme.text }]}>{row.value}</Text>
                  </View>
                ))}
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
  section: { gap: 6 },
  sectionTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', marginTop: 4 },
  flex: { flex: 1 },
})
