import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { Note } from '@/components/form'
import {
  BackButton,
  Button,
  Field,
  KeyValue,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
  StatusText,
} from '@/components/ui'
import { useCancelSubscription, useMyContracts, useSubscriptions } from '@/hooks/packages'
import type { PackageSubscriptionView } from '@/lib/api/types'
import { formatMoment, formatMoney } from '@/lib/format'
import {
  benefitText,
  bundledKindLabel,
  contractNumberOf,
  coveredPanelLabel,
  formatDurationMonths,
  originText,
  packageErrorMessage,
  scopeText,
  entitlementStateMeta,
  subscriptionMeta,
  subscriptionStatusMeta,
  supportText,
  termText,
} from '@/lib/packages/display'
import {
  CANCEL_REASON_MAX,
  WARRANTY_EXTENSION_KIND,
  canCancel,
  canRenewKind,
  isSellableKind,
  mayRenew,
  pendingAttempt,
} from '@/lib/packages/rules'
import { useAppTheme } from '@/theme/theme'

// Chi tiết một gói đã mua: kỳ, quyền lợi đã chụp lúc mua, tấm pin được bảo vệ, hạn mức còn lại. Bảo vệ thiên tai và gia hạn bảo
// hành: thanh toán đơn đang chờ, huỷ đơn chưa trả tiền, gia hạn kỳ khi còn hiệu lực (màn gia hạn kiểm theo backend). Gói bảo trì
// cũ chỉ để xem. Không có API đọc riêng một kỳ nên đọc từ danh sách gói của tôi

export function SubscriptionScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const query = useSubscriptions()
  const s = query.data?.find((x) => x.subscriptionId === id)
  const back = () =>
    router.canGoBack() ? router.back() : router.replace({ pathname: '/customer/packages', params: { tab: 'mine' } })

  if (!s)
    return (
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <BackButton onPress={back} />
        <QueryState
          loading={query.isPending}
          error={query.error ? new Error(packageErrorMessage(query.error)) : null}
          onRetry={() => void query.refetch()}
        />
        {query.isSuccess ? <StateView title="Không tìm thấy gói đã mua" /> : null}
      </Screen>
    )
  return (
    <Subscription
      key={s.subscriptionId}
      s={s}
      onBack={back}
      refetch={() => void query.refetch()}
      refreshing={query.isRefetching}
    />
  )
}

function Subscription({
  s,
  onBack,
  refetch,
  refreshing,
}: {
  s: PackageSubscriptionView
  onBack: () => void
  refetch: () => void
  refreshing: boolean
}) {
  const theme = useAppTheme()
  const router = useRouter()
  const contracts = useMyContracts()
  const cancel = useCancelSubscription()
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const numbers = new Map((contracts.data ?? []).map((c) => [c.contractId, c.contractNumber]))
  const status = subscriptionMeta(s)
  // Hai loại khách mua được trên ứng dụng thao tác được; gói bảo trì cũ chỉ để xem
  const actionable = isSellableKind(s.kind)
  const warranty = s.kind === WARRANTY_EXTENSION_KIND
  const attempt = actionable ? pendingAttempt(s) : null
  const renewable = actionable && canRenewKind(s.kind) && mayRenew(s)
  const cancellable = actionable && canCancel(s)
  const term = termText(s)
  const support = supportText(s)
  const panels = s.coverageScope === 'PANEL' ? (s.coveredPanels ?? []) : []

  async function confirmCancel() {
    if (cancel.isPending) return
    const text = reason.trim()
    setError(null)
    if (!text) {
      setReasonError('Ghi lý do huỷ.')
      return
    }
    setReasonError(null)
    try {
      const result = await cancel.mutateAsync({ subscriptionId: s.subscriptionId, reason: text })
      setCancelling(false)
      setReason('')
      if (result.status === 'CANCELLED') Alert.alert('Đã huỷ đơn mua gói')
      else if (result.status === 'CANCELLATION_REQUESTED')
        Alert.alert('Đã gửi yêu cầu huỷ', 'Đơn đã được thanh toán trước lúc huỷ nên chờ quản lý xét duyệt.')
      else Alert.alert('Đã gửi yêu cầu', `Trạng thái hiện tại: ${subscriptionStatusMeta(result.status).label}.`)
    } catch (e) {
      setError(packageErrorMessage(e))
    }
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refetch}>
      <BackButton onPress={onBack} />
      <PageHeader title={s.packageName} description={bundledKindLabel(s.kind)} />
      <StatusText tone={status.tone}>{status.label}</StatusText>
      {s.entitlementState ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>Hiệu lực bảo vệ: {entitlementStateMeta(s).label}</Text>
      ) : null}
      {term ? <Text style={[styles.strong, { color: theme.text }]}>{term}</Text> : null}
      {support ? <Text style={[styles.body, { color: theme.text }]}>{support}</Text> : null}

      {attempt || renewable || (cancellable && !cancelling) ? (
        <View style={styles.actions}>
          {attempt ? (
            <Button
              label="Thanh toán"
              icon="card-outline"
              compact
              onPress={() => router.push({ pathname: '/customer/packages/payment/[id]', params: { id: attempt } })}
            />
          ) : null}
          {renewable ? (
            <Button
              label={warranty ? 'Gia hạn bảo hành mở rộng' : 'Gia hạn'}
              icon="refresh-circle-outline"
              variant="secondary"
              compact
              onPress={() =>
                router.push({ pathname: '/customer/packages/renew/[id]', params: { id: s.subscriptionId } })
              }
            />
          ) : null}
          {cancellable && !cancelling ? (
            <Button
              label="Huỷ đơn"
              icon="close-circle-outline"
              variant="danger"
              compact
              onPress={() => setCancelling(true)}
            />
          ) : null}
        </View>
      ) : null}

      {cancelling ? (
        <Panel>
          <SectionTitle>Huỷ đơn mua {s.packageName}?</SectionTitle>
          <Note>
            Đơn chưa thanh toán bị huỷ ngay cùng link PayOS của nó. Nếu link đó có gói khác thì gói đó phải mua lại. Nếu
            PayOS đã nhận tiền trước lúc huỷ, đơn được giữ là đã thanh toán và thành yêu cầu huỷ chờ quản lý duyệt.
          </Note>
          <Field
            label="Lý do"
            hint={`Bắt buộc, tối đa ${CANCEL_REASON_MAX} ký tự.`}
            value={reason}
            onChangeText={(text) => {
              setReason(text)
              if (reasonError) setReasonError(null)
            }}
            multiline
            maxLength={CANCEL_REASON_MAX}
            editable={!cancel.isPending}
            error={reasonError ?? undefined}
          />
          <View style={styles.actions}>
            <Button
              label="Giữ gói"
              variant="secondary"
              compact
              disabled={cancel.isPending}
              onPress={() => {
                setCancelling(false)
                setReasonError(null)
                setError(null)
              }}
            />
            <Button
              label="Huỷ đơn"
              icon="close-circle-outline"
              variant="danger"
              compact
              loading={cancel.isPending}
              onPress={() => void confirmCancel()}
            />
          </View>
        </Panel>
      ) : null}
      {error ? <Note tone="danger">{error}</Note> : null}
      {!actionable ? (
        <Note>Ứng dụng không bán gói bảo trì. Gói này chỉ để xem; liên hệ Smart Solar nếu cần hỗ trợ.</Note>
      ) : null}
      {warranty ? (
        <Note>
          Mỗi kỳ gia hạn bảo hành chỉ cho một tấm pin. Muốn gia hạn tấm khác thì mua đơn riêng ở Gói đang bán.
        </Note>
      ) : null}

      <Panel>
        <KeyValue label="Hợp đồng" value={contractNumberOf(numbers, s.contractId)} />
        <KeyValue label="Giá" value={formatMoney(s.price)} />
        <KeyValue label="Thời hạn" value={formatDurationMonths(s.durationMonths)} />
        <KeyValue label="Nguồn" value={originText(s)} />
        <KeyValue label="Phạm vi" value={scopeText(s)} />
        {s.paidAt ? <KeyValue label="Đã trả lúc" value={formatMoment(s.paidAt)} /> : null}
        <KeyValue label="Quyền lợi" value={benefitText(s)} />
      </Panel>

      {panels.length > 0 ? (
        <Panel>
          <SectionTitle detail={`${panels.reduce((sum, a) => sum + a.unitCount, 0)} tấm`}>
            {warranty ? 'Tấm pin được gia hạn bảo hành' : 'Tấm pin được bảo vệ'}
          </SectionTitle>
          {panels.map((a) => (
            <Text
              key={a.allocationId}
              style={[styles.body, { color: a.assetStatus === 'ACTIVE' ? theme.text : theme.textMuted }]}
            >
              {coveredPanelLabel(a)}
              {a.assetStatus !== 'ACTIVE' ? ', không còn hoạt động' : ''}
            </Text>
          ))}
        </Panel>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  body: { fontSize: 14, lineHeight: 20 },
  strong: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
})
