#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const header = read("native/jsbradge_runtime/core/native_godot_object_store.h");
const source = read("native/jsbradge_runtime/core/native_godot_object_store.cpp");
const handles = `${read("native/jsbradge_runtime/core/jsbradge_typed_handles.h")}\n${read(
  "native/jsbradge_runtime/core/jsbradge_typed_handles.cpp",
)}`;

assert.match(header, /enum class JsBradgeObjectOwnership/);
assert.match(header, /uint32_t generation/);
assert.match(header, /class_id/);
assert.match(header, /bind_new_object/);
assert.match(header, /mark_scene_tree_owned/);
assert.match(header, /release_object/);

assert.match(source, /ObjectDB::get_instance/);
assert.match(source, /JSBRADGE_OBJECT_DISPOSED|jsbradge_object_disposed/);
assert.match(source, /Object::cast_to<RefCounted>/);
assert.match(source, /queue_free|queueFree/);
assert.match(source, /memdelete/);

assert.match(handles, /generation/);
assert.match(handles, /JSB_OBJECT_DISPOSED/);
assert.match(handles, /resolve_object/);

console.log("Godot TS native object lifetime regression passed.");
