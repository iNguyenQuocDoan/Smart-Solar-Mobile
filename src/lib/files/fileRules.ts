import type { FileView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'

// Luật tải tệp lên kho (Modules.Files của backend), chép từ common/file.ts và services/fileService.ts của web. Backend kiểm
// lại tất cả; ở đây để báo lỗi trước khi tải. Không import giá trị qua "@/" để chạy được bằng node --test

const MB = 1024 * 1024

/** Ảnh / tài liệu của khảo sát tại công trình (FilePolicies: kỹ thuật viên) */
export const ONSITE_SURVEY_PURPOSE = 'ONSITE_SURVEY_EVIDENCE'
export const ONSITE_SURVEY_FILE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
export const ONSITE_SURVEY_MAX_BYTES = 15 * MB

/** Ảnh chụp được thu nhỏ để cạnh dài không quá chừng này trước khi tải (ảnh điện thoại 12 MP nặng 4 tới 8 MB) */
export const PHOTO_MAX_SIDE = 2000
export const PHOTO_JPEG_QUALITY = 0.8

/** Đuôi tên tệp hợp lệ của từng loại. Backend đòi đuôi khớp loại khai báo */
export const FILE_TYPE_EXTENSIONS: Record<string, readonly string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
}

export const FILE_STATUSES = {
  /** Đã đăng ký, backend chưa đọc được kho để xác minh */
  pending: 'PENDING_VERIFICATION',
  verified: 'VERIFIED',
  rejected: 'REJECTED',
} as const

/** Lý do backend từ chối tệp sau khi đọc kho (câu tiếng Anh, so theo đầu câu) */
const FILE_REJECTION_REASONS: Record<string, string> = {
  'The object does not exist in storage': 'Tệp chưa tải lên xong. Thử tải lại.',
  'The object is larger than': 'Tệp lớn hơn cỡ cho phép.',
  'The stored object size does not match': 'Tệp tải lên chưa đủ, có thể bị ngắt giữa chừng. Thử tải lại.',
  'The stored content does not match an allowed file type':
    'Nội dung tệp không đúng loại cho phép (có thể chỉ đổi đuôi tên tệp). Chọn tệp khác.',
  'A checksum could not be computed': 'Hệ thống chưa đọc được tệp. Thử tải lại.',
  'The bucket must have versioning enabled': 'Hệ thống tạm thời chưa nhận tệp. Báo quản trị hệ thống.',
  'The stored object checksum does not match': 'Tệp tải lên khác tệp đã chọn, có thể hỏng giữa chừng. Thử tải lại.',
}

/** Loại tệp theo byte đầu, như backend xác minh: ảnh PNG đặt đuôi .jpg vẫn khai đúng là PNG */
export function sniffType(head: Uint8Array): string | null {
  const startsWith = (bytes: number[], offset = 0) => bytes.every((b, i) => head[offset + i] === b)
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return null
}

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot).toLowerCase()
}

/** Tên gửi lên: đuôi phải khớp loại (ảnh đã đổi sang JPEG tên "IMG_1.heic" gửi thành "IMG_1.heic.jpg") */
export function fileNameFor(name: string, contentType: string) {
  const clean = name.trim().replace(/[\\/]/g, '_') || 'tep'
  const extensions = FILE_TYPE_EXTENSIONS[contentType]
  if (!extensions || extensions.includes(extensionOf(clean))) return clean
  return `${clean}${extensions[0]}`
}

/** Câu báo khi tệp sai loại hay quá cỡ; null khi tải được */
export function fileProblem({ contentType, sizeBytes }: { contentType: string | null; sizeBytes: number }) {
  if (!contentType || !ONSITE_SURVEY_FILE_TYPES.includes(contentType))
    return 'Chỉ nhận ảnh JPEG, PNG, WebP hoặc tệp PDF.'
  if (sizeBytes <= 0) return 'Tệp rỗng. Chọn tệp khác.'
  if (sizeBytes > ONSITE_SURVEY_MAX_BYTES)
    return `Tệp nặng ${(sizeBytes / MB).toFixed(1).replace('.', ',')} MB, tối đa ${ONSITE_SURVEY_MAX_BYTES / MB} MB.`
  return null
}

/** Cỡ đích khi thu nhỏ ảnh (giữ tỉ lệ, chỉ đặt cạnh dài); null khi ảnh đã đủ nhỏ hoặc chưa biết cỡ */
export function resizeTarget(width: number | null | undefined, height: number | null | undefined) {
  if (!width || !height || Math.max(width, height) <= PHOTO_MAX_SIDE) return null
  return width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE }
}

export function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * PUT lên kho thất bại. 403 chỉ là link hết hạn khi S3 ghi "expired"; còn lại là tài khoản ký link chưa được phép ghi vào
 * thư mục của mục đích này, thử lại không hết. Không đưa link ký sẵn vào câu báo
 */
export function storageFailure(status: number, body = '') {
  if (status === 403)
    return new ApiError(
      /expired/i.test(body)
        ? 'Link tải lên đã hết hạn. Thử lại.'
        : 'Hệ thống chưa được phép lưu loại tệp này. Báo quản trị hệ thống.',
      status,
    )
  return new ApiError('Chưa tải được tệp lên. Thử lại sau ít phút.', status)
}

/** Tệp đã đăng ký nhưng hệ thống chưa kiểm tra xong: thử lại thì gọi xác minh với mã này, không tải lại */
export function pendingFileIdOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'FILE_STORAGE_UNAVAILABLE') return null
  const details = error.details as { fileId?: unknown } | null | undefined
  return typeof details?.fileId === 'string' ? details.fileId : null
}

/** Tệp đã đăng ký mà chưa VERIFIED: còn chờ thì báo kèm mã để xác minh lại, bị từ chối thì báo lý do tiếng Việt */
export function notVerifiedError(view: Pick<FileView, 'fileId' | 'status' | 'rejectionReason'>) {
  if (view.status === FILE_STATUSES.pending)
    return new ApiError(messageForCode('FILE_STORAGE_UNAVAILABLE')!, 503, 'FILE_STORAGE_UNAVAILABLE', null, null, {
      fileId: view.fileId,
    })
  const reason = view.rejectionReason ?? ''
  const known = Object.entries(FILE_REJECTION_REASONS).find(([prefix]) => reason.startsWith(prefix))
  return new ApiError(known?.[1] ?? 'Hệ thống không nhận tệp này. Chọn tệp khác hoặc thử lại.', 422)
}
