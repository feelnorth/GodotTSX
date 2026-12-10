#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\r/g, "");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const indexedData = require("./v8-indexed-callback-data-regression.cjs");
const arenaSource = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp").replace(/\r/g, "");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp").replace(/\r/g, "");
const classIdSource = read("native/godottsx_runtime/core/godottsx_typed_class_id.cpp");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const registrySource = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const nativeKernel = read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp");
const nativeCodec = read("native/godottsx_runtime/core/godottsx_native_method_codec.h");
const handlesHeader = read("native/godottsx_runtime/core/godottsx_typed_handles.h");
const handlesSource = read("native/godottsx_runtime/core/godottsx_typed_handles.cpp");
const typedGenerator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const ptrcallGenerator = read("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedTypedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const generatedPtrcall = read("native/godottsx_runtime/generated/godot_ptrcall_bindings.cpp");
const objectHostRunner = read("tests/run-engine-object-host-arena-validation.cjs");
const packageJson = JSON.parse(read("package.json"));
const failures = [];

check("standard gate executes the source checks and real Godot fixture", () => {
  const gate = packageJson.scripts?.["test:v8-single-validated-receiver"] || "";
  assert.match(gate, /build:native-runtime-windows-release-v8-test-probes/);
  assert.match(gate, /node tests\/v8-single-validated-receiver-regression\.cjs/);
  assert.match(gate, /npm run test:engine-object-host-arena/);
});

check("generated signal query names are validated only by signal visitors", () => {
  const propertyVisitors = Array.from(bindings.matchAll(
    /visit_v8_generated_typed_properties\(\s*class_id,\s*\[\]\(const GodotTSXGeneratedTypedPropertyInfo &info, void \*user_data\) \{([\s\S]*?)\r?\n\s*\},\r?\n\s*&registration_context\);/gu,
  ));
  const signalVisitors = Array.from(bindings.matchAll(
    /visit_v8_generated_typed_signals\(\s*class_id,\s*\[\]\(const GodotTSXGeneratedTypedSignalInfo &info, void \*user_data\) \{([\s\S]*?)\r?\n\s*\},\r?\n\s*&registration_context\);/gu,
  ));

  assert.equal(propertyVisitors.length, 3, "prototype, prototype-template and object-template property visitors must be present");
  assert.equal(signalVisitors.length, 3, "prototype, prototype-template and object-template signal visitors must be present");
  for (const visitor of propertyVisitors) {
    assert.doesNotMatch(visitor[1], /connected_js_name/u);
  }
  for (const visitor of signalVisitors) {
    assert.match(
      visitor[1],
      /info\.js_name\s*==\s*nullptr\s*\|\|\s*info\.connected_js_name\s*==\s*nullptr/u,
    );
    assert.match(visitor[1], /V8CallbackSlotRole::SIGNAL_QUERY/u);
  }
});

check("receiver tokens are snapshotted before reentrant conversion and resolved into one validated value", () => {
  assert.match(arenaHeader, /struct\s+V8TypedReceiverTokenSnapshot/);
  assert.match(arenaHeader, /struct\s+ValidatedV8TypedReceiver/);
  assert.match(bindings, /snapshot_v8_typed_object_receiver\s*\(/);
  assert.match(
    bindings,
    /decode_v8_typed_object_receiver\s*\([^)]*V8TypedReceiverTokenSnapshot[^)]*ValidatedV8TypedReceiver\s*&/s,
  );
  const decode = findFunctionBody(bindings, "decode_v8_typed_object_receiver(");
  assert.match(decode, /resolve_record_pointer\s*\(/);
  assert.doesNotMatch(decode, /validate_v8_typed_object|arena->validate|Object::cast_to|dynamic_cast/);
});

check("registry ABI carries validated receiver and positional Object arguments", () => {
  assert.match(registryHeader, /struct\s+GodotTSXValidatedObject/);
  assert.match(registryHeader, /struct\s+GodotTSXValidatedObjectCall/);
  for (const field of [
    /Object\s*\*\s*native_ptr/,
    /uint32_t\s+class_id/,
    /GodotTSXValidatedObject\s+receiver/,
    /GodotTSXValidatedObject\s+arguments\s*\[\s*GODOTTSX_TYPED_MAX_ARGS\s*\]/,
  ]) {
    assert.match(registryHeader, field);
  }
  for (const thunk of [
    "GodotTSXTypedMethodThunk",
    "GodotTSXTypedPropertyThunk",
    "GodotTSXTypedSignalThunk",
    "GodotTSXTypedUtilityThunk",
  ]) {
    const declaration = sliceDeclaration(registryHeader, `typedef GodotTSXTypedCallResult (*${thunk})`);
    assert.match(declaration, /const GodotTSXValidatedObjectCall\s*&/);
    assert.doesNotMatch(declaration, /uint64_t\s+object_handle/);
  }
  assert.match(registryHeader, /call_typed_method_v2_validated\s*\(/);
  assert.match(registryHeader, /enum class\s+GodotTSXTypedMethodCallKind/);
  for (const kind of ["INSTANCE", "SINGLETON", "STATIC"]) {
    assert.match(registryHeader, new RegExp(`GodotTSXTypedMethodCallKind[\\s\\S]*${kind}`));
  }
  assert.match(registryHeader, /call_singleton_typed_method_v2\s*\(/);
  assert.match(registryHeader, /call_singleton_typed_method_v2_validated\s*\(/);
  assert.match(registryHeader, /call_typed_property_get_validated\s*\(/);
  assert.match(registryHeader, /call_typed_property_set_validated\s*\(/);
  assert.match(registryHeader, /call_typed_signal_connect_validated\s*\(/);
  assert.match(registryHeader, /call_utility_function_v2_validated\s*\(/);
  assert.match(registryHeader, /call_builtin_method_v2_validated\s*\(/);
});

check("singleton receiver is a dedicated call kind and cannot weaken instance validation", () => {
  const instanceValidation = findFunctionBody(
    registrySource,
    "GodotTSXTypedBindingRegistry::validate_receiver(",
  );
  assert.match(instanceValidation, /GodotTSXTypedMethodCallKind::INSTANCE/);
  assert.match(instanceValidation, /godottsx_validated_engine_object/);

  const singletonValidation = findFunctionBody(
    registrySource,
    "GodotTSXTypedBindingRegistry::validate_singleton_receiver(",
  );
  assert.match(singletonValidation, /GodotTSXTypedMethodCallKind::SINGLETON/);
  assert.match(singletonValidation, /is_typed_class_compatible/);
  assert.match(singletonValidation, /native_ptr\s*==\s*nullptr/);
  assert.match(singletonValidation, /native_ptr_slot\s*==\s*nullptr/);
  assert.match(singletonValidation, /godottsx_validated_engine_object[^;]*==\s*nullptr/su);

  const dispatch = findFunctionBody(
    registrySource,
    "GodotTSXTypedBindingRegistry::call_typed_method_v2_validated_internal(",
  );
  assert.match(dispatch, /validated\.method_call_kind\s*!=\s*call_kind/);
  assert.match(dispatch, /switch\s*\(call_kind\)/);
  assert.match(
    dispatch,
    /call_kind\s*==\s*GodotTSXTypedMethodCallKind::INSTANCE[\s\S]*?try_call_methodbind_ptrcall_method/u,
    "singleton must bypass the ordinary instance MethodBind fast path",
  );
  assert.match(dispatch, /validate_singleton_receiver\s*\(/);

  const callback = findFunctionBody(bindings, "void v8_call_singleton_typed_method(");
  assert.match(callback, /method_call_kind\s*=\s*GodotTSXTypedMethodCallKind::SINGLETON/);
  assert.match(callback, /call_singleton_typed_method_v2_validated\s*\(/);
  assert.doesNotMatch(callback, /call_typed_method_v2_validated\s*\(/);
});

check("every non-destructive public callback has one validated receiver and no secondary validation", () => {
  const callbacks = [
    "void v8_typed_method_call(",
    "void v8_typed_property_get(",
    "void v8_typed_property_set(",
    "void v8_typed_signal_connect(",
    "void v8_typed_signal_is_connected(",
    "void dispatch_v8_legacy_method_plan(",
    "void v8_direct_typed_property_get(",
    "void v8_direct_typed_property_set(",
    "void v8_direct_typed_property_get_function(",
    "void v8_direct_typed_property_set_function(",
    "void v8_direct_typed_signal_connect(",
    "void v8_direct_typed_signal_is_connected(",
    "void v8_construct_typed_godot_object_from_namespace(",
    "void v8_call_singleton_typed_method(",
    "void v8_call_utility_function(",
    "void v8_call_builtin_typed_method_internal(",
  ];
  for (const signature of callbacks) {
    const body = findFunctionBody(bindings, signature);
    assert.match(body, /ValidatedV8TypedReceiver/, signature);
    assert.match(
      body,
      /decode_v8_typed_object_receiver\s*\(|resolve_v8_typed_call_objects\s*\(/,
      signature,
    );
    assert.doesNotMatch(
      body,
      /validate_v8_typed_object|arena->validate|ensure_v8_typed_object_handle|Object::cast_to|dynamic_cast/,
      signature,
    );
  }

  const resolveHelper = findFunctionBody(bindings, "bool resolve_v8_typed_call_objects(");
  assert.match(
    resolveHelper,
    /resolve_v8_typed_object_tokens\s*\(/,
    "call-frame resolver must delegate token resolution to the shared one-pass helper",
  );
  const tokenResolveHelper = findFunctionBody(bindings, "bool resolve_v8_typed_object_tokens(");
  assert.equal(
    countMatches(tokenResolveHelper, /decode_v8_typed_object_receiver\s*\(\s*receiver_token/g),
    1,
    "unified call object resolver must resolve the receiver exactly once",
  );

  for (const [signature, freshnessMarker, resolveMarker, nativeMarker] of [
    ["void dispatch_v8_legacy_method_plan(", "snapshot_v8_direct_method_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_method_to_native"],
    ["void v8_direct_typed_property_get(", "snapshot_v8_direct_property_dispatch", "decode_v8_typed_object_receiver", "direct_v8_typed_property_get_to_native"],
    ["void v8_direct_typed_property_set(", "snapshot_v8_direct_property_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_property_set_to_native"],
    ["void v8_direct_typed_property_get_function(", "snapshot_v8_direct_property_dispatch", "decode_v8_typed_object_receiver", "direct_v8_typed_property_get_to_native"],
    ["void v8_direct_typed_property_set_function(", "snapshot_v8_direct_property_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_property_set_to_native"],
    ["void v8_direct_typed_signal_connect(", "snapshot_v8_direct_signal_data", "resolve_v8_typed_call_objects", "direct_v8_typed_signal_frame_to_native"],
    ["void v8_direct_typed_signal_is_connected(", "snapshot_v8_direct_signal_query_data", "resolve_v8_typed_call_objects", "direct_v8_typed_signal_frame_to_native"],
    ["void v8_call_singleton_typed_method(", "decode_v8_registered_callback_data", "resolve_v8_typed_call_objects", "call_singleton_typed_method_v2_validated"],
    ["void v8_call_utility_function(", "decode_v8_registered_callback_data", "resolve_v8_typed_call_objects", "call_utility_function_v2_validated"],
    ["void v8_call_builtin_typed_method_internal(", "decode_v8_registered_callback_data", "resolve_v8_typed_call_objects", "call_builtin_method_v2_validated"],
  ]) {
    const body = findFunctionBody(bindings, signature);
    const freshness = body.lastIndexOf(freshnessMarker);
    const resolve = body.lastIndexOf(resolveMarker);
    const nativeCall = body.indexOf(nativeMarker, resolve);
    assert.ok(freshness >= 0 && resolve > freshness, `${signature} must finalize callback freshness before resolving native pointers`);
    assert.ok(nativeCall > resolve, `${signature} must dispatch native code after receiver/Object resolution`);
    assert.doesNotMatch(
      body.slice(resolve, nativeCall),
      /decode_v8_(?:registered_)?callback_data|snapshot_v8_direct_(?:method_dispatch|property_dispatch|signal_data)/,
      `${signature} must not read V8 callback data or rebuild dispatch after native pointer resolution`,
    );
  }
});

check("registered namespace Data is revalidated after conversion with the exact callback role", () => {
  const marker = "decode_v8_registered_callback_data(";
  for (const [signature, kind, role] of [
    ["void v8_call_singleton_typed_method(", "V8CallbackTokenKind::SINGLETON_METHOD", "V8CallbackSlotRole::SINGLETON_METHOD"],
    ["void v8_call_utility_function(", "V8CallbackTokenKind::UTILITY_FUNCTION", "V8CallbackSlotRole::UTILITY"],
    ["void v8_call_builtin_typed_method_internal(", "callback_kind", "callback_role"],
  ]) {
  const body = findFunctionBody(bindings, signature);
  const verify = source => {
    const conversion = source.indexOf("snapshot_v8_typed_call_array(");
    const freshness = source.lastIndexOf(marker);
    const resolve = source.indexOf("resolve_v8_typed_call_objects(");
    assert.ok(conversion >= 0 && freshness > conversion && resolve > freshness);
    assert.match(source.slice(freshness, resolve),
      new RegExp("decode_v8_registered_callback_data\\(\\s*args,\\s*" + kind + ",\\s*" + role + "\\) == nullptr", "u"));
    assert.doesNotMatch(source.slice(resolve), /decode_v8_(?:registered_)?callback_data\(/u);
  };
  verify(body);
  const at = body.lastIndexOf(marker);
  const missing = body.slice(0, at) + body.slice(at).replace(marker, "disabled_callback_data(");
  const wrongRole = body.slice(0, at) + body.slice(at).replace(role, "V8CallbackSlotRole::NONE");
  assert.throws(() => verify(missing), { code: "ERR_ASSERTION" });
  assert.throws(() => verify(wrongRole), { code: "ERR_ASSERTION" });
  }
});

check("reentrant argument conversion completes before any receiver or Object argument resolve", () => {
  for (const [signature, snapshotMarkers] of [
    ["void v8_typed_method_call(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_property_set(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_signal_connect(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_signal_is_connected(", ["snapshot_v8_typed_call_argument"]],
    ["void dispatch_v8_legacy_method_plan(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_direct_typed_property_set(", ["snapshot_v8_typed_property_argument"]],
    ["void v8_direct_typed_property_set_function(", ["snapshot_v8_typed_property_argument"]],
    ["void v8_direct_typed_signal_connect(", ["snapshot_v8_typed_signal_argument"]],
    ["void v8_direct_typed_signal_is_connected(", ["snapshot_v8_typed_signal_argument"]],
  ]) {
    const body = findFunctionBody(bindings, signature);
    const snapshot = firstIndexOf(body, snapshotMarkers);
    const resolve = body.indexOf("resolve_v8_typed_call_objects");
    assert.ok(snapshot >= 0, `${signature} must snapshot arguments`);
    assert.ok(resolve > snapshot, `${signature} must resolve only after argument snapshots`);
  }
});

check("direct dispatch is generated and the handcrafted benchmark switch is gone", () => {
  const method = findFunctionBody(bindings, "bool direct_v8_typed_method_to_native(");
  const propertyGet = findFunctionBody(bindings, "bool direct_v8_typed_property_get_to_native(");
  const propertySet = findFunctionBody(bindings, "bool direct_v8_typed_property_set_to_native(");
  for (const body of [method, propertyGet, propertySet]) {
    assert.match(body, /const ValidatedV8TypedReceiver\s*&/);
    assert.match(body, /const GodotTSXValidatedObjectCall\s*&/);
    assert.doesNotMatch(body, /switch\s*\(|JSB_METHOD_|JSB_PROPERTY_|Object::cast_to|dynamic_cast|validate_v8_typed_object/);
  }
  assert.match(generatedPtrcall, /"apply_central_impulse"/);
  assert.match(generatedPtrcall, /"get_position"/);
  assert.match(generatedPtrcall, /"set_position"/);
});

check("direct generated methods bind one target and bypass the cached registry adapter", () => {
  const methodData = arenaHeader.match(/struct V8DirectTypedMethodData \{[\s\S]*?\n\};/u);
  assert.ok(methodData, "V8DirectTypedMethodData missing");
  assert.match(methodData[0], /GodotTSXTypedMethodThunk\s+thunk\s*=\s*nullptr/);
  assert.match(methodData[0], /const GodotTSXBoundNativeMethodPlan\s*\*\s*native_plan\s*=\s*nullptr/);
  const dispatchData = arenaHeader.match(/struct V8DirectTypedMethodDispatchData \{[\s\S]*?\n\};/u);
  assert.ok(dispatchData, "V8DirectTypedMethodDispatchData missing");
  assert.match(dispatchData[0], /const V8DirectTypedMethodData\s*\*\s*method\s*=\s*nullptr/);
  assert.doesNotMatch(dispatchData[0], /std::vector|methods\s*\[/);
  assert.match(registryHeader, /resolve_typed_method_thunk\s*\(/);
  assert.match(registryHeader, /call_cached_typed_method_v2_validated\s*\(/);

  // 兼容入口仍须遵守原验证合同；普通 callback 不再经这个 forwarding adapter。
  const resolver = findFunctionBody(registrySource, "GodotTSXTypedBindingRegistry::resolve_typed_method_thunk(");
  assert.match(resolver, /methods\.getptr\s*\(/);
  assert.match(resolver, /entry->thunk/);
  assert.match(resolver, /entry->native_slot\s*\|\|\s*entry->thunk\s*==\s*nullptr/);
  const cachedCall = findFunctionBody(registrySource, "GodotTSXTypedBindingRegistry::call_cached_typed_method_v2_validated(");
  assert.match(cachedCall, /thunk\s*\(\s*handle_store\s*,\s*validated\s*,\s*frame\s*\)/u);
  assert.doesNotMatch(cachedCall, /methods\.getptr|try_call_methodbind_ptrcall_method|validate_receiver/);

  const arenaLookup = findFunctionBody(arenaSource, "V8TypedObjectArena::get_direct_method_data(");
  assert.match(arenaLookup, /registry->resolve_typed_method_thunk\s*\(/);
  assert.match(
    arenaLookup,
    /data->thunk\s*=\s*registry\s*==\s*nullptr\s*\|\|\s*native_spec\s*!=\s*nullptr\s*\?\s*nullptr\s*:\s*registry->resolve_typed_method_thunk/u,
  );
  assert.match(arenaLookup, /registry->resolve_native_method_plan\s*\(/);
  assert.match(arenaLookup, /data->native_plan\s*==\s*nullptr\s*\|\|\s*data->native_plan->spec\s*!=\s*native_spec\)\s*return nullptr/u);
  const methodVisitors = Array.from(bindings.matchAll(
    /visit_v8_generated_typed_methods\(\s*class_id,\s*\[\]\(const GodotTSXGeneratedTypedMethodInfo &info, void \*user_data\) \{([\s\S]*?)\r?\n\s*\},\r?\n\s*&registration_context\);/gu,
  ));
  assert.equal(methodVisitors.length, 3, "prototype, prototype-template and object-template method visitors must be present");
  for (const visitor of methodVisitors) {
    assert.match(
      visitor[1],
      /if\s*\(data\s*==\s*nullptr\s*\|\|\s*\(data->thunk\s*==\s*nullptr\s*&&\s*data->native_plan\s*==\s*nullptr\)\)\s*\{\s*context->ok\s*=\s*false;\s*return;/u,
      "each generated installer must fail closed unless its fixed thunk or resolved native plan exists",
    );
  }
  const addTarget = findFunctionBody(arenaSource, "V8TypedObjectArena::add_direct_method_candidate(");
  assert.match(addTarget, /if\s*\(dispatch->method\s*==\s*nullptr\)\s*\{\s*dispatch->method\s*=\s*method;/u);
  for (const field of ["declaring_class_id", "method_id", "thunk", "native_plan", "disposal_mode", "container_transaction"]) {
    assert.ok(addTarget.includes(`candidate->${field} == method->${field}`), `duplicate method must preserve ${field}`);
  }
  assert.equal(countMatches(addTarget, /dispatch->method\s*=\s*method\s*;/g), 1);

  const directCall = findFunctionBody(bindings, "bool direct_v8_typed_method_to_native(");
  assert.match(directCall, /method_data\.thunk\s*\(\s*receiver\.registry->method_plan_handle_store\s*\(\)\s*,\s*validated\s*,\s*typed_args\s*\)/u);
  assert.doesNotMatch(directCall, /call_cached_typed_method_v2_validated\s*\(|resolve_typed_method_thunk\s*\(/);
  for (const guard of [
    /method_data\.thunk\s*==\s*nullptr/,
    /receiver\.class_id\s*==\s*0/,
    /method_data\.declaring_class_id\s*==\s*0/,
    /validated\.method_call_kind\s*!=\s*GodotTSXTypedMethodCallKind::INSTANCE/,
    /validated\.registry\s*!=\s*receiver\.registry/,
    /!validated\.receiver\.resolved/,
    /validated\.receiver\.class_id\s*!=\s*receiver\.class_id/,
    /godottsx_validated_engine_object\(validated\.receiver\)\s*==\s*nullptr/,
  ]) assert.match(directCall, guard, "direct bound thunk must retain the removed adapter's local safety guards");
  assert.match(directCall, /has_output_descriptors\s*\(\)/);
  assert.match(directCall, /use_full_registry_dispatch\s*=\s*method_data\.container_transaction\s*\|\|/);
  assert.doesNotMatch(directCall, /typed_args\.size\s*\(\)\s*==\s*method_data\.argument_count/);
  assert.match(directCall, /call_typed_method_v2_validated\s*\(/);
  assert.match(directCall, /refresh_v8_typed_node_snapshots_after_native_call\s*\(/);
  const callback = findFunctionBody(bindings, "void dispatch_v8_legacy_method_plan(");
  assert.match(callback, /direct_v8_typed_method_to_native\s*\([\s\S]*?method_data/u);
  const entry = findFunctionBody(bindings, "_FORCE_INLINE_ void dispatch_v8_direct_typed_method_entry_impl(");
  assert.match(entry, /if\s*\(method_data\.native_plan\s*!=\s*nullptr\)\s*\{\s*dispatch_v8_native_method_plan\(args, receiver_token, dispatch_snapshot\);\s*return;/u);
  assert.match(
    callback,
    /bool\s+requires_original_args\s*=\s*false[\s\S]*?if\s*\(requires_original_args\)[\s\S]*?v8::Array::New/u,
  );
  assert.match(
    callback,
    /if\s*\(conversion_may_have_reentered\)\s*\{[\s\S]*?snapshot_v8_direct_method_dispatch/u,
  );
  for (const field of ["plan", "method", "class_id"]) {
    assert.ok(callback.includes(`revalidated_plan.${field} != dispatch_snapshot.${field}`));
  }
  assert.match(
    directCall,
    /if\s*\(\s*!requires_original_args\s*\)[\s\S]*?typed_return_to_v8_value\s*\(/u,
  );
});

check("native plans preserve one-pass receiver validation, callback freshness, Object roles and GC convergence", () => {
  const snapshotEntry = findFunctionBody(bindings, "bool snapshot_v8_direct_method_dispatch(");
  assert.match(snapshotEntry, /return snapshot_v8_direct_method_dispatch_impl\(isolate, data, out, false\);/u);
  const snapshot = findFunctionBody(bindings, "bool snapshot_v8_direct_method_dispatch_impl(");
  assert.match(snapshot, /InternalFieldCount\(\) < GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT/u);
  assert.match(snapshot, /decode_v8_typed_receiver_uint32\([\s\S]*?captured_epoch\)\) return false/u);
  for (const resolverName of ["resolve_trusted_callback_slot", "resolve_callback_slot"]) {
    assert.match(snapshot, new RegExp(resolverName + "\\(\\s*slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,\\s*V8CallbackSlotRole::METHOD, captured_epoch\\)", "u"));
  }
  assert.match(snapshot, /dispatch->method->thunk\s*==\s*nullptr\s*&&\s*dispatch->method->native_plan\s*==\s*nullptr/u);
  const nativeCall = findFunctionBody(bindings, "void dispatch_v8_native_method_plan(");
  assert.doesNotMatch(nativeCall, /GodotTSXTypedCallFrame\b|call_cached_typed_method|resolve_typed_method_thunk|Object::cast_to|dynamic_cast|ensure_v8_typed_object_handle/);
  assert.equal(countMatches(nativeCall, /decode_v8_typed_object_receiver\s*\(\s*receiver_token/g), 1);
  assert.match(nativeCall, /decode_v8_typed_object_receiver\(object_tokens\[index\], argument, V8TypedResolveRole::OBJECT_ARGUMENT\)/u);
  assert.match(nativeCall, /argument\.registry\s*!=\s*receiver\.registry/u);
  assert.match(nativeCall, /dispatch_snapshot\.class_id\s*!=\s*receiver\.class_id/u);
  for (const field of ["plan", "method", "class_id"]) {
    assert.ok(nativeCall.includes(`revalidated_plan.${field} != dispatch_snapshot.${field}`));
  }
  assertInOrder(nativeCall, [
    "snapshot_v8_native_call_argument(",
    "if (conversion_may_have_reentered)",
    "snapshot_v8_direct_method_dispatch(",
    "decode_v8_typed_object_receiver(receiver_token",
    "V8TypedResolveRole::OBJECT_ARGUMENT",
    "dispatch_snapshot.class_id != receiver.class_id",
    "!v8_direct_method_accepts_argument_count",
    "godottsx_invoke_native_method_plan(",
    "refresh_v8_typed_node_tokens_after_native_call(",
    "native_slot_return_to_v8(",
  ]);
  const invoke = findFunctionBody(nativeKernel, "bool godottsx_invoke_native_method_plan(");
  const validateNative = findFunctionBody(nativeKernel, "bool godottsx_validate_native_method_call(");
  const invokePrepared = findFunctionBody(nativeKernel, "bool godottsx_invoke_prepared_native_method(");
  assert.match(invoke, /if \(!godottsx_validate_native_method_call\(plan, validated, supplied_argument_count,\s*arguments\.size\(\), arguments\.data\(\) != nullptr, result\.error\)\) return false;/u);
  assertInOrder(invoke, ["godottsx_validate_native_method_call(", "return godottsx_invoke_prepared_native_method("]);
  for (const guard of [
    /plan\.engine_method\s*==\s*nullptr/,
    /validated\.registry\s*==\s*nullptr/,
    /!validated\.receiver\.resolved/,
    /validated\.method_call_kind\s*!=\s*GodotTSXTypedMethodCallKind::INSTANCE/,
    /godottsx_validated_engine_object\(validated\.receiver\)\s*==\s*nullptr/,
    /!validated\.registry->is_typed_class_compatible\(validated\.receiver\.class_id, spec->declaring_class_id\)/,
  ]) assert.match(validateNative, guard);
  assert.equal(countMatches(invokePrepared, /godottsx_call_engine_typed_raw_ptrcall\s*\(/g), 1);
  assert.doesNotMatch(invoke + validateNative + invokePrepared, /resolve_typed_method_thunk|call_cached_typed_method|ObjectDB|Object::cast_to|dynamic_cast/);
  const prepare = findFunctionBody(nativeKernel, "bool prepare_argument(");
  assert.match(prepare, /case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:\s*return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT>\(\s*type\.class_id, argument_index, validated, value\) != nullptr;/u);
  const prepareCodec = findFunctionBody(nativeCodec, "void *godottsx_prepare_native_argument(");
  assert.match(prepareCodec, /!object\.resolved\s*\|\|\s*!validated\.registry->is_typed_class_compatible\(object\.class_id, class_id\)/u);
  assert.match(prepareCodec, /godottsx_validated_engine_object\(object\)[\s\S]*?engine_object\s*==\s*nullptr\)\s*return nullptr/u);
  const nativeReturn = findFunctionBody(bindings, "v8::Local<v8::Value> native_slot_return_to_v8(");
  assert.match(nativeReturn, /materialize_v8_engine_object\s*\([\s\S]*?result\.engine_object\(\)/u);
  const initializeReturn = findFunctionBody(nativeKernel, "bool GodotTSXNativeCallResult::initialize(");
  const releaseReturn = findFunctionBody(nativeKernel, "GodotTSXNativeCallResult::~GodotTSXNativeCallResult(");
  assert.match(initializeReturn, /if \(signature\.return_ownership == GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER\)\s*\{\s*return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT,\s*GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER>\(\*this\);\s*\}\s*return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT,\s*GodotTSXNativeReturnOwnership::BORROWED_OBJECT>\(\*this\);/u);
  const initializeCodec = findFunctionBody(nativeCodec, "bool godottsx_initialize_native_result(");
  assert.match(initializeCodec, /result\.owns_ptrcall_ref\s*=\s*Ownership\s*==\s*GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER/u);
  assert.match(releaseReturn, /if\s*\(owns_ptrcall_ref\)\s*\{[\s\S]*?gdextension_interface::ref_set_object\(&object_value, nullptr\)/u);
  assert.equal(countMatches(releaseReturn, /ref_set_object\s*\(/g), 1, "returned Ref slot must release exactly its transferred reference; borrowed Object must not release");
});

check("generated typed thunks use validated static pointers with no release RTTI or handle re-resolve", () => {
  assert.doesNotMatch(generatedTyped, /Object::cast_to|dynamic_cast/);
  assert.doesNotMatch(generatedTyped, /store\.resolve\s*\(\s*object_handle/);
  assert.doesNotMatch(generatedPtrcall, /store\.resolve_object\s*\(/);
  assert.match(generatedTyped, /const GodotTSXValidatedObjectCall\s*&\s*validated/);
  assert.match(
    generatedTyped,
    /validated\.receiver\.native_ptr|godottsx_require_validated_native_ptr\(validated\.receiver\)/u,
    "生成 thunk 必须从已验证 receiver 读取 native 指针，不得重新按 handle 查询",
  );
  assert.match(generatedTyped, /validated\.arguments\s*\[/);
  assert.doesNotMatch(typedGenerator, /Object::cast_to/);
  assert.match(typedGenerator, /GodotTSXValidatedObjectCall/);
  assert.match(ptrcallGenerator, /validated/);
  assert.match(generatedPtrcall, /validated\.arguments\s*\[/);
  assert.doesNotMatch(classIdSource, /Object::cast_to|dynamic_cast/);
  const allocation = findFunctionBody(
    arenaSource,
    "V8TypedObjectRecord *V8TypedObjectArena::allocate_in_valid_context(",
  );
  assert.match(allocation, /is_typed_object_compatible\s*\(/);
  assert.match(allocation, /static_cast<RefCounted\s*\*>\s*\(/);
  const allocationRollback = findFunctionBody(
    arenaSource,
    "bool V8TypedObjectArena::rollback_failed_allocation_on_owner_thread(",
  );
  assert.match(allocationRollback, /record->direct_ref_retained/);
  assert.match(allocationRollback, /release_retained_refcounted_through_host\s*\(/);
  assert.doesNotMatch(
    allocationRollback,
    /is_typed_object_compatible|static_cast<RefCounted\s*\*>|Object::cast_to|dynamic_cast/,
  );
});

check("generated Object handles capture native ownership once and release without ObjectDB or RTTI", () => {
  const bindObject = findFunctionBody(
    handlesSource,
    "uint64_t GodotTSXTypedHandleStore::bind_object(",
  );
  const retainRef = findFunctionBody(
    handlesSource,
    "void GodotTSXTypedHandleStore::retain_ref_counted_object(",
  );
  const releaseRef = findFunctionBody(
    handlesSource,
    "bool GodotTSXTypedHandleStore::release_ref_counted_object(",
  );
  const finalization = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::finalize_record_release_on_owner_thread(",
  );
  const deferredFinalization = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::retire_validated_deferred_record_on_owner_thread(",
  );

  assert.match(handlesHeader, /RefCounted\s*\*\s*retained_ref_counted\s*=\s*nullptr/u);
  assert.match(handlesHeader, /release_validated\s*\([^;]*Object\s*\*[^;]*bool\s+native_destroyed/su);
  for (const [label, body] of [
    ["bind_object", bindObject],
    ["retain_ref_counted_object", retainRef],
    ["release_ref_counted_object", releaseRef],
  ]) {
    assert.doesNotMatch(
      body,
      /ObjectDB::get_instance|Object::cast_to|dynamic_cast/u,
      `${label} must consume generated class metadata and the captured native pointer`,
    );
  }
  assert.match(registryHeader, /release_validated_object\s*\(/u);
  assert.match(registrySource, /handle_store\.release_validated\s*\(/u);
  assert.match(finalization, /release_validated_object\s*\([^;]*native_was_destroyed/su);
  assert.doesNotMatch(finalization, /registry->release_object\s*\(/u);
  assert.match(deferredFinalization, /release_validated_object\s*\(/u);
  assert.doesNotMatch(deferredFinalization, /registry->release_object\s*\(/u);
});

check("generated destructive lifecycle metadata keeps queue_free on its disposal ticket path", () => {
  assert.match(registryHeader, /enum class\s+GodotTSXTypedDisposalMode/);
  for (const mode of ["NONE", "IMMEDIATE_FREE", "DEFERRED_QUEUE_FREE"]) {
    assert.match(registryHeader, new RegExp(`GodotTSXTypedDisposalMode[\\s\\S]*${mode}`));
  }
  assert.match(registryHeader, /typed_method_disposal_mode\s*\(/);
  assert.match(registryHeader, /call_typed_destructive_method_validated\s*\(/);
  assert.match(arenaHeader, /commit_validated_deferred_disposal\s*\(/);
  assert.match(typedGenerator, /DEFERRED_QUEUE_FREE/);
  assert.match(typedGenerator, /direct_destructive_thunk/);
  assert.match(typedGenerator, /supportsGeneratedDirectDestructiveMethod\s*\(/);
  assert.match(
    generatedTypedHeader,
    /GodotTSXTypedDirectObjectMethodThunk\s+direct_destructive_thunk\s*=\s*nullptr/,
  );
  const destructiveThunk = findFunctionBody(
    generatedTyped,
    "bool jsb_typed_direct_destructive_call_Node_queue_free(",
  );
  assert.match(destructiveThunk, /GodotTSXValidatedObjectCall/);
  assert.match(
    destructiveThunk,
    /(?:require_validated_receiver_native_ptr\(validated\)|godottsx_require_validated_native_ptr\(validated\.receiver\)|validated\.receiver\.native_ptr)/u,
  );
  assert.match(destructiveThunk, /target->queue_free\(\)/);
  assert.match(generatedTyped, /"queue_free"[^\n]*DEFERRED_QUEUE_FREE/);
  assert.match(
    generatedTyped,
    /"queue_free"[^\n]*jsb_typed_direct_destructive_call_Node_queue_free[^\n]*DEFERRED_QUEUE_FREE/u,
  );
  assert.match(generatedTypedHeader, /GodotTSXTypedDisposalMode/);
  const directCallback = findFunctionBody(bindings, "void dispatch_v8_legacy_method_plan(");
  assert.match(directCallback, /dispatch_v8_generated_destructive_method\s*\(/);
  assert.doesNotMatch(directCallback, /switch\s*\(/);
  const destructiveDispatch = findFunctionBody(bindings, "bool dispatch_v8_generated_destructive_method(");
  assert.match(destructiveDispatch, /prepare_disposal_ticket\s*\(/);
  assert.match(destructiveDispatch, /direct_destructive_thunk\s*\(validated\)/);
  assert.match(destructiveDispatch, /commit_validated_deferred_disposal\s*\(/);
  assert.match(destructiveDispatch, /clear_v8_typed_object_token\s*\(/);
  assert.doesNotMatch(destructiveDispatch, /Object::cast_to|dynamic_cast|ObjectDB|memdelete/);
  const dedicatedDestructiveCallback = findFunctionBody(
    bindings,
    "void v8_direct_typed_destructive_method_call(",
  );
  assert.match(
    dedicatedDestructiveCallback,
    /method_data\.direct_destructive_thunk[\s\S]*?method_data\.disposal_mode/,
  );
  assert.doesNotMatch(
    dedicatedDestructiveCallback,
    /resolve_typed_method_thunk|call_cached_typed_method|call_typed_destructive_method_validated|GodotTSXTypedCallFrame/,
  );
  const immediateFree = findFunctionBody(bindings, "void v8_free_direct_typed_godot_object(");
  assert.match(immediateFree, /snapshot_v8_typed_object_receiver\s*\(/);
  assert.match(
    immediateFree,
    /dispose_validated_receiver\s*\(\s*receiver_token\.candidate,\s*receiver_token\.runtime_epoch,[\s\S]*?receiver_token\.generation/,
  );
  assert.match(immediateFree, /V8ImmediateDisposalResult::COMMITTED/);
  assert.match(immediateFree, /tombstone_v8_typed_object_token\s*\(/);
  assert.doesNotMatch(immediateFree, /Object::cast_to|dynamic_cast/);
  const immediateDispose = findFunctionBody(
    require("./helpers/v8-native-callback-data-source.cjs").profile(arenaSource, false).source,
    "V8ImmediateDisposalResult V8TypedObjectArena::dispose_validated_receiver(",
  );
  assert.match(immediateDispose, /owns_record\s*\(record\)/);
  assert.match(immediateDispose, /record->opaque\.runtime_id != captured_runtime_id/);
  assert.match(immediateDispose, /record->opaque\.generation != captured_generation/);
  assert.match(immediateDispose, /V8TypedObjectOwnership::REF_COUNTED_OBJECT/);
  assert.match(
    immediateDispose,
    /explicitly_destroy_validated_raw_engine_record_on_owner_thread\s*\(/,
    "Object.free must use the ownership-independent explicit raw Engine Object transaction",
  );
  assert.doesNotMatch(immediateDispose, /query_and_apply_js_owned_node_state|record->node_attached/);
  const directNativeRelease = findFunctionBody(
    arenaSource,
    "bool V8TypedObjectArena::release_validated_direct_native_record_on_owner_thread(",
  );
  const rawNativeRelease = findFunctionBody(
    arenaSource,
    "bool V8TypedObjectArena::release_validated_raw_engine_record_on_owner_thread(",
  );
  const rawNativeDestroy = findFunctionBody(
    arenaSource,
    "bool V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread(",
  );
  assert.match(
    directNativeRelease,
    /return release_validated_raw_engine_record_on_owner_thread\s*\(record, recycle\)/,
    "direct native release must share the validated raw Engine Object transaction",
  );
  assert.ok(
    rawNativeDestroy.indexOf("begin_signal_disconnect_transaction_for_record") <
      rawNativeDestroy.indexOf("tombstone_host_binding_before_release(record)"),
    "immediate free must close signal connections before tombstoning the Object Host binding",
  );
  assert.ok(
    rawNativeDestroy.indexOf("tombstone_host_binding_before_release(record)") <
      rawNativeDestroy.indexOf("engine_object_host->destroy"),
    "immediate free must tombstone the Runtime record before Object Host native destruction",
  );
  assert.match(
    rawNativeDestroy,
    /engine_object_host->destroy\([\s\S]*?direct_native_release_confirmed\.load[\s\S]*?detach_engine_object_host_binding\(record,\s*&identity_revoked\)/,
    "destroy confirmation must be observed before detaching the host binding",
  );
  const deferredRetire = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::retire_validated_deferred_record_on_owner_thread(",
  );
  assert.doesNotMatch(deferredRetire, /Object::cast_to|dynamic_cast|ObjectDB|memdelete/);
});

check("generated inheritance registration guards declaring class and bind-time dynamic class", () => {
  assert.match(registryHeader, /register_typed_class\s*\(/);
  assert.match(registryHeader, /is_typed_class_compatible\s*\(/);
  assert.match(registryHeader, /is_typed_object_compatible\s*\(/);
  assert.match(registrySource, /declaring_class_id/);
  const objectCompatibility = findFunctionBody(
    registrySource,
    "bool GodotTSXTypedBindingRegistry::is_typed_object_compatible(",
  );
  assert.match(
    objectCompatibility,
    /#if\s+defined\(DEBUG_ENABLED\)\s*\|\|\s*GODOTTSX_ENABLE_TEST_PROBES[\s\S]*object->is_class\s*\(/,
  );
  assert.match(objectCompatibility, /is_typed_class_compatible\s*\(/);
  assert.match(generatedTyped, /registry\.register_typed_class\s*\(/);
  assert.match(generatedTyped, /validated\.registry->is_typed_object_compatible\s*\(/);
  assert.match(typedGenerator, /is_typed_object_compatible/);
});

check("receiver and Object arguments use stable-record resolver roles", () => {
  for (const counter of [
    "receiverResolveCount",
    "secondaryReceiverValidateCount",
    "objectArgumentResolveCount",
  ]) {
    assert.match(arenaSource, new RegExp(counter));
  }
  const resolver = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::resolve_record_pointer_fields(",
  );
  for (const role of ["RECEIVER", "OBJECT_ARGUMENT", "SECONDARY_RECEIVER_VALIDATE"]) {
    assert.match(resolver, new RegExp(`V8TypedResolveRole::${role}`));
  }
  const tokenResolver = findFunctionBody(bindings, "bool resolve_v8_typed_object_tokens(");
  assert.match(tokenResolver, /decode_v8_typed_object_receiver\(receiver_token, out_receiver\)/);
  assert.match(tokenResolver, /V8TypedResolveRole::OBJECT_ARGUMENT/);
  assert.match(tokenResolver, /object_argument\.registry != out_receiver\.registry/);
  assert.match(objectHostRunner, /const releaseArtifact = windowsV8RuntimeArtifactDefinition\(root, \{ bindingProfile \}\);/);
  assert.match(objectHostRunner, /artifactLabel:\s*releaseArtifact\.artifactLabel,\s*requireProvenance:\s*true,\s*expectedBuild:\s*releaseArtifact\.build/);
});

check("generic and direct signal queries use validated Runtime records", () => {
  const genericQuery = findFunctionBody(bindings, "void v8_typed_signal_is_connected(");
  const directQuery = findFunctionBody(bindings, "void v8_direct_typed_signal_is_connected(");
  for (const query of [genericQuery, directQuery]) {
    assert.match(query, /snapshot_v8_typed_object_receiver|decode_v8_typed_object_receiver/);
    assert.match(query, /call_typed_signal_is_connected_validated|direct_v8_typed_signal_frame_to_native/);
    assert.doesNotMatch(query, /ObjectDB::get_instance|Object::cast_to|dynamic_cast/);
  }
});

check("disposed typed argument storage fails closed before generic descriptor conversion", () => {
  assert.match(bindings, /enum\s+class\s+V8TypedObjectArgumentKind/);
  for (const state of [
    "NON_TYPED_OBJECT",
    "LIVE_TYPED_OBJECT",
    "DISPOSED_TYPED_OBJECT",
  ]) {
    assert.match(bindings, new RegExp(state));
  }
  const snapshot = findFunctionBody(bindings, "bool snapshot_v8_typed_call_argument(");
  const classify = snapshot.indexOf("classify_v8_typed_object_argument");
  const disposed = snapshot.indexOf("DISPOSED_TYPED_OBJECT");
  const fallback = snapshot.indexOf("v8_value_to_typed_descriptor");
  assert.ok(classify >= 0, "typed argument storage must be classified explicitly");
  assert.ok(disposed > classify, "disposed typed storage must have a dedicated branch");
  assert.ok(fallback > disposed, "generic descriptor conversion must run only after disposed storage rejection");
  assert.match(snapshot, /JSB_OBJECT_DISPOSED/);
});

if (failures.length > 0) {
  console.error(`V8 single validated receiver regression failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("V8 single validated receiver regression passed.");

function check(name, fn) {
  try {
    fn();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
}

function findFunctionBody(source, signature) {
  let start = source.indexOf(signature);
  while (start !== -1) {
    const brace = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    if (brace !== -1 && (semicolon === -1 || brace < semicolon)) {
      let depth = 0;
      for (let index = brace; index < source.length; index += 1) {
        if (source[index] === "{") depth += 1;
        if (source[index] === "}") {
          depth -= 1;
          if (depth === 0) return source.slice(start, index + 1);
        }
      }
      assert.fail(`Unterminated function: ${signature}`);
    }
    start = source.indexOf(signature, start + signature.length);
  }
  assert.fail(`Missing function: ${signature}`);
}

function sliceDeclaration(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `Missing declaration: ${signature}`);
  const end = source.indexOf(";", start);
  assert.notEqual(end, -1, `Unterminated declaration: ${signature}`);
  return source.slice(start, end + 1);
}

function firstIndexOf(source, needles) {
  let first = -1;
  for (const needle of needles) {
    const index = source.indexOf(needle);
    if (index >= 0 && (first < 0 || index < first)) first = index;
  }
  return first;
}

function countMatches(source, pattern) {
  return Array.from(source.matchAll(pattern)).length;
}

function assertInOrder(source, markers) {
  let cursor = -1;
  for (const marker of markers) {
    cursor = source.indexOf(marker, cursor + 1);
    assert.ok(cursor >= 0, `Missing or reordered safety step: ${marker}`);
  }
}
