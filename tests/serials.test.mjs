// Ghi serial thiết bị đã lắp (src/lib/serials.ts), theo SerialBatchRules / RegisterAssetsAsync của backend 0ff75df. Chạy: npm test
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { keyForAttempt } from '../src/lib/materials.ts'
import {
  SERIAL_BATCH_MAX,
  batchFieldErrors,
  checkSerialInput,
  draftHasInput,
  duplicateSerialOf,
  expandSerialRange,
  lotProgress,
  lotStep,
  normalizeSerial,
  parseSerialDraft,
  quantityProblemText,
  quantityProblems,
  registrationFailure,
  serialKey,
  serialPreview,
  serialRequest,
  serialSetError,
  splitSerialList,
  unidentifiedAssets,
} from '../src/lib/serials.ts'

const panel = { assetType: 'PANEL', productId: 'p-jinko', manufacturer: 'Jinko', model: 'Tiger Neo 550' }
const input = (patch) => ({
  mode: 'single',
  single: '',
  list: '',
  range: { prefix: '', start: '', end: '', suffix: '' },
  quantity: '',
  position: '',
  ...patch,
})
const open = { remaining: null, lotUnits: null, registered: new Set() }

describe('chuẩn hoá serial', () => {
  test('bỏ khoảng trắng hai đầu, viết hoa như ToUpperInvariant (ß giữ nguyên)', () => {
    assert.equal(normalizeSerial('  jk000001 \t'), 'JK000001')
    assert.equal(normalizeSerial('straße-1'), 'STRAßE-1')
  })

  test('dán danh sách: dòng Windows / Mac / iOS, dấu phẩy, chấm phẩy, tab; bỏ dòng trống', () => {
    const pasted = 'jk1\r\nJK2\n\n  jk3  ,JK4;JK5\tJK6\rJK7 JK8\n'
    assert.deepEqual(splitSerialList(pasted), ['JK1', 'JK2', 'JK3', 'JK4', 'JK5', 'JK6', 'JK7', 'JK8'])
    assert.deepEqual(splitSerialList('\n \n'), [])
  })

  test('trùng sau khi viết hoa, quá 100 ký tự, rỗng, quá 500 serial', () => {
    assert.match(serialSetError(['jk1', 'JK1'].map(normalizeSerial)), /lặp: JK1/)
    assert.match(serialSetError(['A'.repeat(101)]), /dài quá 100/)
    assert.match(serialSetError([]), /ít nhất một/)
    const many = Array.from({ length: SERIAL_BATCH_MAX + 1 }, (_, i) => `S${i}`)
    assert.match(serialSetError(many), /Tối đa 500/)
    assert.equal(serialSetError(many.slice(0, SERIAL_BATCH_MAX)), null)
    assert.equal(serialSetError(['A'.repeat(100)]), null)
  })
})

describe('dải serial', () => {
  test('giữ số 0 ở đầu, phần đầu / cuối, viết hoa', () => {
    const { serials, errors } = expandSerialRange({ prefix: 'jk', start: '000001', end: '000012', suffix: '-a' })
    assert.deepEqual(errors, {})
    assert.equal(serials.length, 12)
    assert.equal(serials[0], 'JK000001-A')
    assert.equal(serials[11], 'JK000012-A')
    assert.equal(serialPreview(serials), '12 serial: JK000001-A … JK000012-A')
  })

  test('18 chữ số tính bằng BigInt, không lệch như Number', () => {
    const { serials } = expandSerialRange({
      prefix: '',
      start: '999999999999999990',
      end: '999999999999999999',
      suffix: '',
    })
    assert.equal(serials.length, 10)
    assert.equal(serials[0], '999999999999999990')
    assert.equal(serials[9], '999999999999999999')
    // Number(999999999999999990) làm tròn thành 999999999999999900: cách cũ sẽ sinh sai
    assert.notEqual(String(Number('999999999999999990')), '999999999999999990')
  })

  test('một serial khi số đầu bằng số cuối; tối đa đúng 500', () => {
    assert.deepEqual(expandSerialRange({ prefix: 'X', start: '7', end: '7', suffix: '' }).serials, ['X7'])
    assert.equal(expandSerialRange({ prefix: '', start: '0001', end: '0500', suffix: '' }).serials.length, 500)
  })

  test('dải sai: ngược, khác số chữ số, không phải số, quá 18 chữ số, quá 500, ký tự lạ', () => {
    assert.ok(expandSerialRange({ prefix: '', start: '0010', end: '0009', suffix: '' }).errors.end)
    assert.ok(expandSerialRange({ prefix: '', start: '001', end: '0010', suffix: '' }).errors.end)
    assert.ok(expandSerialRange({ prefix: '', start: '1a', end: '20', suffix: '' }).errors.start)
    assert.ok(expandSerialRange({ prefix: '', start: '', end: '20', suffix: '' }).errors.start)
    assert.ok(expandSerialRange({ prefix: '', start: '1'.repeat(19), end: '1'.repeat(19), suffix: '' }).errors.start)
    assert.ok(expandSerialRange({ prefix: '', start: '0001', end: '0501', suffix: '' }).errors.range)
    assert.ok(expandSerialRange({ prefix: 'JK 1', start: '1', end: '2', suffix: '' }).errors.prefix)
    assert.ok(expandSerialRange({ prefix: 'A'.repeat(41), start: '1', end: '2', suffix: '' }).errors.prefix)
    assert.ok(expandSerialRange({ prefix: '', start: '1', end: '2', suffix: 'Ä' }).errors.suffix)
    // dài nhất có thể: 40 + 18 + 40 = 98 ký tự, vẫn dưới giới hạn 100 của một serial
    const longest = expandSerialRange({
      prefix: 'A'.repeat(40),
      start: '1'.repeat(18),
      end: '1'.repeat(18),
      suffix: 'B'.repeat(40),
    })
    assert.deepEqual([longest.errors, longest.serials[0].length], [{}, 98])
  })
})

describe('kiểm tra trước khi ghi', () => {
  test('từng thiết bị: một serial, gửi qua …/assets, bảo hành để backend lấy theo danh mục', () => {
    const one = input({ single: ' jk000025 ', position: ' Mái A ' })
    const checked = checkSerialInput(panel, one, open)
    assert.deepEqual([checked.serials, checked.units, checked.errors], [['JK000025'], 1, {}])
    assert.deepEqual(serialRequest(panel, one, checked.serials, checked.units), {
      endpoint: 'assets',
      body: {
        assets: [
          {
            assetType: 'PANEL',
            productId: 'p-jinko',
            manufacturer: 'Jinko',
            model: 'Tiger Neo 550',
            serialNumber: 'JK000025',
            positionCode: 'Mái A',
            warrantyMonths: null,
          },
        ],
      },
    })
  })

  test('danh sách: gửi serial-batch với serialNumbers đã chuẩn hoá', () => {
    const list = input({ mode: 'list', list: 'jk1\nJK2\njk3' })
    const checked = checkSerialInput(panel, list, open)
    assert.equal(checked.units, 3)
    const request = serialRequest(panel, list, checked.serials, checked.units)
    assert.equal(request.endpoint, 'serial-batch')
    assert.deepEqual(request.body.serialNumbers, ['JK1', 'JK2', 'JK3'])
    assert.equal(request.body.range, undefined)
  })

  test('dải: gửi đúng range (giữ số 0, phần cuối trống thành null), không gửi danh sách', () => {
    const range = input({ mode: 'range', range: { prefix: 'JK', start: '000001', end: '000012', suffix: ' ' } })
    const checked = checkSerialInput(panel, range, open)
    assert.equal(checked.units, 12)
    const request = serialRequest(panel, range, checked.serials, checked.units)
    assert.deepEqual(request.body.range, { prefix: 'JK', start: '000001', end: '000012', suffix: null })
    assert.equal(request.body.serialNumbers, undefined)
  })

  test('lô tạm: số lượng nguyên 1–10.000, serialNumber null', () => {
    assert.ok(checkSerialInput(panel, input({ mode: 'lot', quantity: '1,5' }), open).errors.quantity)
    assert.ok(checkSerialInput(panel, input({ mode: 'lot', quantity: '10001' }), open).errors.quantity)
    const lot = input({ mode: 'lot', quantity: '12' })
    const checked = checkSerialInput(panel, lot, open)
    assert.equal(checked.units, 12)
    assert.deepEqual(serialRequest(panel, lot, [], 12).body.assets[0].serialNumber, null)
    assert.equal(serialRequest(panel, lot, [], 12).body.assets[0].quantity, 12)
  })

  test('đúng bằng số còn được ghi thì nhận; quá thì báo; đã đủ thì báo sửa dòng ghi nhầm', () => {
    const twelve = input({ mode: 'range', range: { prefix: 'JK', start: '01', end: '12', suffix: '' } })
    assert.deepEqual(checkSerialInput(panel, twelve, { ...open, remaining: 12 }).errors, {})
    assert.match(checkSerialInput(panel, twelve, { ...open, remaining: 11 }).errors.range, /chỉ còn cho ghi 11/)
    assert.match(
      checkSerialInput(panel, input({ single: 'JK13' }), { ...open, remaining: 0 }).errors.single,
      /đủ số lượng/,
    )
  })

  test('bổ sung serial cho lô: không quá số của lô, không chọn lại cách ghi theo số lượng', () => {
    const context = { ...open, remaining: 0, lotUnits: 4 }
    assert.deepEqual(checkSerialInput(panel, input({ mode: 'list', list: 'A\nB\nC\nD' }), context).errors, {})
    assert.match(
      checkSerialInput(panel, input({ mode: 'list', list: 'A\nB\nC\nD\nE' }), context).errors.list,
      /tối đa 4/,
    )
    assert.ok(checkSerialInput(panel, input({ mode: 'lot', quantity: '4' }), context).errors.quantity)
  })

  test('serial đã ghi ở công trình này (cùng hãng, không phân biệt hoa thường) bị báo trước khi gửi', () => {
    const registered = new Set([serialKey('JINKO', 'JK000002')])
    const checked = checkSerialInput(panel, input({ mode: 'list', list: 'jk000001\njk000002' }), {
      ...open,
      registered,
    })
    assert.match(checked.errors.list, /JK000002/)
    const otherMaker = checkSerialInput({ ...panel, manufacturer: 'Longi' }, input({ single: 'JK000002' }), {
      ...open,
      registered,
    })
    assert.deepEqual(otherMaker.errors, {})
  })

  test('phải chọn sản phẩm danh mục; danh mục thiếu hãng / model thì báo ở ô đó để nhập tay, không chặn cả sản phẩm', () => {
    assert.ok(checkSerialInput(null, input({ single: 'A1' }), open).errors.productId)
    const noBrand = checkSerialInput({ ...panel, manufacturer: ' ' }, input({ single: 'A1' }), open).errors
    assert.deepEqual(Object.keys(noBrand), ['manufacturer'])
    const noModel = checkSerialInput({ ...panel, model: '' }, input({ single: 'A1' }), open).errors
    assert.deepEqual(Object.keys(noModel), ['model'])
    assert.ok(
      checkSerialInput({ ...panel, manufacturer: 'A'.repeat(101) }, input({ single: 'A1' }), open).errors.manufacturer,
    )
    // Nhập tay xong thì gửi được, bỏ khoảng trắng hai đầu
    const typed = { ...panel, manufacturer: ' Jinko Solar ' }
    const checked = checkSerialInput(typed, input({ single: 'a1' }), open)
    assert.deepEqual(checked.errors, {})
    assert.equal(
      serialRequest(typed, input({ single: 'a1' }), checked.serials, 1).body.assets[0].manufacturer,
      'Jinko Solar',
    )
  })
})

describe('thay lô đếm số bằng serial', () => {
  test('đủ số thì xoá lô, ít hơn thì giảm lô', () => {
    assert.deepEqual(lotStep(12, 12), { kind: 'remove' })
    assert.deepEqual(lotStep(12, 8), { kind: 'reduce', quantity: 4 })
  })

  test('đọc lại sau khi mất mạng: lô đã bỏ / giảm là xong, còn nguyên là chưa, khác đi là bị sửa nơi khác', () => {
    assert.equal(lotProgress(12, null, 12), 'done')
    assert.equal(lotProgress(12, { quantity: 12 }, 12), 'pending')
    assert.equal(lotProgress(12, { quantity: 10 }, 12), 'changed')
    assert.equal(lotProgress(12, { quantity: 4 }, 8), 'done')
    assert.equal(lotProgress(12, { quantity: 12 }, 8), 'pending')
    assert.equal(lotProgress(12, null, 8), 'changed')
  })

  test('bỏ lô xong mà ghi serial lỗi: nháp giữ serial, khoá và trạng thái đã bỏ lô qua lần mở app sau', () => {
    const draft = {
      projectId: 'pr1',
      product: panel,
      label: 'Jinko 550W',
      unit: 'tấm',
      ...input({ mode: 'range', range: { prefix: 'JK', start: '01', end: '12', suffix: '' } }),
      reason: 'Thay lô đếm số',
      lot: { assetId: 'lot-1', quantity: 12 },
      lotDone: true,
      attempt: { key: 'key-12345678', body: '{}' },
    }
    const back = parseSerialDraft(JSON.stringify(draft))
    assert.deepEqual(back, draft)
    assert.equal(draftHasInput(back), true)
    assert.equal(parseSerialDraft('{"projectId":1}'), null)
    assert.equal(parseSerialDraft('không phải json'), null)
  })
})

describe('lỗi backend', () => {
  test('mất mạng / hết giờ: giữ khoá để ghi lại không trùng; khoá đã dùng cho lệnh khác thì đổi khoá', () => {
    const timeout = registrationFailure({ status: 0, message: 'Không kết nối được.' }, 'range')
    assert.equal(timeout.newKey, false)
    assert.match(timeout.message, /không ghi trùng/)
    const body = JSON.stringify({ endpoint: 'serial-batch', body: { serialNumbers: ['A'] } })
    let made = 0
    const next = () => `key-${++made}-abcdef`
    const first = keyForAttempt(null, body, next)
    assert.equal(keyForAttempt(first, body, next).key, first.key)
    assert.notEqual(keyForAttempt(first, body.replace('A', 'B'), next).key, first.key)
    assert.equal(registrationFailure({ status: 409, code: 'INSTALLATION_IDEMPOTENCY_KEY_REUSED' }, 'list').newKey, true)
  })

  test('lỗi dải / danh sách theo ô', () => {
    assert.deepEqual(Object.keys(batchFieldErrors({ 'range.end': ['x'], 'range.prefix': ['y'] })).sort(), [
      'end',
      'prefix',
    ])
    assert.deepEqual(Object.keys(batchFieldErrors({ 'serialNumbers[3]': ['x'] })), ['list'])
    const failure = registrationFailure(
      {
        status: 400,
        code: 'INSTALLATION_SERIAL_BATCH_VALIDATION_FAILED',
        details: { range: ['too many'] },
        message: 'm',
      },
      'range',
    )
    assert.ok(failure.errors.range)
  })

  test('vượt số lượng: đọc số của backend thành câu tiếng Việt ở ô nhập', () => {
    const details = { 'type:PANEL': ['Authorized 12, already registered 12, requested 1.'] }
    assert.deepEqual(quantityProblems(details), [{ assetType: 'PANEL', authorized: 12, registered: 12, requested: 1 }])
    assert.equal(quantityProblemText(quantityProblems(details)), 'Tấm pin: hợp đồng cho phép 12, đã ghi 12, lần này 1.')
    const failure = registrationFailure(
      { status: 409, code: 'INSTALLATION_ASSET_QUANTITY_EXCEEDED', details },
      'single',
    )
    assert.match(failure.errors.single, /cho phép 12/)
  })

  test('serial trùng trên hệ thống: chỉ ra serial, không ghi gì', () => {
    assert.equal(duplicateSerialOf('Serial JK000003 from JINKO is already registered.'), 'JK000003')
    assert.equal(duplicateSerialOf('The same serial number appears twice in the request.'), null)
    const failure = registrationFailure(
      {
        status: 409,
        code: 'INSTALLATION_DUPLICATE_SERIAL',
        serverMessage: 'Serial JK000003 from JINKO is already registered.',
      },
      'list',
    )
    assert.match(failure.errors.list, /JK000003/)
  })

  test('báo hoàn thành thiếu serial: danh sách dòng còn ghi theo số lượng', () => {
    assert.deepEqual(
      unidentifiedAssets({
        unidentified: [
          { assetId: 'a1', assetType: 'PANEL', quantity: 4 },
          { assetType: 'INVERTER', quantity: 1 },
        ],
      }),
      [{ assetId: 'a1', assetType: 'PANEL', quantity: 4 }],
    )
    assert.deepEqual(unidentifiedAssets(null), [])
  })
})

test('serial vừa ghi xong không bị báo "Đã ghi ở công trình này"; nháp đã lưu bị bỏ', async () => {
  const { checkSerialInput, savedKeys, serialsAlreadySaved, draftSerials } = await import('../src/lib/serials.ts')
  const product = { assetType: 'INVERTER', productId: 'p1', manufacturer: 'Huawei', model: 'SUN' }
  const input = {
    mode: 'single',
    single: 'hk002',
    list: '',
    range: { prefix: '', start: '', end: '', suffix: '' },
    quantity: '',
    position: '',
    product,
  }
  const before = savedKeys([{ manufacturer: 'Huawei', serialNumber: 'HK001' }])
  const after = savedKeys([
    { manufacturer: 'Huawei', serialNumber: 'HK001' },
    { manufacturer: 'huawei ', serialNumber: 'HK002' },
    { manufacturer: 'Huawei', serialNumber: null },
  ])
  assert.deepEqual(draftSerials(input), ['HK002'])
  // Lúc bấm ghi: chưa có, hợp lệ
  assert.equal(
    checkSerialInput(product, input, { remaining: 5, lotUnits: null, registered: before }).errors.single,
    undefined,
  )
  // Danh sách mới có HK002: hộp giữ danh sách lúc bấm ghi nên không báo đỏ; nháp còn sót thì nhận ra là đã lưu
  assert.match(
    checkSerialInput(product, input, { remaining: 5, lotUnits: null, registered: after }).errors.single,
    /Đã ghi ở công trình này/,
  )
  assert.equal(serialsAlreadySaved(input, after), true)
  assert.equal(serialsAlreadySaved(input, before), false)
  assert.equal(serialsAlreadySaved({ ...input, mode: 'lot', quantity: '3' }, after), false)
  assert.equal(serialsAlreadySaved({ ...input, single: ' ' }, after), false)
})
