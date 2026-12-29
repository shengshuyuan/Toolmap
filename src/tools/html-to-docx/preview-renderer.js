/**
 * 基于 DocumentIR 安全渲染右栏白底 A4 纸面预览（所有用户文本均经过严格 HTML 转义）
 */

import { escapeHtml } from "../../shared/escape.js";
import { MARGIN_PRESETS } from "./ir-transform.js";
import { isSafeHref } from "./sanitizer.js";

/**
 * 过滤 CSS 字体名中的危险字符
 * @param {string} font
 * @returns {string}
 */
function safeCssFont(font) {
  return String(font || "").replace(/[;"'<>\\]/g, "").trim();
}

/**
 * @param {string | null | undefined} hex
 * @returns {string | null}
 */
function safeHex(hex) {
  if (!hex || typeof hex !== "string") return null;
  const clean = hex.replace(/^#/, "").trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `#${clean}` : null;
}

/**
 * @param {any} style
 * @returns {string}
 */
function buildRunStyle(style) {
  if (!style || typeof style !== "object") return "";
  /** @type {string[]} */
  const parts = [];
  if (style.bold) parts.push("font-weight:700");
  if (style.italic) parts.push("font-style:italic");
  if (style.underline && style.strike) parts.push("text-decoration:underline line-through");
  else if (style.underline) parts.push("text-decoration:underline");
  else if (style.strike) parts.push("text-decoration:line-through");
  const color = safeHex(style.color);
  if (color) parts.push(`color:${color}`);
  const bg = safeHex(style.backgroundColor);
  if (bg) parts.push(`background:${bg}`);
  if (typeof style.fontSizePt === "number" && Number.isFinite(style.fontSizePt)) {
    const pt = Math.max(6, Math.min(72, style.fontSizePt));
    parts.push(`font-size:${pt}pt`);
  }
  if (style.fontFamily) {
    const f = safeCssFont(style.fontFamily);
    if (f) parts.push(`font-family:'${f}',sans-serif`);
  }
  return parts.join(";");
}

/**
 * @param {any} style
 * @returns {string}
 */
function buildBlockStyle(style) {
  if (!style || typeof style !== "object") return "";
  /** @type {string[]} */
  const parts = [];
  if (style.align === "center" || style.align === "right" || style.align === "justify" || style.align === "left") {
    parts.push(`text-align:${style.align}`);
  }
  if (typeof style.lineHeight === "number" && Number.isFinite(style.lineHeight) && style.lineHeight >= 1 && style.lineHeight <= 3.5) {
    parts.push(`line-height:${style.lineHeight}`);
  }
  if (typeof style.marginTopPt === "number" && Number.isFinite(style.marginTopPt) && style.marginTopPt >= 0) {
    parts.push(`margin-top:${Math.min(72, style.marginTopPt)}pt`);
  }
  if (typeof style.marginBottomPt === "number" && Number.isFinite(style.marginBottomPt) && style.marginBottomPt >= 0) {
    parts.push(`margin-bottom:${Math.min(72, style.marginBottomPt)}pt`);
  }
  if (typeof style.firstLineChars === "number" && Number.isFinite(style.firstLineChars) && style.firstLineChars > 0) {
    const em = Number((style.firstLineChars / 100).toFixed(2));
    parts.push(`text-indent:${em}em`);
  } else if (typeof style.firstLinePt === "number" && Number.isFinite(style.firstLinePt) && style.firstLinePt > 0) {
    parts.push(`text-indent:${Math.min(120, style.firstLinePt)}pt`);
  }
  const bg = safeHex(style.backgroundColor);
  if (bg) parts.push(`background:${bg};padding:4px 8px;border-radius:4px`);
  return parts.join(";");
}

/**
 * @param {any[]} runs
 * @returns {string}
 */
function renderRuns(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return "&nbsp;";
  return runs
    .map((run) => {
      if (!run || typeof run !== "object") return "";
      if (run.type === "break") return "<br />";
      if (run.type === "tab") return '<span class="h2d-doc-tab">&emsp;&emsp;</span>';
      if (run.type === "inlineImage" && typeof run.dataUrl === "string" && /^data:image\//i.test(run.dataUrl)) {
        const alt = escapeHtml(run.alt || "");
        return `<img class="h2d-doc-inline-img" src="${escapeHtml(run.dataUrl)}" alt="${alt}" />`;
      }
      if (run.type === "link") {
        const inner = renderRuns(run.runs);
        if (isSafeHref(run.href)) {
          return `<a class="h2d-doc-link" href="${escapeHtml(run.href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
        }
        return inner;
      }
      if (run.type === "text") {
        const escaped = escapeHtml(run.text || "");
        const css = buildRunStyle(run.style);
        let content = run.style?.code ? `<code class="h2d-doc-code">${escaped}</code>` : escaped;
        if (run.style?.superscript) content = `<sup>${content}</sup>`;
        else if (run.style?.subscript) content = `<sub>${content}</sub>`;
        return css ? `<span style="${escapeHtml(css)}">${content}</span>` : content;
      }
      return "";
    })
    .join("");
}

/**
 * @param {any[]} blocks
 * @returns {string}
 */
function renderBlocks(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  return blocks
    .map((block) => {
      if (!block || typeof block !== "object") return "";
      if (block.type === "heading") {
        const lvl = Math.max(1, Math.min(6, Number(block.level) || 1));
        const css = buildBlockStyle(block.style);
        return `<h${lvl} class="h2d-doc-h h2d-doc-h${lvl}"${css ? ` style="${css}"` : ""}>${renderRuns(block.runs)}</h${lvl}>`;
      }
      if (block.type === "paragraph") {
        const css = buildBlockStyle(block.style);
        return `<p class="h2d-doc-p"${css ? ` style="${css}"` : ""}>${renderRuns(block.runs)}</p>`;
      }
      if (block.type === "divider") {
        return '<hr class="h2d-doc-hr" />';
      }
      if (block.type === "blockquote") {
        return `<blockquote class="h2d-doc-quote">${renderBlocks(block.blocks)}</blockquote>`;
      }
      if (block.type === "codeblock") {
        return `<pre class="h2d-doc-pre"><code>${escapeHtml(block.text || "")}</code></pre>`;
      }
      if (block.type === "list") {
        const tag = block.ordered ? "ol" : "ul";
        const items = (block.items || [])
          .map((/** @type {any} */ item) => {
            const sub = item.subBlocks ? renderBlocks(item.subBlocks) : "";
            return `<li>${renderRuns(item.runs)}${sub}</li>`;
          })
          .join("");
        return `<${tag} class="h2d-doc-list">${items}</${tag}>`;
      }
      if (block.type === "table") {
        const rows = (block.rows || [])
          .map((/** @type {any} */ row) => {
            const cells = (row.cells || [])
              .map((/** @type {any} */ cell) => {
                const tag = row.isHeader ? "th" : "td";
                const attrs = [];
                if (cell.colSpan > 1) attrs.push(`colspan="${Math.floor(cell.colSpan)}"`);
                if (cell.rowSpan > 1) attrs.push(`rowspan="${Math.floor(cell.rowSpan)}"`);
                const cellBg = safeHex(cell.style?.backgroundColor);
                const cellAlign = cell.style?.align;
                const styles = [];
                if (cellBg) styles.push(`background:${cellBg}`);
                if (cellAlign === "center" || cellAlign === "right" || cellAlign === "left") {
                  styles.push(`text-align:${cellAlign}`);
                }
                if (styles.length > 0) attrs.push(`style="${styles.join(";")}"`);
                return `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>${renderBlocks(cell.blocks)}</${tag}>`;
              })
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        return `<div class="h2d-doc-table-wrap"><table class="h2d-doc-table"><tbody>${rows}</tbody></table></div>`;
      }
      if (block.type === "image" && typeof block.dataUrl === "string" && /^data:image\//i.test(block.dataUrl)) {
        const align = block.align === "center" || block.align === "right" ? block.align : "left";
        const alt = escapeHtml(block.alt || "");
        return `<figure class="h2d-doc-fig" style="text-align:${align}"><img class="h2d-doc-img" src="${escapeHtml(block.dataUrl)}" alt="${alt}" /></figure>`;
      }
      if (block.type === "externalImage") {
        const label = block.alt ? `${block.alt}` : "未命名图片";
        const isHttpImg = isSafeHref(block.src) && /^https?:\/\//i.test(String(block.src).trim());
        const linkPart = isHttpImg
          ? ` <a class="h2d-doc-link" href="${escapeHtml(block.src)}" target="_blank" rel="noopener noreferrer">查看原图链接</a>`
          : "";
        return `<p class="h2d-doc-ext-img">[外链图片未打包：${escapeHtml(label)}]${linkPart}</p>`;
      }
      return "";
    })
    .join("");
}

/**
 * 将 DocumentIR 渲染为白底 A4 纸面预览 HTML 字符串
 * @param {any} ir
 * @param {{ marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean }} [options]
 * @returns {string}
 */
export function renderPreviewHtml(ir, options = {}) {
  const presetKey = options.marginPreset && options.marginPreset in MARGIN_PRESETS ? options.marginPreset : "standard";
  const pad = MARGIN_PRESETS[presetKey].previewPx;
  const fontClass = options.normalizeChinese ? " h2d-paper-sheet--zh" : "";
  return `<div class="h2d-paper-sheet${fontClass}" style="padding:${pad}px">${renderBlocks(ir?.blocks || [])}</div>`;
}
