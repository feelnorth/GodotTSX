#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const diagnosticsReport = read("tools/commercial-diagnostics/write-diagnostics-report.cjs");
assert.match(diagnosticsReport, /normalizeStartupSummary/);
assert.match(diagnosticsReport, /normalizeDiagnosticError/);
assertIncludes(diagnosticsReport, text("启动摘要"));
assertIncludes(diagnosticsReport, text("运行日志"));
assertIncludes(diagnosticsReport, text("错误"));
assertNoMojibake("diagnostics report writer", diagnosticsReport);

const matrix = read("docs/project/mini-game-platform-commercial-matrix.md");
assertIncludes(matrix, text("Android | 内嵌 JS 引擎导出 | 已通过 APK 导出与真机运行验收"));
assertIncludes(matrix, text("商业启动诊断"));
assertIncludes(matrix, text("商业启动诊断已通过自动门禁与目标平台人工采样"));
assertIncludes(matrix, text("最终商业闭合：未闭合"));
assertNoMojibake("commercial matrix", matrix);

const evidence = read("docs/project/commercial-startup-diagnostics-evidence.md");
for (const expected of [
  "wechat-jsvm",
  "douyin-jsvm",
  "quickjs-ng",
  "微信",
  "抖音",
  "Windows",
  "Android",
  "通过",
]) {
  assertIncludes(evidence, text(expected));
}
assertNoMojibake("startup diagnostics evidence", evidence);

const manual = read("docs/project/ts-development-manual-acceptance.md");
assertIncludes(manual, text("## 11. 启动日志验收"));
assertIncludes(manual, "wechat-jsvm");
assertIncludes(manual, "douyin-jsvm");
assertIncludes(manual, "quickjs-ng");
assertIncludes(manual, text("启动日志验收已在微信、抖音、Windows、Android 范围内通过"));
assertIncludes(manual, text("不得声明“完整最终商业级全平台闭合”"));

const wechatValidator = read("tests/validate-wechat-minigame-package.cjs");
const douyinValidator = read("tests/validate-douyin-minigame-package.cjs");
assert.match(wechatValidator, /wechat-jsvm/);
assert.match(douyinValidator, /douyin-jsvm/);
assert.match(wechatValidator, /jsbradge-startup-summary/);
assert.match(douyinValidator, /jsbradge-startup-summary/);

console.log("Commercial startup diagnostics acceptance passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function text(value) {
  return value;
}

function assertIncludes(source, expected) {
  assert.ok(source.includes(expected), `Expected source to include: ${expected}`);
}

function assertNoMojibake(label, source) {
  const mojibakePattern =
    /锟絴閿焲鏉﹟闂亅閺墊閻瓅閸焲瀵皘閹秥瀹竱妤爘鐠簗缁媩濡瘄鐎箌缁緗鎼磡闂倈妫磡閸殀娑搢涓剕涔剕涔€|涔涔祙閵唡鈧?/u;
  assert.doesNotMatch(source, mojibakePattern, `${label} should not contain replacement characters or mojibake tokens.`);
}
