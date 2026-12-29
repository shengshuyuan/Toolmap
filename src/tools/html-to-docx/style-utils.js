/**
 * CSS 计算样式值解析、字体映射与图片 dataURL / SVG 栅格化辅助函数
 */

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
 * 将任意浏览器可读 dataURL / SVG 栅格化为 PNG（确保老版 Word/WPS 兼容）
 * @param {string} dataUrl
 * @param {number} fallbackW
 * @param {number} fallbackH
 * @returns {Promise<{ bytes: Uint8Array, mime: string, dataUrl: string, widthPx: number, heightPx: number } | null>}
 */
export async function rasterizeDataUrlToPng(dataUrl, fallbackW, fallbackH) {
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
