"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {functionByName} = require("./helpers/current-cpp-definition.cjs");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8").replace(/\r/g, "");
const typed = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const object = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
assert.match(bindings, /old_namespace_global\.Reset\(\);\s*old_factory_global\.Reset\(\);\s*factory_source_global\.Reset\(\);\s*runtime\.dispose\(\);/u);
assert.match(bindings, /int factory_invocation_count = 0;[^]*?if \(callableFactoryInstalled\)[^]*?v8::External::New\(probe_isolate, &factory_invocation_count\)/u);
assert.match(typed, /public_method_hash\(info\) != expected_hash\) return nullptr/u);
assert.equal((typed.match(/gdextension_interface::object_method_bind_ptrcall\(binding, object, arguments, result\)/gu) || []).length, 1);
assert.match(functionByName(typed, "resolve_method"), /!method_matches_signature\(/u);
assert.match(functionByName(typed, "resolve_method_descriptor"), /!method_matches_descriptor\(/u);
const descriptor = functionByName(typed, "method_matches_descriptor");
for (const name of ["typed_value_kind_matches_property", "typed_object_class_matches"]) assert.equal(descriptor.split(name + "(").length - 1, 2, name);
const fused = functionByName(typed, "call_raw_ptrcall_with_binding_state");
assert.equal(fused.split("call_raw_ptrcall(").length - 1, 1);
assert.match(fused, /!call_raw_ptrcall\([^]*?!target\.is_alive\([^]*?target\.object_host->query_binding_state\([^]*?\*target\.out_state = state;/u);
assert.doesNotMatch(typed + object, /#include "core\/|ObjectDB::|GDExtension::register_interface_function/u);
assert.match(object, /object, binding_library, create \? &binding_callbacks : nullptr/u);
assert.match(functionByName(object, "detach"), /binding->records\.erase\(it\);[^]*?notify_free\(session, object, expected\)/u);
assert.match(functionByName(object, "notify_free"), /callbacks_in_flight\.fetch_add[^]*?live_bindings\.fetch_sub[^]*?callbacks_in_flight\.fetch_sub/u);
const close = functionByName(object, "finish_close");
for (const count of ["live_bindings", "callbacks_in_flight"]) assert.ok(close.includes("session->" + count + ".load(std::memory_order_acquire) != 0"));
assert.match(functionByName(object, "construct_via_variant"), /ClassDBSingleton::get_singleton\(\)->instantiate\(class_name\)/u);
for (const field of ["major", "minor", "patch"]) assert.ok(object.includes("gdextension_interface::godot_version." + field));
assert.doesNotMatch(functionByName(object, "construct_attached"), /init_ref/u);

for (const [file, local] of [["object", "godottsx_public_object_api"], ["typed", "godottsx_public_typed_api"]]) {
  const client = read(`native/godottsx_runtime/core/godottsx_engine_${file}_host_client.cpp`);
  const start = client.indexOf("#if GODOTTSX_PUBLIC_GDEXTENSION");
  assert.ok(start >= 0);
  const selected = client.slice(start, client.indexOf("#else", start));
  assert.ok(selected.includes(local + "()")); assert.ok(!selected.includes("get_proc_address"));
}
const sources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
assert.match(sources, /"core\/godottsx_public_object_api\.cpp",\s*"core\/godottsx_public_typed_api\.cpp",\s*\] if str\(platform_name\) in \("windows", "android"\) else \[\]/u);
console.log("公开 GDExtension 的解析、调用、对象解绑和 provider 选择检查通过。");
