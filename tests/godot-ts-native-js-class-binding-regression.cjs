#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
assert.match(quickjs, /JS_NewClassID/);
assert.match(quickjs, /JS_NewCFunction2/);
assert.match(quickjs, /JS_SetOpaque/);
assert.match(quickjs, /finalizer/);
assert.match(quickjs, /constructObject|construct_object/);

const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
assert.match(v8, /FunctionTemplate/);
assert.match(v8, /SetInternalFieldCount/);
assert.match(v8, /SetWeak/);
assert.match(v8, /constructObject|construct_object/);
const v8ForwardDeclarationsEnd = v8.indexOf("v8::Local<v8::String> make_v8_string");
assert.ok(v8ForwardDeclarationsEnd > 0, "missing V8 forward declaration boundary");
assert.match(
  v8.slice(0, v8ForwardDeclarationsEnd),
  /void watch_v8_typed_object\(\s*v8::Isolate \*isolate,\s*V8TypedGodotObjectOpaque \*opaque,\s*v8::Local<v8::Object> object\);/
);

const jsc = read("native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
assert.match(jsc, /JSClassDefinition/);
assert.match(jsc, /finalize/);
assert.match(jsc, /constructObject|construct_object/);

const registry = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h") + "\n" +
  read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
assert.match(registry, /register_constructor/);
assert.match(registry, /call_constructor/);

const generated = readRepositoryGeneratedTypedBindings(root);
assert.match(generated, /register_constructor/);
assert.match(generated, /jsb_typed_construct_Node3D/);
assert.match(generated, /jsb_typed_construct_RigidBody3D/);
assert.match(generated, /ResourceLoader::get_singleton\(\)/);

console.log("Godot TS native JS class binding regression passed.");
