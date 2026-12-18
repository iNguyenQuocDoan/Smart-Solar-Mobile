import { Text, View } from 'react-native'
import { visitStyles as styles } from '@/components/visit/styles'
import type { ServiceQuotationView } from '@/lib/api/businessV3'
import { remediesText } from '@/lib/contract/warranty'
import { formatMoment, formatMoney } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Từng khoản của một báo giá sửa chữa, đúng như backend đã chụp lúc gửi. Kỹ thuật viên và khách xem cùng một bản. Bản cũ có thể có linh
// kiện tự ghi (CUSTOM / PARTS) hoặc tiền linh kiện ghi tổng: chỉ để đọc, lập lại báo giá không chép lại các khoản này

/** Khoản linh kiện tự ghi của bản cũ (9bff5a9 không còn nhận) */
const legacyCustomPart = (c: { source?: string; kind: string }) => c.source === 'CUSTOM' && c.kind === 'PARTS'

function Row({ label, amount, strong }: { label: string; amount: string; strong?: boolean }) {
  const theme = useAppTheme()
  return (
    <View style={styles.head}>
      <Text style={[strong ? styles.name : styles.meta, styles.flex, { color: strong ? theme.text : theme.textMuted }]}>
        {label}
      </Text>
      <Text style={[strong ? styles.amount : styles.meta, { color: theme.text }]}>{amount}</Text>
    </View>
  )
}

export function RepairQuotationLines({ quotation: q }: { quotation: ServiceQuotationView }) {
  const theme = useAppTheme()
  return (
    <View style={styles.form}>
      {q.lines.map((line, i) => {
        const covered = remediesText(line.coveredRemedies)
        return (
          <View key={line.itemId ?? i}>
            <Text style={[styles.name, { color: theme.text }]}>{line.description}</Text>
            {line.components?.length ? (
              line.components.map((c, j) => (
                <Row
                  key={j}
                  label={`${c.name}, ${c.quantity} x ${formatMoney(c.unitPrice)}${legacyCustomPart(c) ? ' (linh kiện tự ghi, bản cũ)' : ''}`}
                  amount={formatMoney(c.amount)}
                />
              ))
            ) : (
              <>
                {line.partsAmount ? <Row label="Linh kiện, thiết bị" amount={formatMoney(line.partsAmount)} /> : null}
                {line.laborAmount ? <Row label="Nhân công" amount={formatMoney(line.laborAmount)} /> : null}
                {line.transportAmount ? <Row label="Vận chuyển" amount={formatMoney(line.transportAmount)} /> : null}
              </>
            )}
            {covered ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>Bảo hành chịu, không tính tiền: {covered}</Text>
            ) : null}
          </View>
        )
      })}
      <Row label="Tổng" amount={formatMoney(q.totalAmount)} />
      {q.disasterSupportAmount > 0 ? (
        <Row label="Gói bảo vệ thiên tai hỗ trợ" amount={`-${formatMoney(q.disasterSupportAmount)}`} />
      ) : null}
      <Row label="Khách trả" amount={formatMoney(q.customerAmount)} strong />
      {q.note ? <Text style={[styles.meta, { color: theme.textMuted }]}>Ghi chú: {q.note}</Text> : null}
      {q.status === 'ISSUED' ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Có hiệu lực đến {formatMoment(q.expiresAt)}</Text>
      ) : null}
    </View>
  )
}
