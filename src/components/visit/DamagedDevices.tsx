import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, Text, View, type LayoutChangeEvent } from 'react-native'
import { ReplacementPurchaseInfo } from '@/components/PickupReceipts'
import { Button, Field, ListRow, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { OpenPurchase } from '@/components/visit/VisitPickups'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { keys, useDamagedDevices } from '@/hooks/queries'
import { itemStatus } from '@/lib/afterSalesVisit'
import { ApiError } from '@/lib/api/errors'
import { visitService } from '@/lib/api/services'
import type { AfterSalesVisit, DamagedDeviceView } from '@/lib/api/types'
import {
  CAUSE_MAX,
  CONDITION_MAX,
  DECLINE_REASON_MAX,
  EVIDENCE_MAX,
  PURCHASE_NOTE_MAX,
  SERIAL_MAX,
  blockerText,
  byUrgency,
  canRecordDamage,
  canWorkOnDamage,
  damageBody,
  damageError,
  damageWriteErrorText,
  declineBody,
  declineError,
  diagnosedForDamage,
  emptyDamage,
  hasAppointment,
  isDamaged,
  lifecycleLabel,
  nextActionInfo,
  purchaseBody,
  visitEvidence,
  type DamageDraft,
} from '@/lib/damagedDevice'
import { repairMethodLabel } from '@/lib/diagnosis'
import { formatMoment } from '@/lib/format'
import { assetTypeLabel } from '@/lib/installation'
import { staffCoverageLabel } from '@/lib/serviceRequest'
import { useAppTheme } from '@/theme/theme'

// Thiết bị hư của công trình trong buổi hẹn (backend 9bff5a9): ghi hư hỏng theo serial đọc trên thiết bị, rồi theo việc tiếp theo backend
// tính. Thiết bị phải thay mà không có bảo hành chịu thì mời khách mua thiết bị mới theo hợp đồng mới, hoặc ghi khách không mua. Không có
// phiếu nhận, không tạo yêu cầu báo lỗi mới, khách không phải đặt lịch khảo sát: lịch khảo sát do backend xếp cho chính bạn

/** Tải lại buổi hẹn và mọi thứ nằm dưới nó (thiết bị hư, bảo hành, phiếu nhận), danh sách buổi và lịch việc */
function useRefresh(visitId: string) {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.visit(visitId) }),
      client.invalidateQueries({ queryKey: keys.visits }),
      client.invalidateQueries({ queryKey: keys.techJobs }),
    ])
}

/** Một lệnh ghi một lần: bấm lại khi đang gửi không gửi thêm; lỗi thì tải lại, không tự gửi lại */
function useOnce() {
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  async function run(work: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    try {
      await work()
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  return { pending, run }
}

const writeError = (e: unknown) => (e instanceof ApiError ? damageWriteErrorText(e.code) : null) ?? errorText(e)

export function DamagedDevices({
  visit,
  onLayout,
}: {
  visit: AfterSalesVisit
  /** Vị trí của phần này trên màn, để báo giá đưa thẳng tới đây */
  onLayout?: (e: LayoutChangeEvent) => void
}) {
  const theme = useAppTheme()
  const accepted = visit.assignmentStatus === 'ACCEPTED'
  const query = useDamagedDevices(visit.visitId, accepted)
  const open = canWorkOnDamage(visit)
  const devices = [...(query.data ?? [])].sort(byUrgency)
  if (!accepted || (devices.length === 0 && !open && !query.error)) return null
  return (
    <View onLayout={onLayout}>
      <Panel>
        <SectionTitle detail={devices.length > 0 ? `${devices.length} thiết bị` : undefined}>
          Thiết bị hư hỏng
        </SectionTitle>
        <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
        {query.data && devices.length === 0 ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Chưa có thiết bị nào được chẩn đoán trong yêu cầu này. Thiết bị hư cần một hạng mục có mã lỗi trước: ghi
            trong kết quả kiểm tra, hoặc thêm hạng mục phát hiện thêm ở mục Hạng mục.
          </Text>
        ) : null}
        {devices.map((d, i) => (
          <DeviceRow key={d.assetId} visit={visit} device={d} open={open} last={i === devices.length - 1} />
        ))}
      </Panel>
    </View>
  )
}

function DeviceRow({
  visit,
  device: d,
  open,
  last,
}: {
  visit: AfterSalesVisit
  device: DamagedDeviceView
  open: boolean
  last: boolean
}) {
  const theme = useAppTheme()
  const [recording, setRecording] = useState(false)
  const action = nextActionInfo(d.nextAction)
  const blocker = blockerText(d)
  const lifecycle = lifecycleLabel(d.status)
  const muted = [styles.meta, { color: theme.textMuted }]
  const needsDiagnosis = d.nextAction === 'RECORD_DAMAGE' && !diagnosedForDamage(d)
  return (
    <ListRow last={last} style={styles.column}>
      <View style={styles.head}>
        <Text style={[styles.name, styles.flex, { color: theme.text }]}>
          {assetTypeLabel(d.assetType)} {d.manufacturer} {d.model}
        </Text>
        <StatusText tone={lifecycle.tone}>{lifecycle.label}</StatusText>
      </View>
      <Text style={muted}>Serial {d.serialNumber ?? 'chưa ghi (lô)'}</Text>
      {isDamaged(d) ? (
        <Text style={[styles.meta, { color: theme.text }]}>
          Hư từ {formatMoment(d.nonOperationalSince!)}
          {d.nonOperationalReason ? `: ${d.nonOperationalReason}` : ''}
        </Text>
      ) : (
        <Text style={muted}>Chưa ghi hư hỏng</Text>
      )}
      {d.itemId ? (
        <Text style={muted}>
          {[
            d.faultCode ? `Mã lỗi ${d.faultCode}` : 'Chưa có mã lỗi',
            d.repairMethod ? repairMethodLabel(d.repairMethod) : null,
            d.coverage ? staffCoverageLabel(d.coverage) : null,
            d.itemStatus ? itemStatus(d.itemStatus).label : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ) : null}
      <StatusText tone={action.tone}>{action.label}</StatusText>
      <Text style={muted}>{action.detail}</Text>
      {blocker && d.nextAction !== 'OFFER_REPLACEMENT_PURCHASE' ? (
        <Text style={[styles.meta, { color: theme.text }]}>Chưa mua được: {blocker}</Text>
      ) : null}
      {needsDiagnosis && open ? (
        <Text style={[styles.meta, { color: theme.warning }]}>
          Hạng mục của thiết bị chưa có chẩn đoán dùng được (hạng mục cũ hoặc đang chờ sửa chẩn đoán). Chẩn đoán lại,
          hoặc thêm hạng mục phát hiện thêm cho thiết bị này với mã lỗi, rồi ghi hư hỏng.
        </Text>
      ) : null}
      {d.replacementPurchase ? (
        <ReplacementPurchaseInfo
          purchase={d.replacementPurchase}
          action={<OpenPurchase purchase={d.replacementPurchase} />}
        />
      ) : null}
      {open && canRecordDamage(d) ? (
        recording ? (
          <DamageForm visit={visit} device={d} onClose={() => setRecording(false)} />
        ) : (
          <Button
            label={isDamaged(d) ? 'Cập nhật tình trạng hư hỏng' : 'Ghi hư hỏng'}
            icon="alert-circle-outline"
            variant={d.nextAction === 'RECORD_DAMAGE' ? 'primary' : 'secondary'}
            compact
            onPress={() => setRecording(true)}
          />
        )
      ) : null}
      {open && d.nextAction === 'OFFER_REPLACEMENT_PURCHASE' && d.itemId ? (
        <PurchaseDecision visitId={visit.visitId} device={d} />
      ) : null}
    </ListRow>
  )
}

function DamageForm({
  visit,
  device,
  onClose,
}: {
  visit: AfterSalesVisit
  device: DamagedDeviceView
  onClose: () => void
}) {
  const theme = useAppTheme()
  const refresh = useRefresh(visit.visitId)
  const write = useOnce()
  const photos = visitEvidence(visit)
  const [draft, setDraft] = useState<DamageDraft>(emptyDamage)
  const [error, setError] = useState('')
  const update = (patch: Partial<DamageDraft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setError('')
  }

  function submit() {
    const problem = damageError(device, draft)
    if (problem) return setError(problem)
    void write.run(async () => {
      try {
        await visitService.recordDamage(visit.visitId, damageBody(device, draft))
        await refresh()
        onClose()
      } catch (e) {
        setError(writeError(e))
        void refresh()
      }
    })
  }

  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Field
        label="Serial trên tem thiết bị"
        hint="Gõ đúng serial đọc trên thiết bị đang kiểm tra."
        value={draft.serialNumber}
        onChangeText={(serialNumber) => update({ serialNumber })}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={SERIAL_MAX}
        editable={!write.pending}
      />
      <Field
        label="Tình trạng bên ngoài"
        hint="Ví dụ: kính mặt trước vỡ, khung cong."
        value={draft.physicalCondition}
        onChangeText={(physicalCondition) => update({ physicalCondition })}
        multiline
        maxLength={CONDITION_MAX}
        editable={!write.pending}
      />
      <Field
        label="Vì sao hư"
        hint="Ví dụ: cành cây rơi trúng trong bão."
        value={draft.reason}
        onChangeText={(reason) => update({ reason })}
        multiline
        maxLength={CAUSE_MAX}
        editable={!write.pending}
      />
      {photos.length > 0 ? (
        <View style={styles.form}>
          <Text style={[styles.meta, { color: theme.text }]}>
            Ảnh của buổi này (1 đến {EVIDENCE_MAX}, đã chọn {draft.evidenceIds.length})
          </Text>
          <View style={styles.actions}>
            {photos.map((e, i) => {
              const picked = draft.evidenceIds.includes(e.evidenceId)
              return (
                <Button
                  key={e.evidenceId}
                  label={`Ảnh ${i + 1}${e.caption ? `: ${e.caption}` : ''}`}
                  icon={picked ? 'checkmark-circle' : 'ellipse-outline'}
                  variant={picked ? 'primary' : 'secondary'}
                  compact
                  disabled={write.pending || (!picked && draft.evidenceIds.length >= EVIDENCE_MAX)}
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
      ) : (
        <Text style={[styles.meta, { color: theme.warning }]}>
          Buổi này chưa có ảnh. Chụp thiết bị hư ở mục Ảnh hiện trường rồi chọn ở đây.
        </Text>
      )}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={write.pending} onPress={onClose} />
        <Button label="Ghi hư hỏng" icon="send-outline" compact loading={write.pending} onPress={submit} />
      </View>
    </View>
  )
}

/** Hỏi khách tại chỗ: đồng ý thì mở mua thiết bị mới (hợp đồng mới), không đồng ý thì ghi lý do. Không có lựa chọn mặc định */
function PurchaseDecision({ visitId, device }: { visitId: string; device: DamagedDeviceView }) {
  const theme = useAppTheme()
  const router = useRouter()
  const refresh = useRefresh(visitId)
  const write = useOnce()
  const [mode, setMode] = useState<'agree' | 'decline' | null>(null)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const name = `${device.manufacturer} ${device.model}, serial ${device.serialNumber ?? ''}`

  function agree() {
    void write.run(async () => {
      setError('')
      try {
        const done = await visitService.startDevicePurchase(visitId, device.assetId, purchaseBody(device, note))
        await refresh()
        if (!hasAppointment(done.appointmentId)) {
          setNotice(
            'Đã có lần mua đang mở nhưng chưa có lịch khảo sát cho bạn. Liên hệ văn phòng Smart Solar để xếp lịch.',
          )
          return
        }
        const openSurvey = () => router.push({ pathname: '/tech/job/[id]', params: { id: done.appointmentId } })
        Alert.alert(
          done.created ? 'Đã mở mua thiết bị thay thế' : 'Thiết bị đã có lần mua đang mở',
          done.created
            ? 'Hệ thống đã xếp lịch khảo sát tại chỗ cho bạn. Khảo sát, lập báo giá và hợp đồng mới theo lịch đó.'
            : 'Không mở thêm lần mua. Mở lại khảo sát đã có.',
          [
            { text: 'Để sau', style: 'cancel' },
            { text: 'Mở khảo sát', onPress: openSurvey },
          ],
        )
      } catch (e) {
        setError(writeError(e))
        void refresh()
      }
    })
  }

  function decline() {
    const problem = declineError(reason)
    if (problem) return setError(problem)
    void write.run(async () => {
      setError('')
      try {
        await visitService.declineDevicePurchase(visitId, device.assetId, declineBody(device, reason))
        await refresh()
        setNotice(
          'Đã ghi khách không mua. Thiết bị vẫn ghi là hư; hạng mục thay thiết bị không làm và không tính tiền.',
        )
      } catch (e) {
        setError(writeError(e))
        void refresh()
      }
    })
  }

  return (
    <View style={styles.form}>
      {mode === null ? (
        <View style={styles.actions}>
          <Button label="Khách đồng ý mua" icon="cart-outline" compact onPress={() => setMode('agree')} />
          <Button
            label="Khách không mua"
            icon="close-circle-outline"
            variant="secondary"
            compact
            onPress={() => setMode('decline')}
          />
        </View>
      ) : null}
      {mode === 'agree' ? (
        <View style={[styles.box, { borderColor: theme.border }]}>
          <Text style={[styles.meta, { color: theme.text }]}>
            Khách mua thiết bị mới theo hợp đồng mới, trả đủ giá thiết bị: bảo hành và gói thiên tai không hỗ trợ thiết
            bị mới. Hợp đồng hiện tại và bảo hành của thiết bị cũ giữ nguyên, không chuyển sang thiết bị mới. Thiết bị
            cũ chỉ thành Đã thay khi khách nghiệm thu thiết bị mới.
          </Text>
          <Field
            label="Ghi chú (không bắt buộc)"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={PURCHASE_NOTE_MAX}
            editable={!write.pending}
          />
          <View style={styles.actions}>
            <Button label="Thôi" variant="secondary" compact disabled={write.pending} onPress={() => setMode(null)} />
            <Button
              label="Ghi khách đồng ý"
              icon="checkmark-circle-outline"
              compact
              loading={write.pending}
              onPress={() =>
                Alert.alert('Khách đã đồng ý mua thiết bị mới?', `Mở mua thiết bị thay thế cho ${name}.`, [
                  { text: 'Xem lại', style: 'cancel' },
                  { text: 'Khách đồng ý', onPress: agree },
                ])
              }
            />
          </View>
        </View>
      ) : null}
      {mode === 'decline' ? (
        <View style={[styles.box, { borderColor: theme.border }]}>
          <Field
            label="Khách nói gì"
            hint="Bắt buộc. Thiết bị vẫn ghi là hư; không sửa, không tính tiền hạng mục này."
            value={reason}
            onChangeText={(value) => {
              setReason(value)
              setError('')
            }}
            multiline
            maxLength={DECLINE_REASON_MAX}
            editable={!write.pending}
          />
          <View style={styles.actions}>
            <Button label="Thôi" variant="secondary" compact disabled={write.pending} onPress={() => setMode(null)} />
            <Button
              label="Ghi khách không mua"
              icon="close-circle-outline"
              variant="danger"
              compact
              loading={write.pending}
              onPress={decline}
            />
          </View>
        </View>
      ) : null}
      {notice ? <Text style={[styles.meta, { color: theme.success }]}>{notice}</Text> : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}
