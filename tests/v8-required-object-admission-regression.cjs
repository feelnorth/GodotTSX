#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs
  .readFileSync(
    path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
    "utf8",
  )
  .replace(/\r/g, "");

const start = source.indexOf(
  "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(",
);
const end = source.indexOf("\n}\n\n_NO_INLINE_ void dispatch_v8_legacy_method_plan", start);
assert.ok(start >= 0 && end > start, "required-Object dispatch body must exist");
const body = source.slice(start, end + 3);

const singleAdmission = body.indexOf("resolve_v8_single_required_object_call(");
const pairAdmission = body.indexOf("resolve_v8_direct_object_tokens(");
assert.ok(
  singleAdmission >= 0,
  "required-Object dispatch must check single-Object pair admission first",
);
assert.ok(
  pairAdmission >= 0,
  "required-Object dispatch must retain the full multi-Object admission fallback",
);
assert.ok(
  singleAdmission < pairAdmission,
  "single-Object admission must precede the general multi-Object walk",
);

const registryHeader = fs
  .readFileSync(
    path.join(root, "native/godottsx_runtime/core/godottsx_typed_binding_registry.h"),
    "utf8",
  )
  .replace(/\r/g, "");

function verifyInitializedOutputContract(text, header) {
  const take = (name) => {
    const found = text.match(new RegExp("^" + name + "\\([^]*?^\\}", "mu"));
    assert.ok(found, name);
    return found[0];
  };
  const resolver = take("bool resolve_v8_direct_object_tokens");
  const ordinary = take(
    "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method",
  );
  const generated = take("void dispatch_v8_generated_required_object_method");
  assert.equal(
    (text.match(/\bresolve_v8_direct_object_tokens\s*\(/gu) || []).length,
    3,
    "private resolver has exactly two audited callers",
  );
  assert.match(
    resolver,
    /#if !GODOTTSX_NATIVE_CALL_SPEED\s+out_validated = GodotTSXValidatedObjectCall\(\);\s+#else[^]*?#endif/u,
  );
  assert.equal(
    (resolver.match(/out_validated = GodotTSXValidatedObjectCall\(\)/gu) || []).length,
    1,
  );
  assert.match(
    ordinary,
    /std::conditional_t<NativeSingleObject, std::nullptr_t,\s+GodotTSXValidatedObjectCall> direct_validated_storage\{\};/u,
  );
  assert.match(
    ordinary,
    /if constexpr \(!NativeSingleObject\) \{\s+direct_validated = &direct_validated_storage;/u,
  );
  assert.match(
    ordinary,
    /#else\s+ValidatedV8TypedReceiver direct_receiver;\s+GodotTSXValidatedObjectCall direct_validated_storage;\s+GodotTSXValidatedObjectCall \*direct_validated = &direct_validated_storage;\s+#endif/u,
  );
  assert.match(generated, /^  GodotTSXValidatedObjectCall validated_call;$/mu);
  assert.match(
    ordinary,
    /if \(!receiver_turn_pinned && !resolve_v8_direct_object_tokens\([^]*?throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u,
  );
  assert.match(
    generated,
    /if \(!receiver_turn_pinned &&[^]*?!resolve_v8_direct_object_tokens\([^]*?finish\(\);\s+return;/u,
  );
  for (const caller of [ordinary, generated]) {
    assert.doesNotMatch(
      caller,
      /(?:direct_validated|validated_call)(?:\.|->)method_call_kind\s*=/u,
    );
  }
  assert.match(
    resolver,
    /out_validated\.arguments\[0\] = make_validated_v8_object\(argument\);/u,
  );
  assert.match(
    resolver,
    /out_validated\.arguments\[index\] = make_validated_v8_object\(argument\);/u,
  );
  assert.equal(
    (resolver.match(/out_validated\.registry = out_receiver\.registry;/gu) || []).length,
    2,
  );
  assert.equal(
    (
      resolver.match(
        /out_validated\.receiver = make_validated_v8_object\(out_receiver\);/gu,
      ) || []
    ).length,
    2,
  );
  assert.match(
    resolver,
    /argument_count <= 0 \|\| argument_count > GODOTTSX_TYPED_MAX_ARGS/u,
  );
  assert.match(resolver, /argument\.registry != out_receiver\.registry/u);
  assert.match(
    header,
    /struct GodotTSXValidatedObjectCall \{[^]*?arguments\[GODOTTSX_TYPED_MAX_ARGS\];[^]*?method_call_kind =\s+GodotTSXTypedMethodCallKind::INSTANCE;/u,
  );
  assert.match(
    take("bool resolve_v8_typed_object_tokens"),
    /out_validated = GodotTSXValidatedObjectCall\(\);/u,
  );
}

verifyInitializedOutputContract(source, registryHeader);
const resolverStart = source.indexOf("bool resolve_v8_direct_object_tokens(");
const prefix = source.slice(0, resolverStart);
const tail = source.slice(resolverStart);
const mutations = [
  tail.replace("#if !GODOTTSX_NATIVE_CALL_SPEED", "#if GODOTTSX_NATIVE_CALL_SPEED"),
  tail.replace(
    "GodotTSXValidatedObjectCall direct_validated_storage;",
    "static GodotTSXValidatedObjectCall direct_validated_storage;",
  ),
  tail.replace(
    "GodotTSXValidatedObjectCall validated_call;",
    "static GodotTSXValidatedObjectCall validated_call;",
  ),
  tail.replace(
    "out_validated.arguments[0] = make_validated_v8_object(argument);",
    "// missing first argument",
  ),
  tail.replace(
    "out_validated.arguments[index] = make_validated_v8_object(argument);",
    "// missing later argument",
  ),
  tail.replace("out_validated.registry = out_receiver.registry;", "// missing registry"),
  tail.replace(
    "out_validated.receiver = make_validated_v8_object(out_receiver);",
    "// missing receiver",
  ),
  tail.replace("argument.registry != out_receiver.registry", "false"),
  tail + "\nvoid unaudited() { resolve_v8_direct_object_tokens(); }\n",
];
for (const changed of mutations) {
  assert.notEqual(changed, tail);
  assert.throws(() => verifyInitializedOutputContract(prefix + changed, registryHeader));
}
assert.throws(() =>
  verifyInitializedOutputContract(
    source,
    registryHeader.replace(
      "GodotTSXTypedMethodCallKind::INSTANCE;",
      "GodotTSXTypedMethodCallKind::STATIC;",
    ),
  ),
);

// 93.281 policy: required-Object calls keep callback-local pair proof + post-call
// validation without polluting the bounded turn-pin admission cache.
function verifyRequiredObjectRetentionPolicy(text) {
  const m = text.match(
    /^V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method\([^]*?^\}/mu,
  );
  assert.ok(m);
  const method = m[0];
  assert.match(method, /static_assert\(GODOTTSX_TYPED_MAX_ARGS\s*<=\s*32\s*[,)]/u);
  assert.match(method, /^\s*uint32_t argument_pin_attempt_mask = 0;$/mu);
  assert.doesNotMatch(
    method,
    /(?:static|thread_local)\s+uint32_t\s+argument_pin_attempt_mask/u,
  );
  assert.match(method, /^\s*receiver_turn_pinned = false;$/mu);
  assert.match(method, /refresh_v8_typed_node_tokens_after_native_call/u);
}

verifyRequiredObjectRetentionPolicy(source);
for (const [from, to] of [
  ["uint32_t argument_pin_attempt_mask = 0;", "static uint32_t argument_pin_attempt_mask = 0;"],
  ["GODOTTSX_TYPED_MAX_ARGS <= 32", "GODOTTSX_TYPED_MAX_ARGS <= 64"],
  ["  receiver_turn_pinned = false;\n  return dispatch_v8_method_post_call_strategy(", "  return dispatch_v8_method_post_call_strategy("],
  ["refresh_v8_typed_node_tokens_after_native_call", "removed_post_call_validation"],
]) {
  const mutated = source.replace(body, body.replace(from, to));
  assert.notEqual(mutated, source, from);
  assert.throws(() => verifyRequiredObjectRetentionPolicy(mutated), from);
}

if (process.argv.includes("--compile")) {
  require("./helpers/v8-object-call-initialization-fixture.cjs")();
}
require("./v8-callback-address-proof-regression.cjs");
require("./v8-required-object-native-transport-regression.cjs");
console.log(
  "V8 required-Object admission/initialized-output contract passed; 10/10 output and 4/4 retention-policy mutations rejected (non-timing).",
);
