import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type AnswerDetail, deleteAnswer, getAnswer } from '@/api/zhihu';
import { getAnswerCollectionStatus } from '@/api/zhihu/collection';
import { followMember, unfollowMember } from '@/api/zhihu/member';
import { BouncyButton } from '@/components/BouncyButton';
import { DownvoteButton } from '@/components/DownvoteButton';
import { LikeButton } from '@/components/LikeButton';
import { ActionSheet } from '@/components/overlays/ActionSheet';
import { ShareMenu } from '@/components/ShareMenu';
import { StableAvatar } from '@/components/StableAvatar';
import { Text, ThemedIcon, useThemeColor, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { VoterListModal } from '@/components/VoterListModal';
import Colors from '@/constants/Colors';
import { RICH_CONTENT_STALE_TIME, ZhihuContent } from '@/features/rich-content';
import { useCollectionAction } from '@/hooks/useCollectionAction';
import { useOptimisticToggle } from '@/hooks/useOptimisticToggle';
import { PagedZhihuReader } from '@/components/PagedZhihuReader';
import { useCollectionStore } from '@/store/useCollectionStore';
import { formatDate } from '@/utils/date';

interface AnswerDetailViewProps {
  id: string;
  initialTitle?: string;
  questionId?: string;
  onScroll?: (y: number) => void;
  scrollY?: SharedValue<number>;
  isFocused?: boolean;
  /** 左右滑动切换回答：左滑传 1，右滑传 -1 */
  onSwitchAnswer?: (direction: 1 | -1) => void;
  /** 内嵌阅读：第一页再往前 / 最后一页再往后 */
  onExitPrev?: () => void;
  onExitNext?: () => void;
}

export const AnswerDetailView = ({
  id,
  questionId,
  onScroll,
  scrollY,
  isFocused = false,
  onSwitchAnswer,
  onExitPrev,
  onExitNext,
}: AnswerDetailViewProps) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const colorScheme = useColorScheme();
  const backgroundColor = Colors[colorScheme].background;
  const _textColor = Colors[colorScheme].text;

  void scrollY;
  useEffect(() => {
    onScroll?.(0);
  }, [onScroll]);

  const [isLiked, setIsLiked] = React.useState(false);
  const [menuVisible, setMenuVisible] = React.useState(false);
  const [isSharing, setIsSharing] = React.useState(false);
  const [votersVisible, setVotersVisible] = React.useState(false);
  const [hasBeenFocused, setHasBeenFocused] = React.useState(isFocused);

  React.useEffect(() => {
    if (isFocused && !hasBeenFocused) {
      setHasBeenFocused(true);
    }
  }, [isFocused, hasBeenFocused]);

  const {
    data: answer,
    isLoading: queryLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['answer-detail', id],
    queryFn: () => getAnswer(id),
    enabled: isFocused,
    staleTime: RICH_CONTENT_STALE_TIME,
    retry: (failureCount, err: any) =>
      err?.response?.status === 404 ? false : failureCount < 2,
  });

  const followMutation = useOptimisticToggle<AnswerDetail>({
    queryKey: ['answer-detail', id],
    mutationFn: async () => {
      const author = answer?.author;
      if (!author) throw new Error('回答尚未加载');
      if (author.is_following)
        return unfollowMember(author.url_token || author.id);
      return followMember(author.url_token || author.id);
    },
    isActive: answer?.author?.is_following,
    onUpdateCache: (old) => ({
      ...old,
      author: {
        ...old.author,
        is_following: !old.author.is_following,
      },
    }),
    successMessage: (isActive) => (isActive ? '已取消关注' : '已关注'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteAnswer(id),
    onSuccess: () => {
      Alert.alert('删除成功', '你的回答已删除喵！');
      router.back();
    },
    onError: (err: any) =>
      Alert.alert(
        '删除失败',
        err.response?.data?.error?.message || '无法删除回答',
      ),
  });

  const handleDelete = () => {
    Alert.alert('确认删除', '确定要删除这个回答吗？此操作不可撤销喵！', [
      { text: '取消', style: 'cancel' },
      {
        text: '确认删除',
        style: 'destructive',
        onPress: () => deleteMutation.mutate(),
      },
    ]);
  };

  const { data: collectionStatus, isFetchedAfterMount } = useQuery({
    queryKey: ['answer-collection-status', id],
    queryFn: () => getAnswerCollectionStatus(id),
    enabled: !!id && hasBeenFocused,
    staleTime: 60 * 1000, // 1 minute
  });

  const setCollectedStatus = useCollectionStore(
    (state) => state.setCollectedStatus,
  );

  const statusCollected = collectionStatus?.data?.some(
    (item: any) => item.is_favorited,
  );

  const storeCollected = useCollectionStore(
    (state) => state.collectedStatusMap[id.toString()],
  );
  const rawIsFaved =
    answer?.reaction?.relation?.faved ||
    answer?.relationship?.is_favorited ||
    false;
  const activeCollected =
    storeCollected !== undefined
      ? storeCollected
      : statusCollected !== undefined
        ? statusCollected
        : rawIsFaved;
  const storeCollectedRef = useRef(storeCollected);
  const { toggleCollect, isPending: collectionPending } = useCollectionAction();
  const authorAvatarUrl = answer?.author?.avatar_url;

  React.useEffect(() => {
    storeCollectedRef.current = storeCollected;
  }, [storeCollected]);

  React.useEffect(() => {
    if (
      collectionStatus &&
      (isFetchedAfterMount || storeCollectedRef.current === undefined)
    ) {
      const activeCollected =
        collectionStatus?.data?.some((item: any) => item.is_favorited) || false;
      setCollectedStatus(id, activeCollected);
    }
  }, [collectionStatus, id, isFetchedAfterMount, setCollectedStatus]);

  const goToProfile = () => {
    const token = answer?.author?.url_token || answer?.author?.id;
    if (token) router.push(`/user/${token}`);
  };

  const getShareLink = () => {
    const actualQid = answer?.question?.id || questionId;
    return `https://www.zhihu.com/question/${actualQid}/answer/${id}`;
  };

  const primaryColor = useThemeColor({}, 'primary');
  const primaryTransparent = useThemeColor({}, 'primaryTransparent');
  const secondaryColor = useThemeColor({}, 'textSecondary');
  const warningColor = useThemeColor({}, 'warning');

  if (!hasBeenFocused) {
    return <View className="flex-1" />;
  }

  const authorRow = (
    <View className="flex-row items-center pt-2 pb-4 justify-between bg-transparent">
      <BouncyButton
        onPress={goToProfile}
        className="flex-row items-center flex-1 bg-transparent"
      >
        <StableAvatar
          uri={authorAvatarUrl}
          className="w-11 h-11 rounded-full"
        />
        <View className="ml-3 flex-1 bg-transparent">
          <Text className="text-[16px] font-bold" numberOfLines={1}>
            {answer?.author?.name}
          </Text>
          <Text
            type="secondary"
            className="text-[13px] mt-0.5"
            numberOfLines={1}
          >
            {answer?.author?.headline}
          </Text>
        </View>
      </BouncyButton>
      <BouncyButton
        className="px-[15px] py-1.5 rounded-[20px]"
        style={[
          !answer?.author?.is_following
            ? { backgroundColor: primaryTransparent }
            : {
                backgroundColor: 'transparent',
                borderWidth: 1,
                borderColor: Colors[colorScheme].border,
              },
        ]}
        onPress={() => followMutation.mutate()}
        disabled={followMutation.isPending}
      >
        <Text
          className="text-sm font-bold"
          style={[
            answer?.author?.is_following
              ? { color: Colors[colorScheme].textSecondary }
              : { color: primaryColor },
          ]}
        >
          {answer?.author?.is_following ? '已关注' : '关注'}
        </Text>
      </BouncyButton>
    </View>
  );

  const metaRow = (
    <View
      style={{
        marginTop: 20,
        paddingTop: 12,
        paddingBottom: 8,
      }}
      className="bg-transparent"
    >
      <Text
        style={{
          fontSize: 12,
          color: Colors[colorScheme].textSecondary,
          opacity: 0.65,
        }}
      >
        {[
          answer?.created_time
            ? `发布于 ${formatDate(answer.created_time)}`
            : answer?.created_time_name
              ? `发布于 ${answer.created_time_name}`
              : null,
          answer?.updated_time
            ? `编辑于 ${formatDate(answer.updated_time)}`
            : null,
          answer?.ip_info ? answer.ip_info : null,
        ]
          .filter(Boolean)
          .join('  ·  ')}
      </Text>
    </View>
  );

  return (
    <View
      className="flex-1"
      style={{
        backgroundColor:
          colorScheme === 'dark'
            ? 'rgba(34, 34, 34, 0.85)'
            : 'rgba(255,255,255,0.9)',
      }}
    >
      <View
        className="flex-1"
        style={{
          paddingTop: insets.top + 76,
          paddingBottom: 84 + insets.bottom,
        }}
      >
        {queryLoading && !answer ? (
          <View className="flex-1 justify-center items-center bg-transparent">
            <ActivityIndicator size="small" color={primaryColor} />
            <Text type="secondary" className="mt-[15px]">
              正在斟酌文字...喵
            </Text>
          </View>
        ) : (isError || (error as any)?.response?.status === 404) &&
          !answer ? (
          <View className="flex-1 justify-center items-center px-6 bg-transparent">
            <Ionicons name="compass-outline" size={48} color={secondaryColor} />
            <Text className="text-base font-bold mt-4 mb-2 text-foreground dark:text-foreground-dark">
              你似乎来到了没有知识存在的荒原
            </Text>
            <Text type="secondary" className="text-xs text-center mb-6">
              该回答可能已被删除、失效或暂不可见 喵~
            </Text>
            <BouncyButton
              onPress={() => router.back()}
              className="px-4 py-2 rounded-full"
              style={{ backgroundColor: primaryTransparent }}
            >
              <Text
                className="text-xs font-bold"
                style={{ color: primaryColor }}
              >
                返回上一页
              </Text>
            </BouncyButton>
          </View>
        ) : (
          <PagedZhihuReader
            contentKey={`${id}:${answer?.updated_time ?? ''}:${answer?.content?.length ?? 0}`}
            content={answer?.content || ''}
            segmentInfos={answer?.segment_infos}
            linkCardInfo={answer?.link_card_info}
            objectId={id}
            type="answer"
            leading={[authorRow]}
            trailing={[metaRow]}
            onSwitchAnswer={onSwitchAnswer}
            onExitPrev={onExitPrev}
            onExitNext={onExitNext}
          />
        )}
      </View>

      {/* Footer Actions */}
      <View
        className="absolute left-5 right-5 z-[1000]"
        style={[
          colorScheme === 'light' && {
            shadowColor: Colors.light.shadow,
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: 0.1,
            shadowRadius: 20,
            elevation: 10,
          },
          { bottom: insets.bottom },
        ]}
      >
        <BlurView
          intensity={130}
          tint={colorScheme === 'dark' ? 'dark' : 'light'}
          className="rounded-[32px] overflow-hidden h-16"
          style={{
            backgroundColor:
              colorScheme === 'dark'
                ? 'rgba(26,26,26,0.8)'
                : 'rgba(255,255,255,0.85)',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(150,150,150,0.1)',
          }}
        >
          <View className="flex-row items-center px-5 h-full bg-transparent">
            <View className="flex-row items-center bg-transparent">
              <LikeButton
                id={answer?.id ?? ''}
                count={answer?.voteup_count ?? 0}
                voted={
                  answer?.relationship?.voting ??
                  (answer?.reaction?.relation?.vote === 'UP' ? 1 : 0)
                }
                variant="minimal"
              />
              <View className="w-2.5 bg-transparent" />
              <DownvoteButton
                id={answer?.id ?? ''}
                voted={answer?.relationship?.voting}
                variant="minimal"
              />
            </View>
            <View className="flex-1 flex-row justify-end items-center bg-transparent">
              <BouncyButton
                className="items-center justify-center ml-3 p-2 flex-row bg-transparent"
                style={{ borderRadius: 99 }}
                onPress={() => router.push(`/comments/${id}?type=answer`)}
              >
                <ThemedIcon
                  name="chatbubble-outline"
                  size={24}
                  colorType="secondary"
                />
                {(answer?.comment_count ?? 0) > 0 && (
                  <Text
                    type="secondary"
                    className="ml-1 text-[13px] font-medium"
                  >
                    {answer?.comment_count}
                  </Text>
                )}
              </BouncyButton>
              <BouncyButton
                className="items-center justify-center ml-3 p-2 flex-row bg-transparent"
                style={{ borderRadius: 99 }}
                onPress={() => setMenuVisible(true)}
              >
                <ThemedIcon
                  name="ellipsis-horizontal"
                  size={24}
                  colorType="secondary"
                />
              </BouncyButton>
            </View>
          </View>
        </BlurView>
      </View>

      <ShareMenu
        visible={isSharing}
        onClose={() => setIsSharing(false)}
        type="answer"
        data={
          answer
            ? {
                id: answer.id,
                title: answer.question?.title,
                author: answer.author?.name,
                authorHeadline: answer.author?.headline,
                url: getShareLink(),
              }
            : null
        }
      />

      <VoterListModal
        visible={votersVisible}
        onClose={() => setVotersVisible(false)}
        contentType="answer"
        contentId={id}
        count={answer?.voteup_count}
      />

      <ActionSheet
        visible={menuVisible && !isSharing}
        onClose={() => setMenuVisible(false)}
        title="回答操作"
        options={[
          {
            key: 'like',
            icon: isLiked ? 'heart' : 'heart-outline',
            label: isLiked ? '取消喜欢' : '加入喜欢',
            color: isLiked ? Colors[colorScheme].danger : undefined,
            onPress: () => setIsLiked(!isLiked),
          },
          {
            key: 'collection',
            icon: activeCollected ? 'star' : 'star-outline',
            label: activeCollected ? '取消收藏' : '移至收藏',
            color: activeCollected ? warningColor : undefined,
            disabled: collectionPending,
            onPress: () => toggleCollect(id, 'answer', activeCollected),
          },
          {
            key: 'share',
            icon: 'share-social-outline',
            label: '分享回答',
            onPress: () => setIsSharing(true),
          },
          ...(answer?.relationship?.is_author
            ? [
                {
                  key: 'edit',
                  icon: 'create-outline' as const,
                  label: '编辑回答',
                  onPress: () => {
                    const targetQuestionId = answer.question?.id || questionId;
                    if (targetQuestionId) {
                      router.push(`/question/write/${targetQuestionId}`);
                    }
                  },
                },
              ]
            : []),
          ...(answer?.relationship?.is_author
            ? [
                {
                  key: 'delete',
                  icon: 'trash-outline' as const,
                  label: '删除回答',
                  destructive: true,
                  onPress: handleDelete,
                },
              ]
            : []),
        ]}
      />
    </View>
  );
};
