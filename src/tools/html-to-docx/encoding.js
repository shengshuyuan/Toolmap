/**
 * HTML 输入编码检测（UTF-8 / GB18030）、输入来源归类与安全文件名生成
 */

import { escapeHtml } from "../../shared/escape.js";

export const MAX_HTML_BYTES = 10 * 1024 * 1024;

const utf8Encoder = new TextEncoder();
const HTML_TAG_PATTERN =
  /<!doctype\s+html|<html\b|<head\b|<body\b|<style\b|<h[1-6]\b|<p\b|<div\b|<table\b|<ul\b|<ol\b|<section\b|<article\b|<blockquote\b|<pre\b|<br\s*\/?>/i;
const GB_META_PATTERN = /charset\s*=\s*["']?\s*(gbk|gb2312|gb18030)\b/i;

/**
 * 自动检测字节流编码（UTF-8 优先，无效 UTF-8 或 GB meta 乱码时回退 GB18030）
 * @param {Uint8Array} bytes
 * @returns {{ html: string, encoding: "utf-8" | "gb18030" }}
 */
export function decodeHtmlBytes(bytes) {
  if (bytes.byteLength > MAX_HTML_BYTES) {
    throw new Error("文件超过 10 MB 限制，请拆分或精简后再导入");
  }
  try {
    const html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (GB_META_PATTERN.test(html.slice(0, 4096)) && html.includes("\uFFFD")) {
      return { html: new TextDecoder("gb18030").decode(bytes), encoding: "gb18030" };
    }
    return { html, encoding: "utf-8" };
  } catch {
    return { html: new TextDecoder("gb18030").decode(bytes), encoding: "gb18030" };
  }
}

/**
 * 判断纯文本是否像是 HTML 源码片段
 * @param {string} text
 * @returns {boolean}
 */
export function looksLikeHtmlSource(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return false;
  return HTML_TAG_PATTERN.test(trimmed);
}

/**
 * 校验输入大小并归类输入来源（文件 / 富文本 HTML / HTML 源码 / 纯文本）
 * @param {{ html?: string, plainText?: string, fileName?: string }} input
 * @returns {{ html: string, sourceKind: "rich-html" | "html-source" | "plain-text" | "file", suggestedName: string }}
 */
export function resolveInputPayload(input) {
  const html = typeof input.html === "string" ? input.html : "";
  const plainText = typeof input.plainText === "string" ? input.plainText : "";
  const fileName = typeof input.fileName === "string" ? input.fileName.trim() : "";

  const rawToMeasure = html || plainText;
  if (utf8Encoder.encode(rawToMeasure).byteLength > MAX_HTML_BYTES) {
    throw new Error("输入内容超过 10 MB 限制，请精简后再试");
  }

  const suggestedName = fileName ? stripKnownExt(fileName) : "";

  if (fileName && html.trim()) {
    return { html, sourceKind: "file", suggestedName };
  }
  if (html.trim()) {
    return { html, sourceKind: "rich-html", suggestedName };
  }
  if (plainText.trim()) {
    if (looksLikeHtmlSource(plainText)) {
      return { html: plainText, sourceKind: "html-source", suggestedName };
    }
    const paragraphs = plainText
      .replace(/\r\n?/g, "\n")
      .split(/\n+/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0)
      .map((line) => `<p>${escapeHtml(line)}</p>`)
      .join("\n");
    return { html: paragraphs, sourceKind: "plain-text", suggestedName };
  }

  throw new Error("未检测到可转换的内容");
}

/**
 * 清理非法文件名字符并确保以 .docx 结尾
 * @param {string} name
 * @param {string} [fallback="document"]
 * @returns {string}
 */
export function safeDocxFilename(name, fallback = "document") {
  const withoutExt = stripKnownExt(String(name || "").trim());
  const cleaned = withoutExt
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 80);
  const base = cleaned || fallback;
  return `${base}.docx`;
}

/**
 * @param {string} name
 * @returns {string}
 */
function stripKnownExt(name) {
  return name.replace(/\.(docx|html?|txt)$/i, "");
}
