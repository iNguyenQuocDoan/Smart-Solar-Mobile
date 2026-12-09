import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { SetPages, UploadingSet } from '@/components/payment/SignaturePages'
import { SignatureStartForm } from '@/components/payment/SignatureStartForm'
import { Callout } from '@/components/quotation/QuotationContent'
import {
  BackButton,
  Button,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { keys, useTechJob } from '@/hooks/queries'
import { techJobKeys, useContract, useSignatureSets, useTechQuotations } from '@/hooks/techJob'
import type { SignatureSetView } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { canStartSignature, currentSignatureSet, vnDate } from '@/lib/payment/signature'
import type { Tone } from '@/lib/status'
import { useAppTheme } from '@/theme/theme'

// Bước 4 tại công trình: hợp đồng giấy 30/70. Sau khi khoản 30% được xác minh, kỹ thuật viên in hợp đồng cho khách ký, ghi số
// trang, chụp từng trang rồi chốt; chốt xong là khoá và hợp đồng sẵn sàng thi công. Không phải chữ ký điện tử. Như
// SignatureSetPanel.tsx, TechSignatureCard.tsx của web

const SET_STATUSES: Record<string, { label: string; tone: Tone }> = {
  UPLOADING: { label: 'Đang chụp các trang', tone: 'info' },
  FINALIZED: { label: 'Đã chốt', tone: 'success' },
  SUPERSEDED: { label: 'Bị thay (lịch sử)', tone: 'neutral' },
}

const setMetaText = (s: SignatureSetView) =>
  `${s.expectedPageCount} trang, lập lúc ${formatMoment(s.createdAt)}` +
  (s.finalizedAt ? `, chốt lúc ${formatMoment(s.finalizedAt)}` : '') +
  (s.signedOn ? `, ký ngày ${vnDate(s.signedOn)}` : '')

export function TechContractScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const contractId = (quotes.data ?? []).find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const contract = useContract(contractId)
  const sets = useSignatureSets(contractId)
  const [changingCount, setChangingCount] = useState(false)
  const c = contract.data
  const plan = c?.paymentPlan ?? null
  const current = currentSignatureSet(sets.data, c)
  const finalized = current?.status === 'FINALIZED'
  const startable = canStartSignature(c)
  const history = (sets.data ?? []).filter((s) => s.status === 'SUPERSEDED').sort((a, b) => b.version - a.version)
  const loading = job.isPending || quotes.isPending || (Boolean(contractId) && (contract.isPending || sets.isPending))
  const loadError = job.error ?? quotes.error ?? (contractId ? (contract.error ?? sets.error) : null)
  const status = current ? (SET_STATUSES[current.status] ?? { label: current.status, tone: 'neutral' as Tone }) : null

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) {
      void contract.refetch()
      void sets.refetch()
    }
  }

  function finalizedNow() {
    void client.invalidateQueries({ queryKey: techJobKeys.allQuotations })
    void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
    Alert.alert(
      'Đã chốt hợp đồng giấy',
      'Hợp đồng đã ký, sẵn sàng thi công. Lịch đã hẹn (nếu có) được xác nhận tự động.',
      [
        { text: 'Để sau', style: 'cancel' },
        {
          text: 'Xem lịch thi công',
          onPress: () => router.push({ pathname: '/tech/job/[id]/schedule', params: { id: appointmentId } }),
        },
      ],
    )
  }

  return (
    <Screen refreshing={contract.isRefetching || sets.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.heading}>
        <PageHeader title="Hợp đồng giấy" description={job.data?.property.name} />
        {c ? (
          <View style={styles.metaRow}>
            {status ? <StatusText tone={status.tone}>{status.label}</StatusText> : null}
            <Text style={[styles.code, { color: theme.textMuted }]}>Hợp đồng {c.contractNumber}</Text>
          </View>
        ) : null}
      </View>
      <QueryState loading={loading} error={loadError} onRetry={refresh} />

      {loading || loadError ? null : !contractId || !c ? (
        <StateView
          title="Chưa có hợp đồng 30/70"
          description="Ghi khách đồng ý báo giá trước. Hệ thống lập hợp đồng 30/70 ngay lúc đó."
          action={
            <Button
              label="Mở báo giá"
              icon="calculator-outline"
              variant="secondary"
              compact
              onPress={() => router.push({ pathname: '/tech/job/[id]/quote', params: { id: appointmentId } })}
            />
          }
        />
      ) : !plan ? (
        <Callout tone="warning" title="Hợp đồng trả 100% theo cách cũ">
          Hợp đồng này không dùng luồng ký giấy 30/70. Xử lý trên web Smart Solar.
        </Callout>
      ) : finalized && current ? (
        <View style={styles.stack}>
          <Callout
            tone="success"
            title={`Đã chốt ${current.expectedPageCount} trang lúc ${formatMoment(current.finalizedAt)}`}
          >
            Bộ trang đã khoá; hợp đồng sẵn sàng thi công. Khoản 70% mở khi khách nghiệm thu công trình.
          </Callout>
          <Text style={[styles.meta, { color: theme.textMuted }]}>{setMetaText(current)}</Text>
          <SetPages contractId={c.contractId} set={current} />
        </View>
      ) : !plan.depositPaid ? (
        <StateView
          title="Chờ nhận khoản 30%"
          description="Khách ký bản in sau khi khoản 30% được xác minh (PayOS báo đã nhận, hoặc kinh doanh xác nhận phiếu thu). Lúc đó in hợp đồng cho khách ký rồi chụp từng trang."
          action={
            <Button
              label="Thu 30%"
              icon="cash-outline"
              variant="secondary"
              compact
              onPress={() => router.push({ pathname: '/tech/job/[id]/payment', params: { id: appointmentId } })}
            />
          }
        />
      ) : current?.status === 'UPLOADING' && !changingCount ? (
        <View style={styles.stack}>
          <UploadingSet contractId={c.contractId} set={current} onFinalized={finalizedNow} />
          <Button
            label="Đổi số trang"
            icon="create-outline"
            variant="quiet"
            compact
            onPress={() => setChangingCount(true)}
          />
        </View>
      ) : startable ? (
        <View style={styles.stack}>
          <Text style={[styles.body, { color: theme.text }]}>
            {changingCount
              ? 'Ghi lại số trang của hợp đồng giấy.'
              : 'Đã nhận 30%. In hợp đồng cho khách ký, đếm số trang rồi ghi vào đây để bắt đầu chụp từng trang.'}
          </Text>
          <SignatureStartForm
            contractId={c.contractId}
            current={current?.status === 'UPLOADING' ? current : null}
            onDone={() => setChangingCount(false)}
            onCancel={changingCount ? () => setChangingCount(false) : undefined}
          />
        </View>
      ) : (
        <Callout tone="warning" title="Hợp đồng chưa sẵn sàng để ký">
          Hợp đồng chưa ở bước chờ ký giấy. Kéo xuống để tải lại; vẫn vậy thì báo kinh doanh.
        </Callout>
      )}

      {history.length > 0 && c ? (
        <Panel>
          <SectionTitle>Các lần chụp trước ({history.length})</SectionTitle>
          {history.map((s) => (
            <View key={s.signatureSetId} style={styles.history}>
              <Text style={[styles.body, styles.strong, { color: theme.text }]}>Lần {s.version}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>{setMetaText(s)}</Text>
              {s.note ? <Text style={[styles.meta, { color: theme.textMuted }]}>{s.note}</Text> : null}
              <SetPages contractId={c.contractId} set={s} />
            </View>
          ))}
        </Panel>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  code: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  stack: { gap: 12 },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  history: { gap: 6, paddingVertical: 6 },
})
