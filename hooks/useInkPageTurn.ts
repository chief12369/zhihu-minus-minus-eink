import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { InkTurnMode } from '@/constants/inkTheme';
import { useSettingsStore } from '@/store/useSettingsStore';

/** 水波纹翻页：墨纹扫入盖满屏幕的时长（毫秒，10fps 约 2 帧） */
export const INK_RIPPLE_IN_MS = 200;
/** 水波纹翻页：切页后墨纹继续扫出屏幕的时长 */
export const INK_RIPPLE_OUT_MS = 220;
/** 墨闪刷新：变黑 → 切页 → 退黑 */
export const INK_FLASH_IN_MS = 70;
export const INK_FLASH_OUT_MS = 140;

export interface InkTurnState {
  /** 1 = 下一页（波纹自右向左刷）/ -1 = 上一页（波纹自左向右刷） */
  dir: 1 | -1;
}

/**
 * 墨水屏翻页过渡：
 * - ripple：水波纹。幕布（纸白底 + 波浪状墨带）从 dir 一侧的屏外滑入，盖满整屏的瞬间
 *          切换页码，再从另一侧滑出露出新页。幕布位移全部走 transform + native driver，
 *          10fps 墨水屏上也能保持 2~3 帧的大幅推进。
 * - flash ：整屏黑幕迅速压上 → 在全黑瞬间切换页码 → 黑幕退去。
 * - none  ：直接切换。
 *
 * 使用方：在真正改页码的地方调用 begin(from, to, dir, apply)，apply 里更新 index 状态；
 * 渲染时固定渲染 <InkRippleCurtain progress={progress} dir={turn?.dir ?? 1} width={width} />，
 * 由 progress 0 → 0.5（盖满、apply）→ 1（滑出）驱动幕布横移。
 */
export function useInkPageTurn(width: number) {
  const mode = useSettingsStore((s) => s.inkTurnMode);
  const modeRef = useRef<InkTurnMode>(mode);
  modeRef.current = mode;
  const widthRef = useRef(width);
  widthRef.current = width;

  /** 水波纹进度：0 幕布在起始侧屏外 → 0.5 盖满整屏 → 1 从另一侧完全滑出 */
  const progress = useRef(new Animated.Value(0)).current;
  const flash = useRef(new Animated.Value(0)).current;
  const [turn, setTurn] = useState<InkTurnState | null>(null);
  const turnRef = useRef<InkTurnState | null>(null);
  const busyRef = useRef(false);
  const rippleAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const flashAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  /** 中止进行中的动画并复位（数据重置 / 内容切换时调用） */
  const cancel = useCallback(() => {
    rippleAnimRef.current?.stop();
    flashAnimRef.current?.stop();
    rippleAnimRef.current = null;
    flashAnimRef.current = null;
    flash.setValue(0);
    progress.setValue(0);
    busyRef.current = false;
    turnRef.current = null;
    setTurn(null);
  }, [flash, progress]);

  const begin = useCallback(
    (from: number, to: number, dir: 1 | -1, apply: () => void) => {
      const m = modeRef.current;
      if (m === 'none' || widthRef.current <= 0 || from === to) {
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

      // 水波纹：幕布扫入 → 盖满时切页 → 扫出
      const nextTurn: InkTurnState = { dir };
      rippleAnimRef.current?.stop();
      flashAnimRef.current?.stop();
      progress.stopAnimation();
      progress.setValue(0);
      turnRef.current = nextTurn;
      setTurn(nextTurn);
      const sweepIn = Animated.timing(progress, {
        toValue: 0.5,
        duration: INK_RIPPLE_IN_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      });
      rippleAnimRef.current = sweepIn;
      sweepIn.start(({ finished }) => {
        if (!finished || turnRef.current !== nextTurn) return;
        // 整屏被墨纹幕布盖满的这一刻切页
        apply();
        const sweepOut = Animated.timing(progress, {
          toValue: 1,
          duration: INK_RIPPLE_OUT_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        });
        rippleAnimRef.current = sweepOut;
        sweepOut.start(({ finished: done }) => {
          if (!done || turnRef.current !== nextTurn) return;
          busyRef.current = false;
          turnRef.current = null;
          setTurn(null);
          progress.setValue(0);
        });
      });
    },
    [flash, progress],
  );

  // 卸载时停掉动画
  useEffect(
    () => () => {
      rippleAnimRef.current?.stop();
      flashAnimRef.current?.stop();
    },
    [],
  );

  // 设置里切换了翻页动效：中止另一档的残留动画，避免黑幕 / 波纹幕布停在屏幕上
  useEffect(() => {
    if (mode === 'flash') {
      // 从水波纹切到墨闪：停掉波纹幕布
      if (turnRef.current) {
        rippleAnimRef.current?.stop();
        rippleAnimRef.current = null;
        progress.stopAnimation();
        progress.setValue(0);
        turnRef.current = null;
        setTurn(null);
        busyRef.current = false;
      }
      return;
    }
    // 非墨闪模式：清掉黑幕
    const hadFlashAnim = flashAnimRef.current != null;
    flashAnimRef.current?.stop();
    flashAnimRef.current = null;
    flash.stopAnimation();
    flash.setValue(0);
    if (hadFlashAnim) busyRef.current = false;
    if (mode === 'none') {
      cancel();
    }
  }, [cancel, flash, mode, progress]);

  return {
    mode,
    turn,
    progress,
    flash,
    begin,
    cancel,
  };
}

/**
 * 水波纹幕布的横向位移：progress 0 → 0.5 → 1 对应
 * 起始侧屏外（dir*width）→ 0（盖满整屏）→ 另一侧屏外（-dir*width）。
 */
export function inkRippleTranslate(
  progress: Animated.Value,
  dir: 1 | -1,
  width: number,
) {
  return progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [dir * width, 0, -dir * width],
    extrapolate: 'clamp',
  });
}
