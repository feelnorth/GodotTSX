#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const outDir = path.join(root, "js-core/generated");
const nativeGeneratedDir = path.join(root, "native/jsbradge_runtime/generated");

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

const STRUCTURED_DICTIONARY_TYPE_IMPORTS = [
  "GodotAudioTagsDictionary",
  "GodotDateDictionary",
  "GodotDateTimeDictionary",
  "GodotGraphEditConnectionDictionary",
  "GodotHttpHeadersDictionary",
  "GodotJsonRpcNotificationDictionary",
  "GodotJsonRpcRequestDictionary",
  "GodotJsonRpcResponseDictionary",
  "GodotMethodInfoDictionary",
  "GodotNavigationLinkDetails2D",
  "GodotNavigationLinkDetails3D",
  "GodotNavigationWaypointDetails2D",
  "GodotNavigationWaypointDetails3D",
  "GodotPropertyInfoDictionary",
  "GodotSignalConnectionInfoDictionary",
  "GodotSignalInfoDictionary",
  "GodotTimeDictionary",
  "GodotTimeZoneDictionary",
];

const STRUCTURED_DICTIONARY_MEMBER_TYPES = new Map([
  ["property:GraphEdit.connections", "GodotArray<GodotGraphEditConnectionDictionary>"],
  ["property:GraphEdit.type_names", "GodotDictionary<number, string>"],
  ["property:CodeHighlighter.keyword_colors", "GodotDictionary<string, Color>"],
  ["property:CodeHighlighter.member_keyword_colors", "GodotDictionary<string, Color>"],
  ["property:CodeHighlighter.color_regions", "GodotDictionary<string, Color>"],
  ["property:RegExMatch.names", "GodotDictionary<string, number>"],
  ["property:GLTFSkin.joint_i_to_bone_i", "GodotDictionary<number, number>"],
  ["property:GLTFSkin.joint_i_to_name", "GodotDictionary<number, string>"],
  ["property:AudioStreamOggVorbis.tags", "GodotAudioTagsDictionary"],
  ["property:AudioStreamWAV.tags", "GodotAudioTagsDictionary"],
  ["method:return:GraphEdit.get_connection_list", "GodotArray<GodotGraphEditConnectionDictionary>"],
  ["method:return:GraphEdit.get_closest_connection_at_point", "GodotGraphEditConnectionDictionary"],
  ["method:return:GraphEdit.get_connection_list_from_node", "GodotArray<GodotGraphEditConnectionDictionary>"],
  ["method:return:GraphEdit.get_connections_intersecting_with_rect", "GodotArray<GodotGraphEditConnectionDictionary>"],
  ["method:return:GraphEdit.get_type_names", "GodotDictionary<number, string>"],
  ["method:return:CodeHighlighter.get_keyword_colors", "GodotDictionary<string, Color>"],
  ["method:return:CodeHighlighter.get_member_keyword_colors", "GodotDictionary<string, Color>"],
  ["method:return:CodeHighlighter.get_color_regions", "GodotDictionary<string, Color>"],
  ["method:return:RegExMatch.get_names", "GodotDictionary<string, number>"],
  ["method:return:JSONRPC.make_request", "GodotJsonRpcRequestDictionary"],
  ["method:return:JSONRPC.make_response", "GodotJsonRpcResponseDictionary"],
  ["method:return:JSONRPC.make_notification", "GodotJsonRpcNotificationDictionary"],
  ["method:return:JSONRPC.make_response_error", "GodotJsonRpcResponseDictionary"],
  ["method:return:GLTFSkin.get_joint_i_to_bone_i", "GodotDictionary<number, number>"],
  ["method:return:GLTFSkin.get_joint_i_to_name", "GodotDictionary<number, string>"],
  ["method:return:AudioStreamOggVorbis.get_tags", "GodotAudioTagsDictionary"],
  ["method:return:AudioStreamWAV.get_tags", "GodotAudioTagsDictionary"],
  ["method:return:HTTPClient.get_response_headers_as_dictionary", "GodotHttpHeadersDictionary"],
  ["method:return:Time.get_datetime_dict_from_unix_time", "GodotDateTimeDictionary"],
  ["method:return:Time.get_date_dict_from_unix_time", "GodotDateDictionary"],
  ["method:return:Time.get_time_dict_from_unix_time", "GodotTimeDictionary"],
  ["method:return:Time.get_datetime_dict_from_datetime_string", "GodotDateTimeDictionary"],
  ["method:return:Time.get_datetime_dict_from_system", "GodotDateTimeDictionary"],
  ["method:return:Time.get_date_dict_from_system", "GodotDateDictionary"],
  ["method:return:Time.get_time_dict_from_system", "GodotTimeDictionary"],
  ["method:return:Time.get_time_zone_from_system", "GodotTimeZoneDictionary"],
  ["method:return:Object.get_property_list", "GodotArray<GodotPropertyInfoDictionary>"],
  ["method:return:Object.get_method_list", "GodotArray<GodotMethodInfoDictionary>"],
  ["method:return:Object.get_signal_list", "GodotArray<GodotSignalInfoDictionary>"],
  ["method:return:Object.get_signal_connection_list", "GodotArray<GodotSignalConnectionInfoDictionary>"],
  ["method:return:Object.get_incoming_connections", "GodotArray<GodotSignalConnectionInfoDictionary>"],
  ["method:return:Script.get_script_property_list", "GodotArray<GodotPropertyInfoDictionary>"],
  ["method:return:Script.get_script_method_list", "GodotArray<GodotMethodInfoDictionary>"],
  ["method:return:Script.get_script_signal_list", "GodotArray<GodotSignalInfoDictionary>"],
  ["method:return:ScriptExtension._get_method_info", "GodotMethodInfoDictionary"],
  ["method:return:ScriptExtension._get_script_property_list", "GodotArray<GodotPropertyInfoDictionary>"],
  ["method:return:ScriptExtension._get_script_method_list", "GodotArray<GodotMethodInfoDictionary>"],
  ["method:return:ScriptExtension._get_script_signal_list", "GodotArray<GodotSignalInfoDictionary>"],
  ["method:return:ClassDB.class_get_signal", "GodotSignalInfoDictionary"],
  ["method:return:ClassDB.class_get_signal_list", "GodotArray<GodotSignalInfoDictionary>"],
  ["method:return:ClassDB.class_get_property_list", "GodotArray<GodotPropertyInfoDictionary>"],
  ["method:return:ClassDB.class_get_method_list", "GodotArray<GodotMethodInfoDictionary>"],
  ["signal:arg:NavigationAgent3D.waypoint_reached.details", "GodotNavigationWaypointDetails3D"],
  ["signal:arg:NavigationAgent3D.link_reached.details", "GodotNavigationLinkDetails3D"],
  ["signal:arg:NavigationAgent2D.waypoint_reached.details", "GodotNavigationWaypointDetails2D"],
  ["signal:arg:NavigationAgent2D.link_reached.details", "GodotNavigationLinkDetails2D"],
]);

const STRUCTURED_DICTIONARY_ARGUMENT_TYPES = new Map([
  ["method:arg:GraphEdit.set_connections.connections", "GodotArray<GodotGraphEditConnectionDictionary>"],
  ["method:arg:GraphEdit.set_type_names.type_names", "GodotDictionary<number, string>"],
  ["method:arg:CodeHighlighter.set_keyword_colors.keywords", "GodotDictionary<string, Color>"],
  ["method:arg:CodeHighlighter.set_member_keyword_colors.member_keyword", "GodotDictionary<string, Color>"],
  ["method:arg:CodeHighlighter.set_color_regions.color_regions", "GodotDictionary<string, Color>"],
  ["method:arg:GLTFSkin.set_joint_i_to_bone_i.joint_i_to_bone_i", "GodotDictionary<number, number>"],
  ["method:arg:GLTFSkin.set_joint_i_to_name.joint_i_to_name", "GodotDictionary<number, string>"],
  ["method:arg:AudioStreamOggVorbis.set_tags.tags", "GodotAudioTagsDictionary"],
  ["method:arg:AudioStreamWAV.set_tags.tags", "GodotAudioTagsDictionary"],
  ["method:arg:Time.get_datetime_string_from_datetime_dict.datetime", "GodotDateTimeDictionary"],
  ["method:arg:Time.get_unix_time_from_datetime_dict.datetime", "GodotDateTimeDictionary"],
]);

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
  if (normalized === "Callable") return "CallableVariant";
  if (normalized === "Signal") return "SignalVariant";
  if (normalized === "RID") return "RidVariant";
  if (registryEnumTypeNames.has(normalized)) return registryEnumTypeNames.get(normalized);
  if (normalized.startsWith("typedarray::")) return typedArrayType(normalized.slice("typedarray::".length));
  if (normalized.startsWith("typeddictionary::")) return typedDictionaryType(normalized.slice("typeddictionary::".length));
  if (normalized === "PackedByteArray") return "PackedByteArray";
  if (normalized === "PackedStringArray") return "PackedStringArray";
  if (normalized === "PackedInt32Array") return "PackedInt32Array";
  if (normalized === "PackedInt64Array") return "PackedInt64Array";
  if (normalized === "PackedFloat32Array") return "PackedFloat32Array";
  if (normalized === "PackedFloat64Array") return "PackedFloat64Array";
  if (normalized === "PackedVector2Array") return "PackedVector2Array";
  if (normalized === "PackedVector3Array") return "PackedVector3Array";
  if (normalized === "PackedVector4Array") return "PackedVector4Array";
  if (normalized === "PackedColorArray") return "PackedColorArray";
  if (GODOT_TYPED_API_VALUE_TYPE_SET.has(normalized)) return normalized;
  if (registryClassNames.has(normalized)) return normalized;
  return "GodotVariant";
}

function tsArgumentType(type, context) {
  const normalized = String(type || "Variant");
  if (normalized === "Callable") return "CallableVariant | GodotCallableFunction";
  return tsType(type, context);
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
  fs.writeFileSync(path.join(outDir, fileName), `${content}\n`, "utf8");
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

function utilityMethodArgs(fn) {
  const argNames = uniqueArgumentNames(fn.arguments || []);
  const args = (fn.arguments || []).map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type)}`);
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
    const { args, argList } = utilityMethodArgs(fn);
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
    const { args } = utilityMethodArgs(fn);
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
      default_value: Object.hasOwn(arg, "defaultValue") ? arg.defaultValue : null,
    })),
    is_const: method.isConst === true,
    is_static: method.isStatic === true,
    is_vararg: method.isVararg === true,
    hash: Number(method.hash || 0),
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
    "  readonly methods: readonly unknown[];",
    "}>;",
  ].join("\n");
}

function builtinMethodArgs(method) {
  const argNames = uniqueArgumentNames(method.arguments || []);
  const args = (method.arguments || []).map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type)}`);
  const argList = `[${argNames.join(", ")}]`;
  return { args: args.join(", "), argList };
}

function builtinFacadeClasses(registry) {
  return (registry.builtinClasses || []).filter((cls) => GODOT_TYPED_API_VALUE_TYPE_SET.has(cls.name));
}

function emitBuiltinMethodFacades(registry) {
  const lines = [
    "function installGodotBuiltinMethodFacades(): void {",
  ];
  for (const cls of builtinFacadeClasses(registry)) {
    const usedNames = new Set(["constructor", "__godotType", "toTypedBuffer", "toArray", "toGodotVariant"]);
    for (const method of cls.methods || []) {
      if (method.isStatic || method.isVararg) {
        continue;
      }
      const publicName = safePublicName(method.name, usedNames);
      const { args, argList } = builtinMethodArgs(method);
      const returnType = tsType(method.returnType);
      const classKey = JSON.stringify(builtinClassKey(cls));
      const methodKeyText = JSON.stringify(builtinMethodKey(cls, method));
      const jsFastPath = emitBuiltinMethodJsFastPath(cls, method, publicName, returnType);
      lines.push(`  ((${cls.name}.prototype as unknown) as Record<string, unknown>)[${JSON.stringify(publicName)}] = function(this: ${cls.name}, ${args}): ${returnType} {`);
      if (jsFastPath.length > 0) {
        lines.push(...jsFastPath);
        lines.push("  };");
        continue;
      }
      lines.push("    return getGodotRuntimeBridge().callBuiltinMethod(");
      lines.push(`      GODOT_FULL_BUILTIN_CLASS_IDS[${classKey}],`);
      lines.push(`      GODOT_FULL_BUILTIN_METHOD_IDS[${methodKeyText}],`);
      lines.push("      this,");
      lines.push(`      ${argList},`);
      lines.push(`    ) as ${returnType};`);
      lines.push("  };");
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
  const modules = [];
  for (const cls of builtinFacadeClasses(registry)) {
    const usedNames = new Set(["constructor", "__godotType", "toTypedBuffer", "toArray", "toGodotVariant"]);
    const lines = [];
    for (const method of cls.methods || []) {
      if (method.isStatic || method.isVararg) {
        continue;
      }
      const publicName = safePublicName(method.name, usedNames);
      const { args } = builtinMethodArgs(method);
      lines.push(`    ${publicName}(${args}): ${tsType(method.returnType)};`);
    }
    if (lines.length > 0) {
      modules.push([`  interface ${cls.name} {`, ...lines, "  }"].join("\n"));
    }
  }
  if (modules.length === 0) {
    return "";
  }
  return ["declare module \"../godot-typed-api.js\" {", ...modules, "}"].join("\n");
}

function cppStringLiteral(value) {
  return JSON.stringify(String(value ?? ""));
}

function emitNativeBuiltinMethodBindings(registry, ids) {
  const maxArgs = 16;
  const entries = [];
  for (const cls of registry.builtinClasses || []) {
    const builtinClassId = ids.builtinClassIds[builtinClassKey(cls)];
    if (!Number.isFinite(builtinClassId)) {
      continue;
    }
    for (const method of cls.methods || []) {
      if (method.isStatic || method.isVararg) {
        continue;
      }
      const methodId = ids.builtinMethodIds[builtinMethodKey(cls, method)];
      const methodHash = Number(method.hash || 0);
      const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
      if (!Number.isFinite(methodId) || methodHash === 0 || argumentTypes.length > maxArgs) {
        continue;
      }
      const argumentSlots = Array.from({ length: maxArgs }, (_, index) => {
        return index < argumentTypes.length ? cppStringLiteral(argumentTypes[index]) : "nullptr";
      });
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
      "static constexpr int JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS = 16;",
      "",
      "struct JsBradgeGeneratedBuiltinMethodBinding {",
      "  uint32_t builtin_class_id;",
      "  uint32_t method_id;",
      "  const char *builtin_class;",
      "  const char *method_name;",
      "  uint32_t method_hash;",
      "  const char *return_type;",
      "  const char *argument_types[JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS];",
      "  int argument_count;",
      "};",
      "",
      "const JsBradgeGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(",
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
      "static constexpr JsBradgeGeneratedBuiltinMethodBinding GENERATED_GODOT_BUILTIN_METHOD_BINDINGS[] = {",
      ...entries,
      "};",
      "",
      "} // namespace",
      "",
      "const JsBradgeGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(",
      "    uint32_t builtin_class_id,",
      "    uint32_t method_id) {",
      "  for (const JsBradgeGeneratedBuiltinMethodBinding &binding : GENERATED_GODOT_BUILTIN_METHOD_BINDINGS) {",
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
  const argNames = uniqueArgumentNames(method.arguments);
  const args = method.arguments
    .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
      kind: "method-arg",
      className: cls.name,
      memberName: method.name,
      argName: arg.name || `arg${index}`,
    })}`)
    .join(", ");
  const argList = `[${argNames.join(", ")}]`;
  const returnType = tsType(method.returnType, { kind: "method-return", className: cls.name, memberName: method.name });
  const key = JSON.stringify(methodKey(cls, method));
  if (singleton) {
    return [
      `  static ${publicName}(${args}): ${returnType} {`,
      `    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_FULL_CLASS_IDS.${cls.name}, GODOT_FULL_METHOD_IDS[${key}], ${argList}) as ${returnType};`,
      "  }",
    ].join("\n");
  }
  return [
    `  ${publicName}(${args}): ${returnType} {`,
    `    return this.callTypedMethod(GODOT_FULL_METHOD_IDS[${key}], ${argList}) as ${returnType};`,
    "  }",
  ].join("\n");
}

function emitProperty(cls, property, publicName) {
  const type = tsType(property.type, { kind: "property", className: cls.name, memberName: property.name });
  const key = JSON.stringify(propertyKey(cls, property));
  return [
    `  get ${publicName}(): ${type} {`,
    `    return this.getTypedProperty(GODOT_FULL_PROPERTY_IDS[${key}]) as ${type};`,
    "  }",
    `  set ${publicName}(value: ${type}) {`,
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
  if (constructible) {
    lines.push(`  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_FULL_CLASS_IDS.${cls.name}) {`);
    lines.push("    const bridge = getGodotRuntimeBridge();");
    lines.push(`    super(bridge, classId, objectHandle ?? bridge.constructObject(classId, ${JSON.stringify(cls.name)}));`);
    lines.push("  }");
  } else {
    lines.push(`  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_FULL_CLASS_IDS.${cls.name}) {`);
    lines.push("    super(getGodotRuntimeBridge(), classId, objectHandle);");
    lines.push("  }");
  }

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

function emitTypedSignalObjectConstructorRegistration(registry) {
  const classNames = registry.classes.map((cls) => cls.name).filter(Boolean);
  if (classNames.length === 0) {
    return "";
  }
  const lines = [
    "registerTypedSignalObjectConstructors([",
    ...classNames.map((className) => `  ${className},`),
    "]);",
  ];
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
    lines.push("  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);");
  } else {
    lines.push("  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);");
  }
  for (const metadataLine of emitDeclarationStaticMetadata(cls)) {
    lines.push(metadataLine);
  }
  if (!singleton) {
    for (const property of cls.properties) {
      const publicName = safePublicName(property.name, usedNames);
      lines.push(`  ${publicName}: ${tsType(property.type, { kind: "property", className: cls.name, memberName: property.name })};`);
    }
    for (const signal of cls.signals) {
      const publicName = safePublicName(`connect_${signal.name}`, usedNames);
      lines.push(`  ${publicName}(callback: ${exportedSignalHandlerName(cls, signal)} | string): void;`);
    }
  }
  for (const method of cls.methods) {
    const publicName = safePublicName(method.name, usedNames);
    const argNames = uniqueArgumentNames(method.arguments);
    const args = method.arguments
      .map((arg, index) => `${argNames[index]}: ${tsArgumentType(arg.type, {
        kind: "method-arg",
        className: cls.name,
        memberName: method.name,
        argName: arg.name || `arg${index}`,
      })}`)
      .join(", ");
    const prefix = singleton ? "static " : "";
    lines.push(`  ${prefix}${publicName}(${args}): ${tsType(method.returnType, { kind: "method-return", className: cls.name, memberName: method.name })};`);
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
  const variantTypeImports = [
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
  ].join(", ");
  const header = [
    `import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, ${typedApiValueImports}, normalizeTypedSignalColor, normalizeTypedSignalVector2, normalizeTypedSignalVector3, registerTypedSignalObjectConstructors } from "../godot-typed-api.js";`,
    'import type { GodotCallableFunction } from "../godot-typed-api.js";',
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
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
  write(
    "godot.full.generated.ts",
    header +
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
      registry.classes.map((cls) => emitClass(cls, singletonTypes)).join("\n\n") +
      "\n\n" +
      emitTypedSignalObjectConstructorRegistration(registry),
  );

  const declarationHeader = [
    `import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, ${typedApiValueImports} } from "../godot-typed-api.js";`,
    'import type { GodotCallableFunction } from "../godot-typed-api.js";',
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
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
