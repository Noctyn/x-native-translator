import {
    AUTO_SCOPE_OPTIONS,
    CACHE_KEY,
    DEFAULTS,
    LANG_OPTIONS,
    MODE_OPTIONS,
    MOTION_LABELS,
    MOTION_LEVELS,
    MOTION_OPTIONS,
    STYLE_OPTIONS,
    TRIGGER_OPTIONS,
    VERSION,
} from './constants.js';
import { config, saveConfig, writeStore } from './config.js';
import { h, icon, stopEvt } from './dom.js';
import { motionOn, refreshTheme, syncRootAttrs } from './theme.js';
import { showToast } from './toast.js';
import { cache, clearCaches, persistCacheSoon } from './cache.js';
import { makeResult } from './api.js';
import { boxTextMap, renderResult, syncActiveBoxesMode } from './render.js';
import {
    clearAllTranslations,
    retranslateAll,
    scanBioElements,
    setAuto,
    startAuto,
    stopAuto,
    translateVisibleNow,
} from './queue.js';
import { takeoverAll } from './takeover.js';

/* =====================================================================
 * 11. X 原生弹窗风格设置面板 (分页标签 + 实时预览 + 选项联动)
 * ===================================================================== */
let panel = null;
let lastTab = 0;

export const getPanel = () => panel;

export function buildSeg(items, current, onPick) {
    const idx = Math.max(0, items.findIndex(([v]) => v === current));
    const thumb = h('span', { class: 'xt-seg-thumb', 'aria-hidden': 'true' });
    const seg = h('div', { class: 'xt-seg', role: 'group' });
    seg.style.setProperty('--n', items.length);
    seg.style.setProperty('--i', idx);
    const btns = items.map(([value, label], i) => h('button', {
        type: 'button',
        'data-value': value,
        'aria-pressed': String(value === current),
        onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            seg.style.setProperty('--i', i);
            btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
            onPick(value);
        },
    }, label));
    seg.sync = (val) => {
        const ni = Math.max(0, items.findIndex(([v]) => v === val));
        seg.style.setProperty('--i', ni);
        btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === val)));
    };
    seg.append(thumb, ...btns);
    return seg;
}

export function buildSwitch(label, get, set) {
    const sw = h('button', {
        class: 'xt-switch', type: 'button', role: 'switch',
        'aria-checked': String(!!get()), 'aria-label': label,
    });
    sw.addEventListener('click', () => {
        set(!get());
        sw.setAttribute('aria-checked', String(!!get()));
    });
    sw.sync = () => sw.setAttribute('aria-checked', String(!!get()));
    return sw;
}

function buildPreview() {
    const orig = h('div', { class: 'xt-preview-orig', lang: 'ja' }, '今日はいい天気ですね。ホバーするだけで翻訳が表示されます。');
    const box = h('div', { class: 'xt-box' });
    boxTextMap.set(box, orig);
    renderResult(box, orig, makeResult('今天天气真好呢。只需悬停，译文即刻呈现。', 'zh', 'Grok', {
        sourceLanguage: 'ja',
        localizedSourceLanguage: '日语',
    }), () => { /* 预览无需重试 */ }, { preview: true });
    return h('div', { class: 'xt-preview' },
        h('div', { class: 'xt-preview-label' }, '实时预览'),
        orig,
        box);
}

export function closeSettings() {
    if (!panel) return;
    const { overlay, prevFocus } = panel;
    panel = null;
    overlay.classList.add('xt-closing');
    setTimeout(() => overlay.remove(), motionOn() ? 190 : 0);
    try { prevFocus?.focus?.({ preventScroll: true }); } catch (_) { /* ignore */ }
}

export function resetSettings() {
    const prevLang = config.targetLang;
    Object.assign(config, DEFAULTS);
    saveConfig();
    syncRootAttrs();
    if (config.autoTranslate) startAuto(); else stopAuto();
    syncActiveBoxesMode('all');
    if (config.takeoverNative) takeoverAll();
    if (config.targetLang !== prevLang) retranslateAll();
}

// 菜单 / 脚本入口：按「无动画 → 中等 → 全动画」循环切换
export function cycleMotion() {
    const i = MOTION_LEVELS.indexOf(config.motion);
    config.motion = MOTION_LEVELS[(i + 1) % MOTION_LEVELS.length];
    saveConfig();
    syncRootAttrs();
    panel?.syncAll?.();
    showToast(`动效：${MOTION_LABELS[config.motion]}`, config.motion === 'off' ? 'off' : 'ok');
}

export function openSettings() {
    if (panel) { closeSettings(); return; }
    refreshTheme();
    const prevFocus = document.activeElement;

    const rows = {}; // 需要联动禁用的行
    const row = (title, desc, control, key) => {
        const r = h('div', { class: 'xt-row' },
            h('div', { class: 'xt-row-info' },
                h('div', { class: 'xt-row-title' }, title),
                h('div', { class: 'xt-row-desc' }, desc)),
            control);
        if (key) rows[key] = r;
        return r;
    };
    const sec = (text) => h('div', { class: 'xt-sec' }, text);
    const divider = () => h('div', { class: 'xt-divider' });
    const kbd = (...keys) => h('span', null, keys.map((k) => h('kbd', { class: 'xt-kbd' }, k)));

    // 选项之间的依赖：上游关闭 / 不适用时，下游自动置灰并退出 Tab 序列
    let autoSwitch = null;
    const syncDeps = () => {
        const dis = (k, v) => {
            const r = rows[k];
            if (!r) return;
            r.dataset.disabled = String(!!v);
            r.inert = !!v;
        };
        dis('scope', !config.autoTranslate);
        dis('delay', config.triggerKey !== 'none');
        dis('prefer', config.takeoverNative);
        dis('bioMode', !config.translateProfileBio);
        dis('hoverMode', !config.translateHoverCard);
        autoSwitch?.setAttribute('aria-checked', String(config.autoTranslate));
    };

    const switches = [];
    const sw = (key, label, after) => {
        const el = buildSwitch(label, () => config[key], (v) => {
            config[key] = v;
            saveConfig();
            after?.(v);
            syncDeps();
        });
        switches.push(el);
        return el;
    };
    const makeSelect = (options, current, label, onChange) => {
        const sel = h('select', { class: 'xt-select', 'aria-label': label },
            options.map(([v, text]) => h('option', { value: v }, text)));
        sel.value = current;
        sel.addEventListener('change', () => onChange(sel.value));
        sel.sync = (v) => { sel.value = v; };
        return sel;
    };

    /* —— 外观页控件 —— */
    const styleSeg = buildSeg(STYLE_OPTIONS, config.style, (v) => {
        config.style = v;
        saveConfig();
        syncRootAttrs();
    });
    const modeSegs = [];
    const modeSeg = (key, slot) => {
        const seg = buildSeg(MODE_OPTIONS, config[key], (v) => {
            config[key] = v;
            saveConfig();
            syncActiveBoxesMode(slot);
        });
        modeSegs.push([seg, key]);
        return seg;
    };
    const motionSeg = buildSeg(MOTION_OPTIONS, config.motion, (v) => {
        config.motion = v;
        saveConfig();
        syncRootAttrs();
    });

    /* —— 触发页控件 —— */
    const langSelect = makeSelect(LANG_OPTIONS, config.targetLang, '目标语言', (v) => {
        if (v === config.targetLang) return;
        config.targetLang = v;
        saveConfig();
        retranslateAll();
    });
    const trigSelect = makeSelect(TRIGGER_OPTIONS, config.triggerKey, '触发方式', (v) => {
        config.triggerKey = v;
        saveConfig();
        syncDeps();
    });
    const rangeLabel = () => (config.delay === 0 ? '立即' : `${config.delay}ms`);
    const rangeVal = h('span', { class: 'xt-range-val' }, rangeLabel());
    const range = h('input', {
        class: 'xt-range', type: 'range', min: 0, max: 1000, step: 50,
        value: config.delay, 'aria-label': '悬停延迟',
    });
    range.addEventListener('input', () => {
        config.delay = Number(range.value);
        rangeVal.textContent = rangeLabel();
    });
    range.addEventListener('change', saveConfig);
    const syncRange = () => {
        range.value = config.delay;
        rangeVal.textContent = rangeLabel();
    };

    autoSwitch = buildSwitch('自动翻译', () => config.autoTranslate, (v) => {
        setAuto(v, { toast: false });
        syncDeps();
    });
    const scopeSelect = makeSelect(AUTO_SCOPE_OPTIONS, config.autoScope, '自动翻译范围', (v) => {
        config.autoScope = v;
        saveConfig();
    });

    /* —— 三个分页 —— */
    const pLook = [
        buildPreview(),
        sec('外观'),
        row('译文容器外观', '实时切换译文区域的视觉区分层级', styleSeg),
        row('紧凑顶栏', '默认淡化来源并隐藏视图切换按钮，鼠标悬停译文卡片时浮现（开启自动翻译时更清爽）',
            sw('compactHeader', '紧凑顶栏', () => syncRootAttrs())),
        row('界面动效', '无动画：关闭全部动画；中等：仅淡入 / 滑动等轻量过渡，省电流畅；全动画：弹性、流光、展开收起与背景模糊。系统开启「减少动态效果」时强制为无动画', motionSeg),
        divider(),
        sec('各位置默认显示方式'),
        row('推文帖子', '时间线与详情页帖子的默认呈现形态（卡片上的切换只影响该条）', modeSeg('mode', 'tweet')),
        row('主页资料简介', '个人资料主页 (Profile) 简介的呈现形态', modeSeg('bioMode', 'bio'), 'bioMode'),
        row('悬浮名片简介', '鼠标悬停头像/用户名弹出的名片简介呈现形态', modeSeg('hoverCardMode', 'hoverCard'), 'hoverMode'),
    ];

    const pTrigger = [
        sec('手动翻译'),
        row('目标语言', '自动跟随当前 X 界面语言或指定语种；更改后视野内的译文会立即重译', langSelect),
        row('触发方式', '直接悬停，或按下修饰键时触发（修饰键本身被按下的那一刻才算，Ctrl+C 之类的组合键不会误触）', trigSelect),
        row('悬停响应延迟', '仅「鼠标直接悬停」时生效；按住修饰键时立即翻译', h('div', { class: 'xt-range-wrap' }, range, rangeVal), 'delay'),
        divider(),
        sec('自动翻译'),
        row('自动翻译视野内的帖子', '滚动时，停留在视野内的外语帖子会自动翻译（限速并发，遇 429 自动暂停并稍后重试）', autoSwitch),
        row('自动翻译范围', '选择在哪些页面自动翻译', scopeSelect, 'scope'),
    ];

    const updateClearBtn = () => { clearBtn.textContent = `清除缓存 (${cache.size})`; };
    const clearBtn = h('button', { class: 'xt-pill-btn', type: 'button' }, `清除缓存 (${cache.size})`);
    clearBtn.addEventListener('click', () => {
        clearCaches();
        clearBtn.textContent = '已清除';
        setTimeout(updateClearBtn, 1300);
    });

    const pBehave = [
        sec('翻译行为'),
        row('统一接管官方原生翻译样式 (实验性)', '⚠️ 开启后将接管推特「显示翻译」按钮。由于推特引用帖单向翻译无还原按钮，且多帖撑开高度可能对时间线虚拟列表滚动的平滑度产生轻微干扰，默认推荐关闭。',
            sw('takeoverNative', '统一接管官方原生翻译样式', (v) => {
                syncRootAttrs();
                if (v) {
                    showToast('已开启原生接管：多帖尺寸变化可能对时间线滚动平滑度产生轻微干扰', 'warn');
                    takeoverAll();
                }
            })),
        row('优先使用 X 原生翻译按钮', '帖子自带「显示翻译」按钮时直接触发（接管开启时无效）', sw('preferNative', '优先使用 X 原生翻译按钮'), 'prefer'),
        row('跳过已是目标语言的帖子', '自动识别中日韩与目标语种，避免重复翻译', sw('skipSame', '跳过已是目标语言的帖子')),
        row('自动展开折叠长帖', '手动翻译前自动点击「显示更多」；详情页只展开主帖，自动翻译不会点击，避免页面跳动', sw('autoExpand', '自动展开折叠长帖')),
        divider(),
        sec('个人简介'),
        row('翻译个人主页简介', '进入他人主页资料页时自动调用 Grok AI 翻译 Bio',
            sw('translateProfileBio', '翻译个人主页简介', (v) => { if (v) scanBioElements(); }), 'bioToggle'),
        row('翻译悬浮名片简介', '鼠标悬停头像/用户名弹出名片时自动调用 Grok AI 翻译 Bio',
            sw('translateHoverCard', '翻译悬浮名片简介', (v) => { if (v) scanBioElements(); })),
        divider(),
        sec('缓存'),
        row('持久化译文缓存', '刷新页面后沿用已翻译内容，减少请求与限流（保留 3 天）',
            sw('persistCache', '持久化译文缓存', (v) => { if (v) persistCacheSoon(); else writeStore(CACHE_KEY, []); })),
        divider(),
        sec('快捷键'),
        h('div', { class: 'xt-keys' },
            h('div', null, h('span', null, '打开 / 关闭设置'), kbd('Alt', 'Shift', 'T')),
            h('div', null, h('span', null, '开关自动翻译'), kbd('Alt', 'Shift', 'A')),
            h('div', null, h('span', null, '翻译当前屏幕所有帖子'), kbd('Alt', 'Shift', 'G')),
            h('div', null, h('span', null, '强制翻译鼠标所在的帖子（忽略语种判断）'), kbd('Alt', 'Shift', 'F')),
            h('div', null, h('span', null, '还原本页全部译文'), kbd('Alt', 'Shift', 'R')),
            h('div', null, h('span', null, '循环切换动效档位'), kbd('Alt', 'Shift', 'M'))),
    ];

    const TABS = [['外观', pLook], ['触发', pTrigger], ['行为', pBehave]];
    const pages = TABS.map(([, items], i) => {
        const p = h('div', { class: 'xt-page', role: 'tabpanel', id: `xt-page-${i}`, 'aria-labelledby': `xt-tab-${i}` }, items);
        Array.from(p.children).forEach((c, j) => c.style.setProperty('--xt-d', j));
        return p;
    });
    const body = h('div', { class: 'xt-panel-body' }, pages);

    const tabInd = h('span', { class: 'xt-ptab-ind', 'aria-hidden': 'true' });
    const tabsEl = h('div', { class: 'xt-ptabs', role: 'tablist', 'aria-label': '设置分类' });
    tabsEl.style.setProperty('--n', TABS.length);
    const tabBtns = TABS.map(([label], i) => h('button', {
        class: 'xt-ptab', type: 'button', role: 'tab', id: `xt-tab-${i}`, 'aria-controls': `xt-page-${i}`,
        onClick: () => selectTab(i),
        onKeydown: (e) => {
            const key = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
            if (key === undefined) return;
            e.preventDefault();
            selectTab((key + TABS.length) % TABS.length, true);
        },
    }, label));
    tabsEl.append(tabInd, ...tabBtns);

    // 内容滚动后给标签栏加阴影
    body.addEventListener('scroll', () => tabsEl.classList.toggle('xt-scrolled', body.scrollTop > 4), { passive: true });

    function selectTab(i, focus = false) {
        lastTab = i;
        tabsEl.style.setProperty('--i', i);
        tabBtns.forEach((b, j) => {
            b.setAttribute('aria-selected', String(j === i));
            b.tabIndex = j === i ? 0 : -1;
        });
        pages.forEach((p, j) => { p.hidden = j !== i; });
        body.scrollTop = 0;
        tabsEl.classList.remove('xt-scrolled');
        updateClearBtn();
        if (focus) tabBtns[i].focus({ preventScroll: true });
    }

    const syncAll = () => {
        styleSeg.sync(config.style);
        motionSeg.sync(config.motion);
        modeSegs.forEach(([seg, key]) => seg.sync(config[key]));
        langSelect.sync(config.targetLang);
        trigSelect.sync(config.triggerKey);
        scopeSelect.sync(config.autoScope);
        syncRange();
        autoSwitch.sync();
        switches.forEach((s) => s.sync());
        updateClearBtn();
        syncDeps();
    };

    /* —— 底栏：清除缓存 / 重置设置 (二次确认) —— */
    const resetBtn = h('button', { class: 'xt-pill-btn', type: 'button', 'data-danger': 'true' }, '重置设置');
    let resetTimer = 0;
    resetBtn.addEventListener('click', () => {
        if (!resetTimer) {
            resetBtn.textContent = '再点一次确认重置';
            resetTimer = setTimeout(() => { resetTimer = 0; resetBtn.textContent = '重置设置'; }, 2500);
            return;
        }
        clearTimeout(resetTimer);
        resetTimer = 0;
        resetBtn.textContent = '重置设置';
        resetSettings();
        syncAll();
        showToast('已恢复默认设置');
    });

    const closeBtn = h('button', {
        class: 'xt-close-btn', type: 'button', title: '关闭', 'aria-label': '关闭', onClick: closeSettings,
    }, icon('close', 20));

    const overlay = h('div', { class: 'xt-overlay' },
        h('div', { class: 'xt-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'xt-panel-title' },
            h('div', { class: 'xt-panel-head' },
                closeBtn,
                h('div', { class: 'xt-panel-title', id: 'xt-panel-title' }, '翻译设置')),
            tabsEl,
            body,
            h('div', { class: 'xt-panel-foot' },
                h('span', { class: 'xt-foot-actions' }, clearBtn, resetBtn),
                h('span', null, `v${VERSION}`))));

    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeSettings(); });
    overlay.addEventListener('keydown', (e) => {
        // 放行 Alt+Shift 组合键给全局快捷键处理，其余按键不泄漏给 X 页面
        if (!(e.altKey && e.shiftKey)) e.stopPropagation();
        if (e.key === 'Escape') { closeSettings(); return; }
        if (e.key === 'Tab') {
            const f = Array.from(overlay.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled])'))
                .filter((n) => n.tabIndex >= 0 && n.getClientRects().length > 0 && !n.closest('[inert]'));
            if (!f.length) return;
            const first = f[0];
            const last = f[f.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    });
    overlay.addEventListener('click', stopEvt);

    syncDeps();
    selectTab(lastTab);
    document.body.appendChild(overlay);
    panel = { overlay, prevFocus, syncDeps, syncAll };
    closeBtn.focus({ preventScroll: true });
}

export function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    const reg = (name, fn) => { try { GM_registerMenuCommand(name, fn); } catch (_) { /* ignore */ } };
    reg('⚙️ 翻译设置', openSettings);
    reg('⚡ 开关自动翻译', () => setAuto(!config.autoTranslate));
    reg('🌐 翻译当前屏幕所有帖子', translateVisibleNow);
    reg('↩️ 还原本页全部译文', clearAllTranslations);
    reg('🎞️ 切换动效档位', cycleMotion);
    reg('🧹 清除译文缓存', () => { clearCaches(); showToast('译文缓存已清除'); });
}
