import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

/**
 * Yota 墨水屏控制器（com.yotadevices.sdk）的硬件翻页动画。
 *
 * 原生侧在 MainActivity.onCreate 里启动 EpdTurn 守护线程，轮询应用缓存目录下的
 * 命令文件 `epd_turn_cmd`（内容形如 `hr:时间戳:序号`），在主线程对根视图操作：
 * - hr / hl / hc：给根视图挂上 EPD 自定义动画帧（updateType=4 / dithering=1 /
 *            customAnimation）并 invalidate 触发整屏刷新，由 EPD 控制器按硬件方式播放：
 *            hr = 竖帘自右向左推进；hl = 自左向右推进；
 *            hc = 两侧同时向中间合拢（左半页从左到右、右半页从右到左）切入负片。
 *            帘后已是新页内容但显示为黑底白字的负片，随后整屏反色清屏、再翻回正色。
 *            原生挂参后会在极短时间内自动复位参数，保证一次翻页只播一次动画。
 * - reset  ：把更新参数恢复默认（0/0 + 清空 customAnimation），避免后续普通刷新再次触发动画。
 *
 * 为什么不用深链（Linking.openURL）通知原生：深链会触发一次 Activity resume 重绘，
 * 这次重绘可能抢在切页前把动画参数消费掉（旧页重绘负片、新页反而没动画）。
 * 写文件不经过 Activity 生命周期，挂参时机完全可控。
 */
export type EpdTurnAnim = 'hr' | 'hl' | 'hc';

/**
 * 时序（「先到下一页、再播翻页动画」）：
 *  - 调用方先 apply() 切到新页，让 React 把新页真正画到屏幕上；
 *  - 等 EPD_RENDER_SETTLE_MS 让新页完成布局/二次渲染（避免旧页或半成品抢走动画）；
 *  - 再发 hr/hl/hc：原生挂参 + invalidate，动画直接作用在已经显示的新页上；
 *  - 原生约 64ms 后自动复位参数（单次生效，只够 invalidate 的那一帧消费），JS 稍后兜底 reset；
 *  - EPD_TURN_TOTAL_MS 内锁住新的翻页，避免动画半途叠加。
 */
export const EPD_RENDER_SETTLE_MS = 150;
/** 原生挂参后 JS 兜底复位的延时（必须晚于原生自动复位的 64ms） */
export const EPD_NATIVE_AUTO_RESET_MS = 90;
/** 动画期间锁住翻页的总时长（从发命令算起） */
export const EPD_TURN_TOTAL_MS = 520;

const CMD_FILE = 'epd_turn_cmd';

let seq = 0;

function sendCmd(cmd: string): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  const base = FileSystem.cacheDirectory;
  if (!base) return Promise.resolve();
  seq += 1;
  const payload = `${cmd}:${Date.now()}:${seq}`;
  try {
    return FileSystem.writeAsStringAsync(`${base}${CMD_FILE}`, payload).catch(
      () => {},
    );
  } catch {
    return Promise.resolve();
  }
}

/** 翻页后（新页已显示）调用：hr=下一页 / hl=上一页 / hc=两侧合拢（返回问题列表） */
export function armEpdPageTurn(anim: EpdTurnAnim): Promise<void> {
  return sendCmd(anim);
}

/** 动画结束后调用：还原 EPD 更新参数（原生也会自动复位，这里兜底） */
export function resetEpdPageTurn() {
  void sendCmd('reset');
}
