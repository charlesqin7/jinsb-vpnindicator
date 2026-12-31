# VPNIndicator for jinsb

一个 [jinsb](https://github.com/34306/jinsb) 的 JS 插件源：**VPN 连接时，把状态栏里的 4G/5G 网络类型标识和 Wi-Fi 图标变成绿色；VPN 断开后恢复系统原色。** 蜂窝信号强度格不会变色。

![icon](source/icon.png)

## 源地址

在 jinsb 的 **Sources** 里添加：

```
https://charlesqin7.github.io/jinsb-vpnindicator
```

## 安装

1. 打开 jinsb → **Sources** → 添加上面的地址并刷新。
2. 安装 **VPNIndicator**。
3. 回到 **Tweaks**，确认 VPNIndicator 的开关是打开的。
4. 如果颜色没有马上变化，重新打开 jinsb 并 Inject（或 respring 一次）。

安装后不需要任何设置。打开 VPN 时：

- “4G”/“5G”/“LTE”等网络类型文字变绿；
- Wi-Fi 图标的信号条变绿（未点亮的信号条为半透明绿色）；
- 蜂窝信号强度格保持系统原样。

关闭 VPN 或关闭本插件后恢复系统原来的颜色。

## 要求

- jinsb（iOS 27.0–27.2.1）。本插件是纯 jinsb JS 脚本，不是传统 Cydia / Sileo deb。
- 使用 SpringBoard / SystemStatusUI 的私有类来读取状态和着色；目前以 iOS 26.1 的系统实现为参考，并对 iOS 27 保留了两套状态栏类名与多个 VPN 状态来源作为回退。如果某个系统版本改了类名，需要根据 jinsb 日志调整，欢迎提 issue。

## 工作原理

- 每 0.5 秒读取一次 VPN 状态：
  - 首选 `SBTelephonyManager` 的 `isUsingVPNConnection`；
  - 回退到 StatusKit 状态栏聚合器里的 VPN entry；
  - 再回退到 `NEVPNManager` 的 `connection.status`（个人 VPN 配置）。
- Wi-Fi 图标：在 `STUIStatusBarSignalView` 基类上 hook `activeColor` / `inactiveColor` getter，并在 hook 里只对 Wi-Fi 视图生效（iOS 27 的新 `STUIStatusBarWifiSignalIconView`、旧版 `STUIStatusBarWifiSignalView`，以及更早的 `_UIStatusBarWifiSignalView`）。这样既覆盖 iOS 27 的新 Wi-Fi 图标类，也不会给蜂窝信号格染色：
  - VPN 开启：返回系统绿色 / 35% 透明度的绿色；
  - VPN 关闭或插件被关闭：原样调用系统 getter，颜色由系统自己管理。
- 4G/5G 标识：`STUIStatusBarStringView` 是系统网络类型文字使用的 UILabel 子类。hook 它的 `applyStyleAttributes:`、`setText:`、`setAttributedText:`，在网络类型文字（4G、5G、LTE、3G 等）出现或系统重新套用样式时把 `textColor` 设为绿色；状态切换时直接给所有网络类型标签重新上色，关闭时从所在状态栏的 `styleAttributes.textColor` 取回系统原色。
- Wi-Fi 状态切换时调用 `_colorsDidChange` 和 `_updateActiveBars` 触发重绘。

插件不保存、不覆盖系统设置里的颜色，也不改图标形状。

## 目录

```
source/                         jinsb 源工程
  source.json
  icon.png
  tweaks/VPNIndicator/
    package.json
    tweak.js                    插件本体
    icon.png
docs/                           make_source.py 生成的静态源，GitHub Pages 从这里发布
  repo.json
  packages/
  icons/
tests/tweak.test.mjs            Node 模拟 jinsb 运行时的逻辑测试
```

`docs/` 由 jinsb 自带的 `tools/make_source.py` 生成，不要直接手改。

## 开发

```sh
node tests/tweak.test.mjs
python3 /path/to/jinsb/tools/make_source.py source -o docs
```

`tests/tweak.test.mjs` 只模拟了 jinsb 的 `cls / hook / views / every / onSwitch` 等接口，覆盖 VPN 开关切换、插件开关、系统重新套用状态栏样式、4G→5G 文字变化、NEVPNManager 与 StatusKit 回退、类延迟出现的重试等逻辑；它不能替代 iOS 27 真机验证。

## 排错

打开 jinsb 的日志，搜索 `VPNIndicator`、`VPN state`、`VPN connected` 或 `hooked`。正常情况下应该能看到类似：

```
VPNIndicator: detectors telephony statuskit(1) NetworkExtension | signal STUIStatusBarSignalView | text STUIStatusBarStringView
VPN state: off | telephony false statuskit false extension false
VPN connected: 4G/5G and Wi-Fi icons green
```

如果日志里 `wifi none`、`text none` 或状态一直是 `null`，把日志贴到 issue 里即可。若 GitHub Pages 暂时未就绪，可先用 raw 地址：

```
https://raw.githubusercontent.com/charlesqin7/jinsb-vpnindicator/main/docs
```

## License

[MIT](LICENSE)

---

**English:** A jinsb script tweak source that turns the 4G/5G network type label and the Wi-Fi icon green while a VPN is connected, and restores the original colours when it is disconnected. Cellular signal bars are left untouched. Add `https://charlesqin7.github.io/jinsb-vpnindicator` in jinsb's Sources tab and install **VPNIndicator**. Pure JavaScript; no compiled binary.
