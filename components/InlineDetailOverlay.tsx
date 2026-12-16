import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAnswer, type AnswerDetail } from '@/api/zhihu';
import { recordReadHistory } from '@/api/zhihu/history';
import { AnswerDetailView } from '@/components/AnswerDetailView';
import { BouncyButton } from '@/components/BouncyButton';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { RICH_CONTENT_STALE_TIME } from '@/features/rich-content';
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
  const colorScheme = useColorScheme();
  const queryClient = useQueryClient();
  const enableBrowseHistory = useSettingsStore((s) => s.enableBrowseHistory);
  const textColor = Colors[colorScheme].text;

  useEffect(() => {
    if (enableBrowseHistory && target.id) {
      void recordReadHistory({
        content_token: target.id,
        content_type: 'answer',
      });
    }
  }, [enableBrowseHistory, target.id]);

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
    <View style={[styles.root, { backgroundColor: Colors[colorScheme].background }]}>
      <AnswerDetailView
        id={target.id}
        questionId={target.questionId}
        initialTitle={target.title}
        isFocused
        onExitPrev={onClose}
        onExitNext={onExitNext}
      />

      {/* 顶部返回 + 问题标题 */}
      <View
        pointerEvents="box-none"
        style={[styles.topBar, { paddingTop: insets.top + 6 }]}
      >
        <BouncyButton
          accessibilityLabel="返回上一页"
          onPress={onClose}
          className="w-10 h-10 justify-center items-center rounded-full"
        >
          <Ionicons name="chevron-back" size={28} color={textColor} />
        </BouncyButton>
        <Text
          numberOfLines={1}
          className="flex-1 text-[15px] font-bold mx-1"
          style={{ color: textColor }}
        >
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
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingBottom: 6,
  },
});
