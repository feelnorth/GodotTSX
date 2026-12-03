#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeDir = path.join(root, "native", "jsbradge_runtime", "backends", "v8");
const header = fs.readFileSync(path.join(runtimeDir, "v8_runtime.h"), "utf8");
const source = fs.readFileSync(path.join(runtimeDir, "v8_runtime.cpp"), "utf8");
const headlessFixture = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "tests", "headless_native_container_wrapper_validation.gd"),
  "utf8",
);

assert.match(header, /Dictionary shutdown_v8_runtime_platform\(\)/);
assert.match(source, /std::mutex g_v8_platform_mutex/);
assert.match(source, /uint64_t g_v8_active_isolate_count = 0/);
assert.match(source, /bool g_v8_platform_shutdown = false/);
assert.match(source, /Dictionary v8_platform_lifecycle_status\(bool ok, const char \*error_code = ""\)/);
assert.match(source, /status\["activeIsolateCount"\] = int64_t\(g_v8_active_isolate_count\)/);
assert.match(source, /status\["lifecycle"\] = g_v8_platform_shutdown \? "shutdown" : "running"/);
assert.match(source, /std::lock_guard<std::mutex> lock\(g_v8_platform_mutex\)/);
assert.match(source, /g_v8_active_isolate_count \+= 1/);
assert.match(source, /if \(g_v8_active_isolate_count > 0\) \{\s*g_v8_active_isolate_count -= 1/);
assert.match(source, /if \(g_v8_active_isolate_count != 0\) \{[\s\S]*v8_platform_active_isolates/);
assert.match(source, /last_error = make_error\("v8_platform_shutdown"/);
assert.match(source, /Dictionary shutdown_v8_runtime_platform\(\)/);
assert.match(headlessFixture, /v8_concurrent_isolate_count/);
assert.match(headlessFixture, /v8_single_isolate_count/);
assert.match(headlessFixture, /v8_disposed_isolate_count/);

verifyLifecycleStateMachine();

console.log("Native V8 platform lifecycle regression passed.");

function verifyLifecycleStateMachine() {
  const state = { activeIsolateCount: 0, lifecycle: "running" };
  const create = () => {
    assert.notEqual(state.lifecycle, "shutdown");
    state.activeIsolateCount += 1;
  };
  const dispose = () => {
    if (state.activeIsolateCount > 0) state.activeIsolateCount -= 1;
  };
  const shutdown = () => {
    if (state.activeIsolateCount !== 0) {
      return { ok: false, errorCode: "v8_platform_active_isolates", ...state };
    }
    state.lifecycle = "shutdown";
    return { ok: true, ...state };
  };

  create();
  create();
  assert.equal(state.activeIsolateCount, 2);
  dispose();
  assert.equal(state.activeIsolateCount, 1);
  assert.deepEqual(shutdown(), {
    ok: false,
    errorCode: "v8_platform_active_isolates",
    activeIsolateCount: 1,
    lifecycle: "running",
  });
  dispose();
  dispose();
  assert.equal(state.activeIsolateCount, 0);
  assert.deepEqual(shutdown(), { ok: true, activeIsolateCount: 0, lifecycle: "shutdown" });
  assert.throws(create, /shutdown/);
}
