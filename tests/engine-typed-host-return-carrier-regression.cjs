"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");
const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(path.join(root,
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"), "utf8");
const generated = readRepositoryGeneratedTypedBindings(root);

// 只执行纯规则，不 require 会无条件调用 main() 的生成器。
const helper = /^function engineTypedReturnCarrierCppType\([^]*?^\}/mu.exec(generator)?.[0];
assert.ok(helper, "Host 返回物理载体必须集中于一个纯规则");
function assertRule(source) {
  const resolve = vm.runInNewContext(`(${source})`, {
    cppReturnType: value => `semantic:${value}`,
  });
  for (const semanticType of ["typedarray::int", "typedarray::Dictionary", "typedarray::Shader",
    "typedarray::Array", "typedarray::NodePath"]) {
    assert.equal(resolve({ kind: "typed_array", type: semanticType }, semanticType), "Array");
  }
  for (const semanticType of ["typeddictionary::String;int", "typeddictionary::String;Shader"]) {
    assert.equal(resolve({ kind: "typed_dictionary", type: semanticType }, semanticType), "Dictionary");
  }
  for (const kind of ["void", "object", "bool", "int", "float", "variant", "array", "dictionary",
    "string", "string_name", "node_path", "vector3", "packed_byte_array", "packed_string_array"]) {
    assert.equal(resolve({ kind, type: kind }, kind), `semantic:${kind}`);
  }
}
assertRule(helper);
assert.throws(() => assertRule(helper.replace('return "Array";', 'return "TypedArray<int>";')));
assert.throws(() => assertRule(helper.replace('return "Dictionary";', 'return "TypedDictionary<String, int>";')));

// 普通、属性（flat/native）和 ignored 输出均复用规则，不更改 cppReturnType 的语义用途。
assert.equal((generator.match(/engineTypedReturnCarrierCppType\(metadata\.returnValue, /gu) || []).length, 4);
assert.doesNotMatch(generator, /\$\{cppReturnType\([^\n]*\)\} engine_(?:property_return|ignored_return|return)\{\};/u);
assert.match(generator, /function cppReturnType\(type\)\s*\{\s*if \(hasTypedArrayContainerType\(type\)\) \{\s*return typedArrayCppType\(type\);/u);

function assertFamily(source) {
  assert.doesNotMatch(source,
    /^\s*Typed(?:Array|Dictionary)<.+> engine_(?:property_return|ignored_return|return)\{\};$/mu,
    "Host 输出不得先构造逻辑 typed 容器再被 EncodeT 覆盖");
  const counts = { method: 0, legacyProperty: 0, property: 0, setter: 0 };
  for (const match of source.matchAll(/^(?:JsBradgeTypedCallResult|bool) (jsb_typed_\w+)\([^]*?^\}/gmu)) {
    const body = match[0];
    const returnKind = /engine_descriptor = \{\s*uint32_t\(sizeof\(JsBradgeEngineTypedMethodDescriptorV1\)\),\s*JSBRADGE_ENGINE_TYPED_VALUE_(TYPED_ARRAY|TYPED_DICTIONARY),/u.exec(body)?.[1];
    if (returnKind && body.includes("jsbradge_call_engine_typed_raw_ptrcall(")) {
      const carrier = returnKind === "TYPED_ARRAY" ? "Array" : "Dictionary";
      assert.match(body, new RegExp(`\\b${carrier} engine_(?:property_return|ignored_return|return)\\{\\};`, "u"), match[1]);
      assert.match(body, /&engine_(?:property_return|ignored_return|return)/u, match[1]);
      if (match[1].startsWith("jsb_typed_native_variant_get_")) {
        counts.property += 1;
        assert.match(body, /out_value = Variant\(engine_property_return\);/u);
        assert.match(body, /out_value = Variant\(target->/u, "保留无 Host fallback");
      } else if (match[1].startsWith("jsb_typed_call_")) {
        counts.method += 1;
      } else if (match[1].startsWith("jsb_typed_get_")) {
        counts.legacyProperty += 1;
        assert.match(body, /TypedArray<.+> ret = target->/u, "逻辑 fallback 类型保持原样");
      } else {
        assert.fail("未审查的 typed 输出函数: " + match[1]);
      }
    }
    if (match[1].startsWith("jsb_typed_native_variant_set_") &&
        /Typed(?:Array|Dictionary)<.+> decoded_value[ =(]/u.test(body)) {
      counts.setter += 1;
      assert.match(body, /jsbradge_call_engine_typed_raw_ptrcall/u);
      assert.match(body, /target->/u, "输入及 fallback 转换不得随输出减法改动");
    }
  }
  assert.deepEqual(counts, { method: 190, legacyProperty: 56, property: 56, setter: 56 });
  return counts;
}
const counts = assertFamily(generated);
const propertyStart = generated.indexOf("bool jsb_typed_native_variant_get_GraphEdit_connections(");
assert.ok(propertyStart >= 0);
const propertyCarrier = generated.indexOf("Array engine_property_return{};", propertyStart);
assert.ok(propertyCarrier > propertyStart);
const restored = generated.slice(0, propertyCarrier) +
  "TypedArray<Dictionary> engine_property_return{};" +
  generated.slice(propertyCarrier + "Array engine_property_return{};".length);
assert.throws(() => assertFamily(restored), "恢复旧逻辑返回区必须触发负向门禁");
console.log(JSON.stringify({ ok: true, counts, negativeControls: 3,
  generatedRulesValidated: true, runtimeValidated: false, timingCollected: false }));
console.log("Engine Typed Host 全族返回物理载体及负向回归通过。");
