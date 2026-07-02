#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const profilePath = path.join(root, "tools/godot-full-api-registry/full-api.profile.json");
const outputDir = path.join(root, ".generated/godot-typed-fast-path");
const outputPath = path.join(outputDir, "godot-typed-fast-path-report.json");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));

const typedTypes = new Set([
  "void",
  "Nil",
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Color",
  "Quaternion",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Object",
  "Node",
  "Resource",
]);
const godotClasses = new Set(registry.classes.map((cls) => cls.name));
const hotMembers = new Set((profile.fastPathProfile && profile.fastPathProfile.hotMembers) || []);

function isTypedType(type) {
  if (!type) return true;
  if (typedTypes.has(type)) return true;
  if (godotClasses.has(type)) return true;
  if (/^typedarray::/i.test(type)) return false;
  if (/^(Array|Dictionary|Variant|Callable|Signal|RID|Packed)/.test(type)) return false;
  return false;
}

function memberSignatureTypes(method) {
  return [method.returnType, ...method.arguments.map((arg) => arg.type)];
}

function genericReason(prefix, types) {
  const missing = types.filter((type) => !isTypedType(type));
  return `${prefix}:${missing.join(",") || "unknown"}`;
}

const typedFastPathMembers = [];
const genericVariantMembers = [];
const ptrcallCandidates = [];
const unsupportedMembers = [];

for (const cls of registry.classes) {
  for (const method of cls.methods) {
    const member = `${cls.name}.${method.name}`;
    const types = memberSignatureTypes(method);
    const allTyped = types.every(isTypedType);
    if (allTyped && !method.isVararg) {
      typedFastPathMembers.push({ member, kind: "method", reason: "all-argument-and-return-types-are-static" });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "method", reason: "profile-hot-member" });
    } else {
      const reason = method.isVararg ? "requires-generic-variant-types:vararg" : genericReason("requires-generic-variant-types", types);
      genericVariantMembers.push({ member, kind: "method", reason });
    }
  }

  for (const property of cls.properties) {
    const member = `${cls.name}.${property.name}`;
    if (isTypedType(property.type)) {
      typedFastPathMembers.push({ member, kind: "property", reason: "property-type-is-static" });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "property", reason: "profile-hot-member" });
    } else {
      genericVariantMembers.push({ member, kind: "property", reason: `requires-generic-variant-type:${property.type}` });
    }
  }

  for (const signal of cls.signals) {
    const member = `${cls.name}.${signal.name}`;
    const argumentTypes = signal.arguments.map((arg) => arg.type);
    if (argumentTypes.every(isTypedType)) {
      typedFastPathMembers.push({ member, kind: "signal", reason: "signal-argument-types-are-static" });
    } else {
      genericVariantMembers.push({ member, kind: "signal", reason: genericReason("signal-requires-generic-variant-arguments", argumentTypes) });
    }
  }
}

const report = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  totalMembers: typedFastPathMembers.length + genericVariantMembers.length + unsupportedMembers.length,
  typedFastPathMembers,
  genericVariantMembers,
  ptrcallCandidates,
  unsupportedMembers,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Typed fast path report generated: ${path.relative(root, outputPath)}`);
