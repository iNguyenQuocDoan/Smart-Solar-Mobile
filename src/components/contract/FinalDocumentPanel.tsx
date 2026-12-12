import type { UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import { Linking } from 'react-native'
import { Note } from '@/components/form'
import { Button, Panel, SectionTitle, StatusText } from '@/components/ui'
import type { FinalDocumentView } from '@/lib/api/businessV3'
import type { SignedFileUrl } from '@/lib/api/types'
import { finalDocumentText } from '@/lib/contract/signing'

// Bản PDF có đủ chữ ký của khách và Smart Solar: trạng thái tạo, xem, tải. Dùng chung cho khách và kỹ thuật viên

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.')

/** Mở tệp bằng link ngắn hạn xin ngay lúc bấm; link không được giữ lại */
export function OpenFileButton({ label, getUrl }: { label: string; getUrl: () => Promise<SignedFileUrl> }) {
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function open() {
    setError(null)
    setOpening(true)
    try {
      await Linking.openURL((await getUrl()).url)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setOpening(false)
    }
  }
  return (
    <>
      <Button
        label={label}
        icon="open-outline"
        variant="secondary"
        compact
        loading={opening}
        onPress={() => void open()}
      />
      {error ? <Note tone="danger">{error}</Note> : null}
    </>
  )
}

export function FinalDocumentPanel({
  doc,
  urlOf,
}: {
  doc: UseQueryResult<FinalDocumentView>
  urlOf: (disposition: 'inline' | 'attachment') => Promise<SignedFileUrl>
}) {
  const text = finalDocumentText(doc.data ?? null)
  return (
    <Panel>
      <SectionTitle>Bản PDF có đủ chữ ký</SectionTitle>
      {doc.error ? (
        <Note tone="danger">{doc.error.message}</Note>
      ) : (
        <StatusText tone={text.tone}>{text.text}</StatusText>
      )}
      {doc.data?.status === 'GENERATED' ? (
        <>
          <OpenFileButton label="Xem bản PDF" getUrl={() => urlOf('inline')} />
          <OpenFileButton label="Tải bản PDF" getUrl={() => urlOf('attachment')} />
        </>
      ) : (
        <Button
          label="Kiểm tra lại"
          icon="refresh"
          variant="quiet"
          compact
          loading={doc.isFetching}
          onPress={() => void doc.refetch()}
        />
      )}
    </Panel>
  )
}
