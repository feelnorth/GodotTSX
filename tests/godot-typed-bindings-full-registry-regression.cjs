#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json"), "utf8")
);
const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_binding_ids.h"), "utf8");
const typedTs = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"), "utf8")
);

assert.equal(report.generatedFromFullApiRegistry, true);
assert.equal(report.apiAvailabilitySource, "Full API Registry");
assert.equal(report.fastPathSource, "full-api.profile.json");
assert.ok(report.generatedClasses >= 700, `expected full registry class coverage, got ${report.generatedClasses}`);
assert.ok(report.typedFastPathMembers > 100, `expected typed fast path members, got ${report.typedFastPathMembers}`);
assert.ok(report.variantSlowPathMembers > 0, "expected variant slow path members");
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);
assert.match(generated, /register_generated_godot_typed_bindings/);
assert.doesNotMatch(generated, /papi\.object|Basketball|commercial-typed-api\.exposure/);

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
  const marker = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generated.indexOf(marker);
  assert.notEqual(start, -1, `missing generated function ${functionName}`);
  const next = generated.indexOf("\nJsBradgeTypedCallResult ", start + marker.length);
  return generated.slice(start, next === -1 ? generated.length : next);
}

function assertIndexedPropertyUsesVariantFallback(className, propertyName, getterAccessor, setterAccessor) {
  const propertyLiteral = JSON.stringify(propertyName);
  const getterBlock = generatedFunctionBlock(`jsb_typed_get_${className}_${propertyName}`);
  const setterBlock = generatedFunctionBlock(`jsb_typed_set_${className}_${propertyName}`);
  assert.match(
    getterBlock,
    new RegExp(`target->get\\(StringName\\(${propertyLiteral}\\)\\)`),
    `${className}.${propertyName} indexed getter must use Godot property fallback instead of a no-index C++ accessor`
  );
  assert.match(
    setterBlock,
    new RegExp(`target->set\\(StringName\\(${propertyLiteral}\\), JsBradgeTypedValueCodec::to_variant\\(args\\[0\\]\\)\\)`),
    `${className}.${propertyName} indexed setter must use Godot property fallback instead of a no-index C++ accessor`
  );
  assert.doesNotMatch(getterBlock, new RegExp(`target->${getterAccessor}\\(\\)`));
  assert.doesNotMatch(setterBlock, new RegExp(`target->${setterAccessor}\\([^,)]*\\)`));
}

assertIndexedPropertyUsesVariantFallback("Control", "offset_left", "get_offset", "set_offset");
assertIndexedPropertyUsesVariantFallback("TextureProgressBar", "stretch_margin_left", "get_stretch_margin", "set_stretch_margin");
assertIndexedPropertyUsesVariantFallback("NinePatchRect", "patch_margin_left", "get_patch_margin", "set_patch_margin");
assertIndexedPropertyUsesVariantFallback("Camera2D", "limit_left", "get_limit", "set_limit");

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

assert.equal(methodManifest("Texture2D", "_get_width").returnType, "number");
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
assert.equal(propertyManifest("VisualShaderNodeTexture", "texture_type").type, "number");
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
assert.match(generated, /store\.bind_ref_counted_object\(ret_ref,\s*JSB_CLASS_ANIMATIONLIBRARY\)/);
assert.match(generated, /store\.bind_ref_counted_object\(ret_ref,\s*JSB_CLASS_TEXTURE2D\)/);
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
