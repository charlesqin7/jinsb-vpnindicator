// VPNIndicator for jinsb
// Colours the Wi-Fi and cellular signal icons green while a VPN is connected.
//
// The system still owns every signal view and stores its normal colours. We only
// answer the two colour getters with green while VPN is on, then ask the signal
// views to repaint when the state changes. When a VPN is off (or the tweak is
// switched off), the original getters run unchanged and the normal colours return.

const COLOR_CLASSES = ["STUIStatusBarSignalView", "_UIStatusBarSignalView"];

let enabled = true;
let vpnActive = false;
let green = null;
let greenDim = null;
let hooked = [];
let detectionReady = false;
let telephony = null;
let telephonyReads = false;
let aggregators = [];
let neClass = null;
let reported = false;
let detectionRetries = 0;

// ---------- colours ----------

function ensureColors() {
  if (green && greenDim) return true;
  try {
    const UIColor = cls("UIColor");
    if (!UIColor) return false;
    let color = null;
    if (UIColor.respondsToSelector_("systemGreenColor")) color = UIColor.systemGreenColor();
    if (!color) color = UIColor.colorWithRed_green_blue_alpha_(0.20, 0.85, 0.35, 1);
    if (!color) return false;
    green = color;
    greenDim = color.colorWithAlphaComponent_(0.35);
    if (!greenDim) greenDim = color;
    return true;
  } catch (e) {
    log("cannot make the green colour:", String(e));
    return false;
  }
}

function hookColorGetters(name) {
  if (hooked.indexOf(name) >= 0) return true;
  try {
    if (!cls(name)) return false;
  } catch (e) {
    return false;
  }

  let active = false;
  let inactive = false;
  try {
    active = hook(name, "activeColor", function (self, orig) {
      if (enabled && vpnActive && green) return green;
      return orig();
    });
  } catch (e) {
    log("hook", name, "activeColor:", String(e));
  }
  try {
    inactive = hook(name, "inactiveColor", function (self, orig) {
      if (enabled && vpnActive && greenDim) return greenDim;
      return orig();
    });
  } catch (e) {
    log("hook", name, "inactiveColor:", String(e));
  }

  if (active || inactive) {
    hooked.push(name);
    return true;
  }
  return false;
}

function installHooks() {
  let any = false;
  for (let i = 0; i < COLOR_CLASSES.length; i++) {
    if (hookColorGetters(COLOR_CLASSES[i])) any = true;
  }
  return any;
}

// ---------- VPN state ----------

function initDetection() {
  if (detectionReady) return;
  try {
    const T = cls("SBTelephonyManager");
    if (T) {
      try {
        if (T.respondsToSelector_("sharedTelephonyManager")) telephony = T.sharedTelephonyManager();
      } catch (e) {}
      if (!telephony) {
        try {
          if (T.respondsToSelector_("sharedInstance")) telephony = T.sharedInstance();
        } catch (e) {}
      }
      if (telephony) {
        try {
          telephonyReads = !!telephony.respondsToSelector_("isUsingVPNConnection");
        } catch (e) {
          telephonyReads = false;
        }
      }
    }
  } catch (e) {}

  const names = ["SBStatusBarStateAggregator", "STStatusBarStateAggregator"];
  for (let i = 0; i < names.length; i++) {
    try {
      const A = cls(names[i]);
      if (!A) continue;
      let agg = null;
      try {
        if (A.respondsToSelector_("sharedInstance")) agg = A.sharedInstance();
      } catch (e) {}
      if (!agg) {
        try {
          if (A.respondsToSelector_("sharedAggregator")) agg = A.sharedAggregator();
        } catch (e2) {}
      }
      if (agg) aggregators.push({ name: names[i], object: agg });
    } catch (e3) {}
  }

  // NEVPNManager is only a fallback for personal VPN configurations. The
  // SpringBoard telephony / StatusKit path above is the primary source.
  try {
    neClass = cls("NEVPNManager");
    if (!neClass) {
      const B = cls("NSBundle");
      if (B) {
        let bundle = null;
        try {
          bundle = B.bundleWithPath_("/System/Library/Frameworks/NetworkExtension.framework");
        } catch (e) {}
        if (bundle) {
          try { bundle.load(); } catch (e) {}
        }
        neClass = cls("NEVPNManager");
      }
    }
  } catch (e) {
    neClass = null;
  }

  if (!telephonyReads && !aggregators.length && !neClass) {
    if (detectionRetries++ === 0) log("VPNIndicator: no VPN state detector available yet, waiting");
    return;
  }
  detectionReady = true;
  log("VPNIndicator: detectors", telephonyReads ? "telephony" : "-",
      aggregators.length ? "statuskit(" + aggregators.length + ")" : "-",
      neClass ? "NetworkExtension" : "-",
      "| hooked", hooked.join(",") || "none");
}

function readTelephony() {
  if (!telephony || !telephonyReads) return null;
  try {
    return !!telephony.isUsingVPNConnection();
  } catch (e) {
    return null;
  }
}

let aggregatorDataShown = false;

function readAggregators() {
  for (let i = 0; i < aggregators.length; i++) {
    try {
      const agg = aggregators[i].object;
      let data = null;
      try {
        if (agg.respondsToSelector_("_statusBarData")) data = agg._statusBarData();
      } catch (e) {}
      if (!data) {
        try { data = agg.call("valueForKey:", "_data"); } catch (e) {}
      }
      if (!data) continue;
      let entry = null;
      try {
        if (data.respondsToSelector_("vpnEntry")) entry = data.vpnEntry();
      } catch (e) {}
      if (!entry) {
        try { entry = data.call("valueForKey:", "vpnEntry"); } catch (e) {}
      }
      if (!entry) continue;
      if (!aggregatorDataShown) {
        aggregatorDataShown = true;
        log("VPNIndicator: statuskit VPN entry found via", aggregators[i].name);
      }
      try {
        if (entry.respondsToSelector_("isEnabled")) return !!entry.isEnabled();
      } catch (e) {}
      try {
        if (entry.respondsToSelector_("boolValue")) return !!entry.boolValue();
      } catch (e) {}
    } catch (e) {}
  }
  return null;
}

function readNetworkExtension() {
  if (!neClass) return null;
  try {
    if (!neClass.respondsToSelector_("sharedManager")) return null;
    const manager = neClass.sharedManager();
    if (!manager || !manager.respondsToSelector_("connection")) return null;
    const connection = manager.connection();
    if (!connection || !connection.respondsToSelector_("status")) return null;
    const status = Number(connection.status());
    if (status === 3 || status === 4) return true;   // connected / reasserting
    if (status >= 0) return false;
  } catch (e) {}
  return null;
}

function readVPN() {
  const t = readTelephony();
  const s = readAggregators();
  const n = readNetworkExtension();
  let active = vpnActive;
  if (t === true || s === true || n === true) active = true;
  else if (t === false || s === false || n === false) active = false;
  return { active: active, t: t, s: s, n: n };
}

// ---------- repaint ----------

function repaint() {
  for (let i = 0; i < COLOR_CLASSES.length; i++) {
    let list = [];
    try {
      list = views(COLOR_CLASSES[i]);
    } catch (e) {
      continue;
    }
    for (let j = 0; j < list.length; j++) {
      const view = list[j];
      try {
        if (view.respondsToSelector_("_colorsDidChange")) view._colorsDidChange();
      } catch (e) {}
      try {
        if (view.respondsToSelector_("_updateActiveBars")) view._updateActiveBars();
      } catch (e) {}
      try { view.setNeedsLayout(); } catch (e) {}
    }
  }
}

function poll() {
  if (!detectionReady) return;
  const state = readVPN();
  if (!reported) {
    reported = true;
    log("VPN state:", state.active ? "on" : "off",
        "| telephony", String(state.t),
        "statuskit", String(state.s),
        "extension", String(state.n));
  }
  if (state.active !== vpnActive) {
    vpnActive = state.active;
    log("VPN", vpnActive ? "connected: signal icons green" : "disconnected: signal colours restored");
    repaint();
  }
}

// ---------- lifecycle ----------

let booted = false;

function boot() {
  if (booted) return;
  booted = true;
  ensureColors();
  installHooks();
  initDetection();
  poll();
  if (enabled) repaint();

  every(0.5, function () {
    if (!hooked.length) {
      const before = hooked.length;
      installHooks();
      if (hooked.length > before) {
        log("VPNIndicator: hooked", hooked.join(","));
        repaint();
      }
    }
    if (!detectionReady) initDetection();
    if (!green || !greenDim) {
      if (ensureColors() && vpnActive) repaint();
    }
    poll();
  });
}

onSwitch(function (on) {
  enabled = !!on;
  if (!on) {
    repaint();
    return;
  }
  if (!detectionReady) initDetection();
  poll();
  repaint();
});

after(0.3, boot);
