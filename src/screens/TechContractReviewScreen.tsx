import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { ContractContent } from '@/components/contract/ContractContent'
import { FormField, Note, Suggestions, TextBox } from '@/components/form'
import { Callout } from '@/components/quotation/QuotationContent'
import {
  BackButton,
  Button,
  IconButton,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { useReviewWrite, useTechnicalReview } from '@/hooks/contracts'
import { useTechJob } from '@/hooks/queries'
import { useTechQuotations } from '@/hooks/techJob'
import type { ContractTechnicalReviewView } from '@/lib/api/businessV3'
import { techReviewService } from '@/lib/api/services'
import { contentOfReview, detailLabel } from '@/lib/contract/content'
import {
  reviewCleared,
  reviewStatus,
  reviewStepText,
  SUPPLEMENT_KEY_MAX,
  SUPPLEMENT_MAX,
  SUPPLEMENT_VALUE_MAX,
  supplementBody,
  supplementChanged,
  supplementError,
  supplementRows,
  type SupplementRow,
} from '@/lib/contract/review'
import { formatMoment } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Bước 3 tại công trình: kiểm hợp đồng vừa lập, bổ sung thông tin còn thiếu, gửi quản lý duyệt. Duyệt xong mới thu được 30%.
// Kỹ thuật viên không duyệt; nút chỉ hiện theo `allowedActions` của backend

export function TechContractReviewScreen() {
  const router = useRouter()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const job = useTechJob(id)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const contractId = quotes.data?.find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const review = useTechnicalReview(contractId)
  const loading = job.isPending || quotes.isPending || (Boolean(contractId) && review.isPending)
  const error = job.error ?? quotes.error ?? (contractId ? review.error : null)

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) void review.refetch()
  }

  return (
    <Screen refreshing={review.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <PageHeader title="Duyệt hợp đồng" description={job.data?.property.name} />
      <QueryState loading={loading} error={error} onRetry={refresh} />
      {loading || error ? null : !contractId || !review.data ? (
        <StateView
          title="Chưa có hợp đồng"
          description="Ghi khách đồng ý báo giá trước. Hệ thống lập hợp đồng ngay lúc đó."
          action={
            <Button
              label="Mở báo giá"
              icon="calculator-outline"
              variant="secondary"
              compact
              onPress={() => router.push({ pathname: '/tech/job/[id]/quote', params: { id } })}
            />
          }
        />
      ) : (
        <Review
          view={review.data}
          onDeposit={() => router.push({ pathname: '/tech/job/[id]/payment', params: { id } })}
        />
      )}
    </Screen>
  )
}

function Review({ view, onDeposit }: { view: ContractTechnicalReviewView; onDeposit: () => void }) {
  const theme = useAppTheme()
  // Phần đang sửa; null là chưa sửa gì nên theo bản trên máy chủ. Giữ nguyên khi bản trên máy chủ đổi, để không mất chữ đã gõ
  const [draft, setDraft] = useState<SupplementRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const save = useReviewWrite(view.contractId, (rows: SupplementRow[]) =>
    techReviewService.supplement(view.contractId, view.revision, supplementBody(rows)),
  )
  const submit = useReviewWrite(view.contractId, (revision: number) =>
    techReviewService.submit(view.contractId, revision),
  )
  const rows = draft ?? supplementRows(view.supplement)
  const changed = supplementChanged(rows, view)
  const busy = save.isPending || submit.isPending
  const state = reviewStatus(view.review.status)
  const step = reviewStepText(view.review)
  const { canSupplement, canSubmit } = view.allowedActions

  async function run(write: () => Promise<unknown>, done: string) {
    if (busy) return
    setError(null)
    setNotice(null)
    try {
      await write()
      setNotice(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.')
    }
  }

  function saveSupplement() {
    const problem = supplementError(rows, view.customer)
    if (problem) return setError(problem)
    void run(async () => {
      await save.mutateAsync(rows)
      setDraft(null)
    }, 'Đã lưu thông tin bổ sung.')
  }

  function askSave() {
    if (view.review.status !== 'APPROVED') return saveSupplement()
    Alert.alert('Đổi hợp đồng đã duyệt?', 'Lưu thay đổi thì quản lý phải duyệt lại trước khi thu 30%.', [
      { text: 'Đóng', style: 'cancel' },
      { text: 'Lưu và duyệt lại', onPress: saveSupplement },
    ])
  }

  function askSubmit() {
    Alert.alert('Gửi quản lý duyệt?', `Hợp đồng ${view.contractNumber}, bản ${view.revision}.`, [
      { text: 'Đóng', style: 'cancel' },
      {
        text: 'Gửi duyệt',
        onPress: () =>
          void run(() => submit.mutateAsync(view.revision), 'Đã gửi. Quản lý duyệt xong thì thu được 30%.'),
      },
    ])
  }

  return (
    <>
      <View style={styles.stack}>
        <View style={styles.metaRow}>
          <StatusText tone={state.tone}>{state.label}</StatusText>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Hợp đồng {view.contractNumber}, bản {view.revision}
            {view.review.round > 0 ? `, lần gửi ${view.review.round}` : ''}
          </Text>
        </View>
        <Text style={[styles.body, { color: theme.text }]}>{step.detail}</Text>
        {view.review.submittedAt ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Gửi lúc {formatMoment(view.review.submittedAt)}
            {view.review.reviewedAt ? `, quản lý xét lúc ${formatMoment(view.review.reviewedAt)}` : ''}
          </Text>
        ) : null}
        {view.warrantySchedule.missingPolicyLines.length > 0 ? (
          <Callout tone="danger" title="Thiếu chính sách bảo hành">
            {`${view.warrantySchedule.missingPolicyLines.join(', ')}. Quản trị thêm chính sách trên web rồi mới duyệt được.`}
          </Callout>
        ) : null}
        {view.review.status !== null && reviewCleared(view.review) ? (
          <Button label="Thu 30%" icon="cash-outline" onPress={onDeposit} />
        ) : null}
      </View>

      {canSupplement ? (
        <Panel>
          <SectionTitle detail="Chỉ ghi phần hợp đồng còn thiếu. Giá, số lượng, bảo hành không ghi ở đây.">
            Thông tin bổ sung
          </SectionTitle>
          <SupplementEditor rows={rows} disabled={busy} onChange={setDraft} />
          {changed ? (
            <Button
              label="Lưu thông tin"
              icon="save-outline"
              variant="secondary"
              loading={save.isPending}
              disabled={busy}
              onPress={askSave}
            />
          ) : null}
        </Panel>
      ) : null}

      {notice ? <Note tone="success">{notice}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      {canSubmit ? (
        <View style={styles.stack}>
          <Button
            label={view.review.round > 0 ? 'Gửi duyệt lại' : 'Gửi quản lý duyệt'}
            icon="send-outline"
            loading={submit.isPending}
            disabled={busy || changed}
            onPress={askSubmit}
          />
          {changed ? <Note>Lưu thông tin bổ sung trước khi gửi.</Note> : null}
        </View>
      ) : null}

      <ContractContent content={contentOfReview(view)} />
    </>
  )
}

// Ba mục hay thiếu; mục khác gõ tên. Bản PDF in nguyên tên mục
const PRESETS = ['identityDocument', 'representative', 'siteAccess']

function SupplementEditor({
  rows,
  disabled,
  onChange,
}: {
  rows: SupplementRow[]
  disabled: boolean
  onChange: (rows: SupplementRow[]) => void
}) {
  const [name, setName] = useState('')
  const left = PRESETS.filter((key) => !rows.some((r) => r.key === key))
  const add = (key: string) => {
    if (!key || rows.some((r) => r.key === key)) return
    onChange([...rows, { key, value: '' }])
    setName('')
  }
  return (
    <View style={styles.stack}>
      {rows.map((row, i) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.flex}>
            <FormField label={detailLabel(row.key)} required>
              <TextBox
                label={detailLabel(row.key)}
                value={row.value}
                editable={!disabled}
                multiline
                maxLength={SUPPLEMENT_VALUE_MAX}
                onChangeText={(value) => onChange(rows.map((r, j) => (j === i ? { ...r, value } : r)))}
              />
            </FormField>
          </View>
          <IconButton
            label={`Bỏ mục ${detailLabel(row.key)}`}
            icon="trash-outline"
            disabled={disabled}
            onPress={() => onChange(rows.filter((_, j) => j !== i))}
          />
        </View>
      ))}
      {rows.length < SUPPLEMENT_MAX ? (
        <>
          <Suggestions
            options={left.map(detailLabel)}
            value=""
            disabled={disabled}
            onPick={(label) => add(left.find((key) => detailLabel(key) === label) ?? '')}
          />
          <View style={styles.row}>
            <View style={styles.flex}>
              <FormField label="Mục khác" hint="Chữ không dấu, không cách, ví dụ: contactPhone2">
                <TextBox
                  label="Tên mục khác"
                  value={name}
                  editable={!disabled}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={SUPPLEMENT_KEY_MAX}
                  onChangeText={setName}
                />
              </FormField>
            </View>
            <IconButton
              label="Thêm mục"
              icon="add-circle-outline"
              disabled={disabled}
              onPress={() => add(name.trim())}
            />
          </View>
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
})
