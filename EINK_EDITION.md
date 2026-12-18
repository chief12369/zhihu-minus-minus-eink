# 墨水屏整屏翻页版 · 改动说明（v0.6.1-eink）

> 本仓库是 [huamurui/zhihu-minus-minus](https://github.com/huamurui/zhihu-minus-minus) **v0.6.1** 源码的定制分支，起点提交为 `7b9cf72 v0.6.1 pristine`。
> 目标：在 **Android 7.1.1 墨水屏设备**（实测 YOTA Y3，10fps）上获得「小说式一屏一页、纯白纯黑、水波纹翻页」的阅读体验，并修复旧版上的「展开全文 / 评论区点不开」问题。
> 许可证保持上游的 **GPL-3.0**，版权归上游作者及贡献者所有。

---

## 1. 为什么停在 v0.6.1

| 项目 | v0.6.1（本分支） | 上游新版 |
| --- | --- | --- |
| Expo SDK | 55 | 58 |
| React Native | 0.8x 旧版 | 0.88 |
| Android 7.1.1 (API 25) | **可运行** | 无法运行 / 闪退 |
| 登录态保存 | 明文存储，覆盖安装不丢登录 | 登录方式变更，旧设备无法登录 |

上游新版为适配新系统升级了底层依赖，Android 7 无法使用。因此本分支**不合并上游新版**，只把在旧版上遇到的问题逐项修复。

配套系统要求（非代码改动，属于设备环境）：

- **Android System WebView 119.0.6045.53**（短信验证码登录依赖新版 WebView；Android 7 自带的旧 WebView 无法完成验证）。
- 仅提供 **arm64-v8a** 安装包；armeabi-v7a / x86 设备不在支持范围。

---

## 2. 交互一览

### 首页信息流

| 点按区域 | 宽度 | 行为 |
| --- | --- | --- |
| 屏幕左侧 | 26% | 上一条 |
| 屏幕中间 | 48% | 打开当前条目（回答直接进入内嵌全文；折叠组先展开；热榜走问题详情） |
| 屏幕右侧 | 26% | 下一条 |

- 底部「展开全文 ▾」按钮拥有独立的可点区域（优先级高于中间区），点击进入该回答全文。
- 翻页默认带**水波纹**过渡（仿掌阅 Air3 Pro / Kindle 的分条刷屏）：一块纸白底、带三条波浪墨带的幕布自右向左（上一页时自左向右）扫过整屏，盖满屏幕的瞬间切换页面、再继续滑出露出新页（约 0.42 秒；10fps 墨水屏上约 4 帧）。可在「外观与定制 → 墨水屏翻页」切换为「墨闪刷新」（整屏黑白一闪，切页发生在全黑瞬间，顺带清理残影）或「无动画」（硬切）。仍然不做手指跟随/拖拽进度，点一下就是完整翻一页。

### 正文阅读（回答 / 文章 / 日报）

| 点按区域 | 行为 |
| --- | --- |
| 左侧 | 上一页；已在第一页时**退出阅读**回到首页 |
| 右侧 | 下一页；已在最后一页时**自动切到下一条首页内容** |
| 中间 | 正文内链接、图片、选字等原有交互 |

- 正文在打开时**一次性划分为固定页面**：第一页填满，最后一页不足一屏时下半部分留白；翻页只切页，不再重新滚动或刷新。
- 回答之间的切换仍保留左右滑动；阅读器顶部的作者行、底部的元信息与正文**同一帧出现**，不会出现「先出正文再跳标题」。

---

## 3. 改动清单

### 3.1 墨水屏整屏分页框架

| 文件 | 说明 |
| --- | --- |
| `components/InkPager.tsx`（新增） | 通用一屏一页容器：纯白背景/纯黑内容、整屏高度计算、左侧 26% / 中间 48% / 右侧 26% 点按区、`flip(direction)` 句柄供父级联动、预渲染完成前不切换 |
| `components/InkPages.tsx`（新增） | 首页各频道的整屏页（推荐、热榜、关注、日报等）；页脚「展开全文」独立可点区；通过 `onOpenDetail` 可走内嵌打开 |
| `components/PagedContainer.tsx`（新增） | 将任意单个内容块包装为整屏页 |
| `components/PagedFlashList.tsx`（新增） | 以「一屏一页」驱动的 FlashList 封装，用于列表型页面 |
| `hooks/useScreenPaging.ts`（新增） | 整屏分页通用逻辑；`DEFAULT_OVERLAP_LINES = 0`（放弃「上一页末尾三行重复到下一页开头」方案：正文已改真分页，无需重叠） |
| `hooks/usePagingTextSelection.ts`（新增） | 分页模式下的选字守卫，避免长按选字与点按翻页冲突 |
| `hooks/useScrollAnimation.ts` | 关闭滚动动画，保证硬切 |

### 3.2 正文真分页（核心）

| 文件 | 说明 |
| --- | --- |
| `utils/pagedHtmlSplit.ts`（新增） | HTML 分块工具：剥除 script 等非渲染标签、把 `div/section/article/main` 等布局容器展开为独立顶层块、按句号/问号/叹号等**句子边界**切分长段落（标点跟随前句、长句退到逗号或硬切，并保持内联标签闭合）、清理残余合并 |
| `components/PagedZhihuReader.tsx`（新增） | 正文预分页阅读器：先测量每个块的高度（含图片/视频/表格/公式等复杂块单独测量），再按固定页高贪心装箱成页；末页不足一屏自然留白；支持 `onExitPrev` / `onExitNext` 边界回调；支持 `contentKey` 切换时重建分页 |
| `components/AnswerDetailView.tsx` | 回答详情改为使用 `PagedZhihuReader`（`contentKey`、作者行作为 leading、元信息作为 trailing、`onSwitchAnswer`、`onExitPrev`、`onExitNext`）；移除原有 ScrollView 分页/选字逻辑 |
| `app/article/[id].tsx` | 文章详情改用 `PagedZhihuReader`；日报从 `data.body` 取正文并剔除 `<div class="meta">` 块；标题、作者、专栏、发布信息作为页首/页尾 |
| `features/rich-content/components/ZhihuContent.tsx` | 导出 `renderers`，供分页测量复用同一套富文本渲染 |
| `app/pin/[id].tsx` 等其余页面 | 接入统一分页容器 |

分页规则要点：

- 第一页尽量填满；最后一页放不下就留白，不拉伸、不压缩。
- 段落不再在行首落单标点：按句切分，标点跟上一句走。
- 续行块去掉段后间距（`flow-chunk`），避免每页首行出现异常空白。
- 末尾孤立的短块会并回前一块，避免一页只剩一两行。
- 图片、公式、表格、视频、iframe、SVG 等复杂块整块测量，绝不从中间切断。

### 3.3 修复「展开全文 / 评论区 / 搜索点不开」

根因不在单个按钮，而在旧版 `expo-router` 的路由队列：队列原地 `push` 导致快照引用不变，React 19 生产构建收不到通知，`router.push` 的导航动作会偶发被吞掉。

| 文件 | 说明 |
| --- | --- |
| `patches/expo-router+55.0.5.patch`（新增） | 对 `expo-router@55.0.5` 的 `global-state/routing.js` 打三层补丁：① 队列改为不可变快照 `[...queue, action]`，让订阅者可靠收到通知；② 增加 120ms 自排水兜底，若队列没有正常被处理则用 `navigationRef` 直接派发；③ 增加 750ms 看门狗：若 `push` 后当前路由 key 未变化，则解析目标路径并 `resetRoot(state)` 强制跳转，覆盖搜索、评论区、热榜问题页等仍走路由的场景 |
| `components/InlineDetailOverlay.tsx`（新增） | 方案 B：回答详情不经过路由，以 `absoluteFill` 浮层（`zIndex: 2000 / elevation: 30`）直接内嵌在首页之上；暴露 `InlineAnswerTarget` 与 `prefetchInlineAnswer` 预取，关闭时首页位置保持不变 |
| `app/(tabs)/index.tsx` | 首页新增内嵌详情状态与开关；回答条目直接内嵌打开；末页右点关闭并顺手翻到下一条；热榜等仍走路由（看门狗兜底） |

为什么采用「内嵌 + 看门狗」而不是等上游：上游新版（SDK 58）里评论页仍是 `router.push`，只是底层升级后队列不再失效；旧版无法照搬升级，所以在旧版 router 上打补丁，并把最常用、问题最多的**回答详情**彻底绕开路由。这样即使队列再次抽风，回答全文、展开、翻页都不会受影响；其余页面由看门狗兜底。

### 3.4 其他细节修复

- **展开全文按钮可点**：`InkPager` 的展开区从狭窄的按钮区扩大为 `left:12 / right:12 / height:76 / zIndex:30` 的独立点按区；底部操作栏不再被分页容器裁掉。
- **回答间切换**：恢复左右滑动切换回答，且不与点按翻页冲突（先判断横滑，再判断点按）。
- **标题与正文同帧**：作者行、标题作为分页 leading，与正文一次性渲染，翻页时不再闪烁跳动。
- **回答间切换恢复**：方案 B 内嵌详情会拉取同一问题下的回答 ID 列表（与 `/answer/[id]` 共用缓存），左右滑动切换上一条/下一条回答；预取相邻回答，并按实际回答记录阅读历史；条目缺 `questionId` 时自动从回答详情补全。
- **评论区无遮挡**：
  - 透明版：去掉评论输入栏的 `BlurView` 白底，`CommentComposer` 透明模式；删掉「既然来了，就留下点什么吧...」占位文案（回复某人时仍显示「回复 xx...」）。
  - 只读版：主评论区与子回复页都不再渲染底部输入栏（相册 / 输入框 / 发布），并隐藏「回复」按钮；列表底部不再预留输入栏高度。长按删除自己的评论、点赞、查看回复等仍可用。代码中开关为 `SHOW_COMMENT_INPUT = false`，改成 `true` 即可恢复输入框。
- **日报排版**：展开 `<div class="main-wrap">` 等布局容器逐块分页；去掉 meta 块中头像图片被放大成整屏的问题；为块高度测量增加兜底超时，不再卡在「排版中」。
- **登录数据保留**：未触碰登录存储相关代码，同签名覆盖安装可保留账号与 Cookie。
- 清理了调试期间临时加入的日志与诊断浮层，最终代码无调试代码残留。

### 3.5 墨书版式美化 + 墨水屏翻页动效

**界面美化**（纯黑 / 纸白 / 少量中性灰，不用彩色，避免墨水屏抖动噪点）：

| 位置 | 改动 |
| --- | --- |
| 首页顶栏 | 取消毛玻璃胶囊：改为通栏纸白报头 + 底部 1.5px 墨线；左侧「知」字黑底白字印章；Tab 选中项改为文字加粗 + 下方 3px 滑动墨线（不选中为中性灰）；搜索图标纯黑 |
| 首页底栏 | 取消悬浮圆角毛玻璃胶囊：改为贴底通栏「书页页脚」，顶部一道 1.5px 墨线，选中项为底部 3px 短墨线，图标纯黑 / 灰 |
| 首页书页（`InkPageFrame`） | 页眉「▪ 栏目 · 作者 · 类型 … 赞同 · 评论」+ 2px 墨线；标题用衬线字体（`serif`）并在下方加 34×3 短墨条；正文 17.5/30 衬线、墨黑 `#111`；「展开全文 ▾」改为实心墨块白字按钮；页脚居中页码 `— 3 / 48 —` |
| 正文阅读器（`PagedZhihuReader`） | 页面纸白底；正文 17.5 号、墨黑 `#111`；引用块左侧 3px 墨线；链接改为黑色下划线（不再是蓝色）；图片圆角改 2；每页页脚居中 `— 3 / 12 —`（排版时预留 26dp 页脚区，不会压到最后一行） |
| 内嵌详情页眉 / 页脚 | 顶部「‹ 返回 + 问题标题」改为纸白页眉 + 1.5px 底墨线；底部点赞/评论/更多操作条由悬浮毛玻璃胶囊改为贴底页脚（白底 + 顶部 1.5px 墨线） |
| 文章页 | 顶栏与底部操作条同上改为纸白 + 墨线通栏；作者行「关注」按钮改黑底白字方角按钮 |
| 空态 / 错误态 | 首页「加载失败」与日报空态改为「墨框图标 + 衬线标题 + 实心墨块按钮」（如「信号好像断了」）；加载中为黑方块 + 衬线「正在排版…」 |

**翻页动效**（参考掌阅 Air3 Pro / Kindle 的水波纹原理与 GitHub 上的墨水屏翻页方案后自写轻量实现）：

- 原理参考：掌阅 Air3 Pro / Kindle 的「水波纹」本质是翻页时对屏幕**分条刷新**——向后翻页从右往左刷、向前翻页从左往右刷，一边用波纹盖住旧页一边露出新页，顺带清掉残影。也看过 [SilentInt/YotaPaper](https://github.com/SilentInt/YotaPaper/tree/main)（它是调用 Yota 系统 EPD 的左右/上下翻页与展开闭合动画，属于硬件 SDK 能力，RN 无法直接复用）、[koplugin-swipe-animation/KOReader Swipe_Animation.koplugin](https://github.com/koplugin-swipe-animation/Swipe_Animation.koplugin)（wipe / erase-and-reveal 擦除揭示式翻页）、[reh8n/folio-eink-design-system](https://github.com/reh8n/folio-eink-design-system)（e-ink refresh flash、ghost 残影、page-turn 设计模式）。
- 未直接采用 `react-native-pagecurl`（Skia + Reanimated 网格卷曲）、Flutter `bookfx`、`native-springs` 的 `RippleCover`（Skia 水波扭曲，面向高帧率触控反馈）：依赖高帧率 GPU 渲染或新增 Skia 依赖，在 10fps 的 Android 7.1.1 墨水屏上不现实；本项目**没有引入任何新依赖**。
- 实现：`hooks/useInkPageTurn.ts`（重写）+ `components/InkRippleCurtain.tsx`（新增）+ `components/InkPager.tsx` / `components/PagedZhihuReader.tsx` 接入：
  - **水波纹（默认）**：幕布铺满容器，底为不透明纸白、上画 3 条上下起伏的墨带（主波 + 两道涟漪回波），横向切成 16 列逐列采样正弦拼成连续波浪轮廓；幕布只做一个 `translateX`（`Animated.timing` + `useNativeDriver`），`progress 0 → 0.5` 扫入盖满（200ms）→ 此刻调用 `apply()` 切页 → `0.5 → 1` 继续扫出另一侧（220ms）。下一页 `dir=1` 自右向左刷，上一页 `dir=-1` 自左向右刷；幕布前后沿各 5dp 黑边作为刷新前沿线。全部是静态 View + 单层 transform，无渐变/灰度，10fps 下每帧都是硬边黑白大色块。
  - **墨闪刷新**：整屏黑色幕布 70ms 压满 → 全黑瞬间切换页码 → 140ms 退黑，模拟墨水屏整屏刷新的黑白一闪。
  - **无动画**：直接硬切。
  - 旧的「书页滑动（translateY）」代码已删除；三个模式在 `store/useSettingsStore.ts` 的 `inkTurnMode` 持久化（默认 `ripple`；持久化版本升到 v13，旧的 `slide` 自动迁移为 `ripple`），设置入口：「我的 → 外观与定制 → 墨水屏翻页 → 翻页动效」。
  - **震动反馈默认关闭**：`enableHapticFeedback` 默认值改为 `false`，v13 迁移会把老存档里的开关一并关掉（仍可在「外观与定制 → 交互与反馈 → 震动反馈」手动打开）。
- 注意：实现中发现本环境 RN 0.83 下 `Pressable` 的函数式 `style` 未生效（按钮会隐身），新按钮统一用静态 `style`。
- 验证：用临时演示数据（验证后已移除，正式 bundle 中 `grep ink-demo` 为 0）在 YOTA Y3 上实测：首页翻页扫入帧 / 盖满帧 / 扫出帧、正文阅读器第 1→2 页水波纹、上一页反向（自左向右）水波纹、设置页「水波纹」选中与说明文案、正式包覆盖安装后「水波纹」保持选中且「震动反馈」为关闭。

---

## 4. 构建方式（无 Android SDK 环境）

本分支的 APK 是在没有 Android SDK 的 Windows 机器上，用「导出 Hermes bundle → 替换进 v0.6.1 官方预览包 → 重新签名」的方式生成的：

```bash
# 1. 导出 Android 生产 bundle（Hermes 字节码）
EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true SENTRY_NO_UPLOAD=1 CI=1 \
npx expo export:embed --platform android --dev false --bytecode \
  --entry-file node_modules/expo-router/entry.js \
  --bundle-output build/index.android.bundle \
  --assets-dest build/assets

# 2. 复制一份 v0.6.1 官方 arm64-v8a 预览 APK 作为底包，替换 bundle
cp zhihu-minus-minus-v0.6.1-preview-arm64-v8a.apk work.apk
7z u work.apk assets/index.android.bundle

# 3. 重新签名（uber-apk-signer，可自动重新对齐）
java -jar uber-apk-signer-1.3.0.jar -a work.apk -o out --allowResign
```

> 注意：本环境 `7z u work.apk assets/index.android.bundle` 会失败（函数不正确）且产物未替换成功，请改用 Python `zipfile` 按条目重建 APK 再签名（命令见 handoff/HANDOFF.md §5）。

> 说明：底包（官方预览 APK）与本机签名文件不随仓库提交。`node_modules` 需要先 `npm install` 并应用 `patches/` 里的 patch（`patch-package` 会在 `postinstall` 自动执行）。

### 已发布的安装包

Release `v0.6.1-eink` 提供两个版本，按喜好任选其一，**同签名可直接互相覆盖安装并保留登录状态**：

| 版本 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| 评论框透明版（删占位文案，仍可写评论） | `zhihu-minus-minus-v0.6.1-paged-inkbook-transparent-arm64-v8a.apk` | 21.8 MiB | `e81004de16433713a8087bea6175a177d8a340beeb76739870519b673e6fdc39` |
| 评论只读版（隐藏底部输入栏与「回复」按钮） | `zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-arm64-v8a.apk` | 21.8 MiB | `e6b1030b0cf3f28780cfbf29721aeece2984d62197bf4f9e2ae9f61bfd926767` |

两个 APK 仅包含程序代码，**不含任何个人登录信息 / Cookie**；登录状态只保存在设备本机应用数据中。

> 2026-12-18 更新（水波纹翻页版，尚未上传 Release）：本地最新构建为 `zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-inkui-ripple-arm64-v8a.apk`（只读版 + 墨书版式 + 水波纹翻页，22.88 MB，SHA-256 `9fc820a18cc4b676b602fe1102e15056d17672a4864cffcc8db13fe6ecfb5a10`）；同签名可覆盖安装保留登录状态。

安装提示：

- 与旧版使用同一签名，可直接覆盖安装并保留登录状态；如果之前装的是其他签名版本，需先卸载（会清除本地登录）。
- 首次启动若登录页验证码加载失败，请确认系统 WebView 已升级到 119。
- 若设备装有「自动滑屏精灵」等无障碍连点/滑屏工具，可能干扰原生滚动，建议关闭。

---

## 5. 已知限制

- 仅 `arm64-v8a`；其他 ABI 需自行重新构建。
- 「想法」详情页、游客预览页仍沿用原有的滑动吸附翻页（已去掉 3 行重叠，但未接入 `PagedZhihuReader`）。
- 热榜问题页、搜索、评论区仍走 `expo-router` 路由，由 750ms `resetRoot` 看门狗兜底：正常情况下无感，极端故障时最多延迟约 0.75 秒跳转。
- 日报等接口偶发 `Network Error` 属于知乎接口网络问题，与本分支改动无关。
- 本分支只做「墨水屏阅读体验 + 旧安卓可用性」相关改动，未同步上游 v0.6.1 之后的新功能。

---

## 6. 提交历史速览

| 提交 | 内容 |
| --- | --- |
| `7b9cf72` | 上游 v0.6.1 原始源码（pristine） |
| `600789f` | 内容页整屏吸附分页 |
| `c1a6a16` | 翻页取消动画 |
| `244477e` | 硬切翻页（不跟手，点按/滑动即切） |
| `ec7e87e` | 墨水屏小说式一屏一页（纯白纯黑、点按分区、预渲染门闩） |
| `1b7ed06` | 展开页脚独立点按区；横滑切换回答修复 |
| `b409e01` | 3 行重叠分页、标题即时出现、放大展开按钮、选字守卫 |
| `7e81ded` | 路由队列不可变快照，修复 `router.push` 卡死 |
| `3de8b23` | 正文预分页：按句切块、固定页面、末页留白 |
| `7d68cd4` | 路由队列 120ms 自排水兜底 |
| `2dccb97` | 方案 B：内嵌回答详情 + 750ms `resetRoot` 看门狗；移除重叠与日报 meta |
| `1d4380a` | 文档：本改动说明与 README 分支说明 |
| `5ae4499` | 内嵌详情恢复左右滑动切换回答；评论框透明并删占位文案（透明版） |
| `ad0f478` | 评论区改为只读：隐藏输入栏与「回复」按钮（只读版） |
| `16b4e31` | 墨书版式美化（报头/页脚/书页/阅读器）+ 书页滑动 / 墨闪刷新翻页动效与设置项 |
| `a0c6771` | 文档：补充墨书版式与翻页动效说明 |
| `16b777f` | 翻页动效改为水波纹（删除书页滑动）；震动反馈默认关闭（设置迁移 v13） |
