#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const arenaHeaderPath = path.join(
  root,
  "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h",
);
const arenaSourcePath = path.join(
  root,
  "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp",
);
const bindingsPath = path.join(
  root,
  "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
);
const runtimeHeaderPath = path.join(
  root,
  "native/godottsx_runtime/backends/v8/v8_runtime.h",
);
const runtimeSourcePath = path.join(
  root,
  "native/godottsx_runtime/backends/v8/v8_runtime.cpp",
);

const arenaHeader = fs.readFileSync(arenaHeaderPath, "utf8");
const arenaSource = fs.readFileSync(arenaSourcePath, "utf8");
const bindings = fs.readFileSync(bindingsPath, "utf8").replace(/\r/g, "");
const runtimeHeader = fs.readFileSync(runtimeHeaderPath, "utf8");
const runtimeSource = fs.readFileSync(runtimeSourcePath, "utf8");
const failures = [];

check("callback data is a dedicated two-field V8 object, never a JS array", () => {
  const make = findFunctionBody(bindings, "make_v8_callback_data");
  const decode = findFunctionBody(bindings, "decode_v8_callback_data");
  assert.match(bindings, /GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT\s*=\s*2/);
  assert.match(make, /SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*slot\s*\)/);
  assert.match(make, /SetAlignedPointerInInternalField\s*\(\s*1\s*,\s*encoded_epoch\s*\)/);
  assert.match(decode, /GetAlignedPointerFromInternalField\s*\(\s*0\s*\)/);
  assert.match(decode, /GetAlignedPointerFromInternalField\s*\(\s*1\s*\)/);
  assert.doesNotMatch(make, /v8::Array|Array::New|->Set\s*\(\s*context/);
  assert.doesNotMatch(decode, /v8::Array|IsArray|Length\s*\(|->Get\s*\(\s*context/);
  assert.match(decode, /resolve_callback_slot/u);
  assert.doesNotMatch(bindings, /make_v8_callback_token|decode_v8_callback_token/);
});

check("stable callback slots retain an immutable exact identity in addition to the hash index", () => {
  assert.match(arenaHeader, /struct\s+V8CallbackIdentity/);
  for (const member of [
    /V8CallbackTokenKind\s+kind/,
    /V8CallbackSlotRole\s+role/,
    /uint32_t\s+scope_id/,
    /uint32_t\s+member_id/,
    /std::string\s+member_name/,
  ]) {
    assert.match(arenaHeader, member);
  }
  assert.match(arenaHeader, /struct\s+V8StableCallbackSlot/);
  for (const member of [
    /V8TypedObjectArena\s*\*\s*owner/,
    /v8::Isolate\s*\*\s*isolate/,
    /const\s+V8CallbackIdentity\s+identity/,
    /const\s+uint64_t\s+logical_hash/,
    /uint32_t\s+active_epoch/,
    /void\s*\*\s*payload/,
    /bool\s+tombstone/,
  ]) {
    assert.match(arenaHeader, member);
  }
  assert.match(arenaHeader, /std::vector<std::unique_ptr<V8StableCallbackSlot>>\s+callback_slots/);
  assert.match(arenaHeader, /std::unordered_set<V8StableCallbackSlot\s*\*>\s+callback_slot_membership/);
});

check("hash matches are followed by exact callback identity comparison", () => {
  const activate = findFunctionBody(arenaSource, "V8TypedObjectArena::activate_callback_slot_with_hash(");
  const hashMatch = activate.indexOf("slot->logical_hash == logical_hash");
  const exactMatch = activate.indexOf("slot->identity == identity");
  assert.ok(hashMatch >= 0, "activation must use the hash as an index/prefilter");
  assert.ok(exactMatch > hashMatch, "activation must compare exact identity after a hash match");
  assert.match(activate, /callback_slot_hash_collision_count\s*\+=\s*1/);
});

check("stable callback identity includes an immutable strongly typed callback role", () => {
  assert.match(arenaHeader, /enum\s+class\s+V8CallbackSlotRole/);
  for (const role of [
    "NONE",
    "CONSTRUCTOR",
    "METHOD",
    "PROPERTY_NATIVE_GETTER",
    "PROPERTY_NATIVE_SETTER",
    "PROPERTY_GETTER_ALIAS",
    "PROPERTY_SETTER_ALIAS",
    "SIGNAL",
    "UTILITY",
  ]) {
    assert.match(arenaHeader, new RegExp(`\\b${role}\\b`));
  }
  assert.match(arenaHeader, /V8CallbackSlotRole\s+role/);
  const activate = findFunctionBody(arenaSource, "V8TypedObjectArena::activate_callback_slot_with_hash(");
  const resolve = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::resolve_callback_slot",
  );
  const resolveFields = findFunctionBody(
    arenaSource,
    "V8TypedObjectArena::resolve_callback_slot_fields",
  );
  assert.match(activate, /slot->identity\s*==\s*identity/);
  assert.match(resolveFields, /candidate->identity\.role\s*!=\s*expected_role/);
});

check("resolver proves membership before dereferencing and validates every slot identity field", () => {
  const resolve = findFunctionBody(arenaSource, "V8TypedObjectArena::resolve_callback_slot");
  const resolveFields = findFunctionBody(arenaSource, "V8TypedObjectArena::resolve_callback_slot_fields");
  const membership = resolve.indexOf("callback_slot_membership.find");
  assert.ok(membership >= 0, "resolver must query callback slot membership");
  assert.doesNotMatch(resolve.slice(0, membership), /candidate->/u);
  for (const field of [
    "candidate->owner",
    "candidate->isolate",
    "candidate->identity.kind",
    "candidate->active_epoch",
    "candidate->payload",
    "candidate->tombstone",
  ]) {
    assert.match(resolveFields, new RegExp(escapeRegExp(field)));
  }
  assert.match(resolveFields, /captured_epoch\s*==\s*0|captured_epoch\s*!=\s*candidate->active_epoch/);
  assert.match(resolve, /callback_context_valid\(/);
  assert.match(findFunctionBody(arenaSource, "V8TypedObjectArena::callback_context_valid"), /runtime_epoch_exhausted/);
  assert.match(resolve, /resolve_callback_slot_fields\s*\(/);
});

check("hidden V8 callback data resolves through the membership-validated arena entry", () => {
  const decode = findFunctionBody(bindings, "decode_v8_callback_data");
  const resolve = findFunctionBody(arenaSource, "V8TypedObjectArena::resolve_callback_slot");
  assert.match(decode, /arena->resolve_callback_slot\s*\(/u);
  assert.match(resolve, /callback_slot_membership\.find/u);
  assert.doesNotMatch(arenaHeader, /resolve_callback_slot_from_v8_data/u);
  assert.doesNotMatch(arenaSource, /resolve_callback_slot_from_v8_data/u);
});

check("slot activation reuses a stable logical key and teardown only tombstones payload", () => {
  const activate = findFunctionBody(arenaSource, "V8TypedObjectArena::activate_callback_slot_with_hash(");
  const tombstone = findFunctionBody(arenaSource, "V8TypedObjectArena::tombstone_callback_slots");
  const reset = findFunctionBody(arenaSource, "V8TypedObjectArena::reset_runtime_caches");
  assert.match(activate, /logical_hash/);
  assert.match(activate, /callback_slot_reuse_count\s*\+=\s*1/);
  assert.match(activate, /slot->active_epoch\s*=\s*arena_runtime_id/);
  assert.match(activate, /slot->payload\s*=\s*payload/);
  assert.match(tombstone, /slot->payload\s*=\s*nullptr/);
  assert.match(tombstone, /slot->tombstone\s*=\s*true/);
  assert.doesNotMatch(tombstone, /callback_slots\.clear|callback_slot_membership\.clear|erase\s*\(/);
  assert.doesNotMatch(reset, /callback_slots\.clear|callback_slot_membership\.clear/);
});

check("callback slot health exposes bounded count, capacity, active, tombstone and reuse", () => {
  for (const key of [
    "callbackSlotCount",
    "callbackSlotCapacity",
    "callbackSlotActiveCount",
    "callbackSlotTombstoneCount",
    "callbackSlotReuseCount",
    "callbackSlotHashCollisionCount",
  ]) {
    assert.match(arenaSource, new RegExp(key));
  }
});

check("callback data creation is MaybeLocal and every callsite checks failure before publication", () => {
  const make = findFunctionBody(bindings, "make_v8_callback_data");
  assert.match(bindings, /v8::MaybeLocal<v8::Value>\s+make_v8_callback_data\s*\(/);
  assert.doesNotMatch(make, /v8::Undefined\s*\(/);
  assert.match(make, /tombstone_callback_slot\s*\(/);
  assert.match(make, /ThrowException|throw_typed_error/);

  const forwarding = findFunctionBody(bindings, "make_v8_registered_binding_callback_data(");
  for (const match of bindings.matchAll(/\bmake_v8_(?:registered_binding_)?callback_data\s*\(/g)) {
    const prefix = bindings.slice(0,match.index);
    if (/v8::MaybeLocal<v8::Value>\s+$/.test(prefix)) continue;
    if (/\breturn\s+$/.test(prefix) && match.index >= bindings.indexOf(forwarding) && match.index < bindings.indexOf(forwarding)+forwarding.length) continue;
    const open = bindings.indexOf("(", match.index);
    const close = findMatchingParen(bindings, open);
    const checkedTail = bindings.slice(close + 1, close + 96);
    assert.match(
      checkedTail,
      /^\s*\.ToLocal\s*\(/,
      `unchecked make_v8_callback_data call near offset ${match.index}`,
    );
  }

  assert.match(bindings, /v8::MaybeLocal<v8::ObjectTemplate>\s+create_v8_typed_namespace_template/);
  const register = findFunctionBody(bindings, "bool register_typed_godot_bindings(");
  assert.match(register, /create_v8_typed_namespace_template\s*\([^)]*\)\s*\.ToLocal\s*\(/);
});

check("registration failure probes cover every callback-data allocation stage transactionally", () => {
  for (const marker of [
    "callbackSlotAllocationFailureTransactional",
    "callbackSlotMembershipFailureTransactional",
    "callbackDataTemplateFailureTransactional",
    "callbackDataObjectFailureTransactional",
    "callbackDataNthFailureTransactional",
    "callbackRegistrationRecoverySuccess",
  ]) {
    assert.match(arenaSource + bindings, new RegExp(marker));
  }
  assert.match(arenaHeader, /fail_next_callback_slot_allocation_for_test/);
  assert.match(arenaHeader, /fail_next_callback_membership_insert_for_test/);
  assert.match(arenaHeader, /fail_next_callback_data_template_for_test/);
  assert.match(arenaHeader, /fail_next_callback_data_object_for_test/);
  assert.match(arenaHeader, /fail_callback_data_at_for_test/);
});

check("maximum callback epoch stays valid and failed advancement is non-destructive", () => {
  const resolve = findFunctionBody(arenaSource, "V8TypedObjectArena::resolve_callback_slot");
  assert.doesNotMatch(resolve, /captured_epoch\s*>=\s*kV8TypedReceiverTokenMaxValue/);
  const startSession = findFunctionBody(arenaSource, "V8TypedObjectArena::start_session");
  const allocation = startSession.indexOf("allocate_runtime_epoch");
  const teardown = startSession.indexOf("teardown()");
  assert.ok(allocation >= 0 && allocation < teardown, "next epoch must be reserved before teardown");
});

check("all metadata-bearing callbacks use stable callback data and expected-kind decode", () => {
  const verifyMethodRoute = source => {
    const callback = findLastFunctionBody(source, "void v8_direct_typed_method_call(");
    assert.match(callback, /dispatch_v8_direct_typed_method_entry\(args, nullptr\)/u);
    const wrapper = findLastFunctionBody(source, "void dispatch_v8_direct_typed_method_entry(");
    assert.match(wrapper,/dispatch_v8_direct_typed_method_entry_impl<>\(args, raw_encoder\)/);
    const entry = findLastFunctionBody(source, "void dispatch_v8_direct_typed_method_entry_impl(");
    assert.match(entry, /snapshot_v8_registered_direct_method_dispatch\(args, dispatch_snapshot\)/u);
    const registered = findLastFunctionBody(source, "bool snapshot_v8_registered_direct_method_dispatch(");
    assert.match(registered, /snapshot_v8_trusted_direct_method_dispatch\(args.GetIsolate\(\), args.Data\(\), out\)/u);
    assert.match(registered, /snapshot_v8_direct_method_dispatch\(args.GetIsolate\(\), args.Data\(\), out\)/u);
    const publicEntry = findLastFunctionBody(source, "bool snapshot_v8_direct_method_dispatch(");
    assert.match(publicEntry, /snapshot_v8_direct_method_dispatch_impl\(isolate, data, out, false\)/u);
    const trustedEntry = findLastFunctionBody(source, "bool snapshot_v8_trusted_direct_method_dispatch(");
    assert.match(trustedEntry, /snapshot_v8_direct_method_dispatch_impl\(isolate, data, out, true\)/u);
    const snapshot = findLastFunctionBody(source, "bool snapshot_v8_direct_method_dispatch_impl(");
    assert.match(snapshot, /decode_v8_typed_receiver_uint32\(/u);
    assert.match(snapshot, /decode_v8_indexed_callback_data\([^]*?V8CallbackTokenKind::DIRECT_METHOD_DISPATCH, V8CallbackSlotRole::METHOD\)/u);
    for (const resolver of ["resolve_trusted_callback_slot", "resolve_callback_slot"]) {
      assert.match(snapshot, new RegExp(resolver + "\\(\\s*slot,\\s*V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,\\s*V8CallbackSlotRole::METHOD,\\s*captured_epoch\\)", "u"));
    }
  };
  verifyMethodRoute(bindings);
  for (const [signature, from, to] of [
    ["void dispatch_v8_direct_typed_method_entry_impl(", "snapshot_v8_registered_direct_method_dispatch(", "disabled_snapshot("],
    ["bool snapshot_v8_direct_method_dispatch_impl(", "V8CallbackSlotRole::METHOD", "V8CallbackSlotRole::NONE"],
  ]) {
    const body = findLastFunctionBody(bindings, signature), changed = body.replace(from, to);
    assert.notEqual(changed, body);
    assert.throws(() => verifyMethodRoute(bindings.replace(body, changed)), { code: "ERR_ASSERTION" });
  }
  for (const [callback, snapshotHelper, kind, role] of [
    ["v8_direct_typed_property_get", "snapshot_v8_direct_property_dispatch", "DIRECT_PROPERTY_DISPATCH", "PROPERTY_NATIVE_GETTER"],
    ["v8_direct_typed_property_set", "snapshot_v8_direct_property_dispatch", "DIRECT_PROPERTY_DISPATCH", "PROPERTY_NATIVE_SETTER"],
    ["v8_direct_typed_signal_connect", "snapshot_v8_direct_signal_data", "DIRECT_SIGNAL", "SIGNAL"],
  ]) {
    const body = findLastFunctionBody(bindings, `void ${callback}(`);
    const snapshot = findLastFunctionBody(bindings, `bool ${snapshotHelper}(`);
    assert.match(body, new RegExp(`${snapshotHelper}\\s*\\(`), callback);
    assert.match(snapshot, /decode_v8_callback_data\s*\(/, snapshotHelper);
    assert.match(snapshot, new RegExp(`V8CallbackTokenKind::${kind}`), snapshotHelper);
    assert.ok(
      new RegExp(`V8CallbackSlotRole::${role}`).test(body) ||
        new RegExp(`V8CallbackSlotRole::${role}`).test(snapshot),
      `${callback} does not preserve callback role ${role}`,
    );
  }

  for (const callback of [
    "v8_direct_typed_property_get_method",
    "v8_direct_typed_property_set_method",
  ]) {
    const body = findLastFunctionBody(bindings, `void ${callback}(`);
    assert.match(body, /v8_direct_typed_property_(?:get|set)_function\s*\(/, callback);
  }

  const constructor = findLastFunctionBody(
    bindings,
    "void v8_construct_typed_godot_object(",
  );
  const verifyConstructor = source => assert.match(source,
    /decode_v8_registered_callback_data\(\s*args,\s*V8CallbackTokenKind::CONSTRUCTOR,\s*V8CallbackSlotRole::CONSTRUCTOR\)/u);
  verifyConstructor(constructor);
  for (const [from, to] of [
    ["decode_v8_registered_callback_data(", "disabled_decode("],
    ["V8CallbackSlotRole::CONSTRUCTOR", "V8CallbackSlotRole::NONE"],
  ]) {
    assert.throws(() => verifyConstructor(constructor.replace(from, to)), { code: "ERR_ASSERTION" });
  }
});

check("property callback creation and entrypoints use fixed accessor roles", () => {
  for (const role of [
    "PROPERTY_NATIVE_GETTER",
    "PROPERTY_NATIVE_SETTER",
    "PROPERTY_GETTER_ALIAS",
    "PROPERTY_SETTER_ALIAS",
  ]) {
    assert.match(bindings, new RegExp(`V8CallbackSlotRole::${role}`));
  }
  const callbacks = [
    ["v8_direct_typed_property_get", "PROPERTY_NATIVE_GETTER"],
    ["v8_direct_typed_property_set", "PROPERTY_NATIVE_SETTER"],
    ["v8_direct_typed_property_get_method", "PROPERTY_GETTER_ALIAS"],
    ["v8_direct_typed_property_set_method", "PROPERTY_SETTER_ALIAS"],
  ];
  for (const [callback, role] of callbacks) {
    const body = findLastFunctionBody(bindings, `void ${callback}(`);
    assert.match(body, new RegExp(`V8CallbackSlotRole::${role}`), callback);
  }
});

check("arena storage detaches before isolate disposal and is destroyed afterwards", () => {
  assert.match(arenaHeader, /detach_for_isolate_dispose\s*\(/);
  assert.match(runtimeHeader, /slot_storage_destroyed_after_isolate_dispose/);
  const disposeBindings = findFunctionBody(
    bindings,
    "bool dispose_v8_typed_godot_bindings(",
  );
  const disconnectSignals = disposeBindings.indexOf("disconnect_v8_direct_signal_connections");
  const disposeCallables = disposeBindings.indexOf("dispose_v8_function_callables");
  const teardown = disposeBindings.indexOf("teardown_v8_typed_object_arena");
  assert.ok(
    disconnectSignals >= 0 && disconnectSignals < disposeCallables,
    "native signal disconnect must precede function callable disposal",
  );
  assert.ok(
    disposeCallables < teardown,
    "function callable disposal must precede arena teardown",
  );

  const dispose = findFunctionBody(runtimeSource, "void V8Runtime::dispose()");
  const disposeBindingsCall = dispose.indexOf("dispose_v8_typed_godot_bindings");
  const detach = dispose.indexOf("detach_for_isolate_dispose");
  const isolateDispose = dispose.indexOf("v8_isolate->Dispose()");
  const arenaDestroy = dispose.lastIndexOf("destroy_v8_typed_object_arena");
  assert.ok(
    disposeBindingsCall >= 0 && disposeBindingsCall < detach,
    "typed binding teardown must precede arena detach",
  );
  assert.ok(detach < isolateDispose, "arena must detach before isolate disposal");
  assert.ok(isolateDispose < arenaDestroy, "slot storage must survive isolate disposal");
  assert.match(runtimeSource, /slotStorageDestroyedAfterIsolateDispose/);
});

check("real runtime fixture proves slot storage survives until isolate disposal completes", () => {
  for (const marker of [
    "slotStorageDestroyedAfterIsolateDispose",
    "slotStorageDetachedBeforeIsolateDispose",
    "isolateDisposeCompletedBeforeSlotStorageDestroy",
  ]) {
    assert.match(runtimeSource, new RegExp(marker));
  }
});

if (failures.length > 0) {
  console.error(`V8 stable callback slot regression failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("V8 stable callback slot regression passed.");

function check(name, fn) {
  try {
    fn();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
}

function findFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `Missing function: ${signature}`);
  const brace = source.indexOf("{", start);
  assert.notEqual(brace, -1, `Missing function body: ${signature}`);
  let depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Unterminated function body: ${signature}`);
}

function findLastFunctionBody(source, signature) {
  const start = source.lastIndexOf(signature);
  assert.notEqual(start, -1, `Missing function: ${signature}`);
  return findFunctionBody(source.slice(start), signature);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMatchingParen(source, open) {
  assert.equal(source[open], "(");
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    if (source[index] === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail(`Unterminated call at offset ${open}`);
}
