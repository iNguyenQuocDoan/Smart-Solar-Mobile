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
import { formatMoment, formatMoney } from '@/lib/format'
import {
  AMBIGUOUS_PURCHASE_TEXT,
  bundledKindLabel,
  coveredPanelLabel,
  formatDurationMonths,
  isAmbiguousFailure,
  packageErrorMessage,
  renewalErrorMessage,
  unitPriceText,
} from '@/lib/packages/display'
import {
  PURCHASE_METHODS,
  WARRANTY_EXTENSION_KIND,
  canRenewKind,
  disasterOrder,
  isRenewable,
  mayRenew,
  perPanelPackagesOfKind,
  renewalBody,
  renewalPackage,
  renewalPanels,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Gia hạn một kỳ theo tấm pin (`renewsSubscriptionId`, không bao giờ bỏ để mua mới), như RenewalDialog.tsx của web. Bảo vệ thiên
// tai: kỳ mới bảo vệ toàn bộ bộ tấm đủ điều kiện hiện tại của hợp đồng (kể cả tấm thay mới). Gia hạn bảo hành: đúng tấm của kỳ đang
// gia hạn. Kỳ mới bắt đầu đúng lúc kỳ cũ hết. Gia hạn được hay không theo `renewableSubscriptionIds` của backend, và không mở khi
// kỳ đã tới ngày kết thúc. Trả 100% trước bằng một đơn riêng; số tiền là số trên đơn thanh toán backend tạo

export function PackageRenewalScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const query = useSubscriptions()
  const s = query.data?.find((x) => x.subscriptionId === id && canRenewKind(x.kind))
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
  const renewable = view ? isRenewable(view, s.kind, s.subscriptionId) && mayRenew(s) : false
  const warranty = s.kind === WARRANTY_EXTENSION_KIND
  // Gia hạn bảo hành: một tấm của kỳ đang gia hạn. Bảo vệ thiên tai: N tấm đủ điều kiện hiện tại do backend tính
  const { panels } = renewalPanels(s)
  const units = warranty ? 1 : view ? disasterOrder(view, 0).eligibleUnits : 0
  const total = chosen ? chosen.price * units : null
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
      // Không tự gửi lại thành đơn mua mới; đọc lại để nút gia hạn theo đúng backend
      setError(renewalErrorMessage(e, s.kind))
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
        {warranty
          ? `Gia hạn bảo hành mở rộng tiếp cho đúng tấm pin của kỳ này, bắt đầu đúng lúc kỳ này hết${s.endsAt ? ` (${formatMoment(s.endsAt)})` : ''}.`
          : `Kỳ mới bảo vệ toàn bộ ${units} tấm pin đủ điều kiện hiện tại của hợp đồng (kể cả tấm thay mới), bắt đầu đúng lúc kỳ này hết${s.endsAt ? ` (${formatMoment(s.endsAt)})` : ''}, không có thời gian chờ mới.`}
      </Text>
      <Note>
        Gia hạn chỉ được khi kỳ này còn hiệu lực. Nếu trả tiền sau ngày kết thúc, kỳ mới bắt đầu lúc trả tiền
        {warranty ? '' : ' và có thời gian chờ như mua mới'}.
      </Note>
      {warranty && panels.length > 0 ? (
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
          <Note tone="warning">
            Smart Solar chưa bán gói {bundledKindLabel(s.kind).toLowerCase()} theo tấm pin nào để gia hạn.
          </Note>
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
            {chosen && total !== null ? (
              <Text style={[styles.body, { color: theme.text }]}>
                {warranty
                  ? `Kỳ mới ${formatDurationMonths(chosen.durationMonths)}, tạm tính ${formatMoney(total)}.`
                  : `${units} tấm × ${unitPriceText(chosen.price, 'PER_PANEL')}, tạm tính ${formatMoney(total)}.`}
              </Text>
            ) : null}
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
