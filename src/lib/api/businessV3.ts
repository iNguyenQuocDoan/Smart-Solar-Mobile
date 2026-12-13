import type {
  CashConfirmationFields,
  PackageSubscriptionView,
  PaymentAttemptView,
  PreSurveyEstimate,
} from '@/lib/api/types'

// Duyệt kỹ thuật, ký hợp đồng trong app, bảo hành theo hợp đồng và chẩn đoán có mã lỗi (Business V3). Viết tay theo record C# của
// backend a36a92c (Modules.CustomerContracts, Modules.Warranty, Modules.AfterSales), cùng hình dạng với types/res của web.
// Mọi kết luận bảo hành, số tiền, mã băm hợp đồng do backend tính; app chỉ hiển thị

/** PANEL | INVERTER | BATTERY | METER | INSTALLATION */
export type DiagnosticFaultView = {
  faultId: string
  code: string
  name: string
  description: string | null
  appliesTo: string[]
  diagnosticConditions: string | null
  isActive: boolean
  revision: number
  createdAt: string
  updatedAt: string
}

export type SnapshotFaultView = {
  faultId: string
  code: string
  name: string
  description: string | null
  treatment: string
}

/** Điều khoản bảo hành của một dòng, chụp vào hợp đồng lúc kỹ thuật viên hoàn tất; không đổi theo danh mục về sau */
export type ContractWarrantyItemView = {
  warrantyItemId: string
  lineKey: string
  lineNumber: number | null
  productId: string | null
  sku: string | null
  name: string
  manufacturer: string | null
  model: string | null
  productType: string | null
  quantity: number
  category: string
  /** SNAPSHOTTED | POLICY_MISSING */
  status: string
  policyId: string | null
  policyKey: string | null
  policyVersion: number | null
  provider: string | null
  providerName: string | null
  durationMonths: number | null
  startRule: string | null
  conditions: string | null
  exclusions: string | null
  requiredEvidence: string | null
  remedyScope: string[]
  sourceReference: string | null
  coveredFaults: SnapshotFaultView[]
  excludedFaults: SnapshotFaultView[]
  /**
   * Đổi mới miễn phí (backend 97b8329, chỉ thiết bị của hãng). INDEPENDENT: thời hạn riêng `replacementDurationMonths` (null là không
   * áp dụng), lỗi được đổi mới, điều kiện, loại trừ. LEGACY_REMEDY_SCOPE: không có thời hạn, chỉ thay qua phương thức "Thay thế".
   * Hợp đồng cũ có thể thiếu các trường này
   */
  replacementTermsModel?: string | null
  replacementDurationMonths?: number | null
  replacementEligibleFaults?: SnapshotFaultView[] | null
  replacementConditions?: string | null
  replacementExclusions?: string | null
}

/** NOT_RECORDED: hợp đồng cũ hoặc chưa hoàn tất; INCOMPLETE: có dòng thiếu chính sách; COMPLETE */
export type ContractWarrantyScheduleView = {
  state: string
  items: ContractWarrantyItemView[]
  missingPolicyLines: string[]
}

/** Kết luận khảo sát dùng để duyệt hợp đồng (bản biên bản mới nhất lúc đọc) */
export type SurveyConclusionView = {
  reportId: string
  version: number
  status: string
  feasibility: string | null
  completedAt: string | null
  technicianUserId: string | null
  roofType: string | null
  roofMaterial: string | null
  roofCondition: string | null
  usableAreaM2: number | null
  tiltDegree: number | null
  azimuthDegree: number | null
  electricalConnectionNotes: string | null
  proposedInverterLocation: string | null
  proposedPanelLayoutNotes: string | null
  notes: string | null
  structuralSuitability: string | null
  structuralAssessmentNotes: string | null
  electricalSuitability: string | null
  safetyRequirements: string | null
  feasibilityReasons: string | null
  source: string | null
  /** Đánh giá PCCC của kỹ thuật viên (không phải giấy phép) */
  fireSafetySuitability?: string | null
}

export type ApprovedConfigurationView = {
  source: string
  panelQuantity: number
  systemCapacityKwp: number | null
  lines: {
    lineNumber: number
    productId: string | null
    name: string
    brand: string | null
    model: string | null
    productType: string | null
    quantity: number
    ratedPowerW: number | null
  }[]
}

/** DRAFT | PENDING_REVIEW | APPROVED | RETURNED; null là hợp đồng lập trước quy trình này */
export type TechnicalReviewStateView = {
  status: string | null
  round: number
  submittedAt: string | null
  reviewedAt: string | null
  reason: string | null
  /** Bản đã duyệt vẫn đúng với nội dung hiện tại */
  approvalCurrent: boolean
}

export type ContractTechnicalReviewView = {
  contractId: string
  contractNumber: string
  version: number
  status: string
  paymentPlan: string | null
  currency: string
  totalAmount: number
  installationTotal: number | null
  servicePackagesTotal: number | null
  installationWarrantyMonths: number | null
  /** JSON lưu sẵn, hình dạng không cố định */
  customer: unknown
  pricing: unknown
  technicalSurvey: SurveyConclusionView | null
  paymentTerms: { sequence: number; kind: string; amount: number; status: string; dueAt: string | null }[]
  warrantySchedule: ContractWarrantyScheduleView
  terms: string | null
  supplement: unknown
  review: TechnicalReviewStateView
  allowedActions: { canSupplement: boolean; canSubmit: boolean; canApprove: boolean; canReturn: boolean }
  revision: number
  references: {
    quotationId: string
    quotationVersion: number
    surveyRequestId: string
    surveyReportId: string | null
    surveyVersion: number | null
  } | null
  estimatedProduction: PreSurveyEstimate | null
  approvedConfiguration: ApprovedConfigurationView | null
}

export type InAppSignatureView = {
  signatureId: string
  /** CUSTOMER | COMPANY */
  party: string
  signerRole: string
  signerUserId: string | null
  signatoryTitle: string | null
  method: string
  documentHash: string
  approvedRevision: number
  signatureFileSha256: string
  acceptanceStatementVersion: string
  signedAt: string
  signingSession: number
  /** VALID | WITHDRAWN */
  status: string
  withdrawnAt: string | null
  withdrawalReason: string | null
}

export type FinalDocumentView = {
  contractId: string
  /** PENDING | GENERATING | GENERATED | FAILED */
  status: string
  attempts: number
  lastError: string | null
  requestedAt: string
  lastAttemptAt: string | null
  generatedAt: string | null
  documentHash: string
  approvedRevision: number
  signingSession: number
  packageSha256: string | null
  pdfSha256: string | null
  pdfSizeBytes: number | null
  rendererVersion: string | null
  fileId: string | null
}

/** Nội dung được băm và ký; khoá lại khi khách ký. App chỉ vẽ lại, không tự dựng hay tự băm */
export type SigningContentView = {
  format: string
  contractId: string
  contractNumber: string
  version: number
  approvedRevision: number
  signingSession: number
  canonicalHash: string | null
  warrantyScheduleFingerprint: string | null
  company: {
    legalName: string | null
    address: string | null
    taxCode: string | null
    phone: string | null
    email: string | null
  } | null
  customer: unknown
  technicalSurvey: SurveyConclusionView | null
  estimatedProduction: PreSurveyEstimate | null
  configuration: ApprovedConfigurationView | null
  currency: string
  totalAmount: number
  installationTotal: number | null
  servicePackagesTotal: number | null
  pricing: unknown
  /** dueRule / dueText chỉ có ở nội dung khoá từ eaea35b */
  paymentObligations: {
    sequence: number
    kind: string
    amount: number
    dueRule?: string | null
    dueText?: string | null
  }[]
  installationWarrantyMonths: number | null
  warrantySchedule: ContractWarrantyItemView[]
  terms: string | null
  supplement: unknown
  acceptanceStatementVersion: string
  disclaimer: string
}

/** GET .../signing của khách và nhân viên. Mọi lệnh ghi trả lại gói mới nhất */
export type SigningPackageView = {
  contractId: string
  contractNumber: string
  contractStatus: string
  /** NOT_READY | AWAITING_CUSTOMER_SIGNATURE | AWAITING_COMPANY_SIGNATURE | SIGNED_IN_APP | SIGNED_ON_PAPER */
  state: string
  documentHash: string | null
  approvedRevision: number | null
  statement: { version: string; text: string }
  blockers: string[]
  signatures: InAppSignatureView[]
  contract: ContractTechnicalReviewView
  disclaimer: string
  signingSession: number
  pendingResetRequest: { requestId: string; signingSession: number; requestedAt: string; reason: string } | null
  finalDocument: FinalDocumentView | null
  signingContent: SigningContentView | null
  signingContentFrozen: boolean
}

/** MANUFACTURER | WARRANTY_EXTENSION | INSTALLATION_WORKMANSHIP | REPAIR_WORKMANSHIP | DISASTER_PROTECTION */
export type WarrantyCandidateView = {
  warrantyType: string
  /** ELIGIBLE | NOT_ELIGIBLE | REQUIRES_REVIEW */
  result: string
  policySnapshotId: string | null
  policyKey: string | null
  policyVersion: number | null
  warrantyStartsAt: string | null
  warrantyEndsAt: string | null
  withinPeriod: boolean | null
  faultCovered: boolean | null
  faultExcluded: boolean | null
  conditionsSatisfied: boolean | null
  reasonCodes: string[]
  explanation: string
  remedyScope: string[]
  missingConditions: string[]
  conditions: string | null
  exclusions: string | null
  sourceId: string | null
}

export type WarrantyEvaluationView = {
  assetId: string | null
  faultId: string
  faultCode: string
  faultName: string
  result: string
  warrantyType: string | null
  policySnapshotId: string | null
  warrantyStartsAt: string | null
  warrantyEndsAt: string | null
  withinPeriod: boolean | null
  faultCovered: boolean | null
  conditionsSatisfied: boolean | null
  reasonCodes: string[]
  explanation: string
  remedyScope: string[]
  missingConditions: string[]
  candidates: WarrantyCandidateView[]
  incidentAt: string
  evaluatedAt: string
}

export type ServiceItemDiagnosisView = {
  itemId: string
  assetId: string | null
  description: string
  faultCode: string | null
  /** CLASSIFIED | UNRESOLVED | CORRECTION_REQUIRED; null là hạng mục ghi trước quy trình này */
  diagnosisState: string | null
  diagnosisReviewNote: string | null
  observedCondition: string | null
  diagnosedCause: string | null
  coverage: string
  status: string
  /** ON_SITE | OFF_SITE | REPLACEMENT */
  repairMethod: string | null
  repairMethodApproved: boolean
  eligibilityResult: string | null
  eligibilityWarrantyType: string | null
  evaluation: WarrantyEvaluationView | null
  repairWarrantyMonths: number | null
  repairWarrantyStartsAt: string | null
  repairWarrantyEndsAt: string | null
  requiredRemedies: string[] | null
  payableRemedies: string[] | null
  /** Đổi mới miễn phí (thiết bị của hãng): ELIGIBLE | NOT_ELIGIBLE | REQUIRES_REVIEW */
  replacementEligibilityResult?: string | null
  replacementEvaluation?: ReplacementEligibilityView | null
  /**
   * Kết quả tự xét bảo hành (9b9a1c5): DECIDED (xem `coverage`) | INSUFFICIENT_INFORMATION (thiếu `missingInformation`) |
   * DIAGNOSIS_UNRESOLVED | AWAITING_CLAIM_DECISION | LEGACY_DECISION_REQUIRED; null khi hạng mục đã đóng mà chưa từng xét
   */
  entitlementOutcome?: string | null
  /** Thông tin kỹ thuật viên còn phải bổ sung, dạng "MANUFACTURER: CONDITIONS: …" hoặc "repairMethod" */
  missingInformation?: string[] | null
}

/** Xét đổi mới miễn phí của một thiết bị; ngày tính từ ngày bắt đầu bảo hành gốc */
export type ReplacementEligibilityView = {
  result: string
  reasonCodes: string[]
  explanation: string
  policySnapshotId: string | null
  replacementDurationMonths: number | null
  replacementStartsAt: string | null
  replacementEndsAt: string | null
  withinReplacementPeriod: boolean | null
  faultReplacementEligible: boolean | null
  replacementConditions: string | null
  replacementExclusions: string | null
  missingConditions: string[]
  incidentAt: string
  evaluatedAt: string
  basis?: string
}

export type AssetWarrantyContextView = {
  assetId: string
  assetType: string
  manufacturer: string
  model: string
  serialNumber: string | null
  quantity: number
  status: string
  positionCode: string | null
  replacesAssetId: string | null
  replacedByAssetId: string | null
  warrantyMonths: number | null
  warrantyStartsAt: string | null
  warrantyEndsAt: string | null
  contractWarrantyState: string
  contractWarranty: ContractWarrantyItemView | null
  warrantyExtensions: { subscriptionId: string; startsAt: string; endsAt: string }[]
  repairWarranties: { itemId?: string; startsAt?: string | null; endsAt?: string | null }[]
  offSiteStatus: string | null
}

export type VisitWarrantyContextView = {
  visitId: string
  requestId: string
  requestNumber: string
  requestKind: string
  requestStatus: string
  incidentAt: string
  projectId: string
  contractId: string
  handoverAt: string | null
  installationWarrantyEndsAt: string | null
  withinInstallationWarranty: boolean
  warrantyScheduleState: string
  installationWarranty: ContractWarrantyItemView | null
  assets: AssetWarrantyContextView[]
  disasterClaim: { claimId: string; status: string; disasterType: string } | null
  items: ServiceItemDiagnosisView[]
  /** Gửi lại làm `expectedRevision` khi ghi một dữ kiện */
  requestRevision?: number
  /** Gói dịch vụ đã mua của công trình, tách riêng với bảo hành gốc */
  purchasedPackages?: PackageSubscriptionView[] | null
}

/** POST …/visits/{visitId}/entitlement-evaluation: kết quả xét lại từng hạng mục chưa quyết định */
export type ItemEntitlementOutcomeView = {
  itemId: string
  outcome: string
  coverage: string | null
  explanation: string
  reasons: string[]
  missingInformation: string[]
}

/**
 * POST …/visits/{visitId}/items/{itemId}/facts: một dữ kiện kiểm tra cho loại bảo hành đang xét. CONDITIONS (SATISFIED | NOT_SATISFIED),
 * EXCLUSIONS (NOT_APPLICABLE | APPLIES), EVIDENCE (SUFFICIENT | INSUFFICIENT, SUFFICIENT cần `evidenceIds`); đổi mới miễn phí:
 * DEFECT_CAUSE (PRODUCT_DEFECT cần `evidenceIds` | NOT_PRODUCT_DEFECT), REPLACE_CONDITIONS, REPLACE_EXCLUSIONS
 */
export type PolicyFactRequest = {
  warrantyType: string
  fact: string
  outcome: string
  evidenceIds: string[]
  reason: string
  expectedRevision: number
}

export type RepairWarrantyView = {
  itemId: string
  assetId: string | null
  faultCode: string | null
  description: string
  completedScope: string | null
  months: number | null
  startsAt: string | null
  endsAt: string | null
  policy: ContractWarrantyItemView | null
}

/** Một sản phẩm / khoản kỹ thuật viên tự ghi của một dòng báo giá sửa chữa, chụp lúc gửi */
export type ServiceQuotationComponent = {
  productId: string | null
  name: string
  unit: string
  unitPrice: number
  quantity: number
  amount: number
  /** PARTS | LABOR | TRANSPORT */
  kind: string
  /** CATALOG | CUSTOM */
  source?: string
}

export type ServiceQuotationLine = {
  itemId: string | null
  description: string
  partsAmount: number
  laborAmount: number
  transportAmount?: number | null
  coveredRemedies?: string[] | null
  chargeableRemedies?: string[] | null
  components?: ServiceQuotationComponent[]
}

/** Báo giá sửa chữa trong yêu cầu. ISSUED | ACCEPTED | PAID | REJECTED | SUPERSEDED | EXPIRED | CANCELLED */
export type ServiceQuotationView = {
  quotationId: string
  version: number
  isSupplementary: boolean
  status: string
  lines: ServiceQuotationLine[]
  partsAmount: number
  laborAmount: number
  transportAmount?: number | null
  totalAmount: number
  disasterSupportAmount: number
  customerAmount: number
  note: string | null
  issuedAt: string
  expiresAt: string
}

/** Thanh toán một báo giá sửa chữa tại công trình */
export type ServiceQuotationPaymentView = {
  quotationId: string
  version: number
  quotationStatus: string
  customerAmount: number
  nothingToPay: boolean
  current: (PaymentAttemptView & CashConfirmationFields) | null
}

/** Hồ sơ hỗ trợ thiên tai của một yêu cầu */
export type DisasterClaimView = {
  claimId: string
  disasterType: string
  incidentOccurredAt: string
  status: string
  decisionReason: string | null
  coveragePercent: number
  perIncidentLimit: number
  supportReserved: number
  supportConsumed: number
}

/** Chẩn đoán lại một hạng mục quản lý trả về */
export type DiagnosisCorrectionRequest = {
  faultCode: string | null
  unresolved: boolean
  observedCondition: string | null
  cause: string | null
  diagnosis: string | null
  repairMethod: string | null
}
