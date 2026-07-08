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
    const vector4 = new sdk.Vector4(2, 4, 4, 4);
    const quaternion = new sdk.Quaternion(0, 3, 0, 4);
    const color = new sdk.Color(0, 0.25, 0.5, 1);
    const rect = new sdk.Rect2(new sdk.Vector2(10, 20), new sdk.Vector2(30, 40));
    const recti = new sdk.Rect2i(new sdk.Vector2i(10, 20), new sdk.Vector2i(30, 40));
    const aabb = new sdk.AABB(new sdk.Vector3(1, 2, 3), new sdk.Vector3(4, 6, 8));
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
    if (typeof vector.distanceTo !== "function" || typeof vector.cross !== "function") {
      throw new Error("default SDK entry must install Vector3 extended local builtin method facades");
    }
    if (typeof vector4.normalized !== "function" || typeof vector4.dot !== "function" || typeof vector4.distanceTo !== "function") {
      throw new Error("default SDK entry must install Vector4 local builtin method facades");
    }
    if (typeof quaternion.normalized !== "function" || typeof quaternion.dot !== "function" || typeof quaternion.length !== "function") {
      throw new Error("default SDK entry must install Quaternion local builtin method facades");
    }
    if (typeof rect.getCenter !== "function" || typeof rect.getArea !== "function" || typeof rect.hasArea !== "function") {
      throw new Error("default SDK entry must install Rect2 geometry local builtin method facades");
    }
    if (typeof recti.getCenter !== "function" || typeof recti.getArea !== "function" || typeof recti.hasArea !== "function") {
      throw new Error("default SDK entry must install Rect2i geometry local builtin method facades");
    }
    if (typeof aabb.getCenter !== "function" || typeof aabb.getVolume !== "function" || typeof aabb.hasVolume !== "function" || typeof aabb.hasSurface !== "function") {
      throw new Error("default SDK entry must install AABB geometry local builtin method facades");
    }

    const normalized = vector.normalized();
    const dot = vector.dot(new sdk.Vector3(1, 0, 0));
    const vectorDistance = vector.distanceTo(new sdk.Vector3(6, 4, 4));
    const vectorDistanceSquared = vector.distanceSquaredTo(new sdk.Vector3(6, 4, 4));
    const vectorCross = vector.cross(new sdk.Vector3(0, 1, 0));
    const vector2Length = vector2.length();
    const vector2Distance = vector2.distanceTo(new sdk.Vector2(9, 12));
    const vector2DistanceSquared = vector2.distanceSquaredTo(new sdk.Vector2(9, 12));
    const vector2Normalized = vector2.normalized();
    const vector2Dot = vector2.dot(new sdk.Vector2(1, 2));
    const vector2Cross = vector2.cross(new sdk.Vector2(1, 2));
    const vector4Length = vector4.length();
    const vector4LengthSquared = vector4.lengthSquared();
    const vector4Normalized = vector4.normalized();
    const vector4Dot = vector4.dot(new sdk.Vector4(1, 2, 3, 4));
    const vector4Distance = vector4.distanceTo(new sdk.Vector4(3, 6, 7, 8));
    const vector4DistanceSquared = vector4.distanceSquaredTo(new sdk.Vector4(3, 6, 7, 8));
    const quaternionLength = quaternion.length();
    const quaternionLengthSquared = quaternion.lengthSquared();
    const quaternionNormalized = quaternion.normalized();
    const quaternionDot = quaternion.dot(new sdk.Quaternion(0, 1, 0, 2));
    const mixedColor = color.lerp(new sdk.Color(1, 0.75, 0, 0.5), 0.5);
    const rectCenter = rect.getCenter();
    const rectArea = rect.getArea();
    const rectHasArea = rect.hasArea();
    const rectiCenter = recti.getCenter();
    const rectiArea = recti.getArea();
    const rectiHasArea = recti.hasArea();
    const aabbCenter = aabb.getCenter();
    const aabbVolume = aabb.getVolume();
    const aabbHasVolume = aabb.hasVolume();
    const aabbHasSurface = aabb.hasSurface();

    if (Math.abs(normalized.x - 0.6) > 0.000001 || normalized.y !== 0 || Math.abs(normalized.z - 0.8) > 0.000001) {
      throw new Error("default SDK entry must install Vector3.normalized JS fast path");
    }
    if (dot !== 3) {
      throw new Error("default SDK entry must install Vector3.dot JS fast path");
    }
    if (vectorDistance !== 5 || vectorDistanceSquared !== 25 || vectorCross.x !== -4 || vectorCross.y !== 0 || vectorCross.z !== 3) {
      throw new Error("default SDK entry must install Vector3 extended JS fast paths");
    }
    if (vector2Length !== 10 || vector2Distance !== 5 || vector2DistanceSquared !== 25 || Math.abs(vector2Normalized.x - 0.6) > 0.000001 || Math.abs(vector2Normalized.y - 0.8) > 0.000001 || vector2Dot !== 22 || vector2Cross !== 4) {
      throw new Error("default SDK entry must install Vector2 JS fast paths");
    }
    if (Math.abs(vector4Length - Math.sqrt(52)) > 0.000001 || vector4LengthSquared !== 52 || Math.abs(vector4Normalized.x - 2 / Math.sqrt(52)) > 0.000001 || Math.abs(vector4Normalized.y - 4 / Math.sqrt(52)) > 0.000001 || Math.abs(vector4Normalized.z - 4 / Math.sqrt(52)) > 0.000001 || Math.abs(vector4Normalized.w - 4 / Math.sqrt(52)) > 0.000001 || vector4Dot !== 38 || Math.abs(vector4Distance - Math.sqrt(30)) > 0.000001 || vector4DistanceSquared !== 30) {
      throw new Error("default SDK entry must install Vector4 JS fast paths");
    }
    if (quaternionLength !== 5 || quaternionLengthSquared !== 25 || quaternionNormalized.x !== 0 || Math.abs(quaternionNormalized.y - 0.6) > 0.000001 || quaternionNormalized.z !== 0 || Math.abs(quaternionNormalized.w - 0.8) > 0.000001 || quaternionDot !== 11) {
      throw new Error("default SDK entry must install Quaternion JS fast paths");
    }
    if (Math.abs(mixedColor.r - 0.5) > 0.000001 || Math.abs(mixedColor.g - 0.5) > 0.000001 || Math.abs(mixedColor.b - 0.25) > 0.000001 || Math.abs(mixedColor.a - 0.75) > 0.000001) {
      throw new Error("default SDK entry must install Color.lerp JS fast path");
    }
    if (rectCenter.x !== 25 || rectCenter.y !== 40 || rectArea !== 1200 || rectHasArea !== true) {
      throw new Error("default SDK entry must install Rect2 geometry JS fast paths");
    }
    if (rectiCenter.x !== 25 || rectiCenter.y !== 40 || rectiArea !== 1200 || rectiHasArea !== true) {
      throw new Error("default SDK entry must install Rect2i geometry JS fast paths");
    }
    if (aabbCenter.x !== 3 || aabbCenter.y !== 5 || aabbCenter.z !== 7 || aabbVolume !== 192 || aabbHasVolume !== true || aabbHasSurface !== true) {
      throw new Error("default SDK entry must install AABB geometry JS fast paths");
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
  const vector4 = new typedApi.Vector4(2, 4, 4, 4);
  const quaternion = new typedApi.Quaternion(0, 3, 0, 4);
  const color = new typedApi.Color(0, 0.25, 0.5, 1);
  const rect = new typedApi.Rect2(new typedApi.Vector2(10, 20), new typedApi.Vector2(30, 40));
  const recti = new typedApi.Rect2i(new typedApi.Vector2i(10, 20), new typedApi.Vector2i(30, 40));
  const aabb = new typedApi.AABB(new typedApi.Vector3(1, 2, 3), new typedApi.Vector3(4, 6, 8));
  const normalized = vector.normalized();
  const dot = vector.dot(new typedApi.Vector3(1, 0, 0));
  const vectorDistance = vector.distanceTo(new typedApi.Vector3(6, 4, 4));
  const vectorDistanceSquared = vector.distanceSquaredTo(new typedApi.Vector3(6, 4, 4));
  const vectorCross = vector.cross(new typedApi.Vector3(0, 1, 0));
  const vector2Length = vector2.length();
  const vector2Distance = vector2.distanceTo(new typedApi.Vector2(9, 12));
  const vector2DistanceSquared = vector2.distanceSquaredTo(new typedApi.Vector2(9, 12));
  const vector2Normalized = vector2.normalized();
  const vector2Dot = vector2.dot(new typedApi.Vector2(1, 2));
  const vector2Cross = vector2.cross(new typedApi.Vector2(1, 2));
  const vector4Length = vector4.length();
  const vector4LengthSquared = vector4.lengthSquared();
  const vector4Normalized = vector4.normalized();
  const vector4Dot = vector4.dot(new typedApi.Vector4(1, 2, 3, 4));
  const vector4Distance = vector4.distanceTo(new typedApi.Vector4(3, 6, 7, 8));
  const vector4DistanceSquared = vector4.distanceSquaredTo(new typedApi.Vector4(3, 6, 7, 8));
  const quaternionLength = quaternion.length();
  const quaternionLengthSquared = quaternion.lengthSquared();
  const quaternionNormalized = quaternion.normalized();
  const quaternionDot = quaternion.dot(new typedApi.Quaternion(0, 1, 0, 2));
  const mixedColor = color.lerp(new typedApi.Color(1, 0.75, 0, 0.5), 0.5);
  const rectCenter = rect.getCenter();
  const rectArea = rect.getArea();
  const rectHasArea = rect.hasArea();
  const rectiCenter = recti.getCenter();
  const rectiArea = recti.getArea();
  const rectiHasArea = recti.hasArea();
  const aabbCenter = aabb.getCenter();
  const aabbVolume = aabb.getVolume();
  const aabbHasVolume = aabb.hasVolume();
  const aabbHasSurface = aabb.hasSurface();

  assert.equal(Math.abs(normalized.x - 0.6) < 0.000001, true);
  assert.equal(normalized.y, 0);
  assert.equal(Math.abs(normalized.z - 0.8) < 0.000001, true);
  assert.equal(dot, 3);
  assert.equal(vectorDistance, 5);
  assert.equal(vectorDistanceSquared, 25);
  assert.equal(vectorCross.x, -4);
  assert.equal(vectorCross.y, 0);
  assert.equal(vectorCross.z, 3);
  assert.equal(vector2Length, 10);
  assert.equal(vector2Distance, 5);
  assert.equal(vector2DistanceSquared, 25);
  assert.equal(Math.abs(vector2Normalized.x - 0.6) < 0.000001, true);
  assert.equal(Math.abs(vector2Normalized.y - 0.8) < 0.000001, true);
  assert.equal(vector2Dot, 22);
  assert.equal(vector2Cross, 4);
  assert.equal(Math.abs(vector4Length - Math.sqrt(52)) < 0.000001, true);
  assert.equal(vector4LengthSquared, 52);
  assert.equal(Math.abs(vector4Normalized.x - 2 / Math.sqrt(52)) < 0.000001, true);
  assert.equal(Math.abs(vector4Normalized.y - 4 / Math.sqrt(52)) < 0.000001, true);
  assert.equal(Math.abs(vector4Normalized.z - 4 / Math.sqrt(52)) < 0.000001, true);
  assert.equal(Math.abs(vector4Normalized.w - 4 / Math.sqrt(52)) < 0.000001, true);
  assert.equal(vector4Dot, 38);
  assert.equal(Math.abs(vector4Distance - Math.sqrt(30)) < 0.000001, true);
  assert.equal(vector4DistanceSquared, 30);
  assert.equal(quaternionLength, 5);
  assert.equal(quaternionLengthSquared, 25);
  assert.equal(quaternionNormalized.x, 0);
  assert.equal(Math.abs(quaternionNormalized.y - 0.6) < 0.000001, true);
  assert.equal(quaternionNormalized.z, 0);
  assert.equal(Math.abs(quaternionNormalized.w - 0.8) < 0.000001, true);
  assert.equal(quaternionDot, 11);
  assert.equal(Math.abs(mixedColor.r - 0.5) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.g - 0.5) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.b - 0.25) < 0.000001, true);
  assert.equal(Math.abs(mixedColor.a - 0.75) < 0.000001, true);
  assert.equal(rectCenter.x, 25);
  assert.equal(rectCenter.y, 40);
  assert.equal(rectArea, 1200);
  assert.equal(rectHasArea, true);
  assert.equal(rectiCenter.x, 25);
  assert.equal(rectiCenter.y, 40);
  assert.equal(rectiArea, 1200);
  assert.equal(rectiHasArea, true);
  assert.equal(aabbCenter.x, 3);
  assert.equal(aabbCenter.y, 5);
  assert.equal(aabbCenter.z, 7);
  assert.equal(aabbVolume, 192);
  assert.equal(aabbHasVolume, true);
  assert.equal(aabbHasSurface, true);
  assert.equal(bridge.builtinCalls.length, 0);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.dot"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector2.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector2.dot"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector2.distance_to"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.distance_to"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.cross"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector4.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Quaternion.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Color.lerp"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Rect2.get_center"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Rect2i.get_center"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["AABB.get_center"]) > 0, true);

  console.log("Godot builtin method facade regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
