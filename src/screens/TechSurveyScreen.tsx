import Ionicons from '@expo/vector-icons/Ionicons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ActionBar, FieldRegistryProvider, Note, useFieldScroller } from '@/components/form'
import { MenuButton } from '@/components/SideMenu'
import { BomSection } from '@/components/survey/BomSection'
import { PhotosSection, ROOF_PHOTO_ANCHOR, SectionPhotos } from '@/components/survey/PhotosSection'
import { SectionSheet, StepHeader } from '@/components/survey/SectionStepper'
import { StartSurvey } from '@/components/survey/StartSurvey'
import { AmendAssessment } from '@/components/survey/AmendAssessment'
import { SurveySummary } from '@/components/survey/SurveySummary'
import {
  ElectricSection,
  LocationSection,
  ObstacleSection,
  PlanSection,
  RoofSection,
  declaredOf,
} from '@/components/survey/SurveySections'
import { BackButton, Button, Divider, QueryState, SCREEN_PADDING, StatusText } from '@/components/ui'
import { useTechJob } from '@/hooks/queries'
import { useCatalog, useCompleteSurvey, useOnsiteSurvey, useSaveSurvey, useSurveyUploads } from '@/hooks/techJob'
import { ApiError, isStaleRevisionError } from '@/lib/api/errors'
import { onsiteSurveyService } from '@/lib/api/services'
import type { OnSiteSurveyView, TechnicianJob } from '@/lib/api/types'
import { clearSurveyDraft, loadSurveyDraft, saveSurveyDraft } from '@/lib/draftStorage'
import { formatMoment } from '@/lib/format'
import { BOM_ERROR_KEY, FIELD_ERROR_CODES, unitsOf } from '@/lib/onsiteSurvey/billOfMaterials'
import { onSiteSurveyStatusMeta } from '@/lib/onsiteSurvey/display'
import { recoverInterruptedPhotos } from '@/lib/onsiteSurvey/pickers'
import { onOwnAttachmentChange } from '@/lib/onsiteSurvey/surveyUpload'
import { draftChoice, type SurveyDraft } from '@/lib/onsiteSurvey/draft'
import {
  SURVEY_SECTIONS,
  adjacentSection,
  clearTouchedErrors,
  firstErrorKey,
  formDiffers,
  formFromView,
  sectionOfField,
  sectionStatus,
  serverOnSiteSurveyErrors,
  toRequest,
  validateOnSiteSurvey,
  type OnSiteSurveyErrors,
  type OnSiteSurveyForm,
  type SurveySection,
} from '@/lib/onsiteSurvey/form'
import { useAppTheme } from '@/theme/theme'

// Khảo sát tại công trình trên điện thoại, theo luật của backend (OnSiteSurveyHandlers), như OnSiteSurveyPanel của web:
// 1. "Bắt đầu khảo sát" khi tới nơi (backend kiểm giờ theo cài đặt bắt đầu sớm của quản trị).
// 2. Nhập số đo theo từng bước (một phần một màn, "Quay lại" / "Tiếp"), chụp / chọn ảnh; lưu bao nhiêu lần cũng được.
//    Ảnh tải lần lượt ở hàng đợi riêng, trong lúc tải vẫn nhập và chuyển phần được. Số đo tự giữ trên máy (nháp) để mất mạng hay tắt app
//    không mất; bản trên máy khác bản trên hệ thống thì báo "Chưa lưu lên hệ thống".
// 3. "Hoàn thành khảo sát": đủ ô bắt buộc và ít nhất một ảnh Mái. Sau đó chỉ sửa bằng bản bổ sung có lý do.
// Mọi lệnh ghi gửi `revision` đang sửa; biên bản đổi ở nơi khác (409) thì tải lại và hỏi người dùng, không ghi đè im lặng

export function TechSurveyScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const survey = useOnsiteSurvey(appointmentId, { enabled: Boolean(job.data) })
  const loading = job.isPending || (Boolean(job.data) && survey.isPending)
  const error = job.error ?? survey.error
  const view = survey.data ?? null
  const status = onSiteSurveyStatusMeta(view?.status)

  const header = (
    <View style={styles.header}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.titleRow}>
        <MenuButton />
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          Khảo sát tại công trình
        </Text>
      </View>
      {job.data ? (
        <View style={styles.metaRow}>
          <Text style={[styles.meta, { color: theme.textMuted }]}>{job.data.property.name}</Text>
          {survey.isSuccess ? <StatusText tone={status.tone}>{status.label}</StatusText> : null}
        </View>
      ) : null}
    </View>
  )

  if (loading || error || !job.data)
    return (
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top']}>
        {header}
        <View style={styles.pad}>
          <QueryState
            loading={loading}
            error={error}
            onRetry={() => void (job.error ? job.refetch() : survey.refetch())}
          />
        </View>
      </SafeAreaView>
    )

  if (view?.status === 'IN_PROGRESS')
    return (
      // key: đổi biên bản (hiếm) thì dựng lại form từ đầu
      <SurveyEditor key={view.reportId} job={job.data} survey={view} refreshing={survey.isFetching} header={header} />
    )

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top']}>
      {header}
      {/* Biên bản đã hoàn thành có ô nhập (xác nhận điều kiện, bổ sung): tránh bàn phím che */}
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.pad, styles.scrollEnd]} keyboardShouldPersistTaps="handled">
          {view?.status === 'COMPLETED' || job.data.status === 'COMPLETED' ? (
            view ? (
              <CompletedSurvey job={job.data} survey={view} />
            ) : (
              <Note>Lịch này đã xong nhưng không có biên bản khảo sát.</Note>
            )
          ) : (
            <StartSurvey job={job.data} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function CompletedSurvey({ survey }: { job: TechnicianJob; survey: OnSiteSurveyView }) {
  const catalog = useCatalog()
  return (
    <View style={styles.stack}>
      <Note tone="success">Đã hoàn thành lúc {formatMoment(survey.completedAt)}.</Note>
      <SurveySummary survey={survey} products={catalog.data?.items ?? undefined} />
      <AmendAssessment survey={survey} />
      <PhotosSection appointmentId={survey.appointmentId} attachments={survey.attachments} />
    </View>
  )
}

type DraftState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'restored' }
  /** Bản trên hệ thống đổi sau khi sửa nháp: người dùng chọn giữ nháp hay lấy bản trên hệ thống */
  | { kind: 'conflict'; draft: SurveyDraft }

function SurveyEditor({
  job,
  survey,
  refreshing,
  header,
}: {
  job: TechnicianJob
  survey: OnSiteSurveyView
  refreshing: boolean
  header: React.ReactNode
}) {
  const theme = useAppTheme()
  const appointmentId = job.appointmentId
  const save = useSaveSurvey(appointmentId)
  const complete = useCompleteSurvey(appointmentId)
  const catalog = useCatalog()
  const uploads = useSurveyUploads(appointmentId)
  const [form, setForm] = useState<OnSiteSurveyForm>(() => formFromView(survey))
  /** `revision` của bản trên hệ thống mà form đang sửa tiếp; lệnh lưu gửi đúng số này */
  const [baseRevision, setBaseRevision] = useState(survey.revision)
  /** Số đo của bản trên hệ thống mà form đang sửa tiếp, để biết 409 có phải chỉ do ảnh đổi hay không */
  const baseView = useRef(survey)
  const [draft, setDraft] = useState<DraftState>({ kind: 'loading' })
  const [errors, setErrors] = useState<OnSiteSurveyErrors>({})
  const [actionError, setActionError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [section, setSection] = useState<SurveySection>('roof')
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [recoveredCount, setRecoveredCount] = useState(0)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const contentRef = useRef<ViewInstance>(null)
  const pendingScroll = useRef<string | null>(null)
  const { registry, scrollTo } = useFieldScroller(scrollRef, contentRef)

  const units = useMemo(() => unitsOf(catalog.data?.items ?? []), [catalog.data])
  const dirty = formDiffers(form, survey)
  const busy = save.isPending || complete.isPending
  const blocked = stale || draft.kind === 'conflict' || draft.kind === 'loading'
  const roofPhotos = survey.attachments.filter((a) => a.category === 'ROOF').length
  const roofUploading = uploads.items.some((i) => i.category === 'ROOF' && i.status !== 'failed')
  const uploading = uploads.items.filter((i) => i.status !== 'failed').length
  const uploadFailed = uploads.items.length - uploading
  const completion = validateOnSiteSurvey(form, { forCompletion: true, units })
  // Bảng vật tư không bắt buộc: lỗi của nó không tính là ô bắt buộc còn thiếu
  const missing = Object.keys(completion).filter((key) => !key.startsWith(BOM_ERROR_KEY))
  const incomplete = missing.length > 0 || roofPhotos === 0
  const allErrors = { ...completion, ...errors }
  const previous = adjacentSection(section, -1)
  const next = adjacentSection(section, 1)
  const labelOf = (key: SurveySection) => SURVEY_SECTIONS.find((s) => s.key === key)?.label ?? ''

  // Mở màn: máy còn nháp thì dùng lại, hoặc hỏi khi bản trên hệ thống đã đổi
  useEffect(() => {
    let alive = true
    void loadSurveyDraft(appointmentId).then((saved) => {
      if (!alive) return
      const choice = draftChoice(saved, survey)
      if (choice === 'restore' && saved) {
        // Nháp từ bản app cũ thiếu ô mới: lấy giá trị trên hệ thống để lần lưu sau không xoá mất
        setForm({ ...formFromView(survey), ...saved.form })
        setDraft({ kind: 'restored' })
      } else if (choice === 'conflict' && saved) setDraft({ kind: 'conflict', draft: saved })
      else {
        void clearSurveyDraft(appointmentId)
        setDraft({ kind: 'none' })
      }
    })
    return () => {
      alive = false
    }
    // Chỉ đọc nháp một lần khi mở màn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId])

  // Tự giữ nháp trên máy sau mỗi lần sửa; giống bản trên hệ thống thì xoá nháp
  useEffect(() => {
    if (draft.kind === 'loading' || draft.kind === 'conflict') return
    const timer = setTimeout(() => {
      if (formDiffers(form, survey))
        void saveSurveyDraft({ appointmentId, revision: baseRevision, form, savedAt: new Date().toISOString() })
      else void clearSurveyDraft(appointmentId)
    }, 500)
    return () => clearTimeout(timer)
  }, [form, survey, baseRevision, draft.kind, appointmentId])

  // Chính máy này thêm / xoá ảnh làm `revision` tăng 1 mà số đo không đổi: đang sửa tiếp bản ngay trước đó thì nâng theo,
  // để lần lưu sau không bị coi là sửa trên bản cũ. Bản gốc cũ hơn (đã đổi ở nơi khác) thì giữ để vẫn phát hiện được
  useEffect(
    () =>
      onOwnAttachmentChange((view) => {
        if (view.appointmentId !== appointmentId) return
        setBaseRevision((current) => (current === view.revision - 1 ? view.revision : current))
      }),
    [appointmentId],
  )

  // App bị Android tắt trong lúc mở camera / trình chọn ảnh của biên bản này: lấy lại ảnh vừa chụp rồi tải tiếp
  useEffect(() => {
    let alive = true
    void recoverInterruptedPhotos(appointmentId).then((recovered) => {
      if (!alive || !recovered) return
      uploads.add(recovered.category, recovered.sources)
      setRecoveredCount(recovered.sources.length)
    })
    return () => {
      alive = false
    }
    // Chỉ một lần khi mở màn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId])

  // Sau khi chuyển phần, cuộn tới ô cần sửa (ô chỉ đo được vị trí khi phần của nó đã dựng)
  useEffect(() => {
    const target = pendingScroll.current
    pendingScroll.current = null
    const timer = setTimeout(() => {
      if (!target || !scrollTo(target)) scrollRef.current?.scrollTo({ y: 0, animated: false })
    }, 80)
    return () => clearTimeout(timer)
  }, [section, scrollTo])

  /** Giữ nháp trên máy ngay (không chờ hẹn giờ), để chuyển phần rồi tắt app cũng không mất */
  function keepDraftNow() {
    if (draft.kind === 'loading' || draft.kind === 'conflict') return
    if (formDiffers(form, survey))
      void saveSurveyDraft({ appointmentId, revision: baseRevision, form, savedAt: new Date().toISOString() })
  }

  /** Chuyển sang phần khác (hoặc cuộn trong phần đang xem) rồi cuộn tới ô `field` nếu có, không thì lên đầu phần */
  function goToSection(target: SurveySection, field?: string) {
    setSheetOpen(false)
    if (target === section) {
      if (!field || !scrollTo(field)) scrollRef.current?.scrollTo({ y: 0, animated: true })
      return
    }
    keepDraftNow()
    pendingScroll.current = field ?? null
    setSection(target)
  }

  function goToField(key: string) {
    goToSection(sectionOfField(key), key)
  }

  /** Ô bắt buộc đầu tiên còn thiếu, kể cả ở phần khác; đủ ô rồi thì tới chỗ chụp ảnh mái (cuối phần Mái) khi chưa có */
  function goToMissing() {
    const first = firstErrorKey(Object.fromEntries(missing.map((k) => [k, completion[k]])))
    if (first) goToField(first)
    else if (roofPhotos === 0) goToSection('roof', ROOF_PHOTO_ANCHOR)
  }

  function change(patch: Partial<OnSiteSurveyForm>) {
    setForm((current) => ({ ...current, ...patch }))
    setErrors((current) => clearTouchedErrors(current, Object.keys(patch)))
    setActionError(null)
  }

  function showErrors(found: OnSiteSurveyErrors, message: string) {
    setErrors(found)
    setActionError(message)
    const first = firstErrorKey(found)
    if (first) goToField(first)
  }

  function handleError(e: unknown) {
    if (e instanceof ApiError && FIELD_ERROR_CODES.includes(e.code ?? '') && e.fieldErrors) {
      const found = serverOnSiteSurveyErrors(e.fieldErrors, form)
      setErrors(found)
      const first = firstErrorKey(found)
      if (first) goToField(first)
    }
    if (isStaleRevisionError(e)) setStale(true)
    setActionError(e instanceof Error ? e.message : 'Vui lòng thử lại.')
  }

  /** Lưu lên hệ thống, trả về biên bản mới (hoặc null khi lỗi) */
  async function persist(): Promise<OnSiteSurveyView | null> {
    const found = validateOnSiteSurvey(form, { forCompletion: false, units })
    if (Object.keys(found).length > 0) {
      showErrors(found, 'Sửa các ô được đánh dấu.')
      return null
    }
    const saved = async (view: OnSiteSurveyView) => {
      baseView.current = view
      setBaseRevision(view.revision)
      setSavedAt(view.updatedAt)
      setDraft({ kind: 'none' })
      return view
    }
    try {
      return await saved(await save.mutateAsync(toRequest(form, baseRevision)))
    } catch (e) {
      // 409 mà số đo trên hệ thống vẫn như lúc bắt đầu sửa: chỉ ảnh đổi (thường là ảnh đang tải xong giữa chừng), lưu lại
      // trên bản mới. Số đo đã đổi ở nơi khác thì để người dùng chọn như cũ
      if (isStaleRevisionError(e)) {
        const latest = await onsiteSurveyService.get(appointmentId).catch(() => null)
        if (latest?.status === 'IN_PROGRESS' && !formDiffers(formFromView(baseView.current), latest)) {
          try {
            return await saved(await save.mutateAsync(toRequest(form, latest.revision)))
          } catch (retryError) {
            handleError(retryError)
            return null
          }
        }
      }
      handleError(e)
      return null
    }
  }

  async function saveOnly() {
    setActionError(null)
    await persist()
  }

  function askComplete() {
    setActionError(null)
    const found = validateOnSiteSurvey(form, { forCompletion: true, units })
    if (Object.keys(found).length > 0) {
      showErrors(found, 'Còn ô thiếu hoặc sai. Sửa các ô được đánh dấu.')
      return
    }
    if (uploading > 0) {
      setActionError(`Còn ${uploading} tệp đang tải. Chờ tải xong rồi hoàn thành.`)
      return
    }
    if (roofPhotos === 0) {
      setActionError('Cần ít nhất một ảnh Mái.')
      goToSection('roof', ROOF_PHOTO_ANCHOR)
      return
    }
    Alert.alert(
      'Hoàn thành khảo sát?',
      `${dirty ? 'Phần chưa lưu sẽ được lưu trước. ' : ''}${
        uploadFailed ? `${uploadFailed} tệp chưa tải được sẽ không có trong biên bản. ` : ''
      }Hoàn thành rồi thì không sửa trên điện thoại được.`,
      [
        { text: 'Xem lại', style: 'cancel' },
        { text: 'Hoàn thành', onPress: () => void confirmComplete() },
      ],
    )
  }

  async function confirmComplete() {
    setActionError(null)
    const latest = dirty ? await persist() : survey
    if (!latest) return
    try {
      await complete.mutateAsync(latest.revision)
      void clearSurveyDraft(appointmentId)
    } catch (e) {
      handleError(e)
    }
  }

  /** Bỏ phần đang nhập, lấy bản mới nhất trên hệ thống */
  function takeServer() {
    setForm(formFromView(survey))
    baseView.current = survey
    setBaseRevision(survey.revision)
    setErrors({})
    setActionError(null)
    setStale(false)
    setDraft({ kind: 'none' })
    void clearSurveyDraft(appointmentId)
  }

  /** Giữ phần đang nhập (hoặc nháp trên máy); lần lưu sau ghi đè bản trên hệ thống vì người dùng đã chọn vậy */
  function keepMine(next?: OnSiteSurveyForm) {
    if (next) setForm({ ...formFromView(survey), ...next })
    baseView.current = survey
    setBaseRevision(survey.revision)
    setActionError(null)
    setStale(false)
    setDraft({ kind: 'restored' })
  }

  const saveText = busy
    ? 'Đang gửi…'
    : dirty
      ? 'Chưa lưu, đang giữ trên máy.'
      : savedAt
        ? `Đã lưu lúc ${formatMoment(savedAt)}`
        : 'Đã lưu'

  function renderSection() {
    const props = { value: form, errors, onChange: change, disabled: busy || blocked }
    // Ảnh của từng loại nằm cuối phần của nó, không có phần Ảnh riêng
    const photos = (category: string) => (
      <SectionPhotos
        key={category}
        appointmentId={appointmentId}
        attachments={survey.attachments}
        uploads={uploads}
        category={category}
        disabled={busy}
      />
    )
    const hasFiles = (category: string) =>
      survey.attachments.some((a) => a.category === category) || uploads.items.some((i) => i.category === category)
    switch (section) {
      case 'roof':
        return (
          <>
            <RoofSection {...props} declared={declaredOf(job)} />
            {photos('ROOF')}
          </>
        )
      case 'electric':
        return (
          <>
            <ElectricSection {...props} />
            {photos('ELECTRICAL')}
          </>
        )
      case 'plan':
        return <PlanSection {...props} />
      case 'bom':
        return (
          <BomSection
            {...props}
            catalog={{
              products: catalog.data?.items ?? undefined,
              loading: catalog.isPending,
              error: catalog.error ? catalog.error.message : null,
            }}
          />
        )
      case 'site':
        return (
          <>
            <ObstacleSection {...props} />
            {photos('OBSTACLE')}
            <Divider />
            <LocationSection {...props} />
            {/* Ảnh toàn cảnh và Giấy tờ không còn thêm trên điện thoại. Biên bản đã có tệp loại đó (thêm trên web, bản cũ)
                thì vẫn hiện để không giấu tệp đang chiếm chỗ trong giới hạn của biên bản */}
            {hasFiles('SITE') ? photos('SITE') : null}
            {hasFiles('DOCUMENT') ? photos('DOCUMENT') : null}
          </>
        )
    }
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top']}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        <StepHeader section={section} onOpen={() => setSheetOpen(true)} />
        <SectionSheet
          visible={sheetOpen}
          current={section}
          statusOf={(key) => sectionStatus(key, { errors: allErrors, roofPhotos })}
          onPick={(key) => goToSection(key)}
          onClose={() => setSheetOpen(false)}
        />

        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
          <View ref={contentRef} collapsable={false} style={styles.stack}>
            {draft.kind === 'loading' ? <ActivityIndicator color={theme.brand} /> : null}
            {draft.kind === 'conflict' ? (
              <View style={[styles.notice, { borderLeftColor: theme.warning }]}>
                <Note tone="warning">
                  Máy còn số đo chưa lưu lúc {formatMoment(draft.draft.savedAt)}, nhưng biên bản đã được sửa ở nơi khác.
                  Chọn bản muốn dùng.
                </Note>
                <View style={styles.row}>
                  <Button label="Dùng số đo trên máy" compact onPress={() => keepMine(draft.draft.form)} />
                  <Button label="Lấy bản mới nhất" variant="secondary" compact onPress={takeServer} />
                </View>
              </View>
            ) : null}
            {stale ? (
              <View style={[styles.notice, { borderLeftColor: theme.warning }]}>
                <Note tone="warning">
                  Biên bản vừa được sửa ở nơi khác. Giữ phần đang nhập thì lần lưu sau sẽ ghi đè bản đó.
                </Note>
                <View style={styles.row}>
                  <Button label="Lấy bản mới nhất" compact loading={refreshing} onPress={takeServer} />
                  <Button
                    label="Giữ phần đang nhập"
                    variant="secondary"
                    compact
                    disabled={refreshing}
                    onPress={() => keepMine()}
                  />
                </View>
              </View>
            ) : null}
            {recoveredCount ? (
              <Note tone="success">
                Đã lấy lại {recoveredCount} ảnh vừa chụp trước khi app bị tắt. Ảnh đang được tải lên.
              </Note>
            ) : null}
            {section === 'roof' ? (
              <Note>Bắt đầu lúc {formatMoment(survey.startedAt)}. Ô có dấu * bắt buộc để hoàn thành.</Note>
            ) : null}
            <FieldRegistryProvider registry={registry}>{renderSection()}</FieldRegistryProvider>
          </View>
        </ScrollView>

        <ActionBar>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={incomplete ? 'Chuyển tới ô bắt buộc đầu tiên còn thiếu' : undefined}
            disabled={!incomplete}
            onPress={goToMissing}
            style={({ pressed }) => [styles.summary, pressed && { backgroundColor: theme.surfacePressed }]}
          >
            <Text style={[styles.summaryText, { color: missing.length ? theme.danger : theme.success }]}>
              {missing.length ? `Còn ${missing.length} ô bắt buộc` : 'Đủ ô bắt buộc'}
            </Text>
            <Text
              style={[
                styles.summaryText,
                { color: roofPhotos ? theme.success : roofUploading ? theme.warning : theme.danger },
              ]}
            >
              {roofPhotos ? `${roofPhotos} ảnh mái` : roofUploading ? 'Ảnh mái đang tải' : 'Chưa có ảnh mái'}
            </Text>
            {uploading ? (
              <Text style={[styles.summaryText, { color: theme.warning }]}>Đang tải {uploading} tệp</Text>
            ) : null}
            {incomplete ? (
              <View style={styles.summaryLink}>
                <Text style={[styles.summaryText, { color: theme.brandText }]}>Tới ô thiếu</Text>
                <Ionicons name="chevron-forward" size={16} color={theme.brandText} />
              </View>
            ) : null}
          </Pressable>
          <Note tone={dirty ? 'warning' : 'muted'}>{saveText}</Note>
          {actionError ? <Note tone="danger">{actionError}</Note> : null}
          <View style={styles.navRow}>
            <Button
              label="Quay lại"
              variant="secondary"
              hint={previous ? `Về phần ${labelOf(previous)}` : undefined}
              disabled={!previous}
              onPress={() => previous && goToSection(previous)}
            />
            <Button
              label="Lưu"
              variant="secondary"
              hint="Lưu biên bản lên hệ thống"
              loading={save.isPending && !complete.isPending}
              disabled={busy || blocked || !dirty}
              onPress={() => void saveOnly()}
            />
            <View style={styles.fill}>
              {next ? (
                <Button label={`Tiếp: ${labelOf(next)}`} onPress={() => goToSection(next)} />
              ) : (
                <Button
                  label="Hoàn thành khảo sát"
                  loading={complete.isPending}
                  disabled={busy || blocked}
                  onPress={askComplete}
                />
              )}
            </View>
          </View>
        </ActionBar>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: SCREEN_PADDING, paddingTop: 4, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  meta: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  pad: { paddingHorizontal: SCREEN_PADDING, paddingTop: 12, paddingBottom: 24 },
  scrollEnd: { gap: 12 },
  stack: { gap: 16 },
  notice: { borderLeftWidth: 3, paddingLeft: 10, gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Mỗi đoạn là một Text riêng, xuống dòng khi chật (không ngăn bằng dấu chấm giữa)
  summary: {
    minHeight: 44,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 2,
    marginHorizontal: -SCREEN_PADDING,
    paddingHorizontal: SCREEN_PADDING,
  },
  summaryText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  summaryLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  navRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
})
