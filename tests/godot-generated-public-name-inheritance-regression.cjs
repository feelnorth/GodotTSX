#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
const registry = JSON.parse(read(".generated/godot-full-api-registry/godot-full-api-registry.json"));
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");
const classesByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
const classNames = parseGeneratedClassSymbols(generatedCpp);
const members = parseGeneratedMembers(generatedCpp, classNames);
const collisions = visibleSemanticCollisions(members, classesByName);
assert.equal(
  collisions.length,
  0,
  `generated inheritance surface contains ${collisions.length} public-name semantic collisions; first=${JSON.stringify(collisions[0])}`,
);

const baseSetter = members.find((member) =>
  member.kind === "method" &&
  member.className === "MultiplayerAPI" &&
  member.godotName === "set_multiplayer_peer"
);
const extensionSetter = members.find((member) =>
  member.kind === "method" &&
  member.className === "MultiplayerAPIExtension" &&
  member.godotName === "_set_multiplayer_peer"
);
assert.ok(baseSetter && extensionSetter, "real generated surface must include the MultiplayerAPI inheritance collision fixture");
assert.notEqual(
  baseSetter.publicName,
  extensionSetter.publicName,
  "MultiplayerAPIExtension child virtual setter must not reuse the base setter's final public name",
);

assert.match(generator, /function buildClassTsMemberNamePlan\(/);
assert.match(generator, /const memberNamePlan = buildClassTsMemberNamePlan\(classes, inheritsByClassName\)/);
assert.doesNotMatch(generator, /function collectInheritedTsMemberNames\(/, "name planning must not reconstruct ancestor names from raw members");
assert.ok(
  (generator.match(/memberNamePlan\.get\(cls\.name\)/g) || []).length >= 5,
  "TS, declarations, and all native visitors must consume the shared root-to-leaf name plan",
);

console.log(JSON.stringify({ collisionCount: collisions.length, visibleMemberCount: members.length }));
console.log("Godot generated public-name inheritance regression passed.");

function parseGeneratedClassSymbols(source) {
  const result = new Map();
  const pattern = /visitor\(GodotTSXGeneratedTypedClassInfo\{"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(?:true|false),\s*(?:[A-Za-z0-9_]+|nullptr)\}, user_data\);/g;
  for (const match of source.matchAll(pattern)) result.set(match[2], match[1]);
  assert.ok(result.size > 100, "generated class visitor must expose the real full class surface");
  return result;
}

function parseGeneratedMembers(source, classNameBySymbol) {
  const result = [];
  const methodPattern = /visitor\(GodotTSXGeneratedTypedMethodInfo\{"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+),\s*\d+,\s*\d+,\s*GodotTSXTypedDisposalMode::[A-Z_]+\}, user_data\);/g;
  for (const match of source.matchAll(methodPattern)) {
    result.push(member("method", match[1], match[2], classNameBySymbol.get(match[3]), Number(match[4])));
  }
  const propertyPattern = /visitor\(GodotTSXGeneratedTypedPropertyInfo\{"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+)\}, user_data\);/g;
  for (const match of source.matchAll(propertyPattern)) {
    const className = classNameBySymbol.get(match[3]);
    const propertyId = Number(match[4]);
    result.push(member("property", match[1], match[2], className, propertyId));
  }
  const signalPattern = /visitor\(GodotTSXGeneratedTypedSignalInfo\{"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+),\s*\d+\}, user_data\);/g;
  for (const match of source.matchAll(signalPattern)) {
    const className = classNameBySymbol.get(match[4]);
    const signalId = Number(match[5]);
    result.push(member("signal-connect", match[1], match[3], className, signalId));
    result.push(member("signal-query", match[2], match[3], className, signalId));
  }
  assert.ok(result.length > 19000, "public-name probe must cover the complete generated method/property/signal visitor surface");
  return result;
}

function visibleSemanticCollisions(allMembers, apiClasses) {
  const result = [];
  for (const receiverClass of apiClasses.keys()) {
    const visible = allMembers.filter((item) => isAncestor(item.className, receiverClass, apiClasses));
    const byPublicName = groupBy(visible, (item) => item.publicName);
    for (const [publicName, candidates] of byPublicName) {
      const semantics = new Set(candidates.map((item) => `${item.kind}:${item.godotName}`));
      if (semantics.size <= 1) continue;
      result.push({
        receiverClass,
        publicName,
        semantics: [...semantics].sort(),
        declarations: candidates.map((item) => `${item.className}:${item.memberId}`).sort(),
      });
    }
  }
  return result;
}

function member(kind, publicName, godotName, className, memberId) {
  assert.ok(className, `generated ${kind} ${godotName} has no class visitor fact`);
  return { kind, publicName, godotName, className, memberId };
}

function isAncestor(ancestor, descendant, apiClasses) {
  const visited = new Set();
  let current = descendant;
  while (current && !visited.has(current)) {
    if (current === ancestor) return true;
    visited.add(current);
    current = apiClasses.get(current)?.inherits || null;
  }
  return false;
}

function groupBy(values, keyOf) {
  const result = new Map();
  for (const value of values) {
    const key = keyOf(value);
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(value);
  }
  return result;
}
