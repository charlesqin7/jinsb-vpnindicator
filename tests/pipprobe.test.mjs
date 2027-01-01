// Node mock of the jinsb runtime pieces used by the temporary PiP Probe.
// Run: node tests/pipprobe.test.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "source/tweaks/PiPProbe/tweak.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "source/tweaks/PiPProbe/package.json"), "utf8"));

function viewBox(size) {
  return {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return ["bounds", "frame", "isHidden", "alpha", "description"].includes(args[0]);
      if (sel === "bounds") return [0, 0, size.width, size.height];
      if (sel === "frame") return [12, 34, size.width, size.height];
      if (sel === "isHidden") return false;
      if (sel === "alpha") return 1;
      if (sel === "description") return "UIView";
      throw new Error("view call " + sel);
    },
  };
}

function contentController(view) {
  return {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return ["viewIfLoaded", "view", "description"].includes(args[0]);
      if (sel === "viewIfLoaded" || sel === "view") return view;
      if (sel === "description") return "<AVPictureInPictureVideoCallViewController>";
      throw new Error("content call " + sel);
    },
  };
}

function containerController({ bundle, content, view, stashed = false }) {
  const available = {
    viewIfLoaded: true,
    view: true,
    contentViewController: true,
    isStashed: true,
    description: true,
    processIdentifier: true,
    bundleIdentifier: typeof bundle === "string",
  };
  return {
    call(sel, ...args) {
      if (sel === "respondsToSelector:") return !!available[args[0]];
      if (sel === "bundleIdentifier") {
        return bundle;
      }
      if (sel === "processIdentifier") return 4321;
      if (sel === "viewIfLoaded" || sel === "view") return view;
      if (sel === "contentViewController") return content;
      if (sel === "isStashed") return stashed;
      if (sel === "description") return "<SBPIPContainerViewController>";
      throw new Error("container call " + sel);
    },
  };
}

function pipWindow(bundle) {
  const size = { width: 300, height: 0.1 };
  const windowSize = { width: 300, height: 0.1 };
  const view = viewBox(size);
  const content = contentController(viewBox(windowSize));
  const vc = containerController({ bundle, content, view });
  const window = {
    hidden: false,
    alpha: 1,
    call(sel, ...args) {
      if (sel === "respondsToSelector:") {
        return ["rootViewController", "isHidden", "alpha", "windowLevel", "frame", "bounds", "description"].includes(args[0]);
      }
      if (sel === "rootViewController") return vc;
      if (sel === "isHidden") return this.hidden;
      if (sel === "alpha") return this.alpha;
      if (sel === "windowLevel") return 2000;
      if (sel === "frame") return [10, 20, 300, this.hidden ? 0.1 : windowSize.height];
      if (sel === "bounds") return [0, 0, 300, this.hidden ? 0.1 : windowSize.height];
      if (sel === "description") return "<SBPictureInPictureWindow>";
      throw new Error("window call " + sel);
    },
    setHeight(height) {
      size.height = height;
      windowSize.height = height;
    },
    setHidden(hidden) {
      this.hidden = hidden;
    },
  };
  return window;
}

function createRuntime(options = {}) {
  const state = {
    now: 0,
    logs: [],
    timers: [],
    windows: options.windows || [],
    classes: { SBPictureInPictureWindow: {} },
  };
  const sandbox = {
    Date: { now: () => state.now * 1000 },
    log(...args) { state.logs.push(args.map(String).join(" ")); },
    cls(name) { return state.classes[name] || null; },
    views(name) { return name === "SBPictureInPictureWindow" ? state.windows : []; },
    after(seconds, fn) { state.timers.push({ at: state.now + seconds, every: null, fn }); },
    every(seconds, fn) { state.timers.push({ at: state.now + seconds, every: seconds, fn }); },
    pref() { return undefined; },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "PiPProbe/tweak.js" });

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
  return { state, advance };
}

function infos(rt) {
  return rt.state.logs
    .filter((line) => line.startsWith("PiP Probe: {"))
    .map((line) => JSON.parse(line.slice("PiP Probe: ".length)));
}

function testLogsTargetAndChanges() {
  const rt = createRuntime({ windows: [] });
  rt.advance(0.6);
  assert.ok(rt.state.logs.some((line) => line.includes("windows=0")));
  assert.ok(rt.state.logs.some((line) => line.includes("no PiP window")));

  const target = pipWindow("com.yoroin.globalrefresh");
  rt.state.windows.push(target);
  rt.advance(0.5);
  let entries = infos(rt);
  assert.ok(entries.some((info) => info.bundle === "com.yoroin.globalrefresh" && info.target === true));
  assert.ok(rt.state.logs.some((line) => line.includes("windows=1") && line.includes("target=1")));
  const hiddenSample = entries.find((info) => info.bundle === "com.yoroin.globalrefresh");
  assert.equal(hiddenSample.contentBounds[2], 300);
  assert.equal(hiddenSample.contentBounds[3], 0.1);
  assert.equal(hiddenSample.contentHidden, false);
  assert.equal(hiddenSample.alpha, 1);
  assert.equal(hiddenSample.level, 2000);

  target.setHeight(180);
  rt.advance(1.0);
  entries = infos(rt);
  assert.ok(entries.some((info) => info.contentBounds && info.contentBounds[3] === 180));

  const beforeHeartbeat = rt.state.logs.filter((line) => line.includes("PiP Probe: heartbeat")).length;
  rt.advance(4.0);
  assert.ok(rt.state.logs.filter((line) => line.includes("PiP Probe: heartbeat")).length > beforeHeartbeat);

  rt.state.windows.length = 0;
  rt.advance(1.0);
  assert.ok(rt.state.logs.filter((line) => line.includes("windows=0")).length >= 2);
}

function testBothBundleIDsAndOtherApps() {
  const windows = [
    pipWindow("com.yoroin.globalrefresh.store"),
    pipWindow("com.tencent.ig"),
  ];
  const rt = createRuntime({ windows });
  rt.advance(0.6);
  const entries = infos(rt);
  assert.equal(entries.length, 2);
  assert.ok(entries.some((info) => info.bundle === "com.yoroin.globalrefresh.store" && info.target === true));
  assert.ok(entries.some((info) => info.bundle === "com.tencent.ig" && info.target === false));
  assert.ok(rt.state.logs.some((line) => line.includes("windows=2") && line.includes("target=1")));
}

function testMissingBundleIdentifierIsSafe() {
  const rt = createRuntime({ windows: [pipWindow(null)] });
  rt.advance(0.6);
  const entry = infos(rt)[0];
  assert.equal(entry.bundle, undefined);
  assert.equal(entry.target, false);
  assert.equal(entry.level, 2000, "other safe window fields are still logged");
}

function testMissingFieldsDoNotThrow() {
  const empty = { call() { throw new Error("empty"); } };
  const rt = createRuntime({ windows: [empty] });
  assert.doesNotThrow(() => rt.advance(0.6));
  assert.ok(rt.state.logs.some((line) => line.startsWith("PiP Probe: {")));
}

for (const [name, fn] of Object.entries({
  testLogsTargetAndChanges,
  testBothBundleIDsAndOtherApps,
  testMissingBundleIdentifierIsSafe,
  testMissingFieldsDoNotThrow,
})) {
  fn();
  console.log("ok -", name);
}

assert.equal(pkg.id, "com.charlesqin7.pipprobe");
assert.equal(pkg.version, "1.0.1");
assert.equal(pkg.section, "Diagnostics");
assert.ok(pkg.prefs.some((row) => row.kind === "note" && row.title.includes("运行中-已隐藏")));
assert.ok(source.includes("SBPictureInPictureWindow"));
assert.ok(source.includes("com.yoroin.globalrefresh.store"));
assert.ok(source.includes("contentBounds"));
assert.ok(source.includes("bundleIdentifier"));
assert.ok(source.includes("respondsToSelector:"));
assert.ok(!source.includes('"valueForKey:"'), "no remote KVC calls");
console.log("all PiP Probe mock checks passed");
