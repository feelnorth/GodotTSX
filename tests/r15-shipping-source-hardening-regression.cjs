#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const root = path.resolve(__dirname, "..");
const source = fs
  .readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_bundle_crypto.cpp"), "utf8")
  .replace(/\r/g, "");

const textCacheFn = definition(source, "bool build_module_text_cache(");
const qpcStartIdx = textCacheFn.indexOf("QueryPerformanceCounter(&qpc_start)");
const hashCallIdx = textCacheFn.indexOf("hash_normalized_text_slice(");
const finishCallIdx = textCacheFn.indexOf("full_ctx.finish(");
const qpcEndIdx = textCacheFn.indexOf("QueryPerformanceCounter(&qpc_end)");
const prefaultIdx = textCacheFn.indexOf("4096");
assert.ok(prefaultIdx > 0 && qpcStartIdx > prefaultIdx, "build_module_text_cache must prefault pages before starting timer");
assert.ok(hashCallIdx > qpcStartIdx && finishCallIdx > hashCallIdx && qpcEndIdx > finishCallIdx, "entire hash loop must stay inside timed interval");

const dbgFlagsFn = definition(source, "uint32_t query_win32_debugger_flags() noexcept");
assert.match(dbgFlagsFn, /ctx\.Dr7\b/u, "hardware register check must inspect enable control bits");

const modFlagsFn = definition(source, "uint32_t query_win32_module_and_proxy_tamper_flags(");
assert.doesNotMatch(modFlagsFn, /GetProcAddress\s*\([^,]+,\s*"/u, "dynamic Win32 symbol lookups must use obfuscated string buffers");
const unlockIdx = modFlagsFn.lastIndexOf("fn_ldr_unlock(");
const authIdx = modFlagsFn.indexOf("verify_win32_authenticode_cached(");
assert.ok(unlockIdx > 0 && authIdx > unlockIdx, "signature verification must execute outside loader lock");

for (const profile of ["compact", "speed"]) {
  const dllFile = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/shipping", profile, "godottsx_runtime.dll");
  if (fs.existsSync(dllFile)) {
    const bytes = fs.readFileSync(dllFile);
    assert.equal(bytes.includes(Buffer.from("LdrLockLoaderLock", "ascii")), false);
    assert.equal(bytes.includes(Buffer.from("LdrUnlockLoaderLock", "ascii")), false);
  }
}

const clearCacheFn = definition(source, "void godottsx_clear_protected_bundle_cache()");
const unregIdx = clearCacheFn.indexOf("uninstall_win32_ldr_dll_whitelist_guard()");
const clearAllowedIdx = clearCacheFn.indexOf("g_allowed_sibling_dlls");
assert.ok(unregIdx > 0 && clearAllowedIdx > unregIdx, "loader notification callback must be unregistered before clearing sibling module table");

console.log("[PASS] R15 shipping hardening invariants verified");
