import {
    AUTO_SCOPE_OPTIONS,
    BOOL_KEYS,
    CFG_KEY,
    DEFAULTS,
    LANG_OPTIONS,
    MODES,
    MOTION_LEVELS,
    STYLE_OPTIONS,
    TRIGGER_OPTIONS,
} from './constants.js';

/* =====================================================================
 * 1. 配置与持久化
 * ===================================================================== */
export function readStore(key, fallback) {
    try {
        if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
    } catch (_) { /* ignore */ }
    try {
        const v = localStorage.getItem(key);
        return v !== null ? JSON.parse(v) : fallback;
    } catch (_) {
        return fallback;
    }
}

export function writeStore(key, value) {
    try {
        if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; }
    } catch (_) { /* ignore */ }
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* ignore */ }
}

export const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);

// 兼容旧版布尔开关：true → 全动画，false → 无动画
export function normalizeMotion(v, fallback) {
    if (v === true) return 'full';
    if (v === false) return 'off';
    return oneOf(v, MOTION_LEVELS, fallback);
}

export function sanitize(input) {
    // 先剔除 undefined / null，避免覆盖默认值 (旧版本的开关键缺失时不应被当成 false)
    const raw = {};
    if (input && typeof input === 'object') {
        for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== null) raw[k] = v;
    }
    const c = { ...DEFAULTS, ...raw };
    c.style = oneOf(c.style, STYLE_OPTIONS.map((o) => o[0]), DEFAULTS.style);
    c.mode = oneOf(c.mode, MODES, DEFAULTS.mode);
    c.bioMode = oneOf(raw.bioMode, MODES, c.mode);
    c.hoverCardMode = oneOf(raw.hoverCardMode, MODES, c.mode);
    const d = Number(c.delay);
    c.delay = Number.isFinite(d) ? Math.min(1000, Math.max(0, Math.round(d))) : DEFAULTS.delay;
    c.targetLang = oneOf(c.targetLang, LANG_OPTIONS.map((o) => o[0]), 'None');
    c.triggerKey = oneOf(c.triggerKey, TRIGGER_OPTIONS.map((o) => o[0]), 'none');
    c.autoScope = oneOf(c.autoScope, AUTO_SCOPE_OPTIONS.map((o) => o[0]), 'all');
    c.motion = normalizeMotion(c.motion, DEFAULTS.motion);
    // 兼容旧版单一「翻译简介」开关
    if (raw.translateBio !== undefined && raw.translateProfileBio === undefined && raw.translateHoverCard === undefined) {
        c.translateProfileBio = !!raw.translateBio;
        c.translateHoverCard = !!raw.translateBio;
    }
    for (const k of BOOL_KEYS) c[k] = !!c[k];
    return c;
}

export function loadConfig() {
    const saved = readStore(CFG_KEY, null);
    if (saved && typeof saved === 'object') return sanitize(saved);
    return sanitize({
        mode: readStore('xt_display_mode', undefined),
        delay: readStore('xt_hover_delay', undefined),
        targetLang: readStore('xt_target_lang', undefined),
    });
}

export const config = loadConfig();
export const saveConfig = () => writeStore(CFG_KEY, config);
