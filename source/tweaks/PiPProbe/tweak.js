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

function tryCall(obj, sel) {
  if (!obj) return null;
  try {
    const args = Array.prototype.slice.call(arguments, 2);
    return obj.call.apply(obj, [sel].concat(args));
  } catch (e) {
    return null;
  }
}

function kvc(obj, key) {
  return tryCall(obj, "valueForKey:", key);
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

function legacyBundle(vc) {
  const pip = kvc(vc, "_pipController");
  if (!pip) return null;

  const keys = ["_bundleIDForAppAnimatingPIPStartInBackground", "_bundleIDForAppRecentlyStoppingPIP"];
  for (let i = 0; i < keys.length; i++) {
    const value = kvc(pip, keys[i]);
    if (typeof value === "string" && value.length) return value;
  }

  const process = kvc(pip, "_pipProcess") || kvc(pip, "_applicationProcess");
  if (process) {
    let value = tryCall(process, "bundleIdentifier");
    if (typeof value !== "string" || !value.length) value = tryCall(process, "bundleID");
    if (typeof value !== "string" || !value.length) value = kvc(process, "bundleIdentifier") || kvc(process, "bundleID");
    if (typeof value === "string" && value.length) return value;
  }

  const adapter = kvc(pip, "_adapter");
  const pegasus = kvc(adapter, "_pegasusController");
  const activeApp = kvc(pegasus, "_activePictureInPictureApplication");
  const bundle = kvc(activeApp, "_bundleIdentifier");
  return typeof bundle === "string" && bundle.length ? bundle : null;
}

function compact(info) {
  const out = {};
  for (const key in info) {
    if (info[key] !== null && info[key] !== undefined) out[key] = info[key];
  }
  return out;
}

function inspectWindow(window) {
  const vc = tryCall(window, "rootViewController");
  let containerView = tryCall(vc, "viewIfLoaded");
  if (!containerView) containerView = tryCall(vc, "view");
  const content = tryCall(vc, "contentViewController");
  let contentView = tryCall(content, "viewIfLoaded");
  if (!contentView) contentView = tryCall(content, "view");

  let bundle = tryCall(vc, "bundleIdentifier");
  if (typeof bundle !== "string" || !bundle.length) bundle = kvc(vc, "bundleIdentifier");
  const legacy = legacyBundle(vc);
  const effective = (typeof bundle === "string" && bundle.length) ? bundle : legacy;
  let stashed = asBool(tryCall(vc, "isStashed"));
  if (stashed === null) stashed = asBool(tryCall(vc, "stashed"));

  return compact({
    bundle: typeof bundle === "string" && bundle.length ? bundle : null,
    legacyBundle: legacy,
    target: TARGET_BUNDLES.indexOf(effective) >= 0,
    pid: asNumber(tryCall(vc, "processIdentifier")),
    hidden: asBool(tryCall(window, "isHidden")),
    alpha: asNumber(tryCall(window, "alpha")),
    level: asNumber(tryCall(window, "windowLevel")),
    winFrame: asRect(tryCall(window, "frame")),
    winBounds: asRect(tryCall(window, "bounds")),
    vcFrame: asRect(tryCall(containerView, "frame")),
    vcBounds: asRect(tryCall(containerView, "bounds")),
    contentFrame: asRect(tryCall(contentView, "frame")),
    contentBounds: asRect(tryCall(contentView, "bounds")),
    contentHidden: asBool(tryCall(contentView, "isHidden")),
    contentAlpha: asNumber(tryCall(contentView, "alpha")),
    stashed: stashed,
    winDesc: asText(tryCall(window, "description"), 160),
    vcDesc: asText(tryCall(vc, "description"), 160),
    contentDesc: asText(tryCall(content, "description"), 120),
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
