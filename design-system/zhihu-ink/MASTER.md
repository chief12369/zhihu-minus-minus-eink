# 知乎-- 墨水屏版 · 设计系统「素笺」

> 由 `ui-ux-pro-max` 的 Editorial Classic（全衬线书卷感）、Minimalism / Swiss Modernism 2.0（留白、单色高对比、细线分隔）与 Noto Serif 中文衬线搭配建议，结合 YOTA Y3（Android 7.1.1 墨水屏，360×640dp，10fps）的物理约束落地。
> 本文件为全局唯一视觉真相（MASTER）；页面级覆盖可放 `pages/`。

## 1. 风格定位

- **关键词**：素笺、墨线、留白、书卷气、克制、编辑排版（editorial）
- **原则**：
  1. 一屏一页，只做黑 / 白 / 少量中性灰；不用彩色、渐变、阴影、模糊、半透明叠层（墨水屏会抖动出噪点）。
  2. 用「细」代替「重」：1dp 墨线、空心小菱形、题饰（短横 + 菱形 + 一点）、线描小插画替代 2dp 粗黑条与实心黑块。**不用波浪线 / 波浪号（`~`、`～`）**做装饰，文案里也不带波浪号。
  3. 标题与正文一律用思源宋体（`InkSerif` / `InkSerifBold`，见 §2），无衬线只留给极小的辅助信息；字距略放开（0.2–1.6）换书卷感。
  4. 主按钮用 1dp 墨线描边 + 纸白底，按下才反白为实心墨块；实心黑块只做瞬态反馈（墨闪幕布等）。
  5. 留白优先：页边距 25dp（正文 22dp），段距 16dp，标题与正文间用一道题饰过渡。
  6. 图标统一线描（Ionicons outline），尺寸 21–24dp；触控目标 ≥ 48dp。
  7. 动效只在墨水屏能承受的粒度：默认无动画；可选「波浪幕布」「墨闪刷新」；不做拖拽跟手。（「波浪幕布」是翻页过场名，与装饰性的波浪号无关）

## 2. Design Tokens（`constants/inkTheme.ts`）

| Token | 值 | 用途 |
|---|---|---|
| `PAPER` | `#FFFFFF` | 纸面底色 |
| `INK` | `#000000` | 纯墨：标题、线条、主图标 |
| `INK_TEXT` | `#1A1A1A` | 正文墨色（长读不刺眼） |
| `INK_SOFT` | `#3D3D3D` | 引文、眉首栏目名 |
| `INK_MUTED` | `#666666` | 次要信息（时间、简介、提示） |
| `INK_FAINT` | `#8E8E8E` | 弱化信息（页码、未选中标签、线描远景） |
| `INK_LINE` | `#000000` | 1dp 分隔墨线 |
| `INK_WASH` | `#F2F2F2` | 极浅纸面水色（月晕、代码底） |
| `INK_SERIF` | `InkSerif` | 正文 / 辅助衬线字族（思源宋体 Regular 子集，运行时加载） |
| `INK_SERIF_BOLD` | `InkSerifBold` | 标题 / 粗体衬线字族（思源宋体 Bold 子集，运行时加载） |

> 系统（Android 7.1.1 / YOTA Y3）没有中文宋体，`fontFamily: 'serif'` 会回退成 DroidSans 无衬线。
> 「素笺」把思源宋体（Noto Serif CJK SC，OFL）按 GB2312 字集（7544 字）裁剪成两个子集 OTF，
> base64 内嵌在 `constants/inkFontData.ts`，首次启动由 `utils/inkFonts.ts` 写入缓存并用 `expo-font` 以
> `file://` 加载（底包没有 res/raw / assets 字体资源，不能走 `require('./fonts.otf')`）。
> 两个约束：① expo-font 只按 `Typeface.NORMAL` 注册，凡是字体指向这两个字族的 `Text` 不能再叠
> `fontWeight: 'bold'`（粗体请直接换 `INK_SERIF_BOLD`）；② `react-native-render-html` 会按 `systemFonts`
> 白名单过滤 CSS `fontFamily`，用到的 `RenderHtml` 必须把两个字族加进 `systemFonts`（见 `PagedZhihuReader` 的
> `SYSTEM_FONTS`），否则正文会被静默丢回系统无衬线。字体子集重新生成见 `scripts/gen-font-data.py`。

### 字号与行高（360dp 宽）

| 角色 | 字号 / 行高 | 字体 / 字重 | 字距 |
|---|---|---|---|
| 信息流标题 | 23 / 34 | InkSerifBold | 0.5 |
| 信息流正文 | 17.5 / 31 | InkSerif | 0.2 |
| 眉首栏目（作者 · 类型） | 13 / - | InkSerif | 1.4 |
| 元信息（赞同 / 评论） | 12 / - | InkSerif | 0.8 |
| 空状态标题 | 20 / - | serif bold | 2.5 |
| 页脚页码 | 11.5 / - | serif normal | 2.2 |
| 顶栏标签 | 15 / - | sans 600 | 1.6 |
| 底栏小字 | 10 / - | sans normal/bold | 1.4 |
| 正文阅读（可缩放） | 17.5×fontScale / 17.5×lineHeightScale | serif normal | 0.2 |
| 阅读 h1 / h2 / h3 | 22 / 20 / 18.5 ×fontScale | serif bold | 0.5 / 0.5 / 0.4 |

## 3. 装饰语言（`components/InkOrnament.tsx`）

- **印章** `InkSeal`：26dp 细线方框 + 衬线「知」，替代实心黑方块。
- **选中横** `InkBrushStroke`：20×5 的直墨线（圆头短横），用于顶栏 / 底栏选中指示；不再用波浪形笔触。
- **题饰** `InkFlourish`：46×8 的「短横 + 空心小菱形 + 一点」（`—◇·`），位于标题下方；不再用波浪线。
- **空心菱形** `InkDiamond`：5dp 旋转 45°，信息流眉首。
- **页码** `InkPageNo`：两段 14dp 墨线夹衬线数字 `1 / 6`。
- **远山孤月** `InkEmptyArt`：132×92 线描（月晕 + 远山 + 近山 + 两痕水纹），用于空状态 / 错误状态。

## 4. 组件规范

- **顶部报头**（首页）：50dp 高，纸白底 + 1dp 墨线底边；左印章、中标签（54dp 宽，间距 4dp）、右 40dp 搜索按钮（`search-outline` 21dp）；选中指示为居中的 `InkBrushStroke`。
- **底部页脚导航**：64dp 高 + 安全区，纸白底 + 1dp 墨线顶边；线描图标 22dp + 10dp 小字（首页 / 创作 / 我的）；选中指示为底部居中的 `InkBrushStroke`（宽 20dp），指示器按 (列宽 − 20)/2 偏移居中；按钮宽 100% 列宽、高 52dp。
- **信息流页**（`InkPageFrame`）：左右 25dp；眉首行 → 1dp 墨线（上 9 / 下 22）→ 衬线标题（最多 4 行）→ 题饰 → 正文按实测行数截断 → 描边按钮「展开全文 ⌄」（50dp 高，1dp 黑框白底，衬线 15.5 / 字距 5）→ `InkPageNo`。
- **正文阅读**（`PagedZhihuReader`）：左右 22dp，页脚 30dp；正文 `InkSerif`（`RenderHtml` 的 `systemFonts` 必须登记两个字族）；`b/strong/em/h1-h3` 用 `InkSerifBold` 且 `fontWeight: 'normal'`；引用块 1dp 左墨线 + `INK_SOFT`；分隔线 `#C6C6C6`；图片 2dp 圆角；图注衬线居中。**读到头再点右侧：先进同一问题的下一个回答，最后一个回答读完才退回信息流翻下一张卡片**（`InlineDetailOverlay`）。
- **回答 / 文章页**：顶部返回 24dp 细箭头 + 衬线标题；底部操作条 56dp + 1dp 顶线；关注按钮 1dp 描边（未关注黑框黑字、已关注浅灰框灰字）。
- **按钮 / 触控**：最小高度 46–50dp、宽度 ≥ 44dp；按压反馈只用「反白 / 不变布局」的样式，不做位移缩放导致抖动。

## 5. 无障碍检查

- 正文 `#1A1A1A` / `#666666` on `#FFFFFF` 对比度 ≥ 7:1 / 5.7:1，满足 4.5:1。
- 选中状态不仅靠颜色：顶 / 底栏有墨痕 + 字重；页码、按钮均有可见文本。
- 所有可点区域保留 `accessibilityLabel` / `accessibilityRole`，触控目标 ≥ 48dp（± BouncyButton 扩张热区）。
- 图标均有文字或语义标签，无 emoji 结构图标。
- 动效遵循「默认无动画」，可切换并持久化（v15）。

## 6. 反模式（不要做）

- ✗ 大块实心黑按钮、2dp 粗黑分隔条（旧「墨书」版式的厚重感）。
- ✗ 彩色、渐变、阴影、毛玻璃、半透明浮层。
- ✗ 超过 3 种灰色层级混用造成脏乱。
- ✗ 为了「唯美」加装饰性动效/滚动动画（10fps 墨水屏会糊、残影）。
- ✗ 改回 native `MaskedView` 裁剪整页（RN 0.83 + Android 7.1.1 不可靠）。
