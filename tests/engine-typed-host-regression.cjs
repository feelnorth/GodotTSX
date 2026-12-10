#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const abi = read("native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h");
const client = read("native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp");
const runtime = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const runtimeHeader = read("native/godottsx_runtime/core/godottsx_runtime.h");
require("./engine-typed-host-vararg-regression.cjs").run();
const moduleSource = read("native/godottsx_engine_typed_host/engine_typed_host.cpp").replace(/\r/g, "");
const moduleConfig = read("native/godottsx_engine_typed_host/config.py");
const moduleRegistration = read("native/godottsx_engine_typed_host/register_types.cpp");
const runtimeSources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generated = readRepositoryGeneratedTypedBindings(root);
const benchmarkRunner = read("tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const report = JSON.parse(read(".generated/godot-typed-bindings/godot-typed-binding-report.json"));
const packageJson = JSON.parse(read("package.json"));

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`unterminated function: ${signature}`);
}

function functionBodyAt(source, start) {
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `missing function body at ${start}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`unterminated function at ${start}`);
}

assert.match(abi, /GODOTTSX_ENGINE_TYPED_HOST_ABI_VERSION\s+1u/u);
assert.match(abi, /godottsx_get_engine_typed_host_v1/u);
for (const capability of [
  "BOOL_ARG_VOID",
  "INT_ARG_VOID",
  "FLOAT_ARG_VOID",
  "BOOL_RETURN",
  "INT_RETURN",
  "FLOAT_RETURN",
  "BOOL_ARG_DISCARD",
  "INT_ARG_DISCARD",
  "FLOAT_ARG_DISCARD",
  "DESCRIPTOR_RESOLVE",
  "RAW_PTRCALL",
]) {
  assert.match(abi, new RegExp(`GODOTTSX_ENGINE_TYPED_CAPABILITY_${capability}`, "u"));
}

assert.match(client, /gdextension_interface::get_proc_address/u);
assert.match(client, /host->abi_version\s*!=\s*GODOTTSX_ENGINE_TYPED_HOST_ABI_VERSION/u);
assert.match(client, /host->struct_size\s*<\s*offsetof\(GodotTSXEngineTypedHostV1, resolve_vararg_method\)/u);
assert.match(client, /required_capabilities/u);
assert.match(client, /struct LoadedEngineTypedHost/u);
assert.match(client, /g_probe_enabled/u);
assert.match(client, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*g_call_success_count/u);
assert.match(client, /note_engine_typed_host_call_result\(bool ok\)/u);
assert.match(client, /if\s*\(!ok\)\s*g_call_reject_count\.fetch_add/u);
assert.match(client, /std::call_once/u);
assert.match(client, /if\s*\(!g_probe_enabled\.load/u);
assert.match(client, /result\.available\s*=\s*true/u);
assert.match(client, /result\.abi_valid\s*=\s*true/u);
assert.doesNotMatch(client, /ClassDB|MethodBind|Variant/u);

for (const field of [
  "mode",
  "required",
  "probeEnabled",
  "hostAvailable",
  "abiValid",
  "satisfied",
  "callSuccessCounterEnabled",
  "capabilities",
  "resolveSuccessCount",
  "resolveRejectCount",
  "callSuccessCount",
  "callRejectCount",
]) {
  assert.match(runtime, new RegExp(`engine_typed_host_health\\["${field}"\\]`, "u"));
}
assert.match(runtime, /health\["engineTypedHost"\]\s*=\s*engine_typed_host_health/u);
assert.match(runtimeHeader, /engine_typed_host_mode\s*=\s*GODOTTSX_TYPED_HOST_MODE_NAME/u);
const buildConfig = read("native/godottsx_runtime/core/godottsx_build_config.h");
assert.match(buildConfig, /#define GODOTTSX_TYPED_HOST_MODE_NAME "public-gdextension"\s+#else[^]*?#define GODOTTSX_TYPED_HOST_MODE_NAME "engine-typed-host-required"\s+#endif/u);
assert.match(runtime, /engine_typed_host_health\["required"\]\s*=\s*true/u);
assert.doesNotMatch(`${runtimeHeader}\n${runtime}`, /stock-gdextension/u);
assert.match(runtime, /bool GodotTSXRuntime::enforce_engine_typed_host_mode/u);
assert.equal(
  (runtime.match(/enforce_engine_typed_host_mode\(/gu) || []).length,
  3,
  "The shared host policy must be declared once and enforced by both initialization entry points.",
);
assert.match(runtime, /backend_selection_error\s*=\s*"JSB_ENGINE_TYPED_HOST_REQUIRED"/u);
assert.match(runtime, /backend_selection_error\s*=\s*"JSB_ENGINE_TYPED_HOST_ABI_INVALID"/u);
assert.match(runtime, /backend_selection_error\s*=\s*"JSB_ENGINE_TYPED_HOST_MODE_INVALID"/u);
assert.match(benchmarkRunner, /GODOTTSX_ENGINE_TYPED_HOST_MODE/u);
assert.equal(
  packageJson.scripts["test:engine-typed-host-runtime"],
  "node tests/run-engine-typed-host-runtime-validation.cjs",
);
for (const field of [
  "engineTypedHostMode",
  "engineTypedHostRequired",
  "engineTypedHostProbeEnabled",
  "engineTypedHostAvailable",
  "engineTypedHostAbiValid",
  "engineTypedHostSatisfied",
  "engineTypedHostCallSuccessCounterEnabled",
  "engineTypedHostCapabilities",
  "engineTypedHostResolveSuccessCount",
  "engineTypedHostResolveRejectCount",
  "engineTypedHostCallSuccessCount",
  "engineTypedHostCallRejectCount",
]) {
  assert.match(benchmarkRunner, new RegExp(field, "u"));
}

assert.match(moduleConfig, /platform\s*==\s*["']windows["']/u);
assert.match(moduleRegistration, /MODULE_INITIALIZATION_LEVEL_CORE/u);
assert.match(moduleSource, /GDExtension::register_interface_function/u);
assert.match(moduleSource, /ClassDB::get_method/u);
assert.match(moduleSource, /method->get_hash\(\)\s*!=\s*method_hash/u);
assert.match(moduleSource, /method->get_argument_count\(\)\s*==\s*0/u);
assert.match(moduleSource, /method->get_argument_count\(\)\s*==\s*1/u);
assert.equal((moduleSource.match(/method->ptrcall\(/gu) || []).length, 8);
const varargBody = require("./helpers/current-cpp-definition.cjs").functionByName(moduleSource, "call_fixed_vararg_string_name");
const ptrcallHost = moduleSource.replace(varargBody, "");
assert.doesNotMatch(ptrcallHost, /method->call\(|validated_call\(|Variant\s+args/u);
for (const signature of [
  "uint8_t call_bool_arg_void(",
  "uint8_t call_int_arg_void(",
  "uint8_t call_float_arg_void(",
]) {
  const body = functionBody(moduleSource, signature);
  assert.match(body, /method->ptrcall/u);
  assert.doesNotMatch(body, /ClassDB|StringName|Variant|resolve_method/u);
}
for (const signature of [
  "uint8_t call_bool_return(",
  "int64_t call_int_return(",
  "double call_float_return(",
]) {
  const body = functionBody(moduleSource, signature);
  assert.match(body, /method->ptrcall/u);
  assert.doesNotMatch(body, /ClassDB|StringName|Variant|resolve_method/u);
}
const discardBody = functionBody(moduleSource, "uint8_t call_scalar_arg_discard(");
assert.match(discardBody, /method->ptrcall/u);
assert.match(discardBody, /ignored_return/u);
const rawPtrcallBody = functionBody(moduleSource, "uint8_t call_raw_ptrcall(");
assert.match(rawPtrcallBody, /method->ptrcall/u);
assert.doesNotMatch(rawPtrcallBody, /ClassDB|StringName|Variant|resolve_method/u);

assert.match(runtimeSources, /core\/godottsx_engine_typed_host_client\.cpp/u);
assert.match(generator, /static const bool engine_host_available/u);
assert.match(generator, /static const GodotTSXEngineMethodHandleV1 engine_host_method/u);
assert.match(generator, /godottsx_resolve_engine_typed_method/u);
assert.match(generator, /target->_owner/u);
const hostEmitterStart = generator.indexOf("const engineSignature = singleScalarArgVoidKind");
const hostEmitterEnd = generator.indexOf("lines.push(`  target->${method.name}(value);`);", hostEmitterStart);
assert.ok(hostEmitterStart >= 0 && hostEmitterEnd > hostEmitterStart, "engine host emitter block missing");
const hostEmitter = generator.slice(hostEmitterStart, hostEmitterEnd);
assert.doesNotMatch(hostEmitter, /Node3D|rotate_x|set_process|propagate_notification|allowlist/i);

const expectedGeneratedMethods =
  report.generatedV8FastBoolArgVoidMethods +
  report.generatedV8FastIntArgVoidMethods +
  report.generatedV8FastFloatArgVoidMethods;
const expectedSpecializedFastCallSites =
  report.generatedV8FastZeroArgBoolMethods +
  report.generatedV8FastZeroArgIntMethods +
  report.generatedV8FastZeroArgFloatMethods +
  expectedGeneratedMethods +
  report.generatedV8FastRequiredObjectMethods;
const expectedPropertyGetters =
  report.engineTypedHostScalarPropertyDispatchEnabled
    ? report.engineTypedHostEligibleBoolPropertyGetters +
      report.engineTypedHostEligibleIntPropertyGetters +
      report.engineTypedHostEligibleFloatPropertyGetters
    : 0;
const expectedPropertySetters =
  report.engineTypedHostScalarPropertyDispatchEnabled
    ? report.engineTypedHostEligibleBoolPropertySetters +
      report.engineTypedHostEligibleIntPropertySetters +
      report.engineTypedHostEligibleFloatPropertySetters
    : 0;
for (const kind of ["Bool", "Int", "Float"]) {
  assert.equal(
    report[`engineTypedHostEligible${kind}PropertyGetters`],
    report[`generatedScalar${kind}PropertyGetters`],
    `${kind} scalar property getters must have complete engine-host eligibility in the full commercial registry.`,
  );
  assert.equal(
    report[`engineTypedHostEligible${kind}PropertySetters`],
    report[`generatedScalar${kind}PropertySetters`],
    `${kind} scalar property setters must have complete engine-host eligibility in the full commercial registry.`,
  );
}
assert.equal(report.engineTypedHostScalarPropertyDispatchEnabled, true);
assert.equal(report.scalarPropertyDispatchBackend, "engine-typed-host");
const engineHostAvailableDeclarations =
  (generated.match(/static const bool engine_host_available =/gu) || []).length;
assert.equal(
  engineHostAvailableDeclarations,
  report.generatedEngineTypedHostCacheSites * 2,
  "Each Host cache site must declare availability in both mutually exclusive build branches.",
);
assert.equal(
  (generated.match(/static const GodotTSXEngineMethodHandleV1 engine_host_method =/gu) || []).length,
  report.generatedEngineTypedHostMethodCacheSites,
  "Every generated Host method must receive one cached MethodBind handle.",
);
assert.equal(
  (generated.match(/static const GodotTSXEngineMethodHandleV1 engine_host_accessor =/gu) || []).length,
  report.generatedEngineTypedHostAccessorCacheSites,
  "Every generated Host property accessor must cache one MethodBind handle.",
);
assert.equal(
  report.generatedEngineTypedHostCacheSites,
  report.generatedEngineTypedHostMethodCacheSites +
    report.generatedEngineTypedHostAccessorCacheSites,
  "Every Host cache site must be classified as a method or property accessor.",
);
assert.equal(
  report.generatedEngineTypedHostDescriptorResolverSites +
    report.generatedEngineTypedHostScalarResolverSites,
  report.generatedEngineTypedHostCacheSites,
  "Every Host cache site must resolve through exactly one generated resolver family.",
);
assert.equal(
  report.generatedV8FastMethodEntries,
  expectedSpecializedFastCallSites +
    report.generatedV8FastTwoScalarArgVoidMethods +
    report.generatedV8FastTwoScalarArgBoolReturnMethods +
    report.generatedV8FastTwoScalarArgIntReturnMethods +
    report.generatedV8FastTwoScalarArgFloatReturnMethods +
    report.generatedV8FastMultiScalarMethods,
  "The report must account for every generated V8 CFunction entry.",
);
for (const call of [
  "godottsx_call_engine_typed_bool_arg_void",
  "godottsx_call_engine_typed_int_arg_void",
  "godottsx_call_engine_typed_float_arg_void",
]) {
  assert.ok((generated.match(new RegExp(call, "gu")) || []).length > 1, `${call} must be generated broadly.`);
}
assert.doesNotMatch(generated, /engine_host_(?:getter|setter)/u);
for (const signature of [
  "bool godottsx_call_engine_typed_bool_arg_void(",
  "bool godottsx_call_engine_typed_int_arg_void(",
  "bool godottsx_call_engine_typed_float_arg_void(",
]) {
  const body = functionBody(client, signature);
  assert.match(body, /static const GodotTSXEngineTypedHostV1 \*host = godottsx_engine_typed_host\(\)/u);
  assert.equal(
    (body.match(/godottsx_engine_typed_host\(\)/gu) || []).length,
    1,
    `${signature} must resolve the process-level host only during local-static initialization.`,
  );
}

const rotateThunk = generated.match(
  /bool jsb_typed_direct_float_arg_void_call_Node3D_rotate_x[\s\S]*?\n\}/u,
);
assert.ok(rotateThunk, "Node3D.rotate_x generated thunk missing");
assert.match(rotateThunk[0], /static const GodotTSXEngineMethodHandleV1/u);
assert.match(rotateThunk[0], /godottsx_call_engine_typed_float_arg_void/u);
assert.match(rotateThunk[0], /target->rotate_x\(value\)/u);
assert.match(rotateThunk[0], /godottsx_validated_engine_object\(validated\.receiver\)/u);
assert.ok(
  rotateThunk[0].indexOf("godottsx_call_engine_typed_float_arg_void") <
    rotateThunk[0].indexOf("require_validated_receiver_native_ptr"),
  "标量 Host 热链必须先使用 raw Engine owner，godot-cpp wrapper 只能位于 fallback。",
);

for (const [method, argumentName] of [
  ["add_child", "node_engine_object"],
  ["remove_child", "node_engine_object"],
  ["reparent", "newParent_engine_object"],
  ["set_owner", "owner_engine_object"],
]) {
  const body = functionBody(
    generated,
    `bool jsb_typed_direct_required_object_call_Node_${method}`,
  );
  assert.match(body, /const GodotTSXEngineObjectV1 engine_receiver\s*=\s*godottsx_validated_engine_object/u);
  assert.match(body, new RegExp(`GodotTSXEngineObjectV1 ${argumentName} = nullptr`, "u"));
  assert.match(body, /decode_validated_engine_object\s*\(/u);
  assert.match(body, /godottsx_call_engine_typed_raw_ptrcall\s*\(/u);
  assert.ok(
    body.indexOf("godottsx_call_engine_typed_raw_ptrcall") <
      body.indexOf("require_validated_receiver_native_ptr"),
    `Node.${method} 不得在 Host 热链前创建 receiver wrapper。`,
  );
  assert.ok(
    body.indexOf("godottsx_call_engine_typed_raw_ptrcall") <
      body.indexOf("decode_validated_object_pointer"),
    `Node.${method} 不得在 Host 热链前创建 Object 参数 wrapper。`,
  );
  const hostBlock = body.slice(0, body.indexOf("require_validated_receiver_native_ptr"));
  assert.doesNotMatch(
    hostBlock,
    /internal::get_object_instance_binding|ensure_native_wrapper|target->_owner/u,
    `Node.${method} Host 热链只能使用 stable record 中的 raw Engine owner。`,
  );
}

const genericAddChild = functionBody(
  generated,
  "GodotTSXTypedCallResult jsb_typed_call_Node_add_child(",
);
assert.match(
  genericAddChild,
  /const GodotTSXEngineObjectV1 engine_receiver\s*=\s*godottsx_validated_engine_object/u,
);
assert.match(
  genericAddChild,
  /GodotTSXEngineObjectV1 node_engine_object\s*=\s*nullptr/u,
);
assert.ok(
  genericAddChild.indexOf("godottsx_call_engine_typed_raw_ptrcall") <
    genericAddChild.indexOf("require_validated_receiver_native_ptr"),
  "通用 generated method thunk 必须先进入 raw Engine Host，wrapper 只能位于 fallback。",
);
assert.ok(
  genericAddChild.indexOf("godottsx_call_engine_typed_raw_ptrcall") <
    genericAddChild.indexOf("decode_object_pointer"),
  "通用 generated method thunk 的 Object 参数不得在 Host 前物化 wrapper。",
);

let generatedHostFunctionCount = 0;
let rawPropertyAccessorCount = 0;
const generatedDefinitionPattern =
  /^(?:GodotTSXTypedCallResult|bool) jsb_typed_[A-Za-z0-9_]+\(/gmu;
for (const match of generated.matchAll(generatedDefinitionPattern)) {
  const signature = match[0];
  const body = functionBodyAt(generated, match.index);
  if (body.includes("static const bool engine_host_available")) {
    generatedHostFunctionCount += 1;
    const hostCallIndex = body.indexOf("godottsx_call_engine_typed_");
    assert.ok(hostCallIndex >= 0, `${signature} 缺少 Engine Host 调用。`);
    const receiverWrapperIndex = body.indexOf(
      "require_validated_receiver_native_ptr",
    );
    if (receiverWrapperIndex >= 0) {
      assert.ok(
        hostCallIndex < receiverWrapperIndex,
        `${signature} 在 Host 调用前物化了 receiver wrapper。`,
      );
    }
    const objectWrapperIndex = body.indexOf("decode_object_pointer");
    if (
      body.includes("GODOTTSX_ENGINE_TYPED_VALUE_OBJECT") &&
      objectWrapperIndex >= 0
    ) {
      assert.ok(
        hostCallIndex < objectWrapperIndex,
        `${signature} 在 Host 调用前物化了 Object 参数 wrapper。`,
      );
    }
  }
  if (/^bool jsb_typed_(?:scalar|flat|native_variant)_(?:get|set)_/u.test(signature)) {
    rawPropertyAccessorCount += 1;
    assert.match(
      body,
      /\(\s*GodotTSXEngineObjectV1 engine_receiver,/u,
      `${signature} 必须以 raw Engine owner 作为 receiver ABI。`,
    );
    const hostCallIndex = body.indexOf("godottsx_call_engine_typed_raw_ptrcall");
    const wrapperIndex = body.indexOf("internal::get_object_instance_binding");
    assert.ok(hostCallIndex >= 0, `${signature} 缺少 required Engine Host 调用。`);
    if (wrapperIndex >= 0) {
      assert.ok(
        hostCallIndex < wrapperIndex,
        `${signature} 在 Host 调用前物化了 property wrapper。`,
      );
    }
  }
}
assert.ok(
  generatedHostFunctionCount > 1000,
  `通用 Host 全族扫描数量异常：${generatedHostFunctionCount}`,
);
assert.ok(
  rawPropertyAccessorCount > 1000,
  `raw property accessor 全族扫描数量异常：${rawPropertyAccessorCount}`,
);

const processModeGetter = generated.match(
  /bool jsb_typed_scalar_get_Node_process_mode[\s\S]*?\n\}/u,
);
const processModeSetter = generated.match(
  /bool jsb_typed_scalar_set_Node_process_mode[\s\S]*?\n\}/u,
);
assert.ok(processModeGetter && processModeSetter, "Node.process_mode scalar property thunks are missing");
for (const accessor of [processModeGetter[0], processModeSetter[0]]) {
  assert.match(accessor, /engine_host_accessor/u);
  assert.match(accessor, /godottsx_call_engine_typed_raw_ptrcall/u);
}

console.log("Godot engine typed host architecture regression passed.");
