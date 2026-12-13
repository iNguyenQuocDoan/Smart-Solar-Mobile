import { StyleSheet, Text, View } from 'react-native'
import { WarrantySchedule } from '@/components/contract/WarrantySchedule'
import { KeyValue, Panel, SectionTitle } from '@/components/ui'
import {
  customerRows,
  paymentKindLabel,
  paymentTiming,
  pricingOf,
  termsBlocks,
  type ContractContentData,
} from '@/lib/contract/content'
import { formatMoment, formatMoney } from '@/lib/format'
import { feasibilityLabel, roofConditionLabel, suitabilityLabel } from '@/lib/onsiteSurvey/display'
import { formatDurationMonths, formatPercent, formatQuantity } from '@/lib/quotation/display'
import { useAppTheme } from '@/theme/theme'

// Toàn bộ nội dung hợp đồng: khách đọc trước khi ký, kỹ thuật viên kiểm trước khi hoàn tất. Mọi chữ và số là của backend

type Row = [label: string, value: string | null | undefined | false]

function Rows({ rows }: { rows: Row[] }) {
  return rows.map(([label, value]) => (value ? <KeyValue key={label} label={label} value={value} /> : null))
}

const number = (value: number | null | undefined, unit: string) =>
  value == null ? null : `${formatQuantity(value)} ${unit}`
const money = (value: number | null | undefined) => (value ? formatMoney(value) : null)

export function ContractContent({ content: c }: { content: ContractContentData }) {
  const theme = useAppTheme()
  const pricing = pricingOf(c.pricing)
  const survey = c.survey
  return (
    <>
      {c.company ? (
        <Panel>
          <SectionTitle>Thông tin hợp đồng</SectionTitle>
          <Text style={[styles.label, { color: theme.textMuted }]}>Bên bán</Text>
          <Rows
            rows={[
              ['Tên pháp lý', c.company.legalName],
              ['Mã số thuế', c.company.taxCode],
              ['Địa chỉ', c.company.address],
              ['Điện thoại', c.company.phone],
              ['Email', c.company.email],
            ]}
          />
        </Panel>
      ) : null}
      <Panel>
        <SectionTitle>Thông tin khách hàng</SectionTitle>
        {customerRows(c.customer, c.supplement).map((row) => (
          <KeyValue key={row.key} label={row.label} value={row.text} />
        ))}
      </Panel>

      {c.configuration ? (
        <Panel>
          <SectionTitle>Thiết bị và vật tư</SectionTitle>
          <Rows
            rows={[
              ['Công suất', number(c.configuration.systemCapacityKwp, 'kWp')],
              ['Số tấm pin', number(c.configuration.panelQuantity, 'tấm')],
            ]}
          />
          {c.configuration.lines.map((line) => (
            <Text key={line.lineNumber} style={[styles.body, { color: theme.text }]}>
              {line.name}
              {line.brand || line.model ? ` (${[line.brand, line.model].filter(Boolean).join(' ')})` : ''} ×{' '}
              {formatQuantity(line.quantity)}
            </Text>
          ))}
        </Panel>
      ) : null}

      {survey ? (
        <Panel>
          <SectionTitle detail={survey.completedAt ? `Hoàn thành ${formatMoment(survey.completedAt)}` : undefined}>
            Kết quả khảo sát
          </SectionTitle>
          <Rows
            rows={[
              ['Kết luận', survey.feasibility && feasibilityLabel(survey.feasibility)],
              ['Lý do', survey.feasibilityReasons],
              ['Mái', [survey.roofType, survey.roofMaterial].filter(Boolean).join(', ')],
              ['Tình trạng mái', survey.roofCondition && roofConditionLabel(survey.roofCondition)],
              ['Diện tích lắp được', number(survey.usableAreaM2, 'm²')],
              ['Độ dốc', number(survey.tiltDegree, 'độ')],
              ['Hướng', number(survey.azimuthDegree, 'độ')],
              [
                'An toàn phòng cháy chữa cháy',
                survey.fireSafetySuitability && suitabilityLabel(survey.fireSafetySuitability),
              ],
              ['Kết cấu mái', survey.structuralSuitability && suitabilityLabel(survey.structuralSuitability)],
              ['Nhận xét kết cấu', survey.structuralAssessmentNotes],
              ['Kết nối điện', survey.electricalSuitability && suitabilityLabel(survey.electricalSuitability)],
              ['Ghi chú điện', survey.electricalConnectionNotes],
              ['An toàn thi công', survey.safetyRequirements],
              ['Vị trí inverter', survey.proposedInverterLocation],
              ['Bố trí tấm pin', survey.proposedPanelLayoutNotes],
              ['Ghi chú', survey.notes],
            ]}
          />
        </Panel>
      ) : null}

      {c.estimate ? (
        <Panel>
          <SectionTitle detail="Mô phỏng để tham khảo, không phải cam kết">Sản lượng ước tính</SectionTitle>
          <Rows
            rows={[
              ['Sản lượng', number(c.estimate.estimatedAnnualEnergyKwh, 'kWh/năm')],
              ['Công suất mô phỏng', number(c.estimate.estimatedCapacityKwp, 'kWp')],
              ['Số tấm mô phỏng', number(c.estimate.estimatedPanelCount, 'tấm')],
            ]}
          />
        </Panel>
      ) : null}

      <Panel>
        <SectionTitle>Giá trị hợp đồng</SectionTitle>
        {pricing.lines.map((line) => (
          <View key={line.lineNumber} style={styles.line}>
            <View style={styles.copy}>
              <Text style={[styles.name, { color: theme.text }]}>{line.name}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {formatQuantity(line.quantity)} {line.unit ?? ''} × {formatMoney(line.unitPrice)}
              </Text>
            </View>
            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(line.lineTotal)}</Text>
          </View>
        ))}
        {pricing.servicePackages.map((p) => (
          <View key={p.kind} style={styles.line}>
            <View style={styles.copy}>
              <Text style={[styles.name, { color: theme.text }]}>{p.packageName}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {formatQuantity(p.quantity)} tấm pin × {formatMoney(p.unitPrice)}, thời hạn{' '}
                {formatDurationMonths(p.durationMonths)}
              </Text>
            </View>
            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(p.totalAmount)}</Text>
          </View>
        ))}
        <Rows
          rows={[
            ['Nhân công', money(pricing.laborCost)],
            ['Vận chuyển', money(pricing.transportCost)],
            ['Dịch vụ khác', money(pricing.otherServiceCost)],
            ['Giảm giá', pricing.discountAmount ? `−${formatMoney(pricing.discountAmount)}` : null],
            [
              pricing.taxRatePercent == null ? 'Thuế VAT' : `Thuế VAT ${formatPercent(pricing.taxRatePercent)}`,
              money(pricing.taxAmount),
            ],
            ['Phần lắp đặt', c.servicePackagesTotal ? money(c.installationTotal) : null],
            ['Gói dịch vụ', money(c.servicePackagesTotal)],
            ['Tổng hợp đồng', formatMoney(c.totalAmount)],
          ]}
        />
      </Panel>

      <Panel>
        <SectionTitle>Điều khoản thanh toán</SectionTitle>
        {c.payments.map((p) => (
          <View key={p.sequence} style={styles.line}>
            <View style={styles.copy}>
              <Text style={[styles.name, { color: theme.text }]}>{paymentKindLabel(p)}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>{paymentTiming(p, c.frozen)}</Text>
            </View>
            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(p.amount)}</Text>
          </View>
        ))}
      </Panel>

      <Panel>
        <SectionTitle
          detail={c.installationWarrantyMonths ? `Bảo hành lắp đặt ${c.installationWarrantyMonths} tháng` : undefined}
        >
          Chính sách bảo hành
        </SectionTitle>
        <WarrantySchedule schedule={c.warranty} />
      </Panel>

      {c.terms ? (
        <Panel>
          <SectionTitle>Điều khoản</SectionTitle>
          <View style={styles.terms}>
            {termsBlocks(c.terms).map((b, i) => (
              <Text key={i} style={[b.heading ? styles.heading : styles.body, { color: theme.text }]}>
                {b.text}
              </Text>
            ))}
          </View>
        </Panel>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 21 },
  heading: { fontSize: 14, lineHeight: 21, fontWeight: '700', marginTop: 4 },
  terms: { gap: 6 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  line: { flexDirection: 'row', gap: 12 },
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  amount: { fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
})
