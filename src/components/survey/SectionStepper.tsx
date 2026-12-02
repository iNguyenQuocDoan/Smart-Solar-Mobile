import Ionicons from '@expo/vector-icons/Ionicons'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton, SCREEN_PADDING } from '@/components/ui'
import { SURVEY_SECTIONS, sectionIndex, type SectionStatusPart, type SurveySection } from '@/lib/onsiteSurvey/form'
import { useAppTheme, type AppTheme } from '@/theme/theme'

// Biên bản khảo sát đi từng phần một: đầu màn là "Bước 3/5" kèm tên phần và thanh tiến độ; bấm vào thì mở danh sách các
// phần kèm tình trạng để nhảy thẳng tới phần cần. Tên các phần không vừa một dải tab ngang trên màn điện thoại 360 dp

const toneColor = (theme: AppTheme, tone: SectionStatusPart['tone']) =>
  tone === 'danger' ? theme.danger : tone === 'success' ? theme.success : theme.textMuted

export function StepHeader({ section, onOpen }: { section: SurveySection; onOpen: () => void }) {
  const theme = useAppTheme()
  const index = sectionIndex(section)
  const total = SURVEY_SECTIONS.length
  const label = SURVEY_SECTIONS[index]?.label ?? ''
  return (
    <View style={[styles.stepHeader, { borderBottomColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Bước ${index + 1} trên ${total}: ${label}`}
        accessibilityHint="Mở danh sách các phần của biên bản"
        onPress={onOpen}
        style={({ pressed }) => [styles.stepButton, pressed && { backgroundColor: theme.surfacePressed }]}
      >
        <View style={styles.stepCopy}>
          <Text style={[styles.stepCount, { color: theme.textMuted }]}>
            Bước {index + 1}/{total}
          </Text>
          <Text style={[styles.stepLabel, { color: theme.text }]}>{label}</Text>
        </View>
        <Text style={[styles.stepAll, { color: theme.brandText }]}>Các phần</Text>
        <Ionicons name="chevron-down" size={20} color={theme.brandText} />
      </Pressable>
      <View
        style={[styles.track, { backgroundColor: theme.surfaceMuted }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.fillBar, { backgroundColor: theme.brand, width: `${((index + 1) / total) * 100}%` }]} />
      </View>
    </View>
  )
}

export function SectionSheet({
  visible,
  current,
  statusOf,
  onPick,
  onClose,
}: {
  visible: boolean
  current: SurveySection
  statusOf: (section: SurveySection) => SectionStatusPart[]
  onPick: (section: SurveySection) => void
  onClose: () => void
}) {
  const theme = useAppTheme()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdropWrap}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          accessibilityRole="button"
          accessibilityLabel="Đóng danh sách các phần"
          onPress={onClose}
        />
        <View style={[styles.sheet, { backgroundColor: theme.canvas, paddingBottom: 8 + insets.bottom }]}>
          <View style={styles.sheetHeader}>
            <Text accessibilityRole="header" style={[styles.sheetTitle, { color: theme.text }]}>
              Các phần của biên bản
            </Text>
            <IconButton label="Đóng" icon="close" onPress={onClose} />
          </View>
          <ScrollView>
            {SURVEY_SECTIONS.map((s, i) => {
              const active = s.key === current
              const status = statusOf(s.key)
              return (
                <Pressable
                  key={s.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Bước ${i + 1}: ${s.label}. ${status.map((p) => p.label).join('. ')}`}
                  onPress={() => onPick(s.key)}
                  style={({ pressed }) => [
                    styles.row,
                    { borderBottomColor: theme.border },
                    active && { backgroundColor: theme.brandSoft },
                    pressed && { backgroundColor: theme.surfacePressed },
                  ]}
                >
                  <Text style={[styles.rowIndex, { color: active ? theme.brandText : theme.textMuted }]}>{i + 1}</Text>
                  <View style={styles.rowCopy}>
                    <Text style={[styles.rowLabel, { color: active ? theme.brandText : theme.text }]}>{s.label}</Text>
                    {status.map((part) => (
                      <Text key={part.label} style={[styles.rowStatus, { color: toneColor(theme, part.tone) }]}>
                        {part.label}
                      </Text>
                    ))}
                  </View>
                  {active ? <Text style={[styles.rowCurrent, { color: theme.brandText }]}>Đang xem</Text> : null}
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  stepHeader: { borderBottomWidth: StyleSheet.hairlineWidth, marginTop: 4 },
  stepButton: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SCREEN_PADDING,
    paddingVertical: 6,
  },
  stepCopy: { flex: 1 },
  stepCount: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  stepLabel: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  stepAll: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  track: { height: 3 },
  fillBar: { height: 3 },
  backdropWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 12, borderTopRightRadius: 12, paddingTop: 4 },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    minHeight: 52,
  },
  sheetTitle: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SCREEN_PADDING,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowIndex: { minWidth: 20, fontSize: 15, lineHeight: 21, fontWeight: '700', textAlign: 'center' },
  rowCopy: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  rowStatus: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  rowCurrent: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
})
