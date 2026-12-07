#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  const fullPath = path.join(root, relativePath);
  assert.ok(fs.existsSync(fullPath), `缺少文件：${relativePath}`);
  return fs.readFileSync(fullPath, "utf8");
}

function countLines(text) {
  return text.replace(/\r\n/gu, "\n").split("\n").length;
}

// 1. 验证 TS 内核 -> .inc 生成器幂等与严格类型检查
const checkRun = childProcess.spawnSync(
  process.execPath,
  [path.join(root, "tools/v8-kernel-bootstrap/generate-v8-kernel-bootstrap.cjs"), "--check"],
  { cwd: root, encoding: "utf8", windowsHide: true },
);
assert.equal(checkRun.status, 0, checkRun.stderr || checkRun.stdout);
assert.match(checkRun.stdout, /v8_kernel_bootstrap:verified:2/u);

const kernelTsconfig = JSON.parse(read("native/godottsx_runtime/backends/v8/kernel/tsconfig.json"));
assert.equal(kernelTsconfig.compilerOptions.strict, true);
assert.equal(kernelTsconfig.compilerOptions.noUnusedLocals, true);
assert.equal(kernelTsconfig.compilerOptions.noUnusedParameters, true);

// 2. 验证废弃单原型缓存与未接线死代码已彻底清除，且多类分发表 + 动态槽位扩容契约就位
const fastKernelTs = read("native/godottsx_runtime/backends/v8/kernel/v8_fast_suite_kernel.ts");
const consoleKernelTs = read("native/godottsx_runtime/backends/v8/kernel/v8_console_capture_kernel.ts");
const fastKernelInc = read("native/godottsx_runtime/backends/v8/v8_fast_suite_js.inc");
const consoleKernelInc = read("native/godottsx_runtime/backends/v8/v8_console_capture_js.inc");
const behaviourRuntimeTs = read("js-core/behaviour-runtime.ts");

for (const deadSymbol of [
  /\bubCallUpd\b/u,
  /\bubCheckHotExit\b/u,
  /\bprotoHooklessClean\b/u,
  /\bhotUpdProto\b/u,
  /\bhooklessRegProto\b/u,
]) {
  assert.doesNotMatch(fastKernelTs, deadSymbol);
  assert.doesNotMatch(fastKernelInc, deadSymbol);
  assert.doesNotMatch(behaviourRuntimeTs, deadSymbol);
}
assert.ok(consoleKernelTs.length > 100 && consoleKernelInc.length > 100);

for (const requiredKernelContract of [
  /\bconst classEntries: ClassDispatchEntry\[\] = \[\]/u,
  /\bqueryClassDispatchSpec\b/u,
  /\bspecHooklessReg\b/u,
  /\bspecHotUpd\b/u,
  /\bspecHotExit\b/u,
  /\bfunction growSlotFlags\(/u,
  /\bslotCtrl\[8 \+ i\]/u,
]) {
  assert.match(fastKernelTs, requiredKernelContract);
}

// 3. 验证 P1 C++ 动态扩容槽位表与多类直通分发表结构，以及 P2 模块化编译单元拆分与分层隔离
const internalHeader = read("native/godottsx_runtime/backends/v8/v8_runtime_internal.h");
const v8RuntimeCpp = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
const v8LifecycleCpp = read("native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp");
const v8FastConsoleCpp = read("native/godottsx_runtime/backends/v8/v8_fast_console.cpp");
const v8InspectorCpp = read("native/godottsx_runtime/backends/v8/v8_inspector_debug.cpp");
const coreRuntimeCpp = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const registerTypesCpp = read("native/godottsx_runtime/godot/register_types.cpp");
const runtimeSourcesPy = read("native/godottsx_runtime/build/scons/runtime_sources.py");
const buildWindowsV8 = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
const artifactFreshness = read("tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

assert.match(internalHeader, /struct ScriptClassFastDispatch\b/u);
assert.match(internalHeader, /std::vector<HotInstanceSlot>\s+hot_slots/u);
assert.match(internalHeader, /bool\s+grow_hot_slots\(/u);
assert.match(internalHeader, /uint32_t\s+alloc_hot_slot\(/u);
assert.match(v8LifecycleCpp, /#include "v8_fast_suite_js\.inc"/u);
assert.match(v8LifecycleCpp, /query_class_dispatch_spec/u);
assert.match(v8FastConsoleCpp, /#include "v8_console_capture_js\.inc"/u);
assert.match(coreRuntimeCpp, /std::vector<void\s*\*>\s+slots/u);

for (const [label, content, maxLines] of [
  ["v8_runtime_internal.h", internalHeader, 1000],
  ["v8_runtime.cpp", v8RuntimeCpp, 4000],
  ["v8_lifecycle_dispatch.cpp", v8LifecycleCpp, 4000],
  ["v8_fast_console.cpp", v8FastConsoleCpp, 1000],
  ["v8_inspector_debug.cpp", v8InspectorCpp, 1000],
]) {
  const lines = countLines(content);
  assert.ok(lines <= maxLines, `${label} 行数超出模块化上限：${lines} > ${maxLines}`);
}

for (const unit of [
  "backends/v8/v8_runtime.cpp",
  "backends/v8/v8_lifecycle_dispatch.cpp",
  "backends/v8/v8_fast_console.cpp",
  "backends/v8/v8_inspector_debug.cpp",
]) {
  assert.match(runtimeSourcesPy, new RegExp(unit.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
}

assert.doesNotMatch(registerTypesCpp, /backends\/v8\//u, "godot/register_types.cpp 不得跨层包含后端私有头文件");
assert.match(buildWindowsV8, /generate-v8-kernel-bootstrap\.cjs/u);
assert.match(artifactFreshness, /v8-kernel-bootstrap/u);
assert.match(artifactFreshness, /"\.ts"/u);

console.log("V8 TS 内核自举、多类分发表、动态槽位扩容与模块化拆分回归门禁通过。");
