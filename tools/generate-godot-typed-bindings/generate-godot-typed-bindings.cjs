#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadStructuredDictionarySchema } = require("../godot-structured-dictionary-schema/load-structured-dictionary-schema.cjs");

const repoRoot = path.resolve(__dirname, "..", "..");
const fullApiGenerationContractPath = path.join(
  repoRoot,
  "tools/godot-full-api-registry/full-api-generation-contract.json",
);
const fullApiGenerationContract = JSON.parse(
  fs.readFileSync(fullApiGenerationContractPath, "utf8"),
);
if (
  fullApiGenerationContract.schemaVersion !== 1 ||
  fullApiGenerationContract.contractKind !== "full-api-generation" ||
  fullApiGenerationContract.failClosed !== true
) {
  throw new Error("Invalid full API generation contract.");
}
const bindingSemanticOverrides = fullApiGenerationContract.semanticOverrides || {};
const objectReturningVariantMethods = new Set(
  bindingSemanticOverrides.objectReturningVariantMethods || [],
);
const methodDisposalModes = new Map(
  Object.entries(bindingSemanticOverrides.methodDisposalModes || {}),
);
const cppMethodAdapters = new Map(
  Object.entries(bindingSemanticOverrides.cppMethodAdapters || {}),
);
const structuredDictionarySchema = loadStructuredDictionarySchema(repoRoot);
const GENERATED_CPP_CLASSES_PER_SHARD = 48;
const JS_RESERVED_WORDS = new Set([
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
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
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);
const NATIVE_TYPED_OBJECT_BRIDGE_MEMBER_NAMES = new Set([
  "call",
  "connectSignal",
  "getProperty",
  "handle",
  "objectHandle",
  "setProperty",
  "typedObjectHandle",
]);
const CPP_RESERVED_WORDS = new Set([
  "alignas",
  "alignof",
  "and",
  "and_eq",
  "asm",
  "auto",
  "bitand",
  "bitor",
  "bool",
  "break",
  "case",
  "catch",
  "char",
  "char8_t",
  "char16_t",
  "char32_t",
  "class",
  "compl",
  "concept",
  "const",
  "consteval",
  "constexpr",
  "constinit",
  "const_cast",
  "continue",
  "co_await",
  "co_return",
  "co_yield",
  "decltype",
  "default",
  "delete",
  "do",
  "double",
  "dynamic_cast",
  "else",
  "enum",
  "explicit",
  "export",
  "extern",
  "false",
  "float",
  "for",
  "friend",
  "goto",
  "if",
  "inline",
  "int",
  "long",
  "mutable",
  "namespace",
  "new",
  "noexcept",
  "not",
  "not_eq",
  "nullptr",
  "operator",
  "or",
  "or_eq",
  "private",
  "protected",
  "public",
  "register",
  "reinterpret_cast",
  "requires",
  "return",
  "short",
  "signed",
  "sizeof",
  "static",
  "static_assert",
  "static_cast",
  "struct",
  "switch",
  "template",
  "this",
  "thread_local",
  "throw",
  "true",
  "try",
  "typedef",
  "typeid",
  "typename",
  "union",
  "unsigned",
  "using",
  "virtual",
  "void",
  "volatile",
  "wchar_t",
  "while",
  "xor",
  "xor_eq",
]);

function usage() {
  console.error(
    "Usage: node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs <api.json> <out-dir> <generation-contract-or-exposure.json> [--native-only]"
  );
}

function readJsonFile(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${label} JSON file '${filePath}': ${reason}`);
  }
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertFiniteNumber(value, description) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${description} must be a finite number.`);
  }
}

function pascal(value) {
  return String(value)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function safeIdentifier(value, fallback = "value") {
  let identifier = String(value || fallback).replace(/[^A-Za-z0-9_$]/g, "_");
  if (!/^[A-Za-z_$]/.test(identifier)) {
    identifier = `_${identifier}`;
  }
  if (JS_RESERVED_WORDS.has(identifier)) {
    identifier = `${identifier}_`;
  }
  return identifier || fallback;
}

function camel(value) {
  const pascalValue = pascal(value);
  return safeIdentifier(pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1));
}

function cppSymbolPart(value) {
  const raw = String(value);
  const leadingUnderscores = raw.match(/^_+/)?.[0].length || 0;
  const encodedPrefix = leadingUnderscores > 0
    ? `${Array.from({ length: leadingUnderscores }, () => "UNDERSCORE").join("_")}_`
    : "";
  return `${encodedPrefix}${raw.slice(leadingUnderscores)}`
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function cppSymbol(value) {
  return String(value)
    .split(".")
    .map(cppSymbolPart)
    .filter(Boolean)
    .join("_")
    .toUpperCase();
}

function cppMethodSymbol(className, methodName) {
  return `jsb_typed_call_${className}_${methodName}`;
}

function cppDirectRequiredObjectMethodSymbol(className, methodName) {
  return `jsb_typed_direct_required_object_call_${className}_${methodName}`;
}

function cppDirectDestructiveMethodSymbol(className, methodName) {
  return `jsb_typed_direct_destructive_call_${className}_${methodName}`;
}

function cppDirectZeroArgScalarMethodSymbol(className, methodName, kind) {
  return `jsb_typed_direct_zero_arg_${kind}_call_${className}_${methodName}`;
}

function cppDirectSingleScalarArgVoidMethodSymbol(className, methodName, kind) {
  return `jsb_typed_direct_${kind}_arg_void_call_${className}_${methodName}`;
}

function cppDirectTwoScalarArgVoidMethodSymbol(className, methodName) {
  return `jsb_typed_direct_two_scalar_arg_void_call_${className}_${methodName}`;
}

function cppDirectTwoScalarArgScalarReturnMethodSymbol(className, methodName) {
  return `jsb_typed_direct_two_scalar_arg_scalar_call_${className}_${methodName}`;
}

function cppDirectMultiScalarArgVoidMethodSymbol(className, methodName) {
  return `jsb_typed_direct_multi_scalar_arg_void_call_${className}_${methodName}`;
}

function cppDirectMultiScalarArgScalarReturnMethodSymbol(className, methodName) {
  return `jsb_typed_direct_multi_scalar_arg_scalar_call_${className}_${methodName}`;
}

function cppDirectFixedVarargStringNameVoidMethodSymbol(className, methodName) {
  return `jsb_typed_direct_fixed_vararg_string_name_void_call_${className}_${methodName}`;
}

function cppDirectFixedVarargStringNameIntMethodSymbol(className, methodName) {
  return `jsb_typed_direct_fixed_vararg_string_name_int_call_${className}_${methodName}`;
}

function cppPropertyGetSymbol(className, propertyName) {
  return `jsb_typed_get_${className}_${propertyName}`;
}

function cppPropertySetSymbol(className, propertyName) {
  return `jsb_typed_set_${className}_${propertyName}`;
}

function cppScalarPropertyGetSymbol(className, propertyName) {
  return `jsb_typed_scalar_get_${className}_${propertyName}`;
}

function cppScalarPropertySetSymbol(className, propertyName) {
  return `jsb_typed_scalar_set_${className}_${propertyName}`;
}

function cppFlatPropertyGetSymbol(className, propertyName) {
  return `jsb_typed_flat_get_${className}_${propertyName}`;
}

function cppFlatPropertySetSymbol(className, propertyName) {
  return `jsb_typed_flat_set_${className}_${propertyName}`;
}

function cppNativeVariantPropertyGetSymbol(className, propertyName) {
  return `jsb_typed_native_variant_get_${className}_${propertyName}`;
}

function cppNativeVariantPropertySetSymbol(className, propertyName) {
  return `jsb_typed_native_variant_set_${className}_${propertyName}`;
}

function cppSignalConnectSymbol() {
  return "jsb_typed_signal_connect";
}

function cppSignalFrameConnectSymbol() {
  return "jsb_typed_signal_connect_frame";
}

function cppConstructSymbol(className) {
  return `jsb_typed_construct_${className}`;
}

function cppDirectConstructSymbol(className) {
  return `jsb_typed_direct_construct_${className}`;
}

function godotHeaderName(className) {
  return String(className)
    .replace(/(.)([A-Z][a-z]+)/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/2_D/g, "2D")
    .replace(/3_D/g, "3D")
    .toLowerCase();
}

const GODOT_CPP_CLASS_ALIASES = new Map([
  ["ClassDB", { typeName: "ClassDBSingleton", headerName: "class_db_singleton" }],
]);

// Keep this map aligned with godot-cpp binding_generator.py::escape_identifier.
const GODOT_CPP_IDENTIFIER_ALIASES = new Map([
  ["class", "_class"],
  ["char", "_char"],
  ["short", "_short"],
  ["bool", "_bool"],
  ["int", "_int"],
  ["default", "_default"],
  ["case", "_case"],
  ["switch", "_switch"],
  ["export", "_export"],
  ["template", "_template"],
  ["new", "new_"],
  ["operator", "_operator"],
  ["typeof", "type_of"],
  ["typename", "type_name"],
  ["enum", "_enum"],
]);

let activeInheritsByClassName = new Map();
let activeApiClassesByName = new Map();
let activeNativeMethodSpecs = new Map();
let activeNativeMethodRoutes = new Map();
const ENGINE_TYPED_HOST_PROPERTY_DISPATCH = true;

function godotCppClassName(className) {
  return GODOT_CPP_CLASS_ALIASES.get(className)?.typeName || className;
}

function godotCppIdentifier(identifier) {
  return GODOT_CPP_IDENTIFIER_ALIASES.get(identifier) || identifier;
}

function godotCppHeaderName(className) {
  return GODOT_CPP_CLASS_ALIASES.get(className)?.headerName || godotHeaderName(className);
}

function normalizeType(value) {
  if (!value) {
    return "void";
  }
  if (typeof value === "string") {
    return value;
  }
  return value.type || value.name || "void";
}

const STRUCTURED_DICTIONARY_TYPE_IMPORTS = [
  "CallableVariant",
  ...structuredDictionarySchema.typeImports,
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
  "RidVariant",
];
const PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS = [
  "GodotArray",
  "GodotDictionary",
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
  "GodotPackedByteArray",
  "GodotPackedInt32Array",
  "GodotPackedInt64Array",
  "GodotPackedFloat32Array",
  "GodotPackedFloat64Array",
  "GodotPackedStringArray",
  "GodotPackedVector2Array",
  "GodotPackedVector3Array",
  "GodotPackedVector4Array",
  "GodotPackedColorArray",
];
const STRUCTURED_DICTIONARY_MEMBER_TYPES = structuredDictionarySchema.memberTypes;
const STRUCTURED_DICTIONARY_ARGUMENT_TYPES = structuredDictionarySchema.argumentTypes;
const packedArrayTypes = new Set([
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
]);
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
const variantContainerSlotTypes = new Set(["Variant", "Array", "Dictionary"]);
const PACKED_ARRAY_CODEC_SUFFIX = new Map([
  ["PackedByteArray", "packed_byte_array"],
  ["PackedInt32Array", "packed_int32_array"],
  ["PackedInt64Array", "packed_int64_array"],
  ["PackedFloat32Array", "packed_float32_array"],
  ["PackedFloat64Array", "packed_float64_array"],
  ["PackedStringArray", "packed_string_array"],
  ["PackedVector2Array", "packed_vector2_array"],
  ["PackedVector3Array", "packed_vector3_array"],
  ["PackedVector4Array", "packed_vector4_array"],
  ["PackedColorArray", "packed_color_array"],
]);
const PACKED_ARRAY_RETURN_KIND = new Map([
  ["PackedByteArray", "PACKED_BYTE_ARRAY"],
  ["PackedInt32Array", "PACKED_INT32_ARRAY"],
  ["PackedInt64Array", "PACKED_INT64_ARRAY"],
  ["PackedFloat32Array", "PACKED_FLOAT32_ARRAY"],
  ["PackedFloat64Array", "PACKED_FLOAT64_ARRAY"],
  ["PackedStringArray", "PACKED_STRING_ARRAY"],
  ["PackedVector2Array", "PACKED_VECTOR2_ARRAY"],
  ["PackedVector3Array", "PACKED_VECTOR3_ARRAY"],
  ["PackedVector4Array", "PACKED_VECTOR4_ARRAY"],
  ["PackedColorArray", "PACKED_COLOR_ARRAY"],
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

function packedArrayCodecSuffix(type) {
  const suffix = PACKED_ARRAY_CODEC_SUFFIX.get(type);
  if (!suffix) {
    throw new Error(`Unsupported PackedArray type '${type}'.`);
  }
  return suffix;
}

function packedArrayReturnKind(type) {
  const kind = PACKED_ARRAY_RETURN_KIND.get(type);
  if (!kind) {
    throw new Error(`Unsupported PackedArray return type '${type}'.`);
  }
  return kind;
}

function packedArraySignatureKind(value) {
  const type = normalizeType(value);
  if (!isPackedArrayType(type)) return 0n;
  const kind = PACKED_ARRAY_SIGNATURE_KIND.get(type);
  if (kind === undefined) throw new Error(`Unsupported PackedArray signature type '${type}'.`);
  return kind;
}

function packedArrayArgumentSignature(arguments_) {
  if ((arguments_ || []).length > 16) {
    throw new Error("PackedArray signature supports at most 16 arguments.");
  }
  let signature = 0n;
  for (const [index, argument] of (arguments_ || []).entries()) {
    signature |= packedArraySignatureKind(argument.type) << BigInt(index * 4);
  }
  return `${signature}ull`;
}

function packedArrayKindSymbol(value) {
  const kind = packedArraySignatureKind(value);
  const symbols = new Map([
    [0n, "NONE"],
    [1n, "BYTE"],
    [2n, "INT32"],
    [3n, "INT64"],
    [4n, "FLOAT32"],
    [5n, "FLOAT64"],
    [6n, "STRING"],
    [7n, "VECTOR2"],
    [8n, "VECTOR3"],
    [9n, "VECTOR4"],
    [10n, "COLOR"],
  ]);
  return `GodotTSXPackedArrayKind::${symbols.get(kind)}`;
}

function isPackedArrayType(value) {
  const type = normalizeType(value);
  if (packedArrayTypes.has(type)) {
    return true;
  }
  if (/^Packed[A-Za-z0-9_]*Array$/.test(type)) {
    throw new Error(`Unsupported PackedArray type '${type}'.`);
  }
  return false;
}

function packedArraySnapshotType(value) {
  const type = normalizeType(value);
  const snapshotType = PACKED_ARRAY_SNAPSHOT_TYPES.get(type);
  if (!snapshotType) {
    throw new Error(`Unsupported PackedArray snapshot input type '${type}'.`);
  }
  return snapshotType;
}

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

function typedArrayElementType(type) {
  const normalized = String(type || "");
  if (!/^typedarray::/i.test(normalized)) return null;
  return normalizeContainerTypeDescriptor(normalized.slice("typedarray::".length));
}

function typedDictionaryTypes(type) {
  const normalized = String(type || "");
  if (!/^typeddictionary::/i.test(normalized)) return null;
  const [keyType = "String", valueType = "Variant"] = normalized
    .slice("typeddictionary::".length)
    .split(";");
  return {
    keyType: normalizeContainerTypeDescriptor(keyType),
    valueType: normalizeContainerTypeDescriptor(valueType),
  };
}

function typedDictionaryType(type, exposedClassNames = new Set()) {
  const descriptor = typedDictionaryTypes(type);
  if (!descriptor) return null;
  const keyType = tsType(descriptor.keyType, exposedClassNames);
  const publicKeyType = keyType === "number" || keyType === "string" ? keyType : "string";
  return `GodotDictionary<${publicKeyType}, ${tsContainerElementType(descriptor.valueType, exposedClassNames)}>`;
}

function tsContainerElementType(type, exposedClassNames = new Set()) {
  const normalized = String(type || "Variant").trim();
  if (normalized === "Array") return "GodotArray<GodotVariant>";
  if (normalized === "Dictionary") return "GodotDictionary<string, GodotVariant>";
  return tsType(normalized, exposedClassNames);
}

function typedArrayType(type, exposedClassNames = new Set()) {
  const elementType = typedArrayElementType(type);
  return `GodotArray<${tsContainerElementType(elementType || "Variant", exposedClassNames)}>`;
}

function hasTypedArrayContainerType(type) {
  return typedArrayElementType(type) !== null;
}

function propertyHasTypedArrayContainer(property) {
  return hasTypedArrayContainerType(normalizeType(property.type));
}

function isObservableContainerArgument(argument) {
  const type = normalizeType(argument?.type);
  return type === "Variant" ||
    type === "Array" ||
    type === "Dictionary" ||
    hasTypedArrayContainerType(type) ||
    typedDictionaryTypes(type) !== null ||
    packedArrayTypes.has(type);
}

function typedArrayCppElementType(type) {
  const elementType = typedArrayElementType(type);
  return containerCppElementType(elementType || "Variant");
}

function containerCppElementType(elementType) {
  if (!elementType) return "Variant";
  if (elementType === "Variant") return "Variant";
  if (elementType === "Dictionary") return "Dictionary";
  if (elementType === "Array") return "Array";
  if (elementType === "Object") return "Object";
  if (elementType === "RID") return "RID";
  if (packedArrayTypes.has(elementType)) return elementType;
  if (
    [
      "bool",
      "int",
      "float",
      "String",
      "StringName",
      "NodePath",
      "Vector2",
      "Vector2i",
      "Vector3",
      "Vector3i",
      "Vector4",
      "Vector4i",
      "Quaternion",
      "Plane",
      "Basis",
      "Transform2D",
      "Transform3D",
      "Rect2",
      "Rect2i",
      "AABB",
      "Color",
      "Projection",
    ].includes(elementType)
  ) {
    return elementType === "int" ? "int64_t" : elementType === "float" ? "double" : elementType;
  }
  return godotCppClassName(elementType);
}

function typedArrayCppType(type) {
  return `TypedArray<${typedArrayCppElementType(type)}>`;
}

function typedDictionaryCppType(type) {
  const descriptor = typedDictionaryTypes(type);
  if (!descriptor) {
    throw new Error(`Unsupported TypedDictionary type '${type}'.`);
  }
  return `TypedDictionary<${containerCppElementType(descriptor.keyType)}, ${containerCppElementType(descriptor.valueType)}>`;
}

function tsType(value, exposedClassNames = new Set(), context) {
  const structuredType = structuredDictionaryContextType(context);
  if (structuredType) return structuredType;
  const type = normalizeType(value);
  if (type === "void") return "void";
  if (type === "bool") return "boolean";
  if (type === "int") return "GodotInt64";
  if (type === "float") return "number";
  if (isIntegerLikeGodotFlagType(type)) return "number";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (type === "Vector2") return "Vector2";
  if (type === "Vector2i") return "Vector2i";
  if (type === "Vector3") return "Vector3";
  if (type === "Vector3i") return "Vector3i";
  if (type === "Vector4") return "Vector4";
  if (type === "Vector4i") return "Vector4i";
  if (type === "Quaternion") return "Quaternion";
  if (type === "Plane") return "Plane";
  if (type === "Basis") return "Basis";
  if (type === "Transform2D") return "Transform2D";
  if (type === "Transform3D") return "Transform3D";
  if (type === "Rect2") return "Rect2";
  if (type === "Rect2i") return "Rect2i";
  if (type === "AABB") return "AABB";
  if (type === "Color") return "Color";
  if (type === "Projection") return "Projection";
  if (isPackedArrayType(type)) return type;
  if (type === "Variant") return "GodotVariant";
  if (type === "Array") return "GodotArray<GodotVariant>";
  if (type === "Dictionary") return "GodotDictionary<string, GodotVariant>";
  if (type === "Callable") {
    return "CallableVariant | GodotCallableFunction";
  }
  if (type === "RID") return "RidVariant";
  if (/^typedarray::/i.test(type)) return typedArrayType(type, exposedClassNames);
  if (/^typeddictionary::/i.test(type)) return typedDictionaryType(type, exposedClassNames);
  if (exposedClassNames.has(type)) return type;
  return "GodotVariant";
}

function isNativeContainerType(value) {
  const type = normalizeType(value);
  return type === "Array" ||
    type === "Dictionary" ||
    hasTypedArrayContainerType(type) ||
    typedDictionaryTypes(type) !== null ||
    isPackedArrayType(type);
}

function dictionaryRefTypeForSnapshot(snapshotType) {
  const genericDictionary = /^GodotDictionary<([^,]+),\s*(.+)>$/.exec(snapshotType);
  if (genericDictionary) {
    return `GodotDictionaryRef<${genericDictionary[1].trim()}, ${genericDictionary[2].trim()}>`;
  }
  return `GodotStructuredDictionaryRef<${snapshotType}>`;
}

function tsNativeContainerRefType(value, exposedClassNames = new Set(), context) {
  const type = normalizeType(value);
  if (isPackedArrayType(type)) {
    return type;
  }
  if (type === "Dictionary" || typedDictionaryTypes(type) !== null) {
    const structuredType = structuredDictionaryContextType(context);
    if (structuredType) {
      return dictionaryRefTypeForSnapshot(structuredType);
    }
    const typedSnapshotType = typedDictionaryType(type, exposedClassNames);
    if (typedSnapshotType) {
      return dictionaryRefTypeForSnapshot(typedSnapshotType);
    }
    return "GodotDictionaryRef<GodotVariant, GodotVariant>";
  }
  if (type === "Array") {
    return "GodotArrayRef<GodotVariant>";
  }
  if (hasTypedArrayContainerType(type)) {
    const snapshotType = tsType(value, exposedClassNames, context);
    const match = /^GodotArray<(.+)>$/.exec(snapshotType);
    return `GodotArrayRef<${match ? match[1] : tsContainerElementType(typedArrayElementType(type) || "Variant", exposedClassNames)}>`;
  }
  throw new Error(`Unsupported native container type '${type}'.`);
}

function tsPublicReturnType(value, exposedClassNames = new Set(), context) {
  return isNativeContainerType(value)
    ? tsNativeContainerRefType(value, exposedClassNames, context)
    : tsType(value, exposedClassNames, context);
}

function tsPublicInputType(value, exposedClassNames = new Set(), context) {
  if (!isNativeContainerType(value)) {
    return tsType(value, exposedClassNames, context);
  }
  const refType = tsNativeContainerRefType(value, exposedClassNames, context);
  const snapshotType = isPackedArrayType(value)
    ? packedArraySnapshotType(value)
    : tsType(value, exposedClassNames, context);
  return `${refType} | ${snapshotType}`;
}

function tsPublicPropertyInputType(value, exposedClassNames = new Set(), context) {
  return isPackedArrayType(value)
    ? tsNativeContainerRefType(value, exposedClassNames, context)
    : tsPublicInputType(value, exposedClassNames, context);
}

function propertyMetadataPositiveTypes(property, exposedClassNames) {
  const rawType = normalizeType(property.type);
  if (!rawType.includes(",")) {
    return [rawType];
  }
  const positiveTypes = rawType
    .split(",")
    .map((type) => type.trim())
    .filter((type) => type.length > 0 && !type.startsWith("-"));
  return positiveTypes.length > 0 && positiveTypes.every((type) => exposedClassNames.has(type))
    ? positiveTypes
    : [rawType];
}

function tsPublicPropertyMetadataReturnType(property, exposedClassNames, context) {
  return propertyMetadataPositiveTypes(property, exposedClassNames)
    .map((type) => tsPublicReturnType(type, exposedClassNames, context))
    .join(" | ");
}

function tsPublicPropertyMetadataInputType(property, exposedClassNames, context) {
  return propertyMetadataPositiveTypes(property, exposedClassNames)
    .map((type) => tsPublicPropertyInputType(type, exposedClassNames, context))
    .join(" | ");
}

function methodContainerArgumentIndexes(method) {
  const indexes = [];
  for (const [index, argument] of getArguments(method).entries()) {
    if (isNativeContainerType(argument.type)) indexes.push(index);
  }
  return indexes;
}

function tsMethodArgumentType(method, argument, index, exposedClassNames, className, mode) {
  const context = {
    kind: "method-arg",
    className,
    memberName: method.name,
    argName: argument.name || `arg${index}`,
  };
  const normalType = tsPublicInputType(argument.type, exposedClassNames, context);
  if (!isNativeContainerType(argument.type) || mode === "normal") {
    return normalType;
  }
  const refType = tsNativeContainerRefType(argument.type, exposedClassNames, context);
  return `${normalType} | InOut<${refType}>`;
}

function tsMethodOutcomeArgsTuple(method, exposedClassNames, className) {
  const types = getArguments(method).map((argument, index) => {
    const context = {
      kind: "method-arg",
      className,
      memberName: method.name,
      argName: argument.name || `arg${index}`,
    };
    return isNativeContainerType(argument.type)
      ? tsNativeContainerRefType(argument.type, exposedClassNames, context)
      : tsType(argument.type, exposedClassNames, context);
  });
  const fixedTypes = types.join(", ");
  const varargTail = method.isVararg || method.is_vararg
    ? `${fixedTypes ? ", " : ""}...GodotVariant[]`
    : "";
  return `readonly [${fixedTypes}${varargTail}]`;
}

function methodContainerSemantics(method) {
  const returnContainer = isNativeContainerType(getReturnType(method));
  const inoutArgumentIndexes = methodContainerArgumentIndexes(method);
  return {
    returnMode: returnContainer ? "native-wrapper" : "plain",
    snapshotMode: returnContainer ? "explicit-wrapper-snapshot" : "not-applicable",
    inoutArgumentIndexes,
    resultMode: inoutArgumentIndexes.length > 0 ? "call-outcome-on-inout" : "plain",
  };
}

function typeTag(value, exposedClassNames = new Set()) {
  const type = normalizeType(value);
  if (type === "void") return "void";
  if (type === "bool") return "bool";
  if (type === "int") return "int";
  if (isIntegerLikeGodotFlagType(type)) return "int";
  if (type === "float") return "float";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (type === "Vector2") return "vector2";
  if (type === "Vector2i") return "vector2i";
  if (type === "Vector3") return "vector3";
  if (type === "Vector3i") return "vector3i";
  if (type === "Vector4") return "vector4";
  if (type === "Vector4i") return "vector4i";
  if (type === "Quaternion") return "quaternion";
  if (type === "Plane") return "plane";
  if (type === "Basis") return "basis";
  if (type === "Transform2D") return "transform2d";
  if (type === "Transform3D") return "transform3d";
  if (type === "Rect2") return "rect2";
  if (type === "Rect2i") return "rect2i";
  if (type === "AABB") return "aabb";
  if (type === "Color") return "color";
  if (type === "Projection") return "projection";
  if (isPackedArrayType(type)) {
    return type
      .replace(/^Packed/, "packed-")
      .replace(/Array$/, "-array")
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .toLowerCase();
  }
  if (type === "Variant") return "variant";
  if (type === "Array") return "array";
  if (type === "Dictionary") return "dictionary";
  if (type === "Callable") return "callable";
  if (type === "RID") return "rid";
  if (/^typedarray::/i.test(type)) return "array";
  if (/^typeddictionary::/i.test(type)) return "dictionary";
  if (exposedClassNames.has(type)) return `class:${type}`;
  return "variant";
}

function getReturnType(method) {
  return normalizeType(method.return_value || method.return_type || method.returnValue || method.returnType);
}

function getArguments(method) {
  return Array.isArray(method.arguments) ? method.arguments : [];
}

function propertyGetterName(property) {
  return property.getter || property.getter_name || `get_${property.name}`;
}

function propertySetterName(property) {
  return property.setter || property.setter_name || `set_${property.name}`;
}

function hasPropertyGetter(property) {
  const getter = property?.getter || property?.getter_name;
  return typeof getter === "string" && getter.length > 0;
}

function hasPropertySetter(property) {
  const setter = property?.setter || property?.setter_name;
  return typeof setter === "string" && setter.length > 0;
}

function isReadonlyProperty(property) {
  return hasPropertyGetter(property) && !hasPropertySetter(property);
}

function tsPublicPropertyName(propertyName) {
  return camel(propertyName);
}

function makeUniqueMemberName(baseName, usedNames, reservedNames = new Set()) {
  let candidate = safeIdentifier(baseName);
  if (!usedNames.has(candidate) && !reservedNames.has(candidate)) {
    usedNames.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (usedNames.has(`${candidate}${suffix}`) || reservedNames.has(`${candidate}${suffix}`)) {
    suffix += 1;
  }
  candidate = `${candidate}${suffix}`;
  usedNames.add(candidate);
  return candidate;
}

function godotDefaultValue(arg) {
  const value = arg.default_value !== undefined ? arg.default_value : arg.defaultValue;
  return value === undefined || value === null ? undefined : String(value);
}

function hasGodotDefaultValue(arg) {
  return godotDefaultValue(arg) !== undefined;
}

function tsArgumentList(method, exposedClassNames, declaration = false, className = "", mode = "normal") {
  void declaration;
  const arguments_ = getArguments(method);
  const argumentNames = arguments_.map((arg, index) => arg.name ? camel(arg.name) : `arg${index}`);
  let varargName = "varargs";
  while (argumentNames.includes(varargName)) varargName += "_";
  const result = arguments_
    .map((arg, index) => {
      const name = argumentNames[index];
      const type = tsMethodArgumentType(method, arg, index, exposedClassNames, className, mode);
      return hasGodotDefaultValue(arg) ? `${name}?: ${type}` : `${name}: ${type}`;
    });
  if (method.isVararg || method.is_vararg) {
    result.push(`...${varargName}: GodotVariant[]`);
  }
  return result.join(", ");
}

function requiredArgumentCount(method, description = method.name || "method") {
  const args = getArguments(method);
  const firstDefault = args.findIndex(hasGodotDefaultValue);
  if (firstDefault < 0) return args.length;
  for (let index = firstDefault; index < args.length; index += 1) {
    if (!hasGodotDefaultValue(args[index])) {
      throw new Error(`Godot default arguments must be trailing: ${description} argument ${index}.`);
    }
  }
  return firstDefault;
}

function singletonNameSet(exposure) {
  return new Set(normalizeSingletonNames(exposure.singletons));
}

function variantSlowPathMemberSet(exposure) {
  return new Set(Array.isArray(exposure.variantSlowPathMembers) ? exposure.variantSlowPathMembers : []);
}

function typedFastPathMemberSet(exposure) {
  return new Set(Array.isArray(exposure.typedFastPathMembers) ? exposure.typedFastPathMembers : []);
}

function authoritativeTypedFastPathMemberSet(exposure) {
  const members = typedFastPathMemberSet(exposure);
  return exposure.generatedFromFullApiRegistry === true && members.size > 0 ? members : null;
}

function nonConstructibleClassNameSet(exposure) {
  return new Set(Array.isArray(exposure.nonConstructibleClasses) ? exposure.nonConstructibleClasses : []);
}

function isSingletonClass(cls, singletonNames) {
  return singletonNames.has(cls.name);
}

function normalizeGodotClassMetadata(cls) {
  return {
    ...cls,
    apiType: cls.apiType ?? cls.api_type ?? null,
    isAbstract: cls.isAbstract === true || cls.is_abstract === true,
    isInstantiable: cls.isInstantiable !== false && cls.is_instantiable !== false,
    isRefcounted: cls.isRefcounted === true || cls.is_refcounted === true,
  };
}

function isConstructibleClass(cls, singletonNames, nonConstructibleNames = new Set()) {
  const metadata = normalizeGodotClassMetadata(cls);
  return (
    metadata.isInstantiable &&
    !metadata.isAbstract &&
    !isSingletonClass(cls, singletonNames) &&
    !nonConstructibleNames.has(cls.name)
  );
}

function assertExposure(exposure) {
  if (exposure.schemaVersion !== 1) {
    throw new Error("Exposure schemaVersion must be 1.");
  }
  if (exposure.failClosed !== true) {
    throw new Error("Exposure failClosed must be true.");
  }
  if (!isObject(exposure.classIds)) {
    throw new Error("Exposure classIds must be an object.");
  }
  if (!isObject(exposure.methodIds)) {
    throw new Error("Exposure methodIds must be an object.");
  }
  if (!isObject(exposure.propertyIds)) {
    throw new Error("Exposure propertyIds must be an object.");
  }
  if (exposure.signalIds !== undefined && !isObject(exposure.signalIds)) {
    throw new Error("Exposure signalIds must be an object when provided.");
  }
  if (!isObject(exposure.classes)) {
    throw new Error("Exposure classes must be an object.");
  }
  if (exposure.singletons !== undefined && !Array.isArray(exposure.singletons)) {
    throw new Error("Exposure singletons must be an array when provided.");
  }

  for (const [className, classExposure] of Object.entries(exposure.classes)) {
    assertFiniteNumber(exposure.classIds[className], `Exposure classIds.${className}`);
    const exposedMethods = Array.isArray(classExposure.methods) ? classExposure.methods : [];
    const exposedProperties = Array.isArray(classExposure.properties) ? classExposure.properties : [];
    const exposedSignals = Array.isArray(classExposure.signals) ? classExposure.signals : [];
    for (const methodName of exposedMethods) {
      assertFiniteNumber(
        exposure.methodIds[`${className}.${methodName}`],
        `Exposure methodIds.${className}.${methodName}`
      );
    }
    for (const propertyName of exposedProperties) {
      assertFiniteNumber(
        exposure.propertyIds[`${className}.${propertyName}`],
        `Exposure propertyIds.${className}.${propertyName}`
      );
    }
    for (const signalName of exposedSignals) {
      assertFiniteNumber(
        (exposure.signalIds || {})[`${className}.${signalName}`],
        `Exposure signalIds.${className}.${signalName}`
      );
    }
  }
}

function isFullApiGenerationContract(config) {
  return config?.contractKind === "full-api-generation";
}

function resolveRepoPath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.resolve(repoRoot, filePath);
}

function normalizeSingletonNames(singletons) {
  return (Array.isArray(singletons) ? singletons : [])
    .map((singleton) => (typeof singleton === "string" ? singleton : singleton && (singleton.name || singleton.type)))
    .filter(Boolean);
}

function makeIdAllocator(seedIds, startAt) {
  const used = new Set(Object.values(seedIds || {}));
  let nextId = startAt;
  return () => {
    while (used.has(nextId)) {
      nextId += 1;
    }
    const id = nextId;
    used.add(id);
    nextId += 1;
    return id;
  };
}

function buildFullRegistryExposure(registry, generationContract, fastPathReport) {
  if (registry.schemaVersion !== 1 || registry.failClosed !== true) {
    throw new Error("Full API registry must use schemaVersion=1 and failClosed=true.");
  }
  if (
    generationContract.schemaVersion !== 1 ||
    generationContract.contractKind !== "full-api-generation" ||
    generationContract.failClosed !== true
  ) {
    throw new Error(
      "Full API generation contract must use schemaVersion=1, contractKind=full-api-generation and failClosed=true.",
    );
  }

  const stableIdSeeds = generationContract.stableIdSeeds || {};
  const classIds = { ...(stableIdSeeds.classIds || {}) };
  const methodIds = { ...(stableIdSeeds.methodIds || {}) };
  const propertyIds = { ...(stableIdSeeds.propertyIds || {}) };
  const signalIds = { ...(stableIdSeeds.signalIds || {}) };
  const nextClassId = makeIdAllocator(classIds, 100000);
  const nextMethodId = makeIdAllocator(methodIds, 200000);
  const nextPropertyId = makeIdAllocator(propertyIds, 300000);
  const nextSignalId = makeIdAllocator(signalIds, 400000);
  const classes = {};
  const registryClassesByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
  const registryInheritsByName = new Map((registry.classes || []).map((cls) => [cls.name, cls.inherits || null]));
  const nonConstructibleClasses = new Set(
    Array.isArray(generationContract.nonConstructibleClasses)
      ? generationContract.nonConstructibleClasses
      : []
  );

  for (const rawClass of registry.classes || []) {
    const cls = normalizeGodotClassMetadata(rawClass);
    if (!classIds[cls.name]) {
      classIds[cls.name] = nextClassId();
    }
    if (cls.isAbstract || cls.isInstantiable === false) {
      nonConstructibleClasses.add(cls.name);
    }
    const methods = [];
    const properties = [];
    const signals = [];

    for (const method of cls.methods || []) {
      const key = `${cls.name}.${method.name}`;
      methods.push(method.name);
      if (!methodIds[key]) {
        methodIds[key] = nextMethodId();
      }
    }
    for (const property of cls.properties || []) {
      const key = `${cls.name}.${property.name}`;
      properties.push(property.name);
      if (!propertyIds[key]) {
        propertyIds[key] = nextPropertyId();
      }
    }
    for (const signal of cls.signals || []) {
      const key = `${cls.name}.${signal.name}`;
      signals.push(signal.name);
      if (!signalIds[key]) {
        signalIds[key] = nextSignalId();
      }
    }
    classes[cls.name] = { methods, properties, signals };
  }

  function findRegistryMemberClassInClassChain(className, bucketName, memberName) {
    const registryBucketName = bucketName === "methods" ? "methods" : bucketName === "properties" ? "properties" : "signals";
    const visited = new Set();
    let current = className;
    while (current && !visited.has(current)) {
      visited.add(current);
      const cls = registryClassesByName.get(current);
      if (cls && (cls[registryBucketName] || []).some((member) => member.name === memberName)) {
        return current;
      }
      current = registryInheritsByName.get(current) || null;
    }
    return null;
  }

  function hasRegistryMemberInClassChain(className, bucketName, memberName) {
    return findRegistryMemberClassInClassChain(className, bucketName, memberName) !== null;
  }

  function addSeededMember(key, bucketName) {
    const separator = key.indexOf(".");
    if (separator <= 0) {
      return;
    }
    const className = key.slice(0, separator);
    const memberName = key.slice(separator + 1);
    const declaringClassName = findRegistryMemberClassInClassChain(
      className,
      bucketName,
      memberName,
    );
    if (
      !declaringClassName ||
      (bucketName === "properties" && declaringClassName !== className)
    ) {
      return;
    }
    if (!classes[className]) {
      classes[className] = { methods: [], properties: [], signals: [] };
      if (!classIds[className]) {
        classIds[className] = nextClassId();
      }
    }
    if (!classes[className][bucketName].includes(memberName)) {
      classes[className][bucketName].push(memberName);
    }
  }

  for (const key of Object.keys(stableIdSeeds.methodIds || {})) {
    addSeededMember(key, "methods");
  }
  for (const key of Object.keys(stableIdSeeds.propertyIds || {})) {
    addSeededMember(key, "properties");
  }
  for (const key of Object.keys(stableIdSeeds.signalIds || {})) {
    addSeededMember(key, "signals");
  }

  const analyzerTypedMembers = Array.isArray(fastPathReport.typedFastPathMembers)
    ? fastPathReport.typedFastPathMembers.map((item) => item.member).filter(Boolean)
    : [];
  const analyzerSlowMembers = Array.isArray(fastPathReport.genericVariantMembers)
    ? fastPathReport.genericVariantMembers.map((item) => item.member).filter(Boolean)
    : [];
  const analyzerTypedSet = new Set(analyzerTypedMembers);
  const analyzerSlowSet = new Set(analyzerSlowMembers);
  const expandedTypedMembers = new Set();
  const expandedSlowMembers = new Set();
  const expandAnalyzerMemberPath = (className, bucketName, memberName) => {
    const key = `${className}.${memberName}`;
    const declaringClassName = findRegistryMemberClassInClassChain(className, bucketName, memberName);
    const declaringKey = declaringClassName ? `${declaringClassName}.${memberName}` : key;
    if (analyzerTypedSet.has(key) || analyzerTypedSet.has(declaringKey)) {
      expandedTypedMembers.add(key);
      return;
    }
    if (analyzerSlowSet.has(key) || analyzerSlowSet.has(declaringKey)) {
      expandedSlowMembers.add(key);
      return;
    }
    expandedSlowMembers.add(key);
  };

  for (const [className, classExposure] of Object.entries(classes)) {
    for (const methodName of classExposure.methods || []) {
      expandAnalyzerMemberPath(className, "methods", methodName);
    }
    for (const propertyName of classExposure.properties || []) {
      expandAnalyzerMemberPath(className, "properties", propertyName);
    }
    for (const signalName of classExposure.signals || []) {
      expandAnalyzerMemberPath(className, "signals", signalName);
    }
  }

  return {
    schemaVersion: 1,
    failClosed: true,
    generatedFromFullApiRegistry: true,
    classIds,
    methodIds,
    propertyIds,
    signalIds,
    classes,
    singletons: normalizeSingletonNames(registry.singletons),
    nonConstructibleClasses: Array.from(nonConstructibleClasses).sort(),
    typedFastPathMembers: Array.from(expandedTypedMembers).sort(),
    variantSlowPathMembers: Array.from(expandedSlowMembers).sort(),
    unsupportedMembers: Array.isArray(fastPathReport.unsupportedMembers) ? fastPathReport.unsupportedMembers : [],
  };
}

function loadGenerationInput(apiPath, contractOrExposurePath) {
  const configPath = resolveRepoPath(contractOrExposurePath);
  const fullRegistryPath = path.join(repoRoot, ".generated", "godot-full-api-registry", "godot-full-api-registry.json");
  const fastPathReportPath = path.join(repoRoot, ".generated", "godot-typed-fast-path", "godot-typed-fast-path-report.json");
  const config = readJsonFile(configPath, "generation contract or exposure");

  if (isFullApiGenerationContract(config)) {
    if (!fs.existsSync(fullRegistryPath)) {
      throw new Error(`Full API registry must be generated before typed bindings: ${fullRegistryPath}`);
    }
    if (!fs.existsSync(fastPathReportPath)) {
      throw new Error(`Typed fast path report must be generated before typed bindings: ${fastPathReportPath}`);
    }
    const registry = readJsonFile(fullRegistryPath, "full api registry");
    const fastPathReport = readJsonFile(fastPathReportPath, "typed fast path report");
    return {
      api: { classes: registry.classes || [] },
      exposure: buildFullRegistryExposure(registry, config, fastPathReport),
      metadata: {
        generatedFromFullApiRegistry: true,
        apiAvailabilitySource: "Full API Registry",
        generationContractSource: path.basename(configPath),
      },
    };
  }

  return {
    api: readJsonFile(resolveRepoPath(apiPath), "api"),
    exposure: config,
    metadata: {
      generatedFromFullApiRegistry: false,
      apiAvailabilitySource: "Explicit API Exposure",
      generationContractSource: path.basename(configPath),
    },
  };
}

function buildInheritanceIndex(api) {
  const inheritsByClassName = new Map();
  for (const cls of api.classes || []) {
    inheritsByClassName.set(cls.name, cls.inherits || null);
  }
  return inheritsByClassName;
}

function isClassOrDescendant(className, ancestorName, inheritsByClassName) {
  let current = className;
  const visited = new Set();
  while (current && !visited.has(current)) {
    if (current === ancestorName) {
      return true;
    }
    visited.add(current);
    current = inheritsByClassName.get(current) || null;
  }
  return false;
}

function isRefCountedClass(type) {
  return isClassOrDescendant(type, "RefCounted", activeInheritsByClassName);
}

function sortClassesByInheritance(classes, inheritsByClassName) {
  const byName = new Map(classes.map((cls) => [cls.name, cls]));
  const sorted = [];
  const visiting = new Set();
  const visited = new Set();

  function visit(cls) {
    if (visited.has(cls.name)) {
      return;
    }
    if (visiting.has(cls.name)) {
      sorted.push(cls);
      visited.add(cls.name);
      return;
    }
    visiting.add(cls.name);
    const parentName = inheritsByClassName.get(cls.name);
    const parent = parentName ? byName.get(parentName) : undefined;
    if (parent) {
      visit(parent);
    }
    visiting.delete(cls.name);
    if (!visited.has(cls.name)) {
      sorted.push(cls);
      visited.add(cls.name);
    }
  }

  for (const cls of classes) {
    visit(cls);
  }
  return sorted;
}

function getMethodRegistrationClassNames(declaringClass, classes, inheritsByClassName) {
  return classes
    .filter((candidate) => isClassOrDescendant(candidate.name, declaringClass.name, inheritsByClassName))
    .map((candidate) => candidate.name);
}

function nearestExposedAncestor(className, inheritsByClassName, exposedClassNames) {
  let current = inheritsByClassName.get(className) || null;
  const visited = new Set();
  while (current && !visited.has(current)) {
    if (exposedClassNames.has(current)) {
      return current;
    }
    visited.add(current);
    current = inheritsByClassName.get(current) || null;
  }
  return null;
}

function allocateClassTsMemberNames(cls, inheritedMemberNames) {
  const reservedNonMethodNames = new Set(inheritedMemberNames);
  const emittedNonMethodNames = new Set();
  const emittedMethodNames = new Set();
  const propertyNames = new Map();
  const propertyGetterNames = new Map();
  const propertySetterNames = new Map();
  const signalNames = new Map();
  const signalConnectedNames = new Map();
  const methodNames = new Map();

  for (const property of cls.properties) {
    propertyNames.set(
      property,
      makeUniqueMemberName(tsPublicPropertyName(property.name), emittedNonMethodNames, reservedNonMethodNames),
    );
    const getterMethodName = `get${pascal(property.name)}`;
    if (!reservedNonMethodNames.has(getterMethodName) && !emittedNonMethodNames.has(getterMethodName)) {
      emittedNonMethodNames.add(getterMethodName);
      propertyGetterNames.set(property, getterMethodName);
    }
    const setterMethodName = `set${pascal(property.name)}`;
    if (!isReadonlyProperty(property) &&
        !reservedNonMethodNames.has(setterMethodName) &&
        !emittedNonMethodNames.has(setterMethodName)) {
      emittedNonMethodNames.add(setterMethodName);
      propertySetterNames.set(property, setterMethodName);
    }
  }
  for (const signal of cls.signals) {
    signalNames.set(
      signal,
      makeUniqueMemberName(`connect${pascal(signal.name)}`, emittedNonMethodNames, reservedNonMethodNames),
    );
    signalConnectedNames.set(
      signal,
      makeUniqueMemberName(`is${pascal(signal.name)}Connected`, emittedNonMethodNames, reservedNonMethodNames),
    );
  }
  for (const method of cls.methods) {
    const reservedMethodNames = new Set([...inheritedMemberNames, ...emittedNonMethodNames]);
    methodNames.set(
      method,
      makeUniqueMemberName(camel(method.name), emittedMethodNames, reservedMethodNames),
    );
  }

  return {
    propertyNames,
    propertyGetterNames,
    propertySetterNames,
    signalNames,
    signalConnectedNames,
    methodNames,
  };
}

function collectAllocatedTsMemberNames(cls, memberNames) {
  const names = new Set();
  for (const mapping of [
    memberNames.propertyNames,
    memberNames.propertyGetterNames,
    memberNames.propertySetterNames,
    memberNames.signalNames,
    memberNames.signalConnectedNames,
    memberNames.methodNames,
  ]) {
    for (const publicName of mapping.values()) names.add(publicName);
  }
  if ((cls.signals || []).length > 0) {
    names.add("connectTypedSignal");
    names.add("isTypedSignalConnected");
  }
  return names;
}

function buildClassTsMemberNamePlan(classes, inheritsByClassName) {
  const memberNamePlan = new Map();
  const cumulativeNamesByClass = new Map();
  for (const cls of sortClassesByInheritance(classes, inheritsByClassName)) {
    let ancestorName = inheritsByClassName.get(cls.name) || null;
    const visited = new Set();
    while (ancestorName && !visited.has(ancestorName) && !cumulativeNamesByClass.has(ancestorName)) {
      visited.add(ancestorName);
      ancestorName = inheritsByClassName.get(ancestorName) || null;
    }
    const inheritedMemberNames = ancestorName
      ? new Set(cumulativeNamesByClass.get(ancestorName))
      : new Set();
    const allocated = allocateClassTsMemberNames(cls, inheritedMemberNames);
    memberNamePlan.set(cls.name, allocated);
    const cumulative = new Set(inheritedMemberNames);
    for (const publicName of collectAllocatedTsMemberNames(cls, allocated)) cumulative.add(publicName);
    cumulativeNamesByClass.set(cls.name, cumulative);
  }
  return memberNamePlan;
}

function collectClassChain(apiClasses, inheritsByClassName, className) {
  const chain = [];
  const visited = new Set();
  let current = className;
  while (current && !visited.has(current)) {
    const apiClass = apiClasses.get(current);
    if (!apiClass) {
      break;
    }
    chain.push(apiClass);
    visited.add(current);
    current = inheritsByClassName.get(current) || null;
  }
  return chain;
}

function findMethodOverloadsInClassChain(apiClasses, inheritsByClassName, className, methodName) {
  for (const apiClass of collectClassChain(apiClasses, inheritsByClassName, className)) {
    const overloads = (apiClass.methods || []).filter((method) => method.name === methodName);
    if (overloads.length > 0) {
      return overloads;
    }
  }
  return [];
}

function findPropertyInClassChain(apiClasses, inheritsByClassName, className, propertyName) {
  for (const apiClass of collectClassChain(apiClasses, inheritsByClassName, className)) {
    const property = (apiClass.properties || []).find((candidate) => candidate.name === propertyName);
    if (property) {
      return property;
    }
  }
  return undefined;
}

function findSignalInClassChain(apiClasses, inheritsByClassName, className, signalName) {
  for (const apiClass of collectClassChain(apiClasses, inheritsByClassName, className)) {
    const signal = (apiClass.signals || []).find((candidate) => candidate.name === signalName);
    if (signal) {
      return { signal, declaringClassName: apiClass.name };
    }
  }
  return undefined;
}

function buildExposedClasses(api, exposure) {
  const apiClasses = new Map();
  for (const cls of api.classes || []) {
    apiClasses.set(cls.name, cls);
  }
  const inheritsByClassName = buildInheritanceIndex(api);

  return Object.entries(exposure.classes).map(([className, classExposure]) => {
    const rawApiClass = apiClasses.get(className);
    if (!rawApiClass) {
      throw new Error(`Exposed class '${className}' was not found in API dump.`);
    }
    const apiClass = normalizeGodotClassMetadata(rawApiClass);

    const exposedMethods = classExposure.methods || [];
    const exposedProperties = classExposure.properties || [];
    const exposedSignals = classExposure.signals || [];

    return {
      name: className,
      inherits: apiClass.inherits,
      apiType: apiClass.apiType || null,
      isAbstract: apiClass.isAbstract === true,
      isInstantiable: apiClass.isInstantiable !== false,
      isRefcounted: apiClass.isRefcounted === true,
      classId: exposure.classIds[className],
      methods: exposedMethods.map((methodName) => {
        const overloads = findMethodOverloadsInClassChain(apiClasses, inheritsByClassName, className, methodName);
        const methodKey = `${className}.${methodName}`;
        if (overloads.length === 0) {
          throw new Error(`Exposed method '${methodKey}' was not found in API dump.`);
        }
        if (overloads.length > 1) {
          throw new Error(`Exposed overloaded method '${methodKey}' is ambiguous in API dump.`);
        }
        const method = overloads[0];
        const methodId = exposure.methodIds[methodKey];
        if (methodId === undefined) {
          throw new Error(`Missing method id for '${methodKey}'.`);
        }
        return { ...method, methodId };
      }),
      properties: exposedProperties.map((propertyName) => {
        const property = findPropertyInClassChain(apiClasses, inheritsByClassName, className, propertyName);
        if (!property) {
          throw new Error(`Exposed property '${className}.${propertyName}' was not found in API dump.`);
        }
        const propertyId = exposure.propertyIds[`${className}.${propertyName}`];
        if (propertyId === undefined) {
          throw new Error(`Missing property id for '${className}.${propertyName}'.`);
        }
        return { ...property, propertyId };
      }),
      signals: exposedSignals.map((signalName) => {
        const resolvedSignal = findSignalInClassChain(apiClasses, inheritsByClassName, className, signalName);
        if (!resolvedSignal) {
          throw new Error(`Exposed signal '${className}.${signalName}' was not found in API dump.`);
        }
        const signalId = (exposure.signalIds || {})[`${className}.${signalName}`];
        if (signalId === undefined) {
          throw new Error(`Missing signal id for '${className}.${signalName}'.`);
        }
        const callbackIdentityKey = `${resolvedSignal.declaringClassName}.${signalName}`;
        const callbackIdentityId = (exposure.signalIds || {})[callbackIdentityKey];
        if (callbackIdentityId === undefined) {
          throw new Error(`Missing canonical signal id for '${callbackIdentityKey}'.`);
        }
        return { ...resolvedSignal.signal, signalId, callbackIdentityId };
      }),
    };
  });
}

function emitTsIds(classes, exposure) {
  const signalCallbackIdentityIds = {};
  for (const cls of classes) {
    for (const signal of cls.signals || []) {
      signalCallbackIdentityIds[signal.signalId] = signal.callbackIdentityId;
    }
  }
  const lines = [
    "export const GODOT_TYPED_CLASS_IDS = {",
    ...classes.map((cls) => `  ${cls.name}: ${cls.classId},`),
    "} as const;",
    "",
    `export const GODOT_TYPED_METHOD_IDS = ${JSON.stringify(exposure.methodIds, null, 2)} as const;`,
    "",
    `export const GODOT_TYPED_PROPERTY_IDS = ${JSON.stringify(exposure.propertyIds, null, 2)} as const;`,
    "",
    `export const GODOT_TYPED_SIGNAL_IDS = ${JSON.stringify(exposure.signalIds || {}, null, 2)} as const;`,
    "",
    `export const GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS = ${JSON.stringify(signalCallbackIdentityIds, null, 2)} as const;`,
    "",
  ];
  return lines.join("\n");
}

function emitCppIds(classes, exposure) {
  const lines = [
    "#pragma once",
    "",
    "enum JsbTypedClassId {",
    ...classes.map((cls) => `  JSB_CLASS_${cppSymbol(cls.name)} = ${cls.classId},`),
    "};",
    "",
    "enum JsbTypedMethodId {",
    ...Object.entries(exposure.methodIds).map(([name, id]) => `  JSB_METHOD_${cppSymbol(name)} = ${id},`),
    "};",
    "",
    "enum JsbTypedPropertyId {",
    ...Object.entries(exposure.propertyIds).map(([name, id]) => `  JSB_PROPERTY_${cppSymbol(name)} = ${id},`),
    "};",
    "",
    "enum JsbTypedSignalId {",
    ...Object.entries(exposure.signalIds || {}).map(([name, id]) => `  JSB_SIGNAL_${cppSymbol(name)} = ${id},`),
    "};",
    "",
  ];
  return lines.join("\n");
}

function emitThunkSignature(cls, method) {
  return [
    `GodotTSXTypedCallResult ${cppMethodSymbol(cls.name, method.name)}(`,
    "    GodotTSXTypedHandleStore &store,",
    "    const GodotTSXValidatedObjectCall &validated,",
    "    GodotTSXTypedCallFrame &call_frame)",
  ].join("\n");
}

function emitGeneratedClassCompatibilityIndex(classes, inheritsByClassName) {
  if (classes.length === 0) {
    return [
      "int generated_godot_typed_class_compatibility(uint32_t class_id, uint32_t ancestor_class_id) {",
      "  (void)class_id;",
      "  (void)ancestor_class_id;",
      "  return -1;",
      "}",
    ];
  }
  const classIndexByName = new Map(classes.map((cls, index) => [cls.name, index]));
  const maxClassId = Math.max(...classes.map((cls) => cls.classId));
  const wordCount = Math.ceil(classes.length / 64);
  const rows = classes.map((cls) => {
    const words = Array.from({ length: wordCount }, () => 0n);
    const visited = new Set();
    let currentName = cls.name;
    while (currentName && !visited.has(currentName)) {
      visited.add(currentName);
      const compactIndex = classIndexByName.get(currentName);
      if (compactIndex !== undefined) {
        words[Math.floor(compactIndex / 64)] |= 1n << BigInt(compactIndex % 64);
      }
      currentName = inheritsByClassName.get(currentName) || null;
    }
    return words;
  });
  const lines = [
    "namespace {",
    "constexpr std::array<int16_t, kGeneratedTypedClassMaxId + 1> generated_typed_class_compact_indices() {",
    "  std::array<int16_t, kGeneratedTypedClassMaxId + 1> value{};",
    "  value.fill(int16_t(-1));",
  ];
  for (let index = 0; index < classes.length; index += 1) {
    lines.push(`  value[JSB_CLASS_${cppSymbol(classes[index].name)}] = int16_t(${index});`);
  }
  lines.push(
    "  return value;",
    "}",
    "} // namespace",
    "extern constinit const std::array<int16_t, kGeneratedTypedClassMaxId + 1> kGeneratedTypedClassCompactIndices = generated_typed_class_compact_indices();",
    "extern constinit const uint64_t kGeneratedTypedClassAncestorBits[kGeneratedTypedClassCount][kGeneratedTypedClassWordCount] = {",
  );
  for (const words of rows) {
    lines.push(`  { ${words.map((word) => `UINT64_C(0x${word.toString(16)})`).join(", ")} },`);
  }
  lines.push(
    "};",
    "",
    "int generated_godot_typed_class_compatibility(uint32_t class_id, uint32_t ancestor_class_id) {",
    "  if (class_id > kGeneratedTypedClassMaxId || ancestor_class_id > kGeneratedTypedClassMaxId) return -1;",
    "  const int class_index = int(kGeneratedTypedClassCompactIndices[class_id]);",
    "  const int ancestor_index = int(kGeneratedTypedClassCompactIndices[ancestor_class_id]);",
    "  if (class_index < 0 || ancestor_index < 0) return -1;",
    "  const uint64_t mask = UINT64_C(1) << uint32_t(ancestor_index & 63);",
    "  return (kGeneratedTypedClassAncestorBits[class_index][ancestor_index >> 6] & mask) != 0 ? 1 : 0;",
    "}",
  );
  return lines;
}

function emitMutationStaging(args, decodedArgs, valueExpression = (index) => decodedArgs[index]) {
  const lines = [];
  for (let index = 0; index < args.length; index += 1) {
    if (!isObservableContainerArgument(args[index])) continue;
    lines.push(`  if (arg_count > ${index} && !call_frame.stage_mutation(${index}, Variant(${valueExpression(index)}))) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
  }
  return lines;
}

function insertBeforeFinalReturn(lines, insertion) {
  if (insertion.length === 0) return lines;
  const result = [...lines];
  let returnIndex = -1;
  for (let index = result.length - 1; index >= 0; index -= 1) {
    if (/^\s*return\b/.test(result[index])) {
      returnIndex = index;
      break;
    }
  }
  if (returnIndex < 0) throw new Error("Generated typed method body has no final return for mutation staging.");
  result.splice(returnIndex, 0, ...insertion);
  return result;
}

function emitPropertyThunkSignature(cls, property, operation) {
  const symbol = operation === "get"
    ? cppPropertyGetSymbol(cls.name, property.name)
    : cppPropertySetSymbol(cls.name, property.name);
  return [
    `GodotTSXTypedCallResult ${symbol}(`,
    "    GodotTSXTypedHandleStore &store,",
    "    const GodotTSXValidatedObjectCall &validated,",
    "    const GodotTSXTypedValue *args,",
    "    int arg_count)",
  ].join("\n");
}

function emitSignalThunkSignature(frame = false) {
  const symbol = frame ? cppSignalFrameConnectSymbol() : cppSignalConnectSymbol();
  return [
    `GodotTSXTypedCallResult ${symbol}(`,
    "    GodotTSXTypedHandleStore &store,",
    "    const GodotTSXValidatedObjectCall &validated,",
    "    uint32_t signal_id,",
    "    GodotTSXTypedSignalOperation operation,",
    ...(frame
      ? ["    const GodotTSXTypedCallFrame &call_frame)"]
      : ["    const GodotTSXTypedValue *args,", "    int arg_count)"]),
  ].join("\n");
}

function emitScalarPropertyThunkSignature(cls, property, operation) {
  const symbol = operation === "get"
    ? cppScalarPropertyGetSymbol(cls.name, property.name)
    : cppScalarPropertySetSymbol(cls.name, property.name);
  return operation === "get"
    ? [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    GodotTSXTypedScalarValue &out_value)",
    ].join("\n")
    : [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    const GodotTSXTypedScalarValue &value)",
    ].join("\n");
}

function emitFlatPropertyThunkSignature(cls, property, operation) {
  const symbol = operation === "get"
    ? cppFlatPropertyGetSymbol(cls.name, property.name)
    : cppFlatPropertySetSymbol(cls.name, property.name);
  return operation === "get"
    ? [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    GodotTSXTypedFlatValue &out_value)",
    ].join("\n")
    : [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    const GodotTSXTypedFlatValue &value)",
    ].join("\n");
}

function emitNativeVariantPropertyThunkSignature(cls, property, operation) {
  const symbol = operation === "get"
    ? cppNativeVariantPropertyGetSymbol(cls.name, property.name)
    : cppNativeVariantPropertySetSymbol(cls.name, property.name);
  return operation === "get"
    ? [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    Variant &out_value",
      "#if GODOTTSX_NATIVE_CALL_SPEED",
      "    , const GodotTSXNativeContainerReturnSeeds &return_seeds",
      "#endif",
      "    )",
    ].join("\n")
    : [
      `bool ${symbol}(`,
      "    GodotTSXEngineObjectV1 engine_receiver,",
      "    const Variant &value)",
    ].join("\n");
}

function emitConstructThunkSignature(cls) {
  return `GodotTSXTypedCallResult ${cppConstructSymbol(cls.name)}(GodotTSXTypedHandleStore &store)`;
}

function emitDirectConstructThunkSignature(cls) {
  return `Object *${cppDirectConstructSymbol(cls.name)}()`;
}

function emitDirectRequiredObjectMethodThunkSignature(cls, method) {
  return `bool ${cppDirectRequiredObjectMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedObjectCall &validated)`;
}

function emitDirectDestructiveMethodThunkSignature(cls, method) {
  return `bool ${cppDirectDestructiveMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedObjectCall &validated)`;
}

function emitDirectZeroArgScalarMethodThunkSignature(cls, method, kind) {
  const outType = kind === "bool" ? "bool" : kind === "int" ? "int64_t" : "double";
  return `bool ${cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)}(const GodotTSXValidatedScalarCall &validated, ${outType} &out_value)`;
}

function emitDirectSingleScalarArgVoidMethodThunkSignature(cls, method, kind) {
  const argType = kind === "bool" ? "bool" : kind === "int" ? "int64_t" : "double";
  return `bool ${cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)}(const GodotTSXValidatedObjectCall &validated, ${argType} value)`;
}

function emitDirectTwoScalarArgVoidMethodThunkSignature(cls, method) {
  return `bool ${cppDirectTwoScalarArgVoidMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedScalarCall &validated, const void **arguments)`;
}

function emitDirectTwoScalarArgScalarReturnMethodThunkSignature(cls, method) {
  return `bool ${cppDirectTwoScalarArgScalarReturnMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedScalarCall &validated, const void **arguments, void *return_value)`;
}

function emitDirectMultiScalarArgVoidMethodThunkSignature(cls, method) {
  return `bool ${cppDirectMultiScalarArgVoidMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedScalarCall &validated, const void **arguments)`;
}

function emitDirectMultiScalarArgScalarReturnMethodThunkSignature(cls, method) {
  return `bool ${cppDirectMultiScalarArgScalarReturnMethodSymbol(cls.name, method.name)}(const GodotTSXValidatedScalarCall &validated, const void **arguments, void *return_value)`;
}

function emitDirectFixedVarargStringNameMethodThunkSignature(cls, method, returnKind) {
  const symbol = returnKind === "void"
    ? cppDirectFixedVarargStringNameVoidMethodSymbol(cls.name, method.name)
    : cppDirectFixedVarargStringNameIntMethodSymbol(cls.name, method.name);
  const suffix = returnKind === "void" ? "" : ", void *return_value";
  return `bool ${symbol}(const GodotTSXValidatedScalarCall &validated, const void **arguments${suffix})`;
}

function emitCppHeader(
  classes,
  singletonNames,
  nonConstructibleNames,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  const compatHeaderLines = classes.length === 0
    ? [
        "_FORCE_INLINE_ int generated_godot_typed_class_compatibility_inline(uint32_t, uint32_t) noexcept { return -1; }",
      ]
    : (() => {
        const maxClassId = Math.max(...classes.map((cls) => cls.classId));
        const wordCount = Math.ceil(classes.length / 64);
        return [
          `inline constexpr uint32_t kGeneratedTypedClassMaxId = ${maxClassId}u;`,
          `inline constexpr size_t kGeneratedTypedClassCount = ${classes.length}u;`,
          `inline constexpr size_t kGeneratedTypedClassWordCount = ${wordCount}u;`,
          "extern constinit const std::array<int16_t, kGeneratedTypedClassMaxId + 1> kGeneratedTypedClassCompactIndices;",
          "extern constinit const uint64_t kGeneratedTypedClassAncestorBits[kGeneratedTypedClassCount][kGeneratedTypedClassWordCount];",
          "_FORCE_INLINE_ int generated_godot_typed_class_compatibility_inline(uint32_t class_id, uint32_t ancestor_class_id) noexcept {",
          "  if (class_id > kGeneratedTypedClassMaxId || ancestor_class_id > kGeneratedTypedClassMaxId) return -1;",
          "  const int class_index = int(kGeneratedTypedClassCompactIndices[class_id]);",
          "  const int ancestor_index = int(kGeneratedTypedClassCompactIndices[ancestor_class_id]);",
          "  if (class_index < 0 || ancestor_index < 0) return -1;",
          "  const uint64_t mask = UINT64_C(1) << uint32_t(ancestor_index & 63);",
          "  return (kGeneratedTypedClassAncestorBits[class_index][ancestor_index >> 6] & mask) != 0 ? 1 : 0;",
          "}",
        ];
      })();

  const lines = [
    "#pragma once",
    "",
    "#include <array>",
    '#include "godot_typed_binding_ids.h"',
    '#include "godot_native_method_plans.h"',
    '#include "../core/godottsx_typed_binding_registry.h"',
    "",
    "namespace godot {",
    "",
    "typedef Object *(*GodotTSXGeneratedDirectConstructor)();",
    "",
    "struct GodotTSXGeneratedTypedClassInfo {",
    "  const char *name = nullptr;",
    "  uint32_t class_id = 0;",
    "  bool constructible = false;",
    "  GodotTSXGeneratedDirectConstructor direct_constructor = nullptr;",
    "};",
    "",
    "struct GodotTSXGeneratedTypedMethodInfo {",
    "  const char *js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t method_id = 0;",
    "  int required_argument_count = 0;",
    "  int argument_count = 0;",
    "  bool is_vararg = false;",
    "  GodotTSXTypedDirectObjectMethodThunk direct_required_object_thunk = nullptr;",
    "  GodotTSXTypedDirectObjectMethodThunk direct_destructive_thunk = nullptr;",
    "  GodotTSXTypedDisposalMode disposal_mode = GodotTSXTypedDisposalMode::NONE;",
    "  bool is_static = false;",
    "  const GodotTSXNativeMethodSpec *native_spec = nullptr;",
    "  bool container_transaction = false;",
    "};",
    "",
    "struct GodotTSXGeneratedTypedPropertyInfo {",
    "  const char *js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t property_id = 0;",
    "  GodotTSXTypedScalarKind scalar_kind = GodotTSXTypedScalarKind::NONE;",
    "  GodotTSXTypedScalarPropertyGetter scalar_getter = nullptr;",
    "  GodotTSXTypedScalarPropertySetter scalar_setter = nullptr;",
    "  GodotTSXTypedFlatValueKind flat_value_kind = GodotTSXTypedFlatValueKind::NONE;",
    "  GodotTSXTypedFlatPropertyGetter flat_getter = nullptr;",
    "  GodotTSXTypedFlatPropertySetter flat_setter = nullptr;",
    "  GodotTSXTypedNativeVariantPropertyGetter native_variant_getter = nullptr;",
    "  GodotTSXTypedNativeVariantPropertySetter native_variant_setter = nullptr;",
    "};",
    "",
    "struct GodotTSXGeneratedTypedSignalInfo {",
    "  const char *js_name = nullptr;",
    "  const char *connected_js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t signal_id = 0;",
    "  int argument_count = 0;",
    "};",
    "",
    "typedef void (*GodotTSXGeneratedTypedClassVisitor)(const GodotTSXGeneratedTypedClassInfo &info, void *user_data);",
    "typedef void (*GodotTSXGeneratedTypedMethodVisitor)(const GodotTSXGeneratedTypedMethodInfo &info, void *user_data);",
    "typedef void (*GodotTSXGeneratedTypedPropertyVisitor)(const GodotTSXGeneratedTypedPropertyInfo &info, void *user_data);",
    "typedef void (*GodotTSXGeneratedTypedSignalVisitor)(const GodotTSXGeneratedTypedSignalInfo &info, void *user_data);",
    "",
    "void register_generated_godot_typed_bindings(GodotTSXTypedBindingRegistry &registry);",
    "void visit_generated_godot_typed_classes(GodotTSXGeneratedTypedClassVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_methods(GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_methods_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_properties(GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_properties_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_signals(GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_signals_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data);",
    "uint32_t generated_godot_typed_parent_class_id(uint32_t class_id);",
    "int generated_godot_typed_class_compatibility(uint32_t class_id, uint32_t ancestor_class_id);",
    ...compatHeaderLines,
    "uint32_t generated_godot_typed_signal_callback_identity(uint32_t signal_id);",
    "",
  ];

  for (const cls of classes) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      lines.push(`${emitDirectConstructThunkSignature(cls)};`);
      lines.push(`${emitConstructThunkSignature(cls)};`);
      lines.push("");
    }
    for (const method of cls.methods) {
      const zeroArgScalarKind = directZeroArgScalarMethodKind(
        cls,
        method,
        singletonNames,
      );
      const singleScalarArgVoidKind = directSingleScalarArgVoidMethodKind(
        cls,
        method,
        singletonNames,
      );
      const fixedVarargStringNameReturnKind =
        directFixedVarargStringNameMethodReturnKind(cls, method, singletonNames);
      const twoScalarArgVoidKinds = directTwoScalarArgVoidMethodKinds(
        cls,
        method,
        singletonNames,
      );
      const twoScalarArgScalarReturnKinds =
        directTwoScalarArgScalarReturnMethodKinds(
          cls,
          method,
          singletonNames,
        );
      const multiScalarKinds = directMultiScalarMethodKinds(
        cls,
        method,
        singletonNames,
      );
      if (supportsGeneratedDirectRequiredObjectMethod(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      )) {
        lines.push(`${emitDirectRequiredObjectMethodThunkSignature(cls, method)};`);
        lines.push("");
      }
      if (supportsGeneratedDirectDestructiveMethod(cls, method, singletonNames)) {
        lines.push(`${emitDirectDestructiveMethodThunkSignature(cls, method)};`);
        lines.push("");
      }
      if (zeroArgScalarKind !== null) {
        lines.push(`${emitDirectZeroArgScalarMethodThunkSignature(cls, method, zeroArgScalarKind)};`);
        lines.push("");
      }
      if (singleScalarArgVoidKind !== null) {
        lines.push(`${emitDirectSingleScalarArgVoidMethodThunkSignature(cls, method, singleScalarArgVoidKind)};`);
        lines.push("");
      }
      if (fixedVarargStringNameReturnKind !== null) {
        lines.push(`${emitDirectFixedVarargStringNameMethodThunkSignature(cls, method, fixedVarargStringNameReturnKind)};`);
        lines.push("");
      }
      if (twoScalarArgVoidKinds !== null) {
        lines.push(`${emitDirectTwoScalarArgVoidMethodThunkSignature(cls, method)};`);
        lines.push("");
      }
      if (twoScalarArgScalarReturnKinds !== null) {
        lines.push(`${emitDirectTwoScalarArgScalarReturnMethodThunkSignature(cls, method)};`);
        lines.push("");
      }
      if (multiScalarKinds !== null) {
        lines.push(`${multiScalarKinds.returnKind === "void"
          ? emitDirectMultiScalarArgVoidMethodThunkSignature(cls, method)
          : emitDirectMultiScalarArgScalarReturnMethodThunkSignature(cls, method)};`);
        lines.push("");
      }
      if (activeNativeMethodSpecs.has(nativeMethodKey(cls, method))) {
        lines.push("#if !defined(GODOTTSX_WITH_V8)");
      }
      lines.push(`${emitThunkSignature(cls, method)};`);
      if (activeNativeMethodSpecs.has(nativeMethodKey(cls, method))) {
        lines.push("#endif");
      }
      lines.push("");
    }
    for (const property of cls.properties) {
      const scalarKind = directScalarPropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const flatValueKind = directFlatValuePropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const nativeVariantAccessor = supportsDirectNativeVariantPropertyAccessor(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      if (scalarKind !== "GodotTSXTypedScalarKind::NONE") {
        lines.push(`${emitScalarPropertyThunkSignature(cls, property, "get")};`);
        lines.push("");
        if (!isReadonlyProperty(property)) {
          lines.push(`${emitScalarPropertyThunkSignature(cls, property, "set")};`);
          lines.push("");
        }
      }
      if (flatValueKind !== "GodotTSXTypedFlatValueKind::NONE") {
        lines.push(`${emitFlatPropertyThunkSignature(cls, property, "get")};`);
        lines.push("");
        if (!isReadonlyProperty(property)) {
          lines.push(`${emitFlatPropertyThunkSignature(cls, property, "set")};`);
          lines.push("");
        }
      }
      if (nativeVariantAccessor) {
        lines.push(`${emitNativeVariantPropertyThunkSignature(cls, property, "get")};`);
        lines.push("");
        if (!isReadonlyProperty(property)) {
          lines.push(`${emitNativeVariantPropertyThunkSignature(cls, property, "set")};`);
          lines.push("");
        }
      }
      lines.push(`${emitPropertyThunkSignature(cls, property, "get")};`);
      lines.push("");
      if (!isReadonlyProperty(property)) {
        lines.push(`${emitPropertyThunkSignature(cls, property, "set")};`);
        lines.push("");
      }
    }
  }
  if (classes.some((cls) => cls.signals.length > 0)) {
    lines.push(`${emitSignalThunkSignature()};`);
    lines.push("");
    lines.push(`${emitSignalThunkSignature(true)};`);
    lines.push("");
  }

  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

function generatedMethodDisposalMode(className, methodName) {
  const mode = methodDisposalModes.get(`${className}.${methodName}`);
  if (mode === undefined) return "GodotTSXTypedDisposalMode::NONE";
  if (mode === "deferred-queue-free") {
    return "GodotTSXTypedDisposalMode::DEFERRED_QUEUE_FREE";
  }
  throw new Error(`Unsupported method disposal mode '${mode}' for ${className}.${methodName}.`);
}

function isGodotStaticMethod(method) {
  return method.isStatic === true || method.is_static === true;
}

function hasEngineTypedInstanceMethodSemantics(method) {
  return !isGodotStaticMethod(method) &&
    !method.isVararg && !method.is_vararg &&
    !isVirtualMethod(method) &&
    !String(method.name || "").startsWith("_") &&
    getArguments(method).length <= 14 &&
    Number.isInteger(method.hash) && method.hash > 0;
}

function hasEngineTypedStaticMethodSemantics(method) {
  return isGodotStaticMethod(method) &&
    !method.isVararg && !method.is_vararg &&
    !isVirtualMethod(method) &&
    !String(method.name || "").startsWith("_") &&
    getArguments(method).length <= 14 &&
    Number.isInteger(method.hash) && method.hash > 0;
}

function supportsGeneratedDirectRequiredObjectMethod(
  cls,
  method,
  singletonNames,
  exposedClassNames,
) {
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      getReturnType(method) !== "void" ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE") {
    return false;
  }
  const args = getArguments(method);
  const requiredArgs = requiredArgumentCount(method, `${cls.name}.${method.name}`);
  if (requiredArgs <= 0 || !Number.isInteger(method.hash) || method.hash <= 0) return false;
  const requiredObjectsSupported = args.slice(0, requiredArgs).every((arg) => {
    const type = normalizeType(arg.type);
    return exposedClassNames.has(type) && !isRefCountedClass(type);
  });
  return requiredObjectsSupported &&
    args.slice(requiredArgs).every((arg) => supportsDirectWrapperDefaultArgument(normalizeType(arg.type)));
}

function supportsGeneratedDirectDestructiveMethod(cls, method, singletonNames) {
  return !isSingletonClass(cls, singletonNames) &&
    hasEngineTypedInstanceMethodSemantics(method) &&
    getReturnType(method) === "void" &&
    requiredArgumentCount(method, `${cls.name}.${method.name}`) === 0 &&
    getArguments(method).length === 0 &&
    generatedMethodDisposalMode(cls.name, method.name) !==
      "GodotTSXTypedDisposalMode::NONE";
}

function directZeroArgScalarMethodKind(cls, method, singletonNames) {
  const args = getArguments(method);
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 0 ||
      !args.every((arg) => supportsDirectWrapperDefaultArgument(normalizeType(arg.type))) ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  return engineTypedScalarKind(getReturnType(method));
}

function directSingleScalarArgVoidMethodKind(cls, method, singletonNames) {
  const args = getArguments(method);
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      getReturnType(method) !== "void" ||
      args.length !== 1 ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 1 ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const argType = normalizeType(args[0].type);
  return argType === "bool" || argType === "int" || argType === "float"
    ? argType
    : null;
}

function directFixedVarargStringNameMethodReturnKind(cls, method, singletonNames) {
  const args = getArguments(method);
  if (isSingletonClass(cls, singletonNames) ||
      isGodotStaticMethod(method) ||
      isVirtualMethod(method) ||
      method.name.startsWith("_") ||
      !(method.isVararg || method.is_vararg) ||
      args.length !== 1 ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 1 ||
      normalizeType(args[0].type) !== "StringName" ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const returnType = getReturnType(method);
  if (returnType === "void") return "void";
  return engineTypedScalarKind(returnType) === "int" ? "int" : null;
}

function engineTypedScalarKind(type) {
  const normalized = normalizeType(type);
  if (normalized === "bool") return "bool";
  if (normalized === "int" || isEnumType(normalized) || isBitfieldType(normalized)) {
    return "int";
  }
  if (normalized === "float") return "float";
  return null;
}

const ENGINE_TYPED_BASIC_VALUE_KINDS = new Map([
  ["String", "string"],
  ["StringName", "string_name"],
  ["NodePath", "node_path"],
  ["RID", "rid"],
  ["Callable", "callable"],
  ["Vector2", "vector2"],
  ["Vector2i", "vector2i"],
  ["Vector3", "vector3"],
  ["Vector3i", "vector3i"],
  ["Vector4", "vector4"],
  ["Vector4i", "vector4i"],
  ["Quaternion", "quaternion"],
  ["Plane", "plane"],
  ["Basis", "basis"],
  ["Transform2D", "transform2d"],
  ["Transform3D", "transform3d"],
  ["Rect2", "rect2"],
  ["Rect2i", "rect2i"],
  ["AABB", "aabb"],
  ["Color", "color"],
  ["Projection", "projection"],
]);

const ENGINE_TYPED_COMPLEX_CONTAINER_KINDS = new Map([
  ["Variant", "variant"],
  ["Array", "array"],
  ["Dictionary", "dictionary"],
  ["PackedByteArray", "packed_byte_array"],
  ["PackedInt32Array", "packed_int32_array"],
  ["PackedInt64Array", "packed_int64_array"],
  ["PackedFloat32Array", "packed_float32_array"],
  ["PackedFloat64Array", "packed_float64_array"],
  ["PackedStringArray", "packed_string_array"],
  ["PackedVector2Array", "packed_vector2_array"],
  ["PackedVector3Array", "packed_vector3_array"],
  ["PackedVector4Array", "packed_vector4_array"],
  ["PackedColorArray", "packed_color_array"],
]);

function engineTypedBasicValueKind(type) {
  return ENGINE_TYPED_BASIC_VALUE_KINDS.get(normalizeType(type)) ?? null;
}

function engineTypedComplexContainerDescription(type) {
  const normalized = normalizeType(type);
  const kind = ENGINE_TYPED_COMPLEX_CONTAINER_KINDS.get(normalized);
  if (kind) {
    return { kind, className: null, type: normalized, typeConstraint: null };
  }
  const arrayElementType = typedArrayElementType(normalized);
  if (arrayElementType !== null) {
    return {
      kind: "typed_array",
      className: null,
      type: normalized,
      typeConstraint: arrayElementType,
    };
  }
  const dictionaryDescriptor = typedDictionaryTypes(normalized);
  if (dictionaryDescriptor !== null) {
    return {
      kind: "typed_dictionary",
      className: null,
      type: normalized,
      typeConstraint: `${dictionaryDescriptor.keyType};${dictionaryDescriptor.valueType}`,
    };
  }
  return null;
}

function isEngineTypedComplexContainerType(type) {
  return engineTypedComplexContainerDescription(type) !== null;
}

function engineTypedObjectOrScalarKind(type, exposedClassNames) {
  const normalized = normalizeType(type);
  const scalarKind = engineTypedScalarKind(normalized);
  if (scalarKind !== null) {
    return { kind: scalarKind, className: null, type: normalized };
  }
  if (exposedClassNames.has(normalized)) {
    return { kind: "object", className: normalized, type: normalized };
  }
  return null;
}

function engineTypedClosedValueDescription(type, exposedClassNames) {
  const objectOrScalar = engineTypedObjectOrScalarKind(
    type,
    exposedClassNames,
  );
  if (objectOrScalar !== null) return objectOrScalar;
  const normalized = normalizeType(type);
  const basicKind = engineTypedBasicValueKind(normalized);
  if (basicKind !== null) {
    return {
      kind: basicKind,
      className: null,
      type: normalized,
      typeConstraint: null,
    };
  }
  return engineTypedComplexContainerDescription(normalized);
}

function engineTypedClosedMethodMetadata(
  cls,
  method,
  singletonNames,
  exposedClassNames,
) {
  const staticMethod = isGodotStaticMethod(method);
  const args = getArguments(method);
  const returnType = getReturnType(method);
  const returnValue = returnType === "void"
    ? {
        kind: "void",
        className: null,
        type: "void",
        typeConstraint: null,
      }
    : engineTypedClosedValueDescription(returnType, exposedClassNames);
  if (
    !(staticMethod
      ? hasEngineTypedStaticMethodSemantics(method)
      : hasEngineTypedInstanceMethodSemantics(method)) ||
    returnValue === null ||
    generatedMethodDisposalMode(cls.name, method.name) !==
      "GodotTSXTypedDisposalMode::NONE"
  ) {
    return null;
  }
  const argumentsMetadata = args.map((arg) =>
    engineTypedClosedValueDescription(arg.type, exposedClassNames));
  if (argumentsMetadata.some((argument) => argument === null)) return null;
  return {
    singleton: !staticMethod && isSingletonClass(cls, singletonNames),
    isStatic: staticMethod,
    arguments: argumentsMetadata,
    returnValue,
  };
}

function engineTypedObjectOrSingletonMethodMetadata(
  cls,
  method,
  singletonNames,
  exposedClassNames,
) {
  const args = getArguments(method);
  const singleton = isSingletonClass(cls, singletonNames);
  const returnType = getReturnType(method);
  const returnValue = returnType === "void"
    ? { kind: "void", className: null, type: "void" }
    : engineTypedObjectOrScalarKind(returnType, exposedClassNames);
  if (method.isStatic || method.is_static || method.isVararg || method.is_vararg ||
      args.length > 14 || returnValue === null ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const argumentsMetadata = args.map((arg) =>
    engineTypedObjectOrScalarKind(arg.type, exposedClassNames));
  if (argumentsMetadata.some((argument) => argument === null)) return null;
  const hasObjectArgument = argumentsMetadata.some(
    (argument) => argument.kind === "object",
  );
  const hasObjectReturn = returnValue.kind === "object";
  if (!singleton && !hasObjectArgument && !hasObjectReturn) return null;
  return {
    singleton,
    arguments: argumentsMetadata,
    returnValue,
    hasObjectArgument,
    hasObjectReturn,
  };
}

function engineTypedBasicValueMethodMetadata(
  cls,
  method,
  singletonNames,
  exposedClassNames,
) {
  const args = getArguments(method);
  const singleton = isSingletonClass(cls, singletonNames);
  const describe = (type) => {
    const existing = engineTypedObjectOrScalarKind(type, exposedClassNames);
    if (existing !== null) return existing;
    const normalized = normalizeType(type);
    const kind = engineTypedBasicValueKind(normalized);
    return kind === null
      ? null
      : { kind, className: null, type: normalized };
  };
  const returnType = getReturnType(method);
  const returnValue = returnType === "void"
    ? { kind: "void", className: null, type: "void" }
    : describe(returnType);
  if (method.isStatic || method.is_static || method.isVararg || method.is_vararg ||
      args.length > 14 || returnValue === null ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const argumentsMetadata = args.map((arg) => describe(arg.type));
  if (argumentsMetadata.some((argument) => argument === null)) return null;
  const hasBasicValueArgument = argumentsMetadata.some(
    (argument) => ENGINE_TYPED_BASIC_VALUE_KINDS.has(argument.type),
  );
  const hasBasicValueReturn = ENGINE_TYPED_BASIC_VALUE_KINDS.has(
    returnValue.type,
  );
  if (!hasBasicValueArgument && !hasBasicValueReturn) return null;
  return {
    singleton,
    arguments: argumentsMetadata,
    returnValue,
    hasBasicValueArgument,
    hasBasicValueReturn,
  };
}

function engineTypedComplexContainerMethodMetadata(
  cls,
  method,
  singletonNames,
  exposedClassNames,
) {
  const args = getArguments(method);
  const singleton = isSingletonClass(cls, singletonNames);
  const describe = (type) => {
    const objectOrScalar = engineTypedObjectOrScalarKind(
      type,
      exposedClassNames,
    );
    if (objectOrScalar !== null) return objectOrScalar;
    const normalized = normalizeType(type);
    const basicKind = engineTypedBasicValueKind(normalized);
    if (basicKind !== null) {
      return {
        kind: basicKind,
        className: null,
        type: normalized,
        typeConstraint: null,
      };
    }
    return engineTypedComplexContainerDescription(normalized);
  };
  const returnType = getReturnType(method);
  const returnValue = returnType === "void"
    ? {
        kind: "void",
        className: null,
        type: "void",
        typeConstraint: null,
      }
    : describe(returnType);
  if (
    method.isStatic || method.is_static || method.isVararg || method.is_vararg ||
    isVirtualMethod(method) || String(method.name || "").startsWith("_") ||
    args.length > 14 || returnValue === null ||
    generatedMethodDisposalMode(cls.name, method.name) !==
      "GodotTSXTypedDisposalMode::NONE" ||
    !Number.isInteger(method.hash) || method.hash <= 0
  ) {
    return null;
  }
  const argumentsMetadata = args.map((arg) => describe(arg.type));
  if (argumentsMetadata.some((argument) => argument === null)) return null;
  const hasComplexContainerArgument = argumentsMetadata.some((argument) =>
    isEngineTypedComplexContainerType(argument.type),
  );
  const hasComplexContainerReturn = isEngineTypedComplexContainerType(
    returnValue.type,
  );
  if (!hasComplexContainerArgument && !hasComplexContainerReturn) return null;
  return {
    singleton,
    arguments: argumentsMetadata,
    returnValue,
    hasComplexContainerArgument,
    hasComplexContainerReturn,
  };
}

function directTwoScalarArgVoidMethodKinds(cls, method, singletonNames) {
  const args = getArguments(method);
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      getReturnType(method) !== "void" ||
      args.length !== 2 ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 2 ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const kinds = args.map((arg) => engineTypedScalarKind(arg.type));
  return kinds.every((kind) => kind !== null) ? kinds : null;
}

function directTwoScalarArgScalarReturnMethodKinds(cls, method, singletonNames) {
  const args = getArguments(method);
  const returnKind = engineTypedScalarKind(getReturnType(method));
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      returnKind === null ||
      args.length !== 2 ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 2 ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const argumentKinds = args.map((arg) => engineTypedScalarKind(arg.type));
  return argumentKinds.every((kind) => kind !== null)
    ? { argumentKinds, returnKind }
    : null;
}

function directMultiScalarMethodKinds(cls, method, singletonNames) {
  const args = getArguments(method);
  const returnType = getReturnType(method);
  const returnKind = returnType === "void"
    ? "void"
    : engineTypedScalarKind(returnType);
  if (isSingletonClass(cls, singletonNames) ||
      !hasEngineTypedInstanceMethodSemantics(method) ||
      returnKind === null ||
      args.length < 3 ||
      args.length > 14 ||
      requiredArgumentCount(method, `${cls.name}.${method.name}`) !== args.length ||
      generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE" ||
      !Number.isInteger(method.hash) || method.hash <= 0) {
    return null;
  }
  const argumentKinds = args.map((arg) => engineTypedScalarKind(arg.type));
  return argumentKinds.every((kind) => kind !== null)
    ? { argumentKinds, returnKind }
    : null;
}

function engineTypedValueKindConstant(kind) {
  if (kind === "void") return "GODOTTSX_ENGINE_TYPED_VALUE_VOID";
  if (kind === "bool") return "GODOTTSX_ENGINE_TYPED_VALUE_BOOL";
  if (kind === "int") return "GODOTTSX_ENGINE_TYPED_VALUE_INT";
  if (kind === "float") return "GODOTTSX_ENGINE_TYPED_VALUE_FLOAT";
  if (kind === "object") return "GODOTTSX_ENGINE_TYPED_VALUE_OBJECT";
  const basicValueConstant = {
    string: "GODOTTSX_ENGINE_TYPED_VALUE_STRING",
    string_name: "GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME",
    node_path: "GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH",
    rid: "GODOTTSX_ENGINE_TYPED_VALUE_RID",
    callable: "GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE",
    vector2: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2",
    vector2i: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I",
    vector3: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3",
    vector3i: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I",
    vector4: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4",
    vector4i: "GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I",
    quaternion: "GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION",
    plane: "GODOTTSX_ENGINE_TYPED_VALUE_PLANE",
    basis: "GODOTTSX_ENGINE_TYPED_VALUE_BASIS",
    transform2d: "GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D",
    transform3d: "GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D",
    rect2: "GODOTTSX_ENGINE_TYPED_VALUE_RECT2",
    rect2i: "GODOTTSX_ENGINE_TYPED_VALUE_RECT2I",
    aabb: "GODOTTSX_ENGINE_TYPED_VALUE_AABB",
    color: "GODOTTSX_ENGINE_TYPED_VALUE_COLOR",
    projection: "GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION",
    variant: "GODOTTSX_ENGINE_TYPED_VALUE_VARIANT",
    array: "GODOTTSX_ENGINE_TYPED_VALUE_ARRAY",
    dictionary: "GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY",
    typed_array: "GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY",
    typed_dictionary: "GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY",
    packed_byte_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY",
    packed_int32_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY",
    packed_int64_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY",
    packed_float32_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY",
    packed_float64_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY",
    packed_string_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY",
    packed_vector2_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY",
    packed_vector3_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY",
    packed_vector4_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY",
    packed_color_array: "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY",
  }[kind];
  if (basicValueConstant) return basicValueConstant;
  throw new Error(`Unsupported Engine Typed Host value kind: ${kind}`);
}

function engineTypedObjectArgumentCarrier(type, value, index) {
  const cppType = godotCppClassName(type);
  const objectName = `engine_object_argument_${index}`;
  const pointerName = `engine_argument_${index}`;
  const valueExpression = isRefCountedClass(type)
    ? `${value}.is_valid() ? ${value}.ptr() : nullptr`
    : value;
  return {
    lines: [
      `  ${cppType} *${objectName} = ${valueExpression};`,
      `  const void *${pointerName} = ${objectName} == nullptr ? nullptr : static_cast<const void *>(&${objectName}->_owner);`,
    ],
    pointerName,
  };
}

function engineTypedBasicValueCarrier(argument, value, index) {
  const name = `engine_argument_${index}`;
  return {
    lines: [`  const ${cppArgType(argument.type)} ${name} = ${value};`],
    pointerName: `&${name}`,
  };
}

function engineTypedArgumentCarrier(argument, value, index) {
  if (argument.kind === "object") {
    return engineTypedObjectArgumentCarrier(argument.type, value, index);
  }
  if (argument.kind === "bool" || argument.kind === "int" ||
      argument.kind === "float") {
    const name = `engine_argument_${index}`;
    return {
      lines: [
        `  const ${rawScalarCarrierCppType(argument.kind)} ${name} = ${rawScalarCarrierExpression(argument.kind, value)};`,
      ],
      pointerName: `&${name}`,
    };
  }
  if (isEngineTypedComplexContainerType(argument.type)) {
    return { lines: [], pointerName: `&${value}` };
  }
  return engineTypedBasicValueCarrier(argument, value, index);
}

function emitEngineTypedMethodDescriptor(metadata) {
  const lines = [];
  if (metadata.arguments.length > 0) {
    lines.push("  static const uint32_t engine_argument_kinds[] = {");
    for (const argument of metadata.arguments) {
      lines.push(`      ${engineTypedValueKindConstant(argument.kind)},`);
    }
    lines.push("  };");
    lines.push("  static const char *engine_argument_class_names[] = {");
    for (const argument of metadata.arguments) {
      lines.push(`      ${argument.className === null ? "nullptr" : JSON.stringify(argument.className)},`);
    }
    lines.push("  };");
    lines.push("  static const char *engine_argument_type_constraints[] = {");
    for (const argument of metadata.arguments) {
      lines.push(`      ${argument.typeConstraint == null ? "nullptr" : JSON.stringify(argument.typeConstraint)},`);
    }
    lines.push("  };");
  }
  lines.push("  static const GodotTSXEngineTypedMethodDescriptorV1 engine_descriptor = {");
  lines.push("      uint32_t(sizeof(GodotTSXEngineTypedMethodDescriptorV1)),");
  lines.push(`      ${engineTypedValueKindConstant(metadata.returnValue.kind)},`);
  lines.push(`      ${metadata.arguments.length}u,`);
  lines.push(`      ${metadata.arguments.length > 0 ? "engine_argument_kinds" : "nullptr"},`);
  lines.push(`      ${metadata.returnValue.className === null ? "nullptr" : JSON.stringify(metadata.returnValue.className)},`);
  lines.push(`      ${metadata.arguments.length > 0 ? "engine_argument_class_names" : "nullptr"},`);
  lines.push(`      ${metadata.returnValue.typeConstraint == null ? "nullptr" : JSON.stringify(metadata.returnValue.typeConstraint)},`);
  lines.push(`      ${metadata.arguments.length > 0 ? "engine_argument_type_constraints" : "nullptr"},`);
  lines.push(`      ${metadata.isStatic ? "1" : "0"}, // is_static`);
  lines.push("      {}, // reserved");
  lines.push("  };");
  return lines;
}

function emitEngineHostAvailabilityLines(indent = "  ") {
  return [
    "#if GODOTTSX_DIRECT_GDEXTENSION_CALL",
    `${indent}static const bool engine_host_available = false;`,
    "#else",
    `${indent}static const bool engine_host_available = godottsx_engine_typed_host() != nullptr;`,
    "#endif",
  ];
}

function emitEngineTypedArgumentCarriers(
  metadata,
  values,
  rawObjectValues = false,
) {
  const lines = [];
  const pointerNames = [];
  for (let index = 0; index < metadata.arguments.length; index += 1) {
    const argument = metadata.arguments[index];
    const carrier = rawObjectValues && argument.kind === "object"
      ? {
          lines: [
            `  const void *engine_argument_${index} = static_cast<const void *>(&${values[index]});`,
          ],
          pointerName: `engine_argument_${index}`,
        }
      : engineTypedArgumentCarrier(argument, values[index], index);
    lines.push(...carrier.lines);
    pointerNames.push(carrier.pointerName);
  }
  if (pointerNames.length > 0) {
    lines.push(`  const void *engine_arguments[] = {${pointerNames.join(", ")}};`);
  }
  return lines;
}

function emitEngineTypedHostMethodCall(
  cls,
  method,
  metadata,
  decodedArguments,
  returnType,
  exposedClassNames,
  options = {},
) {
  const receiverExpression = options.receiverExpression ||
    (metadata.isStatic ? "nullptr" : "target->_owner");
  const rawObjectArguments = options.rawObjectArguments === true;
  const mutationLines = emitMutationStaging(
    getArguments(method),
    decodedArguments,
  );
  const lines = [
    ...emitEngineTypedMethodDescriptor(metadata),
    ...emitEngineHostAvailabilityLines(),
    "  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available",
    "      ? godottsx_resolve_engine_typed_method_descriptor(",
    `            "${cls.name}",`,
    `            "${method.name}",`,
    `            uint32_t(${method.hash}u),`,
    "            engine_descriptor)",
    "      : nullptr;",
    "  if (engine_host_available) {",
    "    if (engine_host_method == nullptr) {",
    "      return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);",
    "    }",
  ];
  lines.push(
    ...emitEngineTypedArgumentCarriers(
      metadata,
      decodedArguments,
      rawObjectArguments,
    ).map(
      (line) => `  ${line}`,
    ),
  );
  const argumentsExpression = metadata.arguments.length > 0
    ? "engine_arguments"
    : "nullptr";
  const returnKind = metadata.returnValue.kind;
  if (returnKind === "void") {
    lines.push(
      "    if (!godottsx_call_engine_typed_raw_ptrcall(",
      "            engine_host_method,",
      `            ${receiverExpression},`,
      `            ${argumentsExpression},`,
      "            nullptr)) {",
      "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
      "    }",
      ...mutationLines.map((line) => `  ${line}`),
      "    return GodotTSXTypedCallResult();",
      "  }",
    );
    return lines;
  }

  if (returnKind === "object") {
    const cppType = godotCppClassName(metadata.returnValue.type);
    lines.push(
      "    void *engine_return = nullptr;",
      "    if (!godottsx_call_engine_typed_raw_ptrcall(",
      "            engine_host_method,",
      `            ${receiverExpression},`,
      `            ${argumentsExpression},`,
      "            &engine_return)) {",
      "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
      "    }",
    );
    const engineObjectWrapperLines = [
      "    Object *engine_return_object = engine_return == nullptr",
      "        ? nullptr",
      "        : internal::get_object_instance_binding(",
      "              reinterpret_cast<GodotObject *>(engine_return));",
      "    if (engine_return != nullptr && engine_return_object == nullptr) {",
      "      return make_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);",
      "    }",
    ];
    if (isRefCountedClass(metadata.returnValue.type)) {
      lines.push(
        ...engineObjectWrapperLines,
        `    Ref<${cppType}> engine_return_ref = Ref<${cppType}>::_gde_internal_constructor(`,
        `        static_cast<${cppType} *>(engine_return_object));`,
        ...insertBeforeFinalReturn(
          emitReturnResult(
            returnType,
            exposedClassNames,
            "engine_return_ref",
          ),
          mutationLines,
        ).map((line) => `  ${line}`),
      );
    } else {
      lines.push(
        "#if defined(GODOTTSX_WITH_V8)",
        "    GodotTSXTypedReturnValue typed_return;",
        "    typed_return.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;",
        `    typed_return.typed = GodotTSXTypedValueCodec::encode_engine_object_pointer(JSB_CLASS_${cppSymbol(metadata.returnValue.type)}, engine_return);`,
        "    GodotTSXTypedCallResult result;",
        "    result.value = typed_return;",
        ...mutationLines.map((line) => `  ${line}`),
        "    return result;",
        "#else",
        ...engineObjectWrapperLines,
        `    ${cppType} *engine_return_typed = static_cast<${cppType} *>(engine_return_object);`,
        ...insertBeforeFinalReturn(
          emitReturnResult(
            returnType,
            exposedClassNames,
            "engine_return_typed",
          ),
          mutationLines,
        ).map((line) => `  ${line}`),
        "#endif",
      );
    }
    lines.push("  }");
    return lines;
  }

  if (ENGINE_TYPED_BASIC_VALUE_KINDS.has(metadata.returnValue.type) ||
      isEngineTypedComplexContainerType(metadata.returnValue.type)) {
    lines.push(
      `    ${engineTypedReturnCarrierCppType(metadata.returnValue, returnType)} engine_return{};`,
      "    if (!godottsx_call_engine_typed_raw_ptrcall(",
      "            engine_host_method,",
      `            ${receiverExpression},`,
      `            ${argumentsExpression},`,
      "            &engine_return)) {",
      "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
      "    }",
      ...insertBeforeFinalReturn(
        emitReturnResult(
          returnType,
          exposedClassNames,
          "engine_return",
        ),
        mutationLines,
      ).map((line) => `  ${line}`),
      "  }",
    );
    return lines;
  }

  lines.push(
    `    ${rawScalarCarrierCppType(returnKind)} engine_return{};`,
    "    if (!godottsx_call_engine_typed_raw_ptrcall(",
    "            engine_host_method,",
    `            ${receiverExpression},`,
    `            ${argumentsExpression},`,
    "            &engine_return)) {",
    "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
    "    }",
    ...insertBeforeFinalReturn(
      emitReturnResult(
        returnType,
        exposedClassNames,
        rawScalarTypedResultExpression(returnKind, "engine_return"),
      ),
      mutationLines,
    ).map((line) => `  ${line}`),
    "  }",
  );
  return lines;
}

function engineTypedReturnCarrierCppType(returnValue, semanticType) {
  // Godot PtrToArg<TypedArray/TypedDictionary>::EncodeT 规定输出使用基础容器。
  // 仅降低 Host 输出载体，逻辑 descriptor、输入转换及 fallback 保持原样。
  if (returnValue.kind === "typed_array") return "Array";
  if (returnValue.kind === "typed_dictionary") return "Dictionary";
  return cppReturnType(semanticType);
}

function engineTypedIgnoredReturnCarrier(method, metadata) {
  const kind = metadata.returnValue.kind;
  if (kind === "void") {
    return { lines: [], pointerName: "nullptr" };
  }
  if (kind === "object") {
    return {
      lines: ["    void *engine_ignored_return = nullptr;"],
      pointerName: "&engine_ignored_return",
    };
  }
  if (kind === "bool" || kind === "int" || kind === "float") {
    return {
      lines: [`    ${rawScalarCarrierCppType(kind)} engine_ignored_return{};`],
      pointerName: "&engine_ignored_return",
    };
  }
  return {
    lines: [`    ${engineTypedReturnCarrierCppType(metadata.returnValue, getReturnType(method))} engine_ignored_return{};`],
    pointerName: "&engine_ignored_return",
  };
}

function emitEngineTypedPropertyRawCall(
  cls,
  method,
  metadata,
  decodedArguments,
  returnCarrier,
  successLines,
  failureReturn,
  options = {},
) {
  const receiverExpression = options.receiverExpression || "target->_owner";
  const rawObjectArguments = options.rawObjectArguments === true;
  const lines = [
    ...emitEngineTypedMethodDescriptor(metadata),
    ...emitEngineHostAvailabilityLines(),
    "  static const GodotTSXEngineMethodHandleV1 engine_host_accessor = engine_host_available",
    "      ? godottsx_resolve_engine_typed_method_descriptor(",
    `            "${cls.name}",`,
    `            "${method.name}",`,
    `            uint32_t(${method.hash}u),`,
    "            engine_descriptor)",
    "      : nullptr;",
    "  if (engine_host_available) {",
    `    if (engine_host_accessor == nullptr) ${failureReturn}`,
  ];
  lines.push(
    ...emitEngineTypedArgumentCarriers(
      metadata,
      decodedArguments,
      rawObjectArguments,
    ).map(
      (line) => `  ${line}`,
    ),
    ...returnCarrier.lines,
  );
  lines.push(
    "    if (!godottsx_call_engine_typed_raw_ptrcall(",
    "            engine_host_accessor,",
    `            ${receiverExpression},`,
    `            ${metadata.arguments.length > 0 ? "engine_arguments" : "nullptr"},`,
    `            ${returnCarrier.pointerName})) ${failureReturn}`,
    ...successLines.map((line) => `    ${line}`),
    "  }",
  );
  return lines;
}

function rawScalarCarrierCppType(kind) {
  if (kind === "bool") return "uint8_t";
  if (kind === "int") return "int64_t";
  if (kind === "float") return "double";
  throw new Error(`Unsupported raw scalar carrier kind: ${kind}`);
}

function rawScalarFallbackExpression(type, kind, index) {
  const carrier = `*static_cast<const ${rawScalarCarrierCppType(kind)} *>(arguments[${index}])`;
  if (type === "bool") return `${carrier} != 0`;
  if (isEnumType(type)) return `static_cast<${cppArgType(type)}>(${carrier})`;
  if (isBitfieldType(type)) return `${cppArgType(type)}(${carrier})`;
  return carrier;
}

function rawScalarCarrierExpression(kind, value) {
  if (kind === "bool") return `${value} ? uint8_t(1) : uint8_t(0)`;
  return `static_cast<${rawScalarCarrierCppType(kind)}>(${value})`;
}

function rawScalarReturnFallbackExpression(kind, value) {
  if (kind === "bool") return `${value} ? uint8_t(1) : uint8_t(0)`;
  return `static_cast<${rawScalarCarrierCppType(kind)}>(${value})`;
}

function rawScalarTypedResultExpression(kind, value) {
  return kind === "bool" ? `${value} != 0` : value;
}

function v8FastScalarReturnCppType(method, returnKind) {
  if (returnKind === "bool") return "bool";
  if (returnKind === "float") return "double";
  if (returnKind !== "int") return null;
  const retType = normalizeType(getReturnType(method));
  // Non-bitfield Godot 4.6.2 enums are all strictly within int32_t bounds
  // (matching isV8FastSafeIntScalarPropertyGetter); keep bitfield::* and
  // int64/uint64/unqualified int on int64_t so BigInt precision is preserved.
  if (retType.startsWith("enum::")) return "int32_t";
  if (retType !== "int") return "int64_t";
  if (
    method.returnMeta === "int8" ||
    method.returnMeta === "int16" ||
    method.returnMeta === "int32"
  ) {
    return "int32_t";
  }
  if (
    method.returnMeta === "uint8" ||
    method.returnMeta === "uint16" ||
    method.returnMeta === "uint32" ||
    method.returnMeta === "char32"
  ) {
    return "uint32_t";
  }
  return "int64_t";
}

function v8FastMultiScalarReturnCppType(method, returnKind) {
  return returnKind === "void"
    ? "void"
    : v8FastScalarReturnCppType(method, returnKind);
}

function supportsDirectWrapperDefaultArgument(type) {
  return type === "bool" || type === "int" || type === "float" ||
    type === "Vector2i" || type === "Rect2i" || type.startsWith("enum::");
}

const NATIVE_DIRECT_VALUE_TYPES = new Set([
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Color",
  "Projection",
  "RID",
  ...packedArrayTypes,
]);

function isUnsafeNativeDirectType(type) {
  if (packedArrayTypes.has(type)) {
    return false;
  }
  return (
    /^enum::/.test(type) ||
    /^bitfield::/.test(type) ||
    /^typedarray::/i.test(type) ||
    /^(Array|Dictionary|Variant|Callable|Signal|Packed)/.test(type)
  );
}

function isEnumType(type) {
  return /^enum::/.test(type);
}

function isBitfieldType(type) {
  return /^bitfield::/.test(type);
}

function isIntegerLikeGodotFlagType(type) {
  return isEnumType(type) || isBitfieldType(type);
}

function scalarPropertyKind(type) {
  if (type === "bool") return "GodotTSXTypedScalarKind::BOOL";
  if (type === "int" || isIntegerLikeGodotFlagType(type)) {
    return "GodotTSXTypedScalarKind::INT";
  }
  if (type === "float") return "GodotTSXTypedScalarKind::FLOAT";
  return "GodotTSXTypedScalarKind::NONE";
}

function directScalarPropertyKind(
  cls,
  property,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  const path = propertyPath(
    cls,
    property,
    exposedClassNames,
    slowPathMembers,
    typedPathMembers,
  );
  if (
    path === "variant-slow-path" ||
    propertyHasTypedArrayContainer(property)
  ) {
    return "GodotTSXTypedScalarKind::NONE";
  }
  return scalarPropertyKind(effectivePropertyAccessorAbiType(cls, property));
}

const FLAT_VALUE_PROPERTY_KINDS = new Map([
  ["Vector2", "GodotTSXTypedFlatValueKind::VECTOR2"],
  ["Vector2i", "GodotTSXTypedFlatValueKind::VECTOR2I"],
  ["Vector3", "GodotTSXTypedFlatValueKind::VECTOR3"],
  ["Vector3i", "GodotTSXTypedFlatValueKind::VECTOR3I"],
  ["Vector4", "GodotTSXTypedFlatValueKind::VECTOR4"],
  ["Vector4i", "GodotTSXTypedFlatValueKind::VECTOR4I"],
  ["Quaternion", "GodotTSXTypedFlatValueKind::QUATERNION"],
  ["Plane", "GodotTSXTypedFlatValueKind::PLANE"],
  ["Basis", "GodotTSXTypedFlatValueKind::BASIS"],
  ["Transform2D", "GodotTSXTypedFlatValueKind::TRANSFORM2D"],
  ["Transform3D", "GodotTSXTypedFlatValueKind::TRANSFORM3D"],
  ["Rect2", "GodotTSXTypedFlatValueKind::RECT2"],
  ["Rect2i", "GodotTSXTypedFlatValueKind::RECT2I"],
  ["AABB", "GodotTSXTypedFlatValueKind::AABB"],
  ["Color", "GodotTSXTypedFlatValueKind::COLOR"],
  ["Projection", "GodotTSXTypedFlatValueKind::PROJECTION"],
]);

function directFlatValuePropertyKind(
  cls,
  property,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  const path = propertyPath(
    cls,
    property,
    exposedClassNames,
    slowPathMembers,
    typedPathMembers,
  );
  if (
    path === "variant-slow-path" ||
    propertyHasTypedArrayContainer(property)
  ) {
    return "GodotTSXTypedFlatValueKind::NONE";
  }
  return FLAT_VALUE_PROPERTY_KINDS.get(effectivePropertyAccessorAbiType(cls, property)) ||
    "GodotTSXTypedFlatValueKind::NONE";
}

function supportsDirectNativeVariantPropertyAccessor(
  cls,
  property,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  if (propertyPath(
    cls,
    property,
    exposedClassNames,
    slowPathMembers,
    typedPathMembers,
  ) === "variant-slow-path") {
    return false;
  }
  const type = effectivePropertyAccessorAbiType(cls, property);
  return type === "Variant" || isNativeContainerType(type);
}

function scalarPropertyGetterAssignment(type, expression) {
  if (type === "bool") {
    return `  out_value.bool_value = static_cast<bool>(${expression});`;
  }
  if (type === "int" || isIntegerLikeGodotFlagType(type)) {
    return `  out_value.int_value = static_cast<int64_t>(${expression});`;
  }
  if (type === "float") {
    return `  out_value.float_value = static_cast<double>(${expression});`;
  }
  throw new Error(`Unsupported scalar property getter type: ${type}`);
}

function scalarPropertySetterExpression(type) {
  if (type === "bool") return "value.bool_value";
  if (type === "int") return "value.int_value";
  if (isEnumType(type)) {
    return `static_cast<${cppArgType(type)}>(value.int_value)`;
  }
  if (isBitfieldType(type)) {
    return `${cppArgType(type)}(value.int_value)`;
  }
  if (type === "float") return "value.float_value";
  throw new Error(`Unsupported scalar property setter type: ${type}`);
}

function engineTypedScalarPropertyMetadata(scalarKind) {
  if (scalarKind === "GodotTSXTypedScalarKind::BOOL") {
    return {
      valueField: "bool_value",
      getterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN",
      getterCall: "godottsx_call_engine_typed_bool_return",
      setterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_DISCARD",
      setterCall: "godottsx_call_engine_typed_bool_arg_discard",
      reportKind: "bool",
    };
  }
  if (scalarKind === "GodotTSXTypedScalarKind::INT") {
    return {
      valueField: "int_value",
      getterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN",
      getterCall: "godottsx_call_engine_typed_int_return",
      setterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_DISCARD",
      setterCall: "godottsx_call_engine_typed_int_arg_discard",
      reportKind: "int",
    };
  }
  if (scalarKind === "GodotTSXTypedScalarKind::FLOAT") {
    return {
      valueField: "float_value",
      getterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN",
      getterCall: "godottsx_call_engine_typed_float_return",
      setterSignature: "GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_DISCARD",
      setterCall: "godottsx_call_engine_typed_float_arg_discard",
      reportKind: "float",
    };
  }
  throw new Error(`Unsupported engine typed scalar property kind: ${scalarKind}`);
}

function findEngineTypedAccessorMethod(cls, property, operation) {
  const methodName = operation === "get"
    ? propertyGetterName(property)
    : propertySetterName(property);
  let currentName = cls.name;
  const visited = new Set();
  let method = null;
  while (currentName && !visited.has(currentName)) {
    visited.add(currentName);
    const current = activeApiClassesByName.get(currentName);
    method = current ? findClassMethod(current, methodName) : null;
    if (method) break;
    currentName = activeInheritsByClassName.get(currentName) || null;
  }
  return method && Number.isInteger(method.hash) && method.hash > 0 ? method : null;
}

function engineTypedPropertyAccessorMetadata(
  cls,
  property,
  operation,
  singletonNames,
  exposedClassNames,
) {
  const method = findEngineTypedAccessorMethod(cls, property, operation);
  if (method === null) return null;
  const metadata = engineTypedClosedMethodMetadata(
    cls,
    method,
    singletonNames,
    exposedClassNames,
  );
  return metadata === null ? null : { method, metadata };
}

function isSupportedNativeDirectArgumentType(type) {
  if (type === "Callable") {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (NATIVE_DIRECT_VALUE_TYPES.has(type) || activeInheritsByClassName.has(type)) && !isUnsafeNativeDirectType(type);
}

function isSupportedNativeDirectReturnType(type) {
  if (type === "Callable") {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    type === "void" ||
    ((NATIVE_DIRECT_VALUE_TYPES.has(type) || activeInheritsByClassName.has(type)) && !isUnsafeNativeDirectType(type))
  );
}

function isSupportedNativeDirectPropertyType(type) {
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (NATIVE_DIRECT_VALUE_TYPES.has(type) || activeInheritsByClassName.has(type)) && !isUnsafeNativeDirectType(type);
}

function isVirtualMethod(method) {
  return method.isVirtual === true || method.is_virtual === true;
}

function isSafeAccessorMethod(method) {
  return method && !method.name.startsWith("_") && !method.isVararg && !method.is_vararg && !isVirtualMethod(method);
}

function findClassMethod(cls, methodName) {
  return (cls.methods || []).find((method) => method.name === methodName);
}

function findClassMethodInHierarchy(cls, methodName) {
  let current = cls;
  const visited = new Set();
  while (current && !visited.has(current.name)) {
    visited.add(current.name);
    const method = findClassMethod(current, methodName);
    if (method) {
      return method;
    }
    current = activeApiClassesByName.get(current.inherits) || null;
  }
  return null;
}

function isIntegerAbiCompatibleType(a, b) {
  const left = normalizeType(a);
  const right = normalizeType(b);
  if (left === right) return true;
  return (left === "int" && isIntegerLikeGodotFlagType(right)) || (isIntegerLikeGodotFlagType(left) && right === "int");
}

function isStringLikeAbiType(type) {
  const normalized = normalizeType(type);
  return normalized === "String" || normalized === "StringName" || normalized === "NodePath";
}

function isObjectClassType(type) {
  return activeInheritsByClassName.has(normalizeType(type));
}

function isClassInheritanceCompatible(actual, declared) {
  const actualType = normalizeType(actual);
  const declaredType = normalizeType(declared);
  return (
    actualType === declaredType ||
    isClassOrDescendant(actualType, declaredType, activeInheritsByClassName) ||
    isClassOrDescendant(declaredType, actualType, activeInheritsByClassName)
  );
}

function isAccessorAbiCompatibleType(actual, expected) {
  if (isIntegerAbiCompatibleType(actual, expected)) {
    return true;
  }
  return isStringLikeAbiType(actual) && isStringLikeAbiType(expected);
}

function isReadonlyAccessorAbiCompatibleType(actual, expected) {
  return (
    normalizeType(actual) === normalizeType(expected) ||
    isAccessorAbiCompatibleType(actual, expected) ||
    (isObjectClassType(actual) && isObjectClassType(expected) && isClassInheritanceCompatible(actual, expected))
  );
}

function hasNativeDirectPropertyAccessorProof(cls, property) {
  const propertyType = normalizeType(property.type);
  if (!isSupportedNativeDirectPropertyType(propertyType)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const getterOk =
    isSafeAccessorMethod(getter) &&
    getArguments(getter).length === 0 &&
    isIntegerAbiCompatibleType(getReturnType(getter), propertyType);
  const setterOk =
    isSafeAccessorMethod(setter) &&
    getArguments(setter).length === 1 &&
    isIntegerAbiCompatibleType(normalizeType(getArguments(setter)[0].type), propertyType) &&
    (getReturnType(setter) === "void" || getReturnType(setter) === "Nil");
  return getterOk && setterOk;
}

function isIgnorablePropertySetterReturnType(type) {
  const normalized = normalizeType(type);
  return normalized === "enum::Error" || normalized === "bool";
}

function hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property) {
  const propertyType = normalizeType(property.type);
  if (hasIndexedPropertyAccessor(property) || !isSupportedNativeDirectPropertyType(propertyType)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter)) {
    return false;
  }
  const setterArgs = getArguments(setter);
  return (
    getArguments(getter).length === 0 &&
    setterArgs.length === 1 &&
    isIntegerAbiCompatibleType(getReturnType(getter), propertyType) &&
    isIntegerAbiCompatibleType(normalizeType(setterArgs[0].type), propertyType) &&
    isIgnorablePropertySetterReturnType(getReturnType(setter))
  );
}

function hasNativeDirectCompatiblePropertyAccessorProof(cls, property) {
  const propertyType = normalizeType(property.type);
  if (!isSupportedNativeDirectPropertyType(propertyType)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter)) {
    return false;
  }
  const setterArgs = getArguments(setter);
  if (setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getReturnType(getter);
  const setterValueType = normalizeType(setterArgs[0].type);
  if (getterReturnType === propertyType && setterValueType === propertyType) {
    return false;
  }
  return (
    getArguments(getter).length === 0 &&
    getterReturnType === setterValueType &&
    isStringLikeAbiType(getterReturnType) &&
    isStringLikeAbiType(setterValueType) &&
    isStringLikeAbiType(propertyType) &&
    isAccessorAbiCompatibleType(getterReturnType, propertyType) &&
    isAccessorAbiCompatibleType(setterValueType, propertyType) &&
    (getReturnType(setter) === "void" || getReturnType(setter) === "Nil")
  );
}

function hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property) {
  const propertyType = normalizeType(property.type);
  if (hasIndexedPropertyAccessor(property) || !isObjectClassType(propertyType)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter)) {
    return false;
  }
  const setterArgs = getArguments(setter);
  if (setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getReturnType(getter);
  const setterValueType = normalizeType(setterArgs[0].type);
  return (
    getArguments(getter).length === 0 &&
    getterReturnType === setterValueType &&
    isObjectClassType(getterReturnType) &&
    isObjectClassType(setterValueType) &&
    isClassInheritanceCompatible(getterReturnType, propertyType) &&
    (getReturnType(setter) === "void" || getReturnType(setter) === "Nil")
  );
}

function hasNativeDirectReadonlyPropertyAccessorProof(cls, property) {
  if (hasIndexedPropertyAccessor(property) || !isReadonlyProperty(property)) {
    return false;
  }
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const getterReturnType = getter ? getReturnType(getter) : "";
  return (
    isSafeAccessorMethod(getter) &&
    getArguments(getter).length === 0 &&
    isSupportedNativeDirectPropertyType(getterReturnType) &&
    isReadonlyAccessorAbiCompatibleType(getterReturnType, property.type)
  );
}

function hasIndexedPropertyAccessor(property) {
  return Number.isInteger(property && property.index);
}

function isIndexedAccessorIndexType(type) {
  const normalized = normalizeType(type);
  return normalized === "int" || isIntegerLikeGodotFlagType(normalized);
}

function isSupportedCompletePropertyAccessorType(type) {
  const normalized = normalizeType(type);
  return (
    normalized !== "void" &&
    normalized !== "Nil" &&
    (isSupportedNativeDirectPropertyType(normalized) ||
      normalized === "Callable" ||
      isEngineTypedComplexContainerType(normalized) ||
      activeInheritsByClassName.has(normalized))
  );
}

function hasNativeDirectCompletePropertyAccessorProof(cls, property) {
  const indexed = hasIndexedPropertyAccessor(property);
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = hasPropertySetter(property)
    ? findClassMethodInHierarchy(cls, propertySetterName(property))
    : null;
  const getterArgs = getter ? getArguments(getter) : [];
  const setterArgs = setter ? getArguments(setter) : [];
  const getterReturnType = getter ? getReturnType(getter) : "void";
  const setterValueType = setterArgs[indexed ? 1 : 0]
    ? normalizeType(setterArgs[indexed ? 1 : 0].type)
    : "void";
  const getterOk =
    isSafeAccessorMethod(getter) &&
    getterArgs.length === (indexed ? 1 : 0) &&
    (!indexed || isIndexedAccessorIndexType(getterArgs[0].type)) &&
    isSupportedCompletePropertyAccessorType(getterReturnType);
  if (!getterOk) {
    return false;
  }
  if (!hasPropertySetter(property)) {
    return true;
  }
  return (
    isSafeAccessorMethod(setter) &&
    setterArgs.length === (indexed ? 2 : 1) &&
    (!indexed || isIndexedAccessorIndexType(setterArgs[0].type)) &&
    setterValueType === getterReturnType &&
    isSupportedCompletePropertyAccessorType(setterValueType) &&
    (getReturnType(setter) === "void" ||
      getReturnType(setter) === "Nil" ||
      isIgnorablePropertySetterReturnType(getReturnType(setter)))
  );
}

function effectivePropertyTypedType(cls, property) {
  const propertyType = normalizeType(property.type);
  const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
  const setter = findClassMethodInHierarchy(cls, propertySetterName(property));
  const getterReturnType = getter ? getReturnType(getter) : propertyType;
  const setterValueIndex = hasIndexedPropertyAccessor(property) ? 1 : 0;
  const setterValueType = setter && getArguments(setter)[setterValueIndex]
    ? normalizeType(getArguments(setter)[setterValueIndex].type)
    : propertyType;

  if (
    propertyType === "int" &&
    isIntegerLikeGodotFlagType(getterReturnType) &&
    getterReturnType === setterValueType &&
    (hasNativeDirectPropertyAccessorProof(cls, property) ||
      hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property))
  ) {
    return getterReturnType;
  }

  return propertyType;
}

function effectivePropertyAccessorAbiType(cls, property) {
  if (hasNativeDirectCompletePropertyAccessorProof(cls, property)) {
    return getReturnType(
      findClassMethodInHierarchy(cls, propertyGetterName(property)),
    );
  }
  if (
    hasNativeDirectReadonlyPropertyAccessorProof(cls, property) ||
    hasNativeDirectCompatiblePropertyAccessorProof(cls, property) ||
    hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property)
  ) {
    const getter = findClassMethodInHierarchy(cls, propertyGetterName(property));
    return getReturnType(getter);
  }
  return effectivePropertyTypedType(cls, property);
}

function isNativeDirectMethod(cls, method, exposedClassNames) {
  const key = memberKey(cls, method);
  if (objectReturningVariantMethods.has(key)) {
    return !method.isVararg && !method.is_vararg && getArguments(method).length === 0;
  }
  void exposedClassNames;
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || isVirtualMethod(method)) {
    return false;
  }
  return (
    getArguments(method).every((arg) => isSupportedNativeDirectArgumentType(normalizeType(arg.type))) &&
    isSupportedNativeDirectReturnType(getReturnType(method))
  );
}

function isNativeDirectProperty(cls, property) {
  return (
    hasNativeDirectPropertyAccessorProof(cls, property) ||
    hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property) ||
    hasNativeDirectCompatiblePropertyAccessorProof(cls, property) ||
    hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property) ||
    hasNativeDirectReadonlyPropertyAccessorProof(cls, property) ||
    hasNativeDirectCompletePropertyAccessorProof(cls, property)
  );
}

function memberKey(cls, member) {
  return `${cls.name}.${member.name}`;
}

function signalPath(cls, signal, slowPathMembers, typedPathMembers = null) {
  const key = memberKey(cls, signal);
  if (typedPathMembers) {
    return typedPathMembers.has(key) ? "typed-fast-path" : "variant-slow-path";
  }
  return slowPathMembers.has(key) ? "variant-slow-path" : "typed-fast-path";
}

function methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers = null) {
  const key = memberKey(cls, method);
  if (typedPathMembers) {
    return typedPathMembers.has(key) ? "typed-fast-path" : "variant-slow-path";
  }
  if (slowPathMembers.has(key)) {
    return "variant-slow-path";
  }
  return isNativeDirectMethod(cls, method, exposedClassNames) ? "typed-fast-path" : "variant-slow-path";
}

function propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers = null) {
  void exposedClassNames;
  const key = memberKey(cls, property);
  if (typedPathMembers) {
    return typedPathMembers.has(key) ? "typed-fast-path" : "variant-slow-path";
  }
  if (slowPathMembers.has(key)) {
    return "variant-slow-path";
  }
  return isNativeDirectProperty(cls, property) ? "typed-fast-path" : "variant-slow-path";
}

function countMemberPaths(classes, exposure, exposedClassNames) {
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  let typedFastPathMembers = 0;
  let variantSlowPathMembers = 0;
  const unsupportedMembers = Array.isArray(exposure.unsupportedMembers) ? exposure.unsupportedMembers : [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      if (methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers) === "variant-slow-path") {
        variantSlowPathMembers += 1;
      } else {
        typedFastPathMembers += 1;
      }
    }
    for (const property of cls.properties) {
      if (propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers) === "variant-slow-path") {
        variantSlowPathMembers += 1;
      } else {
        typedFastPathMembers += 1;
      }
    }
    for (const signal of cls.signals) {
      if (signalPath(cls, signal, slowPathMembers, typedPathMembers) === "variant-slow-path") {
        variantSlowPathMembers += 1;
      } else {
        typedFastPathMembers += 1;
      }
    }
  }
  return { typedFastPathMembers, variantSlowPathMembers, unsupportedMembers };
}

function collectMemberPathLists(classes, exposure, exposedClassNames) {
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const typedFastPathMembers = [];
  const variantSlowPathMembers = [];
  const push = (path, member) => {
    if (path === "variant-slow-path") {
      variantSlowPathMembers.push(member);
    } else {
      typedFastPathMembers.push(member);
    }
  };

  for (const cls of classes) {
    for (const method of cls.methods) {
      push(methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers), memberKey(cls, method));
    }
    for (const property of cls.properties) {
      push(propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers), memberKey(cls, property));
    }
    for (const signal of cls.signals) {
      push(signalPath(cls, signal, slowPathMembers, typedPathMembers), memberKey(cls, signal));
    }
  }

  return {
    typedFastPathMembers: typedFastPathMembers.sort(),
    variantSlowPathMembers: variantSlowPathMembers.sort(),
  };
}

function cppArgType(type) {
  if (hasTypedArrayContainerType(type)) {
    return typedArrayCppType(type);
  }
  if (typedDictionaryTypes(type) !== null) {
    return typedDictionaryCppType(type);
  }
  if (isEnumType(type)) {
    return cppEnumType(type);
  }
  if (isBitfieldType(type)) {
    return `BitField<${cppEnumType(type)}>`;
  }
  switch (type) {
    case "bool":
      return "bool";
    case "int":
      return "int64_t";
    case "float":
      return "double";
    case "String":
      return "String";
    case "StringName":
      return "StringName";
    case "NodePath":
      return "NodePath";
    case "Vector2":
      return "Vector2";
    case "Vector2i":
      return "Vector2i";
    case "Vector3":
      return "Vector3";
    case "Vector3i":
      return "Vector3i";
    case "Vector4":
      return "Vector4";
    case "Vector4i":
      return "Vector4i";
    case "Quaternion":
      return "Quaternion";
    case "Plane":
      return "Plane";
    case "Basis":
      return "Basis";
    case "Transform2D":
      return "Transform2D";
    case "Transform3D":
      return "Transform3D";
    case "Rect2":
      return "Rect2";
    case "Rect2i":
      return "Rect2i";
    case "AABB":
      return "AABB";
    case "Color":
      return "Color";
    case "Projection":
      return "Projection";
    case "RID":
      return "RID";
    case "Variant":
      return "Variant";
    case "Array":
      return "Array";
    case "Dictionary":
      return "Dictionary";
    case "Callable":
      return "Callable";
    case "PackedByteArray":
      return "PackedByteArray";
    case "PackedInt32Array":
      return "PackedInt32Array";
    case "PackedInt64Array":
      return "PackedInt64Array";
    case "PackedFloat32Array":
      return "PackedFloat32Array";
    case "PackedFloat64Array":
      return "PackedFloat64Array";
    case "PackedStringArray":
      return "PackedStringArray";
    case "PackedVector2Array":
      return "PackedVector2Array";
    case "PackedVector3Array":
      return "PackedVector3Array";
    case "PackedVector4Array":
      return "PackedVector4Array";
    case "PackedColorArray":
      return "PackedColorArray";
    default:
      return `${godotCppClassName(type)} *`;
  }
}

function cppReturnType(type) {
  if (hasTypedArrayContainerType(type)) {
    return typedArrayCppType(type);
  }
  if (typedDictionaryTypes(type) !== null) {
    return typedDictionaryCppType(type);
  }
  if (isEnumType(type)) {
    return cppEnumType(type);
  }
  if (isBitfieldType(type)) {
    return `BitField<${cppEnumType(type)}>`;
  }
  switch (type) {
    case "void":
      return "void";
    case "bool":
      return "bool";
    case "int":
      return "int64_t";
    case "float":
      return "double";
    case "String":
      return "String";
    case "StringName":
      return "StringName";
    case "NodePath":
      return "NodePath";
    case "Vector2":
      return "Vector2";
    case "Vector2i":
      return "Vector2i";
    case "Vector3":
      return "Vector3";
    case "Vector3i":
      return "Vector3i";
    case "Vector4":
      return "Vector4";
    case "Vector4i":
      return "Vector4i";
    case "Quaternion":
      return "Quaternion";
    case "Plane":
      return "Plane";
    case "Basis":
      return "Basis";
    case "Transform2D":
      return "Transform2D";
    case "Transform3D":
      return "Transform3D";
    case "Rect2":
      return "Rect2";
    case "Rect2i":
      return "Rect2i";
    case "AABB":
      return "AABB";
    case "Color":
      return "Color";
    case "Projection":
      return "Projection";
    case "RID":
      return "RID";
    case "Variant":
      return "Variant";
    case "Array":
      return "Array";
    case "Dictionary":
      return "Dictionary";
    case "Callable":
      return "Callable";
    case "PackedByteArray":
      return "PackedByteArray";
    case "PackedInt32Array":
      return "PackedInt32Array";
    case "PackedInt64Array":
      return "PackedInt64Array";
    case "PackedFloat32Array":
      return "PackedFloat32Array";
    case "PackedFloat64Array":
      return "PackedFloat64Array";
    case "PackedStringArray":
      return "PackedStringArray";
    case "PackedVector2Array":
      return "PackedVector2Array";
    case "PackedVector3Array":
      return "PackedVector3Array";
    case "PackedVector4Array":
      return "PackedVector4Array";
    case "PackedColorArray":
      return "PackedColorArray";
    default:
      if (isRefCountedClass(type)) {
        return `Ref<${godotCppClassName(type)}>`;
      }
      return `${godotCppClassName(type)} *`;
  }
}

function cppEnumType(type) {
  const enumPath = type.replace(/^(?:enum|bitfield)::/, "");
  const [className, ...enumParts] = enumPath.split(".");
  if (enumParts.length === 0) {
    return enumPath.replace(/\./g, "::");
  }
  return [godotCppClassName(className), ...enumParts].join("::");
}

function cppVariableDeclaration(cppType, name) {
  if (cppType.endsWith(" *")) {
    return `${cppType}${name};`;
  }
  return `${cppType} ${name};`;
}

function cppInitializedDeclaration(cppType, name, expression) {
  if (cppType.endsWith(" *")) {
    return `${cppType}${name} = ${expression};`;
  }
  return `${cppType} ${name} = ${expression};`;
}

function cppDefaultArgumentExpression(arg, context) {
  const type = normalizeType(arg.type);
  const cppType = cppArgType(type);
  const raw = godotDefaultValue(arg);
  if (raw === undefined) {
    throw new Error(`Missing Godot default value: ${context}.`);
  }
  if (raw === "null") {
    if (type === "Variant") return "Variant()";
    if (cppType.endsWith(" *")) return "nullptr";
    throw new Error(`Unsupported Godot default value '${raw}' for ${type}: ${context}.`);
  }
  if (raw === "[]" || raw === "{}" || /^Array\[[^\]]+\]\(\[\]\)$/.test(raw)) {
    return `${cppType}()`;
  }
  if (raw === "true" || raw === "false") {
    if (type !== "bool") throw new Error(`Unsupported Godot default value '${raw}' for ${type}: ${context}.`);
    return raw;
  }
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    if (isEnumType(type)) return `static_cast<${cppType}>(${raw})`;
    if (isBitfieldType(type)) return `${cppType}(${raw})`;
    if (type === "int") return `int64_t(${raw})`;
    if (type === "float") return `double(${raw})`;
    if (type === "Variant") return `Variant(int64_t(${raw}))`;
    throw new Error(`Unsupported Godot default value '${raw}' for ${type}: ${context}.`);
  }
  if (/^&?"(?:[^"\\]|\\.)*"$/.test(raw)) {
    const encoded = raw.startsWith("&") ? raw.slice(1) : raw;
    if (type === "String") return `String(${encoded})`;
    if (type === "StringName") return `StringName(${encoded})`;
    if (type === "NodePath") return `NodePath(${encoded})`;
    throw new Error(`Unsupported Godot default value '${raw}' for ${type}: ${context}.`);
  }
  const constructor = /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/.exec(raw);
  if (constructor) {
    const constructorName = constructor[1];
    const constructorArgs = constructor[2];
    const allowedNames = new Set([type, cppType.replace(/ \*$/, "")]);
    if (constructorName === "Callable" && type === "Callable") return "Callable()";
    if (allowedNames.has(constructorName)) return `${cppType}(${constructorArgs})`;
  }
  throw new Error(`Unsupported Godot default value '${raw}' for ${type}: ${context}.`);
}

function nativeMethodKey(cls, method) {
  return `${cls.classId}:${method.methodId}`;
}

function nativeDefaultInitializer(arg, description, context) {
  const type = normalizeType(arg.type);
  const raw = godotDefaultValue(arg);
  // 仍由既有严格解析器接受默认值；这里只把 enum/对象转为共享 ABI 载体。
  const expression = cppDefaultArgumentExpression(arg, context);
  if (description.kind === "object") {
    if (expression !== "nullptr") throw new Error(`Non-null native Object default: ${context}`);
    return { type, raw, kind: description.kind, expression: "static_cast<void *>(nullptr)" };
  }
  if (description.kind === "int") {
    if (!/^[+-]?\d+$/.test(raw)) throw new Error(`Non-integral native default: ${context}`);
    return { type, raw, kind: description.kind, expression: `int64_t(${raw})` };
  }
  return { type, raw, kind: description.kind, expression };
}

function buildNativeMethodPlans(classes, singletonNames, exposedClassNames, slowPathMembers, typedPathMembers, allClasses = classes) {
  const classesByName = new Map(allClasses.map((cls) => [cls.name, cls]));
  const methods = [];
  const routes = [];
  const signatures = [];
  const signaturesByKey = new Map();
  const defaults = [];
  const defaultsByKey = new Map();
  const typeSpec = (description) => ({
    kind: description.kind,
    classId: description.className === null ? 0 : classesByName.get(description.className).classId,
    className: description.className,
    typeConstraint: description.typeConstraint ?? null,
  });
  const methodKeys = new Set();
  for (const cls of classes) {
    for (const method of cls.methods) {
      const key = nativeMethodKey(cls, method);
      if (methodKeys.has(key)) throw new Error(`Duplicate native method key: ${key}`);
      methodKeys.add(key);
      const path = methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers);
      const metadata = engineTypedClosedMethodMetadata(cls, method, singletonNames, exposedClassNames);
      const args = getArguments(method);
      const disposal = generatedMethodDisposalMode(cls.name, method.name) !== "GodotTSXTypedDisposalMode::NONE";
      const isStatic = isGodotStaticMethod(method);
      const singleton = isSingletonClass(cls, singletonNames);
      const vararg = Boolean(method.isVararg || method.is_vararg);
      const virtual = isVirtualMethod(method);
      const observableArguments = args.flatMap((argument, index) => isObservableContainerArgument(argument) ? [index] : []);
      // 单一编译期路线。复杂返回不影响输入事务资格，也不按本次 inout 值切路。
      const route = disposal ? "disposal"
        : isStatic ? "static-existing"
        : singleton ? "singleton-existing"
        : vararg ? "vararg-dynamic"
        : virtual ? "virtual-existing"
        : path !== "typed-fast-path" ? "variant-call"
        : metadata === null ? "non-closed-existing"
        : observableArguments.length > 0 ? "container-transaction"
        : "native-slots";
      const routeEntry = {
        className: cls.name, classId: cls.classId, methodName: method.name,
        methodId: method.methodId, methodHash: method.hash ?? null, route,
        typedPath: path, closedSignature: metadata !== null, isStatic, singleton,
        vararg, virtual, disposal, observableArguments,
        argumentTypes: args.map((arg) => normalizeType(arg.type)),
        returnType: getReturnType(method), requiredArgumentCount: requiredArgumentCount(method, `${cls.name}.${method.name}`),
        nativeSpecIndex: null, signatureId: null, defaults: [],
      };
      routes.push(routeEntry);
      if (route !== "native-slots") continue;
      const ownership = metadata.returnValue.kind !== "object" ? "VALUE"
        : isRefCountedClass(metadata.returnValue.type) ? "PTRCALL_REF_TRANSFER" : "BORROWED_OBJECT";
      const shape = {
        arguments: metadata.arguments.map(typeSpec),
        returnType: typeSpec(metadata.returnValue),
        returnOwnership: ownership,
      };
      const signatureKey = JSON.stringify(shape);
      let signature = signaturesByKey.get(signatureKey);
      if (signature === undefined) {
        signature = { signatureId: signatures.length + 1, ...shape, metadata, methodCount: 0 };
        signaturesByKey.set(signatureKey, signature);
        signatures.push(signature);
      }
      signature.methodCount += 1;
      const methodDefaults = [];
      for (let index = 0; index < args.length; index += 1) {
        if (!hasGodotDefaultValue(args[index])) continue;
        const initializer = nativeDefaultInitializer(args[index], metadata.arguments[index], `${cls.name}.${method.name}.${index}`);
        const defaultKey = JSON.stringify([initializer.type, initializer.raw]);
        let sharedDefault = defaultsByKey.get(defaultKey);
        if (sharedDefault === undefined) {
          sharedDefault = { defaultId: defaults.length + 1, ...initializer, useCount: 0 };
          defaultsByKey.set(defaultKey, sharedDefault);
          defaults.push(sharedDefault);
        }
        sharedDefault.useCount += 1;
        methodDefaults.push({ argumentIndex: index, defaultId: sharedDefault.defaultId });
      }
      routeEntry.signatureId = signature.signatureId;
      routeEntry.defaults = methodDefaults;
      // Signature-wide transport, not an API/name allowlist. Preserve the old
      // bounded Object admission and only remove its legacy carrier/thunk hop.
      const requiredObjectNativeTransfer = supportsGeneratedDirectRequiredObjectMethod(
        cls, method, singletonNames, exposedClassNames,
      ) && routeEntry.requiredArgumentCount === 1 &&
        signature.arguments.slice(1).every(argument =>
          ["bool", "int", "float", "vector2i", "rect2i"].includes(argument.kind));
      methods.push({ cls, method, signature, defaults: methodDefaults, routeEntry,
        requiredObjectNativeTransfer });
    }
  }
  methods.sort((left, right) => left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId);
  methods.forEach((entry, index) => {
    entry.index = index;
    entry.routeEntry.nativeSpecIndex = index;
  });
  activeNativeMethodSpecs = new Map(methods.map((entry) => [nativeMethodKey(entry.cls, entry.method), entry]));
  activeNativeMethodRoutes = new Map(routes.map(entry => [`${entry.classId}:${entry.methodId}`, entry.route]));
  const routeCounts = {};
  for (const entry of routes) routeCounts[entry.route] = (routeCounts[entry.route] || 0) + 1;
  return { methods, routes, signatures, defaults, routeCounts };
}

function emitNativeMethodPlansHeader() {
  return [
    "#pragma once", "", '#include "../core/godottsx_native_method_plan.h"', "",
    "#if defined(GODOTTSX_WITH_V8)", "namespace godot {",
    "extern const GodotTSXNativeMethodSpec generated_godot_native_method_specs[];",
    "const GodotTSXNativeMethodSpec *find_generated_godot_native_method_spec(uint32_t declaring_class_id, uint32_t method_id);",
    "#if GODOTTSX_ENABLE_TEST_PROBES",
    "bool validate_generated_godot_native_signature_executors(uint32_t &checked);", "#endif",
    "} // namespace godot", "",
    "// 生成索引只在 V8 分支引用；历史非 V8 源不链接新调用内核。",
    "#define GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(index) (&::godot::generated_godot_native_method_specs[index])",
    "#else", "#define GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(index) nullptr", "#endif", "",
  ].join("\n");
}

function nativeTypeSpecInitializer(type) {
  return `{${engineTypedValueKindConstant(type.kind)}, ${type.classId}u}`;
}

function emitNativeMethodPlansCpp(plans) {
  const lines = [
    '#include "godot_native_method_plans.h"', "", "#if defined(GODOTTSX_WITH_V8)",
    '#include "../core/godottsx_native_value.h"',
    "#if GODOTTSX_NATIVE_CALL_SPEED", '#include "../core/godottsx_native_method_specialization.h"', "#endif",
    "", "namespace godot {", "namespace {", "",
    "// 以下全局表只含 POD/函数地址。Godot 值仅在缺席参数初始化器调用期构造。",
  ];
  for (const entry of plans.defaults) {
    lines.push(`void initialize_native_default_${entry.defaultId}(GodotTSXNativeValue &value) {`);
    lines.push(`  value.set_native(${engineTypedValueKindConstant(entry.kind)}, ${entry.expression});`);
    lines.push("}", "");
    lines.push("#if GODOTTSX_NATIVE_CALL_SPEED",
      `void initialize_native_storage_default_${entry.defaultId}(void *storage) {`,
      `  ::new (storage) decltype(${entry.expression})(${entry.expression});`,
      "}", "#endif", "");
  }
  for (const signature of plans.signatures) {
    const id = signature.signatureId;
    if (signature.arguments.length > 0) {
      lines.push(`const GodotTSXNativeTypeSpec native_signature_${id}_arguments[] = {`);
      for (const argument of signature.arguments) lines.push(`  ${nativeTypeSpecInitializer(argument)},`);
      lines.push("};");
    }
    lines.push(`const GodotTSXNativeSignaturePlan native_signature_${id} = {`);
    lines.push(`  ${id}u, ${signature.arguments.length}u, ${signature.arguments.length > 0 ? `native_signature_${id}_arguments` : "nullptr"},`);
    lines.push(`  ${nativeTypeSpecInitializer(signature.returnType)}, GodotTSXNativeReturnOwnership::${signature.returnOwnership},`);
    const executorTypes = [engineTypedValueKindConstant(signature.returnType.kind),
      `GodotTSXNativeReturnOwnership::${signature.returnOwnership}`,
      ...signature.arguments.map(argument => engineTypedValueKindConstant(argument.kind))];
    lines.push("#if GODOTTSX_NATIVE_CALL_SPEED",
      `  &GodotTSXNativeSpecializedSignature<${executorTypes.join(", ")}>::executor,`, "#endif");
    lines.push("};");
    // 与已有 Host 描述符生成器共用签名编码，不另造一份手工 ABI 名单。
    for (const line of emitEngineTypedMethodDescriptor(signature.metadata)) {
      lines.push(line.replace(/^  /, "").replace(/static const /g, "const ").replace(/^const char \*/, "const char *const ")
        .replace(/\bengine_(argument_kinds|argument_class_names|argument_type_constraints|descriptor)\b/g, `native_signature_${id}_engine_$1`));
    }
    lines.push("");
  }
  for (const entry of plans.methods) {
    if (entry.defaults.length === 0) continue;
    lines.push(`const GodotTSXNativeDefaultSpec native_method_${entry.index}_defaults[] = {`);
    for (const value of entry.defaults) lines.push(`  {${value.argumentIndex}u, initialize_native_default_${value.defaultId}`,
      "#if GODOTTSX_NATIVE_CALL_SPEED", `   , initialize_native_storage_default_${value.defaultId}`, "#endif", "  },");
    lines.push("};");
  }
  lines.push("", "} // namespace", "", "const GodotTSXNativeMethodSpec generated_godot_native_method_specs[] = {");
  for (const entry of plans.methods) {
    const { cls, method, signature, defaults } = entry;
    lines.push(`  {${cls.classId}u, ${method.methodId}u, ${method.hash}u, ${requiredArgumentCount(method, `${cls.name}.${method.name}`)}u,`);
    lines.push(`   ${JSON.stringify(cls.name)}, ${JSON.stringify(method.name)}, ${method.isConst === true ? "true" : "false"}, &native_signature_${signature.signatureId}, &native_signature_${signature.signatureId}_engine_descriptor,`);
    lines.push(`   ${defaults.length}u, ${defaults.length > 0 ? `native_method_${entry.index}_defaults` : "nullptr"}},`);
  }
  // 空暴露 fixture 仍产生合法 C++；哨兵不计入 lookup 上界或报告。
  if (plans.methods.length === 0) lines.push("  {},");
  lines.push("};", "", "const GodotTSXNativeMethodSpec *find_generated_godot_native_method_spec(uint32_t declaring_class_id, uint32_t method_id) {",
    "  const uint64_t key = (uint64_t(declaring_class_id) << 32) | method_id;",
    "  uint32_t begin = 0;", `  uint32_t end = ${plans.methods.length}u;`,
    "  while (begin < end) {", "    const uint32_t middle = begin + (end - begin) / 2;",
    "    const GodotTSXNativeMethodSpec &spec = generated_godot_native_method_specs[middle];",
    "    const uint64_t candidate = (uint64_t(spec.declaring_class_id) << 32) | spec.method_id;",
    "    if (candidate < key) begin = middle + 1;", "    else if (candidate > key) end = middle;",
    "    else return &spec;", "  }", "  return nullptr;", "}", "");
  lines.push("#if GODOTTSX_ENABLE_TEST_PROBES",
    "bool validate_generated_godot_native_signature_executors(uint32_t &checked) {", "  checked = 0;",
    "#if GODOTTSX_NATIVE_CALL_SPEED", "  const GodotTSXNativeSignaturePlan *signatures[] = {");
  for (const signature of plans.signatures) lines.push(`    &native_signature_${signature.signatureId},`);
  if (plans.signatures.length === 0) lines.push("    nullptr,");
  lines.push("  };", `  for (uint32_t index = 0; index < ${plans.signatures.length}u; ++index) {`,
    "    const GodotTSXNativeSignaturePlan &signature = *signatures[index];",
    "    const auto *executor = signature.executor;",
    "    if (executor == nullptr || executor->prepare == nullptr || executor->matches == nullptr || !executor->matches(signature)) return false;",
    "    GodotTSXNativeSignaturePlan wrong = signature;", "    wrong.argument_count += 1;",
    "    if (executor->matches(wrong)) return false;", "    wrong = signature;", "    wrong.return_type.kind += 1;",
    "    if (executor->matches(wrong)) return false;", "    wrong = signature;",
    "    wrong.return_ownership = signature.return_ownership == GodotTSXNativeReturnOwnership::VALUE ? GodotTSXNativeReturnOwnership::BORROWED_OBJECT : GodotTSXNativeReturnOwnership::VALUE;",
    "    if (executor->matches(wrong)) return false;",
    "    if (signature.argument_count != 0) {", "      wrong = signature;", "      wrong.arguments = nullptr;",
    "      if (executor->matches(wrong)) return false;", "      GodotTSXNativeTypeSpec arguments[GODOTTSX_TYPED_MAX_ARGS];",
    "      for (uint32_t argument = 0; argument < signature.argument_count; ++argument) arguments[argument] = signature.arguments[argument];",
    "      arguments[0].kind += 1;", "      wrong.arguments = arguments;",
    "      if (executor->matches(wrong)) return false;", "    }", "    ++checked;", "  }", "#endif",
    "  return true;", "}", "#endif", "", "} // namespace godot", "#endif", "");
  return lines.join("\n");
}

function emitNativeMethodPlansManifest(plans) {
  return JSON.stringify({
    schemaVersion: 1, contractKind: "windows-v8-native-method-routes", failClosed: true,
    selection: "compile-time-per-api", runtimeValueFallback: false,
    currentPlatform: "windows-v8", frozenPlatformBuilds: false,
    measuredPerformance: false, methodCount: plans.routes.length,
    nativeMethodCount: plans.methods.length, signatureCount: plans.signatures.length,
    defaultInitializerCount: plans.defaults.length, routeCounts: plans.routeCounts,
    bindingProfiles: { default: "compact", optional: ["speed"], selection: "build-time", runtimeFallback: false,
      specializedCodeShapeCount: new Set(plans.signatures.map(signature => JSON.stringify([
        signature.arguments.map(argument => argument.kind), signature.returnType.kind, signature.returnOwnership,
      ]))).size },
    v8Callbacks: { profile: "speed", selection: "registration-time", runtimeFallback: false,
      methodCount: plans.methods.length,
      codeShapeCount: new Set(plans.methods.map(({ signature, requiredObjectNativeTransfer }) => JSON.stringify([
        requiredObjectNativeTransfer ? "required-object-native" : "signature",
        signature.returnType.kind, signature.returnOwnership, ...signature.arguments.map(argument => argument.kind),
      ]))).size,
      sharedRequiredObjectTransfer: {
        methodCount: plans.methods.filter(entry => entry.requiredObjectNativeTransfer).length,
        codeShapeCount: new Set(plans.methods.filter(entry => entry.requiredObjectNativeTransfer)
          .map(({ signature }) => JSON.stringify(signature.arguments.map(argument => argument.kind)))).size,
      },
      coverage: "all-native-slots", excluded: "Methods on other declared routes retain those routes." },
    routes: plans.routes,
    signatures: plans.signatures.map(({ metadata, ...signature }) => signature),
    defaults: plans.defaults,
  }, null, 2) + "\n";
}

function emitV8NativeMethodEntries(plans) {
  const lines = ["#if GODOTTSX_NATIVE_CALL_SPEED", "// Generated registration-only mapping. No invocation-time method lookup.",
    "struct V8GeneratedNativeMethodEntry {", "  uint64_t key;", "  v8::FunctionCallback callback;",
    "  bool (*matches)(const GodotTSXNativeSignaturePlan &);", "};",
    "const V8GeneratedNativeMethodEntry v8_generated_native_method_entries[] = {"];
  for (const { cls, method, signature, requiredObjectNativeTransfer } of plans.methods) {
    const shape = [engineTypedValueKindConstant(signature.returnType.kind),
      `GodotTSXNativeReturnOwnership::${signature.returnOwnership}`,
      ...signature.arguments.map(arg => engineTypedValueKindConstant(arg.kind))].join(", ");
    const callback = requiredObjectNativeTransfer
      ? "v8_required_object_native_method_call" : "v8_signature_native_method_call";
    lines.push(`  {(uint64_t(${cls.classId}u) << 32) | ${method.methodId}u, &${callback}<${shape}>, &V8NativeMethodSignature<${shape}>::matches},`);
  }
  if (plans.methods.length === 0) lines.push("  {},");
  lines.push("};", "v8::FunctionCallback generated_v8_native_method_callback(uint32_t declaring_class_id, uint32_t method_id) {",
    "  const auto *spec = find_generated_godot_native_method_spec(declaring_class_id, method_id);",
    "  if (spec == nullptr || spec->signature == nullptr) return nullptr;",
    "  const uint64_t key = (uint64_t(declaring_class_id) << 32) | method_id;",
    "  uint32_t begin = 0;", `  uint32_t end = ${plans.methods.length}u;`,
    "  while (begin < end) {", "    const uint32_t middle = begin + (end - begin) / 2;",
    "    const auto &entry = v8_generated_native_method_entries[middle];",
    "    if (entry.key < key) begin = middle + 1;", "    else if (entry.key > key) end = middle;",
    "    else return entry.matches(*spec->signature) ? entry.callback : nullptr;", "  }",
    "  return nullptr;", "}", "#endif", "");
  return lines.join("\n");
}

function cppLocalName(baseName, index) {
  const normalized = String(baseName || `arg${index}`).replace(/[^A-Za-z0-9_]/g, "_");
  const name = /^[A-Za-z_]/.test(normalized) ? normalized : `arg_${normalized}`;
  const reservedNames = new Set([
    ...CPP_RESERVED_WORDS,
    "args",
    "arg_count",
    "callback_id",
    "handle",
    "object",
    "object_handle",
    "result",
    "ret",
    "store",
    "target",
    "typed_ret",
    "typed_return",
    "value",
    "variant_args",
  ]);
  return reservedNames.has(name) ? `arg${index}_${name}` : name;
}

function emitDecodeArgument(arg, index, exposedClassNames, options = {}) {
  const type = normalizeType(arg.type);
  const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
  const cppType = cppArgType(type);
  const declare = options.declare !== false;
  const callFrame = options.callFrame !== false;

  if (isBitfieldType(type)) {
    const rawName = `${name}_raw`;
    const lines = [];
    lines.push(`  int64_t ${rawName};`);
    lines.push(`  if (!decode_int(args[${index}], ${rawName})) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(declare
      ? `  ${cppType} ${name}(${rawName});`
      : `  ${name} = ${cppType}(${rawName});`);
    return { name, lines };
  }

  if (type === "Variant") {
    return {
      name,
      lines: [
        ...(declare ? [`  Variant ${name};`] : []),
        `  if (!${callFrame
          ? `decode_variant_argument(validated, call_frame, ${index}, Variant::VARIANT_MAX, ${name})`
          : `decode_variant_value(validated, ${index}, args[${index}], ${name})`}) {`,
        "    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
        "  }",
      ],
    };
  }

  const lines = declare ? [`  ${cppVariableDeclaration(cppType, name)}`] : [];

  if (hasTypedArrayContainerType(type)) {
    const variantName = `${name}_variant`;
    lines.push(`  Variant ${variantName};`);
    lines.push(`  if (!${callFrame
      ? `decode_variant_argument(validated, call_frame, ${index}, Variant::ARRAY, ${variantName})`
      : `((${variantName} = GodotTSXTypedValueCodec::to_variant(args[${index}])).get_type() == Variant::ARRAY)`}) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = ${cppType}(Array(${variantName}));`);
    return { name, lines };
  }

  if (typedDictionaryTypes(type) !== null) {
    const variantName = `${name}_variant`;
    lines.push(`  Variant ${variantName};`);
    lines.push(`  if (!${callFrame
      ? `decode_variant_argument(validated, call_frame, ${index}, Variant::DICTIONARY, ${variantName})`
      : `((${variantName} = GodotTSXTypedValueCodec::to_variant(args[${index}])).get_type() == Variant::DICTIONARY)`}) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = ${cppType}(Dictionary(${variantName}));`);
    return { name, lines };
  }

  if (type === "Array" || type === "Dictionary") {
    const variantName = `${name}_variant`;
    const variantType = type === "Array" ? "ARRAY" : "DICTIONARY";
    lines.push(`  Variant ${variantName};`);
    lines.push(`  if (!${callFrame
      ? `decode_variant_argument(validated, call_frame, ${index}, Variant::${variantType}, ${variantName})`
      : `((${variantName} = GodotTSXTypedValueCodec::to_variant(args[${index}])).get_type() == Variant::${variantType})`}) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = ${type}(${variantName});`);
    return { name, lines };
  }

  if (isEnumType(type)) {
    const rawName = `${name}_raw`;
    lines.push(`  int64_t ${rawName};`);
    lines.push(`  if (!decode_int(args[${index}], ${rawName})) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = static_cast<${cppType}>(${rawName});`);
    return { name, lines };
  }

  if (packedArrayTypes.has(type)) {
    lines.push(`  if (!${callFrame
      ? `decode_packed_variant_argument(call_frame, ${index}, Variant::${packedArrayReturnKind(type)}, ${name})`
      : `decode_${packedArrayCodecSuffix(type)}(args[${index}], ${name})`}) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    return { name, lines };
  }

  if (type === "Callable") {
    const variantName = `${name}_variant`;
    lines.push(`  Variant ${variantName} = GodotTSXTypedValueCodec::to_variant(args[${index}]);`);
    lines.push(`  if (${variantName}.get_type() != Variant::CALLABLE) {`);
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = Callable(${variantName});`);
    return { name, lines };
  }

  switch (type) {
    case "bool":
      lines.push(`  if (!decode_bool(args[${index}], ${name})) {`);
      break;
    case "int":
      lines.push(`  if (!decode_int(args[${index}], ${name})) {`);
      break;
    case "float":
      lines.push(`  if (!decode_float(args[${index}], ${name})) {`);
      break;
    case "String":
      lines.push(`  if (!decode_string(args[${index}], ${name})) {`);
      break;
    case "StringName":
      lines.push(`  if (!decode_string_name(args[${index}], ${name})) {`);
      break;
    case "NodePath":
      lines.push(`  if (!decode_node_path(args[${index}], ${name})) {`);
      break;
    case "Vector2":
      lines.push(`  if (!decode_vector2(args[${index}], ${name})) {`);
      break;
    case "Vector2i":
      lines.push(`  if (!decode_vector2i(args[${index}], ${name})) {`);
      break;
    case "Vector3":
      lines.push(`  if (!decode_vector3(args[${index}], ${name})) {`);
      break;
    case "Vector3i":
      lines.push(`  if (!decode_vector3i(args[${index}], ${name})) {`);
      break;
    case "Vector4":
      lines.push(`  if (!decode_vector4(args[${index}], ${name})) {`);
      break;
    case "Vector4i":
      lines.push(`  if (!decode_vector4i(args[${index}], ${name})) {`);
      break;
    case "Quaternion":
      lines.push(`  if (!decode_quaternion(args[${index}], ${name})) {`);
      break;
    case "Plane":
      lines.push(`  if (!decode_plane(args[${index}], ${name})) {`);
      break;
    case "Basis":
      lines.push(`  if (!decode_basis(args[${index}], ${name})) {`);
      break;
    case "Transform2D":
      lines.push(`  if (!decode_transform2d(args[${index}], ${name})) {`);
      break;
    case "Transform3D":
      lines.push(`  if (!decode_transform3d(args[${index}], ${name})) {`);
      break;
    case "Rect2":
      lines.push(`  if (!decode_rect2(args[${index}], ${name})) {`);
      break;
    case "Rect2i":
      lines.push(`  if (!decode_rect2i(args[${index}], ${name})) {`);
      break;
    case "AABB":
      lines.push(`  if (!decode_aabb(args[${index}], ${name})) {`);
      break;
    case "Color":
      lines.push(`  if (!decode_color(args[${index}], ${name})) {`);
      break;
    case "Projection":
      lines.push(`  if (!decode_projection(args[${index}], ${name})) {`);
      break;
    case "RID":
      lines.push(`  if (!decode_rid(args[${index}], ${name})) {`);
      break;
    default:
      if (!exposedClassNames.has(type)) {
        throw new Error(`Unsupported argument type '${type}'.`);
      }
      if (isRefCountedClass(type)) {
        const refName = `${name}_ref`;
        lines.push(`  if (!decode_object_pointer<${godotCppClassName(type)}>(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, args[${index}], ${name})) {`);
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
        lines.push(`  Ref<${godotCppClassName(type)}> ${refName}(${name});`);
        return { name: refName, lines };
      }
      lines.push(`  if (!decode_object_pointer<${godotCppClassName(type)}>(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, args[${index}], ${name})) {`);
      break;
  }

  lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
  lines.push("  }");
  return { name, lines };
}

function emitDecodeArgumentWithDefault(arg, index, exposedClassNames, context) {
  const type = normalizeType(arg.type);
  const cppType = cppArgType(type);
  const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
  const defaultExpression = cppDefaultArgumentExpression(arg, context);

  if (isRefCountedClass(type)) {
    if (defaultExpression !== "nullptr") {
      throw new Error(`Unsupported RefCounted default value '${godotDefaultValue(arg)}': ${context}.`);
    }
    const cppClassName = godotCppClassName(type);
    const refName = `${name}_ref`;
    return {
      name: refName,
      lines: [
        `  ${cppClassName} *${name} = nullptr;`,
        `  Ref<${cppClassName}> ${refName};`,
        `  if (arg_count > ${index}) {`,
        `    if (!decode_object_pointer<${cppClassName}>(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, args[${index}], ${name})) {`,
        "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
        "    }",
        `    ${refName} = Ref<${cppClassName}>(${name});`,
        "  }",
      ],
    };
  }

  const lines = [`  ${cppInitializedDeclaration(cppType, name, defaultExpression)}`];
  lines.push(`  if (arg_count > ${index}) {`);
  const decoded = emitDecodeArgument(arg, index, exposedClassNames, { declare: false });
  lines.push(...decoded.lines.map(line => `  ${line}`));
  lines.push("  }");
  return { name: decoded.name, lines };
}

function emitDecodeEngineObjectArgument(
  arg,
  index,
  exposedClassNames,
  context,
) {
  const type = normalizeType(arg.type);
  if (!exposedClassNames.has(type)) {
    throw new Error(
      `Engine Host Object argument '${context}' is not an exposed Godot class.`,
    );
  }
  const localName = cppLocalName(
    arg.name ? camel(arg.name) : `arg${index}`,
    index,
  );
  const name = `${localName}_engine_object`;
  const lines = [`  GodotTSXEngineObjectV1 ${name} = nullptr;`];
  if (hasGodotDefaultValue(arg)) {
    const defaultExpression = cppDefaultArgumentExpression(arg, context);
    if (defaultExpression !== "nullptr") {
      throw new Error(
        `Engine Host Object default '${godotDefaultValue(arg)}' is unsupported: ${context}.`,
      );
    }
    lines.push(`  if (arg_count > ${index}) {`);
    lines.push(
      `    if (!decode_validated_engine_object(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, ${name})) {`,
    );
    lines.push(
      "      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
    );
    lines.push("    }");
    lines.push("  }");
    return { name, lines };
  }
  lines.push(
    `  if (!decode_validated_engine_object(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, ${name})) {`,
  );
  lines.push(
    "    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);",
  );
  lines.push("  }");
  return { name, lines };
}

function emitReturnStorage(returnType) {
  if (returnType === "void") {
    return { retPtr: "nullptr", lines: [] };
  }

  const cppType = cppReturnType(returnType);
  return {
    retPtr: "&ret",
    lines: [`  ${cppVariableDeclaration(cppType, "ret{}")}`],
  };
}

function emitReturnResult(returnType, exposedClassNames, expression = "ret") {
  if (returnType === "void") {
    return ["  return GodotTSXTypedCallResult();"];
  }

  const lines = [
    "  GodotTSXTypedReturnValue typed_return;",
  ];

  if (hasTypedArrayContainerType(returnType) ||
      typedDictionaryTypes(returnType) !== null) {
    lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;");
    lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
    lines.push("  GodotTSXTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  if (variantContainerSlotTypes.has(returnType)) {
    lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;");
    lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
    lines.push("  GodotTSXTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  if (isIntegerLikeGodotFlagType(returnType)) {
    lines.push("  typed_return.kind = GodotTSXTypedReturnKind::INT;");
    lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(${expression}));`);
    lines.push("  GodotTSXTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  if (packedArrayTypes.has(returnType)) {
    lines.push(`  typed_return.kind = GodotTSXTypedReturnKind::${packedArrayReturnKind(returnType)};`);
    lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_${packedArrayCodecSuffix(returnType)}(${expression});`);
    lines.push("  GodotTSXTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  switch (returnType) {
    case "bool":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::BOOL;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_bool(${expression});`);
      break;
    case "int":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::INT;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_int(${expression});`);
      break;
    case "float":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::FLOAT;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_float(${expression});`);
      break;
    case "String":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::STRING;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_string(${expression});`);
      break;
    case "StringName":
    case "NodePath":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::STRING;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_string(String(${expression}));`);
      break;
    case "Vector2":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR2;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector2(${expression});`);
      break;
    case "Vector2i":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR2I;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector2i(${expression});`);
      break;
    case "Vector3":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR3;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector3(${expression});`);
      break;
    case "Vector3i":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR3I;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector3i(${expression});`);
      break;
    case "Vector4":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR4;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector4(${expression});`);
      break;
    case "Vector4i":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VECTOR4I;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_vector4i(${expression});`);
      break;
    case "Quaternion":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::QUATERNION;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_quaternion(${expression});`);
      break;
    case "Plane":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::PLANE;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_plane(${expression});`);
      break;
    case "Basis":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::BASIS;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_basis(${expression});`);
      break;
    case "Transform2D":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::TRANSFORM2D;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_transform2d(${expression});`);
      break;
    case "Transform3D":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::TRANSFORM3D;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_transform3d(${expression});`);
      break;
    case "Rect2":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::RECT2;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_rect2(${expression});`);
      break;
    case "Rect2i":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::RECT2I;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_rect2i(${expression});`);
      break;
    case "AABB":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::AABB;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_aabb(${expression});`);
      break;
    case "Color":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::COLOR;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_color(${expression});`);
      break;
    case "Projection":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::PROJECTION;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_projection(${expression});`);
      break;
    case "RID":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::RID;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_rid(${expression});`);
      break;
    case "Callable":
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;");
      lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
      break;
    default:
      if (exposedClassNames.has(returnType)) {
        const cppClassName = godotCppClassName(returnType);
        lines.push("  typed_return.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;");
        if (isRefCountedClass(returnType)) {
          lines.push(`  Object *typed_ret = ${expression}.is_valid() ? ${expression}.ptr() : nullptr;`);
          lines.push(
            `  const uint32_t typed_ret_class_id = typed_ret == nullptr ? JSB_CLASS_${cppSymbol(returnType)} : godottsx_typed_class_id_for_object(typed_ret);`
          );
          lines.push(
            "  typed_return.typed = GodotTSXTypedValueCodec::encode_object_pointer(typed_ret_class_id, typed_ret);"
          );
          lines.push("  if (typed_ret != nullptr) typed_return.object_lifetime_guard = Ref<RefCounted>(static_cast<RefCounted *>(typed_ret));");
        } else {
          lines.push(`  ${cppClassName} *typed_ret = static_cast<${cppClassName} *>(${expression});`);
          lines.push(
            `  const uint32_t typed_ret_class_id = typed_ret == nullptr ? JSB_CLASS_${cppSymbol(returnType)} : godottsx_typed_class_id_for_object(typed_ret);`
          );
          lines.push(
            "  typed_return.typed = GodotTSXTypedValueCodec::encode_object_pointer(typed_ret_class_id, typed_ret);"
          );
        }
      } else {
        lines.push("  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;");
        lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
      }
      break;
  }

  lines.push("  GodotTSXTypedCallResult result;");
  lines.push("  result.value = typed_return;");
  lines.push("  return result;");
  return lines;
}

function directMethodCallLines(cls, method, returnType, decodedArgs, exposedClassNames) {
  const key = `${cls.name}.${method.name}`;
  const callTarget = isGodotStaticMethod(method)
    ? godotCppClassName(cls.name)
    : "target";
  const adapter = cppMethodAdapters.get(key);
  if (adapter !== undefined && adapter !== "templated-return-type") {
    throw new Error(`Unsupported C++ method adapter '${adapter}' for ${key}.`);
  }
  const templateReturn = adapter === "templated-return-type"
    ? `<${godotCppClassName(returnType)}>`
    : "";
  const callExpression = `${callTarget}${isGodotStaticMethod(method) ? "::" : "->"}${godotCppIdentifier(method.name)}${templateReturn}(${decodedArgs.join(", ")})`;
  if (objectReturningVariantMethods.has(key)) {
    return [
      `  Variant ret = ${callExpression};`,
      "  Object *typed_ret = ret;",
      "  GodotTSXTypedReturnValue typed_return;",
      "  typed_return.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;",
      "  const uint32_t typed_ret_class_id = godottsx_typed_class_id_for_object(typed_ret);",
      "  typed_return.typed = GodotTSXTypedValueCodec::encode_object_pointer(typed_ret_class_id, typed_ret);",
      "  if (typed_ret != nullptr && generated_godot_typed_class_compatibility(typed_ret_class_id, JSB_CLASS_REFCOUNTED) == 1) typed_return.object_lifetime_guard = Ref<RefCounted>(static_cast<RefCounted *>(typed_ret));",
      "  GodotTSXTypedCallResult result;",
      "  result.value = typed_return;",
      "  return result;",
    ];
  }
  if (returnType === "void") {
    return [
      `  ${callExpression};`,
      ...emitReturnResult(returnType, exposedClassNames),
    ];
  }
  if (exposedClassNames.has(returnType)) {
    const retName = isRefCountedClass(returnType) ? "ret_ref" : "ret";
    return [
      `  ${cppInitializedDeclaration(cppReturnType(returnType), retName, callExpression)}`,
      ...emitReturnResult(returnType, exposedClassNames, retName),
    ];
  }
  return [
    `  ${cppInitializedDeclaration(cppReturnType(returnType), "ret", callExpression)}`,
    ...emitReturnResult(returnType, exposedClassNames),
  ];
}

function directPropertyGetLines(cls, property, propertyType, exposedClassNames) {
  return [
    `  ${cppInitializedDeclaration(cppReturnType(propertyType), "ret", directPropertyGetterCallExpression(cls, property))}`,
    ...emitReturnResult(propertyType, exposedClassNames),
  ];
}

function propertyAccessorIndexExpression(cls, property, operation) {
  if (!hasIndexedPropertyAccessor(property)) {
    return null;
  }
  const methodName = operation === "get"
    ? propertyGetterName(property)
    : propertySetterName(property);
  const accessor = findClassMethodInHierarchy(cls, methodName);
  const indexArgument = accessor ? getArguments(accessor)[0] : null;
  if (!indexArgument || !isIndexedAccessorIndexType(indexArgument.type)) {
    throw new Error(`Indexed property '${cls.name}.${property.name}' has no public typed ${operation} index accessor.`);
  }
  return `static_cast<${cppArgType(normalizeType(indexArgument.type))}>(${property.index})`;
}

function propertyAccessorArgumentExpressions(
  cls,
  property,
  operation,
  valueExpression = null,
) {
  const indexExpression = propertyAccessorIndexExpression(
    cls,
    property,
    operation,
  );
  if (operation === "get") {
    return indexExpression === null ? [] : [indexExpression];
  }
  if (valueExpression === null) {
    throw new Error(
      `Property setter '${cls.name}.${property.name}' has no decoded value.`,
    );
  }
  return indexExpression === null
    ? [valueExpression]
    : [indexExpression, valueExpression];
}

function directPropertyGetterCallExpression(cls, property) {
  const indexExpression = propertyAccessorIndexExpression(cls, property, "get");
  return `target->${propertyGetterName(property)}(${indexExpression || ""})`;
}

function directPropertySetterCallExpression(cls, property, decodedValueName) {
  const indexExpression = propertyAccessorIndexExpression(cls, property, "set");
  const arguments_ = indexExpression
    ? `${indexExpression}, ${decodedValueName}`
    : decodedValueName;
  return `target->${propertySetterName(property)}(${arguments_})`;
}

function engineTypedPropertyInputCarrierCppType(type) {
  if (hasTypedArrayContainerType(type)) return "Array";
  if (typedDictionaryTypes(type) !== null) return "Dictionary";
  return null;
}

function directNativeVariantPropertyDecodeLines(type, sourceName = "value", decodedName = "decoded_value", carrierType = null) {
  const cppType = carrierType || cppArgType(type);
  if (type === "Variant") {
    return [`  const Variant &${decodedName} = ${sourceName};`];
  }
  if (hasTypedArrayContainerType(type)) {
    return [
      `  if (${sourceName}.get_type() != Variant::ARRAY) return false;`,
      carrierType ? `  ${cppType} ${decodedName}(${sourceName});`
        : `  ${cppType} ${decodedName} = ${cppType}(Array(${sourceName}));`,
    ];
  }
  if (typedDictionaryTypes(type) !== null) {
    return [
      `  if (${sourceName}.get_type() != Variant::DICTIONARY) return false;`,
      carrierType ? `  ${cppType} ${decodedName}(${sourceName});`
        : `  ${cppType} ${decodedName} = ${cppType}(Dictionary(${sourceName}));`,
    ];
  }
  if (type === "Array" || type === "Dictionary") {
    const variantKind = type === "Array" ? "ARRAY" : "DICTIONARY";
    return [
      `  if (${sourceName}.get_type() != Variant::${variantKind}) return false;`,
      `  ${type} ${decodedName}(${sourceName});`,
    ];
  }
  if (isPackedArrayType(type)) {
    return [
      `  if (${sourceName}.get_type() != Variant::${packedArrayReturnKind(type)}) return false;`,
      `  ${type} ${decodedName}(${sourceName});`,
    ];
  }
  throw new Error(`Unsupported direct native Variant property type: ${type}`);
}

function directPropertySetLines(cls, property, decodedValueName, exposedClassNames) {
  void exposedClassNames;
  return [
    `  ${directPropertySetterCallExpression(cls, property, decodedValueName)};`,
    "  return GodotTSXTypedCallResult();",
  ];
}

function collectCppIncludes(classes, exposedClassNames) {
  const includes = new Set([
    "#include <godot_cpp/core/memory.hpp>",
    "#include <godot_cpp/variant/aabb.hpp>",
    "#include <godot_cpp/variant/array.hpp>",
    "#include <godot_cpp/variant/basis.hpp>",
    "#include <godot_cpp/variant/callable.hpp>",
    "#include <godot_cpp/variant/color.hpp>",
    "#include <godot_cpp/variant/dictionary.hpp>",
    "#include <godot_cpp/variant/node_path.hpp>",
    "#include <godot_cpp/variant/packed_byte_array.hpp>",
    "#include <godot_cpp/variant/packed_color_array.hpp>",
    "#include <godot_cpp/variant/packed_float32_array.hpp>",
    "#include <godot_cpp/variant/packed_float64_array.hpp>",
    "#include <godot_cpp/variant/packed_int32_array.hpp>",
    "#include <godot_cpp/variant/packed_int64_array.hpp>",
    "#include <godot_cpp/variant/packed_string_array.hpp>",
    "#include <godot_cpp/variant/packed_vector2_array.hpp>",
    "#include <godot_cpp/variant/packed_vector3_array.hpp>",
    "#include <godot_cpp/variant/packed_vector4_array.hpp>",
    "#include <godot_cpp/variant/plane.hpp>",
    "#include <godot_cpp/variant/projection.hpp>",
    "#include <godot_cpp/variant/quaternion.hpp>",
    "#include <godot_cpp/variant/rect2.hpp>",
    "#include <godot_cpp/variant/rect2i.hpp>",
    "#include <godot_cpp/variant/rid.hpp>",
    "#include <godot_cpp/variant/string.hpp>",
    "#include <godot_cpp/variant/string_name.hpp>",
    "#include <godot_cpp/variant/transform2d.hpp>",
    "#include <godot_cpp/variant/transform3d.hpp>",
    "#include <godot_cpp/variant/typed_array.hpp>",
    "#include <godot_cpp/variant/typed_dictionary.hpp>",
    "#include <godot_cpp/variant/variant.hpp>",
    "#include <godot_cpp/variant/vector2.hpp>",
    "#include <godot_cpp/variant/vector2i.hpp>",
    "#include <godot_cpp/variant/vector3.hpp>",
    "#include <godot_cpp/variant/vector3i.hpp>",
    "#include <godot_cpp/variant/vector4.hpp>",
    "#include <godot_cpp/variant/vector4i.hpp>",
  ]);
  const addClassIncludesForType = (rawType) => {
    const type = normalizeType(rawType);
    const candidates = [type];
    const typedArrayElement = typedArrayElementType(type);
    if (typedArrayElement) candidates.push(typedArrayElement);
    const typedDictionaryDescriptor = typedDictionaryTypes(type);
    if (typedDictionaryDescriptor) {
      candidates.push(
        typedDictionaryDescriptor.keyType,
        typedDictionaryDescriptor.valueType,
      );
    }
    const scopedType = type.match(/^(?:enum|bitfield)::([^.]+)\./i);
    if (scopedType) candidates.push(scopedType[1]);
    for (const candidate of candidates) {
      if (exposedClassNames.has(candidate)) {
        includes.add(
          `#include <godot_cpp/classes/${godotCppHeaderName(candidate)}.hpp>`,
        );
      }
    }
  };

  for (const cls of classes) {
    includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(cls.name)}.hpp>`);
    for (const method of cls.methods) {
      addClassIncludesForType(getReturnType(method));
      for (const arg of getArguments(method)) {
        addClassIncludesForType(arg.type);
      }
    }
    for (const property of cls.properties) {
      addClassIncludesForType(property.type);
    }
    for (const signal of cls.signals) {
      for (const arg of getArguments(signal)) {
        addClassIncludesForType(arg.type);
      }
    }
  }

  return Array.from(includes).sort();
}

function emitCpp(
  classes,
  exposedClassNames,
  inheritsByClassName,
  singletonNames,
  slowPathMembers,
  nonConstructibleNames,
  typedPathMembers,
  memberNamePlan,
  options = {},
) {
  const emittedClasses = options.emittedClasses || classes;
  const emitCompatibility = options.emitCompatibility !== false;
  const emitHelpers = options.emitHelpers !== false;
  const emitPerClass = options.emitPerClass !== false;
  const emitSignalThunk = options.emitSignalThunk !== false;
  const emitAggregate = options.emitAggregate !== false;
  const classesByName = new Map(classes.map((cls) => [cls.name, cls]));
  const lines = [
    '#include "godot_typed_bindings.h"',
    "",
    '#include "../core/godottsx_typed_return.h"',
    '#include "../core/godottsx_typed_value_codec.h"',
    '#include "../core/godottsx_typed_class_id.h"',
    '#include "../core/godottsx_engine_typed_host_client.h"',
    "",
    "#include <array>",
    "#include <cstdint>",
    "",
    ...collectCppIncludes(emittedClasses, exposedClassNames),
    "",
    "namespace godot {",
    "",
    ...(emitCompatibility
      ? emitGeneratedClassCompatibilityIndex(classes, inheritsByClassName)
      : []),
    "",
    ...(emitHelpers ? [
    "static GodotTSXTypedCallResult make_typed_error(GodotTSXTypedError error) {",
    "  GodotTSXTypedCallResult result;",
    "  result.error = error;",
    "  result.message = GodotTSXTypedHandleStore::error_message(error);",
    "  return result;",
    "}",
    "",
    "static bool decode_bool(const GodotTSXTypedValue &value, bool &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_bool(value, out_value);",
    "}",
    "",
    "static bool decode_int(const GodotTSXTypedValue &value, int64_t &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_int(value, out_value);",
    "}",
    "",
    "static bool decode_float(const GodotTSXTypedValue &value, double &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_float(value, out_value);",
    "}",
    "",
    "static bool decode_string(const GodotTSXTypedValue &value, String &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_string(value, out_value);",
    "}",
    "",
    "static bool decode_string_name(const GodotTSXTypedValue &value, StringName &out_value) {",
    "  String text;",
    "  if (!decode_string(value, text)) {",
    "    return false;",
    "  }",
    "  out_value = StringName(text);",
    "  return true;",
    "}",
    "",
    "static bool decode_node_path(const GodotTSXTypedValue &value, NodePath &out_value) {",
    "  String text;",
    "  if (!decode_string(value, text)) {",
    "    return false;",
    "  }",
    "  out_value = NodePath(text);",
    "  return true;",
    "}",
    "",
    "static bool decode_vector2(const GodotTSXTypedValue &value, Vector2 &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector2(value, out_value);",
    "}",
    "",
    "static bool decode_vector2i(const GodotTSXTypedValue &value, Vector2i &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector2i(value, out_value);",
    "}",
    "",
    "static bool decode_vector3(const GodotTSXTypedValue &value, Vector3 &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector3(value, out_value);",
    "}",
    "",
    "static bool decode_vector3i(const GodotTSXTypedValue &value, Vector3i &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector3i(value, out_value);",
    "}",
    "",
    "static bool decode_vector4(const GodotTSXTypedValue &value, Vector4 &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector4(value, out_value);",
    "}",
    "",
    "static bool decode_vector4i(const GodotTSXTypedValue &value, Vector4i &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_vector4i(value, out_value);",
    "}",
    "",
    "static bool decode_quaternion(const GodotTSXTypedValue &value, Quaternion &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_quaternion(value, out_value);",
    "}",
    "",
    "static bool decode_plane(const GodotTSXTypedValue &value, Plane &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_plane(value, out_value);",
    "}",
    "",
    "static bool decode_basis(const GodotTSXTypedValue &value, Basis &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_basis(value, out_value);",
    "}",
    "",
    "static bool decode_transform2d(const GodotTSXTypedValue &value, Transform2D &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_transform2d(value, out_value);",
    "}",
    "",
    "static bool decode_transform3d(const GodotTSXTypedValue &value, Transform3D &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_transform3d(value, out_value);",
    "}",
    "",
    "static bool decode_rect2(const GodotTSXTypedValue &value, Rect2 &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_rect2(value, out_value);",
    "}",
    "",
    "static bool decode_rect2i(const GodotTSXTypedValue &value, Rect2i &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_rect2i(value, out_value);",
    "}",
    "",
    "static bool decode_aabb(const GodotTSXTypedValue &value, AABB &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_aabb(value, out_value);",
    "}",
    "",
    "static bool decode_color(const GodotTSXTypedValue &value, Color &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_color(value, out_value);",
    "}",
    "",
    "static bool decode_projection(const GodotTSXTypedValue &value, Projection &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_projection(value, out_value);",
    "}",
    "",
    "static bool decode_rid(const GodotTSXTypedValue &value, RID &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_rid(value, out_value);",
    "}",
    "",
    "static bool decode_packed_byte_array(const GodotTSXTypedValue &value, PackedByteArray &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_byte_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_int32_array(const GodotTSXTypedValue &value, PackedInt32Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_int32_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_int64_array(const GodotTSXTypedValue &value, PackedInt64Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_int64_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_float32_array(const GodotTSXTypedValue &value, PackedFloat32Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_float32_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_float64_array(const GodotTSXTypedValue &value, PackedFloat64Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_float64_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_string_array(const GodotTSXTypedValue &value, PackedStringArray &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_string_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector2_array(const GodotTSXTypedValue &value, PackedVector2Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_vector2_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector3_array(const GodotTSXTypedValue &value, PackedVector3Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_vector3_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector4_array(const GodotTSXTypedValue &value, PackedVector4Array &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_vector4_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_color_array(const GodotTSXTypedValue &value, PackedColorArray &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_color_array(value, out_value);",
    "}",
    "",
    "static GodotTSXTypedReturnKind typed_return_kind_from_value(const GodotTSXTypedValue &value) {",
    "  switch (value.kind) {",
    "    case GodotTSXTypedValueKind::BOOL:",
    "      return GodotTSXTypedReturnKind::BOOL;",
    "    case GodotTSXTypedValueKind::INT:",
    "      return GodotTSXTypedReturnKind::INT;",
    "    case GodotTSXTypedValueKind::FLOAT:",
    "      return GodotTSXTypedReturnKind::FLOAT;",
    "    case GodotTSXTypedValueKind::STRING:",
    "      return GodotTSXTypedReturnKind::STRING;",
    "    case GodotTSXTypedValueKind::VECTOR2:",
    "      return GodotTSXTypedReturnKind::VECTOR2;",
    "    case GodotTSXTypedValueKind::VECTOR2I:",
    "      return GodotTSXTypedReturnKind::VECTOR2I;",
    "    case GodotTSXTypedValueKind::VECTOR3:",
    "      return GodotTSXTypedReturnKind::VECTOR3;",
    "    case GodotTSXTypedValueKind::VECTOR3I:",
    "      return GodotTSXTypedReturnKind::VECTOR3I;",
    "    case GodotTSXTypedValueKind::VECTOR4:",
    "      return GodotTSXTypedReturnKind::VECTOR4;",
    "    case GodotTSXTypedValueKind::VECTOR4I:",
    "      return GodotTSXTypedReturnKind::VECTOR4I;",
    "    case GodotTSXTypedValueKind::QUATERNION:",
    "      return GodotTSXTypedReturnKind::QUATERNION;",
    "    case GodotTSXTypedValueKind::PLANE:",
    "      return GodotTSXTypedReturnKind::PLANE;",
    "    case GodotTSXTypedValueKind::BASIS:",
    "      return GodotTSXTypedReturnKind::BASIS;",
    "    case GodotTSXTypedValueKind::TRANSFORM2D:",
    "      return GodotTSXTypedReturnKind::TRANSFORM2D;",
    "    case GodotTSXTypedValueKind::TRANSFORM3D:",
    "      return GodotTSXTypedReturnKind::TRANSFORM3D;",
    "    case GodotTSXTypedValueKind::RECT2:",
    "      return GodotTSXTypedReturnKind::RECT2;",
    "    case GodotTSXTypedValueKind::RECT2I:",
    "      return GodotTSXTypedReturnKind::RECT2I;",
    "    case GodotTSXTypedValueKind::AABB:",
    "      return GodotTSXTypedReturnKind::AABB;",
    "    case GodotTSXTypedValueKind::COLOR:",
    "      return GodotTSXTypedReturnKind::COLOR;",
    "    case GodotTSXTypedValueKind::PROJECTION:",
    "      return GodotTSXTypedReturnKind::PROJECTION;",
    "    case GodotTSXTypedValueKind::RID:",
    "      return GodotTSXTypedReturnKind::RID;",
    "    case GodotTSXTypedValueKind::PACKED_BYTE_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_BYTE_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_INT32_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_INT32_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_INT64_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_INT64_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_FLOAT32_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_FLOAT64_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_STRING_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_STRING_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_VECTOR2_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_VECTOR3_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_VECTOR4_ARRAY;",
    "    case GodotTSXTypedValueKind::PACKED_COLOR_ARRAY:",
    "      return GodotTSXTypedReturnKind::PACKED_COLOR_ARRAY;",
    "    case GodotTSXTypedValueKind::OBJECT:",
    "      return GodotTSXTypedReturnKind::OBJECT_HANDLE;",
    "    case GodotTSXTypedValueKind::NIL:",
    "    default:",
    "      return GodotTSXTypedReturnKind::NIL;",
    "  }",
    "}",
    "",
    "static GodotTSXTypedCallResult make_variant_slow_path_result(const Variant &value) {",
    "  GodotTSXTypedReturnValue typed_return;",
    "  if (GodotTSXTypedValueCodec::from_variant(value, typed_return.typed)) {",
    "    typed_return.kind = typed_return_kind_from_value(typed_return.typed);",
    "  } else {",
    "    typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;",
    "    typed_return.variant_slow_path = value;",
    "  }",
    "  GodotTSXTypedCallResult result;",
    "  result.value = typed_return;",
    "  return result;",
    "}",
    "",
    "static bool decode_variant_value(const GodotTSXValidatedObjectCall &validated, int argument_index, const GodotTSXTypedValue &value, Variant &out_value) {",
    "  if (value.kind == GodotTSXTypedValueKind::OBJECT) {",
    "    if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||",
    "        !validated.arguments[argument_index].resolved) {",
    "      return false;",
    "    }",
    "#if GODOTTSX_NATIVE_CALL_SPEED",
    "    const GodotTSXValidatedObject &argument = validated.arguments[argument_index];",
    "    Object *native_ptr = godottsx_require_validated_native_ptr(argument);",
    "    if (native_ptr == nullptr && godottsx_validated_engine_object(argument) != nullptr) {",
    "      return false;",
    "    }",
    "    out_value = Variant(native_ptr);",
    "#else",
    "    out_value = Variant(validated.arguments[argument_index].native_ptr);",
    "#endif",
    "    return true;",
    "  }",
    "  out_value = GodotTSXTypedValueCodec::to_variant(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_variant_argument(const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedCallFrame &call_frame, int argument_index, Variant::Type expected_type, Variant &out_value) {",
    "  const GodotTSXNativeVariantView *native_view = call_frame.native_variant_view(argument_index);",
    "  if (native_view != nullptr) {",
    "    if (native_view->input == nullptr ||",
    "        native_view->type != native_view->input->get_type() ||",
    "        (expected_type != Variant::VARIANT_MAX && native_view->type != expected_type)) {",
    "      return false;",
    "    }",
    "    out_value = *native_view->input;",
    "    return true;",
    "  }",
    "  const GodotTSXTypedArgDescriptorV2 *descriptor = call_frame.descriptor(argument_index);",
    "  if (descriptor == nullptr ||",
    "      (descriptor->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0 ||",
    "      argument_index < 0 || argument_index >= call_frame.size()) {",
    "    return false;",
    "  }",
    "  const GodotTSXTypedValue *args = call_frame.data();",
    "  if (args == nullptr || !decode_variant_value(validated, argument_index, args[argument_index], out_value)) {",
    "    return false;",
    "  }",
    "  return expected_type == Variant::VARIANT_MAX || out_value.get_type() == expected_type;",
    "}",
    "",
    "template <typename T>",
    "static bool decode_packed_variant_argument(const GodotTSXTypedCallFrame &call_frame, int argument_index, Variant::Type expected_type, T &out_value) {",
    "  const GodotTSXNativeVariantView *native_view = call_frame.native_variant_view(argument_index);",
    "  if (native_view == nullptr) {",
    "    const GodotTSXTypedArgDescriptorV2 *descriptor = call_frame.descriptor(argument_index);",
    "    if (descriptor == nullptr || (descriptor->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0) {",
    "      return false;",
    "    }",
    "    const GodotTSXTypedValue *args = call_frame.data();",
    "    if (args == nullptr) return false;",
    "    const Variant decoded = GodotTSXTypedValueCodec::to_variant(args[argument_index]);",
    "    if (decoded.get_type() != expected_type) return false;",
    "    out_value = T(decoded);",
    "    return true;",
    "  }",
    "  if (native_view->input == nullptr ||",
    "      native_view->type != expected_type ||",
    "      native_view->input->get_type() != expected_type) {",
    "    return false;",
    "  }",
    "  out_value = T(*native_view->input);",
    "  return true;",
    "}",
    "",
    "static bool make_variant_argument_array(const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedCallFrame &call_frame, int arg_count, Array &variant_args) {",
    "  for (int index = 0; index < arg_count; index += 1) {",
    "    Variant decoded_arg;",
    "    if (!decode_variant_argument(validated, call_frame, index, Variant::VARIANT_MAX, decoded_arg)) {",
    "      return false;",
    "    }",
    "    variant_args.push_back(decoded_arg);",
    "  }",
    "  return true;",
    "}",
    "",
    "static Object *require_validated_receiver_native_ptr(const GodotTSXValidatedObjectCall &validated) {",
    "  if (!validated.receiver.resolved || validated.registry == nullptr) return nullptr;",
    "  return godottsx_require_validated_native_ptr(validated.receiver);",
    "}",
    "",
    "#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED",
    "static Object *require_validated_receiver_native_ptr(const GodotTSXValidatedScalarCall &validated) {",
    "  if (!validated.receiver.resolved || validated.registry == nullptr) return nullptr;",
    "  return godottsx_require_validated_native_ptr(validated.receiver);",
    "}",
    "#endif",
    "",
    "static bool decode_validated_engine_object(const GodotTSXValidatedObjectCall &validated, int argument_index, uint32_t expected_class_id, GodotTSXEngineObjectV1 &out_value) {",
    "  out_value = nullptr;",
    "  if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||",
    "      validated.registry == nullptr) {",
    "    return false;",
    "  }",
    "  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];",
    "  if (!argument.resolved ||",
    "      !validated.registry->is_typed_class_compatible(argument.class_id, expected_class_id)) {",
    "    return false;",
    "  }",
    "  out_value = godottsx_validated_engine_object(argument);",
    "  return out_value != nullptr;",
    "}",
    "",
    "template <typename T>",
    "static bool decode_object_pointer(const GodotTSXValidatedObjectCall &validated, int argument_index, uint32_t expected_class_id, const GodotTSXTypedValue &value, T *&out_value) {",
    "  if (value.kind != GodotTSXTypedValueKind::OBJECT ||",
    "      argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||",
    "      validated.registry == nullptr) {",
    "    return false;",
    "  }",
    "  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];",
    "  Object *native_ptr = godottsx_require_validated_native_ptr(argument);",
    "  if (!argument.resolved || native_ptr == nullptr ||",
    "      !validated.registry->is_typed_object_compatible(native_ptr, argument.class_id, expected_class_id)) {",
    "    return false;",
    "  }",
    "  out_value = static_cast<T *>(native_ptr);",
    "  return true;",
    "}",
    "",
    "template <typename T>",
    "static bool decode_validated_object_pointer(const GodotTSXValidatedObjectCall &validated, int argument_index, uint32_t expected_class_id, T *&out_value) {",
    "  if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||",
    "      validated.registry == nullptr) {",
    "    return false;",
    "  }",
    "  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];",
    "  Object *native_ptr = godottsx_require_validated_native_ptr(argument);",
    "  if (!argument.resolved || native_ptr == nullptr ||",
    "      !validated.registry->is_typed_object_compatible(native_ptr, argument.class_id, expected_class_id)) {",
    "    return false;",
    "  }",
    "  out_value = static_cast<T *>(native_ptr);",
    "  return true;",
    "}",
    "",
    ] : []),
  ];

  if (emitPerClass) {
  for (const cls of emittedClasses) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      lines.push(`${emitDirectConstructThunkSignature(cls)} {`);
      lines.push(`  return memnew(${cls.name});`);
      lines.push("}");
      lines.push("");
      lines.push(`${emitConstructThunkSignature(cls)} {`);
      lines.push(`  Object *object = ${cppDirectConstructSymbol(cls.name)}();`);
      lines.push(`  const uint64_t handle = store.bind_object(object, JSB_CLASS_${cppSymbol(cls.name)}, true);`);
      lines.push("  if (handle == 0) {");
      lines.push("    memdelete(object);");
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);");
      lines.push("  }");
      lines.push("  GodotTSXTypedReturnValue typed_return;");
      lines.push("  typed_return.kind = GodotTSXTypedReturnKind::OBJECT_HANDLE;");
      lines.push(`  typed_return.typed = GodotTSXTypedValueCodec::encode_object(JSB_CLASS_${cppSymbol(cls.name)}, handle);`);
      lines.push("  GodotTSXTypedCallResult result;");
      lines.push("  result.value = typed_return;");
      lines.push("  return result;");
      lines.push("}");
      lines.push("");
    }
    for (const method of cls.methods) {
      const singleton = isSingletonClass(cls, singletonNames);
      const staticMethod = isGodotStaticMethod(method);
      const args = getArguments(method);
      const requiredArgs = requiredArgumentCount(method, `${cls.name}.${method.name}`);
      const returnType = getReturnType(method);
      const path = methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers);
      const fixedVarargStringNameReturnKind =
        directFixedVarargStringNameMethodReturnKind(cls, method, singletonNames);
      const engineTypedHostMetadata = engineTypedClosedMethodMetadata(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      );

      if (fixedVarargStringNameReturnKind !== null) {
        lines.push(`${emitDirectFixedVarargStringNameMethodThunkSignature(cls, method, fixedVarargStringNameReturnKind)} {`);
        lines.push("#if GODOTTSX_NATIVE_CALL_SPEED");
        lines.push("  if (arguments == nullptr || arguments[0] == nullptr) return false;");
        if (fixedVarargStringNameReturnKind === "int") {
          lines.push("  if (return_value == nullptr) return false;");
        }
        lines.push("  static const GodotTSXEngineMethodHandleV1 vararg_host_method =");
        lines.push("      godottsx_engine_typed_host_supports_fixed_vararg_string_name()");
        lines.push("      ? godottsx_resolve_engine_typed_vararg_method(");
        lines.push(`            "${cls.name}", "${method.name}", uint32_t(${method.hash}u),`);
        lines.push(`            GODOTTSX_ENGINE_TYPED_VARARG_STRING_NAME_${fixedVarargStringNameReturnKind.toUpperCase()})`);
        lines.push("      : nullptr;");
        lines.push("  if (vararg_host_method != nullptr) {");
        lines.push("    const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("    return engine_receiver != nullptr && godottsx_call_engine_typed_fixed_vararg_string_name(");
        lines.push("        vararg_host_method, engine_receiver, arguments[0],");
        lines.push(`        ${fixedVarargStringNameReturnKind === "int" ? "static_cast<int64_t *>(return_value)" : "nullptr"});`);
        lines.push("  }");
        lines.push("#endif");
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr || arguments == nullptr || arguments[0] == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push("  const StringName &value = *static_cast<const StringName *>(arguments[0]);");
        const directCall = `target->${godotCppIdentifier(method.name)}(value)`;
        if (fixedVarargStringNameReturnKind === "void") {
          lines.push(`  ${directCall};`);
        } else {
          lines.push("  if (return_value == nullptr) return false;");
          lines.push(`  *static_cast<int64_t *>(return_value) = static_cast<int64_t>(${directCall});`);
        }
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      if (supportsGeneratedDirectRequiredObjectMethod(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      )) {
        lines.push(`${emitDirectRequiredObjectMethodThunkSignature(cls, method)} {`);
        lines.push("  if (!validated.receiver.resolved || validated.registry == nullptr) return false;");
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        const directCallArgs = [];
        const engineCallArgs = [];
        const requiredObjectArguments = [];
        for (let index = 0; index < requiredArgs; index += 1) {
          const arg = args[index];
          const type = normalizeType(arg.type);
          const cppType = cppArgType(type);
          const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
          directCallArgs.push(name);
          const engineName = `${name}_engine_object`;
          lines.push(`  GodotTSXEngineObjectV1 ${engineName} = nullptr;`);
          lines.push(`  if (!decode_validated_engine_object(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, ${engineName})) return false;`);
          engineCallArgs.push(engineName);
          requiredObjectArguments.push({ index, type, cppType, name });
        }
        for (let index = requiredArgs; index < args.length; index += 1) {
          const arg = args[index];
          const type = normalizeType(arg.type);
          const cppType = cppArgType(type);
          const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
          const defaultExpression = cppDefaultArgumentExpression(
            arg,
            `${cls.name}.${method.name}.${arg.name || index}`,
          );
          if (isRefCountedClass(type) && defaultExpression === "nullptr") {
            lines.push(`  ${cppType} ${name};`);
          } else {
            lines.push(`  ${cppInitializedDeclaration(cppType, name, defaultExpression)}`);
          }
          directCallArgs.push(name);
          engineCallArgs.push(name);
        }
        if (engineTypedHostMetadata !== null) {
          lines.push(...emitEngineTypedArgumentCarriers(
            engineTypedHostMetadata,
            engineCallArgs,
            true,
          ));
          lines.push(...emitEngineTypedMethodDescriptor(
            engineTypedHostMetadata,
          ));
          lines.push(...emitEngineHostAvailabilityLines());
          lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
          lines.push("      ? godottsx_resolve_engine_typed_method_descriptor(");
          lines.push(`            "${cls.name}",`);
          lines.push(`            "${method.name}",`);
          lines.push(`            uint32_t(${method.hash}u),`);
          lines.push("            engine_descriptor)");
          lines.push("      : nullptr;");
          lines.push("  if (engine_host_available) {");
          lines.push("    return engine_host_method != nullptr && godottsx_call_engine_typed_raw_ptrcall(");
          lines.push("        engine_host_method,");
          lines.push("        engine_receiver,");
          lines.push(`        ${args.length > 0 ? "engine_arguments" : "nullptr"},`);
          lines.push("        nullptr);");
          lines.push("  }");
        }
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        for (const { index, type, cppType, name } of requiredObjectArguments) {
          lines.push(`  ${cppVariableDeclaration(cppType, name)}`);
          lines.push(`  if (!decode_validated_object_pointer<${godotCppClassName(type)}>(validated, ${index}, JSB_CLASS_${cppSymbol(type)}, ${name})) return false;`);
        }
        lines.push(`  target->${method.name}(${directCallArgs.join(", ")});`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      if (supportsGeneratedDirectDestructiveMethod(cls, method, singletonNames)) {
        lines.push(`${emitDirectDestructiveMethodThunkSignature(cls, method)} {`);
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push(`  target->${godotCppIdentifier(method.name)}();`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      const zeroArgScalarKind = directZeroArgScalarMethodKind(
        cls,
        method,
        singletonNames,
      );
      if (zeroArgScalarKind !== null) {
        lines.push(`${emitDirectZeroArgScalarMethodThunkSignature(cls, method, zeroArgScalarKind)} {`);
        lines.push("  if (!validated.receiver.resolved) return false;");
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        const directCallArgs = [];
        for (let index = 0; index < args.length; index += 1) {
          const arg = args[index];
          const type = normalizeType(arg.type);
          const cppType = cppArgType(type);
          const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
          const defaultExpression = cppDefaultArgumentExpression(
            arg,
            `${cls.name}.${method.name}.${arg.name || index}`,
          );
          lines.push(`  ${cppInitializedDeclaration(cppType, name, defaultExpression)}`);
          directCallArgs.push(name);
        }
        if (args.length === 0) {
          const engineSignature = zeroArgScalarKind === "bool"
            ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN"
            : zeroArgScalarKind === "int"
              ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN"
              : "GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN";
          const engineCall = zeroArgScalarKind === "bool"
            ? "godottsx_call_engine_typed_bool_return"
            : zeroArgScalarKind === "int"
              ? "godottsx_call_engine_typed_int_return"
              : "godottsx_call_engine_typed_float_return";
          lines.push(...emitEngineHostAvailabilityLines());
          lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
          lines.push("      ? godottsx_resolve_engine_typed_method(");
          lines.push(`            "${cls.name}",`);
          lines.push(`            "${method.name}",`);
          lines.push(`            uint32_t(${method.hash}u),`);
          lines.push(`            ${engineSignature})`);
          lines.push("      : nullptr;");
          lines.push("  if (engine_host_available) {");
          lines.push("    if (engine_host_method == nullptr) return false;");
          lines.push(`    out_value = ${engineCall}(`);
          lines.push("        engine_host_method,");
          lines.push("        engine_receiver);");
          lines.push("    return true;");
          lines.push("  }");
        } else if (engineTypedHostMetadata !== null) {
          lines.push(...emitEngineTypedArgumentCarriers(
            engineTypedHostMetadata,
            directCallArgs,
          ));
          lines.push(...emitEngineTypedMethodDescriptor(
            engineTypedHostMetadata,
          ));
          lines.push(...emitEngineHostAvailabilityLines());
          lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
          lines.push("      ? godottsx_resolve_engine_typed_method_descriptor(");
          lines.push(`            "${cls.name}",`);
          lines.push(`            "${method.name}",`);
          lines.push(`            uint32_t(${method.hash}u),`);
          lines.push("            engine_descriptor)");
          lines.push("      : nullptr;");
          lines.push("  if (engine_host_available) {");
          lines.push("    if (engine_host_method == nullptr) return false;");
          lines.push(`    ${rawScalarCarrierCppType(zeroArgScalarKind)} engine_return{};`);
          lines.push("    if (!godottsx_call_engine_typed_raw_ptrcall_unfused(");
          lines.push("            engine_host_method,");
          lines.push("            engine_receiver,");
          lines.push("            engine_arguments,");
          lines.push("            &engine_return)) return false;");
          lines.push(`    out_value = ${rawScalarTypedResultExpression(zeroArgScalarKind, "engine_return")};`);
          lines.push("    return true;");
          lines.push("  }");
        }
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        const scalarExpression = `target->${method.name}(${directCallArgs.join(", ")})`;
        lines.push(zeroArgScalarKind === "bool"
          ? `  out_value = ${scalarExpression};`
          : zeroArgScalarKind === "int"
            ? `  out_value = static_cast<int64_t>(${scalarExpression});`
            : `  out_value = static_cast<double>(${scalarExpression});`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }


      const singleScalarArgVoidKind = directSingleScalarArgVoidMethodKind(
        cls,
        method,
        singletonNames,
      );
      if (singleScalarArgVoidKind !== null) {
        lines.push(`${emitDirectSingleScalarArgVoidMethodThunkSignature(cls, method, singleScalarArgVoidKind)} {`);
        lines.push("  if (!validated.receiver.resolved) return false;");
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        const engineSignature = singleScalarArgVoidKind === "bool"
          ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID"
          : singleScalarArgVoidKind === "int"
            ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_VOID"
            : "GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_VOID";
        const engineCall = singleScalarArgVoidKind === "bool"
          ? "godottsx_call_engine_typed_bool_arg_void"
          : singleScalarArgVoidKind === "int"
            ? "godottsx_call_engine_typed_int_arg_void"
            : "godottsx_call_engine_typed_float_arg_void";
        lines.push(...emitEngineHostAvailabilityLines());
        lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
        lines.push("      ? godottsx_resolve_engine_typed_method(");
        lines.push(`            "${cls.name}",`);
        lines.push(`            "${method.name}",`);
        lines.push(`            uint32_t(${method.hash}u),`);
        lines.push(`            ${engineSignature})`);
        lines.push("      : nullptr;");
        lines.push("  if (engine_host_available) {");
        lines.push(`    return engine_host_method != nullptr && ${engineCall}(`);
        lines.push("        engine_host_method,");
        lines.push("        engine_receiver,");
        lines.push("        value);");
        lines.push("  }");
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push(`  target->${method.name}(value);`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      const twoScalarArgVoidKinds = directTwoScalarArgVoidMethodKinds(
        cls,
        method,
        singletonNames,
      );
      if (twoScalarArgVoidKinds !== null) {
        lines.push(`${emitDirectTwoScalarArgVoidMethodThunkSignature(cls, method)} {`);
        lines.push("  if (!validated.receiver.resolved || arguments == nullptr) return false;");
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        lines.push("  static const uint32_t engine_argument_kinds[] = {");
        for (const kind of twoScalarArgVoidKinds) {
          lines.push(`      ${engineTypedValueKindConstant(kind)},`);
        }
        lines.push("  };");
        lines.push("  static const GodotTSXEngineTypedMethodDescriptorV1 engine_descriptor = {");
        lines.push("      uint32_t(sizeof(GodotTSXEngineTypedMethodDescriptorV1)),");
        lines.push("      GODOTTSX_ENGINE_TYPED_VALUE_VOID,");
        lines.push("      2u,");
        lines.push("      engine_argument_kinds,");
        lines.push("  };");
        lines.push(...emitEngineHostAvailabilityLines());
        lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
        lines.push("      ? godottsx_resolve_engine_typed_method_descriptor(");
        lines.push(`            "${cls.name}",`);
        lines.push(`            "${method.name}",`);
        lines.push(`            uint32_t(${method.hash}u),`);
        lines.push("            engine_descriptor)");
        lines.push("      : nullptr;");
        lines.push("  if (engine_host_available) {");
        lines.push("    return engine_host_method != nullptr && godottsx_call_engine_typed_raw_ptrcall(");
        lines.push("        engine_host_method,");
        lines.push("        engine_receiver,");
        lines.push("        arguments,");
        lines.push("        nullptr);");
        lines.push("  }");
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        const rawArgumentNames = [];
        for (let index = 0; index < args.length; index += 1) {
          const type = normalizeType(args[index].type);
          const name = `raw_argument_${index}`;
          rawArgumentNames.push(name);
          lines.push(`  const ${cppArgType(type)} ${name} = ${rawScalarFallbackExpression(type, twoScalarArgVoidKinds[index], index)};`);
        }
        lines.push(`  target->${method.name}(${rawArgumentNames.join(", ")});`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      const twoScalarArgScalarReturnKinds =
        directTwoScalarArgScalarReturnMethodKinds(
          cls,
          method,
          singletonNames,
        );
      if (twoScalarArgScalarReturnKinds !== null) {
        const { argumentKinds, returnKind } = twoScalarArgScalarReturnKinds;
        lines.push(`${emitDirectTwoScalarArgScalarReturnMethodThunkSignature(cls, method)} {`);
        lines.push("  if (!validated.receiver.resolved || arguments == nullptr || return_value == nullptr) return false;");
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        lines.push("  static const uint32_t engine_argument_kinds[] = {");
        for (const kind of argumentKinds) {
          lines.push(`      ${engineTypedValueKindConstant(kind)},`);
        }
        lines.push("  };");
        lines.push("  static const GodotTSXEngineTypedMethodDescriptorV1 engine_descriptor = {");
        lines.push("      uint32_t(sizeof(GodotTSXEngineTypedMethodDescriptorV1)),");
        lines.push(`      ${engineTypedValueKindConstant(returnKind)},`);
        lines.push("      2u,");
        lines.push("      engine_argument_kinds,");
        lines.push("  };");
        lines.push(...emitEngineHostAvailabilityLines());
        lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
        lines.push("      ? godottsx_resolve_engine_typed_method_descriptor(");
        lines.push(`            "${cls.name}",`);
        lines.push(`            "${method.name}",`);
        lines.push(`            uint32_t(${method.hash}u),`);
        lines.push("            engine_descriptor)");
        lines.push("      : nullptr;");
        lines.push("  if (engine_host_available) {");
        lines.push("    return engine_host_method != nullptr && godottsx_call_engine_typed_raw_ptrcall(");
        lines.push("        engine_host_method,");
        lines.push("        engine_receiver,");
        lines.push("        arguments,");
        lines.push("        return_value);");
        lines.push("  }");
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        const rawArgumentNames = [];
        for (let index = 0; index < args.length; index += 1) {
          const type = normalizeType(args[index].type);
          const name = `raw_argument_${index}`;
          rawArgumentNames.push(name);
          lines.push(`  const ${cppArgType(type)} ${name} = ${rawScalarFallbackExpression(type, argumentKinds[index], index)};`);
        }
        lines.push(`  const auto raw_result = target->${method.name}(${rawArgumentNames.join(", ")});`);
        lines.push(`  *static_cast<${rawScalarCarrierCppType(returnKind)} *>(return_value) = ${rawScalarReturnFallbackExpression(returnKind, "raw_result")};`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      const multiScalarKinds = directMultiScalarMethodKinds(
        cls,
        method,
        singletonNames,
      );
      if (multiScalarKinds !== null) {
        const { argumentKinds, returnKind } = multiScalarKinds;
        const isVoidReturn = returnKind === "void";
        lines.push(`${isVoidReturn
          ? emitDirectMultiScalarArgVoidMethodThunkSignature(cls, method)
          : emitDirectMultiScalarArgScalarReturnMethodThunkSignature(cls, method)} {`);
        lines.push(`  if (!validated.receiver.resolved || arguments == nullptr${isVoidReturn ? "" : " || return_value == nullptr"}) return false;`);
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) return false;");
        lines.push("  static const uint32_t engine_argument_kinds[] = {");
        for (const kind of argumentKinds) {
          lines.push(`      ${engineTypedValueKindConstant(kind)},`);
        }
        lines.push("  };");
        lines.push("  static const GodotTSXEngineTypedMethodDescriptorV1 engine_descriptor = {");
        lines.push("      uint32_t(sizeof(GodotTSXEngineTypedMethodDescriptorV1)),");
        lines.push(`      ${engineTypedValueKindConstant(returnKind)},`);
        lines.push(`      ${argumentKinds.length}u,`);
        lines.push("      engine_argument_kinds,");
        lines.push("  };");
        lines.push(...emitEngineHostAvailabilityLines());
        lines.push("  static const GodotTSXEngineMethodHandleV1 engine_host_method = engine_host_available");
        lines.push("      ? godottsx_resolve_engine_typed_method_descriptor(");
        lines.push(`            "${cls.name}",`);
        lines.push(`            "${method.name}",`);
        lines.push(`            uint32_t(${method.hash}u),`);
        lines.push("            engine_descriptor)");
        lines.push("      : nullptr;");
        lines.push("  if (engine_host_available) {");
        lines.push("    return engine_host_method != nullptr && godottsx_call_engine_typed_raw_ptrcall(");
        lines.push("        engine_host_method,");
        lines.push("        engine_receiver,");
        lines.push("        arguments,");
        lines.push(`        ${isVoidReturn ? "nullptr" : "return_value"});`);
        lines.push("  }");
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        const rawArgumentNames = [];
        for (let index = 0; index < args.length; index += 1) {
          const type = normalizeType(args[index].type);
          const name = `raw_argument_${index}`;
          rawArgumentNames.push(name);
          lines.push(`  const ${cppArgType(type)} ${name} = ${rawScalarFallbackExpression(type, argumentKinds[index], index)};`);
        }
        if (isVoidReturn) {
          lines.push(`  target->${method.name}(${rawArgumentNames.join(", ")});`);
        } else {
          lines.push(`  const auto raw_result = target->${method.name}(${rawArgumentNames.join(", ")});`);
          lines.push(`  *static_cast<${rawScalarCarrierCppType(returnKind)} *>(return_value) = ${rawScalarReturnFallbackExpression(returnKind, "raw_result")};`);
        }
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
      }

      const nativeMethod = activeNativeMethodSpecs.has(nativeMethodKey(cls, method));
      if (nativeMethod) lines.push("#if !defined(GODOTTSX_WITH_V8)");
      lines.push(`${emitThunkSignature(cls, method)} {`);
      lines.push(`  // Typed ABI method id: ${method.methodId}`);
      lines.push("  const GodotTSXTypedValue *args = call_frame.data();");
      lines.push("  const int arg_count = call_frame.size();");

      const varargMethod = method.isVararg || method.is_vararg;
      const argumentCountChecks = [];
      if (varargMethod) {
        if (requiredArgs > 0) argumentCountChecks.push(`arg_count < ${requiredArgs}`);
        argumentCountChecks.push("arg_count > GODOTTSX_TYPED_MAX_ARGS");
      } else if (requiredArgs === args.length) {
        argumentCountChecks.push(`arg_count != ${args.length}`);
      } else {
        if (requiredArgs > 0) argumentCountChecks.push(`arg_count < ${requiredArgs}`);
        argumentCountChecks.push(`arg_count > ${args.length}`);
      }
      if (args.length > 0) argumentCountChecks.push("(arg_count > 0 && args == nullptr)");
      lines.push(`  if (${argumentCountChecks.join(" || ")}) {`);
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");

      const usesGeneratedEngineHost =
        engineTypedHostMetadata !== null && path !== "variant-slow-path";
      const wrapperlessEngineReceiver =
        usesGeneratedEngineHost && !staticMethod && !singleton;

      if (staticMethod) {
        lines.push("  (void)validated;");
      } else if (singleton) {
        const cppClassName = godotCppClassName(cls.name);
        lines.push("  (void)validated;");
        lines.push(`  ${cppClassName} *target = ${cppClassName}::get_singleton();`);
        lines.push("  if (target == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
      } else if (wrapperlessEngineReceiver) {
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
      } else {
        const cppClassName = godotCppClassName(cls.name);
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) {");
          lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        lines.push(`  ${cppClassName} *target = static_cast<${cppClassName} *>(receiver_native);`);
      }

      if (path === "variant-slow-path") {
        if (varargMethod) lines.push(`  if (arg_count > ${args.length}) {`);
        const indent = varargMethod ? "    " : "  ";
        lines.push(`${indent}Array variant_args;`);
        lines.push(`${indent}if (!make_variant_argument_array(validated, call_frame, arg_count, variant_args)) {`);
        lines.push(`${indent}  return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);`);
        lines.push(`${indent}}`);
        if (returnType === "void") {
          lines.push(`${indent}target->callv(StringName(${JSON.stringify(method.name)}), variant_args);`);
          lines.push(...emitMutationStaging(args, [], index => `variant_args[${index}]`).map(line => varargMethod ? `  ${line}` : line));
          lines.push(`${indent}return GodotTSXTypedCallResult();`);
        } else {
          lines.push(`${indent}Variant ret = target->callv(StringName(${JSON.stringify(method.name)}), variant_args);`);
          lines.push(...emitMutationStaging(args, [], index => `variant_args[${index}]`).map(line => varargMethod ? `  ${line}` : line));
          lines.push(`${indent}return make_variant_slow_path_result(ret);`);
        }
        if (varargMethod) {
          lines.push("  }");
        } else {
          lines.push("}");
          if (nativeMethod) lines.push("#endif");
          lines.push("");
          continue;
        }
      }

      const decodedArgs = [];
      const fallbackDecodedArgs = [];
      for (let index = 0; index < args.length; index += 1) {
        const context = `${cls.name}.${method.name}.${args[index].name || index}`;
        const rawEngineObject = usesGeneratedEngineHost &&
          engineTypedHostMetadata.arguments[index].kind === "object";
        const decoded = rawEngineObject
          ? emitDecodeEngineObjectArgument(
              args[index],
              index,
              exposedClassNames,
              context,
            )
          : hasGodotDefaultValue(args[index])
            ? emitDecodeArgumentWithDefault(
                args[index],
                index,
                exposedClassNames,
                context,
              )
            : emitDecodeArgument(args[index], index, exposedClassNames);
        decodedArgs.push(decoded.name);
        fallbackDecodedArgs.push(rawEngineObject ? null : decoded.name);
        lines.push(...decoded.lines);
      }

      if (twoScalarArgVoidKinds !== null) {
        const carrierNames = [];
        for (let index = 0; index < decodedArgs.length; index += 1) {
          const name = `engine_argument_${index}`;
          carrierNames.push(name);
          lines.push(`  const ${rawScalarCarrierCppType(twoScalarArgVoidKinds[index])} ${name} = ${rawScalarCarrierExpression(twoScalarArgVoidKinds[index], decodedArgs[index])};`);
        }
        lines.push(`  const void *engine_arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
        lines.push("  (void)store;");
        lines.push(`  if (!${cppDirectTwoScalarArgVoidMethodSymbol(cls.name, method.name)}(validated, engine_arguments)) {`);
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
        lines.push("  return GodotTSXTypedCallResult();");
        lines.push("}");
        if (nativeMethod) lines.push("#endif");
        lines.push("");
        continue;
      }

      if (twoScalarArgScalarReturnKinds !== null) {
        const { argumentKinds, returnKind } = twoScalarArgScalarReturnKinds;
        const carrierNames = [];
        for (let index = 0; index < decodedArgs.length; index += 1) {
          const name = `engine_argument_${index}`;
          carrierNames.push(name);
          lines.push(`  const ${rawScalarCarrierCppType(argumentKinds[index])} ${name} = ${rawScalarCarrierExpression(argumentKinds[index], decodedArgs[index])};`);
        }
        lines.push(`  const void *engine_arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
        lines.push(`  ${rawScalarCarrierCppType(returnKind)} engine_return{};`);
        lines.push("  (void)store;");
        lines.push(`  if (!${cppDirectTwoScalarArgScalarReturnMethodSymbol(cls.name, method.name)}(validated, engine_arguments, &engine_return)) {`);
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
        lines.push(...emitReturnResult(
          returnType,
          exposedClassNames,
          rawScalarTypedResultExpression(returnKind, "engine_return"),
        ));
        lines.push("}");
        if (nativeMethod) lines.push("#endif");
        lines.push("");
        continue;
      }

      if (multiScalarKinds !== null) {
        const { argumentKinds, returnKind } = multiScalarKinds;
        const carrierNames = [];
        for (let index = 0; index < decodedArgs.length; index += 1) {
          const name = `engine_argument_${index}`;
          carrierNames.push(name);
          lines.push(`  const ${rawScalarCarrierCppType(argumentKinds[index])} ${name} = ${rawScalarCarrierExpression(argumentKinds[index], decodedArgs[index])};`);
        }
        lines.push(`  const void *engine_arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
        lines.push("  (void)store;");
        if (returnKind === "void") {
          lines.push(`  if (!${cppDirectMultiScalarArgVoidMethodSymbol(cls.name, method.name)}(validated, engine_arguments)) {`);
          lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
          lines.push("  }");
          lines.push("  return GodotTSXTypedCallResult();");
        } else {
          lines.push(`  ${rawScalarCarrierCppType(returnKind)} engine_return{};`);
          lines.push(`  if (!${cppDirectMultiScalarArgScalarReturnMethodSymbol(cls.name, method.name)}(validated, engine_arguments, &engine_return)) {`);
          lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
          lines.push("  }");
          lines.push(...emitReturnResult(
            returnType,
            exposedClassNames,
            rawScalarTypedResultExpression(returnKind, "engine_return"),
          ));
        }
        lines.push("}");
        if (nativeMethod) lines.push("#endif");
        lines.push("");
        continue;
      }

      if (usesGeneratedEngineHost) {
        const receiverExpression = staticMethod
          ? "nullptr"
          : singleton
            ? "target->_owner"
            : "engine_receiver";
        lines.push(...emitEngineTypedHostMethodCall(
          cls,
          method,
          engineTypedHostMetadata,
          decodedArgs,
          returnType,
          exposedClassNames,
          {
            receiverExpression,
            rawObjectArguments: true,
          },
        ));

        if (wrapperlessEngineReceiver) {
          const cppClassName = godotCppClassName(cls.name);
          lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
          lines.push("  if (receiver_native == nullptr) {");
          lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
          lines.push("  }");
          lines.push(`  ${cppClassName} *target = static_cast<${cppClassName} *>(receiver_native);`);
        }
        for (let index = 0; index < args.length; index += 1) {
          if (fallbackDecodedArgs[index] !== null) continue;
          const decoded = hasGodotDefaultValue(args[index])
            ? emitDecodeArgumentWithDefault(
                args[index],
                index,
                exposedClassNames,
                `${cls.name}.${method.name}.${args[index].name || index}`,
              )
            : emitDecodeArgument(args[index], index, exposedClassNames);
          fallbackDecodedArgs[index] = decoded.name;
          lines.push(...decoded.lines);
        }
      }

      const directCallArguments = usesGeneratedEngineHost
        ? fallbackDecodedArgs
        : decodedArgs;
      const directCallLines = directMethodCallLines(
        cls,
        method,
        returnType,
        directCallArguments,
        exposedClassNames,
      );
      lines.push(...insertBeforeFinalReturn(
        directCallLines,
        emitMutationStaging(args, directCallArguments),
      ));
      lines.push("}");
      if (nativeMethod) lines.push("#endif");
      lines.push("");
    }

    for (const property of cls.properties) {
      const propertyType = effectivePropertyAccessorAbiType(cls, property);
      const path = propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers);
      const usePropertyFallback = path === "variant-slow-path";
      const readonlyProperty = isReadonlyProperty(property);
      const scalarKind = directScalarPropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const flatValueKind = directFlatValuePropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const nativeVariantAccessor = supportsDirectNativeVariantPropertyAccessor(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const getterHostAccessor = usePropertyFallback
        ? null
        : engineTypedPropertyAccessorMetadata(
            cls,
            property,
            "get",
            singletonNames,
            exposedClassNames,
          );
      const setterHostAccessor = usePropertyFallback || readonlyProperty
        ? null
        : engineTypedPropertyAccessorMetadata(
            cls,
            property,
            "set",
            singletonNames,
            exposedClassNames,
          );
      if (
        ENGINE_TYPED_HOST_PROPERTY_DISPATCH &&
        !usePropertyFallback &&
        (getterHostAccessor === null ||
          (!readonlyProperty && setterHostAccessor === null))
      ) {
        throw new Error(
          `Direct property '${cls.name}.${property.name}' cannot close its Engine Typed Host accessor metadata.`,
        );
      }

      if (scalarKind !== "GodotTSXTypedScalarKind::NONE") {
        const engineScalar = engineTypedScalarPropertyMetadata(scalarKind);
        lines.push(`${emitScalarPropertyThunkSignature(cls, property, "get")} {`);
        lines.push("  if (engine_receiver == nullptr) return false;");
        if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && getterHostAccessor) {
          const { method, metadata } = getterHostAccessor;
          if (metadata.returnValue.kind !== engineScalar.reportKind) {
            throw new Error(
              `Scalar getter '${cls.name}.${property.name}' Host return kind does not match ${engineScalar.reportKind}.`,
            );
          }
          lines.push(...emitEngineTypedPropertyRawCall(
            cls,
            method,
            metadata,
            propertyAccessorArgumentExpressions(cls, property, "get"),
            {
              lines: [
                `    ${rawScalarCarrierCppType(metadata.returnValue.kind)} engine_property_return{};`,
              ],
              pointerName: "&engine_property_return",
            },
            [
              `out_value.${engineScalar.valueField} = ${rawScalarTypedResultExpression(metadata.returnValue.kind, "engine_property_return")};`,
              "return true;",
            ],
            "return false;",
            { receiverExpression: "engine_receiver" },
          ));
        }
        lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
        lines.push("  if (receiver == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
        lines.push(scalarPropertyGetterAssignment(
          propertyType,
          directPropertyGetterCallExpression(cls, property),
        ));
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
        if (!readonlyProperty) {
          lines.push(`${emitScalarPropertyThunkSignature(cls, property, "set")} {`);
          lines.push("  if (engine_receiver == nullptr) return false;");
          if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && setterHostAccessor) {
            const { method, metadata } = setterHostAccessor;
            lines.push(...emitEngineTypedPropertyRawCall(
              cls,
              method,
              metadata,
              propertyAccessorArgumentExpressions(
                cls,
                property,
                "set",
                scalarPropertySetterExpression(propertyType),
              ),
              engineTypedIgnoredReturnCarrier(method, metadata),
              ["return true;"],
              "return false;",
              { receiverExpression: "engine_receiver" },
            ));
          }
          lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
          lines.push("  if (receiver == nullptr) return false;");
          lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
          lines.push(`  ${directPropertySetterCallExpression(cls, property, scalarPropertySetterExpression(propertyType))};`);
          lines.push("  return true;");
          lines.push("}");
          lines.push("");
        }
      }

      if (flatValueKind !== "GodotTSXTypedFlatValueKind::NONE") {
        lines.push(`${emitFlatPropertyThunkSignature(cls, property, "get")} {`);
        lines.push("  if (engine_receiver == nullptr) return false;");
        if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && getterHostAccessor) {
          const { method, metadata } = getterHostAccessor;
          lines.push(...emitEngineTypedPropertyRawCall(
            cls,
            method,
            metadata,
            propertyAccessorArgumentExpressions(cls, property, "get"),
            {
              lines: [
                `    ${engineTypedReturnCarrierCppType(metadata.returnValue, getReturnType(method))} engine_property_return{};`,
              ],
              pointerName: "&engine_property_return",
            },
            [
              "out_value = GodotTSXTypedFlatValueCodec::encode(engine_property_return);",
              `return out_value.kind == ${flatValueKind};`,
            ],
            "return false;",
            { receiverExpression: "engine_receiver" },
          ));
        }
        lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
        lines.push("  if (receiver == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
        lines.push(`  out_value = GodotTSXTypedFlatValueCodec::encode(${directPropertyGetterCallExpression(cls, property)});`);
        lines.push(`  return out_value.kind == ${flatValueKind};`);
        lines.push("}");
        lines.push("");
        if (!readonlyProperty) {
          lines.push(`${emitFlatPropertyThunkSignature(cls, property, "set")} {`);
          lines.push("  if (engine_receiver == nullptr) return false;");
          lines.push(`  ${godotCppClassName(propertyType)} decoded_value;`);
          lines.push("  if (!GodotTSXTypedFlatValueCodec::decode(value, decoded_value)) return false;");
          if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && setterHostAccessor) {
            const { method, metadata } = setterHostAccessor;
            lines.push(...emitEngineTypedPropertyRawCall(
              cls,
              method,
              metadata,
              propertyAccessorArgumentExpressions(
                cls,
                property,
                "set",
                "decoded_value",
              ),
              engineTypedIgnoredReturnCarrier(method, metadata),
              ["return true;"],
              "return false;",
              { receiverExpression: "engine_receiver" },
            ));
          }
          lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
          lines.push("  if (receiver == nullptr) return false;");
          lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
          lines.push(`  ${directPropertySetterCallExpression(cls, property, "decoded_value")};`);
          lines.push("  return true;");
          lines.push("}");
          lines.push("");
        }
      }

      if (nativeVariantAccessor) {
        lines.push(`${emitNativeVariantPropertyThunkSignature(cls, property, "get")} {`);
        lines.push("  if (engine_receiver == nullptr) return false;");
        if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && getterHostAccessor) {
          const { method, metadata } = getterHostAccessor;
          const physicalReturnType = engineTypedReturnCarrierCppType(metadata.returnValue, getReturnType(method));
          const fixedContainerReturn = physicalReturnType === "Array" || physicalReturnType === "Dictionary";
          const containerVariantKind = physicalReturnType === "Array" ? "ARRAY" : "DICTIONARY";
          lines.push(...emitEngineTypedPropertyRawCall(
            cls,
            method,
            metadata,
            propertyAccessorArgumentExpressions(cls, property, "get"),
            {
              lines: [
                ...(fixedContainerReturn ? [
                  "#if GODOTTSX_NATIVE_CALL_SPEED",
                  `    GodotTSXNativeContainerReturnFrame<Variant::${containerVariantKind}> engine_property_return(return_seeds);`,
                  "    void *engine_property_return_ptr = engine_property_return.native_ptr();",
                  "    if (engine_property_return_ptr == nullptr) return false;",
                  "#else",
                  `    ${physicalReturnType} engine_property_return{};`,
                  "    void *engine_property_return_ptr = &engine_property_return;",
                  "#endif",
                ] : [`    ${physicalReturnType} engine_property_return{};`]),
              ],
              pointerName: fixedContainerReturn ? "engine_property_return_ptr" : "&engine_property_return",
            },
            [
              ...(fixedContainerReturn ? [
                "#if GODOTTSX_NATIVE_CALL_SPEED",
                "out_value = engine_property_return.take_value();",
                "#else",
                "out_value = Variant(engine_property_return);",
                "#endif",
              ] : ["out_value = Variant(engine_property_return);"]),
              "return true;",
            ],
            "return false;",
            { receiverExpression: "engine_receiver" },
          ));
        }
        lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
        lines.push("  if (receiver == nullptr) return false;");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
        lines.push(`  out_value = Variant(${directPropertyGetterCallExpression(cls, property)});`);
        lines.push("  return true;");
        lines.push("}");
        lines.push("");
        if (!readonlyProperty) {
          lines.push(`${emitNativeVariantPropertyThunkSignature(cls, property, "set")} {`);
          lines.push("  if (engine_receiver == nullptr) return false;");
          // Host PtrToArg owns element conversion. A logical TypedArray here would
          // run the same engine conversion once before ptrcall and once inside it.
          const hostInputCarrier = ENGINE_TYPED_HOST_PROPERTY_DISPATCH && setterHostAccessor
            ? engineTypedPropertyInputCarrierCppType(propertyType) : null;
          const hostInputName = hostInputCarrier ? "engine_property_argument" : "decoded_value";
          lines.push(...directNativeVariantPropertyDecodeLines(propertyType, "value", hostInputName, hostInputCarrier));
          if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && setterHostAccessor) {
            const { method, metadata } = setterHostAccessor;
            lines.push(...emitEngineTypedPropertyRawCall(
              cls,
              method,
              metadata,
              propertyAccessorArgumentExpressions(
                cls,
                property,
                "set",
                hostInputName,
              ),
              engineTypedIgnoredReturnCarrier(method, metadata),
              ["return true;"],
              "return false;",
              { receiverExpression: "engine_receiver" },
            ));
          }
          if (hostInputCarrier) {
            lines.push(`  ${cppArgType(propertyType)} decoded_value(engine_property_argument);`);
          }
          lines.push("  Object *receiver = internal::get_object_instance_binding(static_cast<GodotObject *>(engine_receiver));");
          lines.push("  if (receiver == nullptr) return false;");
          lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver);`);
          lines.push(`  ${directPropertySetterCallExpression(cls, property, "decoded_value")};`);
          lines.push("  return true;");
          lines.push("}");
          lines.push("");
        }
      }

      lines.push(`${emitPropertyThunkSignature(cls, property, "get")} {`);
      lines.push(`  // Typed ABI property id: ${property.propertyId}`);
      lines.push("  if (arg_count != 0) {");
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      if (usePropertyFallback) {
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push(`  Variant ret = target->get(StringName(${JSON.stringify(property.name)}));`);
        lines.push("  return make_variant_slow_path_result(ret);");
        lines.push("}");
        lines.push("");
      } else {
        lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
        lines.push("  if (engine_receiver == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && getterHostAccessor) {
          lines.push(...emitEngineTypedHostMethodCall(
            cls,
            getterHostAccessor.method,
            getterHostAccessor.metadata,
            propertyAccessorArgumentExpressions(cls, property, "get"),
            propertyType,
            exposedClassNames,
            {
              receiverExpression: "engine_receiver",
              rawObjectArguments: true,
            },
          ));
        }
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push(...directPropertyGetLines(cls, property, propertyType, exposedClassNames));
        lines.push("}");
        lines.push("");
      }

      if (readonlyProperty) {
        continue;
      }

      lines.push(`${emitPropertyThunkSignature(cls, property, "set")} {`);
      lines.push(`  // Typed ABI property id: ${property.propertyId}`);
      lines.push("  if (arg_count != 1 || args == nullptr) {");
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      if (usePropertyFallback) {
        lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
        lines.push("  if (receiver_native == nullptr) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
        lines.push("  Variant property_value;");
        lines.push("  if (!decode_variant_value(validated, 0, args[0], property_value)) {");
        lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
        lines.push(`  target->set(StringName(${JSON.stringify(property.name)}), property_value);`);
        lines.push("  return GodotTSXTypedCallResult();");
        lines.push("}");
        lines.push("");
        continue;
      }
      lines.push("  const GodotTSXEngineObjectV1 engine_receiver = godottsx_validated_engine_object(validated.receiver);");
      lines.push("  if (engine_receiver == nullptr) {");
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
      lines.push("  }");
      const propertyArgument = { name: "value", type: propertyType };
      const rawObjectValue = setterHostAccessor !== null &&
        setterHostAccessor.metadata.arguments.some(
          (argument) => argument.kind === "object",
        );
      const decoded = rawObjectValue
        ? emitDecodeEngineObjectArgument(
            propertyArgument,
            0,
            exposedClassNames,
            `${cls.name}.${property.name}.value`,
          )
        : emitDecodeArgument(
            propertyArgument,
            0,
            exposedClassNames,
            { callFrame: false },
          );
      lines.push(...decoded.lines);
      if (ENGINE_TYPED_HOST_PROPERTY_DISPATCH && setterHostAccessor) {
        const { method, metadata } = setterHostAccessor;
        lines.push(...emitEngineTypedPropertyRawCall(
          cls,
          method,
          metadata,
          propertyAccessorArgumentExpressions(
            cls,
            property,
            "set",
            decoded.name,
          ),
          engineTypedIgnoredReturnCarrier(method, metadata),
          ["return GodotTSXTypedCallResult();"],
          "return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);",
          {
            receiverExpression: "engine_receiver",
            rawObjectArguments: true,
          },
        ));
      }
      lines.push("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");
      lines.push("  if (receiver_native == nullptr) {");
      lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
      lines.push("  }");
      lines.push(`  ${godotCppClassName(cls.name)} *target = static_cast<${godotCppClassName(cls.name)} *>(receiver_native);`);
      let fallbackPropertyValue = decoded.name;
      if (rawObjectValue) {
        const fallbackDecoded = emitDecodeArgument(
          propertyArgument,
          0,
          exposedClassNames,
          { callFrame: false },
        );
        fallbackPropertyValue = fallbackDecoded.name;
        lines.push(...fallbackDecoded.lines);
      }
      lines.push(...directPropertySetLines(
        cls,
        property,
        fallbackPropertyValue,
        exposedClassNames,
      ));
      lines.push("}");
      lines.push("");
    }
  }
  }

  if (emitSignalThunk && classes.some((cls) => cls.signals.length > 0)) {
    lines.push(`${emitSignalThunkSignature()} {`);
    lines.push("  if (arg_count != 1 || args == nullptr) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  Object *target = require_validated_receiver_native_ptr(validated);");
    lines.push("  if (target == nullptr) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
    lines.push("  }");
    lines.push("  StringName signal_name;");
    lines.push("  int signal_argument_count = -1;");
    lines.push("  switch (signal_id) {");
    for (const cls of classes) {
      for (const signal of cls.signals) {
        lines.push(`    case JSB_SIGNAL_${cppSymbol(`${cls.name}.${signal.name}`)}:`);
        lines.push(`      signal_name = StringName(${JSON.stringify(signal.name)});`);
        lines.push(`      signal_argument_count = ${getArguments(signal).length};`);
        lines.push("      break;");
      }
    }
    lines.push("    default:");
    lines.push("      return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  if (operation != GodotTSXTypedSignalOperation::CONNECT &&");
    lines.push("      !target->has_signal(signal_name)) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  Variant callback_variant;");
    lines.push("  const bool has_native_callable =");
    lines.push("      decode_variant_value(validated, 0, args[0], callback_variant) &&");
    lines.push("      callback_variant.get_type() == Variant::CALLABLE;");
    lines.push("  if (has_native_callable) {");
    lines.push("    const Callable callable = callback_variant;");
    lines.push("    if (!callable.is_valid()) {");
    lines.push("      return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("    }");
    lines.push("    if (operation == GodotTSXTypedSignalOperation::CONNECT) {");
    lines.push("      const Error connect_error = target->connect(signal_name, callable);");
    lines.push("      if (connect_error == OK) {");
    lines.push("        return GodotTSXTypedCallResult();");
    lines.push("      }");
    lines.push("      // Preserve the old idempotent duplicate-connect behavior without");
    lines.push("      // paying for is_connected on the common successful path.");
    lines.push("      if (connect_error == ERR_INVALID_PARAMETER &&");
    lines.push("          target->is_connected(signal_name, callable)) {");
    lines.push("        return GodotTSXTypedCallResult();");
    lines.push("      }");
    lines.push("      return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("    }");
    lines.push("    if (operation == GodotTSXTypedSignalOperation::IS_CONNECTED) {");
    lines.push("      return make_variant_slow_path_result(");
    lines.push("          Variant(target->is_connected(signal_name, callable)));");
    lines.push("    }");
    lines.push("    if (operation == GodotTSXTypedSignalOperation::DISCONNECT) {");
    lines.push("      if (!target->is_connected(signal_name, callable)) {");
    lines.push("        return GodotTSXTypedCallResult();");
    lines.push("      }");
    lines.push("      target->disconnect(signal_name, callable);");
    lines.push("      return target->is_connected(signal_name, callable)");
    lines.push("          ? make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND)");
    lines.push("          : GodotTSXTypedCallResult();");
    lines.push("    }");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  String callback_id;");
    lines.push("  if (!decode_string(args[0], callback_id) || callback_id.is_empty()) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::CONNECT) {");
    lines.push("    return store.connect_signal(target, signal_name, callback_id, signal_argument_count);");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::IS_CONNECTED) {");
    lines.push("    return store.is_signal_connected(target, signal_name, callback_id, signal_argument_count);");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::DISCONNECT) {");
    lines.push("    return store.disconnect_signal(target, signal_name, callback_id, signal_argument_count);");
    lines.push("  }");
    lines.push("  return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("}");
    lines.push("");

    lines.push(`${emitSignalThunkSignature(true)} {`);
    lines.push("  if (call_frame.size() != 1) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  const GodotTSXNativeVariantView *native_view = call_frame.native_variant_view(0);");
    lines.push("  if (native_view == nullptr) {");
    lines.push(`    return ${cppSignalConnectSymbol()}(`);
    lines.push("        store, validated, signal_id, operation, call_frame.data(), call_frame.size());");
    lines.push("  }");
    lines.push("  if (native_view->input == nullptr ||");
    lines.push("      native_view->type != native_view->input->get_type()) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  if (native_view->type != Variant::CALLABLE) {");
    lines.push(`    return ${cppSignalConnectSymbol()}(`);
    lines.push("        store, validated, signal_id, operation, call_frame.data(), call_frame.size());");
    lines.push("  }");
    lines.push("  Object *target = require_validated_receiver_native_ptr(validated);");
    lines.push("  if (target == nullptr) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);");
    lines.push("  }");
    lines.push("  StringName signal_name;");
    lines.push("  switch (signal_id) {");
    for (const cls of classes) {
      for (const signal of cls.signals) {
        lines.push(`    case JSB_SIGNAL_${cppSymbol(`${cls.name}.${signal.name}`)}:`);
        lines.push(`      signal_name = StringName(${JSON.stringify(signal.name)});`);
        lines.push("      break;");
      }
    }
    lines.push("    default:");
    lines.push("      return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  if (operation != GodotTSXTypedSignalOperation::CONNECT &&");
    lines.push("      !target->has_signal(signal_name)) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  const Callable callable = *native_view->input;");
    lines.push("  if (!callable.is_valid()) {");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::CONNECT) {");
    lines.push("    const Error connect_error = target->connect(signal_name, callable);");
    lines.push("    if (connect_error == OK) {");
    lines.push("      return GodotTSXTypedCallResult();");
    lines.push("    }");
    lines.push("    if (connect_error == ERR_INVALID_PARAMETER &&");
    lines.push("        target->is_connected(signal_name, callable)) {");
    lines.push("      return GodotTSXTypedCallResult();");
    lines.push("    }");
    lines.push("    return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::IS_CONNECTED) {");
    lines.push("    return make_variant_slow_path_result(");
    lines.push("        Variant(target->is_connected(signal_name, callable)));");
    lines.push("  }");
    lines.push("  if (operation == GodotTSXTypedSignalOperation::DISCONNECT) {");
    lines.push("    if (!target->is_connected(signal_name, callable)) {");
    lines.push("      return GodotTSXTypedCallResult();");
    lines.push("    }");
    lines.push("    target->disconnect(signal_name, callable);");
    lines.push("    return target->is_connected(signal_name, callable)");
    lines.push("        ? make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND)");
    lines.push("        : GodotTSXTypedCallResult();");
    lines.push("  }");
    lines.push("  return make_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("}");
    lines.push("");
  }

  if (emitAggregate) {
    lines.push(...emitGeneratedCppAggregateCoordinator(classes, options.aggregateShardCount));
  }
  if (options.emitAggregateShard === true) {
    lines.push(...emitGeneratedCppAggregateShard({
      classes,
      emittedClasses,
      exposedClassNames,
      inheritsByClassName,
      singletonNames,
      slowPathMembers,
      nonConstructibleNames,
      typedPathMembers,
      memberNamePlan,
      classesByName,
      shardIndex: options.aggregateShardIndex,
      classRegistrationLines: options.classRegistrationLines,
      memberRegistrationLines: options.memberRegistrationLines,
    }));
  }
  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

function generatedCppShardFunction(baseName, shardIndex) {
  return `${baseName}_shard_${String(shardIndex).padStart(3, "0")}`;
}

function emitGeneratedCppAggregateCoordinator(classes, shardCount) {
  if (!Number.isInteger(shardCount) || shardCount <= 0) {
    throw new Error(`Invalid generated C++ aggregate shard count: ${shardCount}`);
  }
  const lines = [];
  const shards = Array.from({ length: shardCount }, (_, index) => index);
  for (const shardIndex of shards) {
    lines.push(`void ${generatedCppShardFunction("visit_generated_godot_typed_classes", shardIndex)}(GodotTSXGeneratedTypedClassVisitor visitor, void *user_data);`);
    lines.push(`bool ${generatedCppShardFunction("generated_godot_typed_parent_class_id", shardIndex)}(uint32_t class_id, uint32_t &parent_class_id);`);
    lines.push(`bool ${generatedCppShardFunction("visit_generated_godot_typed_methods_for_class", shardIndex)}(uint32_t declaring_class_id, GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data);`);
    lines.push(`bool ${generatedCppShardFunction("visit_generated_godot_typed_properties_for_class", shardIndex)}(uint32_t declaring_class_id, GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data);`);
    lines.push(`bool ${generatedCppShardFunction("generated_godot_typed_signal_callback_identity", shardIndex)}(uint32_t signal_id, uint32_t &callback_identity_id);`);
    lines.push(`bool ${generatedCppShardFunction("visit_generated_godot_typed_signals_for_class", shardIndex)}(uint32_t declaring_class_id, GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data);`);
    lines.push(`void ${generatedCppShardFunction("register_generated_godot_typed_classes", shardIndex)}(GodotTSXTypedBindingRegistry &registry);`);
    lines.push(`void ${generatedCppShardFunction("register_generated_godot_typed_members", shardIndex)}(GodotTSXTypedBindingRegistry &registry);`);
  }
  lines.push("");
  lines.push("void visit_generated_godot_typed_classes(GodotTSXGeneratedTypedClassVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const shardIndex of shards) {
    lines.push(`  ${generatedCppShardFunction("visit_generated_godot_typed_classes", shardIndex)}(visitor, user_data);`);
  }
  lines.push("}", "");
  lines.push("uint32_t generated_godot_typed_parent_class_id(uint32_t class_id) {");
  lines.push("  uint32_t parent_class_id = 0;");
  for (const shardIndex of shards) {
    lines.push(`  if (${generatedCppShardFunction("generated_godot_typed_parent_class_id", shardIndex)}(class_id, parent_class_id)) return parent_class_id;`);
  }
  lines.push("  return 0;");
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_methods_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const shardIndex of shards) {
    lines.push(`  if (${generatedCppShardFunction("visit_generated_godot_typed_methods_for_class", shardIndex)}(declaring_class_id, visitor, user_data)) return;`);
  }
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_methods(GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const cls of classes) {
    lines.push(`  visit_generated_godot_typed_methods_for_class(JSB_CLASS_${cppSymbol(cls.name)}, visitor, user_data);`);
  }
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_properties_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const shardIndex of shards) {
    lines.push(`  if (${generatedCppShardFunction("visit_generated_godot_typed_properties_for_class", shardIndex)}(declaring_class_id, visitor, user_data)) return;`);
  }
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_properties(GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const cls of classes) {
    lines.push(`  visit_generated_godot_typed_properties_for_class(JSB_CLASS_${cppSymbol(cls.name)}, visitor, user_data);`);
  }
  lines.push("}", "");
  lines.push("uint32_t generated_godot_typed_signal_callback_identity(uint32_t signal_id) {");
  lines.push("  uint32_t callback_identity_id = signal_id;");
  for (const shardIndex of shards) {
    lines.push(`  if (${generatedCppShardFunction("generated_godot_typed_signal_callback_identity", shardIndex)}(signal_id, callback_identity_id)) return callback_identity_id;`);
  }
  lines.push("  return signal_id;");
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_signals_for_class(uint32_t declaring_class_id, GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const shardIndex of shards) {
    lines.push(`  if (${generatedCppShardFunction("visit_generated_godot_typed_signals_for_class", shardIndex)}(declaring_class_id, visitor, user_data)) return;`);
  }
  lines.push("}", "");
  lines.push("void visit_generated_godot_typed_signals(GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) return;");
  for (const cls of classes) {
    lines.push(`  visit_generated_godot_typed_signals_for_class(JSB_CLASS_${cppSymbol(cls.name)}, visitor, user_data);`);
  }
  lines.push("}", "");
  lines.push("void register_generated_godot_typed_bindings(GodotTSXTypedBindingRegistry &registry) {");
  for (const shardIndex of shards) {
    lines.push(`  ${generatedCppShardFunction("register_generated_godot_typed_classes", shardIndex)}(registry);`);
  }
  for (const shardIndex of shards) {
    lines.push(`  ${generatedCppShardFunction("register_generated_godot_typed_members", shardIndex)}(registry);`);
  }
  lines.push("}", "");
  return lines;
}

function emitGeneratedCppAggregateShard({
  classes,
  emittedClasses,
  exposedClassNames,
  inheritsByClassName,
  singletonNames,
  slowPathMembers,
  nonConstructibleNames,
  typedPathMembers,
  memberNamePlan,
  classesByName,
  shardIndex,
  classRegistrationLines,
  memberRegistrationLines,
}) {
  if (!Number.isInteger(shardIndex) || shardIndex < 0) {
    throw new Error(`Invalid generated C++ aggregate shard index: ${shardIndex}`);
  }
  if (!Array.isArray(classRegistrationLines) || !Array.isArray(memberRegistrationLines)) {
    throw new Error(`Missing generated C++ registration lines for shard ${shardIndex}.`);
  }
  const lines = [];
  const classesVisitor = generatedCppShardFunction("visit_generated_godot_typed_classes", shardIndex);
  const parentClassLookup = generatedCppShardFunction("generated_godot_typed_parent_class_id", shardIndex);
  const methodsVisitor = generatedCppShardFunction("visit_generated_godot_typed_methods_for_class", shardIndex);
  const propertiesVisitor = generatedCppShardFunction("visit_generated_godot_typed_properties_for_class", shardIndex);
  const signalIdentityLookup = generatedCppShardFunction("generated_godot_typed_signal_callback_identity", shardIndex);
  const signalsVisitor = generatedCppShardFunction("visit_generated_godot_typed_signals_for_class", shardIndex);
  const classRegistration = generatedCppShardFunction("register_generated_godot_typed_classes", shardIndex);
  const memberRegistration = generatedCppShardFunction("register_generated_godot_typed_members", shardIndex);

  lines.push(`void ${classesVisitor}(GodotTSXGeneratedTypedClassVisitor visitor, void *user_data) {`);
  for (const cls of emittedClasses) {
    const constructible = isConstructibleClass(cls, singletonNames, nonConstructibleNames);
    lines.push(
      `  visitor(GodotTSXGeneratedTypedClassInfo{${JSON.stringify(cls.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${constructible ? "true" : "false"}, ${constructible ? cppDirectConstructSymbol(cls.name) : "nullptr"}}, user_data);`,
    );
  }
  lines.push("}", "");

  lines.push(`bool ${parentClassLookup}(uint32_t class_id, uint32_t &parent_class_id) {`);
  lines.push("  switch (class_id) {");
  for (const cls of emittedClasses) {
    const parentName = inheritsByClassName.get(cls.name) || null;
    const parentClassId = parentName && classesByName.has(parentName)
      ? `JSB_CLASS_${cppSymbol(parentName)}`
      : "0";
    lines.push(`    case JSB_CLASS_${cppSymbol(cls.name)}: parent_class_id = ${parentClassId}; return true;`);
  }
  lines.push("    default: return false;");
  lines.push("  }");
  lines.push("}", "");

  lines.push(`bool ${methodsVisitor}(uint32_t declaring_class_id, GodotTSXGeneratedTypedMethodVisitor visitor, void *user_data) {`);
  lines.push("  switch (declaring_class_id) {");
  for (const cls of emittedClasses) {
    lines.push(`    case JSB_CLASS_${cppSymbol(cls.name)}:`);
    const memberNames = memberNamePlan.get(cls.name);
    for (const method of cls.methods) {
      const directRequiredObjectThunk = supportsGeneratedDirectRequiredObjectMethod(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      )
        ? cppDirectRequiredObjectMethodSymbol(cls.name, method.name)
        : "nullptr";
      const directDestructiveThunk = supportsGeneratedDirectDestructiveMethod(
        cls,
        method,
        singletonNames,
      )
        ? cppDirectDestructiveMethodSymbol(cls.name, method.name)
        : "nullptr";
      const nativeSpec = activeNativeMethodSpecs.get(nativeMethodKey(cls, method));
      const nativeSpecExpression = nativeSpec === undefined
        ? "nullptr"
        : `GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(${nativeSpec.index})`;
      const containerTransaction = activeNativeMethodRoutes.get(nativeMethodKey(cls, method)) === "container-transaction";
      lines.push(
        `      visitor(GodotTSXGeneratedTypedMethodInfo{${JSON.stringify(memberNames.methodNames.get(method))}, ${JSON.stringify(method.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${method.methodId}, ${requiredArgumentCount(method, `${cls.name}.${method.name}`)}, ${getArguments(method).length}, ${(method.isVararg || method.is_vararg) ? "true" : "false"}, ${directRequiredObjectThunk}, ${directDestructiveThunk}, ${generatedMethodDisposalMode(cls.name, method.name)}, ${isGodotStaticMethod(method) ? "true" : "false"}, ${nativeSpecExpression}, ${containerTransaction ? "true" : "false"}}, user_data);`,
      );
    }
    lines.push("      return true;");
  }
  lines.push("    default: return false;");
  lines.push("  }");
  lines.push("}", "");

  lines.push(`bool ${propertiesVisitor}(uint32_t declaring_class_id, GodotTSXGeneratedTypedPropertyVisitor visitor, void *user_data) {`);
  lines.push("  switch (declaring_class_id) {");
  for (const cls of emittedClasses) {
    lines.push(`    case JSB_CLASS_${cppSymbol(cls.name)}:`);
    const memberNames = memberNamePlan.get(cls.name);
    for (const property of cls.properties) {
      const scalarKind = directScalarPropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const scalarGetter = scalarKind === "GodotTSXTypedScalarKind::NONE"
        ? "nullptr"
        : cppScalarPropertyGetSymbol(cls.name, property.name);
      const scalarSetter = scalarKind === "GodotTSXTypedScalarKind::NONE" || isReadonlyProperty(property)
        ? "nullptr"
        : cppScalarPropertySetSymbol(cls.name, property.name);
      const flatValueKind = directFlatValuePropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const flatGetter = flatValueKind === "GodotTSXTypedFlatValueKind::NONE"
        ? "nullptr"
        : cppFlatPropertyGetSymbol(cls.name, property.name);
      const flatSetter = flatValueKind === "GodotTSXTypedFlatValueKind::NONE" || isReadonlyProperty(property)
        ? "nullptr"
        : cppFlatPropertySetSymbol(cls.name, property.name);
      const nativeVariantAccessor = supportsDirectNativeVariantPropertyAccessor(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      const nativeVariantGetter = nativeVariantAccessor
        ? cppNativeVariantPropertyGetSymbol(cls.name, property.name)
        : "nullptr";
      const nativeVariantSetter = nativeVariantAccessor && !isReadonlyProperty(property)
        ? cppNativeVariantPropertySetSymbol(cls.name, property.name)
        : "nullptr";
      lines.push(
        `      visitor(GodotTSXGeneratedTypedPropertyInfo{${JSON.stringify(memberNames.propertyNames.get(property))}, ${JSON.stringify(property.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${property.propertyId}, ${scalarKind}, ${scalarGetter}, ${scalarSetter}, ${flatValueKind}, ${flatGetter}, ${flatSetter}, ${nativeVariantGetter}, ${nativeVariantSetter}}, user_data);`,
      );
    }
    lines.push("      return true;");
  }
  lines.push("    default: return false;");
  lines.push("  }");
  lines.push("}", "");

  lines.push(`bool ${signalIdentityLookup}(uint32_t signal_id, uint32_t &callback_identity_id) {`);
  lines.push("  switch (signal_id) {");
  const emittedSignalIdentityIds = new Set();
  for (const cls of emittedClasses) {
    for (const signal of cls.signals) {
      if (emittedSignalIdentityIds.has(signal.signalId) || signal.signalId === signal.callbackIdentityId) {
        continue;
      }
      emittedSignalIdentityIds.add(signal.signalId);
      lines.push(`    case ${signal.signalId}: callback_identity_id = ${signal.callbackIdentityId}; return true;`);
    }
  }
  lines.push("    default: return false;");
  lines.push("  }");
  lines.push("}", "");

  lines.push(`bool ${signalsVisitor}(uint32_t declaring_class_id, GodotTSXGeneratedTypedSignalVisitor visitor, void *user_data) {`);
  lines.push("  switch (declaring_class_id) {");
  for (const cls of emittedClasses) {
    lines.push(`    case JSB_CLASS_${cppSymbol(cls.name)}:`);
    const memberNames = memberNamePlan.get(cls.name);
    for (const signal of cls.signals) {
      lines.push(
        `      visitor(GodotTSXGeneratedTypedSignalInfo{${JSON.stringify(memberNames.signalNames.get(signal))}, ${JSON.stringify(memberNames.signalConnectedNames.get(signal))}, ${JSON.stringify(signal.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${signal.signalId}, ${getArguments(signal).length}}, user_data);`,
      );
    }
    lines.push("      return true;");
  }
  lines.push("    default: return false;");
  lines.push("  }");
  lines.push("}", "");

  lines.push(`void ${classRegistration}(GodotTSXTypedBindingRegistry &registry) {`);
  lines.push(...classRegistrationLines);
  lines.push("}", "");
  lines.push(`void ${memberRegistration}(GodotTSXTypedBindingRegistry &registry) {`);
  if (shardIndex === 0) {
    lines.push("  registry.register_typed_signal_frame_thunk(jsb_typed_signal_connect_frame);");
  }
  lines.push(...memberRegistrationLines);
  lines.push("}", "");
  return lines;
}

function emitTsFacade(classes, exposedClassNames, inheritsByClassName, exposure, memberNamePlan) {
  const singletonNames = singletonNameSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const variantTypeImports = STRUCTURED_DICTIONARY_TYPE_IMPORTS.join(", ");
  const lines = [
    "import { TypedGodotObject, wrapTypedGodotObject, type NativeTypedGodotObject, type GodotInt64, type GodotVariant, type GodotCallableFunction, type TypedSignalCallback, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion, Plane, Basis, Transform2D, Transform3D, Rect2, Rect2i, AABB, Color, Projection } from \"../godot-typed-api.js\";",
    "import { beginTypedObjectInheritanceMaterialization, finishTypedObjectMaterialization, peekTypedObjectMaterialization } from \"../godot-typed-internal.js\";",
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
    "import { isCallOutcome, type GodotArray, type GodotDictionary, type GodotArrayRef, type GodotDictionaryRef, type GodotStructuredDictionaryRef, type InOut, type CallOutcome } from \"../godot-native-containers.js\";",
    `export { ${PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS.join(", ")} } from "../godot-native-containers.js";`,
    "import { getGodotRuntimeBridge } from \"../godot-runtime-context.js\";",
    "import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS, GODOT_TYPED_PROPERTY_IDS, GODOT_TYPED_SIGNAL_IDS } from \"./godot.typed.ids.js\";",
    "",
    "void GODOT_TYPED_CLASS_IDS;",
    "void GODOT_TYPED_METHOD_IDS;",
    "void GODOT_TYPED_PROPERTY_IDS;",
    "void GODOT_TYPED_SIGNAL_IDS;",
    "",
  ];

  for (const cls of classes) {
    const parentClassName = nearestExposedAncestor(cls.name, inheritsByClassName, exposedClassNames);
    const parent = parentClassName ? ` extends ${parentClassName}` : "";
    const constructible = isConstructibleClass(cls, singletonNames, nonConstructibleNames);
    const memberNames = memberNamePlan.get(cls.name);
    lines.push(`export class ${cls.name}${parent || " extends TypedGodotObject"} {`);
    lines.push(`  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.${cls.name};`);
    const constructorPrefix = constructible ? "" : "protected ";
    lines.push(`  ${constructorPrefix}constructor() {`);
    lines.push("    const bridge = getGodotRuntimeBridge();");
    lines.push("    const materialization = peekTypedObjectMaterialization(new.target);");
    lines.push(`    const classId = materialization?.classId ?? GODOT_TYPED_CLASS_IDS.${cls.name};`);
    if (constructible) {
      lines.push(`    const resolvedNativeObject = (materialization?.nativeObject as NativeTypedGodotObject | undefined) ?? bridge.constructObject(classId, ${JSON.stringify(cls.name)});`);
    } else {
      lines.push("    if (materialization?.nativeObject === undefined || materialization.nativeObject === null) {");
      lines.push(`      throw new Error(${JSON.stringify(`Godot class ${cls.name} is not constructible; use an engine-returned object instead.`)});`);
      lines.push("    }");
      lines.push("    const resolvedNativeObject = materialization.nativeObject as NativeTypedGodotObject;");
    }
    lines.push(`    if (bridge.directNativeObjectInstances === true && new.target === ${cls.name}) {`);
    lines.push("      finishTypedObjectMaterialization(new.target);");
    lines.push("      return resolvedNativeObject as unknown as this;");
    lines.push("    }");
    if (parent) {
      lines.push("    if (materialization === undefined) {");
      lines.push("      beginTypedObjectInheritanceMaterialization(new.target, resolvedNativeObject, classId);");
      lines.push("    }");
      lines.push("    super();");
    } else {
      lines.push("    super(bridge, classId, resolvedNativeObject);");
      lines.push("    finishTypedObjectMaterialization(new.target);");
    }
    lines.push("  }");
    if (cls.methods.length === 0 && cls.properties.length === 0 && cls.signals.length === 0) {
      lines.push("  // No exposed typed members.");
    }
    for (const property of cls.properties) {
      const propertyAbiType = effectivePropertyAccessorAbiType(cls, property);
      const propertyContext = {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      };
      const propertyType = tsPublicPropertyMetadataReturnType(
        property,
        exposedClassNames,
        propertyContext,
      );
      const propertyInputType = tsPublicPropertyMetadataInputType(
        property,
        exposedClassNames,
        propertyContext,
      );
      const propertyKey = `${cls.name}.${property.name}`;
      const publicName = memberNames.propertyNames.get(property);
      const readonlyProperty = isReadonlyProperty(property);
      lines.push(`  get ${publicName}(): ${propertyType} {`);
      lines.push("    const nativeObject = this.getDirectNativeObject();");
      lines.push(`    if (nativeObject && ${JSON.stringify(publicName)} in nativeObject) {`);
      lines.push(`      return nativeObject.${publicName} as ${propertyType};`);
      lines.push("    }");
      lines.push(`    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}]) as ${propertyType};`);
      lines.push("  }");
      if (!readonlyProperty) {
        lines.push(`  set ${publicName}(value: ${propertyInputType}) {`);
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    if (nativeObject && ${JSON.stringify(publicName)} in nativeObject) {`);
        lines.push(`      nativeObject.${publicName} = value;`);
        lines.push("      return;");
        lines.push("    }");
        lines.push(`    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}], value);`);
        lines.push("  }");
      }
      const getterMethodName = memberNames.propertyGetterNames.get(property);
      const setterMethodName = memberNames.propertySetterNames.get(property);
      if (getterMethodName) {
        lines.push(`  ${getterMethodName}(): ${propertyType} {`);
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    if (typeof nativeObject?.${getterMethodName} === "function") {`);
        lines.push(`      return nativeObject.${getterMethodName}() as ${propertyType};`);
        lines.push("    }");
        lines.push(`    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}]) as ${propertyType};`);
        lines.push("  }");
      }
      if (setterMethodName) {
        lines.push(`  ${setterMethodName}(value: ${propertyInputType}): void {`);
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    if (typeof nativeObject?.${setterMethodName} === "function") {`);
        lines.push(`      nativeObject.${setterMethodName}(value);`);
        lines.push("      return;");
        lines.push("    }");
        lines.push(`    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}], value);`);
        lines.push("  }");
      }
    }
    if (cls.signals.length > 0) {
      lines.push("  connectTypedSignal(signalId: number, callback: TypedSignalCallback | string): void {");
      lines.push("    this.connectTypedSignalById(signalId, callback);");
      lines.push("  }");
      lines.push("  isTypedSignalConnected(signalId: number, callback: TypedSignalCallback | string): boolean {");
      lines.push("    return this.isTypedSignalConnectedById(signalId, callback);");
      lines.push("  }");
    }
    for (const signal of cls.signals) {
      const signalKey = `${cls.name}.${signal.name}`;
      const signalMethodName = memberNames.signalNames.get(signal);
      const signalConnectedMethodName = memberNames.signalConnectedNames.get(signal);
      lines.push(`  ${signalMethodName}(callback: TypedSignalCallback | string): void {`);
      lines.push(`    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS[${JSON.stringify(signalKey)}], callback);`);
      lines.push("  }");
      lines.push(`  ${signalConnectedMethodName}(callback: TypedSignalCallback | string): boolean {`);
      lines.push(`    return this.isTypedSignalConnected(GODOT_TYPED_SIGNAL_IDS[${JSON.stringify(signalKey)}], callback);`);
      lines.push("  }");
    }
    for (const method of cls.methods) {
      const args = tsArgumentList(method, exposedClassNames, false, cls.name, "normal");
      const containerArgumentIndexes = methodContainerArgumentIndexes(method);
      const hasContainerArguments = containerArgumentIndexes.length > 0;
      const inoutArgs = hasContainerArguments
        ? tsArgumentList(method, exposedClassNames, false, cls.name, "inout")
        : args;
      const singleton = isSingletonClass(cls, singletonNames);
      const staticMethod = isGodotStaticMethod(method);
      const classMethod = singleton || staticMethod;
      const methodPrefix = classMethod ? "static " : "";
      const publicMethodName = memberNames.methodNames.get(method);
      const useDirectNativeMethod = !NATIVE_TYPED_OBJECT_BRIDGE_MEMBER_NAMES.has(publicMethodName);
      const methodReturnContext = {
        kind: "method-return",
        className: cls.name,
        memberName: method.name,
      };
      const methodReturnTsType = tsPublicReturnType(getReturnType(method), exposedClassNames, methodReturnContext);
      const methodOutcomeTsType = hasContainerArguments
        ? `CallOutcome<${methodReturnTsType}, ${tsMethodOutcomeArgsTuple(method, exposedClassNames, cls.name)}>`
        : methodReturnTsType;
      const methodImplementationReturnTsType = hasContainerArguments
        ? `${methodReturnTsType} | ${methodOutcomeTsType}`
        : methodReturnTsType;
      if (hasContainerArguments) {
        lines.push(`  ${methodPrefix}${publicMethodName}(${args}): ${methodReturnTsType};`);
        lines.push(`  ${methodPrefix}${publicMethodName}(${inoutArgs}): ${methodOutcomeTsType};`);
      }
      lines.push(`  ${methodPrefix}${publicMethodName}(${inoutArgs}): ${methodImplementationReturnTsType} {`);
      const methodArgs = getArguments(method);
      const varargMethod = method.isVararg || method.is_vararg;
      const hasDefaultArguments = methodArgs.some(hasGodotDefaultValue);
      const callArgs = methodArgs.map((arg, index) => (arg.name ? camel(arg.name) : `arg${index}`));
      const directArgs = methodArgs.map((arg, index) => {
        const argName = arg.name ? camel(arg.name) : `arg${index}`;
        return exposedClassNames.has(normalizeType(arg.type))
          ? `${argName} == null ? ${argName} : ${argName}.toNativeTypedObject()`
          : argName;
      });
      const methodKey = `${cls.name}.${method.name}`;
      const varargNameMatch = inoutArgs.match(/\.\.\.([A-Za-z_$][\w$]*):\s*GodotVariant\[\]/);
      const varargName = varargMethod ? (varargNameMatch?.[1] || "varargs") : null;
      const typedCallArgs = varargMethod ? [...callArgs, `...${varargName}`] : callArgs;
      const directCallArgs = varargMethod ? [...directArgs, `...${varargName}`] : directArgs;
      const typedArgumentArray = `[${typedCallArgs.join(", ")}]${hasDefaultArguments ? ".slice(0, arguments.length)" : ""}`;
      const directArgumentArray = `[${directCallArgs.join(", ")}]${hasDefaultArguments ? ".slice(0, arguments.length)" : ""}`;
      const callExpression = staticMethod
        ? `getGodotRuntimeBridge().callStaticTypedMethod(GODOT_TYPED_CLASS_IDS.${cls.name}, GODOT_TYPED_METHOD_IDS[${JSON.stringify(
            methodKey
          )}], ${typedArgumentArray})`
        : singleton
          ? `getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.${cls.name}, GODOT_TYPED_METHOD_IDS[${JSON.stringify(
              methodKey
            )}], ${typedArgumentArray})`
        : useDirectNativeMethod
          ? `this.callDirectTypedMethod(${JSON.stringify(publicMethodName)}, GODOT_TYPED_METHOD_IDS[${JSON.stringify(methodKey)}], ${typedArgumentArray})`
          : `this.callTypedMethod(GODOT_TYPED_METHOD_IDS[${JSON.stringify(methodKey)}], ${typedArgumentArray})`;
      const returnType = getReturnType(method);
      if (!classMethod && useDirectNativeMethod) {
        const directCallExpression = hasDefaultArguments || varargMethod
          ? `nativeMethod.apply(nativeObject, ${directArgumentArray})`
          : `nativeMethod.call(nativeObject${directArgs.length > 0 ? `, ${directArgs.join(", ")}` : ""})`;
        const emitDirectNativeReturn = (expression, indent) => {
          if (returnType === "void") {
            if (hasContainerArguments) {
              lines.push(`${indent}return ${expression} as ${methodImplementationReturnTsType};`);
            } else {
              lines.push(`${indent}${expression};`);
              lines.push(`${indent}return;`);
            }
          } else if (exposedClassNames.has(returnType)) {
            if (hasContainerArguments) {
              lines.push(`${indent}const directResult = ${expression};`);
              lines.push(`${indent}if (isCallOutcome<${methodReturnTsType}, ${tsMethodOutcomeArgsTuple(method, exposedClassNames, cls.name)}>(directResult)) return directResult;`);
              lines.push(`${indent}return this.wrapTypedObject(${returnType}, directResult);`);
            } else {
              lines.push(`${indent}return this.wrapTypedObject(${returnType}, ${expression});`);
            }
          } else {
            lines.push(`${indent}return ${expression} as ${methodImplementationReturnTsType};`);
          }
        };
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    const nativeMethod = nativeObject ? (nativeObject as unknown as Record<string, (...args: any[]) => unknown>)[${JSON.stringify(publicMethodName)}] : undefined;`);
        lines.push("    if (typeof nativeMethod === \"function\") {");
        if (hasDefaultArguments && !varargMethod) {
          // The omitted-default shape is the common hot path for methods such
          // as Node.get_child_count(). The branch is marked speed-only at the
          // generated-source boundary; compact resource builds strip it so
          // extra JS code never enters an unselected package profile.
          lines.push("      /* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_BEGIN */");
          lines.push("      if (arguments.length === 0) {");
          emitDirectNativeReturn("nativeMethod.call(nativeObject)", "        ");
          lines.push("      }");
          lines.push("      /* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_END */");
        }
        emitDirectNativeReturn(directCallExpression, "      ");
        lines.push("    }");
      }
      if (returnType === "void") {
        if (hasContainerArguments) {
          lines.push(`    return ${callExpression} as ${methodImplementationReturnTsType};`);
        } else {
          lines.push(`    ${callExpression};`);
        }
      } else if (exposedClassNames.has(returnType)) {
        if (hasContainerArguments) {
          lines.push(`    const result = ${callExpression};`);
          lines.push(`    if (isCallOutcome<${methodReturnTsType}, ${tsMethodOutcomeArgsTuple(method, exposedClassNames, cls.name)}>(result)) return result;`);
          if (classMethod) {
            lines.push(`    return wrapTypedGodotObject(${returnType}, result);`);
          } else {
            lines.push(`    return this.wrapTypedObject(${returnType}, result);`);
          }
        } else if (classMethod) {
          lines.push(`    return wrapTypedGodotObject(${returnType}, ${callExpression});`);
        } else {
          lines.push(`    return this.wrapTypedObject(${returnType}, ${callExpression});`);
        }
      } else {
        lines.push(`    return ${callExpression} as ${methodImplementationReturnTsType};`);
      }
      lines.push("  }");
    }
    lines.push("}");
    lines.push("");
  }

  return lines.join("\n");
}

function emitTsDeclarations(classes, exposedClassNames, inheritsByClassName, exposure, memberNamePlan) {
  const singletonNames = singletonNameSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const variantTypeImports = STRUCTURED_DICTIONARY_TYPE_IMPORTS.join(", ");
  const lines = [
    "import { TypedGodotObject, type GodotInt64, type GodotVariant, type GodotCallableFunction, type TypedSignalCallback, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion, Plane, Basis, Transform2D, Transform3D, Rect2, Rect2i, AABB, Color, Projection } from \"../godot-typed-api.js\";",
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
    "import type { GodotArray, GodotDictionary, GodotArrayRef, GodotDictionaryRef, GodotStructuredDictionaryRef, InOut, CallOutcome } from \"../godot-native-containers.js\";",
    `export { ${PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS.join(", ")} } from "../godot-native-containers.js";`,
    "",
  ];

  for (const cls of classes) {
    const parentClassName = nearestExposedAncestor(cls.name, inheritsByClassName, exposedClassNames);
    const parent = parentClassName ? ` extends ${parentClassName}` : " extends TypedGodotObject";
    const constructible = isConstructibleClass(cls, singletonNames, nonConstructibleNames);
    const memberNames = memberNamePlan.get(cls.name);
    lines.push(`export declare class ${cls.name}${parent} {`);
    lines.push("  static readonly typedClassId: number;");
    if (constructible) {
      lines.push("  constructor();");
    } else {
      lines.push("  protected constructor();");
    }
    for (const property of cls.properties) {
      const propertyAbiType = effectivePropertyAccessorAbiType(cls, property);
      const propertyContext = {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      };
      const propertyType = tsPublicPropertyMetadataReturnType(
        property,
        exposedClassNames,
        propertyContext,
      );
      const propertyInputType = tsPublicPropertyMetadataInputType(
        property,
        exposedClassNames,
        propertyContext,
      );
      const publicName = memberNames.propertyNames.get(property);
      const readonlyProperty = isReadonlyProperty(property);
      if (isNativeContainerType(propertyAbiType)) {
        lines.push(`  get ${publicName}(): ${propertyType};`);
        if (!readonlyProperty) lines.push(`  set ${publicName}(value: ${propertyInputType});`);
      } else {
        lines.push(`  ${readonlyProperty ? "readonly " : ""}${publicName}: ${propertyType};`);
      }
      const getterMethodName = memberNames.propertyGetterNames.get(property);
      const setterMethodName = memberNames.propertySetterNames.get(property);
      if (getterMethodName) {
        lines.push(`  ${getterMethodName}(): ${propertyType};`);
      }
      if (setterMethodName) {
        lines.push(`  ${setterMethodName}(value: ${propertyInputType}): void;`);
      }
    }
    if (cls.signals.length > 0) {
      lines.push("  connectTypedSignal(signalId: number, callback: TypedSignalCallback | string): void;");
      lines.push("  isTypedSignalConnected(signalId: number, callback: TypedSignalCallback | string): boolean;");
    }
    for (const signal of cls.signals) {
      const signalMethodName = memberNames.signalNames.get(signal);
      const signalConnectedMethodName = memberNames.signalConnectedNames.get(signal);
      lines.push(`  ${signalMethodName}(callback: TypedSignalCallback | string): void;`);
      lines.push(`  ${signalConnectedMethodName}(callback: TypedSignalCallback | string): boolean;`);
    }
    for (const method of cls.methods) {
      const args = tsArgumentList(method, exposedClassNames, true, cls.name, "normal");
      const containerArgumentIndexes = methodContainerArgumentIndexes(method);
      const inoutArgs = containerArgumentIndexes.length > 0
        ? tsArgumentList(method, exposedClassNames, true, cls.name, "inout")
        : args;
      const classMethod = isSingletonClass(cls, singletonNames) ||
        isGodotStaticMethod(method);
      const methodPrefix = classMethod ? "static " : "";
      const publicMethodName = memberNames.methodNames.get(method);
      const methodReturnType = tsPublicReturnType(getReturnType(method), exposedClassNames, {
        kind: "method-return",
        className: cls.name,
        memberName: method.name,
      });
      lines.push(`  ${methodPrefix}${publicMethodName}(${args}): ${methodReturnType};`);
      if (containerArgumentIndexes.length > 0) {
        const outcomeType = `CallOutcome<${methodReturnType}, ${tsMethodOutcomeArgsTuple(method, exposedClassNames, cls.name)}>`;
        lines.push(`  ${methodPrefix}${publicMethodName}(${inoutArgs}): ${outcomeType};`);
      }
    }
    lines.push("}");
    lines.push("");
  }

  return lines.join("\n");
}

function collectV8FastRequiredObjectMethods(
  classes,
  singletonNames,
  exposedClassNames,
) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      if (requiredArgumentCount(method, `${cls.name}.${method.name}`) !== 1 ||
          !supportsGeneratedDirectRequiredObjectMethod(
            cls,
            method,
            singletonNames,
            exposedClassNames,
          )) {
        continue;
      }
      methods.push({
        cls,
        method,
        postCallPolicy: requiredObjectPostCallStatePolicy(cls, method),
      });
    }
  }
  return methods;
}

function collectV8FastZeroArgScalarMethods(classes, singletonNames) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const kind = directZeroArgScalarMethodKind(cls, method, singletonNames);
      if (kind === null) continue;
      const fastReturnType = v8FastScalarReturnCppType(method, kind);
      if (fastReturnType !== null) methods.push({ cls, method, kind, fastReturnType });
    }
  }
  return methods;
}

function v8ZeroArgScalarCallbackSymbol(cls, method, kind) {
  return `jsb_v8_callback_zero_arg_${kind}_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function isZeroArgScalarCallbackAncestorConflict(
  left,
  right,
  inheritsByClassName,
) {
  if (left.cls.name === right.cls.name) return true;
  return isClassOrDescendant(left.cls.name, right.cls.name, inheritsByClassName) ||
    isClassOrDescendant(right.cls.name, left.cls.name, inheritsByClassName);
}

function collectV8DirectZeroArgScalarCallbacks(
  classes,
  singletonNames,
  inheritsByClassName,
  memberNamePlan,
) {
  const scalarMethods = collectV8FastZeroArgScalarMethods(classes, singletonNames);
  const publicNameEntries = new Map();
  for (const entry of scalarMethods) {
    const memberNames = memberNamePlan.get(entry.cls.name);
    const publicName = memberNames?.methodNames.get(entry.method);
    if (!publicName) continue;
    let entries = publicNameEntries.get(publicName);
    if (!entries) {
      entries = [];
      publicNameEntries.set(publicName, entries);
    }
    entries.push(entry);
  }
  const callbacks = [];
  for (const entry of scalarMethods) {
    const memberNames = memberNamePlan.get(entry.cls.name);
    const publicName = memberNames?.methodNames.get(entry.method);
    if (!publicName) continue;
    const zeroArgScalarCallbackConflict = (publicNameEntries.get(publicName) || [])
      .some((candidate) =>
        candidate !== entry &&
        isZeroArgScalarCallbackAncestorConflict(candidate, entry, inheritsByClassName));
    if (zeroArgScalarCallbackConflict) continue;
    callbacks.push({
      ...entry,
      callbackSymbol: v8ZeroArgScalarCallbackSymbol(entry.cls, entry.method, entry.kind),
    });
  }
  return callbacks;
}

function collectV8FastSingleScalarArgVoidMethods(classes, singletonNames) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const kind = directSingleScalarArgVoidMethodKind(cls, method, singletonNames);
      if (kind !== null) methods.push({ cls, method, kind });
    }
  }
  return methods;
}

function collectV8SpecializedFixedVarargStringNameMethods(classes, singletonNames) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const returnKind = directFixedVarargStringNameMethodReturnKind(
        cls,
        method,
        singletonNames,
      );
      if (returnKind !== null) methods.push({ cls, method, returnKind });
    }
  }
  return methods;
}

function collectV8FastTwoScalarArgVoidMethods(classes, singletonNames) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const kinds = directTwoScalarArgVoidMethodKinds(cls, method, singletonNames);
      if (kinds !== null) methods.push({ cls, method, kinds });
    }
  }
  return methods;
}

function collectEngineTypedHostTwoScalarArgScalarReturnMethods(
  classes,
  singletonNames,
) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const kinds = directTwoScalarArgScalarReturnMethodKinds(
        cls,
        method,
        singletonNames,
      );
      if (kinds !== null) methods.push({ cls, method, ...kinds });
    }
  }
  return methods;
}

function collectV8FastTwoScalarArgScalarReturnMethods(classes, singletonNames) {
  return collectEngineTypedHostTwoScalarArgScalarReturnMethods(
    classes,
    singletonNames,
  ).flatMap((entry) => {
    const fastReturnType = v8FastScalarReturnCppType(
      entry.method,
      entry.returnKind,
    );
    return fastReturnType === null ? [] : [{ ...entry, fastReturnType }];
  });
}

function collectEngineTypedHostMultiScalarMethods(classes, singletonNames) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const kinds = directMultiScalarMethodKinds(cls, method, singletonNames);
      if (kinds !== null) methods.push({ cls, method, ...kinds });
    }
  }
  return methods;
}

function collectV8FastMultiScalarMethods(classes, singletonNames) {
  return collectEngineTypedHostMultiScalarMethods(classes, singletonNames)
    .flatMap((entry) => {
      const fastReturnType = v8FastMultiScalarReturnCppType(
        entry.method,
        entry.returnKind,
      );
      return fastReturnType === null ? [] : [{ ...entry, fastReturnType }];
    });
}

function collectEngineTypedHostObjectAndSingletonMethods(
  classes,
  singletonNames,
  exposedClassNames,
) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const metadata = engineTypedObjectOrSingletonMethodMetadata(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      );
      if (metadata !== null) methods.push({ cls, method, metadata });
    }
  }
  return methods;
}

function collectEngineTypedHostBasicValueMethods(
  classes,
  singletonNames,
  exposedClassNames,
) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const metadata = engineTypedBasicValueMethodMetadata(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      );
      if (metadata !== null) methods.push({ cls, method, metadata });
    }
  }
  return methods;
}

function collectEngineTypedHostComplexContainerMethods(
  classes,
  singletonNames,
  exposedClassNames,
) {
  const methods = [];
  for (const cls of classes) {
    for (const method of cls.methods) {
      const metadata = engineTypedComplexContainerMethodMetadata(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      );
      if (metadata !== null) methods.push({ cls, method, metadata });
    }
  }
  return methods;
}

function engineTypedClosedMethodCoverageExclusion(
  cls,
  method,
  exposedClassNames,
) {
  if (method.isVararg || method.is_vararg) return "vararg-method";
  if (isVirtualMethod(method) || String(method.name || "").startsWith("_")) {
    return "dynamic-dispatch-method";
  }
  if (getArguments(method).length > 14) return "argument-count-exceeds-14";
  if (!Number.isInteger(method.hash) || method.hash <= 0) {
    return "invalid-method-hash";
  }
  if (
    generatedMethodDisposalMode(cls.name, method.name) !==
    "GodotTSXTypedDisposalMode::NONE"
  ) {
    return "special-ownership-method";
  }
  const returnType = getReturnType(method);
  if (
    returnType !== "void" &&
    engineTypedClosedValueDescription(returnType, exposedClassNames) === null
  ) {
    return `unsupported-return-type:${normalizeType(returnType)}`;
  }
  for (const argument of getArguments(method)) {
    if (
      engineTypedClosedValueDescription(argument.type, exposedClassNames) ===
      null
    ) {
      return `unsupported-argument-type:${normalizeType(argument.type)}`;
    }
  }
  return null;
}

function auditEngineTypedHostClosedMethodCoverage(
  classes,
  singletonNames,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  const methods = [];
  const exclusions = new Map();
  let typedMethods = 0;
  let zeroArgumentMethods = 0;
  let defaultArgumentMethods = 0;
  let pureScalarMethods = 0;
  let unclassifiedTypedMethods = 0;
  const addExclusion = (reason, member) => {
    let entry = exclusions.get(reason);
    if (!entry) {
      entry = { reason, count: 0, samples: [] };
      exclusions.set(reason, entry);
    }
    entry.count += 1;
    if (entry.samples.length < 8) entry.samples.push(member);
  };
  for (const cls of classes) {
    for (const method of cls.methods) {
      if (
        methodPath(
          cls,
          method,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) === "variant-slow-path"
      ) {
        continue;
      }
      typedMethods += 1;
      const member = `${cls.name}.${method.name}`;
      const exclusion = engineTypedClosedMethodCoverageExclusion(
        cls,
        method,
        exposedClassNames,
      );
      const metadata = engineTypedClosedMethodMetadata(
        cls,
        method,
        singletonNames,
        exposedClassNames,
      );
      if (exclusion !== null || metadata === null) {
        const reason = exclusion ?? "unclassified-typed-method";
        if (reason === "unclassified-typed-method") {
          unclassifiedTypedMethods += 1;
        }
        addExclusion(reason, member);
        continue;
      }
      methods.push({ cls, method, metadata });
      const args = getArguments(method);
      if (args.length === 0) zeroArgumentMethods += 1;
      if (requiredArgumentCount(method, member) < args.length) {
        defaultArgumentMethods += 1;
      }
      const types = [getReturnType(method), ...args.map((arg) => arg.type)];
      if (
        types.every((type) =>
          normalizeType(type) === "void" ||
          engineTypedScalarKind(type) !== null)
      ) {
        pureScalarMethods += 1;
      }
    }
  }
  return {
    typedMethods,
    methods,
    zeroArgumentMethods,
    defaultArgumentMethods,
    pureScalarMethods,
    unclassifiedTypedMethods,
    exclusions: [...exclusions.values()].sort(
      (left, right) =>
        right.count - left.count || left.reason.localeCompare(right.reason),
    ),
  };
}

function auditEngineTypedHostPropertyCoverage(
  classes,
  singletonNames,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  let directProperties = 0;
  let getterAccessors = 0;
  let setterAccessors = 0;
  let writableProperties = 0;
  let indexedProperties = 0;
  const unclosedAccessors = [];
  for (const cls of classes) {
    for (const property of cls.properties) {
      if (
        propertyPath(
          cls,
          property,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) === "variant-slow-path"
      ) {
        continue;
      }
      directProperties += 1;
      if (hasIndexedPropertyAccessor(property)) indexedProperties += 1;
      const getter = engineTypedPropertyAccessorMetadata(
        cls,
        property,
        "get",
        singletonNames,
        exposedClassNames,
      );
      if (getter === null) {
        unclosedAccessors.push(`${cls.name}.${property.name}:getter`);
      } else {
        getterAccessors += 1;
      }
      if (!isReadonlyProperty(property)) {
        writableProperties += 1;
        const setter = engineTypedPropertyAccessorMetadata(
          cls,
          property,
          "set",
          singletonNames,
          exposedClassNames,
        );
        if (setter === null) {
          unclosedAccessors.push(`${cls.name}.${property.name}:setter`);
        } else {
          setterAccessors += 1;
        }
      }
    }
  }
  return {
    directProperties,
    getterAccessors,
    setterAccessors,
    writableProperties,
    indexedProperties,
    unclosedAccessors,
  };
}

function v8FastWrapperSymbol(cls, method) {
  return `jsb_v8_fast_required_object_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function requiredObjectPostCallStatePolicy(cls, method) {
  const args = getArguments(method);
  const requiredArgs = requiredArgumentCount(method, `${cls.name}.${method.name}`);
  const stableNodeParentMutation = cls.name === "Node" &&
    (method.name === "add_child" || method.name === "remove_child");
  return stableNodeParentMutation && requiredArgs === 1 &&
      normalizeType(args[0]?.type) === "Node"
    ? "V8RequiredObjectPostCallStatePolicy::NODE_NATIVE_STATE_PROJECTION"
    : "V8RequiredObjectPostCallStatePolicy::NONE";
}

function v8FastZeroArgScalarWrapperSymbol(cls, method, kind) {
  return `jsb_v8_fast_zero_arg_${kind}_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function v8FastSingleScalarArgVoidWrapperSymbol(cls, method, kind) {
  return `jsb_v8_fast_${kind}_arg_void_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function v8SpecializedFixedVarargStringNameWrapperSymbol(cls, method, returnKind) {
  return `jsb_v8_specialized_fixed_vararg_string_name_${returnKind}_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function v8FastTwoScalarArgVoidWrapperSymbol(cls, method, kinds) {
  return `jsb_v8_fast_${kinds.join("_")}_arg_void_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function v8FastTwoScalarArgScalarReturnWrapperSymbol(
  cls,
  method,
  argumentKinds,
  returnKind,
) {
  return `jsb_v8_fast_${argumentKinds.join("_")}_arg_${returnKind}_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

function v8FastMultiScalarWrapperSymbol(
  cls,
  method,
  argumentKinds,
  returnKind,
) {
  return `jsb_v8_fast_${argumentKinds.join("_")}_args_${returnKind}_${cppSymbolPart(cls.name)}_${cppSymbolPart(method.name)}`;
}

const V8_FAST_SAFE_INT_RETURN_METAS = new Set([
  "int8",
  "uint8",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "char32",
]);

function isV8FastSafeIntScalarPropertyGetter(cls, property) {
  const getterMethod = findEngineTypedAccessorMethod(cls, property, "get");
  if (!getterMethod) return false;
  const retType = normalizeType(getReturnType(getterMethod));
  if (retType.startsWith("enum::")) return true;
  if (retType === "int" && V8_FAST_SAFE_INT_RETURN_METAS.has(String(getterMethod.returnMeta || ""))) {
    return true;
  }
  return false;
}

function collectV8FastSafeIntPropertyGetterKeys(classes) {
  const keys = [];
  for (const cls of classes) {
    for (const property of cls.properties) {
      if (isV8FastSafeIntScalarPropertyGetter(cls, property)) {
        keys.push({
          cls,
          property,
        });
      }
    }
  }
  keys.sort((left, right) =>
    left.cls.classId - right.cls.classId || left.property.propertyId - right.property.propertyId
  );
  return keys;
}

function v8FastPropertyGetterSymbol(cls, property, kindTag) {
  return `jsb_v8_fast_prop_get_${kindTag}_${cppSymbolPart(cls.name)}_${cppSymbolPart(property.name)}`;
}

function v8FastPropertySetterSymbol(cls, property, kindTag) {
  return `jsb_v8_fast_prop_set_${kindTag}_${cppSymbolPart(cls.name)}_${cppSymbolPart(property.name)}`;
}

function collectV8FastScalarProperties(
  classes,
  singletonNames,
  exposedClassNames,
  slowPathMembers,
  typedPathMembers,
) {
  const entries = [];
  for (const cls of classes) {
    for (const property of cls.properties) {
      const scalarKind = directScalarPropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      if (scalarKind === "GodotTSXTypedScalarKind::NONE") continue;
      const kindTag = scalarKind === "GodotTSXTypedScalarKind::BOOL"
        ? "bool"
        : scalarKind === "GodotTSXTypedScalarKind::INT"
          ? "int"
          : "float";
      const kindCode = kindTag === "bool" ? 1 : kindTag === "int" ? 2 : 3;
      const fastReturnType = kindTag === "bool" ? "bool" : kindTag === "int" ? "int64_t" : "double";
      const hasFastGetter = kindTag !== "int" || isV8FastSafeIntScalarPropertyGetter(cls, property);
      const hasFastSetter = !isReadonlyProperty(property);
      if (!hasFastGetter && !hasFastSetter) continue;
      const getterWrapperSymbol = hasFastGetter ? v8FastPropertyGetterSymbol(cls, property, kindTag) : null;
      const setterWrapperSymbol = hasFastSetter ? v8FastPropertySetterSymbol(cls, property, kindTag) : null;
      let getterPtrcallMethodName = null;
      let getterPtrcallMethodHash = 0;
      let getterPtrcallVar = null;
      if (hasFastGetter && propertyAccessorIndexExpression(cls, property, "get") === null) {
        const getterHostAccessor = engineTypedPropertyAccessorMetadata(
          cls,
          property,
          "get",
          singletonNames,
          exposedClassNames,
        );
        if (
          getterHostAccessor !== null &&
          Number.isInteger(getterHostAccessor.method.hash) &&
          getterHostAccessor.method.hash > 0 &&
          getArguments(getterHostAccessor.method).length === 0 &&
          getterHostAccessor.metadata.arguments.length === 0 &&
          getterHostAccessor.metadata.returnValue.kind === kindTag
        ) {
          getterPtrcallMethodName = getterHostAccessor.method.name;
          getterPtrcallMethodHash = getterHostAccessor.method.hash;
          getterPtrcallVar = `${getterWrapperSymbol}_ptrcall`;
        }
      }
      let setterPtrcallMethodName = null;
      let setterPtrcallMethodHash = 0;
      let setterPtrcallVar = null;
      if (hasFastSetter && propertyAccessorIndexExpression(cls, property, "set") === null) {
        const setterHostAccessor = engineTypedPropertyAccessorMetadata(
          cls,
          property,
          "set",
          singletonNames,
          exposedClassNames,
        );
        if (
          setterHostAccessor !== null &&
          Number.isInteger(setterHostAccessor.method.hash) &&
          setterHostAccessor.method.hash > 0 &&
          getArguments(setterHostAccessor.method).length === 1 &&
          setterHostAccessor.metadata.arguments.length === 1 &&
          setterHostAccessor.metadata.returnValue.kind === "void" &&
          setterHostAccessor.metadata.arguments[0].kind === kindTag
        ) {
          setterPtrcallMethodName = setterHostAccessor.method.name;
          setterPtrcallMethodHash = setterHostAccessor.method.hash;
          setterPtrcallVar = `${setterWrapperSymbol}_ptrcall`;
        }
      }
      entries.push({
        cls,
        property,
        kindTag,
        kindCode,
        fastReturnType,
        hasFastGetter,
        hasFastSetter,
        getterWrapperSymbol,
        setterWrapperSymbol,
        getterPtrcallMethodName,
        getterPtrcallMethodHash,
        getterPtrcallVar,
        setterPtrcallMethodName,
        setterPtrcallMethodHash,
        setterPtrcallVar,
        scalarGetterSymbol: cppScalarPropertyGetSymbol(cls.name, property.name),
        scalarSetterSymbol: cppScalarPropertySetSymbol(cls.name, property.name),
      });
    }
  }
  entries.sort((left, right) =>
    left.cls.classId - right.cls.classId || left.property.propertyId - right.property.propertyId
  );
  return entries;
}

// Manually and systematically audited Godot 4.6.2-stable zero-argument scalar
// read-only getters proven in engine C++ source to perform zero GDVIRTUAL calls,
// zero virtual dispatch, zero locks, zero memory allocations, zero script calls,
// zero notifications, and zero signal emissions. Default is false.
//
// Allowed error-reporting macros before the single `return` statement:
//   ERR_READ_THREAD_GUARD_V, ERR_THREAD_GUARD_V, ERR_FAIL_COND_V,
//   ERR_FAIL_COND_V_MSG, ERR_FAIL_NULL_V_MSG
// These macros only log errors and return a fallback value; no script error
// callback is registered in this runtime, so they cannot reenter JS. Any newly
// added entry must consist solely of zero or more of these allowed macros
// followed by a single `return <expr>;` statement (enforced by
// tests/godot-typed-binding-generator-regression.cjs).
const AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS = Object.freeze(
  new Map(Object.entries(require("./audited-godot-462-effect-free-scalar-getters.json"))),
);

function isAuditedGodot462EffectFreeScalarGetter(cls, method) {
  return AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS.has(`${cls.name}.${method.name}`);
}

function buildV8FastZeroArgScalarPreResolutionPlan(
  symbol,
  cls,
  method,
  kind,
  singletonNames,
  exposedClassNames,
) {
  const args = getArguments(method);
  const ptrcallVar = `${symbol}_ptrcall`;
  const staticDeclLines = [`const void *${ptrcallVar} = nullptr;`];
  let defaultArgsExpr = "nullptr";
  const infoInitLines = [];

  if (args.length === 0 && Number.isInteger(method.hash) && method.hash > 0) {
    const engineSignature = kind === "bool"
      ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN"
      : kind === "int"
        ? "GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN"
        : "GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN";
    infoInitLines.push(`  if (${ptrcallVar} == nullptr) {`);
    infoInitLines.push(`    ${ptrcallVar} = godottsx_pre_resolve_v8_fast_ptrcall_target(`);
    infoInitLines.push(`        "${cls.name}", "${method.name}", uint32_t(${method.hash}u), ${engineSignature});`);
    infoInitLines.push("  }");
    return { ptrcallVar, defaultArgsExpr, staticDeclLines, infoInitLines };
  }

  const metadata = engineTypedClosedMethodMetadata(
    cls,
    method,
    singletonNames,
    exposedClassNames,
  );
  if (metadata !== null &&
      args.length > 0 &&
      metadata.arguments.length === args.length &&
      metadata.arguments.every((a) => a.kind === "bool" || a.kind === "int" || a.kind === "float")) {
    const argPtrNames = [];
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      const metaArg = metadata.arguments[index];
      const rawDefault = String(godotDefaultValue(arg) ?? "").trim();
      let carrierVal = null;
      if (metaArg.kind === "bool" && (rawDefault === "true" || rawDefault === "false")) {
        carrierVal = rawDefault === "true" ? "uint8_t(1)" : "uint8_t(0)";
      } else if (metaArg.kind === "int" && /^[+-]?\d+$/.test(rawDefault)) {
        carrierVal = `int64_t(${rawDefault})`;
      } else if (metaArg.kind === "float" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(rawDefault)) {
        carrierVal = `double(${rawDefault})`;
      } else {
        return { ptrcallVar, defaultArgsExpr: "nullptr", staticDeclLines, infoInitLines: [] };
      }
      const carrierType = rawScalarCarrierCppType(metaArg.kind);
      const argVar = `${symbol}_defarg_${index}`;
      staticDeclLines.push(`constexpr ${carrierType} ${argVar} = ${carrierVal};`);
      argPtrNames.push(`&${argVar}`);
    }
    const argsArrVar = `${symbol}_defargs`;
    staticDeclLines.push(`const void *const ${argsArrVar}[] = {${argPtrNames.join(", ")}};`);
    defaultArgsExpr = argsArrVar;
    infoInitLines.push(`  if (${ptrcallVar} == nullptr) {`);
    for (const dline of emitEngineTypedMethodDescriptor(metadata)) {
      infoInitLines.push(`  ${dline}`);
    }
    infoInitLines.push(`    ${ptrcallVar} = godottsx_pre_resolve_v8_fast_ptrcall_descriptor(`);
    infoInitLines.push(`        "${cls.name}", "${method.name}", uint32_t(${method.hash}u), engine_descriptor);`);
    infoInitLines.push("  }");
  }

  return { ptrcallVar, defaultArgsExpr, staticDeclLines, infoInitLines };
}

function emitV8FastBindingsHeader() {
  return [
    "#pragma once",
    "",
    "#include <cstdint>",
    '#include "../core/godottsx_build_config.h"',
    '#include "../core/godottsx_typed_binding_registry.h"',
    "",
    "#if defined(GODOTTSX_WITH_V8)",
    "#include <v8.h>",
    "#include <v8-fast-api-calls.h>",
    "",
    "namespace godot {",
    "",
    "const v8::CFunction *generated_v8_fast_method(",
    "    uint32_t declaring_class_id,",
    "    uint32_t method_id);",
    "bool generated_v8_fast_scalar_int_property_getter_safe(",
    "    uint32_t declaring_class_id,",
    "    uint32_t property_id);",
    "bool generated_v8_fast_scalar_property(",
    "    uint32_t declaring_class_id,",
    "    uint32_t property_id,",
    "    v8::CFunction &out_getter_storage,",
    "    v8::CFunction &out_setter_storage,",
    "    bool &out_has_getter,",
    "    bool &out_has_setter,",
    "    const void **out_getter_ptrcall = nullptr,",
    "    const void **out_setter_ptrcall = nullptr);",
    "v8::FunctionCallback generated_v8_specialized_method_callback(",
    "    uint32_t declaring_class_id,",
    "    uint32_t method_id);",
    "#if GODOTTSX_NATIVE_CALL_SPEED",
    "bool generated_v8_zero_arg_scalar_method(",
    "    uint32_t declaring_class_id,",
    "    uint32_t method_id,",
    "    GodotTSXTypedZeroArgScalarMethod &out);",
    "bool generated_v8_single_scalar_arg_void_method(",
    "    uint32_t declaring_class_id,",
    "    uint32_t method_id,",
    "    GodotTSXTypedSingleScalarArgVoidMethod &out);",
    "v8::FunctionCallback generated_v8_zero_arg_scalar_callback(",
    "    uint32_t declaring_class_id,",
    "    uint32_t method_id);",
    "#endif",
    "",
    "} // namespace godot",
    "#endif",
    "",
  ].join("\n");
}

function emitV8FastBindingsCpp(
  classes,
  singletonNames,
  exposedClassNames,
  inheritsByClassName,
  memberNamePlan,
  slowPathMembers = new Set(),
  typedPathMembers = new Set(),
) {
  const methods = collectV8FastRequiredObjectMethods(
    classes,
    singletonNames,
    exposedClassNames,
  );
  const scalarMethods = collectV8FastZeroArgScalarMethods(classes, singletonNames);
  const directZeroArgScalarCallbacks = collectV8DirectZeroArgScalarCallbacks(
    classes,
    singletonNames,
    inheritsByClassName,
    memberNamePlan,
  );
  const scalarArgVoidMethods = collectV8FastSingleScalarArgVoidMethods(classes, singletonNames);
  const specializedFixedVarargStringNameMethods =
    collectV8SpecializedFixedVarargStringNameMethods(classes, singletonNames);
  const twoScalarArgVoidMethods = collectV8FastTwoScalarArgVoidMethods(classes, singletonNames);
  const twoScalarArgScalarReturnMethods =
    collectV8FastTwoScalarArgScalarReturnMethods(classes, singletonNames);
  const multiScalarMethods = collectV8FastMultiScalarMethods(
    classes,
    singletonNames,
  );
  const lines = [
    '#include "godot_v8_fast_bindings.h"',
    "",
    "#if defined(GODOTTSX_WITH_V8)",
    '#include "godot_typed_bindings.h"',
    '#include "../core/godottsx_engine_typed_host_client.h"',
    '#include "../backends/v8/v8_typed_bindings.h"',
    "",
    "namespace godot {",
    "namespace {",
    "",
  ];
  const coldInfoLines = [];
  lines.push("#if defined(_MSC_VER)");
  lines.push('#pragma code_seg(push, ".text$zp")');
  lines.push("#endif");
  lines.push("");
  for (const { cls, method, postCallPolicy } of methods) {
    const symbol = v8FastWrapperSymbol(cls, method);
    lines.push(`void ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    lines.push("    v8::Local<v8::Value> object_argument,");
    lines.push("    v8::FastApiCallbackOptions &options) {");
    lines.push("  dispatch_v8_generated_required_object_method(");
    lines.push("      receiver,");
    lines.push("      object_argument,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${cppDirectRequiredObjectMethodSymbol(cls.name, method.name)},`);
    lines.push(`      ${postCallPolicy},`);
    lines.push("      options.isolate);");
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  for (const { cls, method, kind, fastReturnType } of scalarMethods) {
    const symbol = v8FastZeroArgScalarWrapperSymbol(cls, method, kind);
    const dispatchName = kind === "bool"
      ? "dispatch_v8_generated_zero_arg_bool_method"
      : kind === "int"
        ? "dispatch_v8_generated_zero_arg_int_method"
        : "dispatch_v8_generated_zero_arg_float_method";
    const prePlan = buildV8FastZeroArgScalarPreResolutionPlan(
      symbol,
      cls,
      method,
      kind,
      singletonNames,
      exposedClassNames,
    );
    const effectFree = isAuditedGodot462EffectFreeScalarGetter(cls, method);
    lines.push(...prePlan.staticDeclLines);
    lines.push(`${fastReturnType} ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    lines.push("    v8::FastApiCallbackOptions &options) {");
    lines.push(`  return static_cast<${fastReturnType}>(${dispatchName}(`);
    lines.push("      receiver,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)},`);
    lines.push("      options.isolate,");
    lines.push(`      ${prePlan.ptrcallVar},`);
    lines.push(`      ${prePlan.defaultArgsExpr},`);
    lines.push(`      ${effectFree ? "true" : "false"}));`);
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    coldInfoLines.push(...prePlan.infoInitLines);
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  lines.push("#if defined(_MSC_VER)");
  lines.push("#pragma code_seg(pop)");
  lines.push("#endif");
  lines.push("");
  lines.push("#if GODOTTSX_NATIVE_CALL_SPEED");
  for (const { cls, method, kind, callbackSymbol } of directZeroArgScalarCallbacks) {
    const dispatchName = kind === "bool"
      ? "dispatch_v8_generated_zero_arg_bool_callback"
      : kind === "int"
        ? "dispatch_v8_generated_zero_arg_int_callback"
        : "dispatch_v8_generated_zero_arg_float_callback";
    lines.push(`void ${callbackSymbol}(const v8::FunctionCallbackInfo<v8::Value> &args) {`);
    lines.push(`  ${dispatchName}(`);
    lines.push("      args,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${method.methodId}u,`);
    lines.push(`      ${cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)});`);
    lines.push("}");
    lines.push("");
  }
  lines.push("#endif");
  lines.push("");
  lines.push("#if defined(_MSC_VER)");
  lines.push('#pragma code_seg(push, ".text$zp")');
  lines.push("#endif");
  lines.push("");
  for (const { cls, method, kind } of scalarArgVoidMethods) {
    const symbol = v8FastSingleScalarArgVoidWrapperSymbol(cls, method, kind);
    const argType = kind === "bool" ? "v8::Local<v8::Value>" : kind === "int" ? "int64_t" : "double";
    const dispatchName = `dispatch_v8_generated_${kind}_arg_void_method`;
    const ptrcallVar = `${symbol}_ptrcall`;
    if (kind === "bool") {
      lines.push(`const void *${ptrcallVar} = nullptr;`);
    }
    lines.push(`void ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    lines.push(`    ${argType} value,`);
    lines.push("    v8::FastApiCallbackOptions &options) {");
    lines.push(`  ${dispatchName}(`);
    lines.push("      receiver,");
    lines.push("      value,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    if (kind === "bool") {
      lines.push(`      ${cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)},`);
      lines.push("      options.isolate,");
      lines.push(`      ${ptrcallVar});`);
    } else {
      lines.push(`      ${cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)},`);
      lines.push("      options.isolate);");
    }
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    if (kind === "bool" && Number.isInteger(method.hash) && method.hash > 0) {
      coldInfoLines.push(`  if (${ptrcallVar} == nullptr) {`);
      coldInfoLines.push(`    ${ptrcallVar} = godottsx_pre_resolve_v8_fast_ptrcall_target(`);
      coldInfoLines.push(`        "${cls.name}", "${method.name}", uint32_t(${method.hash}u), GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID);`);
      coldInfoLines.push("  }");
    }
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  lines.push("#if defined(_MSC_VER)");
  lines.push("#pragma code_seg(pop)");
  lines.push("#endif");
  lines.push("");
  for (const { cls, method, returnKind } of specializedFixedVarargStringNameMethods) {
    const symbol = v8SpecializedFixedVarargStringNameWrapperSymbol(cls, method, returnKind);
    const dispatchName = returnKind === "void"
      ? "dispatch_v8_generated_fixed_vararg_string_name_void_method"
      : "dispatch_v8_generated_fixed_vararg_string_name_int_method";
    const directSymbol = returnKind === "void"
      ? cppDirectFixedVarargStringNameVoidMethodSymbol(cls.name, method.name)
      : cppDirectFixedVarargStringNameIntMethodSymbol(cls.name, method.name);
    lines.push(`void ${symbol}(const v8::FunctionCallbackInfo<v8::Value> &args) {`);
    lines.push(`  ${dispatchName}(`);
    lines.push("      args,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${directSymbol});`);
    lines.push("}");
    lines.push("");
  }
  lines.push("#if defined(_MSC_VER)");
  lines.push('#pragma code_seg(push, ".text$zp")');
  lines.push("#endif");
  lines.push("");
  for (const { cls, method, kinds } of twoScalarArgVoidMethods) {
    const symbol = v8FastTwoScalarArgVoidWrapperSymbol(cls, method, kinds);
    lines.push(`void ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    for (let index = 0; index < kinds.length; index += 1) {
      const type = kinds[index] === "bool" ? "bool" : rawScalarCarrierCppType(kinds[index]);
      lines.push(`    ${type} value_${index},`);
    }
    lines.push("    v8::FastApiCallbackOptions &options) {");
    const carrierNames = [];
    for (let index = 0; index < kinds.length; index += 1) {
      if (kinds[index] === "bool") {
        const name = `encoded_${index}`;
        carrierNames.push(name);
        lines.push(`  const uint8_t ${name} = value_${index} ? uint8_t(1) : uint8_t(0);`);
      } else {
        carrierNames.push(`value_${index}`);
      }
    }
    lines.push(`  const void *arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
    lines.push("  dispatch_v8_generated_raw_args_void_method(");
    lines.push("      receiver,");
    lines.push("      arguments,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${cppDirectTwoScalarArgVoidMethodSymbol(cls.name, method.name)},`);
    lines.push("      options.isolate);");
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  for (const {
    cls,
    method,
    argumentKinds,
    returnKind,
    fastReturnType,
  } of twoScalarArgScalarReturnMethods) {
    const symbol = v8FastTwoScalarArgScalarReturnWrapperSymbol(
      cls,
      method,
      argumentKinds,
      returnKind,
    );
    lines.push(`${fastReturnType} ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    for (let index = 0; index < argumentKinds.length; index += 1) {
      const type = argumentKinds[index] === "bool"
        ? "bool"
        : rawScalarCarrierCppType(argumentKinds[index]);
      lines.push(`    ${type} value_${index},`);
    }
    lines.push("    v8::FastApiCallbackOptions &options) {");
    const carrierNames = [];
    for (let index = 0; index < argumentKinds.length; index += 1) {
      if (argumentKinds[index] === "bool") {
        const name = `encoded_${index}`;
        carrierNames.push(name);
        lines.push(`  const uint8_t ${name} = value_${index} ? uint8_t(1) : uint8_t(0);`);
      } else {
        carrierNames.push(`value_${index}`);
      }
    }
    lines.push(`  const void *arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
    const dispatchName = `dispatch_v8_generated_raw_args_${returnKind}_method`;
    if (returnKind === "int") {
      lines.push(`  return static_cast<${fastReturnType}>(${dispatchName}(`);
    } else {
      lines.push(`  return ${dispatchName}(`);
    }
    lines.push("      receiver,");
    lines.push("      arguments,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${cppDirectTwoScalarArgScalarReturnMethodSymbol(cls.name, method.name)},`);
    lines.push(`      options.isolate${returnKind === "int" ? "));" : ");"}`);
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  for (const {
    cls,
    method,
    argumentKinds,
    returnKind,
    fastReturnType,
  } of multiScalarMethods) {
    const symbol = v8FastMultiScalarWrapperSymbol(
      cls,
      method,
      argumentKinds,
      returnKind,
    );
    lines.push(`${fastReturnType} ${symbol}(`);
    lines.push("    v8::Local<v8::Object> receiver,");
    for (let index = 0; index < argumentKinds.length; index += 1) {
      const type = argumentKinds[index] === "bool"
        ? "bool"
        : rawScalarCarrierCppType(argumentKinds[index]);
      lines.push(`    ${type} value_${index},`);
    }
    lines.push("    v8::FastApiCallbackOptions &options) {");
    const carrierNames = [];
    for (let index = 0; index < argumentKinds.length; index += 1) {
      if (argumentKinds[index] === "bool") {
        const name = `encoded_${index}`;
        carrierNames.push(name);
        lines.push(`  const uint8_t ${name} = value_${index} ? uint8_t(1) : uint8_t(0);`);
      } else {
        carrierNames.push(`value_${index}`);
      }
    }
    lines.push(`  const void *arguments[] = {${carrierNames.map((name) => `&${name}`).join(", ")}};`);
    const directSymbol = returnKind === "void"
      ? cppDirectMultiScalarArgVoidMethodSymbol(cls.name, method.name)
      : cppDirectMultiScalarArgScalarReturnMethodSymbol(cls.name, method.name);
    const dispatchName = returnKind === "void"
      ? "dispatch_v8_generated_raw_args_void_method"
      : `dispatch_v8_generated_raw_args_${returnKind}_method`;
    if (returnKind === "void") {
      lines.push(`  ${dispatchName}(`);
    } else if (returnKind === "int") {
      lines.push(`  return static_cast<${fastReturnType}>(${dispatchName}(`);
    } else {
      lines.push(`  return ${dispatchName}(`);
    }
    lines.push("      receiver,");
    lines.push("      arguments,");
    lines.push(`      JSB_CLASS_${cppSymbol(cls.name)},`);
    lines.push(`      ${directSymbol},`);
    lines.push(`      options.isolate${returnKind === "int" ? "));" : ");"}`);
    lines.push("}");
    lines.push("");
    coldInfoLines.push(`const v8::CFunction *${symbol}_info() {`);
    coldInfoLines.push("  static const v8::CFunction c_function =");
    coldInfoLines.push(`      v8::CFunction::Make(${symbol});`);
    coldInfoLines.push("  return &c_function;");
    coldInfoLines.push("}");
    coldInfoLines.push("");
  }
  lines.push("#if defined(_MSC_VER)");
  lines.push("#pragma code_seg(pop)");
  lines.push("#endif");
  lines.push("");
  lines.push("#if defined(_MSC_VER)");
  lines.push('#pragma code_seg(push, ".text$zz")');
  lines.push("#endif");
  lines.push("");
  lines.push(...coldInfoLines);
  lines.push("#if defined(_MSC_VER)");
  lines.push("#pragma code_seg(pop)");
  lines.push("#endif");
  lines.push("");
  const fastEntries = [
    ...methods.map(({ cls, method }) => ({
      cls,
      method,
      infoSymbol: `${v8FastWrapperSymbol(cls, method)}_info`,
    })),
    ...scalarMethods.map(({ cls, method, kind }) => ({
      cls,
      method,
      infoSymbol: `${v8FastZeroArgScalarWrapperSymbol(cls, method, kind)}_info`,
    })),
    ...scalarArgVoidMethods.map(({ cls, method, kind }) => ({
      cls,
      method,
      infoSymbol: `${v8FastSingleScalarArgVoidWrapperSymbol(cls, method, kind)}_info`,
    })),
    ...twoScalarArgVoidMethods.map(({ cls, method, kinds }) => ({
      cls,
      method,
      infoSymbol: `${v8FastTwoScalarArgVoidWrapperSymbol(cls, method, kinds)}_info`,
    })),
    ...twoScalarArgScalarReturnMethods.map(({
      cls,
      method,
      argumentKinds,
      returnKind,
    }) => ({
      cls,
      method,
      infoSymbol: `${v8FastTwoScalarArgScalarReturnWrapperSymbol(cls, method, argumentKinds, returnKind)}_info`,
    })),
    ...multiScalarMethods.map(({
      cls,
      method,
      argumentKinds,
      returnKind,
    }) => ({
      cls,
      method,
      infoSymbol: `${v8FastMultiScalarWrapperSymbol(cls, method, argumentKinds, returnKind)}_info`,
    })),
  ].sort((left, right) =>
    left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId
  );
  const specializedEntries = specializedFixedVarargStringNameMethods
    .map(({ cls, method, returnKind }) => ({
      cls,
      method,
      callbackSymbol: v8SpecializedFixedVarargStringNameWrapperSymbol(
        cls,
        method,
        returnKind,
      ),
    }))
    .sort((left, right) =>
      left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId
    );
  const zeroArgScalarEntries = scalarMethods
    .map(({ cls, method, kind }) => ({
      cls,
      method,
      kind,
      kindExpression: kind === "bool"
        ? "GodotTSXTypedZeroArgScalarKind::BOOL"
        : kind === "int"
          ? "GodotTSXTypedZeroArgScalarKind::INT"
          : "GodotTSXTypedZeroArgScalarKind::FLOAT",
      boolThunk: kind === "bool"
        ? cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
      intThunk: kind === "int"
        ? cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
      floatThunk: kind === "float"
        ? cppDirectZeroArgScalarMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
    }))
    .sort((left, right) =>
      left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId
    );
  const singleScalarArgVoidEntries = scalarArgVoidMethods
    .map(({ cls, method, kind }) => ({
      cls,
      method,
      kind,
      kindExpression: kind === "bool"
        ? "GodotTSXTypedSingleScalarArgVoidKind::BOOL"
        : kind === "int"
          ? "GodotTSXTypedSingleScalarArgVoidKind::INT"
          : "GodotTSXTypedSingleScalarArgVoidKind::FLOAT",
      boolThunk: kind === "bool"
        ? cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
      intThunk: kind === "int"
        ? cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
      floatThunk: kind === "float"
        ? cppDirectSingleScalarArgVoidMethodSymbol(cls.name, method.name, kind)
        : "nullptr",
    }))
    .sort((left, right) =>
      left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId
    );
  const directZeroArgScalarCallbackEntries = directZeroArgScalarCallbacks
    .slice()
    .sort((left, right) =>
      left.cls.classId - right.cls.classId || left.method.methodId - right.method.methodId
    );
  lines.push("struct V8FastMethodEntry {");
  lines.push("  uint64_t key;");
  lines.push("  const v8::CFunction *(*info)();");
  lines.push("};");
  lines.push("");
  lines.push("const V8FastMethodEntry kV8FastMethodEntries[] = {");
  for (const { cls, method, infoSymbol } of fastEntries) {
    lines.push(`  { (uint64_t(JSB_CLASS_${cppSymbol(cls.name)}) << 32) | uint64_t(${method.methodId}), ${infoSymbol} },`);
  }
  lines.push("};");
  lines.push("");
  lines.push("struct V8SpecializedMethodEntry {");
  lines.push("  uint64_t key;");
  lines.push("  v8::FunctionCallback callback;");
  lines.push("};");
  lines.push("");
  lines.push("const V8SpecializedMethodEntry kV8SpecializedMethodEntries[] = {");
  for (const { cls, method, callbackSymbol } of specializedEntries) {
    lines.push(`  { (uint64_t(JSB_CLASS_${cppSymbol(cls.name)}) << 32) | uint64_t(${method.methodId}), ${callbackSymbol} },`);
  }
  lines.push("};");
  lines.push("");
  lines.push("#if GODOTTSX_NATIVE_CALL_SPEED");
  lines.push("struct V8GeneratedZeroArgScalarMethodEntry {");
  lines.push("  uint64_t key;");
  lines.push("  GodotTSXTypedZeroArgScalarKind kind;");
  lines.push("  GodotTSXTypedDirectBoolScalarThunk bool_thunk;");
  lines.push("  GodotTSXTypedDirectIntScalarThunk int_thunk;");
  lines.push("  GodotTSXTypedDirectFloatScalarThunk float_thunk;");
  lines.push("};");
  lines.push("");
  lines.push("const V8GeneratedZeroArgScalarMethodEntry kV8GeneratedZeroArgScalarMethodEntries[] = {");
  for (const entry of zeroArgScalarEntries) {
    lines.push(`  { (uint64_t(JSB_CLASS_${cppSymbol(entry.cls.name)}) << 32) | uint64_t(${entry.method.methodId}), ${entry.kindExpression}, ${entry.boolThunk}, ${entry.intThunk}, ${entry.floatThunk} },`);
  }
  lines.push("};");
  lines.push("");
  lines.push("struct V8GeneratedSingleScalarArgVoidMethodEntry {");
  lines.push("  uint64_t key;");
  lines.push("  GodotTSXTypedSingleScalarArgVoidKind kind;");
  lines.push("  GodotTSXTypedDirectBoolArgVoidMethodThunk bool_thunk;");
  lines.push("  GodotTSXTypedDirectIntArgVoidMethodThunk int_thunk;");
  lines.push("  GodotTSXTypedDirectFloatArgVoidMethodThunk float_thunk;");
  lines.push("};");
  lines.push("");
  lines.push("const V8GeneratedSingleScalarArgVoidMethodEntry kV8GeneratedSingleScalarArgVoidMethodEntries[] = {");
  for (const entry of singleScalarArgVoidEntries) {
    lines.push(`  { (uint64_t(JSB_CLASS_${cppSymbol(entry.cls.name)}) << 32) | uint64_t(${entry.method.methodId}), ${entry.kindExpression}, ${entry.boolThunk}, ${entry.intThunk}, ${entry.floatThunk} },`);
  }
  lines.push("};");
  lines.push("");
  lines.push("struct V8GeneratedZeroArgScalarCallbackEntry {");
  lines.push("  uint64_t key;");
  lines.push("  v8::FunctionCallback callback;");
  lines.push("};");
  lines.push("");
  lines.push("const V8GeneratedZeroArgScalarCallbackEntry kV8GeneratedZeroArgScalarCallbackEntries[] = {");
  for (const entry of directZeroArgScalarCallbackEntries) {
    lines.push(`  { (uint64_t(JSB_CLASS_${cppSymbol(entry.cls.name)}) << 32) | uint64_t(${entry.method.methodId}), ${entry.callbackSymbol} },`);
  }
  lines.push("};");
  lines.push("#endif");
  lines.push("");
  const safeIntPropertyGetters = collectV8FastSafeIntPropertyGetterKeys(classes);
  const fastScalarProperties = collectV8FastScalarProperties(
    classes,
    singletonNames,
    exposedClassNames,
    slowPathMembers,
    typedPathMembers,
  );
  for (const propEntry of fastScalarProperties) {
    if (propEntry.getterPtrcallVar !== null) {
      lines.push(`const void *${propEntry.getterPtrcallVar} = nullptr;`);
    }
    if (propEntry.setterPtrcallVar !== null) {
      lines.push(`const void *${propEntry.setterPtrcallVar} = nullptr;`);
    }
  }
  lines.push("");
  lines.push("#if defined(_MSC_VER)");
  lines.push('#pragma code_seg(push, ".text$zp")');
  lines.push("#endif");
  lines.push("");
  lines.push("bool jsb_v8_fast_prop_typeinfo_bool_get(v8::Local<v8::Object>, v8::FastApiCallbackOptions &) { return false; }");
  lines.push("int64_t jsb_v8_fast_prop_typeinfo_int_get(v8::Local<v8::Object>, v8::FastApiCallbackOptions &) { return 0; }");
  lines.push("double jsb_v8_fast_prop_typeinfo_float_get(v8::Local<v8::Object>, v8::FastApiCallbackOptions &) { return 0.0; }");
  lines.push("void jsb_v8_fast_prop_typeinfo_set(v8::Local<v8::Object>, v8::Local<v8::Value>, v8::FastApiCallbackOptions &) {}");
  lines.push("");
  for (const propEntry of fastScalarProperties) {
    const classMacro = `JSB_CLASS_${cppSymbol(propEntry.cls.name)}`;
    if (propEntry.hasFastGetter) {
      const dispatchGet = `dispatch_v8_generated_scalar_${propEntry.kindTag}_property_get`;
      lines.push(`${propEntry.fastReturnType} ${propEntry.getterWrapperSymbol}(`);
      lines.push("    v8::Local<v8::Object> receiver,");
      lines.push("    v8::FastApiCallbackOptions &options) {");
      lines.push(`  return ${dispatchGet}(`);
      lines.push("      receiver,");
      lines.push("      options.isolate,");
      lines.push(`      ${classMacro},`);
      lines.push(`      ${propEntry.scalarGetterSymbol},`);
      lines.push(`      ${propEntry.getterPtrcallVar !== null ? propEntry.getterPtrcallVar : "nullptr"});`);
      lines.push("}");
      lines.push("");
    }
    if (propEntry.hasFastSetter) {
      const dispatchSet = `dispatch_v8_generated_scalar_${propEntry.kindTag}_property_set`;
      lines.push(`void ${propEntry.setterWrapperSymbol}(`);
      lines.push("    v8::Local<v8::Object> receiver,");
      lines.push("    v8::Local<v8::Value> value,");
      lines.push("    v8::FastApiCallbackOptions &options) {");
      lines.push(`  ${dispatchSet}(`);
      lines.push("      receiver,");
      lines.push("      value,");
      lines.push("      options.isolate,");
      lines.push(`      ${classMacro},`);
      lines.push(`      ${propEntry.scalarSetterSymbol},`);
      lines.push(`      ${propEntry.setterPtrcallVar !== null ? propEntry.setterPtrcallVar : "nullptr"});`);
      lines.push("}");
      lines.push("");
    }
  }
  lines.push("#if defined(_MSC_VER)");
  lines.push("#pragma code_seg(pop)");
  lines.push("#endif");
  lines.push("");
  lines.push("struct V8FastScalarPropertyEntry {");
  lines.push("  uint64_t key;");
  lines.push("  uint8_t kind;");
  lines.push("  const void *getter_address;");
  lines.push("  const void *setter_address;");
  lines.push("  const char *class_name;");
  lines.push("  const char *getter_method_name;");
  lines.push("  uint32_t getter_method_hash;");
  lines.push("  const void **getter_ptrcall_slot;");
  lines.push("  const char *setter_method_name;");
  lines.push("  uint32_t setter_method_hash;");
  lines.push("  const void **setter_ptrcall_slot;");
  lines.push("};");
  lines.push("");
  lines.push("const V8FastScalarPropertyEntry kV8FastScalarPropertyEntries[] = {");
  for (const propEntry of fastScalarProperties) {
    const getterAddr = propEntry.hasFastGetter
      ? `reinterpret_cast<const void *>(&${propEntry.getterWrapperSymbol})`
      : "nullptr";
    const setterAddr = propEntry.hasFastSetter
      ? `reinterpret_cast<const void *>(&${propEntry.setterWrapperSymbol})`
      : "nullptr";
    const getterMethodLiteral = propEntry.getterPtrcallMethodName !== null
      ? JSON.stringify(propEntry.getterPtrcallMethodName)
      : "nullptr";
    const getterSlotExpr = propEntry.getterPtrcallVar !== null
      ? `&${propEntry.getterPtrcallVar}`
      : "nullptr";
    const setterMethodLiteral = propEntry.setterPtrcallMethodName !== null
      ? JSON.stringify(propEntry.setterPtrcallMethodName)
      : "nullptr";
    const setterSlotExpr = propEntry.setterPtrcallVar !== null
      ? `&${propEntry.setterPtrcallVar}`
      : "nullptr";
    lines.push(
      `  { (uint64_t(JSB_CLASS_${cppSymbol(propEntry.cls.name)}) << 32) | uint64_t(${propEntry.property.propertyId}u), ${propEntry.kindCode}u, ${getterAddr}, ${setterAddr}, ${JSON.stringify(propEntry.cls.name)}, ${getterMethodLiteral}, uint32_t(${propEntry.getterPtrcallMethodHash}u), ${getterSlotExpr}, ${setterMethodLiteral}, uint32_t(${propEntry.setterPtrcallMethodHash}u), ${setterSlotExpr} },`,
    );
  }
  if (fastScalarProperties.length === 0) {
    lines.push("  { 0ull, 0u, nullptr, nullptr, nullptr, nullptr, 0u, nullptr, nullptr, 0u, nullptr },");
  }
  lines.push("};");
  lines.push("");
  lines.push("const uint64_t kV8FastSafeIntPropertyGetterKeys[] = {");
  for (const { cls, property } of safeIntPropertyGetters) {
    lines.push(
      `  ((uint64_t(JSB_CLASS_${cppSymbol(cls.name)}) << 32) | uint64_t(${property.propertyId}u)),`,
    );
  }
  if (safeIntPropertyGetters.length === 0) {
    lines.push("  0ull,");
  }
  lines.push("};");
  lines.push("");

  lines.push("} // namespace");
  lines.push("");
  lines.push("bool generated_v8_fast_scalar_property(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t property_id,");
  lines.push("    v8::CFunction &out_getter_storage,");
  lines.push("    v8::CFunction &out_setter_storage,");
  lines.push("    bool &out_has_getter,");
  lines.push("    bool &out_has_setter,");
  lines.push("    const void **out_getter_ptrcall,");
  lines.push("    const void **out_setter_ptrcall) {");
  lines.push("  out_has_getter = false;");
  lines.push("  out_has_setter = false;");
  lines.push("  if (out_getter_ptrcall != nullptr) *out_getter_ptrcall = nullptr;");
  lines.push("  if (out_setter_ptrcall != nullptr) *out_setter_ptrcall = nullptr;");
  if (fastScalarProperties.length === 0) {
    lines.push("  (void)declaring_class_id;");
    lines.push("  (void)property_id;");
    lines.push("  (void)out_getter_storage;");
    lines.push("  (void)out_setter_storage;");
    lines.push("  return false;");
  } else {
    lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(property_id);");
    lines.push("  size_t low = 0;");
    lines.push("  constexpr size_t count = sizeof(kV8FastScalarPropertyEntries) / sizeof(kV8FastScalarPropertyEntries[0]);");
    lines.push("  size_t high = count;");
    lines.push("  while (low < high) {");
    lines.push("    const size_t middle = low + (high - low) / 2;");
    lines.push("    if (kV8FastScalarPropertyEntries[middle].key < key) low = middle + 1;");
    lines.push("    else high = middle;");
    lines.push("  }");
    lines.push("  if (low >= count || kV8FastScalarPropertyEntries[low].key != key) return false;");
    lines.push("  const V8FastScalarPropertyEntry &entry = kV8FastScalarPropertyEntries[low];");
    lines.push("  if (entry.getter_ptrcall_slot != nullptr && entry.getter_method_name != nullptr) {");
    lines.push("    if (*entry.getter_ptrcall_slot == nullptr) {");
    lines.push("      const GodotTSXEngineTypedSignatureV1 get_sig = entry.kind == 1u");
    lines.push("          ? GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_RETURN");
    lines.push("          : (entry.kind == 2u ? GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_RETURN : GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN);");
    lines.push("      *entry.getter_ptrcall_slot = godottsx_pre_resolve_v8_fast_ptrcall_target(");
    lines.push("          entry.class_name, entry.getter_method_name, entry.getter_method_hash, get_sig);");
    lines.push("    }");
    lines.push("    if (out_getter_ptrcall != nullptr) *out_getter_ptrcall = *entry.getter_ptrcall_slot;");
    lines.push("  }");
    lines.push("  if (entry.setter_ptrcall_slot != nullptr && entry.setter_method_name != nullptr) {");
    lines.push("    if (*entry.setter_ptrcall_slot == nullptr) {");
    lines.push("      const GodotTSXEngineTypedSignatureV1 set_sig = entry.kind == 1u");
    lines.push("          ? GODOTTSX_ENGINE_TYPED_SIGNATURE_BOOL_ARG_VOID");
    lines.push("          : (entry.kind == 2u ? GODOTTSX_ENGINE_TYPED_SIGNATURE_INT_ARG_VOID : GODOTTSX_ENGINE_TYPED_SIGNATURE_FLOAT_ARG_VOID);");
    lines.push("      *entry.setter_ptrcall_slot = godottsx_pre_resolve_v8_fast_ptrcall_target(");
    lines.push("          entry.class_name, entry.setter_method_name, entry.setter_method_hash, set_sig);");
    lines.push("    }");
    lines.push("    if (out_setter_ptrcall != nullptr) *out_setter_ptrcall = *entry.setter_ptrcall_slot;");
    lines.push("  }");
    lines.push("  static const v8::CFunctionInfo *const kBoolGetInfo = v8::CFunction::Make(jsb_v8_fast_prop_typeinfo_bool_get).GetTypeInfo();");
    lines.push("  static const v8::CFunctionInfo *const kIntGetInfo = v8::CFunction::Make(jsb_v8_fast_prop_typeinfo_int_get).GetTypeInfo();");
    lines.push("  static const v8::CFunctionInfo *const kFloatGetInfo = v8::CFunction::Make(jsb_v8_fast_prop_typeinfo_float_get).GetTypeInfo();");
    lines.push("  static const v8::CFunctionInfo *const kSetInfo = v8::CFunction::Make(jsb_v8_fast_prop_typeinfo_set).GetTypeInfo();");
    lines.push("  if (entry.getter_address != nullptr) {");
    lines.push("    const v8::CFunctionInfo *get_info = entry.kind == 1u ? kBoolGetInfo : (entry.kind == 2u ? kIntGetInfo : kFloatGetInfo);");
    lines.push("    if (get_info != nullptr) {");
    lines.push("      out_getter_storage = v8::CFunction(entry.getter_address, get_info);");
    lines.push("      out_has_getter = true;");
    lines.push("    }");
    lines.push("  }");
    lines.push("  if (entry.setter_address != nullptr && kSetInfo != nullptr) {");
    lines.push("    out_setter_storage = v8::CFunction(entry.setter_address, kSetInfo);");
    lines.push("    out_has_setter = true;");
    lines.push("  }");
    lines.push("  return out_has_getter || out_has_setter;");
  }
  lines.push("}");
  lines.push("");
  lines.push("bool generated_v8_fast_scalar_int_property_getter_safe(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t property_id) {");
  if (safeIntPropertyGetters.length === 0) {
    lines.push("  (void)declaring_class_id;");
    lines.push("  (void)property_id;");
    lines.push("  return false;");
  } else {
    lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(property_id);");
    lines.push("  size_t low = 0;");
    lines.push("  size_t high = sizeof(kV8FastSafeIntPropertyGetterKeys) / sizeof(kV8FastSafeIntPropertyGetterKeys[0]);");
    lines.push("  while (low < high) {");
    lines.push("    const size_t middle = low + (high - low) / 2;");
    lines.push("    if (kV8FastSafeIntPropertyGetterKeys[middle] < key) low = middle + 1;");
    lines.push("    else high = middle;");
    lines.push("  }");
    lines.push("  const size_t count = sizeof(kV8FastSafeIntPropertyGetterKeys) / sizeof(kV8FastSafeIntPropertyGetterKeys[0]);");
    lines.push("  return low < count && kV8FastSafeIntPropertyGetterKeys[low] == key;");
  }
  lines.push("}");
  lines.push("");
  lines.push("#if GODOTTSX_NATIVE_CALL_SPEED");
  lines.push("bool generated_v8_zero_arg_scalar_method(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t method_id,");
  lines.push("    GodotTSXTypedZeroArgScalarMethod &out) {");
  lines.push("  out = GodotTSXTypedZeroArgScalarMethod();");
  lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(method_id);");
  lines.push("  size_t low = 0;");
  lines.push("  size_t high = sizeof(kV8GeneratedZeroArgScalarMethodEntries) / sizeof(kV8GeneratedZeroArgScalarMethodEntries[0]);");
  lines.push("  while (low < high) {");
  lines.push("    const size_t middle = low + (high - low) / 2;");
  lines.push("    if (kV8GeneratedZeroArgScalarMethodEntries[middle].key < key) low = middle + 1;");
  lines.push("    else high = middle;");
  lines.push("  }");
  lines.push("  const size_t count = sizeof(kV8GeneratedZeroArgScalarMethodEntries) / sizeof(kV8GeneratedZeroArgScalarMethodEntries[0]);");
  lines.push("  if (low >= count || kV8GeneratedZeroArgScalarMethodEntries[low].key != key) return false;");
  lines.push("  const auto &entry = kV8GeneratedZeroArgScalarMethodEntries[low];");
  lines.push("  out.kind = entry.kind;");
  lines.push("  out.bool_thunk = entry.bool_thunk;");
  lines.push("  out.int_thunk = entry.int_thunk;");
  lines.push("  out.float_thunk = entry.float_thunk;");
  lines.push("  return true;");
  lines.push("}");
  lines.push("");
  lines.push("v8::FunctionCallback generated_v8_zero_arg_scalar_callback(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t method_id) {");
  lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(method_id);");
  lines.push("  size_t low = 0;");
  lines.push("  size_t high = sizeof(kV8GeneratedZeroArgScalarCallbackEntries) / sizeof(kV8GeneratedZeroArgScalarCallbackEntries[0]);");
  lines.push("  while (low < high) {");
  lines.push("    const size_t middle = low + (high - low) / 2;");
  lines.push("    if (kV8GeneratedZeroArgScalarCallbackEntries[middle].key < key) low = middle + 1;");
  lines.push("    else high = middle;");
  lines.push("  }");
  lines.push("  const size_t count = sizeof(kV8GeneratedZeroArgScalarCallbackEntries) / sizeof(kV8GeneratedZeroArgScalarCallbackEntries[0]);");
  lines.push("  return low < count && kV8GeneratedZeroArgScalarCallbackEntries[low].key == key");
  lines.push("      ? kV8GeneratedZeroArgScalarCallbackEntries[low].callback");
  lines.push("      : nullptr;");
  lines.push("}");
  lines.push("");
  lines.push("bool generated_v8_single_scalar_arg_void_method(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t method_id,");
  lines.push("    GodotTSXTypedSingleScalarArgVoidMethod &out) {");
  lines.push("  out = GodotTSXTypedSingleScalarArgVoidMethod();");
  lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(method_id);");
  lines.push("  size_t low = 0;");
  lines.push("  size_t high = sizeof(kV8GeneratedSingleScalarArgVoidMethodEntries) / sizeof(kV8GeneratedSingleScalarArgVoidMethodEntries[0]);");
  lines.push("  while (low < high) {");
  lines.push("    const size_t middle = low + (high - low) / 2;");
  lines.push("    if (kV8GeneratedSingleScalarArgVoidMethodEntries[middle].key < key) low = middle + 1;");
  lines.push("    else high = middle;");
  lines.push("  }");
  lines.push("  const size_t count = sizeof(kV8GeneratedSingleScalarArgVoidMethodEntries) / sizeof(kV8GeneratedSingleScalarArgVoidMethodEntries[0]);");
  lines.push("  if (low >= count || kV8GeneratedSingleScalarArgVoidMethodEntries[low].key != key) return false;");
  lines.push("  const auto &entry = kV8GeneratedSingleScalarArgVoidMethodEntries[low];");
  lines.push("  out.kind = entry.kind;");
  lines.push("  out.bool_thunk = entry.bool_thunk;");
  lines.push("  out.int_thunk = entry.int_thunk;");
  lines.push("  out.float_thunk = entry.float_thunk;");
  lines.push("  return true;");
  lines.push("}");
  lines.push("");
  lines.push("#endif");
  lines.push("");
  lines.push("const v8::CFunction *generated_v8_fast_method(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t method_id) {");
  lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(method_id);");
  lines.push("  size_t low = 0;");
  lines.push("  size_t high = sizeof(kV8FastMethodEntries) / sizeof(kV8FastMethodEntries[0]);");
  lines.push("  while (low < high) {");
  lines.push("    const size_t middle = low + (high - low) / 2;");
  lines.push("    if (kV8FastMethodEntries[middle].key < key) low = middle + 1;");
  lines.push("    else high = middle;");
  lines.push("  }");
  lines.push("  const size_t count = sizeof(kV8FastMethodEntries) / sizeof(kV8FastMethodEntries[0]);");
  lines.push("  return low < count && kV8FastMethodEntries[low].key == key");
  lines.push("      ? kV8FastMethodEntries[low].info()");
  lines.push("      : nullptr;");
  lines.push("}");
  lines.push("");
  lines.push("v8::FunctionCallback generated_v8_specialized_method_callback(");
  lines.push("    uint32_t declaring_class_id,");
  lines.push("    uint32_t method_id) {");
  lines.push("  const uint64_t key = (uint64_t(declaring_class_id) << 32) | uint64_t(method_id);");
  lines.push("  size_t low = 0;");
  lines.push("  size_t high = sizeof(kV8SpecializedMethodEntries) / sizeof(kV8SpecializedMethodEntries[0]);");
  lines.push("  while (low < high) {");
  lines.push("    const size_t middle = low + (high - low) / 2;");
  lines.push("    if (kV8SpecializedMethodEntries[middle].key < key) low = middle + 1;");
  lines.push("    else high = middle;");
  lines.push("  }");
  lines.push("  const size_t count = sizeof(kV8SpecializedMethodEntries) / sizeof(kV8SpecializedMethodEntries[0]);");
  lines.push("  return low < count && kV8SpecializedMethodEntries[low].key == key");
  lines.push("      ? kV8SpecializedMethodEntries[low].callback");
  lines.push("      : nullptr;");
  lines.push("}");
  lines.push("");
  lines.push("} // namespace godot");
  lines.push("#endif");
  lines.push("");
  return lines.join("\n");
}

function emitManifest(classes, exposure, exposedClassNames) {
  const manifestClasses = {};
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const memberPathLists = collectMemberPathLists(classes, exposure, exposedClassNames);
  for (const cls of classes) {
    manifestClasses[cls.name] = {
      classId: cls.classId,
      inherits: cls.inherits || null,
      methods: {},
      properties: {},
      signals: {},
    };
    for (const method of cls.methods) {
      manifestClasses[cls.name].methods[method.name] = {
        methodId: method.methodId,
        isStatic: isGodotStaticMethod(method),
        isVararg: method.isVararg === true || method.is_vararg === true,
        requiredArgumentCount: requiredArgumentCount(method, `${cls.name}.${method.name}`),
        fixedArgumentCount: getArguments(method).length,
        path: methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers),
        returnType: tsPublicReturnType(getReturnType(method), exposedClassNames, {
          kind: "method-return",
          className: cls.name,
          memberName: method.name,
        }),
        returnTag: typeTag(getReturnType(method), exposedClassNames),
        containerSemantics: methodContainerSemantics(method),
        arguments: getArguments(method).map((arg) => ({
          name: arg.name,
          type: tsPublicInputType(arg.type, exposedClassNames, {
            kind: "method-arg",
            className: cls.name,
            memberName: method.name,
            argName: arg.name,
          }),
          tag: typeTag(arg.type, exposedClassNames),
        })),
      };
    }
    for (const property of cls.properties) {
      const propertyAbiType = effectivePropertyAccessorAbiType(cls, property);
      const propertyContext = {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      };
      const readonlyProperty = isReadonlyProperty(property);
      manifestClasses[cls.name].properties[property.name] = {
        propertyId: property.propertyId,
        path: propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers),
        type: tsPublicPropertyMetadataReturnType(property, exposedClassNames, propertyContext),
        tag: typeTag(propertyAbiType, exposedClassNames),
        inputType: tsPublicPropertyMetadataInputType(property, exposedClassNames, propertyContext),
        accessorAbiType: tsPublicReturnType(propertyAbiType, exposedClassNames, propertyContext),
        accessorAbiTag: typeTag(propertyAbiType, exposedClassNames),
        readonly: readonlyProperty,
        writable: !readonlyProperty,
      };
    }
    for (const signal of cls.signals) {
      manifestClasses[cls.name].signals[signal.name] = {
        signalId: signal.signalId,
        path: signalPath(cls, signal, slowPathMembers, typedPathMembers),
        arguments: getArguments(signal).map((arg) => ({
          name: arg.name,
          type: tsType(arg.type, exposedClassNames, {
            kind: "signal-arg",
            className: cls.name,
            memberName: signal.name,
            argName: arg.name,
          }),
          tag: typeTag(arg.type, exposedClassNames),
        })),
      };
    }
  }

  return JSON.stringify(
    {
      schemaVersion: 1,
      failClosed: true,
      generatedFromFullApiRegistry: exposure.generatedFromFullApiRegistry === true,
      nativeContainerConstructors: PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS,
      nativeContainerProtocol: {
        contract: "godottsx-typed-abi-v2",
        createOperation: "CREATE_CONTAINER",
        createOperationCode: 13,
        clearOperation: "CLEAR",
        clearOperationCode: 14,
        failClosed: true,
      },
      typedFastPathMembers: memberPathLists.typedFastPathMembers,
      variantSlowPathMembers: memberPathLists.variantSlowPathMembers,
      classes: manifestClasses,
      singletons: normalizeSingletonNames(exposure.singletons),
    },
    null,
    2
  ) + "\n";
}

function emitObjectModelManifest(classes, exposure, exposedClassNames) {
  const singletonNames = singletonNameSet(exposure);
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const memberPathLists = collectMemberPathLists(classes, exposure, exposedClassNames);
  const manifestClasses = {};
  const singletons = {};

  for (const cls of classes) {
    const singleton = singletonNames.has(cls.name);
    manifestClasses[cls.name] = {
      classId: cls.classId,
      inherits: cls.inherits || null,
      constructible: isConstructibleClass(cls, singletonNames, nonConstructibleNames),
      ownership: singleton ? "engine-owned-singleton" : "js-owned-until-scene-tree",
      methods: {},
      properties: {},
      signals: {},
    };
    for (const method of cls.methods) {
      manifestClasses[cls.name].methods[method.name] = {
        methodId: method.methodId,
        isStatic: isGodotStaticMethod(method),
        isVararg: method.isVararg === true || method.is_vararg === true,
        requiredArgumentCount: requiredArgumentCount(method, `${cls.name}.${method.name}`),
        fixedArgumentCount: getArguments(method).length,
        path: methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers),
        returnType: tsPublicReturnType(getReturnType(method), exposedClassNames, {
          kind: "method-return",
          className: cls.name,
          memberName: method.name,
        }),
        returnTag: typeTag(getReturnType(method), exposedClassNames),
        containerSemantics: methodContainerSemantics(method),
        arguments: getArguments(method).map((arg) => ({
          name: arg.name,
          type: tsPublicInputType(arg.type, exposedClassNames, {
            kind: "method-arg",
            className: cls.name,
            memberName: method.name,
            argName: arg.name,
          }),
          tag: typeTag(arg.type, exposedClassNames),
        })),
      };
    }
    for (const property of cls.properties) {
      const propertyAbiType = effectivePropertyAccessorAbiType(cls, property);
      const propertyContext = {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      };
      const readonlyProperty = isReadonlyProperty(property);
      manifestClasses[cls.name].properties[property.name] = {
        propertyId: property.propertyId,
        path: propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers),
        type: tsPublicPropertyMetadataReturnType(property, exposedClassNames, propertyContext),
        tag: typeTag(propertyAbiType, exposedClassNames),
        inputType: tsPublicPropertyMetadataInputType(property, exposedClassNames, propertyContext),
        accessorAbiType: tsPublicReturnType(propertyAbiType, exposedClassNames, propertyContext),
        accessorAbiTag: typeTag(propertyAbiType, exposedClassNames),
        readonly: readonlyProperty,
        writable: !readonlyProperty,
      };
    }
    for (const signal of cls.signals) {
      manifestClasses[cls.name].signals[signal.name] = {
        signalId: signal.signalId,
        path: signalPath(cls, signal, slowPathMembers, typedPathMembers),
        arguments: getArguments(signal).map((arg) => ({
          name: arg.name,
          type: tsType(arg.type, exposedClassNames, {
            kind: "signal-arg",
            className: cls.name,
            memberName: signal.name,
            argName: arg.name,
          }),
          tag: typeTag(arg.type, exposedClassNames),
        })),
      };
    }
  }

  for (const singletonName of singletonNames) {
    const cls = classes.find((candidate) => candidate.name === singletonName);
    singletons[singletonName] = {
      classId: cls?.classId ?? exposure.classIds?.[singletonName] ?? 0,
      constructible: false,
      ownership: "engine-owned-singleton",
      methods: cls ? manifestClasses[cls.name].methods : {},
      properties: cls ? manifestClasses[cls.name].properties : {},
      signals: cls ? manifestClasses[cls.name].signals : {},
    };
  }

  return JSON.stringify(
    {
      schemaVersion: 1,
      failClosed: true,
      generatedFromFullApiRegistry: exposure.generatedFromFullApiRegistry === true,
      nativeContainerConstructors: PUBLIC_NATIVE_CONTAINER_CONSTRUCTORS,
      typedFastPathMembers: memberPathLists.typedFastPathMembers,
      variantSlowPathMembers: memberPathLists.variantSlowPathMembers,
      classes: manifestClasses,
      singletons,
    },
    null,
    2
  ) + "\n";
}

function isGodotTSXRepoRoot(outputRoot) {
  const packagePath = path.join(outputRoot, "package.json");
  if (!fs.existsSync(packagePath)) {
    return false;
  }
  try {
    const packageJson = readJsonFile(packagePath, "output package");
    return (
      packageJson.name === "godottsx" &&
      fs.existsSync(path.join(outputRoot, "js-core")) &&
      fs.existsSync(path.join(outputRoot, "native", "godottsx_runtime")) &&
      fs.existsSync(path.join(outputRoot, "mini-game-host", "shared-sdk"))
    );
  } catch {
    return false;
  }
}

function countGeneratedOccurrences(source, marker) {
  if (typeof source !== "string" || source.length === 0) return 0;
  let count = 0;
  let offset = 0;
  while ((offset = source.indexOf(marker, offset)) !== -1) {
    count += 1;
    offset += marker.length;
  }
  return count;
}

function emitReport(classes, exposure, metadata, generatedCpp, generatedV8FastCpp) {
  const generatedMethods = classes.reduce((total, cls) => total + cls.methods.length, 0);
  const generatedStaticMethods = classes.reduce(
    (total, cls) => total + cls.methods.filter(isGodotStaticMethod).length,
    0,
  );
  const generatedProperties = classes.reduce((total, cls) => total + cls.properties.length, 0);
  const generatedSignals = classes.reduce((total, cls) => total + cls.signals.length, 0);
  const exposedClassNames = new Set(classes.map((cls) => cls.name));
  const singletonNames = singletonNameSet(exposure);
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const generatedDirectPropertyMembers = [];
  const generatedDynamicSerializedPropertyMembers = [];
  const generatedIndexedDirectPropertyMembers = [];
  for (const cls of classes) {
    for (const property of cls.properties) {
      const member = memberKey(cls, property);
      if (
        propertyPath(
          cls,
          property,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) === "variant-slow-path"
      ) {
        generatedDynamicSerializedPropertyMembers.push(member);
      } else {
        generatedDirectPropertyMembers.push(member);
        if (hasIndexedPropertyAccessor(property)) {
          generatedIndexedDirectPropertyMembers.push(member);
        }
      }
    }
  }
  const generatedV8FastRequiredObjectMethods =
    collectV8FastRequiredObjectMethods(
      classes,
      singletonNames,
      exposedClassNames,
    ).length;
  const generatedV8FastZeroArgScalarMethods =
    collectV8FastZeroArgScalarMethods(classes, singletonNames);
  const generatedV8FastSingleScalarArgVoidMethods =
    collectV8FastSingleScalarArgVoidMethods(classes, singletonNames);
  const generatedV8FastTwoScalarArgVoidMethods =
    collectV8FastTwoScalarArgVoidMethods(classes, singletonNames);
  const generatedEngineTypedHostTwoScalarArgScalarReturnMethods =
    collectEngineTypedHostTwoScalarArgScalarReturnMethods(
      classes,
      singletonNames,
    );
  const generatedV8FastTwoScalarArgScalarReturnMethods =
    collectV8FastTwoScalarArgScalarReturnMethods(classes, singletonNames);
  const generatedEngineTypedHostMultiScalarMethods =
    collectEngineTypedHostMultiScalarMethods(classes, singletonNames);
  const generatedV8FastMultiScalarMethods =
    collectV8FastMultiScalarMethods(classes, singletonNames);
  const generatedEngineTypedHostObjectAndSingletonMethods =
    collectEngineTypedHostObjectAndSingletonMethods(
      classes,
      singletonNames,
      exposedClassNames,
    );
  const generatedEngineTypedHostObjectAndSingletonTypedMethods =
    generatedEngineTypedHostObjectAndSingletonMethods.filter(
      ({ cls, method }) =>
        methodPath(
          cls,
          method,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) !== "variant-slow-path",
    );
  const generatedEngineTypedHostDirectObjectCallSites =
    generatedEngineTypedHostObjectAndSingletonMethods.filter(
      ({ cls, method }) =>
        supportsGeneratedDirectRequiredObjectMethod(
          cls,
          method,
          singletonNames,
          exposedClassNames,
        ),
    );
  const generatedEngineTypedHostBasicValueEligibleMethods =
    collectEngineTypedHostBasicValueMethods(
      classes,
      singletonNames,
      exposedClassNames,
    );
  const generatedEngineTypedHostBasicValueMethods =
    generatedEngineTypedHostBasicValueEligibleMethods.filter(
      ({ cls, method }) =>
        methodPath(
          cls,
          method,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) !== "variant-slow-path",
    );
  const generatedEngineTypedHostBasicValueDirectObjectCallSites =
    generatedEngineTypedHostBasicValueEligibleMethods.filter(
      ({ cls, method }) =>
        supportsGeneratedDirectRequiredObjectMethod(
          cls,
          method,
          singletonNames,
          exposedClassNames,
        ),
    );
  const generatedEngineTypedHostComplexContainerEligibleMethods =
    collectEngineTypedHostComplexContainerMethods(
      classes,
      singletonNames,
      exposedClassNames,
    );
  const generatedEngineTypedHostComplexContainerMethods =
    generatedEngineTypedHostComplexContainerEligibleMethods.filter(
      ({ cls, method }) =>
        methodPath(
          cls,
          method,
          exposedClassNames,
          slowPathMembers,
          typedPathMembers,
        ) !== "variant-slow-path",
    );
  const engineTypedHostClosedCoverage =
    auditEngineTypedHostClosedMethodCoverage(
      classes,
      singletonNames,
      exposedClassNames,
      slowPathMembers,
      typedPathMembers,
    );
  const engineTypedHostPropertyCoverage =
    auditEngineTypedHostPropertyCoverage(
      classes,
      singletonNames,
      exposedClassNames,
      slowPathMembers,
      typedPathMembers,
    );
  const generatedScalarProperties = [];
  const generatedEngineTypedHostScalarProperties = [];
  const generatedNativeVariantProperties = [];
  for (const cls of classes) {
    for (const property of cls.properties) {
      if (supportsDirectNativeVariantPropertyAccessor(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      )) {
        generatedNativeVariantProperties.push({
          member: `${cls.name}.${property.name}`,
          type: effectivePropertyAccessorAbiType(cls, property),
          writable: !isReadonlyProperty(property),
        });
      }
      const scalarKind = directScalarPropertyKind(
        cls,
        property,
        exposedClassNames,
        slowPathMembers,
        typedPathMembers,
      );
      if (scalarKind === "GodotTSXTypedScalarKind::NONE") continue;
      const scalarMetadata = engineTypedScalarPropertyMetadata(scalarKind);
      const writable = !isReadonlyProperty(property);
      generatedScalarProperties.push({ kind: scalarMetadata.reportKind, writable });
      const getter = findEngineTypedAccessorMethod(cls, property, "get");
      const setter = writable
        ? findEngineTypedAccessorMethod(cls, property, "set")
        : null;
      if (getter && (!writable || setter)) {
        generatedEngineTypedHostScalarProperties.push({
          kind: scalarMetadata.reportKind,
          writable,
        });
      }
    }
  }
  const { typedFastPathMembers, variantSlowPathMembers, unsupportedMembers } = countMemberPaths(
    classes,
    exposure,
    exposedClassNames
  );
  return JSON.stringify(
    {
      schemaVersion: 1,
      failClosed: exposure.failClosed,
      generatedFromFullApiRegistry: metadata.generatedFromFullApiRegistry === true,
      apiAvailabilitySource: metadata.apiAvailabilitySource,
      generationContractSource: metadata.generationContractSource,
      generatedClasses: classes.length,
      generatedMethods,
      generatedStaticMethods,
      generatedProperties,
      generatedDirectAccessorProperties: generatedDirectPropertyMembers.length,
      generatedDynamicSerializedProperties: generatedDynamicSerializedPropertyMembers.length,
      generatedIndexedDirectAccessorProperties: generatedIndexedDirectPropertyMembers.length,
      generatedDirectPropertyMembers: generatedDirectPropertyMembers.sort(),
      generatedDynamicSerializedPropertyMembers: generatedDynamicSerializedPropertyMembers.sort(),
      generatedIndexedDirectPropertyMembers: generatedIndexedDirectPropertyMembers.sort(),
      generatedSignals,
      generatedV8FastRequiredObjectMethods,
      generatedV8FastZeroArgBoolMethods: generatedV8FastZeroArgScalarMethods.filter(
        ({ kind }) => kind === "bool",
      ).length,
      generatedV8FastZeroArgIntMethods: generatedV8FastZeroArgScalarMethods.filter(
        ({ kind }) => kind === "int",
      ).length,
      generatedV8FastZeroArgFloatMethods: generatedV8FastZeroArgScalarMethods.filter(
        ({ kind }) => kind === "float",
      ).length,
      generatedV8FastBoolArgVoidMethods: generatedV8FastSingleScalarArgVoidMethods.filter(
        ({ kind }) => kind === "bool",
      ).length,
      generatedV8FastIntArgVoidMethods: generatedV8FastSingleScalarArgVoidMethods.filter(
        ({ kind }) => kind === "int",
      ).length,
      generatedV8FastFloatArgVoidMethods: generatedV8FastSingleScalarArgVoidMethods.filter(
        ({ kind }) => kind === "float",
      ).length,
      generatedV8FastTwoScalarArgVoidMethods:
        generatedV8FastTwoScalarArgVoidMethods.length,
      generatedEngineTypedHostTwoScalarArgVoidMethods:
        generatedV8FastTwoScalarArgVoidMethods.length,
      generatedEngineTypedHostTwoScalarArgScalarReturnMethods:
        generatedEngineTypedHostTwoScalarArgScalarReturnMethods.length,
      generatedEngineTypedHostTwoScalarArgBoolReturnMethods:
        generatedEngineTypedHostTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "bool",
        ).length,
      generatedEngineTypedHostTwoScalarArgIntReturnMethods:
        generatedEngineTypedHostTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "int",
        ).length,
      generatedEngineTypedHostTwoScalarArgFloatReturnMethods:
        generatedEngineTypedHostTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "float",
        ).length,
      generatedV8FastTwoScalarArgBoolReturnMethods:
        generatedV8FastTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "bool",
        ).length,
      generatedV8FastTwoScalarArgIntReturnMethods:
        generatedV8FastTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "int",
        ).length,
      generatedV8FastTwoScalarArgFloatReturnMethods:
        generatedV8FastTwoScalarArgScalarReturnMethods.filter(
          ({ returnKind }) => returnKind === "float",
        ).length,
      generatedEngineTypedHostMultiScalarMethods:
        generatedEngineTypedHostMultiScalarMethods.length,
      generatedEngineTypedHostMultiScalarVoidMethods:
        generatedEngineTypedHostMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "void",
        ).length,
      generatedEngineTypedHostMultiScalarBoolReturnMethods:
        generatedEngineTypedHostMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "bool",
        ).length,
      generatedEngineTypedHostMultiScalarIntReturnMethods:
        generatedEngineTypedHostMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "int",
        ).length,
      generatedEngineTypedHostMultiScalarFloatReturnMethods:
        generatedEngineTypedHostMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "float",
        ).length,
      generatedEngineTypedHostMultiScalarMaximumArity:
        Math.max(
          0,
          ...generatedEngineTypedHostMultiScalarMethods.map(
            ({ argumentKinds }) => argumentKinds.length,
          ),
        ),
      generatedV8FastMultiScalarMethods:
        generatedV8FastMultiScalarMethods.length,
      generatedV8FastMultiScalarVoidMethods:
        generatedV8FastMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "void",
        ).length,
      generatedV8FastMultiScalarBoolReturnMethods:
        generatedV8FastMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "bool",
        ).length,
      generatedV8FastMultiScalarIntReturnMethods:
        generatedV8FastMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "int",
        ).length,
      generatedV8FastMultiScalarFloatReturnMethods:
        generatedV8FastMultiScalarMethods.filter(
          ({ returnKind }) => returnKind === "float",
        ).length,
      generatedV8FastMethodEntries:
        countGeneratedOccurrences(
          generatedV8FastCpp,
          "v8::CFunction::Make(",
        ) -
        countGeneratedOccurrences(
          generatedV8FastCpp,
          "v8::CFunction::Make(jsb_v8_fast_prop_typeinfo_",
        ),
      generatedEngineTypedHostCacheSites: countGeneratedOccurrences(
        generatedCpp,
        "static const bool engine_host_available = godottsx_engine_typed_host() != nullptr;",
      ),
      generatedEngineTypedHostMethodCacheSites: countGeneratedOccurrences(
        generatedCpp,
        "static const GodotTSXEngineMethodHandleV1 engine_host_method =",
      ),
      generatedEngineTypedHostAccessorCacheSites: countGeneratedOccurrences(
        generatedCpp,
        "static const GodotTSXEngineMethodHandleV1 engine_host_accessor =",
      ),
      generatedEngineTypedHostDescriptorResolverSites: countGeneratedOccurrences(
        generatedCpp,
        "godottsx_resolve_engine_typed_method_descriptor(",
      ),
      generatedEngineTypedHostScalarResolverSites: countGeneratedOccurrences(
        generatedCpp,
        "godottsx_resolve_engine_typed_method(",
      ),
      generatedEngineTypedHostObjectAndSingletonEligibleMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.length,
      generatedEngineTypedHostObjectAndSingletonMethods:
        generatedEngineTypedHostObjectAndSingletonTypedMethods.length,
      generatedEngineTypedHostObjectAndSingletonExcludedVariantSlowPathMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.length -
        generatedEngineTypedHostObjectAndSingletonTypedMethods.length,
      generatedEngineTypedHostDirectObjectCallSites:
        generatedEngineTypedHostDirectObjectCallSites.length,
      generatedEngineTypedHostObjectAndSingletonCallSites:
        generatedEngineTypedHostObjectAndSingletonTypedMethods.length +
        generatedEngineTypedHostDirectObjectCallSites.length,
      generatedEngineTypedHostObjectArgumentEligibleMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.filter(
          ({ metadata }) => metadata.hasObjectArgument,
        ).length,
      generatedEngineTypedHostObjectReturnEligibleMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.filter(
          ({ metadata }) => metadata.hasObjectReturn,
        ).length,
      generatedEngineTypedHostSingletonEligibleMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.filter(
          ({ metadata }) => metadata.singleton,
        ).length,
      generatedEngineTypedHostSingletonObjectEligibleMethods:
        generatedEngineTypedHostObjectAndSingletonMethods.filter(
          ({ metadata }) =>
            metadata.singleton &&
            (metadata.hasObjectArgument || metadata.hasObjectReturn),
        ).length,
      generatedEngineTypedHostBasicValueEligibleMethods:
        generatedEngineTypedHostBasicValueEligibleMethods.length,
      generatedEngineTypedHostBasicValueMethods:
        generatedEngineTypedHostBasicValueMethods.length,
      generatedEngineTypedHostBasicValueExcludedVariantSlowPathMethods:
        generatedEngineTypedHostBasicValueEligibleMethods.length -
        generatedEngineTypedHostBasicValueMethods.length,
      generatedEngineTypedHostBasicValueDirectObjectCallSites:
        generatedEngineTypedHostBasicValueDirectObjectCallSites.length,
      generatedEngineTypedHostBasicValueCallSites:
        generatedEngineTypedHostBasicValueMethods.length +
        generatedEngineTypedHostBasicValueDirectObjectCallSites.length,
      generatedEngineTypedHostBasicValueArgumentEligibleMethods:
        generatedEngineTypedHostBasicValueEligibleMethods.filter(
          ({ metadata }) => metadata.hasBasicValueArgument,
        ).length,
      generatedEngineTypedHostBasicValueReturnEligibleMethods:
        generatedEngineTypedHostBasicValueEligibleMethods.filter(
          ({ metadata }) => metadata.hasBasicValueReturn,
        ).length,
      generatedEngineTypedHostBasicValueSingletonEligibleMethods:
        generatedEngineTypedHostBasicValueEligibleMethods.filter(
          ({ metadata }) => metadata.singleton,
        ).length,
      generatedEngineTypedHostComplexContainerEligibleMethods:
        generatedEngineTypedHostComplexContainerEligibleMethods.length,
      generatedEngineTypedHostComplexContainerMethods:
        generatedEngineTypedHostComplexContainerMethods.length,
      generatedEngineTypedHostComplexContainerExcludedDynamicMethods:
        generatedEngineTypedHostComplexContainerEligibleMethods.length -
        generatedEngineTypedHostComplexContainerMethods.length,
      generatedEngineTypedHostComplexContainerArgumentMethods:
        generatedEngineTypedHostComplexContainerMethods.filter(
          ({ metadata }) => metadata.hasComplexContainerArgument,
        ).length,
      generatedEngineTypedHostComplexContainerReturnMethods:
        generatedEngineTypedHostComplexContainerMethods.filter(
          ({ metadata }) => metadata.hasComplexContainerReturn,
        ).length,
      generatedEngineTypedHostComplexContainerSingletonMethods:
        generatedEngineTypedHostComplexContainerMethods.filter(
          ({ metadata }) => metadata.singleton,
        ).length,
      generatedEngineTypedHostComplexContainerCallSites:
        generatedEngineTypedHostComplexContainerMethods.length,
      generatedEngineTypedHostClosedTypedMethods:
        engineTypedHostClosedCoverage.typedMethods,
      generatedEngineTypedHostClosedMethods:
        engineTypedHostClosedCoverage.methods.length,
      generatedEngineTypedHostClosedZeroArgumentMethods:
        engineTypedHostClosedCoverage.zeroArgumentMethods,
      generatedEngineTypedHostClosedDefaultArgumentMethods:
        engineTypedHostClosedCoverage.defaultArgumentMethods,
      generatedEngineTypedHostClosedPureScalarMethods:
        engineTypedHostClosedCoverage.pureScalarMethods,
      generatedEngineTypedHostClosedUnclassifiedTypedMethods:
        engineTypedHostClosedCoverage.unclassifiedTypedMethods,
      generatedEngineTypedHostClosedExclusions:
        engineTypedHostClosedCoverage.exclusions,
      generatedEngineTypedHostDirectProperties:
        engineTypedHostPropertyCoverage.directProperties,
      generatedEngineTypedHostPropertyGetterAccessors:
        engineTypedHostPropertyCoverage.getterAccessors,
      generatedEngineTypedHostPropertySetterAccessors:
        engineTypedHostPropertyCoverage.setterAccessors,
      generatedEngineTypedHostWritableProperties:
        engineTypedHostPropertyCoverage.writableProperties,
      generatedEngineTypedHostIndexedProperties:
        engineTypedHostPropertyCoverage.indexedProperties,
      generatedEngineTypedHostUnclosedPropertyAccessors:
        engineTypedHostPropertyCoverage.unclosedAccessors,
      engineTypedHostEligibleBoolPropertyGetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind }) => kind === "bool",
      ).length,
      engineTypedHostEligibleIntPropertyGetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind }) => kind === "int",
      ).length,
      engineTypedHostEligibleFloatPropertyGetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind }) => kind === "float",
      ).length,
      engineTypedHostEligibleBoolPropertySetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind, writable }) => kind === "bool" && writable,
      ).length,
      engineTypedHostEligibleIntPropertySetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind, writable }) => kind === "int" && writable,
      ).length,
      engineTypedHostEligibleFloatPropertySetters: generatedEngineTypedHostScalarProperties.filter(
        ({ kind, writable }) => kind === "float" && writable,
      ).length,
      engineTypedHostPropertyDispatchEnabled: ENGINE_TYPED_HOST_PROPERTY_DISPATCH,
      engineTypedHostScalarPropertyDispatchEnabled: ENGINE_TYPED_HOST_PROPERTY_DISPATCH,
      scalarPropertyDispatchBackend: ENGINE_TYPED_HOST_PROPERTY_DISPATCH
        ? "engine-typed-host"
        : "godot-cpp-direct-accessor",
      generatedScalarBoolPropertyGetters: generatedScalarProperties.filter(
        ({ kind }) => kind === "bool",
      ).length,
      generatedScalarIntPropertyGetters: generatedScalarProperties.filter(
        ({ kind }) => kind === "int",
      ).length,
      generatedScalarFloatPropertyGetters: generatedScalarProperties.filter(
        ({ kind }) => kind === "float",
      ).length,
      generatedScalarBoolPropertySetters: generatedScalarProperties.filter(
        ({ kind, writable }) => kind === "bool" && writable,
      ).length,
      generatedScalarIntPropertySetters: generatedScalarProperties.filter(
        ({ kind, writable }) => kind === "int" && writable,
      ).length,
      generatedScalarFloatPropertySetters: generatedScalarProperties.filter(
        ({ kind, writable }) => kind === "float" && writable,
      ).length,
      generatedNativeVariantPropertyGetters: generatedNativeVariantProperties.length,
      generatedNativeVariantPropertySetters: generatedNativeVariantProperties.filter(
        ({ writable }) => writable,
      ).length,
      generatedNativeVariantProperties,
      typedFastPathMembers,
      variantSlowPathMembers,
      unsupportedMembers,
    },
    null,
    2
  ) + "\n";
}

function writeFileIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) {
    return false;
  }
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

function partitionGeneratedCppClasses(classes) {
  const shards = [];
  for (let index = 0; index < classes.length; index += GENERATED_CPP_CLASSES_PER_SHARD) {
    shards.push(classes.slice(index, index + GENERATED_CPP_CLASSES_PER_SHARD));
  }
  return shards;
}

function collectGeneratedCppRegistrationLines(
  classes,
  inheritsByClassName,
  singletonNames,
  nonConstructibleNames,
) {
  const classesByName = new Map(classes.map((cls) => [cls.name, cls]));
  const classLines = [];
  const memberLines = [];
  for (const cls of classes) {
    const parentName = inheritsByClassName.get(cls.name) || null;
    const parentClassId = parentName && classesByName.has(parentName)
      ? `JSB_CLASS_${cppSymbol(parentName)}`
      : "0";
    classLines.push(
      `  registry.register_typed_class(JSB_CLASS_${cppSymbol(cls.name)}, ${parentClassId}, ${JSON.stringify(cls.name)});`,
    );
  }
  for (const cls of classes) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      memberLines.push(
        `  registry.register_constructor(JSB_CLASS_${cppSymbol(cls.name)}, ${cppConstructSymbol(cls.name)});`,
      );
    }
    for (const method of cls.methods) {
      const registrationClassNames = isGodotStaticMethod(method)
        ? [cls.name]
        : getMethodRegistrationClassNames(cls, classes, inheritsByClassName);
      const nativeSpec = activeNativeMethodSpecs.get(nativeMethodKey(cls, method));
      const methodLines = [];
      const containerTransaction = activeNativeMethodRoutes.get(nativeMethodKey(cls, method)) === "container-transaction";
      if (nativeSpec !== undefined) {
        methodLines.push("#if defined(GODOTTSX_WITH_V8)");
        for (const registrationClassName of registrationClassNames) {
          methodLines.push(`  registry.register_native_method(JSB_CLASS_${cppSymbol(registrationClassName)}, *GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(${nativeSpec.index}));`);
        }
        methodLines.push("#else");
      }
      for (const registrationClassName of registrationClassNames) {
        methodLines.push(
          `  registry.register_typed_method(JSB_CLASS_${cppSymbol(registrationClassName)}, ${method.methodId}, ${cppMethodSymbol(cls.name, method.name)}, ${packedArrayArgumentSignature(getArguments(method))}, JSB_CLASS_${cppSymbol(cls.name)}, ${generatedMethodDisposalMode(cls.name, method.name)}, ${isGodotStaticMethod(method) ? "true" : "false"}${containerTransaction ? ", true" : ""});`,
        );
      }
      if (nativeSpec !== undefined) methodLines.push("#endif");
      // 分片只拆完整方法块，不能把一个预处理条件切到两个翻译单元。
      memberLines.push(methodLines.join("\n"));
    }
    for (const property of cls.properties) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        memberLines.push(
          `  registry.register_typed_property_getter(JSB_CLASS_${cppSymbol(registrationClassName)}, ${property.propertyId}, ${cppPropertyGetSymbol(cls.name, property.name)}, JSB_CLASS_${cppSymbol(cls.name)});`,
        );
        if (!isReadonlyProperty(property)) {
          memberLines.push(
            `  registry.register_typed_property_setter(JSB_CLASS_${cppSymbol(registrationClassName)}, ${property.propertyId}, ${cppPropertySetSymbol(cls.name, property.name)}, ${packedArrayKindSymbol(effectivePropertyAccessorAbiType(cls, property))}, JSB_CLASS_${cppSymbol(cls.name)});`,
          );
        }
      }
    }
    for (const signal of cls.signals) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        memberLines.push(
          `  registry.register_typed_signal(JSB_CLASS_${cppSymbol(registrationClassName)}, ${signal.signalId}, ${cppSignalConnectSymbol()}, JSB_CLASS_${cppSymbol(cls.name)});`,
        );
      }
    }
  }
  return { classLines, memberLines };
}

function partitionGeneratedCppLines(lines, shardCount) {
  if (!Number.isInteger(shardCount) || shardCount <= 0) {
    throw new Error(`Invalid generated C++ line shard count: ${shardCount}`);
  }
  const shards = [];
  const weights = lines.map((line) => line.split("\n").length);
  let remainingWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let offset = 0;
  for (let index = 0; index < shardCount; index += 1) {
    const remainingShards = shardCount - index;
    const targetWeight = Math.ceil(remainingWeight / remainingShards);
    const begin = offset;
    let weight = 0;
    while (offset < lines.length &&
        (index === shardCount - 1 || weight < targetWeight)) {
      weight += weights[offset];
      offset += 1;
    }
    shards.push(lines.slice(begin, offset));
    remainingWeight -= weight;
  }
  return shards;
}

function generatedCppShardFileName(index) {
  return `godot_typed_bindings_shard_${String(index).padStart(3, "0")}.cpp`;
}

function removeObsoleteGeneratedCppShards(nativeOutDir, expectedPaths) {
  const expected = new Set(expectedPaths.map((filePath) => path.resolve(filePath)));
  for (const entry of fs.readdirSync(nativeOutDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/^godot_typed_bindings_shard_\d{3}\.cpp$/.test(entry.name)) {
      continue;
    }
    const filePath = path.resolve(nativeOutDir, entry.name);
    if (!expected.has(filePath)) fs.unlinkSync(filePath);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const nativeOnly = argv.includes("--native-only");
  let keepClassesFile = "";
  const positionalArgs = [];
  for (const arg of argv) {
    if (arg === "--native-only") continue;
    if (arg.startsWith("--keep-classes-file=")) {
      keepClassesFile = arg.slice("--keep-classes-file=".length);
      continue;
    }
    positionalArgs.push(arg);
  }
  const [apiPath, outDir, exposurePath] = positionalArgs;
  if (!apiPath || !outDir || !exposurePath) {
    usage();
    process.exit(1);
  }

  let keptClassSet = null;
  if (keepClassesFile) {
    const parsedKeep = JSON.parse(fs.readFileSync(path.resolve(keepClassesFile), "utf8"));
    const list = Array.isArray(parsedKeep) ? parsedKeep : parsedKeep.classes;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`Invalid --keep-classes-file JSON (expected non-empty array): ${keepClassesFile}`);
    }
    keptClassSet = new Set(list.map(String));
  }

  const { api, exposure, metadata } = loadGenerationInput(apiPath, exposurePath);
  assertExposure(exposure);

  const inheritsByClassName = buildInheritanceIndex(api);
  activeInheritsByClassName = inheritsByClassName;
  activeApiClassesByName = new Map(
    (api.classes || []).map((cls) => {
      const normalized = normalizeGodotClassMetadata(cls);
      return [normalized.name, normalized];
    }),
  );
  const unsortedClasses = buildExposedClasses(api, exposure);
  const fullClasses = sortClassesByInheritance(unsortedClasses, inheritsByClassName);
  const memberNamePlan = buildClassTsMemberNamePlan(fullClasses, inheritsByClassName);
  const exposedClassNames = new Set(fullClasses.map((cls) => cls.name));
  const classes = keptClassSet
    ? fullClasses.filter((cls) => keptClassSet.has(cls.name))
    : fullClasses;
  if (classes.length === 0) {
    throw new Error("--keep-classes-file matched zero exposed Godot classes.");
  }
  const singletonNames = singletonNameSet(exposure);
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const nativeMethodPlans = buildNativeMethodPlans(
    classes, singletonNames, exposedClassNames, slowPathMembers, typedPathMembers, fullClasses,
  );

  const outputRoot = path.resolve(outDir);
  const isRepoRoot = isGodotTSXRepoRoot(outputRoot);
  const tsOutDir = isRepoRoot ? path.join(outputRoot, "js-core", "generated") : outputRoot;
  const nativeOutDir = isRepoRoot ? path.join(outputRoot, "native", "godottsx_runtime", "generated") : outputRoot;
  const minigameOutDir = isRepoRoot ? path.join(outputRoot, "mini-game-host", "shared-sdk", "generated") : outputRoot;
  const reportOutDir = isRepoRoot ? path.join(outputRoot, ".generated", "godot-typed-bindings") : outputRoot;
  for (const dir of nativeOnly ? [nativeOutDir] : [tsOutDir, nativeOutDir, minigameOutDir, reportOutDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const generatedCppClassShards = partitionGeneratedCppClasses(classes);
  const generatedCppRegistrationLines = collectGeneratedCppRegistrationLines(
    classes,
    inheritsByClassName,
    singletonNames,
    nonConstructibleNames,
  );
  const generatedCppClassRegistrationShards = partitionGeneratedCppLines(
    generatedCppRegistrationLines.classLines,
    generatedCppClassShards.length,
  );
  const generatedCppMemberRegistrationShards = partitionGeneratedCppLines(
    generatedCppRegistrationLines.memberLines,
    generatedCppClassShards.length,
  );
  const generatedCpp = emitCpp(
    classes,
    exposedClassNames,
    inheritsByClassName,
    singletonNames,
    slowPathMembers,
    nonConstructibleNames,
    typedPathMembers,
    memberNamePlan,
    {
      emittedClasses: [],
      emitHelpers: false,
      emitPerClass: false,
      emitSignalThunk: false,
      emitAggregate: true,
      aggregateShardCount: generatedCppClassShards.length,
    },
  );
  const generatedCppShards = generatedCppClassShards.map(
    (shardClasses, index) => ({
      filePath: path.join(nativeOutDir, generatedCppShardFileName(index)),
      content: emitCpp(
        classes,
        exposedClassNames,
        inheritsByClassName,
        singletonNames,
        slowPathMembers,
        nonConstructibleNames,
        typedPathMembers,
        memberNamePlan,
        {
          emittedClasses: shardClasses,
          emitCompatibility: false,
          emitSignalThunk: index === 0,
          emitAggregate: false,
          emitAggregateShard: true,
          aggregateShardIndex: index,
          classRegistrationLines: generatedCppClassRegistrationShards[index],
          memberRegistrationLines: generatedCppMemberRegistrationShards[index],
        },
      ),
    }),
  );
  const generatedCppForReport = [
    generatedCpp,
    ...generatedCppShards.map(({ content }) => content),
  ].join("\n");
  const generatedV8FastCpp = emitV8FastBindingsCpp(
    classes,
    singletonNames,
    exposedClassNames,
    inheritsByClassName,
    memberNamePlan,
    slowPathMembers,
    typedPathMembers,
  );

  const outputs = {
    ...(nativeOnly ? {} : {
    [path.join(tsOutDir, "godot.typed.ids.ts")]: emitTsIds(classes, exposure),
    [path.join(tsOutDir, "godot.typed.generated.ts")]: emitTsFacade(
      classes,
      exposedClassNames,
      inheritsByClassName,
      exposure,
      memberNamePlan
    ),
    [path.join(tsOutDir, "godot.typed.generated.d.ts")]: emitTsDeclarations(
      classes,
      exposedClassNames,
      inheritsByClassName,
      exposure,
      memberNamePlan
    ),
    }),
    [path.join(nativeOutDir, "godot_native_method_plans.h")]: emitNativeMethodPlansHeader(),
    [path.join(nativeOutDir, "godot_native_method_plans.cpp")]: emitNativeMethodPlansCpp(nativeMethodPlans),
    [path.join(nativeOutDir, "godot_v8_native_method_entries.inc")]: emitV8NativeMethodEntries(nativeMethodPlans),
    [path.join(nativeOutDir, "godot-native-method-routes.manifest.json")]: emitNativeMethodPlansManifest(nativeMethodPlans),
    [path.join(nativeOutDir, "godot_typed_binding_ids.h")]: emitCppIds(fullClasses, exposure),
    [path.join(nativeOutDir, "godot_typed_bindings.h")]: emitCppHeader(
      classes,
      singletonNames,
      nonConstructibleNames,
      exposedClassNames,
      slowPathMembers,
      typedPathMembers,
    ),
    [path.join(nativeOutDir, "godot_typed_bindings.cpp")]: generatedCpp,
    ...Object.fromEntries(
      generatedCppShards.map(({ filePath, content }) => [filePath, content]),
    ),
    [path.join(nativeOutDir, "godot_v8_fast_bindings.h")]: emitV8FastBindingsHeader(),
    [path.join(nativeOutDir, "godot_v8_fast_bindings.cpp")]: generatedV8FastCpp,
    ...(nativeOnly ? {} : {
    [path.join(minigameOutDir, "godot-typed-abi.manifest.json")]: emitManifest(
      classes,
      exposure,
      exposedClassNames
    ),
    [path.join(minigameOutDir, "godot-typed-object-model.manifest.json")]: emitObjectModelManifest(
      classes,
      exposure,
      exposedClassNames
    ),
    [path.join(reportOutDir, "godot-typed-binding-report.json")]: emitReport(
      classes,
      exposure,
      metadata,
      generatedCppForReport,
      generatedV8FastCpp,
    ),
    }),
  };

  removeObsoleteGeneratedCppShards(
    nativeOutDir,
    generatedCppShards.map(({ filePath }) => filePath),
  );
  for (const [filePath, content] of Object.entries(outputs)) {
    writeFileIfChanged(filePath, content);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
}
