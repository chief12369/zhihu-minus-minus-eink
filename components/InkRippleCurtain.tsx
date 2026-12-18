import React, { useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { INK, PAPER } from '@/constants/inkTheme';
import { inkRippleTranslate } from '@/hooks/useInkPageTurn';

export interface InkRippleCurtainProps {
  /** 0 = 完全在起始侧屏外；0.5 = 整屏盖满（此刻切页）；1 = 完全滑出到另一侧 */
  progress: Animated.Value;
  /** 1 = 下一页（自右向左刷）/ -1 = 上一页（自左向右刷） */
  dir: 1 | -1;
  width: number;
  height: number;
}

/** 波纹横向切成的列数：每列各自起伏、拼成一条连续的黑白波浪带 */
const WAVE_COLUMNS = 16;

/** 一条墨带：中线位置、最大厚度、起伏幅度、相位（弧度）、整屏宽度内的周期数 */
interface WaveSpec {
  center: number;
  thickness: number;
  amplitude: number;
  phase: number;
  cycles: number;
}

/**
 * 仿掌阅 Air3 Pro / Kindle 的“水波纹”分条刷新：
 * 一块纸白不透明的幕布，上面有 3 条上下起伏的墨带（主波 + 两道涟漪回波）。
 * 幕布被 progress 推出横移：盖住旧页 → 盖满整屏的瞬间切页 → 继续滑出露出新页。
 * 全部是静态 View + 单层 translateX（native driver），不依赖 Skia / 灰度渐变，
 * 10fps 墨水屏上每帧都是硬边黑白大色块，不会糊成灰。
 */
export function InkRippleCurtain({
  progress,
  dir,
  width,
  height,
}: InkRippleCurtainProps) {
  const translateX = useMemo(
    () => inkRippleTranslate(progress, dir, width),
    [dir, progress, width],
  );

  const columns = useMemo(() => {
    if (width <= 0 || height <= 0) return [];
    const waves: WaveSpec[] = [
      // 主波：厚实的一道墨浪
      { center: 0.48, thickness: 0.3, amplitude: 0.12, phase: 0.4, cycles: 1 },
      // 回波：主波下方一道细浪
      { center: 0.74, thickness: 0.07, amplitude: 0.06, phase: 2.1, cycles: 1 },
      // 浪尖：上方一道更细的浪
      { center: 0.21, thickness: 0.04, amplitude: 0.05, phase: 3.6, cycles: 1 },
    ];
    const colW = width / WAVE_COLUMNS;
    const out: Array<{
      key: string;
      left: number;
      top: number;
      width: number;
      height: number;
    }> = [];
    for (let i = 0; i < WAVE_COLUMNS; i += 1) {
      // 用每一列的横向位置采样连续正弦，相邻列自然接成波浪轮廓
      const t = (i + 0.5) / WAVE_COLUMNS;
      for (let w = 0; w < waves.length; w += 1) {
        const wave = waves[w];
        const angle = wave.phase + t * Math.PI * 2 * wave.cycles;
        const mid = height * (wave.center + wave.amplitude * 0.5 * Math.sin(angle));
        const half =
          height * 0.5 * wave.thickness +
          height * wave.amplitude * 0.45 * Math.sin(angle + 1.1);
        const top = Math.max(-1, mid - Math.max(1, half));
        const bottom = Math.min(height + 1, mid + Math.max(1, half));
        const h = bottom - top;
        if (h <= 0) continue;
        out.push({
          key: `w${w}-c${i}`,
          left: i * colW,
          top,
          // 多给 1dp 重叠，避免相邻列之间露出纸白细缝
          width: colW + 1,
          height: h,
        });
      }
    }
    return out;
  }, [height, width]);

  if (width <= 0 || height <= 0) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.curtain,
        { width, height, transform: [{ translateX }] },
      ]}
    >
      {columns.map((c) => (
        <View
          key={c.key}
          style={{
            position: 'absolute',
            left: c.left,
            top: c.top,
            width: c.width,
            height: c.height,
            backgroundColor: INK,
          }}
        />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  curtain: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 40,
    backgroundColor: PAPER,
    overflow: 'hidden',
    // 幕布前后沿各压一条黑边，扫过时能看到刷新的前沿线
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderColor: INK,
  },
});
