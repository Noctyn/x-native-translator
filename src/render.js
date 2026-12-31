import { BIO_SEL, CLAMP_HEIGHT, EASE, HOVER_SEL, MODE_TO_VIEW, TEXT_SEL } from './constants.js';
import { config } from './config.js';
import { copyText, h, icon, inViewport, isDetailPage, stopEvt } from './dom.js';
import { motionFull, motionOn } from './theme.js';
import { showToast } from './toast.js';
import {
    boxOf,
    findTweetId,
    getTweetContext,
    hasNativeShowMore,
    langName,
    scopedAll,
} from './tweet.js';

let openSettingsFn = null;
export const setSettingsOpener = (fn) => { openSettingsFn = fn; };

/* =====================================================================
 * 5. 动效辅助 (Web Animations API，全合成层动画，随动效档位自动降级)
 *    全动画：透明度 + 位移 / 轻微缩放 (走合成层，绝不在滚动中逐帧触发整列重排)
 *    中等：仅透明度淡入淡出
 *    无动画：直接切换
 * ===================================================================== */
// 视野外的容器没必要播放动画 (自动翻译滚动时尤其明显)
const canAnimate = (box) => motionOn() && box.isConnected && typeof box.animate === 'function' && inViewport(box);

// 同一容器同一时刻只保留一个入场/退场动画，避免连续触发状态错乱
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

// 译文容器首次出现：全动画 = 淡入 + 轻微下滑到位；中等 = 纯淡入
export function animateIn(box) {
    if (!canAnimate(box)) return;
    const kf = motionFull()
        ? [{ opacity: 0, transform: 'translateY(-6px) scale(.988)' }, { opacity: 1, transform: 'none' }]
        : [{ opacity: 0 }, { opacity: 1 }];
    runBoxAnim(box, kf, {
        duration: motionFull() ? 260 : 180,
        easing: motionFull() ? EASE : 'ease-out',
    });
}

// 内容替换 (加载中 → 结果 / 错误)：零同步回流测量，使用合成层轻量过渡
export function morph(box, mutate) {
    box._anim?.cancel();
    mutate();
    if (!canAnimate(box)) return;
    const kf = motionFull()
        ? [{ opacity: 0.45, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }]
        : [{ opacity: 0.45 }, { opacity: 1 }];
    runBoxAnim(box, kf, {
        duration: motionFull() ? 200 : 160,
        easing: motionFull() ? EASE : 'ease-out',
    });
}

export function collapseAndRemove(box) {
    if (!box) return;
    restoreHiddenShowMore(box);
    if (!box.isConnected) return;
    if (!canAnimate(box)) { box.remove(); return; }
    const kf = motionFull()
        ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px) scale(.988)' }]
        : [{ opacity: 1 }, { opacity: 0 }];
    runBoxAnim(box, kf, { duration: 180, easing: 'ease-in', fill: 'forwards' }, () => box.remove());
}

/* =====================================================================
 * 8. 译文容器渲染
 * ===================================================================== */
const TAB_VIEWS = ['translation', 'bilingual', 'original'];
const TAB_LABELS = { translation: '译文', bilingual: '对照', original: '原文' };
const SLOT_KEY = { tweet: 'mode', bio: 'bioMode', hoverCard: 'hoverCardMode' };

// 链接 / @提及 / #话题 / $股票代码
const ENTITY_RE = /https?:\/\/[^\s<>"']+|(?<![\w@])@[a-zA-Z0-9_]{1,15}|(?<![\w#])[#＃][\p{L}\p{N}_]+|(?<![\w$])\$[A-Za-z]{1,6}\b/gu;
const TRAIL_PUNCT_RE = /[.,;:!?)\]}>，。；：！？）》】]+$/;

export function renderFormattedText(text) {
    const nodes = [];
    let lastIdx = 0;
    const link = (href, label) => h('a', {
        class: 'xt-entity', href, target: '_blank', rel: 'noopener noreferrer', onClick: stopEvt,
    }, label);

    for (const m of text.matchAll(ENTITY_RE)) {
        const start = m.index;
        if (start > lastIdx) nodes.push(text.slice(lastIdx, start));

        let token = m[0];
        let suffix = '';
        if (token.startsWith('http')) {
            const pm = token.match(TRAIL_PUNCT_RE);
            if (pm) {
                suffix = pm[0];
                token = token.slice(0, -suffix.length);
            }
            nodes.push(link(token, token));
        } else if (token.startsWith('@')) {
            nodes.push(link(`https://x.com/${token.slice(1)}`, token));
        } else if (token.startsWith('$')) {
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

export function mountOriginalMirror(el, origText, origLang) {
    if (!el || !el.isConnected || !origText) return null;
    removeOriginalMirror(el);
    const cs = getComputedStyle(el);
    const mirror = h('div', {
        class: 'xt-orig-mirror',
        dir: 'auto',
        lang: origLang || el.getAttribute('lang') || null,
        onClick: (e) => { if (window.getSelection?.()?.toString()) e.stopPropagation(); },
    }, ...renderFormattedText(origText));
    if (cs.fontSize) mirror.style.setProperty('--xt-fs', cs.fontSize);
    if (cs.fontWeight) mirror.style.setProperty('--xt-fw', cs.fontWeight);
    if (cs.fontFamily) mirror.style.setProperty('--xt-ff', cs.fontFamily);
    el.setAttribute('data-xt-native-replaced', '1');
    el._xtMirror = mirror;
    el.after(mirror);
    return mirror;
}

export function removeOriginalMirror(el) {
    if (!el) return;
    if (el._xtMirror) {
        el._xtMirror.remove();
        el._xtMirror = null;
    }
    el.removeAttribute('data-xt-native-replaced');
}

export function restoreHiddenShowMore(box) {
    if (!box?._hiddenShowMore) return;
    for (const node of box._hiddenShowMore) node.removeAttribute('data-xt-orig-hidden');
    box._hiddenShowMore = null;
}

export function applyView(box, el, view) {
    restoreHiddenShowMore(box);
    const viewEl = el?._xtMirror || el;
    if (view) {
        box.dataset.view = view;
        if (viewEl) viewEl.dataset.xtView = view;
        if (view === 'translation' && el?.matches?.(TEXT_SEL) &&
            !el.nextElementSibling?.matches?.('[data-testid="tweet-text-show-more-link"]')) {
            const ctx = getTweetContext(el);
            if (ctx) {
                const links = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]');
                if (links.length) {
                    links.forEach((n) => n.setAttribute('data-xt-orig-hidden', '1'));
                    box._hiddenShowMore = links;
                }
            }
        }
    } else {
        delete box.dataset.view;
        if (viewEl) delete viewEl.dataset.xtView;
    }
}

export function setState(box, state) {
    box.dataset.state = state;
    if (state === 'loading') box.setAttribute('aria-busy', 'true');
    else box.removeAttribute('aria-busy');
}

// 译文容器所处位置：悬浮名片 / 个人主页简介 / 推文
export function slotOf(el) {
    if (el.closest(HOVER_SEL)) return 'hoverCard';
    if (el.matches(BIO_SEL) || el.dataset?.xtSlot === 'bio' || el.closest('[data-testid="UserProfileHeader_Items"]')) return 'bio';
    return 'tweet';
}

export const viewOfSlot = (slot) => MODE_TO_VIEW[config[SLOT_KEY[slot]]] || 'translation';

export const boxTextMap = new WeakMap();

// 译文容器对应的原文节点 (优先走 O(1) 映射，并跳过可能夹在中间的原生展开按钮)
export function textElOfBox(box) {
    const mapped = box && boxTextMap.get(box);
    if (mapped && mapped.isConnected) return mapped;
    let p = box?.previousElementSibling || null;
    while (p && (p.matches?.('[data-testid="tweet-text-show-more-link"]') || p.classList?.contains('xt-orig-mirror'))) {
        p = p.previousElementSibling;
    }
    return p;
}

// 设置面板切换默认显示方式时，同步已渲染的容器
export function syncActiveBoxesMode(slot) {
    document.querySelectorAll('.xt-box[data-state="done"]').forEach((b) => {
        const el = textElOfBox(b);
        if (!el) return;
        const s = slotOf(el);
        if (slot === 'all' || s === slot) b._setView?.(viewOfSlot(s));
    });
}

export function mountBox(el, id) {
    // 先完成全部样式与尺寸读取，再集中写入 DOM，避免读写交替引发强制回流
    const measureEl = el._xtMirror || el;
    const cs = getComputedStyle(measureEl);
    const lh = parseFloat(cs.lineHeight) || 20;
    const estLines = Math.max(1, Math.min(4, Math.round(measureEl.offsetHeight / lh) || 2));
    const next = el.nextElementSibling;
    const showMore = next?.matches?.('[data-testid="tweet-text-show-more-link"]') ? next : null;

    el.parentElement?.querySelectorAll(':scope > .xt-box').forEach((c) => {
        restoreHiddenShowMore(c);
        c.remove();
    });

    const box = h('div', {
        class: 'xt-box',
        'data-tweet-id': id,
        onClick: (e) => { if (window.getSelection?.()?.toString()) e.stopPropagation(); },
    });
    setState(box, 'loading');
    if (cs.fontSize) box.style.setProperty('--xt-fs', cs.fontSize);
    if (cs.fontWeight) box.style.setProperty('--xt-fw', cs.fontWeight);
    if (cs.fontFamily) box.style.setProperty('--xt-ff', cs.fontFamily);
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

// 清空某个原文节点上的全部翻译痕迹 (节点被 React 复用给别的内容时使用)
export function resetEl(el) {
    const b = boxOf(el);
    if (b) { restoreHiddenShowMore(b); b.remove(); }
    removeOriginalMirror(el);
    el._xtJob = 0;
    el._xtRetry = 0;
    el.classList.remove('xt-clamped');
    for (const k of ['xtStatus', 'xtView', 'xtKey', 'xtExpanded', 'xtQueued', 'xtErrAt']) delete el.dataset[k];
}

// 节点被 React 复用给另一条推文时，清理旧译文
export function refreshReused(el) {
    if (!el.dataset.xtStatus || !el.dataset.xtKey) return;
    const id = findTweetId(el);
    if (id && id !== el.dataset.xtKey) resetEl(el);
}

// keepHidden：重试 / 强制重译时保持原文隐藏，避免原文闪回再消失造成页面跳动
export function renderLoading(box, el, keepHidden) {
    setState(box, 'loading');
    applyView(box, el, keepHidden ? 'translation' : null);
    // 复用挂载前预估的行数，避免再次触发同步布局读取
    const lines = box._estLines || 2;
    box.replaceChildren(
        h('div', { class: 'xt-head', onClick: stopEvt },
            h('span', { class: 'xt-brand' },
                icon('grok', 13),
                h('span', { class: 'xt-brand-name' }, 'Grok 正在翻译'),
                h('span', { class: 'xt-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')))),
        h('div', { class: 'xt-skel', 'aria-hidden': 'true' }, Array.from({ length: lines }, () => h('i'))),
    );
}

export function renderError(box, el, message, retry) {
    setState(box, 'error');
    applyView(box, el, null);
    box.replaceChildren(
        h('div', { class: 'xt-head', role: 'alert', onClick: stopEvt },
            h('span', { class: 'xt-brand' }, icon('alert', 13), `翻译失败：${message}`),
            h('span', { class: 'xt-grow' }),
            h('button', {
                class: 'xt-retry-link', type: 'button',
                onClick: (e) => { e.preventDefault(); e.stopPropagation(); retry(); },
            }, '重试')),
    );
}

export function renderSame(box, el) {
    setState(box, 'same');
    applyView(box, el, null);
    box.replaceChildren(
        h('div', { class: 'xt-head', onClick: stopEvt },
            h('span', { class: 'xt-brand' }, icon('check', 13), '原文已是目标语言')),
    );
    setTimeout(() => collapseAndRemove(box), 1500);
}

// 判断该推文与译文是否应该完全展开 (无需折叠与展开按钮)：
// 1. 处于推文详情页 (isDetailPage)
// 2. 原推文没有官方截断按钮 (本身就未截断，或已被用户手动点开/自动展开全部呈现)
export function shouldFullyExpand(el) {
    if (isDetailPage()) return true;
    if (!el) return false;
    // 原推文没有官方「显示更多」按钮，说明原推文已经是完全展开状态，译文必须同样保持全部展开
    if (!hasNativeShowMore(el)) return true;
    return false;
}

const pendingClamps = new Map();
let clampRaf = 0;

function flushClamps() {
    clampRaf = 0;
    const entries = Array.from(pendingClamps.entries());
    pendingClamps.clear();
    const toClamp = [];
    const toUnclamp = [];
    // Read phase：同一帧内先集中测量 scrollHeight，再集中写入 DOM
    for (const [box, body] of entries) {
        if (!box.isConnected || !body.isConnected || box.dataset.view === 'original') continue;
        if (box.querySelector('.xt-trans-expand-btn')) continue;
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
    // Write phase
    for (const body of toUnclamp) body.classList.remove('xt-clamped');
    for (const { box, body } of toClamp) {
        body.classList.add('xt-clamped');
        const btn = h('button', {
            class: 'xt-expand-btn xt-trans-expand-btn',
            type: 'button',
            'aria-expanded': 'false',
            onClick: (e) => {
                e.preventDefault(); e.stopPropagation();
                const isClamped = body.classList.contains('xt-clamped');
                if (isClamped) {
                    body.classList.remove('xt-clamped');
                    btn.textContent = '收起译文 ▲';
                    btn.setAttribute('aria-expanded', 'true');
                } else {
                    body.classList.add('xt-clamped');
                    btn.textContent = '展开译文 ▼';
                    btn.setAttribute('aria-expanded', 'false');
                }
            },
        }, '展开译文 ▼');
        box.appendChild(btn);
    }
}

// 译文折叠：「仅原文」视图下译文区域高度为 0，不应测量；合并到单帧先读后写
export function setupTranslationClamping(body, box) {
    if (!body || !box) return;
    if (box.querySelector('.xt-trans-expand-btn')) return;
    pendingClamps.set(box, body);
    if (!clampRaf) clampRaf = requestAnimationFrame(flushClamps);
}

export function renderResult(box, el, result, retry, opts = {}) {
    const preview = !!opts.preview;
    setState(box, 'done');
    const src = result.sourceLanguage && result.sourceLanguage !== 'auto' ? result.sourceLanguage : el.getAttribute('lang');
    const srcName = result.localizedSourceLanguage || langName(src);
    const dstName = langName(result.destinationLanguage);
    const langLabel = srcName ? (dstName ? `${srcName} → ${dstName}` : srcName) : '';
    const isGrok = !result.provider || result.provider.startsWith('Grok');
    const isGoogle = !isGrok && /^google\b/i.test(result.provider);
    const providerName = isGrok ? 'Grok 翻译' : `${result.provider} 翻译`;
    const brandIcon = isGrok
        ? icon('grok', 13)
        : (isGoogle ? icon('googleTranslate', 15) : icon('translate', 13));
    const slot = slotOf(el);
    // 给译文正文标注目标语言，浏览器会据此选择正确的字形 (如简 / 繁、日 / 中)
    const dst = result.destinationLanguage;
    const bodyLang = dst && dst !== 'auto' && dst !== 'None' ? (dst === 'zh' ? 'zh-CN' : dst) : null;

    /* —— 右侧悬浮工具 (预览模式不渲染) —— */
    let tools = null;
    if (!preview) {
        const copyBtn = h('button', {
            class: 'xt-ibtn', type: 'button', title: '复制译文（Shift+点击：连同原文）', 'aria-label': '复制译文', 'data-act': 'copy',
        }, icon('copy', 13));
        copyBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const text = e.shiftKey ? `${((el._xtMirror || el).textContent || '').trim()}\n\n${result.translation}` : result.translation;
            if (!(await copyText(text))) { showToast('复制失败，请检查浏览器剪贴板权限', 'warn'); return; }
            copyBtn.classList.add('xt-ok');
            copyBtn.replaceChildren(icon('check', 13));
            setTimeout(() => {
                copyBtn.classList.remove('xt-ok');
                copyBtn.replaceChildren(icon('copy', 13));
            }, 1400);
        });

        const retryBtn = h('button', {
            class: 'xt-ibtn', type: 'button', title: '重新翻译', 'aria-label': '重新翻译', 'data-act': 'refresh',
            onClick: (e) => { e.preventDefault(); e.stopPropagation(); retry(); },
        }, icon('refresh', 13));

        const cfgBtn = h('button', {
            class: 'xt-ibtn', type: 'button', title: '翻译设置 (Alt+Shift+T)', 'aria-label': '翻译设置', 'data-act': 'cfg',
            onClick: (e) => { e.preventDefault(); e.stopPropagation(); openSettingsFn?.(); },
        }, icon('settings', 13));

        tools = h('span', { class: 'xt-tools' }, copyBtn, retryBtn, cfgBtn);
    }

    /* —— 译文 / 对照 / 原文 分段切换 (仅影响当前这一条，不改全局默认) —— */
    const ind = h('span', { class: 'xt-tab-ind', 'aria-hidden': 'true' });
    const tabBtns = TAB_VIEWS.map((val) => h('button', {
        class: 'xt-tab',
        type: 'button',
        'data-value': val,
        'aria-pressed': 'false',
        onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            setView(val);
        },
    }, TAB_LABELS[val]));
    const tabs = h('span', { class: 'xt-tabs', role: 'group', 'aria-label': '显示方式' }, ind, ...tabBtns);

    const head = h('div', { class: 'xt-head', onClick: stopEvt },
        h('span', { class: 'xt-brand' },
            brandIcon,
            h('span', { class: 'xt-brand-name' }, providerName),
            langLabel ? h('span', { class: 'xt-lang' }, langLabel) : null),
        h('span', { class: 'xt-grow' }),
        tools,
        tabs);

    const body = h('div', { class: 'xt-body-wrap' },
        h('div', { class: 'xt-body-clip' },
            h('div', {
                class: 'xt-body',
                dir: 'auto',
                lang: bodyLang,
            }, ...renderFormattedText(result.translation))));

    function setView(view, { animate = true } = {}) {
        const prev = box.dataset.view;
        applyView(box, el, view);
        tabs.style.setProperty('--xt-i', Math.max(0, TAB_VIEWS.indexOf(view)));
        tabBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === view)));
        // 原文从「隐藏」切回显示时淡入 (全动画附带轻微位移，中等仅淡入)
        const viewEl = el._xtMirror || el;
        if (animate && prev === 'translation' && view !== 'translation' && motionOn() && typeof viewEl.animate === 'function') {
            viewEl.animate(
                motionFull()
                    ? [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }]
                    : [{ opacity: 0 }, { opacity: 1 }],
                { duration: motionFull() ? 320 : 180, easing: EASE },
            );
        }
        // 折叠要在对应区域可见时才能测量：译文可见 (译文 / 对照) 时测译文
        if (!preview && view !== 'original') setupTranslationClamping(body, box);
    }

    box._setView = setView;
    // box._wantView：重试 / 强制重译前用户在这一条上选的视图；没有则用该位置的默认方式
    setView(box._wantView || viewOfSlot(slot), { animate: false });
    box.replaceChildren(head, body);
}
