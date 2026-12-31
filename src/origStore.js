/* =====================================================================
 * 原文旁路缓存 (document-start 监听 X 原生 GraphQL 响应 + React Fiber 兜底)
 * 用于在 X 官方将引用帖单向替换为译文、且不提供「显示原文」按钮时，无损找回外语原文
 * ===================================================================== */
const MAX_ORIG = 800;
const origById = new Map();
const quotedByParent = new Map();

const ENTITY_MAP = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&#x27;': "'",
};

function setBounded(map, key, val) {
    if (!key) return;
    map.delete(key);
    map.set(key, val);
    while (map.size > MAX_ORIG) map.delete(map.keys().next().value);
}

export function decodeHtmlEntities(str) {
    if (!str) return '';
    return String(str).replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (m) => ENTITY_MAP[m] || m);
}

export function extractDisplayText(tweetObj) {
    const t = tweetObj?.tweet || tweetObj;
    if (!t || typeof t !== 'object') return '';
    const noteText = t.note_tweet?.note_tweet_results?.result?.text;
    if (typeof noteText === 'string' && noteText.trim()) {
        return decodeHtmlEntities(noteText).trim();
    }
    // 兼容经典 GraphQL (legacy.full_text) 与 2026 新版 Relay GraphQL (details.full_text)
    const meta = (t.legacy && typeof t.legacy.full_text === 'string')
        ? t.legacy
        : (t.details && typeof t.details.full_text === 'string' ? t.details : null);
    if (!meta) return '';
    let raw = meta.full_text;
    const range = meta.display_text_range;
    if (Array.isArray(range) && range.length >= 2) {
        const start = Number(range[0]);
        const end = Number(range[1]);
        if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start) {
            raw = Array.from(raw).slice(start, end).join('');
        }
    }
    return decodeHtmlEntities(raw).trim();
}

export function ingestGraphqlText(text) {
    if (!text || typeof text !== 'string' || !text.includes('"full_text"')) return 0;
    let data;
    try {
        data = JSON.parse(text);
    } catch (_) {
        return 0;
    }
    let count = 0;
    const seen = new Set();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 40 || seen.has(node)) return;
        seen.add(node);
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) walk(node[i], depth + 1);
            return;
        }
        const meta = (node.legacy && typeof node.legacy.full_text === 'string')
            ? node.legacy
            : (node.details && typeof node.details.full_text === 'string' ? node.details : null);
        if (typeof node.rest_id === 'string' && meta) {
            const displayText = extractDisplayText(node);
            if (displayText) {
                setBounded(origById, node.rest_id, {
                    id: node.rest_id,
                    text: displayText,
                    lang: meta.lang || node.legacy?.lang || node.details?.lang || node.lang || '',
                });
                count++;
            }
            const qRes = node.quoted_status_result?.result || node.quoted_tweet_results?.result;
            const q = qRes?.tweet || qRes;
            if (q && typeof q.rest_id === 'string') {
                setBounded(quotedByParent, node.rest_id, q.rest_id);
            }
        }
        const vals = Object.values(node);
        for (let i = 0; i < vals.length; i++) walk(vals[i], depth + 1);
    };
    walk(data, 0);
    return count;
}

export function getOriginalById(id) {
    if (!id) return null;
    const entry = origById.get(String(id)) || null;
    if (entry) setBounded(origById, String(id), entry);
    return entry;
}

export function getQuotedOriginalByParentId(parentId) {
    if (!parentId) return null;
    const qId = quotedByParent.get(String(parentId));
    if (!qId) return null;
    return getOriginalById(qId);
}

export function readOriginalFromFiber(el) {
    if (!el) return null;
    try {
        const rawEl = el.wrappedJSObject || el;
        const keys = Object.keys(rawEl);
        const fiberKey = keys.find((k) => k.startsWith('__reactFiber$')) || keys.find((k) => k.startsWith('__reactProps$'));
        if (!fiberKey) return null;
        let cur = rawEl[fiberKey];
        for (let i = 0; cur && i < 24; i++) {
            const props = cur.memoizedProps || cur;
            const candidates = [props?.tweet, props?.quotedTweet, props?.status, props?.data?.tweetResult?.result];
            for (const cand of candidates) {
                const c = cand?.tweet || cand;
                if (!c || typeof c !== 'object') continue;
                const wrapped = (c.legacy || c.details)
                    ? c
                    : (typeof c.full_text === 'string' ? { rest_id: c.id_str || c.rest_id || '', legacy: c } : null);
                if (!wrapped) continue;
                const text = extractDisplayText(wrapped);
                if (text) {
                    const id = String(c.rest_id || c.id_str || '');
                    const lang = c.legacy?.lang || c.details?.lang || c.lang || '';
                    const entry = { id, text, lang };
                    if (id) setBounded(origById, id, entry);
                    return entry;
                }
            }
            cur = cur.return;
        }
    } catch (_) { /* 沙盒或 Fiber 结构变动时静默回退 */ }
    return null;
}

export function clearOrigStore() {
    origById.clear();
    quotedByParent.clear();
}

export function installOrigCapture() {
    const pageWin = typeof unsafeWindow !== 'undefined'
        ? unsafeWindow
        : (typeof window !== 'undefined' ? window : null);
    if (!pageWin || pageWin.__xtGqlHooked) return;
    pageWin.__xtGqlHooked = true;

    // 新版 TanStack Start SSR 通过自定义事件与内联 JSON script 推送首屏 GraphQL 数据
    try {
        const doc = pageWin.document;
        if (doc?.addEventListener) {
            doc.addEventListener('x-web:graphql-request-stream', (ev) => {
                try {
                    if (typeof ev?.detail === 'string') ingestGraphqlText(ev.detail);
                } catch (_) { /* ignore */ }
            });
            const scanStreams = () => {
                try {
                    doc.querySelectorAll('script[data-graphql-request-stream]').forEach((s) => {
                        if (s.textContent) ingestGraphqlText(s.textContent);
                    });
                } catch (_) { /* ignore */ }
            };
            scanStreams();
            if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scanStreams, { once: true });
        }
    } catch (_) { /* ignore */ }

    // 兼容经典同源 /i/api/graphql/ 与 2026 新版 api.x.com/graphql/
    const isGqlUrl = (u) => typeof u === 'string' && /(?:\/i\/api|api\.x\.com)\/graphql\//.test(u);

    try {
        const XHR = pageWin.XMLHttpRequest;
        if (XHR?.prototype) {
            const origOpen = XHR.prototype.open;
            const origSend = XHR.prototype.send;
            XHR.prototype.open = function (method, url, ...rest) {
                try { this.__xtUrl = typeof url === 'string' ? url : String(url || ''); } catch (_) { /* ignore */ }
                return origOpen.call(this, method, url, ...rest);
            };
            XHR.prototype.send = function (...args) {
                try {
                    if (isGqlUrl(this.__xtUrl)) {
                        this.addEventListener('load', function () {
                            try {
                                if (this.status >= 200 && this.status < 300 && (!this.responseType || this.responseType === 'text')) {
                                    const txt = this.responseText;
                                    if (txt && txt.includes('"full_text"')) setTimeout(() => ingestGraphqlText(txt), 0);
                                }
                            } catch (_) { /* ignore */ }
                        }, { once: true });
                    }
                } catch (_) { /* ignore */ }
                return origSend.apply(this, args);
            };
        }
    } catch (_) { /* ignore */ }

    try {
        if (typeof pageWin.fetch === 'function') {
            const origFetch = pageWin.fetch;
            pageWin.fetch = function (input, init) {
                const p = origFetch.call(this, input, init);
                try {
                    const url = typeof input === 'string' ? input : input?.url;
                    if (isGqlUrl(url)) {
                        p.then((resp) => {
                            try {
                                if (resp && resp.ok && typeof resp.clone === 'function') {
                                    resp.clone().text().then((txt) => {
                                        if (txt && txt.includes('"full_text"')) setTimeout(() => ingestGraphqlText(txt), 0);
                                    }).catch(() => {});
                                }
                            } catch (_) { /* ignore */ }
                        }).catch(() => {});
                    }
                } catch (_) { /* ignore */ }
                return p;
            };
        }
    } catch (_) { /* ignore */ }
}
