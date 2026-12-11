import type { DiagnosisCorrectionRequest, ServiceItemDiagnosisView, WarrantyEvaluationView } from '@/lib/api/businessV3'
import type { InstalledAsset } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Chẩn đoán có mã lỗi của kỹ thuật viên (WarrantyDiagnosis.cs). Mã lỗi chọn từ danh mục; lỗi chưa có mã thì ghi "chưa xác định" kèm
// hiện trạng, không dùng mã giữ chỗ. Kết quả bảo hành do backend đánh giá, quản lý quyết định; app chỉ hiển thị.
// Không import giá trị qua "@/" để chạy được bằng node --test

export const OBSERVED_MAX = 2000
export const CAUSE_MAX = 1000

export const REPAIR_METHODS: Record<string, string> = {
  ON_SITE: 'Sửa tại công trình',
  OFF_SITE: 'Mang thiết bị đi sửa',
  REPLACEMENT: 'Thay thiết bị',
}
export const repairMethodLabel = (method: string | null | undefined) =>
  method ? (REPAIR_METHODS[method] ?? method) : 'Chưa chọn'

const ASSET_SCOPES = ['PANEL', 'INVERTER', 'BATTERY', 'METER']

/** Nhóm mã lỗi chọn được: không chọn thiết bị (hoặc thiết bị loại khác) chỉ có lỗi thi công; có thiết bị thì thêm lỗi của loại đó */
export function faultScopes(asset: Pick<InstalledAsset, 'assetType'> | null | undefined): string[] {
  return asset && ASSET_SCOPES.includes(asset.assetType) ? [asset.assetType, 'INSTALLATION'] : ['INSTALLATION']
}

export type DiagnosisDraft = {
  faultCode: string
  faultName: string
  unresolved: boolean
  observedCondition: string
  cause: string
  repairMethod: string
}

export const emptyDiagnosis = (): DiagnosisDraft => ({
  faultCode: '',
  faultName: '',
  unresolved: false,
  observedCondition: '',
  cause: '',
  repairMethod: '',
})

export function diagnosisError(d: DiagnosisDraft): string | null {
  if (!d.unresolved && !d.faultCode) return 'Chọn mã lỗi cho mỗi hạng mục, hoặc chọn Chưa xác định được mã lỗi.'
  if (d.unresolved && !d.observedCondition.trim()) return 'Chưa xác định được mã lỗi thì ghi hiện trạng bạn thấy.'
  if (d.observedCondition.trim().length > OBSERVED_MAX) return `Hiện trạng tối đa ${OBSERVED_MAX} ký tự.`
  if (d.cause.trim().length > CAUSE_MAX) return `Nguyên nhân tối đa ${CAUSE_MAX} ký tự.`
  if (!d.unresolved && !d.repairMethod) return 'Chọn cách sửa đề xuất cho mỗi hạng mục.'
  return null
}

/** Phần chẩn đoán gửi kèm một hạng mục: chưa xác định thì không có mã lỗi */
export const diagnosisFields = (d: DiagnosisDraft) => ({
  faultCode: d.unresolved ? null : d.faultCode,
  unresolved: d.unresolved,
  observedCondition: d.observedCondition.trim() || null,
  cause: d.cause.trim() || null,
  repairMethod: d.repairMethod || null,
})

/** Chẩn đoán lại được: hạng mục còn mở, quản lý chưa quyết định chi phí, có chẩn đoán theo quy trình mới */
export const canCorrect = (item: Pick<ServiceItemDiagnosisView, 'status' | 'coverage' | 'diagnosisState'>) =>
  item.status === 'OPEN' && item.coverage === 'PENDING' && item.diagnosisState !== null

/** Quản lý trả về để sửa: phải làm trước khi xét chi phí */
export const needsCorrection = (item: Pick<ServiceItemDiagnosisView, 'status' | 'coverage' | 'diagnosisState'>) =>
  canCorrect(item) && item.diagnosisState === 'CORRECTION_REQUIRED'

/** Điền sẵn chẩn đoán cũ để sửa */
export const correctionDraft = (
  item: Pick<ServiceItemDiagnosisView, 'faultCode' | 'observedCondition' | 'diagnosedCause' | 'repairMethod'>,
): DiagnosisDraft => ({
  faultCode: item.faultCode ?? '',
  faultName: '',
  unresolved: !item.faultCode,
  observedCondition: item.observedCondition ?? '',
  cause: item.diagnosedCause ?? '',
  repairMethod: item.repairMethod ?? '',
})

export const correctionBody = (d: DiagnosisDraft, diagnosis: string): DiagnosisCorrectionRequest => ({
  ...diagnosisFields(d),
  diagnosis: diagnosis.trim() || null,
})

const RESULTS: Record<string, { label: string; tone: Tone }> = {
  ELIGIBLE: { label: 'Có thể được bảo hành', tone: 'success' },
  NOT_ELIGIBLE: { label: 'Không thuộc bảo hành', tone: 'neutral' },
  REQUIRES_REVIEW: { label: 'Cần quản lý xem xét', tone: 'warning' },
}
export const evaluationResult = (result: string) => RESULTS[result] ?? { label: result, tone: 'neutral' as Tone }

const REASONS: Record<string, string> = {
  WITHIN_WARRANTY_PERIOD: 'Còn trong thời hạn',
  WARRANTY_EXPIRED: 'Đã hết hạn lúc khách báo lỗi',
  WARRANTY_NOT_STARTED: 'Chưa tới ngày bắt đầu bảo hành',
  WARRANTY_START_NOT_DETERMINED: 'Chưa xác định được ngày bắt đầu bảo hành',
  FAULT_COVERED: 'Lỗi nằm trong danh sách bảo hành',
  FAULT_EXCLUDED: 'Lỗi nằm trong danh sách loại trừ',
  FAULT_NOT_COVERED: 'Lỗi không có trong chính sách',
  POLICY_SNAPSHOT_MISSING: 'Hợp đồng không ghi điều khoản bảo hành này',
  POLICY_MISSING_AT_CONTRACT: 'Lúc lập hợp đồng chưa có chính sách cho thiết bị này',
  ASSET_NOT_ACTIVE: 'Thiết bị không còn hoạt động trên công trình',
  CONDITIONS_TO_CONFIRM: 'Cần xác nhận điều kiện áp dụng',
  CONDITIONS_UNCONFIRMED: 'Chưa xác nhận điều kiện áp dụng',
  EXCLUSIONS_UNCONFIRMED: 'Chưa xác nhận trường hợp loại trừ',
  EVIDENCE_UNCONFIRMED: 'Chưa xác nhận đủ bằng chứng',
  REQUIRED_EVIDENCE_MISSING: 'Thiếu bằng chứng bắt buộc',
  EXCLUSION_ESTABLISHED: 'Có trường hợp loại trừ',
  CONDITIONS_NOT_MET: 'Không đạt điều kiện áp dụng',
  NO_WARRANTY_EXTENSION: 'Thiết bị không có gia hạn bảo hành',
  WARRANTY_EXTENSION_IN_FORCE: 'Gia hạn bảo hành đang hiệu lực',
  REPAIR_WARRANTY_IN_FORCE: 'Bảo hành sửa chữa đang hiệu lực',
  FAULT_OUTSIDE_REPAIR_SCOPE: 'Lỗi khác với phần đã sửa trước đó',
  LEGACY_REPAIR_WARRANTY_WITHOUT_SCOPE: 'Bảo hành sửa chữa cũ không ghi phạm vi',
  DISASTER_CLAIM_APPROVED: 'Yêu cầu hỗ trợ thiên tai đã duyệt',
  DISASTER_CLAIM_PENDING: 'Yêu cầu hỗ trợ thiên tai đang chờ duyệt',
  DISASTER_CLAIM_NOT_APPROVED: 'Yêu cầu hỗ trợ thiên tai không được duyệt',
  NO_APPLICABLE_WARRANTY: 'Không có bảo hành nào áp dụng',
}
/** Lý do backend trả về, theo nhãn của web; mã lạ thì giữ nguyên */
export const reasonsText = (e: Pick<WarrantyEvaluationView, 'reasonCodes'>) =>
  e.reasonCodes.map((code) => REASONS[code] ?? code).join('. ')

const FACTS: Record<string, string> = {
  CONDITIONS: 'Điều kiện',
  EXCLUSIONS: 'Loại trừ',
  EVIDENCE: 'Bằng chứng cần có',
}
/** "CONDITIONS: nội dung trong hợp đồng" thành "Điều kiện: nội dung trong hợp đồng" */
export const missingConditions = (e: Pick<WarrantyEvaluationView, 'missingConditions'>) =>
  e.missingConditions.map((m) =>
    m
      .replace(/^([A-Z]+):/, (whole, fact: string) => (FACTS[fact] ? `${FACTS[fact]}:` : whole))
      .replace(' (no visit evidence yet)', ' (buổi này chưa có ảnh)'),
  )

/** Tình trạng chẩn đoán của một hạng mục */
export function diagnosisState(item: Pick<ServiceItemDiagnosisView, 'diagnosisState' | 'faultCode'>): {
  label: string
  tone: Tone
} | null {
  if (item.diagnosisState === 'CORRECTION_REQUIRED') return { label: 'Quản lý yêu cầu chẩn đoán lại', tone: 'danger' }
  if (item.diagnosisState === 'UNRESOLVED') return { label: 'Chưa xác định được mã lỗi', tone: 'warning' }
  if (item.diagnosisState === 'CLASSIFIED') return { label: `Mã lỗi ${item.faultCode ?? ''}`.trim(), tone: 'neutral' }
  return null
}
