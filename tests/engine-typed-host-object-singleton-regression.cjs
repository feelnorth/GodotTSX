#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const abi = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h",
);
const host = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const client = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp",
);
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const report = readJson(
  ".generated/godot-typed-bindings/godot-typed-binding-report.json",
);
const analysis = readJson(
  ".generated/godot-typed-bindings/engine-typed-host-signature-analysis.json",
);
const packageJson = readJson("package.json");

assert.match(
  abi,
  /GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA\s*=\s*UINT64_C\(1\)\s*<<\s*11/u,
);
assert.match(abi, /GODOTTSX_ENGINE_TYPED_VALUE_OBJECT\s*=\s*4/u);
assert.match(abi, /const char \*return_class_name;/u);
assert.match(abi, /const char \*const \*argument_class_names;/u);

assert.match(host, /method->get_return_info\(\)\.class_name/u);
assert.match(host, /method->get_argument_info\(index\)\.class_name/u);
assert.match(
  host,
  /GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA/u,
);
assert.match(
  client,
  /GODOTTSX_ENGINE_TYPED_CAPABILITY_OBJECT_METADATA/u,
);

assert.match(generator, /engineTypedObjectOrSingletonMethodMetadata/u);
assert.match(generator, /engineTypedObjectArgumentCarrier/u);
assert.match(generator, /get_object_instance_binding/u);
assert.match(generator, /encode_engine_object_pointer/u);
assert.equal(
  report.generatedEngineTypedHostObjectAndSingletonEligibleMethods,
  analysis.totals.objectAndSingletonMethods,
);
assert.equal(report.generatedEngineTypedHostObjectArgumentEligibleMethods, 481);
assert.equal(report.generatedEngineTypedHostObjectReturnEligibleMethods, 535);
assert.equal(report.generatedEngineTypedHostSingletonEligibleMethods, 361);
assert.equal(report.generatedEngineTypedHostSingletonObjectEligibleMethods, 60);
assert.equal(report.generatedEngineTypedHostObjectAndSingletonMethods, 1238);
assert.equal(
  report.generatedEngineTypedHostObjectAndSingletonExcludedVariantSlowPathMethods,
  64,
);
assert.equal(report.generatedEngineTypedHostDirectObjectCallSites, 54);
assert.equal(report.generatedEngineTypedHostObjectAndSingletonCallSites, 1292);

for (const evidence of [
  'static const char *engine_argument_class_names[] = {',
  '"Node",',
  'GODOTTSX_ENGINE_TYPED_VALUE_OBJECT',
  'godottsx_call_engine_typed_raw_ptrcall(',
  'GodotTSXTypedValueCodec::encode_engine_object_pointer(',
  'internal::get_object_instance_binding(',
  'Engine::get_singleton()',
  '"get_main_loop"',
]) {
  assert.ok(
    generated.includes(evidence),
    `生成代码缺少 Object/singleton Host 证据：${evidence}`,
  );
}

const nonRefCountedReturn = extractFunctionBody(
  generated,
  "jsb_typed_call_Engine_get_main_loop",
);
assert.match(nonRefCountedReturn, /#if defined\(GODOTTSX_WITH_V8\)/u);
assert.match(
  nonRefCountedReturn,
  /encode_engine_object_pointer\(JSB_CLASS_MAINLOOP, engine_return\)/u,
);
const rawCarrier = nonRefCountedReturn.indexOf(
  "encode_engine_object_pointer(JSB_CLASS_MAINLOOP, engine_return)",
);
const nonV8Wrapper = nonRefCountedReturn.indexOf(
  "internal::get_object_instance_binding(",
);
assert.ok(rawCarrier >= 0 && nonV8Wrapper > rawCarrier);

const refCountedReturn = extractFunctionBody(
  generated,
  "jsb_typed_call_ResourceLoader_load",
);
assert.doesNotMatch(refCountedReturn, /encode_engine_object_pointer/u);
assert.match(refCountedReturn, /internal::get_object_instance_binding\s*\(/u);
assert.match(refCountedReturn, /object_lifetime_guard/u);

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-object-singleton-regression\.cjs/u,
);

console.log("Engine Typed Host Object/singleton 生成与 ABI 门禁通过。");

function extractFunctionBody(source, signature) {
  const start = source.indexOf(`${signature}(`);
  assert.notEqual(start, -1, `${signature} missing`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${signature} body missing`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`${signature} body is unterminated`);
}
