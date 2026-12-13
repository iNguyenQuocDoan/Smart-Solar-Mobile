import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { PhotoGrid } from '@/components/Photos'
import { PickupReceipts } from '@/components/PickupReceipts'
import { PurchasedPackages } from '@/components/packages/PurchasedPackages'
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
import { RepairQuotationLines } from '@/components/visit/RepairQuotationLines'
import { useRepairWarranties, useServiceRequest, useServiceRequestWrite } from '@/hooks/queries'
import { serviceRequestService } from '@/lib/api/services'
import type { PickupItem, PickupReceipt, ServiceItem, ServiceRequest } from '@/lib/api/types'
import { remediesText } from '@/lib/contract/warranty'
import { dateOf, formatAppointment, formatDate, formatMoment, formatMoney } from '@/lib/format'
import { projectTitle } from '@/lib/installation'
import { ACK_NOTE_MAX, RETURN_NOTE_MAX, hasEquipmentAway } from '@/lib/pickup'
import { quotationStatus, visibleQuotations } from '@/lib/serviceQuotation'
import {
  DISASTERS,
  REASON_MAX,
  claimStatus,
  futureMoment,
  itemCoverageText,
  itemUndecided,
  lastReport,
  nextStep,
  returnBookingError,
  stageProgress,
  requestKindLabel,
  requestStatus,
  visitAwaitingCustomer,
  visitPurposeLabel,
} from '@/lib/serviceRequest'
import { itemStatus } from '@/lib/afterSalesVisit'
import { useAppTheme } from '@/theme/theme'

// Một yêu cầu bảo hành / sửa chữa của khách: tình hình và tiến trình Kiểm tra → Sửa chữa → Nghiệm thu (backend tính), xác nhận
// lịch hẹn, xác nhận phiếu nhận thiết bị mang đi sửa, đặt lịch lắp lại, nghiệm thu, hạng mục, báo giá, bảo hành phần sửa, gói dịch
// vụ đã mua, buổi hẹn, ảnh. Nút chỉ hiện khi trạng thái cho phép; backend vẫn kiểm lại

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
            <StageBar request={r} />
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
          <Items title="Kết quả kiểm tra" items={r.items.filter((i) => i.status !== 'DECLINED')} />
          <Items title="Không làm" items={r.items.filter((i) => i.status === 'DECLINED')} />
          <Quotations request={r} />
          <Claim request={r} />
          {/* Chỉ phần đã làm xong mới có bảo hành phần sửa */}
          {r.items.some((i) => i.status === 'DONE') ? <RepairWarranties requestId={r.requestId} /> : null}
          {r.purchasedPackages ? (
            <Panel>
              <SectionTitle>Gói dịch vụ đã mua</SectionTitle>
              <PurchasedPackages packages={r.purchasedPackages} />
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

function Items({ title, items }: { title: string; items: ServiceItem[] }) {
  const theme = useAppTheme()
  if (items.length === 0) return null
  return (
    <Panel>
      <SectionTitle detail={`${items.length} hạng mục`}>{title}</SectionTitle>
      {items.map((item, i) => {
        const covered = remediesText(item.coveredRemedies)
        const payable = remediesText(item.payableRemedies)
        return (
          <ListRow key={item.itemId} last={i === items.length - 1} style={styles.top}>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: theme.text }]}>{item.description}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>{item.diagnosis}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>{itemCoverageText(item)}</Text>
              {item.coverageReason && !itemUndecided(item) ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>{item.coverageReason}</Text>
              ) : null}
              {covered && !itemUndecided(item) ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>Bảo hành chịu: {covered}</Text>
              ) : null}
              {payable && !itemUndecided(item) ? (
                <Text style={[styles.meta, { color: theme.text }]}>Bạn trả: {payable}</Text>
              ) : null}
              {item.workResult ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>Kết quả: {item.workResult}</Text>
              ) : null}
            </View>
            <StatusText tone={itemStatus(item.status).tone}>{itemStatus(item.status).label}</StatusText>
          </ListRow>
        )
      })}
    </Panel>
  )
}

/** Ba bước do backend tính; bước phụ (Báo giá, Thanh toán…) ghi dưới. Máy chủ cũ không gửi thì không hiện */
function StageBar({ request }: { request: ServiceRequest }) {
  const theme = useAppTheme()
  const progress = stageProgress(request)
  if (!progress) return null
  return (
    <View style={styles.form}>
      <View style={styles.actions}>
        {progress.steps.map((step, i) => (
          <StatusText
            key={step.label}
            tone={step.state === 'done' ? 'success' : step.state === 'current' ? 'info' : 'neutral'}
          >
            {`${i + 1}. ${step.label}${step.state === 'done' ? ' ✓' : ''}`}
          </StatusText>
        ))}
      </View>
      {progress.detail ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Đang ở bước: {progress.detail}</Text>
      ) : null}
    </View>
  )
}

function Quotations({ request }: { request: ServiceRequest }) {
  const quotations = visibleQuotations(request.quotations)
  if (quotations.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Báo giá sửa chữa</SectionTitle>
      {quotations.map((q, i) => {
        const status = quotationStatus(q.status)
        return (
          <ListRow key={q.quotationId} last={i === quotations.length - 1} style={styles.column}>
            <StatusText tone={status.tone}>
              Lần {q.version}: {status.label}
            </StatusText>
            <RepairQuotationLines quotation={q} />
          </ListRow>
        )
      })}
    </Panel>
  )
}

function Claim({ request }: { request: ServiceRequest }) {
  const claim = request.claim
  if (!claim) return null
  const status = claimStatus(claim)
  return (
    <Panel>
      <SectionTitle>Hỗ trợ thiên tai</SectionTitle>
      <StatusText tone={status.tone}>{status.label}</StatusText>
      <KeyValue label="Thiên tai" value={DISASTERS[claim.disasterType] ?? claim.disasterType} />
      <KeyValue label="Xảy ra lúc" value={formatMoment(claim.incidentOccurredAt)} />
      {claim.status === 'APPROVED' ? (
        <KeyValue
          label="Mức hỗ trợ"
          value={`${claim.coveragePercent}%, tối đa ${formatMoney(claim.perIncidentLimit)} mỗi lần`}
        />
      ) : null}
      {claim.decisionReason ? <KeyValue label="Lý do" value={claim.decisionReason} /> : null}
    </Panel>
  )
}

function RepairWarranties({ requestId }: { requestId: string }) {
  const theme = useAppTheme()
  const query = useRepairWarranties(requestId, true)
  if (query.isSuccess && query.data.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Bảo hành phần đã sửa</SectionTitle>
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {query.data?.map((w, i) => (
        <ListRow key={w.itemId} last={i === query.data.length - 1} style={styles.column}>
          <Text style={[styles.name, { color: theme.text }]}>{w.description}</Text>
          {w.completedScope ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Đã làm: {w.completedScope}</Text>
          ) : null}
          <Text style={[styles.meta, { color: theme.text }]}>
            {w.endsAt
              ? `Bảo hành${w.months ? ` ${w.months} tháng` : ''}, đến ${formatDate(dateOf(w.endsAt))}`
              : 'Chưa bắt đầu tính bảo hành.'}
          </Text>
          {w.policy?.conditions ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Điều kiện: {w.policy.conditions}</Text>
          ) : null}
          {w.policy?.exclusions ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Không bảo hành: {w.policy.exclusions}</Text>
          ) : null}
        </ListRow>
      ))}
    </Panel>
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
  const router = useRouter()
  const theme = useAppTheme()
  const receipts = request.equipmentPickups ?? []
  const [confirming, setConfirming] = useState<string | null>(null)
  const bookable = receipts.flatMap((r) => r.items.filter((i) => i.canBookReturn))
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
        itemActions={(_, item) =>
          item.status === 'RETURNED' || item.status === 'REPLACED' ? (
            <AcknowledgeReturn request={request} item={item} />
          ) : item.returnBookedAt ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Đã đặt lịch lắp lại
              {item.returnPreferredStartsAt ? `, bạn chọn ${formatMoment(item.returnPreferredStartsAt)}` : ''}. Smart
              Solar sẽ xác nhận giờ hẹn.
            </Text>
          ) : null
        }
        purchaseAction={(purchase) =>
          purchase.contractId ? (
            <Button
              label="Xem hợp đồng mới"
              icon="document-text-outline"
              variant="secondary"
              compact
              onPress={() =>
                router.push({ pathname: '/customer/contracts/[id]', params: { id: purchase.contractId! } })
              }
            />
          ) : null
        }
      />
      {bookable.length > 0 ? <ReturnBooking request={request} items={bookable} /> : null}
    </Panel>
  )
}

/**
 * Thiết bị đã sửa xong hoặc đã có thiết bị thay thế (`canBookReturn`): khách chọn thiết bị và giờ mong muốn để Smart Solar hẹn buổi
 * lắp. Lỗi AFTER_SALES_RETURN_NOT_READY / AFTER_SALES_RETURN_ALREADY_BOOKED thì tải lại
 */
function ReturnBooking({ request, items }: { request: ServiceRequest; items: PickupItem[] }) {
  const theme = useAppTheme()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>(() => items.map((i) => i.pickupItemId))
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const book = useServiceRequestWrite(
    request.requestId,
    (body: { pickupItemIds: string[]; preferredStartsAt: string; note: string | null }) =>
      serviceRequestService.bookReturn(request.requestId, body),
  )
  if (!open)
    return (
      <View style={styles.form}>
        <Text style={[styles.meta, { color: theme.text }]}>
          {items.length} thiết bị đã sẵn sàng lắp lại. Chọn giờ bạn muốn để Smart Solar hẹn lịch.
        </Text>
        <Button label="Đặt lịch lắp lại" icon="calendar-outline" onPress={() => setOpen(true)} />
      </View>
    )

  function submit() {
    const preferredStartsAt = futureMoment(date, time, Date.now())
    const problem = returnBookingError({ pickupItemIds: picked, preferredStartsAt, note })
    if (problem || !preferredStartsAt) return setError(problem ?? 'Vui lòng thử lại.')
    setError('')
    book
      .mutateAsync({ pickupItemIds: picked, preferredStartsAt, note: note.trim() || null })
      .then(() => setOpen(false))
      .catch((e: unknown) => setError(errorText(e)))
  }

  return (
    <View style={styles.form}>
      <Text style={[styles.name, { color: theme.text }]}>Đặt lịch lắp lại</Text>
      <View style={styles.actions}>
        {items.map((item) => {
          const on = picked.includes(item.pickupItemId)
          return (
            <Button
              key={item.pickupItemId}
              label={`${item.manufacturer} ${item.model}, ${item.replacement?.serialNumber ?? item.originalSerialNumber}`}
              icon={on ? 'checkmark-circle' : 'ellipse-outline'}
              variant={on ? 'primary' : 'secondary'}
              compact
              disabled={book.isPending}
              onPress={() => {
                setPicked((all) => (on ? all.filter((x) => x !== item.pickupItemId) : [...all, item.pickupItemId]))
                setError('')
              }}
            />
          )
        })}
      </View>
      <Field
        label="Ngày (dd/mm/yyyy)"
        value={date}
        onChangeText={(v) => {
          setDate(v)
          setError('')
        }}
        keyboardType="numbers-and-punctuation"
        editable={!book.isPending}
      />
      <Field
        label="Giờ (hh:mm)"
        value={time}
        onChangeText={(v) => {
          setTime(v)
          setError('')
        }}
        keyboardType="numbers-and-punctuation"
        editable={!book.isPending}
      />
      <Field
        label="Ghi chú (không bắt buộc)"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={RETURN_NOTE_MAX}
        editable={!book.isPending}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={book.isPending} onPress={() => setOpen(false)} />
        <Button label="Gửi lịch mong muốn" icon="send-outline" compact loading={book.isPending} onPress={submit} />
      </View>
    </View>
  )
}

/** Khách xác nhận đã nhận lại thiết bị. API không báo đã xác nhận trước đó hay chưa; gửi lại không đổi gì */
function AcknowledgeReturn({ request, item }: { request: ServiceRequest; item: PickupItem }) {
  const theme = useAppTheme()
  const ack = useServiceRequestWrite(request.requestId, () =>
    serviceRequestService.acknowledgeReturn(item.pickupItemId, null),
  )
  if (ack.isSuccess) return <StatusText tone="success">Bạn đã xác nhận nhận lại thiết bị</StatusText>
  const text =
    item.repairOutcome === 'NOT_REPAIRED'
      ? 'Bạn nhận lại thiết bị cũ, thiết bị này chưa được sửa.'
      : item.status === 'REPLACED'
        ? 'Bạn nhận thiết bị thay thế đã lắp tại công trình.'
        : 'Bạn nhận lại thiết bị đã sửa xong và đã lắp.'
  return (
    <View style={styles.form}>
      <Button
        label={item.repairOutcome === 'NOT_REPAIRED' ? 'Xác nhận đã nhận lại (chưa sửa)' : 'Xác nhận đã nhận lại'}
        icon="checkmark-done-outline"
        variant="secondary"
        compact
        loading={ack.isPending}
        onPress={() =>
          Alert.alert('Xác nhận nhận lại thiết bị?', `${text} Serial ${item.returnedSerialNumber ?? ''}.`, [
            { text: 'Xem lại', style: 'cancel' },
            { text: 'Xác nhận', onPress: () => ack.mutate(undefined) },
          ])
        }
      />
      {ack.error ? <Text style={[styles.error, { color: theme.danger }]}>{errorText(ack.error)}</Text> : null}
    </View>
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
              onPress={() => (reason.trim() ? send(false) : setError('Ghi điều chưa đạt để Smart Solar xem.'))}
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
  column: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { gap: 8 },
})
