#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const callFrameHeader = read("native/godottsx_runtime/core/godottsx_typed_call_frame.h");
const callFrameSource = read("native/godottsx_runtime/core/godottsx_typed_call_frame.cpp");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const registrySource = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generated = readRepositoryGeneratedTypedBindings(root);
const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const types = read("js-core/godot-native-containers.ts");
const runtimeHeader = read("native/godottsx_runtime/core/godottsx_runtime.h");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const webTypedAbi = read("native/godottsx_runtime/web/godottsx_typed_abi_v2.cpp");
const headlessFixture = read("godot-js-bridge-demo/tests/headless_native_container_wrapper_validation.gd");
const windowsV8Build = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");

assert.match(callFrameHeader, /descriptor\(int argument_index\)/);
assert.match(callFrameHeader, /stage_mutation\(/);
assert.match(callFrameHeader, /clear_mutations\(/);
assert.match(callFrameSource, /GODOTTSX_TYPED_ARG_OUTPUT/);
assert.match(callFrameSource, /GODOTTSX_TYPED_ARG_HANDLE/);

assert.match(registryHeader, /call_typed_method_v2\(/);
assert.match(registryHeader, /commit_mutations\(/);
assert.match(registrySource, /JSB_MUTATION_ALIAS_CONFLICT/);
assert.match(registrySource, /validate_mutation_batch/);
assert.match(registrySource, /commit_mutation_batch/);
assert.match(registrySource, /has_output_descriptors/);
assert.match(runtimeHeader, /run_native_binding_self_test\(\)/);
assert.match(runtimeSource, /JSB_MUTATION_ALIAS_CONFLICT/);
assert.match(runtimeSource, /aliasConflictZeroCommit/);
assert.match(runtimeSource, /missingMutationRejected/);
assert.match(runtimeSource, /duplicateArgumentMutationRejected/);
assert.match(headlessFixture, /run_native_binding_self_test\(\)/);
assert.match(headlessFixture, /aliasConflictZeroCommit/);
assert.match(headlessFixture, /missingMutationRejected/);
assert.match(headlessFixture, /duplicateArgumentMutationRejected/);

assert.match(
  webTypedAbi,
  /encode_variant_descriptor\([\s\S]*?GodotTSXVariantCellMutationTransaction \*transaction/,
  "descriptor encoder 创建的返回 handle 必须可加入当前 mutation transaction。",
);
assert.match(
  webTypedAbi,
  /encode_variant_descriptor\(\s*results\[index\]\.value,[\s\S]*?&transaction\)/,
  "container batch 编码返回值时必须传入当前 transaction。",
);
assert.match(
  webTypedAbi,
  /struct ContainerWorkingState[\s\S]*?Variant original;[\s\S]*?Variant working;/,
  "普通容器 transaction 必须分离 original backing 与预演 working state。",
);
assert.match(
  webTypedAbi,
  /UtilityFunctions::is_same\(state\.original, container\)/,
  "同一 Array/Dictionary backing 的多个 handle 必须合并到同一 working state。",
);
assert.match(
  webTypedAbi,
  /resolve_container_working_value[\s\S]*?duplicate\(false\)/,
  "普通 Array/Dictionary 必须只在 transaction-local working state 中预演。",
);
assert.match(
  webTypedAbi,
  /commit_container_working_states[\s\S]*?original\.assign\(working\)/,
  "成功批次必须原位更新 Array/Dictionary backing，保持共享别名与循环 identity。",
);
assert.doesNotMatch(
  webTypedAbi,
  /variant_cells\(\)\.write\(handle,\s*(?:array|dictionary),\s*&transaction\)/,
  "普通容器成功 mutation 不得用 detached 值替换单个 cell。",
);
assert.match(
  webTypedAbi,
  /commit_mutation_transaction\(transaction\)[\s\S]*?commit_container_working_states\(working_states\)/,
  "响应预留和 cell transaction 成功后才能原位提交共享 backing。",
);

assert.match(generator, /isObservableContainerArgument/);
assert.match(generator, /stage_mutation/);
assert.match(generator, /GodotTSXTypedCallFrame &call_frame/);
assert.doesNotMatch(generator, /GodotTSXTypedCallFrame &frame/);
assert.doesNotMatch(generator, /ResourceLoader\.load_threaded_get_status[\s\S]{0,300}stage_mutation/);
assert.doesNotMatch(generator, /OS\.execute[\s\S]{0,300}stage_mutation/);

for (const method of ["jsb_typed_call_ResourceLoader_load_threaded_get_status", "jsb_typed_call_OS_execute"]) {
  const body = functionBody(generated, method);
  assert.match(body, /stage_mutation/);
}

const frameCollisionBody = functionBody(generated, "jsb_typed_call_Sprite2D_set_frame");
assert.match(frameCollisionBody, /GodotTSXTypedCallFrame &call_frame/);
assert.match(frameCollisionBody, /int64_t frame;/);

for (const [label, source] of [["V8", v8], ["QuickJS", quickjs]]) {
  assert.match(source, /GODOTTSX_TYPED_ARG_INOUT/, `${label} 必须把 inout marker 编码为 v2 descriptor。`);
  assert.match(source, /push_v2\(/, `${label} 必须通过 CallFrame v2 调用。`);
  assert.match(source, /mutation_size\(\)/, `${label} 必须读取 mutation records。`);
  assert.match(source, /CallOutcome/, `${label} 必须仅在 marker 调用时返回 CallOutcome。`);
}
assert.match(
  v8,
  /call_typed_method_v2_validated\(/,
  "V8 必须在重入快照后通过已验证 receiver/Object 批次进入 v2 registry。",
);
assert.match(
  quickjs,
  /call_typed_method_v2\(/,
  "QuickJS 必须通过 handle 兼容入口进入 v2 registry。",
);

const v8SignalConnectBody = cppFunctionBody(
  v8,
  "void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args) {",
);
assert.doesNotMatch(v8SignalConnectBody, /make_v8_call_outcome/);
const v8TypedMethodBody = cppFunctionBody(
  v8,
  "void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {",
);
assert.match(v8TypedMethodBody, /make_v8_call_outcome/);

assert.match(types, /interface InOut</);
assert.match(types, /export function inout</);
assert.match(types, /CallOutcome/);
assert.match(types, /readonly mutationCount: number;/);
assert.match(
  windowsV8Build,
  /path\.join\(root,\s*"\.third_party_cache",\s*"puerts-backend-v8",\s*"v8_13\.6\.233\.17"\)/,
  "统一构建器必须从仓库根目录解析固定 V8 SDK。",
);
assert.match(
  windowsV8Build,
  /`v8_backend_root=\$\{v8BackendRoot\}`/,
  "统一构建器必须把固定 SDK 绝对路径传给 SCons。",
);

console.log("Native 容器 mutation transaction 结构回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function functionBody(source, name) {
  const start = source.indexOf(`${name}(`);
  assert.notEqual(start, -1, `缺少生成函数 ${name}`);
  const next = source.indexOf("\nGodotTSXTypedCallResult ", start + name.length);
  return source.slice(start, next === -1 ? source.length : next);
}

function cppFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `缺少 C++ 函数 ${signature}`);
  const next = source.indexOf("\nvoid ", start + signature.length);
  return source.slice(start, next === -1 ? source.length : next);
}
