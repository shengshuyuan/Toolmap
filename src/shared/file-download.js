/**
 * 跨浏览器文件下载通用辅助函数（Blob 与纯文本）
 */

/**
 * 触发浏览器下载 Blob 文件
 * @param {Blob} blob
 * @param {string} fileName
 */
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 跨浏览器文本文件下载通用辅助函数
 * @param {string} content
 * @param {string} filename
 * @param {string} [mime="text/plain;charset=utf-8"]
 */
export function downloadText(content, filename, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  downloadBlob(blob, filename);
}
