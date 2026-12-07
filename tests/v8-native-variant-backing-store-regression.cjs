#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wrapperHeaderPath = "native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.h";
const wrapperSourcePath = "native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp";
const typedBindingsPath = "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp";
const typedBindingsHeaderPath = "native/godottsx_runtime/backends/v8/v8_typed_bindings.h";
const v8RuntimePath = "native/godottsx_runtime/backends/v8/v8_runtime.cpp";
const v8RuntimeHeaderPath = "native/godottsx_runtime/backends/v8/v8_runtime.h";
const backendInterfacePath = "native/godottsx_runtime/include/godottsx/native_js_runtime_backend.h";
const quickJsRuntimePath = "native/godottsx_runtime/backends/quickjs/quickjs_runtime.cpp";
const javaScriptCoreRuntimePath = "native/godottsx_runtime/backends/javascriptcore/javascriptcore_runtime.cpp";
const runtimeHeaderPath = "native/godottsx_runtime/core/godottsx_runtime.h";
const runtimePath = "native/godottsx_runtime/core/godottsx_runtime.cpp";
const arenaHeaderPath = "native/godottsx_runtime/core/godottsx_native_variant_arena.h";
const arenaSourcePath = "native/godottsx_runtime/core/godottsx_native_variant_arena.cpp";
const runtimeSourcesPath = "native/godottsx_runtime/build/scons/runtime_sources.py";
const headlessPath = "godot-js-bridge-demo/tests/headless_v8_native_variant_lifetime_validation.gd";
const runnerPath = "tests/run-godot-v8-native-variant-lifetime-validation.cjs";
const task2RunnerPath = "tests/run-godot-native-variant-arena-validation.cjs";
const failures = [];

let wrapperHeader = "";
let wrapperSource = "";
check("direct V8 native Variant wrapper files exist", () => {
  wrapperHeader = read(wrapperHeaderPath);
  wrapperSource = read(wrapperSourcePath);
});

check("wrapper template has a direct record and shared hidden lifetime marker", () => {
  assert.match(wrapperSource, /SetInternalFieldCount\s*\(\s*2\s*\)/);
  assert.match(wrapperSource, /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*record\s*\)/);
  assert.match(
    wrapperSource,
    /SetInternalField\s*\(\s*1\s*,\s*state->active_lifetime_marker\.Get\s*\(\s*isolate\s*\)\s*\)/,
  );
  assert.match(wrapperSource, /v8::Global\s*<\s*v8::External\s*>\s+active_lifetime_marker/);
  assert.match(wrapperSource, /record->lifetime_token\s*=\s*token/);
  assert.doesNotMatch(wrapperSource, /SetInternalField\s*\(\s*1\s*,\s*v8::External::New\s*\(\s*isolate\s*,\s*lifetime\s*\)\s*\)/);
  assert.doesNotMatch(wrapperSource, /v8_native_variant_backend_type_tag/);
  assert.doesNotMatch(wrapperSource, /SetInternalField\s*\(\s*2\s*,/);
  assert.doesNotMatch(wrapperSource, /SetInternalFieldCount\s*\(\s*(?!2\s*\))\d+\s*\)/);
});

check("hidden V8 internal field keeps the compatibility token and optional value-fast carrier", () => {
  assert.match(wrapperHeader, /V8NativeVariantWrapperState/);
  assert.match(wrapperSource, /struct\s+V8NativeVariantLifetimeToken\b/);
  assert.match(wrapperSource, /v8::Global\s*<\s*v8::Object\s*>\s+wrapper/);
  const watchBody = findFunctionBody(wrapperSource, "watch_v8_native_variant_wrapper");
  assert.match(watchBody, /token->release_id\s*=\s*record->release_id/);
  assert.match(watchBody, /token->wrapper\.Reset\s*\(\s*isolate\s*,\s*object\s*\)/);
  assert.match(watchBody, /token->wrapper\.SetWeak\s*\(/);
  assert.match(watchBody, /v8_native_variant_weak_callback/);
  assert.match(watchBody, /record->lifetime_token\s*=\s*token/);
  assert.doesNotMatch(wrapperSource, /acquire_gc_release|GodotTSXNativeVariantGcRelease|GcReleaseToken/);
  assert.match(wrapperSource, /#if\s+GODOTTSX_NATIVE_VARIANT_VALUE_FAST/);
  assert.match(wrapperSource, /NewBackingStore\s*\(/);
  assert.match(wrapperSource, /v8::Private|SetPrivate\s*\(/);
  assert.match(wrapperSource, /#else[\s\S]*watch_v8_native_variant_wrapper\s*\(/);
  assert.doesNotMatch(
    wrapperSource,
    /(?:DefineOwnProperty|->Set)\s*\([^;\n]*["'](?:handle|pointer)["']/i,
  );
});

check("weak callback delegates exactly one release request to the arena", () => {
  const callbackBody = findFunctionBody(wrapperSource, "v8_native_variant_weak_callback");
  assert.match(wrapperSource, /void\s+v8_native_variant_weak_callback\s*\(/);
  assert.match(callbackBody, /GodotTSXNativeVariantRecord\s*\*record/);
  assert.match(callbackBody, /const\s+uint64_t\s+release_id/);
  assert.match(callbackBody, /token->wrapper\.Reset\s*\(\s*\)/);
  assert.match(callbackBody, /unlink_v8_native_variant_lifetime_token\s*\(\s*token\s*\)/);
  assert.match(
    callbackBody,
    /record->arena->release_from_gc_thread\s*\(\s*record\s*,\s*release_id\s*\)/,
  );
  assert.doesNotMatch(
    callbackBody,
    /~Variant|registry|variant_cells|dispose\s*\(|drain|release_queue|Variant::/,
  );
  assert.equal(
    (callbackBody.match(/release_from_gc_thread\s*\(/g) || []).length,
    1,
    "weak callback must submit exactly one arena release request",
  );
  assert.doesNotMatch(
    `${wrapperHeader}\n${wrapperSource}`,
    /V8OwnedVariantCell|VariantCellHandle|variant_cells\s*\(|release_queue|GodotTSXNativeVariantLease/,
  );
  assert.match(wrapperSource, /std::array<v8::Global<v8::Function>, Variant::VARIANT_MAX>[\s\S]*?container_factories/);
  assert.match(wrapperSource, /std::array<v8::Global<v8::ObjectTemplate>, Variant::VARIANT_MAX>[\s\S]*?container_instance_templates/);
  assert.match(wrapperSource, /std::array<v8::Global<v8::Object>, Variant::VARIANT_MAX>[\s\S]*?container_prototypes/);
  assert.match(wrapperSource, /v8::Global<v8::Object>\s+container_factory_registry/);
});

check("public constructor initialization preserves exceptions and recycles failed wrappers immediately", () => {
  const callback = findFunctionBody(wrapperSource, "v8_native_container_factory_callback");
  assert.match(wrapperSource, /__godottsxNativeContainerInitializersV2/);
  assert.match(callback, /args\.Length\(\)\s*==\s*0/);
  assert.match(callback, /initializer->Call\s*\(/);
  assert.match(callback, /dispose_v8_native_variant_wrapper\s*\(/);
  assert.match(callback, /try_catch\.ReThrow\s*\(\)/);
  assert.doesNotMatch(callback, /cancel_unpublished_record|release_from_gc_thread/);
});

check("native container factory install is transactional and uninstall deactivates in place", () => {
  assert.match(wrapperHeader, /bool\s+uninstall_v8_native_container_factory\s*\(/);
  const install = findFunctionBody(wrapperSource, "install_v8_native_container_factory");
  const uninstall = findFunctionBody(wrapperSource, "uninstall_v8_native_container_factory");
  assert.match(install, /pending_factories/);
  assert.match(install, /clear_v8_native_container_factory_state\s*\(/);
  assert.ok(
    install.indexOf("container_factory_registry.Reset") > install.indexOf("Global()->DefineOwnProperty"),
    "state globals must be committed only after the global registry is defined",
  );
  assert.match(uninstall, /container_factory_active\s*=\s*false/);
  assert.doesNotMatch(uninstall, /Delete\s*\(/);
  assert.doesNotMatch(uninstall, /clear_v8_native_container_factory_state\s*\(/);
  assert.match(uninstall, /return false/);
  for (const evidence of [
    "nonConfigurableGlobalInstallRejected",
    "midInstallFailureLeavesNoState",
    "uninstallPreservesState",
  ]) assert.match(wrapperSource, new RegExp(evidence));
});

check("backend typed binding readiness propagates install and dispose failures", () => {
  assert.match(read(backendInterfacePath), /virtual\s+bool\s+install_typed_godot_bindings/);
  assert.match(read(backendInterfacePath), /virtual\s+bool\s+dispose_typed_godot_bindings/);
  assert.match(read(v8RuntimeHeaderPath), /bool\s+install_typed_godot_bindings[^;]+override/);
  assert.match(read(v8RuntimeHeaderPath), /bool\s+dispose_typed_godot_bindings[^;]+override/);
  assert.match(read(quickJsRuntimePath), /return\s+quickjs_typed_bindings_installed\s*\(/);
  assert.match(read(javaScriptCoreRuntimePath), /return\s+javascriptcore_typed_bindings_installed\s*\(/);
  const runtime = read(runtimePath);
  const install = findFunctionBody(runtime, "void GodotTSXRuntime::install_typed_bindings_if_initialized");
  assert.match(install, /if\s*\(\s*!runtime_backend\(\)\.install_typed_godot_bindings/);
  assert.match(install, /JSB_TYPED_GODOT_BINDINGS_INSTALL_FAILED/);
  assert.match(install, /initialized\s*=\s*false/);
  assert.match(install, /set_process\s*\(\s*false\s*\)/);
  assert.ok(install.indexOf("install_typed_godot_bindings") < install.indexOf("typed_bindings_installed = true"));
});

check("strict unwrap proves arena ownership before reading direct record state", () => {
  assert.match(
    wrapperHeader,
    /GodotTSXNativeVariantRecord\s*\*\s*require_v8_native_variant\s*\([\s\S]*v8::Isolate\s*\*\s*isolate[\s\S]*GodotTSXTypedBindingRegistry\s*\*\s*registry[\s\S]*v8::Local\s*<\s*v8::Object\s*>\s*object[\s\S]*Variant::Type\s+expected_type[\s\S]*\)/,
  );
  const body = findFunctionBody(
    wrapperSource,
    "GodotTSXNativeVariantRecord *require_v8_native_variant",
  );
  const brand = findFunctionBody(wrapperSource, "bool is_v8_native_variant_wrapper");
  assert.match(brand, /InternalFieldCount\(\)\s*==\s*2/);
  assert.match(brand, /GetInternalField\(1\).*IsExternal\(\)/);
  const fieldCount = body.indexOf("is_v8_native_variant_wrapper(object)");
  const recordPointer = body.indexOf("GetAlignedPointerFromInternalField(0)");
  const ownership = body.indexOf("owns_record(record)");
  const recordRegistry = body.indexOf("record->registry");
  const runtimeId = body.indexOf("record->runtime_id");
  const active = body.indexOf("record->active");
  const expectedType = body.indexOf("record->value.get_type");
  for (const [label, index] of Object.entries({ fieldCount, recordPointer, ownership, recordRegistry, runtimeId, active, expectedType })) {
    assert.notEqual(index, -1, `strict unwrap is missing ${label}`);
  }
  assert.ok(fieldCount < recordPointer, "field count must be checked before reading the record pointer");
  assert.ok(recordPointer < ownership, "the record pointer must be read before arena membership validation");
  assert.ok(ownership < recordRegistry, "arena membership must be proven before record fields are read");
  assert.ok(recordRegistry < runtimeId, "registry must be checked before runtime id");
  assert.ok(runtimeId < active, "runtime id must be checked before active state");
  assert.ok(active < expectedType, "active state must be checked before Variant type");
  assert.doesNotMatch(body, /GetAlignedPointerFromInternalField\s*\(\s*1\s*\)|backend_type_tag/);
  assert.doesNotMatch(body, /native_variants\(\)\.runtime_id\s*\(/, "trusted V8 wrappers must not lock the generic runtime-id accessor on every operation");
  assert.match(body, /native_variants\(\)\.owner_thread_runtime_id\s*\(\)/);
  for (const code of ["JSB_TYPE_MISMATCH", "JSB_RUNTIME_MISMATCH", "JSB_OBJECT_DISPOSED"]) {
    assert.match(body, new RegExp(code));
  }
  assert.match(wrapperHeader, /V8_NATIVE_VARIANT_ANY_TYPE\s*=\s*Variant::VARIANT_MAX/);
  assert.match(body, /expected_type\s*!=\s*V8_NATIVE_VARIANT_ANY_TYPE/);
  assert.doesNotMatch(body, /expected_type\s*!=\s*Variant::NIL/);
  const disposeBody = findFunctionBody(wrapperSource, "v8_native_variant_dispose_callback");
  assert.match(disposeBody, /V8_NATIVE_VARIANT_ANY_TYPE/);
});

check("lifetime installation failure recycles immediately and preserves a pending V8 exception", () => {
  const body = findLastFunctionBody(wrapperSource, "bool initialize_v8_native_variant_wrapper");
  const lifetimeField = body.indexOf("state->active_lifetime_marker.Get(isolate)");
  const injectedFailure = body.indexOf("force_lifetime_install_failure");
  const dispose = body.indexOf("dispose_v8_native_variant_wrapper", injectedFailure);
  const pendingException = body.indexOf("HasPendingException", injectedFailure);
  const stableError = body.indexOf("throw_v8_native_variant_error", pendingException);
  assert.notEqual(lifetimeField, -1);
  assert.notEqual(injectedFailure, -1);
  assert.notEqual(dispose, -1);
  assert.notEqual(pendingException, -1);
  assert.notEqual(stableError, -1);
  assert.ok(lifetimeField < injectedFailure, "the debug failure seam must run after weak watcher installation");
  assert.ok(injectedFailure < dispose, "failed lifetime installation must release the Variant payload");
  assert.ok(dispose < pendingException, "record disposal must precede exception selection");
  assert.ok(pendingException < stableError, "an existing V8 exception must be checked before throwing a stable code");
  const selfTest = findFunctionBody(
    wrapperSource,
    "Dictionary run_v8_native_variant_lifetime_self_test",
  );
  assert.match(
    selfTest,
    /run_lifetime_install_failure[\s\S]*explicitRecycledRecordCount[\s\S]*==\s*1[\s\S]*gcReleaseRequestCount[\s\S]*==\s*0[\s\S]*gcEnqueueCount[\s\S]*==\s*0[\s\S]*drainedRecordCount[\s\S]*==\s*0/,
  );
});

check("weak watcher allocation failure cancels an unpublished record without queue fallback", () => {
  const body = findLastFunctionBody(wrapperSource, "bool initialize_v8_native_variant_wrapper");
  const failure = body.slice(
    body.indexOf("if (lifetime == nullptr)"),
    body.indexOf("object->SetAlignedPointerInInternalField"),
  );
  assert.match(failure, /cancel_unpublished_record\s*\(\s*record\s*\)/);
  assert.doesNotMatch(failure, /enqueue_gc_release|dispose\s*\(/);
});

check("arena exposes ownership without dereferencing foreign pointers and counts release requests", () => {
  const arenaHeader = read(arenaHeaderPath);
  const arenaSource = read(arenaSourcePath);
  assert.match(arenaHeader, /bool\s+owns_record\s*\(\s*const GodotTSXNativeVariantRecord\s*\*\s*record\s*\)\s*const/);
  const ownsBody = findFunctionBody(arenaSource, "GodotTSXNativeVariantArena::owns_record");
  assert.match(ownsBody, /owns_record_locked\s*\(/);
  assert.doesNotMatch(ownsBody, /record->/);
  assert.match(arenaSource, /gc_release_request_count\.fetch_add\s*\(/);
  assert.match(arenaSource, /["']gcReleaseRequestCount["']/);
  assert.match(arenaSource, /["']outstandingBackingStoreCount["']/);
  assert.match(arenaSource, /["']recordReleaseCount["']/);
  assert.match(arenaHeader, /JSB_NATIVE_VARIANT_BACKING_STORE_PENDING/);
  assert.match(arenaHeader, /std::atomic\s*<\s*GodotTSXNativeVariantRecord\s*\*>\s+next_pending_gc_release/);
  assert.doesNotMatch(`${arenaHeader}\n${arenaSource}`, /pending_gc_releases/);
  assert.doesNotMatch(
    `${arenaHeader}\n${arenaSource}`,
    /GodotTSXNativeVariantGcRelease|GcReleaseToken|gcReleaseToken|acquire_gc_release/,
  );
});

check("typed bindings recognize direct wrappers without a V8 cell path", () => {
  const typedBindings = read(typedBindingsPath);
  assert.match(typedBindings, /#include\s+["']v8_native_variant_wrapper\.h["']/);
  const conversion = findLastFunctionBody(typedBindings, "v8_value_to_encoded_value(");
  const direct = conversion.indexOf("is_v8_native_variant_wrapper");
  assert.notEqual(direct, -1);
  assert.match(conversion, /require_v8_native_variant\s*\(/);
  assert.doesNotMatch(
    conversion,
    /V8OwnedVariantCell|v8_variant_cell_to_variant|VariantCellHandle|variant_cells\s*\(|release_queue/,
  );
  assert.doesNotMatch(
    typedBindings,
    /require_v8_native_variant\s*\([\s\S]{0,200}?Variant::NIL\s*\)/,
    "production conversions must use the explicit wildcard instead of Variant::NIL",
  );
});

check("runtime owns wrapper state until isolate disposal and drains arena afterwards", () => {
  const v8Runtime = read(v8RuntimePath);
  const runtime = read(runtimePath);
  assert.match(v8Runtime, /create_v8_native_variant_wrapper_state\s*\(/);
  const v8Dispose = findFunctionBody(v8Runtime, "void V8Runtime::dispose()");
  const stateDispose = v8Dispose.indexOf("dispose_v8_native_variant_wrapper_state");
  const isolateDispose = v8Dispose.indexOf("v8_isolate->Dispose()");
  assert.notEqual(stateDispose, -1);
  assert.notEqual(isolateDispose, -1);
  assert.ok(stateDispose < isolateDispose, "wrapper globals must reset before isolate disposal");

  const runtimeDispose = findFunctionBody(runtime, "void GodotTSXRuntime::dispose_runtime()");
  assert.match(runtimeDispose, /dispose_runtime_internal\(false\)/);
  const internalDispose = findFunctionBody(runtime, "void GodotTSXRuntime::dispose_runtime_internal");
  assert.match(internalDispose, /teardown_backend_session\s*\(/);
  assert.doesNotMatch(runtimeDispose, /runtime_backend\s*\(\)\.dispose\s*\(/);
});

check("factory lifecycle preserves immutable context identity across deactivate and reactivate", () => {
  assert.match(wrapperSource, /container_factory_active/);
  assert.match(wrapperSource, /factoryDeactivateReinstallIdentityStable/);
  assert.match(wrapperSource, /inactiveFactoryRejected/);
  assert.match(wrapperSource, /reactivatedFactoryUsable/);
  assert.match(wrapperSource, /oldInitializerBrandRemainsUsable/);
  const uninstall = findFunctionBody(wrapperSource, "uninstall_v8_native_container_factory");
  assert.doesNotMatch(uninstall, /Delete\s*\(/);
  assert.doesNotMatch(uninstall, /clear_v8_native_container_factory_state\s*\(/);
});

check("typed binding registration is an atomic bool transaction", () => {
  const header = read(typedBindingsHeaderPath);
  const source = read(typedBindingsPath);
  const runtime = read(v8RuntimePath);
  assert.match(header, /bool\s+register_typed_godot_bindings\s*\(/);
  const registration = findFunctionBody(source, "register_typed_godot_bindings");
  assert.doesNotMatch(registration, /\.Check\s*\(/);
  assert.match(registration, /teardown_v8_typed_object_arena\s*\(/);
  assert.match(source, /typedRegistrationFailureReturnsFalse/);
  assert.match(source, /typedRegistrationFailurePreservesStaleGlobal/);
  assert.match(source, /typedRegistrationFailureArenaZeroResidual/);
  assert.doesNotMatch(
    findFunctionBody(runtime, "V8Runtime::install_typed_godot_bindings"),
    /__godottsxTypedGodot/,
  );
});

check("backend session switching destroys every native backend before stores and registry", () => {
  const runtimeHeader = read(runtimeHeaderPath);
  const runtime = read(runtimePath);
  assert.match(runtimeHeader, /void\s+teardown_backend_session\s*\(\s*\)/);
  assert.match(runtimeHeader, /void\s+switch_backend_session\s*\(/);

  const registryIndex = runtimeHeader.indexOf("GodotTSXTypedBindingRegistry typed_binding_registry");
  for (const member of [
    "QuickJsRuntime quickjs",
    "V8Runtime v8_backend",
    "JavaScriptCoreRuntime javascriptcore_backend",
    "UnsupportedNativeRuntimeBackend nodejs_backend",
  ]) {
    const backendIndex = runtimeHeader.indexOf(member);
    assert.notEqual(backendIndex, -1, `missing backend member ${member}`);
    assert.ok(registryIndex < backendIndex, "registry must be declared before backend members so it is destroyed after them");
  }

  for (const signature of [
    "void GodotTSXRuntime::initialize_runtime",
    "Dictionary GodotTSXRuntime::load_bundle_manifest_internal",
    "void GodotTSXRuntime::prepare_typed_abi_dispatcher",
  ]) {
    const body = findFunctionBody(runtime, signature);
    assert.match(body, /switch_backend_session\s*\(/, `${signature} must switch through the session helper`);
    assert.doesNotMatch(body, /active_runtime_backend\s*=\s*select_runtime_backend_instance/);
  }

  const teardown = findFunctionBody(runtime, "void GodotTSXRuntime::teardown_backend_session()");
  for (const backend of ["quickjs", "v8_backend", "javascriptcore_backend", "nodejs_backend"]) {
    assert.match(teardown, new RegExp(`&${backend}`));
  }
  const typedDispose = teardown.indexOf("dispose_typed_bindings_if_installed");
  const callableClear = teardown.indexOf("clear_typed_signal_callable_cache_for_runtime");
  const backendDispose = teardown.indexOf("backend->dispose()");
  const cellTeardown = teardown.indexOf("variant_cells().teardown()");
  const nativeSafepoint = teardown.indexOf("native_variant_safepoint");
  const nativeTeardown = teardown.indexOf("teardown_native_variants");
  const handlesClear = teardown.indexOf("clear_object_handles");
  for (const [label, index] of Object.entries({
    typedDispose,
    callableClear,
    backendDispose,
    cellTeardown,
    nativeSafepoint,
    nativeTeardown,
    handlesClear,
  })) {
    assert.notEqual(index, -1, `backend teardown is missing ${label}`);
  }
  assert.ok(typedDispose < backendDispose && callableClear < backendDispose);
  assert.ok(backendDispose < cellTeardown && backendDispose < nativeSafepoint);
  assert.ok(nativeSafepoint < nativeTeardown && nativeTeardown < handlesClear);
  assert.match(teardown, /nativeVariantSafepointError/);
  assert.match(teardown, /nativeVariantTeardownError/);
  assert.match(teardown, /teardown\s*\[\s*["']ok["']\s*\]/);
});

check("wrapper source is compiled by native runtime variants", () => {
  assert.match(read(runtimeSourcesPath), /["']backends\/v8\/v8_native_variant_wrapper\.cpp["']/);
});

check("real debug V8 fixture covers lifetime, isolation, privacy, teardown, and stress", () => {
  const headless = read(headlessPath);
  for (const evidence of [
    "correctTypeUnwrap",
    "repeatDisposeRejected",
    "explicitDisposeRecyclesImmediately",
    "disposedWrapperTombstoneStable",
    "liveRecordPreservedDuringGc",
    "wrongObjectRejected",
    "wrongTypeRejected",
    "foreignRuntimeRejected",
    "lifetimeStateHidden",
    "anyTypeUnwrap",
    "stressWrapperCount",
    "stressZeroLeak",
    "activeGcWrapperCount",
    "activeGcZeroLeak",
    "activeGcDeleterExactlyOnce",
    "activePackedGcDirectRecycle",
    "activePackedGcArena",
    "lifetimeInstallFailureSingleRelease",
    "pendingExceptionPreserved",
    "v8_to_quickjs_switch",
    "quickjs_to_v8_switch",
    "v8_to_host_switch",
    "host_to_v8_switch",
    "failed_backend_to_v8_switch",
    "repeat_dispose_reinitialize",
    "teardown_request_plus_4",
    "teardown_enqueue_plus_4",
    "teardown_drained_plus_4",
    "awaitingGcReleaseCount",
    "reservedRecordCount",
    "isolate_teardown_rebind",
  ]) {
    assert.match(headless, new RegExp(evidence));
  }
  assert.match(headless, /100000/);
  assert.match(headless, /10000/);
  assert.match(headless, /requestedEngine["']?\s*:\s*["']v8["']/);
});

check("real V8 fixture proves active PackedByteArray GC uses direct recycle", () => {
  const selfTest = findFunctionBody(
    wrapperSource,
    "Dictionary run_v8_native_variant_lifetime_self_test",
  );
  assert.match(selfTest, /active_packed_gc_wrapper_target\s*=\s*10000/);
  assert.match(selfTest, /PackedByteArray\s+active_packed_gc_value/);
  assert.match(selfTest, /gcDirectRecycleCount/);
  assert.match(selfTest, /gcEnqueueCount/);
  assert.match(selfTest, /drainedRecordCount/);
  assert.match(selfTest, /outstandingBackingStoreCount/);
});

check("runner uses an isolated fresh project and treats initialization or cleanup failure as fatal", () => {
  const runner = read(runnerPath);
  assert.match(runner, /debug-v8/);
  assert.match(runner, /headless_v8_native_variant_lifetime_validation\.gd/);
  assert.match(runner, /\.generated-checks/);
  assert.match(runner, /createHash\s*\(\s*["']sha256["']\s*\)/);
  assert.match(runner, /sourceSha256/);
  assert.match(runner, /generatedSha256/);
  assert.match(runner, /canonicalSha256Before/);
  assert.match(runner, /canonicalSha256After/);
  for (const buildInput of ["SConstruct", "v8_backend.py", "output_paths.py", "runtime_sources.py"]) {
    assert.match(runner, new RegExp(buildInput.replace(".", "\\.")));
  }
  assert.doesNotMatch(runner, /mtimeMs\s*\+\s*1000/);
  assert.match(runner, /sourceDllStat\.mtimeMs\s*>=\s*newestNativeSourceMtimeMs/);
  assert.match(runner, /function\s+fileEvidence\s*\(/);
  for (const evidence of [
    "nativeBuildInputs",
    "headlessFixture",
    "runner",
    "godotExecutable",
    "validationCommand",
    "exitCode",
    "bytes",
    "sha256",
    "mtimeUtc",
  ]) {
    assert.match(runner, new RegExp(evidence));
  }
  assert.match(runner, /try\s*\{[\s\S]*mkdirSync[\s\S]*spawnSync[\s\S]*\}\s*finally\s*\{/);
  const cleanupBody = findFunctionBody(runner, "function removeGeneratedProject");
  assert.doesNotMatch(cleanupBody, /console\.warn|cleanup_deferred/);
  assert.match(cleanupBody, /fs\.rmSync\s*\(/);
  assert.doesNotMatch(runner, /backupDll|quickjs-backup|copyWithRetry\(sourceDll,\s*loadedDll\)/);
});

check("Task 2 runner setup is guarded and cleanup failure is fatal", () => {
  const runner = read(task2RunnerPath);
  assert.match(runner, /try\s*\{[\s\S]*mkdirSync[\s\S]*spawnSync/);
  const firstSetup = runner.indexOf("fs.mkdirSync(path.dirname(generatedLoadedDll)");
  const guardedSetup = runner.indexOf("try {");
  assert.ok(guardedSetup < firstSetup, "Task 2 generated project setup must start inside try/finally");
  const cleanupBody = findFunctionBody(runner, "function removeGeneratedProject");
  assert.doesNotMatch(cleanupBody, /console\.warn|cleanup_deferred/);
  assert.match(cleanupBody, /fs\.rmSync\s*\(/);
});

assert.equal(
  failures.length,
  0,
  `V8 native Variant weak lifetime regression is RED:\n- ${failures.join("\n- ")}`,
);

console.log("V8 native Variant weak lifetime and strict unwrap regression passed.");

function check(label, assertion) {
  try {
    assertion();
  } catch (error) {
    failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `missing file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function compact(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\s+/g, "");
}

function findFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`unclosed function body: ${signature}`);
}

function findLastFunctionBody(source, signature) {
  const start = source.lastIndexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`unclosed function body: ${signature}`);
}
