"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { parseTsAuthoringScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");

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
        methodsBySnake.set(m.name, m);
        const camel = m.name.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
        if (!methodsByCamel.has(camel)) {
          methodsByCamel.set(camel, m);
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

function createTsProgramForProject({ ts, repoRoot, projectDir, allTsFiles }) {
  const fileMap = new Map();
  const rootNames = [];
  for (const f of allTsFiles) {
    const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
    fileMap.set(absNorm, String(f.sourceText || ""));
    rootNames.push(absNorm);
  }

  const projectLibsGodot = path.resolve(projectDir, "libs/godottsx").replace(/\\/g, "/");
  const demoLibsGodot = path.resolve(repoRoot, "godot-js-bridge-demo/libs/godottsx").replace(/\\/g, "/");
  const sdkRoot = fs.existsSync(projectLibsGodot) ? projectLibsGodot : demoLibsGodot;
  const ambientTypes = path.join(sdkRoot, "types/project.env.d.ts");
  if (fs.existsSync(ambientTypes)) rootNames.push(ambientTypes);

  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true,
    baseUrl: path.resolve(projectDir).replace(/\\/g, "/"),
    paths: fs.existsSync(sdkRoot)
      ? {
          godottsx: [`${sdkRoot}/types/index.d.ts`],
          "godottsx/*": [`${sdkRoot}/types/*`],
        }
      : {},
  };

  const defaultHost = ts.createCompilerHost(compilerOptions, true);
  const customHost = {
    ...defaultHost,
    fileExists(fileName) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      return fileMap.has(norm) || defaultHost.fileExists(fileName);
    },
    readFile(fileName) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      if (fileMap.has(norm)) return fileMap.get(norm);
      return defaultHost.readFile(fileName);
    },
    getSourceFile(fileName, languageVersion) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      if (fileMap.has(norm)) {
        return ts.createSourceFile(norm, fileMap.get(norm), languageVersion, true, ts.ScriptKind.TS);
      }
      return defaultHost.getSourceFile(fileName, languageVersion);
    },
  };

  const program = ts.createProgram(rootNames, compilerOptions, customHost);
  return {
    program,
    checker: program.getTypeChecker(),
    fileMap,
  };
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
  function visit(node) {
    if (ts.isCallExpression(node) && node.arguments.length && dispatchers.has(resolve(checker.getSymbolAtLocation(node.expression)))) {
      const parameters = checker.getResolvedSignature(node)?.parameters;
      const index = parameters?.findIndex(parameter => parameter.name === "kernel") ?? -1;
      const argument = node.arguments[index];
      const kernel = argument && resolve(checker.getSymbolAtLocation(argument));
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

function classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode, exprOrDecl) {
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
        const inner = classifyTsTypeNodeOrChecker(ts, checker, registry, nonNull[0], null);
        if (inner && inner.kind === "object") {
          return { ...inner, nullable: true };
        }
      }
      return { dynamic: `动态联合类型 (${typeNode.getText()})` };
    }
    if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
      const tn = typeNode.typeName.text;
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
        const elem = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.typeArguments[0], null);
        if (elem && !elem.dynamic && (elem.kind === "number" || elem.kind === "string" || elem.kind === "object")) {
          return { kind: "array", elementType: elem };
        }
        return { dynamic: `包含动态元素的数组 Array<${typeNode.typeArguments[0].getText()}>` };
      }
    }
    if (ts.isArrayTypeNode(typeNode)) {
      const elem = classifyTsTypeNodeOrChecker(ts, checker, registry, typeNode.elementType, null);
      if (elem && !elem.dynamic && (elem.kind === "number" || elem.kind === "string" || elem.kind === "object")) {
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
    if (VALUE_STRUCT_TYPES.has(tStr)) return { kind: "struct", structName: tStr };
    if (registry.isGodotClass(tStr)) return { kind: "object", className: tStr };
    const nullableMatch = /^([A-Za-z0-9_]+)\s*\|\s*(?:null|undefined)$/.exec(tStr) ||
      /^(?:null|undefined)\s*\|\s*([A-Za-z0-9_]+)$/.exec(tStr);
    if (nullableMatch && registry.isGodotClass(nullableMatch[1])) {
      return { kind: "object", className: nullableMatch[1], nullable: true };
    }
    if (tStr === "number[]") return { kind: "array", elementType: { kind: "number" } };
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
  taintedRelPaths,
  obf,
}) {
  const diagnostics = [];
  const relPath = String(fileInfo.relPath).replace(/\\/g, "/");
  let authoringMeta = null;
  try {
    authoringMeta = parseTsAuthoringScriptMetadata(fileInfo.sourceText, fileInfo.resPath || `res://${relPath}`);
  } catch {
    return { eligible: false, isGdClass: false, diagnostics: [] };
  }
  if (!authoringMeta || !authoringMeta.className) {
    return { eligible: false, isGdClass: false, diagnostics: [] };
  }

  const importedPureAotFns = new Map(); // localName -> { relPath, exportName, entry }
  let targetClassDecl = null;

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const spec = ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : "";
      if (spec === "godottsx" || spec.startsWith("godottsx/")) {
        continue;
      }
      if (spec.startsWith(".")) {
        const fromDir = path.posix.dirname(relPath);
        let resolvedRel = path.posix.normalize(path.posix.join(fromDir, spec));
        if (!resolvedRel.endsWith(".ts")) resolvedRel = `${resolvedRel}.ts`;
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
        if (!aotMap) {
          diagnostics.push(
            makeDiagnostic(
              ts,
              sf,
              relPath,
              stmt,
              "NON_AOT_MODULE_IMPORT",
              `引用的模块 "${resolvedRel}" 未晋升为 C++20 纯函数模块`,
              `请确保被引用模块为无副作用强类型导出函数模块`,
            ),
          );
          continue;
        }
        if (stmt.importClause && stmt.importClause.namedBindings && ts.isNamedImports(stmt.importClause.namedBindings)) {
          for (const el of stmt.importClause.namedBindings.elements) {
            const origName = (el.propertyName || el.name).text;
            const localName = el.name.text;
            if (!aotMap.has(origName)) {
              diagnostics.push(
                makeDiagnostic(
                  ts,
                  sf,
                  relPath,
                  el,
                  "MISSING_AOT_EXPORT",
                  `在 "${resolvedRel}" 的 C++20 导出表中未找到函数 "${origName}"`,
                  `请确保 "${origName}" 为同步强类型 export function`,
                ),
              );
            } else {
              importedPureAotFns.set(localName, aotMap.get(origName));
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

    if (ts.isClassDeclaration(stmt) && stmt.name && stmt.name.text === authoringMeta.className) {
      targetClassDecl = stmt;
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
        `请将状态与逻辑放入 @gdclass 类的强类型字段或方法中`,
      ),
    );
  }

  if (!targetClassDecl) {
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

  // Deep scan for dynamic constructs across the class AST first so the developer gets ALL diagnostics in one build!
  const scanDynamicAst = (node) => {
    if (ts.isExpression(node) && !ts.isArrayLiteralExpression(node) && !ts.isDeclarationName(node) &&
        checker.isArrayType(checker.getTypeAtLocation(node))) {
      const parent = node.parent;
      const lengthOrPush = ts.isPropertyAccessExpression(parent) && parent.expression === node &&
        (parent.name.text === "length" || (parent.name.text === "push" && ts.isCallExpression(parent.parent) &&
          parent.parent.expression === parent && parent.parent.arguments.length === 1));
      if (!lengthOrPush && !(ts.isElementAccessExpression(parent) && parent.expression === node)) {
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
  scanDynamicAst(targetClassDecl);
  for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)]) {
    const start = d.start ?? 0;
    const pos = sf.getLineAndCharacterOfPosition(start);
    diagnostics.push({ file: relPath, line: pos.line + 1, column: pos.character + 1,
      code: "TS" + d.code, snippet: sf.text.slice(start, start + (d.length || 0)).slice(0, 96),
      reason: ts.flattenDiagnosticMessageText(d.messageText, "\n"), suggestion: "修正严格类型检查后再晋升" });
  }

  if (diagnostics.length > 0) {
    return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
  }

  // Collect fields & methods of targetClassDecl
  const fields = new Map(); // propName -> { name, cppField, typeDesc, initNode, isExport, exportMeta }
  const methods = new Map(); // methodName -> { name, cppMethod, decl, params, returnDesc, isPrivate }
  const exportMap = new Map((authoringMeta.exports || []).map((e) => [e.name, e]));
  const signalMetaMap = new Map((authoringMeta.signals || []).map((s) => [s.name, s]));
  const baseClassName = authoringMeta.baseType || "Node";

  for (const member of targetClassDecl.members) {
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
      let typeDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, member.type, member.initializer || member);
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
        const pDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, p.type, p.initializer || p);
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
      let retDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, member.type, null);
      if (!retDesc) {
        const sig = checker.getSignatureFromDeclaration(member);
        if (sig) {
          const rt = checker.getReturnTypeOfSignature(sig);
          const rtStr = checker.typeToString(rt).trim();
          retDesc = mapRegistryTypeToKind(rtStr, registry) || { kind: "void" };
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
          "C++20 @gdclass 实例由 Godot 节点直接托管，请将初始化逻辑移至 Start() 或 _ready() 生命周期",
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
  const cppStructName = obf.nextIdent("GtxCls");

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
      const targetType = expr.type ? classifyTsTypeNodeOrChecker(ts, checker, registry, expr.type, null) : null;
      const inner = compileMethodOrInitExpr(innerExpr, scopeStack, targetType || expectedDesc);
      return { code: inner.code, desc: (targetType && !targetType.dynamic) ? targetType : inner.desc };
    }

    if (ts.isNumericLiteral(expr)) {
      return { code: obf.emitObfNumber(Number(expr.text)), desc: { kind: "number" } };
    }

    if (expr.kind === ts.SyntaxKind.TrueKeyword) {
      return { code: "true", desc: { kind: "boolean" } };
    }
    if (expr.kind === ts.SyntaxKind.FalseKeyword) {
      return { code: "false", desc: { kind: "boolean" } };
    }
    if (expr.kind === ts.SyntaxKind.NullKeyword || expr.kind === ts.SyntaxKind.UndefinedKeyword) {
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
      return { code: "this", desc: { kind: "this" } };
    }

    if (ts.isIdentifier(expr)) {
      if (expr.text === "undefined") {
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
      const wf = compileMethodOrInitExpr(expr.whenFalse, scopeStack, wt.desc);
      return {
        code: `((${coerceToBoolCode(cond)}) ? (${wt.code}) : (${wf.code}))`,
        desc: wt.desc.kind === "null" ? wf.desc : wt.desc,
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
      if (registry.isGodotClass(ctorName)) {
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
        `不支持在 C++20 原生类中动态构造非引擎类型 new ${ctorName}()`,
        `请改用栈值类型或 Godot 原生类`,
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
        if (prop === "PI") return { code: obf.emitObfNumber(Math.PI), desc: { kind: "number" } };
        if (prop === "E") return { code: obf.emitObfNumber(Math.E), desc: { kind: "number" } };
        if (prop === "SQRT2") return { code: obf.emitObfNumber(Math.SQRT2), desc: { kind: "number" } };
      }

      const target = compileMethodOrInitExpr(expr.expression, scopeStack);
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
        const snExpr = obf.emitCachedObfStringName(propMeta.name || camelToSnakeCase(prop));
        let propDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, null, expr);
        if (!propDesc || propDesc.dynamic) {
          propDesc = mapRegistryTypeToKind(propMeta.type, registry);
        }
        if (!propDesc || propDesc.dynamic) {
          throw makeDiagnostic(
            ts,
            sf,
            relPath,
            expr,
            "UNKNOWN_GODOT_PROPERTY_TYPE",
            `无法静态确定 Godot 对象 (${target.desc.className}) 属性 "${prop}" 的类型`,
            `请通过显式类型转换或强类型 Getter 调用明确类型`,
          );
        }
        return {
          code: variantToCppExpr(`gtx_aot_get_prop(${target.code}, ${snExpr})`, propDesc),
          desc: propDesc,
        };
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
          const snExpr = obf.emitCachedObfStringName(propMeta.name || camelToSnakeCase(prop));
          const rhs = compileMethodOrInitExpr(expr.right, scopeStack);
          return {
            code: `gtx_aot_set_prop(${lhsTarget.code}, ${snExpr}, ${cppExprToVariantCode(rhs)})`,
            desc: rhs.desc,
          };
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
        const idxExpr = compileMethodOrInitExpr(expr.left.argumentExpression, scopeStack);
        if (arrTarget.desc.kind === "array") {
          const rhs = compileMethodOrInitExpr(expr.right, scopeStack, arrTarget.desc.elementType);
          return {
            code: `gtx_vec_set(${arrTarget.code}, ${coerceToNumberCode(idxExpr)}, ${rhs.code})`,
            desc: arrTarget.desc.elementType,
          };
        }
      }

      const lhs = compileMethodOrInitExpr(expr.left, scopeStack);
      const rhs = compileMethodOrInitExpr(expr.right, scopeStack, lhs.desc);
      if (op === ts.SyntaxKind.EqualsToken) {
        if (lhs.desc.kind === "object" && rhs.desc.kind === "null") {
          return { code: `(${lhs.code} = GtxAotObj())`, desc: lhs.desc };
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

    const left = compileMethodOrInitExpr(expr.left, scopeStack);
    const right = compileMethodOrInitExpr(expr.right, scopeStack);

    // Logical ||, ??, &&
    if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(op)) {
      const kind = left.desc.kind;
      if (kind === "null" && op !== ts.SyntaxKind.AmpersandAmpersandToken) {
        return { code: `((void)(${left.code}), (${right.code}))`, desc: right.desc };
      }
      if (op === ts.SyntaxKind.QuestionQuestionToken && ["number", "boolean", "string"].includes(kind)) return left;
      if (!["number", "boolean", "string", "object"].includes(kind) || right.desc.kind !== kind) {
        throw makeDiagnostic(ts, sf, relPath, expr, "LOGICAL_OPERAND_TYPES",
          "短路结果无法用单一原生类型表示", "保留 V8 操作数语义");
      }
      const truthy = coerceToBoolCode({ code: "lhs", desc: left.desc });
      const test = op === ts.SyntaxKind.QuestionQuestionToken ? "lhs.id != 0" : truthy;
      const value = op === ts.SyntaxKind.AmpersandAmpersandToken ? `(${right.code}) : lhs` : `lhs : (${right.code})`;
      return { code: `([&]() { const auto lhs = (${left.code}); return (${test}) ? ${value}; }())`, desc: left.desc };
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
        if (args.length === 0) return { code: obf.emitObfNumber(0), desc: { kind: "number" } };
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
          const radix = args.length > 0 ? coerceToNumberCode(compileMethodOrInitExpr(args[0], scopeStack)) : "10.0";
          return { code: `gtx_num_to_str_radix(${recv.code}, static_cast<int32_t>(${radix}))`, desc: { kind: "string" } };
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

      // Built-in Array methods: push, pop
      if (recv.desc.kind === "array") {
        if (mname === "push" && args.length >= 1) {
          const item = compileMethodOrInitExpr(args[0], scopeStack, recv.desc.elementType);
          return { code: `gtx_vec_push(${recv.code}, ${item.code})`, desc: { kind: "number" } };
        }
        if (mname === "pop") {
          return { code: `gtx_vec_pop(${recv.code})`, desc: recv.desc.elementType };
        }
      }

      // Godot Object method calls!
      if (recv.desc.kind === "object") {
        requireLiveReceiver(recv, expr);
        const methodMeta = registry.lookupMethodMeta(recv.desc.className, mname);
        const snExpr = obf.emitCachedObfStringName(methodMeta.name || camelToSnakeCase(mname));
        const varArgs = args.map((a) => cppExprToVariantCode(compileMethodOrInitExpr(a, scopeStack)));
        let retDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, null, expr);
        if (!retDesc || retDesc.dynamic) {
          retDesc = mapRegistryTypeToKind(methodMeta.returnType, registry) || { kind: "void" };
        }
        const rawCall = `gtx_aot_call_method(${recv.code}, ${snExpr}, { ${varArgs.join(", ")} })`;
        return {
          code: variantToCppExpr(rawCall, retDesc),
          desc: retDesc,
        };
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
        let typeDesc = classifyTsTypeNodeOrChecker(ts, checker, registry, decl.type, decl.initializer || decl);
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
          const initCode = initCompiled ? initCompiled.code : `${cppT}{}`;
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
    if (ts.isWhileStatement(st)) {
      const cond = compileMethodOrInitExpr(st.expression, scopeStack);
      scopeStack.push(new Map());
      const bodyLines = ts.isBlock(st.statement)
        ? compileStatementList(st.statement.statements, scopeStack, currentMethodReturnDesc, `${indent}  `)
        : compileStatement(st.statement, scopeStack, currentMethodReturnDesc, `${indent}  `);
      scopeStack.pop();
      return [`${indent}while (${coerceToBoolCode(cond)}) {`, ...bodyLines, `${indent}}`];
    }
    if (ts.isForStatement(st)) {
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
              : { code: obf.emitObfNumber(0), desc: { kind: "number" } };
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
      return out;
    }
    if (ts.isBreakStatement(st)) return [`${indent}break;`];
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
    const fieldLines = [];
    const ctorInitLines = [];
    for (const fld of fields.values()) {
      const cppT = cppTypeForDescriptor(fld.typeDesc);
      fieldLines.push(`  ${cppT} ${fld.cppField}{};`);
      if (fld.initNode) {
        const compiledInit = compileMethodOrInitExpr(fld.initNode, [new Map()], fld.typeDesc);
        if (fld.typeDesc.kind === "object" && compiledInit.desc.kind === "null") {
          ctorInitLines.push(`    this->${fld.cppField} = GtxAotObj();`);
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
      const bodyLines = compileStatementList(m.decl.body.statements, [scope], m.returnDesc, "      ");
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
    const readyMethod = methods.get("_ready") || methods.get("Start") || methods.get("start") || null;
    const processMethod = methods.get("_process") || methods.get("Update") || methods.get("update") || null;
    const physicsMethod = methods.get("_physics_process") || methods.get("FixedUpdate") || methods.get("physicsUpdate") || null;
    const exitMethod = methods.get("_exit_tree") || methods.get("OnExitTree") || methods.get("OnDestroy") || methods.get("dispose") || null;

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

    const lifecycleNames = new Set([
      "Awake", "Start", "start", "Update", "update", "FixedUpdate", "physicsUpdate",
      "OnExitTree", "OnDestroy", "dispose", "_ready", "_process", "_physics_process", "_input", "_exit_tree",
    ]);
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
        ? `  [](void *st) noexcept { static_cast<${cppStructName} *>(st)->${readyMethod.cppMethod}(); },`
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
      fieldCount: fields.size,
      methodCount: methods.size,
      diagnostics: [],
    };
  } catch (diagOrErr) {
    if (diagOrErr && diagOrErr.code && diagOrErr.reason) {
      diagnostics.push(diagOrErr);
      return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
    }
    diagnostics.push(
      makeDiagnostic(
        ts,
        sf,
        relPath,
        targetClassDecl,
        "AOT_CODEGEN_FALLBACK",
        `C++20 代码生成回退：${diagOrErr && diagOrErr.message ? diagOrErr.message : String(diagOrErr)}`,
        `该脚本已安全自动回退至 V8 字节码管线`,
      ),
    );
    return { eligible: false, isGdClass: true, authoringMeta, diagnostics };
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
    "#include <charconv>",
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
    "  if (std::isnan(v)) return ::godot::String(\"NaN\");",
    "  if (std::isinf(v)) return v < 0.0 ? ::godot::String(\"-Infinity\") : ::godot::String(\"Infinity\");",
    "  if (v == 0.0) return ::godot::String(\"0\");",
    "  char buf[64]{};",
    "  std::to_chars(buf, buf + sizeof(buf) - 1, std::fabs(v), std::chars_format::scientific);",
    "  const char *e = std::strchr(buf, 'e');",
    "  const int exponent = std::atoi(e + 1);",
    "  std::string digits;",
    "  for (const char *p = buf; p < e; ++p) if (*p != '.') digits += *p;",
    "  std::string out = v < 0 ? \"-\" : \"\";",
    "  if (exponent < -6 || exponent >= 21) {",
    "    out += digits[0];",
    "    if (digits.size() > 1) out += \".\" + digits.substr(1);",
    "    out += exponent < 0 ? \"e\" : \"e+\";",
    "    out += std::to_string(exponent);",
    "  } else if (exponent < 0) {",
    "    out += \"0.\" + std::string(-1 - exponent, '0') + digits;",
    "  } else {",
    "    const size_t point = static_cast<size_t>(exponent + 1);",
    "    if (point < digits.size()) digits.insert(point, 1, '.');",
    "    else digits.resize(point, '0');",
    "    out += digits;",
    "  }",
    "  return ::godot::String::utf8(out.c_str());",
    "}",
    "",
    "inline ::godot::String gtx_num_to_str_radix(double v, int32_t radix) noexcept {",
    "  if (radix < 2 || radix > 36 || radix == 10) return gtx_num_to_str(v);",
    "  if (!std::isfinite(v)) return gtx_num_to_str(v);",
    "  int64_t n = static_cast<int64_t>(std::trunc(v));",
    "  if (n == 0) return ::godot::String(\"0\");",
    "  const bool neg = n < 0;",
    "  uint64_t u = neg ? static_cast<uint64_t>(-n) : static_cast<uint64_t>(n);",
    "  static constexpr char kDigits[] = \"0123456789abcdefghijklmnopqrstuvwxyz\";",
    "  char rev[72];",
    "  int pos = 0;",
    "  while (u > 0u && pos < 68) {",
    "    rev[pos++] = kDigits[u % static_cast<uint64_t>(radix)];",
    "    u /= static_cast<uint64_t>(radix);",
    "  }",
    "  if (neg) rev[pos++] = '-';",
    "  char out[72];",
    "  for (int i = 0; i < pos; ++i) out[i] = rev[pos - 1 - i];",
    "  out[pos] = '\\0';",
    "  return ::godot::String::utf8(out, pos);",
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
    "inline T gtx_vec_set(std::vector<T> &v, double idx_f, const T &val) noexcept {",
    "  const int64_t i = static_cast<int64_t>(std::trunc(idx_f));",
    "  if (i >= 0 && i < 67108864) {",
    "    if (static_cast<size_t>(i) >= v.size()) v.resize(static_cast<size_t>(i) + 1u);",
    "    v[static_cast<size_t>(i)] = val;",
    "  }",
    "  return val;",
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
    "inline ::godot::Variant gtx_aot_get_prop(const GtxAotObj &h, const ::godot::StringName &prop) noexcept {",
    "  ::godot::Object *obj = h.resolve();",
    "  return obj != nullptr ? obj->get(prop) : ::godot::Variant();",
    "}",
    "",
    "inline ::godot::Variant gtx_aot_set_prop(const GtxAotObj &h, const ::godot::StringName &prop, const ::godot::Variant &val) noexcept {",
    "  if (::godot::Object *obj = h.resolve()) {",
    "    obj->set(prop, val);",
    "  }",
    "  return val;",
    "}",
    "",
    "inline ::godot::Variant gtx_aot_call_method(const GtxAotObj &h, const ::godot::StringName &method, std::initializer_list<::godot::Variant> args) noexcept {",
    "  ::godot::Object *obj = h.resolve();",
    "  if (obj == nullptr) return ::godot::Variant();",
    "  ::godot::Array arr;",
    "  for (const auto &a : args) arr.push_back(a);",
    "  return obj->callv(method, arr);",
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
  const lines = [
    "# GodotTSX C++20 原生机器码晋升与动态写法审计报告",
    "",
    `- **项目路径**：\`${report.projectDir}\``,
    `- **审计时间**：\`${report.generatedAt}\``,
    `- **参与构建业务脚本总数**：\`${report.summary.activeScriptCount}\``,
    `- **自动晋升 C++20 原生机器码**：\`${report.summary.promotedCpp20Count}\`（纯函数模块 \`${report.summary.promotedFunctionModuleCount}\` 个，\`@gdclass\` 业务类 \`${report.summary.promotedGdClassCount}\` 个）`,
    `- **含动态写法回退 V8 字节码**：\`${report.summary.fallbackV8Count}\``,
    `- **C++20 原生化覆盖率**：**\`${report.summary.promotionRatePercent}%\`**`,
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
      const kindLabel = item.kind === "gdclass" ? "`@gdclass` 原生类" : "纯计算/工具模块";
      const detail = item.kind === "gdclass"
        ? `类名 \`${item.className}\`（${item.fieldCount} 字段 / ${item.methodCount} 方法 -> 64位哈希分发表）`
        : `${item.exportedFunctionCount} 个导出函数 -> 多态白盒控制流平坦化`;
      lines.push(`| \`${item.file}\` | ${kindLabel} | ${detail} |`);
    }
    lines.push("");
  }

  lines.push("## 二、回退至 V8 字节码的脚本及动态写法改写建议", "");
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

function analyzeAndCompileProjectMonolithicAot({
  repoRoot,
  projectDir,
  allTsFiles,
  allowedGdClassResSet = null,
  disableAot = false,
  disableGdClassAot = true,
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

  const project = { ts, repoRoot, projectDir, allTsFiles };
  const { program, checker } = createTsProgramForProject(project);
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
    let meta = null;
    try {
      meta = parseTsAuthoringScriptMetadata(f.sourceText, f.resPath || `res://${normRel}`);
    } catch {
      meta = null;
    }
    if (meta && meta.className) {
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
  const taintedRelPaths = new Set();
  for (const f of remainingCandidateFiles) {
    if (!f.parsedMeta || !f.parsedMeta.className) {
      // Non-@gdclass file that failed pure-function AOT check is a dynamic helper/worker module
      taintedRelPaths.add(f.relPath);
    }
  }

  const obf = createCpp20ObfEmitter(crypto.randomBytes(16), constUnmaskKeyBigInt);
  const gdClassSpecs = [];
  const fallbackScripts = [];
  const gdClassAotFiles = [];
  const promotedGdClassResPaths = new Set();

  for (const f of remainingCandidateFiles) {
    const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
    const sf = program.getSourceFile(absNorm) ||
      ts.createSourceFile(absNorm, f.sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

    if (fallbackReasons.has(f.relPath)) {
      fallbackScripts.push({ file: f.relPath, className: f.parsedMeta?.className || null,
        diagnostics: [makeDiagnostic(ts, sf, f.relPath, sf, "AOT_MODULE_FALLBACK",
          fallbackReasons.get(f.relPath), "此模块保留原始 V8 实现")] });
      taintedRelPaths.add(f.relPath);
      continue;
    }
    if (disableGdClassAot || !f.parsedMeta || !f.parsedMeta.className) {
      const diag = makeDiagnostic(
        ts,
        sf,
        f.relPath,
        sf,
        f.parsedMeta?.className ? "GDCLASS_AOT_NOT_ENABLED" : "DYNAMIC_HELPER_OR_WORKER_MODULE",
        f.parsedMeta?.className
          ? "当前构建未启用 --gdclass-aot"
          : "包含顶层副作用、Worker 消息处理或非纯函数的动态模块",
        "纯算法函数请保持无顶层副作用的强类型 export function，节点组件请使用强类型 @gdclass",
      );
      fallbackScripts.push({
        file: f.relPath,
        className: f.parsedMeta ? f.parsedMeta.className : null,
        diagnostics: [diag],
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
      taintedRelPaths,
      obf,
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
        diagnostics: res.diagnostics,
      });
    }
  }

  // Assemble unified C++20 translation unit for monolithic linking into gd_native_core.dll / .so / .a
  const hasPureFunctions = (pureGenerated.exportedManifestEntries || []).length > 0;
  const hasGdClasses = gdClassSpecs.length > 0;
  const hasMonolithicAot = hasPureFunctions || hasGdClasses;

  let monolithicCppSource = "";
  if (hasMonolithicAot) {
    const parts = [
      "// Auto-generated GodotTSX Monolithic C++20 Native AOT Translation Unit (Zero Plaintext Symbols)",
      "#define JB_AOT_STATIC_LINK 1",
      "#define JB_AOT_MONOLITHIC_CRT 1",
      "#include <cmath>",
      "#include <cstddef>",
      "#include <cstdint>",
      "#include <cstring>",
    ];
    if (hasPureFunctions) {
      const slotMaskHex = formatHexU32(pureGenerated.sessionSlotMask);
      const constKeyHex = formatHexU64(pureGenerated.constUnmaskKeyBigInt);
      parts.push(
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
    if (hasGdClasses) {
      parts.push(
        buildGdClassRuntimePreambleCpp(constUnmaskKeyBigInt),
        "namespace {",
        ...obf.helperDecls,
        ...gdClassSpecs.flatMap((spec) => spec.cppStructLines),
        "struct GtxAutoRegNativeGdClasses final {",
        "  GtxAutoRegNativeGdClasses() noexcept {",
        ...gdClassSpecs.map(
          (spec) =>
            `    ::godot::godottsx_register_native_aot_gdclass(${formatHexU64(spec.classHash64)}, &${spec.vtableName});`,
        ),
        "  }",
        "} g_gtx_auto_reg_native_gdclasses;",
        "} // namespace",
      );
    }
    monolithicCppSource = `${parts.join("\n")}\n`;
  }

  const promotedScripts = [
    ...pureFunctionAotFiles.map((f) => ({
      file: f.relPath,
      kind: "function_module",
      exportedFunctionCount: (pureGenerated.exportedManifestEntries || []).filter(
        (e) => String(e.relPath).replace(/\\/g, "/") === f.relPath,
      ).length,
    })),
    ...gdClassSpecs.map((s, idx) => ({
      file: gdClassAotFiles[idx].relPath,
      kind: "gdclass",
      className: s.className,
      fieldCount: s.fieldCount,
      methodCount: s.methodCount,
    })),
  ];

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

  const aotRelSet = new Set([
    ...pureFunctionAotFiles.map((f) => f.relPath),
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
      promotedGdClassCount: gdClassSpecs.length,
      fallbackV8Count: fallbackScripts.length,
      promotionRatePercent,
      runtimeDeliveryTier,
    },
    promotedScripts,
    fallbackScripts,
    skippedExternalScripts,
  };

  return {
    hasMonolithicAot,
    pureFunctionAotFiles,
    gdClassAotFiles,
    fallbackV8Files,
    monolithicCppSource,
    stubSourcesByRelJs: pureGenerated.stubSourcesByRelJs || {},
    aotExportRenameMap: pureGenerated.aotExportRenameMap || {},
    exportedFunctionCount: (pureGenerated.exportedManifestEntries || []).length,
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
