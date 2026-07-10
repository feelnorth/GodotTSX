#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadStructuredDictionarySchema } = require("../godot-structured-dictionary-schema/load-structured-dictionary-schema.cjs");

const repoRoot = path.resolve(__dirname, "..", "..");
const structuredDictionarySchema = loadStructuredDictionarySchema(repoRoot);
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
    "Usage: node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs <api.json> <out-dir> <exposure-or-profile.json>"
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

function cppPropertyGetSymbol(className, propertyName) {
  return `jsb_typed_get_${className}_${propertyName}`;
}

function cppPropertySetSymbol(className, propertyName) {
  return `jsb_typed_set_${className}_${propertyName}`;
}

function cppSignalConnectSymbol() {
  return "jsb_typed_signal_connect";
}

function cppConstructSymbol(className) {
  return `jsb_typed_construct_${className}`;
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

let activeInheritsByClassName = new Map();

function godotCppClassName(className) {
  return GODOT_CPP_CLASS_ALIASES.get(className)?.typeName || className;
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
  "GodotArray",
  "GodotDictionary",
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

function typedArrayCppElementType(type) {
  const elementType = typedArrayElementType(type);
  if (!elementType) return "Variant";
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

function tsType(value, exposedClassNames = new Set(), context) {
  const structuredType = structuredDictionaryContextType(context);
  if (structuredType) return structuredType;
  const type = normalizeType(value);
  if (type === "void") return "void";
  if (type === "bool") return "boolean";
  if (type === "int" || type === "float") return "number";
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
  switch (type) {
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
  }
  if (type === "Array") return "GodotArray";
  if (type === "Dictionary") return "GodotDictionary";
  if (type === "Callable") {
    return context?.kind === "method-arg" ? "CallableVariant | GodotCallableFunction" : "CallableVariant";
  }
  if (type === "RID") return "RidVariant";
  if (/^typedarray::/i.test(type)) return typedArrayType(type, exposedClassNames);
  if (exposedClassNames.has(type)) return type;
  return "GodotVariant";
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
  switch (type) {
    case "PackedByteArray":
      return "packed-byte-array";
    case "PackedInt32Array":
      return "packed-int32-array";
    case "PackedInt64Array":
      return "packed-int64-array";
    case "PackedFloat32Array":
      return "packed-float32-array";
    case "PackedFloat64Array":
      return "packed-float64-array";
    case "PackedStringArray":
      return "packed-string-array";
    case "PackedVector2Array":
      return "packed-vector2-array";
    case "PackedVector3Array":
      return "packed-vector3-array";
    case "PackedVector4Array":
      return "packed-vector4-array";
    case "PackedColorArray":
      return "packed-color-array";
  }
  if (type === "Callable") return "callable";
  if (type === "RID") return "rid";
  if (/^typedarray::/i.test(type)) return "array";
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

function tsDefaultValue(arg) {
  const rawDefaultValue = arg.default_value ?? arg.defaultValue;
  if (rawDefaultValue === undefined || rawDefaultValue === null) {
    return undefined;
  }
  const value = String(rawDefaultValue);
  if (value === "\"\"" || value === "String()" || value === "StringName()") {
    return "\"\"";
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    return value;
  }
  if (value === "true" || value === "false") {
    return value;
  }
  return undefined;
}

function tsArgumentList(method, exposedClassNames, declaration = false, className = "") {
  return getArguments(method)
    .map((arg, index) => {
      const name = arg.name ? camel(arg.name) : `arg${index}`;
      const type = tsType(arg.type, exposedClassNames, {
        kind: "method-arg",
        className,
        memberName: method.name,
        argName: arg.name || `arg${index}`,
      });
      const defaultValue = tsDefaultValue(arg);
      if (declaration) {
        return defaultValue === undefined ? `${name}: ${type}` : `${name}?: ${type}`;
      }
      return defaultValue === undefined ? `${name}: ${type}` : `${name}: ${type} = ${defaultValue}`;
    })
    .join(", ");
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

function isConstructibleClass(cls, singletonNames, nonConstructibleNames = new Set()) {
  return (
    cls.isInstantiable !== false &&
    cls.isAbstract !== true &&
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

function isFullApiProfilePath(filePath) {
  return path.basename(filePath).toLowerCase() === "full-api.profile.json";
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

function buildFullRegistryExposure(registry, profile, fastPathReport) {
  if (registry.schemaVersion !== 1 || registry.failClosed !== true) {
    throw new Error("Full API registry must use schemaVersion=1 and failClosed=true.");
  }
  if (profile.schemaVersion !== 1 || profile.failClosed !== true) {
    throw new Error("Full API profile must use schemaVersion=1 and failClosed=true.");
  }

  const legacyIds = (profile.fastPathProfile && profile.fastPathProfile.legacyTypedMemberIds) || {};
  const classIds = { ...(legacyIds.classIds || {}) };
  const methodIds = { ...(legacyIds.methodIds || {}) };
  const propertyIds = { ...(legacyIds.propertyIds || {}) };
  const signalIds = { ...(legacyIds.signalIds || {}) };
  const nextClassId = makeIdAllocator(classIds, 100000);
  const nextMethodId = makeIdAllocator(methodIds, 200000);
  const nextPropertyId = makeIdAllocator(propertyIds, 300000);
  const nextSignalId = makeIdAllocator(signalIds, 400000);
  const classes = {};
  const registryClassesByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
  const registryInheritsByName = new Map((registry.classes || []).map((cls) => [cls.name, cls.inherits || null]));
  const nonConstructibleClasses = new Set(
    Array.isArray(profile.nonConstructibleClasses) ? profile.nonConstructibleClasses : []
  );

  for (const cls of registry.classes || []) {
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

  function addLegacyMember(key, bucketName) {
    const separator = key.indexOf(".");
    if (separator <= 0) {
      return;
    }
    const className = key.slice(0, separator);
    const memberName = key.slice(separator + 1);
    if (!hasRegistryMemberInClassChain(className, bucketName, memberName)) {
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

  for (const key of Object.keys(legacyIds.methodIds || {})) {
    addLegacyMember(key, "methods");
  }
  for (const key of Object.keys(legacyIds.propertyIds || {})) {
    addLegacyMember(key, "properties");
  }
  for (const key of Object.keys(legacyIds.signalIds || {})) {
    addLegacyMember(key, "signals");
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

function loadGenerationInput(apiPath, profileOrExposurePath) {
  const configPath = resolveRepoPath(profileOrExposurePath);
  const fullRegistryPath = path.join(repoRoot, ".generated", "godot-full-api-registry", "godot-full-api-registry.json");
  const fastPathReportPath = path.join(repoRoot, ".generated", "godot-typed-fast-path", "godot-typed-fast-path-report.json");

  if (isFullApiProfilePath(configPath)) {
    if (!fs.existsSync(fullRegistryPath)) {
      throw new Error(`Full API registry must be generated before typed bindings: ${fullRegistryPath}`);
    }
    if (!fs.existsSync(fastPathReportPath)) {
      throw new Error(`Typed fast path report must be generated before typed bindings: ${fastPathReportPath}`);
    }
    const registry = readJsonFile(fullRegistryPath, "full api registry");
    const profile = readJsonFile(configPath, "full api profile");
    const fastPathReport = readJsonFile(fastPathReportPath, "typed fast path report");
    return {
      api: { classes: registry.classes || [] },
      exposure: buildFullRegistryExposure(registry, profile, fastPathReport),
      metadata: {
        generatedFromFullApiRegistry: true,
        apiAvailabilitySource: "Full API Registry",
        fastPathSource: path.basename(configPath),
      },
    };
  }

  return {
    api: readJsonFile(resolveRepoPath(apiPath), "api"),
    exposure: readJsonFile(configPath, "exposure"),
    metadata: {
      generatedFromFullApiRegistry: false,
      apiAvailabilitySource: "Legacy Exposure",
      fastPathSource: path.basename(configPath),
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

function collectInheritedTsMemberNames(className, classesByName, inheritsByClassName) {
  const inherited = new Set();
  const visited = new Set();
  let current = inheritsByClassName.get(className) || null;
  while (current && !visited.has(current)) {
    visited.add(current);
    const cls = classesByName.get(current);
    if (cls) {
      for (const method of cls.methods || []) {
        inherited.add(camel(method.name));
      }
      for (const property of cls.properties || []) {
        inherited.add(tsPublicPropertyName(property.name));
        inherited.add(`get${pascal(property.name)}`);
        inherited.add(`set${pascal(property.name)}`);
      }
      if ((cls.signals || []).length > 0) {
        inherited.add("connectTypedSignal");
      }
      for (const signal of cls.signals || []) {
        inherited.add(`connect${pascal(signal.name)}`);
      }
    }
    current = inheritsByClassName.get(current) || null;
  }
  return inherited;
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
      return signal;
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
    const apiClass = apiClasses.get(className);
    if (!apiClass) {
      throw new Error(`Exposed class '${className}' was not found in API dump.`);
    }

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
        const signal = findSignalInClassChain(apiClasses, inheritsByClassName, className, signalName);
        if (!signal) {
          throw new Error(`Exposed signal '${className}.${signalName}' was not found in API dump.`);
        }
        const signalId = (exposure.signalIds || {})[`${className}.${signalName}`];
        if (signalId === undefined) {
          throw new Error(`Missing signal id for '${className}.${signalName}'.`);
        }
        return { ...signal, signalId };
      }),
    };
  });
}

function emitTsIds(classes, exposure) {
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
    `JsBradgeTypedCallResult ${cppMethodSymbol(cls.name, method.name)}(`,
    "    JsBradgeTypedHandleStore &store,",
    "    uint64_t object_handle,",
    "    const JsBradgeTypedValue *args,",
    "    int arg_count)",
  ].join("\n");
}

function emitPropertyThunkSignature(cls, property, operation) {
  const symbol = operation === "get"
    ? cppPropertyGetSymbol(cls.name, property.name)
    : cppPropertySetSymbol(cls.name, property.name);
  return [
    `JsBradgeTypedCallResult ${symbol}(`,
    "    JsBradgeTypedHandleStore &store,",
    "    uint64_t object_handle,",
    "    const JsBradgeTypedValue *args,",
    "    int arg_count)",
  ].join("\n");
}

function emitSignalThunkSignature() {
  return [
    `JsBradgeTypedCallResult ${cppSignalConnectSymbol()}(`,
    "    JsBradgeTypedHandleStore &store,",
    "    uint64_t object_handle,",
    "    uint32_t signal_id,",
    "    const JsBradgeTypedValue *args,",
    "    int arg_count)",
  ].join("\n");
}

function emitConstructThunkSignature(cls) {
  return `JsBradgeTypedCallResult ${cppConstructSymbol(cls.name)}(JsBradgeTypedHandleStore &store)`;
}

function emitCppHeader(classes, singletonNames, nonConstructibleNames) {
  const lines = [
    "#pragma once",
    "",
    '#include "godot_typed_binding_ids.h"',
    '#include "../core/jsbradge_typed_binding_registry.h"',
    "",
    "namespace godot {",
    "",
    "struct JsBradgeGeneratedTypedClassInfo {",
    "  const char *name = nullptr;",
    "  uint32_t class_id = 0;",
    "  bool constructible = false;",
    "};",
    "",
    "struct JsBradgeGeneratedTypedMethodInfo {",
    "  const char *js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t method_id = 0;",
    "  int argument_count = 0;",
    "};",
    "",
    "struct JsBradgeGeneratedTypedPropertyInfo {",
    "  const char *js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t property_id = 0;",
    "};",
    "",
    "struct JsBradgeGeneratedTypedSignalInfo {",
    "  const char *js_name = nullptr;",
    "  const char *godot_name = nullptr;",
    "  uint32_t declaring_class_id = 0;",
    "  uint32_t signal_id = 0;",
    "  int argument_count = 0;",
    "};",
    "",
    "typedef void (*JsBradgeGeneratedTypedClassVisitor)(const JsBradgeGeneratedTypedClassInfo &info, void *user_data);",
    "typedef void (*JsBradgeGeneratedTypedMethodVisitor)(const JsBradgeGeneratedTypedMethodInfo &info, void *user_data);",
    "typedef void (*JsBradgeGeneratedTypedPropertyVisitor)(const JsBradgeGeneratedTypedPropertyInfo &info, void *user_data);",
    "typedef void (*JsBradgeGeneratedTypedSignalVisitor)(const JsBradgeGeneratedTypedSignalInfo &info, void *user_data);",
    "",
    "void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry);",
    "void visit_generated_godot_typed_classes(JsBradgeGeneratedTypedClassVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_methods(JsBradgeGeneratedTypedMethodVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_properties(JsBradgeGeneratedTypedPropertyVisitor visitor, void *user_data);",
    "void visit_generated_godot_typed_signals(JsBradgeGeneratedTypedSignalVisitor visitor, void *user_data);",
    "",
  ];

  for (const cls of classes) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      lines.push(`${emitConstructThunkSignature(cls)};`);
      lines.push("");
    }
    for (const method of cls.methods) {
      lines.push(`${emitThunkSignature(cls, method)};`);
      lines.push("");
    }
    for (const property of cls.properties) {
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
  }

  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

const NATIVE_DIRECT_METHOD_ALLOWLIST = new Set([
  "WeakRef.get_ref",
  "Object.get_instance_id",
  "Object.has_signal",
  "Node.get_node",
  "Node.add_child",
  "Node.remove_child",
  "Node.queue_free",
  "RigidBody3D.apply_central_impulse",
  "PackedScene.instantiate",
  "ResourceLoader.load",
  "ResourceLoader.exists",
]);

const NATIVE_DIRECT_PROPERTY_ALLOWLIST = new Set([
  "Node.name",
  "Node3D.position",
  "RigidBody3D.mass",
  "RigidBody3D.freeze",
  "RigidBody3D.linear_velocity",
  "Resource.resource_path",
]);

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

function isSupportedManualNativeDirectArgumentType(type, exposedClassNames) {
  return isSupportedNativeDirectArgumentType(type) || (exposedClassNames.has(type) && !isUnsafeNativeDirectType(type));
}

function isSupportedManualNativeDirectReturnType(type, exposedClassNames) {
  return isSupportedNativeDirectReturnType(type) || (exposedClassNames.has(type) && !isUnsafeNativeDirectType(type));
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
  const getter = findClassMethod(cls, propertyGetterName(property));
  const setter = findClassMethod(cls, propertySetterName(property));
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
  const getter = findClassMethod(cls, propertyGetterName(property));
  const setter = findClassMethod(cls, propertySetterName(property));
  const setterArgs = getArguments(setter);
  return (
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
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
  const getter = findClassMethod(cls, propertyGetterName(property));
  const setter = findClassMethod(cls, propertySetterName(property));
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
  const getter = findClassMethod(cls, propertyGetterName(property));
  const setter = findClassMethod(cls, propertySetterName(property));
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
  const getter = findClassMethod(cls, propertyGetterName(property));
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

function effectivePropertyTypedType(cls, property) {
  const propertyType = normalizeType(property.type);
  const getter = findClassMethod(cls, propertyGetterName(property));
  const setter = findClassMethod(cls, propertySetterName(property));
  const getterReturnType = getter ? getReturnType(getter) : propertyType;
  const setterValueType = setter && getArguments(setter).length === 1
    ? normalizeType(getArguments(setter)[0].type)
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
  if (
    hasNativeDirectReadonlyPropertyAccessorProof(cls, property) ||
    hasNativeDirectCompatiblePropertyAccessorProof(cls, property) ||
    hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property)
  ) {
    const getter = findClassMethod(cls, propertyGetterName(property));
    return getReturnType(getter);
  }
  return effectivePropertyTypedType(cls, property);
}

function isNativeDirectMethod(cls, method, exposedClassNames) {
  const key = memberKey(cls, method);
  if (key === "WeakRef.get_ref") {
    return !method.isVararg && !method.is_vararg && getArguments(method).length === 0;
  }
  if (NATIVE_DIRECT_METHOD_ALLOWLIST.has(key)) {
    return (
      !method.isVararg &&
      !method.is_vararg &&
      getArguments(method).every((arg) => isSupportedManualNativeDirectArgumentType(normalizeType(arg.type), exposedClassNames)) &&
      isSupportedManualNativeDirectReturnType(getReturnType(method), exposedClassNames)
    );
  }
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
    NATIVE_DIRECT_PROPERTY_ALLOWLIST.has(memberKey(cls, property)) ||
    hasNativeDirectPropertyAccessorProof(cls, property) ||
    hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property) ||
    hasNativeDirectCompatiblePropertyAccessorProof(cls, property) ||
    hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property) ||
    hasNativeDirectReadonlyPropertyAccessorProof(cls, property)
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

function emitDecodeArgument(arg, index, exposedClassNames) {
  const type = normalizeType(arg.type);
  const name = cppLocalName(arg.name ? camel(arg.name) : `arg${index}`, index);
  const cppType = cppArgType(type);

  if (isBitfieldType(type)) {
    const rawName = `${name}_raw`;
    const lines = [];
    lines.push(`  int64_t ${rawName};`);
    lines.push(`  if (!decode_int(args[${index}], ${rawName})) {`);
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${cppType} ${name}(${rawName});`);
    return { name, lines };
  }

  const lines = [`  ${cppVariableDeclaration(cppType, name)}`];

  if (hasTypedArrayContainerType(type)) {
    const variantName = `${name}_variant`;
    lines.push(`  Variant ${variantName} = JsBradgeTypedValueCodec::to_variant(args[${index}]);`);
    lines.push(`  if (${variantName}.get_type() != Variant::ARRAY) {`);
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = ${cppType}(Array(${variantName}));`);
    return { name, lines };
  }

  if (isEnumType(type)) {
    const rawName = `${name}_raw`;
    lines.push(`  int64_t ${rawName};`);
    lines.push(`  if (!decode_int(args[${index}], ${rawName})) {`);
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push(`  ${name} = static_cast<${cppType}>(${rawName});`);
    return { name, lines };
  }

  if (packedArrayTypes.has(type)) {
    lines.push(`  if (!decode_${packedArrayCodecSuffix(type)}(args[${index}], ${name})) {`);
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    return { name, lines };
  }

  if (type === "Callable") {
    const variantName = `${name}_variant`;
    lines.push(`  Variant ${variantName} = JsBradgeTypedValueCodec::to_variant(args[${index}]);`);
    lines.push(`  if (${variantName}.get_type() != Variant::CALLABLE) {`);
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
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
        lines.push(`  if (!decode_object_pointer<${godotCppClassName(type)}>(store, args[${index}], ${name})) {`);
        lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
        lines.push("  }");
        lines.push(`  Ref<${godotCppClassName(type)}> ${refName}(${name});`);
        return { name: refName, lines };
      }
      lines.push(`  if (!decode_object_pointer<${godotCppClassName(type)}>(store, args[${index}], ${name})) {`);
      break;
  }

  lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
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
    return ["  return JsBradgeTypedCallResult();"];
  }

  const lines = [
    "  JsBradgeTypedReturnValue typed_return;",
  ];

  if (hasTypedArrayContainerType(returnType)) {
    lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;");
    lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
    lines.push("  JsBradgeTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  if (isIntegerLikeGodotFlagType(returnType)) {
    lines.push("  typed_return.kind = JsBradgeTypedReturnKind::INT;");
    lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_int(static_cast<int64_t>(${expression}));`);
    lines.push("  JsBradgeTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  if (packedArrayTypes.has(returnType)) {
    lines.push(`  typed_return.kind = JsBradgeTypedReturnKind::${packedArrayReturnKind(returnType)};`);
    lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_${packedArrayCodecSuffix(returnType)}(${expression});`);
    lines.push("  JsBradgeTypedCallResult result;");
    lines.push("  result.value = typed_return;");
    lines.push("  return result;");
    return lines;
  }

  switch (returnType) {
    case "bool":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::BOOL;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(${expression});`);
      break;
    case "int":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::INT;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_int(${expression});`);
      break;
    case "float":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_float(${expression});`);
      break;
    case "String":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::STRING;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_string(${expression});`);
      break;
    case "StringName":
    case "NodePath":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::STRING;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_string(String(${expression}));`);
      break;
    case "Vector2":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2(${expression});`);
      break;
    case "Vector2i":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2I;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2i(${expression});`);
      break;
    case "Vector3":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(${expression});`);
      break;
    case "Vector3i":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3I;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3i(${expression});`);
      break;
    case "Vector4":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR4;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector4(${expression});`);
      break;
    case "Vector4i":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VECTOR4I;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_vector4i(${expression});`);
      break;
    case "Quaternion":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::QUATERNION;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_quaternion(${expression});`);
      break;
    case "Plane":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::PLANE;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_plane(${expression});`);
      break;
    case "Basis":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::BASIS;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_basis(${expression});`);
      break;
    case "Transform2D":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::TRANSFORM2D;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_transform2d(${expression});`);
      break;
    case "Transform3D":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::TRANSFORM3D;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_transform3d(${expression});`);
      break;
    case "Rect2":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::RECT2;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_rect2(${expression});`);
      break;
    case "Rect2i":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::RECT2I;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_rect2i(${expression});`);
      break;
    case "AABB":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::AABB;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_aabb(${expression});`);
      break;
    case "Color":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::COLOR;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_color(${expression});`);
      break;
    case "Projection":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::PROJECTION;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_projection(${expression});`);
      break;
    case "RID":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::RID;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_rid(${expression});`);
      break;
    case "Callable":
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;");
      lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
      break;
    default:
      if (exposedClassNames.has(returnType)) {
        const cppClassName = godotCppClassName(returnType);
        lines.push("  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;");
        if (isRefCountedClass(returnType)) {
          lines.push(
            `  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_${cppSymbol(returnType)}, ${expression}.is_valid() ? store.bind_ref_counted_object(${expression}, JSB_CLASS_${cppSymbol(returnType)}) : 0);`
          );
        } else {
          lines.push(`  ${cppClassName} *typed_ret = Object::cast_to<${cppClassName}>(${expression});`);
          lines.push(
            `  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_${cppSymbol(returnType)}, typed_ret == nullptr ? 0 : store.bind_object(typed_ret, JSB_CLASS_${cppSymbol(returnType)}, false));`
          );
        }
      } else {
        lines.push("  typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;");
        lines.push(`  typed_return.variant_slow_path = Variant(${expression});`);
      }
      break;
  }

  lines.push("  JsBradgeTypedCallResult result;");
  lines.push("  result.value = typed_return;");
  lines.push("  return result;");
  return lines;
}

function directMethodCallLines(cls, method, returnType, decodedArgs, exposedClassNames) {
  const key = `${cls.name}.${method.name}`;
  switch (key) {
    case "WeakRef.get_ref":
      return [
        "  Variant ret = target->get_ref();",
        "  Object *typed_ret = ret;",
        "  JsBradgeTypedReturnValue typed_return;",
        "  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;",
        "  typed_return.typed = JsBradgeTypedValueCodec::encode_object(jsbradge_typed_class_id_for_object(typed_ret), typed_ret == nullptr ? 0 : store.bind_object(typed_ret, jsbradge_typed_class_id_for_object(typed_ret), false));",
        "  JsBradgeTypedCallResult result;",
        "  result.value = typed_return;",
        "  return result;",
      ];
    case "Object.get_instance_id":
      return [
        "  const int64_t ret = static_cast<int64_t>(target->get_instance_id());",
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "Object.has_signal":
      return [
        `  const bool ret = target->has_signal(${decodedArgs[0]});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "Node.get_node":
      return [
        `  Node *ret = target->get_node_or_null(${decodedArgs[0]});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "Node.add_child":
      return [
        `  target->add_child(${decodedArgs.join(", ")});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "Node.remove_child":
      return [
        `  target->remove_child(${decodedArgs[0]});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "Node.queue_free":
      return [
        "  target->queue_free();",
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "RigidBody3D.apply_central_impulse":
      return [
        `  target->apply_central_impulse(${decodedArgs[0]});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "PackedScene.instantiate":
      return [
        `  auto *ret = target->instantiate(${decodedArgs.join(", ")});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    case "ResourceLoader.load":
      return [
        `  Ref<Resource> ret_ref = target->load(${decodedArgs.join(", ")});`,
        "  JsBradgeTypedReturnValue typed_return;",
        "  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;",
        "  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_RESOURCE, ret_ref.is_valid() ? store.bind_ref_counted_object(ret_ref, JSB_CLASS_RESOURCE) : 0);",
        "  JsBradgeTypedCallResult result;",
        "  result.value = typed_return;",
        "  return result;",
      ];
    case "ResourceLoader.exists":
      return [
        `  const bool ret = target->exists(${decodedArgs[0]}, ${decodedArgs[1]});`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
    default:
      if (returnType === "void") {
        return [
          `  target->${method.name}(${decodedArgs.join(", ")});`,
          ...emitReturnResult(returnType, exposedClassNames),
        ];
      }
      if (exposedClassNames.has(returnType)) {
        const retName = isRefCountedClass(returnType) ? "ret_ref" : "ret";
        return [
          `  ${cppInitializedDeclaration(cppReturnType(returnType), retName, `target->${method.name}(${decodedArgs.join(", ")})`)}`,
          ...emitReturnResult(returnType, exposedClassNames, retName),
        ];
      }
      return [
        `  ${cppInitializedDeclaration(cppReturnType(returnType), "ret", `target->${method.name}(${decodedArgs.join(", ")})`)}`,
        ...emitReturnResult(returnType, exposedClassNames),
      ];
  }
}

function directPropertyGetLines(cls, property, propertyType, exposedClassNames) {
  const key = `${cls.name}.${property.name}`;
  switch (key) {
    case "Node.name":
      return [
        "  String ret = String(target->get_name());",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    case "Node3D.position":
      return [
        "  Vector3 ret = target->get_position();",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    case "RigidBody3D.mass":
      return [
        "  const double ret = static_cast<double>(target->get_mass());",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    case "RigidBody3D.freeze":
      return [
        "  const bool ret = target->is_freeze_enabled();",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    case "RigidBody3D.linear_velocity":
      return [
        "  Vector3 ret = target->get_linear_velocity();",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    case "Resource.resource_path":
      return [
        "  String ret = target->get_path();",
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
    default:
      return [
        `  ${cppInitializedDeclaration(cppReturnType(propertyType), "ret", `target->${propertyGetterName(property)}()`)}`,
        ...emitReturnResult(propertyType, exposedClassNames),
      ];
  }
}

function directPropertySetLines(cls, property, decodedValueName, exposedClassNames) {
  const key = `${cls.name}.${property.name}`;
  void exposedClassNames;
  switch (key) {
    case "Node.name":
      return [
        `  target->set_name(StringName(${decodedValueName}));`,
        "  return JsBradgeTypedCallResult();",
      ];
    case "Node3D.position":
      return [
        `  target->set_position(${decodedValueName});`,
        "  return JsBradgeTypedCallResult();",
      ];
    case "RigidBody3D.mass":
      return [
        `  target->set_mass(static_cast<float>(${decodedValueName}));`,
        "  return JsBradgeTypedCallResult();",
      ];
    case "RigidBody3D.freeze":
      return [
        `  target->set_freeze_enabled(${decodedValueName});`,
        "  return JsBradgeTypedCallResult();",
      ];
    case "RigidBody3D.linear_velocity":
      return [
        `  target->set_linear_velocity(${decodedValueName});`,
        "  return JsBradgeTypedCallResult();",
      ];
    case "Resource.resource_path":
      return [
        `  target->set_path(${decodedValueName});`,
        "  return JsBradgeTypedCallResult();",
      ];
    default:
      return [
        `  target->${propertySetterName(property)}(${decodedValueName});`,
        "  return JsBradgeTypedCallResult();",
      ];
  }
}

function collectCppIncludes(classes, exposedClassNames) {
  const includes = new Set([
    "#include <godot_cpp/core/memory.hpp>",
    "#include <godot_cpp/variant/aabb.hpp>",
    "#include <godot_cpp/variant/array.hpp>",
    "#include <godot_cpp/variant/basis.hpp>",
    "#include <godot_cpp/variant/callable.hpp>",
    "#include <godot_cpp/variant/color.hpp>",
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
    "#include <godot_cpp/variant/variant.hpp>",
    "#include <godot_cpp/variant/vector2.hpp>",
    "#include <godot_cpp/variant/vector2i.hpp>",
    "#include <godot_cpp/variant/vector3.hpp>",
    "#include <godot_cpp/variant/vector3i.hpp>",
    "#include <godot_cpp/variant/vector4.hpp>",
    "#include <godot_cpp/variant/vector4i.hpp>",
  ]);

  for (const cls of classes) {
    includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(cls.name)}.hpp>`);
    for (const method of cls.methods) {
      const returnType = getReturnType(method);
      if (exposedClassNames.has(returnType)) {
        includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(returnType)}.hpp>`);
      }
      for (const arg of getArguments(method)) {
        const argType = normalizeType(arg.type);
        if (exposedClassNames.has(argType)) {
          includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(argType)}.hpp>`);
        }
      }
    }
    for (const property of cls.properties) {
      const propertyType = normalizeType(property.type);
      if (exposedClassNames.has(propertyType)) {
        includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(propertyType)}.hpp>`);
      }
    }
    for (const signal of cls.signals) {
      for (const arg of getArguments(signal)) {
        const argType = normalizeType(arg.type);
        if (exposedClassNames.has(argType)) {
          includes.add(`#include <godot_cpp/classes/${godotCppHeaderName(argType)}.hpp>`);
        }
      }
    }
  }

  return Array.from(includes).sort();
}

function emitCpp(classes, exposedClassNames, inheritsByClassName, singletonNames, slowPathMembers, nonConstructibleNames, typedPathMembers = null) {
  const lines = [
    '#include "godot_typed_bindings.h"',
    "",
    '#include "../core/jsbradge_typed_return.h"',
    '#include "../core/jsbradge_typed_value_codec.h"',
    '#include "../core/jsbradge_typed_class_id.h"',
    "",
    ...collectCppIncludes(classes, exposedClassNames),
    "",
    "namespace godot {",
    "",
    "static JsBradgeTypedCallResult make_typed_error(JsBradgeTypedError error) {",
    "  JsBradgeTypedCallResult result;",
    "  result.error = error;",
    "  result.message = JsBradgeTypedHandleStore::error_message(error);",
    "  return result;",
    "}",
    "",
    "static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_bool(value, out_value);",
    "}",
    "",
    "static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_int(value, out_value);",
    "}",
    "",
    "static bool decode_float(const JsBradgeTypedValue &value, double &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_float(value, out_value);",
    "}",
    "",
    "static bool decode_string(const JsBradgeTypedValue &value, String &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_string(value, out_value);",
    "}",
    "",
    "static bool decode_string_name(const JsBradgeTypedValue &value, StringName &out_value) {",
    "  String text;",
    "  if (!decode_string(value, text)) {",
    "    return false;",
    "  }",
    "  out_value = StringName(text);",
    "  return true;",
    "}",
    "",
    "static bool decode_node_path(const JsBradgeTypedValue &value, NodePath &out_value) {",
    "  String text;",
    "  if (!decode_string(value, text)) {",
    "    return false;",
    "  }",
    "  out_value = NodePath(text);",
    "  return true;",
    "}",
    "",
    "static bool decode_vector2(const JsBradgeTypedValue &value, Vector2 &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector2(value, out_value);",
    "}",
    "",
    "static bool decode_vector2i(const JsBradgeTypedValue &value, Vector2i &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector2i(value, out_value);",
    "}",
    "",
    "static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector3(value, out_value);",
    "}",
    "",
    "static bool decode_vector3i(const JsBradgeTypedValue &value, Vector3i &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector3i(value, out_value);",
    "}",
    "",
    "static bool decode_vector4(const JsBradgeTypedValue &value, Vector4 &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector4(value, out_value);",
    "}",
    "",
    "static bool decode_vector4i(const JsBradgeTypedValue &value, Vector4i &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_vector4i(value, out_value);",
    "}",
    "",
    "static bool decode_quaternion(const JsBradgeTypedValue &value, Quaternion &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_quaternion(value, out_value);",
    "}",
    "",
    "static bool decode_plane(const JsBradgeTypedValue &value, Plane &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_plane(value, out_value);",
    "}",
    "",
    "static bool decode_basis(const JsBradgeTypedValue &value, Basis &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_basis(value, out_value);",
    "}",
    "",
    "static bool decode_transform2d(const JsBradgeTypedValue &value, Transform2D &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_transform2d(value, out_value);",
    "}",
    "",
    "static bool decode_transform3d(const JsBradgeTypedValue &value, Transform3D &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_transform3d(value, out_value);",
    "}",
    "",
    "static bool decode_rect2(const JsBradgeTypedValue &value, Rect2 &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_rect2(value, out_value);",
    "}",
    "",
    "static bool decode_rect2i(const JsBradgeTypedValue &value, Rect2i &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_rect2i(value, out_value);",
    "}",
    "",
    "static bool decode_aabb(const JsBradgeTypedValue &value, AABB &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_aabb(value, out_value);",
    "}",
    "",
    "static bool decode_color(const JsBradgeTypedValue &value, Color &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_color(value, out_value);",
    "}",
    "",
    "static bool decode_projection(const JsBradgeTypedValue &value, Projection &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_projection(value, out_value);",
    "}",
    "",
    "static bool decode_rid(const JsBradgeTypedValue &value, RID &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_rid(value, out_value);",
    "}",
    "",
    "static bool decode_packed_byte_array(const JsBradgeTypedValue &value, PackedByteArray &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_byte_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_int32_array(const JsBradgeTypedValue &value, PackedInt32Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_int32_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_int64_array(const JsBradgeTypedValue &value, PackedInt64Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_int64_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_float32_array(const JsBradgeTypedValue &value, PackedFloat32Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_float32_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_float64_array(const JsBradgeTypedValue &value, PackedFloat64Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_float64_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_string_array(const JsBradgeTypedValue &value, PackedStringArray &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_string_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector2_array(const JsBradgeTypedValue &value, PackedVector2Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_vector2_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector3_array(const JsBradgeTypedValue &value, PackedVector3Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_vector3_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_vector4_array(const JsBradgeTypedValue &value, PackedVector4Array &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_vector4_array(value, out_value);",
    "}",
    "",
    "static bool decode_packed_color_array(const JsBradgeTypedValue &value, PackedColorArray &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_color_array(value, out_value);",
    "}",
    "",
    "static JsBradgeTypedReturnKind typed_return_kind_from_value(const JsBradgeTypedValue &value) {",
    "  switch (value.kind) {",
    "    case JsBradgeTypedValueKind::BOOL:",
    "      return JsBradgeTypedReturnKind::BOOL;",
    "    case JsBradgeTypedValueKind::INT:",
    "      return JsBradgeTypedReturnKind::INT;",
    "    case JsBradgeTypedValueKind::FLOAT:",
    "      return JsBradgeTypedReturnKind::FLOAT;",
    "    case JsBradgeTypedValueKind::STRING:",
    "      return JsBradgeTypedReturnKind::STRING;",
    "    case JsBradgeTypedValueKind::VECTOR2:",
    "      return JsBradgeTypedReturnKind::VECTOR2;",
    "    case JsBradgeTypedValueKind::VECTOR2I:",
    "      return JsBradgeTypedReturnKind::VECTOR2I;",
    "    case JsBradgeTypedValueKind::VECTOR3:",
    "      return JsBradgeTypedReturnKind::VECTOR3;",
    "    case JsBradgeTypedValueKind::VECTOR3I:",
    "      return JsBradgeTypedReturnKind::VECTOR3I;",
    "    case JsBradgeTypedValueKind::VECTOR4:",
    "      return JsBradgeTypedReturnKind::VECTOR4;",
    "    case JsBradgeTypedValueKind::VECTOR4I:",
    "      return JsBradgeTypedReturnKind::VECTOR4I;",
    "    case JsBradgeTypedValueKind::QUATERNION:",
    "      return JsBradgeTypedReturnKind::QUATERNION;",
    "    case JsBradgeTypedValueKind::PLANE:",
    "      return JsBradgeTypedReturnKind::PLANE;",
    "    case JsBradgeTypedValueKind::BASIS:",
    "      return JsBradgeTypedReturnKind::BASIS;",
    "    case JsBradgeTypedValueKind::TRANSFORM2D:",
    "      return JsBradgeTypedReturnKind::TRANSFORM2D;",
    "    case JsBradgeTypedValueKind::TRANSFORM3D:",
    "      return JsBradgeTypedReturnKind::TRANSFORM3D;",
    "    case JsBradgeTypedValueKind::RECT2:",
    "      return JsBradgeTypedReturnKind::RECT2;",
    "    case JsBradgeTypedValueKind::RECT2I:",
    "      return JsBradgeTypedReturnKind::RECT2I;",
    "    case JsBradgeTypedValueKind::AABB:",
    "      return JsBradgeTypedReturnKind::AABB;",
    "    case JsBradgeTypedValueKind::COLOR:",
    "      return JsBradgeTypedReturnKind::COLOR;",
    "    case JsBradgeTypedValueKind::PROJECTION:",
    "      return JsBradgeTypedReturnKind::PROJECTION;",
    "    case JsBradgeTypedValueKind::RID:",
    "      return JsBradgeTypedReturnKind::RID;",
    "    case JsBradgeTypedValueKind::PACKED_BYTE_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_INT32_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_INT32_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_INT64_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_INT64_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_FLOAT32_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_FLOAT64_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_STRING_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_STRING_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_VECTOR2_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_VECTOR3_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_VECTOR4_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY;",
    "    case JsBradgeTypedValueKind::PACKED_COLOR_ARRAY:",
    "      return JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY;",
    "    case JsBradgeTypedValueKind::OBJECT:",
    "      return JsBradgeTypedReturnKind::OBJECT_HANDLE;",
    "    case JsBradgeTypedValueKind::NIL:",
    "    default:",
    "      return JsBradgeTypedReturnKind::NIL;",
    "  }",
    "}",
    "",
    "static JsBradgeTypedCallResult make_variant_slow_path_result(const Variant &value) {",
    "  JsBradgeTypedReturnValue typed_return;",
    "  if (JsBradgeTypedValueCodec::from_variant(value, typed_return.typed)) {",
    "    typed_return.kind = typed_return_kind_from_value(typed_return.typed);",
    "  } else {",
    "    typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;",
    "    typed_return.variant_slow_path = value;",
    "  }",
    "  JsBradgeTypedCallResult result;",
    "  result.value = typed_return;",
    "  return result;",
    "}",
    "",
    "static Array make_variant_argument_array(const JsBradgeTypedValue *args, int arg_count) {",
    "  Array variant_args;",
    "  for (int index = 0; index < arg_count; index += 1) {",
    "    variant_args.push_back(JsBradgeTypedValueCodec::to_variant(args[index]));",
    "  }",
    "  return variant_args;",
    "}",
    "",
    "template <typename T>",
    "static bool decode_object_pointer(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue &value, T *&out_value) {",
    "  if (value.kind != JsBradgeTypedValueKind::OBJECT || value.object_handle == 0) {",
    "    return false;",
    "  }",
    "  JsBradgeTypedObjectHandle *handle = store.resolve(value.object_handle, 0);",
    "  if (handle == nullptr) {",
    "    return false;",
    "  }",
    "  out_value = Object::cast_to<T>(handle->native_ptr);",
    "  return out_value != nullptr;",
    "}",
    "",
  ];

  for (const cls of classes) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      lines.push(`${emitConstructThunkSignature(cls)} {`);
      lines.push(`  ${cls.name} *object = memnew(${cls.name});`);
      lines.push(`  const uint64_t handle = store.bind_object(object, JSB_CLASS_${cppSymbol(cls.name)}, true);`);
      lines.push("  JsBradgeTypedReturnValue typed_return;");
      lines.push("  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;");
      lines.push(`  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_${cppSymbol(cls.name)}, handle);`);
      lines.push("  JsBradgeTypedCallResult result;");
      lines.push("  result.value = typed_return;");
      lines.push("  return result;");
      lines.push("}");
      lines.push("");
    }
    for (const method of cls.methods) {
      const singleton = isSingletonClass(cls, singletonNames);
      const args = getArguments(method);
      const returnType = getReturnType(method);
      const path = methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers);

      lines.push(`${emitThunkSignature(cls, method)} {`);
      lines.push(`  // Typed ABI method id: ${method.methodId}`);

      lines.push(`  if (arg_count != ${args.length}${args.length > 0 ? " || args == nullptr" : ""}) {`);
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");

      if (singleton) {
        const cppClassName = godotCppClassName(cls.name);
        lines.push("  (void)object_handle;");
        lines.push(`  ${cppClassName} *target = ${cppClassName}::get_singleton();`);
        lines.push("  if (target == nullptr) {");
        lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
      } else {
        const cppClassName = godotCppClassName(cls.name);
        lines.push("  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);");
        lines.push("  if (handle == nullptr) {");
        lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
        lines.push("  }");
        lines.push(`  ${cppClassName} *target = Object::cast_to<${cppClassName}>(handle->native_ptr);`);
        lines.push("  if (target == nullptr) {");
        lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
          lines.push("  }");
      }

      if (path === "variant-slow-path") {
        if (args.length === 0) {
          lines.push("  Array variant_args;");
        } else {
          lines.push("  Array variant_args = make_variant_argument_array(args, arg_count);");
        }
        if (returnType === "void") {
          lines.push(`  target->callv(StringName(${JSON.stringify(method.name)}), variant_args);`);
          lines.push("  return JsBradgeTypedCallResult();");
        } else {
          lines.push(`  Variant ret = target->callv(StringName(${JSON.stringify(method.name)}), variant_args);`);
          lines.push("  return make_variant_slow_path_result(ret);");
        }
        lines.push("}");
        lines.push("");
        continue;
      }

      const decodedArgs = [];
      for (let index = 0; index < args.length; index += 1) {
        const decoded = emitDecodeArgument(args[index], index, exposedClassNames);
        decodedArgs.push(decoded.name);
        lines.push(...decoded.lines);
      }

      lines.push(...directMethodCallLines(cls, method, returnType, decodedArgs, exposedClassNames));
      lines.push("}");
      lines.push("");
    }

    for (const property of cls.properties) {
      const propertyType = effectivePropertyAccessorAbiType(cls, property);
      const path = propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers);
      const usePropertyFallback = path === "variant-slow-path" || hasIndexedPropertyAccessor(property) || propertyHasTypedArrayContainer(property);
      const readonlyProperty = isReadonlyProperty(property);

      lines.push(`${emitPropertyThunkSignature(cls, property, "get")} {`);
      lines.push(`  // Typed ABI property id: ${property.propertyId}`);
      lines.push("  if (arg_count != 0) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      lines.push("  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);");
      lines.push("  if (handle == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
      lines.push("  }");
      lines.push(`  ${godotCppClassName(cls.name)} *target = Object::cast_to<${godotCppClassName(cls.name)}>(handle->native_ptr);`);
      lines.push("  if (target == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      if (usePropertyFallback) {
        lines.push(`  Variant ret = target->get(StringName(${JSON.stringify(property.name)}));`);
        lines.push("  return make_variant_slow_path_result(ret);");
        lines.push("}");
        lines.push("");
      } else {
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
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      lines.push("  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);");
      lines.push("  if (handle == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
      lines.push("  }");
      lines.push(`  ${godotCppClassName(cls.name)} *target = Object::cast_to<${godotCppClassName(cls.name)}>(handle->native_ptr);`);
      lines.push("  if (target == nullptr) {");
      lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
      lines.push("  }");
      if (usePropertyFallback) {
        lines.push(`  target->set(StringName(${JSON.stringify(property.name)}), JsBradgeTypedValueCodec::to_variant(args[0]));`);
        lines.push("  return JsBradgeTypedCallResult();");
        lines.push("}");
        lines.push("");
        continue;
      }
      const decoded = emitDecodeArgument({ name: "value", type: propertyType }, 0, exposedClassNames);
      lines.push(...decoded.lines);
      lines.push(...directPropertySetLines(cls, property, decoded.name, exposedClassNames));
      lines.push("}");
      lines.push("");
    }
  }

  if (classes.some((cls) => cls.signals.length > 0)) {
    lines.push(`${emitSignalThunkSignature()} {`);
    lines.push("  if (arg_count != 1 || args == nullptr) {");
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
    lines.push("  }");
    lines.push("  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);");
    lines.push("  if (handle == nullptr) {");
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
    lines.push("  }");
    lines.push("  Object *target = handle->native_ptr;");
    lines.push("  if (target == nullptr) {");
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);");
    lines.push("  }");
    lines.push("  String callback_id;");
    lines.push("  if (!decode_string(args[0], callback_id) || callback_id.is_empty()) {");
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);");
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
    lines.push("      return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  if (!target->has_signal(signal_name)) {");
    lines.push("    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);");
    lines.push("  }");
    lines.push("  return store.connect_signal(target, signal_name, callback_id, signal_argument_count);");
    lines.push("}");
    lines.push("");
  }

  lines.push("void visit_generated_godot_typed_classes(JsBradgeGeneratedTypedClassVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) {");
  lines.push("    return;");
  lines.push("  }");
  for (const cls of classes) {
    lines.push(
      `  visitor(JsBradgeGeneratedTypedClassInfo{${JSON.stringify(cls.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${isConstructibleClass(cls, singletonNames, nonConstructibleNames) ? "true" : "false"}}, user_data);`
    );
  }
  lines.push("}");
  lines.push("");
  lines.push("void visit_generated_godot_typed_methods(JsBradgeGeneratedTypedMethodVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) {");
  lines.push("    return;");
  lines.push("  }");
  for (const cls of classes) {
    for (const method of cls.methods) {
      lines.push(
        `  visitor(JsBradgeGeneratedTypedMethodInfo{${JSON.stringify(camel(method.name))}, ${JSON.stringify(method.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${method.methodId}, ${getArguments(method).length}}, user_data);`
      );
    }
  }
  lines.push("}");
  lines.push("");
  lines.push("void visit_generated_godot_typed_properties(JsBradgeGeneratedTypedPropertyVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) {");
  lines.push("    return;");
  lines.push("  }");
  for (const cls of classes) {
    for (const property of cls.properties) {
      lines.push(
        `  visitor(JsBradgeGeneratedTypedPropertyInfo{${JSON.stringify(tsPublicPropertyName(property.name))}, ${JSON.stringify(property.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${property.propertyId}}, user_data);`
      );
    }
  }
  lines.push("}");
  lines.push("");
  lines.push("void visit_generated_godot_typed_signals(JsBradgeGeneratedTypedSignalVisitor visitor, void *user_data) {");
  lines.push("  if (visitor == nullptr) {");
  lines.push("    return;");
  lines.push("  }");
  for (const cls of classes) {
    for (const signal of cls.signals) {
      lines.push(
        `  visitor(JsBradgeGeneratedTypedSignalInfo{${JSON.stringify(`connect${pascal(signal.name)}`)}, ${JSON.stringify(signal.name)}, JSB_CLASS_${cppSymbol(cls.name)}, ${signal.signalId}, ${getArguments(signal).length}}, user_data);`
      );
    }
  }
  lines.push("}");
  lines.push("");
  lines.push("void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {");
  for (const cls of classes) {
    if (isConstructibleClass(cls, singletonNames, nonConstructibleNames)) {
      lines.push(
        `  registry.register_constructor(JSB_CLASS_${cppSymbol(cls.name)}, ${cppConstructSymbol(cls.name)});`
      );
    }
    for (const method of cls.methods) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        lines.push(
          `  registry.register_typed_method(JSB_CLASS_${cppSymbol(registrationClassName)}, ${method.methodId}, ${cppMethodSymbol(cls.name, method.name)});`
        );
      }
    }
    for (const property of cls.properties) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        lines.push(
          `  registry.register_typed_property_getter(JSB_CLASS_${cppSymbol(registrationClassName)}, ${property.propertyId}, ${cppPropertyGetSymbol(cls.name, property.name)});`
        );
        if (!isReadonlyProperty(property)) {
          lines.push(
            `  registry.register_typed_property_setter(JSB_CLASS_${cppSymbol(registrationClassName)}, ${property.propertyId}, ${cppPropertySetSymbol(cls.name, property.name)});`
          );
        }
      }
    }
    for (const signal of cls.signals) {
      for (const registrationClassName of getMethodRegistrationClassNames(cls, classes, inheritsByClassName)) {
        lines.push(
          `  registry.register_typed_signal(JSB_CLASS_${cppSymbol(registrationClassName)}, ${signal.signalId}, ${cppSignalConnectSymbol()});`
        );
      }
    }
  }
  lines.push("}");
  lines.push("");
  lines.push("} // namespace godot", "");
  return lines.join("\n");
}

function emitTsFacade(classes, exposedClassNames, inheritsByClassName, exposure) {
  const singletonNames = singletonNameSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const classesByName = new Map(classes.map((cls) => [cls.name, cls]));
  const variantTypeImports = STRUCTURED_DICTIONARY_TYPE_IMPORTS.join(", ");
  const lines = [
    "import { TypedGodotObject, wrapTypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, type GodotCallableFunction, type TypedSignalCallback, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion, Plane, Basis, Transform2D, Transform3D, Rect2, Rect2i, AABB, Color, Projection } from \"../godot-typed-api.js\";",
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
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
    const declaredMethodNames = new Set(cls.methods.map((method) => camel(method.name)));
    const inheritedMemberNames = collectInheritedTsMemberNames(cls.name, classesByName, inheritsByClassName);
    const reservedNonMethodNames = new Set(inheritedMemberNames);
    const emittedNonMethodNames = new Set();
    const emittedMethodNames = new Set();
    lines.push(`export class ${cls.name}${parent || " extends TypedGodotObject"} {`);
    lines.push(`  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.${cls.name};`);
    const constructorPrefix = constructible ? "" : "protected ";
    const constructorOptionalMarker = constructible ? "?" : "";
    lines.push(
      `  ${constructorPrefix}constructor(objectHandle${constructorOptionalMarker}: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.` +
        cls.name +
        ") {"
    );
    lines.push("    const bridge = getGodotRuntimeBridge();");
    if (constructible) {
      lines.push(`    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, ${JSON.stringify(cls.name)});`);
    } else {
      lines.push("    if (objectHandle === undefined || objectHandle === null) {");
      lines.push(`      throw new Error(${JSON.stringify(`Godot class ${cls.name} is not constructible; wrap an engine-owned handle instead.`)});`);
      lines.push("    }");
      lines.push("    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle;");
    }
    lines.push("    if (bridge.directNativeObjectInstances === true) {");
    lines.push("      if (typeof objectHandle === \"number\" || typeof objectHandle === \"string\") {");
    lines.push("        nativeObject = bridge.wrapTypedObject(classId, objectHandle);");
    lines.push("      }");
    lines.push("      return nativeObject as unknown as this;");
    lines.push("    }");
    if (parent) {
      lines.push("    super(nativeObject, classId);");
    } else {
      lines.push("    super(bridge, classId, nativeObject);");
    }
    lines.push("  }");
    if (cls.methods.length === 0 && cls.properties.length === 0 && cls.signals.length === 0) {
      lines.push("  // No exposed typed members.");
    }
    for (const property of cls.properties) {
      const propertyType = tsType(effectivePropertyAccessorAbiType(cls, property), exposedClassNames, {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      });
      const propertyKey = `${cls.name}.${property.name}`;
      const publicName = makeUniqueMemberName(tsPublicPropertyName(property.name), emittedNonMethodNames, reservedNonMethodNames);
      const readonlyProperty = isReadonlyProperty(property);
      lines.push(`  get ${publicName}(): ${propertyType} {`);
      lines.push("    const nativeObject = this.getDirectNativeObject();");
      lines.push(`    if (nativeObject && ${JSON.stringify(publicName)} in nativeObject) {`);
      lines.push(`      return nativeObject.${publicName} as ${propertyType};`);
      lines.push("    }");
      lines.push(`    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}]) as ${propertyType};`);
      lines.push("  }");
      if (!readonlyProperty) {
        lines.push(`  set ${publicName}(value: ${propertyType}) {`);
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    if (nativeObject && ${JSON.stringify(publicName)} in nativeObject) {`);
        lines.push(`      nativeObject.${publicName} = value;`);
        lines.push("      return;");
        lines.push("    }");
        lines.push(`    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}], value);`);
        lines.push("  }");
      }
      const getterMethodName = `get${pascal(property.name)}`;
      const setterMethodName = `set${pascal(property.name)}`;
      if (!reservedNonMethodNames.has(getterMethodName) && !emittedNonMethodNames.has(getterMethodName)) {
        emittedNonMethodNames.add(getterMethodName);
        lines.push(`  ${getterMethodName}(): ${propertyType} {`);
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    if (typeof nativeObject?.${getterMethodName} === "function") {`);
        lines.push(`      return nativeObject.${getterMethodName}() as ${propertyType};`);
        lines.push("    }");
        lines.push(`    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS[${JSON.stringify(propertyKey)}]) as ${propertyType};`);
        lines.push("  }");
      }
      if (!readonlyProperty && !reservedNonMethodNames.has(setterMethodName) && !emittedNonMethodNames.has(setterMethodName)) {
        emittedNonMethodNames.add(setterMethodName);
        lines.push(`  ${setterMethodName}(value: ${propertyType}): void {`);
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
    }
    for (const signal of cls.signals) {
      const signalKey = `${cls.name}.${signal.name}`;
      const signalMethodName = makeUniqueMemberName(`connect${pascal(signal.name)}`, emittedNonMethodNames, reservedNonMethodNames);
      lines.push(`  ${signalMethodName}(callback: TypedSignalCallback | string): void {`);
      lines.push(`    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS[${JSON.stringify(signalKey)}], callback);`);
      lines.push("  }");
    }
    for (const method of cls.methods) {
      const args = tsArgumentList(method, exposedClassNames, false, cls.name);
      const singleton = isSingletonClass(cls, singletonNames);
      const methodPrefix = singleton ? "static " : "";
      const reservedMethodNames = new Set([...inheritedMemberNames, ...emittedNonMethodNames]);
      const publicMethodName = makeUniqueMemberName(camel(method.name), emittedMethodNames, reservedMethodNames);
      const useDirectNativeMethod = !NATIVE_TYPED_OBJECT_BRIDGE_MEMBER_NAMES.has(publicMethodName);
      const methodReturnTsType = tsType(getReturnType(method), exposedClassNames, {
        kind: "method-return",
        className: cls.name,
        memberName: method.name,
      });
      lines.push(`  ${methodPrefix}${publicMethodName}(${args}): ${methodReturnTsType} {`);
      const methodArgs = getArguments(method);
      const callArgs = methodArgs.map((arg, index) => (arg.name ? camel(arg.name) : `arg${index}`));
      const directArgs = methodArgs.map((arg, index) => {
        const argName = arg.name ? camel(arg.name) : `arg${index}`;
        return exposedClassNames.has(normalizeType(arg.type)) ? `${argName}.toNativeTypedObject()` : argName;
      });
      const methodKey = `${cls.name}.${method.name}`;
      const callExpression = singleton
        ? `getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.${cls.name}, GODOT_TYPED_METHOD_IDS[${JSON.stringify(
            methodKey
          )}], [${callArgs.join(", ")}])`
        : useDirectNativeMethod
          ? `this.callDirectTypedMethod(${JSON.stringify(publicMethodName)}, GODOT_TYPED_METHOD_IDS[${JSON.stringify(methodKey)}], [${callArgs.join(", ")}])`
          : `this.callTypedMethod(GODOT_TYPED_METHOD_IDS[${JSON.stringify(methodKey)}], [${callArgs.join(", ")}])`;
      const returnType = getReturnType(method);
      if (!singleton && useDirectNativeMethod) {
        const directCallExpression = `nativeMethod.call(nativeObject${directArgs.length > 0 ? `, ${directArgs.join(", ")}` : ""})`;
        lines.push("    const nativeObject = this.getDirectNativeObject();");
        lines.push(`    const nativeMethod = nativeObject ? (nativeObject as unknown as Record<string, (...args: any[]) => unknown>)[${JSON.stringify(publicMethodName)}] : undefined;`);
        lines.push("    if (typeof nativeMethod === \"function\") {");
        if (returnType === "void") {
          lines.push(`      ${directCallExpression};`);
          lines.push("      return;");
        } else if (exposedClassNames.has(returnType)) {
          lines.push(`      return this.wrapTypedObject(${returnType}, ${directCallExpression});`);
        } else {
          lines.push(`      return ${directCallExpression} as ${methodReturnTsType};`);
        }
        lines.push("    }");
      }
      if (returnType === "void") {
        lines.push(`    ${callExpression};`);
      } else if (exposedClassNames.has(returnType)) {
        if (singleton) {
          lines.push(`    return wrapTypedGodotObject(${returnType}, ${callExpression});`);
        } else {
          lines.push(`    return this.wrapTypedObject(${returnType}, ${callExpression});`);
        }
      } else {
        lines.push(`    return ${callExpression} as ${methodReturnTsType};`);
      }
      lines.push("  }");
    }
    lines.push("}");
    lines.push("");
  }

  return lines.join("\n");
}

function emitTsDeclarations(classes, exposedClassNames, inheritsByClassName, exposure) {
  const singletonNames = singletonNameSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);
  const classesByName = new Map(classes.map((cls) => [cls.name, cls]));
  const variantTypeImports = STRUCTURED_DICTIONARY_TYPE_IMPORTS.join(", ");
  const lines = [
    "import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, type GodotCallableFunction, type TypedSignalCallback, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion, Plane, Basis, Transform2D, Transform3D, Rect2, Rect2i, AABB, Color, Projection } from \"../godot-typed-api.js\";",
    `import type { ${variantTypeImports} } from "../godot-variant-types.js";`,
    "",
  ];

  for (const cls of classes) {
    const parentClassName = nearestExposedAncestor(cls.name, inheritsByClassName, exposedClassNames);
    const parent = parentClassName ? ` extends ${parentClassName}` : " extends TypedGodotObject";
    const constructible = isConstructibleClass(cls, singletonNames, nonConstructibleNames);
    const declaredMethodNames = new Set(cls.methods.map((method) => camel(method.name)));
    const inheritedMemberNames = collectInheritedTsMemberNames(cls.name, classesByName, inheritsByClassName);
    const reservedNonMethodNames = new Set(inheritedMemberNames);
    const emittedNonMethodNames = new Set();
    const emittedMethodNames = new Set();
    lines.push(`export declare class ${cls.name}${parent} {`);
    lines.push("  static readonly typedClassId: number;");
    if (constructible) {
      lines.push("  constructor();");
      lines.push("  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);");
    } else {
      lines.push("  protected constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);");
    }
    for (const property of cls.properties) {
      const propertyType = tsType(effectivePropertyAccessorAbiType(cls, property), exposedClassNames, {
        kind: "property",
        className: cls.name,
        memberName: property.name,
      });
      const publicName = makeUniqueMemberName(tsPublicPropertyName(property.name), emittedNonMethodNames, reservedNonMethodNames);
      const readonlyProperty = isReadonlyProperty(property);
      lines.push(`  ${readonlyProperty ? "readonly " : ""}${publicName}: ${propertyType};`);
      const getterMethodName = `get${pascal(property.name)}`;
      const setterMethodName = `set${pascal(property.name)}`;
      if (!reservedNonMethodNames.has(getterMethodName) && !emittedNonMethodNames.has(getterMethodName)) {
        emittedNonMethodNames.add(getterMethodName);
        lines.push(`  ${getterMethodName}(): ${propertyType};`);
      }
      if (!readonlyProperty && !reservedNonMethodNames.has(setterMethodName) && !emittedNonMethodNames.has(setterMethodName)) {
        emittedNonMethodNames.add(setterMethodName);
        lines.push(`  ${setterMethodName}(value: ${propertyType}): void;`);
      }
    }
    if (cls.signals.length > 0) {
      lines.push("  connectTypedSignal(signalId: number, callback: TypedSignalCallback | string): void;");
    }
    for (const signal of cls.signals) {
      const signalMethodName = makeUniqueMemberName(`connect${pascal(signal.name)}`, emittedNonMethodNames, reservedNonMethodNames);
      lines.push(`  ${signalMethodName}(callback: TypedSignalCallback | string): void;`);
    }
    for (const method of cls.methods) {
      const args = tsArgumentList(method, exposedClassNames, true, cls.name);
      const singleton = isSingletonClass(cls, singletonNames);
      const methodPrefix = singleton ? "static " : "";
      const reservedMethodNames = new Set([...inheritedMemberNames, ...emittedNonMethodNames]);
      const publicMethodName = makeUniqueMemberName(camel(method.name), emittedMethodNames, reservedMethodNames);
      lines.push(`  ${methodPrefix}${publicMethodName}(${args}): ${tsType(getReturnType(method), exposedClassNames, {
        kind: "method-return",
        className: cls.name,
        memberName: method.name,
      })};`);
    }
    lines.push("}");
    lines.push("");
  }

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
        path: methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers),
        returnType: tsType(getReturnType(method), exposedClassNames, {
          kind: "method-return",
          className: cls.name,
          memberName: method.name,
        }),
        returnTag: typeTag(getReturnType(method), exposedClassNames),
        arguments: getArguments(method).map((arg) => ({
          name: arg.name,
          type: tsType(arg.type, exposedClassNames, {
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
      const propertyType = effectivePropertyAccessorAbiType(cls, property);
      const readonlyProperty = isReadonlyProperty(property);
      manifestClasses[cls.name].properties[property.name] = {
        propertyId: property.propertyId,
        path: propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers),
        type: tsType(propertyType, exposedClassNames, {
          kind: "property",
          className: cls.name,
          memberName: property.name,
        }),
        tag: typeTag(propertyType, exposedClassNames),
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
        path: methodPath(cls, method, exposedClassNames, slowPathMembers, typedPathMembers),
        returnType: tsType(getReturnType(method), exposedClassNames, {
          kind: "method-return",
          className: cls.name,
          memberName: method.name,
        }),
        returnTag: typeTag(getReturnType(method), exposedClassNames),
        arguments: getArguments(method).map((arg) => ({
          name: arg.name,
          type: tsType(arg.type, exposedClassNames, {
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
      const propertyType = effectivePropertyAccessorAbiType(cls, property);
      const readonlyProperty = isReadonlyProperty(property);
      manifestClasses[cls.name].properties[property.name] = {
        propertyId: property.propertyId,
        path: propertyPath(cls, property, exposedClassNames, slowPathMembers, typedPathMembers),
        type: tsType(propertyType, exposedClassNames, {
          kind: "property",
          className: cls.name,
          memberName: property.name,
        }),
        tag: typeTag(propertyType, exposedClassNames),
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
      typedFastPathMembers: memberPathLists.typedFastPathMembers,
      variantSlowPathMembers: memberPathLists.variantSlowPathMembers,
      classes: manifestClasses,
      singletons,
    },
    null,
    2
  ) + "\n";
}

function isJsBradgeRepoRoot(outputRoot) {
  const packagePath = path.join(outputRoot, "package.json");
  if (!fs.existsSync(packagePath)) {
    return false;
  }
  try {
    const packageJson = readJsonFile(packagePath, "output package");
    return (
      packageJson.name === "jsbradge" &&
      fs.existsSync(path.join(outputRoot, "js-core")) &&
      fs.existsSync(path.join(outputRoot, "native", "jsbradge_runtime")) &&
      fs.existsSync(path.join(outputRoot, "mini-game-host", "shared-sdk"))
    );
  } catch {
    return false;
  }
}

function emitReport(classes, exposure, metadata) {
  const generatedMethods = classes.reduce((total, cls) => total + cls.methods.length, 0);
  const generatedProperties = classes.reduce((total, cls) => total + cls.properties.length, 0);
  const generatedSignals = classes.reduce((total, cls) => total + cls.signals.length, 0);
  const exposedClassNames = new Set(classes.map((cls) => cls.name));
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
      fastPathSource: metadata.fastPathSource,
      generatedClasses: classes.length,
      generatedMethods,
      generatedProperties,
      generatedSignals,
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

function main() {
  const [, , apiPath, outDir, exposurePath] = process.argv;
  if (!apiPath || !outDir || !exposurePath) {
    usage();
    process.exit(1);
  }

  const { api, exposure, metadata } = loadGenerationInput(apiPath, exposurePath);
  assertExposure(exposure);

  const inheritsByClassName = buildInheritanceIndex(api);
  activeInheritsByClassName = inheritsByClassName;
  const unsortedClasses = buildExposedClasses(api, exposure);
  const classes = sortClassesByInheritance(unsortedClasses, inheritsByClassName);
  const exposedClassNames = new Set(classes.map((cls) => cls.name));
  const singletonNames = singletonNameSet(exposure);
  const slowPathMembers = variantSlowPathMemberSet(exposure);
  const typedPathMembers = authoritativeTypedFastPathMemberSet(exposure);
  const nonConstructibleNames = nonConstructibleClassNameSet(exposure);

  const outputRoot = path.resolve(outDir);
  const isRepoRoot = isJsBradgeRepoRoot(outputRoot);
  const tsOutDir = isRepoRoot ? path.join(outputRoot, "js-core", "generated") : outputRoot;
  const nativeOutDir = isRepoRoot ? path.join(outputRoot, "native", "jsbradge_runtime", "generated") : outputRoot;
  const minigameOutDir = isRepoRoot ? path.join(outputRoot, "mini-game-host", "shared-sdk", "generated") : outputRoot;
  const reportOutDir = isRepoRoot ? path.join(outputRoot, ".generated", "godot-typed-bindings") : outputRoot;
  for (const dir of [tsOutDir, nativeOutDir, minigameOutDir, reportOutDir]) fs.mkdirSync(dir, { recursive: true });

  const outputs = {
    [path.join(tsOutDir, "godot.typed.ids.ts")]: emitTsIds(classes, exposure),
    [path.join(tsOutDir, "godot.typed.generated.ts")]: emitTsFacade(
      classes,
      exposedClassNames,
      inheritsByClassName,
      exposure
    ),
    [path.join(tsOutDir, "godot.typed.generated.d.ts")]: emitTsDeclarations(
      classes,
      exposedClassNames,
      inheritsByClassName,
      exposure
    ),
    [path.join(nativeOutDir, "godot_typed_binding_ids.h")]: emitCppIds(classes, exposure),
    [path.join(nativeOutDir, "godot_typed_bindings.h")]: emitCppHeader(classes, singletonNames, nonConstructibleNames),
    [path.join(nativeOutDir, "godot_typed_bindings.cpp")]: emitCpp(
      classes,
      exposedClassNames,
      inheritsByClassName,
      singletonNames,
      slowPathMembers,
      nonConstructibleNames,
      typedPathMembers
    ),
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
    [path.join(reportOutDir, "godot-typed-binding-report.json")]: emitReport(classes, exposure, metadata),
  };

  for (const [filePath, content] of Object.entries(outputs)) {
    writeFileIfChanged(filePath, content);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
