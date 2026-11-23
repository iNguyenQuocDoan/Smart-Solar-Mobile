import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'
import { keys } from '@/hooks/queries'
import { isStaleRevisionError } from '@/lib/api/errors'
import { onsiteSurveyService, productService } from '@/lib/api/services'
import type { OnSiteSurveyRequest, OnSiteSurveyView } from '@/lib/api/types'
import { ownAttachmentChanged, surveyUploads } from '@/lib/onsiteSurvey/surveyUpload'
import type { UploadSource } from '@/lib/onsiteSurvey/uploadQueue'

// Hook của luồng làm việc tại công trình: khảo sát, ảnh, báo giá, thu tiền. Cùng kiểu với hooks/queries.ts

export const techJobKeys = {
  survey: (appointmentId: string) => ['onsite-survey', appointmentId] as const,
  attachmentUrl: (appointmentId: string, attachmentId: string) =>
    ['onsite-survey', appointmentId, 'attachment-url', attachmentId] as const,
  catalog: ['products', 'catalog'] as const,
}

/** Biên bản của lịch đã nhận; null khi chưa bắt đầu hay lưu lần nào */
export function useOnsiteSurvey(appointmentId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: techJobKeys.survey(appointmentId),
    queryFn: () => onsiteSurveyService.get(appointmentId),
    enabled: enabled && Boolean(appointmentId),
  })
}

/** Danh mục để chọn vật tư và dòng báo giá. Ít đổi trong một buổi khảo sát nên giữ 5 phút */
export function useCatalog() {
  return useQuery({ queryKey: techJobKeys.catalog, queryFn: productService.catalog, staleTime: 5 * 60_000 })
}

// Mọi lệnh ghi trả lại cả biên bản: đặt thẳng vào cache. Biên bản đã đổi ở nơi khác (revision cũ) thì tải lại;
// màn hình báo người dùng và giữ phần đang nhập, không gửi lại lệnh cũ
function useSurveyMutation<TVars>(
  appointmentId: string,
  mutationFn: (vars: TVars) => Promise<OnSiteSurveyView>,
  { refreshJob = false, ownAttachment = false }: { refreshJob?: boolean; ownAttachment?: boolean } = {},
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    // Thêm / xoá ảnh tăng `revision`: báo màn đang sửa số đo để nâng `revision` gốc theo
    onSuccess: (view) =>
      ownAttachment ? ownAttachmentChanged(view) : client.setQueryData(techJobKeys.survey(appointmentId), view),
    onError: (error) => {
      if (isStaleRevisionError(error)) void client.invalidateQueries({ queryKey: techJobKeys.survey(appointmentId) })
    },
    // Bắt đầu / hoàn thành đổi trạng thái lịch hẹn nên tải lại việc của kỹ thuật viên
    onSettled: refreshJob
      ? () => {
          void client.invalidateQueries({ queryKey: keys.techJobs })
          void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
        }
      : undefined,
  })
}

export function useStartSurvey(appointmentId: string) {
  return useSurveyMutation<void>(appointmentId, () => onsiteSurveyService.start(appointmentId), { refreshJob: true })
}

export function useSaveSurvey(appointmentId: string) {
  return useSurveyMutation<OnSiteSurveyRequest>(appointmentId, (body) => onsiteSurveyService.save(appointmentId, body))
}

export function useCompleteSurvey(appointmentId: string) {
  return useSurveyMutation<number>(appointmentId, (revision) => onsiteSurveyService.complete(appointmentId, revision), {
    refreshJob: true,
  })
}

export function useRemoveSurveyFile(appointmentId: string) {
  return useSurveyMutation<string>(
    appointmentId,
    (attachmentId) => onsiteSurveyService.removeAttachment(appointmentId, attachmentId),
    { ownAttachment: true },
  )
}

/** Link xem ảnh / tài liệu (ký sẵn, có hạn). Giữ tới gần lúc hết hạn rồi xin lại */
export function useAttachmentUrl(appointmentId: string, attachmentId: string) {
  return useQuery({
    queryKey: techJobKeys.attachmentUrl(appointmentId, attachmentId),
    queryFn: () => onsiteSurveyService.attachmentUrl(appointmentId, attachmentId),
    staleTime: (query) => {
      const expiresAt = Date.parse(query.state.data?.expiresAt ?? '')
      return Number.isNaN(expiresAt) ? 60_000 : Math.max(0, expiresAt - Date.now() - 60_000)
    },
  })
}

/** Tệp đang chờ, đang tải hoặc lỗi của một biên bản. Hàng đợi nằm ngoài màn nên chuyển phần hay rời màn vẫn tải tiếp */
export function useSurveyUploads(appointmentId: string) {
  const all = useSyncExternalStore(surveyUploads.subscribe, surveyUploads.getSnapshot)
  const items = useMemo(() => all.filter((item) => item.appointmentId === appointmentId), [all, appointmentId])
  return useMemo(
    () => ({
      items,
      add: (category: string, sources: UploadSource[]) => surveyUploads.add(appointmentId, category, sources),
      retry: surveyUploads.retry,
      discard: surveyUploads.discard,
    }),
    [items, appointmentId],
  )
}

export type SurveyUploads = ReturnType<typeof useSurveyUploads>
