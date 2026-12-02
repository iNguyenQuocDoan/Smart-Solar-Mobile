import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { FormField, Note, NumberBox } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button } from '@/components/ui'
import { useAddCartLine, useUpdateCartLine } from '@/hooks/techJob'
import type { Product, QuotationLineView, QuotationView } from '@/lib/api/types'
import { parseDecimal, toInputText } from '@/lib/onsiteSurvey/number'
import { productTypeLabel } from '@/lib/product'
import {
  formatQuantity,
  formatQuotationMoney as money,
  lineIdentity,
  quotationErrorMessage,
} from '@/lib/quotation/display'
import { addedQuantity, cartQuantityError, isCountedType } from '@/lib/quotation/rules'
import { useAppTheme } from '@/theme/theme'

// Thêm sản phẩm danh mục vào giỏ báo giá, hoặc đổi số lượng một dòng. Không có ô giá: backend lấy giá danh mục (định giá lại lúc
// chốt). Thêm lại sản phẩm đã có trong giỏ thì backend cộng dồn vào dòng cũ. Như CartLineDialog.tsx của web

export type CartLineTarget = { kind: 'add'; product: Product } | { kind: 'edit'; line: QuotationLineView }

type Props = {
  quotation: QuotationView
  target: CartLineTarget | null
  /** Đóng mà không ghi */
  onClose: () => void
  /** Ghi xong; không có thì đóng như `onClose` */
  onSaved?: () => void
}

export function CartLineSheet(props: Props) {
  const { target } = props
  // Dựng lại form mỗi lần mở để số lượng bắt đầu từ giá trị của dòng / sản phẩm đang chọn
  const key = !target ? 'closed' : target.kind === 'add' ? `add-${target.product.id}` : `edit-${target.line.lineId}`
  return <LineForm key={key} {...props} />
}

function LineForm({ quotation, target, onClose, onSaved }: Props) {
  const theme = useAppTheme()
  const add = useAddCartLine()
  const update = useUpdateCartLine()
  const editing = target?.kind === 'edit' ? target.line : null
  const product = target?.kind === 'add' ? target.product : null
  const [text, setText] = useState(editing ? toInputText(editing.quantity) : '1')
  const [quantityError, setQuantityError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = add.isPending || update.isPending

  const qty = parseDecimal(text) ?? Number.NaN
  // Backend ghi mã loại sản phẩm vào `description` của dòng giỏ
  const type = editing ? editing.description : (product?.productType ?? null)
  const counted = Boolean(type) && isCountedType(type)
  const unit = editing ? editing.unit : product?.unit
  const unitPrice = editing ? editing.unitPrice : (product?.unitPrice ?? null)
  const finalQuantity = product?.id ? addedQuantity(quotation.lines, product.id, qty) : qty
  const preview =
    cartQuantityError(qty, counted) === null && unitPrice != null ? Math.round(finalQuantity * unitPrice) : null
  const already = product?.id ? quotation.lines.find((l) => l.productId === product.id) : undefined

  async function submit() {
    const problem = cartQuantityError(qty, counted) ?? (already ? cartQuantityError(finalQuantity, counted) : null)
    setQuantityError(problem)
    if (problem || !target) return
    setError(null)
    try {
      if (editing)
        await update.mutateAsync({
          quotationId: quotation.quotationId,
          revision: quotation.revision,
          lineId: editing.lineId,
          quantity: qty,
        })
      else if (product?.id)
        await add.mutateAsync({
          quotationId: quotation.quotationId,
          revision: quotation.revision,
          productId: product.id,
          quantity: qty,
        })
      ;(onSaved ?? onClose)()
    } catch (e) {
      setError(quotationErrorMessage(e))
    }
  }

  const detail = editing
    ? lineIdentity(editing)
    : [productTypeLabel(product?.productType), product?.brand, product?.model, product?.sku && `mã ${product.sku}`]
        .filter(Boolean)
        .join(', ')

  return (
    <BottomSheet
      visible={target !== null}
      title={editing ? 'Đổi số lượng' : 'Thêm vào báo giá'}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button label="Đóng" variant="secondary" disabled={busy} onPress={onClose} />
          <View style={styles.fill}>
            <Button
              label={editing ? 'Lưu số lượng' : 'Thêm vào báo giá'}
              icon={editing ? 'checkmark' : 'add'}
              loading={busy}
              onPress={() => void submit()}
            />
          </View>
        </>
      }
    >
      <View style={styles.product}>
        <Text style={[styles.name, { color: theme.text }]}>{editing?.name ?? product?.name}</Text>
        {detail ? <Text style={[styles.meta, { color: theme.textMuted }]}>{detail}</Text> : null}
        {unitPrice != null ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Giá danh mục {money(unitPrice)}
            {unit ? ` / ${unit}` : ''}
          </Text>
        ) : null}
      </View>
      <FormField
        label={unit ? `Số lượng (${unit})` : 'Số lượng'}
        required
        error={quantityError ?? undefined}
        hint={
          already
            ? `Đã có ${formatQuantity(already.quantity)} trong báo giá; số này được cộng thêm.`
            : counted
              ? 'Thiết bị nhập số nguyên.'
              : 'Tối đa 3 chữ số thập phân.'
        }
      >
        <NumberBox
          label="Số lượng"
          unit={unit ?? undefined}
          value={text}
          autoFocus
          selectTextOnFocus
          invalid={Boolean(quantityError)}
          editable={!busy}
          onChangeText={(value) => {
            setText(value)
            setQuantityError(null)
          }}
          onSubmitEditing={() => void submit()}
        />
      </FormField>
      <Text style={[styles.preview, { color: theme.textMuted }]}>
        Thành tiền dự kiến:{' '}
        <Text style={[styles.previewValue, { color: theme.text }]}>{preview == null ? '—' : money(preview)}</Text>
      </Text>
      <Note>Giá tính lại theo danh mục lúc chốt báo giá; thuế do hệ thống tính.</Note>
      {error ? <Note tone="danger">{error}</Note> : null}
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  product: { gap: 2 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  preview: { fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  previewValue: { fontWeight: '700' },
})
