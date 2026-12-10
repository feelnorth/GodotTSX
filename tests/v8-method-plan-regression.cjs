#!/usr/bin/env node
"use strict";

// 只做全生成面与生产源码结构核查；不加载 Godot、不计时，也不代替动态验收。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8").replace(/^\uFEFF/, "");
const generated = readRepositoryGeneratedTypedBindings(root);
const registry = JSON.parse(read(".generated/godot-full-api-registry/godot-full-api-registry.json"));
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp").replace(/\r/g, "");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const classByName = new Map(registry.classes.map(cls => [cls.name, cls]));
const classNameBySymbol = new Map([...generated.matchAll(
  /visitor\(GodotTSXGeneratedTypedClassInfo\{"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),/g,
)].map(match => [match[2], match[1]]));

const methods = [...generated.matchAll(
  /visitor\(GodotTSXGeneratedTypedMethodInfo\{"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(true|false),\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*(true|false),\s*([^,]+),\s*(true|false)\}, user_data\);/g,
)].map(match => ({
  publicName: match[1],
  godotName: match[2],
  className: classNameBySymbol.get(match[3]),
  methodId: Number(match[4]),
  required: Number(match[5]),
  total: Number(match[6]),
  vararg: match[7] === "true",
  direct: match[8].trim(),
  destructive: match[9].trim(),
  disposalMode: match[10].trim(),
  static: match[11] === "true",
  nativeSpec: match[12].trim(),
  containerTransaction: match[13] === "true",
}));
assert.equal(registry.failClosed, true);
assert.ok(classByName.size > 900);
assert.ok(methods.length > 10000);
assert.equal(methods.length, (generated.match(/visitor\(GodotTSXGeneratedTypedMethodInfo\{/g) || []).length,
  "方法解析必须覆盖每条真实生成元数据，不能以正则漏项伪造唯一性");
const methodsByClass = new Map();
for (const method of methods) {
  assert.ok(classByName.has(method.className), `生成方法缺少类：${method.godotName}`);
  assert.ok(method.required <= method.total);
  if (!methodsByClass.has(method.className)) methodsByClass.set(method.className, []);
  methodsByClass.get(method.className).push(method);
}

// 镜像实际 root→leaf visitor 和 static/ResourceLoader 排除；不是只看声明类。
let dispatchSlotCount = 0;
for (const receiverClass of classByName.keys()) {
  const chain = [];
  const seen = new Set();
  for (let cursor = receiverClass; cursor; cursor = classByName.get(cursor)?.inherits) {
    assert.ok(!seen.has(cursor), `继承链循环：${receiverClass}`);
    assert.ok(classByName.has(cursor), `继承链缺类：${cursor}`);
    seen.add(cursor);
    chain.push(cursor);
  }
  const plans = new Map();
  for (const declaringClass of chain.reverse()) {
    for (const method of methodsByClass.get(declaringClass) || []) {
      if (method.static || method.className === "ResourceLoader") continue;
      const previous = plans.get(method.publicName);
      if (previous) {
        assert.deepEqual(method, previous,
          `同一公开名不可硬选第一个目标：${receiverClass}.${method.publicName}`);
      } else {
        plans.set(method.publicName, method);
      }
    }
  }
  dispatchSlotCount += plans.size;
}
assert.ok(dispatchSlotCount > methods.length);
assert.match(generator, /function makeUniqueMemberName\(/);
assert.match(generator, /new Set\(cumulativeNamesByClass\.get\(ancestorName\)\)/);
assert.match(generator, /memberNames\.methodNames\.get\(method\)/);

// 除派生字段外，整个方法合同都参与注册期相等比较，允许重复安装、拒绝静默替换。
// 派生字段名单及决定它们的已比较字段：
// - node_argument_post_call_state_projection：由 declaring_class_id、method_id、required_argument_count 与 native_plan->spec->signature 决定
// - direct_zero_arg_scalar：由 declaring_class_id、method_id 查生成表决定
// - direct_single_scalar_arg_void：由 declaring_class_id、method_id 查生成表决定
const DERIVED_METHOD_DATA_FIELDS = new Set([
  "node_argument_post_call_state_projection",
  "direct_zero_arg_scalar",
  "direct_single_scalar_arg_void",
]);

function extractStructMemberNames(structText) {
  const inner = structText
    .slice(structText.indexOf("{") + 1, structText.lastIndexOf("}"))
    .replace(/\/\/[^\n]*/gu, "")
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/^\s*#[^\n]*/gmu, "");
  return inner
    .split(";")
    .map((stmt) => stmt.trim())
    .filter(Boolean)
    .map((stmt) => {
      const lhs = stmt.split("=")[0].trim();
      const match = lhs.match(/([A-Za-z_][A-Za-z0-9_]*)\s*$/u);
      assert.ok(match, `无法解析 V8DirectTypedMethodData 成员声明：${stmt}`);
      return match[1];
    });
}

function verifyMethodDataContract(headerText, arenaText, bindingsText) {
  const metadata = structBody(headerText, "V8DirectTypedMethodData");
  const allFields = extractStructMemberNames(metadata);
  for (const derived of DERIVED_METHOD_DATA_FIELDS) {
    assert.ok(allFields.includes(derived), `派生字段 ${derived} 不在 V8DirectTypedMethodData 中`);
  }
  const bind = functionBody(arenaText, "bool V8TypedObjectArena::add_direct_method_candidate(");
  assert.match(bind, /if \(dispatch->method == nullptr\)\s*\{\s*dispatch->method = method;\s*return true;/);
  assert.equal((bind.match(/dispatch->method = method;/g) || []).length, 1);
  for (const field of allFields) {
    if (DERIVED_METHOD_DATA_FIELDS.has(field)) {
      assert.doesNotMatch(
        bind,
        new RegExp(`candidate->${field}\\s*==\\s*method->${field}`),
        `派生字段 ${field} 不应重复进入相等比较`,
      );
    } else {
      assert.match(
        bind,
        new RegExp(`candidate->${field} == method->${field}`),
        `未验证计划字段 ${field}`,
      );
    }
  }
  assert.doesNotMatch(bind, /push_back|\bfor\s*\(/);

  // 1) node_argument_post_call_state_projection 只在 get_direct_method_data 中赋值，且只依赖已比较输入。
  const getMethodData = functionBody(arenaText, "V8DirectTypedMethodData *V8TypedObjectArena::get_direct_method_data(");
  const allProjWrites = [
    ...(arenaText.match(/\bnode_argument_post_call_state_projection\s*=/gu) || []),
    ...(bindingsText.match(/\bnode_argument_post_call_state_projection\s*=/gu) || []),
  ];
  assert.equal(allProjWrites.length, 1, "node_argument_post_call_state_projection 只能有一处赋值");
  const projAssignMatch = getMethodData.match(
    /data->node_argument_post_call_state_projection\s*=\s*([\s\S]*?);/u,
  );
  assert.ok(projAssignMatch, "node_argument_post_call_state_projection 必须在 get_direct_method_data 中赋值");
  const allowedProjIds = new Set([
    "declaring_class_id",
    "method_id",
    "required_argument_count",
    "signature",
    "JSB_CLASS_NODE",
    "GODOTTSX_ENGINE_TYPED_VALUE_OBJECT",
    "argument_count",
    "arguments",
    "kind",
    "class_id",
    "nullptr",
  ]);
  for (const token of projAssignMatch[1].match(/\b[A-Za-z_][A-Za-z0-9_]*\b/gu) || []) {
    assert.ok(
      allowedProjIds.has(token),
      `node_argument_post_call_state_projection 赋值引用了未授权标识符：${token}`,
    );
  }

  // 2) direct_zero_arg_scalar 与 direct_single_scalar_arg_void 只在 configure_v8_direct_* 中按 (declaring_class_id, method_id) 赋值。
  for (const [field, helperSig, generatorFn] of [
    [
      "direct_zero_arg_scalar",
      "void configure_v8_direct_zero_arg_scalar_method(",
      "generated_v8_zero_arg_scalar_method",
    ],
    [
      "direct_single_scalar_arg_void",
      "void configure_v8_direct_single_scalar_arg_void_method(",
      "generated_v8_single_scalar_arg_void_method",
    ],
  ]) {
    const writes = [
      ...(arenaText.match(new RegExp(`\\b${field}\\s*=`, "gu")) || []),
      ...(bindingsText.match(new RegExp(`\\b${field}\\s*=`, "gu")) || []),
    ];
    assert.equal(writes.length, 1, `${field} 只能有一处赋值`);
    const helperBody = functionBody(bindingsText, helperSig);
    assert.match(helperBody, new RegExp(`data->${field}\\s*=\\s*scalar\\s*;`, "u"));
    assert.match(
      helperBody,
      new RegExp(`${generatorFn}\\s*\\(\\s*declaring_class_id\\s*,\\s*method_id\\s*,\\s*scalar\\s*\\)`, "u"),
    );
  }
}

verifyMethodDataContract(arenaHeader, arena, bindings);
for (const extraField of ["  int unreviewed_init = 0;\n};", "  int unreviewed_plain;\n};"]) {
  const mutatedHeader = arenaHeader.replace(
    structBody(arenaHeader, "V8DirectTypedMethodData"),
    structBody(arenaHeader, "V8DirectTypedMethodData").replace(/\r?\n\};?$/u, `\n${extraField}`),
  );
  assert.throws(
    () => verifyMethodDataContract(mutatedHeader, arena, bindings),
    /未验证计划字段 unreviewed_/u,
  );
}
const dispatch = structBody(arenaHeader, "V8DirectTypedMethodDispatchData");
assert.match(dispatch, /const V8DirectTypedMethodData \*method = nullptr;/);
assert.doesNotMatch(dispatch, /std::vector|\bmethods\b/);
const registration = functionBody(bindings, "bool add_v8_direct_method_candidate(");
assert.match(registration, /const bool creates_plan = dispatch->method == nullptr;/);
assert.match(registration, /if \(!arena->add_direct_method_candidate\(dispatch, method\)\) return false;/);
assert.match(registration, /if \(creates_plan[\s\S]*?note_v8_method_plan_build\(\)/);
assert.equal((bindings.match(/if \(!add_v8_direct_method_candidate\(dispatch, data\)\)\s*\{\s*context->ok = false;\s*return;/g) || []).length, 2,
  "constructor prototype 和 external template 必须都传播冲突失败");

const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const speedBindings = profile(bindings, true).source;
const compactBindings = profile(bindings, false).source;
const view = structBody(bindings, "V8DirectMethodPlanView");
const snapshotImpl = functionBody(speedBindings, "bool snapshot_v8_direct_method_dispatch_impl(");
const snapshot = functionBody(bindings, "bool snapshot_v8_direct_method_dispatch(");
const ordinary = functionBody(bindings, "void dispatch_v8_legacy_method_plan(");
const directObject = functionBody(speedBindings, "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(");
const directObjectCompact = functionBody(compactBindings, "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(");
const directCallback = functionBody(speedBindings, "_FORCE_INLINE_ void dispatch_v8_direct_typed_method_entry_impl(");
const destructive = functionBody(bindings, "bool dispatch_v8_generated_destructive_method(");
const dedicatedDestructive = functionBody(bindings, "void v8_direct_typed_destructive_method_call(");
assert.doesNotMatch(view, /\[|std::vector|method_count/);
assert.doesNotMatch(bindings, /V8DirectMethodDispatchSnapshot|dispatch_snapshot\.methods|dispatch->methods|method_dispatch->methods/);
assert.match(
  snapshotImpl + snapshot,
  /(?:decode_v8_callback_data|resolve_(?:trusted_)?callback_slot)\([\s\S]*?V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,[\s\S]*?V8CallbackSlotRole::METHOD/,
);
assert.match(
  snapshotImpl + snapshot,
  /out\.plan = dispatch;[\s\S]*?out\.method = dispatch->method;/,
);
assert.doesNotMatch(snapshot + ordinary + destructive + dedicatedDestructive, /method_count|candidate_index|methods\[/);
assert.match(ordinary, /const V8DirectTypedMethodData &method_data = \*dispatch_snapshot\.method;/);
assert.match(ordinary, /conversion_may_have_reentered\)\s*\{[\s\S]*?snapshot_v8_direct_method_dispatch\(/);
for (const field of ["plan", "method", "class_id"]) {
  assert.match(ordinary, new RegExp(`revalidated_plan\\.${field} != dispatch_snapshot\\.${field}`));
}
assert.match(ordinary, /dispatch_snapshot\.class_id != validated_receiver\.class_id/);
assert.match(directObjectCompact, /dispatch_snapshot\.class_id != direct_receiver\.class_id/);
assert.match(directObject, /dispatch_snapshot\.class_id != receiver_class_id/);
assert.match(directObject, /method_data\.direct_required_object_thunk\(\*direct_validated\)/);
assert.equal((directObject.match(/method_data\.direct_required_object_thunk\(\*direct_validated\)/g) || []).length, 1);
assert.match(directObjectCompact, /note_v8_direct_required_object_dispatch\(\)/);
const directAttemptOffset = directCallback.indexOf("try_v8_direct_required_object_method<true>(");
const generalAttemptOffset = directCallback.lastIndexOf("try_v8_direct_required_object_method<false>(");
const nativePlanOffset = directCallback.indexOf("method_data.native_plan != nullptr");
const nativeDispatchOffset = directCallback.indexOf("dispatch_v8_native_method_plan(");
const legacyDispatchOffset = directCallback.indexOf("dispatch_v8_legacy_method_plan(");
assert.ok(nativePlanOffset >= 0 && nativePlanOffset < directAttemptOffset);
assert.ok(directAttemptOffset < generalAttemptOffset && generalAttemptOffset < nativeDispatchOffset && nativeDispatchOffset < legacyDispatchOffset);

// 保留转换期可观察顺序、缺席默认值和输出/vararg 的实参决定。
assert.match(ordinary, /accepts_argument_count && index < method_data\.argument_count[\s\S]*?godottsx_packed_array_kind_at[\s\S]*?GodotTSXPackedArrayKind::NONE/);
assert.match(ordinary, /args\[index\],[\s\S]*?expected_kind,[\s\S]*?\*argument_snapshot/);
assert.doesNotMatch(ordinary, /if\s*\(\s*!accepts_argument_count\s*\)/);
const conversionOffset = ordinary.indexOf("snapshot_v8_typed_call_argument(");
const receiverResolutionOffset = ordinary.indexOf("resolve_v8_typed_call_objects(");
const dispatchOffset = ordinary.indexOf("direct_v8_typed_method_to_native(");
assert.ok(conversionOffset >= 0 && conversionOffset < receiverResolutionOffset && receiverResolutionOffset < dispatchOffset);
assert.match(ordinary, /last_result\.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;\s*if \(accepts_argument_count\)/);
const argumentSnapshot = functionBody(bindings, "bool snapshot_v8_typed_call_argument(");
assert.match(argumentSnapshot, /v8_value_to_typed_descriptor\([\s\S]*?expected_kind\)/);
assert.match(functionBody(bindings, "bool v8_value_to_typed_descriptor("), /expected_kind == GodotTSXPackedArrayKind::INVALID/);
assert.match(ordinary, /try_v8_direct_required_object_method\(/);

const invoke = functionBody(bindings, "bool direct_v8_typed_method_to_native(");
assert.doesNotMatch(invoke, /call_cached_typed_method_v2_validated\s*\(/);
assert.match(invoke, /const bool use_full_registry_dispatch = method_data\.container_transaction \|\| typed_args\.has_output_descriptors\(\) \|\|\s*\(method_data\.is_vararg && typed_args\.size\(\) > method_data\.argument_count\)/);
assert.match(invoke, /if \(use_full_registry_dispatch\)[\s\S]*?call_typed_method_v2_validated\(/);
assert.match(invoke, /method_data\.thunk\(\s*receiver\.registry->method_plan_handle_store\(\), validated, typed_args\)/);
for (const condition of [
  "method_data.thunk == nullptr", "receiver.class_id == 0", "method_data.declaring_class_id == 0",
  "validated.method_call_kind != GodotTSXTypedMethodCallKind::INSTANCE",
  "validated.registry != receiver.registry", "!validated.receiver.resolved",
  "validated.receiver.class_id != receiver.class_id",
  "godottsx_validated_engine_object(validated.receiver) == nullptr", "typed_args.has_output_descriptors()",
]) assert.ok(invoke.includes(condition), `直调 thunk 丢失原局部验证：${condition}`);
assert.match(invoke, /typed_args\.clear_mutations\(\)/);
assert.match(invoke, /note_generated_method_dispatch\(\);\s*receiver\.registry->note_v8_method_plan_dispatch\(\);\s*out_result = method_data\.thunk\(/);
assert.ok(invoke.indexOf("refresh_v8_typed_node_snapshots_after_native_call(") > invoke.indexOf("out_result = method_data.thunk("));
assert.match(ordinary + directObject, /refresh_v8_typed_node_tokens_after_native_call(?:<[^>]+>)?\(/);
assert.match(invoke, /make_v8_call_outcome\([\s\S]*?typed_return_to_v8_value_with_frame\(/);
assert.match(destructive, /const bool matching_plan = method != nullptr[\s\S]*?method->method_id == method_id/);

const totalMembers = extractStructMemberNames(structBody(arenaHeader, "V8DirectTypedMethodData")).length;
console.log(JSON.stringify({
  generatedMethodCount: methods.length,
  instanceMethodCount: methods.filter(method => !method.static && method.className !== "ResourceLoader").length,
  receiverClassCount: classByName.size,
  dispatchSlotCount,
  maximumMethodCandidates: 1,
  methodContractFieldCount: totalMembers - DERIVED_METHOD_DATA_FIELDS.size,
  derivedMethodFieldCount: DERIVED_METHOD_DATA_FIELDS.size,
  runtimeValidated: false,
  timingCollected: false,
}));
console.log("V8 单目标方法计划静态回归通过。");

function structBody(source, name) {
  const start = source.indexOf(`struct ${name} {`);
  assert.ok(start >= 0, `缺少结构 ${name}`);
  return balancedBody(source, source.indexOf("{", start));
}

function functionBody(source, signature) {
  const start = source.lastIndexOf(signature);
  assert.ok(start >= 0, `缺少函数 ${signature}`);
  return balancedBody(source, source.indexOf("{", start));
}

function balancedBody(source, open) {
  assert.ok(open >= 0);
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = open; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];
    if (lineComment) { if (current === "\n") lineComment = false; continue; }
    if (blockComment) { if (current === "*" && next === "/") { blockComment = false; index += 1; } continue; }
    if (quote) { if (current === "\\") index += 1; else if (current === quote) quote = null; continue; }
    if (current === "/" && next === "/") { lineComment = true; index += 1; continue; }
    if (current === "/" && next === "*") { blockComment = true; index += 1; continue; }
    if (current === '"' || current === "'") { quote = current; continue; }
    if (current === "{") depth += 1;
    if (current === "}" && --depth === 0) return source.slice(open, index + 1);
  }
  assert.fail("源码块未闭合");
}
