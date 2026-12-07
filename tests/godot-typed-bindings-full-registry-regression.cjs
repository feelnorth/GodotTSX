#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  listGeneratedTypedBindingCppFiles,
  readRepositoryGeneratedTypedBindings,
  repositoryGeneratedTypedBindingsDirectory,
} = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json"), "utf8")
);
const generated = readRepositoryGeneratedTypedBindings(root);
const generatedDirectory = repositoryGeneratedTypedBindingsDirectory(root);
const generatedCppFiles = listGeneratedTypedBindingCppFiles(generatedDirectory);
const generatedAggregate = fs.readFileSync(generatedCppFiles[0], "utf8");
const generatedShards = generatedCppFiles.slice(1).map((filePath) => ({
  filePath,
  source: fs.readFileSync(filePath, "utf8"),
  size: fs.statSync(filePath).size,
}));
const header = fs.readFileSync(path.join(root, "native/godottsx_runtime/generated/godot_typed_binding_ids.h"), "utf8");
const typedTs = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const typedDeclarations = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.d.ts"), "utf8");
const typedGenerator = fs.readFileSync(
  path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8",
);
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"), "utf8")
);

assert.equal(report.generatedFromFullApiRegistry, true);
assert.equal(report.apiAvailabilitySource, "Full API Registry");
assert.equal(report.generationContractSource, "full-api-generation-contract.json");
assert.ok(report.generatedClasses >= 700, `expected full registry class coverage, got ${report.generatedClasses}`);
assert.ok(report.typedFastPathMembers > 100, `expected typed fast path members, got ${report.typedFastPathMembers}`);
assert.ok(report.variantSlowPathMembers > 0, "expected variant slow path members");
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);
assert.match(generated, /register_generated_godot_typed_bindings/);
assert.doesNotMatch(generated, /Basketball|commercial-typed-api\.exposure/);
assert.doesNotMatch(typedGenerator, /Basketball|benchmark.*Packed|packed.*benchmark/i);
assert.equal(generatedShards.length, 20, "full registry must generate exactly 20 deterministic C++ shards");
assert.ok(
  Buffer.byteLength(generatedAggregate) < 64 * 1024 * 1024,
  "generated typed bindings aggregate must stay below the MSVC compiler-heap safety ceiling",
);
assert.doesNotMatch(
  generatedAggregate,
  /^GodotTSXTypedCallResult jsb_typed_call_/m,
  "aggregate must not compile per-class method thunks",
);
for (const shard of generatedShards) {
  assert.ok(
    shard.size < 16 * 1024 * 1024,
    `generated typed binding shard exceeds 16 MiB: ${path.basename(shard.filePath)}`,
  );
  assert.doesNotMatch(
    shard.source,
    /^void register_generated_godot_typed_bindings/m,
    `typed binding shard must not duplicate aggregate registration: ${path.basename(shard.filePath)}`,
  );
}
assert.match(
  generatedShards[8].source,
  /#include <godot_cpp\/classes\/gltf_skeleton\.hpp>/,
  "typed-array element classes must contribute exact shard include dependencies",
);
const generatedThunkDefinitions = new Map();
for (const shard of generatedShards) {
  for (const match of shard.source.matchAll(
    /^(?:GodotTSXTypedCallResult|Object \*|bool|void) (jsb_[A-Za-z0-9_]+)\(/gm,
  )) {
    const previous = generatedThunkDefinitions.get(match[1]);
    assert.equal(
      previous,
      undefined,
      `generated thunk must have one definition: ${match[1]} in ${previous} and ${path.basename(shard.filePath)}`,
    );
    generatedThunkDefinitions.set(match[1], path.basename(shard.filePath));
  }
}

const packedArrayContractsByTag = new Map([
  ["packed-byte-array", ["PackedByteArray", "Uint8Array"]],
  ["packed-int32-array", ["PackedInt32Array", "Int32Array"]],
  ["packed-int64-array", ["PackedInt64Array", "BigInt64Array"]],
  ["packed-float32-array", ["PackedFloat32Array", "Float32Array"]],
  ["packed-float64-array", ["PackedFloat64Array", "Float64Array"]],
  ["packed-string-array", ["PackedStringArray", "readonly string[]"]],
  ["packed-vector2-array", ["PackedVector2Array", "readonly Vector2[]"]],
  ["packed-vector3-array", ["PackedVector3Array", "readonly Vector3[]"]],
  ["packed-vector4-array", ["PackedVector4Array", "readonly Vector4[]"]],
  ["packed-color-array", ["PackedColorArray", "readonly Color[]"]],
]);

const observedPackedTags = new Set();
for (const cls of Object.values(manifest.classes || {})) {
  for (const method of Object.values(cls.methods || {})) {
    const returnContract = packedArrayContractsByTag.get(method.returnTag);
    if (returnContract) {
      observedPackedTags.add(method.returnTag);
      assert.equal(method.returnType, returnContract[0]);
      assert.equal(method.containerSemantics.returnMode, "native-wrapper");
      assert.equal(method.containerSemantics.snapshotMode, "explicit-wrapper-snapshot");
    }
    for (const [index, argument] of (method.arguments || []).entries()) {
      const argumentContract = packedArrayContractsByTag.get(argument.tag);
      if (!argumentContract) continue;
      observedPackedTags.add(argument.tag);
      assert.equal(argument.type, `${argumentContract[0]} | ${argumentContract[1]}`);
      assert.ok(
        method.containerSemantics.inoutArgumentIndexes.includes(index),
        `${argument.tag} argument ${index} must be exposed as a live-ref inout position`,
      );
    }
  }
}

for (const [tag, [packedType, snapshotType]] of packedArrayContractsByTag) {
  if (!observedPackedTags.has(tag)) continue;
  for (const source of [typedTs, typedDeclarations]) {
    assert.match(source, new RegExp(`${packedType} \\| ${snapshotType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  }
}

const enumSymbols = Array.from(
  header.matchAll(/\b(JSB_(?:METHOD|PROPERTY|SIGNAL)_[A-Z0-9_]+)\s*=/g),
  (match) => match[1]
);
const duplicateSymbols = enumSymbols.filter((symbol, index) => enumSymbols.indexOf(symbol) !== index);
assert.deepEqual(
  duplicateSymbols,
  [],
  `Generated C++ typed binding ids must not contain duplicate enum symbols: ${duplicateSymbols.slice(0, 20).join(", ")}`
);
assert.match(header, /JSB_METHOD_TEXTURE2D_UNDERSCORE_GET_WIDTH\s*=/);
assert.match(header, /JSB_METHOD_TEXTURE2D_GET_WIDTH\s*=/);
assert.match(generated, /#include <godot_cpp\/classes\/animation_node_blend_space1_d\.hpp>/);
assert.match(generated, /#include <godot_cpp\/classes\/generic6_dof_joint3d\.hpp>/);
assert.match(generated, /#include <godot_cpp\/classes\/class_db_singleton\.hpp>/);
assert.doesNotMatch(generated, /#include <godot_cpp\/classes\/animation_node_blend_space1d\.hpp>/);
assert.doesNotMatch(generated, /#include <godot_cpp\/classes\/generic6dof_joint3d\.hpp>/);
assert.doesNotMatch(generated, /#include <godot_cpp\/classes\/class_db\.hpp>/);
assert.match(generated, /ClassDBSingleton \*target = ClassDBSingleton::get_singleton\(\);/);
assert.doesNotMatch(generated, /ClassDB \*target = ClassDB::get_singleton\(\);/);
assert.match(generated, /ClassDBSingleton::APIType ret = target->class_get_api_type\(class_\);/);
assert.doesNotMatch(generated, /ClassDB::APIType ret = target->class_get_api_type\(class_\);/);

function generatedFunctionBlock(functionName) {
  const marker = `GodotTSXTypedCallResult ${functionName}(`;
  const start = generated.indexOf(marker);
  assert.notEqual(start, -1, `missing generated function ${functionName}`);
  const next = generated.indexOf("\nGodotTSXTypedCallResult ", start + marker.length);
  return generated.slice(start, next === -1 ? generated.length : next);
}

function assertIndexedPropertyUsesTypedAccessor(className, propertyName, getterAccessor, setterAccessor, indexType, indexValue) {
  const getterBlock = generatedFunctionBlock(`jsb_typed_get_${className}_${propertyName}`);
  const setterBlock = generatedFunctionBlock(`jsb_typed_set_${className}_${propertyName}`);
  const indexExpression = `static_cast<${indexType}>(${indexValue})`;
  assert.match(
    getterBlock,
    new RegExp(`target->${getterAccessor}\\(${escapeRegExp(indexExpression)}\\)`),
    `${className}.${propertyName} indexed getter must call the typed accessor with its real property index`
  );
  assert.match(
    setterBlock,
    new RegExp(`target->${setterAccessor}\\(${escapeRegExp(indexExpression)},\\s*arg0_value\\)`),
    `${className}.${propertyName} indexed setter must call the typed accessor with its real property index`
  );
  assert.doesNotMatch(getterBlock, /target->get\(StringName\(/);
  assert.doesNotMatch(setterBlock, /target->set\(StringName\(/);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

assertIndexedPropertyUsesTypedAccessor("Control", "offset_left", "get_offset", "set_offset", "Side", 0);
assertIndexedPropertyUsesTypedAccessor("TextureProgressBar", "stretch_margin_left", "get_stretch_margin", "set_stretch_margin", "Side", 0);
assertIndexedPropertyUsesTypedAccessor("NinePatchRect", "patch_margin_left", "get_patch_margin", "set_patch_margin", "Side", 0);
assertIndexedPropertyUsesTypedAccessor("Camera2D", "limit_left", "get_limit", "set_limit", "Side", 0);

function methodManifest(className, methodName) {
  const method = manifest.classes?.[className]?.methods?.[methodName];
  assert.ok(method, `missing manifest method ${className}.${methodName}`);
  return method;
}

function assertVariantSlowPathMethod(className, methodName) {
  assert.equal(
    methodManifest(className, methodName).path,
    "variant-slow-path",
    `${className}.${methodName} must use generic variant slow path until native direct-call safety is proven`
  );
}

function propertyManifest(className, propertyName) {
  const property = manifest.classes?.[className]?.properties?.[propertyName];
  assert.ok(property, `missing manifest property ${className}.${propertyName}`);
  return property;
}

assert.equal(methodManifest("Texture2D", "_get_width").returnType, "GodotInt64");
assert.equal(methodManifest("Texture2D", "_get_width").returnTag, "int");
assert.equal(methodManifest("Node", "set_process_mode").path, "typed-fast-path");
assert.equal(methodManifest("AnimationTree", "set_process_callback").path, "typed-fast-path");
assert.equal(methodManifest("AnimationTree", "set_process_callback").arguments[0].type, "number");
assert.equal(methodManifest("AnimationTree", "set_process_callback").arguments[0].tag, "int");
assert.equal(methodManifest("AnimationTree", "get_process_callback").path, "typed-fast-path");
assert.equal(methodManifest("AnimationTree", "get_process_callback").returnType, "number");
assert.equal(methodManifest("AnimationTree", "get_process_callback").returnTag, "int");
assert.equal(methodManifest("Input", "is_action_pressed").path, "typed-fast-path");
assert.equal(methodManifest("VisualShaderNodeTexture", "set_texture_type").path, "typed-fast-path");
assert.equal(methodManifest("VisualShaderNodeTexture", "set_texture_type").arguments[0].type, "number");
assert.equal(methodManifest("VisualShaderNodeTexture", "set_texture_type").arguments[0].tag, "int");
assert.equal(methodManifest("VisualShaderNodeTexture", "get_texture_type").path, "typed-fast-path");
assert.equal(methodManifest("VisualShaderNodeTexture", "get_texture_type").returnType, "number");
assert.equal(methodManifest("VisualShaderNodeTexture", "get_texture_type").returnTag, "int");
assert.equal(propertyManifest("VisualShaderNodeTexture", "texture_type").path, "typed-fast-path");
assert.equal(propertyManifest("VisualShaderNodeTexture", "texture_type").type, "GodotInt64");
assert.equal(propertyManifest("VisualShaderNodeTexture", "texture_type").tag, "int");
assert.equal(methodManifest("BaseButton", "set_button_mask").path, "typed-fast-path");
assert.equal(methodManifest("BaseButton", "set_button_mask").arguments[0].type, "number");
assert.equal(methodManifest("BaseButton", "set_button_mask").arguments[0].tag, "int");
assert.equal(methodManifest("BaseButton", "get_button_mask").path, "typed-fast-path");
assert.equal(methodManifest("BaseButton", "get_button_mask").returnType, "number");
assert.equal(methodManifest("BaseButton", "get_button_mask").returnTag, "int");
assert.equal(methodManifest("Label", "set_autowrap_trim_flags").path, "typed-fast-path");
assert.equal(methodManifest("Label", "set_autowrap_trim_flags").arguments[0].type, "number");
assert.equal(methodManifest("Label", "set_autowrap_trim_flags").arguments[0].tag, "int");
assert.equal(methodManifest("Label", "get_autowrap_trim_flags").path, "typed-fast-path");
assert.equal(methodManifest("Label", "get_autowrap_trim_flags").returnType, "number");
assert.equal(methodManifest("Label", "get_autowrap_trim_flags").returnTag, "int");
assert.equal(methodManifest("AnimationTree", "get_tree_root").returnType, "AnimationRootNode");
assert.equal(methodManifest("AnimationTree", "get_tree_root").returnTag, "class:AnimationRootNode");
assert.equal(methodManifest("Viewport", "get_world_3d").returnType, "World3D");
assert.equal(methodManifest("Viewport", "get_world_3d").returnTag, "class:World3D");
assertVariantSlowPathMethod("Texture2D", "_get_width");
for (const [className, methodName] of [
  ["AnimationMixer", "add_animation_library"],
  ["AnimationMixer", "get_animation_library"],
  ["Tween", "bind_node"],
  ["ColorPickerButton", "get_picker"],
  ["TextureButton", "set_texture_normal"],
  ["TextureButton", "get_texture_normal"],
  ["AnimationTree", "get_tree_root"],
  ["Viewport", "get_world_3d"],
  ["Node3D", "get_world_3d"],
  ["Node", "get_multiplayer"],
  ["SceneTree", "set_multiplayer"],
]) {
  assert.equal(
    methodManifest(className, methodName).path,
    "typed-fast-path",
    `${className}.${methodName} must use generated native direct object binding`,
  );
}
assert.match(generated, /target->set_process_mode\(/);
assert.match(generated, /target->set_process_callback\(/);
assert.match(generated, /target->get_process_callback\(\)/);
assert.match(generated, /target->get_texture_type\(\)/);
assert.match(generated, /Ref<AnimationLibrary> library_ref\(library\);/);
assert.match(generated, /Error ret = target->add_animation_library\(name,\s*library_ref\);/);
assert.match(generated, /Ref<AnimationLibrary> ret_ref = target->get_animation_library\(name\);/);
assert.match(generated, /Ref<Tween> ret_ref = target->bind_node\(node\);/);
assert.match(generated, /ColorPicker \*ret = target->get_picker\(\);/);
assert.match(generated, /Ref<Texture2D> texture_ref\(texture\);/);
assert.match(generated, /target->set_texture_normal\(texture_ref\);/);
assert.match(generated, /Ref<Texture2D> ret_ref = target->get_texture_normal\(\);/);
assert.match(generated, /Ref<AnimationRootNode> ret_ref = target->get_tree_root\(\);/);
assert.match(generated, /Ref<World3D> ret_ref = target->get_world_3d\(\);/);
assert.match(generated, /Ref<MultiplayerAPI> ret_ref = target->get_multiplayer\(\);/);
assert.match(generated, /Ref<MultiplayerAPI> multiplayer_ref\(multiplayer\);/);
assert.match(generated, /target->set_multiplayer\(multiplayer_ref,\s*rootPath\);/);
assert.match(
  generated,
  /jsb_typed_call_AnimationMixer_get_animation_library[\s\S]*?typed_ret_class_id\s*=\s*typed_ret\s*==\s*nullptr\s*\?\s*JSB_CLASS_ANIMATIONLIBRARY\s*:\s*godottsx_typed_class_id_for_object\(typed_ret\)[\s\S]*?encode_object_pointer\(typed_ret_class_id,\s*typed_ret\)[\s\S]*?object_lifetime_guard/,
);
assert.match(
  generated,
  /jsb_typed_call_TextureButton_get_texture_normal[\s\S]*?typed_ret_class_id\s*=\s*typed_ret\s*==\s*nullptr\s*\?\s*JSB_CLASS_TEXTURE2D\s*:\s*godottsx_typed_class_id_for_object\(typed_ret\)[\s\S]*?encode_object_pointer\(typed_ret_class_id,\s*typed_ret\)[\s\S]*?object_lifetime_guard/,
);
assert.doesNotMatch(
  generated,
  /typed_return\.typed\s*=.*store\.bind_(?:object|ref_counted_object)/,
  "generated method/property object returns must not allocate transport handles before backend materialization",
);
assert.doesNotMatch(generated, /jsb_typed_call_AnimationMixer_add_animation_library[\s\S]*?target->callv\(StringName\("add_animation_library"\)/);
assert.doesNotMatch(generated, /jsb_typed_call_TextureButton_get_texture_normal[\s\S]*?target->callv\(StringName\("get_texture_normal"\)/);
assert.match(generated, /BitField<MouseButtonMask> mask\(mask_raw\);/);
assert.match(generated, /BitField<MouseButtonMask> ret = target->get_button_mask\(\);/);
assert.match(generated, /BitField<TextServer::LineBreakFlag> autowrapTrimFlags\(autowrapTrimFlags_raw\);/);
assert.match(generated, /BitField<TextServer::LineBreakFlag> ret = target->get_autowrap_trim_flags\(\);/);
assert.match(generated, /BitField<MouseButtonMask> arg0_value\(arg0_value_raw\);/);
assert.match(generated, /BitField<TextServer::LineBreakFlag> arg0_value\(arg0_value_raw\);/);
assert.doesNotMatch(
  generated,
  /BitField<[^>\n]+>\s+\w+;\s*\n\s*int64_t\s+\w+_raw;/,
  "BitField<T> has no default constructor; generated code must decode raw int first and initialize BitField<T> directly"
);
assert.match(generated, /static_cast<int64_t>\(ret\)/);
assert.match(generated, /target->is_action_pressed\(/);
assert.doesNotMatch(generated, /target->_get_width\(/);
assert.doesNotMatch(generated, /auto \*ret = target->get_tree_root\(/);
assert.doesNotMatch(generated, /auto \*ret = target->get_world_3d\(/);
assert.doesNotMatch(
  generated,
  /\b(?:String|StringName|NodePath|int64_t|double|bool|Vector2|Vector3|Color)\s+(?:char|bool|class|default|delete|float|int|switch)\b/,
  "generated C++ locals must not use reserved C++ keywords or primitive type names as identifiers"
);
assert.match(typedTs, /setProcessCallback\(mode: number\): void/);
assert.match(typedTs, /getProcessCallback\(\): number/);
assert.match(typedTs, /setTextureType2\(value: number\): void/);
assert.match(typedTs, /getTextureType2\(\): number/);
assert.match(typedTs, /setButtonMask2\(mask: number\): void/);
assert.match(typedTs, /getButtonMask2\(\): number/);
assert.match(typedTs, /setAutowrapTrimFlags2\(autowrapTrimFlags: number\): void/);
assert.match(typedTs, /getAutowrapTrimFlags2\(\): number/);
assert.doesNotMatch(typedTs, /getProcessCallback\(\): GodotVariant/);
assert.doesNotMatch(typedTs, /getTextureType2\(\): GodotVariant/);
assert.doesNotMatch(typedTs, /getButtonMask2\(\): GodotVariant/);
assert.doesNotMatch(typedTs, /getAutowrapTrimFlags2\(\): GodotVariant/);

console.log("Godot typed bindings full registry regression passed.");
