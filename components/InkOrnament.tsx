import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import {
  INK,
  INK_FAINT,
  INK_MUTED,
  INK_SERIF,
  INK_SERIF_BOLD,
  PAPER,
} from '@/constants/inkTheme';

/**
 * 「素笺」版式的小装饰件：
 * 只用纯黑 / 纯白 / 少量中性灰与极细线条，在 10fps 墨水屏上保持硬边与克制。
 */

/** 选中小横：选中标签下方的一道直墨线（圆头短横，不用波浪形） */
export function InkBrushStroke({
  width = 20,
  height = 5,
  color = INK,
}: {
  width?: number;
  height?: number;
  color?: string;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 20 5">
      <Line
        x1={2.2}
        y1={2.5}
        x2={17.8}
        y2={2.5}
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** 标题下的题饰：一横 + 空心小菱形 + 一点（不用波浪线） */
export function InkFlourish({
  width = 46,
  height = 8,
  color = INK,
}: {
  width?: number;
  height?: number;
  color?: string;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 8">
      <Line
        x1={1}
        y1={4}
        x2={24}
        y2={4}
        stroke={color}
        strokeWidth={1.3}
        strokeLinecap="round"
      />
      <Path
        d="M33 1.4 L35.7 4 L33 6.6 L30.3 4 Z"
        stroke={color}
        strokeWidth={1.15}
        strokeLinejoin="miter"
        fill="none"
      />
      <Circle cx={41.5} cy={4} r={0.95} fill={color} />
    </Svg>
  );
}

/** 空心小菱形：条目眉首的墨点，替代实心黑方块 */
export function InkDiamond({
  size = 5,
  color = INK,
  style,
}: {
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderWidth: 1,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
        },
        style,
      ]}
    />
  );
}

/** 纸白「知」字印章：细线方框 + 衬线字，替代实心黑块 */
export function InkSeal({
  size = 26,
  style,
}: {
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        styles.seal,
        { width: size, height: size },
        style,
      ]}
    >
      <Text
        style={[
          styles.sealText,
          { fontSize: Math.round(size * 0.56), lineHeight: Math.round(size * 0.78) },
        ]}
      >
        知
      </Text>
    </View>
  );
}

/** 页脚页码：两侧极短墨线 + 衬线数字 */
export function InkPageNo({
  index,
  total,
  style,
}: {
  index: number;
  total: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.pageNoRow, style]}>
      <View style={styles.pageNoDash} />
      <Text style={styles.pageNoText}>{`${index + 1} / ${total}`}</Text>
      <View style={styles.pageNoDash} />
    </View>
  );
}

/** 空状态线描：远山、孤月与两痕水纹 */
export function InkEmptyArt({
  width = 132,
  height = 92,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 132 92">
      {/* 月晕与月 */}
      <Circle cx={97} cy={24} r={15.5} fill="#F2F2F2" />
      <Circle
        cx={97}
        cy={24}
        r={11.5}
        stroke={INK}
        strokeWidth={1.2}
        fill={PAPER}
      />
      {/* 星点 */}
      <Circle cx={20} cy={18} r={1} fill={INK_FAINT} />
      <Circle cx={35} cy={30} r={0.8} fill={INK_FAINT} />
      <Circle cx={118} cy={45} r={0.8} fill={INK_FAINT} />
      {/* 远山 */}
      <Path
        d="M4 67 C 18 52, 28 44, 40 55 C 47 49, 54 49, 62 57 C 70 49, 78 47, 88 56 C 97 50, 106 51, 115 59 C 120 56, 125 57, 128 61"
        stroke={INK_FAINT}
        strokeWidth={1}
        strokeLinecap="round"
        fill="none"
      />
      {/* 近山 */}
      <Path
        d="M10 80 C 26 66, 40 68, 52 75 C 60 71, 68 71, 76 75 C 88 69, 100 71, 110 77 C 116 75, 120 76, 124 79"
        stroke={INK}
        strokeWidth={1.2}
        strokeLinecap="round"
        fill="none"
      />
      {/* 水纹 */}
      <Line
        x1={40}
        y1={86}
        x2={62}
        y2={86}
        stroke={INK_MUTED}
        strokeWidth={1}
        strokeLinecap="round"
      />
      <Line
        x1={76}
        y1={86}
        x2={94}
        y2={86}
        stroke={INK_FAINT}
        strokeWidth={1}
        strokeLinecap="round"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  seal: {
    borderWidth: 1.2,
    borderColor: INK,
    backgroundColor: PAPER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealText: {
    color: INK,
    fontFamily: INK_SERIF_BOLD,
    includeFontPadding: false,
  },
  pageNoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageNoDash: {
    width: 14,
    height: 1,
    backgroundColor: INK,
    marginHorizontal: 9,
  },
  pageNoText: {
    color: INK_FAINT,
    fontFamily: INK_SERIF,
    fontSize: 11.5,
    letterSpacing: 2.2,
    includeFontPadding: false,
  },
});
