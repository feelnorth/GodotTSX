#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

const templateBody = functionBody(source, "configure_v8_typed_object_template");
const wrapperBody = functionBody(source, "make_v8_typed_godot_object");

assert.match(source, /void v8_typed_object_class_id_metadata\s*\(/);
assert.doesNotMatch(source, /void v8_typed_object_handle_metadata\s*\(/);
for (const property of ["typedClassId", "classId"]) {
  assert.match(templateBody, new RegExp(`SetNativeDataProperty\\([\\s\\S]*?"${property}"[\\s\\S]*?v8_typed_object_class_id_metadata`));
}
for (const property of ["typedObjectHandle", "objectHandle", "handle"]) {
  assert.doesNotMatch(templateBody, new RegExp(`SetNativeDataProperty\\([\\s\\S]*?"${property}"`));
}
assert.match(templateBody, /"__godotType"[\s\S]*?"TypedObjectRef"/);
assert.doesNotMatch(wrapperBody, /DefineOwnProperty\s*\(/);

console.log("V8 typed object lazy metadata regression passed.");

function functionBody(text, name) {
  const signature = new RegExp(`(?:bool|void|v8::Local<v8::(?:Value|ObjectTemplate)>)\\s+${name}\\s*\\([^;{]*\\)\\s*\\{`);
  const match = signature.exec(text);
  assert.ok(match, `Missing function: ${name}`);
  const open = text.indexOf("{", match.index + match[0].lastIndexOf("{"));
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    if (text[index] === "}" && --depth === 0) return text.slice(open, index + 1);
  }
  assert.fail(`Unterminated function: ${name}`);
}
