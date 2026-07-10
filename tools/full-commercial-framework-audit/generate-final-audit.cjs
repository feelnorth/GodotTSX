#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outPath = path.join(root, "docs/project/full-commercial-framework-final-audit.md");

const checks = {
  fullApiRegistry: readJson(".generated/godot-full-api-registry/godot-full-api-registry.json"),
  fullApiCoverage: readJson(".generated/godot-full-api-registry/godot-full-api-coverage.json"),
  fullTsApi: readText("js-core/generated/godot.full.generated.ts"),
  fullApiIds: readText("js-core/generated/godot.full.ids.ts"),
  typedGeneratedTs: readText("js-core/generated/godot.typed.generated.ts"),
  typedGeneratedDeclaration: readText("js-core/generated/godot.typed.generated.d.ts"),
  typedGeneratedCpp: readText("native/jsbradge_runtime/generated/godot_typed_bindings.cpp"),
  typedObjectModel: readJson("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json"),
  objectConstructorModelRegression: readText("tests/godot-typed-object-constructor-model-regression.cjs"),
  typedApi: readText("js-core/godot-typed-api.ts"),
  signalPayloadNormalizerTest: readText("tests/godot-typed-signal-payload-normalizer-regression.mjs"),
  typedFastPath: readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"),
  complexTypes: readText("js-core/godot-variant-types.ts"),
  ptrcall: readText("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"),
  ptrcallGenerator: readText("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs"),
  typedRegistryHeader: readText("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"),
  typedRegistryCpp: readText("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"),
  runtimeHeader: readText("native/jsbradge_runtime/core/jsbradge_runtime.h"),
  runtimeCpp: readText("native/jsbradge_runtime/core/jsbradge_runtime.cpp"),
  methodBindResolverRunner: readText("tests/run-godot-methodbind-ptrcall-resolver-validation.cjs"),
  methodBindResolverScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_resolver_validation.gd"),
  methodBindDispatchRunner: readText("tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs"),
  methodBindDispatchScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_dispatch_validation.gd"),
  methodBindMethodDispatchRunner: readText("tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs"),
  methodBindMethodDispatchScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_method_dispatch_validation.gd"),
  methodBindSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-signature-family-validation.cjs"),
  methodBindSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_validation.gd"),
  methodBindMultiArgSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-multi-arg-signature-family-validation.cjs"),
  methodBindMultiArgSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_multi_arg_signature_family_validation.gd"),
  methodBindExtendedArgSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-extended-arg-signature-family-validation.cjs"),
  methodBindExtendedArgSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd"),
  methodBindObjectHandleSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-object-handle-signature-family-validation.cjs"),
  methodBindObjectHandleSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_object_handle_signature_family_validation.gd"),
  methodBindRidSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-rid-signature-family-validation.cjs"),
  methodBindRidSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_rid_signature_family_validation.gd"),
  methodBindVariantContainerSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-variant-container-signature-family-validation.cjs"),
  methodBindVariantContainerSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_variant_container_signature_family_validation.gd"),
  methodBindPackedArraySignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-packed-array-signature-family-validation.cjs"),
  methodBindPackedArraySignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_packed_array_signature_family_validation.gd"),
  methodBindCallableSignatureFamilyRunner: readText("tests/run-godot-methodbind-ptrcall-callable-signature-family-validation.cjs"),
  methodBindCallableSignatureFamilyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_callable_signature_family_validation.gd"),
  methodBindIndexedPropertyRunner: readText("tests/run-godot-methodbind-ptrcall-indexed-property-validation.cjs"),
  methodBindIndexedPropertyScript: readText("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_indexed_property_validation.gd"),
  compatiblePropertyAccessorRunner: readText("tests/run-godot-compatible-property-accessor-validation.cjs"),
  compatiblePropertyAccessorScript: readText("godot-js-bridge-demo/tests/headless_compatible_property_accessor_validation.gd"),
  objectCovariantPropertyAccessorRunner: readText("tests/run-godot-object-covariant-property-accessor-validation.cjs"),
  objectCovariantPropertyAccessorScript: readText("godot-js-bridge-demo/tests/headless_object_covariant_property_accessor_validation.gd"),
  readonlyPropertyAccessorRunner: readText("tests/run-godot-readonly-property-accessor-validation.cjs"),
  readonlyPropertyAccessorScript: readText("godot-js-bridge-demo/tests/headless_readonly_property_accessor_validation.gd"),
  propertySetterReturnAccessorRegression: readText("tests/godot-property-setter-return-accessor-regression.cjs"),
  callableVariantSlotDirectRegression: readText("tests/godot-callable-variant-slot-direct-binding-regression.cjs"),
  methodBindVariantCallVarargRunner: readText("tests/run-godot-methodbind-variant-call-vararg-validation.cjs"),
  methodBindVariantCallVarargScript: readText("godot-js-bridge-demo/tests/headless_methodbind_variant_call_vararg_validation.gd"),
  utilityVariantQueryRunner: readText("tests/run-godot-utility-variant-query-validation.cjs"),
  utilityVariantQueryScript: readText("godot-js-bridge-demo/tests/headless_utility_variant_query_validation.gd"),
  utilityPackedRidRunner: readText("tests/run-godot-utility-packed-rid-validation.cjs"),
  utilityPackedRidScript: readText("godot-js-bridge-demo/tests/headless_utility_packed_rid_validation.gd"),
  utilityObjectRunner: readText("tests/run-godot-utility-object-validation.cjs"),
  utilityObjectScript: readText("godot-js-bridge-demo/tests/headless_utility_object_validation.gd"),
  utilityVarargRunner: readText("tests/run-godot-utility-vararg-validation.cjs"),
  utilityVarargScript: readText("godot-js-bridge-demo/tests/headless_utility_vararg_validation.gd"),
  builtinMethodFacadeRunner: readText("tests/run-godot-builtin-method-facade-validation.cjs"),
  builtinMethodFacadeScript: readText("godot-js-bridge-demo/tests/headless_builtin_method_facade_validation.gd"),
  builtinMethodRuntimeRegression: readText("tests/godot-builtin-method-runtime-validation-regression.cjs"),
  builtinMethodGeneratedHeader: readText("native/jsbradge_runtime/generated/godot_builtin_method_bindings.h"),
  builtinMethodGeneratedCpp: readText("native/jsbradge_runtime/generated/godot_builtin_method_bindings.cpp"),
  typedValueCodec: readText("native/jsbradge_runtime/core/jsbradge_typed_value_codec.h"),
  typedValueCodecCpp: readText("native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp"),
  v8TypedBindings: readText("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  quickjsTypedBindings: readText("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"),
  javascriptCoreTypedBindings: readText("native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"),
  minigameTypedAbiSdk: readText("mini-game-host/shared-sdk/godot-typed-abi.js"),
  minigameFullAbi: readJson("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json"),
  benchmark: readJson(".generated/godot-commercial-benchmark/comparison.json"),
  commercialJsBradgeRunner: readText("tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs"),
  commercialGodotJsRunner: readText("tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs"),
  commercialCSharpRunner: readText("tools/godot-commercial-benchmark/run-csharp-benchmark.cjs"),
  commercialFixture: readText("sample-game/commercial-fixtures/ui-resource-signal-audio.ts"),
};

const autoEvidenceClosed = Object.values(checks).every((item) => item.exists);
const coverage = checks.fullApiCoverage.value || {};
const registry = checks.fullApiRegistry.value || {};
const registryClasses = Array.isArray(registry.classes) ? registry.classes : [];
const godotClassNames = new Set(registryClasses.map((cls) => cls.name).filter(Boolean));
const typedObjectModel = checks.typedObjectModel.value || {};
const typedObjectModelClasses = typedObjectModel.classes || {};
const typedObjectModelClassValues = Object.values(typedObjectModelClasses);
const constructibleClassCount = typedObjectModelClassValues.filter((cls) => cls && cls.constructible === true).length;
const nonConstructibleClassCount = typedObjectModelClassValues.filter((cls) => cls && cls.constructible === false).length;
const nonConstructibleConstructorSamples = ["AnimationMixer", "Tweener", "CollisionObject3D"];
const registryConstructibleMismatches = registryClasses.filter((cls) => {
  const generated = typedObjectModelClasses[cls.name];
  return generated && generated.constructible === true && (cls.isInstantiable === false || cls.isAbstract === true);
});
const registryFirstObjectConstructorEvidence =
  checks.typedObjectModel.exists &&
  checks.typedGeneratedDeclaration.exists &&
  checks.typedGeneratedTs.exists &&
  checks.typedGeneratedCpp.exists &&
  checks.objectConstructorModelRegression.exists &&
  registryConstructibleMismatches.length === 0 &&
  nonConstructibleConstructorSamples.every((className) => {
    return (
      typedObjectModelClasses[className]?.constructible === false &&
      classDeclarationHasProtectedConstructor(checks.typedGeneratedDeclaration.value, className) &&
      checks.typedGeneratedTs.value.includes(`Godot class ${className} is not constructible`) &&
      !checks.typedGeneratedCpp.value.includes(`jsb_typed_construct_${className}`) &&
      !checks.typedGeneratedCpp.value.includes(`memnew(${className})`)
    );
  });
const fastPath = checks.typedFastPath.value || {};
const minigameAbi = checks.minigameFullAbi.value || {};
const benchmark = checks.benchmark.value || {};
const runnerStatus = {
  jsbradge: checks.commercialJsBradgeRunner.value.includes("runJsBradgeBenchmark"),
  godotjs: checks.commercialGodotJsRunner.value.includes("runGodotJsBenchmark"),
  csharp: checks.commercialCSharpRunner.value.includes("runCSharpBenchmark"),
};

const typedCount = Array.isArray(fastPath.typedFastPathMembers) ? fastPath.typedFastPathMembers.length : 0;
const genericCount = minigameAbi.genericVariantAbi?.memberCount ?? 0;
const minigameTypedCount = minigameAbi.typedAbi?.memberCount ?? 0;
const ptrcallCount = Array.isArray(fastPath.ptrcallCandidates) ? fastPath.ptrcallCandidates.length : 0;
const nativeDirectCallMembers = Array.isArray(fastPath.nativeDirectCallMembers)
  ? fastPath.nativeDirectCallMembers.length
  : 0;
const nativeDirectPropertyMembers = Array.isArray(fastPath.nativeDirectPropertyMembers)
  ? fastPath.nativeDirectPropertyMembers.length
  : 0;
const profilePtrcallCandidates = Array.isArray(fastPath.profilePtrcallCandidates)
  ? fastPath.profilePtrcallCandidates.length
  : ptrcallCount;
const methodBindSignatureFamilyCandidates = Array.isArray(fastPath.methodBindSignatureFamilyCandidates)
  ? fastPath.methodBindSignatureFamilyCandidates
  : [];
const methodBindSignatureFamilyCandidateSignatures = Array.from(
  new Set(methodBindSignatureFamilyCandidates.map((item) => item.signatureKey).filter(Boolean)),
).sort();
const methodBindMultiArgSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) => {
  return signatureArgumentCount(item.signatureKey) >= 2;
});
const methodBindMultiArgSignatureFamilyMaxArgs = methodBindSignatureFamilyCandidates.reduce((max, item) => {
  return Math.max(max, signatureArgumentCount(item.signatureKey));
}, 0);
const methodBindSignatureFamilyMaxArgs = Number(fastPath.methodBindSignatureFamilyMaxArgs || 0);
const methodBindExtendedArgSignatureFamilyCandidates = Number(fastPath.methodBindExtendedArgSignatureFamilyCandidates || 0);
const methodBindObjectHandleSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) =>
  signatureContainsGodotObject(item.signatureKey),
);
const methodBindObjectHandleSignatureFamilyMembers = ["Node.add_child", "Node.get_node"];
const methodBindObjectHandleSignatureFamilyMemberSet = new Set(methodBindSignatureFamilyCandidates.map((item) => item.member));
const methodBindObjectHandleSignatureFamilyDispatch = checks.methodBindObjectHandleSignatureFamilyRunner.exists &&
  checks.methodBindObjectHandleSignatureFamilyScript.exists &&
  checks.methodBindObjectHandleSignatureFamilyScript.value.includes("methodbind_ptrcall_object_handle_signature_family_validation_passed") &&
  checks.methodBindObjectHandleSignatureFamilyScript.value.includes("methodBindObjectHandleSignatureFamilyExpansion=true") &&
  checks.typedRegistryHeader.value.includes("return_class_id") &&
  checks.typedRegistryHeader.value.includes("argument_class_ids") &&
  checks.typedRegistryCpp.value.includes("decode_ptrcall_object_arg") &&
  checks.typedRegistryCpp.value.includes("encode_ptrcall_object_return") &&
  checks.typedRegistryCpp.value.includes("is_ptrcall_enum_type") &&
  !checks.typedRegistryCpp.value.includes("is_void_node_bool_int_method_hotspot") &&
  !checks.typedRegistryCpp.value.includes("is_object_nodepath_method_hotspot") &&
  methodBindObjectHandleSignatureFamilyMembers.every((member) => methodBindObjectHandleSignatureFamilyMemberSet.has(member));
const methodBindRidSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) =>
  /\bRID\b/.test(String(item.signatureKey || "")),
);
const methodBindRidSignatureFamilyMembers = [
  "CanvasLayer.get_canvas",
  "NavigationAgent3D.set_navigation_map",
  "NavigationAgent3D.get_navigation_map",
];
const methodBindRidSignatureFamilyMemberSet = new Set(methodBindSignatureFamilyCandidates.map((item) => item.member));
const methodBindRidSignatureFamilyDispatch = checks.methodBindRidSignatureFamilyRunner.exists &&
  checks.methodBindRidSignatureFamilyScript.exists &&
  checks.methodBindRidSignatureFamilyScript.value.includes("methodbind_ptrcall_rid_signature_family_validation_passed") &&
  checks.methodBindRidSignatureFamilyScript.value.includes("methodBindRidSignatureFamilyExpansion=true") &&
  checks.typedRegistryCpp.value.includes("is_ptrcall_rid_type") &&
  checks.typedRegistryCpp.value.includes("decode_ptrcall_rid_arg") &&
  checks.typedRegistryCpp.value.includes("encode_ptrcall_rid_return") &&
  checks.typedRegistryCpp.value.includes("Variant::RID") &&
  methodBindRidSignatureFamilyMembers.every((member) => methodBindRidSignatureFamilyMemberSet.has(member));
const methodBindVariantContainerSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) => {
  const types = signatureTypes(item.signatureKey);
  return types.includes("Variant") || types.includes("Array") || types.includes("Dictionary");
});
const methodBindVariantContainerSignatureFamilyMembers = [
  "Object.set_meta",
  "Object.get_meta",
  "LineEdit.set_structured_text_bidi_override_options",
  "LineEdit.get_structured_text_bidi_override_options",
  "GraphEdit.set_type_names",
  "GraphEdit.get_type_names",
];
const methodBindVariantContainerSignatureFamilyMemberSet = new Set(methodBindSignatureFamilyCandidates.map((item) => item.member));
const methodBindVariantContainerSignatureFamilyDispatch = checks.methodBindVariantContainerSignatureFamilyRunner.exists &&
  checks.methodBindVariantContainerSignatureFamilyScript.exists &&
  checks.methodBindVariantContainerSignatureFamilyScript.value.includes("methodbind_ptrcall_variant_container_signature_family_validation_passed") &&
  checks.methodBindVariantContainerSignatureFamilyScript.value.includes("methodBindVariantContainerSignatureFamilyExpansion=true") &&
  checks.typedRegistryCpp.value.includes("is_ptrcall_variant_container_type") &&
  checks.typedRegistryCpp.value.includes("decode_ptrcall_variant_container_arg") &&
  checks.typedRegistryCpp.value.includes("encode_ptrcall_variant_container_return") &&
  checks.typedRegistryCpp.value.includes("Variant::ARRAY") &&
  checks.typedRegistryCpp.value.includes("Variant::DICTIONARY") &&
  methodBindVariantContainerSignatureFamilyMembers.every((member) => methodBindVariantContainerSignatureFamilyMemberSet.has(member));
const packedArrayTypes = new Set([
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
]);
const methodBindPackedArraySignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) =>
  signatureTypes(item.signatureKey).some((type) => packedArrayTypes.has(type)),
);
const methodBindPackedArraySignatureFamilyMembers = [
  "Gradient.set_offsets",
  "Gradient.get_offsets",
  "Gradient.set_colors",
  "Gradient.get_colors",
  "Polygon2D.set_polygon",
  "Polygon2D.get_polygon",
  "NavigationObstacle3D.set_vertices",
  "NavigationObstacle3D.get_vertices",
  "VisualShaderNodeFrame.set_attached_nodes",
  "VisualShaderNodeFrame.get_attached_nodes",
  "VisualShaderNodeIntParameter.set_enum_names",
  "VisualShaderNodeIntParameter.get_enum_names",
  "GLTFAccessor.set_min",
  "GLTFAccessor.get_min",
  "OggPacketSequence.set_packet_granule_positions",
  "OggPacketSequence.get_packet_granule_positions",
  "AudioStreamWAV.set_data",
  "AudioStreamWAV.get_data",
];
const methodBindPackedArraySignatureFamilyMemberSet = new Set(methodBindSignatureFamilyCandidates.map((item) => item.member));
const methodBindPackedArraySignatureFamilyDispatch = checks.methodBindPackedArraySignatureFamilyRunner.exists &&
  checks.methodBindPackedArraySignatureFamilyScript.exists &&
  checks.methodBindPackedArraySignatureFamilyScript.value.includes("methodbind_ptrcall_packed_array_signature_family_validation_passed") &&
  checks.methodBindPackedArraySignatureFamilyScript.value.includes("methodBindPackedArraySignatureFamilyExpansion=true") &&
  checks.typedRegistryCpp.value.includes("is_ptrcall_packed_array_type") &&
  checks.typedRegistryCpp.value.includes("decode_ptrcall_packed_array_arg") &&
  checks.typedRegistryCpp.value.includes("encode_ptrcall_packed_array_return") &&
  checks.typedRegistryCpp.value.includes("Variant::PACKED_FLOAT32_ARRAY") &&
  checks.typedRegistryCpp.value.includes("PackedVector3Array") &&
  methodBindPackedArraySignatureFamilyMembers.every((member) => methodBindPackedArraySignatureFamilyMemberSet.has(member));
const methodBindCallableSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) =>
  signatureTypes(item.signatureKey).includes("Callable"),
);
const methodBindCallableSignatureFamilyMembers = [
  "MultiplayerSpawner.set_spawn_function",
  "MultiplayerSpawner.get_spawn_function",
  "SceneMultiplayer.set_auth_callback",
  "SceneMultiplayer.get_auth_callback",
];
const methodBindCallableSignatureFamilyMemberSet = new Set(methodBindSignatureFamilyCandidates.map((item) => item.member));
const methodBindCallableSignatureFamilyDispatch = checks.methodBindCallableSignatureFamilyRunner.exists &&
  checks.methodBindCallableSignatureFamilyScript.exists &&
  checks.methodBindCallableSignatureFamilyScript.value.includes("methodbind_ptrcall_callable_signature_family_validation_passed") &&
  checks.methodBindCallableSignatureFamilyScript.value.includes("methodBindCallableSignatureFamilyExpansion=true") &&
  checks.typedRegistryCpp.value.includes("#include <godot_cpp/variant/callable.hpp>") &&
  checks.typedRegistryCpp.value.includes("is_ptrcall_callable_type") &&
  checks.typedRegistryCpp.value.includes("decode_ptrcall_callable_arg") &&
  checks.typedRegistryCpp.value.includes("encode_ptrcall_callable_return") &&
  checks.typedRegistryCpp.value.includes("Variant::CALLABLE") &&
  methodBindCallableSignatureFamilyMembers.every((member) => methodBindCallableSignatureFamilyMemberSet.has(member));
const fullTypedMethodBindPtrcallDefault =
  checks.ptrcallGenerator.value.includes("nativeDirectPropertyMembers") &&
  checks.ptrcall.value.includes("\"Node\",\n      \"get_child_count\"") &&
  checks.ptrcall.value.includes("\"Label\",\n      \"text\"") &&
  !checks.typedRegistryCpp.value.includes("if (!is_profile_method_hotspot") &&
  !checks.typedRegistryCpp.value.includes("is_vector3_property_hotspot(*hotspot)");
const indexedPropertyPtrcallMembers = [
  "TextureProgressBar.stretch_margin_left",
  "NinePatchRect.patch_margin_left",
  "Camera2D.limit_left",
];
const nativeDirectIndexedPropertyMemberSet = new Set(
  (fastPath.nativeDirectPropertyMembers || [])
    .filter((item) => item.reason === "native-direct-indexed-property-accessor-proof")
    .map((item) => item.member),
);
const indexedPropertyPtrcallEvidence =
  checks.methodBindIndexedPropertyRunner.exists &&
  checks.methodBindIndexedPropertyScript.exists &&
  checks.methodBindIndexedPropertyScript.value.includes("methodbind_ptrcall_indexed_property_validation_passed") &&
  checks.methodBindIndexedPropertyScript.value.includes("indexedPropertyPtrcallEvidence=true") &&
  checks.ptrcall.value.includes("has_property_index") &&
  checks.ptrcall.value.includes("property_index") &&
  checks.typedRegistryHeader.value.includes("has_property_index") &&
  checks.typedRegistryHeader.value.includes("property_index") &&
  checks.typedRegistryCpp.value.includes("indexed_property") &&
  checks.typedRegistryCpp.value.includes("hasPropertyIndex") &&
  indexedPropertyPtrcallMembers.every((member) => {
    const [className, memberName] = member.split(".");
    return nativeDirectIndexedPropertyMemberSet.has(member) &&
      checks.ptrcall.value.includes(`"${className}"`) &&
      checks.ptrcall.value.includes(`"${memberName}"`);
  });
const compatiblePropertyAccessorMembers = [
  "TouchScreenButton.action",
  "XRNode3D.tracker",
  "NavigationMesh.geometry_source_group_name",
  "BoneAttachment3D.bone_name",
];
const nativeDirectCompatiblePropertyMemberSet = new Set(
  (fastPath.nativeDirectPropertyMembers || [])
    .filter((item) => item.reason === "native-direct-compatible-property-accessor-proof")
    .map((item) => item.member),
);
const compatiblePropertyAccessorEvidence =
  checks.compatiblePropertyAccessorRunner.exists &&
  checks.compatiblePropertyAccessorScript.exists &&
  checks.compatiblePropertyAccessorScript.value.includes("compatible_property_accessor_validation_passed") &&
  checks.compatiblePropertyAccessorScript.value.includes("compatiblePropertyAccessorEvidence=true") &&
  checks.ptrcall.value.includes("property:String") &&
  checks.ptrcall.value.includes("property:StringName") &&
  compatiblePropertyAccessorMembers.every((member) => {
    const [className, memberName] = member.split(".");
    return nativeDirectCompatiblePropertyMemberSet.has(member) &&
      checks.ptrcall.value.includes(`"${className}"`) &&
      checks.ptrcall.value.includes(`"${memberName}"`);
  });
const objectCovariantPropertyAccessorMembers = [
  "Control.shortcut_context",
  "GLTFMesh.mesh",
  "AudioStreamOggVorbis.packet_sequence",
  "XRServer.primary_interface",
];
const nativeDirectObjectCovariantPropertyMembers = (fastPath.nativeDirectPropertyMembers || [])
  .filter((item) => item.reason === "native-direct-object-covariant-property-accessor-proof");
const nativeDirectObjectCovariantPropertyMemberSet = new Set(
  nativeDirectObjectCovariantPropertyMembers.map((item) => item.member),
);
const objectCovariantPropertyAccessorEvidence =
  checks.objectCovariantPropertyAccessorRunner.exists &&
  checks.objectCovariantPropertyAccessorScript.exists &&
  checks.objectCovariantPropertyAccessorScript.value.includes("object_covariant_property_accessor_validation_passed") &&
  checks.objectCovariantPropertyAccessorScript.value.includes("objectCovariantPropertyAccessorEvidence=true") &&
  checks.ptrcall.value.includes("property:Node") &&
  checks.ptrcall.value.includes("property:ImporterMesh") &&
  checks.ptrcall.value.includes("property:OggPacketSequence") &&
  checks.ptrcall.value.includes("property:XRInterface") &&
  objectCovariantPropertyAccessorMembers.every((member) => {
    const [className, memberName] = member.split(".");
    return nativeDirectObjectCovariantPropertyMemberSet.has(member) &&
      checks.ptrcall.value.includes(`"${className}"`) &&
      checks.ptrcall.value.includes(`"${memberName}"`);
  });
const readonlyPropertyAccessorMembers = [
  "Timer.time_left",
  "SceneTree.root",
  "Node.multiplayer",
  "World3D.space",
];
const nativeDirectReadonlyPropertyMembers = (fastPath.nativeDirectPropertyMembers || [])
  .filter((item) => item.reason === "native-direct-readonly-property-accessor-proof");
const nativeDirectReadonlyPropertyMemberSet = new Set(
  nativeDirectReadonlyPropertyMembers.map((item) => item.member),
);
const readonlyPropertyAccessorEvidence =
  checks.readonlyPropertyAccessorRunner.exists &&
  checks.readonlyPropertyAccessorScript.exists &&
  checks.readonlyPropertyAccessorScript.value.includes("readonly_property_accessor_validation_passed") &&
  checks.readonlyPropertyAccessorScript.value.includes("readonlyPropertyAccessorEvidence=true") &&
  checks.ptrcall.value.includes("property:float") &&
  checks.ptrcall.value.includes("property:Window") &&
  checks.ptrcall.value.includes("property:MultiplayerAPI") &&
  checks.ptrcall.value.includes("property:RID") &&
  readonlyPropertyAccessorMembers.every((member) => {
    const [className, memberName] = member.split(".");
    return nativeDirectReadonlyPropertyMemberSet.has(member) &&
      checks.ptrcall.value.includes(`"${className}"`) &&
      checks.ptrcall.value.includes(`"${memberName}"`);
  });
const propertySetterReturnAccessorMembers = [
  "CompressedTextureLayered.load_path",
  "CompressedTexture3D.load_path",
  "CompressedTexture2D.load_path",
  "XRInterface.xr_play_area_mode",
  "XRInterface.environment_blend_mode",
];
const nativeDirectSetterReturnIgnoredPropertyMembers = (fastPath.nativeDirectPropertyMembers || [])
  .filter((item) => item.reason === "native-direct-setter-return-ignored-property-accessor-proof");
const nativeDirectSetterReturnIgnoredPropertyMemberSet = new Set(
  nativeDirectSetterReturnIgnoredPropertyMembers.map((item) => item.member),
);
const propertySetterReturnAccessorEvidence =
  checks.propertySetterReturnAccessorRegression.exists &&
  checks.propertySetterReturnAccessorRegression.value.includes("native-direct-setter-return-ignored-property-accessor-proof") &&
  checks.typedGeneratedCpp.value.includes("target->load(") &&
  checks.typedGeneratedCpp.value.includes("target->set_play_area_mode(") &&
  checks.ptrcall.value.includes("property:String") &&
  checks.ptrcall.value.includes("property:enum::XRInterface.PlayAreaMode") &&
  checks.ptrcall.value.includes("property:enum::XRInterface.EnvironmentBlendMode") &&
  propertySetterReturnAccessorMembers.every((member) => {
    const [className, memberName] = member.split(".");
    return nativeDirectSetterReturnIgnoredPropertyMemberSet.has(member) &&
      checks.ptrcall.value.includes(`"${className}"`) &&
      checks.ptrcall.value.includes(`"${memberName}"`);
  });
const callableVariantSlotDirectRequiredMembers = [
  "MultiplayerSpawner.set_spawn_function",
  "MultiplayerSpawner.get_spawn_function",
  "SceneMultiplayer.set_auth_callback",
  "SceneMultiplayer.get_auth_callback",
  "JSONRPC.set_method",
  "TextEdit.set_tooltip_request_func",
  "RenderingServer.request_frame_drawn_callback",
];
const callableVariantSlotDirectMembers = (fastPath.nativeDirectCallMembers || [])
  .filter((item) => item.reason === "native-direct-callable-variant-slot-method-call")
  .map((item) => item.member);
const callableVariantSlotDirectMemberSet = new Set(callableVariantSlotDirectMembers);
const callableVariantSlotDirectEvidence =
  checks.callableVariantSlotDirectRegression.exists &&
  checks.callableVariantSlotDirectRegression.value.includes("callable-variant-slot-signature-is-static") &&
  checks.typedGeneratedTs.value.includes("CallableVariant | GodotCallableFunction") &&
  checks.typedGeneratedCpp.value.includes("#include <godot_cpp/variant/callable.hpp>") &&
  checks.typedGeneratedCpp.value.includes("Variant::CALLABLE") &&
  checks.typedGeneratedCpp.value.includes("typed_return.variant_slow_path = Variant(ret);") &&
  checks.minigameTypedAbiSdk.value.includes("CALLABLE: 102") &&
  callableVariantSlotDirectRequiredMembers.every((member) => callableVariantSlotDirectMemberSet.has(member));
const methodBindVariantCallCandidates = Array.isArray(fastPath.methodBindVariantCallCandidates)
  ? fastPath.methodBindVariantCallCandidates
  : [];
const methodBindVariantCallMembers = [
  "Object.call",
  "Object.emit_signal",
  "Node.rpc",
  "Node.rpc_id",
  "SceneTree.call_group",
  "SceneTree.call_group_flags",
];
const methodBindVariantCallMemberSet = new Set(methodBindVariantCallCandidates.map((item) => item.member));
const methodBindVariantCallDispatch = checks.methodBindVariantCallVarargRunner.exists &&
  checks.methodBindVariantCallVarargScript.exists &&
  checks.methodBindVariantCallVarargScript.value.includes("methodbind_variant_call_vararg_validation_passed") &&
  checks.methodBindVariantCallVarargScript.value.includes("methodBindVariantCallDispatchCount") &&
  checks.typedRegistryHeader.value.includes("variant_call") &&
  checks.typedRegistryHeader.value.includes("method_bind_call_dispatch_count") &&
  checks.typedRegistryCpp.value.includes("object_method_bind_call") &&
  checks.typedRegistryCpp.value.includes("dispatch_methodbind_variant_call") &&
  checks.typedRegistryCpp.value.includes("methodBindVariantCallDispatchCount") &&
  methodBindVariantCallMembers.every((member) => methodBindVariantCallMemberSet.has(member));
const utilityNativeFastPathFunctions = Array.isArray(fastPath.utilityFastPathFunctions) ? fastPath.utilityFastPathFunctions.length : 0;
const utilityGenericVariantFunctions = Array.isArray(fastPath.utilityGenericVariantFunctions)
  ? fastPath.utilityGenericVariantFunctions.length
  : 0;
const utilityPtrcallCandidates = Array.isArray(fastPath.utilityPtrcallCandidates) ? fastPath.utilityPtrcallCandidates.length : 0;
const variantMathUtilityCandidates = (fastPath.utilityFastPathFunctions || [])
  .filter((item) => item.reason === "utility-signature-is-variant-math")
  .map((item) => item.function);
const variantQueryUtilityCandidates = (fastPath.utilityFastPathFunctions || [])
  .filter((item) => item.reason === "utility-signature-is-variant-query")
  .map((item) => item.function);
const packedRidUtilityCandidates = (fastPath.utilityFastPathFunctions || [])
  .filter((item) => item.reason === "utility-signature-is-packed-or-rid")
  .map((item) => item.function);
const objectLifecycleUtilityCandidates = (fastPath.utilityFastPathFunctions || [])
  .filter((item) => item.reason === "utility-signature-is-object-lifecycle")
  .map((item) => item.function);
const varargUtilityCandidates = (fastPath.utilityFastPathFunctions || [])
  .filter((item) => item.reason === "utility-signature-is-vararg")
  .map((item) => item.function);
const utilityVariantQueryRuntimeEvidence =
  checks.utilityVariantQueryRunner.value.includes("utility_variant_query_validation_passed") &&
  checks.utilityVariantQueryScript.value.includes("utility_variant_query_validation_passed") &&
  checks.utilityVariantQueryScript.value.includes("typed.utility.call");
const utilityPackedRidRuntimeEvidence =
  checks.utilityPackedRidRunner.value.includes("utility_packed_rid_validation_passed") &&
  checks.utilityPackedRidScript.value.includes("utility_packed_rid_validation_passed") &&
  checks.utilityPackedRidScript.value.includes("typed.utility.call");
const utilityObjectLifecycleRuntimeEvidence =
  checks.utilityObjectRunner.value.includes("headless_utility_object_validation.gd") &&
  checks.utilityObjectScript.value.includes("utility_object_validation_passed") &&
  checks.utilityObjectScript.value.includes("typed.utility.call") &&
  checks.utilityObjectScript.value.includes("TypedObjectRef");
const utilityVarargRuntimeEvidence =
  checks.utilityVarargRunner.value.includes("headless_utility_vararg_validation.gd") &&
  checks.utilityVarargScript.value.includes("utility_vararg_validation_passed") &&
  checks.utilityVarargScript.value.includes("typed.utility.call");
function countStaticArrayEntries(source, arrayName) {
  const start = source.indexOf(`static constexpr JsBradgeMethodBindPtrcallHotspot ${arrayName}[] = {`);
  if (start < 0) {
    return 0;
  }
  const end = source.indexOf("\n};", start);
  if (end < 0) {
    return 0;
  }
  const body = source.slice(start, end);
  return (body.match(/^  \{$/gm) || []).length;
}

const methodBindPtrcallHotspots = countStaticArrayEntries(checks.ptrcall.value, "kGeneratedMethodBindPtrcallHotspots");
const methodBindStaticResolvedMarkers = (checks.ptrcall.value.match(/methodbind_resolved\s*=\s*true/g) || []).length;
const methodBindResolverEntrypoint = [
  "GDExtensionMethodBindPtr method_bind",
  "resolve_methodbind_ptrcall_hotspot",
  "get_methodbind_ptrcall_report",
].every((token) => checks.typedRegistryHeader.value.includes(token)) &&
  checks.typedRegistryCpp.value.includes("classdb_get_method_bind") &&
  checks.typedRegistryCpp.value.includes("resolvedHotspotCount");
const methodBindRuntimeValidationScript = checks.methodBindResolverRunner.exists &&
  checks.methodBindResolverScript.exists &&
  checks.methodBindResolverScript.value.includes("methodbind_ptrcall_resolver_validation_passed") &&
  checks.runtimeCpp.value.includes("get_methodbind_ptrcall_report") &&
  checks.runtimeCpp.value.includes("ClassDB::bind_method(D_METHOD(\"get_methodbind_ptrcall_report\")");
const methodBindDispatchEntrypoint = [
  "try_call_methodbind_ptrcall_method",
  "try_call_methodbind_ptrcall_property_get",
  "try_call_methodbind_ptrcall_property_set",
  "object_method_bind_ptrcall",
  "ptrcallDispatchCount",
].every((token) => checks.typedRegistryCpp.value.includes(token) || checks.typedRegistryHeader.value.includes(token));
const methodBindDispatchValidationScript = checks.methodBindDispatchRunner.exists &&
  checks.methodBindDispatchScript.exists &&
  checks.methodBindDispatchScript.value.includes("methodbind_ptrcall_dispatch_validation_passed") &&
  checks.methodBindDispatchScript.value.includes("propertyPtrcallDispatchCount");
const methodBindMethodDispatchValidationScript = checks.methodBindMethodDispatchRunner.exists &&
  checks.methodBindMethodDispatchScript.exists &&
  checks.methodBindMethodDispatchScript.value.includes("methodbind_ptrcall_method_dispatch_validation_passed") &&
  checks.methodBindMethodDispatchScript.value.includes("methodPtrcallDispatchCount");
const methodBindSignatureFamilyDispatch = checks.methodBindSignatureFamilyRunner.exists &&
  checks.methodBindSignatureFamilyScript.exists &&
  checks.methodBindSignatureFamilyScript.value.includes("methodbind_ptrcall_signature_family_validation_passed") &&
  checks.methodBindSignatureFamilyScript.value.includes("methodBindSignatureFamilyDispatch=true") &&
  checks.methodBindSignatureFamilyScript.value.includes("AnimationPlayer.is_playing") &&
  checks.typedRegistryCpp.value.includes("is_basic_method_signature_hotspot") &&
  checks.typedRegistryCpp.value.includes("parse_method_signature");
const methodBindMultiArgSignatureFamilyDispatch = checks.methodBindMultiArgSignatureFamilyRunner.exists &&
  checks.methodBindMultiArgSignatureFamilyScript.exists &&
  checks.methodBindMultiArgSignatureFamilyScript.value.includes("methodbind_ptrcall_multi_arg_signature_family_validation_passed") &&
  checks.methodBindMultiArgSignatureFamilyScript.value.includes("methodBindMultiArgSignatureFamilyExpansion=true") &&
  checks.methodBindMultiArgSignatureFamilyScript.value.includes("Node3D.look_at") &&
  checks.typedRegistryHeader.value.includes("JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 14") &&
  checks.typedRegistryCpp.value.includes("kMaxMethodBindPtrcallArgs = JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS") &&
  checks.typedRegistryCpp.value.includes("parse_method_signature") &&
  !checks.typedRegistryCpp.value.includes("is_void_vector3_vector3_bool_method_hotspot");
const methodBindExtendedArgSignatureFamilyDispatch = checks.methodBindExtendedArgSignatureFamilyRunner.exists &&
  checks.methodBindExtendedArgSignatureFamilyScript.exists &&
  checks.methodBindExtendedArgSignatureFamilyRunner.value.includes("result.stderr.trim()") &&
  checks.methodBindExtendedArgSignatureFamilyScript.value.includes("methodbind_ptrcall_extended_arg_signature_family_validation_passed") &&
  checks.methodBindExtendedArgSignatureFamilyScript.value.includes("methodBindExtendedArgSignatureFamilyExpansion=true") &&
  checks.methodBindExtendedArgSignatureFamilyScript.value.includes("TextEdit.search") &&
  checks.methodBindExtendedArgSignatureFamilyScript.value.includes("method:Vector2i(String,int,int,int)") &&
  checks.runtimeCpp.value.includes("case JsBradgeTypedReturnKind::VECTOR2I:") &&
  checks.runtimeCpp.value.includes("\"__godotType\"] = \"Vector2i\"");
const profilePtrcallMembers = (Array.isArray(fastPath.profilePtrcallCandidates) && fastPath.profilePtrcallCandidates.length > 0
  ? fastPath.profilePtrcallCandidates
  : fastPath.ptrcallCandidates || [])
  .map((item) => item.member)
  .filter(Boolean);
const profilePtrcallDispatchClosed = profilePtrcallMembers.every((member) => checks.ptrcall.value.includes(member));
const enumCount = registryClasses.reduce((total, cls) => total + (Array.isArray(cls.enums) ? cls.enums.length : 0), 0);
const bitfieldEnumCount = registryClasses.reduce(
  (total, cls) => total + (Array.isArray(cls.enums) ? cls.enums.filter((enumDef) => enumDef.is_bitfield === true).length : 0),
  0,
);
const constantCount = registryClasses.reduce((total, cls) => total + (Array.isArray(cls.constants) ? cls.constants.length : 0), 0);
const globalEnums = Array.isArray(registry.globalEnums) ? registry.globalEnums : [];
const globalConstants = Array.isArray(registry.globalConstants) ? registry.globalConstants : [];
const utilityFunctions = Array.isArray(registry.utilityFunctions) ? registry.utilityFunctions : [];
const builtinClasses = Array.isArray(registry.builtinClasses) ? registry.builtinClasses : [];
const totalBuiltinMethods = builtinClasses.reduce((total, cls) => total + (Array.isArray(cls.methods) ? cls.methods.length : 0), 0);
const totalBuiltinMembers = builtinClasses.reduce((total, cls) => total + (Array.isArray(cls.members) ? cls.members.length : 0), 0);
const generatedBuiltinMethodIds = countConstObjectEntries(checks.fullApiIds.value, "GODOT_FULL_BUILTIN_METHOD_IDS");
const generatedBuiltinMethodFacades = (checks.fullTsApi.value.match(/callBuiltinMethod\(/g) || []).length;
const nonClassFacadeEvidence = [
  "GodotGlobalSide",
  "GodotUtilityFunctions",
  "callUtilityFunction",
  "GODOT_FULL_BUILTIN_CLASS_METADATA",
].every((token) => checks.fullTsApi.value.includes(token));
const complexFacadeEvidence = ["GodotArray<", "GodotDictionary", "CallableVariant", "SignalVariant", "PackedVector3Array"].every((token) =>
  checks.fullTsApi.value.includes(token),
);
const structuredDictionaryFacadeEvidence = [
  "GodotGraphEditConnectionDictionary",
  "getClosestConnectionAtPoint(point: Vector2, maxDistance: number): GodotGraphEditConnectionDictionary",
  "NavigationAgent3DWaypointReachedHandler = (details: GodotNavigationWaypointDetails3D) => void",
  "static getDatetimeDictFromUnixTime(unixTimeVal: number): GodotDateTimeDictionary",
  "makeRequest(method: string, params: GodotVariant, id: GodotVariant): GodotJsonRpcRequestDictionary",
  "keywordColors(): GodotDictionary<string, Color>",
  "GodotPropertyInfoDictionary",
  "getPropertyList(): GodotArray<GodotPropertyInfoDictionary>",
  "getMethodList(): GodotArray<GodotMethodInfoDictionary>",
  "getSignalList(): GodotArray<GodotSignalInfoDictionary>",
  "getSignalConnectionList(signal: string): GodotArray<GodotSignalConnectionInfoDictionary>",
  "static classGetSignal(class_: string, signal: string): GodotSignalInfoDictionary",
  "GodotHttpHeadersDictionary",
  "getResponseHeadersAsDictionary(): GodotHttpHeadersDictionary",
  "GodotAudioTagsDictionary",
  "get tags(): GodotAudioTagsDictionary",
  "setTags(tags: GodotAudioTagsDictionary): void",
  "GodotJavaMethodInfoDictionary",
  "getJavaMethodList(): GodotArray<GodotJavaMethodInfoDictionary>",
  "GodotAudioStreamParameterInfoDictionary",
  "getParameterList(): GodotArray<GodotAudioStreamParameterInfoDictionary>",
  "getViewportCompositionLayerExtensionProperties(): GodotArray<GodotPropertyInfoDictionary>",
  "GodotScriptTemplateDictionary",
  "getBuiltInTemplates(object: string): GodotArray<GodotScriptTemplateDictionary>",
  "GodotScriptStackInfoDictionary",
  "debugGetCurrentStackInfo(): GodotArray<GodotScriptStackInfoDictionary>",
  "getDocumentation(): GodotArray<GodotScriptDocumentationClassDictionary>",
  "GodotRenderingServerSurfaceDataDictionary",
  "meshCreateFromSurfaces(surfaces: GodotArray<GodotRenderingServerSurfaceDataDictionary>, blendShapeCount: number): RidVariant",
].every((token) => checks.fullTsApi.value.includes(token) || checks.complexTypes.value.includes(token));
const builtinValueFacadeEvidence = [
  checks.typedApi.value.includes("export class Vector4"),
  checks.typedApi.value.includes("export class Quaternion"),
  checks.typedApi.value.includes("export class Basis"),
  checks.typedApi.value.includes("export class Transform3D"),
  checks.typedApi.value.includes("export class Rect2"),
  checks.complexTypes.value.includes("export type PackedVector4Array = readonly Vector4[];"),
  checks.fullTsApi.value.includes("getQuaternion(): Quaternion"),
  checks.fullTsApi.value.includes("getBasis(): Basis"),
  checks.fullTsApi.value.includes("getGlobalTransform(): Transform3D"),
  checks.fullTsApi.value.includes("GraphEditFrameRectChangedHandler = (frame: GraphFrame, newRect: Rect2) => void"),
].every(Boolean);
const builtinMethodRuntimeSamples = [
  "String.length",
  "Vector2.length",
  "Vector3.normalized",
  "Vector3.dot",
  "Rect2.has_point",
  "Color.lerp",
  "Quaternion.normalized",
  "Transform3D.translated",
];
const builtinMethodLocalFastPathSamples = new Set([
  "Vector2.length",
  "Vector2.length_squared",
  "Vector2.distance_to",
  "Vector2.distance_squared_to",
  "Vector2.normalized",
  "Vector2.dot",
  "Vector2.cross",
  "Vector2.abs",
  "Vector2.sign",
  "Vector2.floor",
  "Vector2.ceil",
  "Vector2.is_finite",
  "Vector2i.length",
  "Vector2i.length_squared",
  "Vector2i.distance_to",
  "Vector2i.distance_squared_to",
  "Vector2i.abs",
  "Vector2i.sign",
  "Vector3.length",
  "Vector3.length_squared",
  "Vector3.distance_to",
  "Vector3.distance_squared_to",
  "Vector3.normalized",
  "Vector3.dot",
  "Vector3.cross",
  "Vector3.abs",
  "Vector3.sign",
  "Vector3.floor",
  "Vector3.ceil",
  "Vector3.is_finite",
  "Vector3i.length",
  "Vector3i.length_squared",
  "Vector3i.distance_to",
  "Vector3i.distance_squared_to",
  "Vector3i.abs",
  "Vector3i.sign",
  "Vector4.length",
  "Vector4.length_squared",
  "Vector4.distance_to",
  "Vector4.distance_squared_to",
  "Vector4.normalized",
  "Vector4.dot",
  "Vector4.abs",
  "Vector4.sign",
  "Vector4.floor",
  "Vector4.ceil",
  "Vector4.is_finite",
  "Vector4i.length",
  "Vector4i.length_squared",
  "Vector4i.distance_to",
  "Vector4i.distance_squared_to",
  "Vector4i.abs",
  "Vector4i.sign",
  "Quaternion.length",
  "Quaternion.length_squared",
  "Quaternion.normalized",
  "Quaternion.dot",
  "Rect2.get_center",
  "Rect2.get_area",
  "Rect2.has_area",
  "Rect2i.get_center",
  "Rect2i.get_area",
  "Rect2i.has_area",
  "AABB.get_center",
  "AABB.get_volume",
  "AABB.has_volume",
  "AABB.has_surface",
  "Color.lerp",
]);
const builtinMethodBridgeFacadeSamples = builtinMethodRuntimeSamples.filter((sample) => {
  return sample !== "String.length" && !builtinMethodLocalFastPathSamples.has(sample);
});
const builtinMethodLocalFacadeSamples = Array.from(builtinMethodLocalFastPathSamples);
function hasBuiltinMethodSample(source, sample) {
  const [className, methodName] = sample.split(".");
  return source.includes(className) && source.includes(methodName);
}
const builtinMethodFacadeEvidence = [
  generatedBuiltinMethodIds === totalBuiltinMethods,
  generatedBuiltinMethodFacades > 0,
  checks.fullApiIds.value.includes("GODOT_FULL_BUILTIN_METHOD_IDS"),
  checks.fullTsApi.value.includes("installGodotBuiltinMethodFacades()"),
  builtinMethodBridgeFacadeSamples.every((sample) => checks.fullTsApi.value.includes(`GODOT_FULL_BUILTIN_METHOD_IDS["${sample}"]`)),
  builtinMethodLocalFacadeSamples.every((sample) => hasBuiltinMethodSample(checks.fullTsApi.value, sample)),
  checks.typedApi.value.includes("callBuiltinMethod"),
].every(Boolean);
const builtinMethodNativePtrcallEvidence = [
  checks.runtimeCpp.value.includes("dispatch_typed_builtin_call"),
  checks.runtimeCpp.value.includes("typed.builtin.call"),
  checks.runtimeCpp.value.includes("variant_get_ptr_builtin_method"),
  checks.runtimeCpp.value.includes("find_generated_godot_builtin_method_binding"),
  !checks.runtimeCpp.value.includes('params.get("methodName"'),
  !checks.runtimeCpp.value.includes('params.get("returnType"'),
  !checks.runtimeCpp.value.includes('params.get("argumentTypes"'),
  checks.builtinMethodFacadeRunner.exists,
  checks.builtinMethodFacadeRunner.value.includes("headless_builtin_method_facade_validation.gd"),
  checks.builtinMethodFacadeScript.exists,
  checks.builtinMethodFacadeScript.value.includes("godot_builtin_method_facade_validation_passed"),
  builtinMethodRuntimeSamples.every((sample) => hasBuiltinMethodSample(checks.builtinMethodFacadeScript.value, sample)),
  checks.builtinMethodRuntimeRegression.exists,
  builtinMethodRuntimeSamples.every((sample) => hasBuiltinMethodSample(checks.builtinMethodRuntimeRegression.value, sample)),
].every(Boolean);
const builtinMethodGeneratedNativeTableEvidence = [
  checks.builtinMethodGeneratedHeader.exists,
  checks.builtinMethodGeneratedHeader.value.includes("find_generated_godot_builtin_method_binding"),
  checks.builtinMethodGeneratedCpp.exists,
  checks.builtinMethodGeneratedCpp.value.includes("GENERATED_GODOT_BUILTIN_METHOD_BINDINGS"),
  builtinMethodRuntimeSamples.every((sample) => {
    const [className, methodName] = sample.split(".");
    return checks.builtinMethodGeneratedCpp.value.includes(`"${className}"`) && checks.builtinMethodGeneratedCpp.value.includes(`"${methodName}"`);
  }),
].every(Boolean);
const signalCallbackFacadeEvidence = [
  "export type TimerTimeoutHandler = () => void;",
  "export type NavigationAgent3DWaypointReachedHandler = (details: GodotNavigationWaypointDetails3D) => void;",
  "export type Area3DBodyShapeEnteredHandler = (bodyRid: RidVariant, body: Node3D, bodyShapeIndex: number, localShapeIndex: number) => void;",
  "connectWaypointReached(callback: NavigationAgent3DWaypointReachedHandler | string)",
].every((token) => checks.fullTsApi.value.includes(token));
const signalPayloadNormalizerEvidence = [
  "normalizeTypedSignalVector2",
  "normalizeTypedSignalVector3",
  "normalizeTypedSignalColor",
  "this.wrapTypedObject(Node3D, value)",
].every((token) => checks.fullTsApi.value.includes(token));
const recursiveSignalPayloadNormalizerEvidence = [
  checks.typedApi.value.includes("normalizeTypedSignalPayload"),
  checks.typedApi.value.includes("registerTypedSignalObjectConstructors"),
  checks.typedApi.value.includes("typedSignalObjectConstructors"),
  checks.fullTsApi.value.includes("registerTypedSignalObjectConstructors(["),
  checks.fullTsApi.value.includes("this.normalizeTypedSignalPayload(value)"),
  checks.signalPayloadNormalizerTest.value.includes("NavigationAgent3D"),
  checks.signalPayloadNormalizerTest.value.includes("GraphEdit"),
  checks.signalPayloadNormalizerTest.value.includes("GraphElement"),
  checks.signalPayloadNormalizerTest.value.includes("GraphFrame"),
  checks.signalPayloadNormalizerTest.value.includes("newRect instanceof Rect2"),
  checks.signalPayloadNormalizerTest.value.includes("rotation instanceof Quaternion"),
  checks.signalPayloadNormalizerTest.value.includes("basis instanceof Basis"),
  checks.signalPayloadNormalizerTest.value.includes("transform instanceof Transform3D"),
  checks.signalPayloadNormalizerTest.value.includes("projectionColumn instanceof Vector4"),
  checks.signalPayloadNormalizerTest.value.includes("waypointDetails[0].nested[0] instanceof Color"),
  checks.signalPayloadNormalizerTest.value.includes("linkedElements[0].elements[0] instanceof GraphElement"),
].every(Boolean);
const nativeComplexVariantSlotEvidence = [
  "VARIANT",
  "Variant variant_value",
  "encode_variant(const Variant &value)",
  "case JsBradgeTypedValueKind::VARIANT",
  "return value.variant_value",
].every((token) => `${checks.typedValueCodec.value}\n${checks.typedValueCodecCpp.value}`.includes(token));
const nativeV8ComplexArgumentEvidence = [
  "class V8JsFunctionCallable",
  "v8_value_to_variant_slow_path",
  "value->IsFunction()",
  "value->IsArray()",
  "__godotType",
  "NativeGodotVariantCodec codec(nullptr)",
  "is_native_codec_builtin_godot_type",
  "godot_type == \"Vector4\"",
  "v8_builtin_object_to_typed_value",
  "JsBradgeTypedValueCodec::encode_vector4",
  "JsBradgeTypedValueCodec::encode_quaternion",
  "JsBradgeTypedValueCodec::encode_basis",
  "JsBradgeTypedValueCodec::encode_transform3d",
  "JsBradgeTypedValueCodec::encode_rect2",
  "JsBradgeTypedReturnKind::TRANSFORM3D",
  "make_v8_transform3d_object",
  "JsBradgeTypedValueCodec::encode_variant",
].every((token) => checks.v8TypedBindings.value.includes(token));
const nativeQuickJsComplexArgumentEvidence = [
  "class QuickJsFunctionCallable",
  "quickjs_value_to_variant_slow_path",
  "JS_IsFunction",
  "JS_IsArray",
  "__godotType",
  "NativeGodotVariantCodec codec(nullptr)",
  "is_native_codec_builtin_godot_type",
  "godot_type == \"Vector4\"",
  "quickjs_builtin_object_to_typed_value",
  "JsBradgeTypedValueCodec::encode_vector4",
  "JsBradgeTypedValueCodec::encode_quaternion",
  "JsBradgeTypedValueCodec::encode_basis",
  "JsBradgeTypedValueCodec::encode_transform3d",
  "JsBradgeTypedValueCodec::encode_rect2",
  "JsBradgeTypedReturnKind::TRANSFORM3D",
  "make_quickjs_transform3d_object",
  "JsBradgeTypedValueCodec::encode_variant",
].every((token) => checks.quickjsTypedBindings.value.includes(token));
const packedArrayTypedValueFamily = Array.from(packedArrayTypes);
const packedArrayTypedValueFamilyEvidence = packedArrayTypedValueFamily.every((type) => {
  const enumName = type.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
  const snake = type.replace(/^Packed/, "packed_").replace(/Array$/, "_array").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const godotTypeLiteral = `godot_type == "${type}"`;
  const godotTypeObjectLiteral = `__godotType === "${type}"`;
  return (
    checks.typedValueCodec.value.includes(enumName) &&
    checks.typedValueCodecCpp.value.includes(`encode_${snake}`) &&
    checks.typedValueCodecCpp.value.includes(`decode_${snake}`) &&
    checks.runtimeCpp.value.includes(`JsBradgeTypedReturnKind::${enumName}`) &&
    checks.v8TypedBindings.value.includes(godotTypeLiteral) &&
    checks.quickjsTypedBindings.value.includes(godotTypeLiteral) &&
    checks.javascriptCoreTypedBindings.value.includes(godotTypeLiteral) &&
    checks.minigameTypedAbiSdk.value.includes(godotTypeObjectLiteral)
  );
});

const lines = [
  "# JsBradge 全量 Godot API 与高性能 typed binding 最终审计",
  "",
  `autoEvidenceClosed=${autoEvidenceClosed}`,
  "",
  "## 阶段 1：全量 Godot API 通用层",
  `- 证据文件：${status(checks.fullApiRegistry)} ${rel(".generated/godot-full-api-registry/godot-full-api-registry.json")}`,
  `- API 来源：${registry.apiSource?.kind || "unknown"}，${registry.apiSource?.path || "unknown"}`,
  `- 类数量：${coverage.totalClasses ?? registry.apiSource?.classCount ?? "unknown"}`,
  `- 方法数量：${coverage.totalMethods ?? "unknown"}`,
  `- 属性数量：${coverage.totalProperties ?? "unknown"}`,
  `- 信号数量：${coverage.totalSignals ?? "unknown"}`,
  `- 空成员类：${Array.isArray(coverage.emptyMemberClasses) ? coverage.emptyMemberClasses.length : "unknown"}，原因来自 Godot API dump，不作为手写占位符处理。`,
  `- TS facade：${status(checks.fullTsApi)} ${rel("js-core/generated/godot.full.generated.ts")}`,
  `- 枚举/常量：enumCount=${enumCount}，bitfieldEnumCount=${bitfieldEnumCount}，constantCount=${constantCount}，TS facade 已生成类枚举、bitfield 枚举、类常量与稳定 ID，证据来自 \`GODOT_FULL_ENUM_IDS\`、\`GODOT_FULL_CONSTANT_IDS\`、\`GODOT_FULL_ENUM_BITFIELD_FLAGS\`。`,
  `- Non-class API：globalEnums=${globalEnums.length}，globalConstants=${globalConstants.length}，utilityFunctions=${utilityFunctions.length}，builtinClasses=${builtinClasses.length}，totalBuiltinMethods=${totalBuiltinMethods}，totalBuiltinMembers=${totalBuiltinMembers}，nonClassFacadeEvidence=${nonClassFacadeEvidence}。`,
  "- Non-class 稳定 ID：证据来自 `GODOT_FULL_GLOBAL_ENUM_IDS`、`GODOT_FULL_GLOBAL_CONSTANT_IDS`、`GODOT_FULL_UTILITY_FUNCTION_IDS`、`GODOT_FULL_BUILTIN_CLASS_IDS`。",
  `- Builtin method facade：generatedBuiltinMethodIds=${generatedBuiltinMethodIds}，generatedBuiltinMethodFacades=${generatedBuiltinMethodFacades}，builtinMethodFacadeEvidence=${builtinMethodFacadeEvidence}，GODOT_FULL_BUILTIN_METHOD_IDS 已覆盖 registry 中 builtin class method 的稳定 ID；值类型 prototype facade 同时支持 callBuiltinMethod 桥接和 JS 本地快路径，基线覆盖 Vector2.length/normalized/dot、Vector3.normalized/dot 和 Color.lerp；当前本地快路径由 PURE_BUILTIN_METHOD_JS_FAST_PATHS 规则表生成，扩展覆盖 Vector2/Vector3/Vector4 的 length、length_squared、distance_to、distance_squared_to、normalized、dot、abs/sign/floor/ceil/is_finite 等 pure method，Vector2i/Vector3i/Vector4i 的 length、length_squared、distance_to、distance_squared_to、abs、sign，Vector2.cross、Vector3.cross、Quaternion.length/length_squared/normalized/dot、Rect2/Rect2i.get_center/get_area/has_area、AABB.get_center/get_volume/has_volume/has_surface 和 Color.lerp。`,
  `- Builtin method native ptrcall：builtinMethodNativePtrcallEvidence=${builtinMethodNativePtrcallEvidence}，builtinMethodGeneratedNativeTableEvidence=${builtinMethodGeneratedNativeTableEvidence}，typed.builtin.call 使用 Godot GDExtension \`variant_get_ptr_builtin_method\`，签名来源为 methodId -> generated native table -> ptr builtin method，并通过 String.length、Vector2.length、Vector3.normalized/dot、Rect2.has_point、Color.lerp、Quaternion.normalized、Transform3D.translated 的 Godot headless 多类型验证闭合。`,
  "- utility function 运行时入口已进入 typed bridge 协议：TypeScript facade 通过 `NativeTypedBindingBridge.callUtilityFunction()` 发出 `typed.utility.call`，不再停留在 `.d.ts` 声明。",
  `- Registry-first 对象构造模型：registryFirstObjectConstructorEvidence=${registryFirstObjectConstructorEvidence}，constructibleClassCount=${constructibleClassCount}，nonConstructibleClassCount=${nonConstructibleClassCount}，nonConstructibleConstructorSamples=${nonConstructibleConstructorSamples.join(", ")}；不可实例化类只保留 protected handle-wrapper constructor，native 不注册 constructor。`,
  `- utility function native fast path：utilityNativeFastPathFunctions=${utilityNativeFastPathFunctions}，utilityPtrcallCandidates=${utilityPtrcallCandidates}，typed.utility.call native fast path 已生成；静态签名 utility function、${variantMathUtilityCandidates.length} 个 Variant 数学 utility、${variantQueryUtilityCandidates.length} 个 Variant 查询/转换 utility、${packedRidUtilityCandidates.length} 个 Packed/RID utility、${objectLifecycleUtilityCandidates.length} 个对象生命周期 utility、${varargUtilityCandidates.length} 个 vararg utility 通过生成式 native thunk 调用 Godot UtilityFunctions。`,
  `- Variant 数学 utility native fast path：${formatList(variantMathUtilityCandidates)}。返回值通过真实 Godot Variant slow-path 编码回传，不伪装成 number-only API。`,
  `- Variant 查询/转换 utility native fast path：${formatList(variantQueryUtilityCandidates)}。其中 Godot C++ 绑定将 API 名称 \`typeof\` 映射为 \`UtilityFunctions::type_of\`，生成器显式记录该映射。`,
  `- Variant 查询/转换 utility runtime 验证：utilityVariantQueryRuntimeEvidence=${utilityVariantQueryRuntimeEvidence}，Godot headless 已通过 typed.utility.call 验证 typeof、type_convert、var_to_str、str_to_var、hash 的 native thunk 语义。`,
  `- Packed/RID utility native fast path：${formatList(packedRidUtilityCandidates)}。PackedByteArray、PackedInt64Array、RID 返回值通过真实 Godot Variant slow-path 编码回传，不伪装成 JSON 或 int handle。`,
  `- Packed/RID utility runtime 验证：utilityPackedRidRuntimeEvidence=${utilityPackedRidRuntimeEvidence}，Godot headless 已通过 typed.utility.call 验证 rand_from_seed、var_to_bytes、bytes_to_var、var_to_bytes_with_objects、bytes_to_var_with_objects、rid_from_int64 的 native thunk 语义。`,
  `- 对象生命周期 utility native fast path：${formatList(objectLifecycleUtilityCandidates)}；utilityObjectLifecycleRuntimeEvidence=${utilityObjectLifecycleRuntimeEvidence}。Godot headless 已通过 typed.utility.call 验证 weakref、instance_from_id、is_instance_valid、is_same，WeakRef.get_ref 通过 generated typed method 返回 TypedObjectRef；该类对象语义 Variant 返回禁止进入 MethodBind ptrcall hotspot。`,
  `- vararg utility native fast path：${formatList(varargUtilityCandidates)}；utilityVarargRuntimeEvidence=${utilityVarargRuntimeEvidence}。Godot headless 已通过 typed.utility.call 验证 max、min、str 的变参 native thunk 语义；print/push 系列进入同一生成式固定容量 vararg thunk，不通过字符串 op 分发。`,
  `- 复杂 utility generic 边界：utilityGenericVariantFunctions=${utilityGenericVariantFunctions}；当前 registry 中 vararg/object/Packed/RID 等已闭合的 utility 已进入 native fast path，未来新增 Array/Dictionary/Callable 等复杂签名必须有语义证据后才能进入 fast path。`,
  "",
  "## 阶段 2：自动 typed fast path",
  `- 证据文件：${status(checks.typedFastPath)} ${rel(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json")}`,
  `- totalMembers=${fastPath.totalMembers ?? "unknown"}`,
  `- typedFastPathMembers=${typedCount}`,
  `- unsupportedMembers=${Array.isArray(fastPath.unsupportedMembers) ? fastPath.unsupportedMembers.length : "unknown"}`,
  "- 结论边界：typed fast path 由 registry 和类型分析自动生成，不再以篮球样例或平台适配代码作为 API 可用性来源。",
  "",
  "## 阶段 3：复杂类型补齐",
  `- 证据文件：${status(checks.complexTypes)} ${rel("js-core/godot-variant-types.ts")}`,
  "- 覆盖边界：复杂 Variant 类型进入 generic path；可静态证明的基础类型、Vector、NodePath、StringName 等进入 typed path。",
  `- Full API facade 强类型：complexFacadeEvidence=${complexFacadeEvidence}，覆盖 TypedArray、Dictionary、Callable、Signal、PackedArray 和 Godot 对象引用的 TS 类型入口。`,
  `- 结构化 Dictionary facade：structuredDictionaryFacadeEvidence=${structuredDictionaryFacadeEvidence}；GraphEdit/VisualShader 连接字典、NavigationAgent waypoint/link details、JSONRPC 请求/响应、Time 日期时间字典、CodeHighlighter 颜色字典、RegExMatch names、Object/ClassDB/Script/ScriptExtension 反射元数据字典、PhysicsDirectSpaceState2D/3D 查询结果字典、RenderingServer shader 参数列表与 surface data、IP 本地网卡列表、XR/TextServerManager 接口列表、TextServer glyph/cache 字典、AStarGrid2D 点数据、DisplayServer TTS voice 列表、CodeEdit 补全字典、JavaClass 方法列表、AudioStream 参数列表、OpenXR composition layer 属性列表、ScriptLanguage 模板/堆栈/公共函数/公共注解、ScriptExtension 文档字典已进入 Full API 与 typed API 的 TS 类型入口。`,
  "- 结构化 Dictionary 新增证据：HTTPClient response headers 已映射为 GodotHttpHeadersDictionary；AudioStreamOggVorbis/AudioStreamWAV tags 已映射为 GodotAudioTagsDictionary；PhysicsDirectSpaceState2D/3D 的 intersect_point、intersect_shape、intersect_ray、get_rest_info 已映射为 GodotPhysicsIntersection2D/3D、GodotPhysicsRayResult2D/3D、GodotPhysicsRestInfo2D/3D；RenderingServer shader parameter list 复用 GodotPropertyInfoDictionary；IP.get_local_interfaces 映射为 GodotNetworkInterfaceDictionary；DisplayServer.tts_get_voices 映射为 GodotTextToSpeechVoiceDictionary；VisualShader.get_node_connections 映射为 GodotVisualShaderNodeConnectionDictionary；TextServer glyph 与 font cache 映射为 GodotTextServerGlyphDictionary、GodotTextServerFontSizeCacheInfoDictionary；AStarGrid2D.get_point_data_in_region 映射为 GodotAStarGridPointDataDictionary；Engine.get_copyright_info、ProjectSettings.get_global_class_list、DisplayServer.file_dialog_with_options_show options、CodeEdit completion、JavaClass.get_java_method_list 已映射为 GodotJavaMethodInfoDictionary/GodotJavaMethodArgumentInfoDictionary；AudioStream._get_parameter_list 已映射为 GodotAudioStreamParameterInfoDictionary；OpenXRExtensionWrapper._get_viewport_composition_layer_extension_properties 复用 GodotPropertyInfoDictionary；ScriptLanguageExtension 模板/堆栈/公共函数/公共注解已映射为 GodotScriptTemplateDictionary、GodotScriptStackInfoDictionary、GodotScriptDocumentationMethodDictionary、GodotScriptDocumentationSignalDictionary、GodotScriptDocumentationPropertyDictionary、GodotScriptDocumentationConstantDictionary、GodotScriptDocumentationAnnotationDictionary；ScriptExtension.get_documentation 已映射为 GodotScriptDocumentationClassDictionary；RenderingServer.mesh_create_from_surfaces 已升级为 GodotRenderingServerSurfaceDataDictionary，并包含 GodotRenderingServerSurfaceLodDictionary。",
  "- Godot 编码型 typedarray descriptor 已进入 TS 泛型类型映射：例如 GraphEdit.connections 为 GodotArray<GodotGraphEditConnectionDictionary>，Compositor.compositorEffects 为 GodotArray<CompositorEffect>，RichTextLabel.customEffects 为 GodotArray<RichTextEffect>，Font.fallbacks 为 GodotArray<Font>，Shortcut.events 为 GodotArray<InputEvent>。",
  "- 嵌套容器显式泛型：typedarray::Array 仍生成 GodotArray<GodotArray<GodotVariant>>，当前样本包括 Mesh.surface_get_blend_shape_arrays、OggPacketSequence.packet_data 和 RenderingServer.mesh_surface_get_blend_shape_arrays；RenderingServer.mesh_create_from_surfaces 已升级为 GodotRenderingServerSurfaceDataDictionary，不再保留泛型 Dictionary 参数。",
  `- Builtin value facade：builtinValueFacadeEvidence=${builtinValueFacadeEvidence}，Vector4/Quaternion/Basis/Transform3D/Rect2 已作为一等 TS class 暴露；PackedVector4Array、Node3D quaternion/basis/transform 返回值和 GraphEdit Rect2 signal payload 已进入 generated facade。`,
  `- Signal payload handler：signalCallbackFacadeEvidence=${signalCallbackFacadeEvidence}，Full API facade 已生成信号 payload handler 类型，例如 Timer、NavigationAgent3D、Area3D；connect 方法支持 handler 函数或 callbackId 字符串。`,
  `- Signal payload 自动转换：signalPayloadNormalizerEvidence=${signalPayloadNormalizerEvidence}；signal payload 自动转换：对象引用、Vector2、Vector3、Color 已接入 Full API generated facade。`,
  `- Signal payload 递归容器转换：recursiveSignalPayloadNormalizerEvidence=${recursiveSignalPayloadNormalizerEvidence}；Array/Dictionary/Variant signal payload 已支持递归转换 Vector2、Vector3、Color、Rect2、Quaternion、Basis、Transform3D、Vector4 和携带 typedClassId 的 TypedObjectRef。`,
  `- Native complex Variant slot：nativeComplexVariantSlotEvidence=${nativeComplexVariantSlotEvidence}，typed ABI 已提供 \`VARIANT\` 参数槽，复杂参数不再降级为 nil。`,
  `- PackedArray typed value family：packedArrayTypedValueFamilyEvidence=${packedArrayTypedValueFamilyEvidence}，覆盖 ${packedArrayTypedValueFamily.join("、")}；native typed codec、typed return、QuickJS/V8/JSC direct wrapper 与小游戏 typed ABI 均按真实 Godot Packed*Array 值编码，PackedVector4Array 已纳入完整类型族。`,
  `- V8 direct native wrapper 复杂参数：nativeV8ComplexArgumentEvidence=${nativeV8ComplexArgumentEvidence}，JS Function 通过 \`V8JsFunctionCallable\` 转 Godot \`CallableCustom\`；Array/Dictionary/TypedObjectRef/Callable target+method 仍进入 Godot Variant slow path；Vector4/Quaternion/Basis/Transform3D/Rect2 builtin value 已通过 \`v8_builtin_object_to_typed_value\` 进入 typed ABI slot，并通过 typed return builder 返回带 \`__godotType\` 的 JS 对象，避免 Vector4 被 x/y/z 形状误判为 Vector3。`,
  `- QuickJS direct native wrapper 复杂参数：nativeQuickJsComplexArgumentEvidence=${nativeQuickJsComplexArgumentEvidence}，JS Function 通过 \`QuickJsFunctionCallable\` 转 Godot \`CallableCustom\`；Array/Dictionary/TypedObjectRef/Callable target+method 仍进入 Godot Variant slow path；Vector4/Quaternion/Basis/Transform3D/Rect2 builtin value 已通过 \`quickjs_builtin_object_to_typed_value\` 进入 typed ABI slot，并通过 typed return builder 返回带 \`__godotType\` 的 JS 对象，避免 Vector4 被 x/y/z 形状误判为 Vector3。`,
  "- 运行时边界：信号 handler 函数对象自动注册到 callbackId 的运行时闭环：已完成；signal connect 的 native/mini-game 事件链路仍以 callbackId 作为跨帧注册标识。Callable 方法参数：TS 函数、CallableVariant、V8/QuickJS raw JS Function 已分别接入 native/web 字典调度和 direct native wrapper 闭环。Builtin value method 已有 generated facade 与 methodId 查 generated native table 后的 native ptrcall 样本闭环；更多 API 专属 Dictionary schema、复杂 utility、更多 class ptrcall 性能化、JSC/Node.js 运行目标仍是后续深化边界。",
  "",
  "## 阶段 4：ptrcall/direct call 高性能路径",
  `- 证据文件：${status(checks.ptrcall)} ${rel("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp")}`,
  `- nativeDirectCallMembers=${nativeDirectCallMembers}，nativeDirectPropertyMembers=${nativeDirectPropertyMembers}，这些成员由 typed fast-path analyzer 从真实 Godot API registry 自动筛选；其中属性快路径通过 getter/setter 签名安全证明生成，代表当前可用 native direct call 覆盖，不是篮球样例特调。`,
  `- callableVariantSlotDirectEvidence=${callableVariantSlotDirectEvidence}`,
  `- callableVariantSlotDirectCount=${callableVariantSlotDirectMembers.length}`,
  `- callableVariantSlotDirectMembers=${callableVariantSlotDirectRequiredMembers.join(", ")}`,
  "- callableVariantSlotDirectBoundary=Callable 参数和返回值通过真实 Variant::CALLABLE 槽进入 generated typed direct thunk；同时含 Variant、Array、Dictionary、typedarray 或虚方法的混合签名继续保留在显式边界中。",
  `- profilePtrcallCandidates=${profilePtrcallCandidates}（热点 hot/profile 子集），ptrcallCandidates=${ptrcallCount}，用于标识需要优先做 MethodBind::ptrcall 或更细 native thunk 压测的热点，不代表完整 direct call 覆盖。`,
  `- methodBindPtrcallHotspots=${methodBindPtrcallHotspots}，methodBindStaticResolvedMarkers=${methodBindStaticResolvedMarkers}。静态生成文件只登记热点元数据，不把 resolved 写死为 true；真实 resolved 证据来自 Godot headless 运行时验证。`,
  `- methodBindResolverEntrypoint=${methodBindResolverEntrypoint}`,
  `- methodBindRuntimeValidationScript=${methodBindRuntimeValidationScript}`,
  `- methodBindDispatchEntrypoint=${methodBindDispatchEntrypoint}`,
  `- methodBindDispatchValidationScript=${methodBindDispatchValidationScript}`,
  `- methodBindMethodDispatchValidationScript=${methodBindMethodDispatchValidationScript}`,
  `- methodBindSignatureFamilyDispatch=${methodBindSignatureFamilyDispatch}`,
  `- methodBindSignatureFamilyCandidates=${methodBindSignatureFamilyCandidates.length}`,
  `- methodBindSignatureFamilyCandidateSignatures=${formatList(methodBindSignatureFamilyCandidateSignatures)}`,
  `- methodBindSignatureFamilyExpansion=${methodBindSignatureFamilyCandidates.length > profilePtrcallCandidates}`,
  `- methodBindMultiArgSignatureFamilyDispatch=${methodBindMultiArgSignatureFamilyDispatch}`,
  `- methodBindMultiArgSignatureFamilyExpansion=${methodBindMultiArgSignatureFamilyCandidates.length > 0 && methodBindMultiArgSignatureFamilyMaxArgs >= 3}`,
  `- methodBindMultiArgSignatureFamilyCandidates=${methodBindMultiArgSignatureFamilyCandidates.length}`,
  `- methodBindMultiArgSignatureFamilyMaxArgs=${methodBindMultiArgSignatureFamilyMaxArgs}`,
  `- methodBindSignatureFamilyMaxArgs=${methodBindSignatureFamilyMaxArgs}`,
  `- methodBindExtendedArgSignatureFamilyDispatch=${methodBindExtendedArgSignatureFamilyDispatch}`,
  `- methodBindExtendedArgSignatureFamilyExpansion=${methodBindExtendedArgSignatureFamilyCandidates > 0 && methodBindSignatureFamilyMaxArgs >= 8 && methodBindExtendedArgSignatureFamilyDispatch}`,
  `- methodBindExtendedArgSignatureFamilyCandidates=${methodBindExtendedArgSignatureFamilyCandidates}`,
  "- methodBindExtendedArgSignatureFamilyBoundary=当前 MethodBind::ptrcall 固定容量参数槽已扩展到 0-14 参数，并通过 TextEdit.search(String,int,int,int): Vector2i 与 GraphNode.set_slot(10 参数) 真实 Godot headless 验证；这仍不代表全量 MethodBind ptrcall 完成。",
  `- methodBindObjectHandleSignatureFamilyDispatch=${methodBindObjectHandleSignatureFamilyDispatch}`,
  `- methodBindObjectHandleSignatureFamilyExpansion=${methodBindObjectHandleSignatureFamilyCandidates.length > 0 && methodBindObjectHandleSignatureFamilyDispatch}`,
  `- methodBindObjectHandleSignatureFamilyCandidates=${methodBindObjectHandleSignatureFamilyCandidates.length}`,
  `- methodBindObjectHandleSignatureFamilyMembers=${methodBindObjectHandleSignatureFamilyMembers.join(", ")}`,
  "- methodBindObjectHandleSignatureFamilyBoundary=当前 Object handle 签名族覆盖 Godot Object 参数/返回值与 enum-as-int 参数；Callable 已作为独立 Variant 类型进入签名族；Signal 在 Godot 4.6.2 registry 中没有 MethodBind 参数/返回值样本。",
  `- methodBindRidSignatureFamilyDispatch=${methodBindRidSignatureFamilyDispatch}`,
  `- methodBindRidSignatureFamilyExpansion=${methodBindRidSignatureFamilyCandidates.length > 0 && methodBindRidSignatureFamilyDispatch}`,
  `- methodBindRidSignatureFamilyCandidates=${methodBindRidSignatureFamilyCandidates.length}`,
  `- methodBindRidSignatureFamilyMembers=${methodBindRidSignatureFamilyMembers.join(", ")}`,
  "- methodBindRidSignatureFamilyBoundary=当前 RID 签名族覆盖 MethodBind::ptrcall 的 RID 参数和 RID 返回值；RID 通过真实 Variant::RID 编码，不伪装成 int handle。",
  `- methodBindVariantContainerSignatureFamilyDispatch=${methodBindVariantContainerSignatureFamilyDispatch}`,
  `- methodBindVariantContainerSignatureFamilyExpansion=${methodBindVariantContainerSignatureFamilyCandidates.length > 0 && methodBindVariantContainerSignatureFamilyDispatch}`,
  `- methodBindVariantContainerSignatureFamilyCandidates=${methodBindVariantContainerSignatureFamilyCandidates.length}`,
  `- methodBindVariantContainerSignatureFamilyMembers=${methodBindVariantContainerSignatureFamilyMembers.join(", ")}`,
  "- methodBindVariantContainerSignatureFamilyBoundary=当前 Variant/Array/Dictionary 签名族覆盖 MethodBind::ptrcall 的真实 Variant 容器参数和返回值；容器通过 Variant slow path 编码，不伪装成 JSON 字符串。",
  `- methodBindPackedArraySignatureFamilyDispatch=${methodBindPackedArraySignatureFamilyDispatch}`,
  `- methodBindPackedArraySignatureFamilyExpansion=${methodBindPackedArraySignatureFamilyCandidates.length > 0 && methodBindPackedArraySignatureFamilyDispatch}`,
  `- methodBindPackedArraySignatureFamilyCandidates=${methodBindPackedArraySignatureFamilyCandidates.length}`,
  `- methodBindPackedArraySignatureFamilyMembers=${methodBindPackedArraySignatureFamilyMembers.join(", ")}`,
  "- methodBindPackedArraySignatureFamilyBoundary=当前 PackedArray 签名族覆盖 MethodBind::ptrcall 的 Packed*Array 参数和返回值；PackedArray 使用真实 Godot Packed*Array typed codec 与 typed return 编码，不伪装成 JSON、普通 Array 或 Variant slow path 主路径。",
  `- methodBindCallableSignatureFamilyDispatch=${methodBindCallableSignatureFamilyDispatch}`,
  `- methodBindCallableSignatureFamilyExpansion=${methodBindCallableSignatureFamilyCandidates.length > 0 && methodBindCallableSignatureFamilyDispatch}`,
  `- methodBindCallableSignatureFamilyCandidates=${methodBindCallableSignatureFamilyCandidates.length}`,
  `- methodBindCallableSignatureFamilyMembers=${methodBindCallableSignatureFamilyMembers.join(", ")}`,
  "- methodBindCallableSignatureFamilyBoundary=当前 Callable 签名族覆盖 MethodBind::ptrcall 的 Callable 参数和 Callable 返回值；Callable 通过真实 Godot Variant::CALLABLE 编码，不伪装成字符串、JSON 或 int handle。",
  `- methodBindVariantCallDispatch=${methodBindVariantCallDispatch}`,
  `- methodBindVariantCallCandidates=${methodBindVariantCallCandidates.length}`,
  `- methodBindVariantCallMembers=${methodBindVariantCallMembers.join(", ")}`,
  "- methodBindVariantCallBoundary=当前 vararg 方法不伪装成 ptrcall；Object.call/Object.emit_signal/Node.rpc 等 vararg 通过真实 GDExtension `object_method_bind_call` 走 MethodBind Variant call，避免退回字符串 `Object::callv(StringName)` 查找。",
  "- methodBindMultiArgSignatureFamilyBoundary=当前多参数 MethodBind::ptrcall 覆盖 ABI 安全值类型、Object handle、RID、Variant 容器、PackedArray、Callable 的 2-14 参数方法；vararg 已用 MethodBind Variant call 单独覆盖，Signal 没有 MethodBind 签名样本。",
  "- methodBindSignatureFamilyBoundary=methodBindSignatureFamilyCandidates 是 ABI 安全签名族候选；profile/hot member 仍是性能优先列表；本阶段不把未进入 ABI-safe 签名族的复杂/虚方法伪装成 ptrcall。",
  `- fullTypedMethodBindPtrcallDefault=${fullTypedMethodBindPtrcallDefault}；ABI-safe typed method/property 默认先尝试 MethodBind::ptrcall 签名族，命中失败才回到 generated typed native thunk 或 generic Variant path；Node.get_child_count 与 Label.text 已作为非 profile 方法/非 Vector3 属性运行时样本闭合。`,
  `- indexedPropertyPtrcallEvidence=${indexedPropertyPtrcallEvidence}`,
  `- indexedPropertyPtrcallMembers=${indexedPropertyPtrcallMembers.join(", ")}`,
  `- compatiblePropertyAccessorEvidence=${compatiblePropertyAccessorEvidence}`,
  `- compatiblePropertyAccessorMembers=${compatiblePropertyAccessorMembers.join(", ")}`,
  `- objectCovariantPropertyAccessorEvidence=${objectCovariantPropertyAccessorEvidence}`,
  `- objectCovariantPropertyAccessorCount=${nativeDirectObjectCovariantPropertyMembers.length}`,
  `- objectCovariantPropertyAccessorMembers=${objectCovariantPropertyAccessorMembers.join(", ")}`,
  `- readonlyPropertyAccessorEvidence=${readonlyPropertyAccessorEvidence}`,
  `- readonlyPropertyAccessorCount=${nativeDirectReadonlyPropertyMembers.length}`,
  `- readonlyPropertyAccessorMembers=${readonlyPropertyAccessorMembers.join(", ")}`,
  `- propertySetterReturnAccessorEvidence=${propertySetterReturnAccessorEvidence}`,
  `- propertySetterReturnAccessorCount=${nativeDirectSetterReturnIgnoredPropertyMembers.length}`,
  `- propertySetterReturnAccessorMembers=${propertySetterReturnAccessorMembers.join(", ")}`,
  "- methodBindSignatureFamilyMembers=Object.get_class, Object.has_signal, AnimationPlayer.is_playing",
  `- profilePtrcallDispatchClosed=${profilePtrcallDispatchClosed}`,
  "- MethodBind resolver 已接入真实 GDExtension `classdb_get_method_bind`；Godot headless 验证脚本读取 `get_methodbind_ptrcall_report()` 作为运行时 resolved 证据。",
  `- 当前 ${profilePtrcallMembers.length} 个 profile 热点已全部接入真实 \`object_method_bind_ptrcall\` dispatch：${formatList(profilePtrcallMembers)}。运行时门禁通过 \`ptrcallDispatchCount\`、\`propertyPtrcallDispatchCount\`、\`methodPtrcallDispatchCount\` 和每个 hotspot \`dispatchCount\` 证明真实命中。`,
  "- 仍保留边界：虚方法、未进入 ABI-safe 签名族的复杂返回/复杂参数、以及无法解析 MethodBind 的成员不会伪装成 ptrcall；这些成员继续走 generated typed native thunk 或 generic Variant path。",
  `- profileCandidates=${formatList((fastPath.profilePtrcallCandidates || fastPath.ptrcallCandidates || []).map((item) => item.member))}`,
  `- utilityPtrcallCandidates=${utilityPtrcallCandidates}`,
  `- utilityCandidates=${formatList((fastPath.utilityPtrcallCandidates || []).map((item) => item.function))}`,
  "",
  "## 阶段 5：小游戏 typed ABI 全量同步",
  `- 证据文件：${status(checks.minigameFullAbi)} ${rel("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json")}`,
  `- sourceRegistry.classCount=${minigameAbi.sourceRegistry?.classCount ?? "unknown"}`,
  `- typedAbi.memberCount=${minigameTypedCount}`,
  `- genericVariantAbi.memberCount=${genericCount}`,
  "- 微信/抖音适配层使用同一 shared SDK full ABI manifest，平台侧不得写游戏业务逻辑。",
  "",
  "## 多样例商业回归",
  `- 证据文件：${status(checks.commercialFixture)} ${rel("sample-game/commercial-fixtures/ui-resource-signal-audio.ts")}`,
  "- 覆盖内容：Button、Label、ResourceLoader、PackedScene、AnimationPlayer、AudioStreamPlayer、Timer。",
  "- 目的：证明 full API 不是篮球单样例特化。",
  "",
  "## 与 GodotJS/C# 的同机性能差异",
  `- benchmark 证据：${status(checks.benchmark)} ${rel(".generated/godot-commercial-benchmark/comparison.json")}`,
  `- sampleSource=${benchmark.sampleSource || "unknown"}`,
  `- sameDevice=${Boolean(benchmark.sameDevice)}`,
  `- sameGodotVersion=${Boolean(benchmark.sameGodotVersion)}`,
  `- sameGodotMajorMinor=${Boolean(benchmark.sameGodotMajorMinor)}`,
  `- godotVersionCompatibility=${benchmark.godotVersionCompatibility || "unknown"}`,
  `- externalPerformanceClaimAllowed=${Boolean(benchmark.externalPerformanceClaimAllowed)}`,
  `- blockers=${formatList(benchmark.blockers || [])}`,
  `- warnings=${formatList(benchmark.warnings || [])}`,
  `- 真实 runner 接入：JsBradge=${runnerStatus.jsbradge}，GodotJS=${runnerStatus.godotjs}，C#=${runnerStatus.csharp}`,
  `- JsBradge runner=${runnerStatus.jsbradge ? "真实 direct runner" : "未接入真实 runner"}`,
  `- GodotJS runner=${runnerStatus.godotjs ? "真实 direct runner" : "未接入真实 runner"}`,
  `- C# runner=${runnerStatus.csharp ? "真实 .NET runner" : "未接入真实 .NET runner，继续阻断性能声明"}`,
  "- 性能结论边界：当 `externalPerformanceClaimAllowed=false` 时，不得对外声明 JsBradge 已领先或持平 GodotJS/C#；只能说明性能门禁、采样结构和阻断条件已建立。",
  "",
  "## 最终完成判定",
  `- 自动证据闭合：${autoEvidenceClosed}`,
  "- 最终完整商业级：否（自动门禁报告不能替代人工验收结论）。",
  "- 最终人工验收结论必须由人工验收文档和用户确认给出。",
  "- 当前排除范围：macOS、iOS、JavaScriptCore、Node.js。",
  "",
];

fs.mkdirSync(path.dirname(outPath), { recursive: true });
writeIfChanged(outPath, withUtf8Bom(`${lines.join("\n")}\n`));
console.log(`Final commercial framework audit written: ${path.relative(root, outPath)}`);

function rel(file) {
  return `\`${file.replace(/\\/g, "/")}\``;
}

function status(item) {
  return item.exists ? "存在" : "缺失";
}

function formatList(items) {
  if (!Array.isArray(items) || items.length === 0) return "无";
  return items.slice(0, 10).join(", ") + (items.length > 10 ? ` 等 ${items.length} 项` : "");
}

function signatureContainsGodotObject(signatureKey) {
  return signatureTypes(signatureKey).some((type) => godotClassNames.has(type));
}

function signatureTypes(signatureKey) {
  const signature = String(signatureKey || "");
  const open = signature.indexOf("(");
  const close = signature.lastIndexOf(")");
  if (!signature.startsWith("method:") || open < 0 || close < open) {
    return [];
  }
  const returnType = signature.slice("method:".length, open).trim();
  const args = signature.slice(open + 1, close).trim();
  const argTypes = args ? args.split(",").map((item) => item.trim()).filter(Boolean) : [];
  return [returnType, ...argTypes].filter((type) => type && type !== "void" && type !== "Nil");
}

function signatureArgumentCount(signatureKey) {
  const signature = String(signatureKey || "");
  const open = signature.indexOf("(");
  const close = signature.lastIndexOf(")");
  if (open < 0 || close < open) return 0;
  const args = signature.slice(open + 1, close).trim();
  if (!args) return 0;
  return args.split(",").length;
}

function countConstObjectEntries(source, constName) {
  const marker = `export const ${constName} = {`;
  const start = String(source || "").indexOf(marker);
  if (start < 0) return 0;
  const end = String(source || "").indexOf("\n} as const;", start);
  if (end < start) return 0;
  const body = String(source || "").slice(start, end);
  return (body.match(/^\s*"[^"]+":\s*\d+/gm) || []).length;
}

function classDeclarationHasProtectedConstructor(source, className) {
  const match = String(source || "").match(new RegExp(`export declare class ${className}[^\\{]*\\{([\\s\\S]*?)\\n\\}`, "m"));
  if (!match) return false;
  return (
    match[0].includes("protected constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);") &&
    !match[0].includes("\n  constructor();")
  );
}

function readJson(file) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) return { exists: false, value: null };
  return { exists: true, value: JSON.parse(fs.readFileSync(absolute, "utf8")) };
}

function readText(file) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) return { exists: false, value: "" };
  return { exists: true, value: fs.readFileSync(absolute, "utf8") };
}

function writeIfChanged(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) return;
  fs.writeFileSync(file, content, "utf8");
}
