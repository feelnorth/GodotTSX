#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const frameHeader = read("native/jsbradge_runtime/core/jsbradge_typed_call_frame.h");
const frameSource = read("native/jsbradge_runtime/core/jsbradge_typed_call_frame.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registrySource = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const v8Source = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generated = readRepositoryGeneratedTypedBindings(root);
const headless = read("godot-js-bridge-demo/tests/headless_v8_native_variant_ptrcall_validation.gd");
const runner = read("tests/run-godot-v8-native-variant-ptrcall-validation.cjs");
const minigameAbi = read("mini-game-host/shared-sdk/godot-typed-abi.js");
const failures = [];

check("call frame exposes the fixed native Variant view", () => {
  assert.match(frameHeader, /struct\s+JsBradgeNativeVariantView\s*\{[\s\S]*?const Variant \*input\s*=\s*nullptr;[\s\S]*?Variant \*inout\s*=\s*nullptr;[\s\S]*?Variant::Type type\s*=\s*Variant::NIL;[\s\S]*?\};/);
  assert.match(frameHeader, /JsBradgeNativeVariantView\s+native_variant_view\s*;/);
  assert.match(frameHeader, /const JsBradgeNativeVariantView \*native_variant_view\s*\(\s*int argument_index\s*\)\s*const\s*;/);
  assert.match(frameSource, /JsBradgeTypedCallFrame::native_variant_view\s*\(/);
});

check("V8 direct records install a view without a handle or typed-value container snapshot", () => {
  const body = functionBody(v8Source, "read_v8_typed_argument_envelope");
  const directStart = body.indexOf("is_v8_native_variant_wrapper");
  const directEnd = body.indexOf("if (inout)", directStart);
  assert.notEqual(directStart, -1);
  assert.notEqual(directEnd, -1);
  const direct = body.slice(directStart, directEnd);
  assert.match(direct, /require_v8_native_variant\s*\(\s*isolate\s*,\s*registry\s*,/);
  assert.match(direct, /native_variant_view\.input\s*=\s*&record->value/);
  assert.match(direct, /native_variant_view\.inout\s*=\s*inout\s*\?\s*&record->value\s*:\s*nullptr/);
  assert.match(direct, /native_variant_view\.type\s*=\s*record->value\.get_type\s*\(\s*\)/);
  assert.doesNotMatch(direct, /JSBRADGE_TYPED_ARG_HANDLE/);
  assert.doesNotMatch(direct, /JsBradgeTypedValueCodec::(?:encode_variant|from_variant|to_variant)/);
  assert.doesNotMatch(direct, /variant_cells?\s*\(|VariantCell|\.handle\s*=/);
});

check("generated decode consumes native views first and fails closed instead of falling back", () => {
  for (const source of [generator, generated]) {
    assert.match(source, /decode_variant_argument/);
    assert.match(source, /native_variant_view\s*\(/);
    assert.match(source, /native_view->input/);
    assert.match(source, /native_view->type/);
    assert.match(source, /JSBRADGE_TYPED_ARG_NATIVE_VARIANT/);
    const nativeView = source.indexOf("native_variant_view");
    const codec = source.indexOf("JsBradgeTypedValueCodec::to_variant", nativeView);
    assert.notEqual(nativeView, -1);
    assert.notEqual(codec, -1);
    assert.ok(nativeView < codec, "native view must be checked before the wire codec");
  }
  assert.match(generator, /decode_variant_argument\([^)]*call_frame/);
  assert.match(generator, /decode_packed_variant_argument/);
  assert.match(generator, /make_variant_argument_array\([^)]*call_frame/);
});

check("MethodBind ptrcall receives the call frame and decodes container views directly", () => {
  assert.match(registryHeader, /try_call_methodbind_ptrcall_method\([\s\S]*?const JsBradgeTypedCallFrame &frame/);
  const legacyCallV2 = functionBody(registrySource, "JsBradgeTypedBindingRegistry::call_typed_method_v2");
  assert.match(
    legacyCallV2,
    /call_typed_method_v2_validated\(class_id,\s*method_id,\s*validated,\s*frame\)/,
    "the handle compatibility entry must delegate to the validated call path",
  );
  const validatedCallV2 = functionBody(
    registrySource,
    "JsBradgeTypedBindingRegistry::call_typed_method_v2_validated",
  );
  assert.match(validatedCallV2, /call_typed_method_v2_validated_internal\([\s\S]*?frame/);
  const validatedCallV2Internal = functionBody(
    registrySource,
    "JsBradgeTypedBindingRegistry::call_typed_method_v2_validated_internal",
  );
  assert.match(validatedCallV2Internal, /try_call_methodbind_ptrcall_method\([\s\S]*?frame/);
  const dispatch = functionBody(registrySource, "dispatch_signature_family_methodbind_ptrcall");
  assert.match(dispatch, /native_variant_view\s*\(/);
  assert.match(dispatch, /decode_ptrcall_arg\([\s\S]*?native_view/);
  assert.match(registrySource, /decode_ptrcall_variant_container_arg\([\s\S]*?const JsBradgeNativeVariantView \*native_view/);
  const containerDecode = functionBody(registrySource, "decode_ptrcall_variant_container_arg");
  assert.match(containerDecode, /native_view->input/);
  assert.doesNotMatch(ifBranch(containerDecode, "if (native_view != nullptr)"), /JsBradgeTypedValueCodec::to_variant/);
  assert.match(registrySource, /decode_ptrcall_packed_array_arg\([\s\S]*?const JsBradgeNativeVariantView \*native_view/);
  const packedDecode = functionBody(registrySource, "decode_ptrcall_packed_array_arg");
  assert.match(packedDecode, /native_view->input/);
});

check("native inout mutation staging stays on Variant views", () => {
  const stage = functionBody(frameSource, "JsBradgeTypedCallFrame::stage_mutation");
  assert.match(stage, /source->native_variant_view\.inout/);
  assert.match(stage, /native_variant_value\s*=\s*value/);
  assert.doesNotMatch(ifBranch(stage, "if (has_native_variant)"), /JsBradgeTypedValueCodec::from_variant/);
  assert.match(frameHeader, /Variant\s+native_variant_value\s*;/);
});

check("return materialization and CallOutcome preserve the original wrapper identity", () => {
  const outcome = functionBody(v8Source, "make_v8_call_outcome");
  assert.match(outcome, /remember_v8_call_frame_native_variants/);
  assert.doesNotMatch(outcome, /descriptor->value\.variant_value/);
  const remember = functionBody(v8Source, "remember_v8_call_frame_native_variants");
  assert.match(remember, /descriptor->native_variant_view/);
  assert.match(remember, /remember_live_record/);
  assert.match(v8Source, /typed_return_to_v8_value_with_frame/);
  const withFrame = functionBody(v8Source, "typed_return_to_v8_value_with_frame");
  assert.match(withFrame, /V8VariantMaterializationScope/);
  assert.match(withFrame, /remember_v8_call_frame_native_variants/);
  assert.match(withFrame, /typed_return_to_v8_value/);
});

check("wrong-runtime validation happens before a view is installed", () => {
  const envelopeBody = functionBody(v8Source, "read_v8_typed_argument_envelope");
  const requireIndex = envelopeBody.indexOf("require_v8_native_variant");
  const viewIndex = envelopeBody.indexOf("native_variant_view.input");
  assert.notEqual(requireIndex, -1);
  assert.notEqual(viewIndex, -1);
  assert.ok(requireIndex < viewIndex);
  assert.match(read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp"), /JSB_RUNTIME_MISMATCH/);
});

check("the Windows V8 fixture proves cross-runtime ownership rejection", () => {
  assert.doesNotMatch(headless, /["']wrongRuntimeGuard["']\s*:\s*true/);
  assert.match(headless, /run_v8_native_variant_cross_runtime_typed_call_probe\s*\(/);
  assert.match(headless, /wrong_runtime_probe/);
  for (const field of [
    "attempted",
    "rejected",
    "errorCode",
    "errorMessage",
    "sourceRecordInjected",
    "sourceRuntimeId",
    "targetRuntimeId",
    "sourceDispatchUnchanged",
    "targetDispatchUnchanged",
    "sourceArenaUnchanged",
    "targetArenaUnchanged",
    "sourceStoreUnchanged",
    "targetStoreUnchanged",
    "sourceIdentityPreserved",
    "targetIdentityPreserved",
    "noLeak",
  ]) {
    assert.match(`${headless}\n${runner}`, new RegExp(field));
  }
  assert.match(runner, /wrongRuntimeProbe/);
  assert.match(runner, /JSB_RUNTIME_MISMATCH/);
  assert.match(runner, /Native Variant record is not owned by this runtime/);
});

check("scalar and object descriptors plus mini-game Typed ABI v2 remain intact", () => {
  const descriptorBody = functionBody(v8Source, "v8_value_to_typed_descriptor");
  assert.match(descriptorBody, /v8_value_to_typed_value_checked/);
  assert.match(registrySource, /decode_ptrcall_object_arg/);
  assert.match(registrySource, /JsBradgeTypedValueCodec::decode_(?:bool|int|float|vector3)/);
  assert.match(minigameAbi, /TYPED_ABI_VERSION\s*=\s*2|typed-abi-v2/i);
});

check("the release V8 fixture covers behavior and isolation without other-platform builds", () => {
  for (const marker of [
    "ordinaryInput",
    "returnContainer",
    "returnIdentity",
    "packedReturnIdentity",
    "inoutIdentity",
    "sameContainerMultipleArgs",
    "nestedIdentity",
    "cyclicIdentity",
    "callOutcome",
    "runtimeIsolation",
    "wrongRuntimeGuard",
    "variantCellStoreUnchanged",
  ]) {
    assert.match(`${headless}\n${runner}`, new RegExp(marker));
  }
  assert.match(runner, /windows["',\s]+release-v8["',\s]+jsbradge_runtime\.dll/);
  assert.match(runner, /createHash\s*\(\s*["']sha256["']\s*\)/);
  assert.match(runner, /headless_v8_native_variant_ptrcall_validation\.gd/);
  assert.match(runner, /task6_v8_native_variant_ptrcall_validation_passed/);
  assert.doesNotMatch(runner, /build:native-runtime-(?:android|web)|package:(?:wechat|douyin)|HEAPU8|WebAssembly\.Memory/);
});

check("the fixture receives its engine host through the backend-private dispatch payload", () => {
  assert.match(headless, /register_external_object\(/);
  assert.match(headless, /"object"\s*:\s*host_ref/);
  assert.match(headless, /call_ts_instance\(/);
  assert.match(runner, /const host = context\.object;/);
  assert.doesNotMatch(runner, /new\s+sdk\.Object\s*\([^)]*(?:handle|Handle)[^)]*\)/);
});

assert.equal(
  failures.length,
  0,
  `V8 native Variant ptrcall view regression is RED:\n- ${failures.join("\n- ")}`,
);

console.log("V8 native Variant ptrcall view regression passed.");

function check(label, callback) {
  try {
    callback();
  } catch (error) {
    failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const candidates = source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"));
  let open = -1;
  for (const candidate of candidates) {
    const argumentsOpen = source.indexOf("(", candidate.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] || "")) next += 1;
    if (source[next] === "{") {
      open = next;
      break;
    }
  }
  assert.notEqual(open, -1, `missing function: ${signature}`);
  const close = matchingDelimiter(source, open, "{", "}");
  assert.notEqual(close, -1, `unclosed function: ${signature}`);
  return source.slice(open, close + 1);
}

function ifBranch(source, marker) {
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `missing branch: ${marker}`);
  const open = source.indexOf("{", markerIndex);
  const close = matchingDelimiter(source, open, "{", "}");
  assert.notEqual(close, -1, `unclosed branch: ${marker}`);
  return source.slice(open, close + 1);
}

function matchingDelimiter(source, open, openCharacter, closeCharacter) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === openCharacter) depth += 1;
    if (source[index] === closeCharacter) depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `missing file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8").replace(/^\uFEFF/, "");
}
