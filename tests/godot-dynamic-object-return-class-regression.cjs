#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generated = readRepositoryGeneratedTypedBindings(root);

assert.match(
  generator,
  /typed_ret_class_id = jsbradge_typed_class_id_for_object\(typed_ret\)/,
  "对象返回值生成器必须使用 Godot 实例的动态 classId。",
);
assert.doesNotMatch(
  generator,
  /typed_return\.typed\s*=.*store\.bind_object/,
  "普通 Object 返回值不得先创建临时 handle。",
);
assert.doesNotMatch(
  generator,
  /typed_return\.typed\s*=.*store\.bind_ref_counted_object/,
  "RefCounted 返回值不得先创建临时 handle。",
);
assert.match(generator, /JsBradgeTypedReturnKind::OBJECT_POINTER/);
assert.match(generator, /object_lifetime_guard/);

for (const [label, signature, callExpression] of [
  ["PackedScene.instantiate", "jsb_typed_call_PackedScene_instantiate", "target->instantiate"],
  ["Node.get_node", "jsb_typed_call_Node_get_node", "target->get_node"],
  ["ResourceLoader.load", "jsb_typed_call_ResourceLoader_load", "target->load"],
]) {
  const body = extractFunctionBody(generated, signature);
  assert.match(body, new RegExp(callExpression.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${label} 必须调用真实 Godot API。`);
  assert.match(
    body,
    /typed_ret_class_id = [^;]*jsbradge_typed_class_id_for_object\(typed_ret\)/,
    `${label} 必须按实际返回对象生成 classId。`,
  );
  assert.match(
    body,
    /encode_object_pointer\(typed_ret_class_id,\s*typed_ret\)/,
    `${label} 必须把动态 classId 与直接对象指针交给 backend。`,
  );
  assert.doesNotMatch(body, /store\.bind_(?:object|ref_counted_object)/, `${label} 不得建立临时对象 handle。`);
}

console.log("Godot 对象返回值动态 classId 回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function extractFunctionBody(source, signature) {
  const start = source.indexOf(`${signature}(`);
  assert.notEqual(start, -1, `${signature} missing`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${signature} body missing`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  assert.fail(`${signature} body is not closed`);
}
