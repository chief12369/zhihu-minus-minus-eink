import { InkPager, type InkPagerHandle } from '@/components/InkPager';
import { InkDiamond } from '@/components/InkOrnament';
import { DailyInkPage, InkEmptyState } from '@/components/InkPages';
import { INK_SERIF_BOLD } from '@/constants/inkTheme';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo } from 'react';
import { Image } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { getDailyBefore, getDailyLatest } from '@/api/zhihu';
import { Text, useThemeColor, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  type CollapsibleChromeScrollOptions,
  useCollapsibleChromeScroll,
} from '@/hooks/useCollapsibleChromeScroll';
import { refreshInfiniteQuery } from '@/utils/query';
import { PullToRefresh } from './PullToRefresh';

const MIN_REFRESH_INDICATOR_MS = 500;
const DAILY_PAGE_BOTTOM = 96;

// --- 类型定义 ---
type Story = {
  id: number;
  title: string;
  hint: string;
  images: string[];
  type?: number;
};
type ListItem = { type: 'date'; date: string } | { type: 'story'; data: Story };

interface DailyListHandle {
  scrollToOffset: (args: { offset: number; animated?: boolean }) => void;
  refresh: () => void;
}

// --- 辅助函数：格式化日期 ---
const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  const month = dateStr.substring(4, 6);
  const day = dateStr.substring(6, 8);
  return `${month}月${day}日`;
};

// --- 骨架屏组件 ---
const SkeletonCard = () => {
  const opacity = useSharedValue(0.3);
  const colorScheme = useColorScheme();
  const skeletonBg = Colors[colorScheme].border;

  React.useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.7, { duration: 800 }),
        withTiming(0.3, { duration: 800 }),
      ),
      -1,
    );
  }, [opacity]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View type="surface" className="flex-row mx-3 mb-3 p-3 rounded-xl">
      <Animated.View
        style={[
          {
            width: 80,
            height: 80,
            borderRadius: 8,
            backgroundColor: skeletonBg,
          },
          animatedStyle,
        ]}
      />
      <View className="flex-1 ml-3 justify-center bg-transparent">
        <Animated.View
          style={[
            {
              width: '90%',
              height: 20,
              backgroundColor: skeletonBg,
              marginBottom: 10,
            },
            animatedStyle,
          ]}
        />
        <Animated.View
          style={[
            { width: '40%', height: 14, backgroundColor: skeletonBg },
            animatedStyle,
          ]}
        />
      </View>
    </View>
  );
};

export const DailyList = React.forwardRef<
  DailyListHandle,
  {
    insets: EdgeInsets;
    chrome: CollapsibleChromeScrollOptions;
    onRefreshStateChange?: (isRefreshing: boolean) => void;
  }
>(({ insets, chrome, onRefreshStateChange }, ref) => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const backgroundColor = useThemeColor({}, 'background');
  const indicatorTrackColor = useThemeColor({}, 'border');
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const refreshInFlightRef = React.useRef(false);
  const pagerRef = React.useRef<InkPagerHandle>(null);

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['zhihu-daily'],
    queryFn: ({ pageParam = '' }) => {
      if (pageParam) {
        return getDailyBefore(pageParam as string);
      }
      return getDailyLatest();
    },
    initialPageParam: '',
    getNextPageParam: (lastPage) => lastPage.date,
  });

  const handleRefresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;

    refreshInFlightRef.current = true;
    const startedAt = Date.now();
    setIsRefreshing(true);
    onRefreshStateChange?.(true);
    try {
      await refreshInfiniteQuery(queryClient, ['zhihu-daily'], refetch);
    } catch (_e) {
    } finally {
      const remaining = MIN_REFRESH_INDICATOR_MS - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, remaining));
      }
      setIsRefreshing(false);
      onRefreshStateChange?.(false);
      refreshInFlightRef.current = false;
      pagerRef.current?.scrollToTop();
    }
  }, [queryClient, refetch, onRefreshStateChange]);

  const flattenedData = useMemo(() => {
    if (!data) return [];
    const items: ListItem[] = [];
    data.pages.forEach((page) => {
      if (page.date) {
        items.push({ type: 'date', date: page.date });
      }
      if (Array.isArray(page.stories)) {
        page.stories.forEach((story: Story) => {
          items.push({ type: 'story', data: story });
        });
      }
    });
    return items;
  }, [data]);

  // 一屏一页：把 日期行 + 报道 转成每页一条报道（日期作为页眉）
  const inkPages = React.useMemo(() => {
    const pages: Array<{ story: Story; dateLabel: string }> = [];
    let currentDateLabel = '';
    flattenedData.forEach((item) => {
      if (item.type === 'date') {
        currentDateLabel = formatDate(item.date);
      } else {
        pages.push({ story: item.data, dateLabel: currentDateLabel });
      }
    });
    return pages;
  }, [flattenedData]);

  React.useImperativeHandle(ref, () => ({
    scrollToOffset: (args) => {
      if (args.offset <= 0.5) pagerRef.current?.scrollToTop();
    },
    refresh: handleRefresh,
  }));

  if (isLoading && !isRefreshing) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#FFFFFF',
          paddingTop: insets.top + 120,
          alignItems: 'center',
        }}
      >
        <InkDiamond size={7} />
        <Text
          style={{
            color: '#000000',
            fontFamily: INK_SERIF_BOLD,
            fontSize: 16,
            letterSpacing: 4,
            marginTop: 16,
          }}
        >
          正在排版…
        </Text>
      </View>
    );
  }

  if (!isLoading && !isRefreshing && flattenedData.length === 0) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#FFFFFF',
          paddingTop: insets.top + 90,
          paddingHorizontal: 24,
        }}
      >
        <InkEmptyState
          icon="alert-circle-outline"
          title="日报还没来"
          hint="可能是网络问题，或者知乎日报今天还没更新。"
          actionLabel="重试一下"
          onAction={() => void refetch()}
        />
      </View>
    );
  }

  const handleCenterPress = (index: number) => {
    const page = inkPages[index];
    if (!page) return;
    router.push({
      pathname: `/article/${page.story.id}`,
      params: { source: 'daily' },
    } as any);
  };

  return (
    <InkPager
      ref={pagerRef}
      pages={inkPages}
      getKey={(page, index) => `daily-${page.story.id}-${index}`}
      onRefresh={handleRefresh}
      isRefreshing={isRefreshing}
      onEndReached={() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
      }}
      tapZoneBottomInset={DAILY_PAGE_BOTTOM}
      onCenterPress={handleCenterPress}
      renderPage={(page, pageIndex, info) => (
        <DailyInkPage
          story={page.story}
          dateLabel={page.dateLabel}
          topPadding={insets.top + 70}
          bottomPadding={DAILY_PAGE_BOTTOM}
          pageIndex={pageIndex}
          pageTotal={info.total}
        />
      )}
    />
  );
});
