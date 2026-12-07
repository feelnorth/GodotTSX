#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function generatedFunction(source, symbol) {
  const start = source.indexOf(`GodotTSXTypedCallResult ${symbol}(`);
  assert.notEqual(start, -1, `${symbol} must be generated.`);
  const end = source.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `${symbol} must have a complete function body.`);
  return source.slice(start, end + 3);
}

const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const fullApiGenerator = read("tools/generate-godot-full-api/generate-godot-full-api.cjs");
const generatedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
const generatedV8FastCpp = read("native/godottsx_runtime/generated/godot_v8_fast_bindings.cpp");
const typedTs = read("js-core/generated/godot.typed.generated.ts");
const typedDts = read("js-core/generated/godot.typed.generated.d.ts");
const fullTs = read("js-core/generated/godot.full.generated.ts");
const fullDts = read("js-core/generated/godot.full.generated.d.ts");
const v8Bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const v8BindingsHeader = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.h");
const v8ArenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const v8ArenaCpp = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const abiManifest = JSON.parse(read("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"));
const objectModelManifest = JSON.parse(read("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json"));

assert.match(generator, /bool is_vararg = false/);
assert.match(generator, /arg_count > GODOTTSX_TYPED_MAX_ARGS/);
assert.match(generator, /if \(arg_count > \$\{args\.length\}\)/);
assert.match(generator, /result\.push\(`\.\.\.\$\{varargName\}: GodotVariant\[\]`\)/);
assert.match(generator, /\["new", "new_"\]/);
assert.doesNotMatch(generator, /Object\.emit_signal/);
assert.doesNotMatch(fullApiGenerator, /Object\.emit_signal/);

assert.match(generatedHeader, /struct GodotTSXGeneratedTypedMethodInfo[\s\S]*?bool is_vararg = false;/);
assert.match(
  generatedCpp,
  /GodotTSXGeneratedTypedMethodInfo\{"emitSignal", "emit_signal", JSB_CLASS_OBJECT, \d+, 1, 1, true,/,
);

const emitSignalThunk = generatedFunction(generatedCpp, "jsb_typed_call_Object_emit_signal");
assert.match(emitSignalThunk, /arg_count < 1 \|\| arg_count > GODOTTSX_TYPED_MAX_ARGS/);
assert.match(emitSignalThunk, /if \(arg_count > 1\)/);
assert.match(emitSignalThunk, /target->callv\(StringName\("emit_signal"\), variant_args\)/);
assert.match(emitSignalThunk, /target->emit_signal\(signal\)/);
assert.ok(
  emitSignalThunk.indexOf("if (arg_count > 1)") < emitSignalThunk.indexOf("target->emit_signal(signal)"),
  "Fixed-prefix direct dispatch must execute only when no extra varargs were supplied.",
);
assert.match(
  generatedHeader,
  /jsb_typed_direct_fixed_vararg_string_name_int_call_Object_emit_signal/,
);
assert.match(
  generatedCpp,
  /jsb_typed_direct_fixed_vararg_string_name_int_call_Object_emit_signal[\s\S]*?target->emit_signal\(value\)/,
);
assert.match(
  generatedV8FastCpp,
  /jsb_v8_specialized_fixed_vararg_string_name_int_Object_emit_signal[\s\S]*?FunctionCallbackInfo/,
);
assert.match(generatedV8FastCpp, /jsb_v8_specialized_fixed_vararg_string_name_int_Node_rpc/);
assert.match(generatedV8FastCpp, /jsb_v8_specialized_fixed_vararg_string_name_void_TreeItem_call_recursive/);
assert.match(generatedV8FastCpp, /generated_v8_specialized_method_callback/);
assert.doesNotMatch(generatedV8FastCpp, /v8_fast_fixed_vararg_string_name/);
assert.doesNotMatch(generatedV8FastCpp, /specialized_fixed_vararg_string_name_[^\s]*_Object_call(?:_|\b)/);
const gdScriptNewThunk = generatedFunction(generatedCpp, "jsb_typed_call_GDScript_new");
assert.match(gdScriptNewThunk, /target->new_\(\)/);
assert.doesNotMatch(gdScriptNewThunk, /target->new\(\)/);

for (const source of [typedTs, typedDts, fullTs, fullDts]) {
  assert.match(source, /emitSignal\(signal: string, \.\.\.varargs: GodotVariant\[\]\)/);
}
assert.match(typedTs, /nativeMethod\.apply\(nativeObject, \[signal, \.\.\.varargs\]\)/);
assert.match(typedTs, /callDirectTypedMethod\("emitSignal"[\s\S]*?\[signal, \.\.\.varargs\]\)/);
assert.match(fullTs, /GODOT_FULL_METHOD_IDS\["Object\.emit_signal"\], \[signal, \.\.\.varargs\]\)/);

for (const manifest of [abiManifest, objectModelManifest]) {
  const method = manifest.classes.Object.methods.emit_signal;
  assert.equal(method.isVararg, true);
  assert.equal(method.requiredArgumentCount, 1);
  assert.equal(method.fixedArgumentCount, 1);
}

assert.match(v8ArenaHeader, /struct V8DirectTypedMethodData[\s\S]*?bool is_vararg = false;/);
assert.match(v8ArenaCpp, /record->is_vararg == is_vararg/);
assert.match(v8Bindings, /method_data\.is_vararg && typed_args\.size\(\) > method_data\.argument_count/);
assert.match(v8Bindings, /return method_data\.is_vararg \|\| argument_count <= method_data\.argument_count;/);
assert.match(
  v8Bindings,
  /index < method_data\.argument_count[\s\S]*?GodotTSXPackedArrayKind::NONE/,
);
assert.doesNotMatch(v8Bindings, /Object\.emit_signal/);
assert.match(v8BindingsHeader, /dispatch_v8_generated_fixed_vararg_string_name_int_method/);
assert.match(v8Bindings, /prepare_v8_generated_fixed_vararg_string_name_method/);
assert.match(v8Bindings, /v8_callback_for_generated_method/);

console.log("Godot typed vararg binding regression passed.");
