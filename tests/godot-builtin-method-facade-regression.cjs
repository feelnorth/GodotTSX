#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");
const typedApiSource = read("js-core/godot-typed-api.ts");
const nativeRuntimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");

assert.match(ids, /GODOT_FULL_BUILTIN_METHOD_IDS/);
assert.match(ts, /installGodotBuiltinMethodFacades\(\)/);
assert.match(ts, /Vector3\.prototype/);
assert.match(ts, /normalized/);
assert.match(ts, /dot/);
assert.doesNotMatch(ts, /"methodName"|"returnType"|"argumentTypes"/);
assert.match(dts, /interface Vector3/);
assert.match(dts, /normalized\(\): Vector3/);
assert.match(dts, /dot\(with_: Vector3\): number/);
assert.match(typedApiSource, /callBuiltinMethod/);
assert.match(nativeRuntimeSource, /typed\.builtin\.call/);
assert.match(nativeRuntimeSource, /variant_get_ptr_builtin_method/);

function assertDefaultSdkEntryInstallsBuiltinMethodFacades() {
  const indexUrl = pathToFileURL(path.join(root, "dist/js-core/index.js")).href;
  const script = `
    import * as sdk from ${JSON.stringify(indexUrl)};

    const bridge = sdk.createMemoryTypedBindingBridge();
    new sdk.GodotTypedApi(bridge);

    const vector = new sdk.Vector3(3, 0, 4);
    const vector2 = new sdk.Vector2(6, 8);
    const color = new sdk.Color(0, 0.25, 0.5, 1);
    if (typeof vector.normalized !== "function") {
      throw new Error("default SDK entry must install Vector3.normalized facade");
    }
    if (typeof vector.dot !== "function") {
      throw new Error("default SDK entry must install Vector3.dot facade");
    }
    if (typeof vector2.normalized !== "function" || typeof vector2.dot !== "function" || typeof vector2.length !== "function") {
      throw new Error("default SDK entry must install Vector2 local builtin method facades");
    }
    if (typeof color.lerp !== "function") {
      throw new Error("default SDK entry must install Color.lerp local builtin method facade");
    }

    const normalized = vector.normalized();
    const dot = vector.dot(new sdk.Vector3(1, 0, 0));
    const vector2Length = vector2.length();
    const vector2Normalized = vector2.normalized();
    const vector2Dot = vector2.dot(new sdk.Vector2(1, 2));
    const mixedColor = color.lerp(new sdk.Color(1, 0.75, 0, 0.5), 0.5);

    if (Math.abs(normalized.x - 0.6) > 0.000001 || normalized.y !== 0 || Math.abs(normalized.z - 0.8) > 0.000001) {
      throw new Error("default SDK entry must install Vector3.normalized JS fast path");
    }
    if (dot !== 3) {
      throw new Error("default SDK entry must install Vector3.dot JS fast path");
    }
    if (vector2Length !== 10 || Math.abs(vector2Normalized.x - 0.6) > 0.000001 || Math.abs(vector2Normalized.y - 0.8) > 0.000001 || vector2Dot !== 22) {
      throw new Error("default SDK entry must install Vector2 JS fast paths");
    }
    if (Math.abs(mixedColor.r - 0.5) > 0.000001 || Math.abs(mixedColor.g - 0.5) > 0.000001 || Math.abs(mixedColor.b - 0.25) > 0.000001 || Math.abs(mixedColor.a - 0.75) > 0.000001) {
      throw new Error("default SDK entry must install Color.lerp JS fast path");
    }
    if (bridge.builtinCalls.length !== 0) {
      throw new Error("local builtin method fast paths must not cross the typed bridge");
    }
  `;

  childProcess.execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: root,
    stdio: "pipe",
  });
}

assertDefaultSdkEntryInstallsBuiltinMethodFacades();

(async () => {
  const typedApi = await import("../dist/js-core/godot-typed-api.js");
  await import("../dist/js-core/generated/godot.full.generated.js");
  const fullIds = await import("../dist/js-core/generated/godot.full.ids.js");

  const bridge = typedApi.createMemoryTypedBindingBridge();
  new typedApi.GodotTypedApi(bridge);

  const vector = new typedApi.Vector3(3, 0, 4);
  const vector2 = new typedApi.Vector2(6, 8);
  const color = new typedApi.Color(0, 0.25, 0.5, 1);
  const normalized = vector.normalized();
  const dot = vector.dot(new typedApi.Vector3(1, 0, 0));
  const vector2Length = vector2.length();
  const vector2Normalized = vector2.normalized();
  const vector2Dot = vector2.dot(new typedApi.Vector2(1, 2));
  const mixedColor = color.lerp(new typedApi.Color(1, 0.75, 0, 0.5), 0.5);

  assert.equal(Math.abs(normalized.x - 0.6) < 0.000001, true);
  assert.equal(normalized.y, 0);
  assert.equal(Math.abs(normalized.z - 0.8) < 0.000001, true);
  assert.equal(dot, 3);
  assert.equal(vector2Length, 10);
  assert.equal(Math.abs(vector2Normalized.x - 0.6) < 0.000001, true);
  assert.equal(Math.abs(vector2Normalized.y - 0.8) < 0.000001, true);
  assert.equal(vector2Dot, 22);
  assert.equal(Math.abs(mixedColor.r - 0.5) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.g - 0.5) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.b - 0.25) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.a - 0.75) < 0.000001, true);
  assert.equal(bridge.builtinCalls.length, 0);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.dot"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector2.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector2.dot"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Color.lerp"]) > 0, true);

  console.log("Godot builtin method facade regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
