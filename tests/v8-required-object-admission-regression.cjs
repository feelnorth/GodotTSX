#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = require("./helpers/v8-required-object-projection-source.cjs").restoreBindings(fs.readFileSync(
  path.join(
    root,
    "native",
    "godottsx_runtime",
    "backends",
    "v8",
    "v8_typed_bindings.cpp",
  ),
  "utf8",
).replace(/\r/g, ""));

const start = source.indexOf(
  "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(",
);
const end = source.indexOf(
  "\n}\n\n_NO_INLINE_ void dispatch_v8_legacy_method_plan",
  start,
);
assert.ok(start >= 0 && end > start, "required-Object dispatch body must exist");
const body = source.slice(start, end + 3);

const pinAdmission = body.indexOf(
  "resolve_pinned_receiver_after_callback_validation(",
);
const pairAdmission = body.indexOf("resolve_v8_direct_object_tokens(");
assert.ok(
  pinAdmission >= 0,
  "required-Object dispatch must attempt the existing turn-pin admission",
);
assert.ok(
  pairAdmission >= 0,
  "required-Object dispatch must retain the full pair admission fallback",
);
assert.ok(
  pinAdmission < pairAdmission,
  "pinned receiver admission must precede the full receiver+argument pair walk",
);
assert.match(
  body,
  /resolve_record_pointer\([\s\S]*?OBJECT_ARGUMENT/u,
  "pinned admission must still validate every Object argument independently",
);

const registryHeader = fs.readFileSync(path.join(root,
  "native/godottsx_runtime/core/godottsx_typed_binding_registry.h"), "utf8");
function verifyInitializedOutputContract(text, header) {
  const take = name => {
    const found = text.match(new RegExp("^" + name + "\\([^]*?^\\}", "mu"));
    assert.ok(found, name); return found[0];
  };
  const resolver = take("bool resolve_v8_direct_object_tokens");
  const ordinary = take("V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method");
  const generated = take("void dispatch_v8_generated_required_object_method");
  assert.equal((text.match(/\bresolve_v8_direct_object_tokens\s*\(/gu) || []).length, 3,
    "private resolver has exactly two audited callers");
  assert.match(resolver, /#if !GODOTTSX_NATIVE_CALL_SPEED\s+out_validated = GodotTSXValidatedObjectCall\(\);\s+#else[^]*?#endif/u);
  assert.equal((resolver.match(/out_validated = GodotTSXValidatedObjectCall\(\)/gu) || []).length, 1);
  assert.match(ordinary, /std::conditional_t<NativeSingleObject, std::nullptr_t,\s+GodotTSXValidatedObjectCall> direct_validated_storage\{\};/u);
  assert.match(ordinary, /if constexpr \(!NativeSingleObject\) \{\s+direct_validated = &direct_validated_storage;/u);
  assert.match(ordinary, /#else\s+GodotTSXValidatedObjectCall direct_validated_storage;\s+GodotTSXValidatedObjectCall \*direct_validated = &direct_validated_storage;\s+#endif/u);
  assert.match(generated, /^  GodotTSXValidatedObjectCall validated_call;$/mu);
  assert.match(ordinary, /if \(!receiver_turn_pinned && !resolve_v8_direct_object_tokens\([^]*?throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u);
  assert.match(generated, /if \(!receiver_turn_pinned &&[^]*?!resolve_v8_direct_object_tokens\([^]*?finish\(\);\s+return;/u);
  for (const caller of [ordinary, generated]) assert.doesNotMatch(caller, /(?:direct_validated|validated_call)(?:\.|->)method_call_kind\s*=/u);
  assert.match(resolver, /out_validated\.arguments\[0\] = make_validated_v8_object\(argument\);/u);
  assert.match(resolver, /out_validated\.arguments\[index\] = make_validated_v8_object\(argument\);/u);
  assert.equal((resolver.match(/out_validated\.registry = out_receiver\.registry;/gu) || []).length, 2);
  assert.equal((resolver.match(/out_validated\.receiver = make_validated_v8_object\(out_receiver\);/gu) || []).length, 2);
  assert.match(resolver, /argument_count <= 0 \|\| argument_count > GODOTTSX_TYPED_MAX_ARGS/u);
  assert.match(resolver, /argument\.registry != out_receiver\.registry/u);
  assert.match(header, /struct GodotTSXValidatedObjectCall \{[^]*?arguments\[GODOTTSX_TYPED_MAX_ARGS\];[^]*?method_call_kind =\s+GodotTSXTypedMethodCallKind::INSTANCE;/u);
  assert.match(take("bool resolve_v8_typed_object_tokens"), /out_validated = GodotTSXValidatedObjectCall\(\);/u);
}
verifyInitializedOutputContract(source, registryHeader);
const resolverStart = source.indexOf("bool resolve_v8_direct_object_tokens(");
const prefix = source.slice(0, resolverStart), tail = source.slice(resolverStart);
const mutations = [
  tail.replace("#if !GODOTTSX_NATIVE_CALL_SPEED", "#if GODOTTSX_NATIVE_CALL_SPEED"),
  tail.replace("GodotTSXValidatedObjectCall direct_validated_storage;", "static GodotTSXValidatedObjectCall direct_validated_storage;"),
  tail.replace("GodotTSXValidatedObjectCall validated_call;", "static GodotTSXValidatedObjectCall validated_call;"),
  tail.replace("out_validated.arguments[0] = make_validated_v8_object(argument);", "// missing first argument"),
  tail.replace("out_validated.arguments[index] = make_validated_v8_object(argument);", "// missing later argument"),
  tail.replace("out_validated.registry = out_receiver.registry;", "// missing registry"),
  tail.replace("out_validated.receiver = make_validated_v8_object(out_receiver);", "// missing receiver"),
  tail.replace("argument.registry != out_receiver.registry", "false"),
  tail + "\nvoid unaudited() { resolve_v8_direct_object_tokens(); }\n",
];
for (const changed of mutations) { assert.notEqual(changed, tail); assert.throws(() => verifyInitializedOutputContract(prefix + changed, registryHeader)); }
assert.throws(() => verifyInitializedOutputContract(source, registryHeader.replace(
  "GodotTSXTypedMethodCallKind::INSTANCE;", "GodotTSXTypedMethodCallKind::STATIC;")));

// This is callback-local attempt bookkeeping, not a cached liveness proof or
// another root. Only a completed first attempt may suppress the duplicate at
// the common tail. Partial pin admission keeps the original full fallback.
function bracedBody(text, marker) {
  const begin = text.indexOf(marker);
  assert.ok(begin >= 0, marker);
  const open = text.indexOf("{", begin);
  let depth = 0;
  for (let index = open; index < text.length; ++index) {
    if (text[index] === "{") ++depth;
    else if (text[index] === "}" && --depth === 0) {
      return { text: text.slice(open, index + 1), begin, end: index + 1 };
    }
  }
  assert.fail(marker + " body");
}
function verifyLocalArgumentPinAttemptContract(text) {
  const method = bracedBody(text,
    "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(").text;
  const speedBegin = method.indexOf("#if GODOTTSX_NATIVE_CALL_SPEED", method.indexOf("bool receiver_turn_pinned = false;"));
  const speedEnd = method.indexOf("#endif", speedBegin);
  assert.ok(speedBegin >= 0 && speedEnd > speedBegin);
  const admission = method.slice(speedBegin, speedEnd);
  assert.match(admission, /static_assert\(GODOTTSX_TYPED_MAX_ARGS\s*<=\s*32\s*[,)]/u,
    "the local unsigned mask must cover every legal argument index");
  assert.match(admission, /^\s*uint32_t argument_pin_attempt_mask = 0;$/mu,
    "attempt state must be a fresh callback-local zeroed mask");
  assert.doesNotMatch(admission, /(?:static|thread_local)\s+uint32_t\s+argument_pin_attempt_mask/u);
  const receiverAdmission = bracedBody(admission, "if (receiver_turn_pinned)");
  const firstAttempt = bracedBody(receiverAdmission.text, "if (!argument_turn_pinned)").text;
  assert.match(firstAttempt,
    /pin_record_for_js_turn\(\s*direct_argument_tokens\[index\],\s*argument\.record,\s*V8TypedResolveRole::OBJECT_ARGUMENT,\s*&address_proof,\s*uint32_t\(index \+ 1\)\);/u,
    "the original independently admitted argument must still be pinned first");
  const bit = String.raw`(?:uint32_t\(1\)|1u)\s*<<\s*index`;
  const mark = new RegExp(String.raw`argument_pin_attempt_mask\s*\|=\s*\(?${bit}\)?\s*;`, "u");
  assert.match(firstAttempt, mark,
    "only an actual first attempt records this argument index");
  assert.ok(firstAttempt.indexOf("pin_record_for_js_turn(") <
      firstAttempt.search(mark), "record an attempt only after its call returns");
  assert.equal((method.match(/argument_pin_attempt_mask\s*\|=/gu) || []).length, 1,
    "no already-pinned or unaudited branch may publish an attempt bit");
  const reset = /if \(!receiver_turn_pinned\)\s*(?:\{\s*)?argument_pin_attempt_mask = 0;/u;
  assert.match(admission, reset,
    "partial pin admission must invalidate all local attempt bits before fallback");
  assert.ok(admission.search(reset) >= receiverAdmission.end,
    "reset must follow the whole receiver-pin parameter admission loop");
  assert.equal((method.match(/argument_pin_attempt_mask\s*=\s*0;/gu) || []).length, 2,
    "zero only at callback entry and after unsuccessful receiver-pin admission");
  const tail = method.slice(method.indexOf("if (!receiver_turn_pinned && !resolve_v8_direct_object_tokens("));
  assert.match(tail, new RegExp(String.raw`if \(direct_argument_tokens\[index\]\.arena == receiver_token\.arena\s*&&\s*\(argument_pin_attempt_mask\s*&\s*\(${bit}\)\)\s*==\s*0\)\s*\{\s*receiver_token\.arena->pin_record_for_js_turn\(\s*direct_argument_tokens\[index\],\s*direct_argument_tokens\[index\]\.candidate,\s*V8TypedResolveRole::OBJECT_ARGUMENT,\s*&address_proof,\s*uint32_t\(index \+ 1\)\);`, "u"),
    "the tail must retain pin admission exactly for same-arena unattempted arguments");
  assert.match(tail, /if \(!receiver_turn_pinned\)\s*\{\s*receiver_turn_pinned = receiver_token\.arena->pin_record_for_js_turn\(/u,
    "receiver and full-resolver fallback pin attempts remain unchanged");
  assert.match(tail, /direct_required_object_thunk\(\*direct_validated\)[^]*?refresh_v8_typed_node_tokens_after_native_call\(/u,
    "the attempt mask must not replace native dispatch or post-call validation");
}
verifyLocalArgumentPinAttemptContract(source);
const attemptSource = bracedBody(source,
  "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(").text;
const bitSpelling = attemptSource.match(/argument_pin_attempt_mask\s*\|=\s*([^;]+);/u)[1];
const markedAttempt = attemptSource.match(/(receiver_token\.arena->pin_record_for_js_turn\(\s*direct_argument_tokens\[index\],\s*argument\.record,\s*V8TypedResolveRole::OBJECT_ARGUMENT,\s*&address_proof,\s*uint32_t\(index \+ 1\)\);)\s*(argument_pin_attempt_mask\s*\|=\s*[^;]+;)/u);
assert.ok(markedAttempt, "the production first attempt and mark must be adjacent");
const localAttemptMutations = [
  ["persistent mask", attemptSource.replace("uint32_t argument_pin_attempt_mask = 0;", "static uint32_t argument_pin_attempt_mask = 0;")],
  ["unchecked width", attemptSource.replace(/GODOTTSX_TYPED_MAX_ARGS\s*<=\s*32/u, "GODOTTSX_TYPED_MAX_ARGS <= 64")],
  ["missing first attempt", attemptSource.replace(markedAttempt[1], "// removed first argument pin")],
  ["missing attempt mark", attemptSource.replace(markedAttempt[2], "// removed attempt mark")],
  ["mark before first call", attemptSource.replace(markedAttempt[0], markedAttempt[2] + "\n" + markedAttempt[1])],
  ["wrong argument bit", attemptSource.replace(bitSpelling, bitSpelling.replace(/index/u, "0"))],
  ["missing partial reset", attemptSource.replace(/if \(!receiver_turn_pinned\)\s*(?:\{\s*)?argument_pin_attempt_mask = 0;/u, "// removed partial-admission reset")],
  ["inverted partial reset", attemptSource.replace(/if \(!receiver_turn_pinned\)(\s*(?:\{\s*)?argument_pin_attempt_mask = 0;)/u, "if (receiver_turn_pinned)$1")],
  ["inverted tail mask", attemptSource.replace(/(argument_pin_attempt_mask\s*&\s*\((?:uint32_t\(1\)|1u)\s*<<\s*index\)\)\s*)==\s*0/u, "$1!= 0")],
  ["tail skips arena proof", attemptSource.replace(/direct_argument_tokens\[index\]\.arena == receiver_token\.arena\s*&&\s*\(argument_pin_attempt_mask/u, "true && (argument_pin_attempt_mask")],
  ["tail allows either predicate", attemptSource.replace(/(direct_argument_tokens\[index\]\.arena == receiver_token\.arena\s*)&&\s*(\(argument_pin_attempt_mask)/u, "$1|| $2")],
  ["removed post-call proof", attemptSource.replace("refresh_v8_typed_node_tokens_after_native_call(", "removed_post_call_validation(")],
];
for (const [name, changed] of localAttemptMutations) {
  assert.notEqual(changed, attemptSource, name + " mutation must alter source");
  assert.throws(() => verifyLocalArgumentPinAttemptContract(source.replace(attemptSource, changed)),
    name + " must be rejected");
}
if (process.argv.includes("--compile")) {
  require("./helpers/v8-object-call-initialization-fixture.cjs")();
  require("./helpers/v8-required-object-pin-attempt-fixture.cjs")();
}
require("./v8-callback-address-proof-regression.cjs");
require("./v8-required-object-native-transport-regression.cjs");
console.log("V8 required-Object admission/initialized-output contract passed; original 10/10 and local-attempt 12/12 mutations rejected (non-timing).");
