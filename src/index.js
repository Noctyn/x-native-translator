import { BIO_SEL, CFG_KEY, HOVER_SEL, NEW_BIO_SEL, OWN_SEL, rootEl, VERSION } from './constants.js';
import { config, sanitize } from './config.js';
import { debounce, isDetailPage, isEditable } from './dom.js';
import { installOrigCapture } from './origStore.js';
import { observeTheme, refreshTheme, syncRootAttrs } from './theme.js';
import { injectStyles } from './styles/index.js';
import { showToast } from './toast.js';
import { flushCache, loadPersistedCache } from './cache.js';
import {
    boxOf,
    closestTweetText,
    expandMainTweet,
    findNativeTranslateButton,
    isNewUiBioEl,
    isValidTweetText,
    NATIVE_BTN_RE,
    outerArticleOf,
    queryTweetTexts,
    shouldSkip,
    SHOW_MORE_RE,
    textElForButton,
} from './tweet.js';
import { refreshReused, setSettingsOpener, syncActiveBoxesMode, textElOfBox } from './render.js';
import {
    autoWatch,
    clearAllTranslations,
    clearAutoQueueForNav,
    getAutoIO,
    getPausedUntil,
    notePaused,
    pump,
    retranslateAll,
    scanBioElements,
    scheduleBioScan,
    setAuto,
    setAutoChangeHandler,
    startAuto,
    stopAuto,
    translateBio,
    translateTweet,
    translateVisibleNow,
} from './queue.js';
import {
    cancelPendingTakeover,
    enqueueTakeover,
    isNavRestoring,
    isScrolling,
    setNavRestoring,
    setScrolling,
    takeoverAll,
} from './takeover.js';
import { cycleMotion, getPanel, openSettings, registerMenuCommands } from './panel.js';

/* =====================================================================
 * 12. 悬停触发 / 快捷键 / 官方按钮拦截
 * ===================================================================== */
let hoverTimer = null;
let currentEl = null;   // 鼠标当前所在的原文节点
let hoverBox = null;    // 鼠标当前所在的译文容器 (原文被隐藏后，用它找回对应原文)

// 滚轮 / 键盘滚动时浏览器会补发 mouseover：只有鼠标真正移动过，才算「用户想翻译这一条」
let lastX = -1;
let lastY = -1;
let movedSinceScroll = true;

const MOD_KEYS = { alt: ['Alt'], ctrl: ['Control', 'Meta'], shift: ['Shift'] };

function modifierMatched(e) {
    if (config.triggerKey === 'alt') return e.altKey;
    if (config.triggerKey === 'ctrl') return e.ctrlKey || e.metaKey;
    if (config.triggerKey === 'shift') return e.shiftKey;
    return true;
}

function armTranslation(el, immediate = false) {
    clearTimeout(hoverTimer);
    refreshReused(el);
    const st = el.dataset.xtStatus;
    if (st === 'translating' || st === 'translated' || st === 'skipped') return;

    if (!findNativeTranslateButton(el) && shouldSkip(el)) {
        el.dataset.xtStatus = 'skipped';
        return;
    }

    // 限流暂停期内不再发请求，给出提示
    const left = getPausedUntil() - Date.now();
    if (left > 0) { notePaused(left); return; }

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
    hoverBox = target.closest('.xt-box');
    if (config.translateHoverCard && target.closest(HOVER_SEL)) scheduleBioScan();
    if (config.translateProfileBio) {
        const bio = target.closest(BIO_SEL) || (() => {
            const nb = target.closest(NEW_BIO_SEL);
            return nb && isNewUiBioEl(nb) ? nb : null;
        })();
        if (bio) {
            if (!bio.matches(BIO_SEL)) bio.dataset.xtSlot = 'bio';
            if (movedSinceScroll) translateBio(bio);
            return;
        }
    }

    const el = closestTweetText(target);
    if (!el || el === currentEl) return;
    currentEl = el;
    if (!modifierMatched(e)) return;
    // 滚动引起的补发事件只记录位置，等鼠标真正动一下再触发 (见 onMouseMove)
    if (!movedSinceScroll) return;
    armTranslation(el, config.triggerKey !== 'none');
}

function onMouseMove(e) {
    if (e.clientX === lastX && e.clientY === lastY) return; // 滚动后补发的 mousemove 坐标不变
    lastX = e.clientX;
    lastY = e.clientY;
    if (movedSinceScroll) return;
    movedSinceScroll = true;
    if (currentEl && currentEl.isConnected && modifierMatched(e)) {
        armTranslation(currentEl, config.triggerKey !== 'none');
    }
}

const onScrollSettled = debounce(() => {
    setScrolling(false);
    if (config.takeoverNative && !isNavRestoring()) takeoverAll(false);
}, 150);

function onScroll(e) {
    if (e?.target && e.target !== document && e.target !== document.documentElement &&
        e.target !== document.body && e.target.closest?.('.xt-overlay')) {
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

// 强制翻译鼠标所在的帖子：无视「已是目标语言」的判断 (语种标注错误 / 中英混排时很有用)
// 鼠标停在译文卡片上 (原文已被隐藏) 时，通过卡片找回对应的原文节点
function forceTranslateHovered() {
    // currentEl 默认指向推文正文；若用户悬停在悬浮名片 (hoverBox) 的简介上，通过 hoverBox 找回简介节点
    let el = currentEl && currentEl.isConnected ? currentEl : null;
    if (!el && hoverBox?.isConnected) el = textElOfBox(hoverBox);
    if (!el || el.closest('.xt-overlay')) {
        showToast('请先把鼠标悬停在要翻译的帖子上', 'off');
        return;
    }
    if (el.dataset.xtStatus === 'translating') return;
    if (!isValidTweetText(el)) { translateBio(el, { force: true }); return; }
    // 已有译文时保留缓存，仅重新展示；跳过 / 失败的则强制请求
    const hasResult = el.dataset.xtStatus === 'translated' && !!boxOf(el);
    translateTweet(el, { force: !hasResult });
}

function onKeyDown(e) {
    // 在输入框 / 编辑器里打字时，只保留 Alt+Shift+T 打开设置，其余快捷键与悬停操作全部跳过 (不干扰 Windows 切换输入法或按 Shift 打大写)
    if (isEditable(e.target)) {
        if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyT') {
            e.preventDefault(); openSettings();
        }
        return;
    }

    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (e.code === 'KeyT') { e.preventDefault(); openSettings(); return; }
        if (e.code === 'KeyA') { e.preventDefault(); setAuto(!config.autoTranslate); return; }
        if (e.code === 'KeyG') { e.preventDefault(); translateVisibleNow(); return; }
        if (e.code === 'KeyF') { e.preventDefault(); forceTranslateHovered(); return; }
        if (e.code === 'KeyR') { e.preventDefault(); clearAllTranslations(); return; }
        if (e.code === 'KeyM') { e.preventDefault(); cycleMotion(); return; }
    }
    // 只在「修饰键本身」被按下时触发；Ctrl+C / Ctrl+F 等普通组合键不会误触翻译
    if (currentEl && !e.repeat && config.triggerKey !== 'none' &&
        MOD_KEYS[config.triggerKey]?.includes(e.key) && modifierMatched(e)) {
        armTranslation(currentEl, true);
    }
}

// 拦截 X 官方自带的「显示翻译」按钮，无缝替换为增强卡片
function onNativeClick(e) {
    if (!config.takeoverNative) return;
    const btn = e.target?.closest?.('button, [role="button"]');
    if (!btn || btn.closest('.xt-box')) return;
    if (!NATIVE_BTN_RE.test((btn.textContent || '').trim())) return;
    const tweetEl = textElForButton(btn);
    if (!tweetEl) return;
    e.preventDefault();
    e.stopPropagation();
    translateTweet(tweetEl, { force: true });
}

/* =====================================================================
 * 13. 统一的 DOM 变更监听 (合并防抖：接管官方翻译 / 简介 / 自动翻译共用一个 Observer)
 * ===================================================================== */
const pendingNodes = new Set();
let flushTimer = 0;
function onMutations(mutations) {
    let any = false;
    for (const m of mutations) {
        for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.closest?.(OWN_SEL)) continue; // 忽略脚本自己插入的节点，避免自触发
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
    const articles = new Set();
    let needBio = false;
    const detail = isDetailPage() && config.autoExpand;
    const autoIO = getAutoIO();

    for (const n of rawSet) {
        if (!n.isConnected) continue;
        // 若父节点已在同一批变更中，跳过子节点，避免对同一棵子树重复深扫
        let covered = false;
        for (let p = n.parentElement; p; p = p.parentElement) {
            if (rawSet.has(p)) { covered = true; break; }
        }
        if (covered) continue;

        const hasKids = n.childElementCount > 0;
        if (config.takeoverNative) {
            const a = outerArticleOf(n);
            if (a) articles.add(a);
            else if (hasKids) n.querySelectorAll('article').forEach((x) => {
                const outer = outerArticleOf(x);
                if (outer) articles.add(outer);
            });
        }
        if (!needBio &&
            ((config.translateProfileBio && (n.matches(BIO_SEL) || isNewUiBioEl(n) || (hasKids && (n.querySelector(BIO_SEL) || n.querySelector(NEW_BIO_SEL))))) ||
                (config.translateHoverCard && (n.matches(HOVER_SEL) || (hasKids && n.querySelector(HOVER_SEL)))))) {
            needBio = true;
        }
        // 只处理新增节点里的正文：登记自动翻译观察 / 详情页展开主帖，不再每次全页扫描
        if (autoIO || detail) {
            const texts = isValidTweetText(n) ? [n] : [];
            if (hasKids) queryTweetTexts(n).forEach((t) => texts.push(t));
            for (const t of texts) {
                if (autoIO) autoWatch(t);
                if (detail) expandMainTweet(t);
            }
        }
    }
    if (config.takeoverNative && !isScrolling() && articles.size) enqueueTakeover(articles);
    if (needBio) scanBioElements();
}

/* =====================================================================
 * 14. 初始化
 * ===================================================================== */
// 多标签页同步：另一个 X 标签页改了设置，这里即时生效
function listenRemoteConfig() {
    if (typeof GM_addValueChangeListener !== 'function') return;
    try {
        GM_addValueChangeListener(CFG_KEY, (_name, _old, val, remote) => {
            if (!remote || !val || typeof val !== 'object') return;
            const prevLang = config.targetLang;
            Object.assign(config, sanitize(val));
            syncRootAttrs();
            if (config.autoTranslate) startAuto(); else stopAuto();
            syncActiveBoxesMode('all');
            if (config.takeoverNative) takeoverAll();
            getPanel()?.syncAll?.(); // 就地同步设置面板控件，无需闪退重开
            if (config.targetLang !== prevLang) retranslateAll();
        });
    } catch (_) { /* ignore */ }
}

let initialized = false;
let navRestoreTimer = 0;

function init() {
    if (initialized || !document.body) return;
    initialized = true;
    injectStyles();
    refreshTheme();
    observeTheme();
    loadPersistedCache();

    document.addEventListener('mouseover', onMouseOver, { passive: true });
    document.addEventListener('mouseout', onMouseOut, { passive: true });
    document.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('scrollend', () => {
        setScrolling(false);
        if (config.takeoverNative && !isNavRestoring()) takeoverAll(false);
    }, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onNativeClick, true);
    // 用户点击推特原生的「显示更多」展开原推文时，联动将对应的译文卡片也全部展开，不进行折叠
    document.addEventListener('click', (e) => {
        const btnCandidate = e.target?.closest?.('button, [role="button"]');
        const showMoreBtn = e.target?.closest?.('[data-testid="tweet-text-show-more-link"]') ||
            (btnCandidate && !btnCandidate.closest('.xt-box') && SHOW_MORE_RE.test((btnCandidate.textContent || '').trim()) ? btnCandidate : null);
        if (showMoreBtn) {
            const article = outerArticleOf(showMoreBtn);
            if (article) {
                setTimeout(() => {
                    queryTweetTexts(article).forEach((t) => {
                        t.classList.remove('xt-clamped');
                        const box = boxOf(t);
                        if (box) {
                            box.querySelector('.xt-body-wrap')?.classList.remove('xt-clamped');
                            box.querySelectorAll('.xt-trans-expand-btn').forEach((b) => b.remove());
                        }
                    });
                }, 60);
            }
        }
    }, true);
    // 切到后台时立刻落盘缓存 (移动端 / 标签页被冻结时 pagehide 不一定触发)；回到前台则继续队列
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushCache(); else pump(); });
    window.addEventListener('pagehide', flushCache);
    // 返回时间线过渡期间 (500ms) 暂停后台批量接管与自动翻译，彻底根除上下弹跳
    window.addEventListener('popstate', () => {
        if (isDetailPage()) return;
        setNavRestoring(true);
        cancelPendingTakeover();
        clearAutoQueueForNav();
        clearTimeout(navRestoreTimer);
        navRestoreTimer = setTimeout(() => {
            setNavRestoring(false);
            if (pendingNodes.size) { clearTimeout(flushTimer); flushMutations(); }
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
    // 防止同时安装多个副本导致重复挂载
    if (!rootEl || rootEl.hasAttribute('data-xt-loaded')) return;
    rootEl.setAttribute('data-xt-loaded', VERSION);

    installOrigCapture();
    setSettingsOpener(openSettings);
    setAutoChangeHandler(() => getPanel()?.syncDeps?.());
    registerMenuCommands();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}

bootstrap();
