import { Stack, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { interruptedPickerTarget } from '@/lib/onsiteSurvey/pickers'

export default function TechLayout() {
  const router = useRouter()

  // Android tắt app trong lúc kỹ thuật viên đang chụp ảnh khảo sát: mở lại thẳng màn khảo sát đó để lấy lại ảnh vừa chụp
  useEffect(() => {
    let alive = true
    void interruptedPickerTarget().then((target) => {
      if (alive && target) router.push({ pathname: '/tech/job/[id]/survey', params: { id: target.appointmentId } })
    })
    return () => {
      alive = false
    }
  }, [router])

  return <Stack screenOptions={{ headerShown: false }} />
}
