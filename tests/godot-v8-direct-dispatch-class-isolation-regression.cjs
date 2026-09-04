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
const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const v8ArenaHeader = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const v8Arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");

const packedKinds = new Map([
  ["PackedByteArray", "BYTE"],
  ["PackedInt32Array", "INT32"],
  ["PackedInt64Array", "INT64"],
  ["PackedFloat32Array", "FLOAT32"],
  ["PackedFloat64Array", "FLOAT64"],
  ["PackedStringArray", "STRING"],
  ["PackedVector2Array", "VECTOR2"],
  ["PackedVector3Array", "VECTOR3"],
  ["PackedVector4Array", "VECTOR4"],
  ["PackedColorArray", "COLOR"],
]);
const classesByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
const classNameBySymbol = parseGeneratedClassSymbols(generatedCpp);
assert.ok(
  (generatedCpp.match(/visit_generated_godot_typed_methods_for_class\(JSB_CLASS_[A-Z0-9_]+, visitor, user_data\);/g) || []).length > 900,
  "full generated method visitor must delegate to every generated class partition",
);
assert.ok(
  (generatedCpp.match(/visit_generated_godot_typed_properties_for_class\(JSB_CLASS_[A-Z0-9_]+, visitor, user_data\);/g) || []).length > 900,
  "full generated property visitor must delegate to every generated class partition",
);
const methods = parseGeneratedMethods(generatedCpp, classNameBySymbol, classesByName, packedKinds);
const properties = parseGeneratedProperties(generatedCpp, classNameBySymbol, classesByName, packedKinds);

const methodCategories = crossClassConflictCategories(methods, classesByName, true);
const propertyCategories = crossClassConflictCategories(properties, classesByName, false);
for (const category of ["different-packed-kind", "same-packed-kind", "packed-and-variant"]) {
  assert.ok(methodCategories.get(category)?.length > 0, `real generated methods must contain ${category} cross-class pairs`);
  assert.ok(propertyCategories.get(category)?.length > 0, `real generated properties must contain ${category} cross-class pairs`);
}

assert.match(v8ArenaHeader, /struct V8DirectTypedMethodDispatchData\s*\{[\s\S]*?uint32_t class_id = 0;[\s\S]*?std::string js_name;/);
assert.match(v8ArenaHeader, /struct V8DirectTypedPropertyDispatchData\s*\{[\s\S]*?uint32_t class_id = 0;[\s\S]*?std::string js_name;/);
assert.match(v8, /get_v8_direct_method_dispatch_data\(uint32_t class_id, const char \*js_name\)/);
assert.match(v8Arena, /record->class_id == class_id && record->js_name == key/);
assert.match(v8, /get_v8_direct_method_dispatch_data\(context->class_id, info\.js_name\)/);
assert.match(v8, /get_v8_direct_property_dispatch_data\(context->class_id, info\.js_name\)/);
assert.match(
  v8,
  /dispatch_snapshot\.class_id != validated_receiver\.class_id[\s\S]*?Typed Godot direct method data is stale/,
  "direct methods must reject dispatch metadata from a different receiver class",
);
assert.match(
  v8,
  /dispatch_snapshot\.class_id != validated_receiver\.class_id[\s\S]*?Typed Godot direct property data is missing/,
  "direct properties must reject dispatch metadata from a different receiver class",
);
assert.ok(
  (v8.match(/generated_typed_class_inherits\(context->class_id, info\.declaring_class_id\)/g) || []).length >= 2,
  "method and property template visitors must both filter candidates to the receiver inheritance chain",
);

const syntheticClasses = new Map([
  ["SyntheticPacked", { name: "SyntheticPacked", inherits: null }],
  ["SyntheticVariant", { name: "SyntheticVariant", inherits: null }],
]);
const syntheticMethods = [
  { className: "SyntheticPacked", publicName: "setData", memberId: 1, required: 1, total: 1, kinds: ["BYTE"] },
  { className: "SyntheticVariant", publicName: "setData", memberId: 2, required: 1, total: 1, kinds: ["NONE"] },
];
const syntheticProperties = syntheticMethods.map((record) => ({ ...record, publicName: "data" }));
const syntheticUnscopedMethodPollutedPairCount = countMethodDispatchPollutionPairs(
  syntheticMethods, syntheticClasses, false,
);
const syntheticUnscopedPropertyPollutedNameCount = countPropertyDispatchPollutionNames(
  syntheticProperties, syntheticClasses, false,
);
assert.ok(
  syntheticUnscopedMethodPollutedPairCount > 0,
  "the pollution model must detect foreign method candidates in the known unscoped dispatch counterexample",
);
assert.ok(
  syntheticUnscopedPropertyPollutedNameCount > 0,
  "the pollution model must detect foreign property candidates in the known unscoped dispatch counterexample",
);
assert.equal(countMethodDispatchPollutionPairs(syntheticMethods, syntheticClasses, true), 0);
assert.equal(countPropertyDispatchPollutionNames(syntheticProperties, syntheticClasses, true), 0);

const legacyMethodPollutedPairCount = countMethodDispatchPollutionPairs(methods, classesByName, false);
const legacyPropertyPollutedNameCount = countPropertyDispatchPollutionNames(properties, classesByName, false);
assert.ok(legacyMethodPollutedPairCount > 0, "the real visitor surface must expose pollution under the old global method key");
assert.ok(legacyPropertyPollutedNameCount > 0, "the real visitor surface must expose pollution under the old global property key");
const methodPollutedPairCount = countMethodDispatchPollutionPairs(methods, classesByName, true);
const propertyPollutedNameCount = countPropertyDispatchPollutionNames(properties, classesByName, true);
assert.equal(methodPollutedPairCount, 0, "per-class method dispatch must contain no foreign candidate pairs");
assert.equal(propertyPollutedNameCount, 0, "per-class property dispatch must contain no foreign public names");

console.log(JSON.stringify({
  methodPotentialPairs: sumCategoryCounts(methodCategories),
  propertyPotentialPairs: sumCategoryCounts(propertyCategories),
  syntheticUnscopedMethodPollutedPairCount,
  syntheticUnscopedPropertyPollutedNameCount,
  legacyMethodPollutedPairCount,
  legacyPropertyPollutedNameCount,
  methodPollutedPairCount,
  propertyPollutedNameCount,
}));
console.log("Godot V8 direct dispatch class isolation regression passed.");

function parseGeneratedClassSymbols(source) {
  const result = new Map();
  const pattern = /visitor\(JsBradgeGeneratedTypedClassInfo\{"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(?:true|false),\s*(?:jsb_typed_direct_construct_[A-Za-z0-9_]+|nullptr)\}, user_data\);/g;
  for (const match of source.matchAll(pattern)) result.set(match[2], match[1]);
  assert.ok(result.size > 100, "generated class visitor must expose the real full class surface");
  return result;
}

function parseGeneratedMethods(source, classNames, apiClasses, kindByType) {
  const result = [];
  const pattern = /visitor\(JsBradgeGeneratedTypedMethodInfo\{"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+),\s*(\d+),\s*(\d+),[^\r\n]*?\}, user_data\);/g;
  for (const match of source.matchAll(pattern)) {
    const className = classNames.get(match[3]);
    const method = findMemberInClassChain(apiClasses, className, "methods", match[2]);
    assert.ok(method, `generated method visitor fact missing from registry: ${className}.${match[2]}`);
    result.push({
      className,
      publicName: match[1],
      godotName: match[2],
      memberId: Number(match[4]),
      required: Number(match[5]),
      total: Number(match[6]),
      kinds: (method.arguments || []).map((argument) => kindByType.get(argument.type) || "NONE"),
    });
  }
  assert.ok(result.length > 10000, "generated method visitor probe must cover the full registry");
  return result;
}

function parseGeneratedProperties(source, classNames, apiClasses, kindByType) {
  const result = [];
  const pattern = /visitor\(JsBradgeGeneratedTypedPropertyInfo\{"([^"]+)",\s*"([^"]+)",\s*(JSB_CLASS_[A-Z0-9_]+),\s*(\d+),[^\r\n]*?\}, user_data\);/g;
  for (const match of source.matchAll(pattern)) {
    const className = classNames.get(match[3]);
    const property = findMemberInClassChain(apiClasses, className, "properties", match[2]);
    assert.ok(property, `generated property visitor fact missing from registry: ${className}.${match[2]}`);
    if (!property.setter) continue;
    result.push({
      className,
      publicName: match[1],
      godotName: match[2],
      memberId: Number(match[4]),
      kinds: [kindByType.get(property.type) || "NONE"],
    });
  }
  assert.ok(result.length > 1000, "generated property visitor probe must cover writable full-registry properties");
  return result;
}

function crossClassConflictCategories(records, apiClasses, checkArity) {
  const categories = new Map([
    ["different-packed-kind", []],
    ["same-packed-kind", []],
    ["packed-and-variant", []],
  ]);
  const byName = groupBy(records, (record) => record.publicName);
  for (const candidates of byName.values()) {
    for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
        const left = candidates[leftIndex];
        const right = candidates[rightIndex];
        if (isAncestor(left.className, right.className, apiClasses) || isAncestor(right.className, left.className, apiClasses)) continue;
        if (checkArity && (left.required > right.total || right.required > left.total)) continue;
        const width = Math.min(left.kinds.length, right.kinds.length);
        for (let index = 0; index < width; index += 1) {
          const category = kindPairCategory(left.kinds[index], right.kinds[index]);
          if (category) categories.get(category).push({ left, right, index });
        }
      }
    }
  }
  return categories;
}

function countMethodDispatchPollutionPairs(records, apiClasses, isolateByReceiverClass) {
  const dispatchCandidates = buildDispatchCandidateIndex(records, apiClasses, isolateByReceiverClass);
  const unfilteredByName = groupBy(records, (record) => record.publicName);
  let count = 0;
  for (const receiver of apiClasses.keys()) {
    const visibleByName = groupBy(
      records.filter((record) => isAncestor(record.className, receiver, apiClasses)),
      (record) => record.publicName,
    );
    for (const [publicName, visibleCandidates] of visibleByName) {
      const installed = dispatchCandidates.get(dispatchKey(receiver, publicName, isolateByReceiverClass)) || new Set();
      const foreignCandidates = (unfilteredByName.get(publicName) || [])
        .filter((record) => !isAncestor(record.className, receiver, apiClasses));
      for (const visible of visibleCandidates) {
        for (const foreign of foreignCandidates) {
          if (visible.required > foreign.total || foreign.required > visible.total) continue;
          if (installed.has(candidateIdentity(foreign))) count += 1;
        }
      }
    }
  }
  return count;
}

function countPropertyDispatchPollutionNames(records, apiClasses, isolateByReceiverClass) {
  const dispatchCandidates = buildDispatchCandidateIndex(records, apiClasses, isolateByReceiverClass);
  const unfilteredByName = groupBy(records, (record) => record.publicName);
  const pollutedNames = new Set();
  for (const receiver of apiClasses.keys()) {
    const visibleNames = new Set(
      records
        .filter((record) => isAncestor(record.className, receiver, apiClasses))
        .map((record) => record.publicName),
    );
    for (const publicName of visibleNames) {
      const installed = dispatchCandidates.get(dispatchKey(receiver, publicName, isolateByReceiverClass)) || new Set();
      const leaked = (unfilteredByName.get(publicName) || []).some((record) =>
        !isAncestor(record.className, receiver, apiClasses) && installed.has(candidateIdentity(record)));
      if (leaked) {
        pollutedNames.add(`${receiver}:${publicName}`);
      }
    }
  }
  return pollutedNames.size;
}

function buildDispatchCandidateIndex(records, apiClasses, isolateByReceiverClass) {
  const result = new Map();
  for (const receiver of apiClasses.keys()) {
    for (const record of records) {
      if (record.className === "ResourceLoader" || !isAncestor(record.className, receiver, apiClasses)) continue;
      const key = dispatchKey(receiver, record.publicName, isolateByReceiverClass);
      if (!result.has(key)) result.set(key, new Set());
      result.get(key).add(candidateIdentity(record));
    }
  }
  return result;
}

function dispatchKey(receiver, publicName, isolateByReceiverClass) {
  return isolateByReceiverClass ? `${receiver}:${publicName}` : publicName;
}

function candidateIdentity(record) {
  return `${record.className}:${record.memberId}:${record.required ?? ""}:${record.total ?? ""}`;
}

function kindPairCategory(left, right) {
  const leftPacked = left !== "NONE";
  const rightPacked = right !== "NONE";
  if (leftPacked && rightPacked) return left === right ? "same-packed-kind" : "different-packed-kind";
  if (leftPacked !== rightPacked) return "packed-and-variant";
  return null;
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

function findMemberInClassChain(apiClasses, className, collectionName, memberName) {
  const visited = new Set();
  let current = className;
  while (current && !visited.has(current)) {
    visited.add(current);
    const cls = apiClasses.get(current);
    const member = (cls?.[collectionName] || []).find((item) => item.name === memberName);
    if (member) return member;
    current = cls?.inherits || null;
  }
  return undefined;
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

function sumCategoryCounts(categories) {
  return [...categories.values()].reduce((sum, values) => sum + values.length, 0);
}
