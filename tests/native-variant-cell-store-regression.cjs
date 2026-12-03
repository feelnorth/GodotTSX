#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const header = read("native/jsbradge_runtime/core/jsbradge_variant_cell_store.h");
const source = read("native/jsbradge_runtime/core/jsbradge_variant_cell_store.cpp");
const callFrameHeader = read("native/jsbradge_runtime/core/jsbradge_typed_call_frame.h");
const callFrameSource = read("native/jsbradge_runtime/core/jsbradge_typed_call_frame.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const headlessValidation = read("godot-js-bridge-demo/tests/headless_variant_cell_store_validation.gd");

for (const field of ["runtime_id", "slot", "generation", "kind"]) {
  assert.match(header, new RegExp(`uint32_t\\s+${field}`));
}
for (const method of [
  "start_session",
  "create",
  "read",
  "write",
  "size",
  "get_indexed",
  "set_indexed",
  "push_back",
  "clear",
  "has_key",
  "erase_key",
  "duplicate",
  "release",
  "enqueue_release",
  "flush_release_queue",
  "flush_release_queue_at_safepoint",
  "teardown",
  "snapshot",
  "release_queue_token",
]) {
  assert.match(header, new RegExp(`\\b${method}\\(`), `VariantCellStore 缺少 ${method}。`);
}
assert.match(header, /JSB_VARIANT_CELL_KIND_PACKED_ARRAY\s*=\s*4/);
assert.match(header, /class JsBradgeVariantCellReleaseQueue/);
assert.match(header, /std::shared_ptr<JsBradgeVariantCellReleaseQueue>/);
for (const error of [
  "WRONG_RUNTIME",
  "STALE_HANDLE",
  "WRONG_KIND",
  "WRONG_THREAD",
  "STORE_DISPOSED",
  "INDEX_OUT_OF_BOUNDS",
  "TYPE_MISMATCH",
]) {
  assert.match(header, new RegExp(`JSB_VARIANT_CELL_${error}`));
}
for (const field of [
  "direct_operation_count",
  "release_queue_drain_count",
  "release_queue_drained_handle_count",
  "safepoint_flush_count",
]) {
  assert.match(header, new RegExp(`uint64_t\\s+${field}`), `VariantCellStore telemetry 缺少 ${field}。`);
}
assert.match(source, /std::this_thread::get_id\(\) == owner_thread/);
assert.match(source, /advance_generation\(/);
assert.doesNotMatch(source, /cell\.generation \+= 1/);
assert.match(source, /std::terminate\(\)/, "非 owner thread 析构必须 fail-closed。遇到错误线程时不能隐式析构 Cell::value。");
assert.match(source, /pending_releases/);
assert.match(source, /active_count/);
assert.match(source, /close_and_drain/);
assert.match(source, /first_error/);
assert.doesNotMatch(source, /Variant::call\s*\(/, "直接容器操作不得按字符串方法名调用 Variant::call。");

for (const include of [
  "packed_byte_array.hpp",
  "packed_int32_array.hpp",
  "packed_int64_array.hpp",
  "packed_float32_array.hpp",
  "packed_float64_array.hpp",
  "packed_string_array.hpp",
  "packed_vector2_array.hpp",
  "packed_vector3_array.hpp",
  "packed_vector4_array.hpp",
  "packed_color_array.hpp",
]) {
  assert.match(source, new RegExp(include.replace(".", "\\.")), `缺少 ${include}。`);
}
for (const type of [
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
]) {
  assert.match(source, new RegExp(`Variant::${type}`), `缺少 ${type} 直接分派。`);
}

for (const method of ["size", "get_indexed", "set_indexed", "push_back", "clear", "has_key", "erase_key", "duplicate"]) {
  const body = findMethodBody(source, `JsBradgeVariantCellStore::${method}`);
  assert.doesNotMatch(body, /\b(read|write)\s*\(/, `${method} 不得经过 public read/write 复制整份 Variant。`);
  assert.doesNotMatch(body, /flush_release_queue|release_queue/, `${method} 不得 drain release queue 或获取其 mutex。`);
  assert.match(body, /validate_handle\s*\(/, `${method} 必须直接验证 runtime/generation/kind。`);
}
for (const method of ["size", "get_indexed", "set_indexed", "push_back", "clear", "duplicate"]) {
  const body = findMethodBody(source, `JsBradgeVariantCellStore::${method}`);
  for (const type of [
    "PACKED_BYTE_ARRAY",
    "PACKED_INT32_ARRAY",
    "PACKED_INT64_ARRAY",
    "PACKED_FLOAT32_ARRAY",
    "PACKED_FLOAT64_ARRAY",
    "PACKED_STRING_ARRAY",
    "PACKED_VECTOR2_ARRAY",
    "PACKED_VECTOR3_ARRAY",
    "PACKED_VECTOR4_ARRAY",
    "PACKED_COLOR_ARRAY",
  ]) {
    assert.match(body, new RegExp(`Variant::${type}`), `${method} 缺少 ${type} 分派。`);
  }
}
for (const helper of ["packed_array_set", "packed_array_push_back", "packed_array_clear"]) {
  assert.match(
    findMethodBody(source, helper),
    /storage\s*=\s*array/,
    `${helper} 必须把写时复制后的 PackedArray 回写到 Cell::value。`,
  );
}
const packedDuplicateBody = findMethodBody(source, "packed_array_duplicate");
assert.doesNotMatch(
  packedDuplicateBody,
  /\.duplicate\s*\(/,
  "PackedArray duplicate 应使用 Godot COW 值拷贝，避免在尚未写入时 eager 深拷贝 native storage。",
);
assert.match(packedDuplicateBody, /return PackedArray\(storage\)/);
const compatibilityFlushBody = findMethodBody(source, "JsBradgeVariantCellStore::flush_release_queue");
assert.doesNotMatch(
  compatibilityFlushBody,
  /drain_release_queue_on_owner_thread|->drain\s*\(/,
  "兼容 flush 仍被普通 wrapper 调用，不得获取 release queue mutex。",
);
const releaseBody = findMethodBody(source, "JsBradgeVariantCellStore::release");
assert.doesNotMatch(
  releaseBody,
  /drain_release_queue_on_owner_thread|release_queue/,
  "显式 owner-thread release 已精确释放 handle，不得为无关 GC queue 获取 mutex；queue 只在 safepoint/teardown 排空。",
);
const safepointBody = findMethodBody(source, "JsBradgeVariantCellStore::flush_release_queue_at_safepoint");
assert.match(safepointBody, /drain_release_queue_on_owner_thread\s*\(/);
assert.match(source, /release_queue_drain_count\s*\+=\s*1/);
assert.match(source, /release_queue_drained_handle_count\s*\+=\s*releases\.size\(\)/);
assert.match(source, /safepoint_flush_count\s*\+=\s*1/);
assert.match(source, /cell\.generation\s*!=\s*handle\.generation/);
assert.match(source, /handle\.runtime_id\s*!=\s*store_runtime_id/);
assert.match(source, /cell\.kind\s*!=\s*handle\.kind/);
assert.match(source, /std::numeric_limits<uint8_t>::max\(\)/);
assert.match(source, /std::numeric_limits<int32_t>::min\(\)/);
assert.match(source, /std::numeric_limits<int32_t>::max\(\)/);
for (const key of [
  "createCount",
  "directOperationCount",
  "releaseQueueDrainCount",
  "releaseQueueDrainedHandleCount",
  "safepointFlushCount",
]) {
  assert.match(source, new RegExp(`result\\["${key}"\\]`), `snapshot 缺少 ${key}。`);
}
assert.match(runtimeSource, /variant_cells\(\)\.start_session\(\)/);
assert.match(
  runtimeSource,
  /call_runtime_function_at_safepoint[\s\S]*variant_cells\(\)\.flush_release_queue_at_safepoint\(\)/,
  "每个原生到 JS 的 job 边界必须排空 VariantCell release queue。",
);
assert.doesNotMatch(
  runtimeSource.replace(/Dictionary JsBradgeRuntime::call_runtime_function_at_safepoint[\s\S]*?\n\}/, ""),
  /runtime_backend\(\)\.call_function/,
  "原生到 JS 的调用不得绕过统一 safepoint。",
);
assert.match(runtimeSource, /evaluate_runtime_source_at_safepoint[\s\S]*flush_release_queue_at_safepoint/);
assert.match(runtimeSource, /set_runtime_global_json_at_safepoint[\s\S]*flush_release_queue_at_safepoint/);
assert.match(runtimeSource, /run_runtime_gc[\s\S]*flush_release_queue_at_safepoint/);
assert.match(runtimeSource, /variant_cells\(\)\.teardown\(\)/);

for (const flag of ["INPUT", "OUTPUT", "INOUT", "HANDLE", "SNAPSHOT"]) {
  assert.match(callFrameHeader, new RegExp(`JSBRADGE_TYPED_ARG_${flag}`));
}
assert.match(callFrameHeader, /struct JsBradgeTypedArgDescriptorV2/);
assert.match(callFrameHeader, /struct JsBradgeTypedMutationRecordV2/);
assert.match(callFrameHeader, /push_v2\(/);
assert.match(callFrameHeader, /push_mutation\(/);
assert.match(callFrameSource, /mutation_count/);
assert.match(runtimeSources, /core\/jsbradge_variant_cell_store\.cpp/);
assert.match(registryHeader, /JsBradgeVariantCellStore\s*&variant_cells\(\)/);
assert.match(registryHeader, /JsBradgeVariantCellStore\s+variant_cell_store/);
assert.match(runtimeHeader, /Dictionary get_variant_cell_store_report\(\) const/);
assert.match(runtimeSource, /D_METHOD\("get_variant_cell_store_report"\)/);
for (const evidence of [
  "aliasConflictZeroCommit",
  "equalAliasCommit",
  "missingMutationRejected",
  "duplicateArgumentMutationRejected",
  "directArrayPassed",
  "directDictionaryPassed",
  "packedAllPassed",
  "staleGenerationRejected",
  "wrongRuntimeRejected",
  "outOfBoundsRejected",
  "typeMismatchRejected",
  "packedRangeRejected",
  "ordinaryOperationsNoDrain",
  "wrongThreadRejected",
  "teardownAccessRejected",
  "releaseQueueSafepointPassed",
]) {
  assert.match(headlessValidation, new RegExp(evidence));
}
assert.doesNotMatch(headlessValidation, /after\.get\("directOperationCount"[^\n]*==\s*0/);
for (const evidence of [
  "directOperationCount",
  "releaseQueueDrainCount",
  "releaseQueueDrainedHandleCount",
  "safepointFlushCount",
]) {
  assert.match(headlessValidation, new RegExp(evidence), `Godot 验证缺少 ${evidence}。`);
}
console.log("Native VariantCellStore 与 CallFrame v2 结构回归通过。");

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `缺少文件：${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function findMethodBody(text, signature) {
  const start = text.indexOf(signature);
  assert.notEqual(start, -1, `缺少方法实现：${signature}`);
  const open = text.indexOf("{", start);
  assert.notEqual(open, -1, `方法缺少函数体：${signature}`);
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    if (text[index] === "}") depth -= 1;
    if (depth === 0) return text.slice(open, index + 1);
  }
  assert.fail(`方法函数体未闭合：${signature}`);
}
