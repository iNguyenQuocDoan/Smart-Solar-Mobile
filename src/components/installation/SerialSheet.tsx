import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button, ChoiceGroup, Field, ListRow, QueryState } from '@/components/ui'
import { useInstallationWrite, useProducts, useTechInstallation } from '@/hooks/queries'
import { ApiError } from '@/lib/api/client'
import { techInstallationService } from '@/lib/api/services'
import type { ContractedEquipment, InstallationProject } from '@/lib/api/types'
import { assetTypeLabel } from '@/lib/installation'
import { assetCorrectionBody, keyForAttempt, newIdempotencyKey } from '@/lib/materials'
import { clearSerialDraft, loadSerialDraft, saveSerialDraft } from '@/lib/serialDraftStorage'
import {
  CORRECTION_REASON_MAX,
  POSITION_MAX,
  checkSerialInput,
  draftHasInput,
  expandSerialRange,
  lotProgress,
  lotStep,
  registrationFailure,
  serialKey,
  serialPreview,
  serialRequest,
  serialRequired,
  splitSerialList,
  type SerialDraft,
  type SerialErrors,
  type SerialMode,
} from '@/lib/serials'
import { ASSET_TYPES, catalogIdentity, productsForAsset, typeQuota, type EquipmentCard } from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Ghi thiết bị đã lắp theo serial thật: chọn thiết bị, chọn cách ghi (từng thiết bị, danh sách, dải, số lượng tạm), nhập, xem lại
// rồi ghi. Bổ sung serial cho một lô đếm số: kiểm tra serial trước, bỏ / giảm lô (cần lý do, theo revision mới nhất), rồi ghi
// serial. Hai bước không gộp được thành một lệnh: bỏ lô xong mà ghi serial lỗi thì nháp giữ nguyên serial và ghi lại được.
// Mọi chữ đã nhập lưu nháp trên máy; chỉ báo đã ghi khi backend trả về

type Asset = InstallationProject['assets'][number]

export type SerialTarget =
  | { kind: 'card'; card: EquipmentCard }
  | { kind: 'lot'; card: EquipmentCard; lot: Asset }
  | { kind: 'other' }
  | { kind: 'draft'; draft: SerialDraft }

const DEFAULT_REASON = 'Thay lô đếm số bằng serial thực tế trên nhãn'

const emptyInput = {
  single: '',
  list: '',
  range: { prefix: '', start: '', end: '', suffix: '' },
  quantity: '',
  position: '',
  reason: DEFAULT_REASON,
  lot: null,
  lotDone: false,
  attempt: null,
}

function freshDraft(projectId: string, target: Exclude<SerialTarget, { kind: 'draft' }>): SerialDraft {
  if (target.kind === 'other')
    return {
      ...emptyInput,
      projectId,
      product: { assetType: 'PANEL', productId: null, manufacturer: '', model: '' },
      label: '',
      unit: '',
      mode: 'single',
    }
  const { card } = target
  const base = {
    ...emptyInput,
    projectId,
    product: {
      assetType: card.assetType,
      productId: card.productId,
      manufacturer: card.manufacturer,
      model: card.model,
    },
    label: card.name,
    unit: card.unit,
  }
  if (target.kind === 'lot')
    return {
      ...base,
      mode: target.lot.quantity > 1 ? 'list' : 'single',
      position: target.lot.positionCode ?? '',
      lot: { assetId: target.lot.assetId, quantity: target.lot.quantity },
    }
  return { ...base, mode: card.assetType === 'PANEL' ? 'range' : 'single' }
}

const sameTarget = (a: SerialDraft, b: SerialDraft) =>
  a.product.productId === b.product.productId &&
  a.product.assetType === b.product.assetType &&
  (a.lot?.assetId ?? null) === (b.lot?.assetId ?? null)

const typeWord = (assetType: string) => assetTypeLabel(assetType).toLowerCase()

export function SerialSheet({
  view,
  contracted,
  target,
  onClose,
  onDone,
}: {
  view: InstallationProject
  contracted: ContractedEquipment | undefined
  /** Mỗi lần mở là một hộp mới (màn đặt `key` khác nhau) */
  target: SerialTarget
  onClose: () => void
  /** Backend đã nhận: câu báo cho màn */
  onDone: (text: string) => void
}) {
  const theme = useAppTheme()
  const live = useTechInstallation(view.projectId)
  const write = useInstallationWrite(view.projectId, (run: () => Promise<InstallationProject>) => run())
  const [opened] = useState(() => (target.kind === 'draft' ? target.draft : freshDraft(view.projectId, target)))
  const [draft, setDraftState] = useState<SerialDraft>(opened)
  // Nháp đã lưu được đọc xong thì mới lưu đè, để không xoá mất nháp cũ
  const [loading, setLoading] = useState(target.kind !== 'draft')
  const [phase, setPhase] = useState<'edit' | 'review'>('edit')
  const [checked, setChecked] = useState(false)
  const [serverErrors, setServerErrors] = useState<SerialErrors>({})
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  // Bản mới nhất cho các bước gửi chạy nối nhau (state trong một lần bấm chưa kịp cập nhật)
  const draftRef = useRef<SerialDraft>(opened)
  const finished = useRef(false)

  // Chỉ gọi trong xử lý sự kiện / lệnh gửi, không gọi lúc render
  function setDraft(next: SerialDraft) {
    draftRef.current = next
    setDraftState(next)
  }

  // Mở hộp: lấy nháp đã lưu nếu cùng thiết bị (hoặc nháp đã bỏ lô mà chưa ghi serial: phải ghi xong trước)
  useEffect(() => {
    if (target.kind === 'draft') return
    let alive = true
    void loadSerialDraft(view.projectId).then((stored) => {
      if (!alive) return
      setLoading(false)
      if (!stored || !draftHasInput(stored)) return
      if (sameTarget(stored, opened)) {
        draftRef.current = stored
        setDraftState(stored)
      } else if (stored.lotDone) {
        draftRef.current = stored
        setDraftState(stored)
        setNotice('Lần trước đã bỏ lô nhưng serial chưa ghi được. Ghi xong phần này trước.')
      }
    })
    return () => {
      alive = false
    }
  }, [target.kind, view.projectId, opened])

  // Lưu nháp sau mỗi lần sửa (chậm 0,4 giây để không ghi mỗi phím)
  useEffect(() => {
    if (loading) return
    const timer = setTimeout(() => {
      if (!finished.current && draftHasInput(draft)) void saveSerialDraft(draft)
    }, 400)
    return () => clearTimeout(timer)
  }, [draft, loading])

  const current = live.data ?? view
  const items = contracted?.items ?? null
  const quota = typeQuota(current.assets, items, draft.product.assetType)
  const registered = useMemo(
    () =>
      new Set(current.assets.filter((a) => a.serialNumber).map((a) => serialKey(a.manufacturer, a.serialNumber!))),
    [current.assets],
  )
  const converting = Boolean(draft.lot) && !draft.lotDone
  const check = useMemo(
    () =>
      checkSerialInput(draft.product.productId ? draft.product : null, draft, {
        remaining: quota.remaining,
        lotUnits: converting ? draft.lot!.quantity : null,
        registered,
      }),
    [draft, quota.remaining, converting, registered],
  )
  const errors: SerialErrors = { ...(checked ? check.errors : {}), ...serverErrors }
  const required = serialRequired(draft.product.assetType)

  function update(patch: Partial<SerialDraft>) {
    setDraft({ ...draftRef.current, ...patch })
    setServerErrors({})
    setMessage('')
  }

  function close() {
    const d = draftRef.current
    if (!finished.current && draftHasInput(d)) void saveSerialDraft(d)
    onClose()
  }

  function review() {
    setChecked(true)
    if (Object.keys(check.errors).length === 0) setPhase('review')
  }

  async function markLotDone() {
    const next = { ...draftRef.current, lotDone: true }
    setDraft(next)
    await saveSerialDraft(next)
  }

  /** Bỏ / giảm lô trước khi ghi serial. Trả true khi lô đã đúng như sau bước đó */
  async function runLotStep(units: number): Promise<boolean> {
    const d = draftRef.current
    const lot = d.lot!
    const now = current.assets.find((a) => a.assetId === lot.assetId) ?? null
    const state = lotProgress(lot.quantity, now, units)
    if (state === 'done') return markLotDone().then(() => true)
    if (state === 'changed') {
      setMessage('Lô này vừa được sửa ở nơi khác. Đóng hộp, xem lại thiết bị rồi bổ sung serial lại.')
      return false
    }
    const step = lotStep(lot.quantity, units)
    const revision = Math.max(current.revision, contracted?.revision ?? 0)
    try {
      await write.mutateAsync(() =>
        step.kind === 'remove'
          ? techInstallationService.removeAsset(view.projectId, lot.assetId, revision, d.reason.trim())
          : techInstallationService.correctAsset(
              view.projectId,
              lot.assetId,
              assetCorrectionBody(now!, { quantity: step.quantity, positionCode: now!.positionCode ?? '' }, revision, d.reason),
            ),
      )
      await markLotDone()
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        // Lệnh có thể đã chạy mà mất phản hồi: tải lại rồi xem lô
        const fresh = (await live.refetch()).data
        const after = fresh?.assets.find((a) => a.assetId === lot.assetId) ?? null
        if (fresh && lotProgress(lot.quantity, after, units) === 'done') return markLotDone().then(() => true)
        setMessage(
          fresh
            ? 'Mất kết nối khi bỏ lô, lô vẫn còn nguyên. Bấm ghi lại khi có mạng.'
            : 'Mất kết nối, chưa rõ lô đã được bỏ chưa. Bấm ghi lại khi có mạng: app sẽ kiểm tra trước.',
        )
        return false
      }
      setMessage(e instanceof Error ? e.message : 'Chưa bỏ được lô. Thử lại.')
      return false
    }
  }

  async function register(serials: string[], units: number) {
    const d = draftRef.current
    const request = serialRequest(d.product, d, serials, units)
    const attempt = keyForAttempt(d.attempt, JSON.stringify(request), newIdempotencyKey)
    const next = { ...d, attempt }
    setDraft(next)
    await saveSerialDraft(next)
    try {
      await write.mutateAsync(() =>
        request.endpoint === 'assets'
          ? techInstallationService.addAssets(view.projectId, request.body.assets, attempt.key)
          : techInstallationService.addSerialBatch(view.projectId, request.body, attempt.key),
      )
      finished.current = true
      await clearSerialDraft(view.projectId)
      onDone(
        d.mode === 'lot'
          ? `Đã ghi tạm ${units} ${d.unit || typeWord(d.product.assetType)} chưa có serial.`
          : `Đã ghi ${serialPreview(serials)}.`,
      )
    } catch (e) {
      const failure = registrationFailure(e instanceof ApiError ? e : { message: String(e) }, d.mode)
      if (failure.newKey) {
        const reset = { ...draftRef.current, attempt: null }
        setDraft(reset)
      }
      setServerErrors(failure.errors)
      setMessage(
        `${draftRef.current.lotDone && draftRef.current.lot ? 'Lô đã được bỏ nhưng serial chưa ghi được. ' : ''}${failure.message}`.trim(),
      )
      if (Object.keys(failure.errors).length > 0) setPhase('edit')
    }
  }

  async function submit() {
    if (busy) return
    if (Object.keys(check.errors).length > 0) {
      setChecked(true)
      return setPhase('edit')
    }
    if (converting && !draft.reason.trim()) return setMessage('Ghi lý do bỏ lô.')
    setBusy(true)
    setMessage('')
    try {
      if (converting && !(await runLotStep(check.units))) return
      await register(check.serials, check.units)
    } finally {
      setBusy(false)
    }
  }

  const modes: { value: SerialMode; label: string }[] = [
    { value: 'single', label: 'Từng thiết bị' },
    { value: 'list', label: 'Danh sách serial' },
    { value: 'range', label: 'Dải serial' },
    ...(draft.lot ? [] : [{ value: 'lot' as const, label: required ? 'Ghi số lượng tạm' : 'Theo số lượng' }]),
  ]
  const units = check.units
  const preview =
    draft.mode === 'lot' ? (units ? `Lô ${units} ${draft.unit || typeWord(draft.product.assetType)}, chưa có serial` : '') : serialPreview(check.serials)
  const step = draft.lot ? lotStep(draft.lot.quantity, units) : null
  // Bổ sung serial cho lô: tổng không đổi (bỏ lô rồi ghi đúng số đó); bỏ lô xong thì số đã ghi đã giảm, cộng lại phần sắp ghi
  const after = quota.authorized !== null ? quota.registered + (converting ? 0 : units) : null

  return (
    <BottomSheet
      visible
      title={draft.lot ? 'Bổ sung serial' : 'Ghi thiết bị đã lắp'}
      busy={busy}
      onClose={close}
      footer={
        phase === 'edit' ? (
          <>
            <View style={styles.flex}>
              <Button label="Thôi" variant="secondary" onPress={close} />
            </View>
            <View style={styles.flex}>
              <Button label="Xem lại" disabled={loading} onPress={review} />
            </View>
          </>
        ) : (
          <>
            <View style={styles.flex}>
              <Button label="Sửa lại" variant="secondary" disabled={busy} onPress={() => setPhase('edit')} />
            </View>
            <View style={styles.flex}>
              <Button
                label={draft.mode === 'lot' ? `Ghi lô ${units}` : `Ghi ${units} serial`}
                icon="save-outline"
                loading={busy}
                onPress={() => void submit()}
              />
            </View>
          </>
        )
      }
    >
      {notice ? <Text style={[styles.body, { color: theme.warning }]}>{notice}</Text> : null}
      {draft.lot && draft.lotDone ? (
        <Text style={[styles.body, { color: theme.warning }]}>Lô đã được bỏ. Ghi serial để hoàn tất.</Text>
      ) : null}

      {phase === 'edit' ? (
        <>
          {draft.product.productId || target.kind !== 'other' ? (
            <View style={styles.summary}>
              <Text style={[styles.name, { color: theme.text }]}>{draft.label || assetTypeLabel(draft.product.assetType)}</Text>
              {quota.authorized !== null ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  {assetTypeLabel(quota.assetType)} theo hợp đồng {quota.authorized}, đã ghi {quota.registered}
                  {required ? `, có serial ${quota.serialized}` : ''}. Còn được ghi{' '}
                  {Math.max(0, quota.remaining ?? 0)}.
                </Text>
              ) : null}
              {draft.lot && !draft.lotDone ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  Thay lô {draft.lot.quantity} {draft.unit || typeWord(draft.product.assetType)} chưa có serial bằng serial trên nhãn.
                </Text>
              ) : null}
              {target.kind === 'other' ? (
                <Button
                  label="Chọn sản phẩm khác"
                  variant="quiet"
                  compact
                  onPress={() =>
                    update({ product: { ...draft.product, productId: null, manufacturer: '', model: '' }, label: '' })
                  }
                />
              ) : null}
            </View>
          ) : (
            <ProductPicker draft={draft} contracted={contracted} onPick={update} error={errors.productId} />
          )}

          {draft.product.productId ? (
            <>
              <ChoiceGroup
                label="Cách ghi"
                value={draft.mode}
                options={modes}
                onChange={(mode) => {
                  setChecked(false)
                  update({ mode })
                }}
              />
              <SerialInputs draft={draft} errors={errors} update={update} />
              {errors.productId ? <Text style={[styles.meta, { color: theme.danger }]}>{errors.productId}</Text> : null}
              {draft.mode === 'lot' && required ? (
                <Text style={[styles.meta, { color: theme.warning }]}>
                  Chỉ là ghi tạm: phải bổ sung serial từng {typeWord(draft.product.assetType)} trước khi báo hoàn thành.
                </Text>
              ) : null}
              <Field
                label="Vị trí lắp (không bắt buộc)"
                value={draft.position}
                onChangeText={(position) => update({ position })}
                maxLength={POSITION_MAX}
                placeholder="Ví dụ: Mái A"
              />
            </>
          ) : null}
        </>
      ) : (
        <View style={styles.summary}>
          <Text style={[styles.name, { color: theme.text }]}>{draft.label}</Text>
          <Text style={[styles.preview, { color: theme.text }]}>{preview}</Text>
          {draft.position.trim() ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Vị trí: {draft.position.trim()}</Text>
          ) : null}
          {after !== null ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Sau khi ghi: {after}/{quota.authorized} {typeWord(quota.assetType)}
              {required && draft.mode !== 'lot' ? `, có serial ${quota.serialized + units}/${quota.authorized}` : ''}.
            </Text>
          ) : null}
          {step && !draft.lotDone ? (
            <>
              <Text style={[styles.body, { color: theme.text }]}>
                {step.kind === 'remove'
                  ? `Lô ${draft.lot!.quantity} ${draft.unit || typeWord(draft.product.assetType)} sẽ được xoá, thay bằng ${units} serial.`
                  : `Lô ${draft.lot!.quantity} giảm còn ${step.quantity}, phần còn lại bổ sung serial sau.`}
              </Text>
              <Field
                label="Lý do bỏ lô"
                value={draft.reason}
                onChangeText={(reason) => update({ reason })}
                maxLength={CORRECTION_REASON_MAX}
              />
            </>
          ) : null}
          {draft.mode === 'lot' && required ? (
            <Text style={[styles.meta, { color: theme.warning }]}>Ghi tạm, phải bổ sung serial trước khi báo hoàn thành.</Text>
          ) : null}
        </View>
      )}
      {message ? <Text style={[styles.error, { color: theme.danger }]}>{message}</Text> : null}
    </BottomSheet>
  )
}

function ProductPicker({
  draft,
  contracted,
  onPick,
  error,
}: {
  draft: SerialDraft
  contracted: ContractedEquipment | undefined
  onPick: (patch: Partial<SerialDraft>) => void
  error?: string
}) {
  const theme = useAppTheme()
  const products = useProducts('')
  const contractedIds = (contracted?.items ?? []).filter((i) => i.trackingKind !== 'MATERIAL').map((i) => i.productId)
  const options = productsForAsset(products.data?.items ?? [], draft.product.assetType, contractedIds)
  return (
    <View style={styles.summary}>
      <ChoiceGroup
        label="Loại thiết bị"
        value={draft.product.assetType}
        options={ASSET_TYPES}
        onChange={(assetType) =>
          onPick({ product: { assetType, productId: null, manufacturer: '', model: '' }, label: '', mode: 'single' })
        }
      />
      <Text style={[styles.label, { color: theme.text }]}>Sản phẩm</Text>
      <QueryState loading={products.isPending} error={products.error} onRetry={() => void products.refetch()} />
      {products.isSuccess && options.length === 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Danh mục chưa có sản phẩm loại này.</Text>
      ) : null}
      {options.map((p, i) => (
        <ListRow
          key={p.id}
          last={i === options.length - 1}
          onPress={() =>
            onPick({
              product: { assetType: draft.product.assetType, productId: p.id!, ...catalogIdentity(p) },
              label: p.name ?? '',
              unit: p.unit ?? '',
            })
          }
          accessibilityLabel={`Chọn ${p.name}`}
        >
          <View style={styles.flex}>
            <Text style={[styles.name, { color: theme.text }]}>{p.name}</Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {[contractedIds.includes(p.id!) ? 'Theo hợp đồng' : null, p.brand, p.model].filter(Boolean).join(', ')}
            </Text>
          </View>
        </ListRow>
      ))}
      {error ? <Text style={[styles.meta, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

const serialInput = { autoCapitalize: 'characters', autoCorrect: false, autoComplete: 'off', spellCheck: false } as const

function SerialInputs({
  draft,
  errors,
  update,
}: {
  draft: SerialDraft
  errors: SerialErrors
  update: (patch: Partial<SerialDraft>) => void
}) {
  const theme = useAppTheme()
  if (draft.mode === 'single')
    return (
      <Field
        label="Serial trên nhãn"
        value={draft.single}
        onChangeText={(single) => update({ single })}
        error={errors.single}
        {...serialInput}
      />
    )
  if (draft.mode === 'list') {
    const count = splitSerialList(draft.list).length
    return (
      <View>
        <Field
          label="Danh sách serial"
          hint="Mỗi dòng một serial; dán cả danh sách được."
          value={draft.list}
          onChangeText={(list) => update({ list })}
          multiline
          inputStyle={styles.list}
          error={errors.list}
          {...serialInput}
        />
        <Text style={[styles.meta, { color: theme.textMuted }]}>{count} serial</Text>
      </View>
    )
  }
  if (draft.mode === 'range') {
    const range = (patch: Partial<SerialDraft['range']>) => update({ range: { ...draft.range, ...patch } })
    const expanded = expandSerialRange(draft.range)
    return (
      <View style={styles.form}>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <Field
              label="Phần đầu"
              value={draft.range.prefix}
              onChangeText={(prefix) => range({ prefix })}
              placeholder="JK"
              error={errors.prefix}
              {...serialInput}
            />
          </View>
          <View style={styles.flex}>
            <Field
              label="Phần cuối"
              value={draft.range.suffix}
              onChangeText={(suffix) => range({ suffix })}
              placeholder="Không bắt buộc"
              error={errors.suffix}
              {...serialInput}
            />
          </View>
        </View>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <Field
              label="Số đầu"
              value={draft.range.start}
              onChangeText={(start) => range({ start })}
              keyboardType="number-pad"
              placeholder="000001"
              error={errors.start}
            />
          </View>
          <View style={styles.flex}>
            <Field
              label="Số cuối"
              value={draft.range.end}
              onChangeText={(end) => range({ end })}
              keyboardType="number-pad"
              placeholder="000012"
              error={errors.end}
            />
          </View>
        </View>
        <Text style={[styles.meta, { color: errors.range ? theme.danger : theme.textMuted }]}>
          {errors.range ?? (expanded.serials ? serialPreview(expanded.serials) : 'Giữ số 0 ở đầu, ví dụ 000001 tới 000012.')}
        </Text>
      </View>
    )
  }
  return (
    <Field
      label={`Số lượng${draft.unit ? ` (${draft.unit})` : ''}`}
      value={draft.quantity}
      onChangeText={(quantity) => update({ quantity })}
      keyboardType="number-pad"
      error={errors.quantity}
    />
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  summary: { gap: 6 },
  form: { gap: 8 },
  pair: { flexDirection: 'row', gap: 8 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  preview: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  list: { minHeight: 120, maxHeight: 220, textAlignVertical: 'top' },
})
