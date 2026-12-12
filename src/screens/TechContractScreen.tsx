import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { ContractContent } from '@/components/contract/ContractContent'
import { FinalDocumentPanel } from '@/components/contract/FinalDocumentPanel'
import { OnSiteSignSheet } from '@/components/contract/OnSiteSignSheet'
import { Note } from '@/components/form'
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
import { useTechFinalDocument, useTechSigning, useTechSigningWrite } from '@/hooks/contracts'
import { keys, useTechJob } from '@/hooks/queries'
import { techJobKeys, useContract, useSignatureSets, useTechQuotations } from '@/hooks/techJob'
import type { SigningPackageView } from '@/lib/api/businessV3'
import { techSigningService } from '@/lib/api/services'
import type { ContractView, SignatureSetView } from '@/lib/api/types'
import { contentOfReview, contentOfSigning } from '@/lib/contract/content'
import {
  canSign,
  requestedText,
  signedWhere,
  techBlockerText,
  techSigningState,
  usesPaperFlow,
} from '@/lib/contract/signing'
import { formatMoment } from '@/lib/format'
import { canStartSignature, currentSignatureSet, vnDate } from '@/lib/payment/signature'
import type { Tone } from '@/lib/status'
import { useAppTheme } from '@/theme/theme'

// Bước 5 tại công trình: ký hợp đồng 30/70 sau khi quản lý duyệt kỹ thuật và khoản 30% được xác minh. Kỹ thuật viên mở đúng bản
// hợp đồng đã duyệt rồi chọn: khách ký tại chỗ trên máy này (khách xác minh bằng mã gửi vào tài khoản của khách), hoặc gửi khách
// ký sau trong app của khách. Sau đó Smart Solar ký và hệ thống tạo bản PDF. Bản giấy (đếm trang, chụp từng trang) chỉ còn cho
// hợp đồng lập trước bước duyệt kỹ thuật và bản giấy đã làm dở hoặc đã chốt, giữ nguyên bằng chứng cũ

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
  const { id } = useLocalSearchParams<{ id: string }>()
  const appointmentId = id ?? ''
  const job = useTechJob(appointmentId)
  const quotes = useTechQuotations(job.data?.surveyRequestId)
  const contractId = (quotes.data ?? []).find((q) => q.status === 'ACCEPTED' && q.contractId)?.contractId ?? null
  const contract = useContract(contractId)
  const sets = useSignatureSets(contractId)
  const signing = useTechSigning(contractId)
  const c = contract.data
  const plan = c?.paymentPlan ?? null
  const current = currentSignatureSet(sets.data, c)
  const pkg = signing.data
  const paper = usesPaperFlow(pkg, current !== null)
  const history = (sets.data ?? []).filter((s) => s.status === 'SUPERSEDED').sort((a, b) => b.version - a.version)
  const loading =
    job.isPending ||
    quotes.isPending ||
    (Boolean(contractId) && (contract.isPending || sets.isPending || signing.isPending))
  const loadError = job.error ?? quotes.error ?? (contractId ? (contract.error ?? sets.error ?? signing.error) : null)
  const status = paper
    ? current
      ? (SET_STATUSES[current.status] ?? { label: current.status, tone: 'neutral' as Tone })
      : null
    : pkg
      ? techSigningState(pkg.state)
      : null

  function refresh() {
    void job.refetch()
    void quotes.refetch()
    if (contractId) {
      void contract.refetch()
      void sets.refetch()
      void signing.refetch()
    }
  }

  return (
    <Screen refreshing={contract.isRefetching || sets.isRefetching || signing.isRefetching} onRefresh={refresh}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.heading}>
        <PageHeader title="Ký hợp đồng" description={job.data?.property.name} />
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
      ) : paper ? (
        <PaperFlow contract={c} current={current} appointmentId={appointmentId} />
      ) : pkg ? (
        <InAppSigning
          pkg={pkg}
          appointmentId={appointmentId}
          reload={async () => {
            const result = await signing.refetch()
            return result.isSuccess ? result.data : null
          }}
        />
      ) : null}

      {history.length > 0 && c ? (
        <Panel>
          <SectionTitle>Các lần chụp bản giấy trước ({history.length})</SectionTitle>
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

/** Ký trong app: khách ký tại chỗ trên máy này hoặc trong app của khách, Smart Solar ký sau, rồi bản PDF */
function InAppSigning({
  pkg,
  appointmentId,
  reload,
}: {
  pkg: SigningPackageView
  appointmentId: string
  reload: () => Promise<SigningPackageView | null>
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  // Bản đang mở cho khách ký tại chỗ: giữ nguyên tới khi gửi, để phát hiện nội dung đổi giữa chừng
  const [onSite, setOnSite] = useState<SigningPackageView | null>(null)
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const request = useTechSigningWrite(pkg.contractId, () => techSigningService.requestCustomer(pkg.contractId))
  const signatures = pkg.signatures.filter((s) => s.status === 'VALID' && s.signingSession === pkg.signingSession)
  const ready = canSign(pkg)
  const requested = requestedText(pkg.customerSignatureRequestedAt)

  async function askCustomer() {
    if (request.isPending) return
    setNotice(null)
    try {
      await request.mutateAsync(undefined)
      setNotice({
        tone: 'success',
        text: 'Đã gửi. Khách nhận thông báo và ký trong app của khách; bạn có thể rời màn này.',
      })
    } catch (e) {
      setNotice({ tone: 'danger', text: e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.' })
    }
  }

  const go = (pathname: '/tech/job/[id]/payment' | '/tech/job/[id]/review' | '/tech/job/[id]/schedule') =>
    router.push({ pathname, params: { id: appointmentId } })

  return (
    <View style={styles.stack}>
      {notice ? <Note tone={notice.tone}>{notice.text}</Note> : null}

      {pkg.state === 'NOT_READY' ? (
        <Callout tone="warning" title="Chưa ký được">
          {pkg.blockers.map((code) => (
            <Text key={code} style={[styles.body, { color: theme.text }]}>
              {techBlockerText(code)}
            </Text>
          ))}
          {pkg.blockers.includes('MANAGER_TECHNICAL_APPROVAL_NOT_CURRENT') ? (
            <Button
              label="Mở hợp đồng chờ duyệt"
              icon="document-text-outline"
              variant="secondary"
              compact
              onPress={() => go('/tech/job/[id]/review')}
            />
          ) : pkg.blockers.includes('DEPOSIT_NOT_VERIFIED') ? (
            <Button
              label="Thu 30%"
              icon="cash-outline"
              variant="secondary"
              compact
              onPress={() => go('/tech/job/[id]/payment')}
            />
          ) : null}
        </Callout>
      ) : null}

      {pkg.state === 'AWAITING_CUSTOMER_SIGNATURE' && ready ? (
        <View style={styles.stack}>
          <Button label="Khách hàng ký tại chỗ" icon="create-outline" onPress={() => setOnSite(pkg)} />
          <Button
            label="Gửi khách hàng ký sau"
            icon="paper-plane-outline"
            variant="secondary"
            loading={request.isPending}
            onPress={() => void askCustomer()}
          />
          {requested ? <Text style={[styles.meta, { color: theme.textMuted }]}>{requested}</Text> : null}
        </View>
      ) : null}

      {signatures.length > 0 ? (
        <Callout
          tone={pkg.state === 'SIGNED_IN_APP' ? 'success' : 'info'}
          title={pkg.state === 'SIGNED_IN_APP' ? 'Đã ký đủ hai bên' : 'Chờ Smart Solar ký'}
        >
          {signatures.map((s) => (
            <Text key={s.signatureId} style={[styles.body, { color: theme.text }]}>
              {s.party === 'COMPANY' ? 'Smart Solar' : 'Khách'} ký {signedWhere(s)} lúc {formatMoment(s.signedAt)}
            </Text>
          ))}
          {pkg.state === 'SIGNED_IN_APP' ? (
            <Button
              label="Xem lịch thi công"
              icon="calendar-outline"
              variant="secondary"
              compact
              onPress={() => go('/tech/job/[id]/schedule')}
            />
          ) : null}
        </Callout>
      ) : null}

      {pkg.state === 'SIGNED_IN_APP' ? <TechFinalDocument contractId={pkg.contractId} /> : null}

      <SectionTitle detail={pkg.approvedRevision ? `Bản đã duyệt ${pkg.approvedRevision}` : undefined}>
        Nội dung hợp đồng
      </SectionTitle>
      <ContractContent
        content={
          pkg.signingContent
            ? contentOfSigning(pkg.signingContent, pkg.contract.warrantySchedule)
            : contentOfReview(pkg.contract)
        }
      />
      <Note>{pkg.signingContent?.disclaimer ?? pkg.disclaimer}</Note>

      {onSite ? (
        <OnSiteSignSheet
          pkg={onSite}
          reload={reload}
          onClose={() => setOnSite(null)}
          onChanged={() => {
            setOnSite(null)
            setNotice({ tone: 'danger', text: 'Hợp đồng vừa thay đổi. Mở lại bản mới cho khách đọc rồi ký.' })
          }}
          onSigned={() => {
            setOnSite(null)
            void client.invalidateQueries({ queryKey: keys.techJob(appointmentId) })
            setNotice({ tone: 'success', text: 'Đã nhận chữ ký của khách. Hợp đồng ký xong khi Smart Solar ký.' })
          }}
        />
      ) : null}
    </View>
  )
}

function TechFinalDocument({ contractId }: { contractId: string }) {
  const doc = useTechFinalDocument(contractId, true)
  return (
    <FinalDocumentPanel
      doc={doc}
      urlOf={(disposition) => techSigningService.finalDocumentUrl(contractId, disposition)}
    />
  )
}

/** Bản giấy của hợp đồng cũ (hoặc đã làm dở, đã chốt): in, ghi số trang, chụp từng trang rồi chốt. Không phải chữ ký điện tử */
function PaperFlow({
  contract: c,
  current,
  appointmentId,
}: {
  contract: ContractView
  current: SignatureSetView | null
  appointmentId: string
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const [changingCount, setChangingCount] = useState(false)
  const plan = c.paymentPlan!
  const startable = canStartSignature(c)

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

  if (current?.status === 'FINALIZED')
    return (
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
    )
  if (!plan.depositPaid)
    return (
      <StateView
        title="Chờ nhận khoản 30%"
        description="Hợp đồng này ký bản giấy sau khi khoản 30% được xác minh: in hợp đồng cho khách ký rồi bạn chụp từng trang."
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
    )
  if (current?.status === 'UPLOADING' && !changingCount)
    return (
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
    )
  if (startable)
    return (
      <View style={styles.stack}>
        <Text style={[styles.body, { color: theme.text }]}>
          {changingCount
            ? 'Ghi lại số trang của hợp đồng giấy.'
            : 'Hợp đồng lập trước bước duyệt kỹ thuật nên ký bản giấy: in hợp đồng, đếm số trang rồi ghi vào đây để chụp từng trang.'}
        </Text>
        <SignatureStartForm
          contractId={c.contractId}
          current={current?.status === 'UPLOADING' ? current : null}
          onDone={() => setChangingCount(false)}
          onCancel={changingCount ? () => setChangingCount(false) : undefined}
        />
      </View>
    )
  return (
    <Callout tone="warning" title="Hợp đồng chưa sẵn sàng để ký">
      Hợp đồng chưa ở bước chờ ký giấy. Kéo xuống để tải lại; vẫn vậy thì báo kinh doanh.
    </Callout>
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
