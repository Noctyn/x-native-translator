# x-native-translator

用于 X（原 Twitter）网页端的增强翻译用户脚本。直接复用当前登录会话调用网页端官方 Grok / 原生翻译接口，无需配置第三方 API Key 或自建代理。

[![GitHub Repo stars](https://img.shields.io/github/stars/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub repo size](https://img.shields.io/github/repo-size/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub last commit](https://img.shields.io/github/last-commit/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub license](https://img.shields.io/github/license/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator/blob/main/LICENSE) [![GitHub top language](https://img.shields.io/github/languages/top/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator)

---

## 功能特性

- **免配置调用**：直接复用 X 网页端登录态请求官方翻译接口，安装即用。
- **双模式触发**：
  - **悬停翻译**：鼠标悬停于推文触发，支持自定义触发延迟与 `Alt` / `Ctrl` / `Shift` 修饰键防误触。
  - **自动翻译**：滚动浏览时自动翻译可视区域内的推文，支持限制为仅在帖子详情页生效。
- **多视图与外观**：
  - 默认启用「双语对照」+「极简竖线」样式；点击译文区域可在「双语对照 / 仅译文 / 原文」三种视图间切换。
  - 提供三款内置外观：**极简竖线**（默认）、**轻盈卡片**、**色条引述**，并支持开启「紧凑顶栏」在未悬停时自动收起切换控件。
- **多场景覆盖**：
  - 支持主推文、引用推文及长推文（可在翻译前自动展开全文）。
  - 支持个人主页简介（Bio）与用户名悬浮卡片（HoverCard）翻译。
  - 可选接管网页端自带的「显示翻译」与官方自动翻译样式（默认关闭，开启后自动恢复引用帖原文并平滑接管）。
- **缓存与性能控制**：
  - 内置本地持久化译文缓存，刷新页面或重复浏览无需二次请求。
  - 提供「全动画（默认） / 中等 / 关闭」三档过渡动画设置，适配不同性能设备。

---

## 界面预览

|           极简竖线（默认）            |              轻盈卡片              |              色条引述               |
| :-----------------------------------: | :--------------------------------: | :---------------------------------: |
| ![极简竖线](assets/style-minimal.png) | ![轻盈卡片](assets/style-card.png) | ![色条引述](assets/style-quote.png) |

---

## 安装

请先在浏览器中安装用户脚本管理器：[Tampermonkey](https://www.tampermonkey.net/)（推荐）或 [Violentmonkey](https://violentmonkey.github.io/)。

随后通过以下任一渠道安装脚本：

- [Greasy Fork 安装地址](https://greasyfork.org/zh-CN/scripts/602228)（推荐）
- [GitHub Raw 直链安装](https://raw.githubusercontent.com/Noctyn/x-native-translator/main/x-native-translator.user.js)

---

## 配置说明

点击脚本管理器扩展菜单中的「X 翻译设置」，或使用快捷键 `Alt + Shift + T` 打开配置面板：

- **目标语言**：默认跟随 X 网页界面语言，支持手动锁定指定语种（简体中文、繁体中文、英语、日语等）。
- **触发条件**：配置悬停触发延迟、修饰键组合，以及自动翻译的作用范围（全局时间线 / 仅详情页）。
- **显示与性能**：调整默认视图模式、译文卡片外观风格、过渡动画档位及管理本地缓存。

### 关于「统一接管官方原生翻译样式」

该选项默认保持关闭，开启后可将 X 自带的「显示翻译」及官方自动翻译统一渲染为脚本样式卡片（支持极简竖线 / 轻盈卡片 / 色条引述）：

1. **引用帖外语原文无损恢复**：脚本在页面最早阶段旁路记录 GraphQL 推文原始文本（含 React Fiber 兜底），即便 X 对引用帖进行单向翻译且不提供还原按钮，接管后依然完整支持「译文 / 对照 / 原文」三态切换。
2. **虚拟列表顺滑防跳动**：仅在滚动停稳后按帧分批接管已进入视口内的推文（跳过视口上方及跨界帖子），避免批量重写 DOM 引发滚动弹跳。

---

## 开发与构建

源码按模块拆分为 ES Module 与独立样式文件放在 `src/` 下，通过 `esbuild` 打包为根目录的单文件用户脚本 `x-native-translator.user.js`（保持未压缩可读格式，兼容 Tampermonkey 与 Greasy Fork）：

```bash
npm install
npm run build   # 生成 x-native-translator.user.js
npm run watch   # 开发监听自动重新构建
npm test        # 运行核心模块与构建产物单元测试
npm run check   # 构建 + 语法检查 + 单元测试
```

---

## 许可证

[MIT](LICENSE)
