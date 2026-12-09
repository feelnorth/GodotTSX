"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const root = path.resolve(__dirname, "../native/godottsx_runtime/backends/v8");
const read = name => fs.readFileSync(path.join(root, name), "utf8").replace(/\r/g, "");
const raw = "destroy_validated_raw_engine_record_on_owner_thread";
const explicit = "explicitly_destroy_validated_raw_engine_record_on_owner_thread";
const dispose = "dispose_validated_receiver";
const free = "v8_free_direct_typed_godot_object";
const tombstone = "tombstone_host_binding_before_release";

function take(source, name) {
  const prefix = name === free ? "void " : "V8TypedObjectArena::";
  const pattern = new RegExp("^.*" + prefix + name + "\\([^;]*?\\{[^]*?^\\}", "mu");
  const match = source.match(pattern);
  assert.ok(match, name);
  return match[0];
}

function order(source, parts) {
  let position = 0;
  for (const part of parts) {
    const at = source.indexOf(part, position);
    assert.ok(at >= 0, part);
    position = at + part.length;
  }
}

function verify(binding, arena, header) {
  const stage = header.indexOf("enum class RawDestroyAdmission");
  assert.equal([...header.slice(0, stage).matchAll(/^\s*(private|public|protected):/gmu)].at(-1)?.[1], "private");
  assert.match(header, /enum class RawDestroyAdmission : uint8_t \{ FULL, EXPLICIT_RECEIVER \};/u);
  assert.match(header, /RawDestroyAdmission admission = RawDestroyAdmission::FULL/u);
  assert.equal((header.match(/\bRawDestroyAdmission\b/gu) || []).length, 3);

  for (const speed of [false, true]) {
    const a = profile(arena, speed).source;
    const b = profile(binding, speed).source;
    const admission = take(a, dispose);
    const transaction = take(a, raw);
    const callback = take(b, free);
    const publisher = take(a, explicit);
    order(admission, ["record->opaque.generation != captured_generation", "record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT",
      "return V8ImmediateDisposalResult::REF_COUNTED", ...(speed ? ["record->finalization_complete ||", "record->host_object_key !="] : []),
      explicit + "(", "return V8ImmediateDisposalResult::COMMITTED;"]);
    order(transaction, ["tombstone_host_binding_before_release(", "engine_object_host->destroy(", "const bool destruction_cancelled",
      "if (destruction_cancelled)", "wrapper->SetAlignedPointerInInternalField(0, " + (speed ? "locator" : "record") + ");",
      "(void)rollback_signal_disconnect_transaction(", "return false;", "record->js_object.Reset();", "record->opaque.engine_object_ptr = nullptr;"]);
    assert.match(take(a, tombstone), /clear_published_receiver_token\([^]*?record->native_destroyed\.store\(true[^]*?record->active = false;/u);
    if (speed) {
      assert.match(publisher, /true\s*, RawDestroyAdmission::EXPLICIT_RECEIVER, callback_scope/u);
      assert.equal((a.match(/explicitly_destroy_validated_raw_engine_record_on_owner_thread\(/gu) || []).length, 2);
      assert.equal((a.match(/, RawDestroyAdmission::EXPLICIT_RECEIVER\b/gu) || []).length, 1);
      order(transaction, ["if (admission != RawDestroyAdmission::EXPLICIT_RECEIVER)", "ownership_allows_destroy",
        "else if (!explicit_destroy ||", "record->native_destroyed.load(std::memory_order_acquire)", "return false;"]);
      assert.doesNotMatch(transaction, /clear_published_receiver_token\(record\)/u);
      assert.doesNotMatch(callback, /tombstone_v8_typed_object_token\(/u);
      assert.match(callback, /arena->drain_native_destroy_queue_if_threshold_reached\(\)/u);
    } else {
      assert.match(transaction, /clear_published_receiver_token\(record\)/u);
      assert.match(callback, /tombstone_v8_typed_object_token\(isolate, receiver\)/u);
    }
  }
}

function run() {
  const sources = { binding: read("v8_typed_bindings.cpp"), arena: read("v8_typed_object_arena.cpp"), header: read("v8_typed_object_arena.h") };
  verify(sources.binding, sources.arena, sources.header);
  const cases = [
    ["arena", dispose, "record->finalization_complete ||", ""],
    ["arena", dispose, "record->host_object_key !=", "record->host_object_key =="],
    ["arena", explicit, ", RawDestroyAdmission::EXPLICIT_RECEIVER", ", RawDestroyAdmission::FULL"],
    ["arena", raw, "if (admission != RawDestroyAdmission::EXPLICIT_RECEIVER)", "if (false)"],
    ["arena", raw, "else if (!explicit_destroy ||\n      record->native_destroyed.load(std::memory_order_acquire))", "else if (!explicit_destroy)"],
    ["arena", raw, "  record->js_object.Reset();", "  clear_published_receiver_token(record);\n  record->js_object.Reset();"],
    ["binding", free, "arena->drain_native_destroy_queue_if_threshold_reached();", "arena->drain_gc_queue_at_safepoint();"],
    ["arena", raw, "  tombstone_host_binding_before_release(record);", "  removed(record);"],
    ["arena", raw, "wrapper->SetAlignedPointerInInternalField(0, record);", "removed();"],
    ["arena", raw, "wrapper->SetAlignedPointerInInternalField(0, locator);", "removed();"],
    ["arena", raw, "(void)rollback_signal_disconnect_transaction(", "(void)removed_rollback("],
    ["arena", raw, "  record->js_object.Reset();", ""],
    ["arena", tombstone, "record->native_destroyed.store(true", "record->native_destroyed.store(false"],
    ["binding", free, "  (void)arena->drain_native_destroy_queue_if_threshold_reached();", "  tombstone_v8_typed_object_token(isolate, receiver);\n  (void)arena->drain_native_destroy_queue_if_threshold_reached();"],
    ["header", null, "admission = RawDestroyAdmission::FULL", "admission = RawDestroyAdmission::EXPLICIT_RECEIVER"],
    ["header", null, "  enum class RawDestroyAdmission", "public:\n  enum class RawDestroyAdmission"],
    ["header", null, "FULL, EXPLICIT_RECEIVER };", "FULL, EXPLICIT_RECEIVER };\n  RawDestroyAdmission saved_admission;"],
    ["arena", dispose, "record->ownership == V8TypedObjectOwnership::REF_COUNTED_OBJECT", "false"],
  ];
  for (const [file, name, from, to] of cases) {
    const fragment = name ? take(sources[file], name) : sources[file];
    assert.ok(fragment.includes(from), from);
    const changed = {...sources, [file]: sources[file].replace(fragment, () => fragment.replace(from, to))};
    assert.throws(() => verify(changed.binding, changed.arena, changed.header), {code:"ERR_ASSERTION"}, from);
  }
  console.log("Explicit destruction admission, rollback and wrapper retirement passed (" + cases.length + " negative controls).");
  return sources;
}
module.exports = { run, verify, profile, take };
if (require.main === module) {
  run();
  if (process.argv.includes("--compile")) require("./helpers/v8-raw-destroy-once-fixture.cjs")();
}
