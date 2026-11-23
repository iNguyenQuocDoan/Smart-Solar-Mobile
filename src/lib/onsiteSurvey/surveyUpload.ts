import { File, UploadType } from 'expo-file-system'
import * as Crypto from 'expo-crypto'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import type { QueryClient } from '@tanstack/react-query'
import { markOwnAction } from '@/hooks/tabAlert'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/lib/api/errors'
import { fileService, onsiteSurveyService } from '@/lib/api/services'
import type { FileView, OnSiteSurveyView } from '@/lib/api/types'
import { advanceSurveyDraftRevision } from '@/lib/draftStorage'
import {
  FILE_STATUSES,
  ONSITE_SURVEY_PURPOSE,
  PHOTO_JPEG_QUALITY,
  fileNameFor,
  fileProblem,
  notVerifiedError,
  pendingFileIdOf,
  resizeTarget,
  sniffType,
  storageFailure,
  toHex,
} from '@/lib/files/fileRules'
import { createWriteLimiter } from '@/lib/files/writeLimiter'
import { createUploadQueue, type UploadItem, type UploadPatch } from '@/lib/onsiteSurvey/uploadQueue'

// Tải một ảnh / tài liệu của biên bản, như uploadFile của web (services/fileService.ts):
// thu nhỏ ảnh → xin link PUT → PUT lên kho (không kèm token) → đăng ký → chờ VERIFIED → gắn vào biên bản với loại.
// Hàng đợi và các lệnh ghi tệp dùng chung cho cả app (giới hạn tính theo người, không theo màn)

const VERIFY_RETRY_MS = 3000
const PUT_STALL_MS = 30_000
const PUT_MAX_MS = 3 * 60_000
const SURVEY_KEY = (appointmentId: string) => ['onsite-survey', appointmentId] as const

const limiter = createWriteLimiter()
let queryClient: QueryClient | null = null

/** Màn khảo sát gắn QueryClient của app vào đây để tải xong thì cập nhật biên bản, kể cả khi đã rời màn */
export function bindUploadQueryClient(client: QueryClient) {
  queryClient = client
}

// ---------- Thay đổi ảnh do chính máy này ----------

const ownChangeListeners = new Set<(view: OnSiteSurveyView) => void>()

/**
 * Thêm / xoá ảnh làm backend tăng `revision` của biên bản. Màn đang sửa số đo nghe ở đây để nâng `revision` gốc theo,
 * nếu không lần "Lưu" sau bị coi là sửa trên bản cũ (409)
 */
export function onOwnAttachmentChange(listener: (view: OnSiteSurveyView) => void) {
  ownChangeListeners.add(listener)
  return () => {
    ownChangeListeners.delete(listener)
  }
}

export function ownAttachmentChanged(view: OnSiteSurveyView) {
  queryClient?.setQueryData(SURVEY_KEY(view.appointmentId), view)
  ownChangeListeners.forEach((listener) => listener(view))
  void advanceSurveyDraftRevision(view.appointmentId, view.revision)
  markOwnAction()
}

// ---------- Ảnh trên máy, để ô ảnh vừa tải không nháy trống trong lúc chờ link xem ----------

const localPreviews = new Map<string, string>()
export const localPreviewOf = (fileId: string) => localPreviews.get(fileId) ?? null

// ---------- Các bước tải ----------

type Prepared = { file: File; contentType: string; fileName: string; sizeBytes: number; checksum: string }

/** Ảnh: đổi sang JPEG (cả HEIC của iPhone), cạnh dài tối đa 2000 px. PDF giữ nguyên */
async function prepare(item: UploadItem): Promise<Prepared> {
  let uri = item.uri
  let bytes: Uint8Array<ArrayBuffer>
  let file: File
  // Lỗi của máy khi đọc / đổi ảnh là câu tiếng Anh kèm đường dẫn tệp: đổi sang câu dễ hiểu
  try {
    if (item.kind === 'image') {
      const context = ImageManipulator.manipulate(item.uri)
      const size = resizeTarget(item.width, item.height)
      if (size) context.resize(size)
      const image = await context.renderAsync()
      const saved = await image.saveAsync({ compress: PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG })
      image.release()
      context.release()
      uri = saved.uri
    }
    file = new File(uri)
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    throw new ApiError(
      item.kind === 'image'
        ? 'Không đọc được ảnh này (tệp hỏng hoặc định dạng lạ). Bỏ ảnh này rồi chọn ảnh khác.'
        : 'Không đọc được tệp này. Bỏ tệp này rồi chọn tệp khác.',
      422,
    )
  }
  const contentType = sniffType(bytes.subarray(0, 12)) ?? (item.mimeType ?? '').toLowerCase()
  const problem = fileProblem({ contentType, sizeBytes: bytes.byteLength })
  if (problem) throw new ApiError(problem, 422)
  const checksum = toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes))
  return { file, contentType, fileName: fileNameFor(item.name, contentType), sizeBytes: bytes.byteLength, checksum }
}

/** PUT thẳng lên kho bằng tác vụ tải của máy (có tiến độ), không đi qua apiRequest nên không gửi token của hệ thống */
async function putToStorage(
  prepared: Prepared,
  url: string,
  headers: Record<string, string>,
  onProgress: (f: number) => void,
) {
  // Tác vụ tải của máy không tự hết giờ: mạng chập chờn có thể treo mãi và chặn cả hàng đợi. Không có byte nào đi trong
  // 30 giây (hoặc quá 3 phút) thì huỷ để ảnh này hiện "Thử lại" và hàng đợi tải tiếp ảnh sau
  const controller = new AbortController()
  let stalled: ReturnType<typeof setTimeout> | undefined
  const watch = () => {
    clearTimeout(stalled)
    stalled = setTimeout(() => controller.abort(), PUT_STALL_MS)
  }
  const cap = setTimeout(() => controller.abort(), PUT_MAX_MS)
  let lastSent = -1
  let result
  try {
    watch()
    result = await prepared.file.upload(url, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      headers,
      signal: controller.signal,
      onProgress: ({ bytesSent, totalBytes }) => {
        if (bytesSent !== lastSent) watch()
        lastSent = bytesSent
        if (totalBytes > 0) onProgress(bytesSent / totalBytes)
      },
    })
  } catch {
    throw new ApiError(
      controller.signal.aborted
        ? 'Mạng chậm nên ảnh chưa tải xong. Bấm Thử lại khi mạng ổn hơn.'
        : NETWORK_ERROR_MESSAGE,
      0,
    )
  } finally {
    clearTimeout(stalled)
    clearTimeout(cap)
  }
  if (result.status < 200 || result.status >= 300) throw storageFailure(result.status, result.body)
}

async function verified(fileId: string) {
  const view = await limiter.run(() => fileService.verify(fileId))
  if (view.status !== FILE_STATUSES.verified) throw notVerifiedError(view)
  return view
}

/** Tải lên kho và đăng ký, trả mã tệp đã VERIFIED. Chưa xác minh được thì ghi lại mã để lần thử sau chỉ xác minh */
async function uploadToStorage(item: UploadItem, update: (patch: UploadPatch) => void) {
  const prepared = await prepare(item)
  update({ progress: 0.05 })
  const target = await limiter.run(() =>
    fileService.presignedUpload({
      purpose: ONSITE_SURVEY_PURPOSE,
      fileName: prepared.fileName,
      contentType: prepared.contentType,
      sizeBytes: prepared.sizeBytes,
    }),
  )
  await putToStorage(prepared, target.uploadUrl, target.headers, (f) => update({ progress: 0.05 + f * 0.85 }))
  let view: FileView
  try {
    view = await limiter.run(() =>
      fileService.register({
        purpose: ONSITE_SURVEY_PURPOSE,
        bucket: target.bucket,
        objectKey: target.objectKey,
        fileName: prepared.fileName,
        contentType: prepared.contentType,
        sizeBytes: prepared.sizeBytes,
        checksumSha256: prepared.checksum,
      }),
    )
  } catch (error) {
    const pending = pendingFileIdOf(error)
    if (pending) update({ pendingFileId: pending })
    throw error
  }
  if (view.status === FILE_STATUSES.pending) {
    update({ pendingFileId: view.fileId })
    await new Promise((resolve) => setTimeout(resolve, VERIFY_RETRY_MS))
    view = await verified(view.fileId)
  } else if (view.status !== FILE_STATUSES.verified) throw notVerifiedError(view)
  localPreviews.set(view.fileId, prepared.file.uri)
  return view.fileId
}

async function processItem(item: UploadItem, update: (patch: UploadPatch) => void) {
  let fileId = item.verifiedFileId
  if (!fileId && item.pendingFileId) {
    fileId = (await verified(item.pendingFileId)).fileId
    localPreviews.set(fileId, item.uri)
  }
  fileId ??= await uploadToStorage(item, update)
  update({ verifiedFileId: fileId, pendingFileId: null, progress: 0.95 })
  try {
    ownAttachmentChanged(
      await onsiteSurveyService.addAttachment(item.appointmentId, { fileId, category: item.category }),
    )
  } catch (error) {
    // Lần trước đã gắn xong nhưng mất kết nối trước khi nhận trả lời: tải lại biên bản là đủ
    if (error instanceof ApiError && error.code === 'FILE_ALREADY_LINKED') {
      void queryClient?.invalidateQueries({ queryKey: SURVEY_KEY(item.appointmentId) })
      return
    }
    throw error
  }
}

// Chỉ câu của ApiError (đã là tiếng Việt) hiện cho người dùng; lỗi khác của máy là câu kỹ thuật tiếng Anh
export const surveyUploads = createUploadQueue(processItem, (error) =>
  error instanceof ApiError ? error.message : 'Chưa tải được tệp. Thử lại.',
)
