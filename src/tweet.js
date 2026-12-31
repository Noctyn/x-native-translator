import { BIO_SEL, CELL_SEL, COMPOSER_EXCL_SEL, HOVER_SEL, NEW_BIO_SEL, QUOTE_BOX_SEL, TEXT_SEL } from './constants.js';
import { config } from './config.js';
import { isDetailPage } from './dom.js';
import { resolveTargetLang } from './api.js';

export const boxOf = (el) => {
    if (!el?.parentElement) return null;
    let sib = el.nextElementSibling;
    while (sib) {
        if (sib.classList?.contains('xt-box')) return sib;
        if (sib.matches?.(TEXT_SEL)) break;
        sib = sib.nextElementSibling;
    }
    return null;
};

/* 通过 DOM 线索识别简介所属用户：关注按钮 testid「<uid>-follow」/ 头像容器 testid「UserAvatar-Container-<name>」 */
const RESERVED_PATHS = new Set([
    'home', 'explore', 'notifications', 'messages', 'i', 'settings', 'search', 'compose',
    'login', 'logout', 'signup', 'tos', 'privacy', 'hashtag', 'intent', 'share',
]);

export function screenNameFromPath() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/|$)/);
    return m && !RESERVED_PATHS.has(m[1].toLowerCase()) ? m[1] : '';
}

export function bioIdentity(bioEl) {
    const hover = !!bioEl.closest(HOVER_SEL);
    const inCell = !hover && !!bioEl.closest(CELL_SEL);
    let uid = '';
    let sn = '';
    let node = bioEl.parentElement;
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
        const fb = node.querySelector('[data-testid$="-follow"], [data-testid$="-unfollow"]');
        const m = fb && !bioEl.contains(fb) ? fb.getAttribute('data-testid').match(/^(\d+)-(?:un)?follow$/) : null;
        if (m) uid = m[1];
        const av = node.querySelector('[data-testid^="UserAvatar-Container-"]');
        if (av && !bioEl.contains(av)) sn = av.getAttribute('data-testid').slice('UserAvatar-Container-'.length);
        if (uid || sn) break;
        if (hover && node.matches(HOVER_SEL)) break;
        if (inCell && node.matches(CELL_SEL)) break; // 用户列表里只在本条 Cell 内找线索
        if (node.matches('[data-testid="primaryColumn"], main, body')) break;
    }
    // 用户列表 (粉丝 / 关注 / 搜索) 里的简介属于列表中的某个人，不能用地址栏用户名覆盖
    if (!hover && !inCell) {
        const pathSn = screenNameFromPath();
        // 主页以地址栏为准；若 DOM 线索与地址栏不一致 (如残留的其他用户组件)，不采信 DOM 的用户 ID
        if (pathSn) {
            if (sn && sn.toLowerCase() !== pathSn.toLowerCase()) uid = '';
            sn = pathSn;
        }
    } else if (!sn) {
        // 回退：浮卡 / 列表项内第一个形如 @xxx 的文本 (排除简介自身，避免把简介里提到的人当成本人)
        for (const s of (bioEl.closest(HOVER_SEL) || bioEl.closest(CELL_SEL) || document).querySelectorAll('span')) {
            if (bioEl.contains(s)) continue;
            const t = (s.textContent || '').trim();
            if (/^@[A-Za-z0-9_]{1,15}$/.test(t)) { sn = t.slice(1); break; }
        }
    }
    // 以 screenName 作稳定键 (同一节点上 uid / sn 线索出现先后不同，也不会误判为换人)
    return { uid, sn, key: sn ? sn.toLowerCase() : uid };
}

/* =====================================================================
 * 7. 推文定位 / 语种判断 (兼容经典 data-testid 与 2026 XDS 新版 DOM)
 * ===================================================================== */
export const isValidTweetText = (el) =>
    !!el && el.nodeType === 1 && !!el.matches?.(TEXT_SEL) && !el.closest?.(COMPOSER_EXCL_SEL);

export const queryTweetTexts = (root = document) =>
    (root?.querySelectorAll ? Array.from(root.querySelectorAll(TEXT_SEL)).filter((el) => !el.closest?.(COMPOSER_EXCL_SEL)) : []);

export const closestTweetText = (target) => {
    const el = target?.closest?.(TEXT_SEL);
    return el && !el.closest?.(COMPOSER_EXCL_SEL) ? el : null;
};

// 新版 UI 中引用帖可能嵌套子 <article>，始终向上回溯到最外层推文 <article>
export function outerArticleOf(node) {
    let a = node?.closest?.('article') || null;
    while (a?.parentElement) {
        const p = a.parentElement.closest('article');
        if (!p) break;
        a = p;
    }
    return a;
}

export function quoteBoxOf(node, article) {
    if (!node || !article) return null;
    const linkBox = node.parentElement ? node.parentElement.closest(QUOTE_BOX_SEL) : null;
    if (linkBox && linkBox !== article && article.contains(linkBox)) return linkBox;
    // 新版 UI 中引用帖可能直接嵌套 <article> (无 role="link" / .embedded-tweet)
    const innerArt = node.closest?.('article');
    if (innerArt && innerArt !== article && article.contains(innerArt)) return innerArt;
    return null;
}
export const inQuoteBox = (node, article) => !!quoteBoxOf(node, article);

export function getTweetContext(el) {
    const article = outerArticleOf(el);
    if (!article) return null;
    const texts = queryTweetTexts(article);
    const box = quoteBoxOf(el, article);
    const isQuote = !!box || (texts.length > 1 && texts[0] !== el);
    return { article, isQuote, box, scope: box || article };
}

export function scopedAll(ctx, selector) {
    return Array.from(ctx.scope.querySelectorAll(selector))
        .filter((n) => !n.closest?.(COMPOSER_EXCL_SEL) && (ctx.isQuote || !inQuoteBox(n, ctx.article)));
}

export const idFromHref = (a) => {
    const href = typeof a === 'string'
        ? a
        : (a?.getAttribute?.('href') || a?.getAttribute?.('data-href'));
    return href?.match(/\/status\/(\d+)/)?.[1] || null;
};

const EXACT_STATUS_RE = /^\/[^/]+\/status\/(\d+)$/;
const isExcludedLink = (a, article) =>
    !a || !!a.closest?.(COMPOSER_EXCL_SEL) || !!a.closest?.(TEXT_SEL) || (!!article && inQuoteBox(a, article));

export function findMainTweetId(article) {
    if (!article) return null;
    const timeLink = Array.from(article.querySelectorAll('time'))
        .map((t) => t.closest('a'))
        .find((a) => !isExcludedLink(a, article));
    const fromTime = idFromHref(timeLink);
    if (fromTime) return fromTime;

    // 新版 UI 详情页/时间线可能移除 <time>，优先匹配推文永久链接 (/user/status/<id>)，避免详情页把回复误判为主帖 ID
    const links = Array.from(article.querySelectorAll('a[href*="/status/"]'))
        .filter((a) => !isExcludedLink(a, article));
    const exactLink = links.find((a) => EXACT_STATUS_RE.test(a.getAttribute('href') || ''));
    if (exactLink) return idFromHref(exactLink);

    // 新版 UI 时间线常把推文永久链接放在 <article> 外层包装容器的 data-href 属性上
    const outerHrefEl = article.parentElement?.closest?.('[data-href*="/status/"]');
    const fromOuter = idFromHref(outerHrefEl);
    if (fromOuter) return fromOuter;

    for (const a of links) {
        const id = idFromHref(a);
        if (id) return id;
    }

    const pageId = idFromHref(location.pathname);
    if (pageId) return pageId;
    return null;
}

export function findTweetId(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;

    if (ctx.isQuote) {
        if (!ctx.box) return null;
        // 新版 .embedded-tweet 容器自带 data-href="/user/status/<id>"
        const fromBox = idFromHref(ctx.box);
        if (fromBox) return fromBox;
        const links = Array.from(ctx.box.querySelectorAll('a[href*="/status/"]'))
            .filter((a) => !isExcludedLink(a, null));
        const exact = links.find((a) => EXACT_STATUS_RE.test(a.getAttribute('href') || ''));
        if (exact) return idFromHref(exact);
        const timeA = ctx.box.querySelector('time')?.closest('a');
        return idFromHref(timeA) || idFromHref(links[0]) || null;
    }

    return findMainTweetId(ctx.article);
}

export const NO_LANG = new Set(['', 'und', 'qam', 'qct', 'qht', 'qme', 'qst', 'zxx']);
export const KANA_HANGUL_RE = /[\u3040-\u30ff\uac00-\ud7af]/;
export const baseLang = (l) => (l || '').toLowerCase().split('-')[0];
export const cleanText = (t) => (t || '').replace(/https?:\/\/\S+/g, '').replace(/[@＠]\w+/g, '').trim();

export function isTextChinese(text) {
    if (KANA_HANGUL_RE.test(text)) return false;
    const han = text.match(/\p{Script=Han}/gu);
    if (!han) return false;
    const letters = text.match(/\p{L}/gu) || [];
    return letters.length > 0 && han.length / letters.length > 0.3;
}

// 没有 lang 标注时，按文字脚本占比判断 (日 / 韩 / 俄)
export function scriptMatchesTarget(text, target) {
    const letters = text.match(/\p{L}/gu) || [];
    if (!letters.length) return false;
    const ratio = (re) => (text.match(re) || []).length / letters.length;
    switch (target) {
        case 'ja': return /[\u3040-\u30ff]/.test(text) && ratio(/[\u3040-\u30ff\p{Script=Han}]/gu) > 0.5;
        case 'ko': return ratio(/\p{Script=Hangul}/gu) > 0.5;
        case 'ru': return ratio(/\p{Script=Cyrillic}/gu) > 0.6;
        default: return false;
    }
}

export function isAlreadyTarget(el, text, targetLang) {
    const target = baseLang(targetLang);
    const hint = baseLang(el.getAttribute('lang'));
    const hasHint = !NO_LANG.has(hint);
    if (target === 'zh') {
        if (KANA_HANGUL_RE.test(text)) return false;
        if (hasHint) return hint === 'zh';
        return isTextChinese(text);
    }
    if (hasHint) return hint === target;
    return scriptMatchesTarget(text, target);
}

export function shouldSkip(el) {
    const text = cleanText(el.textContent);
    if (!/\p{L}/u.test(text)) return true;
    if (!config.skipSame) return false;
    return isAlreadyTarget(el, text, resolveTargetLang());
}

let displayNames = null;
const langNameCache = new Map();
export function langName(code) {
    if (!code || code === 'auto' || NO_LANG.has(baseLang(code))) return '';
    if (langNameCache.has(code)) return langNameCache.get(code);
    let name = code;
    try {
        displayNames = displayNames || new Intl.DisplayNames(['zh-CN'], { type: 'language' });
        name = displayNames.of(code) || code;
    } catch (_) { /* ignore */ }
    langNameCache.set(code, name);
    return name;
}

/* =====================================================================
 * 7.1 官方原生翻译：识别 / 隐藏 / 接管辅助
 * ===================================================================== */
// 常见界面语言的文案；其他语言可自行往正则里补充
export const NATIVE_BTN_RE = /^(显示翻译|翻译帖子|翻译推文|顯示翻譯|翻譯貼文|Show translation|Translate post|Translate Tweet|ポストを翻訳|ツイートを翻訳|翻訳を表示|번역 보기|게시물 번역하기|Mostrar traducción|Traducir publicación|Afficher la traduction|Traduire le post|Übersetzung anzeigen|Post übersetzen|Показать перевод|Перевести пост)$/i;
export const NATIVE_ORIG_BTN_RE = /^(显示原文|顯示原文|Show original|原文を表示|オリジナルを表示|원문 보기|Mostrar original|Afficher l'original|Original anzeigen|Показать оригинал)$/i;
export const NATIVE_ORIG_STRIP_RE = /显示原文|顯示原文|Show original|原文を表示|オリジナルを表示|원문 보기|Mostrar original|Afficher l'original|Original anzeigen|Показать оригинал/gi;
export const NATIVE_HEADER_RE = /(?:翻译自|翻譯自|Translated from|翻訳:|번역:|Traducido de|Traduit de|Übersetzt aus|Переведено с)\s*([^\s·\n]+)/i;
export const NATIVE_RATE_RE = /^(?:评价此翻译|評價此翻譯|Rate this translation|この翻訳を評価|이 번역 평가|Califica esta traducción|Évaluer cette traduction|Diese Übersetzung bewerten|Оценить этот перевод)/i;
export const NATIVE_HINT_RE = /翻译|翻譯|翻訳|번역|[Tt]ranslat|[Tt]raduc|[Tt]raduit|[Üü]bersetz|перевод|перевед/;
export const SHOW_MORE_RE = /^(显示更多|顯示更多|Show more|さらに表示|もっと見る|더 보기|Mostrar más|Afficher plus|Mehr anzeigen|Показать ещё)$/i;

export function findNativeTranslateButton(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;
    return scopedAll(ctx, 'button, [role="button"]')
        .find((b) => !b.closest('.xt-box') && NATIVE_BTN_RE.test((b.textContent || '').trim())) || null;
}

// 只隐藏「体积合理」的官方栏位，避免误伤包含整条推文或作者头的大容器
export const isBarSized = (n) => !!n &&
    !n.querySelector(TEXT_SEL) &&
    !n.querySelector('a[href], time, [data-post-avatar], [data-engagement-action]') &&
    (n.textContent || '').length <= 80;
export const markNative = (n) => { if (n && !n.hasAttribute('data-xt-native')) n.setAttribute('data-xt-native', 'hide'); };
export const unmarkNative = (n) => { if (n && n.hasAttribute('data-xt-native')) n.removeAttribute('data-xt-native'); };

// 新版 UI 中官方翻译栏常由内层 flex div (含「翻译自 xx」与「显示原文」) + 兄弟齿轮按钮 (aria-label="关于自动翻译") 组成；
// 向上合并到仍满足 isBarSized 的最外层栏位，避免漏掉孤立的 ⚙ 按钮
export function promoteNativeBar(el, article) {
    let cur = el;
    while (cur && cur !== article && cur.parentElement && cur.parentElement !== article && isBarSized(cur.parentElement)) {
        cur = cur.parentElement;
    }
    return cur;
}

export function isNativeHeaderBar(bar) {
    return !!bar && !bar.closest('.xt-box') && isBarSized(bar) && !!bar.querySelector('svg') && NATIVE_HEADER_RE.test(bar.textContent || '');
}

// 同时查找经典 div[dir="ltr"] 与新版无 dir 属性的官方「翻译自 xx」栏
export function findNativeHeaderBars(article) {
    if (!article) return [];
    const seen = new Set();
    const out = [];
    for (const span of article.querySelectorAll('span')) {
        if (span.closest('.xt-box') || span.closest(COMPOSER_EXCL_SEL)) continue;
        if (!NATIVE_HEADER_RE.test(span.textContent || '')) continue;
        let cur = span.parentElement;
        while (cur && cur !== article && !isNativeHeaderBar(cur)) cur = cur.parentElement;
        if (!cur || cur === article) continue;
        const bar = promoteNativeBar(cur, article);
        if (bar && !seen.has(bar)) {
            seen.add(bar);
            out.push(bar);
        }
    }
    for (const bar of article.querySelectorAll('div[dir="ltr"]')) {
        if (!isNativeHeaderBar(bar)) continue;
        const top = promoteNativeBar(bar, article);
        if (top && !seen.has(top)) {
            seen.add(top);
            out.push(top);
        }
    }
    return out.filter((b) => !out.some((other) => other !== b && other.contains(b)));
}

export function extractNativeSourceLang(bar, fallbackLang) {
    const headerText = (bar?.textContent || '').replace(NATIVE_ORIG_STRIP_RE, '').trim();
    const m = headerText.match(NATIVE_HEADER_RE);
    return (m && m[1]) ? m[1].trim() : langName(fallbackLang);
}

// 为官方「翻译自 xx」栏找到对应的推文正文
export function findTextElForBar(bar, article) {
    if (bar.nextElementSibling?.matches?.(TEXT_SEL)) return bar.nextElementSibling;
    let curr = bar;
    while (curr && curr !== article) {
        const t = curr.parentElement?.querySelector(TEXT_SEL);
        if (t && !t.closest?.(COMPOSER_EXCL_SEL)) return t;
        curr = curr.parentElement;
    }
    return null;
}

// includeShowBtn=true 时连「显示翻译」按钮一并隐藏 (仅在我们已接管该推文后使用)
export function hideNativeTranslateBar(article, includeShowBtn = false) {
    if (!article) return;
    for (const b of article.querySelectorAll('button, [role="button"]')) {
        if (b.closest('.xt-box') || b.closest(COMPOSER_EXCL_SEL)) continue;
        const t = (b.textContent || '').trim();
        const isShow = NATIVE_BTN_RE.test(t);
        if (NATIVE_ORIG_BTN_RE.test(t) || (includeShowBtn && isShow)) {
            const rawBar = b.closest('div[dir="ltr"]') || b.parentElement;
            const bar = isBarSized(rawBar) ? promoteNativeBar(rawBar, article) : null;
            markNative(bar || b);
        }
    }
    // 官方「评价此翻译：👍 👎」残留栏：兼容经典 thumbsUpVoteButton 与新版无 data-testid 的 span[role="status"]
    const thumbBtn = article.querySelector('button[data-testid="thumbsUpVoteButton"], button[data-testid="thumbsDownVoteButton"]');
    if (thumbBtn) {
        const wrap = promoteNativeBar(thumbBtn.parentElement, article);
        if (isBarSized(wrap)) markNative(wrap);
    }
    for (const s of article.querySelectorAll('span[role="status"], span')) {
        if (s.closest('.xt-box') || s.closest(COMPOSER_EXCL_SEL)) continue;
        if (!NATIVE_RATE_RE.test((s.textContent || '').trim())) continue;
        const wrap = promoteNativeBar(s.parentElement, article);
        if (isBarSized(wrap) && wrap.querySelector('button, [role="button"]')) markNative(wrap);
    }
    // 静态的「翻译自 xx」栏 (带 Grok 图标，可能无按钮)：仅在对应的正文已接管挂载了卡片时才隐藏；未接管时保留原生提示！
    for (const bar of findNativeHeaderBars(article)) {
        const textEl = findTextElForBar(bar, article);
        if (textEl && (textEl.dataset.xtStatus === 'translated' || boxOf(textEl))) {
            markNative(bar);
        } else {
            unmarkNative(bar);
        }
    }
}

// 标记并隐藏当前这一段正文对应的官方「显示翻译」按钮 (接管开启时)
export function hideNativeButtonFor(el) {
    if (!config.takeoverNative) return;
    const article = outerArticleOf(el);
    const btn = findNativeTranslateButton(el);
    if (btn) {
        const rawBar = btn.closest('div[dir="ltr"]') || btn.parentElement;
        const bar = isBarSized(rawBar) ? promoteNativeBar(rawBar, article) : null;
        markNative(bar || btn);
    }
    hideNativeTranslateBar(article);
}

// 点击官方「显示翻译」按钮时，定位该按钮所属的那一段正文 (主推文或引用推文)
export function textElForButton(btn) {
    const article = outerArticleOf(btn);
    if (!article) return null;
    const box = quoteBoxOf(btn, article);
    const scope = box || article;
    return queryTweetTexts(scope).find((n) => !!box || !inQuoteBox(n, article)) || null;
}

// 检测当前推文是否带有 Twitter 官方的「显示更多」截断按钮
export function hasNativeShowMore(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return false;
    const btn = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]')[0] ||
        scopedAll(ctx, 'button, [role="button"]').find((b) => !b.closest('.xt-box') && SHOW_MORE_RE.test((b.textContent || '').trim()));
    return !!btn;
}

// 严格遵守「自动展开折叠长帖」开关；详情页另由 expandMainTweet 只展开主帖
export function expandIfTruncated(el) {
    if (!config.autoExpand) return;
    if (el.dataset.xtExpanded) return;
    const ctx = getTweetContext(el);
    if (!ctx) return;
    const btn = scopedAll(ctx, '[data-testid="tweet-text-show-more-link"]')[0] ||
        scopedAll(ctx, 'button, [role="button"]').find((b) => SHOW_MORE_RE.test((b.textContent || '').trim()));
    if (btn) {
        el.dataset.xtExpanded = '1';
        try { btn.click(); } catch (e) { console.warn('[X原生翻译] 自动展开长推文失败:', e); }
    }
}

// 详情页：只展开地址栏对应的那条主帖，不去动下面的回复，避免页面跳动
export function expandMainTweet(el) {
    if (!config.autoExpand || !isDetailPage()) return;
    const pageId = idFromHref(location.pathname);
    if (pageId && findTweetId(el) === pageId) expandIfTruncated(el);
}

/* ---------- 简介 / 悬浮名片识别 ---------- */
export const FOLLOW_TEXT_RE = /(?:正在关注|关注者|Followers|Following|个人资料概要|Profile summary)/i;

// 资料元数据行判定：排除地点、设备、网址、加入时间、出生日期、职业分类等非简介标签
export function isMetadataRow(n) {
    if (!n || n.nodeType !== 1) return false;
    if (n.matches('[data-testid*="UserProfileHeader_Items"], [data-testid*="UserLocation"], [data-testid*="UserUrl"], [data-testid*="UserJoinDate"], [data-testid*="UserBirthdate"], [data-testid*="UserProfessionalCategory"]') ||
        n.querySelector('[data-testid*="UserProfileHeader_Items"], [data-testid*="UserLocation"], [data-testid*="UserUrl"], [data-testid*="UserJoinDate"], [data-testid*="UserBirthdate"], [data-testid*="UserProfessionalCategory"]')) {
        return true;
    }
    const svgs = n.querySelectorAll('svg');
    const text = (n.textContent || '').trim();
    if (svgs.length >= 1 && text.length < 60) {
        if (/(?:加入|Joined|Born|South Asia|Android|iOS|t\.co|http)/i.test(text) ||
            n.querySelector('a[href*="place:"], a[href*="t.co"], a[href*="search?q="]')) {
            return true;
        }
    }
    if (svgs.length >= 2 && text.length < 50) return true;
    return false;
}

function isBioCandidate(n) {
    if (!n || n.nodeType !== 1) return false;
    const text = (n.textContent || '').trim();
    if (!text || !/\p{L}/u.test(text)) return false;
    if (n.matches('button') || n.querySelector('button, [data-testid*="follow"], [data-testid^="UserAvatar"], [data-testid="User-Name"]')) return false;
    if (text.startsWith('@') && !text.includes(' ')) return false;
    if (FOLLOW_TEXT_RE.test(text) && text.length < 40) return false;
    if (isMetadataRow(n)) return false;
    return true;
}

function findHoverBioHeuristic(card) {
    const followAnchor = Array.from(card.querySelectorAll('a[href*="follow"], span')).find((el) => {
        const t = el.textContent?.trim();
        return /^(?:正在关注|关注者|Followers|Following)$/.test(t) || /follow(?:ers|ing)/i.test(el.getAttribute('href') || '');
    });

    if (followAnchor) {
        // 向上逐层找「上一个兄弟」：跳过同属计数行的另一个关注链接，遇到头像 / 名字 / 按钮等非简介内容就放弃
        let row = followAnchor;
        for (let i = 0; row && row !== card && i < 6; i++, row = row.parentElement) {
            const prev = row.previousElementSibling;
            if (!prev) continue;
            if (isMetadataRow(prev)) {
                // 遇到元数据行 (地点/设备等)，简介一定在元数据行上方，继续看 prev 的上一个兄弟
                const bioBeforeMeta = prev.previousElementSibling;
                if (bioBeforeMeta && isBioCandidate(bioBeforeMeta)) return bioBeforeMeta;
                continue;
            }
            if (isBioCandidate(prev)) return prev;
            const t = (prev.textContent || '').trim();
            if (!FOLLOW_TEXT_RE.test(t)) break;
        }
    }

    // 回退：从用户名节点向后扫描
    const handleSpan = Array.from(card.querySelectorAll('span'))
        .find((s) => s.textContent?.trim().startsWith('@') && s.textContent?.trim().length > 1);
    if (!handleSpan) return null;

    let nameHandleBox = handleSpan;
    while (nameHandleBox && nameHandleBox.parentElement !== card) {
        if (nameHandleBox.parentElement?.children?.length > 2) break;
        nameHandleBox = nameHandleBox.parentElement;
    }

    let curr = nameHandleBox?.nextElementSibling;
    while (curr) {
        const text = curr.textContent?.trim();
        if (FOLLOW_TEXT_RE.test(text) && !text.includes('\n')) break;
        if (isBioCandidate(curr)) return curr;
        curr = curr.nextElementSibling;
    }
    return null;
}

export function isNewUiBioEl(el) {
    if (!el || el.nodeType !== 1 || !el.matches?.(NEW_BIO_SEL)) return false;
    if (el.closest('article, section, aside, form, [data-composer], .xt-box, .xt-overlay')) return false;
    return !!screenNameFromPath();
}

export function getBioElements() {
    // 用户列表 (粉丝 / 关注 / 搜索) 里的简介数量很多，只在悬停时翻译，不参与批量扫描
    const list = Array.from(document.querySelectorAll(BIO_SEL)).filter((b) => !b.closest(CELL_SEL));
    // 新版 UI 个人主页简介 (无 data-testid="UserDescription")
    if (screenNameFromPath()) {
        for (const el of document.querySelectorAll(NEW_BIO_SEL)) {
            if (isNewUiBioEl(el) && !list.includes(el)) {
                el.dataset.xtSlot = 'bio';
                list.push(el);
            }
        }
    }
    document.querySelectorAll(HOVER_SEL).forEach((card) => {
        if (card.querySelector('.xt-box') || card.querySelector(BIO_SEL)) return;
        const found = findHoverBioHeuristic(card);
        if (found && !list.includes(found)) list.push(found);
    });
    return list;
}
