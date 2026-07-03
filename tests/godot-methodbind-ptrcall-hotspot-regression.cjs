#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const generatedCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const audit = fs.readFileSync(path.join(root, "docs/project/full-commercial-framework-final-audit.md"), "utf8");

assert.match(registryHeader, /struct JsBradgeMethodBindPtrcallHotspot/);
assert.match(registryHeader, /register_methodbind_ptrcall_hotspot/);
assert.match(registryHeader, /methodbind_ptrcall_hotspots/);
assert.match(registryCpp, /register_methodbind_ptrcall_hotspot/);
assert.match(generatedCpp, /JsBradgeMethodBindPtrcallHotspot/);
assert.match(generatedCpp, /registry\.register_methodbind_ptrcall_hotspot/);

for (const member of [
  "RigidBody3D.apply_central_impulse",
  "Node3D.look_at",
  "Node.add_child",
  "Node.get_node",
  "Object.get_instance_id",
]) {
  assert.match(generatedCpp, new RegExp(member.replace(/[.]/g, "\\.")));
}

assert.match(audit, /methodBindPtrcallHotspots=/);
assert.match(audit, /methodBindStaticResolvedMarkers=/);
assert.match(audit, /真实 resolved 证据来自 Godot headless 运行时验证/);
assert.match(audit, /profilePtrcallDispatchClosed=true/);
assert.match(audit, /当前 6 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch/);
assert.match(audit, /非 profile typed API 仍走 generated typed native thunk 或 generic Variant path/);
assert.match(audit, /本阶段不声明全量 MethodBind ptrcall 完成/);

console.log("Godot MethodBind ptrcall hotspot regression passed.");
