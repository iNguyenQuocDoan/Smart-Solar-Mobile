// Hàng đợi tải ảnh / tài liệu của biên bản khảo sát. Tải lần lượt từng tệp (backend giới hạn 20 lệnh ghi tệp mỗi phút),
// nằm ngoài màn hình để chuyển phần hay rời màn vẫn tải tiếp. Tệp tải xong thì rời hàng đợi và hiện từ biên bản trên hệ
// thống; tệp lỗi ở lại với câu báo và nút "Thử lại". Phần tải thật (thu nhỏ, kho, đăng ký, gắn) do `process` làm.
// Không import giá trị qua "@/" để chạy được bằng node --test

/** Tệp người dùng vừa chụp hay chọn */
export type UploadSource = {
  uri: string
  kind: 'image' | 'pdf'
  name: string
  /** Loại máy báo (có thể trống); loại thật đọc từ byte đầu khi tải */
  mimeType: string | null
  sizeBytes: number | null
  width: number | null
  height: number | null
}

export type UploadItem = UploadSource & {
  id: string
  appointmentId: string
  /** ROOF | ELECTRICAL | OBSTACLE | SITE | DOCUMENT */
  category: string
  /** `queued`: chờ tới lượt; `working`: đang tải; `failed`: lỗi, chờ "Thử lại" */
  status: 'queued' | 'working' | 'failed'
  /** Phần đã xong, 0 tới 1 */
  progress: number
  error: string | null
  /** Đã đăng ký nhưng hệ thống chưa xác minh xong: thử lại thì xác minh, không tải lại */
  pendingFileId: string | null
  /** Đã xác minh nhưng chưa gắn được vào biên bản: thử lại chỉ gắn */
  verifiedFileId: string | null
}

export type UploadPatch = Partial<Pick<UploadItem, 'progress' | 'pendingFileId' | 'verifiedFileId'>>

export type UploadQueue = ReturnType<typeof createUploadQueue>

let sequence = 0

export function createUploadQueue(
  process: (item: UploadItem, update: (patch: UploadPatch) => void) => Promise<void>,
  messageOf: (error: unknown) => string = (e) => (e instanceof Error ? e.message : 'Chưa tải được tệp. Thử lại.'),
) {
  let items: UploadItem[] = []
  let running = false
  const listeners = new Set<() => void>()

  function set(next: UploadItem[]) {
    items = next
    listeners.forEach((listener) => listener())
  }

  function patch(id: string, change: Partial<UploadItem>) {
    set(items.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }

  async function pump() {
    if (running) return
    running = true
    try {
      for (;;) {
        const next = items.find((item) => item.status === 'queued')
        if (!next) return
        patch(next.id, { status: 'working', error: null, progress: 0 })
        const current = items.find((item) => item.id === next.id)!
        try {
          await process(current, (change) => {
            if (items.some((item) => item.id === next.id)) patch(next.id, change)
          })
          set(items.filter((item) => item.id !== next.id))
        } catch (error) {
          if (items.some((item) => item.id === next.id)) patch(next.id, { status: 'failed', error: messageOf(error) })
        }
      }
    } finally {
      running = false
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => items,
    /** Xếp hàng các tệp vừa chọn, cùng một loại */
    add(appointmentId: string, category: string, sources: UploadSource[]) {
      if (sources.length === 0) return
      const added = sources.map<UploadItem>((source) => ({
        ...source,
        id: `upload-${Date.now()}-${++sequence}`,
        appointmentId,
        category,
        status: 'queued',
        progress: 0,
        error: null,
        pendingFileId: null,
        verifiedFileId: null,
      }))
      set([...items, ...added])
      void pump()
    },
    retry(id: string) {
      const item = items.find((i) => i.id === id)
      if (!item || item.status !== 'failed') return
      patch(id, { status: 'queued', error: null, progress: 0 })
      void pump()
    },
    /** Bỏ tệp đang chờ hoặc bị lỗi (tệp đang tải thì để tải xong) */
    discard(id: string) {
      if (items.find((i) => i.id === id)?.status === 'working') return
      set(items.filter((i) => i.id !== id))
    },
    /** Đăng xuất: bỏ hết, tệp đang tải dở không cập nhật lại nữa */
    clear() {
      set([])
    },
  }
}
