import { StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import {
  Callout,
  PricingSummary,
  QuotationLines,
  QuotationPackages,
  QuotationTerms,
} from '@/components/quotation/QuotationContent'
import { Button } from '@/components/ui'
import { useCartWriting } from '@/hooks/techJob'
import type { OnSiteDecision, QuotationView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { formatValidUntil } from '@/lib/quotation/display'
import { canRecordAgreed, canReviseCart, declineNote } from '@/lib/quotation/rules'
import { useAppTheme } from '@/theme/theme'

// Báo giá đã chốt: tình trạng theo quyết định của khách, nội dung báo giá và nút lập bản sửa. Trình bày cho khách nằm ở thanh đáy
// của màn. Như IssuedQuotation, AgreedContract trong TechnicianQuotationPanel.tsx của web

const ORIGINS: Record<string, string> = {
  SALES: 'Kinh doanh lập (cách cũ), chỉ xem.',
  AUTOMATIC: 'Hệ thống tự lập (cách cũ), chỉ xem.',
}

export function IssuedQuotation({
  quotation: q,
  list,
  feasibility,
  revising,
  withdrawal,
  onRevise,
  onDecide,
  onOpenPayment,
  onOpenReview,
}: {
  quotation: QuotationView
  list: QuotationView[]
  feasibility: string | null | undefined
  revising: boolean
  /** Khách đã đồng ý: ghi đổi ý được không, theo khoản 30% (null là chưa đọc được, để backend quyết định) */
  withdrawal: 'allowed' | 'payment-open' | 'deposit-paid' | null
  onRevise: () => void
  /** Khách đổi ý sau khi đã đồng ý (chưa trả 30%) */
  onDecide: (decision: OnSiteDecision) => void
  /** Sang bước thu 30% */
  onOpenPayment: () => void
  /** Sang bước gửi quản lý duyệt hợp đồng */
  onOpenReview: () => void
}) {
  const theme = useAppTheme()
  const writing = useCartWriting()
  const revisable = canReviseCart(q, list, feasibility)
  const declined = declineNote(q.closeReason)

  return (
    <View style={styles.stack}>
      {q.status === 'REVISION_REQUESTED' ? (
        <Callout tone="danger" title="Khách muốn sửa báo giá">
          {q.revisionReason || 'Không có ghi chú.'}
        </Callout>
      ) : null}
      {q.status === 'REJECTED' ? (
        <Callout tone="warning" title={`Khách không đồng ý lúc ${formatMoment(q.closedAt)}`}>
          {declined || 'Không có ghi chú.'}
        </Callout>
      ) : null}
      {q.status === 'ISSUED' ? (
        <Callout tone={canRecordAgreed(q) ? 'info' : 'warning'} title="Trình bày báo giá cho khách">
          {canRecordAgreed(q)
            ? `Chốt giá lúc ${formatMoment(q.issuedAt)}, hiệu lực đến hết ngày ${formatValidUntil(q.validUntil)}. Bấm "Trình bày cho khách" để khách xem, rồi ghi khách đồng ý, không đồng ý hay muốn sửa.`
            : q.surveyChanged
              ? 'Biên bản khảo sát đã được bổ sung sau khi chốt giá nên không ghi khách đồng ý được. Lập bản sửa theo biên bản mới.'
              : 'Báo giá đã hết hạn nên không ghi khách đồng ý được. Lập bản sửa để lấy giá danh mục hiện tại.'}
        </Callout>
      ) : null}
      {q.status === 'ACCEPTED' && q.contractId ? (
        <Callout tone="success" title="Khách đã đồng ý, hợp đồng 30/70 đã lập">
          <Text style={[styles.body, { color: theme.textMuted }]}>
            Khách đồng ý lúc {formatMoment(q.acceptedAt)}. Bước tiếp theo: kiểm tra, bổ sung rồi bấm Hoàn tất để khách
            hàng ký; khách ký trong app, Smart Solar ký xác nhận, rồi mới thu khoản 30%.
          </Text>
          <Button label="Hoàn tất hợp đồng" icon="checkmark-done-outline" onPress={onOpenReview} />
          <Button
            label={withdrawal === 'deposit-paid' ? 'Xem khoản 30%' : 'Thu 30%'}
            icon="cash-outline"
            variant="secondary"
            onPress={onOpenPayment}
          />
          {withdrawal === 'payment-open' ? (
            <Text style={[styles.body, { color: theme.textMuted }]}>
              Đang mở thanh toán khoản 30%: khách đổi ý thì huỷ mã QR / bỏ chọn tiền mặt ở bước Thu 30% trước.
            </Text>
          ) : null}
          {withdrawal === 'allowed' || withdrawal === null ? (
            <>
              <Text style={[styles.body, { color: theme.textMuted }]}>
                Khách đổi ý khi chưa trả 30% thì ghi khách muốn sửa hoặc đổi ý.
              </Text>
              <View style={styles.row}>
                <Button
                  label="Khách muốn sửa"
                  icon="create-outline"
                  variant="secondary"
                  compact
                  disabled={writing}
                  onPress={() => onDecide('REVISION_NEEDED')}
                />
                <Button
                  label="Khách đổi ý"
                  icon="close-circle-outline"
                  variant="danger"
                  compact
                  disabled={writing}
                  onPress={() => onDecide('DECLINED')}
                />
              </View>
            </>
          ) : null}
        </Callout>
      ) : null}
      {q.status === 'ACCEPTED' && !q.contractId ? (
        <Callout tone="warning" title="Báo giá này chưa có hợp đồng 30/70">
          {`Khách đồng ý lúc ${formatMoment(q.acceptedAt)}, trước khi hệ thống chuyển sang trả 30/70. Xử lý báo giá này trên web Smart Solar.`}
        </Callout>
      ) : null}
      {ORIGINS[q.origin] ? <Note>{ORIGINS[q.origin]}</Note> : null}

      <QuotationLines quotation={q} />
      <QuotationPackages quotation={q} />
      <PricingSummary quotation={q} />
      <QuotationTerms quotation={q} />

      {revisable ? (
        <Button
          label="Lập bản sửa"
          icon="create-outline"
          variant={q.status === 'ISSUED' ? 'secondary' : 'primary'}
          loading={revising}
          disabled={writing}
          onPress={onRevise}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  body: { fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
