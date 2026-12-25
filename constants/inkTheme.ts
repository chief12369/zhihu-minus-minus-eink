/**
 * 墨水屏（e-ink）整屏阅读版式的基础设计变量。
 * 只使用纯黑、纯白与少量中性灰，避免彩色在墨水屏上被抖动成噪点。
 */

export const INK = '#000000';
export const PAPER = '#FFFFFF';
/** 正文墨色（略柔和于纯黑，长时间阅读不刺眼） */
export const INK_TEXT = '#1A1A1A';
/** 柔和墨色（副标题、引文） */
export const INK_SOFT = '#3D3D3D';
/** 次要文字（作者、时间、页码说明） */
export const INK_MUTED = '#666666';
/** 弱提示文字（未选中图标、页脚页码） */
export const INK_FAINT = '#8E8E8E';
/** 细线 / 分隔线（1dp 墨线） */
export const INK_LINE = '#000000';
/** 极浅的纸面水色（淡灰底，用于月晕、代码底等小块） */
export const INK_WASH = '#F2F2F2';
/** 纸面书卷感标题与正文使用的思源宋体（Noto Serif CJK SC，运行时由 expo-font 加载） */
export const INK_SERIF = 'InkSerif';
/** 思源宋体粗体（单独注册为一个字体族，避免旧设备不支持同族多字重） */
export const INK_SERIF_BOLD = 'InkSerifBold';

/**
 * 整屏翻页动效：
 * - none  ：无动画（默认，硬切）
 * - wipe  ：左右翻页（Yota EPD 硬件幕布：先切到新页，再在新页上播竖帘推进 → 整屏负片清残影 → 翻回正色；
 *           正文切换回答播 hr/hl，退出正文回列表先切下一个问题再播两侧向中间合拢的 hc）
 * - wave  ：波浪幕布（平滑波浪边界：纸白幕布自右向左扫过盖住旧页 → 铺满瞬间换页 → 同方向扫出露出新页）
 * - flash ：墨闪刷新（整屏闪黑，切页藏在全黑瞬间）
 */
export type InkTurnMode = 'wipe' | 'wave' | 'flash' | 'none';

/** 波浪幕布这类「新页揭示」动效的模式判断 */
export function isInkRevealMode(mode: InkTurnMode): mode is 'wave' {
  return mode === 'wave';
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
    value: 'wipe',
    label: '左右翻页',
    hint: 'Yota 墨水屏控制器硬件翻页：先切到新页，再播竖帘自右向左推进 → 帘后新页负片（黑底白字）→ 整屏反色清残影 → 第二道竖帘翻回白底黑字；上一页方向相反；正文切换回答也会在新回答显示后播放，退出正文回列表时先切到下一个问题再两侧向中间合拢切入负片',
  },
  {
    value: 'wave',
    label: '波浪幕布',
    hint: '纸白幕布带着平滑的波浪边（压一条墨线）自右向左扫过盖住旧页，铺满瞬间换页、再沿同方向扫出露出新页，约 0.9 秒；上一页方向相反',
  },
  {
    value: 'flash',
    label: '墨闪刷新',
    hint: '仿墨水屏整屏刷新的黑白一闪，切页同时在闪黑瞬间完成',
  },
];

export function isValidInkTurnMode(value: unknown): value is InkTurnMode {
  return (
    value === 'wipe' ||
    value === 'wave' ||
    value === 'flash' ||
    value === 'none'
  );
}
