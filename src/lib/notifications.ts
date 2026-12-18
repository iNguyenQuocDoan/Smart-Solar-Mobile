// Thông báo của khách (GET /customers/me/after-sales/notifications), nhãn giống web (smart-solar src/common/afterSales.ts).
// `message` của backend là tiếng Anh nên chỉ hiện nhãn theo `type`

const TYPES: Record<string, string> = {
  VISIT_SCHEDULED: 'Đã có lịch hẹn kỹ thuật viên',
  // Thông báo cũ của buổi bảo trì định kỳ (đã ngừng): chỉ để đọc, không mời đặt lại
  VISIT_MISSED: 'Buổi hẹn kỹ thuật viên chưa làm được',
  COVERAGE_DECIDED: 'Đã có kết quả bảo hành của các hạng mục',
  CLAIM_DECIDED: 'Đã có kết quả xét hỗ trợ thiên tai tự động',
  QUOTATION_ISSUED: 'Có báo giá mới chờ bạn duyệt',
  QUOTATION_PAID: 'Đã nhận tiền báo giá',
  QUOTATION_EXPIRED: 'Báo giá đã hết hạn',
  NO_FAULT_FOUND: 'Kỹ thuật viên không thấy lỗi, mời bạn xác nhận',
  ACCEPTANCE_REQUESTED: 'Đã làm xong, mời bạn nghiệm thu',
  ACCEPTANCE_REMINDER: 'Nhắc nghiệm thu kết quả',
  DISPUTE_REVIEWED: 'Đã xem ý kiến của bạn về kết quả',
  REQUEST_DUPLICATE: 'Yêu cầu đã được gộp vào yêu cầu khác',
  CANCELLATION_APPROVED: 'Yêu cầu huỷ đã được duyệt',
  CANCELLATION_REJECTED: 'Yêu cầu huỷ không được duyệt',
  WORK_STOPPED: 'Việc sửa chữa đã dừng',
  SERVICE_NOT_FULFILLED: 'Smart Solar chưa xếp được lịch, yêu cầu đã huỷ',
  PACKAGE_PAID: 'Đã nhận tiền gói dịch vụ',
  PACKAGE_ACTIVE: 'Gói dịch vụ bắt đầu hiệu lực',
  PACKAGE_EXPIRING: 'Gói dịch vụ sắp hết hạn',
  // Bảo trì định kỳ đã ngừng: thông báo cũ chỉ để đọc, không mở màn nào
  MAINTENANCE_DUE: 'Nhắc lịch bảo trì định kỳ (gói đã ngừng)',
  SURVEY_APPOINTMENT_BOOKED: 'Đã đặt lịch khảo sát',
  SURVEY_APPOINTMENT_CONFIRMED: 'Đã có kỹ thuật viên nhận lịch khảo sát',
  SURVEY_APPOINTMENT_RESCHEDULED: 'Lịch khảo sát đã được đổi giờ',
  SURVEY_TECHNICIAN_RELEASED: 'Kỹ thuật viên trả lại lịch khảo sát, đang tìm người khác',
  SURVEY_APPOINTMENT_CANCELLED: 'Lịch khảo sát đã bị huỷ',
  SURVEY_NOT_FEASIBLE: 'Địa điểm chưa đủ điều kiện lắp đặt, xem kết quả khảo sát',
  INSTALLATION_QUOTATION_ISSUED: 'Có báo giá lắp đặt',
  CONTRACT_CREATED_AFTER_PAYMENT: 'Đã nhận đủ tiền, hợp đồng đã được lập',
  CONTRACT_READY_FOR_PREVIEW: 'Hợp đồng đã lập, mời bạn đọc trước khi trả 30%',
  CONTRACT_DEPOSIT_RECEIVED: 'Đã nhận khoản 30%',
  CONTRACT_PAPER_SIGNED: 'Hợp đồng đã ký xong',
  INSTALLATION_ACCEPTANCE_REQUESTED: 'Công trình đã lắp xong, mời bạn nghiệm thu',
  CONTRACT_BALANCE_DUE: 'Khoản 70% đã đến hạn',
  CONTRACT_BALANCE_OVERDUE: 'Khoản 70% đã quá hạn',
  CONTRACT_FULLY_PAID: 'Đã trả đủ 100% hợp đồng',
  CONTRACT_AWAITING_SIGNATURE: 'Hợp đồng đã sẵn sàng, mời bạn ký',
  CONTRACT_SIGNED: 'Bản ký hợp đồng đã được duyệt, mời bạn thanh toán',
  CONTRACT_SIGNED_IN_APP: 'Hợp đồng đã đủ chữ ký trong app',
  CONTRACT_SIGNING_RESET_REQUESTED: 'Smart Solar đề nghị ký lại hợp đồng, mời bạn trả lời',
  CONTRACT_SIGNING_RESET_CONFIRMED: 'Đã ghi bạn đồng ý ký lại hợp đồng',
  CONTRACT_SIGNING_RESET_DECLINED: 'Đã ghi bạn không đồng ý ký lại hợp đồng',
  CONTRACT_READY_FOR_SIGNATURE: 'Hợp đồng đã sẵn sàng, mời bạn đọc và ký',
  CONTRACT_RETURNED_FOR_CORRECTION: 'Hợp đồng chưa được phê duyệt, Smart Solar sẽ gửi bản chỉnh sửa để bạn ký lại',
  CONTRACT_SIGNATURE_REJECTED: 'Bản ký hợp đồng chưa được duyệt, mời bạn ký lại',
  INSTALLATION_SCHEDULE_PLANNED: 'Kỹ thuật viên đã ghi ngày thi công dự kiến',
  INSTALLATION_SCHEDULE_CHANGED: 'Ngày thi công dự kiến đã đổi',
  INSTALLATION_SCHEDULE_RESCHEDULE_REQUIRED: 'Ngày thi công không xác nhận được, sẽ hẹn lại',
  INSTALLATION_SCHEDULE_CANCELLED: 'Lịch thi công dự kiến đã bị huỷ',
  INSTALLATION_SLOTS_OFFERED: 'Kỹ thuật viên đề xuất ngày thi công',
  INSTALLATION_SCHEDULED: 'Công trình đã có lịch lắp đặt',
  INSTALLATION_STARTED: 'Kỹ thuật viên đã bắt đầu lắp đặt',
  INSTALLATION_ACCEPTANCE_REQUIRED: 'Lắp đặt xong',
  INSTALLATION_COMPLETION_REPORTED: 'Kỹ thuật viên đã báo hoàn thành',
  INSTALLATION_COMPLETED: 'Công trình đã nghiệm thu và bàn giao',
  INSTALLATION_REWORK_REQUIRED: 'Công trình được làm lại theo yêu cầu',
  INSTALLATION_CANCELLED: 'Công trình lắp đặt đã bị huỷ',
  // Thông báo cũ: từ backend 9b9a1c5 không còn đổi thiết bị sau khi ký, chỉ còn đọc trong lịch sử
  EQUIPMENT_SUBSTITUTION_APPROVAL_REQUIRED: 'Thông báo cũ về thiết bị lắp khác hợp đồng',
  EQUIPMENT_SUBSTITUTION_RECORDED: 'Thông báo cũ: thiết bị lắp khác hợp đồng đã được ghi nhận',
  EQUIPMENT_PICKUP_ACKNOWLEDGEMENT_REQUESTED: 'Kỹ thuật viên mang thiết bị đi sửa, mời bạn xác nhận phiếu nhận',
  EQUIPMENT_RETURNED_TO_COMPANY: 'Thiết bị đã sửa xong, Smart Solar sẽ hẹn lắp lại',
  EQUIPMENT_REPLACEMENT_INITIATED: 'Thiết bị không sửa được, Smart Solar đang thay thiết bị khác',
  // Mã giữ để tương thích: không phải "đã duyệt", mà là thiết bị thay thế đã có, mời đặt lịch lắp
  EQUIPMENT_REPLACEMENT_APPROVED: 'Đã có thiết bị thay thế — đặt lịch lắp đặt',
  EQUIPMENT_READY_FOR_RETURN: 'Thiết bị đã sẵn sàng, mời bạn đặt lịch lắp lại',
  FREE_REPLACEMENT_ENTITLED: 'Thiết bị không sửa được, bạn được đổi mới miễn phí',
  EQUIPMENT_NOT_REPAIRED: 'Thiết bị không sửa được và không thuộc diện đổi mới miễn phí',
  // Thông báo cũ (đã ngừng): đề xuất thay thiết bị có phí
  REPLACEMENT_PROPOSED: 'Thông báo cũ: thiết bị không sửa được',
  // 9bff5a9: mở trong buổi hẹn tại công trình; làm tiếp theo luồng lắp đặt (khảo sát, báo giá, hợp đồng mới), không phải đặt lịch
  REPLACEMENT_PURCHASE_OPENED: 'Đã mở mua thiết bị mới thay thế (hợp đồng mới)',
  UNREPAIRED_RETURN_AUTHORIZED: 'Thiết bị không sửa được, Smart Solar sẽ trả lại nguyên trạng',
  // Thông báo cũ (trước 2026-12-12) vẫn còn trong lịch sử; ứng dụng không xử lý hoàn tiền nên không hứa hoàn tiền
  FAILED_REPAIR_REFUND_DUE: 'Sửa không thành công, Smart Solar sẽ liên hệ về khoản đã thanh toán',
  REFUND_SETTLED: 'Smart Solar đã xử lý xong khoản đã thanh toán',
}

export const notificationLabel = (type: string) => TYPES[type] ?? 'Có cập nhật mới'

/**
 * Màn trong app mở được từ thông báo; null là việc chỉ làm trên web (báo giá lắp đặt, lịch thi công) hoặc luồng đã ngừng (đề xuất
 * ngày thi công, bảo trì định kỳ) nên bấm vào chỉ đánh dấu đã đọc. Thông báo có `requestId` là của một yêu cầu bảo hành, sửa chữa; thông báo gói dịch vụ mở Gói của tôi
 */
export function notificationTarget(type: string, requestId: string | null = null): string | null {
  if (requestId) return `/customer/service/${encodeURIComponent(requestId)}`
  if (type.startsWith('CONTRACT_')) return '/customer/contracts'
  if (type.startsWith('PACKAGE_')) return '/customer/packages?tab=mine'
  if (type.startsWith('SURVEY_')) return '/customer/requests'
  if (type === 'INSTALLATION_QUOTATION_ISSUED' || type === 'INSTALLATION_SLOTS_OFFERED') return null
  if (type.startsWith('INSTALLATION_SCHEDULE_')) return null
  if (type.startsWith('INSTALLATION_') || type.startsWith('EQUIPMENT_SUBSTITUTION_')) return '/customer'
  return null
}
