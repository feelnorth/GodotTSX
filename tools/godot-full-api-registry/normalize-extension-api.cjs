"use strict";

function normalizeType(value) {
  if (!value) {
    return "void";
  }
  if (typeof value === "string") {
    return value;
  }
  return value.type || value.name || "Variant";
}

function normalizeArguments(args) {
  return (Array.isArray(args) ? args : []).map((arg, index) => {
    const normalized = {
      name: arg.name || `arg${index}`,
      type: normalizeType(arg.type),
      defaultValue: Object.hasOwn(arg, "default_value") ? String(arg.default_value) : null,
    };
    if (Object.hasOwn(arg, "meta")) {
      normalized.meta = String(arg.meta);
    }
    return normalized;
  });
}

function normalizeReturn(method) {
  const value = method.return_value || method.return_type ||
    method.returnValue || method.returnType;
  const normalized = {
    returnType: normalizeType(value),
  };
  if (value && typeof value === "object" && Object.hasOwn(value, "meta")) {
    normalized.returnMeta = String(value.meta);
  }
  return normalized;
}

function normalizeConstructors(constructors) {
  return (Array.isArray(constructors) ? constructors : []).map((constructor, index) => ({
    index: Number.isInteger(constructor.index) ? constructor.index : index,
    arguments: normalizeArguments(constructor.arguments),
  }));
}

function normalizeEnum(enumDef) {
  return {
    name: enumDef.name,
    isBitfield: Boolean(enumDef.is_bitfield || enumDef.isBitfield),
    values: (enumDef.values || []).map((value) => ({
      name: value.name,
      value: value.value,
    })),
  };
}

function normalizeConstant(constant) {
  return {
    name: constant.name,
    type: normalizeType(constant.type),
    value: Object.hasOwn(constant, "value") ? constant.value : null,
  };
}

function normalizeUtilityFunction(fn) {
  return {
    name: fn.name,
    ...normalizeReturn(fn),
    category: fn.category || "general",
    arguments: normalizeArguments(fn.arguments),
    isVararg: Boolean(fn.is_vararg || fn.isVararg),
    hash: fn.hash || null,
  };
}

function normalizeBuiltinClass(cls) {
  return {
    name: cls.name,
    constructors: normalizeConstructors(cls.constructors),
    members: (cls.members || []).map((member) => ({
      name: member.name,
      type: normalizeType(member.type),
    })),
    constants: (cls.constants || []).map(normalizeConstant),
    enums: (cls.enums || []).map(normalizeEnum),
    methods: (cls.methods || []).map((method) => ({
      name: method.name,
      ...normalizeReturn(method),
      arguments: normalizeArguments(method.arguments),
      isConst: Boolean(method.is_const || method.isConst),
      isStatic: Boolean(method.is_static || method.isStatic),
      isVararg: Boolean(method.is_vararg || method.isVararg),
      hash: method.hash || null,
    })),
  };
}

function normalizeClass(cls) {
  return {
    name: cls.name,
    inherits: cls.inherits || null,
    apiType: cls.api_type || cls.apiType || "core",
    isAbstract: Boolean(cls.is_abstract || cls.isAbstract),
    isInstantiable: cls.is_instantiable !== false,
    isRefcounted: Boolean(cls.is_refcounted || cls.isRefcounted),
    methods: (cls.methods || []).map((method) => ({
      name: method.name,
      ...normalizeReturn(method),
      arguments: normalizeArguments(method.arguments),
      isConst: Boolean(method.is_const || method.isConst),
      isVararg: Boolean(method.is_vararg || method.isVararg),
      isStatic: Boolean(method.is_static || method.isStatic),
      isVirtual: Boolean(method.is_virtual || method.isVirtual),
      hash: method.hash || null,
    })),
    properties: (cls.properties || []).map((property) => ({
      name: property.name,
      type: normalizeType(property.type),
      getter: property.getter || property.getter_name || null,
      setter: property.setter || property.setter_name || null,
      index: Number.isInteger(property.index) ? property.index : null,
      usage: property.usage || null,
    })),
    signals: (cls.signals || []).map((signal) => ({
      name: signal.name,
      arguments: normalizeArguments(signal.arguments),
    })),
    enums: (cls.enums || []).map(normalizeEnum),
    constants: (cls.constants || []).map(normalizeConstant),
  };
}

module.exports = {
  normalizeBuiltinClass,
  normalizeClass,
  normalizeConstant,
  normalizeEnum,
  normalizeType,
  normalizeUtilityFunction,
};
