#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const typescript = require("typescript");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");
const dtsSourceFile = typescript.createSourceFile(
  "godot.full.generated.d.ts",
  dts,
  typescript.ScriptTarget.Latest,
  true,
  typescript.ScriptKind.TS,
);

for (const symbol of ["Node3D", "RigidBody3D", "AnimationPlayer", "AudioStreamPlayer", "ResourceLoader", "ProjectSettings"]) {
  assert.match(ts, new RegExp(`export class ${symbol}\\b|export class ${symbol} extends`));
  assert.match(dts, new RegExp(`declare class ${symbol}\\b|declare class ${symbol} extends`));
}

assertPublicConstructor("Node3D", { protected: false });
assertPublicConstructor("Node3DGizmo", { protected: true });
assert.doesNotMatch(dts, /\bTypedObjectHandle\b/);
assert.match(ts, /get position\(\)/);
assert.match(ts, /set position\(value/);
assert.match(ts, /connect[A-Z][A-Za-z0-9_]*\(/);
assert.match(ids, /GODOT_FULL_CLASS_IDS/);
assert.match(ids, /GODOT_FULL_METHOD_IDS/);
assert.match(ids, /GODOT_FULL_PROPERTY_IDS/);
assert.match(ids, /GODOT_FULL_SIGNAL_IDS/);
assert.match(ids, /GODOT_FULL_ENUM_IDS/);
assert.match(ids, /GODOT_FULL_CONSTANT_IDS/);
assert.match(ids, /GODOT_FULL_ENUM_BITFIELD_FLAGS/);
assert.match(ts, /export const NodeProcessMode/);
assert.match(dts, /export declare const NodeProcessMode/);

console.log("Godot full API TypeScript facade regression passed.");

function assertPublicConstructor(className, options) {
  const declaration = dtsSourceFile.statements.find((statement) =>
    typescript.isClassDeclaration(statement) && statement.name?.text === className
  );
  assert.ok(declaration, `missing public declaration for ${className}`);
  const constructors = declaration.members.filter(typescript.isConstructorDeclaration);
  assert.equal(constructors.length, 1, `${className} must expose exactly one constructor contract`);
  assert.equal(constructors[0].parameters.length, 0, `${className} constructor must not expose native handles`);
  const isProtected = constructors[0].modifiers?.some((modifier) => modifier.kind === typescript.SyntaxKind.ProtectedKeyword) === true;
  assert.equal(isProtected, options.protected, `${className} constructor accessibility mismatch`);
}
