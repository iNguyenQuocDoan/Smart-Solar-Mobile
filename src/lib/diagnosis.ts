import type {
  DiagnosisCorrectionRequest,
  PolicyFactRequest,
  ServiceItemDiagnosisView,
  WarrantyEvaluationView,
} from '@/lib/api/businessV3'
import type { InstalledAsset } from '@/lib/api/types'
import type { Tone } from '@/lib/status'

// Chẩn đoán có mã lỗi của kỹ thuật viên (WarrantyDiagnosis.cs). Mã lỗi chọn từ danh mục; lỗi chưa có mã thì ghi "chưa xác định" kèm
// hiện trạng, không dùng mã giữ chỗ. Kỹ thuật viên ghi dữ kiện (mã lỗi, nguyên nhân, cách sửa, điều kiện, loại trừ, bằng chứng); backend
// 9b9a1c5 tự quyết định bảo hành và đổi mới miễn phí, không có bước quản lý duyệt. App chỉ hiển thị kết quả backend trả.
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

/** Chẩn đoán lại được: hạng mục còn mở, chưa xét xong bảo hành, có chẩn đoán theo quy trình mới */
export const canCorrect = (item: Pick<ServiceItemDiagnosisView, 'status' | 'coverage' | 'diagnosisState'>) =>
  item.status === 'OPEN' && item.coverage === 'PENDING' && item.diagnosisState !== null

/** Cần sửa chẩn đoán (văn phòng yêu cầu, hoặc hạng mục ghi trước quy trình mới): phải làm trước khi xét bảo hành */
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
  REQUIRES_REVIEW: { label: 'Cần bổ sung thông tin', tone: 'warning' },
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
  // Mã cũ (trước f302d0d), chỉ còn trong đánh giá đã lưu: xác nhận dữ kiện không còn là điều kiện xét
  CONDITIONS_UNCONFIRMED: 'Chưa xác nhận điều kiện áp dụng (đánh giá cũ)',
  EXCLUSIONS_UNCONFIRMED: 'Chưa xác nhận trường hợp loại trừ (đánh giá cũ)',
  EVIDENCE_UNCONFIRMED: 'Chưa xác nhận đủ bằng chứng (đánh giá cũ)',
  DEFECT_CAUSE_UNCONFIRMED: 'Chưa xác nhận nguyên nhân lỗi (đánh giá cũ)',
  REPLACEMENT_CONDITIONS_UNCONFIRMED: 'Chưa xác nhận điều kiện đổi mới (đánh giá cũ)',
  REPLACEMENT_EXCLUSIONS_UNCONFIRMED: 'Chưa xác nhận loại trừ đổi mới (đánh giá cũ)',
  REQUIRED_EVIDENCE_MISSING: 'Thiếu bằng chứng bắt buộc',
  EXCLUSION_ESTABLISHED: 'Có trường hợp loại trừ',
  CONDITIONS_NOT_MET: 'Không đạt điều kiện áp dụng',
  NO_WARRANTY_EXTENSION: 'Thiết bị không có gia hạn bảo hành',
  WARRANTY_EXTENSION_IN_FORCE: 'Gia hạn bảo hành đang hiệu lực',
  REPAIR_WARRANTY_IN_FORCE: 'Bảo hành sửa chữa đang hiệu lực',
  FAULT_OUTSIDE_REPAIR_SCOPE: 'Lỗi khác với phần đã sửa trước đó',
  LEGACY_REPAIR_WARRANTY_WITHOUT_SCOPE: 'Bảo hành sửa chữa cũ không ghi phạm vi',
  DISASTER_CLAIM_APPROVED: 'Đủ điều kiện hỗ trợ thiên tai',
  // f302d0d: hệ thống tự xét; còn chờ nghĩa là thiếu ảnh hiện trạng thiệt hại của buổi kiểm tra
  DISASTER_CLAIM_PENDING: 'Chờ ảnh hiện trạng thiệt hại',
  DISASTER_CLAIM_NOT_APPROVED: 'Không đủ điều kiện hỗ trợ thiên tai',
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
  if (item.diagnosisState === 'CORRECTION_REQUIRED') return { label: 'Cần chẩn đoán lại', tone: 'danger' }
  if (item.diagnosisState === 'UNRESOLVED') return { label: 'Chưa xác định được mã lỗi', tone: 'warning' }
  if (item.diagnosisState === 'CLASSIFIED') return { label: `Mã lỗi ${item.faultCode ?? ''}`.trim(), tone: 'neutral' }
  return null
}

// ---------- Kết quả tự xét bảo hành (backend 9b9a1c5) ----------

const FREE_COVERAGES = [
  'INSTALLATION_WARRANTY',
  'REPAIR_WARRANTY',
  'MANUFACTURER_WARRANTY',
  'WARRANTY_EXTENSION',
  'DISASTER_PROTECTION',
]

/**
 * Nhãn kết quả của một hạng mục cho kỹ thuật viên và việc phải làm. DECIDED + bảo hành: làm ngay; DECIDED + CHARGEABLE: báo giá;
 * INSUFFICIENT_INFORMATION: ghi dữ kiện / bằng chứng / cách sửa; DIAGNOSIS_UNRESOLVED: sửa mã lỗi. Không bao giờ "chờ quản lý duyệt"
 */
export function entitlementLabel(
  outcome: string | null | undefined,
  coverage: string,
): { label: string; tone: Tone; action: string | null } | null {
  switch (outcome) {
    case 'DECIDED':
      if (coverage === 'CHARGEABLE')
        return { label: 'Không thuộc bảo hành', tone: 'neutral', action: 'Lập báo giá phần khách trả.' }
      if (FREE_COVERAGES.includes(coverage)) return { label: 'Được bảo hành', tone: 'success', action: 'Làm ngay.' }
      return null
    case 'INSUFFICIENT_INFORMATION':
      return {
        label: 'Cần bổ sung thông tin',
        tone: 'warning',
        action: 'Bổ sung phần còn thiếu bên dưới (ảnh hiện trường, cách sửa), rồi bấm Xét lại bảo hành.',
      }
    case 'DIAGNOSIS_UNRESOLVED':
      return { label: 'Chưa xác định mã lỗi', tone: 'warning', action: 'Chẩn đoán lại với mã lỗi trong danh mục.' }
    case 'AWAITING_CLAIM_DECISION':
      // Không còn trả về từ f302d0d (thiên tai xét tự động); giữ nhãn cho dữ liệu cũ
      return { label: 'Chờ đánh giá yêu cầu bảo vệ thiên tai (dữ liệu cũ)', tone: 'info', action: null }
    case 'LEGACY_DECISION_REQUIRED':
      return { label: 'Hợp đồng cũ — chờ quyết định', tone: 'info', action: null }
    default:
      return null
  }
}

/** Câu backend dùng cho thiết bị chưa gắn dòng bảo hành của hợp đồng (AutomaticEntitlement.UnlinkedDevice) */
const UNLINKED_DEVICE = 'The device is not linked to a line of the contract'
const MISSING_FIELDS: Record<string, string> = {
  repairMethod: 'Chọn cách sửa (sửa tại công trình, mang đi sửa hoặc thay thiết bị).',
  evaluation: 'Chưa có kết quả đánh giá bảo hành: bấm Xét lại bảo hành.',
}
/** Câu backend cho yêu cầu hỗ trợ thiên tai còn thiếu ảnh hiện trạng (f302d0d) */
const DISASTER_EVIDENCE = 'DISASTER_PROTECTION: visit evidence (photos) of the damage'

/** `missingInformation` của backend thành câu tiếng Việt: "MANUFACTURER: CONDITIONS: …" thành "Bảo hành hãng — Điều kiện: …" */
export function missingInformationText(
  list: readonly string[] | null | undefined,
  typeLabel: (type: string) => string,
) {
  return (list ?? []).map((m) => {
    if (MISSING_FIELDS[m]) return MISSING_FIELDS[m]!
    if (m.startsWith(DISASTER_EVIDENCE))
      return 'Hỗ trợ thiên tai: chụp ảnh hiện trạng thiệt hại ở mục Ảnh hiện trường, rồi bấm Xét lại bảo hành.'
    if (m.startsWith(UNLINKED_DEVICE))
      return 'Thiết bị chưa gắn với dòng bảo hành của hợp đồng: báo văn phòng Smart Solar sửa hồ sơ thiết bị.'
    const match = /^([A-Z_]+): (.*)$/.exec(m)
    if (!match) return m
    const [, type, rest] = match
    const [detail] = missingConditions({ missingConditions: [rest!] })
    return `${typeLabel(type!)} — ${detail ?? rest}`
  })
}

// ---------- Ghi dữ kiện kiểm tra, không bắt buộc (POST …/items/{itemId}/facts) ----------
// f302d0d: việc xét không chờ dữ kiện nào. Chỉ ghi khi kiểm tra thấy điều làm mất bảo hành (có loại trừ, không đạt điều kiện, không phải
// lỗi sản xuất, thiếu bằng chứng); dữ kiện đã ghi chỉ áp dụng đúng điều nó xác lập

export const FACT_REASON_MAX = 1000
export const FACT_EVIDENCE_MAX = 20

type FactSpec = { label: string; outcomes: { value: string; label: string }[]; evidenceFor: string | null }

const FACT_SPECS: Record<string, FactSpec> = {
  CONDITIONS: {
    label: 'Điều kiện bảo hành',
    outcomes: [
      { value: 'SATISFIED', label: 'Đạt' },
      { value: 'NOT_SATISFIED', label: 'Không đạt' },
    ],
    evidenceFor: null,
  },
  EXCLUSIONS: {
    label: 'Trường hợp loại trừ',
    outcomes: [
      { value: 'NOT_APPLICABLE', label: 'Không rơi vào' },
      { value: 'APPLIES', label: 'Có rơi vào' },
    ],
    evidenceFor: null,
  },
  EVIDENCE: {
    label: 'Bằng chứng cần có',
    outcomes: [
      { value: 'SUFFICIENT', label: 'Đủ' },
      { value: 'INSUFFICIENT', label: 'Chưa đủ' },
    ],
    evidenceFor: 'SUFFICIENT',
  },
  DEFECT_CAUSE: {
    label: 'Nguyên nhân lỗi (đổi mới)',
    outcomes: [
      { value: 'PRODUCT_DEFECT', label: 'Lỗi do nhà sản xuất' },
      { value: 'NOT_PRODUCT_DEFECT', label: 'Không phải lỗi sản xuất' },
    ],
    evidenceFor: 'PRODUCT_DEFECT',
  },
  REPLACE_CONDITIONS: {
    label: 'Điều kiện đổi mới',
    outcomes: [
      { value: 'SATISFIED', label: 'Đạt' },
      { value: 'NOT_SATISFIED', label: 'Không đạt' },
    ],
    evidenceFor: null,
  },
  REPLACE_EXCLUSIONS: {
    label: 'Loại trừ đổi mới',
    outcomes: [
      { value: 'NOT_APPLICABLE', label: 'Không rơi vào' },
      { value: 'APPLIES', label: 'Có rơi vào' },
    ],
    evidenceFor: null,
  },
}

export const factLabel = (fact: string) => FACT_SPECS[fact]?.label ?? fact
export const factOutcomes = (fact: string) => FACT_SPECS[fact]?.outcomes ?? []
/** Kết quả cần chỉ ra ảnh bằng chứng của yêu cầu */
export const factNeedsEvidence = (fact: string, outcome: string) =>
  Boolean(outcome) && FACT_SPECS[fact]?.evidenceFor === outcome

type FactItem = Pick<
  ServiceItemDiagnosisView,
  | 'status'
  | 'coverage'
  | 'diagnosisState'
  | 'assetId'
  | 'evaluation'
  | 'replacementEvaluation'
  | 'replacementEligibilityResult'
>

/** Dữ kiện bảo hành ghi được: hạng mục còn mở, chưa xét xong, mã lỗi đã xác định */
const coverageFactsOpen = (d: FactItem) =>
  d.status === 'OPEN' && d.coverage === 'PENDING' && d.diagnosisState === 'CLASSIFIED'

/** Dữ kiện đổi mới ghi được: hạng mục thiết bị, mã lỗi đã xác định, chưa xét hoặc được bảo hành hãng, có xét đổi mới */
const replacementFactsOpen = (d: FactItem) =>
  d.status !== 'DONE' &&
  d.status !== 'DECLINED' &&
  d.diagnosisState === 'CLASSIFIED' &&
  Boolean(d.assetId) &&
  (d.coverage === 'PENDING' || d.coverage === 'MANUFACTURER_WARRANTY') &&
  Boolean(d.replacementEvaluation ?? d.replacementEligibilityResult)

/** Loại bảo hành có điều khoản trong hợp đồng để ghi dữ kiện (ứng viên của đánh giá có bản chụp chính sách) */
export function factWarrantyTypes(d: FactItem): string[] {
  const types = coverageFactsOpen(d)
    ? (d.evaluation?.candidates ?? []).filter((c) => c.policySnapshotId).map((c) => c.warrantyType)
    : []
  if (replacementFactsOpen(d) && !types.includes('MANUFACTURER')) types.push('MANUFACTURER')
  return types
}

/** Dữ kiện ghi được cho một loại bảo hành */
export function factsFor(d: FactItem, warrantyType: string): string[] {
  const facts = coverageFactsOpen(d) ? ['CONDITIONS', 'EXCLUSIONS', 'EVIDENCE'] : []
  if (warrantyType === 'MANUFACTURER' && replacementFactsOpen(d)) {
    if (!coverageFactsOpen(d)) facts.push('EVIDENCE')
    facts.push('DEFECT_CAUSE', 'REPLACE_CONDITIONS', 'REPLACE_EXCLUSIONS')
  }
  return facts
}

/** Ghi được ít nhất một dữ kiện cho hạng mục này */
export const canRecordFacts = (d: FactItem) => factWarrantyTypes(d).some((t) => factsFor(d, t).length > 0)

/** Nội dung điều khoản trong hợp đồng của dữ kiện đang ghi, để kỹ thuật viên đối chiếu */
export function factPolicyText(d: FactItem, warrantyType: string, fact: string): string | null {
  const candidate = d.evaluation?.candidates.find((c) => c.warrantyType === warrantyType)
  if (fact === 'CONDITIONS') return candidate?.conditions ?? null
  if (fact === 'EXCLUSIONS') return candidate?.exclusions ?? null
  if (fact === 'REPLACE_CONDITIONS') return d.replacementEvaluation?.replacementConditions ?? null
  if (fact === 'REPLACE_EXCLUSIONS') return d.replacementEvaluation?.replacementExclusions ?? null
  return null
}

export type FactDraft = { warrantyType: string; fact: string; outcome: string; evidenceIds: string[]; reason: string }

export const emptyFact = (warrantyType = ''): FactDraft => ({
  warrantyType,
  fact: '',
  outcome: '',
  evidenceIds: [],
  reason: '',
})

export function factError(d: FactDraft): string | null {
  if (!d.warrantyType) return 'Chọn loại bảo hành.'
  if (!d.fact) return 'Chọn dữ kiện cần ghi.'
  if (!factOutcomes(d.fact).some((o) => o.value === d.outcome)) return 'Chọn kết quả kiểm tra.'
  if (factNeedsEvidence(d.fact, d.outcome) && d.evidenceIds.length === 0)
    return 'Chọn ảnh bằng chứng của yêu cầu cho kết quả này.'
  if (d.evidenceIds.length > FACT_EVIDENCE_MAX) return `Chọn tối đa ${FACT_EVIDENCE_MAX} ảnh.`
  if (!d.reason.trim()) return 'Ghi bạn thấy gì trên thiết bị và ảnh (lý do).'
  if (d.reason.trim().length > FACT_REASON_MAX) return `Lý do tối đa ${FACT_REASON_MAX} ký tự.`
  return null
}

export const factBody = (d: FactDraft, expectedRevision: number): PolicyFactRequest => ({
  warrantyType: d.warrantyType,
  fact: d.fact,
  outcome: d.outcome,
  evidenceIds: [...new Set(d.evidenceIds)],
  reason: d.reason.trim(),
  expectedRevision,
})
