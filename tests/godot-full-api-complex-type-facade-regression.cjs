#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const variantTypes = read("js-core/godot-variant-types.ts");

for (const token of ["PackedByteArray", "PackedInt64Array", "PackedStringArray"]) {
  assert.match(variantTypes, new RegExp(`export type ${token}\\b`));
}

for (const source of [ts, dts]) {
  assert.match(source, /import type \{[^}]*GodotArray/);
  assert.match(source, /import type \{[^}]*GodotDictionary/);
  assert.match(source, /import type \{[^}]*GodotCallableFunction/);
  assert.match(source, /import type \{[^}]*PackedVector3Array/);
  assert.match(source, /import type \{[^}]*PackedStringArray/);
  assert.match(source, /import type \{[^}]*CallableVariant/);
  assert.match(source, /import type \{[^}]*SignalVariant/);
  assert.match(source, /getAnimationLibraryList\(\): GodotArray<string>/);
  assert.match(source, /setConnections\(connections: GodotArray<GodotDictionary>\): void/);
  assert.match(source, /tweenCallback\(callback: CallableVariant \| GodotCallableFunction\): CallbackTweener/);
  assert.match(source, /getCurrentNavigationPath\(\): PackedVector3Array/);
  assert.match(source, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
}

assert.doesNotMatch(ts, /tweenCallback\(callback: GodotVariant\): GodotVariant/);
assert.doesNotMatch(ts, /getCurrentNavigationPath\(\): GodotVariant/);

console.log("Godot full API complex type facade regression passed.");
