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
// Important #2: font-family 不得使用未转义双引号破坏 style="..." 属性
assert.ok(!previewHtml.includes('font-family:"'), "style 属性内不得出现未转义双引号");
assert.ok(previewHtml.includes("font-family:'微软雅黑',sans-serif"), "预览应输出合法单引号 font-family");

// Minor #6: 多个拆分的段首 &nbsp; run 合并转为首行缩进；居中段落/带前导 tab 段落不误转
/** @type {any} */
const nbspEdgeIr = {
  meta: { title: "缩进测试", warnings: [] },
  blocks: [
    {
      type: "paragraph",
      style: { marginTopPt: 10, marginBottomPt: 6 },
      runs: [
        { type: "text", text: "\u00a0", style: {} },
        { type: "text", text: "\u00a0正文内容", style: {} },
      ],
    },
    {
      type: "paragraph",
      style: { align: "center" },
      runs: [{ type: "text", text: "\u00a0\u00a0居中标题", style: {} }],
    },
    {
      type: "paragraph",
      style: {},
      runs: [{ type: "tab" }, { type: "text", text: "\u00a0\u00a0带制表符", style: {} }],
    },
    { type: "externalImage", alt: "邮箱图标", src: "mailto:test@example.com" },
  ],
};
const nbspNorm = applyExportOptions(nbspEdgeIr, { normalizeChinese: true });
assert.equal(nbspNorm.blocks[0].style.firstLineChars, 200, "拆分的多段段首 &nbsp; 应合并转为首行缩进");
assert.equal(nbspNorm.blocks[0].runs.map((r) => r.text).join(""), "正文内容");
assert.equal(nbspNorm.blocks[1].style.firstLineChars, undefined, "居中段落不应误加首行缩进");
assert.equal(nbspNorm.blocks[2].style.firstLineChars, undefined, "含前导 tab 的段落不应误转首行缩进");

const edgePreview = renderPreviewHtml(nbspNorm, { marginPreset: "standard", normalizeChinese: true });
assert.ok(edgePreview.includes("margin-top:10pt"), "预览应反映 marginTopPt");
assert.ok(edgePreview.includes("margin-bottom:6pt"), "预览应反映 marginBottomPt");
assert.ok(!edgePreview.includes("mailto:test@example.com"), "externalImage 对 mailto: 不应渲染为查看原图链接");

console.log("html-to-docx IR transform & preview tests passed");
