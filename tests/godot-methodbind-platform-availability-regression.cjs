"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"),
  "utf8",
);

assert.match(source, /ClassDB::class_exists\s*\(/,
  "MethodBind resolver 必须先过滤当前平台不存在的 Godot 类。");
assert.match(source, /ClassDB::class_has_method\s*\(/,
  "MethodBind resolver 必须先过滤当前平台不存在的方法或属性访问器。");

const availabilityCheck = source.indexOf("ClassDB::class_has_method");
const methodBindLookup = source.indexOf("return gdextension_interface::classdb_get_method_bind");
assert.ok(availabilityCheck >= 0 && availabilityCheck < methodBindLookup,
  "平台可用性检查必须发生在 classdb_get_method_bind 之前，避免 Godot 输出 mb=null 错误。");

console.log("Godot MethodBind 平台可用性回归通过。");
