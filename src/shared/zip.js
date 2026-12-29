/**
 * 纯前端共享 ZIP 打包工具（Store 模式 + UTF-8 文件名标志）
 * 供图片压缩批量下载与 HTML 转 Word（.docx）等工具复用。
 */

const encoder = new TextEncoder();

export const DEFAULT_MAX_ZIP_TOTAL = 500 * 1024 * 1024;
const UTF8_FLAG = 0x0800;

/**
 * @typedef {Object} ZipEntryInput
 * @property {string} name
 * @property {Uint8Array | string} [data]
 * @property {Blob} [blob]
 */

/**
 * @typedef {Object} BuildZipOptions
 * @property {number} [maxTotalBytes]
 * @property {string} [mime]
 */

/**
 * 将条目转换为 Uint8Array 字节数组
 * @param {ZipEntryInput} entry
 * @returns {Promise<Uint8Array>}
 */
async function resolveEntryBytes(entry) {
  if (entry.data instanceof Uint8Array) {
    return entry.data;
  }
  if (typeof entry.data === "string") {
    return encoder.encode(entry.data);
  }
  if (entry.blob instanceof Blob) {
    return new Uint8Array(await entry.blob.arrayBuffer());
  }
  throw new Error(`打包失败：条目 "${entry.name}" 缺少数据`);
}

/**
 * 构建 ZIP 字节数组（Store 模式，不依赖外部库）
 * @param {ZipEntryInput[]} entries
 * @param {BuildZipOptions} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function buildZipBytes(entries, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_ZIP_TOTAL;
  /** @type {Array<{ name: string, bytes: Uint8Array }>} */
  const resolved = [];
  let totalSize = 0;

  for (const entry of entries) {
    const bytes = await resolveEntryBytes(entry);
    totalSize += bytes.byteLength;
    if (totalSize > maxTotalBytes) {
      const limitLabel =
        maxTotalBytes >= 1024 * 1024
          ? `${Math.round(maxTotalBytes / 1024 / 1024)} MB`
          : `${maxTotalBytes} B`;
      throw new Error(`打包失败：总大小超过 ${limitLabel} 限制，请减少文件体积或数量。`);
    }
    resolved.push({ name: entry.name, bytes });
  }

  /** @type {Uint8Array[]} */
  const localParts = [];
  /** @type {Uint8Array[]} */
  const centralParts = [];
  let offset = 0;

  for (const item of resolved) {
    const data = item.bytes;
    const name = encoder.encode(item.name);
    const crc = crc32(data);
    const local = concatParts([
      u32(0x04034b50),
      u16(20),
      u16(UTF8_FLAG),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(data.byteLength),
      u32(data.byteLength),
      u16(name.byteLength),
      u16(0),
      name,
      data,
    ]);
    localParts.push(local);

    const central = concatParts([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(UTF8_FLAG),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(data.byteLength),
      u32(data.byteLength),
      u16(name.byteLength),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    centralParts.push(central);
    offset += local.byteLength;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
  const end = concatParts([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(resolved.length),
    u16(resolved.length),
    u32(centralSize),
    u32(offset),
    u16(0),
  ]);

  return concatParts([...localParts, ...centralParts, end]);
}

/**
 * 构建 ZIP Blob（支持指定 MIME，例如 OOXML .docx）
 * @param {ZipEntryInput[]} entries
 * @param {BuildZipOptions} [options]
 * @returns {Promise<Blob>}
 */
export async function buildZip(entries, options = {}) {
  const bytes = await buildZipBytes(entries, options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: options.mime || "application/zip" });
}

/**
 * @param {Uint8Array[]} parts
 * @returns {Uint8Array}
 */
function concatParts(parts) {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** @param {number} value @returns {Uint8Array} */
function u16(value) {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

/** @param {number} value @returns {Uint8Array} */
function u32(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** @param {Uint8Array} bytes @returns {number} */
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
