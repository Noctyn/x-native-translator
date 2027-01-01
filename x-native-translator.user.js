// ==UserScript==
// @name         Twitter/X 原生翻译 (悬停 / 自动 Grok AI 翻译)
// @namespace    https://github.com/Noctyn/x-native-translator
// @homepageURL  https://github.com/Noctyn/x-native-translator
// @supportURL   https://github.com/Noctyn/x-native-translator/issues
// @updateURL    https://raw.githubusercontent.com/Noctyn/x-native-translator/main/x-native-translator.user.js
// @downloadURL  https://raw.githubusercontent.com/Noctyn/x-native-translator/main/x-native-translator.user.js
// @version      3.6.2
// @description  悬停推文即刻调用 X 官方 Grok AI 翻译，并支持可选「自动翻译」；默认双语对照、极简竖线、全动画，零第三方 API Key，超快极简顺滑
// @author       Noctyn
// @license      MIT
// @match        https://x.com/*
// @match        https://twitter.com/*
// @icon         https://x.com/favicon.ico
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// ==/UserScript==

(() => {
  // src/constants.js
  var VERSION = typeof GM_info !== "undefined" && GM_info?.script?.version || (true ? "3.6.2" : "3.5.0");
  var rootEl = typeof document !== "undefined" ? document.documentElement : null;
  var TEXT_SEL = '[data-testid="tweetText"], article div.whitespace-pre-wrap[dir="auto"]:not(.xt-orig-mirror)';
  var BIO_SEL = '[data-testid="UserDescription"]';
  var NEW_BIO_SEL = 'main div.whitespace-pre-wrap.wrap-anywhere[dir="auto"]:not(.letterforms-chirp):not(.xt-orig-mirror)';
  var HOVER_SEL = ':is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side])';
  var CELL_SEL = '[data-testid="UserCell"]';
  var QUOTE_BOX_SEL = '[role="link"], .embedded-tweet';
  var OWN_SEL = ".xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn, .xt-orig-mirror";
  var COMPOSER_EXCL_SEL = "form, [data-composer], .xt-box, .xt-orig-mirror, .xt-overlay";
  var EASE = "cubic-bezier(.22, 1, .36, 1)";
  var CLAMP_HEIGHT = 220;
  var CFG_KEY = "xt_config_v2";
  var CACHE_KEY = "xt_cache_v1";
  var QID_KEY = "xt_qid_v1";
  var MODES = ["replace", "bilingual", "original"];
  var MODE_TO_VIEW = { replace: "translation", bilingual: "bilingual", original: "original" };
  var MOTION_LEVELS = ["off", "medium", "full"];
  var DEFAULTS = Object.freeze({
    style: "minimal",
    // 'quote' 色条引述 | 'card' 轻盈卡片 | 'minimal' 极简竖线
    mode: "bilingual",
    // 推文显示方式：'replace' 译文 | 'bilingual' 对照 | 'original' 原文
    bioMode: "bilingual",
    // 主页简介显示
    hoverCardMode: "bilingual",
    // 悬浮名片显示
    delay: 200,
    // 悬停触发延迟 (ms)
    targetLang: "None",
    // 'None' = 跟随 X 界面语言
    triggerKey: "none",
    // 'none' 直接悬停 | 'alt' | 'ctrl' | 'shift'
    skipSame: true,
    // 跳过已是目标语言的推文
    preferNative: true,
    // 优先触发推特自带的「显示翻译」按钮 (接管开启时无效)
    takeoverNative: false,
    // 统一接管官方原生翻译样式 (实验性，默认关闭以保证极致顺滑)
    autoExpand: true,
    // 手动翻译前自动展开长推文
    translateProfileBio: true,
    // 自动翻译个人资料主页简介
    translateHoverCard: true,
    // 自动翻译悬浮名片 (HoverCard) 弹窗
    autoTranslate: false,
    // 自动翻译：滚动浏览时自动翻译视野内的帖子
    autoScope: "all",
    // 'all' 时间线与详情页 | 'detail' 仅帖子详情页
    persistCache: true,
    // 持久化译文缓存，刷新页面后无需重新请求
    compactHeader: false,
    // 紧凑顶栏：未悬停时淡化/收起顶栏控件，提升刷时间线沉浸感
    motion: "full"
    // 动效档位：'off' 无动画 | 'medium' 中等 | 'full' 全动画
  });
  var BOOL_KEYS = [
    "skipSame",
    "preferNative",
    "takeoverNative",
    "autoExpand",
    "translateProfileBio",
    "translateHoverCard",
    "autoTranslate",
    "persistCache",
    "compactHeader"
  ];
  var STYLE_OPTIONS = [
    ["quote", "色条引述"],
    ["card", "轻盈卡片"],
    ["minimal", "极简竖线"]
  ];
  var MODE_OPTIONS = [
    ["replace", "译文"],
    ["bilingual", "对照"],
    ["original", "原文"]
  ];
  var MOTION_OPTIONS = [
    ["off", "无动画"],
    ["medium", "中等"],
    ["full", "全动画"]
  ];
  var MOTION_LABELS = { off: "无动画", medium: "中等动画", full: "全动画" };
  var LANG_OPTIONS = [
    ["None", "跟随 X 界面语言"],
    ["zh", "简体中文"],
    ["zh-Hant", "繁體中文"],
    ["en", "English"],
    ["ja", "日本語"],
    ["ko", "한국어"],
    ["es", "Español"],
    ["fr", "Français"],
    ["de", "Deutsch"],
    ["ru", "Русский"]
  ];
  var TRIGGER_OPTIONS = [
    ["none", "鼠标直接悬停"],
    ["alt", "按住 Alt + 悬停"],
    ["ctrl", "按住 Ctrl + 悬停"],
    ["shift", "按住 Shift + 悬停"]
  ];
  var AUTO_SCOPE_OPTIONS = [
    ["all", "时间线与详情页"],
    ["detail", "仅帖子详情页"]
  ];

  // src/config.js
  function readStore(key, fallback) {
    try {
      if (typeof GM_getValue === "function") return GM_getValue(key, fallback);
    } catch (_) {
    }
    try {
      const v = localStorage.getItem(key);
      return v !== null ? JSON.parse(v) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function writeStore(key, value) {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(key, value);
        return;
      }
    } catch (_) {
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
    }
  }
  var oneOf = (v, list, fallback) => list.includes(v) ? v : fallback;
  function normalizeMotion(v, fallback) {
    if (v === true) return "full";
    if (v === false) return "off";
    return oneOf(v, MOTION_LEVELS, fallback);
  }
  function sanitize(input) {
    const raw = {};
    if (input && typeof input === "object") {
      for (const [k, v] of Object.entries(input)) if (v !== void 0 && v !== null) raw[k] = v;
    }
    const c = { ...DEFAULTS, ...raw };
    c.style = oneOf(c.style, STYLE_OPTIONS.map((o) => o[0]), DEFAULTS.style);
    c.mode = oneOf(c.mode, MODES, DEFAULTS.mode);
    c.bioMode = oneOf(raw.bioMode, MODES, c.mode);
    c.hoverCardMode = oneOf(raw.hoverCardMode, MODES, c.mode);
    const d = Number(c.delay);
    c.delay = Number.isFinite(d) ? Math.min(1e3, Math.max(0, Math.round(d))) : DEFAULTS.delay;
    c.targetLang = oneOf(c.targetLang, LANG_OPTIONS.map((o) => o[0]), "None");
    c.triggerKey = oneOf(c.triggerKey, TRIGGER_OPTIONS.map((o) => o[0]), "none");
    c.autoScope = oneOf(c.autoScope, AUTO_SCOPE_OPTIONS.map((o) => o[0]), "all");
    c.motion = normalizeMotion(c.motion, DEFAULTS.motion);
    if (raw.translateBio !== void 0 && raw.translateProfileBio === void 0 && raw.translateHoverCard === void 0) {
      c.translateProfileBio = !!raw.translateBio;
      c.translateHoverCard = !!raw.translateBio;
    }
    for (const k of BOOL_KEYS) c[k] = !!c[k];
    return c;
  }
  function loadConfig() {
    const saved = readStore(CFG_KEY, null);
    if (saved && typeof saved === "object") return sanitize(saved);
    return sanitize({
      mode: readStore("xt_display_mode", void 0),
      delay: readStore("xt_hover_delay", void 0),
      targetLang: readStore("xt_target_lang", void 0)
    });
  }
  var config = loadConfig();
  var saveConfig = () => writeStore(CFG_KEY, config);

  // src/dom.js
  var stopEvt = (e) => e.stopPropagation();
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var debounce = (fn, ms, maxWait) => {
    let t = 0;
    let lastCall = 0;
    return (...args) => {
      const now = Date.now();
      if (!lastCall) lastCall = now;
      clearTimeout(t);
      if (maxWait && now - lastCall >= maxWait) {
        lastCall = now;
        fn(...args);
      } else {
        t = setTimeout(() => {
          lastCall = 0;
          fn(...args);
        }, ms);
      }
    };
  };
  var isEditable = (t) => !!t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (/^on[A-Z]/.test(k)) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(typeof c === "object" && c.nodeType ? c : String(c));
    }
    return el;
  }
  var SVG_NS = "http://www.w3.org/2000/svg";
  var GROK_OFFICIAL_PATH = "M12.745 20.54l10.97-8.19c.539-.4 1.307-.244 1.564.38 1.349 3.288.746 7.241-1.938 9.955-2.683 2.714-6.417 3.31-9.83 1.954l-3.728 1.745c5.347 3.697 11.84 2.782 15.898-1.324 3.219-3.255 4.216-7.692 3.284-11.693l.008.009c-1.351-5.878.332-8.227 3.782-13.031L33 0l-4.54 4.59v-.014L12.743 20.544m-2.263 1.987c-3.837-3.707-3.175-9.446.1-12.755 2.42-2.449 6.388-3.448 9.852-1.979l3.72-1.737c-.67-.49-1.53-1.017-2.515-1.387-4.455-1.854-9.789-.931-13.41 2.728-3.483 3.523-4.579 8.94-2.697 13.561 1.405 3.454-.899 5.898-3.22 8.364C1.49 30.2.666 31.074 0 32l10.478-9.466";
  var GT_BACK_PATH = "M32.1 15.4 H53.7 C57.9 15.4 61.3 18.8 61.3 23 V47.7 C61.3 51.9 57.9 55.3 53.7 55.3 H37.3 C33 55.3 29.7 51.9 29.7 47.7 V20 Z";
  var GT_FRONT_PATH = "M10 8.7 H26.4 C29.4 8.7 31.3 10.5 32.1 13.5 L40.55 47.02 Q41 48.8 39.17 48.8 H10 C5.8 48.8 2.5 45.4 2.5 41.2 V16.3 C2.5 12.1 5.8 8.7 10 8.7 Z";
  var GT_G_PATH = "M20.2 18.8 C22.7 18.8 25 19.7 26.7 21.3 L24.4 23.7 C23.3 22.7 21.8 22.1 20.2 22.1 C16.5 22.1 13.6 25 13.6 28.7 C13.6 32.4 16.5 35.3 20.2 35.3 C23.5 35.3 25.6 33.3 26 30.7 H20.1 V27.4 H29.2 C29.3 28 29.4 28.7 29.4 29.4 C29.4 34.8 25.6 38.5 20.2 38.5 C14.8 38.5 10.4 34.1 10.4 28.7 C10.4 23.3 14.8 18.8 20.2 18.8Z";
  var svgUid = 0;
  var ICONS = {
    grok: {
      viewBox: "0 0 33 32",
      filled: true,
      nodes: [["path", { d: GROK_OFFICIAL_PATH }]]
    },
    googleTranslate: {
      viewBox: "0 0 64 64",
      multicolor: true,
      // 为每次实例分配独立渐变 ID，避免 X 虚拟列表卸载某条推文时导致其他卡片的 url(#...) 失效
      nodes: (uid) => {
        const backId = `xt-gt-back-${uid}`;
        const frontId = `xt-gt-front-${uid}`;
        const fadeId = `xt-gt-fade-${uid}`;
        return [
          ["defs", null, [
            ["linearGradient", { id: backId, x1: "22%", y1: "0%", x2: "48%", y2: "56%" }, [
              ["stop", { "stop-color": "#9fd3ff" }],
              ["stop", { offset: "1", "stop-color": "#bbe2ff" }]
            ]],
            ["radialGradient", {
              id: frontId,
              gradientUnits: "userSpaceOnUse",
              cx: "44",
              cy: "48",
              r: "31",
              gradientTransform: "translate(0 -38.4) scale(1 1.8)"
            }, [
              ["stop", { "stop-color": "#b3aaff" }],
              ["stop", { offset: ".23", "stop-color": "#99a3ff" }],
              ["stop", { offset: ".47", "stop-color": "#7399ff" }],
              ["stop", { offset: ".70", "stop-color": "#4b8dff" }],
              ["stop", { offset: ".94", "stop-color": "#3186ff" }]
            ]],
            ["linearGradient", { id: fadeId, x1: "0%", y1: "0%", x2: "100%", y2: "0%" }, [
              ["stop", { offset: ".55", "stop-color": "#3186ff" }],
              ["stop", { offset: ".75", "stop-color": "#3186ff", "stop-opacity": ".55" }],
              ["stop", { offset: "1", "stop-color": "#3186ff", "stop-opacity": "0" }]
            ]]
          ]],
          ["path", { fill: `url(#${backId})`, d: GT_BACK_PATH }],
          ["g", {
            fill: "none",
            stroke: "#336ef3",
            "stroke-width": "3.15",
            "stroke-linecap": "round",
            "stroke-linejoin": "round"
          }, [
            ["path", { d: "M46.3 25.2 V28.7 M35.5 28.9 H55.2" }],
            ["path", { d: "M39.6 29.2 C41.7 35.9 46 40.2 53.4 43.1" }],
            ["path", { d: "M51.6 29.2 C49.6 35.7 45.3 40.2 38.3 43" }]
          ]],
          ["path", { fill: "#3186ff", d: GT_FRONT_PATH }],
          ["path", { fill: `url(#${frontId})`, d: GT_FRONT_PATH }],
          ["path", { fill: `url(#${fadeId})`, d: GT_FRONT_PATH }],
          ["path", { fill: "#fff", d: GT_G_PATH }]
        ];
      }
    },
    translate: {
      nodes: [
        ["path", { d: "m5 8 6 6" }],
        ["path", { d: "m4 14 6-6 2-3" }],
        ["path", { d: "M2 5h12" }],
        ["path", { d: "M7 2h1" }],
        ["path", { d: "m22 22-5-10-5 10" }],
        ["path", { d: "M14 18h6" }]
      ]
    },
    copy: {
      nodes: [
        ["rect", { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }],
        ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }]
      ]
    },
    check: { nodes: [["path", { d: "M20 6 9 17l-5-5" }]] },
    refresh: {
      nodes: [
        ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
        ["path", { d: "M21 3v5h-5" }],
        ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
        ["path", { d: "M8 16H3v5" }]
      ]
    },
    settings: {
      nodes: [
        ["circle", { cx: 12, cy: 12, r: 3 }],
        ["path", { d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" }]
      ]
    },
    close: { nodes: [["path", { d: "M18 6 6 18" }], ["path", { d: "m6 6 12 12" }]] },
    alert: {
      nodes: [
        ["circle", { cx: 12, cy: 12, r: 10 }],
        ["line", { x1: 12, x2: 12, y1: 8, y2: 12 }],
        ["line", { x1: 12, x2: 12.01, y1: 16, y2: 16 }]
      ]
    },
    zap: { nodes: [["polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" }]] },
    pause: {
      nodes: [
        ["rect", { x: 6, y: 4, width: 4, height: 16, rx: 1 }],
        ["rect", { x: 14, y: 4, width: 4, height: 16, rx: 1 }]
      ]
    }
  };
  function appendSvgNodes(parent, nodes) {
    for (const [tag, a, children] of nodes) {
      const n = document.createElementNS(SVG_NS, tag);
      if (a) {
        for (const k in a) n.setAttribute(k, a[k]);
      }
      if (children) appendSvgNodes(n, children);
      parent.appendChild(n);
    }
  }
  function icon(name, size = 14) {
    const def = ICONS[name] || ICONS.translate;
    const svg = document.createElementNS(SVG_NS, "svg");
    const attrs = def.multicolor ? {
      viewBox: def.viewBox || "0 0 24 24",
      width: size,
      height: size,
      fill: "none",
      "aria-hidden": "true",
      class: "xt-icon"
    } : def.filled ? {
      viewBox: def.viewBox || "0 0 24 24",
      width: size,
      height: size,
      fill: "currentColor",
      "aria-hidden": "true",
      class: "xt-icon"
    } : {
      viewBox: def.viewBox || "0 0 24 24",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.9,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      class: "xt-icon"
    };
    for (const k in attrs) svg.setAttribute(k, attrs[k]);
    const nodes = typeof def.nodes === "function" ? def.nodes(++svgUid) : def.nodes;
    appendSvgNodes(svg, nodes);
    return svg;
  }
  var cookieMap = null;
  var cookieExpires = 0;
  function getCookie(name) {
    const now = Date.now();
    if (!cookieMap || now > cookieExpires) {
      cookieMap = /* @__PURE__ */ new Map();
      cookieExpires = now + 1e3;
      const str = typeof document !== "undefined" && document.cookie || "";
      const pairs = str.split(";");
      for (let i = 0; i < pairs.length; i++) {
        const eq = pairs[i].indexOf("=");
        if (eq > 0) {
          const k = pairs[i].slice(0, eq).trim();
          const v = pairs[i].slice(eq + 1).trim();
          let decoded = v;
          try {
            decoded = decodeURIComponent(v);
          } catch (_) {
          }
          cookieMap.set(k, decoded);
        }
      }
    }
    return cookieMap.get(name) || "";
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
    }
    try {
      const ta = h("textarea", { style: "position:fixed;top:0;left:0;opacity:0" });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }
  function inViewport(el) {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
  }
  var isDetailPage = () => /\/status\/\d+/.test(location.pathname);

  // src/origStore.js
  var MAX_ORIG = 800;
  var origById = /* @__PURE__ */ new Map();
  var quotedByParent = /* @__PURE__ */ new Map();
  var ENTITY_MAP = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&#x27;": "'"
  };
  function setBounded(map, key, val) {
    if (!key) return;
    map.delete(key);
    map.set(key, val);
    while (map.size > MAX_ORIG) map.delete(map.keys().next().value);
  }
  function decodeHtmlEntities(str) {
    if (!str) return "";
    return String(str).replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (m) => ENTITY_MAP[m] || m);
  }
  function extractDisplayText(tweetObj) {
    const t = tweetObj?.tweet || tweetObj;
    if (!t || typeof t !== "object") return "";
    const noteText = t.note_tweet?.note_tweet_results?.result?.text;
    if (typeof noteText === "string" && noteText.trim()) {
      return decodeHtmlEntities(noteText).trim();
    }
    const meta = t.legacy && typeof t.legacy.full_text === "string" ? t.legacy : t.details && typeof t.details.full_text === "string" ? t.details : null;
    if (!meta) return "";
    let raw = meta.full_text;
    const range = meta.display_text_range;
    if (Array.isArray(range) && range.length >= 2) {
      const start = Number(range[0]);
      const end = Number(range[1]);
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start) {
        raw = Array.from(raw).slice(start, end).join("");
      }
    }
    return decodeHtmlEntities(raw).trim();
  }
  function ingestGraphqlText(text) {
    if (!text || typeof text !== "string" || !text.includes('"full_text"')) return 0;
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      return 0;
    }
    let count = 0;
    const seen = /* @__PURE__ */ new Set();
    const walk = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 40 || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) walk(node[i], depth + 1);
        return;
      }
      const meta = node.legacy && typeof node.legacy.full_text === "string" ? node.legacy : node.details && typeof node.details.full_text === "string" ? node.details : null;
      if (typeof node.rest_id === "string" && meta) {
        const displayText = extractDisplayText(node);
        if (displayText) {
          setBounded(origById, node.rest_id, {
            id: node.rest_id,
            text: displayText,
            lang: meta.lang || node.legacy?.lang || node.details?.lang || node.lang || ""
          });
          count++;
        }
        const qRes = node.quoted_status_result?.result || node.quoted_tweet_results?.result;
        const q = qRes?.tweet || qRes;
        if (q && typeof q.rest_id === "string") {
          setBounded(quotedByParent, node.rest_id, q.rest_id);
        }
      }
      const vals = Object.values(node);
      for (let i = 0; i < vals.length; i++) walk(vals[i], depth + 1);
    };
    walk(data, 0);
    return count;
  }
  function getOriginalById(id) {
    if (!id) return null;
    const entry = origById.get(String(id)) || null;
    if (entry) setBounded(origById, String(id), entry);
    return entry;
  }
  function getQuotedOriginalByParentId(parentId) {
    if (!parentId) return null;
    const qId = quotedByParent.get(String(parentId));
    if (!qId) return null;
    return getOriginalById(qId);
  }
  function readOriginalFromFiber(el) {
    if (!el) return null;
    try {
      const rawEl = el.wrappedJSObject || el;
      const keys = Object.keys(rawEl);
      const fiberKey = keys.find((k) => k.startsWith("__reactFiber$")) || keys.find((k) => k.startsWith("__reactProps$"));
      if (!fiberKey) return null;
      let cur = rawEl[fiberKey];
      for (let i = 0; cur && i < 24; i++) {
        const props = cur.memoizedProps || cur;
        const candidates = [props?.tweet, props?.quotedTweet, props?.status, props?.data?.tweetResult?.result];
        for (const cand of candidates) {
          const c = cand?.tweet || cand;
          if (!c || typeof c !== "object") continue;
          const wrapped = c.legacy || c.details ? c : typeof c.full_text === "string" ? { rest_id: c.id_str || c.rest_id || "", legacy: c } : null;
          if (!wrapped) continue;
          const text = extractDisplayText(wrapped);
          if (text) {
            const id = String(c.rest_id || c.id_str || "");
            const lang = c.legacy?.lang || c.details?.lang || c.lang || "";
            const entry = { id, text, lang };
            if (id) setBounded(origById, id, entry);
            return entry;
          }
        }
        cur = cur.return;
      }
    } catch (_) {
    }
    return null;
  }
  function installOrigCapture() {
    const pageWin = typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : null;
    if (!pageWin || pageWin.__xtGqlHooked) return;
    pageWin.__xtGqlHooked = true;
    try {
      const doc = pageWin.document;
      if (doc?.addEventListener) {
        doc.addEventListener("x-web:graphql-request-stream", (ev) => {
          try {
            if (typeof ev?.detail === "string") ingestGraphqlText(ev.detail);
          } catch (_) {
          }
        });
        const scanStreams = () => {
          try {
            doc.querySelectorAll("script[data-graphql-request-stream]").forEach((s) => {
              if (s.textContent) ingestGraphqlText(s.textContent);
            });
          } catch (_) {
          }
        };
        scanStreams();
        if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", scanStreams, { once: true });
      }
    } catch (_) {
    }
    const isGqlUrl = (u) => typeof u === "string" && /(?:\/i\/api|api\.x\.com)\/graphql\//.test(u);
    try {
      const XHR = pageWin.XMLHttpRequest;
      if (XHR?.prototype) {
        const origOpen = XHR.prototype.open;
        const origSend = XHR.prototype.send;
        XHR.prototype.open = function(method, url, ...rest) {
          try {
            this.__xtUrl = typeof url === "string" ? url : String(url || "");
          } catch (_) {
          }
          return origOpen.call(this, method, url, ...rest);
        };
        XHR.prototype.send = function(...args) {
          try {
            if (isGqlUrl(this.__xtUrl)) {
              this.addEventListener("load", function() {
                try {
                  if (this.status >= 200 && this.status < 300 && (!this.responseType || this.responseType === "text")) {
                    const txt = this.responseText;
                    if (txt && txt.includes('"full_text"')) setTimeout(() => ingestGraphqlText(txt), 0);
                  }
                } catch (_) {
                }
              }, { once: true });
            }
          } catch (_) {
          }
          return origSend.apply(this, args);
        };
      }
    } catch (_) {
    }
    try {
      if (typeof pageWin.fetch === "function") {
        const origFetch = pageWin.fetch;
        pageWin.fetch = function(input, init2) {
          const p = origFetch.call(this, input, init2);
          try {
            const url = typeof input === "string" ? input : input?.url;
            if (isGqlUrl(url)) {
              p.then((resp) => {
                try {
                  if (resp && resp.ok && typeof resp.clone === "function") {
                    resp.clone().text().then((txt) => {
                      if (txt && txt.includes('"full_text"')) setTimeout(() => ingestGraphqlText(txt), 0);
                    }).catch(() => {
                    });
                  }
                } catch (_) {
                }
              }).catch(() => {
              });
            }
          } catch (_) {
          }
          return p;
        };
      }
    } catch (_) {
    }
  }

  // src/theme.js
  var lastAccentObj = { r: 29, g: 155, b: 240 };
  var lastAccentDetected = false;
  var lastThemeAt = 0;
  var reducedMQ = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  var motionLevel = () => reducedMQ.matches ? "off" : config.motion;
  var motionOn = () => motionLevel() !== "off";
  var motionFull = () => motionLevel() === "full";
  function parseRGB(str) {
    const m = (str || "").match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/);
    if (!m) return null;
    let a = 1;
    if (m[4] !== void 0) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  function isVividAccent(c) {
    return c && c.a > 0.65 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= 40;
  }
  function computeAccentContrast(r, g, b, theme) {
    const rgb = `${r}, ${g}, ${b}`;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const onAccent = lum > 0.68 ? "#0f1419" : "#ffffff";
    const inkRgb = theme === "light" && lum > 0.65 ? `${Math.round(r * 0.66)}, ${Math.round(g * 0.62)}, ${Math.round(b * 0.5)}` : rgb;
    return { rgb, onAccent, inkRgb };
  }
  function detectAccent() {
    const bgSels = [
      '[role="tablist"] [role="tab"][aria-selected="true"] div',
      '[data-testid="tweetButtonInline"]',
      '[data-testid="tweetButton"]',
      '[data-testid="SideNav_NewTweet_Button"]',
      ".bg-brand"
    ];
    for (const s of bgSels) {
      const el = document.querySelector(s);
      if (!el) continue;
      const c = parseRGB(getComputedStyle(el).backgroundColor);
      if (isVividAccent(c)) {
        lastAccentObj = { r: c.r, g: c.g, b: c.b };
        lastAccentDetected = true;
        return lastAccentObj;
      }
    }
    for (const s of [`:is(${TEXT_SEL}) a[href^="/"]`, ".text-brand"]) {
      const linkEl = document.querySelector(s);
      if (!linkEl) continue;
      const c = parseRGB(getComputedStyle(linkEl).color);
      if (isVividAccent(c)) {
        lastAccentObj = { r: c.r, g: c.g, b: c.b };
        lastAccentDetected = true;
        return lastAccentObj;
      }
    }
    return lastAccentObj;
  }
  function syncRootAttrs() {
    if (!rootEl) return;
    const set = (k, v) => {
      if (rootEl.dataset[k] !== v) rootEl.dataset[k] = v;
    };
    set("xtUi", rootEl.hasAttribute("data-app-version") ? "xds" : "classic");
    set("xtStyle", config.style);
    set("xtMotion", motionLevel());
    set("xtTakeover", config.takeoverNative ? "on" : "off");
    set("xtCompact", config.compactHeader ? "on" : "off");
  }
  function setRootVar(name, value) {
    if (rootEl && rootEl.style.getPropertyValue(name) !== value) rootEl.style.setProperty(name, value);
  }
  function refreshTheme(force = true) {
    if (!document.body || !rootEl) return;
    const now = Date.now();
    if (!force && now - lastThemeAt < 15e3) return;
    lastThemeAt = now;
    const bodyBg = parseRGB(getComputedStyle(document.body).backgroundColor);
    const bg = bodyBg && bodyBg.a > 0 ? bodyBg : parseRGB(getComputedStyle(rootEl).backgroundColor);
    let theme;
    if (bg && bg.a > 0) {
      const sum = bg.r + bg.g + bg.b;
      theme = sum > 380 ? "light" : sum < 24 ? "dark" : "dim";
    } else {
      theme = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    if (rootEl.dataset.xtTheme !== theme) rootEl.dataset.xtTheme = theme;
    syncRootAttrs();
    const { r, g, b } = force || !lastAccentDetected ? detectAccent() : lastAccentObj;
    const { rgb, onAccent, inkRgb } = computeAccentContrast(r, g, b, theme);
    setRootVar("--xt-accent-rgb", rgb);
    setRootVar("--xt-on-accent", onAccent);
    setRootVar("--xt-accent-ink-rgb", inkRgb);
  }
  function observeTheme() {
    const run = debounce(() => requestAnimationFrame(() => refreshTheme()), 120);
    new MutationObserver(run).observe(document.body, { attributes: true, attributeFilter: ["style", "class"] });
    if (rootEl && rootEl !== document.body) {
      new MutationObserver(run).observe(rootEl, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
    }
    try {
      reducedMQ.addEventListener?.("change", () => refreshTheme());
    } catch (_) {
    }
  }

  // src/styles/box.css
  var box_default = ':root {\n    --xt-accent-rgb: 29, 155, 240;\n    --xt-accent-ink-rgb: 29, 155, 240;\n    --xt-on-accent: #fff;\n    --xt-fg-rgb: 15, 20, 25;\n    --xt-muted-rgb: 83, 100, 113;\n    --xt-border-rgb: 239, 243, 244;\n    --xt-line-rgb: 207, 217, 222;\n    --xt-surface-rgb: 255, 255, 255;\n    --xt-sub-surface-rgb: 247, 249, 249;\n    --xt-hairline: rgba(15, 20, 25, .08);\n    --xt-card-bg: rgba(15, 20, 25, .026);\n    --xt-card-bg-hover: rgba(15, 20, 25, .04);\n    --xt-danger-rgb: 244, 33, 46;\n    --xt-success-rgb: 0, 186, 124;\n    --xt-wash-a: .075;\n    --xt-wash-b: .022;\n    --xt-backdrop: rgba(0, 0, 0, .4);\n    --xt-dialog-shadow: 0 12px 32px rgba(15, 20, 25, .14), 0 2px 6px rgba(15, 20, 25, .08);\n    --xt-ease: cubic-bezier(.22, 1, .36, 1);\n    --xt-spring: cubic-bezier(.34, 1.56, .64, 1);\n}\n:root[data-xt-theme="dim"] {\n    --xt-fg-rgb: 247, 249, 249;\n    --xt-muted-rgb: 139, 152, 165;\n    --xt-border-rgb: 56, 68, 77;\n    --xt-line-rgb: 56, 68, 77;\n    --xt-surface-rgb: 21, 32, 43;\n    --xt-sub-surface-rgb: 30, 39, 50;\n    --xt-hairline: rgba(247, 249, 249, .11);\n    --xt-card-bg: rgba(247, 249, 249, .042);\n    --xt-card-bg-hover: rgba(247, 249, 249, .062);\n    --xt-wash-a: .12;\n    --xt-wash-b: .032;\n    --xt-backdrop: rgba(10, 18, 28, .55);\n    --xt-dialog-shadow: 0 16px 40px rgba(0, 0, 0, .5), 0 0 0 1px rgba(247, 249, 249, .1);\n}\n:root[data-xt-theme="dark"] {\n    --xt-fg-rgb: 231, 233, 234;\n    --xt-muted-rgb: 113, 118, 123;\n    --xt-border-rgb: 47, 51, 54;\n    --xt-line-rgb: 47, 51, 54;\n    --xt-surface-rgb: 0, 0, 0;\n    --xt-sub-surface-rgb: 22, 24, 28;\n    --xt-hairline: rgba(231, 233, 234, .12);\n    --xt-card-bg: rgba(231, 233, 234, .045);\n    --xt-card-bg-hover: rgba(231, 233, 234, .068);\n    --xt-wash-a: .14;\n    --xt-wash-b: .036;\n    --xt-backdrop: rgba(0, 0, 0, .62);\n    --xt-dialog-shadow: 0 16px 44px rgba(0, 0, 0, .72), 0 0 0 1px rgba(255, 255, 255, .11);\n}\n\n/* 替换模式下隐藏原推文，接管引用帖单向译文时隐藏官方替换节点 */\n[data-testid="tweetText"][data-xt-view="translation"],\narticle div[data-xt-view="translation"],\n[data-xt-slot="bio"][data-xt-view="translation"],\n[data-testid="UserDescription"][data-xt-view="translation"],\n:is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side]) div[data-xt-view="translation"],\n[data-testid="tweetText"][data-xt-view="translation"] ~ [data-testid="tweet-text-show-more-link"],\n[data-xt-orig-hidden="1"],\n:root[data-xt-takeover="on"] [data-xt-native-replaced="1"],\n:root[data-xt-takeover="off"] .xt-orig-mirror,\n.xt-orig-mirror[data-xt-view="translation"],\n.xt-preview-orig[data-xt-view="translation"] { display: none !important; }\n\n.xt-orig-mirror {\n    font-size: var(--xt-fs, 15px);\n    line-height: 1.45;\n    font-weight: var(--xt-fw, 400);\n    font-family: var(--xt-ff, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif);\n    color: rgb(var(--xt-fg-rgb));\n    white-space: pre-wrap;\n    overflow-wrap: anywhere;\n    word-break: break-word;\n    text-align: left;\n    user-select: text;\n    -webkit-user-select: text;\n}\n\n/* 长推文 / 长译文过长时的折叠与平滑渐变遮罩 */\n.xt-clamped {\n    max-height: 220px !important;\n    overflow: hidden !important;\n    position: relative !important;\n    -webkit-mask-image: linear-gradient(180deg, #000 65%, transparent 100%) !important;\n    mask-image: linear-gradient(180deg, #000 65%, transparent 100%) !important;\n}\n\n.xt-expand-btn {\n    all: unset;\n    box-sizing: border-box;\n    display: inline-flex;\n    align-items: center;\n    gap: 4px;\n    cursor: pointer;\n    font-size: 13px;\n    line-height: 18px;\n    font-weight: 600;\n    color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb)));\n    padding: 3px 10px;\n    margin: 4px 0 6px;\n    border-radius: 9999px;\n    user-select: none;\n    transition: background-color .15s ease, opacity .15s ease;\n}\n.xt-expand-btn:hover {\n    background-color: rgba(var(--xt-accent-rgb), .12);\n    text-decoration: underline;\n}\n/* 仅看原文时，译文的展开按钮不应继续露出 */\n.xt-box[data-view="original"] .xt-trans-expand-btn { display: none; }\n\n/* 接管官方原生翻译样式：仅在接管开启时隐藏官方栏位 (关闭接管即刻恢复) */\n:root[data-xt-takeover="on"] [data-xt-native="hide"],\n:root[data-xt-takeover="on"] button[data-testid="thumbsUpVoteButton"],\n:root[data-xt-takeover="on"] button[data-testid="thumbsDownVoteButton"] { display: none !important; }\n/* :has() 单独成规则，旧浏览器不支持时不会连带废掉上面的规则 */\n:root[data-xt-takeover="on"] article div:has(> button[data-testid="thumbsUpVoteButton"]),\n:root[data-xt-takeover="on"] article div:has(> button[data-testid="thumbsDownVoteButton"]) { display: none !important; }\n\n/* ---------- 译文主容器 ---------- */\n.xt-box {\n    display: block;\n    width: 100%;\n    max-width: 100%;\n    white-space: normal;\n    position: relative;\n    isolation: isolate;\n    box-sizing: border-box;\n    margin: 8px 0 4px;\n    border: 1px solid transparent;\n    background-color: transparent;\n    /* 布局隔离 + 容器查询：时间线上成百上千个容器，内部变化不再牵连整页重排，同时支持按卡片宽度自适应顶栏 */\n    contain: layout style;\n    container-type: inline-size;\n    container-name: xt-box;\n    color: rgb(var(--xt-fg-rgb));\n    font-family: var(--xt-ff, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif);\n    text-align: left;\n    transition: background-color .35s var(--xt-ease), border-color .35s var(--xt-ease),\n        padding .35s var(--xt-ease), margin .35s var(--xt-ease), opacity .3s ease;\n}\n.xt-box[data-view="translation"] { margin-top: 2px; }\n/* 新版 XDS 父容器已自带 flex gap，收敛外边距避免上下空隙叠加偏大 */\n:root[data-xt-ui="xds"] article .xt-box { margin: 4px 0 2px; }\n:root[data-xt-ui="xds"] article .xt-box[data-view="translation"] { margin-top: 0; }\n\n/* 左侧强调色条 (可生长动画) */\n.xt-box::before {\n    content: "";\n    position: absolute;\n    left: -1px; top: -1px; bottom: -1px;\n    width: 3px;\n    border-radius: 4px 0 0 4px;\n    background: rgb(var(--xt-accent-rgb));\n    transform-origin: top center;\n    pointer-events: none;\n    transition: opacity .3s ease, width .3s var(--xt-ease);\n}\n/* 柔和渐变底衬 */\n.xt-box::after {\n    content: "";\n    position: absolute;\n    inset: -1px;\n    z-index: -1;\n    border-radius: inherit;\n    background: linear-gradient(90deg, rgba(var(--xt-accent-rgb), var(--xt-wash-a)) 0%, rgba(var(--xt-fg-rgb), var(--xt-wash-b)) 100%);\n    opacity: 0;\n    pointer-events: none;\n    transition: opacity .35s ease;\n}\n\n/* 外观 1: 色条引述 */\n:root:not([data-xt-style]) .xt-box,\n:root[data-xt-style="quote"] .xt-box {\n    padding: 7px 12px 8px 14px;\n    border-radius: 4px 12px 12px 4px;\n}\n:root[data-xt-ui="xds"][data-xt-style="quote"] .xt-box {\n    padding: 8px 13px 9px 14px;\n    border-radius: 6px 14px 14px 6px;\n}\n:root:not([data-xt-style]) .xt-box::after,\n:root[data-xt-style="quote"] .xt-box::after { opacity: 1; }\n:root[data-xt-style="quote"] .xt-box:hover::before { width: 4px; }\n:root:not([data-xt-style]) .xt-box[data-state="loading"]::before,\n:root[data-xt-style="quote"] .xt-box[data-state="loading"]::before {\n    animation: xt-quote-bar 1.45s ease-in-out infinite;\n    box-shadow: 0 0 8px rgba(var(--xt-accent-rgb), .32);\n}\n:root:not([data-xt-style]) .xt-box[data-state="loading"]::after,\n:root[data-xt-style="quote"] .xt-box[data-state="loading"]::after {\n    animation: xt-quote-wash 1.45s ease-in-out infinite;\n}\n:root:not([data-xt-style]) .xt-box[data-state="done"]::before,\n:root[data-xt-style="quote"] .xt-box[data-state="done"]::before { animation: xt-bar-grow .6s var(--xt-ease) both; }\n\n/* 外观 2: 轻盈卡片 */\n:root[data-xt-style="card"] .xt-box {\n    padding: 8px 12px 9px 14px;\n    border-radius: 12px;\n    border-color: var(--xt-hairline);\n    background-color: var(--xt-card-bg);\n}\n:root[data-xt-ui="xds"][data-xt-style="card"] .xt-box {\n    padding: 9px 14px 10px;\n    border-radius: 16px;\n}\n:root[data-xt-style="card"] .xt-box::before { opacity: 0; animation: none; }\n:root[data-xt-style="card"] .xt-box:hover {\n    border-color: rgba(var(--xt-accent-rgb), .32);\n    background-color: var(--xt-card-bg-hover);\n}\n:root[data-xt-style="card"] .xt-box[data-state="loading"] {\n    border-color: rgba(var(--xt-accent-rgb), .28);\n    overflow: hidden;\n}\n:root[data-xt-style="card"] .xt-box[data-state="loading"]::after {\n    opacity: 1;\n    z-index: 1;\n    background: linear-gradient(105deg, transparent 22%, rgba(var(--xt-accent-rgb), .08) 50%, transparent 78%);\n    transform: translateX(-100%);\n    animation: xt-card-sheen 1.8s var(--xt-ease) infinite;\n}\n:root[data-xt-style="card"] .xt-box[data-state="same"] { border-color: rgba(var(--xt-success-rgb), .4); }\n\n/* 外观 3 (默认): 极简竖线 */\n:root[data-xt-style="minimal"] .xt-box {\n    padding: 2px 2px 2px 12px;\n    border-radius: 2px;\n}\n:root[data-xt-style="minimal"] .xt-box::before {\n    width: 2.5px;\n    border-radius: 9999px;\n    opacity: .72;\n}\n:root[data-xt-style="minimal"] .xt-box[data-state="loading"]::before { animation: xt-minimal-bar 1.7s ease-in-out infinite; }\n:root[data-xt-style="minimal"] .xt-box[data-state="done"]::before { animation: xt-bar-grow .5s var(--xt-ease) both; }\n\n/* 状态：整个容器改写强调色即可联动色条 / 底衬 / 图标 */\n.xt-box[data-state="error"] { --xt-accent-rgb: var(--xt-danger-rgb); --xt-accent-ink-rgb: var(--xt-danger-rgb); animation: xt-shake .42s ease; }\n.xt-box[data-state="same"] { --xt-accent-rgb: var(--xt-success-rgb); --xt-accent-ink-rgb: var(--xt-success-rgb); }\n:root[data-xt-style="card"] .xt-box[data-state="error"] { border-color: rgba(var(--xt-danger-rgb), .45); }\n\n/* 折叠查看原文态：收起正文，仅保留控制行 */\n.xt-box[data-view="original"] {\n    padding-top: 4px !important;\n    padding-bottom: 4px !important;\n}\n\n/* ---------- 顶栏 ---------- */\n.xt-head {\n    display: flex;\n    align-items: center;\n    flex-wrap: nowrap;\n    justify-content: space-between;\n    gap: 4px 6px;\n    min-height: 24px;\n    font-size: 12px;\n    line-height: 16px;\n    color: rgb(var(--xt-muted-rgb));\n    user-select: none;\n}\n.xt-brand {\n    display: inline-flex;\n    align-items: center;\n    gap: 5px;\n    flex: 0 1 auto;\n    min-width: 0;\n    overflow: hidden;\n    white-space: nowrap;\n    color: rgb(var(--xt-muted-rgb));\n}\n.xt-brand .xt-icon { flex: none; color: rgba(var(--xt-fg-rgb), .88); }\n.xt-brand-name {\n    font-weight: 700;\n    letter-spacing: .01em;\n    white-space: nowrap;\n    color: rgba(var(--xt-fg-rgb), .86);\n}\n.xt-lang {\n    display: inline-flex;\n    align-items: center;\n    flex: 0 1 auto;\n    min-width: 0;\n    height: 17px;\n    padding: 0 7px;\n    border-radius: 9999px;\n    font-size: 11px;\n    font-weight: 600;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb)));\n    background: rgba(var(--xt-accent-rgb), .09);\n    box-shadow: inset 0 0 0 1px rgba(var(--xt-accent-rgb), .12);\n}\n.xt-box[data-state="loading"] .xt-brand .xt-icon { animation: xt-pulse 1.1s ease-in-out infinite; }\n.xt-box[data-state="error"] .xt-brand,\n.xt-box[data-state="error"] .xt-brand .xt-icon { color: rgb(var(--xt-danger-rgb)); }\n.xt-box[data-state="same"] .xt-brand .xt-icon { color: rgb(var(--xt-success-rgb)); }\n.xt-box[data-state="same"] .xt-brand .xt-icon path { animation: xt-draw .55s .1s var(--xt-ease) both; }\n.xt-grow { flex: 1 1 auto; }\n\n/* ---------- 工具按钮：未悬停时折叠占位，悬浮时展开并依次弹出 ---------- */\n.xt-tools {\n    display: inline-flex;\n    align-items: center;\n    gap: 1px;\n    flex: 0 0 auto;\n    max-width: 0;\n    overflow: hidden;\n    margin-right: 0;\n    pointer-events: none;\n    transition: max-width .24s var(--xt-ease), margin-right .24s var(--xt-ease);\n}\n.xt-box:hover .xt-tools,\n.xt-box:focus-within .xt-tools {\n    max-width: 84px;\n    margin-right: 4px;\n    pointer-events: auto;\n}\n\n.xt-ibtn {\n    all: unset;\n    box-sizing: border-box;\n    display: inline-flex;\n    align-items: center;\n    justify-content: center;\n    width: 24px;\n    height: 24px;\n    border-radius: 9999px;\n    cursor: pointer;\n    color: rgb(var(--xt-muted-rgb));\n}\n.xt-tools .xt-ibtn {\n    opacity: 0;\n    transform: translateX(6px) scale(.85);\n    transition: opacity .22s ease, transform .35s var(--xt-spring), background-color .15s ease, color .15s ease;\n}\n.xt-box:hover .xt-tools .xt-ibtn,\n.xt-box:focus-within .xt-tools .xt-ibtn { opacity: 1; transform: none; }\n.xt-box:hover .xt-tools .xt-ibtn:nth-child(2),\n.xt-box:focus-within .xt-tools .xt-ibtn:nth-child(2) { transition-delay: .04s, .04s, 0s, 0s; }\n.xt-box:hover .xt-tools .xt-ibtn:nth-child(3),\n.xt-box:focus-within .xt-tools .xt-ibtn:nth-child(3) { transition-delay: .08s, .08s, 0s, 0s; }\n\n@media (hover: none) {\n    .xt-tools { max-width: 84px; margin-right: 4px; pointer-events: auto; }\n    .xt-tools .xt-ibtn { opacity: .85; transform: none; }\n}\n.xt-ibtn:hover { background-color: rgba(var(--xt-accent-rgb), .14); color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb))); }\n.xt-ibtn:active { transform: scale(.9); }\n.xt-ibtn .xt-icon { transition: transform .5s var(--xt-spring); }\n.xt-ibtn[data-act="refresh"]:hover .xt-icon { transform: rotate(180deg); }\n.xt-ibtn[data-act="cfg"]:hover .xt-icon { transform: rotate(60deg); }\n.xt-ibtn.xt-ok { color: rgb(var(--xt-success-rgb)) !important; animation: xt-pop .45s var(--xt-spring); }\n\n/* 译文 / 对照 / 原文 —— 带滑动指示器的分段切换 */\n.xt-tabs {\n    position: relative;\n    display: inline-grid;\n    grid-template-columns: repeat(3, 36px);\n    padding: 2px;\n    border-radius: 9999px;\n    background: rgba(var(--xt-fg-rgb), .045);\n    box-shadow: inset 0 0 0 1px rgba(var(--xt-fg-rgb), .06);\n    flex: 0 0 auto;\n    margin-left: auto;\n}\n.xt-tab-ind {\n    position: absolute;\n    top: 2px; bottom: 2px; left: 2px;\n    width: 36px;\n    border-radius: 9999px;\n    background: rgba(var(--xt-accent-rgb), .14);\n    transform: translateX(calc(var(--xt-i, 0) * 36px));\n    transition: transform .42s var(--xt-spring);\n}\n.xt-tab {\n    all: unset;\n    position: relative;\n    z-index: 1;\n    box-sizing: border-box;\n    cursor: pointer;\n    text-align: center;\n    padding: 1px 0;\n    border-radius: 9999px;\n    font-size: 12px;\n    line-height: 17px;\n    font-weight: 600;\n    color: rgb(var(--xt-muted-rgb));\n    transition: color .2s ease;\n}\n.xt-tab:hover { color: rgb(var(--xt-fg-rgb)); }\n.xt-tab[aria-pressed="true"] { color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb))); font-weight: 700; }\n\n/* 悬浮名片弹窗空间较窄，自动精简布局保证 100% 同行单行排列 */\n:is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side]) .xt-tools { display: none !important; }\n:is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side]) .xt-tabs { grid-template-columns: repeat(3, 33px) !important; }\n:is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side]) .xt-tab-ind { width: 33px !important; transform: translateX(calc(var(--xt-i, 0) * 33px)) !important; }\n\n/* 窄容器自适应 (大图弹窗侧栏 / 引用帖 / 悬浮名片 / 窄窗口)：隐藏被挤扁的语言胶囊，悬停时收起品牌名给工具按钮让位 */\n@container xt-box (max-width: 310px) {\n    .xt-lang { display: none; }\n    .xt-tabs { grid-template-columns: repeat(3, 33px); }\n    .xt-tab-ind { width: 33px; transform: translateX(calc(var(--xt-i, 0) * 33px)); }\n    .xt-brand-name {\n        max-width: 120px;\n        overflow: hidden;\n        transition: max-width .22s var(--xt-ease), opacity .18s ease, margin .22s var(--xt-ease);\n    }\n    .xt-box[data-state="done"]:hover .xt-brand-name,\n    .xt-box[data-state="done"]:focus-within .xt-brand-name {\n        max-width: 0;\n        opacity: 0;\n        margin-left: -5px;\n    }\n}\n@container xt-box (max-width: 220px) {\n    .xt-tools { display: none !important; }\n    .xt-box[data-state="done"]:hover .xt-brand-name,\n    .xt-box[data-state="done"]:focus-within .xt-brand-name {\n        max-width: 120px;\n        opacity: 1;\n        margin-left: 0;\n    }\n}\n\n.xt-retry-link {\n    all: unset;\n    cursor: pointer;\n    font-size: 12px;\n    font-weight: 700;\n    padding: 1px 9px;\n    border-radius: 9999px;\n    color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb)));\n    background: rgba(var(--xt-accent-rgb), .12);\n    transition: background-color .15s ease, transform .2s var(--xt-spring);\n}\n.xt-retry-link:hover { background: rgba(var(--xt-accent-rgb), .22); }\n.xt-retry-link:active { transform: scale(.94); }\n\n/* 紧凑顶栏模式：默认淡化来源并隐藏视图切换按钮，悬停译文卡片时浮现 */\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:not([data-view="original"]) .xt-head { min-height: 20px; }\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:not([data-view="original"]) .xt-brand {\n    opacity: .65;\n    transition: opacity .2s ease;\n}\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:not([data-view="original"]) .xt-brand-name {\n    font-size: 11px;\n    font-weight: 600;\n}\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:not([data-view="original"]) .xt-tabs {\n    opacity: 0;\n    pointer-events: none;\n    transition: opacity .2s ease;\n}\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:hover .xt-brand,\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:focus-within .xt-brand,\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:hover .xt-tabs,\n:root[data-xt-compact="on"] .xt-box[data-state="done"]:focus-within .xt-tabs {\n    opacity: 1;\n    pointer-events: auto;\n}\n@media (hover: none) {\n    :root[data-xt-compact="on"] .xt-box[data-state="done"]:not([data-view="original"]) .xt-tabs {\n        opacity: .9;\n        pointer-events: auto;\n    }\n}\n\n/* ---------- 译文正文：网格行高平滑折叠 (仅全动画档；其余档位瞬间切换) ---------- */\n.xt-body-wrap {\n    display: grid;\n    grid-template-rows: 1fr;\n    margin-top: 4px;\n    transition: grid-template-rows .38s var(--xt-ease), opacity .28s ease, margin .38s var(--xt-ease);\n}\n.xt-body-clip { min-height: 0; overflow: hidden; }\n.xt-box[data-view="original"] .xt-body-wrap { grid-template-rows: 0fr; opacity: 0; margin-top: 0; }\n.xt-box[data-view="original"] .xt-body-clip { visibility: hidden; transition: visibility 0s .38s; }\n.xt-body {\n    font-size: var(--xt-fs, 15px);\n    line-height: 1.52;\n    font-weight: var(--xt-fw, 400);\n    color: rgb(var(--xt-fg-rgb));\n    white-space: pre-wrap;\n    overflow-wrap: anywhere;\n    word-break: break-word;\n    user-select: text;\n    -webkit-user-select: text;\n    cursor: auto;\n    /* 仅用透明度 + 位移：去掉 blur 滤镜，长文本渲染时不再触发整块重绘 */\n    animation: xt-text-in .5s var(--xt-ease) both;\n}\n.xt-entity { color: rgb(var(--xt-accent-ink-rgb, var(--xt-accent-rgb))); text-decoration: none; }\n.xt-entity:hover { text-decoration: underline; }\n\n/* ---------- Toast ---------- */\n.xt-toast-host {\n    position: fixed;\n    left: 50%;\n    bottom: 28px;\n    transform: translateX(-50%);\n    z-index: 2147483001;\n    display: flex;\n    flex-direction: column;\n    align-items: center;\n    gap: 8px;\n    pointer-events: none;\n}\n@media (max-width: 700px) { .xt-toast-host { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); } }\n.xt-toast {\n    display: inline-flex;\n    align-items: center;\n    gap: 8px;\n    max-width: min(92vw, 520px);\n    padding: 10px 18px;\n    border-radius: 9999px;\n    background: rgb(var(--xt-accent-rgb));\n    color: var(--xt-on-accent, #fff);\n    font: 700 14px/20px TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;\n    box-shadow: 0 8px 28px rgba(0, 0, 0, .28), 0 0 0 1px rgba(255, 255, 255, .08) inset;\n    animation: xt-toast-in .45s var(--xt-spring);\n}\n.xt-toast .xt-icon { flex: none; }\n.xt-toast[data-kind="off"] { background: rgb(83, 100, 113); color: #fff; }\n.xt-toast[data-kind="warn"] { background: rgb(var(--xt-danger-rgb)); color: #fff; }\n.xt-toast.xt-out { animation: xt-toast-out .26s ease-in forwards; }\n';

  // src/styles/loading.css
  var loading_default = '/* 加载中三点跳动 + 骨架屏 */\n.xt-dots { display: inline-flex; gap: 3px; margin-left: 1px; }\n.xt-dots i {\n    width: 3.5px; height: 3.5px;\n    border-radius: 50%;\n    background: rgb(var(--xt-accent-rgb));\n    animation: xt-dot 1.1s ease-in-out infinite;\n}\n.xt-dots i:nth-child(2) { animation-delay: .15s; }\n.xt-dots i:nth-child(3) { animation-delay: .3s; }\n\n.xt-skel { display: grid; gap: 7px; margin: 8px 0 3px; }\n/* 流光改为伪元素 transform 位移 (走合成层)，不再逐帧重绘 background-position */\n.xt-skel i {\n    position: relative;\n    display: block;\n    height: 10px;\n    width: 100%;\n    overflow: hidden;\n    border-radius: 5px;\n    background: rgba(var(--xt-fg-rgb), .08);\n}\n.xt-skel i::after {\n    content: "";\n    position: absolute;\n    inset: 0;\n    background: linear-gradient(90deg, transparent 0%, rgba(var(--xt-fg-rgb), .13) 50%, transparent 100%);\n    transform: translateX(-100%);\n    animation: xt-shimmer 1.4s ease-in-out infinite;\n}\n.xt-skel i:nth-child(2n):not(:last-child) { width: 90%; }\n.xt-skel i:last-child:not(:first-child) { width: 56%; }\n\n/* 样式适配加载动画 —— 色条引述：方向感渐变色条骨架 + 强调色流光 */\n:root:not([data-xt-style]) .xt-skel i,\n:root[data-xt-style="quote"] .xt-skel i {\n    height: 9px;\n    border-radius: 3px 6px 6px 3px;\n    background: linear-gradient(90deg, rgba(var(--xt-accent-rgb), .13) 0%, rgba(var(--xt-fg-rgb), .07) 100%);\n}\n:root:not([data-xt-style]) .xt-skel i::after,\n:root[data-xt-style="quote"] .xt-skel i::after {\n    background: linear-gradient(90deg, transparent 0%, rgba(var(--xt-accent-rgb), .2) 50%, transparent 100%);\n    animation-duration: 1.35s;\n}\n:root:not([data-xt-style]) .xt-skel i:nth-child(2)::after,\n:root[data-xt-style="quote"] .xt-skel i:nth-child(2)::after { animation-delay: .08s; }\n:root:not([data-xt-style]) .xt-skel i:nth-child(3)::after,\n:root[data-xt-style="quote"] .xt-skel i:nth-child(3)::after { animation-delay: .16s; }\n:root:not([data-xt-style]) .xt-skel i:nth-child(4)::after,\n:root[data-xt-style="quote"] .xt-skel i:nth-child(4)::after { animation-delay: .24s; }\n\n/* 样式适配加载动画 —— 轻盈卡片：圆润块面骨架 + 轻盈呼吸图标 + 卡片斜掠扫光 */\n:root[data-xt-style="card"] .xt-box[data-state="loading"] .xt-brand .xt-icon { animation: xt-card-icon 1.5s ease-in-out infinite; }\n:root[data-xt-style="card"] .xt-skel { gap: 8px; margin: 9px 0 3px; }\n:root[data-xt-style="card"] .xt-skel i {\n    height: 11px;\n    border-radius: 6px;\n    background: rgba(var(--xt-fg-rgb), .075);\n}\n:root[data-xt-style="card"] .xt-skel i::after {\n    background: linear-gradient(90deg, transparent 0%, rgba(var(--xt-fg-rgb), .12) 50%, transparent 100%);\n    animation-duration: 1.5s;\n}\n:root[data-xt-style="card"] .xt-skel i:nth-child(2)::after { animation-delay: .09s; }\n:root[data-xt-style="card"] .xt-skel i:nth-child(3)::after { animation-delay: .18s; }\n:root[data-xt-style="card"] .xt-skel i:nth-child(4)::after { animation-delay: .27s; }\n\n/* 样式适配加载动画 —— 极简竖线：纤细留白线条 + 静谧点阵脉冲 */\n:root[data-xt-style="minimal"] .xt-box[data-state="loading"] .xt-brand-name {\n    font-weight: 600;\n    color: rgb(var(--xt-muted-rgb));\n}\n:root[data-xt-style="minimal"] .xt-box[data-state="loading"] .xt-dots i {\n    width: 3px;\n    height: 3px;\n    animation: xt-dot-fade 1.3s ease-in-out infinite;\n}\n:root[data-xt-style="minimal"] .xt-box[data-state="loading"] .xt-dots i:nth-child(2) { animation-delay: .18s; }\n:root[data-xt-style="minimal"] .xt-box[data-state="loading"] .xt-dots i:nth-child(3) { animation-delay: .36s; }\n:root[data-xt-style="minimal"] .xt-skel { gap: 10px; margin: 7px 0 4px; }\n:root[data-xt-style="minimal"] .xt-skel i {\n    height: 6px;\n    width: 92%;\n    border-radius: 3px;\n    background: rgba(var(--xt-fg-rgb), .07);\n}\n:root[data-xt-style="minimal"] .xt-skel i:nth-child(2n):not(:last-child) { width: 78%; }\n:root[data-xt-style="minimal"] .xt-skel i:last-child:not(:first-child) { width: 46%; }\n:root[data-xt-style="minimal"] .xt-skel i::after {\n    background: linear-gradient(90deg, transparent 0%, rgba(var(--xt-fg-rgb), .10) 50%, transparent 100%);\n    animation-duration: 1.7s;\n}\n:root[data-xt-style="minimal"] .xt-skel i:nth-child(2)::after { animation-delay: .12s; }\n:root[data-xt-style="minimal"] .xt-skel i:nth-child(3)::after { animation-delay: .24s; }\n:root[data-xt-style="minimal"] .xt-skel i:nth-child(4)::after { animation-delay: .36s; }\n';

  // src/styles/panel.css
  var panel_default = `/* ---------- X 官方风格设置弹窗 ---------- */
.xt-overlay {
    position: fixed;
    inset: 0;
    z-index: 2147483000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--xt-backdrop);
    animation: xt-fade .22s ease-out;
}
/* 背景模糊对整页重绘开销很大，仅「全动画」档启用 */
:root[data-xt-motion="full"] .xt-overlay {
    -webkit-backdrop-filter: blur(3px);
    backdrop-filter: blur(3px);
}
.xt-overlay.xt-closing { animation: xt-fade-out .18s ease-in forwards; }

.xt-panel {
    box-sizing: border-box;
    width: min(520px, 100%);
    height: min(88vh, 700px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 16px;
    border: 1px solid var(--xt-hairline);
    background: rgb(var(--xt-surface-rgb));
    color: rgb(var(--xt-fg-rgb));
    color-scheme: light;
    font-family: TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 15px;
    line-height: 20px;
    box-shadow: var(--xt-dialog-shadow);
    animation: xt-panel-in .42s var(--xt-spring);
}
:root[data-xt-ui="xds"] .xt-panel { border-radius: 20px; }
.xt-overlay.xt-closing .xt-panel { animation: xt-panel-out .18s ease-in forwards; }
:root[data-xt-theme="dim"] .xt-panel,
:root[data-xt-theme="dark"] .xt-panel { color-scheme: dark; }
.xt-panel *, .xt-panel *::before, .xt-panel *::after { box-sizing: border-box; }

.xt-panel-head {
    display: flex;
    align-items: center;
    gap: 20px;
    height: 53px;
    padding: 0 16px 0 8px;
    flex: none;
}
.xt-close-btn {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 9999px;
    cursor: pointer;
    color: rgb(var(--xt-fg-rgb));
    transition: background-color .15s ease, transform .4s var(--xt-spring);
}
.xt-close-btn:hover { background-color: rgba(var(--xt-fg-rgb), .1); transform: rotate(90deg); }
.xt-panel-title { font-size: 20px; line-height: 24px; font-weight: 800; }

/* 与 X 原生一致的下划线式分页标签 */
.xt-ptabs {
    position: relative;
    z-index: 2;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    flex: none;
    border-bottom: 1px solid rgb(var(--xt-border-rgb));
    transition: box-shadow .25s ease;
}
/* 内容滚动后，标签栏下方出现一道柔和阴影，提示还有内容在下面 */
.xt-ptabs.xt-scrolled { box-shadow: 0 8px 14px -10px rgba(0, 0, 0, .4); }
.xt-ptab {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    text-align: center;
    padding: 14px 0 15px;
    font-size: 15px;
    line-height: 20px;
    font-weight: 500;
    color: rgb(var(--xt-muted-rgb));
    transition: background-color .15s ease, color .2s ease;
}
.xt-ptab:hover { background-color: rgba(var(--xt-fg-rgb), .06); }
.xt-ptab[aria-selected="true"] { color: rgb(var(--xt-fg-rgb)); font-weight: 700; }
.xt-ptab-ind {
    position: absolute;
    left: 0;
    bottom: -1px;
    width: calc(100% / var(--n, 3));
    transform: translateX(calc(var(--i, 0) * 100%));
    transition: transform .42s var(--xt-spring);
    pointer-events: none;
}
.xt-ptab-ind::after {
    content: "";
    display: block;
    width: 56px;
    max-width: 70%;
    height: 4px;
    margin: 0 auto;
    border-radius: 9999px;
    background: rgb(var(--xt-accent-rgb));
}

.xt-panel-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 6px;
    scrollbar-width: thin;
    scrollbar-color: rgba(var(--xt-muted-rgb), .45) transparent;
}
.xt-page[hidden] { display: none; }
.xt-page > * {
    animation: xt-row-in .5s var(--xt-ease) both;
    animation-delay: calc(var(--xt-d, 0) * 28ms + 40ms);
}

.xt-sec {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 16px 4px;
    font-size: 13px;
    line-height: 16px;
    font-weight: 800;
    letter-spacing: .02em;
    color: rgb(var(--xt-fg-rgb));
}
.xt-sec::before {
    content: "";
    width: 6px; height: 6px;
    border-radius: 50%;
    background: rgb(var(--xt-accent-rgb));
}

/* 设置面板内的实时预览 */
.xt-preview {
    margin: 12px 16px 6px;
    padding: 10px 12px 12px;
    min-height: 124px;
    border-radius: 14px;
    border: 1px solid var(--xt-hairline);
    background: rgb(var(--xt-surface-rgb));
}
:root[data-xt-ui="xds"] .xt-preview { border-radius: 16px; }
.xt-preview-label {
    margin-bottom: 6px;
    font-size: 11px;
    line-height: 14px;
    font-weight: 700;
    letter-spacing: .06em;
    color: rgb(var(--xt-muted-rgb));
}
.xt-preview-orig {
    font-size: 15px;
    line-height: 20px;
    color: rgb(var(--xt-fg-rgb));
}

.xt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 11px 16px;
    transition: background-color .15s ease, opacity .25s ease;
}
.xt-row:hover { background-color: rgba(var(--xt-fg-rgb), .03); }
/* 置灰只用透明度：不再叠加 filter，避免整行额外的滤镜合成 */
.xt-row[data-disabled="true"] { opacity: .42; pointer-events: none; }
.xt-divider { height: 1px; background-color: rgb(var(--xt-border-rgb)); margin: 6px 0 2px; }
.xt-row-info { min-width: 0; flex: 1 1 auto; }
.xt-row-title { font-size: 15px; line-height: 20px; color: rgb(var(--xt-fg-rgb)); }
.xt-row-desc { font-size: 13px; line-height: 16px; color: rgb(var(--xt-muted-rgb)); margin-top: 2px; }

/* 快捷键速查 */
.xt-keys { display: grid; gap: 8px; padding: 6px 16px 10px; }
.xt-keys > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
    color: rgb(var(--xt-fg-rgb));
}
.xt-kbd {
    display: inline-block;
    min-width: 22px;
    padding: 0 6px;
    margin-left: 4px;
    border: 1px solid rgb(var(--xt-line-rgb));
    border-bottom-width: 2px;
    border-radius: 6px;
    background: rgb(var(--xt-sub-surface-rgb));
    color: rgb(var(--xt-fg-rgb));
    font: 600 12px/18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    text-align: center;
}

.xt-panel-foot {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 12px 16px;
    border-top: 1px solid rgb(var(--xt-border-rgb));
    font-size: 13px;
    color: rgb(var(--xt-muted-rgb));
}
.xt-foot-actions { display: inline-flex; flex-wrap: wrap; gap: 8px; }

/* 带滑块的分段控件 */
.xt-seg {
    position: relative;
    display: inline-grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    flex: none;
    padding: 2px;
    border-radius: 9999px;
    border: 1px solid rgb(var(--xt-line-rgb));
}
.xt-seg-thumb {
    position: absolute;
    top: 2px; bottom: 2px; left: 2px;
    width: calc((100% - 4px) / var(--n, 2));
    border-radius: 9999px;
    background: rgb(var(--xt-accent-rgb));
    transform: translateX(calc(var(--i, 0) * 100%));
    transition: transform .42s var(--xt-spring);
}
.xt-seg button {
    all: unset;
    position: relative;
    z-index: 1;
    cursor: pointer;
    text-align: center;
    padding: 4px 10px;
    border-radius: 9999px;
    font-size: 13px;
    line-height: 16px;
    font-weight: 700;
    white-space: nowrap;
    color: rgb(var(--xt-muted-rgb));
    transition: color .25s ease;
}
.xt-seg button[aria-pressed="true"] { color: var(--xt-on-accent, #fff); }

.xt-select {
    appearance: none;
    -webkit-appearance: none;
    cursor: pointer;
    min-width: 148px;
    padding: 6px 28px 6px 12px;
    border: 1px solid rgb(var(--xt-line-rgb));
    border-radius: 8px;
    background: rgb(var(--xt-surface-rgb)) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2371767b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center;
    color: rgb(var(--xt-fg-rgb));
    font: inherit;
    font-size: 14px;
    transition: border-color .15s ease, box-shadow .15s ease;
}
.xt-select:hover { border-color: rgba(var(--xt-accent-rgb), .6); }
.xt-select:focus-visible { outline: 2px solid rgb(var(--xt-accent-rgb)); outline-offset: -1px; }

.xt-range-wrap { display: flex; align-items: center; gap: 8px; }
.xt-range { width: 110px; accent-color: rgb(var(--xt-accent-rgb)); cursor: pointer; }
.xt-range-val {
    min-width: 48px;
    text-align: right;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: rgb(var(--xt-muted-rgb));
}

.xt-switch {
    all: unset;
    box-sizing: border-box;
    position: relative;
    flex: none;
    width: 40px;
    height: 22px;
    border-radius: 9999px;
    cursor: pointer;
    background-color: rgba(var(--xt-muted-rgb), .5);
    transition: background-color .25s ease;
}
.xt-switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 9999px;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, .3);
    transition: transform .35s var(--xt-spring), width .2s ease;
}
.xt-switch:active::after { width: 23px; }
.xt-switch[aria-checked="true"] { background-color: rgb(var(--xt-accent-rgb)); }
.xt-switch[aria-checked="true"]::after { transform: translateX(18px); }
.xt-switch[aria-checked="true"]:active::after { transform: translateX(13px); }

.xt-pill-btn {
    all: unset;
    cursor: pointer;
    padding: 5px 14px;
    border-radius: 9999px;
    border: 1px solid rgb(var(--xt-line-rgb));
    font-size: 13px;
    line-height: 16px;
    font-weight: 700;
    color: rgb(var(--xt-fg-rgb));
    transition: background-color .15s ease, transform .2s var(--xt-spring), color .15s ease, border-color .15s ease;
}
.xt-pill-btn:hover { background-color: rgba(var(--xt-fg-rgb), .08); }
.xt-pill-btn:active { transform: scale(.95); }
.xt-pill-btn[data-danger="true"] {
    color: rgb(var(--xt-danger-rgb));
    border-color: rgba(var(--xt-danger-rgb), .55);
}
.xt-pill-btn[data-danger="true"]:hover { background-color: rgba(var(--xt-danger-rgb), .1); }

.xt-tab:focus-visible, .xt-ibtn:focus-visible, .xt-close-btn:focus-visible, .xt-retry-link:focus-visible,
.xt-switch:focus-visible, .xt-pill-btn:focus-visible, .xt-seg button:focus-visible, .xt-ptab:focus-visible,
.xt-expand-btn:focus-visible {
    outline: 2px solid rgb(var(--xt-accent-rgb));
    outline-offset: 2px;
}
.xt-ptab:focus-visible { outline-offset: -3px; }

@media (max-width: 480px) { .xt-row { flex-wrap: wrap; } }

/* 窄屏：设置面板变为底部抽屉，拇指更好操作 */
@media (max-width: 520px) {
    .xt-overlay { align-items: flex-end; padding: 0; }
    .xt-panel {
        width: 100%;
        height: min(88vh, 720px);
        border-radius: 20px 20px 0 0;
        animation-name: xt-sheet-in;
        animation-timing-function: var(--xt-ease);
    }
    .xt-overlay.xt-closing .xt-panel { animation-name: xt-sheet-out; animation-timing-function: ease-in; }
    .xt-panel-foot { padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
}
`;

  // src/styles/motion.css
  var motion_default = '/* ---------- 关键帧 ---------- */\n@keyframes xt-bar-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }\n@keyframes xt-quote-bar { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }\n@keyframes xt-quote-wash { 0%, 100% { opacity: .62; } 50% { opacity: 1; } }\n@keyframes xt-card-sheen { to { transform: translateX(100%); } }\n@keyframes xt-card-icon { 0%, 100% { opacity: .5; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.06); } }\n@keyframes xt-minimal-bar { 0%, 100% { opacity: .22; } 50% { opacity: .82; } }\n@keyframes xt-dot-fade { 0%, 80%, 100% { opacity: .22; } 40% { opacity: .95; } }\n@keyframes xt-shimmer { to { transform: translateX(100%); } }\n@keyframes xt-soft-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }\n@keyframes xt-dot { 0%, 80%, 100% { transform: translateY(0); opacity: .35; } 40% { transform: translateY(-3px); opacity: 1; } }\n@keyframes xt-text-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }\n@keyframes xt-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-4px); } 40% { transform: translateX(4px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }\n@keyframes xt-draw { from { stroke-dasharray: 24; stroke-dashoffset: 24; } to { stroke-dasharray: 24; stroke-dashoffset: 0; } }\n@keyframes xt-pop { 0% { transform: scale(.6); } 60% { transform: scale(1.25); } 100% { transform: scale(1); } }\n@keyframes xt-pulse { 0%, 100% { opacity: .4; } 50% { opacity: 1; } }\n@keyframes xt-fade { from { opacity: 0; } to { opacity: 1; } }\n@keyframes xt-fade-out { to { opacity: 0; } }\n@keyframes xt-panel-in { from { opacity: 0; transform: translateY(16px) scale(.94); } to { opacity: 1; transform: none; } }\n@keyframes xt-panel-out { to { opacity: 0; transform: translateY(8px) scale(.97); } }\n@keyframes xt-sheet-in { from { transform: translateY(100%); } to { transform: none; } }\n@keyframes xt-sheet-out { to { transform: translateY(100%); } }\n@keyframes xt-row-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }\n@keyframes xt-toast-in { from { opacity: 0; transform: translateY(18px) scale(.9); } to { opacity: 1; transform: none; } }\n@keyframes xt-toast-out { to { opacity: 0; transform: translateY(10px) scale(.95); } }\n\n/* ---------- 动效档位：中等 ----------\n   保留：悬停变色、分段指示器滑动、面板 / Toast / 译文的淡入位移 (均为合成层动画)\n   去掉：弹性过冲、骨架屏流光、三点跳动、色条脉冲 / 生长、抖动、描边、\n         工具按钮依次弹出、图标旋转、行高 / 外边距展开收起、背景模糊、设置页逐行入场 */\n:root[data-xt-motion="medium"] { --xt-spring: var(--xt-ease); }\n\n:root[data-xt-motion="medium"] .xt-box { transition: background-color .2s ease, border-color .2s ease; }\n:root[data-xt-motion="medium"] .xt-box::before { transition: opacity .2s ease; }\n:root[data-xt-motion="medium"] .xt-box::after { transition: none; }\n:root[data-xt-motion="medium"] .xt-box[data-state="error"],\n:root[data-xt-motion="medium"] .xt-box[data-state="loading"]::before,\n:root[data-xt-motion="medium"] .xt-box[data-state="loading"]::after,\n:root[data-xt-motion="medium"] .xt-box[data-state="done"]::before,\n:root[data-xt-motion="medium"] .xt-box[data-state="same"] .xt-brand .xt-icon path { animation: none; box-shadow: none; }\n:root[data-xt-motion="medium"][data-xt-style="card"] .xt-box[data-state="loading"]::after { display: none; }\n\n:root[data-xt-motion="medium"] .xt-box[data-state="loading"] .xt-brand .xt-icon { animation: none; }\n:root[data-xt-motion="medium"] .xt-box[data-state="loading"] .xt-dots i { animation: none; opacity: .75; }\n:root[data-xt-motion="medium"] .xt-skel i::after { display: none; animation: none; }\n:root[data-xt-motion="medium"] .xt-skel { animation: xt-soft-pulse 1.4s ease-in-out infinite; }\n\n:root[data-xt-motion="medium"] .xt-body { animation: xt-fade .22s ease both; }\n:root[data-xt-motion="medium"] .xt-body-wrap,\n:root[data-xt-motion="medium"] .xt-box[data-view="original"] .xt-body-clip { transition: none; }\n\n:root[data-xt-motion="medium"] .xt-tools { transition: none; }\n:root[data-xt-motion="medium"] .xt-tools .xt-ibtn {\n    transform: none;\n    transition: opacity .18s ease, background-color .15s ease, color .15s ease;\n    transition-delay: 0s !important;\n}\n:root[data-xt-motion="medium"] .xt-ibtn .xt-icon { transition: none; transform: none !important; }\n:root[data-xt-motion="medium"] .xt-ibtn.xt-ok { animation: none; }\n\n:root[data-xt-motion="medium"] :is(.xt-tab-ind, .xt-seg-thumb, .xt-ptab-ind) { transition-duration: .26s; }\n:root[data-xt-motion="medium"] .xt-close-btn:hover { transform: none; }\n:root[data-xt-motion="medium"] .xt-switch::after { transition: transform .22s var(--xt-ease); }\n:root[data-xt-motion="medium"] .xt-page > * { animation: none; }\n:root[data-xt-motion="medium"] .xt-page { animation: xt-row-in .24s var(--xt-ease) both; }\n:root[data-xt-motion="medium"] .xt-toast { animation: xt-fade .2s ease; }\n:root[data-xt-motion="medium"] .xt-toast.xt-out { animation: xt-fade-out .2s ease-in forwards; }\n\n/* ---------- 动效档位：无动画 / 系统「减少动态效果」 ---------- */\n:root[data-xt-motion="off"][data-xt-style="card"] .xt-box[data-state="loading"]::after { display: none; }\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn),\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn) *,\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn)::before,\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn)::after,\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn) *::before,\n:root[data-xt-motion="off"] :is(.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn) *::after {\n    animation: none !important;\n    transition: none !important;\n}\n';

  // src/styles/index.js
  var STYLE_ID = "x-native-translator-style";
  var FULL_CSS = [box_default, loading_default, panel_default, motion_default].join("\n");
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = FULL_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // src/toast.js
  var toastHost = null;
  var toastTimer = 0;
  function showToast(text, kind = "ok") {
    if (!document.body) return;
    if (!toastHost || !toastHost.isConnected) {
      toastHost = h("div", { class: "xt-toast-host", role: "status", "aria-live": "polite" });
      document.body.appendChild(toastHost);
    }
    clearTimeout(toastTimer);
    toastHost.replaceChildren();
    const ico = kind === "warn" ? "alert" : kind === "off" ? "pause" : "zap";
    const toast = h("div", { class: "xt-toast", "data-kind": kind }, icon(ico, 16), text);
    toastHost.appendChild(toast);
    toastTimer = setTimeout(() => {
      toast.classList.add("xt-out");
      setTimeout(() => toast.remove(), motionOn() ? 280 : 0);
    }, kind === "warn" ? 3200 : 2200);
  }

  // src/cache.js
  var CACHE_LIMIT = 1e3;
  var CACHE_TTL = 3 * 24 * 3600 * 1e3;
  var cache = /* @__PURE__ */ new Map();
  var inflight = /* @__PURE__ */ new Map();
  var userIdFail = /* @__PURE__ */ new Map();
  var cacheDirty = false;
  function unpackCacheVal(raw) {
    if (!raw) return null;
    if (typeof raw === "object" && !Array.isArray(raw)) return raw;
    if (Array.isArray(raw)) {
      return {
        translation: raw[0],
        sourceLanguage: raw[1] || "auto",
        provider: raw[2] || "Grok",
        t: raw[3] || 0,
        destinationLanguage: raw[4] || "",
        localizedSourceLanguage: raw[5] || ""
      };
    }
    return null;
  }
  function packCacheVal(v) {
    if (!v) return null;
    if (v.id) return { id: v.id, t: v.t };
    return [
      v.translation || "",
      v.sourceLanguage && v.sourceLanguage !== "auto" ? v.sourceLanguage : "",
      v.provider || "",
      v.t || Date.now(),
      v.destinationLanguage || "",
      v.localizedSourceLanguage || ""
    ];
  }
  var validCacheItem = (item, now) => {
    if (!Array.isArray(item) || typeof item[0] !== "string" || !item[1]) return false;
    const t = Array.isArray(item[1]) ? item[1][3] || 0 : item[1].t || 0;
    return now - t < CACHE_TTL;
  };
  function loadPersistedCache() {
    if (!config.persistCache) return;
    const arr = readStore(CACHE_KEY, null);
    if (!Array.isArray(arr)) return;
    const now = Date.now();
    for (const item of arr) {
      if (validCacheItem(item, now)) {
        const val = unpackCacheVal(item[1]);
        if (val) cache.set(item[0], val);
      }
    }
  }
  var flushCache = () => {
    if (!config.persistCache || !cacheDirty) return;
    cacheDirty = false;
    const now = Date.now();
    const merged = /* @__PURE__ */ new Map();
    const stored = readStore(CACHE_KEY, null);
    if (Array.isArray(stored)) {
      for (const item of stored) if (validCacheItem(item, now)) merged.set(item[0], item[1]);
    }
    for (const [k, v] of cache) {
      merged.delete(k);
      merged.set(k, packCacheVal(v));
    }
    writeStore(CACHE_KEY, Array.from(merged.entries()).slice(-CACHE_LIMIT));
  };
  var flushCacheIdle = () => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => flushCache(), { timeout: 2e3 });
    } else {
      flushCache();
    }
  };
  var persistCacheSoon = debounce(flushCacheIdle, 1e4, 3e4);
  function cacheGet(key) {
    const v = cache.get(key);
    if (!v) return null;
    cache.delete(key);
    cache.set(key, v);
    return v;
  }
  function cacheSet(key, value) {
    value.t = Date.now();
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cacheDirty = true;
    persistCacheSoon();
  }
  function clearCaches() {
    cache.clear();
    userIdFail.clear();
    cacheDirty = false;
    writeStore(CACHE_KEY, []);
  }
  function dedupe(key, factory) {
    if (inflight.has(key)) return inflight.get(key);
    const p = Promise.resolve().then(factory).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  // src/api.js
  var TWITTER_BEARER_TOKEN = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
  var GROK_ENDPOINTS = ["/i/api/2/grok/translation.json", "https://api.x.com/2/grok/translation.json"];
  var DEAD_SHORT = 60 * 1e3;
  var DEAD_LONG = 30 * 60 * 1e3;
  var DEAD_AUTH = 5 * 60 * 1e3;
  var REQUEST_TIMEOUT = 15e3;
  var deadUntil = /* @__PURE__ */ new Map();
  var authFail = /* @__PURE__ */ new Map();
  var isDead = (url) => (deadUntil.get(url) || 0) > Date.now();
  var consecutive429 = 0;
  var recordRateLimitHit = () => ++consecutive429;
  var resetRateLimitStreak = () => {
    consecutive429 = 0;
  };
  function httpError(message, status, retryMs) {
    const e = new Error(message);
    e.status = status;
    if (retryMs) e.retryMs = retryMs;
    return e;
  }
  function retryMsFrom(resp) {
    const cap = 5 * 60 * 1e3;
    try {
      const ra = Number(resp.headers.get("retry-after"));
      if (ra > 0) return Math.min(ra * 1e3, cap);
      const reset = Number(resp.headers.get("x-rate-limit-reset"));
      if (reset > 0) {
        const ms = reset * 1e3 - Date.now();
        if (ms > 0) return Math.min(ms, cap);
      }
    } catch (_) {
    }
    return 0;
  }
  var cachedTargetLang = "";
  var targetLangExpires = 0;
  function resolveTargetLang() {
    if (config.targetLang && config.targetLang !== "None") return config.targetLang;
    const now = Date.now();
    if (cachedTargetLang && now < targetLangExpires) return cachedTargetLang;
    const raw = (getCookie("lang") || rootEl?.lang || navigator.language || "zh").toLowerCase();
    let res = "zh";
    if (raw.startsWith("zh")) res = /tw|hk|hant/.test(raw) ? "zh-Hant" : "zh";
    else res = raw.split("-")[0] || "zh";
    cachedTargetLang = res;
    targetLangExpires = now + 1500;
    return res;
  }
  function authHeaders(extra) {
    return {
      "authorization": `Bearer ${TWITTER_BEARER_TOKEN}`,
      "x-csrf-token": getCookie("ct0"),
      "x-twitter-auth-type": "OAuth2Session",
      "x-twitter-active-user": "yes",
      "x-twitter-client-language": getCookie("lang") || (navigator.language || "zh-cn").toLowerCase(),
      ...extra
    };
  }
  async function timedFetch(url, init2 = {}, timeout = REQUEST_TIMEOUT) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      return await fetch(url, { credentials: "include", ...init2, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  async function withRetry(fn, retries = 1) {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (err) {
        const transient = err instanceof TypeError || err?.status >= 500 && err.status < 600;
        if (i >= retries || !transient) throw err;
        await sleep(700 * (i + 1));
      }
    }
  }
  function makeResult(text, lang, provider, extra) {
    return {
      translation: text,
      sourceLanguage: "auto",
      localizedSourceLanguage: "",
      destinationLanguage: lang,
      provider,
      ...extra
    };
  }
  var META_RESPONSE_RE = /^(?:请(?:您)?(?:提供|给出|输入)(?:需要|您希望|要)?翻译的(?:文本|内容|句子)?|请提供文本|我将根据您的要求.*翻译|Please provide (?:the )?text|What would you like (?:me )?to translate|I need (?:the )?text to translate)/i;
  async function grokTranslate(payload) {
    let rateLimited = false;
    let retryMs = 0;
    for (const url of GROK_ENDPOINTS) {
      if (isDead(url)) continue;
      try {
        const resp = await timedFetch(url, {
          method: "POST",
          headers: authHeaders({ "content-type": "application/json" }),
          body: JSON.stringify(payload)
        });
        if (resp.ok) {
          authFail.delete(url);
          const data = await resp.json();
          const text = data?.result?.text;
          if (text) {
            if (META_RESPONSE_RE.test(text.trim())) return { text: null, rateLimited, retryMs };
            resetRateLimitStreak();
            return { text, rateLimited, retryMs };
          }
        } else if (resp.status === 404 || resp.status === 405) {
          deadUntil.set(url, Date.now() + DEAD_LONG);
        } else if (resp.status === 401 || resp.status === 403) {
          const n = (authFail.get(url) || 0) + 1;
          if (n >= 3) {
            authFail.delete(url);
            deadUntil.set(url, Date.now() + DEAD_AUTH);
          } else authFail.set(url, n);
        } else if (resp.status === 429) {
          rateLimited = true;
          retryMs = Math.max(retryMs, retryMsFrom(resp));
        }
      } catch (err) {
        if (err?.name !== "AbortError" && err instanceof TypeError) {
          deadUntil.set(url, Date.now() + (url.startsWith("/") ? DEAD_SHORT : DEAD_LONG));
        }
        console.warn("[X原生翻译] Grok 接口异常，尝试下一通道:", url, err);
      }
    }
    return { text: null, rateLimited, retryMs };
  }
  async function requestTranslation(tweetId, lang) {
    if (!getCookie("ct0")) throw httpError("请先登录 X", 401);
    const g = await grokTranslate({ content_type: "POST", id: tweetId, dst_lang: lang });
    if (g.text) return makeResult(g.text, lang, "Grok");
    const endpoint = `/i/api/1.1/strato/column/None/tweetId=${tweetId},destinationLanguage=Some(${lang}),translationSource=Some(X),feature=None,timeout=None,onlyCached=None/translation/service/translateTweet`;
    const resp = await timedFetch(endpoint, { method: "GET", headers: authHeaders() });
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      try {
        const d = await resp.json();
        if (d.errors?.[0]?.message) msg += `: ${d.errors[0].message}`;
      } catch (_) {
      }
      const limited = g.rateLimited || resp.status === 429;
      throw httpError(msg, limited ? 429 : resp.status, limited ? Math.max(g.retryMs, retryMsFrom(resp)) : 0);
    }
    const data = await resp.json();
    if (!data || !data.translation) throw httpError("暂无可用译文", 204);
    resetRateLimitStreak();
    return {
      translation: data.translation,
      sourceLanguage: data.sourceLanguage || "auto",
      localizedSourceLanguage: data.localizedSourceLanguage || "",
      destinationLanguage: data.destinationLanguage || lang,
      // 兜底通道如实标注来源，不再冒充 Grok
      provider: data.translationSource || "X"
    };
  }
  function getTranslation(tweetId, lang, force) {
    const key = `t|${tweetId}|${lang}`;
    if (force) {
      cache.delete(key);
      inflight.delete(key);
    }
    const hit = cacheGet(key);
    if (hit) return Promise.resolve(hit);
    return dedupe(key, async () => {
      const r = await withRetry(() => requestTranslation(tweetId, lang));
      cacheSet(key, r);
      return r;
    });
  }
  function friendlyError(err) {
    if (err?.name === "AbortError") return "请求超时，请稍后重试";
    if (err instanceof TypeError) return "网络异常，请检查连接";
    if (err?.status === 429) return "请求过于频繁 (429)，请稍后重试";
    if (err?.status === 401 || err?.status === 403) return "登录失效或无权限";
    return err?.message || String(err);
  }
  var lastDiscoverAt = /* @__PURE__ */ new Map();
  var GQL_FALLBACK = {
    UserByScreenName: {
      id: "AMIBMjtxEEATh4z8V9GtRg",
      features: [
        "hidden_profile_subscriptions_enabled",
        "verified_phone_label_enabled",
        "subscriptions_verification_info_is_identity_verified_enabled",
        "subscriptions_verification_info_verified_since_enabled",
        "highlights_tweets_tab_ui_enabled",
        "creator_subscriptions_tweet_preview_api_enabled",
        "responsive_web_graphql_skip_user_profile_image_extensions_enabled",
        "responsive_web_graphql_timeline_navigation_enabled"
      ],
      toggles: ["withAuxiliaryUserLabels"]
    }
  };
  var FALSE_FEATURES = /* @__PURE__ */ new Set([
    "verified_phone_label_enabled",
    "responsive_web_graphql_skip_user_profile_image_extensions_enabled"
  ]);
  function scriptUrls() {
    const urls = /* @__PURE__ */ new Set();
    document.querySelectorAll("script[src]").forEach((s) => urls.add(s.src));
    try {
      performance.getEntriesByType("resource").forEach((r) => {
        if (/\.js(\?|$)/.test(r.name)) urls.add(r.name);
      });
    } catch (_) {
    }
    const rank = (u) => /\/api\./.test(u) ? 0 : /\/main\./.test(u) ? 1 : 2;
    return Array.from(urls).filter((u) => /^https:\/\/abs\.twimg\.com\/.+\.js(\?|$)/.test(u)).sort((a, b) => rank(a) - rank(b));
  }
  function parseGqlOp(text, op) {
    const idm = text.match(new RegExp(`queryId:\\s*"([\\w-]+)"\\s*,\\s*operationName:\\s*"${op}"`));
    if (!idm) return null;
    const after = text.slice(idm.index, idm.index + 8e3);
    const end = after.indexOf("}}");
    const seg = end > 0 ? after.slice(0, end) : after;
    const names = (key) => {
      const m = seg.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`));
      return m ? Array.from(m[1].matchAll(/"([^"]+)"/g), (x) => x[1]) : [];
    };
    return { id: idm[1], features: names("featureSwitches"), toggles: names("fieldToggles") };
  }
  async function discoverGqlOp(op) {
    const urls = scriptUrls().slice(0, 40);
    const CONCURRENCY = 4;
    let found = null;
    for (let i = 0; i < urls.length && !found; i += CONCURRENCY) {
      const batch = urls.slice(i, i + CONCURRENCY);
      const results = await Promise.all(batch.map(async (url) => {
        if (found) return null;
        try {
          const resp = await timedFetch(url, { credentials: "omit" }, 12e3);
          if (!resp.ok) return null;
          return parseGqlOp(await resp.text(), op);
        } catch (_) {
          return null;
        }
      }));
      found = results.find(Boolean);
      if (found) return found;
    }
    return null;
  }
  async function getGqlOp(op, refresh = false) {
    const store = readStore(QID_KEY, {}) || {};
    const hit = store[op];
    if (!refresh) return hit || GQL_FALLBACK[op] || null;
    if (Date.now() - (lastDiscoverAt.get(op) || 0) > 10 * 60 * 1e3) {
      lastDiscoverAt.set(op, Date.now());
      const found = await dedupe(`gql|${op}`, () => discoverGqlOp(op));
      if (found) {
        store[op] = { ...found, t: Date.now() };
        writeStore(QID_KEY, store);
        return store[op];
      }
    }
    return hit || GQL_FALLBACK[op] || null;
  }
  async function gqlUserIdByScreenName(screenName) {
    let opInfo = await getGqlOp("UserByScreenName");
    const extra = {};
    for (let i = 0; i < 3 && opInfo; i++) {
      const features = {};
      opInfo.features.forEach((k) => {
        features[k] = !FALSE_FEATURES.has(k);
      });
      Object.assign(features, extra);
      const toggles = {};
      (opInfo.toggles || []).forEach((k) => {
        toggles[k] = true;
      });
      const q = [
        `variables=${encodeURIComponent(JSON.stringify({ screen_name: screenName, withSafetyModeUserFields: true }))}`,
        `features=${encodeURIComponent(JSON.stringify(features))}`
      ];
      if (Object.keys(toggles).length) q.push(`fieldToggles=${encodeURIComponent(JSON.stringify(toggles))}`);
      const resp = await timedFetch(`${location.origin}/i/api/graphql/${opInfo.id}/UserByScreenName?${q.join("&")}`, {
        headers: authHeaders()
      });
      if (resp.ok) {
        const data = await resp.json();
        return data?.data?.user?.result?.rest_id || null;
      }
      if (resp.status === 429) throw httpError("请求过于频繁 (429)", 429, retryMsFrom(resp));
      const body = await resp.text().catch(() => "");
      const miss = body.match(/features cannot be null:\s*([\w,\s]+?)(?:["\\.]|$)/i);
      if (miss) {
        miss[1].split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean).forEach((k) => {
          extra[k] = true;
        });
        continue;
      }
      if (i === 0) {
        opInfo = await getGqlOp("UserByScreenName", true) || opInfo;
        continue;
      }
      break;
    }
    return null;
  }
  function userIdFromJsonLd(screenName) {
    try {
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        const e = JSON.parse(s.textContent || "null")?.mainEntity;
        if (e?.identifier && String(e.additionalName || "").toLowerCase() === screenName.toLowerCase()) {
          return String(e.identifier);
        }
      }
    } catch (_) {
    }
    return null;
  }
  async function getUserIdByScreenName(screenName) {
    if (!screenName) return null;
    const key = `u|${screenName.toLowerCase()}`;
    const hit = cacheGet(key);
    if (hit) return hit.id;
    const ld = userIdFromJsonLd(screenName);
    if (ld) {
      cacheSet(key, { id: ld });
      return ld;
    }
    if ((userIdFail.get(key) || 0) > Date.now() - 2 * 60 * 1e3) return null;
    return dedupe(key, async () => {
      try {
        const id = await withRetry(() => gqlUserIdByScreenName(screenName));
        if (id) {
          cacheSet(key, { id });
          return id;
        }
      } catch (err) {
        if (err?.status === 429) throw err;
        console.warn("[X原生翻译] 获取用户 ID 失败:", err);
      }
      userIdFail.set(key, Date.now());
      return null;
    });
  }
  function getBioTranslation(userId, lang, force) {
    const key = `b|${userId}|${lang}`;
    if (force) {
      cache.delete(key);
      inflight.delete(key);
    }
    const hit = cacheGet(key);
    if (hit) return Promise.resolve(hit);
    return dedupe(key, async () => {
      const g = await grokTranslate({ content_type: "BIO", id: userId, dst_lang: lang });
      let result = g.text ? makeResult(g.text, lang, "Grok") : null;
      if (!result) {
        try {
          const dst = config.targetLang === "None" ? "None" : `Some(${lang})`;
          const resp = await timedFetch(
            `${location.origin}/i/api/1.1/strato/column/None/profileUserId=${userId},destinationLanguage=${dst},translationSource=Some(Google)/translation/service/translateProfile`,
            { method: "GET", headers: authHeaders() }
          );
          if (resp.ok) {
            const d = await resp.json();
            if (d?.profileTranslation?.translation) {
              resetRateLimitStreak();
              result = makeResult(d.profileTranslation.translation, lang, "Google");
            }
          } else if (resp.status === 429) {
            g.rateLimited = true;
            g.retryMs = Math.max(g.retryMs || 0, retryMsFrom(resp));
          }
        } catch (_) {
        }
      }
      if (!result) {
        if (g.rateLimited) throw httpError("请求过于频繁 (429)", 429, g.retryMs);
        return null;
      }
      cacheSet(key, result);
      return result;
    });
  }

  // src/tweet.js
  var boxOf = (el) => {
    if (!el?.parentElement) return null;
    let sib = el.nextElementSibling;
    while (sib) {
      if (sib.classList?.contains("xt-box")) return sib;
      if (sib.matches?.(TEXT_SEL)) break;
      sib = sib.nextElementSibling;
    }
    return null;
  };
  var RESERVED_PATHS = /* @__PURE__ */ new Set([
    "home",
    "explore",
    "notifications",
    "messages",
    "i",
    "settings",
    "search",
    "compose",
    "login",
    "logout",
    "signup",
    "tos",
    "privacy",
    "hashtag",
    "intent",
    "share"
  ]);
  function screenNameFromPath() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/|$)/);
    return m && !RESERVED_PATHS.has(m[1].toLowerCase()) ? m[1] : "";
  }
  function bioIdentity(bioEl) {
    const hover = !!bioEl.closest(HOVER_SEL);
    const inCell = !hover && !!bioEl.closest(CELL_SEL);
    let uid = "";
    let sn = "";
    let node = bioEl.parentElement;
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
      const fb = node.querySelector('[data-testid$="-follow"], [data-testid$="-unfollow"]');
      const m = fb && !bioEl.contains(fb) ? fb.getAttribute("data-testid").match(/^(\d+)-(?:un)?follow$/) : null;
      if (m) uid = m[1];
      const av = node.querySelector('[data-testid^="UserAvatar-Container-"]');
      if (av && !bioEl.contains(av)) sn = av.getAttribute("data-testid").slice("UserAvatar-Container-".length);
      if (uid || sn) break;
      if (hover && node.matches(HOVER_SEL)) break;
      if (inCell && node.matches(CELL_SEL)) break;
      if (node.matches('[data-testid="primaryColumn"], main, body')) break;
    }
    if (!hover && !inCell) {
      const pathSn = screenNameFromPath();
      if (pathSn) {
        if (sn && sn.toLowerCase() !== pathSn.toLowerCase()) uid = "";
        sn = pathSn;
      }
    } else if (!sn) {
      for (const s of (bioEl.closest(HOVER_SEL) || bioEl.closest(CELL_SEL) || document).querySelectorAll("span")) {
        if (bioEl.contains(s)) continue;
        const t = (s.textContent || "").trim();
        if (/^@[A-Za-z0-9_]{1,15}$/.test(t)) {
          sn = t.slice(1);
          break;
        }
      }
    }
    return { uid, sn, key: sn ? sn.toLowerCase() : uid };
  }
  var isValidTweetText = (el) => !!el && el.nodeType === 1 && !!el.matches?.(TEXT_SEL) && !el.closest?.(COMPOSER_EXCL_SEL);
  var queryTweetTexts = (root = document) => root?.querySelectorAll ? Array.from(root.querySelectorAll(TEXT_SEL)).filter((el) => !el.closest?.(COMPOSER_EXCL_SEL)) : [];
  var closestTweetText = (target) => {
    const el = target?.closest?.(TEXT_SEL);
    return el && !el.closest?.(COMPOSER_EXCL_SEL) ? el : null;
  };
  function outerArticleOf(node) {
    let a = node?.closest?.("article") || null;
    while (a?.parentElement) {
      const p = a.parentElement.closest("article");
      if (!p) break;
      a = p;
    }
    return a;
  }
  function quoteBoxOf(node, article) {
    if (!node || !article) return null;
    const linkBox = node.parentElement ? node.parentElement.closest(QUOTE_BOX_SEL) : null;
    if (linkBox && linkBox !== article && article.contains(linkBox)) return linkBox;
    const innerArt = node.closest?.("article");
    if (innerArt && innerArt !== article && article.contains(innerArt)) return innerArt;
    return null;
  }
  var inQuoteBox = (node, article) => !!quoteBoxOf(node, article);
  function getTweetContext(el) {
    const article = outerArticleOf(el);
    if (!article) return null;
    const texts = queryTweetTexts(article);
    const box = quoteBoxOf(el, article);
    const isQuote = !!box || texts.length > 1 && texts[0] !== el;
    return { article, isQuote, box, scope: box || article };
  }
  function scopedAll(ctx, selector) {
    return Array.from(ctx.scope.querySelectorAll(selector)).filter((n) => !n.closest?.(COMPOSER_EXCL_SEL) && (ctx.isQuote || !inQuoteBox(n, ctx.article)));
  }
  var idFromHref = (a) => {
    const href = typeof a === "string" ? a : a?.getAttribute?.("href") || a?.getAttribute?.("data-href");
    return href?.match(/\/status\/(\d+)/)?.[1] || null;
  };
  var EXACT_STATUS_RE = /^\/[^/]+\/status\/(\d+)$/;
  var isExcludedLink = (a, article) => !a || !!a.closest?.(COMPOSER_EXCL_SEL) || !!a.closest?.(TEXT_SEL) || !!article && inQuoteBox(a, article);
  function findMainTweetId(article) {
    if (!article) return null;
    const timeLink = Array.from(article.querySelectorAll("time")).map((t) => t.closest("a")).find((a) => !isExcludedLink(a, article));
    const fromTime = idFromHref(timeLink);
    if (fromTime) return fromTime;
    const links = Array.from(article.querySelectorAll('a[href*="/status/"]')).filter((a) => !isExcludedLink(a, article));
    const exactLink = links.find((a) => EXACT_STATUS_RE.test(a.getAttribute("href") || ""));
    if (exactLink) return idFromHref(exactLink);
    const outerHrefEl = article.parentElement?.closest?.('[data-href*="/status/"]');
    const fromOuter = idFromHref(outerHrefEl);
    if (fromOuter) return fromOuter;
    for (const a of links) {
      const id = idFromHref(a);
      if (id) return id;
    }
    const pageId = idFromHref(location.pathname);
    if (pageId) return pageId;
    return null;
  }
  function findTweetId(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;
    if (ctx.isQuote) {
      if (!ctx.box) return null;
      const fromBox = idFromHref(ctx.box);
      if (fromBox) return fromBox;
      const links = Array.from(ctx.box.querySelectorAll('a[href*="/status/"]')).filter((a) => !isExcludedLink(a, null));
      const exact = links.find((a) => EXACT_STATUS_RE.test(a.getAttribute("href") || ""));
      if (exact) return idFromHref(exact);
      const timeA = ctx.box.querySelector("time")?.closest("a");
      return idFromHref(timeA) || idFromHref(links[0]) || null;
    }
    return findMainTweetId(ctx.article);
  }
  var NO_LANG = /* @__PURE__ */ new Set(["", "und", "qam", "qct", "qht", "qme", "qst", "zxx"]);
  var KANA_HANGUL_RE = /[\u3040-\u30ff\uac00-\ud7af]/;
  var baseLang = (l) => (l || "").toLowerCase().split("-")[0];
  var cleanText = (t) => (t || "").replace(/https?:\/\/\S+/g, "").replace(/[@＠]\w+/g, "").trim();
  function isTextChinese(text) {
    if (KANA_HANGUL_RE.test(text)) return false;
    const han = text.match(new RegExp("\\p{Script=Han}", "gu"));
    if (!han) return false;
    const letters = text.match(new RegExp("\\p{L}", "gu")) || [];
    return letters.length > 0 && han.length / letters.length > 0.3;
  }
  function scriptMatchesTarget(text, target) {
    const letters = text.match(new RegExp("\\p{L}", "gu")) || [];
    if (!letters.length) return false;
    const ratio = (re) => (text.match(re) || []).length / letters.length;
    switch (target) {
      case "ja":
        return /[\u3040-\u30ff]/.test(text) && ratio(/[\u3040-\u30ff\p{Script=Han}]/gu) > 0.5;
      case "ko":
        return ratio(new RegExp("\\p{Script=Hangul}", "gu")) > 0.5;
      case "ru":
        return ratio(new RegExp("\\p{Script=Cyrillic}", "gu")) > 0.6;
      default:
        return false;
    }
  }
  function isAlreadyTarget(el, text, targetLang) {
    const target = baseLang(targetLang);
    const hint = baseLang(el.getAttribute("lang"));
    const hasHint = !NO_LANG.has(hint);
    if (target === "zh") {
      if (KANA_HANGUL_RE.test(text)) return false;
      if (hasHint) return hint === "zh";
      return isTextChinese(text);
    }
    if (hasHint) return hint === target;
    return scriptMatchesTarget(text, target);
  }
  function shouldSkip(el) {
    const text = cleanText(el.textContent);
    if (!new RegExp("\\p{L}", "u").test(text)) return true;
    if (!config.skipSame) return false;
    return isAlreadyTarget(el, text, resolveTargetLang());
  }
  var displayNames = null;
  var langNameCache = /* @__PURE__ */ new Map();
  function langName(code) {
    if (!code || code === "auto" || NO_LANG.has(baseLang(code))) return "";
    if (langNameCache.has(code)) return langNameCache.get(code);
    let name = code;
    try {
      displayNames = displayNames || new Intl.DisplayNames(["zh-CN"], { type: "language" });
      name = displayNames.of(code) || code;
    } catch (_) {
    }
    langNameCache.set(code, name);
    return name;
  }
  var NATIVE_BTN_RE = /^(显示翻译|翻译帖子|翻译推文|顯示翻譯|翻譯貼文|Show translation|Translate post|Translate Tweet|ポストを翻訳|ツイートを翻訳|翻訳を表示|번역 보기|게시물 번역하기|Mostrar traducción|Traducir publicación|Afficher la traduction|Traduire le post|Übersetzung anzeigen|Post übersetzen|Показать перевод|Перевести пост)$/i;
  var NATIVE_ORIG_BTN_RE = /^(显示原文|顯示原文|Show original|原文を表示|オリジナルを表示|원문 보기|Mostrar original|Afficher l'original|Original anzeigen|Показать оригинал)$/i;
  var NATIVE_ORIG_STRIP_RE = /显示原文|顯示原文|Show original|原文を表示|オリジナルを表示|원문 보기|Mostrar original|Afficher l'original|Original anzeigen|Показать оригинал/gi;
  var NATIVE_HEADER_RE = /(?:翻译自|翻譯自|Translated from|翻訳:|번역:|Traducido de|Traduit de|Übersetzt aus|Переведено с)\s*([^\s·\n]+)/i;
  var NATIVE_RATE_RE = /^(?:评价此翻译|評價此翻譯|Rate this translation|この翻訳を評価|이 번역 평가|Califica esta traducción|Évaluer cette traduction|Diese Übersetzung bewerten|Оценить этот перевод)/i;
  var NATIVE_HINT_RE = /翻译|翻譯|翻訳|번역|[Tt]ranslat|[Tt]raduc|[Tt]raduit|[Üü]bersetz|перевод|перевед/;
  var SHOW_MORE_RE = /^(显示更多|顯示更多|Show more|さらに表示|もっと見る|더 보기|Mostrar más|Afficher plus|Mehr anzeigen|Показать ещё)$/i;
  function findNativeTranslateButton(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;
    return scopedAll(ctx, 'button, [role="button"]').find((b) => !b.closest(".xt-box") && NATIVE_BTN_RE.test((b.textContent || "").trim())) || null;
  }
  var isBarSized = (n) => !!n && !n.querySelector(TEXT_SEL) && !n.querySelector("a[href], time, [data-post-avatar], [data-engagement-action]") && (n.textContent || "").length <= 80;
  var markNative = (n) => {
    if (n && !n.hasAttribute("data-xt-native")) n.setAttribute("data-xt-native", "hide");
  };
  var unmarkNative = (n) => {
    if (n && n.hasAttribute("data-xt-native")) n.removeAttribute("data-xt-native");
  };
  function promoteNativeBar(el, article) {
    let cur = el;
    while (cur && cur !== article && cur.parentElement && cur.parentElement !== article && isBarSized(cur.parentElement)) {
      cur = cur.parentElement;
    }
    return cur;
  }
  function isNativeHeaderBar(bar) {
    return !!bar && !bar.closest(".xt-box") && isBarSized(bar) && !!bar.querySelector("svg") && NATIVE_HEADER_RE.test(bar.textContent || "");
  }
  function findNativeHeaderBars(article) {
    if (!article) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const span of article.querySelectorAll("span")) {
      if (span.closest(".xt-box") || span.closest(COMPOSER_EXCL_SEL)) continue;
      if (!NATIVE_HEADER_RE.test(span.textContent || "")) continue;
      let cur = span.parentElement;
      while (cur && cur !== article && !isNativeHeaderBar(cur)) cur = cur.parentElement;
      if (!cur || cur === article) continue;
      const bar = promoteNativeBar(cur, article);
      if (bar && !seen.has(bar)) {
        seen.add(bar);
        out.push(bar);
      }
    }
    for (const bar of article.querySelectorAll('div[dir="ltr"]')) {
      if (!isNativeHeaderBar(bar)) continue;
      const top = promoteNativeBar(bar, article);
      if (top && !seen.has(top)) {
        seen.add(top);
        out.push(top);
      }
    }
    return out.filter((b) => !out.some((other) => other !== b && other.contains(b)));
  }
  function extractNativeSourceLang(bar, fallbackLang) {
    const headerText = (bar?.textContent || "").replace(NATIVE_ORIG_STRIP_RE, "").trim();
    const m = headerText.match(NATIVE_HEADER_RE);
    return m && m[1] ? m[1].trim() : langName(fallbackLang);
  }
  function findTextElForBar(bar, article) {
    if (bar.nextElementSibling?.matches?.(TEXT_SEL)) return bar.nextElementSibling;
    let curr = bar;
    while (curr && curr !== article) {
      const t = curr.parentElement?.querySelector(TEXT_SEL);
      if (t && !t.closest?.(COMPOSER_EXCL_SEL)) return t;
      curr = curr.parentElement;
    }
    return null;
  }
  function hideNativeTranslateBar(article, includeShowBtn = false) {
    if (!article) return;
    for (const b of article.querySelectorAll('button, [role="button"]')) {
      if (b.closest(".xt-box") || b.closest(COMPOSER_EXCL_SEL)) continue;
      const t = (b.textContent || "").trim();
      const isShow = NATIVE_BTN_RE.test(t);
      if (NATIVE_ORIG_BTN_RE.test(t) || includeShowBtn && isShow) {
        const rawBar = b.closest('div[dir="ltr"]') || b.parentElement;
        const bar = isBarSized(rawBar) ? promoteNativeBar(rawBar, article) : null;
        markNative(bar || b);
      }
    }
    const thumbBtn = article.querySelector('button[data-testid="thumbsUpVoteButton"], button[data-testid="thumbsDownVoteButton"]');
    if (thumbBtn) {
      const wrap = promoteNativeBar(thumbBtn.parentElement, article);
      if (isBarSized(wrap)) markNative(wrap);
    }
    for (const s of article.querySelectorAll('span[role="status"], span')) {
      if (s.closest(".xt-box") || s.closest(COMPOSER_EXCL_SEL)) continue;
      if (!NATIVE_RATE_RE.test((s.textContent || "").trim())) continue;
      const wrap = promoteNativeBar(s.parentElement, article);
      if (isBarSized(wrap) && wrap.querySelector('button, [role="button"]')) markNative(wrap);
    }
    for (const bar of findNativeHeaderBars(article)) {
      const textEl = findTextElForBar(bar, article);
      if (textEl && (textEl.dataset.xtStatus === "translated" || boxOf(textEl))) {
        markNative(bar);
      } else {
        unmarkNative(bar);
      }
    }
  }
  function hideNativeButtonFor(el) {
    if (!config.takeoverNative) return;
    const article = outerArticleOf(el);
    const btn = findNativeTranslateButton(el);
    if (btn) {
      const rawBar = btn.closest('div[dir="ltr"]') || btn.parentElement;
      const bar = isBarSized(rawBar) ? promoteNativeBar(rawBar, article) : null;
      markNative(bar || btn);
    }
    hideNativeTranslateBar(article);
  }
  function textElForButton(btn) {
    const article = outerArticleOf(btn);
    if (!article) return null;
    const box = quoteBoxOf(btn, article);
    const scope = box || article;
    return queryTweetTexts(scope).find((n) => !!box || !inQuoteBox(n, article)) || null;
  }
  function hasNativeShowMore(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return false;
    const btn = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]')[0] || scopedAll(ctx, 'button, [role="button"]').find((b) => !b.closest(".xt-box") && SHOW_MORE_RE.test((b.textContent || "").trim()));
    return !!btn;
  }
  function expandIfTruncated(el) {
    if (!config.autoExpand) return;
    if (el.dataset.xtExpanded) return;
    const ctx = getTweetContext(el);
    if (!ctx) return;
    const btn = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]')[0] || scopedAll(ctx, 'button, [role="button"]').find((b) => SHOW_MORE_RE.test((b.textContent || "").trim()));
    if (btn) {
      el.dataset.xtExpanded = "1";
      try {
        btn.click();
      } catch (e) {
        console.warn("[X原生翻译] 自动展开长推文失败:", e);
      }
    }
  }
  function expandMainTweet(el) {
    if (!config.autoExpand || !isDetailPage()) return;
    const pageId = idFromHref(location.pathname);
    if (pageId && findTweetId(el) === pageId) expandIfTruncated(el);
  }
  var FOLLOW_TEXT_RE = /(?:正在关注|关注者|Followers|Following|个人资料概要|Profile summary)/i;
  function isMetadataRow(n) {
    if (!n || n.nodeType !== 1) return false;
    if (n.matches('[data-testid*="UserProfileHeader_Items"], [data-testid*="UserLocation"], [data-testid*="UserUrl"], [data-testid*="UserJoinDate"], [data-testid*="UserBirthdate"], [data-testid*="UserProfessionalCategory"]') || n.querySelector('[data-testid*="UserProfileHeader_Items"], [data-testid*="UserLocation"], [data-testid*="UserUrl"], [data-testid*="UserJoinDate"], [data-testid*="UserBirthdate"], [data-testid*="UserProfessionalCategory"]')) {
      return true;
    }
    const svgs = n.querySelectorAll("svg");
    const text = (n.textContent || "").trim();
    if (svgs.length >= 1 && text.length < 60) {
      if (/(?:加入|Joined|Born|South Asia|Android|iOS|t\.co|http)/i.test(text) || n.querySelector('a[href*="place:"], a[href*="t.co"], a[href*="search?q="]')) {
        return true;
      }
    }
    if (svgs.length >= 2 && text.length < 50) return true;
    return false;
  }
  function isBioCandidate(n) {
    if (!n || n.nodeType !== 1) return false;
    const text = (n.textContent || "").trim();
    if (!text || !new RegExp("\\p{L}", "u").test(text)) return false;
    if (n.matches("button") || n.querySelector('button, [data-testid*="follow"], [data-testid^="UserAvatar"], [data-testid="User-Name"]')) return false;
    if (text.startsWith("@") && !text.includes(" ")) return false;
    if (FOLLOW_TEXT_RE.test(text) && text.length < 40) return false;
    if (isMetadataRow(n)) return false;
    return true;
  }
  function findHoverBioHeuristic(card) {
    const followAnchor = Array.from(card.querySelectorAll('a[href*="follow"], span')).find((el) => {
      const t = el.textContent?.trim();
      return /^(?:正在关注|关注者|Followers|Following)$/.test(t) || /follow(?:ers|ing)/i.test(el.getAttribute("href") || "");
    });
    if (followAnchor) {
      let row = followAnchor;
      for (let i = 0; row && row !== card && i < 6; i++, row = row.parentElement) {
        const prev = row.previousElementSibling;
        if (!prev) continue;
        if (isMetadataRow(prev)) {
          const bioBeforeMeta = prev.previousElementSibling;
          if (bioBeforeMeta && isBioCandidate(bioBeforeMeta)) return bioBeforeMeta;
          continue;
        }
        if (isBioCandidate(prev)) return prev;
        const t = (prev.textContent || "").trim();
        if (!FOLLOW_TEXT_RE.test(t)) break;
      }
    }
    const handleSpan = Array.from(card.querySelectorAll("span")).find((s) => s.textContent?.trim().startsWith("@") && s.textContent?.trim().length > 1);
    if (!handleSpan) return null;
    let nameHandleBox = handleSpan;
    while (nameHandleBox && nameHandleBox.parentElement !== card) {
      if (nameHandleBox.parentElement?.children?.length > 2) break;
      nameHandleBox = nameHandleBox.parentElement;
    }
    let curr = nameHandleBox?.nextElementSibling;
    while (curr) {
      const text = curr.textContent?.trim();
      if (FOLLOW_TEXT_RE.test(text) && !text.includes("\n")) break;
      if (isBioCandidate(curr)) return curr;
      curr = curr.nextElementSibling;
    }
    return null;
  }
  function isNewUiBioEl(el) {
    if (!el || el.nodeType !== 1 || !el.matches?.(NEW_BIO_SEL)) return false;
    if (el.closest("article, section, aside, form, [data-composer], .xt-box, .xt-overlay")) return false;
    return !!screenNameFromPath();
  }
  function getBioElements() {
    const list = Array.from(document.querySelectorAll(BIO_SEL)).filter((b) => !b.closest(CELL_SEL));
    if (screenNameFromPath()) {
      for (const el of document.querySelectorAll(NEW_BIO_SEL)) {
        if (isNewUiBioEl(el) && !list.includes(el)) {
          el.dataset.xtSlot = "bio";
          list.push(el);
        }
      }
    }
    document.querySelectorAll(HOVER_SEL).forEach((card) => {
      if (card.querySelector(".xt-box") || card.querySelector(BIO_SEL)) return;
      const found = findHoverBioHeuristic(card);
      if (found && !list.includes(found)) list.push(found);
    });
    return list;
  }

  // src/render.js
  var openSettingsFn = null;
  var setSettingsOpener = (fn) => {
    openSettingsFn = fn;
  };
  var canAnimate = (box) => motionOn() && box.isConnected && typeof box.animate === "function" && inViewport(box);
  function runBoxAnim(box, keyframes, opts, onEnd) {
    box._anim?.cancel();
    const anim = box.animate(keyframes, opts);
    box._anim = anim;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      if (box._anim === anim) box._anim = null;
      onEnd?.();
    };
    anim.onfinish = end;
    anim.oncancel = end;
    return anim;
  }
  function animateIn(box) {
    if (!canAnimate(box)) return;
    const kf = motionFull() ? [{ opacity: 0, transform: "translateY(-6px) scale(.988)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }];
    runBoxAnim(box, kf, {
      duration: motionFull() ? 260 : 180,
      easing: motionFull() ? EASE : "ease-out"
    });
  }
  function morph(box, mutate) {
    box._anim?.cancel();
    mutate();
    if (!canAnimate(box)) return;
    const kf = motionFull() ? [{ opacity: 0.45, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0.45 }, { opacity: 1 }];
    runBoxAnim(box, kf, {
      duration: motionFull() ? 200 : 160,
      easing: motionFull() ? EASE : "ease-out"
    });
  }
  function collapseAndRemove(box) {
    if (!box) return;
    restoreHiddenShowMore(box);
    if (!box.isConnected) return;
    if (!canAnimate(box)) {
      box.remove();
      return;
    }
    const kf = motionFull() ? [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px) scale(.988)" }] : [{ opacity: 1 }, { opacity: 0 }];
    runBoxAnim(box, kf, { duration: 180, easing: "ease-in", fill: "forwards" }, () => box.remove());
  }
  var TAB_VIEWS = ["translation", "bilingual", "original"];
  var TAB_LABELS = { translation: "译文", bilingual: "对照", original: "原文" };
  var SLOT_KEY = { tweet: "mode", bio: "bioMode", hoverCard: "hoverCardMode" };
  var ENTITY_RE = new RegExp(`https?:\\/\\/[^\\s<>"']+|(?<![\\w@])@[a-zA-Z0-9_]{1,15}|(?<![\\w#])[#＃][\\p{L}\\p{N}_]+|(?<![\\w$])\\$[A-Za-z]{1,6}\\b`, "gu");
  var TRAIL_PUNCT_RE = /[.,;:!?)\]}>，。；：！？）》】]+$/;
  function renderFormattedText(text) {
    const nodes = [];
    let lastIdx = 0;
    const link = (href, label) => h("a", {
      class: "xt-entity",
      href,
      target: "_blank",
      rel: "noopener noreferrer",
      onClick: stopEvt
    }, label);
    for (const m of text.matchAll(ENTITY_RE)) {
      const start = m.index;
      if (start > lastIdx) nodes.push(text.slice(lastIdx, start));
      let token = m[0];
      let suffix = "";
      if (token.startsWith("http")) {
        const pm = token.match(TRAIL_PUNCT_RE);
        if (pm) {
          suffix = pm[0];
          token = token.slice(0, -suffix.length);
        }
        nodes.push(link(token, token));
      } else if (token.startsWith("@")) {
        nodes.push(link(`https://x.com/${token.slice(1)}`, token));
      } else if (token.startsWith("$")) {
        nodes.push(link(`https://x.com/search?q=${encodeURIComponent(token)}&src=cashtag_click`, token));
      } else {
        nodes.push(link(`https://x.com/hashtag/${encodeURIComponent(token.slice(1))}`, token));
      }
      if (suffix) nodes.push(suffix);
      lastIdx = start + m[0].length;
    }
    if (lastIdx < text.length) nodes.push(text.slice(lastIdx));
    return nodes;
  }
  function mountOriginalMirror(el, origText, origLang) {
    if (!el || !el.isConnected || !origText) return null;
    removeOriginalMirror(el);
    const cs = getComputedStyle(el);
    const mirror = h("div", {
      class: "xt-orig-mirror",
      dir: "auto",
      lang: origLang || el.getAttribute("lang") || null,
      onClick: (e) => {
        if (window.getSelection?.()?.toString()) e.stopPropagation();
      }
    }, ...renderFormattedText(origText));
    if (cs.fontSize) mirror.style.setProperty("--xt-fs", cs.fontSize);
    if (cs.fontWeight) mirror.style.setProperty("--xt-fw", cs.fontWeight);
    if (cs.fontFamily) mirror.style.setProperty("--xt-ff", cs.fontFamily);
    el.setAttribute("data-xt-native-replaced", "1");
    el._xtMirror = mirror;
    el.after(mirror);
    return mirror;
  }
  function removeOriginalMirror(el) {
    if (!el) return;
    if (el._xtMirror) {
      el._xtMirror.remove();
      el._xtMirror = null;
    }
    el.removeAttribute("data-xt-native-replaced");
  }
  function restoreHiddenShowMore(box) {
    if (!box?._hiddenShowMore) return;
    for (const node of box._hiddenShowMore) node.removeAttribute("data-xt-orig-hidden");
    box._hiddenShowMore = null;
  }
  function applyView(box, el, view) {
    restoreHiddenShowMore(box);
    const viewEl = el?._xtMirror || el;
    if (view) {
      box.dataset.view = view;
      if (viewEl) viewEl.dataset.xtView = view;
      if (view === "translation" && el?.matches?.(TEXT_SEL) && !el.nextElementSibling?.matches?.('[data-testid="tweet-text-show-more-link"]')) {
        const ctx = getTweetContext(el);
        if (ctx) {
          const links = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]');
          if (links.length) {
            links.forEach((n) => n.setAttribute("data-xt-orig-hidden", "1"));
            box._hiddenShowMore = links;
          }
        }
      }
    } else {
      delete box.dataset.view;
      if (viewEl) delete viewEl.dataset.xtView;
    }
  }
  function setState(box, state) {
    box.dataset.state = state;
    if (state === "loading") box.setAttribute("aria-busy", "true");
    else box.removeAttribute("aria-busy");
  }
  function slotOf(el) {
    if (el.closest(HOVER_SEL)) return "hoverCard";
    if (el.matches(BIO_SEL) || el.dataset?.xtSlot === "bio" || el.closest('[data-testid="UserProfileHeader_Items"]')) return "bio";
    return "tweet";
  }
  var viewOfSlot = (slot) => MODE_TO_VIEW[config[SLOT_KEY[slot]]] || "translation";
  var boxTextMap = /* @__PURE__ */ new WeakMap();
  function textElOfBox(box) {
    const mapped = box && boxTextMap.get(box);
    if (mapped && mapped.isConnected) return mapped;
    let p = box?.previousElementSibling || null;
    while (p && (p.matches?.('[data-testid="tweet-text-show-more-link"]') || p.classList?.contains("xt-orig-mirror"))) {
      p = p.previousElementSibling;
    }
    return p;
  }
  function syncActiveBoxesMode(slot) {
    document.querySelectorAll('.xt-box[data-state="done"]').forEach((b) => {
      const el = textElOfBox(b);
      if (!el) return;
      const s = slotOf(el);
      if (slot === "all" || s === slot) b._setView?.(viewOfSlot(s));
    });
  }
  function mountBox(el, id) {
    const measureEl = el._xtMirror || el;
    const cs = getComputedStyle(measureEl);
    const lh = parseFloat(cs.lineHeight) || 20;
    const estLines = Math.max(1, Math.min(4, Math.round(measureEl.offsetHeight / lh) || 2));
    const next = el.nextElementSibling;
    const showMore = next?.matches?.('[data-testid="tweet-text-show-more-link"]') ? next : null;
    el.parentElement?.querySelectorAll(":scope > .xt-box").forEach((c) => {
      restoreHiddenShowMore(c);
      c.remove();
    });
    const box = h("div", {
      class: "xt-box",
      "data-tweet-id": id,
      onClick: (e) => {
        if (window.getSelection?.()?.toString()) e.stopPropagation();
      }
    });
    setState(box, "loading");
    if (cs.fontSize) box.style.setProperty("--xt-fs", cs.fontSize);
    if (cs.fontWeight) box.style.setProperty("--xt-fw", cs.fontWeight);
    if (cs.fontFamily) box.style.setProperty("--xt-ff", cs.fontFamily);
    box._estLines = estLines;
    boxTextMap.set(box, el);
    if (el._xtMirror && el._xtMirror.isConnected) {
      el._xtMirror.after(box);
    } else if (showMore) {
      showMore.after(box);
    } else {
      el.after(box);
    }
    return box;
  }
  function resetEl(el) {
    const b = boxOf(el);
    if (b) {
      restoreHiddenShowMore(b);
      b.remove();
    }
    removeOriginalMirror(el);
    el._xtJob = 0;
    el._xtRetry = 0;
    el.classList.remove("xt-clamped");
    for (const k of ["xtStatus", "xtView", "xtKey", "xtExpanded", "xtQueued", "xtErrAt"]) delete el.dataset[k];
  }
  function refreshReused(el) {
    if (!el.dataset.xtStatus || !el.dataset.xtKey) return;
    const id = findTweetId(el);
    if (id && id !== el.dataset.xtKey) resetEl(el);
  }
  function renderLoading(box, el, keepHidden) {
    setState(box, "loading");
    applyView(box, el, keepHidden ? "translation" : null);
    const lines = box._estLines || 2;
    box.replaceChildren(
      h(
        "div",
        { class: "xt-head", onClick: stopEvt },
        h(
          "span",
          { class: "xt-brand" },
          icon("grok", 13),
          h("span", { class: "xt-brand-name" }, "Grok 正在翻译"),
          h("span", { class: "xt-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i"))
        )
      ),
      h("div", { class: "xt-skel", "aria-hidden": "true" }, Array.from({ length: lines }, () => h("i")))
    );
  }
  function renderError(box, el, message, retry) {
    setState(box, "error");
    applyView(box, el, null);
    box.replaceChildren(
      h(
        "div",
        { class: "xt-head", role: "alert", onClick: stopEvt },
        h("span", { class: "xt-brand" }, icon("alert", 13), `翻译失败：${message}`),
        h("span", { class: "xt-grow" }),
        h("button", {
          class: "xt-retry-link",
          type: "button",
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            retry();
          }
        }, "重试")
      )
    );
  }
  function renderSame(box, el) {
    setState(box, "same");
    applyView(box, el, null);
    box.replaceChildren(
      h(
        "div",
        { class: "xt-head", onClick: stopEvt },
        h("span", { class: "xt-brand" }, icon("check", 13), "原文已是目标语言")
      )
    );
    setTimeout(() => collapseAndRemove(box), 1500);
  }
  function shouldFullyExpand(el) {
    if (isDetailPage()) return true;
    if (!el) return false;
    if (!hasNativeShowMore(el)) return true;
    return false;
  }
  var pendingClamps = /* @__PURE__ */ new Map();
  var clampRaf = 0;
  function flushClamps() {
    clampRaf = 0;
    const entries = Array.from(pendingClamps.entries());
    pendingClamps.clear();
    const toClamp = [];
    const toUnclamp = [];
    for (const [box, body] of entries) {
      if (!box.isConnected || !body.isConnected || box.dataset.view === "original") continue;
      if (box.querySelector(".xt-trans-expand-btn")) continue;
      if (shouldFullyExpand(textElOfBox(box))) {
        toUnclamp.push(body);
        continue;
      }
      if (body.scrollHeight > CLAMP_HEIGHT + 30) {
        toClamp.push({ box, body });
      } else {
        toUnclamp.push(body);
      }
    }
    for (const body of toUnclamp) body.classList.remove("xt-clamped");
    for (const { box, body } of toClamp) {
      body.classList.add("xt-clamped");
      const btn = h("button", {
        class: "xt-expand-btn xt-trans-expand-btn",
        type: "button",
        "aria-expanded": "false",
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          const isClamped = body.classList.contains("xt-clamped");
          if (isClamped) {
            body.classList.remove("xt-clamped");
            btn.textContent = "收起译文 ▲";
            btn.setAttribute("aria-expanded", "true");
          } else {
            body.classList.add("xt-clamped");
            btn.textContent = "展开译文 ▼";
            btn.setAttribute("aria-expanded", "false");
          }
        }
      }, "展开译文 ▼");
      box.appendChild(btn);
    }
  }
  function setupTranslationClamping(body, box) {
    if (!body || !box) return;
    if (box.querySelector(".xt-trans-expand-btn")) return;
    pendingClamps.set(box, body);
    if (!clampRaf) clampRaf = requestAnimationFrame(flushClamps);
  }
  function renderResult(box, el, result, retry, opts = {}) {
    const preview = !!opts.preview;
    setState(box, "done");
    const src = result.sourceLanguage && result.sourceLanguage !== "auto" ? result.sourceLanguage : el.getAttribute("lang");
    const srcName = result.localizedSourceLanguage || langName(src);
    const dstName = langName(result.destinationLanguage);
    const langLabel = srcName ? dstName ? `${srcName} → ${dstName}` : srcName : "";
    const isGrok = !result.provider || result.provider.startsWith("Grok");
    const isGoogle = !isGrok && /^google\b/i.test(result.provider);
    const providerName = isGrok ? "Grok 翻译" : `${result.provider} 翻译`;
    const brandIcon = isGrok ? icon("grok", 13) : isGoogle ? icon("googleTranslate", 15) : icon("translate", 13);
    const slot = slotOf(el);
    const dst = result.destinationLanguage;
    const bodyLang = dst && dst !== "auto" && dst !== "None" ? dst === "zh" ? "zh-CN" : dst : null;
    let tools = null;
    if (!preview) {
      const copyBtn = h("button", {
        class: "xt-ibtn",
        type: "button",
        title: "复制译文（Shift+点击：连同原文）",
        "aria-label": "复制译文",
        "data-act": "copy"
      }, icon("copy", 13));
      copyBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = e.shiftKey ? `${((el._xtMirror || el).textContent || "").trim()}

${result.translation}` : result.translation;
        if (!await copyText(text)) {
          showToast("复制失败，请检查浏览器剪贴板权限", "warn");
          return;
        }
        copyBtn.classList.add("xt-ok");
        copyBtn.replaceChildren(icon("check", 13));
        setTimeout(() => {
          copyBtn.classList.remove("xt-ok");
          copyBtn.replaceChildren(icon("copy", 13));
        }, 1400);
      });
      const retryBtn = h("button", {
        class: "xt-ibtn",
        type: "button",
        title: "重新翻译",
        "aria-label": "重新翻译",
        "data-act": "refresh",
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          retry();
        }
      }, icon("refresh", 13));
      const cfgBtn = h("button", {
        class: "xt-ibtn",
        type: "button",
        title: "翻译设置 (Alt+Shift+T)",
        "aria-label": "翻译设置",
        "data-act": "cfg",
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          openSettingsFn?.();
        }
      }, icon("settings", 13));
      tools = h("span", { class: "xt-tools" }, copyBtn, retryBtn, cfgBtn);
    }
    const ind = h("span", { class: "xt-tab-ind", "aria-hidden": "true" });
    const tabBtns = TAB_VIEWS.map((val) => h("button", {
      class: "xt-tab",
      type: "button",
      "data-value": val,
      "aria-pressed": "false",
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        setView(val);
      }
    }, TAB_LABELS[val]));
    const tabs = h("span", { class: "xt-tabs", role: "group", "aria-label": "显示方式" }, ind, ...tabBtns);
    const head = h(
      "div",
      { class: "xt-head", onClick: stopEvt },
      h(
        "span",
        { class: "xt-brand" },
        brandIcon,
        h("span", { class: "xt-brand-name" }, providerName),
        langLabel ? h("span", { class: "xt-lang" }, langLabel) : null
      ),
      h("span", { class: "xt-grow" }),
      tools,
      tabs
    );
    const body = h(
      "div",
      { class: "xt-body-wrap" },
      h(
        "div",
        { class: "xt-body-clip" },
        h("div", {
          class: "xt-body",
          dir: "auto",
          lang: bodyLang
        }, ...renderFormattedText(result.translation))
      )
    );
    function setView(view, { animate = true } = {}) {
      const prev = box.dataset.view;
      applyView(box, el, view);
      tabs.style.setProperty("--xt-i", Math.max(0, TAB_VIEWS.indexOf(view)));
      tabBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === view)));
      const viewEl = el._xtMirror || el;
      if (animate && prev === "translation" && view !== "translation" && motionOn() && typeof viewEl.animate === "function") {
        viewEl.animate(
          motionFull() ? [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }],
          { duration: motionFull() ? 320 : 180, easing: EASE }
        );
      }
      if (!preview && view !== "original") setupTranslationClamping(body, box);
    }
    box._setView = setView;
    setView(box._wantView || viewOfSlot(slot), { animate: false });
    box.replaceChildren(head, body);
  }

  // src/queue.js
  var onAutoChangeFn = null;
  var setAutoChangeHandler = (fn) => {
    onAutoChangeFn = fn;
  };
  var normText = (s) => (s || "").replace(/\s+/g, "").toLowerCase();
  function isSameLanguageResult(result, original) {
    const s = baseLang(result.sourceLanguage);
    const d = baseLang(result.destinationLanguage);
    if (s && s !== "auto" && s === d) return true;
    const o = normText(original);
    return !!o && o === normText(result.translation);
  }
  function markError(el) {
    el.dataset.xtStatus = "error";
    el.dataset.xtErrAt = String(Date.now());
  }
  var inErrorCooldown = (el, ms) => el.dataset.xtStatus === "error" && Date.now() - (Number(el.dataset.xtErrAt) || 0) < ms;
  async function runJob(el, job, force) {
    const token = el._xtJob = (el._xtJob || 0) + 1;
    const stale = () => el._xtJob !== token || !el.isConnected;
    refreshTheme(false);
    const cached = force ? null : cacheGet(job.cacheKey);
    const prevView = el.dataset.xtView;
    const box = mountBox(el, job.id);
    if (prevView) box._wantView = prevView;
    const show = (fn) => {
      if (cached) {
        fn();
        animateIn(box);
      } else {
        morph(box, fn);
      }
    };
    if (!cached) {
      renderLoading(box, el, prevView === "translation");
      animateIn(box);
    }
    try {
      const result = cached || await job.fetch(force);
      if (stale()) return;
      if (!box.isConnected) el.after(box);
      if (!result || !result.translation || META_RESPONSE_RE.test(result.translation.trim())) {
        if (META_RESPONSE_RE.test(result?.translation?.trim() || "")) {
          applyView(box, el, null);
          collapseAndRemove(box);
          el.dataset.xtStatus = "skipped";
          return;
        }
        markError(el);
        show(() => renderError(box, el, job.emptyMsg || "暂无可用译文", job.retry));
        return;
      }
      if (isSameLanguageResult(result, el.textContent)) {
        el.dataset.xtStatus = "translated";
        if (job.silentSame) {
          applyView(box, el, null);
          collapseAndRemove(box);
        } else show(() => renderSame(box, el));
        return;
      }
      show(() => renderResult(box, el, result, job.retry));
      el.dataset.xtStatus = "translated";
    } catch (err) {
      if (stale()) return;
      if (job.onError?.(err) === "defer") {
        applyView(box, el, null);
        collapseAndRemove(box);
        delete el.dataset.xtStatus;
        delete el.dataset.xtQueued;
        setTimeout(() => enqueue(el, true), 0);
        return;
      }
      markError(el);
      show(() => renderError(box, el, friendlyError(err), job.retry));
    }
  }
  async function translateTweet(el, { force = false, auto = false, tweetId: explicitId = null } = {}) {
    const status = el.dataset.xtStatus;
    if (status === "translating") return;
    if (!force && (status === "translated" || status === "skipped")) return;
    if (!force && inErrorCooldown(el, 5e3)) return;
    if (!force) {
      if (!config.takeoverNative && config.preferNative) {
        const nativeBtn = findNativeTranslateButton(el);
        if (nativeBtn) {
          try {
            nativeBtn.click();
            el.dataset.xtStatus = "translated";
            return;
          } catch (e) {
            console.warn("[X原生翻译] 触发原生翻译按钮异常，改用 API 翻译:", e);
          }
        }
      }
      if (shouldSkip(el)) {
        el.dataset.xtStatus = "skipped";
        return;
      }
    }
    const tweetId = explicitId || findTweetId(el);
    if (!tweetId) return;
    if (el.dataset.xtKey && el.dataset.xtKey !== tweetId) resetEl(el);
    if (config.autoExpand && !auto) expandIfTruncated(el);
    hideNativeButtonFor(el);
    const lang = resolveTargetLang();
    el.dataset.xtStatus = "translating";
    el.dataset.xtKey = tweetId;
    return runJob(el, {
      id: tweetId,
      cacheKey: `t|${tweetId}|${lang}`,
      fetch: (f) => getTranslation(tweetId, lang, f),
      retry: () => translateTweet(el, { force: true }),
      silentSame: auto,
      onError: (err) => {
        if (err?.status !== 429) return void 0;
        pauseQueue(err.retryMs);
        if (auto && (el._xtRetry = (el._xtRetry || 0) + 1) <= 3) return "defer";
        return void 0;
      }
    }, force);
  }
  async function translateBio(bioEl, { force = false } = {}) {
    const hover = !!bioEl.closest(HOVER_SEL);
    if (hover ? !config.translateHoverCard : !config.translateProfileBio) return;
    const ident = bioIdentity(bioEl);
    if (!ident.key) return;
    if (bioEl.dataset.xtKey && bioEl.dataset.xtKey !== ident.key) resetEl(bioEl);
    const status = bioEl.dataset.xtStatus;
    if (status === "translating") return;
    if (!force && (status === "translated" || status === "skipped")) return;
    if (!force && inErrorCooldown(bioEl, 6e4)) return;
    const rawText = (bioEl.textContent || "").trim();
    const targetLang = resolveTargetLang();
    bioEl.dataset.xtKey = ident.key;
    if (!rawText || !new RegExp("\\p{L}", "u").test(rawText) || isMetadataRow(bioEl) || isAlreadyTarget(bioEl, rawText, targetLang)) {
      bioEl.dataset.xtStatus = "skipped";
      return;
    }
    bioEl.dataset.xtStatus = "translating";
    let userId = ident.uid;
    if (!userId) {
      try {
        userId = await getUserIdByScreenName(ident.sn);
      } catch (err) {
        if (err?.status === 429) pauseQueue(err.retryMs);
      }
    }
    if (!bioEl.isConnected) return;
    if (bioIdentity(bioEl).key !== ident.key) {
      resetEl(bioEl);
      return;
    }
    if (!userId) {
      markError(bioEl);
      return;
    }
    return runJob(bioEl, {
      id: `bio-${userId}`,
      cacheKey: `b|${userId}|${targetLang}`,
      fetch: (f) => getBioTranslation(userId, targetLang, f),
      retry: () => translateBio(bioEl, { force: true }),
      emptyMsg: "未获取到简介译文",
      onError: (err) => {
        if (err?.status === 429) pauseQueue(err.retryMs);
      }
    }, force);
  }
  function scanBioElements() {
    if (!config.translateProfileBio && !config.translateHoverCard) return;
    getBioElements().forEach((b) => translateBio(b));
  }
  var bioScanTimer = 0;
  function scheduleBioScan() {
    if (bioScanTimer) return;
    bioScanTimer = setTimeout(() => {
      bioScanTimer = 0;
      scanBioElements();
    }, 80);
  }
  var AUTO_DWELL = 380;
  var QUEUE_CONCURRENCY = 1;
  var QUEUE_GAP = 220;
  var PAUSE_MS = 45e3;
  var MAX_PAUSE_MS = 5 * 60 * 1e3;
  var autoIO = null;
  var pumpTimer = 0;
  var autoObserved = /* @__PURE__ */ new WeakSet();
  var autoTimers = /* @__PURE__ */ new Map();
  var queue = [];
  var activeJobs = 0;
  var pausedUntil = 0;
  var lastPauseNote = 0;
  var getPausedUntil = () => pausedUntil;
  var getAutoIO = () => autoIO;
  function clearAutoQueueForNav() {
    autoTimers.forEach((t) => clearTimeout(t));
    autoTimers.clear();
    queue.filter((j) => j.auto).forEach((j) => {
      delete j.el.dataset.xtQueued;
    });
    queue = queue.filter((j) => !j.auto);
  }
  var autoAllowedHere = () => config.autoScope !== "detail" || /\/status\/\d+/.test(location.pathname);
  function takeNext() {
    if (queue.length < 2) return queue.shift();
    const mid = window.innerHeight / 2;
    let best = 0;
    let bestDist = Infinity;
    queue.forEach((job, i) => {
      const r = job.el.getBoundingClientRect();
      const d = Math.abs((r.top + r.bottom) / 2 - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return queue.splice(best, 1)[0];
  }
  function pauseQueue(ms) {
    const streak = recordRateLimitHit();
    const factor = Math.min(6.6, Math.pow(1.5, streak - 1));
    const base = Math.max(PAUSE_MS, ms || 0);
    const wait = Math.min(MAX_PAUSE_MS, Math.round(base * factor));
    const until = Date.now() + wait;
    const already = pausedUntil > Date.now();
    if (until > pausedUntil) pausedUntil = until;
    if (!already && (config.autoTranslate || queue.length)) {
      showToast(`请求过于频繁 (429)，批量翻译暂停 ${Math.round(wait / 1e3)} 秒`, "warn");
    }
  }
  function notePaused(ms) {
    const now = Date.now();
    if (now - lastPauseNote < 4e3) return;
    lastPauseNote = now;
    showToast(`触发限流，约 ${Math.ceil(ms / 1e3)} 秒后再试`, "warn");
  }
  function pump() {
    clearTimeout(pumpTimer);
    const wait = pausedUntil - Date.now();
    if (wait > 0) {
      pumpTimer = setTimeout(pump, wait + 50);
      return;
    }
    if (document.hidden) return;
    while (activeJobs < QUEUE_CONCURRENCY && queue.length) {
      const { el, auto } = takeNext();
      delete el.dataset.xtQueued;
      if (!el.isConnected) continue;
      refreshReused(el);
      if (el.dataset.xtStatus || !inViewport(el)) continue;
      activeJobs++;
      translateTweet(el, { auto }).catch(() => {
      }).finally(() => {
        activeJobs--;
        setTimeout(pump, QUEUE_GAP + Math.floor(Math.random() * 60));
      });
    }
  }
  function enqueue(el, auto) {
    if (!el.isConnected || el.dataset.xtStatus || el.dataset.xtQueued) return;
    if (auto && !inViewport(el)) return;
    el.dataset.xtQueued = "1";
    queue.push({ el, auto });
    pump();
  }
  function onAutoIntersect(entries) {
    for (const entry of entries) {
      const el = entry.target;
      const visible = entry.isIntersecting && (entry.intersectionRatio >= 0.3 || entry.intersectionRect.height >= window.innerHeight * 0.35);
      if (visible) {
        refreshReused(el);
        if (autoTimers.has(el) || el.dataset.xtStatus) continue;
        autoTimers.set(el, setTimeout(() => {
          autoTimers.delete(el);
          if (config.autoTranslate && autoAllowedHere() && inViewport(el)) enqueue(el, true);
        }, AUTO_DWELL));
      } else if (autoTimers.has(el)) {
        clearTimeout(autoTimers.get(el));
        autoTimers.delete(el);
      }
    }
  }
  function autoWatch(el) {
    if (!autoIO || autoObserved.has(el)) return;
    autoObserved.add(el);
    autoIO.observe(el);
  }
  function startAuto() {
    if (autoIO || !document.body || typeof IntersectionObserver !== "function") return;
    autoIO = new IntersectionObserver(onAutoIntersect, {
      rootMargin: "-8% 0px -6% 0px",
      threshold: [0, 0.3, 0.6]
    });
    queryTweetTexts(document).forEach(autoWatch);
  }
  function stopAuto() {
    autoIO?.disconnect();
    autoIO = null;
    clearAutoQueueForNav();
    autoObserved = /* @__PURE__ */ new WeakSet();
  }
  function setAuto(on, { toast = true } = {}) {
    config.autoTranslate = !!on;
    saveConfig();
    if (config.autoTranslate) startAuto();
    else stopAuto();
    if (toast) showToast(on ? "自动翻译已开启" : "自动翻译已关闭", on ? "ok" : "off");
    onAutoChangeFn?.();
  }
  function translateVisibleNow() {
    const els = queryTweetTexts(document).filter((el) => !el.dataset.xtStatus && inViewport(el) && !shouldSkip(el));
    if (!els.length) {
      showToast("当前屏幕没有需要翻译的帖子", "off");
      return;
    }
    els.forEach((el) => enqueue(el, false));
    showToast(`正在翻译当前屏幕的 ${els.length} 条帖子`);
  }
  function retranslateAll() {
    queue.forEach((j) => {
      delete j.el.dataset.xtQueued;
    });
    queue = [];
    const els = Array.from(document.querySelectorAll("[data-xt-status]")).filter((el) => !el.closest(".xt-overlay"));
    if (!els.length) return;
    els.forEach((el) => {
      const slot = slotOf(el);
      resetEl(el);
      if (slot === "tweet") {
        if (inViewport(el)) enqueue(el, false);
      } else translateBio(el);
    });
    showToast("目标语言已更新，正在重新翻译");
  }
  function clearAllTranslations() {
    queue.forEach((j) => {
      delete j.el.dataset.xtQueued;
    });
    queue = [];
    let n = 0;
    document.querySelectorAll("[data-xt-status]").forEach((el) => {
      if (el.closest(".xt-overlay")) return;
      const had = el.dataset.xtStatus === "translated" || !!boxOf(el);
      const key = el.dataset.xtKey;
      resetEl(el);
      el.dataset.xtStatus = "skipped";
      if (key) el.dataset.xtKey = key;
      if (had) n++;
    });
    showToast(n ? `已还原 ${n} 处译文` : "本页没有需要还原的译文", n ? "ok" : "off");
  }

  // src/takeover.js
  var takeoverSig = /* @__PURE__ */ new WeakMap();
  var navRestoring = false;
  var isNavRestoring = () => navRestoring;
  var setNavRestoring = (v) => {
    navRestoring = !!v;
  };
  var scrolling = false;
  var isScrolling = () => scrolling;
  var setScrolling = (v) => {
    scrolling = !!v;
  };
  var takeoverQueue = /* @__PURE__ */ new Set();
  var takeoverRaf = 0;
  function cancelPendingTakeover() {
    takeoverQueue.clear();
    if (takeoverRaf) {
      cancelAnimationFrame(takeoverRaf);
      takeoverRaf = 0;
    }
  }
  function drainTakeover() {
    takeoverRaf = 0;
    if (!config.takeoverNative || scrolling || navRestoring) return;
    let n = 0;
    for (const a of takeoverQueue) {
      takeoverQueue.delete(a);
      if (!a.isConnected) continue;
      takeoverNativeTranslation(a, false);
      if (++n >= 2) break;
    }
    if (takeoverQueue.size) takeoverRaf = requestAnimationFrame(drainTakeover);
  }
  function enqueueTakeover(articles) {
    if (!config.takeoverNative || scrolling || navRestoring) return;
    for (const a of articles) {
      if (a?.isConnected) takeoverQueue.add(a);
    }
    if (takeoverQueue.size && !takeoverRaf) {
      takeoverRaf = requestAnimationFrame(drainTakeover);
    }
  }
  function resolveOriginalForEl(tweetTextEl, article) {
    const id = findTweetId(tweetTextEl);
    if (id) {
      const hit = getOriginalById(id);
      if (hit) return hit;
    }
    if (getTweetContext(tweetTextEl)?.isQuote) {
      const mainId = findMainTweetId(article);
      const qHit = getQuotedOriginalByParentId(mainId);
      if (qHit) return qHit;
    }
    return readOriginalFromFiber(tweetTextEl);
  }
  function withScrollComp(article, fn) {
    if (!article || isDetailPage()) return fn();
    const r = article.getBoundingClientRect();
    const isAbove = r.bottom <= 0;
    const h0 = isAbove ? article.offsetHeight : 0;
    const res = fn();
    if (isAbove) {
      const delta = article.offsetHeight - h0;
      if (delta !== 0) window.scrollBy(0, delta);
    }
    return res;
  }
  function mountTakenOverBox(tweetTextEl, translatedText, srcName, overrideId = null) {
    if (!tweetTextEl || !tweetTextEl.isConnected || tweetTextEl.dataset.xtStatus === "translated" || boxOf(tweetTextEl)) return;
    tweetTextEl.dataset.xtStatus = "translated";
    if (isDetailPage() && config.autoExpand) {
      delete tweetTextEl.dataset.xtExpanded;
      expandIfTruncated(tweetTextEl);
    }
    const tweetId = overrideId || findTweetId(tweetTextEl);
    tweetTextEl.dataset.xtKey = tweetId || "";
    const box = mountBox(tweetTextEl, tweetId || "native-" + Math.random().toString(36).slice(2));
    const retry = () => translateTweet(tweetTextEl, { force: true, tweetId });
    renderResult(box, tweetTextEl, makeResult(translatedText, resolveTargetLang(), "Grok", { localizedSourceLanguage: srcName }), retry);
    animateIn(box);
    return box;
  }
  var looksTruncated = (t) => /(…|\.{3})\s*$/.test(t || "");
  function completeTruncatedTranslation(box, el, shortText, overrideId = null) {
    const tweetId = overrideId || findTweetId(el);
    if (!box || !tweetId) return;
    getTranslation(tweetId, resolveTargetLang()).then((full) => {
      if (!box.isConnected || !el.isConnected) return;
      if (full?.translation && full.translation.length > shortText.length) {
        renderResult(box, el, full, () => translateTweet(el, { force: true, tweetId }));
      }
    }).catch((err) => {
      if (err?.status === 429) pauseQueue(err.retryMs);
      console.warn("[X原生翻译] 静默补全长推文完整翻译失败:", err);
    });
  }
  function takeoverNativeTranslation(article, force = false) {
    if (!config.takeoverNative || !article?.isConnected) return;
    if (navRestoring && !force) return;
    if (!isDetailPage()) {
      if (scrolling && !force) return;
      const r = article.getBoundingClientRect();
      if (r.top < -4 || r.top >= window.innerHeight) return;
    }
    const text = article.textContent || "";
    if (!NATIVE_HINT_RE.test(text)) {
      takeoverSig.set(article, text.length);
      return;
    }
    const hasUnprocessed = queryTweetTexts(article).some(
      (t) => !t.dataset.xtStatus && !boxOf(t)
    );
    const nativeBars = findNativeHeaderBars(article);
    if (!hasUnprocessed && !nativeBars.some((b) => b.getAttribute("data-xt-native") !== "hide") && !force && takeoverSig.get(article) === text.length) {
      return;
    }
    if (!force && takeoverSig.get(article) === text.length) return;
    takeoverSig.set(article, text.length);
    hideNativeTranslateBar(article);
    for (const bar of nativeBars) {
      const tweetTextEl = findTextElForBar(bar, article);
      if (!tweetTextEl || tweetTextEl.dataset.xtStatus === "translated" || tweetTextEl.dataset.xtStatus === "pending" || boxOf(tweetTextEl)) continue;
      const translatedText = tweetTextEl.textContent?.trim();
      if (!translatedText) continue;
      const origBtn = Array.from(bar.querySelectorAll('button, [role="button"]')).find((b) => NATIVE_ORIG_BTN_RE.test((b.textContent || "").trim())) || Array.from(bar.parentElement?.querySelectorAll('button, [role="button"]') || []).find((b) => NATIVE_ORIG_BTN_RE.test((b.textContent || "").trim()));
      if (!origBtn) {
        const orig = resolveOriginalForEl(tweetTextEl, article);
        if (orig && orig.text && normText(orig.text) !== normText(translatedText)) {
          markNative(bar);
          const srcName2 = extractNativeSourceLang(bar, orig.lang || tweetTextEl.getAttribute("lang"));
          const realId = orig.id || findTweetId(tweetTextEl);
          const box = withScrollComp(article, () => {
            mountOriginalMirror(tweetTextEl, orig.text, orig.lang);
            return mountTakenOverBox(tweetTextEl, translatedText, srcName2, realId);
          });
          if (box && looksTruncated(translatedText)) {
            completeTruncatedTranslation(box, tweetTextEl, translatedText, realId);
          }
          continue;
        }
        if (shouldSkip(tweetTextEl) || isAlreadyTarget(tweetTextEl, translatedText, resolveTargetLang())) {
          tweetTextEl.dataset.xtStatus = "skipped";
          unmarkNative(bar);
          continue;
        }
      }
      markNative(bar);
      const srcName = extractNativeSourceLang(bar, tweetTextEl.getAttribute("lang"));
      if (origBtn) {
        tweetTextEl.dataset.xtStatus = "pending";
        const hadShowMore = !!article.querySelector('[data-testid="tweet-text-show-more-link"]') || SHOW_MORE_RE.test(article.textContent || "");
        const index = queryTweetTexts(article).indexOf(tweetTextEl);
        try {
          origBtn.click();
        } catch (_) {
        }
        setTimeout(() => {
          hideNativeTranslateBar(article, true);
          const target = tweetTextEl.isConnected ? tweetTextEl : queryTweetTexts(article)[index];
          if (target && !boxOf(target)) {
            let wasTruncated = hadShowMore;
            if (isDetailPage() && config.autoExpand) {
              delete target.dataset.xtExpanded;
              expandIfTruncated(target);
              if (target.dataset.xtExpanded) wasTruncated = true;
            }
            const box = withScrollComp(article, () => mountTakenOverBox(target, translatedText, srcName));
            if (box && (wasTruncated || looksTruncated(translatedText))) {
              completeTruncatedTranslation(box, target, translatedText);
            }
          } else if (tweetTextEl.isConnected && tweetTextEl.dataset.xtStatus === "pending") {
            delete tweetTextEl.dataset.xtStatus;
          }
        }, 80);
      } else {
        const box = withScrollComp(article, () => mountTakenOverBox(tweetTextEl, translatedText, srcName));
        if (box && (tweetTextEl.dataset.xtExpanded || looksTruncated(translatedText))) {
          completeTruncatedTranslation(box, tweetTextEl, translatedText);
        }
      }
    }
  }
  var takeoverAll = (force = false) => {
    const list = Array.from(document.querySelectorAll("article")).filter((a) => !a.parentElement?.closest?.("article"));
    if (force) {
      cancelPendingTakeover();
      list.forEach((a) => takeoverNativeTranslation(a, true));
    } else {
      enqueueTakeover(list);
    }
  };

  // src/panel.js
  var panel = null;
  var lastTab = 0;
  var getPanel = () => panel;
  function buildSeg(items, current, onPick) {
    const idx = Math.max(0, items.findIndex(([v]) => v === current));
    const thumb = h("span", { class: "xt-seg-thumb", "aria-hidden": "true" });
    const seg = h("div", { class: "xt-seg", role: "group" });
    seg.style.setProperty("--n", items.length);
    seg.style.setProperty("--i", idx);
    const btns = items.map(([value, label], i) => h("button", {
      type: "button",
      "data-value": value,
      "aria-pressed": String(value === current),
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        seg.style.setProperty("--i", i);
        btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === value)));
        onPick(value);
      }
    }, label));
    seg.sync = (val) => {
      const ni = Math.max(0, items.findIndex(([v]) => v === val));
      seg.style.setProperty("--i", ni);
      btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === val)));
    };
    seg.append(thumb, ...btns);
    return seg;
  }
  function buildSwitch(label, get, set) {
    const sw = h("button", {
      class: "xt-switch",
      type: "button",
      role: "switch",
      "aria-checked": String(!!get()),
      "aria-label": label
    });
    sw.addEventListener("click", () => {
      set(!get());
      sw.setAttribute("aria-checked", String(!!get()));
    });
    sw.sync = () => sw.setAttribute("aria-checked", String(!!get()));
    return sw;
  }
  function buildPreview() {
    const orig = h("div", { class: "xt-preview-orig", lang: "ja" }, "今日はいい天気ですね。ホバーするだけで翻訳が表示されます。");
    const box = h("div", { class: "xt-box" });
    boxTextMap.set(box, orig);
    renderResult(box, orig, makeResult("今天天气真好呢。只需悬停，译文即刻呈现。", "zh", "Grok", {
      sourceLanguage: "ja",
      localizedSourceLanguage: "日语"
    }), () => {
    }, { preview: true });
    return h(
      "div",
      { class: "xt-preview" },
      h("div", { class: "xt-preview-label" }, "实时预览"),
      orig,
      box
    );
  }
  function closeSettings() {
    if (!panel) return;
    const { overlay, prevFocus } = panel;
    panel = null;
    overlay.classList.add("xt-closing");
    setTimeout(() => overlay.remove(), motionOn() ? 190 : 0);
    try {
      prevFocus?.focus?.({ preventScroll: true });
    } catch (_) {
    }
  }
  function resetSettings() {
    const prevLang = config.targetLang;
    Object.assign(config, DEFAULTS);
    saveConfig();
    syncRootAttrs();
    if (config.autoTranslate) startAuto();
    else stopAuto();
    syncActiveBoxesMode("all");
    if (config.takeoverNative) takeoverAll();
    if (config.targetLang !== prevLang) retranslateAll();
  }
  function cycleMotion() {
    const i = MOTION_LEVELS.indexOf(config.motion);
    config.motion = MOTION_LEVELS[(i + 1) % MOTION_LEVELS.length];
    saveConfig();
    syncRootAttrs();
    panel?.syncAll?.();
    showToast(`动效：${MOTION_LABELS[config.motion]}`, config.motion === "off" ? "off" : "ok");
  }
  function openSettings() {
    if (panel) {
      closeSettings();
      return;
    }
    refreshTheme();
    const prevFocus = document.activeElement;
    const rows = {};
    const row = (title, desc, control, key) => {
      const r = h(
        "div",
        { class: "xt-row" },
        h(
          "div",
          { class: "xt-row-info" },
          h("div", { class: "xt-row-title" }, title),
          h("div", { class: "xt-row-desc" }, desc)
        ),
        control
      );
      if (key) rows[key] = r;
      return r;
    };
    const sec = (text) => h("div", { class: "xt-sec" }, text);
    const divider = () => h("div", { class: "xt-divider" });
    const kbd = (...keys) => h("span", null, keys.map((k) => h("kbd", { class: "xt-kbd" }, k)));
    let autoSwitch = null;
    const syncDeps = () => {
      const dis = (k, v) => {
        const r = rows[k];
        if (!r) return;
        r.dataset.disabled = String(!!v);
        r.inert = !!v;
      };
      dis("scope", !config.autoTranslate);
      dis("delay", config.triggerKey !== "none");
      dis("prefer", config.takeoverNative);
      dis("bioMode", !config.translateProfileBio);
      dis("hoverMode", !config.translateHoverCard);
      autoSwitch?.setAttribute("aria-checked", String(config.autoTranslate));
    };
    const switches = [];
    const sw = (key, label, after) => {
      const el = buildSwitch(label, () => config[key], (v) => {
        config[key] = v;
        saveConfig();
        after?.(v);
        syncDeps();
      });
      switches.push(el);
      return el;
    };
    const makeSelect = (options, current, label, onChange) => {
      const sel = h(
        "select",
        { class: "xt-select", "aria-label": label },
        options.map(([v, text]) => h("option", { value: v }, text))
      );
      sel.value = current;
      sel.addEventListener("change", () => onChange(sel.value));
      sel.sync = (v) => {
        sel.value = v;
      };
      return sel;
    };
    const styleSeg = buildSeg(STYLE_OPTIONS, config.style, (v) => {
      config.style = v;
      saveConfig();
      syncRootAttrs();
    });
    const modeSegs = [];
    const modeSeg = (key, slot) => {
      const seg = buildSeg(MODE_OPTIONS, config[key], (v) => {
        config[key] = v;
        saveConfig();
        syncActiveBoxesMode(slot);
      });
      modeSegs.push([seg, key]);
      return seg;
    };
    const motionSeg = buildSeg(MOTION_OPTIONS, config.motion, (v) => {
      config.motion = v;
      saveConfig();
      syncRootAttrs();
    });
    const langSelect = makeSelect(LANG_OPTIONS, config.targetLang, "目标语言", (v) => {
      if (v === config.targetLang) return;
      config.targetLang = v;
      saveConfig();
      retranslateAll();
    });
    const trigSelect = makeSelect(TRIGGER_OPTIONS, config.triggerKey, "触发方式", (v) => {
      config.triggerKey = v;
      saveConfig();
      syncDeps();
    });
    const rangeLabel = () => config.delay === 0 ? "立即" : `${config.delay}ms`;
    const rangeVal = h("span", { class: "xt-range-val" }, rangeLabel());
    const range = h("input", {
      class: "xt-range",
      type: "range",
      min: 0,
      max: 1e3,
      step: 50,
      value: config.delay,
      "aria-label": "悬停延迟"
    });
    range.addEventListener("input", () => {
      config.delay = Number(range.value);
      rangeVal.textContent = rangeLabel();
    });
    range.addEventListener("change", saveConfig);
    const syncRange = () => {
      range.value = config.delay;
      rangeVal.textContent = rangeLabel();
    };
    autoSwitch = buildSwitch("自动翻译", () => config.autoTranslate, (v) => {
      setAuto(v, { toast: false });
      syncDeps();
    });
    const scopeSelect = makeSelect(AUTO_SCOPE_OPTIONS, config.autoScope, "自动翻译范围", (v) => {
      config.autoScope = v;
      saveConfig();
    });
    const pLook = [
      buildPreview(),
      sec("外观"),
      row("译文容器外观", "实时切换译文区域的视觉区分层级", styleSeg),
      row(
        "紧凑顶栏",
        "默认淡化来源并隐藏视图切换按钮，鼠标悬停译文卡片时浮现（开启自动翻译时更清爽）",
        sw("compactHeader", "紧凑顶栏", () => syncRootAttrs())
      ),
      row("界面动效", "无动画：关闭全部动画；中等：仅淡入 / 滑动等轻量过渡，省电流畅；全动画：弹性、流光、展开收起与背景模糊。系统开启「减少动态效果」时强制为无动画", motionSeg),
      divider(),
      sec("各位置默认显示方式"),
      row("推文帖子", "时间线与详情页帖子的默认呈现形态（卡片上的切换只影响该条）", modeSeg("mode", "tweet")),
      row("主页资料简介", "个人资料主页 (Profile) 简介的呈现形态", modeSeg("bioMode", "bio"), "bioMode"),
      row("悬浮名片简介", "鼠标悬停头像/用户名弹出的名片简介呈现形态", modeSeg("hoverCardMode", "hoverCard"), "hoverMode")
    ];
    const pTrigger = [
      sec("手动翻译"),
      row("目标语言", "自动跟随当前 X 界面语言或指定语种；更改后视野内的译文会立即重译", langSelect),
      row("触发方式", "直接悬停，或按下修饰键时触发（修饰键本身被按下的那一刻才算，Ctrl+C 之类的组合键不会误触）", trigSelect),
      row("悬停响应延迟", "仅「鼠标直接悬停」时生效；按住修饰键时立即翻译", h("div", { class: "xt-range-wrap" }, range, rangeVal), "delay"),
      divider(),
      sec("自动翻译"),
      row("自动翻译视野内的帖子", "滚动时，停留在视野内的外语帖子会自动翻译（限速并发，遇 429 自动暂停并稍后重试）", autoSwitch),
      row("自动翻译范围", "选择在哪些页面自动翻译", scopeSelect, "scope")
    ];
    const updateClearBtn = () => {
      clearBtn.textContent = `清除缓存 (${cache.size})`;
    };
    const clearBtn = h("button", { class: "xt-pill-btn", type: "button" }, `清除缓存 (${cache.size})`);
    clearBtn.addEventListener("click", () => {
      clearCaches();
      clearBtn.textContent = "已清除";
      setTimeout(updateClearBtn, 1300);
    });
    const pBehave = [
      sec("翻译行为"),
      row(
        "统一接管官方原生翻译样式",
        "接管推特自带的「显示翻译」与官方自动翻译，统一为当前外观卡片；自动恢复引用帖外语原文以支持双语对照，并在滚动停稳后分帧接管以保持顺滑",
        sw("takeoverNative", "统一接管官方原生翻译样式", (v) => {
          syncRootAttrs();
          if (v) {
            showToast("已开启原生翻译样式接管", "ok");
            takeoverAll(true);
          }
        })
      ),
      row("优先使用 X 原生翻译按钮", "帖子自带「显示翻译」按钮时直接触发（接管开启时无效）", sw("preferNative", "优先使用 X 原生翻译按钮"), "prefer"),
      row("跳过已是目标语言的帖子", "自动识别中日韩与目标语种，避免重复翻译", sw("skipSame", "跳过已是目标语言的帖子")),
      row("自动展开折叠长帖", "手动翻译前自动点击「显示更多」；详情页只展开主帖，自动翻译不会点击，避免页面跳动", sw("autoExpand", "自动展开折叠长帖")),
      divider(),
      sec("个人简介"),
      row(
        "翻译个人主页简介",
        "进入他人主页资料页时自动调用 Grok AI 翻译 Bio",
        sw("translateProfileBio", "翻译个人主页简介", (v) => {
          if (v) scanBioElements();
        }),
        "bioToggle"
      ),
      row(
        "翻译悬浮名片简介",
        "鼠标悬停头像/用户名弹出名片时自动调用 Grok AI 翻译 Bio",
        sw("translateHoverCard", "翻译悬浮名片简介", (v) => {
          if (v) scanBioElements();
        })
      ),
      divider(),
      sec("缓存"),
      row(
        "持久化译文缓存",
        "刷新页面后沿用已翻译内容，减少请求与限流（保留 3 天）",
        sw("persistCache", "持久化译文缓存", (v) => {
          if (v) persistCacheSoon();
          else writeStore(CACHE_KEY, []);
        })
      ),
      divider(),
      sec("快捷键"),
      h(
        "div",
        { class: "xt-keys" },
        h("div", null, h("span", null, "打开 / 关闭设置"), kbd("Alt", "Shift", "T")),
        h("div", null, h("span", null, "开关自动翻译"), kbd("Alt", "Shift", "A")),
        h("div", null, h("span", null, "翻译当前屏幕所有帖子"), kbd("Alt", "Shift", "G")),
        h("div", null, h("span", null, "强制翻译鼠标所在的帖子（忽略语种判断）"), kbd("Alt", "Shift", "F")),
        h("div", null, h("span", null, "还原本页全部译文"), kbd("Alt", "Shift", "R")),
        h("div", null, h("span", null, "循环切换动效档位"), kbd("Alt", "Shift", "M"))
      )
    ];
    const TABS = [["外观", pLook], ["触发", pTrigger], ["行为", pBehave]];
    const pages = TABS.map(([, items], i) => {
      const p = h("div", { class: "xt-page", role: "tabpanel", id: `xt-page-${i}`, "aria-labelledby": `xt-tab-${i}` }, items);
      Array.from(p.children).forEach((c, j) => c.style.setProperty("--xt-d", j));
      return p;
    });
    const body = h("div", { class: "xt-panel-body" }, pages);
    const tabInd = h("span", { class: "xt-ptab-ind", "aria-hidden": "true" });
    const tabsEl = h("div", { class: "xt-ptabs", role: "tablist", "aria-label": "设置分类" });
    tabsEl.style.setProperty("--n", TABS.length);
    const tabBtns = TABS.map(([label], i) => h("button", {
      class: "xt-ptab",
      type: "button",
      role: "tab",
      id: `xt-tab-${i}`,
      "aria-controls": `xt-page-${i}`,
      onClick: () => selectTab(i),
      onKeydown: (e) => {
        const key = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
        if (key === void 0) return;
        e.preventDefault();
        selectTab((key + TABS.length) % TABS.length, true);
      }
    }, label));
    tabsEl.append(tabInd, ...tabBtns);
    body.addEventListener("scroll", () => tabsEl.classList.toggle("xt-scrolled", body.scrollTop > 4), { passive: true });
    function selectTab(i, focus = false) {
      lastTab = i;
      tabsEl.style.setProperty("--i", i);
      tabBtns.forEach((b, j) => {
        b.setAttribute("aria-selected", String(j === i));
        b.tabIndex = j === i ? 0 : -1;
      });
      pages.forEach((p, j) => {
        p.hidden = j !== i;
      });
      body.scrollTop = 0;
      tabsEl.classList.remove("xt-scrolled");
      updateClearBtn();
      if (focus) tabBtns[i].focus({ preventScroll: true });
    }
    const syncAll = () => {
      styleSeg.sync(config.style);
      motionSeg.sync(config.motion);
      modeSegs.forEach(([seg, key]) => seg.sync(config[key]));
      langSelect.sync(config.targetLang);
      trigSelect.sync(config.triggerKey);
      scopeSelect.sync(config.autoScope);
      syncRange();
      autoSwitch.sync();
      switches.forEach((s) => s.sync());
      updateClearBtn();
      syncDeps();
    };
    const resetBtn = h("button", { class: "xt-pill-btn", type: "button", "data-danger": "true" }, "重置设置");
    let resetTimer = 0;
    resetBtn.addEventListener("click", () => {
      if (!resetTimer) {
        resetBtn.textContent = "再点一次确认重置";
        resetTimer = setTimeout(() => {
          resetTimer = 0;
          resetBtn.textContent = "重置设置";
        }, 2500);
        return;
      }
      clearTimeout(resetTimer);
      resetTimer = 0;
      resetBtn.textContent = "重置设置";
      resetSettings();
      syncAll();
      showToast("已恢复默认设置");
    });
    const closeBtn = h("button", {
      class: "xt-close-btn",
      type: "button",
      title: "关闭",
      "aria-label": "关闭",
      onClick: closeSettings
    }, icon("close", 20));
    const overlay = h(
      "div",
      { class: "xt-overlay" },
      h(
        "div",
        { class: "xt-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "xt-panel-title" },
        h(
          "div",
          { class: "xt-panel-head" },
          closeBtn,
          h("div", { class: "xt-panel-title", id: "xt-panel-title" }, "翻译设置")
        ),
        tabsEl,
        body,
        h(
          "div",
          { class: "xt-panel-foot" },
          h("span", { class: "xt-foot-actions" }, clearBtn, resetBtn),
          h("span", null, `v${VERSION}`)
        )
      )
    );
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) closeSettings();
    });
    overlay.addEventListener("keydown", (e) => {
      if (!(e.altKey && e.shiftKey)) e.stopPropagation();
      if (e.key === "Escape") {
        closeSettings();
        return;
      }
      if (e.key === "Tab") {
        const f = Array.from(overlay.querySelectorAll("button:not([disabled]), select:not([disabled]), input:not([disabled])")).filter((n) => n.tabIndex >= 0 && n.getClientRects().length > 0 && !n.closest("[inert]"));
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    overlay.addEventListener("click", stopEvt);
    syncDeps();
    selectTab(lastTab);
    document.body.appendChild(overlay);
    panel = { overlay, prevFocus, syncDeps, syncAll };
    closeBtn.focus({ preventScroll: true });
  }
  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== "function") return;
    const reg = (name, fn) => {
      try {
        GM_registerMenuCommand(name, fn);
      } catch (_) {
      }
    };
    reg("⚙️ 翻译设置", openSettings);
    reg("⚡ 开关自动翻译", () => setAuto(!config.autoTranslate));
    reg("🌐 翻译当前屏幕所有帖子", translateVisibleNow);
    reg("↩️ 还原本页全部译文", clearAllTranslations);
    reg("🎞️ 切换动效档位", cycleMotion);
    reg("🧹 清除译文缓存", () => {
      clearCaches();
      showToast("译文缓存已清除");
    });
  }

  // src/index.js
  var hoverTimer = null;
  var currentEl = null;
  var hoverBox = null;
  var lastX = -1;
  var lastY = -1;
  var movedSinceScroll = true;
  var MOD_KEYS = { alt: ["Alt"], ctrl: ["Control", "Meta"], shift: ["Shift"] };
  function modifierMatched(e) {
    if (config.triggerKey === "alt") return e.altKey;
    if (config.triggerKey === "ctrl") return e.ctrlKey || e.metaKey;
    if (config.triggerKey === "shift") return e.shiftKey;
    return true;
  }
  function armTranslation(el, immediate = false) {
    clearTimeout(hoverTimer);
    refreshReused(el);
    const st = el.dataset.xtStatus;
    if (st === "translating" || st === "translated" || st === "skipped") return;
    if (!findNativeTranslateButton(el) && shouldSkip(el)) {
      el.dataset.xtStatus = "skipped";
      return;
    }
    const left = getPausedUntil() - Date.now();
    if (left > 0) {
      notePaused(left);
      return;
    }
    if (immediate || config.delay <= 0) {
      translateTweet(el);
    } else {
      hoverTimer = setTimeout(() => {
        if (currentEl === el) translateTweet(el);
      }, config.delay);
    }
  }
  function onMouseOver(e) {
    const target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    if (currentEl && currentEl.contains(target)) return;
    if (hoverBox && hoverBox.contains(target)) return;
    hoverBox = target.closest(".xt-box");
    if (config.translateHoverCard && target.closest(HOVER_SEL)) scheduleBioScan();
    if (config.translateProfileBio) {
      const bio = target.closest(BIO_SEL) || (() => {
        const nb = target.closest(NEW_BIO_SEL);
        return nb && isNewUiBioEl(nb) ? nb : null;
      })();
      if (bio) {
        if (!bio.matches(BIO_SEL)) bio.dataset.xtSlot = "bio";
        if (movedSinceScroll) translateBio(bio);
        return;
      }
    }
    const el = closestTweetText(target);
    if (!el || el === currentEl) return;
    currentEl = el;
    if (!modifierMatched(e)) return;
    if (!movedSinceScroll) return;
    armTranslation(el, config.triggerKey !== "none");
  }
  function onMouseMove(e) {
    if (e.clientX === lastX && e.clientY === lastY) return;
    lastX = e.clientX;
    lastY = e.clientY;
    if (movedSinceScroll) return;
    movedSinceScroll = true;
    if (currentEl && currentEl.isConnected && modifierMatched(e)) {
      armTranslation(currentEl, config.triggerKey !== "none");
    }
  }
  var onScrollSettled = debounce(() => {
    setScrolling(false);
    if (config.takeoverNative && !isNavRestoring()) takeoverAll(false);
  }, 150);
  function onScroll(e) {
    if (e?.target && e.target !== document && e.target !== document.documentElement && e.target !== document.body && e.target.closest?.(".xt-overlay")) {
      return;
    }
    movedSinceScroll = false;
    clearTimeout(hoverTimer);
    hoverTimer = null;
    setScrolling(true);
    cancelPendingTakeover();
    onScrollSettled();
  }
  function onMouseOut(e) {
    const related = e.relatedTarget;
    if (hoverBox && (!related || !hoverBox.contains(related))) hoverBox = null;
    if (!currentEl) return;
    if (!related || !currentEl.contains(related)) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      currentEl = null;
    }
  }
  function forceTranslateHovered() {
    let el = currentEl && currentEl.isConnected ? currentEl : null;
    if (!el && hoverBox?.isConnected) el = textElOfBox(hoverBox);
    if (!el || el.closest(".xt-overlay")) {
      showToast("请先把鼠标悬停在要翻译的帖子上", "off");
      return;
    }
    if (el.dataset.xtStatus === "translating") return;
    if (!isValidTweetText(el)) {
      translateBio(el, { force: true });
      return;
    }
    const hasResult = el.dataset.xtStatus === "translated" && !!boxOf(el);
    translateTweet(el, { force: !hasResult });
  }
  function onKeyDown(e) {
    if (isEditable(e.target)) {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT") {
        e.preventDefault();
        openSettings();
      }
      return;
    }
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.code === "KeyT") {
        e.preventDefault();
        openSettings();
        return;
      }
      if (e.code === "KeyA") {
        e.preventDefault();
        setAuto(!config.autoTranslate);
        return;
      }
      if (e.code === "KeyG") {
        e.preventDefault();
        translateVisibleNow();
        return;
      }
      if (e.code === "KeyF") {
        e.preventDefault();
        forceTranslateHovered();
        return;
      }
      if (e.code === "KeyR") {
        e.preventDefault();
        clearAllTranslations();
        return;
      }
      if (e.code === "KeyM") {
        e.preventDefault();
        cycleMotion();
        return;
      }
    }
    if (currentEl && !e.repeat && config.triggerKey !== "none" && MOD_KEYS[config.triggerKey]?.includes(e.key) && modifierMatched(e)) {
      armTranslation(currentEl, true);
    }
  }
  function onNativeClick(e) {
    if (!config.takeoverNative) return;
    const btn = e.target?.closest?.('button, [role="button"]');
    if (!btn || btn.closest(".xt-box")) return;
    if (!NATIVE_BTN_RE.test((btn.textContent || "").trim())) return;
    const tweetEl = textElForButton(btn);
    if (!tweetEl) return;
    e.preventDefault();
    e.stopPropagation();
    translateTweet(tweetEl, { force: true });
  }
  var pendingNodes = /* @__PURE__ */ new Set();
  var flushTimer = 0;
  function onMutations(mutations) {
    let any = false;
    for (const m of mutations) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.closest?.(OWN_SEL)) continue;
        pendingNodes.add(n);
        any = true;
      }
    }
    if (any && !flushTimer) flushTimer = setTimeout(flushMutations, 90);
  }
  function flushMutations() {
    flushTimer = 0;
    if (isNavRestoring()) return;
    const rawSet = new Set(pendingNodes);
    pendingNodes.clear();
    const articles = /* @__PURE__ */ new Set();
    let needBio = false;
    const detail = isDetailPage() && config.autoExpand;
    const autoIO2 = getAutoIO();
    for (const n of rawSet) {
      if (!n.isConnected) continue;
      let covered = false;
      for (let p = n.parentElement; p; p = p.parentElement) {
        if (rawSet.has(p)) {
          covered = true;
          break;
        }
      }
      if (covered) continue;
      const hasKids = n.childElementCount > 0;
      if (config.takeoverNative) {
        const a = outerArticleOf(n);
        if (a) articles.add(a);
        else if (hasKids) n.querySelectorAll("article").forEach((x) => {
          const outer = outerArticleOf(x);
          if (outer) articles.add(outer);
        });
      }
      if (!needBio && (config.translateProfileBio && (n.matches(BIO_SEL) || isNewUiBioEl(n) || hasKids && (n.querySelector(BIO_SEL) || n.querySelector(NEW_BIO_SEL))) || config.translateHoverCard && (n.matches(HOVER_SEL) || hasKids && n.querySelector(HOVER_SEL)))) {
        needBio = true;
      }
      if (autoIO2 || detail) {
        const texts = isValidTweetText(n) ? [n] : [];
        if (hasKids) queryTweetTexts(n).forEach((t) => texts.push(t));
        for (const t of texts) {
          if (autoIO2) autoWatch(t);
          if (detail) expandMainTweet(t);
        }
      }
    }
    if (config.takeoverNative && !isScrolling() && articles.size) enqueueTakeover(articles);
    if (needBio) scanBioElements();
  }
  function listenRemoteConfig() {
    if (typeof GM_addValueChangeListener !== "function") return;
    try {
      GM_addValueChangeListener(CFG_KEY, (_name, _old, val, remote) => {
        if (!remote || !val || typeof val !== "object") return;
        const prevLang = config.targetLang;
        Object.assign(config, sanitize(val));
        syncRootAttrs();
        if (config.autoTranslate) startAuto();
        else stopAuto();
        syncActiveBoxesMode("all");
        if (config.takeoverNative) takeoverAll();
        getPanel()?.syncAll?.();
        if (config.targetLang !== prevLang) retranslateAll();
      });
    } catch (_) {
    }
  }
  var initialized = false;
  var navRestoreTimer = 0;
  function init() {
    if (initialized || !document.body) return;
    initialized = true;
    injectStyles();
    refreshTheme();
    observeTheme();
    loadPersistedCache();
    document.addEventListener("mouseover", onMouseOver, { passive: true });
    document.addEventListener("mouseout", onMouseOut, { passive: true });
    document.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("scrollend", () => {
      setScrolling(false);
      if (config.takeoverNative && !isNavRestoring()) takeoverAll(false);
    }, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onNativeClick, true);
    document.addEventListener("click", (e) => {
      const btnCandidate = e.target?.closest?.('button, [role="button"]');
      const showMoreBtn = e.target?.closest?.('[data-testid="tweet-text-show-more-link"]') || (btnCandidate && !btnCandidate.closest(".xt-box") && SHOW_MORE_RE.test((btnCandidate.textContent || "").trim()) ? btnCandidate : null);
      if (showMoreBtn) {
        const article = outerArticleOf(showMoreBtn);
        if (article) {
          setTimeout(() => {
            queryTweetTexts(article).forEach((t) => {
              t.classList.remove("xt-clamped");
              const box = boxOf(t);
              if (box) {
                box.querySelector(".xt-body-wrap")?.classList.remove("xt-clamped");
                box.querySelectorAll(".xt-trans-expand-btn").forEach((b) => b.remove());
              }
            });
          }, 60);
        }
      }
    }, true);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flushCache();
      else pump();
    });
    window.addEventListener("pagehide", flushCache);
    window.addEventListener("popstate", () => {
      if (isDetailPage()) return;
      setNavRestoring(true);
      cancelPendingTakeover();
      clearAutoQueueForNav();
      clearTimeout(navRestoreTimer);
      navRestoreTimer = setTimeout(() => {
        setNavRestoring(false);
        if (pendingNodes.size) {
          clearTimeout(flushTimer);
          flushMutations();
        }
        if (getAutoIO()) queryTweetTexts(document).forEach(autoWatch);
        if (config.takeoverNative) takeoverAll();
      }, 500);
    });
    new MutationObserver(onMutations).observe(document.body, { childList: true, subtree: true });
    listenRemoteConfig();
    if (config.autoTranslate) startAuto();
    scanBioElements();
    if (config.takeoverNative) takeoverAll();
  }
  function bootstrap() {
    if (!rootEl || rootEl.hasAttribute("data-xt-loaded")) return;
    rootEl.setAttribute("data-xt-loaded", VERSION);
    installOrigCapture();
    setSettingsOpener(openSettings);
    setAutoChangeHandler(() => getPanel()?.syncDeps?.());
    registerMenuCommands();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
  bootstrap();
})();
