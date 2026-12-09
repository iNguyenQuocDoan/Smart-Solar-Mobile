import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton, SCREEN_PADDING } from '@/components/ui'
import { useAppTheme } from '@/theme/theme'

// Hộp trượt từ đáy cho một việc nhỏ (nhập số lượng, ghi quyết định của khách). Không đóng khi đang gửi; bàn phím không che ô nhập

export function BottomSheet({
  visible,
  title,
  busy = false,
  onClose,
  children,
  footer,
  scroll = true,
}: {
  visible: boolean
  title: string
  /** Đang gửi lệnh: không cho đóng */
  busy?: boolean
  onClose: () => void
  children: ReactNode
  /** Hàng nút ở đáy hộp */
  footer: ReactNode
  /** false: thân hộp tự cuộn (FlatList cho danh sách dài), không bọc thêm ScrollView */
  scroll?: boolean
}) {
  const theme = useAppTheme()
  const insets = useSafeAreaInsets()
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          accessibilityRole="button"
          accessibilityLabel="Đóng"
          onPress={close}
        />
        <View style={[styles.sheet, { backgroundColor: theme.canvas, paddingBottom: 8 + insets.bottom }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              {title}
            </Text>
            <IconButton label="Đóng" icon="close" disabled={busy} onPress={close} />
          </View>
          {scroll ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              {children}
            </ScrollView>
          ) : (
            <View style={styles.list}>{children}</View>
          )}
          <View style={[styles.footer, { borderTopColor: theme.border }]}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 12, borderTopRightRadius: 12, paddingTop: 4 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    minHeight: 52,
  },
  title: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  body: { paddingHorizontal: SCREEN_PADDING, paddingBottom: 12, gap: 12 },
  list: { flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
