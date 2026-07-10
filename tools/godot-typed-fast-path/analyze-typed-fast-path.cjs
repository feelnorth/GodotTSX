#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadStructuredDictionarySchema } = require("../godot-structured-dictionary-schema/load-structured-dictionary-schema.cjs");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const profilePath = path.join(root, "tools/godot-full-api-registry/full-api.profile.json");
const outputDir = path.join(root, ".generated/godot-typed-fast-path");
const outputPath = path.join(outputDir, "godot-typed-fast-path-report.json");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
const structuredDictionarySchema = loadStructuredDictionarySchema(root);

const typedTypes = new Set([
  "void",
  "Nil",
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
  "Color",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Rect2",
  "Rect2i",
  "AABB",
  "Projection",
  "RID",
  "Object",
  "Node",
  "Resource",
]);
const godotVariantTypeByCode = new Map([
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
const godotClasses = new Set(registry.classes.map((cls) => cls.name));
const hotMembers = new Set((profile.fastPathProfile && profile.fastPathProfile.hotMembers) || []);
const nativeDirectMethodAllowlist = new Set([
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
const nativeDirectPropertyAllowlist = new Set([
  "Node.name",
  "Node3D.position",
  "RigidBody3D.mass",
  "RigidBody3D.freeze",
  "RigidBody3D.linear_velocity",
  "CharacterBody3D.velocity",
  "Resource.resource_path",
]);
const nativeDirectValueTypes = new Set([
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
const nativeUtilityValueTypes = new Set(["void", "Nil", "bool", "int", "float", "String", "StringName", "NodePath"]);
const methodBindPtrcallMaxArgs = 14;
const methodBindPtrcallValueTypes = new Set([
  "Variant",
  "Array",
  "Dictionary",
  "Callable",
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
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "RID",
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
]);
const nativeUtilityPtrcallAllowlist = new Set([
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sqrt",
  "fmod",
  "fposmod",
  "posmod",
  "floorf",
  "floori",
  "ceilf",
  "ceili",
  "roundf",
  "roundi",
  "absf",
  "absi",
  "signf",
  "signi",
  "snappedf",
  "snappedi",
  "pow",
  "log",
  "exp",
  "is_nan",
  "is_inf",
  "is_equal_approx",
  "is_zero_approx",
  "is_finite",
  "ease",
  "step_decimals",
  "lerpf",
  "cubic_interpolate",
  "cubic_interpolate_angle",
  "cubic_interpolate_in_time",
  "cubic_interpolate_angle_in_time",
  "bezier_interpolate",
  "bezier_derivative",
  "angle_difference",
  "lerp_angle",
  "inverse_lerp",
  "remap",
  "smoothstep",
  "move_toward",
  "rotate_toward",
  "deg_to_rad",
  "rad_to_deg",
  "linear_to_db",
  "db_to_linear",
  "wrapi",
  "wrapf",
  "maxi",
  "maxf",
  "mini",
  "minf",
  "clampi",
  "clampf",
  "nearest_po2",
  "pingpong",
  "randi",
  "randf",
  "randi_range",
  "randf_range",
  "randfn",
  "seed",
]);
const classByName = new Map(registry.classes.map((cls) => [cls.name, cls]));
const nativeVariantMathUtilityAllowlist = new Set([
  "floor",
  "ceil",
  "round",
  "abs",
  "sign",
  "snapped",
  "lerp",
  "wrap",
  "clamp",
]);
const nativeVariantQueryUtilityAllowlist = new Set([
  "typeof",
  "type_convert",
  "var_to_str",
  "str_to_var",
  "hash",
]);
const nativePackedOrRidUtilityAllowlist = new Set([
  "rand_from_seed",
  "var_to_bytes",
  "bytes_to_var",
  "var_to_bytes_with_objects",
  "bytes_to_var_with_objects",
  "rid_from_int64",
]);
const nativeObjectUtilityAllowlist = new Set([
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
const objectSemanticVariantReturnMethods = new Set([
  "WeakRef.get_ref",
]);

function structuredDictionaryContextType(context) {
  if (!context) return undefined;
  if (context.kind === "property") {
    return structuredDictionarySchema.memberTypes.get(`property:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-return") {
    return structuredDictionarySchema.memberTypes.get(`method:return:${context.className}.${context.memberName}`);
  }
  if (context.kind === "method-arg") {
    return structuredDictionarySchema.argumentTypes.get(
      `method:arg:${context.className}.${context.memberName}.${context.argName}`,
    );
  }
  if (context.kind === "signal-arg") {
    return structuredDictionarySchema.memberTypes.get(
      `signal:arg:${context.className}.${context.memberName}.${context.argName}`,
    );
  }
  return undefined;
}

function normalizeTypedArrayElementType(type) {
  const normalized = String(type || "Variant").trim();
  const separator = normalized.indexOf(":");
  if (separator < 0) return normalized || "Variant";
  const className = normalized.slice(separator + 1).trim();
  if (className) return className;
  const codeText = normalized.slice(0, separator).split("/")[0];
  const code = Number.parseInt(codeText, 10);
  return godotVariantTypeByCode.get(code) || "Variant";
}

function typedArrayElementType(type) {
  const normalized = String(type || "");
  if (!/^typedarray::/i.test(normalized)) return null;
  return normalizeTypedArrayElementType(normalized.slice("typedarray::".length));
}

function hasStructuredTypedArrayContext(context) {
  const structuredType = structuredDictionaryContextType(context);
  return typeof structuredType === "string" && /^GodotArray<Godot[A-Za-z0-9]+Dictionary>$/.test(structuredType);
}

function isTypedArrayContainerType(type, context) {
  const elementType = typedArrayElementType(type);
  if (elementType === null) return false;
  if (elementType === "Array" || elementType === "Variant") return false;
  if (elementType === "Dictionary") return hasStructuredTypedArrayContext(context);
  return isTypedType(elementType);
}

function typeFromEntry(entry) {
  return typeof entry === "object" && entry !== null ? entry.type : entry;
}

function contextFromEntry(entry) {
  return typeof entry === "object" && entry !== null ? entry.context : undefined;
}

function isTypedEntry(entry) {
  return isTypedType(typeFromEntry(entry), contextFromEntry(entry));
}

function genericTypeReason(entry) {
  const type = typeFromEntry(entry);
  const elementType = typedArrayElementType(type);
  if (elementType !== null) return `typedarray-element:${elementType}`;
  return type || "unknown";
}

function methodSignatureEntries(cls, method) {
  return [
    {
      type: method.returnType,
      context: { kind: "method-return", className: cls.name, memberName: method.name },
    },
    ...(method.arguments || []).map((arg) => ({
      type: arg.type,
      context: { kind: "method-arg", className: cls.name, memberName: method.name, argName: arg.name },
    })),
  ];
}

function propertyTypeEntry(cls, property) {
  return {
    type: property.type,
    context: { kind: "property", className: cls.name, memberName: property.name },
  };
}

function signalArgumentEntries(cls, signal) {
  return (signal.arguments || []).map((arg) => ({
    type: arg.type,
    context: { kind: "signal-arg", className: cls.name, memberName: signal.name, argName: arg.name },
  }));
}

function hasTypedArrayContainerEntry(entries) {
  return entries.some((entry) => typedArrayElementType(typeFromEntry(entry)) !== null);
}

function isTypedArrayAbiMethod(cls, method) {
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || method.isVirtual || method.is_virtual) {
    return false;
  }
  const entries = methodSignatureEntries(cls, method);
  return hasTypedArrayContainerEntry(entries) && entries.every(isTypedEntry);
}

function isTypedType(type, context) {
  if (!type) return true;
  if (typedTypes.has(type)) return true;
  if (packedArrayTypes.has(type)) return true;
  if (isIntegerLikeGodotFlagType(type)) return true;
  if (godotClasses.has(type)) return true;
  if (/^typedarray::/i.test(type)) return isTypedArrayContainerType(type, context);
  if (/^(Array|Dictionary|Variant|Callable|Signal|Packed)/.test(type)) return false;
  return false;
}

function memberSignatureTypes(method) {
  return [method.returnType, ...method.arguments.map((arg) => arg.type)];
}

function methodSignatureKey(method) {
  const returnType = method.returnType || "void";
  const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
  return `method:${returnType}(${argumentTypes.join(",")})`;
}

function genericReason(prefix, types) {
  const missing = types
    .filter((entry) => !isTypedEntry(entry))
    .map(genericTypeReason);
  return `${prefix}:${missing.join(",") || "unknown"}`;
}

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
  return /^enum::/.test(String(type || ""));
}

function isBitfieldType(type) {
  return /^bitfield::/.test(String(type || ""));
}

function isIntegerLikeGodotFlagType(type) {
  return isEnumType(type) || isBitfieldType(type);
}

function isCallableVariantSlotType(type) {
  return String(type || "") === "Callable";
}

function hasCallableVariantSlotSignature(method) {
  return memberSignatureTypes(method).some(isCallableVariantSlotType);
}

function isNativeDirectArgumentType(type) {
  if (isCallableVariantSlotType(type)) {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    (nativeDirectValueTypes.has(type) || godotClasses.has(type)) &&
    !isUnsafeNativeDirectType(type)
  );
}

function isNativeDirectReturnType(type) {
  if (isCallableVariantSlotType(type)) {
    return true;
  }
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    type === "void" ||
    ((nativeDirectValueTypes.has(type) || godotClasses.has(type)) && !isUnsafeNativeDirectType(type))
  );
}

function isNativeDirectPropertyType(type) {
  if (isIntegerLikeGodotFlagType(type)) {
    return true;
  }
  return (
    (nativeDirectValueTypes.has(type) || godotClasses.has(type)) &&
    !isUnsafeNativeDirectType(type)
  );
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

function isSafeAccessorMethod(method) {
  return (
    method &&
    !method.name.startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual
  );
}

function isIntegerAbiCompatibleType(a, b) {
  if (a === b) return true;
  return (a === "int" && isIntegerLikeGodotFlagType(b)) || (isIntegerLikeGodotFlagType(a) && b === "int");
}

function isStringLikeAbiType(type) {
  return type === "String" || type === "StringName" || type === "NodePath";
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
  return godotClasses.has(String(type || ""));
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

function hasNativeDirectPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const setter = methodsByName.get(propertySetterName(property));
  const getterOk =
    isSafeAccessorMethod(getter) &&
    (getter.arguments || []).length === 0 &&
    isIntegerAbiCompatibleType(getter.returnType, property.type);
  const setterOk =
    isSafeAccessorMethod(setter) &&
    (setter.arguments || []).length === 1 &&
    isIntegerAbiCompatibleType((setter.arguments || [])[0].type, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil");
  return getterOk && setterOk;
}

function isIgnorablePropertySetterReturnType(type) {
  return type === "enum::Error" || type === "bool";
}

function hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type) || Number.isInteger(property.index)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const setter = methodsByName.get(propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  return (
    isSafeAccessorMethod(getter) &&
    isSafeAccessorMethod(setter) &&
    (getter.arguments || []).length === 0 &&
    setterArgs.length === 1 &&
    isIntegerAbiCompatibleType(getter.returnType, property.type) &&
    isIntegerAbiCompatibleType(setterArgs[0].type, property.type) &&
    isIgnorablePropertySetterReturnType(setter.returnType)
  );
}

function hasNativeDirectCompatiblePropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const setter = methodsByName.get(propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter) || setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getter.returnType;
  const setterValueType = setterArgs[0].type;
  if (getterReturnType === property.type && setterValueType === property.type) {
    return false;
  }
  return (
    (getter.arguments || []).length === 0 &&
    getterReturnType === setterValueType &&
    isStringLikeAbiType(getterReturnType) &&
    isStringLikeAbiType(setterValueType) &&
    isStringLikeAbiType(property.type) &&
    isAccessorAbiCompatibleType(getterReturnType, property.type) &&
    isAccessorAbiCompatibleType(setterValueType, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  );
}

function hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property) {
  if (Number.isInteger(property.index) || !isObjectClassType(property.type)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const setter = methodsByName.get(propertySetterName(property));
  const setterArgs = setter?.arguments || [];
  if (!isSafeAccessorMethod(getter) || !isSafeAccessorMethod(setter) || setterArgs.length !== 1) {
    return false;
  }
  const getterReturnType = getter.returnType;
  const setterValueType = setterArgs[0].type;
  return (
    (getter.arguments || []).length === 0 &&
    getterReturnType === setterValueType &&
    isObjectClassType(getterReturnType) &&
    isObjectClassType(setterValueType) &&
    isClassInheritanceCompatible(getterReturnType, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil")
  );
}

function hasNativeDirectReadonlyPropertyAccessorProof(cls, property) {
  if (Number.isInteger(property.index) || !isReadonlyProperty(property)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const getterReturnType = getter?.returnType;
  return (
    isSafeAccessorMethod(getter) &&
    (getter.arguments || []).length === 0 &&
    isNativeDirectPropertyType(getterReturnType) &&
    isReadonlyAccessorAbiCompatibleType(getterReturnType, property.type)
  );
}

function isIndexedAccessorIndexType(type) {
  return type === "int" || isIntegerLikeGodotFlagType(type);
}

function hasNativeDirectIndexedPropertyAccessorProof(cls, property) {
  if (!isNativeDirectPropertyType(property.type) || !Number.isInteger(property.index)) {
    return false;
  }
  const methodsByName = new Map((cls.methods || []).map((method) => [method.name, method]));
  const getter = methodsByName.get(propertyGetterName(property));
  const setter = methodsByName.get(propertySetterName(property));
  const getterArgs = getter?.arguments || [];
  const setterArgs = setter?.arguments || [];
  const getterOk =
    isSafeAccessorMethod(getter) &&
    getterArgs.length === 1 &&
    isIndexedAccessorIndexType(getterArgs[0].type) &&
    isIntegerAbiCompatibleType(getter.returnType, property.type);
  const setterOk =
    isSafeAccessorMethod(setter) &&
    setterArgs.length === 2 &&
    isIndexedAccessorIndexType(setterArgs[0].type) &&
    isIntegerAbiCompatibleType(setterArgs[1].type, property.type) &&
    (setter.returnType === "void" || setter.returnType === "Nil");
  return getterOk && setterOk;
}

function isNativeUtilityType(type) {
  const normalized = String(type || "void");
  return nativeUtilityValueTypes.has(normalized) && !isUnsafeNativeDirectType(normalized);
}

function utilitySignatureTypes(fn) {
  return [fn.returnType, ...fn.arguments.map((arg) => arg.type)];
}

function utilityRejectionReason(fn) {
  if (fn.isVararg || fn.is_vararg) return "requires-generic-variant-types-or-vararg:vararg";
  return genericReason("requires-generic-variant-types-or-vararg", utilitySignatureTypes(fn));
}

function isNativeVariantMathUtility(fn) {
  return (
    nativeVariantMathUtilityAllowlist.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    fn.returnType === "Variant" &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => arg.type === "Variant")
  );
}

function isNativeVariantQueryUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int", "String"]);
  const safeReturnTypes = new Set(["Variant", "int", "String"]);
  return (
    nativeVariantQueryUtilityAllowlist.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativePackedOrRidUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int", "PackedByteArray"]);
  const safeReturnTypes = new Set(["Variant", "PackedByteArray", "PackedInt64Array", "RID"]);
  return (
    nativePackedOrRidUtilityAllowlist.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativeObjectUtility(fn) {
  const safeArgumentTypes = new Set(["Variant", "int"]);
  const safeReturnTypes = new Set(["Variant", "Object", "bool"]);
  return (
    nativeObjectUtilityAllowlist.has(fn.name) &&
    !fn.isVararg &&
    !fn.is_vararg &&
    safeReturnTypes.has(fn.returnType) &&
    (fn.arguments || []).every((arg) => safeArgumentTypes.has(arg.type))
  );
}

function isNativeVarargUtility(fn) {
  const safeReturnTypes = new Set(["Variant", "String", "void", "Nil"]);
  return (
    nativeVarargUtilityAllowlist.has(fn.name) &&
    (fn.isVararg || fn.is_vararg) &&
    safeReturnTypes.has(fn.returnType || "void") &&
    (fn.arguments || []).length > 0 &&
    (fn.arguments || []).every((arg) => arg.type === "Variant")
  );
}

function isManualNativeDirectArgumentType(type) {
  return isNativeDirectArgumentType(type) || (godotClasses.has(type) && !isUnsafeNativeDirectType(type));
}

function isManualNativeDirectReturnType(type) {
  return isNativeDirectReturnType(type) || (godotClasses.has(type) && !isUnsafeNativeDirectType(type));
}

function isNativeDirectMethod(method, member) {
  if (nativeDirectMethodAllowlist.has(member)) {
    return (
      !method.isVararg &&
      !method.is_vararg &&
      method.arguments.every((arg) => isManualNativeDirectArgumentType(arg.type)) &&
      isManualNativeDirectReturnType(method.returnType)
    );
  }
  if (method.name.startsWith("_") || method.isVararg || method.is_vararg || method.isVirtual || method.is_virtual) {
    return false;
  }
  return method.arguments.every((arg) => isNativeDirectArgumentType(arg.type)) && isNativeDirectReturnType(method.returnType);
}

function nativeDirectRejectionReason(method) {
  if (method.name.startsWith("_")) return "requires-generic-variant-types:virtual-or-underscore-method";
  if (method.isVararg || method.is_vararg) return "requires-generic-variant-types:vararg";
  if (method.isVirtual || method.is_virtual) return "requires-generic-variant-types:virtual-method";
  return genericReason("requires-native-direct-safety-proof", memberSignatureTypes(method));
}

function isMethodBindPtrcallReturnType(type) {
  const normalized = String(type || "void");
  return (
    normalized === "void" ||
    normalized === "Nil" ||
    methodBindPtrcallValueTypes.has(normalized) ||
    isMethodBindPtrcallObjectType(normalized)
  );
}

function isMethodBindPtrcallArgumentType(type) {
  const normalized = String(type || "");
  return (
    methodBindPtrcallValueTypes.has(normalized) ||
    isMethodBindPtrcallObjectType(normalized) ||
    isMethodBindPtrcallEnumType(normalized)
  );
}

function isMethodBindPtrcallObjectType(type) {
  return godotClasses.has(String(type || ""));
}

function isMethodBindPtrcallEnumType(type) {
  return /^enum::/.test(String(type || ""));
}

function isMethodBindSignatureFamilyCandidate(method, member) {
  const args = method.arguments || [];
  return (
    !objectSemanticVariantReturnMethods.has(member) &&
    !method.name.startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual &&
    args.length <= methodBindPtrcallMaxArgs &&
    isMethodBindPtrcallReturnType(method.returnType) &&
    args.every((arg) => isMethodBindPtrcallArgumentType(arg.type))
  );
}

const typedFastPathMembers = [];
const genericVariantMembers = [];
const nativeDirectCallMembers = [];
const nativeDirectPropertyMembers = [];
const ptrcallCandidates = [];
const methodBindSignatureFamilyCandidates = [];
const methodBindVariantCallCandidates = [];
const utilityFastPathFunctions = [];
const utilityGenericVariantFunctions = [];
const utilityPtrcallCandidates = [];
const unsupportedMembers = [];

for (const cls of registry.classes) {
  for (const method of cls.methods) {
    const member = `${cls.name}.${method.name}`;
    const entries = methodSignatureEntries(cls, method);
    const objectSemanticVariantReturn = objectSemanticVariantReturnMethods.has(member);
    const directSafe = isNativeDirectMethod(method, member);
    if (objectSemanticVariantReturn) {
      typedFastPathMembers.push({ member, kind: "method", reason: "object-semantic-variant-return" });
      nativeDirectCallMembers.push({ member, kind: "method", reason: "object-semantic-variant-return" });
    } else if (directSafe) {
      const callableVariantSlotSignature = hasCallableVariantSlotSignature(method);
      typedFastPathMembers.push({
        member,
        kind: "method",
        reason: callableVariantSlotSignature
          ? "callable-variant-slot-signature-is-static"
          : "all-argument-and-return-types-are-static",
      });
      nativeDirectCallMembers.push({
        member,
        kind: "method",
        reason: callableVariantSlotSignature
          ? "native-direct-callable-variant-slot-method-call"
          : "native-direct-method-call",
      });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "method", reason: "profile-hot-member" });
    } else if (isTypedArrayAbiMethod(cls, method)) {
      typedFastPathMembers.push({ member, kind: "method", reason: "typedarray-container-signature-is-static" });
    } else {
      const reason = entries.every(isTypedEntry)
        ? nativeDirectRejectionReason(method)
        : genericReason("requires-generic-variant-types", entries);
      genericVariantMembers.push({ member, kind: "method", reason });
    }
    const signatureKey = methodSignatureKey(method);
    if (isMethodBindSignatureFamilyCandidate(method, member)) {
      const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
      methodBindSignatureFamilyCandidates.push({
        member,
        kind: "method",
        reason: "methodbind-signature-family",
        signatureKey,
        returnType: method.returnType || "void",
        argumentTypes,
        argumentCount: argumentTypes.length,
      });
    }
    if (
      (method.isVararg || method.is_vararg) &&
      !method.name.startsWith("_") &&
      !method.isVirtual &&
      !method.is_virtual
    ) {
      methodBindVariantCallCandidates.push({
        member,
        kind: "method",
        reason: "methodbind-variant-call-vararg",
        signatureKey: `${signatureKey.replace(/\)$/, "")},...)`,
        variantCall: true,
      });
    }
  }

  for (const property of cls.properties) {
    const member = `${cls.name}.${property.name}`;
    const entry = propertyTypeEntry(cls, property);
    const accessorProof = hasNativeDirectPropertyAccessorProof(cls, property);
    const indexedAccessorProof = hasNativeDirectIndexedPropertyAccessorProof(cls, property);
    const compatibleAccessorProof = hasNativeDirectCompatiblePropertyAccessorProof(cls, property);
    const objectCovariantAccessorProof = hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property);
    const readonlyAccessorProof = hasNativeDirectReadonlyPropertyAccessorProof(cls, property);
    const setterReturnIgnoredAccessorProof = hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property);
    if (
      nativeDirectPropertyAllowlist.has(member) ||
      accessorProof ||
      indexedAccessorProof ||
      compatibleAccessorProof ||
      objectCovariantAccessorProof ||
      readonlyAccessorProof ||
      setterReturnIgnoredAccessorProof
    ) {
      typedFastPathMembers.push({ member, kind: "property", reason: "property-type-is-static" });
      nativeDirectPropertyMembers.push({
        member,
        kind: "property",
        reason: indexedAccessorProof
          ? "native-direct-indexed-property-accessor-proof"
          : objectCovariantAccessorProof
            ? "native-direct-object-covariant-property-accessor-proof"
            : compatibleAccessorProof
              ? "native-direct-compatible-property-accessor-proof"
              : accessorProof
                ? "native-direct-property-accessor-proof"
                : readonlyAccessorProof
                  ? "native-direct-readonly-property-accessor-proof"
                  : setterReturnIgnoredAccessorProof
                    ? "native-direct-setter-return-ignored-property-accessor-proof"
                    : "native-direct-property-accessor",
      });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "property", reason: "profile-hot-member" });
    } else if (typedArrayElementType(property.type) !== null && isTypedEntry(entry)) {
      typedFastPathMembers.push({ member, kind: "property", reason: "typedarray-container-property-is-static" });
    } else {
      const reason = isTypedEntry(entry)
        ? "requires-native-direct-safety-proof:property-accessor"
        : genericReason("requires-generic-variant-type", [entry]);
      genericVariantMembers.push({ member, kind: "property", reason });
    }
  }

  for (const signal of cls.signals) {
    const member = `${cls.name}.${signal.name}`;
    const argumentEntries = signalArgumentEntries(cls, signal);
    if (argumentEntries.every(isTypedEntry)) {
      typedFastPathMembers.push({ member, kind: "signal", reason: "signal-argument-types-are-static" });
    } else {
      genericVariantMembers.push({ member, kind: "signal", reason: genericReason("signal-requires-generic-variant-arguments", argumentEntries) });
    }
  }
}

for (const fn of registry.utilityFunctions || []) {
  const isStaticUtility =
    !fn.isVararg &&
    !fn.is_vararg &&
    isNativeUtilityType(fn.returnType) &&
    (fn.arguments || []).every((arg) => isNativeUtilityType(arg.type));
  const isVariantMathUtility = isNativeVariantMathUtility(fn);
  const isVariantQueryUtility = isNativeVariantQueryUtility(fn);
  const isPackedOrRidUtility = isNativePackedOrRidUtility(fn);
  const isObjectUtility = isNativeObjectUtility(fn);
  const isVarargUtility = isNativeVarargUtility(fn);
  if (isStaticUtility || isVariantMathUtility || isVariantQueryUtility || isPackedOrRidUtility || isObjectUtility || isVarargUtility) {
    const reason = isVariantMathUtility
      ? "utility-signature-is-variant-math"
      : isVariantQueryUtility
        ? "utility-signature-is-variant-query"
        : isPackedOrRidUtility
          ? "utility-signature-is-packed-or-rid"
          : isObjectUtility
            ? "utility-signature-is-object-lifecycle"
            : isVarargUtility
              ? "utility-signature-is-vararg"
              : "utility-signature-is-static";
    utilityFastPathFunctions.push({ function: fn.name, kind: "utility", reason });
    if (nativeUtilityPtrcallAllowlist.has(fn.name) || isVariantMathUtility || isVariantQueryUtility || isPackedOrRidUtility || isObjectUtility || isVarargUtility) {
      utilityPtrcallCandidates.push({ function: fn.name, kind: "utility", reason });
    }
  } else {
    utilityGenericVariantFunctions.push({
      function: fn.name,
      kind: "utility",
      reason: utilityRejectionReason(fn),
    });
  }
}

const report = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  totalMembers: typedFastPathMembers.length + genericVariantMembers.length + unsupportedMembers.length,
  typedFastPathMembers,
  genericVariantMembers,
  nativeDirectCallMembers,
  nativeDirectPropertyMembers,
  ptrcallCandidates,
  profilePtrcallCandidates: ptrcallCandidates,
  methodBindSignatureFamilyMaxArgs: methodBindPtrcallMaxArgs,
  methodBindExtendedArgSignatureFamilyCandidates: methodBindSignatureFamilyCandidates.filter((item) =>
    item.argumentCount >= 4 && item.argumentCount <= methodBindPtrcallMaxArgs).length,
  methodBindSignatureFamilyCandidates,
  methodBindVariantCallCandidates,
  utilityFastPathFunctions,
  utilityGenericVariantFunctions,
  utilityPtrcallCandidates,
  unsupportedMembers,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Typed fast path report generated: ${path.relative(root, outputPath)}`);
