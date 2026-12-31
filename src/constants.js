/* =====================================================================
 * 全局常量 / 选择器 / 默认配置
 * ===================================================================== */
export const VERSION = (typeof GM_info !== 'undefined' && GM_info?.script?.version)
    || (typeof __XT_VERSION__ !== 'undefined' ? __XT_VERSION__ : '3.5.0');

export const rootEl = typeof document !== 'undefined' ? document.documentElement : null;

// 同时兼容经典 UI ([data-testid="tweetText"]) 与 2026 XDS 新版 UI (无论原文带 lang 还是官方自动译文不带 lang)
export const TEXT_SEL = '[data-testid="tweetText"], article div.whitespace-pre-wrap[dir="auto"]:not(.xt-orig-mirror)';
export const BIO_SEL = '[data-testid="UserDescription"]';
export const NEW_BIO_SEL = 'main div.whitespace-pre-wrap.wrap-anywhere[dir="auto"]:not(.letterforms-chirp):not(.xt-orig-mirror)';
export const HOVER_SEL = ':is([data-testid="HoverCard"], [data-testid="hoverCardParent"], [data-base-ui-portal] [role="presentation"][data-side])';
export const CELL_SEL = '[data-testid="UserCell"]';
export const QUOTE_BOX_SEL = '[role="link"], .embedded-tweet';
export const OWN_SEL = '.xt-box, .xt-overlay, .xt-toast-host, .xt-expand-btn, .xt-orig-mirror';
// 排除回复编辑器 (新版详情页将 <form><div data-composer> 嵌在同一 <article> 内) 与脚本自身容器
export const COMPOSER_EXCL_SEL = 'form, [data-composer], .xt-box, .xt-orig-mirror, .xt-overlay';
export const EASE = 'cubic-bezier(.22, 1, .36, 1)';
export const CLAMP_HEIGHT = 220;

export const CFG_KEY = 'xt_config_v2'; // 沿用旧键名，升级后保留用户已有设置
export const CACHE_KEY = 'xt_cache_v1'; // 译文缓存 (可选持久化)
export const QID_KEY = 'xt_qid_v1';     // GraphQL 操作 ID 缓存

export const MODES = ['replace', 'bilingual', 'original'];
export const MODE_TO_VIEW = { replace: 'translation', bilingual: 'bilingual', original: 'original' };
export const VIEW_TO_MODE = { translation: 'replace', bilingual: 'bilingual', original: 'original' };
export const MOTION_LEVELS = ['off', 'medium', 'full'];

export const DEFAULTS = Object.freeze({
    style: 'minimal',              // 'quote' 色条引述 | 'card' 轻盈卡片 | 'minimal' 极简竖线
    mode: 'bilingual',             // 推文显示方式：'replace' 译文 | 'bilingual' 对照 | 'original' 原文
    bioMode: 'bilingual',          // 主页简介显示
    hoverCardMode: 'bilingual',    // 悬浮名片显示
    delay: 200,                    // 悬停触发延迟 (ms)
    targetLang: 'None',            // 'None' = 跟随 X 界面语言
    triggerKey: 'none',            // 'none' 直接悬停 | 'alt' | 'ctrl' | 'shift'
    skipSame: true,                // 跳过已是目标语言的推文
    preferNative: true,            // 优先触发推特自带的「显示翻译」按钮 (接管开启时无效)
    takeoverNative: false,         // 统一接管官方原生翻译样式 (实验性，默认关闭以保证极致顺滑)
    autoExpand: true,              // 手动翻译前自动展开长推文
    translateProfileBio: true,     // 自动翻译个人资料主页简介
    translateHoverCard: true,      // 自动翻译悬浮名片 (HoverCard) 弹窗
    autoTranslate: false,          // 自动翻译：滚动浏览时自动翻译视野内的帖子
    autoScope: 'all',              // 'all' 时间线与详情页 | 'detail' 仅帖子详情页
    persistCache: true,            // 持久化译文缓存，刷新页面后无需重新请求
    compactHeader: false,          // 紧凑顶栏：未悬停时淡化/收起顶栏控件，提升刷时间线沉浸感
    motion: 'full',                // 动效档位：'off' 无动画 | 'medium' 中等 | 'full' 全动画
});

export const BOOL_KEYS = [
    'skipSame', 'preferNative', 'takeoverNative', 'autoExpand', 'translateProfileBio',
    'translateHoverCard', 'autoTranslate', 'persistCache', 'compactHeader',
];

export const STYLE_OPTIONS = [
    ['quote', '色条引述'],
    ['card', '轻盈卡片'],
    ['minimal', '极简竖线'],
];
export const MODE_OPTIONS = [
    ['replace', '译文'],
    ['bilingual', '对照'],
    ['original', '原文'],
];
export const MOTION_OPTIONS = [
    ['off', '无动画'],
    ['medium', '中等'],
    ['full', '全动画'],
];
export const MOTION_LABELS = { off: '无动画', medium: '中等动画', full: '全动画' };
export const LANG_OPTIONS = [
    ['None', '跟随 X 界面语言'],
    ['zh', '简体中文'],
    ['zh-Hant', '繁體中文'],
    ['en', 'English'],
    ['ja', '日本語'],
    ['ko', '한국어'],
    ['es', 'Español'],
    ['fr', 'Français'],
    ['de', 'Deutsch'],
    ['ru', 'Русский'],
];
export const TRIGGER_OPTIONS = [
    ['none', '鼠标直接悬停'],
    ['alt', '按住 Alt + 悬停'],
    ['ctrl', '按住 Ctrl + 悬停'],
    ['shift', '按住 Shift + 悬停'],
];
export const AUTO_SCOPE_OPTIONS = [
    ['all', '时间线与详情页'],
    ['detail', '仅帖子详情页'],
];
