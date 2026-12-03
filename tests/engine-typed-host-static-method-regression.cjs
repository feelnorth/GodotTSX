#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const registry = JSON.parse(read(".generated/godot-full-api-registry/godot-full-api-registry.json"));
const report = JSON.parse(read(".generated/godot-typed-bindings/godot-typed-binding-report.json"));
const typedManifest = JSON.parse(read("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"));
const typedTs = read("js-core/generated/godot.typed.generated.ts");
const fullTs = read("js-core/generated/godot.full.generated.ts");
const typedDeclarations = read("js-core/generated/godot.typed.generated.d.ts");
const generatedHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
const hostAbi = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h");
const hostClient = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp");
const hostImplementation = read("native/jsbradge_engine_typed_host/engine_typed_host.cpp");
const typedApi = read("js-core/godot-typed-api.ts");
const behaviourRuntime = read("js-core/behaviour-runtime.ts");
const v8Bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");

const staticMethods = [];
for (const cls of registry.classes || []) {
  for (const method of cls.methods || []) {
    if (method.isStatic === true || method.is_static === true) {
      staticMethods.push(`${cls.name}.${method.name}`);
    }
  }
}
assert.equal(staticMethods.length, 110, "Full API Registry 的真实 static 方法数量发生变化");
assert.equal(report.generatedStaticMethods, 110, "生成报告没有闭合全部 static 方法");

for (const source of [typedTs, fullTs]) {
  assert.match(source, /static generateSceneUniqueId\(\): string/u);
  assert.match(source, /static getOrphanNodeIds\(\)/u);
  assert.match(source, /static createFromString\(pattern: string, showError\??: boolean\)/u);
  assert.match(source, /callStaticTypedMethod\(GODOT_(?:TYPED|FULL)_CLASS_IDS\.Resource/u);
  assert.doesNotMatch(
    source,
    /\n  generateSceneUniqueId\(\): string/u,
    "Resource.generateSceneUniqueId 不得继续生成为实例方法",
  );
}
assert.match(typedDeclarations, /static generateSceneUniqueId\(\): string/u);

assert.match(typedApi, /callStaticTypedMethod\(classId: number, methodId: number/u);
assert.match(
  typedApi,
  /return namespace\.callStaticTypedMethod\(classId, methodId, args\.map\(normalizeTypedArgument\)\);/u,
  "global typed bridge 必须直接转发 numeric static method 调用",
);
assert.doesNotMatch(
  behaviourRuntime,
  /["']callStaticTypedMethod["']/u,
  "BehaviourHost 不得恢复 static method 字符串 operation adapter",
);
assert.match(generatedHeader, /bool is_static = false;/u);
assert.match(v8Bindings, /void v8_call_static_typed_method/u);
assert.match(v8Bindings, /if \(info\.is_static\) return;/u);
assert.match(v8Bindings, /call_static_typed_method_v2_validated/u);

assert.match(hostAbi, /JSBRADGE_ENGINE_TYPED_CAPABILITY_STATIC_METHOD = UINT64_C\(1\) << 14/u);
assert.match(hostAbi, /uint8_t is_static;/u);
assert.match(hostClient, /JSBRADGE_ENGINE_TYPED_CAPABILITY_STATIC_METHOD/u);
assert.match(hostImplementation, /method->is_static\(\) != \(descriptor->is_static != 0\)/u);
assert.match(hostImplementation, /method->ptrcall\(static_cast<Object \*>\(object\), arguments, return_value\)/u);

function generatedFunction(symbol) {
  const start = generatedCpp.indexOf(`JsBradgeTypedCallResult ${symbol}(`);
  assert.notEqual(start, -1, `缺少生成函数 ${symbol}`);
  const end = generatedCpp.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `生成函数未闭合 ${symbol}`);
  return generatedCpp.slice(start, end + 3);
}

const resourceStatic = generatedFunction("jsb_typed_call_Resource_generate_scene_unique_id");
assert.match(resourceStatic, /\.is_static = 1|\n      1,\s*\/\/ is_static/u);
assert.match(resourceStatic, /jsbradge_call_engine_typed_raw_ptrcall\([\s\S]*?engine_host_method,[\s\S]*?nullptr,/u);
assert.match(resourceStatic, /Resource::generate_scene_unique_id\(\)/u);
assert.doesNotMatch(resourceStatic, /validated\.receiver\.native_ptr|Resource \*target/u);

const resourceMethodId = typedManifest.classes.Resource.methods.generate_scene_unique_id.methodId;
const registrationPattern = new RegExp(`register_typed_method\\([^\\n]+, ${resourceMethodId},`, "g");
assert.equal(
  (generatedCpp.match(registrationPattern) || []).length,
  1,
  "static 方法只允许注册到声明类，不得继承传播",
);
assert.match(
  generatedCpp,
  new RegExp(`register_typed_method\\(JSB_CLASS_RESOURCE, ${resourceMethodId},[^\\n]+true\\);`),
);

console.log("Engine Typed Host 静态类方法生成门禁通过。");
