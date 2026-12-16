import {
  FlashList as ShopifyFlashList,
  type FlashListProps,
  type FlashListRef,
} from '@shopify/flash-list';
import {
  forwardRef,
  type ReactElement,
  type Ref,
  useCallback,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import {
  computeFlipTarget,
  type PagingMetrics,
  usePagingGesture,
} from '@/hooks/useScreenPaging';

type PagedFlashListComponent = <T>(
  props: FlashListProps<T> & { ref?: Ref<FlashListRef<T>> },
) => ReactElement;

function PagedFlashListInner<T>(
  props: FlashListProps<T>,
  forwardedRef: Ref<FlashListRef<T>>,
) {
  const innerRef = useRef<FlashListRef<T>>(null);
  // 横向列表不参与纵向整屏翻页。
  const pagingEnabled = !props.horizontal;
  const metrics = useRef<PagingMetrics>({
    viewportH: 0,
    contentH: 0,
    offset: 0,
  });

  // 对外暴露原始 FlashList 实例的全部方法（scrollToOffset / scrollToIndex /
  // recomputeViewableItems 等），调用方无感知。
  useImperativeHandle(
    forwardedRef,
    () =>
      new Proxy({} as FlashListRef<T>, {
        get(_target, prop) {
          const instance = innerRef.current as unknown as Record<
            PropertyKey,
            unknown
          > | null;
          if (!instance) {
            if (prop === 'scrollToIndex') return () => Promise.resolve();
            return () => undefined;
          }
          if (prop === 'scrollToOffset') {
            return (params: { offset?: number } | undefined) => {
              // 外部主动跳转（如点首页回顶）时同步内部偏移记录，
              // 真实偏移以随后的 onScroll 事件为准。
              if (params && typeof params.offset === 'number') {
                metrics.current.offset = Math.max(0, params.offset);
              }
              (instance.scrollToOffset as (p: unknown) => void)(params);
            };
          }
          const value = instance[prop];
          return typeof value === 'function'
            ? (value as (...args: unknown[]) => unknown).bind(instance)
            : value;
        },
      }),
    [],
  );

  const { onScroll, onContentSizeChange } = props;

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const native = event.nativeEvent;
      if (native) {
        metrics.current.offset = native.contentOffset.y;
        metrics.current.contentH = native.contentSize.height;
        if (native.layoutMeasurement?.height > 0) {
          metrics.current.viewportH = native.layoutMeasurement.height;
        }
      }
      if (typeof onScroll === 'function') onScroll(event);
    },
    [onScroll],
  );

  const handleContentSizeChange = useCallback(
    (w: number, h: number) => {
      metrics.current.contentH = h;
      const max = Math.max(0, h - metrics.current.viewportH);
      if (metrics.current.offset > max) metrics.current.offset = max;
      if (typeof onContentSizeChange === 'function') {
        onContentSizeChange(w, h);
      }
    },
    [onContentSizeChange],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const h = event.nativeEvent.layout.height;
    metrics.current.viewportH = h;
    const max = Math.max(0, metrics.current.contentH - h);
    if (metrics.current.offset > max) metrics.current.offset = max;
  }, []);

  const flip = useCallback((direction: 1 | -1) => {
    const target = computeFlipTarget(metrics.current, direction);
    if (target == null) return;
    metrics.current.offset = target;
    innerRef.current?.scrollToOffset({ offset: target, animated: false });
  }, []);

  const gesture = usePagingGesture({ enabled: pagingEnabled, onFlip: flip });

  const list = (
    <ShopifyFlashList
      {...props}
      {...(pagingEnabled
        ? {
            scrollEnabled: false,
            onScroll: handleScroll,
            onContentSizeChange: handleContentSizeChange,
          }
        : null)}
      ref={innerRef}
    />
  );

  if (!pagingEnabled) return list;

  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={styles.fill} onLayout={handleLayout}>
        {list}
      </View>
    </GestureDetector>
  );
}

/**
 * 整屏翻页版 FlashList。用法与原组件完全一致，可直接替换 import：
 *   import { PagedFlashList as FlashList } from '@/components/PagedFlashList';
 */
export const PagedFlashList = forwardRef(
  PagedFlashListInner,
) as unknown as PagedFlashListComponent;

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
