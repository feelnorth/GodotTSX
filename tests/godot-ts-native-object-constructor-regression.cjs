#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const context = read("js-core/godot-runtime-context.ts");
assert.match(context, /setGodotRuntimeBridge/);
assert.match(context, /getGodotRuntimeBridge/);
assert.match(context, /clearGodotRuntimeBridge/);

const api = read("js-core/godot-typed-api.ts");
assert.match(api, /constructObject\s*\(/);
assert.match(api, /freeObject\s*\(/);
assert.match(api, /queueFreeObject\s*\(/);
assert.match(api, /NativeTypedBindingBridge/);

const generated = read("js-core/generated/godot.typed.generated.ts");
assert.match(generated, /getGodotRuntimeBridge/);
assert.match(generated, /constructor\s*\(\s*objectHandle\?:/);
assert.doesNotMatch(generated, /constructor\s*\(\s*bridge:\s*NativeTypedBindingBridge/);
assert.match(generated, /const bridge = getGodotRuntimeBridge\(\);[\s\S]*bridge\.constructObject/);
assert.match(generated, /export class Node3D/);
assert.match(generated, /export class RigidBody3D/);

const declaration = read("js-core/generated/godot.typed.generated.d.ts");
assert.match(declaration, /declare class Node3D/);
assert.match(declaration, /constructor\s*\(\s*\)/);
assert.match(declaration, /declare class RigidBody3D/);

console.log("Godot TS native object constructor regression passed.");
