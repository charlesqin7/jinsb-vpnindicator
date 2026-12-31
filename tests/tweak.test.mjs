// Node mock of the small part of jinsb's script runtime that VPNIndicator uses.
// Run: node tests/tweak.test.mjs
// It is not a substitute for testing on an iOS 27 device; it checks the hooking,
// network-type text handling, fallback detectors, repainting and switch-off restore.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "source/tweaks/VPNIndicator/tweak.js"), "utf8");

function color(name, alpha) {
  return {
    name, alpha,
    colorWithAlphaComponent_(a) { return color(name, a); },
  };
}
const WHITE = color("white", 1);
const NORMAL = color("normal", 1);
const DARK = color("dark", 1);
const CLEAR = color("clear", 0);

const SIGNAL_PARENTS = {
  STUIStatusBarSignalView: [],
  STUIStatusBarWifiSignalIconView: ["STUIStatusBarSignalView"],
  STUIStatusBarWifiSignalView: ["STUIStatusBarSignalView"],
  STUIStatusBarCellularSignalView: ["STUIStatusBarSignalView"],
};

function kindOf(kind, name) {
  if (kind === name) return true;
  const parents = SIGNAL_PARENTS[kind] || [];
  return parents.includes(name);
}

function makeSignalView(kind) {
  return {
    kind,
    baseActive: WHITE,
    baseInactive: CLEAR,
    updates: 0, changes: 0, layouts: 0,
    isKindOfClass_(name) { return kindOf(this.kind, name); },
    respondsToSelector_(s) {
      return s === "_colorsDidChange" || s === "_updateActiveBars" || s === "setNeedsLayout";
    },
    _colorsDidChange() { this.changes++; },
    _updateActiveBars() { this.updates++; },
    setNeedsLayout() { this.layouts++; },
  };
}

function makeBar() {
  const bar = {
    name: "statusbar",
    normalColor: NORMAL,
  };
  bar.respondsToSelector_ = (s) => s === "styleAttributes";
  bar.styleAttributes = () => ({ textColor: () => bar.normalColor });
  return bar;
}

function makeStringView(text, bar) {
  return {
    kind: "STUIStatusBarStringView",
    textValue: text,
    textColorValue: bar.normalColor,
    bar,
    text() { return this.textValue; },
    setTextColor_(value) { this.textColorValue = value; },
    textColor() { return this.textColorValue; },
    superview() { return this.bar; },
    respondsToSelector_(s) {
      return s === "text" || s === "textColor" || s === "setTextColor:" ||
        s === "applyStyleAttributes:" || s === "setText:" ||
        s === "setAttributedText:" || s === "superview";
    },
    applyStyleAttributes_(attributes) { this.textColorValue = attributes.textColor(); },
  };
}

function createRuntime(options = {}) {
  const bar = makeBar();
  const wifiView = makeSignalView("STUIStatusBarWifiSignalIconView");
  const legacyWifiView = makeSignalView("STUIStatusBarWifiSignalView");
  const cellularView = makeSignalView("STUIStatusBarCellularSignalView");
  const networkLabel = makeStringView("5G", bar);
  const clockLabel = makeStringView("9:41", bar);
  const state = {
    vpnOn: options.vpnOn ?? false,
    telephony: options.telephony ?? true,
    neStatus: options.neStatus ?? null,
    aggregator: options.aggregator ?? false,
    logs: [],
    hooks: new Map(),
    timers: [],
    switches: [],
    now: 0,
    bar,
    views: [wifiView, legacyWifiView, cellularView, networkLabel, clockLabel],
    wifiView,
    legacyWifiView,
    cellularView,
    networkLabel,
    clockLabel,
  };
  const reg = (cls, sel, fn) => {
    if (!state.hooks.has(cls)) state.hooks.set(cls, new Map());
    state.hooks.get(cls).set(sel, fn);
    return true;
  };
  const classes = {};
  classes.UIColor = {
    respondsToSelector_(s) { return s === "systemGreenColor"; },
    systemGreenColor() { return color("green", 1); },
    colorWithRed_green_blue_alpha_() { return color("green", 1); },
  };
  if (state.telephony) {
    classes.SBTelephonyManager = {
      respondsToSelector_(s) { return s === "sharedTelephonyManager"; },
      sharedTelephonyManager() {
        return {
          respondsToSelector_(s) { return s === "isUsingVPNConnection"; },
          isUsingVPNConnection() { return state.vpnOn; },
        };
      },
      sharedInstance() { throw new Error("no sharedInstance"); },
    };
  }
  if (state.neStatus !== null) {
    classes.NEVPNManager = {
      respondsToSelector_(s) { return s === "sharedManager"; },
      sharedManager() {
        return {
          respondsToSelector_(s) { return s === "connection"; },
          connection() {
            return {
              respondsToSelector_(s) { return s === "status"; },
              status() { return state.neStatus; },
            };
          },
        };
      },
    };
  }
  if (state.aggregator) {
    classes.SBStatusBarStateAggregator = {
      respondsToSelector_(s) { return s === "sharedInstance"; },
      sharedInstance() {
        return {
          respondsToSelector_(s) { return s === "_statusBarData"; },
          _statusBarData() {
            return {
              respondsToSelector_(s) { return s === "vpnEntry"; },
              vpnEntry() {
                return {
                  respondsToSelector_(s) { return s === "isEnabled"; },
                  isEnabled() { return state.vpnOn; },
                };
              },
            };
          },
        };
      },
    };
  }
  if (options.signalClassAvailable ?? true) classes.STUIStatusBarSignalView = {};
  classes.STUIStatusBarWifiSignalIconView = {};
  classes.STUIStatusBarWifiSignalView = {};
  classes.STUIStatusBarCellularSignalView = {};
  if (options.stringClassAvailable ?? true) classes.STUIStatusBarStringView = {};
  classes.NSBundle = {
    bundleWithPath_() { return { load() { return false; } }; },
  };

  const sandbox = {
    log(...args) { state.logs.push(args.map(String).join(" ")); },
    cls(name) { return Object.prototype.hasOwnProperty.call(classes, name) ? classes[name] : null; },
    views(name) { return state.views.filter(v => kindOf(v.kind, name)); },
    hook(cls, sel, fn) { return reg(cls, sel, fn); },
    after(seconds, fn) {
      state.timers.push({ at: state.now + seconds, every: null, fn });
    },
    every(seconds, fn) {
      state.timers.push({ at: state.now + seconds, every: seconds, fn });
      return () => {};
    },
    pref() { return undefined; },
    onPrefs() {},
    onSwitch(fn) { state.switches.push(fn); },
    whenGone() {},
    device: { model: "mock", system: "27.0", width: 402, height: 874, scale: 3, duo: false },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "tweak.js" });

  function advance(seconds) {
    const target = state.now + seconds;
    for (;;) {
      const due = state.timers
        .filter(t => t.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      state.now = due.at;
      if (due.every !== null) due.at += due.every;
      else state.timers.splice(state.timers.indexOf(due), 1);
      due.fn();
    }
    state.now = target;
  }

  function getter(view, sel) {
    let result = sel === "activeColor" ? view.baseActive : view.baseInactive;
    const chain = [view.kind, ...(SIGNAL_PARENTS[view.kind] || [])];
    for (const clsName of chain) {
      const fn = state.hooks.get(clsName)?.get(sel);
      if (fn) result = fn(view, () => result);
    }
    return result;
  }

  function applyStyle(view, normalColor) {
    const base = (attributes) => { view.textColorValue = attributes.textColor(); };
    const fn = state.hooks.get(view.kind)?.get("applyStyleAttributes:");
    const attributes = { textColor: () => normalColor };
    if (fn) fn(view, base, attributes);
    else base(attributes);
  }

  function setText(view, text) {
    const base = (value) => { view.textValue = value; };
    const fn = state.hooks.get(view.kind)?.get("setText:");
    if (fn) fn(view, base, text);
    else base(text);
  }

  return { state, advance, getter, applyStyle, setText, classes };
}

function assertOnlyWifiHooked(rt) {
  assert.ok(rt.state.hooks.get("STUIStatusBarSignalView")?.has("activeColor"));
  assert.ok(rt.state.hooks.get("STUIStatusBarSignalView")?.has("inactiveColor"));
  assert.equal(rt.state.hooks.has("STUIStatusBarWifiSignalView"), false);
  assert.equal(rt.state.hooks.has("STUIStatusBarWifiSignalIconView"), false);
  assert.equal(rt.state.hooks.has("STUIStatusBarCellularSignalView"), false);
  assert.ok(rt.state.hooks.get("STUIStatusBarStringView")?.has("applyStyleAttributes:"));
}

function testInitialOnAndOff() {
  const rt = createRuntime({ vpnOn: true });
  rt.advance(0.3);
  assertOnlyWifiHooked(rt);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  assert.equal(rt.getter(rt.state.legacyWifiView, "activeColor").name, "green");
  assert.equal(rt.getter(rt.state.wifiView, "inactiveColor").name, "green");
  assert.equal(rt.getter(rt.state.wifiView, "inactiveColor").alpha, 0.35);
  assert.equal(rt.getter(rt.state.cellularView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
  assert.equal(rt.state.clockLabel.textColorValue.name, "normal");
  assert.ok(rt.state.wifiView.updates > 0, "Wi-Fi icon repaint runs when VPN is already on at boot");
  assert.ok(rt.state.logs.some(l => l.includes("4G/5G and Wi-Fi icons green")));

  rt.state.vpnOn = false;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "white");
  assert.equal(rt.getter(rt.state.legacyWifiView, "activeColor").name, "white");
  assert.equal(rt.getter(rt.state.cellularView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "normal");
  assert.equal(rt.state.clockLabel.textColorValue.name, "normal");
  assert.ok(rt.state.logs.some(l => l.includes("colours restored")));
}

function testStartsOff() {
  const rt = createRuntime({ vpnOn: false });
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "normal");
  rt.state.vpnOn = true;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
  assert.equal(rt.getter(rt.state.cellularView, "activeColor").name, "white");
}

function testStyleAndTextChanges() {
  const rt = createRuntime({ vpnOn: true });
  rt.advance(0.3);

  // The system reapplies the normal white style while the VPN is on.
  rt.applyStyle(rt.state.networkLabel, WHITE);
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
  rt.applyStyle(rt.state.clockLabel, WHITE);
  assert.equal(rt.state.clockLabel.textColorValue.name, "white");

  // The cellular type changes from 5G to 4G while the VPN is on.
  rt.setText(rt.state.networkLabel, "4G");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");

  // The system changes the whole status bar style to dark text.
  rt.state.bar.normalColor = DARK;
  rt.applyStyle(rt.state.networkLabel, DARK);
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");

  // Turning the VPN off puts back the status bar's current (dark) style colour.
  rt.state.vpnOn = false;
  rt.advance(0.5);
  assert.equal(rt.state.networkLabel.textColorValue.name, "dark");
  rt.applyStyle(rt.state.networkLabel, DARK);
  assert.equal(rt.state.networkLabel.textColorValue.name, "dark");
}

function testSwitch() {
  const rt = createRuntime({ vpnOn: true });
  rt.advance(0.3);
  rt.state.switches[0](false);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "normal");
  rt.state.switches[0](true);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
}

function testNetworkExtensionFallback() {
  const rt = createRuntime({ vpnOn: true, telephony: false, neStatus: 3 });
  rt.advance(0.3);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
  rt.state.neStatus = 1;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "normal");
}

function testStatusKitFallback() {
  const rt = createRuntime({ vpnOn: true, telephony: false, aggregator: true });
  rt.advance(0.3);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
  rt.state.vpnOn = false;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "white");
  assert.equal(rt.state.networkLabel.textColorValue.name, "normal");
}

function testLateClass() {
  const rt = createRuntime({
    vpnOn: true,
    signalClassAvailable: false,
    stringClassAvailable: false,
  });
  rt.advance(0.3);
  assert.equal(rt.state.hooks.size, 0);
  rt.classes.STUIStatusBarSignalView = {};
  rt.advance(0.5);
  assert.ok(rt.state.hooks.get("STUIStatusBarSignalView")?.has("activeColor"));
  assert.equal(rt.getter(rt.state.wifiView, "activeColor").name, "green");
  rt.classes.STUIStatusBarStringView = {};
  rt.advance(0.5);
  assert.ok(rt.state.hooks.get("STUIStatusBarStringView")?.has("setText:"));
  assert.equal(rt.state.networkLabel.textColorValue.name, "green");
}

for (const [name, fn] of Object.entries({
  testInitialOnAndOff, testStartsOff, testStyleAndTextChanges, testSwitch,
  testNetworkExtensionFallback, testStatusKitFallback, testLateClass,
})) {
  fn();
  console.log("ok -", name);
}

assert.ok(source.includes('hook(name, "activeColor"'));
assert.ok(source.includes('hook(name, "inactiveColor"'));
assert.ok(source.includes("STUIStatusBarWifiSignalView"));
assert.ok(source.includes("STUIStatusBarWifiSignalIconView"));
assert.ok(source.includes("isWifiSignalView(self)"));
assert.ok(source.includes("STUIStatusBarStringView"));
assert.ok(source.includes("isNetworkText"));
console.log("all mock runtime checks passed");
