/**
 * 隐藏无脚本沙箱 DOM 与计算样式提取器：输出不可变 DocumentIR
 */

import { isSafeHref } from "./sanitizer.js";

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
 * 解析 CSS 颜色字符串（rgb/rgba/hex/transparent）为 6 位大写 HEX
 * @param {string | null | undefined} cssColor
 * @returns {{ hex: string | null, transparent: boolean }}
 */
export function parseCssColorToHex(cssColor) {
  const raw = String(cssColor || "").trim().toLowerCase();
  if (!raw || raw === "transparent" || raw === "none" || raw === "inherit" || raw === "initial") {
    return { hex: null, transparent: true };
  }

  const hexMatch = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    return { hex: full.toUpperCase(), transparent: false };
  }

  const rgbMatch = raw.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  );
  if (!rgbMatch) {
    return { hex: null, transparent: true };
  }
  const alphaRaw = rgbMatch[4];
  if (alphaRaw !== undefined) {
    const alpha = alphaRaw.endsWith("%") ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw);
    if (!Number.isFinite(alpha) || alpha <= 0.01) {
      return { hex: null, transparent: true };
    }
  }
  const toHex = (/** @type {string} */ s) => {
    const n = Math.max(0, Math.min(255, Math.round(parseFloat(s))));
    return n.toString(16).padStart(2, "0").toUpperCase();
  };
  return {
    hex: `${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`,
    transparent: false,
  };
}

/**
 * 将 CSS px 字符串换算为 Word 磅值 pt（1px = 0.75pt）
 * @param {string | null | undefined} pxStr
 * @returns {number | null}
 */
export function pxToPt(pxStr) {
  const m = String(pxStr || "").trim().match(/^(-?[\d.]+)px$/i);
  if (!m) return null;
  const px = parseFloat(m[1]);
  if (!Number.isFinite(px) || px <= 0) return null;
  return Number((px * 0.75).toFixed(2));
}

/**
 * 判断 CSS font-weight 是否为加粗（>= 600 或 bold）
 * @param {string | null | undefined} fontWeight
 * @returns {boolean}
 */
export function isBoldWeight(fontWeight) {
  const w = String(fontWeight || "").trim().toLowerCase();
  if (w === "bold" || w === "bolder") return true;
  const num = parseInt(w, 10);
  return Number.isFinite(num) && num >= 600;
}

/**
 * 将浏览器 font-family 映射为 Word/WPS 友好字体名
 * @param {string | null | undefined} fontFamily
 * @returns {string | null}
 */
export function normalizeFontFamily(fontFamily) {
  const raw = String(fontFamily || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.includes("yahei") || lower.includes("微软雅黑")) return "微软雅黑";
  if (lower.includes("songti") || lower.includes("simsun") || lower.includes("noto serif sc") || lower.includes("宋体")) return "宋体";
  if (lower.includes("heiti") || lower.includes("simhei") || lower.includes("黑体")) return "黑体";
  if (lower.includes("kaiti") || lower.includes("楷体")) return "楷体";
  if (lower.includes("fangsong") || lower.includes("仿宋")) return "仿宋";
  if (lower.includes("pingfang") || lower.includes("hiragino")) return "微软雅黑";
  if (lower.includes("consolas") || lower.includes("menlo") || lower.includes("monaco") || lower.includes("courier") || lower.includes("monospace")) {
    return "Consolas";
  }
  const first = raw.split(",")[0].replace(/^["'\s]+|["'\s]+$/g, "");
  if (!first || /^(sans-serif|serif|system-ui|-apple-system|blinkmacsystemfont|ui-sans-serif)$/i.test(first)) {
    return null;
  }
  return first;
}

/**
 * 解码 data:image/*;base64,... 为二进制字节
 * @param {string} dataUrl
 * @returns {{ mime: string, bytes: Uint8Array } | null}
 */
export function parseDataImageUrl(dataUrl) {
  const match = String(dataUrl || "").trim().match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, "");
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { mime, bytes };
  } catch {
    return null;
  }
}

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
 * 将任意浏览器可读 dataURL / SVG 栅格化为 PNG（确保老版 Word/WPS 兼容）
 * @param {string} dataUrl
 * @param {number} fallbackW
 * @param {number} fallbackH
 * @returns {Promise<{ bytes: Uint8Array, mime: string, dataUrl: string, widthPx: number, heightPx: number } | null>}
 */
async function rasterizeDataUrlToPng(dataUrl, fallbackW, fallbackH) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, Math.round(img.naturalWidth || fallbackW || 300));
      const h = Math.max(1, Math.round(img.naturalHeight || fallbackH || 150));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      try {
        const pngUrl = canvas.toDataURL("image/png");
        const parsed = parseDataImageUrl(pngUrl);
        if (!parsed) {
          resolve(null);
          return;
        }
        resolve({ bytes: parsed.bytes, mime: "image/png", dataUrl: pngUrl, widthPx: w, heightPx: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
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
     * 解析 <img> 或 <svg> 为可嵌入图片块/行内片段
     * @param {Element} el
     */
    async function extractImageAsset(el) {
      const tag = el.tagName.toLowerCase();
      const rect = el.getBoundingClientRect();
      if (tag === "img") {
        const extSrc = el.getAttribute("data-h2d-ext-src");
        if (extSrc) {
          return {
            kind: "external",
            alt: el.getAttribute("alt") || "",
            src: extSrc,
          };
        }
        const src = el.getAttribute("src") || "";
        const parsed = parseDataImageUrl(src);
        if (!parsed) return null;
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
        if (!png) return null;
        return { kind: "embedded", ...png, alt: el.getAttribute("alt") || "" };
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
        if (!png) return null;
        return { kind: "embedded", ...png, alt: el.getAttribute("aria-label") || "矢量图形" };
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
          return [
            {
              type: "text",
              text: `[外链图片未打包：${label}]`,
              style: { italic: true, color: "777777" },
            },
          ];
        }
        return [];
      }

      if (tag === "a") {
        const href = el.getAttribute("href") || "";
        const innerRuns = await collectRuns(el, el);
        if (innerRuns.length === 0) return [];
        if (isSafeHref(href)) {
          return [{ type: "link", href: href.trim(), runs: innerRuns }];
        }
        return innerRuns;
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
          // 跳过标签间纯格式化换行空格（前后无内容时）
          if (text === " " && runs.length === 0) continue;
          runs.push({
            type: "text",
            text,
            style: extractRunStyle(styleOwner, styleOwner.tagName.toLowerCase()),
          });
          continue;
        }

        if (child.nodeType !== 1) continue;
        const el = /** @type {Element} */ (child);
        runs.push(...(await collectElementRuns(el)));
      }

      // 清理首尾纯普通空格（不触碰 \u00a0 不间断空格）
      while (runs.length > 0 && runs[0].type === "text" && runs[0].text === " ") {
        runs.shift();
      }
      while (runs.length > 0 && runs[runs.length - 1].type === "text" && runs[runs.length - 1].text === " ") {
        runs.pop();
      }
      return runs;
    }

    /**
     * 判断容器内是否包含直接或间接块级子元素
     * @param {Element} el
     * @returns {boolean}
     */
    function hasBlockChildren(el) {
      for (const child of Array.from(el.children)) {
        const tag = child.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag)) continue;
        if (BLOCK_TAGS.has(tag)) return true;
        const disp = getCS(child).display;
        if (disp === "block" || disp === "flex" || disp === "grid" || disp === "table" || disp === "list-item") {
          return true;
        }
      }
      return false;
    }

    /**
     * 提取列表（支持嵌套多级）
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
        // 将 li 中的嵌套子列表拆出，主体文字留在 runs 中
        const tempRuns = [];
        for (const n of Array.from(child.childNodes)) {
          if (n.nodeType === 1) {
            const subEl = /** @type {Element} */ (n);
            const subTag = subEl.tagName.toLowerCase();
            if ((subTag === "ul" || subTag === "ol") && !isHiddenElement(subEl)) {
              subBlocks.push(await extractList(subEl, level + 1));
              continue;
            }
          }
          if (n.nodeType === 3) {
            const text = normalizeHtmlWhitespace(n.nodeValue || "");
            if (text && text !== " ") {
              tempRuns.push({ type: "text", text, style: extractRunStyle(child, "li") });
            }
          } else if (n.nodeType === 1) {
            const subEl = /** @type {Element} */ (n);
            const subTag = subEl.tagName.toLowerCase();
            if (SKIP_TAGS.has(subTag) || isHiddenElement(subEl)) continue;
            if ((subTag === "p" || subTag === "div") && tempRuns.length > 0) {
              tempRuns.push({ type: "break" });
            }
            tempRuns.push(...(await collectElementRuns(subEl)));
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
     * 提取表格（支持 thead/tbody/tfoot 与 colspan/rowspan）
     * @param {Element} tableEl
     */
    async function extractTable(tableEl) {
      stats.tables += 1;
      /** @type {any[]} */
      const rows = [];
      const rowEls = Array.from(tableEl.querySelectorAll("tr")).filter(
        (tr) => tr.closest("table") === tableEl && !isHiddenElement(tr)
      );
      for (const tr of rowEls) {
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
        const trimmed = pendingInline.filter((r) => !(r.type === "text" && r.text === " "));
        if (trimmed.length > 0) {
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
          if (!firstHeadingText && level === 1) {
            firstHeadingText = (el.textContent || "").trim();
          }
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
          const inner = await extractChildrenBlocks(el);
          blocks.push({ type: "blockquote", style: extractBlockStyle(el), blocks: inner });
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

        if (tag === "img" || tag === "svg") {
          flushInline();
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

        if (BLOCK_TAGS.has(tag)) {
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

        // 行内元素
        if (tag === "br") {
          pendingInline.push({ type: "break" });
        } else if (tag === "a") {
          const href = el.getAttribute("href") || "";
          const innerRuns = await collectRuns(el, el);
          if (innerRuns.length > 0) {
            if (isSafeHref(href)) pendingInline.push({ type: "link", href: href.trim(), runs: innerRuns });
            else pendingInline.push(...innerRuns);
          }
        } else {
          pendingInline.push(...(await collectRuns(el, el)));
        }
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
