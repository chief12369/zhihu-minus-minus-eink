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
import { seedRichContentFromFeedItem } from '@/utils/contentCache';
import type { CollapsedGroup } from '@/utils/feedFilter';
import { useAuthStore } from '@/store/useAuthStore';
import type { HotItem } from './HotCard';

type AppRouter = ReturnType<typeof useRouter>;

const INK = '#000000';
const PAPER = '#FFFFFF';
const BODY_FONT_SIZE = 17;
const BODY_LINE_HEIGHT = 28;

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
}

/**
 * 一页的版式骨架：纯白底、纯黑字、细黑分隔线。
 * 标题下方正文占满剩余高度，按实际可用高度计算行数截断；
 * 不足一屏时自然留白，底部是“展开全文”按钮。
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

  return (
    <View
      style={[
        styles.frame,
        { paddingTop: topPadding, paddingBottom: bottomPadding },
      ]}
    >
      <View style={styles.headerRow}>
        <Text style={styles.kicker} numberOfLines={1}>
          {kicker || ''}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {meta || ''}
        </Text>
      </View>
      <View style={styles.rule} />
      {title ? (
        <Text style={styles.title} numberOfLines={4}>
          {title}
        </Text>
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
        footerLabel="展开全文 ▾"
        onFooterPress={() =>
          onOpenDetail ? onOpenDetail() : openHotItemDetail(router, item, cookies)
        }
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
  if (item.actionText) kickerParts.push(item.actionText);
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
      footerLabel="展开全文 ▾"
      onFooterPress={() =>
        onOpenDetail
          ? onOpenDetail()
          : openFeedItemDetail(router, item, { tab, cookies, body })
      }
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
}: {
  story: InkDailyStory;
  dateLabel?: string;
  topPadding: number;
  bottomPadding: number;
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
      footerLabel="展开全文 ▾"
      onFooterPress={() =>
        router.push({
          pathname: `/article/${story.id}`,
          params: { source: 'daily' },
        } as any)
      }
    />
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    backgroundColor: PAPER,
    paddingHorizontal: 22,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 22,
  },
  kicker: {
    flex: 1,
    color: INK,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  meta: {
    color: INK,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 12,
    includeFontPadding: false,
  },
  rule: {
    height: 1,
    backgroundColor: INK,
    marginTop: 8,
    marginBottom: 16,
  },
  title: {
    color: INK,
    fontSize: 23,
    lineHeight: 33,
    fontWeight: '800',
    includeFontPadding: false,
  },
  bodyWrap: {
    flex: 1,
    overflow: 'hidden',
    marginTop: 16,
  },
  bodyWrapWithTitle: {
    marginTop: 14,
  },
  body: {
    color: INK,
    fontSize: BODY_FONT_SIZE,
    lineHeight: BODY_LINE_HEIGHT,
    fontWeight: '500',
    includeFontPadding: false,
  },
  footer: {
    borderWidth: 2,
    borderColor: INK,
    backgroundColor: PAPER,
    marginTop: 12,
    paddingVertical: 16,
    paddingHorizontal: 12,
    minHeight: 62,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerText: {
    color: INK,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
});
