import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { PlanSection } from '@/components/survey/SurveySections'
import { Button, Field, Panel, SectionTitle } from '@/components/ui'
import { useAmendSurvey } from '@/hooks/techJob'
import { ApiError, isStaleRevisionError } from '@/lib/api/errors'
import type { OnSiteSurveyRequest, OnSiteSurveyView } from '@/lib/api/types'
import {
  formFromView,
  sectionOfField,
  toRequest,
  validateOnSiteSurvey,
  type OnSiteSurveyErrors,
  type OnSiteSurveyForm,
} from '@/lib/onsiteSurvey/form'
import { useAppTheme } from '@/theme/theme'

// Bổ sung phần đánh giá kỹ thuật của biên bản đã hoàn thành. Backend tự kết luận lại khả năng lắp đặt từ ba tiêu chí và khoá
// bổ sung khi đã có hợp đồng (ONSITE_SURVEY_COMMERCIALLY_LOCKED). Mọi lệnh gửi `revision` hiện tại, lệch thì tải lại

const REASON_MAX = 1000
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

/** Ba tiêu chí luôn gửi: backend giữ giá trị cũ khi thiếu, nên biên bản cũ "Đạt, có điều kiện" phải được chọn lại */
const CRITERIA = ['fireSafetySuitability', 'structuralSuitability', 'electricalSuitability'] as const
/** Ô chữ của phần đánh giá: chỉ gửi khi đổi. Ô xoá trắng không xoá được bằng bổ sung nên giữ bản cũ */
const TEXT_FIELDS = [
  'feasibilityReasons',
  'structuralAssessmentNotes',
  'safetyRequirements',
  'proposedInverterLocation',
] as const satisfies readonly (keyof OnSiteSurveyRequest)[]

export function assessmentChanges(form: OnSiteSurveyForm, survey: OnSiteSurveyView): OnSiteSurveyRequest {
  const next = toRequest(form, null)
  const before = toRequest(formFromView(survey), null)
  const changes: Record<string, unknown> = {}
  for (const field of CRITERIA) if (next[field] != null) changes[field] = next[field]
  for (const field of TEXT_FIELDS) {
    if (next[field] != null && next[field] !== before[field]) changes[field] = next[field]
  }
  return changes as OnSiteSurveyRequest
}

const sameAssessment = (form: OnSiteSurveyForm, survey: OnSiteSurveyView) =>
  JSON.stringify(toRequest(form, null)) === JSON.stringify(toRequest(formFromView(survey), null))

export function AmendAssessment({ survey }: { survey: OnSiteSurveyView }) {
  const theme = useAppTheme()
  const amend = useAmendSurvey(survey.appointmentId)
  const [open, setOpen] = useState(false)
  const [locked, setLocked] = useState(false)
  const [form, setForm] = useState<OnSiteSurveyForm>(() => formFromView(survey))
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<OnSiteSurveyErrors>({})
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  if (locked) return <Note>Đã có hợp đồng từ biên bản này nên không bổ sung được nữa.</Note>

  if (!open)
    return (
      <View style={styles.stack}>
        {done ? <Note tone="success">{done}</Note> : null}
        <Button
          label="Bổ sung đánh giá kỹ thuật"
          icon="create-outline"
          variant="secondary"
          onPress={() => {
            setForm(formFromView(survey))
            setErrors({})
            setError('')
            setReason('')
            setDone('')
            setOpen(true)
          }}
        />
      </View>
    )

  function submit() {
    if (amend.isPending) return
    setError('')
    // Kiểm như lúc hoàn thành nhưng chỉ giữ lỗi của phần Phương án: phần khác không đổi ở đây
    const found = Object.fromEntries(
      Object.entries(validateOnSiteSurvey(form, { forCompletion: true })).filter(
        ([key, value]) => value && sectionOfField(key) === 'plan',
      ),
    )
    setErrors(found)
    if (Object.keys(found).length) return setError('Sửa các ô được đánh dấu.')
    if (sameAssessment(form, survey)) return setError('Chưa có ô nào thay đổi.')
    if (!reason.trim()) return setError('Ghi lý do bổ sung.')
    amend
      .mutateAsync({ revision: survey.revision, reason: reason.trim(), changes: assessmentChanges(form, survey) })
      .then(() => {
        setOpen(false)
        setDone('Đã bổ sung biên bản.')
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === 'ONSITE_SURVEY_COMMERCIALLY_LOCKED') return setLocked(true)
        // Biên bản đã tải lại (hook làm), lần gửi sau dùng `revision` mới
        if (isStaleRevisionError(e))
          return setError('Biên bản vừa thay đổi ở nơi khác. Đã tải lại; kiểm tra rồi gửi lại.')
        if (e instanceof ApiError && e.fieldErrors) {
          const server: OnSiteSurveyErrors = {}
          for (const key of Object.keys(e.fieldErrors)) server[key] = 'Giá trị chưa hợp lệ.'
          setErrors({ ...server, ...found })
        }
        setError(errorText(e))
      })
  }

  return (
    <Panel>
      <SectionTitle>Bổ sung đánh giá kỹ thuật</SectionTitle>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Tạo phiên bản mới của biên bản, lịch sử giữ giá trị cũ. Chỉ bổ sung được trước khi có hợp đồng.
      </Text>
      <PlanSection
        value={form}
        errors={errors}
        onChange={(patch) => {
          setForm((current) => ({ ...current, ...patch }))
          setErrors((current) => {
            const next = { ...current }
            for (const key of Object.keys(patch)) delete next[key]
            return next
          })
          setError('')
        }}
        disabled={amend.isPending}
      />
      <Field
        label="Lý do bổ sung"
        value={reason}
        onChangeText={(value) => {
          setReason(value)
          setError('')
        }}
        multiline
        maxLength={REASON_MAX}
        placeholder="Ví dụ: đánh giá lại kết nối điện sau khi thay CB tổng"
      />
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={amend.isPending} onPress={() => setOpen(false)} />
        <Button
          label="Gửi bổ sung"
          icon="send-outline"
          compact
          loading={amend.isPending}
          disabled={amend.isPending}
          onPress={submit}
        />
      </View>
    </Panel>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
})
