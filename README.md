# 摘意（Zhaiyi）— 网页摘要助手

摘意是一个 Chrome/Edge Manifest V3 扩展：在当前网页打开一个紧凑浮窗，自动抽取正文或视频字幕，生成结构化摘要，并支持围绕当前页面继续对话。

![摘意图标](public/icons/icon-128.png)

## 界面预览

<p align="center">
  <img src="assets/screenshots/panel-light.png" alt="浅色模式下的摘要浮窗" width="255" />
  <img src="assets/screenshots/panel-dark.png" alt="深色模式下的摘要浮窗" width="255" />
  <img src="assets/screenshots/settings-light.png" alt="浮窗内设置页与磨砂下拉菜单" width="255" />
</p>

## 功能亮点

- **单开关浮窗**：点击扩展图标或按 `Ctrl+Shift+Y`（macOS：`Command+Shift+Y`）切换打开或关闭浮窗，支持打开时自动生成摘要。
- **独立正文抽取与 AI 去噪**：普通网页通过 Defuddle + Readability 独立按需引擎抽取正文，结合 AI 按块过滤页面噪声与重复内容，不阻塞主界面加载。
- **截图文字识别（OCR）**：DeepSeek 网页端支持自动识别网页正文图片中的文字内容，适合总结论坛长图与截图帖。
- **视频字幕提取与翻译**：YouTube / Bilibili 优先读取字幕，字幕缺失时回退到正文，支持双语字幕翻译与时间点定位；抖音使用可见字幕与页面文本模式。
- **灵活模型接入**：支持自定义 OpenAI-compatible 服务商（填写服务地址与 API Key 后可刷新模型列表），以及复用浏览器已登录会话的 DeepSeek 网页端，支持思考开关与多档摘要详细程度（完整 / 标准 / 精简 / 极简）。
- **双主题液态玻璃界面**：支持自动 / 浅色 / 深色主题，内置双主题液态玻璃控件、统一圆角磨砂下拉菜单、Kubai 动态图标、原文一键跳转、完整正文查看与本地记录保留。

## 支持站点

普通网页、Linux Do（Discourse）、Reddit、X（Twitter）、YouTube、Bilibili、抖音、Google Docs 等。其他站点走通用正文抽取。

## 直接下载

如果不想本地构建，可以在 [Releases](https://github.com/Jiangshishou/zhaiyi-web-summary-assistant/releases/latest) 下载 `zhaiyi-web-summary-assistant-v1.1.zip`，解压后在 `chrome://extensions` 里选择「加载已解压的扩展程序」，指向解压后的目录。Chrome 不支持直接双击安装未上架的 `.crx`，所以这里提供的是 zip 包。

## 安装（从源码构建）

需要 Node.js 20.19+ 或 22.12+。

```bash
npm install
npm run build
```

构建产物在 `dist/`。

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本项目的 `dist/` 目录。
4. 打开任意网页，点击扩展图标或按 `Ctrl+Shift+Y`。

## 配置

- **自定义服务商**：在浮窗设置里填写服务地址、API Key，刷新模型列表并选择默认模型。
- **DeepSeek 网页端**：先在浏览器登录 `chat.deepseek.com`，扩展会复用该会话。
- **快捷键**：默认 `Ctrl+Shift+Y`，可在 `chrome://extensions/shortcuts`（Edge 为 `edge://extensions/shortcuts`）中自定义。
- API Key 只保存在浏览器本地 `chrome.storage`，不会写入仓库。

## 隐私

- 本扩展没有自有服务器，不收集、不上传使用统计。
- 摘要请求会直接发送到你在设置中选择的模型服务商；发送内容是当前页面的正文、图片（启用识别时）或视频字幕。
- API Key、模型配置和页面保留内容只保存在本地浏览器存储中。
- 扩展申请 `<all_urls>` 权限是为了在任意网页上读取正文；是否读取由你点击扩展或快捷键触发。

## 开发

```bash
npm install
npm run typecheck
npm run lint
npm run build
```

## 引用的开源项目与致谢

本项目使用了以下开源项目或设计参考，特此说明并致谢：

| 项目 | 许可协议 | 用途说明 |
| --- | --- | --- |
| [kepano/defuddle](https://github.com/kepano/defuddle) | MIT | 独立按需网页正文与元数据抽取主引擎 |
| [mozilla/readability](https://github.com/mozilla/readability) | Apache-2.0 | 网页正文抽取与回退引擎 |
| [mixmark-io/turndown](https://github.com/mixmark-io/turndown) | MIT | 将抽取后的 HTML 正文转换为结构化 Markdown |
| [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) | MIT | WebGL2 共享上下文液态玻璃渲染核心与控件物理模型（上游源码与 [MIT 协议](src/liquid-glass/upstream/LICENSE) 保留于 `src/liquid-glass/upstream/`） |
| [Kubai Icons](https://icons.kubai.design/)（`kubai-icons`） | MIT | 内联线性 SVG 图标集与悬停动效定义 |
| [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) | — | 摘要详细程度四档按「取舍原则」定义语义的设计参考 |

构建工具链基于 [Vite](https://github.com/vitejs/vite)（MIT）、[esbuild](https://github.com/evanw/esbuild)（MIT）与 [TypeScript](https://github.com/microsoft/TypeScript)（Apache-2.0）。

同时感谢 [Linux Do 论坛](https://linux.do) 的讨论与反馈。

## License

[MIT](LICENSE)
