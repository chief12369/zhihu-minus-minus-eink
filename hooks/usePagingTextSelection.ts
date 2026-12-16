import { useCallback, useMemo, useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

const MOVE_SLOP_PX = 6;

/**
 * 正文阅读页整屏翻页时使用：
 * 触摸开始时可选中；一旦手指拖动超过阈值，立刻关闭 selectable 并保持到下一次触摸开始。
 * 这样既保留了静止长按选字，又避免翻页抬手后把 selectable 重新打开时
 * 被 Android 自动聚焦、触发 requestRectangleOnScreen 把滚动位置拉回去
 * （表现为正文先出来、标题稍后才出现，或翻页后内容错位）。
 */
export function usePagingTextSelection() {
  const [selectable, setSelectable] = useState(true);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStartCapture = useCallback(
    (event: GestureResponderEvent) => {
      startRef.current = {
        x: event.nativeEvent.pageX,
        y: event.nativeEvent.pageY,
      };
      setSelectable(true);
    },
    [],
  );

  const onTouchMoveCapture = useCallback(
    (event: GestureResponderEvent) => {
      const start = startRef.current;
      if (!start) return;
      const dx = event.nativeEvent.pageX - start.x;
      const dy = event.nativeEvent.pageY - start.y;
      if (Math.hypot(dx, dy) < MOVE_SLOP_PX) return;
      startRef.current = null;
      setSelectable(false);
    },
    [],
  );

  const handleTouchFinish = useCallback(() => {
    startRef.current = null;
  }, []);

  const touchCaptureHandlers = useMemo(
    () => ({
      onTouchStartCapture,
      onTouchMoveCapture,
      onTouchEndCapture: handleTouchFinish,
      onTouchCancelCapture: handleTouchFinish,
    }),
    [onTouchStartCapture, onTouchMoveCapture, handleTouchFinish],
  );

  return { selectable, touchCaptureHandlers };
}
