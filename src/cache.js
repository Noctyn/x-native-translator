import { CACHE_KEY } from './constants.js';
import { config, readStore, writeStore } from './config.js';
import { debounce } from './dom.js';

export const CACHE_LIMIT = 1000;
export const CACHE_TTL = 3 * 24 * 3600 * 1000;

// 统一缓存：键前缀 t| 推文译文 · b| 简介译文 · u| 用户 ID。Map 的插入顺序即 LRU 顺序
export const cache = new Map();
export const inflight = new Map();
export const userIdFail = new Map(); // screenName -> 失败时间，2 分钟内不重复请求
let cacheDirty = false;

export const isCacheDirty = () => cacheDirty;

export function unpackCacheVal(raw) {
    if (!raw) return null;
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw; // 兼容旧版纯对象格式
    if (Array.isArray(raw)) {
        return {
            translation: raw[0],
            sourceLanguage: raw[1] || 'auto',
            provider: raw[2] || 'Grok',
            t: raw[3] || 0,
            destinationLanguage: raw[4] || '',
            localizedSourceLanguage: raw[5] || '',
        };
    }
    return null;
}

export function packCacheVal(v) {
    if (!v) return null;
    if (v.id) return { id: v.id, t: v.t }; // 用户 ID
    return [
        v.translation || '',
        v.sourceLanguage && v.sourceLanguage !== 'auto' ? v.sourceLanguage : '',
        v.provider || '',
        v.t || Date.now(),
        v.destinationLanguage || '',
        v.localizedSourceLanguage || '',
    ];
}

export const validCacheItem = (item, now) => {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || !item[1]) return false;
    const t = Array.isArray(item[1]) ? (item[1][3] || 0) : (item[1].t || 0);
    return now - t < CACHE_TTL;
};

export function loadPersistedCache() {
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

// 落盘前先读出已有内容合并，使用紧凑数组序列化，存储体积立减 60%
export const flushCache = () => {
    if (!config.persistCache || !cacheDirty) return;
    cacheDirty = false;
    const now = Date.now();
    const merged = new Map();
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

export const flushCacheIdle = () => {
    if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => flushCache(), { timeout: 2000 });
    } else {
        flushCache();
    }
};

// 10s 尾部防抖，30s 最大超时 (maxWait) 强制刷盘，防止自动翻译持续产生任务时永远饿死不落盘
export const persistCacheSoon = debounce(flushCacheIdle, 10000, 30000);

export function cacheGet(key) {
    const v = cache.get(key);
    if (!v) return null;
    cache.delete(key);
    cache.set(key, v); // 命中即刷新为最近使用
    return v;
}

export function cacheSet(key, value) {
    value.t = Date.now();
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cacheDirty = true;
    persistCacheSoon();
}

export function clearCaches() {
    cache.clear();
    userIdFail.clear();
    cacheDirty = false;
    writeStore(CACHE_KEY, []);
}

export function dedupe(key, factory) {
    if (inflight.has(key)) return inflight.get(key);
    const p = Promise.resolve().then(factory).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
}
