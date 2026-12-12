import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detailRows, pricingOf } from '../src/lib/contract/content.ts'
import { reviewCleared, reviewStepText, supplementBody, supplementError } from '../src/lib/contract/review.ts'
import {
  base64Bytes,
  canSign,
  canWithdraw,
  codeInput,
  customerSigned,
  deliveryText,
  finalDocumentPollMs,
  hasSignature,
  isSigningCode,
  onSiteSignBody,
  requestedText,
  sameDocument,
  secondsUntil,
  signBody,
  signedWhere,
  techSignStepText,
  strokePath,
  techBlockerText,
  techSigningState,
  usesPaperFlow,
} from '../src/lib/contract/signing.ts'
import { durationText, scheduleState } from '../src/lib/contract/warranty.ts'

const pkg = (over = {}) => ({
  state: 'AWAITING_CUSTOMER_SIGNATURE',
  documentHash: 'abc',
  approvedRevision: 3,
  statement: { version: 'V-test', text: 'Tôi đồng ý' },
  blockers: [],
  signatures: [],
  signingSession: 1,
  pendingResetRequest: null,
  signingContent: {},
  ...over,
})
const signature = (over = {}) => ({ party: 'CUSTOMER', status: 'VALID', signingSession: 1, ...over })

test('thu 30% chỉ khi quản lý đã duyệt đúng bản hiện tại, hoặc hợp đồng cũ không có bước duyệt', () => {
  assert.equal(reviewCleared({ status: 'APPROVED', approvalCurrent: true }), true)
  assert.equal(reviewCleared({ status: 'APPROVED', approvalCurrent: false }), false)
  assert.equal(reviewCleared({ status: 'PENDING_REVIEW', approvalCurrent: false }), false)
  assert.equal(reviewCleared({ status: null, approvalCurrent: false }), true)
  assert.equal(reviewCleared(undefined), false)
  const returned = reviewStepText({ status: 'RETURNED', approvalCurrent: false, reason: 'Thiếu CCCD' })
  assert.equal(returned.done, false)
  assert.match(returned.detail, /Thiếu CCCD/)
})

test('thông tin bổ sung không ghi đè hợp đồng, giá hay bảo hành', () => {
  const customer = { customerName: 'A', customerEmail: null }
  const error = (key, value = 'x') => supplementError([{ key, value }], customer)
  assert.equal(error('identityDocument'), null)
  assert.equal(error('customerEmail'), null)
  assert.match(error('customerName'), /đã có/)
  assert.match(error('unit_Price'), /Không ghi/)
  assert.match(error('địa chỉ'), /không dấu/)
  assert.match(error('siteAccess', ' '), /Ghi nội dung/)
  assert.deepEqual(supplementBody([{ key: ' a ', value: ' b ' }]), { a: 'b' })
  assert.equal(supplementBody([]), null)
})

test('ký được chỉ khi backend mở bước ký và đủ mã băm, bản duyệt, nội dung', () => {
  assert.equal(canSign(pkg()), true)
  assert.equal(canSign(pkg({ documentHash: null })), false)
  assert.equal(canSign(pkg({ signingContent: null })), false)
  assert.equal(canSign(pkg({ blockers: ['DEPOSIT_NOT_VERIFIED'] })), false)
  assert.equal(canSign(pkg({ state: 'NOT_READY' })), false)
  assert.deepEqual(signBody(pkg(), 'file-1'), {
    documentHash: 'abc',
    approvedRevision: 3,
    acceptTerms: true,
    acceptanceStatementVersion: 'V-test',
    signatureFileId: 'file-1',
  })
})

test('đổi mã băm, bản duyệt, phiên ký hay câu đồng ý thì phải đọc lại', () => {
  assert.equal(sameDocument(pkg(), pkg()), true)
  for (const change of [
    { documentHash: 'x' },
    { approvedRevision: 4 },
    { signingSession: 2 },
    { statement: { version: 'V2', text: '' } },
  ])
    assert.equal(sameDocument(pkg(), pkg(change)), false)
})

test('rút được khi mình đã ký và Smart Solar chưa ký; chữ ký phiên cũ không tính', () => {
  const signed = pkg({ state: 'AWAITING_COMPANY_SIGNATURE', signatures: [signature()] })
  assert.equal(canWithdraw(signed), true)
  assert.equal(canWithdraw({ ...signed, signatures: [signature(), signature({ party: 'COMPANY' })] }), false)
  assert.equal(canWithdraw({ ...signed, state: 'SIGNED_IN_APP' }), false)
  assert.equal(canWithdraw({ ...signed, signingSession: 2 }), false)
  assert.equal(customerSigned(pkg({ signatures: [signature({ status: 'WITHDRAWN' })] })), null)
})

test('tiến độ bước ký của kỹ thuật viên theo gói ký', () => {
  assert.equal(techSignStepText(pkg({ state: 'SIGNED_IN_APP' })).done, true)
  assert.equal(
    techSignStepText(pkg({ state: 'AWAITING_COMPANY_SIGNATURE' })).detail,
    'Khách đã ký, chờ Smart Solar ký.',
  )
  assert.match(techSignStepText(pkg()).detail, /ký tại chỗ/)
  assert.match(
    techSignStepText(pkg({ customerSignatureRequestedAt: '2026-12-11T03:00:00Z' })).detail,
    /^Đã gửi khách ký lúc /,
  )
  assert.match(techSignStepText(pkg({ state: 'NOT_READY', blockers: ['SIGNING_RESET_PENDING'] })).detail, /ký lại/)
})

test('hỏi lại bản PDF có giới hạn', () => {
  assert.equal(finalDocumentPollMs({ status: 'GENERATING' }, 1), 5000)
  assert.equal(finalDocumentPollMs({ status: 'GENERATING' }, 24), false)
  assert.equal(finalDocumentPollMs({ status: 'FAILED' }, 1), false)
  assert.equal(finalDocumentPollMs({ status: 'GENERATED' }, 1), false)
})

test('nét ký: không nhận chấm hay vạch ngắn; đọc ảnh base64', () => {
  const line = (n, step) => Array.from({ length: n }, (_, i) => ({ x: i * step, y: i }))
  assert.equal(hasSignature([]), false)
  assert.equal(hasSignature([[{ x: 1, y: 1 }]]), false)
  assert.equal(hasSignature([line(10, 1)]), false)
  assert.equal(hasSignature([line(20, 5)]), true)
  assert.equal(strokePath([{ x: 1, y: 2 }]), 'M1.0 2.0L1.0 2.0')
  assert.deepEqual([...new Uint8Array(base64Bytes('data:image/png;base64,iVBO\nRw=='))], [0x89, 0x50, 0x4e, 0x47])
})

test('nội dung hợp đồng giữ mục lạ, chịu được bảng giá thiếu', () => {
  assert.deepEqual(detailRows({ customerName: 'A', la: 1, trong: null }), [
    { key: 'customerName', label: 'Khách hàng', text: 'A' },
    { key: 'la', label: 'la', text: '1' },
  ])
  assert.deepEqual(pricingOf(null), { lines: [], servicePackages: [] })
})

test('bảo hành: thiếu chính sách khác hợp đồng chưa ghi', () => {
  assert.equal(scheduleState({ state: 'INCOMPLETE', missingPolicyLines: ['Pin A'] }).tone, 'danger')
  assert.equal(scheduleState({ state: 'NOT_RECORDED', missingPolicyLines: [] }).tone, 'neutral')
  assert.equal(durationText({ durationMonths: 12, startRule: 'HANDOVER' }), '12 tháng, từ khi bàn giao')
})

test('kỹ thuật viên: hợp đồng mới ký trong app, bản giấy chỉ cho hợp đồng cũ hoặc bản giấy đã có', () => {
  assert.equal(usesPaperFlow(pkg(), false), false)
  assert.equal(usesPaperFlow(pkg({ state: 'NOT_READY', blockers: ['DEPOSIT_NOT_VERIFIED'] }), false), false)
  assert.equal(usesPaperFlow(pkg({ state: 'NOT_READY', blockers: ['LEGACY_CONTRACT_PAPER_FLOW_ONLY'] }), false), true)
  assert.equal(usesPaperFlow(pkg({ state: 'SIGNED_ON_PAPER', blockers: ['SIGNED_ON_PAPER'] }), false), true)
  // Bản giấy đang chụp dở hoặc đã chốt: giữ nguyên bằng chứng
  assert.equal(usesPaperFlow(pkg({ state: 'NOT_READY', blockers: ['PAPER_SIGNATURE_IN_PROGRESS'] }), true), true)
  assert.equal(usesPaperFlow(undefined, false), false)
  assert.equal(techSigningState('AWAITING_CUSTOMER_SIGNATURE').label, 'Chờ khách ký')
  assert.equal(techSigningState('AWAITING_COMPANY_SIGNATURE').label, 'Khách đã ký, chờ Smart Solar ký')
  assert.equal(techSigningState('SIGNED_IN_APP').tone, 'success')
  assert.match(techBlockerText('MANAGER_TECHNICAL_APPROVAL_NOT_CURRENT'), /quản lý duyệt/)
  assert.match(techBlockerText('DEPOSIT_NOT_VERIFIED'), /30%/)
  assert.equal(techBlockerText('CONTRACT_SIGNED'), 'Hợp đồng chưa ở bước ký.')
})

test('ký tại chỗ: mã 6 số, đếm ngược gửi lại, nơi nhận mã, lệnh ký gắn đúng bản', () => {
  assert.equal(codeInput(' 12a3-45 678'), '123456')
  assert.equal(isSigningCode('123456'), true)
  assert.equal(isSigningCode('12345'), false)
  const now = Date.parse('2026-12-11T10:00:00Z')
  assert.equal(secondsUntil('2026-12-11T17:00:30+07:00', now), 30)
  assert.equal(secondsUntil('2026-12-11T09:59:00Z', now), 0)
  assert.equal(secondsUntil(null, now), 0)
  assert.equal(
    deliveryText({ customerName: 'Chị An', deliveryChannels: ['IN_APP', 'EMAIL'], maskedEmail: 'a***@x.vn' }),
    'Đã gửi mã vào thông báo trong app của Chị An và email a***@x.vn. Khách đọc mã cho bạn.',
  )
  assert.doesNotMatch(
    deliveryText({ customerName: 'Chị An', deliveryChannels: ['IN_APP'], maskedEmail: null }),
    /email/,
  )
  const upload = {
    bucket: 'b',
    objectKey: 'contract-signatures/u/x.png',
    fileName: 'chu-ky.png',
    contentType: 'image/png',
    sizeBytes: 10,
  }
  assert.deepEqual(onSiteSignBody(pkg(), 'auth', upload), {
    signingAuthorization: 'auth',
    documentHash: 'abc',
    approvedRevision: 3,
    acceptTerms: true,
    acceptanceStatementVersion: 'V-test',
    ...upload,
  })
  assert.equal(
    signedWhere({ party: 'CUSTOMER', captureChannel: 'TECHNICIAN_DEVICE_ONSITE' }),
    'tại công trình, trên máy kỹ thuật viên',
  )
  assert.equal(signedWhere({ party: 'CUSTOMER', captureChannel: 'CUSTOMER_DEVICE' }), 'trong app của khách')
  assert.equal(signedWhere({ party: 'CUSTOMER' }), 'trong app của khách')
  assert.equal(requestedText(null), null)
  assert.match(requestedText('2026-12-11T03:00:00Z'), /^Đã gửi khách ký lúc /)
})
