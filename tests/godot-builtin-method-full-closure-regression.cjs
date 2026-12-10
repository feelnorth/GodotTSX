#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registry = JSON.parse(fs.readFileSync(
  path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json"),
  "utf8",
));
const nativeHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/generated/godot_builtin_method_bindings.h"),
  "utf8",
);
const nativeSource = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/generated/godot_builtin_method_bindings.cpp"),
  "utf8",
);
const generatedTs = fs.readFileSync(
  path.join(root, "js-core/generated/godot.full.generated.ts"),
  "utf8",
);
const generatedDts = fs.readFileSync(
  path.join(root, "js-core/generated/godot.full.generated.d.ts"),
  "utf8",
);
const generatedPublicBarrel = fs.readFileSync(
  path.join(root, "js-core/generated/godot.full.public.ts"),
  "utf8",
);
const sdkIndex = fs.readFileSync(path.join(root, "js-core/index.ts"), "utf8");
const typedApiSource = fs.readFileSync(path.join(root, "js-core/godot-typed-api.ts"), "utf8");
const v8TypedBindings = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const v8ArenaHeader = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),
  "utf8",
);
const v8NativeVariantWrapper = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp"),
  "utf8",
);

const registryMethods = (registry.builtinClasses || []).flatMap((builtinClass) =>
  (builtinClass.methods || []).map((method) => ({
    className: builtinClass.name,
    methodName: method.name,
    isStatic: method.isStatic === true,
    isVararg: method.isVararg === true,
  })),
);

assert.equal(registryMethods.length, 998, "Godot 4.6.2 builtin registry method count changed");
assert.equal(registryMethods.filter((method) => method.isStatic).length, 33);
assert.equal(registryMethods.filter((method) => method.isVararg).length, 6);

assert.match(nativeHeader, /bool is_static;/);
assert.match(nativeHeader, /bool is_vararg;/);
assert.match(nativeHeader, /int minimum_argument_count;/);

const generatedEntries = [...nativeSource.matchAll(/\{\s*\d+u,\s*\d+u,\s*"([^"]+)",\s*"([^"]+)"/g)]
  .map((match) => `${match[1]}.${match[2]}`);
const expectedEntries = registryMethods.map((method) => `${method.className}.${method.methodName}`);
const generatedSet = new Set(generatedEntries);
const missing = expectedEntries.filter((entry) => !generatedSet.has(entry));

assert.equal(generatedEntries.length, 998, "native builtin table must contain every registry method");
assert.equal(generatedSet.size, 998, "native builtin table must not contain duplicate class/method entries");
assert.deepEqual(missing, [], `native builtin table is missing: ${missing.join(", ")}`);

const generatedFacadeKeys = [...generatedTs.matchAll(/@generated-builtin-facade ([^\r\n]+)/g)]
  .map((match) => match[1]);
assert.equal(generatedFacadeKeys.length, 998, "generated runtime must dispatch every builtin method exactly once");
assert.equal(new Set(generatedFacadeKeys).size, 998, "generated runtime must not duplicate builtin method facades");
assert.deepEqual(
  expectedEntries.filter((entry) => !generatedFacadeKeys.includes(entry)),
  [],
  "generated runtime is missing builtin method facades",
);

const nativeFacadeReuseKeys = [...generatedTs.matchAll(/@generated-native-builtin-facade-reuse ([^\r\n]+)/g)]
  .map((match) => match[1]);
assert.equal(nativeFacadeReuseKeys.length, 51, "native container helpers must have an explicit generated facade reuse contract");
assert.equal(new Set(nativeFacadeReuseKeys).size, 51, "native container helper reuse keys must be unique");
for (const key of [
  "Array.get", "Array.set", "Array.clear", "Array.erase", "Array.duplicate",
  "Dictionary.get", "Dictionary.set", "Dictionary.has", "Dictionary.clear",
  "Dictionary.erase", "Dictionary.duplicate", "PackedByteArray.get",
  "PackedVector4Array.duplicate",
]) {
  assert.ok(nativeFacadeReuseKeys.includes(key), `native facade reuse is missing ${key}`);
}
assert.match(generatedTs, /function installGodotBuiltinMethodFacade\(/);
assert.match(generatedTs, /globalThis\.Object\.getOwnPropertyDescriptor\(target, publicName\)/);
assert.match(generatedTs, /globalThis\.Object\.defineProperty\(target, publicName/);
assert.match(generatedTs, /JSB_BUILTIN_FACADE_COLLISION/);
assert.doesNotMatch(
  generatedTs,
  /GodotArray\.prototype as unknown\) as Record<string, unknown>/,
  "generated facades must not overwrite immutable native Array helpers with direct assignment",
);

const publicBarrelNames = [...generatedPublicBarrel.matchAll(/^\s{2}([A-Za-z_$][A-Za-z0-9_$]*),$/gm)]
  .map((match) => match[1]);
assert.equal(publicBarrelNames.length, 897, "default SDK must re-export every non-class full API value");
assert.equal(new Set(publicBarrelNames).size, 897, "full API public barrel must not contain duplicate exports");
for (const name of [
  "GodotString",
  "GodotStringName",
  "GodotUtilityFunctions",
  "GODOT_FULL_BUILTIN_CLASS_METADATA",
  "GodotGlobalError",
  "NodeProcessMode",
]) {
  assert.ok(publicBarrelNames.includes(name), `default SDK public barrel is missing ${name}`);
}
assert.match(sdkIndex, /export \* from "\.\/generated\/godot\.full\.public\.js"/);
assert.match(typedApiSource, /__godottsxNativeValuePrototypesV1/);
assert.match(typedApiSource, /Object\.freeze\(nativeValuePrototypes\)/);
assert.match(v8ArenaHeader, /enum class V8NativeValuePrototype/);
assert.match(v8ArenaHeader, /native_value_prototypes\[size_t\(V8NativeValuePrototype::COUNT\)\]/);
assert.match(v8TypedBindings, /JSB_NATIVE_VALUE_PROTOTYPE_UNAVAILABLE/);
assert.match(v8TypedBindings, /native_value_prototype\(isolate, context, prototype_slot, type\)/);
assert.doesNotMatch(v8TypedBindings, /standard_v8_object_prototype/);
assert.match(v8NativeVariantWrapper, /__godottsxNativeVariantPrototypeV2/);
assert.match(typedApiSource, /function isNativeVariantWrapper\(/);
assert.match(typedApiSource, /if \(isNativeVariantWrapper\(value\)\)/);
assert.match(typedApiSource, /if \(typeof value === "function"\) \{\s*return value;/);
assert.match(v8TypedBindings, /return make_v8_callable_value\([\s\S]*?Callable\(value\)/);
for (const [label, runtimePattern, declarationPattern] of [
  ["GodotString.num", /export class GodotString[\s\S]*?static num\(/, /export declare class GodotString[\s\S]*?static num\(/],
  ["Vector2.fromAngle", /installGodotBuiltinMethodFacade\([\s\S]*?Vector2,[\s\S]*?"fromAngle"/, /namespace Vector2[\s\S]*?function fromAngle\(/],
  ["Projection.createPerspective", /installGodotBuiltinMethodFacade\([\s\S]*?Projection,[\s\S]*?"createPerspective"/, /namespace Projection[\s\S]*?function createPerspective\(/],
  ["Color.fromHsv", /installGodotBuiltinMethodFacade\([\s\S]*?Color,[\s\S]*?"fromHsv"/, /namespace Color[\s\S]*?function fromHsv\(/],
  ["CallableVariant.create", /installGodotBuiltinMethodFacade\([\s\S]*?CallableVariant,[\s\S]*?"create"/, /namespace CallableVariant[\s\S]*?function create\(/],
  ["CallableVariant.prototype", /CallableVariant\.prototype/, /interface CallableVariant/],
  ["SignalVariant.prototype", /SignalVariant\.prototype/, /interface SignalVariant/],
  ["builtin varargs", /\.\.\.varargs: GodotVariant\[\]/, /\.\.\.varargs: GodotVariant\[\]/],
]) {
  assert.match(generatedTs, runtimePattern, `generated TypeScript facade is missing ${label}`);
  assert.match(generatedDts, declarationPattern, `generated declaration facade is missing ${label}`);
}

assert.doesNotMatch(
  generatedTs,
  /if \(method\.isStatic \|\| method\.isVararg\)/,
  "generated output must not preserve the old static/vararg skip",
);

console.log("Godot builtin 998/998 full closure regression passed.");
