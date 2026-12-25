# AGENTS.md — 给 AI 协作者的项目说明

> 面向 AI 编码助手 / 自动化代理。用户向说明看 [`README.md`](./README.md)，逐项改动记录看 [`EINK_EDITION.md`](./EINK_EDITION.md)。
> **动手前先读完本文件**：这是一个在旧 Android 墨水屏设备上跑起来的定制分支，很多看似"多余"的写法（原生注入、不升级依赖、手工打包）都是踩坑后的结论。

---

## 0. 三分钟速览

- **项目**：`zhihu-minus-minus-eink`，上游 [huamurui/zhihu-minus-minus](https://github.com/huamurui/zhihu-minus-minus) **v0.6.1** 的墨水屏定制分支。
- **目标设备**：YOTA Y3（Android 7.1.1 / API 25，720×1280 EPD 墨水屏，约 10fps，arm64-v8a）。主屏 LCD 也能显示，但排版按 EPD 调。
- **技术栈**：Expo 55 / React Native 0.83 / React 19 / Hermes / TypeScript strict；TanStack Query v5、Zustand（持久化带 `version` 迁移）、Expo Router、NativeWind、Expo SQLite。
- **核心体验**：一屏一页（`InkPager` / `PagedZhihuReader`）、素笺版式 + 内嵌思源宋体、点按 / 滑动 / 音量键翻页、内嵌回答详情、Yota EPD 硬件幕布翻页动画。
- **出包方式**：没有 Android SDK 也能出包——`expo export:embed --bytecode` 生成 Hermes bundle → 替换进 v0.6.1 官方 arm64-v8a 预览包 → apktool 注入原生 smali → uber-apk-signer 重签。详见 §5。
- **红线**：不提交 keystore / 底包 APK / `node_modules` / `build`；不把任何账号、Cookie、Token、密码写进仓库、日志或文档；不开启 `android:debuggable`；不合并上游新版依赖。

---

## 1. 为什么停在 v0.6.1

上游新版本升级到 Expo SDK 58 / RN 0.88 后要求更高 Android 版本，**Android 7.1.1 无法运行**。所以本分支：

- 不合并上游 `v0.6.1` 之后的依赖升级或重构；
- 只在 v0.6.1 上做「旧安卓可用性 + 墨水屏阅读体验」的修补；
- 保留 v0.6.1 的旧 `expo-router`（并针对其路由队列卡死打了补丁与看门狗），不换成新版路由。

如果发现某个问题"上游已经修了"，先判断修复是否依赖新依赖；依赖新依赖就不能直接搬。

---

## 2. 目录地图（先看这些文件）

| 路径 | 作用 |
| --- | --- |
| `app/_layout.tsx` | 根布局：字体就绪门闩、Stack 路由、Provider |
| `app/(tabs)/index.tsx` | 首页信息流（推荐 / 热榜 / 关注 / 日报），本地去重曝光写入（当前页停留 800ms 后 `recordExposures`） |
| `app/(tabs)/profile.tsx` | 「我的」：收藏、历史、外观与定制、过滤与推荐、登录入口 |
| `app/answer/[id].tsx`、`app/article/[id].tsx` | 独立路由的回答 / 文章详情（`PagerView` + `PagedZhihuReader`） |
| `app/collections/[id].tsx` | 收藏夹：卡片点击跳转 `answer/article/pin` 详情，正文走整屏分页 |
| `components/InkPager.tsx` | 通用一屏一页容器：左侧 26% / 中间 48% / 右侧 26% 点按区、`onPageChange`、翻页过渡入口 |
| `components/InkPages.tsx` | 首页各频道整屏页，页脚「展开全文」独立点按区 |
| `components/PagedZhihuReader.tsx` | 正文真分页阅读器：左侧 35% / 右侧 35% 点按区、上下翻页、左右滑切回答、末页/首页边界回调 |
| `components/AnswerDetailView.tsx` | 回答详情：作者行 + 正文 + 元信息组装，透传 `onExitPrev/onExitNext/onSwitchAnswer/onPageChange` |
| `components/InlineDetailOverlay.tsx` | 内嵌回答浮层（绕过 expo-router 卡死）：回答历史栈、左侧三级返回、读完进入下一回答 |
| `components/InkRevealCurtain.tsx` | 软件幕布动画（`wave` 波浪幕布 / `flash` 墨闪）的覆盖层 |
| `hooks/useInkPageTurn.ts` | 翻页过渡总控：`none / wipe / wave / flash` 四模式，`begin(from, to, dir, apply)` |
| `hooks/useScreenPaging.ts` | 翻页手势：竖向 Pan（翻页）与横向 Pan（切回答）用 `Gesture.Race` 互斥 |
| `utils/epdPageTurn.ts` | 硬件幕布动画的 JS 侧：写命令文件 `epd_turn_cmd` 给原生守护线程 |
| `utils/pagedHtmlSplit.ts` | HTML 按句切块，供 `PagedZhihuReader` 预分页 |
| `constants/inkTheme.ts` | 墨色常量、`InkTurnMode`、`INK_TURN_MODES`（设置页文案来源） |
| `store/useSettingsStore.ts` | 设置持久化（`version: 17`，含 `inkTurnMode` 迁移） |
| `native/volkeys/` | 原生音量键翻页补丁（`apply_volkeys.py` + `volkeys_methods.smali`） |
| `native/epdturn/` | Yota EPD 硬件幕布补丁（`apply_epdturn.py` + `EpdTurn.smali` + `EpdCmd.smali` + `merge_apk.py`） |
| `features/rich-content/` | 富文本渲染与 fixtures；业务代码只从 `@/features/rich-content` 导入 |

---

## 3. 用户可见行为规格（改动前先对齐）

### 3.1 点按分区

| 界面 | 左 | 中 | 右 |
| --- | --- | --- | --- |
| 首页 / 列表（`InkPager`） | 26%：上一条 | 48%：打开当前条目（推荐与热榜都取首个回答进入内嵌整屏正文，失败才回退详情路由；折叠组先展开） | 26%：下一条 |
| 正文阅读（`PagedZhihuReader`） | 35%：上一页（带边界回调） | 交互区（链接 / 图片 / 选字） | 35%：下一页（带边界回调） |

### 3.2 正文左侧点按三级规则

`flip(-1)` 在第一页时触发 `onExitPrev`，由外面决定去向：

1. **当前是首个回答**（用户从列表点进来的那条，`InlineDetailOverlay` 的 `target.id` / 独立页的 `initialId`）且在第一页 → 关闭详情，回到主页 / 列表原位置（`onClose()` / `router.back()`）。
2. **当前是其他回答**（切过来的回答）且在第一页 → 回到**上一个看过的回答**，并停在它的**最后一页**（`InlineDetailOverlay` 用 `historyRef` 栈 + `startAtLast` 属性；独立路由页用 `historyRef` + `pagerRef.setPageWithoutAnimation` 回到对应回答）。
3. **其他页** → 正常上一页。

右侧：末页再点右侧 → 进入同一问题下的下一个回答（必要时 `fetchNextPage` 等待）；已经是最后一个回答才关闭并让列表翻下一条（`onExitNext`）。

**翻页动效为 `wipe` 时的动画规则**：所有切换都是「先切内容 / 等新内容画上屏幕，再播一次硬件幕布」。`InkPager` 左右翻页为 `hr`/`hl`；`InlineDetailOverlay` 切到下一个回答播 `hr`、退回上一个回答播 `hl`，由 `PagedZhihuReader.onReady`（新回答排版完成、必要时已落在最后一页）触发 `playTurn(anim)`；`onExitNext` 关闭正文后调 `flipPage(1, 'hc')`，先切到下一个问题卡片，再播「两侧同时向中间合拢」幕布。`InkPager.flip(direction, anim?)` / `useInkPageTurn.begin(..., { anim })` 可覆盖默认方向。`PagedZhihuReader` 必须用 `readyKeyRef` 核对 `ready/pages` 属于当前 `contentKey`，不要把旧的 `ready` 判给新内容（否则动画会在旧回答上提前触发）。

### 3.3 音量键（原生注入，`native/volkeys/`）

- 音量下（KEYCODE_VOLUME_DOWN）= 点屏幕右侧；音量上（KEYCODE_VOLUME_UP）= 点屏幕左侧。
- 原生在视图树里按无障碍标签 `上一页` / `下一页` 找可见点按区，取中心坐标在 `DecorView` 上合成 `ACTION_DOWN` / `ACTION_UP`；找不到就交回 `super.dispatchKeyEvent`（设置、评论区等仍调音量）。
- 不要在 JS 侧重复实现音量键逻辑。

### 3.4 翻页动效（`InkTurnMode`）

设置入口：`我的 → 外观与定制 → 墨水屏翻页 → 翻页动效`。

| 值 | 名称 | 行为 |
| --- | --- | --- |
| `none` | 无动画（默认） | 硬切 |
| `wipe` | 左右翻页 | 调用 Yota EPD 硬件幕布动画（见 §4）；先切到新页，150ms 后再在新页上播一次幕布；非 Yota 设备上等同硬切 |
| `wave` | 波浪幕布 | 纯软件：纸白波浪幕布扫入盖满 → 换页 → 同方向扫出，约 0.9s |
| `flash` | 墨闪刷新 | 整屏闪黑，切页在黑幕中完成 |

- `store/useSettingsStore.ts` 的 `version` 当前为 **17**：`<16` 迁移为 `wipe`，`<17` 再把旧默认 `wipe` 改回 `none`。改持久化结构必须递增 version 并写迁移，不能原地改旧迁移。
- 修改选项文案时同步 `constants/inkTheme.ts`、`app/settings/appearance.tsx`、`README.md`。

### 3.5 其它约定

- 评论区为**只读**：`app/comments/[id].tsx`、`app/comments/replies/[id].tsx` 隐藏了写评论栏与回复按钮，不要恢复输入框。
- 震动反馈默认关闭；字体 `InkSerif` / `InkSerifBold` 运行时从 base64 解到缓存再 `expo-font.loadAsync`（底包没有字体资源命名空间，不要改用 `require('../assets/fonts/...')`）。
- 推荐流「本地 Feed 去重」开关在 `我的 → 过滤与推荐`，对应 `store` 里的 `localDedupEnabled`；曝光写入依赖 `InkPager.onPageChange`，不要改回 `FlashList` 可见性回调。

---

## 4. Yota EPD 硬件幕布翻页链路（最容易踩坑）

### 4.1 时序（先到新页，再播动画）

```
JS  useInkPageTurn.begin(from, to, dir, apply, { anim? })  [mode === 'wipe']
 │  ① runWipe(anim, apply)：先 apply() 切页（或内容已切好时 apply 为空，如 playTurn）
 │       anim = options.anim ?? (dir === 1 ? 'hr' : 'hl')；hc = 两侧向中间合拢
 │  ② 等 EPD_RENDER_SETTLE_MS (150ms)：让 React 把新页真正画上屏幕
 │  ③ 写命令文件 cacheDir/epd_turn_cmd，内容 '<anim>:<ts>:<seq>'（hr / hl / hc）
 │  ④ 再等 EPD_NATIVE_AUTO_RESET_MS (90ms) → 写 'reset:<ts>:<seq>'（兜底复位）
 │  ⑤ 等 EPD_TURN_TOTAL_MS (520ms，从 arm 起算) → epdArmed = false、解锁翻页
 ▼
原生 EpdTurnWatcher（守护线程，MainActivity.onCreate 启动，10ms 轮询）
 │  读 cache/epd_turn_cmd，去重（sLastRaw），只认前缀 reset / hr / hl / hc
 │  → runOnUiThread(EpdCmd) → EpdTurn.handle(activity, cmd)
 ▼
EpdTurn.handle（反射，不依赖 <uses-library>）
 ├─ DexClassLoader('/system/priv-app/YotaDevicesSDK/YotaDevicesSDK.apk', cacheDir /* 不能传 null */)
 │    加载 com.yotadevices.sdk.Epd / Epd$Animation / EpdUpdateParams
 ├─ arm:  hr → Animation.getAnimationHorizontalRight(activity)
 │        hl → Animation.getAnimationHorizontalLeft(activity)
 │        hc → Animation.getAnimationHorizontalClose(activity)
 │        params = Epd.getEpdUpdateParams(decorView)
 │        params.setUpdateType(4); params.setDithering(1)
 │        params.setCustomAnimation(frames)
 │        Epd.setEpdUpdateParams(decorView, params)
 │        decorView.invalidate()                    // 在已显示的新页上触发整屏刷新，EPD 按帧播幕布
 │        decorView.postDelayed(EpdCmd(activity,"reset"), 64ms)  // 单次生效：尽快复位参数
 └─ reset: params.setCustomAnimation(null); params.setUpdateType(0); params.setDithering(0)
            Epd.setEpdUpdateParams(decorView, params)
```

动画由 EPD 控制器在**新页的第一次整屏刷新**时播放：竖帘从所点一侧推进 → 帘后是新页的黑底白字负片 → 整屏反色清屏 → 第二道竖帘翻回白底黑字；`hc` 则是左右两侧同时向中间合拢切入负片。页面内容不跟帘子移动。

- **为什么要「先切页再挂参」**：早期「先挂参 → 等 70ms → apply()」会被 tap 本身或随后的重绘提前消费参数，出现旧页先黑屏 / 闪负片、再硬切新页；现在新页先渲染 150ms，再 `invalidate()` 播幕布，观感是新页已经出现、随即播放翻页动画。
- **为什么复位要快（原生 64ms + JS 90ms 兜底）**：参数还挂着的窗口里，任何额外重绘（图片解码、页码、相邻回答预取）都会再播一遍负片；`invalidate()` 的刷新在下一两帧（约 16–32ms）就提交给 EPD 控制器，64ms 足够它消费这一帧，又不会把窗口拉长到让后续重绘命中。`EPD_TURN_TOTAL_MS=520ms` 只负责锁住新的翻页。
- **单次锁**：`busyRef` 在整个 520ms 内忽略新翻页；`tokenRef` 在 `cancel()` / 卸载 / 模式切换时作废悬而未决的 150ms 定时器。卸载时若已 `epdArmed` 要补发 `reset`。

### 4.2 为什么用命令文件而不是深链

早期用 `Linking.openURL('zhihu--://epd-turn?anim=hr')` + `onNewIntent` 拦截，结果深链会触发一次 Activity resume 重绘，把刚挂上的动画参数提前消费掉（旧页闪负片、新页没动画）。改成写缓存文件后完全不经过 Activity 生命周期，挂参时机可控。`MainActivity.smali` 里的 `onNewIntent` 是遗留路径，可以不用。

### 4.3 踩过的坑（改原生注入前必读）

1. **不要加 `<uses-library android:name="com.yotadevices.sdk" android:required="false"/>`**：Yota 框架会按 SDK 应用改变窗口布局度量，界面被压成 480×853（720×1280 的 2/3），右侧和底部被裁。必须用 `DexClassLoader` 动态加载。
2. **`DexClassLoader` 的 optimizedDirectory 在 API 25 不能传 `null`**（NPE），传 `context.getCacheDir().getAbsolutePath()`。
3. **`MainActivity` 不能有第二个 `onCreate`**：synthetic 追加同名方法会导致 dex 校验失败（`Direct/virtual method ... not in expected list`），ART 直接拒绝加载整个 dex，表现是「应用点不开」。只在原有 `onCreate` 的 `invoke-super` 之后插入一行 `invoke-static {p0}, ...EpdTurn;->startWatcher(Landroid/app/Activity;)V`（只用 p0，`.locals 0` 不用改）。
4. **新增 smali 类的构造函数必须写 `.method constructor <init>`**；写成 `.method public <init>` 会被归进 virtual methods，同样 dex 校验失败。`EpdCmd` 做成独立顶层类（`implements Runnable`），不要用内部类。
5. **smali 分支方向极易写反**：`if-eqz v0, :label` 是「v0 == 0 时跳转」，`if-nez` 是「v0 != 0 时跳转」。判断 `File.length()` 用 `cmp-long` 后 `if-lez v1, :sleep_normal`（长度 <= 0 才跳过读取）。2026-12-26 就踩过：`hl` 解析写成 `if-nez v3, :try_hc` 后，内容为 `hl:…` 时 v3=1 被跳去试 `hc`、`hc` 不匹配又 `if-eqz` 去 sleep，导致 `hl` 被静默丢弃、退回上一个回答没有动画。串联判断应写 `if-eqz v3, :next_try`，匹配时落到 `goto :parsed`。改完逐个命令（`reset/hr/hl/hc`）核对分支走向，并用 `logcat -s EpdTurn` 验证 `hr` / `hl` / `hc` 的 `armed … frames=60` 都出现过。
6. **reset 要把 updateType / dithering 还原为 0、customAnimation 置 null**，否则后续普通刷新也会套用动画参数；arm 后要 `decorView.invalidate()` 才会立即触发带动画的整屏刷新，并 `postDelayed` 约 64ms 自动 reset，防止一次切换播两遍负片。
7. 反射调用失败会被 `catch Throwable` 吞掉只打一条 `EpdTurn` 日志（`fail: ...`），真机验证时用 `adb logcat -s EpdTurn` 看 `armed hr/hl/hc frames=…` / `reset ok`。
8. **改 `apply_epdturn.py` 的合并逻辑时，只能丢弃 `META-INF/MANIFEST.MF` 与顶层 `*.SF/*.RSA/*.DSA/*.EC`**；不能像早先那样 `startswith("META-INF/")` 整目录跳过，否则丢掉 `META-INF/services/…` 与 `*.version`，启动会崩 `Module with the Main dispatcher is missing`（kotlinx-coroutines-android 的 ServiceLoader 找不到 `Dispatchers.Main`）。

### 4.4 重建原生补丁

```bash
# 以带最新 bundle 的 volkeys 版为底包，重新注入 EPD 补丁
python native/epdturn/apply_epdturn.py \
  --base-apk <volkeys 或官方底包>.apk \
  --bundle build/index.android.bundle \
  --apktool-jar <apktool_2.9.3.jar> \
  --signer-jar <uber-apk-signer-1.3.0.jar> \
  --out-name zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk
```

- 本机只有 32 位 Java 8，apktool 用 `-Xmx1200m`（脚本已写死，再大起不来）。
- 签名始终用旧 debug 证书（证书 SHA-256 `1e08a903…`），与 Releases 里历史包一致，用户才能覆盖安装保留登录。`~/.android/debug.keystore` 可能已被重建，**不要用它**：脚本通过 `--ks-debug <旧 debug.keystore 路径>` 显式传给 uber-apk-signer（历史路径 `C:\Users\Administrator\WorkBuddy\2026-12-21-18-00-22\tmp_sign\debug.keystore`，不入库）。
- 音量键补丁重建方式同理：`native/volkeys/apply_volkeys.py`（用法见文件头注释）。

---

## 5. 构建与出包（Windows、无 Android SDK）

完整步骤与示例见 [`EINK_EDITION.md`](./EINK_EDITION.md) §4，以下是 AI 需要记住的要点：

```bash
# 1) 导出 Hermes 字节码 bundle（每次改 JS 必做）
EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true SENTRY_NO_UPLOAD=1 CI=1 \
npx expo export:embed --platform android --dev false --bytecode \
  --entry-file node_modules/expo-router/entry.js \
  --bundle-output build/index.android.bundle \
  --assets-dest build/assets

# 2) 仅换 bundle 的话：用 zipfile 按条目重建 APK（7z u 在本机会失败），再签名
```

- **底包**：v0.6.1 官方 arm64-v8a 预览 APK（或已含原生注入的上一版权威产物）。底包、`build/`、`node_modules/`、keystore 都不入库。
- **合并原则**：只替换 `AndroidManifest.xml`、`classes*.dex`、`assets/index.android.bundle`，其余条目（资源、原生库、`META-INF/services` 等）保持底包原样；只丢弃旧签名条目（`META-INF/MANIFEST.MF`、顶层 `*.SF/*.RSA/*.DSA/*.EC`）后重签，不要整目录丢弃 `META-INF/`。
- **APK 命名**：`zhihu-minus-minus-v0.6.1-<特性>-arm64-v8a.apk`；发布用 git tag / Release tag 如 `v0.6.1-hwwipe`（历史 tag `v0.6.1-eink` 保留不动）。
- **发布**：创建 Release、上传 APK，并在 Release 说明里写 SHA-256 与「不含登录信息」声明。
- **不要**提交 `android/`、`ios/`、`.expo/`、`build/`（已在 `.gitignore`）。

---

## 6. 验证清单

提交前：

```bash
npx tsc --noEmit          # 必须 0 错
npm run lint              # biome 只读检查；改动文件不要新增 error
npm test                  # 富文本 / 主题 / 个人资料等单测
```

动了原生注入或翻页逻辑时，必须真机验证（`adb devices` 查设备）：

```bash
adb install -r out/<apk>
adb shell am force-stop com.huamu013.ZhihuMinusMinus
adb shell monkey -p com.huamu013.ZhihuMinusMinus 1
adb logcat -d -s EpdTurn AndroidRuntime | tail -20
```

- 冷启动后进程存活、无 `FATAL EXCEPTION`；
- 选「左右翻页」后翻页日志出现 `hr:<ts>:<seq>` / `armed hr frames=<N>` / `reset ok`；切到下一个回答出现 `hr`，退回上一个回答出现 `hl`，退出正文回列表出现 `hc`；每次切换只出现一次 `armed …`，约 65–90ms 后 `reset ok`；
- 热榜卡片中键进入内嵌整屏正文（底部页码 `1 / N`，可点右侧翻页），失败才回退问题详情；
- 硬件负片幕布由 EPD 控制器直接播放，不经过 Android 帧缓冲，`screencap` / `screenrecord` 拍不到负片帧，只能靠日志单次 `armed` + 真机目视确认；
- 界面铺满 720×1280（没有缩到左上角）；
- 左侧点按三档规则、音量键、翻页后页面内容正确（可 `adb shell screencap` 看 EPD）。
- 未做真机验证的内容要在交付说明里写清楚「未验证」。

---

## 7. 安全与隐私红线

- Cookie、`z_c0`、`d_c0`、`_xsrf`、`x-zsec` 系列请求头、完整 Axios config、账号手机号、GitHub token、keystore 口令都视为敏感信息：**不得**写进代码、日志、Toast、测试 fixture、截图、提交信息或文档。
- 登录态只存在于设备本机应用沙箱（`auth-storage.json` / SecureStore），仓库与 APK 里不得夹带任何人的登录数据。
- 真机抓取正文做 fixture 前必须脱敏。
- 发布 APK 不得带 `android:debuggable="true"`；构建产物里不要留调试用 `console.log` 打印请求头。
- git 推送用本机凭据助手（GitHub CLI），不要把 token 拼进 remote URL 或脚本。

---

## 8. 文档分工

| 文件 | 读者 | 内容 |
| --- | --- | --- |
| `README.md` | 普通用户 | 这是什么、下哪个包、怎么装、怎么点、常见问题 |
| `EINK_EDITION.md` | 开发者 | 每一版改了什么、交互表、原生注入原理、构建与产物哈希 |
| `AGENTS.md`（本文件） | AI 编码助手 | 项目地图、行为规格、坑位、构建/验证/隐私红线 |
| `BUILD_WINDOWS.md` | 开发者 | 带 Android SDK 的常规构建方式（上游保留） |

修改代码后同步更新相关文档；改了用户可见行为必须更新 `README.md` 与 `EINK_EDITION.md`。
