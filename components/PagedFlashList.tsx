import {
  FlashList as ShopifyFlashList,
  type FlashListProps,
  type FlashListRef,
} from '@shopify/flash-list';
import {
  forwardRef,
  type ReactElement,
  type Ref,
  useImperativeHandle,
  useRef,
} from 'react';
import { useScreenPaging } from '@/hooks/useScreenPaging';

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
          if (!instance) return undefined;
          const value = instance[prop];
          return typeof value === 'function'
            ? (value as (...args: unknown[]) => unknown).bind(instance)
            : value;
        },
      }),
    [],
  );

  const pagingHandlers = useScreenPaging((offset, animated) => {
    innerRef.current?.scrollToOffset({ offset, animated });
  }, pagingEnabled);

  return (
    <ShopifyFlashList
      {...props}
      ref={innerRef}
      {...(pagingEnabled ? pagingHandlers : null)}
    />
  );
}

/**
 * 整屏翻页版 FlashList。用法与原组件完全一致，可直接替换 import：
 *   import { PagedFlashList as FlashList } from '@/components/PagedFlashList';
 */
export const PagedFlashList = forwardRef(
  PagedFlashListInner,
) as unknown as PagedFlashListComponent;
