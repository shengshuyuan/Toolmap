import assert from "node:assert/strict";
import { crc32, buildZipBytes, buildZip } from "../src/shared/zip.js";

// 1. CRC32 标准测试向量
assert.equal(crc32(new TextEncoder().encode("123456789")).toString(16), "cbf43926");

// 2. 支持 string / Uint8Array / Blob 混合条目与中文 UTF-8 文件名标志
const bytes = await buildZipBytes([
  { name: "word/document.xml", data: "<w:document/>" },
  { name: "协议/说明.bin", data: new Uint8Array([1, 2, 3, 4]) },
  { name: "from-blob.txt", blob: new Blob(["ok"]) },
]);
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
assert.equal(view.getUint32(0, true), 0x04034b50, "应以 Local File Header 签名开头");
assert.equal(view.getUint16(6, true) & 0x0800, 0x0800, "应置位 UTF-8 文件名标志位");
assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, "应以 EOCD 签名结尾");
assert.equal(view.getUint16(bytes.length - 12, true), 3, "EOCD 应记录 3 个条目");

// 3. buildZip 支持自定义 MIME（用于 .docx）
const docxBlob = await buildZip([{ name: "[Content_Types].xml", data: "<Types/>" }], {
  mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});
assert.equal(docxBlob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

// 4. 超过总大小限制时抛出中文错误
await assert.rejects(
  () => buildZipBytes([{ name: "big.bin", data: new Uint8Array(100) }], { maxTotalBytes: 50 }),
  /超过/
);

console.log("zip tests passed");
