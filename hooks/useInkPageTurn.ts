import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { InkTurnMode } from '@/constants/inkTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import {
  armEpdPageTurn,
  EPD_NATIVE_AUTO_RESET_MS,
  EPD_RENDER_SETTLE_MS,
  EPD_TURN_TOTAL_MS,
  type EpdTurnAnim,
  resetEpdPageTurn,
} from '@/utils/epdPageTurn';

/** 墨闪刷新：变黑 → 切页 → 退黑 */
export const INK_FLASH_IN_MS = 70;
export const INK_FLASH_OUT_MS = 140;
/**
 * 波浪幕布：步进式推进（每步让纸面幕布跳变一次，只更新一次 translate）。
 * 10fps 的墨水屏本来就约每 100ms 才刷新一帧，步进比 60fps 连续动画更贴合屏幕，
 * 也避免旧机型被连续整屏重绘拖垮。纸面扫入盖满、扫出退净各占 INK_REVEAL_STEPS 步。
 */
export const INK_REVEAL_STEP_MS = 90;
export const INK_REVEAL_STEPS = 5;
/** 左右翻页的硬件幕布动画参数见 utils/epdPageTurn（由原生 EPD 控制器播放全屏翻页动画） */

export interface InkTurnState {
  /** 正在被翻走的旧页（当前 index） */
  from: number;
  /** 待揭示的新页 */
  to: number;
  /** 1 = 下一页（纸面自右向左扫）/ -1 = 上一页（自左向右扫） */
  dir: 1 | -1;
  /** 'in' 纸面扫入盖住旧页 → 'out' 纸面扫出露出新页 */
  phase: 'in' | 'out';
}

export interface InkTurnOptions {
  /** 覆盖硬件动画方向/样式：hr 下一页、hl 上一页、hc 两侧向中间合拢 */
  anim?: EpdTurnAnim;
}

/**
 * 墨水屏整屏翻页过渡：
 * - wipe ：左右翻页（Yota EPD 硬件幕布动画，见 utils/epdPageTurn）。
 *   先 apply() 切到新页，等新页真正画上屏幕后再让原生挂 EPD 动画帧并 invalidate：
 *   动画播在已经显示的新页上——竖帘分区推进（帘后新页负片）→ 整屏反色清残影 →
 *   第二道竖帘翻回正色；页面内容不跟帘子移动，全屏（含页眉/导航）。
 *   这样不会出现「先黑屏（旧页被动画刷新）再硬切到新页」的错位，也不会一次翻页播两遍。
 * - wave ：纸白色幕布扫过整屏（见 InkRevealCurtain）。
 *   progress 0 → 1 纸面扫入盖满旧页，此刻把 index 切到新页（切换藏在纸面下）；
 *   再 1 → 0 纸面沿同方向扫出，新页被逐步露出来。旧页 / 新页本身都是普通页面，
 *   不需要复制内容、不裁剪页面、也不跟手。
 * - flash：整屏黑幕迅速压上 → 全黑瞬间切换页码 → 黑幕退去。
 * - none ：直接切换。
 *
 * 使用方在真正改页码的地方调用 begin(from, to, dir, apply)，apply 里更新 index。
 */
export function useInkPageTurn(width: number) {
  const mode = useSettingsStore((s) => s.inkTurnMode);
  const modeRef = useRef<InkTurnMode>(mode);
  modeRef.current = mode;
  const widthRef = useRef(width);
  widthRef.current = width;

  /** 纸面幕布进度：0 = 完全退场 → 1 = 铺满整屏 */
  const progress = useRef(new Animated.Value(0)).current;
  const flash = useRef(new Animated.Value(0)).current;
  const [turn, setTurn] = useState<InkTurnState | null>(null);
  const turnRef = useRef<InkTurnState | null>(null);
  const busyRef = useRef(false);
  /** 每次过渡一个令牌：取消 / 重开时自增，旧定时回调据此作废 */
  const tokenRef = useRef(0);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  /** 原生 EPD 动画参数是否处于挂载状态（中止/结束时需要发 reset 还原） */
  const epdArmedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (stepTimerRef.current) {
      clearTimeout(stepTimerRef.current);
      stepTimerRef.current = null;
    }
  }, []);

  /** 中止进行中的动画并复位（数据重置 / 内容切换 / 切换模式 / 尺寸变化时调用） */
  const cancel = useCallback(() => {
    tokenRef.current += 1;
    clearTimer();
    flashAnimRef.current?.stop();
    flashAnimRef.current = null;
    if (epdArmedRef.current) {
      epdArmedRef.current = false;
      resetEpdPageTurn();
    }
    flash.stopAnimation();
    flash.setValue(0);
    progress.stopAnimation();
    progress.setValue(0);
    busyRef.current = false;
    turnRef.current = null;
    setTurn(null);
  }, [clearTimer, flash, progress]);

  /**
   * 左右翻页（硬件幕布）统一流程：先切页 / 先让新内容上场，再播一次动画。
   * apply 可省略（内容已经由调用方切好，例如切换回答后新回答就绪时）。
   */
  const runWipe = useCallback(
    (
      anim: EpdTurnAnim,
      apply: (() => void) | undefined,
      settleMs: number,
    ): boolean => {
      if (busyRef.current) return false;
      busyRef.current = true;
      const token = tokenRef.current + 1;
      tokenRef.current = token;
      clearTimer();
      flashAnimRef.current?.stop();
      flashAnimRef.current = null;
      flash.stopAnimation();
      flash.setValue(0);
      progress.stopAnimation();
      progress.setValue(0);

      // ① 先到下一页：立即改内容，让新页先渲染
      apply?.();

      // ② 等新页画上屏幕（含布局/二次渲染），再挂动画并触发整屏刷新：
      //    动画看到的就是新页内容，不会先把旧页刷成负片再硬切。
      stepTimerRef.current = setTimeout(() => {
        stepTimerRef.current = null;
        if (tokenRef.current !== token) return;
        epdArmedRef.current = true;
        void armEpdPageTurn(anim).then(() => {
          if (tokenRef.current !== token) return;
          // ③ 原生在 EPD_NATIVE_AUTO_RESET_MS 后自动复位参数（单次生效）；
          //    这里同步兜底发 reset，并继续锁住翻页直到动画播完。
          stepTimerRef.current = setTimeout(() => {
            stepTimerRef.current = null;
            if (tokenRef.current !== token) return;
            resetEpdPageTurn();
            stepTimerRef.current = setTimeout(
              () => {
                stepTimerRef.current = null;
                if (tokenRef.current !== token) return;
                epdArmedRef.current = false;
                busyRef.current = false;
              },
              Math.max(0, EPD_TURN_TOTAL_MS - EPD_NATIVE_AUTO_RESET_MS),
            );
          }, EPD_NATIVE_AUTO_RESET_MS);
        });
      }, settleMs);
      return true;
    },
    [clearTimer, flash, progress],
  );

  const begin = useCallback(
    (
      from: number,
      to: number,
      dir: 1 | -1,
      apply: () => void,
      options?: InkTurnOptions,
    ) => {
      const m = modeRef.current;
      if (m === 'none' || widthRef.current <= 0 || from === to) {
        apply();
        return;
      }
      // 动画进行中忽略新的翻页，避免半途叠加
      if (busyRef.current) return;

      if (m === 'wipe') {
        const anim: EpdTurnAnim = options?.anim ?? (dir === 1 ? 'hr' : 'hl');
        runWipe(anim, apply, EPD_RENDER_SETTLE_MS);
        return;
      }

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

      // 波浪幕布：纸面扫入 → 铺满瞬间换页 → 纸面扫出
      const token = tokenRef.current + 1;
      tokenRef.current = token;
      clearTimer();
      flashAnimRef.current?.stop();
      flashAnimRef.current = null;
      flash.stopAnimation();
      flash.setValue(0);
      progress.stopAnimation();
      progress.setValue(0);
      const inTurn: InkTurnState = { from, to, dir, phase: 'in' };
      turnRef.current = inTurn;
      setTurn(inTurn);

      const steps = INK_REVEAL_STEPS;
      let step = 0;
      const tick = () => {
        stepTimerRef.current = null;
        if (tokenRef.current !== token) return;
        step += 1;
        if (step <= steps) {
          progress.setValue(step / steps);
          if (step === steps) {
            // 纸面已铺满整屏：此时换页，底层切换完全被纸面遮住
            apply();
            const outTurn: InkTurnState = { from, to, dir, phase: 'out' };
            turnRef.current = outTurn;
            setTurn(outTurn);
          }
          stepTimerRef.current = setTimeout(tick, INK_REVEAL_STEP_MS);
          return;
        }
        if (step < steps * 2) {
          progress.setValue(1 - (step - steps) / steps);
          stepTimerRef.current = setTimeout(tick, INK_REVEAL_STEP_MS);
          return;
        }
        progress.setValue(0);
        turnRef.current = null;
        busyRef.current = false;
        setTurn(null);
      };
      stepTimerRef.current = setTimeout(tick, INK_REVEAL_STEP_MS);
    },
    [clearTimer, flash, progress, runWipe],
  );

  /**
   * 在已经切换好的新内容上单独播一次硬件翻页动画（例如正文切到下一个回答后）。
   * 只在「左右翻页」模式且当前没有动画时生效；返回是否已安排播放。
   */
  const playTurn = useCallback(
    (anim: EpdTurnAnim): boolean => {
      if (modeRef.current !== 'wipe' || widthRef.current <= 0) return false;
      return runWipe(anim, undefined, EPD_RENDER_SETTLE_MS);
    },
    [runWipe],
  );

  // 卸载时停掉动画 / 定时器；若硬件参数还挂着要还原
  useEffect(
    () => () => {
      // 卸载后作废尚未触发的 arm 定时器，避免在已销毁的页面上挂参
      tokenRef.current += 1;
      if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
      flashAnimRef.current?.stop();
      if (epdArmedRef.current) {
        epdArmedRef.current = false;
        resetEpdPageTurn();
      }
    },
    [],
  );

  // 设置里切换了翻页动效：中止残留动画，避免幕布停在半路或黑幕没褪
  const modeRefForChange = useRef(mode);
  useEffect(() => {
    if (modeRefForChange.current === mode) return;
    modeRefForChange.current = mode;
    cancel();
  }, [cancel, mode]);

  return {
    mode,
    turn,
    progress,
    flash,
    begin,
    playTurn,
    cancel,
  };
}
