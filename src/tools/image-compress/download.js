import { buildZip as buildSharedZip, crc32 } from "../../shared/zip.js";

const MAX_ZIP_TOTAL = 500 * 1024 * 1024;

export { crc32 };

/**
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
 * @param {Array<{ blob: Blob, name: string }>} files
 * @returns {Promise<Blob>}
 */
export async function buildZip(files) {
  let totalSize = 0;
  for (const file of files) {
    totalSize += file.blob.size;
    if (totalSize > MAX_ZIP_TOTAL) {
      throw new Error(`打包失败：总大小超过 ${Math.round(MAX_ZIP_TOTAL / 1024 / 1024)} MB 限制，请减少图片数量。`);
    }
  }
  return buildSharedZip(files, { maxTotalBytes: MAX_ZIP_TOTAL, mime: "application/zip" });
}
