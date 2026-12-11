import { StyleSheet, Text, View } from 'react-native'
import { StatusText } from '@/components/ui'
import type { ContractWarrantyItemView, ContractWarrantyScheduleView } from '@/lib/api/businessV3'
import {
  durationText,
  isPolicyMissing,
  providerText,
  remediesText,
  scheduleState,
  warrantyTypeLabel,
} from '@/lib/contract/warranty'
import { useAppTheme } from '@/theme/theme'

// Cam kết bảo hành chụp vào hợp đồng, từng thiết bị và phần thi công. Thiếu chính sách, hợp đồng chưa ghi và đã ghi đủ là ba tình
// trạng khác nhau, không suy ra quyền lợi từ cái nào

export function WarrantySchedule({ schedule }: { schedule: ContractWarrantyScheduleView }) {
  const state = scheduleState(schedule)
  return (
    <View style={styles.stack}>
      <StatusText tone={state.tone}>{state.text}</StatusText>
      {schedule.items.map((item) => (
        <WarrantyItem key={item.warrantyItemId} item={item} />
      ))}
    </View>
  )
}

function WarrantyItem({ item }: { item: ContractWarrantyItemView }) {
  const theme = useAppTheme()
  const missing = isPolicyMissing(item)
  const identity = [item.manufacturer, item.model].filter(Boolean).join(' ')
  const details = [
    ['Phạm vi', remediesText(item.remedyScope)],
    ['Điều kiện', item.conditions],
    ['Không bảo hành', item.exclusions],
    ['Cần có khi yêu cầu', item.requiredEvidence],
    ['Lỗi được bảo hành', item.coveredFaults.map((f) => f.name).join(', ')],
    ['Lỗi loại trừ', item.excludedFaults.map((f) => f.name).join(', ')],
    ['Nguồn chính sách', item.sourceReference],
  ].filter(([, text]) => text)
  return (
    <View style={[styles.item, { borderTopColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>
        {item.name}
        {item.quantity > 1 ? ` × ${item.quantity}` : ''}
      </Text>
      {identity ? <Text style={[styles.meta, { color: theme.textMuted }]}>{identity}</Text> : null}
      <Text style={[styles.body, { color: theme.text }]}>
        {warrantyTypeLabel(item.category)}
        {missing ? '' : `, ${providerText(item)}, ${durationText(item)}`}
      </Text>
      {missing ? <StatusText tone="danger">Chưa có chính sách bảo hành</StatusText> : null}
      {details.map(([label, text]) => (
        <Text key={label} style={[styles.meta, { color: theme.textMuted }]}>
          {label}: {text}
        </Text>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 2 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
})
