import { useState } from 'react'
import { Text, View } from 'react-native'
import { ProductPicker } from '@/components/survey/ProductPicker'
import { Button, Field } from '@/components/ui'
import { assetName } from '@/components/visit/VisitPickups'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { useCatalog } from '@/hooks/techJob'
import { DEVICE_TEXT_MAX, SPECIFICATIONS_MAX, purchasedReplacement, type ReplacementDraft } from '@/lib/afterSalesVisit'
import type { InstalledAsset, ServiceItem } from '@/lib/api/types'
import { productFitsAsset } from '@/lib/techInstallation'
import { useAppTheme } from '@/theme/theme'

// Thiết bị mới lắp thay thiết bị hỏng. Thay miễn phí (bảo hành, đổi mới): đúng sản phẩm danh mục của thiết bị cũ, backend tự lấy hãng,
// model và giữ hạn bảo hành cũ, nên chỉ ghi serial. Khách mua thiết bị mới: chọn sản phẩm cùng loại thiết bị để thiết bị có bảo hành
// của chính nó; không chọn thì gõ hãng, model

const EMPTY: ReplacementDraft = { manufacturer: '', model: '', serialNumber: '', specifications: '', productId: null }

export function ReplacementFields({
  item,
  asset,
  draft = EMPTY,
  disabled,
  onChange,
}: {
  item: ServiceItem
  asset: InstalledAsset | undefined
  draft: ReplacementDraft | undefined
  disabled?: boolean
  onChange: (draft: ReplacementDraft) => void
}) {
  const theme = useAppTheme()
  const catalog = useCatalog()
  const [picking, setPicking] = useState(false)
  const purchased = purchasedReplacement(item)
  const set = (patch: Partial<ReplacementDraft>) => onChange({ ...draft, ...patch })
  const products = (catalog.data?.items ?? []).filter((p) => !asset || productFitsAsset(asset.assetType, p.productType))
  const picked = purchased && draft.productId !== null
  const muted = [styles.meta, { color: theme.textMuted }]
  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>Thiết bị mới đã lắp</Text>
      {asset ? <Text style={muted}>Thay {assetName(asset)}</Text> : null}
      {purchased ? (
        <>
          <Text style={muted}>
            {picked
              ? 'Đã chọn sản phẩm khách mua.'
              : 'Chọn sản phẩm khách mua (cùng loại thiết bị) để ghi bảo hành cho thiết bị mới. Không có trong danh mục thì gõ hãng, model.'}
          </Text>
          <View style={styles.actions}>
            <Button
              label={picked ? 'Đổi sản phẩm' : 'Chọn sản phẩm'}
              icon="list-outline"
              variant="secondary"
              compact
              disabled={disabled}
              onPress={() => setPicking(true)}
            />
            {picked ? (
              <Button
                label="Gõ hãng, model"
                variant="secondary"
                compact
                disabled={disabled}
                onPress={() => set({ productId: null })}
              />
            ) : null}
          </View>
        </>
      ) : (
        <Text style={muted}>
          Thay miễn phí đúng sản phẩm của thiết bị cũ
          {asset ? ` (${[asset.manufacturer, asset.model].filter(Boolean).join(' ')})` : ''}. Chỉ ghi serial thiết bị
          mới; không thay bằng sản phẩm khác.
        </Text>
      )}
      {purchased ? (
        <>
          <Field
            label="Hãng"
            value={draft.manufacturer}
            onChangeText={(manufacturer) => set({ manufacturer })}
            maxLength={DEVICE_TEXT_MAX}
            editable={!disabled && !picked}
          />
          <Field
            label="Model"
            value={draft.model}
            onChangeText={(model) => set({ model })}
            maxLength={DEVICE_TEXT_MAX}
            editable={!disabled && !picked}
          />
        </>
      ) : null}
      <Field
        label="Serial trên tem"
        value={draft.serialNumber}
        onChangeText={(serialNumber) => set({ serialNumber })}
        maxLength={DEVICE_TEXT_MAX}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!disabled}
      />
      <Field
        label="Thông số (không bắt buộc)"
        value={draft.specifications}
        onChangeText={(specifications) => set({ specifications })}
        maxLength={SPECIFICATIONS_MAX}
        editable={!disabled}
      />
      {purchased ? (
        <ProductPicker
          visible={picking}
          title="Chọn sản phẩm khách mua"
          group="equipment"
          products={products}
          loading={catalog.isPending}
          error={catalog.error ? errorText(catalog.error) : null}
          onPick={(p) => {
            set({
              productId: p.id ?? null,
              manufacturer: p.brand ?? draft.manufacturer,
              model: p.model ?? draft.model,
            })
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </View>
  )
}
