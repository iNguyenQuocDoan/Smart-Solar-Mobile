import { focusManager, MutationCache, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/realtime'
import { shouldRetryQuery } from '@/lib/api/errors'
import { markOwnAction } from '@/hooks/tabAlert'
import { isMobileRole } from '@/lib/auth/roles'
import { bindUploadQueryClient, surveyUploads } from '@/lib/onsiteSurvey/surveyUpload'
import { AppThemeProvider, useAppTheme } from '@/theme/theme'

function Routes() {
  const { status, session } = useAuth()
  const theme = useAppTheme()
  const queryClient = useQueryClient()
  const signedIn = status === 'authenticated' && session !== null
  const mobileRole = signedIn && isMobileRole(session.role)

  // Realtime chỉ cho vai trò của app; tín hiệu tới thì tải lại dữ liệu đang hiện
  useRealtime(mobileRole ? session.userId || null : null, mobileRole ? session.role : null)

  // Ảnh khảo sát tải xong (kể cả khi đã rời màn) thì cập nhật biên bản trong cache
  useEffect(() => bindUploadQueryClient(queryClient), [queryClient])

  useEffect(() => {
    if (status !== 'anonymous') return
    queryClient.clear()
    surveyUploads.clear()
  }, [queryClient, status])

  if (status === 'loading') {
    return (
      <View style={[styles.loading, { backgroundColor: theme.canvas }]}>
        <ActivityIndicator size="large" color={theme.brand} />
      </View>
    )
  }

  return (
    <>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.canvas } }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && session?.role === 'customer'}>
          <Stack.Screen name="customer" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && session?.role === 'technician'}>
          <Stack.Screen name="tech" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !mobileRole}>
          <Stack.Screen name="unsupported-role" />
        </Stack.Protected>
      </Stack>
    </>
  )
}

// Quay lại app thì các truy vấn đang hiện trên màn tự tải lại nếu đã cũ (React Native không có sự kiện focus của trình duyệt)
focusManager.setEventListener((setFocused) => {
  const sub = AppState.addEventListener('change', (state) => setFocused(state === 'active'))
  return () => sub.remove()
})

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: shouldRetryQuery } },
        // Thay đổi kéo theo thao tác của chính người dùng không báo đỏ trên tab
        mutationCache: new MutationCache({ onSettled: () => markOwnAction() }),
      }),
  )
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <Routes />
          </AuthProvider>
        </QueryClientProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({ loading: { flex: 1, alignItems: 'center', justifyContent: 'center' } })
