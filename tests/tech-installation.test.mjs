import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canStartInstallation,
  startBlockedCode,
  startBlockedText,
  startErrorText,
  catalogIdentity,
  completionChecklist,
  cardCanRegister,
  completionReady,
  correctionQuantityError,
  equipmentCards,
  installationGroup,
  installationStepText,
  missingAssetTypes,
  needsAction,
  nextStep,
  productsForAsset,
  temporaryLots,
  typeQuota,
  unitsText,
} from '../src/lib/techInstallation.ts'

const base = {
  status: 'IN_PROGRESS',
  myAssignmentStatus: 'ACCEPTED',
  startsAt: '2026-11-20T08:00:00+07:00',
  endsAt: '2026-11-21T17:00:00+07:00',
  startedAt: '2026-11-20T08:10:00+07:00',
  currentRound: 1,
  canStart: false,
  startBlockedReason: null,
  evidence: [],
  assets: [],
  acceptances: [],
  equipment: null,
}

test('nhóm và việc cần làm theo phân công của mình', () => {
  assert.equal(installationGroup({ ...base, myAssignmentStatus: 'PENDING' }), 'pending')
  assert.equal(installationGroup(base), 'active')
  assert.equal(installationGroup({ ...base, status: 'COMPLETED' }), 'done')
  assert.equal(needsAction({ ...base, myAssignmentStatus: 'PENDING' }), true)
  assert.equal(needsAction({ ...base, status: 'REWORK_REQUIRED' }), true)
  assert.equal(needsAction(base), false)
})

test('báo cáo cần tấm pin và inverter, trừ khi công trình không bắt buộc', () => {
  assert.deepEqual(missingAssetTypes(base), ['PANEL', 'INVERTER'])
  assert.deepEqual(missingAssetTypes({ ...base, assets: [{ assetType: 'PANEL' }] }), ['INVERTER'])
  assert.deepEqual(missingAssetTypes({ ...base, requiresPanelAndInverterAssets: false }), [])
})

test('việc tiếp theo: nhận việc quá hạn, sửa lại kèm lý do', () => {
  const late = nextStep({ ...base, myAssignmentStatus: 'PENDING' }, Date.parse('2026-11-22T00:00:00+07:00'))
  assert.equal(late.tone, 'warning')
  const rework = nextStep(
    {
      ...base,
      status: 'REWORK_REQUIRED',
      currentRound: 2,
      acceptances: [{ decision: 'REWORK_REQUESTED', decidedBy: 'STAFF', reason: 'thiếu ảnh tủ điện' }],
    },
    0,
  )
  assert.match(rework.text, /thiếu ảnh tủ điện/)
  assert.match(rework.text, /lượt 2/)
})

test('bước Lắp đặt: trả lời phân công, bắt đầu, đang làm, chờ nghiệm thu, xong', () => {
  const scheduled = { ...base, status: 'SCHEDULED', startedAt: null }
  const answer = installationStepText({ ...scheduled, myAssignmentStatus: 'PENDING' })
  assert.equal(answer.action, 'Trả lời phân công')
  assert.equal(answer.primary, true)
  const ready = installationStepText({ ...scheduled, canStart: true })
  assert.match(ready.detail, /^Lắp đặt từ Thứ Sáu, 20\/11\/2026/)
  assert.match(ready.detail, /bấm "Bắt đầu lắp đặt"/)
  assert.deepEqual([ready.action, ready.primary, ready.done], ['Mở công trình', true, false])
  const unpaid = installationStepText({ ...scheduled, startBlockedReason: 'INSTALLATION_CONTRACT_NOT_PAID' })
  assert.equal(unpaid.detail, 'Hợp đồng chưa hoàn tất ký kết hoặc thanh toán đặt cọc.')
  assert.equal(unpaid.primary, false)
  assert.match(installationStepText(base).detail, /^Đang lắp đặt từ 20\/11 08:10/)
  const waiting = installationStepText({
    ...base,
    status: 'PENDING_CUSTOMER_ACCEPTANCE',
    acceptanceRequestedAt: '2026-11-21T16:00:00+07:00',
  })
  assert.deepEqual([waiting.action, waiting.primary], ['Xem công trình', false])
  const done = installationStepText({ ...base, status: 'COMPLETED', completedAt: '2026-11-22T09:00:00+07:00' })
  assert.deepEqual([done.detail, done.done], ['Khách đã nghiệm thu lúc 22/11 09:00.', true])
})

test('ghi thiết bị: hợp đồng có thiết bị danh mục thì chỉ chọn đúng sản phẩm đã ký; hãng và model lấy từ danh mục', () => {
  const products = [
    { id: 'inv', productType: 'INVERTER', status: 'ACTIVE' },
    { id: 'p1', productType: 'SOLAR_PANEL', status: 'ACTIVE' },
    { id: 'p2', productType: 'SOLAR_PANEL', status: 'ACTIVE' },
    { id: 'p3', productType: 'SOLAR_PANEL', status: 'INACTIVE' },
    { id: 'bat', productType: 'BATTERY', status: 'ACTIVE' },
    { id: 'cab', productType: 'CABLE', status: 'ACTIVE' },
    { id: 'lab', productType: 'INSTALLATION_LABOR', status: 'ACTIVE' },
  ]
  const signed = { items: [{ productId: 'p2', productType: 'SOLAR_PANEL', trackingKind: 'EQUIPMENT' }] }
  assert.deepEqual(
    productsForAsset(products, 'PANEL', signed).map((p) => p.id),
    ['p2'],
  )
  // Loại không có trong hợp đồng đã ký: không có sản phẩm nào để ghi
  assert.deepEqual(productsForAsset(products, 'BATTERY', signed), [])
  // Hợp đồng cũ không có thiết bị danh mục: mọi sản phẩm đang bán đúng loại
  assert.deepEqual(
    productsForAsset(products, 'PANEL', null).map((p) => p.id),
    ['p1', 'p2'],
  )
  assert.deepEqual(
    productsForAsset(products, 'OTHER', null).map((p) => p.id),
    ['cab'],
  )
  assert.deepEqual(catalogIdentity({ brand: ' JA ', model: null, name: 'Tấm JA 600W', sku: 'JA' }), {
    manufacturer: 'JA',
    model: 'Tấm JA 600W',
  })
  assert.deepEqual(catalogIdentity({ brand: null, model: ' ', name: null, sku: 'INV-5K' }), {
    manufacturer: '',
    model: 'INV-5K',
  })
})

// ---------- Số lượng theo hợp đồng, thẻ thiết bị, điều kiện báo hoàn thành (backend 0ff75df) ----------

const asset = (patch) => ({
  assetId: `a-${Math.random()}`,
  assetType: 'PANEL',
  productId: 'p-jinko',
  manufacturer: 'Jinko',
  model: 'Tiger Neo 550',
  serialNumber: null,
  positionCode: null,
  warrantyMonths: 144,
  quantity: 1,
  ...patch,
})
const item = (patch) => ({
  productId: 'p-jinko',
  name: 'Tấm pin Jinko 550W',
  brand: 'Jinko',
  model: 'Tiger Neo 550',
  productType: 'SOLAR_PANEL',
  assetType: 'PANEL',
  unit: 'tấm',
  contractedQuantity: 12,
  trackingKind: 'EQUIPMENT',
  actualQuantity: null,
  quantityDifference: null,
  approvalRelevant: true,
  materialUsageId: null,
  ...patch,
})
const contract = (items) => ({
  projectId: 'pr1',
  revision: 3,
  canModifyAssets: true,
  modifyBlockedReason: null,
  items,
  uncontracted: [],
})
const panels = (n, serial = true) =>
  Array.from({ length: n }, (_, i) => asset({ serialNumber: serial ? `JK${String(i + 1).padStart(6, '0')}` : null }))
const inverter = asset({
  assetType: 'INVERTER',
  productId: 'p-inv',
  manufacturer: 'Huawei',
  model: 'SUN2000',
  serialNumber: 'HW1',
})

test('số lượng theo loại: hợp đồng, đã ghi, có serial, ghi theo số lượng, còn lại', () => {
  const items = [
    item(),
    item({ productId: 'p-longi', contractedQuantity: 4 }),
    item({ productId: 'p-inv', productType: 'INVERTER', contractedQuantity: 1.6 }),
  ]
  const assets = [...panels(10), asset({ quantity: 3 })]
  assert.deepEqual(typeQuota(assets, items, 'PANEL'), {
    assetType: 'PANEL',
    authorized: 16,
    registered: 13,
    serialized: 10,
    unidentified: 3,
    remaining: 3,
  })
  // inverter 1,6 làm tròn xuống 1
  assert.equal(typeQuota([], items, 'INVERTER').authorized, 1)
  // hợp đồng không có loại đó, hoặc chưa tải được hợp đồng: không giới hạn
  assert.equal(typeQuota(assets, [item()], 'INVERTER').remaining, null)
  assert.equal(typeQuota(assets, null, 'PANEL').remaining, null)
})

test('sửa số lượng: giảm số ghi quá của dữ liệu cũ thì được, tăng thêm khi đã quá thì không', () => {
  const quota = typeQuota([...panels(10), asset({ quantity: 4 })], [item()], 'PANEL') // ghi 14, hợp đồng 12
  assert.equal(correctionQuantityError(quota, 4, 3), null)
  assert.equal(correctionQuantityError(quota, 4, 2), null)
  assert.match(correctionQuantityError(quota, 4, 5), /cho phép 12, sửa thành 5 thì tổng là 15/)
  const under = typeQuota([...panels(10), asset({ quantity: 1 })], [item()], 'PANEL') // ghi 11
  assert.equal(correctionQuantityError(under, 1, 2), null)
  assert.ok(correctionQuantityError(under, 1, 3))
  assert.equal(correctionQuantityError(typeQuota([], null, 'PANEL'), 1, 999), null)
})

test('thẻ thiết bị: theo sản phẩm hợp đồng, vật tư không thành thẻ, thiết bị thay và ngoài hợp đồng tách riêng', () => {
  const contracted = contract([
    item(),
    item({ productId: 'p-cable', name: 'Cáp DC', productType: 'CABLE', assetType: 'OTHER', trackingKind: 'MATERIAL' }),
    item({ productId: 'p-old', name: 'Tấm cũ', inCatalog: false, registrable: false, contractedQuantity: 2 }),
  ])
  const assets = [
    ...panels(5),
    asset({ quantity: 7 }),
    asset({ productId: 'p-longi', manufacturer: 'Longi', model: 'Hi-MO 6', serialNumber: 'LG1' }),
    asset({ productId: null, assetType: 'METER', manufacturer: 'Eastron', model: 'SDM630', serialNumber: 'M1' }),
  ]
  const cards = equipmentCards(assets, contracted)
  assert.deepEqual(
    cards.map((c) => [c.key, c.contracted, c.registered, c.serialized, c.unidentified, c.registrable]),
    [
      ['product:p-jinko', 12, 12, 5, 7, true],
      ['product:p-old', 2, 0, 0, 0, false],
      ['product:p-longi', null, 1, 1, 0, true],
      ['other:METER|Eastron|SDM630', null, 1, 1, 0, false],
    ],
  )
  assert.equal(cards[0].name, 'Tấm pin Jinko 550W')
  // chưa tải được hợp đồng: vẫn thấy thiết bị đã ghi
  assert.deepEqual(
    equipmentCards(assets, null).map((c) => c.key),
    ['product:p-jinko', 'product:p-longi', 'other:METER|Eastron|SDM630'],
  )
})

test('thẻ thiết bị: hãng / model theo danh mục như web, rồi dòng báo giá, rồi thiết bị đã ghi; vẫn trống thì để nhập tay', () => {
  const identity = (cards) => cards.map((c) => [c.manufacturer, c.model])
  const blankLine = contract([item({ brand: null, model: null, name: 'Tấm pin 550W' })])
  // Danh mục có: lấy danh mục, kể cả khi dòng báo giá ghi khác
  const catalog = [{ id: 'p-jinko', brand: 'Jinko Solar', model: 'Tiger Neo 72HL4', name: 'Tấm pin Jinko' }]
  assert.deepEqual(identity(equipmentCards([], contract([item()]), catalog)), [['Jinko Solar', 'Tiger Neo 72HL4']])
  // Chưa tải danh mục: dòng báo giá
  assert.deepEqual(identity(equipmentCards([], contract([item()]))), [['Jinko', 'Tiger Neo 550']])
  // Dòng báo giá trống: thiết bị đã ghi của sản phẩm đó
  assert.deepEqual(identity(equipmentCards([asset({ manufacturer: 'JINKO', model: 'TN-550' })], blankLine)), [
    ['JINKO', 'TN-550'],
  ])
  // Không còn gì: hãng trống (hộp ghi cho nhập tay), model theo tên
  assert.deepEqual(identity(equipmentCards([], blankLine)), [['', 'Tấm pin 550W']])
})

const working = {
  ...base,
  evidence: [{ round: 1 }, { round: 1 }],
  equipment: { status: 'MATCHES', differences: [] },
}
const keys = (checks) => checks.filter((c) => !c.ok).map((c) => c.key)

test('báo hoàn thành: đủ ảnh, tấm pin, inverter có serial và đúng số lượng thì gửi được', () => {
  const contracted = contract([
    item(),
    item({ productId: 'p-inv', productType: 'INVERTER', assetType: 'INVERTER', contractedQuantity: 1 }),
  ])
  const checks = completionChecklist({ ...working, assets: [...panels(12), inverter] }, contracted)
  assert.deepEqual(keys(checks), [])
  assert.equal(completionReady(checks), true)
})

const invItem = item({
  productId: 'p-inv',
  name: 'Inverter Huawei',
  productType: 'INVERTER',
  assetType: 'INVERTER',
  contractedQuantity: 1,
})

test('báo hoàn thành: còn lô đếm số thì chặn và nói rõ bao nhiêu thiết bị thiếu serial', () => {
  const lot = asset({ quantity: 4 })
  const view = { ...working, assets: [...panels(8), lot, inverter] }
  const checks = completionChecklist(view, contract([item(), invItem]))
  assert.deepEqual(keys(checks), ['serials'])
  assert.equal(checks.find((c) => c.key === 'serials').text, 'Còn 4 tấm pin chưa có serial')
  assert.equal(completionReady(checks), false)
  assert.deepEqual(temporaryLots(view.assets), [lot])
  assert.equal(
    unitsText([
      { assetType: 'PANEL', units: 1200 },
      { assetType: 'INVERTER', units: 0 },
    ]),
    '1.200 tấm pin',
  )
})

test('báo hoàn thành: thiếu ảnh, lệch sản phẩm / số lượng hợp đồng đã ký đều chặn (9b9a1c5)', () => {
  const signed = contract([item(), invItem])
  const noPhoto = completionChecklist(
    { ...working, evidence: [{ round: 0 }], currentRound: 1, assets: [...panels(12), inverter] },
    signed,
  )
  assert.deepEqual(keys(noPhoto), ['photos'])
  // Thiếu inverter đã ký: báo theo dòng hợp đồng, không còn kiểm "tấm pin và inverter" chung
  const noInverter = completionChecklist({ ...working, assets: panels(12) }, signed)
  assert.deepEqual(keys(noInverter), ['contract'])
  assert.match(noInverter.find((c) => c.key === 'contract').text, /Inverter Huawei: hợp đồng 1, đã ghi 0/)
  const over = completionChecklist({ ...working, assets: [...panels(13), inverter] }, signed)
  assert.deepEqual(keys(over), ['contract'])
  assert.match(over.find((c) => c.key === 'contract').text, /hợp đồng 12, đã ghi 13/)
  // Sản phẩm không có trong hợp đồng
  const other = completionChecklist(
    { ...working, assets: [...panels(12), inverter, asset({ productId: 'p-longi', serialNumber: 'LG1' })] },
    signed,
  )
  assert.deepEqual(keys(other), ['contract'])
  assert.equal(completionReady(other), false)
  // Hợp đồng cũ không có thiết bị danh mục: vẫn cần tấm pin và inverter; trạng thái CONTRACT_MISMATCH của backend chặn
  assert.deepEqual(keys(completionChecklist({ ...working, assets: panels(12) }, contract([]))), ['assets'])
  const mismatch = completionChecklist(
    { ...working, equipment: { status: 'CONTRACT_MISMATCH', differences: [] }, assets: [...panels(12), inverter] },
    contract([]),
  )
  assert.deepEqual(keys(mismatch), ['contract'])
})

test('báo hoàn thành: vật tư chưa ghi số dùng chỉ nhắc, không chặn', () => {
  const contracted = contract([
    item(),
    invItem,
    item({ productId: 'p-cable', productType: 'CABLE', trackingKind: 'MATERIAL' }),
  ])
  const checks = completionChecklist({ ...working, assets: [...panels(12), inverter] }, contracted)
  const materials = checks.find((c) => c.key === 'materials')
  assert.deepEqual([materials.ok, materials.blocking], [false, false])
  assert.equal(completionReady(checks), true)
})

test('thẻ thiết bị: đủ số hợp đồng thì ẩn nút ghi; hợp đồng đã ký thì không ghi thiết bị ngoài hợp đồng', () => {
  const card = (extra = {}) => ({ registrable: true, contracted: 1, registered: 0, assetType: 'PANEL', ...extra })
  assert.equal(cardCanRegister(card(), true), true)
  assert.equal(cardCanRegister(card({ registered: 1 }), true), false)
  assert.equal(cardCanRegister(card({ registered: 2 }), false), false)
  assert.equal(cardCanRegister(card({ contracted: null, registered: 3 }), false), true)
  assert.equal(cardCanRegister(card({ contracted: null }), true), false)
  assert.equal(cardCanRegister(card({ contracted: null, assetType: 'OTHER' }), true), true)
  assert.equal(cardCanRegister(card({ registrable: false }), false), false)
})

test('bắt đầu thi công: chỉ theo canStart của backend, lý do chặn theo mã', () => {
  const scheduled = {
    ...base,
    status: 'SCHEDULED',
    startedAt: null,
    startConditions: { contractReady: true, surveyFeasible: true, blockedReason: null },
  }
  assert.equal(canStartInstallation({ ...scheduled, canStart: true }), true)
  assert.equal(startBlockedCode({ ...scheduled, canStart: true }), null)
  // Chưa nhận việc hoặc đã bắt đầu thì không bấm được dù backend báo canStart
  assert.equal(canStartInstallation({ ...scheduled, canStart: true, myAssignmentStatus: 'PENDING' }), false)
  assert.equal(canStartInstallation({ ...base, canStart: true }), false)
  const messages = {
    INSTALLATION_CONTRACT_NOT_PAID: 'Hợp đồng chưa hoàn tất ký kết hoặc thanh toán đặt cọc.',
    INSTALLATION_SURVEY_NOT_VALID: 'Khảo sát chưa đủ điều kiện lắp đặt.',
    INSTALLATION_ASSIGNMENT_NOT_ACCEPTED: 'Chưa xác nhận nhiệm vụ.',
    INSTALLATION_INVALID_STATE: 'Dự án chưa ở trạng thái cho phép bắt đầu.',
  }
  for (const [code, text] of Object.entries(messages)) {
    const blocked = { ...scheduled, startBlockedReason: code }
    assert.equal(canStartInstallation(blocked), false, code)
    assert.equal(startBlockedText(startBlockedCode(blocked)), text)
    assert.equal(startErrorText(code), text)
  }
  // startBlockedReason trống thì đọc startConditions.blockedReason
  const fromConditions = {
    ...scheduled,
    startConditions: { contractReady: true, surveyFeasible: false, blockedReason: 'INSTALLATION_SURVEY_NOT_VALID' },
  }
  assert.equal(startBlockedCode(fromConditions), 'INSTALLATION_SURVEY_NOT_VALID')
  assert.equal(startErrorText('VALIDATION_FAILED'), null)
})
