// Node mock of the small part of jinsb's script runtime that VPNIndicator uses.
// Run: node tests/tweak.test.mjs
// It is not a substitute for testing on an iOS 27 device; it checks hooking,
// state changes, fallback detectors, repainting and switch-off restoration.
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
const CLEAR = color("clear", 0);

function makeView(log) {
  return {
    updates: 0, changes: 0, layouts: 0, kind: "STUIStatusBarSignalView",
    respondsToSelector_(s) {
      return s === "_colorsDidChange" || s === "_updateActiveBars" || s === "setNeedsLayout";
    },
    _colorsDidChange() { this.changes++; },
    _updateActiveBars() { this.updates++; },
    setNeedsLayout() { this.layouts++; },
  };
}

function createRuntime(options = {}) {
  const state = {
    vpnOn: options.vpnOn ?? false,
    telephony: options.telephony ?? true,
    neStatus: options.neStatus ?? null,
    aggregator: options.aggregator ?? false,
    statusClassAvailable: options.statusClassAvailable ?? true,
    logs: [],
    hooks: new Map(),
    timers: [],
    switches: [],
    now: 0,
    views: options.views ?? [makeView()],
    errors: [],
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
    const A = {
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
    classes.SBStatusBarStateAggregator = A;
  }
  if (state.statusClassAvailable) classes.STUIStatusBarSignalView = {};
  classes.NSBundle = {
    bundleWithPath_() { return { load() { return false; } }; },
  };

  const sandbox = {
    log(...args) { state.logs.push(args.map(String).join(" ")); },
    cls(name) { return Object.prototype.hasOwnProperty.call(classes, name) ? classes[name] : null; },
    views(name) { return state.views.filter(v => name === v.kind); },
    hook(cls, sel, fn) { return reg(cls, sel, fn); },
    after(seconds, fn) {
      state.timers.push({ at: state.now + seconds, every: null, fn });
    },
    every(seconds, fn) {
      const t = { at: state.now + seconds, every: seconds, fn };
      state.timers.push(t);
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
    let result = sel === "activeColor" ? WHITE : CLEAR;
    for (const cls of ["STUIStatusBarSignalView", "_UIStatusBarSignalView"]) {
      const fn = state.hooks.get(cls)?.get(sel);
      if (fn) {
        const orig = () => result;
        result = fn(view, orig);
      }
    }
    return result;
  }

  return { state, advance, getter, classes };
}

function testInitialOnAndOff() {
  const rt = createRuntime({ vpnOn: true });
  rt.advance(0.3);
  assert.equal(rt.state.hooks.get("STUIStatusBarSignalView").get("activeColor")(rt.state.views[0], () => WHITE).name, "green");
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
  assert.equal(rt.getter(rt.state.views[0], "inactiveColor").name, "green");
  assert.equal(rt.getter(rt.state.views[0], "inactiveColor").alpha, 0.35);
  assert.ok(rt.state.views[0].updates > 0, "repaint runs when VPN is already on at boot");
  assert.ok(rt.state.logs.some(l => l.includes("VPN connected")));
  rt.state.vpnOn = false;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "white");
  assert.equal(rt.getter(rt.state.views[0], "inactiveColor").name, "clear");
  assert.ok(rt.state.logs.some(l => l.includes("signal colours restored")));
}

function testStartsOff() {
  const rt = createRuntime({ vpnOn: false });
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "white");
  rt.state.vpnOn = true;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
}

function testSwitch() {
  const rt = createRuntime({ vpnOn: true });
  rt.advance(0.3);
  rt.state.switches[0](false);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "white");
  rt.state.switches[0](true);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
}

function testNetworkExtensionFallback() {
  const rt = createRuntime({ vpnOn: true, telephony: false, neStatus: 3 });
  rt.advance(0.3);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
  rt.state.neStatus = 1;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "white");
}

function testStatusKitFallback() {
  const rt = createRuntime({ vpnOn: true, telephony: false, aggregator: true });
  rt.advance(0.3);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
  rt.state.vpnOn = false;
  rt.advance(0.5);
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "white");
}

function testLateClass() {
  const rt = createRuntime({ vpnOn: true, statusClassAvailable: false });
  rt.advance(0.3);
  assert.equal(rt.state.hooks.size, 0);
  rt.classes.STUIStatusBarSignalView = {};
  rt.advance(0.5);
  assert.ok(rt.state.hooks.get("STUIStatusBarSignalView")?.has("activeColor"));
  assert.equal(rt.getter(rt.state.views[0], "activeColor").name, "green");
}

for (const [name, fn] of Object.entries({
  testInitialOnAndOff, testStartsOff, testSwitch,
  testNetworkExtensionFallback, testStatusKitFallback, testLateClass,
})) {
  fn();
  console.log("ok -", name);
}

// Static source checks
assert.ok(source.includes('hook(name, "activeColor"'));
assert.ok(source.includes('hook(name, "inactiveColor"'));
assert.ok(source.includes("STUIStatusBarSignalView"));
assert.ok(source.includes("_UIStatusBarSignalView"));
console.log("all mock runtime checks passed");
