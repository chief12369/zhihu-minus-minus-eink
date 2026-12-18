/**
 * 墨水屏（e-ink）整屏阅读版式的基础设计变量。
 * 只使用纯黑、纯白与少量中性灰，避免彩色在墨水屏上被抖动成噪点。
 */

export const INK = '#000000';
export const PAPER = '#FFFFFF';
/** 正文墨色（略柔和于纯黑，长时间阅读不刺眼） */
export const INK_TEXT = '#111111';
/** 次要文字（作者、时间、页码说明） */
export const INK_MUTED = '#555555';
/** 弱提示文字（未选中图标、页脚页码） */
export const INK_FAINT = '#8A8A8A';
/** 细线 / 分隔线 */
export const INK_LINE = '#000000';
/** 纸面书卷感标题与正文使用的衬线字体（Android 无衬线中文时自动回退） */
export const INK_SERIF = 'serif';

/**
 * 整屏翻页动效：
 * - wave   ：波浪幕布（平滑波浪边界，LiquidSwipe 风格：纸面波浪扫过盖住旧页 → 换页 → 纸面继续扫出露出新页）
 * - strips ：分条刷新（KOReader / 掌阅固件的「分条」思路：10 条纸带按正弦错开滑入滑出）
 * - flash  ：墨闪刷新（整屏闪黑，切页藏在全黑瞬间）
 * - none   ：无动画（默认，硬切）
 */
export type InkTurnMode = 'wave' | 'strips' | 'flash' | 'none';

/** 波浪 / 分条这类「新页揭示」动效的模式判断 */
export function isInkRevealMode(mode: InkTurnMode): mode is 'wave' | 'strips' {
  return mode === 'wave' || mode === 'strips';
}

export const INK_TURN_MODES: ReadonlyArray<{
  value: InkTurnMode;
  label: string;
  hint: string;
}> = [
  {
    value: 'none',
    label: '无动画',
    hint: '点按立即硬切（默认，最省电、无残影）',
  },
  {
    value: 'wave',
    label: '波浪幕布',
    hint: '对照方案 A：一整张纸白幕布带着平滑的波浪边（压一条墨线）自右向左扫过，铺满瞬间换页、再沿同方向扫出露出新页，约 0.9 秒',
  },
  {
    value: 'strips',
    label: '分条刷新',
    hint: '对照方案 B：把屏幕切成 10 条横向纸带，各条按正弦错开时间滑入 / 滑出，边界呈阶梯状波浪，约 0.9 秒',
  },
  {
    value: 'flash',
    label: '墨闪刷新',
    hint: '仿墨水屏整屏刷新的黑白一闪，切页同时在闪黑瞬间完成',
  },
];

export function isValidInkTurnMode(value: unknown): value is InkTurnMode {
  return (
    value === 'wave' ||
    value === 'strips' ||
    value === 'flash' ||
    value === 'none'
  );
}
