import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { DEFAULTS } from '../src/constants.js';
import { sanitize } from '../src/config.js';
import { clearCookieCache, getCookie, icon } from '../src/dom.js';
import { computeAccentContrast } from '../src/theme.js';
import {
    cleanText,
    closestTweetText,
    findTweetId,
    getTweetContext,
    isAlreadyTarget,
    isTextChinese,
    outerArticleOf,
    queryTweetTexts,
    scriptMatchesTarget,
} from '../src/tweet.js';
import { cache, cacheSet, clearCaches, isCacheDirty, packCacheVal, unpackCacheVal, validCacheItem } from '../src/cache.js';
import { getRateLimitStreak, recordRateLimitHit, resetRateLimitStreak } from '../src/api.js';
import {
    clearOrigStore,
    decodeHtmlEntities,
    extractDisplayText,
    getOriginalById,
    getQuotedOriginalByParentId,
    ingestGraphqlText,
} from '../src/origStore.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('sanitize handles defaults, legacy fields, ranges, and compactHeader', () => {
    const def = sanitize(null);
    assert.equal(def.style, DEFAULTS.style);
    assert.equal(def.mode, 'bilingual');
    assert.equal(def.compactHeader, false);

    const legacy = sanitize({
        translateBio: false,
        motion: true,
        delay: 9999,
        compactHeader: 1,
        style: 'invalid',
        mode: 'replace',
    });
    assert.equal(legacy.translateProfileBio, false);
    assert.equal(legacy.translateHoverCard, false);
    assert.equal(legacy.motion, 'full');
    assert.equal(legacy.delay, 1000);
    assert.equal(legacy.compactHeader, true);
    assert.equal(legacy.style, DEFAULTS.style);
    assert.equal(legacy.bioMode, 'replace');
    assert.equal(legacy.hoverCardMode, 'replace');

    assert.equal(sanitize({ motion: false }).motion, 'off');
    assert.equal(sanitize({ delay: -50 }).delay, 0);
});

test('getCookie ignores malformed percent-encoding and preserves ct0/lang', () => {
    const prevDoc = globalThis.document;
    globalThis.document = { cookie: 'bad=%E0%A4%A; ct0=csrf_ok_123; lang=zh-cn' };
    clearCookieCache();
    try {
        assert.equal(getCookie('ct0'), 'csrf_ok_123');
        assert.equal(getCookie('lang'), 'zh-cn');
        assert.equal(getCookie('bad'), '%E0%A4%A');
        assert.equal(getCookie('missing'), '');
    } finally {
        clearCookieCache();
        globalThis.document = prevDoc;
    }
});

test('icon builds official 2026 Google Translate SVG with unique gradient IDs per instance', () => {
    const prevDoc = globalThis.document;
    const makeSvgEl = (tag) => {
        const attrs = new Map();
        const children = [];
        return {
            tag,
            attrs,
            children,
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => attrs.get(k) || null,
            appendChild: (c) => { children.push(c); return c; },
        };
    };
    globalThis.document = { createElementNS: (_ns, tag) => makeSvgEl(tag) };
    try {
        const g1 = icon('googleTranslate', 15);
        const g2 = icon('googleTranslate', 15);
        assert.equal(g1.tag, 'svg');
        assert.equal(g1.getAttribute('viewBox'), '0 0 64 64');
        assert.equal(g1.getAttribute('width'), '15');
        assert.equal(g1.getAttribute('fill'), 'none');
        assert.equal(g1.getAttribute('stroke'), null);

        const defs1 = g1.children.find((c) => c.tag === 'defs');
        const defs2 = g2.children.find((c) => c.tag === 'defs');
        assert.ok(defs1 && defs2);
        const ids1 = defs1.children.map((c) => c.getAttribute('id'));
        const ids2 = defs2.children.map((c) => c.getAttribute('id'));
        assert.equal(ids1.length, 3);
        assert.equal(ids1.every((id) => id && !ids2.includes(id)), true);

        const urlRefs1 = g1.children
            .map((c) => c.getAttribute('fill'))
            .filter((f) => f && f.startsWith('url(#'))
            .map((f) => f.slice(5, -1));
        assert.deepEqual(urlRefs1.sort(), [...ids1].sort());

        const grok = icon('grok', 13);
        assert.equal(grok.getAttribute('fill'), 'currentColor');
        assert.equal(grok.getAttribute('viewBox'), '0 0 33 32');

        const tr = icon('translate', 13);
        assert.equal(tr.getAttribute('stroke'), 'currentColor');
    } finally {
        globalThis.document = prevDoc;
    }
});

test('computeAccentContrast ensures readable foreground and light-theme ink', () => {
    const yellowLight = computeAccentContrast(255, 212, 0, 'light');
    assert.equal(yellowLight.rgb, '255, 212, 0');
    assert.equal(yellowLight.onAccent, '#0f1419');
    assert.notEqual(yellowLight.inkRgb, '255, 212, 0');

    const yellowDark = computeAccentContrast(255, 212, 0, 'dark');
    assert.equal(yellowDark.onAccent, '#0f1419');
    assert.equal(yellowDark.inkRgb, '255, 212, 0');

    const blueLight = computeAccentContrast(29, 155, 240, 'light');
    assert.equal(blueLight.onAccent, '#ffffff');
    assert.equal(blueLight.inkRgb, '29, 155, 240');
});

test('language detection handles cleanText, CJK/Hangul/Cyrillic, and lang hints', () => {
    assert.equal(cleanText('Hello @elonmusk https://t.co/abc'), 'Hello');
    assert.equal(cleanText('Hello @elonmusk https://t.co/abc world'), 'Hello   world');
    assert.equal(isTextChinese('这是一条中文测试推文'), true);
    assert.equal(isTextChinese('これは日本語のテストです'), false);
    assert.equal(scriptMatchesTarget('これは日本語です', 'ja'), true);
    assert.equal(scriptMatchesTarget('안녕하세요 테스트입니다', 'ko'), true);
    assert.equal(scriptMatchesTarget('Привет мир тест', 'ru'), true);

    const mockEl = (lang) => ({ getAttribute: () => lang });
    assert.equal(isAlreadyTarget(mockEl('zh'), '你好世界', 'zh'), true);
    assert.equal(isAlreadyTarget(mockEl('en'), 'Hello world', 'zh'), false);
    assert.equal(isAlreadyTarget(mockEl('und'), '这是中文内容', 'zh'), true);
});

test('cache packing, unpacking, TTL validation, and dirty tracking work', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    clearCaches();
    assert.equal(isCacheDirty(), false);

    const sample = {
        translation: '你好',
        sourceLanguage: 'en',
        provider: 'Grok',
        destinationLanguage: 'zh',
        localizedSourceLanguage: '英语',
        t: Date.now(),
    };
    const packed = packCacheVal(sample);
    assert.equal(Array.isArray(packed), true);
    const unpacked = unpackCacheVal(packed);
    assert.equal(unpacked.translation, '你好');
    assert.equal(unpacked.sourceLanguage, 'en');
    assert.equal(unpacked.localizedSourceLanguage, '英语');

    assert.equal(validCacheItem(['t|1|zh', packed], Date.now()), true);
    assert.equal(validCacheItem(['t|1|zh', ['old', '', '', 1000, '', '']], Date.now()), false);

    cacheSet('t|1|zh', { translation: '你好', provider: 'Grok' });
    assert.equal(isCacheDirty(), true);
    assert.equal(cache.size, 1);

    clearCaches();
    assert.equal(isCacheDirty(), false);
    assert.equal(cache.size, 0);
});

test('rate limit streak increments and resets cleanly', () => {
    resetRateLimitStreak();
    assert.equal(getRateLimitStreak(), 0);
    assert.equal(recordRateLimitHit(), 1);
    assert.equal(recordRateLimitHit(), 2);
    resetRateLimitStreak();
    assert.equal(getRateLimitStreak(), 0);
});

test('origStore decodes entities, slices display_text_range, and recovers quoted tweets from GraphQL', () => {
    clearOrigStore();
    assert.equal(decodeHtmlEntities('A &amp; B &lt;tag&gt; &quot;hi&quot; &#39;ok&#x27;'), 'A & B <tag> "hi" \'ok\'');

    // Surrogate pair emoji + display_text_range
    const emojiTweet = {
        rest_id: '100',
        legacy: {
            full_text: '@user 🚀Hello world &amp; friends https://t.co/xyz',
            display_text_range: [6, 33],
            lang: 'en',
        },
    };
    assert.equal(extractDisplayText(emojiTweet), '🚀Hello world & friends');

    // note_tweet overrides truncated legacy full_text
    const noteTweet = {
        rest_id: '101',
        note_tweet: { note_tweet_results: { result: { text: 'Full long note text &amp; more' } } },
        legacy: { full_text: 'Truncated...', lang: 'en' },
    };
    assert.equal(extractDisplayText(noteTweet), 'Full long note text & more');

    // Mock HomeTimeline GraphQL payload with TweetWithVisibilityResults quoted tweet
    const timelineJson = JSON.stringify({
        data: {
            home: {
                home_timeline_urt: {
                    instructions: [{
                        entries: [{
                            content: {
                                itemContent: {
                                    tweet_results: {
                                        result: {
                                            rest_id: '2001',
                                            legacy: { full_text: 'Main tweet text', lang: 'en' },
                                            quoted_status_result: {
                                                result: {
                                                    __typename: 'TweetWithVisibilityResults',
                                                    tweet: {
                                                        rest_id: '3001',
                                                        legacy: {
                                                            full_text: 'Quoted foreign text &amp; link https://t.co/abc',
                                                            display_text_range: [0, 30],
                                                            lang: 'en',
                                                        },
                                                    },
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        }],
                    }],
                },
            },
        },
    });

    const n = ingestGraphqlText(timelineJson);
    assert.equal(n, 2);
    assert.equal(getOriginalById('2001')?.text, 'Main tweet text');
    assert.equal(getOriginalById('3001')?.text, 'Quoted foreign text & link');
    assert.equal(getQuotedOriginalByParentId('2001')?.text, 'Quoted foreign text & link');
    assert.equal(getQuotedOriginalByParentId('2001')?.lang, 'en');

    // New 2026 X Relay GraphQL schema (details.full_text + quoted_tweet_results)
    const newRelayJson = JSON.stringify({
        data: {
            post: {
                rest_id: '5001',
                details: { full_text: 'New UI main post', lang: 'en' },
                quoted_tweet_results: {
                    result: {
                        rest_id: '5002',
                        details: { full_text: 'New UI quoted &amp; text', lang: 'ja' },
                    },
                },
            },
        },
    });
    assert.equal(ingestGraphqlText(newRelayJson), 2);
    assert.equal(getOriginalById('5001')?.text, 'New UI main post');
    assert.equal(getQuotedOriginalByParentId('5001')?.text, 'New UI quoted & text');
    assert.equal(getOriginalById('5002')?.lang, 'ja');

    clearOrigStore();
});

test('tweet helpers support 2026 new X UI without data-testid or <time>, nested quote articles, and composer exclusion', () => {
    const prevLoc = globalThis.location;
    globalThis.location = { pathname: '/main_user/status/1000000000000000001' };

    const makeNode = (tag, attrs = {}, children = []) => {
        const node = {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            attrs: { ...attrs },
            className: attrs.class || '',
            children: [],
            parentElement: null,
            getAttribute: (k) => (k === 'class' ? node.className : (node.attrs[k] ?? null)),
            hasAttribute: (k) => (k === 'class' ? !!node.className : Object.prototype.hasOwnProperty.call(node.attrs, k)),
            contains: (other) => {
                let c = other;
                while (c) {
                    if (c === node) return true;
                    c = c.parentElement;
                }
                return false;
            },
            matches: (sel) => {
                const matchSingle = (s) => {
                    s = s.trim();
                    if (s === 'article') return node.tagName === 'ARTICLE';
                    if (s === 'form') return node.tagName === 'FORM';
                    if (s === 'a') return node.tagName === 'A';
                    if (s === 'time') return node.tagName === 'TIME';
                    if (s === '[data-composer]') return node.hasAttribute('data-composer');
                    if (s === '[role="link"]') return node.getAttribute('role') === 'link';
                    if (s === '[data-testid="tweetText"]') return node.getAttribute('data-testid') === 'tweetText';
                    if (s === '.xt-box') return node.className.split(/\s+/).includes('xt-box');
                    if (s === '.xt-orig-mirror') return node.className.split(/\s+/).includes('xt-orig-mirror');
                    if (s === '.xt-overlay') return node.className.split(/\s+/).includes('xt-overlay');
                    if (s === 'a[href*="/status/"]') return node.tagName === 'A' && (node.getAttribute('href') || '').includes('/status/');
                    if (s.includes('whitespace-pre-wrap')) {
                        const cls = node.className.split(/\s+/);
                        return node.tagName === 'DIV' &&
                            cls.includes('whitespace-pre-wrap') &&
                            !cls.includes('xt-orig-mirror') &&
                            node.getAttribute('dir') === 'auto' &&
                            node.hasAttribute('lang') &&
                            !!node.closest('article');
                    }
                    return false;
                };
                return sel.split(',').some(matchSingle);
            },
            closest: (sel) => {
                let c = node;
                while (c) {
                    if (c.matches(sel)) return c;
                    c = c.parentElement;
                }
                return null;
            },
            querySelectorAll: (sel) => {
                const out = [];
                const walk = (cur) => {
                    for (const ch of cur.children) {
                        if (ch.matches(sel)) out.push(ch);
                        walk(ch);
                    }
                };
                walk(node);
                return out;
            },
            querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
        };
        for (const ch of children) {
            ch.parentElement = node;
            node.children.push(ch);
        }
        return node;
    };

    try {
        // Detail page reply <article> with no data-testid, no <time>, nested quote <article>, and embedded reply <form><div data-composer="v1">
        const pastedBodyLink = makeNode('a', { href: '/someone/status/9999999999999999999' });
        const mainTextSpan = makeNode('span', {});
        const mainText = makeNode('div', {
            class: 'max-w-full text-lead whitespace-pre-wrap letterforms-chirp wrap-anywhere',
            dir: 'auto',
            lang: 'en',
        }, [mainTextSpan, pastedBodyLink]);

        const quoteText = makeNode('div', {
            class: 'max-w-full whitespace-pre-wrap wrap-anywhere',
            dir: 'auto',
            lang: 'ja',
        });
        const quotePermalink = makeNode('a', { href: '/quoted_user/status/3000000000000000003' });
        const quoteArticle = makeNode('article', {}, [quoteText, quotePermalink]);
        const quoteCard = makeNode('div', { role: 'link' }, [quoteArticle]);

        const replyPermalink = makeNode('a', { href: '/reply_user/status/2000000000000000002' });
        const composerFakeBody = makeNode('div', {
            class: 'whitespace-pre-wrap wrap-anywhere',
            dir: 'auto',
            lang: 'zh',
        });
        const composerLink = makeNode('a', { href: '/me/status/8888888888888888888' });
        const composer = makeNode('div', { 'data-composer': 'v1' }, [composerFakeBody, composerLink]);
        const form = makeNode('form', {}, [composer]);

        const replyArticle = makeNode('article', { class: 'flex flex-col gap-1' }, [
            mainText,
            quoteCard,
            replyPermalink,
            form,
        ]);

        // queryTweetTexts finds main & quote, excludes composerFakeBody
        assert.deepEqual(queryTweetTexts(replyArticle), [mainText, quoteText]);
        assert.equal(closestTweetText(mainTextSpan), mainText);
        assert.equal(closestTweetText(composerFakeBody), null);

        // outerArticleOf climbs out of nested quote <article>
        assert.equal(outerArticleOf(quoteText), replyArticle);

        // Context & IDs: reply gets 200...002 (NOT detail page 100...001, NOT pasted 999...999), quote gets 300...003
        const mainCtx = getTweetContext(mainText);
        assert.equal(mainCtx?.isQuote, false);
        assert.equal(findTweetId(mainText), '2000000000000000002');

        const quoteCtx = getTweetContext(quoteText);
        assert.equal(quoteCtx?.isQuote, true);
        assert.equal(quoteCtx?.box, quoteCard);
        assert.equal(findTweetId(quoteText), '3000000000000000003');
    } finally {
        globalThis.location = prevLoc;
    }
});

test('built userscript bundle has valid header, CSS braces, and passes VM smoke test', () => {
    const bundlePath = path.join(rootDir, 'x-native-translator.user.js');
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const code = fs.readFileSync(bundlePath, 'utf8');

    assert.equal(code.startsWith('// ==UserScript=='), true, 'Bundle must start with UserScript header');
    assert.match(code, new RegExp(`// @version\\s+${pkg.version.replace(/\./g, '\\.')}\\b`));
    assert.match(code, /\/\/ @grant\s+unsafeWindow\b/);

    // Verify VM execution with mocked DOM
    const mockStore = new Map();
    const rootDataset = {};
    const rootStyle = new Map();
    const docListeners = new Map();
    let injectedCss = '';
    const tabDiv = { tagName: 'DIV', isTab: true };

    function makeEl(tag) {
        const attrs = new Map();
        const listeners = new Map();
        const styleMap = new Map();
        const classes = new Set();
        const el = {
            tagName: tag.toUpperCase(),
            nodeType: 1,
            isConnected: true,
            dataset: {},
            children: [],
            style: {
                setProperty: (k, v) => styleMap.set(k, String(v)),
                getPropertyValue: (k) => styleMap.get(k) || '',
            },
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
                toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
            },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => attrs.get(k) ?? null,
            removeAttribute: (k) => attrs.delete(k),
            hasAttribute: (k) => attrs.has(k),
            addEventListener: (ev, fn) => {
                if (!listeners.has(ev)) listeners.set(ev, []);
                listeners.get(ev).push(fn);
            },
            append: (...items) => {
                for (const x of items) if (x && typeof x === 'object') { x.parentElement = el; el.children.push(x); }
            },
            appendChild: (x) => {
                if (x && typeof x === 'object') {
                    x.parentElement = el;
                    el.children.push(x);
                    if (x.id === 'x-native-translator-style') injectedCss = x.textContent;
                }
                return x;
            },
            replaceChildren: (...items) => { el.children = []; el.append(...items); },
            remove: () => { el.isConnected = false; },
            focus: () => {},
            closest: () => null,
            matches: (sel) => (sel === '.xt-preview-orig' ? el.className === 'xt-preview-orig' : false),
            querySelector: () => null,
            querySelectorAll: () => [],
            contains: () => false,
        };
        return el;
    }

    const mockDoc = {
        cookie: 'bad=%E0%A4%A; ct0=test_csrf_token_123; lang=zh-cn',
        documentElement: {
            lang: 'zh-CN',
            dataset: rootDataset,
            style: {
                getPropertyValue: (k) => rootStyle.get(k) || '',
                setProperty: (k, v) => rootStyle.set(k, v),
            },
            hasAttribute: () => false,
            setAttribute: () => {},
        },
        body: makeEl('body'),
        head: makeEl('head'),
        readyState: 'loading',
        activeElement: null,
        getElementById: () => null,
        createElement: makeEl,
        createElementNS: (_ns, tag) => makeEl(tag),
        querySelector: (sel) => (sel.includes('tablist') ? tabDiv : null),
        querySelectorAll: () => [],
        addEventListener: (ev, fn) => { docListeners.set(ev, fn); },
    };

    const sandbox = {
        document: mockDoc,
        window: { matchMedia: () => ({ matches: false }), addEventListener: () => {}, innerHeight: 900 },
        location: { origin: 'https://x.com', pathname: '/home' },
        navigator: { language: 'zh-CN' },
        getComputedStyle: (el) => (el?.isTab
            ? { backgroundColor: 'rgb(255, 212, 0)', color: 'rgb(255, 212, 0)' }
            : { backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(15, 20, 25)' }),
        requestAnimationFrame: () => 1,
        MutationObserver: class { observe() {} },
        GM_getValue: (k, f) => (mockStore.has(k) ? mockStore.get(k) : f),
        GM_setValue: (k, v) => mockStore.set(k, v),
        GM_registerMenuCommand: () => {},
        GM_addValueChangeListener: () => {},
        console, setTimeout, clearTimeout, Date, Math, Map, Set, WeakMap, Promise, Array, Object, Number, String, RegExp, Error, JSON, encodeURIComponent, decodeURIComponent, parseFloat, Intl,
    };
    sandbox.matchMedia = sandbox.window.matchMedia;
    vm.runInNewContext(code, sandbox);

    const initFn = docListeners.get('DOMContentLoaded');
    assert.equal(typeof initFn, 'function');
    initFn();

    // CSS brace balance & style-specific loading checks
    assert.equal(injectedCss.length > 1000, true);
    let depth = 0;
    for (const ch of injectedCss) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        assert.equal(depth >= 0, true);
    }
    assert.equal(depth, 0);
    assert.equal(injectedCss.includes('xt-card-sheen'), true);
    assert.equal(injectedCss.includes('xt-quote-bar'), true);
    assert.equal(injectedCss.includes('xt-minimal-bar'), true);
    assert.equal(injectedCss.includes('.xt-brand .xt-icon { flex: none; color: rgba(var(--xt-fg-rgb), .88); }'), true);
    assert.equal(injectedCss.includes('.xt-box[data-state="same"] .xt-brand .xt-icon { color: rgb(var(--xt-success-rgb)); }'), true);
    assert.equal(injectedCss.includes('article div[data-xt-view="translation"]'), true);

    assert.equal(rootDataset.xtTheme, 'light');
    assert.equal(rootDataset.xtCompact, 'off');
    assert.equal(rootStyle.get('--xt-accent-rgb'), '255, 212, 0');
    assert.equal(rootStyle.get('--xt-on-accent'), '#0f1419');

    mockDoc.hidden = true;
    mockStore.delete('xt_cache_v1');
    docListeners.get('visibilitychange')();
    assert.equal(mockStore.has('xt_cache_v1'), false);

    // Open settings + cycle motion in place
    docListeners.get('keydown')({ altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: 'KeyT', preventDefault: () => {} });
    assert.equal(mockDoc.body.children.some((c) => c.className === 'xt-overlay' && c.isConnected), true);
    docListeners.get('keydown')({ altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: 'KeyM', preventDefault: () => {} });
    assert.equal(rootDataset.xtMotion, 'off');
    assert.equal(mockDoc.body.children.some((c) => c.className === 'xt-overlay' && c.isConnected), true);
});
