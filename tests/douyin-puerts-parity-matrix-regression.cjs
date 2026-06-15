#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "douyin-puerts-parity", "generate-douyin-puerts-parity.cjs");
const matrixPath = path.join(root, "docs", "project", "douyin-puerts-commercial-parity-matrix.md");
const generatorSource = fs.readFileSync(script, "utf8");

assert.match(
  generatorSource,
  /require\("\.\.\/commercial-final-acceptance-report\/utf8-bom\.cjs"\)/,
  "Douyin Puerts-like matrix generator must use the shared UTF-8 BOM helper",
);
assert.match(
  generatorSource,
  /withUtf8Bom\(render\(\)\)/,
  "Douyin Puerts-like matrix generator must compare and write BOM-prefixed Markdown",
);

run(process.execPath, [script]);
run(process.execPath, [script, "--check"]);

const matrix = fs.readFileSync(matrixPath, "utf8");
const rawMatrix = fs.readFileSync(matrixPath);
assert.deepEqual(
  Array.from(rawMatrix.slice(0, 3)),
  [0xef, 0xbb, 0xbf],
  "Douyin Puerts-like matrix Markdown must keep UTF-8 BOM for Windows default readability",
);
assert.match(matrix, /^\uFEFF?# 抖音 Puerts-like 商业级能力矩阵/m);
assert.match(matrix, /本文档由 `tools\/douyin-puerts-parity\/generate-douyin-puerts-parity.cjs` 生成/);
for (const group of [
  "system/lifecycle",
  "logger/update",
  "storage/fileSystem/resource/cache",
  "networkTask",
  "canvas/input",
  "audio/media/font/texture",
  "openCapabilities",
  "diagnostics/release",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(group)), `${group} should be listed.`);
}
for (const stage of ["STAGE_DOUYIN_B", "STAGE_DOUYIN_C", "STAGE_DOUYIN_D", "STAGE_DOUYIN_E"]) {
  assert.match(matrix, new RegExp(stage), `${stage} should be listed.`);
}
assert.match(matrix, /STAGE_DOUYIN_E\.currentPlatformCommercialBaselineClosed = true/);
assert.match(matrix, /STAGE_DOUYIN_E\.finalCommercialClosed = false/);
assert.match(matrix, /STAGE_DOUYIN_E\.matrixClosed = false/);
assert.doesNotMatch(matrix, /\|\s*未闭合\s*\|/);
assert.match(matrix, /npm run test:douyin-core-api-stage-b/);
assert.match(matrix, /npm run test:douyin-media-resource-stage-c/);
assert.match(matrix, /npm run test:douyin-platform-extensions-stage-d/);
assert.match(matrix, /npm run test:douyin-commercial-final-acceptance/);

console.log("Douyin Puerts-like commercial parity matrix regression passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: false,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
