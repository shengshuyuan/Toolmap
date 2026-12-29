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
// Important #5: 拒绝畸形/含换行空格的伪 http(s) URL
assert.equal(isSafeHref("http:foo"), false);
assert.equal(isSafeHref("https:alert(1)"), false);
assert.equal(isSafeHref("https://"), false);
assert.equal(isSafeHref("http://example.com/a b\nc"), false);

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
const svgImgEl = makeEl("image", { href: "https://cdn.example.com/svg.png", "xlink:href": "https://cdn.example.com/svg2.png" });
const styleEl = makeEl("style", {}, [], "body{background:url(/images/bg.png);color:#333}");
const noscriptEl = makeEl("noscript", {}, []);
const deadImgEl = makeEl("img", { src: "https://cdn.example.com/dead.png" });
deadImgEl.parentNode = noscriptEl;
const titleEl = makeEl("title", {}, [], "139邮箱用户协议");

const all = [titleEl, scriptEl, extCssEl, badLinkEl, goodLinkEl, extImgEl, dataImgEl, svgImgEl, styleEl, noscriptEl, deadImgEl];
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
assert.equal(svgImgEl.getAttribute("href"), null, "SVG 外部 image href 必须清除");
assert.equal(svgImgEl.getAttribute("xlink:href"), null, "SVG 外部 xlink:href 必须清除");
assert.ok(!styleEl.textContent.includes("/images/bg.png"), "style 中相对路径 url() 必须清除");
assert.equal(result.diagnostics.externalImages, 1, "已移除 noscript 内的后代 img 不应计入 externalImages");
assert.equal(result.diagnostics.strippedLinks, 1);
assert.ok(result.diagnostics.strippedElements >= 2);

console.log("html-to-docx sanitizer tests passed");
