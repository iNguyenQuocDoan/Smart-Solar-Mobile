import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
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
  IDENTITY_MAX,
  POSITION_MAX,
  checkSerialInput,
  draftHasInput,
  expandSerialRange,
  inputField,
  lotProgress,
  lotStep,
  registrationFailure,
  savedKeys,
  serialKey,
  serialsAlreadySaved,
  serialPreview,
  serialRequest,
  serialRequired,
  splitSerialList,
  type SerialDraft,
  type SerialErrors,
  type SerialMode,
} from '@/lib/serials'
import {
  ASSET_TYPES,
  catalogIdentity,
  hasSignedEquipment,
  isTrackedAsset,
  productQuota,
  productsForAsset,
  type EquipmentCard,
} from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Ghi thiết bị đã lắp theo serial thật, một màn như web: chọn cách ghi (từng thiết bị, danh sách, dải, số lượng tạm), nhập, xem
// ngay số serial và số lượng sau khi ghi, bấm Ghi. Hãng / model theo danh mục; danh mục thiếu thì nhập theo nhãn thiết bị.
// Bổ sung serial cho một lô đếm số: hãng / model của lô, kiểm tra serial trước, hỏi lại rồi bỏ / giảm lô (cần lý do, theo revision
// mới nhất), rồi ghi serial. Hai bước không gộp được thành một lệnh: bỏ lô xong mà ghi serial lỗi thì nháp giữ nguyên serial và ghi
// lại được. Mọi chữ đã nhập lưu nháp trên máy; chỉ báo đã ghi khi backend trả về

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

/** Tấm pin: danh sách (dán / gõ nhiều dòng, dùng được cả khi serial không liền nhau); loại khác: từng thiết bị */
// Chỉ còn hai cách ghi: từng thiết bị và dải liên tiếp (bỏ "Danh sách" và "Số lượng (tạm)")
const defaultMode = (_assetType: string): SerialMode => 'single'

/** Nháp cũ ghi theo danh sách / số lượng: chuyển về ghi từng thiết bị (hai cách đó không còn trên màn) */
const shownDraft = (d: SerialDraft): SerialDraft =>
  d.mode === 'list' || d.mode === 'lot' ? { ...d, mode: 'single' } : d

function freshDraft(projectId: string, target: Exclude<SerialTarget, { kind: 'draft' }>): SerialDraft {
  if (target.kind === 'other')
    return {
      ...emptyInput,
      projectId,
      product: { assetType: 'PANEL', productId: null, manufacturer: '', model: '' },
      label: '',
      unit: '',
      mode: defaultMode('PANEL'),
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
      // Serial thay cho lô mang đúng hãng / model của lô, như web
      product: { ...base.product, manufacturer: target.lot.manufacturer, model: target.lot.model },
      mode: 'single',
      position: target.lot.positionCode ?? '',
      lot: { assetId: target.lot.assetId, quantity: target.lot.quantity },
    }
  return { ...base, mode: defaultMode(card.assetType) }
}

const sameTarget = (a: SerialDraft, b: SerialDraft) =>
  a.product.productId === b.product.productId &&
  a.product.assetType === b.product.assetType &&
  (a.lot?.assetId ?? null) === (b.lot?.assetId ?? null)

const typeWord = (assetType: string) => assetTypeLabel(assetType).toLowerCase()

/** Hỏi lại trước khi bỏ lô (bước xoá dữ liệu trên hệ thống) */
function confirmConversion(text: string) {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      'Thay lô bằng serial?',
      text,
      [
        { text: 'Xem lại', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Đồng ý', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )
}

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
  const [opened] = useState(() =>
    target.kind === 'draft' ? shownDraft(target.draft) : freshDraft(view.projectId, target),
  )
  const [draft, setDraftState] = useState<SerialDraft>(opened)
  // Serial đã có trên công trình lúc mở hộp: để bỏ nháp còn sót của lần ghi đã lưu (chỉ xét một lần khi mở)
  const [openedKeys] = useState(() => savedKeys(view.assets))
  // Nháp đã lưu được đọc xong thì mới lưu đè, để không xoá mất nháp cũ
  const [loading, setLoading] = useState(target.kind !== 'draft')
  const [checked, setChecked] = useState(false)
  // Đã gõ vào ô hãng / model: giữ ô mở (không ẩn khi vừa gõ đủ)
  const [identityEdited, setIdentityEdited] = useState(false)
  const [serverErrors, setServerErrors] = useState<SerialErrors>({})
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  // Đã ghi xong: danh sách thiết bị cập nhật trước khi hộp đóng, nên serial vừa ghi không được báo đỏ là "đã ghi"
  const [savedText, setSavedText] = useState('')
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
      // Nháp còn sót của lần ghi đã lưu: bỏ, không mở lại serial đã ghi (sẽ báo đỏ "Đã ghi ở công trình này")
      if (!stored.lot && serialsAlreadySaved(stored, openedKeys)) {
        void clearSerialDraft(view.projectId)
        return
      }
      if (sameTarget(stored, opened) || stored.lotDone) {
        const shown = shownDraft(stored)
        draftRef.current = shown
        setDraftState(shown)
      }
      if (!sameTarget(stored, opened) && stored.lotDone) {
        setNotice('Lần trước đã bỏ lô nhưng serial chưa ghi được. Ghi xong phần này trước.')
      }
    })
    return () => {
      alive = false
    }
  }, [target.kind, view.projectId, opened, openedKeys])

  // Lưu nháp sau mỗi lần sửa (chậm 0,4 giây để không ghi mỗi phím)
  useEffect(() => {
    if (loading) return
    const timer = setTimeout(() => {
      if (!finished.current && draftHasInput(draft)) void saveSerialDraft(draft)
    }, 400)
    return () => clearTimeout(timer)
  }, [draft, loading])

  const current = live.data ?? view
  const liveQuota = productQuota(current.assets, contracted, draft.product.assetType, draft.product.productId)
  const liveRegistered = useMemo(() => savedKeys(current.assets), [current.assets])
  // Đang gửi / vừa ghi xong: so với danh sách thiết bị lúc bấm ghi. Backend trả danh sách mới (có serial vừa ghi) trước khi hộp kịp
  // báo đã ghi, nên không so với danh sách đó để serial vừa ghi không bị báo đỏ "Đã ghi ở công trình này" hay "Đã ghi đủ số lượng"
  const [frozen, setFrozen] = useState<{ keys: ReadonlySet<string>; quota: typeof liveQuota } | null>(null)
  const registered = frozen?.keys ?? liveRegistered
  const quota = frozen?.quota ?? liveQuota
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
  const errors: SerialErrors = savedText ? {} : { ...(checked ? check.errors : {}), ...serverErrors }
  const required = serialRequired(draft.product.assetType)
  const unit = draft.unit || typeWord(draft.product.assetType)
  const units = check.units
  const inputError = savedText ? undefined : check.errors[inputField(draft.mode)]
  const identityMissing = !draft.product.manufacturer.trim() || !draft.product.model.trim()
  const showIdentity = Boolean(draft.product.productId) && !draft.lot && (identityEdited || identityMissing)
  const step = draft.lot ? lotStep(draft.lot.quantity, units) : null
  // Bổ sung serial cho lô: tổng không đổi (bỏ lô rồi ghi đúng số đó); bỏ lô xong thì số đã ghi đã giảm, cộng lại phần sắp ghi
  const after = quota.authorized !== null ? quota.registered + (converting ? 0 : units) : null
  const over = after !== null && quota.authorized !== null && after > quota.authorized && !converting

  function update(patch: Partial<SerialDraft>) {
    setDraft({ ...draftRef.current, ...patch })
    setServerErrors({})
    setMessage('')
  }

  function updateIdentity(patch: { manufacturer?: string; model?: string }) {
    setIdentityEdited(true)
    update({ product: { ...draftRef.current.product, ...patch } })
  }

  function close() {
    const d = draftRef.current
    if (!finished.current && draftHasInput(d)) void saveSerialDraft(d)
    onClose()
  }

  async function finish(text: string) {
    finished.current = true
    setSavedText(text)
    setMessage('')
    await clearSerialDraft(view.projectId)
    onDone(text)
  }

  async function markLotDone() {
    const next = { ...draftRef.current, lotDone: true }
    setDraft(next)
    await saveSerialDraft(next)
  }

  /** Bỏ / giảm lô trước khi ghi serial. Trả true khi lô đã đúng như sau bước đó */
  async function runLotStep(serialCount: number): Promise<boolean> {
    const d = draftRef.current
    const lot = d.lot!
    const now = current.assets.find((a) => a.assetId === lot.assetId) ?? null
    const state = lotProgress(lot.quantity, now, serialCount)
    if (state === 'done') return markLotDone().then(() => true)
    if (state === 'changed') {
      setMessage('Lô này vừa được sửa ở nơi khác. Đóng hộp, xem lại thiết bị rồi bổ sung serial lại.')
      return false
    }
    const lotChange = lotStep(lot.quantity, serialCount)
    const revision = Math.max(current.revision, contracted?.revision ?? 0)
    try {
      await write.mutateAsync(() =>
        lotChange.kind === 'remove'
          ? techInstallationService.removeAsset(view.projectId, lot.assetId, revision, d.reason.trim())
          : techInstallationService.correctAsset(
              view.projectId,
              lot.assetId,
              assetCorrectionBody(
                now!,
                { quantity: lotChange.quantity, positionCode: now!.positionCode ?? '' },
                revision,
                d.reason,
              ),
            ),
      )
      await markLotDone()
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        // Lệnh có thể đã chạy mà mất phản hồi: tải lại rồi xem lô
        const fresh = (await live.refetch()).data
        const lotNow = fresh?.assets.find((a) => a.assetId === lot.assetId) ?? null
        if (fresh && lotProgress(lot.quantity, lotNow, serialCount) === 'done') return markLotDone().then(() => true)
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

  /** Ghi serial; true khi backend đã nhận (kể cả lần trước đã lưu mà mất phản hồi) */
  async function register(serials: string[], count: number): Promise<boolean> {
    const d = draftRef.current
    const request = serialRequest(d.product, d, serials, count)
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
      await finish(
        d.mode === 'lot' ? `Đã ghi tạm ${count} ${unit} chưa có serial.` : `Đã ghi ${serialPreview(serials)}.`,
      )
      return true
    } catch (e) {
      // Mất phản hồi mà lệnh đã chạy: mọi serial đã có trên công trình thì là đã ghi, không báo lỗi
      if (e instanceof ApiError && (e.status === 0 || e.status >= 500) && d.mode !== 'lot') {
        const fresh = (await live.refetch()).data
        if (fresh && serialsAlreadySaved(d, savedKeys(fresh.assets))) {
          await finish(`${serialPreview(serials)} đã có trên công trình: lần ghi trước đã lưu.`)
          return true
        }
      }
      const failure = registrationFailure(e instanceof ApiError ? e : { message: String(e) }, d.mode)
      if (failure.newKey) setDraft({ ...draftRef.current, attempt: null })
      setServerErrors(failure.errors)
      setMessage(
        `${draftRef.current.lotDone && draftRef.current.lot ? 'Lô đã được bỏ nhưng serial chưa ghi được. ' : ''}${failure.message}`.trim(),
      )
      return false
    }
  }

  async function submit() {
    if (busy || loading) return
    setChecked(true)
    const d = draftRef.current
    // Lần ghi trước đã lưu mà mất phản hồi: mọi serial đã có trên công trình cho đúng sản phẩm này (như web), không ghi lại
    const saved = new Set(
      current.assets
        .filter((a) => a.productId === d.product.productId && a.serialNumber)
        .map((a) => serialKey(a.manufacturer, a.serialNumber!)),
    )
    if (
      d.mode !== 'lot' &&
      (!d.lot || d.lotDone) &&
      check.serials.length > 0 &&
      check.serials.every((s) => saved.has(serialKey(d.product.manufacturer, s)))
    )
      return finish(`${serialPreview(check.serials)} đã có trên công trình: lần ghi trước đã lưu.`)
    if (Object.keys(check.errors).length > 0)
      return setMessage(check.errors.productId ? 'Chọn sản phẩm trước.' : 'Còn ô chưa đúng: xem chỗ báo đỏ ở trên.')
    if (converting) {
      if (!d.reason.trim()) return setMessage('Ghi lý do bỏ lô.')
      const lot = d.lot!
      const change = lotStep(lot.quantity, units)
      const ok = await confirmConversion(
        change.kind === 'remove'
          ? `Lô ${lot.quantity} ${unit} chưa có serial sẽ được xoá, thay bằng ${units} serial vừa nhập.`
          : `Lô ${lot.quantity} ${unit} giảm còn ${change.quantity}, ghi ${units} serial vừa nhập. Phần còn lại bổ sung serial sau.`,
      )
      if (!ok) return
    }
    setBusy(true)
    setMessage('')
    setFrozen({ keys: liveRegistered, quota: liveQuota })
    let written = false
    try {
      if (converting && !(await runLotStep(units))) return
      written = await register(check.serials, units)
    } finally {
      setBusy(false)
      if (!written) setFrozen(null)
    }
  }

  const modes: { value: SerialMode; label: string }[] = [
    { value: 'single', label: 'Từng thiết bị' },
    { value: 'range', label: 'Dải liên tiếp' },
  ]
  const saveLabel =
    draft.mode === 'lot'
      ? units
        ? `Ghi ${units} ${unit}`
        : 'Ghi số lượng'
      : units
        ? `Ghi ${units} serial`
        : 'Ghi serial'
  const preview =
    draft.mode === 'lot' ? (units ? `${units} ${unit}, chưa có serial` : '') : serialPreview(check.serials)

  return (
    <BottomSheet
      visible
      title={draft.lot ? 'Bổ sung serial' : 'Ghi thiết bị đã lắp'}
      busy={busy}
      onClose={close}
      footer={
        <View style={styles.footer}>
          {message ? (
            <Text style={[styles.error, { color: theme.danger }]} accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : null}
          <View style={styles.pair}>
            <View style={styles.flex}>
              <Button label="Thôi" variant="secondary" disabled={busy} onPress={close} />
            </View>
            <View style={styles.flex}>
              <Button
                label={saveLabel}
                icon="save-outline"
                loading={busy}
                disabled={loading}
                onPress={() => void submit()}
              />
            </View>
          </View>
        </View>
      }
    >
      {notice ? <Text style={[styles.body, { color: theme.warning }]}>{notice}</Text> : null}
      {draft.lot && draft.lotDone ? (
        <Text style={[styles.body, { color: theme.warning }]}>Lô đã được bỏ. Ghi serial để hoàn tất.</Text>
      ) : null}

      {draft.product.productId || target.kind !== 'other' ? (
        <View style={styles.summary}>
          <Text style={[styles.name, { color: theme.text }]}>
            {draft.label || assetTypeLabel(draft.product.assetType)}
          </Text>
          {!showIdentity && draft.product.productId ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Hãng {draft.product.manufacturer}, model {draft.product.model}
            </Text>
          ) : null}
          {quota.authorized !== null ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Hợp đồng {quota.authorized} {unit}, đã ghi {quota.registered}
              {required ? ` (có serial ${quota.serialized})` : ''}. Còn được ghi {Math.max(0, quota.remaining ?? 0)}.
            </Text>
          ) : null}
          {converting ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Thay lô {draft.lot!.quantity} {unit} chưa có serial bằng serial trên nhãn.
            </Text>
          ) : null}
          {target.kind === 'other' ? (
            <Button
              label="Chọn sản phẩm khác"
              variant="quiet"
              compact
              onPress={() => {
                setIdentityEdited(false)
                update({ product: { ...draft.product, productId: null, manufacturer: '', model: '' }, label: '' })
              }}
            />
          ) : null}
        </View>
      ) : (
        <ProductPicker draft={draft} contracted={contracted} onPick={update} error={errors.productId} />
      )}

      {draft.product.productId ? (
        <>
          {showIdentity ? (
            <View style={styles.form}>
              {identityMissing && !identityEdited ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  Danh mục chưa có hãng hoặc model của sản phẩm này. Nhập theo nhãn trên thiết bị.
                </Text>
              ) : null}
              <View style={styles.pair}>
                <View style={styles.flex}>
                  <Field
                    label="Hãng"
                    value={draft.product.manufacturer}
                    onChangeText={(manufacturer) => updateIdentity({ manufacturer })}
                    maxLength={IDENTITY_MAX}
                    autoCorrect={false}
                    placeholder="Ví dụ Jinko Solar"
                    error={errors.manufacturer}
                  />
                </View>
                <View style={styles.flex}>
                  <Field
                    label="Model"
                    value={draft.product.model}
                    onChangeText={(model) => updateIdentity({ model })}
                    maxLength={IDENTITY_MAX}
                    autoCorrect={false}
                    error={errors.model}
                  />
                </View>
              </View>
            </View>
          ) : null}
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
          {savedText ? <Note tone="success">{savedText}</Note> : null}
          {preview && !inputError ? (
            <View style={styles.summary} accessibilityLiveRegion="polite">
              <Text style={[styles.preview, { color: theme.text }]}>{preview}</Text>
              {after !== null ? (
                <Text style={[styles.meta, { color: over ? theme.danger : theme.textMuted }]}>
                  Sau khi ghi: {after}/{quota.authorized} {unit}
                  {required && draft.mode !== 'lot' ? `, có serial ${quota.serialized + units}` : ''}.
                </Text>
              ) : null}
              {step && converting ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  {step.kind === 'remove'
                    ? `Lô ${draft.lot!.quantity} ${unit} sẽ được xoá, thay bằng ${units} serial này.`
                    : `Lô ${draft.lot!.quantity} giảm còn ${step.quantity}, phần còn lại bổ sung serial sau.`}
                </Text>
              ) : null}
            </View>
          ) : null}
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
            placeholder="Ví dụ Mái A"
          />
          {converting ? (
            <Field
              label="Lý do bỏ lô"
              value={draft.reason}
              onChangeText={(reason) => update({ reason })}
              maxLength={CORRECTION_REASON_MAX}
              error={checked && !draft.reason.trim() ? 'Ghi lý do bỏ lô.' : undefined}
            />
          ) : null}
        </>
      ) : null}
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
  const options = productsForAsset(products.data?.items ?? [], draft.product.assetType, contracted)
  const signed = isTrackedAsset(draft.product.assetType) && hasSignedEquipment(contracted)
  return (
    <View style={styles.summary}>
      <ChoiceGroup
        label="Loại thiết bị"
        value={draft.product.assetType}
        options={ASSET_TYPES}
        onChange={(assetType) =>
          onPick({
            product: { assetType, productId: null, manufacturer: '', model: '' },
            label: '',
            mode: defaultMode(assetType),
          })
        }
      />
      <Text style={[styles.label, { color: theme.text }]}>Sản phẩm</Text>
      <QueryState loading={products.isPending} error={products.error} onRetry={() => void products.refetch()} />
      {products.isSuccess && options.length === 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          {signed
            ? 'Hợp đồng đã ký không có sản phẩm loại này, nên không ghi được.'
            : 'Danh mục chưa có sản phẩm loại này.'}
        </Text>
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
              {[signed ? 'Theo hợp đồng' : null, p.brand, p.model].filter(Boolean).join(', ')}
            </Text>
          </View>
        </ListRow>
      ))}
      {error ? <Text style={[styles.meta, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

const serialInput = {
  autoCapitalize: 'characters',
  autoCorrect: false,
  autoComplete: 'off',
  spellCheck: false,
} as const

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
      <Field
        label={`Danh sách serial${count ? ` (${count})` : ''}`}
        hint="Mỗi dòng một serial; dán cả danh sách được."
        value={draft.list}
        onChangeText={(list) => update({ list })}
        multiline
        inputStyle={styles.list}
        error={errors.list}
        {...serialInput}
      />
    )
  }
  if (draft.mode === 'range') {
    const range = (patch: Partial<SerialDraft['range']>) => update({ range: { ...draft.range, ...patch } })
    const expanded = expandSerialRange(draft.range)
    return (
      <View style={styles.form}>
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Serial liền nhau trên nhãn, ví dụ JK000001 tới JK000012: tiền tố JK, số đầu 000001, số cuối 000012.
        </Text>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <Field
              label="Tiền tố"
              value={draft.range.prefix}
              onChangeText={(prefix) => range({ prefix })}
              placeholder="JK"
              error={errors.prefix}
              {...serialInput}
            />
          </View>
          <View style={styles.flex}>
            <Field
              label="Hậu tố (nếu có)"
              value={draft.range.suffix}
              onChangeText={(suffix) => range({ suffix })}
              placeholder="Để trống nếu không có"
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
        {errors.range ? (
          <Text style={[styles.meta, { color: theme.danger }]}>{errors.range}</Text>
        ) : !expanded.serials ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>Giữ đủ số 0 ở đầu.</Text>
        ) : null}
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
  footer: { flex: 1, gap: 8 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  preview: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  list: { minHeight: 120, maxHeight: 220, textAlignVertical: 'top' },
})
