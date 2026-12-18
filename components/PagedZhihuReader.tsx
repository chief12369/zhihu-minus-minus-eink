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
  Text,
  View,
} from 'react-native';
import RenderHtml from 'react-native-render-html';
import { GestureDetector } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import { useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { ImagePreviewModal } from '@/components/ImagePreviewModal';
import { renderers as zhihuRenderers } from '@/features/rich-content/components/ZhihuContent';
import {
  INK,
  INK_MUTED,
  INK_TEXT,
  PAPER,
} from '@/constants/inkTheme';
import {
  inkTurnTranslate,
  useInkPageTurn,
} from '@/hooks/useInkPageTurn';
import { usePagingGesture } from '@/hooks/useScreenPaging';
import { useSettingsStore } from '@/store/useSettingsStore';
import { extractZhihuRedirectTarget, parseZhihuUrl } from '@/utils/url';
import type { ZhihuSegmentInfo } from '@/types/zhihu';
import {
  addHtmlClass,
  markTopLevelPiece,
  mergePChunks,
  rawTextLength,
  splitHtmlSentenceChunks,
  splitTopLevelHtml,
  topLevelTags,
  type HtmlPiece,
} from '@/utils/pagedHtmlSplit';

const H_PADDING = 20;
/** 页脚页码区高度（dp）：正文排版时预留，避免最后一行压到页码 */
const PAGE_FOOTER_H = 26;
const IGNORED_DOM_TAGS = ['noscript'];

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
    turn,
    progress: turnProgress,
    flash: turnFlash,
    begin: beginTurn,
    cancel: cancelTurn,
  } = useInkPageTurn(pageH);

  const heightsRef = useRef<Record<string, number>>({});
  const flushRef = useRef(0);
  const roundsRef = useRef(0);
  const contentKeyRef = useRef(contentKey);
  const readyRef = useRef(false);
  readyRef.current = ready;
  const sigRef = useRef('');
  const indexRef = useRef(0);
  indexRef.current = index;

  const contentWidth = Math.max(1, container.w - H_PADDING * 2);

  // 内容切换时重置分页
  useEffect(() => {
    if (contentKeyRef.current === contentKey) return;
    contentKeyRef.current = contentKey;
    cancelTurn();
    roundsRef.current = 0;
    sigRef.current = '';
    heightsRef.current = {};
    setHeights({});
    setPieces(splitTopLevelHtml(content || ''));
    setPages([]);
    setReady(false);
    setIndex(0);
    setMeasureRound((r) => r + 1);
  }, [contentKey, content]);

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
    // 墨书版式：纯黑墨字、纸白页面、黑色下划线链接、方角图片，尽量不用彩色
    const tagsStyles = {
      p: {
        color: INK_TEXT,
        fontSize: bodySize,
        lineHeight: bodyLine,
        marginBottom: 15,
        marginTop: 0,
      },
      b: { color: INK_TEXT, fontWeight: 'bold' },
      strong: { color: INK_TEXT, fontWeight: 'bold' },
      em: { fontStyle: 'italic' },
      img: { borderRadius: 2, marginVertical: 12, display: 'inline' },
      blockquote: {
        borderLeftWidth: 3,
        borderLeftColor: INK,
        paddingLeft: 14,
        paddingRight: 10,
        backgroundColor: 'transparent',
        paddingVertical: 8,
        marginVertical: 14,
        fontSize: bodySize,
        lineHeight: bodyLine,
        color: INK_MUTED,
      },
      h1: {
        color: INK,
        fontSize: 22 * fontSizeScale,
        fontWeight: 'bold',
        marginTop: 26,
        marginBottom: 12,
        lineHeight: 22 * lineHeightScale,
      },
      h2: {
        color: INK,
        fontSize: 20 * fontSizeScale,
        fontWeight: 'bold',
        marginTop: 22,
        marginBottom: 10,
        lineHeight: 20 * lineHeightScale,
      },
      h3: {
        color: INK,
        fontSize: 18.5 * fontSizeScale,
        fontWeight: 'bold',
        marginTop: 18,
        marginBottom: 8,
        lineHeight: 18.5 * lineHeightScale,
      },
      ul: {
        paddingLeft: 20,
        color: INK_TEXT,
        marginVertical: 8,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      ol: {
        paddingLeft: 20,
        color: INK_TEXT,
        marginVertical: 8,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      li: {
        marginBottom: 6,
        color: INK_TEXT,
        fontSize: bodySize,
        lineHeight: bodyLine,
      },
      hr: {
        height: 1,
        backgroundColor: INK,
        marginVertical: 22,
      },
      figure: { marginVertical: 12, alignItems: 'center' },
      figcaption: {
        color: INK_MUTED,
        fontSize: 13 * fontSizeScale,
        marginTop: 6,
        textAlign: 'center',
        opacity: 0.8,
      },
      span: { color: INK_TEXT },
      div: { color: INK_TEXT },
      a: {
        color: INK,
        textDecorationLine: 'underline',
        textDecorationColor: INK,
      },
      code: {
        backgroundColor: '#EFEFEF',
        borderWidth: 1,
        borderColor: '#CCCCCC',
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
            onLayout={(e) =>
              reportHeight(mkey, e.nativeEvent.layout.height)
            }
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
          /^<p[\s>]/i.test(piece.html.trim()) &&
          !isComplexPiece(piece.html);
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
          if (
            chunks.length > 2 &&
            lastLen < Math.max(10, per * 0.3)
          ) {
            const merged = mergePChunks(
              chunks[chunks.length - 2],
              chunks[chunks.length - 1],
            );
            chunks = [
              ...chunks.slice(0, chunks.length - 2),
              merged,
            ];
          }
          changed = true;
          const flow = piece.flow || piece.key;
          const wasCont = /class="[^"]*\bflow-chunk\b/.test(piece.html);
          chunks.forEach((chunk, ci) => {
            const isLast = ci === chunks.length - 1;
            const html =
              !isLast || wasCont
                ? addHtmlClass(chunk, 'flow-chunk')
                : chunk;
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
    setPages(packed);
    setReady(true);
  }, [blockSig, blocks, container.w, contentH, heights, pieces, ready]);

  // 缓存完成后页尾/页首块数量发生变化（例如专栏卡片晚到）：重新测一遍
  useEffect(() => {
    if (!ready) return;
    if (sigRef.current === blockSig) return;
    sigRef.current = blockSig;
    heightsRef.current = {};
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
      onPageChange?.(
        Math.min(index, pages.length - 1),
        pages.length,
      );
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
    (event: {
      nativeEvent: { layout: { width: number; height: number } };
    }) => {
      const { width, height } = event.nativeEvent.layout;
      setContainer((prev) =>
        Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5
          ? prev
          : { w: width, h: height },
      );
    },
    [],
  );

  const resolveNode = useCallback((b: PackedBlock) => {
    if (b.kind === 'html') {
      return <HtmlBlockView html={b.html || ''} cfg={cfg} />;
    }
    const list =
      b.kind === 'leading' ? leadingRef.current : trailingRef.current;
    return <View>{list?.[b.index ?? 0] ?? null}</View>;
  }, [cfg]);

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

  const incomingY = inkTurnTranslate(turn, turnProgress, pageH);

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
            const isIncoming = turn != null && pi === turn.to;
            const isOutgoing = turn != null && pi === turn.from;
            // 过渡期间旧页留在原位被盖住，新页从屏外滑入；结束后各自归位
            const top = isOutgoing ? 0 : (pi - index) * pageH;
            const zIndex = isIncoming ? 3 : isOutgoing ? 2 : 0;
            return (
              <Animated.View
                key={pi}
                pointerEvents={isCurrent ? 'auto' : 'none'}
                style={[
                  styles.page,
                  { width: container.w, height: pageH, top, zIndex },
                  isIncoming && incomingY != null
                    ? { transform: [{ translateY: incomingY }] }
                    : null,
                ]}
              >
                {renderPageBlocks(pageBlocks)}
                <View style={styles.pageFooter} pointerEvents="none">
                  <Text style={styles.pageFooterText}>
                    {`— ${pi + 1} / ${pages.length} —`}
                  </Text>
                </View>
                {isIncoming ? (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.turnEdge,
                      turn?.dir === 1
                        ? styles.turnEdgeTop
                        : styles.turnEdgeBottom,
                    ]}
                  />
                ) : null}
              </Animated.View>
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
  pageFooterText: {
    color: '#7A7A7A',
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 1.6,
    includeFontPadding: false,
  },
  turnEdge: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: INK,
  },
  turnEdgeTop: {
    top: 0,
  },
  turnEdgeBottom: {
    bottom: 0,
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
