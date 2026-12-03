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

function extractFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `${signature} missing`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${signature} body missing`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(open + 1, index);
      }
    }
  }
  assert.fail(`${signature} body is not closed`);
}

const handlesHeader = read("native/jsbradge_runtime/core/jsbradge_typed_handles.h");
const handlesSource = read("native/jsbradge_runtime/core/jsbradge_typed_handles.cpp");
const generatedBindings = readRepositoryGeneratedTypedBindings(root);

assert.match(handlesHeader, /generation/);
assert.match(handlesHeader, /encode_handle/);
assert.match(handlesHeader, /handle_generation/);
assert.match(handlesSource, /JSB_OBJECT_DISPOSED/);
assert.match(handlesSource, /release/);
assert.match(handlesSource, /handle_generation\(handle_id\)/);
assert.match(handlesSource, /handle->generation != expected_generation|expected_generation != 0/);
assert.match(handlesHeader, /retained_value/);
assert.match(handlesSource, /retain_ref_counted_object/);
assert.match(handlesSource, /release_ref_counted_object/);
assert.match(handlesSource, /ref_counted->reference\(\)/);
assert.match(handlesSource, /ref_counted->unreference\(\)/);
assert.match(generatedBindings, /encode_object_pointer\(typed_ret_class_id,\s*typed_ret\)/, "ResourceLoader.load must transfer the returned Ref<Resource> directly to backend materialization.");
assert.match(generatedBindings, /object_lifetime_guard\s*=\s*Ref<RefCounted>/, "RefCounted returns must stay alive until backend materialization retains them.");
assert.match(generatedBindings, /typed_ret_class_id = [^;]*jsbradge_typed_class_id_for_object\(typed_ret\)/, "Returned Godot objects must preserve their runtime class id.");
assert.doesNotMatch(generatedBindings, /typed_return\.typed\s*=.*store\.bind_(?:object|ref_counted_object)/, "Generated object returns must not create temporary typed handles.");

for (const [label, file] of [
  ["QuickJS", "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"],
  ["V8", "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"],
  ["JavaScriptCore", "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"],
]) {
  const text = read(file);
  assert.match(text, /object_handle/, `${label} typed wrapper must carry object handle.`);
  assert.match(text, /owns_handle/, `${label} typed wrapper must distinguish owned native handles.`);
  assert.match(text, /release_object/, `${label} typed wrapper disposal must release owned handles.`);
  assert.match(text, /finalizer|dispose_/, `${label} must expose finalizer or runtime dispose cleanup.`);
}

const v8TypedBindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const v8Arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const v8DisposeBody = extractFunctionBody(v8TypedBindings, "bool dispose_v8_typed_godot_bindings(");
assert.match(
  v8DisposeBody,
  /teardown_v8_typed_object_arena\(typed_object_arena\)/,
  "V8 typed binding disposal must teardown the Runtime-private object arena.",
);
assert.doesNotMatch(
  v8TypedBindings,
  /g_v8_owned_opaques|g_v8_reusable_owned_opaque_slots|g_v8_owned_opaques_mutex/,
  "V8 typed wrappers must not use process-global opaque storage.",
);
assert.match(
  v8Arena,
  /record\.js_object\.Reset\(\)/,
  "V8 arena teardown must reset persistent JS object handles before isolate disposal.",
);
assert.match(
  v8Arena,
  /record->active\s*=\s*false/,
  "V8 typed wrapper cleanup must poison and deactivate disposed records.",
);
assert.match(
  v8Arena,
  /free_list\.push_back\(record\)/,
  "V8 typed wrapper cleanup must return disposed records to the Runtime-private free list in O(1).",
);
assert.match(v8Arena, /finish_engine_object_host_close\(\)/);
assert.match(v8TypedBindings, /case JsBradgeTypedReturnKind::OBJECT_POINTER:/);
assert.match(v8TypedBindings, /typed\.object_ptr/);
assert.doesNotMatch(
  extractFunctionBody(v8TypedBindings, "v8::Local<v8::Value> variant_to_v8_value("),
  /registry->bind_object/,
  "V8 Variant Object materialization must go directly through the Object Host arena.",
);
assert.doesNotMatch(
  v8DisposeBody,
  /pages\.clear\(\)/,
  "Arena record pages must remain address-stable until the arena object is destroyed after isolate disposal.",
);

console.log("Native typed object lifetime regression passed.");
