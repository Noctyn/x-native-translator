import { QID_KEY, rootEl } from './constants.js';
import { config, readStore, writeStore } from './config.js';
import { getCookie, sleep } from './dom.js';
import { cache, cacheGet, cacheSet, dedupe, inflight, userIdFail } from './cache.js';

/* =====================================================================
 * 6. 翻译 API (Grok 优先，Strato 兜底；LRU 缓存 / 并发去重 / 失败重试)
 * ===================================================================== */
export const TWITTER_BEARER_TOKEN = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
export const GROK_ENDPOINTS = ['/i/api/2/grok/translation.json', 'https://api.x.com/2/grok/translation.json'];
export const DEAD_SHORT = 60 * 1000;        // 同源接口网络异常：1 分钟后再试
export const DEAD_LONG = 30 * 60 * 1000;    // 404 / 405 / 跨域失败：30 分钟内不再尝试
export const DEAD_AUTH = 5 * 60 * 1000;     // 连续 401 / 403 (如账号无 Grok 权限)：5 分钟内不再尝试
export const REQUEST_TIMEOUT = 15000;

const deadUntil = new Map();
const authFail = new Map(); // url -> 连续 401 / 403 次数
const isDead = (url) => (deadUntil.get(url) || 0) > Date.now();

let consecutive429 = 0;
export const recordRateLimitHit = () => ++consecutive429;
export const resetRateLimitStreak = () => { consecutive429 = 0; };
export const getRateLimitStreak = () => consecutive429;

export function httpError(message, status, retryMs) {
    const e = new Error(message);
    e.status = status;
    if (retryMs) e.retryMs = retryMs;
    return e;
}

// 解析 429 响应里的建议等待时间 (Retry-After 秒数 / x-rate-limit-reset 时间戳)，上限 5 分钟
export function retryMsFrom(resp) {
    const cap = 5 * 60 * 1000;
    try {
        const ra = Number(resp.headers.get('retry-after'));
        if (ra > 0) return Math.min(ra * 1000, cap);
        const reset = Number(resp.headers.get('x-rate-limit-reset'));
        if (reset > 0) {
            const ms = reset * 1000 - Date.now();
            if (ms > 0) return Math.min(ms, cap);
        }
    } catch (_) { /* ignore */ }
    return 0;
}

let cachedTargetLang = '';
let targetLangExpires = 0;
export function resolveTargetLang() {
    if (config.targetLang && config.targetLang !== 'None') return config.targetLang;
    const now = Date.now();
    if (cachedTargetLang && now < targetLangExpires) return cachedTargetLang;
    const raw = (getCookie('lang') || rootEl?.lang || navigator.language || 'zh').toLowerCase();
    let res = 'zh';
    if (raw.startsWith('zh')) res = /tw|hk|hant/.test(raw) ? 'zh-Hant' : 'zh';
    else res = raw.split('-')[0] || 'zh';
    cachedTargetLang = res;
    targetLangExpires = now + 1500;
    return res;
}

export function authHeaders(extra) {
    return {
        'authorization': `Bearer ${TWITTER_BEARER_TOKEN}`,
        'x-csrf-token': getCookie('ct0'),
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-active-user': 'yes',
        'x-twitter-client-language': getCookie('lang') || (navigator.language || 'zh-cn').toLowerCase(),
        ...extra,
    };
}

export async function timedFetch(url, init = {}, timeout = REQUEST_TIMEOUT) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
        return await fetch(url, { credentials: 'include', ...init, signal: ctrl.signal });
    } finally {
        clearTimeout(timer);
    }
}

// 网络抖动 / 5xx 自动重试一次；4xx 与超时不重试
export async function withRetry(fn, retries = 1) {
    for (let i = 0; ; i++) {
        try {
            return await fn();
        } catch (err) {
            const transient = (err instanceof TypeError) || (err?.status >= 500 && err.status < 600);
            if (i >= retries || !transient) throw err;
            await sleep(700 * (i + 1));
        }
    }
}

export function makeResult(text, lang, provider, extra) {
    return {
        translation: text,
        sourceLanguage: 'auto',
        localizedSourceLanguage: '',
        destinationLanguage: lang,
        provider,
        ...extra,
    };
}

// 过滤 AI 模型的闲聊元回复（当原文为空时，模型会返回「请提供需要翻译的文本...」等提示语而非译文）
export const META_RESPONSE_RE = /^(?:请(?:您)?(?:提供|给出|输入)(?:需要|您希望|要)?翻译的(?:文本|内容|句子)?|请提供文本|我将根据您的要求.*翻译|Please provide (?:the )?text|What would you like (?:me )?to translate|I need (?:the )?text to translate)/i;

// Grok 翻译接口 (推文 content_type=POST / 简介 content_type=BIO)
export async function grokTranslate(payload) {
    let rateLimited = false;
    let retryMs = 0;
    for (const url of GROK_ENDPOINTS) {
        if (isDead(url)) continue;
        try {
            const resp = await timedFetch(url, {
                method: 'POST',
                headers: authHeaders({ 'content-type': 'application/json' }),
                body: JSON.stringify(payload),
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
                // 连续三次鉴权失败才拉黑，避免单次 csrf 抖动误伤
                const n = (authFail.get(url) || 0) + 1;
                if (n >= 3) { authFail.delete(url); deadUntil.set(url, Date.now() + DEAD_AUTH); }
                else authFail.set(url, n);
            } else if (resp.status === 429) {
                rateLimited = true;
                retryMs = Math.max(retryMs, retryMsFrom(resp));
            }
        } catch (err) {
            // 超时不拉黑；同源接口断网只短暂跳过；跨域接口失败 (CORS) 则长时间跳过
            if (err?.name !== 'AbortError' && err instanceof TypeError) {
                deadUntil.set(url, Date.now() + (url.startsWith('/') ? DEAD_SHORT : DEAD_LONG));
            }
            console.warn('[X原生翻译] Grok 接口异常，尝试下一通道:', url, err);
        }
    }
    return { text: null, rateLimited, retryMs };
}

export async function requestTranslation(tweetId, lang) {
    if (!getCookie('ct0')) throw httpError('请先登录 X', 401);

    const g = await grokTranslate({ content_type: 'POST', id: tweetId, dst_lang: lang });
    if (g.text) return makeResult(g.text, lang, 'Grok');

    const endpoint = `/i/api/1.1/strato/column/None/tweetId=${tweetId},destinationLanguage=Some(${lang}),translationSource=Some(X),feature=None,timeout=None,onlyCached=None/translation/service/translateTweet`;
    const resp = await timedFetch(endpoint, { method: 'GET', headers: authHeaders() });
    if (!resp.ok) {
        let msg = `HTTP ${resp.status}`;
        try {
            const d = await resp.json();
            if (d.errors?.[0]?.message) msg += `: ${d.errors[0].message}`;
        } catch (_) { /* ignore */ }
        // Grok 通道已被限流时，统一按 429 上报，让自动翻译能正确进入暂停
        const limited = g.rateLimited || resp.status === 429;
        throw httpError(msg, limited ? 429 : resp.status, limited ? Math.max(g.retryMs, retryMsFrom(resp)) : 0);
    }
    const data = await resp.json();
    if (!data || !data.translation) throw httpError('暂无可用译文', 204);
    resetRateLimitStreak();
    return {
        translation: data.translation,
        sourceLanguage: data.sourceLanguage || 'auto',
        localizedSourceLanguage: data.localizedSourceLanguage || '',
        destinationLanguage: data.destinationLanguage || lang,
        // 兜底通道如实标注来源，不再冒充 Grok
        provider: data.translationSource || 'X',
    };
}

export function getTranslation(tweetId, lang, force) {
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

export function friendlyError(err) {
    if (err?.name === 'AbortError') return '请求超时，请稍后重试';
    if (err instanceof TypeError) return '网络异常，请检查连接';
    if (err?.status === 429) return '请求过于频繁 (429)，请稍后重试';
    if (err?.status === 401 || err?.status === 403) return '登录失效或无权限';
    return err?.message || String(err);
}

/* =====================================================================
 * 6.1 用户个人简介 (Bio / HoverCard)：用户 ID 解析 + Grok 翻译
 *     解析顺序：DOM 关注按钮 → 页面 JSON-LD → GraphQL (动态发现操作 ID)
 * ===================================================================== */
const lastDiscoverAt = new Map();
export const GQL_FALLBACK = {
    UserByScreenName: {
        id: 'AMIBMjtxEEATh4z8V9GtRg',
        features: [
            'hidden_profile_subscriptions_enabled',
            'verified_phone_label_enabled',
            'subscriptions_verification_info_is_identity_verified_enabled',
            'subscriptions_verification_info_verified_since_enabled',
            'highlights_tweets_tab_ui_enabled',
            'creator_subscriptions_tweet_preview_api_enabled',
            'responsive_web_graphql_skip_user_profile_image_extensions_enabled',
            'responsive_web_graphql_timeline_navigation_enabled',
        ],
        toggles: ['withAuxiliaryUserLabels'],
    },
};
export const FALSE_FEATURES = new Set([
    'verified_phone_label_enabled',
    'responsive_web_graphql_skip_user_profile_image_extensions_enabled',
]);

function scriptUrls() {
    const urls = new Set();
    document.querySelectorAll('script[src]').forEach((s) => urls.add(s.src));
    try {
        performance.getEntriesByType('resource').forEach((r) => { if (/\.js(\?|$)/.test(r.name)) urls.add(r.name); });
    } catch (_) { /* ignore */ }
    // GraphQL 操作定义通常集中在 api.*.js，优先扫描
    const rank = (u) => (/\/api\./.test(u) ? 0 : (/\/main\./.test(u) ? 1 : 2));
    return Array.from(urls)
        .filter((u) => /^https:\/\/abs\.twimg\.com\/.+\.js(\?|$)/.test(u))
        .sort((a, b) => rank(a) - rank(b));
}

// 从 X 前端脚本中解析 GraphQL 操作 ID 与所需 features (X 会定期轮换，写死会失效)
export function parseGqlOp(text, op) {
    const idm = text.match(new RegExp(`queryId:\\s*"([\\w-]+)"\\s*,\\s*operationName:\\s*"${op}"`));
    if (!idm) return null;
    const after = text.slice(idm.index, idm.index + 8000);
    const end = after.indexOf('}}');
    const seg = end > 0 ? after.slice(0, end) : after;
    const names = (key) => {
        const m = seg.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`));
        return m ? Array.from(m[1].matchAll(/"([^"]+)"/g), (x) => x[1]) : [];
    };
    return { id: idm[1], features: names('featureSwitches'), toggles: names('fieldToggles') };
}

async function discoverGqlOp(op) {
    const urls = scriptUrls().slice(0, 40);
    // 4 路并发扫描，命中即停，彻底解决串行等待过多大脚本的问题
    const CONCURRENCY = 4;
    let found = null;
    for (let i = 0; i < urls.length && !found; i += CONCURRENCY) {
        const batch = urls.slice(i, i + CONCURRENCY);
        const results = await Promise.all(batch.map(async (url) => {
            if (found) return null;
            try {
                const resp = await timedFetch(url, { credentials: 'omit' }, 12000);
                if (!resp.ok) return null;
                return parseGqlOp(await resp.text(), op);
            } catch (_) { return null; }
        }));
        found = results.find(Boolean);
        if (found) return found;
    }
    return null;
}

async function getGqlOp(op, refresh = false) {
    const store = readStore(QID_KEY, {}) || {};
    const hit = store[op];
    if (!refresh) return hit || GQL_FALLBACK[op] || null; // 先用缓存或已知内置 ID，绝不无故预扫大脚本
    // 仅在明确报错重试 (400/404) 且节流超过 10 分钟时，才发起网络发现
    if (Date.now() - (lastDiscoverAt.get(op) || 0) > 10 * 60 * 1000) {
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
    let opInfo = await getGqlOp('UserByScreenName');
    const extra = {};
    for (let i = 0; i < 3 && opInfo; i++) {
        const features = {};
        opInfo.features.forEach((k) => { features[k] = !FALSE_FEATURES.has(k); });
        Object.assign(features, extra);
        const toggles = {};
        (opInfo.toggles || []).forEach((k) => { toggles[k] = true; });
        const q = [
            `variables=${encodeURIComponent(JSON.stringify({ screen_name: screenName, withSafetyModeUserFields: true }))}`,
            `features=${encodeURIComponent(JSON.stringify(features))}`,
        ];
        if (Object.keys(toggles).length) q.push(`fieldToggles=${encodeURIComponent(JSON.stringify(toggles))}`);
        const resp = await timedFetch(`${location.origin}/i/api/graphql/${opInfo.id}/UserByScreenName?${q.join('&')}`, {
            headers: authHeaders(),
        });
        if (resp.ok) {
            const data = await resp.json();
            return data?.data?.user?.result?.rest_id || null;
        }
        if (resp.status === 429) throw httpError('请求过于频繁 (429)', 429, retryMsFrom(resp));
        const body = await resp.text().catch(() => '');
        // X 会在 400 错误中列出缺失的 features，补齐后重试
        const miss = body.match(/features cannot be null:\s*([\w,\s]+?)(?:["\\.]|$)/i);
        if (miss) {
            miss[1].split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean).forEach((k) => { extra[k] = true; });
            continue;
        }
        if (i === 0) { opInfo = (await getGqlOp('UserByScreenName', true)) || opInfo; continue; }
        break;
    }
    return null;
}

// 个人主页 SSR 会内嵌 JSON-LD，其中 identifier 即用户 ID (仅在 additionalName 与目标一致时采信)
function userIdFromJsonLd(screenName) {
    try {
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
            const e = JSON.parse(s.textContent || 'null')?.mainEntity;
            if (e?.identifier && String(e.additionalName || '').toLowerCase() === screenName.toLowerCase()) {
                return String(e.identifier);
            }
        }
    } catch (_) { /* ignore */ }
    return null;
}

export async function getUserIdByScreenName(screenName) {
    if (!screenName) return null;
    const key = `u|${screenName.toLowerCase()}`;
    const hit = cacheGet(key);
    if (hit) return hit.id;
    const ld = userIdFromJsonLd(screenName);
    if (ld) { cacheSet(key, { id: ld }); return ld; }
    if ((userIdFail.get(key) || 0) > Date.now() - 2 * 60 * 1000) return null;
    return dedupe(key, async () => {
        try {
            const id = await withRetry(() => gqlUserIdByScreenName(screenName));
            if (id) { cacheSet(key, { id }); return id; }
        } catch (err) {
            // 限流要向上抛，让调用方进入暂停；其他错误只记失败时间
            if (err?.status === 429) throw err;
            console.warn('[X原生翻译] 获取用户 ID 失败:', err);
        }
        userIdFail.set(key, Date.now());
        return null;
    });
}

export function getBioTranslation(userId, lang, force) {
    const key = `b|${userId}|${lang}`;
    if (force) {
        cache.delete(key);
        inflight.delete(key);
    }
    const hit = cacheGet(key);
    if (hit) return Promise.resolve(hit);
    return dedupe(key, async () => {
        const g = await grokTranslate({ content_type: 'BIO', id: userId, dst_lang: lang });
        let result = g.text ? makeResult(g.text, lang, 'Grok') : null;
        if (!result) {
            // Strato 降级
            try {
                const dst = config.targetLang === 'None' ? 'None' : `Some(${lang})`;
                const resp = await timedFetch(
                    `${location.origin}/i/api/1.1/strato/column/None/profileUserId=${userId},destinationLanguage=${dst},translationSource=Some(Google)/translation/service/translateProfile`,
                    { method: 'GET', headers: authHeaders() },
                );
                if (resp.ok) {
                    const d = await resp.json();
                    if (d?.profileTranslation?.translation) {
                        resetRateLimitStreak();
                        result = makeResult(d.profileTranslation.translation, lang, 'Google');
                    }
                } else if (resp.status === 429) {
                    g.rateLimited = true;
                    g.retryMs = Math.max(g.retryMs || 0, retryMsFrom(resp));
                }
            } catch (_) { /* ignore */ }
        }
        if (!result) {
            if (g.rateLimited) throw httpError('请求过于频繁 (429)', 429, g.retryMs);
            return null;
        }
        cacheSet(key, result);
        return result;
    });
}
