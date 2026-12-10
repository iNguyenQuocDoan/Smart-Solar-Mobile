import { StyleSheet, Text, View } from 'react-native'
import { ListRow } from '@/components/ui'
import type { ProjectAsset, ProjectHandover } from '@/lib/api/types'
import { formatDate } from '@/lib/format'
import { assetTypeLabel } from '@/lib/installation'
import { useAppTheme } from '@/theme/theme'

// Thiết bị đã lắp của một công trình. Hạn bảo hành lấy từ biên bản bàn giao: dòng của biên bản không có mã nên khớp theo
// loại, hãng, model, số seri và vị trí (lô ghi theo số lượng không có số seri)

const sameAsset = (a: ProjectAsset, b: ProjectAsset) =>
  a.assetType === b.assetType &&
  a.manufacturer === b.manufacturer &&
  a.model === b.model &&
  a.serialNumber === b.serialNumber &&
  a.positionCode === b.positionCode

function warrantyText(asset: ProjectAsset, handed: ProjectAsset | undefined) {
  if (handed?.warrantyEndsOn) return `Bảo hành đến ${formatDate(handed.warrantyEndsOn)}`
  if (asset.warrantyMonths) return `Bảo hành ${asset.warrantyMonths} tháng từ ngày bàn giao`
  return null
}

function AssetRow({ asset, handed, last }: { asset: ProjectAsset; handed: ProjectAsset | undefined; last: boolean }) {
  const theme = useAppTheme()
  const name = `${assetTypeLabel(asset.assetType)} ${asset.manufacturer} ${asset.model}`
  const warranty = warrantyText(asset, handed)
  return (
    <ListRow last={last} accessibilityLabel={name}>
      <View style={styles.copy}>
        <Text style={[styles.name, { color: theme.text }]}>{name}</Text>
        <Text style={[styles.line, { color: theme.textMuted }]}>
          {asset.serialNumber ? `Số seri ${asset.serialNumber}` : `Số lượng ${asset.quantity}`}
          {asset.positionCode ? `, ${asset.positionCode}` : ''}
        </Text>
        {warranty ? <Text style={[styles.line, { color: theme.text }]}>{warranty}</Text> : null}
      </View>
    </ListRow>
  )
}

export function ProjectAssetRows({
  assets,
  handover,
}: {
  assets: ProjectAsset[]
  handover: ProjectHandover | null | undefined
}) {
  return (
    <>
      {assets.map((asset, index) => (
        <AssetRow
          key={`${asset.serialNumber ?? 'lot'}-${index}`}
          asset={asset}
          handed={handover?.assets.find((h) => sameAsset(h, asset))}
          last={index === assets.length - 1}
        />
      ))}
    </>
  )
}

const styles = StyleSheet.create({
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  line: { fontSize: 13, lineHeight: 18 },
})
