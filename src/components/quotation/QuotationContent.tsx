import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { QuotationLineView, QuotationView } from '@/lib/api/types'
import { termsBlocks } from '@/lib/contract/content'
import {
  bundledKindLabel,
  formatPercent,
  formatQuantity,
  formatQuotationMoney as money,
  lineDescription,
  lineIdentity,
  PACKAGE_TAX_NOTE,
  packageBenefitText,
} from '@/lib/quotation/display'
import {
  hasServicePackages,
  packageOfKind,
  packagesInKindOrder,
  quotationAmounts,
  quotationPackages,
} from '@/lib/quotation/rules'
import type { Tone } from '@/lib/status'
import { useAppTheme, type AppTheme } from '@/theme/theme'

// Các khối chỉ để xem của một báo giá lắp đặt: dòng hàng, gói đi kèm, bảng tổng, điều khoản. Giỏ nháp, bản đã chốt và màn trình
// bày cho khách dùng chung. Như QuotationContent.tsx, BundledPackagesSection.tsx, QuotationPricingSummary.tsx của web

const toneColor = (theme: AppTheme, tone: Tone) =>
  tone === 'danger'
    ? theme.danger
    : tone === 'warning'
      ? theme.warning
      : tone === 'success'
        ? theme.success
        : tone === 'info'
          ? theme.info
          : theme.textMuted

/** Khối thông báo có vạch màu bên trái: tiêu đề đậm, nội dung, nút (nếu có) */
export function Callout({ tone, title, children }: { tone: Tone; title: string; children?: ReactNode }) {
  const theme = useAppTheme()
  return (
    <View style={[styles.callout, { borderLeftColor: toneColor(theme, tone) }]}>
      <Text style={[styles.calloutTitle, { color: theme.text }]}>{title}</Text>
      {typeof children === 'string' ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>{children}</Text>
      ) : (
        children
      )}
    </View>
  )
}

/**
 * Dòng hàng của báo giá. `actions` thêm nút cho giỏ nháp; `flaggedLineIds` ghi đỏ dòng backend không định giá được lúc chốt.
 * `large` cho màn trình bày để khách đọc
 */
export function QuotationLines({
  quotation,
  actions,
  flaggedLineIds = [],
  large = false,
}: {
  quotation: QuotationView
  actions?: (line: QuotationLineView) => ReactNode
  flaggedLineIds?: string[]
  large?: boolean
}) {
  const theme = useAppTheme()
  return (
    <View>
      {quotation.lines.map((line, i) => {
        const identity = lineIdentity(line)
        const description = lineDescription(line)
        return (
          <View
            key={line.lineId}
            style={[styles.line, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}
            accessible={!actions}
            accessibilityLabel={
              actions
                ? undefined
                : `${line.name}, ${formatQuantity(line.quantity)} ${line.unit}, thành tiền ${money(line.lineTotal)}`
            }
          >
            <View style={styles.lineTop}>
              <Text style={[styles.lineName, large && styles.lineNameLarge, { color: theme.text }]}>
                {line.lineNumber}. {line.name}
              </Text>
              <Text style={[styles.lineTotal, large && styles.lineNameLarge, { color: theme.text }]}>
                {money(line.lineTotal)}
              </Text>
            </View>
            {identity ? <Text style={[styles.meta, { color: theme.textMuted }]}>{identity}</Text> : null}
            <Text style={[styles.meta, styles.tabular, { color: theme.textMuted }]}>
              {formatQuantity(line.quantity)} {line.unit} × {money(line.unitPrice)}
            </Text>
            {description ? <Text style={[styles.meta, { color: theme.textMuted }]}>{description}</Text> : null}
            {flaggedLineIds.includes(line.lineId) ? (
              <Text style={[styles.meta, styles.strong, { color: theme.danger }]}>
                Chưa định giá được: bỏ dòng này hoặc nhờ quản trị cập nhật giá.
              </Text>
            ) : null}
            {actions ? <View style={styles.lineActions}>{actions(line)}</View> : null}
          </View>
        )
      })}
    </View>
  )
}

/** Gói đi kèm đã gắn, chỉ xem: tên, số tấm pin × đơn giá, thành tiền, quyền lợi */
export function QuotationPackages({ quotation, large = false }: { quotation: QuotationView; large?: boolean }) {
  const theme = useAppTheme()
  const packages = packagesInKindOrder(quotationPackages(quotation))
  if (packages.length === 0) return null
  return (
    <View style={styles.block}>
      <Text style={[styles.heading, { color: theme.text }]}>Gói dịch vụ đi kèm</Text>
      {packages.map((p) => (
        <View key={p.kind} style={styles.packageRow}>
          <View style={styles.lineTop}>
            <Text style={[styles.lineName, large && styles.lineNameLarge, { color: theme.text }]}>{p.packageName}</Text>
            <Text style={[styles.lineTotal, large && styles.lineNameLarge, { color: theme.text }]}>
              {money(p.totalAmount)}
            </Text>
          </View>
          <Text style={[styles.meta, { color: theme.textMuted }]}>{bundledKindLabel(p.kind)}</Text>
          <Text style={[styles.meta, styles.tabular, { color: theme.textMuted }]}>
            {p.quantity.toLocaleString('vi-VN')} tấm pin × {money(p.unitPrice)}
          </Text>
          <Text style={[styles.meta, { color: theme.textMuted }]}>{packageBenefitText(p)}</Text>
        </View>
      ))}
    </View>
  )
}

function TotalRow({
  label,
  value,
  strong,
  large,
}: {
  label: string
  value: string
  strong?: boolean
  large?: boolean
}) {
  const theme = useAppTheme()
  return (
    <View
      style={[styles.totalRow, strong && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={[strong ? styles.totalStrongLabel : styles.body, { color: strong ? theme.text : theme.textMuted }]}>
        {label}
      </Text>
      <Text
        style={[
          strong ? styles.totalStrongValue : styles.body,
          strong && large && styles.totalLarge,
          styles.tabular,
          { color: theme.text },
        ]}
      >
        {value}
      </Text>
    </View>
  )
}

/**
 * Bảng tổng, đúng số backend trả (không cộng lại ở máy). Có gói đi kèm thì tách chi phí lắp đặt (dòng hàng + thuế báo giá) khỏi
 * gói (giá danh mục, không cộng thuế báo giá) rồi ghi tổng giá trị báo giá
 */
export function PricingSummary({ quotation: q, large = false }: { quotation: QuotationView; large?: boolean }) {
  const theme = useAppTheme()
  const cart = q.origin === 'TECHNICIAN'
  const installationRows = (
    <>
      <TotalRow label={cart ? 'Thiết bị, vật tư và dịch vụ' : 'Thiết bị, vật tư'} value={money(q.equipmentSubtotal)} />
      {!cart || q.laborCost > 0 ? <TotalRow label="Nhân công lắp đặt" value={money(q.laborCost)} /> : null}
      {!cart || q.transportCost > 0 ? <TotalRow label="Vận chuyển" value={money(q.transportCost)} /> : null}
      {q.otherServiceCost > 0 ? <TotalRow label="Dịch vụ khác" value={money(q.otherServiceCost)} /> : null}
      {q.discountAmount > 0 ? <TotalRow label="Giảm giá" value={`−${money(q.discountAmount)}`} /> : null}
      <TotalRow label={`Thuế VAT ${formatPercent(q.taxRatePercent)}`} value={money(q.taxAmount)} />
    </>
  )

  if (!hasServicePackages(q))
    return (
      <View>
        {installationRows}
        <TotalRow label="Tổng cộng" value={money(q.totalAmount)} strong large={large} />
      </View>
    )

  const a = quotationAmounts(q)
  return (
    <View style={styles.block}>
      <View>
        <Text style={[styles.heading, { color: theme.text }]}>Chi phí lắp đặt</Text>
        {installationRows}
        <TotalRow label="Tổng chi phí lắp đặt" value={money(a.installation)} strong />
      </View>
      <View>
        <Text style={[styles.heading, { color: theme.text }]}>Gói dịch vụ đi kèm</Text>
        {packageOfKind(q, 'MAINTENANCE') ? <TotalRow label="Gói bảo trì" value={money(a.maintenance)} /> : null}
        {packageOfKind(q, 'DISASTER_PROTECTION') ? (
          <TotalRow label="Gói bảo vệ thiên tai" value={money(a.disaster)} />
        ) : null}
        <TotalRow label="Tổng chi phí gói dịch vụ" value={money(a.packages)} strong />
        <Text style={[styles.meta, { color: theme.textMuted }]}>{PACKAGE_TAX_NOTE}</Text>
      </View>
      <TotalRow label="Tổng giá trị báo giá" value={money(a.grand)} strong large={large} />
    </View>
  )
}

/** Điều khoản và ghi chú gửi khách; không có thì không hiện */
export function QuotationTerms({ quotation }: { quotation: QuotationView }) {
  const theme = useAppTheme()
  if (!quotation.terms && !quotation.notes) return null
  return (
    <View style={styles.block}>
      {quotation.terms ? (
        <View style={styles.termBlock}>
          <Text style={[styles.heading, { color: theme.text }]}>Điều khoản</Text>
          {/* Không giới hạn độ dài (9a1b0f6): chia theo dòng để văn bản 20.000+ ký tự vẫn hiện đủ trên Android */}
          {termsBlocks(quotation.terms).map((b, i) => (
            <Text
              key={i}
              style={[b.heading ? styles.heading : styles.body, { color: b.heading ? theme.text : theme.textMuted }]}
            >
              {b.text}
            </Text>
          ))}
        </View>
      ) : null}
      {quotation.notes ? (
        <View style={styles.termBlock}>
          <Text style={[styles.heading, { color: theme.text }]}>Ghi chú</Text>
          <Text style={[styles.body, { color: theme.textMuted }]}>{quotation.notes}</Text>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  callout: { borderLeftWidth: 3, paddingLeft: 10, gap: 6 },
  calloutTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  block: { gap: 10 },
  heading: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  tabular: { fontVariant: ['tabular-nums'] },
  line: { paddingVertical: 10, gap: 2 },
  lineTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  lineName: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  lineNameLarge: { fontSize: 17, lineHeight: 24 },
  lineTotal: { fontSize: 15, lineHeight: 21, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'right' },
  lineActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  packageRow: { gap: 2 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 16,
    paddingVertical: 3,
  },
  totalStrongLabel: { fontSize: 15, lineHeight: 22, fontWeight: '700', paddingTop: 4 },
  totalStrongValue: { fontSize: 17, lineHeight: 24, fontWeight: '700', paddingTop: 4 },
  totalLarge: { fontSize: 22, lineHeight: 28 },
  termBlock: { gap: 4 },
})
