/**
 * 不可变 DocumentIR 变换层：根据导出设置（规范中文排版、低对比度浅色字检测/修正）派生新 IR
 */

/**
 * @typedef {"standard" | "moderate" | "narrow"} MarginPresetKey
 */

/** @type {Record<MarginPresetKey, { label: string, twips: number, previewPx: number }>} */
export const MARGIN_PRESETS = {
  standard: { label: "标准 (2.54cm)", twips: 1440, previewPx: 44 },
  moderate: { label: "适中 (1.91cm)", twips: 1080, previewPx: 32 },
  narrow: { label: "窄 (1.27cm)", twips: 720, previewPx: 22 },
};

/**
 * 判断 6 位 HEX 颜色在白纸上是否属于几乎不可辨认的近白色
 * @param {string | null | undefined} hex
 * @returns {boolean}
 */
export function isNearWhiteHex(hex) {
  if (!hex || typeof hex !== "string") return false;
  const clean = hex.replace(/^#/, "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.85;
}

/**
 * @param {any[]} runs
 * @returns {boolean}
 */
function hasMeaningfulContent(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return false;
  for (const run of runs) {
    if (!run) continue;
    if (run.type === "inlineImage") return true;
    if (run.type === "link" && hasMeaningfulContent(run.runs)) return true;
    if (run.type === "text" && typeof run.text === "string") {
      if (run.text.replace(/[\s\u00a0\u3000]+/g, "").length > 0) return true;
    }
  }
  return false;
}

/**
 * 判断段落首部连续文本 run 是否包含段首空白缩进（支持合并多个拆分 run），并在需要时剥离
 * @param {any[]} runs
 * @param {any} paraStyle
 * @returns {{ runs: any[], converted: boolean }}
 */
function convertLeadingNbspIndent(runs, paraStyle) {
  if (!Array.isArray(runs) || runs.length === 0) return { runs, converted: false };
  // 居中、右对齐或已有首行缩进的段落不改写
  if (paraStyle?.align === "center" || paraStyle?.align === "right") {
    return { runs, converted: false };
  }
  if (paraStyle?.firstLinePt > 0 || paraStyle?.firstLineChars > 0) {
    return { runs, converted: false };
  }

  // 收集从首部连续出现的纯空白 / 带前导空白的 text run；遇到 tab/img/link/break 立即中止
  let combinedPrefix = "";
  /** @type {Array<{ index: number, consumed: number }>} */
  const slices = [];

  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r || r.type !== "text" || typeof r.text !== "string") {
      if (slices.length === 0) return { runs, converted: false };
      break;
    }
    const match = r.text.match(/^([\u00a0\u3000 ]+)/);
    if (!match) {
      if (slices.length === 0) return { runs, converted: false };
      break;
    }
    combinedPrefix += match[1];
    slices.push({ index: i, consumed: match[1].length });
    if (match[1].length < r.text.length) break;
  }

  const nbspCount = (combinedPrefix.match(/[\u00a0\u3000]/g) || []).length;
  if (nbspCount < 2 && combinedPrefix.length < 4) return { runs, converted: false };

  /** @type {any[]} */
  const nextRuns = [];
  const sliceMap = new Map(slices.map((s) => [s.index, s.consumed]));
  for (let i = 0; i < runs.length; i++) {
    const consumed = sliceMap.get(i);
    if (consumed === undefined) {
      nextRuns.push(runs[i]);
      continue;
    }
    const rest = runs[i].text.slice(consumed);
    if (rest.length > 0) {
      nextRuns.push({ ...runs[i], text: rest });
    }
  }
  return { runs: nextRuns, converted: true };
}

/**
 * 按导出设置不可变变换 DocumentIR（不修改输入对象）
 * @param {any} ir
 * @param {{ normalizeChinese?: boolean }} [options]
 * @returns {any}
 */
export function applyExportOptions(ir, options = {}) {
  const normalizeChinese = Boolean(options.normalizeChinese);
  const counter = { lightTextCount: 0 };

  /**
   * @param {any[]} runs
   * @param {string | null | undefined} containerBg
   * @returns {any[]}
   */
  function transformRuns(runs, containerBg) {
    if (!Array.isArray(runs)) return [];
    return runs.map((run) => {
      if (!run || typeof run !== "object") return run;
      if (run.type === "link") {
        return {
          ...run,
          runs: transformRuns(run.runs, containerBg),
        };
      }
      if (run.type === "text") {
        const style = { ...(run.style || {}) };
        const effectiveBg = style.backgroundColor || containerBg;
        const hasDarkOrColoredBg = Boolean(effectiveBg && !isNearWhiteHex(effectiveBg));
        if (style.color && isNearWhiteHex(style.color) && !hasDarkOrColoredBg) {
          counter.lightTextCount += 1;
          if (normalizeChinese) {
            style.color = "1A1A1A";
          }
        }
        if (normalizeChinese && !style.code) {
          style.fontFamily = "微软雅黑";
        }
        return { ...run, style };
      }
      return { ...run };
    });
  }

  /**
   * @param {any[]} blocks
   * @param {string | null | undefined} inheritedBg
   * @returns {any[]}
   */
  function transformBlocks(blocks, inheritedBg) {
    if (!Array.isArray(blocks)) return [];
    /** @type {any[]} */
    const out = [];
    for (const block of blocks) {
      if (!block || typeof block !== "object") continue;

      if (block.type === "paragraph") {
        const style = { ...(block.style || {}) };
        const bg = style.backgroundColor || inheritedBg;
        let runs = transformRuns(block.runs, bg);
        if (normalizeChinese && !hasMeaningfulContent(runs)) {
          continue;
        }
        if (normalizeChinese) {
          const indentRes = convertLeadingNbspIndent(runs, style);
          if (indentRes.converted) {
            runs = indentRes.runs;
            style.firstLineChars = 200;
          }
        }
        out.push({ ...block, style, runs });
        continue;
      }

      if (block.type === "heading") {
        const style = { ...(block.style || {}) };
        const bg = style.backgroundColor || inheritedBg;
        const runs = transformRuns(block.runs, bg);
        out.push({ ...block, style, runs });
        continue;
      }

      if (block.type === "blockquote") {
        const style = { ...(block.style || {}) };
        out.push({
          ...block,
          style,
          blocks: transformBlocks(block.blocks, style.backgroundColor || inheritedBg),
        });
        continue;
      }

      if (block.type === "list") {
        const items = Array.isArray(block.items)
          ? block.items.map((/** @type {any} */ item) => ({
              ...item,
              runs: transformRuns(item.runs, inheritedBg),
              subBlocks: item.subBlocks ? transformBlocks(item.subBlocks, inheritedBg) : undefined,
            }))
          : [];
        out.push({ ...block, items });
        continue;
      }

      if (block.type === "table") {
        const rows = Array.isArray(block.rows)
          ? block.rows.map((/** @type {any} */ row) => ({
              ...row,
              cells: Array.isArray(row.cells)
                ? row.cells.map((/** @type {any} */ cell) => {
                    const cellStyle = { ...(cell.style || {}) };
                    const cellBg = cellStyle.backgroundColor || inheritedBg;
                    return {
                      ...cell,
                      style: cellStyle,
                      blocks: transformBlocks(cell.blocks, cellBg),
                    };
                  })
                : [],
            }))
          : [];
        out.push({ ...block, rows });
        continue;
      }

      out.push({ ...block });
    }
    return out;
  }

  const nextBlocks = transformBlocks(ir?.blocks || [], null);
  const existingWarnings = Array.isArray(ir?.meta?.warnings)
    ? ir.meta.warnings.filter((/** @type {any} */ w) => w && w.code !== "light-text-on-white")
    : [];
  const nextWarnings = existingWarnings.map((/** @type {any} */ w) => ({ ...w }));

  if (counter.lightTextCount > 0 && !normalizeChinese) {
    nextWarnings.push({
      code: "light-text-on-white",
      count: counter.lightTextCount,
      message: `检测到 ${counter.lightTextCount} 处近白色文字（可能复制自深色网页），开启「规范中文排版」可自动修正为深色`,
    });
  }

  return {
    meta: {
      ...(ir?.meta || {}),
      warnings: nextWarnings,
    },
    blocks: nextBlocks,
  };
}
