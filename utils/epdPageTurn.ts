import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

/**
 * Yota 墨水屏控制器（com.yotadevices.sdk）的硬件翻页动画。
 *
 * 原生侧在 MainActivity.onCreate 里启动 EpdTurn 守护线程，轮询应用缓存目录下的
 * 命令文件 `epd_turn_cmd`（内容形如 `hr:时间戳:序号`），在主线程对根视图操作：
 * - hr / hl：给根视图挂上 EPD 自定义动画帧（updateType=4 / dithering=1 / customAnimation），
 *            下一次整屏刷新由 EPD 控制器按硬件方式播放：
 *            竖帘推进 → 帘后显示新页负片（黑底白字）→ 整屏反色清残影 → 第二道竖帘翻回正色。
 * - reset  ：把更新参数恢复默认（0/0 + 清空 customAnimation），避免后续普通刷新再次触发动画。
 *
 * 为什么不用深链（Linking.openURL）通知原生：深链会触发一次 Activity resume 重绘，
 * 这次重绘可能抢在切页前把动画参数消费掉（旧页重绘负片、新页反而没动画）。
 * 写文件不经过 Activity 生命周期，挂参时机完全可控。
 */
export type EpdTurnAnim = 'hr' | 'hl';

const CMD_FILE = 'epd_turn_cmd';
/** 写命令文件后、原生守护线程（10ms 轮询）+ 主线程挂参的余量；挂参完成后再切页 */
export const EPD_ARM_DELAY_MS = 70;
/** 硬件幕布动画时长（期间锁住翻页），结束后还原 EPD 参数 */
export const EPD_TURN_TOTAL_MS = 520;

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

/** 翻页前调用：下一页（dir=1）竖帘自右向左推进，上一页（dir=-1）方向相反 */
export function armEpdPageTurn(dir: 1 | -1): Promise<void> {
  return sendCmd(dir === 1 ? 'hr' : 'hl');
}

/** 动画结束后调用：还原 EPD 更新参数 */
export function resetEpdPageTurn() {
  void sendCmd('reset');
}
