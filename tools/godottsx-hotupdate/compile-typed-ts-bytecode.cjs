"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { scalarizeTsVectorSource } = require("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");

function godotSnakeToJsCamel(value) {
  const raw = String(value || "");
  if (!raw || raw.startsWith("_")) return "";
  const parts = raw.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "";
  const pascalVal = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  return pascalVal.charAt(0).toLowerCase() + pascalVal.slice(1);
}

function readDeclaredStandaloneTvmModelIndex(rootKey) {
  const tcManifestPath = path.join(rootKey, "prebuilt", "toolchain-manifest.json");
  if (!fs.existsSync(tcManifestPath)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(tcManifestPath, "utf8"));
  } catch (err) {
    throw new Error(`无法解析独立工具链清单 toolchain-manifest.json：${err.message}`);
  }
  const cats = parsed && parsed.webExportTools && parsed.webExportTools.categories;
  const entry = cats && cats.standaloneTvmModelIndex;
  return entry && typeof entry === "object" ? entry : null;
}

const cachedGodotObjectModels = new Map();
function loadGodotTypedObjectModel(repoRoot) {
  const rootKey = repoRoot ? path.resolve(repoRoot) : path.resolve(__dirname, "../..");
  if (cachedGodotObjectModels.has(rootKey)) return cachedGodotObjectModels.get(rootKey);
  const compactIndexPath = path.join(
    rootKey,
    "prebuilt",
    "sdk",
    "godot-tvm-object-model.index.json.br",
  );
  const manifestPath = path.join(
    rootKey,
    "mini-game-host",
    "shared-sdk",
    "generated",
    "godot-typed-object-model.manifest.json",
  );
  const declaredIndex = readDeclaredStandaloneTvmModelIndex(rootKey);
  let raw = null;
  if (declaredIndex || fs.existsSync(compactIndexPath)) {
    if (!fs.existsSync(compactIndexPath)) {
      throw new Error(
        `独立工具链清单已声明 TVM 对象模型索引但文件缺失（禁止静默退回精简 packedArray 清单）：${compactIndexPath}`,
      );
    }
    const rawBrBytes = fs.readFileSync(compactIndexPath);
    if (declaredIndex) {
      const expectedSha = typeof declaredIndex.sha256 === "string" ? declaredIndex.sha256.trim().toLowerCase() : "";
      if (!/^[a-f0-9]{64}$/.test(expectedSha)) {
        throw new Error(`独立工具链清单声明的 TVM 对象模型索引缺少合法 SHA-256：${compactIndexPath}`);
      }
      const actualSha = crypto.createHash("sha256").update(rawBrBytes).digest("hex");
      if (actualSha !== expectedSha) {
        throw new Error(
          `独立 TVM 对象模型索引 SHA-256 与工具链清单不一致（拒绝替换或篡改件）：期望 ${expectedSha}，实际 ${actualSha}`,
        );
      }
    }
    let decompressed;
    let parsed;
    try {
      decompressed = zlib.brotliDecompressSync(rawBrBytes);
      if (declaredIndex && typeof declaredIndex.uncompressedSha256 === "string" && /^[a-f0-9]{64}$/i.test(declaredIndex.uncompressedSha256)) {
        const actualUncompSha = crypto.createHash("sha256").update(decompressed).digest("hex");
        if (actualUncompSha !== declaredIndex.uncompressedSha256.toLowerCase()) {
          throw new Error(
            `解压后 SHA-256 不一致：期望 ${declaredIndex.uncompressedSha256.toLowerCase()}，实际 ${actualUncompSha}`,
          );
        }
      }
      parsed = JSON.parse(decompressed.toString("utf8"));
    } catch (err) {
      throw new Error(`独立 TVM 对象模型索引读取或解压失败（${compactIndexPath}）：${err.message}`);
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.classes ||
      typeof parsed.classes !== "object" ||
      Object.keys(parsed.classes).length === 0
    ) {
      throw new Error(`独立 TVM 对象模型索引结构无效（classes 缺失或为空）：${compactIndexPath}`);
    }
    if (declaredIndex && typeof declaredIndex.classCount === "number" && Object.keys(parsed.classes).length !== declaredIndex.classCount) {
      throw new Error(
        `独立 TVM 对象模型索引类数量与清单不符：期望 ${declaredIndex.classCount}，实际 ${Object.keys(parsed.classes).length}`,
      );
    }
    raw = parsed;
  } else if (fs.existsSync(manifestPath)) {
    raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  }
  const classes = (raw && raw.classes) || {};
  const propLookupCache = new Map();
  const methodLookupCache = new Map();

  function getClassPropIndex(className) {
    if (propLookupCache.has(className)) return propLookupCache.get(className);
    const cls = classes[className];
    if (!cls) return null;
    const map = new Map();
    const props = cls.properties || {};
    for (const snake of Object.keys(props)) {
      const entry = props[snake];
      if (!entry || typeof entry.propertyId !== "number") continue;
      const meta = {
        declaringClassName: className,
        declaringClassId: cls.classId >>> 0,
        propertyId: entry.propertyId >>> 0,
        tag: String(entry.accessorAbiTag || entry.tag || ""),
        writable: entry.writable !== false && entry.readonly !== true,
        readonly: entry.readonly === true,
      };
      map.set(snake, meta);
      const camel = godotSnakeToJsCamel(snake);
      if (camel && !map.has(camel)) map.set(camel, meta);
    }
    propLookupCache.set(className, map);
    return map;
  }

  function getClassMethodIndex(className) {
    if (methodLookupCache.has(className)) return methodLookupCache.get(className);
    const cls = classes[className];
    if (!cls) return null;
    const map = new Map();
    const methods = cls.methods || {};
    for (const snake of Object.keys(methods)) {
      const entry = methods[snake];
      if (!entry || typeof entry.methodId !== "number") continue;
      const meta = {
        declaringClassName: className,
        declaringClassId: cls.classId >>> 0,
        methodId: entry.methodId >>> 0,
        isStatic: Boolean(entry.isStatic),
        isVararg: Boolean(entry.isVararg),
        requiredArgumentCount: Number(entry.requiredArgumentCount || 0),
        fixedArgumentCount: Number(entry.fixedArgumentCount || (Array.isArray(entry.arguments) ? entry.arguments.length : 0)),
        returnTag: String(entry.returnTag || "void"),
        arguments: Array.isArray(entry.arguments) ? entry.arguments : [],
      };
      map.set(snake, meta);
      const camel = godotSnakeToJsCamel(snake);
      if (camel && !map.has(camel)) map.set(camel, meta);
    }
    methodLookupCache.set(className, map);
    return map;
  }

  const helper = {
    hasGodotClass(className) {
      return Boolean(className && Object.prototype.hasOwnProperty.call(classes, className));
    },
    getGodotClassId(className) {
      const cls = classes[className];
      return cls && typeof cls.classId === "number" ? cls.classId >>> 0 : 0;
    },
    resolveGodotProperty(className, propName) {
      let cur = className;
      const seen = new Set();
      while (cur && !seen.has(cur) && Object.prototype.hasOwnProperty.call(classes, cur)) {
        seen.add(cur);
        const idx = getClassPropIndex(cur);
        if (idx && idx.has(propName)) return idx.get(propName);
        cur = classes[cur].inherits || "";
      }
      return null;
    },
    resolveGodotMethod(className, methodName) {
      let cur = className;
      const seen = new Set();
      while (cur && !seen.has(cur) && Object.prototype.hasOwnProperty.call(classes, cur)) {
        seen.add(cur);
        const idx = getClassMethodIndex(cur);
        if (idx && idx.has(methodName)) return idx.get(methodName);
        cur = classes[cur].inherits || "";
      }
      return null;
    },
  };
  cachedGodotObjectModels.set(rootKey, helper);
  return helper;
}

// Must match TvOpcode in native/godottsx_hotupdate_vm/ts_register_vm.h
const OP = Object.freeze({
  NOP: 0,
  MOV_F64: 1,
  MOV_I32: 2,
  CONST_F64: 3,
  CONST_I32: 4,
  F64_TO_I32: 5,
  I32_TO_F64: 6,
  U32_TO_F64: 7,

  F64_ADD: 10,
  F64_SUB: 11,
  F64_MUL: 12,
  F64_DIV: 13,
  F64_MOD: 14,
  F64_NEG: 15,
  F64_ABS: 16,
  F64_SQRT: 17,
  F64_FLOOR: 18,
  F64_CEIL: 19,
  F64_ROUND: 20,
  F64_TRUNC: 21,
  F64_MIN: 22,
  F64_MAX: 23,
  F64_SIN: 24,
  F64_COS: 25,
  F64_ATAN2: 26,
  F64_POW: 27,
  F64_FMA: 28,
  F64_FMS: 29,
  F64_CLAMP: 30,

  I32_ADD: 40,
  I32_SUB: 41,
  I32_IMUL: 42,
  I32_DIV: 43,
  I32_REM: 44,
  I32_NEG: 45,
  I32_AND: 46,
  I32_OR: 47,
  I32_XOR: 48,
  I32_SHL: 49,
  I32_SHR: 50,
  I32_USHR: 51,
  I32_NOT: 52,
  I32_BNOT: 53,
  I32_ROTL: 54,
  I32_ADD_IMM: 55,
  I32_IMUL_IMM: 56,
  I32_IMUL_ROTL: 57,

  CMP_F64_LT: 60,
  CMP_F64_LE: 61,
  CMP_F64_GT: 62,
  CMP_F64_GE: 63,
  CMP_F64_EQ: 64,
  CMP_F64_NE: 65,
  CMP_I32_LT: 66,
  CMP_I32_LE: 67,
  CMP_I32_GT: 68,
  CMP_I32_GE: 69,
  CMP_I32_EQ: 70,
  CMP_I32_NE: 71,

  JMP: 80,
  JMP_TRUE: 81,
  JMP_FALSE: 82,
  BR_F64_LT: 83,
  BR_F64_LE: 84,
  BR_F64_GT: 85,
  BR_F64_GE: 86,
  BR_I32_LT: 87,
  BR_I32_LE: 88,
  BR_I32_GT: 89,
  BR_I32_GE: 90,
  BR_I32_EQ: 91,
  BR_I32_NE: 92,
  FOR_INC_LT_I32: 93,

  BUF_LEN_ELEMS: 100,
  F32_LOAD: 101,
  F32_STORE: 102,
  F64_LOAD: 103,
  F64_STORE: 104,
  I32_LOAD: 105,
  I32_STORE: 106,
  U8_LOAD: 107,
  U8_STORE: 108,
  CONST_STR_LEN: 109,
  CONST_STR_CHAR: 110,

  BYTE_LOAD_F32: 111,
  BYTE_STORE_F32: 112,
  BYTE_LOAD_F64: 113,
  BYTE_STORE_F64: 114,
  BYTE_LOAD_I32: 115,
  BYTE_STORE_I32: 116,
  BYTE_LOAD_U8: 117,
  BYTE_STORE_U8: 118,
  BUF_LEN_STRIDE: 119,

  VEC3_SET: 120,
  VEC3_UNPACK: 121,
  VEC3_ADD: 122,
  VEC3_SUB: 123,
  VEC3_SCALE: 124,
  VEC3_MAD: 125,
  VEC3_DOT: 126,
  VEC3_LEN_SQ: 127,
  VEC3_LEN: 128,
  VEC3_DIST_SQ: 129,
  VEC3_NORMALIZE: 130,
  SIMD_STEP_2D_STRIDE4: 131,
  SIMD_STEP_3D_STRIDE6: 132,

  CALL_TVM: 140,
  THIS_GET_F64: 141,
  THIS_SET_F64: 142,
  THIS_GET_I32: 143,
  THIS_SET_I32: 144,
  GD_SET_POS3D: 145,
  GD_GET_POS3D: 146,
  GD_CALL_VOID_F64: 147,
  THIS_FMA_F64: 148,
  THIS_FMS_F64: 149,

  RET_VOID: 150,
  RET_F64: 151,
  RET_I32: 152,
  RET_U32: 153,
  RET_BOOL: 154,

  OBJ_GET_F64: 160,
  OBJ_SET_F64: 161,
  OBJ_FMA_F64: 162,
  OBJ_FMS_F64: 163,

  GD_PTRCALL_VOID_0: 164,
  GD_PTRCALL_F64_1: 165,
  GD_PTRCALL_VEC3: 166,
  GD_PROP_SET_F64: 167,
  GD_PROP_GET_F64: 168,
  TRAP: 169,
  GD_SET_ROT3D: 170,
  GD_GET_ROT3D: 171,
  GD_PROP_GET_VEC3: 172,
  GD_PROP_SET_VEC3: 173,
  GD_PROP_GET_VEC2: 174,
  GD_PROP_SET_VEC2: 175,
  GD_PROP_GET_F64_EX: 176,
  GD_PROP_SET_F64_EX: 177,
  GD_PROP_GET_BOOL: 178,
  GD_PROP_SET_BOOL: 179,
  GD_PROP_GET_COLOR: 180,
  GD_PROP_SET_COLOR: 181,
  GD_CALL_0_EX: 182,
  GD_CALL_1_F64_EX: 183,
  GD_CALL_1_VEC3_EX: 184,
  GD_CALL_1_OBJ_EX: 185,
  GD_SELF_HANDLE: 186,
  GD_CALL_1_VEC2_EX: 187,
});

const PARAM_KIND = Object.freeze({
  F64: 0,
  I32: 1,
  BOOL: 2,
  BUF_VIEW: 3,
  OBJ_ID: 4,
  OBJ_ARRAY: 5,
});

const RET_KIND = Object.freeze({
  VOID: 0,
  F64: 1,
  I32: 2,
  U32: 3,
  BOOL: 4,
});

const { lifecycle: hooksForClass } = require("../godottsx-script-metadata/gdclass-lifecycle.json");
const HOTSPOT_LIFECYCLE_NAMES = new Set([...hooksForClass.update, ...hooksForClass.physics_update]);

const STRUCT_SCALAR_META = Object.freeze({
  f64: { size: 8, align: 8, isFloat: true, loadOp: OP.BYTE_LOAD_F64, storeOp: OP.BYTE_STORE_F64 },
  f32: { size: 4, align: 4, isFloat: true, loadOp: OP.BYTE_LOAD_F32, storeOp: OP.BYTE_STORE_F32 },
  i32: { size: 4, align: 4, isFloat: false, loadOp: OP.BYTE_LOAD_I32, storeOp: OP.BYTE_STORE_I32 },
  u32: { size: 4, align: 4, isFloat: false, loadOp: OP.BYTE_LOAD_I32, storeOp: OP.BYTE_STORE_I32 },
  u8: { size: 1, align: 1, isFloat: false, loadOp: OP.BYTE_LOAD_U8, storeOp: OP.BYTE_STORE_U8 },
});

function alignUp(offset, align) {
  const mask = align - 1;
  return (offset + mask) & ~mask;
}

class FastContractViolationError extends Error {
  constructor(diagnostic) {
    super(
      `[@fast 强契约门禁拦截] ${diagnostic.file}:${diagnostic.line}:${diagnostic.column} (${diagnostic.symbol}) ` +
        `包含无法编译至 Tier-2 超指令核的动态语法：${diagnostic.reason}` +
        (diagnostic.snippet ? ` | 代码片段: \`${diagnostic.snippet}\`` : "") +
        (diagnostic.suggestion ? ` | 修复建议: ${diagnostic.suggestion}` : ""),
    );
    this.name = "FastContractViolationError";
    this.code = "E_FAST_CONTRACT_VIOLATION";
    this.diagnostic = diagnostic;
  }
}

class Tier2UnsupportedError extends Error {
  constructor(message, astNode, suggestion = "", emitFallbackDiagnostic = false) {
    super(message);
    this.name = "Tier2UnsupportedError";
    this.astNode = astNode || null;
    this.suggestion = suggestion;
    this.emitFallbackDiagnostic = Boolean(emitFallbackDiagnostic);
  }
}

function encodeInstBuffer(op, r0 = 0, r1 = 0, r2 = 0, imm32 = 0) {
  const b = Buffer.allocUnsafe(8);
  b[0] = op & 0xff;
  b[1] = r0 & 0xff;
  b[2] = r1 & 0xff;
  b[3] = r2 & 0xff;
  b.writeInt32LE(imm32 | 0, 4);
  return b;
}

function unwrapParens(ts, node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function getNodeLoc(sf, node) {
  if (!sf || !node || typeof node.getStart !== "function") {
    return { line: 1, column: 1, snippet: "" };
  }
  const start = node.getStart(sf);
  const lc = sf.getLineAndCharacterOfPosition(start);
  const raw = node.getText(sf).replace(/\s+/g, " ").trim();
  return {
    line: lc.line + 1,
    column: lc.character + 1,
    snippet: raw.length > 88 ? `${raw.slice(0, 85)}...` : raw,
  };
}

function hasFastDecoratorOrJsDoc(ts, sf, decl) {
  // 1. Check `@fast` / `@fast(...)` / `@hotpath` / `@hotpath(...)` decorators
  const decorators = ts.canHaveDecorators && ts.canHaveDecorators(decl) ? ts.getDecorators(decl) : decl.decorators;
  if (Array.isArray(decorators)) {
    for (const dec of decorators) {
      const expr = dec.expression;
      if (ts.isIdentifier(expr) && (expr.text === "fast" || expr.text === "hotpath")) {
        return true;
      }
      if (
        ts.isCallExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        (expr.expression.text === "fast" || expr.expression.text === "hotpath")
      ) {
        return true;
      }
    }
  }
  // 2. Check JSDoc `/** @fast */` or `/** @hotpath */` (works on top-level `export function` too!)
  const jsDocs = decl.jsDoc;
  if (Array.isArray(jsDocs)) {
    for (const doc of jsDocs) {
      const fullText = doc.getText(sf);
      if (/@(?:fast|hotpath)\b/.test(fullText)) return true;
    }
  }
  const fullStart = decl.getFullStart();
  const start = decl.getStart(sf);
  if (start > fullStart) {
    const leading = sf.text.slice(fullStart, start);
    if (/@(?:fast|hotpath)\b/.test(leading)) return true;
  }
  return false;
}

function evalCompileTimeConstExpr(ts, expr, enumMap, localEnumMembers, constMap, isShadowed = null) {
  const e = unwrapParens(ts, expr);
  if (!e) return null;
  if (ts.isNumericLiteral(e)) return Number(e.text);
  if (e.kind === ts.SyntaxKind.TrueKeyword) return 1;
  if (e.kind === ts.SyntaxKind.FalseKeyword) return 0;
  if (ts.isIdentifier(e)) {
    if (isShadowed && isShadowed(e.text)) return null;
    if (localEnumMembers && localEnumMembers.has(e.text)) return localEnumMembers.get(e.text);
    if (constMap && constMap.has(e.text)) return constMap.get(e.text);
    return null;
  }
  if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
    if (isShadowed && isShadowed(e.expression.text)) return null;
    const em = enumMap && enumMap.get(e.expression.text);
    if (em && em.has(e.name.text)) return em.get(e.name.text);
  }
  if (ts.isPrefixUnaryExpression(e)) {
    const v = evalCompileTimeConstExpr(ts, e.operand, enumMap, localEnumMembers, constMap, isShadowed);
    if (v === null) return null;
    if (e.operator === ts.SyntaxKind.MinusToken) return -v;
    if (e.operator === ts.SyntaxKind.PlusToken) return +v;
    if (e.operator === ts.SyntaxKind.TildeToken) return ~(v | 0);
    if (e.operator === ts.SyntaxKind.ExclamationToken) return v ? 0 : 1;
  }
  if (ts.isBinaryExpression(e)) {
    const l = evalCompileTimeConstExpr(ts, e.left, enumMap, localEnumMembers, constMap, isShadowed);
    const r = evalCompileTimeConstExpr(ts, e.right, enumMap, localEnumMembers, constMap, isShadowed);
    if (l === null || r === null) return null;
    switch (e.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken: return l + r;
      case ts.SyntaxKind.MinusToken: return l - r;
      case ts.SyntaxKind.AsteriskToken: return l * r;
      case ts.SyntaxKind.SlashToken: return l / r;
      case ts.SyntaxKind.BarToken: return (l | 0) | (r | 0);
      case ts.SyntaxKind.AmpersandToken: return (l | 0) & (r | 0);
      case ts.SyntaxKind.CaretToken: return (l | 0) ^ (r | 0);
      case ts.SyntaxKind.LessThanLessThanToken: return (l | 0) << (r & 31);
      case ts.SyntaxKind.GreaterThanGreaterThanToken: return (l | 0) >> (r & 31);
      case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken: return (l >>> 0) >>> (r & 31);
      default: return null;
    }
  }
  return null;
}

function parseDefineStructLayout(ts, callExpr) {
  if (callExpr.arguments.length < 1) return null;
  const arg0 = unwrapParens(ts, callExpr.arguments[0]);
  if (!ts.isObjectLiteralExpression(arg0)) return null;

  let currentOffset = 0;
  let maxAlign = 1;
  const fieldByName = new Map();
  for (const prop of arg0.properties) {
    if (!ts.isPropertyAssignment(prop)) return null;
    const fname = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
    if (!fname || !ts.isStringLiteral(prop.initializer)) return null;
    const stype = prop.initializer.text;
    const meta = STRUCT_SCALAR_META[stype];
    if (!meta) return null;
    currentOffset = alignUp(currentOffset, meta.align);
    if (meta.align > maxAlign) maxAlign = meta.align;
    fieldByName.set(fname, {
      name: fname,
      type: stype,
      byteOffset: currentOffset,
      byteSize: meta.size,
      isFloat: meta.isFloat,
      loadOp: meta.loadOp,
      storeOp: meta.storeOp,
    });
    currentOffset += meta.size;
  }
  if (fieldByName.size === 0) return null;
  const byteStride = alignUp(currentOffset, maxAlign);
  return {
    byteStride,
    alignment: maxAlign,
    fieldByName,
  };
}

const CANONICAL_SDK_SPECIFIERS = new Set([
  "godottsx",
  "godottsx/godot",
  "godottsx/index",
  "godottsx/index.js",
  "godottsx/godot-typed-api",
  "godottsx/godot-typed-api.js",
  "godottsx/behaviour-runtime",
  "godottsx/behaviour-runtime.js",
]);

const ALLOWED_TVM_DECORATORS = new Set(["gdclass", "gdtool", "fast", "hotpath"]);

function collectFileSymbolBindings(ts, sf) {
  const bindings = new Map();
  if (!sf || !Array.isArray(sf.statements)) return bindings;
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const moduleSpec = stmt.moduleSpecifier.text;
      const clause = stmt.importClause;
      if (!clause) continue;
      if (clause.name) {
        bindings.set(clause.name.text, { kind: "import_default", moduleSpec });
      }
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          bindings.set(clause.namedBindings.name.text, { kind: "import_ns", moduleSpec });
        } else if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            const localName = el.name.text;
            const importedName = el.propertyName ? el.propertyName.text : localName;
            bindings.set(localName, { kind: "import_named", moduleSpec, importedName });
          }
        }
      }
    } else if ((ts.isClassDeclaration(stmt) || ts.isFunctionDeclaration(stmt) || ts.isEnumDeclaration(stmt)) && stmt.name) {
      bindings.set(stmt.name.text, { kind: "local" });
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          bindings.set(decl.name.text, { kind: "local" });
        }
      }
    }
  }
  return bindings;
}

function resolveSdkSymbolProvenance(fileBindings, localName, expectedSdkName = localName) {
  if (!fileBindings || !fileBindings.has(localName)) return "ambient";
  const b = fileBindings.get(localName);
  if (b && b.kind === "import_named" && b.importedName === expectedSdkName && CANONICAL_SDK_SPECIFIERS.has(b.moduleSpec)) {
    return "sdk";
  }
  return "invalid";
}

function getUnsupportedDecoratorName(ts, node) {
  if (!node) return null;
  const decorators = ts.canHaveDecorators && ts.canHaveDecorators(node) ? ts.getDecorators(node) : node.decorators;
  if (!Array.isArray(decorators) || decorators.length === 0) return null;
  for (const dec of decorators) {
    const expr = dec.expression;
    let dname = null;
    if (ts.isIdentifier(expr)) {
      dname = expr.text;
    } else if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
      dname = expr.expression.text;
    }
    if (!dname || !ALLOWED_TVM_DECORATORS.has(dname)) {
      return dname || "<decorator>";
    }
  }
  return null;
}

function nodeMutatesIdentifier(ts, root, identName) {
  let mutated = false;
  function lhsMatchesIdent(lhs) {
    const u = unwrapParens(ts, lhs);
    if (!u) return false;
    if (ts.isIdentifier(u)) return u.text === identName;
    if (ts.isArrayLiteralExpression(u)) {
      return u.elements.some((el) => lhsMatchesIdent(ts.isSpreadElement(el) ? el.expression : el));
    }
    if (ts.isObjectLiteralExpression(u)) {
      return u.properties.some((prop) => {
        if (ts.isShorthandPropertyAssignment(prop)) return prop.name.text === identName;
        if (ts.isPropertyAssignment(prop)) return lhsMatchesIdent(prop.initializer);
        if (ts.isSpreadAssignment(prop)) return lhsMatchesIdent(prop.expression);
        return false;
      });
    }
    return false;
  }
  function visit(n) {
    if (!n || mutated) return;
    if (
      (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
      (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      const opTarget = unwrapParens(ts, n.operand);
      if (opTarget && ts.isIdentifier(opTarget) && opTarget.text === identName) {
        mutated = true;
        return;
      }
    }
    if (ts.isBinaryExpression(n)) {
      const ok = n.operatorToken.kind;
      if (
        (ok === ts.SyntaxKind.EqualsToken ||
          ok === ts.SyntaxKind.PlusEqualsToken ||
          ok === ts.SyntaxKind.MinusEqualsToken ||
          ok === ts.SyntaxKind.AsteriskEqualsToken ||
          ok === ts.SyntaxKind.AsteriskAsteriskEqualsToken ||
          ok === ts.SyntaxKind.SlashEqualsToken ||
          ok === ts.SyntaxKind.PercentEqualsToken ||
          ok === ts.SyntaxKind.BarEqualsToken ||
          ok === ts.SyntaxKind.AmpersandEqualsToken ||
          ok === ts.SyntaxKind.CaretEqualsToken ||
          ok === ts.SyntaxKind.LessThanLessThanEqualsToken ||
          ok === ts.SyntaxKind.GreaterThanGreaterThanEqualsToken ||
          ok === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken ||
          ok === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
          ok === ts.SyntaxKind.BarBarEqualsToken ||
          ok === ts.SyntaxKind.QuestionQuestionEqualsToken) &&
        lhsMatchesIdent(n.left)
      ) {
        mutated = true;
        return;
      }
    }
    if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) {
      if (lhsMatchesIdent(n.initializer)) {
        mutated = true;
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(root);
  return mutated;
}

function collectProjectStaticSchema(ts, parsedFiles) {
  const enumMap = new Map(); // EnumName -> Map<MemberName, number>
  const structMap = new Map(); // StructConstName -> { byteStride, alignment, fieldByName }
  const structTypeAliases = new Map(); // TypeAliasName -> structLayout
  const classHierarchy = new Map(); // ClassName -> { className, baseClassName, decl, sf, relPath, methods: Map }
  const fileConstMaps = new Map(); // relPath -> Map<ConstName, number>
  const fileBindings = new Map(); // relPath -> Map<SymbolName, binding>

  // Pass 1: Enums, defineStruct, and class names
  for (const item of parsedFiles) {
    const constMap = new Map();
    fileConstMaps.set(item.relPath, constMap);
    fileBindings.set(item.relPath, collectFileSymbolBindings(ts, item.origSf || item.sf));
    for (const stmt of item.sf.statements) {
      if (ts.isEnumDeclaration(stmt)) {
        const ename = stmt.name.text;
        const members = enumMap.get(ename) || new Map();
        let nextAuto = 0;
        for (const m of stmt.members) {
          const mname = ts.isIdentifier(m.name) || ts.isStringLiteral(m.name) ? m.name.text : null;
          if (!mname) continue;
          if (m.initializer) {
            const val = evalCompileTimeConstExpr(ts, m.initializer, enumMap, members, constMap);
            if (typeof val === "number" && Number.isFinite(val)) {
              members.set(mname, val);
              nextAuto = Number.isInteger(val) ? val + 1 : NaN;
            }
          } else if (Number.isFinite(nextAuto)) {
            members.set(mname, nextAuto++);
          }
        }
        enumMap.set(ename, members);
      } else if (ts.isVariableStatement(stmt) && (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const decl of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
          const init = unwrapParens(ts, decl.initializer);
          if (
            ts.isCallExpression(init) &&
            ((ts.isIdentifier(init.expression) && init.expression.text === "defineStruct") ||
              (ts.isPropertyAccessExpression(init.expression) && init.expression.name.text === "defineStruct"))
          ) {
            const layout = parseDefineStructLayout(ts, init);
            if (layout) {
              structMap.set(decl.name.text, layout);
            }
            continue;
          }
          const cval = evalCompileTimeConstExpr(ts, init, enumMap, null, constMap);
          if (typeof cval === "number" && Number.isFinite(cval)) {
            constMap.set(decl.name.text, cval);
          }
        }
      } else if (ts.isClassDeclaration(stmt) && stmt.name) {
        let baseClassName = null;
        let ownerGodotClassName = null;
        if (stmt.heritageClauses) {
          for (const hc of stmt.heritageClauses) {
            if (hc.token === ts.SyntaxKind.ExtendsKeyword && hc.types.length > 0) {
              const ht = hc.types[0];
              const expr = ht.expression;
              if (ts.isIdentifier(expr)) baseClassName = expr.text;
              if (ht.typeArguments && ht.typeArguments.length > 0) {
                const taTxt = ht.typeArguments[0].getText(item.sf).trim();
                if (/^[A-Za-z0-9_$]+$/.test(taTxt)) {
                  ownerGodotClassName = taTxt;
                }
              }
            }
          }
        }
        const methods = new Map();
        for (const m of stmt.members) {
          if (ts.isMethodDeclaration(m) && m.name && ts.isIdentifier(m.name) && m.body) {
            methods.set(m.name.text, m);
          }
        }
        classHierarchy.set(stmt.name.text, {
          className: stmt.name.text,
          baseClassName,
          ownerGodotClassName,
          decl: stmt,
          sf: item.sf,
          relPath: item.relPath,
          methods,
        });
      }
    }
  }

  // Pass 2: Type aliases like `type BulletView = StructArrayView<typeof BulletStruct>`
  for (const item of parsedFiles) {
    for (const stmt of item.sf.statements) {
      if (ts.isTypeAliasDeclaration(stmt)) {
        const txt = stmt.type.getText(item.sf).trim();
        const m = txt.match(/^StructArrayView<\s*typeof\s+([A-Za-z0-9_$]+)\s*>$/);
        if (m && structMap.has(m[1])) {
          structTypeAliases.set(stmt.name.text, structMap.get(m[1]));
        }
      }
    }
  }

  return {
    enumMap,
    structMap,
    structTypeAliases,
    classHierarchy,
    fileConstMaps,
    fileBindings,
  };
}

function classifyParamTypeNode(ts, sf, param, schema, fileBindings = null) {
  const tnode = param.type;
  if (!tnode) return { kind: PARAM_KIND.F64, elemType: null, elemShift: 0 };
  const txt = tnode.getText(sf).trim();
  if (txt === "number" || txt === "float") return { kind: PARAM_KIND.F64, elemType: null, elemShift: 0 };
  if (txt === "int") return { kind: PARAM_KIND.I32, elemType: null, elemShift: 0 };
  if (txt === "boolean" || txt === "bool") return { kind: PARAM_KIND.BOOL, elemType: null, elemShift: 0 };
  if (txt === "Float32Array") return { kind: PARAM_KIND.BUF_VIEW, elemType: "f32", elemShift: 2 };
  if (txt === "Float64Array") return { kind: PARAM_KIND.BUF_VIEW, elemType: "f64", elemShift: 3 };
  if (txt === "Int32Array" || txt === "Uint32Array") return { kind: PARAM_KIND.BUF_VIEW, elemType: "i32", elemShift: 2 };
  if (txt === "Uint8Array") return { kind: PARAM_KIND.BUF_VIEW, elemType: "u8", elemShift: 0 };

  if (schema) {
    // Enum parameter -> I32
    if (schema.enumMap.has(txt)) {
      return { kind: PARAM_KIND.I32, elemType: null, elemShift: 0 };
    }
    // StructArrayView<typeof MyStruct> or type alias
    if (schema.structTypeAliases.has(txt)) {
      return { kind: PARAM_KIND.BUF_VIEW, structDef: schema.structTypeAliases.get(txt) };
    }
    const structMatch = txt.match(/^StructArrayView<\s*typeof\s+([A-Za-z0-9_$]+)\s*>$/);
    if (structMatch && schema.structMap.has(structMatch[1])) {
      return { kind: PARAM_KIND.BUF_VIEW, structDef: schema.structMap.get(structMatch[1]) };
    }
    // Cross-instance strong-typed object `target: Monster`
    if (schema.classHierarchy.has(txt)) {
      return { kind: PARAM_KIND.OBJ_ID, className: txt };
    }
    // Real Godot SDK class `node: Node3D`, `item: CanvasItem`, `n2: Node2D`, etc.
    if (schema.godotModel && schema.godotModel.hasGodotClass(txt)) {
      if (resolveSdkSymbolProvenance(fileBindings, txt, txt) !== "invalid") {
        return { kind: PARAM_KIND.OBJ_ID, godotClassName: txt };
      }
      return null;
    }
    // Strong-typed object array `enemies: Monster[]` or `nodes: Node3D[]` / `readonly Node3D[]` / `ReadonlyArray<Node3D>`
    const arrMatch =
      txt.match(/^(?:readonly\s+)?([A-Za-z0-9_$]+)\[\]$/) ||
      txt.match(/^(?:Array|ReadonlyArray)<\s*([A-Za-z0-9_$]+)\s*>$/);
    if (arrMatch && schema.classHierarchy.has(arrMatch[1])) {
      return { kind: PARAM_KIND.OBJ_ARRAY, elemClassName: arrMatch[1] };
    }
    if (arrMatch && schema.godotModel && schema.godotModel.hasGodotClass(arrMatch[1])) {
      if (resolveSdkSymbolProvenance(fileBindings, arrMatch[1], arrMatch[1]) !== "invalid") {
        return { kind: PARAM_KIND.OBJ_ARRAY, godotElemClassName: arrMatch[1] };
      }
      return null;
    }
  }
  return null;
}

function classifyReturnTypeNode(ts, sf, fnDecl, schema) {
  if (!fnDecl.type) return RET_KIND.VOID;
  const txt = fnDecl.type.getText(sf).trim();
  if (txt === "void") return RET_KIND.VOID;
  if (txt === "boolean" || txt === "bool") return RET_KIND.BOOL;
  if (txt === "int" || (schema && schema.enumMap.has(txt))) return RET_KIND.I32;
  if (txt === "number" || txt === "float") return RET_KIND.F64;
  return null;
}

function isStraightLineInlineable(ts, fnOrMethodDecl) {
  if (!fnOrMethodDecl || !fnOrMethodDecl.body) return false;
  const stmts = fnOrMethodDecl.body.statements;
  return (
    stmts.length >= 1 &&
    stmts.length <= 12 &&
    ts.isReturnStatement(stmts[stmts.length - 1]) &&
    Boolean(stmts[stmts.length - 1].expression) &&
    stmts.slice(0, -1).every((s) => ts.isVariableStatement(s) || ts.isExpressionStatement(s))
  );
}

class FunctionBuilder {
  constructor(
    ts,
    sf,
    funcId,
    atomPool,
    siblingFuncMap,
    allowThisFields,
    schema,
    fileConstMap,
    currentClassName = null,
    classMethodSlotMap = null,
    godotMemberPool = null,
    currentMethodName = null,
    classMethodMetaMap = null,
    isCompilingHelperOnly = false,
    fileBindings = null,
  ) {
    this.ts = ts;
    this.sf = sf;
    this.funcId = funcId;
    this.atomPool = atomPool;
    this.godotMemberPool = godotMemberPool || { list: [], map: new Map() };
    this.siblingFuncMap = siblingFuncMap;
    this.allowThisFields = allowThisFields;
    this.schema = schema;
    this.fileConstMap = fileConstMap;
    this.currentClassName = currentClassName;
    this.classMethodSlotMap = classMethodSlotMap;
    this.currentMethodName = currentMethodName;
    this.classMethodMetaMap = classMethodMetaMap;
    this.isCompilingHelperOnly = isCompilingHelperOnly;
    this.fileBindings = fileBindings;

    this.nextF64 = 0;
    this.nextI32 = 0;
    this.nextBuf = 0;
    this.constF64 = [];
    this.constF64Map = new Map();
    this.constStrings = [];
    this.insts = []; // { op, r0, r1, r2, imm, loc }
    this.scopes = [new Map()];
    this.promotedThisFields = new Map();
    this.loopStack = [];
    this.forLoopIndexBounds = new Map();
    this.objArrayBounds = new Map();
    this.currentFuncBody = null;
    this.paramNames = [];
    this.paramVarRefs = [];
    this.hasUnprovenObjArrayAccess = false;
    this.unguardedVec2MixedOps = [];
    this.paramCount = 0;
    this.paramKinds = new Uint8Array(16);
    this.paramRegs = new Uint8Array(16);
    this.returnKind = RET_KIND.F64;
    this.sawUnsignedReturn = false;
    this.currentAstNode = null;
    this.usedSimd = false;
    this.usedSuperinst = false;
    this.usedGodotMethods = new Map();
    this.usedGodotProps = new Map();
    this.usedSameClassHelpers = new Set();
    this.sawPotentiallyReentrantCall = false;
    this.usesSelfOwner = false;
    this.usedSdkVector2 = false;
    this.usedAmbientVector2 = false;
  }

  fail(message, node, suggestion = "", emitFallbackDiagnostic = false) {
    throw new Tier2UnsupportedError(message, node || this.currentAstNode, suggestion, emitFallbackDiagnostic);
  }

  allocF64() {
    if (this.nextF64 >= 124) this.fail("f64 寄存器数量超过单函数上限 (124)", this.currentAstNode, "请将该超大函数拆分为子函数");
    return this.nextF64++;
  }

  allocI32() {
    if (this.nextI32 >= 124) this.fail("i32 寄存器数量超过单函数上限 (124)", this.currentAstNode, "请将该超大函数拆分为子函数");
    return this.nextI32++;
  }

  allocBuf() {
    if (this.nextBuf >= 16) this.fail("缓冲区视图参数数量超过上限 (16)", this.currentAstNode);
    return this.nextBuf++;
  }

  internConstF64(val) {
    const key = Object.is(val, -0) ? "-0" : String(val);
    if (this.constF64Map.has(key)) return this.constF64Map.get(key);
    const idx = this.constF64.length;
    this.constF64.push(val);
    this.constF64Map.set(key, idx);
    return idx;
  }

  internConstString(str) {
    const idx = this.constStrings.length;
    this.constStrings.push(Buffer.from(str, "utf8"));
    return idx;
  }

  internAtom(name) {
    if (!this.atomPool.map.has(name)) {
      const idx = this.atomPool.list.length;
      this.atomPool.list.push(name);
      this.atomPool.map.set(name, idx);
    }
    return this.atomPool.map.get(name);
  }

  internGodotMember(classId, memberId) {
    const cid = classId >>> 0;
    const mid = memberId >>> 0;
    const key = `${cid}:${mid}`;
    if (!this.godotMemberPool.map.has(key)) {
      const idx = this.godotMemberPool.list.length;
      this.godotMemberPool.list.push({ classId: cid, memberId: mid });
      this.godotMemberPool.map.set(key, idx);
    }
    return this.godotMemberPool.map.get(key);
  }

  resolveThisOwnerGodotObj(node) {
    if (!this.allowThisFields || !this.schema || !this.schema.godotModel || !this.currentClassName) {
      return null;
    }
    const cinfo = this.schema.classHierarchy.get(this.currentClassName);
    const ownerCls = cinfo && cinfo.ownerGodotClassName && this.schema.godotModel.hasGodotClass(cinfo.ownerGodotClassName)
      ? cinfo.ownerGodotClassName
      : "Node3D";
    const reg = this.allocI32();
    this.usesSelfOwner = true;
    this.emit(OP.GD_SELF_HANDLE, reg, 0, 0, 0);
    return { type: "gd_obj", reg, godotClassName: ownerCls };
  }

  compileGodotPropertyRead(objVal, propName, astNode) {
    const gm = this.schema && this.schema.godotModel;
    if (!gm) this.fail(`缺少 Godot 对象模型元数据，无法读取属性 "${propName}"`, astNode);
    const prop = gm.resolveGodotProperty(objVal.godotClassName, propName);
    if (!prop) {
      this.fail(`Godot 类 "${objVal.godotClassName}" 不存在静态属性 "${propName}"`, astNode);
    }
    const pkey = `${prop.declaringClassName}.${propName}`;
    const prevProp = this.usedGodotProps.get(pkey);
    this.usedGodotProps.set(pkey, [prop.declaringClassName, propName, prevProp ? Math.max(prevProp[2], 1) : 1]);
    const midx = this.internGodotMember(prop.declaringClassId, prop.propertyId);
    if (prop.tag === "vector3") {
      const rx = this.allocF64();
      const ry = this.allocF64();
      const rz = this.allocF64();
      this.emit(OP.GD_PROP_GET_VEC3, rx, ry, rz, (objVal.reg & 0x7f) | (midx << 8));
      return { type: "gd_vec3", rx, ry, rz };
    }
    if (prop.tag === "vector2") {
      const rx = this.allocF64();
      const ry = this.allocF64();
      this.emit(OP.GD_PROP_GET_VEC2, rx, ry, objVal.reg, midx);
      return { type: "gd_vec2", rx, ry };
    }
    if (prop.tag === "color") {
      const r0 = this.allocF64();
      const r1 = this.allocF64();
      const r2 = this.allocF64();
      const r3 = this.allocF64();
      this.emit(OP.GD_PROP_GET_COLOR, r0, objVal.reg, 0, midx);
      return { type: "gd_color", rr: r0, rg: r1, rb: r2, ra: r3 };
    }
    if (prop.tag === "bool") {
      const dst = this.allocI32();
      this.emit(OP.GD_PROP_GET_BOOL, dst, objVal.reg, 0, midx);
      return { type: "bool", reg: dst };
    }
    if (prop.tag === "float" || prop.tag === "int") {
      const dst = this.allocF64();
      this.emit(OP.GD_PROP_GET_F64_EX, dst, objVal.reg, 0, midx);
      return { type: "f64", reg: dst };
    }
    this.fail(`TVM 通用属性读取暂不支持类型 "${prop.tag}" (${objVal.godotClassName}.${propName})`, astNode);
  }

  compileGodotPropertyWrite(objVal, propName, opKind, rhsExpr, astNode) {
    const gm = this.schema && this.schema.godotModel;
    if (!gm) this.fail(`缺少 Godot 对象模型元数据，无法写入属性 "${propName}"`, astNode);
    const prop = gm.resolveGodotProperty(objVal.godotClassName, propName);
    if (!prop || !prop.writable) {
      this.fail(`Godot 类 "${objVal.godotClassName}" 不存在可写属性 "${propName}"`, astNode);
    }
    const pkey = `${prop.declaringClassName}.${propName}`;
    this.usedGodotProps.set(pkey, [prop.declaringClassName, propName, 2]);
    this.unguardedVec2MixedOps.push({
      node: astNode,
      desc: `Godot 属性写入 "${prop.declaringClassName}.${propName}"`,
    });
    const midx = this.internGodotMember(prop.declaringClassId, prop.propertyId);
    const ts = this.ts;
    if (prop.tag === "vector3") {
      if (opKind !== ts.SyntaxKind.EqualsToken) this.fail(`Vector3 属性 "${propName}" 仅支持直接赋值 "="`, astNode);
      const rhs = this.compileExpr(rhsExpr);
      if (rhs.type !== "gd_vec3") this.fail(`向 Vector3 属性 "${propName}" 写入的值必须是 Vector3`, astNode);
      this.emit(OP.GD_PROP_SET_VEC3, rhs.rx, rhs.ry, rhs.rz, (objVal.reg & 0x7f) | (midx << 8));
      return rhs;
    }
    if (prop.tag === "vector2") {
      if (opKind !== ts.SyntaxKind.EqualsToken) this.fail(`Vector2 属性 "${propName}" 仅支持直接赋值 "="`, astNode);
      const rhs = this.compileExpr(rhsExpr);
      if (rhs.type !== "gd_vec2") this.fail(`向 Vector2 属性 "${propName}" 写入的值必须是 Vector2`, astNode);
      this.emit(OP.GD_PROP_SET_VEC2, objVal.reg, rhs.rx, rhs.ry, midx);
      return rhs;
    }
    if (prop.tag === "color") {
      if (opKind !== ts.SyntaxKind.EqualsToken) this.fail(`Color 属性 "${propName}" 仅支持直接赋值 "="`, astNode);
      const rhs = this.compileExpr(rhsExpr);
      if (rhs.type !== "gd_color") this.fail(`向 Color 属性 "${propName}" 写入的值必须是 Color`, astNode);
      const c0 = this.allocF64();
      const c1 = this.allocF64();
      const c2 = this.allocF64();
      const c3 = this.allocF64();
      this.emit(OP.MOV_F64, c0, rhs.rr, 0, 0);
      this.emit(OP.MOV_F64, c1, rhs.rg, 0, 0);
      this.emit(OP.MOV_F64, c2, rhs.rb, 0, 0);
      this.emit(OP.MOV_F64, c3, rhs.ra, 0, 0);
      this.emit(OP.GD_PROP_SET_COLOR, objVal.reg, c0, 0, midx);
      return rhs;
    }
    if (prop.tag === "bool") {
      if (opKind !== ts.SyntaxKind.EqualsToken) this.fail(`bool 属性 "${propName}" 仅支持直接赋值 "="`, astNode);
      const bv = this.asI32(this.compileExpr(rhsExpr));
      this.emit(OP.GD_PROP_SET_BOOL, objVal.reg, bv, 0, midx);
      return { type: "bool", reg: bv };
    }
    if (prop.tag === "float" || prop.tag === "int") {
      let finalR;
      if (opKind === ts.SyntaxKind.EqualsToken) {
        finalR = this.asF64(this.compileExpr(rhsExpr));
      } else {
        const curR = this.allocF64();
        this.emit(OP.GD_PROP_GET_F64_EX, curR, objVal.reg, 0, midx);
        const rhsR = this.asF64(this.compileExpr(rhsExpr));
        finalR = this.allocF64();
        if (opKind === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.F64_ADD, finalR, curR, rhsR, 0);
        else if (opKind === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.F64_SUB, finalR, curR, rhsR, 0);
        else if (opKind === ts.SyntaxKind.AsteriskEqualsToken) this.emit(OP.F64_MUL, finalR, curR, rhsR, 0);
        else this.fail(`不支持的 Godot 数值属性复合赋值`, astNode);
      }
      this.emit(OP.GD_PROP_SET_F64_EX, objVal.reg, finalR, prop.tag === "int" ? 1 : 0, midx);
      return { type: "f64", reg: finalR };
    }
    this.fail(`TVM 通用属性写入暂不支持类型 "${prop.tag}" (${objVal.godotClassName}.${propName})`, astNode);
  }

  compileGodotMethodCall(objVal, methodName, argExprs, astNode) {
    const gm = this.schema && this.schema.godotModel;
    if (!gm) this.fail(`缺少 Godot 对象模型元数据，无法调用方法 "${methodName}"`, astNode);
    const m = gm.resolveGodotMethod(objVal.godotClassName, methodName);
    if (!m || m.isStatic || m.isVararg) {
      this.fail(`Godot 类 "${objVal.godotClassName}" 不存在可静态分派的实例方法 "${methodName}"`, astNode);
    }
    const argc = argExprs.length;
    if (argc < m.requiredArgumentCount || argc > m.fixedArgumentCount) {
      this.fail(`Godot 方法 ${objVal.godotClassName}.${methodName} 参数个数不匹配 (${argc})`, astNode);
    }
    const midx = this.internGodotMember(m.declaringClassId, m.methodId);
    const rtag = m.returnTag || "void";
    if (argc === 0) {
      if (rtag === "void") {
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_0_EX, 0, objVal.reg, 0, midx);
        return { type: "void", reg: 0 };
      }
      if (rtag === "float") {
        const dst = this.allocF64();
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_0_EX, dst, objVal.reg, 1, midx);
        return { type: "f64", reg: dst };
      }
      if (rtag === "int" || rtag === "bool") {
        const dst = this.allocI32();
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_0_EX, dst, objVal.reg, 2, midx);
        return { type: rtag === "bool" ? "bool" : "i32", reg: dst };
      }
      this.fail(`TVM 通用 0 参方法暂不支持返回类型 "${rtag}" (${objVal.godotClassName}.${methodName})`, astNode);
    }
    if (argc === 1) {
      const a0 = m.arguments[0];
      const atag = a0 ? String(a0.tag || "") : "";
      if (atag === "float" || atag === "int" || atag === "bool") {
        let flags = 0;
        let argReg = 0;
        if (atag === "int") {
          flags |= 1;
          argReg = this.asI32(this.compileExpr(argExprs[0]));
        } else if (atag === "bool") {
          flags |= 2;
          argReg = this.asI32(this.compileExpr(argExprs[0]));
        } else {
          argReg = this.asF64(this.compileExpr(argExprs[0]));
        }
        let dst = 0;
        let retType = "void";
        if (rtag === "float") {
          flags |= 8;
          dst = this.allocF64();
          retType = "f64";
        } else if (rtag === "int" || rtag === "bool") {
          flags |= 4;
          dst = this.allocI32();
          retType = rtag === "bool" ? "bool" : "i32";
        } else if (rtag !== "void") {
          this.fail(`TVM 通用 1 标量参方法暂不支持返回类型 "${rtag}" (${objVal.godotClassName}.${methodName})`, astNode);
        }
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_1_F64_EX, dst, objVal.reg, argReg, (midx & 0xffffff) | (flags << 24));
        return { type: retType, reg: dst };
      }
      if (atag === "vector3" && rtag === "void") {
        const v = this.compileExpr(argExprs[0]);
        if (v.type !== "gd_vec3") this.fail(`方法 ${objVal.godotClassName}.${methodName} 需要 Vector3 参数`, astNode);
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_1_VEC3_EX, v.rx, v.ry, v.rz, (objVal.reg & 0x7f) | (midx << 8));
        return { type: "void", reg: 0 };
      }
      if (
        atag === "vector2" &&
        rtag === "void" &&
        !m.isStatic &&
        !m.isVararg &&
        m.requiredArgumentCount === 1 &&
        m.fixedArgumentCount === 1
      ) {
        const v = this.compileExpr(argExprs[0]);
        if (v.type !== "gd_vec2") this.fail(`方法 ${objVal.godotClassName}.${methodName} 需要 Vector2 参数`, astNode);
        this.usedGodotMethods.set(`${m.declaringClassName}.${methodName}`, [m.declaringClassName, methodName]);
        this.sawPotentiallyReentrantCall = true;
        this.emit(OP.GD_CALL_1_VEC2_EX, objVal.reg, v.rx, v.ry, midx);
        return { type: "void", reg: 0 };
      }
      if ((atag === "object" || atag.startsWith("class:")) && rtag === "void") {
        const a = this.compileExpr(argExprs[0]);
        if (a.type !== "gd_obj") this.fail(`方法 ${objVal.godotClassName}.${methodName} 需要 Godot 对象参数`, astNode);
        this.sawPotentiallyReentrantCall = true;
        this.unguardedVec2MixedOps.push({ node: astNode, desc: `未受保护的 Godot 方法 "${m.declaringClassName}.${methodName}()"` });
        this.emit(OP.GD_CALL_1_OBJ_EX, objVal.reg, a.reg, 0, midx);
        return { type: "void", reg: 0 };
      }
    }
    this.fail(`TVM 通用调用暂不支持方法签名 ${objVal.godotClassName}.${methodName}(${argc} args)`, astNode);
  }

  emit(op, r0 = 0, r1 = 0, r2 = 0, imm = 0) {
    if (op >= OP.VEC3_SET && op <= OP.SIMD_STEP_3D_STRIDE6) this.usedSimd = true;
    if (
      op === OP.F64_FMA ||
      op === OP.F64_FMS ||
      op === OP.F64_CLAMP ||
      op === OP.I32_ROTL ||
      op === OP.I32_IMUL_ROTL ||
      op === OP.FOR_INC_LT_I32 ||
      op === OP.THIS_FMA_F64 ||
      op === OP.THIS_FMS_F64 ||
      op === OP.OBJ_FMA_F64 ||
      op === OP.OBJ_FMS_F64
    ) {
      this.usedSuperinst = true;
    }
    const pc = this.insts.length;
    const loc = this.currentAstNode ? getNodeLoc(this.sf, this.currentAstNode) : null;
    this.insts.push({ op, r0, r1, r2, imm, loc });
    return pc;
  }

  patchImm(pc, imm) {
    this.insts[pc].imm = imm;
  }

  pushScope() {
    this.scopes.push(new Map());
  }

  popScope() {
    this.scopes.pop();
  }

  declareVar(name, info) {
    this.scopes[this.scopes.length - 1].set(name, info);
  }

  lookupVar(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    }
    return null;
  }

  resolveInheritedMethodDecl(methodName) {
    if (!this.schema || !this.currentClassName) return null;
    let cur = this.currentClassName;
    const visited = new Set();
    while (cur && !visited.has(cur) && this.schema.classHierarchy.has(cur)) {
      visited.add(cur);
      const cinfo = this.schema.classHierarchy.get(cur);
      if (cinfo.methods.has(methodName)) {
        return { ownerClass: cur, decl: cinfo.methods.get(methodName) };
      }
      cur = cinfo.baseClassName;
    }
    return null;
  }

  ensureThisFieldPromoted(propName, fusedOnly = false) {
    if (!this.allowThisFields) {
      this.fail(`非类方法不支持访问 this.${propName}`, this.currentAstNode);
    }
    if (!this.promotedThisFields.has(propName)) {
      const atomSlot = this.internAtom(propName);
      const reg = this.allocF64();
      this.promotedThisFields.set(propName, { atomSlot, reg, dirty: false, needsPrologLoad: !fusedOnly });
    } else if (!fusedOnly) {
      const existing = this.promotedThisFields.get(propName);
      if (!existing.writtenByFused) {
        existing.needsPrologLoad = true;
      }
    }
    return this.promotedThisFields.get(propName);
  }

  emitConstNumber(n) {
    if (Number.isInteger(n) && n >= -2147483648 && n <= 2147483647 && !Object.is(n, -0)) {
      const r = this.allocI32();
      this.emit(OP.CONST_I32, r, 0, 0, n | 0);
      return { type: "i32", reg: r };
    }
    const r = this.allocF64();
    this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(n));
    return { type: "f64", reg: r };
  }

  compileInt32Expr(rawExpr) {
    const ts = this.ts;
    const expr = unwrapParens(ts, rawExpr);
    if (ts.isNumericLiteral(expr)) {
      const r = this.allocI32();
      this.emit(OP.CONST_I32, r, 0, 0, Number(expr.text) | 0);
      return r;
    }
    const rot = this.tryCompileBitwiseRotate(expr);
    if (rot) return rot.reg;

    if (ts.isBinaryExpression(expr)) {
      const ok = expr.operatorToken.kind;
      if (ok === ts.SyntaxKind.PlusToken) {
        const rhsU = unwrapParens(ts, expr.right);
        const a = this.compileInt32Expr(expr.left);
        const dst = this.allocI32();
        if (ts.isNumericLiteral(rhsU)) {
          this.emit(OP.I32_ADD_IMM, dst, a, 0, Number(rhsU.text) | 0);
        } else {
          const b = this.compileInt32Expr(rhsU);
          this.emit(OP.I32_ADD, dst, a, b, 0);
        }
        return dst;
      }
      if (ok === ts.SyntaxKind.MinusToken) {
        const rhsU = unwrapParens(ts, expr.right);
        const a = this.compileInt32Expr(expr.left);
        const dst = this.allocI32();
        if (ts.isNumericLiteral(rhsU)) {
          this.emit(OP.I32_ADD_IMM, dst, a, 0, -(Number(rhsU.text) | 0));
        } else {
          const b = this.compileInt32Expr(rhsU);
          this.emit(OP.I32_SUB, dst, a, b, 0);
        }
        return dst;
      }
      if (ok === ts.SyntaxKind.CaretToken || ok === ts.SyntaxKind.AmpersandToken || ok === ts.SyntaxKind.BarToken) {
        if (ok === ts.SyntaxKind.BarToken) {
          const rLit = unwrapParens(ts, expr.right);
          if (ts.isNumericLiteral(rLit) && Number(rLit.text) === 0) {
            return this.compileInt32Expr(expr.left);
          }
        }
        const a = this.compileInt32Expr(expr.left);
        const b = this.compileInt32Expr(expr.right);
        const dst = this.allocI32();
        const bop = ok === ts.SyntaxKind.CaretToken ? OP.I32_XOR : (ok === ts.SyntaxKind.AmpersandToken ? OP.I32_AND : OP.I32_OR);
        this.emit(bop, dst, a, b, 0);
        return dst;
      }
      if (ok === ts.SyntaxKind.LessThanLessThanToken || ok === ts.SyntaxKind.GreaterThanGreaterThanToken || ok === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
        const a = this.compileInt32Expr(expr.left);
        const b = this.compileInt32Expr(expr.right);
        const dst = this.allocI32();
        const sop = ok === ts.SyntaxKind.LessThanLessThanToken ? OP.I32_SHL : (ok === ts.SyntaxKind.GreaterThanGreaterThanToken ? OP.I32_SHR : OP.I32_USHR);
        this.emit(sop, dst, a, b, 0);
        return dst;
      }
    }
    return this.asI32(this.compileExpr(expr));
  }

  flushDirtyThisFields() {
    for (const [, info] of this.promotedThisFields) {
      if (info.dirty) {
        this.emit(OP.THIS_SET_F64, info.reg, 0, 0, info.atomSlot);
      }
    }
  }

  reloadPromotedThisFields() {
    for (const [, info] of this.promotedThisFields) {
      this.emit(OP.THIS_GET_F64, info.reg, 0, 0, info.atomSlot);
      info.dirty = false;
    }
  }

  asF64(val) {
    if (val.type === "f64") return val.reg;
    const dst = this.allocF64();
    if (val.type === "u32") {
      this.emit(OP.U32_TO_F64, dst, val.reg, 0, 0);
    } else if (val.type === "i32" || val.type === "bool") {
      this.emit(OP.I32_TO_F64, dst, val.reg, 0, 0);
    } else {
      this.fail(`无法将类型 ${val.type} 转换为数值标量 f64`, this.currentAstNode);
    }
    return dst;
  }

  asI32(val) {
    if (val.type === "i32" || val.type === "u32" || val.type === "bool") return val.reg;
    if (val.type === "f64") {
      const dst = this.allocI32();
      this.emit(OP.F64_TO_I32, dst, val.reg, 0, 0);
      return dst;
    }
    this.fail(`无法将类型 ${val.type} 转换为 32 位整数 i32`, this.currentAstNode);
  }

  compileNumericLiteral(expr) {
    const rawText = expr.getText(this.sf);
    const n = Number(expr.text);
    if (rawText.startsWith("0x") || rawText.startsWith("0X")) {
      const u = Number(rawText) >>> 0;
      if (u <= 0xffffffff) {
        const r = this.allocI32();
        this.emit(OP.CONST_I32, r, 0, 0, u | 0);
        return { type: "u32", reg: r, fromBitwise: true };
      }
    }
    if (
      Number.isInteger(n) &&
      n >= -2147483648 &&
      n <= 2147483647 &&
      !rawText.includes(".") &&
      !rawText.includes("e") &&
      !rawText.includes("E")
    ) {
      const r = this.allocI32();
      this.emit(OP.CONST_I32, r, 0, 0, n | 0);
      return { type: "i32", reg: r, isPlainIntLit: true };
    }
    const r = this.allocF64();
    const k = this.internConstF64(n);
    this.emit(OP.CONST_F64, r, 0, 0, k);
    return { type: "f64", reg: r };
  }

  tryCompileBitwiseRotate(expr) {
    const ts = this.ts;
    if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.BarToken) return null;
    const lhs = unwrapParens(ts, expr.left);
    const rhs = unwrapParens(ts, expr.right);
    if (!ts.isBinaryExpression(lhs) || !ts.isBinaryExpression(rhs)) return null;
    if (lhs.operatorToken.kind !== ts.SyntaxKind.LessThanLessThanToken) return null;
    if (rhs.operatorToken.kind !== ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) return null;
    const x1 = unwrapParens(ts, lhs.left);
    const x2 = unwrapParens(ts, rhs.left);
    const s1 = unwrapParens(ts, lhs.right);
    const s2 = unwrapParens(ts, rhs.right);
    if (!ts.isIdentifier(x1) || !ts.isIdentifier(x2) || x1.text !== x2.text) return null;
    if (!ts.isNumericLiteral(s1) || !ts.isNumericLiteral(s2)) return null;
    const sh1 = Number(s1.text);
    const sh2 = Number(s2.text);
    if (!Number.isInteger(sh1) || sh1 <= 0 || sh1 >= 32 || sh1 + sh2 !== 32) return null;

    const v = this.compileExpr(x1);
    const rSrc = this.asI32(v);
    const rDst = this.allocI32();
    this.emit(OP.I32_ROTL, rDst, rSrc, 0, sh1);
    return { type: "i32", reg: rDst };
  }

  tryCompileClamp(expr) {
    const ts = this.ts;
    if (!ts.isCallExpression(expr) || expr.arguments.length !== 2) return null;
    const callee = expr.expression;
    if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) || callee.expression.text !== "Math") {
      return null;
    }
    if (callee.name.text !== "max") return null;
    const a0 = unwrapParens(ts, expr.arguments[0]);
    const a1 = unwrapParens(ts, expr.arguments[1]);
    if (ts.isCallExpression(a1) && a1.arguments.length === 2 && ts.isPropertyAccessExpression(a1.expression) &&
        ts.isIdentifier(a1.expression.expression) && a1.expression.expression.text === "Math" &&
        a1.expression.name.text === "min") {
      const loR = this.asF64(this.compileExpr(a0));
      const hiR = this.asF64(this.compileExpr(a1.arguments[0]));
      const xR = this.asF64(this.compileExpr(a1.arguments[1]));
      const dst = this.allocF64();
      this.emit(OP.F64_CLAMP, dst, xR, loR, hiR);
      return { type: "f64", reg: dst };
    }
    return null;
  }

  inlineStraightLineCall(decl, compiledArgs) {
    const stmts = decl.body.statements;
    const argc = compiledArgs.length;
    this.pushScope();
    for (let i = 0; i < argc; i++) {
      const pName = decl.parameters[i].name.text;
      const argVal = compiledArgs[i];
      if (argVal.type === "struct_cursor" || argVal.type === "struct_view" || argVal.type === "obj_ref" || argVal.type === "buf") {
        this.declareVar(pName, argVal);
      } else if (argVal.type === "i32" || argVal.type === "u32" || argVal.type === "bool") {
        const r = this.allocI32();
        this.emit(OP.MOV_I32, r, this.asI32(argVal), 0, 0);
        this.declareVar(pName, { type: argVal.type, reg: r });
      } else {
        const r = this.allocF64();
        this.emit(OP.MOV_F64, r, this.asF64(argVal), 0, 0);
        this.declareVar(pName, { type: "f64", reg: r });
      }
    }
    for (let s = 0; s < stmts.length - 1; s++) {
      this.compileStmt(stmts[s]);
    }
    const retExpr = stmts[stmts.length - 1].expression;
    const inlinedRes = this.compileExpr(retExpr);
    this.popScope();
    return inlinedRes;
  }

  compileExpr(rawExpr) {
    const ts = this.ts;
    const prevNode = this.currentAstNode;
    const expr = unwrapParens(ts, rawExpr);
    this.currentAstNode = expr;
    try {
      return this.compileExprInner(expr);
    } finally {
      this.currentAstNode = prevNode;
    }
  }

  compileExprInner(expr) {
    const ts = this.ts;

    if (ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr)) {
      return this.compileExpr(expr.expression);
    }

    if (ts.isNumericLiteral(expr)) {
      return this.compileNumericLiteral(expr);
    }
    if (expr.kind === ts.SyntaxKind.TrueKeyword) {
      const r = this.allocI32();
      this.emit(OP.CONST_I32, r, 0, 0, 1);
      return { type: "bool", reg: r };
    }
    if (expr.kind === ts.SyntaxKind.FalseKeyword) {
      const r = this.allocI32();
      this.emit(OP.CONST_I32, r, 0, 0, 0);
      return { type: "bool", reg: r };
    }
    if (ts.isIdentifier(expr)) {
      if (expr.text === "NaN") {
        const r = this.allocF64();
        this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(NaN));
        return { type: "f64", reg: r };
      }
      if (expr.text === "Infinity") {
        const r = this.allocF64();
        this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(Infinity));
        return { type: "f64", reg: r };
      }
      const v = this.lookupVar(expr.text);
      if (v) return v;
      if (this.fileConstMap && this.fileConstMap.has(expr.text)) {
        return this.emitConstNumber(this.fileConstMap.get(expr.text));
      }
      this.fail(
        `引用了无法静态折叠的外部动态变量或闭包符号 "${expr.text}"`,
        expr,
        `请通过函数参数传入标量/TypedArray/StructView，或将其声明为编译期常量 const`,
      );
    }

    // `new Vector3(...)` / `new Vector2(...)` / `new Color(...)` zero-allocation register values
    if (ts.isNewExpression(expr) && ts.isIdentifier(expr.expression)) {
      const cname = expr.expression.text;
      const args = expr.arguments || [];
      if (cname === "Vector3" && (args.length === 0 || args.length === 3)) {
        if (this.lookupVar("Vector3") || resolveSdkSymbolProvenance(this.fileBindings, "Vector3", "Vector3") === "invalid") {
          this.fail(`Vector3 被本地声明或非 SDK 模块遮蔽，无法静态标量化`, expr);
        }
        this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的构造器 "new Vector3()"` });
        const rx = args.length === 3 ? this.asF64(this.compileExpr(args[0])) : this.asF64(this.emitConstNumber(0.0));
        const ry = args.length === 3 ? this.asF64(this.compileExpr(args[1])) : this.asF64(this.emitConstNumber(0.0));
        const rz = args.length === 3 ? this.asF64(this.compileExpr(args[2])) : this.asF64(this.emitConstNumber(0.0));
        return { type: "gd_vec3", rx, ry, rz };
      }
      if (cname === "Vector2" && (args.length === 0 || args.length === 2)) {
        if (this.lookupVar("Vector2")) {
          this.fail(`Vector2 被局部变量或参数遮蔽，无法静态标量化`, expr);
        }
        const prov = resolveSdkSymbolProvenance(this.fileBindings, "Vector2", "Vector2");
        if (prov === "invalid") {
          this.fail(`Vector2 来自本地声明或非 SDK 模块，无法静态标量化`, expr);
        }
        if (prov === "sdk") this.usedSdkVector2 = true;
        else this.usedAmbientVector2 = true;
        const rx = args.length === 2 ? this.asF64(this.compileExpr(args[0])) : this.asF64(this.emitConstNumber(0.0));
        const ry = args.length === 2 ? this.asF64(this.compileExpr(args[1])) : this.asF64(this.emitConstNumber(0.0));
        return { type: "gd_vec2", rx, ry };
      }
      if (cname === "Color" && (args.length === 0 || args.length === 3 || args.length === 4)) {
        if (this.lookupVar("Color") || resolveSdkSymbolProvenance(this.fileBindings, "Color", "Color") === "invalid") {
          this.fail(`Color 被本地声明或非 SDK 模块遮蔽，无法静态标量化`, expr);
        }
        this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的构造器 "new Color()"` });
        const rr = args.length >= 3 ? this.asF64(this.compileExpr(args[0])) : this.asF64(this.emitConstNumber(0.0));
        const rg = args.length >= 3 ? this.asF64(this.compileExpr(args[1])) : this.asF64(this.emitConstNumber(0.0));
        const rb = args.length >= 3 ? this.asF64(this.compileExpr(args[2])) : this.asF64(this.emitConstNumber(0.0));
        const ra = args.length === 4 ? this.asF64(this.compileExpr(args[3])) : this.asF64(this.emitConstNumber(1.0));
        return { type: "gd_color", rr, rg, rb, ra };
      }
    }

    // `this.owner` (real Godot SDK owner node in @gdclass) or `this.<field>` promoted register access
    if (ts.isPropertyAccessExpression(expr) && expr.expression.kind === ts.SyntaxKind.ThisKeyword) {
      if (expr.name.text === "owner") {
        const ownerObj = this.resolveThisOwnerGodotObj(expr);
        if (ownerObj) return ownerObj;
      }
      const fInfo = this.ensureThisFieldPromoted(expr.name.text);
      return { type: "f64", reg: fInfo.reg, thisField: fInfo };
    }

    // Property access on non-identifier base (e.g., `this.owner.position`, `n.position.x`, `nodes[i].position`)
    if (ts.isPropertyAccessExpression(expr) && !ts.isIdentifier(expr.expression)) {
      const propName = expr.name.text;
      const baseVal = this.compileExpr(expr.expression);
      if (baseVal && baseVal.type === "gd_obj") {
        return this.compileGodotPropertyRead(baseVal, propName, expr);
      }
      if (baseVal && baseVal.type === "gd_vec3") {
        if (propName === "x") return { type: "f64", reg: baseVal.rx };
        if (propName === "y") return { type: "f64", reg: baseVal.ry };
        if (propName === "z") return { type: "f64", reg: baseVal.rz };
      }
      if (baseVal && baseVal.type === "gd_vec2") {
        if (propName === "x") return { type: "f64", reg: baseVal.rx };
        if (propName === "y") return { type: "f64", reg: baseVal.ry };
      }
      if (baseVal && baseVal.type === "gd_color") {
        if (propName === "r") return { type: "f64", reg: baseVal.rr };
        if (propName === "g") return { type: "f64", reg: baseVal.rg };
        if (propName === "b") return { type: "f64", reg: baseVal.rb };
        if (propName === "a") return { type: "f64", reg: baseVal.ra };
      }
    }

    // Property access: `Math.PI`, `Enum.Member`, `buf.length`, `structView.length`, `cursor.<field>`, `otherObj.<field>`
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      const baseName = expr.expression.text;
      const propName = expr.name.text;

      if (baseName === "Math") {
        const mathConsts = {
          PI: Math.PI,
          E: Math.E,
          SQRT2: Math.SQRT2,
          SQRT1_2: Math.SQRT1_2,
          LN2: Math.LN2,
          LN10: Math.LN10,
        };
        if (Object.prototype.hasOwnProperty.call(mathConsts, propName)) {
          const r = this.allocF64();
          this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(mathConsts[propName]));
          return { type: "f64", reg: r };
        }
      }

      // Enum constant folding `UnitState.Attack`
      if (this.schema && this.schema.enumMap.has(baseName)) {
        const em = this.schema.enumMap.get(baseName);
        if (em.has(propName)) {
          return this.emitConstNumber(em.get(propName));
        }
      }

      const baseVar = this.lookupVar(baseName);
      if (baseVar) {
        if (propName === "length") {
          if (baseVar.type === "buf" || baseVar.type === "obj_array" || baseVar.type === "gd_obj_array") {
            const r = this.allocI32();
            this.emit(OP.BUF_LEN_ELEMS, r, baseVar.reg, baseVar.elemShift, 0);
            return { type: "i32", reg: r };
          }
          if (baseVar.type === "struct_view") {
            const r = this.allocI32();
            this.emit(OP.BUF_LEN_STRIDE, r, baseVar.reg, 0, baseVar.structDef.byteStride);
            return { type: "i32", reg: r };
          }
          if (baseVar.type === "const_str") {
            const r = this.allocI32();
            this.emit(OP.CONST_STR_LEN, r, 0, 0, baseVar.strId);
            return { type: "i32", reg: r };
          }
        }

        // StructCursor field read `c.x`, `c.hp`
        if (baseVar.type === "struct_cursor") {
          if (propName === "index") {
            this.fail(`StructCursor.index 请直接使用循环变量 i`, expr);
          }
          const fld = baseVar.structDef.fieldByName.get(propName);
          if (!fld) this.fail(`StructView 不存在字段 "${propName}"`, expr);
          if (fld.isFloat) {
            const dst = this.allocF64();
            this.emit(fld.loadOp, dst, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
            return { type: "f64", reg: dst };
          }
          const dst = this.allocI32();
          this.emit(fld.loadOp, dst, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
          return { type: fld.type === "u32" ? "u32" : "i32", reg: dst };
        }

        // Cross-instance strong-typed field read `target.hp` / `e.vx`
        if (baseVar.type === "obj_ref") {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `跨实例 JS 对象字段读取 "${baseName}.${propName}"` });
          const slot = this.internAtom(propName);
          const dst = this.allocF64();
          this.emit(OP.OBJ_GET_F64, dst, baseVar.reg, 0, slot);
          return { type: "f64", reg: dst };
        }

        // Real Godot SDK object generic property read (`n.position`, `n.rotation`, `n.visible`, `item.modulate`, ...)
        if (baseVar.type === "gd_obj") {
          return this.compileGodotPropertyRead(baseVar, propName, expr);
        }

        // Scalarized Godot math value component read (`p.x`, `p.y`, `p.z`, `c.r`, ...)
        if (baseVar.type === "gd_vec3") {
          if (propName === "x") return { type: "f64", reg: baseVar.rx };
          if (propName === "y") return { type: "f64", reg: baseVar.ry };
          if (propName === "z") return { type: "f64", reg: baseVar.rz };
        }
        if (baseVar.type === "gd_vec2") {
          if (propName === "x") return { type: "f64", reg: baseVar.rx };
          if (propName === "y") return { type: "f64", reg: baseVar.ry };
        }
        if (baseVar.type === "gd_color") {
          if (propName === "r") return { type: "f64", reg: baseVar.rr };
          if (propName === "g") return { type: "f64", reg: baseVar.rg };
          if (propName === "b") return { type: "f64", reg: baseVar.rb };
          if (propName === "a") return { type: "f64", reg: baseVar.ra };
        }
      }
    }

    // Element access: `buf[idx]` or `enemies[idx]` (strong-typed instance array)
    if (ts.isElementAccessExpression(expr)) {
      if (ts.isIdentifier(expr.expression)) {
        const baseVar = this.lookupVar(expr.expression.text);
        if (baseVar && baseVar.type === "buf") {
          const idxR = this.asI32(this.compileExpr(expr.argumentExpression));
          if (baseVar.elemType === "f32") {
            const dst = this.allocF64();
            this.emit(OP.F32_LOAD, dst, baseVar.reg, idxR, 0);
            return { type: "f64", reg: dst };
          }
          if (baseVar.elemType === "f64") {
            const dst = this.allocF64();
            this.emit(OP.F64_LOAD, dst, baseVar.reg, idxR, 0);
            return { type: "f64", reg: dst };
          }
          if (baseVar.elemType === "i32") {
            const dst = this.allocI32();
            this.emit(OP.I32_LOAD, dst, baseVar.reg, idxR, 0);
            return { type: "i32", reg: dst };
          }
          if (baseVar.elemType === "u8") {
            const dst = this.allocI32();
            this.emit(OP.U8_LOAD, dst, baseVar.reg, idxR, 0);
            return { type: "i32", reg: dst };
          }
        }
        if (baseVar && baseVar.type === "obj_array") {
          const idxR = this.asI32(this.compileExpr(expr.argumentExpression));
          const dst = this.allocI32();
          this.emit(OP.I32_LOAD, dst, baseVar.reg, idxR, 0);
          return { type: "obj_ref", reg: dst, className: baseVar.elemClassName };
        }
        if (baseVar && baseVar.type === "gd_obj_array") {
          const arrIdent = expr.expression.text;
          const isExactUnmodifiedArrayParam =
            typeof baseVar.paramIdx === "number" &&
            this.paramVarRefs[baseVar.paramIdx] === baseVar &&
            !nodeMutatesIdentifier(ts, this.currentFuncBody, arrIdent) &&
            !nodeMutatesIdentifier(ts, this.currentFuncBody, this.paramNames[baseVar.paramIdx]);
          if (!isExactUnmodifiedArrayParam) {
            this.hasUnprovenObjArrayAccess = true;
          } else {
            let binfo = this.objArrayBounds.get(baseVar.paramIdx);
            if (!binfo) {
              binfo = { minLen: 0, boundParamIdxs: new Set(), hasUnprovenAccess: false };
              this.objArrayBounds.set(baseVar.paramIdx, binfo);
            }
            const idxU = unwrapParens(ts, expr.argumentExpression);
            const isShadowed = (name) => Boolean(this.lookupVar(name));
            const constIdx = evalCompileTimeConstExpr(
              ts,
              idxU,
              this.schema ? this.schema.enumMap : null,
              null,
              this.fileConstMap,
              isShadowed,
            );
            if (typeof constIdx === "number" && Number.isInteger(constIdx) && constIdx >= 0 && constIdx <= 1024) {
              if (constIdx + 1 > binfo.minLen) binfo.minLen = constIdx + 1;
            } else if (ts.isIdentifier(idxU) && this.forLoopIndexBounds.has(idxU.text)) {
              const lb = this.forLoopIndexBounds.get(idxU.text);
              const idxVar = this.lookupVar(idxU.text);
              if (idxVar === lb.varRef && lb.kind === "array_len" && lb.arrayParamIdx === baseVar.paramIdx) {
                // Proven 0 <= idx < arr.length
              } else if (idxVar === lb.varRef && lb.kind === "param_bound" && typeof lb.boundParamIdx === "number") {
                binfo.boundParamIdxs.add(lb.boundParamIdx);
              } else {
                binfo.hasUnprovenAccess = true;
              }
            } else {
              binfo.hasUnprovenAccess = true;
            }
          }
          const idxR = this.asI32(this.compileExpr(expr.argumentExpression));
          const dst = this.allocI32();
          this.emit(OP.I32_LOAD, dst, baseVar.reg, idxR, 0);
          return { type: "gd_obj", reg: dst, godotClassName: baseVar.godotElemClassName };
        }
      }
      this.fail(
        `动态字典或非 TypedArray 索引访问 "${expr.getText(this.sf)}" 无法编译至静态寄存器核`,
        expr,
        `请改用 Float32Array / Int32Array / StructArrayView 或强类型组件数组 T[]`,
      );
    }

    // Prefix unary (-x, +x, !x, ~x)
    if (ts.isPrefixUnaryExpression(expr)) {
      if (expr.operator === ts.SyntaxKind.MinusToken) {
        const inner = unwrapParens(ts, expr.operand);
        if (ts.isNumericLiteral(inner)) {
          const val = -Number(inner.text);
          if (Number.isInteger(val) && val >= -2147483648 && val <= 2147483647 && !Object.is(val, -0) && !inner.text.includes(".")) {
            const r = this.allocI32();
            this.emit(OP.CONST_I32, r, 0, 0, val | 0);
            return { type: "i32", reg: r };
          }
          const r = this.allocF64();
          this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(val));
          return { type: "f64", reg: r };
        }
        const v = this.compileExpr(expr.operand);
        if (v.type === "i32") {
          const r = this.allocI32();
          this.emit(OP.I32_NEG, r, v.reg, 0, 0);
          return { type: "i32", reg: r };
        }
        const rf = this.asF64(v);
        const dst = this.allocF64();
        this.emit(OP.F64_NEG, dst, rf, 0, 0);
        return { type: "f64", reg: dst };
      }
      if (expr.operator === ts.SyntaxKind.PlusToken) {
        return this.compileExpr(expr.operand);
      }
      if (expr.operator === ts.SyntaxKind.ExclamationToken) {
        const ri = this.asI32(this.compileExpr(expr.operand));
        const dst = this.allocI32();
        this.emit(OP.I32_NOT, dst, ri, 0, 0);
        return { type: "bool", reg: dst };
      }
      if (expr.operator === ts.SyntaxKind.TildeToken) {
        const ri = this.asI32(this.compileExpr(expr.operand));
        const dst = this.allocI32();
        this.emit(OP.I32_BNOT, dst, ri, 0, 0);
        return { type: "i32", reg: dst };
      }
    }

    // Ternary `cond ? a : b`
    if (ts.isConditionalExpression(expr)) {
      const condR = this.asI32(this.compileExpr(expr.condition));
      const jFalse = this.emit(OP.JMP_FALSE, condR, 0, 0, 0);
      const tv = this.compileExpr(expr.whenTrue);
      const useI32 = tv.type === "i32";
      const outReg = useI32 ? this.allocI32() : this.allocF64();
      if (useI32) this.emit(OP.MOV_I32, outReg, tv.reg, 0, 0);
      else this.emit(OP.MOV_F64, outReg, this.asF64(tv), 0, 0);
      const jEnd = this.emit(OP.JMP, 0, 0, 0, 0);
      this.patchImm(jFalse, this.insts.length);
      const fv = this.compileExpr(expr.whenFalse);
      if (useI32 && fv.type === "i32") {
        this.emit(OP.MOV_I32, outReg, fv.reg, 0, 0);
      } else if (useI32) {
        const upReg = this.allocF64();
        this.insts[jEnd - 1] = { op: OP.I32_TO_F64, r0: upReg, r1: tv.reg, r2: 0, imm: 0, loc: this.insts[jEnd - 1].loc };
        this.emit(OP.MOV_F64, upReg, this.asF64(fv), 0, 0);
        this.patchImm(jEnd, this.insts.length);
        return { type: "f64", reg: upReg };
      } else {
        this.emit(OP.MOV_F64, outReg, this.asF64(fv), 0, 0);
      }
      this.patchImm(jEnd, this.insts.length);
      return { type: useI32 ? "i32" : "f64", reg: outReg };
    }

    // Call expressions
    if (ts.isCallExpression(expr)) {
      const clamped = this.tryCompileClamp(expr);
      if (clamped) return clamped;

      const callee = unwrapParens(ts, expr.expression);

      // 1. Math.* intrinsics
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "Math") {
        const m = callee.name.text;
        if (m === "imul" && expr.arguments.length === 2) {
          const a = this.asI32(this.compileExpr(expr.arguments[0]));
          const bArg = unwrapParens(ts, expr.arguments[1]);
          const dst = this.allocI32();
          if (ts.isNumericLiteral(bArg)) {
            this.emit(OP.I32_IMUL_IMM, dst, a, 0, Number(bArg.text) | 0);
          } else {
            const b = this.asI32(this.compileExpr(bArg));
            this.emit(OP.I32_IMUL, dst, a, b, 0);
          }
          return { type: "i32", reg: dst };
        }
        const unaryMath = {
          abs: OP.F64_ABS,
          sqrt: OP.F64_SQRT,
          floor: OP.F64_FLOOR,
          ceil: OP.F64_CEIL,
          round: OP.F64_ROUND,
          trunc: OP.F64_TRUNC,
          sin: OP.F64_SIN,
          cos: OP.F64_COS,
        };
        if (Object.prototype.hasOwnProperty.call(unaryMath, m) && expr.arguments.length === 1) {
          const a = this.asF64(this.compileExpr(expr.arguments[0]));
          const dst = this.allocF64();
          this.emit(unaryMath[m], dst, a, 0, 0);
          return { type: "f64", reg: dst };
        }
        const binaryMath = {
          min: OP.F64_MIN,
          max: OP.F64_MAX,
          atan2: OP.F64_ATAN2,
          pow: OP.F64_POW,
        };
        if (Object.prototype.hasOwnProperty.call(binaryMath, m) && expr.arguments.length === 2) {
          const a = this.asF64(this.compileExpr(expr.arguments[0]));
          const b = this.asF64(this.compileExpr(expr.arguments[1]));
          const dst = this.allocF64();
          this.emit(binaryMath[m], dst, a, b, 0);
          return { type: "f64", reg: dst };
        }
      }

      // 2. StructView / StructCursor methods (`view.cursor()`, `cursor.bind(i)`, `view.getField(i, "x")`, `view.setField(i, "x", v)`)
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
        const recvVar = this.lookupVar(callee.expression.text);
        const mname = callee.name.text;
        if (recvVar && recvVar.type === "struct_view") {
          if (mname === "cursor" && expr.arguments.length <= 1) {
            const bOffReg = this.allocI32();
            if (expr.arguments.length === 1) {
              const idxR = this.asI32(this.compileExpr(expr.arguments[0]));
              this.emit(OP.I32_IMUL_IMM, bOffReg, idxR, 0, recvVar.structDef.byteStride);
            } else {
              this.emit(OP.CONST_I32, bOffReg, 0, 0, 0);
            }
            return {
              type: "struct_cursor",
              bufReg: recvVar.reg,
              bOffReg,
              structDef: recvVar.structDef,
            };
          }
          if (mname === "getField" && expr.arguments.length === 2 && ts.isStringLiteral(expr.arguments[1])) {
            const fld = recvVar.structDef.fieldByName.get(expr.arguments[1].text);
            if (!fld) this.fail(`StructView 不存在字段 "${expr.arguments[1].text}"`, expr);
            const idxR = this.asI32(this.compileExpr(expr.arguments[0]));
            const bOffR = this.allocI32();
            this.emit(OP.I32_IMUL_IMM, bOffR, idxR, 0, recvVar.structDef.byteStride);
            if (fld.isFloat) {
              const dst = this.allocF64();
              this.emit(fld.loadOp, dst, recvVar.reg, bOffR, fld.byteOffset);
              return { type: "f64", reg: dst };
            }
            const dst = this.allocI32();
            this.emit(fld.loadOp, dst, recvVar.reg, bOffR, fld.byteOffset);
            return { type: fld.type === "u32" ? "u32" : "i32", reg: dst };
          }
          if (mname === "setField" && expr.arguments.length === 3 && ts.isStringLiteral(expr.arguments[1])) {
            const fld = recvVar.structDef.fieldByName.get(expr.arguments[1].text);
            if (!fld) this.fail(`StructView 不存在字段 "${expr.arguments[1].text}"`, expr);
            const idxR = this.asI32(this.compileExpr(expr.arguments[0]));
            const bOffR = this.allocI32();
            this.emit(OP.I32_IMUL_IMM, bOffR, idxR, 0, recvVar.structDef.byteStride);
            const val = this.compileExpr(expr.arguments[2]);
            if (fld.isFloat) {
              this.emit(fld.storeOp, this.asF64(val), recvVar.reg, bOffR, fld.byteOffset);
            } else {
              this.emit(fld.storeOp, this.asI32(val), recvVar.reg, bOffR, fld.byteOffset);
            }
            return { type: "void", reg: 0 };
          }
        }
        if (recvVar && recvVar.type === "struct_cursor" && mname === "bind" && expr.arguments.length === 1) {
          const idxR = this.asI32(this.compileExpr(expr.arguments[0]));
          this.emit(OP.I32_IMUL_IMM, recvVar.bOffReg, idxR, 0, recvVar.structDef.byteStride);
          return recvVar;
        }
        if (recvVar && recvVar.type === "const_str" && mname === "charCodeAt" && expr.arguments.length === 1) {
          const idxR = this.asI32(this.compileExpr(expr.arguments[0]));
          const dst = this.allocI32();
          this.emit(OP.CONST_STR_CHAR, dst, idxR, 0, recvVar.strId);
          return { type: "i32", reg: dst };
        }
        if (recvVar && recvVar.type === "gd_obj") {
          return this.compileGodotMethodCall(recvVar, mname, expr.arguments, expr);
        }
        if (recvVar && recvVar.type === "gd_vec3") {
          if ((mname === "lengthSquared" || mname === "length") && expr.arguments.length === 0) {
            const x2 = this.allocF64();
            const y2 = this.allocF64();
            const z2 = this.allocF64();
            const sum = this.allocF64();
            this.emit(OP.F64_MUL, x2, recvVar.rx, recvVar.rx, 0);
            this.emit(OP.F64_FMA, y2, x2, recvVar.ry, recvVar.ry);
            this.emit(OP.F64_FMA, sum, y2, recvVar.rz, recvVar.rz);
            if (mname === "lengthSquared") return { type: "f64", reg: sum };
            this.emit(OP.F64_SQRT, z2, sum, 0, 0);
            return { type: "f64", reg: z2 };
          }
          if (mname === "dot" && expr.arguments.length === 1) {
            const o = this.compileExpr(expr.arguments[0]);
            if (o.type === "gd_vec3") {
              const p0 = this.allocF64();
              const p1 = this.allocF64();
              const p2 = this.allocF64();
              this.emit(OP.F64_MUL, p0, recvVar.rx, o.rx, 0);
              this.emit(OP.F64_FMA, p1, p0, recvVar.ry, o.ry);
              this.emit(OP.F64_FMA, p2, p1, recvVar.rz, o.rz);
              return { type: "f64", reg: p2 };
            }
          }
        }
        if (recvVar && recvVar.type === "gd_vec2") {
          if ((mname === "lengthSquared" || mname === "length") && expr.arguments.length === 0) {
            const x2 = this.allocF64();
            const sum = this.allocF64();
            this.emit(OP.F64_MUL, x2, recvVar.rx, recvVar.rx, 0);
            this.emit(OP.F64_FMA, sum, x2, recvVar.ry, recvVar.ry);
            if (mname === "lengthSquared") return { type: "f64", reg: sum };
            const lenR = this.allocF64();
            this.emit(OP.F64_SQRT, lenR, sum, 0, 0);
            return { type: "f64", reg: lenR };
          }
        }
      }

      // 2b. Chained Godot object method calls (e.g. `this.owner.rotateY(dt)`, `nodes[i].show()`)
      if (ts.isPropertyAccessExpression(callee) && !ts.isIdentifier(callee.expression) && callee.expression.kind !== ts.SyntaxKind.ThisKeyword) {
        const recvVal = this.compileExpr(callee.expression);
        if (recvVal && recvVal.type === "gd_obj") {
          return this.compileGodotMethodCall(recvVal, callee.name.text, expr.arguments, expr);
        }
      }

      // 3. `this.<helperMethod>(...)` (supports straight-line inlining AND guarded same-class TVM helper calls!)
      if (ts.isPropertyAccessExpression(callee) && callee.expression.kind === ts.SyntaxKind.ThisKeyword) {
        const mname = callee.name.text;
        const resolved = this.resolveInheritedMethodDecl(mname);
        if (
          resolved &&
          isStraightLineInlineable(ts, resolved.decl) &&
          expr.arguments.length === resolved.decl.parameters.length &&
          this.nextF64 < 96 &&
          this.nextI32 < 96
        ) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内联辅助方法 "this.${mname}()"` });
          const compiledArgs = expr.arguments.map((a) => this.compileExpr(a));
          return this.inlineStraightLineCall(resolved.decl, compiledArgs);
        }
        // Guarded same-class TVM helper call (`OP.CALL_TVM` + pre-exec identity/prototype/epoch guard)
        if (
          this.allowThisFields &&
          this.currentClassName &&
          this.classMethodMetaMap &&
          mname !== this.currentMethodName &&
          !this.isCompilingHelperOnly
        ) {
          const helperKey = `${this.currentClassName}.${mname}`;
          if (this.classMethodMetaMap.has(helperKey)) {
            if (this.sawPotentiallyReentrantCall) {
              this.fail(
                `存在可能重入的引擎调用，无法在指令前证明同类辅助方法 "this.${mname}" 身份`,
                expr,
              );
            }
            const hmeta = this.classMethodMetaMap.get(helperKey);
            const argc = expr.arguments.length;
            if (argc !== hmeta.paramCount || argc > 16) {
              this.fail(`同类辅助方法 ${helperKey} 参数个数不匹配 (${argc} vs ${hmeta.paramCount})`, expr);
            }
            for (let i = 0; i < argc; i++) {
              const pk = hmeta.paramKinds[i];
              if (pk !== PARAM_KIND.F64 && pk !== PARAM_KIND.I32 && pk !== PARAM_KIND.BOOL && pk !== PARAM_KIND.OBJ_ID) {
                this.fail(`同类辅助方法 ${helperKey} 参数 #${i} 类型暂不支持保护调用`, expr);
              }
            }
            const compiledArgs = expr.arguments.map((a) => this.compileExpr(a));
            this.flushDirtyThisFields();
            const baseReg = Math.max(this.nextF64, this.nextI32);
            if (baseReg + argc >= 124) this.fail("调用参数窗口超出寄存器上限", expr);
            this.nextF64 = baseReg + argc;
            this.nextI32 = baseReg + argc;
            for (let i = 0; i < argc; i++) {
              const pk = hmeta.paramKinds[i];
              if (pk === PARAM_KIND.I32 || pk === PARAM_KIND.BOOL || pk === PARAM_KIND.OBJ_ID) {
                const ri = this.asI32(compiledArgs[i]);
                this.emit(OP.MOV_I32, baseReg + i, ri, 0, 0);
              } else {
                const rf = this.asF64(compiledArgs[i]);
                this.emit(OP.MOV_F64, baseReg + i, rf, 0, 0);
              }
            }
            const isVoidRet = hmeta.returnKind === RET_KIND.VOID;
            const isIntRet = hmeta.returnKind === RET_KIND.I32 || hmeta.returnKind === RET_KIND.BOOL;
            const isU32Ret = hmeta.returnKind === RET_KIND.U32;
            const dst = isVoidRet ? 0 : (isIntRet || isU32Ret ? this.allocI32() : this.allocF64());
            this.unguardedVec2MixedOps.push({ node: expr, desc: `嵌套同类辅助方法调用 "this.${mname}()"` });
            this.emit(OP.CALL_TVM, dst, baseReg, argc, hmeta.funcId);
            this.reloadPromotedThisFields();
            this.usedSameClassHelpers.add(mname);
            if (hmeta.usesSelfOwner) this.usesSelfOwner = true;
            if (hmeta.usedSdkVector2) this.usedSdkVector2 = true;
            if (hmeta.usedAmbientVector2) this.usedAmbientVector2 = true;
            if (Array.isArray(hmeta.usedGodotMethods)) {
              for (const pair of hmeta.usedGodotMethods) {
                this.usedGodotMethods.set(`${pair[0]}.${pair[1]}`, pair);
              }
            }
            if (Array.isArray(hmeta.usedGodotProps)) {
              for (const triple of hmeta.usedGodotProps) {
                const pk = `${triple[0]}.${triple[1]}`;
                const prev = this.usedGodotProps.get(pk);
                this.usedGodotProps.set(pk, [triple[0], triple[1], prev ? Math.max(prev[2], triple[2]) : triple[2]]);
              }
            }
            if (isVoidRet) return { type: "void", reg: 0 };
            return { type: isU32Ret ? "u32" : (isIntRet ? "i32" : "f64"), reg: dst };
          }
        }
      }

      // 4. Direct Godot Node3D / C++ `ptrcall` intrinsics & runtime assertion trap (`assertFast`)
      if (ts.isIdentifier(callee)) {
        const fnName = callee.text;
        if (fnName === "__jb_gd_set_pos3d" && expr.arguments.length === 4) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const xR = this.asF64(this.compileExpr(expr.arguments[1]));
          const yR = this.asF64(this.compileExpr(expr.arguments[2]));
          const zR = this.asF64(this.compileExpr(expr.arguments[3]));
          this.emit(OP.GD_SET_POS3D, hR, xR, yR, zR);
          return { type: "void", reg: 0 };
        }
        if (fnName === "__jb_gd_set_rot3d" && expr.arguments.length === 4) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const xR = this.asF64(this.compileExpr(expr.arguments[1]));
          const yR = this.asF64(this.compileExpr(expr.arguments[2]));
          const zR = this.asF64(this.compileExpr(expr.arguments[3]));
          this.emit(OP.GD_SET_ROT3D, hR, xR, yR, zR);
          return { type: "void", reg: 0 };
        }
        if ((fnName === "__jb_gd_get_pos3d_buf" || fnName === "__jb_gd_get_rot3d_buf") && expr.arguments.length === 3) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const bufArg = unwrapParens(ts, expr.arguments[1]);
          const bv = ts.isIdentifier(bufArg) ? this.lookupVar(bufArg.text) : null;
          if (!bv || bv.type !== "buf" || (bv.elemType !== "f32" && bv.elemType !== "f64")) {
            this.fail(`${fnName} 的第 2 参数必须为 Float32Array 或 Float64Array`, expr);
          }
          const idx0 = this.asI32(this.compileExpr(expr.arguments[2]));
          const rx = this.allocF64();
          const ry = this.allocF64();
          const rz = this.allocF64();
          this.emit(fnName === "__jb_gd_get_pos3d_buf" ? OP.GD_GET_POS3D : OP.GD_GET_ROT3D, rx, ry, rz, hR);
          const storeOp = bv.elemType === "f32" ? OP.F32_STORE : OP.F64_STORE;
          const idx1 = this.allocI32();
          const idx2 = this.allocI32();
          this.emit(OP.I32_ADD_IMM, idx1, idx0, 0, 1);
          this.emit(OP.I32_ADD_IMM, idx2, idx0, 0, 2);
          this.emit(storeOp, bv.reg, idx0, rx, 0);
          this.emit(storeOp, bv.reg, idx1, ry, 0);
          this.emit(storeOp, bv.reg, idx2, rz, 0);
          return { type: "void", reg: 0 };
        }
        if ((fnName === "assertFast" || fnName === "__jb_assert_fast") && expr.arguments.length >= 1) {
          const condR = this.asI32(this.compileExpr(expr.arguments[0]));
          const codeImm =
            expr.arguments.length >= 2 && ts.isNumericLiteral(unwrapParens(ts, expr.arguments[1]))
              ? Number(unwrapParens(ts, expr.arguments[1]).text) | 0
              : 1;
          this.emit(OP.TRAP, 1, condR, 0, codeImm);
          return { type: "void", reg: 0 };
        }
        if (fnName === "__jb_gd_ptrcall_void0" && expr.arguments.length === 3) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const cid = Number(unwrapParens(ts, expr.arguments[1]).text) & 0xffff;
          const mid = Number(unwrapParens(ts, expr.arguments[2]).text) & 0xffff;
          this.emit(OP.GD_PTRCALL_VOID_0, hR, 0, 0, cid | (mid << 16));
          return { type: "void", reg: 0 };
        }
        if (fnName === "__jb_gd_ptrcall_f64_1" && expr.arguments.length === 4) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const cid = Number(unwrapParens(ts, expr.arguments[1]).text) & 0xffff;
          const mid = Number(unwrapParens(ts, expr.arguments[2]).text) & 0xffff;
          const aR = this.asF64(this.compileExpr(expr.arguments[3]));
          const dst = this.allocF64();
          this.emit(OP.GD_PTRCALL_F64_1, dst, hR, aR, cid | (mid << 16));
          return { type: "f64", reg: dst };
        }
        if (fnName === "__jb_gd_ptrcall_vec3" && expr.arguments.length === 6) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const cid = Number(unwrapParens(ts, expr.arguments[1]).text) & 0xffff;
          const mid = Number(unwrapParens(ts, expr.arguments[2]).text) & 0xffff;
          const xV = this.asF64(this.compileExpr(expr.arguments[3]));
          const yV = this.asF64(this.compileExpr(expr.arguments[4]));
          const zV = this.asF64(this.compileExpr(expr.arguments[5]));
          const yPair = this.allocF64();
          const zPair = this.allocF64(); // contiguous `yPair + 1`
          this.emit(OP.MOV_F64, yPair, yV, 0, 0);
          this.emit(OP.MOV_F64, zPair, zV, 0, 0);
          this.emit(OP.GD_PTRCALL_VEC3, hR, xV, yPair, cid | (mid << 16));
          return { type: "void", reg: 0 };
        }
        if (fnName === "__jb_gd_prop_set_f64" && expr.arguments.length === 4) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const cid = Number(unwrapParens(ts, expr.arguments[1]).text) & 0xffff;
          const pid = Number(unwrapParens(ts, expr.arguments[2]).text) & 0xffff;
          const vR = this.asF64(this.compileExpr(expr.arguments[3]));
          this.emit(OP.GD_PROP_SET_F64, hR, vR, 0, cid | (pid << 16));
          return { type: "void", reg: 0 };
        }
        if (fnName === "__jb_gd_prop_get_f64" && expr.arguments.length === 3) {
          this.unguardedVec2MixedOps.push({ node: expr, desc: `未受保护的内建调用 "${fnName}()"` });
          const hR = this.asI32(this.compileExpr(expr.arguments[0]));
          const cid = Number(unwrapParens(ts, expr.arguments[1]).text) & 0xffff;
          const pid = Number(unwrapParens(ts, expr.arguments[2]).text) & 0xffff;
          const dst = this.allocF64();
          this.emit(OP.GD_PROP_GET_F64, dst, hR, 0, cid | (pid << 16));
          return { type: "f64", reg: dst };
        }

        // 5. Intra-module direct TVM function call
        if (this.siblingFuncMap.has(fnName)) {
          const targetMeta = this.siblingFuncMap.get(fnName);
          const argc = expr.arguments.length;
          if (argc <= 16) {
            this.unguardedVec2MixedOps.push({ node: expr, desc: `同模块嵌套函数调用 "${fnName}()"` });
            const compiledArgs = expr.arguments.map((a) => this.compileExpr(a));

            if (
              targetMeta.inlineDecl &&
              argc === targetMeta.inlineDecl.parameters.length &&
              this.nextF64 < 96 &&
              this.nextI32 < 96
            ) {
              return this.inlineStraightLineCall(targetMeta.inlineDecl, compiledArgs);
            }

            const baseReg = Math.max(this.nextF64, this.nextI32);
            if (baseReg + argc >= 124) this.fail("调用参数窗口超出寄存器上限", expr);
            this.nextF64 = baseReg + argc;
            this.nextI32 = baseReg + argc;
            for (let i = 0; i < argc; i++) {
              const pkind = targetMeta.paramKinds[i];
              if (pkind === PARAM_KIND.I32 || pkind === PARAM_KIND.BOOL || pkind === PARAM_KIND.OBJ_ID) {
                const ri = this.asI32(compiledArgs[i]);
                this.emit(OP.MOV_I32, baseReg + i, ri, 0, 0);
              } else {
                const rf = this.asF64(compiledArgs[i]);
                this.emit(OP.MOV_F64, baseReg + i, rf, 0, 0);
              }
            }
            const isIntRet = targetMeta.returnKind === RET_KIND.I32 || targetMeta.returnKind === RET_KIND.BOOL;
            const isU32Ret = targetMeta.returnKind === RET_KIND.U32;
            const dst = isIntRet || isU32Ret ? this.allocI32() : this.allocF64();
            this.emit(OP.CALL_TVM, dst, baseReg, argc, targetMeta.funcId);
            return {
              type: isU32Ret ? "u32" : (isIntRet ? "i32" : "f64"),
              reg: dst,
            };
          }
        }
      }

      this.fail(
        `调用了动态或第三方 JS 函数 "${expr.getText(this.sf)}"`,
        expr,
        `Tier-2 超指令核仅执行纯静态类型算力与 Godot 句柄调用；请将 UI/网络/npm 调用移出热点循环`,
      );
    }

    // Binary expressions
    if (ts.isBinaryExpression(expr)) {
      const opKind = expr.operatorToken.kind;

      if (
        opKind === ts.SyntaxKind.EqualsToken ||
        opKind === ts.SyntaxKind.PlusEqualsToken ||
        opKind === ts.SyntaxKind.MinusEqualsToken ||
        opKind === ts.SyntaxKind.AsteriskEqualsToken ||
        opKind === ts.SyntaxKind.CaretEqualsToken ||
        opKind === ts.SyntaxKind.BarEqualsToken ||
        opKind === ts.SyntaxKind.AmpersandEqualsToken
      ) {
        return this.compileAssignment(expr);
      }

      if (opKind === ts.SyntaxKind.BarToken) {
        const rot = this.tryCompileBitwiseRotate(expr);
        if (rot) return rot;
        const rLit = unwrapParens(ts, expr.right);
        if (ts.isNumericLiteral(rLit) && Number(rLit.text) === 0) {
          const ri = this.compileInt32Expr(expr.left);
          return { type: "i32", reg: ri };
        }
      }

      if (opKind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
        const rLit = unwrapParens(ts, expr.right);
        if (ts.isNumericLiteral(rLit) && Number(rLit.text) === 0) {
          const ri = this.compileInt32Expr(expr.left);
          return { type: "u32", reg: ri };
        }
      }

      if (opKind === ts.SyntaxKind.AmpersandAmpersandToken) {
        const lR = this.asI32(this.compileExpr(expr.left));
        const outR = this.allocI32();
        this.emit(OP.MOV_I32, outR, lR, 0, 0);
        const jEnd = this.emit(OP.JMP_FALSE, outR, 0, 0, 0);
        const rR = this.asI32(this.compileExpr(expr.right));
        this.emit(OP.MOV_I32, outR, rR, 0, 0);
        this.patchImm(jEnd, this.insts.length);
        return { type: "bool", reg: outR };
      }
      if (opKind === ts.SyntaxKind.BarBarToken) {
        const lR = this.asI32(this.compileExpr(expr.left));
        const outR = this.allocI32();
        this.emit(OP.MOV_I32, outR, lR, 0, 0);
        const jEnd = this.emit(OP.JMP_TRUE, outR, 0, 0, 0);
        const rR = this.asI32(this.compileExpr(expr.right));
        this.emit(OP.MOV_I32, outR, rR, 0, 0);
        this.patchImm(jEnd, this.insts.length);
        return { type: "bool", reg: outR };
      }

      if (opKind === ts.SyntaxKind.PlusToken || opKind === ts.SyntaxKind.MinusToken) {
        const rUnwrapped = unwrapParens(ts, expr.right);
        const lUnwrapped = unwrapParens(ts, expr.left);
        if (ts.isBinaryExpression(rUnwrapped) && rUnwrapped.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
          const ra = this.asF64(this.compileExpr(expr.left));
          const rb = this.asF64(this.compileExpr(rUnwrapped.left));
          const rc = this.asF64(this.compileExpr(rUnwrapped.right));
          const dst = this.allocF64();
          this.emit(opKind === ts.SyntaxKind.PlusToken ? OP.F64_FMA : OP.F64_FMS, dst, ra, rb, rc);
          return { type: "f64", reg: dst };
        }
        if (opKind === ts.SyntaxKind.PlusToken &&
            ts.isBinaryExpression(lUnwrapped) && lUnwrapped.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
          const rb = this.asF64(this.compileExpr(lUnwrapped.left));
          const rc = this.asF64(this.compileExpr(lUnwrapped.right));
          const ra = this.asF64(this.compileExpr(expr.right));
          const dst = this.allocF64();
          this.emit(OP.F64_FMA, dst, ra, rb, rc);
          return { type: "f64", reg: dst };
        }
      }

      const lv = this.compileExpr(expr.left);
      const rv = this.compileExpr(expr.right);
      const bothInt32 = lv.type === "i32" && rv.type === "i32";

      const bitwiseMap = {
        [ts.SyntaxKind.AmpersandToken]: OP.I32_AND,
        [ts.SyntaxKind.BarToken]: OP.I32_OR,
        [ts.SyntaxKind.CaretToken]: OP.I32_XOR,
        [ts.SyntaxKind.LessThanLessThanToken]: OP.I32_SHL,
        [ts.SyntaxKind.GreaterThanGreaterThanToken]: OP.I32_SHR,
        [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken]: OP.I32_USHR,
      };
      if (Object.prototype.hasOwnProperty.call(bitwiseMap, opKind)) {
        const a = this.asI32(lv);
        const b = this.asI32(rv);
        const dst = this.allocI32();
        this.emit(bitwiseMap[opKind], dst, a, b, 0);
        return {
          type: opKind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken ? "u32" : "i32",
          reg: dst,
        };
      }

      const cmpI32Map = {
        [ts.SyntaxKind.LessThanToken]: OP.CMP_I32_LT,
        [ts.SyntaxKind.LessThanEqualsToken]: OP.CMP_I32_LE,
        [ts.SyntaxKind.GreaterThanToken]: OP.CMP_I32_GT,
        [ts.SyntaxKind.GreaterThanEqualsToken]: OP.CMP_I32_GE,
        [ts.SyntaxKind.EqualsEqualsEqualsToken]: OP.CMP_I32_EQ,
        [ts.SyntaxKind.EqualsEqualsToken]: OP.CMP_I32_EQ,
        [ts.SyntaxKind.ExclamationEqualsEqualsToken]: OP.CMP_I32_NE,
        [ts.SyntaxKind.ExclamationEqualsToken]: OP.CMP_I32_NE,
      };
      const cmpF64Map = {
        [ts.SyntaxKind.LessThanToken]: OP.CMP_F64_LT,
        [ts.SyntaxKind.LessThanEqualsToken]: OP.CMP_F64_LE,
        [ts.SyntaxKind.GreaterThanToken]: OP.CMP_F64_GT,
        [ts.SyntaxKind.GreaterThanEqualsToken]: OP.CMP_F64_GE,
        [ts.SyntaxKind.EqualsEqualsEqualsToken]: OP.CMP_F64_EQ,
        [ts.SyntaxKind.EqualsEqualsToken]: OP.CMP_F64_EQ,
        [ts.SyntaxKind.ExclamationEqualsEqualsToken]: OP.CMP_F64_NE,
        [ts.SyntaxKind.ExclamationEqualsToken]: OP.CMP_F64_NE,
      };
      if (Object.prototype.hasOwnProperty.call(cmpF64Map, opKind)) {
        const dst = this.allocI32();
        if (bothInt32) {
          this.emit(cmpI32Map[opKind], dst, lv.reg, rv.reg, 0);
        } else {
          this.emit(cmpF64Map[opKind], dst, this.asF64(lv), this.asF64(rv), 0);
        }
        return { type: "bool", reg: dst };
      }

      if (opKind === ts.SyntaxKind.PlusToken) {
        if (bothInt32) {
          const dst = this.allocI32();
          this.emit(OP.I32_ADD, dst, lv.reg, rv.reg, 0);
          return { type: "i32", reg: dst };
        }
        const dst = this.allocF64();
        this.emit(OP.F64_ADD, dst, this.asF64(lv), this.asF64(rv), 0);
        return { type: "f64", reg: dst };
      }
      if (opKind === ts.SyntaxKind.MinusToken) {
        if (bothInt32) {
          const dst = this.allocI32();
          this.emit(OP.I32_SUB, dst, lv.reg, rv.reg, 0);
          return { type: "i32", reg: dst };
        }
        const dst = this.allocF64();
        this.emit(OP.F64_SUB, dst, this.asF64(lv), this.asF64(rv), 0);
        return { type: "f64", reg: dst };
      }
      if (opKind === ts.SyntaxKind.AsteriskToken) {
        const dst = this.allocF64();
        this.emit(OP.F64_MUL, dst, this.asF64(lv), this.asF64(rv), 0);
        return { type: "f64", reg: dst };
      }
      if (opKind === ts.SyntaxKind.SlashToken) {
        const dst = this.allocF64();
        this.emit(OP.F64_DIV, dst, this.asF64(lv), this.asF64(rv), 0);
        return { type: "f64", reg: dst };
      }
      if (opKind === ts.SyntaxKind.PercentToken) {
        if (bothInt32) {
          const dst = this.allocI32();
          this.emit(OP.I32_REM, dst, lv.reg, rv.reg, 0);
          return { type: "i32", reg: dst };
        }
        const dst = this.allocF64();
        this.emit(OP.F64_MOD, dst, this.asF64(lv), this.asF64(rv), 0);
        return { type: "f64", reg: dst };
      }
    }

    if (ts.isObjectLiteralExpression(expr) || ts.isArrayLiteralExpression(expr) || ts.isNewExpression(expr)) {
      this.fail(
        `在热点函数中分配了动态 JS 对象/数组 "${expr.getText(this.sf)}"`,
        expr,
        `Tier-2 遵循零 GC 契约；请使用 Vector2/Vector3（自动标量化）或预分配 StructView/TypedArray`,
      );
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      this.fail(
        `在热点函数中创建了动态闭包回调 "${expr.getText(this.sf)}"`,
        expr,
        `请改用静态 for 循环代替高阶回调 (.forEach/.map)`,
      );
    }

    this.fail(`不支持的动态表达式 "${expr.getText(this.sf)}"`, expr);
  }

  compileAssignment(expr) {
    const ts = this.ts;
    const lhs = unwrapParens(ts, expr.left);
    const op = expr.operatorToken.kind;

    // 1. TypedArray element store: `buf[idx] = val`
    if (ts.isElementAccessExpression(lhs) && ts.isIdentifier(lhs.expression)) {
      const bv = this.lookupVar(lhs.expression.text);
      if (!bv || bv.type !== "buf") {
        this.fail(`不支持向非 TypedArray 容器 "${lhs.getText(this.sf)}" 写入元素`, expr);
      }
      const idxR = this.asI32(this.compileExpr(lhs.argumentExpression));
      const rhsVal = this.compileExpr(expr.right);

      if (bv.elemType === "f32" || bv.elemType === "f64") {
        const loadOp = bv.elemType === "f32" ? OP.F32_LOAD : OP.F64_LOAD;
        const storeOp = bv.elemType === "f32" ? OP.F32_STORE : OP.F64_STORE;
        let finalR;
        if (op === ts.SyntaxKind.EqualsToken) {
          finalR = this.asF64(rhsVal);
        } else {
          const curR = this.allocF64();
          this.emit(loadOp, curR, bv.reg, idxR, 0);
          finalR = this.allocF64();
          if (op === ts.SyntaxKind.PlusEqualsToken) {
            const rUn = unwrapParens(ts, expr.right);
            if (ts.isBinaryExpression(rUn) && rUn.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
              const bR = this.asF64(this.compileExpr(rUn.left));
              const cR = this.asF64(this.compileExpr(rUn.right));
              this.emit(OP.F64_FMA, finalR, curR, bR, cR);
            } else {
              this.emit(OP.F64_ADD, finalR, curR, this.asF64(rhsVal), 0);
            }
          } else if (op === ts.SyntaxKind.MinusEqualsToken) {
            const rUn = unwrapParens(ts, expr.right);
            if (ts.isBinaryExpression(rUn) && rUn.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
              const bR = this.asF64(this.compileExpr(rUn.left));
              const cR = this.asF64(this.compileExpr(rUn.right));
              this.emit(OP.F64_FMS, finalR, curR, bR, cR);
            } else {
              this.emit(OP.F64_SUB, finalR, curR, this.asF64(rhsVal), 0);
            }
          } else if (op === ts.SyntaxKind.AsteriskEqualsToken) {
            this.emit(OP.F64_MUL, finalR, curR, this.asF64(rhsVal), 0);
          } else {
            this.fail("不支持的浮点 TypedArray 复合赋值运算符", expr);
          }
        }
        this.emit(storeOp, bv.reg, idxR, finalR, 0);
        return { type: "f64", reg: finalR };
      }

      if (bv.elemType === "i32" || bv.elemType === "u8") {
        const loadOp = bv.elemType === "i32" ? OP.I32_LOAD : OP.U8_LOAD;
        const storeOp = bv.elemType === "i32" ? OP.I32_STORE : OP.U8_STORE;
        let finalR;
        if (op === ts.SyntaxKind.EqualsToken) {
          finalR = this.asI32(rhsVal);
        } else {
          const curR = this.allocI32();
          this.emit(loadOp, curR, bv.reg, idxR, 0);
          finalR = this.allocI32();
          const rI = this.asI32(rhsVal);
          if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.I32_ADD, finalR, curR, rI, 0);
          else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.I32_SUB, finalR, curR, rI, 0);
          else if (op === ts.SyntaxKind.CaretEqualsToken) this.emit(OP.I32_XOR, finalR, curR, rI, 0);
          else if (op === ts.SyntaxKind.BarEqualsToken) this.emit(OP.I32_OR, finalR, curR, rI, 0);
          else if (op === ts.SyntaxKind.AmpersandEqualsToken) this.emit(OP.I32_AND, finalR, curR, rI, 0);
          else this.fail("不支持的整数 TypedArray 复合赋值运算符", expr);
        }
        this.emit(storeOp, bv.reg, idxR, finalR, 0);
        return { type: "i32", reg: finalR };
      }
    }

    // 2. `this.<field> = ...` / `+=` / `-=` / `*=`
    if (ts.isPropertyAccessExpression(lhs) && lhs.expression.kind === ts.SyntaxKind.ThisKeyword) {
      const rUn = unwrapParens(ts, expr.right);
      if (
        (op === ts.SyntaxKind.PlusEqualsToken || op === ts.SyntaxKind.MinusEqualsToken) &&
        ts.isBinaryExpression(rUn) &&
        rUn.operatorToken.kind === ts.SyntaxKind.AsteriskToken
      ) {
        const fInfo = this.ensureThisFieldPromoted(lhs.name.text, true);
        fInfo.writtenByFused = true;
        const bR = this.asF64(this.compileExpr(rUn.left));
        const cR = this.asF64(this.compileExpr(rUn.right));
        this.emit(
          op === ts.SyntaxKind.PlusEqualsToken ? OP.THIS_FMA_F64 : OP.THIS_FMS_F64,
          fInfo.reg,
          bR,
          cR,
          fInfo.atomSlot,
        );
        return { type: "f64", reg: fInfo.reg };
      }

      const fInfo = this.ensureThisFieldPromoted(lhs.name.text, op === ts.SyntaxKind.EqualsToken);
      fInfo.dirty = true;
      const rhsVal = this.compileExpr(expr.right);
      if (op === ts.SyntaxKind.EqualsToken) {
        this.emit(OP.MOV_F64, fInfo.reg, this.asF64(rhsVal), 0, 0);
      } else if (op === ts.SyntaxKind.PlusEqualsToken) {
        this.emit(OP.F64_ADD, fInfo.reg, fInfo.reg, this.asF64(rhsVal), 0);
      } else if (op === ts.SyntaxKind.MinusEqualsToken) {
        this.emit(OP.F64_SUB, fInfo.reg, fInfo.reg, this.asF64(rhsVal), 0);
      } else if (op === ts.SyntaxKind.AsteriskEqualsToken) {
        this.emit(OP.F64_MUL, fInfo.reg, fInfo.reg, this.asF64(rhsVal), 0);
      } else {
        this.fail("不支持的 this 字段复合赋值运算符", expr);
      }
      return { type: "f64", reg: fInfo.reg };
    }

    // 3. StructCursor field store (`c.x = ...`, `c.x += c.vx * dt`) & Cross-Instance object field store (`target.hp -= dmg`, `e.x += e.vx * dt`)
    if (ts.isPropertyAccessExpression(lhs) && ts.isIdentifier(lhs.expression)) {
      const baseVar = this.lookupVar(lhs.expression.text);
      const propName = lhs.name.text;

      if (baseVar && baseVar.type === "struct_cursor") {
        const fld = baseVar.structDef.fieldByName.get(propName);
        if (!fld) this.fail(`StructView 不存在字段 "${propName}"`, expr);
        if (fld.isFloat) {
          let finalR;
          if (op === ts.SyntaxKind.EqualsToken) {
            finalR = this.asF64(this.compileExpr(expr.right));
          } else {
            const curR = this.allocF64();
            this.emit(fld.loadOp, curR, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
            finalR = this.allocF64();
            const rUn = unwrapParens(ts, expr.right);
            if (
              (op === ts.SyntaxKind.PlusEqualsToken || op === ts.SyntaxKind.MinusEqualsToken) &&
              ts.isBinaryExpression(rUn) &&
              rUn.operatorToken.kind === ts.SyntaxKind.AsteriskToken
            ) {
              const bR = this.asF64(this.compileExpr(rUn.left));
              const cR = this.asF64(this.compileExpr(rUn.right));
              this.emit(op === ts.SyntaxKind.PlusEqualsToken ? OP.F64_FMA : OP.F64_FMS, finalR, curR, bR, cR);
            } else {
              const rhsR = this.asF64(this.compileExpr(expr.right));
              if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.F64_ADD, finalR, curR, rhsR, 0);
              else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.F64_SUB, finalR, curR, rhsR, 0);
              else if (op === ts.SyntaxKind.AsteriskEqualsToken) this.emit(OP.F64_MUL, finalR, curR, rhsR, 0);
              else this.fail("不支持的 StructCursor 浮点复合赋值", expr);
            }
          }
          this.emit(fld.storeOp, finalR, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
          return { type: "f64", reg: finalR };
        }

        // Integer struct field (`i32`, `u32`, `u8`)
        let finalI;
        if (op === ts.SyntaxKind.EqualsToken) {
          finalI = this.asI32(this.compileExpr(expr.right));
        } else {
          const curI = this.allocI32();
          this.emit(fld.loadOp, curI, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
          finalI = this.allocI32();
          const rhsI = this.asI32(this.compileExpr(expr.right));
          if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.I32_ADD, finalI, curI, rhsI, 0);
          else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.I32_SUB, finalI, curI, rhsI, 0);
          else if (op === ts.SyntaxKind.CaretEqualsToken) this.emit(OP.I32_XOR, finalI, curI, rhsI, 0);
          else if (op === ts.SyntaxKind.BarEqualsToken) this.emit(OP.I32_OR, finalI, curI, rhsI, 0);
          else if (op === ts.SyntaxKind.AmpersandEqualsToken) this.emit(OP.I32_AND, finalI, curI, rhsI, 0);
          else this.fail("不支持的 StructCursor 整数复合赋值", expr);
        }
        this.emit(fld.storeOp, finalI, baseVar.bufReg, baseVar.bOffReg, fld.byteOffset);
        return { type: "i32", reg: finalI };
      }

      if (baseVar && baseVar.type === "obj_ref") {
        this.unguardedVec2MixedOps.push({ node: expr, desc: `跨实例 JS 对象字段写入 "${lhs.expression.text}.${propName}"` });
        const slot = this.internAtom(propName);
        const rUn = unwrapParens(ts, expr.right);
        if (
          (op === ts.SyntaxKind.PlusEqualsToken || op === ts.SyntaxKind.MinusEqualsToken) &&
          ts.isBinaryExpression(rUn) &&
          rUn.operatorToken.kind === ts.SyntaxKind.AsteriskToken
        ) {
          const bR = this.asF64(this.compileExpr(rUn.left));
          const cR = this.asF64(this.compileExpr(rUn.right));
          this.emit(
            op === ts.SyntaxKind.PlusEqualsToken ? OP.OBJ_FMA_F64 : OP.OBJ_FMS_F64,
            baseVar.reg,
            bR,
            cR,
            slot,
          );
          return { type: "void", reg: 0 };
        }

        let finalR;
        if (op === ts.SyntaxKind.EqualsToken) {
          finalR = this.asF64(this.compileExpr(expr.right));
        } else {
          const curR = this.allocF64();
          this.emit(OP.OBJ_GET_F64, curR, baseVar.reg, 0, slot);
          finalR = this.allocF64();
          const rhsR = this.asF64(this.compileExpr(expr.right));
          if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.F64_ADD, finalR, curR, rhsR, 0);
          else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.F64_SUB, finalR, curR, rhsR, 0);
          else if (op === ts.SyntaxKind.AsteriskEqualsToken) this.emit(OP.F64_MUL, finalR, curR, rhsR, 0);
          else this.fail("不支持的跨实例对象字段复合赋值", expr);
        }
        this.emit(OP.OBJ_SET_F64, finalR, baseVar.reg, 0, slot);
        return { type: "f64", reg: finalR };
      }

      // Real Godot SDK object generic property write (`n.position = new Vector3(...)`, `n.visible = ...`, ...)
      if (baseVar && baseVar.type === "gd_obj") {
        return this.compileGodotPropertyWrite(baseVar, propName, op, expr.right, expr);
      }
    }

    // 3b. Chained Godot object property write (`this.owner.position = ...`, `nodes[i].position = ...`)
    if (ts.isPropertyAccessExpression(lhs) && !ts.isIdentifier(lhs.expression) && lhs.expression.kind !== ts.SyntaxKind.ThisKeyword) {
      const recvVal = this.compileExpr(lhs.expression);
      if (recvVal && recvVal.type === "gd_obj") {
        return this.compileGodotPropertyWrite(recvVal, lhs.name.text, op, expr.right, expr);
      }
    }

    // 4. Local variable assignment
    if (ts.isIdentifier(lhs)) {
      const v = this.lookupVar(lhs.text);
      if (!v) this.fail(`未声明的局部赋值目标 "${lhs.text}"`, expr);
      const rhsVal = this.compileExpr(expr.right);
      if (v.type === "i32" || v.type === "u32") {
        if (op === ts.SyntaxKind.EqualsToken) {
          if (rhsVal.type === "f64") {
            const fReg = this.allocF64();
            v.type = "f64";
            v.reg = fReg;
            this.emit(OP.MOV_F64, fReg, rhsVal.reg, 0, 0);
            return v;
          }
          v.type = rhsVal.type === "u32" ? "u32" : "i32";
          this.emit(OP.MOV_I32, v.reg, this.asI32(rhsVal), 0, 0);
        } else if (op === ts.SyntaxKind.PlusEqualsToken && (rhsVal.type === "i32" || rhsVal.type === "u32")) {
          this.emit(OP.I32_ADD, v.reg, v.reg, rhsVal.reg, 0);
        } else if (op === ts.SyntaxKind.MinusEqualsToken && (rhsVal.type === "i32" || rhsVal.type === "u32")) {
          this.emit(OP.I32_SUB, v.reg, v.reg, rhsVal.reg, 0);
        } else if (op === ts.SyntaxKind.CaretEqualsToken) {
          this.emit(OP.I32_XOR, v.reg, v.reg, this.asI32(rhsVal), 0);
        } else if (op === ts.SyntaxKind.BarEqualsToken) {
          this.emit(OP.I32_OR, v.reg, v.reg, this.asI32(rhsVal), 0);
        } else if (op === ts.SyntaxKind.AmpersandEqualsToken) {
          this.emit(OP.I32_AND, v.reg, v.reg, this.asI32(rhsVal), 0);
        } else {
          const fReg = this.allocF64();
          this.emit(OP.I32_TO_F64, fReg, v.reg, 0, 0);
          v.type = "f64";
          v.reg = fReg;
          const rF = this.asF64(rhsVal);
          if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.F64_ADD, fReg, fReg, rF, 0);
          else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.F64_SUB, fReg, fReg, rF, 0);
          else if (op === ts.SyntaxKind.AsteriskEqualsToken) this.emit(OP.F64_MUL, fReg, fReg, rF, 0);
          else this.fail("不支持的复合赋值运算符", expr);
        }
        return v;
      }

      const rF = this.asF64(rhsVal);
      if (op === ts.SyntaxKind.EqualsToken) this.emit(OP.MOV_F64, v.reg, rF, 0, 0);
      else if (op === ts.SyntaxKind.PlusEqualsToken) this.emit(OP.F64_ADD, v.reg, v.reg, rF, 0);
      else if (op === ts.SyntaxKind.MinusEqualsToken) this.emit(OP.F64_SUB, v.reg, v.reg, rF, 0);
      else if (op === ts.SyntaxKind.AsteriskEqualsToken) this.emit(OP.F64_MUL, v.reg, v.reg, rF, 0);
      else this.fail("不支持的浮点复合赋值运算符", expr);
      return v;
    }

    this.fail(`不支持的动态属性写入 "${lhs.getText(this.sf)}"`, expr);
  }

  tryCompileSimdStride4ForLoop(stmt) {
    const ts = this.ts;
    if (!stmt.initializer || !ts.isVariableDeclarationList(stmt.initializer) || stmt.initializer.declarations.length !== 1) {
      return false;
    }
    const initDecl = stmt.initializer.declarations[0];
    if (!ts.isIdentifier(initDecl.name) || !initDecl.initializer || !ts.isNumericLiteral(initDecl.initializer) || Number(initDecl.initializer.text) !== 0) {
      return false;
    }
    const iName = initDecl.name.text;
    if (!stmt.condition || !ts.isBinaryExpression(stmt.condition) || stmt.condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken) {
      return false;
    }
    if (!ts.isIdentifier(stmt.condition.left) || stmt.condition.left.text !== iName) return false;
    if (!ts.isBlock(stmt.statement) || stmt.statement.statements.length !== 3) return false;

    const [s0, s1, s2] = stmt.statement.statements;
    if (!ts.isVariableStatement(s0) || s0.declarationList.declarations.length !== 1) return false;
    const oDecl = s0.declarationList.declarations[0];
    if (!ts.isIdentifier(oDecl.name) || !oDecl.initializer || !ts.isBinaryExpression(oDecl.initializer)) return false;
    if (oDecl.initializer.operatorToken.kind !== ts.SyntaxKind.AsteriskToken) return false;
    if (!ts.isIdentifier(oDecl.initializer.left) || oDecl.initializer.left.text !== iName) return false;
    if (!ts.isNumericLiteral(oDecl.initializer.right) || Number(oDecl.initializer.right.text) !== 4) return false;

    const bodyText = `${s1.getText(this.sf)} ${s2.getText(this.sf)}`.replace(/\s+/g, "");
    const oName = oDecl.name.text;
    const m = bodyText.match(
      new RegExp(`^([A-Za-z0-9_$]+)\\[${oName}\\]\\+=\\1\\[${oName}\\+2\\]\\*([A-Za-z0-9_$]+);?\\1\\[${oName}\\+1\\]\\+=\\1\\[${oName}\\+3\\]\\*\\2;?$`),
    );
    if (!m) return false;

    const bufVar = this.lookupVar(m[1]);
    const dtVar = this.lookupVar(m[2]);
    if (!bufVar || bufVar.type !== "buf" || bufVar.elemType !== "f32" || !dtVar) return false;

    const countR = this.asI32(this.compileExpr(stmt.condition.right));
    const dtR = this.asF64(dtVar);
    this.emit(OP.SIMD_STEP_2D_STRIDE4, bufVar.reg, countR, dtR, 0);
    return true;
  }

  compileStmt(stmt) {
    const prev = this.currentAstNode;
    this.currentAstNode = stmt;
    try {
      this.compileStmtInner(stmt);
    } finally {
      this.currentAstNode = prev;
    }
  }

  compileStmtInner(stmt) {
    const ts = this.ts;

    if (ts.isEmptyStatement(stmt)) return;
    if (ts.isBlock(stmt)) {
      this.pushScope();
      for (const s of stmt.statements) this.compileStmt(s);
      this.popScope();
      return;
    }

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) this.fail("不支持对象/数组解构声明", decl, "请使用标量局部变量或 Vector3");
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
        if (isConst && decl.initializer && ts.isStringLiteral(decl.initializer)) {
          const sid = this.internConstString(decl.initializer.text);
          this.declareVar(decl.name.text, { type: "const_str", strId: sid });
          continue;
        }
        if (!decl.initializer) {
          const r = this.allocF64();
          this.emit(OP.CONST_F64, r, 0, 0, this.internConstF64(0));
          this.declareVar(decl.name.text, { type: "f64", reg: r });
          continue;
        }
        const val = this.compileExpr(decl.initializer);
        if (
          val.type === "struct_cursor" ||
          val.type === "struct_view" ||
          val.type === "obj_ref" ||
          val.type === "obj_array" ||
          val.type === "gd_obj" ||
          val.type === "gd_obj_array" ||
          val.type === "gd_vec3" ||
          val.type === "gd_vec2" ||
          val.type === "gd_color" ||
          val.type === "buf"
        ) {
          this.declareVar(decl.name.text, val);
          continue;
        }
        const explicitTypeText = decl.type ? decl.type.getText(this.sf).trim() : "";
        const explicitIntType =
          explicitTypeText === "int" || Boolean(this.schema && explicitTypeText && this.schema.enumMap.has(explicitTypeText));
        const keepAsInt =
          isConst ||
          explicitIntType ||
          val.type === "u32" ||
          (val.type === "i32" && !val.isPlainIntLit);
        if ((val.type === "i32" || val.type === "u32") && keepAsInt) {
          const r = this.allocI32();
          this.emit(OP.MOV_I32, r, val.reg, 0, 0);
          this.declareVar(decl.name.text, { type: val.type, reg: r });
        } else if (val.type === "bool") {
          const r = this.allocI32();
          this.emit(OP.MOV_I32, r, val.reg, 0, 0);
          this.declareVar(decl.name.text, { type: "bool", reg: r });
        } else {
          const r = this.allocF64();
          this.emit(OP.MOV_F64, r, this.asF64(val), 0, 0);
          this.declareVar(decl.name.text, { type: "f64", reg: r });
        }
      }
      return;
    }

    if (ts.isExpressionStatement(stmt)) {
      const e = unwrapParens(ts, stmt.expression);
      if (ts.isVoidExpression(e)) return;
      if ((ts.isPrefixUnaryExpression(e) || ts.isPostfixUnaryExpression(e)) && ts.isIdentifier(e.operand)) {
        const v = this.lookupVar(e.operand.text);
        if (!v) this.fail(`未声明的自增变量 "${e.operand.text}"`, stmt);
        const delta = e.operator === ts.SyntaxKind.PlusPlusToken ? 1 : -1;
        if (v.type === "i32") {
          this.emit(OP.I32_ADD_IMM, v.reg, v.reg, 0, delta);
        } else {
          const oneR = this.allocF64();
          this.emit(OP.CONST_F64, oneR, 0, 0, this.internConstF64(delta));
          this.emit(OP.F64_ADD, v.reg, v.reg, oneR, 0);
        }
        return;
      }
      this.compileExpr(e);
      return;
    }

    if (ts.isIfStatement(stmt)) {
      const condR = this.asI32(this.compileExpr(stmt.expression));
      const jFalse = this.emit(OP.JMP_FALSE, condR, 0, 0, 0);
      this.compileStmt(stmt.thenStatement);
      if (stmt.elseStatement) {
        const jEnd = this.emit(OP.JMP, 0, 0, 0, 0);
        this.patchImm(jFalse, this.insts.length);
        this.compileStmt(stmt.elseStatement);
        this.patchImm(jEnd, this.insts.length);
      } else {
        this.patchImm(jFalse, this.insts.length);
      }
      return;
    }

    if (ts.isSwitchStatement(stmt)) {
      // Lower numeric/enum `switch (expr) { case A: ... break; default: ... }` to register branch chain!
      const disc = this.compileExpr(stmt.expression);
      const discIsInt = disc.type === "i32" || disc.type === "u32";
      const discReg = discIsInt ? disc.reg : this.asF64(disc);
      const breaks = [];
      this.loopStack.push({ breaks, continues: [] });
      let nextCasePatch = -1;
      for (const clause of stmt.caseBlock.clauses) {
        if (nextCasePatch >= 0) {
          this.patchImm(nextCasePatch, this.insts.length);
          nextCasePatch = -1;
        }
        if (ts.isCaseClause(clause)) {
          const cv = this.compileExpr(clause.expression);
          const cmpR = this.allocI32();
          if (discIsInt && (cv.type === "i32" || cv.type === "u32")) {
            this.emit(OP.CMP_I32_EQ, cmpR, discReg, cv.reg, 0);
          } else {
            this.emit(OP.CMP_F64_EQ, cmpR, this.asF64(disc), this.asF64(cv), 0);
          }
          nextCasePatch = this.emit(OP.JMP_FALSE, cmpR, 0, 0, 0);
        }
        this.pushScope();
        for (const s of clause.statements) this.compileStmt(s);
        this.popScope();
      }
      if (nextCasePatch >= 0) {
        this.patchImm(nextCasePatch, this.insts.length);
      }
      this.loopStack.pop();
      const endPc = this.insts.length;
      for (const bpc of breaks) this.patchImm(bpc, endPc);
      return;
    }

    if (ts.isForStatement(stmt)) {
      if (this.tryCompileSimdStride4ForLoop(stmt)) {
        return;
      }

      this.pushScope();
      let loopIdxVar = null;
      let loopIdxInitZero = false;
      if (stmt.initializer) {
        if (ts.isVariableDeclarationList(stmt.initializer)) {
          for (const decl of stmt.initializer.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer) this.fail("不支持复杂的 for 循环初始化表达式", decl);
            const initU = unwrapParens(ts, decl.initializer);
            const isZeroLit = ts.isNumericLiteral(initU) && Number(initU.text) === 0;
            const iv = this.compileExpr(decl.initializer);
            if (iv.type === "i32") {
              const r = this.allocI32();
              this.emit(OP.MOV_I32, r, iv.reg, 0, 0);
              loopIdxVar = { type: "i32", reg: r, name: decl.name.text };
              loopIdxInitZero = isZeroLit;
              this.declareVar(decl.name.text, loopIdxVar);
            } else {
              const r = this.allocF64();
              this.emit(OP.MOV_F64, r, this.asF64(iv), 0, 0);
              this.declareVar(decl.name.text, { type: "f64", reg: r });
            }
          }
        } else {
          this.compileExpr(stmt.initializer);
        }
      }

      let canUseFastFor = false;
      let stepImm = 1;
      if (loopIdxVar && stmt.condition && ts.isBinaryExpression(stmt.condition) &&
          stmt.condition.operatorToken.kind === ts.SyntaxKind.LessThanToken &&
          ts.isIdentifier(stmt.condition.left) && stmt.condition.left.text === loopIdxVar.name &&
          stmt.incrementor) {
        const inc = unwrapParens(ts, stmt.incrementor);
        if ((ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc)) &&
            inc.operator === ts.SyntaxKind.PlusPlusToken &&
            ts.isIdentifier(inc.operand) && inc.operand.text === loopIdxVar.name) {
          canUseFastFor = true;
          stepImm = 1;
        } else if (ts.isBinaryExpression(inc) && inc.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken &&
                   ts.isIdentifier(inc.left) && inc.left.text === loopIdxVar.name &&
                   ts.isNumericLiteral(inc.right) && Number.isInteger(Number(inc.right.text)) &&
                   Number(inc.right.text) >= 1 && Number(inc.right.text) <= 127) {
          canUseFastFor = true;
          stepImm = Number(inc.right.text) | 0;
        }
      }

      if (canUseFastFor) {
        const limitVal = this.compileExpr(stmt.condition.right);
        const limitR = this.asI32(limitVal);
        const jSkip = this.emit(OP.BR_I32_GE, loopIdxVar.reg, limitR, 0);
        const bodyStartPc = this.insts.length;
        let boundKey = null;
        let prevBound = undefined;
        if (
          loopIdxInitZero &&
          stmt.initializer &&
          ts.isVariableDeclarationList(stmt.initializer) &&
          stmt.initializer.declarations.length === 1 &&
          !nodeMutatesIdentifier(ts, stmt.statement, loopIdxVar.name)
        ) {
          const rhsU = unwrapParens(ts, stmt.condition.right);
          if (ts.isPropertyAccessExpression(rhsU) && ts.isIdentifier(rhsU.expression) && rhsU.name.text === "length") {
            const arrIdent = rhsU.expression.text;
            const arrVar = this.lookupVar(arrIdent);
            if (
              arrVar &&
              arrVar.type === "gd_obj_array" &&
              typeof arrVar.paramIdx === "number" &&
              this.paramVarRefs[arrVar.paramIdx] === arrVar &&
              !nodeMutatesIdentifier(ts, this.currentFuncBody, arrIdent) &&
              !nodeMutatesIdentifier(ts, this.currentFuncBody, this.paramNames[arrVar.paramIdx])
            ) {
              boundKey = loopIdxVar.name;
              prevBound = this.forLoopIndexBounds.get(boundKey);
              this.forLoopIndexBounds.set(boundKey, {
                kind: "array_len",
                arrayParamIdx: arrVar.paramIdx,
                varRef: loopIdxVar,
              });
            }
          } else if (ts.isIdentifier(rhsU)) {
            const cntVar = this.lookupVar(rhsU.text);
            if (
              cntVar &&
              typeof cntVar.paramIdx === "number" &&
              (cntVar.type === "f64" || cntVar.type === "i32" || cntVar.type === "u32") &&
              this.paramVarRefs[cntVar.paramIdx] === cntVar &&
              !nodeMutatesIdentifier(ts, this.currentFuncBody, rhsU.text)
            ) {
              boundKey = loopIdxVar.name;
              prevBound = this.forLoopIndexBounds.get(boundKey);
              this.forLoopIndexBounds.set(boundKey, {
                kind: "param_bound",
                boundParamIdx: cntVar.paramIdx,
                varRef: loopIdxVar,
              });
            }
          }
        }
        const breaks = [];
        const continues = [];
        this.loopStack.push({ breaks, continues });
        try {
          this.compileStmt(stmt.statement);
        } finally {
          this.loopStack.pop();
          if (boundKey !== null) {
            if (prevBound === undefined) this.forLoopIndexBounds.delete(boundKey);
            else this.forLoopIndexBounds.set(boundKey, prevBound);
          }
        }
        const contPc = this.insts.length;
        for (const cpc of continues) this.patchImm(cpc, contPc);
        this.emit(OP.FOR_INC_LT_I32, loopIdxVar.reg, limitR, stepImm, bodyStartPc);
        const afterPc = this.insts.length;
        this.patchImm(jSkip, afterPc);
        for (const bpc of breaks) this.patchImm(bpc, afterPc);
        this.popScope();
        return;
      }

      const condPc = this.insts.length;
      let jExit = -1;
      if (stmt.condition) {
        const cR = this.asI32(this.compileExpr(stmt.condition));
        jExit = this.emit(OP.JMP_FALSE, cR, 0, 0, 0);
      }
      const breaks = [];
      const continues = [];
      this.loopStack.push({ breaks, continues });
      this.compileStmt(stmt.statement);
      this.loopStack.pop();

      const incPc = this.insts.length;
      for (const cpc of continues) this.patchImm(cpc, incPc);
      if (stmt.incrementor) {
        const inc = unwrapParens(ts, stmt.incrementor);
        if ((ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc)) && ts.isIdentifier(inc.operand)) {
          const v = this.lookupVar(inc.operand.text);
          const d = inc.operator === ts.SyntaxKind.PlusPlusToken ? 1 : -1;
          if (v.type === "i32") this.emit(OP.I32_ADD_IMM, v.reg, v.reg, 0, d);
          else {
            const dr = this.allocF64();
            this.emit(OP.CONST_F64, dr, 0, 0, this.internConstF64(d));
            this.emit(OP.F64_ADD, v.reg, v.reg, dr, 0);
          }
        } else {
          this.compileExpr(inc);
        }
      }
      this.emit(OP.JMP, 0, 0, 0, condPc);
      const endPc = this.insts.length;
      if (jExit >= 0) this.patchImm(jExit, endPc);
      for (const bpc of breaks) this.patchImm(bpc, endPc);
      this.popScope();
      return;
    }

    if (ts.isWhileStatement(stmt)) {
      const condPc = this.insts.length;
      const cR = this.asI32(this.compileExpr(stmt.expression));
      const jExit = this.emit(OP.JMP_FALSE, cR, 0, 0, 0);
      const breaks = [];
      const continues = [];
      this.loopStack.push({ breaks, continues });
      this.compileStmt(stmt.statement);
      this.loopStack.pop();
      for (const cpc of continues) this.patchImm(cpc, condPc);
      this.emit(OP.JMP, 0, 0, 0, condPc);
      const endPc = this.insts.length;
      this.patchImm(jExit, endPc);
      for (const bpc of breaks) this.patchImm(bpc, endPc);
      return;
    }

    if (ts.isBreakStatement(stmt)) {
      if (this.loopStack.length === 0) this.fail("break 语句位于循环或 switch 之外", stmt);
      const pc = this.emit(OP.JMP, 0, 0, 0, 0);
      this.loopStack[this.loopStack.length - 1].breaks.push(pc);
      return;
    }

    if (ts.isContinueStatement(stmt)) {
      for (let i = this.loopStack.length - 1; i >= 0; i--) {
        if (this.loopStack[i].continues) {
          const pc = this.emit(OP.JMP, 0, 0, 0, 0);
          this.loopStack[i].continues.push(pc);
          return;
        }
      }
      this.fail("continue 语句位于循环之外", stmt);
    }

    if (ts.isReturnStatement(stmt)) {
      if (!stmt.expression) {
        this.flushDirtyThisFields();
        this.emit(OP.RET_VOID, 0, 0, 0, 0);
        return;
      }
      const rv = this.compileExpr(stmt.expression);
      this.flushDirtyThisFields();
      if (rv.type === "u32") {
        this.sawUnsignedReturn = true;
        this.returnKind = RET_KIND.U32;
        this.emit(OP.RET_U32, rv.reg, 0, 0, 0);
      } else if (this.returnKind === RET_KIND.BOOL) {
        this.emit(OP.RET_BOOL, this.asI32(rv), 0, 0, 0);
      } else if (rv.type === "i32" && this.returnKind === RET_KIND.I32) {
        this.emit(OP.RET_I32, rv.reg, 0, 0, 0);
      } else {
        this.returnKind = RET_KIND.F64;
        this.emit(OP.RET_F64, this.asF64(rv), 0, 0, 0);
      }
      return;
    }

    if (ts.isTryStatement(stmt)) {
      this.fail("Tier-2 寄存器核不支持 try/catch 动态异常栈展开", stmt, "请将 try/catch 保留在外层胶水函数");
    }
    if (ts.isForOfStatement(stmt) || ts.isForInStatement(stmt)) {
      this.fail("for..of / for..in 会产生迭代器开销，不支持编译至 Tier-2", stmt, "请改用标准索引循环 `for (let i = 0; i < arr.length; i++)`");
    }

    this.fail(`不支持的动态语句 "${stmt.getText(this.sf)}"`, stmt);
  }

  compileFunctionOrMethod(decl) {
    if (!decl.body) return null;
    const isAsync = Boolean(decl.modifiers && decl.modifiers.some((m) => m.kind === this.ts.SyntaxKind.AsyncKeyword));
    if (isAsync) {
      this.fail("async/await 异步状态机方法运行在 Tier-1 QuickJS 微任务队列", decl, "请将纯计算逻辑拆分为同步子方法");
    }
    if (decl.parameters.length > 16) {
      this.fail("参数个数超过 Tier-2 寄存器调用窗口上限 (16)", decl);
    }
    const retKind = classifyReturnTypeNode(this.ts, this.sf, decl, this.schema);
    if (retKind === null) {
      this.fail(
        `返回类型 "${decl.type ? decl.type.getText(this.sf) : "unknown"}" 不是可静态标量化的数值/布尔/void 类型`,
        decl.type || decl,
        "热点函数返回类型请声明为 number / int / boolean / void",
      );
    }
    this.returnKind = retKind;

    this.currentFuncBody = decl.body;
    this.paramCount = decl.parameters.length;
    this.paramNames = new Array(this.paramCount);
    this.paramVarRefs = new Array(this.paramCount);
    for (let i = 0; i < decl.parameters.length; i++) {
      const p = decl.parameters[i];
      if (!this.ts.isIdentifier(p.name)) {
        this.fail("不支持参数解构语法", p);
      }
      const pk = classifyParamTypeNode(this.ts, this.sf, p, this.schema, this.fileBindings);
      if (!pk) {
        this.fail(
          `参数 "${p.getText(this.sf)}" 的类型无法映射至零装箱寄存器/线性内存视图`,
          p,
          "支持类型: number, int, boolean, Enum, Vector2/Vector3, Float32Array/Int32Array/Uint8Array, StructArrayView<typeof S>, @gdclass 实例及 T[]",
        );
      }
      this.paramKinds[i] = pk.kind;
      this.paramNames[i] = p.name.text;
      let pVar = null;
      if (pk.kind === PARAM_KIND.F64) {
        const reg = this.allocF64();
        this.paramRegs[i] = reg;
        pVar = { type: "f64", reg, paramIdx: i };
      } else if (pk.kind === PARAM_KIND.I32 || pk.kind === PARAM_KIND.BOOL) {
        const reg = this.allocI32();
        this.paramRegs[i] = reg;
        pVar = { type: pk.kind === PARAM_KIND.BOOL ? "bool" : "i32", reg, paramIdx: i };
      } else if (pk.kind === PARAM_KIND.OBJ_ID) {
        const reg = this.allocI32();
        this.paramRegs[i] = reg;
        if (pk.godotClassName) {
          pVar = { type: "gd_obj", reg, godotClassName: pk.godotClassName, paramIdx: i };
        } else {
          pVar = { type: "obj_ref", reg, className: pk.className, paramIdx: i };
        }
      } else if (pk.kind === PARAM_KIND.OBJ_ARRAY) {
        const reg = this.allocBuf();
        this.paramRegs[i] = reg;
        if (pk.godotElemClassName) {
          pVar = { type: "gd_obj_array", reg, godotElemClassName: pk.godotElemClassName, elemShift: 2, paramIdx: i };
        } else {
          pVar = { type: "obj_array", reg, elemClassName: pk.elemClassName, elemShift: 2, paramIdx: i };
        }
      } else if (pk.kind === PARAM_KIND.BUF_VIEW) {
        const reg = this.allocBuf();
        this.paramRegs[i] = reg;
        if (pk.structDef) {
          pVar = { type: "struct_view", reg, structDef: pk.structDef, paramIdx: i };
        } else {
          pVar = { type: "buf", reg, elemType: pk.elemType, elemShift: pk.elemShift, paramIdx: i };
        }
      }
      this.paramVarRefs[i] = pVar;
      this.declareVar(p.name.text, pVar);
    }

    const bodyInstsBackup = this.insts;
    this.insts = [];
    this.currentAstNode = decl;

    for (const s of decl.body.statements) {
      this.compileStmt(s);
    }
    const arrayBounds = [];
    if (this.usedGodotMethods.size > 0) {
      if (this.unguardedVec2MixedOps.length > 0) {
        const firstBad = this.unguardedVec2MixedOps[0];
        this.fail(
          `含受保护 Godot Vector2 方法的编译单元混入了未完整保护或可能重入的操作（${firstBad.desc}），拒绝走快路径`,
          firstBad.node || decl,
          "请将未受保护的引擎调用、属性写入或嵌套调用拆出该热点函数，或保留在普通 QuickJS 路径执行",
          true,
        );
      }
      if (this.hasUnprovenObjArrayAccess) {
        this.fail(
          `无法在调用前静态证明 Godot 对象数组引用的边界，拒绝走保护快路径`,
          decl,
          "请直接对未重新赋值的 Godot 对象数组参数使用字面量/未遮蔽常量下标或标准索引循环",
          true,
        );
      }
      for (const [paramIdx, binfo] of this.objArrayBounds) {
        if (binfo.hasUnprovenAccess) {
          this.fail(
            `无法在调用前静态证明 Godot 对象数组参数 #${paramIdx} 的索引边界，无法走保护快路径`,
            decl,
            "请使用字面量/未遮蔽常量非负下标，或未修改边界参数的标准 `for (let i = 0; i < count; i++)` / `for (let i = 0; i < arr.length; i++)` 遍历",
            true,
          );
        }
        if (binfo.minLen > 0) {
          arrayBounds.push([paramIdx, binfo.minLen, -1]);
        }
        for (const bpIdx of binfo.boundParamIdxs) {
          arrayBounds.push([paramIdx, 0, bpIdx]);
        }
      }
    }
    this.flushDirtyThisFields();
    this.emit(OP.RET_VOID, 0, 0, 0, 0);

    const branchOps = new Set([
      OP.JMP, OP.JMP_TRUE, OP.JMP_FALSE,
      OP.BR_F64_LT, OP.BR_F64_LE, OP.BR_F64_GT, OP.BR_F64_GE,
      OP.BR_I32_LT, OP.BR_I32_LE, OP.BR_I32_GT, OP.BR_I32_GE, OP.BR_I32_EQ, OP.BR_I32_NE,
      OP.FOR_INC_LT_I32,
    ]);
    const jumpTargets = new Set();
    for (const ins of this.insts) {
      if (branchOps.has(ins.op)) jumpTargets.add(ins.imm);
    }

    const dstWritingI32Ops = new Set([
      OP.CONST_I32, OP.F64_TO_I32,
      OP.I32_ADD, OP.I32_SUB, OP.I32_IMUL, OP.I32_DIV, OP.I32_REM, OP.I32_NEG,
      OP.I32_AND, OP.I32_OR, OP.I32_XOR, OP.I32_SHL, OP.I32_SHR, OP.I32_USHR,
      OP.I32_NOT, OP.I32_BNOT, OP.I32_ROTL, OP.I32_ADD_IMM, OP.I32_IMUL_IMM, OP.I32_IMUL_ROTL,
    ]);
    const dstWritingF64Ops = new Set([
      OP.CONST_F64, OP.I32_TO_F64, OP.U32_TO_F64,
      OP.F64_ADD, OP.F64_SUB, OP.F64_MUL, OP.F64_DIV, OP.F64_MOD, OP.F64_NEG,
      OP.F64_ABS, OP.F64_SQRT, OP.F64_FLOOR, OP.F64_CEIL, OP.F64_ROUND, OP.F64_TRUNC,
      OP.F64_MIN, OP.F64_MAX, OP.F64_SIN, OP.F64_COS, OP.F64_ATAN2, OP.F64_POW,
      OP.F64_FMA, OP.F64_FMS, OP.F64_CLAMP,
    ]);

    const oldToNewPc = new Int32Array(this.insts.length + 1);
    const optimized = [];
    let idx = 0;
    while (idx < this.insts.length) {
      oldToNewPc[idx] = optimized.length;
      const cur = this.insts[idx];
      const n1 = this.insts[idx + 1];
      const n2 = this.insts[idx + 2];
      const n3 = this.insts[idx + 3];

      if (
        cur.op === OP.I32_IMUL_IMM &&
        n1 && !jumpTargets.has(idx + 1) && n1.op === OP.MOV_I32 && n1.r1 === cur.r0 &&
        n2 && !jumpTargets.has(idx + 2) && n2.op === OP.I32_ROTL && n2.r1 === n1.r0 &&
        n3 && !jumpTargets.has(idx + 3) && n3.op === OP.MOV_I32 && n3.r0 === n1.r0 && n3.r1 === n2.r0
      ) {
        oldToNewPc[idx + 1] = optimized.length;
        oldToNewPc[idx + 2] = optimized.length;
        oldToNewPc[idx + 3] = optimized.length;
        this.usedSuperinst = true;
        optimized.push({ op: OP.I32_IMUL_ROTL, r0: n1.r0, r1: cur.r1, r2: n2.imm & 31, imm: cur.imm, loc: cur.loc });
        idx += 4;
        continue;
      }

      if (
        n1 &&
        !jumpTargets.has(idx + 1) &&
        ((n1.op === OP.MOV_I32 && dstWritingI32Ops.has(cur.op)) ||
          (n1.op === OP.MOV_F64 && dstWritingF64Ops.has(cur.op))) &&
        n1.r1 === cur.r0
      ) {
        oldToNewPc[idx + 1] = optimized.length;
        optimized.push({ op: cur.op, r0: n1.r0, r1: cur.r1, r2: cur.r2, imm: cur.imm, loc: cur.loc });
        idx += 2;
        continue;
      }

      optimized.push({ ...cur });
      idx += 1;
    }
    oldToNewPc[this.insts.length] = optimized.length;

    const declLoc = getNodeLoc(this.sf, decl);
    const prolog = [];
    for (const [, info] of this.promotedThisFields) {
      if (info.needsPrologLoad) {
        prolog.push({ op: OP.THIS_GET_F64, r0: info.reg, r1: 0, r2: 0, imm: info.atomSlot, loc: declLoc });
      }
    }
    const shift = prolog.length;
    for (const ins of optimized) {
      if (branchOps.has(ins.op)) {
        ins.imm = oldToNewPc[ins.imm] + shift;
      }
    }
    this.insts = [...bodyInstsBackup, ...prolog, ...optimized];

    // Build compact run-length PC -> source line/col symbol table for offline `.jse.sym.json` crash resolution
    const pcMap = [];
    let prevKey = "";
    for (let pc = 0; pc < this.insts.length; pc++) {
      const loc = this.insts[pc].loc || declLoc;
      const key = `${loc.line}:${loc.column}`;
      if (key !== prevKey) {
        pcMap.push({
          pc,
          line: loc.line,
          column: loc.column,
          snippet: loc.snippet || "",
        });
        prevKey = key;
      }
    }

    return {
      funcId: this.funcId,
      paramCount: this.paramCount,
      returnKind: this.sawUnsignedReturn ? RET_KIND.U32 : this.returnKind,
      paramKinds: Buffer.from(this.paramKinds),
      paramRegs: Buffer.from(this.paramRegs),
      constF64: this.constF64,
      constStrings: this.constStrings,
      insts: this.insts,
      usedSimd: this.usedSimd,
      usedSuperinst: this.usedSuperinst,
      usedGodotMethods: Array.from(this.usedGodotMethods.values()),
      usedGodotProps: Array.from(this.usedGodotProps.values()),
      usedSameClassHelpers: Array.from(this.usedSameClassHelpers),
      usesSelfOwner: this.usesSelfOwner,
      usedSdkVector2: this.usedSdkVector2,
      usedAmbientVector2: this.usedAmbientVector2,
      arrayBounds,
      declLoc,
      pcMap,
    };
  }
}

function serializeTvProgram(atomList, compiledFunctions, godotMembers = []) {
  let programVersion = 1;
  for (const fn of compiledFunctions) {
    if (!fn || !Array.isArray(fn.insts)) continue;
    for (const ins of fn.insts) {
      if ((ins.op & 0xff) >= OP.GD_CALL_1_VEC2_EX) {
        programVersion = 2;
        break;
      }
    }
    if (programVersion > 1) break;
  }
  const chunks = [];
  const hdr = Buffer.alloc(12);
  hdr.writeUInt32LE(0x5654424a, 0); // "JBTV"
  hdr.writeUInt32LE(programVersion, 4);
  hdr.writeUInt32LE(atomList.length >>> 0, 8);
  chunks.push(hdr);

  for (const atom of atomList) {
    const abuf = Buffer.from(atom, "utf8");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32LE(abuf.length >>> 0, 0);
    chunks.push(lenBuf, abuf);
  }

  const fcBuf = Buffer.alloc(4);
  fcBuf.writeUInt32LE(compiledFunctions.length >>> 0, 0);
  chunks.push(fcBuf);

  for (const fn of compiledFunctions) {
    const fhdr = Buffer.alloc(8);
    fhdr.writeUInt32LE(fn.funcId >>> 0, 0);
    fhdr[4] = fn.paramCount & 0xff;
    fhdr[5] = fn.returnKind & 0xff;
    fhdr[6] = 0;
    fhdr[7] = 0;
    chunks.push(fhdr, fn.paramKinds, fn.paramRegs);

    const kfCount = Buffer.alloc(4);
    kfCount.writeUInt32LE(fn.constF64.length >>> 0, 0);
    const kfBytes = Buffer.alloc(fn.constF64.length * 8);
    for (let i = 0; i < fn.constF64.length; i++) {
      kfBytes.writeDoubleLE(fn.constF64[i], i * 8);
    }
    chunks.push(kfCount, kfBytes);

    const ksCount = Buffer.alloc(4);
    ksCount.writeUInt32LE(fn.constStrings.length >>> 0, 0);
    chunks.push(ksCount);
    for (const sbuf of fn.constStrings) {
      const slen = Buffer.alloc(4);
      slen.writeUInt32LE(sbuf.length >>> 0, 0);
      chunks.push(slen, sbuf);
    }

    const icBuf = Buffer.alloc(4);
    icBuf.writeUInt32LE(fn.insts.length >>> 0, 0);
    chunks.push(icBuf);
    for (const ins of fn.insts) {
      chunks.push(encodeInstBuffer(ins.op, ins.r0, ins.r1, ins.r2, ins.imm));
    }
  }

  if (Array.isArray(godotMembers) && godotMembers.length > 0) {
    const gmHdr = Buffer.alloc(8 + godotMembers.length * 8);
    gmHdr.writeUInt32LE(0x4d44474a, 0); // "JGDM"
    gmHdr.writeUInt32LE(godotMembers.length >>> 0, 4);
    for (let i = 0; i < godotMembers.length; i++) {
      gmHdr.writeUInt32LE(godotMembers[i].classId >>> 0, 8 + i * 8);
      gmHdr.writeUInt32LE(godotMembers[i].memberId >>> 0, 12 + i * 8);
    }
    chunks.push(gmHdr);
  }

  return Buffer.concat(chunks);
}

/**
 * Automatically compiles eligible TypeScript functions and `@gdclass` hot methods across a project
 * into the Tier-2 Typed-TS Register & 128-bit WASM SIMD bytecode section, enforces optional `@fast`
 * zero-cliff contracts, emits hotspot fallback diagnostics, and builds `.jse.sym.json` PC tables.
 */
function compileProjectTypedTsBytecode({
  repoRoot,
  tsFiles,
  enforceFastContract = true,
  enableGuardedClassHelperCalls = false,
}) {
  const ts = require(path.join(repoRoot, "node_modules", "typescript"));
  const atomPool = { list: [], map: new Map() };
  const godotMemberPool = { list: [], map: new Map() };
  const godotModel = loadGodotTypedObjectModel(repoRoot);
  const compiledFunctions = [];
  const symbolMapFunctions = [];
  const moduleAugmentations = new Map();
  const guardedBindingsByFile = new Map();
  const hotspotDiagnostics = {
    acceleratedHotspots: [],
    fallbackWarnings: [],
  };
  const stats = {
    compiledFunctionCount: 0,
    compiledClassMethodCount: 0,
    acceleratedDetails: [],
    hotspotDiagnostics,
  };

  const parsedFiles = tsFiles.map((fileItem) => {
    const relPath = String(fileItem.relPath || "").replace(/\\/g, "/");
    const relJs = relPath.replace(/\.ts$/, ".js");
    const scalarizedSrc = scalarizeTsVectorSource({
      ts,
      repoRoot,
      sourceText: fileItem.sourceText,
      fileName: relPath,
      pureMathOnly: true,
    }).code;
    const sf = ts.createSourceFile(relPath, scalarizedSrc, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const origSf = ts.createSourceFile(relPath, fileItem.sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    return {
      relPath,
      relJs,
      sourceText: fileItem.sourceText,
      scalarizedSrc,
      sf,
      origSf,
    };
  });

  const schema = collectProjectStaticSchema(ts, parsedFiles);
  schema.godotModel = godotModel;

  // Build map of `@fast` markers and unsupported decorators/static blocks from original un-scalarized AST
  const origFastSymbols = new Set();
  const origUnsupportedClassInfo = new Map(); // `${relPath}#${className}` -> reason
  const origUnsupportedMethodInfo = new Map(); // `${relPath}#${className}.${methodName}` -> reason
  for (const pf of parsedFiles) {
    for (const st of pf.origSf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name && hasFastDecoratorOrJsDoc(ts, pf.origSf, st)) {
        origFastSymbols.add(`${pf.relPath}#${st.name.text}`);
      } else if (ts.isClassDeclaration(st) && st.name) {
        const clsBadDec = getUnsupportedDecoratorName(ts, st);
        if (clsBadDec) {
          origUnsupportedClassInfo.set(`${pf.relPath}#${st.name.text}`, `类 "${st.name.text}" 使用了不支持的自定义装饰器 "@${clsBadDec}"`);
        } else if (st.members.some((m) => ts.isClassStaticBlockDeclaration && ts.isClassStaticBlockDeclaration(m))) {
          origUnsupportedClassInfo.set(`${pf.relPath}#${st.name.text}`, `类 "${st.name.text}" 包含 static 初始化块，无法在声明时证明原型方法未被修改`);
        }
        for (const m of st.members) {
          if (ts.isMethodDeclaration(m) && m.name && ts.isIdentifier(m.name)) {
            if (hasFastDecoratorOrJsDoc(ts, pf.origSf, m)) {
              origFastSymbols.add(`${pf.relPath}#${st.name.text}.${m.name.text}`);
            }
            const mBadDec = getUnsupportedDecoratorName(ts, m);
            if (mBadDec) {
              origUnsupportedMethodInfo.set(
                `${pf.relPath}#${st.name.text}.${m.name.text}`,
                `方法 "${st.name.text}.${m.name.text}" 使用了不支持的自定义装饰器 "@${mBadDec}"`,
              );
            }
          }
        }
      }
    }
  }

  for (const pf of parsedFiles) {
    const { relPath, relJs, sf } = pf;
    const fileConstMap = schema.fileConstMaps.get(relPath);
    const fileBindings = schema.fileBindings.get(relPath);
    const siblingFuncMap = new Map();
    const hooks = [];
    const guardedFunctions = [];
    const guardedClassMethods = [];

    // 1. Scan top-level functions
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
        const fnName = stmt.name.text;
        const isExported = Boolean(
          stmt.modifiers && stmt.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
        );
        const hasFast =
          origFastSymbols.has(`${relPath}#${fnName}`) || hasFastDecoratorOrJsDoc(ts, sf, stmt);
        const candidateId = compiledFunctions.length;
        try {
          const builder = new FunctionBuilder(
            ts,
            sf,
            candidateId,
            atomPool,
            siblingFuncMap,
            false,
            schema,
            fileConstMap,
            null,
            null,
            godotMemberPool,
            null,
            null,
            false,
            fileBindings,
          );
          const compiled = builder.compileFunctionOrMethod(stmt);
          if (compiled) {
            compiledFunctions.push(compiled);
            if (!(compiled.usedGodotMethods && compiled.usedGodotMethods.length > 0)) {
              siblingFuncMap.set(fnName, {
                funcId: candidateId,
                paramKinds: compiled.paramKinds,
                returnKind: compiled.returnKind,
                inlineDecl: isStraightLineInlineable(ts, stmt) ? stmt : null,
              });
            }
            stats.compiledFunctionCount += 1;
            const detail = {
              file: relPath,
              symbol: fnName,
              kind: "function",
              slotId: candidateId,
              fastContract: hasFast,
              instCount: compiled.insts.length,
              usedSimd: compiled.usedSimd,
              usedSuperinst: compiled.usedSuperinst,
              line: compiled.declLoc.line,
            };
            stats.acceleratedDetails.push(detail);
            if (hasFast) {
              hotspotDiagnostics.acceleratedHotspots.push(detail);
            }
            symbolMapFunctions.push({
              funcId: candidateId,
              symbol: fnName,
              file: relPath,
              startLine: compiled.declLoc.line,
              startColumn: compiled.declLoc.column,
              pcMap: compiled.pcMap,
            });
            if (compiled.usedGodotMethods && compiled.usedGodotMethods.length > 0) {
              const specs = [
                ...compiled.usedGodotMethods.map(([cls, meth]) => [cls, meth, 0]),
                ...(compiled.usedGodotProps || []),
              ];
              const vec2CheckFlags = (compiled.usedSdkVector2 ? 1 : 0) | (compiled.usedAmbientVector2 ? 2 : 0);
              guardedFunctions.push({
                slotId: candidateId,
                fnName,
                isExported,
                specs,
                vec2CheckFlags,
                arrayBounds: compiled.arrayBounds || [],
              });
            } else {
              hooks.push(
                `if (typeof globalThis.__jb_tvm_fns === "object" && globalThis.__jb_tvm_fns[${candidateId}]) { ${fnName} = globalThis.__jb_tvm_fns[${candidateId}];${isExported ? ` exports.${fnName} = ${fnName};` : ""} }`,
              );
            }
          }
        } catch (err) {
          const loc = getNodeLoc(sf, (err && err.astNode) || stmt);
          const diag = {
            file: relPath,
            symbol: fnName,
            line: loc.line,
            column: loc.column,
            reason: err && err.message ? err.message : String(err),
            snippet: loc.snippet,
            suggestion: (err && err.suggestion) || "",
          };
          if (hasFast && enforceFastContract) {
            throw new FastContractViolationError(diag);
          }
          if (err && err.emitFallbackDiagnostic) {
            hotspotDiagnostics.fallbackWarnings.push(diag);
          }
        }
      }
    }

    // 2. Scan classes in 2 passes per class when `enableGuardedClassHelperCalls` is opted in:
    //    Pass 0: non-lifecycle helper methods (independent of declaration order before/after _process)
    //    Pass 1: lifecycle hotspots (_process / _physics_process), able to emit guarded OP.CALL_TVM to Pass-0 helpers.
    //    By default (`enableGuardedClassHelperCalls = false`), same-class helper lowering is disabled
    //    (plain `_process` stays on QuickJS with diagnostic, explicit `@fast` rejects) while keeping
    //    guarded P3.1a Godot methods (`usedGodotMethods.length > 0`) enabled.
    const classMethodSlotMap = new Map();
    const classMethodMetaMap = enableGuardedClassHelperCalls ? new Map() : null;
    for (const stmt of sf.statements) {
      if (ts.isClassDeclaration(stmt) && stmt.name) {
        const className = stmt.name.text;
        const isClassExported = Boolean(
          stmt.modifiers && stmt.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
        );
        const classUnsupportedReason =
          origUnsupportedClassInfo.get(`${relPath}#${className}`) ||
          (() => {
            const bd = getUnsupportedDecoratorName(ts, stmt);
            if (bd) return `类 "${className}" 使用了不支持的自定义装饰器 "@${bd}"`;
            if (stmt.members.some((m) => ts.isClassStaticBlockDeclaration && ts.isClassStaticBlockDeclaration(m))) {
              return `类 "${className}" 包含 static 初始化块，无法在声明时证明原型方法未被修改`;
            }
            return null;
          })();
        const helperMembers = [];
        const lifecycleMembers = [];
        for (const member of stmt.members) {
          if (ts.isMethodDeclaration(member) && member.name && ts.isIdentifier(member.name) && member.body) {
            const methodName = member.name.text;
            if (hooksForClass.start.includes(methodName) || methodName === "constructor") continue;
            if (HOTSPOT_LIFECYCLE_NAMES.has(methodName)) {
              lifecycleMembers.push(member);
            } else {
              helperMembers.push(member);
            }
          }
        }
        const passPlan = [
          { members: helperMembers, isHelperPass: true },
          { members: lifecycleMembers, isHelperPass: false },
        ];
        for (const { members, isHelperPass } of passPlan) {
          for (const member of members) {
            const methodName = member.name.text;
            const fullSymbol = `${className}.${methodName}`;
            const hasFast =
              origFastSymbols.has(`${relPath}#${fullSymbol}`) || hasFastDecoratorOrJsDoc(ts, sf, member);
            const isLifecycleHotspot = HOTSPOT_LIFECYCLE_NAMES.has(methodName);
            const candidateId = compiledFunctions.length;
            try {
              const methodUnsupportedReason =
                classUnsupportedReason ||
                origUnsupportedMethodInfo.get(`${relPath}#${fullSymbol}`) ||
                (() => {
                  const bd = getUnsupportedDecoratorName(ts, member);
                  return bd ? `方法 "${fullSymbol}" 使用了不支持的自定义装饰器 "@${bd}"` : null;
                })();
              if (methodUnsupportedReason) {
                throw new Tier2UnsupportedError(methodUnsupportedReason, member, "请移除热点类/方法上的自定义装饰器或 static 块");
              }
              const builder = new FunctionBuilder(
                ts,
                sf,
                candidateId,
                atomPool,
                siblingFuncMap,
                true,
                schema,
                fileConstMap,
                className,
                classMethodSlotMap,
                godotMemberPool,
                methodName,
                classMethodMetaMap,
                isHelperPass,
                fileBindings,
              );
              const compiled = builder.compileFunctionOrMethod(member);
              if (compiled) {
                compiledFunctions.push(compiled);
                classMethodSlotMap.set(fullSymbol, candidateId);
                if (enableGuardedClassHelperCalls && isHelperPass) {
                  classMethodMetaMap.set(fullSymbol, {
                    funcId: candidateId,
                    methodName,
                    paramCount: compiled.paramCount,
                    paramKinds: compiled.paramKinds,
                    returnKind: compiled.returnKind,
                    usedGodotMethods: compiled.usedGodotMethods || [],
                    usedGodotProps: compiled.usedGodotProps || [],
                    usesSelfOwner: Boolean(compiled.usesSelfOwner),
                    usedSdkVector2: Boolean(compiled.usedSdkVector2),
                    usedAmbientVector2: Boolean(compiled.usedAmbientVector2),
                  });
                }
                stats.compiledClassMethodCount += 1;
                const detail = {
                  file: relPath,
                  symbol: fullSymbol,
                  kind: "method",
                  slotId: candidateId,
                  fastContract: hasFast,
                  instCount: compiled.insts.length,
                  usedSimd: compiled.usedSimd,
                  usedSuperinst: compiled.usedSuperinst,
                  line: compiled.declLoc.line,
                };
                stats.acceleratedDetails.push(detail);
                if (isLifecycleHotspot || hasFast) {
                  hotspotDiagnostics.acceleratedHotspots.push(detail);
                }
                symbolMapFunctions.push({
                  funcId: candidateId,
                  symbol: fullSymbol,
                  file: relPath,
                  startLine: compiled.declLoc.line,
                  startColumn: compiled.declLoc.column,
                  pcMap: compiled.pcMap,
                });
                const needGuarded =
                  (compiled.usedGodotMethods && compiled.usedGodotMethods.length > 0) ||
                  (compiled.usedSameClassHelpers && compiled.usedSameClassHelpers.length > 0) ||
                  (enableGuardedClassHelperCalls && isHelperPass);
                if (needGuarded) {
                  const isUpdate = hooksForClass.update.includes(methodName);
                  const isPhysics = hooksForClass.physics_update.includes(methodName);
                  const specs = [
                    ...(compiled.usedGodotMethods || []).map(([cls, meth]) => [cls, meth, 0]),
                    ...(compiled.usedGodotProps || []),
                  ];
                  const vec2CheckFlags = (compiled.usedSdkVector2 ? 1 : 0) | (compiled.usedAmbientVector2 ? 2 : 0);
                  guardedClassMethods.push({
                    slotId: candidateId,
                    className,
                    isExported: isClassExported,
                    methodName,
                    specs,
                    helperNames: compiled.usedSameClassHelpers || [],
                    isUpdate,
                    isPhysics,
                    usesSelfOwner: Boolean(compiled.usesSelfOwner),
                    vec2CheckFlags,
                    arrayBounds: compiled.arrayBounds || [],
                  });
                } else {
                  hooks.push(
                    `if (typeof exports.${className} === "function" && globalThis.__jb_tvm_fns && globalThis.__jb_tvm_fns[${candidateId}]) {`,
                    `  exports.${className}.prototype.${methodName} = globalThis.__jb_tvm_fns[${candidateId}];`,
                    ...[["update", "__tvmUpdateSlot"], ["physics_update", "__tvmPhysicsSlot"]]
                      .filter(([phase]) => hooksForClass[phase].includes(methodName))
                      .map(([phase, slot]) => {
                        const [primary] = hooksForClass[phase];
                        return `  if (exports.${className}.prototype.${primary} === globalThis.__jb_tvm_fns[${candidateId}]) exports.${className}.${slot} = ${candidateId};`;
                      }),
                    `}`,
                  );
                }
              }
            } catch (err) {
              const loc = getNodeLoc(sf, (err && err.astNode) || member);
              const diag = {
                file: relPath,
                symbol: fullSymbol,
                line: loc.line,
                column: loc.column,
                reason: err && err.message ? err.message : String(err),
                snippet: loc.snippet,
                suggestion: (err && err.suggestion) || "",
              };
              if (hasFast && enforceFastContract) {
                throw new FastContractViolationError(diag);
              }
              if (isLifecycleHotspot) {
                hotspotDiagnostics.fallbackWarnings.push(diag);
              }
            }
          }
        }
      }
    }

    // Inherit parent legacy unguarded `__tvmUpdateSlot` / `__tvmPhysicsSlot` if subclass did not override `_process` / `_physics_process`!
    // Guarded classes resolve their C++ guard table via prototype-chain walk inside `instantiate_gdclass_internal` (never via writable JS tags).
    for (const stmt of sf.statements) {
      if (ts.isClassDeclaration(stmt) && stmt.name) {
        const className = stmt.name.text;
        const cinfo = schema.classHierarchy.get(className);
        if (cinfo && cinfo.baseClassName && schema.classHierarchy.has(cinfo.baseClassName)) {
          hooks.push(
            `if (typeof exports.${className} === "function") {`,
            `  const _baseProto = Object.getPrototypeOf(exports.${className});`,
            ...[["update", "__tvmUpdateSlot", "__tvmUpdateGuardId"], ["physics_update", "__tvmPhysicsSlot", "__tvmPhysicsGuardId"]].map(([phase, slot, gslot]) => {
              const [primary] = hooksForClass[phase];
              return `  if (!Object.prototype.hasOwnProperty.call(exports.${className}, "${slot}") && _baseProto && typeof _baseProto.${slot} === "number" && typeof _baseProto.${gslot} !== "number") {
    const child = exports.${className}.prototype, parent = _baseProto.prototype;
    if (child.${primary} === parent.${primary}) {
      exports.${className}.${slot} = _baseProto.${slot};
    } else {
      exports.${className}.${slot} = undefined;
    }
  }`;
            }),
            `}`,
          );
        }
      }
    }

    if (hooks.length > 0) {
      moduleAugmentations.set(relJs, hooks.filter(Boolean).join("\n"));
    }
    if (guardedFunctions.length > 0 || guardedClassMethods.length > 0) {
      guardedBindingsByFile.set(relJs, {
        functions: guardedFunctions,
        classMethods: guardedClassMethods,
      });
    }
  }

  const hasFunctions = compiledFunctions.length > 0;
  const binaryPayload = hasFunctions ? serializeTvProgram(atomPool.list, compiledFunctions, godotMemberPool.list) : Buffer.alloc(0);

  return {
    hasTypedVmFunctions: hasFunctions,
    binaryPayload,
    atomList: atomPool.list,
    godotMembers: godotMemberPool.list,
    moduleAugmentations,
    guardedBindingsByFile,
    symbolMapFunctions,
    hotspotDiagnostics,
    stats,
  };
}

module.exports = {
  OP,
  PARAM_KIND,
  RET_KIND,
  FastContractViolationError,
  compileProjectTypedTsBytecode,
  serializeTvProgram,
};
