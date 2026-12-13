import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { ContractContent } from '@/components/contract/ContractContent'
import { FormField, Note, TextBox } from '@/components/form'
import { Callout } from '@/components/quotation/QuotationContent'
import {
  BackButton,
  Button,
  IconButton,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { useReviewWrite, useTechnicalReview, useTechSigning } from '@/hooks/contracts'
import { useTechJob } from '@/hooks/queries'
import { useTechQuotations } from '@/hooks/techJob'
import type { ContractTechnicalReviewView, SigningPackageView } from '@/lib/api/businessV3'
import { techReviewService } from '@/lib/api/services'
import { contentOfReview, detailLabel } from '@/lib/contract/content'
import {
  finalizeErrorText,
  reviewStatus,
  reviewStepText,
  FULL_NAME_LABEL,
  IDENTITY_LABEL,
  SUPPLEMENT_VALUE_MAX,
  customerFullName,
  identityError,
  identityValue,
  otherRows,
  supplementBody,
  supplementChanged,
  supplementError,
  supplementRows,
  withIdentity,
  type SupplementRow,
} from '@/lib/contract/review'
import { techBlockerText, techSigningState } from '@/lib/contract/signing'
import { formatMoment } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Bước 3 tại công trình (Business V4): kiểm hợp đồng vừa lập, bổ sung thông tin còn thiếu rồi "Gửi cho khách". Khách nhận thông báo
// và ký trong app của khách, sau đó quản lý ký xác nhận (hoặc từ chối kèm lý do: sửa rồi hoàn tất lại). Khoản 30% chỉ thu khi hai bên
// đã ký. Nút chỉ hiện theo `allowedActions` của backend; bản trên máy chủ đổi thì tải lại, không gửi lại lệnh cũ

export function TechContractReviewScreen() {
  const router = useRouter()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const job = useTechJob(id)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const contractId = quotes.data?.find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const review = useTechnicalReview(contractId)
  const signing = useTechSigning(contractId)
  const loading = job.isPending || quotes.isPending || (Boolean(contractId) && review.isPending)
  const error = job.error ?? quotes.error ?? (contractId ? review.error : null)

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) {
      void review.refetch()
      void signing.refetch()
    }
  }

  return (
    <Screen refreshing={review.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <PageHeader title="Hoàn tất hợp đồng" description={job.data?.property.name} />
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
          signing={signing.data ?? null}
          onSigning={() => router.push({ pathname: '/tech/job/[id]/contract', params: { id } })}
        />
      )}
    </Screen>
  )
}

function Review({
  view,
  signing,
  onSigning,
}: {
  view: ContractTechnicalReviewView
  signing: SigningPackageView | null
  onSigning: () => void
}) {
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
  // Hợp đồng 30/70: backend bắt buộc số định danh 12 chữ số trước khi gửi cho khách
  const identityMissing = view.paymentPlan !== null ? identityError(identityValue(rows), true) : null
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
      // Lệch revision: hook đã tải lại bản mới; giữ chữ đang gõ để kiểm lại
      setError(finalizeErrorText(e) ?? (e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'))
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
    if (view.review.status !== 'PENDING_REVIEW') return saveSupplement()
    Alert.alert(
      'Đổi hợp đồng đã hoàn tất?',
      'Lưu thay đổi thì phải bấm Gửi cho khách để khách ký lại; khách đọc và ký bản mới.',
      [
        { text: 'Đóng', style: 'cancel' },
        { text: 'Lưu thay đổi', onPress: saveSupplement },
      ],
    )
  }

  function askSubmit() {
    Alert.alert(
      'Gửi hợp đồng cho khách?',
      `Hợp đồng ${view.contractNumber}, bản ${view.revision}. Khách nhận thông báo mời đọc và ký trong app của khách.`,
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: 'Gửi cho khách',
          onPress: () =>
            void run(() => submit.mutateAsync(view.revision), 'Đã gửi hợp đồng cho khách. Đang chờ khách ký.'),
        },
      ],
    )
  }

  // Lý do chưa ký được, trừ "chưa hoàn tất" khi nút Hoàn tất đang hiện (chính là việc phải làm)
  const blockers =
    signing?.state === 'NOT_READY'
      ? signing.blockers.filter((code) => !(canSubmit && code === 'CONTRACT_NOT_FINALIZED'))
      : []

  return (
    <>
      <View style={styles.stack}>
        <View style={styles.metaRow}>
          <StatusText tone={state.tone}>{state.label}</StatusText>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Hợp đồng {view.contractNumber}, bản {view.revision}
            {view.review.round > 0 ? `, lần hoàn tất ${view.review.round}` : ''}
          </Text>
        </View>
        <Text style={[styles.body, { color: theme.text }]}>{step.detail}</Text>
        {view.review.submittedAt ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Hoàn tất lúc {formatMoment(view.review.submittedAt)}
            {view.review.reviewedAt ? `, quản lý xử lý lúc ${formatMoment(view.review.reviewedAt)}` : ''}
          </Text>
        ) : null}
        {view.review.status === 'RETURNED' ? (
          <Callout tone="danger" title="Quản lý từ chối hợp đồng">
            {`${view.review.reason ?? 'Không ghi lý do.'}\nSửa theo lý do rồi bấm Gửi cho khách để khách ký lại; chữ ký cũ của khách đã hết hiệu lực.`}
          </Callout>
        ) : null}
        {view.warrantySchedule.missingPolicyLines.length > 0 ? (
          <Callout tone="danger" title="Thiếu chính sách bảo hành">
            {`${view.warrantySchedule.missingPolicyLines.join(', ')}. Quản trị kích hoạt chính sách trên web rồi mới hoàn tất được.`}
          </Callout>
        ) : null}
        {blockers.length > 0 ? (
          <Callout tone="warning" title="Chưa ký được">
            {blockers.map(techBlockerText).join('\n')}
          </Callout>
        ) : null}
        {signing && signing.state !== 'NOT_READY' ? (
          <View style={styles.stack}>
            <StatusText tone={techSigningState(signing.state).tone}>{techSigningState(signing.state).label}</StatusText>
            <Button
              label="Xem tiến độ ký"
              icon="document-text-outline"
              variant="secondary"
              compact
              onPress={onSigning}
            />
          </View>
        ) : null}
      </View>

      {canSupplement ? (
        <Panel>
          <SectionTitle detail="Chỉ ghi phần hợp đồng còn thiếu. Giá, số lượng, bảo hành không ghi ở đây.">
            Thông tin bổ sung
          </SectionTitle>
          <SupplementEditor rows={rows} customer={view.customer} disabled={busy} onChange={setDraft} />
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
            label="Gửi cho khách"
            icon="checkmark-done-outline"
            loading={submit.isPending}
            disabled={busy || changed || identityMissing !== null}
            onPress={askSubmit}
          />
          {changed ? (
            <Note>Lưu thông tin bổ sung trước khi hoàn tất.</Note>
          ) : identityMissing ? (
            <Note tone="warning">{identityMissing}</Note>
          ) : null}
        </View>
      ) : null}

      <ContractContent content={contentOfReview(view)} />
    </>
  )
}

// Họ tên khách lấy từ tài khoản (chỉ đọc). Ô nhập tay duy nhất là Số định danh cá nhân/CCCD (12 chữ số). Mục khác đã có từ trước vẫn
// sửa / bỏ được; không thêm mục mới (backend chỉ cần số định danh). Bản PDF in nguyên tên mục

function SupplementEditor({
  rows,
  customer,
  disabled,
  onChange,
}: {
  rows: SupplementRow[]
  customer: unknown
  disabled: boolean
  onChange: (rows: SupplementRow[]) => void
}) {
  const theme = useAppTheme()
  const name = customerFullName(customer)
  const identity = identityValue(rows)
  const identityProblem = identityError(identity)
  const others = otherRows(rows)
  return (
    <View style={styles.stack}>
      <KeyValue label={FULL_NAME_LABEL} value={name || 'Chưa có trong tài khoản của khách'} />
      {!name ? (
        <Note tone="warning">
          Khách cần cập nhật họ tên trong tài khoản; hợp đồng lấy họ tên từ tài khoản của khách.
        </Note>
      ) : null}
      <FormField label={IDENTITY_LABEL} required error={identityProblem ?? undefined}>
        <TextBox
          label={IDENTITY_LABEL}
          value={identity}
          editable={!disabled}
          keyboardType="number-pad"
          placeholder="12 chữ số"
          maxLength={15}
          invalid={Boolean(identityProblem)}
          onChangeText={(value) => onChange(withIdentity(rows, value))}
        />
      </FormField>
      {others.map((row) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.flex}>
            <FormField label={detailLabel(row.key)} required>
              <TextBox
                label={detailLabel(row.key)}
                value={row.value}
                editable={!disabled}
                multiline
                maxLength={SUPPLEMENT_VALUE_MAX}
                onChangeText={(value) => onChange(rows.map((r) => (r.key === row.key ? { ...r, value } : r)))}
              />
            </FormField>
          </View>
          <IconButton
            label={`Bỏ mục ${detailLabel(row.key)}`}
            icon="trash-outline"
            disabled={disabled}
            onPress={() => onChange(rows.filter((r) => r.key !== row.key))}
          />
        </View>
      ))}
      {others.length > 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Các mục trên đã ghi từ trước; sửa hoặc bỏ nếu không cần.
        </Text>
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
