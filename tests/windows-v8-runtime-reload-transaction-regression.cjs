#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"),
  "utf8",
);
const runtimeSource = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"),
  "utf8",
);
const scriptInstanceHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.h"),
  "utf8",
);
const scriptInstanceSource = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.cpp"),
  "utf8",
);
const fixture = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/tests/headless_windows_v8_reload_transaction_validation.gd"),
  "utf8",
);
const runner = fs.readFileSync(
  path.join(root, "tools/windows-v8-runtime-validation/run-reload-transaction.cjs"),
  "utf8",
);
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);

for (const marker of [
  "godottsx-bundle-source-image-v1",
  "candidate-loading",
  "candidate-restoring",
  "rolling-back",
  "recovery-required",
  "rolledBack",
  "runtimeReady",
  "rollbackRestoredInstanceCount",
]) {
  assert.match(`${runtimeHeader}\n${runtimeSource}`, new RegExp(escapeRegExp(marker), "u"), marker);
}

assert.match(runtimeHeader, /Dictionary\s+committed_bundle_source_image\s*;/u);
assert.match(runtimeHeader, /Dictionary\s+last_reload_result\s*;/u);
assert.match(runtimeHeader, /bool\s+reload_in_progress\s*=\s*false\s*;/u);
assert.match(runtimeHeader, /uint64_t\s+reload_failure_count\s*=\s*0\s*;/u);
assert.match(runtimeHeader, /uint64_t\s+reload_rollback_count\s*=\s*0\s*;/u);
assert.match(runtimeSource, /register_ts_instance_internal\s*\([\s\S]*?bool\s+publish_record/u);
assert.match(runtimeSource, /restore_reload_records[\s\S]*Dictionary\s*&\s*out_staged_records/u);
require("./v8-module-source-data-regression.cjs").verify();
assert.match(runtimeSource, /duplicate_bundle_source_image\(committed_bundle_source_image\)/u);
assert.match(runtimeSource, /script_records\s*=\s*staged_records\.duplicate\(true\)/u);
assert.match(runtimeSource, /finish_reload_transaction\s*\([\s\S]*?"recovery-required"/u);
assert.match(runtimeSource, /runtime_reload_reentrant/u);
assert.match(runtimeSource, /runtime_reload_object_disposed/u);

const unregisterEntryBody = functionBody(
  runtimeSource,
  "Dictionary GodotTSXRuntime::unregister_ts_instance",
);
assert.match(unregisterEntryBody, /unregister_ts_instance_internal\s*\(\s*handle/u);
const unregisterBody = functionBody(
  runtimeSource,
  "Dictionary GodotTSXRuntime::unregister_ts_instance_internal",
);
assert.match(unregisterBody, /__godottsxNativeUnregisterInstance/u);
assert.match(unregisterBody, /script_records\.erase\s*\(\s*handle\s*\)/u);
assert.match(unregisterBody, /payload_store\.release_handle\s*\(\s*handle\s*\)/u);
assert.match(unregisterBody, /nativeCleanupCommitted/u);

const runtimeFunctionBody = functionBody(
  runtimeSource,
  "Dictionary GodotTSXRuntime::call_runtime_function_at_safepoint",
);
assert.match(runtimeFunctionBody, /transport_result/u);
assert.match(runtimeFunctionBody, /runtime_function_result_invalid/u);
assert.match(runtimeFunctionBody, /Variant::DICTIONARY/u);
assert.match(runtimeFunctionBody, /transport_result\["value"\]/u);
for (const signature of [
  "Dictionary GodotTSXRuntime::inspect_debug_variables",
  "Dictionary GodotTSXRuntime::evaluate_debug_expression",
]) {
  assert.doesNotMatch(
    functionBody(runtimeSource, signature),
    /result\s*=\s*result\["value"\]/u,
    `${signature} 不得重复解包 Runtime function 结果`,
  );
}

assert.match(scriptInstanceHeader, /ObjectID\s+runtime_object_id\s*;/u);
assert.match(scriptInstanceHeader, /bool\s+active_in_tree\s*=\s*false\s*;/u);
assert.match(scriptInstanceHeader, /bool\s+runtime_record_registered\s*=\s*false\s*;/u);
assert.match(scriptInstanceSource, /NOTIFICATION_ENTER_TREE/u);
assert.match(scriptInstanceSource, /resolve_cached_runtime_node/u);
assert.match(scriptInstanceSource, /register_external_object[\s\S]*?get\("ok",\s*false\)[\s\S]*?register_ts_instance/u);
assert.match(scriptInstanceSource, /register_ts_instance[\s\S]*?unregister_ts_instance/u);
const scriptInstanceDestructor = functionBody(
  scriptInstanceSource,
  "GodotTSXScriptInstance::~GodotTSXScriptInstance",
);
assert.match(scriptInstanceDestructor, /unregister_(?:native_)?ts_instance\s*\(/u);
const notificationBody = functionBody(
  scriptInstanceSource,
  "void notification_func",
);
const exitTreeOffset = notificationBody.indexOf(
  "case Node::NOTIFICATION_EXIT_TREE:",
);
assert.notEqual(exitTreeOffset, -1, "缺少 EXIT_TREE 活动状态处理");
assert.doesNotMatch(notificationBody.slice(exitTreeOffset), /unregister_(?:native_)?ts_instance/u);

const reloadBody = functionBody(runtimeSource, "Dictionary GodotTSXRuntime::reload_bundle");
assert.match(reloadBody, /reload_bundle_transaction/u);
assert.doesNotMatch(reloadBody, /dispose_runtime_internal\s*\(\s*true\s*\)/u);

const transactionBody = functionBody(
  runtimeSource,
  "Dictionary GodotTSXRuntime::reload_bundle_transaction",
);
assert.match(transactionBody, /preflight_reload_records/u);
assert.match(transactionBody, /committed_bundle_source_image/u);
assert.match(transactionBody, /rolling-back/u);
assert.match(transactionBody, /recovery-required/u);
assert.match(transactionBody, /reload_count\s*\+=\s*1/u);

const restoreBody = functionBody(
  runtimeSource,
  "Dictionary GodotTSXRuntime::restore_reload_records",
);
assert.match(restoreBody, /register_ts_instance_internal\s*\([\s\S]*false/u);
assert.doesNotMatch(restoreBody, /register_ts_instance\s*\(/u);
assert.doesNotMatch(restoreBody, /script_records\s*\[/u);

assert.match(
  runtimeSource,
  /#if\s+GODOTTSX_ENABLE_TEST_PROBES[\s\S]*run_reload_transaction_failure_probe[\s\S]*#endif/u,
);
for (const marker of [
  "candidate-bundle-load",
  "candidate-object-rebind",
  "candidate-instance-restore",
  "preflight-object-disposed",
  "recovery-required",
  "runtime_reload_object_disposed",
  "bundle_manifest_invalid",
  "bundle_entry_execution_failed",
  "cachedSourceRollback",
  "staleRecordRemoved",
  "payloadHandleRemoved",
  "exitTreeIdentityPreserved",
  "windows_v8_reload_transaction_validation_passed",
  "lastBackendSessionTeardown",
]) {
  assert.match(fixture, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.match(runner, /release-v8-test-probes/u);
assert.match(runner, /validationMode:\s*selection\.commonHost \? "common-host-release-and-test-probes" : "public-gdextension-release-and-test-probes"/u);
assert.match(runner, /engineObjectHostSessionOpen/u);
assert.match(runner, /engineObjectHostLiveBindingCount/u);
assert.match(runner, /engineObjectHostCallbacksInFlight/u);
assert.match(runner, /pendingRefTransitionCount/u);
assert.match(runner, /binaryForbiddenMarkersAbsent/u);
assert.match(runner, /public-gdextension/u);
assert.equal(
  packageJson.scripts["test:windows-v8-runtime-reload-transaction"],
  "node tools/windows-v8-runtime-validation/run-reload-transaction.cjs",
);
console.log("Windows V8 Runtime reload transaction regression passed.");

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `缺少函数：${signature}`);
  const open = source.indexOf("{", start + signature.length);
  assert.notEqual(open, -1, `缺少函数体：${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`函数体未闭合：${signature}`);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
