import AsyncStorage from '@react-native-async-storage/async-storage'
import { parseSerialDraft, serialDraftKey, type SerialDraft } from '@/lib/serials'

// Nháp ghi serial của một công trình trong AsyncStorage (một nháp mỗi công trình): danh sách 500 serial gõ ở công trình không mất
// khi mất mạng, đóng hộp nhập hay tắt app, và biết lô đã bỏ mà serial chưa ghi được. Không chứa token hay dữ liệu nhạy cảm

export async function loadSerialDraft(projectId: string): Promise<SerialDraft | null> {
  try {
    const draft = parseSerialDraft(await AsyncStorage.getItem(serialDraftKey(projectId)))
    return draft?.projectId === projectId ? draft : null
  } catch {
    return null
  }
}

export async function saveSerialDraft(draft: SerialDraft) {
  try {
    await AsyncStorage.setItem(serialDraftKey(draft.projectId), JSON.stringify(draft))
  } catch {
    // Máy đầy bộ nhớ: bỏ qua, chữ vẫn còn trên màn
  }
}

export async function clearSerialDraft(projectId: string) {
  try {
    await AsyncStorage.removeItem(serialDraftKey(projectId))
  } catch {
    // Bỏ qua
  }
}
