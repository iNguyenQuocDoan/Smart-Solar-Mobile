import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  LEGACY_PAYMENT_TIMING,
  detailLabel,
  detailRows,
  paymentTiming,
  pricingOf,
} from '../src/lib/contract/content.ts'
import { contractRowStatus, payableSequence, planStage, planStageText } from '../src/lib/contract/plan.ts'
import {
  finalizeErrorText,
  reviewFinalized,
  reviewStepText,
  supplementBody,
  SUPPLEMENT_PRESETS,
  hasPreset,
  missingPresets,
  supplementDefault,
  supplementError,
} from '../src/lib/contract/review.ts'
import {
  base64Bytes,
  blockerText,
  canSign,
  canWithdraw,
  customerSigned,
  finalDocumentPollMs,
  hasSignature,
  sameDocument,
  signBody,
  techSignStepText,
  strokePath,
  techBlockerText,
  techSigningState,
  usesPaperFlow,
} from '../src/lib/contract/signing.ts'
import { durationText, faultsText, policyText, scheduleState, warrantyGroups } from '../src/lib/contract/warranty.ts'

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

test('hoàn tất hợp đồng (V4): đã hoàn tất khi bản hoàn tất còn hiện hành; quản lý từ chối thì sửa và hoàn tất lại', () => {
  assert.equal(reviewFinalized({ status: 'PENDING_REVIEW', approvalCurrent: true }), true)
  // Sửa sau khi hoàn tất: phải hoàn tất lại, hai bên ký lại bản mới
  assert.equal(reviewFinalized({ status: 'PENDING_REVIEW', approvalCurrent: false }), false)
  assert.equal(reviewFinalized({ status: 'APPROVED', approvalCurrent: true }), true)
  assert.equal(reviewFinalized({ status: 'DRAFT', approvalCurrent: false }), false)
  assert.equal(reviewFinalized({ status: 'RETURNED', approvalCurrent: false }), false)
  assert.equal(reviewFinalized({ status: null, approvalCurrent: false }), true)
  assert.equal(reviewFinalized(undefined), false)
  const returned = reviewStepText({ status: 'RETURNED', approvalCurrent: false, reason: 'Thiếu CCCD' })
  assert.equal(returned.done, false)
  assert.match(returned.detail, /Quản lý từ chối: Thiếu CCCD/)
  assert.match(reviewStepText({ status: 'DRAFT', approvalCurrent: false, reason: null }).detail, /Gửi cho khách/)
  assert.equal(reviewStepText({ status: 'PENDING_REVIEW', approvalCurrent: true, reason: null }).done, true)
})

test('lỗi hoàn tất: mục khảo sát và dòng bảo hành còn thiếu, bản cũ, khách đã ký', () => {
  assert.match(
    finalizeErrorText({
      code: 'CONTRACT_SURVEY_NOT_FEASIBLE',
      details: { missingAssessment: ['structuralSuitability'] },
    }),
    /còn thiếu đánh giá: structuralSuitability/,
  )
  assert.match(
    finalizeErrorText({ code: 'CONTRACT_WARRANTY_POLICY_MISSING', details: { missingPolicyLines: ['Inverter X'] } }),
    /chính sách bảo hành: Inverter X/,
  )
  assert.equal(
    finalizeErrorText({ code: 'CONTRACT_SURVEY_NOT_FEASIBLE' }),
    'Khảo sát chưa đủ điều kiện lắp đặt nên không hoàn tất được hợp đồng.',
  )
  // Mã đã gỡ ở backend không còn câu riêng
  assert.equal(finalizeErrorText({ code: 'CONTRACT_SURVEY_CONDITIONS_NOT_CONFIRMED' }), null)
  assert.match(finalizeErrorText({ code: 'CONTRACT_STALE_REVISION' }), /tải lại/)
  assert.match(finalizeErrorText({ code: 'CONTRACT_INVALID_STATE' }), /Khách đã ký/)
  assert.equal(finalizeErrorText({ code: 'VALIDATION_FAILED' }), null)
  assert.equal(finalizeErrorText(null), null)
})

test('kế hoạch 30/70 (V4): khoản trả được theo giai đoạn backend, không suy từ trạng thái ký', () => {
  assert.equal(payableSequence({ stage: 'DRAFT_CREATED' }), null)
  assert.equal(payableSequence({ stage: 'SIGNED_AWAITING_DEPOSIT' }), 1)
  assert.equal(payableSequence({ stage: 'READY_FOR_INSTALLATION' }), null)
  assert.equal(payableSequence({ stage: 'BALANCE_DUE' }), 2)
  assert.equal(payableSequence({ stage: 'BALANCE_OVERDUE' }), 2)
  assert.equal(payableSequence({ stage: 'FULLY_PAID' }), null)
  // Hợp đồng cũ đặt cọc trước: đã đặt cọc, chờ ký bản giấy
  assert.equal(payableSequence({ stage: 'DEPOSIT_VERIFIED' }), null)
  assert.equal(payableSequence(null), null)
  // Hợp đồng cũ đặt cọc trước chưa trả cọc: backend báo DRAFT_CREATED, khoản 30% trả trước khi ký
  assert.equal(payableSequence({ stage: 'DRAFT_CREATED' }, 'AWAITING_SIGNATURE'), 1)
  assert.equal(payableSequence({ stage: 'DRAFT_CREATED' }, 'DRAFT'), null)
  assert.match(planStageText({ stage: 'DRAFT_CREATED' }, 'AWAITING_SIGNATURE'), /đặt cọc 30% trước/)
  assert.equal(planStage('SIGNED_AWAITING_DEPOSIT').label, 'Đã ký, chờ đặt cọc 30%')
  assert.equal(planStage('LẠ').label, 'LẠ')
  assert.match(planStageText({ stage: 'DRAFT_CREATED' }), /sau khi bạn và Smart Solar đã ký/)
  assert.match(planStageText({ stage: 'BALANCE_OVERDUE' }), /quá hạn/)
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
  assert.equal(canSign(pkg({ blockers: ['WARRANTY_POLICY_MISSING'] })), false)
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

test('tiến độ bước ký của kỹ thuật viên theo gói ký (chỉ đọc)', () => {
  assert.equal(techSignStepText(pkg({ state: 'SIGNED_IN_APP' })).done, true)
  assert.equal(
    techSignStepText(pkg({ state: 'AWAITING_COMPANY_SIGNATURE' })).detail,
    'Khách đã ký, chờ quản lý Smart Solar ký xác nhận.',
  )
  assert.match(techSignStepText(pkg()).detail, /app của khách/)
  assert.match(techSignStepText(pkg({ state: 'NOT_READY', blockers: ['SIGNING_RESET_PENDING'] })).detail, /ký lại/)
  assert.match(
    techSignStepText(pkg({ state: 'NOT_READY', blockers: ['CONTRACT_NOT_FINALIZED'] })).detail,
    /Gửi cho khách/,
  )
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
  assert.deepEqual(
    detailRows({ customerName: 'A', la: 1, trong: null, propertySiteId: '3f2504e0-4f89-11d3-9a0c-0305e82c3301' }),
    [
      { key: 'customerName', label: 'Tên khách hàng', text: 'A' },
      { key: 'la', label: 'Thông tin bổ sung khác', text: '1' },
    ],
  )
  assert.equal(detailLabel('Representative_Name'), 'Người đại diện')
  assert.equal(detailLabel('citizen-id'), 'Số CCCD')
  assert.equal(detailLabel('identityDocument'), 'Giấy tờ tùy thân')
  assert.deepEqual(pricingOf(null), { lines: [], servicePackages: [] })
})

test('bảo hành: thiếu chính sách khác hợp đồng chưa ghi; gom theo loại, hãng trước', () => {
  assert.equal(scheduleState({ state: 'COMPLETE', missingPolicyLines: [] }).tone, 'success')
  assert.equal(scheduleState({ state: 'INCOMPLETE', missingPolicyLines: ['Pin A'] }).tone, 'danger')
  assert.match(scheduleState({ state: 'INCOMPLETE', missingPolicyLines: ['Pin A'] }).text, /Pin A/)
  assert.equal(scheduleState({ state: 'NOT_RECORDED', missingPolicyLines: [] }).tone, 'neutral')
  assert.equal(durationText({ durationMonths: 12, startRule: 'HANDOVER' }), '12 tháng, từ khi bàn giao')
  const groups = warrantyGroups([
    { id: 1, category: 'INSTALLATION_WORKMANSHIP' },
    { id: 2, category: 'OTHER_KIND' },
    { id: 3, category: 'MANUFACTURER' },
    { id: 4, category: 'MANUFACTURER' },
  ])
  assert.deepEqual(
    groups.map((g) => [g.category, g.items.map((i) => i.id)]),
    [
      ['MANUFACTURER', [3, 4]],
      ['INSTALLATION_WORKMANSHIP', [1]],
      ['OTHER_KIND', [2]],
    ],
  )
  assert.equal(groups[0].label, 'Bảo hành của hãng')
  assert.equal(policyText({ policyKey: 'BH-INV', policyVersion: 3 }), 'BH-INV v3')
  assert.equal(policyText({ policyKey: null, policyVersion: null }), null)
  assert.equal(faultsText([{ code: 'E01', name: 'Mất kết nối' }]), 'E01 Mất kết nối')
  assert.equal(faultsText([]), null)
})

test('kỹ thuật viên: hợp đồng mới ký trong app, bản giấy chỉ cho hợp đồng cũ đặt cọc trước hoặc bản giấy đã chốt', () => {
  assert.equal(usesPaperFlow('DRAFT', pkg()), false)
  assert.equal(usesPaperFlow('SIGNED', pkg({ state: 'SIGNED_IN_APP' })), false)
  assert.equal(
    usesPaperFlow('AWAITING_SIGNATURE', pkg({ state: 'NOT_READY', blockers: ['LEGACY_CONTRACT_PAPER_FLOW_ONLY'] })),
    true,
  )
  assert.equal(usesPaperFlow('SIGNED', pkg({ state: 'SIGNED_ON_PAPER', blockers: ['SIGNED_ON_PAPER'] })), true)
  assert.equal(usesPaperFlow('AWAITING_SIGNATURE', undefined), true)
  assert.equal(usesPaperFlow(undefined, undefined), false)
  assert.equal(techSigningState('AWAITING_CUSTOMER_SIGNATURE').label, 'Chờ khách ký')
  assert.equal(techSigningState('AWAITING_COMPANY_SIGNATURE').label, 'Khách đã ký, chờ quản lý ký xác nhận')
  assert.equal(techSigningState('SIGNED_IN_APP').tone, 'success')
  assert.match(techBlockerText('WARRANTY_POLICY_MISSING'), /chính sách bảo hành/)
  assert.match(techBlockerText('LEGACY_CONTRACT_PAPER_FLOW_ONLY'), /bản giấy/)
  assert.equal(techBlockerText('CONTRACT_SIGNED'), 'Hợp đồng chưa ở bước ký.')
  assert.match(blockerText('CONTRACT_NOT_FINALIZED'), /thông báo khi hợp đồng sẵn sàng/)
  assert.equal(blockerText('CONTRACT_PAID'), 'Hợp đồng chưa ở bước ký.')
})

test('danh sách hợp đồng của khách: chờ bạn ký, chờ đặt cọc, 70% đến hạn lên đầu', () => {
  const draft = { status: 'DRAFT', paymentPlan: { stage: 'DRAFT_CREATED' } }
  // V4: hợp đồng chờ khách ký vẫn là DRAFT, chỉ gói ký cho biết
  assert.deepEqual(contractRowStatus(draft, 'AWAITING_CUSTOMER_SIGNATURE'), {
    label: 'Chờ bạn ký',
    tone: 'danger',
    todo: true,
  })
  assert.equal(contractRowStatus(draft, 'AWAITING_COMPANY_SIGNATURE').todo, false)
  assert.equal(contractRowStatus(draft, 'NOT_READY').todo, false)
  assert.equal(contractRowStatus(draft, null).label, 'Đang hoàn tất, chờ ký')
  const awaitingDeposit = { status: 'SIGNED', paymentPlan: { stage: 'SIGNED_AWAITING_DEPOSIT' } }
  assert.deepEqual(contractRowStatus(awaitingDeposit, 'SIGNED_IN_APP'), {
    label: 'Chờ đặt cọc 30%',
    tone: 'danger',
    todo: true,
  })
  assert.equal(contractRowStatus({ status: 'SIGNED', paymentPlan: { stage: 'BALANCE_OVERDUE' } }).todo, true)
  assert.equal(contractRowStatus({ status: 'SIGNED', paymentPlan: { stage: 'READY_FOR_INSTALLATION' } }).todo, false)
  // Hợp đồng cũ: đặt cọc trước rồi ký giấy; trả 100% chờ ký
  assert.equal(
    contractRowStatus({ status: 'AWAITING_SIGNATURE', paymentPlan: { stage: 'DRAFT_CREATED' } }).label,
    'Chờ đặt cọc 30%',
  )
  assert.equal(
    contractRowStatus({ status: 'AWAITING_SIGNATURE', paymentPlan: { stage: 'DEPOSIT_VERIFIED' } }).todo,
    true,
  )
  assert.equal(contractRowStatus({ status: 'AWAITING_SIGNATURE', paymentPlan: null }).todo, true)
  assert.equal(contractRowStatus({ status: 'PAID', paymentPlan: null }).todo, false)
})

test('bổ sung hợp đồng: không còn gợi ý lối vào công trình, người đại diện điền sẵn họ tên khách', () => {
  assert.deepEqual([...SUPPLEMENT_PRESETS], ['identityDocumentNumber', 'representativeName'])
  assert.equal(supplementDefault('representativeName', { customerName: '  Nguyễn Văn A ' }), 'Nguyễn Văn A')
  assert.equal(supplementDefault('representativeName', { customerName: null }), '')
  assert.equal(supplementDefault('representativeName', null), '')
  assert.equal(supplementDefault('identityDocumentNumber', { customerName: 'Nguyễn Văn A' }), '')
})

test('bổ sung hợp đồng: đã có số giấy tờ / người đại diện dưới khoá cùng nghĩa thì không gợi ý thêm ô nữa', () => {
  assert.deepEqual(missingPresets([]), ['identityDocumentNumber', 'representativeName'])
  // Ảnh lỗi: đã nhập số giấy tờ (khoá cũ) và người đại diện mà vẫn còn nút "Số giấy tờ tùy thân"
  for (const key of [
    'identityDocumentNumber',
    'identityNumber',
    'IdentityDocumentNumber',
    'identity_document_number',
    'identityDocument',
    'citizenId',
  ])
    assert.deepEqual(missingPresets([{ key }, { key: 'representativeName' }]), [], key)
  assert.deepEqual(missingPresets([{ key: 'representative' }]), ['identityDocumentNumber'])
  assert.equal(hasPreset([{ key: 'identityNumber' }], 'identityDocumentNumber'), true)
  assert.equal(hasPreset([{ key: 'identityIssuedBy' }], 'identityDocumentNumber'), false)
  assert.equal(hasPreset([{ key: 'representativeTitle' }], 'representativeName'), false)
})

test('điều khoản thanh toán: dùng dueText của backend, nội dung khoá trước thì dẫn về điều khoản đã ký', () => {
  const deposit = {
    sequence: 1,
    kind: 'DEPOSIT',
    amount: 1,
    dueText: 'Sau khi khách hàng và đại diện SmartSolar ký hợp đồng',
  }
  assert.equal(paymentTiming(deposit, true), 'Sau khi khách hàng và đại diện SmartSolar ký hợp đồng')
  assert.equal(paymentTiming({ sequence: 2, kind: 'BALANCE', amount: 1 }, true), LEGACY_PAYMENT_TIMING)
  assert.equal(paymentTiming({ sequence: 2, kind: 'BALANCE', amount: 1, dueText: ' ' }, false).includes('đã ký'), false)
})
