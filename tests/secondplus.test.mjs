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
    windowValue: { window: true },
    superviewValue: { superview: true },
    _hash: nextHash++,
    text() { return this.textValue; },
    hash() { return this._hash; },
    numberOfLines() { return this.numberOfLinesValue; },
    textAlignment() { return this.alignmentValue; },
    setNumberOfLines_(n) { this.numberOfLinesValue = n; },
    setTextAlignment_(a) { this.alignmentValue = a; },
    window() { return this.windowValue; },
    superview() { return this.superviewValue; },
    setAttributedText_(attr) {
      this.attributedValue = attr;
      this.textValue = attr ? String(attr.string()) : "";
    },
  };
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
    whenGone() {},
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

  function systemApplyStyle(view) {
    return invokeVoid(view, "applyStyleAttributes:", [{ style: true }], () => {});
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
  assert.equal(rt.systemApplyStyle(view), false);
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

for (const [name, fn] of Object.entries({
  testInitialScanAndFormatting,
  testSystemSettersAndStyleGate,
  testPreferencesChineseWeekdayAndLunarTokens,
  testSwitchOffAndOn,
  testEmptyLunarFallsBack,
})) {
  fn();
  console.log("ok -", name);
}

assert.ok(source.includes("{lunarShort}"));
assert.ok(source.includes("NSCalendarIdentifierChinese") === false);
assert.ok(source.includes('"chinese"'));
assert.ok(source.includes("components:fromDate:"));
console.log("all 2nd Plus mock checks passed");
