import React, { useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { INK, PAPER, type InkTurnMode } from '@/constants/inkTheme';

/**
 * 水波纹翻页的「纸面幕布」。
 *
 * 不裁剪任何页面内容，只靠一层纸白色幕布做两段式扫过（全程纯 View + SVG，
 * 不依赖 native mask，10fps 墨水屏上每步只更新一次 translate）：
 *   1) phase='in' ：纸面从起始侧扫入，波浪边界一路盖住旧页，progress 0 → 1；
 *                  到 1 时整屏都是纸白，底层在此刻换页（换页动作被纸面完全遮住）。
 *   2) phase='out'：纸面沿同一方向继续扫出，progress 1 → 0，新页被逐步露出来。
 * - wave  ：平滑正弦波浪边界（LiquidSwipe 风格），边界上压一条墨线让波浪更清楚
 * - strips：横向 10 条纸带，各条按正弦错开滑入 / 滑出，边界呈阶梯状（分条刷新思路）
 */

export interface InkRevealCurtainProps {
  mode: InkTurnMode;
  /** 1 = 下一页（自右向左扫）/ -1 = 上一页（自左向右扫） */
  dir: 1 | -1;
  phase: 'in' | 'out';
  /** 0 = 纸面完全退场 / 1 = 纸面铺满整屏 */
  progress: Animated.Value;
  width: number;
  height: number;
}

interface ShapeProps {
  /** 纸面覆盖波浪线的哪一侧：1 = 盖住右侧、边界自右向左扫；-1 = 盖住左侧、边界自左向右扫 */
  sweep: 1 | -1;
  progress: Animated.Value;
  width: number;
  height: number;
}

const WAVE_PHASE = 0.55;
const WAVE_CYCLES = 1.35;
const WAVE_SAMPLES = 40;
const WAVE_PAD = 28;

const STRIP_ROWS = 10;
const STRIP_CYCLES = 1.25;
const STRIP_PHASE = 0.35;
/** 各纸带之间最大的进度延迟（progress 单位，0~1） */
const STRIP_MAX_DELAY = 0.44;

const AnimatedPath = Animated.createAnimatedComponent(Path);

function WaveShape({ sweep, progress, width: W, height: H }: ShapeProps) {
  const geom = useMemo(() => {
    const amp = Math.max(18, Math.min(H * 0.055, W * 0.22));
    const M = amp + WAVE_PAD;
    // 画布横向留出两侧各一个屏宽：波浪线在画布正中，左右两块「纸面半平面」
    // 平移扫过整屏时，纸面始终连着画布一侧的实心区域，不会露出画布自身边界
    const svgW = W * 2 + 2 * M;
    const baseX = W + M;
    const pts: string[] = [];
    for (let i = 0; i <= WAVE_SAMPLES; i += 1) {
      const t = i / WAVE_SAMPLES;
      const y = H * t;
      const x =
        baseX + amp * Math.sin(WAVE_PHASE + t * Math.PI * 2 * WAVE_CYCLES);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const edge = `M ${pts[0]} L ${pts.slice(1).join(' L ')}`;
    const fill =
      sweep === 1
        ? `${edge} L ${svgW},${H} L ${svgW},0 Z`
        : `${edge} L 0,${H} L 0,0 Z`;
    // 波浪中线在屏幕上的横坐标：sweep=1 时从 W+amp（屏外右侧）扫到 -amp（屏外左侧）；
    // sweep=-1 时反向。translate 作用于整块画布，需减去中线在画布里的横坐标 baseX。
    const tx0 = sweep === 1 ? W + amp - baseX : -amp - baseX;
    const tx1 = sweep === 1 ? -amp - baseX : W + amp - baseX;
    return { svgW, fill, edge, tx0, tx1 };
  }, [sweep, H, W]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [geom.tx0, geom.tx1],
    extrapolate: 'clamp',
  });
  // 铺满 / 退场瞬间波浪线已在屏外，墨线顺手隐去，收尾是干净的一整屏纸白
  const edgeOpacity = progress.interpolate({
    inputRange: [0, 0.985, 1],
    outputRange: [1, 1, 0],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      style={[
        styles.waveLayer,
        { width: geom.svgW, height: H, transform: [{ translateX }] },
      ]}
    >
      <Svg width={geom.svgW} height={H} viewBox={`0 0 ${geom.svgW} ${H}`}>
        <Path d={geom.fill} fill={PAPER} />
        <AnimatedPath
          d={geom.edge}
          fill="none"
          stroke={INK}
          strokeWidth={1.6}
          opacity={edgeOpacity}
        />
      </Svg>
    </Animated.View>
  );
}

function StripsShape({ sweep, progress, width: W, height: H }: ShapeProps) {
  const rows = useMemo(() => {
    const rowH = H / STRIP_ROWS;
    const span = 0.99 - STRIP_MAX_DELAY;
    // sweep=1：纸带藏在右侧屏外，向左滑入；sweep=-1：藏在左侧，向右滑入
    const hiddenX = sweep === 1 ? W : -W;
    const out: Array<{
      i: number;
      top: number;
      height: number;
      tx: Animated.AnimatedInterpolation<number>;
    }> = [];
    for (let i = 0; i < STRIP_ROWS; i += 1) {
      const wave =
        0.5 +
        0.5 *
          Math.sin(STRIP_PHASE + (i / STRIP_ROWS) * Math.PI * 2 * STRIP_CYCLES);
      const delay = 0.002 + STRIP_MAX_DELAY * wave;
      const tx = progress.interpolate({
        inputRange: [0, delay, delay + span, 1],
        outputRange: [hiddenX, hiddenX, 0, 0],
        extrapolate: 'clamp',
      });
      out.push({ i, top: i * rowH, height: rowH + 1, tx });
    }
    return out;
  }, [sweep, H, W, progress]);

  return (
    <>
      {rows.map((r) => (
        <Animated.View
          key={r.i}
          style={[
            styles.stripRow,
            {
              top: r.top,
              width: W,
              height: r.height,
              transform: [{ translateX: r.tx }],
            },
          ]}
        />
      ))}
    </>
  );
}

export function InkRevealCurtain({
  mode,
  dir,
  phase,
  progress,
  width,
  height,
}: InkRevealCurtainProps) {
  if (mode !== 'wave' && mode !== 'strips') return null;
  if (width <= 0 || height <= 0) return null;
  // 扫入时沿翻页方向扫；扫出时换到另一侧几何上（纸面从同侧继续扫出，边界方向不变）
  const sweep: 1 | -1 = phase === 'in' ? dir : ((-dir) as 1 | -1);
  return (
    <View
      pointerEvents="none"
      style={[styles.curtain, { width, height }]}
    >
      {mode === 'strips' ? (
        <StripsShape
          sweep={sweep}
          progress={progress}
          width={width}
          height={height}
        />
      ) : (
        <WaveShape
          sweep={sweep}
          progress={progress}
          width={width}
          height={height}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  curtain: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    zIndex: 35,
  },
  waveLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  stripRow: {
    position: 'absolute',
    left: 0,
    backgroundColor: PAPER,
  },
});
