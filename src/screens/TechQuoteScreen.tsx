import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CartEditor } from '@/components/quotation/CartEditor'
import { IssuedQuotation } from '@/components/quotation/IssuedQuotation'
import { DecisionSheet, PresentQuotation } from '@/components/quotation/OnSiteDecision'
import { Callout } from '@/components/quotation/QuotationContent'
import {
  BackButton,
  Button,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { useTechJob } from '@/hooks/queries'
import {
  useCartWriting,
  useCatalog,
  useCreateCart,
  useInstallmentPayment,
  useIssueCart,
  useOnsiteSurvey,
  useReviseCart,
  useTechQuotations,
} from '@/hooks/techJob'
import { agreementWithdrawal, DEPOSIT_SEQUENCE } from '@/lib/payment/rules'
import { ApiError } from '@/lib/api/errors'
import type { OnSiteDecision, QuotationView } from '@/lib/api/types'
import {
  blockedKindsOf,
  DECISION_TEXT,
  formatQuotationMoney as money,
  issueErrorMessage,
  quotationErrorMessage,
  quotationStatusMeta,
  quotationTitle,
} from '@/lib/quotation/display'
import {
  canCreateCart,
  canRecordAgreed,
  cartIssueBlockers,
  customerTotal,
  isIssuedView,
  isTechnicianDraft,
  priceProblemLineIds,
  workingQuotation,
} from '@/lib/quotation/rules'
import { useAppTheme } from '@/theme/theme'

// Bước 2 tại công trình: báo giá lắp đặt do kỹ thuật viên đã khảo sát lập, như một giỏ hàng. Chọn sản phẩm danh mục và số lượng
// (lấy nhanh từ bảng vật tư của biên bản), chốt giá, trình bày cho khách trên máy này rồi ghi khách đồng ý / không / muốn sửa.
// Ghi khách đồng ý là backend lập ngay hợp đồng 30/70. Như TechnicianQuotationPanel.tsx của web

export function TechQuoteScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const survey = useOnsiteSurvey(appointmentId)
  const surveyCompleted = survey.data?.status === 'COMPLETED'
  const surveyRequestId = job.data?.surveyRequestId
  const quotes = useTechQuotations(surveyRequestId, { enabled: surveyCompleted })
  const catalog = useCatalog()
  const create = useCreateCart()
  const issue = useIssueCart()
  const revise = useReviseCart()
  const writing = useCartWriting()
  const [error, setError] = useState<string | null>(null)
  const [flaggedLineIds, setFlaggedLineIds] = useState<string[]>([])
  const [flaggedKinds, setFlaggedKinds] = useState<string[]>([])
  const [presenting, setPresenting] = useState(false)
  const [deciding, setDeciding] = useState<OnSiteDecision | null>(null)

  const list = quotes.data ?? []
  const working = workingQuotation(list)
  const feasibility = survey.data?.data.installationFeasibility
  const billOfMaterials = survey.data?.data.billOfMaterials
  const draft = working && isTechnicianDraft(working) ? working : null
  const issued = working && !draft && isIssuedView(working) ? working : null
  const status = working && working.status !== 'DRAFT' ? quotationStatusMeta(working) : null
  // Khách đã đồng ý: khoản 30% quyết định còn ghi khách đổi ý được không
  const agreedContract = issued?.status === 'ACCEPTED' ? (issued.contractId ?? null) : null
  const deposit = useInstallmentPayment(agreedContract, DEPOSIT_SEQUENCE)
  const withdrawal = deposit.data ? agreementWithdrawal(deposit.data) : null
  const openPayment = () => router.push({ pathname: '/tech/job/[id]/payment', params: { id: appointmentId } })
  const openReview = () => router.push({ pathname: '/tech/job/[id]/review', params: { id: appointmentId } })
  const loading = job.isPending || survey.isPending || (surveyCompleted && quotes.isPending)
  const loadError = job.error ?? survey.error ?? (surveyCompleted ? quotes.error : null)

  function refresh() {
    void job.refetch()
    void survey.refetch()
    if (surveyCompleted) void quotes.refetch()
  }

  async function startCart() {
    if (!surveyRequestId) return
    setError(null)
    try {
      await create.mutateAsync(surveyRequestId)
    } catch (e) {
      setError(quotationErrorMessage(e))
    }
  }

  function askIssue(q: QuotationView) {
    setError(null)
    Alert.alert(
      'Chốt báo giá?',
      `${q.lines.length} dòng, tạm tính ${money(customerTotal(q))}. Hệ thống tính lại giá theo danh mục lúc chốt, cộng thuế và đặt hạn hiệu lực. Không gửi gì vào ứng dụng của khách.\n\nChốt rồi thì không sửa được; muốn đổi phải lập bản sửa.`,
      [
        { text: 'Xem lại', style: 'cancel' },
        { text: 'Chốt báo giá', onPress: () => void runIssue(q) },
      ],
    )
  }

  async function runIssue(q: QuotationView) {
    try {
      await issue.mutateAsync({ quotationId: q.quotationId, revision: q.revision })
      setFlaggedLineIds([])
      setFlaggedKinds([])
    } catch (e) {
      if (e instanceof ApiError) setFlaggedLineIds(priceProblemLineIds(e.details))
      setFlaggedKinds(blockedKindsOf(e))
      setError(issueErrorMessage(e, q))
    }
  }

  async function startRevision(q: QuotationView) {
    setError(null)
    try {
      await revise.mutateAsync(q.quotationId)
    } catch (e) {
      setError(quotationErrorMessage(e))
    }
  }

  function decided(view: QuotationView, decision: OnSiteDecision) {
    setDeciding(null)
    setPresenting(false)
    if (decision !== 'AGREED') Alert.alert(DECISION_TEXT[decision].done)
    else if (view.contractId)
      Alert.alert(
        'Đã ghi khách đồng ý',
        'Hợp đồng 30/70 đã được lập theo báo giá này. Bước tiếp theo: kiểm tra, bổ sung rồi bấm Hoàn tất để ký; khách và Smart Solar ký xong mới thu khoản 30%.',
        [
          { text: 'Để sau', style: 'cancel' },
          { text: 'Hoàn tất hợp đồng', onPress: openReview },
        ],
      )
    // Backend 30/70 luôn trả hợp đồng khi ghi đồng ý; không có là máy chủ chưa cập nhật
    else Alert.alert('Đã ghi khách đồng ý', 'Hệ thống chưa lập hợp đồng 30/70. Báo quản trị hệ thống.')
  }

  const decisionSheet = working ? (
    <DecisionSheet quotation={working} decision={deciding} onClose={() => setDeciding(null)} onDone={decided} />
  ) : null

  const footer = draft ? (
    <>
      <View style={styles.footerRow}>
        <Text style={[styles.footerText, { color: theme.textMuted }]}>{draft.lines.length} dòng, tạm tính</Text>
        <Text style={[styles.footerTotal, { color: theme.text }]}>{money(customerTotal(draft))}</Text>
      </View>
      <Button
        label="Chốt báo giá"
        icon="checkmark-done-outline"
        loading={issue.isPending}
        disabled={writing || cartIssueBlockers(draft, feasibility).length > 0}
        onPress={() => askIssue(draft)}
      />
    </>
  ) : issued?.status === 'ISSUED' ? (
    <Button
      label="Trình bày cho khách"
      icon="easel-outline"
      variant={canRecordAgreed(issued) ? 'primary' : 'secondary'}
      onPress={() => setPresenting(true)}
    />
  ) : undefined

  return (
    <Screen refreshing={quotes.isRefetching} onRefresh={refresh} footer={footer}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.heading}>
        <PageHeader title="Báo giá" description={job.data?.property.name} />
        {working ? (
          <View style={styles.metaRow}>
            {status ? <StatusText tone={status.tone}>{status.label}</StatusText> : null}
            <Text style={[styles.code, { color: theme.textMuted }]}>{quotationTitle(working)}</Text>
          </View>
        ) : null}
      </View>
      <QueryState loading={loading} error={loadError} onRetry={refresh} />
      {error ? <Note tone="danger">{error}</Note> : null}

      {loading || loadError ? null : !surveyCompleted ? (
        <StateView
          title="Chưa lập được báo giá"
          description="Hoàn thành biên bản khảo sát trước. Báo giá lấy vật tư đã chốt trong biên bản."
          action={
            <Button
              label="Mở biên bản khảo sát"
              icon="document-text-outline"
              variant="secondary"
              compact
              onPress={() => router.push({ pathname: '/tech/job/[id]/survey', params: { id: appointmentId } })}
            />
          }
        />
      ) : feasibility === 'NOT_FEASIBLE' && !working ? (
        <Callout tone="warning" title="Biên bản kết luận không lắp được">
          Không lập báo giá lắp đặt cho công trình này. Kết luận sai thì bổ sung biên bản khảo sát trước.
        </Callout>
      ) : draft ? (
        <CartEditor
          quotation={draft}
          feasibility={feasibility}
          billOfMaterials={billOfMaterials}
          catalog={{
            products: catalog.data?.items ?? undefined,
            loading: catalog.isPending,
            error: catalog.error ? catalog.error.message : null,
          }}
          flaggedLineIds={flaggedLineIds}
          flaggedKinds={flaggedKinds}
          onError={setError}
        />
      ) : issued ? (
        <IssuedQuotation
          quotation={issued}
          list={list}
          feasibility={feasibility}
          revising={revise.isPending}
          withdrawal={withdrawal}
          onRevise={() => void startRevision(issued)}
          onDecide={setDeciding}
          onOpenPayment={openPayment}
          onOpenReview={openReview}
        />
      ) : (
        <StateView
          title="Chưa có báo giá"
          description={
            working?.status === 'DRAFT'
              ? 'Có bản nháp cũ của kinh doanh chưa gửi khách; lập báo giá mới thì bản đó được đóng.'
              : 'Lập báo giá từ danh mục sản phẩm theo kết quả khảo sát. Vật tư đã chốt trong biên bản lấy sang được ngay.'
          }
          action={
            canCreateCart(list, feasibility) ? (
              <Button label="Lập báo giá" icon="add" loading={create.isPending} onPress={() => void startCart()} />
            ) : undefined
          }
        />
      )}

      {list.length > 1 ? <VersionHistory list={list} currentId={working?.quotationId} /> : null}

      {presenting && issued ? (
        <PresentQuotation quotation={issued} onClose={() => setPresenting(false)} onDecide={setDeciding}>
          {decisionSheet}
        </PresentQuotation>
      ) : (
        decisionSheet
      )}
    </Screen>
  )
}

function VersionHistory({ list, currentId }: { list: QuotationView[]; currentId: string | undefined }) {
  const theme = useAppTheme()
  const others = [...list].sort((a, b) => b.version - a.version).filter((q) => q.quotationId !== currentId)
  if (others.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Các bản trước ({others.length})</SectionTitle>
      {others.map((q) => {
        const meta = quotationStatusMeta(q)
        return (
          <View key={q.quotationId} style={styles.version}>
            <Text style={[styles.versionText, { color: theme.text }]}>
              Bản {q.version}, {money(customerTotal(q))}
            </Text>
            <StatusText tone={meta.tone}>{meta.label}</StatusText>
          </View>
        )
      })}
    </Panel>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  code: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  footerRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  footerText: { fontSize: 14, lineHeight: 20 },
  footerTotal: { fontSize: 17, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  version: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  versionText: { fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
})
