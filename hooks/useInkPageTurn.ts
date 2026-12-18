import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { InkTurnMode } from '@/constants/inkTheme';
import { useSettingsStore } from '@/store/useSettingsStore';

/** 书页滑动动画时长（毫秒）。10fps 墨水屏上约 2~3 帧，刻意做短，避免拖影。 */
export const INK_SLIDE_MS = 240;
/** 墨闪刷新：变黑 → 切页 → 退黑 */
export const INK_FLASH_IN_MS = 70;
export const INK_FLASH_OUT_MS = 140;

export interface InkTurnState {
  /** 翻页前的页码（继续停留在原位，被新页盖住） */
  from: number;
  /** 翻页后的页码（从屏幕外滑入） */
  to: number;
  /** 1 下一页（自下而上滑入）/ -1 上一页（自上而下滑入） */
  dir: 1 | -1;
}

/**
 * 墨水屏翻页过渡：
 * - slide：新页从 dir*h 位移到 0（transform + native driver，10fps 也能跑），
 *          旧页停在原位被盖住，动画结束后回到自己的屏外位置。
 * - flash：整屏黑幕迅速压上 → 在全黑瞬间切换页码 → 黑幕退去。
 * - none ：直接切换。
 *
 * 使用方：在真正改页码的地方调用 begin(from, to, dir, apply)，apply 里更新 index 状态；
 * 渲染时若 turn 非空，把 turn.to 的页面按 progress 插值做 translateY，turn.from 固定在 top:0。
 */
export function useInkPageTurn(pageHeight: number) {
  const mode = useSettingsStore((s) => s.inkTurnMode);
  const modeRef = useRef<InkTurnMode>(mode);
  modeRef.current = mode;
  const heightRef = useRef(pageHeight);
  heightRef.current = pageHeight;

  const progress = useRef(new Animated.Value(1)).current;
  const flash = useRef(new Animated.Value(0)).current;
  const [turn, setTurn] = useState<InkTurnState | null>(null);
  const turnRef = useRef<InkTurnState | null>(null);
  const busyRef = useRef(false);
  const slideAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const flashAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const finishSlide = useCallback(() => {
    busyRef.current = false;
    turnRef.current = null;
    setTurn(null);
  }, []);

  /** 中止进行中的动画并复位（数据重置 / 内容切换时调用） */
  const cancel = useCallback(() => {
    slideAnimRef.current?.stop();
    flashAnimRef.current?.stop();
    slideAnimRef.current = null;
    flashAnimRef.current = null;
    flash.setValue(0);
    progress.setValue(1);
    busyRef.current = false;
    turnRef.current = null;
    setTurn(null);
  }, [flash, progress]);

  const begin = useCallback(
    (from: number, to: number, dir: 1 | -1, apply: () => void) => {
      const m = modeRef.current;
      if (m === 'none' || heightRef.current <= 0 || from === to) {
        apply();
        return;
      }
      // 动画进行中忽略新的翻页，避免半途叠加
      if (busyRef.current) return;
      busyRef.current = true;

      if (m === 'flash') {
        flash.stopAnimation();
        flash.setValue(0);
        const fadeIn = Animated.timing(flash, {
          toValue: 1,
          duration: INK_FLASH_IN_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        });
        flashAnimRef.current = fadeIn;
        fadeIn.start(({ finished }) => {
          if (!finished) return;
          // 全黑瞬间切换页面，用户看不到硬切的跳变
          apply();
          const fadeOut = Animated.timing(flash, {
            toValue: 0,
            duration: INK_FLASH_OUT_MS,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          });
          flashAnimRef.current = fadeOut;
          fadeOut.start(({ finished: done }) => {
            if (done) busyRef.current = false;
          });
        });
        return;
      }

      // slide
      const nextTurn: InkTurnState = { from, to, dir };
      progress.stopAnimation();
      progress.setValue(0);
      turnRef.current = nextTurn;
      setTurn(nextTurn);
      apply();
      const anim = Animated.timing(progress, {
        toValue: 1,
        duration: INK_SLIDE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      slideAnimRef.current = anim;
      anim.start(({ finished }) => {
        if (!finished) return;
        if (turnRef.current === nextTurn) finishSlide();
      });
    },
    [finishSlide, flash, progress],
  );

  // 卸载时停掉动画
  useEffect(
    () => () => {
      slideAnimRef.current?.stop();
      flashAnimRef.current?.stop();
    },
    [],
  );

  // 切换到非 flash 模式时清掉残留黑幕
  useEffect(() => {
    if (mode !== 'flash') {
      flash.stopAnimation();
      flash.setValue(0);
      if (!busyRef.current || !turnRef.current) busyRef.current = false;
    }
  }, [flash, mode]);

  return {
    mode,
    turn,
    progress,
    flash,
    begin,
    cancel,
  };
}

/** 根据 turn 状态生成某一页的位移插值（仅 turn.to 用得到） */
export function inkTurnTranslate(
  turn: InkTurnState | null,
  progress: Animated.Value,
  pageHeight: number,
) {
  if (!turn) return null;
  return progress.interpolate({
    inputRange: [0, 1],
    outputRange: [turn.dir * pageHeight, 0],
    extrapolate: 'clamp',
  });
}
