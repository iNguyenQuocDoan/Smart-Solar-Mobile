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
  KIND_CATEGORIES,
  RESELECT_CODES,
  formatDurationMonths,
  isAmbiguousFailure,
  isWarrantyReselectError,
  packageErrorMessage,
  panelLabel,
  unitPriceText,
  warrantyErrorMessage,
} from '@/lib/packages/display'
import {
  DISASTER_KIND,
  PURCHASE_METHODS,
  SELLABLE_KINDS,
  WARRANTY_EXTENSION_KIND,
  disasterOrder,
  isExtendablePanel,
  perPanelPackagesOfKind,
  purchaseBlock,
  singlePanelError,
  technicianDisasterOrderBody,
  technicianWarrantyOrderBody,
  type PaymentMethod,
  type SellableKind,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Kỹ thuật viên đặt gói theo tấm pin cho khách của công trình mình phụ trách (POST .../package-orders), giá do backend tính:
// - bảo vệ thiên tai: mọi tấm đủ điều kiện của hợp đồng (không chọn tấm, không số lượng); hiện số tấm, đơn giá, tạm tính;
// - gia hạn bảo hành: đúng một tấm pin; nhiều tấm thì đặt nhiều đơn riêng.
// Mỗi đơn một loại gói. Chỉ hiện loại đang bán và mua được (theo `kinds[]` của backend). Trả qua mã QR PayOS ngay tại đây hoặc tiền
// mặt (xác nhận ở mục Gói khách trả tiền mặt). Gia hạn bảo hành không vào giỏ báo giá. Kỹ thuật viên không xác nhận thông báo thiết
// bị ở ngoài công trình thay khách

export function TechPackageOrderPanel({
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
  const [kindPicked, setKindPicked] = useState<SellableKind | null>(null)
  const [packagePicked, setPackagePicked] = useState('')
  const [assetId, setAssetId] = useState<string | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('ONLINE')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [disclosure, setDisclosure] = useState<{ code: string; view: PackageDisclosureView | null } | null>(null)
  const [placed, setPlaced] = useState<PackagePurchaseView | null>(null)
  const payment = useTechPackageOrderPayment(projectId, placed?.checkout.paymentAttemptId)

  const view = coverage.data
  const extendable = view ? view.panels.filter(isExtendablePanel) : []
  /** Loại gói kỹ thuật viên đặt được lúc này: có gói đang bán, backend không chặn, còn tấm (thiên tai: cả bộ; gia hạn: tấm gia hạn được) */
  const kinds = useMemo(
    () =>
      view
        ? SELLABLE_KINDS.filter(
            (k) =>
              perPanelPackagesOfKind(view, k).length > 0 &&
              purchaseBlock(view, k) === null &&
              (k === WARRANTY_EXTENSION_KIND ? view.panels.some(isExtendablePanel) : disasterOrder(view, 0).units > 0),
          )
        : [],
    [view],
  )
  const kind = kindPicked && kinds.includes(kindPicked) ? kindPicked : (kinds[0] ?? null)
  const warranty = kind === WARRANTY_EXTENSION_KIND
  const packages = useMemo(() => (view && kind ? perPanelPackagesOfKind(view, kind) : []), [view, kind])
  const pkg = packages.find((p) => p.packageId === packagePicked) ?? (packages.length === 1 ? packages[0] : undefined)
  const disaster = view && pkg && kind === DISASTER_KIND ? disasterOrder(view, pkg.price) : null
  const selectionError = view && warranty ? singlePanelError(view.panels, assetId) : null
  const panel = view?.panels.find((p) => p.assetId === assetId)

  if (placed) {
    const attempt = payment.data?.payment ?? placed.checkout
    const paid = attempt.status === 'PAID'
    return (
      <Panel>
        <SectionTitle>Gói cho khách</SectionTitle>
        {paid ? (
          <Note tone="success">Đã nhận tiền. Kỳ của gói bắt đầu theo ngày hệ thống ghi; khách xem ở Gói của tôi.</Note>
        ) : attempt.method === 'CASH' ? (
          <Note>
            Đã tạo đơn trả tiền mặt {formatMoney(attempt.amount)}. Nhận đủ tiền rồi xác nhận ở mục Gói khách trả tiền
            mặt.
          </Note>
        ) : (
          <QrBlock attempt={attempt} checking={payment.isFetching} onCheck={() => void payment.refetch()} />
        )}
        {payment.error ? <Note tone="danger">{packageErrorMessage(payment.error)}</Note> : null}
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

  // Không phụ trách công trình (404 / 403), chưa tải xong, hoặc không loại gói nào đặt được lúc này: không hiện gì
  if (
    !view ||
    (coverage.error instanceof ApiError && (coverage.error.status === 404 || coverage.error.status === 403)) ||
    !kind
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
      setError('Chọn gói.')
      return
    }
    if (selectionError) return
    const body = warranty
      ? technicianWarrantyOrderBody({ packageId: pkg.packageId, assetId, paymentMethod: method })
      : technicianDisasterOrderBody({ packageId: pkg.packageId, paymentMethod: method })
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
      setError(warranty ? warrantyErrorMessage(e) : packageErrorMessage(e))
      if (warranty ? isWarrantyReselectError(e) : code !== null && RESELECT_CODES.has(code)) {
        // Tấm pin đã đổi: bỏ lựa chọn, đọc lại; không tự đặt lại
        reset()
        void coverage.refetch()
      }
    }
  }

  if (!open)
    return (
      <Panel>
        <SectionTitle>Gói cho khách</SectionTitle>
        <Text style={[styles.meta, { color: theme.textMuted }]}>
          Đặt hộ khách {kinds.map((k) => KIND_CATEGORIES[k].label.toLowerCase()).join(' hoặc ')}. Bảo vệ thiên tai bảo
          vệ mọi tấm đủ điều kiện; gia hạn bảo hành mỗi đơn một tấm
          {extendable.length ? ` (${extendable.length} tấm gia hạn được)` : ''}.
        </Text>
        <Button
          label="Đặt gói cho khách"
          icon="shield-outline"
          variant="secondary"
          compact
          onPress={() => setOpen(true)}
        />
      </Panel>
    )

  return (
    <Panel>
      <SectionTitle>Gói cho khách</SectionTitle>
      {kinds.length > 1 ? (
        <ChoiceGroup
          label="Loại gói"
          value={kind}
          options={kinds.map((k) => ({ value: k, label: KIND_CATEGORIES[k].label }))}
          onChange={(next) => {
            setKindPicked(next)
            setPackagePicked('')
            setError(null)
            reset()
          }}
          disabled={order.isPending}
        />
      ) : null}
      {packages.length > 1 ? (
        <ChoiceList
          options={packages.map((p) => ({
            value: p.packageId,
            label: p.name,
            hint: `${unitPriceText(p.price, 'PER_PANEL')}, ${warranty ? 'gia hạn ' : ''}${formatDurationMonths(p.durationMonths)}`,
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
        <KeyValue
          label="Gói"
          value={`${pkg.name}, ${warranty ? 'gia hạn ' : ''}${formatDurationMonths(pkg.durationMonths)}`}
        />
      ) : null}
      {warranty ? (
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
      ) : null}
      {pkg && disaster ? (
        <View style={styles.summary}>
          <KeyValue label="Số tấm" value={`${disaster.units} tấm (mọi tấm đủ điều kiện)`} />
          <KeyValue label="Đơn giá" value={unitPriceText(pkg.price, 'PER_PANEL')} />
          <KeyValue label="Tạm tính" value={formatMoney(disaster.total)} />
          <Note>Số phải trả là số trên đơn hệ thống tạo.</Note>
        </View>
      ) : null}
      {pkg && warranty && panel ? (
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
