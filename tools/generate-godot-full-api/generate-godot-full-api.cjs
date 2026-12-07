#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadStructuredDictionarySchema } = require("../godot-structured-dictionary-schema/load-structured-dictionary-schema.cjs");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const outDir = path.join(root, "js-core/generated");
const nativeGeneratedDir = path.join(root, "native/godottsx_runtime/generated");
const structuredDictionarySchema = loadStructuredDictionarySchema(root);

const reservedWords = new Set([
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "constructor",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

let registryClassNames = new Set();
let registryEnumTypeNames = new Map();

const GODOT_TYPED_API_VALUE_TYPES = [
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Color",
  "Rect2",
  "Rect2i",
  "AABB",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Projection",
];
const GODOT_TYPED_API_VALUE_TYPE_SET = new Set(GODOT_TYPED_API_VALUE_TYPES);
const BUILTIN_VARIANT_RUNTIME_IMPORTS = [
  "CallableVariant",
  "NodePathVariant",
  "RidVariant",
  "SignalVariant",
];
const NATIVE_CONTAINER_RUNTIME_IMPORTS = [
  "GodotArray",
  "GodotDictionary",
  "PackedByteArray",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
];
const PACKED_ARRAY_SNAPSHOT_TYPES = new Map([
  ["PackedByteArray", "Uint8Array"],
  ["PackedInt32Array", "Int32Array"],
  ["PackedInt64Array", "BigInt64Array"],
  ["PackedFloat32Array", "Float32Array"],
  ["PackedFloat64Array", "Float64Array"],
  ["PackedStringArray", "readonly string[]"],
  ["PackedVector2Array", "readonly Vector2[]"],
  ["PackedVector3Array", "readonly Vector3[]"],
  ["PackedVector4Array", "readonly Vector4[]"],
  ["PackedColorArray", "readonly Color[]"],
]);
const PACKED_ARRAY_SIGNATURE_KIND = new Map([
  ["PackedByteArray", 1n],
  ["PackedInt32Array", 2n],
  ["PackedInt64Array", 3n],
  ["PackedFloat32Array", 4n],
  ["PackedFloat64Array", 5n],
  ["PackedStringArray", 6n],
  ["PackedVector2Array", 7n],
  ["PackedVector3Array", 8n],
  ["PackedVector4Array", 9n],
  ["PackedColorArray", 10n],
]);
const GODOT_VARIANT_TYPE_BY_CODE = new Map([
  [1, "bool"],
  [2, "int"],
  [3, "float"],
  [4, "String"],
  [5, "Vector2"],
  [6, "Vector2i"],
  [7, "Rect2"],
  [8, "Rect2i"],
  [9, "Vector3"],
  [10, "Vector3i"],
  [11, "Transform2D"],
  [12, "Vector4"],
  [13, "Vector4i"],
  [14, "Plane"],
  [15, "Quaternion"],
  [16, "AABB"],
  [17, "Basis"],
  [18, "Transform3D"],
  [19, "Projection"],
  [20, "Color"],
  [21, "StringName"],
  [22, "NodePath"],
  [23, "RID"],
  [24, "Object"],
  [25, "Callable"],
  [26, "Signal"],
  [27, "Dictionary"],
  [28, "Array"],
  [29, "PackedByteArray"],
  [30, "PackedInt32Array"],
  [31, "PackedInt64Array"],
  [32, "PackedFloat32Array"],
  [33, "PackedFloat64Array"],
  [34, "PackedStringArray"],
  [35, "PackedVector2Array"],
  [36, "PackedVector3Array"],
  [37, "PackedColorArray"],
  [38, "PackedVector4Array"],
]);

function pascal(value) {
  const result = String(value)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return result || "Value";
}

function pascalExportName(value) {
  const result = String(value)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => {
      const normalized = /^[A-Z0-9]+$/.test(part) ? part.toLowerCase() : part;
      return normalized.charAt(0).toUpperCase() + normalized.slice(1);
    })
    .join("");
  return result || "Value";
}

function camel(value) {
  const pascalValue = pascal(value);
  return pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1);
}

function safeIdentifier(value, fallback = "value") {
  let identifier = String(value || fallback).replace(/[^A-Za-z0-9_$]/g, "_");
  if (!identifier || !/^[$A-Z_a-z]/.test(identifier)) {
    identifier = `_${identifier || fallback}`;
  }
  if (reservedWords.has(identifier)) {
    identifier = `${identifier}_`;
  }
  return identifier;
}

function safePublicName(value, usedNames, suffix = "") {
  const base = safeIdentifier(camel(value), "member");
  let candidate = suffix ? `${base}${suffix}` : base;
  let index = 2;
  while (usedNames.has(candidate)) {
    candidate = `${base}${suffix}${index++}`;
  }
  usedNames.add(candidate);
  return candidate;
}

function uniqueArgumentNames(args) {
  const used = new Set();
  return args.map((arg, index) => {
    const base = safeIdentifier(camel(arg.name || `arg${index}`), `arg${index}`);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}${suffix++}`;
    }
    used.add(candidate);
    return candidate;
  });
}

const STRUCTURED_DICTIONARY_TYPE_IMPORTS = structuredDictionarySchema.typeImports;
const STRUCTURED_DICTIONARY_MEMBER_TYPES = structuredDictionarySchema.memberTypes;
const STRUCTURED_DICTIONARY_ARGUMENT_TYPES = structuredDictionarySchema.argumentTypes;

function structuredDictionaryContextType(context) {
  if (!context) {
    return undefined;
  }
  if (context.kind === "property") {
    return STRUCTURED_DICTIONARY_MEMBER_TYPES.get(`property:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-return") {
    return STRUCTURED_DICTIONARY_MEMBER_TYPES.get(`method:return:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-arg") {
    return STRUCTURED_DICTIONARY_ARGUMENT_TYPES.get(
      `method:arg:${context.className}.${context.memberName}.${context.argName}`
    );
  }
  if (context.kind === "signal-arg") {
    return STRUCTURED_DICTIONARY_MEMBER_TYPES.get(
      `signal:arg:${context.className}.${context.memberName}.${context.argName}`
    );
  }
  return undefined;
}

function isPackedArrayType(type) {
  const normalized = String(type || "Variant");
  if (PACKED_ARRAY_SNAPSHOT_TYPES.has(normalized)) {
    return true;
  }
  if (/^Packed[A-Za-z0-9_]*Array$/.test(normalized)) {
    throw new Error(`Unsupported PackedArray type '${normalized}'.`);
  }
  return false;
}

function packedArraySnapshotType(type) {
  const normalized = String(type || "Variant");
  const snapshotType = PACKED_ARRAY_SNAPSHOT_TYPES.get(normalized);
  if (!snapshotType) {
    throw new Error(`Unsupported PackedArray snapshot input type '${normalized}'.`);
  }
  return snapshotType;
}

function packedArrayArgumentSignature(arguments_) {
  if ((arguments_ || []).length > 16) {
    throw new Error("PackedArray signature supports at most 16 arguments.");
  }
  let signature = 0n;
  for (const [index, argument] of (arguments_ || []).entries()) {
    if (!isPackedArrayType(argument.type)) continue;
    const kind = PACKED_ARRAY_SIGNATURE_KIND.get(String(argument.type));
    if (kind === undefined) throw new Error(`Unsupported PackedArray signature type '${argument.type}'.`);
    signature |= kind << BigInt(index * 4);
  }
  return `${signature}ull`;
}

function tsType(type, context) {
  const structuredType = structuredDictionaryContextType(context);
  if (structuredType) return structuredType;
  const normalized = String(type || "Variant");
  if (normalized === "void") return "void";
  if (normalized === "bool") return "boolean";
  if (normalized === "int" || normalized === "float") return "number";
  if (normalized === "String" || normalized === "StringName" || normalized === "NodePath") return "string";
  if (normalized === "Variant") return "GodotVariant";
  if (normalized === "Array") return "GodotArray";
  if (normalized === "Dictionary") return "GodotDictionary";
  if (normalized === "Callable") return "CallableVariant | GodotCallableFunction";
  if (normalized === "Signal") return "SignalVariant";
  if (normalized === "RID") return "RidVariant";
  if (registryEnumTypeNames.has(normalized)) return registryEnumTypeNames.get(normalized);
  if (normalized.startsWith("typedarray::")) return typedArrayType(normalized.slice("typedarray::".length));
  if (normalized.startsWith("typeddictionary::")) return typedDictionaryType(normalized.slice("typeddictionary::".length));
  if (isPackedArrayType(normalized)) return normalized;
  if (GODOT_TYPED_API_VALUE_TYPE_SET.has(normalized)) return normalized;
  if (registryClassNames.has(normalized)) return normalized;
  return "GodotVariant";
}

function tsArgumentType(type, context, mode = "normal") {
  const normalized = String(type || "Variant");
  if (normalized === "Callable") return "CallableVariant | GodotCallableFunction";
  if (isPackedArrayType(normalized)) {
    const inputType = `${normalized} | ${packedArraySnapshotType(normalized)}`;
    return mode === "inout" ? `${inputType} | InOut<${normalized}>` : inputType;
  }
  return tsType(type, context);
}

function tsPropertyInputType(type, context) {
  return isPackedArrayType(type) ? tsType(type, context) : tsArgumentType(type, context);
}

function packedArrayArgumentIndexes(method) {
  const indexes = [];
  for (const [index, argument] of (method.arguments || []).entries()) {
    if (isPackedArrayType(argument.type)) indexes.push(index);
  }
  return indexes;
}

function minimumArgumentCount(method) {
  const args = method.arguments || [];
  let minimum = args.length;
  while (minimum > 0 && args[minimum - 1].defaultValue !== null) minimum -= 1;
  return minimum;
}

function tsBuiltinDefaultExpression(argument) {
  const value = argument.defaultValue;
  if (value === null) return null;
  const type = String(argument.type || "Variant");
  if (type === "Variant" && value === "null") return "null";
  if (type === "bool" && (value === "true" || value === "false")) return value;
  if ((type === "int" || type === "float") && Number.isFinite(Number(value))) return value;
  if (type === "String") return JSON.stringify(JSON.parse(value));
  for (const vectorType of ["Vector2", "Vector3", "Color"]) {
    const match = new RegExp(`^${vectorType}\\(([^)]*)\\)$`).exec(value);
    if (type === vectorType && match) return `new ${vectorType}(${match[1]})`;
  }
  throw new Error(`Unsupported builtin default argument '${type} ${value}'.`);
}

function cppBuiltinDefaultArgument(argument, argumentIndex) {
  const value = argument.defaultValue;
  const type = String(argument.type || "Variant");
  if (value === null) return null;
  const prefix = `    { ${argumentIndex}, `;
  if (type === "Variant" && value === "null") {
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::NIL, false, 0, { 0.0, 0.0, 0.0, 0.0 }, nullptr },`;
  }
  if (type === "bool" && (value === "true" || value === "false")) {
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::BOOL, ${value}, 0, { 0.0, 0.0, 0.0, 0.0 }, nullptr },`;
  }
  if (type === "int" && /^-?\d+$/.test(value)) {
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::INT, false, ${value}, { 0.0, 0.0, 0.0, 0.0 }, nullptr },`;
  }
  if (type === "float" && Number.isFinite(Number(value))) {
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::FLOAT, false, 0, { ${value}, 0.0, 0.0, 0.0 }, nullptr },`;
  }
  if (type === "String") {
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::STRING, false, 0, { 0.0, 0.0, 0.0, 0.0 }, ${cppStringLiteral(JSON.parse(value))} },`;
  }
  const componentCount = type === "Vector2" ? 2 : type === "Vector3" ? 3 : type === "Color" ? 4 : 0;
  const match = componentCount > 0 ? new RegExp(`^${type}\\(([^)]*)\\)$`).exec(value) : null;
  if (match) {
    const components = match[1].split(",").map((component) => component.trim());
    if (components.length !== componentCount || components.some((component) => !Number.isFinite(Number(component)))) {
      throw new Error(`Invalid builtin default argument '${type} ${value}'.`);
    }
    while (components.length < 4) components.push("0.0");
    return `${prefix}GodotTSXGeneratedBuiltinDefaultKind::${type.toUpperCase()}, false, 0, { ${components.join(", ")} }, nullptr },`;
  }
  throw new Error(`Unsupported native builtin default argument '${type} ${value}'.`);
}

function methodOutcomeArgsTuple(method, className) {
  const types = (method.arguments || []).map((argument, index) => {
    return isPackedArrayType(argument.type)
      ? argument.type
      : tsType(argument.type, {
        kind: "method-arg",
        className,
        memberName: method.name,
        argName: argument.name || `arg${index}`,
      });
  });
  const fixedTypes = types.join(", ");
  const varargTail = method.isVararg
    ? `${fixedTypes ? ", " : ""}...GodotVariant[]`
    : "";
  return `readonly [${fixedTypes}${varargTail}]`;
}

function typedArrayType(innerType) {
  return `GodotArray<${tsContainerElementType(normalizeContainerTypeDescriptor(innerType))}>`;
}

function typedDictionaryType(innerType) {
  const [keyType, valueType] = innerType.split(";");
  return `GodotDictionary<${dictionaryKeyType(normalizeContainerTypeDescriptor(keyType))}, ${tsContainerElementType(normalizeContainerTypeDescriptor(valueType))}>`;
}

function dictionaryKeyType(type) {
  const mapped = tsType(type);
  return mapped === "number" || mapped === "string" ? mapped : "string";
}

function tsContainerElementType(type) {
  const normalized = String(type || "Variant").trim();
  if (normalized === "Array") return "GodotArray<GodotVariant>";
  if (normalized === "Dictionary") return "GodotDictionary<string, GodotVariant>";
  return tsType(normalized);
}

function normalizeContainerTypeDescriptor(type) {
  const normalized = String(type || "Variant").trim();
  const separator = normalized.indexOf(":");
  if (separator < 0) {
    return normalized || "Variant";
  }
  const className = normalized.slice(separator + 1).trim();
  if (className) {
    return className;
  }
  const codeText = normalized.slice(0, separator).split("/")[0];
  const code = Number.parseInt(codeText, 10);
  return GODOT_VARIANT_TYPE_BY_CODE.get(code) || "Variant";
}

function write(fileName, content) {
  fs.mkdirSync(outDir, { recursive: true });
  writeIfChanged(path.join(outDir, fileName), `${content}\n`);
}

function writeIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) {
    return;
  }
  fs.writeFileSync(filePath, content, "utf8");
}

function writeNative(fileName, content) {
  fs.mkdirSync(nativeGeneratedDir, { recursive: true });
  writeIfChanged(path.join(nativeGeneratedDir, fileName), `${content}\n`);
}

function methodKey(cls, method) {
  return `${cls.name}.${method.name}`;
}

function propertyKey(cls, property) {
  return `${cls.name}.${property.name}`;
}

function signalKey(cls, signal) {
  return `${cls.name}.${signal.name}`;
}

function enumKey(cls, enumDef) {
  return `${cls.name}.${enumDef.name}`;
}

function constantKey(cls, constant) {
  return `${cls.name}.${constant.name}`;
}

function globalEnumKey(enumDef) {
  return enumDef.name;
}

function globalConstantKey(constant) {
  return constant.name;
}

function utilityFunctionKey(fn) {
  return fn.name;
}

function builtinClassKey(cls) {
  return cls.name;
}

function builtinMethodKey(cls, method) {
  return `${cls.name}.${method.name}`;
}

function exportedEnumName(cls, enumDef) {
  return safeIdentifier(`${cls.name}${pascalExportName(enumDef.name)}`, "GodotEnum");
}

function exportedGlobalEnumName(enumDef) {
  return safeIdentifier(`GodotGlobal${pascalExportName(enumDef.name)}`, "GodotGlobalEnum");
}

function exportedConstantName(cls, constant) {
  return safeIdentifier(`${cls.name}${pascalExportName(constant.name)}`, "GodotConstant");
}

function exportedGlobalConstantName(constant) {
  return safeIdentifier(`GodotGlobal${pascalExportName(constant.name)}`, "GodotGlobalConstant");
}

function exportedSignalHandlerName(cls, signal) {
  return safeIdentifier(`${cls.name}${pascalExportName(signal.name)}Handler`, "GodotSignalHandler");
}

function createRegistryEnumTypeNames(registry) {
  const enumTypes = new Map();
  for (const enumDef of registry.globalEnums || []) {
    enumTypes.set(`enum::${enumDef.name}`, exportedGlobalEnumName(enumDef));
    enumTypes.set(`bitfield::${enumDef.name}`, exportedGlobalEnumName(enumDef));
  }
  for (const cls of registry.classes) {
    for (const enumDef of cls.enums || []) {
      enumTypes.set(`enum::${cls.name}.${enumDef.name}`, exportedEnumName(cls, enumDef));
      enumTypes.set(`bitfield::${cls.name}.${enumDef.name}`, exportedEnumName(cls, enumDef));
    }
  }
  return enumTypes;
}

function isSingleton(cls, singletonTypes) {
  return singletonTypes.has(cls.name);
}

function isConstructible(cls, singletonTypes) {
  return cls.isInstantiable !== false && !cls.isAbstract && !isSingleton(cls, singletonTypes);
}

function emitIds(registry) {
  const classIds = Object.fromEntries(registry.classes.map((cls, index) => [cls.name, 100000 + index]));
  const methodIds = {};
  const propertyIds = {};
  const signalIds = {};
  const enumIds = {};
  const constantIds = {};
  const enumBitfieldFlags = {};
  const globalEnumIds = {};
  const globalConstantIds = {};
  const utilityFunctionIds = {};
  const builtinClassIds = {};
  const builtinMethodIds = {};
  let nextMethodId = 200000;
  let nextPropertyId = 300000;
  let nextSignalId = 400000;
  let nextEnumId = 500000;
  let nextConstantId = 600000;
  let nextGlobalEnumId = 700000;
  let nextGlobalConstantId = 710000;
  let nextUtilityFunctionId = 720000;
  let nextBuiltinClassId = 800000;
  let nextBuiltinMethodId = 810000;

  for (const cls of registry.classes) {
    for (const method of cls.methods) methodIds[methodKey(cls, method)] = nextMethodId++;
    for (const property of cls.properties) propertyIds[propertyKey(cls, property)] = nextPropertyId++;
    for (const signal of cls.signals) signalIds[signalKey(cls, signal)] = nextSignalId++;
    for (const enumDef of cls.enums || []) {
      enumIds[enumKey(cls, enumDef)] = nextEnumId++;
      enumBitfieldFlags[enumKey(cls, enumDef)] = enumDef.isBitfield === true || enumDef.is_bitfield === true;
    }
    for (const constant of cls.constants || []) constantIds[constantKey(cls, constant)] = nextConstantId++;
  }
  for (const enumDef of registry.globalEnums || []) globalEnumIds[globalEnumKey(enumDef)] = nextGlobalEnumId++;
  for (const constant of registry.globalConstants || []) {
    globalConstantIds[globalConstantKey(constant)] = nextGlobalConstantId++;
  }
  for (const fn of registry.utilityFunctions || []) utilityFunctionIds[utilityFunctionKey(fn)] = nextUtilityFunctionId++;
  for (const cls of registry.builtinClasses || []) builtinClassIds[builtinClassKey(cls)] = nextBuiltinClassId++;
  for (const cls of registry.builtinClasses || []) {
    for (const method of cls.methods || []) {
      builtinMethodIds[builtinMethodKey(cls, method)] = nextBuiltinMethodId++;
    }
  }

  write(
    "godot.full.ids.ts",
    [
      `export const GODOT_FULL_CLASS_IDS = ${JSON.stringify(classIds, null, 2)} as const;`,
      `export const GODOT_FULL_METHOD_IDS = ${JSON.stringify(methodIds, null, 2)} as const;`,
      `export const GODOT_FULL_PROPERTY_IDS = ${JSON.stringify(propertyIds, null, 2)} as const;`,
      `export const GODOT_FULL_SIGNAL_IDS = ${JSON.stringify(signalIds, null, 2)} as const;`,
      `export const GODOT_FULL_ENUM_IDS = ${JSON.stringify(enumIds, null, 2)} as const;`,
      `export const GODOT_FULL_CONSTANT_IDS = ${JSON.stringify(constantIds, null, 2)} as const;`,
      `export const GODOT_FULL_ENUM_BITFIELD_FLAGS = ${JSON.stringify(enumBitfieldFlags, null, 2)} as const;`,
      `export const GODOT_FULL_GLOBAL_ENUM_IDS = ${JSON.stringify(globalEnumIds, null, 2)} as const;`,
      `export const GODOT_FULL_GLOBAL_CONSTANT_IDS = ${JSON.stringify(globalConstantIds, null, 2)} as const;`,
      `export const GODOT_FULL_UTILITY_FUNCTION_IDS = ${JSON.stringify(utilityFunctionIds, null, 2)} as const;`,
      `export const GODOT_FULL_BUILTIN_CLASS_IDS = ${JSON.stringify(builtinClassIds, null, 2)} as const;`,
      `export const GODOT_FULL_BUILTIN_METHOD_IDS = ${JSON.stringify(builtinMethodIds, null, 2)} as const;`,
    ].join("\n\n"),
  );

  return {
    builtinClassIds,
    builtinMethodIds,
  };
}

function emitGlobalEnumExports(registry) {
  return (registry.globalEnums || []).map((enumDef) => {
    const name = exportedGlobalEnumName(enumDef);
    const entries = enumDef.values.map((value) => `  ${safeIdentifier(value.name)}: ${JSON.stringify(value.value)},`).join("\n");
    return [`export const ${name} = {`, entries, `} as const;`, `export type ${name} = (typeof ${name})[keyof typeof ${name}];`].join("\n");
  });
}

function emitDeclarationGlobalEnumExports(registry) {
  return (registry.globalEnums || []).map((enumDef) => {
    const name = exportedGlobalEnumName(enumDef);
    const entries = enumDef.values.map((value) => `  readonly ${safeIdentifier(value.name)}: ${JSON.stringify(value.value)};`).join("\n");
    return [`export declare const ${name}: {`, entries, `};`, `export type ${name} = (typeof ${name})[keyof typeof ${name}];`].join("\n");
  });
}

function emitGlobalConstantExports(registry) {
  return (registry.globalConstants || []).map((constant) => {
    const name = exportedGlobalConstantName(constant);
    return [`export const ${name} = ${JSON.stringify(constant.value)} as const;`, `export type ${name} = typeof ${name};`].join("\n");
  });
}

function emitDeclarationGlobalConstantExports(registry) {
  return (registry.globalConstants || []).map((constant) => {
    const name = exportedGlobalConstantName(constant);
    return [`export declare const ${name}: ${JSON.stringify(constant.value)};`, `export type ${name} = typeof ${name};`].join("\n");
  });
}

function emitEnumExports(cls) {
  return (cls.enums || []).map((enumDef) => {
    const name = exportedEnumName(cls, enumDef);
    const entries = enumDef.values.map((value) => `  ${safeIdentifier(value.name)}: ${JSON.stringify(value.value)},`).join("\n");
    return [`export const ${name} = {`, entries, `} as const;`, `export type ${name} = (typeof ${name})[keyof typeof ${name}];`].join("\n");
  });
}

function emitDeclarationEnumExports(cls) {
  return (cls.enums || []).map((enumDef) => {
    const name = exportedEnumName(cls, enumDef);
    const entries = enumDef.values.map((value) => `  readonly ${safeIdentifier(value.name)}: ${JSON.stringify(value.value)};`).join("\n");
    return [`export declare const ${name}: {`, entries, `};`, `export type ${name} = (typeof ${name})[keyof typeof ${name}];`].join("\n");
  });
}

function emitConstantExports(cls) {
  return (cls.constants || []).map((constant) => {
    const name = exportedConstantName(cls, constant);
    return [`export const ${name} = ${JSON.stringify(constant.value)} as const;`, `export type ${name} = typeof ${name};`].join("\n");
  });
}

function emitDeclarationConstantExports(cls) {
  return (cls.constants || []).map((constant) => {
    const name = exportedConstantName(cls, constant);
    return [`export declare const ${name}: ${JSON.stringify(constant.value)};`, `export type ${name} = typeof ${name};`].join("\n");
  });
}

function emitSignalHandlerType(cls, signal) {
  const signalArgs = signal.arguments || [];
  const argNames = uniqueArgumentNames(signalArgs);
  const args = signalArgs
    .map((arg, index) => `${argNames[index]}: ${tsType(arg.type, {
      kind: "signal-arg",
      className: cls.name,
      memberName: signal.name,
      argName: arg.name || `arg${index}`,
    })}`)
    .join(", ");
  return `export type ${exportedSignalHandlerName(cls, signal)} = (${args}) => void;`;
}

function emitStaticMetadata(cls) {
  const enumLines = (cls.enums || []).map((enumDef) => {
    const name = exportedEnumName(cls, enumDef);
    return `  static readonly ${name} = ${name};`;
  });
  const constantLines = (cls.constants || []).map((constant) => {
    const name = exportedConstantName(cls, constant);
    return `  static readonly ${name} = ${name};`;
  });
  return [...enumLines, ...constantLines];
}

function emitDeclarationStaticMetadata(cls) {
  const enumLines = (cls.enums || []).map((enumDef) => {
    const name = exportedEnumName(cls, enumDef);
    return `  static readonly ${name}: typeof ${name};`;
  });
  const constantLines = (cls.constants || []).map((constant) => {
    const name = exportedConstantName(cls, constant);
    return `  static readonly ${name}: typeof ${name};`;
  });
  return [...enumLines, ...constantLines];
}

function utilityMethodArgs(fn, mode = "normal") {
  const argNames = uniqueArgumentNames(fn.arguments || []);
  const args = (fn.arguments || []).map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, undefined, mode)}`);
  if (fn.isVararg) {
    args.push("...varargs: readonly GodotVariant[]");
  }
  const argList = fn.isVararg ? `[${[...argNames, "...varargs"].join(", ")}]` : `[${argNames.join(", ")}]`;
  return { args: args.join(", "), argList };
}

function emitUtilityFunctions(registry) {
  const lines = ["export class GodotUtilityFunctions {"];
  const usedNames = new Set();
  for (const fn of registry.utilityFunctions || []) {
    const publicName = safePublicName(fn.name, usedNames);
    const { args, argList } = utilityMethodArgs(fn, "normal");
    const returnType = tsType(fn.returnType);
    const key = JSON.stringify(utilityFunctionKey(fn));
    lines.push(`  static ${publicName}(${args}): ${returnType} {`);
    lines.push(`    return getGodotRuntimeBridge().callUtilityFunction(GODOT_FULL_UTILITY_FUNCTION_IDS[${key}], ${argList}) as ${returnType};`);
    lines.push("  }");
  }
  lines.push("}");
  return lines.join("\n");
}

function emitDeclarationUtilityFunctions(registry) {
  const lines = ["export declare class GodotUtilityFunctions {"];
  const usedNames = new Set();
  for (const fn of registry.utilityFunctions || []) {
    const publicName = safePublicName(fn.name, usedNames);
    const { args } = utilityMethodArgs(fn, "normal");
    lines.push(`  static ${publicName}(${args}): ${tsType(fn.returnType)};`);
  }
  lines.push("}");
  return lines.join("\n");
}

function normalizeBuiltinMethodMetadata(methods) {
  return (methods || []).map((method) => ({
    name: method.name,
    return_type: method.returnType || "void",
    arguments: (method.arguments || []).map((arg) => ({
      name: arg.name || "",
      type: arg.type || "Variant",
      ...(isPackedArrayType(arg.type) ? { input_type: tsArgumentType(arg.type) } : {}),
      ...(Object.hasOwn(arg, "meta") ? { meta: arg.meta } : {}),
      default_value: Object.hasOwn(arg, "defaultValue") ? arg.defaultValue : null,
    })),
    is_const: method.isConst === true,
    is_static: method.isStatic === true,
    is_vararg: method.isVararg === true,
    hash: Number(method.hash || 0),
  }));
}

function normalizeBuiltinConstructorMetadata(cls) {
  return (cls.constructors || []).map((constructor, index) => ({
    index: Number.isInteger(constructor.index) ? constructor.index : index,
    return_type: cls.name,
    return_mode: isPackedArrayType(cls.name) ? "native-wrapper" : "value",
    arguments: (constructor.arguments || []).map((arg) => ({
      name: arg.name || "",
      type: arg.type || "Variant",
      ...(isPackedArrayType(arg.type) ? { input_type: tsArgumentType(arg.type) } : {}),
      ...(Object.hasOwn(arg, "meta") ? { meta: arg.meta } : {}),
      default_value: Object.hasOwn(arg, "defaultValue") ? arg.defaultValue : null,
    })),
  }));
}

function emitBuiltinClassMetadata(registry) {
  const entries = (registry.builtinClasses || [])
    .map((cls) => {
      const key = JSON.stringify(cls.name);
      return [
        `  ${key}: {`,
        `    id: GODOT_FULL_BUILTIN_CLASS_IDS[${key}],`,
        `    name: ${key},`,
        `    members: ${JSON.stringify(cls.members || [], null, 4).replace(/\n/g, "\n    ")},`,
        `    constants: ${JSON.stringify(cls.constants || [], null, 4).replace(/\n/g, "\n    ")},`,
        `    enums: ${JSON.stringify(cls.enums || [], null, 4).replace(/\n/g, "\n    ")},`,
        `    constructors: ${JSON.stringify(normalizeBuiltinConstructorMetadata(cls), null, 4).replace(/\n/g, "\n    ")},`,
        `    methods: ${JSON.stringify(normalizeBuiltinMethodMetadata(cls.methods), null, 4).replace(/\n/g, "\n    ")},`,
        "  },",
      ].join("\n");
    })
    .join("\n");
  return [`export const GODOT_FULL_BUILTIN_CLASS_METADATA = {`, entries, `} as const;`].join("\n");
}

function emitDeclarationBuiltinClassMetadata() {
  return [
    "export declare const GODOT_FULL_BUILTIN_CLASS_METADATA: Record<string, {",
    "  readonly id: string;",
    "  readonly name: string;",
    "  readonly members: readonly unknown[];",
    "  readonly constants: readonly unknown[];",
    "  readonly enums: readonly unknown[];",
    "  readonly constructors: readonly unknown[];",
    "  readonly methods: readonly unknown[];",
    "}>;",
  ].join("\n");
}

function builtinMethodArgs(method) {
  const argNames = uniqueArgumentNames(method.arguments || []);
  const args = (method.arguments || []).map((arg, index) => {
    const optional = arg.defaultValue !== null ? "?" : "";
    return `${argNames[index]}${optional}: ${tsArgumentType(arg.type)}`;
  });
  let varargName = "varargs";
  while (argNames.includes(varargName)) varargName += "_";
  if (method.isVararg) args.push(`...${varargName}: GodotVariant[]`);
  const argumentItems = [...argNames, ...(method.isVararg ? [`...${varargName}`] : [])];
  const rawArgList = `[${argumentItems.join(", ")}]`;
  const argList = minimumArgumentCount(method) < (method.arguments || []).length
    ? `${rawArgList}.slice(0, arguments.length)`
    : rawArgList;
  return { args: args.join(", "), argList, argNames, varargName };
}

function builtinFacadeClasses(registry) {
  return (registry.builtinClasses || []).filter((cls) => (cls.methods || []).length > 0);
}

const BUILTIN_FACADE_HOSTS = new Map([
  ["NodePath", { exportName: "NodePathVariant", moduleName: "../godot-variant-types.js" }],
  ["RID", { exportName: "RidVariant", moduleName: "../godot-variant-types.js" }],
  ["Callable", { exportName: "CallableVariant", moduleName: "../godot-variant-types.js" }],
  ["Signal", { exportName: "SignalVariant", moduleName: "../godot-variant-types.js" }],
  ["Array", { exportName: "GodotArray", moduleName: "../godot-native-containers.js" }],
  ["Dictionary", { exportName: "GodotDictionary", moduleName: "../godot-native-containers.js" }],
  ...[...PACKED_ARRAY_SNAPSHOT_TYPES.keys()].map((name) => [
    name,
    { exportName: name, moduleName: "../godot-native-containers.js" },
  ]),
]);

const NATIVE_BUILTIN_FACADE_METHODS = new Map([
  ["Array.get", "get"],
  ["Array.set", "set"],
  ["Array.clear", "clear"],
  ["Array.erase", "erase"],
  ["Array.duplicate", "duplicate"],
  ["Dictionary.get", "get"],
  ["Dictionary.set", "set"],
  ["Dictionary.has", "has"],
  ["Dictionary.clear", "clear"],
  ["Dictionary.erase", "erase"],
  ["Dictionary.duplicate", "duplicate"],
  ...[...PACKED_ARRAY_SNAPSHOT_TYPES.keys()].flatMap((className) => [
    [`${className}.get`, "get"],
    [`${className}.set`, "set"],
    [`${className}.clear`, "clear"],
    [`${className}.duplicate`, "duplicate"],
  ]),
]);

function builtinFacadeHost(cls) {
  if (GODOT_TYPED_API_VALUE_TYPE_SET.has(cls.name)) {
    return { exportName: cls.name, moduleName: "../godot-typed-api.js" };
  }
  return BUILTIN_FACADE_HOSTS.get(cls.name) || null;
}

function builtinUtilityFacadeName(className) {
  if (className === "String") return "GodotString";
  if (className === "StringName") return "GodotStringName";
  return null;
}

function builtinMethodCallArgs(method, callbackArgumentOffset = 0) {
  const { argNames, varargName } = builtinMethodArgs(method);
  const items = [...argNames, ...(method.isVararg ? [`...${varargName}`] : [])];
  const raw = `[${items.join(", ")}]`;
  if (minimumArgumentCount(method) >= (method.arguments || []).length) return raw;
  const length = callbackArgumentOffset === 0
    ? "arguments.length"
    : `Math.max(0, arguments.length - ${callbackArgumentOffset})`;
  return `${raw}.slice(0, ${length})`;
}

function emitBuiltinUtilityFacade(cls) {
  const facadeName = builtinUtilityFacadeName(cls.name);
  if (facadeName === null) return [];
  const lines = [`export class ${facadeName} {`];
  const usedNames = new Set(["length", "name", "prototype", "caller", "arguments"]);
  for (const method of cls.methods || []) {
    const publicName = safePublicName(method.name, usedNames);
    const { args } = builtinMethodArgs(method);
    const returnType = tsType(method.returnType);
    const classKey = JSON.stringify(builtinClassKey(cls));
    const methodKeyText = JSON.stringify(builtinMethodKey(cls, method));
    lines.push(`  // @generated-builtin-facade ${builtinMethodKey(cls, method)}`);
    if (method.isStatic) {
      lines.push(`  static ${publicName}(${args}): ${returnType} {`);
      lines.push("    return getGodotRuntimeBridge().callStaticBuiltinMethod(");
      lines.push(`      GODOT_FULL_BUILTIN_CLASS_IDS[${classKey}],`);
      lines.push(`      GODOT_FULL_BUILTIN_METHOD_IDS[${methodKeyText}],`);
      lines.push(`      ${builtinMethodCallArgs(method)},`);
    } else {
      const baseType = cls.name === "String" ? "string" : "string";
      const separator = args.length > 0 ? `, ${args}` : "";
      lines.push(`  static ${publicName}(value: ${baseType}${separator}): ${returnType} {`);
      lines.push("    return getGodotRuntimeBridge().callBuiltinMethod(");
      lines.push(`      GODOT_FULL_BUILTIN_CLASS_IDS[${classKey}],`);
      lines.push(`      GODOT_FULL_BUILTIN_METHOD_IDS[${methodKeyText}],`);
      lines.push("      value,");
      lines.push(`      ${builtinMethodCallArgs(method, 1)},`);
    }
    lines.push(`    ) as ${returnType};`);
    lines.push("  }");
  }
  lines.push("}");
  return lines;
}

function emitBuiltinMethodFacades(registry) {
  const lines = [
    ...builtinFacadeClasses(registry).flatMap(emitBuiltinUtilityFacade),
    "const GODOT_NATIVE_BUILTIN_FACADE_METHODS = new Set<string>([",
    ...[...NATIVE_BUILTIN_FACADE_METHODS.keys()].map((key) => `  ${JSON.stringify(key)},`),
    "]);",
    "",
    "function installGodotBuiltinMethodFacade(",
    "  target: object,",
    "  publicName: string,",
    "  builtinKey: string,",
    "  implementation: (...args: never[]) => unknown,",
    "): void {",
    "  const existing = globalThis.Object.getOwnPropertyDescriptor(target, publicName);",
    "  if (existing !== undefined) {",
    "    const trustedNativeMethod = GODOT_NATIVE_BUILTIN_FACADE_METHODS.has(builtinKey) &&",
    "      typeof existing.value === \"function\" && existing.writable === false &&",
    "      existing.configurable === false && existing.enumerable === false;",
    "    if (trustedNativeMethod) return;",
    "    throw new Error(`JSB_BUILTIN_FACADE_COLLISION: ${builtinKey} cannot replace ${publicName}.`);",
    "  }",
    "  globalThis.Object.defineProperty(target, publicName, {",
    "    value: implementation,",
    "    writable: false,",
    "    configurable: false,",
    "    enumerable: false,",
    "  });",
    "}",
    "",
    "function installGodotBuiltinMethodFacades(): void {",
  ];
  for (const cls of builtinFacadeClasses(registry)) {
    const host = builtinFacadeHost(cls);
    if (host === null) continue;
    const usedNames = new Set(["constructor", "__godotType", "toTypedBuffer", "toArray", "toGodotVariant"]);
    for (const method of cls.methods || []) {
      const publicName = safePublicName(method.name, usedNames);
      const { args } = builtinMethodArgs(method);
      const returnType = tsType(method.returnType);
      const callableFunctionFactory = cls.name === "Callable" && method.name === "create" && method.isStatic;
      const facadeArgs = callableFunctionFactory
        ? "variant: GodotVariant | GodotCallableFunction, method?: string"
        : args;
      const classKey = JSON.stringify(builtinClassKey(cls));
      const methodKeyText = JSON.stringify(builtinMethodKey(cls, method));
      const target = method.isStatic ? host.exportName : `${host.exportName}.prototype`;
      const receiverType = host.exportName;
      const builtinKey = builtinMethodKey(cls, method);
      const expectedNativePublicName = NATIVE_BUILTIN_FACADE_METHODS.get(builtinKey);
      if (expectedNativePublicName !== undefined && expectedNativePublicName !== publicName) {
        throw new Error(`Native builtin facade mapping '${builtinKey}' expected '${expectedNativePublicName}', got '${publicName}'.`);
      }
      lines.push(`  // @generated-builtin-facade ${builtinMethodKey(cls, method)}`);
      if (callableFunctionFactory) {
        lines.push("  // @generated-callable-function-factory Callable.create(Function)");
      }
      if (expectedNativePublicName !== undefined) {
        lines.push(`  // @generated-native-builtin-facade-reuse ${builtinKey}`);
      }
      lines.push("  installGodotBuiltinMethodFacade(");
      lines.push(`    ${target},`);
      lines.push(`    ${JSON.stringify(publicName)},`);
      lines.push(`    ${JSON.stringify(builtinKey)},`);
      lines.push(`    function(${method.isStatic ? "" : `this: ${receiverType}${facadeArgs.length > 0 ? ", " : ""}`}${facadeArgs}): ${returnType} {`);
      if (method.isStatic) {
        if (callableFunctionFactory) {
          lines.push("    if (typeof variant === \"function\" && method === undefined) {");
          lines.push("      const factory = getGodotRuntimeBridge().createCallableFromFunction;");
          lines.push("      if (typeof factory !== \"function\") {");
          lines.push("        throw new Error(\"JSB_METHOD_NOT_BOUND: native callable function factory is not installed.\");");
          lines.push("      }");
          lines.push("      return factory(variant as GodotCallableFunction) as " + returnType + ";");
          lines.push("    }");
        }
        lines.push("    return getGodotRuntimeBridge().callStaticBuiltinMethod(");
        lines.push(`      GODOT_FULL_BUILTIN_CLASS_IDS[${classKey}],`);
        lines.push(`      GODOT_FULL_BUILTIN_METHOD_IDS[${methodKeyText}],`);
        lines.push(callableFunctionFactory
          ? "      method === undefined ? [variant] : [variant, method],"
          : `      ${builtinMethodCallArgs(method)},`);
        lines.push(`    ) as ${returnType};`);
        lines.push("    },");
        lines.push("  );");
        continue;
      }
      const jsFastPath = emitBuiltinMethodJsFastPath(cls, method, publicName, returnType);
      if (jsFastPath.length > 0) {
        lines.push(...jsFastPath);
        lines.push("    },");
        lines.push("  );");
        continue;
      }
      lines.push("    return getGodotRuntimeBridge().callBuiltinMethod(");
      lines.push(`      GODOT_FULL_BUILTIN_CLASS_IDS[${classKey}],`);
      lines.push(`      GODOT_FULL_BUILTIN_METHOD_IDS[${methodKeyText}],`);
      lines.push("      this,");
      lines.push(`      ${builtinMethodCallArgs(method)},`);
      lines.push(`    ) as ${returnType};`);
      lines.push("    },");
      lines.push("  );");
    }
  }
  lines.push("}");
  lines.push("installGodotBuiltinMethodFacades();");
  return lines.join("\n");
}

function squareExpression(components, target = "this") {
  return components.map((component) => `${target}.${component} * ${target}.${component}`).join(" + ");
}

function squaredDistanceExpression(components, target = "to") {
  return components.map((component) => {
    return `(this.${component} - ${target}.${component}) * (this.${component} - ${target}.${component})`;
  }).join(" + ");
}

function vectorLengthFastPath(components) {
  return (returnType) => [`    return Math.sqrt(${squareExpression(components)}) as ${returnType};`];
}

function vectorLengthSquaredFastPath(components) {
  return (returnType) => [`    return (${squareExpression(components)}) as ${returnType};`];
}

function vectorDistanceFastPath(components) {
  return (returnType) => [`    return Math.sqrt(${squaredDistanceExpression(components)}) as ${returnType};`];
}

function vectorDistanceSquaredFastPath(components) {
  return (returnType) => [`    return (${squaredDistanceExpression(components)}) as ${returnType};`];
}

function vectorNormalizedFastPath(className, components, zeroComponents) {
  return (returnType) => [
    `    const length = Math.sqrt(${squareExpression(components)});`,
    "    if (length === 0) {",
    `      return new ${className}(${zeroComponents.join(", ")}) as ${returnType};`,
    "    }",
    `    return new ${className}(${components.map((component) => `this.${component} / length`).join(", ")}) as ${returnType};`,
  ];
}

function quaternionNormalizedFastPath(returnType) {
  return [
    "    const length = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);",
    "    return new Quaternion(this.x / length, this.y / length, this.z / length, this.w / length) as " + returnType + ";",
  ];
}

function dotFastPath(components) {
  return (returnType) => [
    `    return (${components.map((component) => `this.${component} * with_.${component}`).join(" + ")}) as ${returnType};`,
  ];
}

function vectorAbsFastPath(className, components) {
  return (returnType) => [
    `    return new ${className}(${components.map((component) => `Math.abs(this.${component})`).join(", ")}) as ${returnType};`,
  ];
}

function vectorSignFastPath(className, components) {
  return (returnType) => [
    `    return new ${className}(${components.map((component) => `Math.sign(this.${component})`).join(", ")}) as ${returnType};`,
  ];
}

function vectorComponentFastPath(className, components, operation) {
  return (returnType) => [
    `    return new ${className}(${components.map((component) => `${operation}(this.${component})`).join(", ")}) as ${returnType};`,
  ];
}

function vectorIsFiniteFastPath(components) {
  return (returnType) => [
    `    return (${components.map((component) => `Number.isFinite(this.${component})`).join(" && ")}) as ${returnType};`,
  ];
}

function rectCenterFastPath(className, vectorClassName, integer = false) {
  return (returnType) => {
    const xExpression = `this.position.x + this.size.x / 2`;
    const yExpression = `this.position.y + this.size.y / 2`;
    return [
      integer
        ? `    return new ${vectorClassName}(Math.trunc(${xExpression}), Math.trunc(${yExpression})) as ${returnType};`
        : `    return new ${vectorClassName}(${xExpression}, ${yExpression}) as ${returnType};`,
    ];
  };
}

function rectAreaFastPath(returnType) {
  return [
    "    return (this.size.x * this.size.y) as " + returnType + ";",
  ];
}

function rectHasAreaFastPath(returnType) {
  return [
    "    return (this.size.x > 0 && this.size.y > 0) as " + returnType + ";",
  ];
}

function aabbCenterFastPath(returnType) {
  return [
    "    return new Vector3(",
    "      this.position.x + this.size.x / 2,",
    "      this.position.y + this.size.y / 2,",
    "      this.position.z + this.size.z / 2,",
    "    ) as " + returnType + ";",
  ];
}

function aabbVolumeFastPath(returnType) {
  return [
    "    return (this.size.x * this.size.y * this.size.z) as " + returnType + ";",
  ];
}

function aabbHasVolumeFastPath(returnType) {
  return [
    "    return (this.size.x > 0 && this.size.y > 0 && this.size.z > 0) as " + returnType + ";",
  ];
}

function aabbHasSurfaceFastPath(returnType) {
  return [
    "    return (",
    "      (this.size.x > 0 && this.size.y > 0) ||",
    "      (this.size.x > 0 && this.size.z > 0) ||",
    "      (this.size.y > 0 && this.size.z > 0)",
    "    ) as " + returnType + ";",
  ];
}

function localFastPath(publicName, argCount, emit) {
  return { publicName, argCount, emit };
}

const PURE_BUILTIN_METHOD_JS_FAST_PATHS = new Map([
  ["Vector2.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y"]))],
  ["Vector2.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y"]))],
  ["Vector2.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y"]))],
  ["Vector2.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y"]))],
  ["Vector2.normalized", localFastPath("normalized", 0, vectorNormalizedFastPath("Vector2", ["x", "y"], [0, 0]))],
  ["Vector2.dot", localFastPath("dot", 1, dotFastPath(["x", "y"]))],
  ["Vector2.cross", localFastPath("cross", 1, (returnType) => [
    "    return (this.x * with_.y - this.y * with_.x) as " + returnType + ";",
  ])],
  ["Vector2.abs", localFastPath("abs", 0, vectorComponentFastPath("Vector2", ["x", "y"], "Math.abs"))],
  ["Vector2.sign", localFastPath("sign", 0, vectorSignFastPath("Vector2", ["x", "y"]))],
  ["Vector2.floor", localFastPath("floor", 0, vectorComponentFastPath("Vector2", ["x", "y"], "Math.floor"))],
  ["Vector2.ceil", localFastPath("ceil", 0, vectorComponentFastPath("Vector2", ["x", "y"], "Math.ceil"))],
  ["Vector2.is_finite", localFastPath("isFinite", 0, vectorIsFiniteFastPath(["x", "y"]))],
  ["Vector2i.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y"]))],
  ["Vector2i.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y"]))],
  ["Vector2i.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y"]))],
  ["Vector2i.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y"]))],
  ["Vector2i.abs", localFastPath("abs", 0, vectorAbsFastPath("Vector2i", ["x", "y"]))],
  ["Vector2i.sign", localFastPath("sign", 0, vectorSignFastPath("Vector2i", ["x", "y"]))],
  ["Vector3.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y", "z"]))],
  ["Vector3.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y", "z"]))],
  ["Vector3.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y", "z"]))],
  ["Vector3.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y", "z"]))],
  ["Vector3.normalized", localFastPath("normalized", 0, vectorNormalizedFastPath("Vector3", ["x", "y", "z"], [0, 0, 0]))],
  ["Vector3.dot", localFastPath("dot", 1, dotFastPath(["x", "y", "z"]))],
  ["Vector3.cross", localFastPath("cross", 1, (returnType) => [
    "    return new Vector3(",
    "      this.y * with_.z - this.z * with_.y,",
    "      this.z * with_.x - this.x * with_.z,",
    "      this.x * with_.y - this.y * with_.x,",
    "    ) as " + returnType + ";",
  ])],
  ["Vector3.abs", localFastPath("abs", 0, vectorComponentFastPath("Vector3", ["x", "y", "z"], "Math.abs"))],
  ["Vector3.sign", localFastPath("sign", 0, vectorSignFastPath("Vector3", ["x", "y", "z"]))],
  ["Vector3.floor", localFastPath("floor", 0, vectorComponentFastPath("Vector3", ["x", "y", "z"], "Math.floor"))],
  ["Vector3.ceil", localFastPath("ceil", 0, vectorComponentFastPath("Vector3", ["x", "y", "z"], "Math.ceil"))],
  ["Vector3.is_finite", localFastPath("isFinite", 0, vectorIsFiniteFastPath(["x", "y", "z"]))],
  ["Vector3i.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y", "z"]))],
  ["Vector3i.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y", "z"]))],
  ["Vector3i.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y", "z"]))],
  ["Vector3i.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y", "z"]))],
  ["Vector3i.abs", localFastPath("abs", 0, vectorAbsFastPath("Vector3i", ["x", "y", "z"]))],
  ["Vector3i.sign", localFastPath("sign", 0, vectorSignFastPath("Vector3i", ["x", "y", "z"]))],
  ["Vector4.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y", "z", "w"]))],
  ["Vector4.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y", "z", "w"]))],
  ["Vector4.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y", "z", "w"]))],
  ["Vector4.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y", "z", "w"]))],
  ["Vector4.normalized", localFastPath("normalized", 0, vectorNormalizedFastPath("Vector4", ["x", "y", "z", "w"], [0, 0, 0, 0]))],
  ["Vector4.dot", localFastPath("dot", 1, dotFastPath(["x", "y", "z", "w"]))],
  ["Vector4.abs", localFastPath("abs", 0, vectorComponentFastPath("Vector4", ["x", "y", "z", "w"], "Math.abs"))],
  ["Vector4.sign", localFastPath("sign", 0, vectorSignFastPath("Vector4", ["x", "y", "z", "w"]))],
  ["Vector4.floor", localFastPath("floor", 0, vectorComponentFastPath("Vector4", ["x", "y", "z", "w"], "Math.floor"))],
  ["Vector4.ceil", localFastPath("ceil", 0, vectorComponentFastPath("Vector4", ["x", "y", "z", "w"], "Math.ceil"))],
  ["Vector4.is_finite", localFastPath("isFinite", 0, vectorIsFiniteFastPath(["x", "y", "z", "w"]))],
  ["Vector4i.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y", "z", "w"]))],
  ["Vector4i.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y", "z", "w"]))],
  ["Vector4i.distance_to", localFastPath("distanceTo", 1, vectorDistanceFastPath(["x", "y", "z", "w"]))],
  ["Vector4i.distance_squared_to", localFastPath("distanceSquaredTo", 1, vectorDistanceSquaredFastPath(["x", "y", "z", "w"]))],
  ["Vector4i.abs", localFastPath("abs", 0, vectorAbsFastPath("Vector4i", ["x", "y", "z", "w"]))],
  ["Vector4i.sign", localFastPath("sign", 0, vectorSignFastPath("Vector4i", ["x", "y", "z", "w"]))],
  ["Quaternion.length", localFastPath("length", 0, vectorLengthFastPath(["x", "y", "z", "w"]))],
  ["Quaternion.length_squared", localFastPath("lengthSquared", 0, vectorLengthSquaredFastPath(["x", "y", "z", "w"]))],
  ["Quaternion.normalized", localFastPath("normalized", 0, quaternionNormalizedFastPath)],
  ["Quaternion.dot", localFastPath("dot", 1, dotFastPath(["x", "y", "z", "w"]))],
  ["Rect2.get_center", localFastPath("getCenter", 0, rectCenterFastPath("Rect2", "Vector2"))],
  ["Rect2.get_area", localFastPath("getArea", 0, rectAreaFastPath)],
  ["Rect2.has_area", localFastPath("hasArea", 0, rectHasAreaFastPath)],
  ["Rect2i.get_center", localFastPath("getCenter", 0, rectCenterFastPath("Rect2i", "Vector2i", true))],
  ["Rect2i.get_area", localFastPath("getArea", 0, rectAreaFastPath)],
  ["Rect2i.has_area", localFastPath("hasArea", 0, rectHasAreaFastPath)],
  ["AABB.get_center", localFastPath("getCenter", 0, aabbCenterFastPath)],
  ["AABB.get_volume", localFastPath("getVolume", 0, aabbVolumeFastPath)],
  ["AABB.has_volume", localFastPath("hasVolume", 0, aabbHasVolumeFastPath)],
  ["AABB.has_surface", localFastPath("hasSurface", 0, aabbHasSurfaceFastPath)],
  ["Color.lerp", localFastPath("lerp", 2, (returnType) => [
    "    return new Color(",
    "      this.r + (to.r - this.r) * weight,",
    "      this.g + (to.g - this.g) * weight,",
    "      this.b + (to.b - this.b) * weight,",
    "      this.a + (to.a - this.a) * weight,",
    "    ) as " + returnType + ";",
  ])],
]);

function emitBuiltinMethodJsFastPath(cls, method, publicName, returnType) {
  const rule = PURE_BUILTIN_METHOD_JS_FAST_PATHS.get(`${cls.name}.${method.name}`);
  if (!rule || rule.publicName !== publicName || rule.argCount !== (method.arguments || []).length) {
    return [];
  }
  return rule.emit(returnType);
}

function emitDeclarationBuiltinMethodFacades(registry) {
  const modulesByName = new Map();
  const utilityClasses = [];
  for (const cls of builtinFacadeClasses(registry)) {
    const utilityName = builtinUtilityFacadeName(cls.name);
    if (utilityName !== null) {
      const utilityLines = [`export declare class ${utilityName} {`];
      const utilityUsedNames = new Set(["length", "name", "prototype", "caller", "arguments"]);
      for (const method of cls.methods || []) {
        const publicName = safePublicName(method.name, utilityUsedNames);
        const { args } = builtinMethodArgs(method);
        const separator = args.length > 0 ? `, ${args}` : "";
        utilityLines.push(method.isStatic
          ? `  static ${publicName}(${args}): ${tsType(method.returnType)};`
          : `  static ${publicName}(value: string${separator}): ${tsType(method.returnType)};`);
      }
      utilityLines.push("}");
      utilityClasses.push(utilityLines.join("\n"));
    }
    const host = builtinFacadeHost(cls);
    if (host === null) continue;
    const usedNames = new Set(["constructor", "__godotType", "toTypedBuffer", "toArray", "toGodotVariant"]);
    const instanceLines = [];
    const staticLines = [];
    for (const method of cls.methods || []) {
      const publicName = safePublicName(method.name, usedNames);
      const { args } = builtinMethodArgs(method);
      if (cls.name === "Callable" && method.name === "create" && method.isStatic) {
        staticLines.push(`    function create(fn: GodotCallableFunction): ${tsType(method.returnType)};`);
        staticLines.push(`    function create(variant: GodotVariant, method: string): ${tsType(method.returnType)};`);
        continue;
      }
      (method.isStatic ? staticLines : instanceLines).push(
        `    ${method.isStatic ? "function " : ""}${publicName}(${args}): ${tsType(method.returnType)};`,
      );
    }
    const moduleParts = modulesByName.get(host.moduleName) || [];
    if (instanceLines.length > 0) moduleParts.push([`  interface ${host.exportName} {`, ...instanceLines, "  }"].join("\n"));
    if (staticLines.length > 0) moduleParts.push([`  namespace ${host.exportName} {`, ...staticLines, "  }"].join("\n"));
    modulesByName.set(host.moduleName, moduleParts);
  }
  const modules = [...modulesByName.entries()].map(([moduleName, parts]) => [
    `declare module ${JSON.stringify(moduleName)} {`,
    ...parts,
    "}",
  ].join("\n"));
  return [...utilityClasses, ...modules].join("\n\n");
}

function emitFullPublicExports(fullRuntimeSource, registry) {
  const classNames = new Set((registry.classes || []).map((cls) => cls.name));
  const exportedNames = [...fullRuntimeSource.matchAll(
    /^export\s+(?:class|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
  )].map((match) => match[1]);
  const publicNames = exportedNames.filter((name) => !classNames.has(name));
  if (new Set(exportedNames).size !== exportedNames.length) {
    throw new Error("Full API runtime contains duplicate top-level value exports.");
  }
  if (publicNames.length === 0) {
    throw new Error("Full API public barrel would be empty.");
  }
  return [
    "// 此文件由 generate-godot-full-api.cjs 生成；仅转出不与 typed class 冲突的公共值。",
    "export {",
    ...publicNames.map((name) => `  ${name},`),
    '} from "./godot.full.generated.js";',
  ].join("\n");
}

function cppStringLiteral(value) {
  return JSON.stringify(String(value ?? ""));
}

function emitNativeBuiltinMethodBindings(registry, ids) {
  const maxArgs = 16;
  const entries = [];
  const defaultTables = [];
  for (const cls of registry.builtinClasses || []) {
    const builtinClassId = ids.builtinClassIds[builtinClassKey(cls)];
    if (!Number.isFinite(builtinClassId)) {
      continue;
    }
    for (const method of cls.methods || []) {
      const methodId = ids.builtinMethodIds[builtinMethodKey(cls, method)];
      const methodHash = Number(method.hash || 0);
      const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
      if (!Number.isFinite(methodId) || methodHash === 0 || argumentTypes.length > maxArgs) {
        continue;
      }
      const argumentSlots = Array.from({ length: maxArgs }, (_, index) => {
        return index < argumentTypes.length ? cppStringLiteral(argumentTypes[index]) : "nullptr";
      });
      const defaults = (method.arguments || [])
        .map((argument, index) => cppBuiltinDefaultArgument(argument, index))
        .filter(Boolean);
      const defaultTableName = `DEFAULTS_${builtinClassId}_${methodId}`;
      if (defaults.length > 0) {
        defaultTables.push([
          `static constexpr GodotTSXGeneratedBuiltinDefaultArgument ${defaultTableName}[] = {`,
          ...defaults,
          "};",
        ].join("\n"));
      }
      entries.push([
        "  {",
        `    ${builtinClassId}u,`,
        `    ${methodId}u,`,
        `    ${cppStringLiteral(cls.name)},`,
        `    ${cppStringLiteral(method.name)},`,
        `    ${methodHash}u,`,
        `    ${cppStringLiteral(method.returnType || "void")},`,
        `    { ${argumentSlots.join(", ")} },`,
        `    ${argumentTypes.length},`,
        `    ${minimumArgumentCount(method)},`,
        `    ${method.isStatic === true ? "true" : "false"},`,
        `    ${method.isVararg === true ? "true" : "false"},`,
        `    ${method.isConst === true ? "true" : "false"},`,
        `    ${packedArrayArgumentSignature(method.arguments)},`,
        `    ${defaults.length > 0 ? defaultTableName : "nullptr"},`,
        `    ${defaults.length},`,
        "  },",
      ].join("\n"));
    }
  }

  writeNative(
    "godot_builtin_method_bindings.h",
    [
      "#pragma once",
      "",
      "#include <cstdint>",
      "",
      "namespace godot {",
      "",
      "static constexpr int GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS = 16;",
      "",
      "enum class GodotTSXGeneratedBuiltinDefaultKind : uint8_t {",
      "  NIL = 0,",
      "  BOOL,",
      "  INT,",
      "  FLOAT,",
      "  STRING,",
      "  VECTOR2,",
      "  VECTOR3,",
      "  COLOR,",
      "};",
      "",
      "struct GodotTSXGeneratedBuiltinDefaultArgument {",
      "  int argument_index;",
      "  GodotTSXGeneratedBuiltinDefaultKind kind;",
      "  bool bool_value;",
      "  int64_t int_value;",
      "  double components[4];",
      "  const char *string_value;",
      "};",
      "",
      "struct GodotTSXGeneratedBuiltinMethodBinding {",
      "  uint32_t builtin_class_id;",
      "  uint32_t method_id;",
      "  const char *builtin_class;",
      "  const char *method_name;",
      "  uint32_t method_hash;",
      "  const char *return_type;",
      "  const char *argument_types[GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS];",
      "  int argument_count;",
      "  int minimum_argument_count;",
      "  bool is_static;",
      "  bool is_vararg;",
      "  bool is_const;",
      "  uint64_t packed_array_signature;",
      "  const GodotTSXGeneratedBuiltinDefaultArgument *default_arguments;",
      "  int default_argument_count;",
      "};",
      "",
      "const GodotTSXGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(",
      "    uint32_t builtin_class_id,",
      "    uint32_t method_id);",
      "",
      "} // namespace godot",
    ].join("\n"),
  );

  writeNative(
    "godot_builtin_method_bindings.cpp",
    [
      "#include \"godot_builtin_method_bindings.h\"",
      "",
      "#include <cstddef>",
      "",
      "namespace godot {",
      "namespace {",
      "",
      ...defaultTables,
      ...(defaultTables.length > 0 ? [""] : []),
      "static constexpr GodotTSXGeneratedBuiltinMethodBinding GENERATED_GODOT_BUILTIN_METHOD_BINDINGS[] = {",
      ...entries,
      "};",
      "",
      "} // namespace",
      "",
      "const GodotTSXGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(",
      "    uint32_t builtin_class_id,",
      "    uint32_t method_id) {",
      "  for (const GodotTSXGeneratedBuiltinMethodBinding &binding : GENERATED_GODOT_BUILTIN_METHOD_BINDINGS) {",
      "    if (binding.builtin_class_id == builtin_class_id && binding.method_id == method_id) {",
      "      return &binding;",
      "    }",
      "  }",
      "  return nullptr;",
      "}",
      "",
      "} // namespace godot",
    ].join("\n"),
  );
}

function emitMethod(cls, method, publicName, singleton) {
  const staticMethod = method.isStatic === true || method.is_static === true;
  const classMethod = singleton || staticMethod;
  const argNames = uniqueArgumentNames(method.arguments);
  let varargName = "varargs";
  while (argNames.includes(varargName)) varargName += "_";
  const normalArguments = method.arguments
    .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
      kind: "method-arg",
      className: cls.name,
      memberName: method.name,
      argName: arg.name || `arg${index}`,
    }, "normal")}`);
  if (method.isVararg) normalArguments.push(`...${varargName}: GodotVariant[]`);
  const normalArgs = normalArguments.join(", ");
  const packedArgumentIndexes = packedArrayArgumentIndexes(method);
  const inoutArguments = method.arguments
    .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
      kind: "method-arg",
      className: cls.name,
      memberName: method.name,
      argName: arg.name || `arg${index}`,
    }, "inout")}`);
  if (method.isVararg) inoutArguments.push(`...${varargName}: GodotVariant[]`);
  const inoutArgs = inoutArguments.join(", ");
  const argList = `[${[...argNames, ...(method.isVararg ? [`...${varargName}`] : [])].join(", ")}]`;
  const returnType = tsType(method.returnType, { kind: "method-return", className: cls.name, memberName: method.name });
  const outcomeType = `CallOutcome<${returnType}, ${methodOutcomeArgsTuple(method, cls.name)}>`;
  const implementationReturnType = packedArgumentIndexes.length > 0 ? `${returnType} | ${outcomeType}` : returnType;
  const key = JSON.stringify(methodKey(cls, method));
  const lines = [];
  if (packedArgumentIndexes.length > 0) {
    lines.push(`  ${classMethod ? "static " : ""}${publicName}(${normalArgs}): ${returnType};`);
    lines.push(`  ${classMethod ? "static " : ""}${publicName}(${inoutArgs}): ${outcomeType};`);
  }
  if (staticMethod) {
    lines.push(`  static ${publicName}(${inoutArgs}): ${implementationReturnType} {`);
    lines.push(`    return getGodotRuntimeBridge().callStaticTypedMethod(GODOT_FULL_CLASS_IDS.${cls.name}, GODOT_FULL_METHOD_IDS[${key}], ${argList}) as ${implementationReturnType};`);
    lines.push("  }");
    return lines.join("\n");
  }
  if (singleton) {
    lines.push(`  static ${publicName}(${inoutArgs}): ${implementationReturnType} {`);
    lines.push(`    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_FULL_CLASS_IDS.${cls.name}, GODOT_FULL_METHOD_IDS[${key}], ${argList}) as ${implementationReturnType};`);
    lines.push("  }");
    return lines.join("\n");
  }
  lines.push(`  ${publicName}(${inoutArgs}): ${implementationReturnType} {`);
  lines.push(`    return this.callTypedMethod(GODOT_FULL_METHOD_IDS[${key}], ${argList}) as ${implementationReturnType};`);
  lines.push("  }");
  return lines.join("\n");
}

function emitProperty(cls, property, publicName) {
  const type = tsType(property.type, { kind: "property", className: cls.name, memberName: property.name });
  const inputType = tsPropertyInputType(property.type, { kind: "property", className: cls.name, memberName: property.name });
  const key = JSON.stringify(propertyKey(cls, property));
  return [
    `  get ${publicName}(): ${type} {`,
    `    return this.getTypedProperty(GODOT_FULL_PROPERTY_IDS[${key}]) as ${type};`,
    "  }",
    `  set ${publicName}(value: ${inputType}) {`,
    `    this.setTypedProperty(GODOT_FULL_PROPERTY_IDS[${key}], value);`,
    "  }",
  ].join("\n");
}

function signalArgumentNormalizer(arg) {
  const normalized = String(arg.type || "Variant");
  if (normalized === "Vector2") return "normalizeTypedSignalVector2";
  if (normalized === "Vector3") return "normalizeTypedSignalVector3";
  if (normalized === "Color") return "normalizeTypedSignalColor";
  if (GODOT_TYPED_API_VALUE_TYPE_SET.has(normalized)) {
    return "(value) => this.normalizeTypedSignalPayload(value)";
  }
  if (registryClassNames.has(normalized)) return `(value) => this.wrapTypedObject(${normalized}, value)`;
  if (normalized === "Array" || normalized === "Dictionary" || normalized === "Variant") {
    return "(value) => this.normalizeTypedSignalPayload(value)";
  }
  return undefined;
}

function emitSignalArgumentNormalizers(signal) {
  const normalizers = (signal.arguments || []).map(signalArgumentNormalizer);
  if (!normalizers.some(Boolean)) {
    return "";
  }
  return `, [${normalizers.map((normalizer) => normalizer || "undefined").join(", ")}]`;
}

function emitSignal(cls, signal, publicName) {
  const key = JSON.stringify(signalKey(cls, signal));
  const handlerName = exportedSignalHandlerName(cls, signal);
  const normalizerArgs = emitSignalArgumentNormalizers(signal);
  return [
    `  ${publicName}(callback: ${handlerName} | string): void {`,
    `    this.connectTypedSignalById(GODOT_FULL_SIGNAL_IDS[${key}], callback${normalizerArgs});`,
    "  }",
  ].join("\n");
}

function emitClass(cls, singletonTypes) {
  const singleton = isSingleton(cls, singletonTypes);
  const constructible = isConstructible(cls, singletonTypes);
  const usedNames = new Set(["typedClassId", "fullClassId", "typedObjectHandle", "toVariant", "toNativeTypedObject"]);
  const lines = [`export class ${cls.name} extends TypedGodotObject {`];
  lines.push(`  static readonly fullClassId: number = GODOT_FULL_CLASS_IDS.${cls.name};`);
  lines.push(`  static readonly typedClassId: number = GODOT_FULL_CLASS_IDS.${cls.name};`);
  const constructorPrefix = constructible ? "" : "protected ";
  lines.push(`  ${constructorPrefix}constructor() {`);
  lines.push("    const bridge = getGodotRuntimeBridge();");
  lines.push("    const materialization = peekTypedObjectMaterialization(new.target);");
  lines.push(`    const classId = materialization?.classId ?? GODOT_FULL_CLASS_IDS.${cls.name};`);
  if (constructible) {
    lines.push(`    const resolvedNativeObject = (materialization?.nativeObject as NativeTypedGodotObject | undefined) ?? bridge.constructObject(classId, ${JSON.stringify(cls.name)});`);
  } else {
    lines.push("    if (materialization?.nativeObject === undefined || materialization.nativeObject === null) {");
    lines.push(`      throw new Error(${JSON.stringify(`Godot class ${cls.name} is not constructible; use an engine-returned object instead.`)});`);
    lines.push("    }");
    lines.push("    const resolvedNativeObject = materialization.nativeObject as NativeTypedGodotObject;");
  }
  lines.push("    if (bridge.directNativeObjectInstances === true) {");
  lines.push("      finishTypedObjectMaterialization(new.target);");
  lines.push("      return resolvedNativeObject as unknown as this;");
  lines.push("    }");
  lines.push("    super(bridge, classId, resolvedNativeObject);");
  lines.push("    finishTypedObjectMaterialization(new.target);");
  lines.push("  }");

  for (const metadataLine of emitStaticMetadata(cls)) {
    lines.push(metadataLine);
  }
  if (!singleton) {
    for (const property of cls.properties) {
      lines.push(emitProperty(cls, property, safePublicName(property.name, usedNames)));
    }
    for (const signal of cls.signals) {
      lines.push(emitSignal(cls, signal, safePublicName(`connect_${signal.name}`, usedNames)));
    }
  }
  for (const method of cls.methods) {
    lines.push(emitMethod(cls, method, safePublicName(method.name, usedNames), singleton));
  }
  lines.push("}");
  return lines.join("\n");
}

function emitDeclarationClass(cls, singletonTypes) {
  const singleton = isSingleton(cls, singletonTypes);
  const constructible = isConstructible(cls, singletonTypes);
  const usedNames = new Set(["typedClassId", "fullClassId", "typedObjectHandle", "toVariant", "toNativeTypedObject"]);
  const lines = [`export declare class ${cls.name} extends TypedGodotObject {`];
  lines.push("  static readonly fullClassId: number;");
  lines.push("  static readonly typedClassId: number;");
  if (constructible) {
    lines.push("  constructor();");
  } else {
    lines.push("  protected constructor();");
  }
  for (const metadataLine of emitDeclarationStaticMetadata(cls)) {
    lines.push(metadataLine);
  }
  if (!singleton) {
    for (const property of cls.properties) {
      const publicName = safePublicName(property.name, usedNames);
      const propertyContext = { kind: "property", className: cls.name, memberName: property.name };
      const propertyType = tsType(property.type, propertyContext);
      if (isPackedArrayType(property.type)) {
        lines.push(`  get ${publicName}(): ${propertyType};`);
        lines.push(`  set ${publicName}(value: ${tsPropertyInputType(property.type, propertyContext)});`);
      } else {
        lines.push(`  ${publicName}: ${propertyType};`);
      }
    }
    for (const signal of cls.signals) {
      const publicName = safePublicName(`connect_${signal.name}`, usedNames);
      lines.push(`  ${publicName}(callback: ${exportedSignalHandlerName(cls, signal)} | string): void;`);
    }
  }
  for (const method of cls.methods) {
    const publicName = safePublicName(method.name, usedNames);
    const argNames = uniqueArgumentNames(method.arguments);
    let varargName = "varargs";
    while (argNames.includes(varargName)) varargName += "_";
    const normalArguments = method.arguments
      .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
        kind: "method-arg",
        className: cls.name,
        memberName: method.name,
        argName: arg.name || `arg${index}`,
      }, "normal")}`);
    if (method.isVararg) normalArguments.push(`...${varargName}: GodotVariant[]`);
    const normalArgs = normalArguments.join(", ");
    const prefix = singleton || method.isStatic === true || method.is_static === true
      ? "static "
      : "";
    const returnType = tsType(method.returnType, { kind: "method-return", className: cls.name, memberName: method.name });
    lines.push(`  ${prefix}${publicName}(${normalArgs}): ${returnType};`);
    if (packedArrayArgumentIndexes(method).length > 0) {
      const inoutArguments = method.arguments
        .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
          kind: "method-arg",
          className: cls.name,
          memberName: method.name,
          argName: arg.name || `arg${index}`,
        }, "inout")}`);
      if (method.isVararg) inoutArguments.push(`...${varargName}: GodotVariant[]`);
      const inoutArgs = inoutArguments.join(", ");
      lines.push(`  ${prefix}${publicName}(${inoutArgs}): CallOutcome<${returnType}, ${methodOutcomeArgsTuple(method, cls.name)}>;`);
    }
  }
  lines.push("}");
  return lines.join("\n");
}

function main() {
  if (!fs.existsSync(registryPath)) {
    throw new Error(`Full API registry does not exist: ${registryPath}. Run generate:godot-full-api-registry first.`);
  }
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  registryClassNames = new Set(registry.classes.map((cls) => cls.name));
  registryEnumTypeNames = createRegistryEnumTypeNames(registry);
  const singletonTypes = new Set((registry.singletons || []).map((singleton) => singleton.type || singleton.name));
  const ids = emitIds(registry);
  emitNativeBuiltinMethodBindings(registry, ids);

  const typedApiValueImports = GODOT_TYPED_API_VALUE_TYPES.join(", ");
  const variantTypeImportNames = [
    "CallableVariant",
    "GodotArray",
    "GodotDictionary",
    ...STRUCTURED_DICTIONARY_TYPE_IMPORTS,
    "PackedByteArray",
    "PackedFloat32Array",
    "PackedFloat64Array",
    "PackedInt32Array",
    "PackedInt64Array",
    "PackedStringArray",
    "PackedVector2Array",
    "PackedVector3Array",
    "PackedVector4Array",
    "PackedColorArray",
    "RidVariant",
    "SignalVariant",
  ];
  const variantTypeImports = variantTypeImportNames.join(", ");
  const variantOnlyTypeImports = variantTypeImportNames.filter((name) =>
    !BUILTIN_VARIANT_RUNTIME_IMPORTS.includes(name) &&
    !NATIVE_CONTAINER_RUNTIME_IMPORTS.includes(name));
  const header = [
    `import { TypedGodotObject, type NativeTypedGodotObject, type GodotVariant, ${typedApiValueImports}, normalizeTypedSignalColor, normalizeTypedSignalVector2, normalizeTypedSignalVector3 } from "../godot-typed-api.js";`,
    'import type { GodotCallableFunction } from "../godot-typed-api.js";',
    'import { finishTypedObjectMaterialization, peekTypedObjectMaterialization } from "../godot-typed-internal.js";',
    `import { ${BUILTIN_VARIANT_RUNTIME_IMPORTS.join(", ")}, type ${variantOnlyTypeImports.join(", ")} } from "../godot-variant-types.js";`,
    `import { ${NATIVE_CONTAINER_RUNTIME_IMPORTS.join(", ")}, type InOut, type CallOutcome } from "../godot-native-containers.js";`,
    'import { getGodotRuntimeBridge } from "../godot-runtime-context.js";',
    'import { GODOT_FULL_CLASS_IDS, GODOT_FULL_METHOD_IDS, GODOT_FULL_PROPERTY_IDS, GODOT_FULL_SIGNAL_IDS, GODOT_FULL_ENUM_IDS, GODOT_FULL_CONSTANT_IDS, GODOT_FULL_ENUM_BITFIELD_FLAGS, GODOT_FULL_GLOBAL_ENUM_IDS, GODOT_FULL_GLOBAL_CONSTANT_IDS, GODOT_FULL_UTILITY_FUNCTION_IDS, GODOT_FULL_BUILTIN_CLASS_IDS, GODOT_FULL_BUILTIN_METHOD_IDS } from "./godot.full.ids.js";',
    "",
    "void GODOT_FULL_CLASS_IDS;",
    "void GODOT_FULL_METHOD_IDS;",
    "void GODOT_FULL_PROPERTY_IDS;",
    "void GODOT_FULL_SIGNAL_IDS;",
    "void GODOT_FULL_ENUM_IDS;",
    "void GODOT_FULL_CONSTANT_IDS;",
    "void GODOT_FULL_ENUM_BITFIELD_FLAGS;",
    "void GODOT_FULL_GLOBAL_ENUM_IDS;",
    "void GODOT_FULL_GLOBAL_CONSTANT_IDS;",
    "void GODOT_FULL_UTILITY_FUNCTION_IDS;",
    "void GODOT_FULL_BUILTIN_CLASS_IDS;",
    "void GODOT_FULL_BUILTIN_METHOD_IDS;",
    "",
  ].join("\n");
  const enumConstantExports = [
    ...emitGlobalEnumExports(registry),
    ...emitGlobalConstantExports(registry),
    ...registry.classes.flatMap((cls) => [...emitEnumExports(cls), ...emitConstantExports(cls)]),
  ].join("\n\n");
  const signalHandlerTypes = registry.classes.flatMap((cls) => (cls.signals || []).map((signal) => emitSignalHandlerType(cls, signal))).join("\n");
  const fullRuntimeSource = header +
      enumConstantExports +
      "\n\n" +
      emitUtilityFunctions(registry) +
      "\n\n" +
      emitBuiltinMethodFacades(registry) +
      "\n\n" +
      emitBuiltinClassMetadata(registry) +
      "\n\n" +
      signalHandlerTypes +
      "\n\n" +
      registry.classes.map((cls) => emitClass(cls, singletonTypes)).join("\n\n");
  write("godot.full.generated.ts", fullRuntimeSource);
  write("godot.full.public.ts", emitFullPublicExports(fullRuntimeSource, registry));

  const declarationHeader = [
    `import { TypedGodotObject, type GodotVariant, ${typedApiValueImports} } from "../godot-typed-api.js";`,
    'import type { GodotCallableFunction } from "../godot-typed-api.js";',
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
    'import type { InOut, CallOutcome } from "../godot-native-containers.js";',
    "",
  ].join("\n");
  const declarationEnumConstantExports = registry.classes
    .flatMap((cls) => [...emitDeclarationEnumExports(cls), ...emitDeclarationConstantExports(cls)]);
  const allDeclarationEnumConstantExports = [
    ...emitDeclarationGlobalEnumExports(registry),
    ...emitDeclarationGlobalConstantExports(registry),
    ...declarationEnumConstantExports,
  ]
    .join("\n\n");
  const declarationSignalHandlerTypes = registry.classes
    .flatMap((cls) => (cls.signals || []).map((signal) => emitSignalHandlerType(cls, signal)))
    .join("\n");
  write(
    "godot.full.generated.d.ts",
    declarationHeader +
      allDeclarationEnumConstantExports +
      "\n\n" +
      emitDeclarationUtilityFunctions(registry) +
      "\n\n" +
      emitDeclarationBuiltinMethodFacades(registry) +
      "\n\n" +
      emitDeclarationBuiltinClassMetadata() +
      "\n\n" +
      declarationSignalHandlerTypes +
      "\n\n" +
      registry.classes.map((cls) => emitDeclarationClass(cls, singletonTypes)).join("\n\n"),
  );
  console.log("Godot full TypeScript API generated.");
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
