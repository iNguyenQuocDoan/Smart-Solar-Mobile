import type { OnSiteSurveyRequest, OnSiteSurveyView } from '@/lib/api/types'
import { formFromView, toRequest, type OnSiteSurveyForm } from './form.ts'

// Bổ sung phần đánh giá kỹ thuật của biên bản đã hoàn thành. Backend so bản cũ với bản đã gộp thay đổi; không có gì khác thì trả
// 400 VALIDATION_FAILED "The amendment changes nothing" chứ không tạo phiên bản rỗng, nên máy chặn trước theo đúng những ô gửi đi.
// Chỉ import tương đối để chạy được bằng node --test

/** Ba tiêu chí luôn gửi: backend giữ giá trị cũ khi thiếu, nên biên bản cũ "Đạt, có điều kiện" phải được chọn lại */
export const AMEND_CRITERIA = ['fireSafetySuitability', 'structuralSuitability', 'electricalSuitability'] as const
/** Ô chữ của phần đánh giá: chỉ gửi khi đổi. Ô xoá trắng không xoá được bằng bổ sung nên giữ bản cũ */
export const AMEND_TEXT_FIELDS = [
  'feasibilityReasons',
  'structuralAssessmentNotes',
  'safetyRequirements',
  'proposedInverterLocation',
] as const satisfies readonly (keyof OnSiteSurveyRequest)[]

export function assessmentChanges(form: OnSiteSurveyForm, survey: OnSiteSurveyView): OnSiteSurveyRequest {
  const next = toRequest(form, null)
  const before = toRequest(formFromView(survey), null)
  const changes: Record<string, unknown> = {}
  for (const field of AMEND_CRITERIA) if (next[field] != null) changes[field] = next[field]
  for (const field of AMEND_TEXT_FIELDS) {
    if (next[field] != null && next[field] !== before[field]) changes[field] = next[field]
  }
  return changes as OnSiteSurveyRequest
}

/**
 * Lần bổ sung có đổi gì thật không, so trên đúng các ô sẽ gửi (chữ đã cắt khoảng trắng như backend lưu). Ô chữ xoá trắng không gửi
 * nên không tính là đổi
 */
export function hasAssessmentChange(form: OnSiteSurveyForm, survey: OnSiteSurveyView) {
  const changes = assessmentChanges(form, survey) as Record<string, unknown>
  const before = toRequest(formFromView(survey), null) as Record<string, unknown>
  return Object.entries(changes).some(([field, value]) => value !== before[field])
}

export const NO_CHANGE_TEXT = 'Chưa có ô nào thay đổi so với biên bản hiện tại.'

/** Backend vẫn báo bổ sung không đổi gì (biên bản vừa được sửa ở nơi khác thành đúng giá trị này) */
export const isNoChangeError = (error: { status?: number; code?: string | null; serverMessage?: string | null }) =>
  error.status === 400 && error.code === 'VALIDATION_FAILED' && /changes nothing/i.test(error.serverMessage ?? '')
