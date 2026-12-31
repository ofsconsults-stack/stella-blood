import { useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useLook } from '../look.tsx'

/** Stella's star. The violet half is thought, the green half is speech. It glows while Stella works. */
export function Star({ size = 28, working = false }: { size?: number; working?: boolean }) {
  const { colors } = useLook()
  const glow = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!working) return
    let loop: Animated.CompositeAnimation | null = null
    let ended = false
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced || ended) return
      loop = Animated.loop(Animated.sequence([0.45, 1].map((toValue) => Animated.timing(glow, { toValue, duration: 700, useNativeDriver: true }))))
      loop.start()
    }, () => {})
    return () => { ended = true; loop?.stop(); glow.setValue(1) }
  }, [working, glow])
  return (
    <Animated.View style={{ opacity: glow }} aria-hidden>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Path fill={colors.violet} d="M48 4 37 37 4 50h44z" /><Path fill={colors.violetShade} d="M48 96 37 63 4 50h44z" />
        <Path fill={colors.greenLit} d="M52 4l11 33 33 13H52z" /><Path fill={colors.green} d="M52 96l11-33 33-13H52z" />
      </Svg>
    </Animated.View>
  )
}
