import { BIO_SEL, CELL_SEL, HOVER_SEL, TEXT_SEL } from './constants.js';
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
 * 7. 推文定位 / 语种判断
 * ===================================================================== */
export function quoteBoxOf(node, article) {
    const box = node.parentElement ? node.parentElement.closest('[role="link"]') : null;
    return box && box !== article && article.contains(box) ? box : null;
}
export const inQuoteBox = (node, article) => !!quoteBoxOf(node, article);

export function getTweetContext(el) {
    const article = el.closest('article');
    if (!article) return null;
    const texts = Array.from(article.querySelectorAll(TEXT_SEL));
    const box = quoteBoxOf(el, article);
    const isQuote = !!box || (texts.length > 1 && texts[0] !== el);
    return { article, isQuote, box, scope: box || article };
}

export function scopedAll(ctx, selector) {
    return Array.from(ctx.scope.querySelectorAll(selector))
        .filter((n) => ctx.isQuote || !inQuoteBox(n, ctx.article));
}

export const idFromHref = (a) => {
    const href = typeof a === 'string' ? a : a?.getAttribute?.('href');
    return href?.match(/\/status\/(\d+)/)?.[1] || null;
};

export function findMainTweetId(article) {
    if (!article) return null;
    const timeLink = Array.from(article.querySelectorAll('time'))
        .map((t) => t.closest('a'))
        .find((a) => a && !inQuoteBox(a, article));
    const fromTime = idFromHref(timeLink);
    if (fromTime) return fromTime;

    const pageId = idFromHref(location.pathname);
    if (pageId) return pageId;

    for (const a of article.querySelectorAll('a[href*="/status/"]')) {
        if (!inQuoteBox(a, article)) {
            const id = idFromHref(a);
            if (id) return id;
        }
    }
    return null;
}

export function findTweetId(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;

    if (ctx.isQuote) {
        if (!ctx.box) return null;
        const a = ctx.box.querySelector('a[href*="/status/"]') || ctx.box.querySelector('time')?.closest('a');
        return idFromHref(a) || idFromHref(ctx.box) || null;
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
export const NATIVE_HEADER_RE = /(?:翻译自|翻譯自|Translated from|翻訳:|번역:|Traducido de|Traduit de|Übersetzt aus|Переведено с)\s*([^\s·\n]+)/i;
export const NATIVE_HINT_RE = /翻译|翻譯|翻訳|번역|[Tt]ranslat|[Tt]raduc|[Tt]raduit|[Üü]bersetz|перевод|перевед/;
export const SHOW_MORE_RE = /^(显示更多|顯示更多|Show more|さらに表示|もっと見る|더 보기|Mostrar más|Afficher plus|Mehr anzeigen|Показать ещё)$/i;

export function findNativeTranslateButton(el) {
    const ctx = getTweetContext(el);
    if (!ctx) return null;
    return scopedAll(ctx, 'button, [role="button"]')
        .find((b) => !b.closest('.xt-box') && NATIVE_BTN_RE.test((b.textContent || '').trim())) || null;
}

// 只隐藏「体积合理」的官方栏位，避免误伤包含整条推文的大容器
export const isBarSized = (n) => !!n && !n.querySelector(TEXT_SEL) && (n.textContent || '').length <= 80;
export const markNative = (n) => { if (n && !n.hasAttribute('data-xt-native')) n.setAttribute('data-xt-native', 'hide'); };
export const unmarkNative = (n) => { if (n && n.hasAttribute('data-xt-native')) n.removeAttribute('data-xt-native'); };

export function isNativeHeaderBar(bar) {
    return !bar.closest('.xt-box') && isBarSized(bar) && bar.querySelector('svg') && NATIVE_HEADER_RE.test(bar.textContent || '');
}

// 为官方「翻译自 xx」栏找到对应的推文正文
export function findTextElForBar(bar, article) {
    if (bar.nextElementSibling?.matches?.(TEXT_SEL)) return bar.nextElementSibling;
    let curr = bar;
    while (curr && curr !== article) {
        const t = curr.parentElement?.querySelector(TEXT_SEL);
        if (t) return t;
        curr = curr.parentElement;
    }
    return null;
}

// includeShowBtn=true 时连「显示翻译」按钮一并隐藏 (仅在我们已接管该推文后使用)
export function hideNativeTranslateBar(article, includeShowBtn = false) {
    if (!article) return;
    for (const b of article.querySelectorAll('button, [role="button"]')) {
        if (b.closest('.xt-box')) continue;
        const t = (b.textContent || '').trim();
        const isShow = NATIVE_BTN_RE.test(t);
        if (NATIVE_ORIG_BTN_RE.test(t) || (includeShowBtn && isShow)) {
            const bar = b.closest('div[dir="ltr"]') || b.parentElement;
            markNative(isBarSized(bar) ? bar : b);
        }
    }
    // 官方「评价此翻译：👍 👎」残留栏：优先匹配投票按钮，避免遍历全推文所有 span
    const thumbBtn = article.querySelector('button[data-testid="thumbsUpVoteButton"], button[data-testid="thumbsDownVoteButton"]');
    if (thumbBtn) {
        const wrap = thumbBtn.closest('div[dir="ltr"]') || thumbBtn.parentElement;
        if (isBarSized(wrap)) markNative(wrap);
    }
    // 静态的「翻译自 xx」栏 (带 Grok 图标，无按钮)：仅在对应的正文已接管挂载了卡片时才隐藏；未接管时保留原生提示！
    for (const bar of article.querySelectorAll('div[dir="ltr"]')) {
        if (isNativeHeaderBar(bar)) {
            const textEl = findTextElForBar(bar, article);
            if (textEl && (textEl.dataset.xtStatus === 'translated' || boxOf(textEl))) {
                markNative(bar);
            } else {
                unmarkNative(bar);
            }
        }
    }
}

// 标记并隐藏当前这一段正文对应的官方「显示翻译」按钮 (接管开启时)
export function hideNativeButtonFor(el) {
    if (!config.takeoverNative) return;
    const btn = findNativeTranslateButton(el);
    if (btn) {
        const bar = btn.closest('div[dir="ltr"]');
        markNative(isBarSized(bar) ? bar : btn);
    }
    hideNativeTranslateBar(el.closest('article'));
}

// 点击官方「显示翻译」按钮时，定位该按钮所属的那一段正文 (主推文或引用推文)
export function textElForButton(btn) {
    const article = btn.closest('article');
    if (!article) return null;
    const box = btn.parentElement ? btn.parentElement.closest('[role="link"]') : null;
    const inBox = box && box !== article && article.contains(box);
    const scope = inBox ? box : article;
    return Array.from(scope.querySelectorAll(TEXT_SEL)).find((n) => inBox || !inQuoteBox(n, article)) || null;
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

export function getBioElements() {
    // 用户列表 (粉丝 / 关注 / 搜索) 里的简介数量很多，只在悬停时翻译，不参与批量扫描
    const list = Array.from(document.querySelectorAll(BIO_SEL)).filter((b) => !b.closest(CELL_SEL));
    document.querySelectorAll(HOVER_SEL).forEach((card) => {
        if (card.querySelector('.xt-box') || card.querySelector(BIO_SEL)) return;
        const found = findHoverBioHeuristic(card);
        if (found && !list.includes(found)) list.push(found);
    });
    return list;
}
