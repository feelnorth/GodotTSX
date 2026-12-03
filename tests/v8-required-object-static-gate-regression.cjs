"use strict";

// The generated one-required-Object callbacks already prove their immutable
// shape. This gate must remove only the repeated metadata branch, while the
// dynamic lifetime, ABA, class, ptrcall and post-call checks remain present.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
).replace(/\r/g, "");

function section(startMarker, endMarker) {
  const start = source.lastIndexOf(startMarker);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `missing source end marker: ${endMarker}`);
  return source.slice(start, end);
}

const required = section(
  "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(",
  "\n_NO_INLINE_ void dispatch_v8_legacy_method_plan(",
);
const staticBranch = required.slice(
  required.indexOf("if constexpr (NativeSingleObject)"),
  required.indexOf("} else {", required.indexOf("if constexpr (NativeSingleObject)")),
);
assert.match(staticBranch, /method_data\.native_plan == nullptr/);
assert.match(staticBranch, /argument_count != 1/);
assert.doesNotMatch(staticBranch, /direct_required_object_thunk/);
assert.match(required, /method_data\.direct_required_object_thunk == nullptr/);
assert.match(required, /method_data\.required_argument_count <= 0/);
for (const safetyStep of [
  "resolve_v8_single_required_object_raw_inputs",
  "resolve_v8_single_required_object_call",
  "accept_strong_non_ref_object_after_native_call",
  "refresh_v8_typed_node_tokens_after_native_call",
  "StaticRawEncoder(*method_data.native_plan",
]) {
  assert.match(required, new RegExp(safetyStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

const entry = section(
  "dispatch_v8_direct_typed_method_entry_impl(\n    const v8::FunctionCallbackInfo",
  "\n#if JSBRADGE_NATIVE_CALL_SPEED\n_NO_INLINE_ void dispatch_v8_direct_typed_method_entry(",
);
assert.match(
  entry,
  /method_data\.native_plan != nullptr &&\n\s+\(StaticRawEncoder != nullptr \|\|/,
);
assert.match(entry, /method_data\.direct_required_object_thunk != nullptr/);

const negative = entry.replace("StaticRawEncoder != nullptr ||", "StaticRawEncoder != nullptr &&");
assert.notEqual(negative, entry);
assert.doesNotMatch(
  negative,
  /method_data\.native_plan != nullptr &&\n\s+\(StaticRawEncoder != nullptr \|\|/,
);

console.log(JSON.stringify({
  passed: true,
  staticGeneratedEntry: "immutable native-entry table",
  removed: ["static required-object thunk-null gate", "static required-argument-count gate"],
  retained: ["native plan guard", "argc guard", "token/ABA admission", "class compatibility", "post-call liveness"],
  formalBenchmark: false,
  timingCollected: false,
}));
