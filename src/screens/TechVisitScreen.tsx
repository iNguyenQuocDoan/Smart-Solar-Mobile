import { useLocalSearchParams, useRouter } from 'expo-router'
import { useRef, useState, type ComponentRef } from 'react'
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native'
import { PhotoButtons, PhotoGrid, pickPhotos } from '@/components/Photos'
import {
  BackButton,
  Button,
  ChoiceGroup,
  Field,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StatusText,
} from '@/components/ui'
import { TechPackageOrderPanel } from '@/components/packages/TechPackageOrderPanel'
import { PackageCashPanel } from '@/components/payment/PackageCashPanel'
import { DamagedDevices } from '@/components/visit/DamagedDevices'
import { ItemFields } from '@/components/visit/DiagnosisForm'
import { OnSiteWait } from '@/components/visit/OnSiteWait'
import { OnSiteCompletion, RepairQuotation } from '@/components/visit/RepairQuotation'
import { ReplacementFields } from '@/components/visit/ReplacementFields'
import { VisitItems } from '@/components/visit/VisitItems'
import { DeviceCheckSection, PickupSection } from '@/components/visit/VisitPickups'
import { usePickups, useVisit, useVisitWarranty, useVisitWrite } from '@/hooks/queries'
import {
  ITEM_DIAGNOSIS_MAX,
  ITEM_PARTS_MAX,
  NOTE_MAX,
  REPORT_MAX,
  VISIT_PURPOSES,
  awaitsAnswer,
  canReportAbsence,
  canReportInspection,
  canReportWork,
  canStart,
  finishLabel,
  inspectionBody,
  inspectionError,
  newItem,
  ownPhotos,
  replaceableItems,
  replacementBlockedText,
  replacementError,
  reportableItems,
  requestKindLabel,
  startBlocker,
  startOpensAt,
  visitStatus,
  waitText,
  workReportBody,
  workReportErrorText,
  workResultError,
  type ItemDraft,
  type ReplacementDraft,
  type ResultDraft,
  type WorkOutcome,
} from '@/lib/afterSalesVisit'
import type { ServiceItemDiagnosisView } from '@/lib/api/businessV3'
import { ApiError } from '@/lib/api/errors'
import { visitService } from '@/lib/api/services'
import type { AfterSalesVisit, PickupReceipt } from '@/lib/api/types'
import { formatAppointment, formatMoment } from '@/lib/format'
import {
  isUnrepairedReturn,
  offSiteItemIds,
  onSite,
  pickupAwaitingCustomer,
  returnableItems,
  swappedItemIds,
} from '@/lib/pickup'
import { awaitingPurchase, quotableItems, type MethodSource } from '@/lib/serviceQuotation'
import { useAppTheme } from '@/theme/theme'

// Một buổi bảo hành / sửa chữa / bảo trì: nhận hoặc từ chối, bắt đầu khi tới nơi, chụp ảnh, mang thiết bị đi sửa hoặc lắp lại,
// báo kết quả kiểm tra kèm mã lỗi, báo giá và thu phần khách trả, ở lại sửa luôn, báo kết quả công việc, hoặc báo khách vắng

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

function nextStep(
  v: AfterSalesVisit,
  receipts: PickupReceipt[],
  requestStatus: string | undefined,
  now: number,
  methods: MethodSource,
) {
  if (awaitsAnswer(v)) return 'Smart Solar giao buổi hẹn này cho bạn. Xem yêu cầu rồi nhận hoặc từ chối.'
  if (v.status === 'SCHEDULED') {
    const blocked = startBlocker(v, now)
    if (blocked === 'early')
      return `Bắt đầu được từ ${formatMoment(startOpensAt(v).toISOString())}, 2 giờ trước giờ hẹn.`
    return blocked ?? 'Tới công trình thì bấm Bắt đầu.'
  }
  if (v.waitingOnSite) return waitText(requestStatus, awaitingPurchase(v.items, methods).length)
  if (returnableItems(v, receipts).some((x) => !isUnrepairedReturn(x.item)))
    return 'Lắp lại thiết bị đã sửa xong: gõ đúng serial trên tem và chụp ảnh khi lắp.'
  if (pickupAwaitingCustomer(receipts, v.visitId))
    return 'Chờ khách xác nhận phiếu nhận thiết bị trên điện thoại hoặc web của họ, rồi gửi báo cáo.'
  if (v.status === 'IN_PROGRESS')
    return v.purpose === 'INSPECTION'
      ? 'Chụp ảnh hiện trường rồi gửi kết quả kiểm tra.'
      : 'Chụp ảnh sau khi làm rồi gửi báo cáo công việc.'
  if (v.status === 'REPORTED')
    return requestStatus === 'AWAITING_QUOTATION' && quotableItems(v.items, methods).length > 0
      ? 'Hệ thống đã xét bảo hành. Lập báo giá phần khách phải trả.'
      : 'Đã gửi báo cáo.'
  if (v.status === 'CUSTOMER_ABSENT') return 'Đã báo khách vắng. Smart Solar sẽ hẹn lại.'
  if (v.status === 'DECLINED') return 'Bạn đã từ chối buổi hẹn này.'
  return visitStatus(v).label
}

export function TechVisitScreen() {
  const router = useRouter()
  const theme = useAppTheme()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const query = useVisit(id)
  const pickups = usePickups(id)
  const receipts = pickups.data ?? []
  const [now] = useState(() => Date.now())
  const v = query.data
  const accepted = v?.assignmentStatus === 'ACCEPTED'
  const warranty = useVisitWarranty(id, { enabled: accepted, waiting: Boolean(v?.waitingOnSite) })
  const requestStatus = warranty.data?.requestStatus
  const status = v ? visitStatus(v) : null
  const danger = v ? awaitsAnswer(v) || (v.status === 'IN_PROGRESS' && !v.waitingOnSite) : false
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const damagedAt = useRef(0)
  const showDamaged = () => scroll.current?.scrollTo({ y: Math.max(0, damagedAt.current - 8), animated: true })

  return (
    <Screen
      ref={scroll}
      refreshing={query.isRefetching}
      onRefresh={() => void Promise.all([query.refetch(), pickups.refetch(), accepted ? warranty.refetch() : null])}
    >
      <BackButton onPress={() => router.back()} />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {v && status ? (
        <>
          <View style={styles.heading}>
            <PageHeader
              title={`${VISIT_PURPOSES[v.purpose] ?? 'Buổi hẹn'} ${v.requestNumber}`}
              description={formatAppointment(v.startsAt, v.endsAt)}
            />
            <StatusText tone={status.tone}>{status.label}</StatusText>
          </View>
          <Panel>
            <SectionTitle>Tình hình</SectionTitle>
            <Text style={[styles.body, { color: danger ? theme.danger : theme.text }]}>
              {nextStep(v, receipts, requestStatus, now, warranty.data?.items ?? [])}
            </Text>
            {awaitsAnswer(v) ? <Respond visit={v} /> : null}
            {canStart(v) && startBlocker(v, now) === null ? <StartVisit visit={v} /> : null}
            {canReportAbsence(v) && startBlocker(v, now) === null ? <Absence visit={v} /> : null}
          </Panel>
          <Panel>
            <SectionTitle detail={requestKindLabel(v.requestKind)}>Yêu cầu của khách</SectionTitle>
            <Text style={[styles.body, { color: theme.text }]}>{v.description}</Text>
            {v.siteAddress ? <KeyValue label="Địa chỉ" value={v.siteAddress} /> : null}
            {v.siteAddress ? (
              <Button
                label="Mở bản đồ"
                icon="map-outline"
                variant="secondary"
                compact
                onPress={() =>
                  void Linking.openURL(
                    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.siteAddress!)}`,
                  )
                }
              />
            ) : null}
          </Panel>
          {v.waitingOnSite ? (
            <OnSiteWait
              visit={v}
              requestStatus={requestStatus}
              purchases={awaitingPurchase(v.items, warranty.data?.items ?? []).length}
            />
          ) : null}
          <VisitItems visit={v} warranty={warranty} />
          <DamagedDevices visit={v} onLayout={(e) => (damagedAt.current = e.nativeEvent.layout.y)} />
          {accepted ? (
            <RepairQuotation
              visit={v}
              requestStatus={requestStatus}
              diagnoses={warranty.data?.items}
              onShowDamaged={showDamaged}
            />
          ) : null}
          {accepted && warranty.data?.projectId ? <PackageCashPanel projectId={warranty.data.projectId} /> : null}
          {accepted && warranty.data?.projectId ? (
            <TechPackageOrderPanel
              projectId={warranty.data.projectId}
              warrantyEnds={new Map(warranty.data.assets.map((a) => [a.assetId, a.warrantyEndsAt]))}
            />
          ) : null}
          {v.status === 'REPORTED' && accepted && requestStatus === 'PENDING_CUSTOMER_ACCEPTANCE' ? (
            <OnSiteCompletion visit={v} />
          ) : null}
          {v.status === 'IN_PROGRESS' || v.evidence.length > 0 ? <VisitPhotos visit={v} /> : null}
          <PickupSection visit={v} receipts={receipts} diagnoses={warranty.data?.items ?? []} />
          {onSite(v) ? <DeviceCheckSection visit={v} /> : null}
          {canReportInspection(v) ? <InspectionForm visit={v} /> : null}
          {canReportWork(v) ? (
            <WorkForm
              visit={v}
              diagnoses={warranty.data?.items.filter((d) => !swappedItemIds(receipts).has(d.itemId))}
              offSite={offSiteItemIds(receipts)}
              blocked={pickupAwaitingCustomer(receipts, v.visitId)}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  )
}

function Respond({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const respond = useVisitWrite(visit.visitId, ({ accept, reason }: { accept: boolean; reason: string | null }) =>
    visitService.respond(visit.visitId, accept, reason),
  )
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  function send(accept: boolean) {
    if (!accept && !reason.trim()) return setError('Ghi lý do từ chối để Smart Solar xếp người khác.')
    setError('')
    respond.mutateAsync({ accept, reason: accept ? null : reason.trim() }).catch((e: unknown) => setError(errorText(e)))
  }

  return (
    <View style={styles.form}>
      {declining ? (
        <>
          <Field
            label="Lý do từ chối"
            value={reason}
            onChangeText={(value) => {
              setReason(value)
              setError('')
            }}
            multiline
            maxLength={NOTE_MAX}
            error={error || undefined}
          />
          <View style={styles.actions}>
            <Button
              label="Thôi"
              variant="secondary"
              compact
              disabled={respond.isPending}
              onPress={() => setDeclining(false)}
            />
            <Button
              label="Xác nhận từ chối"
              variant="danger"
              compact
              loading={respond.isPending}
              onPress={() => send(false)}
            />
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <Button
            label="Nhận việc"
            icon="checkmark-circle-outline"
            loading={respond.isPending}
            onPress={() => send(true)}
          />
          <Button label="Từ chối" icon="close-circle-outline" variant="danger" onPress={() => setDeclining(true)} />
        </View>
      )}
      {error && !declining ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

function StartVisit({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const start = useVisitWrite(visit.visitId, () => visitService.start(visit.visitId))
  const [error, setError] = useState('')
  return (
    <>
      <Button
        label="Bắt đầu"
        icon="play-outline"
        loading={start.isPending}
        onPress={() => {
          setError('')
          start.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
        }}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </>
  )
}

function Absence({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const absence = useVisitWrite(visit.visitId, (note: string | null) => visitService.reportAbsence(visit.visitId, note))
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  if (!open)
    return (
      <Button
        label="Khách vắng"
        icon="person-remove-outline"
        variant="secondary"
        compact
        onPress={() => setOpen(true)}
      />
    )
  return (
    <View style={styles.form}>
      <Field
        label="Ghi chú"
        hint="Ví dụ: gọi 3 lần không nghe máy, cổng khoá."
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={NOTE_MAX}
      />
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={absence.isPending} onPress={() => setOpen(false)} />
        <Button
          label="Báo khách vắng"
          variant="danger"
          compact
          loading={absence.isPending}
          onPress={() =>
            Alert.alert('Báo khách vắng?', 'Buổi này không tính tiền, Smart Solar sẽ hẹn lại.', [
              { text: 'Xem lại', style: 'cancel' },
              {
                text: 'Báo khách vắng',
                onPress: () => {
                  setError('')
                  absence.mutateAsync(note.trim() || null).catch((e: unknown) => setError(errorText(e)))
                },
              },
            ])
          }
        />
      </View>
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

function VisitPhotos({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const add = useVisitWrite(visit.visitId, (image: Parameters<typeof visitService.addPhoto>[1]) =>
    visitService.addPhoto(visit.visitId, image),
  )
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const open = visit.status === 'IN_PROGRESS'

  async function upload(source: 'camera' | 'library') {
    setError('')
    try {
      const images = await pickPhotos(source)
      for (const [i, image] of images.entries()) {
        setProgress(`Đang tải ảnh ${i + 1}/${images.length}…`)
        await add.mutateAsync(image)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setProgress('')
    }
  }

  return (
    <Panel>
      <SectionTitle
        detail={
          open
            ? `${ownPhotos(visit).length} ảnh của buổi này. Báo cáo cần ít nhất một ảnh.`
            : `${visit.evidence.length} ảnh`
        }
      >
        Ảnh hiện trường
      </SectionTitle>
      {open ? <PhotoButtons disabled={Boolean(progress)} onPick={(source) => void upload(source)} /> : null}
      {progress ? <Text style={[styles.meta, { color: theme.textMuted }]}>{progress}</Text> : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <PhotoGrid
        items={visit.evidence.map((e) => ({
          id: e.evidenceId,
          label: formatMoment(e.addedAt),
          fetchUrl: () => visitService.photoUrl(visit.visitId, e.evidenceId),
        }))}
      />
    </Panel>
  )
}

function InspectionForm({ visit }: { visit: AfterSalesVisit }) {
  const theme = useAppTheme()
  const send = useVisitWrite(visit.visitId, (body: unknown) => visitService.reportInspection(visit.visitId, body))
  const [report, setReport] = useState('')
  const [noFault, setNoFault] = useState<boolean | null>(null)
  const [items, setItems] = useState<ItemDraft[]>([])
  const [stay, setStay] = useState(false)
  const [error, setError] = useState('')
  const update = (key: number, patch: Partial<ItemDraft>) => {
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...patch } : i)))
    setError('')
  }

  function submit() {
    if (noFault === null) return setError('Chọn có phát hiện lỗi hay không.')
    const draft = { report, noFault, items, stayOnSite: stay }
    const problem = inspectionError(draft)
    if (problem) return setError(problem)
    if (ownPhotos(visit).length === 0) return setError('Chụp ít nhất một ảnh hiện trường trước khi gửi.')
    Alert.alert(
      'Gửi kết quả kiểm tra?',
      noFault
        ? 'Không phát hiện lỗi.'
        : `${items.length} hạng mục hỏng. Hệ thống tự xét bảo hành ngay khi gửi; thiếu thông tin thì bạn ghi bổ sung ở mục Hạng mục.${stay ? ' Buổi hẹn vẫn mở để sửa luôn khi đủ điều kiện.' : ''}`,
      [
        { text: 'Xem lại', style: 'cancel' },
        {
          text: 'Gửi',
          onPress: () => {
            setError('')
            send.mutateAsync(inspectionBody(draft)).catch((e: unknown) => setError(errorText(e)))
          },
        },
      ],
    )
  }

  return (
    <Panel>
      <SectionTitle>Kết quả kiểm tra</SectionTitle>
      <Field
        label="Bạn đã kiểm tra gì và thấy gì"
        value={report}
        onChangeText={(value) => {
          setReport(value)
          setError('')
        }}
        multiline
        maxLength={REPORT_MAX}
      />
      <ChoiceGroup
        label="Phát hiện lỗi"
        value={noFault === null ? null : noFault ? 'none' : 'found'}
        options={[
          { value: 'found', label: 'Có hạng mục hỏng' },
          { value: 'none', label: 'Không phát hiện lỗi' },
        ]}
        onChange={(value) => {
          setNoFault(value === 'none')
          if (value === 'found' && items.length === 0) setItems([newItem()])
          setError('')
        }}
      />
      {noFault === false
        ? items.map((item, i) => (
            <View key={item.key} style={styles.form}>
              <Text style={[styles.name, { color: theme.text }]}>Hạng mục {i + 1}</Text>
              <ItemFields
                visitId={visit.visitId}
                assets={visit.assets}
                item={item}
                disabled={send.isPending}
                onChange={(patch) => update(item.key, patch)}
              />
              <Button
                label={`Bỏ hạng mục ${i + 1}`}
                icon="trash-outline"
                variant="danger"
                compact
                onPress={() => setItems((all) => all.filter((x) => x.key !== item.key))}
              />
            </View>
          ))
        : null}
      {noFault === false ? (
        <Button
          label="Thêm hạng mục"
          icon="add"
          variant="secondary"
          compact
          onPress={() => setItems((all) => [...all, newItem()])}
        />
      ) : null}
      {noFault === false ? (
        <ChoiceGroup
          label="Sau khi gửi"
          value={stay ? 'stay' : 'leave'}
          options={[
            { value: 'leave', label: 'Kết thúc buổi' },
            { value: 'stay', label: 'Chờ tại đây để sửa luôn' },
          ]}
          onChange={(value) => setStay(value === 'stay')}
        />
      ) : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <Button label={finishLabel('INSPECTION')} icon="send-outline" loading={send.isPending} onPress={submit} />
    </Panel>
  )
}

function WorkForm({
  visit,
  diagnoses,
  offSite,
  blocked,
}: {
  visit: AfterSalesVisit
  /** Chưa tải được thì chưa biết hạng mục nào được thay thiết bị: chưa cho gửi */
  diagnoses: ServiceItemDiagnosisView[] | undefined
  offSite: Set<string>
  blocked: boolean
}) {
  const theme = useAppTheme()
  const send = useVisitWrite(visit.visitId, (body: unknown) => visitService.reportWork(visit.visitId, body))
  const authorized = reportableItems(visit, offSite)
  const away = visit.items.filter((i) => i.status === 'AUTHORIZED').length - authorized.length
  const [report, setReport] = useState('')
  const [results, setResults] = useState<Record<string, ResultDraft>>({})
  const replaceable = replaceableItems(visit, diagnoses ?? [], offSite)
  const [replacements, setReplacements] = useState<Record<string, ReplacementDraft>>({})
  const [findingNote, setFindingNote] = useState('')
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState<WorkOutcome | null>(null)
  const resultOf = (itemId: string): ResultDraft => results[itemId] ?? { workResult: '', partsUsed: '' }
  const setResult = (itemId: string, patch: Partial<ResultDraft>) => {
    setResults((all) => ({ ...all, [itemId]: { ...resultOf(itemId), ...patch } }))
    setError('')
  }
  // Không có hạng mục cần báo (buổi chỉ lắp lại thiết bị đã về) thì coi như làm xong
  const finished = authorized.length === 0 || outcome === 'COMPLETED'
  const failed = authorized.length > 0 && outcome === 'NOT_COMPLETED'

  function submit() {
    if (!report.trim()) return setError('Ghi việc bạn đã làm.')
    if (!diagnoses) return setError('Chưa tải được thông tin bảo hành của hạng mục. Kéo xuống để tải lại.')
    const resultProblem = workResultError(visit, outcome, findingNote, offSite)
    if (resultProblem) return setError(resultProblem)
    const problem = finished ? replacementError(replaceable, replacements) : null
    if (problem) return setError(problem)
    if (ownPhotos(visit).length === 0) return setError('Chụp ít nhất một ảnh hiện trường trước khi gửi.')
    Alert.alert(
      `${finishLabel(visit.purpose)}?`,
      failed
        ? 'Không hạng mục nào được ghi là đã sửa. Smart Solar sẽ hẹn buổi khác hoặc mang thiết bị đi sửa.'
        : away > 0
          ? 'Smart Solar sẽ xếp buổi lắp lại khi thiết bị về.'
          : 'Gửi rồi thì không sửa được trên điện thoại.',
      [
        { text: 'Xem lại', style: 'cancel' },
        {
          text: 'Gửi',
          onPress: () => {
            setError('')
            send
              .mutateAsync(
                workReportBody(
                  visit,
                  report,
                  results,
                  findingNote,
                  offSite,
                  replacements,
                  finished ? 'COMPLETED' : 'NOT_COMPLETED',
                ),
              )
              .catch((e: unknown) =>
                setError(
                  (e instanceof ApiError
                    ? (replacementBlockedText(e.code, e.details) ?? workReportErrorText(e.code))
                    : null) ?? errorText(e),
                ),
              )
          },
        },
      ],
    )
  }

  return (
    <Panel>
      <SectionTitle>Báo cáo công việc</SectionTitle>
      <Field
        label="Việc đã làm"
        value={report}
        onChangeText={(value) => {
          setReport(value)
          setError('')
        }}
        multiline
        maxLength={REPORT_MAX}
      />
      {authorized.length > 0 ? (
        <ChoiceGroup
          label="Kết quả buổi làm"
          value={outcome}
          options={[
            { value: 'COMPLETED', label: 'Đã làm xong tất cả' },
            { value: 'NOT_COMPLETED', label: 'Chưa sửa được' },
          ]}
          disabled={send.isPending}
          onChange={(value) => {
            setOutcome(value)
            setError('')
          }}
        />
      ) : null}
      {authorized.map((item) => (
        <View key={item.itemId} style={styles.form}>
          <Text style={[styles.name, { color: theme.text }]}>{item.description}</Text>
          {finished ? (
            <>
              <Field
                label="Kết quả"
                value={resultOf(item.itemId).workResult}
                onChangeText={(workResult) => setResult(item.itemId, { workResult })}
                maxLength={ITEM_DIAGNOSIS_MAX}
              />
              <Field
                label="Vật tư đã dùng"
                value={resultOf(item.itemId).partsUsed}
                onChangeText={(partsUsed) => setResult(item.itemId, { partsUsed })}
                maxLength={ITEM_PARTS_MAX}
              />
            </>
          ) : null}
          {finished && replaceable.some((x) => x.itemId === item.itemId) ? (
            <ReplacementFields
              item={item}
              asset={visit.assets.find((a) => a.assetId === item.assetId)}
              draft={replacements[item.itemId]}
              disabled={send.isPending}
              onChange={(draft) => {
                setReplacements((all) => ({ ...all, [item.itemId]: draft }))
                setError('')
              }}
            />
          ) : null}
        </View>
      ))}
      {away > 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          {away} hạng mục có thiết bị đang mang đi sửa: báo kết quả khi lắp lại ở buổi sau.
        </Text>
      ) : null}
      <Field
        label={failed ? 'Chưa sửa được vì sao' : 'Phát hiện thêm'}
        hint={
          failed
            ? 'Bắt buộc: lý do và việc còn lại, để Smart Solar hẹn buổi khác hoặc mang thiết bị đi sửa.'
            : 'Không bắt buộc. Smart Solar xem để xếp việc tiếp.'
        }
        value={findingNote}
        onChangeText={setFindingNote}
        multiline
        maxLength={ITEM_DIAGNOSIS_MAX}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      {blocked ? (
        <Text style={[styles.meta, { color: theme.warning }]}>
          Khách xác nhận phiếu nhận thiết bị rồi mới gửi được báo cáo.
        </Text>
      ) : null}
      <Button
        label={finishLabel(visit.purpose)}
        icon="send-outline"
        loading={send.isPending}
        disabled={blocked}
        onPress={submit}
      />
    </Panel>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 2 },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { gap: 8 },
})
