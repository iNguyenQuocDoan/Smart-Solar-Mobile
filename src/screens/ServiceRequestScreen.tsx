import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { PhotoGrid } from '@/components/Photos'
import { PickupReceipts } from '@/components/PickupReceipts'
import {
  BackButton,
  Button,
  Field,
  KeyValue,
  ListRow,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StatusText,
} from '@/components/ui'
import { useServiceRequest, useServiceRequestWrite } from '@/hooks/queries'
import { serviceRequestService } from '@/lib/api/services'
import type { PickupReceipt, ServiceRequest } from '@/lib/api/types'
import { dateOf, formatAppointment, formatDate, formatMoment } from '@/lib/format'
import { projectTitle } from '@/lib/installation'
import { ACK_NOTE_MAX, hasEquipmentAway } from '@/lib/pickup'
import {
  REASON_MAX,
  coverageLabel,
  lastReport,
  nextStep,
  requestKindLabel,
  requestStatus,
  visitAwaitingCustomer,
  visitPurposeLabel,
} from '@/lib/serviceRequest'
import { itemStatus } from '@/lib/afterSalesVisit'
import { useAppTheme } from '@/theme/theme'

// Một yêu cầu bảo hành / sửa chữa của khách: tình hình, xác nhận lịch hẹn, xác nhận phiếu nhận thiết bị mang đi sửa, nghiệm
// thu, hạng mục, buổi hẹn, ảnh. Nút chỉ hiện khi trạng thái cho phép; backend vẫn kiểm lại

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

export function ServiceRequestScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const query = useServiceRequest(id)
  const r = query.data
  const next = r ? nextStep(r, formatAppointment) : null
  const status = r ? requestStatus(r) : null
  const tone = next?.tone === 'danger' ? theme.danger : next?.tone === 'success' ? theme.success : theme.text

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <BackButton
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer/service'))}
        label="Về danh sách bảo hành"
      />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {r && next && status ? (
        <>
          <View style={styles.heading}>
            <PageHeader
              title={`${requestKindLabel(r.kind)} ${r.requestNumber}`}
              description={projectTitle(r.projectId)}
            />
          </View>
          <Panel>
            <SectionTitle>Tình hình</SectionTitle>
            <Text style={[styles.title, { color: tone }]}>{next.title}</Text>
            {next.body ? <Text style={[styles.body, { color: theme.textMuted }]}>{next.body}</Text> : null}
          </Panel>
          <ConfirmVisit request={r} />
          <Pickups request={r} />
          {r.status === 'PENDING_CUSTOMER_ACCEPTANCE' ? <Acceptance request={r} /> : null}
          <Panel>
            <SectionTitle>Nội dung yêu cầu</SectionTitle>
            <Text style={[styles.body, { color: theme.text }]}>{r.description}</Text>
            <KeyValue label="Ngày gửi" value={formatMoment(r.createdAt)} />
            {r.kind === 'FAULT' ? (
              <KeyValue
                label="Bảo hành lắp đặt"
                value={
                  r.installationWarrantyEndsAt
                    ? `${r.withinInstallationWarranty ? 'Còn hạn' : 'Hết hạn'} (đến ${formatDate(dateOf(r.installationWarrantyEndsAt))})`
                    : 'Hợp đồng không ghi thời hạn'
                }
              />
            ) : null}
            {r.completedAt ? <KeyValue label="Hoàn thành" value={formatMoment(r.completedAt)} /> : null}
            {r.repairWarrantyEndsAt ? (
              <KeyValue label="Phần sửa bảo hành đến" value={formatDate(dateOf(r.repairWarrantyEndsAt))} />
            ) : null}
          </Panel>
          {r.items.length > 0 ? (
            <Panel>
              <SectionTitle detail={`${r.items.length} hạng mục`}>Kết quả kiểm tra</SectionTitle>
              {r.items.map((item, i) => (
                <ListRow key={item.itemId} last={i === r.items.length - 1} style={styles.top}>
                  <View style={styles.flex}>
                    <Text style={[styles.name, { color: theme.text }]}>{item.description}</Text>
                    <Text style={[styles.meta, { color: theme.textMuted }]}>{item.diagnosis}</Text>
                    <Text style={[styles.meta, { color: theme.textMuted }]}>{coverageLabel(item.coverage)}</Text>
                    {item.workResult ? (
                      <Text style={[styles.meta, { color: theme.textMuted }]}>Kết quả: {item.workResult}</Text>
                    ) : null}
                  </View>
                  <StatusText tone={itemStatus(item.status).tone}>{itemStatus(item.status).label}</StatusText>
                </ListRow>
              ))}
            </Panel>
          ) : null}
          {r.visits.length > 0 ? (
            <Panel>
              <SectionTitle>Buổi hẹn</SectionTitle>
              {[...r.visits].reverse().map((v, i) => (
                <ListRow key={v.visitId} last={i === r.visits.length - 1} style={styles.top}>
                  <View style={styles.flex}>
                    <Text style={[styles.name, { color: theme.text }]}>
                      {visitPurposeLabel(v.purpose)}, {formatAppointment(v.startsAt, v.endsAt)}
                    </Text>
                    {v.technicianName ? (
                      <Text style={[styles.meta, { color: theme.textMuted }]}>{v.technicianName}</Text>
                    ) : null}
                    {v.afterHoursReason ? (
                      <Text style={[styles.meta, { color: theme.textMuted }]}>Ngoài giờ: {v.afterHoursReason}</Text>
                    ) : null}
                    {v.report ? <Text style={[styles.meta, { color: theme.text }]}>{v.report}</Text> : null}
                  </View>
                </ListRow>
              ))}
            </Panel>
          ) : null}
          {r.evidence.length > 0 ? (
            <Panel>
              <SectionTitle detail={`${r.evidence.length} ảnh`}>Ảnh</SectionTitle>
              <PhotoGrid
                items={r.evidence.map((e) => ({
                  id: e.evidenceId,
                  label: formatMoment(e.addedAt),
                  fetchUrl: () => serviceRequestService.photoUrl(r.requestId, e.evidenceId),
                }))}
              />
            </Panel>
          ) : null}
        </>
      ) : null}
    </Screen>
  )
}

function ConfirmVisit({ request }: { request: ServiceRequest }) {
  const theme = useAppTheme()
  const confirm = useServiceRequestWrite(request.requestId, () =>
    serviceRequestService.confirmAppointment(request.requestId),
  )
  const [error, setError] = useState('')
  const visit = visitAwaitingCustomer(request)
  if (!visit) return null
  return (
    <Panel>
      <SectionTitle>Xác nhận lịch hẹn</SectionTitle>
      <Text style={[styles.body, { color: theme.text }]}>
        Smart Solar hẹn {visitPurposeLabel(visit.purpose).toLowerCase()} lúc{' '}
        {formatAppointment(visit.startsAt, visit.endsAt)}
        {request.preferredStartsAt ? `, khác giờ bạn chọn (${formatMoment(request.preferredStartsAt)})` : ''}.
      </Text>
      {visit.afterHoursReason ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Hẹn ngoài giờ làm: {visit.afterHoursReason}</Text>
      ) : null}
      <Button
        label="Đồng ý lịch này"
        icon="checkmark-circle-outline"
        loading={confirm.isPending}
        onPress={() => {
          setError('')
          confirm.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
        }}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </Panel>
  )
}

function Pickups({ request }: { request: ServiceRequest }) {
  const receipts = request.equipmentPickups ?? []
  const [confirming, setConfirming] = useState<string | null>(null)
  if (receipts.length === 0) return null
  return (
    <Panel>
      <SectionTitle detail={`${receipts.length} phiếu nhận`}>Thiết bị mang đi sửa</SectionTitle>
      <PickupReceipts
        receipts={receipts}
        receiptActions={(r) =>
          r.status !== 'PENDING_ACKNOWLEDGEMENT' ? null : confirming === r.receiptId ? (
            <AcknowledgeForm request={request} receipt={r} onClose={() => setConfirming(null)} />
          ) : (
            <Button
              label="Xác nhận đã giao thiết bị"
              icon="checkmark-done-outline"
              onPress={() => setConfirming(r.receiptId)}
            />
          )
        }
      />
    </Panel>
  )
}

function AcknowledgeForm({
  request,
  receipt,
  onClose,
}: {
  request: ServiceRequest
  receipt: PickupReceipt
  onClose: () => void
}) {
  const theme = useAppTheme()
  const ack = useServiceRequestWrite(request.requestId, (note: string | null) =>
    serviceRequestService.acknowledgePickup(receipt.receiptId, note),
  )
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  return (
    <View style={styles.form}>
      <Text style={[styles.body, { color: theme.text }]}>
        Bạn giao {receipt.itemCount} thiết bị cho kỹ thuật viên mang đi theo phiếu {receipt.receiptNumber}. Kiểm đúng
        serial và tình trạng trước khi xác nhận.
      </Text>
      <Field label="Ghi chú (không bắt buộc)" value={note} onChangeText={setNote} maxLength={ACK_NOTE_MAX} />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={ack.isPending} onPress={onClose} />
        <Button
          label="Xác nhận"
          icon="checkmark-done-outline"
          compact
          loading={ack.isPending}
          onPress={() => {
            setError('')
            ack
              .mutateAsync(note.trim() || null)
              .then(() => {
                Alert.alert('Đã xác nhận', 'Smart Solar sẽ báo khi thiết bị được lắp lại.')
                onClose()
              })
              .catch((e: unknown) => setError(errorText(e)))
          }}
        />
      </View>
    </View>
  )
}

function Acceptance({ request }: { request: ServiceRequest }) {
  const theme = useAppTheme()
  const decide = useServiceRequestWrite(request.requestId, (v: { accept: boolean; reason: string | null }) =>
    serviceRequestService.decideCompletion(request.requestId, v.accept, v.reason),
  )
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const report = lastReport(request)
  // Backend không cho nghiệm thu khi còn thiết bị chưa lắp lại
  const away = hasEquipmentAway(request.equipmentPickups ?? [])
  const send = (accept: boolean) => {
    setError('')
    decide.mutateAsync({ accept, reason: accept ? null : reason.trim() }).catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <Panel>
      <SectionTitle>Nghiệm thu</SectionTitle>
      {report?.report ? (
        <>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Báo cáo của {report.technicianName ?? 'kỹ thuật viên'}
            {report.reportedAt ? `, ${formatMoment(report.reportedAt)}` : ''}
          </Text>
          <Text style={[styles.body, { color: theme.text }]}>{report.report}</Text>
        </>
      ) : null}
      {away ? (
        <Text style={[styles.meta, { color: theme.warning }]}>Còn thiết bị chưa lắp lại nên chưa nghiệm thu được.</Text>
      ) : null}
      {rejecting ? (
        <>
          <Field
            label="Điều chưa đạt"
            value={reason}
            onChangeText={(value) => {
              setReason(value)
              setError('')
            }}
            multiline
            maxLength={REASON_MAX}
          />
          <View style={styles.actions}>
            <Button
              label="Thôi"
              variant="secondary"
              compact
              disabled={decide.isPending}
              onPress={() => setRejecting(false)}
            />
            <Button
              label="Gửi ý kiến"
              variant="danger"
              compact
              loading={decide.isPending}
              onPress={() => (reason.trim() ? send(false) : setError('Ghi điều chưa đạt để quản lý xem.'))}
            />
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <Button
            label="Đồng ý kết quả"
            icon="checkmark-circle-outline"
            loading={decide.isPending}
            disabled={away}
            onPress={() =>
              Alert.alert('Đồng ý kết quả?', 'Đồng ý rồi không đổi lại được.', [
                { text: 'Xem lại', style: 'cancel' },
                { text: 'Đồng ý', onPress: () => send(true) },
              ])
            }
          />
          <Button
            label="Chưa đạt"
            icon="thumbs-down-outline"
            variant="danger"
            disabled={decide.isPending || away}
            onPress={() => setRejecting(true)}
          />
        </View>
      )}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </Panel>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 2 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  flex: { flex: 1 },
  top: { alignItems: 'flex-start' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { gap: 8 },
})
