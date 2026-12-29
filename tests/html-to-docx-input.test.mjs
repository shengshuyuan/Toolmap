import assert from "node:assert/strict";
import {
  MAX_HTML_BYTES,
  decodeHtmlBytes,
  looksLikeHtmlSource,
  resolveInputPayload,
  safeDocxFilename,
} from "../src/tools/html-to-docx/encoding.js";
import { shouldIgnorePasteTarget } from "../src/tools/html-to-docx/index.js";
import { downloadBlob } from "../src/shared/file-download.js";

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
// Minor #3: 含小于号的普通算式/模板文本不得误判为 HTML 源码
assert.equal(looksLikeHtmlSource("price x<p+1"), false);
assert.equal(looksLikeHtmlSource("template<div"), false);

// Minor #3: html 为纯空白时，仍需校验 plainText 的 10MB 限额
assert.throws(
  () => resolveInputPayload({ html: "   \n  ", plainText: "a".repeat(MAX_HTML_BYTES + 1) }),
  /10\s*MB/
);

// Minor #2: 共享 downloadBlob 导出
assert.equal(typeof downloadBlob, "function");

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

// Important #1: 全局搜索框或其他输入控件聚焦时不得劫持粘贴
assert.equal(shouldIgnorePasteTarget({ tagName: "INPUT", isContentEditable: false }), true);
assert.equal(shouldIgnorePasteTarget({ tagName: "TEXTAREA", isContentEditable: false }), true);
assert.equal(shouldIgnorePasteTarget({ tagName: "SELECT", isContentEditable: false }), true);
assert.equal(shouldIgnorePasteTarget({ tagName: "DIV", isContentEditable: true }), true);
assert.equal(shouldIgnorePasteTarget({ tagName: "DIV", isContentEditable: false }), false);
assert.equal(shouldIgnorePasteTarget(null), false);

console.log("html-to-docx input tests passed");
