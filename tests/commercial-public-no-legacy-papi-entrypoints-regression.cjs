#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");

const allowedPapiScriptNames = new Set([
  "test:commercial-final-no-legacy-papi-evidence",
  "test:commercial-public-no-legacy-papi-entrypoints",
  "test:commercial-no-papi-hotpath",
  "test:no-papi-hotpath-commercial-scenes",
]);

const forbiddenLegacyScripts = [
  "test:native-godot-papi-dispatcher",
  "test:godot-native-papi-dispatcher",
  "test:native-godot-papi-conformance",
  "test:godot-papi-runtime",
  "generate:godot-api",
  "test:godot-api",
  "test:godot-input-facade",
  "test:generator-errors",
  "test:web-wasm-cpp-dispatcher",
  "generate:native-papi-performance-report",
  "test:native-papi-performance-report",
  "generate:web-wasm-papi-performance-report",
  "test:web-wasm-papi-performance-report",
];

for (const scriptName of forbiddenLegacyScripts) {
  assert.equal(
    Object.hasOwn(packageJson.scripts, scriptName),
    false,
    `商业 package.json 不得继续暴露旧 PAPI 可执行脚本：${scriptName}`,
  );
}

for (const scriptName of Object.keys(packageJson.scripts)) {
  if (allowedPapiScriptNames.has(scriptName)) continue;
  assert.doesNotMatch(
    scriptName,
    /papi|web-wasm-cpp/i,
    `商业 package.json 脚本名不得保留旧 PAPI 命名：${scriptName}`,
  );
}

const releaseBuilder = read("tools/commercial-release-package/build-release-package.cjs");
assert.doesNotMatch(
  releaseBuilder,
  /legacyExcluded|native_godot_papi_dispatcher|godot-papi-runtime|web-wasm-papi-performance|web-wasm-cpp-dispatcher/,
  "商业发布 manifest 不得再把旧 PAPI 当作需要声明的 SDK 组成部分。",
);

for (const legacyPath of [
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp",
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.h",
  "tools/native-papi-performance/report-writer.cjs",
  "tools/web-wasm-papi-performance/report-writer.cjs",
  "tests/native-godot-papi-dispatcher-regression.cjs",
  "tests/run-godot-native-papi-dispatcher-validation.cjs",
  "tests/native-godot-papi-conformance-regression.cjs",
  "tests/godot-papi-runtime-regression.mjs",
  "tools/generate-godot-api/generate-godot-api.cjs",
  "tools/generate-godot-api/commercial-api.exposure.json",
  "tests/godot-api-binding-regression.mjs",
  "tests/godot-api-generator-regression.mjs",
  "tests/godot-api-generator-errors-regression.mjs",
  "tests/godot-input-facade-regression.mjs",
  "tests/native-papi-performance-report-regression.cjs",
  "tests/web-wasm-papi-performance-report-regression.cjs",
  "tests/web-wasm-cpp-dispatcher-regression.cjs",
]) {
  assert.equal(
    fs.existsSync(path.join(root, legacyPath)),
    false,
    `自有旧 PAPI 入口必须移出商业公开面：${legacyPath}`,
  );
}

assert.match(
  packageJson.scripts["test:commercial-no-papi-hotpath"],
  /test:commercial-public-no-legacy-papi-entrypoints/,
  "商业 no-PAPI 聚合门禁必须包含公开入口禁入检查。",
);

console.log("商业公开面 legacy PAPI 入口禁入门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}
