import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Button, Field, ListRow, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { useContractedEquipment, useMaterialWrite, useProducts } from '@/hooks/queries'
import { techInstallationService } from '@/lib/api/services'
import type { ContractedEquipment as ContractedView, ContractedItem, InstallationProject } from '@/lib/api/types'
import {
  MATERIAL_TEXT_MAX,
  formatDifference,
  formatQuantity,
  isMaterialProductType,
  parseQuantity,
  quantityInputValue,
} from '@/lib/materials'
import type { Tone } from '@/lib/status'
import { useAppTheme } from '@/theme/theme'

// Vật tư của hợp đồng đã ký so với số thực tế đã dùng (cáp, đầu nối...). Hợp đồng giá cố định nên chênh lệch chỉ để theo dõi,
// không chặn báo hoàn thành. Thiết bị (tấm pin, inverter, ...) nằm ở khối "Thiết bị đã lắp". Ghi, sửa, bỏ khi backend cho
// (canModifyAssets)

type Editing =
  | { kind: 'material'; productId: string; name: string; unit: string; usageId: string | null; actual: number | null }
  | { kind: 'remove-material'; name: string; usageId: string }
  | { kind: 'extra' }

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')
const qty = (value: number, unit: string) => `${formatQuantity(value)} ${unit}`.trim()

function difference(value: number | null, unit: string, flagged: boolean): { text: string; tone: Tone } {
  if (value === null) return { text: '', tone: 'neutral' }
  if (value === 0) return { text: 'Khớp', tone: 'success' }
  return { text: `${formatDifference(value)} ${unit}`.trim(), tone: flagged ? 'warning' : 'neutral' }
}

export function ContractedEquipment({ view }: { view: InstallationProject }) {
  const theme = useAppTheme()
  const query = useContractedEquipment(view.projectId)
  const [editing, setEditing] = useState<Editing | null>(null)
  const data = query.data
  const editable = Boolean(data?.canModifyAssets)
  const revision = Math.max(view.revision, data?.revision ?? 0)
  const materials = data?.items.filter((i) => i.trackingKind === 'MATERIAL') ?? []
  const extra = data?.uncontractedMaterials ?? []
  const close = () => setEditing(null)

  const row = (i: ContractedItem, last: boolean, actual: string, diff: { text: string; tone: Tone }) => (
    <ListRow key={i.productId} last={last}>
      <View style={styles.flex}>
        <Text style={[styles.name, { color: theme.text }]}>{i.name}</Text>
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Hợp đồng {qty(i.contractedQuantity, i.unit)}, {actual}
        </Text>
      </View>
      {diff.text ? <StatusText tone={diff.tone}>{diff.text}</StatusText> : null}
    </ListRow>
  )

  return (
    <Panel>
      <SectionTitle detail={data ? `Hợp đồng ${data.contractNumber}` : undefined}>Vật tư đã dùng</SectionTitle>
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {data ? (
        <>
          <View style={styles.heading}>
            <Text style={[styles.meta, styles.flex, { color: theme.textMuted }]}>
              Giá hợp đồng không đổi theo số thực tế.
            </Text>
            {editable ? (
              <Button
                label="Thêm ngoài hợp đồng"
                icon="add"
                variant="secondary"
                compact
                onPress={() => setEditing({ kind: 'extra' })}
              />
            ) : null}
          </View>
          {editing?.kind === 'extra' ? <ExtraForm data={data} revision={revision} onClose={close} /> : null}
          {materials.length === 0 && extra.length === 0 ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Hợp đồng không có vật tư, chưa ghi vật tư nào.
            </Text>
          ) : null}
          {[
            ...materials.map((i) => ({
              key: i.productId,
              item: i,
              productId: i.productId,
              name: i.name,
              unit: i.unit,
              usageId: i.materialUsageId,
              actual: i.actualQuantity,
            })),
            ...extra.map((m) => ({
              key: m.materialUsageId,
              item: null,
              productId: m.productId,
              name: m.name,
              unit: m.unit,
              usageId: m.materialUsageId,
              actual: m.actualQuantity,
            })),
          ].map((m) => (
            <View key={m.key}>
              {m.item ? (
                row(
                  m.item,
                  false,
                  m.actual === null ? 'chưa ghi' : `đã dùng ${qty(m.actual, m.unit)}`,
                  difference(m.item.quantityDifference, m.unit, false),
                )
              ) : (
                <ListRow>
                  <View style={styles.flex}>
                    <Text style={[styles.name, { color: theme.text }]}>{m.name}</Text>
                    <Text style={[styles.meta, { color: theme.textMuted }]}>
                      Ngoài hợp đồng, đã dùng {qty(m.actual ?? 0, m.unit)}
                    </Text>
                  </View>
                </ListRow>
              )}
              {editable ? (
                <View style={[styles.actions, styles.end]}>
                  {m.usageId ? (
                    <>
                      <Button
                        label="Sửa"
                        variant="secondary"
                        compact
                        onPress={() => setEditing({ kind: 'material', ...m })}
                      />
                      <Button
                        label="Bỏ ghi"
                        variant="danger"
                        compact
                        onPress={() => setEditing({ kind: 'remove-material', name: m.name, usageId: m.usageId! })}
                      />
                    </>
                  ) : (
                    <Button label="Ghi số dùng" compact onPress={() => setEditing({ kind: 'material', ...m })} />
                  )}
                </View>
              ) : null}
              {(editing?.kind === 'material' && editing.productId === m.productId) ||
              (editing?.kind === 'remove-material' && editing.usageId === m.usageId) ? (
                <MaterialForm projectId={view.projectId} revision={revision} editing={editing} onClose={close} />
              ) : null}
            </View>
          ))}
          {data.excludedLines.length > 0 ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Dịch vụ, không ghi:{' '}
              {data.excludedLines.map((l) => `${l.name} (${formatQuantity(l.quantity)} ${l.unit})`).join(', ')}
            </Text>
          ) : null}
        </>
      ) : null}
    </Panel>
  )
}

/** Ghi lần đầu / sửa số vật tư đã dùng, hoặc bỏ số đã ghi (về "chưa ghi") */
function MaterialForm({
  projectId,
  revision,
  editing,
  onClose,
}: {
  projectId: string
  revision: number
  editing: Extract<Editing, { kind: 'material' | 'remove-material' }>
  onClose: () => void
}) {
  const theme = useAppTheme()
  const removing = editing.kind === 'remove-material'
  const [usageId, setUsageId] = useState(editing.usageId)
  const [quantity, setQuantity] = useState(
    editing.kind === 'material' && editing.actual !== null ? quantityInputValue(editing.actual) : '',
  )
  const [text, setText] = useState('')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const save = useMaterialWrite(projectId, (q: number | null) => {
    if (removing) return techInstallationService.removeMaterial(projectId, usageId!, revision, text.trim())
    if (usageId)
      return techInstallationService.correctMaterial(projectId, usageId, {
        revision,
        quantity: q!,
        reason: text.trim(),
      })
    return techInstallationService.recordMaterial(projectId, {
      revision,
      productId: (editing as { productId: string }).productId,
      quantity: q!,
      note: text.trim() || null,
    })
  })
  const parsed = parseQuantity(quantity)
  const needsReason = removing || usageId !== null

  function submit() {
    setChecked(true)
    setError('')
    if ((!removing && parsed.value === null) || (needsReason && !text.trim())) return
    save
      .mutateAsync(removing ? null : parsed.value)
      .then(onClose)
      .catch((e: unknown) => {
        const code = (e as { code?: string }).code
        if (code === 'INSTALLATION_MATERIAL_UNCHANGED') return onClose()
        const existing = (e as { details?: { materialUsageId?: unknown } }).details?.materialUsageId
        if (code === 'INSTALLATION_MATERIAL_ALREADY_RECORDED' && typeof existing === 'string') setUsageId(existing)
        setError(errorText(e))
      })
  }

  return (
    <View style={styles.form}>
      {removing ? (
        <Text style={[styles.body, { color: theme.text }]}>Bỏ số đã ghi của {editing.name}?</Text>
      ) : (
        <Field
          label={`Số lượng thực tế (${editing.unit})`}
          hint="Không dùng thì nhập 0."
          value={quantity}
          onChangeText={setQuantity}
          keyboardType="decimal-pad"
          error={checked ? (parsed.error ?? undefined) : undefined}
        />
      )}
      <Field
        label={needsReason ? 'Lý do' : 'Ghi chú (không bắt buộc)'}
        value={text}
        onChangeText={setText}
        maxLength={MATERIAL_TEXT_MAX}
        error={checked && needsReason && !text.trim() ? 'Ghi lý do.' : undefined}
      />
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={save.isPending} onPress={onClose} />
        <Button
          label={removing ? 'Bỏ số đã ghi' : 'Lưu'}
          variant={removing ? 'danger' : 'primary'}
          compact
          loading={save.isPending}
          onPress={submit}
        />
      </View>
      {error ? <Text style={[styles.meta, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

/** Vật tư ngoài hợp đồng: chọn trong danh mục các loại vật tư đang bán, trừ vật tư đã có trong bảng */
function ExtraForm({ data, revision, onClose }: { data: ContractedView; revision: number; onClose: () => void }) {
  const theme = useAppTheme()
  const products = useProducts('')
  const taken = new Set([
    ...data.items.map((i) => i.productId),
    ...(data.uncontractedMaterials ?? []).map((m) => m.productId),
  ])
  const options = (products.data?.items ?? []).filter(
    (p) =>
      p.id &&
      !taken.has(p.id) &&
      (!p.status || p.status.trim().toUpperCase() === 'ACTIVE') &&
      isMaterialProductType(p.productType),
  )
  const [productId, setProductId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const product = options.find((p) => p.id === productId)
  const parsed = parseQuantity(quantity)
  const save = useMaterialWrite(data.projectId, (q: number) =>
    techInstallationService.recordMaterial(data.projectId, {
      revision,
      productId: productId!,
      quantity: q,
      note: note.trim() || null,
    }),
  )

  function submit() {
    setChecked(true)
    setError('')
    if (!product || parsed.value === null) return
    save
      .mutateAsync(parsed.value)
      .then(onClose)
      .catch((e: unknown) => setError(errorText(e)))
  }

  return (
    <View style={styles.form}>
      <QueryState loading={products.isPending} error={products.error} onRetry={() => void products.refetch()} />
      {products.isSuccess && options.length === 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Danh mục chưa có vật tư nào khác đang bán.</Text>
      ) : null}
      {options.map((p, i) => {
        const selected = p.id === productId
        return (
          <ListRow
            key={p.id}
            last={i === options.length - 1}
            onPress={() => setProductId(p.id!)}
            accessibilityLabel={`Chọn ${p.name}`}
            style={selected ? { backgroundColor: theme.brandSoft } : undefined}
          >
            <View style={styles.flex}>
              <Text style={[styles.name, { color: selected ? theme.brandText : theme.text }]}>{p.name}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {[p.sku, p.unit].filter(Boolean).join(', ')}
              </Text>
            </View>
          </ListRow>
        )
      })}
      {checked && !product ? (
        <Text style={[styles.meta, { color: theme.danger }]}>Chọn vật tư trong danh mục.</Text>
      ) : null}
      <Field
        label={`Số lượng thực tế${product?.unit ? ` (${product.unit})` : ''}`}
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="decimal-pad"
        error={checked ? (parsed.error ?? undefined) : undefined}
      />
      <Field label="Ghi chú (không bắt buộc)" value={note} onChangeText={setNote} maxLength={MATERIAL_TEXT_MAX} />
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={save.isPending} onPress={onClose} />
        <Button label="Lưu" compact loading={save.isPending} onPress={submit} />
      </View>
      {error ? <Text style={[styles.meta, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 15, lineHeight: 21 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  end: { justifyContent: 'flex-end', paddingVertical: 6 },
  form: { gap: 8, paddingVertical: 8 },
})
