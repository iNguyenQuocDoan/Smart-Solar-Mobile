import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ChoiceList, Note } from '@/components/form'
import { OffSiteDisclosurePanel } from '@/components/payment/OffSiteDisclosurePanel'
import {
  BackButton,
  Button,
  ChoiceGroup,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
} from '@/components/ui'
import { WarrantyExtensionPurchase } from '@/components/packages/WarrantyExtensionPurchase'
import { useMyContracts, usePackageCatalog, usePanelCoverage, usePurchasePackage } from '@/hooks/packages'
import { ApiError } from '@/lib/api/errors'
import { packageService } from '@/lib/api/services'
import type { CustomerPackageView, PackageDisclosureView, PanelAssetView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import {
  DISCLOSURE_CODES,
  disclosureErrorText,
  disclosureFields,
  disclosureFromError,
  excludedPanelText,
  needsConsent,
  offSiteName,
  offSiteStatusLabel,
} from '@/lib/packages/disclosure'
import {
  AMBIGUOUS_PURCHASE_TEXT,
  CATALOG_CODES,
  RESELECT_CODES,
  benefitFacts,
  contractOptionLabel,
  isAmbiguousFailure,
  packageErrorMessage,
  panelLabel,
  purchaseBlockText,
  unitPriceText,
} from '@/lib/packages/display'
import {
  PURCHASE_METHODS,
  WARRANTY_EXTENSION_KIND,
  disasterOrder,
  disasterPurchaseBody,
  isPerPanelPackage,
  kindCapacity,
  legacyPurchaseBody,
  purchaseBlock,
  purchaseContracts,
  sellableKind,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Mua một gói theo tấm pin. Gia hạn bảo hành (đúng một tấm) có luồng riêng WarrantyExtensionPurchase. Bảo vệ thiên tai (backend
// 1f6e019): chọn hợp đồng (công trình), xem bộ tấm pin đủ điều kiện mà backend tính (chỉ đọc: không chọn tấm, không nhập số
// lượng), số tấm, đơn giá, tạm tính; chọn PayOS hoặc tiền mặt. Lý do chưa mua được là của backend; số phải trả là số trên lần
// thanh toán backend tạo. Đặt mua chỉ tạo đơn chờ trả, gói chưa có hiệu lực

type Step = 'select' | 'review'

export function PackagePurchaseScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id: string; kind?: string }>()
  const id = params.id
  const kind = sellableKind(params.kind)
  const catalog = usePackageCatalog(kind)
  const pkg = catalog.data?.find((p) => p.packageId === id)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/customer/packages'))

  if (!pkg)
    return (
      <Screen refreshing={catalog.isRefetching} onRefresh={() => void catalog.refetch()}>
        <BackButton onPress={back} />
        <QueryState
          loading={catalog.isPending}
          error={catalog.error ? new Error(packageErrorMessage(catalog.error)) : null}
          onRetry={() => void catalog.refetch()}
        />
        {catalog.isSuccess ? (
          <StateView
            title="Gói này không còn bán"
            action={<Button label="Về danh sách gói" variant="secondary" compact onPress={back} />}
          />
        ) : null}
      </Screen>
    )
  if (kind === WARRANTY_EXTENSION_KIND)
    return (
      <WarrantyExtensionPurchase
        key={pkg.packageId}
        pkg={pkg}
        onBack={back}
        onCatalogChanged={() => void catalog.refetch()}
      />
    )
  return <Purchase key={pkg.packageId} pkg={pkg} onBack={back} onCatalogChanged={() => void catalog.refetch()} />
}

function Purchase({
  pkg,
  onBack,
  onCatalogChanged,
}: {
  pkg: CustomerPackageView
  onBack: () => void
  onCatalogChanged: () => void
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const perPanel = isPerPanelPackage(pkg)
  const contracts = useMyContracts()
  const purchase = usePurchasePackage()
  const [picked, setPicked] = useState('')
  const [step, setStep] = useState<Step>('select')
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [error, setError] = useState<string | null>(null)
  const [ambiguous, setAmbiguous] = useState(false)
  /** Bản công bố tấm đang ở ngoài công trình của bộ tấm hiện tại; đổi hợp đồng thì bỏ */
  const [disclosure, setDisclosure] = useState<PackageDisclosureView | null>(null)
  const [consent, setConsent] = useState(false)
  const [disclosing, setDisclosing] = useState(false)

  const options = purchaseContracts(contracts.data ?? [], perPanel)
  const contractId = picked || (options.length === 1 ? options[0]!.contractId : '')
  const contract = options.find((c) => c.contractId === contractId)
  const coverage = usePanelCoverage(perPanel ? contractId : null)
  const view = coverage.data && coverage.data.contractId === contractId ? coverage.data : undefined
  const kind = pkg.kind
  const block = view ? purchaseBlock(view, kind) : null
  const capacity = view ? kindCapacity(view, kind) : null
  const order = view ? disasterOrder(view, pkg.price) : { units: 0, eligibleUnits: 0, total: 0 }
  const busy = purchase.isPending || disclosing
  const ready = perPanel ? Boolean(view) && !block && order.units > 0 : Boolean(contract)
  const consentMissing = perPanel && needsConsent(disclosure) && !consent

  function dropDisclosure() {
    setDisclosure(null)
    setConsent(false)
  }

  function pickContract(next: string) {
    if (busy) return
    setPicked(next)
    dropDisclosure()
    setError(null)
    setAmbiguous(false)
  }

  /** Đọc bản công bố của cả bộ tấm; khách luôn phải tích lại ô đồng ý */
  async function loadDisclosure(assetIds: string[]) {
    setDisclosing(true)
    try {
      const fresh = await packageService.disclosure(contractId, assetIds)
      setDisclosure(fresh)
      setConsent(false)
      return true
    } catch (e) {
      setError(packageErrorMessage(e))
      const code = e instanceof ApiError ? e.code : null
      if (code && RESELECT_CODES.has(code)) void coverage.refetch()
      return false
    } finally {
      setDisclosing(false)
    }
  }

  async function review() {
    setError(null)
    setAmbiguous(false)
    if (!contractId) {
      setError('Chọn hợp đồng của công trình cần bảo vệ.')
      return
    }
    if (perPanel) {
      if (!view || block || order.units < 1) return
      dropDisclosure()
      if (view.panels.some((p) => p.offSite) && !(await loadDisclosure(view.panels.map((p) => p.assetId)))) return
    }
    setStep('review')
  }

  async function submit() {
    if (busy || !contractId || !ready || consentMissing) return
    setError(null)
    setAmbiguous(false)
    const body = perPanel
      ? {
          ...disasterPurchaseBody({ contractId, packageId: pkg.packageId, paymentMethod: method }),
          ...disclosureFields(disclosure, consent),
        }
      : legacyPurchaseBody({ contractId, kind, packageId: pkg.packageId, paymentMethod: method })
    try {
      const result = await purchase.mutateAsync(body)
      router.replace({
        pathname: '/customer/packages/payment/[id]',
        params: { id: result.checkout.paymentAttemptId },
      })
    } catch (e) {
      if (isAmbiguousFailure(e)) {
        setAmbiguous(true)
        setError(AMBIGUOUS_PURCHASE_TEXT)
        return
      }
      const code = e instanceof ApiError ? e.code : null
      if (code && DISCLOSURE_CODES.has(code)) {
        // Bản công bố đã đổi (hoặc chưa có): hiện bản mới backend gửi kèm, khách đọc và tích lại
        setError(disclosureErrorText(code))
        const fresh = disclosureFromError(e)
        if (fresh) {
          setDisclosure(fresh)
          setConsent(false)
        } else if (view) void loadDisclosure(view.panels.map((p) => p.assetId))
        return
      }
      setError(packageErrorMessage(e))
      if (code && RESELECT_CODES.has(code)) {
        // Bộ tấm đổi giữa chừng: quay lại, đọc lại số tấm và tiền; không tự gửi lại
        dropDisclosure()
        setStep('select')
        void coverage.refetch()
      }
      if (code && CATALOG_CODES.has(code)) onCatalogChanged()
    }
  }

  const errorBlock = error ? (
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
  ) : null

  if (step === 'review')
    return (
      <Screen
        footer={
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <Button label="Quay lại" variant="secondary" disabled={busy} onPress={() => setStep('select')} />
            </View>
            <View style={styles.flex}>
              <Button
                label={method === 'CASH' ? 'Đặt mua, trả tiền mặt' : 'Đặt mua và thanh toán'}
                icon={method === 'CASH' ? 'cash-outline' : 'card-outline'}
                loading={busy}
                disabled={!ready || consentMissing}
                onPress={() => void submit()}
              />
            </View>
          </View>
        }
      >
        <BackButton onPress={() => !busy && setStep('select')} label="Quay lại" />
        <PageHeader title="Xem lại đơn" description={pkg.name} />
        <Panel>
          <KeyValue label="Gói" value={pkg.name} />
          <KeyValue label="Hợp đồng" value={contract ? contractOptionLabel(contract) : '—'} />
          {perPanel ? (
            <>
              <KeyValue label="Số tấm bảo vệ" value={`${order.units} tấm (mọi tấm đủ điều kiện)`} />
              <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
              <KeyValue label="Tạm tính" value={formatMoney(order.total)} />
            </>
          ) : (
            <KeyValue label="Giá gói" value={unitPriceText(pkg.price, pkg.pricingUnit)} />
          )}
          {benefitFacts(pkg).map((f) => (
            <KeyValue key={f.label} label={f.label} value={f.value} />
          ))}
        </Panel>
        {perPanel && disclosure ? (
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
        <Panel>
          <ChoiceGroup
            label="Cách trả"
            value={method}
            options={PURCHASE_METHODS}
            onChange={setMethod}
            disabled={busy}
          />
          <Note>
            {method === 'CASH'
              ? 'Bạn trả tiền mặt cho kỹ thuật viên của công trình. Kỹ thuật viên sẽ xác nhận thanh toán sau khi nhận tiền mặt; gói chỉ được ghi nhận sau lúc đó.'
              : 'Hệ thống tạo link PayOS riêng cho đơn này, trả trước toàn bộ. Gói chỉ được ghi nhận khi PayOS xác nhận đã nhận tiền.'}
          </Note>
          <Note>Số phải trả là số trên đơn thanh toán hệ thống tạo.</Note>
        </Panel>
        {errorBlock}
      </Screen>
    )

  return (
    <Screen
      refreshing={coverage.isRefetching || contracts.isRefetching}
      onRefresh={() => {
        void contracts.refetch()
        if (contractId && perPanel) void coverage.refetch()
      }}
      footer={
        <Button
          label={perPanel && order.units > 0 ? `Xem lại đơn (${order.units} tấm)` : 'Xem lại đơn'}
          icon="arrow-forward"
          loading={disclosing}
          disabled={!ready || busy}
          onPress={() => void review()}
        />
      }
    >
      <BackButton onPress={onBack} />
      <PageHeader title={`Mua ${pkg.name}`} description={unitPriceText(pkg.price, pkg.pricingUnit)} />

      <Panel>
        <SectionTitle>Hợp đồng của công trình</SectionTitle>
        {contracts.isPending || contracts.error ? (
          <QueryState
            loading={contracts.isPending}
            error={contracts.error ? new Error(packageErrorMessage(contracts.error)) : null}
            onRetry={() => void contracts.refetch()}
          />
        ) : options.length === 0 ? (
          <Note tone="warning">
            {perPanel
              ? 'Chưa có hợp đồng lắp đặt. Gói theo tấm pin mua cho công trình đã lắp đặt và bàn giao.'
              : 'Chưa có hợp đồng đã thanh toán. Gói này mua cho công trình đã thanh toán hợp đồng.'}
          </Note>
        ) : (
          <ChoiceList
            options={options.map((c) => ({ value: c.contractId, label: contractOptionLabel(c) }))}
            value={contractId}
            onChange={pickContract}
            disabled={busy}
          />
        )}
      </Panel>

      {perPanel && contractId ? (
        <Panel>
          <SectionTitle detail="Gói bảo vệ mọi tấm pin đủ điều kiện của hợp đồng, không chọn từng tấm.">
            Tấm pin được bảo vệ
          </SectionTitle>
          {coverage.isPending || (coverage.isFetching && !view) ? (
            <QueryState loading error={null} onRetry={() => void coverage.refetch()} />
          ) : !view ? (
            <StateView
              title="Không tải được tấm pin của công trình"
              description={packageErrorMessage(coverage.error)}
              action={<Button label="Thử lại" variant="secondary" compact onPress={() => void coverage.refetch()} />}
            />
          ) : block ? (
            <Note tone="warning">{purchaseBlockText(block, kind, capacity?.blocker)}</Note>
          ) : (
            <View style={styles.stack}>
              <KeyValue label="Số tấm" value={`${order.units} tấm`} />
              <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
              <KeyValue label="Tạm tính" value={formatMoney(order.total)} />
              <View>
                {view.panels.map((panel) => (
                  <View key={panel.assetId} style={styles.panelRow}>
                    <Text style={[styles.meta, { color: theme.text }]}>{panelLabel(panel)}</Text>
                    {panel.offSite ? <OffSiteNote panel={panel} /> : null}
                  </View>
                ))}
              </View>
              {view.excludedPanels?.length ? (
                <View style={styles.excluded}>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>Không được bảo vệ:</Text>
                  {view.excludedPanels.map((p) => (
                    <Text key={p.assetId} style={[styles.meta, { color: theme.textMuted }]}>
                      {excludedPanelText(p)}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </Panel>
      ) : null}
      {!perPanel && contract ? (
        <Note>Gói áp dụng cho toàn bộ công trình của hợp đồng này, không chọn tấm pin.</Note>
      ) : null}
      {errorBlock}
    </Screen>
  )
}

/** Tấm đang được mang đi sửa: vẫn nằm trong bộ tấm được bảo vệ; câu cảnh báo là của backend */
function OffSiteNote({ panel }: { panel: PanelAssetView }) {
  const theme = useAppTheme()
  const d = panel.offSite!
  return (
    <View style={styles.offSite}>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        {offSiteName(d)}: {offSiteStatusLabel(d.repairStatus)}, đang ở {d.destinationName}
        {d.expectedReturnAt ? `, dự kiến trả ${formatMoment(d.expectedReturnAt)}` : ''}
      </Text>
      <Note tone="warning">{d.message}</Note>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: 8 },
  footerRow: { flexDirection: 'row', gap: 8 },
  meta: { fontSize: 13, lineHeight: 18 },
  panelRow: { paddingVertical: 4, gap: 4 },
  offSite: { gap: 6, paddingBottom: 6 },
  excluded: { gap: 2, paddingTop: 6 },
})
