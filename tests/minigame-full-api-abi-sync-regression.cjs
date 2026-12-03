#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const full = JSON.parse(fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json"), "utf8"));
const sharedSdk = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
const nativeIds = fs.readFileSync(path.join(root, "js-core/generated/godot.full.ids.ts"), "utf8");
const wechat = fs.readFileSync(path.join(root, "wechat-host/godot-typed-abi-adapter.js"), "utf8");
const douyin = fs.readFileSync(path.join(root, "douyin-host/godot-typed-abi-adapter.js"), "utf8");
const fastPath = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));
const analyzerTypedMembers = new Set((fastPath.typedFastPathMembers || []).map((item) => item.member));
const analyzerGenericMembers = new Set((fastPath.genericVariantMembers || []).map((item) => item.member));
const typedManifest = JSON.parse(fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"), "utf8"));
const typedManifestMembers = new Set(typedManifest.typedFastPathMembers || []);
const typedManifestSlowMembers = new Set(typedManifest.variantSlowPathMembers || []);

assert.equal(full.schemaVersion, 1);
assert.equal(full.generatedFromFullApiRegistry, true);
assert.ok(full.classes.Node3D);
assert.ok(full.classes.RigidBody3D);
assert.ok(full.classes.Button);
assert.ok(full.classes.ResourceLoader);
assert.ok(full.genericVariantAbi);
assert.ok(full.typedAbi);
for (const member of analyzerTypedMembers) {
  assert.ok(typedManifestMembers.has(member), `mini-game typed ABI must include analyzer typed member: ${member}`);
}
for (const member of analyzerGenericMembers) {
  assert.ok(typedManifestSlowMembers.has(member), `mini-game generic ABI must include analyzer generic member: ${member}`);
}
assert.ok(typedManifestMembers.size >= analyzerTypedMembers.size);
assert.ok(typedManifestSlowMembers.size >= analyzerGenericMembers.size);
assert.equal(full.typedAbi.memberCount, analyzerTypedMembers.size);
assert.equal(full.genericVariantAbi.memberCount, analyzerGenericMembers.size);
assert.match(sharedSdk, /godot-full-api-abi\.manifest\.json/);
assert.match(nativeIds, /GODOT_FULL_METHOD_IDS/);
assert.doesNotMatch(wechat + douyin + sharedSdk, /Basketball|shootBall|spawnBall|applyBasketball/);
assert.match(wechat, /godot-full-api-abi/);
assert.match(douyin, /godot-full-api-abi/);

console.log("Mini-game full API ABI sync regression passed.");
