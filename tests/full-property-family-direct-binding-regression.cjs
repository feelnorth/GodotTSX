#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { functionByName } = require("./helpers/current-cpp-definition.cjs");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const analyzerReport = JSON.parse(
  read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"),
);
const bindingReport = JSON.parse(
  read(".generated/godot-typed-bindings/godot-typed-binding-report.json"),
);
const analyzer = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generated = readRepositoryGeneratedTypedBindings(root);
const generatedFacade = read("js-core/generated/godot.typed.generated.ts");
const v8Bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const runtimeFixture = read(
  "godot-js-bridge-demo/tests/headless_full_property_family_direct_binding_validation.gd",
);
const runtimeRunner = read(
  "tests/run-godot-v8-full-property-family-direct-binding-validation.cjs",
);
const objectModelManifest = JSON.parse(
  read("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json"),
);

assert.equal(analyzerReport.totalProperties, 4016);
assert.equal(analyzerReport.nativeDirectPropertyMembers.length, 3979);
assert.equal(analyzerReport.dynamicSerializedPropertyMembers.length, 37);
assert.equal(analyzerReport.unclassifiedPropertyMembers.length, 0);
assert.equal(bindingReport.generatedDirectAccessorProperties, 3979);
assert.equal(bindingReport.generatedDynamicSerializedProperties, 37);
assert.equal(bindingReport.generatedIndexedDirectAccessorProperties, 411);
assert.equal(bindingReport.engineTypedHostPropertyDispatchEnabled, true);
assert.equal(bindingReport.scalarPropertyDispatchBackend, "engine-typed-host");
assert.equal(bindingReport.generatedEngineTypedHostDirectProperties, 3979);
assert.equal(bindingReport.generatedEngineTypedHostPropertyGetterAccessors, 3979);
assert.equal(
  bindingReport.generatedEngineTypedHostPropertySetterAccessors,
  bindingReport.generatedEngineTypedHostWritableProperties,
);
assert.equal(bindingReport.generatedEngineTypedHostIndexedProperties, 411);
assert.deepEqual(bindingReport.generatedEngineTypedHostUnclosedPropertyAccessors, []);
assert.equal(bindingReport.generatedNativeVariantPropertyGetters, 178);
assert.equal(bindingReport.generatedNativeVariantPropertySetters, 173);
assert.ok(
  bindingReport.generatedNativeVariantProperties.some(entry =>
    entry.member === "GraphEdit.connections" &&
    entry.type === "typedarray::Dictionary" &&
    entry.writable === true),
);

assert.match(analyzer, /function findClassMethodInHierarchy/u);
assert.match(generator, /function findClassMethodInHierarchy/u);
assert.doesNotMatch(
  generator,
  /path === "variant-slow-path" \|\|\s*hasIndexedPropertyAccessor\(property\)/u,
  "indexed 属性不得再被强制送入动态 property fallback",
);

function generatedFunction(symbol) {
  const marker = `GodotTSXTypedCallResult ${symbol}(`;
  const start = generated.indexOf(marker);
  assert.notEqual(start, -1, `缺少生成函数 ${symbol}`);
  const end = generated.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `生成函数未闭合 ${symbol}`);
  return generated.slice(start, end + 3);
}

function generatedBoolFunction(symbol) {
  const marker = `bool ${symbol}(`;
  const start = generated.indexOf(marker);
  assert.notEqual(start, -1, `缺少生成函数 ${symbol}`);
  const end = generated.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `生成函数未闭合 ${symbol}`);
  return generated.slice(start, end + 3);
}

const indexedGetter = generatedFunction("jsb_typed_get_Control_offset_left");
const indexedSetter = generatedFunction("jsb_typed_set_Control_offset_left");
assert.match(indexedGetter, /target->get_offset\(static_cast<Side>\(0\)\)/u);
assert.match(indexedSetter, /target->set_offset\(static_cast<Side>\(0\),\s*arg0_value\)/u);
assert.doesNotMatch(indexedGetter, /target->get\(StringName/u);
assert.doesNotMatch(indexedSetter, /target->set\(StringName/u);

for (const [symbol, directAccessor] of [
  ["jsb_typed_get_Node2D_transform", /target->get_transform\(\)/u],
  ["jsb_typed_get_GraphEdit_connections", /target->get_connection_list\(\)/u],
  ["jsb_typed_set_GraphEdit_connections", /target->set_connections\(/u],
  ["jsb_typed_get_World3D_camera_attributes", /target->get_camera_attributes\(\)/u],
  ["jsb_typed_set_World3D_camera_attributes", /target->set_camera_attributes\(/u],
]) {
  const body = generatedFunction(symbol);
  assert.match(body, directAccessor, `${symbol} 没有进入 direct accessor`);
  assert.doesNotMatch(body, /target->(?:get|set)\(StringName/u);
}

const nativeVariantGetter = generatedBoolFunction(
  "jsb_typed_native_variant_get_GraphEdit_connections",
);
const nativeVariantSetter = generatedBoolFunction(
  "jsb_typed_native_variant_set_GraphEdit_connections",
);
const indexedScalarGetter = generatedBoolFunction(
  "jsb_typed_scalar_get_Control_offset_left",
);
const flatValueGetter = generatedBoolFunction(
  "jsb_typed_flat_get_Node2D_transform",
);
assert.match(indexedScalarGetter, /"get_offset",[\s\S]*?uint32_t\(2869120046u\)/u);
assert.match(indexedScalarGetter, /static_cast<Side>\(0\)/u);
assert.match(indexedScalarGetter, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.match(flatValueGetter, /"get_transform"/u);
assert.match(flatValueGetter, /GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D/u);
assert.match(flatValueGetter, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.match(nativeVariantGetter, /out_value = Variant\(target->get_connection_list\(\)\)/u);
assert.match(nativeVariantGetter, /"get_connection_list"/u);
assert.match(nativeVariantGetter, /GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY/u);
assert.match(nativeVariantGetter, /"Dictionary"/u);
assert.match(nativeVariantGetter, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.match(nativeVariantSetter, /value\.get_type\(\) != Variant::ARRAY/u);
assert.match(
  nativeVariantSetter,
  /TypedArray<Dictionary> decoded_value\(engine_property_argument\)/u,
);
assert.match(nativeVariantSetter, /Array engine_property_argument\(value\);/u);
assert.match(nativeVariantSetter, /target->set_connections\(decoded_value\)/u);
assert.match(nativeVariantSetter, /"set_connections"/u);
assert.match(nativeVariantSetter, /godottsx_call_engine_typed_raw_ptrcall/u);

const objectGetter = generatedFunction("jsb_typed_get_World3D_camera_attributes");
const objectSetter = generatedFunction("jsb_typed_set_World3D_camera_attributes");
assert.match(objectGetter, /"get_camera_attributes"/u);
assert.match(objectGetter, /GODOTTSX_ENGINE_TYPED_VALUE_OBJECT/u);
assert.match(objectGetter, /"CameraAttributes"/u);
assert.match(objectGetter, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.match(objectSetter, /"set_camera_attributes"/u);
assert.match(objectSetter, /godottsx_call_engine_typed_raw_ptrcall/u);

for (const symbol of [
  "jsb_typed_set_Control_anchor_left",
  "jsb_typed_get_ResourcePreloader_resources",
]) {
  assert.match(
    generatedFunction(symbol),
    /target->(?:get|set)\(StringName/u,
    `${symbol} 缺少私有 serialized property 的显式动态边界`,
  );
}

assert.match(runtimeRunner, /return resolveEngineTypedHostGodotExecutable\(\)/u);
assert.match(runtimeRunner, /windows-editor\.provenance\.json/u);
assert.match(runtimeRunner, /native\/godottsx_engine_typed_host/u);
assert.doesNotMatch(runtimeRunner, /resolveLegacyStockGodotExecutable/u);
assert.doesNotMatch(runtimeRunner, /process\.env\.(?:GODOT_BIN|GODOT4_BIN)/u);
assert.match(runtimeRunner, /full-property-failure-manifest\.json/u);
assert.match(runtimeRunner, /godot\.stdout\.log/u);
assert.match(runtimeRunner, /godot\.stderr\.log/u);
assert.match(runtimeRunner, /if \(runSucceeded\) removeGeneratedDirectory/u);
assert.doesNotMatch(
  runtimeRunner,
  /finally \{\s*removeGeneratedDirectory/u,
  "full-property 失败现场不得被 finally 无条件删除",
);
assert.match(
  generatedFacade,
  /export class World3D[\s\S]*?get cameraAttributes\(\): CameraAttributesPractical \| CameraAttributesPhysical/u,
);
assert.equal(
  objectModelManifest.classes.World3D.properties.camera_attributes.type,
  "CameraAttributesPractical | CameraAttributesPhysical",
);
assert.equal(
  objectModelManifest.classes.World3D.properties.camera_attributes.accessorAbiType,
  "CameraAttributes",
);

assert.match(v8Bindings, /bool snapshot_v8_typed_property_argument\(/u);
assert.doesNotMatch(v8Bindings, /GraphEdit/u, "V8 runtime 不得包含属性 API 名称特调");
assert.match(v8Bindings, /property_data\.native_variant_getter/u);
assert.match(v8Bindings, /property_data\.native_variant_setter/u);
assert.match(
  v8Bindings,
  /property_data\.native_variant_setter\(\s*validated_receiver\.engine_object_ptr,\s*record->value/u,
  "属性 accessor 必须直接接收 stable record 中的 raw Engine owner。",
);
assert.doesNotMatch(
  v8Bindings,
  /property_(?:data|fast)\.[\s\S]{0,160}require_validated_v8_native_ptr\(validated_receiver\)/u,
  "属性 Host 热链不得在 generated accessor 前物化 godot-cpp wrapper。",
);
assert.match(v8Bindings, /bool snapshot_trusted_v8_direct_property\(/u);
const propertyEntries = [
  "v8_direct_typed_property_get", "v8_direct_typed_property_set",
  "v8_direct_typed_property_get_function", "v8_direct_typed_property_set_function",
];
for (const name of propertyEntries) {
  const entry = functionByName(v8Bindings, name);
  assert.equal((entry.match(/snapshot_trusted_v8_direct_property\(/gu) || []).length, 1, name);
}
const trustedSetter = functionByName(v8Bindings, "try_execute_trusted_v8_direct_property_set");
assert.match(trustedSetter, /if \(!snapshot_trusted_v8_direct_property\(\s*isolate, callback_data, expected_role, true, revalidated\) \|\|\s*revalidated\.property->flat_value_kind != flat_kind \|\|\s*revalidated\.property->flat_setter != flat_setter\)/u);
// 四个入口各取一次快照，扁平值转换后再检查一次，加上函数定义共六处。
assert.equal((v8Bindings.match(/snapshot_trusted_v8_direct_property\(/gu) || []).length, 6);

assert.match(generator, /const ENGINE_TYPED_HOST_PROPERTY_DISPATCH = true/u);
assert.match(
  generator,
  /Direct property '\$\{cls\.name\}\.\$\{property\.name\}' cannot close its Engine Typed Host accessor metadata/u,
);
assert.match(
  runtimeFixture,
  /"typedHostMode": "engine-typed-host-required"/u,
);
assert.match(runtimeFixture, /host_resolve_delta < 12/u);
assert.match(runtimeFixture, /host_call_delta < 12/u);
assert.match(runtimeFixture, /host_resolve_reject_delta != 0/u);
assert.match(runtimeFixture, /host_call_reject_delta != 0/u);
assert.match(runtimeRunner, /hostResolveCount=\\d\+ hostCallCount=\\d\+/u);
assert.match(
  v8Bindings,
  /decode_v8_typed_object_receiver_after_callback_validation\([\s\S]*?property_fast\.arena[\s\S]*?property_fast\.class_id != validated_receiver\.class_id/u,
);
assert.doesNotMatch(
  v8Bindings,
  /snapshot_trusted_v8_direct_(?:scalar|native_variant)_property/u,
);
assert.match(
  v8Bindings,
  /is_v8_native_variant_wrapper\(value\.As<v8::Object>\(\)\)[\s\S]*?v8_value_to_typed_value_checked/u,
);
assert.equal(
  (v8Bindings.match(/snapshot_v8_typed_property_argument\(/gu) || []).length,
  3,
  "V8 accessor 与 setter alias 必须共用属性参数快照路径",
);

console.log("全量属性族 Direct Binding 生成门禁通过。");
