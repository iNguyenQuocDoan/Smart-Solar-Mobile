import { ApiError, apiDelete, apiGet, apiPost, apiPut } from '@/lib/api/client'
import { uploadImage, type PickedImage } from '@/lib/api/files'
import type {
  ContractTechnicalReviewView,
  ContractWarrantyScheduleView,
  DiagnosisCorrectionRequest,
  DiagnosticFaultView,
  FinalDocumentView,
  ItemEntitlementOutcomeView,
  PolicyFactRequest,
  RepairWarrantyView,
  ServiceQuotationPaymentView,
  SigningPackageView,
  VisitWarrantyContextView,
  WarrantyEvaluationView,
} from '@/lib/api/businessV3'
import type {
  ContractedEquipment,
  AcceptResult,
  AfterSalesVisit,
  IdentifiedDevice,
  PickupReceipt,
  ReplacementPurchaseView,
  DamagedDeviceView,
  OnSiteReplacementPurchaseView,
  SerialCheck,
  ServiceRequest,
  ServiceRequestSummary,
  WarrantyView,
  AuthTokens,
  CashConfirmRequest,
  ContractView,
  InstallationScheduleRequest,
  InstallationScheduleView,
  InstallationSlotView,
  InstallmentPaymentView,
  PackagePaymentView,
  SignatureSetView,
  AssessmentObstacle,
  AssessmentSurface,
  Commune,
  CustomerAppointment,
  CustomerDispatch,
  CustomerDraftItem,
  CustomerNotification,
  CustomerRequest,
  CustomerSite,
  CustomerRequestDetail,
  CustomerAcceptanceRequest,
  CustomerContractSummary,
  CustomerPackageView,
  CustomerPaymentAttemptView,
  CustomerProject,
  PackagePurchaseRequest,
  PackagePurchaseView,
  PackageDisclosureView,
  PackageSubscriptionView,
  PanelEligibilityView,
  TechnicianPackageOrderRequest,
  EnergyMonitoring,
  FileView,
  InstallationProject,
  IotLatestReading,
  IotProjectDevice,
  IotReadingHistory,
  ProjectHandover,
  QuotationView,
  ListPage,
  OnSiteSurveyAmendmentRequest,
  OnSiteSurveyAttachmentRequest,
  OnSiteSurveyAttachmentUrlView,
  OnSiteSurveyRequest,
  OnSiteDecision,
  OnSiteSurveyView,
  OpenAppointment,
  PreferredWindow,
  PresignedUploadRequest,
  Product,
  ProductPage,
  RegisterFileRequest,
  ReleaseResult,
  SignedFileUrl,
  SurveySlots,
  TechnicianAppointment,
  TechnicianJob,
  TechnicianSchedule,
  UploadUrlView,
} from '@/lib/api/types'
import { historySearch, isNoBinding, type HistoryQuery } from '@/lib/iot'
import { isMissingDispatch } from '@/lib/status'

const encode = encodeURIComponent
const collator = new Intl.Collator('vi')

/** TP.HCM, tỉnh duy nhất đang nhận công trình */
export const HCM_PROVINCE = { code: '79', name: 'Thành phố Hồ Chí Minh' } as const

export const authService = {
  login: (email: string, password: string) => apiPost<AuthTokens>('/auth/login', { email, password }),
  refresh: (refreshToken: string) => apiPost<AuthTokens>('/auth/refresh', { refreshToken }),
  logout: (refreshToken: string) => apiPost<{ accepted?: boolean }>('/auth/logout', { refreshToken }),
  /** Đổi xong backend thu hồi mọi phiên của tài khoản */
  changePassword: (currentPassword: string, newPassword: string) =>
    apiPost('/auth/change-password', { currentPassword, newPassword }),
}

export const customerService = {
  listRequests: () => apiGet<CustomerRequest[]>('/customers/me/survey-requests'),
  getRequest: (id: string) => apiGet<CustomerRequestDetail>(`/customers/me/survey-requests/${encode(id)}`),
  getSlots: (propertySiteId: string, date: string) =>
    apiGet<SurveySlots>(`/survey-slots?propertySiteId=${encode(propertySiteId)}&date=${encode(date)}`),
  book: (id: string, startsAt: string, note: string) =>
    apiPost(`/customers/me/survey-requests/${encode(id)}/booking`, { startsAt, note: note.trim() || null }),
  reschedule: (id: string, startsAt: string, note: string) =>
    apiPut(`/customers/me/survey-requests/${encode(id)}/booking`, { startsAt, note: note.trim() || null }),
  cancel: (id: string) =>
    apiPost<CustomerAppointment>(`/customers/me/survey-requests/${encode(id)}/booking/cancel`, {
      reason: 'Khách hàng hủy lịch trên ứng dụng di động.',
    }),
  /** Rút hẳn yêu cầu, không mở lại được. Còn lịch đang hẹn hoặc đã có hợp đồng thì bị từ chối (409) */
  withdraw: (id: string) => apiPost(`/customers/me/survey-requests/${encode(id)}/withdraw`, { reason: null }),
  /** Yêu cầu xếp kỹ thuật viên mới nhất; chưa từng gửi thì null */
  getDispatch: async (id: string) => {
    try {
      return await apiGet<CustomerDispatch>(`/customers/me/survey-requests/${encode(id)}/dispatch-request`)
    } catch (error) {
      if (error instanceof ApiError && isMissingDispatch(error)) return null
      throw error
    }
  },
  /** Khu vực chưa có kỹ thuật viên nhận lịch: khách gửi tối đa 5 khung giờ tiện */
  createDispatch: (id: string, preferredWindows: PreferredWindow[], note: string) =>
    apiPost<CustomerDispatch>(`/customers/me/survey-requests/${encode(id)}/dispatch-request`, {
      preferredWindows,
      note: note.trim() || null,
    }),
  acceptProposal: (id: string, proposalId: string, revision: number) =>
    apiPost<CustomerDispatch>(
      `/customers/me/survey-requests/${encode(id)}/dispatch-request/proposals/${encode(proposalId)}/accept`,
      { expectedRevision: revision },
    ),
  declineProposal: (id: string, proposalId: string, revision: number) =>
    apiPost<CustomerDispatch>(
      `/customers/me/survey-requests/${encode(id)}/dispatch-request/proposals/${encode(proposalId)}/decline`,
      { reason: null, expectedRevision: revision },
    ),
  cancelDispatch: (id: string) =>
    apiPost<CustomerDispatch>(`/customers/me/survey-requests/${encode(id)}/dispatch-request/cancel`, {
      reason: null,
    }),
}

export const technicianService = {
  /** Gồm cả lịch quá giờ chưa khảo sát và lịch đã khảo sát xong */
  listAppointments: () => apiGet<TechnicianAppointment[]>('/technicians/me/appointments?includePast=true'),
  getAppointment: (id: string) => apiGet<TechnicianJob>(`/technicians/me/appointments/${encode(id)}`),
  /** Lịch khách đặt trong khu vực của mình đang chờ người nhận, ai nhận trước thì được */
  listOpen: () => apiGet<OpenAppointment[]>('/technicians/me/open-appointments'),
  /** Người khác nhận trước thì trả 409 APPOINTMENT_ALREADY_TAKEN */
  accept: (id: string, expectedRevision: number) =>
    apiPost<AcceptResult>(`/technicians/me/appointments/${encode(id)}/accept`, { expectedRevision }),
  /** Trả lại việc đã nhận, lịch quay về chờ kỹ thuật viên khác nhận */
  release: (id: string, reason: string) =>
    apiPost<ReleaseResult>(`/technicians/me/appointments/${encode(id)}/release`, { reason }),
  schedule: (date: string) => apiGet<TechnicianSchedule>(`/technicians/me/schedule?date=${encode(date)}`),
}

export const productService = {
  list: (search = '') =>
    apiGet<ProductPage>(
      `/products?Page=1&PageSize=50&SortBy=name&SortDirection=asc${search ? `&Search=${encode(search)}` : ''}`,
    ),
  get: (id: string) => apiGet<Product>(`/products/${encode(id)}`),
  /** Danh mục để chọn vật tư, dịch vụ và dòng báo giá: 100 sản phẩm đầu theo tên, như ô chọn của web */
  catalog: () => apiGet<ProductPage>('/products?PageSize=100&SortBy=name&SortDirection=asc'),
}

export const assessmentService = {
  /** Địa điểm đã khai, đọc được ở mọi máy */
  listSites: () => apiGet<ListPage<CustomerSite>>('/customers/me/sites?page=1&pageSize=100'),
  /** Bản nháp chưa gửi, sửa gần nhất trước */
  listDrafts: () =>
    apiGet<ListPage<CustomerDraftItem>>(
      '/customers/me/pre-surveys?status=DRAFT&sortBy=updatedAt&sortDirection=desc&page=1&pageSize=20',
    ),
  /** Chỉ khách cá nhân (B2C): không còn loại khách, tên doanh nghiệp, mã số thuế */
  createProfile: (body: { note: string | null }) => apiPost<{ customerId: string }>('/customers/me', body),
  createSite: (body: {
    name: string
    province: string
    provinceCode: string
    district: null
    ward: string
    communeCode: string
    streetLine: string | null
    latitude: number | null
    longitude: number | null
    installationSurfaceType: number
    surfaceMaterial: string | null
    note: null
  }) => apiPost<{ propertySiteId: string }>('/customers/me/sites', body),
  /** Phường, xã của TP.HCM, xếp theo tên */
  listCommunes: async () => {
    const communes = await apiGet<Commune[]>(`/administrative-units/communes?provinceCode=${HCM_PROVINCE.code}`)
    return [...communes].sort((a, b) => collator.compare(a.name, b.name))
  },
  createDraft: (propertySiteId: string) =>
    apiPost<{ preSurveyId: string }>('/pre-surveys', {
      propertySiteId,
      totalAreaM2: null,
      usableAreaM2: null,
      tiltDegree: null,
      azimuthDegree: null,
      hasObstruction: null,
    }),
  getSurface: (preSurveyId: string) => apiGet<AssessmentSurface>(`/pre-surveys/${encode(preSurveyId)}/surface`),
  saveSurface: (
    preSurveyId: string,
    body: {
      expectedRevision: number
      surfaceLengthM: number
      surfaceWidthM: number
      surfaceTiltDegree: number
      surfaceAzimuthDegree: number
      obstacles: AssessmentObstacle[]
    },
  ) => apiPut<{ revision: number; geometryVersion: number }>(`/pre-surveys/${encode(preSurveyId)}/surface`, body),
  updateDeclared: (
    preSurveyId: string,
    body: {
      totalAreaM2: number
      usableAreaM2: number
      tiltDegree: number
      azimuthDegree: number
      hasObstruction: boolean
    },
  ) => apiPut<unknown>(`/pre-surveys/${encode(preSurveyId)}`, body),
  submit: (preSurveyId: string) => apiPost<{ surveyRequestId: string }>(`/pre-surveys/${encode(preSurveyId)}/submit`),
}

/** Công trình lắp đặt của khách: thiết bị đã lắp, biên bản bàn giao, sản lượng ước tính */
export const installationService = {
  listProjects: () => apiGet<CustomerProject[]>('/customers/me/installation-projects'),
  getProject: (id: string) => apiGet<CustomerProject>(`/customers/me/installation-projects/${encode(id)}`),
  /** Link xem ảnh ký sẵn, hết hạn sau vài phút: không lưu, không ghi log */
  photoUrl: (id: string, evidenceId: string) =>
    apiGet<SignedFileUrl>(
      `/customers/me/installation-projects/${encode(id)}/evidence/${encode(evidenceId)}/url?disposition=inline`,
    ),
  getHandover: (id: string) => apiGet<ProjectHandover>(`/customers/me/installation-projects/${encode(id)}/handover`),
  /** Nghiệm thu lượt đang chờ: đồng ý thì bàn giao (rồi thanh toán khoản 70%), hoặc yêu cầu sửa lại kèm lý do */
  decideAcceptance: (id: string, body: CustomerAcceptanceRequest) =>
    apiPost<CustomerProject>(`/customers/me/installation-projects/${encode(id)}/acceptance`, body),
  getEnergy: (id: string) =>
    apiGet<EnergyMonitoring>(`/customers/me/installation-projects/${encode(id)}/energy-monitoring`),
}

/** 404 IOT_BINDING_NOT_FOUND là công trình hiện không có thiết bị: trả null, không phải lỗi */
async function orNoBinding<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    if (isNoBinding(error)) return null
    throw error
  }
}

/**
 * Giám sát điện năng của khách, chỉ đọc. Khách không đăng ký, gắn hay tháo thiết bị, và app không bao giờ gửi số đo thay thiết bị
 * (POST /iot/devices/{deviceId}/readings là việc của ESP32, cần khoá thiết bị mà app không giữ)
 */
export const iotService = {
  getDevice: (projectId: string) =>
    orNoBinding(() =>
      apiGet<IotProjectDevice>(`/customers/me/installation-projects/${encode(projectId)}/energy-monitoring/device`),
    ),
  getLatest: (projectId: string) =>
    orNoBinding(() =>
      apiGet<IotLatestReading>(
        `/customers/me/installation-projects/${encode(projectId)}/energy-monitoring/readings/latest`,
      ),
    ),
  getHistory: (projectId: string, query: HistoryQuery) =>
    apiGet<IotReadingHistory>(
      `/customers/me/installation-projects/${encode(projectId)}/energy-monitoring/readings${historySearch(query)}`,
    ),
}

// Khảo sát tại công trình của kỹ thuật viên, theo mã lịch hẹn của mình. Mọi lệnh ghi trả lại cả biên bản (kèm revision mới).
// Xem services/onSiteSurveyService.ts của web
const survey = (appointmentId: string) => `/technicians/me/appointments/${encode(appointmentId)}/onsite-survey`

export const onsiteSurveyService = {
  /** null khi chưa bắt đầu hay lưu lần nào */
  get: (appointmentId: string) => apiGet<OnSiteSurveyView | null>(survey(appointmentId)),
  /** Ghi giờ bắt đầu tại công trình; sớm hơn số phút quản trị cho phép thì 409 ONSITE_SURVEY_TOO_EARLY */
  start: (appointmentId: string) => apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/start`),
  /** Ghi đè số đo, vật cản, bảng vật tư. `revision` null khi chưa có biên bản */
  save: (appointmentId: string, body: OnSiteSurveyRequest) => apiPut<OnSiteSurveyView>(survey(appointmentId), body),
  /** Cần đã bắt đầu, đủ số đo bắt buộc và ít nhất một ảnh Mái. Lịch hẹn và yêu cầu chuyển sang đã khảo sát */
  complete: (appointmentId: string, revision: number) =>
    apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/complete`, { revision }),
  /** Gắn tệp ONSITE_SURVEY_EVIDENCE đã xác minh */
  /** Bổ sung biên bản đã hoàn thành (lý do bắt buộc; ô null giữ nguyên). Hợp đồng đã lập thì 409 ONSITE_SURVEY_COMMERCIALLY_LOCKED */
  amend: (appointmentId: string, body: OnSiteSurveyAmendmentRequest) =>
    apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/amendments`, body),
  addAttachment: (appointmentId: string, body: OnSiteSurveyAttachmentRequest) =>
    apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/attachments`, body),
  removeAttachment: (appointmentId: string, attachmentId: string) =>
    apiDelete<OnSiteSurveyView>(`${survey(appointmentId)}/attachments/${encode(attachmentId)}`),
  attachmentUrl: (appointmentId: string, attachmentId: string) =>
    apiGet<OnSiteSurveyAttachmentUrlView>(
      `${survey(appointmentId)}/attachments/${encode(attachmentId)}/url?disposition=inline`,
    ),
}

// Báo giá lắp đặt của kỹ thuật viên đã khảo sát: giỏ chọn sản phẩm danh mục và số lượng, backend tính giá, thuế, tổng. Mọi lệnh
// ghi gửi `revision` đang xem (lệch thì 409) và trả lại cả báo giá. Xem services/technicianQuotationService.ts của web
const quotation = (quotationId: string) => `/technician/quotations/${encode(quotationId)}`

export const techQuotationService = {
  /** Mọi bản của yêu cầu mình đã khảo sát, kể cả bản nháp và bản đã bị thay */
  list: (surveyRequestId: string) =>
    apiGet<QuotationView[]>(`/technician/survey-requests/${encode(surveyRequestId)}/quotations`),
  /** Tạo giỏ nháp, hoặc trả lại giỏ nháp đang có. Cần biên bản đã hoàn thành và kết luận lắp được */
  createCart: (surveyRequestId: string) =>
    apiPost<QuotationView>(`/technician/survey-requests/${encode(surveyRequestId)}/quotation`, {}),
  /** Thêm lại sản phẩm đã có trong giỏ thì backend cộng dồn số lượng */
  addLine: (quotationId: string, revision: number, productId: string, quantity: number) =>
    apiPost<QuotationView>(`${quotation(quotationId)}/lines`, { revision, productId, quantity }),
  updateLine: (quotationId: string, lineId: string, revision: number, quantity: number) =>
    apiPut<QuotationView>(`${quotation(quotationId)}/lines/${encode(lineId)}`, { revision, quantity }),
  removeLine: (quotationId: string, lineId: string, revision: number) =>
    apiDelete<QuotationView>(`${quotation(quotationId)}/lines/${encode(lineId)}?revision=${revision}`),
  /** Bỏ gói đi kèm khỏi bản nháp (dùng cho gói bảo trì định kỳ chọn từ trước; không chọn gói bảo trì mới được nữa) */
  removeServicePackage: (quotationId: string, kind: string, revision: number) =>
    apiDelete<QuotationView>(`${quotation(quotationId)}/service-packages/${encode(kind)}?revision=${revision}`),
  /** Chốt giá: backend định giá lại theo danh mục, tính thuế, đặt hạn hiệu lực. Không gửi gì vào ứng dụng của khách */
  issue: (quotationId: string, revision: number) =>
    apiPost<QuotationView>(`${quotation(quotationId)}/issue`, { revision }),
  /** Bản nháp mới từ bản đã chốt / khách muốn sửa / khách không đồng ý */
  revise: (quotationId: string) => apiPost<QuotationView>(`${quotation(quotationId)}/revisions`),
  /** AGREED lập (hoặc trả lại) hợp đồng 30/70; DECLINED / REVISION_NEEDED cần ghi chú */
  decide: (quotationId: string, decision: OnSiteDecision, revision: number, note: string | null) =>
    apiPost<QuotationView>(`${quotation(quotationId)}/on-site-decision`, { decision, revision, note }),
}

// Thu từng khoản của hợp đồng 30/70 tại công trình (1 = 30%, 2 = 70%). Chỉ kỹ thuật viên đã khảo sát công trình mới gọi được
// (người khác nhận 404). Business V4: khoản 30% chỉ mở khi hai bên đã ký; khách chọn tiền mặt thì chính kỹ thuật viên này xác nhận
// đã nhận tiền, khoản thành đã trả ngay (không chụp phiếu thu, không chờ kinh doanh)
const installment = (contractId: string, sequence: number) =>
  `/technician/contracts/${encode(contractId)}/installments/${sequence}/payment`

export const techInstallmentService = {
  /** Trạng thái thanh toán; link PayOS đang mở được backend đối soát mỗi lần đọc */
  get: (contractId: string, sequence: number) => apiGet<InstallmentPaymentView>(installment(contractId, sequence)),
  /** ONLINE trả mã QR / link PayOS, CASH ghi lựa chọn tiền mặt. Mở lại cùng cách trả thì nhận lại lần đang mở */
  start: (contractId: string, sequence: number, method: 'ONLINE' | 'CASH') =>
    apiPost<InstallmentPaymentView>(installment(contractId, sequence), { method }),
  /** Huỷ lần đang mở (đổi cách trả). PayOS đã báo nhận tiền thì 409 PAYMENT_ALREADY_PAID */
  cancel: (contractId: string, sequence: number) =>
    apiPost<InstallmentPaymentView>(`${installment(contractId, sequence)}/cancel`),
  /** Xác nhận đã nhận đủ tiền mặt của lần đang mở: khoản thành đã trả ngay. Gửi lại đúng lệnh đã thành công thì nhận lại khoản đã trả */
  confirmCash: (contractId: string, sequence: number, body: CashConfirmRequest) =>
    apiPost<InstallmentPaymentView>(`${installment(contractId, sequence)}/cash/confirm`, body),
}

// Hợp đồng giấy 30/70: khách ký bản in sau khi khoản 30% được xác minh, kỹ thuật viên đã khảo sát chụp từng trang 1..N rồi chốt.
// Mỗi trang một tệp SIGNED_CONTRACT_PAGE đã xác minh; thay được trước khi chốt, chốt xong là khoá và hợp đồng thành đã ký. Mọi kỹ
// thuật viên đọc được hợp đồng; chỉ người đã khảo sát mới ghi (người khác 404). Xem services/signatureSetService.ts của web
const signatureSet = (contractId: string) => `/technician/contracts/${encode(contractId)}/signature-set`

export const techContractService = {
  get: (contractId: string) => apiGet<ContractView>(`/contracts/${encode(contractId)}`),
  /** Mọi lần tải (đang tải, đã chốt, bị thay) */
  signatureSets: (contractId: string) => apiGet<SignatureSetView[]>(`/contracts/${encode(contractId)}/signature-sets`),
  /** Link xem một trang đã tải, sống vài phút: chỉ xin khi xem */
  pageUrl: (contractId: string, fileId: string) =>
    apiGet<SignedFileUrl>(`/contracts/${encode(contractId)}/signed-pages/${encode(fileId)}/url?disposition=inline`),
  /** Ghi số trang (1–50) để bắt đầu; đổi số trang thì các trang đã tải chuyển vào lịch sử */
  startSignature: (
    contractId: string,
    body: { expectedPageCount: number; signedOn: string | null; note: string | null },
  ) => apiPost<SignatureSetView>(signatureSet(contractId), body),
  /** Gắn hoặc thay (khi chưa chốt) trang `pageNumber` bằng tệp đã xác minh của chính mình */
  putPage: (contractId: string, pageNumber: number, fileId: string) =>
    apiPut<SignatureSetView>(`${signatureSet(contractId)}/pages/${pageNumber}`, { fileId }),
  /** Chốt khi đủ trang 1..N; backend kiểm lại từng tệp trên kho */
  finalize: (contractId: string, expectedRevision: number) =>
    apiPost<SignatureSetView>(`${signatureSet(contractId)}/finalize`, { expectedRevision }),
}

// Business V4: kỹ thuật viên đã khảo sát bổ sung thông tin còn thiếu rồi "Hoàn tất để ký" (submit); khách ký trong app của khách,
// quản lý ký xác nhận hoặc từ chối trên web. Không có lệnh duyệt / ký ở app kỹ thuật viên: chỉ đọc tiến độ ký
const technicalReview = (contractId: string) => `/technician/contracts/${encode(contractId)}/technical-review`

export const techReviewService = {
  get: (contractId: string) => apiGet<ContractTechnicalReviewView>(technicalReview(contractId)),
  /** Ghi cả bảng; đổi sau khi đã hoàn tất thì phải bấm Hoàn tất để ký lại */
  supplement: (contractId: string, expectedRevision: number, supplement: Record<string, string> | null) =>
    apiPut<ContractTechnicalReviewView>(`${technicalReview(contractId)}/supplement`, { expectedRevision, supplement }),
  submit: (contractId: string, expectedRevision: number) =>
    apiPost<ContractTechnicalReviewView>(`${technicalReview(contractId)}/submit`, { expectedRevision }),
  signing: (contractId: string) => apiGet<SigningPackageView>(`/contracts/${encode(contractId)}/signing`),
}

const staffSigning = (contractId: string) => `/contracts/${encode(contractId)}/signing`

/** Bản PDF đã ký đủ hai bên như kỹ thuật viên thấy (chỉ đọc) */
export const techSigningService = {
  finalDocument: (contractId: string) => apiGet<FinalDocumentView>(`${staffSigning(contractId)}/final-document`),
  finalDocumentUrl: (contractId: string, disposition: 'inline' | 'attachment') =>
    apiGet<SignedFileUrl>(`${staffSigning(contractId)}/final-document/url?disposition=${disposition}`),
}

const signing = (contractId: string) => `/customers/me/contracts/${encode(contractId)}/signing`

/** Khách đọc và ký tay hợp đồng trong app. Mọi lệnh ghi trả lại gói mới nhất; link ký sẵn chỉ xin lúc mở, không lưu */
export const contractSigningService = {
  get: (contractId: string) => apiGet<SigningPackageView>(signing(contractId)),
  sign: (contractId: string, body: unknown) => apiPost<SigningPackageView>(`${signing(contractId)}/sign`, body),
  withdraw: (contractId: string, reason: string, signingSession: number) =>
    apiPost<SigningPackageView>(`${signing(contractId)}/withdraw`, { reason, signingSession }),
  answerReset: (contractId: string, confirm: boolean, signingSession: number, resetRequestId: string) =>
    apiPost<SigningPackageView>(`${signing(contractId)}/reset-answer`, { confirm, signingSession, resetRequestId }),
  finalDocument: (contractId: string) => apiGet<FinalDocumentView>(`${signing(contractId)}/final-document`),
  finalDocumentUrl: (contractId: string, disposition: 'inline' | 'attachment') =>
    apiGet<SignedFileUrl>(`${signing(contractId)}/final-document/url?disposition=${disposition}`),
  signatureUrl: (contractId: string, signatureId: string) =>
    apiGet<SignedFileUrl>(`${signing(contractId)}/signatures/${encode(signatureId)}/url?disposition=inline`),
  /** Cam kết bảo hành chụp vào hợp đồng, không phải danh mục hôm nay */
  warrantySchedule: (contractId: string) =>
    apiGet<ContractWarrantyScheduleView>(`/customers/me/contracts/${encode(contractId)}/warranty-schedule`),
}

const customerInstallment = (contractId: string, sequence: number) =>
  `/customers/me/contracts/${encode(contractId)}/installments/${sequence}/payment`

/**
 * Hợp đồng và từng khoản 30/70 của khách. Business V4: khoản 30% chỉ trả được khi `paymentPlan.stage` là SIGNED_AWAITING_DEPOSIT
 * (hai bên đã ký), khoản 70% khi BALANCE_DUE / BALANCE_OVERDUE. Tiền mặt: kỹ thuật viên xác nhận khi nhận tiền
 */
export const customerContractService = {
  get: (contractId: string) => apiGet<ContractView>(`/customers/me/contracts/${encode(contractId)}`),
  installment: (contractId: string, sequence: number) =>
    apiGet<InstallmentPaymentView>(customerInstallment(contractId, sequence)),
  /** ONLINE trả link / mã PayOS, CASH ghi lựa chọn tiền mặt. Mở lại cùng cách trả thì nhận lại lần đang mở */
  startInstallment: (contractId: string, sequence: number, method: 'ONLINE' | 'CASH') =>
    apiPost<InstallmentPaymentView>(customerInstallment(contractId, sequence), { method }),
  /** Lựa chọn tiền mặt vừa đổi ở nơi khác thì 409 PAYMENT_CASH_SELECTED: đọc lại khoản */
  cancelInstallment: (contractId: string, sequence: number) =>
    apiPost<InstallmentPaymentView>(`${customerInstallment(contractId, sequence)}/cancel`),
}

// Lịch thi công kỹ thuật viên đã khảo sát thống nhất trực tiếp với khách, hẹn được từ khi khoản 30% được xác minh. Lịch chỉ là dự
// kiến, không giữ chỗ; chốt hợp đồng giấy thì backend tự xác nhận và lập dự án thi công. Xem services/installationScheduleService.ts
const contractSchedule = (contractId: string) => `/technicians/me/contracts/${encode(contractId)}/installation-schedule`

export const techScheduleService = {
  /** Lịch sử lịch của một hợp đồng, mới nhất trước */
  list: (contractId: string) => apiGet<InstallationScheduleView[]>(contractSchedule(contractId)),
  /** Ghi hoặc đổi ngày; đổi lịch đang có thì bắt buộc lý do và `expectedRevision` của lịch đó */
  propose: (contractId: string, body: InstallationScheduleRequest) =>
    apiPost<InstallationScheduleView>(contractSchedule(contractId), body),
  /** Huỷ lịch dự kiến / phải hẹn lại, lý do bắt buộc. Lịch đã xác nhận thì quản lý xử lý */
  cancel: (scheduleId: string, reason: string) =>
    apiPost<InstallationScheduleView>(`/technicians/me/installation-schedules/${encode(scheduleId)}/cancel`, {
      reason,
    }),
  /** Khung trống của chính mình: mỗi ngày bắt đầu trong [from, to] (≤ 31 ngày) một khung dài `durationDays` ngày làm việc */
  availability: (contractId: string, from: string, to: string, durationDays: number) =>
    apiGet<InstallationSlotView[]>(
      `/technicians/me/contracts/${encode(contractId)}/installation-availability?from=${encode(from)}&to=${encode(to)}&durationDays=${durationDays}`,
    ),
}

// Tệp: backend không nhận nội dung tệp. Xin link PUT ký sẵn, tự PUT lên kho (không kèm token), rồi đăng ký object để backend
// đọc lại và xác minh. Xem services/fileService.ts của web; luồng tải đầy đủ ở lib/onsiteSurvey/surveyUpload
export const fileService = {
  presignedUpload: (body: PresignedUploadRequest) => apiPost<UploadUrlView>('/files/presigned-upload', body),
  /** `objectKey` phải đúng khoá link PUT đã cấp. Trả trạng thái xác minh */
  register: (body: RegisterFileRequest) => apiPost<FileView>('/files', body),
  /** Xác minh lại tệp còn PENDING_VERIFICATION. Tệp đã xong thì trả nguyên */
  verify: (fileId: string) => apiPost<FileView>(`/files/${encode(fileId)}/verify`),
}

export const notificationService = {
  list: () => apiGet<CustomerNotification[]>('/customers/me/after-sales/notifications'),
  markRead: (id: string) => apiPost<CustomerNotification>(`/customers/me/after-sales/notifications/${encode(id)}/read`),
}
const packagePayments = (projectId: string) =>
  `/technicians/me/after-sales/projects/${encode(projectId)}/package-payments`

/**
 * Đơn gói (bảo trì, bảo vệ thiên tai) khách mua riêng và chọn trả tiền mặt, trên công trình mình phụ trách. Kỹ thuật viên của công
 * trình xác nhận đã nhận tiền: gói được ghi đã trả và kích hoạt ngay. Người khác nhận 404
 */
export const techPackagePaymentService = {
  /** Đơn đang chờ xác nhận tiền mặt */
  list: (projectId: string) => apiGet<PackagePaymentView[]>(packagePayments(projectId)),
  get: (projectId: string, attemptId: string) =>
    apiGet<PackagePaymentView>(`${packagePayments(projectId)}/${encode(attemptId)}`),
  confirmCash: (projectId: string, attemptId: string, body: CashConfirmRequest) =>
    apiPost<PackagePaymentView>(`${packagePayments(projectId)}/${encode(attemptId)}/cash/confirm`, body),
}

const techAfterSalesProject = (projectId: string) => `/technicians/me/after-sales/projects/${encode(projectId)}`

/**
 * Kỹ thuật viên đặt gói theo tấm pin cho khách của công trình mình phụ trách: tấm pin, số tấm còn mua được và gói đang bán do backend
 * tính; giá là đơn giá backend nhân số tấm. Người không phụ trách công trình nhận 404
 */
export const techPackageOrderService = {
  panelCoverage: (projectId: string) =>
    apiGet<PanelEligibilityView>(`${techAfterSalesProject(projectId)}/panel-coverage`),
  order: (projectId: string, body: TechnicianPackageOrderRequest) =>
    apiPost<PackagePurchaseView>(`${techAfterSalesProject(projectId)}/package-orders`, body),
}

/** Công trình lắp đặt được giao; chỉ kỹ thuật viên của phân công đang hiệu lực làm được, người khác nhận 404 */
const installationPath = (id: string) => `/technicians/me/installation-projects/${encode(id)}`

export const techInstallationService = {
  list: () => apiGet<InstallationProject[]>('/technicians/me/installation-projects'),
  get: (id: string) => apiGet<InstallationProject>(installationPath(id)),
  accept: (id: string, revision: number) =>
    apiPost<InstallationProject>(`${installationPath(id)}/accept`, { expectedRevision: revision }),
  /** Lý do bắt buộc, quản lý thấy lý do */
  decline: (id: string, revision: number, reason: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/decline`, { reason, expectedRevision: revision }),
  /** SCHEDULED → IN_PROGRESS, không có thân. Backend kiểm hợp đồng (ký đủ, đã đặt cọc), khảo sát Lắp được, đã nhận nhiệm vụ */
  start: (id: string) => apiPost<InstallationProject>(`${installationPath(id)}/start`),
  addPhoto: async (id: string, image: PickedImage) => {
    const fileId = await uploadImage(image, 'INSTALLATION_EVIDENCE')
    return apiPost<InstallationProject>(`${installationPath(id)}/evidence`, { fileId, caption: null })
  },
  photoUrl: (id: string, evidenceId: string) =>
    apiGet<SignedFileUrl>(`${installationPath(id)}/evidence/${encode(evidenceId)}/url?disposition=inline`),
  /**
   * Từng thiết bị có serial hoặc lô đếm số. `key`: Idempotency-Key của một lần bấm ghi; gửi lại đúng key + thân lệnh khi lỗi mạng
   * thì không ghi trùng. Vượt số lượng hợp đồng (tấm pin, inverter) thì 409 INSTALLATION_ASSET_QUANTITY_EXCEEDED
   */
  addAssets: (id: string, assets: unknown[], key: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/assets`, { assets }, { 'Idempotency-Key': key }),
  /**
   * Nhiều serial của một sản phẩm: `serialNumbers` (danh sách) hoặc `range` (dải liên tục), tối đa 500 serial; mỗi serial thành một
   * thiết bị. Ghi hết hoặc không ghi gì; cùng luật Idempotency-Key và số lượng như `addAssets`
   */
  addSerialBatch: (id: string, body: Record<string, unknown>, key: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/assets/serial-batch`, body, { 'Idempotency-Key': key }),
  /** Sửa một dòng ghi nhầm: gửi đủ giá trị mới, không gửi bảo hành */
  correctAsset: (id: string, assetId: string, body: unknown) =>
    apiPut<InstallationProject>(`${installationPath(id)}/assets/${encode(assetId)}`, body),
  removeAsset: (id: string, assetId: string, revision: number, reason: string) =>
    apiDelete<InstallationProject>(
      `${installationPath(id)}/assets/${encode(assetId)}?revision=${revision}&reason=${encodeURIComponent(reason)}`,
    ),
  /** Hợp đồng so với thực tế; tải không ghi gì */
  contracted: (id: string) => apiGet<ContractedEquipment>(`${installationPath(id)}/contracted-equipment`),
  recordMaterial: (id: string, body: { revision: number; productId: string; quantity: number; note: string | null }) =>
    apiPost<ContractedEquipment>(`${installationPath(id)}/materials`, body),
  correctMaterial: (id: string, usageId: string, body: { revision: number; quantity: number; reason: string }) =>
    apiPut<ContractedEquipment>(`${installationPath(id)}/materials/${encode(usageId)}`, body),
  removeMaterial: (id: string, usageId: string, revision: number, reason: string) =>
    apiDelete<ContractedEquipment>(
      `${installationPath(id)}/materials/${encode(usageId)}?revision=${revision}&reason=${encodeURIComponent(reason)}`,
    ),
  /**
   * Cần ảnh của lượt hiện tại, tấm pin và inverter, thiết bị khớp hợp đồng (hoặc đã được duyệt), không vượt số lượng, mọi tấm pin và
   * inverter có serial (409 INSTALLATION_SERIALS_REQUIRED kèm `details.unidentified`). Xong thì chờ khách nghiệm thu, chưa phải hoàn thành
   */
  report: (id: string, revision: number, completionReport: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/completion-report`, {
      completionReport,
      expectedRevision: revision,
    }),
}

const visitPath = (id: string) => `/technicians/me/after-sales/visits/${encode(id)}`

/** Buổi hẹn sau bán giao cho kỹ thuật viên đang đăng nhập */
export const visitService = {
  list: () => apiGet<AfterSalesVisit[]>('/technicians/me/after-sales/visits'),
  get: (id: string) => apiGet<AfterSalesVisit>(visitPath(id)),
  /** Nhận, hoặc từ chối kèm lý do (quản lý xếp người khác) */
  respond: (id: string, accept: boolean, reason: string | null) =>
    apiPost<AfterSalesVisit>(`${visitPath(id)}/respond`, { accept, reason }),
  /** Sớm nhất 2 giờ trước giờ hẹn; báo giá có tiền phải được khách trả trước */
  start: (id: string) => apiPost<AfterSalesVisit>(`${visitPath(id)}/start`),
  addPhoto: async (id: string, image: PickedImage) => {
    const fileId = await uploadImage(image, 'SERVICE_EVIDENCE')
    return apiPost<AfterSalesVisit>(`${visitPath(id)}/evidence`, { fileId, caption: null })
  },
  photoUrl: (id: string, evidenceId: string) =>
    apiGet<SignedFileUrl>(`${visitPath(id)}/evidence/${encode(evidenceId)}/url?disposition=inline`),
  /** Cần ít nhất một ảnh của buổi này */
  reportInspection: (id: string, body: unknown) => apiPost<AfterSalesVisit>(`${visitPath(id)}/inspection`, body),
  reportWork: (id: string, body: unknown) => apiPost<AfterSalesVisit>(`${visitPath(id)}/work-report`, body),
  /** Danh mục mã lỗi đang dùng theo nhóm (loại thiết bị hoặc INSTALLATION) */
  faults: (scope: string, search: string) =>
    apiGet<{ items: DiagnosticFaultView[]; totalItems: number }>(
      `/technicians/me/after-sales/diagnostic-faults?scope=${encode(scope)}&search=${encode(search)}&page=1&pageSize=50`,
    ),
  /** Cam kết bảo hành theo hợp đồng, kết quả đánh giá từng hạng mục và trạng thái yêu cầu */
  warrantyContext: (id: string) => apiGet<VisitWarrantyContextView>(`${visitPath(id)}/warranty-context`),
  /** Xem trước đánh giá bảo hành; không lưu gì, không phải quyết định */
  evaluateWarranty: (id: string, assetId: string | null, faultCode: string) =>
    apiPost<WarrantyEvaluationView>(`${visitPath(id)}/warranty-evaluation`, { assetId, faultCode }),
  /** Sửa mã lỗi / cách sửa của hạng mục chưa quyết định (kể cả hạng mục cần sửa chẩn đoán); backend tự xét lại bảo hành */
  correctDiagnosis: (id: string, itemId: string, body: DiagnosisCorrectionRequest) =>
    apiPut<VisitWarrantyContextView>(`${visitPath(id)}/items/${encode(itemId)}/diagnosis`, body),
  /**
   * Ghi một dữ kiện kiểm tra (điều kiện, loại trừ, bằng chứng, nguyên nhân lỗi, điều kiện đổi mới); backend tự quyết định bảo hành và trả
   * lại bối cảnh bảo hành. 409 AFTER_SALES_STALE_REVISION (`details.currentRevision`), AFTER_SALES_REPLACEMENT_ENTITLEMENT_FINALIZED
   */
  recordFact: (id: string, itemId: string, body: PolicyFactRequest) =>
    apiPost<VisitWarrantyContextView>(`${visitPath(id)}/items/${encode(itemId)}/facts`, body),
  /** Xét lại bảo hành các hạng mục chưa quyết định theo dữ kiện đã có (sau khi kích hoạt bảo hành, hoặc yêu cầu lập trước bản này) */
  reevaluateEntitlement: (id: string) =>
    apiPost<ItemEntitlementOutcomeView[]>(`${visitPath(id)}/entitlement-evaluation`),
  /** Lỗi phát hiện thêm khi đang sửa: backend tự xét bảo hành như hạng mục khác, việc sửa vẫn tiếp tục */
  addSupplementaryItem: (id: string, body: unknown) =>
    apiPost<AfterSalesVisit>(`${visitPath(id)}/supplementary-items`, body),
  /**
   * "Bắt đầu làm" sau khi kiểm tra và ở lại công trình. Không còn thời gian dự kiến (backend 9b9a1c5 bỏ qua `estimatedMinutes`). 409
   * AFTER_SALES_PAYMENT_REQUIRED (chưa READY_FOR_WORK), AFTER_SALES_PARTS_UNAVAILABLE, AFTER_SALES_REPAIR_TIME_INSUFFICIENT (hết giờ buổi hẹn)
   */
  continueRepair: (id: string, partsAvailable: boolean) =>
    apiPost<AfterSalesVisit>(`${visitPath(id)}/continue-repair`, { partsAvailable }),
  /** Thôi chờ: kết thúc buổi, quản lý hẹn buổi sửa riêng */
  finishWaiting: (id: string, note: string | null) => apiPost<AfterSalesVisit>(`${visitPath(id)}/finish`, { note }),
  /** Khách vắng hoặc không làm được: không tính tiền, quản lý hẹn lại */
  reportAbsence: (id: string, note: string | null) => apiPost<AfterSalesVisit>(`${visitPath(id)}/absence`, { note }),
  /** Phiếu nhận thiết bị của yêu cầu có buổi hẹn này, cũ trước */
  pickups: (id: string) =>
    apiGet<PickupReceipt[]>(`${visitPath(id)}/pickup-receipts`).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return []
      throw e
    }),
  /** Mỗi thiết bị 2 ảnh mới (thiết bị, tem serial); khách xác nhận phiếu rồi thiết bị mới tính là đã rời công trình */
  createPickup: (id: string, body: unknown) => apiPost<PickupReceipt>(`${visitPath(id)}/pickup-receipts`, body),
  /** Rút phiếu khách chưa xác nhận */
  cancelPickup: (id: string, receiptId: string, reason: string) =>
    apiPost<PickupReceipt>(`${visitPath(id)}/pickup-receipts/${encode(receiptId)}/cancel`, { reason }),
  /** Lắp lại thiết bị đã sửa (serial cũ) hoặc thiết bị thay thế đã duyệt (serial mới), kèm 2 ảnh */
  returnItem: (id: string, pickupItemId: string, body: unknown) =>
    apiPost<PickupReceipt>(`${visitPath(id)}/pickup-items/${encode(pickupItemId)}/return`, body),
  /**
   * Khách mua thiết bị mới thay cho thiết bị không sửa được: mở yêu cầu khảo sát và lịch khảo sát (đã nhận, của mình) cho luồng lắp đặt.
   * Không có thân; lần mua đang mở thì trả lại đúng mã cũ (`created` false)
   */
  startReplacementPurchase: (id: string, pickupItemId: string) =>
    apiPost<ReplacementPurchaseView>(`${visitPath(id)}/pickup-items/${encode(pickupItemId)}/replacement-purchase`),
  /** Thiết bị hư / đã chẩn đoán của công trình kèm việc tiếp theo do backend tính (9bff5a9) */
  damagedDevices: (id: string) => apiGet<DamagedDeviceView[]>(`${visitPath(id)}/damaged-devices`),
  /**
   * Ghi thiết bị hư theo serial đọc trên thiết bị, hạng mục đã chẩn đoán của thiết bị đó, tình trạng, nguyên nhân và 1–10 ảnh của chính buổi
   * này. Chỉ trong buổi đang làm (buổi kiểm tra: sau khi báo kết quả và ở lại công trình)
   */
  recordDamage: (
    id: string,
    body: { serialNumber: string; itemId: string; physicalCondition: string; reason: string; evidenceIds: string[] },
  ) => apiPost<DamagedDeviceView>(`${visitPath(id)}/damaged-devices`, body),
  /** Khách đồng ý mua thiết bị mới (hợp đồng mới, luồng 2). Lần mua đang mở thì trả lại đúng lần đó với `created` false */
  startDevicePurchase: (
    id: string,
    assetId: string,
    body: { itemId: string; customerAgreed: true; note: string | null },
  ) =>
    apiPost<OnSiteReplacementPurchaseView>(
      `${visitPath(id)}/damaged-devices/${encode(assetId)}/replacement-purchase`,
      body,
    ),
  /** Khách không mua: ghi lý do; thiết bị vẫn hư, hạng mục thay có phí đóng lại không tính tiền */
  declineDevicePurchase: (id: string, assetId: string, body: { itemId: string; reason: string }) =>
    apiPost<DamagedDeviceView>(
      `${visitPath(id)}/damaged-devices/${encode(assetId)}/replacement-purchase/decline`,
      body,
    ),
  /** Ghi serial thật của một thiết bị trong lô ghi theo số lượng (lô 100 thành 99 + 1), kèm 2 ảnh */
  identifyDevice: (id: string, body: unknown) =>
    apiPost<IdentifiedDevice>(`${visitPath(id)}/device-identifications`, body),
  /** So serial trên tem với công trình của buổi hẹn */
  checkSerial: (id: string, serialNumber: string) =>
    apiPost<SerialCheck>(`${visitPath(id)}/serial-checks`, { serialNumber, manufacturer: null }),
}

const servicePath = '/customers/me/after-sales'

/** Bảo hành, sửa chữa của khách; chỉ làm được trên công trình đã bàn giao */
const repairQuotationPath = (id: string) => `/technicians/me/after-sales/quotations/${encode(id)}`

/** Báo giá sửa chữa, câu trả lời của khách và thu tiền tại công trình. Backend tính mọi số tiền */
export const repairQuotationService = {
  issue: (requestId: string, body: unknown) =>
    apiPost<ServiceRequest>(`/technicians/me/after-sales/requests/${encode(requestId)}/quotations`, body),
  decide: (id: string, decision: 'AGREED' | 'DECLINED', note: string | null) =>
    apiPost<ServiceRequest>(`${repairQuotationPath(id)}/on-site-decision`, { decision, note }),
  payment: (id: string) => apiGet<ServiceQuotationPaymentView>(`${repairQuotationPath(id)}/payment`),
  startPayment: (id: string, method: 'ONLINE' | 'CASH') =>
    apiPost<unknown>(`${repairQuotationPath(id)}/payment`, { method }),
  cancelPayment: (id: string) => apiPost<unknown>(`${repairQuotationPath(id)}/payment/cancel`),
  /** Kỹ thuật viên có buổi hẹn trên yêu cầu xác nhận đã nhận tiền mặt: báo giá thành đã trả, được làm ngay */
  confirmCash: (id: string, body: CashConfirmRequest) =>
    apiPost<ServiceQuotationPaymentView>(`${repairQuotationPath(id)}/payment/cash/confirm`, body),
  /** Khách xem kết quả tại chỗ và đồng ý: kỹ thuật viên ghi lại lời khách */
  confirmCompletion: (requestId: string, note: string) =>
    apiPost<ServiceRequest>(`/technicians/me/after-sales/requests/${encode(requestId)}/completion-confirmation`, {
      note,
      evidenceFileIds: [],
    }),
}

export const serviceRequestService = {
  list: () => apiGet<ServiceRequestSummary[]>(`${servicePath}/requests`),
  /** View yêu cầu không có phiếu nhận thiết bị: tải riêng rồi gắn vào `equipmentPickups` */
  get: async (id: string) => {
    const [request, pickups] = await Promise.all([
      apiGet<ServiceRequest>(`${servicePath}/requests/${encode(id)}`),
      // Server chưa có phần mang thiết bị đi sửa thì trả 404: coi như chưa có phiếu
      apiGet<PickupReceipt[]>(`${servicePath}/requests/${encode(id)}/pickup-receipts`).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return []
        throw e
      }),
    ])
    return { ...request, equipmentPickups: request.equipmentPickups ?? pickups }
  },
  warranty: (projectId: string) => apiGet<WarrantyView>(`${servicePath}/installations/${encode(projectId)}/warranty`),
  /** Mô tả ít nhất 5 ký tự; thiết bị nghi bị lỗi và ảnh không bắt buộc */
  createFault: async (body: {
    projectId: string
    description: string
    suspectedAssetId: string | null
    /** STORM | FLOOD | LIGHTNING khi khách báo hỏng do thiên tai; backend xét gói bảo vệ */
    disasterType: string | null
    incidentOccurredAt: string | null
    photos: PickedImage[]
  }) => {
    const evidenceFileIds: string[] = []
    for (const photo of body.photos) evidenceFileIds.push(await uploadImage(photo, 'SERVICE_EVIDENCE'))
    return apiPost<ServiceRequest>(`${servicePath}/fault-requests`, {
      projectId: body.projectId,
      description: body.description,
      suspectedAssetId: body.suspectedAssetId,
      disasterType: body.disasterType,
      incidentOccurredAt: body.incidentOccurredAt,
      evidenceFileIds,
    })
  },
  /** Đồng ý giờ hẹn quản lý đề xuất khi giờ đó khác giờ khách chọn */
  confirmAppointment: (id: string) =>
    apiPost<ServiceRequest>(`${servicePath}/requests/${encode(id)}/confirm-appointment`),
  /** Nghiệm thu: đồng ý, hoặc không đồng ý kèm lý do (thành khiếu nại cho quản lý xét) */
  decideCompletion: (id: string, accept: boolean, reason: string | null) =>
    apiPost<ServiceRequest>(`${servicePath}/requests/${encode(id)}/completion`, { accept, reason }),
  /** Khách xác nhận đã giao các thiết bị trong phiếu cho kỹ thuật viên mang đi sửa */
  acknowledgePickup: (receiptId: string, note: string | null) =>
    apiPost<PickupReceipt>(`${servicePath}/pickup-receipts/${encode(receiptId)}/acknowledge`, { note }),
  /** Khách xác nhận đã nhận lại thiết bị (đã sửa, đã thay, hoặc trả nguyên trạng). Gửi lại không đổi gì */
  /**
   * Đặt lịch trả / lắp lại thiết bị đã sẵn sàng (`canBookReturn`): giờ khách muốn, Smart Solar xếp buổi. 409 AFTER_SALES_RETURN_NOT_READY,
   * AFTER_SALES_RETURN_ALREADY_BOOKED (đã có buổi hẹn đang mở). Trả lại các phiếu nhận của yêu cầu
   */
  bookReturn: (requestId: string, body: { pickupItemIds: string[]; preferredStartsAt: string; note: string | null }) =>
    apiPost<PickupReceipt[]>(`${servicePath}/requests/${encode(requestId)}/equipment-return-booking`, body),
  acknowledgeReturn: (pickupItemId: string, note: string | null) =>
    apiPost<PickupReceipt>(`${servicePath}/pickup-items/${encode(pickupItemId)}/return-acknowledgement`, { note }),
  repairWarranties: (id: string) =>
    apiGet<RepairWarrantyView[]>(`${servicePath}/requests/${encode(id)}/repair-warranties`),
  photoUrl: (id: string, evidenceId: string) =>
    apiGet<SignedFileUrl>(
      `${servicePath}/requests/${encode(id)}/evidence/${encode(evidenceId)}/url?disposition=inline`,
    ),
}

/**
 * Gói bảo vệ thiên tai mua riêng của khách (luồng 4). Chỉ gọi bằng phiên khách.
 * Mua chỉ tạo đơn chờ trả: gói chỉ có hiệu lực khi backend báo lần thanh toán PAID
 */
export const packageService = {
  list: (kind: string) => apiGet<CustomerPackageView[]>(`${servicePath}/packages?kind=${encode(kind)}`),
  /** Hợp đồng của khách để chọn công trình mua gói */
  contracts: () => apiGet<CustomerContractSummary[]>('/customers/me/contracts'),
  /** 404 AFTER_SALES_PROJECT_NOT_FOUND khi hợp đồng không phải của khách */
  panelCoverage: (contractId: string) =>
    apiGet<PanelEligibilityView>(`${servicePath}/contracts/${encode(contractId)}/panel-coverage`),
  /** Bản công bố tấm đang ở ngoài công trình của lựa chọn (chỉ đọc, không tạo gì); không có tấm nào thì token null */
  disclosure: (contractId: string, assetIds: string[]) =>
    apiPost<PackageDisclosureView>(`${servicePath}/contracts/${encode(contractId)}/package-disclosures`, { assetIds }),
  purchase: (body: PackagePurchaseRequest) => apiPost<PackagePurchaseView>(`${servicePath}/purchases`, body),
  /** Backend đối soát với PayOS mỗi lần đọc khi link còn mở */
  payment: (attemptId: string) => apiGet<CustomerPaymentAttemptView>(`${servicePath}/payments/${encode(attemptId)}`),
  subscriptions: () => apiGet<PackageSubscriptionView[]>(`${servicePath}/subscriptions`),
  /** Chỉ đơn chưa trả tiền huỷ được; đã trả thì backend trả 409 AFTER_SALES_PAID_CANCELLATION_UNSUPPORTED */
  cancel: (subscriptionId: string, reason: string) =>
    apiPost<PackageSubscriptionView>(`${servicePath}/subscriptions/${encode(subscriptionId)}/cancel`, { reason }),
}
