# charlesqin7's jinsb Source

一个 [jinsb](https://github.com/34306/jinsb) 的 JS 插件源，包含两个独立插件：

| 插件 | 版本 | 功能 |
|---|---|---|
| **VPNIndicator** | 1.1.1 | VPN 开启时，把 4G/5G 网络类型标识和 Wi-Fi 图标变成绿色；断开后恢复原色 |
| **2nd Plus** | 1.0.0 | 内置 2nd 的独立脚本版：状态栏时钟下方显示时间 + 日期，支持中文星期和农历 |

<img src="source/tweaks/VPNIndicator/icon.png" width="96" alt="VPNIndicator"> <img src="source/tweaks/SecondPlus/icon.png" width="96" alt="2nd Plus">

## 源地址

在 jinsb 的 **Sources** 里添加：

```
https://charlesqin7.github.io/jinsb-vpnindicator
```

刷新源后会同时看到 **VPNIndicator** 和 **2nd Plus** 两个插件。它们互相独立，可以只装其中一个。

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
- 设置改动立即生效。

### 安装

1. jinsb → **Tweaks**：关闭内置的 **2nd**，以及其它来源的 **2nd Clock Fix** 插件，避免两个插件同时改时钟。
2. jinsb → **Sources**：刷新源，安装 **2nd Plus**。
3. 回到 **Tweaks**，打开 **2nd Plus**。
4. 内置 2nd 的开关只决定“下次 Inject 启动哪些插件”。因此请**完全关闭 jinsb 再重新打开并 Inject**，让内置 2nd 不再运行，同时加载 2nd Plus。

启动后状态栏时钟下方会显示：

```
11:09
12/31 星期四 冬月廿三
```

（上面只是 2026-12-31 的示例；农历日期由系统 `NSCalendarIdentifierChinese` 计算。）

### 设置

| 设置 | 默认值 | 说明 |
|---|---|---|
| Time format | `HH:mm` | Unicode 时间模式，如 `HH:mm`、`h:mm a`、`HH:mm:ss` |
| Date format | `M/d {weekday} {lunarShort}` | Unicode 日期模式 + 中文/农历标记 |
| Time size | 15 | 时间字号，8–24 |
| Date size | 8 | 日期字号，5–16 |
| Time weight | Semibold | 时间字重：Regular / Medium / Semibold / Bold |

日期行宽有限，格式太长可能会挤到旁边的内容；可以缩短格式或调小 `Date size`。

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

示例：

| 日期格式 | 2026-12-31 的结果 |
|---|---|
| `M/d {weekday} {lunarShort}` | 12/31 星期四 冬月廿三 |
| `{lunar} {weekday}` | 丙午年冬月廿三 星期四 |
| `EEEE M月d日` | 星期四 12月31日 |
| `M月d日 {lunarDay}` | 12月31日 廿三 |

农历说明：

- 使用系统的 Chinese calendar（`NSCalendarIdentifierChinese`），按本地时区计算；
- 农历年用六十甲子显示（甲子、乙丑……）；
- 农历月显示为 正月、二月……十月、冬月、腊月，闰月前加“闰”；
- 农历日显示为 初一……初十、十一……十九、二十、廿一……廿九、三十；
- 例如 2025-07-25 的 `{lunar}` 为“乙巳年闰六月初一”。

### 工作原理

- 移植自内置 2nd 的 `STUIStatusBarStringView` hook：识别系统写入的时钟文字，改成两行 attributed string；每秒检查时间/日期变化并刷新已跟踪的时钟视图。
- 日期/时间字符串在 jinsb app 内用本地 `NSDateFormatter` 生成；农历用本地 `NSCalendar`（identifier `chinese`）计算；最后在 SpringBoard 侧创建 `NSMutableAttributedString` 并设置给状态栏标签。
- 中文星期和农历标记在 NSDateFormatter 格式化前先替换成占位符，格式化后再填回，所以不会和 Unicode 模式里的字母冲突。
- 关闭插件时会还原之前修改的 `numberOfLines` 和 `textAlignment`，后续系统刷新时钟文字后恢复原样。

注意：内置 2nd 和本插件不能同时运行；本插件只负责时钟文字，不修改系统时间或日期设置。

---

## 要求

- jinsb（iOS 27.0–27.2.1）。
- 两个插件都是纯 jinsb JS 脚本，不是传统 Cydia / Sileo deb，也无需重新编译 jinsb。
- 使用 SpringBoard / SystemStatusUI / UIKit 的私有类；不同 iOS 版本如果改了类名或实现，需要根据 jinsb 日志调整。

## 目录

```
source/                         jinsb 源工程
  source.json
  icon.png
  tweaks/VPNIndicator/          VPN 状态栏着色插件
  tweaks/SecondPlus/            2nd Plus 时钟 + 日期 + 农历插件
docs/                           make_source.py 生成的静态源，GitHub Pages 从这里发布
  repo.json
  packages/
  icons/
tests/tweak.test.mjs            VPNIndicator 的 Node 模拟测试
tests/secondplus.test.mjs       2nd Plus 的 Node 模拟测试
```

`docs/` 由 jinsb 自带的 `tools/make_source.py` 生成，不要直接手改。

## 开发

```sh
node tests/tweak.test.mjs
node tests/secondplus.test.mjs
python3 /path/to/jinsb/tools/make_source.py source -o docs
```

测试只模拟了 jinsb 的脚本运行时以及用到的 Foundation/UIKit 接口，覆盖 hook 返回值语义、中文星期/农历标记替换、失败回退、设置修改与开关切换；它们不能替代 iOS 27 真机验证。

## 排错

jinsb 日志里：

- VPNIndicator 搜索 `VPNIndicator` / `VPN state` / `VPN connected`。
- 2nd Plus 搜索 `2nd Plus`，启动时正常会有一行：

```
2nd Plus: ready | dateFormat=M/d {weekday} {lunarShort}
```

如果看到 `2nd Plus: clock view not found yet`，或时钟出现两套文字，检查是否还在运行内置 2nd 或其他 2nd Clock Fix 插件。若 GitHub Pages 暂时未就绪，可先用 raw 地址：

```
https://raw.githubusercontent.com/charlesqin7/jinsb-vpnindicator/main/docs
```

## License

[MIT](LICENSE)

2nd Plus 是基于 [34306/jinsb](https://github.com/34306/jinsb) 中 `tweak_sources/2nd` 的思路和逻辑做的独立 JavaScript 移植。

---

**English:** A jinsb JS tweak source with two standalone plugins:

- **VPNIndicator** — turns the 4G/5G network type label and the Wi-Fi icon green while a VPN is connected, leaving cellular signal bars untouched.
- **2nd Plus** — a standalone script port of the built-in 2nd clock/date tweak with Chinese weekday and lunar-calendar tokens (`{weekday}`, `{lunar}`, `{lunarShort}`, …), plus the usual Unicode date patterns. Disable the built-in 2nd and any other 2nd Clock Fix plugin before enabling it.

Add `https://charlesqin7.github.io/jinsb-vpnindicator` in jinsb's Sources tab. Pure JavaScript; no compiled binary.
