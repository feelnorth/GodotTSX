#!/usr/bin/env node
"use strict";

// Static contract for the ordinary direct-profile route of generated
// one-scalar-argument/void methods.  It intentionally does not run the
// Runtime or a benchmark; the binding-plan diagnostic supplies the runtime
// reachability proof.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relative => require("./helpers/v8-owned-value-completion-source.cjs").restore(fs.readFileSync(path.join(root, relative), "utf8"), path.basename(relative));
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const registry = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const generatedHeader = read("native/jsbradge_runtime/generated/godot_v8_fast_bindings.h");
const generatedSource = read("native/jsbradge_runtime/generated/godot_v8_fast_bindings.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const fixture = read("tests/helpers/v8-binding-plan-source.cjs");

function body(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `missing function: ${marker}`);
  const open = source.indexOf("{", start);
  assert.ok(open >= 0, `missing opening brace: ${marker}`);
  let depth = 0;
  let quote = "";
  let comment = "";
  for (let index = open; index < source.length; index += 1) {
    const ch = source[index];
    const next = source[index + 1];
    if (comment === "line") {
      if (ch === "\n") comment = "";
      continue;
    }
    if (comment === "block") {
      if (ch === "*" && next === "/") {
        comment = "";
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") index += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "/" && next === "/") {
      comment = "line";
      index += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      comment = "block";
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`unterminated function: ${marker}`);
}

assert.match(registry, /JsBradgeTypedSingleScalarArgVoidMethod/u);
assert.match(generatedHeader, /generated_v8_single_scalar_arg_void_method/u);
assert.match(generator, /collectV8FastSingleScalarArgVoidMethods/u);
assert.match(generator, /V8GeneratedSingleScalarArgVoidMethodEntry/u);
assert.match(generator, /generated_v8_single_scalar_arg_void_method/u);
assert.match(arena, /direct_single_scalar_arg_void/u);
assert.match(bindings, /configure_v8_direct_single_scalar_arg_void_method/u);

const selection = body(
  bindings.slice(bindings.lastIndexOf("v8::FunctionCallback v8_callback_for_generated_method(")),
  "v8::FunctionCallback v8_callback_for_generated_method(",
);
assert.match(selection, /generated_v8_single_scalar_arg_void_method/u);
assert.match(selection, /v8_direct_typed_single_scalar_arg_void_method_call/u);
const directSelection = selection.slice(
  selection.lastIndexOf(
    "#if JSBRADGE_DIRECT_GDEXTENSION_CALL",
    selection.indexOf("generated_v8_single_scalar_arg_void_method"),
  ),
);
assert.ok(
  directSelection.indexOf("generated_v8_single_scalar_arg_void_method") <
    directSelection.indexOf("generated_v8_native_method_callback"),
  "generated scalar direct selection must precede the generic native callback",
);
assert.match(selection, /#if JSBRADGE_DIRECT_GDEXTENSION_CALL/u);

const callbackMarker = "void v8_direct_typed_single_scalar_arg_void_method_call(";
const callback = body(
  bindings.slice(bindings.lastIndexOf(callbackMarker)),
  callbackMarker,
);
for (const required of [
  "args.Length() != 1",
  "snapshot_v8_trusted_direct_method_dispatch",
  "snapshot_v8_checked_native_number",
  "resolve_record_pointer_after_callback_validation",
  "V8InvocationLease",
  "direct_single_scalar_arg_void",
  "refresh_v8_typed_node_tokens_after_native_call<true>",
  "note_v8_direct_single_scalar_arg_void_dispatch",
]) {
  assert.ok(callback.includes(required), `direct scalar callback must retain ${required}`);
}
assert.match(callback, /v8_direct_typed_method_call\(args\)/u,
  "non-eligible arity/type must preserve the generic conversion contract");
assert.doesNotMatch(callback, /dispatch_v8_generated_(?:bool|int|float)_arg_void_method/u,
  "ordinary callbacks must not call Fast API-only helpers");

assert.match(fixture, /v8DirectSingleScalarArgVoidDispatchCount/u);
assert.match(fixture, /singleScalarArgVoidCalls/u);

const generatedEntries = generatedSource.match(
  /V8GeneratedSingleScalarArgVoidMethodEntry kV8GeneratedSingleScalarArgVoidMethodEntries\[\]/gu,
) || [];
assert.equal(generatedEntries.length, 1);
assert.match(generatedSource, /jsb_typed_direct_bool_arg_void_call_Node_set_process/u);
assert.match(generatedSource, /generated_v8_single_scalar_arg_void_method/u);

console.log("V8 generated direct single-scalar-argument route regression passed.");
