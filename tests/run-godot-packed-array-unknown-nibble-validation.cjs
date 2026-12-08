#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const UNKNOWN_NIBBLES = [11, 12, 13, 14];
const TEST_OVERRIDE_AUTH_ENV = "GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH";
const TEST_OVERRIDE_FILE_ENV = "GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE";
const TEST_OVERRIDE_AUTHORIZATION = "godottsx-packed-array-unknown-nibble-v1";
const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const generatedRoot = path.join(root, ".generated-checks", "godot-packed-array-unknown-nibble");
const sourceDir = path.join(generatedRoot, "runtime-source");
const outputDir = path.join(projectPath, ".generated-checks", "godot-packed-array-unknown-nibble");
const unauthorizedSourceDir = path.join(generatedRoot, "unauthorized-runtime-source");
const unauthorizedOutputDir = path.join(projectPath, ".generated-checks", "godot-packed-array-unknown-nibble-unauthorized");
const registry = readJson(".generated/godot-full-api-registry/godot-full-api-registry.json");
const manifest = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const typedSource = read("js-core/generated/godot.typed.generated.ts");

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");
const plan = buildPlan(registry, manifest, typedSource);
assert.deepEqual(plan.cases.map((item) => item.nibble), UNKNOWN_NIBBLES);

resetDirectory(generatedRoot, path.join(root, ".generated-checks"));
const bundlePath = buildFixtureBundle(
  emitFixtureSource(plan),
  sourceDir,
  outputDir,
  "godot-packed-array-unknown-nibble",
  plan,
);
const unauthorizedBundlePath = buildFixtureBundle(
  emitUnauthorizedFixtureSource(plan),
  unauthorizedSourceDir,
  unauthorizedOutputDir,
  "godot-packed-array-unknown-nibble-unauthorized",
  plan,
);
const planPath = path.join(generatedRoot, "runtime-plan.json");
fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
const overridePath = path.join(generatedRoot, "godottsx-packed-array-signature-overrides.json");
fs.writeFileSync(overridePath, `${JSON.stringify({
  schemaVersion: "godottsx-test-packed-array-signature-overrides-v1",
  authorization: TEST_OVERRIDE_AUTHORIZATION,
  overrides: plan.injections,
}, null, 2)}\n`, "utf8");

const godot = resolveGodot();
const debugDir = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug");
const quickjsDll = path.join(debugDir, "godottsx_runtime.dll");
const v8Dll = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug-v8", "godottsx_runtime.dll");
assert.ok(fs.existsSync(quickjsDll), "missing QuickJS debug runtime");
assert.ok(fs.existsSync(v8Dll), "missing V8 debug runtime");
const backupDll = path.join(generatedRoot, "quickjs-runtime-backup.dll");
fs.copyFileSync(quickjsDll, backupDll);

const failures = [];
try {
  for (const engine of ["quickjs-ng", "v8"]) {
    if (engine === "v8") fs.copyFileSync(v8Dll, quickjsDll);
    for (const scenario of [
      {
        mode: "unauthorized",
        bundlePath: unauthorizedBundlePath,
        marker: `packed_array_test_seam_unauthorized_passed:${engine}`,
        authorized: false,
      },
      {
        mode: "authorized",
        bundlePath,
        marker: `packed_array_unknown_nibble_validation_passed:${engine}`,
        authorized: true,
      },
    ]) {
      const userHome = path.join(generatedRoot, "godot-user-home", engine, scenario.mode);
      resetDirectory(userHome, path.join(generatedRoot, "godot-user-home"));
      fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
      const childEnv = {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        [TEST_OVERRIDE_FILE_ENV]: overridePath,
      };
      if (scenario.authorized) childEnv[TEST_OVERRIDE_AUTH_ENV] = TEST_OVERRIDE_AUTHORIZATION;
      else delete childEnv[TEST_OVERRIDE_AUTH_ENV];
      const result = childProcess.spawnSync(godot, [
        "--headless",
        "--path", projectPath,
        "--script", "res://tests/headless_packed_array_unknown_nibble_validation.gd",
        "--quit-after", "300",
        "--", engine, planPath, scenario.bundlePath, scenario.mode,
      ], {
        cwd: root,
        env: childEnv,
        encoding: "utf8",
        timeout: 300000,
        windowsHide: true,
      });
      process.stdout.write(result.stdout || "");
      process.stderr.write(result.stderr || "");
      if (result.error) throw result.error;
      const output = `${result.stdout || ""}${result.stderr || ""}`;
      if (result.status !== 0 || /ObjectDB instances leaked|Leaked instance:/.test(output) ||
          !output.includes(scenario.marker)) {
        failures.push({ engine, mode: scenario.mode, status: result.status, output });
      }
    }
  }
} finally {
  restoreWithRetry(backupDll, quickjsDll);
}
assert.deepEqual(failures, [], `unknown nibble runtime failures: ${JSON.stringify(failures)}`);
console.log("Godot QuickJS/V8 PackedArray unknown nibble validation passed.");

function buildPlan(apiRegistry, typedManifest, generatedSource) {
  const numericTypes = new Set(["PackedByteArray", "PackedInt32Array", "PackedInt64Array", "PackedFloat32Array", "PackedFloat64Array"]);
  const readonlyTypes = new Set(["PackedStringArray", "PackedVector2Array", "PackedVector3Array", "PackedVector4Array", "PackedColorArray"]);
  const numeric = collectCandidates(apiRegistry, typedManifest, generatedSource, numericTypes);
  const readonly = collectCandidates(apiRegistry, typedManifest, generatedSource, readonlyTypes);
  assert.ok(numeric.length >= UNKNOWN_NIBBLES.length, "real registry needs four numeric PackedArray setter/property candidates");
  assert.ok(readonly.length >= UNKNOWN_NIBBLES.length, "real registry needs four readonly PackedArray setter candidates");
  const cases = UNKNOWN_NIBBLES.map((nibble, index) => ({
    nibble,
    numeric: { ...numeric[index], handleKey: `unknown-${nibble}-numeric` },
    readonly: { ...readonly[index], handleKey: `unknown-${nibble}-readonly` },
  }));
  return {
    apiSource: apiRegistry.apiSource,
    diagnosticSetMetaMethodId: Number(typedManifest.classes?.Object?.methods?.set_meta?.methodId),
    cases,
    injections: cases.flatMap((item) => [
      { kind: "method", classId: item.numeric.classId, memberId: item.numeric.methodId, value: item.nibble },
      { kind: "method", classId: item.readonly.classId, memberId: item.readonly.methodId, value: item.nibble },
      { kind: "property", classId: item.numeric.classId, memberId: item.numeric.propertyId, value: item.nibble },
    ]),
    targets: cases.flatMap((item) => [item.numeric, item.readonly]).map((item) => ({
      className: item.className,
      handleKey: item.handleKey,
    })),
  };
}

function collectCandidates(apiRegistry, typedManifest, generatedSource, acceptedTypes) {
  const candidates = [];
  for (const cls of apiRegistry.classes || []) {
    if (!cls.isInstantiable || cls.isAbstract) continue;
    const classManifest = typedManifest.classes?.[cls.name];
    if (!classManifest) continue;
    for (const property of cls.properties || []) {
      if (!acceptedTypes.has(property.type) || !property.setter || !property.getter) continue;
      const setter = (cls.methods || []).find((method) => method.name === property.setter &&
        method.isStatic !== true && (method.arguments || []).length === 1 && method.arguments[0].type === property.type);
      const getter = (cls.methods || []).find((method) => method.name === property.getter &&
        method.isStatic !== true && (method.arguments || []).length === 0 && method.returnType === property.type);
      const methodId = classManifest.methods?.[setter?.name]?.methodId;
      const propertyId = classManifest.properties?.[property.name]?.propertyId;
      if (!setter || !getter || !Number.isFinite(methodId) || !Number.isFinite(propertyId)) continue;
      candidates.push({
        className: cls.name,
        classId: Number(classManifest.classId),
        type: property.type,
        methodId: Number(methodId),
        propertyId: Number(propertyId),
        setterPublicName: generatedMethodPublicName(generatedSource, cls.name, setter.name),
        getterPublicName: generatedMethodPublicName(generatedSource, cls.name, getter.name),
        propertyPublicName: generatedPropertyPublicName(generatedSource, cls.name, property.name),
      });
    }
  }
  candidates.sort((left, right) => left.className.localeCompare(right.className) || left.propertyId - right.propertyId);
  return candidates;
}

function emitFixtureSource(runtimePlan) {
  const definitions = packedDefinitions();
  const lines = [
    'import * as sdk from "godottsx/godot";',
    'declare global { var __godottsxNativeBundleManifest: { hostHandle: sdk.TypedObjectHandle; targetHandles: Record<string, sdk.TypedObjectHandle> }; }',
    'const manifest = globalThis.__godottsxNativeBundleManifest;',
    'new sdk.GodotTypedApi();',
    'const host = new sdk.Object(manifest.hostHandle);',
    'function assert(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }',
    'function valueKey(value: unknown): string { if (typeof value === "bigint") return `${value}n`; if (value && typeof value === "object") { const record = value as Record<string, unknown>; return ["x", "y", "z", "w", "r", "g", "b", "a"].filter((key) => key in record).map((key) => `${key}:${String(record[key])}`).join(","); } return String(value); }',
    'function packedKey(value: { readonly length: number; get(index: number): unknown }): string { const items: string[] = []; for (let index = 0; index < value.length; index += 1) items.push(valueKey(value.get(index))); return items.join("|"); }',
    'function expectTypeMismatch(operation: () => unknown, code: string): void { let message = ""; try { operation(); } catch (error) { message = String(error instanceof Error ? error.message : error); } assert(message.includes("JSB_TYPE_MISMATCH"), `${code}:${message}`); }',
    'try {',
  ];
  for (const item of runtimePlan.cases) {
    const numeric = item.numeric;
    const readonly = item.readonly;
    const numericDefinition = definitions.get(numeric.type);
    const readonlyDefinition = definitions.get(readonly.type);
    assert.ok(numericDefinition && readonlyDefinition);
    const suffix = String(item.nibble);
    lines.push(`host.setMeta("packed_unknown_nibble_stage", "nibble-${suffix}");`);
    lines.push(`const numeric${suffix} = new sdk.${numeric.className}(manifest.targetHandles[${JSON.stringify(numeric.handleKey)}]);`);
    lines.push(`const readonly${suffix} = new sdk.${readonly.className}(manifest.targetHandles[${JSON.stringify(readonly.handleKey)}]);`);
    lines.push(`host.setMeta("packed_unknown_nibble_actual_ids", String((numeric${suffix} as unknown as { typedClassId?: unknown }).typedClassId) + ":${numeric.methodId}");`);
    lines.push(`const numericBefore${suffix} = packedKey(numeric${suffix}.${numeric.getterPublicName}());`);
    lines.push(`const numericLive${suffix} = host.getMeta(${JSON.stringify(`live_${numeric.type}`)}) as sdk.${numeric.type};`);
    lines.push(`const numericSnapshot${suffix}: ${numericDefinition.type} = ${numericDefinition.value};`);
    lines.push(`const rawNumeric${suffix} = (globalThis as unknown as { __godottsxTypedGodot: { wrap(classId: number, handle: sdk.TypedObjectHandle): { __godottsxCallById(methodId: number, value: unknown): unknown } } }).__godottsxTypedGodot.wrap(${numeric.classId}, manifest.targetHandles[${JSON.stringify(numeric.handleKey)}]);`);
    lines.push(`expectTypeMismatch(() => rawNumeric${suffix}.__godottsxCallById(${numeric.methodId}, numericLive${suffix}), "nibble-${suffix}:raw-method-live");`);
    lines.push(`expectTypeMismatch(() => numeric${suffix}.${numeric.setterPublicName}(numericLive${suffix}), "nibble-${suffix}:method-live");`);
    lines.push(`assert(packedKey(numeric${suffix}.${numeric.getterPublicName}()) === numericBefore${suffix}, "nibble-${suffix}:method-live-zero-side-effect");`);
    lines.push(`expectTypeMismatch(() => numeric${suffix}.${numeric.setterPublicName}(numericSnapshot${suffix}), "nibble-${suffix}:method-typed-array");`);
    lines.push(`assert(packedKey(numeric${suffix}.${numeric.getterPublicName}()) === numericBefore${suffix}, "nibble-${suffix}:method-typed-array-zero-side-effect");`);
    lines.push(`expectTypeMismatch(() => { (numeric${suffix} as unknown as Record<string, unknown>)[${JSON.stringify(numeric.propertyPublicName)}] = numericLive${suffix}; }, "nibble-${suffix}:property-live");`);
    lines.push(`assert(packedKey(numeric${suffix}.${numeric.getterPublicName}()) === numericBefore${suffix}, "nibble-${suffix}:property-live-zero-side-effect");`);
    lines.push(`const readonlyBefore${suffix} = packedKey(readonly${suffix}.${readonly.getterPublicName}());`);
    lines.push(`const readonlyLive${suffix} = host.getMeta(${JSON.stringify(`live_${readonly.type}`)}) as sdk.${readonly.type};`);
    lines.push(`const readonlySnapshot${suffix}: ${readonlyDefinition.type} = ${readonlyDefinition.value};`);
    lines.push(`expectTypeMismatch(() => readonly${suffix}.${readonly.setterPublicName}(readonlyLive${suffix}), "nibble-${suffix}:readonly-method-live");`);
    lines.push(`assert(packedKey(readonly${suffix}.${readonly.getterPublicName}()) === readonlyBefore${suffix}, "nibble-${suffix}:readonly-method-live-zero-side-effect");`);
    lines.push(`expectTypeMismatch(() => readonly${suffix}.${readonly.setterPublicName}(readonlySnapshot${suffix}), "nibble-${suffix}:method-readonly-array");`);
    lines.push(`assert(packedKey(readonly${suffix}.${readonly.getterPublicName}()) === readonlyBefore${suffix}, "nibble-${suffix}:method-readonly-array-zero-side-effect");`);
  }
  lines.push('host.setMeta("packed_unknown_nibble_pass_count", 1);');
  lines.push('} catch (error) { host.setMeta("packed_unknown_nibble_failure", String(error instanceof Error ? error.message : error)); throw error; }');
  return `${lines.join("\n")}\n`;
}

function emitUnauthorizedFixtureSource(runtimePlan) {
  const target = runtimePlan.cases[0].numeric;
  return [
    'import * as sdk from "godottsx/godot";',
    'declare global { var __godottsxNativeBundleManifest: { hostHandle: sdk.TypedObjectHandle; targetHandles: Record<string, sdk.TypedObjectHandle> }; }',
    'const manifest = globalThis.__godottsxNativeBundleManifest;',
    'new sdk.GodotTypedApi();',
    'const host = new sdk.Object(manifest.hostHandle);',
    'function assert(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }',
    `const target = new sdk.${target.className}(manifest.targetHandles[${JSON.stringify(target.handleKey)}]);`,
    `const live = host.getMeta(${JSON.stringify(`live_${target.type}`)}) as sdk.${target.type};`,
    `target.${target.setterPublicName}(live);`,
    'host.setMeta("packed_unknown_nibble_unauthorized_pass_count", 1);',
    '',
  ].join("\n");
}

function buildFixtureBundle(fixtureSource, fixtureSourceDir, fixtureOutputDir, bundleName, runtimePlan) {
  resetDirectory(fixtureSourceDir, generatedRoot);
  resetDirectory(fixtureOutputDir, path.join(projectPath, ".generated-checks"));
  const transpiled = ts.transpileModule(fixtureSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.join(fixtureSourceDir, "entry.ts"),
    reportDiagnostics: true,
  });
  const transpileError = (transpiled.diagnostics || []).find((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(transpileError, undefined, transpileError ? ts.flattenDiagnosticMessageText(transpileError.messageText, "\n") : "");
  const runtimeJavaScript = [
    '"use strict";',
    `const __task5DiagnosticHost = globalThis.__godottsxTypedGodot.wrap(1000, globalThis.__godottsxNativeBundleManifest.hostHandle);`,
    "try {",
    transpiled.outputText.replace(/^"use strict";\s*/, "").replace(/\bObject\.defineProperty\(exports,/, "globalThis.Object.defineProperty(exports,"),
    "} catch (__task5EntryError) {",
    `  try { __task5DiagnosticHost.__godottsxCallById(${runtimePlan.diagnosticSetMetaMethodId}, "packed_unknown_nibble_failure", String(__task5EntryError && __task5EntryError.message ? __task5EntryError.message : __task5EntryError)); } catch (_) {}`,
    "  throw __task5EntryError;",
    "}",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(fixtureSourceDir, "entry.js"), runtimeJavaScript, "utf8");
  const resources = buildMiniGameJsResources({ root, sourceDir: fixtureSourceDir, outputDir: fixtureOutputDir }).resources;
  const resultPath = path.join(fixtureOutputDir, "godottsx.bundle.json");
  fs.writeFileSync(resultPath, `${JSON.stringify({
    name: bundleName,
    entry: "entry.js",
    modules: resources,
    runtimeContract: "godottsx-jsenv-v1",
  }, null, 2)}\n`, "utf8");
  return resultPath;
}

function packedDefinitions() {
  return new Map([
    ["PackedByteArray", { type: "Uint8Array", value: "new Uint8Array([11, 12])" }],
    ["PackedInt32Array", { type: "Int32Array", value: "new Int32Array([11, 12])" }],
    ["PackedInt64Array", { type: "BigInt64Array", value: "new BigInt64Array([11n, 12n])" }],
    ["PackedFloat32Array", { type: "Float32Array", value: "new Float32Array([1.25, 2.5])" }],
    ["PackedFloat64Array", { type: "Float64Array", value: "new Float64Array([1.5, 2.75])" }],
    ["PackedStringArray", { type: "readonly string[]", value: '["alpha", "beta"] as const' }],
    ["PackedVector2Array", { type: "readonly sdk.Vector2[]", value: "[new sdk.Vector2(1, 2)]" }],
    ["PackedVector3Array", { type: "readonly sdk.Vector3[]", value: "[new sdk.Vector3(1, 2, 3)]" }],
    ["PackedVector4Array", { type: "readonly sdk.Vector4[]", value: "[new sdk.Vector4(1, 2, 3, 4)]" }],
    ["PackedColorArray", { type: "readonly sdk.Color[]", value: "[new sdk.Color(0.1, 0.2, 0.3, 0.4)]" }],
  ]);
}

function generatedMethodPublicName(source, className, methodName) {
  const markerIndex = source.indexOf(`GODOT_TYPED_METHOD_IDS[${JSON.stringify(`${className}.${methodName}`)}]`);
  assert.notEqual(markerIndex, -1, `generated facade is missing ${className}.${methodName}`);
  const signatures = [...source.slice(0, markerIndex).matchAll(/^  ([A-Za-z_$][\w$]*)\([^\n]*\)(?:: [^{\n]+)? \{$/gm)];
  assert.ok(signatures.length > 0);
  return signatures.at(-1)[1];
}

function generatedPropertyPublicName(source, className, propertyName) {
  const markerIndex = source.indexOf(`GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(`${className}.${propertyName}`)}]`);
  assert.notEqual(markerIndex, -1, `generated facade is missing property ${className}.${propertyName}`);
  const signatures = [...source.slice(0, markerIndex).matchAll(/^  get ([A-Za-z_$][\w$]*)\(\):[^\n]+ \{$/gm)];
  assert.ok(signatures.length > 0);
  return signatures.at(-1)[1];
}

function resolveGodot() {
  const candidates = [
    process.env.GODOT4_BIN,
    process.env.GODOT_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  const godot = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(godot, "missing Godot 4 executable for unknown nibble validation");
  return godot;
}

function resetDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`), `refusing to clear path outside ${resolvedParent}`);
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
}

function restoreWithRetry(source, destination) {
  let lastError;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      fs.copyFileSync(source, destination);
      return;
    } catch (error) {
      lastError = error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  throw lastError;
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
