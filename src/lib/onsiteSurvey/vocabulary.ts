import type { Tone } from '@/lib/status'

// Enum và giới hạn của khảo sát tại công trình (Modules.OnSiteSurveys của backend: OnSiteSurveyVocabulary,
// OnSiteSurveyOptions). Chép từ common/onsiteSurvey.ts của web. Không import giá trị qua "@/" để chạy được bằng node --test

export const ONSITE_SURVEY_STATUSES: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Chưa bắt đầu', tone: 'neutral' },
  IN_PROGRESS: { label: 'Đang khảo sát', tone: 'info' },
  COMPLETED: { label: 'Đã hoàn thành', tone: 'success' },
}

export const ROOF_CONDITIONS = [
  { value: 'GOOD', label: 'Tốt' },
  { value: 'FAIR', label: 'Trung bình' },
  { value: 'POOR', label: 'Kém' },
] as const

/**
 * Ba yêu cầu kỹ thuật viên xét tại công trình trước khi kết luận khả năng lắp đặt (FEASIBILITY_REQUIREMENTS của web, chữ rút
 * gọn cho màn hình điện thoại, giữ nguyên ý)
 */
export const FEASIBILITY_REQUIREMENTS = [
  {
    key: 'STRUCTURAL',
    label: 'Kết cấu mái',
    text: 'Mái, xà gồ, khung đỡ chịu được tải tấm pin và giá đỡ; không dột, không mục, không cần gia cố.',
  },
  {
    key: 'FIRE_SAFETY',
    label: 'An toàn PCCC',
    text: 'Có lối đi trên mái; inverter, tủ điện ở nơi khô ráo, thông thoáng, xa vật dễ cháy; có chỗ lắp thiết bị ngắt khẩn cấp.',
  },
  {
    key: 'GRID',
    label: 'Đấu nối điện',
    text: 'Tủ điện, dây dẫn, aptomat đủ tải và đấu nối được với hệ thống sẽ lắp.',
  },
] as const

/**
 * Nhãn kết luận từng phần: kết cấu mái, đấu nối điện (OnSiteSurveyVocabulary.Suitability). Giữ đủ ba giá trị để biên bản cũ
 * đã chọn "có điều kiện" vẫn hiện đúng chữ; form chỉ cho chọn SUITABILITY_CHOICES
 */
export const SUITABILITIES = [
  { value: 'SUITABLE', label: 'Đạt' },
  { value: 'SUITABLE_WITH_CONDITIONS', label: 'Đạt, có điều kiện' },
  { value: 'NOT_SUITABLE', label: 'Không đạt' },
] as const

/** Lựa chọn trên form: chỉ Đạt / Không đạt */
export const SUITABILITY_CHOICES = [
  { value: 'SUITABLE', label: 'Đạt' },
  { value: 'NOT_SUITABLE', label: 'Không đạt' },
] as const

/** Nhãn khả năng lắp đặt, giữ đủ ba giá trị cho biên bản cũ; form chỉ cho chọn FEASIBILITY_CHOICES */
export const INSTALLATION_FEASIBILITIES = [
  { value: 'FEASIBLE', label: 'Lắp được' },
  { value: 'FEASIBLE_WITH_CONDITIONS', label: 'Lắp được, có điều kiện' },
  { value: 'NOT_FEASIBLE', label: 'Không lắp được' },
] as const

/** Lựa chọn trên form: chỉ Lắp được / Không lắp được */
export const FEASIBILITY_CHOICES = [
  { value: 'FEASIBLE', label: 'Lắp được', hint: 'Đạt đủ ba yêu cầu, lắp được.' },
  {
    value: 'NOT_FEASIBLE',
    label: 'Không lắp được',
    hint: 'Có yêu cầu không đạt. Ghi rõ yêu cầu nào, vì sao ở ô Lý do.',
  },
] as const

/** Loại ảnh / tài liệu. Backend bắt ít nhất một ảnh loại ROOF trước khi hoàn thành */
export const ONSITE_ATTACHMENT_CATEGORIES = [
  { value: 'ROOF', label: 'Mái' },
  { value: 'ELECTRICAL', label: 'Tủ điện, đấu nối' },
  { value: 'OBSTACLE', label: 'Vật cản' },
  { value: 'SITE', label: 'Toàn cảnh công trình' },
  { value: 'DOCUMENT', label: 'Giấy tờ' },
] as const

/**
 * Loại nhận tệp PDF (bản vẽ, giấy phép…). Backend nhận PDF cho mọi loại, nhưng PDF xếp vào Mái sẽ được tính là "ảnh mái"
 * bắt buộc khi hoàn thành, nên các loại ảnh hiện trường chỉ cho chụp / chọn ảnh
 */
export const PDF_ATTACHMENT_CATEGORIES: readonly string[] = ['DOCUMENT']

export const ONSITE_OBSTACLE_KINDS = [
  { value: 'WATER_TANK', label: 'Bồn nước' },
  { value: 'CHIMNEY', label: 'Ống khói' },
  { value: 'VENT', label: 'Ống thông gió' },
  { value: 'SKYLIGHT', label: 'Cửa mái lấy sáng' },
  { value: 'ANTENNA', label: 'Ăng-ten' },
  { value: 'TREE_SHADE', label: 'Bóng cây' },
  { value: 'BUILDING_SHADE', label: 'Bóng nhà bên cạnh' },
  { value: 'OTHER', label: 'Khác' },
] as const

/** Gợi ý cho hai ô chữ tự do của backend (roofType, roofMaterial), vẫn gõ được giá trị khác */
export const ROOF_TYPE_SUGGESTIONS = ['Mái bằng', 'Sân thượng', 'Mái dốc một mặt', 'Mái dốc hai mặt', 'Mái nhiều mặt']
export const ROOF_MATERIAL_SUGGESTIONS = ['Tôn', 'Ngói', 'Bê tông', 'Fibro xi măng', 'Kính']

/** Lựa chọn của các ô tủ điện; giá trị chính là chữ ghi vào `electricalCabinetNotes` */
export const CABINET_LOCATION_SUGGESTIONS = [
  'Trong nhà, tầng trệt',
  'Trong nhà, trên lầu',
  'Nhà xe, gara',
  'Ngoài trời, mặt tiền',
  'Cạnh công tơ điện',
]
export const CABINET_PHASES = ['1 pha', '3 pha']

/** Chỗ đặt inverter hay gặp; giá trị chính là chữ ghi vào `proposedInverterLocation` (backend là ô chữ tự do) */
export const INVERTER_LOCATIONS = [
  'Gần tủ điện',
  'Tường trong nhà',
  'Nhà xe, gara',
  'Sân thượng, có mái che',
  'Ngoài trời, có mái che',
]
export const MAIN_BREAKER_SUGGESTIONS = ['32 A', '40 A', '50 A', '63 A', '80 A', '100 A', '125 A']
export const CABINET_SPARE_SPACES = ['Còn chỗ lắp thêm aptomat', 'Hết chỗ, cần lắp tủ phụ']

/** Tám hướng, mỗi hướng cách nhau 45 độ, bắt đầu từ Bắc (0 độ) */
export const DIRECTIONS = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc']

/** Giới hạn của backend (Validate, Trim, OnSiteSurveyOptions) */
export const ONSITE_SURVEY_LIMITS = {
  maxSideM: 500,
  maxObstacles: 50,
  maxObstacleHeightM: 100,
  maxObstacleAreaM2: 10_000,
  roofTextLength: 50,
  longNoteLength: 2000,
  inverterLocationLength: 500,
  notesLength: 4000,
  obstacleDescriptionLength: 500,
  maxAttachments: 60,
} as const
