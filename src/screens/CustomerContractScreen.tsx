import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, StyleSheet, Text, View } from 'react-native'
import { ContractContent } from '@/components/contract/ContractContent'
import { SignSheet } from '@/components/contract/SignSheet'
import { FormField, Note, TextBox } from '@/components/form'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Callout } from '@/components/quotation/QuotationContent'
import { BackButton, Button, PageHeader, Panel, QueryState, Screen, SectionTitle, StatusText } from '@/components/ui'
import { useFinalDocument, useSigningPackage, useSigningWrite } from '@/hooks/contracts'
import type { SigningPackageView } from '@/lib/api/businessV3'
import { contractSigningService } from '@/lib/api/services'
import type { SignedFileUrl } from '@/lib/api/types'
import { contentOfReview, contentOfSigning } from '@/lib/contract/content'
import {
  blockerText,
  canSign,
  canWithdraw,
  finalDocumentText,
  paymentTermText,
  REASON_MAX,
  signingState,
} from '@/lib/contract/signing'
import { formatMoment, formatMoney } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

// Một hợp đồng của khách: đọc đủ nội dung, ký tay, theo dõi Smart Solar ký, rút chữ ký khi chưa có chữ ký của Smart Solar, trả lời
// đề nghị ký lại, mở bản PDF. Ký xong hai bên thì chỉ còn xem. Khoản 30% trả cho kỹ thuật viên tại công trình, không trả ở đây

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Đã xảy ra lỗi. Vui lòng thử lại.')

export function CustomerContractScreen() {
  const router = useRouter()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const query = useSigningPackage(id)
  const pkg = query.data
  // Gói ký lúc khách bấm ký: giữ nguyên tới khi gửi, để phát hiện nội dung đổi giữa chừng
  const [opened, setOpened] = useState<SigningPackageView | null>(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer/contracts'))} />
      <PageHeader title={pkg ? `Hợp đồng ${pkg.contractNumber}` : 'Hợp đồng'} />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {notice ? <Note tone={notice.tone}>{notice.text}</Note> : null}
      {pkg && !query.error ? (
        <>
          <Progress pkg={pkg} />
          {pkg.pendingResetRequest ? <ResetRequest pkg={pkg} /> : null}
          {pkg.state === 'SIGNED_IN_APP' ? <FinalDocument contractId={id} /> : null}
          <Signatures pkg={pkg} />
          <Payments pkg={pkg} />
          <ContractContent
            content={
              pkg.signingContent
                ? contentOfSigning(pkg.signingContent, pkg.contract.warrantySchedule)
                : contentOfReview(pkg.contract)
            }
          />
          <Note>{pkg.signingContent?.disclaimer ?? pkg.disclaimer}</Note>
          {canSign(pkg) ? (
            <Button
              label="Tôi đã đọc, ký hợp đồng"
              icon="create-outline"
              onPress={() => {
                setNotice(null)
                setOpened(pkg)
              }}
            />
          ) : null}
          {canWithdraw(pkg) ? (
            <Button
              label="Rút chữ ký"
              icon="arrow-undo-outline"
              variant="danger"
              onPress={() => {
                setNotice(null)
                setWithdrawing(true)
              }}
            />
          ) : null}
          {withdrawing ? (
            <WithdrawSheet
              pkg={pkg}
              onClose={() => setWithdrawing(false)}
              onDone={() => {
                setWithdrawing(false)
                setNotice({ tone: 'success', text: 'Đã rút chữ ký. Muốn ký lại thì đọc lại hợp đồng rồi ký mới.' })
              }}
            />
          ) : null}
        </>
      ) : null}
      {opened ? (
        <SignSheet
          pkg={opened}
          reload={async () => {
            const result = await query.refetch()
            return result.isSuccess ? result.data : null
          }}
          onClose={() => setOpened(null)}
          onChanged={() => {
            setOpened(null)
            setNotice({ tone: 'danger', text: 'Hợp đồng vừa thay đổi. Đọc lại bản mới bên dưới rồi ký.' })
          }}
          onSigned={() => {
            setOpened(null)
            setNotice({ tone: 'success', text: 'Đã nhận chữ ký của bạn. Hợp đồng ký xong khi Smart Solar ký.' })
          }}
        />
      ) : null}
    </Screen>
  )
}

function Progress({ pkg }: { pkg: SigningPackageView }) {
  const theme = useAppTheme()
  const state = signingState(pkg.state)
  return (
    <View style={styles.stack}>
      <StatusText tone={state.tone}>{state.label}</StatusText>
      {pkg.state === 'AWAITING_CUSTOMER_SIGNATURE' ? (
        <Text style={[styles.body, { color: theme.text }]}>Đọc hết hợp đồng bên dưới, nút ký nằm ở cuối.</Text>
      ) : null}
      {pkg.state === 'NOT_READY'
        ? pkg.blockers.map((code) => (
            <Text key={code} style={[styles.body, { color: theme.text }]}>
              {blockerText(code)}
            </Text>
          ))
        : null}
    </View>
  )
}

function ResetRequest({ pkg }: { pkg: SigningPackageView }) {
  const theme = useAppTheme()
  const request = pkg.pendingResetRequest!
  const [error, setError] = useState<string | null>(null)
  const answer = useSigningWrite(pkg.contractId, (confirm: boolean) =>
    contractSigningService.answerReset(pkg.contractId, confirm, request.signingSession, request.requestId),
  )
  async function send(confirm: boolean) {
    if (answer.isPending) return
    setError(null)
    try {
      await answer.mutateAsync(confirm)
    } catch (e) {
      setError(messageOf(e))
    }
  }
  return (
    <Callout tone="danger" title="Smart Solar đề nghị ký lại">
      <Text style={[styles.body, { color: theme.text }]}>{request.reason}</Text>
      <Text style={[styles.meta, { color: theme.textMuted }]}>Gửi lúc {formatMoment(request.requestedAt)}</Text>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Button
            label="Không đồng ý"
            variant="secondary"
            loading={answer.isPending && answer.variables === false}
            disabled={answer.isPending}
            onPress={() => void send(false)}
          />
        </View>
        <View style={styles.flex}>
          <Button
            label="Đồng ý ký lại"
            loading={answer.isPending && answer.variables === true}
            disabled={answer.isPending}
            onPress={() =>
              Alert.alert('Đồng ý ký lại?', 'Chữ ký hiện tại hết hiệu lực. Bạn đọc lại hợp đồng rồi ký mới.', [
                { text: 'Đóng', style: 'cancel' },
                { text: 'Đồng ý', onPress: () => void send(true) },
              ])
            }
          />
        </View>
      </View>
      {error ? <Note tone="danger">{error}</Note> : null}
    </Callout>
  )
}

/** Mở tệp bằng link ngắn hạn xin ngay lúc bấm; link không được giữ lại */
function OpenFileButton({ label, getUrl }: { label: string; getUrl: () => Promise<SignedFileUrl> }) {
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

function FinalDocument({ contractId }: { contractId: string }) {
  const doc = useFinalDocument(contractId, true)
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
          <OpenFileButton
            label="Xem bản PDF"
            getUrl={() => contractSigningService.finalDocumentUrl(contractId, 'inline')}
          />
          <OpenFileButton
            label="Tải bản PDF"
            getUrl={() => contractSigningService.finalDocumentUrl(contractId, 'attachment')}
          />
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

function Signatures({ pkg }: { pkg: SigningPackageView }) {
  const theme = useAppTheme()
  if (pkg.signatures.length === 0) return null
  return (
    <Panel>
      <SectionTitle detail="Chữ ký tay trong app, không phải chữ ký số được chứng thực">Chữ ký</SectionTitle>
      {pkg.signatures.map((s) => (
        <View key={s.signatureId} style={styles.signature}>
          <Text style={[styles.body, { color: theme.text }]}>
            {s.party === 'COMPANY' ? `Smart Solar${s.signatoryTitle ? `, ${s.signatoryTitle}` : ''}` : 'Bạn'} ký lúc{' '}
            {formatMoment(s.signedAt)}
          </Text>
          {s.status === 'VALID' ? null : (
            <Text style={[styles.meta, { color: theme.textMuted }]}>
              Hết hiệu lực lúc {formatMoment(s.withdrawnAt)}
              {s.withdrawalReason ? `: ${s.withdrawalReason}` : ''}
            </Text>
          )}
          <OpenFileButton
            label="Xem chữ ký"
            getUrl={() => contractSigningService.signatureUrl(pkg.contractId, s.signatureId)}
          />
        </View>
      ))}
    </Panel>
  )
}

function Payments({ pkg }: { pkg: SigningPackageView }) {
  const theme = useAppTheme()
  if (pkg.contract.paymentTerms.length === 0) return null
  return (
    <Panel>
      <SectionTitle>Tình trạng thanh toán</SectionTitle>
      {pkg.contract.paymentTerms.map((term) => (
        <Text key={term.sequence} style={[styles.body, { color: theme.text }]}>
          {term.kind === 'DEPOSIT' ? 'Khoản 30%' : term.kind === 'BALANCE' ? 'Khoản 70%' : `Khoản ${term.sequence}`}:{' '}
          {formatMoney(term.amount)}, {paymentTermText(term)}
        </Text>
      ))}
    </Panel>
  )
}

function WithdrawSheet({ pkg, onClose, onDone }: { pkg: SigningPackageView; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const withdraw = useSigningWrite(pkg.contractId, (text: string) =>
    contractSigningService.withdraw(pkg.contractId, text, pkg.signingSession),
  )
  async function send() {
    if (withdraw.isPending) return
    if (!reason.trim()) return setError('Ghi lý do rút chữ ký.')
    setError(null)
    try {
      await withdraw.mutateAsync(reason.trim())
      onDone()
    } catch (e) {
      setError(messageOf(e))
    }
  }
  return (
    <BottomSheet
      visible
      title="Rút chữ ký?"
      busy={withdraw.isPending}
      onClose={onClose}
      footer={
        <View style={styles.flex}>
          <Button label="Rút chữ ký" variant="danger" loading={withdraw.isPending} onPress={() => void send()} />
        </View>
      }
    >
      <Note>Chỉ rút được khi Smart Solar chưa ký. Rút xong, bạn đọc lại hợp đồng rồi ký mới, hoặc ký bản giấy.</Note>
      <FormField label="Lý do" required error={error ?? undefined}>
        <TextBox
          label="Lý do rút chữ ký"
          value={reason}
          multiline
          maxLength={REASON_MAX}
          invalid={Boolean(error)}
          editable={!withdraw.isPending}
          onChangeText={setReason}
        />
      </FormField>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 6 },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  signature: { gap: 6, alignItems: 'flex-start' },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
})
