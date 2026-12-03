"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");
const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"), "utf8");
const rule = /^function engineTypedPropertyInputCarrierCppType\([^]*?^\}/mu.exec(generator)?.[0];
assert.ok(rule);
function assertRule(source) {
  const resolve = vm.runInNewContext(`(${source})`, {
    hasTypedArrayContainerType: t => t.startsWith("typedarray::"),
    typedDictionaryTypes: t => t.startsWith("typeddictionary::") ? {} : null,
  });
  for (const t of ["typedarray::int", "typedarray::Dictionary", "typedarray::Material", "typedarray::Array", "typedarray::NodePath"]) assert.equal(resolve(t), "Array");
  for (const t of ["typeddictionary::String;int", "typeddictionary::String;Material"]) assert.equal(resolve(t), "Dictionary");
  for (const t of ["Variant", "Array", "Dictionary", "PackedByteArray", "Vector3", "Node", "int", "String"]) assert.equal(resolve(t), null);
}
assertRule(rule);
assert.throws(() => assertRule(rule.replace('return "Array";', 'return "TypedArray<int>";')));
assert.throws(() => assertRule(rule.replace('return "Dictionary";', 'return "Array";')));
function assertFamily(source) {
  const selected = [...source.matchAll(/^bool (jsb_typed_native_variant_set_\w+)\([^]*?^\}/gmu)]
    .filter(m => /Typed(?:Array|Dictionary)<.+> decoded_value[ =(]/u.test(m[0]));
  assert.equal(selected.length, 56);
  for (const m of selected) {
    const body = m[0], carrier = body.includes("JSBRADGE_ENGINE_TYPED_VALUE_TYPED_ARRAY") ? "Array" : "Dictionary";
    assert.match(body, new RegExp(`\\b${carrier} engine_property_argument\\(value\\);`, "u"), m[1]);
    assert.match(body, /if \(value.get_type\(\) != Variant::(?:ARRAY|DICTIONARY)\) return false;/u);
    assert.match(body, /const void \*engine_arguments\[\] = \{&engine_property_argument\};/u);
    const hostAt = body.indexOf("if (engine_host_available) {"), fallbackAt = body.indexOf(" decoded_value(engine_property_argument);");
    assert.ok(hostAt > 0 && fallbackAt > hostAt, m[1]);
    const hostBranch = body.slice(hostAt, body.lastIndexOf("\n  }", fallbackAt) + 4);
    assert.match(hostBranch, /if \(engine_host_accessor == nullptr\) return false;/u);
    assert.match(hostBranch, /jsbradge_call_engine_typed_raw_ptrcall/u);
    assert.match(hostBranch, /return true;\s*\}/u, "Host 成功必须在 fallback 转换前返回");
    const fallbackStart = body.lastIndexOf("\n", fallbackAt) + 1;
    assert.doesNotMatch(body.slice(0, fallbackStart), /Typed(?:Array|Dictionary)<.+> decoded_value/u);
    assert.doesNotMatch(hostBranch, /decoded_value/u, m[1]);
    assert.match(body.slice(fallbackAt), /target->\w+\(decoded_value\);/u);
    assert.match(body, /#if JSBRADGE_DIRECT_GDEXTENSION_CALL\s+static const bool engine_host_available = false;/u);
  }
  return selected;
}
const generated = readRepositoryGeneratedTypedBindings(root), family = assertFamily(generated);
assert.throws(() => assertFamily(generated.replace("Array engine_property_argument(value);", "TypedArray<int> decoded_value(Array(value));")));
assert.throws(() => assertFamily(generated.replace("const void *engine_arguments[] = {&engine_property_argument};", "const void *engine_arguments[] = {&decoded_value};")));
console.log(JSON.stringify({ ok: true, typedSetters: family.length, negativeControls: 4, runtimeValidated: false, timingCollected: false }));
