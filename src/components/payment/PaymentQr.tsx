import createQr from 'qrcode-generator'
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { useAppTheme } from '@/theme/theme'

// Vẽ chuỗi VietQR của PayOS (`qrCode`, không phải ảnh) thành mã QR để khách quét bằng app ngân hàng trên máy kỹ thuật viên.
// Một <Path> cho mọi ô tối, lề trắng 4 ô theo chuẩn; luôn đen trên trắng kể cả giao diện tối để app ngân hàng đọc được.
// Như features/payments/PaymentQr.tsx của web

const QUIET_ZONE = 4

function qrPath(text: string) {
  const qr = createQr(0, 'M')
  qr.addData(text, 'Byte')
  qr.make()
  const count = qr.getModuleCount()
  let d = ''
  for (let row = 0; row < count; row++)
    for (let col = 0; col < count; col++)
      if (qr.isDark(row, col)) d += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`
  return { d, size: count + QUIET_ZONE * 2 }
}

export function PaymentQr({ value, label, size = 260 }: { value: string; label: string; size?: number }) {
  const theme = useAppTheme()
  const qr = useMemo(() => {
    try {
      return qrPath(value)
    } catch {
      return null
    }
  }, [value])
  if (!qr)
    return (
      <Text style={[styles.error, { color: theme.danger }]}>
        Không vẽ được mã QR. Mở trang thanh toán bằng nút bên dưới.
      </Text>
    )
  // Mỗi ô đúng một số nguyên điểm ảnh để cạnh ô sắc, app ngân hàng đọc nhanh hơn
  const px = Math.max(qr.size, Math.floor(size / qr.size) * qr.size)
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.frame}>
      <Svg width={px} height={px} viewBox={`0 0 ${qr.size} ${qr.size}`}>
        <Rect width={qr.size} height={qr.size} fill="#FFFFFF" />
        <Path d={qr.d} fill="#000000" />
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', borderRadius: 6, overflow: 'hidden' },
  error: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
})
