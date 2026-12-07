#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const typedSources = [
  read("js-core/generated/godot.typed.generated.ts"),
  read("js-core/generated/godot.typed.generated.d.ts"),
];
const fullSources = [
  read("js-core/generated/godot.full.generated.ts"),
  read("js-core/generated/godot.full.generated.d.ts"),
];
const variantTypes = read("js-core/godot-variant-types.ts");
const nativeContainers = read("js-core/godot-native-containers.ts");
const registry = JSON.parse(read(".generated/godot-full-api-registry/godot-full-api-registry.json"));
const manifest = JSON.parse(read("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"));
const packageJson = JSON.parse(read("package.json"));

assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource?.kind, "real-godot-extension-api");
assert.equal(typeof registry.apiSource?.path, "string");
const extensionApi = JSON.parse(read(registry.apiSource.path));
assertUnknownPackedArrayFailsClosed();

const packedArrayContracts = new Map([
  ["PackedByteArray", { liveRef: "GodotPackedByteArrayRef", snapshot: "Uint8Array" }],
  ["PackedInt32Array", { liveRef: "GodotPackedInt32ArrayRef", snapshot: "Int32Array" }],
  ["PackedInt64Array", { liveRef: "GodotPackedInt64ArrayRef", snapshot: "BigInt64Array" }],
  ["PackedFloat32Array", { liveRef: "GodotPackedFloat32ArrayRef", snapshot: "Float32Array" }],
  ["PackedFloat64Array", { liveRef: "GodotPackedFloat64ArrayRef", snapshot: "Float64Array" }],
  ["PackedStringArray", { liveRef: "GodotPackedStringArrayRef", snapshot: "readonly string[]" }],
  ["PackedVector2Array", { liveRef: "GodotPackedVector2ArrayRef", snapshot: "readonly Vector2[]" }],
  ["PackedVector3Array", { liveRef: "GodotPackedVector3ArrayRef", snapshot: "readonly Vector3[]" }],
  ["PackedVector4Array", { liveRef: "GodotPackedVector4ArrayRef", snapshot: "readonly Vector4[]" }],
  ["PackedColorArray", { liveRef: "GodotPackedColorArrayRef", snapshot: "readonly Color[]" }],
]);
const packedPropertyFacts = collectPackedPropertyFacts(registry, packedArrayContracts);

assert.ok(packedPropertyFacts.length > 0, "real full registry must expose writable PackedArray properties");
for (const { className, property } of packedPropertyFacts) {
  const manifestProperty = manifest.classes?.[className]?.properties?.[property.name];
  assert.ok(manifestProperty, `typed manifest is missing PackedArray property ${className}.${property.name}`);
  assert.equal(
    manifestProperty.type,
    property.type,
    `${className}.${property.name} getter must return only the live PackedArray ref`,
  );
  assert.equal(
    manifestProperty.inputType,
    property.type,
    `${className}.${property.name} setter must accept only the live PackedArray ref`,
  );
}

for (const [label, source] of [
  ["typed TS", typedSources[0]],
  ["full TS", fullSources[0]],
]) {
  const setterTypes = collectPackedPropertySetterTypes(source);
  assert.ok(setterTypes.length > 0, `${label} must emit real PackedArray property setters`);
  for (const setterType of setterTypes) {
    assert.ok(
      packedArrayContracts.has(setterType),
      `${label} PackedArray property setter must be live-only, got '${setterType}'`,
    );
  }
}

for (const [label, source] of [
  ["typed declarations", typedSources[1]],
  ["full declarations", fullSources[1]],
]) {
  for (const [packedType, contract] of packedArrayContracts) {
    assert.doesNotMatch(
      source,
      new RegExp(`set\\s+[A-Za-z_$][\\w$]*\\(value: ${escapeRegExp(packedType)} \\| ${escapeRegExp(contract.snapshot)}\\)`),
      `${label} property setters must not accept ${packedType} snapshots`,
    );
  }
}

for (const source of typedSources) {
  assert.match(source, /type GodotInt64/);
  assert.match(source, /getInstanceId\(\): GodotInt64/);
  assert.match(source, /GodotArrayRef/);
  assert.match(source, /GodotDictionaryRef/);
  assert.match(source, /InOut/);
  assert.match(source, /CallOutcome/);
  assert.match(source, /getChildren\(includeInternal\?: boolean\): GodotArrayRef<Node>/);
  assert.match(source, /getPropertyList\(\): GodotArrayRef<GodotPropertyInfoDictionary>/);
  assert.match(source, /getChildNodes\(\): GodotDictionaryRef<GodotVariant, GodotVariant>/);
  assert.doesNotMatch(source, /getChildren\(includeInternal\?: boolean\): GodotArray<Node>/);
  assert.match(source, /getClosestConnectionAtPoint\(point: Vector2, maxDistance\?: number\): GodotStructuredDictionaryRef<GodotGraphEditConnectionDictionary>/);
  assert.match(source, /getTypeNames\(\): GodotDictionaryRef<number, string>/);
}

for (const [packedType, contract] of packedArrayContracts) {
  assert.match(
    variantTypes,
    new RegExp(`export type \\{[\\s\\S]*?\\b${packedType}\\b[\\s\\S]*?\\} from "\\./godot-native-containers\\.js";`),
    `${packedType} must be re-exported as the public native wrapper type`,
  );
  assert.match(nativeContainers, new RegExp(`export class ${packedType}\\b`), `${packedType} must be a public runtime class`);
  assert.match(nativeContainers, new RegExp(`export type ${contract.liveRef} = ${packedType};`), `${contract.liveRef} must alias ${packedType}`);
  assert.match(nativeContainers, new RegExp(`${packedType} as Godot${packedType}`), `Godot${packedType} must remain a compatibility runtime alias`);
  for (const source of typedSources) {
    assert.match(
      source,
      new RegExp(`export \\{[^}]*\\b${packedType}\\b[^}]*\\} from "\\.\\./godot-native-containers\\.js"`),
      `${packedType} must be present in generated public exports`,
    );
  }

  const builtin = (extensionApi.builtin_classes || []).find((candidate) => candidate.name === packedType);
  assert.ok(builtin, `real extension API is missing builtin ${packedType}`);
  assert.ok((builtin.methods || []).length > 0, `${packedType} must have real builtin methods`);
  assert.ok((builtin.constructors || []).length > 0, `${packedType} must have real builtin constructors`);
  const registryBuiltin = (registry.builtinClasses || []).find((candidate) => candidate.name === packedType);
  assert.ok(registryBuiltin, `full registry is missing builtin ${packedType}`);
  assert.deepEqual(
    (registryBuiltin.constructors || []).map(normalizeConstructorFact),
    builtin.constructors.map(normalizeConstructorFact),
    `${packedType} constructor facts must survive registry normalization`,
  );

  const returnOccurrences = collectPackedReturnOccurrences(extensionApi, packedType);
  const inputOccurrences = collectPackedInputOccurrences(extensionApi, packedType);
  assert.ok(returnOccurrences.length > 0, `real extension API has no ${packedType} return occurrence`);
  assert.ok(inputOccurrences.length > 0, `real extension API has no ${packedType} input occurrence`);

  const inputType = `${packedType} | ${contract.snapshot}`;
  const classInputCount = inputOccurrences.filter((occurrence) => occurrence.kind === "class").length;
  const sourceGroups = [
    ["typed", typedSources, classInputCount > 0],
    ["full", fullSources, true],
  ];
  for (const [label, sources, requiresInputContract] of sourceGroups) {
    const source = sources.join("\n");
    if (requiresInputContract) {
      assert.match(
        source,
        new RegExp(`${escapeRegExp(packedType)} \\| ${escapeRegExp(contract.snapshot)}`),
        `${label} ${packedType} ordinary inputs must accept the live ref or exact snapshot type`,
      );
    }
    if (classInputCount > 0) {
      assert.match(
        source,
        new RegExp(`InOut<${escapeRegExp(packedType)}>`),
        `${label} ${packedType} inout inputs must use the live ref alias`,
      );
    }
    assert.doesNotMatch(
      source,
      new RegExp(`InOut<${escapeRegExp(contract.snapshot)}>`),
      `${label} ${packedType} snapshots must never masquerade as inout refs`,
    );
  }

  const manifestOccurrences = collectManifestOccurrences(manifest, packedType);
  if (manifestOccurrences.returnCount > 0) {
    assert.equal(
      manifestOccurrences.returnTypes.size,
      1,
      `${packedType} manifest returns must use one live-ref contract`,
    );
    assert.deepEqual([...manifestOccurrences.returnTypes], [packedType]);
  }
  if (manifestOccurrences.inputCount > 0) {
    assert.equal(
      manifestOccurrences.inputTypes.size,
      1,
      `${packedType} manifest inputs must use one live-or-snapshot contract`,
    );
    assert.deepEqual([...manifestOccurrences.inputTypes], [inputType]);
  }

  const metadataBlock = builtinMetadataBlock(fullSources[0], packedType);
  assert.doesNotMatch(metadataBlock, /methods:\s*\[\s*\]/, `${packedType} metadata must not emit an empty methods placeholder`);
  assert.match(metadataBlock, /constructors:\s*\[/, `${packedType} metadata must preserve real builtin constructors`);
  assert.doesNotMatch(metadataBlock, /constructors:\s*\[\s*\]/, `${packedType} metadata constructors must not be empty`);
  assert.equal(
    (metadataBlock.match(/"index":/g) || []).length,
    builtin.constructors.length,
    `${packedType} generated constructor count must match the real extension API`,
  );
}

assert.equal(
  manifest.classes.Object.methods.get_instance_id.returnType,
  "GodotInt64",
  "Godot int64 returns must not silently narrow to number",
);


const typedDeclarations = typedSources[1];
assert.match(
  typedDeclarations,
  /callv\(method: string, argArray: GodotArrayRef<GodotVariant> \| GodotArray<GodotVariant> \| InOut<GodotArrayRef<GodotVariant>>\): CallOutcome<GodotVariant, readonly \[string, GodotArrayRef<GodotVariant>\]>/,
  "container inout overloads must expose CallOutcome and post-call arguments",
);
assert.match(
  typedDeclarations,
  /callv\(method: string, argArray: GodotArrayRef<GodotVariant> \| GodotArray<GodotVariant>\): GodotVariant/,
  "ordinary container inputs must accept native wrappers and explicit snapshots",
);

assert.deepEqual(manifest.classes.Node.methods.get_children.containerSemantics, {
  returnMode: "native-wrapper",
  snapshotMode: "explicit-wrapper-snapshot",
  inoutArgumentIndexes: [],
  resultMode: "plain",
});
assert.deepEqual(manifest.classes.Object.methods.callv.containerSemantics, {
  returnMode: "plain",
  snapshotMode: "not-applicable",
  inoutArgumentIndexes: [1],
  resultMode: "call-outcome-on-inout",
});

console.log("Godot generated native container and PackedArray API regression passed.");

function collectPackedReturnOccurrences(api, packedType) {
  const occurrences = [];
  for (const fn of api.utility_functions || []) {
    if (rawReturnType(fn) === packedType) occurrences.push({ kind: "utility", name: fn.name });
  }
  for (const builtin of api.builtin_classes || []) {
    for (const method of builtin.methods || []) {
      if (rawReturnType(method) === packedType) {
        occurrences.push({ kind: "builtin", owner: builtin.name, name: method.name });
      }
    }
  }
  for (const cls of api.classes || []) {
    for (const method of cls.methods || []) {
      if (rawReturnType(method) === packedType) {
        occurrences.push({ kind: "class", owner: cls.name, name: method.name });
      }
    }
  }
  return occurrences;
}

function collectPackedInputOccurrences(api, packedType) {
  const occurrences = [];
  const visit = (kind, owner, method) => {
    for (const [index, argument] of (method.arguments || []).entries()) {
      if (argument.type === packedType) occurrences.push({ kind, owner, name: method.name, index });
    }
  };
  for (const fn of api.utility_functions || []) visit("utility", undefined, fn);
  for (const builtin of api.builtin_classes || []) {
    for (const method of builtin.methods || []) visit("builtin", builtin.name, method);
    for (const constructor of builtin.constructors || []) visit("constructor", builtin.name, constructor);
  }
  for (const cls of api.classes || []) {
    for (const method of cls.methods || []) visit("class", cls.name, method);
  }
  return occurrences;
}

function collectManifestOccurrences(apiManifest, packedType) {
  const returnTypes = new Set();
  const inputTypes = new Set();
  let returnCount = 0;
  let inputCount = 0;
  for (const cls of Object.values(apiManifest.classes || {})) {
    for (const method of Object.values(cls.methods || {})) {
      if (method.returnTag === packedTag(packedType)) {
        returnCount += 1;
        returnTypes.add(method.returnType);
      }
      for (const argument of method.arguments || []) {
        if (argument.tag === packedTag(packedType)) {
          inputCount += 1;
          inputTypes.add(argument.type);
        }
      }
    }
  }
  return { returnCount, returnTypes, inputCount, inputTypes };
}

function collectPackedPropertyFacts(apiRegistry, contracts) {
  const facts = [];
  for (const cls of apiRegistry.classes || []) {
    for (const property of cls.properties || []) {
      if (!property.setter || !contracts.has(property.type)) continue;
      facts.push({ className: cls.name, property });
    }
  }
  return facts;
}

function collectPackedPropertySetterTypes(source) {
  const lines = source.split(/\r?\n/);
  const setterTypes = [];
  for (let index = 0; index < lines.length; index += 1) {
    const signature = lines[index].match(
      /^  (?:set [A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*)\(value: (Packed[A-Za-z0-9]+Array(?: \| [^)]+)?)\)(?:: void)? \{$/,
    );
    if (!signature) continue;
    const block = [];
    for (let cursor = index + 1; cursor < lines.length && lines[cursor] !== "  }"; cursor += 1) {
      block.push(lines[cursor]);
    }
    if (block.some((line) => line.includes("this.setTypedProperty"))) {
      setterTypes.push(signature[1]);
    }
  }
  return setterTypes;
}

function builtinMetadataBlock(source, packedType) {
  const marker = `  ${JSON.stringify(packedType)}: {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `generated full API is missing ${packedType} metadata`);
  const nextEntry = source.indexOf('\n  "', start + marker.length);
  return source.slice(start, nextEntry === -1 ? source.length : nextEntry);
}

function packedTag(type) {
  return type
    .replace(/^Packed/, "packed-")
    .replace(/Array$/, "-array")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();
}

function rawReturnType(method) {
  return method.return_value?.type || method.return_type || method.returnType || "void";
}

function normalizeConstructorFact(constructor, index) {
  return {
    index: Number.isInteger(constructor.index) ? constructor.index : index,
    arguments: (constructor.arguments || []).map((argument) => ({
      name: argument.name,
      type: argument.type,
      meta: Object.hasOwn(argument, "meta") ? String(argument.meta) : undefined,
    })),
  };
}

function assertUnknownPackedArrayFailsClosed() {
  const api = JSON.parse(read("api-fixtures/godot-extension-api.sample.json"));
  const exposure = JSON.parse(read("api-fixtures/godot-typed-binding-exposure.sample.json"));
  let selectedArgument;
  for (const [className, classExposure] of Object.entries(exposure.classes || {})) {
    const cls = (api.classes || []).find((candidate) => candidate.name === className);
    if (!cls) continue;
    for (const methodName of classExposure.methods || []) {
      const method = (cls.methods || []).find((candidate) => candidate.name === methodName);
      if ((method?.arguments || []).length > 0) {
        selectedArgument = method.arguments[0];
        break;
      }
    }
    if (selectedArgument) break;
  }
  assert.ok(selectedArgument, "PackedArray fail-closed fixture requires one exposed real argument");
  selectedArgument.type = "PackedUnknownArray";

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-packed-fail-closed-"));
  try {
    const apiPath = path.join(tempRoot, "api.json");
    const outputPath = path.join(tempRoot, "out");
    fs.writeFileSync(apiPath, JSON.stringify(api), "utf8");
    const result = childProcess.spawnSync(
      process.execPath,
      [
        path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
        apiPath,
        outputPath,
        path.join(root, "api-fixtures/godot-typed-binding-exposure.sample.json"),
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.notEqual(result.status, 0, "unknown PackedArray types must fail generation");
    assert.match(`${result.stdout}\n${result.stderr}`, /Unsupported PackedArray type 'PackedUnknownArray'/);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
