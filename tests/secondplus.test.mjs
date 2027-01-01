// Node mock of the jinsb script runtime + the Foundation pieces used by 2nd Plus.
// Run: node tests/secondplus.test.mjs
// It checks hook/suppression semantics, clock detection, Chinese weekday and lunar
// token expansion, attributed-string fonts, preference changes and switch-off.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "source/tweaks/SecondPlus/tweak.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "source/tweaks/SecondPlus/package.json"), "utf8"));
const defaults = {};
for (const row of pkg.prefs) if (row.key) defaults[row.key] = row.default;

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const WEEKDAYS_SHORT = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
let nextHash = 1000;

function makeView(text, lines = 1, alignment = 2) {
  return {
    kind: "STUIStatusBarStringView",
    textValue: text,
    attributedValue: null,
    numberOfLinesValue: lines,
    alignmentValue: alignment,
    textColorValue: "white",
    windowValue: { window: true },
    superviewValue: { superview: true },
    _hash: nextHash++,
    text() { return this.textValue; },
    hash() { return this._hash; },
    numberOfLines() { return this.numberOfLinesValue; },
    textAlignment() { return this.alignmentValue; },
    setNumberOfLines_(n) { this.numberOfLinesValue = n; },
    setTextAlignment_(a) { this.alignmentValue = a; },
    setTextColor_(color) { this.textColorValue = color; },
    window() { return this.windowValue; },
    superview() { return this.superviewValue; },
    setAttributedText_(attr) {
      this.attributedValue = attr;
      this.textValue = attr ? String(attr.string()) : "";
    },
  };
}

function makeHudLabel(text, hidden = false) {
  return {
    kind: "UILabel",
    textValue: text,
    hiddenValue: hidden,
    windowValue: { window: true },
    _hash: nextHash++,
    hiddenSets: 0,
    text() { return this.textValue; },
    window() { return this.windowValue; },
    isHidden() { return this.hiddenValue; },
    setHidden_(hidden) { this.hiddenValue = !!hidden; this.hiddenSets++; },
    call(sel, ...args) {
      if (sel === "text") return this.textValue;
      if (sel === "window") return this.windowValue;
      if (sel === "isHidden") return this.hiddenValue;
      if (sel === "setHidden:") { this.hiddenValue = !!args[0]; this.hiddenSets++; return; }
      if (sel === "subviews") {
        return { call(s) { if (s === "count") return 0; throw new Error("array call " + s); } };
      }
      throw new Error("hud label call " + sel);
    },
  };
}

function makePipWindow(bundle, height = 55.6667) {
  const size = { height };
  const contentView = {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return args[0] === "bounds";
      if (sel === "bounds") return [0, 0, 380, size.height];
      throw new Error("pip content view call " + sel);
    },
  };
  const contentVC = {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return args[0] === "viewIfLoaded";
      if (sel === "viewIfLoaded") return contentView;
      throw new Error("pip content vc call " + sel);
    },
  };
  const vc = {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return ["bundleIdentifier", "contentViewController"].includes(args[0]);
      if (sel === "bundleIdentifier") return bundle;
      if (sel === "contentViewController") return contentVC;
      throw new Error("pip container call " + sel);
    },
  };
  const window = {
    kind: "SBPictureInPictureWindow",
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return ["rootViewController", "isHidden"].includes(args[0]);
      if (sel === "rootViewController") return vc;
      if (sel === "isHidden") return size.height <= 0.2;
      throw new Error("pip window call " + sel);
    },
    setHeight(value) { size.height = value; },
  };
  return window;
}

function makeAttributed(text) {
  return {
    attributes: [],
    string() { return text; },
    call(sel, ...args) {
      assert.equal(sel, "addAttribute:value:range:");
      this.attributes.push({ key: args[0], value: args[1], range: args[2] });
    },
  };
}

function createRuntime(options = {}) {
  const state = {
    prefs: { ...defaults, ...(options.prefs || {}) },
    logs: [],
    hooks: new Map(),
    timers: [],
    prefHandlers: [],
    switchHandlers: [],
    goneCalls: [],
    now: 0,
    views: options.views || [],
    weekday: 4,
    lunar: { year: 43, month: 11, day: 12, leap: false },
    date: { y: 2026, m: 12, d: 31, H: 11, Mi: 9, S: 0 },
  };

  function formatPattern(pattern, localeId) {
    const d = state.date;
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    const h12 = d.H % 12 === 0 ? 12 : d.H % 12;
    const zh = localeId === "zh_CN";
    return pattern.replace(/yyyy|yy|MMMM|MMM|MM|M|dd|d|HH|H|hh|h|mm|m|ss|s|EEEE|EEE|EE|E|a/g, (tok) => {
      switch (tok) {
        case "yyyy": return String(d.y);
        case "yy": return pad(d.y % 100);
        case "MMMM": return zh ? `${d.m}月` : String(d.m);
        case "MMM": return zh ? `${d.m}月` : String(d.m);
        case "MM": return pad(d.m);
        case "M": return String(d.m);
        case "dd": return pad(d.d);
        case "d": return String(d.d);
        case "HH": return pad(d.H);
        case "H": return String(d.H);
        case "hh": return pad(h12);
        case "h": return String(h12);
        case "mm": return pad(d.Mi);
        case "m": return String(d.Mi);
        case "ss": return pad(d.S);
        case "s": return String(d.S);
        case "EEEE": return zh ? WEEKDAYS[state.weekday] : "Thursday";
        case "EEE": case "EE": case "E": return zh ? WEEKDAYS_SHORT[state.weekday] : "Thu";
        case "a": return zh ? (d.H < 12 ? "上午" : "下午") : (d.H < 12 ? "AM" : "PM");
      }
      return tok;
    });
  }

  const classes = {};
  classes.STUIStatusBarStringView = {};

  classes.NSDateFormatter = {
    alloc() {
      return {
        call(sel, ...args) {
          if (sel === "init") return makeFormatter();
          throw new Error("formatter alloc call " + sel);
        },
      };
    },
  };
  function makeFormatter() {
    const f = {
      localeId: "en_US",
      pattern: "",
      setLocale_(locale) { f.localeId = locale ? locale.id : "en_US"; },
      setTimeZone_() {},
      setCalendar_() {},
      setDateFormat_(pattern) { f.pattern = String(pattern); },
      call(sel, ...args) {
        if (sel === "stringFromDate:") return formatPattern(f.pattern, f.localeId);
        throw new Error("formatter call " + sel);
      },
    };
    return f;
  }

  classes.NSLocale = {
    respondsToSelector_(sel) { return sel === "autoupdatingCurrentLocale"; },
    call(sel, ...args) {
      if (sel === "localeWithLocaleIdentifier:") return { id: args[0] };
      if (sel === "autoupdatingCurrentLocale") return { id: "en_US" };
      throw new Error("locale call " + sel);
    },
  };
  classes.NSTimeZone = {
    call(sel) {
      if (sel === "localTimeZone") return { id: "local" };
      throw new Error("tz call " + sel);
    },
  };
  classes.NSDate = {
    call(sel) {
      if (sel === "date") return state.date;
      throw new Error("date call " + sel);
    },
  };
  function makeCalendar() {
    return {
      setTimeZone_() {},
      call(sel, units) {
        if (sel !== "components:fromDate:") throw new Error("calendar call " + sel);
        assert.equal(units, 28);
        const c = state.lunar;
        return {
          year: () => c.year,
          month: () => c.month,
          day: () => c.day,
          isLeapMonth: () => c.leap,
          leapMonth: () => c.leap,
          respondsToSelector_: (s) => s === "isLeapMonth" || s === "leapMonth",
        };
      },
    };
  }
  classes.NSCalendar = {
    call(sel, ...args) {
      if (sel === "calendarWithIdentifier:") return makeCalendar();
      throw new Error("calendar class call " + sel);
    },
    alloc() {
      return {
        call(sel, ...args) {
          if (sel === "initWithCalendarIdentifier:") return makeCalendar();
          throw new Error("calendar alloc call " + sel);
        },
      };
    },
  };
  classes.UIFont = {
    call(sel, ...args) {
      if (sel === "systemFontOfSize:weight:") return { size: args[0], weight: args[1] };
      throw new Error("font call " + sel);
    },
    systemFontOfSize_(size) { return { size, weight: 0 }; },
  };
  classes.NSMutableAttributedString = {
    alloc() {
      return {
        call(sel, ...args) {
          if (sel === "initWithString:") return makeAttributed(String(args[0]));
          throw new Error("attr alloc call " + sel);
        },
      };
    },
  };

  const sandbox = {
    Date: class {
      getDay() { return state.weekday; }
    },
    log(...args) { state.logs.push(args.map(String).join(" ")); },
    cls(name) { return Object.prototype.hasOwnProperty.call(classes, name) ? classes[name] : null; },
    views(name) { return state.views.filter((v) => v.kind === name); },
    hook(cls, sel, fn) {
      if (!state.hooks.has(cls)) state.hooks.set(cls, new Map());
      state.hooks.get(cls).set(sel, fn);
      return true;
    },
    after(seconds, fn) { state.timers.push({ at: state.now + seconds, every: null, fn }); },
    every(seconds, fn) {
      state.timers.push({ at: state.now + seconds, every: seconds, fn });
      return () => {};
    },
    pref(key) { return state.prefs[key]; },
    onPrefs(fn) { state.prefHandlers.push(fn); },
    onSwitch(fn) { state.switchHandlers.push(fn); },
    whenGone(...args) { state.goneCalls.push(args); },
    device: { model: "mock", system: "27.0", width: 402, height: 874, scale: 3, duo: false },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "tweak.js" });

  function advance(seconds) {
    const target = state.now + seconds;
    for (;;) {
      const due = state.timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      state.now = due.at;
      if (due.every !== null) due.at += due.every;
      else state.timers.splice(state.timers.indexOf(due), 1);
      due.fn();
    }
    state.now = target;
  }

  function hookFor(sel) {
    return state.hooks.get("STUIStatusBarStringView")?.get(sel);
  }

  // jinsb void-hook semantics: the original only runs if the hook calls orig().
  // A hook that handles the call returns without calling orig().
  function invokeVoid(view, sel, args, base) {
    let called = false;
    const orig = (...a) => { called = true; base(...a); };
    const fn = hookFor(sel);
    if (!fn) { base(...args); return true; }
    fn(view, orig, ...args);
    return called;
  }

  function systemSetText(view, text) {
    return invokeVoid(view, "setText:", [text], (t) => {
      view.textValue = t;
      view.attributedValue = null;
    });
  }

  function systemSetAttributedText(view, text) {
    const attr = makeAttributed(text);
    const origCalled = invokeVoid(view, "setAttributedText:", [attr], (a) => {
      view.attributedValue = a;
      view.textValue = typeof a.string === "function" ? String(a.string()) : "";
    });
    return origCalled;
  }

  function systemApplyStyle(view, color = "styleColor") {
    const attributes = {
      call(sel, ...args) {
        if (sel === "valueForKey:" && args[0] === "textColor") return color;
        throw new Error("attributes call " + sel);
      },
    };
    return invokeVoid(view, "applyStyleAttributes:", [attributes], () => {});
  }

  function setPrefs(values) {
    Object.assign(state.prefs, values);
    for (const fn of state.prefHandlers) fn();
  }

  function switchTo(on) {
    for (const fn of state.switchHandlers) fn(on);
  }

  return {
    state, advance, systemSetText, systemSetAttributedText, systemApplyStyle,
    setPrefs, switchTo, hookFor,
  };
}

function textOf(rt, view) { return String(view.textValue); }
function dateText(view) { return textOf(null, view).split("\n")[1]; }

function testInitialScanAndFormatting() {
  const clock = makeView("11:09", 1, 2);
  const other = makeView("NetHUD", 1, 0);
  const speed = makeView("1.25 KB/s", 1, 0);
  const network = makeView("5G", 1, 0);
  const rt = createRuntime({ views: [clock, other, speed, network] });
  rt.advance(1.0);

  for (const sel of ["applyStyleAttributes:", "setText:", "setAttributedText:", "didMoveToWindow"]) {
    assert.ok(rt.hookFor(sel), `${sel} hook installed`);
  }
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(rt.state.views[0].numberOfLinesValue, 2);
  assert.equal(rt.state.views[0].alignmentValue, 1);
  assert.ok(clock.attributedValue);
  assert.equal(clock.attributedValue.attributes.length, 2);
  assert.equal(clock.attributedValue.attributes[0].range.join(","), "0,5");
  assert.equal(clock.attributedValue.attributes[0].key, "NSFont");
  assert.equal(clock.attributedValue.attributes[0].value.size, 15);
  assert.equal(clock.attributedValue.attributes[0].value.weight, 0.3);
  assert.equal(clock.attributedValue.attributes[1].value.size, 8);
  assert.equal(clock.attributedValue.attributes[1].range[0], 6);
  assert.equal(clock.attributedValue.attributes[1].range[1], "12/31 星期四 冬月十二".length);
  assert.equal(textOf(rt, other), "NetHUD");
  assert.equal(textOf(rt, speed), "1.25 KB/s");
  assert.equal(textOf(rt, network), "5G");
  assert.equal(other.attributedValue, null);
}

function testSystemSettersAndStyleGate() {
  const rt = createRuntime({ views: [] });
  rt.advance(0.4);

  const view = makeView("", 1, 0);
  rt.state.views.push(view);
  rt.state.date.H = 9;
  rt.state.date.Mi = 41;
  rt.systemSetText(view, "9:41");
  assert.equal(textOf(rt, view), "09:41\n12/31 星期四 冬月十二");
  assert.ok(view.attributedValue);

  const view2 = makeView("", 1, 0);
  rt.state.views.push(view2);
  rt.state.date.Mi = 42;
  rt.systemSetAttributedText(view2, "9:42");
  assert.equal(textOf(rt, view2), "09:42\n12/31 星期四 冬月十二");

  // A tracked view keeps its custom fonts: applyStyleAttributes must not run the original.
  assert.equal(rt.systemApplyStyle(view, "black"), false);
  assert.equal(view.textColorValue, "black", "the style colour is copied to our clock text");
  // A non-clock status bar label still gets its normal style update.
  const normal = makeView("5G", 1, 0);
  rt.state.views.push(normal);
  assert.equal(rt.systemApplyStyle(normal), true);

  // Ordinary setText calls still reach the original implementation.
  rt.systemSetText(normal, "Wi-Fi");
  assert.equal(textOf(rt, normal), "Wi-Fi");
  assert.equal(normal.attributedValue, null);
}

function testPreferencesChineseWeekdayAndLunarTokens() {
  const clock = makeView("11:09", 1, 2);
  const rt = createRuntime({ views: [clock] });
  rt.advance(1.0);

  rt.setPrefs({ dateFormat: "{lunar} {weekday} M月d日" });
  assert.equal(dateText(clock), "丙午年冬月十二 星期四 12月31日");

  rt.setPrefs({ dateFormat: "EEEE M月d日" });
  assert.equal(dateText(clock), "星期四 12月31日");

  rt.setPrefs({ timeFormat: "HH:mm:ss", dateFormat: "{lunarMonth}/{lunarDay}" });
  assert.equal(textOf(rt, clock), "11:09:00\n冬月/十二");

  rt.state.lunar = { year: 43, month: 6, day: 1, leap: true };
  rt.setPrefs({ dateFormat: "{lunarShort} {lunarYear} {lunar}" });
  assert.equal(dateText(clock), "闰六月初一 丙午年 丙午年闰六月初一");

  rt.state.lunar = { year: 43, month: 11, day: 21, leap: false };
  rt.setPrefs({ dateFormat: "{lunarDay} {lunarShort}" });
  assert.equal(dateText(clock), "廿一 冬月廿一");
}

function testSwitchOffAndOn() {
  const clock = makeView("11:09", 1, 2);
  const rt = createRuntime({ views: [clock] });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");

  rt.switchTo(false);
  assert.equal(clock.numberOfLinesValue, 1);
  assert.equal(clock.alignmentValue, 2);

  const fresh = makeView("", 1, 0);
  rt.state.views.push(fresh);
  rt.systemSetText(fresh, "10:20");
  assert.equal(textOf(rt, fresh), "10:20");
  assert.equal(fresh.attributedValue, null);

  // The timer must not reapply while switched off.
  rt.advance(2.0);
  assert.equal(textOf(rt, fresh), "10:20");

  rt.switchTo(true);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2);
  assert.equal(clock.alignmentValue, 1);
}

function testEmptyLunarFallsBack() {
  const clock = makeView("11:09", 1, 2);
  const rt = createRuntime({ views: [clock] });
  rt.advance(1.0);
  // Invalid lunar components: tokens become empty instead of leaking braces.
  rt.state.lunar = { year: 0, month: 0, day: 0, leap: false };
  rt.setPrefs({ dateFormat: "M/d {weekday} {lunarShort}" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 ");
}

function testNetworkSpeedThirdLine() {
  const clock = makeView("11:09", 1, 2);
  const hud = makeHudLabel("↑ 1.25 KB/s  ↓ 3.40 MB/s");
  const rt = createRuntime({ views: [hud, clock] });
  rt.advance(1.0);

  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");
  assert.equal(clock.numberOfLinesValue, 3);
  assert.equal(hud.hiddenValue, true, "the floating NetHUD label is hidden");
  assert.ok(rt.state.goneCalls.some((args) => args[0] === hud && args[1] === "setHidden:" && args[2] === 0),
    "the label is restored if jinsb goes away");
  assert.ok(rt.state.logs.some((line) => line.includes("using the built-in NetHUD as the speed source")));

  hud.textValue = "↑ 2.50 MB/s  ↓ 900 B/s";
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 2.50 MB/s  ↓ 900 B/s");

  rt.setPrefs({ netSpeedLayout: "Off" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2);
  assert.equal(hud.hiddenValue, false, "switching speed off restores the NetHUD line");

  rt.setPrefs({ netSpeedLayout: "Third line" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 2.50 MB/s  ↓ 900 B/s");
  assert.equal(clock.numberOfLinesValue, 3);
  assert.equal(hud.hiddenValue, true);

  rt.switchTo(false);
  assert.equal(clock.numberOfLinesValue, 1);
  assert.equal(hud.hiddenValue, false);
  rt.switchTo(true);
  assert.equal(clock.numberOfLinesValue, 3);
  assert.equal(hud.hiddenValue, true);
}

function testNetworkSpeedDateLineAndTokens() {
  const clock = makeView("11:09", 1, 2);
  const hud = makeHudLabel("↑ 1.25 KB/s  ↓ 3.40 MB/s");
  const rt = createRuntime({ views: [clock, hud], prefs: { netSpeedLayout: "Date line" } });
  rt.advance(1.0);

  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二  ↑ 1.25 KB/s  ↓ 3.40 MB/s");
  assert.equal(clock.numberOfLinesValue, 2);
  assert.equal(hud.hiddenValue, true);

  rt.setPrefs({ dateFormat: "M/d {netSpeed}" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 ↑ 1.25 KB/s  ↓ 3.40 MB/s");

  rt.setPrefs({ dateFormat: "M/d {netUp} {netDown}" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 ↑ 1.25 KB/s ↓ 3.40 MB/s");

  rt.setPrefs({ dateFormat: "M/d {weekday} {lunarShort}", netSpeedLayout: "Off" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2);
  assert.equal(hud.hiddenValue, false);
}

function testNetworkSpeedUnavailable() {
  const clock = makeView("11:09", 1, 2);
  const rt = createRuntime({ views: [clock] });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2, "no empty third line when the built-in NetHUD is absent");
  assert.ok(!rt.state.logs.some((line) => line.includes("using the built-in NetHUD as the speed source")));
}

function testThirdLineSpeedSelection() {
  const clock = makeView("11:09", 1, 2);
  const hud = makeHudLabel("↑ 1.25 KB/s  ↓ 3.40 MB/s");
  const rt = createRuntime({
    views: [hud, clock],
    prefs: { thirdLineSpeeds: "Upload only", pipIndicator: "Off" },
  });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s");
  assert.equal(clock.numberOfLinesValue, 3);
  assert.equal(hud.hiddenValue, true);

  rt.setPrefs({ thirdLineSpeeds: "Download only" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↓ 3.40 MB/s");

  rt.setPrefs({ thirdLineSpeeds: "None" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2);
  assert.equal(hud.hiddenValue, true, "the built-in NetHUD stays hidden in third-line mode");

  rt.setPrefs({ thirdLineSpeeds: "Both" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");

  rt.setPrefs({ netSpeedLayout: "Date line", thirdLineSpeeds: "None" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二  ↑ 1.25 KB/s  ↓ 3.40 MB/s",
    "Third line speeds does not change Date line mode");
}

function testThirdLinePipOnlyAndCombinations() {
  const clock = makeView("11:09", 1, 2);
  const hud = makeHudLabel("↑ 1.25 KB/s  ↓ 3.40 MB/s");
  const pip = makePipWindow("com.yoroin.globalrefresh", 0);
  const rt = createRuntime({ views: [hud, clock, pip], prefs: { thirdLineSpeeds: "None" } });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n120Hz");
  assert.equal(clock.numberOfLinesValue, 3);
  assert.equal(hud.hiddenValue, true);

  rt.setPrefs({ thirdLineSpeeds: "Upload only" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  120Hz");

  rt.setPrefs({ thirdLineSpeeds: "Download only" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↓ 3.40 MB/s  120Hz");

  rt.setPrefs({ thirdLineSpeeds: "Both" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s  120Hz");

  pip.setHeight(55.6667);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");

  rt.setPrefs({ thirdLineSpeeds: "None" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二");
  assert.equal(clock.numberOfLinesValue, 2);
}

function testOwnStringReattach() {
  const text = "11:09\n12/31 星期四 冬月十二";
  const clock = makeView(text, 2, 2);
  const rt = createRuntime({ views: [clock] });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), text, "a two-line clock from an earlier run is recognised again");
  assert.equal(rt.systemApplyStyle(clock, "red"), false);
  assert.equal(clock.textColorValue, "red");
}

function testPipIndicatorThirdLine() {
  const clock = makeView("11:09", 1, 2);
  const hud = makeHudLabel("↑ 1.25 KB/s  ↓ 3.40 MB/s");
  const pip = makePipWindow("com.yoroin.globalrefresh", 55.6667);
  const rt = createRuntime({ views: [hud, clock, pip] });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");

  pip.setHeight(0);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s  120Hz");
  assert.ok(rt.state.logs.some((line) => line.includes("GlobalRefresh PiP hidden")));

  pip.setHeight(55.6667);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");
  assert.ok(rt.state.logs.some((line) => line.includes("GlobalRefresh PiP visible")));

  rt.setPrefs({ pipIndicator: "Always" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s  120Hz");
  rt.setPrefs({ pipIndicator: "Off" });
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n↑ 1.25 KB/s  ↓ 3.40 MB/s");
}

function testPipIndicatorDateLineFallback() {
  const clock = makeView("11:09", 1, 2);
  const pip = makePipWindow("com.yoroin.globalrefresh.store", 0);
  const rt = createRuntime({ views: [clock, pip], prefs: { netSpeedLayout: "Date line" } });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二  120Hz");
  assert.equal(clock.numberOfLinesValue, 2);
}

function testPipIndicatorModesAndTargetFilter() {
  const clock = makeView("11:09", 1, 2);
  const target = makePipWindow("com.yoroin.globalrefresh", 55.6667);
  const other = makePipWindow("com.example.other", 0);
  const rt = createRuntime({ views: [clock, target, other] });
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二", "a visible GlobalRefresh PiP shows no marker by default");

  target.setHeight(0);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n120Hz");

  rt.setPrefs({ pipIndicator: "Always" });
  target.setHeight(55.6667);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二\n120Hz");

  rt.state.views = rt.state.views.filter((view) => view !== target);
  rt.advance(1.0);
  assert.equal(textOf(rt, clock), "11:09\n12/31 星期四 冬月十二", "the marker goes away when the PiP window closes");
}

for (const [name, fn] of Object.entries({
  testInitialScanAndFormatting,
  testSystemSettersAndStyleGate,
  testPreferencesChineseWeekdayAndLunarTokens,
  testSwitchOffAndOn,
  testEmptyLunarFallsBack,
  testNetworkSpeedThirdLine,
  testNetworkSpeedDateLineAndTokens,
  testNetworkSpeedUnavailable,
  testThirdLineSpeedSelection,
  testThirdLinePipOnlyAndCombinations,
  testOwnStringReattach,
  testPipIndicatorThirdLine,
  testPipIndicatorDateLineFallback,
  testPipIndicatorModesAndTargetFilter,
})) {
  fn();
  console.log("ok -", name);
}

assert.ok(source.includes("{lunarShort}"));
assert.ok(source.includes("NSCalendarIdentifierChinese") === false);
assert.ok(source.includes('"chinese"'));
assert.ok(source.includes("components:fromDate:"));
assert.equal(pkg.version, "1.3.0");
const speedPref = pkg.prefs.find((row) => row.key === "netSpeedLayout");
assert.equal(speedPref.default, "Third line");
assert.deepEqual(speedPref.options, ["Off", "Third line", "Date line"]);
assert.ok(source.includes("{netSpeed}"));
assert.ok(source.includes("netSpeedLayout"));
assert.ok(source.includes("HUD_TEXT_RE"));
assert.ok(source.includes("using the built-in NetHUD as the speed source"));
const thirdLinePref = pkg.prefs.find((row) => row.key === "thirdLineSpeeds");
assert.equal(thirdLinePref.default, "Both");
assert.deepEqual(thirdLinePref.options, ["Both", "Upload only", "Download only", "None"]);
assert.ok(source.includes("thirdLineSpeedText"));
const pipPref = pkg.prefs.find((row) => row.key === "pipIndicator");
assert.equal(pipPref.default, "Hidden only");
assert.deepEqual(pipPref.options, ["Off", "Hidden only", "Always"]);
assert.ok(source.includes("SBPictureInPictureWindow"));
assert.ok(source.includes("com.yoroin.globalrefresh.store"));
assert.ok(source.includes("respondsToSelector:"));
assert.ok(!source.includes("_pipController"));
console.log("all 2nd Plus mock checks passed");
