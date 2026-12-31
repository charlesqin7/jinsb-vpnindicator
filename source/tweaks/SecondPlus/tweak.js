// 2nd Plus for jinsb
// A standalone script port of jinsb's built-in 2nd: the time on the first line and
// the date on the second line under the status bar clock.
//
// The date pattern is a Unicode date pattern (yyyy, MM, dd, HH, mm, ss, EEEE, ...)
// with these extra Chinese tokens:
//   {weekday}     星期四
//   {weekdayShort} 周四
//   {lunar}       丙午年冬月十二
//   {lunarYear}   丙午年
//   {lunarMonth}  冬月（闰月前有“闰”）
//   {lunarDay}    十二
//   {lunarShort}  冬月十二
//
// Date formatting happens in this app with Foundation (NSDateFormatter/NSCalendar);
// the resulting attributed string is set on SpringBoard's STUIStatusBarStringView.

const CLOCK_CLASS = "STUIStatusBarStringView";
const DEFAULT_TIME_FORMAT = "HH:mm";
const DEFAULT_DATE_FORMAT = "M/d {weekday} {lunarShort}";
const CLOCK_RE = /^[\p{L}.\p{Z}]{0,8}\d{1,2}[:.]\d{2}([:.]\d{2})?[\p{L}.\p{Z}]{0,8}$/u;
const TOKEN_RE = /\{(weekdayShort|weekday|lunarShort|lunarYear|lunarMonth|lunarDay|lunar)\}/g;

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const WEEKDAYS_SHORT = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const STEMS = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES = "子丑寅卯辰巳午未申酉戌亥";
const LUNAR_YEARS = [];
for (let i = 0; i < 60; i++) LUNAR_YEARS.push(STEMS.charAt(i % 10) + BRANCHES.charAt(i % 12));
const LUNAR_MONTHS = ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"];
const LUNAR_DAYS = [
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
];

let enabled = true;
let hour = DEFAULT_TIME_FORMAT;
let datePattern = DEFAULT_DATE_FORMAT;
let timeSize = 15;
let dateSize = 8;
let timeWeight = 0.3;

let timeFormatter = null;
let dateFormatter = null;
let chineseCalendar = null;

const tracked = new Map();        // remote view hash -> { view, lines, alignment }
let lastPlain = null;
let hooksReady = false;
let booted = false;
const warned = {};

function warnOnce(key, message) {
  if (warned[key]) return;
  warned[key] = true;
  log("2nd Plus: " + message);
}

// ---------- preferences ----------

function loadSettings() {
  const t = pref("timeFormat");
  const d = pref("dateFormat");
  hour = (typeof t === "string" && t.length) ? t : DEFAULT_TIME_FORMAT;
  datePattern = (typeof d === "string" && d.length) ? d : DEFAULT_DATE_FORMAT;

  const ts = Number(pref("timeSize"));
  const ds = Number(pref("dateSize"));
  timeSize = (ts >= 4 && ts <= 40) ? ts : 15;
  dateSize = (ds >= 4 && ds <= 30) ? ds : 8;

  switch (String(pref("timeWeight") || "Semibold")) {
    case "Regular": timeWeight = 0; break;
    case "Medium": timeWeight = 0.23; break;
    case "Bold": timeWeight = 0.4; break;
    default: timeWeight = 0.3; break;
  }
}

function resetFormatters() {
  timeFormatter = null;
  dateFormatter = null;
  chineseCalendar = null;
}

function setupFormatters() {
  if (timeFormatter && dateFormatter) return true;
  try {
    const DF = cls("NSDateFormatter");
    const Locale = cls("NSLocale");
    const TZ = cls("NSTimeZone");
    const Cal = cls("NSCalendar");
    if (!DF) return false;

    let tz = null;
    try { if (TZ) tz = TZ.call("localTimeZone"); } catch (e) {}
    let gregorian = null;
    try { if (Cal) gregorian = Cal.call("calendarWithIdentifier:", "gregorian"); } catch (e) {}

    if (!timeFormatter) {
      timeFormatter = DF.alloc().call("init");
      try {
        if (Locale && Locale.respondsToSelector_("autoupdatingCurrentLocale")) {
          timeFormatter.setLocale_(Locale.call("autoupdatingCurrentLocale"));
        }
      } catch (e) {}
      try { if (tz) timeFormatter.setTimeZone_(tz); } catch (e) {}
      try { if (gregorian) timeFormatter.setCalendar_(gregorian); } catch (e) {}
    }

    if (!dateFormatter) {
      dateFormatter = DF.alloc().call("init");
      try {
        if (Locale) dateFormatter.setLocale_(Locale.call("localeWithLocaleIdentifier:", "zh_CN"));
      } catch (e) {}
      try { if (tz) dateFormatter.setTimeZone_(tz); } catch (e) {}
      try { if (gregorian) dateFormatter.setCalendar_(gregorian); } catch (e) {}
    }

    if (!chineseCalendar) {
      if (Cal) {
        try { chineseCalendar = Cal.call("calendarWithIdentifier:", "chinese"); } catch (e) {}
        if (!chineseCalendar) {
          try { chineseCalendar = Cal.alloc().call("initWithCalendarIdentifier:", "chinese"); } catch (e) {}
        }
        try { if (chineseCalendar && tz) chineseCalendar.setTimeZone_(tz); } catch (e) {}
      }
    }
    return true;
  } catch (e) {
    warnOnce("formatter", "cannot create date formatters: " + e);
    return false;
  }
}

// ---------- Chinese weekday and lunar date ----------

function lunarValues(nsDate) {
  try {
    if (!chineseCalendar) return null;
    const comps = chineseCalendar.call("components:fromDate:", 28, nsDate); // year | month | day
    if (!comps) return null;
    const y = Number(comps.year());
    const m = Number(comps.month());
    const d = Number(comps.day());
    if (!(y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= 30)) return null;

    let leap = false;
    try {
      if (comps.respondsToSelector_("isLeapMonth")) leap = !!comps.isLeapMonth();
    } catch (e) {}
    if (!leap) {
      try {
        if (comps.respondsToSelector_("leapMonth")) leap = !!comps.leapMonth();
      } catch (e) {}
    }

    const yi = ((y - 1) % 60 + 60) % 60;
    const yearName = LUNAR_YEARS[yi] + "年";
    const monthName = (leap ? "闰" : "") + LUNAR_MONTHS[m - 1];
    const dayName = LUNAR_DAYS[d - 1];
    return {
      lunar: yearName + monthName + dayName,
      lunarYear: yearName,
      lunarMonth: monthName,
      lunarDay: dayName,
      lunarShort: monthName + dayName,
    };
  } catch (e) {
    warnOnce("lunar", "lunar calendar failed: " + e);
    return null;
  }
}

function tokenValues(now, lunar) {
  const wd = now.getDay();
  return {
    weekday: WEEKDAYS[wd] || "",
    weekdayShort: WEEKDAYS_SHORT[wd] || "",
    lunar: lunar ? lunar.lunar : "",
    lunarYear: lunar ? lunar.lunarYear : "",
    lunarMonth: lunar ? lunar.lunarMonth : "",
    lunarDay: lunar ? lunar.lunarDay : "",
    lunarShort: lunar ? lunar.lunarShort : "",
  };
}

function prepareDatePattern(pattern, values) {
  const placeholders = [];
  const prepared = pattern.replace(TOKEN_RE, function (match, key) {
    const index = placeholders.length;
    const holder = "\uE000" + index + "\uE001";
    placeholders.push({ holder: holder, value: values[key] == null ? "" : String(values[key]) });
    return holder;
  });
  return { pattern: prepared, placeholders: placeholders };
}

function fillDatePattern(text, placeholders) {
  let out = text;
  for (let i = 0; i < placeholders.length; i++) {
    out = out.split(placeholders[i].holder).join(placeholders[i].value);
  }
  return out;
}

function formatNow() {
  if (!setupFormatters()) return null;
  const nsDate = cls("NSDate").call("date");
  if (!nsDate) return null;
  const now = new Date();

  timeFormatter.setDateFormat_(hour);
  const timeText = String(timeFormatter.call("stringFromDate:", nsDate));

  const values = tokenValues(now, lunarValues(nsDate));
  const prepared = prepareDatePattern(datePattern, values);
  dateFormatter.setDateFormat_(prepared.pattern);
  let dateText = String(dateFormatter.call("stringFromDate:", nsDate));
  dateText = fillDatePattern(dateText, prepared.placeholders);

  return { time: timeText, date: dateText, plain: timeText + "\n" + dateText };
}

// ---------- attributed clock string ----------

function makeFont(size, weight) {
  const UIFont = cls("UIFont");
  if (!UIFont) return null;
  try {
    const font = UIFont.call("systemFontOfSize:weight:", size, weight);
    if (font) return font;
  } catch (e) {}
  try { return UIFont.systemFontOfSize_(size); } catch (e) {}
  return null;
}

function buildAttributed(parts) {
  const M = cls("NSMutableAttributedString");
  if (!M) return null;
  const combined = parts.time + "\n" + parts.date;
  let attributed = null;
  try {
    attributed = M.alloc().call("initWithString:", combined);
  } catch (e) {
    warnOnce("attributed", "cannot make the clock string: " + e);
    return null;
  }
  if (!attributed) return null;

  const timeFont = makeFont(timeSize, timeWeight);
  const dateFont = makeFont(dateSize, 0);
  try {
    if (timeFont) attributed.call("addAttribute:value:range:", "NSFont", timeFont, [0, parts.time.length]);
  } catch (e) {}
  try {
    if (dateFont && parts.date.length) {
      attributed.call("addAttribute:value:range:", "NSFont", dateFont, [parts.time.length + 1, parts.date.length]);
    }
  } catch (e) {}
  return attributed;
}

// ---------- clock views ----------

function textOf(view) {
  try {
    const text = view.text();
    if (text !== null && text !== undefined) return String(text);
  } catch (e) {}
  return "";
}

function isClock(text) {
  if (typeof text !== "string") return false;
  return text.length >= 4 && text.length <= 20 && CLOCK_RE.test(text);
}

function keyOf(view) {
  try { return view.hash(); } catch (e) { return null; }
}

function isTracked(view) {
  const key = keyOf(view);
  return key !== null && tracked.has(key);
}

function applyTimeString(view) {
  let key = keyOf(view);
  if (key === null) return false;
  const parts = formatNow();
  if (!parts) return false;
  const attributed = buildAttributed(parts);
  if (!attributed) return false;

  if (!tracked.has(key)) {
    let lines = 1;
    let alignment = 1;
    try { lines = Number(view.numberOfLines()); } catch (e) {}
    try { alignment = Number(view.textAlignment()); } catch (e) {}
    tracked.set(key, { view: view, lines: lines, alignment: alignment });
  } else {
    tracked.get(key).view = view;
  }

  try {
    view.setNumberOfLines_(2);
    view.setTextAlignment_(1);
    view.setAttributedText_(attributed);
    return true;
  } catch (e) {
    warnOnce("apply", "cannot set the status bar clock: " + e);
    return false;
  }
}

function refreshTracked(attributed) {
  tracked.forEach(function (rec, key) {
    const view = rec.view;
    let alive = false;
    try { alive = !!(view.window() || view.superview()); } catch (e) { alive = false; }
    if (!alive) {
      tracked.delete(key);
      return;
    }
    try {
      view.setNumberOfLines_(2);
      view.setTextAlignment_(1);
      view.setAttributedText_(attributed);
    } catch (e) {
      tracked.delete(key);
    }
  });
}

function restoreLayout() {
  tracked.forEach(function (rec) {
    try { if (rec.lines >= 1) rec.view.setNumberOfLines_(rec.lines); } catch (e) {}
    try { rec.view.setTextAlignment_(rec.alignment); } catch (e) {}
  });
}

function tickRefresh() {
  if (!enabled) return;
  if (!hooksReady) installHooks();
  const parts = formatNow();
  if (!parts) return;
  if (lastPlain === parts.plain) return;
  lastPlain = parts.plain;
  const attributed = buildAttributed(parts);
  if (attributed) refreshTracked(attributed);
}

function scanForClocks() {
  if (!enabled) return;
  let list = [];
  try { list = views(CLOCK_CLASS); } catch (e) { return; }
  for (let i = 0; i < list.length; i++) {
    const view = list[i];
    try {
      if (!isTracked(view) && isClock(textOf(view))) applyTimeString(view);
    } catch (e) {}
  }
}

// ---------- hooks ----------

function installHooks() {
  if (hooksReady) return true;
  try {
    if (!cls(CLOCK_CLASS)) return false;
  } catch (e) {
    return false;
  }

  try {
    hook(CLOCK_CLASS, "applyStyleAttributes:", function (self, orig, attributes) {
      if (!enabled) {
        orig(attributes);
        return;
      }
      if (isTracked(self) || isClock(textOf(self))) return true;  // keep our clock text and fonts
      orig(attributes);
    });
  } catch (e) {
    warnOnce("hook-apply", "applyStyleAttributes: " + e);
  }

  try {
    hook(CLOCK_CLASS, "setText:", function (self, orig, text) {
      if (enabled && isClock(typeof text === "string" ? text : String(text))) {
        if (applyTimeString(self)) return true;
        orig(text);
        return;
      }
      orig(text);
    });
  } catch (e) {
    warnOnce("hook-text", "setText: " + e);
  }

  try {
    hook(CLOCK_CLASS, "setAttributedText:", function (self, orig, text) {
      if (enabled) {
        let plain = "";
        try { plain = String(text.string()); } catch (e) {
          try { plain = String(text); } catch (e2) {}
        }
        if (isClock(plain)) {
          if (applyTimeString(self)) return true;
          orig(text);
          return;
        }
      }
      orig(text);
    });
  } catch (e) {
    warnOnce("hook-attributed", "setAttributedText: " + e);
  }

  try {
    hook(CLOCK_CLASS, "didMoveToWindow", function (self, orig) {
      orig();
      if (enabled && self.window() && self.numberOfLines() === 2) applyTimeString(self);
    });
  } catch (e) {
    warnOnce("hook-window", "didMoveToWindow: " + e);
  }

  hooksReady = true;
  return true;
}

// ---------- lifecycle ----------

function boot() {
  if (booted) return;
  booted = true;
  loadSettings();
  installHooks();
  log("2nd Plus: " + (hooksReady ? "ready" : "clock view not found yet") + " | dateFormat=" + datePattern);

  after(0.5, function () {
    if (!enabled) return;
    scanForClocks();
    tickRefresh();
  });
  every(1, tickRefresh);
}

onPrefs(function () {
  loadSettings();
  resetFormatters();
  lastPlain = null;
  if (enabled) {
    scanForClocks();
    tickRefresh();
  }
});

onSwitch(function (on) {
  enabled = !!on;
  if (!enabled) {
    restoreLayout();
    return;
  }
  loadSettings();
  resetFormatters();
  lastPlain = null;
  installHooks();
  scanForClocks();
  tickRefresh();
});

after(0.3, boot);
