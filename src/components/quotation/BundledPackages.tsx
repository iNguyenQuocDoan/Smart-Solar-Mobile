import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Alert, FlatList, Modal, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Note } from '@/components/form'
import { Button, IconButton, SCREEN_PADDING } from '@/components/ui'
import { useCartWriting, useRemoveCartPackage, useServicePackages, useSetCartPackage } from '@/hooks/techJob'
import { ApiError } from '@/lib/api/errors'
import type { QuotationServicePackageView, QuotationView } from '@/lib/api/types'
import {
  bundledKindLabel,
  formatQuotationMoney as money,
  packageBenefitText,
  panelProblemText,
  quotationErrorMessage,
} from '@/lib/quotation/display'
import {
  editorKinds,
  isSelectablePackage,
  isSellableBundledKind,
  packageEditing,
  packageOfKind,
  pickAction,
  validPanelQuantity,
  type BundledKind,
} from '@/lib/quotation/rules'
import { useAppTheme } from '@/theme/theme'

// Gói dịch vụ đi kèm trên giỏ nháp: chọn / đổi / bỏ gói bảo vệ thiên tai. Số tấm pin, thành tiền và tổng luôn là số backend trả theo
// các dòng tấm pin hiện tại; máy chỉ gửi gói và revision. Như BundledPackagesSection.tsx và ServicePackagePicker.tsx của web.
// Ứng dụng không bán gói bảo trì: gói bảo trì đã gắn từ trước chỉ hiện và bỏ được

export function BundledPackagesEditor({
  quotation: q,
  flaggedKinds,
  onError,
}: {
  quotation: QuotationView
  /** Loại gói backend báo chặn lúc chốt báo giá */
  flaggedKinds: string[]
  onError: (message: string | null) => void
}) {
  const theme = useAppTheme()
  const writing = useCartWriting()
  const remove = useRemoveCartPackage()
  const [picking, setPicking] = useState<BundledKind | null>(null)
  const editing = packageEditing(q)
  if (!editing.editable && !editing.serverMissing) return null
  const panels = validPanelQuantity(q)
  const problem = editing.editable && !editing.canSelect ? panelProblemText(editing.problem) : null

  function confirmRemove(p: QuotationServicePackageView) {
    Alert.alert(`Bỏ ${p.packageName}?`, 'Tổng giá trị báo giá được tính lại.', [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Bỏ gói',
        style: 'destructive',
        onPress: () => {
          onError(null)
          remove
            .mutateAsync({ quotationId: q.quotationId, revision: q.revision, kind: p.kind })
            .catch((e: unknown) => onError(quotationErrorMessage(e)))
        },
      },
    ])
  }

  return (
    <View style={styles.block}>
      <View style={styles.headRow}>
        <Text style={[styles.heading, { color: theme.text }]}>Gói dịch vụ đi kèm</Text>
        {panels !== null ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>{panels.toLocaleString('vi-VN')} tấm pin</Text>
        ) : null}
      </View>
      {editing.serverMissing ? (
        <Note tone="warning">Hệ thống chưa bật gói dịch vụ đi kèm báo giá. Báo quản trị cập nhật máy chủ.</Note>
      ) : null}
      {problem ? <Note>{problem}</Note> : null}
      {editorKinds(q).map((kind, i) => {
        const pkg = packageOfKind(q, kind)
        const sellable = isSellableBundledKind(kind)
        return (
          <View
            key={kind}
            style={[styles.row, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}
          >
            <View style={styles.top}>
              <View style={styles.fill}>
                <Text style={[styles.name, { color: pkg ? theme.text : theme.textMuted }]}>
                  {pkg ? pkg.packageName : bundledKindLabel(kind)}
                </Text>
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  {pkg
                    ? `${bundledKindLabel(kind)}, ${pkg.quantity.toLocaleString('vi-VN')} tấm × ${money(pkg.unitPrice)}`
                    : 'Chưa chọn'}
                </Text>
              </View>
              {pkg ? <Text style={[styles.total, { color: theme.text }]}>{money(pkg.totalAmount)}</Text> : null}
            </View>
            {flaggedKinds.includes(kind) ? (
              <Note tone="danger">Gói này không còn bán được: bỏ hoặc đổi gói rồi chốt lại.</Note>
            ) : null}
            {!sellable && pkg ? (
              <Note>Ứng dụng không bán gói bảo trì. Gói này đã gắn từ trước: giữ nguyên hoặc bỏ.</Note>
            ) : null}
            {editing.editable ? (
              <View style={styles.actions}>
                {sellable ? (
                  <Button
                    label={pkg ? 'Đổi gói' : 'Chọn gói'}
                    icon={pkg ? 'swap-horizontal' : 'add'}
                    variant="secondary"
                    compact
                    disabled={writing || !editing.canSelect}
                    onPress={() => setPicking(kind)}
                  />
                ) : null}
                {pkg ? (
                  <Button
                    label="Bỏ gói"
                    icon="trash-outline"
                    variant="quiet"
                    compact
                    disabled={writing}
                    onPress={() => confirmRemove(pkg)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        )
      })}
      {picking && isSellableBundledKind(picking) ? (
        <PackagePicker quotation={q} kind={picking} onClose={() => setPicking(null)} />
      ) : null}
    </View>
  )
}

// Báo giá không còn sửa được hoặc đã đổi: đóng danh sách, báo giá đã được tải lại
const CLOSE_ON = new Set(['QUOTATION_STALE_REVISION', 'QUOTATION_NOT_DRAFT', 'QUOTATION_NOT_FOUND'])

/** Gói tính theo tấm pin đang bán của một loại. Gửi gói và revision; thành tiền đọc lại từ báo giá backend trả */
function PackagePicker({
  quotation: q,
  kind,
  onClose,
}: {
  quotation: QuotationView
  kind: BundledKind
  onClose: () => void
}) {
  const theme = useAppTheme()
  const query = useServicePackages(kind)
  const set = useSetCartPackage()
  const writing = useCartWriting()
  const [error, setError] = useState<string | null>(null)
  const current = packageOfKind(q, kind)
  const panels = validPanelQuantity(q)
  const label = bundledKindLabel(kind)
  const items = (query.data ?? []).filter((p) => isSelectablePackage(p, kind))

  async function choose(packageId: string) {
    if (writing || panels === null) return
    setError(null)
    try {
      await set.mutateAsync({ quotationId: q.quotationId, revision: q.revision, kind, packageId })
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.code && CLOSE_ON.has(e.code)) {
        Alert.alert('Chưa chọn được gói', quotationErrorMessage(e))
        onClose()
        return
      }
      setError(quotationErrorMessage(e))
      // Gói vừa ngừng bán / đổi đơn vị tính: tải lại danh sách để không chọn lại gói đó
      void query.refetch()
    }
  }

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!set.isPending) onClose()
      }}
    >
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top', 'bottom']}>
        <View style={styles.pickerHeader}>
          <Text accessibilityRole="header" style={[styles.pickerTitle, { color: theme.text }]}>
            {current ? `Đổi ${label.toLowerCase()}` : `Chọn ${label.toLowerCase()}`}
          </Text>
          <IconButton label="Đóng" icon="close" disabled={set.isPending} onPress={onClose} />
        </View>
        <View style={styles.pickerIntro}>
          <Text style={[styles.body, { color: theme.textMuted }]}>
            {panels !== null ? `Áp dụng cho ${panels} tấm pin của báo giá. ` : ''}
            Hạn mức hỗ trợ là của cả kỳ, không nhân theo số tấm pin.
          </Text>
          {error ? <Note tone="danger">{error}</Note> : null}
        </View>
        <FlatList
          data={items}
          keyExtractor={(p) => p.packageId}
          contentContainerStyle={styles.list}
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
          ListEmptyComponent={
            <Text style={[styles.body, styles.empty, { color: query.error ? theme.danger : theme.textMuted }]}>
              {query.isPending
                ? 'Đang tải danh sách gói…'
                : query.error
                  ? quotationErrorMessage(query.error)
                  : `Chưa có ${label.toLowerCase()} tính theo tấm pin đang bán.`}
            </Text>
          }
          renderItem={({ item: p }) => {
            const action = pickAction(current, p.packageId)
            const saving = set.isPending && set.variables?.packageId === p.packageId
            return (
              <View style={[styles.option, { borderBottomColor: theme.border }]}>
                <Text style={[styles.name, { color: theme.text }]}>{p.name}</Text>
                {p.description ? <Text style={[styles.meta, { color: theme.textMuted }]}>{p.description}</Text> : null}
                <Text style={[styles.meta, styles.strong, { color: theme.text }]}>{money(p.price)} / tấm pin</Text>
                <Text style={[styles.meta, { color: theme.textMuted }]}>{packageBenefitText(p)}</Text>
                {action === 'current' ? (
                  <View style={styles.currentRow}>
                    <Ionicons name="checkmark-circle" size={18} color={theme.success} />
                    <Text style={[styles.meta, styles.strong, { color: theme.success }]}>Đang chọn</Text>
                  </View>
                ) : (
                  <Button
                    label={action === 'replace' ? 'Đổi sang gói này' : 'Chọn gói này'}
                    icon={action === 'replace' ? 'swap-horizontal' : 'add'}
                    variant="secondary"
                    compact
                    loading={saving}
                    disabled={writing || panels === null}
                    onPress={() => void choose(p.packageId)}
                  />
                )}
              </View>
            )
          }}
        />
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  block: { gap: 8 },
  headRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  heading: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  strong: { fontWeight: '600' },
  row: { paddingVertical: 10, gap: 6 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  total: { fontSize: 15, lineHeight: 21, fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    paddingTop: 8,
  },
  pickerTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  pickerIntro: { paddingHorizontal: SCREEN_PADDING, gap: 8, paddingBottom: 4 },
  list: { paddingHorizontal: SCREEN_PADDING, paddingBottom: 24 },
  empty: { paddingVertical: 16 },
  option: { paddingVertical: 12, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  currentRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
})
