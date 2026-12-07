"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");

const abiSource = read("native/godottsx_runtime/web/godottsx_typed_abi_v2.cpp");
const abiHeader = read("native/godottsx_runtime/web/godottsx_typed_abi_v2.h");
const templateSource = read("tools/godot-web-minigame-template/godot-web-minigame-template.cjs");
const typedAbiSdk = read("mini-game-host/shared-sdk/godot-typed-abi.js");
const wechatPackager = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
const douyinPackager = read("tools/package-douyin-minigame/package-douyin-minigame.cjs");

assert.doesNotMatch(abiSource, /\bEM_ASM\b|\bEM_JS\b|emscripten_run_script/,
  "小游戏 side module 不得携带需要 eval 的 EM_ASM/EM_JS 段。");
assert.match(abiHeader, /uint32_t\s+godottsx_typed_abi_runtime_id\s*\(\s*\)/,
  "Typed ABI 必须通过原生导出提供 runtimeId，不能由 C++ 注入 JS 全局变量。");
assert.match(templateSource, /dylib-export-registry/);
assert.match(templateSource, /__godottsxDynamicLibraryExports/,
  "Godot 主模块必须按动态库路径公开真实 side-module exports。");
assert.match(typedAbiSdk, /"godottsx_typed_abi_runtime_id"/,
  "小游戏 Typed ABI SDK 必须把 runtimeId 查询作为强制原生导出。");
assert.match(typedAbiSdk, /exports\.godottsx_typed_abi_runtime_id\s*\(\s*\)/,
  "小游戏 Typed ABI SDK 必须从原生会话查询 runtimeId。");

for (const [label, source] of [["微信", wechatPackager], ["抖音", douyinPackager]]) {
  assert.match(source, /__godottsxGodotModule/,
    `${label}宿主必须从 Godot 主模块取得动态库导出。`);
  assert.match(source, /__godottsxDynamicLibraryExports/,
    `${label}宿主必须使用动态库导出注册表。`);
  assert.match(source, /godottsx_typed_abi_runtime_id/,
    `${label}宿主必须从原生 ABI 查询 runtimeId。`);
  assert.doesNotMatch(source, /root\.__godottsxGodotWasmModule\s*=\s*bridge/,
    `${label}宿主不得依赖 side module 内 EM_ASM 注入。`);
}

const wasmPath = path.join(
  root,
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
);
if (fs.existsSync(wasmPath)) {
  const module = new WebAssembly.Module(fs.readFileSync(wasmPath));
  const exports = new Set(WebAssembly.Module.exports(module).map(entry => entry.name));
  for (const requiredExport of ["godottsx_typed_abi_resume_v2", "godottsx_typed_abi_discard_v2"]) {
    assert.ok(
      exports.has(requiredExport),
      `Commercial WASM must export ${requiredExport} for resumable response lifecycle management.`,
    );
  }
  assert.ok(!exports.has("__start_em_asm") && !exports.has("__stop_em_asm"),
    "商业 WASM 不得包含会触发 Emscripten addEmAsm/eval 的段。");
  assert.ok(exports.has("godottsx_typed_abi_runtime_id"),
    "商业 WASM 必须导出 godottsx_typed_abi_runtime_id。");
}

console.log("小游戏 side module 无 eval 回归通过。");
