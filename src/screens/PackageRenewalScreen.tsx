import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ChoiceList, Note } from '@/components/form'
import { OffSiteDisclosurePanel } from '@/components/payment/OffSiteDisclosurePanel'
import {
  BackButton,
  Button,
  ChoiceGroup,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
} from '@/components/ui'
import { usePanelCoverage, usePurchasePackage, useSubscriptions } from '@/hooks/packages'
import { ApiError } from '@/lib/api/errors'
import type { PackageDisclosureView, PackageSubscriptionView } from '@/lib/api/types'
import {
  DISCLOSURE_CODES,
  disclosureErrorText,
  disclosureFields,
  disclosureFromError,
  needsConsent,
} from '@/lib/packages/disclosure'
import { formatMoment } from '@/lib/format'
import {
  AMBIGUOUS_PURCHASE_TEXT,
  bundledKindLabel,
  coveredPanelLabel,
  formatDurationMonths,
  isAmbiguousFailure,
  packageErrorMessage,
  unitPriceText,
} from '@/lib/packages/display'
import {
  DISASTER_KIND,
  PURCHASE_METHODS,
  isRenewable,
  perPanelPackagesOfKind,
  renewalBody,
  renewalPackage,
  renewalPanels,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Gia hạn một kỳ gói bảo vệ thiên tai theo tấm pin (`renewsSubscriptionId`), như RenewalDialog.tsx của web: kỳ mới bảo vệ đúng các
// tấm còn hoạt động của kỳ cũ, bắt đầu khi kỳ cũ hết. Gia hạn được hay không theo `renewableSubscriptionIds` của backend, không tự
// suy theo ngày. Trả 100% trước bằng một đơn riêng; số tiền là số trên đơn thanh toán backend tạo

export function PackageRenewalScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const query = useSubscriptions()
  const s = query.data?.find((x) => x.subscriptionId === id && x.kind === DISASTER_KIND)
  const back = () =>
    router.canGoBack() ? router.back() : router.replace({ pathname: '/customer/packages', params: { tab: 'mine' } })

  if (!s)
    return (
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <BackButton onPress={back} />
        <QueryState
          loading={query.isPending}
          error={query.error ? new Error(packageErrorMessage(query.error)) : null}
          onRetry={() => void query.refetch()}
        />
        {query.isSuccess ? <StateView title="Không tìm thấy kỳ gói cần gia hạn" /> : null}
      </Screen>
    )
  return <Renewal key={s.subscriptionId} s={s} onBack={back} />
}

function Renewal({ s, onBack }: { s: PackageSubscriptionView; onBack: () => void }) {
  const theme = useAppTheme()
  const router = useRouter()
  const coverage = usePanelCoverage(s.contractId)
  const purchase = usePurchasePackage()
  const [picked, setPicked] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [error, setError] = useState<string | null>(null)
  const [ambiguous, setAmbiguous] = useState(false)
  /** Kỳ gia hạn có tấm đang ở ngoài công trình: backend trả bản công bố trong lỗi 409, khách đọc và tích rồi gửi lại */
  const [disclosure, setDisclosure] = useState<PackageDisclosureView | null>(null)
  const [consent, setConsent] = useState(false)
  const view = coverage.data && coverage.data.contractId === s.contractId ? coverage.data : undefined
  const packages = view ? perPanelPackagesOfKind(view, s.kind) : []
  const chosen = renewalPackage(packages, picked, s.packageName)
  const renewable = view ? isRenewable(view, s.kind, s.subscriptionId) : false
  const { panels, units, dropped } = renewalPanels(s)
  const busy = purchase.isPending
  const consentMissing = needsConsent(disclosure) && !consent

  async function submit() {
    if (!chosen || !renewable || busy || consentMissing) return
    setError(null)
    setAmbiguous(false)
    try {
      const result = await purchase.mutateAsync({
        ...renewalBody({
          contractId: s.contractId,
          kind: s.kind,
          packageId: chosen.packageId,
          renewsSubscriptionId: s.subscriptionId,
          paymentMethod: method,
        }),
        ...disclosureFields(disclosure, consent),
      })
      router.replace({ pathname: '/customer/packages/payment/[id]', params: { id: result.checkout.paymentAttemptId } })
    } catch (e) {
      if (isAmbiguousFailure(e)) {
        setAmbiguous(true)
        setError(AMBIGUOUS_PURCHASE_TEXT)
        return
      }
      const code = e instanceof ApiError ? e.code : null
      const fresh = disclosureFromError(e)
      if (code && DISCLOSURE_CODES.has(code) && fresh) {
        setDisclosure(fresh)
        setConsent(false)
        setError(disclosureErrorText(code))
        return
      }
      setError(packageErrorMessage(e))
      void coverage.refetch()
    }
  }

  return (
    <Screen
      refreshing={coverage.isRefetching}
      onRefresh={() => void coverage.refetch()}
      footer={
        <Button
          label={method === 'CASH' ? 'Gia hạn, trả tiền mặt' : 'Gia hạn và thanh toán'}
          icon="refresh-circle-outline"
          loading={busy}
          disabled={!renewable || !chosen || consentMissing}
          onPress={() => void submit()}
        />
      }
    >
      <BackButton onPress={onBack} />
      <PageHeader title={`Gia hạn ${s.packageName}`} description={bundledKindLabel(s.kind)} />
      <Text style={[styles.body, { color: theme.text }]}>
        Kỳ mới bảo vệ {units} tấm pin còn hoạt động của kỳ hiện tại, bắt đầu khi kỳ này hết
        {s.endsAt ? ` (${formatMoment(s.endsAt)})` : ''}.
        {dropped > 0 ? ' Tấm đã thay không được gia hạn theo kỳ này; mua gói riêng cho tấm thay mới.' : ''}
      </Text>
      {panels.length > 0 ? (
        <Panel>
          <SectionTitle>Tấm pin được gia hạn</SectionTitle>
          {panels.map((a) => (
            <Text key={a.allocationId} style={[styles.meta, { color: theme.text }]}>
              {coveredPanelLabel(a)}
            </Text>
          ))}
        </Panel>
      ) : null}

      <Panel>
        {coverage.isPending || (coverage.isFetching && !view) ? (
          <QueryState loading error={null} onRetry={() => void coverage.refetch()} />
        ) : !view ? (
          <StateView
            title="Không tải được thông tin gia hạn"
            description={packageErrorMessage(coverage.error)}
            action={<Button label="Thử lại" variant="secondary" compact onPress={() => void coverage.refetch()} />}
          />
        ) : !renewable ? (
          <Note tone="warning">
            Kỳ này chưa gia hạn được: đã có kỳ gia hạn đang chờ, đã hết hiệu lực, hoặc loại gói này đang tạm dừng bán
            cho công trình.
          </Note>
        ) : packages.length === 0 ? (
          <Note tone="warning">Smart Solar chưa bán gói bảo vệ thiên tai theo tấm pin nào để gia hạn.</Note>
        ) : (
          <View style={styles.stack}>
            <SectionTitle>Gói gia hạn</SectionTitle>
            <ChoiceList
              options={packages.map((p) => ({
                value: p.packageId,
                label: p.name,
                hint: `${unitPriceText(p.price, 'PER_PANEL')}, ${formatDurationMonths(p.durationMonths)}`,
              }))}
              value={chosen?.packageId ?? ''}
              onChange={setPicked}
              disabled={busy}
            />
            <ChoiceGroup
              label="Cách trả"
              value={method}
              options={PURCHASE_METHODS}
              onChange={setMethod}
              disabled={busy}
            />
            <Note>
              {method === 'CASH'
                ? 'Bạn trả tiền mặt cho kỹ thuật viên của công trình. Kỹ thuật viên sẽ xác nhận thanh toán sau khi nhận tiền mặt; kỳ mới chỉ được ghi nhận sau lúc đó.'
                : 'Trả trước toàn bộ qua PayOS. Kỳ mới chỉ được ghi nhận khi PayOS xác nhận đã nhận tiền.'}
            </Note>
          </View>
        )}
      </Panel>
      {disclosure ? (
        <OffSiteDisclosurePanel
          disclosure={disclosure}
          consent={consent}
          disabled={busy}
          onToggle={() => {
            setConsent((x) => !x)
            setError(null)
          }}
        />
      ) : null}
      {error ? (
        <View style={styles.stack}>
          <Note tone="danger">{error}</Note>
          {ambiguous ? (
            <Button
              label="Xem Gói của tôi"
              variant="secondary"
              compact
              onPress={() => router.replace({ pathname: '/customer/packages', params: { tab: 'mine' } })}
            />
          ) : null}
        </View>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
})
