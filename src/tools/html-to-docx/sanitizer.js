/**
 * HTML 安全清洗器：移除脚本、事件属性、外部样式表，隔离外链图片（兼容严格 CSP）
 */

/** @type {ReadonlySet<string>} */
export const DANGEROUS_TAGS = new Set([
  "script",
  "noscript",
  "iframe",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "audio",
  "video",
  "canvas",
  "base",
]);

const EXTERNAL_LINK_RELS = new Set([
  "stylesheet",
  "preload",
  "modulepreload",
  "prefetch",
  "icon",
  "shortcut",
  "apple-touch-icon",
  "manifest",
]);

/**
 * @typedef {Object} SanitizeDiagnostics
 * @property {number} externalImages
 * @property {number} strippedLinks
 * @property {number} strippedElements
 */

/**
 * 校验超链接是否属于安全且可在 Word 中打开的外部协议（拒绝畸形/含空白控制字符的 URL）
 * @param {string} href
 * @returns {boolean}
 */
export function isSafeHref(href) {
  const trimmed = String(href || "").trim();
  if (!trimmed || /[\s\x00-\x1f]/.test(trimmed)) return false;
  if (/^mailto:/i.test(trimmed)) {
    return /^mailto:[^\s@]+@[^\s@]+/i.test(trimmed);
  }
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * 分类图片 src：data:image 内嵌图 / 外部或相对路径图 / 空
 * @param {string} src
 * @returns {"data-image" | "external" | "empty"}
 */
export function classifyImageSrc(src) {
  const trimmed = String(src || "").trim();
  if (!trimmed) return "empty";
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) return "data-image";
  if (/^data:image\/svg\+xml/i.test(trimmed)) return "data-image";
  return "external";
}

/**
 * 剥离 CSS 中的非 data: url(...) 与外部 import 规则，防止沙箱内触发 CSP 告警或外部请求
 * @param {string} cssText
 * @returns {string}
 */
function stripExternalCssUrls(cssText) {
  return cssText
    .replace(/@import\s+[^;]+;?/gi, "")
    .replace(/url\(\s*(['"]?)(?!\s*data:)[^)]+\1\s*\)/gi, "none");
}

/**
 * 判断节点是否位于已被移除的祖先子树内
 * @param {any} el
 * @param {Set<any>} removedRoots
 * @returns {boolean}
 */
function isInsideRemovedTree(el, removedRoots) {
  let cur = el.parentNode;
  while (cur) {
    if (removedRoots.has(cur)) return true;
    cur = cur.parentNode;
  }
  return false;
}

/**
 * 清洗已解析的 DOM Document（纯树操作，便于测试与浏览器共用）
 * @param {any} doc
 * @returns {{ title: string, diagnostics: SanitizeDiagnostics }}
 */
export function sanitizeDocumentTree(doc) {
  /** @type {SanitizeDiagnostics} */
  const diagnostics = {
    externalImages: 0,
    strippedLinks: 0,
    strippedElements: 0,
  };

  const title = typeof doc.title === "string" ? doc.title.trim() : "";
  /** @type {any[]} */
  const nodes = Array.from(doc.querySelectorAll("*"));
  /** @type {Set<any>} */
  const removedRoots = new Set();

  for (const el of nodes) {
    if (removedRoots.has(el) || isInsideRemovedTree(el, removedRoots)) continue;
    const tag = String(el.tagName || "").toLowerCase();
    if (!tag) continue;

    if (DANGEROUS_TAGS.has(tag)) {
      removedRoots.add(el);
      el.remove();
      diagnostics.strippedElements += 1;
      continue;
    }

    if (tag === "link") {
      const rel = String(el.getAttribute("rel") || "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      if (rel.length === 0 || rel.some((token) => EXTERNAL_LINK_RELS.has(token))) {
        removedRoots.add(el);
        el.remove();
        diagnostics.strippedElements += 1;
        continue;
      }
    }

    if (tag === "meta") {
      const httpEquiv = String(el.getAttribute("http-equiv") || "").toLowerCase();
      if (httpEquiv === "refresh" || httpEquiv === "content-security-policy") {
        removedRoots.add(el);
        el.remove();
        diagnostics.strippedElements += 1;
        continue;
      }
    }

    if (tag === "style" && typeof el.textContent === "string") {
      el.textContent = stripExternalCssUrls(el.textContent);
    }

    // 清理事件处理器、危险属性与行内外部 url()
    /** @type {Array<{ name: string, value: string }>} */
    const attrs = Array.from(el.attributes || []);
    for (const attr of attrs) {
      const name = String(attr.name || "");
      const lower = name.toLowerCase();
      if (lower.startsWith("on") || lower === "srcdoc") {
        el.removeAttribute(name);
      } else if (lower === "style" && /url\(/i.test(attr.value)) {
        el.setAttribute(name, stripExternalCssUrls(attr.value));
      } else if (
        (tag === "image" || tag === "feimage" || tag === "use") &&
        (lower === "href" || lower === "xlink:href") &&
        classifyImageSrc(attr.value) === "external" &&
        !String(attr.value).trim().startsWith("#")
      ) {
        el.removeAttribute(name);
      }
    }

    if (tag === "a") {
      const href = el.getAttribute("href");
      if (href !== null && !isSafeHref(href)) {
        el.removeAttribute("href");
        diagnostics.strippedLinks += 1;
      }
    }

    if (tag === "img") {
      const src = el.getAttribute("src") || "";
      const kind = classifyImageSrc(src);
      el.removeAttribute("srcset");
      if (kind === "external") {
        el.setAttribute("data-h2d-ext-src", src.trim());
        el.removeAttribute("src");
        diagnostics.externalImages += 1;
      } else if (kind === "empty") {
        el.removeAttribute("src");
      }
    }
  }

  return { title, diagnostics };
}

/**
 * 浏览器入口：使用真实 DOMParser 解析并清洗 HTML
 * @param {string} rawHtml
 * @param {() => DOMParser} [parserFactory]
 * @returns {{ cleanHtml: string, title: string, diagnostics: SanitizeDiagnostics }}
 */
export function sanitizeHtml(rawHtml, parserFactory = () => new DOMParser()) {
  const parser = parserFactory();
  const doc = parser.parseFromString(String(rawHtml || ""), "text/html");
  const { title, diagnostics } = sanitizeDocumentTree(doc);
  const cleanHtml = `<!doctype html>\n${doc.documentElement ? doc.documentElement.outerHTML : ""}`;
  return { cleanHtml, title, diagnostics };
}
