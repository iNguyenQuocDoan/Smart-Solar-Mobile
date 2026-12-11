import { useState, type ReactNode } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FormField, Note, TextBox } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import {
  Callout,
  PricingSummary,
  QuotationLines,
  QuotationPackages,
  QuotationTerms,
} from '@/components/quotation/QuotationContent'
import { Button, IconButton, SCREEN_PADDING } from '@/components/ui'
import { useOnSiteDecision } from '@/hooks/techJob'
import type { OnSiteDecision, QuotationView } from '@/lib/api/types'
import {
  DECISION_TEXT,
  formatPercent,
  formatQuotationMoney as money,
  formatValidUntil,
  quotationErrorMessage,
  quotationTitle,
} from '@/lib/quotation/display'
import {
  canRecordAgreed,
  customerTotal,
  decisionNoteError,
  DECISION_NOTE_MAX,
  hasServicePackages,
} from '@/lib/quotation/rules'
import { useAppTheme } from '@/theme/theme'

// Báo giá đã chốt, trình bày và chốt tại công trình trên máy kỹ thuật viên: màn xem chữ to cho khách đọc, rồi ghi điều khách quyết
// định bằng tài khoản kỹ thuật viên (khách không đăng nhập). Ghi "khách đồng ý" là backend lập ngay hợp đồng 30/70. Như
// OnSiteQuotation.tsx (PresentQuotationDialog, DecisionDialog) của web

/**
 * Màn trình bày cho khách, toàn màn hình; ghi quyết định ngay ở đáy màn. `children`: hộp ghi quyết định, dựng bên trong màn này vì
 * iOS không mở được Modal mới trong lúc Modal khác đang đóng
 */
export function PresentQuotation({
  quotation: q,
  onClose,
  onDecide,
  children,
}: {
  quotation: QuotationView
  onClose: () => void
  onDecide: (decision: OnSiteDecision) => void
  children?: ReactNode
}) {
  const theme = useAppTheme()
  const agreeable = canRecordAgreed(q)
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.fill}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              Báo giá lắp đặt
            </Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>{quotationTitle(q)}</Text>
          </View>
          <IconButton label="Đóng" icon="close" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <Text style={[styles.body, { color: theme.textMuted }]}>Tổng giá trị</Text>
            <Text style={[styles.total, { color: theme.text }]}>{money(customerTotal(q))}</Text>
            <Text style={[styles.body, { color: theme.textMuted }]}>
              Hiệu lực đến hết ngày {formatValidUntil(q.validUntil)}. Giá theo danh mục Smart Solar lúc chốt,{' '}
              {hasServicePackages(q) ? 'chi phí lắp đặt ' : ''}đã gồm thuế {formatPercent(q.taxRatePercent)}.
            </Text>
          </View>
          <QuotationLines quotation={q} large />
          <QuotationPackages quotation={q} large />
          <PricingSummary quotation={q} large />
          <QuotationTerms quotation={q} />
          {!agreeable && q.status === 'ISSUED' ? (
            <Callout tone="warning" title="Không ghi đồng ý được bản này">
              {q.surveyChanged
                ? 'Biên bản khảo sát đã được bổ sung sau khi chốt giá. Lập bản sửa theo biên bản mới.'
                : 'Báo giá đã hết hạn. Lập bản sửa để lấy giá danh mục hiện tại.'}
            </Callout>
          ) : null}
        </ScrollView>
        {q.status === 'ISSUED' ? (
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            {agreeable ? (
              <Button label="Khách đồng ý" icon="checkmark-circle-outline" onPress={() => onDecide('AGREED')} />
            ) : null}
            <View style={styles.row}>
              <View style={styles.fill}>
                <Button
                  label="Khách muốn sửa"
                  icon="create-outline"
                  variant="secondary"
                  onPress={() => onDecide('REVISION_NEEDED')}
                />
              </View>
              <View style={styles.fill}>
                <Button
                  label="Không đồng ý"
                  icon="close-circle-outline"
                  variant="danger"
                  onPress={() => onDecide('DECLINED')}
                />
              </View>
            </View>
          </View>
        ) : null}
        {children}
      </SafeAreaView>
    </Modal>
  )
}

/** Ghi một quyết định của khách; ghi chú bắt buộc khi không đồng ý / muốn sửa. Lỗi 409 thì báo, danh sách đã tải lại */
export function DecisionSheet({
  quotation: q,
  decision,
  onClose,
  onDone,
}: {
  quotation: QuotationView
  decision: OnSiteDecision | null
  onClose: () => void
  onDone: (view: QuotationView, decision: OnSiteDecision) => void
}) {
  return <DecisionForm key={decision ?? 'closed'} quotation={q} decision={decision} onClose={onClose} onDone={onDone} />
}

function DecisionForm({
  quotation: q,
  decision,
  onClose,
  onDone,
}: {
  quotation: QuotationView
  decision: OnSiteDecision | null
  onClose: () => void
  onDone: (view: QuotationView, decision: OnSiteDecision) => void
}) {
  const theme = useAppTheme()
  const record = useOnSiteDecision()
  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const text = DECISION_TEXT[decision ?? 'AGREED']
  const busy = record.isPending

  async function submit() {
    if (!decision) return
    setError(null)
    const problem = decisionNoteError(decision, note)
    setNoteError(problem)
    if (problem) return
    try {
      const view = await record.mutateAsync({
        quotationId: q.quotationId,
        revision: q.revision,
        decision,
        note: note.trim() || null,
      })
      onDone(view, decision)
    } catch (e) {
      setError(quotationErrorMessage(e))
    }
  }

  return (
    <BottomSheet
      visible={decision !== null}
      title={text.title}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button label="Đóng" variant="secondary" disabled={busy} onPress={onClose} />
          <View style={styles.fill}>
            <Button
              label={text.confirm}
              variant={decision === 'DECLINED' ? 'danger' : 'primary'}
              loading={busy}
              onPress={() => void submit()}
            />
          </View>
        </>
      }
    >
      <Text style={[styles.body, { color: theme.textMuted }]}>
        {quotationTitle(q)}, tổng {money(customerTotal(q))}. Ghi bằng tài khoản của bạn, kèm giờ và bản báo giá đang
        trình bày.
      </Text>
      {decision === 'AGREED' ? (
        <Note>
          Ghi xong, hệ thống lập hợp đồng 30/70 theo đúng báo giá này. Quản lý duyệt hợp đồng rồi khách trả khoản 30%.
        </Note>
      ) : null}
      <FormField label={text.noteLabel} required={decision !== 'AGREED'} error={noteError ?? undefined}>
        <TextBox
          label={text.noteLabel}
          multiline
          value={note}
          editable={!busy}
          maxLength={DECISION_NOTE_MAX}
          placeholder={text.placeholder}
          invalid={Boolean(noteError)}
          onChangeText={(value) => {
            setNote(value)
            setNoteError(null)
          }}
        />
      </FormField>
      {error ? <Note tone="danger">{error}</Note> : null}
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    paddingTop: 8,
  },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  body: { fontSize: 15, lineHeight: 22 },
  content: { paddingHorizontal: SCREEN_PADDING, paddingTop: 12, paddingBottom: 24, gap: 18 },
  hero: { gap: 4 },
  total: { fontSize: 32, lineHeight: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
  footer: {
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', gap: 8 },
})
