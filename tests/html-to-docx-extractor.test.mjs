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

console.log("html-to-docx extractor unit tests passed");
