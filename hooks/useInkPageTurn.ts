import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { InkTurnMode } from '@/constants/inkTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import {
  armEpdPageTurn,
  EPD_ARM_DELAY_MS,
  EPD_TURN_TOTAL_MS,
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

/**
 * 墨水屏整屏翻页过渡：
 * - wipe ：左右翻页（Yota EPD 硬件幕布动画，见 utils/epdPageTurn）。
 *   先让原生给根视图挂上 EPD 动画帧并切到高画质模式，稍后立即把整页切到新页：
 *   新页的第一次整屏刷新由 EPD 控制器执行——竖帘分区推进（帘后已是新页负片）→
 *   整屏反色清残影 → 第二道竖帘翻回正色；页面内容不跟帘子移动，全屏（含页眉/导航）。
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

      // 左右翻页：Yota EPD 硬件幕布动画
      // 1) 先让原生给根视图挂上动画帧（竖帘推进 + 负片清屏 + 正色显影）并切到高画质；
      // 2) 稍等原生收到后再切页，使新页第一帧整屏刷新由 EPD 控制器按动画参数播放；
      // 3) 动画时长结束后还原更新参数，避免后续普通刷新再次触发幕布动画。
      if (m === 'wipe') {
        const token = tokenRef.current + 1;
        tokenRef.current = token;
        clearTimer();
        flashAnimRef.current?.stop();
        flashAnimRef.current = null;
        flash.stopAnimation();
        flash.setValue(0);
        progress.stopAnimation();
        progress.setValue(0);
        epdArmedRef.current = true;
        // 原生守护线程轮询命令文件给根视图挂上动画参数（不走 Activity 深链，避免 resume 重绘抢走动画）
        void armEpdPageTurn(dir).then(() => {
          if (tokenRef.current !== token) return;
          stepTimerRef.current = setTimeout(() => {
            stepTimerRef.current = null;
            if (tokenRef.current !== token) return;
            apply();
            stepTimerRef.current = setTimeout(() => {
              stepTimerRef.current = null;
              if (tokenRef.current !== token) return;
              epdArmedRef.current = false;
              resetEpdPageTurn();
              busyRef.current = false;
            }, EPD_TURN_TOTAL_MS);
          }, EPD_ARM_DELAY_MS);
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
    [clearTimer, flash, progress],
  );

  // 卸载时停掉动画 / 定时器
  useEffect(
    () => () => {
      if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
      flashAnimRef.current?.stop();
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
    cancel,
  };
}
