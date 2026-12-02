import { useState } from 'react'
import { StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import {
  chartRuns,
  formatAmps,
  formatAxisTime,
  formatReadingTime,
  nearestPoint,
  niceTicks,
  timelineLayout,
  valueRange,
  type ChartPoint,
} from '@/lib/iot'
import { useAppTheme } from '@/theme/theme'

// Biểu đồ dòng điện theo số đo thật, chỉ vẽ đúng các điểm backend trả (không làm mượt, không thêm điểm):
// - Trục dọc chia vạch tròn (0,25 A, 0,5 A…) kèm lưới mờ; vạch 0 đậm hơn để thấy dòng âm hay dương.
// - Hai số đo cách nhau quá `maxGapMs` thì không nối. Khoảng không có số đo dài (thiết bị tắt nhiều giờ) được thu lại thành một
//   khe xám có đánh dấu, để các đợt đo không dồn thành hai vạch ở hai mép; giờ hai bên khe cho biết đã nghỉ bao lâu.
// - Chạm và kéo trên biểu đồ để đọc giờ và giá trị của từng số đo. Danh sách bên dưới vẫn là bảng đầy đủ.

const HEIGHT = 180
const PAD_Y = 8
const AXIS_WIDTH = 52
const LINE = 2
/** Khoảng trống ngắn hơn chừng này vẫn vẽ theo giờ thật; dài hơn thì thu lại */
const BREAK_AFTER_MS = 10 * 60_000
/** Ít điểm thì chấm từng số đo */
const DOTS_UNTIL = 24

export function CurrentChart({ points, maxGapMs }: { points: ChartPoint[]; maxGapMs: number }) {
  const theme = useAppTheme()
  const { fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<ChartPoint | null>(null)
  if (points.length === 0) return null

  const first = points[0]!
  const last = points[points.length - 1]!
  const range = valueRange(points)
  const axis = niceTicks(range.min, range.max)
  const plotWidth = Math.max(0, width - AXIS_WIDTH)
  const { sessions, x } = timelineLayout(points, plotWidth, {
    breakAfterMs: Math.max(BREAK_AFTER_MS, maxGapMs * 20),
  })
  const y = (amps: number) => PAD_Y + ((axis.max - amps) / (axis.max - axis.min)) * (HEIGHT - PAD_Y * 2)
  const runs = chartRuns(points, maxGapMs)
  const showDots = points.length <= DOTS_UNTIL

  const low = Math.min(...points.map((p) => p.currentAmps))
  const high = Math.max(...points.map((p) => p.currentAmps))
  const summary =
    `Biểu đồ dòng điện, ${points.length} số đo từ ${formatReadingTime(new Date(first.at).toISOString())} ` +
    `đến ${formatReadingTime(new Date(last.at).toISOString())}, thấp nhất ${formatAmps(low)}, cao nhất ${formatAmps(high)}` +
    (sessions.length > 1 ? `, gồm ${sessions.length} đợt đo cách nhau` : '')

  function inspect(e: GestureResponderEvent) {
    if (plotWidth > 0) setActive(nearestPoint(points, x, e.nativeEvent.locationX))
  }

  // Giây chỉ hiện khi cả biểu đồ dài vài phút; giờ chính xác từng số đo đọc được khi chạm
  const timeLabels = axisTimeLabels(sessions, plotWidth, (at) => formatAxisTime(at, last.at - first.at))
  const charWidth = 6.6 * fontScale

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={styles.wrap}>
      <View style={styles.readout}>
        {active ? (
          <>
            <Text style={[styles.readoutTime, { color: theme.text }]}>
              {formatReadingTime(new Date(active.at).toISOString())}
            </Text>
            <Text style={[styles.readoutValue, { color: theme.text }]}>{formatAmps(active.currentAmps)}</Text>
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
                {sessions.slice(1).map((s, i) => (
                  <Rect
                    key={`break-${s.from}`}
                    x={sessions[i]!.x1 + 3}
                    y={0}
                    width={Math.max(0, s.x0 - sessions[i]!.x1 - 6)}
                    height={HEIGHT}
                    fill={theme.surfaceMuted}
                  />
                ))}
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
                {runs.flatMap((run) =>
                  run.length === 1 || showDots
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
                {active ? (
                  <>
                    <Line
                      x1={x(active.at)}
                      x2={x(active.at)}
                      y1={0}
                      y2={HEIGHT}
                      stroke={theme.textMuted}
                      strokeWidth={1}
                    />
                    <Circle
                      cx={x(active.at)}
                      cy={y(active.currentAmps)}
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
})
