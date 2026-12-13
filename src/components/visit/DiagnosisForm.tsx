import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button, ChoiceGroup, Field, QueryState, StatusText } from '@/components/ui'
import { assetName } from '@/components/visit/VisitPickups'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { ITEM_DESCRIPTION_MAX, ITEM_DIAGNOSIS_MAX, ITEM_PARTS_MAX, type ItemDraft } from '@/lib/afterSalesVisit'
import type { DiagnosticFaultView, WarrantyEvaluationView } from '@/lib/api/businessV3'
import { visitService } from '@/lib/api/services'
import type { InstalledAsset } from '@/lib/api/types'
import { warrantyTypeLabel } from '@/lib/contract/warranty'
import {
  CAUSE_MAX,
  OBSERVED_MAX,
  REPAIR_METHODS,
  evaluationResult,
  faultScopes,
  missingConditions,
  reasonsText,
  type DiagnosisDraft,
} from '@/lib/diagnosis'
import { dateOf, formatDate } from '@/lib/format'
import { assetTypeLabel } from '@/lib/installation'
import { useAppTheme } from '@/theme/theme'

// Phần chẩn đoán của một hạng mục: mã lỗi từ danh mục theo loại thiết bị (hoặc lỗi thi công), hoặc ghi chưa xác định kèm hiện trạng;
// xem trước đánh giá bảo hành. Kỹ thuật viên ghi dữ kiện, không tự quyết định bảo hành: backend tự xét sau khi gửi

const METHODS = Object.entries(REPAIR_METHODS).map(([value, label]) => ({ value, label }))
const scopeLabel = (scope: string) => (scope === 'INSTALLATION' ? 'Lỗi thi công' : `Lỗi ${assetTypeLabel(scope)}`)

/** Kết quả đánh giá bảo hành backend trả về */
export function EvaluationSummary({ evaluation }: { evaluation: WarrantyEvaluationView }) {
  const theme = useAppTheme()
  const result = evaluationResult(evaluation.result)
  const missing = missingConditions(evaluation)
  return (
    <View>
      <StatusText tone={result.tone}>
        {result.label}
        {evaluation.warrantyType ? `: ${warrantyTypeLabel(evaluation.warrantyType)}` : ''}
      </StatusText>
      {evaluation.warrantyEndsAt ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Hạn bảo hành đến {formatDate(dateOf(evaluation.warrantyEndsAt))}
        </Text>
      ) : null}
      {evaluation.reasonCodes.length > 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>{reasonsText(evaluation)}</Text>
      ) : null}
      {missing.map((m) => (
        <Text key={m} style={[styles.meta, { color: theme.text }]}>
          Cần bổ sung: {m}
        </Text>
      ))}
    </View>
  )
}

function FaultSheet({
  scopes,
  onPick,
  onClose,
}: {
  scopes: string[]
  onPick: (fault: DiagnosticFaultView) => void
  onClose: () => void
}) {
  const theme = useAppTheme()
  const [scope, setScope] = useState(scopes[0] ?? 'INSTALLATION')
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setSearch(text.trim()), 300)
    return () => clearTimeout(id)
  }, [text])
  const faults = useQuery({
    queryKey: ['diagnostic-faults', scope, search],
    queryFn: () => visitService.faults(scope, search),
    staleTime: 60_000,
  })
  const items = (faults.data?.items ?? []).filter((f) => f.isActive)
  return (
    <BottomSheet
      visible
      title="Chọn mã lỗi"
      onClose={onClose}
      footer={<Button label="Đóng" variant="secondary" onPress={onClose} />}
    >
      {scopes.length > 1 ? (
        <ChoiceGroup
          label="Nhóm lỗi"
          value={scope}
          options={scopes.map((value) => ({ value, label: scopeLabel(value) }))}
          onChange={setScope}
        />
      ) : null}
      <Field label="Tìm mã hoặc tên lỗi" value={text} onChangeText={setText} autoCorrect={false} maxLength={100} />
      <QueryState loading={faults.isPending} error={faults.error} onRetry={() => void faults.refetch()} />
      {faults.isSuccess && items.length === 0 ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>
          Danh mục chưa có mã lỗi nào khớp. Đóng hộp này rồi chọn Chưa xác định được mã lỗi và ghi hiện trạng; quản lý
          sẽ phân loại.
        </Text>
      ) : null}
      {items.map((f) => (
        <Pressable
          key={f.faultId}
          accessibilityRole="button"
          onPress={() => onPick(f)}
          style={({ pressed }) => [
            styles.box,
            { gap: 2, borderColor: theme.border },
            pressed && { backgroundColor: theme.surfacePressed },
          ]}
        >
          <Text style={[styles.name, { color: theme.text }]}>
            {f.code} {f.name}
          </Text>
          {f.description ? <Text style={[styles.meta, { color: theme.textMuted }]}>{f.description}</Text> : null}
          {f.diagnosticConditions ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Cách nhận biết: {f.diagnosticConditions}</Text>
          ) : null}
        </Pressable>
      ))}
      {faults.data && faults.data.totalItems > faults.data.items.length ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Còn mã khác, gõ tên lỗi để lọc.</Text>
      ) : null}
    </BottomSheet>
  )
}

/** Xem trước đánh giá bảo hành của một mã lỗi; không lưu gì. Đổi mã hoặc thiết bị thì dựng lại bằng `key` */
function EvaluationPreview({
  visitId,
  assetId,
  faultCode,
}: {
  visitId: string
  assetId: string | null
  faultCode: string
}) {
  const theme = useAppTheme()
  const preview = useMutation({ mutationFn: () => visitService.evaluateWarranty(visitId, assetId, faultCode) })
  return (
    <View style={styles.form}>
      <Button
        label="Xem trước bảo hành"
        icon="shield-outline"
        variant="secondary"
        compact
        loading={preview.isPending}
        onPress={() => preview.mutate()}
      />
      {preview.data ? <EvaluationSummary evaluation={preview.data} /> : null}
      {preview.data ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Chỉ để xem trước. Hệ thống xét bảo hành khi bạn gửi kết quả kiểm tra.
        </Text>
      ) : null}
      {preview.error ? <Text style={[styles.error, { color: theme.danger }]}>{errorText(preview.error)}</Text> : null}
    </View>
  )
}

export function DiagnosisFields({
  visitId,
  asset,
  draft,
  disabled,
  onChange,
}: {
  visitId: string
  asset: InstalledAsset | null
  draft: DiagnosisDraft
  disabled?: boolean
  onChange: (patch: Partial<DiagnosisDraft>) => void
}) {
  const theme = useAppTheme()
  const [picking, setPicking] = useState(false)
  return (
    <View style={styles.form}>
      <ChoiceGroup
        label="Mã lỗi"
        value={draft.unresolved ? 'unresolved' : 'code'}
        options={[
          { value: 'code', label: 'Có trong danh mục' },
          { value: 'unresolved', label: 'Chưa xác định được mã lỗi' },
        ]}
        disabled={disabled}
        onChange={(value) => onChange({ unresolved: value === 'unresolved' })}
      />
      {!draft.unresolved ? (
        <>
          {draft.faultCode ? (
            <Text style={[styles.name, { color: theme.text }]}>
              {draft.faultCode} {draft.faultName}
            </Text>
          ) : null}
          <Button
            label={draft.faultCode ? 'Đổi mã lỗi' : 'Chọn mã lỗi'}
            icon="list-outline"
            variant="secondary"
            compact
            disabled={disabled}
            onPress={() => setPicking(true)}
          />
          {draft.faultCode ? (
            <EvaluationPreview
              key={`${asset?.assetId ?? ''}-${draft.faultCode}`}
              visitId={visitId}
              assetId={asset?.assetId ?? null}
              faultCode={draft.faultCode}
            />
          ) : null}
        </>
      ) : null}
      <Field
        label={draft.unresolved ? 'Hiện trạng bạn thấy' : 'Hiện trạng bạn thấy (không bắt buộc)'}
        value={draft.observedCondition}
        onChangeText={(observedCondition) => onChange({ observedCondition })}
        multiline
        editable={!disabled}
        maxLength={OBSERVED_MAX}
      />
      <Field
        label="Nguyên nhân (không bắt buộc)"
        value={draft.cause}
        onChangeText={(cause) => onChange({ cause })}
        editable={!disabled}
        maxLength={CAUSE_MAX}
      />
      <ChoiceGroup
        label={draft.unresolved ? 'Cách sửa đề xuất (không bắt buộc)' : 'Cách sửa đề xuất'}
        value={draft.repairMethod || null}
        options={METHODS}
        disabled={disabled}
        onChange={(value) => onChange({ repairMethod: value === draft.repairMethod ? '' : value })}
      />
      {draft.repairMethod === 'OFF_SITE' || draft.repairMethod === 'REPLACEMENT' ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Hệ thống xét bảo hành xong (phần không bảo hành thì khách đồng ý và trả tiền) rồi mới mang thiết bị đi hoặc
          thay thiết bị.
        </Text>
      ) : null}
      {picking ? (
        <FaultSheet
          scopes={faultScopes(asset)}
          onClose={() => setPicking(false)}
          onPick={(fault) => {
            onChange({ faultCode: fault.code, faultName: fault.name })
            setPicking(false)
          }}
        />
      ) : null}
    </View>
  )
}

/** Một hạng mục hỏng đầy đủ: thiết bị, tên, chẩn đoán, vật tư, mã lỗi. Dùng khi kiểm tra và khi phát hiện thêm lúc sửa */
export function ItemFields({
  visitId,
  assets,
  item,
  disabled,
  onChange,
}: {
  visitId: string
  assets: InstalledAsset[]
  item: ItemDraft
  disabled?: boolean
  onChange: (patch: Partial<ItemDraft>) => void
}) {
  const active = assets.filter((a) => a.status === 'ACTIVE')
  return (
    <View style={styles.form}>
      {active.length > 0 ? (
        <ChoiceGroup
          label="Thiết bị (bỏ trống nếu là lỗi thi công)"
          value={item.assetId || null}
          options={active.map((a) => ({ value: a.assetId, label: assetName(a) }))}
          disabled={disabled}
          // Mã lỗi theo loại thiết bị: đổi thiết bị thì chọn lại mã
          onChange={(assetId) =>
            onChange({ assetId: assetId === item.assetId ? '' : assetId, faultCode: '', faultName: '' })
          }
        />
      ) : null}
      <Field
        label="Tên hạng mục"
        value={item.description}
        onChangeText={(description) => onChange({ description })}
        editable={!disabled}
        maxLength={ITEM_DESCRIPTION_MAX}
      />
      <Field
        label="Chẩn đoán"
        value={item.diagnosis}
        onChangeText={(diagnosis) => onChange({ diagnosis })}
        multiline
        editable={!disabled}
        maxLength={ITEM_DIAGNOSIS_MAX}
      />
      <Field
        label="Vật tư cần"
        value={item.requiredParts}
        onChangeText={(requiredParts) => onChange({ requiredParts })}
        editable={!disabled}
        maxLength={ITEM_PARTS_MAX}
      />
      <DiagnosisFields
        visitId={visitId}
        asset={active.find((a) => a.assetId === item.assetId) ?? null}
        draft={item}
        disabled={disabled}
        onChange={onChange}
      />
    </View>
  )
}
