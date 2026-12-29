/**
 * HTML 转 Word（.docx）工具主入口：管理输入、预览投影与本地 .docx 导出
 */

import { MAX_HTML_BYTES, decodeHtmlBytes, resolveInputPayload, safeDocxFilename } from "./encoding.js";
import { sanitizeHtml } from "./sanitizer.js";
import { extractDocumentIR } from "./dom-extractor.js";
import { applyExportOptions } from "./ir-transform.js";
import { renderPreviewHtml } from "./preview-renderer.js";
import { buildDocxBlob } from "./docx-builder.js";
import { getHtmlToDocxTemplate } from "./template.js";
import { createToast } from "../../shared/toast.js";
import { escapeHtml } from "../../shared/escape.js";
import { downloadBlob } from "../../shared/file-download.js";

export { getHtmlToDocxTemplate };

/**
 * 判断粘贴发生时当前焦点是否位于其他输入控件（例如 ⌘K 搜索框、文件名或源码框）
 * @param {any} target
 * @returns {boolean}
 */
export function shouldIgnorePasteTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

const SOURCE_LABELS = {
  "rich-html": "网页富文本",
  "html-source": "HTML 源码",
  "plain-text": "纯文本",
  file: "本地 HTML 文件",
};

/** @type {(() => void) | null} */
let currentCleanup = null;

/** @param {HTMLElement} mount */
export function mountHtmlToDocxTool(mount) {
  if (!(mount instanceof HTMLElement)) return;
  if (typeof currentCleanup === "function") {
    currentCleanup();
    currentCleanup = null;
  }
  mount.innerHTML = getHtmlToDocxTemplate();

  /** @param {string} sel */
  const $ = (sel) => /** @type {HTMLElement} */ (mount.querySelector(sel));
  /** @param {string} sel */
  const $$ = (sel) => /** @type {NodeListOf<HTMLElement>} */ (mount.querySelectorAll(sel));

  const els = {
    pasteZone: $("#h2dPasteZone"),
    sourceCard: $("#h2dSourceCard"),
    sourceBadge: $("#h2dSourceBadge"),
    sourceStats: $("#h2dSourceStats"),
    sourceTitle: $("#h2dSourceTitle"),
    uploadZone: $("#h2dUploadZone"),
    fileInput: /** @type {HTMLInputElement} */ ($("#h2dFileInput")),
    sourceInput: /** @type {HTMLTextAreaElement} */ ($("#h2dSourceInput")),
    applySource: /** @type {HTMLButtonElement} */ ($("#h2dApplySource")),
    filename: /** @type {HTMLInputElement} */ ($("#h2dFilename")),
    marginPreset: /** @type {HTMLSelectElement} */ ($("#h2dMarginPreset")),
    normalizeZh: /** @type {HTMLInputElement} */ ($("#h2dNormalizeZh")),
    exportBtn: /** @type {HTMLButtonElement} */ ($("#h2dExportBtn")),
    clearBtn: /** @type {HTMLButtonElement} */ ($("#h2dClearBtn")),
    previewMeta: $("#h2dPreviewMeta"),
    diagBar: $("#h2dDiagBar"),
    previewEmpty: $("#h2dPreviewEmpty"),
    previewPaper: $("#h2dPreviewPaper"),
    toast: $("#h2dToast"),
  };

  const showToast = createToast(els.toast, { showClass: "h2d-toast--show", duration: 2800 });

  /** @type {any} */
  let baseIr = null;
  let filenameEditedByUser = false;
  let extractSeq = 0;

  /** @returns {{ marginPreset: "standard" | "moderate" | "narrow", normalizeChinese: boolean }} */
  function readExportOptions() {
    const rawMargin = els.marginPreset.value;
    /** @type {"standard" | "moderate" | "narrow"} */
    const marginPreset =
      rawMargin === "moderate" || rawMargin === "narrow" ? rawMargin : "standard";
    return {
      marginPreset,
      normalizeChinese: els.normalizeZh.checked,
    };
  }

  /** @param {string | undefined} tab */
  function switchTab(tab) {
    $$(".h2d-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("h2d-tab--active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $$(".h2d-pane").forEach((pane) => {
      pane.hidden = pane.dataset.pane !== tab;
    });
  }

  function renderPreviewAndDiagnostics() {
    if (!baseIr) {
      els.previewEmpty.hidden = false;
      els.previewPaper.hidden = true;
      els.previewPaper.innerHTML = "";
      els.diagBar.hidden = true;
      els.diagBar.innerHTML = "";
      els.previewMeta.textContent = "等待输入";
      els.exportBtn.disabled = true;
      els.clearBtn.hidden = true;
      return;
    }

    const opts = readExportOptions();
    const transformed = applyExportOptions(baseIr, { normalizeChinese: opts.normalizeChinese });
    els.previewPaper.innerHTML = renderPreviewHtml(transformed, opts);
    els.previewEmpty.hidden = true;
    els.previewPaper.hidden = false;
    els.exportBtn.disabled = false;
    els.clearBtn.hidden = false;

    const modeLabel = opts.normalizeChinese ? "规范中文排版" : "忠实保留原格式";
    els.previewMeta.textContent = `${modeLabel} · ${transformed.blocks.length} 个区块`;

    const warnings = Array.isArray(transformed.meta?.warnings) ? transformed.meta.warnings : [];
    if (warnings.length > 0) {
      els.diagBar.innerHTML = warnings
        .map((/** @type {any} */ w) => `<div>• ${escapeHtml(w.message)}</div>`)
        .join("");
      els.diagBar.hidden = false;
    } else {
      els.diagBar.hidden = true;
      els.diagBar.innerHTML = "";
    }
  }

  /**
   * 统一载入管线：校验归类 → 清洗 → 隐藏沙箱提取不可变 IR → 更新预览
   * @param {{ html?: string, plainText?: string, fileName?: string }} input
   * @param {string} [extraNotice]
   */
  async function loadContent(input, extraNotice) {
    const seq = ++extractSeq;
    try {
      const payload = resolveInputPayload(input);
      els.previewMeta.textContent = "解析样式中…";
      const sanitized = sanitizeHtml(payload.html);
      const ir = await extractDocumentIR(sanitized);
      if (seq !== extractSeq) return;

      if (!Array.isArray(ir.blocks) || ir.blocks.length === 0) {
        showToast("未提取到可见正文内容，请检查输入");
        renderPreviewAndDiagnostics();
        return;
      }

      baseIr = ir;
      const detectedTitle = ir.meta?.title || payload.suggestedName || "未命名文档";
      if (!filenameEditedByUser) {
        els.filename.value = safeDocxFilename(detectedTitle).replace(/\.docx$/i, "");
      }
      els.sourceInput.value = payload.html;

      const s = ir.meta?.stats || {};
      const statParts = [];
      if (s.headings) statParts.push(`${s.headings} 标题`);
      if (s.paragraphs) statParts.push(`${s.paragraphs} 段落`);
      if (s.tables) statParts.push(`${s.tables} 表格`);
      if (s.lists) statParts.push(`${s.lists} 列表`);
      if (s.images) statParts.push(`${s.images} 图片`);

      els.sourceBadge.textContent = SOURCE_LABELS[payload.sourceKind] || "已导入";
      els.sourceStats.textContent = statParts.join(" · ") || `${ir.blocks.length} 区块`;
      els.sourceTitle.textContent = detectedTitle;
      els.sourceCard.hidden = false;

      renderPreviewAndDiagnostics();

      if (extraNotice) {
        showToast(extraNotice);
      } else if (payload.sourceKind === "plain-text") {
        showToast("剪贴板不含 HTML 格式，已按纯文本导入");
      } else {
        showToast("已载入并提取网页格式，可直接导出 Word");
      }
    } catch (err) {
      if (seq !== extractSeq) return;
      showToast(err instanceof Error ? err.message : "内容解析失败");
      renderPreviewAndDiagnostics();
    }
  }

  /** @param {File} file */
  async function loadHtmlFile(file) {
    if (!/\.html?$/i.test(file.name) && file.type !== "text/html") {
      showToast("请选择 .html 或 .htm 文件");
      return;
    }
    if (file.size > MAX_HTML_BYTES) {
      showToast("文件超过 10 MB 限制，请拆分或精简后再导入");
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { html, encoding } = decodeHtmlBytes(bytes);
      const notice =
        encoding === "gb18030"
          ? `已自动识别 GBK 编码并载入 ${file.name}`
          : `已载入 ${file.name}`;
      await loadContent({ html, fileName: file.name }, notice);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "文件读取失败");
    }
  }

  function resetAll() {
    extractSeq += 1;
    baseIr = null;
    filenameEditedByUser = false;
    els.filename.value = "";
    els.sourceInput.value = "";
    els.fileInput.value = "";
    els.sourceCard.hidden = true;
    renderPreviewAndDiagnostics();
  }

  /* ── 事件绑定 ── */

  mount.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const tabBtn = target?.closest(".h2d-tab");
    if (tabBtn instanceof HTMLElement) {
      switchTab(tabBtn.dataset.tab);
    }
  });

  // 支持 WAI-ARIA tablist 方向键与 Home/End 切换
  const tabList = mount.querySelector('[role="tablist"]');
  if (tabList) {
    tabList.addEventListener("keydown", (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      const tabs = Array.from($$(".h2d-tab"));
      const idx = tabs.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (idx === -1 || tabs.length === 0) return;
      let nextIdx = -1;
      if (ke.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
      else if (ke.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (ke.key === "Home") nextIdx = 0;
      else if (ke.key === "End") nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        ke.preventDefault();
        const nextTab = tabs[nextIdx];
        switchTab(nextTab.dataset.tab);
        nextTab.focus();
      }
    });
  }

  /** @param {ClipboardEvent} e */
  const handlePaste = (e) => {
    if (mount.hidden) return;
    // 在任意输入控件（如 ⌘K 搜索框、文件名或源码框）内保持原生粘贴行为，不覆盖文档
    if (shouldIgnorePasteTarget(document.activeElement)) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const html = dt.getData("text/html");
    const plainText = dt.getData("text/plain");
    if (!html && !plainText) return;
    e.preventDefault();
    switchTab("paste");
    void loadContent({ html, plainText });
  };

  // 允许在工具可见且未聚焦文本输入框时直接 ⌘V / Ctrl+V
  document.addEventListener("paste", handlePaste);

  els.pasteZone.addEventListener("click", () => {
    els.pasteZone.focus();
  });

  els.uploadZone.addEventListener("click", () => els.fileInput.click());
  els.uploadZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      els.fileInput.click();
    }
  });
  els.fileInput.addEventListener("change", () => {
    const file = els.fileInput.files?.[0];
    if (file) void loadHtmlFile(file);
    els.fileInput.value = "";
  });
  els.uploadZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.uploadZone.classList.add("h2d-upload-zone--drag");
  });
  els.uploadZone.addEventListener("dragleave", () => {
    els.uploadZone.classList.remove("h2d-upload-zone--drag");
  });
  els.uploadZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.uploadZone.classList.remove("h2d-upload-zone--drag");
    const file = e.dataTransfer?.files?.[0];
    if (file) void loadHtmlFile(file);
  });

  els.applySource.addEventListener("click", () => {
    const code = els.sourceInput.value.trim();
    if (!code) {
      showToast("请先输入 HTML 源码");
      return;
    }
    void loadContent({ plainText: code });
  });

  els.filename.addEventListener("input", () => {
    filenameEditedByUser = els.filename.value.trim().length > 0;
  });

  els.marginPreset.addEventListener("change", renderPreviewAndDiagnostics);
  els.normalizeZh.addEventListener("change", renderPreviewAndDiagnostics);

  els.clearBtn.addEventListener("click", () => {
    resetAll();
    showToast("已清空当前文档");
  });

  els.exportBtn.addEventListener("click", async () => {
    if (!baseIr) return;
    els.exportBtn.disabled = true;
    const prevLabel = els.exportBtn.textContent;
    els.exportBtn.textContent = "正在生成 .docx…";
    try {
      const opts = readExportOptions();
      const { blob, fileName } = await buildDocxBlob(baseIr, {
        ...opts,
        fileName: els.filename.value.trim() || baseIr.meta?.title || "document",
      });
      downloadBlob(blob, fileName);
      showToast(`已导出 ${fileName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导出失败，请重试");
    } finally {
      els.exportBtn.textContent = prevLabel;
      els.exportBtn.disabled = !baseIr;
    }
  });

  mount._cleanup = () => {
    document.removeEventListener("paste", handlePaste);
    resetAll();
  };
  currentCleanup = mount._cleanup;
}

export function unmountHtmlToDocxTool() {
  if (typeof currentCleanup === "function") {
    currentCleanup();
    currentCleanup = null;
  }
}

export { unmountHtmlToDocxTool as unmount };
