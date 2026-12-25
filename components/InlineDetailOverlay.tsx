import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import client from '@/api/client';
import { getAnswer, type AnswerDetail } from '@/api/zhihu';
import { recordReadHistory } from '@/api/zhihu/history';
import { AnswerDetailView } from '@/components/AnswerDetailView';
import { BouncyButton } from '@/components/BouncyButton';
import { Text, View } from '@/components/Themed';
import { INK_SERIF_BOLD } from '@/constants/inkTheme';
import {
  getNeighborAnswerIds,
  RICH_CONTENT_STALE_TIME,
} from '@/features/rich-content';
import { useInkPageTurn } from '@/hooks/useInkPageTurn';
import { useZhihuInfiniteQuery } from '@/hooks/useZhihuInfiniteQuery';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { EpdTurnAnim } from '@/utils/epdPageTurn';

export interface InlineAnswerTarget {
  kind: 'answer';
  id: string;
  questionId?: string;
  title?: string;
}

interface InlineDetailOverlayProps {
  target: InlineAnswerTarget;
  /** 返回上一页（列表原页） */
  onClose: () => void;
  /** 读到最后再往后：关闭并翻到列表下一页 */
  onExitNext: () => void;
}

/**
 * 内嵌在首页分页器之上打开回答详情（不经过 router.push）。
 * 返回上一页 / 读到最后自动进下一条，都不会受 expo-router 导航卡死影响。
 */
export function InlineDetailOverlay({
  target,
  onClose,
  onExitNext,
}: InlineDetailOverlayProps) {
  const insets = useSafeAreaInsets();
  const routeFocused = useIsFocused();
  const queryClient = useQueryClient();
  const enableBrowseHistory = useSettingsStore((s) => s.enableBrowseHistory);
  const { width: windowWidth } = useWindowDimensions();
  // 回答之间的切换也在新回答显示完成后播一次硬件幕布动画（仅「左右翻页」模式生效）
  const { playTurn } = useInkPageTurn(windowWidth);
  /** 即将切换到的回答就绪后要播的幕布方向（hr 下一个 / hl 上一个） */
  const pendingTurnAnimRef = React.useRef<EpdTurnAnim | null>(null);

  // 左右滑动切换同一问题下的回答：内嵌模式下自己维护当前回答 ID
  const [activeId, setActiveId] = useState(target.id);
  // 读完回答后等待「下一个回答」加载的标记：页数据到了会自动切过去
  const pendingNextRef = React.useRef(false);
  // 阅读过的回答栈：在非首个回答的第一页按屏幕左侧时，先逐个退回上一个看过的回答；
  // 退回到首页打开时的首个回答后，再按左侧才回到主页（关闭内嵌详情）
  const activeIdRef = React.useRef(target.id);
  activeIdRef.current = activeId;
  const historyRef = React.useRef<string[]>([]);
  // 本次切换是否要落在最后一页：只有「其他回答首页点左侧退回上一个回答」时为 true
  const [startAtLast, setStartAtLast] = useState(false);

  /** 切到同一问题的另一个回答，并把当前回答压入返回栈；新回答就绪后播 anim 动画 */
  const switchToAnswer = useCallback((nextId: string, anim: EpdTurnAnim) => {
    const cur = activeIdRef.current;
    if (!nextId || nextId === cur) return;
    if (!historyRef.current.includes(cur)) {
      historyRef.current.push(cur);
    } else {
      historyRef.current = historyRef.current.filter((id) => id !== cur);
      historyRef.current.push(cur);
    }
    pendingTurnAnimRef.current = anim;
    activeIdRef.current = nextId;
    setStartAtLast(false);
    setActiveId(nextId);
  }, []);

  useEffect(() => {
    activeIdRef.current = target.id;
    historyRef.current = [];
    pendingTurnAnimRef.current = null;
    setStartAtLast(false);
    setActiveId(target.id);
    pendingNextRef.current = false;
  }, [target.id]);

  /** 新回答排版完成、首页真正显示出来之后，才播切换回答的翻页动画 */
  const handleReaderReady = useCallback(() => {
    const anim = pendingTurnAnimRef.current;
    if (!anim) return;
    pendingTurnAnimRef.current = null;
    playTurn(anim);
  }, [playTurn]);

  // 当前回答（仅在 target 没带 questionId 时用它补全问题 ID，与详情页共用缓存）
  const { data: activeAnswer } = useQuery({
    queryKey: ['answer-detail', activeId],
    queryFn: () => getAnswer(activeId),
    enabled: !!activeId && !target.questionId,
    staleTime: RICH_CONTENT_STALE_TIME,
  });
  const questionId =
    target.questionId ||
    (activeAnswer?.question?.id !== undefined
      ? String(activeAnswer.question.id)
      : undefined);

  // 与 /answer/[id] 页相同的问题回答 ID 列表（共用缓存 key，切换后左右滑仍有完整序列）
  const {
    data: answersData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: answersLoading,
  } = useZhihuInfiniteQuery({
    queryKey: ['question-answers', questionId, 'default'],
    queryFn: async ({ pageParam = 0 }) => {
      const res = await client.get(
        `/questions/${questionId}/answers?include=data[*].id&limit=20&offset=${pageParam}&sort_by=default`,
      );
      return res.data;
    },
    initialPageParam: 0,
    enabled: !!questionId,
  });

  const answerIds = useMemo(() => {
    const listIds: string[] =
      answersData?.pages
        .flatMap((p: any) => p.data ?? [])
        .map((i: any) => String(i.id)) ?? [];
    const combined =
      target.id && !listIds.includes(String(target.id))
        ? [String(target.id), ...listIds]
        : listIds;
    return Array.from(new Set(combined));
  }, [answersData, target.id]);

  /**
   * 进入同一问题的下一个回答。
   * 返回 true 表示「已经切换」或「正在等下一批回答加载，到货后自动切换」；
   * 返回 false 表示这个回答已经是该问题的最后一个回答。
   */
  const goNextAnswer = useCallback((): boolean => {
    if (!questionId) return false;
    const index = answerIds.indexOf(activeId);
    if (index >= 0 && index + 1 < answerIds.length) {
      pendingNextRef.current = false;
      switchToAnswer(answerIds[index + 1], 'hr');
      return true;
    }
    // 列表还没加载完，或者还有下一页回答：等数据到了自动切
    if (hasNextPage || answersLoading) {
      pendingNextRef.current = true;
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
      return true;
    }
    return false;
  }, [
    activeId,
    answerIds,
    answersLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    questionId,
    switchToAnswer,
  ]);

  // 正在等下一个回答：数据一到就切过去；若加载完确认没有更多回答，则退回列表
  useEffect(() => {
    if (!pendingNextRef.current) return;
    const index = answerIds.indexOf(activeId);
    if (index >= 0 && index + 1 < answerIds.length) {
      pendingNextRef.current = false;
      switchToAnswer(answerIds[index + 1], 'hr');
      return;
    }
    if (!answersLoading && !isFetchingNextPage && !hasNextPage) {
      pendingNextRef.current = false;
      onExitNext();
    }
  }, [
    activeId,
    answerIds,
    answersLoading,
    hasNextPage,
    isFetchingNextPage,
    onExitNext,
    switchToAnswer,
  ]);

  const handleSwitchAnswer = useCallback(
    (direction: 1 | -1) => {
      if (direction === 1) {
        goNextAnswer();
        return;
      }
      const index = answerIds.indexOf(activeId);
      if (index <= 0) return;
      switchToAnswer(answerIds[index - 1], 'hl');
    },
    [activeId, answerIds, goNextAnswer, switchToAnswer],
  );

  // 第一页再点屏幕左侧：
  // - 首个回答（从主页点进来的那条）→ 关闭内嵌详情，回到主页原来的位置
  // - 其余回答 → 退回上一个看过的回答，并直接落在它的最后一页
  const handleExitPrev = useCallback(() => {
    const cur = activeIdRef.current;
    if (cur === target.id) {
      onClose();
      return;
    }
    const prev = historyRef.current.pop();
    if (prev && prev !== cur) {
      pendingNextRef.current = false;
      pendingTurnAnimRef.current = 'hl';
      activeIdRef.current = prev;
      setStartAtLast(true);
      setActiveId(prev);
      return;
    }
    onClose();
  }, [onClose, target.id]);

  // 读到这个回答的最后一页再点屏幕右侧：先进入同一问题的下一个回答，
  // 只有已经是该问题最后一个回答时才退回列表、翻到下一张卡片
  const handleExitNext = useCallback(() => {
    if (goNextAnswer()) return;
    onExitNext();
  }, [goNextAnswer, onExitNext]);

  // 预取相邻回答，左右切换时不用等加载
  useEffect(() => {
    if (!questionId || answerIds.length === 0) return;
    const index = answerIds.indexOf(activeId);
    if (index < 0) return;
    for (const neighborId of getNeighborAnswerIds(answerIds, index)) {
      void queryClient.prefetchQuery({
        queryKey: ['answer-detail', neighborId],
        queryFn: () => getAnswer(neighborId),
        staleTime: RICH_CONTENT_STALE_TIME,
      });
    }
  }, [activeId, answerIds, queryClient, questionId]);

  useEffect(() => {
    if (enableBrowseHistory && activeId) {
      void recordReadHistory({
        content_token: activeId,
        content_type: 'answer',
      });
    }
  }, [enableBrowseHistory, activeId]);

  // 仅当首页仍在前台时拦截系统返回；评论区等子页面在上层时交给导航栈自己返回
  const focusedRef = React.useRef(routeFocused);
  focusedRef.current = routeFocused;
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!focusedRef.current) return false;
        onClose();
        return true;
      },
    );
    return () => subscription.remove();
  }, [onClose]);

  return (
    <View style={styles.root}>
      <AnswerDetailView
        id={activeId}
        questionId={questionId}
        initialTitle={target.title}
        isFocused
        onSwitchAnswer={handleSwitchAnswer}
        onExitPrev={handleExitPrev}
        onExitNext={handleExitNext}
        onReaderReady={handleReaderReady}
        startAtLast={startAtLast}
      />

      {/* 墨刊式页眉：返回 + 问题标题，底部一道墨线 */}
      <View
        pointerEvents="box-none"
        style={[styles.topBar, { paddingTop: insets.top + 4 }]}
      >
        <BouncyButton
          accessibilityLabel="返回上一页"
          onPress={onClose}
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={26} color="#000000" />
        </BouncyButton>
        <Text numberOfLines={1} style={styles.topTitle}>
          {target.title || ''}
        </Text>
      </View>
    </View>
  );
}

/** 预取回答详情，点开时更快 */
export function prefetchInlineAnswer(
  queryClient: ReturnType<typeof useQueryClient>,
  id: string,
) {
  if (!id) return;
  void queryClient.prefetchQuery({
    queryKey: ['answer-detail', id],
    queryFn: () => getAnswer(id),
    staleTime: RICH_CONTENT_STALE_TIME,
  });
}

export type { AnswerDetail };

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2000,
    elevation: 30,
    backgroundColor: '#FFFFFF',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1.5,
    borderBottomColor: '#000000',
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 2,
  },
  topTitle: {
    flex: 1,
    color: '#000000',
    fontFamily: INK_SERIF_BOLD,
    fontSize: 16.5,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
});
