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
const registry = readJson(".generated/godot-full-api-registry/godot-full-api-registry.json");
const typedAbi = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fullAbi = readJson("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json");

const analyzerTypedMembers = new Set((fastPath.typedFastPathMembers || []).map((item) => item.member));
const analyzerGenericMembers = new Set((fastPath.genericVariantMembers || []).map((item) => item.member));
const typedAbiMembers = new Set(typedAbi.typedFastPathMembers || []);
const typedAbiSlowMembers = new Set(typedAbi.variantSlowPathMembers || []);
const registryClassesByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
const registryInheritsByName = new Map((registry.classes || []).map((cls) => [cls.name, cls.inherits || null]));

function findDeclaringMemberKey(memberKey, bucketName) {
  const separator = memberKey.indexOf(".");
  if (separator <= 0) return memberKey;
  const memberName = memberKey.slice(separator + 1);
  const visited = new Set();
  let current = memberKey.slice(0, separator);
  while (current && !visited.has(current)) {
    visited.add(current);
    const cls = registryClassesByName.get(current);
    if (cls && (cls[bucketName] || []).some((member) => member.name === memberName)) {
      return `${current}.${memberName}`;
    }
    current = registryInheritsByName.get(current) || null;
  }
  return memberKey;
}

function declaringKeyForTypedMember(memberKey) {
  const [className, memberName] = memberKey.split(".");
  const cls = registryClassesByName.get(className);
  if (cls && (cls.methods || []).some((member) => member.name === memberName)) {
    return memberKey;
  }
  if (cls && (cls.properties || []).some((member) => member.name === memberName)) {
    return memberKey;
  }
  if (cls && (cls.signals || []).some((member) => member.name === memberName)) {
    return memberKey;
  }
  for (const bucketName of ["methods", "properties", "signals"]) {
    const declaringKey = findDeclaringMemberKey(memberKey, bucketName);
    if (declaringKey !== memberKey) return declaringKey;
  }
  return memberKey;
}

assert.ok(analyzerTypedMembers.size > 10000, "analyzer typed fast path coverage must be broad");
assert.ok(analyzerGenericMembers.size > 1000, "analyzer generic variant boundary must be explicit");
assert.equal(typedAbi.failClosed, true, "typed ABI manifest must be fail-closed");
assert.equal(fullAbi.generatedFromFullApiRegistry, true, "full ABI manifest must come from Full API Registry");
assert.ok(analyzerTypedMembers.has("BaseButton.pressed"), "analyzer must classify the declaring signal as typed");
assert.ok(typedAbiMembers.has("Button.pressed"), "mini-game typed ABI must classify inherited signal aliases as typed");
assert.ok(!typedAbiSlowMembers.has("Button.pressed"), "inherited typed signal aliases must not be slow path");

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
assert.deepEqual(missingTypedMembers, [], `mini-game typed ABI is missing analyzer typed members: ${missingTypedMembers.slice(0, 20).join(", ")}`);
const extraTypedMembers = Array.from(typedAbiMembers).filter((member) => !analyzerTypedMembers.has(member));
const invalidExtraTypedMembers = extraTypedMembers.filter((member) => !analyzerTypedMembers.has(declaringKeyForTypedMember(member)));
assert.deepEqual(
  invalidExtraTypedMembers,
  [],
  `mini-game typed ABI has typed members that do not map to analyzer typed declaring members: ${invalidExtraTypedMembers.slice(0, 20).join(", ")}`
);

assert.ok(
  typedAbiMembers.size > analyzerTypedMembers.size,
  "mini-game typed ABI must include inherited aliases expanded from analyzer declaring members"
);
assert.equal(fullAbi.typedAbi.memberCount, analyzerTypedMembers.size);
assert.equal(fullAbi.genericVariantAbi.memberCount, analyzerGenericMembers.size);

console.log("Mini-game typed ABI analyzer sync regression passed.");
