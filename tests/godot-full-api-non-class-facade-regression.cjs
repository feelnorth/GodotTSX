#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");

assert.match(ids, /GODOT_FULL_GLOBAL_ENUM_IDS/);
assert.match(ids, /GODOT_FULL_GLOBAL_CONSTANT_IDS/);
assert.match(ids, /GODOT_FULL_UTILITY_FUNCTION_IDS/);
assert.match(ids, /GODOT_FULL_BUILTIN_CLASS_IDS/);
assert.match(ts, /export const GodotGlobalSide/);
assert.match(dts, /export declare const GodotGlobalSide/);
assert.match(ts, /export class GodotUtilityFunctions/);
assert.match(ts, /static sin\(angleRad: number\): number/);
assert.match(ts, /callUtilityFunction\(GODOT_FULL_UTILITY_FUNCTION_IDS\["sin"\]/);
assert.match(ts, /export const GODOT_FULL_BUILTIN_CLASS_METADATA/);
assert.match(ts, /Vector3/);
assert.match(ts, /angle_to/);

(async () => {
  const typedApi = await import("../dist/js-core/godot-typed-api.js");
  const fullApi = await import("../dist/js-core/generated/godot.full.generated.js");
  const fullIds = await import("../dist/js-core/generated/godot.full.ids.js");

  const calls = [];
  const bridge = {
    constructObject() {
      throw new Error("non-class facade test must not construct an Object");
    },
    callSingletonTypedMethod() {},
    callStaticTypedMethod() {},
    callUtilityFunction(functionId, args) {
      calls.push({ functionId, args });
      return 0.5;
    },
    callBuiltinMethod() {},
    callStaticBuiltinMethod() {},
  };
  new typedApi.GodotTypedApi(bridge);

  assert.equal(
    fullApi.GODOT_FULL_BUILTIN_CLASS_METADATA.Vector3.id,
    fullIds.GODOT_FULL_BUILTIN_CLASS_IDS.Vector3,
  );
  assert.equal(fullApi.GodotUtilityFunctions.sin(1), 0.5);
  assert.deepEqual(calls.at(-1), {
    functionId: fullIds.GODOT_FULL_UTILITY_FUNCTION_IDS.sin,
    args: [1],
  });

  console.log("Godot full API non-class facade regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
