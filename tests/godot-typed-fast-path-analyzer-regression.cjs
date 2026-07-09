#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
assert.ok(fs.existsSync(reportPath), "typed fast path report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedFromFullApiRegistry, true);
assert.ok(report.totalMembers > 1000);
assert.ok(report.typedFastPathMembers.length > 100);
assert.ok(report.genericVariantMembers.length > 0);
assert.ok(Array.isArray(report.ptrcallCandidates));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "RigidBody3D.apply_central_impulse"));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "RigidBody3D.linear_velocity"));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "CharacterBody3D.velocity"));
assert.ok(Array.isArray(report.utilityFastPathFunctions));
assert.ok(Array.isArray(report.utilityGenericVariantFunctions));
assert.ok(Array.isArray(report.utilityPtrcallCandidates));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sin" && item.reason === "utility-signature-is-static"));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sqrt"));
assert.ok(report.utilityPtrcallCandidates.some((item) => item.function === "sin"));
for (const utilityName of ["floor", "ceil", "round", "abs", "sign", "snapped", "lerp", "wrap", "clamp"]) {
  assert.ok(
    report.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-variant-math"),
    `${utilityName} must use the native Variant math utility fast path`,
  );
  assert.ok(
    report.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-variant-math"),
    `${utilityName} must be emitted as a native utility thunk`,
  );
  assert.ok(
    !report.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain on the generic utility path`,
  );
}
for (const utilityName of ["typeof", "type_convert", "var_to_str", "str_to_var", "hash"]) {
  assert.ok(
    report.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-variant-query"),
    `${utilityName} must use the native Variant query/conversion utility fast path`,
  );
  assert.ok(
    report.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-variant-query"),
    `${utilityName} must be emitted as a native utility thunk`,
  );
  assert.ok(
    !report.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain on the generic utility path`,
  );
}
for (const utilityName of ["rand_from_seed", "var_to_bytes", "bytes_to_var", "var_to_bytes_with_objects", "bytes_to_var_with_objects", "rid_from_int64"]) {
  assert.ok(
    report.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-packed-or-rid"),
    `${utilityName} must use the native Packed/RID utility fast path`,
  );
  assert.ok(
    report.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-packed-or-rid"),
    `${utilityName} must be emitted as a native utility thunk`,
  );
  assert.ok(
    !report.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain on the generic utility path`,
  );
}
for (const utilityName of ["weakref", "instance_from_id", "is_instance_valid", "is_same"]) {
  assert.ok(
    report.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-object-lifecycle"),
    `${utilityName} must use the native object utility fast path`,
  );
  assert.ok(
    report.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-object-lifecycle"),
    `${utilityName} must be emitted as an object-aware native utility thunk`,
  );
  assert.ok(
    !report.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain on the generic utility path`,
  );
}
for (const utilityName of ["max", "min", "str", "print", "print_rich", "printerr", "printt", "prints", "printraw", "print_verbose", "push_error", "push_warning"]) {
  assert.ok(
    report.utilityFastPathFunctions.some((item) => item.function === utilityName && item.reason === "utility-signature-is-vararg"),
    `${utilityName} must use the native vararg utility fast path`,
  );
  assert.ok(
    report.utilityPtrcallCandidates.some((item) => item.function === utilityName && item.reason === "utility-signature-is-vararg"),
    `${utilityName} must be emitted as a native vararg utility thunk`,
  );
  assert.ok(
    !report.utilityGenericVariantFunctions.some((item) => item.function === utilityName),
    `${utilityName} must not remain on the generic utility path`,
  );
}
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);

const directMembers = new Set(report.nativeDirectCallMembers.map((item) => item.member));
assert.ok(directMembers.has("Node.set_process_mode"), "enum argument methods must be eligible for native direct call coverage");
assert.ok(directMembers.has("Node.add_child"), "Node.add_child must be eligible once enum arguments are decoded as typed integers");
assert.ok(
  directMembers.has("AnimationTree.get_process_callback"),
  "enum return methods must be eligible for native direct call coverage"
);
assert.ok(
  directMembers.has("VisualShaderNodeTexture.get_texture_type"),
  "enum return accessors must be eligible for native direct call coverage"
);
assert.ok(directMembers.has("BaseButton.set_button_mask"), "bitfield argument methods must use typed integer ABI coverage");
assert.ok(directMembers.has("BaseButton.get_button_mask"), "bitfield return methods must use typed integer ABI coverage");
assert.ok(directMembers.has("Label.set_autowrap_trim_flags"), "class-scoped bitfield argument methods must use typed integer ABI coverage");
assert.ok(directMembers.has("Label.get_autowrap_trim_flags"), "class-scoped bitfield return methods must use typed integer ABI coverage");

const directProperties = new Set(report.nativeDirectPropertyMembers.map((item) => item.member));
assert.ok(directProperties.has("RigidBody3D.linear_velocity"), "RigidBody3D.linear_velocity must be eligible for Vector3 property ptrcall coverage");
assert.ok(directProperties.has("CharacterBody3D.velocity"), "CharacterBody3D.velocity must be eligible for Vector3 property ptrcall coverage");
assert.ok(
  directProperties.has("VisualShaderNodeTexture.texture_type"),
  "int properties with enum getter/setter accessors must be eligible for native direct property coverage"
);

const genericMembers = new Set(report.genericVariantMembers.map((item) => item.member));
const typedMembers = new Set(report.typedFastPathMembers.map((item) => item.member));
for (const member of [
  "Texture2D._get_width",
]) {
  assert.ok(genericMembers.has(member), `${member} must stay on generic variant path until native direct-call safety is proven`);
}
for (const member of [
  "AnimationMixer.add_animation_library",
  "AnimationMixer.get_animation_library",
  "Tween.bind_node",
  "ColorPickerButton.get_picker",
  "TextureButton.set_texture_normal",
  "TextureButton.get_texture_normal",
  "AnimationTree.get_tree_root",
  "Viewport.get_world_3d",
  "Node3D.get_world_3d",
  "Node.get_multiplayer",
  "SceneTree.set_multiplayer",
]) {
  assert.ok(
    typedMembers.has(member),
    `${member} must use typed direct object binding once Godot object handles are safety-proven`,
  );
  assert.ok(
    !genericMembers.has(member),
    `${member} must not remain on generic Variant slow path after object handle direct safety proof`,
  );
}
assert.ok(
  typedMembers.has("WeakRef.get_ref"),
  "WeakRef.get_ref must use generated typed binding because its Variant return carries object identity.",
);
assert.ok(
  !genericMembers.has("WeakRef.get_ref"),
  "WeakRef.get_ref must not use generic Variant slow path because object identity would be lost.",
);
assert.ok(
  !report.methodBindSignatureFamilyCandidates.some((item) => item.member === "WeakRef.get_ref"),
  "WeakRef.get_ref must not be emitted as a MethodBind signature-family candidate.",
);
assert.ok(
  !report.methodBindVariantCallCandidates.some((item) => item.member === "WeakRef.get_ref"),
  "WeakRef.get_ref must not be emitted as a MethodBind variant-call candidate.",
);
for (const member of [
  "AnimationTree.get_process_callback",
  "VisualShaderNodeTexture.get_texture_type",
  "VisualShaderNodeTexture.texture_type",
]) {
  assert.ok(typedMembers.has(member), `${member} must use generated typed binding enum-as-int fast path`);
  assert.ok(!genericMembers.has(member), `${member} must not remain on generic Variant slow path for enum values`);
}
for (const member of [
  "GraphEdit.get_connection_list",
  "Area2D.get_overlapping_bodies",
  "ButtonGroup.get_buttons",
  "Compositor.get_compositor_effects",
]) {
  assert.ok(typedMembers.has(member), `${member} must be typed after typedarray descriptor analysis`);
  assert.ok(!genericMembers.has(member), `${member} must not remain generic after typedarray descriptor analysis`);
}
assert.ok(
  !report.genericVariantMembers.some((item) => /requires-generic-variant-types:enum::/.test(item.reason)),
  "enum values must be normalized to typed integer ABI instead of generic Variant slow path"
);
assert.ok(
  !report.genericVariantMembers.some((item) => /requires-generic-variant-types:bitfield::/.test(item.reason)),
  "bitfield values must be normalized to typed integer ABI instead of generic Variant slow path"
);
assert.ok(
  !report.genericVariantMembers.some((item) => item.reason === "requires-generic-variant-types:typedarray-container"),
  "typedarray generic reasons must be element-specific"
);

console.log("Godot typed fast path analyzer regression passed.");
