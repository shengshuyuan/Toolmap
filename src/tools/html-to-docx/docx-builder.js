/**
 * 纯函数标准 OOXML .docx 生成器（零 DOM 依赖，可直接在 Node.js 单测）
 */

import { buildZipBytes } from "../../shared/zip.js";
import { applyExportOptions, MARGIN_PRESETS } from "./ir-transform.js";
import { safeDocxFilename } from "./encoding.js";
import { isSafeHref } from "./sanitizer.js";

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const A4_WIDTH_TWIPS = 11906;
const A4_HEIGHT_TWIPS = 16838;
const TWIPS_PER_EMU = 635;
const PX_TO_EMU = 9525;

// 剥离 XML 1.0 非法控制字符（保留 \t \n \r）
const ILLEGAL_XML_CTRL = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g;

/**
 * XML 转义并剥离 XML 1.0 非法控制字符
 * @param {string} str
 * @returns {string}
 */
export function escapeXml(str) {
  return String(str ?? "")
    .replace(ILLEGAL_XML_CTRL, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * @param {string | null | undefined} hex
 * @returns {string | null}
 */
function cleanHex(hex) {
  if (!hex || typeof hex !== "string") return null;
  const c = hex.replace(/^#/, "").trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(c) ? c : null;
}

/**
 * @param {string | undefined} align
 * @returns {string | null}
 */
function mapAlign(align) {
  if (align === "center" || align === "right" || align === "left") return align;
  if (align === "justify") return "both";
  return null;
}

/**
 * 生成标准 styles.xml（含中文字体 eastAsia 回退与标题大纲级别）
 * @returns {string}
 */
function buildStylesXml() {
  const eastAsia = "微软雅黑";
  const ascii = "Calibri";
  const headingSpecs = [
    { id: "Heading1", name: "heading 1", outline: 0, sz: 36, before: 240, after: 140 },
    { id: "Heading2", name: "heading 2", outline: 1, sz: 30, before: 220, after: 120 },
    { id: "Heading3", name: "heading 3", outline: 2, sz: 26, before: 180, after: 100 },
    { id: "Heading4", name: "heading 4", outline: 3, sz: 24, before: 160, after: 80 },
    { id: "Heading5", name: "heading 5", outline: 4, sz: 22, before: 140, after: 80 },
    { id: "Heading6", name: "heading 6", outline: 5, sz: 21, before: 120, after: 60 },
  ];

  const headingsXml = headingSpecs
    .map(
      (h) => `  <w:style w:type="paragraph" w:styleId="${h.id}">
    <w:name w:val="${h.name}"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="${h.before}" w:after="${h.after}" w:line="300" w:lineRule="auto"/>
      <w:outlineLvl w:val="${h.outline}"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:bCs/>
      <w:sz w:val="${h.sz}"/>
      <w:szCs w:val="${h.sz}"/>
    </w:rPr>
  </w:style>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${ascii}" w:hAnsi="${ascii}" w:eastAsia="${eastAsia}" w:cs="${ascii}"/>
        <w:sz w:val="21"/>
        <w:szCs w:val="21"/>
        <w:lang w:val="en-US" w:eastAsia="zh-CN"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="120" w:line="320" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
${headingsXml}
  <w:style w:type="character" w:styleId="Hyperlink">
    <w:name w:val="Hyperlink"/>
    <w:rPr>
      <w:color w:val="1385EE"/>
      <w:u w:val="single"/>
    </w:rPr>
  </w:style>
</w:styles>`;
}

/**
 * 生成多级无序(numId=1)与若干独立有序(numId=2..N)列表编号定义，保证每个独立 <ol> 从 1. 重置
 * @param {number[]} orderedNumIds
 * @returns {string}
 */
function buildNumberingXml(orderedNumIds) {
  const bullets = ["•", "◦", "▪", "•", "◦", "▪"];
  const bulletLvls = bullets
    .map(
      (sym, lvl) => `    <w:lvl w:ilvl="${lvl}">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="${sym}"/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="${720 * (lvl + 1)}" w:hanging="360"/></w:pPr>
    </w:lvl>`
    )
    .join("\n");

  const decimalLvls = [0, 1, 2, 3, 4, 5]
    .map(
      (lvl) => `    <w:lvl w:ilvl="${lvl}">
      <w:start w:val="1"/>
      <w:numFmt w:val="decimal"/>
      <w:lvlText w:val="%${lvl + 1}."/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="${720 * (lvl + 1)}" w:hanging="360"/></w:pPr>
    </w:lvl>`
    )
    .join("\n");

  const orderedNumsXml = (orderedNumIds.length > 0 ? orderedNumIds : [2])
    .map(
      (numId) => `  <w:num w:numId="${numId}">
    <w:abstractNumId w:val="1"/>
    <w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>
  </w:num>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
${bulletLvls}
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
${decimalLvls}
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
${orderedNumsXml}
</w:numbering>`;
}

/**
 * @param {any} ir
 * @param {{ marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean, fileName?: string }} [options]
 */
export async function buildDocxBytes(ir, options = {}) {
  const normalizeChinese = Boolean(options.normalizeChinese);
  const presetKey =
    options.marginPreset && options.marginPreset in MARGIN_PRESETS
      ? options.marginPreset
      : "standard";
  const marginTwips = MARGIN_PRESETS[presetKey].twips;
  const contentWidthTwips = A4_WIDTH_TWIPS - marginTwips * 2;
  const maxImageWidthEmu = contentWidthTwips * TWIPS_PER_EMU;

  const transformed = applyExportOptions(ir, { normalizeChinese });
  const stats = { paragraphs: 0, tables: 0, images: 0, links: 0 };

  let nextRelId = 3; // rId1=styles, rId2=numbering(reserved)
  let nextDocPrId = 1;
  let nextOrderedNumId = 2;
  /** @type {number[]} */
  const orderedNumIds = [];
  let usesNumbering = false;
  let hasPng = false;
  let hasJpeg = false;

  /** @type {Array<{ id: string, type: string, target: string, external?: boolean }>} */
  const extraRels = [];
  /** @type {Array<{ name: string, data: Uint8Array }>} */
  const mediaFiles = [];

  /**
   * @param {string} href
   * @returns {string}
   */
  function registerHyperlink(href) {
    const id = `rId${nextRelId++}`;
    extraRels.push({
      id,
      type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
      target: href,
      external: true,
    });
    stats.links += 1;
    return id;
  }

  /**
   * @param {Uint8Array} bytes
   * @param {string} mime
   * @returns {string}
   */
  function registerImage(bytes, mime) {
    const isJpeg = /jpe?g/i.test(mime);
    const ext = isJpeg ? "jpeg" : "png";
    if (isJpeg) hasJpeg = true;
    else hasPng = true;
    stats.images += 1;
    const fileName = `image${stats.images}.${ext}`;
    const id = `rId${nextRelId++}`;
    mediaFiles.push({ name: `word/media/${fileName}`, data: bytes });
    extraRels.push({
      id,
      type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
      target: `media/${fileName}`,
    });
    return id;
  }

  /**
   * @param {Uint8Array} bytes
   * @param {string} mime
   * @param {number} widthPx
   * @param {number} heightPx
   * @param {string} alt
   * @returns {string}
   */
  function serializeDrawingRun(bytes, mime, widthPx, heightPx, alt) {
    const rId = registerImage(bytes, mime);
    const wPx = Math.max(16, Number(widthPx) || 320);
    const hPx = Math.max(16, Number(heightPx) || 180);
    let cx = Math.round(wPx * PX_TO_EMU);
    let cy = Math.round(hPx * PX_TO_EMU);
    if (cx > maxImageWidthEmu) {
      const ratio = maxImageWidthEmu / cx;
      cx = Math.round(maxImageWidthEmu);
      cy = Math.max(PX_TO_EMU, Math.round(cy * ratio));
    }
    const docPrId = nextDocPrId++;
    const descr = escapeXml(alt || `Image ${docPrId}`);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="Picture ${docPrId}" descr="${descr}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="Picture ${docPrId}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  /**
   * 序列化单个文字 run 的 <w:rPr>（严格遵循 OOXML 子元素顺序）
   * @param {any} style
   * @param {boolean} [isHyperlink]
   * @returns {string}
   */
  function serializeRPr(style, isHyperlink = false) {
    const s = style || {};
    /** @type {string[]} */
    const parts = [];
    if (isHyperlink) parts.push('<w:rStyle w:val="Hyperlink"/>');
    if (s.code) {
      parts.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="微软雅黑"/>');
    } else if (s.fontFamily) {
      const f = escapeXml(s.fontFamily);
      const isDefaultZh = normalizeChinese && s.fontFamily === "微软雅黑";
      const asciiFont = isDefaultZh ? "Calibri" : f;
      parts.push(`<w:rFonts w:ascii="${asciiFont}" w:hAnsi="${asciiFont}" w:eastAsia="${f}"/>`);
    }
    if (s.bold) parts.push("<w:b/><w:bCs/>");
    if (s.italic) parts.push("<w:i/><w:iCs/>");
    if (s.strike) parts.push("<w:strike/>");
    const color = cleanHex(s.color);
    if (color) parts.push(`<w:color w:val="${color}"/>`);
    else if (isHyperlink) parts.push('<w:color w:val="1385EE"/>');
    if (typeof s.fontSizePt === "number" && Number.isFinite(s.fontSizePt)) {
      const halfPts = Math.max(12, Math.min(144, Math.round(s.fontSizePt * 2)));
      parts.push(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
    }
    if (s.underline || isHyperlink) parts.push('<w:u w:val="single"/>');
    const bg = cleanHex(s.backgroundColor);
    if (bg) parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`);
    else if (s.code) parts.push('<w:shd w:val="clear" w:color="auto" w:fill="F4F4F0"/>');
    if (s.superscript) parts.push('<w:vertAlign w:val="superscript"/>');
    else if (s.subscript) parts.push('<w:vertAlign w:val="subscript"/>');
    return parts.length ? `<w:rPr>${parts.join("")}</w:rPr>` : "";
  }

  /**
   * @param {any[]} runs
   * @param {boolean} [inLink]
   * @returns {string}
   */
  function serializeRuns(runs, inLink = false) {
    if (!Array.isArray(runs) || runs.length === 0) return "";
    return runs
      .map((run) => {
        if (!run || typeof run !== "object") return "";
        if (run.type === "break") return "<w:r><w:br/></w:r>";
        if (run.type === "tab") return "<w:r><w:tab/></w:r>";
        if (run.type === "inlineImage" && run.bytes instanceof Uint8Array) {
          return serializeDrawingRun(run.bytes, run.mime || "image/png", run.widthPx, run.heightPx, run.alt);
        }
        if (run.type === "link") {
          if (isSafeHref(run.href)) {
            const rId = registerHyperlink(run.href.trim());
            return `<w:hyperlink r:id="${rId}" w:history="1">${serializeRuns(run.runs, true)}</w:hyperlink>`;
          }
          return serializeRuns(run.runs, false);
        }
        if (run.type === "text") {
          const rawText = String(run.text ?? "");
          if (rawText.length === 0) return "";
          const rPrXml = serializeRPr(run.style, inLink);
          const segments = rawText.replace(/\r\n?/g, "\n").split("\n");
          return segments
            .map((seg, idx) => {
              const brXml = idx > 0 ? "<w:r><w:br/></w:r>" : "";
              if (seg.length === 0) return brXml;
              const escaped = escapeXml(seg);
              if (escaped.length === 0) return brXml;
              const needsPreserve = /^\s|\s$|\u00a0| {2,}/.test(seg);
              const spaceAttr = needsPreserve ? ' xml:space="preserve"' : "";
              return `${brXml}<w:r>${rPrXml}<w:t${spaceAttr}>${escaped}</w:t></w:r>`;
            })
            .join("");
        }
        return "";
      })
      .join("");
  }

  /**
   * 序列化段落（严格遵循 <w:pPr> 子元素顺序）
   * @param {{ styleId?: string, numId?: number, ilvl?: number, style?: any, borderBottom?: boolean, borderLeft?: boolean, indentLeftTwips?: number, runsXml: string }} cfg
   * @returns {string}
   */
  function serializeParagraph(cfg) {
    stats.paragraphs += 1;
    const s = cfg.style || {};
    /** @type {string[]} */
    const pPr = [];
    if (cfg.styleId) pPr.push(`<w:pStyle w:val="${cfg.styleId}"/>`);
    if (typeof cfg.numId === "number") {
      pPr.push(`<w:numPr><w:ilvl w:val="${Math.max(0, Math.min(5, cfg.ilvl || 0))}"/><w:numId w:val="${cfg.numId}"/></w:numPr>`);
    }
    if (cfg.borderBottom || cfg.borderLeft) {
      const bdr = [];
      if (cfg.borderLeft) bdr.push('<w:left w:val="single" w:sz="18" w:space="8" w:color="FF642B"/>');
      if (cfg.borderBottom) bdr.push('<w:bottom w:val="single" w:sz="6" w:space="4" w:color="CCCCCC"/>');
      pPr.push(`<w:pBdr>${bdr.join("")}</w:pBdr>`);
    }
    const bg = cleanHex(s.backgroundColor);
    if (bg) pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`);

    const spacingAttrs = [];
    if (typeof s.marginTopPt === "number" && s.marginTopPt >= 0) {
      spacingAttrs.push(`w:before="${Math.round(Math.min(72, s.marginTopPt) * 20)}"`);
    }
    if (typeof s.marginBottomPt === "number" && s.marginBottomPt >= 0) {
      spacingAttrs.push(`w:after="${Math.round(Math.min(72, s.marginBottomPt) * 20)}"`);
    }
    if (typeof s.lineHeight === "number" && s.lineHeight >= 1 && s.lineHeight <= 3.5) {
      spacingAttrs.push(`w:line="${Math.round(s.lineHeight * 240)}" w:lineRule="auto"`);
    }
    if (spacingAttrs.length > 0) pPr.push(`<w:spacing ${spacingAttrs.join(" ")}/>`);

    const indAttrs = [];
    if (typeof cfg.indentLeftTwips === "number" && cfg.indentLeftTwips > 0) {
      indAttrs.push(`w:left="${Math.round(cfg.indentLeftTwips)}"`);
    }
    if (typeof s.firstLineChars === "number" && s.firstLineChars > 0) {
      indAttrs.push(`w:firstLineChars="${Math.round(s.firstLineChars)}"`);
    } else if (typeof s.firstLinePt === "number" && s.firstLinePt > 0) {
      indAttrs.push(`w:firstLine="${Math.round(Math.min(120, s.firstLinePt) * 20)}"`);
    }
    if (indAttrs.length > 0) pPr.push(`<w:ind ${indAttrs.join(" ")}/>`);

    const jc = mapAlign(s.align);
    if (jc) pPr.push(`<w:jc w:val="${jc}"/>`);

    const pPrXml = pPr.length ? `<w:pPr>${pPr.join("")}</w:pPr>` : "";
    return `<w:p>${pPrXml}${cfg.runsXml}</w:p>`;
  }

  /**
   * 解析表格 colspan/rowspan 网格并序列化标准 OOXML 表格
   * @param {any} tableBlock
   * @returns {string}
   */
  function serializeTable(tableBlock) {
    const rawRows = Array.isArray(tableBlock.rows) ? tableBlock.rows : [];
    if (rawRows.length === 0) return "";
    stats.tables += 1;

    /** @type {Array<{ isHeader: boolean, cells: Array<{ colSpan: number, vMerge: "restart" | "continue" | null, style?: any, blocks?: any[] }> }>} */
    const normalizedRows = [];
    /** @type {Map<number, { remaining: number, colSpan: number }>} */
    const activeSpans = new Map();
    let maxCols = 0;

    for (const rawRow of rawRows) {
      /** @type {Array<{ colSpan: number, vMerge: "restart" | "continue" | null, style?: any, blocks?: any[] }>} */
      const outCells = [];
      let col = 0;

      const flushActiveAt = () => {
        while (activeSpans.has(col)) {
          const span = /** @type {{ remaining: number, colSpan: number }} */ (activeSpans.get(col));
          outCells.push({ colSpan: span.colSpan, vMerge: "continue" });
          if (span.remaining <= 1) {
            activeSpans.delete(col);
          } else {
            span.remaining -= 1;
          }
          col += span.colSpan;
        }
      };

      const rawCells = Array.isArray(rawRow.cells) ? rawRow.cells : [];
      for (const cell of rawCells) {
        flushActiveAt();
        const colSpan = Math.max(1, Math.floor(Number(cell.colSpan) || 1));
        const rowSpan = Math.max(1, Math.floor(Number(cell.rowSpan) || 1));
        // 若畸形 HTML 的 colSpan 横跨了已激活的 rowSpan 列，清理被覆盖列防止残留鬼单元格
        for (let c = col; c < col + colSpan; c++) {
          if (activeSpans.has(c)) activeSpans.delete(c);
        }
        outCells.push({
          colSpan,
          vMerge: rowSpan > 1 ? "restart" : null,
          style: cell.style,
          blocks: cell.blocks,
        });
        if (rowSpan > 1) {
          activeSpans.set(col, { remaining: rowSpan - 1, colSpan });
        }
        col += colSpan;
      }
      flushActiveAt();
      if (col > maxCols) maxCols = col;
      normalizedRows.push({ isHeader: Boolean(rawRow.isHeader), cells: outCells });
    }

    if (maxCols === 0) return "";
    // 将整除余数分配至末列，确保 tblGrid 列宽之和精确等于内容区宽度且不溢出 A4
    const baseColWidth = Math.max(120, Math.floor(contentWidthTwips / maxCols));
    const colWidths = Array.from({ length: maxCols }, () => baseColWidth);
    const remainder = contentWidthTwips - baseColWidth * maxCols;
    if (remainder > 0) colWidths[maxCols - 1] += remainder;
    const tblGrid = colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");

    const rowsXml = normalizedRows
      .map((row) => {
        let rowCols = 0;
        const cellsXml = row.cells
          .map((cell) => {
            let cellWidth = 0;
            for (let i = 0; i < cell.colSpan; i++) {
              cellWidth += colWidths[rowCols + i] ?? baseColWidth;
            }
            rowCols += cell.colSpan;
            const tcPr = [`<w:tcW w:w="${cellWidth}" w:type="dxa"/>`];
            if (cell.colSpan > 1) tcPr.push(`<w:gridSpan w:val="${cell.colSpan}"/>`);
            if (cell.vMerge === "restart") tcPr.push('<w:vMerge w:val="restart"/>');
            else if (cell.vMerge === "continue") tcPr.push("<w:vMerge/>");
            const bg = cleanHex(cell.style?.backgroundColor);
            if (bg) tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`);
            else if (row.isHeader && cell.vMerge !== "continue") {
              tcPr.push('<w:shd w:val="clear" w:color="auto" w:fill="F4F4F0"/>');
            }
            const innerXml =
              cell.vMerge === "continue"
                ? "<w:p/>"
                : serializeBlocks(cell.blocks || [], 0) || "<w:p/>";
            return `<w:tc><w:tcPr>${tcPr.join("")}</w:tcPr>${innerXml}</w:tc>`;
          })
          .join("");

        // 对不规则短行补齐空单元格，避免 Word/WPS 表格错列
        let padXml = "";
        while (rowCols < maxCols) {
          const padW = colWidths[rowCols] ?? baseColWidth;
          padXml += `<w:tc><w:tcPr><w:tcW w:w="${padW}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
          rowCols += 1;
        }
        const trPr = row.isHeader ? "<w:trPr><w:tblHeader/></w:trPr>" : "";
        return `<w:tr>${trPr}${cellsXml}${padXml}</w:tr>`;
      })
      .join("");

    return `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/><w:left w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/><w:right w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${tblGrid}</w:tblGrid>${rowsXml}</w:tbl>`;
  }

  /**
   * @param {any[]} blocks
   * @param {number} [quoteDepth]
   * @returns {string}
   */
  function serializeBlocks(blocks, quoteDepth = 0) {
    if (!Array.isArray(blocks) || blocks.length === 0) return "";
    return blocks
      .map((block) => {
        if (!block || typeof block !== "object") return "";
        if (block.type === "heading") {
          const lvl = Math.max(1, Math.min(6, Number(block.level) || 1));
          return serializeParagraph({
            styleId: `Heading${lvl}`,
            style: block.style,
            indentLeftTwips: quoteDepth > 0 ? quoteDepth * 360 : undefined,
            borderLeft: quoteDepth > 0,
            runsXml: serializeRuns(block.runs),
          });
        }
        if (block.type === "paragraph") {
          return serializeParagraph({
            style: block.style,
            indentLeftTwips: quoteDepth > 0 ? quoteDepth * 360 : undefined,
            borderLeft: quoteDepth > 0,
            runsXml: serializeRuns(block.runs),
          });
        }
        if (block.type === "divider") {
          return serializeParagraph({
            style: { marginTopPt: 4, marginBottomPt: 8 },
            borderBottom: true,
            runsXml: "",
          });
        }
        if (block.type === "blockquote") {
          const inner = Array.isArray(block.blocks) ? block.blocks : [];
          return serializeBlocks(inner, quoteDepth + 1);
        }
        if (block.type === "codeblock") {
          const lines = String(block.text || "").replace(/\r\n?/g, "\n").split("\n");
          const runsXml = lines
            .map((line, i) => {
              const br = i > 0 ? "<w:r><w:br/></w:r>" : "";
              const t = escapeXml(line);
              return `${br}<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="微软雅黑"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
            })
            .join("");
          return serializeParagraph({
            style: { backgroundColor: "F4F4F0", lineHeight: 1.35, marginTopPt: 6, marginBottomPt: 6 },
            indentLeftTwips: 240,
            runsXml,
          });
        }
        if (block.type === "list") {
          usesNumbering = true;
          let numId = 1;
          if (block.ordered) {
            numId = nextOrderedNumId++;
            orderedNumIds.push(numId);
          }
          const lvl = Math.max(0, Math.min(5, Number(block.level) || 0));
          const items = Array.isArray(block.items) ? block.items : [];
          return items
            .map((/** @type {any} */ item) => {
              const mainP = serializeParagraph({
                numId,
                ilvl: lvl,
                runsXml: serializeRuns(item.runs),
              });
              const subXml = item.subBlocks ? serializeBlocks(item.subBlocks, quoteDepth) : "";
              return mainP + subXml;
            })
            .join("");
        }
        if (block.type === "table") {
          return serializeTable(block);
        }
        if (block.type === "image" && block.bytes instanceof Uint8Array) {
          return serializeParagraph({
            style: { align: block.align || "left", marginTopPt: 6, marginBottomPt: 6 },
            runsXml: serializeDrawingRun(block.bytes, block.mime || "image/png", block.widthPx, block.heightPx, block.alt),
          });
        }
        if (block.type === "externalImage") {
          const label = block.alt ? `${block.alt}` : "未命名图片";
          /** @type {any[]} */
          const runs = [
            { type: "text", text: `[外链图片未打包：${label}]`, style: { italic: true, color: "777777" } },
          ];
          if (isSafeHref(block.src)) {
            runs.push({ type: "text", text: " ", style: {} });
            runs.push({
              type: "link",
              href: block.src,
              runs: [{ type: "text", text: "查看原图链接", style: { italic: true, color: "1385EE", underline: true } }],
            });
          }
          return serializeParagraph({ runsXml: serializeRuns(runs) });
        }
        return "";
      })
      .join("");
  }

  const bodyXml = serializeBlocks(transformed.blocks || []) || "<w:p/>";
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyXml}
    <w:sectPr><w:pgSz w:w="${A4_WIDTH_TWIPS}" w:h="${A4_HEIGHT_TWIPS}"/><w:pgMar w:top="${marginTwips}" w:right="${marginTwips}" w:bottom="${marginTwips}" w:left="${marginTwips}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
  </w:body>
</w:document>`;

  const docRelsItems = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ];
  if (usesNumbering) {
    docRelsItems.push(
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>`
    );
  }
  for (const rel of extraRels) {
    const mode = rel.external ? ' TargetMode="External"' : "";
    docRelsItems.push(
      `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"${mode}/>`
    );
  }
  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${docRelsItems.join("\n  ")}
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const contentTypeDefaults = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`,
  ];
  if (hasPng) contentTypeDefaults.push(`<Default Extension="png" ContentType="image/png"/>`);
  if (hasJpeg) contentTypeDefaults.push(`<Default Extension="jpeg" ContentType="image/jpeg"/>`);

  const contentTypeOverrides = [
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`,
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`,
  ];
  if (usesNumbering) {
    contentTypeOverrides.push(
      `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>`
    );
  }
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  ${contentTypeDefaults.join("\n  ")}
  ${contentTypeOverrides.join("\n  ")}
</Types>`;

  /** @type {Array<{ name: string, data: string | Uint8Array }>} */
  const entries = [
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "word/document.xml", data: documentXml },
    { name: "word/styles.xml", data: buildStylesXml() },
    { name: "word/_rels/document.xml.rels", data: docRelsXml },
  ];
  if (usesNumbering) {
    entries.push({ name: "word/numbering.xml", data: buildNumberingXml(orderedNumIds) });
  }
  for (const media of mediaFiles) {
    entries.push({ name: media.name, data: media.data });
  }

  const bytes = await buildZipBytes(entries);
  const fileName = safeDocxFilename(options.fileName || transformed.meta?.title || "document");
  return {
    bytes,
    fileName,
    entryNames: entries.map((e) => e.name),
    stats,
  };
}

/**
 * 构建 .docx Blob（供浏览器下载）
 * @param {any} ir
 * @param {{ marginPreset?: "standard" | "moderate" | "narrow", normalizeChinese?: boolean, fileName?: string }} [options]
 */
export async function buildDocxBlob(ir, options = {}) {
  const { bytes, fileName, stats } = await buildDocxBytes(ir, options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    blob: new Blob([copy], { type: DOCX_MIME }),
    bytes,
    fileName,
    stats,
  };
}
