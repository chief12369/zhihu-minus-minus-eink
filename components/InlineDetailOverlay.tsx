import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import client from '@/api/client';
import { getAnswer, type AnswerDetail } from '@/api/zhihu';
import { recordReadHistory } from '@/api/zhihu/history';
import { AnswerDetailView } from '@/components/AnswerDetailView';
import { BouncyButton } from '@/components/BouncyButton';
import { Text, View } from '@/components/Themed';
import {
  getNeighborAnswerIds,
  RICH_CONTENT_STALE_TIME,
} from '@/features/rich-content';
import { useZhihuInfiniteQuery } from '@/hooks/useZhihuInfiniteQuery';
import { useSettingsStore } from '@/store/useSettingsStore';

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

  // 左右滑动切换同一问题下的回答：内嵌模式下自己维护当前回答 ID
  const [activeId, setActiveId] = useState(target.id);
  useEffect(() => {
    setActiveId(target.id);
  }, [target.id]);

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

  const handleSwitchAnswer = useCallback(
    (direction: 1 | -1) => {
      const index = answerIds.indexOf(activeId);
      if (index < 0) return;
      const next = index + direction;
      if (next < 0) return;
      if (next >= answerIds.length) {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
        return;
      }
      setActiveId(answerIds[next]);
    },
    [activeId, answerIds, fetchNextPage, hasNextPage, isFetchingNextPage],
  );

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
        onExitPrev={onClose}
        onExitNext={onExitNext}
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
    fontFamily: 'serif',
    fontSize: 16.5,
    fontWeight: 'bold',
    includeFontPadding: false,
  },
});
