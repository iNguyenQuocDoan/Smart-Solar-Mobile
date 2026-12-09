import { useState } from 'react'
import { StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import {
  chartOutages,
  chartRuns,
  formatAmps,
  formatAxisTime,
  formatDuration,
  formatReadingTime,
  nearestPoint,
  niceTicks,
  outageAt,
  timelineLayout,
  valueRange,
  type ChartOutage,
  type ChartPoint,
} from '@/lib/iot'
import { useAppTheme } from '@/theme/theme'

// Biểu đồ dòng điện theo số đo thật, chỉ vẽ đúng các điểm backend trả (không làm mượt, không thêm điểm):
// - Trục dọc chia vạch tròn (0,25 A, 0,5 A…) kèm lưới mờ; vạch 0 đậm hơn để thấy dòng âm hay dương.
// - Hai số đo cách nhau quá `maxGapMs` (ngưỡng backend báo mất kết nối) là một lần mất kết nối: tô dải đỏ nhạt suốt khoảng đó và
//   nối hai số đo hai bên bằng đoạn đỏ, để đường không bị đứt mà vẫn thấy rõ đoạn nào không có số đo. Thiết bị đang mất kết nối
//   (`offlineUntil`) thì dải đỏ kéo tới lúc kiểm tra gần nhất.
// - Khoảng mất kết nối dài (thiết bị tắt nhiều giờ) được thu lại thành một khe hẹp, để các đợt đo không dồn thành hai vạch ở hai
//   mép; giờ hai bên khe và số đọc khi chạm cho biết đã mất bao lâu.
// - Chạm và kéo trên biểu đồ để đọc giờ và giá trị của từng số đo, hoặc khoảng mất kết nối. Danh sách bên dưới vẫn là bảng đầy đủ.

const HEIGHT = 180
const PAD_Y = 8
const AXIS_WIDTH = 52
const LINE = 2
/** Khoảng trống ngắn hơn chừng này vẫn vẽ theo giờ thật; dài hơn thì thu lại */
const BREAK_AFTER_MS = 10 * 60_000
/** Dải mất kết nối hẹp nhất còn nhìn thấy được */
const OUTAGE_MIN_PX = 4
/** Chạm gần số đo hơn chừng này thì đọc số đo, kể cả khi đang ở mép dải mất kết nối */
const POINT_HIT_PX = 4

type Active = { kind: 'point'; point: ChartPoint } | { kind: 'outage'; outage: ChartOutage }

export function CurrentChart({
  points,
  maxGapMs,
  offlineUntil = null,
}: {
  points: ChartPoint[]
  maxGapMs: number
  /** Thiết bị đang mất kết nối từ số đo cuối tới mốc này (ms); null khi đang kết nối hoặc không rõ */
  offlineUntil?: number | null
}) {
  const theme = useAppTheme()
  const { fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<Active | null>(null)
  if (points.length === 0) return null

  const first = points[0]!
  const last = points[points.length - 1]!
  const until = offlineUntil != null && offlineUntil > last.at ? offlineUntil : null
  const end = until ?? last.at
  const range = valueRange(points)
  const axis = niceTicks(range.min, range.max)
  const plotWidth = Math.max(0, width - AXIS_WIDTH)
  // Mốc "lúc này" chỉ để dành chỗ cho dải đang mất kết nối ở cuối trục, không vẽ thành số đo
  const layoutPoints = until ? [...points, { readingId: 'offline-until', at: until, currentAmps: 0 }] : points
  const { sessions, x } = timelineLayout(layoutPoints, plotWidth, {
    breakAfterMs: Math.max(BREAK_AFTER_MS, maxGapMs * 20),
  })
  const y = (amps: number) => PAD_Y + ((axis.max - amps) / (axis.max - axis.min)) * (HEIGHT - PAD_Y * 2)
  const runs = chartRuns(points, maxGapMs)
  const outages = chartOutages(points, maxGapMs, until)
  const ampsAt = new Map(points.map((p) => [p.at, p.currentAmps]))

  /** Vị trí ngang của một dải mất kết nối; dải đang diễn ra chạy tới mép phải */
  function span(o: ChartOutage) {
    const x0 = x(o.from)
    const x1 = o.ongoing ? plotWidth : x(o.to)
    if (x1 - x0 >= OUTAGE_MIN_PX) return { x0, x1 }
    const mid = (x0 + x1) / 2
    return { x0: mid - OUTAGE_MIN_PX / 2, x1: mid + OUTAGE_MIN_PX / 2 }
  }

  const low = Math.min(...points.map((p) => p.currentAmps))
  const high = Math.max(...points.map((p) => p.currentAmps))
  const lostMs = outages.reduce((sum, o) => sum + (o.to - o.from), 0)
  const ongoing = outages.some((o) => o.ongoing)
  const outageText = outages.length
    ? `Mất kết nối ${outages.length} lần, tổng ${formatDuration(lostMs)}${ongoing ? ', đang mất kết nối' : ''}`
    : null
  const summary =
    `Biểu đồ dòng điện, ${points.length} số đo từ ${formatReadingTime(new Date(first.at).toISOString())} ` +
    `đến ${formatReadingTime(new Date(last.at).toISOString())}, thấp nhất ${formatAmps(low)}, cao nhất ${formatAmps(high)}` +
    (outageText ? `. ${outageText}` : '')

  function inspect(e: GestureResponderEvent) {
    if (plotWidth <= 0) return
    const px = e.nativeEvent.locationX
    const point = nearestPoint(points, x, px)
    const outage = outageAt(outages, span, px)
    if (outage && !(point && Math.abs(x(point.at) - px) <= POINT_HIT_PX)) setActive({ kind: 'outage', outage })
    else setActive(point ? { kind: 'point', point } : null)
  }

  // Giây chỉ hiện khi cả biểu đồ dài vài phút; giờ chính xác từng số đo đọc được khi chạm
  const timeLabels = axisTimeLabels(sessions, plotWidth, (at) => formatAxisTime(at, end - first.at))
  const charWidth = 6.6 * fontScale
  const point = active?.kind === 'point' ? active.point : null
  const outage = active?.kind === 'outage' ? active.outage : null

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={styles.wrap}>
      <View style={styles.readout}>
        {point ? (
          <>
            <Text style={[styles.readoutTime, { color: theme.text }]}>
              {formatReadingTime(new Date(point.at).toISOString())}
            </Text>
            <Text style={[styles.readoutValue, { color: theme.text }]}>{formatAmps(point.currentAmps)}</Text>
          </>
        ) : outage ? (
          <>
            <Text style={[styles.readoutTime, { color: theme.text }]}>
              {formatReadingTime(new Date(outage.from).toISOString())} đến{' '}
              {outage.ongoing ? 'nay' : formatReadingTime(new Date(outage.to).toISOString())}
            </Text>
            <Text style={[styles.readoutValue, { color: theme.danger }]}>
              Mất kết nối {formatDuration(outage.to - outage.from)}
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.unit, { color: theme.textMuted }]}>Dòng điện (A)</Text>
            <Text style={[styles.unit, { color: theme.textMuted }]}>Chạm vào biểu đồ để xem từng số đo</Text>
          </>
        )}
      </View>
      <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={[styles.axis, { height: HEIGHT }]}>
          {axis.ticks.map((tick) => (
            <Text key={tick} style={[styles.tick, { color: theme.textMuted, top: y(tick) - 8 }]}>
              {formatAmps(tick)}
            </Text>
          ))}
        </View>
        <View
          style={[styles.plot, { height: HEIGHT }]}
          onStartShouldSetResponder={() => true}
          // Kéo dọc thì nhường cho trang cuộn; chạm hoặc kéo ngang thì đọc số đo
          onResponderTerminationRequest={() => true}
          onResponderGrant={inspect}
          onResponderMove={inspect}
        >
          {plotWidth > 0 ? (
            <View pointerEvents="none">
              <Svg width={plotWidth} height={HEIGHT}>
                {outages.map((o) => {
                  const { x0, x1 } = span(o)
                  return (
                    <Rect
                      key={`outage-${o.from}`}
                      x={x0}
                      y={0}
                      width={x1 - x0}
                      height={HEIGHT}
                      fill={theme.danger}
                      fillOpacity={o === outage ? 0.28 : 0.14}
                    />
                  )
                })}
                {axis.ticks.map((tick) => (
                  <Line
                    key={`grid-${tick}`}
                    x1={0}
                    x2={plotWidth}
                    y1={y(tick)}
                    y2={y(tick)}
                    stroke={tick === 0 ? theme.textSubtle : theme.border}
                    strokeWidth={tick === 0 ? 1 : StyleSheet.hairlineWidth}
                  />
                ))}
                {/* Đoạn đỏ nối số đo trước và sau lúc mất kết nối: đường không đứt, nhưng không phải số đo */}
                {outages.map((o) =>
                  o.ongoing ? null : (
                    <Line
                      key={`bridge-${o.from}`}
                      x1={x(o.from)}
                      y1={y(ampsAt.get(o.from) ?? 0)}
                      x2={x(o.to)}
                      y2={y(ampsAt.get(o.to) ?? 0)}
                      stroke={theme.danger}
                      strokeWidth={LINE}
                      strokeLinecap="round"
                    />
                  ),
                )}
                {runs.map((run) =>
                  run.length > 1 ? (
                    <Path
                      key={run[0]!.readingId}
                      d={run
                        .map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.currentAmps).toFixed(1)}`)
                        .join('')}
                      stroke={theme.chart}
                      strokeWidth={LINE}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      fill="none"
                    />
                  ) : null,
                )}
                {/* Chỉ chấm số đo đứng riêng (hai bên đều mất kết nối), không chấm từng điểm trên đường */}
                {runs.flatMap((run) =>
                  run.length === 1
                    ? run.map((p) => (
                        <Circle
                          key={`dot-${p.readingId}`}
                          cx={x(p.at)}
                          cy={y(p.currentAmps)}
                          r={3}
                          fill={theme.chart}
                        />
                      ))
                    : [],
                )}
                {point ? (
                  <>
                    <Line
                      x1={x(point.at)}
                      x2={x(point.at)}
                      y1={0}
                      y2={HEIGHT}
                      stroke={theme.textMuted}
                      strokeWidth={1}
                    />
                    <Circle
                      cx={x(point.at)}
                      cy={y(point.currentAmps)}
                      r={5}
                      fill={theme.chart}
                      stroke={theme.canvas}
                      strokeWidth={2}
                    />
                  </>
                ) : null}
              </Svg>
            </View>
          ) : null}
        </View>
      </View>
      <View style={[styles.times, { marginLeft: AXIS_WIDTH, width: plotWidth }]}>
        {fitLabels(timeLabels, charWidth, plotWidth).map((label) => (
          <Text
            key={`${label.at}-${label.align}`}
            numberOfLines={1}
            style={[
              styles.time,
              { color: theme.textMuted },
              label.align === 'left'
                ? { left: label.x }
                : label.align === 'right'
                  ? { right: plotWidth - label.x }
                  : { left: label.x - (label.text.length * charWidth) / 2 },
            ]}
          >
            {label.text}
          </Text>
        ))}
      </View>
      {outageText ? (
        <View style={[styles.legend, { marginLeft: AXIS_WIDTH }]}>
          <View style={[styles.swatch, { backgroundColor: theme.danger }]} />
          <Text style={[styles.legendText, { color: theme.danger }]}>{outageText}</Text>
        </View>
      ) : null}
    </View>
  )
}

type TimeLabel = { at: number; x: number; text: string; align: 'left' | 'center' | 'right' }

/** Giờ bắt đầu của từng đợt đo và giờ cuối; chỉ một đợt thì thêm giờ giữa */
function axisTimeLabels(
  sessions: { from: number; to: number; x0: number; x1: number }[],
  plotWidth: number,
  format: (at: number) => string,
): TimeLabel[] {
  const labels: TimeLabel[] = sessions.map((s) => ({ at: s.from, x: s.x0, text: format(s.from), align: 'left' }))
  const lastSession = sessions[sessions.length - 1]
  if (!lastSession || lastSession.to === sessions[0]!.from) return labels
  if (sessions.length === 1) {
    const mid = (lastSession.from + lastSession.to) / 2
    labels.push({ at: mid, x: plotWidth / 2, text: format(mid), align: 'center' })
  }
  labels.push({ at: lastSession.to, x: lastSession.x1, text: format(lastSession.to), align: 'right' })
  return labels
}

/** Bỏ nhãn chồng lên nhau; luôn giữ nhãn đầu và nhãn cuối */
function fitLabels(labels: TimeLabel[], charWidth: number, plotWidth: number) {
  const box = (l: TimeLabel) => {
    const w = l.text.length * charWidth
    const start = l.align === 'left' ? l.x : l.align === 'right' ? l.x - w : l.x - w / 2
    return { start: Math.max(0, start), end: Math.min(plotWidth, start + w) }
  }
  const lastLabel = labels[labels.length - 1]
  const kept: TimeLabel[] = []
  for (const label of labels) {
    const b = box(label)
    const collides = kept.some((k) => b.start < box(k).end + 8 && box(k).start < b.end + 8)
    const hitsLast = label !== lastLabel && lastLabel && b.end + 8 > box(lastLabel).start
    if (label === lastLabel) {
      while (kept.length > 1 && box(kept[kept.length - 1]!).end + 8 > b.start) kept.pop()
      kept.push(label)
    } else if (!collides && !hitsLast) kept.push(label)
  }
  return kept
}

const styles = StyleSheet.create({
  wrap: { gap: 6, paddingVertical: 4 },
  readout: {
    minHeight: 24,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  unit: { fontSize: 12, lineHeight: 18 },
  readoutTime: { fontSize: 13, lineHeight: 20, fontVariant: ['tabular-nums'] },
  readoutValue: { fontSize: 16, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row' },
  axis: { width: AXIS_WIDTH, position: 'relative' },
  tick: { position: 'absolute', right: 6, fontSize: 11, lineHeight: 16, fontVariant: ['tabular-nums'] },
  plot: { flex: 1 },
  times: { height: 18, position: 'relative' },
  time: { position: 'absolute', top: 0, fontSize: 11, lineHeight: 16, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 3, borderRadius: 2 },
  legendText: { fontSize: 12, lineHeight: 18, fontWeight: '600', flexShrink: 1 },
})
