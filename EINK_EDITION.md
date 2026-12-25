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

- **Android System WebView 119.0.6045.53**（短信验证码登录依赖新版 WebView；Android 7 自带的旧 WebView 内核太旧、无法完成验证；安装包见 [webview-119.0.6045.53-min24-arm32+64.apk](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-eink/webview-119.0.6045.53-min24-arm32%2B64.apk)）。
- 仅提供 **arm64-v8a** 安装包；armeabi-v7a / x86 设备不在支持范围。

---

## 2. 交互一览

### 首页信息流

| 点按区域 | 宽度 | 行为 |
| --- | --- | --- |
| 屏幕左侧 | 26% | 上一条 |
| 屏幕中间 | 48% | 打开当前条目（推荐条目与热榜条目都取该问题首个回答进入内嵌整屏全文；折叠组先展开；获取回答失败才回退问题详情） |
| 屏幕右侧 | 26% | 下一条 |

- 底部「展开全文 ▾」按钮拥有独立的可点区域（优先级高于中间区），点击进入该回答全文。
- 翻页**默认无动画**（点按直接硬切，最省电、无残影）。可在「外观与定制 → 墨水屏翻页 → 翻页动效」切换为四种模式：「左右翻页」（调用 Yota 墨水屏控制器的硬件幕布动画：竖帘从所点一侧推进 → 帘后整屏新页负片（黑底白字）→ 整屏反色清屏 → 第二道竖帘翻回白底黑字；只供 Yota 墨水屏设备使用，见 §3.8）、「波浪幕布」（纯软件复刻水波纹：整张纸白幕布带平滑波浪边与墨线，自右向左扫入盖住旧页 → 铺满瞬间换页 → 继续扫出露出新页，约 0.9 秒；上一页方向相反）或「墨闪刷新」（整屏黑白一闪，切页发生在全黑瞬间，顺带清理残影）。仍不做手指跟随/拖拽进度，点一下就是完整翻一页。

### 正文阅读（回答 / 文章 / 日报）

| 点按区域 | 行为 |
| --- | --- |
| 左侧 | 上一页；在**当前回答的第一页**时按三级规则：① 当前是首个回答（从列表点进来的那条）→ 退出阅读回到主页 / 列表原位置；② 当前是其他回答 → 退到**上一个看过的回答的最后一页**；③ 其他页 → 正常上一页 |
| 右侧 | 下一页；已在最后一页时**进入同一问题的下一个回答**（下一批回答未加载完时自动等待并切过去）；只有已是该问题最后一个回答时，才退回首页并翻下一条内容 |
| 中间 | 正文内链接、图片、选字等原有交互 |

- 翻页动效选「左右翻页」时：**先把新页切出来，等新页真正画上屏幕后再播一次硬件幕布**（避免先闪旧页负片再硬切新页）；正文右侧 / 左侧切换回答时，新回答排版完成后分别播 `hr` / `hl`，退回上一个回答时直接落在它的最后一页并播 `hl`；读完最后一个回答退回问题列表时，先切到下一个问题，再从左右两侧同时向中间合拢切入负片（`hc`）。每次切换只挂一次动画参数（详见 §3.9）。

- 左侧三级规则在 `InlineDetailOverlay`（内嵌浮层）与 `app/answer/[id].tsx`（独立路由页）各有一份实现：都用 `historyRef` 记录看过的回答栈，浮层额外用 `startAtLast` 让 `PagedZhihuReader` 落在上一个回答的最后一页。

- 正文在打开时**一次性划分为固定页面**：第一页填满，最后一页不足一屏时下半部分留白；翻页只切页，不再重新滚动或刷新。
- 回答之间的切换仍保留左右滑动；阅读器顶部的作者行、底部的元信息与正文**同一帧出现**，不会出现「先出正文再跳标题」。
- 阅读界面为「素笺」版式（见 §3.6）：纸白底、墨黑字、思源宋体（GB2312 子集内嵌）正文与标题、细墨线分隔、题饰「— ◇ ·」、描边「展开全文」按钮；不使用波浪号（`~` / `～`）装饰与文案。
- **实体音量键＝点按左右两侧**（原生接管，不需要无障碍 / 第三方按键映射）：**音量下键 = 点屏幕右侧**（下一页 / 首页下一条；读完回答自动进下一个回答），**音量上键 = 点屏幕左侧**（上一页 / 首页上一条）。只在有翻页区（首页书页、回答 / 文章 / 日报阅读器）的界面生效，设置、评论区等页面仍是系统音量；电源键由系统保留，普通应用无法拦截。详见 §3.7。

---

## 3. 改动清单

### 3.1 墨水屏整屏分页框架

| 文件 | 说明 |
| --- | --- |
| `components/InkPager.tsx`（新增） | 通用一屏一页容器：纯白背景/纯黑内容、整屏高度计算、左侧 26% / 中间 48% / 右侧 26% 点按区、`flip(direction, anim?)` 句柄供父级联动（`anim` 可指定 `hc` 等硬件幕布样式）、预渲染完成前不切换 |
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
| `components/PagedZhihuReader.tsx`（新增） | 正文预分页阅读器：先测量每个块的高度（含图片/视频/表格/公式等复杂块单独测量），再按固定页高贪心装箱成页；末页不足一屏自然留白；支持 `onExitPrev` / `onExitNext` 边界回调；支持 `contentKey` 切换时重建分页；`onReady` 在内容排版完成（含 `startAtLast` 最后一页定位）后回调一次，用于切换回答后播翻页动画 |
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
| `app/(tabs)/index.tsx` | 首页新增内嵌详情状态与开关；回答条目直接内嵌打开；热榜条目同样取问题首个回答内嵌打开（失败回退问题详情路由）；末页右点关闭并先切到下一条，再播 `hc` 两侧合拢幕布 |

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

**翻页动效**（参考掌阅水波纹原理与 GitHub 上的墨水屏翻页方案后自写轻量实现）：

- 调研结论（回应「掌阅水波纹是不是硬件问题、Kindle KOReader 有人做出来了」）：
  - 掌阅 Air3 Pro 的原生「水波纹」是 **SmartOS 固件的私有动画**：Shihon（`SmartOsPageTurnEffect.kt`）与 ireader.koplugin（`lib/epdc.lua`）都是反射调用掌阅私有 `android.eink.EPDCDevice.nativePostCommand("next-effect-type <dir|speed>")`，配合 `setForceNextPostMode(0x01000063)` 触发，只有掌阅设备 / 掌阅固件才有这个接口，第三方 App 在 YOTA Y3 上拿不到。
  - Kindle KOReader 的 `page-turn-animation.koplugin`、`reeden-kobo`、`pico-page` 等都是**纯软件实现**（控制刷新区域 / 分条提交），LiquidSwipe 是 Android 原生库（`canvas.clipPath` 做波浪揭示）——说明软件层面完全能做，只是要换成适合 10fps 墨水屏的做法。
  - 也看过 [SilentInt/YotaPaper](https://github.com/SilentInt/YotaPaper/tree/main)（调用 Yota EPD 硬件 SDK）与 [Chrisvin/LiquidSwipe](https://github.com/Chrisvin/LiquidSwipe)（`MaskedView`/`clipPath` 遮罩思路）。本项目**没有引入任何新依赖**。
  - 实测发现本环境 RN 0.83（新架构 Fabric）+ Android 7.1.1 下 `@react-native-masked-view/masked-view` 工作不可靠（大尺寸 / 绝对定位嵌套下会整页空白或完全不起裁剪作用），因此**放弃 native mask**，改为不裁剪任何页面内容的「纸面幕布」方案：全部是普通 View + `react-native-svg` 静态路径 + 单层 `transform: translateX`。
- 实现：`hooks/useInkPageTurn.ts`（重写）+ `components/InkRevealCurtain.tsx`（新增）+ `components/InkPager.tsx` / `components/PagedZhihuReader.tsx` 接入，三个模式（`constants/inkTheme.ts` 的 `INK_TURN_MODES`，设置入口「我的 → 外观与定制 → 墨水屏翻页 → 翻页动效」）：
  - **波浪幕布（`wave`）**：一整张纸白幕布带着平滑正弦波浪边（1.35 个周期），前沿压一条 1.6dp 墨线。`progress 0 → 1` 纸面自右向左扫入盖住旧页（上一页则自左向右）→ 铺满整屏的那一刻调用 `apply()` 换页（切换完全被纸面遮住）→ 再 `1 → 0` 纸面沿**同方向**继续扫出，波浪边自另一侧再次扫过、露出新页。`InkRevealCurtain` 在 `phase='out'` 时把波浪几何左右对调，两段方向一致、衔接处都是整屏纸白。
  - 波浪幕布按 **步进** 推进：JS 定时器每 `INK_REVEAL_STEP_MS = 90ms` 调一次 `progress.setValue()`，扫入 5 步 + 扫出 5 步（合计约 0.9 秒，贴合 10fps 墨水屏，每步只更新一次 translate）；不跟手、不拖拽。
  - **无动画（`none`，默认）**：直接硬切最小化整屏刷新。
  - **墨闪刷新（`flash`）**：整屏黑色幕布 70ms 压满 → 全黑瞬间切换页码 → 140ms 退黑（保留原实现）。
  - 曾经在同一版里做过第二个对照方案「分条刷新（`strips`）」（10 条横向纸带按正弦错开滑入 / 滑出），真机对比后按用户选择**保留「波浪幕布」、删除分条刷新**。旧的「书页滑动（translateY）」与第一版「水波纹幕布（`InkRippleCurtain.tsx`）」代码也均已删除。
  - `inkTurnMode` 持久化版本升到 **v15**：默认 `none`；v14 迁移把老存档里非 `flash` 的旧值（`slide` / `ripple` / 调试期的 `wave` / `strips`）统一重置为 `none`；v15 迁移把残留的 `strips` 切到 `wave`。
  - **震动反馈默认关闭**：`enableHapticFeedback` 默认值改为 `false`，v13 迁移会把老存档里的开关一并关掉（仍可在「外观与定制 → 交互与反馈 → 震动反馈」手动打开）。
- 注意：实现中发现本环境 RN 0.83 下 `Pressable` 的函数式 `style` 未生效（按钮会隐身），新按钮统一用静态 `style`。
- 验证：临时演示页（验证后已删除，正式 bundle 中 `ink-demo` / `EXPO_PUBLIC_INK` / `InkRevealMask` 均为 0；调试用的步进覆盖变量也一并移除）在 YOTA Y3 上把步进临时放慢到 600ms 逐帧截屏确认：
  - 波浪幕布：下一页三帧（波浪自右扫入盖住旧页 → 整屏纸白 → 纸面继续退出、第 2 页自右露出）与上一页镜像三帧（自左扫入 / 整屏白 / 自左露出）均正确；
  - `PagedZhihuReader` 正文阅读器（31 页）波浪幕布翻页、页脚页码同步正确；
  - 正式包（90ms 步进）覆盖安装后首页真实数据正常，点按翻页 1 秒后为第 2 / 6 页；设置页只列出「无动画 / 波浪幕布 / 墨闪刷新」三项，选中「波浪幕布」后文案与说明正确。

### 3.6 「素笺」版式（UI/UX Pro Max 设计系统 + 内嵌思源宋体）

用 `ui-ux-pro-max` 生成设计系统（Editorial Classic 全衬线书卷感 + Swiss Modernism 2.0 留白 / 单色 / 细线 + Noto Serif 中文衬线建议），沉淀为 `design-system/zhihu-ink/MASTER.md`，代码里叫「素笺」：纸白 / 墨黑 / 极少量中性灰，1dp 细墨线、空心菱形、线描小插画，主按钮改为 1dp 描边白底，全站衬线字。

**改动一览**

| 位置 | 改动 |
| --- | --- |
| 首页顶栏 | 线描「知」字印章（26dp 细框 + 衬线字）；选中标签指示改为 20×5 **直墨线**「选中横」；未选中 `#9A9A9A`；线性搜索图标 21dp |
| 首页底栏 | 贴底通栏页脚 + 1dp 顶墨线；图标 25dp + 10dp 小字（首页 / 创作 / 我的），选中项下方一道 20×5 直墨线 |
| 信息流页 `InkPageFrame` | 左右 25dp；眉首「◇ 栏目 · 作者 · 类型 …… 赞同 · 评论」+ 1dp 墨线；标题 `InkSerifBold` 23/34 字距 0.5；标题下**题饰** `InkFlourish`（短横 + 空心菱形 + 一点 `—◇·`）；正文 `InkSerif` 17.5/31 字距 0.2；「展开全文」改为白底 1dp 黑框描边按钮（50dp 高、衬线 15.5 / 字距 5 + chevron 图标）；页码 `InkPageNo`（两段 14dp 墨线夹 `1 / 11`） |
| 正文阅读器 `PagedZhihuReader` | 正文、引用、列表、标题、图注全部衬线；`b/strong/em` 与 `h1–h3` 用 `InkSerifBold` 且强制 `fontWeight: 'normal'`（见下方字体说明）；引用块 1dp 左墨线；分隔线 `#C6C6C6`；页脚 `InkPageNo` |
| 回答详情 / 内嵌阅读 | 作者名与头部问题标题 `InkSerifBold`；简介字距 0.4；「关注」按钮 1dp 描边（未关注黑框黑字 / 已关注浅灰框灰字）；元信息行顶部 1dp 线 + `InkSerif` 12 号；底部操作条顶部 1dp 线、内层 56dp；点赞数用 `InkSerifBold` |
| 文章页 | 报头 1dp 底墨线 + 衬线标题；页脚 1dp 顶墨线 |
| 空态 / 加载态 | 「排版中」改为空心菱形 `◇` + 衬线字距 4 的「正在排版…」；空态远山孤月线描 `InkEmptyArt`（132×92）+ 衬线标题 + 描边按钮 |
| 其它 | 清掉用户可见文案里的波浪号：`暂无评论 喵~` / `暂无回复喵~` / `该回答可能已被删除、失效或暂不可见 喵~` / `该文章…喵~` / `该想法…喵~` / 游客提示 `…哦~` 均改为不带 `~` 的句子（并修掉「录后后」错字为「登录后」） |

**思源宋体内嵌方案（为什么不是普通 `useFonts(require('./x.otf'))`）**

- YOTA Y3（Android 7.1.1）系统只有 DroidSans / NotoSansCJK，`fontFamily: 'serif'` 实际渲染为无衬线；本分支 APK 是通过替换底包 `assets/index.android.bundle` 生成的，底包里**没有** `res/raw` / 字体资源命名空间，`expo-font` 的 `require('../assets/fonts/x.otf')` 会因找不到 `raw/...` 资源而不进包。
- 方案：从 Noto CJK 官方 Release 取 `Noto Serif CJK SC`（OFL 许可，许可证见 `assets/fonts/NotoSerifCJK-LICENSE.txt`），用 `fontTools.subset` 按 GB2312 字集（7544 字，列表见 `scripts/subset-chars.txt`）裁剪 Regular / Bold 两个子集 OTF（约 3.8 MB / 3.9 MB），base64 写入 `constants/inkFontData.ts`（10.7 MB，重新生成用 `scripts/gen-font-data.py`）。
- 运行时 `utils/inkFonts.ts`：首次启动把 base64 以 `base64` 编码写到 `Paths.cache` 下的 `ink-serif-regular-v1.otf` / `ink-serif-bold-v1.otf`，再用 `expo-font.loadAsync({ InkSerif: 'file://...', InkSerifBold: 'file://...' })` 注册（原生 `FontLoaderModule` 以 `Typeface.createFromFile` 读取并 `ReactFontManager.setTypeface` 到 NORMAL 槽位）；之后启动直接复用缓存文件。`app/_layout.tsx` 在字体就绪前不渲染首屏并延后隐藏启动图，保证 `PagedZhihuReader` 的首次测量就是宋体行高，切字体后不会错位。字体加载失败时静默回退系统字体，不影响功能。代价：bundle 从 8.8 MB 增至 19.8 MB，APK 从 22.9 MB 增至 30.3 MB。
- 两个实测坑：① `expo-font` 只注册 `Typeface.NORMAL`，所有 `fontFamily` 指向 `InkSerif` / `InkSerifBold` 的 `Text` 不能再带 `fontWeight: 'bold'`（否则 RN 去 BOLD 槽位找字失败，回退系统无衬线粗体）——粗体一律直接用 `INK_SERIF_BOLD` 字族；② `react-native-render-html` 会用 `systemFonts` 白名单过滤 CSS `fontFamily`（`LongFontFamilyPropertyValidator` → `isFontSupported`），`PagedZhihuReader` 里的三个 `RenderHtml` 必须传 `systemFonts={[...defaultSystemFonts, INK_SERIF, INK_SERIF_BOLD]}`，否则 `tagsStyles` 里的宋体会被静默丢弃——这正是第一版「信息流已是宋体、正文却还是无衬线」的原因。

**读完回答后的翻页逻辑（`components/InlineDetailOverlay.tsx`）**

- 原来 `PagedZhihuReader` 读完最后一页再点右侧 → `onExitNext` → 直接关闭浮层并让首页翻到下一条（用户体感是「跳到了下一个问题」）。
- 现在 `InlineDetailOverlay` 把 `onExitNext` 接管为：先找当前回答 ID 在同一问题 `answerIds` 里的下一个 → 有就 `setActiveId` 切过去（与左滑切换回答同一套逻辑，标题仍是该问题标题）；本批 ID 用尽但 `hasNextPage` 时为 `pendingNextRef` 挂起并 `fetchNextPage()`，新一页到达后自动切到下一个回答；确认已是该问题最后一个回答才调用父级的 `onExitNext()`（关闭浮层 + 首页翻页）。横滑手势 `handleSwitchAnswer(1)` 复用同一套 `goNextAnswer()`。

**验证（YOTA Y3 真机，2026-12-18）**

- 首页信息流：标题 / 正文 / 眉首 / 按钮 / 页码均为思源宋体，题饰 `—◇·`、顶栏与底栏直墨线指示正常，加载与翻页正常。
- 点「展开全文」进入阅读器：正文、作者名、「关注」按钮、点赞数 / 评论数均为宋体；分页测量与页码正确；连续点右侧读完 5/5 页后进入同一问题下一条回答（作者「东吉斯蒙德」1/2 页），继续可依次读「地堡P」「顏齊陸」「Blanca Italia」「赤石神殿」「为了伟大的利益」「失落的墨鱼」「张盼娣」「希波克拉底」「回归方程」等同问题回答，读完才回首页翻下一张卡片。

### 3.7 原生音量键翻页（音量下=点右侧，音量上=点左侧）

不依赖无障碍服务、不装 Key Mapper 之类的按键映射 App、不需要 root：补丁直接打进 `MainActivity` 的原生 `dispatchKeyEvent`，JS 侧零改动。

| 实体键 | 等效操作 |
| --- | --- |
| **音量下键** | 点屏幕**右侧**：首页=下一条；阅读器=下一页（读完回答自动进同一问题下一个回答）；文章 / 日报=下一页 |
| **音量上键** | 点屏幕**左侧**：首页=上一条；阅读器=上一页（第一页退出阅读）；文章 / 日报=上一页 |

- **怎么找到点哪里**：只在当前界面存在可见的翻页点按区（无障碍标签「上一页」「下一页」，即 `InkPager` 首页书页与 `PagedZhihuReader` 阅读器的透明 `Pressable`）时接管——按 `contentDescription` 从视图树最上层往下找（后加入的浮层优先，所以 `InlineDetailOverlay` 打开时命中阅读器的翻页区、背后的首页不跟着翻），取该区域中心的屏幕坐标，在 `DecorView` 上合成 `ACTION_DOWN` / `ACTION_UP` 触摸事件，效果等同真实点按。
- **哪些页面不接管**：设置、评论区、「我的」、登录等没有翻页区的页面原样交给 `super.dispatchKeyEvent`（物理按键仍是系统音量）；拨号等其它 App 更不受影响。
- **长按只翻一次**：只响应 `ACTION_DOWN && repeatCount == 0`；同一次按下的重复事件与抬起事件被吞掉，抬起后解锁（`inkKeyHandled` 字段）。
- **为什么没有做电源键**：Android 的电源键在系统策略层（PhoneWindowManager）就被消费，普通 App 的 `dispatchKeyEvent` 收不到，只有 root / 改系统 keylayout 才能改；音量键在前台会正常派发给 Activity，可以原生接管。
- **源码与复现**：`native/volkeys/volkeys_methods.smali`（注入 `MainActivity` 的 `dispatchKeyEvent` / `inkFindZone` / `inkTapZone` 与 `inkKeyHandled` 字段）+ `native/volkeys/apply_volkeys.py`（apktool 反编译底包 → 注入 smali → 回编 → 把新的 `classes.dex` / `classes2.dex` 换进带最新 JS bundle 的 APK → uber-apk-signer 同签名重签）。用法见脚本头部注释；本机 32 位 Java 8 下 apktool 2.9.3 需 `-Xmx1200m`，回编 dex 略大（APK 30.33 → 30.85 MB）。
- **产物**：`zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk`（30,851,332 字节，SHA-256 `a5e9e40d3725626f8a12f1972ca6c6abad82f805826ad4b98d97f2fe701e9d8c`；已上传 Release `v0.6.1-eink`：[下载](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-eink/zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk)）。
- **真机验证（YOTA Y3，EPD 720×1280 墨水屏，2026-12-19）**：首页音量下 1/12 → 2/12、音量上回 1/12；点开回答（24 页）后音量下 1/24 → 2/24 → 3/24、音量上回 2/24，背后的首页仍停在 1/12；返回键退出阅读器正常；「我的」页按音量键不触发点按、页面不变；`logcat` 无 FATAL。主屏（1080×1920）同样按视图实际坐标计算（未单独实测）。

### 3.8 Yota EPD 硬件幕布翻页（翻页动效「左右翻页」）

用户期望的观感不是软件遮罩，而是 YotaPaper 那种调用墨水屏控制器（`com.yotadevices.sdk.Epd`）播放的**全屏硬件幕布动画**：一道竖帘从右向左推进，帘经过处已换成新页内容但显示为黑底白字的负片；帘到左边缘时整屏变成一帧深色反色阅读页；随后第二道竖帘从右向左扫过，把反色画面翻回正常白底黑字。上一页方向相反，内容不跟帘子移动。

- **链路**：JS `hooks/useInkPageTurn.ts`（`wipe` 分支）→ `utils/epdPageTurn.ts` 把 `hr:<ts>:<seq>` / `hl:…` / `hc:…` / `reset:…` 写进 `cacheDir/epd_turn_cmd` → 原生守护线程 `EpdTurnWatcher`（`MainActivity.onCreate` 里 `EpdTurn.startWatcher` 启动，10ms 轮询）→ `runOnUiThread(EpdCmd)` → `EpdTurn.handle` 通过 `DexClassLoader` 加载 `/system/priv-app/YotaDevicesSDK/YotaDevicesSDK.apk` 并反射：`Animation.getAnimationHorizontalRight/Left/Close(activity)`、`Epd.getEpdUpdateParams(decorView)`、`setUpdateType(4)`、`setDithering(1)`、`setCustomAnimation(frames)`、`Epd.setEpdUpdateParams(decorView, params)`。**2026-12-26 起改为先切页、再由原生 `invalidate()` 在已显示的新页上触发一次幕布并约 64ms 自动复位参数，详见 §3.9**（§3.8 其余链路说明仍适用）。
- **为什么不用深链**：`Linking.openURL('zhihu--://epd-turn?...')` 会触发 Activity resume 重绘，可能抢在切页前消费掉动画参数（旧页负片、新页无动画）；写缓存文件不经过 Activity 生命周期。
- **坑**：① 不能加 `<uses-library android:name="com.yotadevices.sdk"/>`（Yota 框架会改变窗口度量，界面被压成 480×853）；② API 25 的 `DexClassLoader` optimizedDirectory 不能传 null（用 cacheDir）；③ `MainActivity` 不能再追加第二个 `onCreate`（dex 校验失败 → 应用打不开），只在原 `onCreate` 的 `invoke-super` 后插一行 `invoke-static {p0}, ...EpdTurn;->startWatcher(Landroid/app/Activity;)V`；④ 新增 smali 构造函数必须写 `.method constructor <init>`（写成 `.method public <init>` 会被归进 virtual，同样 dex 校验失败）；⑤ `if-eqz/if-lez` 方向写反会静默不触发（判空用 `if-eqz`，`File.length()` 用 `cmp-long` 后 `if-lez` 跳过）；⑥ `reset` 要把 `updateType`/`dithering` 还原为 0。
- **源码与复现**：`native/epdturn/`（`EpdTurn.smali`、`EpdCmd.smali`、`apply_epdturn.py`、`merge_apk.py`）。脚本：apktool 反编译底包 → 拷入两个 smali 并在 `MainActivity.onCreate` 注入启动调用 → 回编 → 只替换 `AndroidManifest.xml`、`classes*.dex`（可选新 bundle）到目标 APK → uber-apk-signer 同签名重签。
- **方向**：`dir=1`（下一页）→ `hr`（HorizontalRight）；`dir=-1`（上一页）→ `hl`（HorizontalLeft）。
- **产物**：`zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk`（30,855,428 字节，SHA-256 `5241c7640af7c0f1b5a21c3c811743f25bff3f40614bdd2efec92665601eec42`；无 debuggable，签名与历史包一致）。
- **真机验证（YOTA Y3，2026-12-24）**：EPD 屏、动效选「左右翻页」；点右侧翻页 `logcat -s EpdTurn` 依次出现 `hr:…`、`armed hr frames=60`、`reset ok`，页面 2/9 → 3/9；应用冷启动无 FATAL。左侧三级返回规则在 `InlineDetailOverlay` / `app/answer/[id].tsx` 中实现（见 §2 正文阅读表）。

### 3.9 翻页动画顺序、回答切换与热榜内嵌（2026-12-26）

针对五个使用问题做的修正：

1. **热榜正文与推荐一致、可整屏分页翻页**：热榜卡片中键不再直接跳问题详情路由，而是先取该问题首个回答 ID，再用 `InlineDetailOverlay` 内嵌 `PagedZhihuReader`（与推荐同一条链路，整屏分页、点按 / 音量键翻页）；接口失败或无 Cookie 时回退原来的问题详情路由。
2. **先到下一页、再播翻页动画**：`wipe` 分支从「先挂参→等 70ms→切页」改为「**先 `apply()` 切页 → 等 `EPD_RENDER_SETTLE_MS=150ms` 让新页画上屏幕 → 写 `hr/hl/hc` 命令**」；原生 `EpdTurn.handle` 挂参后调用 `decorView.invalidate()` 触发一次整屏刷新，让 EPD 控制器在**已经显示的新页**上播放幕布，不再先把旧页刷成负片再硬切。
3. **正文切换回答也有翻页动画**：`InlineDetailOverlay` 切到下一回答 / 上一回答时记录方向（`hr` / `hl`），`AnswerDetailView → PagedZhihuReader` 新增 `onReady`，等新回答排版完成（`ready` 且若 `startAtLast` 已定位最后一页）后调用 `useInkPageTurn.playTurn(anim)`：新回答内容已在屏幕上，150ms 后单独播一次幕布。`PagedZhihuReader` 用 `readyKeyRef` 核对 `ready/pages` 属于当前 `contentKey`，避免切换那一帧沿用旧 `ready` 提前触发。
4. **一次切换只播一次负片**：原生挂参后**约 64ms** 自动 `postDelayed` 复位参数（只够 `invalidate()` 那一帧被 EPD 控制器消费），极小化后续重绘（图片加载、页码变化等）再次命中挂参窗口的概率；JS 在 `EPD_NATIVE_AUTO_RESET_MS=90ms` 再兜底发 `reset`，`EPD_TURN_TOTAL_MS=520ms` 后解锁翻页。实测连续翻 25 页：25 次点击对应 25 次 `armed hr`，无重复。
5. **退出正文回问题列表先切下一个问题，再播「两侧合拢」**：`handleInlineExitNext` 关闭内嵌详情后调用 `InkPager.flip(1, 'hc')`；`InkPager` 的 `flip(direction, anim?)` / `beginTurn(..., options)` / `runWipe(anim, ...)` 全程透传 `anim`。原生 `EpdTurn` 新增 `hc` 命令解析与 `Animation.getAnimationHorizontalClose(activity)` 分支（两侧同时向中间合拢切入负片）；`hl` 为自左向右、`hr` 为自右向左。
6. **顺带修复**：`native/epdturn/EpdTurn.smali` 解析 `hl` 时 `if-nez` 写反（应为 `if-eqz`），此前 `hl` 命令会被静默丢弃，导致「退回上一个回答」没有幕布动画；`useInkPageTurn` 卸载清理时作废 `tokenRef`，避免卸载后残余的 150ms 定时器仍向原生挂参。

- **源码位置**：`hooks/useInkPageTurn.ts`、`utils/epdPageTurn.ts`、`components/InkPager.tsx`、`components/InlineDetailOverlay.tsx`、`components/AnswerDetailView.tsx`、`components/PagedZhihuReader.tsx`、`app/(tabs)/index.tsx`、`native/epdturn/EpdTurn.smali`。
- **真机验证（YOTA Y3，2026-12-26，Android 7.1.1 / 1080×1920）**：
  - 热榜第一张卡片中键 → 内嵌正文 `1 / 27`，右侧点按翻到 `2 / 27` 并只出现一次 `armed hr frames=60`；连翻 25 次到 `27 / 27` 共 25 次 `armed hr`；
  - 末页右点切到下一个回答（`Wayne Leung`，`1 / 2`）：先生成 API 请求并排版，约 0.3s 后单次 `armed hr`；
  - 第一页左点退回上一个回答：先落在 `27 / 27` 并单次 `armed hl`（修复 `hl` 分支后）；推荐流 `3 / 3` 回答退回验证同样单次 `armed hl`；
  - 临时构建验证 `hc` 链路（从内嵌正文关闭时触发 `flipPage(1, 'hc')`）：列表先切到下一张问题卡片（`2 / 8`），日志 `hc:…` → `armed hc frames=60` → `reset ok`，正式包已还原临时改动；
  - 录屏 / 截图无法看到硬件负片幕布（由 EPD 控制器直接播放，不经过 Android 帧缓冲），动画观感以日志中单次 `armed` + 设备实机显示为准。
- **产物**：`zhihu-minus-minus-v0.6.1-turnorder-arm64-v8a.apk`（30,859,524 字节，SHA-256 见 §4 更新日志；无 debuggable，签名证书 SHA-256 `1e08a903…` 与历史包一致，可覆盖安装保留登录状态）。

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

Release `v0.6.1-eink` 提供多个构建，按喜好任选其一，**同签名可直接互相覆盖安装并保留登录状态**：

| 版本 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| **「硬件幕布」加强版（最新，2026-12-26）**：热榜内嵌分页 + 先切页再播幕布 + 回答切换 `hr`/`hl` + 一次切换只播一次 + 退出正文播 `hc` 两侧合拢 | `zhihu-minus-minus-v0.6.1-turnorder-arm64-v8a.apk` | 29.4 MiB | `f679d8d1c27b8937f8fca354cc5d73fe83df1aa8f9e1ea116a3694748135084b` |
| 「硬件幕布」版（2026-12-24）：音量键 + Yota EPD 硬件幕布翻页 + 左侧三档返回 | `zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk` | 29.4 MiB | `5241c7640af7c0f1b5a21c3c811743f25bff3f40614bdd2efec92665601eec42` |
| 「素笺」只读版：内嵌思源宋体 + 素笺版式 + 读完回答进下一个回答 | `zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-arm64-v8a.apk` | 28.9 MiB | `f08e6118f27741adce4663a5f229975fd7965c994616817610125064ba6cb65c` |
| 评论框透明版（删占位文案，仍可写评论） | `zhihu-minus-minus-v0.6.1-paged-inkbook-transparent-arm64-v8a.apk` | 21.8 MiB | `e81004de16433713a8087bea6175a177d8a340beeb76739870519b673e6fdc39` |
| 评论只读版（隐藏底部输入栏与「回复」按钮） | `zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-arm64-v8a.apk` | 21.8 MiB | `e6b1030b0cf3f28780cfbf29721aeece2984d62197bf4f9e2ae9f61bfd926767` |

各 APK 仅包含程序代码，**不含任何个人登录信息 / Cookie**；登录状态只保存在设备本机应用数据中。

> 2026-12-18 更新（最终版「波浪幕布」，已发布到 Release `v0.6.1-eink`）：`zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-inkui-wave-arm64-v8a.apk`（只读版 + 墨书版式 + 「无动画」默认 + 波浪幕布 / 墨闪刷新两种可选软件翻页动效，22.88 MB，SHA-256 `8513e86cc6e62703cd3c3b80c993b8b629ba4df6d91bc16f80400f7206700bde`）；同签名可覆盖安装保留登录状态。对照用的「分条刷新」版本（`…-wavecurtain-…`）与更早的 `…-inkui-ripple-…` 均已被本版取代。

> 2026-12-18 更新（「素笺」版式 + 内嵌思源宋体 + 读完回答进下一个回答）：`zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-arm64-v8a.apk`（30,331,140 字节，SHA-256 `f08e6118f27741adce4663a5f229975fd7965c994616817610125064ba6cb65c`，bundle 从 8.8 MB 增至 19.8 MB；同签名可覆盖安装并保留登录状态；已上传 Release `v0.6.1-eink`：[下载](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-eink/zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-arm64-v8a.apk)）。

> 2026-12-19 更新（原生音量键翻页，见 §3.7）：`zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk`（30,851,332 字节，SHA-256 `a5e9e40d3725626f8a12f1972ca6c6abad82f805826ad4b98d97f2fe701e9d8c`；在素笺版基础上原生注入 `MainActivity.dispatchKeyEvent`：音量下=点屏幕右侧、音量上=点屏幕左侧，仅在首页 / 阅读器等有翻页区的界面接管；同签名可覆盖安装并保留登录状态；已上传 Release `v0.6.1-eink`：[下载](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-eink/zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk)）。

> 2026-12-24 更新（硬件幕布翻页 + 左侧三档返回，见 §3.8）：`zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk`（30,855,428 字节，SHA-256 `5241c7640af7c0f1b5a21c3c811743f25bff3f40614bdd2efec92665601eec42`；在音量键版基础上注入 `native/epdturn`：翻页动效「左右翻页」改为调用 Yota EPD 控制器硬件幕布动画；正文第一页点左侧按「首个回答→回主页 / 其他回答→上一回答最后一页 / 其他页→上一页」三档处理；同签名可覆盖安装并保留登录状态；已上传 Release `v0.6.1-hwwipe`：[下载](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-hwwipe/zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk)）。

> 2026-12-26 更新（翻页动画顺序与回答切换修正，见 §3.9）：`zhihu-minus-minus-v0.6.1-turnorder-arm64-v8a.apk`（30,859,524 字节，SHA-256 `f679d8d1c27b8937f8fca354cc5d73fe83df1aa8f9e1ea116a3694748135084b`）：热榜卡片与推荐一样进入内嵌整屏分页正文；翻页改为先切到新页再在 150ms 后播一次硬件幕布，原生挂参后 `invalidate()` 并在约 64ms 自动复位参数（一次切换只播一次负片）；正文内切换回答在新回答就绪后播 `hr` / `hl`；退出正文回问题列表先切到下一个问题再播 `hc`（两侧向中间合拢）；修复 `hl` 命令解析分支写反导致无动画的问题；同签名可覆盖安装并保留登录状态；已上传 Release `v0.6.1-turnorder`：[下载](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-turnorder/zhihu-minus-minus-v0.6.1-turnorder-arm64-v8a.apk)）。

安装提示：

- 与旧版使用同一签名，可直接覆盖安装并保留登录状态；如果之前装的是其他签名版本，需先卸载（会清除本地登录）。
- 首次启动若登录页验证码加载失败，请确认系统 WebView 已升级到 119（系统自带 WebView 内核太旧，需先安装 [WebView 119 安装包](https://github.com/chief12369/zhihu-minus-minus-eink/releases/download/v0.6.1-eink/webview-119.0.6045.53-min24-arm32%2B64.apk) 后重启应用）。
- 若设备装有「自动滑屏精灵」等无障碍连点/滑屏工具，可能干扰原生滚动，建议关闭。

---

## 5. 已知限制

- 仅 `arm64-v8a`；其他 ABI 需自行重新构建。
- 「想法」详情页、游客预览页仍沿用原有的滑动吸附翻页（已去掉 3 行重叠，但未接入 `PagedZhihuReader`）。
- 搜索、评论区以及热榜内嵌取回答失败时的回退仍走 `expo-router` 路由，由 750ms `resetRoot` 看门狗兜底：正常情况下无感，极端故障时最多延迟约 0.75 秒跳转。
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
| `3d61733` | 墨书版式美化（报头/页脚/书页/阅读器）+ 书页滑动 / 墨闪刷新翻页动效与设置项 |
| `62b472f` | 文档：补充墨书版式与翻页动效说明 |
| `2bf9db9` | 翻页动效改为水波纹（删除书页滑动）；震动反馈默认关闭（设置迁移 v13） |
| `69f107c` | 文档：水波纹幕布说明与哈希 |
| `de2d878` | 波浪幕布 / 分条刷新对照（软件复刻水波纹、去掉 native mask）；默认无动画（v14） |
| `dc730e9` | 保留「波浪幕布」、删除「分条刷新」（设置迁移 v15）；发布最终 APK |
| `56f6555` | 素笺版式：全站内嵌思源宋体、细墨线题饰、读完回答进入下一个回答 |
| `397cf83` | 原生音量键翻页（smali 注入 `MainActivity.dispatchKeyEvent`） |
| `ecdc22f` | 推荐流本地去重曝光写入 + 收藏夹正文整屏分页 |
| `3ce4dc9` | 左侧三档返回；翻页动效「左右翻页」改为 Yota EPD 硬件幕布（`native/epdturn`）；README 面向普通用户重写、AGENTS.md 面向 AI 重写 |
| 本次 | 热榜内嵌可翻页正文；先切页再播硬件幕布（150ms settle + `invalidate()` + 原生 64ms 自动复位）；回答切换播 `hr`/`hl`；退出正文先切下一问题再播 `hc` 两侧合拢；修复 `hl` 解析分支与正文就绪竞态 |
