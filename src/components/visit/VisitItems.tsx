import { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { WarrantySchedule } from '@/components/contract/WarrantySchedule'
import { PurchasedPackages } from '@/components/packages/PurchasedPackages'
import { Button, ChoiceGroup, Field, ListRow, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { DiagnosisFields, EvaluationSummary, ItemFields } from '@/components/visit/DiagnosisForm'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { usePickupWrite, useVisitWrite } from '@/hooks/queries'
import { ITEM_DIAGNOSIS_MAX, canAddItem, itemBody, itemError, itemStatus, newItem } from '@/lib/afterSalesVisit'
import type { ServiceItemDiagnosisView, VisitWarrantyContextView } from '@/lib/api/businessV3'
import { visitService } from '@/lib/api/services'
import type { AfterSalesVisit, ServiceItem } from '@/lib/api/types'
import { ApiError } from '@/lib/api/errors'
import { remediesText, warrantyTypeLabel } from '@/lib/contract/warranty'
import {
  FACT_REASON_MAX,
  canCorrect,
  canRecordFacts,
  correctionBody,
  correctionDraft,
  diagnosisError,
  diagnosisState,
  emptyFact,
  entitlementLabel,
  factBody,
  factError,
  factLabel,
  factNeedsEvidence,
  factOutcomes,
  factPolicyText,
  factWarrantyTypes,
  factsFor,
  missingInformationText,
  needsCorrection,
  repairMethodLabel,
  type FactDraft,
} from '@/lib/diagnosis'
import { formatMoment } from '@/lib/format'
import { isReplacementSale } from '@/lib/serviceQuotation'
import { staffCoverageLabel } from '@/lib/serviceRequest'
import { useAppTheme } from '@/theme/theme'

// Hạng mục của yêu cầu như backend đang ghi: mã lỗi, kết quả tự xét bảo hành (được bảo hành, không thuộc bảo hành, cần bổ sung thông
// tin), phần bảo hành chịu và phần khách trả. Kỹ thuật viên bổ sung ảnh / cách sửa, chẩn đoán lại, hoặc bấm xét lại; ghi dữ kiện là tuỳ
// chọn; backend quyết định,
// không có bước chờ quản lý duyệt. Phát hiện thêm lỗi khi đang sửa thì thêm hạng mục, backend tự xét như hạng mục khác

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
  const undecided = (warranty.data?.items ?? []).some((d) => d.status === 'OPEN' && d.coverage === 'PENDING')
  return (
    <Panel>
      <SectionTitle detail={`${visit.items.length} hạng mục`}>Hạng mục</SectionTitle>
      {visit.items.map((item, i) => (
        <ItemRow
          key={item.itemId}
          visit={visit}
          item={item}
          diagnosis={warranty.data?.items.find((d) => d.itemId === item.itemId)}
          revision={warranty.data?.requestRevision}
          last={i === visit.items.length - 1}
        />
      ))}
      {undecided && visit.assignmentStatus === 'ACCEPTED' ? <Reevaluate visit={visit} /> : null}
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
  revision,
  last,
}: {
  visit: AfterSalesVisit
  item: ServiceItem
  diagnosis: ServiceItemDiagnosisView | undefined
  /** `requestRevision` của bối cảnh bảo hành: gửi làm `expectedRevision` khi ghi dữ kiện */
  revision: number | undefined
  last: boolean
}) {
  const theme = useAppTheme()
  const [correcting, setCorrecting] = useState(false)
  const [recording, setRecording] = useState(false)
  const status = itemStatus(item.status)
  const state = diagnosis ? diagnosisState(diagnosis) : null
  const outcome = entitlementLabel(diagnosis?.entitlementOutcome ?? item.entitlementOutcome, item.coverage)
  const missing =
    (diagnosis?.entitlementOutcome ?? item.entitlementOutcome) === 'INSUFFICIENT_INFORMATION'
      ? missingInformationText(diagnosis?.missingInformation, warrantyTypeLabel)
      : []
  const open = visit.assignmentStatus === 'ACCEPTED' && (visit.status === 'IN_PROGRESS' || visit.status === 'REPORTED')
  const payable = remediesText(item.payableRemedies ?? diagnosis?.payableRemedies)
  const covered = remediesText(item.coveredRemedies)
  const muted = [styles.meta, { color: theme.textMuted }]
  // Thay thiết bị khách trả tiền thiết bị: không báo giá, khách mua thiết bị mới theo hợp đồng mới (9bff5a9)
  const sale = item.status === 'OPEN' && isReplacementSale(item, diagnosis?.repairMethod)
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
      {diagnosis?.repairMethod ? <Text style={muted}>{repairMethodLabel(diagnosis.repairMethod)}</Text> : null}
      {outcome ? (
        <View>
          <StatusText tone={outcome.tone}>{outcome.label}</StatusText>
          {sale ? (
            <Text style={muted}>
              Phải thay thiết bị có phí: không báo giá; hỏi khách có mua thiết bị mới ở mục Thiết bị hư hỏng.
            </Text>
          ) : outcome.action && item.status !== 'DONE' ? (
            <Text style={muted}>{outcome.action}</Text>
          ) : null}
        </View>
      ) : null}
      {missing.map((m) => (
        <Text key={m} style={[styles.meta, { color: theme.text }]}>
          Còn thiếu: {m}
        </Text>
      ))}
      {diagnosis?.evaluation && diagnosis.coverage === 'PENDING' ? (
        <EvaluationSummary evaluation={diagnosis.evaluation} />
      ) : null}
      {diagnosis?.replacementEvaluation ? (
        <Text style={muted}>
          Đổi mới miễn phí:{' '}
          {diagnosis.replacementEvaluation.result === 'ELIGIBLE'
            ? 'đủ điều kiện'
            : diagnosis.replacementEvaluation.result === 'NOT_ELIGIBLE'
              ? 'không đủ điều kiện'
              : 'cần bổ sung thông tin'}
          {diagnosis.replacementEvaluation.replacementEndsAt
            ? `, hạn đổi mới đến ${formatMoment(diagnosis.replacementEvaluation.replacementEndsAt)}`
            : ''}
        </Text>
      ) : null}
      <Text style={[styles.meta, { color: theme.text }]}>Chi phí: {staffCoverageLabel(item.coverage)}</Text>
      {item.coverageReason ? <Text style={muted}>{item.coverageReason}</Text> : null}
      {covered ? <Text style={muted}>Bảo hành chịu: {covered}</Text> : null}
      {payable ? <Text style={[styles.meta, { color: theme.text }]}>Khách trả: {payable}</Text> : null}
      {item.workResult ? <Text style={muted}>Kết quả: {item.workResult}</Text> : null}
      {open && diagnosis && revision !== undefined && canRecordFacts(diagnosis) ? (
        recording ? (
          <FactForm visit={visit} diagnosis={diagnosis} revision={revision} onClose={() => setRecording(false)} />
        ) : (
          <Button
            label="Ghi điều kiểm tra thấy (không bắt buộc)"
            icon="clipboard-outline"
            variant="secondary"
            compact
            onPress={() => setRecording(true)}
          />
        )
      ) : null}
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
        Alert.alert('Đã thêm hạng mục', 'Hệ thống đã xét bảo hành hạng mục này; xem kết quả ở danh sách hạng mục.')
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

/** Xét lại bảo hành các hạng mục chưa quyết định theo dữ kiện đã có (sau khi kích hoạt bảo hành, hoặc yêu cầu lập trước bản này) */
function Reevaluate({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const run = usePickupWrite(visit.visitId, () => visitService.reevaluateEntitlement(visit.visitId))
  return (
    <View style={styles.form}>
      <Button
        label="Xét lại bảo hành"
        icon="refresh-outline"
        variant="secondary"
        compact
        loading={run.isPending}
        onPress={() => {
          setError('')
          setNotice('')
          run
            .mutateAsync(undefined)
            .then((outcomes) => {
              const decided = outcomes.filter((o) => o.outcome === 'DECIDED').length
              setNotice(
                decided > 0
                  ? `Đã xét lại: ${decided} hạng mục có kết quả.`
                  : 'Đã xét lại: chưa đủ thông tin để quyết định thêm hạng mục nào.',
              )
            })
            .catch((e: unknown) => setError(errorText(e)))
        }}
      />
      {notice ? <Text style={[styles.meta, { color: theme.textMuted }]}>{notice}</Text> : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

/**
 * Ghi một dữ kiện kiểm tra (không bắt buộc, f302d0d): loại bảo hành có điều khoản trong hợp đồng, dữ kiện, kết quả, ảnh bằng chứng của yêu cầu và lý do. Backend tự
 * xét lại và trả bối cảnh mới; lệch revision thì tải lại để ghi theo bản mới nhất
 */
function FactForm({
  visit,
  diagnosis,
  revision,
  onClose,
}: {
  visit: AfterSalesVisit
  diagnosis: ServiceItemDiagnosisView
  revision: number
  onClose: () => void
}) {
  const theme = useAppTheme()
  const types = factWarrantyTypes(diagnosis)
  const [draft, setDraft] = useState<FactDraft>(() => emptyFact(types.length === 1 ? types[0] : ''))
  const [error, setError] = useState('')
  const send = usePickupWrite(visit.visitId, (body: FactDraft) =>
    visitService.recordFact(visit.visitId, diagnosis.itemId, factBody(body, revision)),
  )
  const update = (patch: Partial<FactDraft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setError('')
  }
  const facts = draft.warrantyType ? factsFor(diagnosis, draft.warrantyType) : []
  const policy = draft.fact ? factPolicyText(diagnosis, draft.warrantyType, draft.fact) : null
  const needsEvidence = factNeedsEvidence(draft.fact, draft.outcome)

  function submit() {
    const problem = factError(draft)
    if (problem) return setError(problem)
    send
      .mutateAsync(draft)
      .then(onClose)
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === 'AFTER_SALES_STALE_REVISION')
          return setError('Yêu cầu vừa được cập nhật. Đã tải lại, kiểm tra kết quả mới rồi ghi lại nếu còn cần.')
        setError(errorText(e))
      })
  }

  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Không bắt buộc: hệ thống tự xét bảo hành từ chẩn đoán và ảnh. Chỉ ghi khi kiểm tra thấy điều làm mất bảo hành
        (có loại trừ, không đạt điều kiện, không phải lỗi sản xuất, thiếu bằng chứng).
      </Text>
      {types.length > 1 ? (
        <ChoiceGroup
          label="Loại bảo hành"
          value={draft.warrantyType || null}
          options={types.map((t) => ({ value: t, label: warrantyTypeLabel(t) }))}
          disabled={send.isPending}
          onChange={(warrantyType) => update({ warrantyType, fact: '', outcome: '', evidenceIds: [] })}
        />
      ) : null}
      {facts.length > 0 ? (
        <ChoiceGroup
          label="Dữ kiện"
          value={draft.fact || null}
          options={facts.map((f) => ({ value: f, label: factLabel(f) }))}
          disabled={send.isPending}
          onChange={(fact) => update({ fact, outcome: '', evidenceIds: [] })}
        />
      ) : null}
      {policy ? <Text style={[styles.meta, { color: theme.textMuted }]}>Hợp đồng ghi: {policy}</Text> : null}
      {draft.fact ? (
        <ChoiceGroup
          label="Kết quả kiểm tra"
          value={draft.outcome || null}
          options={factOutcomes(draft.fact)}
          disabled={send.isPending}
          onChange={(outcome) => update({ outcome })}
        />
      ) : null}
      {draft.fact && visit.evidence.length > 0 ? (
        <View style={styles.form}>
          <Text style={[styles.meta, { color: theme.text }]}>
            {needsEvidence ? 'Ảnh bằng chứng (bắt buộc)' : 'Ảnh bằng chứng (không bắt buộc)'}
          </Text>
          <View style={styles.actions}>
            {visit.evidence.map((e, i) => {
              const picked = draft.evidenceIds.includes(e.evidenceId)
              return (
                <Button
                  key={e.evidenceId}
                  label={`Ảnh ${i + 1}${e.caption ? `: ${e.caption}` : ''}`}
                  icon={picked ? 'checkmark-circle' : 'ellipse-outline'}
                  variant={picked ? 'primary' : 'secondary'}
                  compact
                  disabled={send.isPending}
                  onPress={() =>
                    update({
                      evidenceIds: picked
                        ? draft.evidenceIds.filter((x) => x !== e.evidenceId)
                        : [...draft.evidenceIds, e.evidenceId],
                    })
                  }
                />
              )
            })}
          </View>
        </View>
      ) : null}
      {draft.fact && visit.evidence.length === 0 ? (
        <Text style={[styles.meta, { color: theme.warning }]}>
          Yêu cầu chưa có ảnh. Chụp ảnh ở mục Ảnh hiện trường.
        </Text>
      ) : null}
      <Field
        label="Bạn thấy gì (lý do)"
        value={draft.reason}
        onChangeText={(reason) => update({ reason })}
        multiline
        maxLength={FACT_REASON_MAX}
        editable={!send.isPending}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={send.isPending} onPress={onClose} />
        <Button label="Ghi dữ kiện" icon="send-outline" compact loading={send.isPending} onPress={submit} />
      </View>
    </View>
  )
}

/**
 * Ba phần tách riêng: bảo hành gốc và đổi mới miễn phí (điều khoản chụp trong hợp đồng), gói dịch vụ đã mua (kỳ gói không cộng vào bảo
 * hành gốc). Mở khi cần tra
 */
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
        <>
          <WarrantySchedule
            schedule={{
              state: context.warrantyScheduleState,
              items,
              missingPolicyLines: items.filter((x) => x.status === 'POLICY_MISSING').map((x) => x.name),
            }}
          />
          <SectionTitle>Gói dịch vụ đã mua</SectionTitle>
          <PurchasedPackages packages={context.purchasedPackages} />
        </>
      ) : null}
    </View>
  )
}
