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
const generatedRoot = path.join(root, ".generated-checks", "godot-v8-direct-dispatch-class-isolation");
const typecheckDir = path.join(generatedRoot, "typecheck");
const sourceDir = path.join(generatedRoot, "runtime-source");
const outputDir = path.join(projectPath, ".generated-checks", "godot-v8-direct-dispatch-class-isolation");
const registry = readJson(".generated/godot-full-api-registry/godot-full-api-registry.json");
const typedSource = read("js-core/generated/godot.typed.generated.ts");

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");
const plan = buildConflictPlan(registry, typedSource);
assert.deepEqual(plan.pairs.map((pair) => pair.category).sort(), [
  "different-packed-kind",
  "packed-and-variant",
  "same-packed-kind",
]);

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
    paths: { "jsbradge/godot": ["js-core/index.ts"] },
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
assert.equal(tscResult.status, 0, "cross-class generated facade fixture must typecheck");

const transpiled = ts.transpileModule(fixtureSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: path.join(typecheckDir, "entry.ts"),
  reportDiagnostics: true,
});
const transpileError = (transpiled.diagnostics || []).find((item) => item.category === ts.DiagnosticCategory.Error);
assert.equal(transpileError, undefined, transpileError ? ts.flattenDiagnosticMessageText(transpileError.messageText, "\n") : "");
const runtimeJavaScript = [
  '"use strict";',
  transpiled.outputText.replace(/^"use strict";\s*/, "").replace(/\bObject\.defineProperty\(exports,/, "globalThis.Object.defineProperty(exports,"),
  "",
].join("\n");
fs.writeFileSync(path.join(sourceDir, "entry.js"), runtimeJavaScript, "utf8");

const resources = buildMiniGameJsResources({ root, sourceDir, outputDir }).resources;
const planPath = path.join(generatedRoot, "runtime-plan.json");
const manifestPath = path.join(outputDir, "jsbradge.bundle.json");
fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
fs.writeFileSync(manifestPath, `${JSON.stringify({
  name: "godot-v8-direct-dispatch-class-isolation",
  entry: "entry.js",
  modules: resources,
  runtimeContract: "jsbradge-jsenv-v1",
}, null, 2)}\n`, "utf8");

const godot = resolveGodot();
const debugDir = path.join(projectPath, "addons", "jsbradge_runtime", "bin", "windows", "debug");
const quickjsDll = path.join(debugDir, "jsbradge_runtime.dll");
const v8Dll = path.join(projectPath, "addons", "jsbradge_runtime", "bin", "windows", "debug-v8", "jsbradge_runtime.dll");
assert.ok(fs.existsSync(quickjsDll), "missing QuickJS debug runtime");
assert.ok(fs.existsSync(v8Dll), "missing V8 debug runtime");
const backupDll = path.join(generatedRoot, "quickjs-runtime-backup.dll");
copyWithRetry(quickjsDll, backupDll);

try {
  const failures = [];
  for (const engine of ["v8"]) {
    copyWithRetry(v8Dll, quickjsDll);
    const userHome = path.join(generatedRoot, "godot-user-home", engine);
    resetDirectory(userHome, path.join(generatedRoot, "godot-user-home"));
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const result = childProcess.spawnSync(godot, [
      "--headless",
      "--path", projectPath,
      "--script", "res://tests/headless_v8_direct_dispatch_class_isolation_validation.gd",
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
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    if (result.status !== 0 || /ObjectDB instances leaked|Leaked instance:/.test(output) ||
        !new RegExp(`v8_direct_dispatch_class_isolation_passed:${engine}`).test(output)) {
      failures.push({ engine, status: result.status, output });
    }
  }
  assert.deepEqual(failures, [], `direct dispatch runtime failures: ${JSON.stringify(failures)}`);
} finally {
  copyWithRetry(backupDll, quickjsDll);
}

console.log("Godot Windows V8 direct dispatch class isolation validation passed.");

function buildConflictPlan(apiRegistry, generatedSource) {
  const classesByName = new Map((apiRegistry.classes || []).map((cls) => [cls.name, cls]));
  const candidates = [];
  for (const cls of apiRegistry.classes || []) {
    if (!cls.isInstantiable || cls.isAbstract) continue;
    for (const property of cls.properties || []) {
      if (!property.setter || !property.getter || (!isPackedType(property.type) && property.type !== "Variant")) continue;
      const setter = (cls.methods || []).find((method) =>
        method.name === property.setter &&
        method.isStatic !== true &&
        (method.arguments || []).length === 1 &&
        method.arguments[0].type === property.type
      );
      const getter = (cls.methods || []).find((method) =>
        method.name === property.getter &&
        method.isStatic !== true &&
        (method.arguments || []).length === 0 &&
        method.returnType === property.type
      );
      if (!setter || !getter) continue;
      candidates.push({
        className: cls.name,
        type: property.type,
        isNode: isAncestor("Node", cls.name, classesByName),
        surfaceSize: (cls.methods || []).length + (cls.properties || []).length,
        setterGodotName: setter.name,
        setterPublicName: generatedMethodPublicName(generatedSource, cls.name, setter.name),
        getterGodotName: getter.name,
        getterPublicName: generatedMethodPublicName(generatedSource, cls.name, getter.name),
        propertyGodotName: property.name,
        propertyPublicName: generatedPropertyPublicName(generatedSource, cls.name, property.name),
      });
    }
  }

  const pairs = [];
  for (const category of ["different-packed-kind", "same-packed-kind", "packed-and-variant"]) {
    const matches = [];
    for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
        const left = candidates[leftIndex];
        const right = candidates[rightIndex];
        if (left.setterPublicName !== right.setterPublicName || left.propertyPublicName !== right.propertyPublicName) continue;
        if (isAncestor(left.className, right.className, classesByName) || isAncestor(right.className, left.className, classesByName)) continue;
        if (typePairCategory(left.type, right.type) !== category) continue;
        matches.push({ category, left, right });
      }
    }
    assert.ok(matches.length > 0, `real registry/generated facade has no ${category} method/property conflict pair`);
    matches.sort((left, right) =>
      pairSuitability(right) - pairSuitability(left) || pairKey(left).localeCompare(pairKey(right))
    );
    pairs.push({
      category,
      left: publicRuntimeCase(matches[0].left),
      right: publicRuntimeCase(matches[0].right),
    });
  }

  const inheritanceCase = buildInheritanceCollisionCase(apiRegistry, generatedSource, classesByName);
  return {
    apiSource: apiRegistry.apiSource,
    pairs,
    inheritanceCase,
  };
}

function emitFixtureSource(runtimePlan) {
  const definitions = packedDefinitions();
  const lines = [
    'import * as sdk from "jsbradge/godot";',
    'declare const console: { error(message: string): void };',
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
    'function arrayKey(value: unknown): string {',
    '  const ref = value as sdk.GodotArrayRef<unknown>;',
    '  return ref.snapshot().map(valueKey).join("|");',
    '}',
    'function expectTypeMismatch(operation: () => unknown, code: string): void {',
    '  let message = "";',
    '  try { operation(); } catch (error) { message = String(error instanceof Error ? error.message : error); }',
    '  assert(message.includes("JSB_TYPE_MISMATCH"), `${code}:${message}`);',
    '}',
    'let diagnosticHost: sdk.Node | undefined;',
    'try {',
    '  const sceneTree = sdk.Engine.getMainLoop() as sdk.SceneTree;',
    '  const host = sceneTree.getRoot().getNode("V8DirectDispatchClassIsolationHost");',
    '  diagnosticHost = host;',
    '  const prototypeMetadataProbe = new sdk.Node3D();',
    '  try {',
    '    const nativePrototype = Object.getPrototypeOf(prototypeMetadataProbe);',
    '    for (const metadataName of ["typedClassId", "classId"] as const) {',
    '      const descriptor = Object.getOwnPropertyDescriptor(nativePrototype, metadataName);',
    '      assert(descriptor !== undefined, `prototype-metadata-missing:${metadataName}`);',
    '      assert(Object.prototype.hasOwnProperty.call(descriptor, "value"), `prototype-metadata-not-data:${metadataName}`);',
    '      assert(descriptor.value === sdk.Node3D.typedClassId, `prototype-metadata-value:${metadataName}`);',
    '      assert(descriptor.writable === false, `prototype-metadata-writable:${metadataName}`);',
    '      assert(descriptor.configurable === false, `prototype-metadata-configurable:${metadataName}`);',
    '    }',
    '  } finally {',
    '    prototypeMetadataProbe.free();',
    '  }',
  ];

  const runtimeItems = [];
  for (const [pairIndex, pair] of runtimePlan.pairs.entries()) {
    for (const side of ["left", "right"]) {
      const item = pair[side];
      const variable = `target${pairIndex}${side}`;
      lines.push(`const ${variable} = new sdk.${item.className}();`);
      runtimeItems.push({ pair, item, variable, id: `${pairIndex}${side}` });
    }
  }

  for (const { pair, item, variable, id } of runtimeItems) {
    const stage = `${pair.category}:${item.className}`;
    lines.push(`host.setMeta("v8_direct_dispatch_stage", ${JSON.stringify(stage)});`);
    if (isPackedType(item.type)) {
      const definition = definitions.get(item.type);
      assert.ok(definition, `missing fixture definition for ${item.type}`);
      lines.push(`const snapshot${id}: ${definition.type} = ${definition.value};`);
      lines.push(`const invalid${id}: ${definition.type} = ${definition.invalid};`);
      lines.push(`${variable}.${item.setterPublicName}(snapshot${id});`);
      lines.push(`assert(packedKey(${variable}.${item.getterPublicName}()) === "", ${JSON.stringify(`${stage}:method-snapshot`)});`);
      lines.push(`const beforeInvalid${id} = packedKey(${variable}.${item.getterPublicName}());`);
      lines.push(`expectTypeMismatch(() => ${variable}.${item.setterPublicName}(invalid${id}), ${JSON.stringify(`${stage}:method-invalid`)});`);
      lines.push(`assert(packedKey(${variable}.${item.getterPublicName}()) === beforeInvalid${id}, ${JSON.stringify(`${stage}:method-invalid-zero-side-effect`)});`);
      lines.push(`const live${id} = host.getMeta(${JSON.stringify(`live_${item.type}`)}) as sdk.${item.type};`);
      lines.push(`${variable}.${item.propertyPublicName} = live${id};`);
      lines.push(`assert(packedKey(${variable}.${item.getterPublicName}()) === packedKey(live${id}), ${JSON.stringify(`${stage}:property-live`)});`);
      lines.push(`const beforeProperty${id} = packedKey(${variable}.${item.getterPublicName}());`);
      lines.push(`expectTypeMismatch(() => { (${variable} as unknown as Record<string, unknown>)[${JSON.stringify(item.propertyPublicName)}] = snapshot${id}; }, ${JSON.stringify(`${stage}:property-snapshot`)});`);
      lines.push(`assert(packedKey(${variable}.${item.getterPublicName}()) === beforeProperty${id}, ${JSON.stringify(`${stage}:property-zero-side-effect`)});`);
    } else {
      lines.push(`const variantMethod${id} = [31, 32];`);
      lines.push(`${variable}.${item.setterPublicName}(variantMethod${id});`);
      lines.push(`assert(arrayKey(${variable}.${item.getterPublicName}()) === "31|32", ${JSON.stringify(`${stage}:variant-method-array`)});`);
      lines.push(`(${variable} as unknown as Record<string, unknown>)[${JSON.stringify(item.propertyPublicName)}] = [41, 42];`);
      lines.push(`assert(arrayKey(${variable}.${item.getterPublicName}()) === "41|42", ${JSON.stringify(`${stage}:variant-property-array`)});`);
    }
  }
  const inheritance = runtimePlan.inheritanceCase;
  lines.push('host.setMeta("v8_direct_dispatch_stage", "inheritance-public-name");');
  lines.push(`const inheritanceTarget = host.getMeta(${JSON.stringify(`target_${inheritance.customMetadataKey}`)}) as sdk.${inheritance.className};`);
  lines.push(`const inheritancePeer = new sdk.${inheritance.peerClassName}();`);
  lines.push('inheritanceTarget.setMeta("child_set_call_count", 0);');
  lines.push(`(inheritanceTarget as unknown as Record<string, (value: sdk.${inheritance.argumentType}) => void>)[${JSON.stringify(inheritance.childSetterPublicName)}](inheritancePeer);`);
  lines.push('assert(inheritanceTarget.getMeta("child_set_call_count") === 1, "inheritance-child-setter-dispatch");');
  lines.push(`(inheritanceTarget as unknown as Record<string, (value: sdk.${inheritance.argumentType}) => void>)[${JSON.stringify(inheritance.baseSetterPublicName)}](inheritancePeer);`);
  lines.push('assert(inheritanceTarget.getMeta("child_set_call_count") === 2, "inheritance-base-setter-dispatch");');
  lines.push('host.setMeta("v8_direct_dispatch_pass_count", 1);');
  lines.push('} catch (error) {');
  lines.push('  const message = String(error instanceof Error ? error.message : error);');
  lines.push('  diagnosticHost?.setMeta("v8_direct_dispatch_failure", message);');
  lines.push('  console.error(`v8_direct_dispatch_fixture_failed:${message}`);');
  lines.push('  throw error;');
  lines.push('}');
  return `${lines.join("\n")}\n`;
}

function packedDefinitions() {
  return new Map([
    ["PackedByteArray", { type: "Uint8Array", value: "new Uint8Array()", invalid: "new Int32Array([11, 12]) as unknown as Uint8Array" }],
    ["PackedInt32Array", { type: "Int32Array", value: "new Int32Array()", invalid: "new Float32Array([11, 12]) as unknown as Int32Array" }],
    ["PackedInt64Array", { type: "BigInt64Array", value: "new BigInt64Array()", invalid: "new Float64Array([11, 12]) as unknown as BigInt64Array" }],
    ["PackedFloat32Array", { type: "Float32Array", value: "new Float32Array()", invalid: "new Int32Array([1, 2]) as unknown as Float32Array" }],
    ["PackedFloat64Array", { type: "Float64Array", value: "new Float64Array()", invalid: "new Uint8Array([1, 2]) as unknown as Float64Array" }],
    ["PackedStringArray", { type: "readonly string[]", value: "[] as const", invalid: "[\"valid\", 17] as unknown as readonly string[]" }],
    ["PackedVector2Array", { type: "readonly sdk.Vector2[]", value: "[]", invalid: "[new sdk.Vector2(1, 2), 17] as unknown as readonly sdk.Vector2[]" }],
    ["PackedVector3Array", { type: "readonly sdk.Vector3[]", value: "[]", invalid: "[new sdk.Vector3(1, 2, 3), 17] as unknown as readonly sdk.Vector3[]" }],
    ["PackedVector4Array", { type: "readonly sdk.Vector4[]", value: "[]", invalid: "[new sdk.Vector4(1, 2, 3, 4), 17] as unknown as readonly sdk.Vector4[]" }],
    ["PackedColorArray", { type: "readonly sdk.Color[]", value: "[]", invalid: "[new sdk.Color(0.1, 0.2, 0.3, 0.4), 17] as unknown as readonly sdk.Color[]" }],
  ]);
}

function buildInheritanceCollisionCase(apiRegistry, generatedSource, classesByName) {
  const baseClass = classesByName.get("MultiplayerAPI");
  const extensionClass = classesByName.get("MultiplayerAPIExtension");
  const peerClass = classesByName.get("OfflineMultiplayerPeer");
  assert.ok(baseClass && extensionClass && peerClass?.isInstantiable, "real registry must expose the MultiplayerAPIExtension runtime fixture");
  assert.equal(extensionClass.inherits, baseClass.name);
  const baseSetter = (baseClass.methods || []).find((method) => method.name === "set_multiplayer_peer");
  const childSetter = (extensionClass.methods || []).find((method) => method.name === "_set_multiplayer_peer");
  assert.ok(baseSetter && childSetter);
  assert.equal(baseSetter.arguments?.[0]?.type, childSetter.arguments?.[0]?.type);
  assert.ok(isAncestor(baseSetter.arguments[0].type, peerClass.name, classesByName));
  return {
    className: extensionClass.name,
    peerClassName: peerClass.name,
    argumentType: baseSetter.arguments[0].type,
    baseSetterPublicName: generatedMethodPublicName(generatedSource, baseClass.name, baseSetter.name),
    childSetterPublicName: generatedMethodPublicName(generatedSource, extensionClass.name, childSetter.name),
    customMetadataKey: "tracking_multiplayer_api_extension",
  };
}

function generatedMethodPublicName(source, className, methodName) {
  const marker = `GODOT_TYPED_METHOD_IDS[${JSON.stringify(`${className}.${methodName}`)}]`;
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `generated facade is missing ${className}.${methodName}`);
  const signatures = [...source.slice(0, markerIndex).matchAll(/^  ([A-Za-z_$][\w$]*)\([^\n]*\)(?:: [^{\n]+)? \{$/gm)];
  assert.ok(signatures.length > 0, `cannot resolve generated public method for ${className}.${methodName}`);
  return signatures.at(-1)[1];
}

function generatedPropertyPublicName(source, className, propertyName) {
  const marker = `GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(`${className}.${propertyName}`)}]`;
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `generated facade is missing property ${className}.${propertyName}`);
  const signatures = [...source.slice(0, markerIndex).matchAll(/^  get ([A-Za-z_$][\w$]*)\(\):[^\n]+ \{$/gm)];
  assert.ok(signatures.length > 0, `cannot resolve generated public property for ${className}.${propertyName}`);
  return signatures.at(-1)[1];
}

function typePairCategory(left, right) {
  const leftPacked = isPackedType(left);
  const rightPacked = isPackedType(right);
  if (leftPacked && rightPacked) return left === right ? "same-packed-kind" : "different-packed-kind";
  if (leftPacked !== rightPacked && (left === "Variant" || right === "Variant")) return "packed-and-variant";
  return null;
}

function isPackedType(type) {
  return /^Packed(?:Byte|Int32|Int64|Float32|Float64|String|Vector2|Vector3|Vector4|Color)Array$/.test(type);
}

function isAncestor(ancestor, descendant, classesByName) {
  const visited = new Set();
  let current = descendant;
  while (current && !visited.has(current)) {
    if (current === ancestor) return true;
    visited.add(current);
    current = classesByName.get(current)?.inherits || null;
  }
  return false;
}

function pairKey(pair) {
  return `${pair.left.className}:${pair.left.type}:${pair.right.className}:${pair.right.type}`;
}

function pairSuitability(pair) {
  return (Number(pair.left.isNode) + Number(pair.right.isNode)) * 1000000 +
    pair.left.surfaceSize + pair.right.surfaceSize;
}

function publicRuntimeCase(candidate) {
  const { isNode, surfaceSize, ...runtimeCase } = candidate;
  void isNode;
  void surfaceSize;
  return { ...runtimeCase };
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
  assert.ok(godot, "missing Godot 4 executable for direct dispatch validation");
  return godot;
}

function resetDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`), `refusing to clear path outside ${resolvedParent}`);
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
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
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
