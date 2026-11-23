import { ApiError } from '../api/errors.ts'

// Backend giới hạn mọi lệnh ghi tệp (xin link tải lên, đăng ký, xác minh lại) 20 lần / phút / người. Mỗi ảnh tốn ít nhất 2
// lần, nên chọn 15 ảnh một lúc là chạm giới hạn. Mọi lệnh ghi tệp đi qua đây: đủ 20 lần trong một phút thì chờ tới khi
// lần cũ nhất ra khỏi cửa sổ; backend vẫn trả 429 (vd. web cùng tài khoản cũng đang tải) thì chờ theo Retry-After rồi gửi lại

export type WriteLimiter = {
  /** Chạy một lệnh ghi tệp khi còn lượt; 429 thì chờ rồi gửi lại, tối đa `retries` lần */
  run<T>(write: () => Promise<T>, retries?: number): Promise<T>
}

export function createWriteLimiter({
  limit = 20,
  windowMs = 60_000,
  now = Date.now,
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  limit?: number
  windowMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
} = {}): WriteLimiter {
  const sent: number[] = []
  let blockedUntil = 0
  // Lần lượt từng lệnh, để hai lệnh cùng chờ không cùng lấy một lượt
  let queue: Promise<unknown> = Promise.resolve()

  async function takeSlot() {
    for (;;) {
      const t = now()
      while (sent.length && sent[0]! <= t - windowMs) sent.shift()
      const wait = Math.max(blockedUntil - t, sent.length >= limit ? sent[0]! + windowMs - t : 0)
      if (wait <= 0) {
        sent.push(t)
        return
      }
      await sleep(wait)
    }
  }

  async function run<T>(write: () => Promise<T>, retries = 2): Promise<T> {
    const slot = queue.then(takeSlot)
    queue = slot.catch(() => undefined)
    await slot
    try {
      return await write()
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 429 || retries <= 0) throw error
      blockedUntil = Math.max(blockedUntil, now() + (error.retryAfter ?? 30) * 1000)
      return run(write, retries - 1)
    }
  }

  return { run }
}
