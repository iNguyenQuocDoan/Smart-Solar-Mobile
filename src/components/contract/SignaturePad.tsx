import { useImperativeHandle, useRef, useState, type Dispatch, type Ref, type SetStateAction } from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { strokePath, type Point } from '@/lib/contract/signing'
import { useAppTheme } from '@/theme/theme'

// Ô ký tay bằng ngón tay. Nét nằm trong bộ nhớ của màn đang mở, không ghi ra máy; nền trắng, mực đen để bản in đọc được ở cả giao
// diện tối. Phải đặt ngoài ScrollView để không tranh thao tác kéo

const INK = '#111111'
const PAPER = '#ffffff'
const HEIGHT = 180

export type SignaturePadHandle = { toPng: () => Promise<string> }

export function SignaturePad({
  ref,
  strokes,
  disabled,
  onChange,
}: {
  ref: Ref<SignaturePadHandle>
  strokes: Point[][]
  disabled: boolean
  onChange: Dispatch<SetStateAction<Point[][]>>
}) {
  const theme = useAppTheme()
  const svg = useRef<Svg>(null)
  const [width, setWidth] = useState(0)

  useImperativeHandle(
    ref,
    () => ({
      toPng: () =>
        new Promise((resolve, reject) => {
          const failed = () => reject(new Error('Chưa đọc được nét ký. Thử lại.'))
          if (!svg.current) return failed()
          svg.current.toDataURL((base64) => (base64 ? resolve(base64) : failed()))
        }),
    }),
    [],
  )

  const pointOf = (e: GestureResponderEvent): Point => ({
    x: Math.min(Math.max(e.nativeEvent.locationX, 0), width),
    y: Math.min(Math.max(e.nativeEvent.locationY, 0), HEIGHT),
  })
  const start = (e: GestureResponderEvent) => {
    const point = pointOf(e)
    onChange((all) => [...all, [point]])
  }
  const move = (e: GestureResponderEvent) => {
    const point = pointOf(e)
    onChange((all) => [...all.slice(0, -1), [...(all.at(-1) ?? []), point]])
  }

  return (
    <View
      accessible
      accessibilityLabel={strokes.length ? 'Ô ký tay, đã có nét ký' : 'Ô ký tay, chưa có nét ký'}
      style={[styles.pad, { borderColor: theme.border }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !disabled}
      onMoveShouldSetResponder={() => !disabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={start}
      onResponderMove={move}
    >
      <Svg ref={svg} width="100%" height={HEIGHT} pointerEvents="none">
        <Rect x={0} y={0} width="100%" height="100%" fill={PAPER} />
        {strokes.map((points, i) => (
          <Path
            key={i}
            d={strokePath(points)}
            stroke={INK}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </Svg>
      {strokes.length === 0 ? (
        <View style={styles.hintBox} pointerEvents="none">
          <Text style={styles.hint}>Ký tên vào đây</Text>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { height: HEIGHT + 2, borderWidth: 1, borderRadius: 6, overflow: 'hidden', backgroundColor: PAPER },
  hintBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 15, color: '#767676' },
})
