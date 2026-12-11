import { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { WarrantySchedule } from '@/components/contract/WarrantySchedule'
import { Button, Field, ListRow, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { DiagnosisFields, EvaluationSummary, ItemFields } from '@/components/visit/DiagnosisForm'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { usePickupWrite, useVisitWrite } from '@/hooks/queries'
import { ITEM_DIAGNOSIS_MAX, canAddItem, itemBody, itemError, itemStatus, newItem } from '@/lib/afterSalesVisit'
import type { ServiceItemDiagnosisView, VisitWarrantyContextView } from '@/lib/api/businessV3'
import { visitService } from '@/lib/api/services'
import type { AfterSalesVisit, ServiceItem } from '@/lib/api/types'
import { remediesText } from '@/lib/contract/warranty'
import {
  canCorrect,
  correctionBody,
  correctionDraft,
  diagnosisError,
  diagnosisState,
  needsCorrection,
  repairMethodLabel,
} from '@/lib/diagnosis'
import { staffCoverageLabel } from '@/lib/serviceRequest'
import { useAppTheme } from '@/theme/theme'

// Hạng mục của yêu cầu như quản lý và backend đang ghi: mã lỗi, đánh giá bảo hành, phần bảo hành chịu và phần khách trả. Chẩn đoán lại
// khi quản lý yêu cầu hoặc chưa xác định mã lỗi. Phát hiện thêm lỗi khi đang sửa thì thêm hạng mục, quản lý xét chi phí

type WarrantyQuery = {
  data: VisitWarrantyContextView | undefined
  isPending: boolean
  error: Error | null
  refetch: () => unknown
}

export function VisitItems({ visit, warranty }: { visit: AfterSalesVisit; warranty: WarrantyQuery }) {
  const [adding, setAdding] = useState(false)
  const canAdd = canAddItem(visit)
  if (visit.items.length === 0 && !canAdd) return null
  return (
    <Panel>
      <SectionTitle detail={`${visit.items.length} hạng mục`}>Hạng mục</SectionTitle>
      {visit.items.map((item, i) => (
        <ItemRow
          key={item.itemId}
          visit={visit}
          item={item}
          diagnosis={warranty.data?.items.find((d) => d.itemId === item.itemId)}
          last={i === visit.items.length - 1}
        />
      ))}
      {warranty.error ? (
        <QueryState loading={false} error={warranty.error} onRetry={() => void warranty.refetch()} />
      ) : null}
      {canAdd && !adding ? (
        <Button
          label="Thêm hạng mục phát hiện thêm"
          icon="add"
          variant="secondary"
          compact
          onPress={() => setAdding(true)}
        />
      ) : null}
      {adding ? <SupplementaryForm visit={visit} onClose={() => setAdding(false)} /> : null}
      {warranty.data ? <ContractWarranty context={warranty.data} /> : null}
    </Panel>
  )
}

function ItemRow({
  visit,
  item,
  diagnosis,
  last,
}: {
  visit: AfterSalesVisit
  item: ServiceItem
  diagnosis: ServiceItemDiagnosisView | undefined
  last: boolean
}) {
  const theme = useAppTheme()
  const [correcting, setCorrecting] = useState(false)
  const status = itemStatus(item.status)
  const state = diagnosis ? diagnosisState(diagnosis) : null
  const payable = remediesText(item.payableRemedies ?? diagnosis?.payableRemedies)
  const covered = remediesText(item.coveredRemedies)
  const muted = [styles.meta, { color: theme.textMuted }]
  return (
    <ListRow last={last} style={styles.column}>
      <View style={styles.head}>
        <Text style={[styles.name, styles.flex, { color: theme.text }]}>
          {item.description}
          {item.isSupplementary ? ' (phát hiện thêm)' : ''}
        </Text>
        <StatusText tone={status.tone}>{status.label}</StatusText>
      </View>
      <Text style={muted}>{item.diagnosis}</Text>
      {state ? <StatusText tone={state.tone}>{state.label}</StatusText> : null}
      {diagnosis?.diagnosisReviewNote ? (
        <Text style={[styles.meta, { color: theme.text }]}>Quản lý ghi: {diagnosis.diagnosisReviewNote}</Text>
      ) : null}
      {diagnosis?.observedCondition ? <Text style={muted}>Hiện trạng: {diagnosis.observedCondition}</Text> : null}
      {diagnosis?.diagnosedCause ? <Text style={muted}>Nguyên nhân: {diagnosis.diagnosedCause}</Text> : null}
      {diagnosis?.repairMethod ? (
        <Text style={muted}>
          {repairMethodLabel(diagnosis.repairMethod)}
          {diagnosis.repairMethod === 'ON_SITE' ? '' : diagnosis.repairMethodApproved ? ', đã duyệt' : ', chờ duyệt'}
        </Text>
      ) : null}
      {diagnosis?.evaluation ? <EvaluationSummary evaluation={diagnosis.evaluation} /> : null}
      <Text style={[styles.meta, { color: theme.text }]}>Chi phí: {staffCoverageLabel(item.coverage)}</Text>
      {item.coverageReason ? <Text style={muted}>{item.coverageReason}</Text> : null}
      {covered ? <Text style={muted}>Bảo hành chịu: {covered}</Text> : null}
      {payable ? <Text style={[styles.meta, { color: theme.text }]}>Khách trả: {payable}</Text> : null}
      {item.workResult ? <Text style={muted}>Kết quả: {item.workResult}</Text> : null}
      {diagnosis && canCorrect(diagnosis) ? (
        correcting ? (
          <CorrectionForm visit={visit} item={item} diagnosis={diagnosis} onClose={() => setCorrecting(false)} />
        ) : (
          <Button
            label="Chẩn đoán lại"
            icon="create-outline"
            variant={needsCorrection(diagnosis) ? 'primary' : 'secondary'}
            compact
            onPress={() => setCorrecting(true)}
          />
        )
      ) : null}
    </ListRow>
  )
}

function CorrectionForm({
  visit,
  item,
  diagnosis,
  onClose,
}: {
  visit: AfterSalesVisit
  item: ServiceItem
  diagnosis: ServiceItemDiagnosisView
  onClose: () => void
}) {
  const theme = useAppTheme()
  const [draft, setDraft] = useState(() => correctionDraft(diagnosis))
  const [text, setText] = useState(item.diagnosis)
  const [error, setError] = useState('')
  const send = usePickupWrite(visit.visitId, () =>
    visitService.correctDiagnosis(visit.visitId, item.itemId, correctionBody(draft, text)),
  )
  function submit() {
    const problem = text.trim() ? diagnosisError(draft) : 'Ghi chẩn đoán.'
    if (problem) return setError(problem)
    setError('')
    send
      .mutateAsync(undefined)
      .then(onClose)
      .catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Field
        label="Chẩn đoán"
        value={text}
        onChangeText={setText}
        multiline
        editable={!send.isPending}
        maxLength={ITEM_DIAGNOSIS_MAX}
      />
      <DiagnosisFields
        visitId={visit.visitId}
        asset={visit.assets.find((a) => a.assetId === item.assetId) ?? null}
        draft={draft}
        disabled={send.isPending}
        onChange={(patch) => {
          setDraft((d) => ({ ...d, ...patch }))
          setError('')
        }}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={send.isPending} onPress={onClose} />
        <Button label="Gửi chẩn đoán lại" icon="send-outline" compact loading={send.isPending} onPress={submit} />
      </View>
    </View>
  )
}

function SupplementaryForm({ visit, onClose }: { visit: AfterSalesVisit; onClose: () => void }) {
  const theme = useAppTheme()
  const [item, setItem] = useState(newItem)
  const [error, setError] = useState('')
  const add = useVisitWrite(visit.visitId, () => visitService.addSupplementaryItem(visit.visitId, itemBody(item)))
  function submit() {
    const problem = itemError(item)
    if (problem) return setError(problem)
    setError('')
    add
      .mutateAsync(undefined)
      .then(() => {
        Alert.alert('Đã thêm hạng mục', 'Quản lý xét chi phí rồi mới làm hạng mục này.')
        onClose()
      })
      .catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <ItemFields
        visitId={visit.visitId}
        assets={visit.assets}
        item={item}
        disabled={add.isPending}
        onChange={(patch) => {
          setItem((d) => ({ ...d, ...patch }))
          setError('')
        }}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={add.isPending} onPress={onClose} />
        <Button label="Thêm hạng mục" icon="add" compact loading={add.isPending} onPress={submit} />
      </View>
    </View>
  )
}

/** Điều khoản chụp trong hợp đồng của các thiết bị và phần thi công, mở khi cần tra */
function ContractWarranty({ context }: { context: VisitWarrantyContextView }) {
  const [open, setOpen] = useState(false)
  const all = [context.installationWarranty, ...context.assets.map((a) => a.contractWarranty)]
  const items = all.filter(
    (x, i): x is NonNullable<typeof x> =>
      x !== null && all.findIndex((y) => y?.warrantyItemId === x.warrantyItemId) === i,
  )
  return (
    <View style={styles.form}>
      <Button
        label={open ? 'Ẩn bảo hành theo hợp đồng' : 'Xem bảo hành theo hợp đồng'}
        icon="shield-checkmark-outline"
        variant="quiet"
        compact
        onPress={() => setOpen((x) => !x)}
      />
      {open ? (
        <WarrantySchedule
          schedule={{
            state: context.warrantyScheduleState,
            items,
            missingPolicyLines: items.filter((x) => x.status === 'POLICY_MISSING').map((x) => x.name),
          }}
        />
      ) : null}
    </View>
  )
}
