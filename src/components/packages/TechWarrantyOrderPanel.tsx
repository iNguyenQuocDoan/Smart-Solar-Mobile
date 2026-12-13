import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ChoiceList, Note } from '@/components/form'
import { ExtendablePanelPicker } from '@/components/packages/ExtendablePanelPicker'
import { QrBlock } from '@/components/payment/CollectPayment'
import { Button, ChoiceGroup, KeyValue, Panel, SectionTitle } from '@/components/ui'
import { useTechPackageOrder, useTechPackageOrderPayment, useTechPanelCoverage } from '@/hooks/techJob'
import { ApiError } from '@/lib/api/errors'
import type { PackageDisclosureView, PackagePurchaseView } from '@/lib/api/types'
import { formatMoney } from '@/lib/format'
import { DISCLOSURE_CODES, disclosureFromError, offSiteName, technicianDisclosureText } from '@/lib/packages/disclosure'
import {
  formatDurationMonths,
  isAmbiguousFailure,
  isWarrantyReselectError,
  panelLabel,
  unitPriceText,
  warrantyErrorMessage,
} from '@/lib/packages/display'
import {
  PURCHASE_METHODS,
  WARRANTY_EXTENSION_KIND,
  isExtendablePanel,
  perPanelPackagesOfKind,
  purchaseBlock,
  singlePanelError,
  technicianWarrantyOrderBody,
  type PaymentMethod,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Kỹ thuật viên đặt gia hạn bảo hành cho khách của công trình mình phụ trách (POST .../package-orders): chọn gói và đúng một tấm pin,
// giá do backend tính. Chỉ hiện khi backend cho đọc tấm pin của công trình, có gói gia hạn đang bán và có tấm gia hạn được. Trả qua
// mã QR PayOS ngay tại đây hoặc tiền mặt (xác nhận ở mục Gói khách trả tiền mặt). Gia hạn bảo hành không vào giỏ báo giá
// (giỏ chỉ có gói bảo vệ thiên tai). Kỹ thuật viên không xác nhận thông báo thiết bị ở ngoài công trình thay khách

const KIND = WARRANTY_EXTENSION_KIND

export function TechWarrantyOrderPanel({
  projectId,
  warrantyEnds,
}: {
  projectId: string
  /** assetId → hạn bảo hành của nhà sản xuất theo sổ thiết bị của lượt sau bán */
  warrantyEnds?: ReadonlyMap<string, string | null>
}) {
  const theme = useAppTheme()
  const coverage = useTechPanelCoverage(projectId)
  const order = useTechPackageOrder(projectId)
  const [open, setOpen] = useState(false)
  const [packagePicked, setPackagePicked] = useState('')
  const [assetId, setAssetId] = useState<string | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [disclosure, setDisclosure] = useState<{ code: string; view: PackageDisclosureView | null } | null>(null)
  const [placed, setPlaced] = useState<PackagePurchaseView | null>(null)
  const payment = useTechPackageOrderPayment(projectId, placed?.checkout.paymentAttemptId)

  const view = coverage.data
  const packages = useMemo(() => (view ? perPanelPackagesOfKind(view, KIND) : []), [view])
  const pkg = packages.find((p) => p.packageId === packagePicked) ?? (packages.length === 1 ? packages[0] : undefined)
  const block = view ? purchaseBlock(view, KIND) : null
  const extendable = view ? view.panels.filter(isExtendablePanel) : []
  const selectionError = view ? singlePanelError(view.panels, assetId) : null
  const panel = view?.panels.find((p) => p.assetId === assetId)

  if (placed) {
    const attempt = payment.data?.payment ?? placed.checkout
    const paid = attempt.status === 'PAID'
    return (
      <Panel>
        <SectionTitle>Gia hạn bảo hành cho khách</SectionTitle>
        {paid ? (
          <Note tone="success">Đã nhận tiền. Kỳ gia hạn của khách bắt đầu khi bảo hành của nhà sản xuất kết thúc.</Note>
        ) : attempt.method === 'CASH' ? (
          <Note>
            Đã tạo đơn trả tiền mặt {formatMoney(attempt.amount)}. Nhận đủ tiền rồi xác nhận ở mục Gói khách trả tiền
            mặt.
          </Note>
        ) : (
          <QrBlock attempt={attempt} checking={payment.isFetching} onCheck={() => void payment.refetch()} />
        )}
        {payment.error ? <Note tone="danger">{warrantyErrorMessage(payment.error)}</Note> : null}
        <Button
          label="Xong"
          variant="secondary"
          compact
          onPress={() => {
            setPlaced(null)
            setOpen(false)
            reset()
            void coverage.refetch()
          }}
        />
      </Panel>
    )
  }

  // Không phụ trách công trình (404 / 403), chưa tải xong, chưa bán gói gia hạn hay không còn tấm gia hạn được: không hiện gì
  if (
    !view ||
    (coverage.error instanceof ApiError && (coverage.error.status === 404 || coverage.error.status === 403)) ||
    packages.length === 0 ||
    block !== null ||
    extendable.length === 0
  )
    return null

  function reset() {
    setAssetId(null)
    setChecked(false)
    setDisclosure(null)
  }

  async function submit() {
    if (order.isPending) return
    setChecked(true)
    setError(null)
    if (!pkg) {
      setError('Chọn gói gia hạn bảo hành.')
      return
    }
    if (selectionError) return
    const body = technicianWarrantyOrderBody({ packageId: pkg.packageId, assetId, paymentMethod: method })
    if (!body) return
    try {
      const result = await order.mutateAsync(body)
      setDisclosure(null)
      setPlaced(result)
    } catch (e) {
      if (isAmbiguousFailure(e)) {
        setError(
          'Chưa rõ đơn đã tới hệ thống chưa. Kiểm tra mục Gói khách trả tiền mặt hoặc hỏi khách trước khi đặt lại để không tạo hai đơn.',
        )
        return
      }
      const code = e instanceof ApiError ? e.code : null
      if (code && DISCLOSURE_CODES.has(code)) {
        setDisclosure({ code, view: disclosureFromError(e) })
        return
      }
      setError(warrantyErrorMessage(e))
      if (isWarrantyReselectError(e)) {
        // Tấm pin đã đổi: bỏ tấm đã chọn, đọc lại; không tự đặt với tấm khác
        reset()
        void coverage.refetch()
      }
    }
  }

  if (!open)
    return (
      <Panel>
        <SectionTitle detail={`${extendable.length} tấm gia hạn được`}>Gia hạn bảo hành cho khách</SectionTitle>
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Khách muốn kéo dài bảo hành của nhà sản xuất cho một tấm pin có serial: đặt đơn tại đây, mỗi đơn một tấm.
        </Text>
        <Button
          label="Đặt gia hạn bảo hành"
          icon="shield-outline"
          variant="secondary"
          compact
          onPress={() => setOpen(true)}
        />
      </Panel>
    )

  return (
    <Panel>
      <SectionTitle>Gia hạn bảo hành cho khách</SectionTitle>
      {packages.length > 1 ? (
        <ChoiceList
          options={packages.map((p) => ({
            value: p.packageId,
            label: p.name,
            hint: `${unitPriceText(p.price, 'PER_PANEL')}, gia hạn ${formatDurationMonths(p.durationMonths)}`,
          }))}
          value={pkg?.packageId ?? ''}
          onChange={(next) => {
            setPackagePicked(next)
            setError(null)
            setDisclosure(null)
          }}
          disabled={order.isPending}
        />
      ) : pkg ? (
        <KeyValue label="Gói" value={`${pkg.name}, gia hạn ${formatDurationMonths(pkg.durationMonths)}`} />
      ) : null}
      <ExtendablePanelPicker
        panels={view.panels}
        value={assetId}
        onChange={(next) => {
          setAssetId(next)
          setError(null)
          setDisclosure(null)
        }}
        disabled={order.isPending}
        warrantyEnds={warrantyEnds}
        error={checked ? selectionError : null}
      />
      {pkg && panel ? (
        <View style={styles.summary}>
          <KeyValue label="Tấm pin" value={panelLabel(panel)} />
          <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
          <Note>Số phải trả là số trên đơn hệ thống tạo.</Note>
        </View>
      ) : null}
      <ChoiceGroup
        label="Cách trả"
        value={method}
        options={PURCHASE_METHODS}
        onChange={setMethod}
        disabled={order.isPending}
      />
      {disclosure ? (
        <View style={styles.summary}>
          <Note tone="warning">{technicianDisclosureText(disclosure.code)}</Note>
          {disclosure.view?.devices.map((d) => (
            <Text key={d.assetId} style={[styles.meta, { color: theme.text }]}>
              {offSiteName(d)}
              {d.serialNumber ? `, S/N ${d.serialNumber}` : ''}: {d.message}
            </Text>
          ))}
        </View>
      ) : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={styles.row}>
        <View style={styles.fill}>
          <Button
            label="Huỷ"
            variant="secondary"
            disabled={order.isPending}
            onPress={() => {
              setOpen(false)
              setError(null)
              reset()
            }}
          />
        </View>
        <View style={styles.fill}>
          <Button
            label={disclosure ? 'Thử lại' : 'Đặt đơn'}
            icon={method === 'CASH' ? 'cash-outline' : 'qr-code-outline'}
            loading={order.isPending}
            disabled={!pkg || selectionError !== null}
            onPress={() => void submit()}
          />
        </View>
      </View>
    </Panel>
  )
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, lineHeight: 18 },
  summary: { gap: 6 },
  row: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
})
