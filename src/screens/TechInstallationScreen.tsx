import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, StyleSheet, Text, View } from 'react-native'
import { ContractedEquipment } from '@/components/ContractedEquipment'
import { InstalledEquipment } from '@/components/installation/InstalledEquipment'
import { SerialSheet, type SerialTarget } from '@/components/installation/SerialSheet'
import { PackageCashPanel } from '@/components/payment/PackageCashPanel'
import { PhotoButtons, PhotoGrid, pickPhotos } from '@/components/Photos'
import {
  BackButton,
  Button,
  Field,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StatusText,
} from '@/components/ui'
import { useContractedEquipment, useInstallationWrite, useTechInstallation } from '@/hooks/queries'
import { ApiError } from '@/lib/api/client'
import { techInstallationService } from '@/lib/api/services'
import type { ContractedEquipment as ContractedView, InstallationProject } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { unidentifiedAssets } from '@/lib/serials'
import {
  REASON_MAX,
  REPORT_MAX,
  assignmentEnded,
  awaitsAnswer,
  awaitsStart,
  canWork,
  completionChecklist,
  completionReady,
  equipmentCards,
  installationStatus,
  nextStep,
  showsWork,
  temporaryLots,
  unitsText,
} from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Một công trình lắp đặt được giao: nhận / từ chối, bắt đầu, chụp ảnh, ghi thiết bị đã lắp theo serial (từng thiết bị, danh
// sách, dải) hoặc tạm theo số lượng, ghi vật tư, gửi báo cáo hoàn thành để khách nghiệm thu. Kỹ thuật viên không thấy checklist
// hay nhật ký nội bộ

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

export function TechInstallationScreen() {
  const router = useRouter()
  const theme = useAppTheme()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const query = useTechInstallation(id)
  // Hợp đồng so với thực tế: số lượng được ghi và điều kiện báo hoàn thành; chỉ tải khi đã bắt đầu
  const contracted = useContractedEquipment(id, Boolean(query.data && showsWork(query.data)))
  const [now] = useState(() => Date.now())
  const [serialTarget, setSerialTarget] = useState<SerialTarget | null>(null)
  // Mỗi lần mở hộp ghi serial là một hộp mới
  const [sheetKey, setSheetKey] = useState(0)
  const [note, setNote] = useState('')
  const openSerials = (target: SerialTarget) => {
    setNote('')
    setSheetKey((k) => k + 1)
    setSerialTarget(target)
  }
  const view = query.data
  const step = view ? nextStep(view, now) : { text: '', tone: 'neutral' as const }
  const answering = view ? awaitsAnswer(view) : false
  // Nút bắt đầu luôn hiện khi đã nhận và chờ bắt đầu, như web: `canStart` tính lúc tải, mở màn trước giờ thì vẫn bấm được khi tới
  // giờ; backend kiểm lại ngày, khung giờ, hạng mục và báo lý do dưới nút nếu chưa cho
  const starting = view ? awaitsStart(view) : false

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <BackButton onPress={() => router.back()} />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {view ? (
        <>
          <View style={styles.heading}>
            <PageHeader
              title={view.site?.propertyName ?? 'Công trình lắp đặt'}
              description={`${formatMoment(view.startsAt)} đến ${formatMoment(view.endsAt)}`}
            />
            <StatusText tone={installationStatus(view).tone}>{installationStatus(view).label}</StatusText>
          </View>
          {step.text || answering || starting ? (
            <Panel>
              <SectionTitle detail={view.currentRound > 1 ? `Lượt ${view.currentRound}` : undefined}>
                Tình hình
              </SectionTitle>
              {step.text ? (
                <Text style={[styles.body, { color: step.tone === 'danger' ? theme.danger : theme.text }]}>
                  {step.text}
                </Text>
              ) : null}
              {answering ? <AnswerAssignment view={view} ended={assignmentEnded(view, now)} /> : null}
              {starting ? <StartInstallation view={view} /> : null}
            </Panel>
          ) : null}
          <PackageCashPanel projectId={view.projectId} />
          {showsWork(view) ? <InstallationPhotos view={view} /> : null}
          {showsWork(view) ? (
            <InstalledEquipment
              view={view}
              sheetOpen={serialTarget !== null}
              note={note}
              onRegister={openSerials}
            />
          ) : null}
          {showsWork(view) ? <ContractedEquipment view={view} /> : null}
          {canWork(view) || view.acceptances.length > 0 ? (
            <CompletionReport view={view} contracted={contracted.data} onAddSerials={openSerials} />
          ) : null}
          {serialTarget ? (
            <SerialSheet
              key={sheetKey}
              view={view}
              contracted={contracted.data}
              target={serialTarget}
              onClose={() => setSerialTarget(null)}
              onDone={(text) => {
                setNote(text)
                setSerialTarget(null)
              }}
            />
          ) : null}
          {view.site ? (
            <Panel>
              <SectionTitle>Công trình</SectionTitle>
              <KeyValue
                label="Địa chỉ"
                value={
                  [view.site.streetLine, view.site.ward, view.site.district, view.site.province]
                    .filter(Boolean)
                    .join(', ') || '—'
                }
              />
              <KeyValue label="Khu vực" value={view.zoneName ?? '—'} />
              <KeyValue label="Khách hàng" value={view.site.customerName || '—'} />
              <KeyValue label="Điện thoại" value={view.site.customerPhone || '—'} />
              <View style={styles.actions}>
                <Button
                  label="Mở bản đồ"
                  icon="map-outline"
                  variant="secondary"
                  compact
                  onPress={() => {
                    const s = view.site!
                    const address = [s.streetLine, s.ward, s.district, s.province].filter(Boolean).join(', ')
                    void Linking.openURL(
                      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
                    )
                  }}
                />
                {view.site.customerPhone ? (
                  <Button
                    label="Gọi khách"
                    icon="call-outline"
                    variant="secondary"
                    compact
                    onPress={() => void Linking.openURL(`tel:${view.site!.customerPhone}`)}
                  />
                ) : null}
              </View>
            </Panel>
          ) : null}
        </>
      ) : null}
    </Screen>
  )
}

function AnswerAssignment({ view, ended }: { view: InstallationProject; ended: boolean }) {
  const theme = useAppTheme()
  const accept = useInstallationWrite(view.projectId, () =>
    techInstallationService.accept(view.projectId, view.revision),
  )
  const decline = useInstallationWrite(view.projectId, (reason: string) =>
    techInstallationService.decline(view.projectId, view.revision, reason),
  )
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const busy = accept.isPending || decline.isPending

  async function submitDecline() {
    if (!reason.trim()) return setError('Ghi lý do từ chối để quản lý giao người khác.')
    try {
      await decline.mutateAsync(reason.trim())
    } catch (e) {
      setError(errorText(e))
    }
  }

  if (declining)
    return (
      <View style={styles.form}>
        <Field
          label="Lý do từ chối"
          value={reason}
          onChangeText={(value) => {
            setReason(value)
            setError('')
          }}
          multiline
          maxLength={REASON_MAX}
          placeholder="Ví dụ: trùng lịch lắp đặt ở công trình khác"
          error={error || undefined}
        />
        <View style={styles.actions}>
          <Button label="Thôi" variant="secondary" compact disabled={busy} onPress={() => setDeclining(false)} />
          <Button
            label="Xác nhận từ chối"
            variant="danger"
            compact
            loading={decline.isPending}
            onPress={() => void submitDecline()}
          />
        </View>
      </View>
    )
  return (
    <View style={styles.form}>
      <View style={styles.actions}>
        {ended ? null : (
          <Button
            label="Nhận việc"
            icon="checkmark-circle-outline"
            loading={accept.isPending}
            disabled={busy}
            onPress={() => {
              setError('')
              accept.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
            }}
          />
        )}
        <Button
          label="Từ chối"
          icon="close-circle-outline"
          variant="danger"
          disabled={busy}
          onPress={() => setDeclining(true)}
        />
      </View>
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

function StartInstallation({ view }: { view: InstallationProject }) {
  const theme = useAppTheme()
  const client = useQueryClient()
  const start = useInstallationWrite(view.projectId, () => techInstallationService.start(view.projectId))
  const [error, setError] = useState('')
  return (
    <>
      {view.canStart ? <Text style={[styles.body, { color: theme.text }]}>Tới công trình thì bấm bắt đầu.</Text> : null}
      <Button
        label="Bắt đầu lắp đặt"
        icon="play-outline"
        variant={view.canStart ? 'primary' : 'secondary'}
        loading={start.isPending}
        onPress={() => {
          setError('')
          start
            .mutateAsync(undefined)
            // Lịch thi công mang trạng thái dự án: đã bắt đầu thì màn hẹn ngày khoá "Đổi ngày"
            .then(() => client.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'installation-schedules' }))
            .catch((e: unknown) => setError(errorText(e)))
        }}
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
    </>
  )
}

function InstallationPhotos({ view }: { view: InstallationProject }) {
  const theme = useAppTheme()
  const add = useInstallationWrite(view.projectId, (image: Parameters<typeof techInstallationService.addPhoto>[1]) =>
    techInstallationService.addPhoto(view.projectId, image),
  )
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const work = canWork(view)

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
      <SectionTitle>Ảnh lắp đặt</SectionTitle>
      {work ? <PhotoButtons disabled={Boolean(progress)} onPick={(source) => void upload(source)} /> : null}
      {progress ? <Text style={[styles.meta, { color: theme.textMuted }]}>{progress}</Text> : null}
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <PhotoGrid
        items={[...view.evidence].reverse().map((e) => ({
          id: e.evidenceId,
          label: view.currentRound > 1 ? `Lượt ${e.round}` : '',
          fetchUrl: () => techInstallationService.photoUrl(view.projectId, e.evidenceId),
        }))}
      />
    </Panel>
  )
}

/**
 * Báo cáo hoàn thành: điều kiện theo thứ tự backend kiểm, chỉ gửi được khi đủ điều kiện bắt buộc (backend vẫn kiểm lại). Gửi xong
 * là chờ khách nghiệm thu, chưa phải hoàn thành; thiết bị và vật tư bị khoá tới khi khách nghiệm thu hoặc trả về sửa
 */
function CompletionReport({
  view,
  contracted,
  onAddSerials,
}: {
  view: InstallationProject
  contracted: ContractedView | undefined
  onAddSerials: (target: SerialTarget) => void
}) {
  const theme = useAppTheme()
  const report = useInstallationWrite(view.projectId, (text: string) =>
    techInstallationService.report(view.projectId, view.revision, text),
  )
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [unidentified, setUnidentified] = useState<string | null>(null)
  const work = canWork(view)
  const checks = completionChecklist(view, contracted)
  const ready = completionReady(checks)
  const lots = temporaryLots(view.assets)
  const canFix = work && contracted?.canModifyAssets !== false && lots.length > 0

  // Mở hộp bổ sung serial cho lô backend báo (hoặc lô đầu tiên còn thiếu)
  function addSerials() {
    const lot = lots.find((a) => a.assetId === unidentified) ?? lots[0]
    const card = lot ? equipmentCards(view.assets, contracted).find((c) => c.rows.includes(lot)) : undefined
    if (lot && card?.registrable) onAddSerials({ kind: 'lot', card, lot })
  }

  function send() {
    report
      .mutateAsync(text.trim())
      .then(() => setText(''))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === 'INSTALLATION_SERIALS_REQUIRED') {
          const rows = unidentifiedAssets(e.details)
          const counts = ['PANEL', 'INVERTER'].map((assetType) => ({
            assetType,
            units: rows.filter((r) => r.assetType === assetType).reduce((sum, r) => sum + r.quantity, 0),
          }))
          setUnidentified(rows[0]?.assetId ?? null)
          return setError(`Còn ${unitsText(counts) || 'thiết bị'} chưa có serial. Bổ sung serial rồi gửi lại.`)
        }
        setError(errorText(e))
      })
  }

  function askSend() {
    setError('')
    if (!text.trim()) return setError('Viết nội dung báo cáo: đã lắp gì, đấu nối thế nào, còn gì cần lưu ý.')
    if (!ready) return setError('Còn điều kiện chưa đạt ở trên.')
    Alert.alert(
      'Gửi báo cáo hoàn thành?',
      'Công trình chuyển sang chờ khách nghiệm thu. Từ lúc đó không sửa được thiết bị, vật tư.',
      [
        { text: 'Xem lại', style: 'cancel' },
        { text: 'Gửi báo cáo', onPress: send },
      ],
    )
  }

  return (
    <Panel>
      <SectionTitle>Báo cáo hoàn thành</SectionTitle>
      {work ? (
        <>
          <View style={styles.checks}>
            {checks.map((c) => (
              <View
                key={c.key}
                style={styles.check}
                accessible
                accessibilityLabel={`${c.ok ? 'Đạt' : c.blocking ? 'Chưa đạt' : 'Nhắc'}: ${c.text}`}
              >
                <Ionicons
                  name={c.ok ? 'checkmark-circle' : c.blocking ? 'alert-circle' : 'ellipse-outline'}
                  size={18}
                  color={c.ok ? theme.success : c.blocking ? theme.warning : theme.textMuted}
                />
                <Text style={[styles.body, styles.flex, { color: c.ok || c.blocking ? theme.text : theme.textMuted }]}>
                  {c.text}
                </Text>
              </View>
            ))}
          </View>
          {canFix ? (
            <View style={styles.actions}>
              <Button label="Bổ sung serial" icon="barcode-outline" variant="secondary" compact onPress={addSerials} />
            </View>
          ) : null}
          <Field
            label="Nội dung báo cáo"
            value={text}
            onChangeText={(value) => {
              setText(value)
              setError('')
            }}
            multiline
            maxLength={REPORT_MAX}
            error={error || undefined}
          />
          <Button
            label="Gửi báo cáo hoàn thành"
            icon="send-outline"
            loading={report.isPending}
            disabled={!ready}
            onPress={askSend}
          />
          {!ready ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Đạt đủ các điều kiện ở trên thì gửi được.</Text>
          ) : null}
        </>
      ) : null}
      {[...view.acceptances]
        .sort((a, b) => b.round - a.round)
        .map((a) => (
          <View key={a.round} style={styles.history}>
            <Text style={[styles.name, { color: theme.text }]}>
              Lượt {a.round}, gửi {formatMoment(a.requestedAt)}
            </Text>
            <Text style={[styles.body, { color: theme.text }]}>{a.completionReport}</Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              {a.decision === 'PENDING'
                ? 'Chờ khách nghiệm thu.'
                : `${a.decision === 'ACCEPTED' ? 'Khách đã nghiệm thu' : a.decidedBy === 'STAFF' ? 'Quản lý trả về sửa' : 'Khách yêu cầu sửa lại'} lúc ${formatMoment(a.decidedAt)}${a.reason ? `: ${a.reason}` : '.'}`}
            </Text>
          </View>
        ))}
    </Panel>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 2 },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: { gap: 8 },
  checks: { gap: 6 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  history: { gap: 2, paddingTop: 4 },
})
