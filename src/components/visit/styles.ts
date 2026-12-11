import { StyleSheet } from 'react-native'

/** Kiểu chữ và khoảng cách chung của các phần trong một buổi sau bán */
export const visitStyles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  amount: { fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  flex: { flex: 1 },
  form: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  column: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  box: { gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, padding: 12 },
})

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')
