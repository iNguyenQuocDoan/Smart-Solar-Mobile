import { useMemo, useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { Note } from '@/components/form'
import { CartLineSheet, type CartLineTarget } from '@/components/quotation/CartLineSheet'
import { PricingSummary, QuotationLines } from '@/components/quotation/QuotationContent'
import { ProductPicker } from '@/components/survey/ProductPicker'
import { Button, StateView } from '@/components/ui'
import { useAddCartLine, useCartWriting, useRemoveCartLine, useRemoveCartPackage } from '@/hooks/techJob'
import type { OnSiteSurveyBillOfMaterials, Product, QuotationLineView, QuotationView } from '@/lib/api/types'
import { quotationErrorMessage } from '@/lib/quotation/display'
import {
  bomCartPlan,
  CART_MAX_LINES,
  cartIssueBlockers,
  isCartSellable,
  retiredPackageOnDraft,
} from '@/lib/quotation/rules'

// Giỏ báo giá nháp của kỹ thuật viên: chọn sản phẩm danh mục và số lượng, backend tính giá, thuế, tổng. Lấy nhanh từ bảng vật tư
// của biên bản khảo sát, đổi số lượng, bỏ dòng; gói bảo trì định kỳ chọn từ trước chỉ còn bỏ được. Nút chốt nằm ở thanh đáy của màn. Như CartEditor trong
// TechnicianQuotationPanel.tsx của web

export function CartEditor({
  quotation: q,
  feasibility,
  billOfMaterials,
  catalog,
  flaggedLineIds,
  onError,
}: {
  quotation: QuotationView
  feasibility: string | null | undefined
  billOfMaterials: OnSiteSurveyBillOfMaterials | null | undefined
  catalog: { products: Product[] | undefined; loading: boolean; error: string | null }
  /** Dòng backend báo không định giá được lúc chốt */
  flaggedLineIds: string[]
  onError: (message: string | null) => void
}) {
  const add = useAddCartLine()
  const remove = useRemoveCartLine()
  const removePackage = useRemoveCartPackage()
  const retired = retiredPackageOnDraft(q)
  const writing = useCartWriting()
  const [picking, setPicking] = useState(false)
  const [target, setTarget] = useState<CartLineTarget | null>(null)
  const [filling, setFilling] = useState(false)
  const [filled, setFilled] = useState<string | null>(null)
  const busy = writing || filling
  const full = q.lines.length >= CART_MAX_LINES
  const blockers = cartIssueBlockers(q, feasibility)
  const plan = catalog.products ? bomCartPlan(billOfMaterials, q.lines, catalog.products) : null
  // Chỉ sản phẩm đang bán, có giá VND mới vào được giỏ (backend: QUOTATION_PRODUCT_UNAVAILABLE, QUOTATION_PRICE_MISSING)
  const sellable = useMemo(
    () => (catalog.products ?? []).filter((p) => p.id && p.name && isCartSellable(p)),
    [catalog.products],
  )

  // Thêm lần lượt vì mỗi lệnh cần revision mới nhất do lệnh trước trả về; lỗi thì dừng, dòng đã thêm vẫn giữ
  async function fillFromSurvey() {
    if (!plan || plan.items.length === 0) return
    onError(null)
    setFilled(null)
    setFilling(true)
    let revision = q.revision
    let added = 0
    try {
      for (const item of plan.items) {
        const view = await add.mutateAsync({ quotationId: q.quotationId, revision, ...item })
        revision = view.revision
        added += 1
      }
      setFilled(
        [
          `Đã lấy ${added} dòng từ biên bản khảo sát.`,
          plan.skipped.length > 0 && `Bỏ qua ${plan.skipped.join(', ')} vì chưa bán hoặc chưa có giá.`,
          plan.overflow > 0 && `Còn ${plan.overflow} dòng không vừa giới hạn ${CART_MAX_LINES} dòng.`,
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (e) {
      onError(
        added > 0 ? `Đã lấy ${added}/${plan.items.length} dòng. ${quotationErrorMessage(e)}` : quotationErrorMessage(e),
      )
    } finally {
      setFilling(false)
    }
  }

  function confirmRemove(line: QuotationLineView) {
    Alert.alert(`Bỏ ${line.name}?`, 'Dòng này được bỏ khỏi báo giá nháp.', [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Bỏ dòng',
        style: 'destructive',
        onPress: () => {
          onError(null)
          remove
            .mutateAsync({ quotationId: q.quotationId, revision: q.revision, lineId: line.lineId })
            .catch((e: unknown) => onError(quotationErrorMessage(e)))
        },
      },
    ])
  }

  function confirmRemoveRetired(kind: string, name: string) {
    Alert.alert(`Bỏ ${name}?`, 'Gói bảo trì định kỳ đã ngừng bán. Bỏ gói này khỏi báo giá nháp.', [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Bỏ gói',
        style: 'destructive',
        onPress: () => {
          onError(null)
          removePackage
            .mutateAsync({ quotationId: q.quotationId, revision: q.revision, kind })
            .catch((e: unknown) => onError(quotationErrorMessage(e)))
        },
      },
    ])
  }

  const addTarget = target?.kind === 'add' ? target : null
  const editTarget = target?.kind === 'edit' ? target : null

  return (
    <View style={styles.stack}>
      {q.lines.length === 0 ? (
        <StateView
          title="Báo giá chưa có sản phẩm"
          description={
            plan && plan.items.length > 0
              ? `Biên bản khảo sát có ${plan.items.length} dòng vật tư và dịch vụ. Lấy sang rồi chỉnh số lượng nếu cần.`
              : 'Thêm tấm pin, inverter, vật tư và dịch vụ lắp đặt.'
          }
        />
      ) : (
        <QuotationLines
          quotation={q}
          flaggedLineIds={flaggedLineIds}
          actions={(line) => (
            <>
              <Button
                label="Đổi số lượng"
                icon="create-outline"
                variant="quiet"
                compact
                disabled={busy}
                onPress={() => setTarget({ kind: 'edit', line })}
              />
              <Button
                label="Bỏ"
                icon="trash-outline"
                variant="quiet"
                compact
                disabled={busy}
                onPress={() => confirmRemove(line)}
              />
            </>
          )}
        />
      )}

      {filled ? <Note tone="success">{filled}</Note> : null}
      {plan && plan.items.length === 0 && plan.skipped.length > 0 && q.lines.length === 0 ? (
        <Note>Không lấy được từ biên bản khảo sát: {plan.skipped.join(', ')} chưa bán hoặc chưa có giá.</Note>
      ) : null}
      {catalog.error ? <Note tone="danger">{catalog.error}</Note> : null}

      <View style={styles.actions}>
        {plan && plan.items.length > 0 && !full ? (
          <Button
            label={q.lines.length === 0 ? 'Lấy từ biên bản khảo sát' : `Lấy thêm ${plan.items.length} dòng từ biên bản`}
            icon="list-outline"
            variant={q.lines.length === 0 ? 'primary' : 'secondary'}
            loading={filling}
            disabled={busy}
            onPress={() => void fillFromSurvey()}
          />
        ) : null}
        <Button
          label="Thêm sản phẩm"
          icon="add"
          variant="secondary"
          disabled={busy || full}
          onPress={() => setPicking(true)}
        />
      </View>
      {full ? <Note>Báo giá đã đủ {CART_MAX_LINES} dòng.</Note> : null}

      {q.lines.length > 0 ? <PricingSummary quotation={q} /> : null}
      {retired ? (
        <View style={styles.actions}>
          <Note tone="warning">
            Báo giá nháp còn {retired.packageName} (gói bảo trì định kỳ đã ngừng bán). Bỏ gói này trước khi chốt giá.
          </Note>
          <Button
            label="Bỏ gói bảo trì"
            icon="trash-outline"
            variant="secondary"
            compact
            loading={removePackage.isPending}
            disabled={busy}
            onPress={() => confirmRemoveRetired(retired.kind, retired.packageName)}
          />
        </View>
      ) : null}
      {blockers.length > 0 ? <Note>{blockers.join(' ')}</Note> : null}

      <ProductPicker
        visible={picking}
        title="Thêm sản phẩm vào báo giá"
        group="all"
        products={sellable}
        loading={catalog.loading}
        error={catalog.error}
        onPick={(product) => setTarget({ kind: 'add', product })}
        onClose={() => {
          setPicking(false)
          setTarget(null)
        }}
      >
        <CartLineSheet
          quotation={q}
          target={addTarget}
          onClose={() => setTarget(null)}
          onSaved={() => {
            setTarget(null)
            setPicking(false)
          }}
        />
      </ProductPicker>
      <CartLineSheet quotation={q} target={editTarget} onClose={() => setTarget(null)} />
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  actions: { gap: 8 },
})
