#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (p) => require("./helpers/v8-owned-value-completion-source.cjs").restore(fs.readFileSync(path.join(root, p), "utf8"), path.basename(p));
const header = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const generated = "native/jsbradge_runtime/generated/";

// Exclude declarations: the opening brace must follow the parameter list.
function definition(source, name) {
  const match = new RegExp("\\b" + name + "\\s*\\([^;{}]*\\)\\s*\\{", "u").exec(source);
  assert.ok(match, `missing definition: ${name}`);
  const open = source.indexOf("{", match.index);
  let depth = 1;
  let end = open + 1;
  for (; end < source.length && depth; end++) {
    if (source[end] === "{") depth++;
    if (source[end] === "}") depth--;
  }
  assert.equal(depth, 0, `unclosed definition: ${name}`);
  return source.slice(match.index, end);
}

function checkLayout(source) {
  assert.match(source, /#if defined\(JSBRADGE_WITH_V8\) && JSBRADGE_NATIVE_CALL_SPEED\s+struct JsBradgeValidatedScalarCall\s*\{[^}]*\};\s*#else[\s\S]*?using JsBradgeValidatedScalarCall = JsBradgeValidatedObjectCall;\s*#endif/u);
  const small = /struct JsBradgeValidatedScalarCall\s*\{([^}]*)\}/u.exec(source)[1];
  assert.match(small, /JsBradgeTypedBindingRegistry \*registry = nullptr;/u);
  assert.match(small, /JsBradgeValidatedObject receiver;/u);
  assert.doesNotMatch(small, /arguments|\[|method_call_kind/u);
  assert.match(source, /struct JsBradgeValidatedObjectCall\s*\{[^}]*arguments\[JSBRADGE_TYPED_MAX_ARGS\]/u);
}
checkLayout(header);
assert.throws(() => checkLayout(header.replace(" && JSBRADGE_NATIVE_CALL_SPEED", "")));
assert.throws(() => checkLayout(header.replace("struct JsBradgeValidatedScalarCall {", "struct JsBradgeValidatedScalarCall { int arguments[16];")));

function checkCallback(source) {
  const body = definition(source, "v8_direct_typed_zero_arg_scalar_method_call");
  const admission = definition(source, "snapshot_v8_direct_scalar_call_admission");
  assert.match(body, /if \(args.Length\(\) != 0\)\s*\{[\s\S]*?v8_direct_typed_method_call\(args\);\s*return;/u);
  assert.match(body, /JsBradgeValidatedScalarCall validated;/u);
  assert.doesNotMatch(body, /JsBradgeValidatedObjectCall|validated\.arguments/u);
  assert.match(body, /snapshot_v8_direct_scalar_call_admission\(/u);
  for (const step of ["snapshot_v8_typed_object_receiver", "snapshot_v8_trusted_direct_method_dispatch", "resolve_record_pointer_after_callback_validation", "direct_zero_arg_scalar", "class_id"]) {
    assert.ok(admission.includes(step), `missing admission safety step: ${step}`);
  }
  for (const step of ["V8InvocationLease", "refresh_v8_typed_node_tokens_after_native_call<true>", "make_v8_int64_value"]) {
    assert.ok(body.includes(step), `missing callback safety/return step: ${step}`);
  }
  // pin 未命中时用 std::optional 持有 lease；命中时跳过 lease。两种拼写都要能证明 held() 检查存在。
  assert.ok(
    body.includes("invocation_lease.held()") || body.includes("invocation_lease->held()"),
    "missing callback safety/return step: invocation_lease held()",
  );
  // 调用后校验：lease.valid 或 receiver_turn_pin_valid 二者其一（pin 优先）。
  assert.ok(
    body.includes("invocation_lease.valid(") ||
      body.includes("invocation_lease->valid(") ||
      body.includes("receiver_turn_pin_valid("),
    "missing callback safety/return step: post-call lease/pin valid",
  );
}
checkCallback(bindings);
assert.throws(() => checkCallback(bindings.replace("JsBradgeValidatedScalarCall validated;", "JsBradgeValidatedObjectCall validated;")));
assert.throws(() => checkCallback(bindings.replace("if (args.Length() != 0)", "if (false)")));

for (const [kind, type] of [["bool", "Bool"], ["int", "Int"], ["float", "Float"]]) {
  const body = definition(bindings, `dispatch_v8_generated_zero_arg_${kind}_method`);
  assert.ok(body.includes(`JsBradgeTypedDirect${type}ScalarThunk`));
  assert.match(body, /JsBradgeValidatedScalarCall validated_call;/u);
  assert.doesNotMatch(body, /JsBradgeValidatedObjectCall/u);
}
assert.match(definition(bindings, "dispatch_v8_generated_required_object_method"), /JsBradgeValidatedObjectCall validated_call;/u);

const signature = /bool (jsb_typed_direct_zero_arg_(?:bool|int|float)_call_\w+)\(const JsBradgeValidatedScalarCall &validated, (?:bool|int64_t|double) &out_value\)/gu;
const declarations = [...read(generated + "godot_typed_bindings.h").matchAll(signature)].map((m) => m[1]);
const definitions = [];
for (const file of fs.readdirSync(path.join(root, generated)).filter((p) => /^godot_typed_bindings_shard_\d+\.cpp$/u.test(p))) {
  const source = read(generated + file);
  for (const match of source.matchAll(signature)) {
    definitions.push(match[1]);
    const body = definition(source, match[1]);
    assert.doesNotMatch(body, /validated\.arguments|JsBradgeValidatedObjectCall|reinterpret_cast/u);
  }
}
const tableSource = read(generated + "godot_v8_fast_bindings.cpp");
const table = /kV8GeneratedZeroArgScalarMethodEntries\[\]\s*=\s*\{([\s\S]*?)\n\};/u.exec(tableSource);
assert.ok(table);
const entries = table[1].match(/jsb_typed_direct_zero_arg_(?:bool|int|float)_call_\w+/gu);
assert.ok(declarations.length > 3000, "must cover the full generated family, not one benchmark method");
for (const names of [declarations, definitions, entries]) assert.equal(new Set(names).size, names.length);
assert.deepEqual(definitions.sort(), declarations.sort());
assert.deepEqual(entries.sort(), declarations.sort());
assert.ok(declarations.includes("jsb_typed_direct_zero_arg_int_call_Node_get_child_count"), "omitted supported defaults remain eligible");
console.log(`V8 scalar carrier regression passed: ${declarations.length} declarations/definitions/table entries; negative controls passed.`);
