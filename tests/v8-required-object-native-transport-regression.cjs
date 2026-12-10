"use strict";
// 当前源码 required-Object 共享原生传输验证；全 57 条 / 7 签名接线及破坏变异。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r/g, "");
const baseline = JSON.parse(
  read("tests/fixtures/v8-required-object-native-transport-baseline.json"),
);
const expectedRaw = new Set(baseline.methods.map((m) => m.classId + ":" + m.methodId));
const paths = {
  b: "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  g: "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
  e: "native/godottsx_runtime/generated/godot_v8_native_method_entries.inc",
};

function body(s, name) {
  const re = new RegExp(
    "^(?:_(?:NO|FORCE)_INLINE_ )?(?:void|bool|v8::FunctionCallback|V8DirectRequiredObjectDispatchResult) " +
      name +
      "\\(",
    "gm",
  );
  for (const match of s.matchAll(re)) {
    const start = match.index;
    const open = s.indexOf("{", start);
    const semi = s.indexOf(";", start);
    if (open < 0 || (semi >= 0 && semi < open)) continue;
    let depth = 0;
    for (let i = open; i < s.length; i++) {
      if (s[i] === "{") depth++;
      else if (s[i] === "}" && --depth === 0) return s.slice(start, i + 1);
    }
  }
  assert.fail("找不到实际定义：" + name);
}

function verify({ b, g, e }) {
  const speed = profile(b, true).source;
  const compact = profile(b, false).source;
  const required = body(speed, "try_v8_direct_required_object_method");
  const requiredCompact = body(compact, "try_v8_direct_required_object_method");
  const entry = body(speed, "dispatch_v8_direct_typed_method_entry_impl");
  const callback = body(speed, "v8_required_object_native_method_call");

  assert.match(required, /constexpr bool use_native_transport = NativeSingleObject;/u);
  assert.match(
    required,
    /std::conditional_t<NativeSingleObject, std::nullptr_t,\s+GodotTSXValidatedObjectCall> direct_validated_storage\{\};/u,
  );
  assert.equal((required.match(/if constexpr \(!NativeSingleObject\)/gu) || []).length, 2);
  assert.match(
    requiredCompact,
    /GodotTSXValidatedObjectCall direct_validated_storage;\s+GodotTSXValidatedObjectCall \*direct_validated = &direct_validated_storage;/u,
  );
  assert.match(
    required,
    /if constexpr \(NativeSingleObject\) \{\s+single_object_admitted = resolve_v8_single_required_object_raw_inputs\([^]*?\} else \{\s+single_object_admitted = resolve_v8_single_required_object_call\(/u,
  );
  assert.match(
    required,
    /if \(!single_object_admitted\) \{\s+throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u,
  );
  assert.match(
    required,
    /if constexpr \(use_native_transport\) \{[^]*?raw_encoder\(\*method_data\.native_plan,\s+dispatch_registry, receiver_token\.candidate, direct_argument_tokens\[0\]\.candidate\);[^]*?\} else\s+\{\s+native_dispatched = method_data\.direct_required_object_thunk\(\*direct_validated\);\s+\}/u,
  );
  assert.match(
    required,
    /if \(!native_dispatched\) \{\s+return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\s+\}/u,
  );
  assert.ok(
    required.indexOf("refresh_v8_typed_node_tokens_after_native_call") <
      required.indexOf("note_generated_method_dispatch()"),
  );

  const inputs = body(speed, "resolve_v8_single_required_object_inputs");
  const raw = body(speed, "resolve_v8_single_required_object_raw_inputs");
  assert.match(inputs, /publish\(out_receiver, argument\);/u);
  assert.match(
    raw,
    /return resolve_v8_single_required_object_inputs\(receiver_token, argument_token,\s*nullptr, nullptr,/u,
  );
  assert.doesNotMatch(raw, /candidate->|\.store\(|GetInternalField|generation\s*=/u);

  assert.match(entry, /snapshot_v8_typed_object_receiver\(isolate, receiver, receiver_token\)/u);
  assert.match(entry, /snapshot_v8_registered_direct_method_dispatch\(args, dispatch_snapshot\)/u);
  assert.match(
    entry,
    /method_data\.native_plan != nullptr &&\s+\(StaticRawEncoder != nullptr \|\|\s+method_data\.direct_required_object_thunk != nullptr\)/u,
  );
  assert.match(
    entry,
    /raw_encoder != nullptr && args\.Length\(\) == 1\s+\? try_v8_direct_required_object_method<true>\(\s+args, receiver_token, dispatch_snapshot, raw_encoder\)\s+: try_v8_direct_required_object_method<false>\(\s+args, receiver_token, dispatch_snapshot, raw_encoder\)/u,
  );
  assert.match(entry, /dispatch_v8_native_method_plan\(args, receiver_token, dispatch_snapshot\)/u);
  assert.match(b, /_NO_INLINE_ void dispatch_v8_direct_typed_method_entry\(/u);

  assert.match(
    callback,
    /static_assert\(ReturnKind == GODOTTSX_ENGINE_TYPED_VALUE_VOID &&\s+ReturnOwnership == GodotTSXNativeReturnOwnership::VALUE\)/u,
  );
  assert.match(
    callback,
    /dispatch_v8_direct_typed_method_entry_impl<\s*&invoke_v8_required_object_native_signature<Kinds\.\.\.>>\(\s*args, &invoke_v8_required_object_native_signature<Kinds\.\.\.>\)/u,
  );

  const prepare = body(speed, "prepare_v8_required_object_native_argument");
  const invoke = body(speed, "invoke_v8_required_object_native_signature_impl");
  assert.match(
    prepare,
    /if constexpr \(Index == 0\) \{\s+static_assert\(Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT\);\s+storage\.emplace\(argument->opaque\.engine_object_ptr\);/u,
  );
  assert.match(
    prepare,
    /storage\.initialize_default\(spec\.defaults\[Index - 1\]\.initialize_storage\)/u,
  );
  assert.match(prepare, /native_arguments\[Index\] = storage\.get\(\)/u);
  assert.match(
    invoke,
    /if \(registry == nullptr \|\| receiver->opaque\.engine_object_ptr == nullptr\) return false;\s+const uint32_t argument_class_id = argument->opaque\.class_id;\s+const uint32_t expected_class_id = plan\.spec->signature->arguments\[0\]\.class_id;/u,
  );
  assert.match(invoke, /if \(argument->opaque\.engine_object_ptr == nullptr\) return false;/u);
  assert.match(
    invoke,
    /std::tuple<V8NativeActualStorage<typename GodotTSXNativeCodecType<Kinds>::Type>\.\.\.> storage;/u,
  );
  assert.match(
    invoke,
    /if constexpr \(Unfused\) \{\s+return godottsx_call_engine_typed_raw_ptrcall_unfused\(\s+plan\.engine_method, receiver->opaque\.engine_object_ptr, native_arguments\.data\(\), nullptr\);\s+\} else \{\s+return godottsx_call_engine_typed_raw_ptrcall\(\s+plan\.engine_method, receiver->opaque\.engine_object_ptr, native_arguments\.data\(\), nullptr\);\s+\}/u,
  );
  assert.doesNotMatch(
    invoke,
    /note_\w+\(|godottsx_invoke_prepared_native_method\(|thread_local|GodotTSXValidatedObjectCall|resolve_engine_typed_method|JSB_CLASS_|method_id\s*==/u,
  );

  const selector = body(speed, "v8_callback_for_generated_method");
  assert.match(selector, /spec->required_argument_count == 1 && signature->argument_count != 0/u);
  assert.match(selector, /signature->arguments\[0\]\.kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT/u);
  assert.match(
    selector,
    /kind != GODOTTSX_ENGINE_TYPED_VALUE_BOOL &&[^]*?kind != GODOTTSX_ENGINE_TYPED_VALUE_RECT2I/u,
  );
  assert.match(
    g,
    /const requiredObjectNativeTransfer = supportsGeneratedDirectRequiredObjectMethod\(\s+cls, method, singletonNames, exposedClassNames,\s+\) && routeEntry\.requiredArgumentCount === 1 &&\s+signature\.arguments\.slice\(1\)\.every\(argument =>\s+\["bool", "int", "float", "vector2i", "rect2i"\]\.includes\(argument\.kind\)\)/u,
  );

  const rows = [
    ...e.matchAll(
      /^  \{\(uint64_t\((\d+)u\) << 32\) \| (\d+)u, &(v8_signature_native_method_call|v8_required_object_native_method_call)<([^>]+)>, &V8NativeMethodSignature<([^>]+)>::matches\},$/gm,
    ),
  ];
  const manifest = JSON.parse(
    read("native/godottsx_runtime/generated/godot-native-method-routes.manifest.json"),
  );
  assert.equal(rows.length, manifest.nativeMethodCount);
  const map = new Map();
  for (const r of rows) {
    assert.equal(r[4], r[5]);
    const k = r[1] + ":" + r[2];
    assert.equal(map.has(k), false);
    map.set(k, { callback: r[3], tuple: r[4] });
  }
  const rawRows = rows.filter((r) => r[3] === "v8_required_object_native_method_call");
  assert.equal(rawRows.length, 57);
  assert.deepEqual(new Set(rawRows.map((r) => r[1] + ":" + r[2])), expectedRaw);
  for (const m of baseline.methods) {
    const r = map.get(m.classId + ":" + m.methodId);
    assert.equal(r.callback, "v8_required_object_native_method_call");
    assert.equal(r.tuple, m.callbackTuple);
  }
  assert.equal(
    new Set(rows.map((r) => r[3] + "<" + r[4] + ">")).size,
    manifest.v8Callbacks.codeShapeCount,
  );
  assert.deepEqual(manifest.v8Callbacks.sharedRequiredObjectTransfer, {
    methodCount: 57,
    codeShapeCount: 7,
  });
}

const original = Object.fromEntries(
  Object.entries(paths).map(([k, p]) => [k, read(p)]),
);
verify(original);
const mutations = [
  ["b", "raw_encoder != nullptr && args.Length() == 1", "true"],
  ["b", "if constexpr (!NativeSingleObject)", "if constexpr (true)"],
  ["b", "publish(out_receiver, argument);", "// missing output"],
  [
    "b",
    "const uint32_t expected_class_id = plan.spec->signature->arguments[0].class_id;",
    "const uint32_t expected_class_id = receiver->opaque.class_id;",
  ],
  [
    "b",
    "storage.emplace(argument->opaque.engine_object_ptr);",
    "storage.emplace(nullptr);",
  ],
  [
    "b",
    "spec.defaults[Index - 1].initialize_storage",
    "spec.defaults[Index].initialize_storage",
  ],
  ["b", "if (!native_dispatched) {", "if (false) {"],
  [
    "b",
    "spec->required_argument_count == 1 && signature->argument_count != 0",
    "spec->required_argument_count >= 1 && signature->argument_count != 0",
  ],
  [
    "b",
    "signature->arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT",
    "true",
  ],
  ["g", "&& routeEntry.requiredArgumentCount === 1 &&", "&& routeEntry.requiredArgumentCount >= 1 &&"],
  [
    "g",
    '["bool", "int", "float", "vector2i", "rect2i"].includes(argument.kind)',
    '["bool", "int", "float", "vector2i", "string"].includes(argument.kind)',
  ],
  ["e", "&v8_required_object_native_method_call<", "&v8_signature_native_method_call<"],
];
for (const [k, from, to] of mutations) {
  const changed = original[k].replace(from, to);
  assert.notEqual(changed, original[k], from);
  assert.throws(() => verify({ ...original, [k]: changed }), from);
}
for (const [name, from, to] of [
  [
    "prepare_v8_required_object_native_argument",
    "native_arguments[Index] = storage.get();",
    "native_arguments[0] = storage.get();",
  ],
  [
    "invoke_v8_required_object_native_signature_impl",
    "return godottsx_call_engine_typed_raw_ptrcall(",
    "return godottsx_call_engine_typed_raw_ptrcall_unfused(",
  ],
  [
    "invoke_v8_required_object_native_signature_impl",
    "return godottsx_call_engine_typed_raw_ptrcall(",
    "registry->note_generated_method_dispatch();\n    return godottsx_call_engine_typed_raw_ptrcall(",
  ],
  [
    "invoke_v8_required_object_native_signature_impl",
    "if (registry == nullptr || receiver->opaque.engine_object_ptr == nullptr)",
    "if (registry == nullptr || receiver == nullptr)",
  ],
]) {
  const fn = body(original.b, name);
  const changed = fn.replace(from, to);
  assert.notEqual(changed, fn);
  assert.throws(
    () => verify({ ...original, b: original.b.replace(fn, changed) }),
    from,
  );
}
console.log(
  "required-Object共享原生传输：全57条/7签名接线及16项破坏变异通过；非计时，不代表DLL或性能验收。",
);
module.exports = { verify, body };
require("./v8-required-object-frontend-regression.cjs");
