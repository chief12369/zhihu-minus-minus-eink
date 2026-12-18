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

/** 整屏翻页动效 */
export type InkTurnMode = 'ripple' | 'flash' | 'none';

export const INK_TURN_MODES: ReadonlyArray<{
  value: InkTurnMode;
  label: string;
  hint: string;
}> = [
  {
    value: 'ripple',
    label: '水波纹',
    hint: '仿掌阅 Air3 Pro / Kindle 的水波纹：一道水墨波纹自右向左（上一页时自左向右）扫过整屏，切页藏在波纹盖满的瞬间，顺带清掉文字残影',
  },
  {
    value: 'flash',
    label: '墨闪刷新',
    hint: '仿墨水屏整屏刷新的黑白一闪，切页同时在闪黑瞬间完成',
  },
  {
    value: 'none',
    label: '无动画',
    hint: '点按立即硬切（最省电、无残影）',
  },
];

export function isValidInkTurnMode(value: unknown): value is InkTurnMode {
  return value === 'ripple' || value === 'flash' || value === 'none';
}
