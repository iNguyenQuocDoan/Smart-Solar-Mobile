import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ChoiceList, Note } from '@/components/form'
import { ExtendablePanelPicker } from '@/components/packages/ExtendablePanelPicker'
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
import { useMyContracts, usePanelCoverage, usePurchasePackage } from '@/hooks/packages'
import { useWarranty } from '@/hooks/queries'
import { ApiError } from '@/lib/api/errors'
import { packageService } from '@/lib/api/services'
import type { CustomerPackageView, PackageDisclosureView } from '@/lib/api/types'
import { formatMoney } from '@/lib/format'
import {
  DISCLOSURE_CODES,
  disclosureErrorText,
  disclosureFields,
  disclosureFromError,
  needsConsent,
} from '@/lib/packages/disclosure'
import {
  AMBIGUOUS_PURCHASE_TEXT,
  CATALOG_CODES,
  benefitFacts,
  contractOptionLabel,
  isAmbiguousFailure,
  isWarrantyReselectError,
  manufacturerWarrantyText,
  packageErrorMessage,
  panelLabel,
  purchaseBlockText,
  unitPriceText,
  warrantyErrorMessage,
} from '@/lib/packages/display'
import {
  PURCHASE_METHODS,
  WARRANTY_EXTENSION_KIND,
  purchaseBlock,
  purchaseContracts,
  singlePanelError,
  warrantyExtensionPurchaseBody,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { formatDurationMonths } from '@/lib/quotation/display'

// Mua gia hạn bảo hành cho đúng một tấm pin (backend a82c8bb): chọn hợp đồng, chọn một tấm có serial còn bảo hành của nhà sản xuất,
// xem lại đơn (tấm, giá, thời hạn), chọn PayOS hoặc tiền mặt. Đơn mua riêng: không kèm hợp đồng, gói khác hay gia hạn kỳ trước.
// Lỗi làm danh sách tấm cũ sai thì bỏ tấm đã chọn và tải lại; không bao giờ tự gửi lại với tấm khác

type Step = 'select' | 'review'
const KIND = WARRANTY_EXTENSION_KIND

export function WarrantyExtensionPurchase({
  pkg,
  onBack,
  onCatalogChanged,
}: {
  pkg: CustomerPackageView
  onBack: () => void
  onCatalogChanged: () => void
}) {
  const router = useRouter()
  const contracts = useMyContracts()
  const purchase = usePurchasePackage()
  const [picked, setPicked] = useState('')
  const [assetId, setAssetId] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const [step, setStep] = useState<Step>('select')
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [error, setError] = useState<string | null>(null)
  const [ambiguous, setAmbiguous] = useState(false)
  const [disclosure, setDisclosure] = useState<PackageDisclosureView | null>(null)
  const [consent, setConsent] = useState(false)
  const [disclosing, setDisclosing] = useState(false)

  const options = purchaseContracts(contracts.data ?? [], true)
  const contractId = picked || (options.length === 1 ? options[0]!.contractId : '')
  const contract = options.find((c) => c.contractId === contractId)
  const coverage = usePanelCoverage(contractId)
  const view = coverage.data && coverage.data.contractId === contractId ? coverage.data : undefined
  const assets = useWarranty(view?.projectId ?? '')
  const warrantyEnds = useMemo(
    () => new Map((assets.data?.assets ?? []).map((a) => [a.assetId, a.warrantyEndsAt])),
    [assets.data],
  )
  const block = view ? purchaseBlock(view, KIND) : null
  const selectionError = view ? singlePanelError(view.panels, assetId) : 'Chọn một tấm pin cần gia hạn bảo hành.'
  const panel = view?.panels.find((p) => p.assetId === assetId)
  const busy = purchase.isPending || disclosing
  const ready = Boolean(view) && !block && selectionError === null
  const consentMissing = needsConsent(disclosure) && !consent

  function dropDisclosure() {
    setDisclosure(null)
    setConsent(false)
  }

  function resetSelection() {
    setAssetId(null)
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

  function pickPanel(next: string) {
    if (busy) return
    setAssetId(next)
    setError(null)
    dropDisclosure()
  }

  async function loadDisclosure(id: string) {
    setDisclosing(true)
    try {
      const fresh = await packageService.disclosure(contractId, [id])
      setDisclosure(fresh)
      setConsent(false)
      return true
    } catch (e) {
      setError(warrantyErrorMessage(e))
      if (isWarrantyReselectError(e)) {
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
    setChecked(true)
    if (!contractId) {
      setError('Chọn hợp đồng của công trình có tấm pin cần gia hạn.')
      return
    }
    if (!ready || !assetId || !panel) return
    dropDisclosure()
    if (panel.offSite && !(await loadDisclosure(assetId))) return
    setStep('review')
  }

  async function submit() {
    if (busy || !ready || consentMissing) return
    const body = warrantyExtensionPurchaseBody({ contractId, packageId: pkg.packageId, assetId, paymentMethod: method })
    if (!body) return
    setError(null)
    setAmbiguous(false)
    try {
      const result = await purchase.mutateAsync({ ...body, ...disclosureFields(disclosure, consent) })
      router.replace({ pathname: '/customer/packages/payment/[id]', params: { id: result.checkout.paymentAttemptId } })
    } catch (e) {
      if (isAmbiguousFailure(e)) {
        setAmbiguous(true)
        setError(AMBIGUOUS_PURCHASE_TEXT)
        return
      }
      const code = e instanceof ApiError ? e.code : null
      if (code && DISCLOSURE_CODES.has(code)) {
        setError(disclosureErrorText(code))
        const fresh = disclosureFromError(e)
        if (fresh) {
          setDisclosure(fresh)
          setConsent(false)
        } else if (assetId) void loadDisclosure(assetId)
        return
      }
      setError(warrantyErrorMessage(e))
      if (isWarrantyReselectError(e)) {
        // Dữ liệu tấm pin đã cũ: bỏ tấm đã chọn, đọc lại; khách tự chọn lại, không gửi lại với tấm khác
        resetSelection()
        setStep('select')
        void coverage.refetch()
        void assets.refetch()
      }
      // Lỗi khác (đơn cùng loại đang chờ PayOS / đã chọn tiền mặt…): usePurchasePackage đã tải lại gói của tôi và tấm pin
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

  if (step === 'review' && panel)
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
          <KeyValue label="Tấm pin" value={panelLabel(panel)} />
          <KeyValue
            label="Bảo hành nhà sản xuất"
            value={manufacturerWarrantyText({ warrantyEndsAt: warrantyEnds.get(panel.assetId) ?? null })}
          />
          <KeyValue label="Thời hạn gia hạn" value={formatDurationMonths(pkg.durationMonths)} />
          <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
          <KeyValue label="Tạm tính" value={formatMoney(pkg.price)} />
        </Panel>
        <Note>
          Phần gia hạn bắt đầu khi bảo hành của nhà sản xuất của tấm này kết thúc (ngày do hệ thống ghi khi bạn thanh
          toán xong). Trước khi thanh toán, gói chưa có hiệu lực.
        </Note>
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
              ? 'Bạn trả tiền mặt cho kỹ thuật viên của công trình. Gói chỉ được ghi nhận sau khi kỹ thuật viên xác nhận đã nhận tiền.'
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
        if (contractId) {
          void coverage.refetch()
          void assets.refetch()
        }
      }}
      footer={
        <Button
          label="Xem lại đơn (1 tấm)"
          icon="arrow-forward"
          loading={disclosing}
          disabled={!ready || busy}
          onPress={() => void review()}
        />
      }
    >
      <BackButton onPress={onBack} />
      <PageHeader title={`Mua ${pkg.name}`} description={unitPriceText(pkg.price, 'PER_PANEL')} />
      <Panel>
        {benefitFacts(pkg).map((f) => (
          <KeyValue key={f.label} label={f.label} value={f.value} />
        ))}
      </Panel>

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
            Chưa có hợp đồng lắp đặt. Gia hạn bảo hành mua cho công trình đã lắp đặt và bàn giao.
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

      {contractId ? (
        <Panel>
          <SectionTitle detail="Chọn đúng một tấm có serial còn bảo hành của nhà sản xuất.">
            Tấm pin cần gia hạn bảo hành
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
            <Note tone="warning">{purchaseBlockText(block, KIND)}</Note>
          ) : (
            <ExtendablePanelPicker
              panels={view.panels}
              value={assetId}
              onChange={pickPanel}
              disabled={busy}
              warrantyEnds={assets.data ? warrantyEnds : undefined}
              error={checked ? selectionError : null}
            />
          )}
        </Panel>
      ) : null}
      {errorBlock}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: 8 },
  footerRow: { flexDirection: 'row', gap: 8 },
})
