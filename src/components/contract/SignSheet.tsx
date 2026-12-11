import Ionicons from '@expo/vector-icons/Ionicons'
import { useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { SignaturePad, type SignaturePadHandle } from '@/components/contract/SignaturePad'
import { Note } from '@/components/form'
import { Button, IconButton, KeyValue, SCREEN_PADDING } from '@/components/ui'
import { useSigningWrite } from '@/hooks/contracts'
import type { SigningPackageView } from '@/lib/api/businessV3'
import { isNetworkError } from '@/lib/api/client'
import { uploadBytes } from '@/lib/api/files'
import { contractSigningService } from '@/lib/api/services'
import {
  base64Bytes,
  canSign,
  customerSigned,
  hasSignature,
  sameDocument,
  signBody,
  type Point,
} from '@/lib/contract/signing'
import { formatMoney } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Khách ký tay: đọc câu đồng ý của máy chủ, tự đánh dấu, ký, gửi. Trước khi gửi luôn tải lại gói ký; nội dung đã đổi thì đóng để
// khách đọc lại. Ảnh chữ ký chỉ nằm trong bộ nhớ và mất khi đóng hộp này

const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024

export function SignSheet({
  pkg,
  reload,
  onClose,
  onChanged,
  onSigned,
}: {
  /** Bản khách vừa đọc lúc mở hộp ký */
  pkg: SigningPackageView
  /** Gói mới nhất; null khi không tải được */
  reload: () => Promise<SigningPackageView | null>
  onClose: () => void
  onChanged: () => void
  onSigned: () => void
}) {
  const theme = useAppTheme()
  const pad = useRef<SignaturePadHandle>(null)
  // Tệp đã tải lên cho đúng nét ký này, để gửi lại sau lỗi mà không tải thêm một ảnh nữa
  const uploaded = useRef<{ strokes: Point[][]; fileId: string } | null>(null)
  const sending = useRef(false)
  const [strokes, setStrokes] = useState<Point[][]>([])
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sign = useSigningWrite(pkg.contractId, (fileId: string) =>
    contractSigningService.sign(pkg.contractId, signBody(pkg, fileId)),
  )

  async function upload() {
    if (uploaded.current?.strokes === strokes) return uploaded.current.fileId
    const bytes = base64Bytes(await pad.current!.toPng())
    if (bytes.byteLength > SIGNATURE_MAX_BYTES) throw new Error('Ảnh chữ ký quá lớn. Xoá rồi ký lại gọn hơn.')
    const fileId = await uploadBytes(bytes, 'image/png', 'chu-ky.png', 'CONTRACT_SIGNATURE')
    uploaded.current = { strokes, fileId }
    return fileId
  }

  async function submit() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    let sent = false
    try {
      const latest = await reload()
      if (!latest) throw new Error('Chưa kiểm tra lại được hợp đồng. Xem mạng rồi thử lại.')
      // Lần gửi trước mất mạng nhưng đã tới nơi
      if (customerSigned(latest)) return onSigned()
      if (!sameDocument(latest, pkg) || !canSign(latest)) return onChanged()
      const fileId = await upload()
      sent = true
      await sign.mutateAsync(fileId)
      onSigned()
    } catch (e) {
      // Mất mạng sau khi gửi: hỏi lại xem chữ ký đã tới chưa, không tự gửi lần nữa
      if (sent && isNetworkError(e)) {
        const latest = await reload()
        if (latest && customerSigned(latest)) return onSigned()
        setError('Mất mạng lúc gửi, chưa rõ chữ ký đã tới chưa. Có mạng rồi bấm gửi lại, app kiểm tra trước khi gửi.')
      } else setError(e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const close = () => {
    if (!busy) onClose()
  }

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView style={[styles.flex, { backgroundColor: theme.canvas }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              Ký hợp đồng
            </Text>
            <IconButton label="Đóng" icon="close" disabled={busy} onPress={close} />
          </View>
          <ScrollView style={styles.flex} contentContainerStyle={styles.body}>
            <KeyValue label="Hợp đồng" value={`${pkg.contractNumber}, bản ${pkg.approvedRevision}`} />
            <KeyValue label="Tổng giá trị" value={formatMoney(pkg.signingContent?.totalAmount)} />
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted, disabled: busy }}
              disabled={busy}
              onPress={() => setAccepted(!accepted)}
              style={styles.consent}
            >
              <Ionicons
                name={accepted ? 'checkbox' : 'square-outline'}
                size={24}
                color={accepted ? theme.brandText : theme.textMuted}
              />
              <Text style={[styles.statement, { color: theme.text }]}>{pkg.statement.text}</Text>
            </Pressable>
            <Note>{pkg.disclaimer}</Note>
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            <SignaturePad ref={pad} strokes={strokes} disabled={busy} onChange={setStrokes} />
            {error ? <Note tone="danger">{error}</Note> : null}
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button
                  label="Xoá, ký lại"
                  icon="refresh"
                  variant="secondary"
                  disabled={busy || strokes.length === 0}
                  onPress={() => setStrokes([])}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  label="Gửi chữ ký"
                  icon="checkmark"
                  loading={busy}
                  disabled={!accepted || !hasSignature(strokes)}
                  onPress={() => void submit()}
                />
              </View>
            </View>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
  },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  body: { paddingHorizontal: SCREEN_PADDING, paddingBottom: 12, gap: 12 },
  consent: { flexDirection: 'row', gap: 10, minHeight: 44, alignItems: 'flex-start' },
  statement: { flex: 1, fontSize: 15, lineHeight: 22 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: SCREEN_PADDING, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
})
