import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FormField, Note, TextBox } from '@/components/form'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, IconButton, KeyValue, SCREEN_PADDING } from '@/components/ui'
import { ApiError } from '@/lib/api/errors'
import { uploadImage, type PickedImage } from '@/lib/api/files'
import type { CashReceiptRequest, InstallmentPaymentView } from '@/lib/api/types'
import { formatMoment, todayVn } from '@/lib/format'
import { submitErrorText, uploadErrorText } from '@/lib/payment/display'
import {
  collectedAtValue,
  currentReceipt,
  RECEIPT_NOTE_MAX,
  RECEIPT_NUMBER_MAX,
  receiptFormErrors,
  submitFailure,
  type ReceiptErrors,
} from '@/lib/payment/rules'
import { useAppTheme } from '@/theme/theme'

// Kỹ thuật viên chụp phiếu thu giấy sau khi nhận tiền mặt tại công trình, ghi số phiếu rồi gửi kinh doanh. Chụp / chọn xong là ảnh
// tự tải lên kho (PAYMENT_EVIDENCE) ngay, trong lúc đó vẫn gõ số phiếu được; bấm gửi chỉ gửi phiếu, và chỉ khi tệp đã VERIFIED.
// Tải lỗi thì bấm "Tải lại ảnh" (hoặc bấm gửi cũng tải lại). Tải lên được mà gửi lỗi thì lần sau chỉ gửi lại, không tải lại. Mất mạng
// giữa chừng thì đọc lại khoản trước khi cho gửi lại để không gửi hai lần. Dùng chung cho khoản hợp đồng và báo giá sửa chữa. Không báo "đã trả": khoản chỉ thành đã trả khi kinh
// doanh xác nhận. Như CashReceiptCaptureDialog.tsx của web

const PURPOSE = 'PAYMENT_EVIDENCE'

type Phase = 'idle' | 'submitting' | 'checking'

async function pickOne(source: 'camera' | 'library'): Promise<PickedImage | null> {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted)
    throw new Error(
      source === 'camera'
        ? 'Ứng dụng chưa được dùng máy ảnh. Bật quyền Máy ảnh cho Smart Solar trong Cài đặt.'
        : 'Ứng dụng chưa được xem ảnh. Bật quyền Ảnh cho Smart Solar trong Cài đặt.',
    )
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 }
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options)
  const asset = result.canceled ? null : result.assets[0]
  return asset
    ? { uri: asset.uri, mimeType: asset.mimeType, fileName: asset.fileName, width: asset.width, height: asset.height }
    : null
}

export type CashView = Pick<InstallmentPaymentView, 'paymentState' | 'current' | 'currentCashReceipt' | 'cashReceipts'>

export function CashReceiptCapture({
  view,
  facts,
  submit,
  reload,
  onClose,
  onSent,
}: {
  /** Khoản mới nhất: mã lần trả tiền mặt luôn lấy từ đây lúc gửi */
  view: CashView
  /** Thu của ai, khoản nào, bao nhiêu */
  facts: { label: string; value: string }[]
  /** Gửi phiếu thu của đúng khoản này */
  submit: (body: CashReceiptRequest) => Promise<unknown>
  /** Đọc lại khoản từ backend, trả bản mới */
  reload: () => Promise<CashView | undefined>
  onClose: () => void
  /** Gửi xong (hoặc lần gửi trước hoá ra đã tới) */
  onSent: (message: string) => void
}) {
  const theme = useAppTheme()
  const rejected = currentReceipt(view)?.status === 'REJECTED' ? currentReceipt(view) : null
  const [image, setImage] = useState<PickedImage | null>(null)
  // Tệp đã VERIFIED của đúng ảnh đang chọn: gửi lỗi thì lần sau không tải lại
  const [fileId, setFileId] = useState<string | null>(null)
  const [receiptNumber, setReceiptNumber] = useState(rejected?.receiptNumber ?? '')
  const [collectedTime, setCollectedTime] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<ReceiptErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [waitUntil, setWaitUntil] = useState(0)
  // Ảnh tự tải lên ngay khi chụp / chọn; không khoá các ô chữ
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  // Mỗi lần tải một số: chụp lại giữa chừng hay đóng hộp thì kết quả của lần cũ bị bỏ
  const uploadSeq = useRef(0)
  const inFlight = useRef(false)
  const busy = phase !== 'idle'
  const cashChosenAt = view.current?.createdAt ?? null

  useEffect(
    () => () => {
      uploadSeq.current += 1
    },
    [],
  )

  /** Tải ảnh lên, trả mã tệp đã xác minh; null khi lỗi (đã báo) hoặc ảnh đã bị thay */
  async function startUpload(target: PickedImage): Promise<string | null> {
    const seq = ++uploadSeq.current
    const current = () => seq === uploadSeq.current
    setUploading(true)
    setUploadError(null)
    try {
      const id = await uploadImage(target, PURPOSE)
      if (!current()) return null
      setFileId(id)
      return id
    } catch (e) {
      if (!current()) return null
      if (e instanceof ApiError && e.status === 429) setWaitUntil(Date.now() + (e.retryAfter ?? 60) * 1000)
      if (
        e instanceof ApiError &&
        (e.status === 422 || e.code === 'FILE_TYPE_NOT_ALLOWED' || e.code === 'FILE_TOO_LARGE')
      ) {
        uploadSeq.current += 1
        setImage(null)
        setFileId(null)
        setErrors((x) => ({ ...x, evidence: uploadErrorText(e) }))
      } else setUploadError(uploadErrorText(e))
      return null
    } finally {
      if (current()) setUploading(false)
    }
  }

  function choose(next: PickedImage | null) {
    uploadSeq.current += 1
    setImage(next)
    setFileId(null)
    setUploading(false)
    setUploadError(null)
    setErrors((e) => ({ ...e, evidence: undefined }))
    if (next) void startUpload(next)
  }

  async function pick(source: 'camera' | 'library') {
    setError(null)
    try {
      const picked = await pickOne(source)
      if (picked) choose(picked)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa mở được máy ảnh. Thử lại.')
    }
  }

  /** Lần gửi trước có thể đã tới backend (mất mạng lúc nhận trả lời): thấy phiếu đúng số đang chờ thì không gửi lần hai */
  async function alreadySent() {
    setPhase('checking')
    try {
      const fresh = await reload()
      const receipt = currentReceipt(fresh)
      if (receipt?.status === 'SUBMITTED' && receipt.receiptNumber === receiptNumber.trim()) {
        onSent('Đã gửi phiếu thu. Chờ kinh doanh xác nhận.')
        return true
      }
    } catch {
      // Đọc lại cũng lỗi: giữ câu báo, người dùng tự thử lại
    }
    return false
  }

  async function send() {
    if (inFlight.current || busy || Date.now() < waitUntil) return
    if (uploading) {
      setError('Ảnh phiếu thu đang tải lên. Chờ tải xong rồi bấm gửi.')
      return
    }
    setError(null)
    const found = receiptFormErrors(
      { receiptNumber, note, collectedTime, hasEvidence: Boolean(image) },
      { now: Date.now(), today: todayVn(), cashChosenAt },
    )
    setErrors(found)
    if (Object.keys(found).length > 0 || !image) return
    const attemptId = view.current?.paymentAttemptId
    if (!attemptId) {
      setError('Khoản này không còn chờ tiền mặt. Đã tải lại.')
      void reload()
      return
    }
    inFlight.current = true
    try {
      // Lần tải ngay sau khi chụp bị lỗi: thử tải lại một lần nữa rồi mới gửi
      const evidenceFileId = fileId ?? (await startUpload(image))
      if (!evidenceFileId) return
      setPhase('submitting')
      try {
        await submit({
          paymentAttemptId: attemptId,
          receiptNumber: receiptNumber.trim(),
          evidenceFileId,
          collectedAt: collectedAtValue(collectedTime, todayVn()),
          note: note.trim() || null,
        })
        onSent(
          rejected ? 'Đã gửi lại phiếu thu. Chờ kinh doanh xác nhận.' : 'Đã gửi phiếu thu. Chờ kinh doanh xác nhận.',
        )
      } catch (e) {
        const failure = submitFailure(e)
        const text = submitErrorText(e, failure)
        switch (failure.action) {
          case 'fields':
            setErrors(failure.fields)
            setError(text)
            break
          case 'replace-evidence':
            choose(null)
            setErrors({ evidence: text })
            break
          case 'reupload':
            setError(text)
            choose(image)
            break
          case 'reload-retry':
            setError(text)
            await reload().catch(() => undefined)
            break
          case 'reload-close':
            await reload().catch(() => undefined)
            onSent(text)
            break
          case 'ambiguous':
            setError(text)
            await alreadySent()
            break
          case 'rate-limited':
            setWaitUntil(Date.now() + failure.seconds * 1000)
            setError(text)
            break
          default:
            setError(text)
        }
      }
    } finally {
      inFlight.current = false
      setPhase('idle')
    }
  }

  const sendLabel = uploading
    ? 'Chờ tải ảnh xong'
    : phase === 'submitting'
      ? 'Đang gửi phiếu thu…'
      : phase === 'checking'
        ? 'Đang kiểm tra…'
        : rejected
          ? 'Gửi lại phiếu thu'
          : 'Gửi phiếu thu'

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose()
      }}
    >
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            {rejected ? 'Gửi lại phiếu thu' : 'Chụp phiếu thu'}
          </Text>
          <IconButton label="Đóng" icon="close" disabled={busy} onPress={onClose} />
        </View>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.facts}>
              {facts.map((f) => (
                <KeyValue key={f.label} label={f.label} value={f.value} />
              ))}
            </View>
            {rejected?.reviewReason ? (
              <Callout tone="danger" title="Kinh doanh yêu cầu bổ sung">
                {rejected.reviewReason}
              </Callout>
            ) : null}
            <Note tone="warning">Khoản này chỉ được ghi đã trả sau khi kinh doanh xác nhận phiếu thu.</Note>

            <FormField label="Ảnh phiếu thu" required error={errors.evidence}>
              {image ? (
                <Image
                  source={{ uri: image.uri }}
                  accessibilityLabel="Ảnh phiếu thu vừa chụp"
                  style={[styles.preview, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                  resizeMode="contain"
                />
              ) : null}
              {image && uploading ? (
                <View style={styles.row} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="small" color={theme.brand} />
                  <Note>Đang tải ảnh lên…</Note>
                </View>
              ) : null}
              {image && fileId && !uploading ? <Note tone="success">Ảnh đã tải lên.</Note> : null}
              {image && uploadError && !uploading ? (
                <>
                  <Note tone="danger">{uploadError}</Note>
                  <Button
                    label="Tải lại ảnh"
                    icon="refresh-outline"
                    variant="secondary"
                    compact
                    disabled={busy}
                    onPress={() => {
                      if (Date.now() >= waitUntil) void startUpload(image)
                    }}
                  />
                </>
              ) : null}
              <View style={styles.row}>
                <View style={styles.fill}>
                  <Button
                    label={image ? 'Chụp lại' : 'Chụp phiếu thu'}
                    icon="camera-outline"
                    variant={image ? 'secondary' : 'primary'}
                    disabled={busy}
                    onPress={() => void pick('camera')}
                  />
                </View>
                <View style={styles.fill}>
                  <Button
                    label="Chọn ảnh"
                    icon="images-outline"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void pick('library')}
                  />
                </View>
              </View>
            </FormField>

            <FormField label="Số phiếu thu" required error={errors.receiptNumber} hint="Số in trên phiếu thu giấy.">
              <TextBox
                label="Số phiếu thu"
                value={receiptNumber}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={RECEIPT_NUMBER_MAX}
                editable={!busy}
                invalid={Boolean(errors.receiptNumber)}
                onChangeText={(text) => {
                  setReceiptNumber(text)
                  setErrors((e) => ({ ...e, receiptNumber: undefined }))
                }}
              />
            </FormField>

            <FormField
              label="Giờ thu tiền hôm nay (không bắt buộc)"
              error={errors.collectedAt}
              hint={
                cashChosenAt
                  ? `Bỏ trống thì ghi giờ gửi. Chọn tiền mặt lúc ${formatMoment(cashChosenAt)}.`
                  : 'Bỏ trống thì ghi giờ gửi.'
              }
            >
              <TextBox
                label="Giờ thu tiền"
                value={collectedTime}
                placeholder="Ví dụ 14:30"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                editable={!busy}
                invalid={Boolean(errors.collectedAt)}
                onChangeText={(text) => {
                  setCollectedTime(text)
                  setErrors((e) => ({ ...e, collectedAt: undefined }))
                }}
              />
            </FormField>

            <FormField label="Ghi chú (không bắt buộc)" error={errors.note}>
              <TextBox
                label="Ghi chú"
                multiline
                value={note}
                maxLength={RECEIPT_NOTE_MAX}
                editable={!busy}
                onChangeText={setNote}
              />
            </FormField>

            {error ? <Note tone="danger">{error}</Note> : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            <Button label="Đóng" variant="secondary" disabled={busy} onPress={onClose} />
            <View style={styles.fill}>
              <Button
                label={sendLabel}
                icon="send-outline"
                loading={busy}
                disabled={uploading}
                onPress={() => void send()}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    paddingTop: 8,
  },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  content: { paddingHorizontal: SCREEN_PADDING, paddingTop: 8, paddingBottom: 24, gap: 16 },
  facts: { gap: 4 },
  preview: { width: '100%', height: 280, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: 8 },
  footer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 8,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
