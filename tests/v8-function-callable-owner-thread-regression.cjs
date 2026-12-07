#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const runtime = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_runtime.cpp"),
  "utf8",
);
const bindingsHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.h"),
  "utf8",
);
const lifecycle = bindings.slice(
  bindings.indexOf("struct V8FunctionCallableState"),
  bindings.indexOf("bool v8_object_has_internal_typed_object"),
);

assert.match(lifecycle, /defer_v8_function_callable_cleanup/);
assert.match(lifecycle, /drain_v8_function_callable_cleanup/);
assert.match(
  lifecycle,
  /defer_v8_function_callable_cleanup[\s\S]*?g_v8_function_callable_mutex[\s\S]*?state->mutex[\s\S]*?state->isolate == nullptr[\s\S]*?g_v8_function_callable_pending_cleanup\.push_back/,
  "Non-owner cleanup must atomically recheck state under the global-to-state lock order before enqueue",
);
assert.match(bindings, /functionCallableWorkerDeferredWithoutV8Access/);
assert.match(bindings, /functionCallableOwnerSafepointCleanupExactlyOnce/);
assert.match(bindings, /functionCallableTeardownRacePendingZero/);
const invalidateLifecycle = lifecycle.slice(
  lifecycle.indexOf("void invalidate_v8_function_callables("),
  lifecycle.indexOf("class V8JsFunctionCallable"),
);
assert.match(
  invalidateLifecycle,
  /std::lock_guard<std::mutex> global_lock\(g_v8_function_callable_mutex\)[\s\S]*?state->registry == registry[\s\S]*?state->invalidate_on_owner_thread\(\)/,
  "Registry matching and owner invalidation must be atomic against worker defer under the global-to-state lock order",
);
assert.match(
  bindings,
  /function_callable_teardown_race_pending_zero[\s\S]*?invalidate_v8_function_callables\(target_registry\)/,
  "The real worker fixture must execute the complete callable teardown path",
);
assert.doesNotMatch(
  lifecycle,
  /v8::Locker/,
  "Owner-thread V8 callable lifecycle must not switch the isolate into Locker mode.",
);
assert.match(
  lifecycle,
  /get_or_assign_v8_function_callable_identity[\s\S]*?StrictEquals[\s\S]*?identity_token/,
  "Generic Callable conversion must reuse one stable identity for the same live JS Function without mutating user objects",
);
assert.match(
  lifecycle,
  /get_compare_equal_func\(\) const override[\s\S]*?return compare_function_identity/,
  "Generic raw Function Callables must install logical equality",
);
assert.match(
  lifecycle,
  /compare_function_identity[\s\S]*?identity_token[\s\S]*?identity_token/,
  "Distinct Godot Callable wrappers for the same raw Function must compare as one logical Callable",
);
assert.match(
  bindings,
  /value->IsFunction\(\)[\s\S]*?make_v8_function_callable\(/,
  "Every generic raw Function conversion must use the canonical identity factory",
);
assert.match(
  lifecycle,
  /prune_v8_function_callable_states[\s\S]*?weak_state\.expired\(\)/,
  "Long-running runtimes must prune expired raw Function state registry entries at owner safepoints",
);
assert.match(
  invalidateLifecycle,
  /matches_registry[\s\S]*?return matches_registry/,
  "Runtime teardown must remove every matching raw Function state from the global registry",
);
assert.match(runtime, /drain_v8_function_callable_cleanup\(typed_binding_registry\)/);

const runtimeDispose = runtime.slice(
  runtime.indexOf("void V8Runtime::dispose()"),
  runtime.indexOf("Dictionary V8Runtime::make_error"),
);
const typedBindingDispose = bindings.slice(
  bindings.indexOf("bool dispose_v8_typed_godot_bindings("),
  bindings.indexOf("} // namespace godot", bindings.indexOf("bool dispose_v8_typed_godot_bindings(")),
);
assert.match(bindingsHeader, /bool dispose_v8_function_callables\(/);
assert.ok(
  runtimeDispose.indexOf("dispose_v8_typed_godot_bindings(") >= 0 &&
    runtimeDispose.indexOf("dispose_v8_typed_godot_bindings(") <
      runtimeDispose.indexOf("v8_isolate->Dispose()"),
  "Direct V8Runtime disposal must complete the typed binding teardown transaction before isolate disposal",
);
assert.ok(
  typedBindingDispose.indexOf("disconnect_v8_direct_signal_connections(typed_object_arena)") >= 0 &&
    typedBindingDispose.indexOf("disconnect_v8_direct_signal_connections(typed_object_arena)") <
      typedBindingDispose.indexOf("dispose_v8_function_callables(registry)") &&
    typedBindingDispose.indexOf("dispose_v8_function_callables(registry)") <
      typedBindingDispose.indexOf("teardown_v8_typed_object_arena(typed_object_arena)"),
  "Typed binding teardown must disconnect signals, close every Function Callable, then tear down the arena",
);
assert.match(
  bindings,
  /directBackendDisposeClosesFunctionCallablesBeforeIsolate/,
  "A real probe must skip typed-binding disposal and verify direct backend disposal",
);
assert.match(
  bindings,
  /coreTypedThenRuntimeDoubleDisposeIdempotent/,
  "A real probe must preserve normal core teardown and repeated runtime disposal",
);
assert.match(
  bindings,
  /signalFunctionReleaseStateFullyCleanWithoutQuery[\s\S]*?state->isolate == nullptr[\s\S]*?state->registry == nullptr[\s\S]*?state->function\.IsEmpty\(\)[\s\S]*?state->context\.IsEmpty\(\)[\s\S]*?!state->cleanup_pending[\s\S]*?state->owner_cleanup_count == 1/,
  "The external-disconnect probe must verify complete callable state cleanup, not only callable_valid",
);

console.log("V8 function callable owner-thread lifecycle regression passed.");
