import { useRouter } from 'expo-router';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import RenderHtml, { defaultSystemFonts } from 'react-native-render-html';
import { ImagePreviewModal } from '@/components/ImagePreviewModal';
import { InkPageNo } from '@/components/InkOrnament';
import { InkRevealCurtain } from '@/components/InkRevealCurtain';
import { useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import {
  INK,
  INK_MUTED,
  INK_SERIF,
  INK_SERIF_BOLD,
  INK_SOFT,
  INK_TEXT,
  PAPER,
} from '@/constants/inkTheme';
import { renderers as zhihuRenderers } from '@/features/rich-content/components/ZhihuContent';
import { useInkPageTurn } from '@/hooks/useInkPageTurn';
import { usePagingGesture } from '@/hooks/useScreenPaging';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { ZhihuSegmentInfo } from '@/types/zhihu';
import {
  addHtmlClass,
  type HtmlPiece,
  markTopLevelPiece,
  mergePChunks,
  rawTextLength,
  splitHtmlSentenceChunks,
  splitTopLevelHtml,
  topLevelTags,
} from '@/utils/pagedHtmlSplit';
import { extractZhihuRedirectTarget, parseZhihuUrl } from '@/utils/url';

const H_PADDING = 22;
/** 页脚页码区高度（dp）：正文排版时预留，避免最后一行压到页码 */
const PAGE_FOOTER_H = 30;
const IGNORED_DOM_TAGS = ['noscript'];
/**
 * react-native-render-html 会按 systemFonts 白名单过滤 CSS fontFamily，
 * 不登记的字体（运行时 loadAsync 的 InkSerif / InkSerifBold）会被静默丢弃回退系统无衬线，
 * 所以必须把「素笺」衬线字族一并登记。
 */
const SYSTEM_FONTS = [...defaultSystemFonts, INK_SERIF, INK_SERIF_BOLD];

interface HtmlConfig {
  contentWidth: number;
  renderersProps: any;
  tagsStyles: any;
  classesStyles: any;
  domVisitors: any;
  defaultTextProps: any;
}

interface Block {
  key: string;
  kind: 'html' | 'leading' | 'trailing';
  html?: string;
  flow?: string;
  index?: number;
}

interface PackedBlock extends Block {
  height: number;
  fit: boolean;
}

const IMG_DOM_VISITORS = {
  onElement: (element: any) => {
    if (element.name !== 'img') return;
    const { attribs } = element;
    const originalToken = attribs['data-original-token']?.trim();
    let actualSrc = (
      attribs['data-actualsrc'] ||
      attribs['data-original'] ||
      attribs.src ||
      ''
    ).trim();
    if (actualSrc && originalToken) {
      const tokenRegex = /v2-[a-fA-F0-9]{32}/;
      if (tokenRegex.test(actualSrc)) {
        actualSrc = actualSrc.replace(tokenRegex, originalToken);
      }
    }
    if (actualSrc) {
      attribs.src = actualSrc.startsWith('//')
        ? `https:${actualSrc}`
        : actualSrc;
    }
    if (attribs['data-rawwidth']) attribs.width = attribs['data-rawwidth'];
    if (attribs['data-rawheight']) attribs.height = attribs['data-rawheight'];
  },
};

const HtmlBlockView = React.memo(function HtmlBlockView({
  html,
  cfg,
}: {
  html: string;
  cfg: HtmlConfig;
}) {
  const source = useMemo(() => ({ html: `<div>${html}</div>` }), [html]);
  return (
    <RenderHtml
      contentWidth={cfg.contentWidth}
      source={source}
      renderers={zhihuRenderers as any}
      tagsStyles={cfg.tagsStyles}
      classesStyles={cfg.classesStyles}
      domVisitors={cfg.domVisitors}
      renderersProps={cfg.renderersProps}
      systemFonts={SYSTEM_FONTS}
      ignoredDomTags={IGNORED_DOM_TAGS}
      defaultTextProps={cfg.defaultTextProps}
    />
  );
});

const IMG_LIKE_RE = /<(img|svg|canvas|video|iframe|table)\b/i;

function isComplexPiece(html: string): boolean {
  return IMG_LIKE_RE.test(html);
}

export interface PagedZhihuReaderProps {
  contentKey: string;
  content?: string;
  segmentInfos?: ZhihuSegmentInfo[];
  linkCardInfo?: Record<string, unknown>;
  objectId: string;
  type: 'answer' | 'article' | 'pin' | 'question';
  /** 页首自定义块（作者栏 / 标题等） */
  leading?: React.ReactNode[];
  /** 页尾附加块（发布时间 / 专栏卡片等） */
  trailing?: React.ReactNode[];
  onSwitchAnswer?: (direction: 1 | -1) => void;
  /** 到第一页再往前 / 最后一页再往后时的回调（内嵌阅读时用于返回/进入下一条） */
  onExitPrev?: () => void;
  onExitNext?: () => void;
  onPageChange?: (index: number, total: number) => void;
  /** 正文排版完成、目标页（含 startAtLast 指定页）已准备好显示时回调一次 */
  onReady?: (contentKey: string) => void;
  /** 内容排版就绪后是否直接打开最后一页（从下一个回答退回上一个回答时用） */
  startAtLast?: boolean;
  /** 是否允许选字（默认关闭，避免点按翻页时误触发选词高亮） */
  selectable?: boolean;
}

/**
 * 正文“一屏一页”真分页阅读器：
 * 先把整篇正文按块测量一次（单次 RenderHtml 渲染），再贪心装进固定高度的整屏页：
 * 第 1 页、第 2 页…每页只显示完整段落，最后一页内容在上、下方留白；
 * 翻页只切换页面组件，不滚动、不重排、不做三行重叠，也不会把一行字切在页缝里。
 */
export function PagedZhihuReader({
  contentKey,
  content,
  linkCardInfo,
  objectId,
  type,
  leading,
  trailing,
  onSwitchAnswer,
  onExitPrev,
  onExitNext,
  onPageChange,
  onReady,
  startAtLast = false,
  selectable = false,
}: PagedZhihuReaderProps) {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const { fontSizeScale, lineHeightScale } = useSettingsStore();
  const textColor = useThemeColor({}, 'text');
  const textSecondaryColor = useThemeColor({}, 'textSecondary');
  const borderColor = useThemeColor({}, 'border');
  const contentBorderColor = useThemeColor({}, 'contentBorder');
  const surfaceColor = useThemeColor({}, 'surface');
  const primaryColor = useThemeColor({}, 'primary');

  const leadingCount = leading?.length ?? 0;
  const trailingCount = trailing?.length ?? 0;
  const leadingRef = useRef(leading);
  leadingRef.current = leading;
  const trailingRef = useRef(trailing);
  trailingRef.current = trailing;

  const [container, setContainer] = useState({ w: 0, h: 0 });
  const [pieces, setPieces] = useState<HtmlPiece[]>(() =>
    splitTopLevelHtml(content || ''),
  );
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [pages, setPages] = useState<PackedBlock[][]>([]);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [measureRound, setMeasureRound] = useState(0);

  const pageH = container.h;
  /** 一页里真正可排正文的高度（减去页脚页码区） */
  const contentH = Math.max(0, pageH - PAGE_FOOTER_H);
  const {
    mode: turnMode,
    turn,
    progress: turnProgress,
    flash: turnFlash,
    begin: beginTurn,
    cancel: cancelTurn,
  } = useInkPageTurn(container.w);

  const heightsRef = useRef<Record<string, number>>({});
  const flushRef = useRef(0);
  const roundsRef = useRef(0);
  const contentKeyRef = useRef(contentKey);
  const readyRef = useRef(false);
  readyRef.current = ready;
  const sigRef = useRef('');
  const indexRef = useRef(0);
  indexRef.current = index;
  const startAtLastRef = useRef(startAtLast);
  startAtLastRef.current = startAtLast;
  /** 已经为哪个 contentKey 应用过「落在最后一页」，避免重排/重渲染时反复跳页 */
  const startAppliedKeyRef = useRef<string | null>(null);
  /** 当前 ready / pages 属于哪个 contentKey（切内容的那一帧 ready 还是旧值，必须核对） */
  const readyKeyRef = useRef<string | null>(null);
  /** 已经为哪个 contentKey 通知过 onReady */
  const readyNotifiedKeyRef = useRef<string | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const contentWidth = Math.max(1, container.w - H_PADDING * 2);

  // 内容切换时重置分页
  useEffect(() => {
    if (contentKeyRef.current === contentKey) return;
    contentKeyRef.current = contentKey;
    cancelTurn();
    roundsRef.current = 0;
    sigRef.current = '';
    heightsRef.current = {};
    startAppliedKeyRef.current = null;
    readyKeyRef.current = null;
    setHeights({});
    setPieces(splitTopLevelHtml(content || ''));
    setPages([]);
    setReady(false);
    setIndex(0);
    setMeasureRound((r) => r + 1);
  }, [contentKey, content]);

  // 从下一个回答退回上一个回答时：排版完成后直接落在最后一页
  useEffect(() => {
    if (!startAtLast || !ready || pages.length === 0) return;
    if (readyKeyRef.current !== contentKey) return;
    if (startAppliedKeyRef.current === contentKey) return;
    startAppliedKeyRef.current = contentKey;
    const last = pages.length - 1;
    if (last > 0) {
      indexRef.current = last;
      setIndex(last);
    }
  }, [contentKey, pages.length, ready, startAtLast]);

  // 新内容排版完成、且（若要求）最后一页已定位后，通知外层可以播翻页动画了
  useEffect(() => {
    if (!ready || pages.length === 0) return;
    if (readyKeyRef.current !== contentKey) return;
    if (startAtLast && startAppliedKeyRef.current !== contentKey) return;
    if (readyNotifiedKeyRef.current === contentKey) return;
    readyNotifiedKeyRef.current = contentKey;
    onReadyRef.current?.(contentKey);
  }, [contentKey, pages.length, ready, startAtLast]);

  const reportHeight = useCallback((key: string, h: number) => {
    if (!Number.isFinite(h)) return;
    const v = Math.max(0, h);
    const prev = heightsRef.current[key];
    if (prev != null && Math.abs(prev - v) < 0.5) return;
    heightsRef.current[key] = v;
    if (flushRef.current) return;
    flushRef.current = requestAnimationFrame(() => {
      flushRef.current = 0;
      setHeights({ ...heightsRef.current });
    });
  }, []);

  useEffect(
    () => () => {
      if (flushRef.current) cancelAnimationFrame(flushRef.current);
    },
    [],
  );

  const blocks: Block[] = useMemo(() => {
    const list: Block[] = [];
    for (let i = 0; i < leadingCount; i += 1) {
      list.push({ key: `L${i}`, kind: 'leading', index: i });
    }
    pieces.forEach((p) => {
      list.push({ key: p.key, kind: 'html', html: p.html, flow: p.flow });
    });
    for (let i = 0; i < trailingCount; i += 1) {
      list.push({ key: `T${i}`, kind: 'trailing', index: i });
    }
    return list;
  }, [leadingCount, pieces, trailingCount]);

  const blockSig = blocks.map((b) => b.key).join(',');

  const handleLinkPress = useCallback(
    (url: string) => {
      if (!url) return;
      const realUrl = extractZhihuRedirectTarget(url);
      const internalPath = parseZhihuUrl(realUrl);
      if (internalPath && internalPath !== '/') {
        router.push(internalPath as any);
      } else {
        Linking.openURL(realUrl).catch(() => {});
      }
    },
    [router],
  );

  const handleImagePress = useCallback((src: string) => {
    setViewerImage(src);
  }, []);

  const cfg: HtmlConfig = useMemo(() => {
    const renderersProps = {
      p: {
        segmentMap: new Map(),
        onPress: () => {},
        fontSizeScale,
        lineHeightScale,
      },
      a: {
        onPress: (_event: any, href: string) => handleLinkPress(href),
      },
      linkcard: {
        onLinkCardPress: handleLinkPress,
        surfaceColor,
        colorScheme,
        linkCardInfo,
      },
      img: {
        onPress: (src: string) => handleImagePress(src),
        onLongPress: () => {},
        width: contentWidth,
        colorScheme,
      },
    };
    const bodySize = 17.5 * fontSizeScale;
    const bodyLine = 17.5 * lineHeightScale;
    // 「素笺」版式：纯黑墨字、纸白页面、衬线正文、细墨线分隔，尽量不用彩色
    const tagsStyles = {
      p: {
        color: INK_TEXT,
        fontFamily: INK_SERIF,
        fontSize: bodySize,
        lineHeight: bodyLine,
        letterSpacing: 0.2,
        marginBottom: 16,
        marginTop: 0,
      },
      // expo-font 只按 Typeface.NORMAL 注册运行时光栅字族：凡是 fontFamily 指向
      // InkSerif / InkSerifBold 的节点都必须把 fontWeight 固定为 normal，
      // 否则 RN 会按 BOLD 槽位找字体失败而回退到系统无衬线粗体。
      b: { color: INK, fontFamily: INK_SERIF_BOLD, fontWeight: 'normal' },
      strong: { color: INK, fontFamily: INK_SERIF_BOLD, fontWeight: 'normal' },
      // 宋体没有真斜体，italic 会让 Roboto 回退成无衬线；用粗衬线作强调
      em: { fontStyle: 'normal', color: INK, fontFamily: INK_SERIF_BOLD },
      img: { borderRadius: 2, marginVertical: 14, display: 'inline' },
      blockquote: {
        borderLeftWidth: 1,
        borderLeftColor: INK_SOFT,
        paddingLeft: 14,
        paddingRight: 8,
        backgroundColor: 'transparent',
        paddingVertical: 6,
        marginVertical: 16,
        fontSize: bodySize,
        lineHeight: bodyLine,
        fontFamily: INK_SERIF,
        letterSpacing: 0.2,
        color: INK_SOFT,
      },
      h1: {
        color: INK,
        fontFamily: INK_SERIF_BOLD,
        fontWeight: 'normal',
        fontSize: 22 * fontSizeScale,
        marginTop: 28,
        marginBottom: 14,
        lineHeight: 22 * lineHeightScale,
        letterSpacing: 0.5,
      },
      h2: {
        color: INK,
        fontFamily: INK_SERIF_BOLD,
        fontWeight: 'normal',
        fontSize: 20 * fontSizeScale,
        marginTop: 24,
        marginBottom: 12,
        lineHeight: 20 * lineHeightScale,
        letterSpacing: 0.5,
      },
      h3: {
        color: INK,
        fontFamily: INK_SERIF_BOLD,
        fontWeight: 'normal',
        fontSize: 18.5 * fontSizeScale,
        marginTop: 20,
        marginBottom: 8,
        lineHeight: 18.5 * lineHeightScale,
        letterSpacing: 0.4,
      },
      ul: {
        paddingLeft: 20,
        color: INK_TEXT,
        fontFamily: INK_SERIF,
        marginVertical: 8,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      ol: {
        paddingLeft: 20,
        color: INK_TEXT,
        fontFamily: INK_SERIF,
        marginVertical: 8,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      li: {
        marginBottom: 6,
        color: INK_TEXT,
        fontFamily: INK_SERIF,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      hr: {
        height: 1,
        backgroundColor: '#C6C6C6',
        marginVertical: 24,
      },
      figure: { marginVertical: 14, alignItems: 'center' },
      figcaption: {
        color: INK_MUTED,
        fontFamily: INK_SERIF,
        fontSize: 12.5 * fontSizeScale,
        letterSpacing: 0.4,
        marginTop: 8,
        textAlign: 'center',
      },
      span: { color: INK_TEXT },
      div: { color: INK_TEXT },
      a: {
        color: INK,
        textDecorationLine: 'underline',
        textDecorationColor: INK_MUTED,
      },
      code: {
        backgroundColor: '#F3F3F3',
        borderWidth: 1,
        borderColor: '#DCDCDC',
        borderRadius: 2,
        paddingHorizontal: 5,
        paddingVertical: 2,
        fontFamily: 'monospace',
        color: INK,
        fontSize: 14 * fontSizeScale,
      },
    };
    const classesStyles = {
      'segment-interactable': {
        textDecorationLine: 'underline',
        textDecorationStyle: 'dashed',
        textDecorationColor: INK,
      },
      'flow-chunk': {
        marginBottom: 0,
      },
    };
    return {
      contentWidth,
      renderersProps,
      tagsStyles,
      classesStyles,
      domVisitors: IMG_DOM_VISITORS,
      defaultTextProps: { selectable },
    };
  }, [
    colorScheme,
    contentBorderColor,
    borderColor,
    contentWidth,
    fontSizeScale,
    handleImagePress,
    handleLinkPress,
    lineHeightScale,
    linkCardInfo,
    primaryColor,
    selectable,
    surfaceColor,
    textColor,
    textSecondaryColor,
  ]);

  // 含图/公式的块在合并测量时高度不可靠，单独用与展示相同的 HtmlBlockView 测量；
  // 纯文本块走单次 RenderHtml 合并测量（快）。
  const simplePieces = useMemo(
    () => pieces.filter((p) => !isComplexPiece(p.html)),
    [pieces],
  );
  const complexPieces = useMemo(
    () => pieces.filter((p) => isComplexPiece(p.html)),
    [pieces],
  );

  // 测量专用渲染器：在单个 RenderHtml 里给每个顶层块套一层 onLayout，一次渲染拿到全部高度
  const measurementRenderers = useMemo(() => {
    const tags = topLevelTags(simplePieces);
    const out: Record<string, any> = {};
    tags.forEach((tag) => {
      const Base = (zhihuRenderers as any)[tag];
      const Measured = (props: any) => {
        const mkey = props.tnode?.attributes?.['data-mkey'];
        const inner = Base
          ? React.createElement(Base, props)
          : props.TDefaultRenderer
            ? React.createElement(props.TDefaultRenderer, props)
            : null;
        if (!mkey) return inner as any;
        return (
          <View
            onLayout={(e) => reportHeight(mkey, e.nativeEvent.layout.height)}
          >
            {inner}
          </View>
        );
      };
      out[tag] = Measured;
    });
    return out;
  }, [simplePieces, reportHeight]);

  const measureSource = useMemo(
    () => ({
      html: `<div>${simplePieces
        .map((p) => markTopLevelPiece(p.html, p.key))
        .join('')}</div>`,
    }),
    [simplePieces],
  );

  // 测量完成：长段落按“约 1/5 屏”在句号/逗号处拆成小段再测（续行块去掉段后空白，
  // 跨页时像书一样在句中自然续页），之后贪心装页，页面基本填满、最后一页才留白。
  useEffect(() => {
    if (ready) return;
    if (!(container.w > 0 && contentH > 0)) return;
    if (!blocks.every((b) => heights[b.key] != null)) return;

    const targetChunk = Math.max(72, contentH * 0.2);
    const splitThreshold = targetChunk * 1.3;
    if (roundsRef.current < 4) {
      const round = roundsRef.current + 1;
      let changed = false;
      const next: HtmlPiece[] = [];
      pieces.forEach((piece, pi) => {
        const h = heights[piece.key] ?? 0;
        const isSplittableP =
          /^<p[\s>]/i.test(piece.html.trim()) && !isComplexPiece(piece.html);
        if (isSplittableP && h > splitThreshold) {
          const rawLen = rawTextLength(piece.html);
          if (rawLen < 24) {
            next.push(piece);
            return;
          }
          const n = Math.max(2, Math.ceil(h / (targetChunk * 0.95)));
          const per = rawLen / n;
          let chunks = splitHtmlSentenceChunks(
            piece.html,
            Math.max(12, per * 0.55),
            Math.max(20, per * 1.55),
          );
          if (!chunks || chunks.length <= 1) {
            next.push(piece);
            return;
          }
          // 末尾残余太少（几个字）就并回前一块，避免下一页开头出现孤零零一两个字
          const lastLen = rawTextLength(chunks[chunks.length - 1]);
          if (chunks.length > 2 && lastLen < Math.max(10, per * 0.3)) {
            const merged = mergePChunks(
              chunks[chunks.length - 2],
              chunks[chunks.length - 1],
            );
            chunks = [...chunks.slice(0, chunks.length - 2), merged];
          }
          changed = true;
          const flow = piece.flow || piece.key;
          const wasCont = /class="[^"]*\bflow-chunk\b/.test(piece.html);
          chunks.forEach((chunk, ci) => {
            const isLast = ci === chunks.length - 1;
            const html =
              !isLast || wasCont ? addHtmlClass(chunk, 'flow-chunk') : chunk;
            next.push({
              key: `${piece.key}-c${round}-${pi}-${ci}`,
              html,
              flow,
            });
          });
          return;
        }
        next.push(piece);
      });
      if (changed) {
        roundsRef.current = round;
        heightsRef.current = {};
        setHeights({});
        setPieces(next);
        setMeasureRound((r) => r + 1);
        return;
      }
    }

    const packed: PackedBlock[][] = [];
    let cur: PackedBlock[] = [];
    let used = 0;
    for (const b of blocks) {
      const rawH = heights[b.key] ?? 0;
      const tooTall = rawH > contentH + 0.5;
      const effH = tooTall ? contentH : rawH;
      if (cur.length > 0 && used + effH > contentH + 0.5) {
        packed.push(cur);
        cur = [];
        used = 0;
      }
      cur.push({ ...b, height: rawH, fit: tooTall });
      used += effH;
    }
    if (cur.length > 0) packed.push(cur);
    sigRef.current = blockSig;
    readyKeyRef.current = contentKey;
    setPages(packed);
    setReady(true);
  }, [blockSig, blocks, container.w, contentH, heights, pieces, ready]);

  // 缓存完成后页尾/页首块数量发生变化（例如专栏卡片晚到）：重新测一遍
  useEffect(() => {
    if (!ready) return;
    if (sigRef.current === blockSig) return;
    sigRef.current = blockSig;
    heightsRef.current = {};
    readyKeyRef.current = null;
    setHeights({});
    setPages([]);
    setReady(false);
    setMeasureRound((r) => r + 1);
  }, [blockSig, ready]);

  // 个别块万一不触发 onLayout 时的兜底，避免一直停在“排版中”
  useEffect(() => {
    if (ready || !(container.w > 0 && contentH > 0)) return;
    const timer = setTimeout(() => {
      if (readyRef.current) return;
      let missing = false;
      for (const b of blocks) {
        if (heightsRef.current[b.key] == null) {
          heightsRef.current[b.key] = 0;
          missing = true;
        }
      }
      if (missing) setHeights({ ...heightsRef.current });
    }, 8000);
    return () => clearTimeout(timer);
  }, [blockSig, blocks, container.w, contentH, ready]);

  // 页数减少时夹回页码
  useEffect(() => {
    if (pages.length === 0) return;
    if (indexRef.current >= pages.length) {
      cancelTurn();
      const next = pages.length - 1;
      indexRef.current = next;
      setIndex(next);
    }
  }, [pages.length, cancelTurn]);

  useEffect(() => {
    if (pages.length > 0) {
      onPageChange?.(Math.min(index, pages.length - 1), pages.length);
    }
  }, [index, onPageChange, pages.length]);

  const totalRef = useRef(0);
  totalRef.current = pages.length;
  const onExitPrevRef = useRef(onExitPrev);
  onExitPrevRef.current = onExitPrev;
  const onExitNextRef = useRef(onExitNext);
  onExitNextRef.current = onExitNext;

  const flip = useCallback(
    (direction: 1 | -1) => {
      const cur = indexRef.current;
      const next = cur + direction;
      if (next < 0) {
        onExitPrevRef.current?.();
        return;
      }
      if (next >= totalRef.current) {
        onExitNextRef.current?.();
        return;
      }
      beginTurn(cur, next, direction, () => {
        if (indexRef.current === next) return;
        indexRef.current = next;
        setIndex(next);
      });
    },
    [beginTurn],
  );

  const gesture = usePagingGesture({
    enabled: ready && pages.length > 0,
    onFlip: flip,
    onHorizontalFlip: onSwitchAnswer,
  });

  const handleLayout = useCallback(
    (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
      const { width, height } = event.nativeEvent.layout;
      setContainer((prev) =>
        Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5
          ? prev
          : { w: width, h: height },
      );
    },
    [],
  );

  const resolveNode = useCallback(
    (b: PackedBlock) => {
      if (b.kind === 'html') {
        return <HtmlBlockView html={b.html || ''} cfg={cfg} />;
      }
      const list =
        b.kind === 'leading' ? leadingRef.current : trailingRef.current;
      return <View>{list?.[b.index ?? 0] ?? null}</View>;
    },
    [cfg],
  );

  const renderPageBlocks = useCallback(
    (pageBlocks: PackedBlock[]) => {
      const out: React.ReactNode[] = [];
      let htmlRun: string[] = [];
      let bufId = 0;
      const flush = () => {
        if (htmlRun.length === 0) return;
        out.push(
          <HtmlBlockView
            key={`g-${bufId++}`}
            html={htmlRun.join('')}
            cfg={cfg}
          />,
        );
        htmlRun = [];
      };
      pageBlocks.forEach((b) => {
        if (b.fit) {
          flush();
          const s = Math.min(1, contentH / Math.max(1, b.height));
          const w0 = Math.max(1, contentWidth);
          out.push(
            <View
              key={`fit-${b.key}`}
              style={{ width: w0, height: contentH, overflow: 'hidden' }}
            >
              <View
                style={{
                  width: w0 / s,
                  transform: [{ scale: s }],
                  transformOrigin: 'top left',
                }}
              >
                {resolveNode(b)}
              </View>
            </View>,
          );
          return;
        }
        if (b.kind === 'html') {
          htmlRun.push(b.html || '');
          return;
        }
        flush();
        out.push(<View key={b.key}>{resolveNode(b)}</View>);
      });
      flush();
      return out;
    },
    [cfg, contentH, contentWidth, resolveNode],
  );

  const windowPages: number[] = [];
  if (ready && pages.length > 0) {
    const from = Math.max(0, index - 1);
    const to = Math.min(pages.length - 1, index + 1);
    for (let i = from; i <= to; i += 1) windowPages.push(i);
  }

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={styles.container}
        onLayout={handleLayout}
      >
        {ready ? (
          windowPages.map((pi) => {
            const pageBlocks = pages[pi] || [];
            const isCurrent = pi === index;
            const top = (pi - index) * pageH;
            const content = (
              <>
                {renderPageBlocks(pageBlocks)}
                <View style={styles.pageFooter} pointerEvents="none">
                  <InkPageNo index={pi} total={pages.length} />
                </View>
              </>
            );
            return (
              <View
                key={pi}
                pointerEvents={isCurrent ? 'auto' : 'none'}
                style={[
                  styles.page,
                  { width: container.w, height: pageH, top },
                ]}
              >
                {content}
              </View>
            );
          })
        ) : container.w > 0 ? (
          <>
            <View
              key={`measure-${measureRound}`}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: H_PADDING,
                top: 0,
                width: contentWidth,
                opacity: 0,
              }}
            >
              {leading?.map((node, i) => (
                <View
                  key={`mL${i}`}
                  collapsable={false}
                  onLayout={(e) =>
                    reportHeight(`L${i}`, e.nativeEvent.layout.height)
                  }
                >
                  {node}
                </View>
              ))}
              {simplePieces.length > 0 ? (
                <RenderHtml
                  contentWidth={contentWidth}
                  source={measureSource}
                  renderers={measurementRenderers as any}
                  tagsStyles={cfg.tagsStyles}
                  classesStyles={cfg.classesStyles}
                  domVisitors={cfg.domVisitors}
                  renderersProps={cfg.renderersProps}
                  systemFonts={SYSTEM_FONTS}
                  ignoredDomTags={IGNORED_DOM_TAGS}
                  defaultTextProps={cfg.defaultTextProps}
                />
              ) : null}
              {complexPieces.map((piece) => (
                <View
                  key={`mC-${piece.key}`}
                  collapsable={false}
                  onLayout={(e) =>
                    reportHeight(piece.key, e.nativeEvent.layout.height)
                  }
                >
                  <HtmlBlockView html={piece.html} cfg={cfg} />
                </View>
              ))}
              {trailing?.map((node, i) => (
                <View
                  key={`mT${i}`}
                  collapsable={false}
                  onLayout={(e) =>
                    reportHeight(`T${i}`, e.nativeEvent.layout.height)
                  }
                >
                  {node}
                </View>
              ))}
            </View>
            <View style={styles.hint} pointerEvents="none">
              <ActivityIndicator size="small" color={primaryColor} />
            </View>
          </>
        ) : null}

        {/* 波浪幕布：纸面幕布扫过整屏，换页藏在纸面铺满的一刻 */}
        {turn != null && pageH > 0 ? (
          <InkRevealCurtain
            mode={turnMode}
            dir={turn.dir}
            phase={turn.phase}
            progress={turnProgress}
            width={container.w}
            height={pageH}
          />
        ) : null}

        {/* 墨闪刷新：切页瞬间整屏黑幕 */}
        <Animated.View
          pointerEvents="none"
          style={[styles.flashCurtain, { opacity: turnFlash }]}
        />

        {ready && pages.length > 0 ? (
          <>
            <Pressable
              accessibilityLabel="上一页"
              onPress={() => flip(-1)}
              style={[styles.tapZone, { left: 0, width: '35%' }]}
            />
            <Pressable
              accessibilityLabel="下一页"
              onPress={() => flip(1)}
              style={[styles.tapZone, { right: 0, width: '35%' }]}
            />
          </>
        ) : null}

        <ImagePreviewModal
          visible={Boolean(viewerImage)}
          imageUrls={viewerImage ? [viewerImage] : []}
          onClose={() => setViewerImage(null)}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: PAPER,
  },
  page: {
    position: 'absolute',
    left: 0,
    paddingHorizontal: H_PADDING,
    backgroundColor: PAPER,
    overflow: 'hidden',
  },
  pageFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: PAGE_FOOTER_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashCurtain: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: INK,
    zIndex: 40,
  },
  hint: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tapZone: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    zIndex: 20,
    backgroundColor: 'transparent',
  },
});
