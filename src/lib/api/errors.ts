// The one place that turns a backend response into data or an ApiError. Every response is wrapped in
// `{ isSuccess, traceId, data, error: { code, message, details, fieldErrors } }`.
// No value imports through "@/" so `node --test` can load this file.

const messages: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'Email hoặc mật khẩu không chính xác, hoặc tài khoản chưa thể đăng nhập.',
  AUTH_REFRESH_TOKEN_INVALID: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  AUTH_FORBIDDEN: 'Tài khoản không có quyền xem nội dung này.',
  SURVEY_SLOT_UNAVAILABLE: 'Giờ vừa chọn không còn trống. Hãy chọn giờ khác.',
  INVALID_BOOKING_STATE: 'Lịch hẹn đã thay đổi. Hãy tải lại để xem trạng thái mới nhất.',
  PROPERTY_SITE_LOCATION_REQUIRED: 'Địa điểm chưa có mã phường, xã nên chưa thể xếp lịch khảo sát.',
  // Danh mục hành chính hiện hành (f302d0d bỏ tra cứu tên phường, xã cũ)
  ADMINISTRATIVE_LOCATION_SUPERSEDED:
    'Phường, xã này không còn hiệu lực. Chọn lại phường, xã hiện hành trong danh sách.',
  ADMINISTRATIVE_LOCATION_UNKNOWN: 'Phường, xã không có trong danh mục hiện hành. Chọn lại trong danh sách.',
  ADMINISTRATIVE_LOCATION_OUT_OF_SERVICE_AREA: 'Địa điểm nằm ngoài khu vực Smart Solar đang phục vụ.',
  CUSTOMER_ALREADY_EXISTS: 'Tài khoản đã có hồ sơ khách hàng.',
  PRE_SURVEY_INCOMPLETE: 'Bản đánh giá còn thiếu số liệu mặt lắp.',
  PRE_SURVEY_CONCURRENTLY_MODIFIED: 'Bản đánh giá vừa được sửa ở thiết bị khác. Hãy tải lại dữ liệu mới nhất.',
  PRE_SURVEY_NOT_EDITABLE: 'Bản đánh giá đã gửi nên không thể sửa tiếp.',
  PRE_SURVEY_ALREADY_SUBMITTED: 'Bản đánh giá này đã được gửi trước đó.',
  TECHNICIAN_NOT_ASSIGNED: 'Lịch này không còn được giao cho bạn.',
  APPOINTMENT_NOT_FOUND: 'Không tìm thấy lịch hẹn, hoặc lịch không còn giao cho bạn.',
  APPOINTMENT_ALREADY_TAKEN: 'Lịch này vừa có người nhận trước.',
  APPOINTMENT_CONCURRENCY_CONFLICT: 'Lịch hẹn vừa được thay đổi ở nơi khác. Hãy tải lại rồi thử lần nữa.',
  TECHNICIAN_SCHEDULE_CONFLICT: 'Bạn đã có lịch khác, hoặc chưa đủ thời gian nghỉ giữa hai việc, vào giờ này.',
  DAILY_LIMIT_REACHED: 'Bạn đã đủ số lịch trong ngày này.',
  OUTSIDE_WORKING_HOURS: 'Giờ hẹn nằm ngoài giờ làm của bạn.',
  TECHNICIAN_ON_LEAVE: 'Bạn đang nghỉ vào thời gian này.',
  TECHNICIAN_SCHEDULING_DISABLED: 'Bạn đang tắt nhận lịch.',
  TECHNICIAN_OUTSIDE_ZONE: 'Công trình không thuộc khu vực của bạn.',
  ONSITE_SURVEY_IN_PROGRESS: 'Buổi khảo sát đã bắt đầu nên không đổi được lịch này.',
  SCHEDULING_VALIDATION_FAILED: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
  SURVEY_REQUEST_CLOSED: 'Yêu cầu này đã đóng nên không thay đổi được nữa.',
  SURVEY_REQUEST_CONTRACT_EXISTS: 'Yêu cầu đã có hợp đồng nên không rút được. Liên hệ bộ phận kinh doanh.',
  SURVEY_REQUEST_APPOINTMENT_OPEN: 'Yêu cầu còn lịch khảo sát đang hẹn. Huỷ lịch trước rồi rút yêu cầu.',
  SURVEY_REQUEST_CLOSURE_CONFLICT: 'Báo giá của yêu cầu vừa thay đổi. Hãy tải lại rồi thử lần nữa.',
  SCHEMA_NOT_READY: 'Hệ thống đang cập nhật. Vui lòng thử lại sau ít phút.',
  NO_ZONE_COVERAGE: 'Phường, xã của công trình chưa có kỹ thuật viên nhận lịch. Hãy nhờ Smart Solar xếp kỹ thuật viên.',
  ZONE_NOT_SERVICEABLE: 'Khu vực của công trình đang tạm ngừng nhận lịch. Hãy nhờ Smart Solar xếp kỹ thuật viên.',
  NO_ZONE_TECHNICIAN: 'Khu vực của công trình chưa có kỹ thuật viên. Hãy nhờ Smart Solar xếp kỹ thuật viên.',
  NO_AVAILABLE_TECHNICIAN:
    'Kỹ thuật viên của khu vực đã kín lịch. Chọn ngày khác hoặc nhờ Smart Solar xếp kỹ thuật viên.',
  SCHEDULE_CONFLICT: 'Giờ này kỹ thuật viên của khu vực đã kín lịch. Chọn giờ khác.',
  DISPATCH_REQUEST_OPEN:
    'Yêu cầu đang chờ Smart Solar xếp kỹ thuật viên. Trả lời đề xuất hoặc huỷ yêu cầu xếp lịch trước.',
  DISPATCH_NOT_NEEDED: 'Khu vực của công trình đã có giờ trống vào các khung bạn chọn. Hãy đặt giờ trực tiếp.',
  DISPATCH_INVALID_STATE: 'Yêu cầu xếp kỹ thuật viên vừa đổi trạng thái. Hãy tải lại để xem.',
  DISPATCH_STALE_REVISION: 'Yêu cầu vừa được cập nhật. Hãy tải lại rồi thử lần nữa.',
  PROPOSAL_NOT_PENDING: 'Đề xuất này đã được trả lời hoặc không còn hiệu lực.',
  PROPOSAL_EXPIRED: 'Đề xuất đã hết hạn trả lời. Smart Solar sẽ gửi đề xuất khác.',
  INVALID_BOOKING_TIME: 'Khung giờ này không còn khả dụng, vui lòng chọn giờ khác',
  INSTALLATION_PROJECT_NOT_FOUND: 'Không tìm thấy công trình.',
  IOT_BINDING_NOT_FOUND: 'Công trình chưa gắn thiết bị đo.',
  IOT_VALIDATION_FAILED: 'Khoảng ngày hoặc số dòng cần tải chưa hợp lệ.',
  FEATURE_PENDING_MIGRATION: 'Chức năng này chưa được bật trên hệ thống.',
  IOT_STORAGE_UNAVAILABLE: 'Hệ thống giám sát tạm thời chưa phản hồi. Vui lòng thử lại sau.',
  VALIDATION_FAILED: 'Dữ liệu chưa hợp lệ. Vui lòng kiểm tra lại các ô được đánh dấu.',
  INVALID_STATE_TRANSITION: 'Trạng thái đã thay đổi nên không làm được thao tác này. Tải lại để xem trạng thái mới.',
  // Tải tệp lên kho (câu của web)
  FILE_INVALID_PURPOSE: 'Mục đích tải tệp không hợp lệ.',
  FILE_UPLOAD_NOT_ALLOWED: 'Tài khoản của bạn không được tải loại tệp này lên.',
  FILE_TYPE_NOT_ALLOWED: 'Loại tệp này không được nhận ở đây. Kiểm tra loại tệp và đuôi tên tệp.',
  FILE_TOO_LARGE: 'Tệp rỗng hoặc lớn hơn cỡ cho phép.',
  FILE_BUCKET_NOT_ALLOWED: 'Chức năng tải tệp đang tạm tắt. Liên hệ quản trị hệ thống.',
  FILE_INVALID_OBJECT_KEY: 'Vị trí lưu tệp không hợp lệ. Tải lại tệp.',
  FILE_ALREADY_REGISTERED: 'Tệp này đã được đăng ký. Tải lại tệp.',
  FILE_NOT_FOUND: 'Không tìm thấy tệp, hoặc tệp do tài khoản khác tải lên.',
  FILE_NOT_VERIFIED: 'Tệp chưa được xác minh nên chưa dùng được.',
  FILE_WRONG_PURPOSE: 'Tệp này được tải lên cho việc khác nên không dùng ở đây được.',
  FILE_NOT_OWNED: 'Tệp này do tài khoản khác tải lên.',
  FILE_ALREADY_LINKED: 'Ảnh này đã được gắn trước đó.',
  FILE_CONTENT_CHANGED: 'Tệp trên kho đã thay đổi sau khi xác minh nên không dùng được nữa.',
  FILE_STORAGE_UNAVAILABLE: 'Hệ thống chưa kiểm tra được tệp. Thử lại sau ít phút.',
  FILE_NOT_SIGNABLE: 'Không mở được tệp này.',
  FILE_OBJECT_MISSING: 'Tệp không còn trên kho lưu trữ (bị xoá hoặc đổi). Chọn lại tệp rồi thử lại.',
  STORAGE_NOT_CONFIGURED: 'Chức năng tải tệp đang tạm tắt. Liên hệ quản trị hệ thống.',
  STORAGE_UNAVAILABLE: 'Tạm thời chưa mở được tệp. Thử lại sau ít phút.',
  // Khảo sát tại công trình
  ONSITE_APPOINTMENT_NOT_FOUND: 'Không tìm thấy lịch khảo sát, hoặc lịch không còn giao cho bạn.',
  ONSITE_APPOINTMENT_NOT_CONFIRMED: 'Nhận lịch này trước rồi mới khảo sát được.',
  ONSITE_SURVEY_TOO_EARLY: 'Chưa tới giờ bắt đầu khảo sát. Bắt đầu được khi gần tới giờ hẹn.',
  ONSITE_SURVEY_NOT_FOUND: 'Bấm Bắt đầu khảo sát trước rồi mới thêm ảnh được.',
  ONSITE_SURVEY_ALREADY_COMPLETED: 'Khảo sát này đã hoàn thành. Muốn sửa thì gửi bổ sung biên bản kèm lý do.',
  ONSITE_SURVEY_NOT_COMPLETED: 'Biên bản chưa hoàn thành nên chưa bổ sung được. Sửa thẳng trên biên bản rồi lưu.',
  ONSITE_SURVEY_NOT_STARTED: 'Bấm Bắt đầu khảo sát tại công trình trước khi hoàn thành.',
  ONSITE_SURVEY_INCOMPLETE: 'Còn thiếu số đo bắt buộc. Điền các ô được đánh dấu rồi hoàn thành lại.',
  ONSITE_SURVEY_STALE_REVISION: 'Biên bản vừa được cập nhật ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  ONSITE_SURVEY_BOM_VALIDATION_FAILED:
    'Bảng vật tư có sản phẩm không còn bán, sai loại hoặc số lượng chưa đúng. Sửa các dòng được đánh dấu rồi thử lại.',
  ONSITE_SURVEY_EVIDENCE_REQUIRED: 'Cần ít nhất một ảnh loại Mái trước khi hoàn thành khảo sát.',
  ONSITE_SURVEY_ATTACHMENT_NOT_FOUND: 'Không tìm thấy ảnh này trong biên bản.',
  // Báo giá lắp đặt
  QUOTATION_NOT_FOUND: 'Không tìm thấy báo giá.',
  QUOTATION_SURVEY_NOT_COMPLETED: 'Kỹ thuật viên chưa hoàn thành khảo sát tại công trình nên chưa lập báo giá được.',
  QUOTATION_DRAFT_EXISTS: 'Yêu cầu này đã có một bản nháp báo giá. Đã tải lại, sửa tiếp bản đó.',
  QUOTATION_ACTIVE_EXISTS: 'Yêu cầu này đã có báo giá đã chốt. Lập bản sửa từ báo giá đó.',
  QUOTATION_NOT_DRAFT: 'Báo giá đã chốt nên không sửa được nữa. Lập bản sửa để đổi nội dung.',
  QUOTATION_NOT_ISSUED:
    'Báo giá này chưa chốt hoặc không còn chờ khách quyết định (đã có bản mới hoặc vừa thay đổi). Đã tải lại.',
  QUOTATION_EXPIRED: 'Báo giá đã hết hạn. Lập bản sửa để lấy giá danh mục hiện tại.',
  QUOTATION_INVALID_LINE:
    'Số liệu báo giá chưa hợp lệ: số lượng phải lớn hơn 0, đơn giá không âm, giảm giá không quá số tiền trước giảm và tổng phải lớn hơn 0.',
  QUOTATION_EMPTY: 'Thêm ít nhất một dòng trước khi chốt báo giá.',
  QUOTATION_STALE_REVISION: 'Báo giá vừa được cập nhật ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  QUOTATION_PRODUCT_UNAVAILABLE: 'Sản phẩm này đã ngừng bán hoặc không bán bằng VND. Chọn sản phẩm khác.',
  QUOTATION_ALREADY_ACCEPTED: 'Khách đã đồng ý báo giá này. Mở hợp đồng 30/70 để thu khoản 30%.',
  QUOTATION_PAYMENT_STARTED:
    'Đã mở thanh toán khoản 30% (hoặc đã nhận tiền) nên chưa ghi khách đổi ý được. Huỷ mã QR / bỏ chọn tiền mặt trước; tiền đã nhận thì không rút được.',
  QUOTATION_NOT_AGREED: 'Ghi khách đồng ý trước rồi mới mở thanh toán.',
  QUOTATION_CANNOT_REVISE: 'Không lập bản sửa được vì khách vừa đồng ý hoặc báo giá vừa thay đổi. Đã tải lại.',
  QUOTATION_SURVEY_CHANGED:
    'Biên bản khảo sát được bổ sung sau khi lập báo giá này nên báo giá không dùng tiếp được. Đã tải lại.',
  QUOTATION_SURVEY_NOT_FEASIBLE: 'Khảo sát chưa đủ điều kiện lắp đặt nên không lập báo giá được.',
  QUOTATION_REQUEST_CLOSED: 'Yêu cầu khảo sát đã đóng hoặc khách đã rút nên không làm tiếp báo giá được.',
  QUOTATION_PRICE_MISSING: 'Sản phẩm này chưa có giá trong danh mục nên chưa báo giá được. Nhờ quản trị cập nhật giá.',
  QUOTATION_SURVEY_NOT_FOUND:
    'Không tìm thấy yêu cầu khảo sát, hoặc bạn không phải kỹ thuật viên đã khảo sát yêu cầu này.',
  // Hợp đồng 30/70, thu từng khoản, hợp đồng giấy đã ký
  CONTRACT_NOT_FOUND: 'Không tìm thấy hợp đồng, hoặc bạn không phụ trách hợp đồng này.',
  CONTRACT_PAYMENT_PLAN_NOT_APPLICABLE:
    'Thao tác này không dùng cho hợp đồng này (hợp đồng trả 30/70 và hợp đồng trả 100% theo cách cũ có các bước khác nhau). Đã tải lại.',
  CONTRACT_INSTALLMENT_NOT_FOUND: 'Không tìm thấy khoản thanh toán này của hợp đồng.',
  CONTRACT_INSTALLMENT_NOT_PAYABLE:
    'Khoản này chưa trả được lúc này: hợp đồng cần được hai bên ký trước khi đặt cọc 30%, khoản 70% mở khi khách nghiệm thu.',
  CONTRACT_INSTALLMENT_ALREADY_PAID: 'Khoản này đã được thanh toán. Đã tải lại.',
  CONTRACT_PAYMENT_PLAN_AMOUNT_NOT_SUPPORTED: 'Tổng báo giá quá nhỏ để chia hai khoản 30% và 70%. Lập bản sửa.',
  // Khách đồng ý thì backend lập luôn hợp đồng 30/70; hợp đồng cần thời hạn bảo hành lắp đặt mặc định do quản trị cài
  CONTRACT_WARRANTY_REQUIRED:
    'Hệ thống chưa có thời hạn bảo hành lắp đặt mặc định nên chưa lập được hợp đồng. Báo quản trị thêm thời hạn bảo hành lắp đặt (đặt làm mặc định) trong cài đặt, rồi bấm Khách đồng ý lại.',
  CONTRACT_ALREADY_EXISTS:
    'Báo giá này đã có hợp đồng lập theo cách cũ nên không lập thêm hợp đồng 30/70 được. Báo kinh doanh hoặc quản lý xử lý hợp đồng đó.',
  CONTRACT_DEPOSIT_REQUIRED: 'Khoản 30% chưa được xác minh nên chưa tải hợp đồng giấy đã ký được.',
  CONTRACT_SIGNATURE_NOT_STARTED: 'Ghi số trang của hợp đồng giấy trước khi tải từng trang.',
  CONTRACT_SIGNATURE_SET_NOT_FOUND: 'Chưa có bộ trang hợp đồng giấy nào.',
  CONTRACT_SIGNED_PAGE_OUT_OF_RANGE: 'Số trang này nằm ngoài số trang đã khai.',
  CONTRACT_SIGNED_PAGES_INCOMPLETE: 'Còn thiếu trang nên chưa chốt được. Tải đủ các trang còn thiếu.',
  CONTRACT_SIGNATURE_ALREADY_FINALIZED: 'Các trang hợp đồng giấy đã được chốt nên không sửa được nữa.',
  CONTRACT_INVALID_STATE:
    'Hợp đồng vừa đổi trạng thái nên không làm được thao tác này. Đã tải lại để xem trạng thái mới.',
  CONTRACT_STALE_REVISION: 'Hợp đồng vừa được cập nhật ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  // Thanh toán PayOS / tiền mặt
  PAYMENT_CHECKOUT_IN_PROGRESS:
    'Đang có một lần thanh toán chưa xong cho gói cùng loại hoặc cho hợp đồng này. Thanh toán hoặc huỷ đơn đó trước.',
  PAYMENT_PROVIDER_NOT_CONFIGURED: 'Thanh toán trực tuyến đang tạm tắt. Liên hệ Smart Solar.',
  PAYMENT_PROVIDER_ERROR: 'PayOS chưa tạo được link thanh toán. Thử lại sau ít phút.',
  PAYMENT_AMOUNT_NOT_SUPPORTED: 'Số tiền thanh toán không hợp lệ hoặc vượt giới hạn của một lần thanh toán.',
  PAYMENT_TOO_MANY_ATTEMPTS: 'Bạn đã tạo nhiều link thanh toán trong ít phút. Chờ một lát rồi thử lại.',
  PAYMENT_ATTEMPT_NOT_FOUND: 'Không tìm thấy lần thanh toán này.',
  PAYMENT_CONTRACT_NOT_FOUND: 'Không tìm thấy hợp đồng.',
  PAYMENT_ALREADY_PAID: 'Khoản này đã được thanh toán (có thể bởi người khác hoặc với số tiền khác). Đã tải lại.',
  PAYMENT_CASH_SELECTED:
    'Khoản này đang chọn trả tiền mặt, hoặc lựa chọn tiền mặt vừa thay đổi. Đã tải lại trạng thái thanh toán.',
  PAYMENT_CASH_NOT_SELECTED:
    'Lần trả tiền mặt này đã huỷ, hết hạn, được thay bằng lần khác hoặc không phải tiền mặt. Đã tải lại.',
  PAYMENT_CASH_AMOUNT_MISMATCH: 'Số tiền không khớp với số phải thu của khoản này. Đã tải lại.',
  PAYMENT_CASH_ITEM_NOT_PAYABLE: 'Có hạng mục trong khoản này không còn thu được. Đã tải lại.',
  // Kỹ thuật viên được giao xác nhận đã nhận tiền mặt và khoản thành đã trả ngay; không còn phiếu thu, ảnh hay chờ duyệt. Hai mã
  // dưới vẫn giữ tên cũ "RECEIPT"
  PAYMENT_CASH_RECEIPT_DUPLICATE: 'Mã tham chiếu này đã dùng cho một lần trả tiền mặt khác. Đổi mã khác hoặc để trống.',
  PAYMENT_CASH_RECEIPT_CONTEXT_MISMATCH: 'Màn hình đã cũ: lần trả tiền mặt không khớp với khoản này. Đã tải lại.',
  PAYMENT_CASH_CONFIRMED_BY_TECHNICIAN: 'Tiền mặt do kỹ thuật viên phụ trách xác nhận khi nhận tiền.',
  ENDPOINT_RETIRED: 'Chức năng này đã đổi cách làm. Cập nhật ứng dụng lên bản mới rồi thử lại.',
  FORBIDDEN: 'Bạn không phụ trách việc này nên không làm được thao tác này.',
  // Lịch thi công đã thống nhất với khách
  INSTALLATION_SCHEDULE_NOT_FOUND: 'Không tìm thấy lịch thi công này.',
  INSTALLATION_SCHEDULE_CONTRACT_NOT_FOUND:
    'Không tìm thấy hợp đồng, hoặc bạn không phải kỹ thuật viên đã khảo sát công trình này.',
  INSTALLATION_SCHEDULE_CONTRACT_NOT_SIGNED: 'Chỉ hẹn được ngày thi công sau khi đã nhận khoản 30%.',
  INSTALLATION_SCHEDULE_AGREEMENT_REQUIRED: 'Ghi khách đã đồng ý ngày này thế nào và lúc nào.',
  INSTALLATION_SCHEDULE_REASON_REQUIRED: 'Ghi lý do.',
  INSTALLATION_SCHEDULE_INVALID:
    'Khoảng thời gian chưa hợp lệ: giờ bắt đầu phải ở tương lai, trước giờ kết thúc và trong giới hạn hẹn trước.',
  INSTALLATION_SCHEDULE_TECHNICIAN_INELIGIBLE:
    'Bạn không nhận được khoảng thời gian này (ngoài giờ làm, đang nghỉ, đã có việc khác hoặc ngoài khu vực).',
  INSTALLATION_SCHEDULE_INSTALLATION_STARTED:
    'Công trình đã bắt đầu thi công hoặc đã huỷ nên không đổi lịch ở đây được.',
  INSTALLATION_SCHEDULE_ASSIGNED_TO_OTHER_TECHNICIAN: 'Quản lý đã giao công trình này cho kỹ thuật viên khác.',
  INSTALLATION_SCHEDULE_STALE_REVISION: 'Lịch thi công vừa được đổi ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  INSTALLATION_SCHEDULE_NOT_LIVE: 'Lịch này đã được thay hoặc đã huỷ. Đã tải lại.',
  INSTALLATION_SCHEDULE_COVERAGE_UNAVAILABLE:
    'Khu vực của công trình hiện chưa có kỹ thuật viên phục vụ; quản lý sẽ sắp xếp lịch thi công.',
  // Lắp đặt của kỹ thuật viên
  INSTALLATION_INVALID_STATE: 'Công trình vừa đổi trạng thái nên chưa làm được thao tác này. Đã tải lại.',
  INSTALLATION_STALE_REVISION: 'Công trình vừa được cập nhật ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  INSTALLATION_REASON_REQUIRED: 'Ghi lý do.',
  INSTALLATION_ASSIGNMENT_NOT_PENDING: 'Phân công này không còn chờ bạn trả lời.',
  INSTALLATION_ASSIGNMENT_NOT_ACCEPTED: 'Chưa xác nhận nhiệm vụ.',
  INSTALLATION_TOO_EARLY_TO_START: 'Chưa tới ngày thi công nên chưa bắt đầu được.',
  INSTALLATION_SCHEDULE_EXPIRED: 'Đã hết khung giờ thi công. Báo quản lý xếp lại lịch trước khi bắt đầu.',
  INSTALLATION_CONTRACT_NOT_PAID: 'Hợp đồng chưa hoàn tất ký kết hoặc thanh toán đặt cọc.',
  INSTALLATION_SURVEY_NOT_VALID: 'Khảo sát chưa đủ điều kiện lắp đặt.',
  INSTALLATION_EVIDENCE_REQUIRED: 'Cần ít nhất một ảnh thi công của lượt này trước khi gửi báo cáo hoàn thành.',
  INSTALLATION_EVIDENCE_NOT_FOUND: 'Ảnh này không còn trong công trình. Kéo xuống để tải lại.',
  INSTALLATION_EVIDENCE_OBJECT_MISSING: 'Tệp ảnh không còn trên kho. Chụp hoặc tải lại ảnh này.',
  INSTALLATION_ASSETS_REQUIRED: 'Ghi tấm pin và inverter đã lắp trước khi gửi báo cáo hoàn thành.',
  INSTALLATION_DUPLICATE_SERIAL:
    'Serial đã được ghi trên hệ thống (ở công trình này hoặc công trình khác). Không có gì được ghi, kiểm tra lại nhãn.',
  INSTALLATION_ASSET_PRODUCT_VALIDATION_FAILED:
    'Sản phẩm không đúng loại thiết bị, hãng / model khác danh mục, hoặc thiết bị chưa chọn sản phẩm của hợp đồng. Chọn lại sản phẩm.',
  INSTALLATION_ASSET_QUANTITY_VALIDATION_FAILED: 'Số lượng chưa hợp lệ: ghi từ 1 đến 10.000 thiết bị.',
  INSTALLATION_SERIAL_BATCH_VALIDATION_FAILED: 'Danh sách hoặc dải serial chưa hợp lệ. Sửa ô được đánh dấu.',
  INSTALLATION_ASSET_QUANTITY_EXCEEDED:
    'Vượt số lượng của sản phẩm theo hợp đồng đã ký. Sửa hoặc xoá dòng ghi nhầm trước.',
  INSTALLATION_EQUIPMENT_NOT_CONTRACTED:
    'Thiết bị này không phải sản phẩm trong hợp đồng đã ký. Chỉ lắp và ghi đúng sản phẩm của hợp đồng; thiếu thiết bị thì chờ, không đổi sang sản phẩm khác.',
  INSTALLATION_CONTRACTED_EQUIPMENT_MISMATCH:
    'Thiết bị đã ghi chưa đúng sản phẩm và số lượng của hợp đồng đã ký. Lắp đúng thiết bị hợp đồng và sửa các dòng ghi.',
  INSTALLATION_SERIALS_REQUIRED: 'Còn tấm pin hoặc inverter chưa có serial. Bổ sung serial rồi gửi lại báo cáo.',
  INSTALLATION_ASSET_NOT_FOUND: 'Dòng thiết bị này không còn (có thể đã xoá). Đã tải lại.',
  INSTALLATION_ASSET_UNCHANGED: 'Thông tin không đổi so với lúc ghi.',
  INSTALLATION_ASSET_PROTECTED: 'Thiết bị này đã có bảo hành hoặc lịch sử sau bán nên không sửa, xoá được.',
  INSTALLATION_REWORK_SCHEDULE_REQUIRED: 'Chờ quản lý xếp lịch sửa lại rồi mới sửa được.',
  INSTALLATION_IDEMPOTENCY_KEY_REUSED: 'Lần lưu này trùng với một lần lưu khác. Bấm ghi lại một lần nữa.',
  INSTALLATION_IDEMPOTENCY_KEY_VALIDATION_FAILED: 'Không ghi được thiết bị. Mở lại màn này rồi thử lại.',
  INSTALLATION_MATERIAL_QUANTITY_VALIDATION_FAILED: 'Số lượng vật tư chưa hợp lệ: từ 0 đến 1.000.000, tối đa 3 số lẻ.',
  INSTALLATION_MATERIAL_PRODUCT_VALIDATION_FAILED:
    'Sản phẩm này không ghi như vật tư được (dịch vụ, hoặc thiết bị cần ghi ở mục Thiết bị đã lắp).',
  INSTALLATION_MATERIAL_ALREADY_RECORDED: 'Vật tư này đã có số ghi trước đó. Ghi lý do để sửa số.',
  INSTALLATION_MATERIAL_UNCHANGED: 'Số lượng không đổi so với lúc ghi.',
  INSTALLATION_MATERIAL_NOT_FOUND: 'Bản ghi vật tư này không còn (có thể đã bỏ). Đã tải lại.',
  AFTER_SALES_VALIDATION_FAILED: 'Dữ liệu chưa hợp lệ. Kiểm tra lại các ô đã nhập.',
  AFTER_SALES_INVALID_STATE: 'Buổi hẹn vừa đổi trạng thái nên không làm được thao tác này. Đã tải lại.',
  AFTER_SALES_STALE_REVISION: 'Dữ liệu vừa được cập nhật ở nơi khác. Đã tải lại, kiểm tra rồi thử lại.',
  AFTER_SALES_REASON_REQUIRED: 'Ghi lý do.',
  AFTER_SALES_PAYMENT_REQUIRED:
    'Chưa làm được: còn hạng mục thiếu thông tin bảo hành (bổ sung dữ kiện kiểm tra), hoặc khách chưa đồng ý và trả tiền báo giá.',
  AFTER_SALES_EVIDENCE_REQUIRED: 'Cần ít nhất một ảnh hiện trường của buổi này trước khi gửi báo cáo.',
  AFTER_SALES_ASSET_NOT_FOUND: 'Thiết bị đã chọn không thuộc công trình này.',
  AFTER_SALES_PROJECT_NOT_FOUND: 'Không tìm thấy công trình này trong tài khoản của bạn.',
  AFTER_SALES_NOT_HANDED_OVER: 'Công trình chưa bàn giao nên chưa báo lỗi được.',
  EQUIPMENT_PICKUP_RECEIPT_NOT_FOUND: 'Không tìm thấy phiếu nhận thiết bị này.',
  EQUIPMENT_PICKUP_ITEM_NOT_FOUND: 'Không tìm thấy thiết bị này trong phiếu nhận.',
  AFTER_SALES_REPLACEMENT_PURCHASE_EXISTS:
    'Hạng mục đã được báo giá, trả tiền hoặc làm xong trong yêu cầu sửa chữa: làm tiếp ở đó, không bán lần nữa.',
  // Thiết bị hư và mua thay thế tại công trình (9bff5a9)
  AFTER_SALES_DAMAGE_NOT_RECORDED: 'Ghi hư hỏng của thiết bị trước (serial, tình trạng, nguyên nhân, ảnh).',
  AFTER_SALES_REPAIR_POSSIBLE:
    'Cách sửa không phải thay thiết bị: sửa theo quy trình sửa chữa. Không sửa được thì chẩn đoán lại với cách sửa Thay thiết bị.',
  AFTER_SALES_ENTITLEMENT_UNRESOLVED: 'Bảo hành chưa được quyết định. Bổ sung thông tin của hạng mục rồi thử lại.',
  AFTER_SALES_FREE_REPLACEMENT_APPLICABLE: 'Bảo hành chịu thiết bị: thay theo quy trình bảo hành, không bán cho khách.',
  // Mã cũ, backend không còn trả: gói thiên tai không còn chặn mua thay thế
  AFTER_SALES_DISASTER_PROTECTION_APPLICABLE:
    'Gói bảo vệ thiên tai chỉ hỗ trợ chi phí sửa chữa. Tải lại để xem việc tiếp theo.',
  AFTER_SALES_DISASTER_REPLACEMENT_EXCLUDED:
    'Gói bảo vệ thiên tai chỉ hỗ trợ chi phí sửa chữa, không hỗ trợ thiết bị mới thay thế.',
  AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE:
    'Thiết bị mới không bán trong báo giá sửa chữa: khách mua thiết bị thay thế theo hợp đồng mới ở mục Thiết bị hư hỏng.',
  AFTER_SALES_PARTS_REQUIRE_CATALOG_PRICING:
    'Linh kiện chỉ tính giá theo danh mục do kỹ thuật viên chọn; báo giá ghi tổng chỉ gồm nhân công và vận chuyển.',
  AFTER_SALES_REPLACEMENT_PURCHASE_RACE: 'Lần mua của thiết bị này vừa được mở ở nơi khác. Đã tải lại.',
  SERVICE_EVIDENCE_NOT_FOUND: 'Có ảnh không thuộc buổi hẹn này. Chọn ảnh chụp trong buổi này.',
  AFTER_SALES_TECHNICIAN_UNAVAILABLE: 'Bạn đang có một lịch khác trùng giờ. Hoàn tất hoặc dời lịch đó rồi thử lại.',
  SERVICE_PACKAGE_DISCLOSURE_ACKNOWLEDGEMENT_REQUIRED:
    'Có tấm pin đang được mang đi sửa trong lựa chọn: khách cần đọc và xác nhận thông báo trên ứng dụng của khách.',
  SERVICE_PACKAGE_DISCLOSURE_CHANGED: 'Tình trạng thiết bị vừa thay đổi. Cần đọc và xác nhận lại thông báo.',
  AFTER_SALES_EQUIPMENT_ALREADY_OFF_SITE: 'Thiết bị này đang nằm trong một phiếu nhận khác.',
  AFTER_SALES_EQUIPMENT_OFF_SITE: 'Còn thiết bị mang đi sửa chưa lắp lại nên chưa làm được bước này.',
  AFTER_SALES_ASSET_NOT_SERIALISED:
    'Dòng này là lô ghi theo số lượng. Tách thiết bị khỏi lô (ghi serial) rồi mới mang đi được.',
  AFTER_SALES_SERIAL_MISMATCH: 'Serial không khớp. Kiểm tra đúng thiết bị rồi gõ lại.',
  AFTER_SALES_PICKUP_ACKNOWLEDGEMENT_REQUIRED:
    'Khách chưa xác nhận phiếu nhận thiết bị của buổi này. Nhờ khách xác nhận, hoặc rút phiếu nếu không mang đi nữa.',
  AFTER_SALES_LOT_IDENTIFICATION_INVALID: 'Chọn một lô đang dùng, chưa có serial, của công trình này.',
  AFTER_SALES_DUPLICATE_SERIAL: 'Đã có thiết bị khác cùng hãng và số serial này. Kiểm tra lại số serial.',
  AFTER_SALES_DIAGNOSIS_UNRESOLVED:
    'Có hạng mục chưa xác định được lỗi hoặc đang chờ sửa chẩn đoán. Làm rõ trước khi báo giá hay sửa.',
  AFTER_SALES_REPAIR_METHOD_NOT_APPROVED:
    'Không thay thiết bị được: thiết bị không có hạng mục được duyệt thay và được phép làm. Thiết bị khách mua mới lắp theo hợp đồng mới.',
  AFTER_SALES_REPAIR_POLICY_MISSING:
    'Chưa có chính sách bảo hành sửa chữa đang áp dụng nên chưa báo giá được. Báo quản lý.',
  AFTER_SALES_PARTIAL_REMEDY_UNDETERMINED:
    'Chưa tách được phần bảo hành chịu và phần khách trả của một hạng mục. Báo văn phòng Smart Solar.',
  AFTER_SALES_COVERED_COMPONENT_CHARGED: 'Báo giá đang tính tiền phần bảo hành đã chịu. Bỏ phần đó rồi gửi lại.',
  AFTER_SALES_REPLACEMENT_FUNDING_UNRESOLVED:
    'Chưa xác định thiết bị thay thế do bảo hành chịu hay khách trả. Báo văn phòng Smart Solar.',
  AFTER_SALES_REPLACEMENT_ENTITLEMENT_FINALIZED:
    'Quyền đổi mới của thiết bị đã được chốt khi ghi sửa không thành công; dữ kiện mới không làm thay đổi kết quả.',
  AFTER_SALES_REPLACEMENT_PRODUCT_BLOCKED:
    'Không xác định được sản phẩm gốc của thiết bị trong danh mục nên chưa thay miễn phí được. Báo văn phòng Smart Solar, không thay bằng sản phẩm khác.',
  AFTER_SALES_REPLACEMENT_PRODUCT_INCOMPATIBLE:
    'Thiết bị thay miễn phí phải đúng sản phẩm của thiết bị cũ (hãng, model theo danh mục). Kiểm tra lại thiết bị mới.',
  AFTER_SALES_RETURN_NOT_READY: 'Thiết bị chưa sẵn sàng để trả. Smart Solar sẽ báo khi thiết bị về.',
  AFTER_SALES_RETURN_ALREADY_BOOKED:
    'Yêu cầu đã có buổi hẹn đang mở; kỹ thuật viên sẽ trả thiết bị trong buổi đó. Xác nhận giờ hẹn hoặc liên hệ Smart Solar để đổi giờ.',
  AFTER_SALES_COVERAGE_DECIDED_AUTOMATICALLY: 'Hạng mục này được hệ thống tự xét bảo hành theo dữ kiện kiểm tra.',
  AFTER_SALES_FINANCIAL_RESOLUTION_PENDING: 'Còn khoản thanh toán đang được đối soát nên chưa kết thúc yêu cầu được.',
  AFTER_SALES_PAID_CANCELLATION_UNSUPPORTED:
    'Việc đã thanh toán không huỷ được trên ứng dụng. Smart Solar không xử lý hoàn tiền trong ứng dụng; liên hệ Smart Solar.',
  AFTER_SALES_EVALUATION_FACTS_MISSING: 'Còn dữ kiện kiểm tra chưa ghi nên chưa xét xong bảo hành.',
  AFTER_SALES_COVERAGE_NOT_SUPPORTED: 'Kết quả đánh giá bảo hành không cho phép cách tính chi phí này.',
  AFTER_SALES_REPAIR_TIME_INSUFFICIENT:
    'Đã hết giờ của buổi hẹn này. Kết thúc buổi, Smart Solar sẽ hẹn buổi sửa riêng.',
  AFTER_SALES_PARTS_UNAVAILABLE: 'Chưa có đủ vật tư. Kết thúc buổi, Smart Solar sẽ hẹn buổi sửa khi có vật tư.',
  SERVICE_QUOTATION_NOT_FOUND: 'Không tìm thấy báo giá sửa chữa này, hoặc bạn không phụ trách yêu cầu.',
  SERVICE_QUOTATION_EXPIRED: 'Báo giá sửa chữa đã hết hạn. Lập báo giá mới.',
  SERVICE_QUOTATION_PRODUCT_UNAVAILABLE:
    'Có sản phẩm đã ngừng bán, không bán bằng VND, hoặc khác loại với thiết bị được thay. Chọn sản phẩm khác.',
  QUOTATION_EQUIPMENT_REQUIRED:
    'Báo giá lắp đặt cần ít nhất một thiết bị trong danh mục (tấm pin, inverter, pin lưu trữ hoặc đồng hồ điện). Nhân công, vận chuyển, vật tư không đủ để lắp đặt.',
  CONTRACT_EQUIPMENT_REQUIRED:
    'Báo giá của hợp đồng không có thiết bị trong danh mục (tấm pin, inverter, pin lưu trữ hoặc đồng hồ điện). Sửa báo giá trong giỏ hàng rồi hoàn tất lại.',
  SERVICE_QUOTATION_PRICE_MISSING: 'Có sản phẩm chưa có giá trong danh mục. Đổi sản phẩm hoặc nhờ quản trị ghi giá.',
  SERVICE_ITEM_NOT_FOUND: 'Không tìm thấy hạng mục này. Đã tải lại.',
  SERVICE_VISIT_NOT_FOUND: 'Không tìm thấy buổi hẹn này, hoặc buổi không còn giao cho bạn.',
  SERVICE_REQUEST_NOT_FOUND: 'Không tìm thấy yêu cầu này, hoặc bạn không phụ trách yêu cầu.',
  DIAGNOSTIC_FAULT_NOT_FOUND: 'Không tìm thấy mã lỗi này trong danh mục. Chọn mã khác hoặc ghi chưa xác định.',
  DIAGNOSTIC_FAULT_NOT_APPLICABLE_VALIDATION_FAILED:
    'Mã lỗi không áp dụng cho thiết bị này hoặc đã ngừng dùng. Chọn mã khác, hoặc ghi chưa xác định.',
  // Duyệt kỹ thuật và ký hợp đồng trong app
  ONSITE_SURVEY_COMMERCIALLY_LOCKED:
    'Khách đã đồng ý báo giá hoặc hợp đồng đã lập từ biên bản này nên không bổ sung biên bản được nữa.',
  ONSITE_SURVEY_REQUEST_CLOSED: 'Yêu cầu khảo sát đã đóng nên không sửa biên bản được nữa.',
  CONTRACT_TECHNICAL_APPROVAL_REQUIRED: 'Hợp đồng cần được hoàn tất (đúng bản hiện tại) trước khi làm bước này.',
  CONTRACT_WARRANTY_POLICY_MISSING:
    'Có thiết bị hoặc phần thi công chưa có chính sách bảo hành đang áp dụng. Quản trị kích hoạt chính sách trên web rồi bấm Gửi cho khách để khách ký lại.',
  CONTRACT_SURVEY_NOT_FEASIBLE:
    'Biên bản khảo sát thiếu đánh giá kỹ thuật hoặc kết luận không lắp được nên chưa hoàn tất hợp đồng để ký được.',
  CONTRACT_SURVEY_CHANGED: 'Biên bản khảo sát đã đổi sau khi lập hợp đồng. Đã tải lại, kiểm tra rồi thử lại.',
  CONTRACT_PAYMENT_OPEN: 'Khoản 30% đang có thanh toán mở nên chưa sửa thông tin hợp đồng được.',
  CONTRACT_NOT_FINALIZED: 'Hợp đồng chưa được hoàn tất để ký.',
  CONTRACT_SIGNING_NOT_READY: 'Hợp đồng chưa đủ điều kiện ký. Xem các mục còn thiếu rồi thử lại.',
  CONTRACT_SIGNING_DOCUMENT_CHANGED: 'Nội dung hợp đồng vừa thay đổi. Đã tải lại, đọc lại bản mới rồi ký.',
  CONTRACT_SIGNING_ALREADY_SIGNED: 'Hợp đồng đã được ký ở bước này. Đã tải lại.',
  CONTRACT_SIGNING_TERMS_VALIDATION_FAILED: 'Cần đồng ý điều khoản của đúng phiên bản đang hiển thị.',
  CONTRACT_SIGNING_METHOD_CONFLICT: 'Hợp đồng đang ký theo cách khác (giấy hoặc trong app). Không ký lẫn hai cách.',
  CONTRACT_SIGNING_NOTHING_TO_RESET: 'Không có chữ ký nào cần ký lại. Đã tải lại.',
  CONTRACT_SIGNING_SESSION_MISMATCH: 'Phiên ký đã đổi. Đã tải lại, kiểm tra rồi làm lại.',
  CONTRACT_SIGNATURE_NOT_FOUND: 'Không tìm thấy chữ ký này.',
  CONTRACT_FINAL_DOCUMENT_NOT_FOUND: 'Chưa có bản PDF của hợp đồng này.',
  CONTRACT_FINAL_DOCUMENT_NOT_READY: 'Bản PDF chưa tạo xong. Chữ ký vẫn có hiệu lực, thử mở lại sau.',
}

const statusMessages: Record<number, string> = {
  400: 'Dữ liệu gửi lên chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  403: 'Bạn không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu yêu cầu.',
  409: 'Dữ liệu vừa thay đổi. Hãy tải lại và thử lần nữa.',
  429: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.',
  500: 'Hệ thống đang gặp sự cố. Vui lòng thử lại sau.',
  410: 'Chức năng này đã đổi cách làm. Cập nhật ứng dụng lên bản mới rồi thử lại.',
  // Thân yêu cầu quá 1 MiB (9a1b0f6); máy chủ có thể trả 413 không kèm phong bì ApiResponse
  413: 'Nội dung gửi lên quá lớn (tối đa 1 MB). Rút gọn rồi thử lại.',
  503: 'Hệ thống đang bảo trì. Vui lòng thử lại sau.',
}

export const NETWORK_ERROR_MESSAGE = 'Không kết nối được. Kiểm tra mạng rồi thử lại.'
export const SESSION_EXPIRED_MESSAGE = statusMessages[401]!

/** `status` 0 is a network failure or timeout (no response at all) */
export class ApiError extends Error {
  status: number
  code: string | null
  /** Seconds to wait before calling again, from the Retry-After header (429, 503) */
  retryAfter: number | null
  fieldErrors: Record<string, string[]> | null
  /** `error.details` của backend: mã tệp của FILE_STORAGE_UNAVAILABLE, dòng lỗi của QUOTATION_PRICE_MISSING… */
  details: unknown
  /** Câu gốc (tiếng Anh) của backend, chỉ để đọc thêm chi tiết như serial bị trùng; không hiện thẳng cho người dùng */
  serverMessage: string | null
  /** `traceId` của phong bì lỗi: mã tra cứu để báo hỗ trợ. Không chứa token hay dữ liệu của khách */
  traceId: string | null

  constructor(
    message: string,
    status: number,
    code: string | null = null,
    retryAfter: number | null = null,
    fieldErrors: Record<string, string[]> | null = null,
    details: unknown = null,
    serverMessage: string | null = null,
    traceId: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
    this.fieldErrors = fieldErrors
    this.details = details
    this.serverMessage = serverMessage
    this.traceId = traceId
  }
}

export function isNetworkError(error: unknown) {
  return error instanceof ApiError && error.status === 0
}

/** Retry-After is either a number of seconds or an HTTP date; anything else is ignored */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | null {
  if (value == null) return null
  const text = value.trim()
  if (!text) return null
  if (/^\d+$/.test(text)) return Number(text)
  const at = Date.parse(text)
  if (Number.isNaN(at)) return null
  return Math.max(0, Math.ceil((at - now) / 1000))
}

type RawError = {
  traceId?: unknown
  code?: unknown
  message?: unknown
  fieldErrors?: unknown
  error?: { code?: unknown; message?: unknown; fieldErrors?: unknown; details?: unknown } | null
} | null

const isEnvelope = (body: unknown): body is { isSuccess?: boolean; data?: unknown } =>
  Boolean(body) && typeof body === 'object' && 'isSuccess' in (body as object)

/**
 * Turns a failed response into an ApiError. The backend's messages are English, so they are used only when no Vietnamese
 * message fits the code or the HTTP status
 */
export function apiErrorFrom(status: number, body: unknown, retryAfterHeader?: string | null): ApiError {
  const raw = (body && typeof body === 'object' ? body : null) as RawError
  const codeValue = raw?.error?.code ?? raw?.code
  const messageValue = raw?.error?.message ?? raw?.message
  const fieldValue = raw?.error?.fieldErrors ?? raw?.fieldErrors
  const code = typeof codeValue === 'string' ? codeValue : null
  const message =
    messages[code ?? ''] ??
    statusMessages[status] ??
    (typeof messageValue === 'string' ? messageValue : null) ??
    'Đã xảy ra lỗi. Vui lòng thử lại.'
  const fieldErrors = fieldValue && typeof fieldValue === 'object' ? (fieldValue as Record<string, string[]>) : null
  const details = raw?.error?.details ?? null
  return new ApiError(
    message,
    status,
    code,
    parseRetryAfter(retryAfterHeader),
    fieldErrors,
    details,
    typeof messageValue === 'string' ? messageValue : null,
    typeof raw?.traceId === 'string' ? raw.traceId : null,
  )
}

/** Câu tiếng Việt của một mã lỗi backend, nếu có */
export const messageForCode = (code: string) => messages[code] ?? null

/** Lỗi do bản trên hệ thống vừa đổi ở nơi khác (409 lệch revision): tải lại, báo người dùng, không gửi lại lệnh cũ */
export const isStaleRevisionError = (error: unknown) =>
  error instanceof ApiError && typeof error.code === 'string' && error.code.endsWith('_STALE_REVISION')

/** Opens `data` of a successful response; an envelope with `isSuccess: false` or a non-2xx status throws ApiError */
export function unwrapResponse<T>(status: number, body: unknown, retryAfterHeader?: string | null): T {
  const ok = status >= 200 && status < 300
  if (isEnvelope(body)) {
    if (body.isSuccess === false || !ok) throw apiErrorFrom(status, body, retryAfterHeader)
    return body.data as T
  }
  if (!ok) throw apiErrorFrom(status, body, retryAfterHeader)
  return body as T
}

export function sessionExpiredError() {
  return new ApiError(SESSION_EXPIRED_MESSAGE, 401)
}

/**
 * Tải lại tự động một lần khi lỗi mạng / máy chủ. Lỗi 4xx (gồm 410 ENDPOINT_RETIRED của đường dẫn đã gỡ) gọi lại vẫn ra kết quả cũ
 * nên không lặp; 408, 429 là lỗi tạm thời
 */
export function shouldRetryQuery(failureCount: number, error: unknown) {
  if (failureCount >= 1) return false
  if (error instanceof ApiError && error.status >= 400 && error.status < 500)
    return error.status === 408 || error.status === 429
  return true
}
