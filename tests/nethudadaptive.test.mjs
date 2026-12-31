// Node mock of the parts of jinsb's script runtime that NetHUD Adaptive uses.
// Run: node tests/nethudadaptive.test.mjs
// It checks finding the built-in NetHUD label, status-bar selection on light and
// dark pages, hidden/off-centre bars, colour updates from hooks and the timer,
// manual colours, the plugin switch and the manifest.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "source/tweaks/NetHUDAdaptive/tweak.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "source/tweaks/NetHUDAdaptive/package.json"), "utf8"));

function createRuntime(options = {}) {
  const state = {
    now: 0,
    active: true,
    prefs: { colorMode: "Auto" },
    logs: [],
    hooks: new Map(),
    timers: [],
    prefHandlers: [],
    switchHandlers: [],
    views: [],
    stringBaseCalls: 0,
    windowHiddenBaseCalls: 0,
    windowKeyBaseCalls: 0,
    nativeNetHUD: options.nativeNetHUD !== false,
  };

  function makeColor(name) {
    return {
      colorName: name,
      call(sel, ...args) {
        if (sel === "isEqual:") return this.colorName === args[0].colorName;
        throw new Error("color call " + sel);
      },
    };
  }

  function makeRemoteArray(items) {
    return {
      call(sel, ...args) {
        if (sel === "count") return items.length;
        if (sel === "objectAtIndex:") return items[args[0]];
        throw new Error("array call " + sel);
      },
    };
  }

  function makeStyle(colorName) {
    const color = makeColor(colorName);
    return {
      color,
      call(sel, ...args) {
        if (sel === "valueForKey:" && args[0] === "textColor") return color;
        if (sel === "textColor") return color;
        throw new Error("style call " + sel);
      },
    };
  }

  function makeContainer(children = []) {
    return {
      kind: "container",
      children,
      call(sel, ...args) {
        if (sel === "subviews") return makeRemoteArray(this.children);
        if (sel === "text") throw new Error("not a label");
        if (sel === "isHidden") return false;
        if (sel === "alpha") return 1;
        if (sel === "superview") return null;
        if (sel === "window") return null;
        throw new Error("container call " + sel);
      },
    };
  }

  function addWindow(level, { hidden = false, key = false, width = 390 } = {}) {
    const window = {
      kind: "UIWindow",
      windowLevelValue: level,
      hiddenValue: hidden,
      alphaValue: 1,
      keyValue: key,
      width,
      root: null,
      hudLabel: null,
      call(sel, ...args) {
        if (sel === "text") throw new Error("not a label");
        if (sel === "subviews") return makeRemoteArray(this.root ? [this.root] : []);
        if (sel === "superview") return null;
        if (sel === "isHidden") return this.hiddenValue;
        if (sel === "alpha") return this.alphaValue;
        if (sel === "bounds") return [0, 0, this.width, 844];
        if (sel === "windowLevel") return this.windowLevelValue;
        if (sel === "isKeyWindow") return this.keyValue;
        if (sel === "window") return null;
        throw new Error("window call " + sel);
      },
    };
    window.root = makeContainer([]);
    state.views.push({ kind: "UIWindow", view: window });
    return window;
  }

  function makeLabel(text, window, kind = "UILabel", initialColor = "white") {
    const label = {
      kind,
      textValue: text,
      colorValue: makeColor(initialColor),
      windowValue: window,
      colorSets: 0,
      call(sel, ...args) {
        if (sel === "text") return this.textValue;
        if (sel === "window") return this.windowValue;
        if (sel === "textColor") return this.colorValue;
        if (sel === "setTextColor:") {
          this.colorValue = args[0];
          this.colorSets++;
          return;
        }
        if (sel === "isHidden") return false;
        if (sel === "alpha") return 1;
        if (sel === "superview") return window ? window.root : null;
        if (sel === "subviews") return makeRemoteArray([]);
        if (sel === "isKindOfClass:") return true;
        throw new Error("label call " + sel);
      },
    };
    state.views.push({ kind, view: label });
    if (window) window.root.children.push(label);
    return label;
  }

  function makeBar(window, { colorName = "white", rect = [60, 0, 270, 54], hidden = false, alpha = 1 } = {}) {
    const bar = {
      kind: "STUIStatusBar",
      style: makeStyle(colorName),
      rect,
      hiddenValue: hidden,
      alphaValue: alpha,
      windowValue: window,
      call(sel, ...args) {
        if (sel === "text") throw new Error("not a label");
        if (sel === "window") return this.windowValue;
        if (sel === "isHidden") return this.hiddenValue;
        if (sel === "alpha") return this.alphaValue;
        if (sel === "superview") return this.windowValue;
        if (sel === "bounds") return [60, 0, 270, 54];
        if (sel === "convertRect:toView:") {
          assert.equal(args[1], null);
          return this.rect;
        }
        if (sel === "styleAttributes") return this.style;
        if (sel === "subviews") return makeRemoteArray([]);
        if (sel === "isKindOfClass:") return true;
        throw new Error("bar call " + sel);
      },
    };
    state.views.push({ kind: "STUIStatusBar", view: bar });
    return bar;
  }

  function addBar(window, options) {
    return makeBar(window, options);
  }

  const homeWindow = addWindow(999, { key: false });
  const appWindow = addWindow(2000, { key: true });
  const hudWindow = options.noHud ? null : addWindow(options.hudWindowLevel || 100000000, { key: false });
  const homeBar = makeBar(homeWindow, { colorName: "white" });
  const appBar = makeBar(appWindow, { colorName: "dark" });
  makeLabel("Settings", appWindow, "UILabel");       // a decoy: not NetHUD
  const clockLabel = makeLabel("9:41", appWindow, "STUIStatusBarStringView");
  let hudLabel = null;
  if (hudWindow) {
    hudLabel = makeLabel("↑ 1.2 KB/s  ↓ 3.4 MB/s", hudWindow, "UILabel", "white");
    hudWindow.hudLabel = hudLabel;
    appWindow.root.children.push(makeLabel("↑ not the HUD ↓", appWindow, "UILabel", "white"));
  }

  const classes = {
    STUIStatusBar: {},
    STUIStatusBarStringView: {},
    UIWindow: {},
  };
  classes.UIColor = {
    call(sel, ...args) {
      if (sel === "whiteColor") return makeColor("white");
      if (sel === "blackColor") return makeColor("black");
      throw new Error("color class call " + sel);
    },
  };

  function nativeBase(className, sel, self, ...args) {
    if (className === "STUIStatusBar" && sel === "setStyleAttributes:") {
      const style = args[0];
      self.style = style;
      if (state.nativeNetHUD && hudLabel) hudLabel.colorValue = style.color;
      return;
    }
    if (className === "STUIStatusBarStringView" && sel === "applyStyleAttributes:") {
      state.stringBaseCalls++;
      const style = args[0];
      if (state.nativeNetHUD && hudLabel) hudLabel.colorValue = style.color;
      return;
    }
    if (className === "UIWindow" && sel === "setHidden:") {
      self.hiddenValue = !!args[0];
      state.windowHiddenBaseCalls++;
      return;
    }
    if (className === "UIWindow" && sel === "makeKeyAndVisible") {
      self.hiddenValue = false;
      self.keyValue = true;
      state.windowKeyBaseCalls++;
      return;
    }
    throw new Error("no base for " + className + " " + sel);
  }

  function invokeHook(className, sel, self, ...args) {
    const map = state.hooks.get(className);
    const fn = map && map.get(sel);
    assert.ok(fn, "hook installed: " + className + " " + sel);
    let origCalls = 0;
    const orig = (...a) => {
      origCalls++;
      nativeBase(className, sel, self, ...a);
    };
    fn(self, orig, ...args);
    return origCalls;
  }

  const sandbox = {
    Date: { now: () => state.now * 1000 },
    log(...args) {
      state.logs.push(args.map(String).join(" "));
    },
    cls(name) {
      return Object.prototype.hasOwnProperty.call(classes, name) ? classes[name] : null;
    },
    views(name) {
      if (options.hideLabelsFromViews && name === "UILabel") return [];
      return state.views.filter((entry) => entry.kind === name).map((entry) => entry.view);
    },
    hook(name, sel, fn) {
      if (!classes[name]) return false;
      if (!state.hooks.has(name)) state.hooks.set(name, new Map());
      state.hooks.get(name).set(sel, fn);
      return true;
    },
    pref(key) {
      return state.prefs[key];
    },
    onPrefs(fn) {
      state.prefHandlers.push(fn);
    },
    onSwitch(fn) {
      state.switchHandlers.push(fn);
    },
    after(seconds, fn) {
      if (seconds < 0.02) seconds = 0.02;
      state.timers.push({ due: state.now + seconds, every: 0, fn, cancelled: false });
    },
    every(seconds, fn) {
      if (seconds < 0.02) seconds = 0.02;
      const timer = { due: state.now + seconds, every: seconds, fn, cancelled: false };
      state.timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };

  vm.runInNewContext(source, sandbox, { filename: "NetHUDAdaptive/tweak.js" });

  function advance(seconds) {
    const target = state.now + seconds;
    let guard = 0;
    for (;;) {
      let next = null;
      for (const timer of state.timers) {
        if (timer.cancelled || timer.due > target) continue;
        if (!next || timer.due < next.due) next = timer;
      }
      if (!next) break;
      state.now = next.due;
      if (next.every) next.due += next.every;
      else next.cancelled = true;
      next.fn();
      if (++guard > 10000) throw new Error("timer loop");
    }
    state.now = target;
    state.timers = state.timers.filter((timer) => !timer.cancelled);
  }

  function setPref(key, value) {
    state.prefs[key] = value;
    for (const fn of state.prefHandlers) fn();
  }

  function switchTo(on) {
    state.active = !!on;
    for (const fn of state.switchHandlers) fn(state.active);
  }

  return {
    state,
    advance,
    setPref,
    switchTo,
    invokeHook,
    makeStyle,
    addWindow,
    addBar,
    hudLabel,
    homeBar,
    appBar,
    homeWindow,
    appWindow,
    hudWindow,
    clockLabel,
  };
}

function testInitialLightPage() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "light page: visible app bar is dark, hidden home bar is white");
  assert.ok(rt.hudLabel.colorSets > 0);
  assert.ok(rt.state.logs.some((line) => line.includes("found the built-in NetHUD readout")));
  assert.ok(rt.state.logs.some((line) => line.includes("following the visible status bar")));
  assert.ok(rt.state.hooks.get("STUIStatusBar")?.has("setStyleAttributes:"));
  assert.ok(rt.state.hooks.get("STUIStatusBarStringView")?.has("applyStyleAttributes:"));
  assert.ok(rt.state.hooks.get("UIWindow")?.has("setHidden:"));
  assert.ok(rt.state.hooks.get("UIWindow")?.has("makeKeyAndVisible"));
  const decoy = rt.state.views.filter((entry) => entry.view.textValue === "↑ not the HUD ↓")[0].view;
  assert.equal(decoy.colorValue.colorName, "white", "other labels untouched");
}

function testHiddenHomeBarStyleDoesNotWin() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
  rt.advance(1.0);

  // The home screen's status bar is styled last with white. The built-in
  // NetHUD hook would take that white; our hook must end on the app bar's dark.
  const calls = rt.invokeHook("STUIStatusBar", "setStyleAttributes:", rt.homeBar, rt.makeStyle("white"));
  assert.equal(calls, 1, "the original is called exactly once");
  assert.equal(rt.homeBar.style.color.colorName, "white");
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
}

function testStyleHookFollowsDarkPage() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
  rt.advance(1.0);
  const calls = rt.invokeHook("STUIStatusBar", "setStyleAttributes:", rt.appBar, rt.makeStyle("white"));
  assert.equal(calls, 1);
  assert.equal(rt.hudLabel.colorValue.colorName, "white");
  rt.advance(1.0);
  rt.invokeHook("STUIStatusBar", "setStyleAttributes:", rt.appBar, rt.makeStyle("dark"));
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
}

function testStringViewHookTriggersSync() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
  rt.advance(1.0);
  // A label-style update changes the app bar's own style object to white, but
  // the captured value here represents the stale style of another bar.
  rt.appBar.style = rt.makeStyle("dark");
  const calls = rt.invokeHook("STUIStatusBarStringView", "applyStyleAttributes:", rt.clockLabel, rt.makeStyle("white"));
  assert.equal(calls, 1);
  assert.equal(rt.state.stringBaseCalls, 1);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "NetHUD's own write is corrected after applyStyleAttributes:");
}

function testHiddenAndOffCentreBarsIgnored() {
  const rt = createRuntime();
  const hiddenWindow = rt.addWindow(5000, { hidden: true, key: false });
  rt.addBar(hiddenWindow, { colorName: "white" });
  const offCentreWindow = rt.addWindow(6000, { key: false });
  rt.addBar(offCentreWindow, { colorName: "white", rect: [0, 0, 80, 54] });
  rt.addBar(rt.addWindow(7000, { key: false }), { colorName: "white", hidden: true });

  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");

  rt.advance(1.0);
  rt.appBar.style = rt.makeStyle("white");
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "white", "timer follows the visible app bar");
}

function testKeyWindowTie() {
  const rt = createRuntime();
  const other = rt.addWindow(2000, { key: false });
  rt.addBar(other, { colorName: "white" });
  rt.appBar.style = rt.makeStyle("dark");
  rt.appWindow.keyValue = true;
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "same window level: the key window wins");
}

function testManualColours() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");

  rt.setPref("colorMode", "White");
  assert.equal(rt.hudLabel.colorValue.colorName, "white");
  rt.setPref("colorMode", "Black");
  assert.equal(rt.hudLabel.colorValue.colorName, "black");

  rt.homeBar.hiddenValue = true;
  rt.appBar.hiddenValue = true;
  rt.setPref("colorMode", "White");
  assert.equal(rt.hudLabel.colorValue.colorName, "white", "manual mode needs no visible status bar");

  rt.homeBar.hiddenValue = false;
  rt.appBar.hiddenValue = false;
  rt.appBar.style = rt.makeStyle("dark");
  rt.setPref("colorMode", "Auto");
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
}

function testSwitchOffAndOn() {
  const rt = createRuntime({ nativeNetHUD: false });
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");

  rt.switchTo(false);
  rt.appBar.style = rt.makeStyle("white");
  rt.advance(2.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "timer does nothing while switched off");

  rt.advance(1.0);
  const calls = rt.invokeHook("STUIStatusBar", "setStyleAttributes:", rt.appBar, rt.makeStyle("white"));
  assert.equal(calls, 1, "switched-off hook still passes the call through");
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "switched-off hook does not recolour");

  rt.switchTo(true);
  assert.equal(rt.hudLabel.colorValue.colorName, "white", "switching on applies the current colour at once");
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "white");
}

function testNoHud() {
  const rt = createRuntime({ noHud: true });
  assert.doesNotThrow(() => rt.advance(2.0));
  assert.ok(rt.state.logs.some((line) => line.includes("NetHUD Adaptive: ready")));
  assert.ok(!rt.state.logs.some((line) => line.includes("found the built-in NetHUD readout")));
  assert.ok(!rt.state.logs.some((line) => line.includes("could not")));
}

function testQuickLabelList() {
  const rt = createRuntime({ hudWindowLevel: 5000 });
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "NetHUD label found through the label list");
}

function testWindowTraversalFallback() {
  const rt = createRuntime({ hideLabelsFromViews: true });
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "NetHUD label found through the high-level window");
}

function testFastFollowUp() {
  const rt = createRuntime();
  rt.advance(1.9);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");

  // A style event at 1.9 starts the short fast-follow window. The one-second
  // timer's next check is at 2.3; the fast follow-up must catch the change at
  // 2.05 well before that.
  rt.invokeHook("STUIStatusBar", "setStyleAttributes:", rt.homeBar, rt.makeStyle("white"));
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
  rt.advance(0.15);
  rt.appBar.style = rt.makeStyle("white");
  assert.equal(rt.hudLabel.colorValue.colorName, "dark", "not the fallback timer yet");
  rt.advance(0.15);
  assert.equal(rt.hudLabel.colorValue.colorName, "white", "fast follow-up caught the settled status bar");
}

function testWindowVisibilityHooks() {
  const rt = createRuntime();
  rt.advance(1.0);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");

  rt.appBar.style = rt.makeStyle("white");
  const calls = rt.invokeHook("UIWindow", "setHidden:", rt.appWindow, false);
  assert.equal(calls, 1, "the original setHidden: is called exactly once");
  assert.equal(rt.state.windowHiddenBaseCalls, 1);
  assert.equal(rt.hudLabel.colorValue.colorName, "white");

  rt.advance(1.0);
  rt.appBar.style = rt.makeStyle("dark");
  const calls2 = rt.invokeHook("UIWindow", "makeKeyAndVisible", rt.appWindow);
  assert.equal(calls2, 1, "the original makeKeyAndVisible is called exactly once");
  assert.equal(rt.state.windowKeyBaseCalls, 1);
  assert.equal(rt.hudLabel.colorValue.colorName, "dark");
}

function testManifest() {
  assert.equal(pkg.id, "com.charlesqin7.nethudadaptive");
  assert.equal(pkg.version, "1.0.1");
  assert.equal(pkg.only, "bar");
  const mode = pkg.prefs.find((row) => row.key === "colorMode");
  assert.deepEqual(mode.options, ["Auto", "White", "Black"]);
  assert.equal(mode.default, "Auto");
  assert.ok(pkg.description.includes("内置 NetHUD"));
  assert.ok(source.includes("getifaddrs"), "the limitation is documented");
  assert.ok(source.includes('"STUIStatusBar"'));
  assert.ok(source.includes('"setStyleAttributes:"'));
  assert.ok(source.includes('"styleAttributes"'));
  assert.ok(source.includes("convertRect:toView:"));
  assert.ok(source.includes('"makeKeyAndVisible"'));
  assert.ok(!source.includes("NStatManager"));
}

for (const [name, fn] of Object.entries({
  testInitialLightPage,
  testHiddenHomeBarStyleDoesNotWin,
  testStyleHookFollowsDarkPage,
  testStringViewHookTriggersSync,
  testHiddenAndOffCentreBarsIgnored,
  testKeyWindowTie,
  testManualColours,
  testSwitchOffAndOn,
  testNoHud,
  testQuickLabelList,
  testWindowTraversalFallback,
  testFastFollowUp,
  testWindowVisibilityHooks,
  testManifest,
})) {
  fn();
  console.log("ok -", name);
}
console.log("all NetHUD Adaptive mock checks passed");
