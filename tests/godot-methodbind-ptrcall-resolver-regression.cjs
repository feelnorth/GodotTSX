#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const audit = read("docs/project/full-commercial-framework-final-audit.md");

assert.match(registryHeader, /GDExtensionMethodBindPtr\s+method_bind/);
assert.match(registryHeader, /resolve_methodbind_ptrcall_hotspot/);
assert.match(registryHeader, /get_methodbind_ptrcall_report/);
assert.match(registryHeader, /resolution_error/);
assert.match(registryCpp, /classdb_get_method_bind/);
assert.match(registryCpp, /methodbind_ptrcall_report/);
assert.match(registryCpp, /resolvedHotspotCount/);
assert.match(generatedPtrcall, /"get_position",\s*3360562783/);
assert.match(generatedPtrcall, /"set_position",\s*3460891852/);

assert.match(runtimeHeader, /get_methodbind_ptrcall_report/);
assert.match(runtimeCpp, /ClassDB::bind_method\(D_METHOD\("get_methodbind_ptrcall_report"\)/);
assert.match(runtimeCpp, /typed_binding_registry\.get_methodbind_ptrcall_report\(\)/);

assert.match(audit, /methodBindResolverEntrypoint=true/);
assert.match(audit, /methodBindRuntimeValidationScript=true/);
assert.match(audit, /classdb_get_method_bind/);
assert.match(audit, /object_method_bind_ptrcall/);

console.log("Godot MethodBind ptrcall resolver regression passed.");
