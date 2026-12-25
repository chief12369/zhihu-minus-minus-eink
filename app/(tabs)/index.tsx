import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import {
  type QueryClient,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import PagerView, {
  type PagerViewOnPageScrollEvent,
} from 'react-native-pager-view';
import Animated, {
  Extrapolate,
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
  useEvent,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
// 使用 @ 别名导入组件
import {
  FEED_URLS,
  type FeedItem,
  getContentVoteCount,
  getContentVoteState,
  getFeed,
  getQuestionAnswers,
  type RawFeedItem,
  type RawFeedTarget,
} from '@/api/zhihu';
import { BouncyButton } from '@/components/BouncyButton';
import { DailyList } from '@/components/DailyList';
import { FeedCard } from '@/components/FeedCard';
import { HotCard, type HotItem } from '@/components/HotCard';
import {
  InlineDetailOverlay,
  type InlineAnswerTarget,
  prefetchInlineAnswer,
} from '@/components/InlineDetailOverlay';
import { InkPager, type InkPagerHandle } from '@/components/InkPager';
import {
  InkBrushStroke,
  InkDiamond,
  InkSeal,
} from '@/components/InkOrnament';
import { INK_SERIF_BOLD } from '@/constants/inkTheme';
import {
  extractFeedBody,
  FeedInkPage,
  InkEmptyState,
  type InkFeedModel,
  openFeedItemDetail,
  openHotItemDetail,
} from '@/components/InkPages';
import { PullToRefresh } from '@/components/PullToRefresh';
import { RecentMoments } from '@/components/RecentMoments';
import { Text, useThemeColor, View } from '@/components/Themed';
import { hasReusableAnswerDetail } from '@/features/rich-content';
import { useCollapsibleChromeScroll } from '@/hooks/useCollapsibleChromeScroll';
import {
  type FeedCacheContext,
  feedCacheRepository,
} from '@/storage/feedCacheRepository';
import {
  type FeedExposureContext,
  feedExposureRepository,
} from '@/storage/feedExposureRepository';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { formatRelativeTime } from '@/utils/date';
import { supportsLocalFeedDedup } from '@/utils/feedDedup';
import {
  applyFeedFilter,
  type CollapsedGroup,
  type FeedFilterRules,
  isCollapsedGroup,
  supportsLocalFeedFilter,
} from '@/utils/feedFilter';
import {
  type FeedContentIdentity,
  getFeedContentIdentity,
  getFeedContentKey,
  getInMemoryFeedKey,
} from '@/utils/feedIdentity';
import type { EpdTurnAnim } from '@/utils/epdPageTurn';
import { resolveLocalAccountKey } from '@/utils/localAccount';
import { refreshInfiniteQuery } from '@/utils/query';
import ProfileScreen from './profile';
import PublishScreen from './publish';

// 统一的所有可滑动的页面索引
// 0: 关注, 1: 推荐, 2: 热榜, 3: 日报, 4: 发布, 5: 我的
const TABS = [
  'following',
  'recommend',
  'local',
  'hot',
  'daily',
  'publish',
  'profile',
] as const;
type TabType = (typeof TABS)[number];
type FeedTabType = keyof typeof FEED_URLS;
type FeedListItem = FeedItem | HotItem | CollapsedGroup;
const AUTO_HIDE_NAV_TABS: readonly TabType[] = [
  'following',
  'recommend',
  'local',
  'hot',
  'daily',
];
const TOP_NAV_HEIGHT = 50;
const BOTTOM_INDICATOR_WIDTH = 20;
const BOTTOM_NAV_HEIGHT = 64;
const AnimatedPagerView = Animated.createAnimatedComponent(PagerView);

function isTabType(value: string): value is TabType {
  return (TABS as readonly string[]).includes(value);
}

interface TabListHandle {
  scrollToOffset: (args: { offset: number; animated?: boolean }) => void;
  refresh?: () => void;
  flipPage?: (direction: 1 | -1, anim?: EpdTurnAnim) => void;
}

interface FeedListHandle extends TabListHandle {
  refresh: () => void;
}

// 隐藏模式下被过滤项不占行，一页内容可能所剩无几甚至为空——列表不足一屏时
// 用户无法滚动，onEndReached 不会再触发，列表就此卡住。故在该模式下主动补页
// 直到攒够 MIN_RENDERABLE_ITEMS 行；同时用 MAX_AUTO_FETCH_ROUNDS 限制单轮
// 刷新内的补页次数，避免高过滤率下无节制连续请求。触顶后由 footer 给出提示。
// 折叠模式下过滤项仍占一行，不需要补页。
const MIN_RENDERABLE_ITEMS = 8;
const MAX_AUTO_FETCH_ROUNDS = 3;
const MIN_REFRESH_INDICATOR_MS = 500;
// 整屏翻页模式下，当前页停留满该时长才记为一次曝光（对齐上游 minimumViewTime）
const FEED_EXPOSURE_VIEW_DELAY_MS = 800;

export default function HomeScreen() {
  const { width: windowWidth } = useWindowDimensions();

  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { visibleTabs, defaultTab, localCityName, useNativeIOSBottomTabs } =
    useSettingsStore();
  const nativeIOSBottomTabs = Platform.OS === 'ios' && useNativeIOSBottomTabs;

  // 动态过滤 Tabs
  const currentTabs = useMemo(() => {
    const configuredTabs = TABS.filter((tab) => {
      if (tab === 'profile') return true;
      return visibleTabs.includes(tab);
    });
    return nativeIOSBottomTabs
      ? configuredTabs.filter((tab) => !['publish', 'profile'].includes(tab))
      : configuredTabs;
  }, [nativeIOSBottomTabs, visibleTabs]);

  const homeTabs = useMemo(() => {
    return currentTabs.filter((t) => !['publish', 'profile'].includes(t));
  }, [currentTabs]);
  const homeTabsCount = homeTabs.length;

  const bottomCapsuleWidth = useMemo(() => {
    const hasPublish = currentTabs.includes('publish');
    const hasProfile = currentTabs.includes('profile');
    const totalBottomIcons =
      (homeTabsCount > 0 ? 1 : 0) + (hasPublish ? 1 : 0) + (hasProfile ? 1 : 0);
    // 底部导航改为贴边的整宽「书页页脚」，宽度按整屏算
    return windowWidth / (totalBottomIcons || 1) - 20;
  }, [currentTabs, homeTabsCount, windowWidth]);

  // 计算初始页码
  const initialPageIndex = useMemo(() => {
    // 优先考虑 URL 参数中的 tab
    if (params.tab && isTabType(params.tab)) {
      const idx = currentTabs.indexOf(params.tab);
      if (idx >= 0) return idx;
    }
    const idx = currentTabs.indexOf(defaultTab);
    return idx >= 0 ? idx : 0;
  }, [currentTabs, defaultTab, params.tab]);

  // 核心状态：共享滚动位置
  const scrollX = useSharedValue(initialPageIndex);
  const topNavOffset = useSharedValue(0);
  const bottomNavOffset = useSharedValue(0);
  const pagerRef = useRef<PagerView>(null);
  const pageScrollHandler = useEvent<PagerViewOnPageScrollEvent>(
    (event) => {
      'worklet';
      if (event.eventName.endsWith('onPageScroll')) {
        scrollX.value = event.position + event.offset;
        topNavOffset.value = 0;
        bottomNavOffset.value = 0;
      }
    },
    ['onPageScroll'],
  );
  const { cookies } = useAuthStore();

  const [currentPage, setCurrentPage] = useState(initialPageIndex);
  const [guestCookieReady, setGuestCookieReady] = useState(false);

  // 懒加载 Tab 标签页记录：仅在访问过的 Tab 渲染对应组件，避免冷启动时并发请求所有 Tab 的接口
  const [visitedPages, setVisitedPages] = useState<Set<number>>(
    () => new Set([initialPageIndex]),
  );

  // 记录离开首页区域前停留的分区，供从「发布」「我的」返回时定位
  const lastHomePageRef = useRef(
    initialPageIndex < homeTabsCount ? initialPageIndex : 0,
  );

  useEffect(() => {
    setVisitedPages((prev) => {
      if (prev.has(currentPage)) return prev;
      const next = new Set(prev);
      next.add(currentPage);
      return next;
    });
  }, [currentPage]);

  useEffect(() => {
    if (currentPage < homeTabsCount) {
      lastHomePageRef.current = currentPage;
    }
  }, [currentPage, homeTabsCount]);

  // 监听 params.tab 变化并切换页面
  useEffect(() => {
    if (params.tab && isTabType(params.tab)) {
      const idx = currentTabs.indexOf(params.tab);
      if (idx >= 0 && idx !== currentPage) {
        pagerRef.current?.setPage(idx);
        setCurrentPage(idx);
      }
    }
  }, [params.tab, currentTabs, currentPage]);

  const [scrolledTabs, setScrolledTabs] = useState<Record<number, boolean>>({});
  const listRefs = useRef<Array<TabListHandle | null>>([]);
  const queryClient = useQueryClient();
  const [inlineDetailTarget, setInlineDetailTarget] =
    useState<InlineAnswerTarget | null>(null);

  const handleOpenAnswerInline = useCallback(
    (target: InlineAnswerTarget) => {
      prefetchInlineAnswer(queryClient, target.id);
      setInlineDetailTarget(target);
    },
    [queryClient],
  );

  const handleCloseInlineDetail = useCallback(() => {
    setInlineDetailTarget(null);
  }, []);

  const handleInlineExitNext = useCallback(() => {
    setInlineDetailTarget(null);
    // 读完问题返回问题列表：先直接切到下一个问题，再播「两侧向中间合拢」的硬件幕布动画
    listRefs.current[currentPage]?.flipPage?.(1, 'hc');
  }, [currentPage]);

  const showChrome = useCallback(() => {
    topNavOffset.value = 0;
    bottomNavOffset.value = 0;
  }, [bottomNavOffset, topNavOffset]);

  const handleRefreshStateChange = useCallback(
    (pageIndex: number, isRefreshing: boolean) => {
      if (isRefreshing && pageIndex === currentPage) {
        showChrome();
      }
    },
    [currentPage, showChrome],
  );

  const handleScrolledChange = useCallback(
    (pageIndex: number, scrolled: boolean) => {
      setScrolledTabs((prev) => {
        const currentlyScrolled = prev[pageIndex] || false;
        if (currentlyScrolled === scrolled) return prev;
        return { ...prev, [pageIndex]: scrolled };
      });
    },
    [],
  );

  const handleHomeTabPress = () => {
    const isAtHome = currentPage < homeTabsCount;

    if (isAtHome) {
      if (scrolledTabs[currentPage]) {
        // 如果已经在首页 Tab 且已滚动，则置顶
        listRefs.current[currentPage]?.scrollToOffset({
          offset: 0,
          animated: true,
        });
      } else {
        // 在顶部时，刷新当前 tab 的内容
        listRefs.current[currentPage]?.refresh?.();
      }
    } else {
      // 如果不在首页 Tab（如发布或我的页面），则回到离开前停留的分区
      // clamp 兜底：Tab 配置变化后，记录的索引可能已越界
      const targetPage = Math.min(
        Math.max(lastHomePageRef.current, 0),
        Math.max(homeTabsCount - 1, 0),
      );
      pagerRef.current?.setPage(targetPage);
    }
  };

  const handleTabPress = (index: number) => {
    pagerRef.current?.setPage(index);
  };

  // 顶部导航栏动画样式
  const topNavAnimStyle = useAnimatedStyle(() => {
    if (homeTabsCount === 0) {
      return {
        opacity: 0,
        transform: [{ translateY: -100 }],
        pointerEvents: 'none',
      };
    }
    const fadeStart = homeTabsCount - 1;
    const fadeEnd = homeTabsCount;
    const opacity = interpolate(
      scrollX.value,
      [fadeStart, fadeEnd],
      [1, 0],
      Extrapolate.CLAMP,
    );
    const translateY = interpolate(
      scrollX.value,
      [fadeStart, fadeEnd],
      [0, -100],
      Extrapolate.CLAMP,
    );
    const hideDistance = insets.top + TOP_NAV_HEIGHT;
    const visibility = 1 - topNavOffset.value / hideDistance;
    return {
      opacity: opacity * visibility,
      transform: [{ translateY: translateY - topNavOffset.value }],
      pointerEvents:
        scrollX.value > fadeStart + 0.5 || visibility <= 0 ? 'none' : 'auto',
    };
  });

  const bottomNavAnimStyle = useAnimatedStyle(() => {
    const hideDistance = insets.bottom + BOTTOM_NAV_HEIGHT;
    const visibility = 1 - bottomNavOffset.value / hideDistance;
    return {
      opacity: visibility,
      transform: [{ translateY: bottomNavOffset.value }],
      pointerEvents: visibility <= 0 ? 'none' : 'auto',
    };
  });

  // 顶部 Tab 指示器动画
  const topIndicatorStyle = useAnimatedStyle(() => {
    const tabWidth = 58;
    const maxIndex = Math.max(0, homeTabsCount - 1);
    const clampedScroll = interpolate(
      scrollX.value,
      [0, maxIndex],
      [0, maxIndex],
      Extrapolate.CLAMP,
    );
    return {
      transform: [{ translateX: clampedScroll * tabWidth }],
    };
  });

  // 底部导航栏指示器动画
  const bottomIndicatorStyle = useAnimatedStyle(() => {
    const hasPublish = currentTabs.includes('publish');
    const hasProfile = currentTabs.includes('profile');

    // 底部导航栏总图标数 (首页算一个)
    const totalBottomIcons =
      (homeTabsCount > 0 ? 1 : 0) + (hasPublish ? 1 : 0) + (hasProfile ? 1 : 0);
    const iconWidth = windowWidth / (totalBottomIcons || 1);

    // 构建插值映射表
    const inputRange: number[] = [];
    const outputRange: number[] = [];

    // 1. 首页区域：无论在首页内怎么滑，底部指示器都在索引 0
    if (homeTabsCount === 1) {
      inputRange.push(0);
      outputRange.push(0);
    } else if (homeTabsCount > 1) {
      inputRange.push(0, homeTabsCount - 1);
      outputRange.push(0, 0);
    }

    // 2. 发布区域
    if (hasPublish) {
      const publishIdx = currentTabs.indexOf('publish');
      const bottomIdx = homeTabsCount > 0 ? 1 : 0;
      inputRange.push(publishIdx);
      outputRange.push(bottomIdx * iconWidth);
    }

    // 3. 个人区域
    if (hasProfile) {
      const profileIdx = currentTabs.indexOf('profile');
      const bottomIdx = (homeTabsCount > 0 ? 1 : 0) + (hasPublish ? 1 : 0);
      inputRange.push(profileIdx);
      outputRange.push(bottomIdx * iconWidth);
    }

    // 确保 inputRange 是递增且唯一的（防止计算错误）
    const translateX = interpolate(
      scrollX.value,
      inputRange.length > 1 ? inputRange : [0, 1],
      outputRange.length > 1 ? outputRange : [0, 0],
      Extrapolate.CLAMP,
    );

    const indicatorOffset = (iconWidth - BOTTOM_INDICATOR_WIDTH) / 2;

    return {
      transform: [{ translateX: translateX + indicatorOffset }],
    };
  });

  return (
    <View style={styles.container}>
      {/* 1. 内容 Pager 放在顶部导航之前 */}
      <AnimatedPagerView
        key={`pager-${currentTabs.join('-')}`} // 强制重新渲染
        ref={pagerRef}
        style={styles.pager}
        initialPage={initialPageIndex}
        onPageScroll={pageScrollHandler}
        onPageSelected={(e) => {
          showChrome();
          setCurrentPage(e.nativeEvent.position);
        }}
      >
        {currentTabs.map((tab, idx) => {
          const isVisited = visitedPages.has(idx);
          return (
            <View key={tab} style={{ flex: 1, backgroundColor: 'transparent' }}>
              {!isVisited ? null : tab === 'daily' ? (
                <DailyList
                  ref={(element) => {
                    listRefs.current[idx] = element;
                  }}
                  insets={insets}
                  chrome={{
                    enabled: isFocused && currentPage === idx,
                    topOffset: topNavOffset,
                    bottomOffset: bottomNavOffset,
                    topHideDistance: insets.top + TOP_NAV_HEIGHT,
                    bottomHideDistance: insets.bottom + BOTTOM_NAV_HEIGHT,
                    onScrolledChange: (scrolled) =>
                      handleScrolledChange(idx, scrolled),
                  }}
                  onRefreshStateChange={(isRefreshing) =>
                    handleRefreshStateChange(idx, isRefreshing)
                  }
                />
              ) : tab === 'publish' ? (
                <PublishScreen />
              ) : tab === 'profile' ? (
                <ProfileScreen isActive={isFocused && currentPage === idx} />
              ) : (
                <FeedList
                  ref={(element) => {
                    listRefs.current[idx] = element;
                  }}
                  tab={tab as FeedTabType}
                  isActive={isFocused && currentPage === idx}
                  onOpenAnswerInline={handleOpenAnswerInline}
                  insets={insets}
                  guestCookieReady={guestCookieReady}
                  topNavOffset={topNavOffset}
                  bottomNavOffset={bottomNavOffset}
                  topHideDistance={insets.top + TOP_NAV_HEIGHT}
                  bottomHideDistance={insets.bottom + BOTTOM_NAV_HEIGHT}
                  onScrolledChange={(scrolled) =>
                    handleScrolledChange(idx, scrolled)
                  }
                  onRefreshStateChange={(isRefreshing) =>
                    handleRefreshStateChange(idx, isRefreshing)
                  }
                />
              )}
            </View>
          );
        })}
      </AnimatedPagerView>

      {/* 2. 顶部素笺报头 (Home 专属)：线描印章 + 一抹墨痕 + 搜索 */}
      <Animated.View
        style={[styles.topNavContainer, { top: insets.top }, topNavAnimStyle]}
      >
        <View style={styles.topNav}>
          <InkSeal size={26} style={styles.brandSeal} />
          <View style={styles.topTabs}>
            <Animated.View style={[styles.topPill, topIndicatorStyle]}>
              <InkBrushStroke width={20} height={5} />
            </Animated.View>
            {currentTabs
              .filter((t) => !['publish', 'profile'].includes(t))
              .map((tab, index) => {
                const labels: Record<string, string> = {
                  following: '关注',
                  recommend: '推荐',
                  local: localCityName || '同城',
                  hot: '热榜',
                  daily: '日报',
                };
                return (
                  <BouncyButton
                    key={tab}
                    onPress={() => handleTabPress(index)}
                    style={styles.navItem}
                  >
                    <TopTabLabel
                      index={index}
                      label={labels[tab]}
                      scrollX={scrollX}
                      activeColor="#000000"
                      inactiveColor="#9A9A9A"
                    />
                  </BouncyButton>
                );
              })}
          </View>
          <BouncyButton
            onPress={() => router.push('/search')}
            style={styles.searchBtn}
          >
            <Ionicons name="search-outline" size={21} color="#000000" />
          </BouncyButton>
        </View>
      </Animated.View>

      {!nativeIOSBottomTabs && (
        /* 3. 底部书页页脚导航 (Custom TabBar)：整宽贴边，顶部一道墨线 */
        <Animated.View
          style={[
            styles.bottomBarContainer,
            {
              height: BOTTOM_NAV_HEIGHT + insets.bottom,
              paddingBottom: insets.bottom,
            },
            bottomNavAnimStyle,
          ]}
        >
          <View style={styles.bottomNavItems}>
            {/* 联动指示器：选中项下方的一抹墨痕 */}
            <Animated.View style={[styles.bottomIndicator, bottomIndicatorStyle]}>
              <InkBrushStroke width={BOTTOM_INDICATOR_WIDTH} height={5} />
            </Animated.View>

            {currentTabs.some((t) => !['publish', 'profile'].includes(t)) && (
              <BottomTabIcon
                isScrollTop={
                  currentPage <
                    currentTabs.filter(
                      (t) => !['publish', 'profile'].includes(t),
                    ).length && scrolledTabs[currentPage]
                }
                icon="home-outline"
                label="首页"
                active={
                  currentPage <
                  currentTabs.filter(
                    (t) => !['publish', 'profile'].includes(t),
                  ).length
                }
                onPress={handleHomeTabPress}
                color={
                  currentPage <
                  currentTabs.filter(
                    (t) => !['publish', 'profile'].includes(t),
                  ).length
                    ? '#000000'
                    : '#9A9A9A'
                }
                width={bottomCapsuleWidth}
              />
            )}

            {currentTabs.includes('publish') && (
              <BottomTabIcon
                icon="add"
                label="创作"
                active={currentTabs[currentPage] === 'publish'}
                onPress={() => handleTabPress(currentTabs.indexOf('publish'))}
                color={
                  currentTabs[currentPage] === 'publish'
                    ? '#000000'
                    : '#9A9A9A'
                }
                size={25}
                width={bottomCapsuleWidth}
              />
            )}

            {currentTabs.includes('profile') && (
              <BottomTabIcon
                icon="person-outline"
                label="我的"
                active={currentTabs[currentPage] === 'profile'}
                onPress={() => handleTabPress(currentTabs.indexOf('profile'))}
                color={
                  currentTabs[currentPage] === 'profile'
                    ? '#000000'
                    : '#9A9A9A'
                }
                width={bottomCapsuleWidth}
              />
            )}
          </View>
        </Animated.View>
      )}
      {!cookies && !guestCookieReady && (
        <View
          style={{
            width: 1,
            height: 1,
            opacity: 0,
            position: 'absolute',
            pointerEvents: 'none',
          }}
        >
          <WebView
            source={{ uri: 'https://www.zhihu.com/' }}
            sharedCookiesEnabled={true}
            injectedJavaScript={`
              (function() {
                var checkCookie = setInterval(function() {
                  if (document.cookie.includes('d_c0')) {
                    clearInterval(checkCookie);
                    setTimeout(function() {
                      window.ReactNativeWebView.postMessage('ready');
                    }, 2000); // 找到 d_c0 后再等 2 秒，让其他 cookie 载入
                  }
                }, 500);
              })();
              true;
            `}
            onMessage={() => {
              setGuestCookieReady(true);
            }}
          />
        </View>
      )}
      {inlineDetailTarget ? (
        <InlineDetailOverlay
          target={inlineDetailTarget}
          onClose={handleCloseInlineDetail}
          onExitNext={handleInlineExitNext}
        />
      ) : null}
    </View>
  );
}

function TopTabLabel({
  index,
  label,
  scrollX,
  activeColor,
  inactiveColor,
}: {
  index: number;
  label: string;
  scrollX: SharedValue<number>;
  activeColor: string;
  inactiveColor: string;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    const distanceFromSelection = Math.min(1, Math.abs(scrollX.value - index));
    return {
      color: interpolateColor(
        distanceFromSelection,
        [0, 1],
        [activeColor, inactiveColor],
      ),
    };
  });

  return (
    <Animated.Text style={[styles.navText, animatedStyle]}>
      {label}
    </Animated.Text>
  );
}

const _AnimatedIcon = Animated.createAnimatedComponent(Ionicons);

function BottomTabIcon({
  icon,
  onPress,
  color,
  size = 22,
  isScrollTop,
  active,
  label,
  width,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  color: string;
  size?: number;
  active?: boolean;
  isScrollTop?: boolean;
  label?: string;
  width?: number;
}) {
  // 动画状态
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  // 当置顶状态切换时播放动画
  React.useEffect(() => {
    scale.value = withSequence(
      withTiming(0.6, { duration: 150 }),
      withTiming(1, { duration: 150 }),
    );
  }, [scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <View style={styles.bottomTabItem} className="bg-transparent">
      <BouncyButton
        onPress={onPress}
        style={{
          width: width || 44,
          height: 52,
          borderRadius: 26,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Animated.View style={[animatedStyle, styles.bottomTabInner]}>
          <Ionicons
            name={isScrollTop ? 'arrow-up-circle' : icon}
            size={isScrollTop ? size + 2 : size}
            color={color}
          />
          {label ? (
            <Text
              style={[
                styles.bottomLabel,
                { color, fontWeight: active ? 'bold' : 'normal' },
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
          ) : null}
        </Animated.View>
      </BouncyButton>
    </View>
  );
}

// FeedList 组件
const FeedList = React.forwardRef<
  FeedListHandle,
  {
    tab: FeedTabType;
    isActive: boolean;
    insets: EdgeInsets;
    guestCookieReady: boolean;
    topNavOffset: SharedValue<number>;
    bottomNavOffset: SharedValue<number>;
    topHideDistance: number;
    bottomHideDistance: number;
    onScrolledChange?: (scrolled: boolean) => void;
    onRefreshStateChange?: (isRefreshing: boolean) => void;
    onOpenAnswerInline?: (target: InlineAnswerTarget) => void;
  }
>(
  (
    {
      tab,
      isActive,
      insets,
      guestCookieReady,
      topNavOffset,
      bottomNavOffset,
      topHideDistance,
      bottomHideDistance,
      onScrolledChange,
      onRefreshStateChange,
      onOpenAnswerInline,
    },
    ref,
  ) => {
    const queryClient = useQueryClient();
    const { cookies, me } = useAuthStore();
    const {
      enableLocalFeedDedup,
      enableFeedCacheOnLaunch,
      recommendRequestIncludeDesktop,
      recommendRequestIncludeAdInterval,
      recommendRequestAdInterval,
      enableLocalFeedFilter,
      filterMode,
      filterShowReason,
      filterBlockPaid,
      filterBlockAdPlatform,
      filterBlockZhihuSchool,
      filterBlockWeChat,
      filterBlockLabeled,
      filterBlockOrgAuthor,
      filterBlockAdvertiser,
      filterEnableQuality,
      filterQualityLevel,
      filterKeepFollowing,
      filterKeepUpvotedByFollowee,
    } = useSettingsStore();
    const tintColor = useThemeColor({}, 'primary');
    const backgroundColor = useThemeColor({}, 'background');
    const indicatorTrackColor = useThemeColor({}, 'border');
    const router = useRouter();
    const pagerRef = useRef<InkPagerHandle>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const refreshInFlightRef = useRef(false);

    const localAccountKey = useMemo(
      () => resolveLocalAccountKey(me, Boolean(cookies)),
      [cookies, me],
    );
    const queryAccountKey = localAccountKey ?? 'authenticated-pending';
    const localDedupEnabled =
      enableLocalFeedDedup &&
      supportsLocalFeedDedup(tab) &&
      localAccountKey !== null;
    const exposureContext = useMemo<FeedExposureContext | null>(() => {
      if (!localAccountKey) return null;
      return { accountKey: localAccountKey, feedType: tab };
    }, [localAccountKey, tab]);
    // 启动缓存只服务推荐流（与设置项「启动时保留推荐流」一致）。
    // 读写两端都由这一个值派生，任一端都不可能再漏判 tab。
    const launchCacheContext = useMemo<FeedCacheContext | null>(() => {
      if (!enableFeedCacheOnLaunch || tab !== 'recommend') return null;
      if (!localAccountKey) return null;
      return { accountKey: localAccountKey, feedType: tab };
    }, [enableFeedCacheOnLaunch, localAccountKey, tab]);

    const filterRules = useMemo<FeedFilterRules>(
      () => ({
        blockPaid: filterBlockPaid,
        blockAdPlatform: filterBlockAdPlatform,
        blockZhihuSchool: filterBlockZhihuSchool,
        blockWeChat: filterBlockWeChat,
        blockLabeled: filterBlockLabeled,
        blockOrgAuthor: filterBlockOrgAuthor,
        blockAdvertiser: filterBlockAdvertiser,
        enableQuality: filterEnableQuality,
        qualityLevel: filterQualityLevel,
        keepFollowing: filterKeepFollowing,
        keepUpvotedByFollowee: filterKeepUpvotedByFollowee,
      }),
      [
        filterBlockPaid,
        filterBlockAdPlatform,
        filterBlockZhihuSchool,
        filterBlockWeChat,
        filterBlockLabeled,
        filterBlockOrgAuthor,
        filterBlockAdvertiser,
        filterEnableQuality,
        filterQualityLevel,
        filterKeepFollowing,
        filterKeepUpvotedByFollowee,
      ],
    );
    // 本地过滤仅作用于推荐流
    const filterEnabled = enableLocalFeedFilter && supportsLocalFeedFilter(tab);
    // 折叠组展开状态：刷新即重置，不持久化
    const [expandedCollapsedKeys, setExpandedCollapsedKeys] = useState<
      Set<string>
    >(new Set());
    const toggleCollapsed = useCallback((groupKey: string) => {
      setExpandedCollapsedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(groupKey)) next.delete(groupKey);
        else next.add(groupKey);
        return next;
      });
    }, []);
    // 隐藏模式下的自动补页轮次，handleRefresh 时清零
    const autoFetchRounds = useRef(0);
    // 补页预算耗尽（仍有下一页但已停止自动补）——ref 不触发重渲染，
    // 用一个 state 让 footer 能如实告知用户列表为何偏短。
    const [autoFetchExhausted, setAutoFetchExhausted] = useState(false);
    const [recentExposureKeys, setRecentExposureKeys] =
      useState<Set<string> | null>(() =>
        localDedupEnabled ? null : new Set(),
      );

    const [initialFeedCache, setInitialFeedCache] = useState<{
      pages: Array<{ items: FeedListItem[]; nextUrl: string | null }>;
      pageParams: string[];
    } | null>(null);
    const [isCacheCheckDone, setIsCacheCheckDone] = useState(false);

    useEffect(() => {
      if (!launchCacheContext) {
        setIsCacheCheckDone(true);
        return;
      }

      let cancelled = false;
      void feedCacheRepository
        .getFeedCache<FeedListItem>(launchCacheContext)
        .then((cached) => {
          if (cancelled) return;
          if (cached && cached.items.length > 0) {
            setInitialFeedCache({
              pages: [{ items: cached.items, nextUrl: cached.nextUrl }],
              pageParams: [FEED_URLS[tab]],
            });
          }
        })
        .catch((err) => {
          console.warn('获取启动 Feed 缓存失败', err);
        })
        .finally(() => {
          if (!cancelled) setIsCacheCheckDone(true);
        });

      return () => {
        cancelled = true;
      };
    }, [launchCacheContext, tab]);

    useEffect(() => {
      let cancelled = false;
      if (!localDedupEnabled || !exposureContext) {
        setRecentExposureKeys(new Set());
        return () => {
          cancelled = true;
        };
      }

      setRecentExposureKeys(null);
      void feedExposureRepository
        .getRecentContentKeys(exposureContext)
        .then((keys) => {
          if (!cancelled) setRecentExposureKeys(keys);
        })
        .catch((error) => {
          console.warn('读取本地 Feed 曝光记录失败', error);
          if (!cancelled) setRecentExposureKeys(new Set());
        });

      return () => {
        cancelled = true;
      };
    }, [exposureContext, localDedupEnabled]);

    const exposureTrackingRef = useRef({
      enabled:
        isActive &&
        localDedupEnabled &&
        exposureContext !== null &&
        recentExposureKeys !== null,
      context: exposureContext,
    });
    exposureTrackingRef.current = {
      enabled:
        isActive &&
        localDedupEnabled &&
        exposureContext !== null &&
        recentExposureKeys !== null,
      context: exposureContext,
    };
    const recommendationRequestKey = useMemo(
      () =>
        tab === 'recommend'
          ? {
              includeDesktop: recommendRequestIncludeDesktop,
              includeAdInterval: recommendRequestIncludeAdInterval,
              adInterval: recommendRequestAdInterval,
            }
          : null,
      [
        recommendRequestAdInterval,
        recommendRequestIncludeAdInterval,
        recommendRequestIncludeDesktop,
        tab,
      ],
    );
    const feedQueryKey = useMemo(
      () =>
        ['zhihu-feed', queryAccountKey, tab, recommendationRequestKey] as const,
      [queryAccountKey, recommendationRequestKey, tab],
    );
    const {
      data,
      fetchNextPage,
      hasNextPage,
      isFetchingNextPage,
      isLoading,
      isError,
      isRefetching,
      refetch,
    } = useInfiniteQuery({
      queryKey: feedQueryKey,
      queryFn: async ({ pageParam = FEED_URLS[tab], signal }) => {
        let requestUrl = pageParam as string;
        const isInitialUrl =
          (requestUrl === FEED_URLS[tab] ||
            requestUrl === 'zhihu://local-feed' ||
            requestUrl.includes('feed/topstory/recommend')) &&
          !requestUrl.includes('action=down');
        if (isRefreshing && isInitialUrl) {
          const sep = requestUrl.includes('?') ? '&' : '?';
          requestUrl = `${requestUrl}${sep}action=up&t=${Date.now()}`;
        }

        console.log(
          `🌐 [queryFn] Requesting feed (tab=${tab}, isRefreshing=${isRefreshing})`,
        );
        const data = await getFeed(requestUrl, { signal });
        const rawItems = data.data || [];
        seedAnswerDetailsFromFeed(queryClient, rawItems);
        let items: Array<FeedItem | HotItem>;
        if (tab === 'following')
          items = rawItems
            .map((item: RawFeedItem) => parseFollowingData(item))
            .filter(Boolean) as FeedItem[];
        else if (tab === 'recommend' || tab === 'local')
          items = rawItems
            .map((item: RawFeedItem) => parseRecommendData(item))
            .filter(Boolean) as FeedItem[];
        else
          items = rawItems.map((item: RawFeedItem, index: number) =>
            parseHotData(item, index),
          );

        const nextUrl =
          data.paging?.next?.replace('http://', 'https://') ?? null;

        if (launchCacheContext && isInitialUrl && items.length > 0) {
          void feedCacheRepository
            .saveFeedCache(launchCacheContext, items, nextUrl)
            .catch((err) => console.warn('保存启动 Feed 缓存失败', err));
        }

        return {
          items,
          nextUrl,
        };
      },
      initialPageParam: FEED_URLS[tab],
      getNextPageParam: (lastPage) => lastPage.nextUrl,
      initialData: initialFeedCache ?? undefined,
      staleTime: launchCacheContext && initialFeedCache ? 5 * 60 * 1000 : 0,
      enabled:
        (!!cookies || guestCookieReady) &&
        (!localDedupEnabled || recentExposureKeys !== null) &&
        (!launchCacheContext || isCacheCheckDone),
    });

    const handleRefresh = useCallback(async () => {
      if (refreshInFlightRef.current) return;

      refreshInFlightRef.current = true;
      const startedAt = Date.now();
      setIsRefreshing(true);
      onRefreshStateChange?.(true);
      // 刷新即重置折叠展开状态（计划要求展开不持久化）
      setExpandedCollapsedKeys(new Set());
      // 新一轮刷新重新计算补页预算
      autoFetchRounds.current = 0;
      setAutoFetchExhausted(false);
      try {
        if (localDedupEnabled && exposureContext) {
          try {
            const keys =
              await feedExposureRepository.getRecentContentKeys(
                exposureContext,
              );
            setRecentExposureKeys(keys);
          } catch (error) {
            console.warn('刷新本地 Feed 曝光记录失败', error);
          }
        }
        const initialParam =
          tab === 'local' ? 'zhihu://local-feed' : FEED_URLS[tab];
        await refreshInfiniteQuery(
          queryClient,
          feedQueryKey,
          refetch,
          initialParam,
        );
      } catch (_e) {
      } finally {
        const remaining = MIN_REFRESH_INDICATOR_MS - (Date.now() - startedAt);
        if (remaining > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, remaining));
        }
        setIsRefreshing(false);
        onRefreshStateChange?.(false);
        refreshInFlightRef.current = false;
        // 刷新后回到第一页，避免停留旧内容页码
        pagerRef.current?.scrollToTop();
      }
    }, [
      exposureContext,
      localDedupEnabled,
      onRefreshStateChange,
      queryClient,
      feedQueryKey,
      refetch,
      tab,
    ]);

    const flattenedData = useMemo(() => {
      const all = data?.pages.flatMap((page) => page.items) ?? [];
      const seen = new Set<string>();
      const deduped: FeedListItem[] = [];
      for (const item of all) {
        // 启动缓存与解析均只产出 FeedItem / HotItem，折叠行不会从源头进入；
        // 这里仅做类型收窄，避免 CollapsedGroup 误传入 identity 函数。
        if (isCollapsedGroup(item)) {
          deduped.push(item);
          continue;
        }
        const inMemoryKey = getInMemoryFeedKey(item);
        if (!inMemoryKey || seen.has(inMemoryKey)) continue;
        seen.add(inMemoryKey);

        const persistentKey = getFeedContentKey(item);
        if (
          localDedupEnabled &&
          persistentKey &&
          recentExposureKeys?.has(persistentKey)
        ) {
          continue;
        }
        deduped.push(item);
      }

      // 本地过滤仅作用于推荐流。Recommend tab 下 deduped 全为 FeedItem。
      if (filterEnabled) {
        const filtered = applyFeedFilter(
          deduped as FeedItem[],
          filterRules,
          filterMode,
        );
        const out: FeedListItem[] = [];
        for (const item of filtered) {
          if (
            isCollapsedGroup(item) &&
            expandedCollapsedKeys.has(item.groupKey)
          ) {
            // 已展开：保留折叠行（变「已展开」态）并把内容平铺回列表
            out.push(item);
            for (const sub of item.items) out.push(sub);
          } else {
            out.push(item);
          }
        }
        return out;
      }
      return deduped;
    }, [
      data,
      localDedupEnabled,
      recentExposureKeys,
      filterEnabled,
      filterRules,
      filterMode,
      expandedCollapsedKeys,
    ]);

    const listExtraData = useMemo(
      () => ({ expandedCollapsedKeys, filterMode, filterRules }),
      [expandedCollapsedKeys, filterMode, filterRules],
    );

    // 整屏翻页没有 FlashList 的 viewability 回调：由 InkPager 在页面真正
    // 成为当前页后通知，这里停留满 FEED_EXPOSURE_VIEW_DELAY_MS 才记一次曝光。
    const flattenedDataRef = useRef(flattenedData);
    flattenedDataRef.current = flattenedData;
    const currentPageIndexRef = useRef(0);
    const pageExposureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    const handlePageChange = useCallback((index: number) => {
      currentPageIndexRef.current = index;
      if (pageExposureTimerRef.current) {
        clearTimeout(pageExposureTimerRef.current);
      }
      pageExposureTimerRef.current = setTimeout(() => {
        pageExposureTimerRef.current = null;
        const { enabled, context } = exposureTrackingRef.current;
        if (!enabled || !context) return;
        const item = flattenedDataRef.current[index];
        if (!item || isCollapsedGroup(item)) return;
        const identity = getFeedContentIdentity(item);
        if (!identity) return;
        void feedExposureRepository
          .recordExposures(context, [identity])
          .catch((error) => {
            console.warn('记录本地 Feed 曝光失败', error);
          });
      }, FEED_EXPOSURE_VIEW_DELAY_MS);
    }, []);

    useEffect(() => {
      return () => {
        if (pageExposureTimerRef.current) {
          clearTimeout(pageExposureTimerRef.current);
          pageExposureTimerRef.current = null;
        }
      };
    }, []);

    // 从别的 tab 切回来 / 曝光键首次读完时，当前页并不会触发翻页事件，
    // 这里补排一次当前页的曝光计时。
    const exposureTrackingEnabled =
      isActive &&
      localDedupEnabled &&
      exposureContext !== null &&
      recentExposureKeys !== null;
    useEffect(() => {
      if (!exposureTrackingEnabled) return;
      handlePageChange(currentPageIndexRef.current);
    }, [exposureTrackingEnabled, handlePageChange]);

    const scrollHandler = useCollapsibleChromeScroll({
      enabled: isActive && AUTO_HIDE_NAV_TABS.includes(tab),
      topOffset: topNavOffset,
      bottomOffset: bottomNavOffset,
      topHideDistance,
      bottomHideDistance,
      onScrolledChange,
    });

    // 过滤/去重开启下，列表可能因大量过滤而短到无法滚动，onEndReached 就此失效。
    // 这里主动补页把可渲染行数补到 MIN_RENDERABLE_ITEMS，并以
    // MAX_AUTO_FETCH_ROUNDS 封顶，避免高过滤率下无节制连续请求。
    useEffect(() => {
      if (!isActive || isRefreshing || isRefetching) return;
      if (!filterEnabled && !localDedupEnabled) return;
      if (!hasNextPage || isFetchingNextPage) return;
      if (flattenedData.length >= MIN_RENDERABLE_ITEMS) return;
      if (autoFetchRounds.current >= MAX_AUTO_FETCH_ROUNDS) {
        // 相同值的 setState 会被 React bail out，不会造成循环
        setAutoFetchExhausted(true);
        return;
      }
      autoFetchRounds.current += 1;
      void fetchNextPage();
    }, [
      isActive,
      isRefreshing,
      isRefetching,
      filterEnabled,
      localDedupEnabled,
      flattenedData.length,
      hasNextPage,
      isFetchingNextPage,
      fetchNextPage,
    ]);

    React.useImperativeHandle(ref, () => ({
      scrollToOffset: (args) => {
        // 一屏一页模式：回到第一页（点击当前 tab 时父组件传 offset 0）
        if (args.offset <= 0.5) pagerRef.current?.scrollToTop();
      },
      refresh: handleRefresh,
      flipPage: (direction: 1 | -1, anim?: EpdTurnAnim) =>
        pagerRef.current?.flip(direction, anim),
    }));

    const pageTopPadding = insets.top + TOP_NAV_HEIGHT + 12;
    const pageBottomPadding = insets.bottom + BOTTOM_NAV_HEIGHT + 12;
    // 点按区底部与书页内容底部对齐（中间区域同时覆盖「展开全文」按钮）
    const tapZoneBottomInset = pageBottomPadding;

    const getPageKey = (item: FeedListItem, index: number) => {
      if (isCollapsedGroup(item)) return `collapsed-${item.groupKey}`;
      const key = getInMemoryFeedKey(item);
      return `feed-${key || index}`;
    };

    // 热榜条目和推荐流一样：取该问题下的首个回答，走内嵌整屏分页阅读；
    // 拿不到回答时再退回问题详情路由
    const hotOpenPendingRef = useRef(false);
    const openHotInlineAnswer = async (item: HotItem): Promise<boolean> => {
      if (!onOpenAnswerInline || !cookies || !item.questionId) return false;
      if (hotOpenPendingRef.current) return true;
      hotOpenPendingRef.current = true;
      try {
        const res = await getQuestionAnswers(
          item.questionId,
          0,
          'default',
          'data[*].id',
        );
        const first = res?.data?.[0];
        if (!first?.id) return false;
        onOpenAnswerInline({
          kind: 'answer',
          id: String(first.id),
          questionId: String(item.questionId),
          title: item.title,
        });
        return true;
      } catch (error) {
        console.warn('打开热榜回答失败，退回问题详情页', error);
        return false;
      } finally {
        hotOpenPendingRef.current = false;
      }
    };

    const openFeedModel = (model: InkFeedModel) => {
      if (model.kind === 'collapsed') {
        toggleCollapsed(model.group.groupKey);
        return;
      }
      if (model.kind === 'hot') {
        if (onOpenAnswerInline && cookies) {
          void openHotInlineAnswer(model.item).then((opened) => {
            if (!opened) openHotItemDetail(router, model.item, cookies);
          });
          return;
        }
        openHotItemDetail(router, model.item, cookies);
        return;
      }
      const item = model.item;
      if (onOpenAnswerInline && cookies && item.type === 'answers' && item.id) {
        const title =
          typeof item.title === 'string'
            ? item.title.trim()
            : item.titleString || '';
        onOpenAnswerInline({
          kind: 'answer',
          id: String(item.id),
          questionId: item.questionId ? String(item.questionId) : undefined,
          title,
        });
        return;
      }
      openFeedItemDetail(router, item, {
        tab,
        cookies,
        body: extractFeedBody(item),
      });
    };

    const handleCenterPress = (index: number) => {
      const item = flattenedData[index];
      if (!item) return;
      if (isCollapsedGroup(item)) {
        toggleCollapsed(item.groupKey);
        return;
      }
      openFeedModel(
        tab === 'hot'
          ? { kind: 'hot', item: item as HotItem }
          : { kind: 'feed', item: item as FeedItem },
      );
    };

    if (isLoading && !isRefreshing && flattenedData.length === 0) {
      return (
        <View
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            paddingTop: insets.top + TOP_NAV_HEIGHT + 120,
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

    if (flattenedData.length === 0) {
      return (
        <View
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            paddingTop: insets.top + TOP_NAV_HEIGHT + 70,
            paddingHorizontal: 24,
          }}
        >
          {isError ? (
            <InkEmptyState
              icon="cloud-offline-outline"
              title="信号好像断了"
              hint="连上网络后，点下面重新加载。"
              actionLabel="重新加载"
              onAction={() => void refetch()}
            />
          ) : (
            <InkEmptyState
              icon="book-outline"
              title={
                isRefreshing || isRefetching ? '正在刷新…' : '暂时没有内容'
              }
              hint="点屏幕左侧可以刷新当前频道。"
              actionLabel="刷新"
              onAction={() => void refetch()}
            />
          )}
        </View>
      );
    }

    return (
      <InkPager
        ref={pagerRef}
        pages={flattenedData}
        getKey={getPageKey}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        onPageChange={handlePageChange}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) fetchNextPage();
        }}
        tapZoneBottomInset={tapZoneBottomInset}
        onCenterPress={handleCenterPress}
        renderPage={(item, pageIndex, info) => {
          if (isCollapsedGroup(item)) {
            return (
              <FeedInkPage
                model={{
                  kind: 'collapsed',
                  group: item,
                  expanded: expandedCollapsedKeys.has(item.groupKey),
                  showReason: filterShowReason,
                }}
                tab={tab}
                topPadding={pageTopPadding}
                bottomPadding={pageBottomPadding}
                onCollapsedPress={(group) => toggleCollapsed(group.groupKey)}
                pageIndex={pageIndex}
                pageTotal={info.total}
              />
            );
          }
          const model: InkFeedModel =
            tab === 'hot'
              ? { kind: 'hot', item: item as HotItem }
              : { kind: 'feed', item: item as FeedItem };
          return (
            <FeedInkPage
              model={model}
              tab={tab}
              topPadding={pageTopPadding}
              bottomPadding={pageBottomPadding}
              onOpenDetail={() => openFeedModel(model)}
              pageIndex={pageIndex}
              pageTotal={info.total}
            />
          );
        }}
      />
    );
  },
);

// 数据解析函数保持不变 (省略以节省空间，实际代码中应保留)
function parseFollowingData(item: RawFeedItem): FeedItem | null {
  const target = item.target;
  if (!target) return null;
  const type = target.type;
  let appType: 'answers' | 'articles' | 'pins' | 'questions' | null = null;
  if (type === 'answer') appType = 'answers';
  else if (type === 'article') appType = 'articles';
  else if (type === 'pin') appType = 'pins';
  else if (type === 'question') appType = 'questions';

  if (!appType) return null;

  return {
    id: target.id?.toString() || Math.random().toString(),
    title: target.question?.title || target.title || '',
    questionId:
      target.question?.id?.toString() ||
      (type === 'question' ? target.id?.toString() : ''),
    // 时间戳
    actionText: item.action_text
      ? `${item.action_text}${
          item.updated_time ? `·${formatRelativeTime(item.updated_time)}` : ''
        }`
      : undefined,
    author: {
      id: target.author?.id || '',
      url_token: target.author?.url_token || '',
      name: target.author?.name || '匿名用户',
      avatar:
        target.author?.avatar_url ||
        'https://picx.zhimg.com/v2-abed1a8c04700ba7d72b45195223e0ff_l.jpg',
    },
    excerpt:
      target.excerpt ||
      (Array.isArray(target.content)
        ? target.content[0]?.content
        : target.content) ||
      '',
    content: target.content || '',
    image:
      target.thumbnail ||
      (target.content_img && target.content_img.length > 0
        ? target.content_img[0]
        : null),
    voteCount: getContentVoteCount(appType, target) ?? 0,
    commentCount: target.comment_count || 0,
    favlistsCount:
      target.favorite_count || target.reaction?.statistics?.favorites || 0,
    voted: getContentVoteState(appType, target) ?? 0,
    type: appType,
    answerType: normalizeAnswerType(target),
    contentNeedTruncated: target.content_need_truncated,
    topics: target.topics?.map((topic) => ({
      id: topic.id,
      name: topic.name,
    })),
  };
}

/**
 * 归一化回答的付费类型。
 *
 * `answer_type` 的大小写随接口而异——实测游客推荐流返回小写 `normal`，
 * 话题流返回大写 `NORMAL` / `PAID`。统一大写后比较，并与 `paid_info`
 * 取或作为兜底信号，避免盐选内容因大小写差异静默漏判。
 */
function normalizeAnswerType(target: {
  answer_type?: unknown;
  paid_info?: unknown;
}): string | undefined {
  const raw =
    typeof target.answer_type === 'string'
      ? target.answer_type.toUpperCase()
      : undefined;
  if (raw === 'PAID' || target.paid_info != null) return 'PAID';
  return raw;
}

function seedAnswerDetailsFromFeed(
  queryClient: QueryClient,
  items: RawFeedItem[],
) {
  for (const item of items) {
    const target = (item.target || item) as unknown as RawFeedTarget;
    const id = target.id?.toString().trim();

    if (!id || !hasReusableAnswerDetail(target)) continue;

    queryClient.setQueryData(['answer-detail', id], (existing: unknown) =>
      existing == null ? target : existing,
    );
  }
}

function parseRecommendData(item: RawFeedItem): FeedItem | null {
  const target = (item.target || item) as unknown as RawFeedTarget;
  const type = target.type;
  const stableId = target.id?.toString().trim();
  let appType: 'answers' | 'articles' | 'pins' | 'questions' | null = null;
  if (type === 'answer') appType = 'answers';
  else if (type === 'article') appType = 'articles';
  else if (type === 'pin') appType = 'pins';
  else if (type === 'question') appType = 'questions';

  if (!appType) return null;

  return {
    id: stableId || Math.random().toString(),
    isIdStable: Boolean(stableId),
    title: target.question?.title || target.title || '',
    questionId:
      target.question?.id?.toString() ||
      (type === 'question' ? target.id?.toString() : ''),
    author: {
      id: target.author?.id || '',
      name: target.author?.name || '匿名用户',
      avatar:
        target.author?.avatar_url ||
        'https://picx.zhimg.com/v2-abed1a8c04700ba7d72b45195223e0ff_l.jpg',
      headline: target.author?.headline || '',
    },
    excerpt:
      target.excerpt ||
      (Array.isArray(target.content)
        ? target.content[0]?.content
        : target.content) ||
      '',
    content: target.content || '',
    image:
      target.thumbnail ||
      (target.content_img && target.content_img.length > 0
        ? target.content_img[0]
        : null),
    voteCount: getContentVoteCount(appType, target) ?? 0,
    commentCount: target.comment_count || 0,
    favlistsCount:
      target.favlists_count ||
      target.favorite_count ||
      target.reaction?.statistics?.favorites ||
      0,
    voted: getContentVoteState(appType, target) ?? 0,
    type: appType,
    topics: target.topics?.map((topic) => ({
      id: topic.id,
      name: topic.name,
    })),
    // 本地过滤信号：实测推荐流可用字段（详见 utils/feedFilter.ts）
    // 盐选双信号取或：answer_type === 'PAID' 或 paid_info != null。
    // 大小写按接口而异——实测游客推荐流返回小写 `normal`，话题流返回大写
    // `NORMAL`/`PAID`，故统一大写后再比较，避免漏判。
    answerType: normalizeAnswerType(target),
    contentNeedTruncated: target.content_need_truncated,
    isLabeled: Boolean(target.is_labeled),
    isOrgAuthor: Boolean(target.author?.is_org),
    isAdvertiser: Boolean(target.author?.is_advertiser),
    isFollowingAuthor: Boolean(target.author?.is_following),
    upvotedByFollowee:
      (target.relationship?.upvoted_followee_ids?.length ?? 0) > 0,
    boundTopicIds: target.question?.bound_topic_ids,
    // question 类型 target 自身即 question，答案/文章则从嵌套 question 读取
    answerCount:
      type === 'question' ? target.answer_count : target.question?.answer_count,
    followerCount:
      type === 'question'
        ? target.follower_count
        : target.question?.follower_count,
  };
}

function parseHotData(item: RawFeedItem, index: number): HotItem {
  const target = item.target || (item as unknown as RawFeedTarget);
  const questionId =
    target.link?.url?.split('/').pop() || target.url?.split('/').pop() || '';

  // Handle fallback fields for both JSON structures
  const hotValue =
    target.metrics_area?.text || item.detail_text || target.detail_text || '';
  const answerCount =
    item.feed_specific?.answer_count || target.answer_count || 0;

  // Reconstruct labelArea if it's missing but we have card_label
  let labelArea = target.label_area || null;
  if (!labelArea) {
    if (item.card_label?.type === 'new' || item.debut) {
      labelArea = { type: 'text', text: '新', normal_color: '#ff9607' };
    } else if (item.card_label?.type === 'hot') {
      labelArea = { type: 'text', text: '热', normal_color: '#f65324' };
    }
  }

  return {
    id:
      item.id?.toString() || target.id?.toString() || Math.random().toString(),
    questionId: questionId,
    rank: index + 1,
    title: target.title_area?.text || target.title || '无标题',
    excerpt: target.excerpt_area?.text || target.excerpt || '',
    image:
      target.image_area?.url ||
      item.children?.[0]?.thumbnail ||
      item.image_url ||
      null,
    hotValue,
    answerCount,
    labelArea,
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pager: { flex: 1 },
  // 顶部：通栏纸白报头 + 一道细墨线，左侧线描「知」字印章，选中项下方一抹墨痕
  topNavContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 100,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#000000',
  },
  topNav: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    paddingRight: 8,
    height: TOP_NAV_HEIGHT,
  },
  brandSeal: {
    marginRight: 12,
  },
  topTabs: {
    flexDirection: 'row',
    flex: 1,
    alignItems: 'stretch',
    position: 'relative',
    height: TOP_NAV_HEIGHT,
  },
  navItem: {
    width: 54,
    height: TOP_NAV_HEIGHT,
    paddingHorizontal: 0,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 4,
  },
  navText: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 1.6,
    includeFontPadding: false,
  },
  topPill: {
    position: 'absolute',
    width: 54,
    height: 5,
    left: 0,
    bottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // 底部：整宽贴边的书页页脚，顶部一道细墨线，选中项下方一抹墨痕 + 小字
  bottomBarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1001,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#000000',
  },
  bottomNavItems: {
    flexDirection: 'row',
    flex: 1,
    alignItems: 'center',
    position: 'relative',
    height: BOTTOM_NAV_HEIGHT,
  },
  bottomTabItem: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bottomTabInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomLabel: {
    marginTop: 3,
    fontSize: 10,
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  bottomIndicator: {
    position: 'absolute',
    width: BOTTOM_INDICATOR_WIDTH,
    height: 5,
    left: 0,
    bottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
