import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { PhotoSlot } from '@/components/Photos'
import { PickupReceipts } from '@/components/PickupReceipts'
import { Button, ChoiceGroup, Field, Panel, SectionTitle, StatusText } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { keys, usePickupWrite } from '@/hooks/queries'
import { ApiError } from '@/lib/api/client'
import { uploadImage } from '@/lib/api/files'
import type { ServiceItemDiagnosisView } from '@/lib/api/businessV3'
import { visitService } from '@/lib/api/services'
import type {
  AfterSalesVisit,
  InstalledAsset,
  PickupItem,
  PickupReceipt,
  ReplacementPurchaseFact,
  SerialCheck,
} from '@/lib/api/types'
import { addDays, formatDate, todayVn } from '@/lib/format'
import { assetTypeLabel } from '@/lib/installation'
import {
  CANCEL_REASON_MAX,
  CONDITION_MAX,
  DESTINATION_NAME_MAX,
  DESTINATIONS,
  FAULT_MAX,
  PICKUP_NOTES_MAX,
  RETURN_NOTE_MAX,
  SERIAL_MAX,
  expectedReturnSerial,
  identifiableLots,
  isUnrepairedReturn,
  pickupAwaitingCustomer,
  pickupBody,
  pickupCandidates,
  pickupError,
  returnableItems,
  serialCheckText,
  serialPhotosError,
  type PickupCandidate,
  type PickupDeviceDraft,
  type SerialPhotosDraft,
} from '@/lib/pickup'
import {
  canStartReplacementPurchase,
  isOpenPurchase,
  ownedByOther,
  startPurchaseErrorText,
} from '@/lib/replacementPurchase'
import { useAppTheme } from '@/theme/theme'

// Tại công trình: mang thiết bị đi sửa (phiếu nhận khách phải xác nhận), rút phiếu, lắp lại thiết bị đã về, kiểm serial và
// tách một thiết bị khỏi lô ghi theo số lượng. Mỗi thao tác cần ảnh thiết bị + ảnh tem serial, tải lên lúc gửi

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')
export const assetName = (a: InstalledAsset) =>
  `${assetTypeLabel(a.assetType)} ${a.manufacturer} ${a.model}${a.serialNumber ? `, serial ${a.serialNumber}` : `, lô ${a.quantity}`}`

/** Lỗi serial không khớp có serial mong đợi trong `details` */
function mismatchText(e: unknown) {
  if (!(e instanceof ApiError) || e.code !== 'AFTER_SALES_SERIAL_MISMATCH') return null
  const details = (e.details ?? {}) as { expectedSerialNumber?: unknown; returnedSerialNumber?: unknown }
  return typeof details.expectedSerialNumber === 'string'
    ? `Serial không khớp: cần ${details.expectedSerialNumber}, đã gõ ${String(details.returnedSerialNumber ?? '')}. Kiểm tra đúng thiết bị rồi gõ lại.`
    : null
}

async function uploadPair(devicePhoto: SerialPhotosDraft['devicePhoto'], labelPhoto: SerialPhotosDraft['labelPhoto']) {
  if (!devicePhoto || !labelPhoto) throw new Error('Cần ảnh thiết bị và ảnh tem serial.')
  const device = await uploadImage(devicePhoto, 'SERVICE_EVIDENCE')
  const label = await uploadImage(labelPhoto, 'SERVICE_EVIDENCE')
  return [device, label] as [string, string]
}

export function PickupSection({
  visit,
  receipts,
  diagnoses,
}: {
  visit: AfterSalesVisit
  receipts: PickupReceipt[]
  diagnoses: ServiceItemDiagnosisView[]
}) {
  const theme = useAppTheme()
  const [creating, setCreating] = useState(false)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [returning, setReturning] = useState<string | null>(null)
  const candidates = pickupCandidates(visit, receipts, diagnoses)
  const returnable = returnableItems(visit, receipts)
  const back = returnable.filter((x) => !isUnrepairedReturn(x.item)).length
  const returnableIds = new Set(returnable.map((x) => x.item.pickupItemId))
  const waiting = pickupAwaitingCustomer(receipts, visit.visitId)
  if (candidates.length === 0 && receipts.length === 0) return null

  return (
    <Panel>
      <SectionTitle detail={receipts.length > 0 ? `${receipts.length} phiếu nhận` : undefined}>
        Thiết bị mang đi sửa
      </SectionTitle>
      {waiting ? (
        <Text style={[styles.body, { color: theme.warning }]}>
          Khách cần xác nhận phiếu nhận trên điện thoại hoặc web của họ. Xác nhận xong bạn mới gửi được báo cáo.
        </Text>
      ) : null}
      {back > 0 ? (
        <Text style={[styles.body, { color: theme.danger }]}>
          Có {back} thiết bị đã về chờ lắp lại. Gõ đúng serial trên tem khi lắp.
        </Text>
      ) : null}
      {candidates.length > 0 && !creating ? (
        <Button
          label="Mang thiết bị đi sửa"
          icon="cube-outline"
          variant="secondary"
          compact
          onPress={() => setCreating(true)}
        />
      ) : null}
      {creating ? (
        <PickupForm visitId={visit.visitId} candidates={candidates} onClose={() => setCreating(false)} />
      ) : null}
      <PickupReceipts
        receipts={receipts}
        purchaseAction={(purchase) => <OpenPurchase purchase={purchase} />}
        receiptActions={(r) =>
          r.visitId === visit.visitId && r.status === 'PENDING_ACKNOWLEDGEMENT' ? (
            cancelling === r.receiptId ? (
              <CancelPickup visitId={visit.visitId} receipt={r} onClose={() => setCancelling(null)} />
            ) : (
              <Button
                label="Rút phiếu"
                icon="arrow-undo-outline"
                variant="danger"
                compact
                onPress={() => setCancelling(r.receiptId)}
              />
            )
          ) : null
        }
        itemActions={(receipt, item) => (
          <>
            {!isOpenPurchase(item.replacementPurchase) && canStartReplacementPurchase(visit, receipt, item) ? (
              <StartPurchase visitId={visit.visitId} item={item} />
            ) : null}
            {returnableIds.has(item.pickupItemId) ? (
              returning === item.pickupItemId ? (
                <ReturnItem visitId={visit.visitId} item={item} onClose={() => setReturning(null)} />
              ) : (
                <View style={styles.form}>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>
                    Serial cần thấy: {expectedReturnSerial(item)}
                  </Text>
                  {isUnrepairedReturn(item) ? (
                    <Text style={[styles.meta, { color: theme.textMuted }]}>
                      Không thuộc diện đổi mới miễn phí: trả lại nguyên trạng. Khách muốn thiết bị mới thì mở khảo sát
                      mua thay thế.
                    </Text>
                  ) : null}
                  <Button
                    label={isUnrepairedReturn(item) ? 'Trả lại nguyên trạng' : 'Lắp lại thiết bị'}
                    icon="construct-outline"
                    variant={isUnrepairedReturn(item) ? 'secondary' : 'primary'}
                    compact
                    onPress={() => setReturning(item.pickupItemId)}
                  />
                </View>
              )
            ) : null}
          </>
        )}
      />
    </Panel>
  )
}

/** Mở khảo sát của lần mua nếu lịch là của mình; lịch của kỹ thuật viên khác thì chỉ hiện ai đang giữ */
export function OpenPurchase({ purchase }: { purchase: ReplacementPurchaseFact }) {
  const theme = useAppTheme()
  const router = useRouter()
  const userId = useAuth().session?.userId
  const appointmentId = purchase.appointmentId
  if (!isOpenPurchase(purchase) || !appointmentId || !hasAppointment(appointmentId)) return null
  if (ownedByOther(purchase, userId))
    return (
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Lịch khảo sát mua thay thế do kỹ thuật viên khác phụ trách. Bạn chỉ xem được thông tin.
      </Text>
    )
  if (purchase.appointmentTechnicianUserId !== userId) return null
  return (
    <Button
      label="Mở khảo sát mua thay thế"
      icon="clipboard-outline"
      variant="secondary"
      compact
      onPress={() => router.push({ pathname: '/tech/job/[id]', params: { id: appointmentId } })}
    />
  )
}

/** Backend trả Guid rỗng khi lần mua đang mở không còn lịch khảo sát */
const hasAppointment = (id: string | null | undefined) => Boolean(id) && !/^[0-]+$/.test(id!)

/** Khách đồng ý mua thiết bị mới: mở một khảo sát tại chỗ cho chính bạn rồi đi vào luồng khảo sát → báo giá → hợp đồng sẵn có */
function StartPurchase({ visitId, item }: { visitId: string; item: PickupItem }) {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function start() {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      const done = await visitService.startReplacementPurchase(visitId, item.pickupItemId)
      void client.invalidateQueries({ queryKey: keys.visit(visitId) })
      void client.invalidateQueries({ queryKey: keys.techJobs })
      if (!hasAppointment(done.appointmentId))
        return setError(
          'Lần mua thay thế đã mở nhưng chưa có lịch khảo sát cho bạn. Liên hệ văn phòng Smart Solar để xếp lịch.',
        )
      if (!done.created) Alert.alert('Đã có khảo sát mua thay thế', 'Mở lại khảo sát đã tạo trước đó.')
      router.push({ pathname: '/tech/job/[id]/survey', params: { id: done.appointmentId } })
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null
      setError(startPurchaseErrorText(code) ?? errorText(e))
      void client.invalidateQueries({ queryKey: keys.visit(visitId) })
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <View style={styles.form}>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Thiết bị không sửa được. Hỏi khách có muốn mua thiết bị mới thay thế không: đồng ý thì khảo sát, báo giá và ký
        hợp đồng mới ngay tại đây. Không đồng ý thì trả lại thiết bị như bình thường.
      </Text>
      <Button
        label="Khách mua thiết bị thay thế"
        icon="cart-outline"
        variant="secondary"
        compact
        loading={pending}
        onPress={() =>
          Alert.alert(
            'Khách mua thiết bị thay thế?',
            `Mở khảo sát tại chỗ cho thiết bị ${item.manufacturer} ${item.model}, serial ${item.originalSerialNumber}. Việc trả thiết bị cũ vẫn làm riêng.`,
            [
              { text: 'Thôi', style: 'cancel' },
              { text: 'Khách đồng ý', onPress: () => void start() },
            ],
          )
        }
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

const emptyDevice = (c: PickupCandidate): PickupDeviceDraft => ({
  itemId: c.item.itemId,
  assetId: c.devices.length === 1 ? (c.devices[0]?.assetId ?? '') : '',
  physicalCondition: '',
  reportedFault: c.item.diagnosis,
  devicePhoto: null,
  labelPhoto: null,
})

function PickupForm({
  visitId,
  candidates,
  onClose,
}: {
  visitId: string
  candidates: PickupCandidate[]
  onClose: () => void
}) {
  const theme = useAppTheme()
  const [progress, setProgress] = useState('')
  const create = usePickupWrite(visitId, async (draft: Parameters<typeof pickupError>[0]) => {
    const photoIds: [string, string][] = []
    for (const [i, d] of draft.devices.entries()) {
      setProgress(`Đang tải ảnh thiết bị ${i + 1}/${draft.devices.length}…`)
      photoIds.push(await uploadPair(d.devicePhoto, d.labelPhoto))
    }
    setProgress('Đang lập phiếu…')
    return visitService.createPickup(visitId, pickupBody(draft, photoIds))
  })
  const [chosen, setChosen] = useState<Record<string, PickupDeviceDraft>>({})
  const [destinationType, setDestinationType] = useState('MANUFACTURER')
  const [destinationName, setDestinationName] = useState('')
  const [notes, setNotes] = useState('')
  const [expectedReturnDate, setExpectedReturnDate] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState('')
  const pending = create.isPending
  const devices = candidates.map((c) => chosen[c.item.itemId]).filter((d): d is PickupDeviceDraft => Boolean(d))
  const setDevice = (itemId: string, change: Partial<PickupDeviceDraft>) => {
    setChosen((all) => {
      const current = all[itemId]
      return current ? { ...all, [itemId]: { ...current, ...change } } : all
    })
    setError('')
  }
  const toggle = (c: PickupCandidate) =>
    setChosen((all) => {
      const next = { ...all }
      if (next[c.item.itemId]) delete next[c.item.itemId]
      else next[c.item.itemId] = emptyDevice(c)
      return next
    })

  function submit() {
    const draft = { destinationType, destinationName, notes, expectedReturnDate, acknowledged, devices }
    const problem = pickupError(draft)
    if (problem) return setError(problem)
    setError('')
    create
      .mutateAsync(draft)
      .then(() => {
        Alert.alert('Đã lập phiếu nhận', 'Nhờ khách xác nhận phiếu trên điện thoại hoặc web của họ.')
        onClose()
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setProgress(''))
  }

  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      {candidates.map((c) => {
        const device = chosen[c.item.itemId]
        return (
          <View key={c.item.itemId} style={styles.form}>
            <ChoiceGroup
              label={c.item.description}
              value={device ? 'on' : null}
              options={[{ value: 'on', label: device ? 'Mang đi' : 'Chọn để mang đi' }]}
              disabled={pending || c.devices.length === 0}
              onChange={() => toggle(c)}
            />
            {c.devices.length === 0 ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                Chưa có thiết bị có serial: tách thiết bị khỏi lô trước.
              </Text>
            ) : null}
            {device ? (
              <>
                <ChoiceGroup
                  label="Thiết bị"
                  value={device.assetId || null}
                  options={c.devices.map((a) => ({ value: a.assetId, label: assetName(a) }))}
                  disabled={pending}
                  onChange={(assetId) => setDevice(c.item.itemId, { assetId })}
                />
                <Field
                  label="Tình trạng bên ngoài"
                  placeholder="Vd: kính nguyên, khung xước"
                  value={device.physicalCondition}
                  onChangeText={(physicalCondition) => setDevice(c.item.itemId, { physicalCondition })}
                  maxLength={CONDITION_MAX}
                  editable={!pending}
                />
                <Field
                  label="Lỗi"
                  value={device.reportedFault}
                  onChangeText={(reportedFault) => setDevice(c.item.itemId, { reportedFault })}
                  maxLength={FAULT_MAX}
                  multiline
                  editable={!pending}
                />
                <PhotoSlot
                  label="Ảnh thiết bị"
                  image={device.devicePhoto}
                  disabled={pending}
                  onChange={(devicePhoto) => setDevice(c.item.itemId, { devicePhoto })}
                />
                <PhotoSlot
                  label="Ảnh tem serial"
                  image={device.labelPhoto}
                  disabled={pending}
                  onChange={(labelPhoto) => setDevice(c.item.itemId, { labelPhoto })}
                />
              </>
            ) : null}
          </View>
        )
      })}
      <ChoiceGroup
        label="Gửi tới"
        value={destinationType}
        options={Object.entries(DESTINATIONS).map(([value, label]) => ({ value, label }))}
        disabled={pending}
        onChange={setDestinationType}
      />
      <Field
        label="Tên nơi sửa"
        placeholder="Vd: Trung tâm bảo hành Jinko"
        value={destinationName}
        onChangeText={(value) => {
          setDestinationName(value)
          setError('')
        }}
        maxLength={DESTINATION_NAME_MAX}
        editable={!pending}
      />
      <ChoiceGroup
        label="Dự kiến trả (không bắt buộc)"
        value={expectedReturnDate || null}
        options={[7, 14, 30].map((days) => {
          const date = addDays(todayVn(), days)
          return { value: date, label: `${days} ngày, ${formatDate(date)}` }
        })}
        disabled={pending}
        onChange={(value) => setExpectedReturnDate(value === expectedReturnDate ? '' : value)}
      />
      <Field
        label="Ghi chú"
        value={notes}
        onChangeText={setNotes}
        maxLength={PICKUP_NOTES_MAX}
        multiline
        editable={!pending}
      />
      <ChoiceGroup
        label="Xác nhận"
        value={acknowledged ? 'yes' : null}
        options={[{ value: 'yes', label: 'Tôi đã nhận các thiết bị trong phiếu' }]}
        disabled={pending}
        onChange={() => {
          setAcknowledged((x) => !x)
          setError('')
        }}
      />
      {progress ? <Text style={[styles.meta, { color: theme.textMuted }]}>{progress}</Text> : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={pending} onPress={onClose} />
        <Button label="Lập phiếu nhận" icon="cube-outline" compact loading={pending} onPress={submit} />
      </View>
    </View>
  )
}

function CancelPickup({ visitId, receipt, onClose }: { visitId: string; receipt: PickupReceipt; onClose: () => void }) {
  const theme = useAppTheme()
  const cancel = usePickupWrite(visitId, (reason: string) =>
    visitService.cancelPickup(visitId, receipt.receiptId, reason),
  )
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  function submit() {
    if (!reason.trim()) return setError('Ghi lý do rút phiếu.')
    setError('')
    cancel
      .mutateAsync(reason.trim())
      .then(onClose)
      .catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <View style={styles.form}>
      <Field
        label="Lý do rút phiếu"
        hint="Thiết bị ở lại công trình, khách không cần xác nhận nữa."
        value={reason}
        onChangeText={(value) => {
          setReason(value)
          setError('')
        }}
        maxLength={CANCEL_REASON_MAX}
      />
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={cancel.isPending} onPress={onClose} />
        <Button label="Rút phiếu" variant="danger" compact loading={cancel.isPending} onPress={submit} />
      </View>
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

function ReturnItem({ visitId, item, onClose }: { visitId: string; item: PickupItem; onClose: () => void }) {
  const giveBack = usePickupWrite(visitId, async (draft: SerialPhotosDraft) => {
    const [device, label] = await uploadPair(draft.devicePhoto, draft.labelPhoto)
    return visitService.returnItem(visitId, item.pickupItemId, {
      returnedSerialNumber: draft.serial.trim(),
      returnPhotoFileId: device,
      serialLabelPhotoFileId: label,
      note: draft.note.trim() || null,
    })
  })
  const intro =
    item.repairOutcome === 'REPLACED_BY_MANUFACTURER' && item.replacement
      ? `Lắp thiết bị thay thế ${item.replacement.manufacturer} ${item.replacement.model}, serial ${expectedReturnSerial(item)}.`
      : isUnrepairedReturn(item)
        ? `Trả khách thiết bị cũ chưa sửa được, serial ${item.originalSerialNumber}. Hạng mục này không ghi là đã sửa.`
        : `Lắp lại thiết bị cũ, serial ${item.originalSerialNumber}.`
  return (
    <SerialPhotosForm
      intro={intro}
      withNote
      submitLabel={isUnrepairedReturn(item) ? 'Xác nhận đã trả' : 'Xác nhận đã lắp'}
      pending={giveBack.isPending}
      onSubmit={(draft) =>
        giveBack.mutateAsync(draft).then(() => {
          if (isUnrepairedReturn(item)) Alert.alert('Đã ghi trả lại nguyên trạng')
          else Alert.alert('Đã ghi lắp lại', 'Báo kết quả hạng mục này trong báo cáo công việc.')
          onClose()
        })
      }
      onClose={onClose}
    />
  )
}

/** Gõ serial đọc trên tem kèm ảnh thiết bị và ảnh tem; serial sai thì giữ form để gõ lại */
function SerialPhotosForm({
  intro,
  withNote,
  submitLabel,
  pending,
  before,
  onSubmit,
  onClose,
}: {
  intro: string
  withNote?: boolean
  submitLabel: string
  pending: boolean
  /** Lỗi phải sửa trước khi kiểm serial (vd. chưa chọn lô) */
  before?: () => string | null
  onSubmit: (draft: SerialPhotosDraft) => Promise<unknown>
  onClose: () => void
}) {
  const theme = useAppTheme()
  const [draft, setDraft] = useState<SerialPhotosDraft>({ serial: '', devicePhoto: null, labelPhoto: null, note: '' })
  const [error, setError] = useState('')
  const set = (change: Partial<SerialPhotosDraft>) => {
    setDraft((d) => ({ ...d, ...change }))
    setError('')
  }
  function submit() {
    const problem = before?.() ?? serialPhotosError(draft)
    if (problem) return setError(problem)
    onSubmit(draft).catch((e: unknown) => setError(mismatchText(e) ?? errorText(e)))
  }
  return (
    <View style={styles.form}>
      <Text style={[styles.body, { color: theme.text }]}>{intro}</Text>
      <Field
        label="Serial trên tem"
        value={draft.serial}
        onChangeText={(serial) => set({ serial })}
        maxLength={SERIAL_MAX}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!pending}
      />
      <PhotoSlot
        label="Ảnh thiết bị"
        image={draft.devicePhoto}
        disabled={pending}
        onChange={(devicePhoto) => set({ devicePhoto })}
      />
      <PhotoSlot
        label="Ảnh tem serial"
        image={draft.labelPhoto}
        disabled={pending}
        onChange={(labelPhoto) => set({ labelPhoto })}
      />
      {withNote ? (
        <Field
          label="Ghi chú"
          value={draft.note}
          onChangeText={(note) => set({ note })}
          maxLength={RETURN_NOTE_MAX}
          editable={!pending}
        />
      ) : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={pending} onPress={onClose} />
        <Button label={submitLabel} icon="checkmark-outline" compact loading={pending} onPress={submit} />
      </View>
    </View>
  )
}

/** Kiểm serial trên tem với công trình, tách một thiết bị khỏi lô ghi theo số lượng */
export function DeviceCheckSection({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const check = usePickupWrite(visit.visitId, (serial: string) => visitService.checkSerial(visit.visitId, serial))
  const [serial, setSerial] = useState('')
  const [result, setResult] = useState<SerialCheck | null>(null)
  const [error, setError] = useState('')
  const [splitting, setSplitting] = useState(false)
  const [lotId, setLotId] = useState('')
  const lots = identifiableLots(visit.assets)
  const identify = usePickupWrite(visit.visitId, async (draft: SerialPhotosDraft) => {
    const [device, label] = await uploadPair(draft.devicePhoto, draft.labelPhoto)
    return visitService.identifyDevice(visit.visitId, {
      lotAssetId: lotId,
      serialNumber: draft.serial.trim(),
      devicePhotoFileId: device,
      serialLabelPhotoFileId: label,
    })
  })
  const shown = result ? serialCheckText(result) : null

  function runCheck() {
    if (!serial.trim()) return
    setError('')
    setResult(null)
    check
      .mutateAsync(serial.trim())
      .then(setResult)
      .catch((e: unknown) => setError(errorText(e)))
  }

  return (
    <Panel>
      <SectionTitle>Kiểm serial thiết bị</SectionTitle>
      <Field
        label="Serial trên tem"
        value={serial}
        onChangeText={(value) => {
          setSerial(value)
          setResult(null)
        }}
        maxLength={SERIAL_MAX}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <Button
        label="Kiểm"
        icon="search-outline"
        variant="secondary"
        compact
        loading={check.isPending}
        disabled={!serial.trim()}
        onPress={runCheck}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      {shown ? <StatusText tone={shown.tone}>{shown.text}</StatusText> : null}
      {lots.length > 0 && !splitting ? (
        <Button
          label="Tách thiết bị khỏi lô"
          icon="git-branch-outline"
          variant="secondary"
          compact
          onPress={() => {
            setLotId(lots.length === 1 ? (lots[0]?.assetId ?? '') : '')
            setSplitting(true)
          }}
        />
      ) : null}
      {splitting ? (
        <View style={[styles.box, { borderColor: theme.border }]}>
          <ChoiceGroup
            label="Lô"
            value={lotId || null}
            options={lots.map((lot) => ({ value: lot.assetId, label: assetName(lot) }))}
            disabled={identify.isPending}
            onChange={setLotId}
          />
          <SerialPhotosForm
            intro="Ghi serial thật của một thiết bị trong lô. Số thiết bị của công trình không đổi."
            submitLabel="Ghi serial"
            pending={identify.isPending}
            before={() => (lotId ? null : 'Chọn lô.')}
            onSubmit={(draft) =>
              identify.mutateAsync(draft).then((done) => {
                Alert.alert('Đã tách khỏi lô', `Thiết bị serial ${done.device.serialNumber ?? draft.serial.trim()}.`)
                setSplitting(false)
              })
            }
            onClose={() => setSplitting(false)}
          />
        </View>
      ) : null}
    </Panel>
  )
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { gap: 8 },
  box: { gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, padding: 12 },
})
