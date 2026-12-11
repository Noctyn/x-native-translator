# x-native-translator

用于 X（原 Twitter）网页端的增强翻译用户脚本。直接复用当前登录会话调用网页端官方 Grok / 原生翻译接口，无需配置第三方 API Key 或自建代理。

[![GitHub Repo stars](https://img.shields.io/github/stars/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub repo size](https://img.shields.io/github/repo-size/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub last commit](https://img.shields.io/github/last-commit/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator) [![GitHub license](https://img.shields.io/github/license/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator/blob/main/LICENSE) [![GitHub top language](https://img.shields.io/github/languages/top/Noctyn/x-native-translator?style=flat-square)](https://github.com/Noctyn/x-native-translator)

---

## 功能特性

- **免配置调用**：直接复用 X 网页端登录态请求官方 Grok / Strato 翻译接口，安装即用。
- **双模式触发**：
  - **悬停翻译**：鼠标悬停于推文触发，支持自定义触发延迟与 `Alt` / `Ctrl` / `Shift` 修饰键防误触。
  - **自动翻译**：滚动浏览时自动翻译停留在视野内的外语推文，支持限制为仅在帖子详情页生效。
- **多视图与外观**：
  - 默认启用「双语对照」+「极简竖线」样式；通过卡片顶栏的「译文 / 对照 / 原文」分段控件随时切换单条视图，并支持为推文、主页简介、悬浮名片分别设定默认视图。
  - 提供三款内置外观：**极简竖线**（默认）、**轻盈卡片**、**色条引述**，各外观均配备专属加载动画，并支持开启「紧凑顶栏」在未悬停时自动收起切换控件。
  - 自动适配 X 的浅色 / 暗蓝 / 纯黑三套主题与 6 种强调色（含高亮度强调色自动对比度校正）。
  - 译文卡片悬停提供快捷工具栏：一键复制译文（`Shift + 点击` 连同原文一并复制）、重新翻译、快捷打开设置。
- **多场景覆盖**：
  - 支持主推文、引用推文及长推文（手动翻译前可自动展开全文；时间线折叠长帖自动截断长译文）。
  - 支持个人主页简介（Bio）与用户名悬浮卡片（HoverCard）自动翻译。
  - 可选接管网页端自带的「显示翻译」与官方自动翻译样式（默认关闭，开启后自动恢复引用帖原文并平滑接管）。
- **缓存与性能控制**：
  - 内置最多 1000 条、有效期 3 天的本地持久化 LRU 译文缓存，支持多标签页配置实时同步；触发 429 限流时自动指数退避暂停并重试。
  - 提供「全动画（默认） / 中等 / 无动画」三档合成层过渡动画，并自动遵循系统的「减少动态效果」设置。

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

## 配置与快捷键

点击脚本管理器扩展菜单中的「⚙️ 翻译设置」，或使用快捷键 `Alt + Shift + T` 打开配置面板（支持多标签页实时同步）：

- **外观**：实时预览译文效果，切换容器外观、紧凑顶栏、动效档位，以及推文 / 主页简介 / 悬浮名片的默认显示方式。
- **触发**：配置目标语言（跟随 X 界面语言或手动锁定指定语种）、悬停修饰键与响应延迟、自动翻译开关与生效范围。
- **行为**：管理官方原生翻译接管、优先原生按钮、跳过同语种、长帖自动展开、个人简介翻译及本地持久化缓存。

| 快捷键 | 功能 |
| :--- | :--- |
| `Alt + Shift + T` | 打开 / 关闭设置面板 |
| `Alt + Shift + A` | 开关自动翻译 |
| `Alt + Shift + G` | 翻译当前屏幕内所有帖子 |
| `Alt + Shift + F` | 强制翻译鼠标所在帖子（忽略语种跳过判定） |
| `Alt + Shift + R` | 还原本页全部译文 |
| `Alt + Shift + M` | 循环切换动效档位 |

### 关于「统一接管官方原生翻译样式」

该选项默认保持关闭，开启后可将 X 自带的「显示翻译」及官方自动翻译统一渲染为脚本样式卡片（支持极简竖线 / 轻盈卡片 / 色条引述）：

1. **引用帖外语原文无损恢复**：脚本在页面最早阶段（`document-start`）通过 `unsafeWindow` 只读旁路记录 X 自身的 GraphQL 推文原始文本（含 React Fiber 兜底），即便 X 对引用帖进行单向翻译且不提供还原按钮，接管后依然完整支持「译文 / 对照 / 原文」三态切换与双语复制。
2. **虚拟列表顺滑防跳动**：仅在滚动停稳后按帧分批接管已进入视口内的推文（跳过视口上方及顶部跨界帖子），避免批量重写 DOM 引发滚动弹跳。

---

## 开发与构建

源码按模块拆分为 ES Module 与独立样式文件放在 `src/` 下，通过 `esbuild` 打包为根目录的单文件用户脚本 `x-native-translator.user.js`（保持未压缩可读格式，兼容 Tampermonkey 与 Greasy Fork）：

```text
src/
  meta.txt           # UserScript 元数据头（版本号从 package.json 同步）
  constants.js       # 选择器、默认配置与选项表
  config.js          # 配置读写与旧版兼容校验
  dom.js             # Trusted Types 安全 DOM/SVG 工具与 Cookie 读取
  theme.js           # 主题、强调色与亮度对比度计算
  origStore.js       # GraphQL 旁路原文缓存与 React Fiber 兜底
  cache.js           # 持久化 LRU 缓存与并发去重
  api.js             # Grok / Strato 翻译与 GraphQL 用户 ID 发现
  tweet.js           # 推文定位、语种判定与原生栏位识别
  render.js          # 译文卡片渲染、原文镜像、合成层动效与批量折叠
  queue.js           # 翻译管线、自动翻译队列与 429 退避
  takeover.js        # 官方原生翻译接管与滚动停稳分帧调度
  panel.js           # 设置弹窗与扩展菜单命令
  index.js           # 事件监听、MutationObserver 与启动入口
  styles/            # box.css / loading.css / panel.css / motion.css
scripts/build.mjs    # esbuild 打包脚本
tests/core.test.mjs  # Node 内置单元测试与产物冒烟测试
```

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
