import { HttpTransportType, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { useQueryClient } from '@tanstack/react-query'
import { jwtDecode } from 'jwt-decode'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { API_URL, restoreSessionTokens } from '@/lib/api/client'
import { getAccessToken } from '@/lib/auth/tokenStorage'
import {
  createEventDeduper,
  parseRealtimeEnvelope,
  REALTIME_METHOD,
  realtimeHubUrl,
  reconnectDelayMs,
  shouldRefetch,
  tokenExpiring,
} from '@/lib/realtime'

// Kết nối realtime khi đã đăng nhập bằng vai trò của app (khách, kỹ thuật viên). Tín hiệu chỉ để tải lại: mỗi tín hiệu mới (bỏ trùng theo
// `eventId`) và mỗi lần kết nối lại thì tải lại các truy vấn của vai trò đang hiện trên màn, truy vấn khác tải khi mở lại. Token lấy
// mỗi lần kết nối (backend đóng kết nối khi token hết hạn; kết nối lại thì dùng token mới). Không ghi log của SignalR để token, đường
// dẫn có token không lọt vào log. Backend tắt realtime (404) thì thử lại thưa dần, app vẫn chạy như cũ bằng tải lại thông thường

const HUB_URL = realtimeHubUrl(API_URL, process.env.EXPO_PUBLIC_REALTIME_URL)
/** Gom các tín hiệu tới cùng lúc thành một lần tải lại */
const COALESCE_MS = 300
/** Số lần SignalR tự kết nối lại trước khi giao cho vòng thử lại của app */
const AUTO_RETRIES = 4

async function freshToken(): Promise<string> {
  const token = getAccessToken()
  let exp: number | undefined
  try {
    exp = token ? jwtDecode<{ exp?: number }>(token).exp : undefined
  } catch {
    exp = undefined
  }
  if (token && !tokenExpiring(exp, Date.now())) return token
  try {
    return await restoreSessionTokens()
  } catch {
    return getAccessToken() ?? ''
  }
}

export function useRealtime(userId: string | null, role: string | null) {
  const client = useQueryClient()

  useEffect(() => {
    if (!userId || !role) return
    let disposed = false
    let attempt = 0
    let connectedOnce = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let flushTimer: ReturnType<typeof setTimeout> | null = null
    let pending: 'all' | 'read' | null = null
    const isNew = createEventDeduper()

    const refetch = (kind: 'all' | 'read') => {
      pending = pending === 'all' || kind === 'all' ? 'all' : 'read'
      if (flushTimer) return
      flushTimer = setTimeout(() => {
        flushTimer = null
        const marker = pending === 'read' ? { eventType: 'NotificationRead' } : null
        pending = null
        void client.invalidateQueries({ predicate: (query) => shouldRefetch(query.queryKey, role, marker) })
      }, COALESCE_MS)
    }

    const connection = new HubConnectionBuilder()
      .withUrl(HUB_URL, {
        accessTokenFactory: freshToken,
        transport: HttpTransportType.WebSockets | HttpTransportType.LongPolling,
      })
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (context) =>
          context.previousRetryCount < AUTO_RETRIES ? reconnectDelayMs(context.previousRetryCount) : null,
      })
      .configureLogging(LogLevel.None)
      .build()

    connection.on(REALTIME_METHOD, (raw: unknown) => {
      const envelope = parseRealtimeEnvelope(raw)
      if (!envelope || !isNew(envelope.eventId)) return
      refetch(envelope.eventType === 'NotificationRead' ? 'read' : 'all')
    })
    // Mất kết nối thì có thể đã lỡ tín hiệu: tải lại khi nối lại được
    connection.onreconnected(() => {
      attempt = 0
      refetch('all')
    })
    connection.onclose(() => schedule())

    async function start() {
      retryTimer = null
      if (disposed || connection.state !== HubConnectionState.Disconnected) return
      // Đang ở nền thì chờ app mở lại mới nối
      if (AppState.currentState !== 'active') return
      try {
        await connection.start()
        attempt = 0
        if (connectedOnce) refetch('all')
        connectedOnce = true
      } catch {
        schedule()
      }
    }

    function schedule() {
      if (disposed || retryTimer) return
      retryTimer = setTimeout(() => void start(), reconnectDelayMs(attempt++))
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || disposed) return
      attempt = 0
      if (retryTimer) clearTimeout(retryTimer)
      retryTimer = null
      void start()
    })

    void start()
    return () => {
      disposed = true
      subscription.remove()
      if (retryTimer) clearTimeout(retryTimer)
      if (flushTimer) clearTimeout(flushTimer)
      void connection.stop().catch(() => undefined)
    }
  }, [client, userId, role])
}
