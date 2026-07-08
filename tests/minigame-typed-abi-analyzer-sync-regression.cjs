#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

const fastPath = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const typedAbi = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fullAbi = readJson("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json");

const analyzerTypedMembers = new Set((fastPath.typedFastPathMembers || []).map((item) => item.member));
const analyzerGenericMembers = new Set((fastPath.genericVariantMembers || []).map((item) => item.member));
const typedAbiMembers = new Set(typedAbi.typedFastPathMembers || []);
const typedAbiSlowMembers = new Set(typedAbi.variantSlowPathMembers || []);

assert.ok(analyzerTypedMembers.size > 10000, "analyzer typed fast path coverage must be broad");
assert.ok(analyzerGenericMembers.size > 1000, "analyzer generic variant boundary must be explicit");
assert.equal(typedAbi.failClosed, true, "typed ABI manifest must be fail-closed");
assert.equal(fullAbi.generatedFromFullApiRegistry, true, "full ABI manifest must come from Full API Registry");

for (const member of [
  "AnimationTree.set_process_callback",
  "GraphEdit.set_panning_scheme",
  "Input.is_action_pressed",
  "Input.get_vector",
  "CanvasLayer.get_canvas",
  "RayCast3D.add_exception_rid",
]) {
  assert.ok(analyzerTypedMembers.has(member), `analyzer must classify ${member} as typed fast path`);
  assert.ok(typedAbiMembers.has(member), `mini-game typed ABI must classify ${member} as typed fast path`);
  assert.ok(!typedAbiSlowMembers.has(member), `mini-game typed ABI must not classify ${member} as variant slow path`);
}

const missingTypedMembers = Array.from(analyzerTypedMembers).filter((member) => !typedAbiMembers.has(member));
const extraTypedMembers = Array.from(typedAbiMembers).filter((member) => !analyzerTypedMembers.has(member));
assert.deepEqual(missingTypedMembers, [], `mini-game typed ABI is missing analyzer typed members: ${missingTypedMembers.slice(0, 20).join(", ")}`);
assert.deepEqual(extraTypedMembers, [], `mini-game typed ABI has typed members outside analyzer typed set: ${extraTypedMembers.slice(0, 20).join(", ")}`);

assert.equal(fullAbi.typedAbi.memberCount, analyzerTypedMembers.size);
assert.equal(fullAbi.genericVariantAbi.memberCount, analyzerGenericMembers.size);

console.log("Mini-game typed ABI analyzer sync regression passed.");
