// Luật ghi vật tư đã dùng và sửa thiết bị đã lắp (src/lib/materials.ts). Chạy: npm test
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  assetCorrectionBody,
  formatDifference,
  isMaterialProductType,
  keyForAttempt,
  lotQuantityError,
  modifyBlockedText,
  parseQuantity,
} from '../src/lib/materials.ts'

describe('số lượng vật tư', () => {
  test('nhận dấu phẩy hoặc chấm, tối đa 3 số lẻ, 0 là đã ghi không dùng', () => {
    assert.deepEqual(parseQuantity('25,5'), { value: 25.5, error: null })
    assert.deepEqual(parseQuantity(' 30.125 '), { value: 30.125, error: null })
    assert.deepEqual(parseQuantity('0'), { value: 0, error: null })
  })

  test('từ chối số âm, quá 3 số lẻ, quá 1.000.000, ô trống', () => {
    assert.ok(parseQuantity('-1').error)
    assert.ok(parseQuantity('1,2345').error)
    assert.ok(parseQuantity('1000000,5').error)
    assert.ok(parseQuantity('').error)
    assert.ok(parseQuantity('abc').error)
  })

  test('chênh lệch có dấu, kiểu Việt Nam', () => {
    assert.equal(formatDifference(5), '+5')
    assert.equal(formatDifference(-4.5), '-4,5')
    assert.equal(formatDifference(0), '0')
  })
})

test('vật tư là loại không phải thiết bị theo dõi, không phải dịch vụ', () => {
  assert.equal(isMaterialProductType('CABLE'), true)
  assert.equal(isMaterialProductType('connector'), true)
  for (const t of [
    'SOLAR_PANEL',
    'INVERTER',
    'BATTERY',
    'METER',
    'INSTALLATION_LABOR',
    'TRANSPORT',
    'OTHER_SERVICE',
    '',
    null,
  ])
    assert.equal(isMaterialProductType(t), false, String(t))
})

test('Idempotency-Key: thử lại cùng thân lệnh giữ khoá, đổi thân lệnh thì khoá mới', () => {
  let n = 0
  const next = () => `key-${++n}`
  const first = keyForAttempt(null, '{"a":1}', next)
  assert.equal(first.key, 'key-1')
  assert.equal(keyForAttempt(first, '{"a":1}', next).key, 'key-1')
  assert.equal(keyForAttempt(first, '{"a":2}', next).key, 'key-2')
})

test('sửa lô thiết bị giữ nguyên sản phẩm, không gửi bảo hành; dòng có serial luôn 1', () => {
  const lot = {
    assetType: 'PANEL',
    productId: 'p1',
    manufacturer: 'Jinko',
    model: 'Tiger Neo',
    serialNumber: null,
    positionCode: 'ROOF',
    quantity: 15,
  }
  const body = assetCorrectionBody(lot, { quantity: 12, positionCode: ' ROOF ' }, 8, ' Đếm nhầm ')
  assert.deepEqual(body, {
    revision: 8,
    assetType: 'PANEL',
    productId: 'p1',
    manufacturer: 'Jinko',
    model: 'Tiger Neo',
    serialNumber: null,
    positionCode: 'ROOF',
    quantity: 12,
    reason: 'Đếm nhầm',
  })
  assert.equal('warrantyMonths' in body, false)
  assert.equal(
    assetCorrectionBody({ ...lot, serialNumber: 'HW-1' }, { quantity: 5, positionCode: '' }, 1, 'x').quantity,
    1,
  )
  assert.equal(lotQuantityError('12'), null)
  assert.ok(lotQuantityError('0'))
  assert.ok(lotQuantityError('1,5'))
})

test('quản lý chỉ xem nên không có câu báo khoá; kỹ thuật viên thì có', () => {
  assert.equal(modifyBlockedText('FORBIDDEN'), null)
  assert.equal(modifyBlockedText(null), null)
  assert.match(modifyBlockedText('INSTALLATION_INVALID_STATE'), /báo cáo hoàn thành/)
})

test('khoá Idempotency đúng ký tự và độ dài backend nhận', async () => {
  const { newIdempotencyKey } = await import('../src/lib/materials.ts')
  for (let i = 0; i < 20; i++) assert.match(newIdempotencyKey(), /^[A-Za-z0-9._:-]{8,100}$/)
})
