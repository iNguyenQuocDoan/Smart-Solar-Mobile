import { useState } from 'react'
import { Text, View } from 'react-native'
import { ProductPicker } from '@/components/survey/ProductPicker'
import { Button, Field } from '@/components/ui'
import { assetName } from '@/components/visit/VisitPickups'
import { errorText, visitStyles as styles } from '@/components/visit/styles'
import { useCatalog } from '@/hooks/techJob'
import { DEVICE_TEXT_MAX, SPECIFICATIONS_MAX, type ReplacementDraft } from '@/lib/afterSalesVisit'
import type { InstalledAsset, ServiceItem } from '@/lib/api/types'
import { useAppTheme } from '@/theme/theme'

// Thiết bị mới lắp thay thiết bị hỏng, khi quản lý đã duyệt cách thay. Khách mua thiết bị mới thì chọn sản phẩm đã bán để thiết bị có
// bảo hành của chính nó; thay theo bảo hành thì backend giữ hạn bảo hành của thiết bị cũ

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
  const purchased = item.coverage === 'CHARGEABLE' || item.coverage === 'DISASTER_PROTECTION'
  const set = (patch: Partial<ReplacementDraft>) => onChange({ ...draft, ...patch })
  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>Thiết bị mới đã lắp</Text>
      {asset ? <Text style={[styles.meta, { color: theme.textMuted }]}>Thay {assetName(asset)}</Text> : null}
      {purchased ? (
        <>
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            {draft.productId
              ? 'Đã chọn sản phẩm khách mua.'
              : 'Chọn sản phẩm khách mua để ghi bảo hành cho thiết bị mới. Bỏ trống thì hệ thống không ghi hạn bảo hành.'}
          </Text>
          <Button
            label={draft.productId ? 'Đổi sản phẩm' : 'Chọn sản phẩm'}
            icon="list-outline"
            variant="secondary"
            compact
            disabled={disabled}
            onPress={() => setPicking(true)}
          />
        </>
      ) : null}
      <Field
        label="Hãng"
        value={draft.manufacturer}
        onChangeText={(manufacturer) => set({ manufacturer })}
        maxLength={DEVICE_TEXT_MAX}
        editable={!disabled}
      />
      <Field
        label="Model"
        value={draft.model}
        onChangeText={(model) => set({ model })}
        maxLength={DEVICE_TEXT_MAX}
        editable={!disabled}
      />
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
      <ProductPicker
        visible={picking}
        title="Chọn sản phẩm khách mua"
        group="equipment"
        products={catalog.data?.items ?? []}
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
    </View>
  )
}
