"use strict";

// 调用寿命/元数据借用接线门禁；不代替真实 Godot 回归，也不采集时间。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/gu, "\n");
const backend = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
const controller = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
assert.match(backend, /bool V8Runtime::is_in_use\(\) const[\s\S]*?->IsInUse\(\)/u);
for (const operation of ["dispose", "dispose_typed_godot_bindings"]) {
  assert.match(backend, new RegExp(`(?:void|bool) V8Runtime::${operation}\\([^)]*\\) \\{\\s*if \\(is_in_use\\(\\)\\)`));
}
for (const operation of ["initialize_runtime", "prepare_typed_abi_dispatcher", "load_bundle_manifest",
  "reload_bundle_transaction", "dispose_runtime_internal", "switch_backend_session", "teardown_backend_session"]) {
  assert.match(controller, new RegExp(`(?:void|Dictionary) GodotTSXRuntime::${operation}\\([^)]*\\) \\{\\s*if \\(reject_v8_session_mutation`));
}
for (const operation of ["dispose_runtime_internal", "teardown_backend_session"]) {
  assert.match(
    controller,
    new RegExp(
      `void GodotTSXRuntime::${operation}\\([^)]*\\) \\{\\s*if \\(reject_v8_session_mutation\\([^)]*\\)\\) return;\\s*wipe_staged_protected_modules\\(\\);`,
      "u",
    ),
    `${operation} must call wipe_staged_protected_modules() immediately after busy check`,
  );
}
assert.match(controller, /NOTIFICATION_PREDELETE && v8_backend\.is_in_use\(\)[\s\S]*?cancel_free\(\)/u);
for (const operation of ["dispatch_debug_protocol", "run_gc"]) {
  const body = backend.slice(backend.indexOf(`void V8Runtime::${operation}(`)).split("\n}\n", 1)[0];
  assert.match(body, /v8::Isolate::Scope isolate_scope/u);
  assert.match(body, /v8::HandleScope handle_scope/u);
}
assert.match(bindings, /struct V8DirectMethodPlanView/u);
assert.match(bindings, /const V8DirectTypedMethodData \*method = nullptr/u);
assert.doesNotMatch(bindings, /V8DirectMethodDispatchSnapshot|out\.methods|dispatch_snapshot\.methods/u);
assert.match(bindings, /revalidated_plan\.plan != dispatch_snapshot\.plan/u);
assert.match(arena, /ObjectDB::get_instance\(object_id_before\)/u);
assert.match(arena, /wrapper->SetAlignedPointerInInternalField\(0, record\)/u);
const { createV8SessionLifetimeSource, createV8SessionLifetimeFixture } = require("./helpers/v8-session-lifetime-source.cjs");
const fixture = createV8SessionLifetimeSource();
new Function("sdk", fixture);
assert.doesNotMatch(fixture, /performance\.now|Date\.now|hrtime/u);
for (const word of ["microtask", "toJSON", "nested", "getter", "native_free", "parent_free", "cancelled owner token"]) {
  assert.ok(fixture.includes(word), `missing dynamic lifetime case: ${word}`);
}
assert.ok(createV8SessionLifetimeFixture().includes("cold-reload"));
const scripts = JSON.parse(read("package.json")).scripts;
for (const variant of ["release", "test-probes"]) {
  assert.ok(scripts["test:v8-call-safety"].includes(`--mode=session --runtime=${variant}`));
}
console.log("Windows V8 关闭准入、元数据借用和取消销毁回滚接线通过（非计时）。");
