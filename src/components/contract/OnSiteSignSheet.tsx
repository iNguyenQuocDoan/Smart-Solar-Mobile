import Ionicons from '@expo/vector-icons/Ionicons'
import { useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { ContractContent } from '@/components/contract/ContractContent'
import { SignaturePad, type SignaturePadHandle } from '@/components/contract/SignaturePad'
import { FormField, Note, TextBox } from '@/components/form'
import { Button, IconButton, KeyValue, SCREEN_PADDING } from '@/components/ui'
import { useTechSigningWrite } from '@/hooks/contracts'
import type { OnSiteAuthorizationView, OnSiteSessionView, SigningPackageView } from '@/lib/api/businessV3'
import { ApiError, isNetworkError } from '@/lib/api/client'
import { putToStorage } from '@/lib/api/files'
import { techSigningService } from '@/lib/api/services'
import { contentOfReview, contentOfSigning } from '@/lib/contract/content'
import {
  base64Bytes,
  canSign,
  codeInput,
  customerSigned,
  deliveryText,
  hasSignature,
  isSigningCode,
  onSiteSignBody,
  sameDocument,
  secondsUntil,
  type OnSiteUpload,
  type Point,
} from '@/lib/contract/signing'
import { formatTime } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Khách ký tại công trình trên máy kỹ thuật viên. Máy chủ gửi mã 6 số vào tài khoản của khách (thông báo trong app, email nếu đã xác
// minh); khách đọc mã, mã đúng thì có quyền ký dùng một lần, ngắn hạn, gắn với đúng bản hợp đồng đang mở. Khách đọc hết hợp đồng,
// tự đánh dấu đồng ý rồi ký; chữ ký được ghi là của khách. Quyền ký và nét ký chỉ nằm trong bộ nhớ, mất khi đóng hộp này

const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024
const FILE_NAME = 'chu-ky.png'
/** Mã hết hạn, sai quá số lần, phiên đã đóng hay quyền ký hết hạn: gửi mã mới từ đầu */
const RESTART_CODES = new Set([
  'CONTRACT_ONSITE_SIGNING_SESSION_NOT_FOUND',
  'CONTRACT_ONSITE_SIGNING_CODE_EXPIRED',
  'CONTRACT_ONSITE_SIGNING_LOCKED',
  'CONTRACT_ONSITE_SIGNING_SESSION_CLOSED',
  'CONTRACT_ONSITE_SIGNING_AUTHORIZATION_INVALID',
])

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

const remainingOf = (e: ApiError) => {
  const value = (e.details as { remainingAttempts?: unknown } | null)?.remainingAttempts
  return typeof value === 'number' ? value : null
}

export function OnSiteSignSheet({
  pkg,
  reload,
  onClose,
  onChanged,
  onSigned,
}: {
  /** Bản đang mở cho khách đọc; giữ nguyên tới khi gửi để phát hiện nội dung đổi giữa chừng */
  pkg: SigningPackageView
  /** Gói mới nhất; null khi không tải được */
  reload: () => Promise<SigningPackageView | null>
  onClose: () => void
  onChanged: () => void
  onSigned: () => void
}) {
  const theme = useAppTheme()
  const pad = useRef<SignaturePadHandle>(null)
  const sending = useRef(false)
  // Ảnh đã tải lên cho đúng nét ký này, để gửi lại sau lỗi mạng mà không tải thêm ảnh
  const uploaded = useRef<{ strokes: Point[][]; upload: OnSiteUpload } | null>(null)
  const [session, setSession] = useState<OnSiteSessionView | null>(null)
  const [authorization, setAuthorization] = useState<OnSiteAuthorizationView | null>(null)
  const [code, setCode] = useState('')
  const [strokes, setStrokes] = useState<Point[][]>([])
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = useNow(session !== null && authorization === null)
  const sign = useTechSigningWrite(pkg.contractId, (body: ReturnType<typeof onSiteSignBody>) =>
    techSigningService.signOnSite(pkg.contractId, session!.sessionId, body),
  )
  const content = pkg.signingContent
    ? contentOfSigning(pkg.signingContent, pkg.contract.warrantySchedule)
    : contentOfReview(pkg.contract)

  /** Đóng hộp: phiên còn mở thì đóng luôn trên máy chủ để mã, quyền ký không dùng được nữa */
  function leave(then: () => void) {
    if (session && session.status !== 'COMPLETED')
      void techSigningService.cancelOnSite(pkg.contractId, session.sessionId).catch(() => undefined)
    then()
  }

  function restart(message: string) {
    setSession(null)
    setAuthorization(null)
    setCode('')
    uploaded.current = null
    setError(message)
  }

  async function run(task: () => Promise<void>) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await task()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONTRACT_SIGNING_DOCUMENT_CHANGED') return leave(onChanged)
      if (e instanceof ApiError && e.code === 'CONTRACT_SIGNING_ALREADY_SIGNED') {
        const latest = await reload()
        return latest && customerSigned(latest) ? onSigned() : leave(onChanged)
      }
      if (e instanceof ApiError && e.code && RESTART_CODES.has(e.code)) return restart(e.message)
      if (e instanceof ApiError && e.code === 'CONTRACT_ONSITE_SIGNING_CODE_INVALID') {
        const remaining = remainingOf(e)
        setCode('')
        return setError(remaining === null ? e.message : `${e.message} Còn ${remaining} lần nhập.`)
      }
      setError(e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  /** Kiểm lại bản đang mở trước mỗi bước; false khi đã đóng hộp vì khách đã ký hoặc nội dung đổi */
  async function stillCurrent() {
    const latest = await reload()
    if (!latest) throw new Error('Chưa kiểm tra lại được hợp đồng. Xem mạng rồi thử lại.')
    if (customerSigned(latest)) {
      onSigned()
      return false
    }
    if (!sameDocument(latest, pkg) || !canSign(latest)) {
      leave(onChanged)
      return false
    }
    return true
  }

  const sendCode = () =>
    run(async () => {
      if (!(await stillCurrent())) return
      setSession(await techSigningService.startOnSite(pkg.contractId, pkg.documentHash!, pkg.approvedRevision!))
      setCode('')
    })

  const verify = () =>
    run(async () => {
      setAuthorization(await techSigningService.verifyOnSite(pkg.contractId, session!.sessionId, code))
    })

  async function upload(signingAuthorization: string): Promise<OnSiteUpload> {
    if (uploaded.current?.strokes === strokes) return uploaded.current.upload
    const bytes = base64Bytes(await pad.current!.toPng())
    if (bytes.byteLength > SIGNATURE_MAX_BYTES) throw new Error('Ảnh chữ ký quá lớn. Xoá rồi ký lại gọn hơn.')
    const target = await techSigningService.onSiteUploadUrl(pkg.contractId, session!.sessionId, {
      signingAuthorization,
      fileName: FILE_NAME,
      contentType: 'image/png',
      sizeBytes: bytes.byteLength,
    })
    await putToStorage(target, bytes)
    const result = {
      bucket: target.bucket,
      objectKey: target.objectKey,
      fileName: FILE_NAME,
      contentType: 'image/png',
      sizeBytes: bytes.byteLength,
    }
    uploaded.current = { strokes, upload: result }
    return result
  }

  const submit = () =>
    run(async () => {
      const signingAuthorization = authorization!.signingAuthorization
      let sent = false
      try {
        if (!(await stillCurrent())) return
        const file = await upload(signingAuthorization)
        sent = true
        await sign.mutateAsync(onSiteSignBody(pkg, signingAuthorization, file))
        onSigned()
      } catch (e) {
        // Mất mạng sau khi gửi: hỏi lại xem chữ ký đã tới chưa; gửi lại cùng quyền ký thì máy chủ không ghi hai lần
        if (sent && isNetworkError(e)) {
          const latest = await reload()
          if (latest && customerSigned(latest)) return onSigned()
          throw new Error(
            'Mất mạng lúc gửi, chưa rõ chữ ký đã tới chưa. Có mạng rồi bấm gửi lại, app kiểm tra trước khi gửi.',
          )
        }
        throw e
      }
    })

  const close = () => {
    if (!busy) leave(onClose)
  }
  const resendIn = session ? secondsUntil(session.resendAvailableAt, now) : 0
  const step = authorization ? 'sign' : session ? 'code' : 'send'

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView style={[styles.flex, { backgroundColor: theme.canvas }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              Khách hàng ký tại chỗ
            </Text>
            <IconButton label="Đóng" icon="close" disabled={busy} onPress={close} />
          </View>
          <ScrollView style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <KeyValue label="Hợp đồng" value={`${pkg.contractNumber}, bản ${pkg.approvedRevision}`} />
            {step === 'send' ? (
              <Text style={[styles.text, { color: theme.text }]}>
                Smart Solar gửi mã 6 số vào tài khoản của khách. Khách đọc mã cho bạn để xác nhận đúng người ký.
              </Text>
            ) : null}
            {step === 'code' && session ? (
              <>
                <KeyValue label="Khách hàng" value={session.customerName} />
                <Text style={[styles.text, { color: theme.text }]}>{deliveryText(session)}</Text>
                <FormField label="Mã xác nhận" hint={`Hết hạn lúc ${formatTime(session.codeExpiresAt)}`}>
                  <TextBox
                    label="Mã xác nhận 6 số"
                    value={code}
                    keyboardType="number-pad"
                    autoComplete="off"
                    textContentType="none"
                    maxLength={6}
                    editable={!busy}
                    onChangeText={(text) => setCode(codeInput(text))}
                    onSubmitEditing={() => (isSigningCode(code) ? void verify() : undefined)}
                  />
                </FormField>
              </>
            ) : null}
            {step === 'sign' && authorization ? (
              <>
                <KeyValue label="Khách hàng" value={`${authorization.customerName}, đã xác minh`} />
                <Text style={[styles.text, { color: theme.text }]}>
                  Đưa máy cho khách đọc hết hợp đồng, đánh dấu đồng ý rồi ký. Phải ký trước{' '}
                  {formatTime(authorization.expiresAt)}.
                </Text>
                <ContractContent content={content} />
                <Note>{pkg.signingContent?.disclaimer ?? pkg.disclaimer}</Note>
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
              </>
            ) : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            {step === 'sign' ? (
              <SignaturePad ref={pad} strokes={strokes} disabled={busy} onChange={setStrokes} />
            ) : null}
            {error ? <Note tone="danger">{error}</Note> : null}
            {step === 'send' ? (
              <Button
                label="Gửi mã cho khách"
                icon="paper-plane-outline"
                loading={busy}
                onPress={() => void sendCode()}
              />
            ) : null}
            {step === 'code' ? (
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Button
                    label={resendIn > 0 ? `Gửi lại (${resendIn}s)` : 'Gửi lại mã'}
                    icon="refresh"
                    variant="secondary"
                    disabled={busy || resendIn > 0}
                    onPress={() => void sendCode()}
                  />
                </View>
                <View style={styles.flex}>
                  <Button
                    label="Xác nhận mã"
                    icon="checkmark"
                    loading={busy}
                    disabled={!isSigningCode(code)}
                    onPress={() => void verify()}
                  />
                </View>
              </View>
            ) : null}
            {step === 'sign' ? (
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
                    label="Khách ký"
                    icon="checkmark"
                    loading={busy}
                    disabled={!accepted || !hasSignature(strokes)}
                    onPress={() => void submit()}
                  />
                </View>
              </View>
            ) : null}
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
  text: { fontSize: 15, lineHeight: 22 },
  consent: { flexDirection: 'row', gap: 10, minHeight: 44, alignItems: 'flex-start' },
  statement: { flex: 1, fontSize: 15, lineHeight: 22 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: SCREEN_PADDING, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
})
