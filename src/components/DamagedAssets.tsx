import { useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { Button, KeyValue, ListRow, Panel, QueryState, SectionTitle, StatusText } from '@/components/ui'
import { useWarranty } from '@/hooks/queries'
import type { AssetReplacementPurchaseView, InstalledAsset } from '@/lib/api/types'
import { lifecycleLabel } from '@/lib/damagedDevice'
import { dateOf, formatDate, formatMoment } from '@/lib/format'
import { assetTypeLabel } from '@/lib/installation'
import {
  hasDeviceStory,
  purchaseAppointmentStatus,
  purchaseContractStatus,
  purchaseOriginLabel,
  purchaseQuotationStatus,
  purchaseSurveyStatus,
} from '@/lib/replacementPurchase'
import { useAppTheme } from '@/theme/theme'

// Thiết bị hư và lần mua thiết bị thay thế của khách (GET …/installations/{projectId}/warranty, 9bff5a9). Tình trạng hư (kỹ thuật) tách
// khỏi vòng đời: thiết bị hư vẫn giữ serial, bảo hành, lịch sử. Thiết bị mới mua thuộc hợp đồng mới, bảo hành riêng; hợp đồng gốc không đổi.
// Chỉ mở màn khi có mã: không giả định có phiếu nhận, không mở đường dẫn rỗng

const name = (a: Pick<InstalledAsset, 'assetType' | 'manufacturer' | 'model'>) =>
  `${assetTypeLabel(a.assetType)} ${a.manufacturer} ${a.model}`

export function DamagedAssets({ projectId }: { projectId: string }) {
  const warranty = useWarranty(projectId)
  const assets = warranty.data?.assets ?? []
  const rows = assets.filter(hasDeviceStory)
  if (!warranty.error && rows.length === 0) return null
  return (
    <Panel>
      <SectionTitle detail="Thiết bị mới mua thuộc hợp đồng mới, bảo hành riêng">
        Thiết bị hư và mua thay thế
      </SectionTitle>
      <QueryState loading={false} error={warranty.error} onRetry={() => void warranty.refetch()} />
      {rows.map((a, i) => (
        <AssetStory key={a.assetId} asset={a} all={assets} last={i === rows.length - 1} />
      ))}
    </Panel>
  )
}

function AssetStory({ asset: a, all, last }: { asset: InstalledAsset; all: InstalledAsset[]; last: boolean }) {
  const theme = useAppTheme()
  const lifecycle = lifecycleLabel(a.status)
  const replacedBy = a.replacedByAssetId ? all.find((x) => x.assetId === a.replacedByAssetId) : undefined
  const muted = [styles.meta, { color: theme.textMuted }]
  return (
    <ListRow last={last} style={styles.column}>
      <View style={styles.head}>
        <Text style={[styles.name, styles.flex, { color: theme.text }]}>{name(a)}</Text>
        <StatusText tone={lifecycle.tone}>{lifecycle.label}</StatusText>
      </View>
      <Text style={muted}>Serial {a.serialNumber ?? 'không ghi'}</Text>
      {a.nonOperationalSince ? (
        <Text style={[styles.meta, { color: theme.text }]}>
          Hư từ {formatMoment(a.nonOperationalSince)}
          {a.nonOperationalReason ? `: ${a.nonOperationalReason}` : ''}
        </Text>
      ) : null}
      {a.offSiteLabel ? <Text style={muted}>{a.offSiteLabel}</Text> : null}
      {a.warrantyEndsAt ? (
        <Text style={muted}>Bảo hành của thiết bị này đến {formatDate(dateOf(a.warrantyEndsAt))}</Text>
      ) : null}
      {a.replacedByAssetId ? (
        <Text style={[styles.meta, { color: theme.text }]}>
          {replacedBy
            ? `Đã thay bằng ${name(replacedBy)}${replacedBy.serialNumber ? `, serial ${replacedBy.serialNumber}` : ''}`
            : 'Đã thay bằng thiết bị khác'}
        </Text>
      ) : null}
      {a.replacementPurchase ? <Purchase purchase={a.replacementPurchase} /> : null}
    </ListRow>
  )
}

function Purchase({ purchase: p }: { purchase: AssetReplacementPurchaseView }) {
  const theme = useAppTheme()
  const router = useRouter()
  const survey = purchaseSurveyStatus(p.status)
  const origin = purchaseOriginLabel(p.origin)
  const appointment = purchaseAppointmentStatus(p.appointmentStatus)
  const quotation = purchaseQuotationStatus(p.quotationStatus)
  const contract = purchaseContractStatus(p.contractStatus)
  return (
    <View style={[styles.purchase, { borderTopColor: theme.border }]}>
      <Text style={[styles.name, { color: theme.text }]}>Mua thiết bị thay thế</Text>
      <Text style={[styles.meta, { color: theme.textMuted }]}>
        Thiết bị mới theo hợp đồng mới: báo giá, ký, trả 30% rồi 70%, bảo hành riêng. Hợp đồng hiện tại, bảo hành và gói
        của thiết bị cũ giữ nguyên, không chuyển sang thiết bị mới. Gói bảo vệ thiên tai không hỗ trợ thiết bị mới.
      </Text>
      <KeyValue
        label="Trạng thái"
        value={<StatusText tone={survey.tone}>{p.isOpen ? survey.label : 'Đã kết thúc'}</StatusText>}
      />
      {origin ? <KeyValue label="Nguồn" value={origin} /> : null}
      {appointment ? <KeyValue label="Khảo sát" value={appointment} /> : null}
      {quotation ? <KeyValue label="Báo giá" value={quotation} /> : null}
      {p.contractNumber ? <KeyValue label="Hợp đồng mới" value={p.contractNumber} /> : null}
      {contract ? <KeyValue label="Trạng thái hợp đồng" value={contract} /> : null}
      <KeyValue label="Bắt đầu lúc" value={formatMoment(p.openedAt)} />
      <View style={styles.actions}>
        {p.surveyRequestId ? (
          <Button
            label="Xem khảo sát, báo giá"
            icon="clipboard-outline"
            variant="secondary"
            compact
            onPress={() => router.push({ pathname: '/customer/request/[id]', params: { id: p.surveyRequestId } })}
          />
        ) : null}
        {p.contractId ? (
          <Button
            label="Xem hợp đồng mới"
            icon="document-text-outline"
            variant="secondary"
            compact
            onPress={() => router.push({ pathname: '/customer/contracts/[id]', params: { id: p.contractId! } })}
          />
        ) : null}
        {p.originServiceRequestId ? (
          <Button
            label="Xem yêu cầu sửa chữa"
            icon="construct-outline"
            variant="quiet"
            compact
            onPress={() =>
              router.push({ pathname: '/customer/service/[id]', params: { id: p.originServiceRequestId } })
            }
          />
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, lineHeight: 18 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  flex: { flex: 1 },
  column: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  purchase: { gap: 6, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
})
