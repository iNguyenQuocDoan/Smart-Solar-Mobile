import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { KeyValue, Panel, SectionTitle } from '@/components/ui'
import type { PackageDisclosureView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { needsConsent, offSiteName, offSiteStatusLabel } from '@/lib/packages/disclosure'
import { useAppTheme } from '@/theme/theme'

// Thông báo về tấm pin đang được mang đi kiểm tra / sửa trước khi mua gói: đúng chữ backend công bố, ô đồng ý không chọn sẵn

export function OffSiteDisclosurePanel({
  disclosure,
  consent,
  disabled,
  onToggle,
}: {
  disclosure: PackageDisclosureView
  consent: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const theme = useAppTheme()
  if (disclosure.devices.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Thiết bị đang được kiểm tra, sửa chữa</SectionTitle>
      {disclosure.devices.map((d) => (
        <View key={d.assetId} style={styles.device}>
          <Text style={[styles.name, { color: theme.text }]}>
            {offSiteName(d)}
            {d.serialNumber ? `, serial ${d.serialNumber}` : ''}
          </Text>
          <KeyValue label="Tình trạng" value={offSiteStatusLabel(d.repairStatus)} />
          <KeyValue label="Đang ở" value={d.destinationName} />
          {d.expectedReturnAt ? <KeyValue label="Dự kiến trả" value={formatMoment(d.expectedReturnAt)} /> : null}
          <Note tone="warning">{d.message}</Note>
        </View>
      ))}
      {needsConsent(disclosure) ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent, disabled }}
          disabled={disabled}
          onPress={onToggle}
          style={styles.check}
        >
          <Ionicons
            name={consent ? 'checkbox' : 'square-outline'}
            size={22}
            color={consent ? theme.brandText : theme.textMuted}
          />
          <Text style={[styles.consent, { color: theme.text }]}>{disclosure.acknowledgementStatement}</Text>
        </Pressable>
      ) : null}
    </Panel>
  )
}

const styles = StyleSheet.create({
  device: { gap: 6 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  consent: { flex: 1, fontSize: 14, lineHeight: 20 },
})
