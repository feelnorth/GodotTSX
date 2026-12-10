"use strict";
// 当前源码共享准入义务；不依赖反向补丁链，不读取业务时钟。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r/g, "");
const files = {
  b: "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  a: "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp",
  h: "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h",
};

function take(s, name) {
  const m = s.match(
    new RegExp(
      "^(?:_(?:NO|FORCE)_INLINE_ )?(?:bool |void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?" +
        name +
        "\\([^]*?^\\}",
      "mu",
    ),
  );
  assert.ok(m, name);
  return m[0];
}

function verify(bRaw, aRaw, h) {
  const a = profile(aRaw, true).source;
  const b = profile(bRaw, true).source;
  const record = h.match(/^struct V8TypedObjectRecord \{[^]*?^\};/mu);
  assert.ok(record);
  assert.doesNotMatch(record[0], /cached_node_name/u);
  assert.match(record[0], /\bbool recycle_requested = false;/u);

  const pin = take(a, "turn_pin_matches_admitted_record");
  assert.match(
    pin,
    /return js_turn_depth != 0 && !record->finalization_complete &&\s+record->receiver_turn_pin_queued &&\s+record->receiver_turn_pin_runtime_id == captured_epoch &&\s+record->receiver_turn_pin_generation == captured_generation;/u,
  );
  assert.doesNotMatch(
    pin,
    /is_owner_thread\(|receiver_turn_pin_valid\(|resolve_|pin_record_for_js_turn\(|\.store\(|\.fetch_|compare_exchange|new |static |thread_local/u,
  );
  const privatePart = h.slice(h.indexOf("private:", h.indexOf("class V8TypedObjectArena {")));
  assert.match(
    privatePart,
    /bool turn_pin_matches_admitted_record\(/u,
    "pin-only helper must be private",
  );
  assert.match(
    h,
    /struct V8TypedCallPinDisposition \{\s+bool first = false;\s+bool second = false;\s*\};/u,
  );

  const receiver = take(a, "resolve_record_pointer_after_callback_validation");
  assert.match(receiver, /if \(out_turn_pinned != nullptr\) \*out_turn_pinned = false;/u);
  assert.match(
    receiver,
    /if \(!resolve_record_pointer_fields\([^]*?RecordValidationStage::TOKEN_VALIDATED\)\) return false;\s+if \(out_turn_pinned != nullptr\) \{\s+\*out_turn_pinned = turn_pin_matches_admitted_record\(/u,
  );
  assert.match(
    receiver,
    /generation_exhausted \|\|[^]*?captured_epoch != arena_runtime_id[^]*?captured_generation > kV8TypedReceiverTokenMaxValue[^]*?owns_record_address\(candidate\)/u,
  );

  const pair = take(a, "resolve_record_pointer_pair_impl");
  assert.match(pair, /if \(pin_disposition != nullptr\) \*pin_disposition = V8TypedCallPinDisposition\(\);/u);
  assert.match(
    pair,
    /\*out_first = first;\s+\*out_second = second;[^]*?pin_disposition->first = turn_pin_matches_admitted_record\(\s*first_candidate, first_captured_epoch, first_captured_generation\);\s+pin_disposition->second = turn_pin_matches_admitted_record\(\s*second_candidate, second_captured_epoch, second_captured_generation\);/u,
  );

  const native = take(b, "v8_signature_native_method_call_impl");
  assert.doesNotMatch(
    native,
    /resolve_pinned_receiver_after_callback_validation\(/u,
    "no speculative admission before conversion",
  );
  assert.equal(
    (native.match(/resolve_record_pointer_after_callback_validation\(/gu) || []).length,
    1,
  );
  assert.match(native, /receiver, &address_proof, 0, &receiver_turn_pinned\)\) \{/u);
  assert.ok(
    native.indexOf("snapshot_v8_signature_arguments<") <
      native.indexOf("resolve_record_pointer_after_callback_validation("),
  );
  assert.match(
    native,
    /if \(frame && frame->reentered\) \{[^]*?snapshot_v8_native_method_entry\(args, revalidated_entry\)[^]*?revalidated_entry\.runtime_epoch != method_entry\.runtime_epoch[^]*?address_proof = V8TypedCallbackAddressProof\(\);/u,
  );

  const single = take(b, "resolve_v8_single_required_object_call");
  const inputs = take(b, "resolve_v8_single_required_object_inputs");
  assert.match(inputs, /argument_token\.arena != receiver_token\.arena/u);
  assert.match(
    inputs,
    /if \(!receiver_token\.arena->resolve_record_pointer_pair\([^]*?argument, &address_proof, nullptr, callback_context\)\) return false;/u,
  );
  assert.match(single, /out_validated\.arguments\[0\] = make_validated_v8_object\(argument\);/u);
  for (const part of [single, inputs]) {
    assert.doesNotMatch(
      part,
      /resolve_pinned_|receiver_turn_pin_valid\(|class_id !=|ScopedV8Fused|refresh_|static |thread_local/u,
    );
  }

  const ordinary = take(b, "try_v8_direct_required_object_method");
  assert.match(
    ordinary,
    /bool single_object_admitted = false;\s+if \(argument_count == 1\) \{/u,
  );
  assert.match(
    ordinary,
    /if \(!single_object_admitted\) \{\s+throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u,
  );
}

const initial = Object.fromEntries(
  Object.entries(files).map(([key, file]) => [key, read(file)]),
);
verify(initial.b, initial.a, initial.h);
const mutations = [
  ["a", "return js_turn_depth != 0 && !record->finalization_complete &&", "return true &&"],
  ["a", "record->receiver_turn_pin_runtime_id == captured_epoch &&", "true &&"],
  ["a", "record->receiver_turn_pin_generation == captured_generation;", "true;"],
  ["a", "if (out_turn_pinned != nullptr) *out_turn_pinned = false;", "// missing failed-output reset"],
  ["a", "RecordValidationStage::TOKEN_VALIDATED)) return false;", "RecordValidationStage::TOKEN_VALIDATED)) return true;"],
  ["a", "pin_disposition->first = turn_pin_matches_admitted_record(", "pin_disposition->second = turn_pin_matches_admitted_record("],
  ["b", "receiver, &address_proof, 0, &receiver_turn_pinned)", "receiver, &address_proof, 0, nullptr)"],
  ["b", "if (frame && frame->reentered)", "if (false)"],
  ["b", "bool single_object_admitted = false;\n  if (argument_count == 1) {", "bool single_object_admitted = false;\n  if (argument_count <= 1) {"],
  ["b", "if (!single_object_admitted) {\n      throw_typed_error(", "if (false) {\n      throw_typed_error("],
  ["b", "argument, &address_proof, nullptr, callback_context)) return false;", "argument, &address_proof, nullptr, callback_context)) return true;"],
  ["h", "  v8::Global<v8::Object> js_object;", "  v8::Global<v8::Object> js_object;\n  v8::Global<v8::String> cached_node_name;"],
  ["h", "  bool recycle_requested = false;", ""],
];
for (const [key, from, to] of mutations) {
  const fragment =
    key === "b" && from === "receiver, &address_proof, 0, &receiver_turn_pinned)"
      ? definition(
          initial.b,
          "template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl(",
        )
      : key === "a" && from === "RecordValidationStage::TOKEN_VALIDATED)) return false;"
      ? definition(
          initial.a,
          "bool V8TypedObjectArena::resolve_record_pointer_after_callback_validation(",
        )
      : initial[key];
  const changed = initial[key].replace(fragment, fragment.replace(from, to));
  assert.notEqual(changed, initial[key], from);
  assert.throws(
    () =>
      verify(
        key === "b" ? changed : initial.b,
        key === "a" ? changed : initial.a,
        key === "h" ? changed : initial.h,
      ),
    from,
  );
}
console.log("共享对象一次准入：当前源码义务通过，13项破坏变异拒绝；不计时。");
