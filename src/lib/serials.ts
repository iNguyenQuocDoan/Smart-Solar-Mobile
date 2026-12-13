// Ghi thiết bị đã lắp theo serial thật: từng thiết bị, danh sách, dải liên tục, hoặc lô theo số lượng (tấm pin / inverter thì chỉ
// là ghi tạm). Luật kiểm tra giống SerialBatchRules và RegisterAssetsAsync của backend 0ff75df: serial bỏ khoảng trắng hai đầu và
// viết hoa, mỗi serial tối đa 100 ký tự, tối đa 500 serial một lần, dải gồm phần đầu + số (giữ số 0 ở đầu, 1–18 chữ số, hai đầu
// cùng số chữ số) + phần cuối. Số của dải tính bằng BigInt, không dùng Number (18 chữ số vượt số nguyên an toàn của JS).
// Không import giá trị qua "@/" để chạy node --test.

export const SERIAL_BATCH_MAX = 500
export const SERIAL_MAX_LENGTH = 100
export const RANGE_DIGITS_MAX = 18
export const RANGE_AFFIX_MAX = 40
export const LOT_UNITS_MAX = 10_000
export const POSITION_MAX = 50
/** Hãng, model của một thiết bị (backend: bắt buộc, tối đa 100 ký tự) */
export const IDENTITY_MAX = 100
export const CORRECTION_REASON_MAX = 300
/** Tấm pin và inverter phải có serial từng thiết bị trước khi báo hoàn thành */
export const SERIAL_REQUIRED_TYPES = ['PANEL', 'INVERTER'] as const

export type SerialMode = 'single' | 'list' | 'range' | 'lot'
export type SerialRange = { prefix: string; start: string; end: string; suffix: string }
export type SerialField =
  | 'productId'
  | 'manufacturer'
  | 'model'
  | 'single'
  | 'list'
  | 'prefix'
  | 'start'
  | 'end'
  | 'suffix'
  | 'range'
  | 'quantity'
export type SerialErrors = Partial<Record<SerialField, string>>

export const serialRequired = (assetType: string) => (SERIAL_REQUIRED_TYPES as readonly string[]).includes(assetType)

/**
 * Như ToUpperInvariant của .NET: chỉ đổi ký tự nào viết hoa vẫn là một ký tự ("ß" giữ nguyên, JS sẽ thành "SS"), để serial so
 * trùng trên máy giống hệt serial backend lưu
 */
export function normalizeSerial(value: string) {
  let out = ''
  for (const c of value.trim()) {
    const upper = c.toUpperCase()
    out += upper.length === c.length ? upper : c
  }
  return out
}

const short = (serial: string) => (serial.length > 20 ? `${serial.slice(0, 20)}…` : serial)

/** Danh sách dán vào: mỗi dòng (hoặc cách nhau bằng dấu phẩy, chấm phẩy, tab) một serial; dòng trống bỏ qua, không bao giờ gửi */
export function splitSerialList(text: string) {
  return text
    .split(/[\r\n\u2028\u2029,;\t]+/)
    .map(normalizeSerial)
    .filter(Boolean)
}

/** Lỗi chung của một bộ serial: số lượng, độ dài, trùng nhau sau khi viết hoa. null là hợp lệ */
export function serialSetError(serials: readonly string[]): string | null {
  if (serials.length === 0) return 'Nhập ít nhất một serial.'
  if (serials.length > SERIAL_BATCH_MAX)
    return `Tối đa ${SERIAL_BATCH_MAX} serial một lần (đang có ${serials.length}). Ghi phần còn lại ở lần sau.`
  const tooLong = serials.find((s) => s.length > SERIAL_MAX_LENGTH)
  if (tooLong) return `Serial ${short(tooLong)} dài quá ${SERIAL_MAX_LENGTH} ký tự.`
  const seen = new Set<string>()
  const repeated: string[] = []
  for (const s of serials) {
    if (seen.has(s) && !repeated.includes(s)) repeated.push(s)
    seen.add(s)
  }
  if (repeated.length > 0)
    return `Serial bị lặp: ${repeated.slice(0, 10).map(short).join(', ')}${repeated.length > 10 ? '…' : ''}.`
  return null
}

const AFFIX = /^[A-Za-z0-9\-_/.]*$/
const DIGITS = new RegExp(`^[0-9]{1,${RANGE_DIGITS_MAX}}$`)

/** Dải liên tục: phần đầu + số từ `start` tới `end` (giữ độ rộng) + phần cuối. Sai thì `serials` null và lỗi theo từng ô */
export function expandSerialRange(range: SerialRange): { serials: string[] | null; errors: SerialErrors } {
  const prefix = range.prefix.trim()
  const suffix = range.suffix.trim()
  const start = range.start.trim()
  const end = range.end.trim()
  const errors: SerialErrors = {}
  const affixError = `Tối đa ${RANGE_AFFIX_MAX} ký tự gồm chữ, số, - _ / .`
  if (prefix.length > RANGE_AFFIX_MAX || !AFFIX.test(prefix)) errors.prefix = affixError
  if (suffix.length > RANGE_AFFIX_MAX || !AFFIX.test(suffix)) errors.suffix = affixError
  if (!DIGITS.test(start)) errors.start = `Phần số của serial đầu: 1–${RANGE_DIGITS_MAX} chữ số, giữ số 0 ở đầu.`
  if (!DIGITS.test(end)) errors.end = `Phần số của serial cuối: 1–${RANGE_DIGITS_MAX} chữ số, giữ số 0 ở đầu.`
  if (Object.keys(errors).length > 0) return { serials: null, errors }
  if (start.length !== end.length)
    return { serials: null, errors: { end: 'Số đầu và số cuối phải cùng số chữ số (vd 000001 và 000100).' } }
  const first = BigInt(start)
  const last = BigInt(end)
  if (last < first) return { serials: null, errors: { end: 'Số cuối không được nhỏ hơn số đầu.' } }
  const count = last - first + BigInt(1)
  if (count > BigInt(SERIAL_BATCH_MAX))
    return {
      serials: null,
      errors: {
        range: `Một dải tối đa ${SERIAL_BATCH_MAX} serial (dải này ${count.toString()}). Chia thành nhiều dải.`,
      },
    }
  const serials: string[] = []
  for (let n = first; n <= last; n += BigInt(1))
    serials.push(normalizeSerial(`${prefix}${n.toString().padStart(start.length, '0')}${suffix}`))
  const tooLong = serials.find((s) => s.length > SERIAL_MAX_LENGTH)
  if (tooLong)
    return { serials: null, errors: { range: `Serial ${short(tooLong)} dài quá ${SERIAL_MAX_LENGTH} ký tự.` } }
  return { serials, errors: {} }
}

/** "12 serial: JK000001 … JK000012" */
export function serialPreview(serials: readonly string[]) {
  if (serials.length === 0) return ''
  if (serials.length === 1) return `1 serial: ${serials[0]}`
  return `${serials.length} serial: ${serials[0]} … ${serials[serials.length - 1]}`
}

/**
 * Sản phẩm danh mục của lần ghi. Hãng và model lấy từ danh mục như web (hãng cùng serial là khoá chống trùng của backend); danh mục
 * thiếu thì kỹ thuật viên nhập theo nhãn thiết bị, như web
 */
export type SerialProduct = { assetType: string; productId: string | null; manufacturer: string; model: string }

export type SerialInput = {
  mode: SerialMode
  single: string
  list: string
  range: SerialRange
  quantity: string
  position: string
}

/** Chỗ còn được ghi: `remaining` null là không giới hạn (hợp đồng cũ không so được, hoặc loại không giới hạn) */
export type SerialContext = {
  remaining: number | null
  /** Đang thay một lô đếm số bằng serial: số thiết bị của lô */
  lotUnits: number | null
  /** "HÃNG|SERIAL" của các thiết bị đã ghi ở công trình này */
  registered: ReadonlySet<string>
}

export const serialKey = (manufacturer: string, serial: string) =>
  `${normalizeSerial(manufacturer)}|${normalizeSerial(serial)}`

const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null)

/** Ô nhận lỗi chung (trùng, vượt số lượng) của một cách ghi */
export const inputField = (mode: SerialMode): SerialField =>
  mode === 'lot' ? 'quantity' : mode === 'range' ? 'range' : mode

/** Kiểm tra trước khi gửi (và trước khi xoá lô): trả serial sẽ ghi hoặc số của lô, cùng lỗi theo ô */
export function checkSerialInput(
  product: SerialProduct | null,
  input: SerialInput,
  context: SerialContext,
): { serials: string[]; units: number; errors: SerialErrors } {
  const errors: SerialErrors = {}
  let serials: string[] = []
  let units = 0
  // Màn này luôn ghi theo sản phẩm danh mục (tấm pin, inverter và lô thì backend bắt buộc)
  if (!product?.productId) errors.productId = 'Chọn sản phẩm trong danh mục.'
  else {
    if (!product.manufacturer.trim()) errors.manufacturer = 'Nhập hãng ghi trên nhãn thiết bị.'
    else if (product.manufacturer.trim().length > IDENTITY_MAX) errors.manufacturer = `Tối đa ${IDENTITY_MAX} ký tự.`
    if (!product.model.trim()) errors.model = 'Nhập model ghi trên nhãn thiết bị.'
    else if (product.model.trim().length > IDENTITY_MAX) errors.model = `Tối đa ${IDENTITY_MAX} ký tự.`
  }

  if (input.mode === 'single') {
    const serial = normalizeSerial(input.single)
    const problem = serial ? serialSetError([serial]) : 'Nhập serial ghi trên nhãn thiết bị.'
    if (problem) errors.single = problem
    else serials = [serial]
  } else if (input.mode === 'list') {
    serials = splitSerialList(input.list)
    const problem = serialSetError(serials)
    if (problem) errors.list = problem
  } else if (input.mode === 'range') {
    const expanded = expandSerialRange(input.range)
    Object.assign(errors, expanded.errors)
    serials = expanded.serials ?? []
  } else {
    const quantity = wholeNumber(input.quantity)
    if (context.lotUnits !== null) errors.quantity = 'Đang bổ sung serial: chọn cách ghi có serial.'
    else if (quantity === null || quantity < 1 || quantity > LOT_UNITS_MAX)
      errors.quantity = `Nhập số thiết bị đã lắp (1 đến ${LOT_UNITS_MAX.toLocaleString('vi-VN')}).`
    else units = quantity
  }
  if (input.mode !== 'lot') units = serials.length

  const field = inputField(input.mode)
  if (!errors[field] && serials.length > 0 && product) {
    const taken = serials.filter((s) => context.registered.has(serialKey(product.manufacturer, s)))
    if (taken.length > 0)
      errors[field] =
        `Đã ghi ở công trình này: ${taken.slice(0, 5).map(short).join(', ')}${taken.length > 5 ? '…' : ''}.`
  }
  if (!errors[field] && units > 0) {
    if (context.lotUnits !== null && units > context.lotUnits)
      errors[field] = `Lô này có ${context.lotUnits} thiết bị, nhập tối đa ${context.lotUnits} serial.`
    else if (context.lotUnits === null && context.remaining !== null && units > context.remaining)
      errors[field] =
        context.remaining <= 0
          ? 'Đã ghi đủ số lượng theo hợp đồng. Sửa hoặc xoá dòng ghi nhầm trước.'
          : `Hợp đồng chỉ còn cho ghi ${context.remaining} thiết bị loại này (đang nhập ${units}).`
  }
  return { serials, units, errors }
}

/** Một lệnh ghi: `assets` (từng thiết bị, lô) hoặc `serial-batch` (danh sách, dải). Bảo hành để trống: backend lấy theo danh mục */
export type SerialRequest =
  | { endpoint: 'assets'; body: { assets: Record<string, unknown>[] } }
  | { endpoint: 'serial-batch'; body: Record<string, unknown> }

export function serialRequest(
  product: SerialProduct,
  input: SerialInput,
  serials: readonly string[],
  units: number,
): SerialRequest {
  const base = {
    assetType: product.assetType,
    productId: product.productId,
    manufacturer: product.manufacturer.trim(),
    model: product.model.trim(),
  }
  const positionCode = input.position.trim() || null
  if (input.mode === 'lot')
    return {
      endpoint: 'assets',
      body: { assets: [{ ...base, serialNumber: null, positionCode, warrantyMonths: null, quantity: units }] },
    }
  if (input.mode === 'single')
    return {
      endpoint: 'assets',
      body: { assets: [{ ...base, serialNumber: serials[0], positionCode, warrantyMonths: null }] },
    }
  if (input.mode === 'range') {
    const r = input.range
    return {
      endpoint: 'serial-batch',
      body: {
        ...base,
        range: {
          prefix: r.prefix.trim() || null,
          start: r.start.trim(),
          end: r.end.trim(),
          suffix: r.suffix.trim() || null,
        },
        positionCode,
      },
    }
  }
  return { endpoint: 'serial-batch', body: { ...base, serialNumbers: [...serials], positionCode } }
}

/**
 * Thay lô đếm số bằng serial: đủ số của lô thì xoá lô, ít hơn thì giảm lô (phần còn lại vẫn là lô, bổ sung sau). Làm bước này
 * trước khi ghi serial, vì ghi trước thì vượt số lượng hợp đồng
 */
export function lotStep(
  lotUnits: number,
  serialCount: number,
): { kind: 'remove' } | { kind: 'reduce'; quantity: number } {
  return serialCount >= lotUnits ? { kind: 'remove' } : { kind: 'reduce', quantity: lotUnits - serialCount }
}

/**
 * Bước bỏ / giảm lô đã xong chưa, đọc từ công trình vừa tải lại (lệnh trước có thể đã chạy mà mất phản hồi): `done` là lô đã đúng
 * như sau bước đó, `pending` là lô còn nguyên, `changed` là lô bị đổi ở nơi khác
 */
export function lotProgress(
  lotUnits: number,
  current: { quantity: number } | null,
  serialCount: number,
): 'done' | 'pending' | 'changed' {
  const step = lotStep(lotUnits, serialCount)
  if (step.kind === 'remove') return current === null ? 'done' : current.quantity === lotUnits ? 'pending' : 'changed'
  if (current === null) return 'changed'
  return current.quantity === step.quantity ? 'done' : current.quantity === lotUnits ? 'pending' : 'changed'
}

// ---------- Lỗi của backend ----------

type Details = Record<string, unknown> | null

const asDetails = (details: unknown): Details =>
  details && typeof details === 'object' && !Array.isArray(details) ? (details as Record<string, unknown>) : null

const BATCH_FIELD_TEXT: Record<string, string> = {
  prefix: 'Phần đầu chỉ gồm chữ, số, - _ / . (tối đa 40 ký tự).',
  suffix: 'Phần cuối chỉ gồm chữ, số, - _ / . (tối đa 40 ký tự).',
  start: 'Kiểm tra lại số đầu của dải.',
  end: 'Kiểm tra lại số cuối của dải (cùng số chữ số, không nhỏ hơn số đầu).',
  range: `Dải không hợp lệ hoặc quá ${SERIAL_BATCH_MAX} serial.`,
  list: 'Danh sách có serial trống, bị lặp, quá dài, hoặc quá 500 serial.',
}

/** INSTALLATION_SERIAL_BATCH_VALIDATION_FAILED: `details` theo ô (`range.end`, `serialNumbers[3]`…) thành lỗi tiếng Việt theo ô */
export function batchFieldErrors(details: unknown): SerialErrors {
  const found = asDetails(details)
  const errors: SerialErrors = {}
  for (const key of Object.keys(found ?? {})) {
    const field: SerialField | null = key.startsWith('serialNumbers')
      ? 'list'
      : key === 'range.prefix'
        ? 'prefix'
        : key === 'range.suffix'
          ? 'suffix'
          : key === 'range.start'
            ? 'start'
            : key === 'range.end'
              ? 'end'
              : key.startsWith('range')
                ? 'range'
                : null
    if (field) errors[field] = BATCH_FIELD_TEXT[field]
  }
  return errors
}

/** `name`: tên sản phẩm hợp đồng (khoá `product:{id}` của backend 9b9a1c5); null với khoá cũ theo loại `type:PANEL` */
export type QuantityProblem = {
  assetType: string
  authorized: number
  registered: number
  requested: number
  name?: string | null
}

/**
 * INSTALLATION_ASSET_QUANTITY_EXCEEDED. Backend 9b9a1c5 tính theo từng sản phẩm hợp đồng:
 * `{ "product:{id}": ["Tấm pin 550W: contracted 12, already registered 12, requested 1."] }`; bản cũ theo loại:
 * `{ "type:PANEL": ["Authorized 12, already registered 12, requested 1."] }`
 */
export function quantityProblems(details: unknown): QuantityProblem[] {
  const found = asDetails(details)
  const problems: QuantityProblem[] = []
  for (const [key, value] of Object.entries(found ?? {})) {
    const text = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
    if (key.startsWith('product:')) {
      const match =
        /^(.*): contracted (\d+), (?:already )?registered (\d+)(?:, (?:requested|after the correction) (\d+))?/.exec(
          text,
        )
      if (!match) continue
      problems.push({
        assetType: '',
        name: match[1]!.trim(),
        authorized: Number(match[2]),
        registered: Number(match[3]),
        requested: match[4] ? Number(match[4]) : 0,
      })
      continue
    }
    if (!key.startsWith('type:')) continue
    const numbers = [...text.matchAll(/\d+/g)].map((m) => Number(m[0]))
    problems.push({
      assetType: key.slice(5),
      authorized: numbers[0] ?? 0,
      registered: numbers[1] ?? 0,
      requested: numbers[2] ?? 0,
    })
  }
  return problems
}

export type UnidentifiedAsset = { assetId: string; assetType: string; quantity: number }

/** INSTALLATION_SERIALS_REQUIRED: `details.unidentified[]` là các dòng tấm pin / inverter còn ghi theo số lượng */
export function unidentifiedAssets(details: unknown): UnidentifiedAsset[] {
  const list = asDetails(details)?.unidentified
  if (!Array.isArray(list)) return []
  return list.flatMap((item) => {
    const row = asDetails(item)
    if (!row || typeof row.assetId !== 'string') return []
    return [
      {
        assetId: row.assetId,
        assetType: typeof row.assetType === 'string' ? row.assetType : '',
        quantity: typeof row.quantity === 'number' ? row.quantity : 0,
      },
    ]
  })
}

/** "Serial JK000003 from JINKO is already registered." của INSTALLATION_DUPLICATE_SERIAL; null khi không đọc được */
export function duplicateSerialOf(serverMessage: string | null | undefined) {
  const match = /^Serial (.+) from .+ is already registered\.?$/.exec(serverMessage ?? '')
  return match ? match[1]! : null
}

const TYPE_LABELS: Record<string, string> = { PANEL: 'Tấm pin', INVERTER: 'Inverter' }

/** "Tấm pin: hợp đồng cho phép 12, đã ghi 12, lần này 1." */
export const quantityProblemText = (problems: readonly QuantityProblem[]) =>
  problems
    .map(
      (p) =>
        `${p.name || TYPE_LABELS[p.assetType] || p.assetType}: hợp đồng cho phép ${p.authorized}, đã ghi ${p.registered}${p.requested ? `, lần này ${p.requested}` : ''}.`,
    )
    .join(' ')

type FailedRequest = {
  status?: number
  code?: string | null
  details?: unknown
  serverMessage?: string | null
  message?: string
}

/**
 * Lỗi của lệnh ghi thành lỗi theo ô và câu báo. Mất mạng / hết giờ chờ thì chưa rõ đã ghi được chưa: giữ khoá để bấm ghi lại
 * (backend không ghi trùng). Chỉ đổi khoá khi backend báo khoá đã dùng cho lệnh khác. Lỗi khác giữ nguyên chữ đã nhập
 */
export function registrationFailure(
  error: FailedRequest,
  mode: SerialMode,
): {
  message: string
  errors: SerialErrors
  newKey: boolean
} {
  const field = inputField(mode)
  const text = error.message || 'Chưa ghi được. Thử lại.'
  if (error.status === 0)
    return {
      message: 'Mất kết nối nên chưa rõ đã ghi được chưa. Bấm ghi lại khi có mạng: hệ thống không ghi trùng.',
      errors: {},
      newKey: false,
    }
  switch (error.code) {
    case 'INSTALLATION_SERIAL_BATCH_VALIDATION_FAILED': {
      const errors = batchFieldErrors(error.details)
      return { message: '', errors: Object.keys(errors).length > 0 ? errors : { [field]: text }, newKey: false }
    }
    case 'INSTALLATION_DUPLICATE_SERIAL': {
      const serial = duplicateSerialOf(error.serverMessage)
      return {
        message: '',
        errors: { [field]: serial ? `Serial ${serial} đã được ghi trên hệ thống. Chưa serial nào được ghi.` : text },
        newKey: false,
      }
    }
    case 'INSTALLATION_ASSET_QUANTITY_EXCEEDED':
      return {
        message: '',
        errors: { [field]: quantityProblemText(quantityProblems(error.details)) || text },
        newKey: false,
      }
    case 'INSTALLATION_IDEMPOTENCY_KEY_REUSED':
      return { message: 'Lần ghi trước đã dùng khoá này cho nội dung khác. Bấm ghi lại.', errors: {}, newKey: true }
    default:
      return { message: text, errors: {}, newKey: false }
  }
}

/** "HÃNG|SERIAL" của các thiết bị có serial trên công trình */
export const savedKeys = (assets: readonly { manufacturer: string; serialNumber?: string | null }[]) =>
  new Set(assets.flatMap((a) => (a.serialNumber ? [serialKey(a.manufacturer, a.serialNumber)] : [])))

/** Serial đang nhập theo cách ghi (danh sách, dải, từng thiết bị); ghi theo số lượng thì rỗng */
export function draftSerials(input: SerialInput): string[] {
  if (input.mode === 'single') return input.single.trim() ? [normalizeSerial(input.single)] : []
  if (input.mode === 'list') return splitSerialList(input.list)
  if (input.mode === 'range') return expandSerialRange(input.range).serials ?? []
  return []
}

/**
 * Mọi serial đang nhập đã có trên công trình (cùng hãng): lần ghi đó đã lưu, nháp không còn gì để ghi. Dùng để bỏ nháp cũ và để
 * không báo đỏ "Đã ghi ở công trình này" cho chính serial vừa ghi xong
 */
export function serialsAlreadySaved(
  input: SerialInput & { product: Pick<SerialProduct, 'manufacturer'> },
  registered: ReadonlySet<string>,
) {
  const serials = draftSerials(input)
  return serials.length > 0 && serials.every((s) => registered.has(serialKey(input.product.manufacturer, s)))
}

// ---------- Nháp ----------

/** Nháp ghi serial của một công trình: giữ chữ đã nhập khi mất mạng, đóng màn, hoặc khi đã bỏ lô mà serial chưa ghi được */
export type SerialDraft = SerialInput & {
  projectId: string
  product: SerialProduct
  /** Tên sản phẩm và đơn vị để hiện */
  label: string
  unit: string
  /** Lô đếm số đang được thay bằng serial */
  lot: { assetId: string; quantity: number } | null
  /** Bước xoá / giảm lô đã xong: chỉ còn ghi serial */
  lotDone: boolean
  reason: string
  /** Idempotency-Key của lần gửi gần nhất và thân lệnh đó; gửi lại đúng thân lệnh thì dùng lại khoá */
  attempt: { key: string; body: string } | null
}

export const serialDraftKey = (projectId: string) => `installation-serial-draft:${projectId}`

const isText = (value: unknown): value is string => typeof value === 'string'

/** Đọc nháp đã lưu; hỏng hoặc sai dạng thì bỏ */
export function parseSerialDraft(raw: string | null): SerialDraft | null {
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as Partial<SerialDraft>
    const p = d.product
    const r = d.range
    if (
      !isText(d.projectId) ||
      !p ||
      !isText(p.assetType) ||
      !isText(p.manufacturer) ||
      !isText(p.model) ||
      !['single', 'list', 'range', 'lot'].includes(d.mode as string) ||
      !isText(d.single) ||
      !isText(d.list) ||
      !r ||
      ![r.prefix, r.start, r.end, r.suffix].every(isText) ||
      !isText(d.quantity) ||
      !isText(d.position) ||
      !isText(d.reason)
    )
      return null
    return {
      projectId: d.projectId,
      product: {
        assetType: p.assetType,
        productId: isText(p.productId) ? p.productId : null,
        manufacturer: p.manufacturer,
        model: p.model,
      },
      label: isText(d.label) ? d.label : `${p.manufacturer} ${p.model}`.trim(),
      unit: isText(d.unit) ? d.unit : '',
      mode: d.mode as SerialMode,
      single: d.single,
      list: d.list,
      range: { prefix: r.prefix, start: r.start, end: r.end, suffix: r.suffix },
      quantity: d.quantity,
      position: d.position,
      reason: d.reason,
      lot:
        d.lot && isText(d.lot.assetId) && typeof d.lot.quantity === 'number'
          ? { assetId: d.lot.assetId, quantity: d.lot.quantity }
          : null,
      lotDone: d.lotDone === true,
      attempt: d.attempt && isText(d.attempt.key) && isText(d.attempt.body) ? d.attempt : null,
    }
  } catch {
    return null
  }
}

/** Nháp còn chữ đáng giữ (đóng màn rồi mở lại vẫn thấy) */
export const draftHasInput = (d: Pick<SerialDraft, 'single' | 'list' | 'range' | 'quantity' | 'lotDone'>) =>
  d.lotDone ||
  Boolean(d.single.trim() || d.list.trim() || d.range.start.trim() || d.range.end.trim() || d.quantity.trim())
