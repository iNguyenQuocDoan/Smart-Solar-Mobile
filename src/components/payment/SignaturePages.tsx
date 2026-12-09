import { useQuery } from '@tanstack/react-query'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import { Button } from '@/components/ui'
import { useFinalizeSignature, usePutSignedPage } from '@/hooks/techJob'
import { ApiError } from '@/lib/api/errors'
import { uploadImage, type PickedImage } from '@/lib/api/files'
import { techContractService } from '@/lib/api/services'
import type { SignatureSetView, SignedPageView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import {
  assignToPages,
  canFinalizeSignature,
  canReplacePage,
  currentPages,
  signatureErrorMessage,
} from '@/lib/payment/signature'
import { useAppTheme } from '@/theme/theme'

// Chụp từng trang hợp đồng giấy khách đã ký (1..N), thay trang chụp chưa rõ, rồi chốt. Mỗi ảnh tải lên kho (SIGNED_CONTRACT_PAGE)
// rồi gắn vào đúng số trang; các ảnh tải lần lượt để không vượt giới hạn số lần, ảnh lỗi giữ lại để thử lại (đã tải lên thì chỉ
// gắn lại, không tải lại). Như UploadingSet trong SignatureSetPanel.tsx của web

const PURPOSE = 'SIGNED_CONTRACT_PAGE'
/** Ảnh trang ký cần đọc rõ chữ: giữ chất lượng cao, không thu nhỏ (backend nhận tới 20 MB) */
const PICK_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85 }

type Job = {
  key: string
  pageNumber: number
  image: PickedImage
  status: 'queued' | 'uploading' | 'attaching' | 'failed'
  /** Tệp đã xác minh: thử lại thì chỉ gắn lại */
  fileId: string | null
  error: string | null
}

let jobSeed = 0

async function pick(source: 'camera' | 'library', multiple: boolean): Promise<PickedImage[]> {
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
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(PICK_OPTIONS)
      : await ImagePicker.launchImageLibraryAsync({
          ...PICK_OPTIONS,
          allowsMultipleSelection: multiple,
          orderedSelection: true,
          selectionLimit: multiple ? 50 : 1,
        })
  if (result.canceled) return []
  return result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType, fileName: a.fileName }))
}

/** Ảnh nhỏ của một trang đã tải; chạm để mở cỡ lớn. Link ký sẵn sống vài phút nên chỉ giữ 4 phút */
function PageThumb({ contractId, page }: { contractId: string; page: SignedPageView }) {
  const theme = useAppTheme()
  const url = useQuery({
    queryKey: ['signed-page-url', contractId, page.fileId],
    queryFn: () => techContractService.pageUrl(contractId, page.fileId),
    staleTime: 4 * 60_000,
  })
  const [broken, setBroken] = useState(false)
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={`Xem ảnh trang ${page.pageNumber}`}
      disabled={!url.data}
      onPress={() => url.data && void Linking.openURL(url.data.url)}
      style={[styles.thumb, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
    >
      {url.isError || broken ? (
        <Text style={[styles.thumbText, { color: theme.textMuted }]}>Lỗi ảnh</Text>
      ) : (
        <ActivityIndicator color={theme.brand} />
      )}
      {url.data && !broken ? (
        <Image
          source={{ uri: url.data.url }}
          style={styles.thumbImage}
          resizeMode="cover"
          onError={() => setBroken(true)}
        />
      ) : null}
    </Pressable>
  )
}

/** Các trang của một lần tải đã chốt / bị thay, chỉ xem */
export function SetPages({ contractId, set }: { contractId: string; set: SignatureSetView }) {
  const theme = useAppTheme()
  const pages = [...set.pages].sort((a, b) => a.pageNumber - b.pageNumber || a.uploadedAt.localeCompare(b.uploadedAt))
  return (
    <View style={styles.thumbGrid}>
      {pages.map((p) => (
        <View key={`${p.pageNumber}-${p.fileId}`} style={styles.thumbCell}>
          <PageThumb contractId={contractId} page={p} />
          <Text style={[styles.meta, { color: theme.text }]}>Trang {p.pageNumber}</Text>
          {p.replacedAt ? (
            <Text style={[styles.meta, { color: theme.textMuted }]}>Bị thay {formatMoment(p.replacedAt)}</Text>
          ) : null}
        </View>
      ))}
    </View>
  )
}

/** Lần tải đang chụp: danh sách trang 1..N, chụp / thay, hàng đợi tải, chốt */
export function UploadingSet({
  contractId,
  set,
  onFinalized,
}: {
  contractId: string
  set: SignatureSetView
  onFinalized: () => void
}) {
  const theme = useAppTheme()
  const put = usePutSignedPage()
  const finalize = useFinalizeSignature()
  const [jobs, setJobs] = useState<Job[]>([])
  const [error, setError] = useState<string | null>(null)
  const [extra, setExtra] = useState(0)
  const [tick, setTick] = useState(0)
  const running = useRef(false)
  const pages = currentPages(set.pages)
  const byPage = new Map(pages.map((p) => [p.pageNumber, p]))
  const editable = canReplacePage(set)
  const busy = jobs.some((j) => j.status === 'uploading' || j.status === 'attaching' || j.status === 'queued')
  const firstMissing = Array.from({ length: set.expectedPageCount }, (_, i) => i + 1).find(
    (n) => !byPage.has(n) && !jobs.some((j) => j.pageNumber === n),
  )

  const update = (key: string, patch: Partial<Job>) =>
    setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...patch } : j)))

  // Tải lần lượt từng ảnh: lệnh sau chạy khi lệnh trước xong
  useEffect(() => {
    if (running.current) return
    const next = jobs.find((j) => j.status === 'queued')
    if (!next) return
    running.current = true
    void (async () => {
      try {
        let fileId = next.fileId
        if (!fileId) {
          update(next.key, { status: 'uploading', error: null })
          fileId = await uploadImage(next.image, PURPOSE)
        }
        update(next.key, { status: 'attaching', fileId, error: null })
        await put.mutateAsync({ contractId, pageNumber: next.pageNumber, fileId })
        setJobs((list) => list.filter((j) => j.key !== next.key))
      } catch (e) {
        const message =
          e instanceof ApiError && e.status === 429
            ? `Tải quá nhanh. Chờ ${e.retryAfter ?? 60} giây rồi thử lại.`
            : signatureErrorMessage(e)
        setJobs((list) => list.map((j) => (j.key === next.key ? { ...j, status: 'failed', error: message } : j)))
      } finally {
        running.current = false
        setTick((t) => t + 1)
      }
    })()
    // `put` đổi mỗi lần dựng nhưng chỉ cần bản mới nhất lúc chạy
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, tick, contractId])

  function enqueue(images: PickedImage[], startPage?: number) {
    setError(null)
    const filled = [...pages.map((p) => p.pageNumber), ...jobs.map((j) => j.pageNumber)]
    const { assigned, extra: rest } = assignToPages(images, { expected: set.expectedPageCount, filled, startPage })
    setExtra(rest.length)
    setJobs((list) => [
      // Thay trang đang có ảnh lỗi trong hàng: bỏ ảnh cũ của trang đó
      ...list.filter((j) => !assigned.some((a) => a.pageNumber === j.pageNumber)),
      ...assigned.map(({ item, pageNumber }) => {
        jobSeed += 1
        return {
          key: `p${jobSeed}`,
          pageNumber,
          image: item,
          status: 'queued' as const,
          fileId: null,
          error: null,
        }
      }),
    ])
  }

  async function capture(pageNumber: number) {
    try {
      const images = await pick('camera', false)
      if (images.length) enqueue(images, pageNumber)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa mở được máy ảnh.')
    }
  }

  async function chooseMany() {
    try {
      const images = await pick('library', true)
      if (images.length) enqueue(images)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa mở được thư viện ảnh.')
    }
  }

  function askFinalize() {
    setError(null)
    Alert.alert(
      `Chốt ${set.expectedPageCount} trang hợp đồng giấy?`,
      'Đã kiểm tra từng trang rõ chữ, đúng thứ tự, có chữ ký của khách. Chốt xong không thay trang được nữa.\n\nHợp đồng chuyển sang đã ký, sẵn sàng thi công. Khoản 70% chỉ mở khi khách nghiệm thu.',
      [
        { text: 'Xem lại', style: 'cancel' },
        {
          text: 'Chốt',
          onPress: () =>
            void finalize
              .mutateAsync({ contractId, expectedRevision: set.revision })
              .then(onFinalized)
              .catch((e: unknown) => setError(signatureErrorMessage(e))),
        },
      ],
    )
  }

  return (
    <View style={styles.stack}>
      <Text style={[styles.body, { color: theme.text }]}>
        Đã chụp <Text style={styles.strong}>{set.uploadedPageCount}</Text>/{set.expectedPageCount} trang
        {set.missingPages.length > 0 ? `; còn thiếu trang ${set.missingPages.join(', ')}` : ''}.
      </Text>
      <Note>Chụp thẳng, đủ sáng, thấy rõ chữ và chữ ký. Chạm ảnh nhỏ để xem lại cỡ lớn.</Note>

      {editable && firstMissing ? (
        <Button label={`Chụp trang ${firstMissing}`} icon="camera-outline" onPress={() => void capture(firstMissing)} />
      ) : null}

      <View>
        {Array.from({ length: set.expectedPageCount }, (_, i) => i + 1).map((n) => {
          const page = byPage.get(n)
          const job = jobs.find((j) => j.pageNumber === n)
          return (
            <View
              key={n}
              style={[
                styles.pageRow,
                n > 1 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
              ]}
            >
              {job ? (
                <View style={[styles.thumb, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
                  <Image source={{ uri: job.image.uri }} style={styles.thumbImage} resizeMode="cover" />
                  {job.status !== 'failed' ? (
                    <View style={styles.thumbOverlay}>
                      <ActivityIndicator color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>
              ) : page ? (
                <PageThumb contractId={contractId} page={page} />
              ) : (
                <View style={[styles.thumb, styles.thumbEmpty, { borderColor: theme.border }]}>
                  <Text style={[styles.thumbText, { color: theme.textMuted }]}>{n}</Text>
                </View>
              )}
              <View style={styles.pageCopy}>
                <Text style={[styles.pageTitle, { color: theme.text }]}>Trang {n}</Text>
                {job ? (
                  <Text
                    style={[styles.meta, { color: job.status === 'failed' ? theme.danger : theme.textMuted }]}
                    accessibilityLiveRegion="polite"
                  >
                    {job.status === 'failed'
                      ? job.error
                      : job.status === 'uploading'
                        ? 'Đang tải ảnh lên…'
                        : job.status === 'attaching'
                          ? 'Đang gắn vào trang…'
                          : 'Chờ tải'}
                  </Text>
                ) : page ? (
                  <Text style={[styles.meta, { color: theme.success }]}>Chụp lúc {formatMoment(page.uploadedAt)}</Text>
                ) : (
                  <Text style={[styles.meta, styles.strong, { color: theme.warning }]}>Chưa có</Text>
                )}
                {editable ? (
                  <View style={styles.actions}>
                    {job?.status === 'failed' ? (
                      <>
                        <Button
                          label="Thử lại"
                          icon="refresh"
                          variant="secondary"
                          compact
                          onPress={() => update(job.key, { status: 'queued', error: null })}
                        />
                        <Button
                          label="Bỏ"
                          icon="close"
                          variant="quiet"
                          compact
                          onPress={() => setJobs((list) => list.filter((j) => j.key !== job.key))}
                        />
                      </>
                    ) : !job ? (
                      <Button
                        label={page ? 'Chụp lại' : 'Chụp'}
                        icon="camera-outline"
                        variant={page ? 'quiet' : 'secondary'}
                        compact
                        onPress={() => void capture(n)}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          )
        })}
      </View>

      {editable ? (
        <Button
          label="Chọn nhiều ảnh từ máy (xếp vào trang còn thiếu)"
          icon="images-outline"
          variant="secondary"
          onPress={() => void chooseMany()}
        />
      ) : null}
      {extra > 0 ? <Note>{extra} ảnh thừa so với số trang nên không được thêm.</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      <Button
        label="Chốt hợp đồng giấy"
        icon="lock-closed-outline"
        loading={finalize.isPending}
        disabled={!canFinalizeSignature(set) || jobs.length > 0}
        onPress={askFinalize}
      />
      {!canFinalizeSignature(set) ? <Note>Chụp đủ mọi trang rồi mới chốt được.</Note> : null}
      {busy ? <Note tone="warning">Đang tải ảnh. Giữ màn này mở tới khi tải xong.</Note> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '700' },
  pageRow: { flexDirection: 'row', gap: 12, paddingVertical: 10, alignItems: 'flex-start' },
  pageCopy: { flex: 1, gap: 2 },
  pageTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  thumb: {
    width: 64,
    height: 84,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbEmpty: { borderStyle: 'dashed', borderWidth: 1 },
  thumbImage: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  thumbOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  thumbGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  thumbCell: { gap: 4, width: 72 },
})
