import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import type { PanelAssetView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { offSiteStatusLabel } from '@/lib/packages/disclosure'
import { extendPanelStatusText, manufacturerWarrantyText, panelLabel } from '@/lib/packages/display'
import { isExtendablePanel } from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Chọn đúng một tấm pin để gia hạn bảo hành (kiểu nút radio): không chọn sẵn, không chọn nhiều, không có ô số lượng. Chỉ tấm có
// serial mà backend báo còn gia hạn được mới bấm được; tấm khác hiện mờ kèm lý do. Hạn bảo hành của nhà sản xuất đọc từ sổ thiết bị
// đã lắp (nếu có), không tự tính

export function ExtendablePanelPicker({
  panels,
  value,
  onChange,
  disabled,
  warrantyEnds,
  error,
}: {
  panels: readonly PanelAssetView[]
  value: string | null
  onChange: (assetId: string) => void
  disabled?: boolean
  /** assetId → hạn bảo hành của nhà sản xuất theo sổ thiết bị; không truyền thì không hiện dòng hạn bảo hành */
  warrantyEnds?: ReadonlyMap<string, string | null>
  error?: string | null
}) {
  const theme = useAppTheme()
  const eligible = panels.filter(isExtendablePanel)
  const others = panels.filter((p) => !isExtendablePanel(p))

  return (
    <View>
      {eligible.length === 0 ? (
        <Note tone="warning">
          Không có tấm pin nào gia hạn bảo hành được: tấm cần có serial, còn bảo hành của nhà sản xuất và chưa được gia
          hạn.
        </Note>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel="Tấm pin cần gia hạn bảo hành">
          {eligible.map((panel, i) => {
            const on = panel.assetId === value
            const label = panelLabel(panel)
            const warranty = warrantyEnds
              ? manufacturerWarrantyText({ warrantyEndsAt: warrantyEnds.get(panel.assetId) ?? null })
              : null
            const status = extendPanelStatusText(panel)
            return (
              <View
                key={panel.assetId}
                style={{
                  borderBottomColor: theme.border,
                  borderBottomWidth: i === eligible.length - 1 ? 0 : StyleSheet.hairlineWidth,
                }}
              >
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on, disabled }}
                  accessibilityLabel={[label, warranty, status].filter(Boolean).join('. ')}
                  disabled={disabled}
                  onPress={() => onChange(panel.assetId)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.surfacePressed }]}
                >
                  <Ionicons
                    name={on ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={on ? theme.brandText : theme.textMuted}
                  />
                  <View style={styles.flex}>
                    <Text style={[styles.body, { color: theme.text }]}>{label}</Text>
                    {warranty ? <Text style={[styles.meta, { color: theme.textMuted }]}>{warranty}</Text> : null}
                    <Text style={[styles.meta, { color: theme.textMuted }]}>{status}</Text>
                  </View>
                </Pressable>
                {panel.offSite ? (
                  <View style={styles.offSite}>
                    <Text style={[styles.meta, { color: theme.textMuted }]}>
                      {offSiteStatusLabel(panel.offSite.repairStatus)}, đang ở {panel.offSite.destinationName}
                      {panel.offSite.expectedReturnAt
                        ? `, dự kiến trả ${formatMoment(panel.offSite.expectedReturnAt)}`
                        : ''}
                    </Text>
                    <Note tone="warning">{panel.offSite.message}</Note>
                  </View>
                ) : null}
              </View>
            )
          })}
        </View>
      )}
      {error ? <Note tone="danger">{error}</Note> : null}
      {others.length > 0 ? (
        <View style={styles.others}>
          <Text style={[styles.meta, { color: theme.textMuted }]}>Không gia hạn được:</Text>
          {others.map((p) => (
            <Text key={p.assetId} style={[styles.meta, { color: theme.textMuted }]}>
              {panelLabel(p)}: {extendPanelStatusText(p)}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 10 },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  offSite: { gap: 6, paddingBottom: 10 },
  others: { gap: 2, paddingTop: 10 },
})
