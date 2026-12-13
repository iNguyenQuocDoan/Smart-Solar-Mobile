import { useEffect, useState } from 'react'
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native'
import type { SerialTarget } from '@/components/installation/SerialSheet'
import { BottomSheet } from '@/components/quotation/BottomSheet'
import { Button, Field, Panel, SCREEN_PADDING, SectionTitle, StatusText } from '@/components/ui'
import { useContractedEquipment, useInstallationWrite, useProducts } from '@/hooks/queries'
import { techInstallationService } from '@/lib/api/services'
import type { ContractedEquipment, InstallationProject } from '@/lib/api/types'
import { assetTypeLabel, assetUnits } from '@/lib/installation'
import {
  MATERIAL_TEXT_MAX,
  assetCorrectionBody,
  formatQuantity,
  lotQuantityError,
  modifyBlockedText,
} from '@/lib/materials'
import { clearSerialDraft, loadSerialDraft } from '@/lib/serialDraftStorage'
import { draftHasInput, savedKeys, serialRequired, serialsAlreadySaved, type SerialDraft } from '@/lib/serials'
import {
  canWork,
  cardCanRegister,
  correctionQuantityError,
  equipmentCards,
  typeQuota,
  type EquipmentCard,
  type TypeQuota,
} from '@/lib/techInstallation'
import type { Tone } from '@/lib/status'
import { useAppTheme } from '@/theme/theme'

// Thiết bị đã lắp, mỗi sản phẩm một thẻ: số theo hợp đồng, đã ghi, có serial, thiếu serial. Số đã ghi (lô tính đủ số lượng) và số
// có serial là hai số khác nhau: tấm pin / inverter ghi theo số lượng chỉ là tạm, phải bổ sung serial trước khi báo hoàn thành.
// Danh sách từng dòng (có thể vài trăm serial) mở trong hộp riêng, cuộn ảo; sửa / xoá dòng ghi nhầm ở đó

type Asset = InstallationProject['assets'][number]

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

function cardStatus(card: EquipmentCard): { text: string; tone: Tone } {
  if (card.contracted === null) return { text: 'Ngoài hợp đồng', tone: 'warning' }
  const text = `${formatQuantity(card.registered)}/${formatQuantity(card.contracted)}`
  if (card.registered > card.contracted) return { text, tone: 'warning' }
  if (card.registered === card.contracted && (!serialRequired(card.assetType) || card.unidentified === 0))
    return { text, tone: 'success' }
  return { text, tone: 'neutral' }
}

export function InstalledEquipment({
  view,
  sheetOpen,
  note,
  onRegister,
}: {
  view: InstallationProject
  /** Hộp ghi serial đang mở: đóng thì đọc lại nháp */
  sheetOpen: boolean
  /** Câu báo sau lần ghi vừa xong */
  note: string
  onRegister: (target: SerialTarget) => void
}) {
  const theme = useAppTheme()
  const query = useContractedEquipment(view.projectId)
  // Danh mục (dùng chung với ô chọn sản phẩm): hãng, model ghi theo danh mục như web
  const products = useProducts('')
  const data = query.data
  const [listing, setListing] = useState<string | null>(null)
  const [stored, setStored] = useState<SerialDraft | null>(null)
  const work = canWork(view)
  const editable = work && (data ? data.canModifyAssets : true)
  const blocked = work && data && !data.canModifyAssets ? modifyBlockedText(data.modifyBlockedReason) : null
  const cards = equipmentCards(view.assets, data, products.data?.items ?? [])
  const items = data?.items ?? null
  const quotas = new Map(
    (['PANEL', 'INVERTER'] as const).map((type) => [type, typeQuota(view.assets, items, type)] as const),
  )

  useEffect(() => {
    if (sheetOpen) return
    let alive = true
    void loadSerialDraft(view.projectId).then((draft) => {
      if (!alive) return
      // Nháp còn sót của lần ghi đã lưu (mọi serial đã có trên công trình): bỏ luôn, không mời "Ghi tiếp"
      if (draft && !draft.lot && serialsAlreadySaved(draft, savedKeys(view.assets))) {
        setStored(null)
        void clearSerialDraft(view.projectId)
        return
      }
      setStored(draft && draftHasInput(draft) ? draft : null)
    })
    return () => {
      alive = false
    }
  }, [view.projectId, sheetOpen, view.revision, view.assets])

  const listed = listing ? cards.find((c) => c.key === listing) : undefined

  return (
    <Panel>
      <SectionTitle
        detail={view.assets.length ? `${assetUnits(view.assets).toLocaleString('vi-VN')} thiết bị` : undefined}
      >
        Thiết bị đã lắp
      </SectionTitle>
      {blocked ? <Text style={[styles.body, { color: theme.text }]}>{blocked}</Text> : null}
      {note ? <Text style={[styles.meta, { color: theme.success }]}>{note}</Text> : null}
      {stored && editable ? (
        <View style={styles.banner}>
          <Text style={[styles.meta, styles.flex, { color: stored.lotDone ? theme.warning : theme.textMuted }]}>
            {stored.lotDone
              ? `${stored.label}: đã bỏ lô nhưng serial chưa ghi xong.`
              : `Có serial đang nhập dở: ${stored.label}.`}
          </Text>
          <Button
            label="Ghi tiếp"
            variant={stored.lotDone ? 'primary' : 'secondary'}
            compact
            onPress={() => onRegister({ kind: 'draft', draft: stored })}
          />
          {stored.lotDone ? null : (
            <Button
              label="Bỏ nháp"
              variant="quiet"
              compact
              onPress={() => void clearSerialDraft(view.projectId).then(() => setStored(null))}
            />
          )}
        </View>
      ) : null}
      {query.error ? (
        <View style={styles.banner}>
          <Text style={[styles.meta, styles.flex, { color: theme.textMuted }]}>
            Chưa tải được hợp đồng nên chưa so được số lượng.
          </Text>
          <Button label="Thử lại" variant="secondary" compact onPress={() => void query.refetch()} />
        </View>
      ) : null}
      {(['PANEL', 'INVERTER'] as const).map((type) => {
        const q = quotas.get(type)!
        // Nhiều sản phẩm cùng loại (đổi model): giới hạn tính theo loại, không theo từng sản phẩm
        if (q.authorized === null || cards.filter((c) => c.assetType === type).length < 2) return null
        return (
          <Text key={type} style={[styles.meta, { color: theme.textMuted }]}>
            {assetTypeLabel(type)} cả công trình: hợp đồng {q.authorized}, đã ghi {q.registered}, có serial{' '}
            {q.serialized}.
          </Text>
        )
      })}
      {cards.length === 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]}>Chưa ghi thiết bị nào.</Text>
      ) : (
        cards.map((card) => {
          const status = cardStatus(card)
          const needsSerial = serialRequired(card.assetType)
          const lots = card.rows.filter((a) => !a.serialNumber)
          const remaining = quotas.get(card.assetType as 'PANEL')?.remaining ?? null
          return (
            <View key={card.key} style={[styles.card, { borderBottomColor: theme.border }]}>
              <View style={styles.cardHead}>
                <Text style={[styles.name, styles.flex, { color: theme.text }]}>{card.name}</Text>
                <StatusText tone={status.tone}>{status.text}</StatusText>
              </View>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {[
                  assetTypeLabel(card.assetType),
                  card.contracted !== null ? `hợp đồng ${formatQuantity(card.contracted)} ${card.unit}`.trim() : null,
                  `đã ghi ${card.registered}`,
                  needsSerial ? `có serial ${card.serialized}` : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
              {needsSerial && card.unidentified > 0 ? (
                <Text style={[styles.meta, styles.strong, { color: theme.warning }]}>
                  Thiếu serial {card.unidentified}
                </Text>
              ) : null}
              {!card.registrable && card.contracted !== null ? (
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  Sản phẩm đã ngừng trong danh mục nên không ghi mới được. Báo quản lý.
                </Text>
              ) : null}
              <View style={styles.actions}>
                {editable && needsSerial && lots.length > 0 && card.registrable ? (
                  <Button
                    label="Bổ sung serial"
                    icon="barcode-outline"
                    compact
                    onPress={() => onRegister({ kind: 'lot', card, lot: lots[0]! })}
                  />
                ) : null}
                {editable && cardCanRegister(card, remaining) ? (
                  <Button
                    label="Ghi thiết bị"
                    icon="add"
                    variant="secondary"
                    compact
                    onPress={() => onRegister({ kind: 'card', card })}
                  />
                ) : null}
                {card.rows.length > 0 ? (
                  <Button
                    label={`Xem ${card.rows.length} dòng`}
                    variant="quiet"
                    compact
                    onPress={() => setListing(card.key)}
                  />
                ) : null}
              </View>
            </View>
          )
        })
      )}
      {editable ? (
        <Button
          label="Ghi thiết bị khác"
          icon="add"
          variant="secondary"
          compact
          onPress={() => onRegister({ kind: 'other' })}
        />
      ) : null}
      {listing ? (
        <DeviceListSheet
          view={view}
          card={listed}
          contracted={data}
          editable={editable}
          quota={listed ? (quotas.get(listed.assetType as 'PANEL') ?? null) : null}
          onClose={() => setListing(null)}
          onConvert={(card, lot) => {
            setListing(null)
            // Đóng hộp danh sách xong mới mở hộp ghi serial (iOS không mở hai hộp cùng lúc)
            setTimeout(() => onRegister({ kind: 'lot', card, lot }), 350)
          }}
        />
      ) : null}
    </Panel>
  )
}

function DeviceListSheet({
  view,
  card,
  contracted,
  editable,
  quota,
  onClose,
  onConvert,
}: {
  view: InstallationProject
  card: EquipmentCard | undefined
  contracted: ContractedEquipment | undefined
  editable: boolean
  quota: TypeQuota | null
  onClose: () => void
  onConvert: (card: EquipmentCard, lot: Asset) => void
}) {
  const theme = useAppTheme()
  const [editing, setEditing] = useState<{ kind: 'edit' | 'remove'; asset: Asset } | null>(null)
  const rows = card?.rows ?? []
  const unit = card?.unit || 'thiết bị'
  const needsSerial = serialRequired(card?.assetType ?? '')
  return (
    <BottomSheet
      visible
      title={card?.name ?? 'Thiết bị'}
      scroll={editing !== null}
      onClose={() => (editing ? setEditing(null) : onClose())}
      footer={
        <View style={styles.flex}>
          <Button
            label={editing ? 'Quay lại danh sách' : 'Đóng'}
            variant="secondary"
            onPress={() => (editing ? setEditing(null) : onClose())}
          />
        </View>
      }
    >
      {editing ? (
        <AssetForm
          view={view}
          revision={Math.max(view.revision, contracted?.revision ?? 0)}
          editing={editing}
          quota={quota}
          onClose={() => setEditing(null)}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(a) => a.assetId}
          initialNumToRender={20}
          windowSize={7}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listBody}
          ListEmptyComponent={<Text style={[styles.meta, { color: theme.textMuted }]}>Không còn dòng nào.</Text>}
          renderItem={({ item: a, index }) => (
            <View
              style={[styles.row, { borderBottomColor: theme.border }, index === rows.length - 1 && styles.rowLast]}
            >
              <View style={styles.flex}>
                <Text style={[styles.name, { color: a.serialNumber ? theme.text : theme.warning }]}>
                  {a.serialNumber ?? `Lô ${a.quantity.toLocaleString('vi-VN')} ${unit}, chưa có serial`}
                </Text>
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  {[a.positionCode, a.warrantyMonths != null ? `bảo hành ${a.warrantyMonths} tháng` : null]
                    .filter(Boolean)
                    .join(', ') || ' '}
                </Text>
              </View>
              {editable ? (
                <View style={styles.actions}>
                  {!a.serialNumber && needsSerial && card?.registrable ? (
                    <Button label="Bổ sung serial" compact onPress={() => onConvert(card, a)} />
                  ) : null}
                  <Button
                    label="Sửa"
                    variant="secondary"
                    compact
                    onPress={() => setEditing({ kind: 'edit', asset: a })}
                  />
                  <Button
                    label="Xoá"
                    variant="danger"
                    compact
                    onPress={() => setEditing({ kind: 'remove', asset: a })}
                  />
                </View>
              ) : null}
            </View>
          )}
        />
      )}
    </BottomSheet>
  )
}

/** Sửa số lượng / vị trí của một dòng ghi nhầm, hoặc xoá dòng đó; cả hai cần lý do. Không cho sửa làm vượt số lượng hợp đồng */
function AssetForm({
  view,
  revision,
  editing,
  quota,
  onClose,
}: {
  view: InstallationProject
  revision: number
  editing: { kind: 'edit' | 'remove'; asset: Asset }
  quota: TypeQuota | null
  onClose: () => void
}) {
  const theme = useAppTheme()
  const asset = editing.asset
  const removing = editing.kind === 'remove'
  const [quantity, setQuantity] = useState(String(asset.quantity))
  const [position, setPosition] = useState(asset.positionCode ?? '')
  const [reason, setReason] = useState('')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const quantityError =
    removing || asset.serialNumber
      ? null
      : (lotQuantityError(quantity) ??
        (quota ? correctionQuantityError(quota, asset.quantity, Number(quantity.trim())) : null))
  const save = useInstallationWrite(view.projectId, () =>
    removing
      ? techInstallationService.removeAsset(view.projectId, asset.assetId, revision, reason.trim())
      : techInstallationService.correctAsset(
          view.projectId,
          asset.assetId,
          assetCorrectionBody(asset, { quantity: Number(quantity.trim()), positionCode: position }, revision, reason),
        ),
  )

  function submit() {
    setChecked(true)
    setError('')
    if (quantityError || !reason.trim()) return
    if (!removing) return void run()
    Alert.alert(
      'Xoá dòng thiết bị này?',
      asset.serialNumber
        ? `Serial ${asset.serialNumber}.`
        : `Lô ${asset.quantity} ${assetTypeLabel(asset.assetType).toLowerCase()} ${asset.model}.`,
      [
        { text: 'Xem lại', style: 'cancel' },
        { text: 'Xoá', style: 'destructive', onPress: () => void run() },
      ],
    )
  }

  function run() {
    return save
      .mutateAsync(undefined)
      .then(onClose)
      .catch((e: unknown) => {
        if ((e as { code?: string }).code === 'INSTALLATION_ASSET_UNCHANGED') return onClose()
        setError(errorText(e))
      })
  }

  return (
    <View style={styles.form}>
      <Text style={[styles.name, { color: theme.text }]}>
        {removing ? 'Xoá ' : 'Sửa '}
        {asset.serialNumber ? `serial ${asset.serialNumber}` : `lô ${asset.quantity} thiết bị`}
      </Text>
      {!removing && !asset.serialNumber ? (
        <Field
          label="Số lượng"
          value={quantity}
          onChangeText={setQuantity}
          keyboardType="number-pad"
          error={checked ? (quantityError ?? undefined) : undefined}
        />
      ) : null}
      {!removing ? <Field label="Vị trí (không bắt buộc)" value={position} onChangeText={setPosition} /> : null}
      <Field
        label="Lý do"
        value={reason}
        onChangeText={setReason}
        maxLength={MATERIAL_TEXT_MAX}
        error={checked && !reason.trim() ? 'Ghi lý do.' : undefined}
      />
      <View style={styles.actions}>
        <Button
          label={removing ? 'Xoá dòng' : 'Lưu'}
          variant={removing ? 'danger' : 'primary'}
          compact
          loading={save.isPending}
          onPress={submit}
        />
      </View>
      {error ? <Text style={[styles.meta, { color: theme.danger }]}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  banner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  card: { gap: 4, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 },
  listBody: { paddingHorizontal: SCREEN_PADDING, paddingBottom: 12 },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: { borderBottomWidth: 0 },
  form: { gap: 10 },
})
