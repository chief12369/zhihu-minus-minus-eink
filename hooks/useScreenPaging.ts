import { useCallback, useRef } from 'react';
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from 'react-native';

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

export interface ScreenPagingHandlers {
  onScrollBeginDrag: (event: ScrollEvent) => void;
  onScrollEndDrag: (event: ScrollEvent) => void;
  onMomentumScrollEnd: (event: ScrollEvent) => void;
}

/** 手指至少要移动多少像素才算一次“翻页”意图，否则视为误触回弹。 */
const MIN_SWIPE_PX = 14;
/** 或者移动超过一屏高度的这个比例也算翻页。 */
const MIN_SWIPE_RATIO = 0.04;

function clampTarget(page: number, pageHeight: number, maxOffset: number) {
  'worklet';
  if (pageHeight <= 0 || page <= 0) return 0;
  const target = page * pageHeight;
  return target >= maxOffset ? maxOffset : target;
}

/**
 * 将任意纵向滚动容器改造成“整屏吸附翻页”：
 * 每次滑动翻一屏，松手后吸附到整屏边界；以为单位逐页前进/后退。
 * 无论内容多高，落点永远是 0、H、2H …（最后一页对齐内容底部）。
 *
 * 通过 onScrollBeginDrag / onScrollEndDrag / onMomentumScrollEnd 三个
 * 原生滚动回调工作，不依赖 onScroll，因此不会干扰页面已有的滚动动画逻辑。
 */
export function useScreenPaging(
  scrollTo: (offset: number, animated: boolean) => void,
  enabled = true,
): ScreenPagingHandlers {
  const scrollToRef = useRef(scrollTo);
  scrollToRef.current = scrollTo;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const dragStart = useRef({ offset: 0, page: 0 });

  const onScrollBeginDrag = useCallback((event: ScrollEvent) => {
    if (!enabledRef.current) return;
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    const pageHeight = layoutMeasurement.height;
    const page =
      pageHeight > 0 ? Math.round(contentOffset.y / pageHeight) : 0;
    dragStart.current = { offset: contentOffset.y, page };
  }, []);

  const onScrollEndDrag = useCallback((event: ScrollEvent) => {
    if (!enabledRef.current) return;
    const { contentOffset, layoutMeasurement, contentSize } =
      event.nativeEvent;
    const pageHeight = layoutMeasurement.height;
    if (pageHeight <= 0) return;

    const y = contentOffset.y;
    const maxOffset = Math.max(0, contentSize.height - pageHeight);
    const start = dragStart.current;
    const delta = y - start.offset;

    // 顶部下拉刷新 / 回弹：交给原生下拉刷新处理，不干预。
    if (y <= 0 && delta <= 0) return;

    const threshold = Math.max(MIN_SWIPE_PX, pageHeight * MIN_SWIPE_RATIO);
    let target: number;
    if (Math.abs(delta) < threshold) {
      // 轻点或轻微拖动：回到拖动开始时所处的整屏边界。
      target = clampTarget(start.page, pageHeight, maxOffset);
    } else {
      const direction = delta > 0 ? 1 : -1;
      const steps = Math.max(1, Math.round(Math.abs(delta) / pageHeight));
      target = clampTarget(
        start.page + direction * steps,
        pageHeight,
        maxOffset,
      );
    }

    if (Math.abs(target - y) > 0.5) {
      scrollToRef.current(target, false);
    }
  }, []);

  const onMomentumScrollEnd = useCallback((event: ScrollEvent) => {
    if (!enabledRef.current) return;
    const { contentOffset, layoutMeasurement, contentSize } =
      event.nativeEvent;
    const pageHeight = layoutMeasurement.height;
    if (pageHeight <= 0) return;

    const y = contentOffset.y;
    const maxOffset = Math.max(0, contentSize.height - pageHeight);
    if (y <= 0 || maxOffset <= 0) return;

    const page = Math.round(y / pageHeight);
    const target = clampTarget(page, pageHeight, maxOffset);
    if (Math.abs(target - y) > 1) {
      scrollToRef.current(target, false);
    }
  }, []);

  return { onScrollBeginDrag, onScrollEndDrag, onMomentumScrollEnd };
}

/**
 * ScrollView 系列（ScrollView / Animated.ScrollView / Reanimated.ScrollView）接入整屏翻页。
 */
export function useScrollViewPaging<
  T extends Pick<ScrollView, 'scrollTo'> = ScrollView,
>(externalRef?: React.RefObject<T | null>) {
  const internalRef = useRef<T>(null);
  const ref = externalRef ?? internalRef;
  const handlers = useScreenPaging(
    useCallback(
      (offset: number, animated: boolean) => {
        ref.current?.scrollTo({ y: offset, animated });
      },
      [ref],
    ),
  );
  return { ref, handlers };
}
