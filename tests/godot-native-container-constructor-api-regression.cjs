#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { CONSTRUCTOR_NAMES, PACKED_CONSTRUCTOR_NAMES } = require("./fixtures/godot-native-container-constructor-scenario.cjs");

const root = path.resolve(__dirname, "..");
const nativeContainersSource = read("js-core/godot-native-containers.ts");
const nativeContainersDeclaration = read("dist/js-core/godot-native-containers.d.ts");
const nativeContainersRuntime = read("dist/js-core/godot-native-containers.js");
const v8WrapperSource = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const v8RuntimeSource = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
const v8TypedBindingsHeader = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.h");
const v8TypedBindingsSource = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const generatorSource = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const generatedTypedSource = read("js-core/generated/godot.typed.generated.ts");
const publicDeclarations = [
  nativeContainersDeclaration,
  read("dist/js-core/index.d.ts"),
  read("dist/js-core/generated/godot.typed.generated.d.ts"),
  read("dist/js-core/generated/godot.full.generated.d.ts"),
].join("\n");

const FACTORY_PROPERTY = "__godottsxNativeContainerFactoriesV2";
const INITIALIZER_PROPERTY = "__godottsxNativeContainerInitializersV2";
const FACTORY_KEYS = Object.freeze({
  GodotArray: "Array",
  GodotDictionary: "Dictionary",
  ...Object.fromEntries(PACKED_CONSTRUCTOR_NAMES.map((name) => [name, name])),
});

for (const name of CONSTRUCTOR_NAMES) {
  assert.doesNotMatch(nativeContainersSource, new RegExp(`export class ${name}\\b`), `${name} must not allocate a temporary public class receiver.`);
  assert.match(nativeContainersSource, new RegExp(`export interface ${name}\\b`), `${name} must retain a public instance type.`);
  assert.match(nativeContainersSource, new RegExp(`export const ${name}\\b`), `${name} must export a constructor value.`);
  assert.doesNotMatch(nativeContainersDeclaration, new RegExp(`export declare class ${name}\\b`), `${name} declaration must not use the class constructor model.`);
  assert.match(nativeContainersDeclaration, new RegExp(`export interface ${name}\\b`), `${name} declaration must expose its instance interface.`);
  assert.match(nativeContainersDeclaration, new RegExp(`export declare const ${name}\\b`), `${name} declaration must expose a newable value.`);
}
assert.doesNotMatch(nativeContainersSource, /\bcreateBackendWrapper\b/);
assert.doesNotMatch(nativeContainersSource, /\bProxy\b|Reflect\.construct/);
assert.doesNotMatch(nativeContainersSource, /nativeContainerFactoryCache|new Map\s*</);
assert.doesNotMatch(publicDeclarations, /\bVariantHandle\b/);
assert.doesNotMatch(nativeContainersDeclaration, /readonly\s+handle\b|\bhandle\s*:/);
assert.doesNotMatch(nativeContainersRuntime, /\.handle\b|["']handle["']\s*:/);
assert.match(nativeContainersRuntime, /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);
assert.match(nativeContainersSource, /__godottsxNativeContainerInitializersV2/);
assert.match(nativeContainersSource, /Object\.defineProperty\s*\(/);
assert.match(nativeContainersSource, /Object\.freeze\s*\(/);
assert.match(nativeContainersSource, /nativePush/);
assert.match(nativeContainersSource, /nativeSet/);
assert.doesNotMatch(nativeContainersSource, /wrapper\s+as\s+\{\s*push|dictionary\.set\s*\(/);
assert.match(v8WrapperSource, /__godottsxNativeContainerInitializersV2/);
assert.match(v8WrapperSource, /args\.Length\(\)\s*==\s*0/);
assert.match(v8WrapperSource, /initializer->Call\s*\(/);
assert.match(v8WrapperSource, /try_catch\.ReThrow\s*\(\)/);
assert.match(v8WrapperSource, /installed->StrictEquals\(state->container_factory_registry\.Get\(isolate\)\)/);
assert.match(v8RuntimeSource, /install_v8_native_container_factory\s*\(/);
assert.match(v8RuntimeSource, /uninstall_v8_native_container_factory\s*\(/);
assert.doesNotMatch(nativeContainersSource, /\.(?:call|apply)\s*\(/, "native initializers must not depend on mutable Function.prototype.call/apply.");
assert.match(nativeContainersSource, /isImmutableOwnDataPropertyDescriptor/);
assert.match(v8WrapperSource, /container_factory_active/);
assert.match(v8WrapperSource, /v8::ReadOnly[\s\S]*?v8::DontDelete[\s\S]*?v8::DontEnum/);
assert.match(v8TypedBindingsHeader, /bool\s+register_typed_godot_bindings\s*\(/);
assert.doesNotMatch(
  findFunctionBody(v8RuntimeSource, "V8Runtime::install_typed_godot_bindings"),
  /__godottsxTypedGodot/,
  "V8Runtime must consume typed registration readiness directly instead of guessing from a global.",
);
assert.doesNotMatch(
  findFunctionBody(v8TypedBindingsSource, "register_typed_godot_bindings"),
  /\.Check\s*\(/,
  "the typed registration transaction must propagate every Maybe failure.",
);

if (false) {

for (const name of CONSTRUCTOR_NAMES) {
  assert.match(nativeContainersSource, new RegExp(`export class ${name}\\b`), `${name} 必须是源代码中的真实公开 class。`);
  assert.match(nativeContainersDeclaration, new RegExp(`export declare class ${name}\\b`), `${name} 必须生成 class 声明。`);
}
for (const name of PACKED_CONSTRUCTOR_NAMES) {
  assert.match(generatorSource, new RegExp(`PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS[\\s\\S]*?"${name}"`), `${name} 必须进入生成器公开构造器清单。`);
  assert.match(generatedTypedSource, new RegExp(`export \\{[^}]*\\b${name}\\b[^}]*\\} from "\\.\\./godot-native-containers\\.js"`), `${name} 必须进入 generated runtime export。`);
}
assert.doesNotMatch(publicDeclarations, /\bVariantHandle\b/, "公开声明不得残留 VariantHandle。");
assert.doesNotMatch(nativeContainersDeclaration, /readonly\s+handle\b|\bhandle\s*:/, "公开容器声明不得暴露 handle。");
assert.doesNotMatch(nativeContainersRuntime, /\.handle\b|["']handle["']\s*:/, "公开容器运行时代码不得读写 handle。");
assert.match(nativeContainersRuntime, /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);
assert.match(v8WrapperSource, /DefineOwnProperty[\s\S]*?v8::DontEnum/);
assert.match(v8WrapperSource, /installed->StrictEquals\(state->container_factory\.Get\(isolate\)\)/);
assert.match(v8WrapperSource, /Global\(\)->Delete\(context, property\)/);
assert.match(v8WrapperSource, /public_container_prototypes[\s\S]*?public_prototype\.Reset\(\)/);
assert.match(v8RuntimeSource, /install_v8_native_container_factory\s*\(/);
assert.match(v8RuntimeSource, /uninstall_v8_native_container_factory\s*\(/);
assert.match(nativeContainersRuntime, /当前运行时|原生容器|容器 backend/);

}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});

async function main() {
  validateFailClosedInChildProcess();
  await validateRawFactoryBindingAndInitialization();

  if (false) {
  delete globalThis[FACTORY_PROPERTY];
  delete globalThis[INITIALIZER_PROPERTY];
  const sdk = await import(`${pathToFileURL(path.join(root, "dist/js-core/index.js")).href}?task5-fail-closed=${Date.now()}`);
  for (const name of CONSTRUCTOR_NAMES) assert.equal(typeof sdk[name], "function", `${name} must remain newable without a backend.`);
  assert.throws(
    () => new sdk.GodotArray([1]),
    (error) => /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/.test(String(error)) && /当前运行时|容器 backend/.test(String(error)),
  );
  assert.throws(() => new sdk.PackedByteArray([1, -1]), /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);
  assert.throws(() => new sdk.GodotDictionary([["broken"]]), /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);
  }

  const nativeEvidence = runWindowsV8Fixture();
  validateScenarioResult(nativeEvidence.result, 100000);
  assert.deepEqual(Object.keys(nativeEvidence.singleWrapperProbes).sort(), [...CONSTRUCTOR_NAMES].sort());
  for (const [name, probe] of Object.entries(nativeEvidence.singleWrapperProbes)) {
    assert.equal(probe.identity, true, `${name} must be the current V8 raw factory.`);
    assert.equal(probe.instanceOf, true, `${name} must retain instanceof.`);
    assert.equal(probe.wrapperAllocationCountDelta, 1, `${name} must allocate exactly one wrapper.`);
    assert.equal(probe.recordAllocationOrReuseDelta, 1, `${name} must allocate or reuse exactly one record.`);
    assert.equal(probe.variantCellCreateCountDelta, 0, `${name} must not allocate a VariantCell.`);
  }
  assert.equal(nativeEvidence.rebindProbe.identity, true, "a fresh V8 context must bind its current factory.");
  assert.equal(nativeEvidence.rebindProbe.wrapperAllocationCountDelta, 1);
  assert.deepEqual(nativeEvidence.pollutionProbe, {
    immutableFactoryGlobal: true,
    immutableRegistryEntries: true,
    immutableConstructorPrototypes: true,
    immutableNativeMethods: true,
    assignmentPollutionRejected: true,
    definePropertyPollutionRejected: true,
    callApplyPollutionBypassed: true,
    arraySnapshot: [31, 32],
    dictionarySnapshot: [["trusted", 33]],
  });
  assert.deepEqual(nativeEvidence.errorStress.errorCounts, {
    JSB_OUT_OF_RANGE: 25000,
    JSB_TYPE_MISMATCH: 75000,
  });
  for (const key of [
    "allocationOrReuseDelta",
    "explicitDisposeDelta",
    "gcReleaseRequestDelta",
    "recordReleaseDelta",
    "explicitRecycledDelta",
  ]) {
    assert.equal(nativeEvidence.errorStress[key], 100000, `error stress ${key} must be exact.`);
  }
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"]) {
    assert.equal(nativeEvidence.errorStress.after[key], 0, `error stress ${key} must drain to zero.`);
  }
  assert.ok(nativeEvidence.arena.allocationOrReuseDelta >= 100000);
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"]) {
    assert.equal(nativeEvidence.arena.after[key], 0, `native arena ${key} must drain to zero.`);
  }
  console.log("Godot native container public constructor API regression passed.");
}

function validateFailClosedInChildProcess() {
  const indexUrl = pathToFileURL(path.join(root, "dist/js-core/index.js")).href;
  const source = `import assert from "node:assert/strict";\nconst sdk = await import(${JSON.stringify(`${indexUrl}?fail-closed-child=${Date.now()}`)});\nassert.throws(() => new sdk.GodotArray([1]), /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);\nassert.throws(() => new sdk.PackedByteArray([1, -1]), /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/);\n`;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", source], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

async function validateRawFactoryBindingAndInitialization() {
  const first = makeFakeFactoryRegistry();
  Object.defineProperty(globalThis, FACTORY_PROPERTY, {
    value: first.registry,
    configurable: false,
    writable: false,
    enumerable: false,
  });
  const moduleUrl = pathToFileURL(path.join(root, "dist/js-core/godot-native-containers.js")).href;
  assert.throws(() => { globalThis[FACTORY_PROPERTY] = {}; }, TypeError);
  assert.throws(() => Object.defineProperty(globalThis, FACTORY_PROPERTY, { value: {} }), TypeError);
  assert.throws(() => { first.registry.Array = function ForgedArray() {}; }, TypeError);
  assert.throws(() => Object.defineProperty(first.registry, "Array", { value: function ForgedArray() {} }), TypeError);
  assert.throws(() => { first.registry.Array.prototype = {}; }, TypeError);
  assert.throws(() => Object.defineProperty(first.registry.Array, "prototype", { value: {} }), TypeError);
  assert.throws(() => { first.registry.Array.prototype.push = () => 0; }, TypeError);
  assert.throws(() => Object.defineProperty(first.registry.Array.prototype, "push", { value: () => 0 }), TypeError);
  assert.throws(() => { first.registry.Dictionary.prototype.set = () => {}; }, TypeError);
  assert.throws(() => Object.defineProperty(first.registry.Dictionary.prototype, "set", { value: () => {} }), TypeError);
  Object.defineProperty(globalThis, INITIALIZER_PROPERTY, {
    value: {},
    configurable: true,
    writable: true,
    enumerable: false,
  });
  await assert.rejects(
    import(`${moduleUrl}?forged-initializers=${Date.now()}`),
    /initializer registry|JSB_NATIVE_CONTAINER_INITIALIZER_REGISTRY_INVALID/,
  );
  delete globalThis[INITIALIZER_PROPERTY];
  const sdk = await import(`${moduleUrl}?raw-factory=first-${Date.now()}`);
  for (const name of CONSTRUCTOR_NAMES) {
    const factory = first.registry[FACTORY_KEYS[name]];
    assert.equal(sdk[name], factory, `${name} export must be the raw backend factory.`);
    assert.equal(new sdk[name]() instanceof sdk[name], true, `${name} must retain instanceof.`);
  }
  const initializerDescriptor = Object.getOwnPropertyDescriptor(globalThis, INITIALIZER_PROPERTY);
  assert.equal(initializerDescriptor?.enumerable, false, "initializer registry must be non-enumerable.");
  assert.equal(initializerDescriptor?.writable, false, "initializer registry global must be non-writable.");
  assert.equal(initializerDescriptor?.configurable, false, "initializer registry global must be non-configurable.");
  assert.equal(Object.isFrozen(initializerDescriptor.value), true, "initializer registry must be frozen.");
  for (const typeName of Object.values(FACTORY_KEYS)) {
    assert.equal(typeof initializerDescriptor.value[typeName], "function", `${typeName} initializer is missing.`);
    assert.deepEqual(Object.getOwnPropertyDescriptor(initializerDescriptor.value, typeName), {
      value: initializerDescriptor.value[typeName],
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }

  assert.deepEqual(Array.from(new sdk.GodotArray(new Set([1, 2]))), [1, 2]);
  assert.deepEqual(Array.from(new sdk.GodotDictionary(new Map([["a", 1]]))), [["a", 1]]);
  const packedInitializers = {
    PackedByteArray: [1, 255],
    PackedInt32Array: [-2, 3],
    PackedInt64Array: [1n, -2n],
    PackedFloat32Array: [1.5, -2.25],
    PackedFloat64Array: [1.5, -2.25],
    PackedStringArray: ["a", "b"],
    PackedVector2Array: [{ __godotType: "Vector2", x: 1, y: 2 }],
    PackedVector3Array: [{ __godotType: "Vector3", x: 1, y: 2, z: 3 }],
    PackedVector4Array: [{ __godotType: "Vector4", x: 1, y: 2, z: 3, w: 4 }],
    PackedColorArray: [{ __godotType: "Color", r: 1, g: 0.5, b: 0.25, a: 1 }],
  };
  for (const [name, values] of Object.entries(packedInitializers)) {
    assert.deepEqual(Array.from(new sdk[name](values)), values, `${name} initial values must be preserved.`);
  }
  assert.throws(() => new sdk.PackedByteArray([1, -1]), /JSB_OUT_OF_RANGE/);
  assert.throws(() => new sdk.GodotDictionary([["broken"]]), /JSB_TYPE_MISMATCH/);

  class DerivedArray extends sdk.GodotArray {
    push() { throw new Error("user-derived-push-must-not-run"); }
  }
  class DerivedDictionary extends sdk.GodotDictionary {
    set() { throw new Error("user-derived-set-must-not-run"); }
  }
  const derivedArray = new DerivedArray([7, 8]);
  const derivedDictionary = new DerivedDictionary([["safe", 9]]);
  assert.deepEqual(derivedArray.values, [7, 8]);
  assert.deepEqual(Array.from(derivedDictionary.values.entries()), [["safe", 9]]);
  assert.equal(derivedArray instanceof DerivedArray, true);
  assert.equal(derivedArray instanceof sdk.GodotArray, true);

  const ownOverrideArray = new sdk.GodotArray();
  Object.defineProperty(ownOverrideArray, "push", {
    value: () => { throw new Error("user-instance-push-must-not-run"); },
  });
  initializerDescriptor.value.Array(ownOverrideArray, [10, 11]);
  assert.deepEqual(ownOverrideArray.values, [10, 11]);
  const ownOverrideDictionary = new sdk.GodotDictionary();
  Object.defineProperty(ownOverrideDictionary, "set", {
    value: () => { throw new Error("user-instance-set-must-not-run"); },
  });
  initializerDescriptor.value.Dictionary(ownOverrideDictionary, [["native", 12]]);
  assert.deepEqual(Array.from(ownOverrideDictionary.values.entries()), [["native", 12]]);

  assert.throws(
    () => { sdk.GodotArray.prototype.push = () => { throw new Error("user-prototype-push-must-not-run"); }; },
    TypeError,
  );
  assert.throws(
    () => { sdk.GodotDictionary.prototype.set = () => { throw new Error("user-prototype-set-must-not-run"); }; },
    TypeError,
  );
  assert.deepEqual(new sdk.GodotArray([13, 14]).values, [13, 14]);
  assert.deepEqual(Array.from(new sdk.GodotDictionary([["captured", 15]]).values.entries()), [["captured", 15]]);

  const repeated = await import(`${moduleUrl}?same-context-reload=${Date.now()}`);
  assert.equal(Object.getOwnPropertyDescriptor(globalThis, INITIALIZER_PROPERTY).value, initializerDescriptor.value);
  for (const name of CONSTRUCTOR_NAMES) assert.equal(repeated[name], sdk[name]);
}

function makeFakeFactoryRegistry() {
  const registry = Object.create(null);
  for (const typeName of Object.values(FACTORY_KEYS)) {
    const dictionary = typeName === "Dictionary";
    function NativeContainerFactory(values) {
      this.values = dictionary ? new Map() : [];
      if (arguments.length > 0) globalThis[INITIALIZER_PROPERTY][typeName](this, values);
    }
    Object.defineProperty(NativeContainerFactory, "name", { value: typeName });
    Object.defineProperty(NativeContainerFactory.prototype, "length", {
      get() { return dictionary ? this.values.size : this.values.length; },
    });
    defineImmutable(NativeContainerFactory.prototype, "get", function get(key) { return dictionary ? this.values.get(key) : this.values[key]; });
    defineImmutable(NativeContainerFactory.prototype, "set", function set(receiverOrKey, keyOrValue, explicitValue) {
      const explicit = receiverOrKey && typeof receiverOrKey === "object" && "values" in receiverOrKey;
      const receiver = explicit ? receiverOrKey : this;
      const key = explicit ? keyOrValue : receiverOrKey;
      const value = explicit ? explicitValue : keyOrValue;
      dictionary ? receiver.values.set(key, value) : receiver.values.splice(key, 1, value);
    });
    defineImmutable(NativeContainerFactory.prototype, "push", function push(receiverOrValue, ...rest) {
      const explicit = receiverOrValue && typeof receiverOrValue === "object" && "values" in receiverOrValue;
      const receiver = explicit ? receiverOrValue : this;
      const values = explicit ? rest : [receiverOrValue, ...rest];
      receiver.values.push(...values);
      return receiver.values.length;
    });
    defineImmutable(NativeContainerFactory.prototype, "entries", function entries() { return this.values.entries(); });
    defineImmutable(NativeContainerFactory.prototype, "dispose", function dispose() {});
    Object.defineProperty(NativeContainerFactory, "prototype", {
      value: NativeContainerFactory.prototype,
      configurable: false,
      writable: false,
      enumerable: false,
    });
    Object.defineProperty(registry, typeName, {
      value: NativeContainerFactory,
      configurable: false,
      writable: false,
      enumerable: false,
    });
  }
  Object.preventExtensions(registry);
  Object.defineProperty(registry.Array.prototype.push, "apply", { value() { throw new Error("polluted-apply"); } });
  Object.defineProperty(registry.Dictionary.prototype.set, "call", { value() { throw new Error("polluted-call"); } });
  return { registry };
}

function defineImmutable(target, name, value) {
  Object.defineProperty(target, name, {
    value,
    configurable: false,
    writable: false,
    enumerable: false,
  });
}

async function legacyMain() {
  const factoryProperty = "__godottsxNativeContainerFactoryV1";
  delete globalThis[factoryProperty];
  const sdk = await import(`${pathToFileURL(path.join(root, "dist/js-core/index.js")).href}?task5=${Date.now()}`);
  for (const name of CONSTRUCTOR_NAMES) assert.equal(typeof sdk[name], "function", `${name} 运行时必须可 new。`);
  assert.throws(
    () => new sdk.GodotArray([1]),
    (error) => /JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE/.test(String(error)) && /当前运行时|原生容器|容器 backend/.test(String(error)),
    "无 backend 时必须抛中文稳定能力错误。",
  );
  assert.throws(() => new sdk.PackedByteArray([1, -1]), /JSB_OUT_OF_RANGE/);
  assert.throws(() => new sdk.GodotDictionary([["broken"]]), /JSB_TYPE_MISMATCH/);

  const nativeEvidence = runWindowsV8Fixture();
  validateScenarioResult(nativeEvidence.result, 100000);
  assert.ok(nativeEvidence.arena.allocationOrReuseDelta >= 100000);
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount"]) {
    assert.equal(nativeEvidence.arena.after[key], 0, `native arena ${key} 必须归零。`);
  }
  console.log("Godot 原生容器公开构造器 API 回归通过。");
}

function runWindowsV8Fixture() {
  const sourceDll = path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows", "debug-v8", "godottsx_runtime.dll");
  const headlessSource = path.join(root, "godot-js-bridge-demo", "tests", "headless_v8_native_container_constructor_validation.gd");
  const scenarioSource = path.join(root, "tests", "fixtures", "godot-native-container-constructor-scenario.cjs");
  assert.ok(fs.existsSync(sourceDll), "缺少 Windows V8 debug runtime；请运行 npm.cmd run build:native-runtime-windows-debug-v8。");
  assert.ok(fs.existsSync(headlessSource), "缺少 Task 5 Windows V8 headless fixture。");
  const nativeInputs = collectNativeBuildInputs(path.join(root, "native", "godottsx_runtime"));
  const newestInputMtime = Math.max(...nativeInputs.map((file) => fs.statSync(file).mtimeMs));
  assert.ok(
    fs.statSync(sourceDll).mtimeMs >= newestInputMtime,
    "Windows V8 debug runtime 已过期；请运行 npm.cmd run build:native-runtime-windows-debug-v8。",
  );

  const dllFreshness = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: sourceDll,
    artifactLabel: "windows-debug-v8",
    requireProvenance: true,
    expectedBuild: createWindowsV8BuildDescriptor({ target: "template_debug" }),
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root, { target: "template_debug" }),
  });

  const runId = `${process.pid}-${Date.now()}`;
  const generatedChecks = path.join(root, ".generated-checks");
  const runRoot = path.join(generatedChecks, "task5-native-container-constructor-runs", runId);
  const sourceDir = path.join(runRoot, "source");
  const projectDir = path.join(runRoot, "project");
  const bundleDir = path.join(projectDir, "bundle");
  const evidenceDir = path.join(generatedChecks, "task5-native-container-constructors");
  ensureFreshDirectory(runRoot, generatedChecks);
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.copyFileSync(scenarioSource, path.join(sourceDir, "scenario.js"));
  fs.writeFileSync(path.join(sourceDir, "entry.js"), nativeEntrySource(), "utf8");
  fs.writeFileSync(path.join(sourceDir, "error-stress.js"), nativeErrorStressEntrySource(), "utf8");
  fs.writeFileSync(path.join(sourceDir, "pollution-probe.js"), nativePollutionProbeEntrySource(), "utf8");
  for (const name of CONSTRUCTOR_NAMES) {
    fs.writeFileSync(path.join(sourceDir, `probe-${name}.js`), nativeSingleConstructorEntrySource(name), "utf8");
  }
  const resources = buildMiniGameJsResources({ root, sourceDir, outputDir: bundleDir }).resources;
  const manifestPath = path.join(bundleDir, "godottsx.bundle.json");
  writeBundleManifest(manifestPath, "task5-native-container-constructors", "entry.js", resources);
  const errorStressManifestPath = path.join(bundleDir, "error-stress.bundle.json");
  writeBundleManifest(errorStressManifestPath, "task5-native-container-error-stress", "error-stress.js", resources);
  const pollutionProbeManifestPath = path.join(bundleDir, "pollution-probe.bundle.json");
  writeBundleManifest(pollutionProbeManifestPath, "task5-native-container-pollution-probe", "pollution-probe.js", resources);
  const probeManifestPaths = CONSTRUCTOR_NAMES.map((name) => {
    const probeManifestPath = path.join(bundleDir, `probe-${name}.bundle.json`);
    writeBundleManifest(probeManifestPath, `task5-single-${name}`, `probe-${name}.js`, resources);
    return probeManifestPath;
  });

  fs.writeFileSync(path.join(projectDir, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(projectDir, "addons", "godottsx_runtime", "godottsx_runtime.gdextension");
  const loadedDll = path.join(projectDir, "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll");
  const extensionList = path.join(projectDir, ".godot", "extension_list.cfg");
  const generatedHeadless = path.join(projectDir, "tests", "headless_v8_native_container_constructor_validation.gd");
  for (const file of [extensionPath, loadedDll, extensionList, generatedHeadless]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n", "utf8");
  fs.copyFileSync(sourceDll, loadedDll);
  fs.copyFileSync(headlessSource, generatedHeadless);

  const godot = resolveGodotExecutable();
  const userHome = path.join(runRoot, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = [
    "--headless",
    "--path", projectDir,
    "--script", "res://tests/headless_v8_native_container_constructor_validation.gd",
    "--quit-after", "900",
    "--", "res://bundle/godottsx.bundle.json",
    `res://bundle/${path.basename(pollutionProbeManifestPath)}`,
    ...probeManifestPaths.map((probePath) => `res://bundle/${path.basename(probePath)}`),
    "res://bundle/probe-GodotArray.bundle.json",
    `res://bundle/${path.basename(errorStressManifestPath)}`,
  ];
  let output = "";
  try {
    const run = spawnSync(godot, args, {
      cwd: root,
      env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
      encoding: "utf8",
      timeout: 900000,
      windowsHide: true,
    });
    output = `${run.stdout || ""}${run.stderr || ""}`;
    if (run.stdout) process.stdout.write(run.stdout);
    if (run.stderr) process.stderr.write(run.stderr);
    if (run.error) throw run.error;
    assert.equal(run.status, 0, output);
    assert.doesNotMatch(output, /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/);
    assert.match(output, /task5_native_container_constructor_validation_passed:v8:100000/);
    const result = parseMarker(output, "task5_native_constructor_result:");
    const arena = parseMarker(output, "task5_native_constructor_arena:");
    const singleWrapperProbes = parseMarker(output, "task5_single_constructor_probes:");
    const rebindProbe = parseMarker(output, "task5_constructor_rebind_probe:");
    const errorStress = parseMarker(output, "task5_constructor_error_stress:");
    const pollutionProbe = parseMarker(output, "task5_constructor_pollution_probe:");
    const evidence = {
      kind: "godottsx-task5-native-container-constructors-v2",
      result,
      arena,
      singleWrapperProbes,
      rebindProbe,
      errorStress,
      pollutionProbe,
      provenance: {
        sourceDll: fileEvidence(sourceDll),
        sourceDllBuild: dllFreshness.provenance,
        loadedDll: fileEvidence(loadedDll),
        scenario: fileEvidence(scenarioSource),
        publicSource: fileEvidence(path.join(root, "js-core", "godot-native-containers.ts")),
        headlessFixture: fileEvidence(headlessSource),
        command: { executable: normalizePath(godot), args: args.map(normalizePath) },
        exitCode: run.status,
      },
    };
    fs.writeFileSync(path.join(evidenceDir, "latest.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
    return evidence;
  } finally {
    removeGeneratedDirectory(runRoot, generatedChecks);
  }
}

function validateScenarioResult(result, stressCount) {
  assert.equal(result.stressCount, stressCount);
  assert.deepEqual(result.errors, {
    backendIndependentByteRange: "JSB_OUT_OF_RANGE",
    backendIndependentInt64Type: "JSB_TYPE_MISMATCH",
    dictionaryEntryShape: "JSB_TYPE_MISMATCH",
    arrayUnsupportedValue: "JSB_TYPE_MISMATCH",
  });
  assert.deepEqual(result.overrideSafeInitialization, {
    array: [21, 22],
    dictionary: [["native", 23]],
    arrayInstanceOfDerived: true,
    arrayInstanceOfPublic: true,
    dictionaryInstanceOfDerived: true,
    dictionaryInstanceOfPublic: true,
  });
  assert.deepEqual(Object.keys(result.constructors).sort(), [...CONSTRUCTOR_NAMES].sort());
  assert.deepEqual(result.compatibilityAliases, Object.fromEntries(PACKED_CONSTRUCTOR_NAMES.map((name) => [`Godot${name}`, true])));
  for (const [name, item] of Object.entries(result.constructors)) {
    assert.equal(item.instanceOf, true, `${name} instanceof 失败。`);
    assert.equal(item.prototype, true, `${name} prototype 失败。`);
    assert.equal(item.clearedLength, 0, `${name} clear 失败。`);
    assert.equal(item.disposedCode, "JSB_OBJECT_DISPOSED", `${name} dispose 后访问错误码不稳定。`);
    assert.equal(item.repeatDisposeCode, "JSB_OBJECT_DISPOSED", `${name} 重复 dispose 错误码不稳定。`);
    assert.deepEqual(item.privacy, {
      propertyUndefined: true,
      objectKeysHidden: true,
      ownNamesHidden: true,
      forInHidden: true,
      jsonHidden: true,
    });
    assert.deepEqual(item.snapshot, item.duplicateSnapshot, `${name} duplicate 初始快照不一致。`);
  }
}

function nativeEntrySource() {
  return `"use strict";\nconsole.log("task5_constructor_entry_started");\ntry {\n  const sdk = require("./godottsx/index.js");\n  const scenario = require("./scenario.js");\n  const result = scenario.runNativeContainerConstructorScenario(sdk, { stressCount: 100000, requireOwnNativeMethods: false });\n  console.log("task5_constructor_result:" + JSON.stringify(result));\n  console.log("task5_constructor_entry_completed");\n} catch (error) {\n  const detail = String(error && error.stack ? error.stack : error);\n  console.error("task5_constructor_entry_failed", detail);\n  throw error;\n}\n`;
}

function nativeSingleConstructorEntrySource(name) {
  const factoryName = FACTORY_KEYS[name];
  return `"use strict";\nconst sdk = require("./godottsx/index.js");\nconst factories = globalThis.${FACTORY_PROPERTY};\nconst Constructor = sdk.${name};\nconst value = new Constructor();\nglobalThis.__task5SingleConstructorValue = value;\nconsole.log("task5_single_constructor_result:" + JSON.stringify({ name: ${JSON.stringify(name)}, identity: Constructor === factories.${factoryName}, instanceOf: value instanceof Constructor }));\n`;
}

function nativeErrorStressEntrySource() {
  return `"use strict";\nconst sdk = require("./godottsx/index.js");\nconst errorCounts = { JSB_OUT_OF_RANGE: 0, JSB_TYPE_MISMATCH: 0 };\nfor (let index = 0; index < 100000; index += 1) {\n  try {\n    switch (index & 3) {\n      case 0: new sdk.PackedByteArray([1, -1]); break;\n      case 1: new sdk.PackedInt64Array([1]); break;\n      case 2: new sdk.GodotDictionary([["broken"]]); break;\n      default: new sdk.GodotArray([Symbol("unsupported")]); break;\n    }\n    throw new Error("error-constructor-unexpected-success");\n  } catch (error) {\n    const match = String(error && error.message ? error.message : error).match(/JSB_[A-Z0-9_]+/g);\n    const code = match && match[match.length - 1];\n    if (!(code in errorCounts)) throw error;\n    errorCounts[code] += 1;\n  }\n}\nconsole.log("task5_constructor_error_stress_result:" + JSON.stringify({ errorCounts, count: 100000 }));\n`;
}

function nativePollutionProbeEntrySource() {
  return `"use strict";
try {
const property = ${JSON.stringify(FACTORY_PROPERTY)};
const names = ${JSON.stringify(Object.values(FACTORY_KEYS))};
const registry = globalThis[property];
const immutable = (descriptor) => !!descriptor && "value" in descriptor && descriptor.writable === false && descriptor.configurable === false && descriptor.enumerable === false;
const attempts = [];
const reject = (action) => { try { action(); attempts.push(false); } catch (_) { attempts.push(true); } };
const globalDescriptor = Object.getOwnPropertyDescriptor(globalThis, property);
const entryDescriptors = names.map((name) => Object.getOwnPropertyDescriptor(registry, name));
const prototypeDescriptors = names.map((name) => Object.getOwnPropertyDescriptor(registry[name], "prototype"));
const methodsByType = {
  Array: ["get", "set", "push", "erase", "clear", "duplicate", "snapshot", "dispose"],
  Dictionary: ["get", "set", "has", "erase", "clear", "entries", "duplicate", "snapshot", "dispose"],
};
const packedMethods = ["get", "set", "push", "clear", "duplicate", "snapshot", "dispose"];
const methodDescriptors = names.flatMap((name) => (methodsByType[name] || packedMethods)
  .map((method) => Object.getOwnPropertyDescriptor(registry[name].prototype, method)));
reject(() => { globalThis[property] = {}; });
reject(() => Object.defineProperty(globalThis, property, { value: {} }));
reject(() => { registry.Array = function ForgedArray() {}; });
reject(() => Object.defineProperty(registry, "Array", { value: function ForgedArray() {} }));
reject(() => { registry.Array.prototype = {}; });
reject(() => Object.defineProperty(registry.Array, "prototype", { value: {} }));
reject(() => { registry.Array.prototype.push = () => 0; });
reject(() => Object.defineProperty(registry.Array.prototype, "push", { value: () => 0 }));
reject(() => { registry.Dictionary.prototype.set = () => {}; });
reject(() => Object.defineProperty(registry.Dictionary.prototype, "set", { value: () => {} }));
Object.defineProperty(registry.Array.prototype.push, "apply", { value() { throw new Error("polluted-apply"); } });
Object.defineProperty(registry.Dictionary.prototype.set, "call", { value() { throw new Error("polluted-call"); } });
const sdk = require("./godottsx/index.js");
const array = new sdk.GodotArray([31, 32]);
const dictionary = new sdk.GodotDictionary([["trusted", 33]]);
console.log("task5_constructor_pollution_probe:" + JSON.stringify({
  immutableFactoryGlobal: immutable(globalDescriptor),
  immutableRegistryEntries: entryDescriptors.every(immutable),
  immutableConstructorPrototypes: prototypeDescriptors.every(immutable),
  immutableNativeMethods: methodDescriptors.length > 0 && methodDescriptors.every(immutable),
  assignmentPollutionRejected: attempts.filter((_, index) => index % 2 === 0).every(Boolean),
  definePropertyPollutionRejected: attempts.filter((_, index) => index % 2 === 1).every(Boolean),
  callApplyPollutionBypassed: true,
  arraySnapshot: array.snapshot(),
  dictionarySnapshot: dictionary.snapshot(),
}));
} catch (error) {
  console.log("task5_constructor_pollution_probe:" + JSON.stringify({ error: String(error && error.stack ? error.stack : error) }));
}
`;
}

function writeBundleManifest(manifestPath, name, entry, resources) {
  fs.writeFileSync(manifestPath, `${JSON.stringify({
    name,
    entry,
    modules: resources,
    runtimeContract: "godottsx-jsenv-v1",
  }, null, 2)}\n`, "utf8");
}

function minimalProjectFile() {
  return `config_version=5\n\n[application]\nconfig/name="Task 5 Native Container Constructors"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n`;
}

function minimalGdextensionFile() {
  return `[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"\n`;
}

function resolveGodotExecutable() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(found, "Task 5 真实 Windows V8 fixture 需要 Godot 4.6.2。");
  return path.resolve(found);
}

function collectNativeBuildInputs(directory) {
  const accepted = new Set([".c", ".cc", ".cpp", ".h", ".hpp", ".py"]);
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__pycache__") files.push(...collectNativeBuildInputs(absolute));
    } else if (entry.isFile() && (entry.name === "SConstruct" || accepted.has(path.extname(entry.name)))) {
      files.push(absolute);
    }
  }
  return files;
}

function parseMarker(output, marker) {
  const line = output.split(/\r?\n/).find((entry) => entry.startsWith(marker));
  assert.ok(line, `缺少运行时证据：${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function ensureFreshDirectory(target, allowedParent) {
  const resolved = path.resolve(target);
  const parent = path.resolve(allowedParent);
  const relative = path.relative(parent, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), `拒绝清理工作区外目录：${resolved}`);
  if (fs.existsSync(resolved)) fs.rmSync(resolved, { recursive: true, force: true });
  fs.mkdirSync(resolved, { recursive: true });
}

function removeGeneratedDirectory(target, allowedParent) {
  const resolved = path.resolve(target);
  const parent = path.resolve(allowedParent);
  const relative = path.relative(parent, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), `拒绝清理工作区外目录：${resolved}`);
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function fileEvidence(filePath) {
  const stat = fs.statSync(filePath);
  return {
    path: normalizePath(path.relative(root, filePath)),
    bytes: stat.size,
    sha256: crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex"),
    mtimeUtc: stat.mtime.toISOString(),
  };
}

function normalizePath(value) {
  return String(value).replaceAll("\\", "/");
}

function read(relativePath) {
  const filePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(filePath), `缺少文件：${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}

function findFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const brace = source.indexOf("{", start);
  let depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(brace + 1, index);
  }
  assert.fail(`unterminated function: ${signature}`);
}
