"use strict";
// 锁住发布链的整步骤减法；不计时，不修改生命周期合同。
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."), read = p => fs.readFileSync(path.join(root, p), "utf8").replace(/\r/g, "");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const old = read("tests/fixtures/v8-wrapper-publication-baseline.cpp");
const take = (s, name) => {
  const matches = [...s.matchAll(new RegExp("^bool (?:V8TypedObjectArena::)?" + name + "\\([^]*?^\\}", "gmu"))];
  assert.ok(matches.length, name); return matches.at(-1)[0];
};
function verify(a, b) {
  assert.equal(take(a, "owns_record_address"), take(old, "owns_record_address"), "first/public membership remains unchanged");
  const owns = take(a, "owns_record");
  assert.match(owns, /#if GODOTTSX_NATIVE_CALL_SPEED\s+if \(address_proof != nullptr\) \{\s+return prove_callback_record_address\(record, address_proof, 0\);\s+\}\s+#endif\s+return owns_record_address\(record\);/u);
  for (const name of ["bind_wrapper", "keep_wrapper_strong", "retain_new_js_owned_node_for_js_turn"]) {
    const current = take(a, name), baseline = take(old, name);
    const anchor = "|| !record->active";
    if (name === "keep_wrapper_strong") {
      const strongPolicyBlock = `#if GODOTTSX_NATIVE_CALL_SPEED
  if (strong_non_ref_wrapper_policy &&
      record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
      !record->direct_ref_retained) {
    return true;
  }
#endif\n`;
      assert.ok(current.includes(strongPolicyBlock), "keep_wrapper_strong strong policy branch");
      assert.equal(current.slice(current.indexOf(anchor)).replace(strongPolicyBlock, ""), baseline.slice(baseline.indexOf(anchor)), name + " all dynamic/root/pressure side effects retained");
    } else if (name === "retain_new_js_owned_node_for_js_turn") {
      for (const part of [
        "!record->active ||",
        "record->finalization_complete",
        "if (record->node_state_journal_queued)",
        "retire_attached_node_journal_entries_on_pressure();",
      ]) assert.ok(current.includes(part), name + " missing " + part);
    } else {
      assert.equal(current.slice(current.indexOf(anchor)), baseline.slice(baseline.indexOf(anchor)), name + " all dynamic/root/pressure side effects retained");
    }
    if (name === "retain_new_js_owned_node_for_js_turn") {
      assert.match(current, /!js_turn_journal_active\(\) \|\| record == nullptr \|\|\s+!\(address_proof != nullptr\s+\? prove_callback_record_address\(record, address_proof, 0\)\s+: owns_record_address\(record\)\)/u);
    } else {
      assert.match(current, /!owns_record\(record\s+#if GODOTTSX_NATIVE_CALL_SPEED\s+, address_proof\s+#endif\s+\)/u);
    }
    assert.ok(current.indexOf("owns_record") < current.indexOf("record->active"));
  }
  const watch = take(b, "watch_v8_typed_object");
  assert.doesNotMatch(watch, /V8TypedCallbackAddressProof (?:local_)?address_proof;/u);
  assert.doesNotMatch(watch, /^\s+record\s*=(?!=)/mu);
  assert.equal((watch.match(/V8TypedObjectRecord \*record = opaque->owner_record;/gu) || []).length, 1);
  assert.match(watch, /bind_wrapper\(record, object\s+#if GODOTTSX_NATIVE_CALL_SPEED\s+, address_proof\s+#endif/u);
  assert.match(watch, /keep_wrapper_strong\(record\s+#if GODOTTSX_NATIVE_CALL_SPEED\s+, address_proof\s+#endif/u);
  assert.match(watch, /retain_new_js_owned_node_for_js_turn\(record, address_proof\)/u);
  const positions = ["bind_wrapper(", "keep_wrapper_strong(", "retain_new_js_owned_node_for_js_turn(", ".SetWeak("].map(s => watch.indexOf(s));
  assert.ok(positions.every((p, i) => p >= 0 && (!i || p > positions[i - 1])), "same original root order");
  assert.match(b, /#if GODOTTSX_NATIVE_CALL_SPEED\nbool watch_v8_typed_object\([^]*?v8::Local<v8::Object> object\) \{\n  V8TypedCallbackAddressProof address_proof;\n  return watch_v8_typed_object\(isolate, opaque, object, &address_proof\);\n\}\n#endif/u);
  const constructor = take(b, "bind_v8_typed_object_receiver");
  assert.equal((constructor.match(/V8TypedCallbackAddressProof address_proof;/gu) || []).length, 1);
  assert.match(constructor, /if \(arena != construction_arena\) address_proof = \{\};/u);
  assert.doesNotMatch(constructor.replace("if (arena != construction_arena) address_proof = {};", ""), /(?:static|thread_local) V8TypedCallbackAddressProof|address_proof\s*=/u);
  assert.match(constructor, /arena == nullptr \|\| !arena->owns_record\(record\s+#if GODOTTSX_NATIVE_CALL_SPEED\s+, &address_proof\s+#endif/u);
  assert.match(constructor, /watch_v8_typed_object\(isolate, opaque, receiver\s+#if GODOTTSX_NATIVE_CALL_SPEED\s+, &address_proof\s+#endif/u);
  assert.match(constructor, /const auto release_record = \[&\]\(\) \{\s+if \(arena != nullptr && record != nullptr && arena->owns_record\(record\)\) \{\s+\(void\)arena->dispose\(record\);/u);
  assert.match(constructor, /if \(!token_written \|\| !wrapper_watched \|\| record->js_object.IsEmpty\(\)\) \{\s+clear_v8_typed_object_token\(isolate, receiver\);\s+release_record\(\);/u);
  assert.doesNotMatch(b, /(?:static|thread_local) V8TypedCallbackAddressProof/u);
}
verify(arena, bindings);
const mutations = [
  ["a", "return prove_callback_record_address(record, address_proof, 0);", "return true;"],
  ["a", "return owns_record_address(record);", "return true;"],
  ["a", ", address_proof\n#endif\n          ) || !record->active", ", nullptr\n#endif\n          ) || !record->active"],
  ["a", "? prove_callback_record_address(record, address_proof, 0)\n          : owns_record_address(record)) || !record->active", "? true\n          : owns_record_address(record)) || !record->active"],
  ["a", "record->js_object.Reset(isolate, wrapper);", "// removed Global publication"],
  ["a", "if (record->ownership == V8TypedObjectOwnership::ENGINE_OWNED_OBJECT)", "if (false)"],
  ["a", "ref_transition_published.load(\n           std::memory_order_acquire)", "ref_transition_published.load(\n           std::memory_order_relaxed)"],
  ["a", "!record->active ||\n      record->finalization_complete", "false ||\n      record->finalization_complete"],
  ["a", "if (record->node_state_journal_queued)", "if (false)"],
  ["a", "retire_attached_node_journal_entries_on_pressure();", "// removed pressure"],
  ["b", "V8TypedCallbackAddressProof address_proof;", "static V8TypedCallbackAddressProof address_proof;"],
  ["b", "bind_wrapper(record, object\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , address_proof", "bind_wrapper(record, object\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , nullptr"],
  ["b", "keep_wrapper_strong(record\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , address_proof", "keep_wrapper_strong(record\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , nullptr"],
  ["b", "retain_new_js_owned_node_for_js_turn(record, address_proof)", "retain_new_js_owned_node_for_js_turn(record, nullptr)"],
  ["b", "V8TypedObjectRecord *record = opaque->owner_record;\n#if GODOTTSX_NATIVE_CALL_SPEED\n  // Constructor publication", "V8TypedObjectRecord *record = opaque->owner_record;\n  record = nullptr;\n#if GODOTTSX_NATIVE_CALL_SPEED\n  // Constructor publication"],
  ["b", "record != nullptr && arena->owns_record(record)", "record != nullptr && arena->owns_record(record, &address_proof)"],
  ["b", "watch_v8_typed_object(isolate, opaque, receiver\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , &address_proof", "watch_v8_typed_object(isolate, opaque, receiver\n#if GODOTTSX_NATIVE_CALL_SPEED\n          , nullptr"],
  ["b", "clear_v8_typed_object_token(isolate, receiver);\n    release_record();", "// removed rollback token\n    release_record();"],
];
for (const [file, from, to] of mutations) {
  const source = file === "a" ? arena : bindings;
  // Scope arena mutations to the actual publication functions, not earlier callers.
  let changed;
  if (file === "a") {
    const name = from.includes("Reset") ? "bind_wrapper" : from.includes("OWNED_OBJECT") || from.includes("ref_transition") ? "keep_wrapper_strong" : from.startsWith("return") ? "owns_record" : from.startsWith(", address_proof") ? "bind_wrapper" : "retain_new_js_owned_node_for_js_turn";
    const fragment = take(source, name); changed = source.replace(fragment, fragment.replace(from, to));
  } else if (from.includes("release_record") || from.includes("record != nullptr") || from.includes("opaque, receiver")) {
    const fragment = take(source, "bind_v8_typed_object_receiver"); changed = source.replace(fragment, fragment.replace(from, to));
  } else changed = source.replace(from, to);
  assert.notEqual(changed, source, from);
  assert.throws(() => verify(file === "a" ? changed : arena, file === "b" ? changed : bindings), from);
}
console.log("Wrapper publication source contract: 18/18 mutations rejected (non-timing).");
if (process.argv.includes("--compile")) require("./helpers/v8-wrapper-publication-fixture.cjs")();
