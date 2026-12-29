# HTML 转 Word（`.docx`）工具设计文档

- 日期：2026-12-29
- 项目：Toolmap（树园工具导航）
- 规模：新独立工具模块 + 共享 ZIP 模块抽离
- 状态：待确认

---

## 1. 意图与背景（Intent & Why）

在 Toolmap 中新增一个纯前端 **HTML 转 Word（`.docx`）** 工具，解决用户将网页正文（例如用户协议、服务条款、公告、说明文档、本地保存的 `.html` 文件）快速转为**保留原排版且可继续编辑的 Word 文档**的需求。

以真实样本 `https://logininterface.mail.10086.cn/agreement.html`（139 邮箱用户协议）为典型参考：
- 文档包含居中标题（样式定义在 `<style>` class 中）、分割线、大量正文段落、具有法务意义的整段加粗条款、超链接、用 `&nbsp;` 表达的段首缩进、`•` + 制表符样式的项目条目；
- 页面同时包含 `<script>`（运行时动态拉取最新版本替换正文）与 `display: none` 隐藏按钮（「查看历史版本」「返回」）以及 `href="javascript:;"` 伪链接。

因此工具不仅要能把 HTML 标签转成标准 `.docx`，还必须支持**从浏览器直接粘贴渲染后的富文本**，并能准确读取生效后的 CSS 样式、过滤隐藏与脚本节点。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **双主力输入**：
   - **直接粘贴网页内容（富文本粘贴，主力入口）**：用户在浏览器打开目标网页 `⌘A / Ctrl+A` 复制后直接粘贴进工具，读取剪贴板 `text/html`（自动获取页面动态渲染后的最新版本与真实样式）；
   - **上传 / 拖拽 `.html` / `.htm` 文件**：支持本地保存的网页文件，兼容 UTF-8 与 GBK/GB18030 编码；
   - 顺带提供「HTML 源码」标签页，便于查看、粘贴或微调原始 HTML 片段。
2. **标准、可编辑、高保真 `.docx` 输出**：
   - 生成符合 OOXML 规范的标准 `.docx`，在 Microsoft Word、WPS、Apple Pages、Google Docs 中均能正常打开和编辑；
   - 忠实保留标题层级（含大纲）、段落对齐/行距/缩进/间距、加粗/斜体/下划线/删除线/字号/文字颜色/高亮底纹、有序/无序列表、表格（含边框、底色、表头、`colspan`/`rowspan` 合并单元格）、分割线、引用块、代码块、真实超链接、内嵌 Base64 图片及内联 SVG（转 PNG）。
3. **透明的诊断反馈**：
   - 当输入中包含无法打包的外链图片、被自动过滤的隐藏元素或降级处理的无效链接/复杂样式时，在界面给出清晰、非侵入的提示，不静默丢内容。
4. **复用与扩展性**：
   - 抽离现有 `src/tools/image-compress/download.js` 中的纯 JS `buildZip` / `crc32` 到 `src/shared/zip.js`，供图片压缩与 HTML 转 Word 共享；
   - 转换核心拆为两层（`DOM + 计算样式 → 中间文档结构 IR`、`IR → 标准 .docx`），未来 `markdown-editor` 可直接复用「一键导出 `.docx`」。

### 非目标（Non-goals）
- **不支持「输入网址自动抓取网页」**：Toolmap 为纯静态站，浏览器受 CORS 与现有 CSP（`connect-src 'self'`）限制，且动态脚本渲染页面直接抓源码反而会拿到过期兜底内容。
- **不追求复杂 Web 视觉布局 1:1 像素复刻**：如 Flex/Grid 多栏仪表盘、圆角阴影、渐变背景、绝对定位、外部 Web 字体、动态 ECharts/Canvas 图表。
- **首版不做**：IndexedDB 本地转换历史、页眉页脚与页码、自动目录（TOC）、批注/脚注、多文件批量转换打包。

### 反目标（Anti-goals）
- **严禁生成 MHTML / `altChunk` 伪 `.doc` / `.docx`**（在 WPS、Mac Pages、Google Docs 和移动端 Word 中易报错或无法打开）。
- **严禁将用户输入 HTML 直接 `innerHTML` 挂载到主页面 DOM**（防 XSS 与全局 CSS / 深色模式污染）。
- **严禁受 Toolmap 深色模式影响导致导出的 Word 文字变成白色/浅色不可读**。
- **严禁引入外部 CDN 脚本或放宽现有 CSP 策略**。

---

## 3. 技术方案对比与选型（Approaches）

| 维度 | 方案 A：沙箱计算样式 + 轻量自研标准 OOXML 生成器（已选定） | 方案 B：沙箱计算样式 + `vendor/docx.min.js` 按需加载 |
| --- | --- | --- |
| 样式提取层 | 隔离无脚本沙箱 `iframe` + `getComputedStyle` | 完全相同（开源 `docx` 库本身不解析 HTML/CSS） |
| DOCX 打包层 | 复用项目纯 JS `buildZip`，手写标准 OOXML 序列化 | 引入 `dolanmiu/docx` 打包单文件放 `vendor/` 按需加载 |
| 体积与加载 | 零新增外部大依赖，全部代码在 `src/`，秒开且完全随 PWA 预缓存 | 新增约 300–450 KB `vendor` 文件，首次打开需额外下载 |
| 中文与 WPS 兼容 | 直接掌控 `w:rFonts(eastAsia/ascii)`、半磅字号、`&nbsp;` 缩进与表格边线，调教直接 | 需适配第三方库 API 封装习惯 |
| 长期扩展性 | 文档类特性覆盖完备；IR 分层使未来如需页眉页码/目录时可无痛替换打包层 | 复杂 Word 特性（页眉/目录/批注）有现成 API |

**选定结果**：用户确认采用 **方案 A**。核心理由是零外部大依赖、契合 Toolmap 纯静态轻量架构、中文 Word/WPS 排版掌控度高，且通过 IR 分层保留未来替换打包层的余地。

---

## 4. 约束与项目集成边界（Constraints）

1. **安全头与 CSP**：必须完全兼容 `vercel.json` 与 `_headers` 中的现有 CSP：
   `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'`。
2. **类型检查与构建**：
   - 通过 `npm run typecheck`（`jsconfig.json` 启用 `checkJs: true`、`noImplicitAny: true`、`strictNullChecks: true`）；
   - 通过 `npm run build`、`npm run verify:build`、`npm test`。
3. **工具注册规范（`src/tool-registry.js`）**：
   - `id`: `"html-to-docx"`
   - `mountId`: `"htmlToDocxTool"`
   - `buttonLabel`: `"HTML 转 Word"`
   - `title`: `"HTML 转 Word"`
   - `category`: `"文档与评审"`（`categoryKey`: `"doc-review"`）
   - `breadcrumb`: `"文档与评审 / HTML 转 Word"`
   - `importPath`: `"./tools/html-to-docx/index.js"`
   - `cssPath`: `"./tools/html-to-docx/html-to-docx.css"`
   - `exportName`: `"mountHtmlToDocxTool"`
   - 同时导出 `getHtmlToDocxTemplate` 与 `unmountHtmlToDocxTool`（别名 `unmount`），并在 `mount._cleanup` 释放沙箱/临时资源。
4. **主题与 UI 一致性**：
   - 工具外框、表单、按钮、提示条严格使用 `assets/app.css` 语义变量（`var(--card)`, `rgb(var(--ink) / ...)`, `var(--btn-radius)`, `var(--accent)` 等），支持浅色与深色模式，禁止硬编码 `Poppins`；
   - 仅右侧「Word 文档预览纸面」固定使用白底深字，以准确反映导出的 Word 纸面视觉。
5. **现有测试同步**：新增工具后，按既有断言规范更新 `tests/tool-registry.test.mjs`、`tests/app-smoke.test.mjs`、`tests/workbench-and-shell.test.mjs`、`tests/ui-consistency.test.mjs`。

---

## 5. 产品交互与界面设计（UX）

### 5.1 顶部区域（与现有工具统一）
- 面包屑：`文档与评审 / HTML 转 Word`
- 标题：`HTML 转 Word`
- 副标题说明 + `privacy-badge`（本地处理，内容不上传）+ `capability-strip`（`富文本粘贴` / `HTML 文件` / `标准 .docx`）。

### 5.2 主工作区（桌面端左右双栏，移动端/窄屏上下堆叠）

```text
+----------------------------------+------------------------------------------+
| 左栏：输入与导出设置              | 右栏：隔离预览与转换诊断                  |
|                                  |                                          |
| [粘贴网页 / 上传文件] [HTML 源码] | [诊断条：已跳过2个隐藏元素 · 0张外链图]    |
|                                  | +--------------------------------------+ |
| +------------------------------+ | |         139邮箱用户协议             | |
| |  点击此处，按 ⌘V / Ctrl+V     | | | ------------------------------------ | |
| |  直接粘贴浏览器复制的网页内容  | | | 欢迎申请使用中国移动139邮箱……        | |
| +------------------------------+ | |                                      | |
|  （粘贴后显示来源/段落摘要卡片）  | | | 1、版权归属                          | |
|                                  | | |     中移互联网有限公司拥有……        | |
| +------------------------------+ | |                                      | |
| |  拖拽 .html/.htm 或点击选择   | | |    （白底 A4 纸面 · 按 IR 实时预览） | |
| +------------------------------+ | +--------------------------------------+ |
|                                  |                                          |
| 导出设置：                        |                                          |
| 文件名 [139邮箱用户协议] .docx    |                                          |
| 页边距 [标准 2.54cm v]            |                                          |
| [ ] 规范中文排版（默认关，忠实原样）|                                          |
|                                  |                                          |
| [ 导出 Word (.docx) ]  [ 清空 ]   |                                          |
+----------------------------------+------------------------------------------+
```

### 5.3 输入行为细节
1. **富文本粘贴区（主力）**：
   - 监听 `paste` 事件，优先读取 `e.clipboardData.getData("text/html")`；
   - 若剪贴板无 `text/html`，则读 `text/plain`：若内容包含明显 HTML 标签结构（如 `<!doctype` / `<html` / `<p>` / `<div>` / `<h1` 等）按 HTML 源码解析；否则按纯文本换行分段包装为 `<p>`，并给出轻提示（「已按纯文本导入」）；
   - 粘贴完成后不把海量富文本留在可编辑框里引发卡顿，而是显示已载入状态卡（来源方式、检测标题、段落/表格/图片计数、重新粘贴提示），真实内容在右栏预览展示。
2. **文件上传 / 拖拽区**：
   - 接受 `.html` / `.htm`（`accept=".html,.htm,text/html"`）；
   - 文件大小上限 **10 MB**（粘贴 HTML 同样限制 10 MB），超限时弹出 Toast 阻止并提示；
   - 编码检测：先以 `new TextDecoder("utf-8", { fatal: true })` 解码；若抛错或 HTML `<meta>` 声明 `gbk`/`gb2312`/`gb18030` 且存在替换符，则回退 `new TextDecoder("gb18030")` 解码。
3. **HTML 源码标签页**：
   - 提供 `<textarea>` 查看当前载入的清洗前源码（或在其中直接粘贴 HTML 代码），点击「应用到预览」刷新右栏与导出状态。
4. **导出设置（我的默认建议，可随时调整）**：
   - **文件名**：自动提取 `<title>`，若为空则取首个 `<h1>`，再为空则取上传文件名（去后缀）或默认 `document`；下载时自动清洗非法文件名字符并确保 `.docx` 后缀；
   - **页边距**：默认 `标准 (2.54cm)`，可选 `适中 (1.91cm)`、`窄 (1.27cm)`；纸张默认 A4 纵向；
   - **规范中文排版开关**（默认**关闭** = 忠实保留原网页样式）：
     - 关闭时：尽量原样保留网页字体/字号/颜色/加粗/对齐/行距/`&nbsp;` 缩进与空段；若检测到白纸上存在难以辨认的浅色文字（例如从深色模式网页复制而来），仅在诊断条给出提示、不强行改色；
     - 开启时：默认正文字体统一为 `微软雅黑`（西文 `Calibri`）、合并连续多余空段、将段首连续 `&nbsp;`（≥2 个）转换为标准首行缩进 2 字符（`firstLineChars="200"`），并将白纸上对比度过低的近白文字自动修正为 `#1A1A1A`。
     - *（设计决定：右侧预览由 `DocumentIR + 导出设置` 实时渲染，因此切换页边距或规范中文排版时预览即时无损刷新，做到「看到的就是 Word 导出的」。）*

---

## 6. 核心技术架构（三层清晰职责）

### 6.1 Layer 0：共享纯 JS ZIP 打包（`src/shared/zip.js`）
- 从 `src/tools/image-compress/download.js` 抽离 `buildZip` 与 `crc32` 到 `src/shared/zip.js`。
- 支持条目数据为 `Blob | Uint8Array | string`（`string` 按 UTF-8 编码）；
- 使用标准 ZIP Store 模式（压缩方法 `0`，OOXML 规范完全允许、无兼容性差异、无需异步压缩依赖），并置位通用位标志 `0x0800`（UTF-8 文件名标记），同时保留最大总大小保护；
- `src/tools/image-compress/download.js` 复用 `src/shared/zip.js`，对外导出签名与行为保持 100% 兼容。

### 6.2 Layer 1：安全清洗 + 沙箱样式提取 → 中间文档结构 IR

#### 6.2.1 清洗器（`sanitizer.js`）
- **浏览器运行路径**：使用真实 `DOMParser` 解析 HTML（不接触主页面 DOM，且生产路径不使用正则降级解析），并调用纯函数树清洗器 `sanitizeDocumentTree(doc)` 处理节点。
- **测试边界（设计决定，不新增第三方 `devDependencies`）**：将安全判定规则（危险标签黑名单、`isSafeHref`、`classifyImageSrc`、`sanitizeDocumentTree`）拆成无全局依赖的可注入函数，Node.js 单元测试覆盖所有策略函数与节点树清洗逻辑；真实 `DOMParser` 解析路径在浏览器集成验收中实测验证，避免为了测试引入 `jsdom`/`linkedom` 破坏项目零重依赖的约定。
- **清洗规则**：
  - 剔除危险与非正文标签：`<script>`、`<noscript>`、`<iframe>`、`<object>`、`<embed>`、`<applet>`、`<form>`、`<input>`、`<button>`、`<select>`、`<textarea>`、`<audio>`、`<video>`、`<canvas>`（无像素快照时），以及指向外部的 `<link rel="stylesheet">`（避免触发 CSP 告警）。
  - 移除所有 `on*` 事件属性与 `srcdoc` 属性；清理 `href="javascript:..."`（降级为无链接属性，保留文本，记录诊断）。
  - 提取文档元信息（`<title>`）、识别外链 `<img>`（`http://` / `https://` / 相对路径，不发起网络请求，记录诊断并标记为外链占位）。
  - 输出清洗后的完整 HTML 字符串（保留安全 `<style>` 与正文 DOM），用于喂给隐藏沙箱 `iframe`。

#### 6.2.2 隐藏沙箱提取与解耦预览（`dom-extractor.js` + `preview-renderer.js`）
- **单一事实来源（设计决定）**：将「样式提取」与「可视化预览」解耦为两条独立投影，避免切换导出选项破坏原始提取样式：
  1. **提取阶段（仅输入变化时执行一次）**：将清洗后 HTML 写入**隐藏的无脚本沙箱 `<iframe sandbox="allow-same-origin">`**（严格不加 `allow-scripts`，固定宽度模拟 A4 内容区），在 `<head>` 最前注入基础白纸样式（`html, body { background: #ffffff; color: #1a1a1a; font-family: "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif; line-height: 1.6; margin: 0; }`），等待加载完成后遍历 `iframe.contentDocument.body`，通过 `iframe.contentWindow.getComputedStyle(el)` 提取出不可变的 `DocumentIR`；
  2. **预览阶段（输入或导出设置变化时实时刷新）**：`preview-renderer.js` 根据 `(DocumentIR, ExportOptions)` 生成安全的白底 A4 纸面预览 DOM（所有文本经安全转义，无原始 HTML 注入风险），实时反映页边距、规范中文排版与外链图占位提示，确保「看到的就是 Word 导出的」；
  3. **导出阶段**：`docx-builder.js` 消费同一份 `(DocumentIR, ExportOptions)` 生成标准 `.docx`。
- **可见性过滤**：
  - `display === "none"`、`visibility === "hidden"`、`opacity === "0"` 的节点跳过（统计跳过数量到诊断信息，但不误报本来就空的标签）。
- **中间文档结构（`DocumentIR`）**：
  - `meta`: `{ title, stats: { paragraphs, headings, tables, lists, images }, warnings: Array<{ code, message, count }> }`
  - `blocks`: 块级节点数组，涵盖：
    - `heading`: `{ type: "heading", level: 1..6, style, runs }`
    - `paragraph`: `{ type: "paragraph", style, runs }`
    - `divider`: `{ type: "divider" }`（`<hr>`）
    - `blockquote`: `{ type: "blockquote", blocks }`
    - `codeblock`: `{ type: "codeblock", text, language? }`
    - `list`: `{ type: "list", ordered: boolean, level: number, items: Array<{ runs, subBlocks? }> }`
    - `table`: `{ type: "table", rows: Array<{ isHeader, cells: Array<{ colSpan, rowSpan, style, blocks }> }> }`
    - `image`: `{ type: "image", dataUrl / bytes, mime, widthPx, heightPx, alt, align }`（对内联 `<svg>` 和 WebP/GIF 通过离屏 `<canvas>` 栅格化为 PNG；对超宽图片按 A4 内容区宽度等比缩放）
  - `runs`（行内片段数组）：
    - `text`: `{ type: "text", text, style: { bold, italic, underline, strike, color, backgroundColor, fontSizePt, fontFamily, superscript, subscript, code } }`
    - `tab`: `{ type: "tab" }`（识别 `<span class="Apple-tab-span">` 与 `\t`）
    - `break`: `{ type: "break" }`（`<br>`）
    - `link`: `{ type: "link", href, runs }`（仅允许 `http:` / `https:` / `mailto:`）
    - `inlineImage`: 行内图片片段

#### 6.2.3 针对真实网页/协议样本的细节处理
- **`font-weight` 判断**：计算值 `>= 600` 或 `"bold"` 均视为加粗，确保法务加粗段落（如 `agreement.html`）100% 保留。
- **颜色规范化**：将 `getComputedStyle` 返回的 `rgb(...)` / `rgba(...)` 转换为 6 位大写 HEX；全透明（`alpha === 0`）或与纸面同色的白底不写入冗余底纹；若检测到极端浅色文字落在默认白纸上（例如用户从深色网页复制了无背景色的白字），在忠实模式下于诊断条提示，开启「规范中文排版」时自动修正为 `#1A1A1A`。
- **字号换算**：`px` 按 `1px = 0.75pt` 换算为 `pt`，再转 OOXML 半磅（`Math.round(pt * 2)`），并设置合理边界（6pt–72pt）。
- **表格合并单元格**：将 HTML 的 `colspan` 转为 OOXML `<w:gridSpan w:val="N"/>`，`rowspan` 转为首行 `<w:vMerge w:val="restart"/>` 与后续被跨行补齐的占位单元格 `<w:vMerge/>`，保证 Word 与 WPS 打开表格不错列。
- **外链图片降级**：不静默消失，改为插入一行浅灰提示（如 `[外链图片未打包：alt / URL]`，若为 `http(s)` 则附可点击链接）并在右侧诊断条汇总数量。

### 6.3 Layer 2：标准 OOXML `.docx` 生成器（`docx-builder.js`，纯函数可 Node 单测）
- **不依赖浏览器 DOM**，接收 `DocumentIR` 与 `ExportOptions`（`marginPreset`, `normalizeChinese`, `defaultFont`），生成标准 OOXML 文件集合并调用 `src/shared/zip.js` 的 `buildZip` 打包为 MIME `application/vnd.openxmlformats-officedocument.wordprocessingml.document` 的 `Blob`（及测试可读的 `Uint8Array`）。
- **生成的 OOXML 部件**：
  1. `[Content_Types].xml`（声明 `xml`、`rels`、`png`、`jpeg` 及 `document`/`styles`/`numbering` 类型）
  2. `_rels/.rels`（指向 `word/document.xml`）
  3. `word/document.xml`（正文与 `<w:sectPr>` A4 页面尺寸 `11906 × 16838 twips` 与边距）
  4. `word/styles.xml`（`Normal`、`Heading1`–`Heading6`、`Hyperlink`、`CodeBlock`，字体同时写入 `w:ascii`、`w:hAnsi`、`w:eastAsia`）
  5. `word/numbering.xml`（多级无序圆点与有序十进制编号定义）
  6. `word/_rels/document.xml.rels`（`styles`、`numbering`、每个外部超链接的 `TargetMode="External"` 关系、每张内嵌图片的 image 关系）
  7. `word/media/imageN.png|jpg`（内嵌图片二进制）
- **XML 健壮性**：
  - 严格转义 `& < > " '`，并剥离 XML 1.0 非法控制字符（`[\x00-\x08\x0B\x0C\x0E-\x1F]`）；
  - 含首尾空格的 `<w:t>` 必须加 `xml:space="preserve"`，防止 Word 吞掉英文词间空格或 `&nbsp;` 缩进。

---

## 7. 验证策略（Verification）

1. **Node.js 单元测试（`tests/html-to-docx.test.mjs` + `tests/zip.test.mjs`）**：
   - 验证共享 `buildZip` 生成的 ZIP 结构与既有 `image-compress` 兼容；
   - 验证 `sanitizer` 的安全策略与树清洗函数彻底移除 `<script>`、`on*`、`javascript:` 链接、外部样式表，并准确统计外链图（真实 `DOMParser` 解析路径配合浏览器集成验收验证）；
   - 验证 `docx-builder` 从 IR 生成标准 `.docx`：解压校验必须包含完整 OOXML 部件、XML 合法无非法控制字符、包含正确的加粗/居中/标题大纲/超链接关系/表格 `gridSpan`+`vMerge`/内嵌图片 `media` 与 `rels`、`xml:space="preserve"`；
   - 构造贴近 `agreement.html` 结构的中文协议样本做端到端 IR → DOCX 回归校验（含居中 H1、加粗条款、隐藏元素过滤、段首缩进、`•` 制表符、规范排版模式切换）。
2. **既有测试与工程检查**：
   - `npm run typecheck` 零报错；
   - `npm test` 全部通过（含 `verify:build` 与更新后的 registry/smoke/workbench/ui-consistency 测试）；
   - `npm run build` 生成完整 `dist/` 且 `sw.js` 自动纳入新工具的 JS/CSS 预缓存。
3. **真实文档打开校验**：
   - 实测用本工具处理 `agreement.html` 导出的 `.docx` 文件，验证 ZIP 结构与真实文档渲染效果。

---

## 8. 留给实现者决定的细节（Left to the Builder）

- `src/tools/html-to-docx/` 内部的具体文件拆分与辅助函数组织（遵循每文件单一职责与 ≤ 800 行约束，例如 `index.js`、`template.js`、`html-to-docx.css`、`sanitizer.js`、`dom-extractor.js`、`docx-builder.js`、`encoding.js`）。
- 预览 iframe 自适应高度与滚动条细节、Toast 提示文案与过渡动画。
- `app-meta.js` / `package.json` 版本号与 `CHANGELOG.md` / `AI_readme.md` 更新安排（若用户要求顺带发布或仅合入开发分支）。
