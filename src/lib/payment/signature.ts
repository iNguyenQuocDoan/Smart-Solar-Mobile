import type { ContractView, SignatureSetView } from '@/lib/api/types'
import { ApiError, messageForCode } from '../api/errors.ts'
import { formatMoment } from '../format.ts'

// Hợp đồng giấy 30/70 đã ký: số trang, chụp / thay từng trang, chốt. Port từ phần "Hợp đồng giấy đã ký" của
// features/payment-plan/paymentPlanRules.ts và SignatureSetPanel.tsx của web. Chỉ để bật / tắt nút và báo trước khi gửi; backend
// vẫn kiểm lại. Chỉ import tương đối để chạy được bằng node --test

export const SIGNED_PAGES_MAX = 50
export const SIGNATURE_NOTE_MAX = 500

/** Lần tải đang dùng: lần chưa bị thay trong danh sách, không thì lần hợp đồng ghi */
export function currentSignatureSet(list: SignatureSetView[] | undefined, contract: ContractView | undefined) {
  return list?.find((s) => s.status !== 'SUPERSEDED') ?? contract?.paymentPlan?.signature ?? null
}

/** Bắt đầu / đổi số trang được: đã nhận 30%, hợp đồng đang chờ ký và chưa chốt (backend: CONTRACT_DEPOSIT_REQUIRED) */
export function canStartSignature(c: Pick<ContractView, 'status' | 'paymentPlan'> | null | undefined) {
  if (!c?.paymentPlan) return false
  return (
    c.paymentPlan.depositPaid && c.status === 'AWAITING_SIGNATURE' && c.paymentPlan.signature?.status !== 'FINALIZED'
  )
}

/** Chốt được: đang tải và đủ mọi trang 1..N */
export const canFinalizeSignature = (
  set: Pick<SignatureSetView, 'status' | 'missingPages' | 'uploadedPageCount' | 'expectedPageCount'> | null | undefined,
) => set?.status === 'UPLOADING' && set.missingPages.length === 0 && set.uploadedPageCount === set.expectedPageCount

/** Trang thay được khi bộ trang chưa chốt */
export const canReplacePage = (set: Pick<SignatureSetView, 'status'> | null | undefined) => set?.status === 'UPLOADING'

/** Trang hiện hành của mỗi số trang (bỏ trang đã bị thay) */
export function currentPages<T extends { pageNumber: number; replacedAt: string | null }>(pages: T[]) {
  return pages.filter((p) => p.replacedAt === null).sort((a, b) => a.pageNumber - b.pageNumber)
}

export function pageCountError(value: string) {
  const text = value.trim()
  if (!text) return 'Ghi số trang của hợp đồng giấy.'
  const n = Number(text)
  if (!Number.isInteger(n) || n < 1 || n > SIGNED_PAGES_MAX) return `Số trang từ 1 tới ${SIGNED_PAGES_MAX}.`
  return null
}

/** "2/12/2026", "02-12-2026" → "2026-12-02"; ngày không có thật hoặc sai dạng thì null */
export function parseVnDate(text: string) {
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim())
  if (!match) return null
  const [, d, m, y] = match
  const iso = `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso
}

/** "2026-12-02" → "02/12/2026" */
export const vnDate = (iso: string) => iso.split('-').reverse().join('/')

/** Ngày ký ghi trên giấy: không bắt buộc, đúng dạng ngày/tháng/năm, không sau hôm nay (YYYY-MM-DD giờ Việt Nam) */
export function signedOnError(text: string, today: string) {
  if (!text.trim()) return null
  const iso = parseVnDate(text)
  if (!iso) return 'Ghi ngày dạng 02/12/2026, hoặc bỏ trống.'
  return iso > today ? 'Ngày ký không sau hôm nay.' : null
}

export const signatureNoteError = (note: string) =>
  note.trim().length > SIGNATURE_NOTE_MAX ? `Ghi chú tối đa ${SIGNATURE_NOTE_MAX} ký tự.` : null

/**
 * Xếp các ảnh vừa chọn vào số trang: từ `startPage` (mặc định trang thiếu đầu tiên) đi lên, bỏ qua trang đã có ảnh trừ khi là trang
 * được chọn để thay; thừa so với số trang thì bỏ lại (trả về trong `extra`)
 */
export function assignToPages<T>(
  items: T[],
  { expected, filled, startPage }: { expected: number; filled: number[]; startPage?: number },
) {
  const taken = new Set(filled)
  const assigned: { item: T; pageNumber: number }[] = []
  let page = startPage ?? 1
  const queue = [...items]
  if (startPage !== undefined && queue.length > 0 && page <= expected) {
    assigned.push({ item: queue.shift()!, pageNumber: page })
    taken.add(page)
    page++
  }
  while (queue.length > 0 && page <= expected) {
    if (!taken.has(page)) {
      assigned.push({ item: queue.shift()!, pageNumber: page })
      taken.add(page)
    }
    page++
  }
  return { assigned, extra: queue }
}

/** Câu lỗi của mọi thao tác hợp đồng giấy; thiếu trang thì kể trang nào */
export function signatureErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return error.retryAfter
        ? `Bạn thao tác quá nhanh. Thử lại sau ${error.retryAfter} giây.`
        : 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.'
    if (error.code === 'CONTRACT_SIGNED_PAGES_INCOMPLETE') {
      const missing = (error.details as { missingPages?: unknown } | null)?.missingPages
      if (Array.isArray(missing) && missing.length > 0)
        return `Còn thiếu trang ${missing.join(', ')} nên chưa chốt được.`
    }
    return (error.code && messageForCode(error.code)) || error.message
  }
  return error instanceof Error ? error.message : 'Đã xảy ra lỗi. Vui lòng thử lại.'
}

/** Bước "Ký hợp đồng giấy" trong các bước tại công trình */
export function signatureStepText(
  contract: Pick<ContractView, 'paymentPlan'> | null | undefined,
  set: Pick<SignatureSetView, 'status' | 'expectedPageCount' | 'uploadedPageCount' | 'finalizedAt'> | null,
): { detail: string; done: boolean } {
  if (set?.status === 'FINALIZED' || contract?.paymentPlan?.paperSigned)
    return {
      detail: set?.finalizedAt
        ? `Đã chốt ${set.expectedPageCount} trang lúc ${formatMoment(set.finalizedAt)}.`
        : 'Đã chốt hợp đồng giấy.',
      done: true,
    }
  if (!contract?.paymentPlan?.depositPaid)
    return { detail: 'Khách ký bản in sau khi khoản 30% được xác minh.', done: false }
  if (set?.status === 'UPLOADING')
    return {
      detail: `Đã chụp ${set.uploadedPageCount}/${set.expectedPageCount} trang. Đủ trang thì chốt.`,
      done: false,
    }
  return { detail: 'In hợp đồng cho khách ký, rồi chụp từng trang.', done: false }
}
