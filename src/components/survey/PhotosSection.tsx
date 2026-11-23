import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FieldAnchor, FormField, Note, OptionRow } from '@/components/form'
import { Button } from '@/components/ui'
import { useAttachmentUrl, useRemoveSurveyFile, type SurveyUploads } from '@/hooks/techJob'
import type { OnSiteSurveyAttachmentView } from '@/lib/api/types'
import { ONSITE_SURVEY_MAX_BYTES } from '@/lib/files/fileRules'
import { formatMoment } from '@/lib/format'
import { attachmentCategoryLabel } from '@/lib/onsiteSurvey/display'
import { pickPdfs, pickPhotos, takePhoto } from '@/lib/onsiteSurvey/pickers'
import { localPreviewOf } from '@/lib/onsiteSurvey/surveyUpload'
import type { UploadItem, UploadSource } from '@/lib/onsiteSurvey/uploadQueue'
import {
  ONSITE_ATTACHMENT_CATEGORIES,
  ONSITE_SURVEY_LIMITS,
  PDF_ATTACHMENT_CATEGORIES,
} from '@/lib/onsiteSurvey/vocabulary'
import { useAppTheme } from '@/theme/theme'

// Ảnh và tài liệu của biên bản: chọn loại, chụp hoặc chọn ảnh (nhiều ảnh một lần), PDF cho loại Giấy tờ. Ảnh hiện dạng lưới
// 3 cột; ảnh đang tải hiện tiến độ ngay trên ô, ảnh lỗi có "Thử lại" riêng. Hàng đợi tải nằm ngoài màn (useSurveyUploads)
// nên vẫn nhập số đo và chuyển phần được trong lúc tải. Cần ít nhất một ảnh loại Mái trước khi hoàn thành

/** Khoá cuộn tới chỗ thêm ảnh, khi bấm "Chưa có ảnh mái" */
export const ROOF_PHOTO_ANCHOR = 'roofPhoto'

const GAP = 8
const MB = 1024 * 1024

type Tile = { kind: 'remote'; attachment: OnSiteSurveyAttachmentView } | { kind: 'local'; item: UploadItem }

/** Tệp đang chờ / đang tải / lỗi trước, rồi tới tệp đã có trên biên bản (mới thêm trước) */
function tilesOf(attachments: OnSiteSurveyAttachmentView[], items: UploadItem[], category?: string): Tile[] {
  const remote = attachments
    .filter((a) => !category || a.category === category)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
  const local = items.filter((i) => !category || i.category === category)
  return [
    ...local.map<Tile>((item) => ({ kind: 'local', item })),
    ...remote.map<Tile>((attachment) => ({ kind: 'remote', attachment })),
  ]
}

const remainingSlots = (attachments: OnSiteSurveyAttachmentView[], uploads: SurveyUploads) =>
  ONSITE_SURVEY_LIMITS.maxAttachments - attachments.length - uploads.items.length

// ---------- Thêm ảnh ----------

function usePhotoActions(appointmentId: string, uploads: SurveyUploads, remaining: number) {
  const [opening, setOpening] = useState(false)

  async function add(category: string, pick: () => Promise<UploadSource[]>) {
    if (remaining <= 0) {
      Alert.alert(
        'Đã đủ số tệp',
        `Biên bản nhận tối đa ${ONSITE_SURVEY_LIMITS.maxAttachments} ảnh và tài liệu. Xoá bớt rồi thêm.`,
      )
      return
    }
    setOpening(true)
    try {
      const picked = await pick()
      // PDF quá cỡ thì báo ngay, không xếp hàng (ảnh được thu nhỏ nên không xét ở đây)
      const tooBig = picked.filter((s) => s.kind === 'pdf' && (s.sizeBytes ?? 0) > ONSITE_SURVEY_MAX_BYTES)
      if (tooBig.length)
        Alert.alert(
          'Tệp quá lớn',
          `${tooBig.map((s) => s.name).join('\n')}\n\nMỗi tệp tối đa ${ONSITE_SURVEY_MAX_BYTES / MB} MB.`,
        )
      uploads.add(
        category,
        picked.filter((s) => !tooBig.includes(s)),
      )
    } catch (e) {
      Alert.alert('Chưa mở được', e instanceof Error ? e.message : 'Vui lòng thử lại.')
    } finally {
      setOpening(false)
    }
  }

  return {
    opening,
    capture: (category: string) =>
      add(category, async () => {
        const photo = await takePhoto({ appointmentId, category })
        return photo ? [photo] : []
      }),
    pickImages: (category: string) => add(category, () => pickPhotos({ appointmentId, category }, remaining)),
    pickPdf: (category: string) => add(category, () => pickPdfs(remaining)),
  }
}

function uploadSummary(items: UploadItem[]) {
  const waiting = items.filter((i) => i.status !== 'failed').length
  const failedItems = items.filter((i) => i.status === 'failed')
  const failed = failedItems.length
  // Câu lỗi hiện ở đây (ô ảnh nhỏ không đủ chỗ): một lỗi thì nêu luôn, nhiều lỗi khác nhau thì chỉ đếm
  const reasons = [...new Set(failedItems.map((i) => i.error).filter(Boolean))]
  const failedText = !failed
    ? null
    : reasons.length === 1
      ? `${failed} tệp chưa tải được: ${reasons[0]}`
      : `${failed} tệp chưa tải được. Bấm Thử lại trên từng ảnh, hoặc bỏ ảnh bằng nút ở góc.`
  return { waiting, failed, failedText }
}

export function PhotosSection({
  appointmentId,
  attachments,
  uploads,
  disabled,
}: {
  appointmentId: string
  attachments: OnSiteSurveyAttachmentView[]
  /** Không có khi biên bản đã hoàn thành: chỉ xem */
  uploads?: SurveyUploads
  disabled?: boolean
}) {
  const [category, setCategory] = useState<string>('ROOF')
  const roofPhotos = attachments.filter((a) => a.category === 'ROOF').length
  const items = uploads?.items ?? []
  const remaining = uploads ? remainingSlots(attachments, uploads) : 0
  const actions = usePhotoActions(appointmentId, uploads ?? NO_UPLOADS, remaining)
  const { waiting, failedText } = uploadSummary(items)
  const busy = disabled || actions.opening

  if (!uploads)
    return (
      <View style={styles.block}>
        {attachments.length === 0 ? <Note>Chưa có ảnh hay tài liệu nào.</Note> : null}
        <PhotoGrid appointmentId={appointmentId} tiles={tilesOf(attachments, [])} readOnly />
      </View>
    )

  return (
    <View style={styles.block}>
      <Note tone={roofPhotos > 0 ? 'success' : 'warning'}>
        {roofPhotos > 0 ? `Đã có ${roofPhotos} ảnh mái.` : 'Chưa có ảnh mái. Cần ít nhất một ảnh Mái để hoàn thành.'}
      </Note>
      <FieldAnchor name={ROOF_PHOTO_ANCHOR}>
        <FormField label="Loại ảnh" hint="Chọn loại trước, rồi chụp hoặc chọn ảnh.">
          <OptionRow
            options={ONSITE_ATTACHMENT_CATEGORIES}
            value={category}
            disabled={disabled}
            onChange={(value) => value && setCategory(value)}
          />
        </FormField>
      </FieldAnchor>
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button
            label="Chụp ảnh"
            icon="camera-outline"
            hint={`Chụp ảnh loại ${attachmentCategoryLabel(category)}`}
            disabled={busy}
            onPress={() => void actions.capture(category)}
          />
        </View>
        <View style={styles.action}>
          <Button
            label="Chọn từ máy"
            icon="images-outline"
            variant="secondary"
            hint={`Chọn một hoặc nhiều ảnh loại ${attachmentCategoryLabel(category)}`}
            disabled={busy}
            onPress={() => void actions.pickImages(category)}
          />
        </View>
      </View>
      {PDF_ATTACHMENT_CATEGORIES.includes(category) ? (
        <Button
          label="Chọn tệp PDF"
          icon="document-outline"
          variant="secondary"
          disabled={busy}
          onPress={() => void actions.pickPdf(category)}
        />
      ) : null}
      <Note>
        Ảnh được thu nhỏ trước khi tải. Mỗi tệp tối đa {ONSITE_SURVEY_MAX_BYTES / MB} MB, còn thêm được{' '}
        {Math.max(0, remaining)} tệp.
      </Note>
      {waiting ? <Note tone="warning">Đang tải {waiting} tệp. Vẫn nhập số đo và chuyển phần được.</Note> : null}
      {failedText ? <Note tone="danger">{failedText}</Note> : null}
      {attachments.length === 0 && items.length === 0 ? <Note>Chưa có ảnh hay tài liệu nào.</Note> : null}
      <PhotoGrid
        appointmentId={appointmentId}
        tiles={tilesOf(attachments, items)}
        uploads={uploads}
        disabled={disabled}
      />
    </View>
  )
}

const NO_UPLOADS: SurveyUploads = { items: [], add: () => undefined, retry: () => undefined, discard: () => undefined }

/** Ở phần Mái: chụp luôn ảnh loại Mái khi đang đứng trên mái, không phải sang phần Ảnh */
export function RoofPhotoCapture({
  appointmentId,
  attachments,
  uploads,
  disabled,
}: {
  appointmentId: string
  attachments: OnSiteSurveyAttachmentView[]
  uploads: SurveyUploads
  disabled?: boolean
}) {
  const theme = useAppTheme()
  const actions = usePhotoActions(appointmentId, uploads, remainingSlots(attachments, uploads))
  const roofPhotos = attachments.filter((a) => a.category === 'ROOF').length
  const roofItems = uploads.items.filter((i) => i.category === 'ROOF')
  const { waiting, failedText } = uploadSummary(roofItems)

  return (
    <View style={[styles.roof, { borderTopColor: theme.border }]}>
      <Text style={[styles.roofTitle, { color: theme.text }]}>
        Ảnh mái
        <Text style={{ color: theme.danger }}> *</Text>
      </Text>
      <Button
        label="Chụp ảnh mái"
        icon="camera-outline"
        variant="secondary"
        hint="Mở camera, ảnh được xếp vào loại Mái"
        disabled={disabled || actions.opening}
        onPress={() => void actions.capture('ROOF')}
      />
      <Note tone={roofPhotos ? 'success' : 'warning'}>
        {roofPhotos ? `Đã có ${roofPhotos} ảnh mái.` : 'Cần ít nhất một ảnh mái để hoàn thành.'}
      </Note>
      {waiting ? <Note tone="warning">Đang tải {waiting} ảnh mái.</Note> : null}
      {failedText ? <Note tone="danger">{failedText}</Note> : null}
      <PhotoGrid
        appointmentId={appointmentId}
        tiles={tilesOf(attachments, uploads.items, 'ROOF')}
        uploads={uploads}
        disabled={disabled}
      />
    </View>
  )
}

// ---------- Lưới ảnh ----------

function PhotoGrid({
  appointmentId,
  tiles,
  uploads,
  disabled,
  readOnly,
}: {
  appointmentId: string
  tiles: Tile[]
  uploads?: SurveyUploads
  disabled?: boolean
  readOnly?: boolean
}) {
  const [width, setWidth] = useState(0)
  const [viewing, setViewing] = useState<{ uri: string; label: string } | null>(null)
  const remove = useRemoveSurveyFile(appointmentId)
  const size = width > 0 ? Math.floor((width - GAP * 2) / 3) : 0

  function confirmRemove(attachment: OnSiteSurveyAttachmentView) {
    Alert.alert(
      'Xoá tệp này?',
      `${attachmentCategoryLabel(attachment.category)}, thêm lúc ${formatMoment(attachment.addedAt)}.`,
      [
        { text: 'Giữ lại', style: 'cancel' },
        {
          text: 'Xoá',
          style: 'destructive',
          onPress: () =>
            remove.mutate(attachment.attachmentId, {
              onError: (e) => Alert.alert('Chưa xoá được', e instanceof Error ? e.message : 'Vui lòng thử lại.'),
            }),
        },
      ],
    )
  }

  if (tiles.length === 0) return null
  return (
    <View style={styles.grid} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {size > 0
        ? tiles.map((tile) =>
            tile.kind === 'remote' ? (
              <RemoteTile
                key={tile.attachment.attachmentId}
                appointmentId={appointmentId}
                attachment={tile.attachment}
                size={size}
                canRemove={!readOnly && !disabled && !remove.isPending}
                onRemove={() => confirmRemove(tile.attachment)}
                onView={setViewing}
              />
            ) : (
              <LocalTile
                key={tile.item.id}
                item={tile.item}
                size={size}
                onRetry={() => uploads?.retry(tile.item.id)}
                onDiscard={() => uploads?.discard(tile.item.id)}
              />
            ),
          )
        : null}
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />
    </View>
  )
}

function TileFrame({
  size,
  label,
  children,
  corner,
}: {
  size: number
  label: string
  children: React.ReactNode
  /** Nút góc trên phải (xoá / bỏ) */
  corner?: React.ReactNode
}) {
  const theme = useAppTheme()
  return (
    <View style={{ width: size }}>
      <View style={[styles.frame, { width: size, height: size, backgroundColor: theme.surfaceMuted }]}>
        {children}
        {corner}
      </View>
      <Text style={[styles.tileLabel, { color: theme.text }]}>{label}</Text>
    </View>
  )
}

function CornerButton({
  label,
  icon,
  onPress,
}: {
  label: string
  icon: 'trash-outline' | 'close'
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.corner, pressed && styles.cornerPressed]}
    >
      <View style={styles.cornerDot}>
        <Ionicons name={icon} size={18} color="#FFFFFF" />
      </View>
    </Pressable>
  )
}

function RemoteTile({
  appointmentId,
  attachment,
  size,
  canRemove,
  onRemove,
  onView,
}: {
  appointmentId: string
  attachment: OnSiteSurveyAttachmentView
  size: number
  canRemove: boolean
  onRemove: () => void
  onView: (photo: { uri: string; label: string }) => void
}) {
  const theme = useAppTheme()
  const link = useAttachmentUrl(appointmentId, attachment.attachmentId)
  const [broken, setBroken] = useState(false)
  const label = attachmentCategoryLabel(attachment.category)
  const isPdf = link.data?.contentType === 'application/pdf'
  const preview = link.data?.url ?? localPreviewOf(attachment.fileId)

  function open() {
    if (!link.data) return void link.refetch()
    if (isPdf) void Linking.openURL(link.data.url)
    else onView({ uri: link.data.url, label })
  }

  return (
    <TileFrame
      size={size}
      label={label}
      corner={canRemove ? <CornerButton label={`Xoá ảnh ${label}`} icon="trash-outline" onPress={onRemove} /> : null}
    >
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`${isPdf ? 'Tài liệu PDF' : 'Ảnh'} ${label}, thêm lúc ${formatMoment(attachment.addedAt)}`}
        accessibilityHint={isPdf ? 'Mở tài liệu' : 'Xem ảnh to'}
        onPress={open}
        style={styles.fill}
      >
        {isPdf ? (
          <View style={styles.center}>
            <Ionicons name="document-text-outline" size={36} color={theme.textMuted} />
            <Text style={[styles.overlayText, { color: theme.textMuted }]}>PDF</Text>
          </View>
        ) : preview && !broken ? (
          <Image
            source={{ uri: preview }}
            style={styles.fill}
            resizeMode="cover"
            onError={() => {
              // Link hết hạn hoặc mất mạng: xin link mới một lần
              setBroken(true)
              void link.refetch().then(() => setBroken(false))
            }}
          />
        ) : link.isError ? (
          <View style={styles.center}>
            <Ionicons name="refresh" size={24} color={theme.textMuted} />
            <Text style={[styles.overlayText, { color: theme.textMuted }]}>Tải lại</Text>
          </View>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={theme.brand} />
          </View>
        )}
      </Pressable>
    </TileFrame>
  )
}

function LocalTile({
  item,
  size,
  onRetry,
  onDiscard,
}: {
  item: UploadItem
  size: number
  onRetry: () => void
  onDiscard: () => void
}) {
  const theme = useAppTheme()
  const label = attachmentCategoryLabel(item.category)
  const percent = Math.round(item.progress * 100)
  const failed = item.status === 'failed'
  const state = failed ? 'Chưa tải được' : item.status === 'queued' ? 'Đang chờ' : `Đang tải ${percent}%`

  return (
    <TileFrame
      size={size}
      label={label}
      corner={
        item.status !== 'working' ? <CornerButton label={`Bỏ ảnh ${label}`} icon="close" onPress={onDiscard} /> : null
      }
    >
      {item.kind === 'image' ? (
        <Image source={{ uri: item.uri }} style={styles.fill} resizeMode="cover" />
      ) : (
        <View style={styles.center}>
          <Ionicons name="document-text-outline" size={36} color={theme.textMuted} />
        </View>
      )}
      <View
        style={[styles.overlay, failed && styles.overlayFailed]}
        accessible
        accessibilityLabel={`${label}: ${state}${failed && item.error ? `. ${item.error}` : ''}`}
        accessibilityLiveRegion="polite"
      >
        {failed ? (
          <>
            <Ionicons name="alert-circle" size={22} color="#FFFFFF" />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Thử lại ảnh ${label}`}
              onPress={onRetry}
              style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
            >
              <Ionicons name="refresh" size={16} color={theme.text} />
              <Text style={[styles.retryText, { color: theme.text }]}>Thử lại</Text>
            </Pressable>
          </>
        ) : (
          <>
            {item.status === 'queued' ? (
              <Ionicons name="time-outline" size={22} color="#FFFFFF" />
            ) : (
              <ActivityIndicator color="#FFFFFF" />
            )}
            <Text style={styles.overlayText}>{item.status === 'queued' ? 'Đang chờ' : `${percent}%`}</Text>
          </>
        )}
      </View>
      {item.status === 'working' ? (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(4, percent)}%`, backgroundColor: theme.brand }]} />
        </View>
      ) : null}
    </TileFrame>
  )
}

function PhotoViewer({ photo, onClose }: { photo: { uri: string; label: string } | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={photo !== null} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.viewerBar}>
          <Text style={styles.viewerTitle}>{photo?.label}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng ảnh"
            onPress={onClose}
            style={({ pressed }) => [styles.viewerClose, pressed && styles.cornerPressed]}
          >
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
        </View>
        {photo ? <Image source={{ uri: photo.uri }} style={styles.fill} resizeMode="contain" /> : null}
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1, flexBasis: 140 },
  roof: { gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16 },
  roofTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  frame: { borderRadius: 6, overflow: 'hidden' },
  tileLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 4 },
  corner: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerPressed: { opacity: 0.6 },
  cornerDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  overlayFailed: { backgroundColor: 'rgba(120,20,20,0.72)', gap: 6 },
  overlayText: { color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  retry: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  retryPressed: { opacity: 0.8 },
  retryText: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 5,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  progressFill: { height: 5 },
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 4, minHeight: 52 },
  viewerTitle: { flex: 1, color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '700' },
  viewerClose: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
})
