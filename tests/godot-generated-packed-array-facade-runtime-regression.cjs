#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const generatedRoot = path.join(root, ".generated-checks", "godot-generated-packed-array-facade");
const typecheckDir = path.join(generatedRoot, "typecheck");
const sourceDir = path.join(generatedRoot, "runtime-source");
const outputDir = path.join(projectPath, ".generated-checks", "godot-generated-packed-array-facade");
const registry = readJson(".generated/godot-full-api-registry/godot-full-api-registry.json");
const typedSource = read("js-core/generated/godot.typed.generated.ts");

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");
const plan = buildRuntimePlan(registry, typedSource);
assert.equal(plan.cases.length, 9, "class facade plan must cover the nine PackedArray types present in class methods");
assert.equal(plan.builtinCase.type, "PackedVector4Array");
assert.equal(new Set([...plan.cases.map((item) => item.type), plan.builtinCase.type]).size, 10);

resetDirectory(generatedRoot, path.join(root, ".generated-checks"));
resetDirectory(outputDir, path.join(projectPath, ".generated-checks"));
fs.mkdirSync(typecheckDir, { recursive: true });
fs.mkdirSync(sourceDir, { recursive: true });

const fixtureSource = emitFixtureSource(plan);
fs.writeFileSync(path.join(typecheckDir, "entry.ts"), fixtureSource, "utf8");
fs.writeFileSync(path.join(typecheckDir, "tsconfig.json"), `${JSON.stringify({
  compilerOptions: {
    target: "ES2020",
    module: "ES2020",
    moduleResolution: "Node",
    lib: ["ES2020"],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    baseUrl: root,
    paths: {
      "godottsx/godot": ["js-core/index.ts"],
      "task5-full-sdk": ["js-core/generated/godot.full.generated.ts"],
    },
  },
  files: ["entry.ts"],
}, null, 2)}\n`, "utf8");

const tscResult = childProcess.spawnSync(process.execPath, [
  path.join(root, "node_modules", "typescript", "bin", "tsc"),
  "-p",
  path.join(typecheckDir, "tsconfig.json"),
], { cwd: root, encoding: "utf8", windowsHide: true });
if (tscResult.stdout) process.stdout.write(tscResult.stdout);
if (tscResult.stderr) process.stderr.write(tscResult.stderr);
assert.equal(tscResult.status, 0, "generated facade fixture must enforce the TypeScript property/inout boundaries");

const transpiled = ts.transpileModule(fixtureSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: path.join(typecheckDir, "entry.ts"),
  reportDiagnostics: true,
});
const transpileError = (transpiled.diagnostics || []).find((item) => item.category === ts.DiagnosticCategory.Error);
assert.equal(transpileError, undefined, transpileError ? ts.flattenDiagnosticMessageText(transpileError.messageText, "\n") : "");
const runtimeJavaScript = [
  '"use strict";',
  transpiled.outputText.replace(/^\"use strict\";\s*/, "").replace(/\bObject\.defineProperty\(exports,/, "globalThis.Object.defineProperty(exports,"),
  "",
].join("\n");
fs.writeFileSync(path.join(sourceDir, "entry.js"), runtimeJavaScript, "utf8");

const resources = buildMiniGameJsResources({ root, sourceDir, outputDir }).resources;
const planPath = path.join(generatedRoot, "runtime-plan.json");
const manifestPath = path.join(outputDir, "godottsx.bundle.json");
fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
fs.writeFileSync(manifestPath, `${JSON.stringify({
  name: "godot-generated-packed-array-facade",
  entry: "entry.js",
  modules: resources,
  runtimeContract: "godottsx-jsenv-v1",
}, null, 2)}\n`, "utf8");

const godot = resolveGodot();
const debugDir = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug");
const quickjsDll = path.join(debugDir, "godottsx_runtime.dll");
const v8Dll = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug-v8", "godottsx_runtime.dll");
assert.ok(fs.existsSync(quickjsDll), "missing QuickJS debug runtime");
assert.ok(fs.existsSync(v8Dll), "missing V8 debug runtime");
const backupDll = path.join(generatedRoot, "quickjs-runtime-backup.dll");
copyWithRetry(quickjsDll, backupDll);

try {
  for (const engine of ["v8"]) {
    if (engine === "v8") copyWithRetry(v8Dll, quickjsDll);
    const userHome = path.join(generatedRoot, "godot-user-home", engine);
    resetDirectory(userHome, path.join(generatedRoot, "godot-user-home"));
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const result = childProcess.spawnSync(godot, [
      "--headless",
      "--path", projectPath,
      "--script", "res://tests/headless_generated_packed_array_facade_validation.gd",
      "--quit-after", "300",
      "--", engine, planPath, manifestPath,
    ], {
      cwd: root,
      env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
      encoding: "utf8",
      timeout: 300000,
      windowsHide: true,
    });
    process.stdout.write(result.stdout || "");
    process.stderr.write(result.stderr || "");
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    assert.doesNotMatch(output, /ObjectDB instances leaked|Leaked instance:/);
    assert.match(output, new RegExp(`generated_packed_array_facade_validation_passed:${engine}`));
  }
} finally {
  copyWithRetry(backupDll, quickjsDll);
}

console.log("Godot Windows V8 generated PackedArray facade runtime regression passed.");

function buildRuntimePlan(apiRegistry, generatedSource) {
  const packedTypes = [
    "PackedByteArray",
    "PackedInt32Array",
    "PackedInt64Array",
    "PackedFloat32Array",
    "PackedFloat64Array",
    "PackedStringArray",
    "PackedVector2Array",
    "PackedVector3Array",
    "PackedVector4Array",
    "PackedColorArray",
  ];
  const classCases = [];
  for (const packedType of packedTypes.filter((type) => type !== "PackedVector4Array")) {
    const candidates = [];
    for (const cls of apiRegistry.classes || []) {
      if (!cls.isInstantiable || cls.isAbstract) continue;
      for (const property of cls.properties || []) {
        if (property.type !== packedType || !property.setter || !property.getter) continue;
        const setter = (cls.methods || []).find((method) =>
          method.name === property.setter &&
          method.isStatic !== true &&
          (method.arguments || []).length === 1 &&
          method.arguments[0].type === packedType
        );
        const getter = (cls.methods || []).find((method) =>
          method.name === property.getter &&
          method.isStatic !== true &&
          (method.arguments || []).length === 0 &&
          method.returnType === packedType
        );
        if (!setter || !getter) continue;
        candidates.push({ cls, property, setter, getter });
      }
    }
    assert.ok(candidates.length > 0, `real registry has no constructible getter/setter facade case for ${packedType}`);
    candidates.sort((left, right) => Number(right.cls.isRefcounted) - Number(left.cls.isRefcounted));
    const selected = candidates[0];
    classCases.push({
      type: packedType,
      className: selected.cls.name,
      setterGodotName: selected.setter.name,
      setterPublicName: generatedMethodPublicName(generatedSource, selected.cls.name, selected.setter.name),
      getterGodotName: selected.getter.name,
      getterPublicName: generatedMethodPublicName(generatedSource, selected.cls.name, selected.getter.name),
      propertyGodotName: selected.property.name,
      propertyPublicName: generatedPropertyPublicName(generatedSource, selected.cls.name, selected.property.name),
    });
  }

  const builtinClass = (apiRegistry.builtinClasses || []).find((item) => item.name === "PackedVector4Array");
  assert.ok(builtinClass, "real registry is missing PackedVector4Array builtin facts");
  const builtinMethod = (builtinClass.methods || []).find((method) =>
    method.isStatic !== true &&
    method.isVararg !== true &&
    method.returnType === "void" &&
    (method.arguments || []).length === 1 &&
    method.arguments[0].type === builtinClass.name
  );
  assert.ok(builtinMethod, "real registry has no unary PackedVector4Array builtin consumer");

  const byteEncoder = (apiRegistry.utilityFunctions || []).find((fn) =>
    fn.returnType === "PackedByteArray" && (fn.arguments || []).length === 1 && fn.arguments[0].type === "Variant"
  );
  const byteDecoder = (apiRegistry.utilityFunctions || []).find((fn) =>
    fn.returnType === "Variant" && (fn.arguments || []).length === 1 && fn.arguments[0].type === "PackedByteArray"
  );
  assert.ok(byteEncoder && byteDecoder, "real registry must expose a reversible PackedByteArray utility pair");

  return {
    apiSource: apiRegistry.apiSource,
    cases: classCases,
    builtinCase: {
      type: builtinClass.name,
      className: builtinClass.name,
      methodName: builtinMethod.name,
    },
    utilityCase: {
      encoderName: byteEncoder.name,
      encoderPublicName: generatedUtilityPublicName(read("js-core/generated/godot.full.generated.ts"), byteEncoder.name),
      decoderName: byteDecoder.name,
      decoderPublicName: generatedUtilityPublicName(read("js-core/generated/godot.full.generated.ts"), byteDecoder.name),
    },
  };
}

function generatedMethodPublicName(source, className, methodName) {
  const marker = `GODOT_TYPED_METHOD_IDS[${JSON.stringify(`${className}.${methodName}`)}]`;
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `generated facade is missing ${className}.${methodName}`);
  const prefix = source.slice(0, markerIndex);
  const signatures = [...prefix.matchAll(/^  ([A-Za-z_$][\w$]*)\([^\n]*\)(?:: [^{\n]+)? \{$/gm)];
  assert.ok(signatures.length > 0, `cannot resolve generated public method for ${className}.${methodName}`);
  return signatures.at(-1)[1];
}

function generatedPropertyPublicName(source, className, propertyName) {
  const marker = `GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(`${className}.${propertyName}`)}]`;
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `generated facade is missing property ${className}.${propertyName}`);
  const prefix = source.slice(0, markerIndex);
  const signatures = [...prefix.matchAll(/^  get ([A-Za-z_$][\w$]*)\(\):[^\n]+ \{$/gm)];
  assert.ok(signatures.length > 0, `cannot resolve generated public property for ${className}.${propertyName}`);
  return signatures.at(-1)[1];
}

function generatedUtilityPublicName(source, functionName) {
  const marker = `GODOT_FULL_UTILITY_FUNCTION_IDS[${JSON.stringify(functionName)}]`;
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `generated full facade is missing utility ${functionName}`);
  const prefix = source.slice(0, markerIndex);
  const signatures = [...prefix.matchAll(/^  static ([A-Za-z_$][\w$]*)\([^\n]*\):[^\n]+ \{$/gm)];
  assert.ok(signatures.length > 0, `cannot resolve generated utility public name for ${functionName}`);
  return signatures.at(-1)[1];
}

function emitFixtureSource(runtimePlan) {
  const definitions = new Map([
    ["PackedByteArray", { type: "Uint8Array", value: "new Uint8Array([11, 12])", invalid: "new Int32Array([11, 12]) as unknown as Uint8Array" }],
    ["PackedInt32Array", { type: "Int32Array", value: "new Int32Array([-11, 12])", invalid: "new Float32Array([11, 12]) as unknown as Int32Array" }],
    ["PackedInt64Array", { type: "BigInt64Array", value: "new BigInt64Array([11n, -12n])", invalid: "new Float64Array([11, 12]) as unknown as BigInt64Array" }],
    ["PackedFloat32Array", { type: "Float32Array", value: "new Float32Array([1.25, -2.5])", invalid: "new Int32Array([1, 2]) as unknown as Float32Array" }],
    ["PackedFloat64Array", { type: "Float64Array", value: "new Float64Array([1.5, -2.75])", invalid: "new Uint8Array([1, 2]) as unknown as Float64Array" }],
    ["PackedStringArray", { type: "readonly string[]", value: "[\"alpha\", \"beta\"] as const", invalid: "[\"valid\", 17] as unknown as readonly string[]" }],
    ["PackedVector2Array", { type: "readonly sdk.Vector2[]", value: "[new sdk.Vector2(1, 2), new sdk.Vector2(3, 4)]", invalid: "[new sdk.Vector2(1, 2), 17] as unknown as readonly sdk.Vector2[]" }],
    ["PackedVector3Array", { type: "readonly sdk.Vector3[]", value: "[new sdk.Vector3(1, 2, 3), new sdk.Vector3(4, 5, 6)]", invalid: "[new sdk.Vector3(1, 2, 3), 17] as unknown as readonly sdk.Vector3[]" }],
    ["PackedVector4Array", { type: "readonly sdk.Vector4[]", value: "[new sdk.Vector4(1, 2, 3, 4), new sdk.Vector4(5, 6, 7, 8)]", invalid: "[new sdk.Vector4(1, 2, 3, 4), 17] as unknown as readonly sdk.Vector4[]" }],
    ["PackedColorArray", { type: "readonly sdk.Color[]", value: "[new sdk.Color(0.1, 0.2, 0.3, 0.4), new sdk.Color(0.5, 0.6, 0.7, 0.8)]", invalid: "[new sdk.Color(0.1, 0.2, 0.3, 0.4), 17] as unknown as readonly sdk.Color[]" }],
  ]);
  const lines = [
    'import * as sdk from "godottsx/godot";',
    'import type * as FullSdkTypes from "task5-full-sdk";',
    'declare function require(id: string): unknown;',
    'declare const console: { log(message: string): void; error(message: string): void };',
    'const full = require("./godottsx/generated/godot.full.generated.js") as typeof FullSdkTypes;',
    'const fullIds = require("./godottsx/generated/godot.full.ids.js") as { GODOT_FULL_BUILTIN_CLASS_IDS: Record<string, string>; GODOT_FULL_BUILTIN_METHOD_IDS: Record<string, string> };',
    'new sdk.GodotTypedApi();',
    'function assert(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }',
    'function valueKey(value: unknown): string {',
    '  if (typeof value === "bigint") return `${value}n`;',
    '  if (value && typeof value === "object") {',
    '    const record = value as Record<string, unknown>;',
    '    return ["x", "y", "z", "w", "r", "g", "b", "a"].filter((key) => key in record).map((key) => `${key}:${String(record[key])}`).join(",");',
    '  }',
    '  return String(value);',
    '}',
    'function packedKey(value: { readonly length: number; get(index: number): unknown }): string {',
    '  const items: string[] = [];',
    '  for (let index = 0; index < value.length; index += 1) items.push(valueKey(value.get(index)));',
    '  return items.join("|");',
    '}',
    'function expectTypeMismatch(operation: () => unknown, code: string): void {',
    '  let message = "";',
    '  try { operation(); } catch (error) { message = String(error instanceof Error ? error.message : error); }',
    '  assert(message.includes("JSB_TYPE_MISMATCH"), `${code}:${message}`);',
    '}',
    'let fixtureStage = "get-singleton";',
  ];

  lines.push('try {');
  lines.push('const host = new sdk.Node3D();');
  lines.push('fixtureStage = "host-ready";');

  for (const item of runtimePlan.cases) {
    const definition = definitions.get(item.type);
    assert.ok(definition, `missing fixture value definition for ${item.type}`);
    const shortName = item.type.replace(/^Packed/, "").replace(/Array$/, "");
    const target = `target${shortName}`;
    const snapshot = `snapshot${shortName}`;
    const invalid = `invalid${shortName}`;
    const live = `live${shortName}`;
    lines.push(`fixtureStage = ${JSON.stringify(`target:${item.type}`)};`);
    lines.push(`const ${target} = new sdk.${item.className}();`);
    lines.push(`const ${snapshot}: ${definition.type} = ${definition.value};`);
    lines.push(`const ${invalid}: ${definition.type} = ${definition.invalid};`);
    lines.push(`fixtureStage = ${JSON.stringify(`${item.type}:ordinary-snapshot`)};`);
    lines.push(`host.setMeta("generated_packed_facade_stage", ${JSON.stringify(`${item.type}:ordinary-snapshot`)});`);
    lines.push(`${target}.${item.setterPublicName}(${snapshot});`);
    lines.push(`const ${live} = new sdk.Godot${item.type}(${definition.value});`);
    lines.push(`fixtureStage = ${JSON.stringify(`${item.type}:live-wrapper`)};`);
    lines.push(`host.setMeta("generated_packed_facade_stage", ${JSON.stringify(`${item.type}:live-wrapper`)});`);
    lines.push(`${target}.${item.setterPublicName}(${live});`);
    lines.push(`const beforeInvalid${shortName} = packedKey(${target}.${item.getterPublicName}());`);
    lines.push(`fixtureStage = ${JSON.stringify(`${item.type}:invalid-input`)};`);
    lines.push(`host.setMeta("generated_packed_facade_stage", ${JSON.stringify(`${item.type}:invalid-input`)});`);
    lines.push(`expectTypeMismatch(() => ${target}.${item.setterPublicName}(${invalid}), ${JSON.stringify(`${item.type}:invalid-input`)});`);
    lines.push(`assert(packedKey(${target}.${item.getterPublicName}()) === beforeInvalid${shortName}, ${JSON.stringify(`${item.type}:invalid-zero-side-effect`)});`);
  }

  for (const item of runtimePlan.cases) {
    const shortName = item.type.replace(/^Packed/, "").replace(/Array$/, "");
    const target = `target${shortName}`;
    const snapshot = `snapshot${shortName}`;
    lines.push('if (false) {');
    lines.push('  // @ts-expect-error PackedArray property setters accept live wrappers only.');
    lines.push(`  ${target}.${item.propertyPublicName} = ${snapshot};`);
    lines.push('}');
  }

  const propertyCase = runtimePlan.cases[0];
  const propertyShort = propertyCase.type.replace(/^Packed/, "").replace(/Array$/, "");
  lines.push('fixtureStage = "property-native-accessor";');
  lines.push('host.setMeta("generated_packed_facade_stage", "property-native-accessor");');
  lines.push('fixtureStage = "property-native-accessor:prototype";');
  lines.push(`const propertyPrototype = Object.getPrototypeOf(target${propertyShort}) as object | null;`);
  lines.push(`assert(propertyPrototype !== null, "property-native-accessor:prototype");`);
  lines.push('fixtureStage = "property-native-accessor:descriptor";');
  lines.push(`const propertyDescriptor = Object.getOwnPropertyDescriptor(propertyPrototype, ${JSON.stringify(propertyCase.propertyPublicName)});`);
  lines.push(`assert(propertyDescriptor !== undefined, "property-native-accessor:descriptor");`);
  lines.push('fixtureStage = "property-native-accessor:getter";');
  lines.push(`assert(typeof propertyDescriptor.get === "function", "property-native-accessor:getter");`);
  lines.push('fixtureStage = "property-native-accessor:setter";');
  lines.push(`assert(typeof propertyDescriptor.set === "function", "property-native-accessor:setter");`);
  lines.push('fixtureStage = "property-native-accessor:pre-shadow";');
  lines.push(`assert(!Object.prototype.hasOwnProperty.call(target${propertyShort}, ${JSON.stringify(propertyCase.propertyPublicName)}), "property-native-accessor:pre-shadow");`);
  lines.push('fixtureStage = "property-native-accessor:live-push";');
  lines.push(`live${propertyShort}.push(live${propertyShort}.get(0));`);
  lines.push('fixtureStage = "property-live-wrapper";');
  lines.push(`target${propertyShort}.${propertyCase.propertyPublicName} = live${propertyShort};`);
  lines.push('fixtureStage = "property-native-accessor:post-shadow";');
  lines.push(`assert(!Object.prototype.hasOwnProperty.call(target${propertyShort}, ${JSON.stringify(propertyCase.propertyPublicName)}), "property-native-accessor:post-shadow");`);
  lines.push('fixtureStage = "property-live-wrapper:compare";');
  lines.push(`assert(packedKey(target${propertyShort}.${propertyCase.getterPublicName}()) === packedKey(live${propertyShort}), "property-live-wrapper");`);
  lines.push('host.setMeta("generated_packed_facade_stage", "property-snapshot-rejected");');
  lines.push(`const beforeProperty = packedKey(target${propertyShort}.${propertyCase.getterPublicName}());`);
  lines.push(`expectTypeMismatch(() => { (target${propertyShort} as unknown as Record<string, unknown>)[${JSON.stringify(propertyCase.propertyPublicName)}] = snapshot${propertyShort}; }, "property-snapshot-rejected");`);
  lines.push(`assert(packedKey(target${propertyShort}.${propertyCase.getterPublicName}()) === beforeProperty, "property-snapshot-zero-side-effect");`);

  const inoutCase = runtimePlan.cases[0];
  const inoutShort = inoutCase.type.replace(/^Packed/, "").replace(/Array$/, "");
  lines.push('host.setMeta("generated_packed_facade_stage", "inout-live");');
  lines.push(`const inoutOutcome = target${inoutShort}.${inoutCase.setterPublicName}(sdk.inout(live${inoutShort}));`);
  lines.push(`assert(sdk.isCallOutcome(inoutOutcome), ${JSON.stringify(`${inoutCase.type}:inout-live-outcome`)});`);
  lines.push(`assert(inoutOutcome.mutationCount === 1, ${JSON.stringify(`${inoutCase.type}:inout-live-mutation-count`)});`);
  lines.push(`assert(inoutOutcome.args[0] === live${inoutShort}, ${JSON.stringify(`${inoutCase.type}:inout-live-identity`)});`);
  lines.push(`assert(packedKey(target${inoutShort}.${inoutCase.getterPublicName}()) === packedKey(live${inoutShort}), ${JSON.stringify(`${inoutCase.type}:inout-live-value`)});`);
  lines.push('if (false) {');
  lines.push('  // @ts-expect-error inout snapshots must never satisfy live wrapper overloads.');
  lines.push(`  target${inoutShort}.${inoutCase.setterPublicName}(sdk.inout(snapshot${inoutShort}));`);
  lines.push('}');
  lines.push(`const beforeInoutSnapshot = packedKey(target${inoutShort}.${inoutCase.getterPublicName}());`);
  lines.push('host.setMeta("generated_packed_facade_stage", "inout-snapshot-rejected");');
  lines.push(`expectTypeMismatch(() => (target${inoutShort}.${inoutCase.setterPublicName} as unknown as (value: unknown) => unknown)(sdk.inout(snapshot${inoutShort})), "inout-snapshot-rejected");`);
  lines.push(`assert(packedKey(target${inoutShort}.${inoutCase.getterPublicName}()) === beforeInoutSnapshot, "inout-snapshot-zero-side-effect");`);

  const vector4 = definitions.get("PackedVector4Array");
  lines.push('fixtureStage = "PackedVector4Array:builtin";');
  lines.push('host.setMeta("generated_packed_facade_stage", "PackedVector4Array:builtin");');
  lines.push(`const snapshotVector4: ${vector4.type} = ${vector4.value};`);
  lines.push(`const invalidVector4: ${vector4.type} = ${vector4.invalid};`);
  lines.push('const vector4Base = new sdk.GodotPackedVector4Array();');
  lines.push('const vector4Live = new sdk.GodotPackedVector4Array(snapshotVector4);');
  lines.push('const builtinClassId = Number(fullIds.GODOT_FULL_BUILTIN_CLASS_IDS["PackedVector4Array"]);');
  lines.push(`const builtinMethodId = Number(fullIds.GODOT_FULL_BUILTIN_METHOD_IDS[${JSON.stringify(`${runtimePlan.builtinCase.className}.${runtimePlan.builtinCase.methodName}`)}]);`);
  lines.push('fixtureStage = "PackedVector4Array:builtin-snapshot";');
  lines.push('sdk.getGodotRuntimeBridge().callBuiltinMethod(builtinClassId, builtinMethodId, vector4Base, [snapshotVector4]);');
  lines.push('fixtureStage = "PackedVector4Array:builtin-live";');
  lines.push('sdk.getGodotRuntimeBridge().callBuiltinMethod(builtinClassId, builtinMethodId, vector4Base, [vector4Live]);');
  lines.push('const beforeInvalidVector4 = packedKey(vector4Base);');
  lines.push('fixtureStage = "PackedVector4Array:builtin-invalid";');
  lines.push('expectTypeMismatch(() => sdk.getGodotRuntimeBridge().callBuiltinMethod(builtinClassId, builtinMethodId, vector4Base, [invalidVector4]), "PackedVector4Array:invalid-input");');
  lines.push('assert(packedKey(vector4Base) === beforeInvalidVector4, "PackedVector4Array:invalid-zero-side-effect");');

  lines.push('fixtureStage = "PackedByteArray:utility-encode";');
  lines.push('host.setMeta("generated_packed_facade_stage", "PackedByteArray:utility");');
  lines.push(`const encodedBytes = full.GodotUtilityFunctions.${runtimePlan.utilityCase.encoderPublicName}("task5-utility");`);
  lines.push('fixtureStage = "PackedByteArray:utility-decode-snapshot";');
  lines.push(`const decodedSnapshot = full.GodotUtilityFunctions.${runtimePlan.utilityCase.decoderPublicName}(encodedBytes.snapshot());`);
  lines.push('fixtureStage = "PackedByteArray:utility-decode-live";');
  lines.push(`const decodedLive = full.GodotUtilityFunctions.${runtimePlan.utilityCase.decoderPublicName}(encodedBytes);`);
  lines.push('assert(decodedSnapshot === "task5-utility" && decodedLive === "task5-utility", "PackedByteArray:generated-utility-facade");');
  lines.push('host.setMeta("ordinary_array_semantics", [1, 2, 3]);');
  lines.push('const ordinaryArray = host.getMeta("ordinary_array_semantics") as sdk.GodotArrayRef<number>;');
  lines.push('assert(ordinaryArray.snapshot().join(",") === "1,2,3", "ordinary-array-must-remain-godot-array");');
  lines.push('console.log("generated_packed_array_facade_fixture_passed");');
  lines.push('} catch (error) {');
  lines.push('  console.error(`generated_packed_array_facade_fixture_failed:${fixtureStage}:${String(error instanceof Error ? error.message : error)}`);');
  lines.push('  throw error;');
  lines.push('}');
  return `${lines.join("\n")}\n`;
}

function resolveGodot() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  const godot = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(godot, "missing Godot 4 executable for generated facade validation");
  return godot;
}

function resetDirectory(target, allowedParent) {
  const resolved = path.resolve(target);
  const parent = path.resolve(allowedParent);
  const relative = path.relative(parent, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), `refusing to reset path outside ${parent}: ${resolved}`);
  fs.rmSync(resolved, { recursive: true, force: true });
  fs.mkdirSync(resolved, { recursive: true });
}

function copyWithRetry(source, destination) {
  let lastError;
  for (let attempt = 0; attempt < 100; attempt += 1) {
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
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
