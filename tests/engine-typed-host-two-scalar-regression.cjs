#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

const abi = read("native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h");
const clientHeader = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_client.h",
);
const client = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp",
);
const host = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const generatedFast = read(
  "native/godottsx_runtime/generated/godot_v8_fast_bindings.cpp",
);
const report = JSON.parse(
  read(".generated/godot-typed-bindings/godot-typed-binding-report.json"),
);

for (const marker of [
  "GodotTSXEngineTypedMethodDescriptorV1",
  "GODOTTSX_ENGINE_TYPED_CAPABILITY_DESCRIPTOR_RESOLVE",
  "GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL",
  "resolve_method_descriptor",
  "call_raw_ptrcall",
]) {
  assert.match(abi, new RegExp(marker, "u"), `ABI 缺少 ${marker}`);
}
assert.match(clientHeader, /godottsx_resolve_engine_typed_method_descriptor/u);
assert.match(clientHeader, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.match(client, /host->resolve_method_descriptor/u);
assert.match(client, /host->call_raw_ptrcall/u);

assert.match(host, /method_matches_descriptor/u);
assert.match(host, /method->get_argument_count\(\)\s*!=\s*descriptor->argument_count/u);
assert.match(host, /const PropertyInfo argument_info = method->get_argument_info\(index\)/u);
assert.match(
  host,
  /typed_value_kind_matches_property\([\s\S]*?descriptor->argument_kinds\[index\],[\s\S]*?argument_info/u,
);
assert.match(host, /method->ptrcall\(object, arguments, return_value\)/u);
const rawCall = require("./helpers/current-cpp-definition.cjs").functionByName(host, "call_raw_ptrcall");
assert.doesNotMatch(rawCall, /Variant\s+(?:arguments|result)|callv\(|validated_call\(/u);
const ptrcall = host.match(/void ptrcall\([^{}]+\) const \{([^{}]+)\}/u);
assert.ok(ptrcall);
assert.equal(ptrcall[1].trim(), "gdextension_interface::object_method_bind_ptrcall(binding, object, arguments, result);");

for (const marker of [
  "directTwoScalarArgVoidMethodKinds",
  "collectV8FastTwoScalarArgVoidMethods",
  "dispatch_v8_generated_raw_args_void_method",
  "godottsx_resolve_engine_typed_method_descriptor",
  "godottsx_call_engine_typed_raw_ptrcall",
]) {
  assert.match(generator, new RegExp(marker, "u"), `生成器缺少 ${marker}`);
}
const selectorStart = generator.indexOf("function directTwoScalarArgVoidMethodKinds");
const selectorEnd = generator.indexOf("function ", selectorStart + 10);
const selector = generator.slice(selectorStart, selectorEnd);
assert.doesNotMatch(
  selector,
  /GraphEdit|LineEdit|TileData|set_menu_disabled|add_valid_connection_type/u,
  "双标量选择器不得维护 API 名单",
);

assert.ok(report.generatedV8FastTwoScalarArgVoidMethods >= 350);
assert.equal(
  report.generatedEngineTypedHostTwoScalarArgVoidMethods,
  report.generatedV8FastTwoScalarArgVoidMethods,
);
assert.equal(
  (generated.match(/godottsx_resolve_engine_typed_method_descriptor\(/gu) || [])
    .length,
  report.generatedEngineTypedHostDescriptorResolverSites,
);
assert.equal(
  (generatedFast.match(/dispatch_v8_generated_raw_args_void_method\(/gu) || [])
    .length,
  report.generatedV8FastTwoScalarArgVoidMethods +
    report.generatedV8FastMultiScalarVoidMethods,
);
console.log("Engine Typed Host 双标量通用 ptrcall 门禁通过。");
