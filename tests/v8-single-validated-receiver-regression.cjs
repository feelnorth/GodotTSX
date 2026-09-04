#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const arenaHeader = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const arenaSource = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const classIdSource = read("native/jsbradge_runtime/core/jsbradge_typed_class_id.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registrySource = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const handlesHeader = read("native/jsbradge_runtime/core/jsbradge_typed_handles.h");
const handlesSource = read("native/jsbradge_runtime/core/jsbradge_typed_handles.cpp");
const typedGenerator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const ptrcallGenerator = read("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedTypedHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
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
    /visit_v8_generated_typed_properties\(\s*class_id,\s*\[\]\(const JsBradgeGeneratedTypedPropertyInfo &info, void \*user_data\) \{([\s\S]*?)\r?\n\s*\},\r?\n\s*&registration_context\);/gu,
  ));
  const signalVisitors = Array.from(bindings.matchAll(
    /visit_v8_generated_typed_signals\(\s*class_id,\s*\[\]\(const JsBradgeGeneratedTypedSignalInfo &info, void \*user_data\) \{([\s\S]*?)\r?\n\s*\},\r?\n\s*&registration_context\);/gu,
  ));

  assert.equal(propertyVisitors.length, 2, "prototype and object-template property visitors must be present");
  assert.equal(signalVisitors.length, 2, "prototype and object-template signal visitors must be present");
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
  assert.match(registryHeader, /struct\s+JsBradgeValidatedObject/);
  assert.match(registryHeader, /struct\s+JsBradgeValidatedObjectCall/);
  for (const field of [
    /Object\s*\*\s*native_ptr/,
    /uint32_t\s+class_id/,
    /JsBradgeValidatedObject\s+receiver/,
    /JsBradgeValidatedObject\s+arguments\s*\[\s*JSBRADGE_TYPED_MAX_ARGS\s*\]/,
  ]) {
    assert.match(registryHeader, field);
  }
  for (const thunk of [
    "JsBradgeTypedMethodThunk",
    "JsBradgeTypedPropertyThunk",
    "JsBradgeTypedSignalThunk",
    "JsBradgeTypedUtilityThunk",
  ]) {
    const declaration = sliceDeclaration(registryHeader, `typedef JsBradgeTypedCallResult (*${thunk})`);
    assert.match(declaration, /const JsBradgeValidatedObjectCall\s*&/);
    assert.doesNotMatch(declaration, /uint64_t\s+object_handle/);
  }
  assert.match(registryHeader, /call_typed_method_v2_validated\s*\(/);
  assert.match(registryHeader, /enum class\s+JsBradgeTypedMethodCallKind/);
  for (const kind of ["INSTANCE", "SINGLETON", "STATIC"]) {
    assert.match(registryHeader, new RegExp(`JsBradgeTypedMethodCallKind[\\s\\S]*${kind}`));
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
    "JsBradgeTypedBindingRegistry::validate_receiver(",
  );
  assert.match(instanceValidation, /JsBradgeTypedMethodCallKind::INSTANCE/);
  assert.match(instanceValidation, /jsbradge_validated_engine_object/);

  const singletonValidation = findFunctionBody(
    registrySource,
    "JsBradgeTypedBindingRegistry::validate_singleton_receiver(",
  );
  assert.match(singletonValidation, /JsBradgeTypedMethodCallKind::SINGLETON/);
  assert.match(singletonValidation, /is_typed_class_compatible/);
  assert.match(singletonValidation, /native_ptr\s*==\s*nullptr/);
  assert.match(singletonValidation, /native_ptr_slot\s*==\s*nullptr/);
  assert.match(singletonValidation, /jsbradge_validated_engine_object[^;]*==\s*nullptr/su);

  const dispatch = findFunctionBody(
    registrySource,
    "JsBradgeTypedBindingRegistry::call_typed_method_v2_validated_internal(",
  );
  assert.match(dispatch, /validated\.method_call_kind\s*!=\s*call_kind/);
  assert.match(dispatch, /switch\s*\(call_kind\)/);
  assert.match(
    dispatch,
    /call_kind\s*==\s*JsBradgeTypedMethodCallKind::INSTANCE[\s\S]*?try_call_methodbind_ptrcall_method/u,
    "singleton must bypass the ordinary instance MethodBind fast path",
  );
  assert.match(dispatch, /validate_singleton_receiver\s*\(/);

  const callback = findFunctionBody(bindings, "void v8_call_singleton_typed_method(");
  assert.match(callback, /method_call_kind\s*=\s*JsBradgeTypedMethodCallKind::SINGLETON/);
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
    "void v8_direct_typed_method_call(",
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
    ["void v8_direct_typed_method_call(", "snapshot_v8_direct_method_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_method_to_native"],
    ["void v8_direct_typed_property_get(", "snapshot_v8_direct_property_dispatch", "decode_v8_typed_object_receiver", "direct_v8_typed_property_get_to_native"],
    ["void v8_direct_typed_property_set(", "snapshot_v8_direct_property_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_property_set_to_native"],
    ["void v8_direct_typed_property_get_function(", "snapshot_v8_direct_property_dispatch", "decode_v8_typed_object_receiver", "direct_v8_typed_property_get_to_native"],
    ["void v8_direct_typed_property_set_function(", "snapshot_v8_direct_property_dispatch", "resolve_v8_typed_call_objects", "direct_v8_typed_property_set_to_native"],
    ["void v8_direct_typed_signal_connect(", "snapshot_v8_direct_signal_data", "resolve_v8_typed_call_objects", "direct_v8_typed_signal_to_native"],
    ["void v8_direct_typed_signal_is_connected(", "snapshot_v8_direct_signal_query_data", "resolve_v8_typed_call_objects", "direct_v8_typed_signal_query_to_native"],
    ["void v8_call_singleton_typed_method(", "decode_v8_callback_data", "resolve_v8_typed_call_objects", "call_singleton_typed_method_v2_validated"],
    ["void v8_call_utility_function(", "decode_v8_callback_data", "resolve_v8_typed_call_objects", "call_utility_function_v2_validated"],
    ["void v8_call_builtin_typed_method_internal(", "decode_v8_callback_data", "resolve_v8_typed_call_objects", "call_builtin_method_v2_validated"],
  ]) {
    const body = findFunctionBody(bindings, signature);
    const freshness = body.lastIndexOf(freshnessMarker);
    const resolve = body.lastIndexOf(resolveMarker);
    const nativeCall = body.indexOf(nativeMarker, resolve);
    assert.ok(freshness >= 0 && resolve > freshness, `${signature} must finalize callback freshness before resolving native pointers`);
    assert.ok(nativeCall > resolve, `${signature} must dispatch native code after receiver/Object resolution`);
    assert.doesNotMatch(
      body.slice(resolve, nativeCall),
      /decode_v8_callback_data|snapshot_v8_direct_(?:method_dispatch|property_dispatch|signal_data)/,
      `${signature} must not read V8 callback data or rebuild dispatch after native pointer resolution`,
    );
  }
});

check("reentrant argument conversion completes before any receiver or Object argument resolve", () => {
  for (const [signature, snapshotMarkers] of [
    ["void v8_typed_method_call(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_property_set(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_signal_connect(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_typed_signal_is_connected(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_direct_typed_method_call(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_direct_typed_property_set(", ["snapshot_v8_typed_property_argument"]],
    ["void v8_direct_typed_property_set_function(", ["snapshot_v8_typed_property_argument"]],
    ["void v8_direct_typed_signal_connect(", ["snapshot_v8_typed_call_argument"]],
    ["void v8_direct_typed_signal_is_connected(", ["snapshot_v8_typed_call_argument"]],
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
    assert.match(body, /const JsBradgeValidatedObjectCall\s*&/);
    assert.doesNotMatch(body, /switch\s*\(|JSB_METHOD_|JSB_PROPERTY_|Object::cast_to|dynamic_cast|validate_v8_typed_object/);
  }
  assert.match(generatedPtrcall, /"apply_central_impulse"/);
  assert.match(generatedPtrcall, /"get_position"/);
  assert.match(generatedPtrcall, /"set_position"/);
});

check("direct generated methods cache their thunk and bypass per-call registry lookup", () => {
  const methodData = arenaHeader.match(/struct V8DirectTypedMethodData \{[\s\S]*?\n\};/u);
  assert.ok(methodData, "V8DirectTypedMethodData missing");
  assert.match(methodData[0], /JsBradgeTypedMethodThunk\s+thunk\s*=\s*nullptr/);
  assert.match(registryHeader, /resolve_typed_method_thunk\s*\(/);
  assert.match(registryHeader, /call_cached_typed_method_v2_validated\s*\(/);

  const resolver = findFunctionBody(registrySource, "JsBradgeTypedBindingRegistry::resolve_typed_method_thunk(");
  assert.match(resolver, /methods\.getptr\s*\(/);
  assert.match(resolver, /entry->thunk/);
  const cachedCall = findFunctionBody(registrySource, "JsBradgeTypedBindingRegistry::call_cached_typed_method_v2_validated(");
  assert.match(cachedCall, /thunk\s*\(\s*handle_store\s*,\s*validated\s*,\s*frame\s*\)/u);
  assert.doesNotMatch(cachedCall, /methods\.getptr|try_call_methodbind_ptrcall_method|validate_receiver/);

  const arenaLookup = findFunctionBody(arenaSource, "V8TypedObjectArena::get_direct_method_data(");
  assert.match(arenaLookup, /registry->resolve_typed_method_thunk\s*\(/);
  assert.equal(
    Array.from(bindings.matchAll(/data == nullptr \|\| data->thunk == nullptr/g)).length,
    2,
    "Prototype-backed and ObjectTemplate-backed generated method installers must fail closed on a missing thunk.",
  );
  const directCall = findFunctionBody(bindings, "bool direct_v8_typed_method_to_native(");
  assert.match(directCall, /method_data\.thunk/);
  assert.match(directCall, /call_cached_typed_method_v2_validated\s*\(/);
  assert.match(directCall, /has_output_descriptors\s*\(\)/);
  assert.doesNotMatch(directCall, /typed_args\.size\s*\(\)\s*==\s*method_data\.argument_count/);
  assert.match(directCall, /call_typed_method_v2_validated\s*\(/);
  const callback = findFunctionBody(bindings, "void v8_direct_typed_method_call(");
  assert.match(callback, /direct_v8_typed_method_to_native\s*\([\s\S]*?method_data/u);
  assert.match(
    callback,
    /bool\s+requires_original_args\s*=\s*false[\s\S]*?if\s*\(requires_original_args\)[\s\S]*?v8::Array::New/u,
  );
  assert.match(
    callback,
    /if\s*\(conversion_may_have_reentered\s*&&[\s\S]*?snapshot_v8_direct_method_dispatch/u,
  );
  assert.match(
    directCall,
    /if\s*\(\s*!requires_original_args\s*\)[\s\S]*?typed_return_to_v8_value\s*\(/u,
  );
});

check("generated typed thunks use validated static pointers with no release RTTI or handle re-resolve", () => {
  assert.doesNotMatch(generatedTyped, /Object::cast_to|dynamic_cast/);
  assert.doesNotMatch(generatedTyped, /store\.resolve\s*\(\s*object_handle/);
  assert.doesNotMatch(generatedPtrcall, /store\.resolve_object\s*\(/);
  assert.match(generatedTyped, /const JsBradgeValidatedObjectCall\s*&\s*validated/);
  assert.match(
    generatedTyped,
    /validated\.receiver\.native_ptr|jsbradge_require_validated_native_ptr\(validated\.receiver\)/u,
    "生成 thunk 必须从已验证 receiver 读取 native 指针，不得重新按 handle 查询",
  );
  assert.match(generatedTyped, /validated\.arguments\s*\[/);
  assert.doesNotMatch(typedGenerator, /Object::cast_to/);
  assert.match(typedGenerator, /JsBradgeValidatedObjectCall/);
  assert.match(ptrcallGenerator, /validated/);
  assert.match(generatedPtrcall, /validated\.arguments\s*\[/);
  assert.doesNotMatch(classIdSource, /Object::cast_to|dynamic_cast/);
  const allocation = findFunctionBody(
    arenaSource,
    "V8TypedObjectRecord *V8TypedObjectArena::allocate(",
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
    "uint64_t JsBradgeTypedHandleStore::bind_object(",
  );
  const retainRef = findFunctionBody(
    handlesSource,
    "void JsBradgeTypedHandleStore::retain_ref_counted_object(",
  );
  const releaseRef = findFunctionBody(
    handlesSource,
    "bool JsBradgeTypedHandleStore::release_ref_counted_object(",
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
  assert.match(registryHeader, /enum class\s+JsBradgeTypedDisposalMode/);
  for (const mode of ["NONE", "IMMEDIATE_FREE", "DEFERRED_QUEUE_FREE"]) {
    assert.match(registryHeader, new RegExp(`JsBradgeTypedDisposalMode[\\s\\S]*${mode}`));
  }
  assert.match(registryHeader, /typed_method_disposal_mode\s*\(/);
  assert.match(registryHeader, /call_typed_destructive_method_validated\s*\(/);
  assert.match(arenaHeader, /commit_validated_deferred_disposal\s*\(/);
  assert.match(typedGenerator, /DEFERRED_QUEUE_FREE/);
  assert.match(typedGenerator, /direct_destructive_thunk/);
  assert.match(typedGenerator, /supportsGeneratedDirectDestructiveMethod\s*\(/);
  assert.match(
    generatedTypedHeader,
    /JsBradgeTypedDirectObjectMethodThunk\s+direct_destructive_thunk\s*=\s*nullptr/,
  );
  const destructiveThunk = findFunctionBody(
    generatedTyped,
    "bool jsb_typed_direct_destructive_call_Node_queue_free(",
  );
  assert.match(destructiveThunk, /JsBradgeValidatedObjectCall/);
  assert.match(
    destructiveThunk,
    /(?:require_validated_receiver_native_ptr\(validated\)|jsbradge_require_validated_native_ptr\(validated\.receiver\)|validated\.receiver\.native_ptr)/u,
  );
  assert.match(destructiveThunk, /target->queue_free\(\)/);
  assert.match(generatedTyped, /"queue_free"[^\n]*DEFERRED_QUEUE_FREE/);
  assert.match(
    generatedTyped,
    /"queue_free"[^\n]*jsb_typed_direct_destructive_call_Node_queue_free[^\n]*DEFERRED_QUEUE_FREE/u,
  );
  assert.match(generatedTypedHeader, /JsBradgeTypedDisposalMode/);
  const directCallback = findFunctionBody(bindings, "void v8_direct_typed_method_call(");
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
    /resolve_typed_method_thunk|call_cached_typed_method|call_typed_destructive_method_validated|JsBradgeTypedCallFrame/,
  );
  const immediateFree = findFunctionBody(bindings, "void v8_free_direct_typed_godot_object(");
  assert.match(immediateFree, /snapshot_v8_typed_object_receiver\s*\(/);
  assert.match(
    immediateFree,
    /dispose_validated_receiver\s*\(\s*receiver_token\.candidate,\s*receiver_token\.runtime_epoch,\s*receiver_token\.generation\s*\)/,
  );
  assert.match(immediateFree, /V8ImmediateDisposalResult::COMMITTED/);
  assert.match(immediateFree, /tombstone_v8_typed_object_token\s*\(/);
  assert.doesNotMatch(immediateFree, /Object::cast_to|dynamic_cast/);
  const immediateDispose = findFunctionBody(
    arenaSource,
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
    /engine_object_host->destroy\([\s\S]*?direct_native_release_confirmed\.load[\s\S]*?detach_engine_object_host_binding\(record\)/,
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
    "bool JsBradgeTypedBindingRegistry::is_typed_object_compatible(",
  );
  assert.match(
    objectCompatibility,
    /#if\s+defined\(DEBUG_ENABLED\)\s*\|\|\s*JSBRADGE_ENABLE_TEST_PROBES[\s\S]*object->is_class\s*\(/,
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
  assert.match(objectHostRunner, /artifactLabel:\s*"windows-release-v8"[\s\S]*requireProvenance:\s*true/);
});

check("generic and direct signal queries use validated Runtime records", () => {
  const genericQuery = findFunctionBody(bindings, "void v8_typed_signal_is_connected(");
  const directQuery = findFunctionBody(bindings, "void v8_direct_typed_signal_is_connected(");
  for (const query of [genericQuery, directQuery]) {
    assert.match(query, /snapshot_v8_typed_object_receiver|decode_v8_typed_object_receiver/);
    assert.match(query, /call_typed_signal_is_connected_validated|direct_v8_typed_signal_query_to_native/);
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
