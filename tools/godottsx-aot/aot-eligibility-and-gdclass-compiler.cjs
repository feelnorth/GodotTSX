"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createTsProgramForProject, projectAuthoringMetadata } = require("../godottsx-script-metadata/project-typescript.cjs");
const { hooks } = require("../godottsx-script-metadata/gdclass-lifecycle.cjs");
const { parseTsAuthoringScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");
const {
  createShuffledEngineSlotCollector,
  buildTs2CppV2ContainersPreambleCpp,
  countSourceLines,
  evaluateStaticEnumDeclaration,
  evaluateStaticTopLevelConst,
  VECTOR_STATIC_CONST_CODE,
  tryCompileStructMethodCall,
} = require("./ts2cpp-v2-extensions.cjs");

let cachedGodotRegistry = null;
let cachedGodotRegistryRoot = "";

function camelToSnakeCase(name) {
  return String(name || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

function fnv1a64BigInt(text) {
  const bytes = Buffer.from(String(text || ""), "utf8");
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }
  return hash;
}

function formatHexU64(bigVal) {
  return `0x${(BigInt(bigVal) & 0xffffffffffffffffn).toString(16).padStart(16, "0")}ull`;
}

function formatHexU32(u32Val) {
  return `0x${(u32Val >>> 0).toString(16).padStart(8, "0")}u`;
}

function loadTypeScriptCompiler(repoRoot) {
  const candidates = [
    repoRoot ? path.join(repoRoot, "node_modules/typescript") : "",
    "typescript",
  ].filter(Boolean);
  for (const cand of candidates) {
    try {
      return require(cand);
    } catch {
      // try next
    }
  }
  throw new Error("未找到 TypeScript 编译器依赖（node_modules/typescript）。");
}

function loadGodotApiRegistry(repoRoot) {
  const resolvedRoot = path.resolve(repoRoot || path.join(__dirname, "../.."));
  if (cachedGodotRegistry && cachedGodotRegistryRoot === resolvedRoot) {
    return cachedGodotRegistry;
  }
  const regPath = path.join(resolvedRoot, ".generated/godot-full-api-registry/godot-full-api-registry.json");
  const classMap = new Map();
  const singletonSet = new Set(["Input", "Time", "OS", "Engine", "ProjectSettings", "ResourceLoader", "DisplayServer", "RenderingServer", "PhysicsServer3D", "PhysicsServer2D", "AudioServer"]);
  if (fs.existsSync(regPath)) {
    const parsed = JSON.parse(fs.readFileSync(regPath, "utf8"));
    for (const cls of parsed.classes || []) {
      const methodsBySnake = new Map();
      const methodsByCamel = new Map();
      for (const m of cls.methods || []) {
        const method = { ...m, declaringClass: cls.name };
        methodsBySnake.set(m.name, method);
        const camel = m.name.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
        if (!methodsByCamel.has(camel)) {
          methodsByCamel.set(camel, method);
        }
      }
      const propsBySnake = new Map();
      const propsByCamel = new Map();
      for (const p of cls.properties || []) {
        propsBySnake.set(p.name, p);
        const camel = p.name.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
        if (!propsByCamel.has(camel)) {
          propsByCamel.set(camel, p);
        }
      }
      classMap.set(cls.name, {
        name: cls.name,
        inherits: cls.inherits || "",
        isInstantiable: Boolean(cls.isInstantiable),
        isRefcounted: Boolean(cls.isRefcounted),
        methodsBySnake,
        methodsByCamel,
        propsBySnake,
        propsByCamel,
      });
    }
    for (const s of parsed.singletons || []) {
      if (s && s.name) singletonSet.add(s.name);
    }
  }

  function lookupPropertyMeta(className, propName) {
    let cur = className;
    const snakeGuess = camelToSnakeCase(propName);
    while (cur && classMap.has(cur)) {
      const info = classMap.get(cur);
      if (info.propsByCamel.has(propName)) return info.propsByCamel.get(propName);
      if (info.propsBySnake.has(propName)) return info.propsBySnake.get(propName);
      if (info.propsBySnake.has(snakeGuess)) return info.propsBySnake.get(snakeGuess);
      cur = info.inherits;
    }
    return { name: snakeGuess, type: "" };
  }

  function lookupMethodMeta(className, methodName) {
    let cur = className;
    const snakeGuess = camelToSnakeCase(methodName);
    while (cur && classMap.has(cur)) {
      const info = classMap.get(cur);
      if (info.methodsByCamel.has(methodName)) return info.methodsByCamel.get(methodName);
      if (info.methodsBySnake.has(methodName)) return info.methodsBySnake.get(methodName);
      if (info.methodsBySnake.has(snakeGuess)) return info.methodsBySnake.get(snakeGuess);
      cur = info.inherits;
    }
    return { name: snakeGuess, returnType: "" };
  }

  cachedGodotRegistry = {
    classMap,
    singletonSet,
    isGodotClass: (name) => classMap.has(name),
    lookupPropertyMeta,
    lookupMethodMeta,
  };
  cachedGodotRegistryRoot = resolvedRoot;
  return cachedGodotRegistry;
}

const VALUE_STRUCT_TYPES = new Set(["Vector2", "Vector3", "Vector4", "Color"]);

function isDefaultBundleGdClassMetadata(meta) {
  if (!meta || !meta.className) return false;
  const mp = String(meta.bundleManifestPath || "").trim();
  return !mp || mp === "res://bundle/godottsx.bundle.json" || mp === "res://_r/core_data.pak";
}

function makeDiagnostic(ts, sf, relPath, node, code, reason, suggestion) {
  const pos = node ? sf.getLineAndCharacterOfPosition(node.getStart(sf)) : { line: 0, character: 0 };
  let snippet = "";
  if (node) {
    snippet = node.getText(sf).replace(/\s+/g, " ").trim();
    if (snippet.length > 96) snippet = `${snippet.slice(0, 93)}...`;
  }
  return {
    file: relPath,
    line: pos.line + 1,
    column: pos.character + 1,
    code,
    snippet,
    reason,
    suggestion,
  };
}

// 比较 TypeChecker 符号，避免同名函数、局部遮蔽或导入别名误触发晋升。
function collectAotKernelUses(options, programInfo) {
  const { ts, projectDir, allTsFiles } = options;
  const uses = new Map();
  if (!allTsFiles.some(f => /parallelFor|runTaskAsync|godottsx/.test(f.sourceText))) return uses;
  const { program, checker } = programInfo || createTsProgramForProject(options);
  const resolve = symbol => symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  const files = new Map(allTsFiles.map(f => [
    program.getSourceFile(path.resolve(f.absPath || path.join(projectDir, f.relPath))), f.relPath.replace(/\\/g, "/"),
  ]));
  const dispatchers = new Set();
  for (const sf of files.keys()) {
    for (const stmt of sf?.statements || []) {
      if ((!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) || !stmt.moduleSpecifier) continue;
      if (!/^godottsx(?:\/|$)/.test(stmt.moduleSpecifier.text)) continue;
      const mod = checker.getSymbolAtLocation(stmt.moduleSpecifier);
      if (!mod) continue;
      for (const symbol of checker.getExportsOfModule(mod)) {
        if (["parallelFor", "runTaskAsync"].includes(symbol.name)) dispatchers.add(resolve(symbol));
      }
    }
  }
  if (!dispatchers.size) return uses;
  function resolveReference(expression, seen = new Set()) {
    const node = ts.skipOuterExpressions(expression);
    const symbol = resolve(checker.getSymbolAtLocation(node));
    const decl = symbol?.valueDeclaration;
    if (!decl || !ts.isVariableDeclaration(decl) || !(decl.parent.flags & ts.NodeFlags.Const) || !decl.initializer) return symbol;
    if (seen.has(decl)) return undefined;
    seen.add(decl);
    return resolveReference(decl.initializer, seen);
  }
  function visit(node) {
    if (ts.isCallExpression(node) && node.arguments.length && dispatchers.has(resolveReference(node.expression))) {
      const parameters = checker.getResolvedSignature(node)?.parameters;
      const index = parameters?.findIndex(parameter => parameter.name === "kernel") ?? -1;
      const argument = node.arguments[index];
      const kernel = argument && resolveReference(argument);
      const decl = kernel?.valueDeclaration;
      if (decl && ts.isFunctionDeclaration(decl) && decl.name && files.has(decl.getSourceFile())) {
        const file = files.get(decl.getSourceFile());
        if (!uses.has(file)) uses.set(file, new Set());
        uses.get(file).add(decl.name.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const sf of files.keys()) if (sf) visit(sf);
  return uses;
}

function mapRegistryTypeToKind(rawType, registry) {
  const t = String(rawType || "").trim().replace(/^enum::[^.]+\./, "int").replace(/^bitfield::[^.]+\./, "int");
  if (!t || t === "void") return { kind: "void" };
  if (t === "float" || t === "double" || t === "number") return { kind: "number" };
  if (t === "int" || t === "int64" || t === "int32" || t === "uint64" || t === "uint32") return { kind: "number", isInt: true };
  if (t === "bool" || t === "boolean") return { kind: "boolean" };
  if (t === "String" || t === "StringName" || t === "NodePath" || t === "string") return { kind: "string" };
  if (VALUE_STRUCT_TYPES.has(t)) return { kind: "struct", structName: t };
  if (registry.isGodotClass(t)) return { kind: "object", className: t };
  return null;
}

function classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode, exprOrDecl, staticEnv = null) {
  const knownEnums = staticEnv && staticEnv.enums ? staticEnv.enums : null;
  const knownUserClasses = staticEnv && staticEnv.userClasses ? staticEnv.userClasses : null;
  if (typeNode) {
    if (typeNode.kind === ts.SyntaxKind.AnyKeyword) return { dynamic: "显式 any 类型" };
    if (typeNode.kind === ts.SyntaxKind.UnknownKeyword) return { dynamic: "显式 unknown 动态类型" };
    if (typeNode.kind === ts.SyntaxKind.NumberKeyword) return { kind: "number" };
    if (typeNode.kind === ts.SyntaxKind.BooleanKeyword) return { kind: "boolean" };
    if (typeNode.kind === ts.SyntaxKind.StringKeyword) return { kind: "string" };
    if (typeNode.kind === ts.SyntaxKind.VoidKeyword) return { kind: "void" };
    if (ts.isUnionTypeNode(typeNode)) {
      const nonNull = typeNode.types.filter(
        (sub) =>
          sub.kind !== ts.SyntaxKind.NullKeyword &&
          sub.kind !== ts.SyntaxKind.UndefinedKeyword &&
          !(ts.isLiteralTypeNode(sub) && sub.literal.kind === ts.SyntaxKind.NullKeyword),
      );
      if (nonNull.length === 1) {
        const inner = classifyTsTypeNodeOrChecker(ts, checker, registry, nonNull[0], null, staticEnv);
        if (inner && (inner.kind === "object" || inner.kind === "user_class")) {
          return { ...inner, nullable: true };
        }
      }
      return { dynamic: `动态联合类型 (${typeNode.getText()})` };
    }
    if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
      const tn = typeNode.typeName.text;
      if (knownEnums && knownEnums.has(tn)) {
        return { kind: knownEnums.get(tn).valueKind };
      }
      if (knownUserClasses && knownUserClasses.has(tn)) {
        const ucls = knownUserClasses.get(tn);
        return { kind: "user_class", className: tn, cppStructName: ucls.cppStructName, classInfo: ucls };
      }
      if (tn === "Map" && typeNode.typeArguments && typeNode.typeArguments.length === 2) {
        const kDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.typeArguments[0], null, staticEnv);
        const vDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.typeArguments[1], null, staticEnv);
        if (
          kDesc &&
          !kDesc.dynamic &&
          (kDesc.kind === "string" || kDesc.kind === "number") &&
          vDesc &&
          !vDesc.dynamic &&
          vDesc.kind !== "void"
        ) {
          return { kind: "map", keyType: kDesc, valueType: vDesc };
        }
        return { dynamic: `包含动态键值类型的 Map (${typeNode.getText()})` };
      }
      if (tn === "Set" && typeNode.typeArguments && typeNode.typeArguments.length === 1) {
        const eDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.typeArguments[0], null, staticEnv);
        if (eDesc && !eDesc.dynamic && (eDesc.kind === "string" || eDesc.kind === "number")) {
          return { kind: "set", elementType: eDesc };
        }
        return { dynamic: `包含动态元素类型的 Set (${typeNode.getText()})` };
      }
      if (tn === "Record" || tn === "Partial" || tn === " Promise" || tn === "Promise" || tn === "Map" || tn === "Set") {
        return { dynamic: `动态引用或异步容器类型 ${tn}` };
      }
      if (VALUE_STRUCT_TYPES.has(tn)) {
        return { kind: "struct", structName: tn };
      }
      if (registry.isGodotClass(tn)) {
        return { kind: "object", className: tn };
      }
      if (tn === "Array" && typeNode.typeArguments && typeNode.typeArguments.length === 1) {
        const elem = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.typeArguments[0], null, staticEnv);
        if (
          elem &&
          !elem.dynamic &&
          ["number", "boolean", "string", "struct", "object", "user_class"].includes(elem.kind)
        ) {
          return { kind: "array", elementType: elem };
        }
        return { dynamic: `包含动态元素的数组 Array<${typeNode.typeArguments[0].getText()}>` };
      }
    }
    if (ts.isArrayTypeNode(typeNode)) {
      const elem = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.elementType, null, staticEnv);
      if (
        elem &&
        !elem.dynamic &&
        ["number", "boolean", "string", "struct", "object", "user_class"].includes(elem.kind)
      ) {
        return { kind: "array", elementType: elem };
      }
      return { dynamic: `包含动态元素的数组 ${typeNode.getText()}` };
    }
    if (ts.isTypeLiteralNode(typeNode)) {
      return { dynamic: "匿名内联对象字面量类型" };
    }
  }

  if (exprOrDecl && ts.isNewExpression(exprOrDecl) && ts.isIdentifier(exprOrDecl.expression)) {
    const ctorName = exprOrDecl.expression.text;
    if (VALUE_STRUCT_TYPES.has(ctorName)) return { kind: "struct", structName: ctorName };
    if (registry.isGodotClass(ctorName)) return { kind: "object", className: ctorName };
    if (ctorName === "GodotTypedApi") return { kind: "typed_api_token" };
    if (knownUserClasses && knownUserClasses.has(ctorName)) {
      const ucls = knownUserClasses.get(ctorName);
      return { kind: "user_class", className: ctorName, cppStructName: ucls.cppStructName, classInfo: ucls };
    }
    if (ctorName === "Map" && exprOrDecl.typeArguments && exprOrDecl.typeArguments.length === 2) {
      const kDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, exprOrDecl.typeArguments[0], null, staticEnv);
      const vDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, exprOrDecl.typeArguments[1], null, staticEnv);
      if (
        kDesc &&
        !kDesc.dynamic &&
        (kDesc.kind === "string" || kDesc.kind === "number") &&
        vDesc &&
        !vDesc.dynamic &&
        vDesc.kind !== "void"
      ) {
        return { kind: "map", keyType: kDesc, valueType: vDesc };
      }
    }
    if (ctorName === "Set" && exprOrDecl.typeArguments && exprOrDecl.typeArguments.length === 1) {
      const eDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, exprOrDecl.typeArguments[0], null, staticEnv);
      if (eDesc && !eDesc.dynamic && (eDesc.kind === "string" || eDesc.kind === "number")) {
        return { kind: "set", elementType: eDesc };
      }
    }
  }

  if (checker && exprOrDecl) {
    const t = checker.getTypeAtLocation(exprOrDecl);
    const flags = t.getFlags();
    if ((flags & ts.TypeFlags.Any) !== 0) {
      return { dynamic: "推导类型为 any" };
    }
    if ((flags & ts.TypeFlags.Unknown) !== 0) {
      return { dynamic: "推导类型为 unknown" };
    }
    if ((flags & ts.TypeFlags.NumberLike) !== 0) return { kind: "number" };
    if ((flags & ts.TypeFlags.BooleanLike) !== 0) return { kind: "boolean" };
    if ((flags & ts.TypeFlags.StringLike) !== 0) return { kind: "string" };
    if ((flags & ts.TypeFlags.VoidLike) !== 0) return { kind: "void" };

    const tStr = checker.typeToString(t).trim();
    if (tStr === "number") return { kind: "number" };
    if (tStr === "boolean") return { kind: "boolean" };
    if (tStr === "string") return { kind: "string" };
    if (knownEnums && knownEnums.has(tStr)) return { kind: knownEnums.get(tStr).valueKind };
    if (knownUserClasses && knownUserClasses.has(tStr)) {
      const ucls = knownUserClasses.get(tStr);
      return { kind: "user_class", className: tStr, cppStructName: ucls.cppStructName, classInfo: ucls };
    }
    if (VALUE_STRUCT_TYPES.has(tStr)) return { kind: "struct", structName: tStr };
    if (registry.isGodotClass(tStr)) return { kind: "object", className: tStr };
    const nullableMatch = /^([A-Za-z0-9_]+)\s*\|\s*(?:null|undefined)$/.exec(tStr) ||
      /^(?:null|undefined)\s*\|\s*([A-Za-z0-9_]+)$/.exec(tStr);
    if (nullableMatch) {
      if (registry.isGodotClass(nullableMatch[1])) {
        return { kind: "object", className: nullableMatch[1], nullable: true };
      }
      if (knownUserClasses && knownUserClasses.has(nullableMatch[1])) {
        const ucls = knownUserClasses.get(nullableMatch[1]);
        return { kind: "user_class", className: nullableMatch[1], cppStructName: ucls.cppStructName, classInfo: ucls, nullable: true };
      }
    }
    if (tStr === "number[]") return { kind: "array", elementType: { kind: "number" } };
    if (tStr === "boolean[]") return { kind: "array", elementType: { kind: "boolean" } };
    if (tStr === "string[]") return { kind: "array", elementType: { kind: "string" } };
  }

  return null;
}

function createCpp20ObfEmitter(seedBytes, constUnmaskKeyBigInt) {
  let state = (seedBytes.readUInt32LE(0) || 0x7f4a7c15) >>> 0;
  const nextU32 = () => {
    state ^= (state << 13) >>> 0;
    state ^= state >>> 17;
    state ^= (state << 5) >>> 0;
    return state >>> 0;
  };
  let idCounter = 0;
  const nextIdent = (prefix = "_g") => `${prefix}_${(idCounter++).toString(36)}_${(nextU32() & 0xffff).toString(16)}`;

  const helperDecls = [];
  const maskKey64 = BigInt.asUintN(64, constUnmaskKeyBigInt || 0x73a9d15be4c28f11n);

  function emitObfNumber(val) {
    const num = Number(val);
    const buf = Buffer.alloc(8);
    buf.writeDoubleLE(num, 0);
    const bits = buf.readBigUInt64LE(0);
    const salt = (BigInt(nextU32()) << 32n) | BigInt(nextU32());
    const masked = BigInt.asUintN(64, (bits ^ maskKey64 ^ salt));
    return `gtx_unmask_f64(${formatHexU64(masked)}, ${formatHexU64(salt)})`;
  }

  function emitObfInt64(val) {
    const big = BigInt.asUintN(64, BigInt(Math.trunc(Number(val) || 0)));
    const salt = (BigInt(nextU32()) << 32n) | BigInt(nextU32());
    const masked = BigInt.asUintN(64, (big ^ maskKey64 ^ salt));
    return `gtx_unmask_i64(${formatHexU64(masked)}, ${formatHexU64(salt)})`;
  }

  function emitObfString(strText) {
    const utf8 = Buffer.from(String(strText), "utf8");
    const n = utf8.length;
    if (n === 0) return "::godot::String()";
    const fnName = nextIdent("_str");
    const k0 = (nextU32() | 1) >>> 0;
    const k1 = (nextU32() | 5) >>> 0;
    const encBytes = [];
    let s = k0;
    for (let i = 0; i < n; i += 1) {
      s = (Math.imul(s, 0x85ebca6b) + k1 + i) >>> 0;
      const mask = ((s >>> 16) ^ (s >>> 7) ^ s) & 0xff;
      encBytes.push(`0x${((utf8[i] ^ mask) & 0xff).toString(16).padStart(2, "0")}`);
    }
    helperDecls.push(
      `static ::godot::String ${fnName}() noexcept {`,
      `  static constexpr uint8_t kEnc[${n}] = { ${encBytes.join(", ")} };`,
      `  char buf[${n + 1}];`,
      `  volatile uint32_t vs = ${formatHexU32(k0)};`,
      `  uint32_t s = vs;`,
      `  for (size_t i = 0; i < ${n}u; ++i) {`,
      `    s = static_cast<uint32_t>(uint64_t(s) * 0x85ebca6bu + ${formatHexU32(k1)} + uint64_t(i));`,
      `    const uint8_t m = static_cast<uint8_t>(((s >> 16u) ^ (s >> 7u) ^ s) & 0xffu);`,
      `    buf[i] = static_cast<char>(kEnc[i] ^ m);`,
      `  }`,
      `  buf[${n}] = '\\0';`,
      `  ::godot::String out = ::godot::String::utf8(buf, ${n});`,
      `  ::godot::godottsx_secure_zero_memory(buf, sizeof(buf));`,
      `  return out;`,
      `}`,
    );
    return `${fnName}()`;
  }

  function emitCachedObfStringName(strText) {
    const fnName = nextIdent("_sn");
    const strCall = emitObfString(strText);
    helperDecls.push(
      `static const ::godot::StringName &${fnName}() noexcept {`,
      `  static const ::godot::StringName s_sn(${strCall});`,
      `  return s_sn;`,
      `}`,
    );
    return `${fnName}()`;
  }

  return {
    nextU32,
    nextIdent,
    helperDecls,
    maskKey64,
    emitObfNumber,
    emitObfInt64,
    emitObfString,
    emitCachedObfStringName,
  };
}

function cppTypeForDescriptor(desc) {
  if (!desc || desc.kind === "void") return "void";
  if (desc.kind === "number") return "double";
  if (desc.kind === "boolean") return "bool";
  if (desc.kind === "string") return "::godot::String";
  if (desc.kind === "struct") return `::godot::${desc.structName}`;
  if (desc.kind === "object") return "GtxAotObj";
  if (desc.kind === "user_class") return `std::shared_ptr<${desc.cppStructName}>`;
  if (desc.kind === "map") return `GtxAotMap<${cppTypeForDescriptor(desc.keyType)}, ${cppTypeForDescriptor(desc.valueType)}>`;
  if (desc.kind === "set") return `GtxAotSet<${cppTypeForDescriptor(desc.elementType)}>`;
  if (desc.kind === "typed_api_token") return "int32_t";
  if (desc.kind === "array") {
    return `std::vector<${cppTypeForDescriptor(desc.elementType)}>`;
  }
  return "double";
}

/**
 * Inspects and attempts to compile a single @gdclass TypeScript file into obfuscated C++20.
 * Returns { eligible: true, classSpec } or { eligible: false, diagnostics: [...] }.
 */
function inspectAndCompileGdClassFile({
  ts,
  program,
  checker,
  registry,
  projectDir,
  fileInfo,
  sf,
  pureAotExportsByRelPath,
  helperModuleExportsByRelPath = new Map(),
  taintedRelPaths,
  obf,
  shuffleEngineSlots = false,
  slotCollector = null,
  helperModuleMode = false,
}) {
  const diagnostics = [];
  const relPath = String(fileInfo.relPath).replace(/\\/g, "/");
  let authoringMeta = null;
  if (!helperModuleMode) {
    try {
      authoringMeta = fileInfo.parsedMeta || parseTsAuthoringScriptMetadata(fileInfo.sourceText, { sourceFile: sf, checker });
    } catch {
      return { eligible: false, isGdClass: false, diagnostics: [] };
    }
    if (!authoringMeta || !authoringMeta.className) {
      return { eligible: false, isGdClass: false, diagnostics: [] };
    }
  }

  const importedPureAotFns = new Map(); // localName -> { relPath, exportName, entry }
  const localEnums = new Map(); // localName -> enumInfo
  const localConsts = new Map(); // localName -> { kind, value }
  const localUserClasses = new Map(); // localName -> userClassSpec
  const localFunctions = new Map(); // localName -> helperFnSpec
  const helperClassDecls = [];
  const helperFunctionDecls = [];
  const exportedEnums = new Map();
  const exportedConsts = new Map();
  const exportedUserClasses = new Map();
  const exportedFunctions = new Map();
  const staticEnv = { enums: localEnums, userClasses: localUserClasses, consts: localConsts };
  let targetClassDecl = null;

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      if (stmt.importClause && stmt.importClause.isTypeOnly) {
        continue;
      }
      const spec = ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : "";
      if (spec === "godottsx" || spec.startsWith("godottsx/")) {
        continue;
      }
      if (spec.startsWith(".")) {
        const fromDir = path.posix.dirname(relPath);
        let resolvedRel = path.posix.normalize(path.posix.join(fromDir, spec));
        if (resolvedRel.endsWith(".js")) resolvedRel = `${resolvedRel.slice(0, -3)}.ts`;
        else if (!resolvedRel.endsWith(".ts")) resolvedRel = `${resolvedRel}.ts`;
        if (taintedRelPaths.has(resolvedRel)) {
          diagnostics.push(
            makeDiagnostic(
              ts,
              sf,
              relPath,
              stmt,
              "TAINTED_DYNAMIC_IMPORT",
              `引用了包含动态语法的回退脚本 "${resolvedRel}"`,
              `建议为 "${resolvedRel}" 消除动态 any/反射写法以共同晋升 C++20，或改用 Godot 信号解耦`,
            ),
          );
          continue;
        }
        const aotMap = pureAotExportsByRelPath.get(resolvedRel);
        const helperMod = helperModuleExportsByRelPath.get(resolvedRel);
        if (!aotMap && !helperMod) {
          diagnostics.push(
            makeDiagnostic(
              ts,
              sf,
              relPath,
              stmt,
              "NON_AOT_MODULE_IMPORT",
              `引用的模块 "${resolvedRel}" 未晋升为 C++20 强类型模块`,
              `请确保被引用模块仅包含强类型函数、enum、常量或数据类`,
            ),
          );
          continue;
        }
        if (stmt.importClause && stmt.importClause.namedBindings && ts.isNamedImports(stmt.importClause.namedBindings)) {
          for (const el of stmt.importClause.namedBindings.elements) {
            if (el.isTypeOnly) continue;
            const origName = (el.propertyName || el.name).text;
            const localName = el.name.text;
            if (aotMap && aotMap.has(origName)) {
              importedPureAotFns.set(localName, aotMap.get(origName));
            } else if (helperMod && helperMod.enums.has(origName)) {
              localEnums.set(localName, helperMod.enums.get(origName));
            } else if (helperMod && helperMod.consts.has(origName)) {
              localConsts.set(localName, helperMod.consts.get(origName));
            } else if (helperMod && helperMod.userClasses.has(origName)) {
              localUserClasses.set(localName, helperMod.userClasses.get(origName));
            } else if (helperMod && helperMod.functions.has(origName)) {
              localFunctions.set(localName, helperMod.functions.get(origName));
            } else {
              diagnostics.push(
                makeDiagnostic(
                  ts,
                  sf,
                  relPath,
                  el,
                  "MISSING_AOT_EXPORT",
                  `在 "${resolvedRel}" 的 C++20 导出表中未找到符号 "${origName}"`,
                  `请确保 "${origName}" 为同步强类型 export function / enum / class / const`,
                ),
              );
            }
          }
        }
        continue;
      }
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          stmt,
          "EXTERNAL_NPM_IMPORT",
          `引用了外部动态包 "${spec}"`,
          `C++20 原生类不支持直接 import 第三方动态 JS/npm 包；可将核心逻辑抽离为强类型模块`,
        ),
      );
      continue;
    }

    if (ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isEmptyStatement(stmt)) {
      continue;
    }

    if (ts.isEnumDeclaration(stmt) && stmt.name) {
      const enumInfo = evaluateStaticEnumDeclaration(ts, stmt);
      if (!enumInfo) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, stmt, "DYNAMIC_ENUM_INITIALIZER", `枚举 "${stmt.name.text}" 含运行期动态或异构表达式`, "请使用纯数值或纯字符串常量枚举"),
        );
        continue;
      }
      localEnums.set(stmt.name.text, enumInfo);
      if ((ts.getCombinedModifierFlags(stmt) & ts.ModifierFlags.Export) !== 0) {
        exportedEnums.set(stmt.name.text, enumInfo);
      }
      continue;
    }

    if (ts.isVariableStatement(stmt) && (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0) {
      const isExp = (ts.getCombinedModifierFlags(stmt) & ts.ModifierFlags.Export) !== 0;
      let allStatic = true;
      for (const vDecl of stmt.declarationList.declarations) {
        const evalConst = evaluateStaticTopLevelConst(ts, vDecl, localEnums);
        if (!evalConst) {
          allStatic = false;
          diagnostics.push(
            makeDiagnostic(ts, sf, relPath, vDecl, "TOP_LEVEL_DYNAMIC_CONST", `顶层常量 "${vDecl.name.getText(sf)}" 非常量字面量`, "顶层常量请使用数值、字符串、布尔或枚举字面量，复杂对象请移入类字段"),
          );
        } else {
          localConsts.set(vDecl.name.text, evalConst);
          if (isExp) exportedConsts.set(vDecl.name.text, evalConst);
        }
      }
      if (allStatic) continue;
      continue;
    }

    if (!helperModuleMode && ts.isClassDeclaration(stmt) && stmt.name && stmt.name.text === authoringMeta.className) {
      targetClassDecl = stmt;
      continue;
    }

    if (ts.isClassDeclaration(stmt) && stmt.name) {
      if (stmt.heritageClauses && stmt.heritageClauses.some((h) => h.token === ts.SyntaxKind.ExtendsKeyword)) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, stmt, "UNSUPPORTED_HELPER_INHERITANCE", `辅助类 "${stmt.name.text}" 包含继承链`, "辅助数据类请保持无继承的扁平强类型 class"),
        );
        continue;
      }
      helperClassDecls.push(stmt);
      continue;
    }

    if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      const fMods = ts.getCombinedModifierFlags(stmt);
      if ((fMods & ts.ModifierFlags.Async) !== 0 || stmt.asteriskToken) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, stmt, "ASYNC_HELPER_FUNCTION", `辅助函数 "${stmt.name.text}" 为 async/generator`, "请使用同步强类型辅助函数"),
        );
        continue;
      }
      helperFunctionDecls.push(stmt);
      continue;
    }

    diagnostics.push(
      makeDiagnostic(
        ts,
        sf,
        relPath,
        stmt,
        "TOP_LEVEL_DYNAMIC_STATEMENT",
        `文件顶层包含非声明动态语句 (${ts.SyntaxKind[stmt.kind]})`,
        `请将状态与逻辑放入强类型类、枚举或同步辅助函数中`,
      ),
    );
  }

  if (!helperModuleMode && !targetClassDecl) {
    diagnostics.push(
      makeDiagnostic(
        ts,
        sf,
        relPath,
        sf,
        "GDCLASS_NOT_FOUND",
        `未找到与 @gdclass("${authoringMeta.className}") 匹配的类定义`,
        `请确保导出类名与 @gdclass 声明一致`,
      ),
    );
    return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
  }

  if (!helperModuleMode && (authoringMeta.lifecycle.includes("notification") || authoringMeta.eventCallbacks?.length || authoringMeta.hasInputHook)) {
    const callbacks = authoringMeta.eventCallbacks || [];
    diagnostics.push(makeDiagnostic(ts, sf, relPath, targetClassDecl,
      authoringMeta.lifecycle.includes("notification") ? "NOTIFICATION_REQUIRES_V8" : callbacks.length ? "EVENT_CALLBACK_REQUIRES_V8" : "INPUT_EVENT_REQUIRES_V8",
      authoringMeta.lifecycle.includes("notification") ? "_notification 需要引擎通知派发" : callbacks.length ? `事件回调 ${callbacks.join(", ")} 依赖 V8 运行时` : "本机 AOT vtable 尚未传递 InputEvent 包装对象",
      "保留 V8 事件派发"));
    return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
  }

  // Deep scan for dynamic constructs across the AST first so the developer gets ALL diagnostics in one build!
  const scanDynamicAst = (node) => {
    if (ts.isExpression(node) && !ts.isArrayLiteralExpression(node) && !ts.isDeclarationName(node) &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
        checker.isArrayType(checker.getTypeAtLocation(node))) {
      const parent = node.parent;
      const safeArrayPropOrCall = ts.isPropertyAccessExpression(parent) && parent.expression === node &&
        (parent.name.text === "length" ||
          (ts.isCallExpression(parent.parent) && parent.parent.expression === parent && (
            (parent.name.text === "push" && parent.parent.arguments.length === 1) ||
            (parent.name.text === "pop" && parent.parent.arguments.length === 0) ||
            (parent.name.text === "includes" && parent.parent.arguments.length === 1) ||
            (parent.name.text === "indexOf" && parent.parent.arguments.length === 1)
          )));
      const safeForOf = ts.isForOfStatement(parent) && parent.expression === node;
      if (!safeArrayPropOrCall && !safeForOf && !(ts.isElementAccessExpression(parent) && parent.expression === node)) {
        diagnostics.push(makeDiagnostic(ts, sf, relPath, node, "ARRAY_REFERENCE_SEMANTICS",
          "该数组可能被复制或产生别名", "保留 V8 的数组引用语义"));
      }
    }
    if (node.kind === ts.SyntaxKind.AnyKeyword || node.kind === ts.SyntaxKind.UnknownKeyword) {
      // Allow `declare signalName: unknown;` signal marker property when decorated with @gdsignal or unused at runtime
      const parent = node.parent;
      const isDeclaredAmbientProp =
        parent &&
        ts.isPropertyDeclaration(parent) &&
        (ts.getCombinedModifierFlags(parent) & ts.ModifierFlags.Ambient) !== 0;
      if (!isDeclaredAmbientProp) {
        diagnostics.push(
          makeDiagnostic(
            ts,
            sf,
            relPath,
            node,
            "DYNAMIC_TYPE_ANY_OR_UNKNOWN",
            `使用了动态类型关键字 ${node.getText(sf)}`,
            `请替换为明确静态类型（如 number、string、boolean、Vector3 或具体 Godot 节点类型）`,
          ),
        );
      }
    } else if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      if (node.typeName.text === "Record") {
        diagnostics.push(
          makeDiagnostic(
            ts,
            sf,
            relPath,
            node,
            "DYNAMIC_RECORD_DICTIONARY",
            `使用了动态键值字典类型 ${node.getText(sf)}`,
            `C++20 struct 需要编译期固定字段布局，请改用固定字段类或拆出外围动态逻辑`,
          ),
        );
      }
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          node,
          "DYNAMIC_IN_OPERATOR",
          `使用了 JS 动态属性探测运算符 "in" (${node.getText(sf)})`,
          `强类型 C++20 对象不支持运行期反射属性名，请改用明确布尔字段或可空引用判断`,
        ),
      );
    } else if (ts.isDeleteExpression(node)) {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          node,
          "DYNAMIC_DELETE_PROPERTY",
          `使用了动态属性删除 delete`,
          `请改为将强类型字段赋值为 null 或默认值`,
        ),
      );
    } else if (ts.isCallExpression(node)) {
      const calleeText = node.expression.getText(sf);
      if (
        calleeText === "eval" ||
        calleeText === "JSON.parse" ||
        calleeText.startsWith("Function.prototype.toString") ||
        calleeText.startsWith("Reflect.") ||
        calleeText.startsWith("Object.keys") ||
        calleeText.startsWith("Object.assign")
      ) {
        diagnostics.push(
          makeDiagnostic(
            ts,
            sf,
            relPath,
            node,
            "DYNAMIC_REFLECTION_OR_JSON_PARSE",
            `调用了依赖 V8 运行时反射或动态对象的接口 ${calleeText}`,
            `建议将动态 JSON/反射放在外围配置加载脚本，核心业务类接收解析后的强类型参数`,
          ),
        );
      }
    } else if (ts.isIdentifier(node) && node.text === "globalThis") {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          node,
          "DYNAMIC_GLOBAL_THIS_ACCESS",
          `直接访问了 JS 动态全局对象 globalThis`,
          `C++20 原生类不依赖 JS 全局对象，请改用类静态/成员字段或 Godot 单例`,
        ),
      );
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          node,
          "DYNAMIC_CLOSURE_EXPRESSION",
          `使用了动态闭包函数表达式`,
          `建议改写为类的私有强类型成员方法（private method），便于内联编译为 C++20 机器码`,
        ),
      );
    } else if (ts.isAwaitExpression(node)) {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          node,
          "ASYNC_AWAIT_DYNAMIC_PROMISE",
          `使用了依赖 V8 微任务队列的 async/await 语法`,
          `高频核心逻辑建议改为帧状态机或同步调用以进入零开销 C++20 机器码`,
        ),
      );
    }
    ts.forEachChild(node, scanDynamicAst);
  };
  for (const hCls of helperClassDecls) scanDynamicAst(hCls);
  for (const hFn of helperFunctionDecls) scanDynamicAst(hFn);
  if (targetClassDecl) scanDynamicAst(targetClassDecl);
  for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)]) {
    const start = d.start ?? 0;
    const pos = sf.getLineAndCharacterOfPosition(start);
    diagnostics.push({ file: relPath, line: pos.line + 1, column: pos.character + 1,
      code: "TS" + d.code, snippet: sf.text.slice(start, start + (d.length || 0)).slice(0, 96),
      reason: ts.flattenDiagnosticMessageText(d.messageText, "\n"), suggestion: "修正严格类型检查后再晋升" });
  }

  if (diagnostics.length > 0) {
    return { eligible: false, isGdClass: !helperModuleMode, authoringMeta, diagnostics };
  }

  // Pre-register same-file helper classes & helper functions so signatures can cross-reference each other!
  for (const hCls of helperClassDecls) {
    const uclsSpec = {
      className: hCls.name.text,
      cppStructName: obf.nextIdent("GtxUsrCls"),
      decl: hCls,
      fields: new Map(),
      methods: new Map(),
      ctorParams: [],
      ctorDecl: null,
      isExported: (ts.getCombinedModifierFlags(hCls) & ts.ModifierFlags.Export) !== 0,
    };
    localUserClasses.set(uclsSpec.className, uclsSpec);
    if (uclsSpec.isExported) exportedUserClasses.set(uclsSpec.className, uclsSpec);
  }

  for (const uclsSpec of localUserClasses.values()) {
    if (!uclsSpec.decl || uclsSpec.decl.getSourceFile() !== sf) continue; // imported from another helper module
    for (const m of uclsSpec.decl.members) {
      if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name)) {
        const fDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, m.type, m.initializer || m, staticEnv);
        if (!fDesc || fDesc.dynamic) {
          diagnostics.push(makeDiagnostic(ts, sf, relPath, m, "UNTYPED_HELPER_CLASS_FIELD", `辅助类 "${uclsSpec.className}" 字段 "${m.name.text}" 缺少静态类型`, "请标注明确静态类型"));
          continue;
        }
        uclsSpec.fields.set(m.name.text, { name: m.name.text, cppField: obf.nextIdent("_uf"), typeDesc: fDesc, initNode: m.initializer || null });
      } else if (ts.isConstructorDeclaration(m) && m.body) {
        uclsSpec.ctorDecl = m;
        for (const p of m.parameters) {
          if (!ts.isIdentifier(p.name) || p.dotDotDotToken) {
            diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "DYNAMIC_CTOR_PARAM", `辅助类 "${uclsSpec.className}" 构造函数含动态参数`, "请使用固定强类型参数"));
            continue;
          }
          const pDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, p.type, p.initializer || p, staticEnv);
          if (!pDesc || pDesc.dynamic) {
            diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "UNTYPED_CTOR_PARAM", `辅助类 "${uclsSpec.className}" 构造参数 "${p.name.text}" 缺少静态类型`, "请添加类型注解"));
            continue;
          }
          const isParamProp = (ts.getCombinedModifierFlags(p) & (ts.ModifierFlags.Public | ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Readonly)) !== 0;
          if (isParamProp && !uclsSpec.fields.has(p.name.text)) {
            uclsSpec.fields.set(p.name.text, { name: p.name.text, cppField: obf.nextIdent("_uf"), typeDesc: pDesc, initNode: null, fromCtorParam: p.name.text });
          }
          uclsSpec.ctorParams.push({ name: p.name.text, cppParam: obf.nextIdent("_cp"), typeDesc: pDesc, defaultNode: p.initializer || null, isParamProp });
        }
      } else if (ts.isMethodDeclaration(m) && m.body && ts.isIdentifier(m.name)) {
        const mMods = ts.getCombinedModifierFlags(m);
        if ((mMods & ts.ModifierFlags.Async) !== 0 || m.asteriskToken) {
          diagnostics.push(makeDiagnostic(ts, sf, relPath, m, "ASYNC_HELPER_METHOD", `辅助类方法 "${m.name.text}" 为 async/generator`, "请使用同步方法"));
          continue;
        }
        const mParams = [];
        for (const p of m.parameters) {
          if (!ts.isIdentifier(p.name) || p.dotDotDotToken) {
            diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "DYNAMIC_HELPER_PARAM", `方法 "${m.name.text}" 含解构或可变参数`, "请使用固定参数"));
            continue;
          }
          const pDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, p.type, p.initializer || p, staticEnv);
          if (!pDesc || pDesc.dynamic) {
            diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "UNTYPED_HELPER_PARAM", `方法 "${m.name.text}" 参数 "${p.name.text}" 缺少静态类型`, "请添加类型注解"));
            continue;
          }
          mParams.push({ name: p.name.text, cppParam: obf.nextIdent("_up"), typeDesc: pDesc, defaultNode: p.initializer || null });
        }
        let rDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, m.type, null, staticEnv);
        if (!rDesc) {
          const sig = checker.getSignatureFromDeclaration(m);
          const rtStr = sig ? checker.typeToString(checker.getReturnTypeOfSignature(sig)).trim() : "void";
          rDesc = (localEnums.has(rtStr) ? { kind: localEnums.get(rtStr).valueKind } : null) ||
            (localUserClasses.has(rtStr) ? { kind: "user_class", className: rtStr, cppStructName: localUserClasses.get(rtStr).cppStructName, classInfo: localUserClasses.get(rtStr) } : null) ||
            mapRegistryTypeToKind(rtStr, registry) || { kind: "void" };
        }
        if (rDesc.dynamic) {
          diagnostics.push(makeDiagnostic(ts, sf, relPath, m, "DYNAMIC_HELPER_RETURN", `辅助类方法 "${m.name.text}" 返回动态类型`, "请显式标注返回类型"));
          continue;
        }
        uclsSpec.methods.set(m.name.text, { name: m.name.text, cppMethod: obf.nextIdent("_um"), decl: m, params: mParams, returnDesc: rDesc });
      } else {
        diagnostics.push(makeDiagnostic(ts, sf, relPath, m, "UNSUPPORTED_HELPER_MEMBER", `辅助类 "${uclsSpec.className}" 含不支持成员`, "请使用标准字段、constructor 与同步方法"));
      }
    }
  }

  for (const hFn of helperFunctionDecls) {
    const fParams = [];
    for (const p of hFn.parameters) {
      if (!ts.isIdentifier(p.name) || p.dotDotDotToken) {
        diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "DYNAMIC_FUNCTION_PARAM", `函数 "${hFn.name.text}" 含解构或可变参数`, "请使用固定强类型参数"));
        continue;
      }
      const pDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, p.type, p.initializer || p, staticEnv);
      if (!pDesc || pDesc.dynamic) {
        diagnostics.push(makeDiagnostic(ts, sf, relPath, p, "UNTYPED_FUNCTION_PARAM", `函数 "${hFn.name.text}" 参数 "${p.name.text}" 缺少静态类型`, "请添加类型注解"));
        continue;
      }
      fParams.push({ name: p.name.text, cppParam: obf.nextIdent("_fp"), typeDesc: pDesc, defaultNode: p.initializer || null });
    }
    let rDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, hFn.type, null, staticEnv);
    if (!rDesc) {
      const sig = checker.getSignatureFromDeclaration(hFn);
      const rtStr = sig ? checker.typeToString(checker.getReturnTypeOfSignature(sig)).trim() : "void";
      rDesc = (localEnums.has(rtStr) ? { kind: localEnums.get(rtStr).valueKind } : null) ||
        (localUserClasses.has(rtStr) ? { kind: "user_class", className: rtStr, cppStructName: localUserClasses.get(rtStr).cppStructName, classInfo: localUserClasses.get(rtStr) } : null) ||
        mapRegistryTypeToKind(rtStr, registry) || { kind: "void" };
    }
    if (rDesc.dynamic) {
      diagnostics.push(makeDiagnostic(ts, sf, relPath, hFn, "DYNAMIC_FUNCTION_RETURN", `函数 "${hFn.name.text}" 返回动态类型`, "请添加明确返回类型"));
      continue;
    }
    const fnSpec = {
      name: hFn.name.text,
      cppFnName: obf.nextIdent("_hfn"),
      decl: hFn,
      params: fParams,
      returnDesc: rDesc,
      isExported: (ts.getCombinedModifierFlags(hFn) & ts.ModifierFlags.Export) !== 0,
    };
    localFunctions.set(fnSpec.name, fnSpec);
    if (fnSpec.isExported) exportedFunctions.set(fnSpec.name, fnSpec);
  }

  if (diagnostics.length > 0) {
    return { eligible: false, isGdClass: !helperModuleMode, authoringMeta, diagnostics };
  }

  // Collect fields & methods of targetClassDecl
  const fields = new Map(); // propName -> { name, cppField, typeDesc, initNode, isExport, exportMeta }
  const methods = new Map(); // methodName -> { name, cppMethod, decl, params, returnDesc, isPrivate }
  const exportMap = new Map(((authoringMeta && authoringMeta.exports) || []).map((e) => [e.name, e]));
  const signalMetaMap = new Map(((authoringMeta && authoringMeta.signals) || []).map((s) => [s.name, s]));
  const baseClassName = (authoringMeta && authoringMeta.baseType) || "Node";

  for (const member of (targetClassDecl ? targetClassDecl.members : [])) {
    if (ts.isPropertyDeclaration(member)) {
      if ((ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Ambient) !== 0) {
        continue; // e.g., `declare vaultComputed: unknown;`
      }
      if (!ts.isIdentifier(member.name)) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, member, "COMPUTED_CLASS_FIELD", "不支持计算属性名字段", "请使用固定标识符字段名"),
        );
        continue;
      }
      const fname = member.name.text;
      let typeDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, member.type, member.initializer || member, staticEnv);
      const expMeta = exportMap.get(fname);
      if ((!typeDesc || typeDesc.dynamic) && expMeta) {
        typeDesc = mapRegistryTypeToKind(expMeta.type, registry);
      }
      if (!typeDesc || typeDesc.dynamic) {
        diagnostics.push(
          makeDiagnostic(
            ts,
            sf,
            relPath,
            member,
            "UNTYPED_OR_DYNAMIC_FIELD",
            `字段 "${fname}" 无法推导为静态 C++20 类型${typeDesc && typeDesc.dynamic ? `（${typeDesc.dynamic}）` : ""}`,
            `请为字段 "${fname}" 标注明确的静态类型（例如 private ${fname}: RigidBody3D | null = null）`,
          ),
        );
        continue;
      }
      fields.set(fname, {
        name: fname,
        cppField: obf.nextIdent("_f"),
        typeDesc,
        initNode: member.initializer || null,
        isExport: Boolean(expMeta),
        exportMeta: expMeta || null,
      });
      continue;
    }

    if (ts.isMethodDeclaration(member)) {
      if (!member.body || !ts.isIdentifier(member.name)) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, member, "UNSUPPORTED_METHOD_SIGNATURE", "不支持计算方法名或抽象空方法体", "请使用常规具名方法"),
        );
        continue;
      }
      const mods = ts.getCombinedModifierFlags(member);
      if ((mods & ts.ModifierFlags.Async) !== 0 || member.asteriskToken) {
        diagnostics.push(
          makeDiagnostic(ts, sf, relPath, member, "ASYNC_OR_GENERATOR_METHOD", `方法 "${member.name.text}" 为 async/generator`, "请改为同步方法以编译为 C++20"),
        );
        continue;
      }
      const mname = member.name.text;
      const params = [];
      for (const p of member.parameters) {
        if (!ts.isIdentifier(p.name) || p.dotDotDotToken) {
          diagnostics.push(
            makeDiagnostic(ts, sf, relPath, p, "DYNAMIC_PARAMETER_PATTERN", `方法 "${mname}" 使用了动态解构或可变参数`, "请改用固定具名强类型参数"),
          );
          continue;
        }
        const pDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, p.type, p.initializer || p, staticEnv);
        if (!pDesc || pDesc.dynamic) {
          diagnostics.push(
            makeDiagnostic(
              ts,
              sf,
              relPath,
              p,
              "UNTYPED_METHOD_PARAMETER",
              `方法 "${mname}" 的参数 "${p.name.text}" 缺少明确静态类型`,
              `请为参数 "${p.name.text}" 添加静态类型注解（如 : number 或 : string）`,
            ),
          );
          continue;
        }
        params.push({
          name: p.name.text,
          cppParam: obf.nextIdent("_p"),
          typeDesc: pDesc,
          defaultNode: p.initializer || null,
        });
      }
      let retDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, member.type, null, staticEnv);
      if (!retDesc) {
        const sig = checker.getSignatureFromDeclaration(member);
        if (sig) {
          const rt = checker.getReturnTypeOfSignature(sig);
          const rtStr = checker.typeToString(rt).trim();
          retDesc = (localEnums.has(rtStr) ? { kind: localEnums.get(rtStr).valueKind } : null) ||
            (localUserClasses.has(rtStr) ? { kind: "user_class", className: rtStr, cppStructName: localUserClasses.get(rtStr).cppStructName, classInfo: localUserClasses.get(rtStr) } : null) ||
            mapRegistryTypeToKind(rtStr, registry) || { kind: "void" };
        } else {
          retDesc = { kind: "void" };
        }
      }
      if (retDesc.dynamic) {
        diagnostics.push(
          makeDiagnostic(
            ts,
            sf,
            relPath,
            member,
            "DYNAMIC_RETURN_TYPE",
            `方法 "${mname}" 返回动态类型（${retDesc.dynamic}）`,
            `请显式声明静态返回类型（如 : number、: string、: boolean 或 : void）`,
          ),
        );
        continue;
      }
      methods.set(mname, {
        name: mname,
        cppMethod: obf.nextIdent("_m"),
        decl: member,
        params,
        returnDesc: retDesc,
        isPrivate: (mods & ts.ModifierFlags.Private) !== 0,
      });
      continue;
    }

    if (ts.isConstructorDeclaration(member)) {
      diagnostics.push(
        makeDiagnostic(
          ts,
          sf,
          relPath,
          member,
          "CUSTOM_JS_CONSTRUCTOR",
          "使用了自定义 JS constructor(node, context)",
          "C++20 @gdclass 实例由 Godot 节点直接托管，请将初始化逻辑移至 _ready() 生命周期",
        ),
      );
      continue;
    }

    diagnostics.push(
      makeDiagnostic(
        ts,
        sf,
        relPath,
        member,
        "UNSUPPORTED_CLASS_MEMBER",
        `不支持的类成员语法 (${ts.SyntaxKind[member.kind]})`,
        "请改用标准字段或方法定义",
      ),
    );
  }

  if (diagnostics.length > 0) {
    return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
  }

  // Emit C++20 struct + methods with full type tracking & graceful fallback on any unsupported AST node
  const engineClasses = new Set();
  let entryConstants = null;

  function numberLiteral(value) {
    if (!entryConstants) return obf.emitObfNumber(value);
    if (!entryConstants.has(value)) entryConstants.set(value, obf.nextIdent("_lit"));
    return entryConstants.get(value);
  }

  function containsLoop(node) {
    return (
      ts.isForStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node) ||
      Boolean(ts.forEachChild(node, containsLoop))
    );
  }

  function encodeDefaultPtrcallArgLine(rawArgMeta, idx) {
    const rawType = String(rawArgMeta.type || "").trim().replace(/^enum::[^.]+\./, "int").replace(/^bitfield::[^.]+\./, "int");
    const dv = String(rawArgMeta.defaultValue ?? "").trim();
    const encVar = `enc_def_${idx}`;
    if (rawType === "bool") {
      if (dv !== "true" && dv !== "false") return null;
      return { decl: `::godot::PtrToArg<bool>::EncodeT ${encVar}{}; ::godot::PtrToArg<bool>::encode(${dv}, &${encVar});`, ptr: `&${encVar}` };
    }
    if (rawType === "int") {
      if (!/^-?\d+$/.test(dv)) return null;
      return { decl: `const int64_t ${encVar} = ${dv}ll;`, ptr: `&${encVar}` };
    }
    if (rawType === "float" || rawType === "double") {
      if (!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(dv)) return null;
      return { decl: `const double ${encVar} = static_cast<double>(${dv});`, ptr: `&${encVar}` };
    }
    if (rawType === "String" && (dv === '""' || dv === "")) {
      return { decl: `const ::godot::String ${encVar};`, ptr: `&${encVar}` };
    }
    if (rawType === "StringName" && (dv === '&""' || dv === '""' || dv === "StringName()")) {
      return { decl: `const ::godot::StringName ${encVar};`, ptr: `&${encVar}` };
    }
    if (rawType === "NodePath" && (dv === 'NodePath("")' || dv === '""' || dv === "NodePath()")) {
      return { decl: `const ::godot::NodePath ${encVar};`, ptr: `&${encVar}` };
    }
    return null;
  }

  // The generated godot-cpp instance method owns the cached MethodBind and
  // performs the ABI-specific argument and return encoding for ptrcall.
  // When shuffleEngineSlots === true, TS2CPP v2 bypasses godot-cpp wrapper classes completely
  // and dispatches via per-package shuffled bare GDExtensionMethodBindPtr slots (.rdata zero engine strings).
  function boundEngineCall(receiver, method, args, expr, assignment = false) {
    const unsupported = () => {
      throw makeDiagnostic(ts, sf, relPath, expr, "UNSUPPORTED_ENGINE_PTRCALL",
        `无法静态绑定 ${receiver.desc.className}.${method?.name || expr.getText(sf)} 的引擎签名`,
        "保留 V8 派发");
    };
    if (!method?.declaringClass || !Number.isInteger(method.hash) ||
        method.isStatic || method.isVirtual || method.isVararg || args.length > method.arguments.length ||
        method.arguments.slice(args.length).some(p => p.defaultValue == null)) unsupported();
    let base = baseClassName;
    while (base && base !== receiver.desc.className) base = registry.classMap.get(base)?.inherits;
    if (!base) unsupported();

    const params = args.map((arg, i) => {
      const rawType = method.arguments[i].type;
      const type = String(rawType || "").trim().replace(/^enum::[^.]+\./, "int").replace(/^bitfield::[^.]+\./, "int");
      const desc = mapRegistryTypeToKind(rawType, registry);
      if (!desc || desc.kind !== arg.desc.kind ||
          (desc.kind === "struct" && desc.structName !== arg.desc.structName)) unsupported();
      const name = "arg" + i;
      if (type === "StringName" || type === "NodePath") return `::godot::${type}(${name})`;
      if (type === "int") return `static_cast<int64_t>(::godot::Variant(${name}))`;
      if (type === "float" || type === "double" || type === "String" || type === "bool" || VALUE_STRUCT_TYPES.has(type)) return name;
      unsupported();
    });
    const ret = mapRegistryTypeToKind(method.returnType, registry);
    if (!ret || ret.kind === "object" || (assignment && args.length !== 1)) unsupported();
    const result = assignment ? args[0].desc : ret;
    const cpp = cppTypeForDescriptor(result);
    const immediateOwner = !args.length && receiver.code === "GtxAotObj::from_owner(this->owner_)";

    if (shuffleEngineSlots && slotCollector) {
      const trailingDefaults = [];
      for (let t = args.length; t < method.arguments.length; t += 1) {
        const defEnc = encodeDefaultPtrcallArgLine(method.arguments[t], t);
        if (!defEnc) unsupported();
        trailingDefaults.push(defEnc);
      }
      const mbKey = slotCollector.registerEngineMethod(method.declaringClass, method.name, method.hash);
      slotCollector.registerEngineClass(method.declaringClass);
      const mbSlotToken = `__GTX_MB_SLOT__${mbKey}__END__`;
      const clsSlotToken = `__GTX_CLS_SLOT__${method.declaringClass}__END__`;

      const lines = immediateOwner ? [] : [`const auto receiver = (${receiver.code});`];
      const ptrArgExprs = [];
      args.forEach((arg, i) => {
        lines.push(`const auto arg${i} = (${arg.code});`);
        const rawType = String(method.arguments[i].type || "").trim().replace(/^enum::[^.]+\./, "int").replace(/^bitfield::[^.]+\./, "int");
        const encVar = `enc_${i}`;
        if (rawType === "bool") {
          lines.push(`::godot::PtrToArg<bool>::EncodeT ${encVar}{}; ::godot::PtrToArg<bool>::encode(arg${i}, &${encVar});`);
        } else if (rawType === "int") {
          lines.push(`const int64_t ${encVar} = static_cast<int64_t>(::godot::Variant(arg${i}));`);
        } else if (rawType === "float" || rawType === "double") {
          lines.push(`const double ${encVar} = static_cast<double>(arg${i});`);
        } else if (rawType === "StringName" || rawType === "NodePath") {
          lines.push(`const ::godot::${rawType} ${encVar}(arg${i});`);
        } else {
          lines.push(`const auto ${encVar} = arg${i};`);
        }
        ptrArgExprs.push(`&${encVar}`);
      });
      for (const td of trailingDefaults) {
        lines.push(td.decl);
        ptrArgExprs.push(td.ptr);
      }
      const guaranteedOwner = receiver.code === "GtxAotObj::from_owner(this->owner_)";
      lines.push(
        `void *raw_owner = gtx_extract_checked_godot_owner(${immediateOwner ? "this->owner_" : "receiver.resolve()"}, ${clsSlotToken}u, ${guaranteedOwner ? "true" : "false"});`,
        `GDExtensionMethodBindPtr mb = raw_owner != nullptr ? gtx_resolve_mb_slot(${mbSlotToken}u) : nullptr;`,
      );
      const ptrArgsTail = ptrArgExprs.length > 0 ? `, ${ptrArgExprs.join(", ")}` : "";
      const normRetType = String(method.returnType || "").trim().replace(/^enum::[^.]+\./, "int").replace(/^bitfield::[^.]+\./, "int");
      if (assignment) {
        lines.push(`if (mb != nullptr) ::godot::internal::_call_native_mb_no_ret(mb, raw_owner${ptrArgsTail}); return arg0;`);
      } else if (ret.kind === "void") {
        lines.push(`if (mb != nullptr) ::godot::internal::_call_native_mb_no_ret(mb, raw_owner${ptrArgsTail});`);
      } else {
        let mbRetCall = "";
        if (normRetType === "int") {
          mbRetCall = `static_cast<double>(::godot::internal::_call_native_mb_ret<int64_t>(mb, raw_owner${ptrArgsTail}))`;
        } else if (normRetType === "float") {
          mbRetCall = `static_cast<double>(static_cast<float>(::godot::internal::_call_native_mb_ret<double>(mb, raw_owner${ptrArgsTail})))`;
        } else if (normRetType === "double") {
          mbRetCall = `::godot::internal::_call_native_mb_ret<double>(mb, raw_owner${ptrArgsTail})`;
        } else if (normRetType === "bool") {
          mbRetCall = `::godot::internal::_call_native_mb_ret<bool>(mb, raw_owner${ptrArgsTail})`;
        } else if (normRetType === "String") {
          mbRetCall = `::godot::internal::_call_native_mb_ret<::godot::String>(mb, raw_owner${ptrArgsTail})`;
        } else if (normRetType === "StringName" || normRetType === "NodePath") {
          mbRetCall = `::godot::String(::godot::internal::_call_native_mb_ret<::godot::${normRetType}>(mb, raw_owner${ptrArgsTail}))`;
        } else if (VALUE_STRUCT_TYPES.has(normRetType)) {
          mbRetCall = `::godot::internal::_call_native_mb_ret<::godot::${normRetType}>(mb, raw_owner${ptrArgsTail})`;
        } else {
          unsupported();
        }
        lines.push(`if (mb == nullptr) return {}; return static_cast<${cpp}>(${mbRetCall});`);
      }
      return { code: `([&]() -> ${cpp} { ${lines.join(" ")} }())`, desc: result };
    }

    engineClasses.add(method.declaringClass);
    const lines = immediateOwner ? [] : [`const auto receiver = (${receiver.code});`];
    args.forEach((arg, i) => lines.push(`const auto arg${i} = (${arg.code});`));
    // An argument can call the engine. Resolve the saved identity after that call.
    lines.push(`auto *object = ::godot::Object::cast_to<::godot::${method.declaringClass}>(${immediateOwner ? "this->owner_" : "receiver.resolve()"});`);
    const call = `object->${method.name}(${params.join(", ")})`;
    if (assignment) lines.push(`if (object) ${call}; return arg0;`);
    else if (ret.kind === "void") lines.push(`if (object) ${call};`);
    else lines.push(`if (!object) return {}; return static_cast<${cpp}>(${call});`);
    return { code: `([&]() -> ${cpp} { ${lines.join(" ")} }())`, desc: result };
  }

  const cppStructName = obf.nextIdent("GtxCls");
  let activeThisContext = { kind: "gdclass" }; // or { kind: "user_class", classInfo } or { kind: "none" }
  const activeSwitchEndLabels = [];

  function compileMethodOrInitExpr(expr, scopeStack, expectedDesc = null) {
    const lookupLocal = (ident) => {
      for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
        if (scopeStack[i].has(ident)) return scopeStack[i].get(ident);
      }
      return null;
    };

    if (ts.isParenthesizedExpression(expr)) {
      const inner = compileMethodOrInitExpr(expr.expression, scopeStack, expectedDesc);
      return { code: `(${inner.code})`, desc: inner.desc };
    }

    if (ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr)) {
      const innerExpr = expr.expression;
      const targetType = expr.type ? classifyTsTypeNodeOrChecker(ts, checker, registry, expr.type, null, staticEnv) : null;
      const inner = compileMethodOrInitExpr(innerExpr, scopeStack, targetType || expectedDesc);
      return { code: inner.code, desc: (targetType && !targetType.dynamic) ? targetType : inner.desc };
    }

    if (ts.isNumericLiteral(expr)) {
      return { code: numberLiteral(Number(expr.text)), desc: { kind: "number" } };
    }

    if (expr.kind === ts.SyntaxKind.TrueKeyword) {
      return { code: "true", desc: { kind: "boolean" } };
    }
    if (expr.kind === ts.SyntaxKind.FalseKeyword) {
      return { code: "false", desc: { kind: "boolean" } };
    }
    if (expr.kind === ts.SyntaxKind.NullKeyword || expr.kind === ts.SyntaxKind.UndefinedKeyword) {
      if (expectedDesc && expectedDesc.kind === "user_class") {
        return { code: `std::shared_ptr<${expectedDesc.cppStructName}>(nullptr)`, desc: { kind: "null" } };
      }
      return { code: "GtxAotObj()", desc: { kind: "null" } };
    }

    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      if (!expr.text.isWellFormed() || expr.text.includes("\0")) {
        throw makeDiagnostic(ts, sf, relPath, expr, "STRING_REPRESENTATION",
          "该字符串无法通过 Godot UTF-8 接口无损传递", "保留 V8 字符串");
      }
      return { code: obf.emitObfString(expr.text), desc: { kind: "string" } };
    }

    if (ts.isTemplateExpression(expr)) {
      const parts = [];
      if (expr.head.text.length > 0) {
        parts.push(obf.emitObfString(expr.head.text));
      }
      for (const span of expr.templateSpans) {
        const sub = compileMethodOrInitExpr(span.expression, scopeStack);
        parts.push(coerceToGodotStringCode(sub));
        if (span.literal.text.length > 0) {
          parts.push(obf.emitObfString(span.literal.text));
        }
      }
      if (parts.length === 0) return { code: "::godot::String()", desc: { kind: "string" } };
      return { code: `(${parts.join(" + ")})`, desc: { kind: "string" } };
    }

    if (expr.kind === ts.SyntaxKind.ThisKeyword) {
      if (activeThisContext.kind === "user_class") {
        return { code: "this", desc: { kind: "user_this", classInfo: activeThisContext.classInfo } };
      }
      return { code: "this", desc: { kind: "this" } };
    }

    if (ts.isIdentifier(expr)) {
      if (expr.text === "undefined") {
        if (expectedDesc && expectedDesc.kind === "user_class") {
          return { code: `std::shared_ptr<${expectedDesc.cppStructName}>(nullptr)`, desc: { kind: "null" } };
        }
        return { code: "GtxAotObj()", desc: { kind: "null" } };
      }
      if (expr.text === "NaN") {
        return { code: "std::numeric_limits<double>::quiet_NaN()", desc: { kind: "number" } };
      }
      if (expr.text === "Infinity") {
        return { code: "std::numeric_limits<double>::infinity()", desc: { kind: "number" } };
      }
      const loc = lookupLocal(expr.text);
      if (loc) {
        return { code: loc.cppVar, desc: loc.typeDesc };
      }
      if (localConsts.has(expr.text)) {
        const cVal = localConsts.get(expr.text);
        if (cVal.kind === "number") return { code: numberLiteral(cVal.value), desc: { kind: "number" } };
        if (cVal.kind === "boolean") return { code: cVal.value ? "true" : "false", desc: { kind: "boolean" } };
        if (cVal.kind === "string") return { code: obf.emitObfString(cVal.value), desc: { kind: "string" } };
      }
      throw makeDiagnostic(
        ts,
        sf,
        relPath,
        expr,
        "UNRESOLVED_IDENTIFIER",
        `未解析的动态标识符 "${expr.text}"`,
        `请确认变量已在局部作用域或类字段中显式声明`,
      );
    }

    if (ts.isVoidExpression(expr)) {
      const inner = compileMethodOrInitExpr(expr.expression, scopeStack);
      return { code: `((void)(${inner.code}))`, desc: { kind: "void" } };
    }

    if (ts.isTypeOfExpression(expr)) {
      // Handle defensive patterns like `typeof input.isMouseButtonDownSync === "function"`
      if (ts.isPropertyAccessExpression(expr.expression)) {
        const recvText = expr.expression.expression.getText(sf);
        const propName = expr.expression.name.text;
        const recvLocal = ts.isIdentifier(expr.expression.expression)
          ? lookupLocal(expr.expression.expression.text)
          : null;
        if (
          (recvLocal && recvLocal.typeDesc.kind === "input_facade") ||
          recvText === "this.context.CS.Input"
        ) {
          if (
            propName === "isMouseButtonDownSync" ||
            propName === "isMouseButtonUpSync" ||
            propName === "isMouseButtonSync"
          ) {
            return { code: obf.emitObfString("function"), desc: { kind: "string" } };
          }
        }
      }
      throw makeDiagnostic(
        ts,
        sf,
        relPath,
        expr,
        "DYNAMIC_TYPEOF_CHECK",
        `使用了运行期动态 typeof 判断 (${expr.getText(sf)})`,
        `强类型变量编译期类型已确定，无需运行期 typeof 分支`,
      );
    }

    if (ts.isPrefixUnaryExpression(expr)) {
      const inner = compileMethodOrInitExpr(expr.operand, scopeStack);
      switch (expr.operator) {
        case ts.SyntaxKind.MinusToken:
          return { code: `(-(${coerceToNumberCode(inner)}))`, desc: { kind: "number" } };
        case ts.SyntaxKind.PlusToken:
          return { code: `(+_gtx_to_num(${inner.code}))`, desc: { kind: "number" } };
        case ts.SyntaxKind.ExclamationToken:
          return { code: `(!(${coerceToBoolCode(inner)}))`, desc: { kind: "boolean" } };
        case ts.SyntaxKind.TildeToken:
          return { code: `static_cast<double>(~gtx_js_to_i32(${coerceToNumberCode(inner)}))`, desc: { kind: "number" } };
        case ts.SyntaxKind.PlusPlusToken:
          return { code: `(++(${inner.code}))`, desc: { kind: "number" } };
        case ts.SyntaxKind.MinusMinusToken:
          return { code: `(--(${inner.code}))`, desc: { kind: "number" } };
        default:
          break;
      }
    }

    if (ts.isPostfixUnaryExpression(expr)) {
      const inner = compileMethodOrInitExpr(expr.operand, scopeStack);
      if (expr.operator === ts.SyntaxKind.PlusPlusToken) {
        return { code: `((${inner.code})++)`, desc: { kind: "number" } };
      }
      if (expr.operator === ts.SyntaxKind.MinusMinusToken) {
        return { code: `((${inner.code})--)`, desc: { kind: "number" } };
      }
    }

    if (ts.isConditionalExpression(expr)) {
      const cond = compileMethodOrInitExpr(expr.condition, scopeStack);
      const wt = compileMethodOrInitExpr(expr.whenTrue, scopeStack, expectedDesc);
      const wf = compileMethodOrInitExpr(expr.whenFalse, scopeStack, wt.desc.kind === "null" ? expectedDesc : wt.desc);
      const result = wt.desc.kind === "null" ? wf.desc : wt.desc;
      const wtCode = wt.desc.kind === "null" && result.kind === "user_class" ? `std::shared_ptr<${result.cppStructName}>(nullptr)` : wt.code;
      const wfCode = wf.desc.kind === "null" && result.kind === "user_class" ? `std::shared_ptr<${result.cppStructName}>(nullptr)` : wf.code;
      return {
        code: `((${coerceToBoolCode(cond)}) ? (${wtCode}) : (${wfCode}))`,
        desc: result.kind === "object" ? { ...result, owner: wt.desc.owner && wf.desc.owner } : result,
      };
    }

    if (ts.isNewExpression(expr) && ts.isIdentifier(expr.expression)) {
      const ctorName = expr.expression.text;
      const rawArgs = expr.arguments || [];
      if (ctorName === "GodotTypedApi") {
        return { code: "0", desc: { kind: "typed_api_token" } };
      }
      if (VALUE_STRUCT_TYPES.has(ctorName)) {
        const compiledArgs = rawArgs.map((a) => `static_cast<float>(${coerceToNumberCode(compileMethodOrInitExpr(a, scopeStack))})`);
        return {
          code: `::godot::${ctorName}(${compiledArgs.join(", ")})`,
          desc: { kind: "struct", structName: ctorName },
        };
      }
      if (localUserClasses.has(ctorName)) {
        const ucls = localUserClasses.get(ctorName);
        const ctorArgs = ucls.ctorParams.map((p, idx) => {
          if (idx < rawArgs.length) return compileMethodOrInitExpr(rawArgs[idx], scopeStack, p.typeDesc).code;
          if (p.defaultNode) return compileMethodOrInitExpr(p.defaultNode, [new Map()], p.typeDesc).code;
          return `${cppTypeForDescriptor(p.typeDesc)}{}`;
        });
        return {
          code: `std::make_shared<${ucls.cppStructName}>(${ctorArgs.join(", ")})`,
          desc: { kind: "user_class", className: ctorName, cppStructName: ucls.cppStructName, classInfo: ucls },
        };
      }
      if (ctorName === "Map") {
        let mapDesc = expectedDesc && expectedDesc.kind === "map" ? expectedDesc : null;
        if (!mapDesc && expr.typeArguments && expr.typeArguments.length === 2) {
          mapDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, null, expr, staticEnv);
        }
        if (mapDesc && mapDesc.kind === "map") {
          return {
            code: `gtx_make_map<${cppTypeForDescriptor(mapDesc.keyType)}, ${cppTypeForDescriptor(mapDesc.valueType)}>()`,
            desc: mapDesc,
          };
        }
      }
      if (ctorName === "Set") {
        let setDesc = expectedDesc && expectedDesc.kind === "set" ? expectedDesc : null;
        if (!setDesc && expr.typeArguments && expr.typeArguments.length === 1) {
          setDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, null, expr, staticEnv);
        }
        if (setDesc && setDesc.kind === "set") {
          return {
            code: `gtx_make_set<${cppTypeForDescriptor(setDesc.elementType)}>()`,
            desc: setDesc,
          };
        }
      }
      if (registry.isGodotClass(ctorName)) {
        if (shuffleEngineSlots && slotCollector) {
          slotCollector.registerEngineClass(ctorName);
          return {
            code: `gtx_instantiate_cls_slot(__GTX_CLS_SLOT__${ctorName}__END__u)`,
            desc: { kind: "object", className: ctorName },
          };
        }
        const snExpr = obf.emitCachedObfStringName(ctorName);
        return {
          code: `gtx_aot_instantiate(${snExpr})`,
          desc: { kind: "object", className: ctorName },
        };
      }
      throw makeDiagnostic(
        ts,
        sf,
        relPath,
        expr,
        "UNSUPPORTED_NEW_EXPRESSION",
        `不支持在 C++20 原生类中动态构造非强类型对象 new ${ctorName}()`,
        `请改用强类型辅助 class、Map<K,V>、Set<T>、栈值类型或 Godot 原生类`,
      );
    }

    if (ts.isArrayLiteralExpression(expr)) {
      const elemType =
        expectedDesc && expectedDesc.kind === "array"
          ? expectedDesc.elementType
          : expr.elements.length > 0
            ? compileMethodOrInitExpr(expr.elements[0], scopeStack).desc
            : { kind: "number" };
      const cppElem = cppTypeForDescriptor(elemType);
      const elems = expr.elements.map((e) => compileMethodOrInitExpr(e, scopeStack, elemType).code);
      return {
        code: `std::vector<${cppElem}>{ ${elems.join(", ")} }`,
        desc: { kind: "array", elementType: elemType },
      };
    }

    if (ts.isElementAccessExpression(expr)) {
      const target = compileMethodOrInitExpr(expr.expression, scopeStack);
      const index = compileMethodOrInitExpr(expr.argumentExpression, scopeStack);
      if (target.desc.kind === "array" && index.desc.kind === "number") {
        throw makeDiagnostic(ts, sf, relPath, expr, "ARRAY_INDEX_MAY_BE_UNDEFINED",
          "数组下标可能越界，原生元素类型无法表示 undefined", "保留 V8 数组读取");
      }
      throw makeDiagnostic(
        ts,
        sf,
        relPath,
        expr,
        "DYNAMIC_COMPUTED_PROPERTY",
        `使用了动态下标属性访问 ${expr.getText(sf)}`,
        `C++20 仅允许对强类型数组使用数值下标访问，对象属性请改为固定点号访问`,
      );
    }

    if (ts.isPropertyAccessExpression(expr)) {
      const prop = expr.name.text;
      const fullText = expr.getText(sf);
      if (fullText === "this.context.CS.Input") {
        return { code: "0", desc: { kind: "input_facade" } };
      }
      if (fullText === "this.context.typedBridge") {
        return { code: "0", desc: { kind: "typed_api_token" } };
      }
      if (ts.isIdentifier(expr.expression) && expr.expression.text === "Math") {
        if (prop === "PI") return { code: numberLiteral(Math.PI), desc: { kind: "number" } };
        if (prop === "E") return { code: numberLiteral(Math.E), desc: { kind: "number" } };
        if (prop === "SQRT2") return { code: numberLiteral(Math.SQRT2), desc: { kind: "number" } };
      }
      if (ts.isIdentifier(expr.expression) && localEnums.has(expr.expression.text)) {
        const enumInfo = localEnums.get(expr.expression.text);
        const memberVal = enumInfo.members.get(prop);
        if (!memberVal) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNKNOWN_ENUM_MEMBER", `枚举 "${expr.expression.text}" 不存在成员 "${prop}"`, "请检查枚举成员名");
        }
        if (memberVal.kind === "string") {
          return { code: obf.emitObfString(memberVal.value), desc: { kind: "string" } };
        }
        return { code: numberLiteral(memberVal.value), desc: { kind: "number" } };
      }
      if (ts.isIdentifier(expr.expression) && VECTOR_STATIC_CONST_CODE[expr.expression.text] && VECTOR_STATIC_CONST_CODE[expr.expression.text][prop]) {
        const sName = expr.expression.text;
        return {
          code: VECTOR_STATIC_CONST_CODE[sName][prop],
          desc: { kind: "struct", structName: sName },
        };
      }

      const target = compileMethodOrInitExpr(expr.expression, scopeStack);
      if (target.desc.kind === "user_this") {
        const ufld = target.desc.classInfo.fields.get(prop);
        if (!ufld) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNKNOWN_HELPER_FIELD", `访问了辅助类 "${target.desc.classInfo.className}" 未声明字段 this.${prop}`, "请在辅助类中显式声明字段");
        }
        return { code: `this->${ufld.cppField}`, desc: ufld.typeDesc };
      }
      if (target.desc.kind === "user_class") {
        const ucls = target.desc.classInfo || localUserClasses.get(target.desc.className);
        const ufld = ucls && ucls.fields.get(prop);
        if (!ufld) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNKNOWN_USER_CLASS_FIELD", `访问了 "${target.desc.className}" 未声明字段 .${prop}`, "请在类中显式声明该字段");
        }
        return { code: `(${target.code})->${ufld.cppField}`, desc: ufld.typeDesc };
      }
      if (target.desc.kind === "map" && prop === "size") {
        return { code: `gtx_map_size(${target.code})`, desc: { kind: "number" } };
      }
      if (target.desc.kind === "set" && prop === "size") {
        return { code: `gtx_set_size(${target.code})`, desc: { kind: "number" } };
      }
      if (target.desc.kind === "this") {
        const fld = fields.get(prop);
        if (!fld) {
          throw makeDiagnostic(
            ts,
            sf,
            relPath,
            expr,
            "UNKNOWN_THIS_FIELD",
            `访问了未声明的实例字段 this.${prop}`,
            `请在类中显式声明字段 ${prop} 及其静态类型`,
          );
        }
        return { code: `this->${fld.cppField}`, desc: fld.typeDesc };
      }
      if (target.desc.kind === "string" && prop === "length") {
        return { code: `static_cast<double>((${target.code}).length())`, desc: { kind: "number" } };
      }
      if (target.desc.kind === "array" && prop === "length") {
        return { code: `static_cast<double>((${target.code}).size())`, desc: { kind: "number" } };
      }
      if (target.desc.kind === "struct") {
        return { code: `static_cast<double>((${target.code}).${prop})`, desc: { kind: "number" } };
      }
      if (target.desc.kind === "object") {
        requireLiveReceiver(target, expr);
        const propMeta = registry.lookupPropertyMeta(target.desc.className, prop);
        if (!propMeta.getter || propMeta.index != null) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNSUPPORTED_ENGINE_PROPERTY", `未找到普通 getter: ${prop}`, "保留 V8 属性读取");
        }
        return boundEngineCall(target, registry.lookupMethodMeta(target.desc.className, propMeta.getter), [], expr);
      }
    }

    if (ts.isCallExpression(expr)) {
      return compileCallExpr(expr, scopeStack, lookupLocal);
    }

    if (ts.isBinaryExpression(expr)) {
      return compileBinaryExpr(expr, scopeStack);
    }

    throw makeDiagnostic(
      ts,
      sf,
      relPath,
      expr,
      "UNSUPPORTED_DYNAMIC_EXPRESSION",
      `表达式 (${ts.SyntaxKind[expr.kind]}: ${expr.getText(sf).slice(0, 48)}) 暂不支持静态降维至 C++20`,
      `建议改写为基础强类型算术、方法调用或对象字段读写`,
    );
  }

  function coerceToNumberCode(compiled) {
    if (compiled.desc.kind === "number") return compiled.code;
    if (compiled.desc.kind === "boolean") return `((${compiled.code}) ? 1.0 : 0.0)`;
    if (compiled.desc.kind === "string") return `gtx_str_to_num(${compiled.code})`;
    return `static_cast<double>(${compiled.code})`;
  }

  function coerceToBoolCode(compiled) {
    if (compiled.desc.kind === "boolean") return compiled.code;
    if (compiled.desc.kind === "number") return `gtx_truthy_num(${compiled.code})`;
    if (compiled.desc.kind === "string") return `(!(${compiled.code}).is_empty())`;
    if (compiled.desc.kind === "object") return `((${compiled.code}).id != 0)`;
    if (compiled.desc.kind === "user_class") return `((${compiled.code}) != nullptr)`;
    if (compiled.desc.kind === "map" || compiled.desc.kind === "set") return `((${compiled.code}) != nullptr)`;
    if (compiled.desc.kind === "null") return "false";
    return `static_cast<bool>(${compiled.code})`;
  }

  function requireLiveReceiver(receiver, expr) {
    if (!receiver.desc.owner) {
      throw makeDiagnostic(ts, sf, relPath, expr, "OBJECT_LIFETIME",
        "不能证明该引擎对象仍然有效，原生访问可能丢失 V8 异常", "保留 V8 对象访问");
    }
  }

  function coerceToGodotStringCode(compiled) {
    if (compiled.desc.kind === "string") return compiled.code;
    if (compiled.desc.kind === "number") return `gtx_num_to_str(${compiled.code})`;
    if (compiled.desc.kind === "boolean") return `((${compiled.code}) ? ::godot::String("true") : ::godot::String("false"))`;
    return `::godot::String(${compiled.code})`;
  }

  function cppExprToVariantCode(compiled, forceInt = false) {
    if (compiled.desc.kind === "null") return "::godot::Variant()";
    if (compiled.desc.kind === "number") {
      return forceInt
        ? `::godot::Variant(static_cast<int64_t>(std::llround(${compiled.code})))`
        : `::godot::Variant(${compiled.code})`;
    }
    if (compiled.desc.kind === "boolean") return `::godot::Variant(${compiled.code})`;
    if (compiled.desc.kind === "string") return `::godot::Variant(${compiled.code})`;
    if (compiled.desc.kind === "struct") return `::godot::Variant(${compiled.code})`;
    if (compiled.desc.kind === "object") return `(${compiled.code}).to_variant()`;
    return `::godot::Variant(${compiled.code})`;
  }

  function variantToCppExpr(varCode, targetDesc) {
    if (!targetDesc || targetDesc.kind === "void") return `((void)(${varCode}))`;
    if (targetDesc.kind === "number") return `static_cast<double>(${varCode})`;
    if (targetDesc.kind === "boolean") return `static_cast<bool>(${varCode})`;
    if (targetDesc.kind === "string") return `static_cast<::godot::String>(${varCode})`;
    if (targetDesc.kind === "struct") return `static_cast<::godot::${targetDesc.structName}>(${varCode})`;
    if (targetDesc.kind === "object") return `GtxAotObj::from_variant(${varCode})`;
    return varCode;
  }

  function compileBinaryExpr(expr, scopeStack) {
    const op = expr.operatorToken.kind;

    // Assignment operators
    if (
      op === ts.SyntaxKind.EqualsToken ||
      op === ts.SyntaxKind.PlusEqualsToken ||
      op === ts.SyntaxKind.MinusEqualsToken ||
      op === ts.SyntaxKind.AsteriskEqualsToken ||
      op === ts.SyntaxKind.SlashEqualsToken
    ) {
      // Property assignment on Godot Object or Struct or `this.field`
      if (ts.isPropertyAccessExpression(expr.left)) {
        const lhsTarget = compileMethodOrInitExpr(expr.left.expression, scopeStack);
        const prop = expr.left.name.text;
        if (lhsTarget.desc.kind === "object") {
          requireLiveReceiver(lhsTarget, expr);
          if (op !== ts.SyntaxKind.EqualsToken) {
            throw makeDiagnostic(
              ts,
              sf,
              relPath,
              expr,
              "COMPOUND_GODOT_PROP_ASSIGN",
              `对 Godot 引擎属性 "${prop}" 使用了复合赋值`,
              `请拆分为显式读取与 = 赋值`,
            );
          }
          const propMeta = registry.lookupPropertyMeta(lhsTarget.desc.className, prop);
          if (!propMeta.setter || propMeta.index != null) {
            throw makeDiagnostic(ts, sf, relPath, expr, "UNSUPPORTED_ENGINE_PROPERTY", `未找到普通 setter: ${prop}`, "保留 V8 属性写入");
          }
          const rhs = compileMethodOrInitExpr(expr.right, scopeStack);
          return boundEngineCall(lhsTarget, registry.lookupMethodMeta(lhsTarget.desc.className, propMeta.setter), [rhs], expr, true);
        }
        if (lhsTarget.desc.kind === "struct" && op === ts.SyntaxKind.EqualsToken) {
          const rhs = compileMethodOrInitExpr(expr.right, scopeStack);
          return {
            code: `((${lhsTarget.code}).${prop} = static_cast<float>(${coerceToNumberCode(rhs)}))`,
            desc: { kind: "number" },
          };
        }
      }

      if (ts.isElementAccessExpression(expr.left) && op === ts.SyntaxKind.EqualsToken) {
        const arrTarget = compileMethodOrInitExpr(expr.left.expression, scopeStack);
        if (arrTarget.desc.kind === "array") {
          throw makeDiagnostic(ts, sf, relPath, expr.left, "ARRAY_INDEX_WRITE",
            "原生容器无法表示稀疏数组或非整数下标", "保留 V8 数组写入");
        }
      }

      const lhs = compileMethodOrInitExpr(expr.left, scopeStack);
      const rhs = compileMethodOrInitExpr(expr.right, scopeStack, lhs.desc);
      if (op === ts.SyntaxKind.EqualsToken) {
        if (lhs.desc.kind === "object" && rhs.desc.kind === "null") {
          return { code: `(${lhs.code} = GtxAotObj())`, desc: lhs.desc };
        }
        if (lhs.desc.kind === "user_class" && rhs.desc.kind === "null") {
          return { code: `(${lhs.code} = nullptr)`, desc: lhs.desc };
        }
        return { code: `(${lhs.code} = ${rhs.code})`, desc: lhs.desc };
      }
      if (op === ts.SyntaxKind.PlusEqualsToken && lhs.desc.kind === "string") {
        return { code: `(${lhs.code} = ${lhs.code} + ${coerceToGodotStringCode(rhs)})`, desc: { kind: "string" } };
      }
      const cppOp =
        op === ts.SyntaxKind.PlusEqualsToken ? "+=" :
        op === ts.SyntaxKind.MinusEqualsToken ? "-=" :
        op === ts.SyntaxKind.AsteriskEqualsToken ? "*=" : "/=";
      return { code: `(${lhs.code} ${cppOp} ${coerceToNumberCode(rhs)})`, desc: { kind: "number" } };
    }

    // Special-case `map.get(key) ?? fallbackValue` before standalone compiling `map.get(key)` (100% JS-exact zero-undefined Map lookup!)
    if (
      op === ts.SyntaxKind.QuestionQuestionToken &&
      ts.isCallExpression(expr.left) &&
      ts.isPropertyAccessExpression(expr.left.expression) &&
      expr.left.expression.name.text === "get" &&
      expr.left.arguments.length === 1
    ) {
      const candRecv = compileMethodOrInitExpr(expr.left.expression.expression, scopeStack);
      if (candRecv.desc.kind === "map") {
        const keyCompiled = compileMethodOrInitExpr(expr.left.arguments[0], scopeStack, candRecv.desc.keyType);
        const fbCompiled = compileMethodOrInitExpr(expr.right, scopeStack, candRecv.desc.valueType);
        const cppValT = cppTypeForDescriptor(candRecv.desc.valueType);
        return {
          code: `gtx_map_get_or(${candRecv.code}, ${keyCompiled.code}, [&]() -> ${cppValT} { return ${fbCompiled.code}; })`,
          desc: candRecv.desc.valueType,
        };
      }
    }

    const left = compileMethodOrInitExpr(expr.left, scopeStack);
    const right = compileMethodOrInitExpr(expr.right, scopeStack);

    // Logical ||, ??, &&
    if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(op)) {
      const kind = left.desc.kind;
      if (kind === "null" && op !== ts.SyntaxKind.AmpersandAmpersandToken) {
        return { code: `((void)(${left.code}), (${right.code}))`, desc: right.desc };
      }
      if (op === ts.SyntaxKind.QuestionQuestionToken && ["number", "boolean", "string"].includes(kind)) return left;
      if (!["number", "boolean", "string", "object", "user_class"].includes(kind) || right.desc.kind !== kind) {
        throw makeDiagnostic(ts, sf, relPath, expr, "LOGICAL_OPERAND_TYPES",
          "短路结果无法用单一原生类型表示", "保留 V8 操作数语义");
      }
      const truthy = coerceToBoolCode({ code: "lhs", desc: left.desc });
      const test = op === ts.SyntaxKind.QuestionQuestionToken
        ? (kind === "user_class" ? "lhs != nullptr" : "lhs.id != 0")
        : truthy;
      const value = op === ts.SyntaxKind.AmpersandAmpersandToken ? `(${right.code}) : lhs` : `lhs : (${right.code})`;
      const result = kind === "object" ? { ...left.desc, owner: left.desc.owner && right.desc.owner } : left.desc;
      return { code: `([&]() { const auto lhs = (${left.code}); return (${test}) ? ${value}; }())`, desc: result };
    }

    // Equality ===, !==, ==, !=
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken
    ) {
      const isNeg =
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken;
      if (left.desc.kind === "user_class" && right.desc.kind === "null") {
        return { code: isNeg ? `((${left.code}) != nullptr)` : `((${left.code}) == nullptr)`, desc: { kind: "boolean" } };
      }
      if (left.desc.kind === "null" && right.desc.kind === "user_class") {
        return { code: isNeg ? `((${right.code}) != nullptr)` : `((${right.code}) == nullptr)`, desc: { kind: "boolean" } };
      }
      if (left.desc.kind === "object" && right.desc.kind === "null") {
        return { code: isNeg ? `(${left.code}).is_valid()` : `(!(${left.code}).is_valid())`, desc: { kind: "boolean" } };
      }
      if (left.desc.kind === "null" && right.desc.kind === "object") {
        return { code: isNeg ? `(${right.code}).is_valid()` : `(!(${right.code}).is_valid())`, desc: { kind: "boolean" } };
      }
      if (left.desc.kind === "object" && right.desc.kind === "object") {
        return {
          code: isNeg ? `((${left.code}).id != (${right.code}).id)` : `((${left.code}).id == (${right.code}).id)`,
          desc: { kind: "boolean" },
        };
      }
      return {
        code: `((${left.code}) ${isNeg ? "!=" : "=="} (${right.code}))`,
        desc: { kind: "boolean" },
      };
    }

    // Relational <, <=, >, >=
    if (
      op === ts.SyntaxKind.LessThanToken ||
      op === ts.SyntaxKind.LessThanEqualsToken ||
      op === ts.SyntaxKind.GreaterThanToken ||
      op === ts.SyntaxKind.GreaterThanEqualsToken
    ) {
      const relStr =
        op === ts.SyntaxKind.LessThanToken ? "<" :
        op === ts.SyntaxKind.LessThanEqualsToken ? "<=" :
        op === ts.SyntaxKind.GreaterThanToken ? ">" : ">=";
      if (left.desc.kind === "string" && right.desc.kind === "string") {
        return { code: `([&]() { const auto a = (${left.code}).utf16(); const auto b = (${right.code}).utf16(); return std::u16string_view(a.get_data(), a.length()) ${relStr} std::u16string_view(b.get_data(), b.length()); }())`, desc: { kind: "boolean" } };
      }
      if (![left, right].every(v => ["number", "boolean"].includes(v.desc.kind))) {
        throw makeDiagnostic(ts, sf, relPath, expr, "RELATIONAL_COERCION",
          "混合类型比较涉及 JavaScript 类型转换", "保留 V8 关系比较");
      }
      return {
        code: `((${coerceToNumberCode(left)}) ${relStr} (${coerceToNumberCode(right)}))`,
        desc: { kind: "boolean" },
      };
    }

    // String concatenation or numeric +
    if (op === ts.SyntaxKind.PlusToken) {
      if (left.desc.kind === "string" || right.desc.kind === "string") {
        return {
          code: `(${coerceToGodotStringCode(left)} + ${coerceToGodotStringCode(right)})`,
          desc: { kind: "string" },
        };
      }
      return { code: `((${coerceToNumberCode(left)}) + (${coerceToNumberCode(right)}))`, desc: { kind: "number" } };
    }
    if (op === ts.SyntaxKind.MinusToken) {
      return { code: `((${coerceToNumberCode(left)}) - (${coerceToNumberCode(right)}))`, desc: { kind: "number" } };
    }
    if (op === ts.SyntaxKind.AsteriskToken) {
      return { code: `((${coerceToNumberCode(left)}) * (${coerceToNumberCode(right)}))`, desc: { kind: "number" } };
    }
    if (op === ts.SyntaxKind.SlashToken) {
      return { code: `((${coerceToNumberCode(left)}) / (${coerceToNumberCode(right)}))`, desc: { kind: "number" } };
    }
    if (op === ts.SyntaxKind.PercentToken) {
      return { code: `std::fmod(${coerceToNumberCode(left)}, ${coerceToNumberCode(right)})`, desc: { kind: "number" } };
    }
    if (op === ts.SyntaxKind.AsteriskAsteriskToken) {
      return { code: `std::pow(${coerceToNumberCode(left)}, ${coerceToNumberCode(right)})`, desc: { kind: "number" } };
    }

    // Bitwise operators matching JS 32-bit semantics
    if (op === ts.SyntaxKind.BarToken) {
      return {
        code: `static_cast<double>(gtx_js_to_i32(${coerceToNumberCode(left)}) | gtx_js_to_i32(${coerceToNumberCode(right)}))`,
        desc: { kind: "number" },
      };
    }
    if (op === ts.SyntaxKind.AmpersandToken) {
      return {
        code: `static_cast<double>(gtx_js_to_i32(${coerceToNumberCode(left)}) & gtx_js_to_i32(${coerceToNumberCode(right)}))`,
        desc: { kind: "number" },
      };
    }
    if (op === ts.SyntaxKind.CaretToken) {
      return {
        code: `static_cast<double>(gtx_js_to_i32(${coerceToNumberCode(left)}) ^ gtx_js_to_i32(${coerceToNumberCode(right)}))`,
        desc: { kind: "number" },
      };
    }
    if (op === ts.SyntaxKind.LessThanLessThanToken) {
      return {
        code: `static_cast<double>(gtx_js_to_i32(${coerceToNumberCode(left)}) << (gtx_js_to_u32(${coerceToNumberCode(right)}) & 31u))`,
        desc: { kind: "number" },
      };
    }
    if (op === ts.SyntaxKind.GreaterThanGreaterThanToken) {
      return {
        code: `static_cast<double>(gtx_js_to_i32(${coerceToNumberCode(left)}) >> (gtx_js_to_u32(${coerceToNumberCode(right)}) & 31u))`,
        desc: { kind: "number" },
      };
    }
    if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
      return {
        code: `static_cast<double>(gtx_js_to_u32(${coerceToNumberCode(left)}) >> (gtx_js_to_u32(${coerceToNumberCode(right)}) & 31u))`,
        desc: { kind: "number" },
      };
    }

    throw makeDiagnostic(
      ts,
      sf,
      relPath,
      expr,
      "UNSUPPORTED_BINARY_OP",
      `暂不支持的二元运算符 (${ts.SyntaxKind[op]})`,
      `请改用标准数值或布尔运算`,
    );
  }

  function compileCallExpr(expr, scopeStack, lookupLocal) {
    const args = expr.arguments || [];

    // 1. Global / imported standalone calls: Number(...), String(...), Boolean(...), imported pure AOT fn(...)
    if (ts.isIdentifier(expr.expression)) {
      const fnName = expr.expression.text;
      if (fnName === "Number") {
        if (args.length === 0) return { code: numberLiteral(0), desc: { kind: "number" } };
        const a0 = compileMethodOrInitExpr(args[0], scopeStack);
        return { code: coerceToNumberCode(a0), desc: { kind: "number" } };
      }
      if (fnName === "String") {
        if (args.length === 0) return { code: "::godot::String()", desc: { kind: "string" } };
        const a0 = compileMethodOrInitExpr(args[0], scopeStack);
        return { code: coerceToGodotStringCode(a0), desc: { kind: "string" } };
      }
      if (fnName === "Boolean") {
        if (args.length === 0) return { code: "false", desc: { kind: "boolean" } };
        const a0 = compileMethodOrInitExpr(args[0], scopeStack);
        return { code: coerceToBoolCode(a0), desc: { kind: "boolean" } };
      }
      if (localFunctions.has(fnName)) {
        const fnSpec = localFunctions.get(fnName);
        const callArgs = fnSpec.params.map((p, idx) => {
          if (idx < args.length) return compileMethodOrInitExpr(args[idx], scopeStack, p.typeDesc).code;
          if (p.defaultNode) return compileMethodOrInitExpr(p.defaultNode, [new Map()], p.typeDesc).code;
          return `${cppTypeForDescriptor(p.typeDesc)}{}`;
        });
        return {
          code: `${fnSpec.cppFnName}(${callArgs.join(", ")})`,
          desc: fnSpec.returnDesc,
        };
      }
      if (importedPureAotFns.has(fnName)) {
        const aotEntry = importedPureAotFns.get(fnName);
        const compiledArgs = args.map((a) => compileMethodOrInitExpr(a, scopeStack));
        const argPack = compiledArgs.map((ca) => {
          if (ca.desc.kind === "boolean") return `gtx_aot_val_bool(${ca.code})`;
          if (ca.desc.kind === "string") return `gtx_aot_val_str(_s_${obf.nextU32() & 0xffff}, ${ca.code})`;
          return `gtx_aot_val_num(${coerceToNumberCode(ca)})`;
        });
        // Use clean helper supporting number/bool/string args & returns while respecting hot-update slot override
        const retKind = aotEntry.returnKind === "string"
          ? { kind: "string" }
          : aotEntry.returnKind === "boolean"
            ? { kind: "boolean" }
            : { kind: "number" };
        const callArgsCode = compiledArgs.map((ca) => {
          if (ca.desc.kind === "boolean") return `::godot::Variant(${ca.code})`;
          if (ca.desc.kind === "string") return `::godot::Variant(${ca.code})`;
          return `::godot::Variant(${coerceToNumberCode(ca)})`;
        });
        const invokeExpr = `gtx_invoke_pure_aot_slot(${aotEntry.slotId}u, { ${callArgsCode.join(", ")} })`;
        if (retKind.kind === "string") {
          return { code: `static_cast<::godot::String>(${invokeExpr})`, desc: retKind };
        }
        if (retKind.kind === "boolean") {
          return { code: `static_cast<bool>(${invokeExpr})`, desc: retKind };
        }
        return { code: `static_cast<double>(${invokeExpr})`, desc: retKind };
      }
    }

    if (ts.isPropertyAccessExpression(expr.expression)) {
      const mname = expr.expression.name.text;
      const recvExpr = expr.expression.expression;
      const recvFullText = recvExpr.getText(sf);

      // console.log / warn / error
      if (ts.isIdentifier(recvExpr) && recvExpr.text === "console") {
        const strParts = args.map((a) => coerceToGodotStringCode(compileMethodOrInitExpr(a, scopeStack)));
        const joined = strParts.length === 0 ? "::godot::String()" : strParts.join(' + ::godot::String(" ") + ');
        if (mname === "error") return { code: `::godot::UtilityFunctions::push_error(${joined})`, desc: { kind: "void" } };
        if (mname === "warn") return { code: `::godot::UtilityFunctions::push_warning(${joined})`, desc: { kind: "void" } };
        return { code: `::godot::UtilityFunctions::print(${joined})`, desc: { kind: "void" } };
      }

      // Math.*
      if (ts.isIdentifier(recvExpr) && recvExpr.text === "Math") {
        const numArgs = args.map((a) => coerceToNumberCode(compileMethodOrInitExpr(a, scopeStack)));
        const unaryMap = {
          abs: "std::fabs",
          floor: "std::floor",
          ceil: "std::ceil",
          round: "gtx_js_round",
          trunc: "std::trunc",
          sqrt: "std::sqrt",
          sin: "std::sin",
          cos: "std::cos",
          tan: "std::tan",
          asin: "std::asin",
          acos: "std::acos",
          atan: "std::atan",
          exp: "std::exp",
          log: "std::log",
          log2: "std::log2",
          log10: "std::log10",
        };
        if (unaryMap[mname] && numArgs.length >= 1) {
          return { code: `${unaryMap[mname]}(${numArgs[0]})`, desc: { kind: "number" } };
        }
        if (mname === "atan2" && numArgs.length >= 2) {
          return { code: `std::atan2(${numArgs[0]}, ${numArgs[1]})`, desc: { kind: "number" } };
        }
        if (mname === "pow" && numArgs.length >= 2) {
          return { code: `std::pow(${numArgs[0]}, ${numArgs[1]})`, desc: { kind: "number" } };
        }
        if (mname === "imul" && numArgs.length >= 2) {
          return {
            code: `static_cast<double>(static_cast<int32_t>(gtx_js_to_u32(${numArgs[0]}) * gtx_js_to_u32(${numArgs[1]})))`,
            desc: { kind: "number" },
          };
        }
        if ((mname === "min" || mname === "max") && numArgs.length >= 1) {
          const fn = mname === "min" ? "std::fmin" : "std::fmax";
          let acc = numArgs[0];
          for (let i = 1; i < numArgs.length; i += 1) {
            acc = `${fn}(${acc}, ${numArgs[i]})`;
          }
          return { code: acc, desc: { kind: "number" } };
        }
      }

      // Godot Singletons: Time / Input / Engine
      if (ts.isIdentifier(recvExpr) && recvExpr.text === "Time") {
        if (mname === "getTicksMsec" || mname === "get_ticks_msec") {
          return { code: "static_cast<double>(::godot::Time::get_singleton()->get_ticks_msec())", desc: { kind: "number" } };
        }
        if (mname === "getTicksUsec" || mname === "get_ticks_usec") {
          return { code: "static_cast<double>(::godot::Time::get_singleton()->get_ticks_usec())", desc: { kind: "number" } };
        }
      }
      if (ts.isIdentifier(recvExpr) && recvExpr.text === "Input" && args.length >= 1) {
        if (mname === "isActionPressed" || mname === "is_action_pressed") {
          const act = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `(::godot::Input::get_singleton() != nullptr && ::godot::Input::get_singleton()->is_action_pressed(::godot::StringName(${act})))`, desc: { kind: "boolean" } };
        }
        if (mname === "isActionJustPressed" || mname === "is_action_just_pressed") {
          const act = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `(::godot::Input::get_singleton() != nullptr && ::godot::Input::get_singleton()->is_action_just_pressed(::godot::StringName(${act})))`, desc: { kind: "boolean" } };
        }
        if (mname === "isActionJustReleased" || mname === "is_action_just_released") {
          const act = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `(::godot::Input::get_singleton() != nullptr && ::godot::Input::get_singleton()->is_action_just_released(::godot::StringName(${act})))`, desc: { kind: "boolean" } };
        }
      }

      // this.context.now()
      if (recvFullText === "this.context" && mname === "now") {
        return { code: "gtx_context_now_ms()", desc: { kind: "number" } };
      }

      const recv = compileMethodOrInitExpr(recvExpr, scopeStack);

      // Input facade methods (edge-triggered down/up & level pressed)
      if (recv.desc.kind === "input_facade" || recvFullText === "this.context.CS.Input") {
        const bArg = args.length > 0 ? coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack)) : "1.0";
        if (mname === "isMouseButtonDownSync") {
          return { code: `this->_input_facade.is_mouse_down(static_cast<int32_t>(${bArg}))`, desc: { kind: "boolean" } };
        }
        if (mname === "isMouseButtonUpSync") {
          return { code: `this->_input_facade.is_mouse_up(static_cast<int32_t>(${bArg}))`, desc: { kind: "boolean" } };
        }
        if (mname === "isMouseButtonSync") {
          return { code: `this->_input_facade.is_mouse_pressed(static_cast<int32_t>(${bArg}))`, desc: { kind: "boolean" } };
        }
      }

      // typedApi.wrapObject(Node3D, rawObj)
      if (recv.desc.kind === "typed_api_token" && mname === "wrapObject" && args.length >= 2) {
        const targetClass = ts.isIdentifier(args[0]) ? args[0].text : "Object";
        const wrappedObj = compileMethodOrInitExpr(args[1], scopeStack);
        return {
          code: wrappedObj.code,
          desc: { kind: "object", className: targetClass },
        };
      }

      // Calls on `this.*`
      if (recv.desc.kind === "this") {
        if (mname === "getNativeNode") {
          let cls = baseClassName;
          if (expr.typeArguments && expr.typeArguments.length === 1 && ts.isTypeReferenceNode(expr.typeArguments[0]) && ts.isIdentifier(expr.typeArguments[0].typeName)) {
            cls = expr.typeArguments[0].typeName.text;
          }
          return {
            code: "GtxAotObj::from_owner(this->owner_)",
            desc: { kind: "object", className: cls, owner: true },
          };
        }
        if (mname === "emitSignal" && args.length >= 1) {
          const sigArg0 = compileMethodOrInitExpr(args[0], scopeStack);
          let sigMeta = null;
          if (ts.isStringLiteral(args[0])) {
            sigMeta = signalMetaMap.get(args[0].text) || null;
          }
          const snCode = ts.isStringLiteral(args[0])
            ? obf.emitCachedObfStringName(args[0].text)
            : `::godot::StringName(${coerceToGodotStringCode(sigArg0)})`;
          const restVars = args.slice(1).map((a, idx) => {
            const ca = compileMethodOrInitExpr(a, scopeStack);
            const forceInt = Boolean(sigMeta && sigMeta.args && sigMeta.args[idx] && sigMeta.args[idx].type === "int");
            return cppExprToVariantCode(ca, forceInt);
          });
          return {
            code: `gtx_aot_emit_signal(this->owner_, ${snCode}, { ${restVars.join(", ")} })`,
            desc: { kind: "void" },
          };
        }
        const targetMethod = methods.get(mname);
        if (targetMethod) {
          const callArgs = targetMethod.params.map((p, idx) => {
            if (idx < args.length) {
              return compileMethodOrInitExpr(args[idx], scopeStack, p.typeDesc).code;
            }
            if (p.defaultNode) {
              return compileMethodOrInitExpr(p.defaultNode, scopeStack, p.typeDesc).code;
            }
            return `${cppTypeForDescriptor(p.typeDesc)}{}`;
          });
          return {
            code: `this->${targetMethod.cppMethod}(${callArgs.join(", ")})`,
            desc: targetMethod.returnDesc,
          };
        }
        throw makeDiagnostic(
          ts,
          sf,
          relPath,
          expr,
          "UNKNOWN_THIS_METHOD",
          `调用了未在当前类中声明的方法 this.${mname}()`,
          `如为引擎节点方法，请先通过 this.getNativeNode<${baseClassName}>().${mname}(...) 调用`,
        );
      }

      // Built-in Number methods: .toString(radix), .toFixed(digits)
      if (recv.desc.kind === "number") {
        if (mname === "toString") {
          if (args.length && !(args.length === 1 && ts.isNumericLiteral(args[0]) && Number(args[0].text) === 10)) {
            throw makeDiagnostic(ts, sf, relPath, expr, "NUMBER_TO_STRING_RADIX",
              "该进制的浮点格式或 RangeError 无法精确表示", "保留 V8 的 Number.toString(radix)");
          }
          return { code: `gtx_num_to_str(${recv.code})`, desc: { kind: "string" } };
        }
        if (mname === "toFixed") {
          const digits = args.length > 0 ? coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack)) : "0.0";
          return { code: `gtx_num_to_fixed(${recv.code}, static_cast<int32_t>(${digits}))`, desc: { kind: "string" } };
        }
      }

      // Built-in String methods
      if (recv.desc.kind === "string") {
        if (mname === "charCodeAt" && args.length >= 1) {
          const idx = coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `gtx_str_char_code_at(${recv.code}, ${idx})`, desc: { kind: "number" } };
        }
        if (mname === "toUpperCase") {
          return { code: `(${recv.code}).to_upper()`, desc: { kind: "string" } };
        }
        if (mname === "toLowerCase") {
          return { code: `(${recv.code}).to_lower()`, desc: { kind: "string" } };
        }
        if (mname === "trim") {
          return { code: `(${recv.code}).strip_edges()`, desc: { kind: "string" } };
        }
        if (mname === "padStart" && args.length >= 1) {
          const targetLen = coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack));
          const padStr = args.length >= 2
            ? coerceToGodotStringCode(compileMethodOrInitExpr(args[1], scopeStack))
            : obf.emitObfString(" ");
          return { code: `gtx_str_pad_start(${recv.code}, static_cast<int32_t>(${targetLen}), ${padStr})`, desc: { kind: "string" } };
        }
        if (mname === "padEnd" && args.length >= 1) {
          const targetLen = coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack));
          const padStr = args.length >= 2
            ? coerceToGodotStringCode(compileMethodOrInitExpr(args[1], scopeStack))
            : obf.emitObfString(" ");
          return { code: `gtx_str_pad_end(${recv.code}, static_cast<int32_t>(${targetLen}), ${padStr})`, desc: { kind: "string" } };
        }
        if (mname === "includes" && args.length >= 1) {
          const sub = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `((${recv.code}).find(${sub}) >= 0)`, desc: { kind: "boolean" } };
        }
        if (mname === "startsWith" && args.length >= 1) {
          const sub = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `(${recv.code}).begins_with(${sub})`, desc: { kind: "boolean" } };
        }
        if (mname === "endsWith" && args.length >= 1) {
          const sub = coerceToGodotStringCode(compileMethodOrInitExpr(args[0], scopeStack));
          return { code: `(${recv.code}).ends_with(${sub})`, desc: { kind: "boolean" } };
        }
      }

      // Calls on helper class `this.*`
      if (recv.desc.kind === "user_this") {
        const um = recv.desc.classInfo.methods.get(mname);
        if (!um) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNKNOWN_HELPER_THIS_METHOD", `辅助类 "${recv.desc.classInfo.className}" 未声明方法 this.${mname}()`, "请在辅助类中显式声明该方法");
        }
        const callArgs = um.params.map((p, idx) => {
          if (idx < args.length) return compileMethodOrInitExpr(args[idx], scopeStack, p.typeDesc).code;
          if (p.defaultNode) return compileMethodOrInitExpr(p.defaultNode, [new Map()], p.typeDesc).code;
          return `${cppTypeForDescriptor(p.typeDesc)}{}`;
        });
        return { code: `this->${um.cppMethod}(${callArgs.join(", ")})`, desc: um.returnDesc };
      }

      // Calls on helper data class instance `obj.method(...)`
      if (recv.desc.kind === "user_class") {
        const ucls = recv.desc.classInfo || localUserClasses.get(recv.desc.className);
        const um = ucls && ucls.methods.get(mname);
        if (!um) {
          throw makeDiagnostic(ts, sf, relPath, expr, "UNKNOWN_USER_CLASS_METHOD", `辅助类 "${recv.desc.className}" 未声明方法 .${mname}()`, "请在类中显式声明该同步方法");
        }
        const callArgs = um.params.map((p, idx) => {
          if (idx < args.length) return compileMethodOrInitExpr(args[idx], scopeStack, p.typeDesc).code;
          if (p.defaultNode) return compileMethodOrInitExpr(p.defaultNode, [new Map()], p.typeDesc).code;
          return `${cppTypeForDescriptor(p.typeDesc)}{}`;
        });
        return { code: `(${recv.code})->${um.cppMethod}(${callArgs.join(", ")})`, desc: um.returnDesc };
      }

      // Built-in Vector2 / Vector3 / Vector4 / Color value methods
      if (recv.desc.kind === "struct") {
        const compiledStructArgs = args.map((a) => compileMethodOrInitExpr(a, scopeStack));
        const structCall = tryCompileStructMethodCall(recv.desc.structName, recv.code, mname, compiledStructArgs, coerceToNumberCode);
        if (structCall) return structCall;
      }

      // Built-in Map<K, V> methods
      if (recv.desc.kind === "map") {
        if (mname === "set" && args.length >= 2) {
          const k = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.keyType);
          const v = compileMethodOrInitExpr(args[1], scopeStack, recv.desc.valueType);
          return { code: `gtx_map_set(${recv.code}, ${k.code}, ${v.code})`, desc: recv.desc };
        }
        if (mname === "has" && args.length >= 1) {
          const k = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.keyType);
          return { code: `gtx_map_has(${recv.code}, ${k.code})`, desc: { kind: "boolean" } };
        }
        if (mname === "delete" && args.length >= 1) {
          const k = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.keyType);
          return { code: `gtx_map_del(${recv.code}, ${k.code})`, desc: { kind: "boolean" } };
        }
        if (mname === "clear") {
          return { code: `gtx_map_clear(${recv.code})`, desc: { kind: "void" } };
        }
        if (mname === "get") {
          throw makeDiagnostic(
            ts,
            sf,
            relPath,
            expr,
            "MAP_GET_REQUIRES_NULLISH_FALLBACK",
            `单独调用 Map.get(key) 可能产生 undefined (${expr.getText(sf)})`,
            `请写为 (map.get(key) ?? 默认值) 以编译为零开销 C++20 哈希查找`,
          );
        }
      }

      // Built-in Set<T> methods
      if (recv.desc.kind === "set") {
        if (mname === "add" && args.length >= 1) {
          const v = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_set_add(${recv.code}, ${v.code})`, desc: recv.desc };
        }
        if (mname === "has" && args.length >= 1) {
          const v = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_set_has(${recv.code}, ${v.code})`, desc: { kind: "boolean" } };
        }
        if (mname === "delete" && args.length >= 1) {
          const v = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_set_del(${recv.code}, ${v.code})`, desc: { kind: "boolean" } };
        }
        if (mname === "clear") {
          return { code: `gtx_set_clear(${recv.code})`, desc: { kind: "void" } };
        }
      }

      // Built-in Array methods: push, pop, includes, indexOf
      if (recv.desc.kind === "array") {
        if (mname === "push" && args.length >= 1) {
          const item = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_vec_push(${recv.code}, ${item.code})`, desc: { kind: "number" } };
        }
        if (mname === "pop") {
          return { code: `gtx_vec_pop(${recv.code})`, desc: recv.desc.elementType };
        }
        if (mname === "includes" && args.length >= 1) {
          const item = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_vec_includes(${recv.code}, ${item.code})`, desc: { kind: "boolean" } };
        }
        if (mname === "indexOf" && args.length >= 1) {
          const item = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_vec_index_of(${recv.code}, ${item.code})`, desc: { kind: "number" } };
        }
      }

      // Godot Object method calls!
      if (recv.desc.kind === "object") {
        requireLiveReceiver(recv, expr);
        const methodMeta = registry.lookupMethodMeta(recv.desc.className, mname);
        return boundEngineCall(recv, methodMeta, args.map(a => compileMethodOrInitExpr(a, scopeStack)), expr);
      }
    }

    throw makeDiagnostic(
      ts,
      sf,
      relPath,
      expr,
      "UNSUPPORTED_DYNAMIC_CALL",
      `函数调用 ${expr.getText(sf).slice(0, 60)} 无法静态绑定至 C++20`,
      `请确认调用目标为强类型类方法、纯 AOT 导出函数或 Godot 引擎类型方法`,
    );
  }

  function compileStatementList(stmts, scopeStack, currentMethodReturnDesc, indent = "    ") {
    const lines = [];
    for (const st of stmts) {
      lines.push(...compileStatement(st, scopeStack, currentMethodReturnDesc, indent));
    }
    return lines;
  }

  function compileStatement(st, scopeStack, currentMethodReturnDesc, indent) {
    if (ts.isEmptyStatement(st)) return [];
    if (ts.isBlock(st)) {
      scopeStack.push(new Map());
      const inner = compileStatementList(st.statements, scopeStack, currentMethodReturnDesc, `${indent}  `);
      scopeStack.pop();
      return [`${indent}{`, ...inner, `${indent}}`];
    }
    if (ts.isVariableStatement(st)) {
      const out = [];
      for (const decl of st.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) {
          throw makeDiagnostic(ts, sf, relPath, decl, "DESTRUCTURING_BINDING", "不支持动态解构变量声明", "请改为具名强类型变量声明");
        }
        let typeDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, decl.type, decl.initializer || decl, staticEnv);
        let initCompiled = null;
        if (decl.initializer) {
          initCompiled = compileMethodOrInitExpr(decl.initializer, scopeStack, typeDesc && !typeDesc.dynamic ? typeDesc : null);
          if (initCompiled.desc.owner && (st.declarationList.flags & ts.NodeFlags.Const)) typeDesc = initCompiled.desc;
          if (!typeDesc || typeDesc.dynamic || (typeDesc.kind === "null" && initCompiled.desc.kind !== "null")) {
            typeDesc = initCompiled.desc;
          }
        }
        if (!typeDesc || typeDesc.dynamic || typeDesc.kind === "null") {
          throw makeDiagnostic(
            ts,
            sf,
            relPath,
            decl,
            "UNTYPED_LOCAL_VARIABLE",
            `局部变量 "${decl.name.text}" 无法确定具体静态类型`,
            `请添加显式类型注解（如 let ${decl.name.text}: RigidBody3D | null = null）`,
          );
        }
        const cppVar = obf.nextIdent("_v");
        scopeStack[scopeStack.length - 1].set(decl.name.text, { cppVar, typeDesc });
        if (typeDesc.kind === "input_facade" || typeDesc.kind === "typed_api_token") {
          out.push(`${indent}const int32_t ${cppVar} = 0; (void)${cppVar};`);
        } else {
          const cppT = cppTypeForDescriptor(typeDesc);
          const initCode = initCompiled
            ? (typeDesc.kind === "user_class" && initCompiled.desc.kind === "null" ? "nullptr" : initCompiled.code)
            : `${cppT}{}`;
          out.push(`${indent}${cppT} ${cppVar} = ${initCode};`);
        }
      }
      return out;
    }
    if (ts.isExpressionStatement(st)) {
      const ce = compileMethodOrInitExpr(st.expression, scopeStack);
      return [`${indent}${ce.code};`];
    }
    if (ts.isReturnStatement(st)) {
      if (!st.expression || currentMethodReturnDesc.kind === "void") {
        return st.expression
          ? [`${indent}(void)(${compileMethodOrInitExpr(st.expression, scopeStack).code});`, `${indent}return;`]
          : [`${indent}return;`];
      }
      const rv = compileMethodOrInitExpr(st.expression, scopeStack, currentMethodReturnDesc);
      return [`${indent}return ${rv.code};`];
    }
    if (ts.isIfStatement(st)) {
      const cond = compileMethodOrInitExpr(st.expression, scopeStack);
      scopeStack.push(new Map());
      const thenLines = ts.isBlock(st.thenStatement)
        ? compileStatementList(st.thenStatement.statements, scopeStack, currentMethodReturnDesc, `${indent}  `)
        : compileStatement(st.thenStatement, scopeStack, currentMethodReturnDesc, `${indent}  `);
      scopeStack.pop();
      const res = [`${indent}if (${coerceToBoolCode(cond)}) {`, ...thenLines, `${indent}}`];
      if (st.elseStatement) {
        scopeStack.push(new Map());
        const elseLines = ts.isBlock(st.elseStatement)
          ? compileStatementList(st.elseStatement.statements, scopeStack, currentMethodReturnDesc, `${indent}  `)
          : compileStatement(st.elseStatement, scopeStack, currentMethodReturnDesc, `${indent}  `);
        scopeStack.pop();
        res[res.length - 1] = `${indent}} else {`;
        res.push(...elseLines, `${indent}}`);
      }
      return res;
    }
    if (ts.isDoStatement(st)) {
      activeSwitchEndLabels.push(null); // inner loop owns `break;` directly
      scopeStack.push(new Map());
      const bodyLines = ts.isBlock(st.statement)
        ? compileStatementList(st.statement.statements, scopeStack, currentMethodReturnDesc, `${indent}  `)
        : compileStatement(st.statement, scopeStack, currentMethodReturnDesc, `${indent}  `);
      scopeStack.pop();
      activeSwitchEndLabels.pop();
      const cond = compileMethodOrInitExpr(st.expression, scopeStack);
      return [`${indent}do {`, ...bodyLines, `${indent}} while (${coerceToBoolCode(cond)});`];
    }
    if (ts.isWhileStatement(st)) {
      const cond = compileMethodOrInitExpr(st.expression, scopeStack);
      activeSwitchEndLabels.push(null);
      scopeStack.push(new Map());
      const bodyLines = ts.isBlock(st.statement)
        ? compileStatementList(st.statement.statements, scopeStack, currentMethodReturnDesc, `${indent}  `)
        : compileStatement(st.statement, scopeStack, currentMethodReturnDesc, `${indent}  `);
      scopeStack.pop();
      activeSwitchEndLabels.pop();
      return [`${indent}while (${coerceToBoolCode(cond)}) {`, ...bodyLines, `${indent}}`];
    }
    if (ts.isForOfStatement(st)) {
      if (st.awaitModifier || !ts.isVariableDeclarationList(st.initializer) || st.initializer.declarations.length !== 1) {
        throw makeDiagnostic(ts, sf, relPath, st, "UNSUPPORTED_FOR_OF", "不支持 for await...of 或复杂 for...of 绑定", "请使用标准 for (const item of list)");
      }
      const vDecl = st.initializer.declarations[0];
      if (!ts.isIdentifier(vDecl.name)) {
        throw makeDiagnostic(ts, sf, relPath, vDecl, "DESTRUCTURING_FOR_OF", "不支持 for...of 解构绑定", "请使用具名循环变量");
      }
      const iterExpr = compileMethodOrInitExpr(st.expression, scopeStack);
      let elemDesc = null;
      let rangeCode = "";
      if (iterExpr.desc.kind === "array") {
        elemDesc = iterExpr.desc.elementType;
        rangeCode = iterExpr.code;
      } else if (iterExpr.desc.kind === "set") {
        elemDesc = iterExpr.desc.elementType;
        rangeCode = `(*(${iterExpr.code}))`;
      } else {
        throw makeDiagnostic(ts, sf, relPath, st.expression, "UNSUPPORTED_FOR_OF_TARGET", "for...of 仅支持强类型数组 T[] 或 Set<T>", "请对强类型数组或 Set 使用 for...of");
      }
      const cppElemVar = obf.nextIdent("_it");
      const cppRangeHold = obf.nextIdent("_rng");
      activeSwitchEndLabels.push(null);
      scopeStack.push(new Map([[vDecl.name.text, { cppVar: cppElemVar, typeDesc: elemDesc }]]));
      const bodyLines = ts.isBlock(st.statement)
        ? compileStatementList(st.statement.statements, scopeStack, currentMethodReturnDesc, `${indent}    `)
        : compileStatement(st.statement, scopeStack, currentMethodReturnDesc, `${indent}    `);
      scopeStack.pop();
      activeSwitchEndLabels.pop();
      if (iterExpr.desc.kind === "set") {
        return [
          `${indent}{`,
          `${indent}  const auto ${cppRangeHold} = (${iterExpr.code});`,
          `${indent}  if (${cppRangeHold}) {`,
          `${indent}    for (${cppTypeForDescriptor(elemDesc)} ${cppElemVar} : *${cppRangeHold}) {`,
          ...bodyLines,
          `${indent}    }`,
          `${indent}  }`,
          `${indent}}`,
        ];
      }
      return [
        `${indent}{`,
        `${indent}  const auto &${cppRangeHold} = (${rangeCode});`,
        `${indent}  for (${cppTypeForDescriptor(elemDesc)} ${cppElemVar} : ${cppRangeHold}) {`,
        ...bodyLines,
        `${indent}  }`,
        `${indent}}`,
      ];
    }
    if (ts.isForStatement(st)) {
      activeSwitchEndLabels.push(null);
      scopeStack.push(new Map());
      const out = [`${indent}{`];
      if (st.initializer) {
        if (ts.isVariableDeclarationList(st.initializer)) {
          for (const decl of st.initializer.declarations) {
            if (!ts.isIdentifier(decl.name)) {
              throw makeDiagnostic(ts, sf, relPath, decl, "DESTRUCTURING_FOR_INIT", "不支持 for 解构初始化", "请使用普通循环变量");
            }
            const initCompiled = decl.initializer
              ? compileMethodOrInitExpr(decl.initializer, scopeStack)
              : { code: numberLiteral(0), desc: { kind: "number" } };
            const cppVar = obf.nextIdent("_i");
            scopeStack[scopeStack.length - 1].set(decl.name.text, { cppVar, typeDesc: initCompiled.desc });
            out.push(`${indent}  ${cppTypeForDescriptor(initCompiled.desc)} ${cppVar} = ${initCompiled.code};`);
          }
        } else {
          out.push(`${indent}  ${compileMethodOrInitExpr(st.initializer, scopeStack).code};`);
        }
      }
      const condCode = st.condition ? coerceToBoolCode(compileMethodOrInitExpr(st.condition, scopeStack)) : "true";
      const incCode = st.incrementor ? compileMethodOrInitExpr(st.incrementor, scopeStack).code : "";
      const bodyLines = ts.isBlock(st.statement)
        ? compileStatementList(st.statement.statements, scopeStack, currentMethodReturnDesc, `${indent}    `)
        : compileStatement(st.statement, scopeStack, currentMethodReturnDesc, `${indent}    `);
      out.push(`${indent}  for (; ${condCode}; ${incCode}) {`, ...bodyLines, `${indent}  }`, `${indent}}`);
      scopeStack.pop();
      activeSwitchEndLabels.pop();
      return out;
    }
    if (ts.isSwitchStatement(st)) {
      const disc = compileMethodOrInitExpr(st.expression, scopeStack);
      if (!["number", "string", "boolean"].includes(disc.desc.kind)) {
        throw makeDiagnostic(ts, sf, relPath, st.expression, "UNSUPPORTED_SWITCH_TYPE", "switch 判别式仅支持数值、枚举、字符串或布尔值", "请对标量或枚举类型使用 switch");
      }
      const discVar = obf.nextIdent("_sw");
      const endLabel = obf.nextIdent("_sw_end");
      // Group consecutive empty case labels (`case A: case B: { ... break; }`) and ensure non-empty cases terminate with break/return/continue
      const groups = [];
      let pendingTests = [];
      let defaultStmts = null;
      const clauses = st.caseBlock.clauses;
      for (let ci = 0; ci < clauses.length; ci += 1) {
        const cl = clauses[ci];
        if (ts.isCaseClause(cl)) {
          const cExpr = compileMethodOrInitExpr(cl.expression, scopeStack, disc.desc);
          pendingTests.push(`(${discVar} == (${cExpr.code}))`);
          if (cl.statements.length === 0) continue;
          const lastStmt = cl.statements[cl.statements.length - 1];
          const unwrappedLast = ts.isBlock(lastStmt) && lastStmt.statements.length > 0
            ? lastStmt.statements[lastStmt.statements.length - 1]
            : lastStmt;
          const terminates =
            ci === clauses.length - 1 ||
            ts.isBreakStatement(unwrappedLast) ||
            ts.isReturnStatement(unwrappedLast) ||
            ts.isContinueStatement(unwrappedLast);
          if (!terminates) {
            throw makeDiagnostic(ts, sf, relPath, cl, "SWITCH_NON_EMPTY_FALLTHROUGH", "非空 switch case 分支存在隐式穿透 (fallthrough)", "请在非空 case 末尾显式添加 break 或 return");
          }
          groups.push({ tests: pendingTests, statements: cl.statements });
          pendingTests = [];
        } else {
          if (pendingTests.length > 0) {
            throw makeDiagnostic(ts, sf, relPath, cl, "SWITCH_CASE_INTO_DEFAULT", "空 case 标签穿透至 default 分支", "请为 case 分支提供独立语句块或合并进 default");
          }
          defaultStmts = cl.statements;
        }
      }
      activeSwitchEndLabels.push(endLabel);
      const out = [`${indent}{`, `${indent}  const ${cppTypeForDescriptor(disc.desc)} ${discVar} = (${disc.code});`];
      groups.forEach((grp, idx) => {
        scopeStack.push(new Map());
        const body = compileStatementList(grp.statements, scopeStack, currentMethodReturnDesc, `${indent}    `);
        scopeStack.pop();
        const head = idx === 0 ? "if" : "} else if";
        out.push(`${indent}  ${head} (${grp.tests.join(" || ")}) {`, ...body);
      });
      if (defaultStmts && defaultStmts.length > 0) {
        scopeStack.push(new Map());
        const defBody = compileStatementList(defaultStmts, scopeStack, currentMethodReturnDesc, `${indent}    `);
        scopeStack.pop();
        if (groups.length > 0) {
          out.push(`${indent}  } else {`, ...defBody, `${indent}  }`);
        } else {
          out.push(...defBody);
        }
      } else if (groups.length > 0) {
        out.push(`${indent}  }`);
      }
      out.push(`${indent}  ${endLabel}:;`, `${indent}}`);
      activeSwitchEndLabels.pop();
      return out;
    }
    if (ts.isBreakStatement(st)) {
      const topSwitchLabel = activeSwitchEndLabels.length > 0 ? activeSwitchEndLabels[activeSwitchEndLabels.length - 1] : null;
      if (topSwitchLabel) {
        return [`${indent}goto ${topSwitchLabel};`];
      }
      return [`${indent}break;`];
    }
    if (ts.isContinueStatement(st)) return [`${indent}continue;`];

    throw makeDiagnostic(
      ts,
      sf,
      relPath,
      st,
      "UNSUPPORTED_STATEMENT",
      `语句 (${ts.SyntaxKind[st.kind]}) 暂不支持编译为 C++20`,
      `建议改写为标准 if / for / while 强类型控制流`,
    );
  }

  try {
    const helperCppLines = [];
    // 1. Emit same-file helper data classes (`struct GtxUsrCls_xxx`)
    for (const ucls of localUserClasses.values()) {
      if (!ucls.decl || ucls.decl.getSourceFile() !== sf) continue; // imported from another module
      const prevThisCtx = activeThisContext;
      activeThisContext = { kind: "user_class", classInfo: ucls };
      const uFieldLines = [];
      const uDefaultInitLines = [];
      for (const uf of ucls.fields.values()) {
        const cppT = cppTypeForDescriptor(uf.typeDesc);
        uFieldLines.push(`  ${cppT} ${uf.cppField}{};`);
        if (uf.initNode) {
          const ci = compileMethodOrInitExpr(uf.initNode, [new Map()], uf.typeDesc);
          uDefaultInitLines.push(`    this->${uf.cppField} = ${uf.typeDesc.kind === "user_class" && ci.desc.kind === "null" ? "nullptr" : ci.code};`);
        }
      }
      const uCtorSig = ucls.ctorParams.map((cp) => `${cppTypeForDescriptor(cp.typeDesc)} ${cp.cppParam}`);
      const uCtorBody = [...uDefaultInitLines];
      const ctorScope = new Map();
      for (const cp of ucls.ctorParams) {
        ctorScope.set(cp.name, { cppVar: cp.cppParam, typeDesc: cp.typeDesc });
        if (cp.isParamProp && ucls.fields.has(cp.name)) {
          uCtorBody.push(`    this->${ucls.fields.get(cp.name).cppField} = ${cp.cppParam};`);
        }
      }
      if (ucls.ctorDecl && ucls.ctorDecl.body) {
        uCtorBody.push(...compileStatementList(ucls.ctorDecl.body.statements, [ctorScope], { kind: "void" }, "    "));
      }
      const uMethodLines = [];
      for (const um of ucls.methods.values()) {
        const mScope = new Map();
        const mSig = um.params.map((p) => {
          mScope.set(p.name, { cppVar: p.cppParam, typeDesc: p.typeDesc });
          return `${cppTypeForDescriptor(p.typeDesc)} ${p.cppParam}`;
        });
        entryConstants = containsLoop(um.decl.body) ? new Map() : null;
        const mBody = compileStatementList(um.decl.body.statements, [mScope], um.returnDesc, "    ");
        const hoistedConsts = entryConstants
          ? Array.from(entryConstants, ([value, name]) => `    const double ${name} = ${obf.emitObfNumber(value)};`)
          : [];
        entryConstants = null;
        uMethodLines.push(
          `  ${cppTypeForDescriptor(um.returnDesc)} ${um.cppMethod}(${mSig.join(", ")}) noexcept {`,
          ...hoistedConsts,
          ...mBody,
          ...(um.returnDesc.kind === "void" ? [] : [`    return ${cppTypeForDescriptor(um.returnDesc)}{};`]),
          `  }`,
        );
      }
      activeThisContext = prevThisCtx;
      helperCppLines.push(
        `struct ${ucls.cppStructName} final {`,
        ...uFieldLines,
        `  ${ucls.ctorParams.length === 1 ? "explicit " : ""}${ucls.cppStructName}(${uCtorSig.join(", ")}) noexcept {`,
        ...uCtorBody,
        `  }`,
        ...uMethodLines,
        `};`,
      );
    }

    // 2. Emit same-file standalone helper functions
    for (const fnSpec of localFunctions.values()) {
      if (!fnSpec.decl || fnSpec.decl.getSourceFile() !== sf) continue; // imported from another module
      const prevThisCtx = activeThisContext;
      activeThisContext = { kind: "none" };
      const fScope = new Map();
      const fSig = fnSpec.params.map((p) => {
        fScope.set(p.name, { cppVar: p.cppParam, typeDesc: p.typeDesc });
        return `${cppTypeForDescriptor(p.typeDesc)} ${p.cppParam}`;
      });
      entryConstants = containsLoop(fnSpec.decl.body) ? new Map() : null;
      const fBody = compileStatementList(fnSpec.decl.body.statements, [fScope], fnSpec.returnDesc, "  ");
      const hoistedConsts = entryConstants
        ? Array.from(entryConstants, ([value, name]) => `  const double ${name} = ${obf.emitObfNumber(value)};`)
        : [];
      entryConstants = null;
      activeThisContext = prevThisCtx;
      helperCppLines.push(
        `inline ${cppTypeForDescriptor(fnSpec.returnDesc)} ${fnSpec.cppFnName}(${fSig.join(", ")}) noexcept {`,
        ...hoistedConsts,
        ...fBody,
        ...(fnSpec.returnDesc.kind === "void" ? [] : [`  return ${cppTypeForDescriptor(fnSpec.returnDesc)}{};`]),
        `}`,
      );
    }

    if (helperModuleMode) {
      const totalExported =
        exportedEnums.size + exportedConsts.size + exportedUserClasses.size + exportedFunctions.size;
      if (totalExported === 0) {
        return {
          eligible: false,
          isGdClass: false,
          diagnostics: [
            makeDiagnostic(ts, sf, relPath, sf, "EMPTY_HELPER_EXPORTS", "模块未导出任何静态强类型符号", "保留 V8 模块执行"),
          ],
        };
      }
      return {
        eligible: true,
        isGdClass: false,
        isHelperModule: true,
        cppHelperLines: helperCppLines,
        engineClasses,
        exports: {
          enums: exportedEnums,
          consts: exportedConsts,
          userClasses: exportedUserClasses,
          functions: exportedFunctions,
        },
        exportedSymbolCount: totalExported,
        diagnostics: [],
      };
    }

    const fieldLines = [];
    const ctorInitLines = [];
    for (const fld of fields.values()) {
      const cppT = cppTypeForDescriptor(fld.typeDesc);
      fieldLines.push(`  ${cppT} ${fld.cppField}{};`);
      if (fld.initNode) {
        const compiledInit = compileMethodOrInitExpr(fld.initNode, [new Map()], fld.typeDesc);
        if (fld.typeDesc.kind === "object" && compiledInit.desc.kind === "null") {
          ctorInitLines.push(`    this->${fld.cppField} = GtxAotObj();`);
        } else if (fld.typeDesc.kind === "user_class" && compiledInit.desc.kind === "null") {
          ctorInitLines.push(`    this->${fld.cppField} = nullptr;`);
        } else {
          ctorInitLines.push(`    this->${fld.cppField} = ${compiledInit.code};`);
        }
      }
    }

    const methodLines = [];
    for (const m of methods.values()) {
      const scope = new Map();
      const paramSig = m.params.map((p) => {
        scope.set(p.name, { cppVar: p.cppParam, typeDesc: p.typeDesc });
        return `${cppTypeForDescriptor(p.typeDesc)} ${p.cppParam}`;
      });
      const hot = hooks.update.includes(m.name) || hooks.physics_update.includes(m.name) || containsLoop(m.decl.body);
      entryConstants = hot ? new Map() : null;
      const bodyLines = compileStatementList(m.decl.body.statements, [scope], m.returnDesc, "      ");
      if (hot) {
        methodLines.push(`  ${cppTypeForDescriptor(m.returnDesc)} ${m.cppMethod}(${paramSig.join(", ")}) noexcept {`,
          ...Array.from(entryConstants, ([value, name]) => `    const double ${name} = ${obf.emitObfNumber(value)};`),
          ...bodyLines, ...(m.returnDesc.kind === "void" ? [] : [`    return ${cppTypeForDescriptor(m.returnDesc)}{};`]), "  }");
        entryConstants = null;
        continue;
      }
      // Opaque-predicate multi-block MBA wrapper so every C++20 class method resists linear CFG lifting
      const stSeed = (obf.nextU32() & 0x7fff) | 0x101;
      const stEntry = stSeed ^ 0x55aa;
      const stExit = stSeed ^ 0x3c69;
      methodLines.push(
        `  ${cppTypeForDescriptor(m.returnDesc)} ${m.cppMethod}(${paramSig.join(", ")}) noexcept {`,
        `    volatile uint32_t _opq = gtx_rt_zero();`,
        `    uint32_t _st = ${formatHexU32(stEntry)} ^ _opq;`,
        `    while (_st != ${formatHexU32(stExit)}) {`,
        `      switch (_st) {`,
        `        case ${formatHexU32(stEntry)}: {`,
        ...bodyLines,
        m.returnDesc.kind === "void" ? `          _st = ${formatHexU32(stExit)}; break;` : `          return ${cppTypeForDescriptor(m.returnDesc)}{};`,
        `        }`,
        `        default: _st = ${formatHexU32(stExit)}; break;`,
        `      }`,
        `    }`,
        ...(m.returnDesc.kind === "void" ? [] : [`    return ${cppTypeForDescriptor(m.returnDesc)}{};`]),
        `  }`,
      );
    }

    // Build vtable hooks using 64-bit FNV-1a hashes (ZERO plaintext class/field/method names in C++!)
    const classHash64 = fnv1a64BigInt(authoringMeta.className);
    const pick = names => names.map(name => methods.get(name)).find(Boolean);
    const readyMethod = pick(hooks.start);
    const processMethod = pick(hooks.update);
    const physicsMethod = pick(hooks.physics_update);
    const exitMethod = pick(hooks.exit_tree);
    if (pick(hooks.input)) {
      throw makeDiagnostic(ts, sf, relPath, targetClassDecl, "INPUT_EVENT_REQUIRES_V8",
        "本机 AOT vtable 尚未传递 InputEvent 包装对象", "保留 V8 输入事件派发");
    }

    const setPropCases = [];
    const getPropCases = [];
    for (const fld of fields.values()) {
      if (!fld.isExport) continue;
      const ph = formatHexU64(fnv1a64BigInt(fld.name));
      setPropCases.push(
        `      case ${ph}: self->${fld.cppField} = ${variantToCppExpr("val", fld.typeDesc)}; return true;`,
      );
      getPropCases.push(
        `      case ${ph}: *out_val = ${cppExprToVariantCode({ code: `self->${fld.cppField}`, desc: fld.typeDesc })}; return true;`,
      );
    }

    const lifecycleNames = new Set(Object.values(hooks).flat());
    const callMethodCases = [];
    for (const m of methods.values()) {
      if (m.isPrivate || lifecycleNames.has(m.name)) continue;
      const mh = formatHexU64(fnv1a64BigInt(m.name));
      const argExtracts = m.params.map((p, idx) => {
        const fallbackCode = p.defaultNode
          ? compileMethodOrInitExpr(p.defaultNode, [new Map()], p.typeDesc).code
          : `${cppTypeForDescriptor(p.typeDesc)}{}`;
        const extracted = variantToCppExpr(`(*args[${idx}])`, p.typeDesc);
        return `(arg_count > ${idx} && args != nullptr && args[${idx}] != nullptr) ? (${extracted}) : (${fallbackCode})`;
      });
      if (m.returnDesc.kind === "void") {
        callMethodCases.push(
          `      case ${mh}: { self->${m.cppMethod}(${argExtracts.join(", ")}); if (out_ret) *out_ret = ::godot::Variant(); return true; }`,
        );
      } else {
        const callExpr = `self->${m.cppMethod}(${argExtracts.join(", ")})`;
        callMethodCases.push(
          `      case ${mh}: { auto _r = ${callExpr}; if (out_ret) *out_ret = ${cppExprToVariantCode({ code: "_r", desc: m.returnDesc })}; return true; }`,
        );
      }
    }

    const vtableName = obf.nextIdent("kVt");
    const cppStructLines = [
      ...helperCppLines,
      `struct ${cppStructName} final {`,
      `  ::godot::Object *owner_ = nullptr;`,
      `  GtxInputEdgeState _input_facade{};`,
      ...fieldLines,
      `  explicit ${cppStructName}(::godot::Object *owner) noexcept : owner_(owner) {`,
      ...ctorInitLines,
      `  }`,
      ...methodLines,
      `};`,
      `static const ::godot::GodotTSXNativeAotClassVTable ${vtableName} = {`,
      `  [](::godot::Object *owner) noexcept -> void * { return new (std::nothrow) ${cppStructName}(owner); },`,
      `  [](void *st) noexcept { delete static_cast<${cppStructName} *>(st); },`,
      readyMethod
        ? `  [](void *st) noexcept { auto *self = static_cast<${cppStructName} *>(st); self->${readyMethod.cppMethod}(); },`
        : `  nullptr,`,
      processMethod
        ? (processMethod.params.length >= 1
            ? `  [](void *st, double dt) noexcept { static_cast<${cppStructName} *>(st)->${processMethod.cppMethod}(dt); },`
            : `  [](void *st, double) noexcept { static_cast<${cppStructName} *>(st)->${processMethod.cppMethod}(); },`)
        : `  nullptr,`,
      physicsMethod
        ? (physicsMethod.params.length >= 1
            ? `  [](void *st, double dt) noexcept { static_cast<${cppStructName} *>(st)->${physicsMethod.cppMethod}(dt); },`
            : `  [](void *st, double) noexcept { static_cast<${cppStructName} *>(st)->${physicsMethod.cppMethod}(); },`)
        : `  nullptr,`,
      `  nullptr,`,
      exitMethod
        ? `  [](void *st) noexcept { static_cast<${cppStructName} *>(st)->${exitMethod.cppMethod}(); },`
        : `  nullptr,`,
      setPropCases.length > 0
        ? [
            `  [](void *st, uint64_t name_hash, const ::godot::Variant &val) noexcept -> bool {`,
            `    auto *self = static_cast<${cppStructName} *>(st);`,
            `    switch (name_hash) {`,
            ...setPropCases,
            `      default: return false;`,
            `    }`,
            `  },`,
          ].join("\n")
        : `  nullptr,`,
      getPropCases.length > 0
        ? [
            `  [](const void *st, uint64_t name_hash, ::godot::Variant *out_val) noexcept -> bool {`,
            `    const auto *self = static_cast<const ${cppStructName} *>(st);`,
            `    switch (name_hash) {`,
            ...getPropCases,
            `      default: return false;`,
            `    }`,
            `  },`,
          ].join("\n")
        : `  nullptr,`,
      callMethodCases.length > 0
        ? [
            `  [](void *st, uint64_t name_hash, const ::godot::Variant **args, int arg_count, ::godot::Variant *out_ret) noexcept -> bool {`,
            `    auto *self = static_cast<${cppStructName} *>(st);`,
            `    switch (name_hash) {`,
            ...callMethodCases,
            `      default: return false;`,
            `    }`,
            `  },`,
          ].join("\n")
        : `  nullptr,`,
      `};`,
    ];

    return {
      eligible: true,
      isGdClass: true,
      authoringMeta,
      className: authoringMeta.className,
      classHash64,
      vtableName,
      cppStructLines,
      engineClasses,
      fieldCount: fields.size,
      methodCount: methods.size,
      diagnostics: [],
    };
  } catch (diagOrErr) {
    if (diagOrErr && diagOrErr.code && diagOrErr.reason) {
      diagnostics.push(diagOrErr);
      return { eligible: false, isGdClass: !helperModuleMode, authoringMeta, diagnostics };
    }
    diagnostics.push(
      makeDiagnostic(
        ts,
        sf,
        relPath,
        targetClassDecl || sf,
        "AOT_CODEGEN_FALLBACK",
        `C++20 代码生成回退：${diagOrErr && diagOrErr.message ? diagOrErr.message : String(diagOrErr)}`,
        `该脚本已安全自动回退至 V8 字节码管线`,
      ),
    );
    return { eligible: false, isGdClass: !helperModuleMode, authoringMeta, diagnostics };
  }
}

function buildGdClassRuntimePreambleCpp(maskKey64) {
  return [
    "#include \"godottsx_bundle_crypto.h\"",
    "#include \"godottsx_native_class_registry.h\"",
    "#include <gdextension_interface.h>",
    "#include <godot_cpp/classes/input.hpp>",
    "#include <godot_cpp/classes/node.hpp>",
    "#include <godot_cpp/classes/ref.hpp>",
    "#include <godot_cpp/classes/ref_counted.hpp>",
    "#include <godot_cpp/classes/time.hpp>",
    "#include <godot_cpp/core/class_db.hpp>",
    "#include <godot_cpp/core/object.hpp>",
    "#include <godot_cpp/core/object_id.hpp>",
    "#include <godot_cpp/variant/color.hpp>",
    "#include <godot_cpp/variant/node_path.hpp>",
    "#include <godot_cpp/variant/string.hpp>",
    "#include <godot_cpp/variant/string_name.hpp>",
    "#include <godot_cpp/variant/utility_functions.hpp>",
    "#include <godot_cpp/variant/variant.hpp>",
    "#include <godot_cpp/variant/vector2.hpp>",
    "#include <godot_cpp/variant/vector3.hpp>",
    "#include <godot_cpp/variant/vector4.hpp>",
    "#include \"godottsx_js_number_format.h\"",
    "#include <cstdlib>",
    "#include <string>",
    "#include <string_view>",
    "#include <cmath>",
    "#include <cstdint>",
    "#include <cstdio>",
    "#include <cstring>",
    "#include <initializer_list>",
    "#include <limits>",
    "#include <new>",
    "#include <vector>",
    buildTs2CppV2ContainersPreambleCpp(),
    "",
    "namespace {",
    `static volatile uint64_t g_gtx_cls_const_key = ${formatHexU64(maskKey64)};`,
    "static volatile uint32_t g_gtx_cls_rt_zero = 0u;",
    "",
    "inline uint32_t gtx_rt_zero() noexcept { return g_gtx_cls_rt_zero; }",
    "",
    "inline double gtx_unmask_f64(uint64_t masked, uint64_t salt) noexcept {",
    "  const uint64_t bits = masked ^ g_gtx_cls_const_key ^ salt;",
    "  double out = 0.0;",
    "  std::memcpy(&out, &bits, sizeof(double));",
    "  return out;",
    "}",
    "",
    "inline int64_t gtx_unmask_i64(uint64_t masked, uint64_t salt) noexcept {",
    "  return static_cast<int64_t>(masked ^ g_gtx_cls_const_key ^ salt);",
    "}",
    "",
    "inline int32_t gtx_js_to_i32(double v) noexcept {",
    "  if (!std::isfinite(v) || v == 0.0) return 0;",
    "  const double t = std::trunc(v);",
    "  const double m = std::fmod(t, 4294967296.0);",
    "  uint32_t u = static_cast<uint32_t>(m < 0.0 ? (m + 4294967296.0) : m);",
    "  return static_cast<int32_t>(u);",
    "}",
    "",
    "inline uint32_t gtx_js_to_u32(double v) noexcept {",
    "  return static_cast<uint32_t>(gtx_js_to_i32(v));",
    "}",
    "",
    "inline bool gtx_truthy_num(double v) noexcept {",
    "  return !std::isnan(v) && v != 0.0;",
    "}",
    "",
    "inline double gtx_js_round(double x) noexcept {",
    "  if (!std::isfinite(x) || x == 0.0) return x;",
    "  const double lower = std::floor(x);",
    "  if (lower == x) return x;",
    "  const double result = x - lower < 0.5 ? lower : lower + 1.0;",
    "  return result == 0.0 ? std::copysign(0.0, x) : result;",
    "}",
    "",
    "inline double gtx_str_to_num(const ::godot::String &s) noexcept {",
    "  const ::godot::String t = s.strip_edges();",
    "  if (t.is_empty()) return 0.0;",
    "  return t.is_valid_float() || t.is_valid_int() ? t.to_float() : std::numeric_limits<double>::quiet_NaN();",
    "}",
    "",
    "inline ::godot::String gtx_num_to_str(double v) noexcept {",
    "  char buf[64];",
    "  const auto length = godottsx_format_js_number(v, buf);",
    "  return ::godot::String::utf8(buf, length);",
    "}",
    "",
    "inline ::godot::String gtx_num_to_fixed(double v, int32_t digits) noexcept {",
    "  const int d = digits < 0 ? 0 : (digits > 20 ? 20 : digits);",
    "  char buf[96];",
    "  std::snprintf(buf, sizeof(buf), \"%.*f\", d, v);",
    "  return ::godot::String::utf8(buf);",
    "}",
    "",
    "inline double gtx_str_char_code_at(const ::godot::String &s, double idx_f) noexcept {",
    "  const int64_t idx = static_cast<int64_t>(std::trunc(idx_f));",
    "  if (idx < 0 || idx >= s.length()) return std::numeric_limits<double>::quiet_NaN();",
    "  return static_cast<double>(static_cast<uint32_t>(s[idx]));",
    "}",
    "",
    "inline ::godot::String gtx_str_pad_start(const ::godot::String &s, int32_t target_len, const ::godot::String &pad) noexcept {",
    "  if (s.length() >= target_len || pad.is_empty()) return s;",
    "  const int64_t need = static_cast<int64_t>(target_len) - s.length();",
    "  ::godot::String prefix;",
    "  while (prefix.length() < need) prefix += pad;",
    "  return prefix.substr(0, need) + s;",
    "}",
    "",
    "inline ::godot::String gtx_str_pad_end(const ::godot::String &s, int32_t target_len, const ::godot::String &pad) noexcept {",
    "  if (s.length() >= target_len || pad.is_empty()) return s;",
    "  const int64_t need = static_cast<int64_t>(target_len) - s.length();",
    "  ::godot::String suffix;",
    "  while (suffix.length() < need) suffix += pad;",
    "  return s + suffix.substr(0, need);",
    "}",
    "",
    "template <typename T>",
    "inline T gtx_vec_at(const std::vector<T> &v, double idx_f) noexcept {",
    "  const int64_t i = static_cast<int64_t>(std::trunc(idx_f));",
    "  if (i < 0 || static_cast<size_t>(i) >= v.size()) return T{};",
    "  return v[static_cast<size_t>(i)];",
    "}",
    "",
    "template <typename T>",
    "inline double gtx_vec_push(std::vector<T> &v, const T &val) noexcept {",
    "  v.push_back(val);",
    "  return static_cast<double>(v.size());",
    "}",
    "",
    "template <typename T>",
    "inline T gtx_vec_pop(std::vector<T> &v) noexcept {",
    "  if (v.empty()) return T{};",
    "  T out = std::move(v.back());",
    "  v.pop_back();",
    "  return out;",
    "}",
    "",
    "struct GtxAotObj final {",
    "  uint64_t id = 0;",
    "  ::godot::Ref<::godot::RefCounted> rc;",
    "",
    "  static GtxAotObj from_owner(::godot::Object *obj) noexcept {",
    "    GtxAotObj h;",
    "    if (obj != nullptr) {",
    "      h.id = obj->get_instance_id();",
    "      if (auto *r = ::godot::Object::cast_to<::godot::RefCounted>(obj)) {",
    "        h.rc = ::godot::Ref<::godot::RefCounted>(r);",
    "      }",
    "    }",
    "    return h;",
    "  }",
    "",
    "  static GtxAotObj from_variant(const ::godot::Variant &v) noexcept {",
    "    if (v.get_type() != ::godot::Variant::OBJECT) return GtxAotObj();",
    "    ::godot::Object *obj = v;",
    "    return from_owner(obj);",
    "  }",
    "",
    "  ::godot::Object *resolve() const noexcept {",
    "    if (rc.is_valid()) return rc.ptr();",
    "    if (id == 0u) return nullptr;",
    "    return ::godot::ObjectDB::get_instance(id);",
    "  }",
    "",
    "  bool is_valid() const noexcept { return resolve() != nullptr; }",
    "",
    "  ::godot::Variant to_variant() const noexcept {",
    "    if (rc.is_valid()) return ::godot::Variant(rc);",
    "    ::godot::Object *obj = resolve();",
    "    return obj != nullptr ? ::godot::Variant(obj) : ::godot::Variant();",
    "  }",
    "};",
    "",
    "inline GtxAotObj gtx_aot_instantiate(const ::godot::StringName &cls_name) noexcept {",
    "  ::godot::Variant inst = ::godot::ClassDB::instantiate(cls_name);",
    "  return GtxAotObj::from_variant(inst);",
    "}",
    "",
    "inline void gtx_aot_emit_signal(::godot::Object *owner, const ::godot::StringName &sig, std::initializer_list<::godot::Variant> args) noexcept {",
    "  if (owner == nullptr) return;",
    "  static const ::godot::StringName kEmit(\"emit_signal\");",
    "  ::godot::Array arr;",
    "  arr.push_back(sig);",
    "  for (const auto &a : args) arr.push_back(a);",
    "  owner->callv(kEmit, arr);",
    "}",
    "",
    "struct GtxInputEdgeState final {",
    "  uint32_t down_mask = 0u;",
    "  uint32_t up_mask = 0u;",
    "  bool is_mouse_pressed(int32_t button) const noexcept {",
    "    ::godot::Input *inp = ::godot::Input::get_singleton();",
    "    return inp != nullptr && inp->is_mouse_button_pressed(static_cast<::godot::MouseButton>(button));",
    "  }",
    "  bool is_mouse_down(int32_t button) noexcept {",
    "    const bool pressed = is_mouse_pressed(button);",
    "    if (button >= 0 && button <= 30) {",
    "      const uint32_t bit = 1u << static_cast<uint32_t>(button);",
    "      const bool prev = (down_mask & bit) != 0u;",
    "      if (pressed != prev) {",
    "        down_mask ^= bit;",
    "        return pressed;",
    "      }",
    "    }",
    "    return false;",
    "  }",
    "  bool is_mouse_up(int32_t button) noexcept {",
    "    const bool pressed = is_mouse_pressed(button);",
    "    if (button >= 0 && button <= 30) {",
    "      const uint32_t bit = 1u << static_cast<uint32_t>(button);",
    "      const bool prev = (up_mask & bit) != 0u;",
    "      if (pressed != prev) {",
    "        up_mask ^= bit;",
    "        return !pressed;",
    "      }",
    "    }",
    "    return false;",
    "  }",
    "};",
    "",
    "inline double gtx_context_now_ms() noexcept {",
    "  ::godot::Time *tm = ::godot::Time::get_singleton();",
    "  return tm != nullptr ? (static_cast<double>(tm->get_ticks_usec()) / 1000.0) : 0.0;",
    "}",
    "",
    "inline ::godot::Variant gtx_invoke_pure_aot_slot(uint32_t slot_id, std::initializer_list<::godot::Variant> args) noexcept {",
    "  ::godot::GodotTSXAotDispatchFn dispatch = nullptr;",
    "  const ::godot::GodotTSXAotHostApi *host = nullptr;",
    "  if (!::godot::godottsx_try_acquire_aot_invocation(dispatch, host) || dispatch == nullptr || host == nullptr) {",
    "    return ::godot::Variant();",
    "  }",
    "  struct ReleaseGuard {",
    "    ~ReleaseGuard() { ::godot::godottsx_release_aot_invocation(); }",
    "  } guard;",
    "  ::godot::GodotTSXAotValue argv[12]{};",
    "  ::godot::CharString str_holders[12];",
    "  int32_t argc = 0;",
    "  for (const auto &v : args) {",
    "    if (argc >= 12) break;",
    "    auto &dst = argv[argc];",
    "    switch (v.get_type()) {",
    "      case ::godot::Variant::BOOL:",
    "        dst.tag = 2u;",
    "        dst.num = bool(v) ? 1.0 : 0.0;",
    "        break;",
    "      case ::godot::Variant::STRING:",
    "      case ::godot::Variant::STRING_NAME: {",
    "        str_holders[argc] = ::godot::String(v).utf8();",
    "        dst.tag = 3u;",
    "        dst.str_ptr = str_holders[argc].get_data();",
    "        dst.str_len = static_cast<uint32_t>(str_holders[argc].length());",
    "        break;",
    "      }",
    "      default:",
    "        dst.tag = 1u;",
    "        dst.num = static_cast<double>(v);",
    "        break;",
    "    }",
    "    ++argc;",
    "  }",
    "  ::godot::GodotTSXAotValue out{};",
    "  if (dispatch(slot_id, argc, argv, &out, host) != 0) {",
    "    return ::godot::Variant();",
    "  }",
    "  if (out.tag == 2u) return ::godot::Variant(out.num != 0.0);",
    "  if (out.tag == 3u) {",
    "    return out.str_ptr != nullptr ? ::godot::Variant(::godot::String::utf8(out.str_ptr, out.str_len)) : ::godot::Variant(::godot::String());",
    "  }",
    "  return ::godot::Variant(out.num);",
    "}",
    "} // namespace",
    "",
  ].join("\n");
}

function renderAotAuditReportMarkdown(report) {
  const helperCount = Number(report.summary.promotedHelperModuleCount || 0);
  const locLine =
    typeof report.summary.locCoveragePercent === "number"
      ? `- **有效业务代码行 (LOC) 机器码覆盖率**：**\`${report.summary.locCoveragePercent}%\`**（\`${report.summary.promotedCpp20Loc || 0}\` / \`${report.summary.totalActiveLoc || 0}\` 行）`
      : null;
  const securityLine =
    typeof report.summary.shuffledEngineMethodSlotCount === "number" && report.summary.shuffledEngineMethodSlotCount > 0
      ? `- **二进制去名化与反切片防护**：已启用单包随机洗牌裸 \`ptrcall\` 槽位（\`${report.summary.shuffledEngineMethodSlotCount}\` 个引擎方法槽位 / \`${report.summary.shuffledEngineClassSlotCount || 0}\` 个引擎类标签，\`.rdata\` 零明文 API 名）+ \`${report.summary.cppShardCount || 1}\` 个匿名 C++20 编译单元分片`
      : null;
  const lines = [
    "# GodotTSX C++20 原生机器码晋升与动态写法审计报告",
    "",
    `- **项目路径**：\`${report.projectDir}\``,
    `- **审计时间**：\`${report.generatedAt}\``,
    `- **参与构建业务脚本总数**：\`${report.summary.activeScriptCount}\``,
    `- **自动晋升 C++20 原生机器码**：\`${report.summary.promotedCpp20Count}\`（纯函数模块 \`${report.summary.promotedFunctionModuleCount}\` 个，强类型辅助模块 \`${helperCount}\` 个，\`@gdclass\` 业务类 \`${report.summary.promotedGdClassCount}\` 个）`,
    `- **含动态写法回退 V8 字节码**：\`${report.summary.fallbackV8Count}\``,
    `- **C++20 原生化覆盖率**：**\`${report.summary.promotionRatePercent}%\`**`,
    ...(locLine ? [locLine] : []),
    ...(securityLine ? [securityLine] : []),
    `- **最终运行档位**：\`${report.summary.runtimeDeliveryTier}\``,
    "",
    "## 一、已自动晋升 C++20 机器码的脚本（零 `.v8bc` 字节码暴露）",
    "",
  ];

  if (report.promotedScripts.length === 0) {
    lines.push("> 当前暂无自动晋升至 C++20 的脚本。", "");
  } else {
    lines.push("| 脚本路径 | 晋升类型 | 详情 |", "| :--- | :--- | :--- |");
    for (const item of report.promotedScripts) {
      const kindLabel =
        item.kind === "gdclass"
          ? "`@gdclass` 原生类"
          : item.kind === "helper_module"
            ? "强类型辅助模块 (`enum`/`class`/`fn`)"
            : "纯计算/工具模块";
      const detail =
        item.kind === "gdclass"
          ? `类名 \`${item.className}\`（${item.fieldCount} 字段 / ${item.methodCount} 方法 -> 64位哈希分发表）`
          : item.kind === "helper_module"
            ? `${item.exportedSymbolCount || 0} 个导出强类型符号 -> C++20 原生内联结构体/函数`
            : `${item.exportedFunctionCount} 个导出函数 -> 多态白盒控制流平坦化`;
      lines.push(`| \`${item.file}\` | ${kindLabel} | ${detail} |`);
    }
    lines.push("");
  }

  if (Array.isArray(report.quickWinCandidates) && report.quickWinCandidates.length > 0) {
    lines.push(
      "## 二、高性价比去动态化晋升建议（改少量代码即可转入 C++20 机器码）",
      "",
      "| 优先顺序 | 脚本路径 | 代码行数 (LOC) | 待消除动态点数量 | 首要阻碍诊断码 | 一键晋升收益 |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
    );
    report.quickWinCandidates.forEach((cand, idx) => {
      lines.push(
        `| P${idx + 1} | \`${cand.file}\` | \`${cand.loc}\` | \`${cand.diagnosticCount}\` | \`${cand.primaryCode}\` | 消除后整包 LOC 机器码覆盖率预计提升 **\`+${cand.locGainPercent}%\`** |`,
      );
    });
    lines.push("");
  }

  lines.push("## 三、回退至 V8 字节码的脚本及动态写法改写建议", "");
  if (report.fallbackScripts.length === 0) {
    lines.push(
      "> **100% 参与构建脚本均已符合强类型规范并编译进 `gd_native_core` 原生机器码，发版包内业务 `.v8bc` 字节码数量为 `0`！**",
      "",
    );
  } else {
    lines.push(
      "> 以下脚本包含动态属性、反射或未标注静态类型写法，框架已自动将其平滑编译至受 `Ed25519` 私钥签名保护的 V8 字节码。若需将其纳入 C++20 机器码防逆向层，项目组可按下方行号评估改写：",
      "",
    );
    for (const fb of report.fallbackScripts) {
      lines.push(`### \`${fb.file}\`${fb.className ? ` (\`@gdclass ${fb.className}\`)` : ""}`, "");
      lines.push("| 位置 | 诊断码 | 命中代码片段 | 回退原因 | 改写建议 |", "| :--- | :--- | :--- | :--- | :--- |");
      for (const d of fb.diagnostics) {
        const escSnippet = String(d.snippet || "").replace(/\|/g, "\\|").replace(/`/g, "'");
        lines.push(
          `| \`第 ${d.line} 行 : 第 ${d.column} 列\` | \`${d.code}\` | \`${escSnippet}\` | ${d.reason} | ${d.suggestion} |`,
        );
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

function resolveShuffledSlotPlaceholders(cppText, finalizedSlots) {
  if (!finalizedSlots || !cppText) return cppText;
  return cppText
    .replace(/__GTX_MB_SLOT__(.+?)__END__/g, (_m, key) => {
      const slot = finalizedSlots.methodSlotByKey.get(key);
      if (slot === undefined) throw new Error(`未找到已注册的引擎方法槽位：${key}`);
      return String(slot);
    })
    .replace(/__GTX_CLS_SLOT__(.+?)__END__/g, (_m, clsName) => {
      const slot = finalizedSlots.classSlotByName.get(clsName);
      if (slot === undefined) throw new Error(`未找到已注册的引擎类标签槽位：${clsName}`);
      return String(slot);
    });
}

function analyzeAndCompileProjectMonolithicAot({
  repoRoot,
  projectDir,
  allTsFiles,
  allowedGdClassResSet = null,
  disableAot = false,
  disableGdClassAot = true,
  shuffleEngineSlots = false,
  slotShuffleSeed = null,
  maxCppShards = 8,
  excludedModules = new Map(),
  pureAotHelpers,
}) {
  const {
    isAotTsFile,
    canAutoCompileNormalTsModuleAsAot,
    canCompilePureModule,
    compileAotTsFilesToCppSource,
  } = pureAotHelpers;

  const ts = loadTypeScriptCompiler(repoRoot);
  const registry = loadGodotApiRegistry(repoRoot);
  const slotSeedBuffer = crypto.randomBytes(16);
  const sessionSlotMask = ((crypto.randomBytes(4).readUInt32LE(0) | 0x10204081) >>> 0);
  let constUnmaskKeyBigInt = crypto.randomBytes(8).readBigUInt64LE(0);
  if (constUnmaskKeyBigInt === 0n) constUnmaskKeyBigInt = 0x73a9d15be4c28f11n;

  const project = { ts, repoRoot, projectDir, allTsFiles };
  const { program, checker } = createTsProgramForProject(project);
  const authoringByPath = projectAuthoringMetadata(project, { program, checker });
  if (disableAot) {
    const emptyReport = {
      schema: "godottsx-aot-eligibility-audit-v1",
      projectDir,
      generatedAt: new Date().toISOString(),
      summary: {
        activeScriptCount: allTsFiles.length,
        promotedCpp20Count: 0,
        promotedFunctionModuleCount: 0,
        promotedGdClassCount: 0,
        fallbackV8Count: allTsFiles.length,
        promotionRatePercent: 0,
        runtimeDeliveryTier: "v8-only-aot-disabled",
      },
      promotedScripts: [],
      fallbackScripts: [],
      skippedExternalScripts: [],
    };
    return {
      hasMonolithicAot: false,
      authoringByPath,
      pureFunctionAotFiles: [],
      gdClassAotFiles: [],
      fallbackV8Files: allTsFiles,
      monolithicCppSource: "",
      stubSourcesByRelJs: {},
      aotExportRenameMap: {},
      exportedFunctionCount: 0,
      promotedGdClassCount: 0,
      promotedGdClassResPaths: new Set(),
      auditReport: emptyReport,
      auditMarkdown: renderAotAuditReportMarkdown(emptyReport),
    };
  }

  const kernelUses = collectAotKernelUses(project, { program, checker });

  // Step 1: Identify pure function AOT modules first
  const pureFunctionAotFiles = [];
  const remainingCandidateFiles = [];
  const skippedExternalScripts = [];
  const fallbackReasons = new Map(excludedModules);

  for (const f of allTsFiles) {
    const normRel = String(f.relPath).replace(/\\/g, "/");
    const onReject = reason => fallbackReasons.set(normRel, reason);
    if (!fallbackReasons.has(normRel) && (isAotTsFile(normRel, f.sourceText)
      ? canCompilePureModule(ts, f, onReject)
      : canAutoCompileNormalTsModuleAsAot(repoRoot, f, { onReject, kernels: kernelUses.get(normRel) }))) {
      pureFunctionAotFiles.push({ ...f, relPath: normRel });
      continue;
    }
    const meta = authoringByPath.get(f.resPath || `res://${normRel}`);
    const absNormForCheck = path.resolve(f.absPath || path.join(projectDir, normRel)).replace(/\\/g, "/");
    const sfForCheck = program.getSourceFile(absNormForCheck) ||
      ts.createSourceFile(absNormForCheck, String(f.sourceText || ""), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const hasAstGdClassOrBehaviour = sfForCheck.statements.some((stmt) => {
      if (!ts.isClassDeclaration(stmt)) return false;
      const mods = typeof ts.canHaveDecorators === "function" && ts.canHaveDecorators(stmt)
        ? (ts.getDecorators(stmt) || [])
        : (stmt.decorators || []);
      for (const dec of mods) {
        const expr = dec.expression;
        const name = ts.isCallExpression(expr)
          ? (ts.isIdentifier(expr.expression) ? expr.expression.text : "")
          : (ts.isIdentifier(expr) ? expr.text : "");
        if (name === "gdclass") return true;
      }
      for (const hc of stmt.heritageClauses || []) {
        if (hc.token !== ts.SyntaxKind.ExtendsKeyword) continue;
        for (const t of hc.types || []) {
          if (ts.isIdentifier(t.expression) && t.expression.text === "GodotBehaviour") return true;
        }
      }
      return false;
    });
    const isExplicitGdClass = Boolean(meta && meta.className && hasAstGdClassOrBehaviour);
    if (isExplicitGdClass) {
      if (!isDefaultBundleGdClassMetadata(meta)) {
        skippedExternalScripts.push({ file: normRel, className: meta.className, reason: "external_bundle_manifest" });
        continue;
      }
      if (allowedGdClassResSet instanceof Set && !allowedGdClassResSet.has(f.resPath)) {
        skippedExternalScripts.push({ file: normRel, className: meta.className, reason: "unreachable_from_exported_scenes" });
        continue;
      }
    }
    remainingCandidateFiles.push({ ...f, relPath: normRel, parsedMeta: meta });
  }

  let pureGenerated = {
    cppSource: "",
    stubSourcesByRelJs: {},
    exportedManifestEntries: [],
    aotExportRenameMap: {},
    sessionSlotMask,
    constUnmaskKeyBigInt,
  };
  if (pureFunctionAotFiles.length > 0) {
    pureGenerated = compileAotTsFilesToCppSource({
      ts,
      aotFiles: pureFunctionAotFiles,
      slotSeedBuffer,
      sessionSlotMask,
      constUnmaskKeyBigInt,
    });
  }

  const pureAotExportsByRelPath = new Map();
  for (const ent of pureGenerated.exportedManifestEntries || []) {
    const norm = String(ent.relPath).replace(/\\/g, "/");
    if (!pureAotExportsByRelPath.has(norm)) pureAotExportsByRelPath.set(norm, new Map());
    pureAotExportsByRelPath.get(norm).set(ent.origExportName || ent.exportName, ent);
  }

  // Step 2: Inspect all remaining candidate files with full TypeScript Program + TypeChecker
  const obf = createCpp20ObfEmitter(crypto.randomBytes(16), constUnmaskKeyBigInt);
  const slotCollector = shuffleEngineSlots
    ? createShuffledEngineSlotCollector(slotShuffleSeed || slotSeedBuffer)
    : null;
  const helperModuleExportsByRelPath = new Map();
  const helperModuleSpecs = [];
  const helperModuleFiles = [];
  const failedHelperDiagnostics = new Map();
  const taintedRelPaths = new Set();

  const isGdClassCandidate = (f) => {
    if (!f.parsedMeta || !f.parsedMeta.className) return false;
    const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
    const sf = program.getSourceFile(absNorm) ||
      ts.createSourceFile(absNorm, String(f.sourceText || ""), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    return sf.statements.some((stmt) => {
      if (!ts.isClassDeclaration(stmt)) return false;
      const mods = typeof ts.canHaveDecorators === "function" && ts.canHaveDecorators(stmt)
        ? (ts.getDecorators(stmt) || [])
        : (stmt.decorators || []);
      return mods.some((dec) => {
        const expr = dec.expression;
        const name = ts.isCallExpression(expr)
          ? (ts.isIdentifier(expr.expression) ? expr.expression.text : "")
          : (ts.isIdentifier(expr) ? expr.text : "");
        return name === "gdclass";
      });
    });
  };
  const nonGdCandidates = remainingCandidateFiles.filter((f) => !isGdClassCandidate(f));
  if (disableGdClassAot) {
    for (const f of nonGdCandidates) taintedRelPaths.add(f.relPath);
  } else {
    // Iterative fixed-point pass so helper module A importing helper module B compiles B first!
    const pendingHelpers = new Map();
    for (const f of nonGdCandidates) {
      if (excludedModules.has(f.relPath)) {
        taintedRelPaths.add(f.relPath);
      } else {
        pendingHelpers.set(f.relPath, f);
      }
    }
    let madeProgress = true;
    while (madeProgress && pendingHelpers.size > 0) {
      madeProgress = false;
      for (const [rel, f] of Array.from(pendingHelpers.entries())) {
        const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
        const sf = program.getSourceFile(absNorm) ||
          ts.createSourceFile(absNorm, f.sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
        // Defer if this file imports another still-pending helper module
        let waitingOnPeer = false;
        for (const stmt of sf.statements) {
          if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier) && stmt.moduleSpecifier.text.startsWith(".")) {
            let depRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), stmt.moduleSpecifier.text));
            if (depRel.endsWith(".js")) depRel = `${depRel.slice(0, -3)}.ts`;
            else if (!depRel.endsWith(".ts")) depRel = `${depRel}.ts`;
            if (pendingHelpers.has(depRel) && depRel !== rel) {
              waitingOnPeer = true;
              break;
            }
          }
        }
        if (waitingOnPeer) continue;

        const hRes = inspectAndCompileGdClassFile({
          ts,
          program,
          checker,
          registry,
          projectDir,
          fileInfo: f,
          sf,
          pureAotExportsByRelPath,
          helperModuleExportsByRelPath,
          taintedRelPaths,
          obf,
          shuffleEngineSlots,
          slotCollector,
          helperModuleMode: true,
        });
        pendingHelpers.delete(rel);
        madeProgress = true;
        if (hRes.eligible) {
          helperModuleExportsByRelPath.set(rel, hRes.exports);
          helperModuleSpecs.push({ ...hRes, fileInfo: f });
          helperModuleFiles.push(f);
        } else {
          taintedRelPaths.add(rel);
          failedHelperDiagnostics.set(rel, hRes.diagnostics);
        }
      }
    }
    // Any cyclic remaining helpers fall back safely to V8
    for (const [rel, f] of pendingHelpers.entries()) {
      taintedRelPaths.add(rel);
      const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
      const sf = program.getSourceFile(absNorm) ||
        ts.createSourceFile(absNorm, f.sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
      failedHelperDiagnostics.set(rel, [
        makeDiagnostic(ts, sf, rel, sf, "CYCLIC_HELPER_MODULE_IMPORT", "辅助模块存在循环依赖导入", "请打破模块间循环引用以晋升 C++20"),
      ]);
    }
  }

  const gdClassSpecs = [];
  const fallbackScripts = [];
  const gdClassAotFiles = [];
  const promotedGdClassResPaths = new Set();

  for (const f of remainingCandidateFiles) {
    if (!disableGdClassAot && helperModuleExportsByRelPath.has(f.relPath)) {
      continue; // Already promoted as C++20 helper module!
    }
    const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
    const sf = program.getSourceFile(absNorm) ||
      ts.createSourceFile(absNorm, f.sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

    const isTrueGd = isGdClassCandidate(f);
    if (excludedModules.has(f.relPath) || (disableGdClassAot && fallbackReasons.has(f.relPath))) {
      const reasonText = excludedModules.get(f.relPath) || fallbackReasons.get(f.relPath);
      fallbackScripts.push({ file: f.relPath, className: isTrueGd ? f.parsedMeta.className : null, loc: countSourceLines(f.sourceText),
        diagnostics: [makeDiagnostic(ts, sf, f.relPath, sf, "AOT_MODULE_FALLBACK",
          reasonText, "此模块保留原始 V8 实现")] });
      taintedRelPaths.add(f.relPath);
      continue;
    }
    if (disableGdClassAot || !isTrueGd) {
      const preDiags = failedHelperDiagnostics.get(f.relPath);
      const diag = preDiags && preDiags.length > 0
        ? preDiags
        : fallbackReasons.has(f.relPath)
          ? [makeDiagnostic(ts, sf, f.relPath, sf, "AOT_MODULE_FALLBACK", fallbackReasons.get(f.relPath), "此模块保留原始 V8 实现")]
          : [makeDiagnostic(
              ts,
              sf,
              f.relPath,
              sf,
              isTrueGd ? "GDCLASS_AOT_NOT_ENABLED" : "DYNAMIC_HELPER_OR_WORKER_MODULE",
              isTrueGd
                ? "当前构建未启用 --gdclass-aot"
                : "包含顶层副作用、Worker 消息处理或非纯函数的动态模块",
              "纯算法函数请保持无顶层副作用的强类型 export function，节点组件请使用强类型 @gdclass",
            )];
      fallbackScripts.push({
        file: f.relPath,
        className: isTrueGd ? f.parsedMeta.className : null,
        loc: countSourceLines(f.sourceText),
        diagnostics: diag,
      });
      taintedRelPaths.add(f.relPath);
      continue;
    }

    const res = inspectAndCompileGdClassFile({
      ts,
      program,
      checker,
      registry,
      projectDir,
      fileInfo: f,
      sf,
      pureAotExportsByRelPath,
      helperModuleExportsByRelPath,
      taintedRelPaths,
      obf,
      shuffleEngineSlots,
      slotCollector,
    });

    if (res.eligible) {
      gdClassSpecs.push(res);
      gdClassAotFiles.push(f);
      if (f.resPath) promotedGdClassResPaths.add(f.resPath);
    } else {
      taintedRelPaths.add(f.relPath);
      fallbackScripts.push({
        file: f.relPath,
        className: f.parsedMeta.className,
        loc: countSourceLines(f.sourceText),
        diagnostics: res.diagnostics,
      });
    }
  }

  // Finalize shuffled bare ptrcall slots across the entire project!
  const finalizedSlots = slotCollector ? slotCollector.finalizeAndEmitCpp() : null;

  // Assemble unified C++20 translation unit AND sharded translation units for /ORDER & --symbol-ordering-file
  const hasPureFunctions = (pureGenerated.exportedManifestEntries || []).length > 0;
  const hasGdClasses = gdClassSpecs.length > 0;
  const hasHelperModules = helperModuleSpecs.length > 0;
  const hasMonolithicAot = hasPureFunctions || hasGdClasses || hasHelperModules;

  const allEngineClasses = Array.from(
    new Set([
      ...helperModuleSpecs.flatMap((s) => [...s.engineClasses]),
      ...gdClassSpecs.flatMap((s) => [...s.engineClasses]),
    ]),
  );
  const engineIncludeLines = shuffleEngineSlots
    ? []
    : allEngineClasses.map((name) => {
        const header = name.replace(/(.)([A-Z][a-z]+)/g, "$1_$2").replace(/([a-z0-9])([A-Z])/g, "$1_$2")
          .replace(/([23])_D/g, "$1D").toLowerCase();
        return `#include <godot_cpp/classes/${header}.hpp>`;
      });

  const sharedHelperStructLines = helperModuleSpecs.flatMap((h) => h.cppHelperLines);
  // Make obf.helperDecls inline-safe across multi-TU shards
  const inlineObfHelpers = obf.helperDecls.map((line) =>
    line.startsWith("static ") ? line.replace(/^static /, "static inline ") : line,
  );

  let monolithicCppSource = "";
  const monolithicCppShards = [];

  if (hasMonolithicAot) {
    const commonHeader = [
      "// Auto-generated GodotTSX Monolithic C++20 Native AOT Translation Unit (Zero Plaintext Symbols)",
      "#define JB_AOT_STATIC_LINK 1",
      "#define JB_AOT_MONOLITHIC_CRT 1",
      "#include <cmath>",
      "#include <cstddef>",
      "#include <cstdint>",
      "#include <cstring>",
    ];

    const pureParts = [];
    if (hasPureFunctions) {
      const slotMaskHex = formatHexU32(pureGenerated.sessionSlotMask);
      const constKeyHex = formatHexU64(pureGenerated.constUnmaskKeyBigInt);
      pureParts.push(
        pureGenerated.cppSource,
        'extern "C" void godottsx_register_static_aot_module_c(void *dispatch_fn, uint32_t slot_mask, uint64_t const_key) noexcept;',
        "static int32_t gtx_monolithic_pure_aot_entry(uint32_t slot_id, int32_t argc, const void *argv, void *out_res, const void *host) {",
        "  return jb_k0(slot_id, argc, static_cast<const ::GodotTSXAotValue *>(argv), static_cast<::GodotTSXAotValue *>(out_res), static_cast<const ::GodotTSXAotHostApi *>(host));",
        "}",
        "namespace {",
        "struct GtxAutoRegPureAot final {",
        "  GtxAutoRegPureAot() noexcept {",
        `    godottsx_register_static_aot_module_c(reinterpret_cast<void *>(&gtx_monolithic_pure_aot_entry), ${slotMaskHex}, ${constKeyHex});`,
        "  }",
        "} g_gtx_auto_reg_pure_aot;",
        "} // namespace",
      );
    }

    const parts = [...commonHeader, ...pureParts];
    if (hasGdClasses || hasHelperModules) {
      parts.push(
        ...engineIncludeLines,
        buildGdClassRuntimePreambleCpp(constUnmaskKeyBigInt),
        ...(finalizedSlots ? [finalizedSlots.cppPreamble] : []),
        "namespace {",
        ...inlineObfHelpers,
        ...sharedHelperStructLines,
        ...gdClassSpecs.flatMap((spec) => spec.cppStructLines),
        ...(hasGdClasses
          ? [
              "struct GtxAutoRegNativeGdClasses final {",
              "  GtxAutoRegNativeGdClasses() noexcept {",
              ...gdClassSpecs.map(
                (spec) =>
                  `    ::godot::godottsx_register_native_aot_gdclass(${formatHexU64(spec.classHash64)}, &${spec.vtableName});`,
              ),
              "  }",
              "} g_gtx_auto_reg_native_gdclasses;",
            ]
          : []),
        "} // namespace",
      );
    }
    monolithicCppSource = resolveShuffledSlotPlaceholders(`${parts.join("\n")}\n`, finalizedSlots);

    // Build Multi-TU Shards (`monolithicCppShards`) using salted hidden external namespaces so MSVC `/ORDER`
    // and LLVM `--symbol-ordering-file` interleave business AOT COMDAT functions among V8 & Godot runtime functions!
    if (hasPureFunctions) {
      monolithicCppShards.push(`${[...commonHeader, ...pureParts].join("\n")}\n`);
    }
    if (hasGdClasses) {
      const shardCount = Math.max(1, Math.min(Number(maxCppShards) || 8, gdClassSpecs.length));
      const buckets = Array.from({ length: shardCount }, () => []);
      gdClassSpecs.forEach((spec, idx) => {
        buckets[idx % shardCount].push(spec);
      });
      buckets.forEach((bucket, shardIdx) => {
        if (bucket.length === 0) return;
        const nsSalt = `${shardIdx}_${((obf.nextU32() >>> 0).toString(16)).padStart(8, "0")}`;
        const shardParts = [
          ...commonHeader,
          ...engineIncludeLines,
          buildGdClassRuntimePreambleCpp(constUnmaskKeyBigInt),
          ...(finalizedSlots ? [finalizedSlots.cppPreamble] : []),
          "namespace {",
          ...inlineObfHelpers,
          ...sharedHelperStructLines,
          "} // namespace",
          `namespace _gtx_shard_${nsSalt} {`,
          ...bucket.flatMap((spec) => spec.cppStructLines.map((l) => l.replace(/^static const ::godot::GodotTSXNativeAotClassVTable /, "const ::godot::GodotTSXNativeAotClassVTable "))),
          `struct GtxAutoRegShard_${nsSalt} final {`,
          `  GtxAutoRegShard_${nsSalt}() noexcept {`,
          ...bucket.map(
            (spec) =>
              `    ::godot::godottsx_register_native_aot_gdclass(${formatHexU64(spec.classHash64)}, &${spec.vtableName});`,
          ),
          "  }",
          `} g_gtx_auto_reg_shard_${nsSalt};`,
          `} // namespace _gtx_shard_${nsSalt}`,
        ];
        monolithicCppShards.push(resolveShuffledSlotPlaceholders(`${shardParts.join("\n")}\n`, finalizedSlots));
      });
    } else if (hasHelperModules && monolithicCppShards.length === 0) {
      monolithicCppShards.push(monolithicCppSource);
    }
  }

  const promotedScripts = [
    ...pureFunctionAotFiles.map((f) => ({
      file: f.relPath,
      kind: "function_module",
      loc: countSourceLines(f.sourceText),
      exportedFunctionCount: (pureGenerated.exportedManifestEntries || []).filter(
        (e) => String(e.relPath).replace(/\\/g, "/") === f.relPath,
      ).length,
    })),
    ...helperModuleSpecs.map((h) => ({
      file: h.fileInfo.relPath,
      kind: "helper_module",
      loc: countSourceLines(h.fileInfo.sourceText),
      exportedSymbolCount: h.exportedSymbolCount,
    })),
    ...gdClassSpecs.map((s, idx) => ({
      file: gdClassAotFiles[idx].relPath,
      kind: "gdclass",
      loc: countSourceLines(gdClassAotFiles[idx].sourceText),
      className: s.className,
      fieldCount: s.fieldCount,
      methodCount: s.methodCount,
    })),
  ];

  const promotedCpp20Loc = promotedScripts.reduce((sum, item) => sum + Number(item.loc || 0), 0);
  const fallbackLoc = fallbackScripts.reduce((sum, item) => sum + Number(item.loc || 0), 0);
  const totalActiveLoc = promotedCpp20Loc + fallbackLoc;
  const locCoveragePercent = totalActiveLoc === 0
    ? 100
    : Number(((promotedCpp20Loc / totalActiveLoc) * 100).toFixed(2));

  const activeScriptCount = promotedScripts.length + fallbackScripts.length;
  const promotionRatePercent = activeScriptCount === 0
    ? 100
    : Number(((promotedScripts.length / activeScriptCount) * 100).toFixed(2));
  const runtimeDeliveryTier =
    fallbackScripts.length === 0 && promotedScripts.length > 0
      ? "pure-cpp20-monolithic-zero-v8bc"
      : promotedScripts.length > 0
        ? "hybrid-cpp20-monolithic-plus-signed-v8bc"
        : "signed-v8bc";

  const quickWinCandidates = fallbackScripts
    .filter((fb) => Array.isArray(fb.diagnostics) && fb.diagnostics.length > 0 && fb.diagnostics[0].code !== "GDCLASS_AOT_NOT_ENABLED")
    .map((fb) => {
      const loc = Number(fb.loc || 0);
      return {
        file: fb.file,
        className: fb.className || null,
        loc,
        diagnosticCount: fb.diagnostics.length,
        primaryCode: fb.diagnostics[0].code,
        locGainPercent: totalActiveLoc > 0 ? Number(((loc / totalActiveLoc) * 100).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => a.diagnosticCount - b.diagnosticCount || b.loc - a.loc)
    .slice(0, 8);

  const aotRelSet = new Set([
    ...pureFunctionAotFiles.map((f) => f.relPath),
    ...helperModuleFiles.map((f) => f.relPath),
    ...gdClassAotFiles.map((f) => f.relPath),
    ...skippedExternalScripts.map((s) => s.file),
  ]);
  const fallbackV8Files = allTsFiles.filter((f) => !aotRelSet.has(String(f.relPath).replace(/\\/g, "/")));

  const auditReport = {
    schema: "godottsx-aot-eligibility-audit-v1",
    projectDir,
    generatedAt: new Date().toISOString(),
    summary: {
      activeScriptCount,
      promotedCpp20Count: promotedScripts.length,
      promotedFunctionModuleCount: pureFunctionAotFiles.length,
      promotedHelperModuleCount: helperModuleSpecs.length,
      promotedGdClassCount: gdClassSpecs.length,
      fallbackV8Count: fallbackScripts.length,
      promotionRatePercent,
      totalActiveLoc,
      promotedCpp20Loc,
      locCoveragePercent,
      shuffledEngineMethodSlotCount: finalizedSlots ? finalizedSlots.methodSlotCount : 0,
      shuffledEngineClassSlotCount: finalizedSlots ? finalizedSlots.classSlotCount : 0,
      cppShardCount: monolithicCppShards.length,
      runtimeDeliveryTier,
    },
    promotedScripts,
    quickWinCandidates,
    fallbackScripts,
    skippedExternalScripts,
  };

  return {
    hasMonolithicAot,
    authoringByPath,
    pureFunctionAotFiles,
    helperModuleFiles,
    gdClassAotFiles,
    fallbackV8Files,
    monolithicCppSource,
    monolithicCppShards,
    shuffledEngineSlots: finalizedSlots
      ? {
          methodSlotCount: finalizedSlots.methodSlotCount,
          classSlotCount: finalizedSlots.classSlotCount,
        }
      : null,
    stubSourcesByRelJs: pureGenerated.stubSourcesByRelJs || {},
    aotExportRenameMap: pureGenerated.aotExportRenameMap || {},
    exportedFunctionCount: (pureGenerated.exportedManifestEntries || []).length,
    promotedHelperModuleCount: helperModuleSpecs.length,
    promotedGdClassCount: gdClassSpecs.length,
    promotedGdClassNames: gdClassSpecs.map((s) => s.className),
    promotedGdClassResPaths,
    sessionSlotMask: pureGenerated.sessionSlotMask,
    constUnmaskKeyBigInt: pureGenerated.constUnmaskKeyBigInt,
    auditReport,
    auditMarkdown: renderAotAuditReportMarkdown(auditReport),
  };
}

module.exports = {
  collectAotKernelUses,
  fnv1a64BigInt,
  loadGodotApiRegistry,
  renderAotAuditReportMarkdown,
  analyzeAndCompileProjectMonolithicAot,
};
