import {
  runOnJS,
  type SharedValue,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';

export function useScrollHeaderAnim(
  threshold = 300,
  onScroll?: (currentY: number) => void,
  onScrollThrottleMs = 0,
  sharedScrollY?: SharedValue<number>,
) {
  const headerVisible = useSharedValue(0);
  const isHeaderShown = useSharedValue(false);
  const lastScrollY = useSharedValue(0);
  const lastCallbackTime = useSharedValue(0);

  const handleScroll = useAnimatedScrollHandler(
    {
      onScroll: (event) => {
        const currentY = event.contentOffset.y;
        if (sharedScrollY) {
          sharedScrollY.value = currentY;
        }
        const diff = currentY - lastScrollY.value;

        if (currentY > threshold) {
          if (diff < -15 && !isHeaderShown.value) {
            isHeaderShown.value = true;
            // 直接切到显示：避免墨水屏上正文先出现、标题延迟淡入
            headerVisible.value = 1;
          } else if (diff > 5 && isHeaderShown.value) {
            isHeaderShown.value = false;
            headerVisible.value = 0;
          }
        } else if (currentY <= 100 && isHeaderShown.value) {
          isHeaderShown.value = false;
          headerVisible.value = 0;
        }

        lastScrollY.value = currentY;

        const now = Date.now();
        if (
          onScroll &&
          (onScrollThrottleMs <= 0 ||
            now - lastCallbackTime.value >= onScrollThrottleMs)
        ) {
          lastCallbackTime.value = now;
          runOnJS(onScroll)(currentY);
        }
      },
    },
    [onScroll, onScrollThrottleMs, sharedScrollY, threshold],
  );

  return { headerVisible, handleScroll };
}
