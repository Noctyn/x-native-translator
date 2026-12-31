import { rootEl, TEXT_SEL } from './constants.js';
import { config } from './config.js';
import { debounce } from './dom.js';

/* =====================================================================
 * 3. 主题 / 强调色 / 动效档位
 * ===================================================================== */
let lastAccentObj = { r: 29, g: 155, b: 240 };
let lastAccentDetected = false;
let lastThemeAt = 0;

const reducedMQ = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

// 当前生效的动效档位：系统开启「减少动态效果」时，一律强制为「无动画」
export const motionLevel = () => (reducedMQ.matches ? 'off' : config.motion);
export const motionOn = () => motionLevel() !== 'off';
export const motionFull = () => motionLevel() === 'full';

export function parseRGB(str) {
    const m = (str || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/);
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
}

// 过滤纯黑/纯白/纯灰，仅接受有色相的 X 强调色（蓝/黄/粉/紫/橙/绿）
export function isVividAccent(c) {
    return c && c.a > 0.65 && (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= 40);
}

export function computeAccentContrast(r, g, b, theme) {
    const rgb = `${r}, ${g}, ${b}`;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const onAccent = lum > 0.68 ? '#0f1419' : '#ffffff';
    const inkRgb = (theme === 'light' && lum > 0.65)
        ? `${Math.round(r * 0.66)}, ${Math.round(g * 0.62)}, ${Math.round(b * 0.5)}`
        : rgb;
    return { rgb, onAccent, inkRgb };
}

export function detectAccent() {
    const bgSels = [
        '[role="tablist"] [role="tab"][aria-selected="true"] div',
        '[data-testid="tweetButtonInline"]',
        '[data-testid="tweetButton"]',
        '[data-testid="SideNav_NewTweet_Button"]',
        '.bg-brand',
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
    for (const s of [`:is(${TEXT_SEL}) a[href^="/"]`, '.text-brand']) {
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

// 仅同步由配置与宿主界面版本决定的根节点标记 (开销极低，配置变更后即可调用)
export function syncRootAttrs() {
    if (!rootEl) return;
    const set = (k, v) => { if (rootEl.dataset[k] !== v) rootEl.dataset[k] = v; };
    set('xtUi', rootEl.hasAttribute('data-app-version') ? 'xds' : 'classic');
    set('xtStyle', config.style);
    set('xtMotion', motionLevel());
    set('xtTakeover', config.takeoverNative ? 'on' : 'off');
    set('xtCompact', config.compactHeader ? 'on' : 'off');
}

export function setRootVar(name, value) {
    if (rootEl && rootEl.style.getPropertyValue(name) !== value) rootEl.style.setProperty(name, value);
}

export function refreshTheme(force = true) {
    if (!document.body || !rootEl) return;
    const now = Date.now();
    if (!force && now - lastThemeAt < 15000) return; // 自动翻译时避免频繁重算
    lastThemeAt = now;

    const bodyBg = parseRGB(getComputedStyle(document.body).backgroundColor);
    const bg = (bodyBg && bodyBg.a > 0) ? bodyBg : parseRGB(getComputedStyle(rootEl).backgroundColor);
    let theme;
    if (bg && bg.a > 0) {
        const sum = bg.r + bg.g + bg.b;
        theme = sum > 380 ? 'light' : (sum < 24 ? 'dark' : 'dim');
    } else {
        theme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    if (rootEl.dataset.xtTheme !== theme) rootEl.dataset.xtTheme = theme;
    syncRootAttrs();
    const { r, g, b } = (force || !lastAccentDetected) ? detectAccent() : lastAccentObj;
    const { rgb, onAccent, inkRgb } = computeAccentContrast(r, g, b, theme);
    setRootVar('--xt-accent-rgb', rgb);
    setRootVar('--xt-on-accent', onAccent);
    setRootVar('--xt-accent-ink-rgb', inkRgb);
}

export function observeTheme() {
    // 尾部防抖：X 切换主题时 body / html 的 style / class 会连续变化，合并为一次重算且保证拿到最终状态
    const run = debounce(() => requestAnimationFrame(() => refreshTheme()), 120);
    new MutationObserver(run).observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
    if (rootEl && rootEl !== document.body) {
        new MutationObserver(run).observe(rootEl, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
    }
    try { reducedMQ.addEventListener?.('change', () => refreshTheme()); } catch (_) { /* ignore */ }
}
