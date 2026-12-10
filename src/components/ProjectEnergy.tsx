import { useRouter } from 'expo-router'
import { Button, KeyValue, StatusText } from '@/components/ui'
import { useEnergy } from '@/hooks/queries'
import type { CustomerProject } from '@/lib/api/types'
import { formatKwhPerYear, formatKwp } from '@/lib/installation'
import { connectionMeta } from '@/lib/iot'

// Sản lượng dự kiến theo mô phỏng và trạng thái thiết bị đo của một công trình. Số đo đọc ở màn Giám sát điện năng; ở đây
// không hiện số đo để không phải hỏi lại liên tục. Chưa có số liệu thì bỏ dòng, không ghi "Chưa có"
export function EnergyRows({ project }: { project: CustomerProject }) {
  const router = useRouter()
  const energy = useEnergy(project)
  const measured = energy.data?.measured
  const connection = measured ? connectionMeta(measured.device.connectionStatus) : null
  const s = project.status === 'COMPLETED' ? energy.data?.simulated : null
  const estimate =
    s && s.installedCapacityKwp != null
      ? [
          formatKwp(s.installedCapacityKwp),
          s.panelCount != null ? `${s.panelCount} tấm` : null,
          s.annualEnergyKwh != null ? `khoảng ${formatKwhPerYear(s.annualEnergyKwh)}` : null,
        ]
          .filter(Boolean)
          .join(', ')
      : null
  return (
    <>
      {estimate ? <KeyValue label="Dự kiến" value={estimate} /> : null}
      {connection ? (
        <>
          <KeyValue label="Thiết bị đo" value={<StatusText tone={connection.tone}>{connection.label}</StatusText>} />
          <Button
            label="Xem số đo"
            icon="pulse-outline"
            variant="secondary"
            compact
            onPress={() => router.push({ pathname: '/customer/monitoring', params: { projectId: project.projectId } })}
          />
        </>
      ) : null}
    </>
  )
}
