#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const header = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const once = require("./v8-raw-destroy-once-regression.cjs");
once.run();
// 独立冻结18.53差分后，还原原完整函数以保留以下全部旧义务和负例。
const arena = once.restoreArena(read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"));
const bindings = once.restoreBindings(read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"));

assert.match(header, /struct V8ValidatedDisposalTicket/);
for (const field of [
  /V8TypedObjectArena \*arena/,
  /V8TypedObjectRecord \*record/,
  /JsBradgeTypedBindingRegistry \*registry/,
  /uint32_t runtime_id/,
  /uint32_t generation/,
  /ObjectID object_id/,
  /Object \*object/,
]) {
  assert.match(header, field);
}
assert.match(header, /prepare_disposal_ticket\s*\(/);
assert.match(header, /commit_validated_disposal\s*\(/);
assert.match(header, /dispose_validated_receiver\s*\(/);

const prepare = findFunctionBody(
  arena,
  "V8TypedObjectArena::prepare_disposal_ticket",
  "uint32_t captured_runtime_id",
);
const commit = findFunctionBody(arena, "V8TypedObjectArena::commit_validated_disposal");
const deferredCommit = findFunctionBody(arena, "V8TypedObjectArena::commit_validated_deferred_disposal");
const releaseValidated = findFunctionBody(arena, "V8TypedObjectArena::release_validated_record_on_owner_thread");
const retireValidated = findFunctionBody(arena, "V8TypedObjectArena::retire_validated_deferred_record_on_owner_thread");
const finalizeRelease = findFunctionBody(arena, "V8TypedObjectArena::finalize_record_release_on_owner_thread");
const rawRelease = findFunctionBody(
  arena,
  "V8TypedObjectArena::release_validated_raw_engine_record_on_owner_thread",
);
const explicitRelease = findFunctionBody(
  arena,
  "V8TypedObjectArena::explicitly_destroy_validated_raw_engine_record_on_owner_thread",
);
const rawDestroy = findFunctionBody(
  arena,
  "V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread",
);
const nativeFreeCallback = findFunctionBody(
  arena,
  "V8TypedObjectArena::accept_engine_object_host_native_free",
);
const tombstoneHostBinding = findFunctionBody(
  arena,
  "V8TypedObjectArena::tombstone_host_binding_before_release",
);
const restoreSignalConnection = findFunctionBody(arena, "V8TypedObjectArena::restore_signal_connection");
const ownsRecordAddress = findFunctionBody(arena, "V8TypedObjectArena::owns_record_address");
const freeCallback = findFunctionBody(bindings, "void v8_free_direct_typed_godot_object");
const fusedDispose = findFunctionBody(arena, "V8TypedObjectArena::dispose_validated_receiver");
const genericMethodCallback = findFunctionBody(bindings, "void v8_typed_method_call");
const directMethodCallback = findFunctionBody(bindings, "void dispatch_v8_legacy_method_plan");
const typedErrorCode = findFunctionBody(bindings, "String typed_error_code_for_result");

assert.equal((prepare.match(/owns_record(?:_address)?\s*\(/g) || []).length, 1, "free prepare must perform one membership validation");
assert.equal((prepare.match(/ObjectDB::get_instance\s*\(/g) || []).length, 0, "free prepare must trust the authoritative native tombstone instead of querying ObjectDB");
assert.match(prepare, /record->native_destroyed\.load\s*\(/);
assert.match(prepare, /record->opaque\.native_ptr/);
assert.match(prepare, /ticket\.generation\s*=\s*record->opaque\.generation/);
assert.match(prepare, /ticket\.object_id\s*=\s*record->opaque\.object_id/);
assert.match(prepare, /ticket\.object\s*=\s*object/);

assert.doesNotMatch(`${commit}\n${releaseValidated}`, /ObjectDB::get_instance|owns_record(?:_address)?\s*\(|for\s*\([^)]*pages/);
assert.doesNotMatch(finalizeRelease, /ObjectDB::get_instance|for\s*\([^)]*pages/);
assert.match(finalizeRelease, /owns_record_address\s*\(/);
assert.match(ownsRecordAddress, /std::upper_bound\s*\(/);
assert.doesNotMatch(ownsRecordAddress, /ObjectDB::get_instance|for\s*\([^)]*record_address_ranges/);
for (const guard of [
  /ticket\.arena\s*!=\s*this/,
  /record->opaque\.runtime_id\s*!=\s*ticket\.runtime_id/,
  /record->opaque\.generation\s*!=\s*ticket\.generation/,
  /record->opaque\.registry\s*!=\s*ticket\.registry/,
  /!record->active/,
  /record->opaque\.object_id\s*!=\s*ticket\.object_id/,
  /record->opaque\.native_ptr\s*!=\s*ticket\.object/,
]) {
  assert.match(commit, guard);
}
assert.match(commit, /release_validated_record_on_owner_thread\s*\(/);
assert.match(header, /bool release_validated_record_on_owner_thread\s*\(/);
assert.match(header, /bool retire_validated_deferred_record_on_owner_thread\s*\(/);
assert.match(header, /bool finalize_record_release_on_owner_thread\s*\(/);
assert.match(
  commit,
  /const bool released\s*=[\s\S]*?release_validated_record_on_owner_thread\s*\([\s\S]*?if\s*\(!released\)[\s\S]*?return false/,
  "Immediate disposal must not commit when signal teardown fails",
);
assert.match(
  deferredCommit,
  /if\s*\(!retire_validated_deferred_record_on_owner_thread\s*\([\s\S]*?return false/,
  "Deferred disposal must not commit when signal teardown fails",
);
assert.match(releaseValidated, /return finalize_record_release_on_owner_thread\s*\(/);
assert.match(
  deferredCommit,
  /begin_signal_disconnect_transaction_for_record\s*\([\s\S]*?destructive_action\s*\(\)[\s\S]*?retire_validated_deferred_record_on_owner_thread/,
  "Deferred disposal must finish signal cleanup before invoking the destructive action and retiring the receiver",
);
assert.ok(
  deferredCommit.indexOf("begin_signal_disconnect_transaction_for_record") <
    deferredCommit.indexOf("destructive_action()") &&
    deferredCommit.indexOf("destructive_action()") <
      deferredCommit.indexOf("retire_validated_deferred_record_on_owner_thread"),
  "Deferred disposal order must be signal cleanup -> destructive action -> receiver retirement",
);
assert.match(
  retireValidated,
  /!signal_connections_prepared\s*&&[\s\S]*?!disconnect_signal_connections_for_record\(record\)/,
  "Deferred retirement may skip duplicate signal cleanup only after a prepared transaction",
);
assert.match(finalizeRelease, /!disconnect_signal_connections_for_record\(record\)[\s\S]*?return false/);
assert.match(
  restoreSignalConnection,
  /connect_result\.error\s*==\s*JsBradgeTypedError::OK[\s\S]*?verify_result\.error\s*==\s*JsBradgeTypedError::OK[\s\S]*?connected_after/,
  "Rollback CONNECT errors must remain visible even when the native connection was committed",
);
assert.match(freeCallback, /V8TypedReceiverTokenSnapshot/);
assert.match(freeCallback, /snapshot_v8_typed_object_receiver\s*\(/);
assert.match(freeCallback, /dispose_validated_receiver\s*\(/);
assert.equal((fusedDispose.match(/owns_record(?:_address)?\s*\(/g) || []).length, 1);
assert.match(fusedDispose, /V8TypedObjectOwnership::REF_COUNTED_OBJECT/);
assert.match(fusedDispose, /explicitly_destroy_validated_raw_engine_record_on_owner_thread\s*\(/);
assert.doesNotMatch(fusedDispose, /query_and_apply_js_owned_node_state|record->node_attached/);
assert.match(fusedDispose, /record->opaque\.engine_object_ptr\s*==\s*nullptr/);
assert.doesNotMatch(
  fusedDispose,
  /ensure_native_wrapper|internal::get_object_instance_binding/,
  "wrapperless JS-owned free 热链不得物化 godot-cpp wrapper。",
);
assert.doesNotMatch(fusedDispose, /ObjectDB::get_instance|prepare_disposal_ticket|commit_validated_disposal/);
assert.match(header, /const JsBradgeObjectHostV1\s+\*engine_object_host/);
assert.match(header, /JsBradgeObjectHostSessionV1\s+engine_object_host_session/);
assert.match(header, /std::atomic<bool>\s+direct_native_release_confirmed/);
const rawDestroyConfirmationOrder =
  /record->opaque\.engine_object_ptr[\s\S]*?tombstone_host_binding_before_release\(record\)[\s\S]*?DirectNativeReleaseContext[\s\S]*?engine_object_host->destroy\([\s\S]*?direct_native_release_confirmed\.load[\s\S]*?detach_engine_object_host_binding\(record,\s*&identity_revoked\)/;
assert.match(
  rawDestroy,
  rawDestroyConfirmationOrder,
  "自动 GC 与显式 free 必须共享 raw Engine owner 销毁事务，并在回调缺失时避免解引用已销毁 owner。",
);
for (const mutation of [
  rawDestroy.replace("direct_native_release_confirmed.load", "removed_confirmation.load"),
  rawDestroy.replace("detach_engine_object_host_binding(record, &identity_revoked)", "detach_engine_object_host_binding(record, nullptr)"),
]) {
  assert.notEqual(mutation, rawDestroy);
  assert.throws(() => assert.match(mutation, rawDestroyConfirmationOrder));
}
assert.match(
  rawDestroy,
  /record->has_signal_connections[\s\S]*?ensure_native_wrapper\(record\)/,
  "仅 signal 清理冷路径可以惰性物化 wrapper。",
);
assert.match(
  rawDestroy,
  /record->opaque\.owns_handle[\s\S]*?ensure_native_wrapper\(record\)/,
  "仅旧 handle 清理冷路径可以惰性物化 wrapper。",
);
assert.doesNotMatch(rawDestroy, /internal::get_object_instance_binding/);
assert.match(rawRelease, /destroy_validated_raw_engine_record_on_owner_thread\s*\([\s\S]*?false/);
assert.match(explicitRelease, /destroy_validated_raw_engine_record_on_owner_thread\s*\([\s\S]*?true/);
assert.match(rawDestroy, /explicit_destroy[\s\S]*?V8TypedObjectOwnership::ENGINE_OWNED_OBJECT/);
assert.match(rawDestroy, /JSBRADGE_OBJECT_OWNERSHIP_EXPLICIT/);
assert.match(rawDestroy, /rollback_signal_disconnect_transaction/);
assert.match(
  nativeFreeCallback,
  /engine_object_host_binding_active\.store\([\s\S]*?native_destroyed\.compare_exchange_strong\([\s\S]*?erase_engine_identity_record\([\s\S]*?active_direct_native_release[\s\S]*?direct_native_release_confirmed\.store\([\s\S]*?return;[\s\S]*?if\s*\(!first_native_free\)\s*return;[\s\S]*?queued_for_native_destroy\.compare_exchange_strong\([\s\S]*?enqueue_native_destroy\(record\)/,
  "Object Host native-free must synchronously tombstone and erase identity before either direct confirmation or external-destroy queueing",
);
assert.match(
  nativeFreeCallback,
  /erase_engine_identity_record\(\s*record,\s*reinterpret_cast<uintptr_t>\(object\),\s*binding_runtime_id,\s*binding_generation,\s*true\)/,
  "native-free exact erase must use the validated owner, Runtime epoch and generation captured from this Host binding",
);
const directConfirmationStart = nativeFreeCallback.indexOf("for (DirectNativeReleaseContext *direct = active_direct_native_release");
const externalQueueStart = nativeFreeCallback.indexOf("if (!first_native_free) return;");
assert.ok(directConfirmationStart >= 0 && externalQueueStart > directConfirmationStart);
const directConfirmation = nativeFreeCallback.slice(directConfirmationStart, externalQueueStart);
assert.match(directConfirmation, /direct->arena\s*!=\s*this\s*\|\|\s*direct->record\s*!=\s*record/);
assert.match(directConfirmation, /direct->owner_key\s*!=\s*reinterpret_cast<uintptr_t>\(object\)/);
assert.match(directConfirmation, /direct_native_release_confirmed\.store\(\s*true,\s*std::memory_order_release\);\s*return;/);
assert.doesNotMatch(directConfirmation, /queued_for_native_destroy|enqueue_native_destroy/);
assert.doesNotMatch(nativeFreeCallback.slice(externalQueueStart), /direct_native_release_confirmed/);
const exactIdentityErase = findFunctionBody(arena, "bool V8TypedObjectArena::erase_engine_identity_record");
assert.match(exactIdentityErase, /std::lock_guard<std::mutex>\s+lock\(engine_identity_mutex\)/);
assert.match(
  exactIdentityErase,
  /engine_identity_records\.erase_if_matches\(\s*object_key,\s*record,\s*runtime_id,\s*generation\)/,
  "identity erase must reject a recycled-address/epoch/generation mismatch inside the reusable map",
);
assert.match(
  finalizeRelease,
  /release_refcounted_through_host[\s\S]*?destroy_js_owned_through_host[\s\S]*?tombstone_host_binding_before_release\(record\)[\s\S]*?release_retained_refcounted_through_host\([\s\S]*?engine_object_host->destroy\(/,
  "Ref 必须通过现有通用 Host 归还一份引用；JS-owned 销毁仍走原 Host 确认事务",
);
assert.doesNotMatch(finalizeRelease, /engine_object_host->release_refcounted\(|record->ref_external_reference/,
  "不能按滞后的 Ref 布尔状态选择要求 native 必然死亡的入口。");
assert.match(finalizeRelease,
  /release_retained_refcounted_through_host\([\s\S]*?record->disposal_in_progress = false;\s*return false;[\s\S]*?record->direct_ref_retained = false;[\s\S]*?direct_ref_release_count \+= 1/,
  "Host 前失败必须留下待还引用；成功后才能清 retain 和记一次 release。");
assert.match(
  typedErrorCode,
  /JSB_SIGNAL_LIFECYCLE_ROLLBACK_FAILED/,
  "Lifecycle rollback aggregates need a stable public error code",
);
for (const callback of [freeCallback, genericMethodCallback, directMethodCallback]) {
  assert.match(
    callback,
    /typed_error_code_for_result\s*\(/,
    "Every destructive disposal entry point must preserve the rollback aggregate error code",
  );
}
assert.doesNotMatch(
  fusedDispose,
  /JSBRADGE_OBJECT_OWNERSHIP_JS|NODE_ATTACHED|query_and_apply_js_owned_node_state/,
  "显式 Object.free 不得复用自动 GC 的 JS ownership 或 Node attached 授权条件。",
);
assert.doesNotMatch(
  freeCallback,
  /decode_v8_typed_object_receiver|validate_v8_typed_object|arena->dispose\s*\(|V8TypedGodotObjectOpaque/,
);

assert.match(tombstoneHostBinding, /native_destroyed\.store\s*\(/);
assert.match(tombstoneHostBinding, /native_ptr\s*=\s*nullptr/);
assert.match(tombstoneHostBinding, /active\s*=\s*false/);
assert.match(finalizeRelease, /tombstone_host_binding_before_release\s*\(/);
assert.ok(
  rawDestroy.indexOf("tombstone_host_binding_before_release") <
    rawDestroy.indexOf("engine_object_host->destroy"),
  "Runtime record must be tombstoned before Object Host performs native destruction",
);
assert.doesNotMatch(
  finalizeRelease,
  /->unreference\s*\(|memdelete\s*\(/,
  "正式 record finalization 不得绕过 Object Host 直接释放 Godot 对象。",
);
assert.match(finalizeRelease, /Object \*handle_release_native_ptr\s*=\s*record->opaque\.native_ptr/);
assert.match(
  finalizeRelease,
  /registry->release_validated_object\s*\(\s*record->opaque\.object_handle,\s*handle_release_native_ptr,\s*native_was_destroyed\s*\)/,
);
assert.doesNotMatch(
  finalizeRelease,
  /registry->release_object\s*\(|ObjectDB::get_instance\s*\(|Object::cast_to\s*<|dynamic_cast\s*</,
);
assert.match(freeCallback, /V8ImmediateDisposalResult::REF_COUNTED[\s\S]*JSB_TYPE_MISMATCH/);
assert.match(freeCallback, /tombstone_v8_typed_object_token\s*\(/);
const tokenTombstone = findFunctionBody(bindings, "void tombstone_v8_typed_object_token");
assert.match(tokenTombstone, /SetAlignedPointerInInternalField\(0, nullptr\)/);
assert.doesNotMatch(tokenTombstone, /SetAlignedPointerInInternalField\([12], nullptr\)/);

console.log("V8 single-validation free transaction regression passed.");
require("./v8-native-destroy-boundary-regression.cjs");

function findFunctionBody(source, signature, signatureMarker = "") {
  let start = source.indexOf(signature);
  let open = -1;
  while (start !== -1) {
    open = source.indexOf("{", start + signature.length);
    const semicolon = source.indexOf(";", start + signature.length);
    const hasBody = open !== -1 && (semicolon === -1 || open < semicolon);
    const declaration = hasBody ? source.slice(start, open) : "";
    if (hasBody && (!signatureMarker || declaration.includes(signatureMarker))) break;
    start = source.indexOf(signature, start + signature.length);
    open = -1;
  }
  assert.notEqual(start, -1, `Missing function: ${signature}`);
  assert.notEqual(open, -1, `Missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`Unterminated function: ${signature}`);
}
