import { loadAsync } from 'expo-font';
import { File, Paths } from 'expo-file-system';
import {
  INK_SERIF_BOLD_BASE64,
  INK_SERIF_REGULAR_BASE64,
} from '@/constants/inkFontData';

/**
 * 「素笺」版式的思源宋体运行时加载。
 *
 * 这个分支的 APK 是替换底包 assets/index.android.bundle 得到的，底包里没有 res/raw 字体资源，
 * 所以不把 .otf 当作 require 资源，而是把 GB2312 常用字子集以 base64 内嵌在 JS 里：
 * 首次启动把 base64 写到缓存目录（原生按 base64 解码为二进制），再用 expo-font 以 file:// 加载。
 * 之后每次启动只读缓存文件。失败时静默回退到系统字体，不影响功能。
 */

const FONT_FILES = {
  InkSerif: {
    name: 'ink-serif-regular-v1.otf',
    base64: INK_SERIF_REGULAR_BASE64,
  },
  InkSerifBold: {
    name: 'ink-serif-bold-v1.otf',
    base64: INK_SERIF_BOLD_BASE64,
  },
} as const;

function ensureFontFile(name: string, base64: string): string | null {
  try {
    const file = new File(Paths.cache, name);
    if (!file.exists || file.size < 1024) {
      file.write(base64, { encoding: 'base64' });
    }
    if (file.size < 1024) return null;
    return file.uri;
  } catch (error) {
    console.warn('[inkFonts] 写入字体缓存失败', error);
    return null;
  }
}

let loadPromise: Promise<boolean> | null = null;

export function loadInkFonts(): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const sources: Record<string, string> = {};
      for (const [family, spec] of Object.entries(FONT_FILES)) {
        const uri = ensureFontFile(spec.name, spec.base64);
        if (!uri) return false;
        sources[family] = uri;
      }
      await loadAsync(sources);
      return true;
    } catch (error) {
      console.warn('[inkFonts] 加载思源宋体失败，回退系统字体', error);
      return false;
    }
  })();
  return loadPromise;
}
