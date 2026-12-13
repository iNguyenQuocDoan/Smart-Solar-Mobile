import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import type { AuthTokens } from '@/lib/api/types'

const refreshKey = 'smart-solar.refresh-token'
/** Hạn tuyệt đối của phiên (`refreshTokenExpiresAt`), không đổi khi làm mới token */
const sessionEndsKey = 'smart-solar.session-ends-at'
let accessToken: string | null = null

function webStorage() {
  return typeof localStorage === 'undefined' ? null : localStorage
}

export function getAccessToken() {
  return accessToken
}

export async function getRefreshToken() {
  if (Platform.OS === 'web') return webStorage()?.getItem(refreshKey) ?? null
  return SecureStore.getItemAsync(refreshKey)
}

export async function getSessionEndsAt() {
  if (Platform.OS === 'web') return webStorage()?.getItem(sessionEndsKey) ?? null
  return SecureStore.getItemAsync(sessionEndsKey)
}

export async function saveTokens(tokens: AuthTokens) {
  if (!tokens.accessToken || !tokens.refreshToken) throw new Error('Chưa đăng nhập được. Vui lòng thử lại.')
  accessToken = tokens.accessToken
  const endsAt = tokens.refreshTokenExpiresAt
  if (Platform.OS === 'web') {
    webStorage()?.setItem(refreshKey, tokens.refreshToken)
    if (endsAt) webStorage()?.setItem(sessionEndsKey, endsAt)
  } else {
    await SecureStore.setItemAsync(refreshKey, tokens.refreshToken)
    if (endsAt) await SecureStore.setItemAsync(sessionEndsKey, endsAt)
  }
}

export async function clearTokens() {
  accessToken = null
  if (Platform.OS === 'web') {
    webStorage()?.removeItem(refreshKey)
    webStorage()?.removeItem(sessionEndsKey)
  } else {
    await SecureStore.deleteItemAsync(refreshKey)
    await SecureStore.deleteItemAsync(sessionEndsKey)
  }
}
