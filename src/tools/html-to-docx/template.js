/**
 * html-to-docx 工具的 HTML 模板（纯字符串，无运行时依赖）
 */

export function getHtmlToDocxTemplate() {
  return /* html */ `
<div class="html-to-docx-tool h2d-panel h2d-panel--enter">
  <!-- 头部 -->
  <div class="h2d-head">
    <div class="tool-breadcrumb">文档与评审 / HTML 转 Word</div>
    <h2 class="h2d-title">HTML 转 Word</h2>
    <p class="h2d-lead">直接粘贴浏览器复制的网页内容，或上传本地 .html 文件，在本地高保真生成可编辑的标准 .docx 文档。</p>
    <div class="privacy-badge"><strong>本地处理</strong><span>网页内容与文件全部在浏览器本地转换，不上传任何服务器</span></div>
  </div>

  <div class="capability-strip">
    <span class="capability-pill">富文本粘贴</span>
    <span class="capability-pill">HTML 文件</span>
    <span class="capability-pill">标准 .docx</span>
    <span class="capability-pill">兼容 Word / WPS / Pages</span>
  </div>

  <!-- 主工作区：左栏输入与设置 / 右栏诊断与白纸预览 -->
  <div class="h2d-workspace">
    <!-- 左栏 -->
    <div class="h2d-left">
      <div class="h2d-tabs" role="tablist" aria-label="输入方式切换">
        <button class="h2d-tab h2d-tab--active" data-tab="paste" id="h2dTabPaste" role="tab" aria-selected="true" aria-controls="h2dPanePaste" type="button">粘贴网页 / 上传文件</button>
        <button class="h2d-tab" data-tab="source" id="h2dTabSource" role="tab" aria-selected="false" aria-controls="h2dPaneSource" type="button">HTML 源码</button>
      </div>

      <!-- 主力面板：富文本粘贴 + 文件上传 -->
      <div class="h2d-pane" data-pane="paste" id="h2dPanePaste" role="tabpanel" aria-labelledby="h2dTabPaste">
        <div class="h2d-paste-zone" id="h2dPasteZone" tabindex="0" role="region" aria-label="网页富文本粘贴区，聚焦后按 Command+V 或 Ctrl+V 粘贴">
          <div class="h2d-paste-icon" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
              <rect x="8" y="2" width="8" height="4" rx="1"/>
              <line x1="9" y1="12" x2="15" y2="12"/>
              <line x1="9" y1="16" x2="13" y2="16"/>
            </svg>
          </div>
          <p class="h2d-paste-title">点击此处，按 <kbd>⌘V</kbd> / <kbd>Ctrl+V</kbd> 粘贴网页内容</p>
          <p class="h2d-paste-hint">推荐在网页中全选（⌘A / Ctrl+A）复制后直接粘贴，可自动带入最新渲染样式</p>
        </div>

        <div class="h2d-source-card" id="h2dSourceCard" hidden>
          <div class="h2d-source-card__top">
            <span class="h2d-source-badge" id="h2dSourceBadge">网页富文本</span>
            <span class="h2d-source-stats" id="h2dSourceStats"></span>
          </div>
          <div class="h2d-source-card__title" id="h2dSourceTitle"></div>
          <p class="h2d-source-card__tip">可直接再次粘贴或拖入新文件覆盖当前文档</p>
        </div>

        <div class="h2d-divider-or" aria-hidden="true"><span>或上传本地网页文件</span></div>

        <div class="h2d-upload-zone" id="h2dUploadZone" tabindex="0" role="button" aria-label="拖拽或点击选择 HTML 文件">
          <div class="h2d-upload-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="12" y1="18" x2="12" y2="12"/>
              <polyline points="9 15 12 12 15 15"/>
            </svg>
          </div>
          <div class="h2d-upload-copy">
            <p class="h2d-upload-text">拖拽 <code>.html</code> / <code>.htm</code> 到此处，或点击选择</p>
            <p class="h2d-upload-hint">自动识别 UTF-8 / GBK 编码，单文件上限 10 MB</p>
          </div>
          <input id="h2dFileInput" type="file" accept=".html,.htm,text/html" hidden />
        </div>
      </div>

      <!-- 辅助面板：HTML 源码 -->
      <div class="h2d-pane" data-pane="source" id="h2dPaneSource" role="tabpanel" aria-labelledby="h2dTabSource" hidden>
        <label class="h2d-label" for="h2dSourceInput">HTML 源码</label>
        <textarea id="h2dSourceInput" class="h2d-textarea" spellcheck="false" placeholder="在此粘贴或编辑 HTML 代码，例如 &lt;h1&gt;协议标题&lt;/h1&gt;&lt;p&gt;正文内容...&lt;/p&gt;"></textarea>
        <div class="h2d-source-actions">
          <button id="h2dApplySource" class="h2d-btn" type="button">应用到预览</button>
        </div>
      </div>

      <!-- 导出设置 -->
      <div class="h2d-settings">
        <div class="h2d-settings__title">导出设置</div>
        <div class="h2d-field">
          <label class="h2d-label" for="h2dFilename">文件名</label>
          <div class="h2d-filename-wrap">
            <input id="h2dFilename" class="h2d-input" type="text" placeholder="自动识别网页标题" maxlength="80" />
            <span class="h2d-filename-ext">.docx</span>
          </div>
        </div>
        <div class="h2d-field">
          <label class="h2d-label" for="h2dMarginPreset">页面边距（A4 纵向）</label>
          <select id="h2dMarginPreset" class="h2d-select">
            <option value="standard" selected>标准（2.54 cm）</option>
            <option value="moderate">适中（1.91 cm）</option>
            <option value="narrow">窄（1.27 cm）</option>
          </select>
        </div>
        <label class="h2d-checkbox-row" for="h2dNormalizeZh">
          <input id="h2dNormalizeZh" type="checkbox" />
          <span class="h2d-checkbox-copy">
            <strong>规范中文排版</strong>
            <small>关闭时忠实保留原网页样式；开启后统一微软雅黑、合并多余空段、将段首 &amp;nbsp; 转为首行缩进 2 字符，并自动加深浅色文字</small>
          </span>
        </label>
      </div>

      <!-- 主操作按钮 -->
      <div class="h2d-actions">
        <button id="h2dExportBtn" class="h2d-btn h2d-btn--primary" type="button" disabled>导出 Word (.docx)</button>
        <button id="h2dClearBtn" class="h2d-btn" type="button" hidden>清空</button>
      </div>
    </div>

    <!-- 右栏：诊断与白底纸面预览 -->
    <div class="h2d-right">
      <div class="h2d-preview-bar">
        <span class="h2d-preview-bar__title">Word 纸面预览（A4）</span>
        <span class="h2d-preview-bar__meta" id="h2dPreviewMeta">等待输入</span>
      </div>

      <div class="h2d-diag-bar" id="h2dDiagBar" hidden role="status" aria-live="polite"></div>

      <div class="h2d-preview-stage">
        <div class="h2d-preview-empty" id="h2dPreviewEmpty">
          <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="8" y1="13" x2="16" y2="13"/>
            <line x1="8" y1="17" x2="13" y2="17"/>
          </svg>
          <p class="h2d-preview-empty__title">粘贴网页内容或上传 HTML 文件后，这里会实时呈现导出效果</p>
          <p class="h2d-preview-empty__hint">切换「页面边距」或「规范中文排版」会即时更新纸面，所见即所导</p>
        </div>
        <div class="h2d-paper" id="h2dPreviewPaper" hidden></div>
      </div>
    </div>
  </div>

  <div id="h2dToast" class="h2d-toast" role="status" aria-live="polite"></div>
</div>`;
}
