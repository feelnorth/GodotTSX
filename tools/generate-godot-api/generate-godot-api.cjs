const fs = require("fs");
const path = require("path");

class GeneratorError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "GeneratorError";
    this.details = details;
  }
}

function failGenerator(message, details) {
  const error = {
    errorCode: "godot_api_generator_error",
    message,
    details,
  };
  console.error(JSON.stringify(error, null, 2));
  process.exit(1);
}

function ensureArray(value, field, className) {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new GeneratorError(`Invalid ${field}`, { className, field });
  }
  return value;
}

const [, , inputPath, outputPath, exposurePathArg] = process.argv;

if (!inputPath || !outputPath) {
  console.error("Usage: node tools/generate-godot-api/generate-godot-api.cjs <extension-api.json> <output.ts> [exposure.json]");
  process.exit(1);
}

try {
const api = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const sourceClasses = Array.isArray(api.classes) ? api.classes : [];
const sourceSingletons = Array.isArray(api.singletons) ? api.singletons : [];
const classByName = new Map(sourceClasses.map(cls => [cls.name, cls]));
const exposure = readExposureConfig(exposurePathArg);
const exposureClasses = exposure?.classes ? new Set(exposure.classes) : null;
const classes = sourceClasses.filter(isClassExposed);
const singletons = sourceSingletons.filter(singleton => isSingletonExposed(singleton));

const TYPESCRIPT_RESERVED_IDENTIFIERS = new Set([
  "abstract",
  "any",
  "arguments",
  "as",
  "asserts",
  "async",
  "await",
  "bigint",
  "boolean",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "constructor",
  "continue",
  "debugger",
  "declare",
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
  "from",
  "function",
  "get",
  "global",
  "if",
  "implements",
  "import",
  "in",
  "infer",
  "instanceof",
  "interface",
  "is",
  "keyof",
  "let",
  "module",
  "namespace",
  "never",
  "new",
  "null",
  "number",
  "object",
  "of",
  "out",
  "override",
  "package",
  "private",
  "protected",
  "public",
  "readonly",
  "require",
  "return",
  "satisfies",
  "set",
  "static",
  "string",
  "super",
  "switch",
  "symbol",
  "this",
  "throw",
  "true",
  "try",
  "type",
  "typeof",
  "undefined",
  "unique",
  "unknown",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

function sanitizeIdentifier(name, fallback = "value") {
  const raw = name === undefined || name === null || name === "" ? fallback : String(name);
  let cleaned = sanitizeNamePart(raw, fallback);
  if (TYPESCRIPT_RESERVED_IDENTIFIERS.has(cleaned)) {
    cleaned = `${cleaned}Value`;
  }
  return cleaned;
}

function sanitizeNamePart(name, fallback = "value") {
  const raw = name === undefined || name === null || name === "" ? fallback : String(name);
  let cleaned = raw.replace(/[^a-zA-Z0-9_$]/g, "_");
  if (!cleaned) {
    cleaned = fallback;
  }
  if (!/^[a-zA-Z_$]/.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

function uniqueIdentifier(name, usedNames, fallback = "value") {
  const base = sanitizeIdentifier(name, fallback);
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

function camelFromSanitized(identifier) {
  return identifier.replace(/_+([a-zA-Z0-9_$])/g, (_, c) => c.toUpperCase());
}

function methodName(name) {
  const raw = String(name);
  const sanitized = sanitizeNamePart(raw);
  if (raw.startsWith("_")) {
    const body = sanitized.replace(/^_+/, "");
    const camelBody = camelFromSanitized(body);
    return camelBody ? `private${camelBody[0].toUpperCase()}${camelBody.slice(1)}` : "privateMethod";
  }
  return camelFromSanitized(sanitized);
}

function pascalName(name) {
  const camel = methodName(name);
  return camel[0].toUpperCase() + camel.slice(1);
}

function readExposureConfig(explicitPath) {
  const exposurePath = explicitPath || path.join(__dirname, "commercial-api.exposure.json");
  if (!fs.existsSync(exposurePath)) {
    return null;
  }
  const config = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
  return {
    classes: Array.isArray(config.classes) ? config.classes.map(String) : null,
    includeInherits: config.includeInherits !== false,
    includeSignals: config.includeSignals !== false,
    includeEnums: config.includeEnums !== false,
    includeProperties: config.includeProperties !== false,
    includeMethods: config.includeMethods !== false,
    includeSingletons: Array.isArray(config.includeSingletons) ? config.includeSingletons.map(String) : null,
    excludeClasses: new Set(Array.isArray(config.excludeClasses) ? config.excludeClasses.map(String) : []),
    naming: {
      classSuffix: String(config.naming?.classSuffix ?? "Api"),
    },
  };
}

function isClassExposed(cls) {
  if (exposure?.excludeClasses?.has(cls.name)) {
    return false;
  }
  if (!exposureClasses) {
    return true;
  }
  return exposureClasses.has(cls.name);
}

function isSingletonExposed(singleton) {
  const includeSingletons = exposure?.includeSingletons;
  if (!includeSingletons) {
    return true;
  }
  return includeSingletons.includes(singleton.name);
}

function isKnownClassType(godotType) {
  if (!classByName.has(godotType)) {
    return false;
  }
  return classes.some(cls => cls.name === godotType);
}

function generatedApiClassName(godotName) {
  return `${sanitizeIdentifier(godotName)}${exposure?.naming?.classSuffix ?? "Api"}`;
}

function classInherits(godotName, expectedBase) {
  let current = classByName.get(godotName);
  while (current) {
    if (current.name === expectedBase || current.inherits === expectedBase) {
      return true;
    }
    current = current.inherits ? classByName.get(current.inherits) : null;
  }
  return false;
}

function classKindFor(cls) {
  if (classInherits(cls.name, "Resource")) {
    return "resource";
  }
  if (classInherits(cls.name, "Node")) {
    return "node";
  }
  return "object";
}

function tsType(godotType, position = "value") {
  switch (godotType) {
    case "void":
      return "void";
    case "bool":
      return "boolean";
    case "int":
    case "float":
      return "number";
    case "String":
    case "StringName":
    case "NodePath":
      return "string";
    case "Vector2":
      return "GodotVector2";
    case "Vector2i":
      return "GodotVector2i";
    case "Vector3":
      return "GodotVector3";
    case "Vector3i":
      return "GodotVector3i";
    case "Vector4":
      return "GodotVector4";
    case "Vector4i":
      return "GodotVector4i";
    case "Rect2":
      return "GodotRect2";
    case "Rect2i":
      return "GodotRect2i";
    case "Color":
      return "GodotColor";
    case "Quaternion":
      return "GodotQuaternion";
    case "Array":
      return position === "argument" ? "readonly GodotVariantInput[]" : "readonly GodotVariant[]";
    case "Dictionary":
      return position === "argument" ? "{ readonly [key: string]: GodotVariantInput }" : "{ readonly [key: string]: GodotVariant }";
    default:
      if (isKnownClassType(godotType)) {
        return position === "argument" ? "GodotPapiObjectProxy | ObjectRef | GodotObjectHandle" : generatedApiClassName(godotType);
      }
      return "GodotVariant";
  }
}

function collectInheritedItems(cls, field) {
  const chain = [];
  let current = cls;
  while (current) {
    chain.unshift(current);
    current = current.inherits ? classByName.get(current.inherits) : null;
  }

  const byName = new Map();
  for (const chainItem of chain) {
    for (const item of ensureArray(chainItem[field], field, chainItem.name)) {
      byName.set(item.name, item);
    }
  }
  return [...byName.values()];
}

function collectExposedItems(cls, field) {
  if (field === "properties" && exposure?.includeProperties === false) {
    return [];
  }
  if (field === "methods" && exposure?.includeMethods === false) {
    return [];
  }
  if (field === "signals" && exposure?.includeSignals === false) {
    return [];
  }
  if (field === "enums" && exposure?.includeEnums === false) {
    return [];
  }
  if (exposure?.includeInherits === false) {
    return ensureArray(cls[field], field, cls.name);
  }
  return collectInheritedItems(cls, field);
}

function methodNamesFor(items, prefix = "") {
  return items.map(item => `${prefix}${pascalName(item.name)}`);
}

const BASE_RESERVED_METHODS = [
  "handle",
  "className",
  "toVariant",
  "set",
  "get",
  "call",
  "setProperty",
  "getProperty",
  "callMethod",
  "connect",
  "connectRef",
  "signal",
  "release",
  "isValid",
];

function hasDefaultValue(arg) {
  return Boolean(arg.default_value !== undefined || arg.has_default_value);
}

function emitConstructor(className) {
  return [
    `  constructor(client: GodotApiClient, handle: string, className: string) {`,
    `    super(client, handle, className);`,
    `  }`,
  ].join("\n");
}

function emitProperty(prop, reservedNames) {
  const name = sanitizeIdentifier(prop.name);
  const getterName = reservedNames.has(name) ? `${name}Property` : name;
  const propKey = JSON.stringify(prop.name);
  const setterName = `set${pascalName(prop.name)}`;
  const getterMethodName = `get${pascalName(prop.name)}`;
  const lines = [];
  if (isKnownClassType(prop.type)) {
    lines.push(
      `  get ${getterName}(): Promise<${tsType(prop.type)}> {`,
      `    return this.get<GodotObjectHandle>(${propKey}).then(ref => wrapGeneratedObjectRef<${tsType(prop.type)}>(this.client, ref));`,
      "  }",
    );
  } else {
    lines.push(
      `  get ${getterName}(): Promise<${tsType(prop.type)}> {`,
      `    return this.get<${tsType(prop.type)}>(${propKey});`,
      "  }",
    );
  }
  if (!reservedNames.has(getterMethodName)) {
    if (isKnownClassType(prop.type)) {
      lines.push(
        `  ${getterMethodName}(): Promise<${tsType(prop.type)}> {`,
        `    return this.get<GodotObjectHandle>(${propKey}).then(ref => wrapGeneratedObjectRef<${tsType(prop.type)}>(this.client, ref));`,
        "  }",
      );
    } else {
      lines.push(
        `  ${getterMethodName}(): Promise<${tsType(prop.type)}> {`,
        `    return this.get<${tsType(prop.type)}>(${propKey});`,
        "  }",
      );
    }
  }
  lines.push(
    `  set${pascalName(prop.name)}Property(value: ${tsType(prop.type, "argument")}): Promise<void> {`,
    `    return this.set(${propKey}, toGeneratedPapiArg(value));`,
    "  }",
  );
  if (!reservedNames.has(setterName)) {
    lines.push(
      `  ${setterName}(value: ${tsType(prop.type, "argument")}): Promise<void> {`,
      `    return this.set(${propKey}, toGeneratedPapiArg(value));`,
      "  }",
    );
  }
  return lines.join("\n");
}

function emitMethod(method) {
  const name = `call${pascalName(method.name)}`;
  const args = Array.isArray(method.arguments) ? method.arguments : [];
  const usedArgNames = new Set();
  const generatedArgs = args.map((arg, index) => ({
    source: arg,
    localName: uniqueIdentifier(arg.name || `arg${index}`, usedArgNames, `arg${index}`),
  }));
  const params = generatedArgs
    .map(({ source, localName }) => {
      const optional = hasDefaultValue(source) ? "?" : "";
      return `${localName}${optional}: ${tsType(source.type, "argument")}`;
    })
    .join(", ");
  const returnGodotType = method.return_value?.type ?? "void";
  const returnType = tsType(returnGodotType);
  const bodyReturnType = returnType === "void" ? "void" : returnType;
  const lines = [`  ${name}(${params}): Promise<${bodyReturnType}> {`, "    const callArgs: GodotVariantInput[] = [];"];
  for (const { source, localName } of generatedArgs) {
    if (hasDefaultValue(source)) {
      lines.push(`    if (${localName} !== undefined) {`);
      lines.push(`      callArgs.push(toGeneratedPapiArg(${localName}));`);
      lines.push("    }");
    } else {
      lines.push(`    callArgs.push(toGeneratedPapiArg(${localName}));`);
    }
  }
  if (returnGodotType === "void") {
    lines.push(`    return this.call(${JSON.stringify(method.name)}, callArgs).then(() => undefined);`);
  } else if (isKnownClassType(returnGodotType)) {
    lines.push(`    return this.call<GodotObjectHandle>(${JSON.stringify(method.name)}, callArgs).then(ref => wrapGeneratedObjectRef<${returnType}>(this.client, ref));`);
  } else {
    lines.push(`    return this.call<${returnType}>(${JSON.stringify(method.name)}, callArgs);`);
  }
  lines.push("  }");
  return lines.join("\n");
}

function emitSignal(signal) {
  const name = `on${pascalName(signal.name)}`;
  return [
    `  ${name}(callback: GodotSignalCallback): Promise<SignalConnection> {`,
    `    return this.connectRef(${JSON.stringify(signal.name)}, callback);`,
    "  }",
  ].join("\n");
}

function emitClassDefinition(cls, properties, methods, signals) {
  return {
    className: cls.name,
    superClassName: cls.inherits,
    kind: classKindFor(cls),
    properties: properties.map(prop => ({
      name: prop.name,
      godotName: prop.name,
      type: prop.type,
      readOnly: Boolean(prop.read_only),
    })),
    methods: methods.map(method => ({
      name: methodName(method.name),
      godotName: method.name,
      returnType: method.return_value?.type ?? "void",
      argumentTypes: (method.arguments ?? []).map(arg => arg.type ?? "Variant"),
    })),
    signals: signals.map(signal => ({
      name: methodName(signal.name),
      godotName: signal.name,
      argumentTypes: (signal.arguments ?? []).map(arg => arg.type ?? "Variant"),
    })),
  };
}

function enumMetadata(item) {
  return {
    name: item.name,
    values: (item.values ?? []).map(value => ({
      name: value.name,
      value: value.value,
    })),
  };
}

function facadeClassMetadata(cls, properties, methods, signals, enums) {
  return {
    className: cls.name,
    inherits: cls.inherits ?? null,
    kind: classKindFor(cls),
    methods: methods.map(method => method.name),
    properties: properties.map(prop => prop.name),
    signals: signals.map(signal => signal.name),
    enums: enums.map(enumMetadata),
  };
}

function inheritanceChainFor(cls) {
  const chain = [];
  let current = cls;
  const seen = new Set();
  while (current && !seen.has(current.name)) {
    chain.push(current.name);
    seen.add(current.name);
    current = current.inherits ? classByName.get(current.inherits) : null;
  }
  return chain;
}

const lines = [];
lines.push("/* Auto-generated by tools/generate-godot-api/generate-godot-api.cjs. */");
lines.push("/* eslint-disable */");
lines.push("import { GodotApiClient, GodotColor, GodotObjectHandle, GodotQuaternion, GodotRect2, GodotRect2i, GodotSignalCallback, GodotVariant, GodotVariantInput, GodotVector2, GodotVector2i, GodotVector3, GodotVector3i, GodotVector4, GodotVector4i, ObjectRef, SignalConnection } from \"../godot-api.js\";");
lines.push("import { GodotPapiObjectProxy, GodotPapiRuntime, type GodotPapiClassDefinition } from \"../puerts-style-runtime.js\";");
lines.push("");

const registry = [];
const classDefinitions = [];
const facadeClassRegistry = {};
const inheritanceRegistry = {};
const coverage = {
  generatedBy: "generate-godot-api",
  exposedClassCount: 0,
  sourceClassCount: sourceClasses.length,
  nodeClassCount: 0,
  resourceClassCount: 0,
  signalCount: 0,
  methodCount: 0,
  propertyCount: 0,
  classes: sourceClasses.length,
  singletons: singletons.length,
  generatedClasses: 0,
  generatedProperties: 0,
  generatedMethods: 0,
  generatedSignals: 0,
  generatedSingletonAccessors: 0,
};

for (const cls of classes) {
  const className = generatedApiClassName(cls.name);
  const properties = collectExposedItems(cls, "properties");
  const methods = collectExposedItems(cls, "methods");
  const signals = collectExposedItems(cls, "signals");
  const enums = collectExposedItems(cls, "enums");
  const classKind = classKindFor(cls);
  coverage.exposedClassCount += 1;
  if (classKind === "node") {
    coverage.nodeClassCount += 1;
  } else if (classKind === "resource") {
    coverage.resourceClassCount += 1;
  }
  coverage.propertyCount += properties.length;
  coverage.methodCount += methods.length;
  coverage.signalCount += signals.length;
  coverage.generatedClasses += 1;
  coverage.generatedProperties += properties.length;
  coverage.generatedMethods += methods.length;
  coverage.generatedSignals += signals.length;
  const reservedNames = new Set([
    ...BASE_RESERVED_METHODS,
    ...methodNamesFor(methods, "call"),
    ...methodNamesFor(signals, "on"),
  ]);
  registry.push([cls.name, className]);
  classDefinitions.push(emitClassDefinition(cls, properties, methods, signals));
  facadeClassRegistry[cls.name] = facadeClassMetadata(cls, properties, methods, signals, enums);
  if (exposure?.includeInherits !== false) {
    inheritanceRegistry[cls.name] = inheritanceChainFor(cls);
  }
  lines.push(`export class ${className} extends ObjectRef {`);
  lines.push(emitConstructor(className));
  for (const prop of properties) {
    lines.push(emitProperty(prop, reservedNames));
  }
  for (const method of methods) {
    lines.push(emitMethod(method));
  }
  for (const signal of signals) {
    lines.push(emitSignal(signal));
  }
  lines.push("}");
  lines.push("");
}

lines.push("export const GODOT_GENERATED_PAPI_CLASS_DEFINITIONS: readonly GodotPapiClassDefinition[] =");
lines.push(`${JSON.stringify(classDefinitions, null, 2)};`);
lines.push("");
lines.push("export const GeneratedGodotClassRegistry =");
lines.push(`${JSON.stringify(facadeClassRegistry, null, 2)} as const;`);
lines.push("");
lines.push("export const GeneratedGodotInheritanceRegistry =");
lines.push(`${JSON.stringify(inheritanceRegistry, null, 2)} as const;`);
lines.push("");
lines.push("type GeneratedPapiConstructor = new (client: GodotApiClient, handle: string, className: string) => ObjectRef;");
lines.push("");
lines.push("export const GODOT_GENERATED_CLASS_REGISTRY = {");
for (const [godotName, className] of registry) {
  lines.push(`  ${JSON.stringify(godotName)}: ${className},`);
}
lines.push("} as const;");
lines.push("");

lines.push("export const GODOT_GENERATED_SINGLETONS = {");
for (const singleton of singletons) {
  lines.push(`  ${JSON.stringify(singleton.name)}: ${JSON.stringify(singleton.type)},`);
}
lines.push("} as const;");
lines.push("");

lines.push("export function registerGeneratedGodotClasses(runtime: GodotPapiRuntime): void {");
lines.push("  for (const definition of GODOT_GENERATED_PAPI_CLASS_DEFINITIONS) {");
lines.push("    if (!runtime.classRegistry.has(definition.className)) {");
lines.push("      runtime.defineClass(definition);");
lines.push("    }");
lines.push("  }");
lines.push("}");
lines.push("");

lines.push("export function wrapGeneratedPapiObject<TRef extends ObjectRef = ObjectRef>(");
lines.push("  runtime: GodotPapiRuntime,");
lines.push("  value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle,");
lines.push("): TRef {");
lines.push("  const ref = value instanceof GodotPapiObjectProxy ? value.ref : value;");
lines.push("  return wrapGeneratedObjectRef<TRef>(runtime.client, ref);");
lines.push("}");
lines.push("");
lines.push("export function wrapGeneratedObjectRef<TRef extends ObjectRef = ObjectRef>(");
lines.push("  client: GodotApiClient,");
lines.push("  value: ObjectRef | GodotObjectHandle,");
lines.push("): TRef {");
lines.push("  const handle = value.handle;");
lines.push("  const className = value.className ?? \"Object\";");
lines.push("  const ApiClass = GODOT_GENERATED_CLASS_REGISTRY[className as keyof typeof GODOT_GENERATED_CLASS_REGISTRY] as GeneratedPapiConstructor | undefined;");
lines.push("  if (!ApiClass) {");
lines.push("    return value instanceof ObjectRef ? value as TRef : new ObjectRef(client, handle, className) as TRef;");
lines.push("  }");
lines.push("  return new ApiClass(client, handle, className) as TRef;");
lines.push("}");
lines.push("");

lines.push("function toGeneratedPapiArg(value: GodotVariantInput | ObjectRef | GodotPapiObjectProxy): GodotVariantInput {");
lines.push("  return value instanceof ObjectRef || value instanceof GodotPapiObjectProxy ? value.toVariant() : value;");
lines.push("}");
lines.push("");

lines.push("export class GeneratedGodotApi {");
lines.push("  constructor(private readonly runtime: GodotPapiRuntime) {");
lines.push("    registerGeneratedGodotClasses(runtime);");
lines.push("  }");
lines.push("  getNode(path: string): Promise<NodeApi> {");
lines.push("    return this.runtime.getNode(path, \"Node\").then(ref => wrapGeneratedPapiObject<NodeApi>(this.runtime, ref));");
lines.push("  }");
for (const [godotName, className] of registry) {
  const cls = classByName.get(godotName);
  const kind = classKindFor(cls);
  if (kind === "node") {
    lines.push(`  create${sanitizeIdentifier(godotName)}(): Promise<${className}> {`);
    lines.push(`    return this.runtime.createObject(${JSON.stringify(godotName)}).then(ref => wrapGeneratedPapiObject<${className}>(this.runtime, ref));`);
    lines.push("  }");
  } else if (kind === "resource") {
    lines.push(`  load${sanitizeIdentifier(godotName)}(resourcePath: string): Promise<${className}> {`);
    lines.push(`    return this.runtime.loadResource(resourcePath, ${JSON.stringify(godotName)}).then(ref => wrapGeneratedPapiObject<${className}>(this.runtime, ref));`);
    lines.push("  }");
  }
}
for (const singleton of singletons) {
  const singletonName = sanitizeIdentifier(singleton.name);
  const singletonType = singleton.type ?? singleton.name;
  const singletonClass = registry.some(([godotName]) => godotName === singletonType) ? generatedApiClassName(singletonType) : "GodotPapiObjectProxy";
  lines.push(`  get${pascalName(singletonName)}(): Promise<${singletonClass}> {`);
  if (registry.some(([godotName]) => godotName === singletonType)) {
    lines.push(`    return this.runtime.getSingleton(${JSON.stringify(singleton.name)}, ${JSON.stringify(singletonType)}).then(ref => wrapGeneratedPapiObject<${singletonClass}>(this.runtime, ref));`);
  } else {
    lines.push(`    return this.runtime.getSingleton(${JSON.stringify(singleton.name)}, ${JSON.stringify(singletonType)});`);
  }
  lines.push("  }");
  coverage.generatedSingletonAccessors += 1;
}
lines.push("}");

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${lines.join("\n")}\n`);
fs.writeFileSync(
  path.join(path.dirname(outputPath), "godot.generated.coverage.json"),
  `${JSON.stringify(coverage, null, 2)}\n`,
);
console.log(`Generated ${outputPath} from ${inputPath}`);
} catch (error) {
  if (error instanceof GeneratorError) {
    failGenerator(error.message, error.details);
  }
  throw error;
}
