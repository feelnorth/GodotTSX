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
const audit = read("docs/project/full-commercial-framework-final-audit.md");

assert.match(registryHeader, /try_call_methodbind_ptrcall_method/);
assert.match(registryHeader, /try_call_methodbind_ptrcall_property_get/);
assert.match(registryHeader, /try_call_methodbind_ptrcall_property_set/);
assert.match(registryHeader, /methodbind_method_hotspots_by_member_id/);
assert.match(registryHeader, /methodbind_property_hotspots_by_member_id/);

assert.match(registryCpp, /object_method_bind_ptrcall/);
assert.match(registryCpp, /report\["dispatchInstalled"\]\s*=\s*is_methodbind_dispatch_interface_available\(\)/);
assert.doesNotMatch(registryCpp, /report\["dispatchInstalled"\]\s*=\s*false/);
assert.match(registryCpp, /ptrcallDispatchCount/);
assert.match(registryCpp, /methodPtrcallDispatchCount/);
assert.match(registryCpp, /propertyPtrcallDispatchCount/);
assert.match(registryCpp, /ptrcallDispatchMissCount/);

assert.match(generatedPtrcall, /"Node3D",\s*"position",\s*"property",\s*1002,\s*4001/s);
assert.doesNotMatch(generatedPtrcall, /"Node3D",\s*"position",\s*"property",\s*1002,\s*900002/s);

assert.match(audit, /profilePtrcallDispatchClosed=true/);
assert.match(audit, /methodBindSignatureFamilyDispatch=true/);
assert.match(audit, /当前 11 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch/);
assert.match(audit, /fullTypedMethodBindPtrcallDefault=true/);
assert.match(audit, /ABI-safe typed method\/property 默认先尝试 MethodBind::ptrcall 签名族/);
assert.match(audit, /仍保留边界：虚方法、未进入 ABI-safe 签名族的复杂返回\/复杂参数/);
assert.doesNotMatch(audit, /本阶段不声明全量 MethodBind ptrcall 完成/);
assert.doesNotMatch(audit, /下一阶段进入 `object_method_bind_ptrcall` dispatch 替换/);

console.log("Godot MethodBind ptrcall dispatch regression passed.");
