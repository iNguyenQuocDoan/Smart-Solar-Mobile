import { ApiError, apiDelete, apiGet, apiPost, apiPut } from '@/lib/api/client'
import { uploadImage, type PickedImage } from '@/lib/api/files'
import type {
  ContractedEquipment,
  AcceptResult,
  AuthTokens,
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
  CustomerProject,
  EnergyMonitoring,
  FileView,
  InstallationProject,
  IotLatestReading,
  IotProjectDevice,
  IotReadingHistory,
  ProjectHandover,
  ListPage,
  OnSiteSurveyAttachmentRequest,
  OnSiteSurveyAttachmentUrlView,
  OnSiteSurveyRequest,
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
      if (error instanceof ApiError && error.status === 404) return null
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
  createProfile: (body: {
    customerType: 1 | 2
    companyName: string | null
    taxCode: string | null
    note: string | null
  }) => apiPost<{ customerId: string }>('/customers/me', body),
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
  getHandover: (id: string) => apiGet<ProjectHandover>(`/customers/me/installation-projects/${encode(id)}/handover`),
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
  /** Ghi giờ bắt đầu tại công trình (sớm nhất khoảng 2 giờ trước giờ hẹn) */
  start: (appointmentId: string) => apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/start`),
  /** Ghi đè số đo, vật cản, bảng vật tư. `revision` null khi chưa có biên bản */
  save: (appointmentId: string, body: OnSiteSurveyRequest) => apiPut<OnSiteSurveyView>(survey(appointmentId), body),
  /** Cần đã bắt đầu, đủ số đo bắt buộc và ít nhất một ảnh Mái. Lịch hẹn và yêu cầu chuyển sang đã khảo sát */
  complete: (appointmentId: string, revision: number) =>
    apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/complete`, { revision }),
  /** Gắn tệp ONSITE_SURVEY_EVIDENCE đã xác minh */
  addAttachment: (appointmentId: string, body: OnSiteSurveyAttachmentRequest) =>
    apiPost<OnSiteSurveyView>(`${survey(appointmentId)}/attachments`, body),
  removeAttachment: (appointmentId: string, attachmentId: string) =>
    apiDelete<OnSiteSurveyView>(`${survey(appointmentId)}/attachments/${encode(attachmentId)}`),
  attachmentUrl: (appointmentId: string, attachmentId: string) =>
    apiGet<OnSiteSurveyAttachmentUrlView>(
      `${survey(appointmentId)}/attachments/${encode(attachmentId)}/url?disposition=inline`,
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
  start: (id: string) => apiPost<InstallationProject>(`${installationPath(id)}/start`),
  addPhoto: async (id: string, image: PickedImage) => {
    const fileId = await uploadImage(image, 'INSTALLATION_EVIDENCE')
    return apiPost<InstallationProject>(`${installationPath(id)}/evidence`, { fileId, caption: null })
  },
  photoUrl: (id: string, evidenceId: string) =>
    apiGet<SignedFileUrl>(`${installationPath(id)}/evidence/${encode(evidenceId)}/url?disposition=inline`),
  /** `key`: Idempotency-Key của một lần bấm ghi; gửi lại đúng key + thân lệnh khi lỗi mạng thì không ghi trùng */
  addAssets: (id: string, assets: unknown[], key: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/assets`, { assets }, { 'Idempotency-Key': key }),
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
  /** Cần ảnh của lượt hiện tại, tấm pin và inverter; xong thì chờ quản lý nghiệm thu */
  report: (id: string, revision: number, completionReport: string) =>
    apiPost<InstallationProject>(`${installationPath(id)}/completion-report`, {
      completionReport,
      expectedRevision: revision,
    }),
}
