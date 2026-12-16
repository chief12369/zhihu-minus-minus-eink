import type { ReactNode } from 'react';
import {
  type ComposedGesture,
  GestureDetector,
  type GestureType,
} from 'react-native-gesture-handler';
import { StyleSheet, type StyleProp, View, type ViewStyle } from 'react-native';

interface PagedContainerProps {
  gesture: GestureType | ComposedGesture;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * 包裹需要硬切翻页的滚动容器：外层负责识别滑动手势，内层 flex:1 占满剩余空间，
 * 保证与包裹前布局一致。
 */
export function PagedContainer({
  gesture,
  children,
  style,
}: PagedContainerProps) {
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={[styles.fill, style]}>
        {children}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
