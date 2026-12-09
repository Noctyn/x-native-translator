/* =====================================================================
 * 2. 轻量 DOM / 图标工具 (兼容 Trusted Types，零 innerHTML)
 * ===================================================================== */
export const stopEvt = (e) => e.stopPropagation();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const debounce = (fn, ms, maxWait) => {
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
// 输入框 / 编辑器内的按键不应触发翻译 (例如按住 Shift 打大写字母)
export const isEditable = (t) => !!t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v == null || v === false) continue;
        if (/^on[A-Z]/.test(k)) el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
        if (c == null || c === false) continue;
        el.append(typeof c === 'object' && c.nodeType ? c : String(c));
    }
    return el;
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const GROK_OFFICIAL_PATH = 'M12.745 20.54l10.97-8.19c.539-.4 1.307-.244 1.564.38 1.349 3.288.746 7.241-1.938 9.955-2.683 2.714-6.417 3.31-9.83 1.954l-3.728 1.745c5.347 3.697 11.84 2.782 15.898-1.324 3.219-3.255 4.216-7.692 3.284-11.693l.008.009c-1.351-5.878.332-8.227 3.782-13.031L33 0l-4.54 4.59v-.014L12.743 20.544m-2.263 1.987c-3.837-3.707-3.175-9.446.1-12.755 2.42-2.449 6.388-3.448 9.852-1.979l3.72-1.737c-.67-.49-1.53-1.017-2.515-1.387-4.455-1.854-9.789-.931-13.41 2.728-3.483 3.523-4.579 8.94-2.697 13.561 1.405 3.454-.899 5.898-3.22 8.364C1.49 30.2.666 31.074 0 32l10.478-9.466';

export const ICONS = {
    grok: {
        viewBox: '0 0 33 32',
        filled: true,
        nodes: [['path', { d: GROK_OFFICIAL_PATH }]],
    },
    translate: {
        nodes: [
            ['path', { d: 'm5 8 6 6' }],
            ['path', { d: 'm4 14 6-6 2-3' }],
            ['path', { d: 'M2 5h12' }],
            ['path', { d: 'M7 2h1' }],
            ['path', { d: 'm22 22-5-10-5 10' }],
            ['path', { d: 'M14 18h6' }],
        ],
    },
    copy: {
        nodes: [
            ['rect', { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }],
            ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }],
        ],
    },
    check: { nodes: [['path', { d: 'M20 6 9 17l-5-5' }]] },
    refresh: {
        nodes: [
            ['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }],
            ['path', { d: 'M21 3v5h-5' }],
            ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }],
            ['path', { d: 'M8 16H3v5' }],
        ],
    },
    settings: {
        nodes: [
            ['circle', { cx: 12, cy: 12, r: 3 }],
            ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z' }],
        ],
    },
    close: { nodes: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]] },
    alert: {
        nodes: [
            ['circle', { cx: 12, cy: 12, r: 10 }],
            ['line', { x1: 12, x2: 12, y1: 8, y2: 12 }],
            ['line', { x1: 12, x2: 12.01, y1: 16, y2: 16 }],
        ],
    },
    zap: { nodes: [['polygon', { points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' }]] },
    pause: {
        nodes: [
            ['rect', { x: 6, y: 4, width: 4, height: 16, rx: 1 }],
            ['rect', { x: 14, y: 4, width: 4, height: 16, rx: 1 }],
        ],
    },
};

export function icon(name, size = 14) {
    const def = ICONS[name] || ICONS.translate;
    const svg = document.createElementNS(SVG_NS, 'svg');
    const attrs = def.filled
        ? {
            viewBox: def.viewBox || '0 0 24 24',
            width: size, height: size,
            fill: 'currentColor', 'aria-hidden': 'true', class: 'xt-icon',
        }
        : {
            viewBox: def.viewBox || '0 0 24 24',
            width: size, height: size,
            fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'aria-hidden': 'true', class: 'xt-icon',
        };
    for (const k in attrs) svg.setAttribute(k, attrs[k]);
    for (const [tag, a] of def.nodes) {
        const n = document.createElementNS(SVG_NS, tag);
        for (const k in a) n.setAttribute(k, a[k]);
        svg.appendChild(n);
    }
    return svg;
}

let cookieMap = null;
let cookieExpires = 0;

export function clearCookieCache() {
    cookieMap = null;
    cookieExpires = 0;
}

export function getCookie(name) {
    const now = Date.now();
    if (!cookieMap || now > cookieExpires) {
        cookieMap = new Map();
        cookieExpires = now + 1000;
        const str = (typeof document !== 'undefined' && document.cookie) || '';
        const pairs = str.split(';');
        for (let i = 0; i < pairs.length; i++) {
            const eq = pairs[i].indexOf('=');
            if (eq > 0) {
                const k = pairs[i].slice(0, eq).trim();
                const v = pairs[i].slice(eq + 1).trim();
                let decoded = v;
                try { decoded = decodeURIComponent(v); } catch (_) { /* 单个异常 Cookie 不影响后续字段读取 */ }
                cookieMap.set(k, decoded);
            }
        }
    }
    return cookieMap.get(name) || '';
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (_) { /* fall through */ }
    try {
        const ta = h('textarea', { style: 'position:fixed;top:0;left:0;opacity:0' });
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch (_) {
        return false;
    }
}

export function inViewport(el) {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
}

export const isDetailPage = () => /\/status\/\d+/.test(location.pathname);
