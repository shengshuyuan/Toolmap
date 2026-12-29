import assert from "node:assert/strict";
import {
  parseCssColorToHex,
  pxToPt,
  isBoldWeight,
  normalizeFontFamily,
  parseDataImageUrl,
  extractFromDocument,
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

// Important #3: <li> 直属 <a>、<br>、<span class="Apple-tab-span"> 不得丢失
function makeText(v) {
  return { nodeType: 3, nodeValue: v };
}
function makeNode(tag, attrs = {}, childNodes = []) {
  const attrMap = new Map(Object.entries(attrs));
  const classes = new Set((attrs.class || "").split(/\s+/).filter(Boolean));
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes,
    children: childNodes.filter((c) => c.nodeType === 1),
    classList: { contains: (c) => classes.has(c) },
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
    get textContent() {
      return childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join("");
    },
  };
}
const linkNode = makeNode("a", { href: "https://mail.10086.cn/" }, [makeText("隐私政策")]);
const brNode = makeNode("br");
const tabNode = makeNode("span", { class: "Apple-tab-span" });
const liNode = makeNode("li", {}, [linkNode, brNode, tabNode, makeText("详情说明")]);
const ulNode = makeNode("ul", {}, [liNode]);
const bodyNode = makeNode("body", {}, [ulNode]);
const fakeWin = {
  getComputedStyle: () => ({
    display: "block",
    visibility: "visible",
    opacity: "1",
    fontWeight: "400",
    fontStyle: "normal",
    textDecorationLine: "none",
    textDecoration: "none",
    color: "rgb(26, 26, 26)",
    backgroundColor: "rgba(0, 0, 0, 0)",
    fontSize: "14px",
    fontFamily: "sans-serif",
    verticalAlign: "baseline",
    textAlign: "left",
    lineHeight: "22px",
    marginTop: "0px",
    marginBottom: "0px",
    textIndent: "0px",
    whiteSpace: "normal",
  }),
};
const listIr = await extractFromDocument(
  { body: bodyNode },
  fakeWin,
  { cleanHtml: "", title: "", diagnostics: { externalImages: 0, strippedLinks: 0, strippedElements: 0 } }
);
const liRuns = listIr.blocks[0].items[0].runs;
assert.ok(liRuns.some((r) => r.type === "link" && r.href === "https://mail.10086.cn/"), "<li> 内直属 <a> 必须保留为 link");
assert.ok(liRuns.some((r) => r.type === "break"), "<li> 内直属 <br> 必须保留为 break");
assert.ok(liRuns.some((r) => r.type === "tab"), "<li> 内直属 Apple-tab-span 必须保留为 tab");

// Minor #5: 隐藏 <tbody> 内的行必须跳过，且按 thead → tbody → tfoot 顺序提取；直属 Apple-tab-span 不得丢失
function makeSectionNode(tag, childNodes = [], attrs = {}) {
  const n = makeNode(tag, attrs, childNodes);
  for (const c of childNodes) {
    c.parentElement = n;
    if (tag === "table" && c.tagName === "TR") c._table = n;
  }
  return n;
}
const hiddenTd = makeNode("td", {}, [makeText("隐藏行内容")]);
const hiddenTr = makeSectionNode("tr", [hiddenTd]);
const hiddenTbody = makeSectionNode("tbody", [hiddenTr], { "data-hidden": "1" });
const visTd = makeNode("td", {}, [makeText("可见正文行")]);
const visTr = makeSectionNode("tr", [visTd]);
const visTbody = makeSectionNode("tbody", [visTr]);
const footTd = makeNode("td", {}, [makeText("表尾行")]);
const footTr = makeSectionNode("tr", [footTd]);
const tfoot = makeSectionNode("tfoot", [footTr]);
const headTh = makeNode("th", {}, [makeText("表头行")]);
const headTr = makeSectionNode("tr", [headTh]);
const thead = makeSectionNode("thead", [headTr]);
// 故意把 tfoot 放在 thead 前，验证按 thead → tbody → tfoot 视觉顺序提取
const tblNode = makeSectionNode("table", [tfoot, hiddenTbody, visTbody, thead]);
for (const tr of [hiddenTr, visTr, footTr, headTr]) {
  tr.closest = (sel) => (sel === "table" ? tblNode : null);
}
tblNode.querySelectorAll = (sel) => (sel === "tr" ? [footTr, hiddenTr, visTr, headTr] : []);

const directTab = makeNode("span", { class: "Apple-tab-span" });
const tabDiv = makeNode("div", {}, [makeText("•"), directTab, makeText("条款")]);
const body2 = makeNode("body", {}, [tblNode, tabDiv]);
const fakeWin2 = {
  getComputedStyle: (el) => ({
    ...fakeWin.getComputedStyle(el),
    display: el.getAttribute?.("data-hidden") === "1" ? "none" : "block",
  }),
};
const m5Ir = await extractFromDocument(
  { body: body2 },
  fakeWin2,
  { cleanHtml: "", title: "", diagnostics: { externalImages: 0, strippedLinks: 0, strippedElements: 0 } }
);
const tblRows = m5Ir.blocks[0].rows;
assert.equal(tblRows.length, 3, "隐藏 <tbody> 内的行不应被导出");
assert.equal(tblRows[0].cells[0].blocks[0].runs[0].text, "表头行", "应优先输出 thead");
assert.equal(tblRows[1].cells[0].blocks[0].runs[0].text, "可见正文行", "其次输出 tbody");
assert.equal(tblRows[2].cells[0].blocks[0].runs[0].text, "表尾行", "最后输出 tfoot");
assert.ok(m5Ir.blocks[1].runs.some((r) => r.type === "tab"), "容器直属 Apple-tab-span 必须保留为 tab");

console.log("html-to-docx extractor unit tests passed");
