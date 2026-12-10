#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { selectRuntimeProfileSource } = require("./helpers/runtime-profile-conditions.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/g, "\n");
const abi = read("native/godottsx_runtime/core/godottsx_engine_object_host_abi.h");
const client = read("native/godottsx_runtime/core/godottsx_engine_object_host_client.cpp");
const host = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const generatedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const packageJson = JSON.parse(read("package.json"));

assert.match(generatedHeader, /GodotTSXGeneratedDirectConstructor direct_constructor = nullptr/);
// 字段/可选profile的历史源码不等于当前required-Host活动路线。以下检查
// 对真实构造函数按当前direct=false配置取分支，仍拒绝任何活动绕行。
function validateRequiredHostConstructor(raw) {
  const active = selectRuntimeProfileSource(raw, { v8: true, speed: true, publicTarget: true, publicExtension: true, direct: false, probes: false });
  assert.doesNotMatch(active, /direct_constructor|GENERATED_FRESH_CONSTRUCTOR|ClassDB::instantiate|ensure_native_wrapper|memnew|memdelete/u,
    "required-Host活动构造链不得绕行portable构造器或创建wrapper");
  assert.match(active, /engine_object_host->construct_attached\(/u);
  assert.match(active, /V8TypedObjectAllocationSource::ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION/u);
  return active;
}

assert.match(abi, /GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT/);
assert.match(abi, /uint32_t \(\*abort_constructed\)\s*\(/);
assert.match(client, /GODOTTSX_OBJECT_HOST_CAPABILITY_CONSTRUCTION_ABORT/);
assert.match(client, /host->abort_constructed\s*==\s*nullptr/);

const hostConstruct = functionBody(host, "GodotTSXEngineObjectV1 construct(");
assert.match(hostConstruct, /construct_via_variant\(resolved->class_name\)/);
assert.match(hostConstruct, /resolved->constructor\(resolved->class_name\)/);
assert.match(functionBody(host, "GodotTSXEngineObjectV1 construct_via_variant("), /ClassDBSingleton::get_singleton\(\)->instantiate\(class_name\)/);
assert.doesNotMatch(hostConstruct, /memnew|Object::cast_to<RefCounted>|memdelete/);
const hostResolveClass = functionBody(host, "GodotTSXEngineClassV1 resolve_class(");
assertInOrder(hostResolveClass, [
  "db->class_exists(name)",
  "db->can_instantiate(name)",
]);

const hostAbort = functionBody(host, "uint32_t abort_constructed(");
assertInOrder(hostAbort, [
  "reference_count(ref_counted) > 1",
  "lookup_record(session, object)",
  "detach(",
  "unreference_object(ref_counted)",
  "gdextension_interface::object_destroy(ref_counted)",
]);
assert.match(hostAbort, /expected_or_null\s*==\s*nullptr/);
assert.match(hostAbort, /GODOTTSX_OBJECT_HOST_ERROR_REFCOUNTED_EXTERNAL_REFERENCES/);

assert.match(arenaHeader, /GodotTSXEngineClassV1 engine_class = nullptr/);
const ownConstructor = functionBody(arena, "V8TypedObjectArena::own_constructor_data");
assert.match(ownConstructor, /engine_object_host->resolve_class\s*\(\s*class_name\s*\)/);
assert.match(ownConstructor, /data->engine_class\s*=\s*engine_class/);
assert.doesNotMatch(
  ownConstructor,
  /engine_class\s*==\s*nullptr[\s\S]*return nullptr/,
  "当前宿主不可构造的类仍必须保留 constructor data 和 JS 类型。",
);
const rawConstruct = functionBody(arena, "V8TypedObjectArena::construct_typed_object");
const construct = validateRequiredHostConstructor(rawConstruct);
assertInOrder(construct, [
  "allocation_context_valid(",
  "allocate_in_valid_context(",
  "engine_object_host->construct_attached(",
  "record->opaque.engine_object_ptr = engine_object",
]);
assert.doesNotMatch(
  construct,
  /internal::get_object_instance_binding|ensure_native_wrapper|memnew|memdelete/,
  "constructor 热链不得创建 godot-cpp wrapper。",
);
assert.match(construct, /V8TypedObjectAllocationSource::ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION/);
assert.match(construct, /record->ownership\s*=/);
const abort = functionBody(
  arena,
  "V8TypedObjectArena::abort_constructed_object(\n    GodotTSXEngineObjectV1 object",
);
assert.match(abort, /engine_object_host->abort_constructed\s*\(/);
assert.match(abort, /expected_or_null->engine_object_host_binding_active\.store\s*\(/);

const bindReceiver = functionBody(bindings, "bool bind_v8_typed_object_receiver");
assert.match(bindReceiver, /write_v8_typed_object_token\s*\(\s*isolate\s*,\s*receiver\s*,\s*record\s*\)/);
assert.match(bindReceiver, /record->opaque\.engine_object_ptr\s*==\s*nullptr/);
assert.doesNotMatch(
  bindReceiver,
  /arena->allocate|internal::get_object_instance_binding|godottsx_require_validated_native_ptr/,
  "预留 stable record 必须直接绑定 receiver，不能二次分配或物化 wrapper。",
);
const constructForClass = functionBody(bindings, "bool v8_construct_typed_godot_object_for_class");
assertInOrder(constructForClass, [
  "JSB_METHOD_NOT_BOUND",
  "constructor_data->engine_class == nullptr",
  "JSB_CLASS_NOT_CONSTRUCTIBLE",
  "constructor_data->arena->construct_typed_object",
]);
assert.match(constructForClass, /constructor_data->arena->construct_typed_object\s*\(/);
assert.match(constructForClass, /bind_v8_typed_object_receiver\s*\(/);
assert.doesNotMatch(
  constructForClass,
  /memnew|memdelete|call_constructor|OBJECT_HANDLE|get_object_instance_binding|require_validated_native_ptr/,
);
const materializeConstructed = functionBody(bindings, "v8::Local<v8::Value> materialize_v8_constructed_godot_object");
assertInOrder(materializeConstructed, [
  "JSB_METHOD_NOT_BOUND",
  "constructor_data->engine_class == nullptr",
  "JSB_CLASS_NOT_CONSTRUCTIBLE",
  "arena->construct_typed_object",
]);
assert.match(materializeConstructed, /materialize_v8_typed_record\s*\(/);
assert.doesNotMatch(
  materializeConstructed,
  /materialize_v8_typed_object\s*\(|get_object_instance_binding|require_validated_native_ptr/,
  "构造结果必须直接 materialize stable record。",
);
const registerConstructor = functionBody(bindings, "void register_v8_generated_class_constructor");
assert.match(registerConstructor, /info\.name/);
assert.match(registerConstructor, /own_v8_constructor_data\(\s*context->registry, info.class_id, info.name, info.direct_constructor\)/u,
  "只保留冷元数据供原可选profile，不在注册处执行构造器");
assert.doesNotMatch(registerConstructor, /info\.direct_constructor\s*\(/u);
const registerBindings = functionBody(bindings, "bool register_typed_godot_bindings(");
assertInOrder(registerBindings, [
  'registration_stage = "generated_constructors"',
  "visit_generated_godot_typed_classes",
  "if (!class_registration.success)",
  'registration_stage = "define_typed_global"',
]);
assert.doesNotMatch(
  `${host}\n${arena}\n${bindings}`,
  /LightmapperRD/,
  "宿主可构造性修复不得针对具体类名特调。",
);
const releaseUntransferred = functionBody(bindings, "void release_untransferred_v8_typed_object");
assert.match(releaseUntransferred, /arena->abort_constructed_object\s*\(/);
assert.doesNotMatch(releaseUntransferred, /memdelete|unreference/);

const rollback = functionBody(arena, "V8TypedObjectArena::rollback_failed_allocation_on_owner_thread");
assert.match(rollback, /record->js_created[\s\S]*abort_constructed_object\s*\(/);
assert.match(rollback, /release_retained_refcounted_through_host\s*\(/);
assert.doesNotMatch(rollback, /memdelete|unreference/, "Windows V8 分配失败回滚只能由 Object Host 执行。");

const stage = packageJson.scripts["test:v8-single-validated-receiver"] || "";
assert.match(stage, /v8-engine-object-host-constructor-regression\.cjs/);

const directExpanded = selectRuntimeProfileSource(rawConstruct, { v8: true, speed: true, publicTarget: true, publicExtension: true, direct: true, probes: false });
for (const mutated of [
  directExpanded,
  construct.replace("engine_object_host->construct_attached(", "removed_host_construction("),
  construct.replace("ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION", "GENERATED_FRESH_CONSTRUCTOR"),
  construct.replace("  return record;", "  ensure_native_wrapper(record); return record;"),
]) {
  assert.notEqual(mutated, rawConstruct);
  assert.throws(() => validateRequiredHostConstructor(mutated));
}
for (const invalid of ["#if UNKNOWN_PROFILE\n#endif", "#else", "#endif", "#if GODOTTSX_DIRECT_GDEXTENSION_CALL", "#if GODOTTSX_DIRECT_GDEXTENSION_CALL\n#else\n#else\n#endif", "#elif GODOTTSX_DIRECT_GDEXTENSION_CALL"])
  assert.throws(() => selectRuntimeProfileSource(invalid, { direct: false }));

console.log("Windows V8 Engine Object Host constructor 回归通过；4/4活动绕行、6/6条件破坏拒绝；不执行Runtime。");

function assertInOrder(source, fragments) {
  let cursor = -1;
  for (const fragment of fragments) {
    const index = source.indexOf(fragment, cursor + 1);
    assert.notEqual(index, -1, `缺少顺序片段：${fragment}`);
    cursor = index;
  }
}

function functionBody(source, signature) {
  let start = source.indexOf(signature);
  let open = -1;
  while (start !== -1) {
    open = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    if (open !== -1 && (semicolon === -1 || open < semicolon)) break;
    start = source.indexOf(signature, start + signature.length);
  }
  assert.notEqual(start, -1, `缺少函数：${signature}`);
  assert.notEqual(open, -1, `缺少函数体：${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`函数体未闭合：${signature}`);
}
