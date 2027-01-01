// PiP Probe for jinsb - temporary diagnostic.
//
// GlobalRefresh-PiP (https://github.com/Yoroin/GlobalRefresh-PiP) reports
// "running / hidden" from its own picture-in-picture controller and height.
// SpringBoard also knows about each PiP window: SBPictureInPictureWindow has an
// SBPIPContainerViewController whose bundleIdentifier names the owning app.
// This probe only records what those windows expose, so the real status-bar
// indicator can be built with values confirmed on iOS 27.
//
// It does not draw anything and does not modify the PiP window.

const PIP_WINDOW_CLASS = "SBPictureInPictureWindow";
const TARGET_BUNDLES = [
  "com.yoroin.globalrefresh",        // source / self-signed build
  "com.yoroin.globalrefresh.store",  // App Store build
];
const POLL_SECONDS = 1.0;
const HEARTBEAT_MS = 3000;

let lastSignature = null;
let lastLoggedAt = 0;
let sampleCount = 0;

// Only ever send messages a remote object says it implements. A remote
// NSUnknownKeyException (valueForKey: with a missing key) is not catchable from
// JavaScript: it escapes on SpringBoard's main thread and aborts SpringBoard.
// PiP Probe 1.0.0 did use valueForKey:; 1.0.1 removes all KVC.
function responds(obj, sel) {
  if (!obj) return false;
  try {
    return !!obj.call("respondsToSelector:", sel);
  } catch (e) {
    return false;
  }
}

function callIf(obj, sel) {
  if (!responds(obj, sel)) return null;
  try {
    const args = Array.prototype.slice.call(arguments, 2);
    return obj.call.apply(obj, [sel].concat(args));
  } catch (e) {
    return null;
  }
}

function asNumber(value) {
  return typeof value === "number" && isFinite(value) ? value : null;
}

function asBool(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return !!value;
  return null;
}

function asText(value, limit) {
  if (typeof value !== "string") return null;
  if (limit && value.length > limit) return value.slice(0, limit) + "…";
  return value;
}

function asRect(value) {
  if (!value || value.length < 4) return null;
  const numbers = [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3])];
  for (let i = 0; i < numbers.length; i++) if (!isFinite(numbers[i])) return null;
  return numbers;
}

function compact(info) {
  const out = {};
  for (const key in info) {
    if (info[key] !== null && info[key] !== undefined) out[key] = info[key];
  }
  return out;
}

function inspectWindow(window) {
  const vc = callIf(window, "rootViewController");
  // Do not force-load a view during PiP startup/teardown; inspect it only if
  // the view is already loaded.
  const containerView = callIf(vc, "viewIfLoaded");
  const content = callIf(vc, "contentViewController");
  const contentView = callIf(content, "viewIfLoaded");

  const bundle = callIf(vc, "bundleIdentifier");
  let stashed = asBool(callIf(vc, "isStashed"));
  if (stashed === null) stashed = asBool(callIf(vc, "stashed"));

  return compact({
    bundle: typeof bundle === "string" && bundle.length ? bundle : null,
    target: typeof bundle === "string" && TARGET_BUNDLES.indexOf(bundle) >= 0,
    pid: asNumber(callIf(vc, "processIdentifier")),
    hidden: asBool(callIf(window, "isHidden")),
    alpha: asNumber(callIf(window, "alpha")),
    level: asNumber(callIf(window, "windowLevel")),
    winFrame: asRect(callIf(window, "frame")),
    winBounds: asRect(callIf(window, "bounds")),
    vcFrame: asRect(callIf(containerView, "frame")),
    vcBounds: asRect(callIf(containerView, "bounds")),
    contentFrame: asRect(callIf(contentView, "frame")),
    contentBounds: asRect(callIf(contentView, "bounds")),
    contentHidden: asBool(callIf(contentView, "isHidden")),
    contentAlpha: asNumber(callIf(contentView, "alpha")),
    stashed: stashed,
    winDesc: asText(callIf(window, "description"), 160),
    vcDesc: asText(callIf(vc, "description"), 160),
    contentDesc: asText(callIf(content, "description"), 120),
  });
}

function sample() {
  let windows = [];
  try {
    windows = views(PIP_WINDOW_CLASS) || [];
  } catch (e) {
    windows = [];
  }

  const infos = [];
  for (let i = 0; i < windows.length; i++) infos.push(inspectWindow(windows[i]));
  const signature = JSON.stringify(infos);
  const now = Date.now();
  const changed = signature !== lastSignature;
  const hasWindows = infos.length > 0;
  const heartbeatDue = hasWindows && now - lastLoggedAt >= HEARTBEAT_MS;
  if (!changed && !heartbeatDue) return;

  let targets = 0;
  for (let i = 0; i < infos.length; i++) if (infos[i].target) targets++;
  sampleCount++;

  log("PiP Probe: " + (changed ? "change" : "heartbeat") + " #" + sampleCount
      + " | windows=" + infos.length + " | target=" + targets
      + " | SBPictureInPictureWindow=" + (cls(PIP_WINDOW_CLASS) ? "loaded" : "missing"));
  if (!infos.length) log("PiP Probe: no PiP window in SpringBoard's windows");
  for (let i = 0; i < infos.length; i++) log("PiP Probe: " + JSON.stringify(infos[i]));

  lastSignature = signature;
  lastLoggedAt = now;
}

after(0.5, function () {
  sample();
});
every(POLL_SECONDS, function () {
  sample();
});
