#!/usr/bin/env node
"use strict";
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"), "utf8").replace(/\r/g, "");
function body(s, name) {
  const start = s.indexOf("V8TypedObjectArena::" + name + "(");
  assert.ok(start >= 0, "缺少分阶段函数：" + name);
  const open = s.indexOf("{", start);
  let depth = 0, quote = "", comment = "";
  for (let i = open; i < s.length; ++i) {
    const ch = s[i], next = s[i + 1];
    if (comment === "line") { if (ch === "\n") comment = ""; continue; }
    if (comment === "block") { if (ch === "*" && next === "/") { comment = ""; ++i; } continue; }
    if (quote) { if (ch === "\\") ++i; else if (ch === quote) quote = ""; continue; }
    if (ch === "/" && next === "/") { comment = "line"; ++i; continue; }
    if (ch === "/" && next === "*") { comment = "block"; ++i; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "{") ++depth;
    if (ch === "}" && --depth === 0) return s.slice(open, i + 1);
  }
  assert.fail("函数体未闭合：" + name);
}
function ordered(s, fragments) {
  let at = -1;
  for (const fragment of fragments) { at = s.indexOf(fragment, at + 1); assert.ok(at >= 0, "缺少／错序：" + fragment); }
}
function validate(s) {
  const context = body(s, "record_context_valid");
  for (const part of ["is_owner_thread()", "!disposed", "registry != nullptr", "!runtime_epoch_exhausted",
    "!generation_exhausted", "captured_epoch != 0", "captured_epoch == arena_runtime_id",
    "captured_generation != 0", "captured_epoch <= kV8TypedReceiverTokenMaxValue",
    "captured_generation <= kV8TypedReceiverTokenMaxValue"]) assert.ok(context.includes(part), part);
  const record = body(s, "resolve_record_pointer");
  ordered(record, ["record_context_valid(", "std::upper_bound(", "delta % sizeof(V8TypedObjectRecord)", "resolve_record_pointer_fields(", "RecordValidationStage::TOKEN_VALIDATED"]);
  assert.equal((record.match(/record_context_valid\(/g) || []).length, 1);
  const fields = body(s, "resolve_record_pointer_fields");
  assert.doesNotMatch(fields, /is_owner_thread\(/);
  for (const part of ["RecordValidationStage::FULL", "record_context_valid(", "RecordValidationStage::CALLBACK_VALIDATED",
    "record->opaque.generation != captured_generation", "record->native_destroyed.load(std::memory_order_acquire)",
    "record->opaque.owner_record != record", "record->opaque.registry != registry"]) assert.ok(fields.includes(part), part);
  const pair = body(s, "resolve_record_pointer_pair");
  ordered(pair, ["record_context_valid(", "second_captured_epoch != first_captured_epoch", "find_range(first_address)", "resolve_record_pointer_fields("]);
  for (const target of ["resolve_record_pointer_fields_to", "resolve_record_pointer_fields"]) {
    const calls = [...pair.matchAll(new RegExp("!" + target + "\\(([^;]+?)RecordValidationStage::TOKEN_VALIDATED\\)", "g"))];
    assert.deepEqual(calls.map(call => call[1].trim().split(",")[0]), ["first_candidate", "second_candidate"]);
  }
  assert.doesNotMatch(body(s, "resolve_trusted_record_pointer") + body(s, "resolve_trusted_record_pointer_after_callback_validation"), /TOKEN_VALIDATED/);
  ordered(body(s, "resolve_callback_slot"), ["callback_context_valid(", "callback_slot_membership.find(", "resolve_callback_slot_fields("]);
  assert.match(body(s, "resolve_trusted_callback_slot"), /callback_context_valid\(/);
  const callbackFields = body(s, "resolve_callback_slot_fields");
  assert.doesNotMatch(callbackFields, /is_owner_thread|callback_context_valid/);
  for (const part of ["candidate->owner != this", "candidate->tombstone", "captured_epoch != candidate->active_epoch",
    "candidate->identity.kind != expected_kind", "candidate->identity.role != expected_role"]) assert.ok(callbackFields.includes(part), part);
  ordered(body(s, "refresh_js_owned_node_state"), ["is_owner_thread()", "owns_record_address(", "refresh_js_owned_node_state_after_address_validation("]);
  ordered(body(s, "refresh_js_owned_node_state_after_address_validation"), ["opaque.runtime_id != token.runtime_epoch", "opaque.generation != token.generation", "query_and_apply_js_owned_node_state_in_valid_context("]);
  ordered(body(s, "query_and_apply_js_owned_node_state"), ["is_owner_thread()", "owns_record_address(", "query_and_apply_js_owned_node_state_in_valid_context("]);
  const query = body(s, "query_and_apply_js_owned_node_state_in_valid_context");
  assert.doesNotMatch(query, /is_owner_thread|owns_record/);
  ordered(query, ["native_destroyed.load(", "engine_object_host->query_binding_state(", "set_js_owned_node_attached_on_owner_thread("]);
  ordered(body(s, "allocate"), ["allocation_context_valid(", "allocate_in_valid_context("]);
  ordered(body(s, "construct_typed_object"), ["allocation_context_valid(", "allocate_in_valid_context(", "engine_object_host->construct_attached(", "publish_engine_identity_record("]);
  assert.doesNotMatch(body(s, "allocate_in_valid_context"), /allocation_context_valid\(/);
  for (const name of ["recordContextValidationCount", "callbackContextValidationCount", "allocationContextValidationCount",
    "nodeTokenValidationCount", "nodeColdValidationCount"]) assert.ok(s.includes(name), name);
}
validate(source);
let rejected = 0;
for (const [name, before, after] of [
  ["record_context_valid", "captured_generation != 0", "true"],
  ["record_context_valid", "captured_epoch <= kV8TypedReceiverTokenMaxValue", "true"],
  ["resolve_record_pointer_fields", "record->native_destroyed.load(std::memory_order_acquire)", "false"],
  ["resolve_record_pointer_fields", "record_context_valid(captured_epoch, captured_generation)", "true"],
  ["resolve_callback_slot_fields", "candidate->tombstone", "false"],
  ["resolve_record_pointer", "record_context_valid(captured_epoch, captured_generation)", "true"],
  ["construct_typed_object", "allocate_in_valid_context(", "allocate("],
  ["refresh_js_owned_node_state_after_address_validation", "query_and_apply_js_owned_node_state_in_valid_context(", "query_and_apply_js_owned_node_state("],
  ["resolve_record_pointer_pair", "RecordValidationStage::TOKEN_VALIDATED", "RecordValidationStage::CALLBACK_VALIDATED"],
]) {
  const original = body(source, name);
  const changed = name === "construct_typed_object"
    ? original.replaceAll("allocate_in_valid_context(", "allocate(")
    : original.replace(before, after);
  assert.notEqual(original, changed, name + " 变异锚点");
  assert.throws(() => validate(source.replace(original, changed)), name);
  ++rejected;
}
console.log("V8 分阶段单次上下文校验静态接线通过，" + rejected + "/9 破坏变异拒绝（非计时）。");
require("./v8-method-boundary-regression.cjs");
