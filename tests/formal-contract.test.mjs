// Backend 9a1b0f6: hợp đồng tiếng Việt chính thức, điều khoản hợp đồng / báo giá không giới hạn độ dài, thời điểm thanh toán theo
// `dueText` của server, thân yêu cầu quá 1 MiB trả 413 (có thể không kèm phong bì ApiResponse)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paymentTiming, termsBlocks } from '../src/lib/contract/content.ts'
import { apiErrorFrom, unwrapResponse } from '../src/lib/api/errors.ts'

const paragraph = (n) =>
  `${n}.1. Bên A có trách nhiệm cung cấp, lắp đặt hệ thống điện mặt trời đúng chủng loại, số lượng thiết bị đã ghi trong báo giá; ` +
  'bảo đảm an toàn điện, phòng cháy chữa cháy và kết cấu mái theo kết quả khảo sát tại công trình của Bên B.'

const formalTerms = () => {
  const lines = ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Độc lập - Tự do - Hạnh phúc', '', 'THÔNG TIN CÁC BÊN']
  for (let n = 1; n <= 10; n++) {
    lines.push('', `ĐIỀU ${n}. NỘI DUNG ĐIỀU ${n}`)
    for (let k = 0; k < 12; k++) lines.push(paragraph(n))
  }
  return lines.join('\n')
}

test('điều khoản 20.000+ ký tự: hiện đủ từng dòng, không cắt, không thêm chữ', () => {
  const terms = formalTerms()
  assert.ok(terms.length > 20_000, `độ dài ${terms.length}`)
  const blocks = termsBlocks(terms)
  const expected = terms
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  assert.deepEqual(
    blocks.map((b) => b.text),
    expected,
  )
  assert.equal(blocks.map((b) => b.text).join('').length, expected.join('').length)
  assert.ok(blocks.every((b) => !b.text.endsWith('…')))
})

test('điều khoản: dòng "ĐIỀU n. TIÊU ĐỀ" là tiêu đề, đoạn văn thường thì không; giữ CRLF', () => {
  const blocks = termsBlocks(
    'ĐIỀU 8. THANH TOÁN\r\n8.8. Bên B chịu trách nhiệm khi chậm thanh toán.\r\n\r\nĐIỀU 9. HIỆU LỰC',
  )
  assert.deepEqual(
    blocks.map((b) => [b.heading, b.text]),
    [
      [true, 'ĐIỀU 8. THANH TOÁN'],
      [false, '8.8. Bên B chịu trách nhiệm khi chậm thanh toán.'],
      [true, 'ĐIỀU 9. HIỆU LỰC'],
    ],
  )
  assert.deepEqual(termsBlocks(null), [])
})

test('thời điểm thanh toán: hiện đúng dueText server trả, không tự viết "72 giờ"', () => {
  const deposit = { sequence: 1, kind: 'DEPOSIT', amount: 30, dueText: 'Sau khi hai bên hoàn tất ký kết hợp đồng' }
  const balance = { sequence: 2, kind: 'BALANCE', amount: 70, dueText: 'Sau khi Bên B xác nhận nghiệm thu hệ thống' }
  assert.equal(paymentTiming(deposit, true), 'Sau khi hai bên hoàn tất ký kết hợp đồng')
  assert.equal(paymentTiming(balance, true), 'Sau khi Bên B xác nhận nghiệm thu hệ thống')
  // Hợp đồng ký trước đó giữ câu của chính nó
  const old = {
    ...deposit,
    dueText: 'Sau khi khách hàng ký và đại diện có thẩm quyền của SmartSolar ký xác nhận hợp đồng',
  }
  assert.equal(paymentTiming(old, true), old.dueText)
  assert.doesNotMatch(paymentTiming(balance, true), /72/)
})

test('413 không kèm phong bì: câu tiếng Việt về dung lượng', () => {
  const error = apiErrorFrom(413, null)
  assert.equal(error.status, 413)
  assert.match(error.message, /quá lớn/)
  assert.throws(
    () => unwrapResponse(413, null),
    (e) => e.status === 413 && /1 MB/.test(e.message),
  )
})
