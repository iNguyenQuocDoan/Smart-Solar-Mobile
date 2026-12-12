import { Panel, KeyValue, SectionTitle } from '@/components/ui'
import { Note } from '@/components/form'
import { usePreSurveyEstimate } from '@/hooks/techJob'
import type { OnSiteSurveyData } from '@/lib/api/types'
import { formatMoment } from '@/lib/format'
import { directionLabel } from '@/lib/onsiteSurvey/display'

// Ước tính khách chọn trước khảo sát, đặt cạnh số đo thực tế để đối chiếu. Chỉ đọc: số đo tại công trình không ghi đè ước tính

const num = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const n = (value: number | null | undefined, unit: string) => (value == null ? '—' : `${num.format(value)} ${unit}`)
const direction = (degree: number | null | undefined) =>
  degree == null ? '—' : `${directionLabel(degree)} (${num.format(degree)}°)`

export function SurveyEstimate({ appointmentId, survey }: { appointmentId: string; survey: OnSiteSurveyData }) {
  const { data, error, isPending } = usePreSurveyEstimate(appointmentId)
  if (isPending) return null
  return (
    <Panel>
      <SectionTitle detail={data ? `Mô phỏng, khách chọn lúc ${formatMoment(data.selectedAt)}` : undefined}>
        Ước tính trước khảo sát
      </SectionTitle>
      {error ? <Note tone="danger">{error.message}</Note> : null}
      {!data ? (
        error ? null : (
          <Note>Khách chưa chọn phương án ước tính nào.</Note>
        )
      ) : (
        <>
          <KeyValue label="Tấm pin" value={`${data.estimatedPanelCount} tấm ${data.productName ?? ''}`.trim()} />
          <KeyValue label="Công suất" value={n(data.estimatedCapacityKwp, 'kWp')} />
          <KeyValue label="Ước lượng điện có thể thu được" value={n(data.estimatedAnnualEnergyKwh, 'kWh/năm')} />
          {data.estimatedAnnualEnergyKwh != null ? <Note>Chỉ là ước lượng, không phải số đo thực tế</Note> : null}
          <KeyValue
            label="Độ dốc"
            value={`Ước tính ${n(data.panelTiltDegree, 'độ')}, đo được ${n(survey.tiltDegree, 'độ')}`}
          />
          <KeyValue
            label="Hướng"
            value={`Ước tính ${direction(data.panelAzimuthDegree)}, đo được ${direction(survey.azimuthDegree)}`}
          />
          <Note>Số mô phỏng để tham khảo, không phải kết quả khảo sát.</Note>
        </>
      )}
    </Panel>
  )
}
