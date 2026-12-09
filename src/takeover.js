import { TEXT_SEL } from './constants.js';
import { config } from './config.js';
import { isDetailPage } from './dom.js';
import { getTranslation, makeResult, resolveTargetLang } from './api.js';
import {
    boxOf,
    expandIfTruncated,
    findTextElForBar,
    findTweetId,
    hideNativeTranslateBar,
    isAlreadyTarget,
    isNativeHeaderBar,
    langName,
    markNative,
    NATIVE_HEADER_RE,
    NATIVE_HINT_RE,
    NATIVE_ORIG_BTN_RE,
    shouldSkip,
    SHOW_MORE_RE,
    unmarkNative,
} from './tweet.js';
import { animateIn, mountBox, renderResult } from './render.js';
import { pauseQueue, translateTweet } from './queue.js';

// 已扫描过的 article 及其文本长度签名：内容没变化就不重复深扫，时间线滚动更省电
const takeoverSig = new WeakMap();

let navRestoring = false;
export const isNavRestoring = () => navRestoring;
export const setNavRestoring = (v) => { navRestoring = !!v; };

// 在视口上方挂载卡片时补偿滚动距离，避免撑开高度推动下方可见内容导致页面弹跳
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

function mountTakenOverBox(tweetTextEl, translatedText, srcName) {
    if (!tweetTextEl || !tweetTextEl.isConnected || tweetTextEl.dataset.xtStatus === 'translated' || boxOf(tweetTextEl)) return;
    tweetTextEl.dataset.xtStatus = 'translated';
    if (config.autoExpand || isDetailPage()) {
        delete tweetTextEl.dataset.xtExpanded;
        expandIfTruncated(tweetTextEl);
    }
    const tweetId = findTweetId(tweetTextEl);
    tweetTextEl.dataset.xtKey = tweetId || '';
    const box = mountBox(tweetTextEl, tweetId || 'native-' + Math.random().toString(36).slice(2));
    const retry = () => translateTweet(tweetTextEl, { force: true });
    renderResult(box, tweetTextEl, makeResult(translatedText, resolveTargetLang(), 'Grok', { localizedSourceLanguage: srcName }), retry);
    animateIn(box);
    return box;
}

// 官方译文常被截断 (以省略号收尾)，此时需要拉取完整译文
const looksTruncated = (t) => /(…|\.{3})\s*$/.test(t || '');

// 后台静默拉取长帖完整翻译并就地刷新。走统一缓存 / 并发去重 / 限流暂停，不绕开队列规则
function completeTruncatedTranslation(box, el, shortText) {
    const tweetId = findTweetId(el);
    if (!box || !tweetId) return;
    getTranslation(tweetId, resolveTargetLang()).then((full) => {
        if (!box.isConnected || !el.isConnected) return;
        if (full?.translation && full.translation.length > shortText.length) {
            renderResult(box, el, full, () => translateTweet(el, { force: true }));
        }
    }).catch((err) => {
        if (err?.status === 429) pauseQueue(err.retryMs);
        console.warn('[X原生翻译] 静默补全长推文完整翻译失败:', err);
    });
}

export function takeoverNativeTranslation(article, force = false) {
    if (!config.takeoverNative || !article?.isConnected) return;
    // 返回时间线过渡期间 (500ms 内) 暂停处理，让推特原生滚动还原 100% 顺滑着陆
    if (navRestoring && !force) return;
    // 时间线页面中，若推文完全在视口上方 (bottom <= 0)，无论是否 force，绝对不主动接管撑高高度！
    // 彻底杜绝视口上方任何推文被撑开高度导致滚动上下弹跳
    if (!isDetailPage()) {
        const r = article.getBoundingClientRect();
        if (r.bottom <= 0) return;
    }
    // 快速预检：若该推文内所有正文段落都已经处理过且没有未隐藏的官方栏，直接退出，不被自己的卡片反复触发深扫
    const hasUnprocessed = Array.from(article.querySelectorAll(TEXT_SEL)).some(
        (t) => !t.dataset.xtStatus && !boxOf(t)
    );
    if (!hasUnprocessed && !article.querySelector('div[dir="ltr"]:not([data-xt-native="hide"])')) {
        return;
    }

    const text = article.textContent || '';
    // 快速预检：整条推文里连「翻译」字样都没有，就无需深入扫描
    if (!NATIVE_HINT_RE.test(text)) { takeoverSig.set(article, text.length); return; }
    if (!force && takeoverSig.get(article) === text.length) return;
    takeoverSig.set(article, text.length);
    hideNativeTranslateBar(article);

    const bars = Array.from(article.querySelectorAll('div[dir="ltr"]')).filter(isNativeHeaderBar);
    for (const bar of bars) {
        const tweetTextEl = findTextElForBar(bar, article);
        if (!tweetTextEl || tweetTextEl.dataset.xtStatus === 'translated' || tweetTextEl.dataset.xtStatus === 'pending' || boxOf(tweetTextEl)) continue;

        const translatedText = tweetTextEl.textContent?.trim();
        if (!translatedText) continue;

        const origBtn = bar.querySelector('button') ||
            Array.from(bar.parentElement?.querySelectorAll('button') || []).find((b) => NATIVE_ORIG_BTN_RE.test((b.textContent || '').trim()));

        // 没有官方「显示原文」按钮且文本本身已是目标语言 (如单向被翻译且无原文还原按钮的引用帖)：
        // 此时由于没有原文可供对照，不能接管；同时必须保留推特原生的「翻译自 xx」提示，绝不能误隐藏！
        if (!origBtn && (shouldSkip(tweetTextEl) || isAlreadyTarget(tweetTextEl, translatedText, resolveTargetLang()))) {
            tweetTextEl.dataset.xtStatus = 'skipped';
            unmarkNative(bar);
            continue;
        }

        markNative(bar);
        const langSpan = bar.querySelector('span');
        const headerText = (langSpan ? langSpan.textContent : bar.textContent || '')
            .replace(/显示原文|顯示原文|Show original|原文を表示/g, '')
            .trim();
        const m = headerText.match(NATIVE_HEADER_RE);
        const srcName = m && m[1] ? m[1].trim() : langName(tweetTextEl.getAttribute('lang'));

        if (origBtn) {
            tweetTextEl.dataset.xtStatus = 'pending';
            const hadShowMore = !!article.querySelector('[data-testid="tweet-text-show-more-link"]') ||
                SHOW_MORE_RE.test(article.textContent || '');
            // 记下正文在本条推文中的序号：点击「显示原文」后 React 可能重建节点，需要按序号重新定位
            const index = Array.from(article.querySelectorAll(TEXT_SEL)).indexOf(tweetTextEl);
            try { origBtn.click(); } catch (_) { /* ignore */ }
            setTimeout(() => {
                hideNativeTranslateBar(article);
                const target = tweetTextEl.isConnected ? tweetTextEl : article.querySelectorAll(TEXT_SEL)[index];
                if (target && !boxOf(target)) {
                    let wasTruncated = hadShowMore;
                    if (config.autoExpand || isDetailPage()) {
                        delete target.dataset.xtExpanded;
                        expandIfTruncated(target);
                        if (target.dataset.xtExpanded) wasTruncated = true;
                    }
                    const box = withScrollComp(article, () => mountTakenOverBox(target, translatedText, srcName));
                    // 长推文原先被推特折叠截断时，官方译文只是前半截：后台补全完整译文
                    if (box && (wasTruncated || looksTruncated(translatedText))) {
                        completeTruncatedTranslation(box, target, translatedText);
                    }
                } else if (tweetTextEl.isConnected && tweetTextEl.dataset.xtStatus === 'pending') {
                    delete tweetTextEl.dataset.xtStatus; // 没接管成功，避免永远卡在 pending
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

export const takeoverAll = (force = false) => document.querySelectorAll('article').forEach((a) => takeoverNativeTranslation(a, force));
