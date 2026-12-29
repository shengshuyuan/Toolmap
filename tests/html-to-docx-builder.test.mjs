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
      type: "list",
      ordered: true,
      level: 0,
      items: [{ runs: [{ type: "text", text: "第二个独立列表的第一条", style: {} }] }],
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
assert.ok(docXml.includes('<w:pgSz w:w="11906" w:h="16838"/>'), "页面尺寸应为 A4");
assert.ok(docXml.includes('<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"'), "标准页边距应为 1440 twips");
assert.ok(relsXml.includes("https://mail.10086.cn/?a=1&amp;b=2"), "超链接 URL 中的 & 必须转义（Review Focus #1）");
assert.ok(relsXml.includes('TargetMode="External"'), "超链接关系必须声明 External");
assert.ok(relsXml.includes('Target="media/image1.png"'), "内嵌图片关系必须指向 media/image1.png");
assert.ok(stylesXml.includes('w:eastAsia="'), "styles.xml 必须设置中文字体 w:eastAsia");

// Important #4: 多个独立 <ol> 必须分配不同的 numId 并在 numbering.xml 中设置 startOverride=1
const numberingXml = decoder.decode(entries.get("word/numbering.xml"));
const olNumIds = [...docXml.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
assert.equal(new Set(olNumIds).size, 2, "两个独立有序列表应使用不同的 numId 以重置编号");
assert.ok(numberingXml.includes('<w:startOverride w:val="1"/>'), "numbering.xml 应包含 startOverride=1");

// Minor #4: 规范中文排版下西文用 Calibri + 中文用微软雅黑；行内 \n 拆分为 <w:br/>；表格余数补齐精确等于内容区宽
/** @type {any} */
const minor4Ir = {
  meta: { title: "细节测试", warnings: [] },
  blocks: [
    {
      type: "paragraph",
      style: {},
      runs: [{ type: "text", text: "第一行\n第二行", style: {} }],
    },
    {
      type: "table",
      rows: [
        {
          isHeader: false,
          cells: [
            { colSpan: 1, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "1", style: {} }] }] },
            { colSpan: 1, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "2", style: {} }] }] },
            { colSpan: 1, rowSpan: 1, style: {}, blocks: [{ type: "paragraph", style: {}, runs: [{ type: "text", text: "3", style: {} }] }] },
          ],
        },
      ],
    },
  ],
};
const m4 = await buildDocxBytes(minor4Ir, { marginPreset: "standard", normalizeChinese: true });
const m4Entries = unzipStore(m4.bytes);
const m4DocXml = decoder.decode(m4Entries.get("word/document.xml"));
assert.ok(m4DocXml.includes('w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"'), "规范模式下西文应为 Calibri、中文应为微软雅黑");
assert.ok(m4DocXml.includes("<w:br/>"), "行内 text 中的 \\n 应拆分为 <w:br/>");
const gridWidths = [...m4DocXml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));
assert.equal(gridWidths.reduce((a, b) => a + b, 0), 11906 - 2880, "表格 tblGrid 列宽之和应精确等于 A4 内容区宽度");

const blobRes = await buildDocxBlob(sampleIr);
assert.equal(blobRes.blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

console.log("html-to-docx builder tests passed");
