# HTML 转 Word（`.docx`）工具实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Toolmap 中新增零外部重依赖、纯前端本地运行的「HTML 转 Word（`.docx`）」工具，支持网页富文本粘贴与 `.html`/`.htm` 上传，通过隐藏无脚本沙箱提取真实计算样式并生成标准可编辑的 OOXML `.docx` 文档。

**Architecture:** 先将纯 JS ZIP 打包能力抽离至 `src/shared/zip.js` 供多工具共享；新工具 `src/tools/html-to-docx/` 采用三层单向数据流：`输入/编码解码 → 安全清洗 → 隐藏沙箱样式提取生成不可变 DocumentIR`，随后由 `ir-transform` 按导出设置无损派生，同时投影到右栏白底 A4 预览与标准 OOXML `.docx` 打包器，确保「所见即所导」且核心逻辑可在 Node.js 下直接单测。

**Tech Stack:** 原生 ES Module（无框架）、浏览器 `DOMParser` / `<iframe sandbox="allow-same-origin">` / `getComputedStyle` / `Canvas`、纯 JS ZIP (Store) + OOXML、TypeScript JSDoc `checkJs`、Node.js 内置 `node --test`、esbuild。

**Spec:** [docs/superpowers/specs/2026-12-29-html-to-docx-design.md](../specs/2026-12-29-html-to-docx-design.md)

## Global Constraints

- 零后端、零新增运行时或 `devDependencies` 第三方包（`package.json` 保持仅 `esbuild` 与 `typescript`）。
- 严格兼容 `vercel.json` 与 `_headers` 现有 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'`。
- 不得生成 MHTML / `altChunk` 伪 `.doc`/`.docx`；不得将用户 HTML 直接 `innerHTML` 挂载到主页面 DOM。
- 所有 `src/**/*.js` 必须通过 `npm run typecheck`（`checkJs: true`, `noImplicitAny: true`, `strictNullChecks: true`）；单文件 ≤ 800 行。
- 样式严格使用 `assets/app.css` 语义变量适配浅色与深色模式，禁止硬编码 `Poppins` 字体；右侧预览纸面固定白底深字。
- 工具注册信息固定：`id: "html-to-docx"`，`mountId: "htmlToDocxTool"`，`buttonLabel: "HTML 转 Word"`，`title: "HTML 转 Word"`，`category: "文档与评审"`，`categoryKey: "doc-review"`，`breadcrumb: "文档与评审 / HTML 转 Word"`，`importPath: "./tools/html-to-docx/index.js"`，`cssPath: "./tools/html-to-docx/html-to-docx.css"`，`exportName: "mountHtmlToDocxTool"`。
- 每次改动后需保证 `npm run typecheck`、`npm run build`、`npm test` 全部通过。

## Review Focus

1. **XML 1.0 非法控制字符与带 `&` 查询参数的超链接 URL**：输入文本含 `\x00-\x08`/`\x0B`/`\x0C`/`\x0E-\x1F` 或 `https://example.com/?a=1&b=2` 时，生成的 `word/document.xml` 与 `word/_rels/document.xml.rels` 必须合法转义，防止 Word 报「发现无法读取的内容」（覆盖于 Task 5）。
2. **`colspan` 与 `rowspan` 复合表格（含不规则列数）**：跨行单元格必须在后续行补齐 `<w:vMerge/>` 占位单元，列网格一致，防止 Word/WPS 表格错列（覆盖于 Task 5）。
3. **深色网页浅色文字与深色模式 Toolmap 隔离**：Toolmap 切深色模式时导出文字不受影响；从深色网页复制的浅色文字在忠实模式下产生诊断提示，在开启「规范中文排版」时自动修正为 `#1A1A1A`（覆盖于 Task 4 与 Task 6）。
4. **GBK / GB18030 编码的本地 `.html` 文件**：老网页保存的 GBK HTML 不能被 UTF-8 解码成乱码，必须自动回退 `gb18030` 正确解码中文（覆盖于 Task 2）。
5. **反复切换「规范中文排版」与「页边距」的不可变性**：开启再关闭「规范中文排版」必须完整恢复原始 `&nbsp;` 缩进、原始字体与空段，不得原地污染 `DocumentIR`（覆盖于 Task 4）。

---

## File Structure

- `src/shared/zip.js` — 共享纯 JS ZIP (Store + UTF-8 flag `0x0800`) 与 `crc32` 打包器。
- `src/tools/image-compress/download.js` — 改为复用 `src/shared/zip.js`，对外导出签名不变。
- `src/tools/html-to-docx/encoding.js` — HTML 字节流编码检测（UTF-8 / GB18030）、输入归类（富文本 HTML / HTML 源码 / 纯文本）、10 MB 限额与 `.docx` 安全文件名生成。
- `src/tools/html-to-docx/sanitizer.js` — 安全策略函数（危险标签、安全 URL、图片源分类）、`sanitizeDocumentTree(doc)` 树清洗器、`sanitizeHtml(rawHtml)` 浏览器入口。
- `src/tools/html-to-docx/ir-transform.js` — 不可变 `DocumentIR` 变换（`applyExportOptions`：规范中文排版、空段合并、首行缩进转换、低对比度浅色文字检测与修正）。
- `src/tools/html-to-docx/preview-renderer.js` — 将变换后的 `DocumentIR` + 页边距选项安全渲染为白底 A4 预览 HTML（全部文本转义）。
- `src/tools/html-to-docx/docx-builder.js` — 纯函数 OOXML `.docx` 生成器（零 DOM 依赖，产出标准 7 类 OOXML 部件并经 `buildZipBytes` 打包）。
- `src/tools/html-to-docx/dom-extractor.js` — 纯 CSS 样式值解析工具 + 隐藏无脚本沙箱 `iframe` 遍历 `getComputedStyle` 提取 `DocumentIR`（含内联 SVG / WebP / GIF 转 PNG）。
- `src/tools/html-to-docx/template.js` — 工具界面纯 HTML 模板。
- `src/tools/html-to-docx/html-to-docx.css` — 工具专属样式（适配浅色/深色模式与响应式双栏布局）。
- `src/tools/html-to-docx/index.js` — 工具挂载/卸载生命周期、事件编排（粘贴、文件拖拽上传、源码应用、实时预览、导出下载）。
- `src/tool-registry.js` & `src/search-modal.js` — 注册新工具与快捷搜索任务。
- `tests/zip.test.mjs` & `tests/html-to-docx-*.test.mjs` — 分层单元测试；并同步 `tests/tool-registry.test.mjs`、`tests/app-smoke.test.mjs`、`tests/workbench-and-shell.test.mjs`、`tests/ui-consistency.test.mjs`。

---

### Task 1: 抽离共享 ZIP 打包模块 `src/shared/zip.js`

**Files:**
- Create: `src/shared/zip.js`
- Modify: `src/tools/image-compress/download.js:1-147`
- Test: `tests/zip.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `crc32(bytes: Uint8Array): number`
  - `buildZipBytes(entries: Array<{ name: string, data?: Uint8Array | string, blob?: Blob }>, options?: { maxTotalBytes?: number }): Promise<Uint8Array>`
  - `buildZip(entries: Array<{ name: string, data?: Uint8Array | string, blob?: Blob }>, options?: { maxTotalBytes?: number, mime?: string }): Promise<Blob>`

- [ ] **Step 1: Write the failing test in `tests/zip.test.mjs`**

```js
import assert from "node:assert/strict";
import { crc32, buildZipBytes, buildZip } from "../src/shared/zip.js";

// 1. CRC32 标准测试向量
assert.equal(crc32(new TextEncoder().encode("123456789")).toString(16), "cbf43926");

// 2. 支持 string / Uint8Array / Blob 混合条目与中文 UTF-8 文件名标志
const bytes = await buildZipBytes([
  { name: "word/document.xml", data: "<w:document/>" },
  { name: "协议/说明.bin", data: new Uint8Array([1, 2, 3, 4]) },
  { name: "from-blob.txt", blob: new Blob(["ok"]) },
]);
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
assert.equal(view.getUint32(0, true), 0x04034b50, "应以 Local File Header 签名开头");
assert.equal(view.getUint16(6, true) & 0x0800, 0x0800, "应置位 UTF-8 文件名标志位");
assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, "应以 EOCD 签名结尾");
assert.equal(view.getUint16(bytes.length - 12, true), 3, "EOCD 应记录 3 个条目");

// 3. buildZip 支持自定义 MIME（用于 .docx）
const docxBlob = await buildZip([{ name: "[Content_Types].xml", data: "<Types/>" }], {
  mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});
assert.equal(docxBlob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

// 4. 超过总大小限制时抛出中文错误
await assert.rejects(
  () => buildZipBytes([{ name: "big.bin", data: new Uint8Array(100) }], { maxTotalBytes: 50 }),
  /超过/
);

console.log("zip tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/zip.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../src/shared/zip.js`.

- [ ] **Step 3: Implement `src/shared/zip.js` and update `src/tools/image-compress/download.js`**

- Create `src/shared/zip.js` implementing `crc32`, `buildZipBytes`, and `buildZip`:
  - Default `maxTotalBytes = 500 * 1024 * 1024`, default `mime = "application/zip"`.
  - Set General Purpose Bit Flag to `0x0800` (UTF-8) in both Local File Header and Central Directory Header; Store method (`0`).
  - Normalize each entry: `Uint8Array` directly, `string` via `TextEncoder`, `Blob` via `new Uint8Array(await entry.blob.arrayBuffer())`.
- Update `src/tools/image-compress/download.js` to keep `downloadBlob` and re-export `crc32` & `buildZip` from `../../shared/zip.js` (keeping its exact existing error wording when `image-compress` callers pass `{ blob, name }`).

- [ ] **Step 4: Run tests and typecheck**

Run: `node --test tests/zip.test.mjs tests/image-compress.test.mjs && npm run typecheck`
Expected: Both test files PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/shared/zip.js src/tools/image-compress/download.js tests/zip.test.mjs
git commit -m "refactor: extract shared pure-JS zip builder to src/shared/zip.js"
```

---

### Task 2: 输入编码解码与文件名模块 `src/tools/html-to-docx/encoding.js`

**Files:**
- Create: `src/tools/html-to-docx/encoding.js`
- Test: `tests/html-to-docx-input.test.mjs`

**Interfaces:**
- Consumes: `escapeHtml` from `../../shared/escape.js`
- Produces:
  - `MAX_HTML_BYTES = 10 * 1024 * 1024`
  - `decodeHtmlBytes(bytes: Uint8Array): { html: string, encoding: "utf-8" | "gb18030" }`
  - `looksLikeHtmlSource(text: string): boolean`
  - `resolveInputPayload(input: { html?: string, plainText?: string, fileName?: string }): { html: string, sourceKind: "rich-html" | "html-source" | "plain-text" | "file", suggestedName: string }`
  - `safeDocxFilename(name: string, fallback?: string): string`

- [ ] **Step 1: Write the failing test in `tests/html-to-docx-input.test.mjs`**

```js
import assert from "node:assert/strict";
import {
  MAX_HTML_BYTES,
  decodeHtmlBytes,
  looksLikeHtmlSource,
  resolveInputPayload,
  safeDocxFilename,
} from "../src/tools/html-to-docx/encoding.js";

// 1. UTF-8 正常解码
const utf8Bytes = new TextEncoder().encode("<html><body><h1>139邮箱用户协议</h1></body></html>");
const r1 = decodeHtmlBytes(utf8Bytes);
assert.equal(r1.encoding, "utf-8");
assert.ok(r1.html.includes("139邮箱用户协议"));

// 2. GBK/GB18030 字节流（非合法 UTF-8）自动回退 gb18030（Review Focus #4）
// "协议" 在 GBK 中为 D0 AD D2 E9
const gbkBytes = new Uint8Array([
  ...new TextEncoder().encode('<meta charset="gbk"><p>'),
  0xd0, 0xad, 0xd2, 0xe9,
  ...new TextEncoder().encode("</p>"),
]);
const r2 = decodeHtmlBytes(gbkBytes);
assert.equal(r2.encoding, "gb18030");
assert.ok(r2.html.includes("协议"));

// 3. 输入归类：富文本 HTML / HTML 源码 / 纯文本转段落
assert.equal(looksLikeHtmlSource("<!doctype html><p>hi</p>"), true);
assert.equal(looksLikeHtmlSource("普通条款\n第二段"), false);

const rich = resolveInputPayload({ html: "<p><b>加粗</b></p>", plainText: "加粗" });
assert.equal(rich.sourceKind, "rich-html");
assert.equal(rich.html, "<p><b>加粗</b></p>");

const src = resolveInputPayload({ plainText: "<div><h1>标题</h1><p>正文</p></div>" });
assert.equal(src.sourceKind, "html-source");

const plain = resolveInputPayload({ plainText: "第一段 <script>\n\n第二段" });
assert.equal(plain.sourceKind, "plain-text");
assert.ok(plain.html.includes("&lt;script&gt;"));
assert.ok(plain.html.includes("<p>第二段</p>"));

// 4. 超出 10MB 限额抛错
assert.throws(
  () => resolveInputPayload({ html: "a".repeat(MAX_HTML_BYTES + 1) }),
  /10\s*MB/
);

// 5. 安全文件名清洗并补齐 .docx 后缀
assert.equal(safeDocxFilename("139邮箱/用户:协议?.html"), "139邮箱-用户-协议-.docx");
assert.equal(safeDocxFilename("报告.docx"), "报告.docx");
assert.equal(safeDocxFilename("   "), "document.docx");

console.log("html-to-docx input tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/html-to-docx-input.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `src/tools/html-to-docx/encoding.js`**

Implement the five exported symbols:
- `decodeHtmlBytes`: first try `new TextDecoder("utf-8", { fatal: true }).decode(bytes)`; on `TypeError` (or if `<meta>` declares `gbk`/`gb2312`/`gb18030` and text contains `\uFFFD`), decode with `new TextDecoder("gb18030").decode(bytes)`.
- `resolveInputPayload`: validate byte length (`new TextEncoder().encode(raw).length <= MAX_HTML_BYTES`); branch on `fileName` (`"file"`), non-empty `html` (`"rich-html"`), `looksLikeHtmlSource(plainText)` (`"html-source"`), else split non-empty lines into escaped `<p>` blocks (`"plain-text"`).
- `safeDocxFilename`: strip `.html`/`.htm`/`.docx` suffix before sanitizing `[\\/:*?"<>|]+` → `-`, collapse whitespace, strip leading dots, slice to 80 chars, fallback `"document"`, append `.docx`.

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/html-to-docx-input.test.mjs && npm run typecheck`
Expected: PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/tools/html-to-docx/encoding.js tests/html-to-docx-input.test.mjs
git commit -m "feat(html-to-docx): add encoding detection, input classification, and filename sanitizer"
```

---

### Task 3: 安全清洗器 `src/tools/html-to-docx/sanitizer.js`

**Files:**
- Create: `src/tools/html-to-docx/sanitizer.js`
- Test: `tests/html-to-docx-sanitizer.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `DANGEROUS_TAGS: ReadonlySet<string>` (`script`, `noscript`, `iframe`, `object`, `embed`, `applet`, `form`, `input`, `button`, `select`, `textarea`, `audio`, `video`, `canvas`)
  - `isSafeHref(href: string): boolean`（仅允许 `http:`、`https:`、`mailto:`）
  - `classifyImageSrc(src: string): "data-image" | "external" | "empty"`
  - `sanitizeDocumentTree(doc: any): { title: string, diagnostics: { externalImages: number, strippedLinks: number, strippedElements: number } }`
  - `sanitizeHtml(rawHtml: string, parserFactory?: () => DOMParser): { cleanHtml: string, title: string, diagnostics: { externalImages: number, strippedLinks: number, strippedElements: number } }`

- [ ] **Step 1: Write the failing test in `tests/html-to-docx-sanitizer.test.mjs`**

```js
import assert from "node:assert/strict";
import {
  isSafeHref,
  classifyImageSrc,
  sanitizeDocumentTree,
} from "../src/tools/html-to-docx/sanitizer.js";

// 1. URL 安全策略
assert.equal(isSafeHref("https://mail.10086.cn/"), true);
assert.equal(isSafeHref("http://example.com/?a=1&b=2"), true);
assert.equal(isSafeHref("mailto:test@example.com"), true);
assert.equal(isSafeHref("javascript:;"), false);
assert.equal(isSafeHref("  JaVaScRiPt:alert(1)"), false);
assert.equal(isSafeHref("#top"), false);
assert.equal(isSafeHref(""), false);

// 2. 图片源分类
assert.equal(classifyImageSrc("data:image/png;base64,iVBOR=="), "data-image");
assert.equal(classifyImageSrc("https://cdn.example.com/a.png"), "external");
assert.equal(classifyImageSrc("/images/logo.png"), "external");
assert.equal(classifyImageSrc("  "), "empty");

// 3. 节点树清洗（使用符合标准 DOM 方法的最小测试双）
function makeEl(tag, attrs = {}, children = [], textContent = "") {
  const attrMap = new Map(Object.entries(attrs));
  const el = {
    tagName: tag.toUpperCase(),
    textContent,
    removed: false,
    children,
    get attributes() {
      return [...attrMap.entries()].map(([name, value]) => ({ name, value }));
    },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
    setAttribute(k, v) { attrMap.set(k, String(v)); },
    removeAttribute(k) { attrMap.delete(k); },
    remove() { this.removed = true; },
  };
  return el;
}

const scriptEl = makeEl("script", {}, [], "alert(1)");
const extCssEl = makeEl("link", { rel: "stylesheet", href: "https://cdn.example.com/a.css" });
const badLinkEl = makeEl("a", { href: "javascript:;", onclick: "evil()" }, [], "查看历史版本");
const goodLinkEl = makeEl("a", { href: "https://10086.cn", onmouseover: "x()" }, [], "官网");
const extImgEl = makeEl("img", { src: "https://cdn.example.com/pic.png", alt: "配图" });
const dataImgEl = makeEl("img", { src: "data:image/png;base64,AAA", alt: "内嵌" });
const titleEl = makeEl("title", {}, [], "139邮箱用户协议");

const all = [titleEl, scriptEl, extCssEl, badLinkEl, goodLinkEl, extImgEl, dataImgEl];
const fakeDoc = {
  title: "139邮箱用户协议",
  querySelectorAll(selector) {
    if (selector === "*") return all.filter((n) => !n.removed);
    return [];
  },
};

const result = sanitizeDocumentTree(fakeDoc);
assert.equal(result.title, "139邮箱用户协议");
assert.equal(scriptEl.removed, true, "script 必须被移除");
assert.equal(extCssEl.removed, true, "外部样式表 link 必须被移除");
assert.equal(badLinkEl.getAttribute("href"), null, "javascript:; 链接必须降级");
assert.equal(badLinkEl.getAttribute("onclick"), null, "on* 事件属性必须移除");
assert.equal(goodLinkEl.getAttribute("href"), "https://10086.cn", "合法 https 链接应保留");
assert.equal(goodLinkEl.getAttribute("onmouseover"), null, "onmouseover 必须移除");
assert.equal(extImgEl.getAttribute("src"), null, "外链图片 src 必须清空以防触发 CSP/网络请求");
assert.equal(extImgEl.getAttribute("data-h2d-ext-src"), "https://cdn.example.com/pic.png");
assert.equal(dataImgEl.getAttribute("src"), "data:image/png;base64,AAA", "data:image 应保留");
assert.equal(result.diagnostics.externalImages, 1);
assert.equal(result.diagnostics.strippedLinks, 1);
assert.ok(result.diagnostics.strippedElements >= 2);

console.log("html-to-docx sanitizer tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/html-to-docx-sanitizer.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `src/tools/html-to-docx/sanitizer.js`**

- Walk `doc.querySelectorAll("*")` (copy into array first so removals don't skip elements):
  - Remove tags in `DANGEROUS_TAGS`, plus `<link>` with `rel` containing `stylesheet` / `preload` / `modulepreload` and `<meta http-equiv="refresh">`.
  - For every remaining element, strip any attribute matching `/^on/i` or `srcdoc`.
  - For `<a>`: if `href` exists and `!isSafeHref(href)`, remove `href` and increment `strippedLinks`.
  - For `<img>`: if `classifyImageSrc(src) === "external"`, save original `src` into `data-h2d-ext-src`, remove `src` and `srcset` (so the sandbox iframe never triggers CSP errors or external requests), and increment `externalImages`.
  - For `sanitizeHtml(rawHtml, parserFactory = () => new DOMParser())`: parse as `"text/html"`, call `sanitizeDocumentTree(doc)`, return `cleanHtml: "<!doctype html>\n" + doc.documentElement.outerHTML`. Never use a regex fallback in production.

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/html-to-docx-sanitizer.test.mjs && npm run typecheck`
Expected: PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/tools/html-to-docx/sanitizer.js tests/html-to-docx-sanitizer.test.mjs
git commit -m "feat(html-to-docx): add DOM sanitizer with CSP-safe external image isolation"
```

---

### Task 4: 不可变 IR 变换与安全白纸预览渲染 (`ir-transform.js` + `preview-renderer.js`)

**Files:**
- Create: `src/tools/html-to-docx/ir-transform.js`
- Create: `src/tools/html-to-docx/preview-renderer.js`
- Test: `tests/html-to-docx-ir.test.mjs`

**Interfaces:**
- Consumes: `escapeHtml` from `../../shared/escape.js`
- Produces:
  - `MARGIN_PRESETS`: `{ standard: { label: "标准 (2.54cm)", twips: 1440, previewPx: 44 }, moderate: { label: "适中 (1.91cm)", twips: 1080, previewPx: 32 }, narrow: { label: "窄 (1.27cm)", twips: 720, previewPx: 22 } }`
  - `isNearWhiteHex(hex: string): boolean`
  - `applyExportOptions(ir: DocumentIR, options?: { normalizeChinese?: boolean }): DocumentIR`（返回新对象，绝不原地修改输入 `ir`）
  - `renderPreviewHtml(ir: DocumentIR, options?: { marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean }): string`

- [ ] **Step 1: Write the failing test in `tests/html-to-docx-ir.test.mjs`**

```js
import assert from "node:assert/strict";
import { applyExportOptions, isNearWhiteHex } from "../src/tools/html-to-docx/ir-transform.js";
import { renderPreviewHtml } from "../src/tools/html-to-docx/preview-renderer.js";

assert.equal(isNearWhiteHex("FFFFFF"), true);
assert.equal(isNearWhiteHex("F2F2F2"), true);
assert.equal(isNearWhiteHex("444444"), false);

/** @type {any} */
const baseIr = {
  meta: { title: "协议", warnings: [] },
  blocks: [
    { type: "heading", level: 1, style: { align: "center" }, runs: [{ type: "text", text: "139邮箱用户协议", style: { bold: true, color: "444444", fontSizePt: 12 } }] },
    { type: "paragraph", style: {}, runs: [] },
    { type: "paragraph", style: {}, runs: [] },
    { type: "paragraph", style: {}, runs: [{ type: "text", text: "\u00a0 \u00a0 \u00a0 中移互联网有限公司拥有版权", style: { color: "FAFAFA" } }] },
    { type: "paragraph", style: {}, runs: [{ type: "text", text: "浅色字在黑底上保留", style: { color: "FFFFFF", backgroundColor: "1E1E1E" } }] },
    { type: "externalImage", alt: "流程图", src: "https://example.com/a.png" },
  ],
};

// 1. 忠实模式（normalizeChinese=false）：保留空段、&nbsp;、原色，但对白纸浅色字产生告警（Review Focus #3）
const faithful = applyExportOptions(baseIr, { normalizeChinese: false });
assert.equal(faithful.blocks.length, 6);
assert.equal(faithful.blocks[3].runs[0].style.color, "FAFAFA");
assert.ok(faithful.meta.warnings.some((w) => w.code === "light-text-on-white"));

// 2. 规范中文排版（normalizeChinese=true）：合并连续空段、段首 &nbsp; 转首行缩进 2 字符、无深底浅色字修正为 1A1A1A、有深底白字保留（Review Focus #3）
const normalized = applyExportOptions(baseIr, { normalizeChinese: true });
assert.equal(normalized.blocks.length, 4, "连续空段应被清理");
const bodyPara = normalized.blocks[1];
assert.equal(bodyPara.style.firstLineChars, 200);
assert.equal(bodyPara.runs[0].text, "中移互联网有限公司拥有版权");
assert.equal(bodyPara.runs[0].style.color, "1A1A1A");
assert.equal(bodyPara.runs[0].style.fontFamily, "微软雅黑");
const darkBgPara = normalized.blocks[2];
assert.equal(darkBgPara.runs[0].style.color, "FFFFFF", "有深色背景的浅色字不应被误改");

// 3. 不可变性：再次切回忠实模式，原始 IR 未被破坏（Review Focus #5）
assert.equal(baseIr.blocks.length, 6);
assert.equal(baseIr.blocks[3].runs[0].text.startsWith("\u00a0"), true);
assert.equal(baseIr.blocks[3].runs[0].style.color, "FAFAFA");

// 4. 预览渲染安全转义 + 反映页边距与外链图片占位
const previewHtml = renderPreviewHtml(normalized, { marginPreset: "narrow", normalizeChinese: true });
assert.ok(previewHtml.includes("padding:22px"), "窄边距应反映在纸面 padding 中");
assert.ok(previewHtml.includes("text-indent:2em"), "首行缩进应反映在预览中");
assert.ok(previewHtml.includes("外链图片未打包"), "外链图片应渲染可见占位提示");
assert.ok(!previewHtml.includes("<script"), "预览绝不包含脚本");

console.log("html-to-docx IR transform & preview tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/html-to-docx-ir.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `src/tools/html-to-docx/ir-transform.js` and `src/tools/html-to-docx/preview-renderer.js`**

- `ir-transform.js`:
  - `isNearWhiteHex(hex)`: compute relative luminance `0.2126*R + 0.7152*G + 0.0722*B` (0..1); return `lum > 0.85`.
  - Deep-clone `blocks`/`runs` structurally (never mutate input `ir`).
  - Recursively transform runs inside paragraphs, headings, blockquotes, list items, and table cells:
    - Detect light text on white/unset background (`isNearWhiteHex(run.style.color)` and `!run.style.backgroundColor && !containerBgColor`). Count occurrences: in faithful mode append warning `{ code: "light-text-on-white", message: "...", count }`; in `normalizeChinese` mode rewrite color to `"1A1A1A"`.
    - When `normalizeChinese === true`: drop empty paragraphs (zero non-whitespace text and no images); strip leading `/^[\u00a0\u3000 ]{2,}/` when containing at least 2 `\u00a0` or `\u3000` (or `>= 4` spaces) and set `paragraph.style.firstLineChars = 200`; set `fontFamily = "微软雅黑"` on non-code runs.
- `preview-renderer.js`:
  - Render `heading`, `paragraph`, `divider`, `blockquote`, `codeblock`, `list`, `table` (`colspan`/`rowspan`), `image` (data URL), `externalImage` (styled placeholder chip with escaped `alt` and safe `http(s)` link), and inline `text` / `tab` / `break` / `link` / `inlineImage`.
  - Escape all user strings via `escapeHtml`; validate `href` before emitting `<a>`.

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/html-to-docx-ir.test.mjs && npm run typecheck`
Expected: PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/tools/html-to-docx/ir-transform.js src/tools/html-to-docx/preview-renderer.js tests/html-to-docx-ir.test.mjs
git commit -m "feat(html-to-docx): add immutable IR transform and safe A4 preview renderer"
```

---

### Task 5: 标准 OOXML `.docx` 生成器 `src/tools/html-to-docx/docx-builder.js`

**Files:**
- Create: `src/tools/html-to-docx/docx-builder.js`
- Test: `tests/html-to-docx-builder.test.mjs`

**Interfaces:**
- Consumes:
  - `buildZipBytes` from `../../shared/zip.js`
  - `applyExportOptions`, `MARGIN_PRESETS` from `./ir-transform.js`
  - `safeDocxFilename` from `./encoding.js`
- Produces:
  - `escapeXml(str: string): string`（同时剥离 XML 1.0 非法控制字符 `[\x00-\x08\x0B\x0C\x0E-\x1F]`）
  - `buildDocxBytes(ir: DocumentIR, options?: { marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean, fileName?: string }): Promise<{ bytes: Uint8Array, fileName: string, entryNames: string[], stats: { paragraphs: number, tables: number, images: number, links: number } }>`
  - `buildDocxBlob(ir: DocumentIR, options?: { marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean, fileName?: string }): Promise<{ blob: Blob, bytes: Uint8Array, fileName: string, stats: { paragraphs: number, tables: number, images: number, links: number } }>`

- [ ] **Step 1: Write the failing test in `tests/html-to-docx-builder.test.mjs`**

```js
import assert from "node:assert/strict";
import { escapeXml, buildDocxBytes, buildDocxBlob } from "../src/tools/html-to-docx/docx-builder.js";

/** 从 Store 模式 ZIP 字节流解析条目表，用于校验生成的 .docx 内部 XML */
function unzipStore(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("utf-8");
  const files = new Map();
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    files.set(name, bytes.subarray(dataStart, dataStart + compSize));
    offset = dataStart + compSize;
  }
  return files;
}

// 1. XML 非法控制字符剥离与实体转义（Review Focus #1）
assert.equal(escapeXml("a\x00b\x08c&<d>\"'"), "abc&amp;&lt;d&gt;&quot;&apos;");

// 2. 贴近 139 邮箱用户协议 + 复杂表格 + 列表 + 图片 + 带 & 参数链接的综合 IR
const png1x1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** @type {any} */
const sampleIr = {
  meta: { title: "139邮箱用户协议", warnings: [] },
  blocks: [
    { type: "heading", level: 1, style: { align: "center" }, runs: [{ type: "text", text: "139邮箱用户协议", style: { bold: true, color: "444444", fontSizePt: 12 } }] },
    { type: "divider" },
    {
      type: "paragraph",
      style: { lineHeight: 1.8 },
      runs: [
        { type: "text", text: "欢迎使用\x00139邮箱，详见 ", style: { bold: true } },
        { type: "link", href: "https://mail.10086.cn/?a=1&b=2", runs: [{ type: "text", text: "隐私政策", style: { underline: true, color: "1385EE" } }] },
      ],
    },
    {
      type: "paragraph",
      style: {},
      runs: [
        { type: "text", text: "•", style: { bold: true } },
        { type: "tab" },
        { type: "text", text: "客户须承担法律责任", style: { bold: true } },
      ],
    },
    {
      type: "list",
      ordered: true,
      level: 0,
      items: [{ runs: [{ type: "text", text: "第一条", style: {} }] }],
    },
    {
      type: "table",
      rows: [
        {
          isHeader: true,
          cells: [
            { colSpan: 1, rowSpan: 2, style: { backgroundColor: "F4F4F0" }, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "跨两行", style: { bold: true } }] }] },
            { colSpan: 2, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "跨两列", style: { bold: true } }] }] },
          ],
        },
        {
          isHeader: false,
          cells: [
            { colSpan: 1, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "B2", style: {} }] }] },
            { colSpan: 1, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "C2", style: {} }] }] },
          ],
        },
      ],
    },
    { type: "blockquote", blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "引用说明", style: {} }] }] },
    { type: "codeblock", text: "const x = 1 < 2;\nconsole.log(x);" },
    { type: "image", bytes: png1x1, mime: "image/png", widthPx: 100, heightPx: 50, alt: "示例图", align: "center" },
    { type: "externalImage", alt: "远程图", src: "https://cdn.example.com/x.png" },
  ],
};

const { bytes, fileName } = await buildDocxBytes(sampleIr, { marginPreset: "standard", normalizeChinese: false });
assert.equal(fileName, "139邮箱用户协议.docx");

const entries = unzipStore(bytes);
for (const required of [
  "[Content_Types].xml",
  "_rels/.rels",
  "word/document.xml",
  "word/styles.xml",
  "word/numbering.xml",
  "word/_rels/document.xml.rels",
  "word/media/image1.png",
]) {
  assert.ok(entries.has(required), `生成的 .docx 必须包含 ${required}`);
}

const decoder = new TextDecoder("utf-8");
const docXml = decoder.decode(entries.get("word/document.xml"));
const relsXml = decoder.decode(entries.get("word/_rels/document.xml.rels"));
const stylesXml = decoder.decode(entries.get("word/styles.xml"));

assert.ok(!docXml.includes("\x00"), "document.xml 不得含非法控制字符");
assert.ok(docXml.includes('<w:pStyle w:val="Heading1"/>'), "标题应映射到 Heading1 样式");
assert.ok(docXml.includes('<w:jc w:val="center"/>'), "居中对齐应保留");
assert.ok(docXml.includes("<w:b/>"), "加粗样式应保留");
assert.ok(docXml.includes("<w:tab/>"), "制表符应保留");
assert.ok(docXml.includes('xml:space="preserve"'), "含首尾空格的文本必须带 xml:space=preserve");
assert.ok(docXml.includes('<w:gridSpan w:val="2"/>'), "表格 colspan 应转为 gridSpan");
assert.ok(docXml.includes('<w:vMerge w:val="restart"/>'), "表格 rowspan 首行应有 vMerge restart");
assert.ok(docXml.includes("<w:vMerge/>"), "表格 rowspan 续行必须补齐 vMerge 占位单元（Review Focus #2）");
assert.ok(docXml.includes("<w:pgSz w:w=\"11906\" w:h=\"16838\"/>"), "页面尺寸应为 A4");
assert.ok(docXml.includes("<w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\""), "标准页边距应为 1440 twips");
assert.ok(relsXml.includes("https://mail.10086.cn/?a=1&amp;b=2"), "超链接 URL 中的 & 必须转义（Review Focus #1）");
assert.ok(relsXml.includes('TargetMode="External"'), "超链接关系必须声明 External");
assert.ok(relsXml.includes('Target="media/image1.png"'), "内嵌图片关系必须指向 media/image1.png");
assert.ok(stylesXml.includes('w:eastAsia="'), "styles.xml 必须设置中文字体 w:eastAsia");

const blobRes = await buildDocxBlob(sampleIr);
assert.equal(blobRes.blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

console.log("html-to-docx builder tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/html-to-docx-builder.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `src/tools/html-to-docx/docx-builder.js`**

Key algorithmic rules to implement cleanly:
- **Table `rowspan` + `colspan` grid resolver**: track active vertical spans per column (`activeRowSpans[col] = { remainingRows, colSpan }`); before emitting each row's cells, flush any active spanned columns at the current cursor with `<w:tc><w:tcPr><w:gridSpan .../><w:vMerge/></w:tcPr><w:p/></w:tc>`, decrement `remainingRows`, and normalize total grid columns across all rows so `<w:tblGrid>` and every `<w:tr>` have matching column width (`A4 content width = 11906 - 2 * marginTwips`).
- **Paragraph / Run serialization**:
  - Emit `<w:rFonts w:ascii="..." w:hAnsi="..." w:eastAsia="..."/>` when font is set.
  - Emit `<w:sz w:val="2N"/>` and `<w:szCs w:val="2N"/>` clamped to `[12, 144]` half-points.
  - Emit `xml:space="preserve"` on `<w:t>` whenever text starts/ends with whitespace or contains `\u00a0` / multiple spaces.
  - Handle `<w:hyperlink r:id="rIdX">` for safe links, `<w:tab/>` for tabs, `<w:br/>` for line breaks, and DrawingML `<w:drawing><wp:inline>` with EMU (`px * 9525`, scaled down proportionally if wider than page content EMU) for embedded images.
  - For `externalImage`: emit a muted italic paragraph `[外链图片未打包：alt]` with clickable link when `src` starts with `http://` or `https://`.
- **OOXML package assembly**: generate `[Content_Types].xml`, `_rels/.rels`, `word/styles.xml`, `word/numbering.xml` (if any list exists), `word/document.xml`, `word/_rels/document.xml.rels`, and `word/media/imageN.(png|jpg)`, then call `buildZipBytes`.

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/html-to-docx-builder.test.mjs && npm run typecheck`
Expected: PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/tools/html-to-docx/docx-builder.js tests/html-to-docx-builder.test.mjs
git commit -m "feat(html-to-docx): implement standard OOXML .docx builder"
```

---

### Task 6: 沙箱 DOM 与计算样式提取器 `src/tools/html-to-docx/dom-extractor.js`

**Files:**
- Create: `src/tools/html-to-docx/dom-extractor.js`
- Test: `tests/html-to-docx-extractor.test.mjs`

**Interfaces:**
- Consumes: `isSafeHref` from `./sanitizer.js`
- Produces:
  - `parseCssColorToHex(cssColor: string): { hex: string | null, transparent: boolean }`
  - `pxToPt(pxStr: string): number | null`
  - `isBoldWeight(fontWeight: string): boolean`
  - `normalizeFontFamily(fontFamily: string): string | null`
  - `parseDataImageUrl(dataUrl: string): { mime: string, bytes: Uint8Array } | null`
  - `extractDocumentIR(sanitized: { cleanHtml: string, title: string, diagnostics: { externalImages: number, strippedLinks: number, strippedElements: number } }): Promise<DocumentIR>`

- [ ] **Step 1: Write the failing test in `tests/html-to-docx-extractor.test.mjs`**

```js
import assert from "node:assert/strict";
import {
  parseCssColorToHex,
  pxToPt,
  isBoldWeight,
  normalizeFontFamily,
  parseDataImageUrl,
} from "../src/tools/html-to-docx/dom-extractor.js";

assert.deepEqual(parseCssColorToHex("rgb(68, 68, 68)"), { hex: "444444", transparent: false });
assert.deepEqual(parseCssColorToHex("rgba(0, 0, 0, 0)"), { hex: null, transparent: true });
assert.deepEqual(parseCssColorToHex("rgba(19, 133, 238, 0.9)"), { hex: "1385EE", transparent: false });
assert.deepEqual(parseCssColorToHex("transparent"), { hex: null, transparent: true });

assert.equal(pxToPt("16px"), 12);
assert.equal(pxToPt("14px"), 10.5);
assert.equal(pxToPt("auto"), null);

assert.equal(isBoldWeight("bold"), true);
assert.equal(isBoldWeight("700"), true);
assert.equal(isBoldWeight("600"), true);
assert.equal(isBoldWeight("400"), false);
assert.equal(isBoldWeight("normal"), false);

assert.equal(normalizeFontFamily('"Microsoft YaHei", "PingFang SC", sans-serif'), "微软雅黑");
assert.equal(normalizeFontFamily('"Songti SC", Georgia, serif'), "宋体");
assert.equal(normalizeFontFamily("monospace"), "Consolas");

const parsedImg = parseDataImageUrl("data:image/png;base64,AQID");
assert.ok(parsedImg);
assert.equal(parsedImg.mime, "image/png");
assert.deepEqual([...parsedImg.bytes], [1, 2, 3]);
assert.equal(parseDataImageUrl("https://example.com/a.png"), null);

console.log("html-to-docx extractor unit tests passed");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/html-to-docx-extractor.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `src/tools/html-to-docx/dom-extractor.js`**

- Implement the five pure CSS/data-URL helper functions.
- Implement `extractDocumentIR(sanitized)`:
  - Create hidden offscreen `<iframe sandbox="allow-same-origin" aria-hidden="true">` (`position:fixed; left:-9999px; top:0; width:794px; height:1px; border:0; visibility:hidden`), strictly WITHOUT `allow-scripts`.
  - Inject base white-paper reset `<style>` at the top of `<head>` (`html,body{background:#ffffff;color:#1a1a1a;font-family:"PingFang SC","Microsoft YaHei","Hiragino Sans GB",sans-serif;font-size:14px;line-height:1.6;margin:0;padding:0;}`) BEFORE the document's own `<style>` tags so document styles override the base cleanly while Toolmap's dark theme cannot leak in.
  - Set `iframe.srcdoc = wrappedHtml`, await `load` (with 5s timeout safety), then traverse `iframe.contentDocument.body` using `iframe.contentWindow.getComputedStyle(el)`:
    - Skip `display === "none"`, `visibility === "hidden"`, `opacity === "0"`; if the skipped element had non-whitespace text, increment `hiddenElements` warning counter.
    - Recognize `h1`–`h6`, `p`, leaf `div`, `hr`, `blockquote`, `pre`, `ul`/`ol` (recursive nested list levels), `table` (`tr`/`th`/`td` with `colSpan`/`rowSpan` & computed background/alignment), `img` (handle `data-h2d-ext-src` as `externalImage`; decode `data:image/png|jpeg` directly; rasterize `data:image/webp|gif` and inline `<svg>` via offscreen `<canvas>` to PNG with natural/bounding dimensions), `<br>`, `<span class="Apple-tab-span">` (emit `{ type: "tab" }`), `<a>` (only if `isSafeHref`), and inline styles (`bold`, `italic`, `underline`, `strike`, `color`, `backgroundColor`, `fontSizePt`, `fontFamily`, `superscript`, `subscript`, `code`).
    - Derive fallback title from first `h1` if `sanitized.title` is empty.
    - Populate `meta.stats` (`paragraphs`, `headings`, `tables`, `lists`, `images`) and `meta.warnings` (hidden elements skipped, external images skipped, stripped links).
  - Always `iframe.remove()` in `finally`.

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/html-to-docx-extractor.test.mjs && npm run typecheck`
Expected: PASS and `typecheck` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/tools/html-to-docx/dom-extractor.js tests/html-to-docx-extractor.test.mjs
git commit -m "feat(html-to-docx): add sandboxed computed-style DOM extractor"
```

---

### Task 7: 工具界面、样式、注册接入与全量测试同步

**Files:**
- Create: `src/tools/html-to-docx/template.js`
- Create: `src/tools/html-to-docx/html-to-docx.css`
- Create: `src/tools/html-to-docx/index.js`
- Modify: `src/tool-registry.js:1-163`
- Modify: `src/search-modal.js:10-20`
- Modify: `tests/tool-registry.test.mjs`
- Modify: `tests/app-smoke.test.mjs`
- Modify: `tests/workbench-and-shell.test.mjs`
- Modify: `tests/ui-consistency.test.mjs`

**Interfaces:**
- Consumes:
  - `decodeHtmlBytes`, `resolveInputPayload`, `safeDocxFilename` from `./encoding.js`
  - `sanitizeHtml` from `./sanitizer.js`
  - `extractDocumentIR` from `./dom-extractor.js`
  - `applyExportOptions` from `./ir-transform.js`
  - `renderPreviewHtml` from `./preview-renderer.js`
  - `buildDocxBlob` from `./docx-builder.js`
  - `createToast` from `../../shared/toast.js`
  - `escapeHtml` from `../../shared/escape.js`
- Produces:
  - `getHtmlToDocxTemplate(): string`
  - `mountHtmlToDocxTool(mount: HTMLElement): void`
  - `unmountHtmlToDocxTool(): void` (alias `unmount`)

- [ ] **Step 1: Update registry, search, smoke, workbench, and UI consistency tests first**

Update:
- `tests/tool-registry.test.mjs`: expect `TOOL_REGISTRY.length === 7`, include `"html-to-docx"` in `getToolIds()`, assert `getToolById("html-to-docx")?.buttonLabel === "HTML 转 Word"`.
- `tests/app-smoke.test.mjs`: import `getHtmlToDocxTemplate`, expect `TOOL_REGISTRY.length === 7`, assert `data-tool-target="html-to-docx"`, `id="htmlToDocxTool"`, and key template IDs (`h2dPasteZone`, `h2dFileInput`, `h2dPreviewPaper`, `h2dExportBtn`).
- `tests/workbench-and-shell.test.mjs`: expect `TOOL_REGISTRY.length === 7`, include `"html-to-docx"` in `getToolIds()`, expect `emptyResults.length === 7 + 3`, add search assertion that searching `"docx"` or `"HTML"` matches `"html-to-docx"`.
- `tests/ui-consistency.test.mjs`: add `src/tools/html-to-docx/html-to-docx.css` to both CSS check lists and add `{ id: "html-to-docx", t: getHtmlToDocxTemplate(), breadcrumb: "文档与评审 / HTML 转 Word", title: "HTML 转 Word" }` to `templates`.

- [ ] **Step 2: Run updated tests to verify they fail before implementation**

Run: `node --test tests/tool-registry.test.mjs tests/app-smoke.test.mjs tests/workbench-and-shell.test.mjs tests/ui-consistency.test.mjs`
Expected: FAIL because `html-to-docx` is not created/registered yet.

- [ ] **Step 3: Implement `template.js`, `html-to-docx.css`, `index.js`, and register in `src/tool-registry.js` & `src/search-modal.js`**

- `src/tools/html-to-docx/template.js`:
  - Breadcrumb `文档与评审 / HTML 转 Word`, `<h2 class="h2d-title">HTML 转 Word</h2>`, lead copy, `.privacy-badge`, `.capability-strip` (`富文本粘贴`, `HTML 文件`, `标准 .docx`).
  - Two-column `.h2d-workspace`:
    - Left column: tabs (`粘贴网页 / 上传文件` & `HTML 源码`), focusable paste zone (`#h2dPasteZone` with `tabindex="0"` + loaded summary card `#h2dSourceCard`), `.html/.htm` drag-drop upload zone (`#h2dUploadZone` + `#h2dFileInput`), source `<textarea id="h2dSourceInput">` + apply button (`#h2dApplySource`), export settings (`#h2dFilename`, `#h2dMarginPreset`, `#h2dNormalizeZh`), action buttons (`#h2dExportBtn`, `#h2dClearBtn`).
    - Right column: diagnostic bar (`#h2dDiagBar`), empty state (`#h2dPreviewEmpty`), white-paper A4 preview container (`#h2dPreviewPaper`).
    - Toast container (`#h2dToast`).
- `src/tools/html-to-docx/html-to-docx.css`:
  - Scoped under `.html-to-docx-tool`; strictly uses `assets/app.css` theme variables (`var(--card)`, `var(--line)`, `rgb(var(--ink) / ...)`, `var(--btn-radius)`, `var(--accent)`, `var(--text-amber)`, etc.); never uses `Poppins`.
  - `.h2d-paper` explicitly uses `#ffffff` background and `#1a1a1a` ink so dark mode Toolmap never distorts the Word document preview.
  - Responsive breakpoint at `<= 960px` stacks left/right columns vertically.
- `src/tools/html-to-docx/index.js`:
  - Manage immutable `baseIr` + `rawHtml` + `sourceInfo` in closure state.
  - Handle `paste` on `#h2dPasteZone` (also allow pasting anywhere inside the tool when not focused on `#h2dFilename` or `#h2dSourceInput`): read `clipboardData.getData("text/html")` / `getData("text/plain")`, run `resolveInputPayload → sanitizeHtml → extractDocumentIR`, store immutable `baseIr`, auto-fill `#h2dFilename` (unless manually edited), sync `#h2dSourceInput`, render diagnostic bar + `#h2dPreviewPaper`.
  - Handle file input & drag/drop on `#h2dUploadZone`: read `ArrayBuffer`, `decodeHtmlBytes`, run same pipeline.
  - On `#h2dMarginPreset` or `#h2dNormalizeZh` change: re-run `applyExportOptions(baseIr, opts)` + `renderPreviewHtml` + update diagnostics instantaneously without re-running iframe extraction.
  - On `#h2dExportBtn` click: call `buildDocxBlob(baseIr, opts)`, trigger browser download, show success toast.
  - Wire `mount._cleanup` and `unmountHtmlToDocxTool`.
- `src/tool-registry.js`: add `html-to-docx` entry under `文档与评审` with clean linear SVG icon and rich keywords (`["html", "word", "docx", "网页转word", "协议", "导出word", "富文本"]`).
- `src/search-modal.js`: add task shortcut for converting pasted webpage / HTML to editable Word `.docx`.

- [ ] **Step 4: Run full verification suite (`typecheck`, `build`, `test`)**

Run: `npm run typecheck && npm run build && npm test`
Expected: All three commands exit 0 with zero errors.

- [ ] **Step 5: Real-sample verification with `agreement.html`**

Run a quick headless/local verification against the live/downloaded `https://logininterface.mail.10086.cn/agreement.html` sample (opening Toolmap locally and testing paste/upload + `.docx` output structure and real-world formatting checks: centered H1, bold clauses, filtered `historyVersion`/`goBack` hidden buttons, no `javascript:;` broken links, valid OOXML ZIP).

- [ ] **Step 6: Commit**

```bash
git add src/tools/html-to-docx/ src/tool-registry.js src/search-modal.js tests/
git commit -m "feat: add HTML to Word (.docx) local conversion tool"
```

---

## Self-Review Notes

- **Spec coverage**: 全部覆盖双主力输入（富文本粘贴 + `.html`/`.htm` 上传含 GBK 回退）、HTML 源码辅助编辑、CSP 合规清洗、隐藏无脚本沙箱 `getComputedStyle` 提取、不可变 `DocumentIR` 解耦预览与导出、标准 7 部件 OOXML `.docx`（含中文 `eastAsia`、A4 页边距、表格 `gridSpan`/`vMerge`、内嵌图与内联 SVG 转 PNG、外链图占位与诊断）、深色模式与浅色文字处理、共享 `src/shared/zip.js` 抽离及全部既有测试同步。
- **Type & name consistency**: `buildZipBytes`/`buildZip`/`crc32`、`decodeHtmlBytes`/`resolveInputPayload`/`safeDocxFilename`、`sanitizeDocumentTree`/`sanitizeHtml`、`applyExportOptions`/`MARGIN_PRESETS`/`isNearWhiteHex`、`renderPreviewHtml`、`buildDocxBytes`/`buildDocxBlob`/`escapeXml`、`extractDocumentIR`、`getHtmlToDocxTemplate`/`mountHtmlToDocxTool`/`unmountHtmlToDocxTool` 跨任务完全一致。
- **Review Focus**: 5 类边界场景全部已在对应任务的测试步骤中锚定断言。
