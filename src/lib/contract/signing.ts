import type { FinalDocumentView, InAppSignatureView, SigningPackageView } from '@/lib/api/businessV3'
import type { Tone } from '@/lib/status'
import { formatMoment } from '../format.ts'

// Luật ký tay hợp đồng trong app của khách. Mã băm, bản duyệt, phiên bản câu đồng ý đều lấy từ gói backend trả, không tự tính;
// backend vẫn kiểm lại mọi lệnh. Không import giá trị qua "@/" để chạy được bằng node --test

export const REASON_MAX = 500

const STATES: Record<string, { label: string; tone: Tone }> = {
  NOT_READY: { label: 'Chưa ký được', tone: 'neutral' },
  AWAITING_CUSTOMER_SIGNATURE: { label: 'Chờ bạn ký', tone: 'danger' },
  AWAITING_COMPANY_SIGNATURE: { label: 'Bạn đã ký, chờ Smart Solar ký', tone: 'info' },
  SIGNED_IN_APP: { label: 'Đã ký trong app', tone: 'success' },
  SIGNED_ON_PAPER: { label: 'Đã ký bản giấy', tone: 'success' },
}
export const signingState = (state: string) => STATES[state] ?? { label: state, tone: 'neutral' as Tone }

const CONTRACT_STATUSES: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang soạn, duyệt kỹ thuật', tone: 'info' },
  ISSUED: { label: 'Đã phát hành', tone: 'info' },
  AWAITING_SIGNATURE: { label: 'Chờ ký', tone: 'danger' },
  UNDER_REVIEW: { label: 'Đang kiểm bản ký', tone: 'info' },
  SIGNATURE_REJECTED: { label: 'Bản ký chưa được duyệt', tone: 'danger' },
  SIGNED: { label: 'Đã ký', tone: 'success' },
  PAID: { label: 'Đã trả đủ', tone: 'success' },
  SUPERSEDED: { label: 'Đã thay bằng bản khác', tone: 'neutral' },
  DISCARDED: { label: 'Đã huỷ', tone: 'neutral' },
}
export const contractStatus = (status: string) =>
  CONTRACT_STATUSES[status] ?? { label: status, tone: 'neutral' as Tone }

const TERM_STATUSES: Record<string, string> = {
  PENDING: 'chưa đến hạn',
  DUE: 'chờ trả',
  PAID: 'đã trả',
  CANCELLED: 'đã huỷ',
}
/** Tình trạng một khoản, hạn trả theo backend */
export const paymentTermText = (term: { status: string; dueAt: string | null }) =>
  [
    TERM_STATUSES[term.status] ?? term.status,
    term.dueAt && term.status !== 'PAID' ? `hạn ${formatMoment(term.dueAt)}` : null,
  ]
    .filter(Boolean)
    .join(', ')

const BLOCKERS: Record<string, string> = {
  LEGACY_CONTRACT_PAPER_FLOW_ONLY: 'Hợp đồng này chỉ ký bản giấy với kỹ thuật viên.',
  MANAGER_TECHNICAL_APPROVAL_NOT_CURRENT: 'Smart Solar đang duyệt kỹ thuật hợp đồng.',
  DEPOSIT_NOT_VERIFIED: 'Chưa xác minh khoản 30%. Trả cho kỹ thuật viên tại công trình bằng mã QR hoặc tiền mặt.',
  COMPANY_IDENTITY_NOT_CONFIGURED: 'Smart Solar chưa khai đủ thông tin bên bán. Liên hệ Smart Solar.',
  SIGNING_RESET_PENDING: 'Smart Solar đề nghị ký lại. Trả lời đề nghị bên dưới trước.',
  SIGNED_ON_PAPER: 'Hợp đồng đã ký bản giấy.',
  PAPER_SIGNATURE_IN_PROGRESS: 'Kỹ thuật viên đang làm bản giấy nên không ký trong app.',
}
export const blockerText = (code: string) =>
  BLOCKERS[code] ?? (code.startsWith('CONTRACT_') ? 'Hợp đồng chưa ở bước ký.' : 'Hợp đồng chưa đủ điều kiện ký.')

type Package = Pick<
  SigningPackageView,
  | 'state'
  | 'documentHash'
  | 'approvedRevision'
  | 'statement'
  | 'blockers'
  | 'signatures'
  | 'signingSession'
  | 'pendingResetRequest'
  | 'signingContent'
>

const validOf = (pkg: Pick<Package, 'signatures' | 'signingSession'>, party: 'CUSTOMER' | 'COMPANY') =>
  pkg.signatures.find((s) => s.party === party && s.status === 'VALID' && s.signingSession === pkg.signingSession)

/** Ký được: backend mở bước ký và đã đưa đủ nội dung, mã băm, bản duyệt để ký */
export const canSign = (pkg: Package) =>
  pkg.state === 'AWAITING_CUSTOMER_SIGNATURE' &&
  pkg.blockers.length === 0 &&
  Boolean(pkg.documentHash) &&
  pkg.approvedRevision !== null &&
  pkg.signingContent !== null

/** Rút chữ ký được: mình đã ký, Smart Solar chưa ký */
export const canWithdraw = (pkg: Pick<Package, 'signatures' | 'signingSession' | 'state'>) =>
  !pkg.state.startsWith('SIGNED_') && Boolean(validOf(pkg, 'CUSTOMER')) && !validOf(pkg, 'COMPANY')

/** Chữ ký của mình đã tới backend trong phiên này (kiểm lại sau khi mất mạng lúc gửi) */
export const customerSigned = (pkg: Pick<Package, 'signatures' | 'signingSession'>): InAppSignatureView | null =>
  validOf(pkg, 'CUSTOMER') ?? null

/** Bản đang đọc khác bản vừa tải lại: phải đọc lại và đồng ý lại từ đầu */
export const sameDocument = (a: Package, b: Package) =>
  a.documentHash === b.documentHash &&
  a.approvedRevision === b.approvedRevision &&
  a.signingSession === b.signingSession &&
  a.statement.version === b.statement.version

export const signBody = (pkg: Package, signatureFileId: string) => ({
  documentHash: pkg.documentHash,
  approvedRevision: pkg.approvedRevision,
  acceptTerms: true,
  acceptanceStatementVersion: pkg.statement.version,
  signatureFileId,
})

// ---------- Kỹ thuật viên: khách ký tại chỗ trên máy kỹ thuật viên, hoặc gửi khách ký sau trong app của khách ----------

const TECH_STATES: Record<string, { label: string; tone: Tone }> = {
  NOT_READY: { label: 'Chưa ký được', tone: 'neutral' },
  AWAITING_CUSTOMER_SIGNATURE: { label: 'Chờ khách ký', tone: 'danger' },
  AWAITING_COMPANY_SIGNATURE: { label: 'Khách đã ký, chờ Smart Solar ký', tone: 'info' },
  SIGNED_IN_APP: { label: 'Đã ký đủ hai bên', tone: 'success' },
  SIGNED_ON_PAPER: { label: 'Đã ký bản giấy', tone: 'success' },
}
export const techSigningState = (state: string) => TECH_STATES[state] ?? { label: state, tone: 'neutral' as Tone }

const TECH_BLOCKERS: Record<string, string> = {
  LEGACY_CONTRACT_PAPER_FLOW_ONLY: 'Hợp đồng lập trước khi có bước duyệt kỹ thuật, chỉ ký bản giấy.',
  MANAGER_TECHNICAL_APPROVAL_NOT_CURRENT: 'Chờ quản lý duyệt kỹ thuật bản hợp đồng hiện tại.',
  DEPOSIT_NOT_VERIFIED: 'Chờ xác minh khoản 30%.',
  COMPANY_IDENTITY_NOT_CONFIGURED: 'Smart Solar chưa khai đủ thông tin bên bán. Báo quản trị hệ thống.',
  SIGNING_RESET_PENDING: 'Smart Solar đề nghị ký lại, chờ khách trả lời trong app.',
  SIGNED_ON_PAPER: 'Hợp đồng đã ký bản giấy.',
  PAPER_SIGNATURE_IN_PROGRESS: 'Đang làm bản giấy.',
}
export const techBlockerText = (code: string) =>
  TECH_BLOCKERS[code] ?? (code.startsWith('CONTRACT_') ? 'Hợp đồng chưa ở bước ký.' : 'Hợp đồng chưa đủ điều kiện ký.')

/**
 * Đếm trang và chụp từng trang chỉ còn cho hợp đồng lập trước bước duyệt kỹ thuật, hoặc khi đã có bản giấy (đang chụp, đã chốt):
 * giữ nguyên bằng chứng cũ. Hợp đồng mới ký trong app
 */
export const usesPaperFlow = (pkg: Pick<Package, 'state' | 'blockers'> | null | undefined, paperStarted: boolean) =>
  paperStarted ||
  pkg?.state === 'SIGNED_ON_PAPER' ||
  (pkg?.state !== 'SIGNED_IN_APP' && Boolean(pkg?.blockers.includes('LEGACY_CONTRACT_PAPER_FLOW_ONLY')))

/** Khách ký ở đâu: trên máy kỹ thuật viên tại công trình, hay trong app của khách */
export const signedWhere = (s: Pick<InAppSignatureView, 'party' | 'captureChannel'>) =>
  s.party === 'COMPANY'
    ? 'trong app'
    : s.captureChannel === 'TECHNICIAN_DEVICE_ONSITE'
      ? 'tại công trình, trên máy kỹ thuật viên'
      : 'trong app của khách'

export const requestedText = (at: string | null | undefined) =>
  at ? `Đã gửi khách ký lúc ${formatMoment(at)}. Khách ký trong app của khách, màn này tự cập nhật.` : null

/** Ô nhập mã: chỉ giữ chữ số, tối đa 6 */
export const codeInput = (text: string) => text.replace(/\D/g, '').slice(0, 6)
export const isSigningCode = (code: string) => /^\d{6}$/.test(code)

/** Số giây còn phải chờ tới mốc `iso`; 0 khi đã tới hoặc không có mốc */
export const secondsUntil = (iso: string | null | undefined, now: number) => {
  const at = iso ? Date.parse(iso) : NaN
  return Number.isNaN(at) ? 0 : Math.max(0, Math.ceil((at - now) / 1000))
}

/** Mã gửi tới đâu: luôn có thông báo trong app của khách, thêm email khi gửi được */
export const deliveryText = (session: {
  customerName: string
  deliveryChannels: string[]
  maskedEmail: string | null
}) =>
  `Đã gửi mã vào thông báo trong app của ${session.customerName}` +
  (session.deliveryChannels.includes('EMAIL') && session.maskedEmail ? ` và email ${session.maskedEmail}` : '') +
  '. Khách đọc mã cho bạn.'

/** Bước "Ký hợp đồng" trong tiến độ công việc của kỹ thuật viên (hợp đồng ký trong app) */
export function techSignStepText(
  pkg: Pick<Package, 'state' | 'blockers'> & { customerSignatureRequestedAt?: string | null },
): { detail: string; done: boolean } {
  if (pkg.state === 'SIGNED_IN_APP') return { detail: 'Khách và Smart Solar đã ký. Bản PDF có ở màn ký.', done: true }
  if (pkg.state === 'AWAITING_COMPANY_SIGNATURE') return { detail: 'Khách đã ký, chờ Smart Solar ký.', done: false }
  if (pkg.state === 'AWAITING_CUSTOMER_SIGNATURE')
    return {
      detail: pkg.customerSignatureRequestedAt
        ? `Đã gửi khách ký lúc ${formatMoment(pkg.customerSignatureRequestedAt)}, chờ khách ký.`
        : 'Mở hợp đồng cho khách ký tại chỗ, hoặc gửi khách ký sau.',
      done: false,
    }
  return { detail: pkg.blockers[0] ? techBlockerText(pkg.blockers[0]) : 'Hợp đồng chưa đủ điều kiện ký.', done: false }
}

export type OnSiteUpload = {
  bucket: string
  objectKey: string
  fileName: string
  contentType: string
  sizeBytes: number
}

/** Lệnh ký tại chỗ: quyền ký dùng một lần, đúng bản khách vừa đọc, ảnh chữ ký đã tải lên bằng link của phiên */
export const onSiteSignBody = (pkg: Package, signingAuthorization: string, upload: OnSiteUpload) => ({
  signingAuthorization,
  documentHash: pkg.documentHash,
  approvedRevision: pkg.approvedRevision,
  acceptTerms: true,
  acceptanceStatementVersion: pkg.statement.version,
  ...upload,
})

export function finalDocumentText(doc: Pick<FinalDocumentView, 'status'> | null): { text: string; tone: Tone } {
  if (doc?.status === 'GENERATED') return { text: 'Bản PDF đã sẵn sàng.', tone: 'success' }
  if (doc?.status === 'FAILED')
    return {
      text: 'Chưa tạo được bản PDF. Hợp đồng vẫn đã ký xong; Smart Solar sẽ tạo lại, bạn quay lại sau.',
      tone: 'warning',
    }
  return { text: 'Đang tạo bản PDF…', tone: 'info' }
}

const FINAL_POLL_MS = 5_000
const FINAL_POLL_MAX = 24
/** Hỏi lại khi PDF đang tạo, tối đa khoảng 2 phút rồi thôi; sau đó khách kéo xuống để tải lại */
export const finalDocumentPollMs = (doc: Pick<FinalDocumentView, 'status'> | null | undefined, reads: number) =>
  (doc?.status === 'PENDING' || doc?.status === 'GENERATING') && reads < FINAL_POLL_MAX ? FINAL_POLL_MS : false

// ---------- Nét ký ----------

export type Point = { x: number; y: number }

export const strokePath = (points: Point[]) =>
  points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('') +
  // Một chấm: đường dài 0 với đầu tròn vẫn vẽ thành chấm
  (points.length === 1 ? `L${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}` : '')

/** Đủ nét để là chữ ký: không nhận một chấm hay một vạch chạm nhầm */
export function hasSignature(strokes: Point[][]) {
  const points = strokes.flat()
  if (points.length < 8) return false
  const span = (values: number[]) => Math.max(...values) - Math.min(...values)
  return span(points.map((p) => p.x)) + span(points.map((p) => p.y)) >= 60
}

/** Ảnh PNG base64 (có thể kèm tiền tố data:) thành nội dung tệp, chỉ trong bộ nhớ */
export function base64Bytes(base64: string): ArrayBuffer {
  const text = atob(base64.replace(/^data:[^,]*,/, '').replace(/\s/g, ''))
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes.buffer
}
