// Phiên đăng nhập có hạn tuyệt đối (`refreshTokenExpiresAt`, 24 giờ từ lúc đăng nhập, làm mới token không kéo dài). Hết hạn thì không
// gọi làm mới nữa mà xoá token, mở màn đăng nhập. Không có giá trị (phiên cũ trước bản này) thì để backend quyết (401 khi làm mới)

/** Phiên đã hết hạn tuyệt đối chưa; giá trị trống hoặc không đọc được thì coi như chưa biết (false) */
export function sessionEnded(endsAt: string | null | undefined, now: number) {
  if (!endsAt) return false
  const end = Date.parse(endsAt)
  return Number.isFinite(end) && now >= end
}
