/**
 * 隐藏无脚本沙箱 DOM 与计算样式提取器：输出不可变 DocumentIR
 */

import { isSafeHref } from "./sanitizer.js";
import {
  parseCssColorToHex,
  pxToPt,
  isBoldWeight,
  normalizeFontFamily,
  parseDataImageUrl,
  rasterizeDataUrlToPng,
} from "./style-utils.js";

export { parseCssColorToHex, pxToPt, isBoldWeight, normalizeFontFamily, parseDataImageUrl };

const BASE_RESET_STYLE = `<style data-h2d-base>
html, body {
  background: #ffffff;
  color: #1a1a1a;
  font-family: "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  margin: 0;
  padding: 0;
}
</style>`;

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "dd", "details", "dialog",
  "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main",
  "nav", "ol", "p", "pre", "section", "table", "ul",
]);

const SKIP_TAGS = new Set(["script", "style", "meta", "link", "title", "head", "noscript", "template"]);

/**
 * 将基础白纸 reset 注入到清洗后 HTML 的 <head> 首位
 * @param {string} cleanHtml
 * @returns {string}
 */
function injectBaseStyle(cleanHtml) {
  if (/<head\b[^>]*>/i.test(cleanHtml)) {
    return cleanHtml.replace(/<head\b[^>]*>/i, (m) => `${m}\n${BASE_RESET_STYLE}\n`);
  }
  return `<!doctype html><html><head>${BASE_RESET_STYLE}</head><body>${cleanHtml}</body></html>`;
}

/**
 * 从已挂载的沙箱 Document/Window 中提取不可变 DocumentIR（纯 DOM 遍历，可在单测中直接调用）
 * @param {any} doc
 * @param {any} win
 * @param {{ cleanHtml: string, title: string, diagnostics: { externalImages: number, strippedLinks: number, strippedElements: number } }} sanitized
 * @returns {Promise<any>}
 */
export async function extractFromDocument(doc, win, sanitized) {
  if (!doc || !win || !doc.body) {
    throw new Error("沙箱预览初始化失败，请重试");
  }

  const hiddenCounter = { count: 0 };
  const failedImageCounter = { count: 0 };
  const stats = { paragraphs: 0, headings: 0, tables: 0, lists: 0, images: 0 };
  /** @type {string} */
  let firstHeadingText = "";

  /**
   * @param {Element} el
   * @returns {CSSStyleDeclaration}
   */
  const getCS = (el) => win.getComputedStyle(el);

  /**
   * @param {Element} el
   * @returns {boolean}
   */
  function isHiddenElement(el) {
    const cs = getCS(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0) {
      if ((el.textContent || "").trim().length > 0) {
        hiddenCounter.count += 1;
      }
      return true;
    }
    return false;
  }

  /**
   * @param {Element} el
   * @returns {boolean}
   */
  function isBlockDisplay(el) {
    const tag = el.tagName.toLowerCase();
    if (BLOCK_TAGS.has(tag)) return true;
    const disp = getCS(el).display;
    return disp === "block" || disp === "flex" || disp === "grid" || disp === "table" || disp === "list-item";
  }

  /**
   * @param {Element} el
   * @param {string} tag
   * @returns {any}
   */
  function extractRunStyle(el, tag) {
    const cs = getCS(el);
    /** @type {any} */
    const style = {};
    if (isBoldWeight(cs.fontWeight)) style.bold = true;
    if (cs.fontStyle === "italic" || cs.fontStyle === "oblique") style.italic = true;
    const dec = `${cs.textDecorationLine || ""} ${cs.textDecoration || ""}`.toLowerCase();
    if (dec.includes("underline")) style.underline = true;
    if (dec.includes("line-through")) style.strike = true;

    const color = parseCssColorToHex(cs.color);
    if (!color.transparent && color.hex) style.color = color.hex;

    const bg = parseCssColorToHex(cs.backgroundColor);
    if (!bg.transparent && bg.hex && bg.hex !== "FFFFFF") {
      style.backgroundColor = bg.hex;
    }

    const pt = pxToPt(cs.fontSize);
    if (pt !== null) style.fontSizePt = pt;

    const font = normalizeFontFamily(cs.fontFamily);
    if (font) style.fontFamily = font;

    if (tag === "sup" || cs.verticalAlign === "super") style.superscript = true;
    if (tag === "sub" || cs.verticalAlign === "sub") style.subscript = true;
    if (tag === "code" || tag === "kbd" || tag === "samp") style.code = true;
    return style;
  }

  /**
   * @param {Element} el
   * @returns {any}
   */
  function extractBlockStyle(el) {
    const cs = getCS(el);
    /** @type {any} */
    const style = {};
    const align = String(cs.textAlign || "").toLowerCase();
    if (align === "center" || align === "right" || align === "justify") {
      style.align = align;
    } else if (align === "start" || align === "left") {
      style.align = "left";
    }

    const fontSizePx = parseFloat(cs.fontSize) || 14;
    const lhPx = parseFloat(cs.lineHeight);
    if (Number.isFinite(lhPx) && lhPx > 0 && fontSizePx > 0) {
      const ratio = Number((lhPx / fontSizePx).toFixed(2));
      if (ratio >= 1 && ratio <= 3.5) style.lineHeight = ratio;
    }

    const mt = pxToPt(cs.marginTop);
    const mb = pxToPt(cs.marginBottom);
    if (mt !== null && mt > 0) style.marginTopPt = mt;
    if (mb !== null && mb > 0) style.marginBottomPt = mb;

    const indent = pxToPt(cs.textIndent);
    if (indent !== null && indent > 0) style.firstLinePt = indent;

    const bg = parseCssColorToHex(cs.backgroundColor);
    if (!bg.transparent && bg.hex && bg.hex !== "FFFFFF") {
      style.backgroundColor = bg.hex;
    }
    return style;
  }

  /**
   * 规范化普通空白（保留 \u00a0 不间断空格与 \u3000 全角空格）
   * @param {string} text
   * @returns {string}
   */
  function normalizeHtmlWhitespace(text) {
    return text.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ");
  }

  /**
   * 将含 \t 的文本节点（如 white-space: pre）拆分为 text + tab runs
   * @param {string} text
   * @param {any} style
   * @returns {any[]}
   */
  function splitTextWithTabs(text, style) {
    if (!text.includes("\t")) return [{ type: "text", text, style }];
    /** @type {any[]} */
    const out = [];
    const parts = text.split("\t");
    parts.forEach((part, idx) => {
      if (idx > 0) out.push({ type: "tab" });
      if (part.length > 0) out.push({ type: "text", text: part, style });
    });
    return out;
  }

  /**
   * 解析 <img> 或 <svg> 为可嵌入图片块/行内片段（支持非 base64 SVG dataURL，失败计入诊断）
   * @param {Element} el
   */
  async function extractImageAsset(el) {
    const tag = el.tagName.toLowerCase();
    const rect = el.getBoundingClientRect();
    if (tag === "img") {
      const extSrc = el.getAttribute("data-h2d-ext-src");
      if (extSrc) {
        return { kind: "external", alt: el.getAttribute("alt") || "", src: extSrc };
      }
      const src = (el.getAttribute("src") || "").trim();
      if (!src) return null;

      const parsed = parseDataImageUrl(src);
      if (parsed) {
        if (parsed.mime === "image/png" || parsed.mime === "image/jpeg" || parsed.mime === "image/jpg") {
          const imgEl = /** @type {HTMLImageElement} */ (el);
          return {
            kind: "embedded",
            bytes: parsed.bytes,
            mime: parsed.mime === "image/jpg" ? "image/jpeg" : parsed.mime,
            dataUrl: src,
            widthPx: Math.round(imgEl.naturalWidth || rect.width || 300),
            heightPx: Math.round(imgEl.naturalHeight || rect.height || 180),
            alt: el.getAttribute("alt") || "",
          };
        }
        const png = await rasterizeDataUrlToPng(src, rect.width, rect.height);
        if (png) return { kind: "embedded", ...png, alt: el.getAttribute("alt") || "" };
        failedImageCounter.count += 1;
        return null;
      }

      if (/^data:image\/svg\+xml/i.test(src)) {
        const png = await rasterizeDataUrlToPng(src, rect.width, rect.height);
        if (png) return { kind: "embedded", ...png, alt: el.getAttribute("alt") || "" };
        failedImageCounter.count += 1;
        return null;
      }

      failedImageCounter.count += 1;
      return null;
    }

    if (tag === "svg") {
      const clone = /** @type {SVGElement} */ (el.cloneNode(true));
      const w = Math.max(16, Math.round(rect.width || parseFloat(el.getAttribute("width") || "300") || 300));
      const h = Math.max(16, Math.round(rect.height || parseFloat(el.getAttribute("height") || "150") || 150));
      if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(w));
      clone.setAttribute("height", String(h));
      const svgStr = new XMLSerializer().serializeToString(clone);
      const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
      const png = await rasterizeDataUrlToPng(svgDataUrl, w, h);
      if (png) return { kind: "embedded", ...png, alt: el.getAttribute("aria-label") || "矢量图形" };
      failedImageCounter.count += 1;
      return null;
    }
    return null;
  }

  /**
   * 将单个行内元素（a/br/Apple-tab-span/img/svg/普通行内元素）转为 runs 数组
   * @param {Element} el
   * @returns {Promise<any[]>}
   */
  async function collectElementRuns(el) {
    const tag = el.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag) || isHiddenElement(el)) return [];
    if (tag === "br") return [{ type: "break" }];
    if (el.classList.contains("Apple-tab-span")) return [{ type: "tab" }];

    if (tag === "img" || tag === "svg") {
      const asset = await extractImageAsset(el);
      if (asset && asset.kind === "embedded") {
        stats.images += 1;
        return [
          {
            type: "inlineImage",
            bytes: asset.bytes,
            mime: asset.mime,
            dataUrl: asset.dataUrl,
            widthPx: asset.widthPx,
            heightPx: asset.heightPx,
            alt: asset.alt,
          },
        ];
      }
      if (asset && asset.kind === "external") {
        const label = asset.alt ? asset.alt : "未命名图片";
        return [{ type: "text", text: `[外链图片未打包：${label}]`, style: { italic: true, color: "777777" } }];
      }
      return [];
    }

    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const innerRuns = await collectRuns(el, el);
      if (innerRuns.length === 0) return [];
      return isSafeHref(href) ? [{ type: "link", href: href.trim(), runs: innerRuns }] : innerRuns;
    }

    return collectRuns(el, el);
  }

  /**
   * 收集行内子节点为 runs 数组
   * @param {Node} node
   * @param {Element} styleOwner
   * @returns {Promise<any[]>}
   */
  async function collectRuns(node, styleOwner) {
    /** @type {any[]} */
    const runs = [];

    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const raw = child.nodeValue || "";
        if (!raw) continue;
        const parentCs = getCS(styleOwner);
        const isPre = /pre/i.test(parentCs.whiteSpace || "");
        const text = isPre ? raw : normalizeHtmlWhitespace(raw);
        if (!text) continue;
        if (text === " " && runs.length === 0) continue;
        const style = extractRunStyle(styleOwner, styleOwner.tagName.toLowerCase());
        runs.push(...(isPre ? splitTextWithTabs(text, style) : [{ type: "text", text, style }]));
        continue;
      }

      if (child.nodeType !== 1) continue;
      runs.push(...(await collectElementRuns(/** @type {Element} */ (child))));
    }

    while (runs.length > 0 && runs[0].type === "text" && runs[0].text === " ") runs.shift();
    while (runs.length > 0 && runs[runs.length - 1].type === "text" && runs[runs.length - 1].text === " ") runs.pop();
    return runs;
  }

  /**
   * 判断容器内是否包含块级子元素
   * @param {Element} el
   * @returns {boolean}
   */
  function hasBlockChildren(el) {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag)) continue;
      if (isBlockDisplay(child)) return true;
    }
    return false;
  }

  /**
   * 提取列表（支持嵌套多级，保留直属链接/图片/换行/制表符）
   * @param {Element} listEl
   * @param {number} level
   */
  async function extractList(listEl, level) {
    stats.lists += 1;
    const ordered = listEl.tagName.toLowerCase() === "ol";
    /** @type {any[]} */
    const items = [];
    for (const child of Array.from(listEl.children)) {
      if (child.tagName.toLowerCase() !== "li" || isHiddenElement(child)) continue;
      /** @type {any[]} */
      const subBlocks = [];
      /** @type {any[]} */
      const tempRuns = [];
      for (const n of Array.from(child.childNodes)) {
        if (n.nodeType === 1) {
          const subEl = /** @type {Element} */ (n);
          const subTag = subEl.tagName.toLowerCase();
          if ((subTag === "ul" || subTag === "ol") && !isHiddenElement(subEl)) {
            subBlocks.push(await extractList(subEl, level + 1));
            continue;
          }
          if (SKIP_TAGS.has(subTag) || isHiddenElement(subEl)) continue;
          if ((subTag === "p" || subTag === "div") && tempRuns.length > 0) {
            tempRuns.push({ type: "break" });
          }
          tempRuns.push(...(await collectElementRuns(subEl)));
        } else if (n.nodeType === 3) {
          const text = normalizeHtmlWhitespace(n.nodeValue || "");
          if (text && text !== " ") {
            tempRuns.push({ type: "text", text, style: extractRunStyle(child, "li") });
          }
        }
      }
      items.push({
        runs: tempRuns,
        subBlocks: subBlocks.length > 0 ? subBlocks : undefined,
      });
    }
    return { type: "list", ordered, level, items };
  }

  /**
   * 提取表格（按 thead → tbody → tfoot 视觉顺序，自动过滤隐藏行组）
   * @param {Element} tableEl
   */
  async function extractTable(tableEl) {
    stats.tables += 1;
    /** @type {Element[]} */
    const orderedRowEls = [];
    const directChildren = Array.from(tableEl.children || []);
    const sectionOrder = ["thead", "tbody", "tfoot"];
    const hasSections = directChildren.some((c) => sectionOrder.includes(c.tagName.toLowerCase()));

    if (hasSections) {
      for (const secTag of sectionOrder) {
        for (const child of directChildren) {
          if (child.tagName.toLowerCase() !== secTag) continue;
          if (isHiddenElement(child)) continue;
          for (const tr of Array.from(child.children || [])) {
            if (tr.tagName.toLowerCase() === "tr" && !isHiddenElement(tr)) {
              orderedRowEls.push(tr);
            }
          }
        }
      }
      for (const child of directChildren) {
        if (child.tagName.toLowerCase() === "tr" && !isHiddenElement(child)) {
          orderedRowEls.push(child);
        }
      }
    } else {
      const queried = Array.from(tableEl.querySelectorAll("tr")).filter(
        (tr) => tr.closest("table") === tableEl && !isHiddenElement(tr)
      );
      orderedRowEls.push(...queried);
    }

    /** @type {any[]} */
    const rows = [];
    for (const tr of orderedRowEls) {
      const cellEls = Array.from(tr.children).filter(
        (c) => (c.tagName.toLowerCase() === "td" || c.tagName.toLowerCase() === "th") && !isHiddenElement(c)
      );
      if (cellEls.length === 0) continue;
      const isHeader =
        tr.parentElement?.tagName.toLowerCase() === "thead" ||
        cellEls.every((c) => c.tagName.toLowerCase() === "th");
      /** @type {any[]} */
      const cells = [];
      for (const td of cellEls) {
        const tdEl = /** @type {HTMLTableCellElement} */ (td);
        const cellBlocks = await extractChildrenBlocks(tdEl);
        const cellStyle = extractBlockStyle(tdEl);
        cells.push({
          colSpan: Math.max(1, tdEl.colSpan || 1),
          rowSpan: Math.max(1, tdEl.rowSpan || 1),
          style: cellStyle,
          blocks: cellBlocks.length > 0 ? cellBlocks : [{ type: "paragraph", style: cellStyle, runs: [] }],
        });
      }
      rows.push({ isHeader, cells });
    }
    return { type: "table", rows };
  }

  /**
   * 提取容器内所有子节点为 blocks 数组
   * @param {Element} container
   * @returns {Promise<any[]>}
   */
  async function extractChildrenBlocks(container) {
    /** @type {any[]} */
    const blocks = [];
    /** @type {any[]} */
    let pendingInline = [];

    const flushInline = () => {
      if (pendingInline.length === 0) return;
      const meaningful = pendingInline.filter((r) => !(r.type === "text" && r.text === " "));
      if (meaningful.length > 0) {
        stats.paragraphs += 1;
        blocks.push({
          type: "paragraph",
          style: extractBlockStyle(container),
          runs: pendingInline,
        });
      }
      pendingInline = [];
    };

    for (const child of Array.from(container.childNodes)) {
      if (child.nodeType === 3) {
        const text = normalizeHtmlWhitespace(child.nodeValue || "");
        if (text.trim().length > 0 || text.includes("\u00a0")) {
          pendingInline.push({
            type: "text",
            text,
            style: extractRunStyle(container, container.tagName.toLowerCase()),
          });
        }
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = /** @type {Element} */ (child);
      const tag = el.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag) || isHiddenElement(el)) continue;

      if (/^h[1-6]$/.test(tag)) {
        flushInline();
        const level = parseInt(tag[1], 10);
        const runs = await collectRuns(el, el);
        if (!firstHeadingText && level === 1) firstHeadingText = (el.textContent || "").trim();
        stats.headings += 1;
        blocks.push({ type: "heading", level, style: extractBlockStyle(el), runs });
        continue;
      }

      if (tag === "hr") {
        flushInline();
        blocks.push({ type: "divider" });
        continue;
      }

      if (tag === "pre") {
        flushInline();
        blocks.push({ type: "codeblock", text: (el.textContent || "").replace(/\r\n?/g, "\n") });
        continue;
      }

      if (tag === "blockquote") {
        flushInline();
        blocks.push({ type: "blockquote", style: extractBlockStyle(el), blocks: await extractChildrenBlocks(el) });
        continue;
      }

      if (tag === "ul" || tag === "ol") {
        flushInline();
        blocks.push(await extractList(el, 0));
        continue;
      }

      if (tag === "table") {
        flushInline();
        blocks.push(await extractTable(el));
        continue;
      }

      if ((tag === "img" || tag === "svg") && pendingInline.length === 0) {
        const asset = await extractImageAsset(el);
        if (asset && asset.kind === "embedded") {
          stats.images += 1;
          blocks.push({
            type: "image",
            bytes: asset.bytes,
            mime: asset.mime,
            dataUrl: asset.dataUrl,
            widthPx: asset.widthPx,
            heightPx: asset.heightPx,
            alt: asset.alt,
            align: extractBlockStyle(container).align || "left",
          });
        } else if (asset && asset.kind === "external") {
          blocks.push({ type: "externalImage", alt: asset.alt, src: asset.src });
        }
        continue;
      }

      if (tag === "p") {
        flushInline();
        const runs = await collectRuns(el, el);
        stats.paragraphs += 1;
        blocks.push({ type: "paragraph", style: extractBlockStyle(el), runs });
        continue;
      }

      if (isBlockDisplay(el) && !el.classList.contains("Apple-tab-span")) {
        flushInline();
        if (hasBlockChildren(el)) {
          blocks.push(...(await extractChildrenBlocks(el)));
        } else {
          const runs = await collectRuns(el, el);
          if (runs.length > 0) {
            stats.paragraphs += 1;
            blocks.push({ type: "paragraph", style: extractBlockStyle(el), runs });
          }
        }
        continue;
      }

      pendingInline.push(...(await collectElementRuns(el)));
    }

    flushInline();
    return blocks;
  }

  const blocks = await extractChildrenBlocks(doc.body);
  /** @type {Array<{ code: string, message: string, count: number }>} */
  const warnings = [];
  if (hiddenCounter.count > 0) {
    warnings.push({
      code: "hidden-elements",
      count: hiddenCounter.count,
      message: `已自动跳过 ${hiddenCounter.count} 处隐藏元素（display:none / hidden）`,
    });
  }
  if (sanitized.diagnostics.externalImages > 0) {
    warnings.push({
      code: "external-images",
      count: sanitized.diagnostics.externalImages,
      message: `发现 ${sanitized.diagnostics.externalImages} 张外链图片，纯本地模式无法打包，已保留文字与链接提示`,
    });
  }
  if (failedImageCounter.count > 0) {
    warnings.push({
      code: "failed-images",
      count: failedImageCounter.count,
      message: `${failedImageCounter.count} 张内嵌图片或 SVG 无法解码，已自动跳过`,
    });
  }
  if (sanitized.diagnostics.strippedLinks > 0) {
    warnings.push({
      code: "stripped-links",
      count: sanitized.diagnostics.strippedLinks,
      message: `已将 ${sanitized.diagnostics.strippedLinks} 处无效/脚本链接降级为普通文字`,
    });
  }

  return {
    meta: {
      title: sanitized.title || firstHeadingText || "",
      stats,
      warnings,
    },
    blocks,
  };
}

/**
 * 在隐藏无脚本沙箱中渲染并提取计算样式，生成不可变 DocumentIR
 * @param {{ cleanHtml: string, title: string, diagnostics: { externalImages: number, strippedLinks: number, strippedElements: number } }} sanitized
 * @returns {Promise<any>}
 */
export async function extractDocumentIR(sanitized) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:-9999px;top:0;width:794px;height:1px;border:0;visibility:hidden;pointer-events:none;";
  document.body.appendChild(iframe);

  try {
    await new Promise((resolve) => {
      let settled = false;
      /** @type {number | undefined} */
      let timerId;
      const done = () => {
        if (settled) return;
        settled = true;
        if (timerId !== undefined) window.clearTimeout(timerId);
        resolve(undefined);
      };
      iframe.addEventListener("load", done, { once: true });
      timerId = window.setTimeout(done, 5000);
      iframe.srcdoc = injectBaseStyle(sanitized.cleanHtml);
    });

    return await extractFromDocument(iframe.contentDocument, iframe.contentWindow, sanitized);
  } finally {
    iframe.remove();
  }
}
