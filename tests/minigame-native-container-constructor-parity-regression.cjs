#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  runNativeContainerConstructorScenario,
  CONSTRUCTOR_NAMES,
  PACKED_CONSTRUCTOR_NAMES,
} = require("./fixtures/godot-native-container-constructor-scenario.cjs");
const { createTypedAbiV2ContainerFixture } = require("./helpers/typed-abi-v2-container-fixture.cjs");

const root = path.resolve(__dirname, "..");
const sharedSource = read("mini-game-host/shared-sdk/godot-typed-abi.js");
const nativeHeader = read("native/godottsx_runtime/web/godottsx_typed_abi_v2.h");
const nativeSource = read("native/godottsx_runtime/web/godottsx_typed_abi_v2.cpp");
const publicDeclarations = [
  read("dist/js-core/godot-native-containers.d.ts"),
  read("dist/js-core/index.d.ts"),
  read("dist/js-core/generated/godot.typed.generated.d.ts"),
  read("dist/js-core/generated/godot.full.generated.d.ts"),
].join("\n");

assert.match(sharedSource, /const\s+VARIANT_HANDLE\s*=\s*Symbol\s*\(/);
assert.doesNotMatch(sharedSource, /Symbol\.for\s*\([^)]*handle/i);
assert.doesNotMatch(sharedSource, /this\.handle\s*=|this\.handle\b/);
assert.match(sharedSource, /function\s+getHandle\s*\(/);
assert.match(sharedSource, /CREATE_CONTAINER:\s*13/);
assert.match(sharedSource, /CLEAR:\s*14/);
assert.match(sharedSource, /createContainer\s*\(/);
assert.match(nativeHeader, /JSB_TYPED_CONTAINER_CREATE_CONTAINER\s*=\s*13/);
assert.match(nativeHeader, /JSB_TYPED_CONTAINER_CLEAR\s*=\s*14/);
assert.match(nativeSource, /JSB_TYPED_CONTAINER_CREATE_CONTAINER/);
assert.match(nativeSource, /JSB_TYPED_CONTAINER_CLEAR/);
assert.doesNotMatch(publicDeclarations, /\bVariantHandle\b|readonly\s+handle\b/);

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});

async function main() {
  const typedAbi = require("../mini-game-host/shared-sdk/godot-typed-abi.js");
  const fixture = createTypedAbiV2ContainerFixture(typedAbi);
  const bridge = typedAbi.createTypedAbiBridge({ module: fixture.module });
  assert.equal(bridge.abiVersion, 2);

  const factoryDescriptor = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeContainerFactoryV1");
  assert.ok(factoryDescriptor && typeof factoryDescriptor.value === "function", "小游戏 backend 必须安装统一内部 factory。");
  assert.equal(factoryDescriptor.enumerable, false, "内部 factory 不得枚举。");

  const publicSdk = await import(`${pathToFileURL(path.join(root, "dist/js-core/index.js")).href}?task5-minigame=${Date.now()}`);
  for (const name of CONSTRUCTOR_NAMES) assert.equal(typeof publicSdk[name], "function", `${name} 必须由小游戏公开 SDK 导出。`);
  for (const name of PACKED_CONSTRUCTOR_NAMES) {
    assert.equal(publicSdk[`Godot${name}`], publicSdk[name], `Godot${name} 必须是 ${name} 的兼容运行时别名。`);
  }

  const result = runNativeContainerConstructorScenario(publicSdk, { stressCount: 100000 });
  validateScenarioResult(result);
  assert.ok(fixture.stats.binaryDispatchCount >= 200000, "小游戏压力必须真实穿过 Typed ABI v2 二进制读写。");
  assert.ok(fixture.stats.genericCreateCount >= 100000, "统一 hook 必须使用 generic create-container。");
  assert.equal(fixture.stats.compatibilityCreatePackedCount, 0, "统一 hook 不得回退到 CREATE_PACKED 特例。");
  assert.equal(fixture.stats.liveHandleCount, 0, "小游戏 100000 create/release 后不得泄漏 handle。");
  assert.equal(fixture.stats.createCount, fixture.stats.releaseCount, "小游戏 handle create/release 必须严格配平。");

  const privateProbe = new publicSdk.GodotArray([1]);
  assert.equal(privateProbe.handle, undefined);
  assert.equal(Object.keys(privateProbe).includes("handle"), false);
  assert.equal(Object.getOwnPropertyNames(privateProbe).includes("handle"), false);
  assert.equal(JSON.stringify(privateProbe).includes("handle"), false);
  for (const symbol of Object.getOwnPropertySymbols(privateProbe)) {
    assert.equal(Symbol.keyFor(symbol), undefined, "内部 handle Symbol 必须是模块私有唯一 Symbol。");
  }
  privateProbe.dispose();

  fixture.failNextMutation();
  assert.throws(() => new publicSdk.GodotArray([1]), /JSB_TYPED_ABI_NATIVE_ERROR/);
  assert.equal(fixture.stats.liveHandleCount, 0, "初始化异常必须释放刚创建的内部 handle。");
  assert.equal(fixture.stats.createCount, fixture.stats.releaseCount, "初始化异常后 create/release 必须配平。");

  const evidencePath = path.join(root, ".generated-checks", "task5-native-container-constructors", "latest.json");
  assert.ok(fs.existsSync(evidencePath), "缺少同轮 Windows V8 构造器结果；请先运行 godot-native-container-constructor-api-regression.cjs。");
  const nativeEvidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  assert.deepEqual(result, nativeEvidence.result, "Windows V8 与小游戏 Typed ABI v2 构造器结果必须逐项一致。");

  bridge.disposeNativeContainerBackend();
  assert.equal(Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeContainerFactoryV1"), undefined);
  assert.throws(() => new publicSdk.GodotArray(), /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);

  console.log("小游戏原生容器构造器 Typed ABI v2 parity 回归通过。");
}

function validateScenarioResult(result) {
  assert.equal(result.stressCount, 100000);
  assert.deepEqual(result.errors, {
    backendIndependentByteRange: "JSB_OUT_OF_RANGE",
    backendIndependentInt64Type: "JSB_TYPE_MISMATCH",
    dictionaryEntryShape: "JSB_TYPE_MISMATCH",
    arrayUnsupportedValue: "JSB_TYPE_MISMATCH",
  });
  assert.deepEqual(Object.keys(result.constructors), CONSTRUCTOR_NAMES);
  assert.deepEqual(result.compatibilityAliases, Object.fromEntries(PACKED_CONSTRUCTOR_NAMES.map((name) => [`Godot${name}`, true])));
  for (const [name, item] of Object.entries(result.constructors)) {
    assert.equal(item.instanceOf, true, `${name} instanceof 失败。`);
    assert.equal(item.prototype, true, `${name} prototype 失败。`);
    assert.equal(item.clearedLength, 0, `${name} clear 失败。`);
    assert.equal(item.disposedCode, "JSB_OBJECT_DISPOSED", `${name} dispose 错误码不一致。`);
    assert.equal(item.repeatDisposeCode, "JSB_OBJECT_DISPOSED", `${name} 重复 dispose 错误码不一致。`);
    assert.deepEqual(Object.values(item.privacy), [true, true, true, true, true], `${name} 泄漏 handle。`);
  }
}

function read(relativePath) {
  const filePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(filePath), `缺少文件：${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}
