import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import {
  fileNameFor,
  fileProblem,
  notVerifiedError,
  pendingFileIdOf,
  resizeTarget,
  sniffType,
  storageFailure,
  toHex,
} from '../src/lib/files/fileRules.ts'
import { createWriteLimiter } from '../src/lib/files/writeLimiter.ts'
import { createUploadQueue } from '../src/lib/onsiteSurvey/uploadQueue.ts'

const MB = 1024 * 1024

test('loại tệp theo byte đầu, không theo đuôi', () => {
  assert.equal(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(sniffType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(sniffType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), 'application/pdf')
  const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]
  assert.equal(sniffType(new Uint8Array(webp)), 'image/webp')
  assert.equal(sniffType(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])), null)
})

test('đuôi tên khớp loại khai báo', () => {
  assert.equal(fileNameFor('mai.jpg', 'image/jpeg'), 'mai.jpg')
  assert.equal(fileNameFor('IMG_0001.HEIC', 'image/jpeg'), 'IMG_0001.HEIC.jpg')
  assert.equal(fileNameFor('ban-ve.PDF', 'application/pdf'), 'ban-ve.PDF')
  assert.equal(fileNameFor('a/b.png', 'image/png'), 'a_b.png')
  assert.equal(fileNameFor('  ', 'image/jpeg'), 'tep.jpg')
})

test('chỉ nhận ảnh, PDF, tối đa 15 MB', () => {
  assert.equal(fileProblem({ contentType: 'image/jpeg', sizeBytes: 2 * MB }), null)
  assert.equal(fileProblem({ contentType: 'application/pdf', sizeBytes: 15 * MB }), null)
  assert.match(fileProblem({ contentType: 'application/pdf', sizeBytes: 15 * MB + 1 }), /15,0 MB, tối đa 15 MB/)
  assert.match(fileProblem({ contentType: 'image/heic', sizeBytes: 10 }), /JPEG, PNG, WebP hoặc tệp PDF/)
  assert.match(fileProblem({ contentType: null, sizeBytes: 10 }), /JPEG/)
  assert.match(fileProblem({ contentType: 'image/png', sizeBytes: 0 }), /rỗng/)
})

test('thu nhỏ ảnh: cạnh dài 2000 px, ảnh nhỏ giữ nguyên', () => {
  assert.deepEqual(resizeTarget(4032, 3024), { width: 2000 })
  assert.deepEqual(resizeTarget(3024, 4032), { height: 2000 })
  assert.equal(resizeTarget(1600, 1200), null)
  assert.equal(resizeTarget(null, 1200), null)
})

test('sha256 dạng hex thường', () => {
  assert.equal(toHex(new Uint8Array([0, 15, 255]).buffer), '000fff')
})

test('lỗi kho và tệp chưa xác minh có câu tiếng Việt, giữ mã tệp để xác minh lại', () => {
  assert.match(storageFailure(403, '<Code>AccessDenied</Code> Request has expired').message, /hết hạn/)
  assert.match(storageFailure(403, 'AccessDenied').message, /quản trị/)
  const pending = notVerifiedError({ fileId: 'f1', status: 'PENDING_VERIFICATION', rejectionReason: null })
  assert.equal(pending.code, 'FILE_STORAGE_UNAVAILABLE')
  assert.equal(pendingFileIdOf(pending), 'f1')
  const rejected = notVerifiedError({
    fileId: 'f2',
    status: 'REJECTED',
    rejectionReason: 'The stored object checksum does not match the declared value.',
  })
  assert.match(rejected.message, /hỏng giữa chừng/)
  assert.equal(pendingFileIdOf(rejected), null)
  assert.equal(pendingFileIdOf(new Error('x')), null)
})

function fakeClock() {
  let t = 0
  const waits = []
  return {
    now: () => t,
    sleep: async (ms) => {
      waits.push(ms)
      t += ms
    },
    waits,
  }
}

test('giới hạn ghi tệp: tới 20 lần trong một phút thì chờ lần cũ nhất ra khỏi cửa sổ', async () => {
  const clock = fakeClock()
  const limiter = createWriteLimiter({ limit: 20, windowMs: 60_000, now: clock.now, sleep: clock.sleep })
  for (let i = 0; i < 20; i++) await limiter.run(async () => i)
  assert.deepEqual(clock.waits, [])
  await limiter.run(async () => 'thứ 21')
  assert.deepEqual(clock.waits, [60_000])
})

test('giới hạn ghi tệp: 429 thì chờ theo Retry-After rồi gửi lại', async () => {
  const clock = fakeClock()
  const limiter = createWriteLimiter({ now: clock.now, sleep: clock.sleep })
  let calls = 0
  const result = await limiter.run(async () => {
    calls++
    if (calls === 1) throw new ApiError('quá nhanh', 429, null, 12)
    return 'ok'
  })
  assert.equal(result, 'ok')
  assert.equal(calls, 2)
  assert.deepEqual(clock.waits, [12_000])
  await assert.rejects(
    limiter.run(async () => {
      throw new ApiError('hỏng', 500)
    }),
    /hỏng/,
  )
})

const source = (name) => ({
  uri: `file:///${name}`,
  kind: 'image',
  name,
  mimeType: 'image/jpeg',
  sizeBytes: 100,
  width: 10,
  height: 10,
})

test('hàng đợi tải lần lượt từng tệp, tệp xong thì rời hàng', async () => {
  let active = 0
  let maxActive = 0
  const done = []
  const queue = createUploadQueue(async (item, update) => {
    active++
    maxActive = Math.max(maxActive, active)
    update({ progress: 0.5 })
    await new Promise((resolve) => setTimeout(resolve, 5))
    done.push(item.name)
    active--
  })
  queue.add('a1', 'ROOF', [source('1.jpg'), source('2.jpg'), source('3.jpg')])
  assert.equal(queue.getSnapshot().length, 3)
  assert.equal(queue.getSnapshot()[0].status, 'working')
  assert.equal(queue.getSnapshot()[1].status, 'queued')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(done, ['1.jpg', '2.jpg', '3.jpg'])
  assert.equal(maxActive, 1)
  assert.equal(queue.getSnapshot().length, 0)
})

test('hàng đợi: tệp lỗi ở lại với câu báo, thử lại giữ mã tệp đã có', async () => {
  let attempts = 0
  const seen = []
  const queue = createUploadQueue(async (item, update) => {
    attempts++
    seen.push(item.pendingFileId)
    if (attempts === 1) {
      update({ pendingFileId: 'f9' })
      throw new Error('Hệ thống chưa kiểm tra được tệp.')
    }
  })
  queue.add('a1', 'ELECTRICAL', [source('tu-dien.jpg')])
  await new Promise((resolve) => setTimeout(resolve, 10))
  const [failed] = queue.getSnapshot()
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error, 'Hệ thống chưa kiểm tra được tệp.')
  assert.equal(failed.category, 'ELECTRICAL')
  queue.retry(failed.id)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(seen, [null, 'f9'])
  assert.equal(queue.getSnapshot().length, 0)
})

test('hàng đợi: bỏ tệp lỗi; báo thay đổi cho màn', async () => {
  let changes = 0
  const queue = createUploadQueue(async () => {
    throw new Error('mất mạng')
  })
  const stop = queue.subscribe(() => changes++)
  queue.add('a1', 'ROOF', [source('1.jpg')])
  await new Promise((resolve) => setTimeout(resolve, 10))
  const [item] = queue.getSnapshot()
  queue.discard(item.id)
  assert.equal(queue.getSnapshot().length, 0)
  assert.ok(changes >= 3)
  stop()
})
