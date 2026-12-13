import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  LEGACY_PAYMENT_TIMING,
  customerRows,
  detailLabel,
  detailRows,
  paymentTiming,
  pricingOf,
  signatoryTitleText,
  termsBlocks,
} from '../src/lib/contract/content.ts'
import { contractRowStatus, payableSequence, planStage, planStageText } from '../src/lib/contract/plan.ts'
import {
  finalizeErrorText,
  reviewFinalized,
  reviewStepText,
  supplementBody,
  supplementError,
  supplementRows,
  identityError,
  identityValue,
  normalizeIdentity,
  withIdentity,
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
import {
  durationText,
  faultsText,
  replacementRows,
  scheduleState,
  warrantyGroups,
  warrantyRows,
} from '../src/lib/contract/warranty.ts'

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
  // Backend 17bde5f: thiếu / sai số định danh hoặc tài khoản thiếu họ tên, lỗi theo mục; không bao giờ in số định danh
  const identity = finalizeErrorText({
    code: 'CONTRACT_CUSTOMER_IDENTITY_VALIDATION_FAILED',
    fieldErrors: { identityNumber: ['Identity number must contain exactly 12 digits.'] },
  })
  assert.match(identity, /Số định danh cá nhân\/CCCD gồm đúng 12 chữ số/)
  assert.doesNotMatch(identity, /họ tên/)
  assert.match(
    finalizeErrorText({ code: 'CONTRACT_CUSTOMER_IDENTITY_VALIDATION_FAILED', details: { customerName: ['missing'] } }),
    /chưa có họ tên/,
  )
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
  // Họ tên lấy từ tài khoản, không ghi ở phần bổ sung
  assert.match(error('customerName'), /Họ tên khách lấy từ tài khoản/)
  assert.match(error('fullName'), /Họ tên khách lấy từ tài khoản/)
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
      { key: 'customerName', label: 'Họ và tên khách hàng', text: 'A' },
      { key: 'la', label: 'Thông tin bổ sung khác', text: '1' },
    ],
  )
  assert.equal(detailLabel('Representative_Name'), 'Người đại diện')
  assert.equal(detailLabel('citizen-id'), 'Số định danh cá nhân/CCCD')
  assert.equal(detailLabel('identityDocument'), 'Giấy tờ tùy thân')
  assert.deepEqual(pricingOf(null), { lines: [], servicePackages: [] })
})

test('bảo hành: thiếu chính sách khác hợp đồng chưa ghi; gom theo loại, hãng trước', () => {
  assert.equal(scheduleState({ state: 'COMPLETE', missingPolicyLines: [] }).tone, 'success')
  assert.equal(scheduleState({ state: 'INCOMPLETE', missingPolicyLines: ['Pin A'] }).tone, 'danger')
  assert.match(scheduleState({ state: 'INCOMPLETE', missingPolicyLines: ['Pin A'] }).text, /Pin A/)
  assert.equal(scheduleState({ state: 'NOT_RECORDED', missingPolicyLines: [] }).tone, 'neutral')
  assert.equal(durationText({ durationMonths: 12, startRule: 'HANDOVER' }), '12 tháng kể từ ngày bàn giao công trình')
  assert.equal(durationText({ durationMonths: 2, startRule: null }), '02 tháng')
  assert.equal(durationText({ durationMonths: null, startRule: 'HANDOVER' }), 'Chưa ghi thời hạn')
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
  // Chỉ tên lỗi, không in mã lỗi nội bộ
  assert.equal(
    faultsText([
      { code: 'E01', name: 'Mất kết nối' },
      { code: 'E02', name: 'Quá nhiệt' },
    ]),
    'Mất kết nối; Quá nhiệt',
  )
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

test('bổ sung hợp đồng: một ô Số định danh cá nhân/CCCD, khoá cũ đọc như identityNumber, không có họ tên', () => {
  // Khoá cũ cùng nghĩa thành đúng một dòng identityNumber ở đầu; khoá họ tên bị bỏ (họ tên lấy từ tài khoản)
  assert.deepEqual(
    supplementRows({ siteAccess: 'Cổng sau', identityDocumentNumber: '012345678901', customerName: 'X' }),
    [
      { key: 'identityNumber', value: '012345678901' },
      { key: 'siteAccess', value: 'Cổng sau' },
    ],
  )
  // Khoá chuẩn thắng khoá cũ
  assert.deepEqual(supplementRows({ citizenId: '111111111111', identityNumber: '222222222222' }), [
    { key: 'identityNumber', value: '222222222222' },
  ])
  assert.deepEqual(supplementRows(null), [])
  const rows = withIdentity([{ key: 'siteAccess', value: 'x' }], '0123 4567 8901')
  assert.equal(identityValue(rows), '0123 4567 8901')
  assert.deepEqual(withIdentity(rows, ''), [{ key: 'siteAccess', value: 'x' }])
  // Đúng 12 chữ số, bỏ khoảng trắng, giữ số 0 đầu, gửi dạng chuỗi
  assert.equal(normalizeIdentity('0123 4567 8901'), '012345678901')
  assert.equal(normalizeIdentity('12345678901'), null)
  assert.equal(normalizeIdentity('1234567890123'), null)
  assert.equal(normalizeIdentity('12345678901a'), null)
  assert.equal(identityError('', false), null)
  assert.match(identityError('', true), /Nhập Số định danh cá nhân\/CCCD/)
  assert.match(identityError('123'), /đúng 12 chữ số/)
  assert.equal(identityError('012345678901'), null)
  assert.deepEqual(supplementBody(rows), { identityNumber: '012345678901', siteAccess: 'x' })
  assert.deepEqual(
    supplementBody([
      { key: 'identityNumber', value: '' },
      { key: 'fullName', value: 'X' },
    ]),
    null,
  )
  assert.match(supplementError(withIdentity([], '123'), {}), /đúng 12 chữ số/)
  assert.match(supplementError([...rows, { key: 'citizenId', value: '1' }], {}), /một lần/)
})

test('bản xem trước hợp đồng: một dòng số định danh, chức danh tiếng Việt, điều khoản theo đoạn', () => {
  assert.deepEqual(customerRows({ customerName: 'Nguyễn Văn A' }, { idNumber: ' 012345678901 ', siteAccess: 'x' }), [
    { key: 'customerName', label: 'Họ và tên khách hàng', text: 'Nguyễn Văn A' },
    { key: 'identityNumber', label: 'Số định danh cá nhân/CCCD', text: '012345678901' },
  ])
  assert.deepEqual(customerRows({ customerName: 'A' }, null), [
    { key: 'customerName', label: 'Họ và tên khách hàng', text: 'A' },
  ])
  assert.equal(signatoryTitleText('Technical Manager'), 'Quản lý kỹ thuật')
  assert.equal(signatoryTitleText(' general  director '), 'Tổng giám đốc')
  assert.equal(signatoryTitleText(''), 'Đại diện SmartSolar')
  assert.equal(signatoryTitleText('Trưởng phòng'), 'Trưởng phòng')
  assert.deepEqual(termsBlocks('CĂN CỨ PHÁP LÝ\r\nBộ luật Dân sự 2015.\n\n1. ĐIỀU KHOẢN'), [
    { heading: true, text: 'CĂN CỨ PHÁP LÝ' },
    { heading: false, text: 'Bộ luật Dân sự 2015.' },
    { heading: true, text: '1. ĐIỀU KHOẢN' },
  ])
})

test('bảo hành và đổi mới miễn phí: hai mục riêng, đúng chữ PDF, không tự ghi thời hạn', () => {
  const base = {
    category: 'MANUFACTURER',
    durationMonths: 120,
    startRule: 'INSTALLATION_ACCEPTANCE',
    coveredFaults: [{ code: 'F1', name: 'Hỏng mạch' }],
    remedyScope: ['REPAIR', 'REPLACEMENT'],
    conditions: 'Còn tem',
    requiredEvidence: 'Ảnh lỗi',
    excludedFaults: [{ code: 'X1', name: 'Va đập' }],
    exclusions: 'Thiên tai',
    policyKey: 'BH-TEST',
    policyVersion: 3,
  }
  const warranty = warrantyRows(base)
  assert.deepEqual(
    warranty.map((r) => r.label),
    ['Thời hạn bảo hành', 'Thời điểm bắt đầu', 'Hạng mục bảo hành', 'Điều kiện bảo hành', 'Trường hợp loại trừ'],
  )
  assert.equal(warranty[0].value, '120 tháng')
  assert.equal(warranty[1].value, 'Kể từ ngày nghiệm thu công trình')
  assert.equal(warranty[2].value, 'Hỏng mạch. Phương thức khắc phục: Sửa chữa, Thay thế.')
  assert.equal(warranty[3].value, 'Còn tem. Hồ sơ cần có: Ảnh lỗi.')
  assert.equal(warranty[4].value, 'Va đập. Thiên tai.')
  // Không in mã lỗi, mã / phiên bản chính sách
  assert.doesNotMatch(JSON.stringify(warranty), /F1|X1|BH-TEST/)

  const independent = replacementRows({
    ...base,
    replacementTermsModel: 'INDEPENDENT',
    replacementDurationMonths: 2,
    replacementEligibleFaults: [{ code: 'F1', name: 'Hỏng mạch' }],
    replacementConditions: null,
    replacementExclusions: 'Tự ý tháo',
  })
  assert.deepEqual(independent, [
    { label: 'Thời hạn đổi mới', value: '02 tháng kể từ ngày nghiệm thu công trình' },
    { label: 'Hạng mục đổi mới', value: 'Hỏng mạch' },
    {
      label: 'Điều kiện đổi mới',
      value: 'Lỗi do nhà sản xuất được xác nhận, có đủ bằng chứng và được SmartSolar phê duyệt.',
    },
    { label: 'Trường hợp loại trừ', value: 'Tự ý tháo' },
  ])
  assert.deepEqual(
    replacementRows({ ...base, replacementTermsModel: 'INDEPENDENT', replacementDurationMonths: null }),
    [{ label: 'Đổi mới miễn phí', value: 'Không áp dụng' }],
  )
  // Mô hình cũ: không bao giờ tự ghi thời hạn đổi mới
  const legacy = replacementRows({
    ...base,
    replacementTermsModel: 'LEGACY_REMEDY_SCOPE',
    replacementDurationMonths: null,
  })
  assert.equal(legacy.length, 1)
  assert.match(legacy[0].value, /Không có thời hạn đổi mới riêng/)
  assert.doesNotMatch(legacy[0].value, /tháng/)
  assert.match(replacementRows({ ...base, remedyScope: ['REPAIR'] })[0].value, /^Không áp dụng/)
  // Bảo hành thi công không có mục đổi mới
  assert.deepEqual(
    replacementRows({
      ...base,
      category: 'INSTALLATION_WORKMANSHIP',
      replacementTermsModel: 'INDEPENDENT',
      replacementDurationMonths: 2,
    }),
    [],
  )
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
