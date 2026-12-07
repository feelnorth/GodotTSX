#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const typedAbiManifestPath = path.join(root, ".generated/godot-typed-bindings/godot-typed-abi.manifest.json");
const generationContractPath = path.join(root, "tools/godot-full-api-registry/full-api-generation-contract.json");
let outDir = path.join(root, "native/godottsx_runtime/generated");
let keepClassesFile = "";
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--out-dir=")) {
    outDir = path.resolve(arg.slice("--out-dir=".length));
  } else if (arg.startsWith("--keep-classes-file=")) {
    keepClassesFile = path.resolve(arg.slice("--keep-classes-file=".length));
  }
}
let keptClassSet = null;
if (keepClassesFile) {
  const rawKeep = JSON.parse(fs.readFileSync(keepClassesFile, "utf8"));
  const list = Array.isArray(rawKeep) ? rawKeep : rawKeep.classes;
  keptClassSet = new Set((list || []).map(String));
}

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const typedAbiManifest = JSON.parse(fs.readFileSync(typedAbiManifestPath, "utf8"));
const generationContract = JSON.parse(fs.readFileSync(generationContractPath, "utf8"));
if (
  generationContract.schemaVersion !== 1 ||
  generationContract.contractKind !== "full-api-generation" ||
  generationContract.failClosed !== true
) {
  throw new Error("Invalid full API generation contract.");
}
const signatureFamilyCandidates = Array.isArray(report.methodBindSignatureFamilyCandidates)
  ? report.methodBindSignatureFamilyCandidates
  : [];
const variantCallCandidates = Array.isArray(report.methodBindVariantCallCandidates)
  ? report.methodBindVariantCallCandidates
  : [];
const nativeDirectPropertyMembers = Array.isArray(report.nativeDirectPropertyMembers)
  ? report.nativeDirectPropertyMembers
  : [];
const methodBindCandidates = mergeMethodBindCandidates(
  signatureFamilyCandidates,
  nativeDirectPropertyMembers,
  variantCallCandidates,
);
const utilityCandidates = Array.isArray(report.utilityPtrcallCandidates) ? report.utilityPtrcallCandidates : [];
const classByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
const typedAbiClasses = typedAbiManifest.classes || {};
const utilityFunctionIds = Object.fromEntries((registry.utilityFunctions || []).map((fn, index) => [fn.name, 720000 + index]));
const utilityFunctionsByName = new Map((registry.utilityFunctions || []).map((fn) => [fn.name, fn]));
const semanticOverrides = generationContract.semanticOverrides || {};
const utilitySemantics = semanticOverrides.variantUtilityFamilies || {};
const objectSemanticVariantReturnMethods = new Set(
  semanticOverrides.objectReturningVariantMethods || [],
);
const methodBindPtrcallMaxArgs = 14;
const utilityCandidateFunctions = utilityCandidates
  .map((item) => utilityFunctionsByName.get(item.function))
  .filter((fn) => fn && Number.isFinite(utilityFunctionIds[fn.name]));
const methodBindBindings = methodBindCandidates
  .map(methodBindBindingMetadata)
  .filter((binding) => Boolean(binding) && (!keptClassSet || keptClassSet.has(binding.className)));
const packedArraySignatureKinds = new Map([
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

function packedArrayArgumentSignature(arguments_) {
  if ((arguments_ || []).length > 16) {
    throw new Error("PackedArray signature supports at most 16 arguments.");
  }
  let signature = 0n;
  for (const [index, argument] of (arguments_ || []).entries()) {
    const type = String(argument.type || "Variant");
    if (/^Packed[A-Za-z0-9_]*Array$/.test(type) && !packedArraySignatureKinds.has(type)) {
      throw new Error(`Unsupported PackedArray signature type '${type}'.`);
    }
    signature |= (packedArraySignatureKinds.get(type) || 0n) << BigInt(index * 4);
  }
  return `${signature}ull`;
}

function writeIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) {
    return false;
  }
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

function cppIdentifier(value, fallback = "value") {
  let identifier = String(value || fallback).replace(/[^A-Za-z0-9_]/g, "_");
  if (!identifier || !/^[A-Za-z_]/.test(identifier)) {
    identifier = `_${identifier || fallback}`;
  }
  const reserved = new Set(["class", "default", "delete", "operator", "template", "typename", "typeof"]);
  if (reserved.has(identifier)) {
    identifier = `${identifier}_`;
  }
  return identifier;
}

function mergeMethodBindCandidates(...candidateGroups) {
  const merged = [];
  const seen = new Set();
  for (const candidate of candidateGroups.flat()) {
    const key = `${candidate.member || ""}:${candidate.kind || ""}`;
    if (!candidate.member || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(candidate);
  }
  return merged;
}

function isStringLikeAbiType(type) {
  return type === "String" || type === "StringName" || type === "NodePath";
}

function isEnumType(type) {
  return /^enum::/.test(String(type || ""));
}

function isBitfieldType(type) {
  return /^bitfield::/.test(String(type || ""));
}

function isIntegerLikeGodotFlagType(type) {
  return isEnumType(type) || isBitfieldType(type);
}

function isIntegerAbiCompatibleType(a, b) {
  if (a === b) return true;
  return (a === "int" && isIntegerLikeGodotFlagType(b)) || (isIntegerLikeGodotFlagType(a) && b === "int");
}

function classInheritsFrom(className, ancestorName) {
  let current = classByName.get(className)?.inherits || null;
  const seen = new Set([className]);
  while (current && !seen.has(current)) {
    if (current === ancestorName) {
      return true;
    }
    seen.add(current);
    current = classByName.get(current)?.inherits || null;
  }
  return false;
}

function isObjectClassType(type) {
  return classByName.has(String(type || ""));
}

function isClassInheritanceCompatible(actual, declared) {
  return (
    actual === declared ||
    classInheritsFrom(actual, declared) ||
    classInheritsFrom(declared, actual)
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
    actual === expected ||
    isAccessorAbiCompatibleType(actual, expected) ||
    (isObjectClassType(actual) && isObjectClassType(expected) && isClassInheritanceCompatible(actual, expected))
  );
}

function isSafeAccessorMethod(method) {
  return (
    method &&
    !String(method.name || "").startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual
  );
}

function propertyGetterName(property) {
  return property?.getter || property?.getter_name || "";
}

function propertySetterName(property) {
  return property?.setter || property?.setter_name || "";
}

function hasPropertyGetter(property) {
  const getter = propertyGetterName(property);
  return typeof getter === "string" && getter.length > 0;
}

function hasPropertySetter(property) {
  const setter = propertySetterName(property);
  return typeof setter === "string" && setter.length > 0;
}

function isReadonlyProperty(property) {
  return hasPropertyGetter(property) && !hasPropertySetter(property);
}

function findMethodInClassHierarchy(className, methodName) {
  if (!methodName) return null;
  let currentName = className;
  const visited = new Set();
  while (currentName && !visited.has(currentName)) {
    visited.add(currentName);
    const currentClass = classByName.get(currentName);
    const method = (currentClass?.methods || []).find((item) => item.name === methodName);
    if (method) return method;
    currentName = currentClass?.inherits || null;
  }
  return null;
}

function isIgnorablePropertySetterReturnType(type) {
  const normalized = String(type || "void");
  return normalized === "enum::Error" || normalized === "bool";
}

function effectivePropertyAccessorAbiType(property, getter, setter) {
  const propertyType = property?.type || "Variant";
  const getterArgs = getter?.arguments || [];
  const setterArgs = setter?.arguments || [];
  const getterReturnType = getter?.returnType || propertyType;
  const setterValueType = setterArgs.length === 1 ? setterArgs[0].type || propertyType : propertyType;
  if (
    property &&
    !Number.isInteger(property.index) &&
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
    getterArgs.length === 0 &&
    setterArgs.length === 1 &&
    isIntegerAbiCompatibleType(getterReturnType, propertyType) &&
    isIntegerAbiCompatibleType(setterValueType, propertyType) &&
    isIgnorablePropertySetterReturnType(setter.returnType)
  ) {
    return getterReturnType;
  }
  if (
    property &&
    isReadonlyProperty(property) &&
    !Number.isInteger(property.index) &&
    isSafeAccessorMethod(getter) &&
    getterArgs.length === 0 &&
    isReadonlyAccessorAbiCompatibleType(getterReturnType, propertyType)
  ) {
    return getterReturnType;
  }
  if (
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
    getterArgs.length === 0 &&
    setterArgs.length === 1 &&
    getterReturnType !== propertyType &&
    getterReturnType === setterValueType &&
    isStringLikeAbiType(getterReturnType) &&
    isStringLikeAbiType(setterValueType) &&
    isStringLikeAbiType(propertyType) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  ) {
    return getterReturnType;
  }
  if (
    property &&
    !Number.isInteger(property.index) &&
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
    getterArgs.length === 0 &&
    setterArgs.length === 1 &&
    getterReturnType === setterValueType &&
    isObjectClassType(propertyType) &&
    isObjectClassType(getterReturnType) &&
    isObjectClassType(setterValueType) &&
    isClassInheritanceCompatible(getterReturnType, propertyType) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  ) {
    return getterReturnType;
  }
  return propertyType;
}

function utilityThunkName(fn) {
  return `jsb_utility_call_${cppIdentifier(fn.name)}`;
}

function utilityCppCallName(fn) {
  const mappedNames = new Map([
    ["typeof", "type_of"],
  ]);
  return mappedNames.get(fn.name) || fn.name;
}

function cppStringLiteral(value) {
  return JSON.stringify(String(value || ""));
}

function methodBindBindingMetadata(candidate) {
  const memberPath = String(candidate.member || "");
  if (objectSemanticVariantReturnMethods.has(memberPath)) {
    return null;
  }
  const separator = memberPath.indexOf(".");
  if (separator <= 0 || separator >= memberPath.length - 1) {
    return null;
  }

  const className = memberPath.slice(0, separator);
  const memberName = memberPath.slice(separator + 1);
  const cls = classByName.get(className);
  if (!cls) {
    return null;
  }

  const method = (cls.methods || []).find((item) => item.name === memberName);
  const propertyListIndex = (cls.properties || []).findIndex((item) => item.name === memberName);
  const property = propertyListIndex >= 0 ? cls.properties[propertyListIndex] : null;
  const getter = hasPropertyGetter(property)
    ? findMethodInClassHierarchy(className, propertyGetterName(property))
    : null;
  const setter = hasPropertySetter(property)
    ? findMethodInClassHierarchy(className, propertySetterName(property))
    : null;
  const kind = method ? "method" : property ? "property" : String(candidate.kind || "member");
  const hasPropertyIndex = property != null && Number.isInteger(property.index);
  const typedClass = typedAbiClasses[className] || {};
  const memberId = method
    ? Number(typedClass.methods?.[memberName]?.methodId || 0)
    : property
      ? Number(typedClass.properties?.[memberName]?.propertyId || 0)
      : 0;
  if (memberId === 0) {
    return null;
  }
  const argumentCount = method ? (method.arguments || []).length : 0;
  const returnKind = method
    ? method.returnType || "void"
    : property
      ? effectivePropertyAccessorAbiType(property, getter, setter)
      : "Variant";
  const argumentTypes = method ? (method.arguments || []).map((arg) => arg.type || "Variant") : [];
  const signatureKey = method
    ? `method:${returnKind}(${argumentTypes.join(",")})`
    : property
      ? `property:${returnKind}`
      : "";

  return {
    className,
    memberName,
    kind,
    classId: Number(typedClass.classId || 0),
    memberId,
    argumentCount,
    returnKind,
    signatureKey,
    returnClassId: classIdLiteralForType(returnKind),
    argumentClassIds: fixedMethodBindArgumentClassIds(argumentTypes),
    methodbindResolved: false,
    methodBindName: method?.name || "",
    methodBindHash: Number(method?.hash || 0),
    getterName: getter?.name || "",
    getterHash: Number(getter?.hash || 0),
    setterName: setter?.name || "",
    setterHash: Number(setter?.hash || 0),
    hasPropertyIndex,
    propertyIndex: hasPropertyIndex ? Number(property.index) : 0,
    variantCall: candidate.variantCall === true || candidate.reason === "methodbind-variant-call-vararg",
  };
}

function classIdForType(type) {
  const typedClass = typedAbiClasses[String(type || "")];
  return Number(typedClass?.classId || 0);
}

function classIdLiteralForType(type) {
  return classIdForType(type) === 0 ? "0" : `JSB_CLASS_${cppIdentifier(type).toUpperCase()}`;
}

function fixedMethodBindArgumentClassIds(argumentTypes) {
  const ids = argumentTypes.map(classIdLiteralForType);
  while (ids.length < methodBindPtrcallMaxArgs) {
    ids.push("0");
  }
  return ids.slice(0, methodBindPtrcallMaxArgs);
}

const objectAwareUtilitySemantics = new Set(utilitySemantics.objectLifecycle || []);
const nativeVarargUtilitySemantics = new Set(utilitySemantics.vararg || []);
const utilityVarargMaxArgs = 16;

function isObjectAwareUtility(fn) {
  return objectAwareUtilitySemantics.has(fn.name);
}

function isNativeVarargUtility(fn) {
  return nativeVarargUtilitySemantics.has(fn.name) && (fn.isVararg || fn.is_vararg);
}

function utilityMinimumArgCount(fn) {
  return (fn.arguments || []).length;
}

function utilityReturnKind(type) {
  const normalized = String(type || "void");
  if (normalized === "void" || normalized === "Nil") return "GodotTSXTypedReturnKind::NIL";
  if (normalized === "bool") return "GodotTSXTypedReturnKind::BOOL";
  if (normalized === "int") return "GodotTSXTypedReturnKind::INT";
  if (normalized === "float") return "GodotTSXTypedReturnKind::FLOAT";
  if (normalized === "String" || normalized === "StringName" || normalized === "NodePath") return "GodotTSXTypedReturnKind::STRING";
  if (normalized === "Variant") return "GodotTSXTypedReturnKind::VARIANT_SLOW_PATH";
  if (normalized === "PackedByteArray" || normalized === "PackedInt64Array" || normalized === "RID") {
    return "GodotTSXTypedReturnKind::VARIANT_SLOW_PATH";
  }
  if (normalized === "Object") return "GodotTSXTypedReturnKind::OBJECT_HANDLE";
  return "";
}

function utilityReturnKindForFunction(fn) {
  if (fn.name === "weakref") return "GodotTSXTypedReturnKind::OBJECT_HANDLE";
  return utilityReturnKind(fn.returnType);
}

function utilityCppType(type) {
  const normalized = String(type || "Variant");
  if (normalized === "bool") return "bool";
  if (normalized === "int") return "int64_t";
  if (normalized === "float") return "double";
  if (normalized === "String") return "String";
  if (normalized === "StringName") return "StringName";
  if (normalized === "NodePath") return "NodePath";
  if (normalized === "Variant") return "Variant";
  if (normalized === "PackedByteArray") return "PackedByteArray";
  if (normalized === "PackedInt64Array") return "PackedInt64Array";
  if (normalized === "RID") return "RID";
  if (normalized === "Object") return "Object *";
  return "";
}

function utilityDecodeFunction(type, objectAware = false) {
  const normalized = String(type || "Variant");
  if (normalized === "bool") return "decode_bool";
  if (normalized === "int") return "decode_int";
  if (normalized === "float") return "decode_float";
  if (normalized === "String") return "decode_string";
  if (normalized === "StringName") return "decode_string_name";
  if (normalized === "NodePath") return "decode_node_path";
  if (normalized === "Variant") return objectAware ? "decode_variant_with_objects" : "decode_variant";
  if (normalized === "PackedByteArray") return "decode_packed_byte_array";
  if (normalized === "Object") return "decode_object";
  return "";
}

function utilityDefaultValue(type) {
  const normalized = String(type || "Variant");
  if (normalized === "bool") return "false";
  if (normalized === "int") return "0";
  if (normalized === "float") return "0.0";
  if (normalized === "Variant") return "Variant()";
  if (normalized === "PackedByteArray") return "PackedByteArray()";
  if (normalized === "Object") return "nullptr";
  return "";
}

function utilityEncodeReturn(fn, expression) {
  const normalized = String(fn.returnType || "void");
  if (normalized === "void" || normalized === "Nil") {
    return [];
  }
  if (fn.name === "weakref") {
    return [
      "  Object *ret_object = ret;",
      "  result.value.typed = GodotTSXTypedValueCodec::encode_object(godottsx_typed_class_id_for_object(ret_object), ret_object == nullptr ? 0 : store.bind_object(ret_object, godottsx_typed_class_id_for_object(ret_object), false));",
    ];
  }
  if (normalized === "bool") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_bool(${expression});`];
  if (normalized === "int") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_int(${expression});`];
  if (normalized === "float") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_float(${expression});`];
  if (normalized === "String") return [`  result.value.typed = GodotTSXTypedValueCodec::encode_string(${expression});`];
  if (normalized === "StringName" || normalized === "NodePath") {
    return [`  result.value.typed = GodotTSXTypedValueCodec::encode_string(String(${expression}));`];
  }
  if (normalized === "Variant") return [`  result.value.variant_slow_path = ${expression};`];
  if (normalized === "PackedByteArray" || normalized === "PackedInt64Array" || normalized === "RID") {
    return [`  result.value.variant_slow_path = ${expression};`];
  }
  if (normalized === "Object") {
    return [
      `  result.value.typed = GodotTSXTypedValueCodec::encode_object(godottsx_typed_class_id_for_object(${expression}), ${expression} == nullptr ? 0 : store.bind_object(${expression}, godottsx_typed_class_id_for_object(${expression}), false));`,
    ];
  }
  return [];
}

function utilityReturnDeclaration(fn, call) {
  if (fn.returnType === "Object") {
    return `  Object *ret = ${call};`;
  }
  return `  const ${utilityCppType(fn.returnType)} ret = ${call};`;
}

function utilityVarargHelperName(fn) {
  return `call_utility_${cppIdentifier(fn.name)}_vararg`;
}

function utilityVarargArguments(count) {
  return Array.from({ length: count }, (_, index) => `variants[${index}]`).join(", ");
}

function emitUtilityVarargCallHelper(fn) {
  if (!isNativeVarargUtility(fn)) {
    return "";
  }
  const lines = [];
  const returnType = utilityCppType(fn.returnType);
  const cppCallName = utilityCppCallName(fn);
  const minArgs = utilityMinimumArgCount(fn);
  const isVoid = fn.returnType === "void" || fn.returnType === "Nil";
  lines.push(`static ${isVoid ? "void" : returnType} ${utilityVarargHelperName(fn)}(const Variant *variants, int arg_count) {`);
  lines.push("  switch (arg_count) {");
  for (let count = minArgs; count <= utilityVarargMaxArgs; count += 1) {
    const call = `UtilityFunctions::${cppCallName}(${utilityVarargArguments(count)})`;
    lines.push(`    case ${count}:`);
    if (isVoid) {
      lines.push(`      ${call};`);
      lines.push("      return;");
    } else {
      lines.push(`      return ${call};`);
    }
  }
  lines.push("    default:");
  if (isVoid) {
    lines.push("      return;");
  } else {
    lines.push(`      return ${returnType}();`);
  }
  lines.push("  }");
  lines.push("}");
  return lines.join("\n");
}

function emitUtilityDecodeHelpers() {
  return [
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
    "static bool decode_variant(const GodotTSXTypedValue &value, Variant &out_value) {",
    "  if (value.kind == GodotTSXTypedValueKind::OBJECT) {",
    "    return false;",
    "  }",
    "  out_value = GodotTSXTypedValueCodec::to_variant(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_object(const GodotTSXValidatedObjectCall &validated, int argument_index, const GodotTSXTypedValue &value, Object *&out_value) {",
    "  if (value.kind == GodotTSXTypedValueKind::NIL) {",
    "    out_value = nullptr;",
    "    return true;",
    "  }",
    "  if (value.kind != GodotTSXTypedValueKind::OBJECT || argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS) {",
    "    return false;",
    "  }",
    "  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];",
    "  if (!argument.resolved) {",
    "    return false;",
    "  }",
    "  out_value = argument.native_ptr;",
    "  return out_value != nullptr;",
    "}",
    "",
    "static bool decode_variant_with_objects(const GodotTSXValidatedObjectCall &validated, int argument_index, const GodotTSXTypedValue &value, Variant &out_value) {",
    "  if (value.kind != GodotTSXTypedValueKind::OBJECT) {",
    "    return decode_variant(value, out_value);",
    "  }",
    "  Object *object = nullptr;",
    "  if (!decode_object(validated, argument_index, value, object)) {",
    "    return false;",
    "  }",
    "  out_value = object;",
    "  return true;",
    "}",
    "",
    `static constexpr int GODOTTSX_UTILITY_VARARG_MAX_ARGS = ${utilityVarargMaxArgs};`,
    "",
    "static bool decode_vararg_variants_with_objects(const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedValue *args, int arg_count, Variant *out_values) {",
    "  if (arg_count < 0 || arg_count > GODOTTSX_UTILITY_VARARG_MAX_ARGS) {",
    "    return false;",
    "  }",
    "  for (int index = 0; index < arg_count; index += 1) {",
    "    if (!decode_variant_with_objects(validated, index, args[index], out_values[index])) {",
    "      return false;",
    "    }",
    "  }",
    "  return true;",
    "}",
    "",
    "static bool decode_packed_byte_array(const GodotTSXTypedValue &value, PackedByteArray &out_value) {",
    "  return GodotTSXTypedValueCodec::decode_packed_byte_array(value, out_value);",
    "}",
    "",
    "static GodotTSXTypedCallResult make_utility_type_mismatch() {",
    "  GodotTSXTypedCallResult result;",
    "  result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;",
    "  result.message = \"Utility function argument type mismatch.\";",
    "  return result;",
    "}",
    "",
  ].join("\n");
}

function emitUtilityVarargThunk(fn) {
  const returnKind = utilityReturnKindForFunction(fn);
  const minArgs = utilityMinimumArgCount(fn);
  const lines = [];
  const isVoid = fn.returnType === "void" || fn.returnType === "Nil";
  if (!returnKind || (!isVoid && !utilityCppType(fn.returnType))) {
    return "";
  }
  lines.push(`static GodotTSXTypedCallResult ${utilityThunkName(fn)}(GodotTSXTypedHandleStore &store, const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedValue *args, int arg_count) {`);
  lines.push("  GodotTSXTypedCallResult result;");
  lines.push("  (void)store;");
  lines.push(`  if (arg_count < ${minArgs} || arg_count > GODOTTSX_UTILITY_VARARG_MAX_ARGS) {`);
  lines.push("    return make_utility_type_mismatch();");
  lines.push("  }");
  lines.push("  Variant variant_args[GODOTTSX_UTILITY_VARARG_MAX_ARGS];");
  lines.push("  if (!decode_vararg_variants_with_objects(validated, args, arg_count, variant_args)) {");
  lines.push("    return make_utility_type_mismatch();");
  lines.push("  }");
  if (isVoid) {
    lines.push(`  ${utilityVarargHelperName(fn)}(variant_args, arg_count);`);
  } else {
    lines.push(`  const ${utilityCppType(fn.returnType)} ret = ${utilityVarargHelperName(fn)}(variant_args, arg_count);`);
  }
  lines.push(`  result.value.kind = ${returnKind};`);
  lines.push(...utilityEncodeReturn(fn, "ret"));
  lines.push("  return result;");
  lines.push("}");
  return lines.join("\n");
}

function directUtilityArgumentPointer(type, name, lines) {
  const normalized = String(type || "Variant");
  if (["Variant", "String", "StringName", "NodePath", "PackedByteArray", "PackedInt64Array", "RID"].includes(normalized)) {
    return `&${name}`;
  }
  if (["bool", "int", "float"].includes(normalized)) {
    const cppType = utilityCppType(normalized);
    lines.push(`  ${cppType} ${name}_encoded;`);
    lines.push(`  PtrToArg<${cppType}>::encode(${name}, &${name}_encoded);`);
    return `&${name}_encoded`;
  }
  return "";
}

function emitObjectAwareUtilityInvocation(fn, args, argNames, lines) {
  const pointers = [];
  for (let index = 0; index < args.length; index += 1) {
    const pointer = directUtilityArgumentPointer(args[index].type, argNames[index], lines);
    if (!pointer) return false;
    pointers.push(pointer);
  }
  lines.push(
    `  static GDExtensionPtrUtilityFunction utility_function = ::godot::gdextension_interface::variant_get_ptr_utility_function(StringName(${cppStringLiteral(utilityCppCallName(fn))})._native_ptr(), ${Number(fn.hash || 0)});`,
  );
  lines.push("  if (utility_function == nullptr) {");
  lines.push("    return make_utility_type_mismatch();");
  lines.push("  }");
  const callArgs = pointers.length > 0 ? `, ${pointers.join(", ")}` : "";
  if (fn.returnType === "void" || fn.returnType === "Nil") {
    lines.push(`  ::godot::internal::_call_utility_no_ret(utility_function${callArgs});`);
  } else if (fn.returnType === "Object") {
    lines.push(`  Object *ret = ::godot::internal::_call_utility_ret_obj(utility_function${callArgs});`);
  } else {
    const cppType = utilityCppType(fn.returnType);
    const abiType = fn.returnType === "bool" ? "int8_t" : cppType;
    if (!cppType || !abiType) return false;
    lines.push(`  const ${cppType} ret = ::godot::internal::_call_utility_ret<${abiType}>(utility_function${callArgs});`);
  }
  return true;
}

function emitUtilityThunk(fn) {
  const lines = [];
  const args = fn.arguments || [];
  const returnKind = utilityReturnKindForFunction(fn);
  const objectAware = isObjectAwareUtility(fn);
  if (!returnKind) {
    return "";
  }
  if (isNativeVarargUtility(fn)) {
    return emitUtilityVarargThunk(fn);
  }
  lines.push(`static GodotTSXTypedCallResult ${utilityThunkName(fn)}(GodotTSXTypedHandleStore &store, const GodotTSXValidatedObjectCall &validated, const GodotTSXTypedValue *args, int arg_count) {`);
  lines.push("  GodotTSXTypedCallResult result;");
  if (fn.returnType !== "Object") {
    lines.push("  (void)store;");
  }
  if (!objectAware) {
    lines.push("  (void)validated;");
  }
  lines.push(`  if (arg_count != ${args.length}) {`);
  lines.push("    return make_utility_type_mismatch();");
  lines.push("  }");
  const argNames = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const name = cppIdentifier(arg.name || `arg${index}`);
    const type = utilityCppType(arg.type);
    const decoder = utilityDecodeFunction(arg.type, objectAware);
    if (!type || !decoder) {
      return "";
    }
    argNames.push(name);
    const defaultValue = utilityDefaultValue(arg.type);
    lines.push(defaultValue ? `  ${type} ${name} = ${defaultValue};` : `  ${type} ${name};`);
    const decodeArgs = decoder === "decode_object" || decoder === "decode_variant_with_objects"
      ? `validated, ${index}, args[${index}], ${name}`
      : `args[${index}], ${name}`;
    lines.push(`  if (!${decoder}(${decodeArgs})) {`);
    lines.push("    return make_utility_type_mismatch();");
    lines.push("  }");
  }
  if (objectAware) {
    if (!emitObjectAwareUtilityInvocation(fn, args, argNames, lines)) return "";
  } else {
    const call = `UtilityFunctions::${utilityCppCallName(fn)}(${argNames.join(", ")})`;
    if (fn.returnType === "void" || fn.returnType === "Nil") {
      lines.push(`  ${call};`);
    } else {
      lines.push(utilityReturnDeclaration(fn, call));
    }
  }
  lines.push(`  result.value.kind = ${returnKind};`);
  lines.push(...utilityEncodeReturn(fn, "ret"));
  lines.push("  return result;");
  lines.push("}");
  return lines.join("\n");
}

function emitMethodBindBindingInitializer(binding) {
  return [
    "  {",
    `      ${cppStringLiteral(binding.className)},`,
    `      ${cppStringLiteral(binding.memberName)},`,
    `      ${cppStringLiteral(binding.kind)},`,
    `      ${binding.classId},`,
    `      ${binding.memberId},`,
    `      ${binding.argumentCount},`,
    `      ${cppStringLiteral(binding.returnKind)},`,
    `      ${cppStringLiteral(binding.signatureKey)},`,
    `      ${binding.returnClassId},`,
    `      { ${binding.argumentClassIds.join(", ")} },`,
    `      ${binding.methodbindResolved ? "true" : "false"},`,
    "      nullptr,",
    `      ${cppStringLiteral(binding.methodBindName)},`,
    `      ${binding.methodBindHash},`,
    `      ${cppStringLiteral(binding.getterName)},`,
    `      ${binding.getterHash},`,
    "      nullptr,",
    `      ${cppStringLiteral(binding.setterName)},`,
    `      ${binding.setterHash},`,
    "      nullptr,",
    "      nullptr,",
    "      0,",
    `      ${binding.hasPropertyIndex ? "true" : "false"}, // has_property_index`,
    `      ${binding.propertyIndex}, // property_index`,
    `      ${binding.variantCall ? "true" : "false"}, // variant_call`,
    `      ${binding.classId}, // declaring_class_id consumed with the validated receiver batch`,
    "  },",
  ].join("\n");
}

const header = [
  "#pragma once",
  "",
  "#include \"../core/godottsx_typed_binding_registry.h\"",
  "",
  "namespace godot {",
  "",
  "void register_generated_godot_ptrcall_bindings(GodotTSXTypedBindingRegistry &registry);",
  "",
  "} // namespace godot",
  "",
].join("\n");

const body = [
  "#include \"godot_ptrcall_bindings.h\"",
  "#include \"godot_typed_binding_ids.h\"",
  "#include \"../core/godottsx_typed_class_id.h\"",
  "",
  "#include <godot_cpp/core/engine_ptrcall.hpp>",
  "#include <godot_cpp/classes/object.hpp>",
  "#include <godot_cpp/variant/node_path.hpp>",
  "#include <godot_cpp/variant/packed_byte_array.hpp>",
  "#include <godot_cpp/variant/packed_int64_array.hpp>",
  "#include <godot_cpp/variant/rid.hpp>",
  "#include <godot_cpp/variant/string_name.hpp>",
  "#include <godot_cpp/variant/utility_functions.hpp>",
  "",
  "namespace godot {",
  "",
  "namespace {",
  "",
  emitUtilityDecodeHelpers(),
  ...utilityCandidateFunctions.map(emitUtilityVarargCallHelper).filter(Boolean),
  ...utilityCandidateFunctions.map(emitUtilityThunk).filter(Boolean),
  "",
  ...(methodBindBindings.length > 0
    ? [
        "static constexpr GodotTSXMethodBindPtrcallBinding kGeneratedMethodBindPtrcallBindings[] = {",
        ...methodBindBindings.map(emitMethodBindBindingInitializer),
        "};",
      ]
    : []),
  "",
  "} // namespace",
  "",
  "void register_generated_godot_ptrcall_bindings(GodotTSXTypedBindingRegistry &registry) {",
  "  // generated MethodBind::ptrcall metadata consumes validated receiver/Object batches",
  ...(methodBindBindings.length > 0
    ? [
        "  for (const GodotTSXMethodBindPtrcallBinding &binding : kGeneratedMethodBindPtrcallBindings) {",
        "    registry.register_methodbind_ptrcall_binding(binding);",
        "  }",
      ]
    : []),
  "  // generated utility function native fast path registrations",
  ...utilityCandidateFunctions.map((fn) => `  registry.register_utility_function(${utilityFunctionIds[fn.name]}, ${utilityThunkName(fn)}, ${packedArrayArgumentSignature(fn.arguments)});`),
  "}",
  "",
  "} // namespace godot",
  "",
].join("\n");

fs.mkdirSync(outDir, { recursive: true });
const headerChanged = writeIfChanged(path.join(outDir, "godot_ptrcall_bindings.h"), header);
const bodyChanged = writeIfChanged(path.join(outDir, "godot_ptrcall_bindings.cpp"), body);
console.log("Godot ptrcall bindings generated.");
if (!headerChanged && !bodyChanged) {
  console.log("Godot ptrcall bindings unchanged; preserved source mtimes.");
}
