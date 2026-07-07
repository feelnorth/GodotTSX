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
    if (typeof vector.normalized !== "function") {
      throw new Error("default SDK entry must install Vector3.normalized facade");
    }
    if (typeof vector.dot !== "function") {
      throw new Error("default SDK entry must install Vector3.dot facade");
    }

    const normalized = vector.normalized();
    const dot = vector.dot(new sdk.Vector3(1, 0, 0));

    if (Math.abs(normalized.x - 0.6) > 0.000001 || normalized.y !== 0 || Math.abs(normalized.z - 0.8) > 0.000001) {
      throw new Error("default SDK entry must install Vector3.normalized JS fast path");
    }
    if (dot !== 3) {
      throw new Error("default SDK entry must install Vector3.dot JS fast path");
    }
    if (bridge.builtinCalls.length !== 0) {
      throw new Error("Vector3.normalized/dot fast paths must not cross the typed bridge");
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
  const normalized = vector.normalized();
  const dot = vector.dot(new typedApi.Vector3(1, 0, 0));

  assert.equal(Math.abs(normalized.x - 0.6) < 0.000001, true);
  assert.equal(normalized.y, 0);
  assert.equal(Math.abs(normalized.z - 0.8) < 0.000001, true);
  assert.equal(dot, 3);
  assert.equal(bridge.builtinCalls.length, 0);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.normalized"]) > 0, true);
  assert.equal(Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS["Vector3.dot"]) > 0, true);

  console.log("Godot builtin method facade regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
