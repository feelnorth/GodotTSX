#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(
  path.join(root, "tools", "generate-godot-typed-bindings", "generate-godot-typed-bindings.cjs"),
  "utf8",
);
const generatedHeader = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "generated", "godot_v8_fast_bindings.h"),
  "utf8",
);
const generatedCpp = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "generated", "godot_v8_fast_bindings.cpp"),
  "utf8",
);
const bindingsHeader = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "backends", "v8", "v8_typed_bindings.h"),
  "utf8",
);
const bindingsCpp = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "backends", "v8", "v8_typed_bindings.cpp"),
  "utf8",
);

assert.match(generator, /collectV8DirectZeroArgScalarCallbacks/u);
assert.match(generator, /zeroArgScalarCallbackConflict/u);
assert.match(generator, /JSBRADGE_NATIVE_CALL_SPEED/u);
assert.match(generator, /generated_v8_zero_arg_scalar_callback/u);

assert.match(
  generatedHeader,
  /v8::FunctionCallback generated_v8_zero_arg_scalar_callback\(/u,
);
assert.match(
  generatedCpp,
  /void jsb_v8_callback_zero_arg_int_Node_get_child_count\([\s\S]*?dispatch_v8_generated_zero_arg_int_callback/u,
);
assert.match(generatedCpp, /kV8GeneratedZeroArgScalarCallbackEntries/u);
assert.match(generatedCpp, /#if JSBRADGE_NATIVE_CALL_SPEED[\s\S]*?jsb_v8_callback_zero_arg_int_Node_get_child_count/u);

for (const kind of ["bool", "int", "float"]) {
  assert.match(
    bindingsHeader,
    new RegExp(`dispatch_v8_generated_zero_arg_${kind}_callback\\(`, "u"),
  );
  assert.match(
    bindingsCpp,
    new RegExp(`dispatch_v8_generated_zero_arg_${kind}_callback\\(`, "u"),
  );
}

const callbackSelectionStart = bindingsCpp.lastIndexOf(
  "v8::FunctionCallback v8_callback_for_generated_method(",
);
const callbackSelectionEnd = bindingsCpp.indexOf("\n}\n", callbackSelectionStart);
const callbackSelection = callbackSelectionStart >= 0 && callbackSelectionEnd >= 0
  ? bindingsCpp.slice(callbackSelectionStart, callbackSelectionEnd + 3)
  : "";
assert.match(callbackSelection, /generated_v8_zero_arg_scalar_callback/u);
assert.ok(
  callbackSelection.indexOf("generated_v8_zero_arg_scalar_callback") <
    callbackSelection.indexOf("generated_v8_zero_arg_scalar_method"),
  "compile-time callback selection must precede the shared scalar callback",
);
assert.doesNotMatch(bindingsCpp, /Node_get_child_count/u,
  "runtime implementation must not special-case the benchmark method");

const scalarCallbackStart = bindingsCpp.indexOf(
  "dispatch_v8_generated_zero_arg_scalar_callback_common(",
);
const scalarCallbackEnd = bindingsCpp.indexOf(
  "enum class V8DirectScalarCallAdmissionError",
  scalarCallbackStart,
);
const scalarCallback = scalarCallbackStart >= 0 && scalarCallbackEnd > scalarCallbackStart
  ? bindingsCpp.slice(scalarCallbackStart, scalarCallbackEnd)
  : "";
assert.match(
  scalarCallback,
  /method_id == 0/u,
  "generated scalar callbacks must retain their immutable method metadata gate",
);
assert.match(
  scalarCallback,
  /resolve_record_pointer_after_callback_validation/u,
  "generated scalar callbacks must retain receiver lifetime validation",
);
assert.doesNotMatch(
  scalarCallback,
  /snapshot_v8_trusted_direct_method_dispatch/u,
  "generated scalar callbacks must not add a per-call callback-slot snapshot",
);

require("./v8-scalar-single-admission-regression.cjs");
console.log("V8 generated zero-argument scalar callback regression passed.");
