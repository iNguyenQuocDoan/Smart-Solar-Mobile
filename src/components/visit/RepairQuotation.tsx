import { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { CashConfirmSheet } from '@/components/payment/CashConfirmSheet'
import { CashPanel, QrBlock } from '@/components/payment/CollectPayment'
import { Callout } from '@/components/quotation/QuotationContent'
import { ProductPicker } from '@/components/survey/ProductPicker'
import { Button, ChoiceGroup, Field, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { RepairQuotationLines } from '@/components/visit/RepairQuotationLines'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { useRepairPayment, useRepairRequest, useRepairWrite } from '@/hooks/queries'
import { useCatalog } from '@/hooks/techJob'
import type { ServiceItemDiagnosisView, ServiceQuotationView } from '@/lib/api/businessV3'
import { ApiError } from '@/lib/api/errors'
import { repairQuotationService } from '@/lib/api/services'
import type { AfterSalesVisit, CashConfirmRequest, Product, ServiceItem } from '@/lib/api/types'
import { remediesText } from '@/lib/contract/warranty'
import { formatMoney } from '@/lib/format'
import { RECONCILIATION_TEXT, attemptStatusLabel, isReconciling, paymentErrorMessage } from '@/lib/payment/display'
import { canConfirmCash } from '@/lib/payment/rules'
import {
  COMPONENT_KINDS,
  COMPONENT_NAME_MAX,
  MAX_COMPONENTS,
  QUOTATION_NOTE_MAX,
  awaitingPurchase,
  canQuote,
  componentsTotal,
  customKinds,
  issueErrorText,
  lacksCatalogParts,
  productKind,
  quotableItems,
  quotationBody,
  quotationError,
  quotationIds,
  quotationStatus,
  repairProducts,
  type ComponentDraft,
} from '@/lib/serviceQuotation'
import { useAppTheme } from '@/theme/theme'

// Báo giá phần khách phải trả, câu trả lời của khách và thu tiền tại công trình. Chỉ "đã thanh toán" khi backend báo PAID; không có
// gì phải trả thì không mở thanh toán. Kỹ thuật viên không có đường đọc lại từng dòng báo giá nên giữ câu trả lời của lệnh gần nhất

export function RepairQuotation({
  visit,
  requestStatus,
  diagnoses,
  onShowDamaged,
}: {
  visit: AfterSalesVisit
  requestStatus: string | undefined
  /** Cách sửa của từng hạng mục; chưa tải xong thì chưa cho lập báo giá (chưa biết hạng mục nào phải mua thay thế) */
  diagnoses: ServiceItemDiagnosisView[] | undefined
  /** Lối tắt tới mục Thiết bị hư hỏng */
  onShowDamaged: () => void
}) {
  const theme = useAppTheme()
  const [editing, setEditing] = useState(false)
  const request = useRepairRequest(visit.requestId)
  const methods = diagnoses ?? []
  const items = quotableItems(visit.items, methods)
  const purchases = awaitingPurchase(visit.items, methods)
  const ids = quotationIds(visit.items)
  const replacing = items.some((i) => i.status === 'QUOTED')
  const quoting = canQuote(requestStatus, visit.requestKind) && items.length > 0
  if (!quoting && ids.length === 0 && purchases.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Báo giá sửa chữa</SectionTitle>
      {purchases.length > 0 ? (
        <View style={styles.form}>
          <Text style={[styles.meta, { color: theme.text }]}>
            {purchases.length} hạng mục phải thay thiết bị có phí không nằm trong báo giá sửa chữa: khách mua thiết bị
            mới theo hợp đồng mới ở mục Thiết bị hư hỏng.
          </Text>
          <Button
            label="Xem thiết bị hư hỏng"
            icon="arrow-up-outline"
            variant="quiet"
            compact
            onPress={onShowDamaged}
          />
        </View>
      ) : null}
      {ids.map((id) => (
        <QuotationBlock
          key={id}
          visit={visit}
          quotationId={id}
          quotation={request.data?.quotations.find((q) => q.quotationId === id)}
        />
      ))}
      {quoting && !editing ? (
        <Button
          label={replacing ? 'Lập lại báo giá' : 'Lập báo giá'}
          icon="calculator-outline"
          variant={replacing ? 'secondary' : 'primary'}
          compact={replacing}
          disabled={!diagnoses}
          onPress={() => setEditing(true)}
        />
      ) : null}
      {quoting && editing ? (
        <QuotationForm
          visit={visit}
          items={items}
          replacing={replacing}
          onClose={() => setEditing(false)}
          onShowDamaged={onShowDamaged}
        />
      ) : null}
    </Panel>
  )
}

function QuotationBlock({
  visit,
  quotationId,
  quotation,
}: {
  visit: AfterSalesVisit
  quotationId: string
  quotation: ServiceQuotationView | undefined
}) {
  const theme = useAppTheme()
  const payment = useRepairPayment(visit.visitId, quotationId)
  const decide = useRepairWrite(visit, (v: { decision: 'AGREED' | 'DECLINED'; note: string | null }) =>
    repairQuotationService.decide(quotationId, v.decision, v.note),
  )
  const start = useRepairWrite(visit, (method: 'ONLINE' | 'CASH') =>
    repairQuotationService.startPayment(quotationId, method),
  )
  const cancel = useRepairWrite(visit, () => repairQuotationService.cancelPayment(quotationId))
  const confirmCash = useRepairWrite(visit, (body: CashConfirmRequest) =>
    repairQuotationService.confirmCash(quotationId, body),
  )
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const view = payment.data
  const busy = decide.isPending || start.isPending || cancel.isPending
  const run = (work: Promise<unknown>, done = '') => {
    setError('')
    setNotice('')
    work
      .then(() => setNotice(done))
      .catch((e: unknown) => {
        setError(paymentErrorMessage(e))
        // Lựa chọn tiền mặt / lần trả có thể vừa đổi ở nơi khác (409 PAYMENT_CASH_SELECTED…): đọc lại trạng thái thật
        void payment.refetch()
      })
  }

  if (!view)
    return <QueryState loading={payment.isPending} error={payment.error} onRetry={() => void payment.refetch()} />
  const status = quotationStatus(view.quotationStatus)
  const amount = formatMoney(view.customerAmount)
  const cancellable = view.paymentState === 'ONLINE_IN_PROGRESS' || view.paymentState === 'AWAITING_CASH_CONFIRMATION'

  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <View style={styles.head}>
        <Text style={[styles.name, { color: theme.text }]}>Báo giá lần {view.version}</Text>
        <StatusText tone={status.tone}>{status.label}</StatusText>
      </View>
      {quotation ? (
        <RepairQuotationLines quotation={quotation} />
      ) : (
        <View style={styles.head}>
          <Text style={[styles.name, { color: theme.text }]}>Khách trả</Text>
          <Text style={[styles.amount, { color: theme.text }]}>{amount}</Text>
        </View>
      )}
      {!quotation && view.quotationStatus === 'ISSUED' ? (
        <Note tone="warning">
          Máy này không còn chi tiết từng khoản. Nhờ khách xem trong app của khách, hoặc lập lại báo giá.
        </Note>
      ) : null}

      {view.quotationStatus === 'ISSUED' && !declining ? (
        <View style={styles.actions}>
          <Button
            label="Khách đồng ý"
            icon="checkmark-circle-outline"
            loading={decide.isPending}
            disabled={busy}
            onPress={() =>
              Alert.alert('Khách đồng ý báo giá?', `Khách đã xem từng khoản và đồng ý trả ${amount}.`, [
                { text: 'Xem lại', style: 'cancel' },
                { text: 'Ghi đồng ý', onPress: () => run(decide.mutateAsync({ decision: 'AGREED', note: null })) },
              ])
            }
          />
          <Button
            label="Khách từ chối"
            icon="close-circle-outline"
            variant="danger"
            disabled={busy}
            onPress={() => setDeclining(true)}
          />
        </View>
      ) : null}
      {view.quotationStatus === 'ISSUED' && declining ? (
        <View style={styles.form}>
          <Field
            label="Khách nói gì"
            hint="Các hạng mục trong báo giá sẽ không làm và không tính tiền."
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={QUOTATION_NOTE_MAX}
          />
          <View style={styles.actions}>
            <Button label="Thôi" variant="secondary" compact disabled={busy} onPress={() => setDeclining(false)} />
            <Button
              label="Ghi từ chối"
              variant="danger"
              compact
              loading={decide.isPending}
              onPress={() =>
                note.trim()
                  ? run(decide.mutateAsync({ decision: 'DECLINED', note: note.trim() }))
                  : setError('Ghi lý do khách từ chối.')
              }
            />
          </View>
        </View>
      ) : null}

      {view.nothingToPay && (view.quotationStatus === 'ACCEPTED' || view.quotationStatus === 'PAID') ? (
        <Note tone="success">Khách không phải trả gì.</Note>
      ) : null}
      {view.paymentState === 'PAID' && !view.nothingToPay ? (
        <Callout tone="success" title={`Đã nhận ${amount}`} />
      ) : null}
      {view.paymentState === 'SETTLING' ? <Note>Đã nhận tiền, đang ghi vào báo giá.</Note> : null}
      {view.paymentState === 'NOT_PAYABLE' && view.quotationStatus === 'ACCEPTED' && view.current ? (
        <Note tone="warning">
          {isReconciling(view.current.status) ? RECONCILIATION_TEXT : `${attemptStatusLabel(view.current.status)}.`}
        </Note>
      ) : null}
      {view.paymentState === 'AWAITING_PAYMENT' ? (
        <View style={styles.actions}>
          <Button
            label="Hiện mã QR"
            icon="qr-code-outline"
            loading={start.isPending && start.variables === 'ONLINE'}
            disabled={busy}
            onPress={() => run(start.mutateAsync('ONLINE'))}
          />
          <Button
            label="Khách trả tiền mặt"
            icon="cash-outline"
            variant="secondary"
            loading={start.isPending && start.variables === 'CASH'}
            disabled={busy}
            onPress={() =>
              Alert.alert(
                'Khách trả tiền mặt?',
                `${amount}. Nhận đủ tiền rồi bấm Xác nhận đã nhận tiền mặt; báo giá được ghi đã trả ngay.`,
                [
                  { text: 'Đóng', style: 'cancel' },
                  { text: 'Ghi trả tiền mặt', onPress: () => run(start.mutateAsync('CASH')) },
                ],
              )
            }
          />
        </View>
      ) : null}
      {view.paymentState === 'ONLINE_IN_PROGRESS' && view.current ? (
        <QrBlock attempt={view.current} checking={payment.isFetching} onCheck={() => void payment.refetch()} />
      ) : null}
      {view.paymentState === 'AWAITING_CASH_CONFIRMATION' ? (
        <CashPanel
          amount={view.customerAmount}
          canConfirm={canConfirmCash(view)}
          onConfirm={() => setConfirming(true)}
        />
      ) : null}
      {cancellable ? (
        <Button
          label={view.paymentState === 'ONLINE_IN_PROGRESS' ? 'Huỷ mã QR' : 'Bỏ chọn tiền mặt'}
          icon="close-circle-outline"
          variant="danger"
          compact
          loading={cancel.isPending}
          disabled={busy}
          onPress={() => run(cancel.mutateAsync(undefined), 'Đã huỷ. Chọn lại cách trả.')}
        />
      ) : null}
      {notice ? <Note tone="success">{notice}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      {confirming && canConfirmCash(view) && view.current ? (
        <CashConfirmSheet
          target={{
            paymentAttemptId: view.current.paymentAttemptId,
            amount: view.customerAmount,
          }}
          facts={[
            { label: 'Yêu cầu', value: visit.requestNumber },
            { label: 'Khoản thu', value: `Báo giá sửa chữa lần ${view.version}` },
          ]}
          confirm={(body) => confirmCash.mutateAsync(body)}
          reload={async () => (await payment.refetch()).data?.paymentState === 'PAID'}
          onClose={() => setConfirming(false)}
          onConfirmed={(message) => {
            setConfirming(false)
            setNotice(message)
            void payment.refetch()
          }}
        />
      ) : null}
    </View>
  )
}

let componentSeed = 0
/** Khoản mới không có loại mặc định: sản phẩm danh mục lấy loại theo mã loại sản phẩm, khoản tự ghi chọn nhân công / vận chuyển */
const component = (patch: Partial<ComponentDraft> & Pick<ComponentDraft, 'kind'>): ComponentDraft => ({
  key: String(++componentSeed),
  productId: null,
  name: '',
  unitPrice: '',
  quantity: '1',
  ...patch,
})

function QuotationForm({
  visit,
  items,
  replacing,
  onClose,
  onShowDamaged,
}: {
  visit: AfterSalesVisit
  items: ServiceItem[]
  replacing: boolean
  onClose: () => void
  onShowDamaged: () => void
}) {
  const theme = useAppTheme()
  const catalog = useCatalog()
  const [draft, setDraft] = useState<Record<string, ComponentDraft[]>>({})
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState<ServiceItem | null>(null)
  const [error, setError] = useState('')
  const [toDamaged, setToDamaged] = useState(false)
  const issue = useRepairWrite(visit, () =>
    repairQuotationService.issue(visit.requestId, quotationBody(items, draft, note)),
  )
  const busy = issue.isPending
  const rowsOf = (itemId: string) => draft[itemId] ?? []
  const change = (itemId: string, next: ComponentDraft[]) => {
    setDraft((all) => ({ ...all, [itemId]: next }))
    setError('')
  }
  const patch = (itemId: string, key: string, value: Partial<ComponentDraft>) =>
    change(
      itemId,
      rowsOf(itemId).map((c) => (c.key === key ? { ...c, ...value } : c)),
    )
  const total = items.reduce((sum, i) => sum + componentsTotal(rowsOf(i.itemId)), 0)

  function pick(product: Product) {
    if (!picking || !product.id) return
    change(picking.itemId, [
      ...rowsOf(picking.itemId),
      component({
        productId: product.id,
        name: product.name ?? '',
        unitPrice: String(Math.round(product.unitPrice ?? 0)),
        kind: productKind(product.productType),
      }),
    ])
    setPicking(null)
  }

  function submit() {
    if (issue.isPending) return
    const problem = quotationError(items, draft)
    if (problem) return setError(problem)
    setError('')
    setToDamaged(false)
    issue
      .mutateAsync(undefined)
      .then(onClose)
      .catch((e: unknown) => {
        const code = e instanceof ApiError ? e.code : null
        setError((e instanceof ApiError ? issueErrorText(e.code, e.fieldErrors) : null) ?? errorText(e))
        setToDamaged(code === 'AFTER_SALES_REPLACEMENT_REQUIRES_PURCHASE')
      })
  }

  const catalogItems = catalog.data?.items ?? []
  const products = picking ? repairProducts(catalogItems, picking) : []

  return (
    <View style={styles.form}>
      {replacing ? <Note>Bản mới thay bản cũ. Khách cần trả lời lại.</Note> : null}
      {items.map((item) => {
        const kinds = customKinds(item)
        const noParts = Boolean(catalog.data) && lacksCatalogParts(catalogItems, item)
        const covered = remediesText(item.coveredRemedies)
        const rows = rowsOf(item.itemId)
        return (
          <View key={item.itemId} style={[styles.box, { borderColor: theme.border }]}>
            <Text style={[styles.name, { color: theme.text }]}>{item.description}</Text>
            {covered ? <Note>Bảo hành chịu {covered}: không tính tiền khách phần này.</Note> : null}
            {noParts ? (
              <Note tone="warning">
                Danh mục chưa có linh kiện, vật tư sửa chữa có giá (cầu dao, dây cáp, đầu nối, hộp nối…). Báo quản trị
                thêm vào danh mục rồi lập báo giá; không ghi linh kiện thành khoản tự ghi.
              </Note>
            ) : null}
            {rows.map((c) => (
              <View key={c.key} style={styles.form}>
                {c.productId ? (
                  <Text style={[styles.body, { color: theme.text }]}>
                    {c.name}, {formatMoney(Number(c.unitPrice))}
                  </Text>
                ) : (
                  <>
                    <Field
                      label="Tên khoản"
                      hint="Chỉ nhân công hoặc vận chuyển. Không ghi giá thiết bị, linh kiện vào đây."
                      value={c.name}
                      onChangeText={(name) => patch(item.itemId, c.key, { name })}
                      maxLength={COMPONENT_NAME_MAX}
                      editable={!busy}
                    />
                    <Field
                      label="Đơn giá (đồng)"
                      value={c.unitPrice}
                      onChangeText={(unitPrice) => patch(item.itemId, c.key, { unitPrice })}
                      keyboardType="number-pad"
                      editable={!busy}
                    />
                    <ChoiceGroup
                      label="Loại"
                      value={c.kind}
                      options={kinds.map((value) => ({ value, label: COMPONENT_KINDS[value] ?? value }))}
                      disabled={busy}
                      onChange={(kind) => patch(item.itemId, c.key, { kind })}
                    />
                  </>
                )}
                <Field
                  label="Số lượng"
                  value={c.quantity}
                  onChangeText={(quantity) => patch(item.itemId, c.key, { quantity })}
                  keyboardType="decimal-pad"
                  editable={!busy}
                />
                <Button
                  label="Bỏ khoản này"
                  icon="trash-outline"
                  variant="danger"
                  compact
                  disabled={busy}
                  onPress={() =>
                    change(
                      item.itemId,
                      rows.filter((x) => x.key !== c.key),
                    )
                  }
                />
              </View>
            ))}
            {rows.length < MAX_COMPONENTS ? (
              <View style={styles.actions}>
                <Button
                  label="Chọn từ danh mục"
                  icon="list-outline"
                  variant="secondary"
                  compact
                  disabled={busy}
                  onPress={() => setPicking(item)}
                />
                {kinds.length > 0 ? (
                  <Button
                    label="Nhân công, vận chuyển tự ghi"
                    icon="add"
                    variant="secondary"
                    compact
                    disabled={busy}
                    onPress={() => change(item.itemId, [...rows, component({ kind: kinds[0] })])}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        )
      })}
      <Field
        label="Ghi chú (không bắt buộc)"
        value={note}
        onChangeText={setNote}
        maxLength={QUOTATION_NOTE_MAX}
        editable={!busy}
      />
      {Number.isFinite(total) && total > 0 ? (
        <Note>Tạm tính {formatMoney(total)}. Số khách trả do hệ thống tính khi gửi.</Note>
      ) : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      {toDamaged ? (
        <Button
          label="Mở thiết bị hư hỏng"
          icon="arrow-up-outline"
          variant="secondary"
          compact
          onPress={onShowDamaged}
        />
      ) : null}
      <View style={styles.actions}>
        <Button label="Thôi" variant="secondary" compact disabled={busy} onPress={onClose} />
        <Button label="Gửi báo giá" icon="send-outline" compact loading={busy} onPress={submit} />
      </View>
      <ProductPicker
        visible={picking !== null}
        title="Chọn linh kiện, vật tư, dịch vụ"
        group="all"
        products={products}
        takenIds={picking ? rowsOf(picking.itemId).flatMap((c) => (c.productId ? [c.productId] : [])) : []}
        loading={catalog.isPending}
        error={catalog.error ? errorText(catalog.error) : null}
        onPick={pick}
        onClose={() => setPicking(null)}
      />
    </View>
  )
}

/** Khách xem kết quả tại chỗ và đồng ý: kỹ thuật viên ghi lại lời khách. Khách chưa đồng ý thì không ghi ở đây */
export function OnSiteCompletion({ visit }: { visit: AfterSalesVisit }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const confirm = useRepairWrite(visit, () => repairQuotationService.confirmCompletion(visit.requestId, note.trim()))

  function send() {
    setError('')
    confirm.mutateAsync(undefined).catch((e: unknown) => setError(errorText(e)))
  }

  return (
    <Panel>
      <SectionTitle>Khách xác nhận kết quả</SectionTitle>
      <Field
        label="Khách đã kiểm tra gì và nói gì"
        hint="Chỉ ghi khi khách đồng ý tại chỗ. Khách cũng tự nghiệm thu được trong app của khách."
        value={note}
        onChangeText={(value) => {
          setNote(value)
          setError('')
        }}
        multiline
        maxLength={QUOTATION_NOTE_MAX}
      />
      {error ? <Note tone="danger">{error}</Note> : null}
      <Button
        label="Ghi khách đã đồng ý"
        icon="checkmark-done-outline"
        loading={confirm.isPending}
        onPress={() => {
          if (!note.trim()) return setError('Ghi khách đã kiểm tra gì và nói gì.')
          Alert.alert('Hoàn thành yêu cầu?', 'Khách đồng ý kết quả. Ghi rồi không đổi lại được.', [
            { text: 'Xem lại', style: 'cancel' },
            { text: 'Hoàn thành', onPress: send },
          ])
        }}
      />
    </Panel>
  )
}
