#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8").replace(/\r/g, "");
const arenaHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),
  "utf8",
);
const arenaSource = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),
  "utf8",
);
const generatedHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/generated/godot_v8_fast_bindings.h"),
  "utf8",
);
const generatedSource = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/generated/godot_v8_fast_bindings.cpp"),
  "utf8",
);
const generator = fs.readFileSync(
  path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8",
);
const runtimeSources = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/build/scons/runtime_sources.py"),
  "utf8",
);
const dispatchDiagnostic = fs.readFileSync(
  path.join(root, "tests/run-v8-fast-api-dispatch-diagnostic.cjs"),
  "utf8",
);

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`unterminated function body: ${signature}`);
}

assert.match(bindings, /#include\s+<v8-fast-api-calls\.h>/u);
assert.match(bindings, /v8::FunctionTemplate::New\([\s\S]*?fast_c_function\)/u);
assert.match(bindings, /#include\s+"\.\.\/\.\.\/generated\/godot_v8_fast_bindings\.h"/u);
assert.match(runtimeSources, /generated\/godot_v8_fast_bindings\.cpp/u);
assert.match(generatedHeader, /generated_v8_fast_method/u);
assert.match(generatedHeader, /generated_v8_zero_arg_scalar_method/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_required_object_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_zero_arg_bool_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_zero_arg_int_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_zero_arg_float_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_bool_arg_void_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_int_arg_void_/u);
assert.match(generatedSource, /v8::CFunction::Make\(jsb_v8_fast_float_arg_void_/u);

const fastMethod = functionBody(
  bindings,
  "void dispatch_v8_generated_required_object_method(",
);
const directObjectResolver = functionBody(
  bindings,
  "bool resolve_v8_direct_object_tokens(",
);
for (const requiredStep of [
  "snapshot_v8_typed_object_receiver",
  "resolve_v8_direct_object_tokens",
  "is_typed_class_compatible",
  "direct_thunk(validated_call)",
]) {
  assert.match(fastMethod, new RegExp(requiredStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"));
}
assert.ok(
  fastMethod.indexOf("resolve_v8_direct_object_tokens") <
    fastMethod.indexOf("direct_thunk(validated_call)"),
  "Fast API must validate receiver and Object arguments before native dispatch.",
);
assert.doesNotMatch(fastMethod, /addChild|removeChild|add_child|remove_child/u);
assert.doesNotMatch(fastMethod, /method_id\s*==|switch\s*\(\s*method_id/u);
assert.doesNotMatch(fastMethod, /ThrowException|throw_typed_error|FunctionCallbackInfo/u);
assert.doesNotMatch(fastMethod, /FastApiCallbackOptions|options\.data|snapshot_v8_direct_method_dispatch/u);
assert.match(directObjectResolver, /resolve_record_pointer_pair/u);
assert.ok(
  directObjectResolver.indexOf("resolve_record_pointer_pair") <
    directObjectResolver.indexOf("out_validated.arguments[0]"),
  "Required-Object Fast API must validate the receiver and Object argument pair before publishing either native pointer.",
);
assert.match(directObjectResolver, /argument_tokens\[0\]\.arena\s*!=\s*receiver_token\.arena/u);
assert.doesNotMatch(directObjectResolver, /Node|add_child|remove_child/u);

const pairResolver = functionBody(
  arenaSource,
  "bool V8TypedObjectArena::resolve_record_pointer_pair(",
);
const firstRecordRead = pairResolver.search(/(?:first_candidate|second_candidate)->|record->/u);
const bothMembershipProven = pairResolver.indexOf("second_range == nullptr");
assert.ok(
  bothMembershipProven >= 0 && (firstRecordRead < 0 || firstRecordRead > bothMembershipProven),
  "Pair resolver must prove both record addresses belong to the arena before dereferencing either record.",
);
assert.match(pairResolver, /address_belongs_to_range\(second_address, \*first_range\)/u);
assert.equal((pairResolver.match(/resolve_record_pointer_fields\s*\(/gu) || []).length, 2);
assert.doesNotMatch(pairResolver, /ObjectDB|Node|add_child|remove_child/u);

const eligibilitySignature =
  "const v8::CFunction *v8_fast_c_function_for_generated_method(";
const eligibility = functionBody(
  bindings.slice(bindings.lastIndexOf(eligibilitySignature)),
  eligibilitySignature,
);
assert.match(eligibility, /v8_fast_api_enabled\(\)/u);
assert.match(eligibility, /generated_v8_fast_method/u);
assert.match(eligibility, /info\.declaring_class_id/u);
assert.match(eligibility, /info\.method_id/u);
assert.equal(
  [...bindings.matchAll(/v8_fast_c_function_for_generated_method\(info\)\);/gu)].length,
  3,
  "Live prototypes, prototype templates and external object templates must call the single signature-family eligibility rule.",
);
const enabled = functionBody(bindings, "bool v8_fast_api_enabled(");
assert.match(enabled, /#if\s+GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?return true;[\s\S]*?#else[\s\S]*?return false;[\s\S]*?#endif/u,
  "Fast API 仅在实测验证通过的 speed profile 启用，compact 继续保持隔离。");
assert.doesNotMatch(enabled, /getenv|configured/u,
  "环境变量不得绕过 Fast API profile 准入规则。");
assert.match(eligibility, /disposal_mode\s*!=\s*GodotTSXTypedDisposalMode::NONE/u);
assert.match(eligibility, /kInt64[\s\S]*?kUint64/u);
assert.doesNotMatch(fastMethod, /getenv|GODOTTSX_V8_FAST_API/u);

const collectSignature = "function collectV8FastRequiredObjectMethods(";
const collect = functionBody(generator, collectSignature);
assert.match(collect, /requiredArgumentCount\([\s\S]*?!==\s*1/u);
assert.match(collect, /supportsGeneratedDirectRequiredObjectMethod/u);
assert.doesNotMatch(collect, /Node|add_child|remove_child|allowlist/i);
const collectScalar = functionBody(generator, "function collectV8FastZeroArgScalarMethods(");
assert.match(collectScalar, /directZeroArgScalarMethodKind/u);
assert.match(collectScalar, /v8FastScalarReturnCppType/u);
assert.doesNotMatch(collectScalar, /Node|is_inside_tree|get_process_delta_time|allowlist/i);
const zeroArgScalarEligibility = functionBody(
  generator,
  "function directZeroArgScalarMethodKind(",
);
assert.match(zeroArgScalarEligibility, /requiredArgumentCount\([\s\S]*?\)\s*!==\s*0/u);
assert.match(zeroArgScalarEligibility, /supportsDirectWrapperDefaultArgument/u);
assert.match(zeroArgScalarEligibility, /engineTypedScalarKind/u);
assert.doesNotMatch(zeroArgScalarEligibility, /get_child_count|method\.name\s*===|allowlist/i);
const collectSingleScalarArgVoid = functionBody(
  generator,
  "function collectV8FastSingleScalarArgVoidMethods(",
);
assert.match(collectSingleScalarArgVoid, /directSingleScalarArgVoidMethodKind/u);
assert.doesNotMatch(
  collectSingleScalarArgVoid,
  /Node|set_process|rotate_x|allowlist|method\.name\s*===/iu,
);
const singleScalarEligibility = functionBody(
  generator,
  "function directSingleScalarArgVoidMethodKind(",
);
assert.match(singleScalarEligibility, /getReturnType\(method\)\s*!==\s*"void"/u);
assert.match(singleScalarEligibility, /args\.length\s*!==\s*1/u);
assert.match(singleScalarEligibility, /requiredArgumentCount\([\s\S]*?\)\s*!==\s*1/u);
assert.match(singleScalarEligibility, /bool[\s\S]*?int[\s\S]*?float/u);
assert.doesNotMatch(singleScalarEligibility, /Node|set_process|rotate_x|allowlist/i);
const emitter = functionBody(generator, "function emitV8FastBindingsCpp(");
assert.match(emitter, /collectV8FastRequiredObjectMethods/u);
assert.match(emitter, /collectV8FastZeroArgScalarMethods/u);
assert.match(emitter, /collectV8FastSingleScalarArgVoidMethods/u);
assert.match(emitter, /v8::CFunction::Make/u);
assert.match(emitter, /zeroArgScalarEntries/u);
assert.match(emitter, /generated_v8_zero_arg_scalar_method/u);
assert.doesNotMatch(emitter, /Node|add_child|remove_child|allowlist/i);

const generatedInfos = [...generatedSource.matchAll(
  /const v8::CFunction \*jsb_v8_fast_required_object_[A-Za-z0-9_]+_info\(\)/gu,
)];
const generatedLookupEntries = [...generatedSource.matchAll(
  /, jsb_v8_fast_required_object_[A-Za-z0-9_]+_info \},/gu,
)];
assert.ok(generatedInfos.length > 1, "The V8 Fast API family must cover generated methods, not one benchmark method.");
assert.equal(generatedInfos.length, generatedLookupEntries.length);
assert.match(generatedSource, /jsb_v8_fast_required_object_Node_add_child/u);
assert.match(generatedSource, /jsb_v8_fast_required_object_Node_remove_child/u);
const generatedBoolInfos = [...generatedSource.matchAll(
  /const v8::CFunction \*jsb_v8_fast_zero_arg_bool_[A-Za-z0-9_]+_info\(\)/gu,
)];
const generatedFloatInfos = [...generatedSource.matchAll(
  /const v8::CFunction \*jsb_v8_fast_zero_arg_float_[A-Za-z0-9_]+_info\(\)/gu,
)];
const generatedIntInfos = [...generatedSource.matchAll(
  /const v8::CFunction \*jsb_v8_fast_zero_arg_int_[A-Za-z0-9_]+_info\(\)/gu,
)];
assert.ok(generatedBoolInfos.length > 1, "The zero-argument bool Fast API family must be generated from registry metadata.");
assert.ok(generatedIntInfos.length > 1, "The zero-argument int Fast API family must be generated from registry metadata.");
assert.ok(generatedFloatInfos.length > 1, "The zero-argument float Fast API family must be generated from registry metadata.");
assert.match(generatedSource, /dispatch_v8_generated_zero_arg_bool_method/u);
assert.match(generatedSource, /dispatch_v8_generated_zero_arg_int_method/u);
assert.match(generatedSource, /dispatch_v8_generated_zero_arg_float_method/u);
assert.match(generatedSource, /jsb_v8_fast_zero_arg_int_Node_get_child_count/u);
assert.match(generatedSource, /V8GeneratedZeroArgScalarMethodEntry/u);
assert.match(generatedSource, /jsb_typed_direct_zero_arg_int_call_Node_get_child_count/u);
assert.match(generatedSource, /generated_v8_zero_arg_scalar_method/u);

const scalarCallback = functionBody(
  bindings,
  "void v8_direct_typed_zero_arg_scalar_method_call(",
);
const scalarAdmission = functionBody(
  bindings,
  "inline bool snapshot_v8_direct_scalar_call_admission(",
);
for (const requiredStep of [
  "snapshot_v8_typed_object_receiver",
  "snapshot_v8_trusted_direct_method_dispatch",
  "resolve_record_pointer_after_callback_validation",
  "direct_zero_arg_scalar",
]) {
  assert.match(
    scalarAdmission,
    new RegExp(requiredStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"),
    `zero-arg scalar admission must retain ${requiredStep}`,
  );
}
for (const requiredStep of [
  "V8InvocationLease",
  "refresh_v8_typed_node_tokens_after_native_call<true, true>",
]) {
  assert.match(
    scalarCallback,
    new RegExp(requiredStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"),
    `zero-arg scalar callback must retain ${requiredStep}`,
  );
}
assert.match(scalarCallback, /args\.Length\(\)\s*!=\s*0[\s\S]*v8_direct_typed_method_call/u);
assert.match(scalarCallback, /note_generated_method_dispatch/u);
assert.match(scalarCallback, /note_v8_method_plan_dispatch/u);
assert.doesNotMatch(scalarCallback, /v8_fast_api_enabled|FastApiCallbackOptions/u);
const callbackSelection = functionBody(
  bindings.slice(
    bindings.lastIndexOf("v8::FunctionCallback v8_callback_for_generated_method("),
  ),
  "v8::FunctionCallback v8_callback_for_generated_method(",
);
assert.match(callbackSelection, /generated_v8_zero_arg_scalar_method/u);
assert.match(callbackSelection, /v8_direct_typed_zero_arg_scalar_method_call/u);
assert.ok(
  callbackSelection.indexOf("generated_v8_zero_arg_scalar_method") <
    callbackSelection.indexOf("generated_v8_native_method_callback"),
  "ordinary scalar callback must be selected before the generic native signature callback.",
);

for (const [kind, dispatchName] of [
  ["bool", "dispatch_v8_generated_bool_arg_void_method"],
  ["int", "dispatch_v8_generated_int_arg_void_method"],
  ["float", "dispatch_v8_generated_float_arg_void_method"],
]) {
  const generatedInfos = [...generatedSource.matchAll(
    new RegExp(
      `const v8::CFunction \\*jsb_v8_fast_${kind}_arg_void_[A-Za-z0-9_]+_info\\(\\)`,
      "gu",
    ),
  )];
  assert.ok(
    generatedInfos.length > 1,
    `The single-${kind}-argument void Fast API family must be generated from registry metadata.`,
  );
  assert.match(generatedSource, new RegExp(dispatchName, "u"));
}

const generatedLookup = functionBody(
  generatedSource,
  "const v8::CFunction *generated_v8_fast_method(",
);
assert.match(generatedSource, /const V8FastMethodEntry kV8FastMethodEntries\[\]/u);
assert.match(generatedLookup, /while\s*\(low\s*<\s*high\)/u);
assert.match(generatedLookup, /middle\s*=\s*low\s*\+\s*\(high\s*-\s*low\)\s*\/\s*2/u);
assert.match(generatedLookup, /kV8FastMethodEntries\[middle\]\.key\s*<\s*key/u);
assert.doesNotMatch(
  generatedLookup,
  /if\s*\(\s*declaring_class_id\s*==|if\s*\(\s*method_id\s*==|switch\s*\(/u,
);
assert.doesNotMatch(generator, /set_process|rotate_x/u);

for (const [signature, nativeThunk] of [
  ["bool dispatch_v8_generated_zero_arg_bool_method(", "direct_thunk(validated_call, result)"],
  ["int64_t dispatch_v8_generated_zero_arg_int_method(", "direct_thunk(validated_call, result)"],
  ["double dispatch_v8_generated_zero_arg_float_method(", "direct_thunk(validated_call, result)"],
]) {
  const body = functionBody(bindings, signature);
  assert.match(body, /snapshot_v8_typed_object_receiver/u);
  assert.match(body, /is_typed_class_compatible/u);
  assert.match(body, new RegExp(nativeThunk.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"));
  assert.doesNotMatch(body, /method_id\s*==|switch\s*\(\s*method_id|options\.data/u);
}

for (const signature of [
  "void dispatch_v8_generated_bool_arg_void_method(",
  "void dispatch_v8_generated_int_arg_void_method(",
  "void dispatch_v8_generated_float_arg_void_method(",
]) {
  const body = functionBody(bindings, signature);
  assert.match(body, /snapshot_v8_typed_object_receiver/u);
  assert.match(body, /is_typed_class_compatible/u);
  assert.match(body, /direct_thunk\(call, value\)/u);
  assert.doesNotMatch(
    body,
    /method_id\s*==|switch\s*\(\s*method_id|options\.data|FunctionCallbackInfo/u,
  );
}

for (const counter of [
  "builtin_method_call_count",
  "fast_api_method_call_count",
  "fast_api_method_reject_count",
]) {
  assert.match(arenaHeader, new RegExp(counter, "u"));
  assert.match(arenaSource, new RegExp(counter, "u"));
}
assert.match(arenaHeader, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*?note_builtin_method_call/u);
assert.match(arenaSource, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*?callBuiltinMethodCount/u);
const builtinCallback = functionBody(bindings, "void v8_call_builtin_typed_method_internal(");
assert.match(
  builtinCallback,
  /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*?note_builtin_method_call/u,
  "callBuiltinMethod counter must be compiled out of release builds.",
);
assert.match(arenaHeader, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*?note_fast_api_method_result/u);
assert.match(arenaSource, /#if GODOTTSX_ENABLE_TEST_PROBES[\s\S]*?fastApiMethodCallCount/u);
assert.match(dispatchDiagnostic, /godottsx\/generated\/godot\.full\.generated\.js/u);
assert.match(dispatchDiagnostic, /godottsx\/generated\/godot\.full\.ids\.js/u);
assert.match(dispatchDiagnostic, /callBuiltinMethodCount/u);

require("./v8-scalar-carrier-regression.cjs");
console.log("V8 Fast API signature assets and safety quarantine regression passed.");
