import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type LayoutChangeEvent,
  PixelRatio,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { hasAuthenticationCookie } from '@/api/client';
import type { FeedItem } from '@/api/zhihu';
import {
  InkDiamond,
  InkEmptyArt,
  InkFlourish,
  InkPageNo,
} from '@/components/InkOrnament';
import {
  INK,
  INK_MUTED,
  INK_SERIF,
  INK_SERIF_BOLD,
  INK_SOFT,
  INK_TEXT,
  PAPER,
} from '@/constants/inkTheme';
import { seedRichContentFromFeedItem } from '@/utils/contentCache';
import type { CollapsedGroup } from '@/utils/feedFilter';
import { useAuthStore } from '@/store/useAuthStore';
import type { HotItem } from './HotCard';

type AppRouter = ReturnType<typeof useRouter>;

const BODY_FONT_SIZE = 17.5;
const BODY_LINE_HEIGHT = 31;

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) =>
      String.fromCharCode(Number(code)),
    );
}

/** 把知乎 HTML 摘要转成纯文本（保留换行，去掉标签与多余空白） */
export function htmlToPlainText(value: unknown): string {
  if (typeof value !== 'string') return '';
  const withBreaks = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function segmentToText(segment: unknown): string {
  if (typeof segment === 'string') return htmlToPlainText(segment);
  if (!segment || typeof segment !== 'object') return '';
  const value = segment as {
    type?: string;
    content?: unknown;
    data_draft_title?: unknown;
  };
  if (
    typeof value.content === 'string' &&
    value.type !== 'image' &&
    value.type !== 'video' &&
    value.type !== 'link_card'
  ) {
    return htmlToPlainText(value.content);
  }
  if (typeof value.data_draft_title === 'string') {
    return value.data_draft_title;
  }
  return '';
}

/** 提取一条 FeedItem 的纯文本正文 */
export function extractFeedBody(item: FeedItem): string {
  if (typeof item.excerpt === 'string') {
    const text = htmlToPlainText(item.excerpt);
    if (text) return text;
  }
  if (Array.isArray(item.content)) {
    const parts = item.content.map(segmentToText).filter(Boolean);
    if (parts.length > 0) return parts.join('\n');
  }
  if (typeof item.excerpt === 'string') return htmlToPlainText(item.excerpt);
  if (typeof item.titleString === 'string') return item.titleString;
  return '';
}

export function openFeedItemDetail(
  router: AppRouter,
  item: FeedItem,
  options: { tab?: string; cookies?: string | null; body?: string } = {},
) {
  const cleanTitle =
    typeof item.title === 'string' ? item.title : item.titleString || '';
  const isGuest = !options.cookies;

  if (item.type === 'videos') {
    router.push({
      pathname: '/video/[id]',
      params: { id: item.id, title: cleanTitle },
    } as any);
    return;
  }

  if (isGuest) {
    router.push({
      pathname: '/guest/detail',
      params: {
        item: JSON.stringify({
          ...item,
          title: cleanTitle,
          excerpt:
            options.body ??
            (typeof item.excerpt === 'string' ? item.excerpt : ''),
        }),
      },
    } as any);
    return;
  }

  const params: Record<string, unknown> = {
    id: item.id,
    title: cleanTitle,
    questionId: item.questionId,
  };
  if (options.tab) {
    params.source = 'feed';
    params.tab = options.tab;
  }
  if (item.type === 'answers') {
    router.push({ pathname: '/answer/[id]', params } as any);
  } else if (item.type === 'articles') {
    router.push({ pathname: '/article/[id]', params } as any);
  } else if (item.type === 'pins') {
    router.push({ pathname: '/pin/[id]', params } as any);
  } else {
    router.push({ pathname: '/question/[id]', params } as any);
  }
}

export function openHotItemDetail(
  router: AppRouter,
  item: HotItem,
  cookies?: string | null,
) {
  if (!cookies) {
    router.push({
      pathname: '/guest/detail',
      params: {
        item: JSON.stringify({
          id: item.id,
          title: item.title,
          excerpt: item.excerpt,
          image: item.image,
          hotValue: item.hotValue,
          rank: item.rank,
          type: 'questions',
        }),
      },
    } as any);
    return;
  }
  router.push(`/question/${item.questionId}` as any);
}

interface InkPageFrameProps {
  topPadding: number;
  bottomPadding: number;
  kicker?: string;
  meta?: string;
  title?: string;
  body: string;
  footerLabel?: string;
  onFooterPress?: () => void;
  /** 当前页序号（从 0 开始）；与 pageTotal 一起显示页脚「— 3 / 48 —」 */
  pageIndex?: number;
  pageTotal?: number;
}

/**
 * 一页的版式骨架（「素笺」版式）：纸白底、墨黑字、书卷衬线标题。
 * 页眉：◇ 栏目 · 作者 · 类型 ……… 赞同 / 评论  + 一道细墨线
 * 标题下是一缕墨丝装饰；正文占满剩余高度按实际行数截断；
 * 页脚是细线描边的「展开全文」按钮（留白更多、不再是实心黑块）与居中页码。
 */
export function InkPageFrame({
  topPadding,
  bottomPadding,
  kicker,
  meta,
  title,
  body,
  footerLabel,
  onFooterPress,
  pageIndex,
  pageTotal,
}: InkPageFrameProps) {
  const [bodyHeight, setBodyHeight] = useState(0);
  const handleBodyLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    setBodyHeight((previous) => (previous === next ? previous : next));
  }, []);

  // 行高会跟随系统字体缩放（fontScale），必须按实际行高计算能放几行，
  // 否则最后一行会被容器裁掉半截。
  const fontScale = PixelRatio.getFontScale() || 1;
  const effectiveLineHeight = BODY_LINE_HEIGHT * fontScale;
  const lines =
    bodyHeight > 0
      ? Math.max(1, Math.floor((bodyHeight - 2) / effectiveLineHeight))
      : 6;

  const hasPageNo = pageIndex != null && pageTotal != null && pageTotal > 0;

  return (
    <View
      style={[
        styles.frame,
        { paddingTop: topPadding, paddingBottom: bottomPadding },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.kickerWrap}>
          <InkDiamond style={styles.kickerMark} />
          <Text style={styles.kicker} numberOfLines={1}>
            {kicker || ''}
          </Text>
        </View>
        {meta ? (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <View style={styles.rule} />
      {title ? (
        <>
          <Text style={styles.title} numberOfLines={4}>
            {title}
          </Text>
          <View style={styles.flourishWrap}>
            <InkFlourish width={46} height={8} />
          </View>
        </>
      ) : null}
      <View
        style={[styles.bodyWrap, title ? styles.bodyWrapWithTitle : null]}
        onLayout={handleBodyLayout}
      >
        {body ? (
          <Text style={styles.body} numberOfLines={lines}>
            {body}
          </Text>
        ) : null}
      </View>
      {footerLabel && onFooterPress ? (
        <Pressable
          accessibilityLabel={footerLabel}
          accessibilityRole="button"
          onPress={onFooterPress}
          style={styles.footer}
        >
          <Text style={styles.footerText}>{footerLabel}</Text>
          <Ionicons
            name={footerLabel.startsWith('收起') ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={INK}
            style={styles.footerIcon}
          />
        </Pressable>
      ) : null}
      {hasPageNo ? (
        <InkPageNo
          index={pageIndex ?? 0}
          total={pageTotal ?? 0}
          style={styles.pageNo}
        />
      ) : null}
    </View>
  );
}

/** 「素笺」空状态 / 错误状态：远山月线描 + 衬线标题 + 细线描边按钮 */
export function InkEmptyState({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.emptyWrap}>
      <InkEmptyArt width={132} height={92} />
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Text style={styles.emptyHint}>{hint}</Text> : null}
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          style={styles.emptyBtn}
        >
          <Text style={styles.emptyBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export type InkFeedModel =
  | { kind: 'feed'; item: FeedItem }
  | { kind: 'hot'; item: HotItem }
  | {
      kind: 'collapsed';
      group: CollapsedGroup;
      expanded: boolean;
      showReason: boolean;
    };

interface FeedInkPageProps {
  model: InkFeedModel;
  tab?: string;
  topPadding: number;
  bottomPadding: number;
  onCollapsedPress?: (group: CollapsedGroup) => void;
  /** 外部接管「展开全文」打开（例如内嵌阅读，不走 router.push） */
  onOpenDetail?: () => void;
  /** 页脚页码信息 */
  pageIndex?: number;
  pageTotal?: number;
}

const TYPE_LABEL: Record<FeedItem['type'], string> = {
  answers: '回答',
  articles: '文章',
  pins: '想法',
  questions: '问题',
  videos: '视频',
};

export function FeedInkPage({
  model,
  tab,
  topPadding,
  bottomPadding,
  onCollapsedPress,
  onOpenDetail,
  pageIndex,
  pageTotal,
}: FeedInkPageProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { cookies } = useAuthStore();

  const feedItem = model.kind === 'feed' ? model.item : null;
  const isAuthenticated = hasAuthenticationCookie(cookies);
  useEffect(() => {
    if (!feedItem || !cookies) return;
    // 与 FeedCard 保持一致：提前把卡片内联正文写入详情缓存，打开更快
    seedRichContentFromFeedItem(queryClient, feedItem, isAuthenticated);
  }, [feedItem, cookies, isAuthenticated, queryClient]);

  const body = useMemo(() => {
    if (model.kind === 'feed') return extractFeedBody(model.item);
    if (model.kind === 'hot') return htmlToPlainText(model.item.excerpt);
    const reasons = model.showReason && !model.expanded ? model.group.reasons : [];
    return reasons.length > 0 ? `折叠原因：${reasons.join('、')}` : '';
  }, [model]);

  if (model.kind === 'collapsed') {
    const count = model.group.items.length;
    return (
      <InkPageFrame
        topPadding={topPadding}
        bottomPadding={bottomPadding}
        kicker="已折叠内容"
        title={model.expanded ? `已展开 ${count} 条` : `已折叠 ${count} 条`}
        body={body}
        footerLabel={model.expanded ? '收起这组内容' : `展开这 ${count} 条`}
        onFooterPress={() => onCollapsedPress?.(model.group)}
        pageIndex={pageIndex}
        pageTotal={pageTotal}
      />
    );
  }

  if (model.kind === 'hot') {
    const item = model.item;
    const metaParts: string[] = [];
    if (item.hotValue) metaParts.push(`热度 ${item.hotValue}`);
    if (item.answerCount) metaParts.push(`${item.answerCount} 个回答`);
    return (
      <InkPageFrame
        topPadding={topPadding}
        bottomPadding={bottomPadding}
        kicker={`热榜 · 第 ${item.rank} 名`}
        meta={metaParts.join(' · ')}
        title={item.title}
        body={body}
        footerLabel="展开全文"
        onFooterPress={() =>
          onOpenDetail ? onOpenDetail() : openHotItemDetail(router, item, cookies)
        }
        pageIndex={pageIndex}
        pageTotal={pageTotal}
      />
    );
  }

  const item = model.item;
  const cleanTitle =
    typeof item.title === 'string' ? item.title.trim() : item.titleString || '';
  const title = cleanTitle || item.author?.name || '';
  const metaParts: string[] = [];
  if (item.voteCount != null) metaParts.push(`赞同 ${item.voteCount}`);
  if (item.commentCount != null) metaParts.push(`评论 ${item.commentCount}`);
  const kickerParts: string[] = [];
  if (item.author?.name) kickerParts.push(item.author.name);
  kickerParts.push(TYPE_LABEL[item.type] || '内容');
  return (
    <InkPageFrame
      topPadding={topPadding}
      bottomPadding={bottomPadding}
      kicker={kickerParts.join(' · ')}
      meta={metaParts.join(' · ')}
      title={title}
      body={body}
      footerLabel="展开全文"
      onFooterPress={() =>
        onOpenDetail
          ? onOpenDetail()
          : openFeedItemDetail(router, item, { tab, cookies, body })
      }
      pageIndex={pageIndex}
      pageTotal={pageTotal}
    />
  );
}

export interface InkDailyStory {
  id: number | string;
  title: string;
  hint?: string;
  images?: string[];
}

export function DailyInkPage({
  story,
  dateLabel,
  topPadding,
  bottomPadding,
  pageIndex,
  pageTotal,
}: {
  story: InkDailyStory;
  dateLabel?: string;
  topPadding: number;
  bottomPadding: number;
  pageIndex?: number;
  pageTotal?: number;
}) {
  const router = useRouter();
  const body = htmlToPlainText(story.hint || '');
  return (
    <InkPageFrame
      topPadding={topPadding}
      bottomPadding={bottomPadding}
      kicker="知乎日报"
      meta={dateLabel}
      title={story.title}
      body={body}
      footerLabel="展开全文"
      onFooterPress={() =>
        router.push({
          pathname: `/article/${story.id}`,
          params: { source: 'daily' },
        } as any)
      }
      pageIndex={pageIndex}
      pageTotal={pageTotal}
    />
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    backgroundColor: PAPER,
    paddingHorizontal: 25,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 20,
  },
  kickerWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  kickerMark: {
    marginRight: 9,
    marginLeft: 1,
  },
  kicker: {
    flex: 1,
    color: INK_SOFT,
    fontFamily: INK_SERIF,
    fontSize: 13,
    fontWeight: 'normal',
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  meta: {
    color: INK_MUTED,
    fontSize: 12,
    fontWeight: 'normal',
    letterSpacing: 0.8,
    marginLeft: 12,
    includeFontPadding: false,
  },
  rule: {
    height: 1,
    backgroundColor: INK,
    marginTop: 9,
    marginBottom: 22,
  },
  title: {
    color: INK,
    fontFamily: INK_SERIF_BOLD,
    fontSize: 23,
    lineHeight: 34,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  flourishWrap: {
    marginTop: 12,
  },
  bodyWrap: {
    flex: 1,
    overflow: 'hidden',
    marginTop: 16,
  },
  bodyWrapWithTitle: {
    marginTop: 13,
  },
  body: {
    color: INK_TEXT,
    fontFamily: INK_SERIF,
    fontSize: BODY_FONT_SIZE,
    lineHeight: BODY_LINE_HEIGHT,
    fontWeight: 'normal',
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  footer: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: INK,
    backgroundColor: PAPER,
    marginTop: 14,
    height: 50,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerPressed: {
    backgroundColor: INK,
  },
  footerText: {
    color: INK,
    fontFamily: INK_SERIF,
    fontSize: 15.5,
    fontWeight: 'normal',
    letterSpacing: 5,
    includeFontPadding: false,
  },
  footerIcon: {
    marginLeft: 3,
    marginTop: 1,
  },
  footerTextPressed: {
    color: PAPER,
  },
  pageNo: {
    marginTop: 12,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  emptyTitle: {
    marginTop: 20,
    color: INK,
    fontFamily: INK_SERIF_BOLD,
    fontSize: 20,
    letterSpacing: 2.5,
    includeFontPadding: false,
  },
  emptyHint: {
    marginTop: 10,
    color: INK_MUTED,
    fontSize: 13.5,
    lineHeight: 22,
    letterSpacing: 0.4,
    maxWidth: 252,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyBtn: {
    marginTop: 24,
    paddingHorizontal: 32,
    height: 46,
    borderWidth: 1,
    borderColor: INK,
    backgroundColor: PAPER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBtnPressed: {
    backgroundColor: INK,
  },
  emptyBtnText: {
    color: INK,
    fontFamily: INK_SERIF,
    fontSize: 15,
    fontWeight: 'normal',
    letterSpacing: 4,
    includeFontPadding: false,
  },
  emptyBtnTextPressed: {
    color: PAPER,
  },
});
