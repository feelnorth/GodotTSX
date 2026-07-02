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
  return (Array.isArray(args) ? args : []).map((arg, index) => ({
    name: arg.name || `arg${index}`,
    type: normalizeType(arg.type),
    defaultValue: Object.hasOwn(arg, "default_value") ? String(arg.default_value) : null,
  }));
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
      returnType: normalizeType(method.return_value || method.return_type || method.returnValue),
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
      usage: property.usage || null,
    })),
    signals: (cls.signals || []).map((signal) => ({
      name: signal.name,
      arguments: normalizeArguments(signal.arguments),
    })),
    enums: cls.enums || [],
    constants: cls.constants || [],
  };
}

module.exports = { normalizeClass, normalizeType };
