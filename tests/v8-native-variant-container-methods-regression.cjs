#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const moduleHeaderPath = "native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.h";
const moduleSourcePath = "native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.cpp";
const wrapperSourcePath = "native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp";
const stringConversionSourcePath = "native/jsbradge_runtime/backends/v8/v8_string_conversion.cpp";
const typedHeaderPath = "native/jsbradge_runtime/backends/v8/v8_typed_bindings.h";
const typedSourcePath = "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp";
const runtimeSourcesPath = "native/jsbradge_runtime/build/scons/runtime_sources.py";
const contractPath = "js-core/godot-native-containers.ts";
const fixturePath = "godot-js-bridge-demo/tests/headless_v8_native_variant_container_validation.gd";
const runnerPath = "tests/run-godot-v8-native-variant-container-validation.cjs";
const v8BackendPath = "native/jsbradge_runtime/backends/v8";
const failures = [];

let moduleHeader = "";
let moduleSource = "";
let wrapperSource = "";
let typedHeader = "";
let typedSource = "";
let nativeContainersSource = "";

check("direct container method module exists and is compiled", () => {
  moduleHeader = read(moduleHeaderPath);
  moduleSource = read(moduleSourcePath);
  nativeContainersSource = read(contractPath);
  assert.match(
    read(runtimeSourcesPath),
    /["']backends\/v8\/v8_native_variant_container_methods\.cpp["']/,
  );
  assert.match(
    read(runtimeSourcesPath),
    /["']backends\/v8\/v8_string_conversion\.cpp["']/,
  );
});

check("Godot String output uses the shared Latin-1/UTF-16 conversion", () => {
  const conversion = read(stringConversionSourcePath);
  typedSource = read(typedSourcePath);
  assert.match(conversion, /NewFromOneByte\s*\(/);
  assert.match(conversion, /NewFromTwoByte\s*\(/);
  assert.match(conversion, /0xD800U/);
  assert.match(conversion, /0xDC00U/);
  assert.match(conversion, /JSBRADGE_STACK_UTF16_CAPACITY/);
  assert.match(typedSource, /VariantInternal::get_string\s*\(\s*&value\s*\)/);
  assert.doesNotMatch(typedSource, /make_v8_string\s*\(\s*isolate\s*,\s*String\s*\(\s*value\s*\)\s*\)/);
  assert.match(moduleHeader, /defined\s*\(\s*DEBUG_ENABLED\s*\)\s*\|\|\s*JSBRADGE_ENABLE_TEST_PROBES/);
});

check("constructor initialization uses an explicit native receiver protocol", () => {
  assert.doesNotMatch(nativeContainersSource, /\.(?:call|apply)\s*\(/);
  assert.match(moduleSource, /resolve_explicit_native_receiver/);
  assert.match(moduleSource, /argument_offset/);
});

check("public wrapper method names match the TypeScript contract", () => {
  const contract = read(contractPath);
  const arrayContract = interfaceBody(contract, "GodotArray");
  const dictionaryContract = interfaceBody(contract, "GodotDictionary");
  const packedContract = interfaceBody(contract, "GodotPackedArrayRef");
  for (const name of ["length", "get", "set", "push", "erase", "clear", "duplicate", "snapshot", "dispose"]) {
    assert.match(arrayContract, new RegExp(`\\b${name}\\b`));
    assert.match(moduleSource, new RegExp(`["']${name}["']`));
  }
  for (const name of ["get", "set", "has", "erase", "clear", "entries", "duplicate", "snapshot", "dispose"]) {
    assert.match(dictionaryContract, new RegExp(`\\b${name}\\b`));
    assert.match(moduleSource, new RegExp(`["']${name}["']`));
  }
  for (const name of ["length", "get", "set", "push", "clear", "duplicate", "snapshot", "dispose"]) {
    assert.match(packedContract, new RegExp(`\\b${name}\\b`));
    assert.match(moduleSource, new RegExp(`["']${name}["']`));
  }
  assert.match(arrayContract, /push\s*\(\s*\.\.\._?values/);
  assert.match(packedContract, /push\s*\(\s*\.\.\._?values/);
  assert.match(dictionaryContract, /entries\s*\(\s*\)\s*:\s*IterableIterator/);
  assert.doesNotMatch(moduleSource, /["'](?:size|pushBack|push_back)["']/);
});

check("all callbacks strictly unwrap a record and operate on record value", () => {
  assert.match(moduleHeader, /install_v8_native_variant_container_methods/);
  assert.match(moduleSource, /require_v8_native_variant_callback\s*\(/);
  assert.match(moduleSource, /record->value/);
  assert.match(moduleSource, /VariantInternal::get_array\s*\(\s*&record->value\s*\)/);
  assert.match(moduleSource, /VariantInternal::get_dictionary\s*\(\s*&record->value\s*\)/);
  assert.doesNotMatch(moduleSource, /Array\s*\(\s*record->value\s*\)/);
  assert.doesNotMatch(moduleSource, /Dictionary\s*\(\s*record->value\s*\)/);
  assert.doesNotMatch(
    moduleSource,
    /VariantCell|variant_cell|variant_cells\s*\(|release_queue|JSON/,
  );
});

check("all twelve native container types have production templates", () => {
  for (const type of [
    "ARRAY",
    "DICTIONARY",
    "PACKED_BYTE_ARRAY",
    "PACKED_INT32_ARRAY",
    "PACKED_INT64_ARRAY",
    "PACKED_FLOAT32_ARRAY",
    "PACKED_FLOAT64_ARRAY",
    "PACKED_STRING_ARRAY",
    "PACKED_VECTOR2_ARRAY",
    "PACKED_VECTOR3_ARRAY",
    "PACKED_VECTOR4_ARRAY",
    "PACKED_COLOR_ARRAY",
  ]) {
    assert.match(moduleSource, new RegExp(`Variant::${type}\\b`), `missing ${type}`);
  }
  for (const type of [
    "PackedByteArray",
    "PackedInt32Array",
    "PackedInt64Array",
    "PackedFloat32Array",
    "PackedFloat64Array",
    "PackedStringArray",
    "PackedVector2Array",
    "PackedVector3Array",
    "PackedVector4Array",
    "PackedColorArray",
  ]) {
    assert.match(moduleSource, new RegExp(`\\b${type}\\b`), `missing concrete ${type} access`);
  }
});

check("packed conversions enforce range and typed object contracts", () => {
  assert.match(moduleSource, /numeric_limits\s*<\s*uint8_t\s*>/);
  assert.match(moduleSource, /numeric_limits\s*<\s*int32_t\s*>/);
  assert.match(moduleSource, /JSBRADGE_MAX_SAFE_INTEGER/);
  assert.match(moduleSource, /IsBigInt\s*\(/);
  assert.match(moduleSource, /IsString\s*\(/);
  for (const type of ["VECTOR2", "VECTOR3", "VECTOR4", "COLOR"]) {
    assert.match(moduleSource, new RegExp(`Variant::${type}\\b`));
  }
  for (const code of ["JSB_TYPE_MISMATCH", "JSB_OUT_OF_RANGE"]) {
    assert.match(moduleSource, new RegExp(code));
  }
  const packedGet = functionBody(moduleSource, "packed_get");
  assert.match(moduleSource, /v8::MaybeLocal\s*<\s*v8::Value\s*>\s+packed_get\s*\(/);
  assert.doesNotMatch(
    packedGet,
    /ToLocalChecked\s*\(/,
    "packed get conversion must preserve pending V8 exceptions",
  );
});

check("packed vector and color conversion uses strict type-specific codecs", () => {
  typedHeader = read(typedHeaderPath);
  typedSource = read(typedSourcePath);
  const inputConversion = functionBody(moduleSource, "convert_packed_input");
  const outputConversion = functionBody(moduleSource, "packed_get");
  const exactTypeCheck = functionBody(typedSource, "has_exact_v8_godot_type");
  assert.match(exactTypeCheck, /cached_v8_name_godot_type/);
  assert.match(exactTypeCheck, /StrictEquals/);
  for (const type of ["vector2", "vector3", "vector4", "color"]) {
    const decoder = `decode_v8_typed_${type}`;
    const encoder = `encode_v8_typed_${type}`;
    assert.match(typedHeader, new RegExp(`\\b${decoder}\\s*\\(`));
    assert.match(typedHeader, new RegExp(`\\b${encoder}\\s*\\(`));
    assert.match(inputConversion, new RegExp(`\\b${decoder}\\s*\\(`));
    assert.match(outputConversion, new RegExp(`\\b${encoder}\\s*\\(`));
    const decoderBody = functionBody(typedSource, decoder);
    assert.match(decoderBody, /has_exact_v8_godot_type/);
    assert.match(decoderBody, /std::isfinite/);
  }
  assert.doesNotMatch(
    inputConversion,
    /v8_value_to_godot_variant|convert_variant_argument|JsBradgeTypedValueCodec/,
  );
  assert.doesNotMatch(
    outputConversion,
    /godot_variant_to_v8_value|JsBradgeTypedValueCodec/,
  );
});

check("real V8 container validation loads the commercial native-value prototypes first", () => {
  const fixture = read(fixturePath);
  const runner = read(runnerPath);
  assert.match(fixture, /TYPED_SDK_MANIFEST/);
  assert.match(fixture, /load_bundle_manifest\s*\(/);
  assert.match(fixture, /registryImmutable/);
  assert.match(fixture, /vector2PrototypeVisible/);
  assert.match(fixture, /colorPrototypeVisible/);
  assert.match(runner, /__jsbradgeNativeValuePrototypesV1/);
  assert.match(runner, /prepareTypedSdkBundle\s*\(/);
  assert.match(runner, /businessLogicOwner:\s*["']typescript["']/);
});

check("nested containers use structural identity and bounded snapshots", () => {
  assert.match(moduleSource, /make_v8_native_variant_wrapper\s*\(/);
  assert.match(moduleSource, /JSB_CYCLIC_VARIANT_SNAPSHOT/);
  assert.match(moduleSource, /JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED/);
  assert.match(moduleSource, /JSBRADGE_VARIANT_SNAPSHOT_MAX_DEPTH/);
  assert.match(moduleSource, /JSBRADGE_VARIANT_SNAPSHOT_MAX_NODES/);
  assert.match(moduleSource, /UtilityFunctions::is_same\s*\(/);
  assert.doesNotMatch(moduleSource, /_native_ptr\s*\(\s*\)/);
  assert.match(moduleSource, /SnapshotPathGuard/);
  assert.match(moduleSource, /duplicate\s*\(\s*deep\s*\)/);
  assert.match(moduleSource, /v8::Symbol::GetIterator\s*\(/);
});

check("typed conversion uses only direct native wrappers", () => {
  wrapperSource = read(wrapperSourcePath);
  typedHeader = read(typedHeaderPath);
  typedSource = read(typedSourcePath);
  assert.match(typedHeader, /v8_value_to_godot_variant\s*\(/);
  assert.match(typedHeader, /godot_variant_to_v8_value\s*\(/);
  assert.match(typedSource, /is_v8_native_variant_wrapper\s*\(/);
  assert.match(typedSource, /require_v8_native_variant\s*\(/);
  assert.match(typedSource, /make_v8_native_variant_wrapper\s*\(/);
  assert.doesNotMatch(
    `${typedHeader}\n${typedSource}`,
    /V8OwnedVariantCell|V8VariantCellTemplateCache|VariantCellHandle|VariantCellReleaseQueue|\bvariant_cells\s*\(\s*\)/,
  );
});

check("generic V8 input conversion is cycle-safe, bounded, and integer-lossless", () => {
  typedSource = read(typedSourcePath);
  assert.match(typedSource, /V8VariantInputConversionContext/);
  assert.match(typedSource, /V8VariantInputPathGuard/);
  assert.match(typedSource, /JSBRADGE_VARIANT_INPUT_MAX_DEPTH/);
  assert.match(typedSource, /JSBRADGE_VARIANT_INPUT_MAX_NODES/);
  assert.match(typedSource, /JSB_CYCLIC_VARIANT_INPUT/);
  assert.match(typedSource, /JSB_VARIANT_INPUT_LIMIT_EXCEEDED/);
  assert.match(typedSource, /StrictEquals\s*\(/);
  const conversion = functionBody(typedSource, "v8_value_to_variant_with_context");
  const scalarConversion = functionBody(
    typedSource,
    "try_v8_scalar_value_to_godot_variant",
  );
  assert.match(conversion, /try_v8_scalar_value_to_godot_variant\s*\(/);
  assert.match(scalarConversion, /v8_bigint_to_int64\s*\(/);
  assert.match(scalarConversion, /std::isfinite\s*\(/);
  assert.match(scalarConversion, /std::trunc\s*\(/);
  assert.match(scalarConversion, /JSBRADGE_MAX_SAFE_INTEGER/);
  assert.doesNotMatch(
    scalarConversion,
    /const\s+int64_t\s+integer\s*=\s*int64_t\s*\(\s*number\s*\)/,
  );
  const error = functionBody(typedSource, "throw_typed_error");
  assert.match(error, /HasPendingException\s*\(/);
});

check("dictionary key materialization is lossless or fails closed", () => {
  typedSource = read(typedSourcePath);
  for (const type of ["STRING_NAME", "NODE_PATH"]) {
    assert.match(typedSource, new RegExp(`case\\s+Variant::${type}`));
  }
  for (const tag of ["StringName", "NodePath"]) {
    assert.match(typedSource, new RegExp(`godot_type\\s*==\\s*["']${tag}["']`));
  }
  assert.match(moduleSource, /is_lossless_dictionary_key_type\s*\(/);
  assert.match(moduleSource, /JSB_UNSUPPORTED_VARIANT_KEY_TYPE/);
  const pairs = functionBody(moduleSource, "dictionary_pairs");
  assert.match(pairs, /public_dictionary_key_value\s*\(/);
  const snapshot = functionBody(moduleSource, "snapshot_value");
  assert.match(snapshot, /public_dictionary_key_value\s*\(/);
  const outputConversion = functionBody(typedSource, "variant_to_v8_value");
  assert.match(
    outputConversion,
    /case\s+Variant::NODE_PATH\s*:\s*return\s+make_v8_tagged_string_object\s*\(\s*isolate\s*,\s*context\s*,\s*["']NodePath["']/,
  );
  assert.doesNotMatch(
    outputConversion,
    /case\s+Variant::NODE_PATH\s*:\s*case\s+Variant::RID/,
  );
});

check("all Vector and Color typed input paths reject non-finite components", () => {
  typedSource = read(typedSourcePath);
  for (const reader of [
    "read_v8_vector2_object",
    "read_v8_vector3_object",
    "read_v8_vector4_object",
    "read_v8_color_object",
  ]) {
    assert.match(functionBody(typedSource, reader), /std::isfinite/);
  }
});

check("the complete V8 backend is free of the cell ownership path", () => {
  for (const file of readSourceFiles(v8BackendPath, /\.(?:cpp|h)$/)) {
    assert.doesNotMatch(
      stripCppComments(file.source),
      /VariantCellHandle\b|VariantCellReleaseQueue\b|\bvariant_cells\s*\(\s*\)/,
      file.relativePath,
    );
  }
});

check("real fixture covers methods, aliasing, cycles, errors, and stress", () => {
  const fixture = read(fixturePath);
  const runtimeEvidence = [
    "methodMatrixComplete",
    "arrayMethods",
    "dictionaryMethods",
    "packedMethods",
    "packedSetPushMethods",
    "arrayValueSemantics",
    "arrayNestedSnapshotContents",
    "arrayDuplicateSemantics",
    "dictionaryValueSemantics",
    "dictionaryEntriesSnapshotContents",
    "dictionaryDuplicateSemantics",
    "packedValueSemantics",
    "packedDuplicateIsolation",
    "packedSnapshotContents",
    "byteBoundaries",
    "int32Boundaries",
    "int64Boundaries",
    "int64InputValidation",
    "float32Boundaries",
    "float64Boundaries",
    "floatSpecialValues",
    "vectorColorComponents",
    "typedVectorColorValidation",
    "rangeErrors",
    "typeErrors",
    "strictPackedTypeErrors",
    "nestedArrayAlias",
    "nestedArrayAliasObservedByWrapper",
    "nestedDictionaryAlias",
    "nestedDictionaryAliasObservedByWrapper",
    "shallowDuplicateAlias",
    "deepDuplicateIsolation",
    "selfCycleRejected",
    "mutualCycleRejected",
    "snapshotDepthBelowLimit",
    "snapshotDepthLimitRejected",
    "snapshotNodeLimitRejected",
    "snapshotSharedDagAllowed",
    "cyclicArrayPushAtomic",
    "cyclicArraySetAtomic",
    "cyclicDictionarySetAtomic",
    "cyclicMutualInputRejected",
    "inputDepthBelowLimit",
    "inputDepthLimitRejected",
    "inputNodeLimitRejected",
    "inputSharedDagAllowed",
    "dictionaryStringNameKeyRoundTrip",
    "dictionaryNodePathKeyRoundTrip",
    "unsupportedDictionaryKeyRejected",
    "genericInt64Boundaries",
    "genericIntInputValidation",
    "dictionaryInt64KeyRoundTrip",
    "genericVectorFiniteValidation",
    "variadicArrayPushAtomic",
    "variadicBytePushAtomic",
    "variadicVectorPushAtomic",
    "ordinaryNestedSnapshot",
    "ordinaryNestedSnapshotContents",
    "disposedRejected",
    "stringEncodingRoundTrip",
    "stringAsciiRoundTrip",
    "stringChineseRoundTrip",
    "stringNonBmpRoundTrip",
    "stringEmptyRoundTrip",
    "stringLongRoundTrip",
    "stressDeltaExact",
    "stressZeroLeak",
  ];
  for (const evidence of runtimeEvidence) {
    assert.match(fixture, new RegExp(evidence));
    assert.match(
      moduleSource,
      new RegExp(`report\\s*\\[\\s*["']${evidence}["']\\s*\\]\\s*=`),
      `native fixture does not report ${evidence}`,
    );
  }
  assert.match(fixture, /100000/);
  assert.match(fixture, /JSB_CYCLIC_VARIANT_SNAPSHOT/);
  assert.match(fixture, /JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED/);
  assert.match(fixture, /JSB_CYCLIC_VARIANT_INPUT/);
  assert.match(fixture, /JSB_VARIANT_INPUT_LIMIT_EXCEEDED/);
  assert.match(fixture, /JSB_UNSUPPORTED_VARIANT_KEY_TYPE/);
});

check("real fixture derives semantic evidence from concrete wrapper value checks", () => {
  const selfTest = functionBody(moduleSource, "run_v8_native_variant_container_self_test");
  const fixtures = [
    ["arrayValueSemantics", "array_value_semantics", "run_array_value_semantics_fixture"],
    ["arrayDuplicateSemantics", "array_duplicate_semantics", "run_array_duplicate_semantics_fixture"],
    ["dictionaryValueSemantics", "dictionary_value_semantics", "run_dictionary_value_semantics_fixture"],
    ["dictionaryDuplicateSemantics", "dictionary_duplicate_semantics", "run_dictionary_duplicate_semantics_fixture"],
    ["packedValueSemantics", "packed_value_semantics", "run_packed_value_semantics_fixture"],
    ["float32Boundaries", "float32_boundaries", "run_float32_boundary_fixture"],
    ["float64Boundaries", "float64_boundaries", "run_float64_boundary_fixture"],
    ["floatSpecialValues", "float_special_values", "run_float_special_value_fixture"],
    ["typedVectorColorValidation", "typed_vector_color_validation", "run_typed_vector_color_validation_fixture"],
    ["snapshotDepthBelowLimit", "snapshot_depth_below_limit", "run_snapshot_budget_fixture"],
    ["cyclicArrayPushAtomic", "cyclic_array_push_atomic", "run_input_cycle_atomicity_fixture"],
    ["dictionaryStringNameKeyRoundTrip", "dictionary_string_name_key_round_trip", "run_dictionary_key_fixture"],
    ["genericInt64Boundaries", "generic_int64_boundaries", "run_generic_int64_fixture"],
    ["variadicArrayPushAtomic", "variadic_array_push_atomic", "run_variadic_push_atomicity_fixture"],
  ];
  for (const [evidence, variable, helper] of fixtures) {
    assert.match(selfTest, new RegExp(`bool\\s+${variable}\\s*=\\s*${helper}\\s*\\(`));
    assert.match(
      selfTest,
      new RegExp(`report\\s*\\[\\s*["']${evidence}["']\\s*\\]\\s*=\\s*${variable}\\s*;`),
    );
    assert.match(selfTest, new RegExp(`report\\s*\\[\\s*["']ok["']\\s*\\][\\s\\S]*${variable}`));
  }

  const arrayBody = functionBody(moduleSource, "run_array_value_semantics_fixture");
  for (const method of ["get", "set", "push", "clear", "snapshot"]) {
    assert.match(arrayBody, new RegExp(`["']${method}["']`));
  }
  assert.match(arrayBody, /fixture_value_matches/);
  assert.match(arrayBody, /read_length/);

  const dictionaryBody = functionBody(moduleSource, "run_dictionary_value_semantics_fixture");
  for (const method of ["set", "get", "has", "erase", "clear", "entries", "snapshot"]) {
    assert.match(dictionaryBody, new RegExp(`["']${method}["']`));
  }
  assert.match(dictionaryBody, /fixture_value_matches/);

  const packedBody = functionBody(moduleSource, "run_packed_value_semantics_fixture");
  for (const method of ["set", "push", "get", "duplicate", "snapshot", "clear"]) {
    assert.match(packedBody, new RegExp(`["']${method}["']`));
  }
  assert.match(packedBody, /fixture_snapshot_matches_values/);
  assert.match(packedBody, /duplicate_isolated/);
});

check("real fixture names every packed type and concrete numeric boundary", () => {
  const selfTest = functionBody(moduleSource, "run_v8_native_variant_container_self_test");
  for (const type of [
    "PackedByteArray",
    "PackedInt32Array",
    "PackedInt64Array",
    "PackedFloat32Array",
    "PackedFloat64Array",
    "PackedStringArray",
    "PackedVector2Array",
    "PackedVector3Array",
    "PackedVector4Array",
    "PackedColorArray",
  ]) {
    assert.match(selfTest, new RegExp(`\\b${type}\\b`));
  }
  assert.match(selfTest, /Int32::New\s*\(\s*isolate\s*,\s*-1\s*\)/);
  assert.match(selfTest, /Int32::New\s*\(\s*isolate\s*,\s*256\s*\)/);
  assert.match(selfTest, /Number::New\s*\(\s*isolate\s*,\s*1\.5\s*\)/);
  assert.match(selfTest, /numeric_limits\s*<\s*int32_t\s*>\s*::\s*min\s*\(\s*\)/);
  assert.match(selfTest, /numeric_limits\s*<\s*int32_t\s*>\s*::\s*max\s*\(\s*\)/);
  assert.match(selfTest, /positive_two_to_63/);
  assert.match(selfTest, /JSBRADGE_MAX_SAFE_INTEGER/);

  const float32 = functionBody(moduleSource, "run_float32_boundary_fixture");
  const float64 = functionBody(moduleSource, "run_float64_boundary_fixture");
  for (const member of ["min", "denorm_min", "max", "epsilon"]) {
    assert.match(float32, new RegExp(`numeric_limits\\s*<\\s*float\\s*>\\s*::\\s*${member}`));
    assert.match(float64, new RegExp(`numeric_limits\\s*<\\s*double\\s*>\\s*::\\s*${member}`));
  }
  assert.match(float32, /-1\.25/);
  assert.match(float64, /-1\.25/);
  const special = functionBody(moduleSource, "run_float_special_value_fixture");
  assert.match(special, /quiet_NaN/);
  assert.match(special, /-std::numeric_limits\s*<\s*double\s*>\s*::\s*infinity/);

  const typedValidation = functionBody(moduleSource, "run_typed_vector_color_validation_fixture");
  for (const type of ["Vector2", "Vector3", "Vector4", "Color"]) {
    assert.match(typedValidation, new RegExp(`\\b${type}\\s*\\(`));
  }
  for (const kind of ["WRONG_TAG", "MISSING_FIELD", "POSITIVE_INFINITY", "NAN_VALUE"]) {
    assert.match(typedValidation, new RegExp(`InvalidTypedInputKind::${kind}`));
  }
});

check("stress fixture reports isolated exact arena deltas", () => {
  const selfTest = functionBody(moduleSource, "run_v8_native_variant_container_self_test");
  const fixture = read(fixturePath);
  for (const field of [
    "stressAllocationOrReuseDelta",
    "stressExplicitDisposeDelta",
    "stressExplicitRecycledRecordDelta",
    "stressGcReleaseRequestDelta",
    "stressRecordReleaseDelta",
    "stressGcDirectRecycleDelta",
    "stressGcEnqueueDelta",
    "stressDrainedRecordDelta",
  ]) {
    assert.match(selfTest, new RegExp(`report\\s*\\[\\s*["']${field}["']\\s*\\]\\s*=`));
    assert.match(fixture, new RegExp(`["']${field}["']`));
  }
  assert.match(fixture, /int\s*\(\s*report\.get\(key,\s*-1\)\s*\)\s*==\s*100000/);
  assert.match(fixture, /int\s*\(\s*report\.get\(key,\s*-1\)\s*\)\s*==\s*0/);
  assert.match(fixture, /int\s*\(\s*stress_arena\.get\(key,\s*-1\)\s*\)\s*==\s*0/);
  assert.match(selfTest, /stress_before\s*=\s*registry->native_variants\(\)\.snapshot\(\)/);
  assert.match(selfTest, /stress_after\s*=\s*registry->native_variants\(\)\.snapshot\(\)/);
  assert.match(selfTest, /stress_successful_wrapper_count\s*\+=\s*1/);
  assert.match(selfTest, /report\s*\[\s*["']stressWrapperCount["']\s*\]\s*=\s*stress_successful_wrapper_count/);
  assert.match(selfTest, /stress_gc_direct_recycle_delta\s*==\s*0/);
  assert.match(selfTest, /stress_gc_release_request_delta\s*==\s*0/);
  assert.match(selfTest, /stress_gc_enqueue_delta\s*==\s*0/);
  assert.match(selfTest, /stress_drained_record_delta\s*==\s*0/);
  assert.match(selfTest, /stress_record_release_delta\s*==\s*stress_wrapper_count/);
  assert.match(selfTest, /outstandingBackingStoreCount/);
  assert.match(fixture, /outstandingBackingStoreCount/);
  assert.match(fixture, /outstandingBackingStoreCount["']?,\s*-1\)\s*\)\s*==\s*0/);
  assert.doesNotMatch(
    `${selfTest}\n${fixture}`,
    /gcReleaseToken|GcReleaseToken|acquire_gc_release/,
  );
});

check("runner proves fresh isolated Windows V8 execution and fatal cleanup", () => {
  const runner = read(runnerPath);
  for (const evidence of [
    "debug-v8",
    ".generated-checks",
    "nativeBuildInputs",
    "headlessFixture",
    "runner",
    "godotExecutable",
    "validationCommand",
    "sourceSha256",
    "generatedSha256",
    "canonicalSha256Before",
    "canonicalSha256After",
    "exitCode",
    "v8_native_variant_container_validation_passed:v8:100000",
  ]) {
    assert.match(runner, new RegExp(evidence.replaceAll(".", "\\.")));
  }
  for (const buildInput of [
    "SConstruct",
    "runtime_sources.py",
    "v8_backend.py",
    "output_paths.py",
    "v8_native_variant_container_methods.cpp",
    "v8_native_variant_wrapper.cpp",
    "v8_string_conversion.cpp",
    "v8_typed_bindings.cpp",
  ]) {
    assert.match(runner, new RegExp(buildInput.replaceAll(".", "\\.")));
  }
  const requiredInputs = runner.match(
    /const requiredNativeBuildInputs\s*=\s*\[([\s\S]*?)\]\.map/,
  );
  assert.ok(requiredInputs, "runner requiredNativeBuildInputs is not statically inspectable");
  for (const buildInput of [
    "v8_native_variant_container_methods.cpp",
    "v8_native_variant_wrapper.cpp",
    "v8_string_conversion.cpp",
    "v8_typed_bindings.cpp",
  ]) {
    assert.match(
      requiredInputs[1],
      new RegExp(buildInput.replaceAll(".", "\\.")),
      `${buildInput} must be an explicit required native build input`,
    );
  }
  assert.match(runner, /sourceDllStat\.mtimeMs\s*>=\s*newestNativeSourceMtimeMs/);
  assert.match(runner, /try\s*\{[\s\S]*spawnSync[\s\S]*\}\s*finally\s*\{/);
  assert.match(functionBody(runner, "function removeGeneratedProject"), /fs\.rmSync\s*\(/);
});

assert.equal(
  failures.length,
  0,
  `V8 native Variant container methods regression is RED:\n- ${failures.join("\n- ")}`,
);

console.log("V8 native Variant container methods regression passed.");

function check(label, assertion) {
  try {
    assertion();
  } catch (error) {
    failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `missing file: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function interfaceBody(source, name) {
  const match = source.match(new RegExp(`export interface ${name}[^\\{]*\\{([\\s\\S]*?)\\n\\}`));
  assert.ok(match, `missing interface ${name}`);
  return match[1];
}

function readSourceFiles(relativeDirectory, pattern) {
  return fs.readdirSync(path.join(root, relativeDirectory), { withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => ({
      relativePath: path.posix.join(relativeDirectory, entry.name),
      source: read(path.posix.join(relativeDirectory, entry.name)),
    }));
}

function stripCppComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const candidates = source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"));
  let open = -1;
  for (const candidate of candidates) {
    const argumentsOpen = source.indexOf("(", candidate.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] ?? "")) next += 1;
    if (source[next] === "{") {
      open = next;
      break;
    }
  }
  assert.notEqual(open, -1, `missing function: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`unclosed function: ${signature}`);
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
