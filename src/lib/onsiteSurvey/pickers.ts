import AsyncStorage from '@react-native-async-storage/async-storage'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Alert, Linking } from 'react-native'
import type { UploadSource } from '@/lib/onsiteSurvey/uploadQueue'

// Chụp ảnh, chọn ảnh trong máy, chọn tệp PDF cho biên bản khảo sát. Quyền camera / thư viện chỉ xin lúc bấm nút, có câu
// giải thích trước khi máy hỏi; bị từ chối thì chỉ cách bật lại trong Cài đặt.
// Android hay tắt app khi đang mở camera / trình chọn ảnh (máy yếu, thiếu bộ nhớ): trước khi mở thì ghi lại đang chụp cho
// biên bản nào, loại nào; app mở lại thì đưa về màn khảo sát đó và lấy lại ảnh vừa chụp (getPendingResultAsync)

type PermissionKind = 'camera' | 'library'

const PERMISSION_TEXT: Record<PermissionKind, { title: string; why: string; denied: string }> = {
  camera: {
    title: 'Cho phép dùng camera',
    why: 'Smart Solar cần camera để bạn chụp mái, tủ điện, vật cản ngay tại công trình. Ảnh chỉ gửi vào biên bản khảo sát này.',
    denied:
      'Smart Solar chưa được dùng camera. Mở Cài đặt, chọn Quyền rồi bật Camera để chụp ảnh khảo sát. Vẫn chọn được ảnh có sẵn trong máy.',
  },
  library: {
    title: 'Cho phép chọn ảnh trong máy',
    why: 'Smart Solar cần đọc ảnh bạn chọn để gửi vào biên bản khảo sát. Chỉ những ảnh bạn chọn được gửi đi.',
    denied:
      'Smart Solar chưa được đọc ảnh trong máy. Mở Cài đặt, chọn Quyền rồi bật Ảnh để chọn ảnh khảo sát. Vẫn chụp ảnh mới được.',
  },
}

function confirm(title: string, message: string, ok: string) {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: 'Để sau', style: 'cancel', onPress: () => resolve(false) },
        { text: ok, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )
}

/** Có quyền thì true. Chưa hỏi lần nào thì giải thích rồi để máy hỏi; bị từ chối thì đưa nút mở Cài đặt */
async function ensurePermission(kind: PermissionKind) {
  const text = PERMISSION_TEXT[kind]
  const current =
    kind === 'camera'
      ? await ImagePicker.getCameraPermissionsAsync()
      : await ImagePicker.getMediaLibraryPermissionsAsync()
  if (current.granted) return true
  if (current.canAskAgain) {
    if (!(await confirm(text.title, text.why, 'Tiếp tục'))) return false
    const asked =
      kind === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (asked.granted) return true
  }
  if (await confirm('Chưa có quyền', text.denied, 'Mở Cài đặt')) void Linking.openSettings()
  return false
}

const fromAsset = (asset: ImagePicker.ImagePickerAsset, fallbackName: string): UploadSource => ({
  uri: asset.uri,
  kind: 'image',
  name: asset.fileName || fallbackName,
  mimeType: asset.mimeType ?? null,
  sizeBytes: asset.fileSize ?? null,
  width: asset.width || null,
  height: asset.height || null,
})

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')

// ---------- App bị tắt giữa chừng ----------

const PENDING_KEY = 'onsite-survey-pending-picker'
/** Quá lâu thì coi như đã bỏ, không tự đưa về màn khảo sát */
const PENDING_MAX_AGE_MS = 30 * 60_000

/** Biên bản và loại ảnh đang chụp / chọn dở */
export type PickerTarget = { appointmentId: string; category: string }

async function remember(target: PickerTarget) {
  try {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ ...target, at: Date.now() }))
  } catch {
    // Không ghi được thì chỉ mất khả năng lấy lại ảnh khi app bị tắt
  }
}

async function forget() {
  try {
    await AsyncStorage.removeItem(PENDING_KEY)
  } catch {
    // Bỏ qua
  }
}

/** Biên bản đang chụp / chọn ảnh dở khi app bị tắt (null khi không có hoặc đã quá lâu) */
export async function interruptedPickerTarget(): Promise<PickerTarget | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY)
    const value = raw ? (JSON.parse(raw) as Partial<PickerTarget> & { at?: number }) : null
    if (typeof value?.appointmentId !== 'string' || typeof value.category !== 'string') return null
    if (typeof value.at !== 'number' || Date.now() - value.at > PENDING_MAX_AGE_MS) return null
    return { appointmentId: value.appointmentId, category: value.category }
  } catch {
    return null
  }
}

/** Ảnh chụp / chọn trước khi app bị tắt, của biên bản này. Lấy một lần rồi xoá */
export async function recoverInterruptedPhotos(
  appointmentId: string,
): Promise<{ category: string; sources: UploadSource[] } | null> {
  const target = await interruptedPickerTarget()
  if (!target || target.appointmentId !== appointmentId) return null
  await forget()
  const result = await ImagePicker.getPendingResultAsync().catch(() => null)
  if (!result || !('assets' in result) || result.canceled || !result.assets?.length) return null
  return {
    category: target.category,
    sources: result.assets.map((asset, i) => fromAsset(asset, `khao-sat-${stamp()}-${i + 1}.jpg`)),
  }
}

/** Chụp một ảnh; null khi huỷ hay chưa có quyền */
export async function takePhoto(target: PickerTarget): Promise<UploadSource | null> {
  if (!(await ensurePermission('camera'))) return null
  await remember(target)
  try {
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false })
    if (result.canceled || !result.assets[0]) return null
    return fromAsset(result.assets[0], `khao-sat-${stamp()}.jpg`)
  } finally {
    await forget()
  }
}

/** Chọn nhiều ảnh có sẵn, tối đa `limit` */
export async function pickPhotos(target: PickerTarget, limit: number): Promise<UploadSource[]> {
  if (limit <= 0 || !(await ensurePermission('library'))) return []
  await remember(target)
  try {
    return await launchLibrary(limit)
  } finally {
    await forget()
  }
}

async function launchLibrary(limit: number) {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    orderedSelection: true,
    quality: 1,
    exif: false,
  })
  if (result.canceled) return []
  return result.assets.slice(0, limit).map((asset, i) => fromAsset(asset, `khao-sat-${stamp()}-${i + 1}.jpg`))
}

/** Chọn tệp PDF (không cần quyền: máy mở trình chọn tệp của hệ thống) */
export async function pickPdfs(limit: number): Promise<UploadSource[]> {
  if (limit <= 0) return []
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    multiple: true,
    copyToCacheDirectory: true,
  })
  if (result.canceled) return []
  return result.assets.slice(0, limit).map((asset) => ({
    uri: asset.uri,
    kind: 'pdf' as const,
    name: asset.name,
    mimeType: asset.mimeType ?? 'application/pdf',
    sizeBytes: asset.size ?? null,
    width: null,
    height: null,
  }))
}
