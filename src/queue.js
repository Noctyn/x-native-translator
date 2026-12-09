import { HOVER_SEL, TEXT_SEL } from './constants.js';
import { config, saveConfig } from './config.js';
import { inViewport } from './dom.js';
import { refreshTheme } from './theme.js';
import { showToast } from './toast.js';
import { cacheGet } from './cache.js';
import {
    friendlyError,
    getBioTranslation,
    getTranslation,
    getUserIdByScreenName,
    META_RESPONSE_RE,
    recordRateLimitHit,
    resolveTargetLang,
} from './api.js';
import {
    baseLang,
    bioIdentity,
    boxOf,
    expandIfTruncated,
    findNativeTranslateButton,
    findTweetId,
    getBioElements,
    hideNativeButtonFor,
    isAlreadyTarget,
    isMetadataRow,
    shouldSkip,
} from './tweet.js';
import {
    animateIn,
    applyView,
    collapseAndRemove,
    morph,
    mountBox,
    refreshReused,
    renderError,
    renderLoading,
    renderResult,
    renderSame,
    resetEl,
    slotOf,
} from './render.js';

let onAutoChangeFn = null;
export const setAutoChangeHandler = (fn) => { onAutoChangeFn = fn; };

/* =====================================================================
 * 9. 翻译主流程 (推文与简介共用同一条任务管线)
 * ===================================================================== */
export const normText = (s) => (s || '').replace(/\s+/g, '').toLowerCase();

export function isSameLanguageResult(result, original) {
    const s = baseLang(result.sourceLanguage);
    const d = baseLang(result.destinationLanguage);
    if (s && s !== 'auto' && s === d) return true;
    const o = normText(original);
    return !!o && o === normText(result.translation);
}

// 失败状态附带时间戳，用于冷却：扫描 / 悬停不会对同一节点反复重发请求
export function markError(el) {
    el.dataset.xtStatus = 'error';
    el.dataset.xtErrAt = String(Date.now());
}
export const inErrorCooldown = (el, ms) =>
    el.dataset.xtStatus === 'error' && Date.now() - (Number(el.dataset.xtErrAt) || 0) < ms;

/**
 * job: { id, cacheKey, fetch(force), retry(), silentSame?, emptyMsg?, onError?(err) }
 * 负责：挂载容器 → 骨架屏 → 结果 / 同语种 / 错误 的平滑切换，并防止过期任务回写 DOM。
 * onError 返回 'defer' 时表示「限流，稍后自动重排队」：静默收起占位而不是展示错误。
 */
export async function runJob(el, job, force) {
    const token = (el._xtJob = (el._xtJob || 0) + 1);
    const stale = () => el._xtJob !== token || !el.isConnected;

    refreshTheme(false);
    const cached = force ? null : cacheGet(job.cacheKey);
    const prevView = el.dataset.xtView; // 重试前这一条正在用的视图
    const box = mountBox(el, job.id);
    if (prevView) box._wantView = prevView;
    // 命中缓存：直接展开结果；否则骨架屏 → 结果 平滑过渡
    const show = (fn) => {
        if (cached) { fn(); animateIn(box); } else { morph(box, fn); }
    };
    if (!cached) {
        renderLoading(box, el, prevView === 'translation');
        animateIn(box);
    }

    try {
        const result = cached || await job.fetch(force);
        if (stale()) return;
        if (!box.isConnected) el.after(box);

        if (!result || !result.translation || META_RESPONSE_RE.test(result.translation.trim())) {
            if (META_RESPONSE_RE.test(result?.translation?.trim() || '')) {
                applyView(box, el, null);
                collapseAndRemove(box);
                el.dataset.xtStatus = 'skipped';
                return;
            }
            markError(el);
            show(() => renderError(box, el, job.emptyMsg || '暂无可用译文', job.retry));
            return;
        }
        if (isSameLanguageResult(result, el.textContent)) {
            el.dataset.xtStatus = 'translated';
            // 自动翻译下不打扰用户：悄悄收起占位即可
            if (job.silentSame) { applyView(box, el, null); collapseAndRemove(box); }
            else show(() => renderSame(box, el));
            return;
        }
        show(() => renderResult(box, el, result, job.retry));
        el.dataset.xtStatus = 'translated';
    } catch (err) {
        if (stale()) return;
        if (job.onError?.(err) === 'defer') {
            applyView(box, el, null);
            collapseAndRemove(box);
            delete el.dataset.xtStatus;
            delete el.dataset.xtQueued;
            setTimeout(() => enqueue(el, true), 0); // 队列在限流暂停结束后才会继续取任务
            return;
        }
        markError(el);
        show(() => renderError(box, el, friendlyError(err), job.retry));
    }
}

export async function translateTweet(el, { force = false, auto = false, tweetId: explicitId = null } = {}) {
    const status = el.dataset.xtStatus;
    if (status === 'translating') return;
    if (!force && (status === 'translated' || status === 'skipped')) return;
    if (!force && inErrorCooldown(el, 5000)) return;

    if (!force) {
        if (!config.takeoverNative && config.preferNative) {
            const nativeBtn = findNativeTranslateButton(el);
            if (nativeBtn) {
                try {
                    nativeBtn.click();
                    el.dataset.xtStatus = 'translated';
                    return;
                } catch (e) {
                    console.warn('[X原生翻译] 触发原生翻译按钮异常，改用 API 翻译:', e);
                }
            }
        }
        if (shouldSkip(el)) {
            el.dataset.xtStatus = 'skipped';
            return;
        }
    }

    const tweetId = explicitId || findTweetId(el);
    if (!tweetId) return;
    // 节点被复用给了另一条推文：先清理旧译文
    if (el.dataset.xtKey && el.dataset.xtKey !== tweetId) resetEl(el);

    // 自动翻译只读取 ID 请求译文，不去点击「显示更多」，避免滚动时页面跳变
    if (config.autoExpand && !auto) expandIfTruncated(el);
    hideNativeButtonFor(el);

    const lang = resolveTargetLang();
    el.dataset.xtStatus = 'translating';
    el.dataset.xtKey = tweetId;

    return runJob(el, {
        id: tweetId,
        cacheKey: `t|${tweetId}|${lang}`,
        fetch: (f) => getTranslation(tweetId, lang, f),
        retry: () => translateTweet(el, { force: true }),
        silentSame: auto,
        onError: (err) => {
            if (err?.status !== 429) return undefined;
            pauseQueue(err.retryMs);
            // 自动翻译遇到限流：静默等待后重试 (最多 3 次)，不在时间线里留下一排红色错误
            if (auto && (el._xtRetry = (el._xtRetry || 0) + 1) <= 3) return 'defer';
            return undefined;
        },
    }, force);
}

export async function translateBio(bioEl, { force = false } = {}) {
    const hover = !!bioEl.closest(HOVER_SEL);
    if (hover ? !config.translateHoverCard : !config.translateProfileBio) return;

    const ident = bioIdentity(bioEl);
    if (!ident.key) return; // 线索不足，等待下一次扫描
    // React 在切换个人主页时会复用同一个简介节点：身份变化就清理旧译文
    if (bioEl.dataset.xtKey && bioEl.dataset.xtKey !== ident.key) resetEl(bioEl);

    const status = bioEl.dataset.xtStatus;
    if (status === 'translating') return;
    if (!force && (status === 'translated' || status === 'skipped')) return;
    // 失败后冷却 60 秒：悬浮名片里的每次 mouseover 都会触发扫描，不能因此反复请求 / 闪烁
    if (!force && inErrorCooldown(bioEl, 60000)) return;

    const rawText = (bioEl.textContent || '').trim();
    const targetLang = resolveTargetLang();
    bioEl.dataset.xtKey = ident.key;
    if (!rawText || !/\p{L}/u.test(rawText) || isMetadataRow(bioEl) || isAlreadyTarget(bioEl, rawText, targetLang)) {
        bioEl.dataset.xtStatus = 'skipped';
        return;
    }

    bioEl.dataset.xtStatus = 'translating';
    let userId = ident.uid;
    if (!userId) {
        try {
            userId = await getUserIdByScreenName(ident.sn);
        } catch (err) {
            if (err?.status === 429) pauseQueue(err.retryMs);
        }
    }
    if (!bioEl.isConnected) return;
    if (bioIdentity(bioEl).key !== ident.key) { resetEl(bioEl); return; } // 等待期间节点已换人
    if (!userId) {
        markError(bioEl); // 简介翻译失败不打扰用户，冷却后再次悬停可重试
        return;
    }

    return runJob(bioEl, {
        id: `bio-${userId}`,
        cacheKey: `b|${userId}|${targetLang}`,
        fetch: (f) => getBioTranslation(userId, targetLang, f),
        retry: () => translateBio(bioEl, { force: true }),
        emptyMsg: '未获取到简介译文',
        onError: (err) => { if (err?.status === 429) pauseQueue(err.retryMs); },
    }, force);
}

export function scanBioElements() {
    if (!config.translateProfileBio && !config.translateHoverCard) return;
    getBioElements().forEach((b) => translateBio(b));
}

let bioScanTimer = 0;
export function scheduleBioScan() {
    if (bioScanTimer) return;
    bioScanTimer = setTimeout(() => { bioScanTimer = 0; scanBioElements(); }, 80);
}

/* =====================================================================
 * 10. 批量队列 / 自动翻译 (视野内停留 → 排队限速 → 翻译)
 * ===================================================================== */
const AUTO_DWELL = 380;       // 帖子在视野内停留多久才触发 (ms)，快速滚过不翻译
const QUEUE_CONCURRENCY = 1;  // 自动翻译单并发，大幅降低触发 X 官方风控几率
const QUEUE_GAP = 220;        // 任务间隔 220ms + 随机抖动
const PAUSE_MS = 45000;       // 触发 429 后的基础暂停时长 (45s)
const MAX_PAUSE_MS = 5 * 60 * 1000; // 最长暂停 5 分钟

let autoIO = null;
let pumpTimer = 0;
let autoObserved = new WeakSet();
const autoTimers = new Map(); // el -> 停留计时器
let queue = [];               // { el, auto }
let activeJobs = 0;
let pausedUntil = 0;
let lastPauseNote = 0;

export const getPausedUntil = () => pausedUntil;
export const getAutoIO = () => autoIO;

export function clearAutoQueueForNav() {
    autoTimers.forEach((t) => clearTimeout(t));
    autoTimers.clear();
    queue.filter((j) => j.auto).forEach((j) => { delete j.el.dataset.xtQueued; });
    queue = queue.filter((j) => !j.auto);
}

const autoAllowedHere = () => config.autoScope !== 'detail' || /\/status\/\d+/.test(location.pathname);

// 优先翻译离视野中线最近的帖子 (用户此刻正在看的)，而不是严格先进先出
function takeNext() {
    if (queue.length < 2) return queue.shift();
    const mid = window.innerHeight / 2;
    let best = 0;
    let bestDist = Infinity;
    queue.forEach((job, i) => {
        const r = job.el.getBoundingClientRect();
        const d = Math.abs((r.top + r.bottom) / 2 - mid);
        if (d < bestDist) { bestDist = d; best = i; }
    });
    return queue.splice(best, 1)[0];
}

// 限流暂停：指数退避 (45s -> 67s -> 101s -> ... 最大 5 分钟)
export function pauseQueue(ms) {
    const streak = recordRateLimitHit();
    const factor = Math.min(6.6, Math.pow(1.5, streak - 1));
    const base = Math.max(PAUSE_MS, ms || 0);
    const wait = Math.min(MAX_PAUSE_MS, Math.round(base * factor));
    const until = Date.now() + wait;
    const already = pausedUntil > Date.now();
    if (until > pausedUntil) pausedUntil = until;
    if (!already && (config.autoTranslate || queue.length)) {
        showToast(`请求过于频繁 (429)，批量翻译暂停 ${Math.round(wait / 1000)} 秒`, 'warn');
    }
}

// 手动悬停遇到暂停期：给出明确提示而不是继续发请求被 429 (提示限频，避免刷屏)
export function notePaused(ms) {
    const now = Date.now();
    if (now - lastPauseNote < 4000) return;
    lastPauseNote = now;
    showToast(`触发限流，约 ${Math.ceil(ms / 1000)} 秒后再试`, 'warn');
}

export function pump() {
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
        refreshReused(el); // 虚拟列表复用节点时，旧状态不应挡住新内容
        // 排队期间已滚出视野 / 已被处理的帖子直接丢弃，待再次进入视野时重新入队
        if (el.dataset.xtStatus || !inViewport(el)) continue;
        activeJobs++;
        translateTweet(el, { auto })
            .catch(() => { /* 错误已在界面内展示 */ })
            .finally(() => {
                activeJobs--;
                setTimeout(pump, QUEUE_GAP + Math.floor(Math.random() * 60));
            });
    }
}

export function enqueue(el, auto) {
    if (!el.isConnected || el.dataset.xtStatus || el.dataset.xtQueued) return;
    if (auto && !inViewport(el)) return;
    el.dataset.xtQueued = '1';
    queue.push({ el, auto });
    pump();
}

function onAutoIntersect(entries) {
    for (const entry of entries) {
        const el = entry.target;
        const visible = entry.isIntersecting &&
            (entry.intersectionRatio >= 0.3 || entry.intersectionRect.height >= window.innerHeight * 0.35);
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

export function autoWatch(el) {
    if (!autoIO || autoObserved.has(el)) return;
    autoObserved.add(el);
    autoIO.observe(el);
}

export function startAuto() {
    if (autoIO || !document.body || typeof IntersectionObserver !== 'function') return;
    autoIO = new IntersectionObserver(onAutoIntersect, {
        rootMargin: '-8% 0px -6% 0px',
        threshold: [0, 0.3, 0.6],
    });
    document.querySelectorAll(TEXT_SEL).forEach(autoWatch); // 之后只处理新增节点，见 flushMutations
}

export function stopAuto() {
    autoIO?.disconnect();
    autoIO = null;
    clearAutoQueueForNav();
    autoObserved = new WeakSet();
}

export function setAuto(on, { toast = true } = {}) {
    config.autoTranslate = !!on;
    saveConfig();
    if (config.autoTranslate) startAuto(); else stopAuto();
    if (toast) showToast(on ? '自动翻译已开启' : '自动翻译已关闭', on ? 'ok' : 'off');
    onAutoChangeFn?.();
}

// 手动「翻译当前屏幕内所有帖子」：复用队列限速，不依赖自动翻译开关
export function translateVisibleNow() {
    const els = Array.from(document.querySelectorAll(TEXT_SEL))
        .filter((el) => !el.dataset.xtStatus && inViewport(el) && !shouldSkip(el));
    if (!els.length) {
        showToast('当前屏幕没有需要翻译的帖子', 'off');
        return;
    }
    els.forEach((el) => enqueue(el, false));
    showToast(`正在翻译当前屏幕的 ${els.length} 条帖子`);
}

// 目标语言变更后：清掉旧语种译文，视野内的帖子 / 简介立即按新语言重译，其余等下次悬停或滚动到
export function retranslateAll() {
    // 先放掉排队标记，否则这些元素之后永远无法再入队
    queue.forEach((j) => { delete j.el.dataset.xtQueued; });
    queue = [];
    const els = Array.from(document.querySelectorAll('[data-xt-status]')).filter((el) => !el.closest('.xt-overlay'));
    if (!els.length) return;
    els.forEach((el) => {
        const slot = slotOf(el);
        resetEl(el);
        if (slot === 'tweet') { if (inViewport(el)) enqueue(el, false); }
        else translateBio(el);
    });
    showToast('目标语言已更新，正在重新翻译');
}

// 还原本页：移除所有译文，恢复原文。已还原的帖子保持「跳过」，悬停不会立刻又翻译回去
export function clearAllTranslations() {
    queue.forEach((j) => { delete j.el.dataset.xtQueued; });
    queue = [];
    let n = 0;
    document.querySelectorAll('[data-xt-status]').forEach((el) => {
        if (el.closest('.xt-overlay')) return;
        const had = el.dataset.xtStatus === 'translated' || !!boxOf(el);
        const key = el.dataset.xtKey;
        resetEl(el);
        el.dataset.xtStatus = 'skipped';
        if (key) el.dataset.xtKey = key;
        if (had) n++;
    });
    showToast(n ? `已还原 ${n} 处译文` : '本页没有需要还原的译文', n ? 'ok' : 'off');
}
