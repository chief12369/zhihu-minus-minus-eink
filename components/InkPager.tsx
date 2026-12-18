import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { INK, PAPER } from '@/constants/inkTheme';
import { inkTurnTranslate, useInkPageTurn } from '@/hooks/useInkPageTurn';
import { usePagingGesture } from '@/hooks/useScreenPaging';

export interface InkPagerHandle {
  /** 回到第一页（刷新 / 点击当前 tab 时使用） */
  scrollToTop: () => void;
  /** 当前页码 */
  getIndex: () => number;
  /** 按方向翻一页（1 下一页 / -1 上一页） */
  flip: (direction: 1 | -1) => void;
}

export interface InkPagerRenderInfo {
  /** 当前一屏的高度（dp），页面必须填满这个高度 */
  pageHeight: number;
  isCurrent: boolean;
  /** 当前页序号（从 0 开始） */
  index: number;
  /** 总页数 */
  total: number;
}

export interface InkPagerProps<T> {
  pages: T[];
  getKey: (page: T, index: number) => string;
  renderPage: (
    page: T,
    index: number,
    info: InkPagerRenderInfo,
  ) => React.ReactElement;
  /** 第一页继续下滑时触发（下拉刷新） */
  onRefresh?: () => void | Promise<void>;
  isRefreshing?: boolean;
  /** 翻到接近尾部时触发（加载下一页数据） */
  onEndReached?: () => void;
  /** 左右点按翻页区的底部避让高度（dp）：留给展开按钮 / 底部导航 */
  tapZoneBottomInset?: number;
  /** 点按屏幕中间区域（打开当前页内容）；不传则中间不响应 */
  onCenterPress?: (index: number) => void;
}

type InkPagerComponent = <T>(
  props: InkPagerProps<T> & { ref?: React.Ref<InkPagerHandle> },
) => React.ReactElement;

function InkPagerInner<T>(
  props: InkPagerProps<T>,
  forwardedRef: React.Ref<InkPagerHandle>,
) {
  const {
    pages,
    getKey,
    renderPage,
    onRefresh,
    isRefreshing,
    onEndReached,
    tapZoneBottomInset = 0,
    onCenterPress,
  } = props;

  const [size, setSize] = useState({ w: 0, h: 0 });
  const [index, setIndex] = useState(0);

  // 墨水屏翻页过渡（书页滑动 / 墨闪刷新 / 无动画，可在设置里切换）
  const {
    turn,
    progress: turnProgress,
    flash: turnFlash,
    begin: beginTurn,
    cancel: cancelTurn,
  } = useInkPageTurn(size.h);

  const indexRef = useRef(0);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const getKeyRef = useRef(getKey);
  getKeyRef.current = getKey;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const onEndReachedRef = useRef(onEndReached);
  onEndReachedRef.current = onEndReached;

  // 已经完成首帧布局（预渲染就绪）的页面 key
  const readyKeysRef = useRef<Set<string>>(new Set());
  // 等待目标页就绪后再翻页的请求
  const pendingRef = useRef<{ key: string; dir: 1 | -1 } | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPending = useCallback(() => {
    pendingRef.current = null;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const commit = useCallback(
    (nextIndex: number) => {
      const list = pagesRef.current;
      const cur = indexRef.current;
      if (nextIndex < 0 || nextIndex >= list.length) return;
      if (nextIndex === cur) return;
      const dir: 1 | -1 = nextIndex > cur ? 1 : -1;
      // 动画进行中会被 beginTurn 忽略；此时不推进页码
      beginTurn(cur, nextIndex, dir, () => {
        if (indexRef.current === nextIndex) return;
        indexRef.current = nextIndex;
        setIndex(nextIndex);
      });
      if (nextIndex >= list.length - 2) {
        onEndReachedRef.current?.();
      }
    },
    [beginTurn],
  );

  const requestFlip = useCallback(
    (dir: 1 | -1) => {
      const cur = indexRef.current;
      const list = pagesRef.current;
      const next = cur + dir;
      if (next < 0) {
        onRefreshRef.current?.();
        return;
      }
      if (next >= list.length) return;
      const key = getKeyRef.current(list[next], next);
      if (readyKeysRef.current.has(key)) {
        clearPending();
        commit(next);
        return;
      }
      // 目标页还没就绪（尚未完成整屏布局）：挂起，等 onLayout 后立刻切换
      clearPending();
      pendingRef.current = { key, dir };
      pendingTimerRef.current = setTimeout(() => {
        const pending = pendingRef.current;
        pendingRef.current = null;
        pendingTimerRef.current = null;
        if (pending) commit(indexRef.current + pending.dir);
      }, 320);
    },
    [clearPending, commit],
  );

  const handlePageLayout = useCallback(
    (key: string) => {
      readyKeysRef.current.add(key);
      const pending = pendingRef.current;
      if (pending && pending.key === key) {
        clearPending();
        commit(indexRef.current + pending.dir);
      }
    },
    [clearPending, commit],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((previous) =>
      Math.abs(previous.w - width) < 0.5 && Math.abs(previous.h - height) < 0.5
        ? previous
        : { w: width, h: height },
    );
  }, []);

  // 首页内容变化（例如下拉刷新换了新数据）时自动回到第一页
  const firstKey = pages.length > 0 ? getKey(pages[0], 0) : null;
  const firstKeyRef = useRef<string | null>(firstKey);
  useEffect(() => {
    if (firstKey === firstKeyRef.current) return;
    firstKeyRef.current = firstKey;
    clearPending();
    cancelTurn();
    indexRef.current = 0;
    setIndex(0);
    readyKeysRef.current.clear();
  }, [firstKey, clearPending, cancelTurn]);

  // 数据变短时把页码夹回范围内
  useEffect(() => {
    if (indexRef.current >= pages.length && pages.length > 0) {
      cancelTurn();
      const next = pages.length - 1;
      indexRef.current = next;
      setIndex(next);
    }
  }, [pages.length, cancelTurn]);

  // 清掉已经不在列表里的 key，避免 ready 集合无限增长
  useEffect(() => {
    if (pages.length === 0) {
      readyKeysRef.current.clear();
      return;
    }
    const valid = new Set<string>();
    pages.forEach((page, i) => valid.add(getKey(page, i)));
    readyKeysRef.current.forEach((key) => {
      if (!valid.has(key)) readyKeysRef.current.delete(key);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  useImperativeHandle(
    forwardedRef,
    () => ({
      scrollToTop: () => {
        clearPending();
        cancelTurn();
        if (indexRef.current !== 0) {
          indexRef.current = 0;
          setIndex(0);
        }
      },
      getIndex: () => indexRef.current,
      flip: (direction: 1 | -1) => requestFlip(direction),
    }),
    [cancelTurn, clearPending, requestFlip],
  );

  const gesture = usePagingGesture({
    enabled: size.h > 0 && pages.length > 0,
    onFlip: requestFlip,
  });

  const windowIndices: number[] = [];
  if (size.h > 0 && pages.length > 0) {
    const from = Math.max(0, index - 1);
    const to = Math.min(pages.length - 1, index + 1);
    for (let i = from; i <= to; i += 1) windowIndices.push(i);
  }

  const incomingY = inkTurnTranslate(turn, turnProgress, size.h);

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={styles.container}
        onLayout={handleLayout}
      >
        {windowIndices.map((pageIndex) => {
          const page = pages[pageIndex];
          if (page === undefined) return null;
          const key = getKey(page, pageIndex);
          const isCurrent = pageIndex === index;
          const isIncoming = turn != null && pageIndex === turn.to;
          const isOutgoing = turn != null && pageIndex === turn.from;
          // 过渡期间：旧页原地不动被新页盖住；新页从屏外滑入后落位
          const top = isOutgoing ? 0 : (pageIndex - index) * size.h;
          const zIndex = isIncoming ? 3 : isOutgoing ? 2 : 0;
          return (
            <Animated.View
              key={key}
              pointerEvents={isCurrent ? 'auto' : 'none'}
              onLayout={() => handlePageLayout(key)}
              style={[
                styles.page,
                {
                  top,
                  height: size.h,
                  zIndex,
                },
                isIncoming && incomingY != null
                  ? { transform: [{ translateY: incomingY }] }
                  : null,
              ]}
            >
              {renderPage(page, pageIndex, {
                pageHeight: size.h,
                isCurrent,
                index: pageIndex,
                total: pages.length,
              })}
              {isIncoming ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.turnEdge,
                    turn?.dir === 1 ? styles.turnEdgeTop : styles.turnEdgeBottom,
                  ]}
                />
              ) : null}
            </Animated.View>
          );
        })}

        {/* 墨闪刷新：整屏黑幕，在切页瞬间压满再退去 */}
        <Animated.View
          pointerEvents="none"
          style={[styles.flashCurtain, { opacity: turnFlash }]}
        />

        {/* 左侧 26%：上一页 */}
        <Pressable
          accessibilityLabel="上一页"
          onPress={() => requestFlip(-1)}
          style={[
            styles.tapZone,
            { left: 0, width: '26%', bottom: tapZoneBottomInset },
          ]}
        />
        {/* 中间 48%：打开当前内容 */}
        {onCenterPress ? (
          <Pressable
            accessibilityLabel="展开当前内容"
            onPress={() => onCenterPress(indexRef.current)}
            style={[
              styles.tapZone,
              { left: '26%', right: '26%', bottom: tapZoneBottomInset },
            ]}
          />
        ) : null}
        {/* 右侧 26%：下一页 */}
        <Pressable
          accessibilityLabel="下一页"
          onPress={() => requestFlip(1)}
          style={[
            styles.tapZone,
            { right: 0, width: '26%', bottom: tapZoneBottomInset },
          ]}
        />
        {/* 底部「展开全文」大按钮点按区：铺在书页页脚之上，保证点击稳定 */}
        {onCenterPress ? (
          <Pressable
            accessibilityLabel="展开全文"
            accessibilityRole="button"
            onPress={() => onCenterPress(indexRef.current)}
            style={[
              styles.expandZone,
              { bottom: tapZoneBottomInset + 2 },
            ]}
          />
        ) : null}
        {isRefreshing ? (
          <View pointerEvents="none" style={styles.refreshBadgeWrap}>
            <View style={styles.refreshBadge}>
              <View style={styles.refreshDot} />
              <Text style={styles.refreshBadgeText}>正在刷新…</Text>
            </View>
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

export const InkPager = forwardRef(InkPagerInner) as unknown as InkPagerComponent;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: PAPER,
  },
  page: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: PAPER,
    overflow: 'hidden',
  },
  turnEdge: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: INK,
  },
  turnEdgeTop: {
    top: 0,
  },
  turnEdgeBottom: {
    bottom: 0,
  },
  flashCurtain: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: INK,
    zIndex: 40,
  },
  tapZone: {
    position: 'absolute',
    top: 0,
    backgroundColor: 'transparent',
    zIndex: 10,
  },
  expandZone: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 76,
    backgroundColor: 'transparent',
    zIndex: 30,
  },
  refreshBadgeWrap: {
    position: 'absolute',
    top: 84,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  refreshBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PAPER,
    borderWidth: 1.5,
    borderColor: INK,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  refreshDot: {
    width: 8,
    height: 8,
    backgroundColor: INK,
    marginRight: 8,
  },
  refreshBadgeText: {
    color: INK,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
});
