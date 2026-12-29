import assert from "node:assert/strict";
import {
  parseCssColorToHex,
  pxToPt,
  isBoldWeight,
  normalizeFontFamily,
  parseDataImageUrl,
} from "../src/tools/html-to-docx/dom-extractor.js";

assert.deepEqual(parseCssColorToHex("rgb(68, 68, 68)"), { hex: "444444", transparent: false });
assert.deepEqual(parseCssColorToHex("rgba(0, 0, 0, 0)"), { hex: null, transparent: true });
assert.deepEqual(parseCssColorToHex("rgba(19, 133, 238, 0.9)"), { hex: "1385EE", transparent: false });
assert.deepEqual(parseCssColorToHex("transparent"), { hex: null, transparent: true });

assert.equal(pxToPt("16px"), 12);
assert.equal(pxToPt("14px"), 10.5);
assert.equal(pxToPt("auto"), null);

assert.equal(isBoldWeight("bold"), true);
assert.equal(isBoldWeight("700"), true);
assert.equal(isBoldWeight("600"), true);
assert.equal(isBoldWeight("400"), false);
assert.equal(isBoldWeight("normal"), false);

assert.equal(normalizeFontFamily('"Microsoft YaHei", "PingFang SC", sans-serif'), "微软雅黑");
assert.equal(normalizeFontFamily('"Songti SC", Georgia, serif'), "宋体");
assert.equal(normalizeFontFamily("monospace"), "Consolas");

const parsedImg = parseDataImageUrl("data:image/png;base64,AQID");
assert.ok(parsedImg);
assert.equal(parsedImg.mime, "image/png");
assert.deepEqual([...parsedImg.bytes], [1, 2, 3]);
assert.equal(parseDataImageUrl("https://example.com/a.png"), null);

console.log("html-to-docx extractor unit tests passed");
