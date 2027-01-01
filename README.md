# charlesqin7's jinsb Source

一个 [jinsb](https://github.com/34306/jinsb) 的 JS 插件源，包含三个独立插件：

| 插件 | 版本 | 功能 |
|---|---|---|
| **VPNIndicator** | 1.1.1 | VPN 开启时，把 4G/5G 网络类型标识和 Wi-Fi 图标变成绿色；断开后恢复原色 |
| **2nd Plus** | 1.3.0 | 内置 2nd 的独立脚本版：状态栏时钟下方显示时间 + 日期，支持中文星期、农历、可配置的网速第三行，以及 GlobalRefresh-PiP 隐藏状态标记 |
| **NetHUD Adaptive** | 1.0.3 | 让内置 NetHUD 顶部一行的文字颜色跟随当前可见状态栏，修复浅色页面上的白字；内置标签被 2nd Plus 隐藏时停止扫描 |

<img src="source/tweaks/VPNIndicator/icon.png" width="96" alt="VPNIndicator"> <img src="source/tweaks/SecondPlus/icon.png" width="96" alt="2nd Plus"> <img src="source/tweaks/NetHUDAdaptive/icon.png" width="96" alt="NetHUD Adaptive">

## 源地址

在 jinsb 的 **Sources** 里添加：

```
https://charlesqin7.github.io/jinsb-vpnindicator
```

刷新源后会同时看到这三个插件。它们互相独立，可以只装需要的。

---

## VPNIndicator

VPN 连接时：

- “4G”/“5G”/“LTE”等网络类型文字变绿；
- Wi-Fi 图标变绿（未点亮的信号条为半透明绿色）；
- 蜂窝信号强度格保持系统原样。

关闭 VPN 或关闭插件后恢复系统原来的颜色。安装后不需要设置。

### 工作原理

- 每 0.5 秒读取一次 VPN 状态：
  - 首选 `SBTelephonyManager` 的 `isUsingVPNConnection`；
  - 回退到 StatusKit 状态栏聚合器里的 VPN entry；
  - 再回退到 `NEVPNManager` 的 `connection.status`（个人 VPN 配置）。
- Wi-Fi 图标：在 `STUIStatusBarSignalView` 基类上 hook `activeColor` / `inactiveColor` getter，并在 hook 里只对 Wi-Fi 视图生效（iOS 27 的 `STUIStatusBarWifiSignalIconView`、旧版 `STUIStatusBarWifiSignalView`，以及 `_UIStatusBarWifiSignalView`）。这样既覆盖 iOS 27 的新 Wi-Fi 图标类，也不会给蜂窝信号格染色。
- 4G/5G 标识：hook `STUIStatusBarStringView` 的 `applyStyleAttributes:`、`setText:`、`setAttributedText:`，网络类型文字出现或重新套用样式时把 `textColor` 设为绿色；关闭时从所在状态栏的 `styleAttributes.textColor` 取回系统原色。
- 状态切换时调用 `_colorsDidChange` 和 `_updateActiveBars` 触发重绘。

### 排错

jinsb 日志里搜索 `VPNIndicator`、`VPN state`、`VPN connected` 或 `hooked`，正常类似：

```
VPNIndicator: detectors telephony statuskit(1) NetworkExtension | signal STUIStatusBarSignalView | text STUIStatusBarStringView
VPN state: off | telephony false statuskit false extension false
VPN connected: 4G/5G and Wi-Fi icons green
```

---

## 2nd Plus

内置 2nd 的独立 JS 脚本版（源码移植自上游 `tweak_sources/2nd/Tweak.x`，不修改内置 2nd）：

- 状态栏时钟下方显示两行：时间 + 日期；
- 日期格式支持 `EEEE` 等 Unicode 模式（日期区域为 `zh_CN`，`EEEE` 即“星期四”）；
- 额外支持中文星期和农历格式标记：`{weekday}`、`{lunar}`、`{lunarShort}` 等；
- 可选网络速度行：读取内置 NetHUD 已算好的速度，并入同一个状态栏标签，默认放在第三行；第三行可只显示上传、只显示下载、两者都显示或都不显示；
- 可选 **GlobalRefresh-PiP** 状态标记：默认只在该 App 的 PiP 正在运行但已隐藏时显示一个 `120Hz`；`Third line` 模式下放在第三行末尾；
- 设置改动立即生效。

### 安装

1. jinsb → **Tweaks**：关闭内置的 **2nd**，以及其它来源的 **2nd Clock Fix** 插件，避免两个插件同时改时钟。要显示网速行，请保持内置 **NetHUD** 开启，布局选 **One line at the top**（普通 iPhone 上 Automatic 即为此布局）。
2. jinsb → **Sources**：刷新源，安装 **2nd Plus**。
3. 回到 **Tweaks**，打开 **2nd Plus**；`Network speed` 默认是 `Third line`，`Third line speeds` 默认是 `Both`，`GlobalRefresh PiP` 默认是 `Hidden only`。如果用网速行，建议关闭 **NetHUD Adaptive**（网速文字已经在状态栏标签里，不再需要它的取色轮询）。如果以前装过临时诊断插件 **PiP Probe**，请把它卸载/关闭，正式功能已并入 2nd Plus。
4. 内置 2nd 的开关只决定“下次 Inject 启动哪些插件”。因此请**完全关闭 jinsb 再重新打开并 Inject**，让内置 2nd 不再运行，同时加载 2nd Plus。

启动后状态栏时钟下方会显示：

```
11:09
12/31 星期四 冬月廿三
↑ 1.2 KB/s  ↓ 3.4 MB/s  120Hz
```

（上面只是 2026-12-31 的示例；农历日期由系统 `NSCalendarIdentifierChinese` 计算，第三行的速度来自内置 NetHUD，`120Hz` 只在 GlobalRefresh-PiP 的悬浮窗处于“运行中-已隐藏”时出现。）

### 设置

| 设置 | 默认值 | 说明 |
|---|---|---|
| Time format | `HH:mm` | Unicode 时间模式，如 `HH:mm`、`h:mm a`、`HH:mm:ss` |
| Date format | `M/d {weekday} {lunarShort}` | Unicode 日期模式 + 中文/农历/网速标记 |
| Time size | 15 | 时间字号，8–24 |
| Date size | 8 | 日期和网速行的字号，5–16 |
| Time weight | Semibold | 时间字重：Regular / Medium / Semibold / Bold |
| Network speed | Third line | Off / Third line（日期下方第三行）/ Date line（追加到日期行） |
| Third line speeds | Both | `Third line` 模式下第三行显示哪些网速：Both（上传+下载）/ Upload only / Download only / None |
| GlobalRefresh PiP | Hidden only | Off / Hidden only（只在 PiP 已隐藏时显示）/ Always（PiP 活跃就显示） |

日期行和网速行的宽度有限，格式太长或加上 `120Hz` 后可能会挤到旁边的内容；可以缩短格式或调小 `Date size`。

### 日期格式

`Date format` 里可以直接写 Unicode 日期模式，例如 `yyyy/M/d`、`M月d日`、`EEEE`、`EEE`、`MM`、`dd` 等。日期格式化使用 `zh_CN` locale，所以 `EEEE` 输出“星期四”，`EEE` 输出“周四”。

另外支持以下标记：

| 标记 | 示例 |
|---|---|
| `{weekday}` | 星期四 |
| `{weekdayShort}` | 周四 |
| `{lunar}` | 丙午年冬月廿三 |
| `{lunarYear}` | 丙午年 |
| `{lunarMonth}` | 冬月（闰月显示为“闰六月”等） |
| `{lunarDay}` | 廿三 |
| `{lunarShort}` | 冬月廿三 |
| `{netUp}` | ↑ 1.25 KB/s（需要 Network speed 不是 Off，且内置 NetHUD 可用） |
| `{netDown}` | ↓ 3.40 MB/s |
| `{netSpeed}` | ↑ 1.25 KB/s  ↓ 3.40 MB/s |

示例：

| 日期格式 | 2026-12-31 的结果 |
|---|---|
| `M/d {weekday} {lunarShort}` | 12/31 星期四 冬月廿三 |
| `{lunar} {weekday}` | 丙午年冬月廿三 星期四 |
| `EEEE M月d日` | 星期四 12月31日 |
| `M月d日 {lunarDay}` | 12月31日 廿三 |
| `M/d {netSpeed}` | 12/31 ↑ 1.25 KB/s  ↓ 3.40 MB/s |

农历说明：

- 使用系统的 Chinese calendar（`NSCalendarIdentifierChinese`），按本地时区计算；
- 农历年用六十甲子显示（甲子、乙丑……）；
- 农历月显示为 正月、二月……十月、冬月、腊月，闰月前加“闰”；
- 农历日显示为 初一……初十、十一……十九、二十、廿一……廿九、三十；
- 例如 2025-07-25 的 `{lunar}` 为“乙巳年闰六月初一”。

### 网络速度行

普通 iPhone 状态栏没有独立的网速文字槽位，而 JS 插件不能调用 C 函数 `getifaddrs`。所以网速行仍由**内置 NetHUD**测速，2nd Plus 只读取它的速度文字并显示到自己的状态栏时钟标签里。

`Network speed` 三个选项：

- `Off`：不显示网速，内置 NetHUD 顶部悬浮行保持原样。
- `Third line`（默认）：在日期下方增加第三行，内容由 `Third line speeds` 决定，默认是 `↑ 1.25 KB/s  ↓ 3.40 MB/s`。字体与 `Date size` 相同，`numberOfLines` 从 2 改成 3。第三行会增加高度；如果灵动岛或状态栏把第三行裁切，请改用 `Date line`。
- `Date line`：把 `↑ 1.25 KB/s  ↓ 3.40 MB/s` 追加到日期行。如果 `Date format` 里有 `{netSpeed}`、`{netUp}` 或 `{netDown}`，则只使用这些标记的位置，不再自动追加。

启用任意网速选项后：

- 内置 NetHUD 必须保持开启，并使用“一条线在顶部”的普通 iPhone 布局（`Automatic` 即可）；内置 NetHUD 会继续在后台测速；
- 2nd Plus 会找到并隐藏内置 NetHUD 的悬浮 `UILabel`，把其中 `↑ … B/s  ↓ … B/s` 的文字写进状态栏时钟标签；
- 把 `Network speed` 改回 `Off`、关闭 2nd Plus，或 jinsb 退出时，会恢复内置 NetHUD 的悬浮行；
- 网速文字现在是状态栏标签的一部分，颜色和显隐由系统状态栏一起管理，因此不需要 NetHUD Adaptive 再取色。

`Third line` 和 `Date line` 两种模式都可以在 `Date format` 中使用 `{netUp}`、`{netDown}`、`{netSpeed}`；如果已经用了网速行，通常不必再在日期格式里重复这些标记。

`Third line speeds` 只在 `Network speed = Third line` 时生效，不会改变 `Date line` 模式：

- `Both`（默认）：上行和下载都显示，例如 `↑ 1.2 KB/s  ↓ 3.4 MB/s`；
- `Upload only`：只显示上行，例如 `↑ 1.2 KB/s`；
- `Download only`：只显示下载，例如 `↓ 3.4 MB/s`；
- `None`：第三行不显示网速。如果此时 `GlobalRefresh PiP` 的 `120Hz` 也没有显示，状态栏就会回到两行。

`120Hz` 是否显示仍由 `GlobalRefresh PiP` 控制（`Off` / `Hidden only` / `Always`）。因此七种搭配都可以实现：

- 只显示上传或只显示下载：把 `Third line speeds` 设为 `Upload only` / `Download only`，把 `GlobalRefresh PiP` 设为 `Off`；
- 只显示 `120Hz`：把 `Third line speeds` 设为 `None`，保持 `Network speed = Third line`，并按需要设置 `GlobalRefresh PiP`；
- 上传 + `120Hz`：`Third line speeds = Upload only`，`GlobalRefresh PiP` 非 `Off`；
- 下载 + `120Hz`：`Third line speeds = Download only`，`GlobalRefresh PiP` 非 `Off`；
- 上传 + 下载 + `120Hz`：`Third line speeds = Both`，`GlobalRefresh PiP` 非 `Off`；
- 不上传也不下载、不显示 `120Hz`：`Third line speeds = None` 且 `GlobalRefresh PiP = Off`。

只要 `Network speed` 不是 `Off`，即使 `Third line speeds = None`，内置 NetHUD 仍会继续测速，其顶部悬浮行也会继续被隐藏。这样第三行可以只保留 `120Hz`，不会突然恢复 NetHUD 的悬浮行。不使用网速时，可以把内置 NetHUD 关闭。

### GlobalRefresh-PiP 指示

给 **GlobalRefresh-PiP**（[Yoroin/GlobalRefresh-PiP](https://github.com/Yoroin/GlobalRefresh-PiP)）做一个状态栏小标记。它不会修改 GlobalRefresh App，也不读取 App 的私有存储；数据来自 SpringBoard 自己的 PiP 窗口：

- 只识别 `com.yoroin.globalrefresh`（源码/自签版）和 `com.yoroin.globalrefresh.store`（App Store 版）的 PiP；
- 通过 `SBPictureInPictureWindow` 的容器 `bundleIdentifier` 匹配 App，再读取 `PGPictureInPictureViewController` 的内容视图高度；
- iOS 27.0.1 实测：运行中可见时高度约 55.67pt；隐藏时高度为 0，`SBPictureInPictureWindow` 也变为 hidden；
- 隐藏判定使用内容高度 ≤ 0.2pt（2nd Plus 自己的阈值，不是 KVC 探测），`bundleIdentifier` 和各属性都先用 `respondsToSelector:` 检查，不调用 `valueForKey:`。

`GlobalRefresh PiP` 三个选项：

- `Off`：关闭检测，不显示 `120Hz` 标记。
- `Hidden only`（默认）：只在 GlobalRefresh 的 PiP 正在运行、但内容已隐藏时显示 `120Hz`；悬浮窗正常可见时不显示。
- `Always`：只要 GlobalRefresh 的 PiP 正在运行就显示。

标记的显示位置：

- `Network speed = Third line` 时，`120Hz` 位于第三行末尾，并与所选的上传/下载网速搭配，例如 `↑ 1.2 KB/s  120Hz`、`↓ 3.4 MB/s  120Hz` 或 `↑ 1.2 KB/s  ↓ 3.4 MB/s  120Hz`；如果 `Third line speeds = None`，第三行只显示 `120Hz`；
- `Network speed = Date line` 或 `Off` 时，`120Hz` 仍追加在日期行末尾；
- 当所选网速暂时没有数据且 `120Hz` 未显示时，不会留下空的第三行；
- 不新增第四行，不新建标签，不自定义颜色；它使用 2nd Plus 现有状态栏标签的字体和颜色。

其他 App 的 PiP 不会触发这个标记。GlobalRefresh 的 PiP 关闭后，窗口消失，标记也会消失。支持状态变化的日志为 `2nd Plus: GlobalRefresh PiP hidden`、`visible` 或 `stopped`。

如果之前安装过诊断插件 **PiP Probe**，升级后请把它关闭或卸载；它的数据只用于验证本条实现，现在正式检测已经并入 2nd Plus。

### 工作原理

- 移植自内置 2nd 的 `STUIStatusBarStringView` hook：识别系统写入的时钟文字，改成两行或三行 attributed string；每秒检查时间/日期/网速/PiP 状态变化并刷新已跟踪的时钟视图。
- 日期/时间字符串在 jinsb app 内用本地 `NSDateFormatter` 生成；农历用本地 `NSCalendar`（identifier `chinese`）计算；最后在 SpringBoard 侧创建 `NSMutableAttributedString` 并设置给状态栏标签。
- 中文星期和农历标记在 NSDateFormatter 格式化前先替换成占位符，格式化后再填回，所以不会和 Unicode 模式里的字母冲突。
- 系统套用状态栏样式时会传入 `textColor`；2nd Plus 只取这个颜色并重建自己的字串，跳过系统对整段文字统一加大的字体，这样三行文字会随浅色/深色页面更新颜色而不会改变字号。
- 网速数据来自查找内置 NetHUD 的经典悬浮 `UILabel`（窗口层级 100000000）：启动后前几秒每秒查找，之后每 5 秒查找一次，30 秒仍找不到就停止并写一条日志，避免内置 NetHUD 关闭时一直扫描窗口。找到后每秒读取它的文字，并隐藏该悬浮标签。
- PiP 状态每 1 秒检查一次：枚举 `SBPictureInPictureWindow`，读取负责的 `bundleIdentifier` 和 PiP 内容视图高度；只对上述两个 bundle ID 生效。没有额外 hook、没有独立窗口，也没有 KVC；所有远程调用都先经过 `respondsToSelector:` 检查。
- 关闭插件时会还原之前修改的 `numberOfLines` 和 `textAlignment`，并恢复内置 NetHUD 悬浮标签。

注意：内置 2nd 和本插件不能同时运行；本插件只负责时钟文字，不修改系统时间或日期设置。

---

## NetHUD Adaptive

修复 jinsb 内置 NetHUD“一条线在屏幕顶部”布局的文字颜色问题：浅色页面上 NetHUD 仍然显示白字、深色页面上颜色不跟着切换时使用。

这是**内置 NetHUD 的配套颜色修正插件**，不替代 NetHUD 的测速和绘图。测速依赖原生代码里的 `getifaddrs`，jinsb 的 JS 脚本运行时只提供 `cls` / 消息调用，不能直接调用这个 C 函数，所以内置 NetHUD 要继续开启。

如果已经在 2nd Plus 里使用 `Network speed`（第三行或日期行），建议关闭本插件：速度文字已经写进状态栏标签，颜色由系统状态栏一起管理，不需要这里的取色和轮询。本插件检测到内置 NetHUD 悬浮标签被隐藏时也会自动跳过取色扫描。

### 安装与使用

1. 确认 jinsb 内置 **NetHUD** 已打开，布局为 **One line at the top**（普通 iPhone 上选 Automatic 就是这个布局）。
2. jinsb → **Sources**：刷新源，安装 **NetHUD Adaptive**。
3. 回到 **Tweaks**，打开 **NetHUD Adaptive**。
4. 完全关闭 jinsb 再重新打开并 Inject，让新脚本加载。

不需要关闭内置 NetHUD。本插件只改那一行文字的颜色，不改变速度数值、位置、字号或布局。iPhone Duo 的“Beside the bell”布局不适用，本插件只在普通 iPhone / iPad 上显示。

### 设置

| 设置 | 默认值 | 说明 |
|---|---|---|
| Text colour | Auto | Auto 跟随当前可见状态栏的文字颜色；White / Black 强制固定颜色 |

### 原理

旧实现从“最后更新的 `STUIStatusBarStringView`”取颜色。应用页出现时，主屏那条状态栏仍然存在，并且可能后套用白色样式，NetHUD 就会在浅色页面上拿到白色。锁屏可能没有可供取色的标签，也会不更新。

本插件：

- 在当前屏幕中间、可见且窗口层级最高的 `STUIStatusBar` 上读取 `styleAttributes.textColor`；
- hook `STUIStatusBar` 的 `setStyleAttributes:` 与 `STUIStatusBarStringView` 的 `applyStyleAttributes:`，样式变化时修正；
- 每秒再核对一次作为兜底；
- 通过 `↑ … B/s ↓ … B/s` 文本在高层级窗口里找到内置 NetHUD 的标签，再用 `setTextColor:` 上色。

2nd Plus 的日期标签本身就在状态栏里，系统套用样式时会在同一个回调中立即更新；NetHUD 的文字在独立窗口里，必须先判断“当前哪个状态栏可见”，所以需要额外的定时检查。1.0.1 曾加入 0.1 秒级快速复核和全局 `UIWindow` hook，但 jinsb 的跨进程调用开销较大，高频检查会让 SpringBoard 感觉卡顿；1.0.2 撤掉了这两项，回到 1.0.0 的轻量方案（样式 hook + 每秒一次兜底）。

相关上游修复讨论见 [34306/jinsb PR #55](https://github.com/34306/jinsb/pull/55)。

### 排错

日志里搜索 `NetHUD Adaptive`，正常会看到：

```
NetHUD Adaptive: ready | colour=Auto | keep the built-in NetHUD on and in its one-line form
NetHUD Adaptive: hooks style-bar+string | colour=Auto
NetHUD Adaptive: found the built-in NetHUD readout
NetHUD Adaptive: following the visible status bar
```

如果没有 `found the built-in NetHUD readout`，检查内置 NetHUD 是否打开、是否设置为“一条线在顶部”，或者强制选 White / Black 测试。如果只有 `no style hook yet; the timer will keep checking`，自动模式会退回到每秒检查一次。

---

## 要求

- jinsb（iOS 27.0–27.2.1）。
- 所有插件都是纯 jinsb JS 脚本，不是传统 Cydia / Sileo deb，也无需重新编译 jinsb；NetHUD Adaptive 和 2nd Plus 的网速行都需要保留内置 NetHUD 运行。2nd Plus 的 GlobalRefresh PiP 指示需要 GlobalRefresh-PiP 的 PiP 正在运行。
- 使用 SpringBoard / SystemStatusUI / UIKit 的私有类；不同 iOS 版本如果改了类名或实现，需要根据 jinsb 日志调整。

## 目录

```
source/                         jinsb 源工程
  source.json
  icon.png
  tweaks/VPNIndicator/          VPN 状态栏着色插件
  tweaks/SecondPlus/            2nd Plus 时钟 + 日期 + 农历 / 可选网速行与 GlobalRefresh-PiP 指示
  tweaks/NetHUDAdaptive/        NetHUD 颜色自适应插件
docs/                           make_source.py 生成的静态源，GitHub Pages 从这里发布
  repo.json
  packages/
  icons/
tests/tweak.test.mjs            VPNIndicator 的 Node 模拟测试
tests/secondplus.test.mjs       2nd Plus 的 Node 模拟测试
tests/nethudadaptive.test.mjs   NetHUD Adaptive 的 Node 模拟测试
```

`docs/` 由 jinsb 自带的 `tools/make_source.py` 生成，不要直接手改。

## 开发

```sh
node tests/tweak.test.mjs
node tests/secondplus.test.mjs
node tests/nethudadaptive.test.mjs
python3 /path/to/jinsb/tools/make_source.py source -o docs
```

测试只模拟了 jinsb 的脚本运行时以及用到的 Foundation/UIKit 接口，覆盖 hook 返回值语义、中文星期/农历/网速标记替换、网速数据读取与内置 NetHUD 悬浮标签隐藏、第三行/日期行/关闭切换、状态栏选择与颜色切换、GlobalRefresh-PiP 隐藏检测与 bundle 过滤、失败回退、设置修改与开关切换；它们不能替代 iOS 27 真机验证。

## 排错

jinsb 日志里：

- VPNIndicator 搜索 `VPNIndicator` / `VPN state` / `VPN connected`。
- NetHUD Adaptive 搜索 `NetHUD Adaptive`：正常有 `ready`、`found the built-in NetHUD readout` 和 `following the visible status bar`。
- 2nd Plus 搜索 `2nd Plus`，启动时正常会有一行：

```
2nd Plus: ready | dateFormat=M/d {weekday} {lunarShort} | network=Third line
2nd Plus: using the built-in NetHUD as the speed source
2nd Plus: GlobalRefresh PiP hidden
```

如果看到 `2nd Plus: clock view not found yet`，或时钟出现两套文字，检查是否还在运行内置 2nd 或其他 2nd Clock Fix 插件。如果 Network speed 不是 Off 却看不到速度行，检查内置 NetHUD 是否开启、布局是否为“一条线在顶部”；日志里正常应有 `using the built-in NetHUD as the speed source`，找不到时 30 秒后会提示。`GlobalRefresh PiP hidden/visible/stopped` 是 PiP 状态变化日志；没有 `120Hz` 标记时检查 GlobalRefresh PiP 是否真正在运行、设置是否为 Off，以及它是否用了 GlobalRefresh-PiP 的上述两个 bundle ID。若 GitHub Pages 暂时未就绪，可先用 raw 地址：

```
https://raw.githubusercontent.com/charlesqin7/jinsb-vpnindicator/main/docs
```

## License

[MIT](LICENSE)

2nd Plus 是基于 [34306/jinsb](https://github.com/34306/jinsb) 中 `tweak_sources/2nd` 的思路和逻辑做的独立 JavaScript 移植；网速行由内置 NetHUD 提供数据，GlobalRefresh-PiP 指示读取 SpringBoard 的 PiP 窗口。

NetHUD Adaptive 针对 jinsb 内置 `NetHUD` 的颜色来源问题做了独立 JS 配套修正；测速代码仍由内置 NetHUD 提供。

---

**English:** A jinsb JS tweak source with three feature plugins plus a temporary diagnostic probe:

- **VPNIndicator** — turns the 4G/5G network type label and the Wi-Fi icon green while a VPN is connected, leaving cellular signal bars untouched.
- **2nd Plus** — a standalone script port of the built-in 2nd clock/date tweak with Chinese weekday and lunar-calendar tokens (`{weekday}`, `{lunar}`, `{lunarShort}`, …), plus the usual Unicode date patterns, an optional network-speed line (`{netUp}`, `{netDown}`, `{netSpeed}`) sourced from the built-in NetHUD, configurable third-line speeds (upload only, download only, both or none), and an optional GlobalRefresh-PiP `120Hz` marker while that app's PiP is hidden. Keep the built-in NetHUD enabled in its one-line layout when Network speed is on; the 2nd Plus status-bar label is used and NetHUD's floating label is hidden. Disable the built-in 2nd and any other 2nd Clock Fix plugin before enabling it.
- **NetHUD Adaptive** — keeps the built-in NetHUD one-line readout legible by taking its colour from the status bar that is actually visible (light pages get dark text, dark pages get white text), with optional White/Black overrides. Keep the built-in NetHUD enabled in its one-line layout; this is a colour companion, not a speed replacement. Turn it off when using 2nd Plus's Network speed line.

Add `https://charlesqin7.github.io/jinsb-vpnindicator` in jinsb's Sources tab. Pure JavaScript; no compiled binary.
