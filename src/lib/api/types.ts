import type { DisasterClaimView, ServiceQuotationView } from '@/lib/api/businessV3'

export type UserRole = 'customer' | 'technician' | 'sales' | 'manager' | 'admin'

export type AuthTokens = {
  userId?: string
  accessToken?: string | null
  accessTokenExpiresAt?: string
  refreshToken?: string | null
  refreshTokenExpiresAt?: string
  tokenType?: string | null
}

export type ApiEnvelope<T> = {
  isSuccess?: boolean
  traceId?: string | null
  data?: T
  error?: { code?: string | null; message?: string | null; details?: unknown } | null
}

export type CustomerAppointment = {
  appointmentId: string
  startsAt: string
  endsAt: string
  status: string
  /** Trạng thái khách thấy: WAITING_FOR_TECHNICIAN, NEEDS_STAFF, CONFIRMED, COMPLETED, CANCELLED */
  acceptanceStatus: string
  technicianAssigned: boolean
  assignedTechnicianName: string | null
  customerNote: string | null
  bookedAt: string
  canCustomerChange: boolean
}

export type CustomerRequest = {
  surveyRequestId: string
  preSurveyId: string
  propertySiteId: string
  propertyName: string
  /** PENDING, SCHEDULED, COMPLETED, CANCELLED (khách rút), CLOSED (kinh doanh đóng) */
  status: string
  submittedAt: string
  scheduledAt: string | null
  appointment: CustomerAppointment | null
}

export type CustomerRequestDetail = {
  request: CustomerRequest
  history: {
    appointmentId: string
    startsAt: string
    endsAt: string
    status: string
    bookedAt: string
  }[]
  /** Kết quả khảo sát tại chỗ cho khách; null khi chưa khảo sát xong */
  surveyResult?: CustomerSurveyResult | null
}

/** `explanation` là lý do kỹ thuật viên ghi (chỉ khi không đủ điều kiện); `failedCriteria` là các tiêu chí chưa đạt */
export type CustomerSurveyResult = {
  result: string
  resultLabel: string
  failedCriteria: { criterion: string; label: string }[]
  explanation: string | null
  completedAt: string
  version: number
}

export type SurveySlot = {
  startsAt: string
  endsAt: string
  startsAtUtc: string
  endsAtUtc: string
  canBook: boolean
  capacityStatus: string
  knownAvailableTechnicians: number
  status: string
}

export type ZoneView = { zoneId: string; code: string; name: string }

export type SurveySlots = {
  date: string
  timeZone: string
  appointmentDurationMinutes: number
  zone: ZoneView | null
  slots: SurveySlot[]
  note: string | null
  /** COVERED, hoặc lý do ngày đó không có giờ để đặt */
  coverageStatus: string
  dispatchAvailable: boolean
}

/** Việc đã xác nhận: tự nhận hoặc được phân công */
export type TechnicianAppointment = {
  appointmentId: string
  appointmentType: string
  startsAt: string
  endsAt: string
  status: string
  /** SELF_ACCEPTED hoặc do kinh doanh / quản lý phân công */
  assignmentSource: string | null
  propertyName: string
  province: string
  district: string | null
  assignedAt: string | null
  surveyRequestId: string | null
  ward: string | null
  communeName: string | null
  /** Đã qua giờ kết thúc mà chưa khảo sát xong */
  isOverdue: boolean
}

/** Lịch đang chờ người nhận trong khu vực; địa chỉ cụ thể và liên hệ của khách chỉ có sau khi nhận */
export type OpenAppointment = {
  appointmentId: string
  surveyRequestId: string
  startsAt: string
  endsAt: string
  status: string
  acceptanceDeadlineAt: string | null
  /** Gửi lại làm expectedRevision khi nhận việc */
  revision: number
  zone: ZoneView | null
  propertyName: string
  province: string
  district: string | null
  ward: string | null
  installationSurfaceType: string | null
  totalAreaM2: number | null
  usableAreaM2: number | null
  /** Chỉ để gợi ý, lúc nhận việc backend kiểm tra lại */
  canAccept: boolean
  reason: string | null
  requiresHoldRehoming: boolean
}

export type AcceptResult = { appointmentId: string; appointmentStatus: string; changed: boolean; revision: number }

export type ReleaseResult = { appointmentId: string; appointmentStatus: string; hasNewHolder: boolean; message: string }

export type TechnicianJob = {
  appointmentId: string
  appointmentType: string
  startsAt: string
  endsAt: string
  status: string
  assignmentSource: string | null
  assignedAt: string | null
  acceptedAt: string | null
  customerNote: string | null
  surveyRequestId: string
  revision: number
  customer: { fullName: string; phone: string | null; email: string | null }
  property: {
    propertySiteId: string
    name: string
    province: string
    district: string | null
    ward: string | null
    streetLine: string | null
    latitude: number | null
    longitude: number | null
    installationSurfaceType: string | null
    surfaceMaterial: string | null
  }
  preSurvey: {
    preSurveyId: string
    totalAreaM2: number | null
    usableAreaM2: number | null
    surfaceLengthM: number | null
    surfaceWidthM: number | null
    surfaceTiltDegree: number | null
    surfaceAzimuthDegree: number | null
    hasObstruction: boolean | null
    obstacleCount: number
  }
  isOverdue: boolean
}

export type ScheduleAppointment = {
  appointmentId: string
  appointmentType: string
  startsAt: string
  endsAt: string
  status: string
  isCapacityHold: boolean
  propertyName: string
  /** Lịch trước kết thúc cộng khoảng nghỉ vẫn muộn hơn giờ bắt đầu lịch này */
  potentialConflict: boolean
}

export type TechnicianSchedule = {
  technicianUserId: string
  date: string
  timeZone: string
  appointmentCount: number
  /** Khoảng nghỉ cố định giữa hai lịch, tính bằng phút */
  bufferBetweenAppointmentsMinutes: number
  conflictCount: number
  appointments: ScheduleAppointment[]
  note: string
}

export type Product = {
  id?: string
  sku?: string | null
  productType?: string | null
  category?: string | null
  name?: string | null
  brand?: string | null
  model?: string | null
  unit?: string | null
  unitPrice?: number
  currency?: string | null
  ratedPowerW?: number | null
  widthMm?: number | null
  heightMm?: number | null
  warrantyMonth?: number | null
  /** Thông số tự do; inverter có ratedAcPowerW, maxDcInputPowerW, maxDcVoltageV, mpptCount, efficiencyPercent, phase */
  spec?: unknown
  status?: string | null
  /** Cũ: link ảnh chính, giữ cho dữ liệu chưa có `images` */
  imageUrl?: string | null
  images?: ProductImage[] | null
}

export type ProductImage = {
  id?: string
  url?: string | null
  altText?: string | null
  sortOrder?: number
  isPrimary?: boolean
}

export type ProductPage = {
  items?: Product[] | null
  page?: number
  pageSize?: number
  totalItems?: number
  totalPages?: number
}

export type AssessmentObstacle = {
  name: string
  xM: number
  yM: number
  widthM: number
  lengthM: number
  heightM: number | null
}

export type AssessmentSurface = {
  preSurveyId: string
  status: string
  revision: number
  geometryVersion: number
  surfaceDefined: boolean
  surfaceLengthM: number | null
  surfaceWidthM: number | null
  surfaceTiltDegree: number | null
  surfaceAzimuthDegree: number | null
  obstacles: AssessmentObstacle[]
  declared: {
    totalAreaM2: number | null
    usableAreaM2: number | null
    hasObstruction: boolean | null
    note: string
  }
  latitude: number | null
  longitude: number | null
  selectedSimulationId: string | null
}

/** Một phường, xã hoặc đặc khu đang hiệu lực (GET /api/administrative-units/communes) */
export type Commune = {
  /** 5 chữ số, giữ số 0 ở đầu */
  code: string
  name: string
  unitType: string
  provinceCode: string
}

export type AssessmentDraft = {
  propertySiteId: string
  preSurveyId?: string
  revision?: number
  site: {
    name: string
    ward: string
    /** Bản nháp lưu trước khi có danh mục phường thì không có mã */
    communeCode?: string
    streetLine: string
    installationSurfaceType: number
    surfaceMaterial: string
  }
}

export type PreferredWindow = { startsAt: string; endsAt: string }

/** Đề xuất giờ khảo sát Smart Solar gửi khi khu vực chưa có kỹ thuật viên nhận lịch */
export type CustomerProposal = {
  proposalId: string
  startsAt: string
  endsAt: string
  technicianName: string
  /** PROPOSED | ACCEPTED | DECLINED | EXPIRED | WITHDRAWN | FAILED */
  status: string
  expiresAt: string
  respondedAt: string | null
  /** Gửi lại làm expectedRevision khi trả lời */
  revision: number
}

/** Yêu cầu nhờ Smart Solar xếp kỹ thuật viên. `status`: OPEN | PROPOSAL_PENDING | ASSIGNED | UNSERVICEABLE | CLOSED */
export type CustomerDispatch = {
  dispatchRequestId: string
  surveyRequestId: string
  status: string
  reason: string
  createdAt: string
  /** Hạn nhân viên phản hồi */
  reviewDueAt: string
  customerNote: string | null
  preferredWindows: PreferredWindow[]
  liveProposal: CustomerProposal | null
  latestProposal: CustomerProposal | null
  /** ASSIGNED | UNSERVICEABLE | CLOSED_BY_STAFF | CANCELLED_BY_CUSTOMER */
  resolution: string | null
  resolutionReason: string | null
  resolvedAt: string | null
  appointmentId: string | null
  revision: number
  created: boolean
}

/** Địa điểm của khách (GET /customers/me/sites) */
export type CustomerSite = {
  siteId: string
  name: string
  province: string | null
  district: string | null
  ward: string | null
  streetLine: string | null
  provinceCode: string | null
  communeCode: string | null
  communeName: string | null
  latitude: number | null
  longitude: number | null
  /** Tên enum in hoa: ROOFTOP, GROUND... Địa điểm khai không chọn mặt lắp thì null */
  installationSurfaceType: string | null
  surfaceMaterial: string | null
  preSurveyCount: number
}

/** Bản đánh giá của khách (GET /customers/me/pre-surveys). `status`: DRAFT | SUBMITTED */
export type CustomerDraftItem = {
  preSurveyId: string
  propertySiteId: string
  siteName: string
  status: string
  revision: number
  totalAreaM2: number | null
  usableAreaM2: number | null
  selectedSimulationId: string | null
  surveyRequestId: string | null
  createdAt: string
  updatedAt: string
}

export type ListPage<T> = { items: T[]; page: number; pageSize: number; totalItems: number; totalPages: number }

/**
 * Thiết bị đã lắp ở công trình. `assetType`: PANEL | INVERTER | BATTERY | METER | OTHER. Một dòng là một thiết bị có số seri,
 * hoặc một lô ghi theo số lượng (`serialNumber` null, `quantity` là số thiết bị)
 */
export type ProjectAsset = {
  assetType: string
  manufacturer: string
  model: string
  serialNumber: string | null
  quantity: number
  positionCode: string | null
  warrantyMonths: number | null
  /** Chỉ có trong biên bản bàn giao */
  warrantyEndsOn?: string | null
}

/** Ảnh thi công trong view công trình, chỉ có mã; xem ảnh thì xin link ký sẵn theo evidenceId */
export type ProjectEvidence = {
  evidenceId: string
  round: number
  caption: string | null
  addedAt: string
}

/** Một lần nghiệm thu. decision: PENDING, ACCEPTED, REWORK_REQUESTED. decidedBy: CUSTOMER, STAFF hoặc null khi còn chờ */
export type ProjectAcceptance = {
  round: number
  requestedAt: string
  completionReport: string
  decision: string
  decidedAt: string | null
  reason: string | null
  decidedBy?: string | null
}

/**
 * Công trình lắp đặt của khách (GET /customers/me/installation-projects và .../{projectId}, cùng một view
 * InstallationCustomerView). Khách không thấy tên, địa chỉ công trình
 */
export type CustomerProject = {
  projectId: string
  contractId: string
  status: string
  scheduledStartsAt: string | null
  scheduledEndsAt: string | null
  technicianName: string | null
  startedAt?: string | null
  acceptanceRequestedAt?: string | null
  completedAt: string | null
  handoverAt: string | null
  cancelledAt: string | null
  /** Lượt báo hoàn thành hiện tại; backend cũ không gửi */
  currentRound?: number
  /** Gửi làm `expectedRevision` khi nghiệm thu; backend cũ không gửi */
  revision?: number
  assets: ProjectAsset[]
  evidence?: ProjectEvidence[]
  acceptances?: ProjectAcceptance[]
  /** So thiết bị đã lắp với hợp đồng đã ký; CONTRACT_MISMATCH: đang lắp khác hợp đồng, Smart Solar sẽ lắp đúng thiết bị đã ký */
  equipment?: { status: string } | null
}

/** POST …/installation-projects/{id}/acceptance. Yêu cầu sửa lại thì `reason` bắt buộc (≤ 2000 ký tự) */
export type CustomerAcceptanceRequest = {
  decision: 'ACCEPT' | 'REQUEST_REWORK'
  reason: string | null
  expectedRevision: number | null
}

/** Biên bản bàn giao, có hạn bảo hành từng thiết bị (chỉ công trình đã bàn giao) */
export type ProjectHandover = {
  projectId: string
  handoverAt: string
  technicianName: string | null
  assets: ProjectAsset[]
}

// ---------- Giám sát điện năng IoT ----------
// Viết tay theo record C# của backend 7d27054 (Modules.IotMonitoring.IotViews, Installations.EnergyMonitoringView). Thời gian là
// chuỗi ISO-8601 có múi giờ. Không có view nào ở phía khách chứa khoá thiết bị

/** Tính lúc đọc: DISABLED > UNASSIGNED > NO_DATA > ONLINE / OFFLINE. UNASSIGNED không xảy ra ở phía khách */
export type IotConnectionStatus = 'ONLINE' | 'OFFLINE' | 'NO_DATA' | 'UNASSIGNED' | 'DISABLED' | (string & {})

/** Thiết bị đang gắn với công trình (GET …/energy-monitoring/device) */
export type IotProjectDevice = {
  bindingId: string
  /** Mã firmware, vd. ESP32-001 */
  deviceId: string
  displayName: string
  sensorModel: string | null
  maxCurrentAmps: number
  /** ACTIVE | DISABLED */
  deviceStatus: string
  connectionStatus: IotConnectionStatus
  boundAt: string
  lastReadingAt: string | null
  offlineAfterSeconds: number
  expectedReportIntervalSeconds: number
}

/** `currentAmps` giữ nguyên dấu như cảm biến đo (âm khi kẹp ngược chiều). `receivedAt` là giờ server nhận */
export type IotReading = {
  readingId: string
  deviceId: string
  receivedAt: string
  currentAmps: number
}

/** `reading` null khi chưa có số đo, và luôn null khi thiết bị DISABLED */
export type IotLatestReading = {
  connectionStatus: IotConnectionStatus
  reading: IotReading | null
}

/** Mới nhất trước. `nextBefore` là mốc thời gian (không phải số trang): gửi lại làm `before` để lấy trang cũ hơn */
export type IotReadingHistory = {
  items: IotReading[]
  limit: number
  hasMore: boolean
  nextBefore: string | null
  from: string | null
  to: string | null
}

/** MEASURED: phần cứng đo được; NOT_AVAILABLE: không đo, `value` luôn null (không bao giờ là 0) */
export type IotMeasuredQuantity = {
  status: 'MEASURED' | 'NOT_AVAILABLE' | (string & {})
  value: number | null
  unit: string
}

/** Khối `measured`: bản phần cứng V1 chỉ đo dòng điện (A); công suất, điện năng, mua / bán điện luôn NOT_AVAILABLE */
export type IotMeasuredMonitoring = {
  source: string
  device: IotProjectDevice
  latest: IotReading | null
  currentAmps: IotMeasuredQuantity
  powerWatts: IotMeasuredQuantity
  energyProducedKwh: IotMeasuredQuantity
  energyImportedKwh: IotMeasuredQuantity
  energyExportedKwh: IotMeasuredQuantity
  /** Câu tiếng Anh của backend: không hiện nguyên văn */
  notice: string
}

/**
 * Sản lượng của công trình (GET …/energy-monitoring). Hai nguồn tách hẳn: `simulated` là sản lượng dự kiến theo mô phỏng khách đã
 * chọn (không bao giờ là số đo), `measured` là số đo của thiết bị đang gắn (null khi công trình không có thiết bị).
 * `measuredDataAvailable` chỉ true khi thiết bị đang gắn đã có số đo và không bị khoá
 */
export type EnergyMonitoring = {
  projectId: string
  projectStatus?: string
  measuredDataAvailable: boolean
  /** MEASURED_DATA_AVAILABLE | NO_MEASURED_DATA | SIMULATION_UNAVAILABLE */
  status?: string
  simulated: {
    panelCount: number | null
    installedCapacityKwp: number | null
    annualEnergyKwh: number | null
  } | null
  /** IOT_DEVICE khi có thiết bị đang gắn */
  measuredDataSource?: string | null
  measured?: IotMeasuredMonitoring | null
}

// ---------- Khảo sát tại công trình (kỹ thuật viên) ----------
// Chép từ types/req/technicianOnSiteSurveyReq.ts và types/res/technicianOnSiteSurveyRes.ts của web

export type OnSiteSurveyObstacleRequest = {
  kind?: string | null
  description?: string | null
  heightM?: number | null
  areaM2?: number | null
}

export type BillOfMaterialsRequest = {
  materials?: { productId: string; quantity: number }[] | null
  serviceItems?: { productId: string; quantity: number }[] | null
  installationNotes?: string | null
}

/** Thân PUT …/onsite-survey; cũng là `changes` của một lần bổ sung (ô null giữ nguyên) */
export type OnSiteSurveyRequest = {
  /** null khi chưa có biên bản trên hệ thống */
  revision?: number | null
  roofType?: string | null
  roofMaterial?: string | null
  roofLengthM?: number | null
  roofWidthM?: number | null
  usableAreaM2?: number | null
  tiltDegree?: number | null
  azimuthDegree?: number | null
  roofCondition?: string | null
  electricalCabinetNotes?: string | null
  electricalConnectionNotes?: string | null
  /** Không gửi: backend tự kết luận từ ba tiêu chí (gửi khác kết quả đó thì 400) */
  installationFeasibility?: string | null
  structuralSuitability?: string | null
  structuralAssessmentNotes?: string | null
  electricalSuitability?: string | null
  safetyRequirements?: string | null
  feasibilityReasons?: string | null
  proposedInverterLocation?: string | null
  proposedPanelLayoutNotes?: string | null
  measuredLatitude?: number | null
  measuredLongitude?: number | null
  notes?: string | null
  obstacles?: OnSiteSurveyObstacleRequest[] | null
  billOfMaterials?: BillOfMaterialsRequest
  /** SUITABLE | NOT_SUITABLE: đánh giá PCCC của kỹ thuật viên, không phải giấy phép */
  fireSafetySuitability?: string | null
}

export type OnSiteSurveyAttachmentRequest = { fileId: string; category: string; caption?: string | null }

export type OnSiteSurveyAmendmentRequest = {
  revision: number
  reason: string
  changes: OnSiteSurveyRequest
  additionalFileIds?: string[] | null
}

export type OnSiteSurveyBillOfMaterials = {
  materials: { productId: string; quantity: number }[] | null
  serviceItems: { productId: string; quantity: number }[] | null
  installationNotes: string | null
}

export type OnSiteSurveyObstacleView = {
  /** CHIMNEY | WATER_TANK | SKYLIGHT | ANTENNA | VENT | TREE_SHADE | BUILDING_SHADE | OTHER */
  kind: string
  description: string | null
  heightM: number | null
  areaM2: number | null
}

export type OnSiteSurveyData = {
  roofType: string | null
  roofMaterial: string | null
  roofLengthM: number | null
  roofWidthM: number | null
  usableAreaM2: number | null
  tiltDegree: number | null
  azimuthDegree: number | null
  /** GOOD | FAIR | POOR */
  roofCondition: string | null
  electricalCabinetNotes: string | null
  electricalConnectionNotes: string | null
  /** FEASIBLE | NOT_FEASIBLE, backend tự suy ra. FEASIBLE_WITH_CONDITIONS chỉ còn ở biên bản cũ và không được coi là lắp được */
  installationFeasibility: string | null
  /** SUITABLE | NOT_SUITABLE (SUITABLE_WITH_CONDITIONS ở biên bản cũ); biên bản trước V3 không có các ô này */
  structuralSuitability?: string | null
  structuralAssessmentNotes?: string | null
  electricalSuitability?: string | null
  safetyRequirements?: string | null
  feasibilityReasons?: string | null
  proposedInverterLocation: string | null
  proposedPanelLayoutNotes: string | null
  measuredLatitude: number | null
  measuredLongitude: number | null
  notes: string | null
  obstacles: OnSiteSurveyObstacleView[] | null
  billOfMaterials: OnSiteSurveyBillOfMaterials | null
  fireSafetySuitability?: string | null
}

export type OnSiteSurveyAttachmentView = {
  attachmentId: string
  fileId: string
  /** ROOF | ELECTRICAL | OBSTACLE | SITE | DOCUMENT */
  category: string
  caption: string | null
  addedAt: string
  /** Có khi tệp được gắn qua một lần bổ sung sau khi đã hoàn thành */
  amendmentId: string | null
}

export type OnSiteSurveyAmendmentView = {
  amendmentNumber: number
  authorUserId: string
  reason: string
  /** { tênTrường: { old, new } } */
  changes: unknown
  createdAt: string
}

/** GET/PUT …/onsite-survey, start, attachments, complete, amendments đều trả bản này */
export type OnSiteSurveyView = {
  reportId: string
  surveyRequestId: string
  appointmentId: string
  technicianUserId: string
  /** DRAFT | IN_PROGRESS | COMPLETED */
  status: string
  /** 0 khi chưa hoàn thành, 1 khi hoàn thành, tăng mỗi lần bổ sung */
  version: number
  /** Gửi làm `revision` khi lưu / hoàn thành */
  revision: number
  startedAt: string | null
  completedAt: string | null
  data: OnSiteSurveyData
  obstacles: OnSiteSurveyObstacleView[]
  attachments: OnSiteSurveyAttachmentView[]
  amendments: OnSiteSurveyAmendmentView[]
  updatedAt: string
}

/** Sản lượng ước tính khách chọn lúc đánh giá (`estimatedProduction` của hợp đồng); mô phỏng, không phải số đo thực tế */
export type PreSurveyEstimate = {
  source: string
  selectedAt: string
  energyStatus: string | null
  mountingType: string | null
  productName: string | null
  estimatedPanelCount: number
  estimatedCapacityKwp: number
  estimatedAnnualEnergyKwh: number | null
  estimatedSpecificYieldKwhPerKwpYear: number | null
  panelTiltDegree: number | null
  panelAzimuthDegree: number | null
}

export type OnSiteSurveyAttachmentUrlView = {
  id: string
  url: string
  expiresAt: string
  /** inline | attachment */
  disposition: string
  contentType: string
  fileName: string
}

// ---------- Tệp (Modules.Files) ----------

export type PresignedUploadRequest = { purpose: string; fileName: string; contentType: string; sizeBytes: number }

export type RegisterFileRequest = {
  purpose: string
  bucket: string
  objectKey: string
  fileName: string
  contentType: string
  sizeBytes: number
  checksumSha256: string | null
}

/** Link PUT ký sẵn. Ai giữ link cũng tải được nên không lưu, không ghi log */
export type UploadUrlView = {
  uploadUrl: string
  /** Luôn "PUT" */
  method: string
  bucket: string
  objectKey: string
  /** Header phải gửi kèm PUT: Content-Type đã được ký vào link */
  headers: Record<string, string>
  expiresAt: string
}

export type FileView = {
  fileId: string
  purpose: string
  bucket: string
  objectKey: string
  originalFileName: string
  /** PENDING_VERIFICATION | VERIFIED | REJECTED */
  status: string
  /** Câu tiếng Anh của backend khi REJECTED */
  rejectionReason: string | null
  contentType: string | null
  sizeBytes: number | null
  checksumSha256: string | null
  objectVersionId: string | null
  verifiedAt: string | null
  createdAt: string
}

/** Thông báo của khách, mới nhất trước (tối đa 100); `readAt` null là chưa đọc */
export type CustomerNotification = {
  notificationId: string
  type: string
  message: string
  requestId: string | null
  subscriptionId: string | null
  createdAt: string
  readAt: string | null
}

export type SignedFileUrl = { url: string; expiresAt: string; contentType: string; fileName: string }

export type UploadTarget = {
  method: string
  uploadUrl: string
  headers: Record<string, string> | null
  bucket: string
  objectKey: string
}

export type StoredFile = {
  fileId: string
  /** PENDING_VERIFICATION | VERIFIED | REJECTED */
  status: string
  rejectionReason: string | null
}

/** Một sản phẩm của báo giá đã ký so với thực tế. EQUIPMENT: thiết bị đã lắp; MATERIAL: vật tư đã dùng (null là chưa ghi) */
export type ContractedItem = {
  productId: string
  sku?: string | null
  name: string
  brand: string | null
  model: string | null
  productType: string
  /** Loại thiết bị khi ghi sản phẩm này: PANEL | INVERTER | BATTERY | METER | OTHER */
  assetType?: string
  unit: string
  contractedQuantity: number
  /** Số thiết bị đã ghi của sản phẩm này (lô tính đủ số lượng) */
  installedQuantity?: number
  /** Thiết bị: max(0, hợp đồng − đã ghi) */
  remainingQuantity?: number
  /** Bảo hành theo danh mục mà lần ghi mới sẽ chép */
  warrantyMonths?: number | null
  /** false: sản phẩm đã bị xoá khỏi danh mục, không ghi mới được */
  inCatalog?: boolean
  /** Ghi mới được sản phẩm này; không thì xem `registrationLimitation` */
  registrable?: boolean
  /** PRODUCT_NOT_IN_CATALOG | FRACTIONAL_QUANTITY | RECORDED_AS_MATERIAL */
  registrationLimitation?: string | null
  /** EQUIPMENT | MATERIAL */
  trackingKind: string
  actualQuantity: number | null
  quantityDifference: number | null
  /** Tên giữ để tương thích (backend 9b9a1c5 không còn duyệt đổi thiết bị): lệch hợp đồng thì chặn báo hoàn thành. Đúng với tấm pin,
   * inverter, pin lưu trữ, đồng hồ điện */
  approvalRelevant: boolean
  materialUsageId: string | null
}

/** GET .../contracted-equipment và kết quả của lệnh ghi vật tư. `modifyBlockedReason`: mã lỗi một lệnh ghi sẽ nhận lúc này */
export type ContractedEquipment = {
  projectId: string
  contractNumber: string
  quoteNumber: string
  quotationVersion: number
  revision: number
  canModifyAssets: boolean
  modifyBlockedReason: string | null
  items: ContractedItem[]
  uncontracted: {
    productId: string | null
    assetType: string
    manufacturer: string
    model: string
    installedQuantity: number
    assetIds: string[]
  }[]
  excludedLines: { lineNumber: number; name: string; unit: string; quantity: number; reason: string }[]
  uncontractedMaterials?:
    { materialUsageId: string; productId: string; name: string; unit: string; actualQuantity: number }[] | null
}

/** Công trình lắp đặt theo góc nhìn kỹ thuật viên phụ trách; mọi thao tác trả lại bản mới */
/** Điều kiện bắt đầu thi công (StartConditionsView). `blockedReason` là mã lỗi nút bắt đầu sẽ trả, null là bắt đầu được */
export type StartConditions = {
  /** Hợp đồng đã ký đủ và đã thanh toán đặt cọc */
  contractReady: boolean
  /** Khảo sát kết luận Lắp được */
  surveyFeasible: boolean
  blockedReason: string | null
}

export type InstallationProject = {
  projectId: string
  /** SCHEDULED | IN_PROGRESS | PENDING_CUSTOMER_ACCEPTANCE | REWORK_REQUIRED | COMPLETED | CANCELLED ... */
  status: string
  /** PENDING | ACCEPTED | DECLINED | REPLACED | COMPLETED | CANCELLED */
  myAssignmentStatus: string
  startsAt: string
  endsAt: string
  zoneName: string | null
  /** null sau khi từ chối */
  site: {
    propertyName: string
    province: string
    district: string | null
    ward: string | null
    streetLine: string | null
    customerName: string
    customerPhone: string | null
  } | null
  startedAt: string | null
  acceptanceRequestedAt: string | null
  completedAt: string | null
  /** Khách / quản lý yêu cầu sửa lại thì sang lượt mới và cần ảnh mới */
  currentRound: number
  revision: number
  canStart: boolean
  startBlockedReason: string | null
  /** Hai điều kiện bắt đầu thi công; backend cũ không gửi */
  startConditions?: StartConditions | null
  evidence: { evidenceId: string; fileId: string; round: number; caption: string | null; addedAt: string }[]
  /** Một dòng là một thiết bị có serial (`quantity` 1) hoặc một lô đếm số (`serialNumber` null) */
  assets: (ProjectAsset & { assetId: string; productId: string | null; registeredAt?: string | null })[]
  acceptances: {
    round: number
    requestedAt: string
    completionReport: string
    /** PENDING | ACCEPTED | REWORK_REQUESTED */
    decision: string
    decidedAt: string | null
    reason: string | null
    decidedBy: string | null
  }[]
  equipment?: {
    /**
     * MATCHES | NOT_COMPARABLE | CONTRACT_MISMATCH (đang lắp khác hợp đồng: phải lắp đúng thiết bị đã ký) | SUBSTITUTION_APPROVED (chỉ là lịch
     * sử của công trình đã bàn giao) | NOT_CHECKED_AT_HANDOVER
     */
    status: string
    differences: {
      productId: string
      productType: string
      name: string | null
      contractedQuantity: number
      installedQuantity: number
    }[]
  } | null
  requiresPanelAndInverterAssets?: boolean
  /** Lúc gửi báo cáo hoàn thành của lượt hiện tại */
  workReportedAt?: string | null
  /** Đang sửa lại mà quản lý chưa xếp lịch sửa: chưa ghi, sửa được */
  reworkScheduleRequired?: boolean
}

// ---------- Báo giá lắp đặt của kỹ thuật viên (Modules.Quotations) ----------
// Như types/res/quotationsRes.ts của web. Tiền là VND nguyên, backend tính mọi tổng; kỹ thuật viên chỉ chọn sản phẩm và số lượng

/**
 * DRAFT: giỏ nháp; ISSUED: đã chốt giá, chờ khách quyết định tại công trình; ACCEPTED: khách đồng ý (đã lập hợp đồng 30/70);
 * REVISION_REQUESTED: khách muốn sửa; SUPERSEDED: đã có bản mới; REJECTED, CANCELLED: đã đóng
 */
export type QuotationStatus =
  'DRAFT' | 'ISSUED' | 'ACCEPTED' | 'REVISION_REQUESTED' | 'SUPERSEDED' | 'REJECTED' | 'CANCELLED' | (string & {})

/** Một dòng hàng chọn từ danh mục. Giỏ của kỹ thuật viên ghi mã loại sản phẩm ("SOLAR_PANEL") vào `description` */
export type QuotationLineView = {
  lineId: string
  lineNumber: number
  productId: string | null
  sku: string | null
  name: string
  brand: string | null
  model: string | null
  unit: string
  quantity: number
  unitPrice: number
  catalogUnitPrice: number | null
  lineTotal: number
  description: string | null
}

/** Gói dịch vụ đi kèm, tính theo tấm pin: `quantity` là số tấm pin, `totalAmount` do backend tính, không cộng thuế báo giá */
export type QuotationServicePackageView = {
  packageId: string
  /** MAINTENANCE | DISASTER_PROTECTION */
  kind: string
  packageName: string
  description: string | null
  imageUrl: string | null
  pricingUnit: string
  unitPrice: number
  quantity: number
  totalAmount: number
  durationMonths: number
  visitMonths: number[]
  coveredDisasterTypes: string[]
  coveragePercent: number | null
  perIncidentLimit: number | null
  termLimit: number | null
}

/** GET /technician/survey-requests/{id}/quotations, /technician/quotations/{id} và mọi lệnh ghi giỏ báo giá đều trả bản này */
export type QuotationView = {
  quotationId: string
  /** "QT-20261022-ABC234", giữ nguyên qua các bản sửa */
  quoteNumber: string
  surveyRequestId: string
  version: number
  previousQuotationId: string | null
  status: QuotationStatus
  currency: string
  lines: QuotationLineView[]
  equipmentSubtotal: number
  laborCost: number
  transportCost: number
  otherServiceCost: number
  subtotal: number
  discountAmount: number
  taxRatePercent: number
  taxAmount: number
  totalAmount: number
  validUntil: string | null
  isExpired: boolean
  /** ISSUED, chưa hết hạn và biên bản khảo sát chưa đổi sau khi lập: ghi được "khách đồng ý" */
  canAccept: boolean
  terms: string | null
  notes: string | null
  issuedAt: string | null
  acceptedAt: string | null
  /** Khách muốn sửa gì (ghi lúc chọn "Khách muốn sửa") */
  revisionReason: string | null
  /** Gửi làm `revision` khi sửa giỏ nháp / chốt / ghi quyết định */
  revision: number
  /** TECHNICIAN: kỹ thuật viên lập. SALES / AUTOMATIC là báo giá cũ, chỉ xem */
  origin: string
  /** Biên bản khảo sát được bổ sung sau khi lập bản này: không đồng ý được, phải lập bản sửa */
  surveyChanged: boolean
  /** Lúc khách không đồng ý (REJECTED) hoặc bị đóng (CANCELLED) */
  closedAt: string | null
  /** Ghi tại công trình thì bắt đầu bằng "DECLINED_ON_SITE: " rồi tới điều khách nói */
  closeReason: string | null
  /** Hợp đồng 30/70 lập lúc ghi khách đồng ý */
  contractId?: string | null
  /** Chi phí lắp đặt (dòng hàng + thuế báo giá); máy chủ cũ không trả các trường gói dưới đây */
  installationTotal?: number | null
  /** Số tấm pin nguyên của các dòng SOLAR_PANEL; null khi không có tấm pin hoặc tổng lẻ */
  panelQuantity?: number | null
  servicePackages?: QuotationServicePackageView[] | null
  maintenancePackagesTotal?: number
  disasterPackagesTotal?: number
  servicePackagesTotal?: number
  /** Số trình bày cho khách và là tổng hợp đồng: chi phí lắp đặt + gói dịch vụ */
  grandTotal?: number | null
}

/** Một gói dịch vụ trong danh mục (gói bảo vệ thiên tai, gói bảo trì) */
export type ServicePackageView = {
  packageId: string
  kind: string
  name: string
  description: string | null
  /** Giá một tấm pin */
  price: number
  durationMonths: number
  visitMonths: number[]
  coveredDisasterTypes: string[]
  coveragePercent: number | null
  perIncidentLimit: number | null
  termLimit: number | null
  isActive: boolean
  pricingUnit?: string
}

/** Kỹ thuật viên ghi điều khách quyết định tại công trình. Không đồng ý / muốn sửa thì bắt buộc ghi chú */
export type OnSiteDecision = 'AGREED' | 'DECLINED' | 'REVISION_NEEDED'

// ---------- Thu từng khoản của hợp đồng 30/70 (Modules.CustomerContracts, Modules.Payments) ----------
// Như types/res/paymentPlanRes.ts của web. Khoản 1 là 30% (DEPOSIT), khoản 2 là 70% (BALANCE)

/** Một lần thanh toán: QR PayOS hoặc lựa chọn tiền mặt */
export type PaymentAttemptView = {
  paymentAttemptId: string
  contractId: string | null
  orderCode: number
  amount: number
  currency: string
  /** PENDING | PROCESSING | PAID | CANCELLED | EXPIRED | FAILED | REVIEW_REQUIRED | REFUND_REQUIRED */
  status: string
  checkoutUrl: string | null
  /** Chuỗi VietQR của PayOS (không phải ảnh) */
  qrCode: string | null
  /** Hạn của link PayOS; null với tiền mặt */
  expiresAt: string | null
  paidAt: string | null
  createdAt: string
  /** ONLINE | CASH */
  method: string
}

/** Một khoản chia cho chi phí lắp đặt và từng loại gói đi kèm; chỉ để đọc, số phải trả luôn là `amount` của khoản */
export type InstallmentAllocation = {
  sequence: number
  amount: number
  installation: number
  maintenancePackages: number
  disasterPackages: number
}

/** GET / POST …/installments/{sequence}/payment, …/cancel và …/cash/confirm (kỹ thuật viên hoặc khách) */
export type InstallmentPaymentView = {
  contractId: string
  contractNumber: string
  installmentId: string
  sequence: number
  /** DEPOSIT | BALANCE */
  kind: string
  amount: number
  currency: string
  /** PENDING | DUE | PAID | CANCELLED */
  installmentStatus: string
  dueAt: string | null
  overdue: boolean
  paidAt: string | null
  paidLate: boolean
  /** NOT_PAYABLE | AWAITING_PAYMENT | ONLINE_IN_PROGRESS | AWAITING_CASH_CONFIRMATION | PAID */
  paymentState: string
  /** Lần đã trả, không thì lần đang mở */
  current: (PaymentAttemptView & CashConfirmationFields) | null
  /** Mới nhất trước */
  attempts: PaymentAttemptView[]
  /** Tổng giá trị hợp đồng (lắp đặt + gói đi kèm) */
  contractTotal?: number
  allocation?: InstallmentAllocation | null
}

// ---------- Hợp đồng giấy đã ký (PaperSignatureHandlers) ----------

/** Một trang đã tải: tệp SIGNED_CONTRACT_PAGE đã xác minh. `replacedAt` có giá trị khi trang đã bị thay (lịch sử) */
export type SignedPageView = {
  pageNumber: number
  fileId: string
  sha256: string
  contentType: string
  uploadedByUserId: string
  uploadedAt: string
  replacedAt: string | null
}

/** Một lần tải các trang hợp đồng giấy. UPLOADING: đang tải; FINALIZED: đã chốt, khoá; SUPERSEDED: bị thay (lịch sử) */
export type SignatureSetView = {
  signatureSetId: string
  contractId: string
  version: number
  status: string
  expectedPageCount: number
  uploadedPageCount: number
  /** Trang 1..N chưa có tệp; rỗng khi đủ */
  missingPages: number[]
  /** YYYY-MM-DD */
  signedOn: string | null
  note: string | null
  createdAt: string
  finalizedAt: string | null
  revision: number
  pages: SignedPageView[]
}

/** Một khoản của kế hoạch 30/70 trong `paymentPlan.installments` */
export type PlanInstallmentView = {
  installmentId: string
  sequence: number
  /** DEPOSIT | BALANCE */
  kind: string
  percent: number
  amount: number
  /** PENDING | DUE | PAID | CANCELLED */
  status: string
  openedAt: string | null
  dueAt: string | null
  overdue: boolean
  paidAt: string | null
  paidAmount: number | null
  paidLate: boolean
  /** Lúc hệ thống đã báo khách khoản quá hạn (một lần); null là chưa báo. Không phải trạng thái thanh toán */
  overdueNotifiedAt?: string | null
}

/**
 * Kế hoạch 30/70 của hợp đồng. `stage` (Business V4): DRAFT_CREATED → SIGNED_AWAITING_DEPOSIT (hai bên đã ký, chưa đặt cọc) →
 * READY_FOR_INSTALLATION → BALANCE_DUE / BALANCE_OVERDUE → FULLY_PAID; DEPOSIT_VERIFIED là hợp đồng cũ đặt cọc trước khi ký.
 * Không tự suy ra đã trả từ trạng thái ký: đọc `depositPaid`, `readyForInstallation`, `fullyPaid` của backend
 */
export type ContractPaymentPlanView = {
  stage: string
  total: number
  paid?: number
  outstanding?: number
  depositPaid: boolean
  paperSigned: boolean
  readyForInstallation: boolean
  fullyPaid?: boolean
  overdue?: boolean
  nextDueAt?: string | null
  installments?: PlanInstallmentView[]
  /** Lần tải đang dùng (đang tải hoặc đã chốt) */
  signature: SignatureSetView | null
}

/** Phần của hợp đồng mà app cần (GET /contracts/{id}, GET /customers/me/contracts/{id}); `paymentPlan` null là hợp đồng cũ trả 100% */
export type ContractView = {
  contractId: string
  contractNumber: string
  version: number
  /** DRAFT | AWAITING_SIGNATURE (hợp đồng cũ đặt cọc trước) | SIGNED | PAID | DISCARDED … */
  status: string
  paymentPlan: ContractPaymentPlanView | null
  /** Quyết định của quản lý cho bản đang ký; `rejectionReason` chỉ có khi RETURNED. Null là hợp đồng chưa qua bước duyệt */
  managerReview?: ContractManagerReviewView | null
}

/** PENDING_REVIEW | APPROVED | RETURNED …; `round` là lần duyệt */
export type ContractManagerReviewView = {
  status: string
  rejectionReason: string | null
  decidedAt: string | null
  round: number
}

// ---------- Lịch thi công đã thống nhất với khách (InstallationScheduleHandlers) ----------

/**
 * Một lịch thi công. PLANNED: dự kiến, chưa xác nhận, không giữ chỗ; CONFIRMED: đã thành lịch thi công (đã lập dự án);
 * RESCHEDULE_REQUIRED: không xác nhận được, phải hẹn lại; CANCELLED: đã huỷ (lịch sử). `revision` gửi làm `expectedRevision` khi đổi
 */
export type InstallationScheduleView = {
  scheduleId: string
  contractId: string
  contractNumber: string
  contractStatus: string
  propertyName: string
  technicianUserId: string
  technicianName: string
  startsAt: string
  endsAt: string
  status: string
  isConfirmed: boolean
  /** Khách đồng ý thế nào, lúc nào */
  customerAgreementNote: string
  changeReason: string | null
  projectId: string | null
  /** Trạng thái dự án thi công, khác trạng thái lịch */
  projectStatus: string | null
  confirmedAt: string | null
  /** TECHNICIAN_UNAVAILABLE | INVALID_SCHEDULE | COVERAGE_CHANGED | PROJECT_NOT_ASSIGNABLE */
  rescheduleReasonCode: string | null
  customerChangeRequestedAt: string | null
  customerChangeRequestNote: string | null
  cancelledAt: string | null
  cancellationReason: string | null
  createdAt: string
  revision: number
  awaitingPayment: boolean
  /** Đã nhận 30%, chờ chốt hợp đồng giấy thì lịch mới được xác nhận */
  awaitingContractSignature: boolean
}

/** Một khung thi công kỹ thuật viên có thể ghi; `reason` là mã / câu gốc của backend khi không nhận được */
export type InstallationSlotView = {
  /** Ngày bắt đầu, YYYY-MM-DD giờ Việt Nam */
  date: string
  startsAt: string
  endsAt: string
  available: boolean
  reason: string | null
}

export type InstallationScheduleRequest = {
  startsAt: string
  endsAt: string
  customerAgreementNote: string
  reason: string | null
  expectedRevision: number | null
}

/** Trường thêm của lần trả sau khi kỹ thuật viên xác nhận tiền mặt (Business V4) */
export type CashConfirmationFields = {
  providerReference?: string | null
  amountPaid?: number | null
  confirmedByUserId?: string | null
  confirmationNote?: string | null
}

/**
 * Thân xác nhận đã nhận tiền mặt, giống nhau ở ba đường (khoản 30/70, báo giá sửa chữa, đơn gói). `amount` phải đúng số phải thu;
 * `paymentReference` ≤ 100 ký tự, bỏ trống thì backend ghi CASH-{orderCode}; `note` ≤ 500 ký tự
 */
export type CashConfirmRequest = {
  paymentAttemptId: string
  amount: number
  paymentReference?: string
  note?: string
}

/** Một dòng gói trong đơn gói trả tiền mặt, như kỹ thuật viên thu tiền thấy */
export type PackagePaymentLineView = {
  subscriptionId: string
  kind: string
  packageName: string
  price: number
  coveredUnits: number | null
}

/**
 * Đơn gói (bảo trì, bảo vệ thiên tai) khách chọn trả tiền mặt. `paymentState`: AWAITING_CASH_CONFIRMATION | PAID | trạng thái lần
 * trả khi kết thúc cách khác. Kỹ thuật viên của công trình xác nhận đã nhận tiền
 */
export type PackagePaymentView = {
  paymentAttemptId: string
  contractId: string
  amount: number
  paymentState: string
  payment: PaymentAttemptView & CashConfirmationFields
  packages: PackagePaymentLineView[]
}

// ---------- Bảo hành, sửa chữa (sau bán) ----------
// Viết tay theo record C# của backend (AfterSalesViews.cs, EquipmentPickupHandlers.cs), giống web smart-solar

/** Thiết bị đã lắp của công trình; `serialNumber` null là lô ghi theo số lượng */
export type InstalledAsset = {
  assetId: string
  assetType: string
  manufacturer: string
  model: string
  serialNumber: string | null
  positionCode: string | null
  /** ACTIVE | REPLACED | ... */
  status: string
  quantity: number
  warrantyMonths: number | null
  warrantyStartsAt?: string | null
  warrantyEndsAt: string | null
  /** Thiết bị mà thiết bị này thay */
  replacesAssetId?: string | null
  specifications?: string | null
  /** "Đang bảo hành" / "Đang sửa chữa" khi thiết bị đang được mang đi sửa */
  offSiteLabel?: string | null
  /** UNDER_REPAIR khi thiết bị đang được mang đi sửa */
  offSiteStatus?: string | null
  /**
   * Tình trạng kỹ thuật, tách khỏi `status` (vòng đời): thiết bị hư vẫn ACTIVE, giữ bảo hành và lịch sử. Có giá trị khi kỹ thuật viên
   * đã ghi hư hỏng; chỉ xoá khi sửa được (9bff5a9)
   */
  nonOperationalSince?: string | null
  nonOperationalReason?: string | null
  /** Thiết bị đã thay thiết bị này (cách cũ, cùng hợp đồng); mua thay thế theo hợp đồng mới thì thường null */
  replacedByAssetId?: string | null
  /** Lần mua thiết bị thay thế mới nhất của thiết bị (tại công trình hoặc sau khi mang đi sửa); null khi chưa có */
  replacementPurchase?: AssetReplacementPurchaseView | null
}

/** Lần mua thay thế trên dòng thiết bị của khách (AssetReplacementPurchaseView, 9bff5a9). Ô chưa tới bước là null */
export type AssetReplacementPurchaseView = {
  surveyRequestId: string
  /** ON_SITE: mở trong buổi hẹn tại công trình (không có phiếu nhận); OFF_SITE: sau khi mang đi sửa không được */
  origin: string
  /** Pending | Scheduled | Completed | Cancelled | Closed (tên enum của backend) */
  status: string
  isOpen: boolean
  originServiceRequestId: string
  /** null với lần mua tại công trình: không có phiếu nhận thiết bị */
  originPickupItemId: string | null
  originServiceItemId: string | null
  appointmentId: string | null
  appointmentStatus: string | null
  quotationId: string | null
  quotationStatus: string | null
  contractId: string | null
  contractNumber: string | null
  contractStatus: string | null
  openedAt: string
}

/** Hạng mục kỹ thuật viên chẩn đoán */
export type ServiceItem = {
  itemId: string
  assetId: string | null
  description: string
  diagnosis: string
  requiredParts: string | null
  /** PENDING | INSTALLATION_WARRANTY | REPAIR_WARRANTY | MANUFACTURER_WARRANTY | WARRANTY_EXTENSION | DISASTER_PROTECTION | CHARGEABLE */
  coverage: string
  /** OPEN | QUOTED | AUTHORIZED | DECLINED | DONE */
  status: string
  workResult: string | null
  partsUsed: string | null
  coverageReason?: string | null
  isSupplementary?: boolean
  quotationId?: string | null
  /** REPAIR | REPLACEMENT | PARTS | LABOR | TRANSPORT: phần bảo hành chịu và phần khách trả */
  coveredRemedies?: string[] | null
  payableRemedies?: string[] | null
  /**
   * Kết quả tự xét bảo hành của backend (9b9a1c5): DECIDED | INSUFFICIENT_INFORMATION | DIAGNOSIS_UNRESOLVED | AWAITING_CLAIM_DECISION |
   * LEGACY_DECISION_REQUIRED; null khi hạng mục đã đóng mà chưa từng xét
   */
  entitlementOutcome?: string | null
}

/** `visitId`: buổi hẹn đã gắn ảnh; view buổi hẹn trả cả ảnh của các buổi trước trong cùng yêu cầu */
export type ServiceEvidence = { evidenceId: string; visitId?: string | null; caption: string | null; addedAt: string }

/** Buổi hẹn bảo hành, sửa chữa, bảo trì của kỹ thuật viên; mọi thao tác ghi trả lại buổi hẹn mới nhất */
export type AfterSalesVisit = {
  visitId: string
  requestId: string
  requestNumber: string
  /** FAULT | MAINTENANCE | ONE_TIME_MAINTENANCE */
  requestKind: string
  /** INSPECTION | REPAIR | MAINTENANCE | REWORK */
  purpose: string
  /** SCHEDULED | IN_PROGRESS | REPORTED | CUSTOMER_ABSENT | DECLINED */
  status: string
  /** PENDING: chờ bạn nhận; ACCEPTED: đã nhận */
  assignmentStatus: string | null
  startsAt: string
  endsAt: string
  customerConfirmationRequired: boolean
  customerConfirmedAt: string | null
  siteAddress: string | null
  description: string
  items: ServiceItem[]
  assets: InstalledAsset[]
  /** Đã báo cáo kiểm tra và đang chờ tại công trình để sửa luôn trong cùng buổi */
  waitingOnSite: boolean
  evidence: ServiceEvidence[]
}

/** PENDING_ACKNOWLEDGEMENT: chờ khách xác nhận; CONFIRMED: thiết bị đã rời công trình; CANCELLED: kỹ thuật viên rút phiếu */
export type PickupItem = {
  pickupItemId: string
  assetId: string
  serviceItemId: string
  manufacturer: string
  model: string
  originalSerialNumber: string
  physicalCondition: string
  reportedFault: string
  /** UNDER_REPAIR | RETURNED | REPLACED | CANCELLED */
  status: string
  label: string | null
  coverage: string
  /** REPAIRED | NOT_REPAIRED | REPLACED_BY_MANUFACTURER */
  repairOutcome: string | null
  progressNote: string | null
  replacement: {
    manufacturer: string
    model: string
    serialNumber: string
    specifications?: string | null
    reason?: string | null
  } | null
  returnedSerialNumber: string | null
  reinstalledAt: string | null
  originalDisposition: string | null
  /** Thiết bị về tới Smart Solar (chưa lắp lại) */
  receivedBackAt?: string | null
  /** AWAITING_REPLACEMENT_DEVICE | ENTITLEMENT_INFORMATION_REQUIRED | FINANCIAL_ELIGIBILITY_UNRESOLVED | RESOLUTION_REQUIRED */
  replacementBlocker?: string | null
  /** WARRANTY: đổi mới miễn phí (backend đã xét); PURCHASED: thay có trả tiền theo cách cũ */
  replacementFunding?: string | null
  /** Kết quả xét đổi mới chốt lúc ghi sửa không được: ELIGIBLE | NOT_ELIGIBLE | REQUIRES_REVIEW */
  replacementEligibilityResult?: string | null
  /** Thiết bị (đã sửa, thiết bị thay, hoặc trả nguyên trạng) đã sẵn sàng trả */
  returnReadyAt?: string | null
  /** Khách đã đặt lịch trả / lắp lại, giờ khách muốn */
  returnBookedAt?: string | null
  returnPreferredStartsAt?: string | null
  /** Khách đặt lịch trả / lắp lại được ngay */
  canBookReturn?: boolean
  /** Quản lý đã cho trả thiết bị chưa sửa được */
  unrepairedReturnAuthorizedAt?: string | null
  handedBackAt?: string | null
  returnAcknowledgedAt?: string | null
  /** REPAIRED_ORIGINAL | REPLACEMENT | UNREPAIRED_ORIGINAL */
  returnKind?: string | null
  /** Lần khách mua thiết bị mới thay cho thiết bị này (hợp đồng mới); null khi chưa có. Ô chưa tới bước là null */
  replacementPurchase?: ReplacementPurchaseFact | null
}

/** Lần mua thiết bị thay thế: một yêu cầu khảo sát mới chạy luồng lắp đặt (khảo sát → báo giá → hợp đồng B) */
export type ReplacementPurchaseFact = {
  surveyRequestId: string
  /** null khi lần mua mở tại công trình (9bff5a9): không có phiếu nhận, không giả định có phiếu */
  pickupItemId: string | null
  serviceRequestId: string
  /** Pending | Scheduled | Completed | Cancelled | Closed (tên enum của backend) */
  surveyRequestStatus: string
  appointmentId: string | null
  appointmentTechnicianUserId: string | null
  appointmentStatus: string | null
  quotationId: string | null
  quotationStatus: string | null
  contractId: string | null
  contractNumber: string | null
  contractStatus: string | null
  openedAt: string
  /** Thiết bị gốc và hạng mục của yêu cầu sửa chữa (9bff5a9) */
  assetId?: string | null
  serviceItemId?: string | null
}

/**
 * Thiết bị hư / đã chẩn đoán của công trình trong buổi hẹn (GET …/visits/{visitId}/damaged-devices, 9bff5a9). `status` là vòng đời
 * (ACTIVE | PENDING_ACCEPTANCE | REPLACED), `nonOperationalSince` là tình trạng kỹ thuật. `nextAction` do backend tính, app không tự xét quyền lợi
 */
export type DamagedDeviceView = {
  assetId: string
  assetType: string
  manufacturer: string
  model: string
  serialNumber: string | null
  status: string
  nonOperationalSince: string | null
  nonOperationalReason: string | null
  itemId: string | null
  faultCode: string | null
  /** CLASSIFIED | UNRESOLVED | CORRECTION_REQUIRED; null là hạng mục cũ chưa chẩn đoán */
  diagnosisState: string | null
  repairMethod: string | null
  coverage: string | null
  itemStatus: string | null
  replacementEligibilityResult: string | null
  /** RECORD_DAMAGE | COMPLETE_DIAGNOSIS | SUPPLY_ENTITLEMENT_FACTS | REPAIR | FREE_REPLACEMENT | AFTER_SALES_QUOTATION | OFFER_REPLACEMENT_PURCHASE | CONTINUE_PURCHASE | REPLACED | NONE */
  nextAction: string
  purchaseBlockerCode: string | null
  purchaseBlocker: string | null
  replacementPurchase: ReplacementPurchaseFact | null
}

/** POST …/damaged-devices/{assetId}/replacement-purchase; `created` false khi lần mua đang mở được trả lại */
export type OnSiteReplacementPurchaseView = {
  surveyRequestId: string
  appointmentId: string
  created: boolean
  originServiceRequestId: string
  originServiceItemId: string
  originalAssetId: string
  originalSerialNumber: string
  originalContractId: string
  propertySiteId: string
  requestStatus: string
}

/** POST …/visits/{visitId}/pickup-items/{pickupItemId}/replacement-purchase; `created` false khi lần mua đang mở được trả lại */
export type ReplacementPurchaseView = {
  surveyRequestId: string
  appointmentId: string
  created: boolean
  originServiceRequestId: string
  originPickupItemId: string
  originalAssetId: string
  originalSerialNumber: string
  originalContractId: string
  propertySiteId: string
}

/** Phiếu nhận thiết bị mang đi sửa / bảo hành */
export type PickupReceipt = {
  receiptId: string
  receiptNumber: string
  requestId: string
  visitId: string
  technicianName: string | null
  /** COMPANY_WORKSHOP | MANUFACTURER | SERVICE_CENTER */
  destinationType: string
  destinationName: string
  manufacturerReference: string | null
  expectedReturnAt: string | null
  notes: string | null
  status: string
  pickedUpAt: string
  customerAcknowledgedAt: string | null
  customerAcknowledgementNote: string | null
  cancellationReason: string | null
  itemCount: number
  items: PickupItem[]
}

/** MATCH: của công trình này; OTHER_INSTALLATION: của công trình khác; NOT_REGISTERED: chưa có trong hệ thống */
export type SerialCheck = { result: string; serialNumber: string; asset: InstalledAsset | null }

/** Thiết bị vừa tách khỏi lô và phần còn lại của lô */
export type IdentifiedDevice = { device: InstalledAsset; remainingLot: InstalledAsset | null }

/** Một dòng GET /customers/me/after-sales/requests */
export type ServiceRequestSummary = {
  requestId: string
  requestNumber: string
  kind: string
  status: string
  projectId: string
  description: string
  createdAt: string
  /**
   * Tiến độ do backend tính (9b9a1c5), danh sách và chi tiết giống nhau; app không tự suy ra. INSPECTION (1 Kiểm tra) | REPAIR (2 Sửa
   * chữa) | ACCEPTANCE (3 Nghiệm thu) | CLOSED (bước 0). Máy chủ cũ không gửi
   */
  stage?: string | null
  stageStep?: number
  /** Bước phụ: ENTITLEMENT_EVALUATION | QUOTATION | CUSTOMER_APPROVAL_AND_PAYMENT | READY_TO_START | REWORK | DISPUTE */
  stageDetail?: string | null
}

export type ServiceVisit = {
  visitId: string
  purpose: string
  status: string
  technicianName: string | null
  startsAt: string
  endsAt: string
  assignmentStatus: string | null
  customerConfirmationRequired: boolean
  customerConfirmedAt: string | null
  report: string | null
  reportedAt: string | null
  /** Lý do quản lý hẹn ngoài giờ làm của kỹ thuật viên; null khi buổi trong giờ */
  afterHoursReason?: string | null
}

/** Yêu cầu bảo hành / sửa chữa / bảo trì của khách; mọi thao tác ghi trả lại yêu cầu mới nhất */
export type ServiceRequest = ServiceRequestSummary & {
  preferredStartsAt: string | null
  withinInstallationWarranty: boolean
  installationWarrantyEndsAt: string | null
  /** NO_FAULT_FOUND | REPAIRED | MAINTENANCE_DONE | CUSTOMER_ABSENT */
  outcome: string | null
  completedAt: string | null
  repairWarrantyEndsAt: string | null
  cancellationRequestedAt: string | null
  cancellationReason: string | null
  items: ServiceItem[]
  visits: ServiceVisit[]
  quotations: ServiceQuotationView[]
  claim?: DisasterClaimView | null
  evidence: ServiceEvidence[]
  equipmentPickups?: PickupReceipt[] | null
  /** Gói dịch vụ đã mua của công trình, tách riêng với bảo hành gốc (mọi trạng thái; `entitlementState` cho biết gói nào đang bảo vệ) */
  purchasedPackages?: PackageSubscriptionView[] | null
}

/** Hạn bảo hành lắp đặt và thiết bị của một công trình đã bàn giao */
export type WarrantyView = {
  projectId: string
  handoverAt?: string | null
  warrantyMonths?: number | null
  warrantyEndsAt: string | null
  underWarranty: boolean
  /** NOT_HANDED_OVER | NOT_RECORDED | ACTIVE | EXPIRED */
  warrantyStatus: string
  assets: InstalledAsset[]
  /** Gói dịch vụ đã mua của công trình (riêng với bảo hành gốc của thiết bị) */
  subscriptions?: PackageSubscriptionView[] | null
}

// ---------- Gói bảo vệ thiên tai mua riêng của khách (luồng 4, CustomerAfterSales) ----------
// Như types/res/customerAfterSalesRes.ts và types/req/customerAfterSalesReq.ts của web. Giờ có +07:00, tiền là số nguyên VND

/** GET /customers/me/after-sales/packages?kind=: gói đang bán (backend chỉ trả gói isActive), cả hai đơn vị tính */
export type CustomerPackageView = ServicePackageView & {
  revision: number
  /** Ảnh bìa (https); null khi gói không có ảnh */
  imageUrl: string | null
  /** PER_PANEL | PER_INSTALLATION_LEGACY; máy chủ cũ không trả thì coi là gói theo hệ thống */
  pricingUnit?: string
}

/** Đơn vị của một dòng tấm pin theo loại gói: đã được kỳ khác giữ, còn mua được */
export type PanelUnitsView = { kind: string; heldUnits: number; availableUnits: number }

/** Một dòng tấm pin đang hoạt động của công trình (tấm có serial, hoặc lô ghi theo số lượng) */
export type PanelAssetView = {
  assetId: string
  manufacturer: string
  model: string
  serialNumber: string | null
  isLot: boolean
  /** Số tấm của dòng: 1 với tấm có serial */
  quantity: number
  positionCode: string | null
  coverage: PanelUnitsView[]
  /** Tấm đang được mang đi kiểm tra / sửa, chưa có kết luận cuối (eaea35b); null khi ở công trình */
  offSite?: OffSiteDisclosure | null
}

/** Một thiết bị đang ở ngoài công trình, đúng chữ backend công bố cho khách trước khi mua gói */
export type OffSiteDisclosure = {
  assetId: string
  productName: string | null
  manufacturer: string
  model: string
  serialNumber: string | null
  contractNumber: string | null
  receiptNumber: string
  collectedAt: string
  /** MANUFACTURER | ... (như phiếu nhận) */
  destinationType: string
  destinationName: string
  /** AWAITING_PICKUP_ACKNOWLEDGEMENT | UNDER_REPAIR | REPAIRED_AWAITING_RETURN */
  repairStatus: string
  /** null | REPAIRED */
  latestOutcome: string | null
  /** Chỉ có khi đã ghi, backend không ước tính */
  expectedReturnAt: string | null
  resultUnknown: boolean
  /** Câu cảnh báo tiếng Việt của backend */
  message: string
}

/** Tấm pin không mua gói được và lý do: NON_OPERATIONAL | NOT_REPAIRED | REPLACEMENT_APPROVED | PENDING_ACCEPTANCE | REPLACED */
export type ExcludedPanelView = {
  assetId: string
  serialNumber: string | null
  quantity: number
  status: string
  reason: string
}

/** POST /customers/me/after-sales/contracts/{contractId}/package-disclosures */
export type PackageDisclosureView = {
  contractId: string
  contractNumber: string | null
  devices: OffSiteDisclosure[]
  version: string
  /** SHA-256 của đúng nội dung hiển thị; null khi không có tấm nào ở ngoài công trình */
  disclosureToken: string | null
  acknowledgementStatement: string
  acknowledgementRequired: boolean
}

/** Sức chứa mua thêm của một loại gói */
export type KindCapacityView = {
  kind: string
  activePanelUnits: number
  heldUnits: number
  /** Số tấm còn mua được; 0 khi có `blocker` */
  availableUnits: number
  /** Câu tiếng Anh của backend khi loại gói này đang bị chặn */
  blocker: string | null
  /** Các kỳ PANEL của loại này gia hạn được ngay */
  renewableSubscriptionIds: string[]
}

/** GET /customers/me/after-sales/contracts/{contractId}/panel-coverage: mua thêm được gì theo tấm pin */
export type PanelEligibilityView = {
  contractId: string
  projectId: string | null
  contractFullyPaid: boolean
  handedOver: boolean
  canPurchase: boolean
  /** Câu tiếng Anh của backend */
  reason: string | null
  panels: PanelAssetView[]
  kinds: KindCapacityView[]
  /** Gói PER_PANEL đang bán */
  perPanelPackages: CustomerPackageView[]
  contractedPanelUnits?: number | null
  excludedPanels?: ExcludedPanelView[] | null
}

/** Tấm pin được một kỳ PANEL bảo vệ (tấm đã thay vẫn giữ dòng làm lịch sử) */
export type CoverageAllocationView = {
  allocationId: string
  assetId: string
  unitCount: number
  manufacturer: string
  model: string
  serialNumber: string | null
  isLot: boolean
  /** ACTIVE, REPLACED…; UNKNOWN khi không còn đọc được thiết bị */
  assetStatus: string
}

/**
 * GET /customers/me/after-sales/subscriptions: một kỳ gói khách đã mua. Giá và quyền lợi là bản chụp lúc mua. `startsAt` /
 * `endsAt` null cho tới khi đã thanh toán và công trình đã bàn giao
 */
export type PackageSubscriptionView = {
  subscriptionId: string
  contractId: string
  projectId: string | null
  kind: string
  /** AWAITING_PAYMENT | CHECKOUT_EXPIRED | PAID | ACTIVE | EXPIRED | CANCELLATION_REQUESTED | CANCELLED */
  status: string
  packageName: string
  price: number
  durationMonths: number
  /** Chỉ là lịch sử của gói bảo trì định kỳ cũ (đã ngừng bán, không còn lượt hay đặt lịch) */
  visitMonths: number[]
  coveredDisasterTypes: string[]
  coveragePercent: number | null
  perIncidentLimit: number | null
  termLimit: number | null
  startsAt: string | null
  endsAt: string | null
  /** Gói thiên tai: bắt đầu bảo vệ (sau thời gian chờ của kỳ mới, hoặc ngay khi gia hạn liền kỳ) */
  coverageStartsAt: string | null
  supportReserved: number
  supportConsumed: number
  supportAvailable: number | null
  checkoutExpiresAt: string | null
  /** Lần thanh toán đang gắn với gói, xem bằng GET .../payments/{attemptId} */
  currentPaymentAttemptId: string | null
  paidAt: string | null
  cancellationRequestedAt: string | null
  /** INSTALLATION (cả công trình, gói cũ) | PANEL; máy chủ cũ không trả thì là INSTALLATION */
  coverageScope?: string
  unitPrice?: number | null
  coveredUnits?: number | null
  coveredPanels?: CoverageAllocationView[] | null
  /** Có khi kỳ được tạo từ gói đi kèm hợp đồng lắp đặt */
  contractServicePackageId?: string | null
  /** Có khi kỳ này gia hạn một kỳ PANEL trước đó */
  renewsSubscriptionId?: string | null
  /**
   * Gói có đang bảo vệ không, backend tính theo trạng thái và kỳ của chính gói (9b9a1c5): PENDING_PAYMENT | NOT_YET_EFFECTIVE |
   * WAITING_PERIOD | ACTIVE | EXPIRED | INACTIVE. Chỉ ACTIVE là đang hiệu lực; máy chủ cũ không gửi
   */
  entitlementState?: string | null
  /** Hết thời gian chờ (gói thiên tai), null khi kỳ không có thời gian chờ */
  waitingPeriodEndsAt?: string | null
}

/** POST /customers/me/after-sales/purchases. Gói theo tấm pin: `includeContract` luôn false, 100% trả trước */
export type PackagePurchaseRequest = {
  contractId: string
  /** Gói bảo vệ thiên tai; đơn gia hạn bảo hành không gửi trường này */
  disasterPackageId?: string | null
  /** Gia hạn bảo hành: mua riêng, đúng một tấm pin có serial, không kèm hợp đồng, gói khác hay gia hạn kỳ trước */
  warrantyExtensionPackageId?: string
  includeContract: boolean
  paymentMethod: 'ONLINE' | 'CASH'
  quantity?: number
  targetAssets?: { assetId: string; units: number }[]
  renewsSubscriptionId?: string
  /** Có tấm đang ở ngoài công trình trong lựa chọn: token của bản công bố khách vừa đọc và đã tích đồng ý */
  offSiteDisclosureToken?: string
  offSiteDisclosureAcknowledged?: boolean
}

/** Lần thanh toán của khách cho gói (PayOS hoặc tiền mặt) */
export type CustomerPaymentAttemptView = PaymentAttemptView & {
  providerReference?: string | null
  failureReason?: string | null
  amountPaid?: number | null
}

export type PackagePurchaseView = { checkout: CustomerPaymentAttemptView; subscriptionIds: string[] }

/**
 * Kỹ thuật viên đặt gói theo tấm pin cho khách của công trình mình phụ trách (TechnicianPackageOrderRequest): đúng một trong hai
 * mã gói; hợp đồng lấy từ công trình. Không có trường đồng ý công bố: khách phải tự xác nhận trên tài khoản của mình
 */
export type TechnicianPackageOrderRequest = {
  disasterPackageId?: string
  warrantyExtensionPackageId?: string
  paymentMethod: 'ONLINE' | 'CASH'
  quantity?: number
  targetAssets?: { assetId: string; units: number }[]
}

/**
 * GET /customers/me/contracts: hợp đồng khách xem được (hợp đồng 30/70 từ lúc lập, trừ đã huỷ; hợp đồng trả 100% từ lúc chờ ký),
 * mới nhất trước. Chỉ đọc các trường cần cho danh sách và mua gói
 */
export type CustomerContractSummary = {
  contractId: string
  contractNumber: string
  /** DRAFT | ISSUED | AWAITING_SIGNATURE | UNDER_REVIEW | SIGNATURE_REJECTED | SIGNED | PAID | SUPERSEDED | DISCARDED */
  status: string
  /** Kế hoạch 30/70; null với hợp đồng trả 100% */
  paymentPlan?: Pick<ContractPaymentPlanView, 'stage'> | null
}
