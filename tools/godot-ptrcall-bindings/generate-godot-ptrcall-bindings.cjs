#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const typedAbiManifestPath = path.join(root, ".generated/godot-typed-bindings/godot-typed-abi.manifest.json");
const outDir = path.join(root, "native/jsbradge_runtime/generated");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const typedAbiManifest = JSON.parse(fs.readFileSync(typedAbiManifestPath, "utf8"));
const candidates = Array.isArray(report.ptrcallCandidates) ? report.ptrcallCandidates : [];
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
  candidates,
  signatureFamilyCandidates,
  nativeDirectPropertyMembers,
  variantCallCandidates,
);
const utilityCandidates = Array.isArray(report.utilityPtrcallCandidates) ? report.utilityPtrcallCandidates : [];
const classByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));
const typedAbiClasses = typedAbiManifest.classes || {};
const utilityFunctionIds = Object.fromEntries((registry.utilityFunctions || []).map((fn, index) => [fn.name, 720000 + index]));
const utilityFunctionsByName = new Map((registry.utilityFunctions || []).map((fn) => [fn.name, fn]));
const objectSemanticVariantReturnMethods = new Set([
  "WeakRef.get_ref",
]);
const methodBindPtrcallMaxArgs = 14;
const utilityCandidateFunctions = utilityCandidates
  .map((item) => utilityFunctionsByName.get(item.function))
  .filter((fn) => fn && Number.isFinite(utilityFunctionIds[fn.name]));
const methodBindHotspots = methodBindCandidates.map(methodBindHotspotMetadata).filter(Boolean);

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

function methodBindHotspotMetadata(candidate) {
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
  const getter = hasPropertyGetter(property) ? (cls.methods || []).find((item) => item.name === propertyGetterName(property)) : null;
  const setter = hasPropertySetter(property) ? (cls.methods || []).find((item) => item.name === propertySetterName(property)) : null;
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

const objectAwareUtilityAllowlist = new Set([
  "weakref",
  "instance_from_id",
  "is_instance_valid",
  "is_same",
]);
const nativeVarargUtilityAllowlist = new Set([
  "max",
  "min",
  "str",
  "print",
  "print_rich",
  "printerr",
  "printt",
  "prints",
  "printraw",
  "print_verbose",
  "push_error",
  "push_warning",
]);
const utilityVarargMaxArgs = 16;

function isObjectAwareUtility(fn) {
  return objectAwareUtilityAllowlist.has(fn.name);
}

function isNativeVarargUtility(fn) {
  return nativeVarargUtilityAllowlist.has(fn.name) && (fn.isVararg || fn.is_vararg);
}

function utilityMinimumArgCount(fn) {
  return (fn.arguments || []).length;
}

function utilityReturnKind(type) {
  const normalized = String(type || "void");
  if (normalized === "void" || normalized === "Nil") return "JsBradgeTypedReturnKind::NIL";
  if (normalized === "bool") return "JsBradgeTypedReturnKind::BOOL";
  if (normalized === "int") return "JsBradgeTypedReturnKind::INT";
  if (normalized === "float") return "JsBradgeTypedReturnKind::FLOAT";
  if (normalized === "String" || normalized === "StringName" || normalized === "NodePath") return "JsBradgeTypedReturnKind::STRING";
  if (normalized === "Variant") return "JsBradgeTypedReturnKind::VARIANT_SLOW_PATH";
  if (normalized === "PackedByteArray" || normalized === "PackedInt64Array" || normalized === "RID") {
    return "JsBradgeTypedReturnKind::VARIANT_SLOW_PATH";
  }
  if (normalized === "Object") return "JsBradgeTypedReturnKind::OBJECT_HANDLE";
  return "";
}

function utilityReturnKindForFunction(fn) {
  if (fn.name === "weakref") return "JsBradgeTypedReturnKind::OBJECT_HANDLE";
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
      "  result.value.typed = JsBradgeTypedValueCodec::encode_object(jsbradge_typed_class_id_for_object(ret_object), ret_object == nullptr ? 0 : store.bind_object(ret_object, jsbradge_typed_class_id_for_object(ret_object), false));",
    ];
  }
  if (normalized === "bool") return [`  result.value.typed = JsBradgeTypedValueCodec::encode_bool(${expression});`];
  if (normalized === "int") return [`  result.value.typed = JsBradgeTypedValueCodec::encode_int(${expression});`];
  if (normalized === "float") return [`  result.value.typed = JsBradgeTypedValueCodec::encode_float(${expression});`];
  if (normalized === "String") return [`  result.value.typed = JsBradgeTypedValueCodec::encode_string(${expression});`];
  if (normalized === "StringName" || normalized === "NodePath") {
    return [`  result.value.typed = JsBradgeTypedValueCodec::encode_string(String(${expression}));`];
  }
  if (normalized === "Variant") return [`  result.value.variant_slow_path = ${expression};`];
  if (normalized === "PackedByteArray" || normalized === "PackedInt64Array" || normalized === "RID") {
    return [`  result.value.variant_slow_path = ${expression};`];
  }
  if (normalized === "Object") {
    return [
      `  result.value.typed = JsBradgeTypedValueCodec::encode_object(jsbradge_typed_class_id_for_object(${expression}), ${expression} == nullptr ? 0 : store.bind_object(${expression}, jsbradge_typed_class_id_for_object(${expression}), false));`,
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
    "static bool decode_variant(const JsBradgeTypedValue &value, Variant &out_value) {",
    "  if (value.kind == JsBradgeTypedValueKind::OBJECT) {",
    "    return false;",
    "  }",
    "  out_value = JsBradgeTypedValueCodec::to_variant(value);",
    "  return true;",
    "}",
    "",
    "static bool decode_object(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue &value, Object *&out_value) {",
    "  if (value.kind == JsBradgeTypedValueKind::NIL) {",
    "    out_value = nullptr;",
    "    return true;",
    "  }",
    "  if (value.kind != JsBradgeTypedValueKind::OBJECT || value.object_handle == 0) {",
    "    return false;",
    "  }",
    "  JsBradgeTypedObjectHandle *handle = store.resolve_object(value.object_handle, value.object_class_id);",
    "  if (handle == nullptr) {",
    "    return false;",
    "  }",
    "  out_value = handle->native_ptr;",
    "  return out_value != nullptr;",
    "}",
    "",
    "static bool decode_variant_with_objects(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue &value, Variant &out_value) {",
    "  if (value.kind != JsBradgeTypedValueKind::OBJECT) {",
    "    return decode_variant(value, out_value);",
    "  }",
    "  Object *object = nullptr;",
    "  if (!decode_object(store, value, object)) {",
    "    return false;",
    "  }",
    "  out_value = object;",
    "  return true;",
    "}",
    "",
    `static constexpr int JSBRADGE_UTILITY_VARARG_MAX_ARGS = ${utilityVarargMaxArgs};`,
    "",
    "static bool decode_vararg_variants_with_objects(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue *args, int arg_count, Variant *out_values) {",
    "  if (arg_count < 0 || arg_count > JSBRADGE_UTILITY_VARARG_MAX_ARGS) {",
    "    return false;",
    "  }",
    "  for (int index = 0; index < arg_count; index += 1) {",
    "    if (!decode_variant_with_objects(store, args[index], out_values[index])) {",
    "      return false;",
    "    }",
    "  }",
    "  return true;",
    "}",
    "",
    "static bool decode_packed_byte_array(const JsBradgeTypedValue &value, PackedByteArray &out_value) {",
    "  return JsBradgeTypedValueCodec::decode_packed_byte_array(value, out_value);",
    "}",
    "",
    "static JsBradgeTypedCallResult make_utility_type_mismatch() {",
    "  JsBradgeTypedCallResult result;",
    "  result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;",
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
  lines.push(`static JsBradgeTypedCallResult ${utilityThunkName(fn)}(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue *args, int arg_count) {`);
  lines.push("  JsBradgeTypedCallResult result;");
  lines.push(`  if (arg_count < ${minArgs} || arg_count > JSBRADGE_UTILITY_VARARG_MAX_ARGS) {`);
  lines.push("    return make_utility_type_mismatch();");
  lines.push("  }");
  lines.push("  Variant variant_args[JSBRADGE_UTILITY_VARARG_MAX_ARGS];");
  lines.push("  if (!decode_vararg_variants_with_objects(store, args, arg_count, variant_args)) {");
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
  lines.push(`static JsBradgeTypedCallResult ${utilityThunkName(fn)}(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue *args, int arg_count) {`);
  lines.push("  JsBradgeTypedCallResult result;");
  if (!objectAware && fn.returnType !== "Object") {
    lines.push("  (void)store;");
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
      ? `store, args[${index}], ${name}`
      : `args[${index}], ${name}`;
    lines.push(`  if (!${decoder}(${decodeArgs})) {`);
    lines.push("    return make_utility_type_mismatch();");
    lines.push("  }");
  }
  const call = `UtilityFunctions::${utilityCppCallName(fn)}(${argNames.join(", ")})`;
  if (fn.returnType === "void" || fn.returnType === "Nil") {
    lines.push(`  ${call};`);
  } else if (fn.name === "is_instance_valid") {
    lines.push(`  Object *instance_object = ${argNames[0]};`);
    lines.push("  const bool ret = instance_object != nullptr && UtilityFunctions::is_instance_id_valid(static_cast<int64_t>(instance_object->get_instance_id()));");
  } else {
    lines.push(utilityReturnDeclaration(fn, call));
  }
  lines.push(`  result.value.kind = ${returnKind};`);
  lines.push(...utilityEncodeReturn(fn, "ret"));
  lines.push("  return result;");
  lines.push("}");
  return lines.join("\n");
}

function emitMethodBindHotspotInitializer(hotspot) {
  return [
    "  {",
    `      ${cppStringLiteral(hotspot.className)},`,
    `      ${cppStringLiteral(hotspot.memberName)},`,
    `      ${cppStringLiteral(hotspot.kind)},`,
    `      ${hotspot.classId},`,
    `      ${hotspot.memberId},`,
    `      ${hotspot.argumentCount},`,
    `      ${cppStringLiteral(hotspot.returnKind)},`,
    `      ${cppStringLiteral(hotspot.signatureKey)},`,
    `      ${hotspot.returnClassId},`,
    `      { ${hotspot.argumentClassIds.join(", ")} },`,
    `      ${hotspot.methodbindResolved ? "true" : "false"},`,
    "      nullptr,",
    `      ${cppStringLiteral(hotspot.methodBindName)},`,
    `      ${hotspot.methodBindHash},`,
    `      ${cppStringLiteral(hotspot.getterName)},`,
    `      ${hotspot.getterHash},`,
    "      nullptr,",
    `      ${cppStringLiteral(hotspot.setterName)},`,
    `      ${hotspot.setterHash},`,
    "      nullptr,",
    "      nullptr,",
    "      0,",
    `      ${hotspot.hasPropertyIndex ? "true" : "false"}, // has_property_index`,
    `      ${hotspot.propertyIndex}, // property_index`,
    `      ${hotspot.variantCall ? "true" : "false"}, // variant_call`,
    "  },",
  ].join("\n");
}

const header = [
  "#pragma once",
  "",
  "#include \"../core/jsbradge_typed_binding_registry.h\"",
  "",
  "namespace godot {",
  "",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry);",
  "",
  "} // namespace godot",
  "",
].join("\n");

const body = [
  "#include \"godot_ptrcall_bindings.h\"",
  "#include \"godot_typed_binding_ids.h\"",
  "#include \"../core/jsbradge_typed_class_id.h\"",
  "",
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
  "static constexpr JsBradgeMethodBindPtrcallHotspot kGeneratedMethodBindPtrcallHotspots[] = {",
  ...methodBindHotspots.map(emitMethodBindHotspotInitializer),
  "};",
  "",
  "} // namespace",
  "",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry) {",
  "  // generated MethodBind::ptrcall hotspot metadata registrations",
  "  for (const JsBradgeMethodBindPtrcallHotspot &hotspot : kGeneratedMethodBindPtrcallHotspots) {",
  "    registry.register_methodbind_ptrcall_hotspot(hotspot);",
  "  }",
  "  // generated direct_call / ptrcall candidate compatibility registrations",
  ...candidates.map((item) => `  registry.mark_ptrcall_candidate(${JSON.stringify(item.member)});`),
  "  // generated utility function native fast path registrations",
  ...utilityCandidateFunctions.map((fn) => `  registry.register_utility_function(${utilityFunctionIds[fn.name]}, ${utilityThunkName(fn)});`),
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
