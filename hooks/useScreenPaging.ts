import { useCallback, useMemo, useRef } from 'react';
import {
  Dimensions,
  type LayoutChangeEvent,
  PixelRatio,
  type ScrollView,
} from 'react-native';
import {
  type ComposedGesture,
  Gesture,
  type GestureType,
} from 'react-native-gesture-handler';

export interface PagingMetrics {
  /** 滚动容器可视高度（一屏高度） */
  viewportH: number;
  /** 内容总高度 */
  contentH: number;
  /** 当前滚动偏移 */
  offset: number;
}

/** 手势至少移动多少逻辑像素才视为滑动翻页（放宽一点，避免轻点时的抖动被误判为滑动而吞掉点击） */
const SWIPE_ACTIVATE_DP = 20;
/** 松手时位移或速度超过阈值才翻页，否则视为未翻页 */
const SWIPE_DISTANCE_DP = 26;
const SWIPE_VELOCITY = 250;
/** 左右滑动（如回答页切换下一个回答）的激活 / 生效阈值 */
const HSWIPE_ACTIVATE_DP = 20;
const HSWIPE_DISTANCE_DP = 32;
const HSWIPE_VELOCITY = 300;
/** 正文重叠翻页：每行参考行高（dp，未含系统字体缩放） */
const OVERLAP_LINE_HEIGHT_DP = 28;
/** 默认不再保留重叠行（回答/文章正文已改为真分页；剩余的滚动翻页页按整屏对齐） */
const DEFAULT_OVERLAP_LINES = 0;

/**
 * 计算翻页目标偏移：永远落在 0、H、2H … 、maxOffset 这些整屏边界上。
 * direction = 1 下一屏，-1 上一屏；已到尽头返回 null。
 */
export function computeFlipTarget(
  metrics: PagingMetrics,
  direction: 1 | -1,
): number | null {
  const { viewportH, contentH, offset } = metrics;
  if (viewportH <= 1) return null;
  const max = Math.max(0, contentH - viewportH);
  if (max <= 1) return null;

  if (direction > 0) {
    if (offset >= max - 0.5) return null;
    const next = (Math.floor(offset / viewportH + 1e-3) + 1) * viewportH;
    const target = Math.min(max, next);
    return target > offset + 0.5 ? target : null;
  }

  if (offset <= 0.5) return null;
  let target: number;
  if (offset >= max - 0.5) {
    // 当前停在内容底部的“最后半屏”，上一屏取最后一个完整倍数边界
    target = Math.max(0, (Math.ceil(max / viewportH - 1e-3) - 1) * viewportH);
  } else {
    target = Math.floor((offset - 0.5) / viewportH) * viewportH;
  }
  target = Math.max(0, Math.min(target, max));
  return target < offset - 0.5 ? target : null;
}

/**
 * 生成“划一下硬切”的手势：纵向滑动超过阈值即触发翻页；
 * 可选的轻点（tap）由 getTapDirection 返回翻页方向（返回 null 表示该点不翻页）。
 */
export function usePagingGesture(params: {
  enabled: boolean;
  onFlip: (direction: 1 | -1) => void;
  /** 传入即启用“点一下翻页”，返回 1 下一页 / -1 上一页 / null 不处理 */
  getTapDirection?: (x: number, y: number) => 1 | -1 | null;
  /** 传入即启用“左右滑动”，左滑传 1 / 右滑传 -1（例如回答页切换回答） */
  onHorizontalFlip?: (direction: 1 | -1) => void;
}) {
  const onFlipRef = useRef(params.onFlip);
  onFlipRef.current = params.onFlip;
  const tapDirRef = useRef(params.getTapDirection);
  tapDirRef.current = params.getTapDirection;
  const useTap = Boolean(params.getTapDirection);
  const onHorizontalRef = useRef(params.onHorizontalFlip);
  onHorizontalRef.current = params.onHorizontalFlip;
  const useHorizontal = Boolean(params.onHorizontalFlip);

  return useMemo(() => {
    let pan: GestureType | ComposedGesture;
    if (useHorizontal) {
      // 同时支持上下翻屏与左右切换：按手指主要移动方向判定，避免斜向误触
      pan = Gesture.Pan()
        .enabled(params.enabled)
        .activeOffsetX([-HSWIPE_ACTIVATE_DP, HSWIPE_ACTIVATE_DP])
        .activeOffsetY([-SWIPE_ACTIVATE_DP, SWIPE_ACTIVATE_DP])
        .runOnJS(true)
        .onEnd((event) => {
          const dx = event.translationX;
          const dy = event.translationY;
          const adx = Math.abs(dx);
          const ady = Math.abs(dy);
          if (adx > ady) {
            const vx = event.velocityX;
            if (dx <= -HSWIPE_DISTANCE_DP || vx <= -HSWIPE_VELOCITY) {
              onHorizontalRef.current?.(1);
            } else if (dx >= HSWIPE_DISTANCE_DP || vx >= HSWIPE_VELOCITY) {
              onHorizontalRef.current?.(-1);
            }
            return;
          }
          const vy = event.velocityY;
          if (dy <= -SWIPE_DISTANCE_DP || vy <= -SWIPE_VELOCITY) {
            onFlipRef.current(1);
          } else if (dy >= SWIPE_DISTANCE_DP || vy >= SWIPE_VELOCITY) {
            onFlipRef.current(-1);
          }
        });
    } else {
      pan = Gesture.Pan()
        .enabled(params.enabled)
        .activeOffsetY([-SWIPE_ACTIVATE_DP, SWIPE_ACTIVATE_DP])
        .failOffsetX([-24, 24])
        .runOnJS(true)
        .onEnd((event) => {
          const dy = event.translationY;
          const vy = event.velocityY;
          if (dy <= -SWIPE_DISTANCE_DP || vy <= -SWIPE_VELOCITY) {
            onFlipRef.current(1);
          } else if (dy >= SWIPE_DISTANCE_DP || vy >= SWIPE_VELOCITY) {
            onFlipRef.current(-1);
          }
        });
    }

    if (!useTap) return pan;

    const tap = Gesture.Tap()
      .maxDuration(300)
      .maxDistance(12)
      .runOnJS(true)
      .onEnd((event, success) => {
        if (!success) return;
        const resolve = tapDirRef.current;
        if (!resolve) return;
        const direction = resolve(event.x, event.y);
        if (!direction) return;
        onFlipRef.current(direction);
      });

    return Gesture.Exclusive(pan, tap);
  }, [params.enabled, useTap, useHorizontal]);
}

export interface ScrollPagingOptions {
  /** 是否启用“点一下翻页”（左/右分页，默认左 35% 上一页，其余下一页） */
  tapToNext?: boolean;
  /** 允许点按翻页的纵向区域（相对手势容器坐标，单位 dp）；不传则整块区域都生效 */
  getTapZone?: () => { top: number; bottom: number } | null;
  /** 左侧视为“上一页”的宽度比例，默认 0.35 */
  tapPrevLeftRatio?: number;
  /** 左右滑动回调：左滑传 1 / 右滑传 -1（例如回答页切换回答） */
  onHorizontalFlip?: (direction: 1 | -1) => void;
  /**
   * 正文重叠翻页：翻下一页时保留上一屏底部 N 行在下一屏顶部（默认 3 行）。
   * 首页（偏移 0）与最后一屏仍完整对齐显示；传 0 关闭重叠。
   */
  overlapLines?: number;
}

/**
 * ScrollView 系列（ScrollView / Animated.ScrollView / Reanimated.ScrollView）的
 * 硬切整屏翻页：禁用原生跟手滚动，由手势拦截纵向滑动并瞬移一屏（animated: false）。
 */
export function useScrollViewPaging<
  T extends Pick<ScrollView, 'scrollTo'> = ScrollView,
>(externalRef?: React.RefObject<T | null>, options?: ScrollPagingOptions) {
  const internalRef = useRef<T>(null);
  const ref = externalRef ?? internalRef;
  const metrics = useRef<PagingMetrics>({
    viewportH: 0,
    contentH: 0,
    offset: 0,
  });

  const overlapLinesRef = useRef(options?.overlapLines ?? DEFAULT_OVERLAP_LINES);
  overlapLinesRef.current = options?.overlapLines ?? DEFAULT_OVERLAP_LINES;

  const flip = useCallback(
    (direction: 1 | -1) => {
      const { viewportH, contentH, offset } = metrics.current;
      if (viewportH <= 1) return;
      const max = Math.max(0, contentH - viewportH);
      if (max <= 1) return;
      const fontScale = PixelRatio.getFontScale() || 1;
      const overlapLines = Math.max(0, overlapLinesRef.current);
      const overlap = Math.min(
        overlapLines * OVERLAP_LINE_HEIGHT_DP * fontScale,
        viewportH * 0.45,
      );
      const step = Math.max(1, viewportH - overlap);
      let target: number;
      if (direction > 0) {
        // 下一页：向前 step（= 一屏 - 3 行）；不足一屏时直接对到内容底部完整显示
        if (offset >= max - 0.5) return;
        const next = (Math.floor(offset / step + 1e-3) + 1) * step;
        target = Math.min(max, next);
        if (target <= offset + 0.5) return;
      } else {
        // 上一页：回退一个 step；从末尾页回到它前面那个整屏网格，到 0 即完整首屏
        if (offset <= 0.5) return;
        const prev =
          offset >= max - 0.5
            ? Math.floor((max - 0.5) / step) * step
            : Math.floor((offset - 0.5) / step) * step;
        target = Math.max(0, prev);
        if (target >= offset - 0.5) return;
      }
      metrics.current.offset = target;
      ref.current?.scrollTo({ y: target, animated: false });
    },
    [ref],
  );

  const tapZoneRef = useRef(options?.getTapZone);
  tapZoneRef.current = options?.getTapZone;
  const tapToNext = Boolean(options?.tapToNext);
  const tapPrevLeftRatio = options?.tapPrevLeftRatio ?? 0.35;
  const getTapDirection = useMemo(
    () =>
      tapToNext
        ? (x: number, y: number): 1 | -1 | null => {
            const zone = tapZoneRef.current?.();
            if (zone && (y < zone.top || y > zone.bottom)) return null;
            const width = Dimensions.get('window').width;
            return x < width * tapPrevLeftRatio ? -1 : 1;
          }
        : undefined,
    [tapToNext, tapPrevLeftRatio],
  );

  const gesture = usePagingGesture({
    enabled: true,
    onFlip: flip,
    getTapDirection,
    onHorizontalFlip: options?.onHorizontalFlip,
  });

  // 同步真实滚动偏移（例如被无障碍服务等外部方式滚动后，下次翻页仍能正确吸附）
  const syncOffset = useCallback((y: number) => {
    if (typeof y === 'number' && !Number.isNaN(y)) {
      metrics.current.offset = Math.max(0, y);
    }
  }, []);

  const scrollProps = useMemo(
    () => ({
      scrollEnabled: false,
      scrollEventThrottle: 16,
      onScroll: (event: {
        nativeEvent: { contentOffset: { y: number } };
      }) => {
        syncOffset(event.nativeEvent.contentOffset.y);
      },
      onLayout: (event: LayoutChangeEvent) => {
        const h = event.nativeEvent.layout.height;
        metrics.current.viewportH = h;
        const max = Math.max(0, metrics.current.contentH - h);
        if (metrics.current.offset > max) metrics.current.offset = max;
      },
      onContentSizeChange: (_w: number, h: number) => {
        metrics.current.contentH = h;
        const max = Math.max(0, h - metrics.current.viewportH);
        if (metrics.current.offset > max) metrics.current.offset = max;
      },
    }),
    [],
  );

  return { ref, gesture, scrollProps, flip, syncOffset };
}
