import Ionicons from '@expo/vector-icons/Ionicons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ChoiceList, Note, TextBox } from '@/components/form'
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
  offSiteSelected,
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
  panelStatusText,
  purchaseBlockText,
  unitPriceText,
} from '@/lib/packages/display'
import {
  PURCHASE_METHODS,
  WARRANTY_EXTENSION_KIND,
  hasSelectionErrors,
  isPerPanelPackage,
  kindCapacity,
  legacyPurchaseBody,
  panelAvailable,
  panelHeld,
  panelPurchaseBody,
  parseUnits,
  purchaseBlock,
  purchaseContracts,
  selectionErrors,
  selectionUnits,
  sellableKind,
  targetAssets,
  type PanelSelection,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Mua một gói theo tấm pin. Gia hạn bảo hành (đúng một tấm) có luồng riêng WarrantyExtensionPurchase. Bảo vệ thiên tai: chọn hợp đồng (công trình), chọn tấm pin cần bảo vệ (gói theo tấm pin), xem lại đơn, chọn PayOS
// hoặc tiền mặt. Như PanelPurchaseDialog.tsx / PurchaseDialog.tsx của web. Số tấm còn mua được, lý do chưa mua được là số backend
// trả; số phải trả là số trên lần thanh toán backend tạo. Đặt mua chỉ tạo đơn chờ trả, gói chưa có hiệu lực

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
  const [selection, setSelection] = useState<PanelSelection>({})
  const [lotText, setLotText] = useState<Record<string, string>>({})
  const [step, setStep] = useState<Step>('select')
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ambiguous, setAmbiguous] = useState(false)
  /** Bản công bố tấm đang ở ngoài công trình của đúng lựa chọn này; đổi lựa chọn thì bỏ */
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
  const errors = view ? selectionErrors(view, kind, selection) : { rows: {}, total: null }
  const units = selectionUnits(selection)
  const capacity = view ? kindCapacity(view, kind) : null
  const busy = purchase.isPending || disclosing
  const ready = perPanel ? Boolean(view) && !block : Boolean(contract)
  const consentMissing = perPanel && needsConsent(disclosure) && !consent

  function dropDisclosure() {
    setDisclosure(null)
    setConsent(false)
  }

  function resetSelection() {
    setSelection({})
    setLotText({})
    setChecked(false)
    dropDisclosure()
  }

  function pickContract(next: string) {
    if (busy) return
    setPicked(next)
    resetSelection()
    setError(null)
    setAmbiguous(false)
  }

  function setUnits(assetId: string, next: number) {
    setSelection((s) => ({ ...s, [assetId]: next }))
    dropDisclosure()
  }

  /** Đọc bản công bố của lựa chọn hiện tại; khách luôn phải tích lại ô đồng ý */
  async function loadDisclosure() {
    setDisclosing(true)
    try {
      const fresh = await packageService.disclosure(
        contractId,
        targetAssets(selection).map((t) => t.assetId),
      )
      setDisclosure(fresh)
      setConsent(false)
      return true
    } catch (e) {
      setError(packageErrorMessage(e))
      const code = e instanceof ApiError ? e.code : null
      if (code && RESELECT_CODES.has(code)) {
        resetSelection()
        void coverage.refetch()
      }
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
      setChecked(true)
      if (!view || block || hasSelectionErrors(errors)) return
      dropDisclosure()
      if (offSiteSelected(view.panels, selection).length > 0 && !(await loadDisclosure())) return
    }
    setStep('review')
  }

  async function submit() {
    if (busy || !contractId || !ready || consentMissing) return
    setError(null)
    setAmbiguous(false)
    const body = perPanel
      ? {
          ...panelPurchaseBody({ contractId, kind, packageId: pkg.packageId, selection, paymentMethod: method }),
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
        } else void loadDisclosure()
        return
      }
      setError(packageErrorMessage(e))
      if (code && RESELECT_CODES.has(code)) {
        resetSelection()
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
              <Button label="Sửa lựa chọn" variant="secondary" disabled={busy} onPress={() => setStep('select')} />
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
        <BackButton onPress={() => !busy && setStep('select')} label="Sửa lựa chọn" />
        <PageHeader title="Xem lại đơn" description={pkg.name} />
        <Panel>
          <KeyValue label="Gói" value={pkg.name} />
          <KeyValue label="Hợp đồng" value={contract ? contractOptionLabel(contract) : '—'} />
          {perPanel ? (
            <>
              <KeyValue label="Số tấm bảo vệ" value={`${units} tấm`} />
              <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
              <KeyValue label="Tạm tính" value={formatMoney(pkg.price * units)} />
            </>
          ) : (
            <KeyValue label="Giá gói" value={unitPriceText(pkg.price, pkg.pricingUnit)} />
          )}
          {benefitFacts(pkg).map((f) => (
            <KeyValue key={f.label} label={f.label} value={f.value} />
          ))}
        </Panel>
        {perPanel && view ? (
          <Panel>
            <SectionTitle>Tấm pin được bảo vệ</SectionTitle>
            {view.panels
              .filter((p) => (selection[p.assetId] ?? 0) > 0)
              .map((p) => (
                <Text key={p.assetId} style={[styles.meta, { color: theme.text }]}>
                  {panelLabel(p)}
                  {p.isLot ? `: ${selection[p.assetId]} tấm` : ''}
                </Text>
              ))}
          </Panel>
        ) : null}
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
          label={perPanel ? `Xem lại đơn (${units} tấm)` : 'Xem lại đơn'}
          icon="arrow-forward"
          loading={disclosing}
          disabled={!ready}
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
          <SectionTitle
            detail={
              view && !block && capacity
                ? `Còn mua được ${capacity.availableUnits}/${capacity.activePanelUnits} tấm. Đã chọn ${units} tấm.`
                : undefined
            }
          >
            Tấm pin cần bảo vệ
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
            <Note tone="warning">{purchaseBlockText(block, kind)}</Note>
          ) : (
            <View>
              {view.panels.map((panel, i) => (
                <PanelRow
                  key={panel.assetId}
                  panel={panel}
                  kind={kind}
                  units={selection[panel.assetId] ?? 0}
                  text={lotText[panel.assetId] ?? ''}
                  error={checked ? errors.rows[panel.assetId] : undefined}
                  disabled={busy}
                  last={i === view.panels.length - 1}
                  onToggle={(on) => setUnits(panel.assetId, on ? 1 : 0)}
                  onText={(text) => {
                    setLotText((t) => ({ ...t, [panel.assetId]: text }))
                    setUnits(panel.assetId, parseUnits(text))
                  }}
                />
              ))}
              {checked && errors.total ? <Note tone="danger">{errors.total}</Note> : null}
              {view.excludedPanels?.length ? (
                <View style={styles.excluded}>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>Không mua gói được:</Text>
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

function PanelRow({
  panel,
  kind,
  units,
  text,
  error,
  disabled,
  last,
  onToggle,
  onText,
}: {
  panel: PanelAssetView
  kind: string
  units: number
  text: string
  error: string | undefined
  disabled: boolean
  last: boolean
  onToggle: (on: boolean) => void
  onText: (text: string) => void
}) {
  const theme = useAppTheme()
  const available = panelAvailable(panel, kind)
  const held = panelHeld(panel, kind)
  const status = panelStatusText(panel, available, held)
  const label = panelLabel(panel)
  const off = disabled || available === 0
  const border = { borderBottomColor: theme.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }

  if (panel.isLot)
    return (
      <View style={[styles.panelRow, border]}>
        <Text style={[styles.body, { color: off ? theme.textMuted : theme.text }]}>{label}</Text>
        <Text style={[styles.meta, { color: theme.textMuted }]}>{status}</Text>
        {available > 0 ? (
          <View style={styles.lotInput}>
            <TextBox
              label={`Số tấm bảo vệ của ${label}`}
              value={text}
              onChangeText={onText}
              keyboardType="number-pad"
              placeholder="0"
              unit={`/ ${available} tấm`}
              editable={!disabled}
              invalid={Boolean(error)}
              maxLength={6}
            />
          </View>
        ) : null}
        {panel.offSite ? <OffSiteNote panel={panel} /> : null}
        {error ? <Note tone="danger">{error}</Note> : null}
      </View>
    )

  const on = units > 0
  return (
    <View style={border}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: off }}
        accessibilityLabel={`${label}. ${status}`}
        disabled={off}
        onPress={() => onToggle(!on)}
        style={({ pressed }) => [
          styles.panelRow,
          styles.checkRow,
          pressed && { backgroundColor: theme.surfacePressed },
        ]}
      >
        <Ionicons
          name={on ? 'checkbox' : 'square-outline'}
          size={22}
          color={off ? theme.textSubtle : on ? theme.brandText : theme.textMuted}
        />
        <View style={styles.flex}>
          <Text style={[styles.body, { color: off ? theme.textMuted : theme.text }]}>{label}</Text>
          <Text style={[styles.meta, { color: theme.textMuted }]}>{status}</Text>
        </View>
      </Pressable>
      {panel.offSite ? <OffSiteNote panel={panel} /> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </View>
  )
}

/** Tấm đang được mang đi sửa: vẫn chọn hoặc bỏ được; câu cảnh báo là của backend */
function OffSiteNote({ panel }: { panel: PanelAssetView }) {
  const theme = useAppTheme()
  const d = panel.offSite!
  return (
    <View style={styles.offSite}>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        {offSiteStatusLabel(d.repairStatus)}, đang ở {d.destinationName}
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
  body: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  panelRow: { paddingVertical: 10, gap: 4 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  lotInput: { maxWidth: 220 },
  offSite: { gap: 6, paddingBottom: 10 },
  excluded: { gap: 2, paddingTop: 10 },
})
