"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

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

function isAotTsFile(relPath, sourceText = "") {
  const norm = String(relPath || "").replace(/\\/g, "/");
  if (norm.endsWith(".d.ts")) return false;
  if (norm.endsWith(".aot.ts")) return true;
  const head = String(sourceText || "").slice(0, 512);
  return /^\s*\/\/\s*@jsbradge-aot\b/m.test(head);
}

// 编译器零配置自动判定：普通 .ts 纯计算模块无需任何特殊后缀或注释即可静默提升为原生机器码
function canAutoCompileNormalTsModuleAsAot(repoRoot, fileInfo) {
  if (!fileInfo || !fileInfo.relPath) return false;
  const norm = String(fileInfo.relPath).replace(/\\/g, "/");
  if (norm.endsWith(".d.ts")) return false;
  const src = String(fileInfo.sourceText || "");
  if (!src.trim() || /@gdclass\b|@gdtool\b/.test(src)) return false;

  let ts;
  try {
    ts = loadTypeScriptCompiler(repoRoot);
  } catch {
    return false;
  }

  const sf = ts.createSourceFile(norm, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let exportedFnCount = 0;
  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isEmptyStatement(stmt)) {
      continue;
    }
    if (ts.isFunctionDeclaration(stmt)) {
      if (!stmt.name || !stmt.body) return false;
      const mods = ts.getCombinedModifierFlags(stmt);
      if ((mods & ts.ModifierFlags.Async) !== 0 || stmt.asteriskToken) return false;
      if ((mods & ts.ModifierFlags.Export) !== 0) exportedFnCount += 1;
      continue;
    }
    if (ts.isVariableStatement(stmt)) {
      const mods = ts.getCombinedModifierFlags(stmt);
      if ((mods & ts.ModifierFlags.Export) !== 0) return false;
      continue;
    }
    // Contains imports, classes, or arbitrary dynamic top-level side effects -> keep in standard V8 pipeline
    return false;
  }
  if (exportedFnCount === 0) return false;

  try {
    const probeSeed = Buffer.alloc(16, 7);
    const probe = compileAotTsFilesToCppSource({
      ts,
      aotFiles: [{ relPath: norm, sourceText: src }],
      slotSeedBuffer: probeSeed,
      sessionSlotMask: 0x13579bdf,
      constUnmaskKeyBigInt: 0x2468ace13579bdf1n,
    });
    return probe.exportedManifestEntries.length > 0;
  } catch {
    return false;
  }
}

function resolveMsvcVcvars64() {
  if (process.env.JSBRADGE_MSVC_VCVARS64 && fs.existsSync(process.env.JSBRADGE_MSVC_VCVARS64)) {
    return process.env.JSBRADGE_MSVC_VCVARS64;
  }
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswhere = path.join(pf86, "Microsoft Visual Studio/Installer/vswhere.exe");
  if (fs.existsSync(vswhere)) {
    const res = childProcess.spawnSync(
      vswhere,
      [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationPath",
      ],
      { encoding: "utf8", windowsHide: true },
    );
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      for (const installDir of lines) {
        const vcvars = path.join(installDir, "VC/Auxiliary/Build/vcvars64.bat");
        if (fs.existsSync(vcvars)) {
          return vcvars;
        }
      }
    }
  }
  const commonRoots = [
    "D:/VisualStudio2022",
    "D:/VisualStudio2026",
    "C:/Program Files/Microsoft Visual Studio/2022/Community",
    "C:/Program Files/Microsoft Visual Studio/2022/Professional",
    "C:/Program Files/Microsoft Visual Studio/2022/Enterprise",
    "C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools",
  ];
  for (const r of commonRoots) {
    const cand = path.join(r, "VC/Auxiliary/Build/vcvars64.bat");
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function computeAotDllHmacHex(masterKey32, dllBytes) {
  const zeroSalt = Buffer.alloc(16, 0);
  const aotHmacKey = Buffer.from(
    crypto.hkdfSync("sha256", masterKey32, zeroSalt, Buffer.from("jb-aot-v2", "utf8"), 32),
  );
  const macHex = crypto.createHmac("sha256", aotHmacKey).update(dllBytes).digest("hex");
  aotHmacKey.fill(0);
  return macHex;
}

function inferCppScalarKind(ts, checker, typeNode, symbolOrNode) {
  if (typeNode) {
    if (typeNode.kind === ts.SyntaxKind.NumberKeyword) return "number";
    if (typeNode.kind === ts.SyntaxKind.BooleanKeyword) return "boolean";
    if (typeNode.kind === ts.SyntaxKind.StringKeyword) return "string";
    if (typeNode.kind === ts.SyntaxKind.VoidKeyword) return "void";
    if (ts.isArrayTypeNode(typeNode) && typeNode.elementType.kind === ts.SyntaxKind.NumberKeyword) {
      return "num_array";
    }
    if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
      const tn = typeNode.typeName.text;
      if (tn === "Float32Array") return "f32_array";
      if (tn === "Float64Array") return "f64_array";
      if (tn === "Int32Array") return "i32_array";
      if (tn === "Uint32Array") return "u32_array";
      if (tn === "Uint8Array" || tn === "Uint8ClampedArray") return "u8_array";
    }
  }
  if (checker && symbolOrNode) {
    const t = checker.getTypeAtLocation(symbolOrNode);
    const flags = t.getFlags();
    if ((flags & ts.TypeFlags.BooleanLike) !== 0) return "boolean";
    if ((flags & ts.TypeFlags.StringLike) !== 0) return "string";
    if ((flags & ts.TypeFlags.VoidLike) !== 0) return "void";
    if ((flags & ts.TypeFlags.NumberLike) !== 0) return "number";
    const str = checker.typeToString(t);
    if (str === "number[]") return "num_array";
    if (str === "Float32Array") return "f32_array";
    if (str === "Float64Array") return "f64_array";
    if (str === "Int32Array") return "i32_array";
    if (str === "Uint32Array") return "u32_array";
    if (str === "Uint8Array" || str === "Uint8ClampedArray") return "u8_array";
  }
  return "number";
}

function cppTypeForKind(kind) {
  switch (kind) {
    case "boolean":
      return "bool";
    case "string":
      return "AotStr";
    case "num_array":
      return "AotVec";
    case "f32_array":
      return "AotSpan<float>";
    case "f64_array":
      return "AotSpan<double>";
    case "i32_array":
      return "AotSpan<int32_t>";
    case "u32_array":
      return "AotSpan<uint32_t>";
    case "u8_array":
      return "AotSpan<uint8_t>";
    case "void":
      return "void";
    case "number":
    default:
      return "double";
  }
}

const MATH1_INDEX = {
  abs: 0,
  floor: 1,
  ceil: 2,
  trunc: 3,
  sqrt: 4,
  sin: 5,
  cos: 6,
  tan: 7,
  asin: 8,
  acos: 9,
  atan: 10,
  exp: 11,
  log: 12,
  log2: 13,
  log10: 14,
};

const MATH2_INDEX = {
  fmod: 0,
  pow: 1,
  atan2: 2,
  min: 3,
  max: 4,
};

const MASK64 = 0xffffffffffffffffn;

function formatHexU64(bigVal) {
  return `0x${(bigVal & MASK64).toString(16).padStart(16, "0")}ull`;
}

function formatHexU32(u32Val) {
  return `0x${(u32Val >>> 0).toString(16).padStart(8, "0")}u`;
}

function compileAotTsFilesToCppSource({
  ts,
  aotFiles,
  slotSeedBuffer,
  sessionSlotMask,
  constUnmaskKeyBigInt,
}) {
  const virtualDir = path.resolve(process.cwd(), ".jsbradge-aot-virtual");
  const fileMap = new Map();
  const rootNames = [];

  aotFiles.forEach((f, idx) => {
    const vPath = path.join(virtualDir, f.relPath || `aot_${idx}.aot.ts`).replace(/\\/g, "/");
    fileMap.set(vPath, f);
    rootNames.push(vPath);
  });

  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    strict: false,
    noLib: true,
    skipLibCheck: true,
  };

  const defaultHost = ts.createCompilerHost(compilerOptions, true);
  const customHost = {
    ...defaultHost,
    fileExists: (fileName) => {
      const norm = fileName.replace(/\\/g, "/");
      return fileMap.has(norm) || defaultHost.fileExists(fileName);
    },
    readFile: (fileName) => {
      const norm = fileName.replace(/\\/g, "/");
      if (fileMap.has(norm)) return fileMap.get(norm).sourceText;
      return defaultHost.readFile(fileName);
    },
    getSourceFile: (fileName, languageVersion) => {
      const norm = fileName.replace(/\\/g, "/");
      if (fileMap.has(norm)) {
        return ts.createSourceFile(norm, fileMap.get(norm).sourceText, languageVersion, true, ts.ScriptKind.TS);
      }
      return defaultHost.getSourceFile(fileName, languageVersion);
    },
  };

  const program = ts.createProgram(rootNames, compilerOptions, customHost);
  const checker = program.getTypeChecker();

  let prngState = (slotSeedBuffer.readUInt32LE(0) || 0x9e3779b9) >>> 0;
  const nextRandU32 = () => {
    prngState ^= (prngState << 13) >>> 0;
    prngState ^= prngState >>> 17;
    prngState ^= (prngState << 5) >>> 0;
    return prngState >>> 0;
  };
  const nextRandU64 = () => {
    const hi = BigInt(nextRandU32());
    const lo = BigInt(nextRandU32());
    return ((hi << 32n) | lo) & MASK64;
  };

  const effSlotMask = (
    typeof sessionSlotMask === "number"
      ? sessionSlotMask
      : ((slotSeedBuffer.readUInt32LE(4) | 0x10401001) >>> 0)
  ) >>> 0;
  const effConstKey64 = (
    typeof constUnmaskKeyBigInt === "bigint"
      ? constUnmaskKeyBigInt
      : slotSeedBuffer.readBigUInt64LE(8)
  ) & MASK64;

  const usedSlots = new Set();
  const allocSlotId = () => {
    let slot = 0;
    do {
      slot = (nextRandU32() % 60000) + 1000;
    } while (usedSlots.has(slot));
    usedSlots.add(slot);
    return slot;
  };

  let obfConstCounter = 0;
  const cppConstHelpers = [];
  const sensitiveFloatLiterals = new Set([0.5]);

  // Whitebox 64-bit IEEE-754 double splitter bound to external .jse const_unmask_key
  // Zero IEEE-754 float/double bit patterns ever appear in .rdata or .text!
  const registerEncodedDouble = (numVal, trackSensitive = false) => {
    const n = Number(numVal);
    if (trackSensitive && Number.isFinite(n) && n !== 0 && Math.abs(n) !== 1) {
      sensitiveFloatLiterals.add(n);
    }
    const fnName = `_kd_${obfConstCounter++}`;
    const rawBuf = Buffer.alloc(8);
    rawBuf.writeDoubleLE(Number(numVal), 0);
    const rawBits = rawBuf.readBigUInt64LE(0);

    const s0 = nextRandU64() | 1n;
    const k0 = nextRandU64();
    const m0 = nextRandU64() | 1n;
    const rot = Number((nextRandU32() % 47) + 7);

    let x = s0;
    x = (x ^ (((x * (x | 5n)) & MASK64) >> 13n)) & MASK64;
    x = ((((x << BigInt(rot)) | (x >> BigInt(64 - rot))) & MASK64) ^ k0) & MASK64;
    x = (x * m0) & MASK64;
    const encBits = (rawBits ^ x ^ effConstKey64) & MASK64;

    cppConstHelpers.push(
      `static __forceinline double ${fnName}(const JsBradgeAotHostApi *_h) noexcept {`,
      `  static volatile const uint64_t _vs = ${formatHexU64(s0)};`,
      `  static volatile const uint64_t _ve = ${formatHexU64(encBits)};`,
      `  uint64_t x = _vs + static_cast<uint64_t>(_h->rt_zero);`,
      `  x ^= (x * (x | 5ull)) >> 13u;`,
      `  x = ((x << ${rot}u) | (x >> ${64 - rot}u)) ^ ${formatHexU64(k0)};`,
      `  x *= ${formatHexU64(m0)};`,
      `  return aot_bits_to_f64(_ve ^ x ^ _h->const_unmask_key);`,
      `}`,
    );
    return fnName;
  };

  // Whitebox small index encoder for indirect math1/math2 host dispatch tables
  const registerEncodedIndex = (idxVal) => {
    const fnName = `_kx_${obfConstCounter++}`;
    const s0 = (nextRandU32() | 1) >>> 0;
    const m0 = (nextRandU32() | 1) >>> 0;
    const shift = (nextRandU32() % 25) >>> 0;
    const keySlice = Number((effConstKey64 >> BigInt(shift)) & 0xffffffffn) >>> 0;

    let x = s0;
    x = (x ^ (Math.imul(x, (x | 5) >>> 0) >>> 11)) >>> 0;
    x = Math.imul(x, m0) >>> 0;
    const enc32 = ((idxVal >>> 0) ^ x ^ keySlice) >>> 0;

    cppConstHelpers.push(
      `static __forceinline size_t ${fnName}(const JsBradgeAotHostApi *_h) noexcept {`,
      `  static volatile const uint32_t _vs = ${formatHexU32(s0)};`,
      `  uint32_t x = _vs + _h->rt_zero;`,
      `  x ^= (x * (x | 5u)) >> 11u;`,
      `  x *= ${formatHexU32(m0)};`,
      `  const uint32_t ks = static_cast<uint32_t>((_h->const_unmask_key >> ${shift}u) & 0xffffffffu);`,
      `  return static_cast<size_t>(x ^ ks ^ ${formatHexU32(enc32)});`,
      `}`,
    );
    return fnName;
  };

  // Polymorphic ARX string decryptor bound to external .jse const_unmask_key (zero fixed LCG constants)
  let obfStrCounter = 0;
  const cppStringHelpers = [];
  const registerEncryptedCppString = (plainStr) => {
    const utf8 = Buffer.from(String(plainStr), "utf8");
    const fnName = `_ks_${obfStrCounter++}`;
    const seed = (nextRandU32() | 1) >>> 0;
    const mulC = ((nextRandU32() << 1) | 1) >>> 0;
    const addC = ((nextRandU32() << 1) | 1) >>> 0;
    const encBytes = [];
    let s = seed;
    for (let i = 0; i < utf8.length; i += 1) {
      s = (Math.imul(s, mulC) + addC) >>> 0;
      s = (s ^ (Math.imul(s, (s | 5) >>> 0) >>> 11)) >>> 0;
      const keyByte = Number((effConstKey64 >> BigInt((i & 7) * 8)) & 0xffn);
      const streamByte = (((s >>> 16) ^ (s >>> 7) ^ keyByte) & 0xff);
      encBytes.push((utf8[i] ^ streamByte) & 0xff);
    }
    const lenFn = registerEncodedIndex(utf8.length);
    cppStringHelpers.push(
      `static __forceinline AotStr ${fnName}(const JsBradgeAotHostApi *_h) noexcept {`,
      `  static volatile const uint8_t _enc[${Math.max(1, encBytes.length)}] = {${encBytes.length > 0 ? encBytes.join(",") : "0"}};`,
      `  const size_t n = ${lenFn}(_h);`,
      `  AotStr out(_h, n);`,
      `  uint32_t s = ${formatHexU32(seed)} + _h->rt_zero;`,
      `  char *dst = out.mut_data();`,
      `  for (size_t i = 0; i < n; ++i) {`,
      `    s = s * ${formatHexU32(mulC)} + ${formatHexU32(addC)};`,
      `    s ^= (s * (s | 5u)) >> 11u;`,
      `    const uint8_t kb = static_cast<uint8_t>((_h->const_unmask_key >> ((i & 7u) * 8u)) & 0xffu);`,
      `    const uint8_t m = static_cast<uint8_t>(((s >> 16u) ^ (s >> 7u) ^ kb) & 0xffu);`,
      `    dst[i] = static_cast<char>(_enc[i] ^ m);`,
      `  }`,
      `  return out;`,
      `}`,
    );
    return fnName;
  };

  // Core runtime helper whitebox constants (so even 0.5, 2^32, NaN, Inf leave zero IEEE-754 patterns)
  const kdZero = registerEncodedDouble(0.0);
  const kdHalf = registerEncodedDouble(0.5);
  const kdOne = registerEncodedDouble(1.0);
  const kdNegOne = registerEncodedDouble(-1.0);
  const kdTwo32 = registerEncodedDouble(4294967296.0);
  const kdThirtyTwo = registerEncodedDouble(32.0);
  const kxFloorCore = registerEncodedIndex(MATH1_INDEX.floor);
  const kxTruncCore = registerEncodedIndex(MATH1_INDEX.trunc);
  const kxFmodCore = registerEncodedIndex(MATH2_INDEX.fmod);

  let cppIdentCounter = 0;
  const nextCppIdent = (prefix = "_v") => `${prefix}_${cppIdentCounter++}`;

  const cppModuleSections = [];
  const dispatchTableEntries = [];
  const wrapperDefs = [];
  const stubSourcesByRelJs = {};
  const exportedManifestEntries = [];
  const aotExportRenameMap = {};
  let aotExportCounter = 0;

  for (const vPath of rootNames) {
    const fileInfo = fileMap.get(vPath);
    const sf = program.getSourceFile(vPath);
    if (!sf) {
      throw new Error(`无法解析 AOT TypeScript 文件：${fileInfo.relPath}`);
    }

    const moduleFnMap = new Map();
    const moduleConstMap = new Map();

    // Pass 1: collect top-level constants and function declarations
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        const origName = stmt.name.text;
        const modFlags = ts.getCombinedModifierFlags(stmt);
        const isExported = (modFlags & ts.ModifierFlags.Export) !== 0;
        const cppName = nextCppIdent("_fn");
        const paramKinds = stmt.parameters.map((p) => inferCppScalarKind(ts, checker, p.type, p));
        let returnKind = stmt.type
          ? inferCppScalarKind(ts, checker, stmt.type, stmt)
          : "number";
        if (!stmt.type) {
          const sig = checker.getSignatureFromDeclaration(stmt);
          if (sig) {
            const retType = checker.getReturnTypeOfSignature(sig);
            if ((retType.getFlags() & ts.TypeFlags.BooleanLike) !== 0) returnKind = "boolean";
            else if ((retType.getFlags() & ts.TypeFlags.StringLike) !== 0) returnKind = "string";
            else if ((retType.getFlags() & ts.TypeFlags.VoidLike) !== 0) returnKind = "void";
          }
        }
        const slotId = isExported ? allocSlotId() : -1;
        moduleFnMap.set(origName, {
          cppName,
          origName,
          returnKind,
          paramKinds,
          isExported,
          slotId,
          decl: stmt,
        });
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name) || !decl.initializer) {
            throw new Error(
              `AOT 模块 ${fileInfo.relPath} 顶层常量仅支持具名初始化声明：${decl.getText(sf)}`,
            );
          }
          const kind = inferCppScalarKind(ts, checker, decl.type, decl);
          moduleConstMap.set(decl.name.text, {
            cppName: nextCppIdent("_kc"),
            kind,
            decl,
            isModuleConstFn: true,
          });
        }
      }
    }

    // Forward declarations for module functions
    for (const fnMeta of moduleFnMap.values()) {
      const paramsSig = [
        "const JsBradgeAotHostApi *_h",
        ...fnMeta.paramKinds.map((pk, idx) => `${cppTypeForKind(pk)} _p${idx}`),
      ].join(", ");
      cppModuleSections.push(`static ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${paramsSig}) noexcept;`);
    }

    const inferAstExprKind = (expr, localScopes) => {
      while (
        ts.isParenthesizedExpression(expr) ||
        ts.isAsExpression(expr) ||
        ts.isTypeAssertionExpression(expr) ||
        ts.isNonNullExpression(expr)
      ) {
        expr = expr.expression;
      }
      if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) {
        return "boolean";
      }
      if (ts.isNumericLiteral(expr)) return "number";
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return "string";
      if (ts.isArrayLiteralExpression(expr)) return "num_array";
      if (ts.isIdentifier(expr)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(expr.text)) return localScopes[i].get(expr.text).kind;
        }
        if (moduleConstMap.has(expr.text)) return moduleConstMap.get(expr.text).kind;
      }
      if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.ExclamationToken) {
        return "boolean";
      }
      if (ts.isBinaryExpression(expr)) {
        const op = expr.operatorToken.kind;
        if (
          op === ts.SyntaxKind.LessThanToken ||
          op === ts.SyntaxKind.LessThanEqualsToken ||
          op === ts.SyntaxKind.GreaterThanToken ||
          op === ts.SyntaxKind.GreaterThanEqualsToken ||
          op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          op === ts.SyntaxKind.EqualsEqualsToken ||
          op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          op === ts.SyntaxKind.ExclamationEqualsToken
        ) {
          return "boolean";
        }
        if (op === ts.SyntaxKind.PlusToken) {
          const lk = inferAstExprKind(expr.left, localScopes);
          const rk = inferAstExprKind(expr.right, localScopes);
          if (lk === "string" || rk === "string") return "string";
          return "number";
        }
      }
      if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) && moduleFnMap.has(expr.expression.text)) {
        return moduleFnMap.get(expr.expression.text).returnKind;
      }
      return inferCppScalarKind(ts, checker, null, expr);
    };

    const toBoolExpr = (code, kind) => {
      if (kind === "boolean") return `(${code})`;
      if (kind === "string") return `((${code}).size() != 0u)`;
      return `((${code}) != ${kdZero}(_h))`;
    };

    const emitMathCallCode = (method, argCodes) => {
      if (Object.prototype.hasOwnProperty.call(MATH1_INDEX, method)) {
        const idxFn = registerEncodedIndex(MATH1_INDEX[method]);
        const a0 = argCodes[0] || `${kdZero}(_h)`;
        return `_h->math1[${idxFn}(_h)](${a0})`;
      }
      if (method === "round") {
        return `aot_js_round(_h, ${argCodes[0] || `${kdZero}(_h)`})`;
      }
      if (method === "fround") {
        return `static_cast<double>(static_cast<float>(${argCodes[0] || `${kdZero}(_h)`}))`;
      }
      if (method === "imul") {
        return `aot_js_imul(_h, ${argCodes[0] || `${kdZero}(_h)`}, ${argCodes[1] || `${kdZero}(_h)`})`;
      }
      if (method === "clz32") {
        return `aot_js_clz32(_h, ${argCodes[0] || `${kdZero}(_h)`})`;
      }
      if (method === "sign") {
        return `aot_js_sign(_h, ${argCodes[0] || `${kdZero}(_h)`})`;
      }
      if (method === "pow" || method === "atan2") {
        const idxFn = registerEncodedIndex(MATH2_INDEX[method]);
        return `_h->math2[${idxFn}(_h)](${argCodes[0] || `${kdZero}(_h)`}, ${argCodes[1] || `${kdZero}(_h)`})`;
      }
      if (method === "min") {
        if (argCodes.length === 0) return "aot_pos_inf(_h)";
        return argCodes.reduce((acc, cur) => {
          const idxFn = registerEncodedIndex(MATH2_INDEX.min);
          return `_h->math2[${idxFn}(_h)](${acc}, ${cur})`;
        });
      }
      if (method === "max") {
        if (argCodes.length === 0) return "(-aot_pos_inf(_h))";
        return argCodes.reduce((acc, cur) => {
          const idxFn = registerEncodedIndex(MATH2_INDEX.max);
          return `_h->math2[${idxFn}(_h)](${acc}, ${cur})`;
        });
      }
      throw new Error(`AOT 不支持的 Math 方法：Math.${method}`);
    };

    const emitBinaryPureOp = (op, lhsCode, lhsKind, rhsCode, rhsKind) => {
      switch (op) {
        case ts.SyntaxKind.PlusToken:
          if (lhsKind === "string" || rhsKind === "string") {
            return `aot_str_concat(_h, aot_as_str(_h, ${lhsCode}), aot_as_str(_h, ${rhsCode}))`;
          }
          return `((${lhsCode}) + (${rhsCode}))`;
        case ts.SyntaxKind.MinusToken:
          return `((${lhsCode}) - (${rhsCode}))`;
        case ts.SyntaxKind.AsteriskToken:
          return `((${lhsCode}) * (${rhsCode}))`;
        case ts.SyntaxKind.SlashToken:
          return `((${lhsCode}) / (${rhsCode}))`;
        case ts.SyntaxKind.PercentToken: {
          const idxFn = registerEncodedIndex(MATH2_INDEX.fmod);
          return `_h->math2[${idxFn}(_h)](${lhsCode}, ${rhsCode})`;
        }
        case ts.SyntaxKind.AsteriskAsteriskToken: {
          const idxFn = registerEncodedIndex(MATH2_INDEX.pow);
          return `_h->math2[${idxFn}(_h)](${lhsCode}, ${rhsCode})`;
        }
        case ts.SyntaxKind.LessThanToken:
          return `((${lhsCode}) < (${rhsCode}))`;
        case ts.SyntaxKind.LessThanEqualsToken:
          return `((${lhsCode}) <= (${rhsCode}))`;
        case ts.SyntaxKind.GreaterThanToken:
          return `((${lhsCode}) > (${rhsCode}))`;
        case ts.SyntaxKind.GreaterThanEqualsToken:
          return `((${lhsCode}) >= (${rhsCode}))`;
        case ts.SyntaxKind.EqualsEqualsEqualsToken:
        case ts.SyntaxKind.EqualsEqualsToken:
          return `((${lhsCode}) == (${rhsCode}))`;
        case ts.SyntaxKind.ExclamationEqualsEqualsToken:
        case ts.SyntaxKind.ExclamationEqualsToken:
          return `((${lhsCode}) != (${rhsCode}))`;
        // Mixed Boolean-Arithmetic (MBA) identities for 32-bit integer bitwise operators
        case ts.SyntaxKind.AmpersandToken:
          return `static_cast<double>(aot_mba_and(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.BarToken:
          return `static_cast<double>(aot_mba_or(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.CaretToken:
          return `static_cast<double>(aot_mba_xor(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.LessThanLessThanToken:
          return `static_cast<double>(aot_to_i32(_h, ${lhsCode}) << (aot_to_u32(_h, ${rhsCode}) & 31u))`;
        case ts.SyntaxKind.GreaterThanGreaterThanToken:
          return `static_cast<double>(aot_to_i32(_h, ${lhsCode}) >> (aot_to_u32(_h, ${rhsCode}) & 31u))`;
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
          return `static_cast<double>(aot_to_u32(_h, ${lhsCode}) >> (aot_to_u32(_h, ${rhsCode}) & 31u))`;
        default:
          throw new Error(`AOT 不支持二元运算符：${op}`);
      }
    };

    const emitAssignOp = (op, lhsCode, lhsKind, rhsCode, rhsKind) => {
      switch (op) {
        case ts.SyntaxKind.EqualsToken:
          return `(${lhsCode} = ${rhsCode})`;
        case ts.SyntaxKind.PlusEqualsToken:
          if (lhsKind === "string" || rhsKind === "string") {
            return `(${lhsCode} = aot_str_concat(_h, aot_as_str(_h, ${lhsCode}), aot_as_str(_h, ${rhsCode})))`;
          }
          return `(${lhsCode} += ${rhsCode})`;
        case ts.SyntaxKind.MinusEqualsToken:
          return `(${lhsCode} -= ${rhsCode})`;
        case ts.SyntaxKind.AsteriskEqualsToken:
          return `(${lhsCode} *= ${rhsCode})`;
        case ts.SyntaxKind.SlashEqualsToken:
          return `(${lhsCode} /= ${rhsCode})`;
        case ts.SyntaxKind.PercentEqualsToken: {
          const idxFn = registerEncodedIndex(MATH2_INDEX.fmod);
          return `(${lhsCode} = _h->math2[${idxFn}(_h)](${lhsCode}, ${rhsCode}))`;
        }
        case ts.SyntaxKind.AmpersandEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_mba_and(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.BarEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_mba_or(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.CaretEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_mba_xor(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.LessThanLessThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_i32(_h, ${lhsCode}) << (aot_to_u32(_h, ${rhsCode}) & 31u)))`;
        case ts.SyntaxKind.GreaterThanGreaterThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_i32(_h, ${lhsCode}) >> (aot_to_u32(_h, ${rhsCode}) & 31u)))`;
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_u32(_h, ${lhsCode}) >> (aot_to_u32(_h, ${rhsCode}) & 31u)))`;
        default:
          return null;
      }
    };

    // Inline expression emitter (used inside module consts, internal helper functions, and inner loop headers/bodies)
    const emitInlineExpr = (expr, localScopes) => {
      const lookupVar = (ident) => {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(ident)) return localScopes[i].get(ident);
        }
        if (moduleConstMap.has(ident)) return moduleConstMap.get(ident);
        return null;
      };

      if (ts.isParenthesizedExpression(expr)) {
        return `(${emitInlineExpr(expr.expression, localScopes)})`;
      }
      if (ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr)) {
        return emitInlineExpr(expr.expression, localScopes);
      }
      if (ts.isNumericLiteral(expr)) {
        return `${registerEncodedDouble(Number(expr.text))}(_h)`;
      }
      if (expr.kind === ts.SyntaxKind.TrueKeyword) return "(_h->rt_zero == 0u)";
      if (expr.kind === ts.SyntaxKind.FalseKeyword) return "(_h->rt_zero != 0u)";
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        return `${registerEncryptedCppString(expr.text)}(_h)`;
      }
      if (ts.isArrayLiteralExpression(expr)) {
        const elems = expr.elements.map((e) => `.push(static_cast<double>(${emitInlineExpr(e, localScopes)}))`);
        return `AotVec(_h)${elems.join("")}`;
      }
      if (ts.isIdentifier(expr)) {
        if (expr.text === "NaN") return "aot_quiet_nan(_h)";
        if (expr.text === "Infinity") return "aot_pos_inf(_h)";
        const found = lookupVar(expr.text);
        if (!found) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 引用了未声明或不支持的动态标识符：${expr.text}`);
        }
        return found.isModuleConstFn ? `${found.cppName}(_h)` : found.cppName;
      }
      if (ts.isElementAccessExpression(expr)) {
        const target = emitInlineExpr(expr.expression, localScopes);
        const idx = emitInlineExpr(expr.argumentExpression, localScopes);
        return `aot_vec_at(_h, ${target}, ${idx})`;
      }
      if (ts.isPropertyAccessExpression(expr)) {
        const prop = expr.name.text;
        if (ts.isIdentifier(expr.expression) && expr.expression.text === "Math") {
          const mathConsts = {
            PI: Math.PI,
            E: Math.E,
            LN2: Math.LN2,
            LN10: Math.LN10,
            LOG2E: Math.LOG2E,
            LOG10E: Math.LOG10E,
            SQRT2: Math.SQRT2,
            SQRT1_2: Math.SQRT1_2,
          };
          if (Object.prototype.hasOwnProperty.call(mathConsts, prop)) {
            return `${registerEncodedDouble(mathConsts[prop])}(_h)`;
          }
        }
        if (prop === "length") {
          return `static_cast<double>((${emitInlineExpr(expr.expression, localScopes)}).size())`;
        }
        throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持属性访问：${expr.getText(sf)}`);
      }
      if (ts.isCallExpression(expr)) {
        if (ts.isPropertyAccessExpression(expr.expression)) {
          const recv = expr.expression.expression;
          const method = expr.expression.name.text;
          const args = expr.arguments.map((a) => emitInlineExpr(a, localScopes));

          if (ts.isIdentifier(recv) && recv.text === "Math") {
            return emitMathCallCode(method, args);
          }
          if (ts.isIdentifier(recv) && recv.text === "Number") {
            if (method === "isFinite") return `aot_isfinite(${args[0] || `${kdZero}(_h)`})`;
            if (method === "isNaN") return `aot_isnan(${args[0] || `${kdZero}(_h)`})`;
            if (method === "isInteger") return `aot_js_is_integer(_h, ${args[0] || `${kdZero}(_h)`})`;
          }
          if (ts.isIdentifier(recv) && recv.text === "String" && method === "fromCharCode") {
            return `aot_str_from_char_code(_h, ${args[0] || `${kdZero}(_h)`})`;
          }
          if (method === "charCodeAt") {
            return `aot_str_char_code_at(_h, ${emitInlineExpr(recv, localScopes)}, ${args[0] || `${kdZero}(_h)`})`;
          }
          if (method === "push") {
            const rCode = emitInlineExpr(recv, localScopes);
            return `aot_vec_push(${rCode}, ${args[0] || `${kdZero}(_h)`})`;
          }
        }
        if (ts.isIdentifier(expr.expression) && moduleFnMap.has(expr.expression.text)) {
          const callee = moduleFnMap.get(expr.expression.text);
          const args = ["_h", ...expr.arguments.map((a) => emitInlineExpr(a, localScopes))];
          return `${callee.cppName}(${args.join(", ")})`;
        }
        throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持调用表达式：${expr.getText(sf)}`);
      }
      if (ts.isPrefixUnaryExpression(expr)) {
        const inner = emitInlineExpr(expr.operand, localScopes);
        switch (expr.operator) {
          case ts.SyntaxKind.PlusToken: return `(+${inner})`;
          case ts.SyntaxKind.MinusToken: return `(-${inner})`;
          case ts.SyntaxKind.ExclamationToken: return `(!${toBoolExpr(inner, inferAstExprKind(expr.operand, localScopes))})`;
          case ts.SyntaxKind.TildeToken: return `static_cast<double>(~aot_to_i32(_h, ${inner}))`;
          case ts.SyntaxKind.PlusPlusToken: return `(++${inner})`;
          case ts.SyntaxKind.MinusMinusToken: return `(--${inner})`;
          default:
            throw new Error(`AOT 不支持前缀运算符：${expr.getText(sf)}`);
        }
      }
      if (ts.isPostfixUnaryExpression(expr)) {
        const inner = emitInlineExpr(expr.operand, localScopes);
        if (expr.operator === ts.SyntaxKind.PlusPlusToken) return `(${inner}++)`;
        if (expr.operator === ts.SyntaxKind.MinusMinusToken) return `(${inner}--)`;
      }
      if (ts.isConditionalExpression(expr)) {
        const condK = inferAstExprKind(expr.condition, localScopes);
        const condC = toBoolExpr(emitInlineExpr(expr.condition, localScopes), condK);
        return `(${condC} ? (${emitInlineExpr(expr.whenTrue, localScopes)}) : (${emitInlineExpr(expr.whenFalse, localScopes)}))`;
      }
      if (ts.isBinaryExpression(expr)) {
        const op = expr.operatorToken.kind;
        if (ts.isElementAccessExpression(expr.left)) {
          const compoundBinaryMap = {
            [ts.SyntaxKind.PlusEqualsToken]: ts.SyntaxKind.PlusToken,
            [ts.SyntaxKind.MinusEqualsToken]: ts.SyntaxKind.MinusToken,
            [ts.SyntaxKind.AsteriskEqualsToken]: ts.SyntaxKind.AsteriskToken,
            [ts.SyntaxKind.SlashEqualsToken]: ts.SyntaxKind.SlashToken,
            [ts.SyntaxKind.PercentEqualsToken]: ts.SyntaxKind.PercentToken,
            [ts.SyntaxKind.AmpersandEqualsToken]: ts.SyntaxKind.AmpersandToken,
            [ts.SyntaxKind.BarEqualsToken]: ts.SyntaxKind.BarToken,
            [ts.SyntaxKind.CaretEqualsToken]: ts.SyntaxKind.CaretToken,
            [ts.SyntaxKind.LessThanLessThanEqualsToken]: ts.SyntaxKind.LessThanLessThanToken,
            [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanToken,
            [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
          };
          if (op === ts.SyntaxKind.EqualsToken) {
            const arrExpr = emitInlineExpr(expr.left.expression, localScopes);
            const idxExpr = emitInlineExpr(expr.left.argumentExpression, localScopes);
            const rhsExpr = emitInlineExpr(expr.right, localScopes);
            return `aot_vec_set(_h, ${arrExpr}, ${idxExpr}, ${rhsExpr})`;
          }
          if (Object.prototype.hasOwnProperty.call(compoundBinaryMap, op)) {
            const arrExpr = emitInlineExpr(expr.left.expression, localScopes);
            const idxExpr = emitInlineExpr(expr.left.argumentExpression, localScopes);
            const rhsExpr = emitInlineExpr(expr.right, localScopes);
            const rhsK = inferAstExprKind(expr.right, localScopes);
            const combExpr = emitBinaryPureOp(
              compoundBinaryMap[op],
              "aot_vec_at(_h, _ar, _ix)",
              "number",
              rhsExpr,
              rhsK,
            );
            return `([&]() noexcept -> double { auto &&_ar = ${arrExpr}; const double _ix = ${idxExpr}; return aot_vec_set(_h, _ar, _ix, ${combExpr}); }())`;
          }
        }
        const lhsK = inferAstExprKind(expr.left, localScopes);
        const rhsK = inferAstExprKind(expr.right, localScopes);
        const lhs = emitInlineExpr(expr.left, localScopes);
        const rhs = emitInlineExpr(expr.right, localScopes);

        if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
          return `(${toBoolExpr(lhs, lhsK)} && ${toBoolExpr(rhs, rhsK)})`;
        }
        if (op === ts.SyntaxKind.BarBarToken) {
          return `(${toBoolExpr(lhs, lhsK)} || ${toBoolExpr(rhs, rhsK)})`;
        }
        const asgn = emitAssignOp(op, lhs, lhsK, rhs, rhsK);
        if (asgn !== null) return asgn;
        return emitBinaryPureOp(op, lhs, lhsK, rhs, rhsK);
      }

      throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持的表达式语法：${expr.getText(sf)}`);
    };

    const defaultCppInitExpr = (kind) => {
      if (kind === "boolean") return "false";
      if (kind === "string") return "AotStr(_h)";
      if (kind === "num_array") return "AotVec(_h)";
      if (kind === "f32_array") return "AotSpan<float>()";
      if (kind === "f64_array") return "AotSpan<double>()";
      if (kind === "i32_array") return "AotSpan<int32_t>()";
      if (kind === "u32_array") return "AotSpan<uint32_t>()";
      if (kind === "u8_array") return "AotSpan<uint8_t>()";
      return "aot_bits_to_f64(static_cast<uint64_t>(_h->rt_zero))";
    };

    const emitInlineVarDeclList = (declList, localScopes) => {
      const topScope = localScopes[localScopes.length - 1];
      const parts = [];
      for (const d of declList.declarations) {
        if (!ts.isIdentifier(d.name)) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持解构变量声明：${d.getText(sf)}`);
        }
        const kind = inferCppScalarKind(ts, checker, d.type, d.initializer || d);
        const cppName = nextCppIdent("_l");
        const initCode = d.initializer ? emitInlineExpr(d.initializer, localScopes) : defaultCppInitExpr(kind);
        topScope.set(d.name.text, { cppName, kind });
        parts.push(`${cppTypeForKind(kind)} ${cppName} = ${initCode}`);
      }
      return parts;
    };

    const emitInlineStmt = (stmt, localScopes, returnKind, onReturnHook = null) => {
      if (ts.isEmptyStatement(stmt)) return ";";
      if (ts.isBlock(stmt)) {
        const nextScopes = [...localScopes, new Map()];
        const lines = stmt.statements.map((s) => emitInlineStmt(s, nextScopes, returnKind, onReturnHook));
        return `{\n${lines.join("\n")}\n}`;
      }
      if (ts.isVariableStatement(stmt)) {
        return emitInlineVarDeclList(stmt.declarationList, localScopes).map((p) => `${p};`).join("\n");
      }
      if (ts.isExpressionStatement(stmt)) {
        return `${emitInlineExpr(stmt.expression, localScopes)};`;
      }
      if (ts.isReturnStatement(stmt)) {
        if (onReturnHook) {
          return onReturnHook(stmt.expression ? emitInlineExpr(stmt.expression, localScopes) : null);
        }
        if (!stmt.expression || returnKind === "void") return "return;";
        return `return ${emitInlineExpr(stmt.expression, localScopes)};`;
      }
      if (ts.isIfStatement(stmt)) {
        const condK = inferAstExprKind(stmt.expression, localScopes);
        const cond = toBoolExpr(emitInlineExpr(stmt.expression, localScopes), condK);
        const thenCode = emitInlineStmt(stmt.thenStatement, localScopes, returnKind, onReturnHook);
        if (stmt.elseStatement) {
          return `if (${cond}) ${thenCode} else ${emitInlineStmt(stmt.elseStatement, localScopes, returnKind, onReturnHook)}`;
        }
        return `if (${cond}) ${thenCode}`;
      }
      if (ts.isWhileStatement(stmt)) {
        const condK = inferAstExprKind(stmt.expression, localScopes);
        const cond = toBoolExpr(emitInlineExpr(stmt.expression, localScopes), condK);
        return `while (${cond}) ${emitInlineStmt(stmt.statement, localScopes, returnKind, onReturnHook)}`;
      }
      if (ts.isDoStatement(stmt)) {
        const condK = inferAstExprKind(stmt.expression, localScopes);
        const cond = toBoolExpr(emitInlineExpr(stmt.expression, localScopes), condK);
        return `do ${emitInlineStmt(stmt.statement, localScopes, returnKind, onReturnHook)} while (${cond});`;
      }
      if (ts.isForStatement(stmt)) {
        const forScope = new Map();
        const nextScopes = [...localScopes, forScope];
        let initStr = "";
        if (stmt.initializer) {
          if (ts.isVariableDeclarationList(stmt.initializer)) {
            initStr = emitInlineVarDeclList(stmt.initializer, nextScopes).join("; ");
          } else {
            initStr = emitInlineExpr(stmt.initializer, nextScopes);
          }
        }
        const condStr = stmt.condition
          ? toBoolExpr(emitInlineExpr(stmt.condition, nextScopes), inferAstExprKind(stmt.condition, nextScopes))
          : "";
        const incStr = stmt.incrementor ? emitInlineExpr(stmt.incrementor, nextScopes) : "";
        const bodyStr = emitInlineStmt(stmt.statement, nextScopes, returnKind, onReturnHook);
        return `for (${initStr}; ${condStr}; ${incStr}) ${bodyStr}`;
      }
      if (ts.isBreakStatement(stmt)) return "break;";
      if (ts.isContinueStatement(stmt)) return "continue;";
      if (ts.isSwitchStatement(stmt)) {
        const swVal = `aot_to_i32(_h, ${emitInlineExpr(stmt.expression, localScopes)})`;
        const clauses = stmt.caseBlock.clauses.map((cl) => {
          const nextScopes = [...localScopes, new Map()];
          const body = cl.statements.map((s) => emitInlineStmt(s, nextScopes, returnKind, onReturnHook)).join("\n");
          if (ts.isCaseClause(cl)) {
            return `case aot_to_i32(_h, ${emitInlineExpr(cl.expression, localScopes)}): {\n${body}\n}`;
          }
          return `default: {\n${body}\n}`;
        });
        return `switch (${swVal}) {\n${clauses.join("\n")}\n}`;
      }
      throw new Error(`AOT 模块 ${fileInfo.relPath} 包含不支持的语句：${stmt.getText(sf)}`);
    };

    // Emit module-level constants as CRT-free inline functions (zero .CRT$XCU dynamic init)
    for (const cMeta of moduleConstMap.values()) {
      const initExpr = emitInlineExpr(cMeta.decl.initializer, []);
      cppModuleSections.push(
        `static __forceinline ${cppTypeForKind(cMeta.kind)} ${cMeta.cppName}(const JsBradgeAotHostApi *_h) noexcept { return ${initExpr}; }`,
      );
    }

    // TAC Expression Decomposer + C++ State-Machine Control-Flow Flattener (>= 14 shuffled basic blocks per function)
    const emitFlattenedExportedFunction = (fnMeta, paramDecls, rootScope) => {
      const usedStateIds = new Set();
      const allocStateId = () => {
        let id = 0;
        do {
          id = ((nextRandU32() & 0x7fffefff) | 0x00010001) >>> 0;
        } while (usedStateIds.has(id));
        usedStateIds.add(id);
        return id;
      };

      const dispatchMask = (nextRandU32() | 1) >>> 0;
      const exitStateId = allocStateId();
      const decoyStateIds = Array.from({ length: 6 }, () => allocStateId());
      const states = [];
      const hoistedDecls = [];
      const numericVarsForDecoys = [];

      for (const v of rootScope.values()) {
        if (v.kind === "number") numericVarsForDecoys.push(v.cppName);
      }

      const allocHoistedTemp = (kind, prefix = "_t") => {
        const name = nextCppIdent(prefix);
        hoistedDecls.push(`${cppTypeForKind(kind)} ${name} = ${defaultCppInitExpr(kind)};`);
        if (kind === "number") numericVarsForDecoys.push(name);
        return name;
      };

      const retVar = fnMeta.returnKind !== "void" ? allocHoistedTemp(fnMeta.returnKind, "_ret") : null;

      let curId = allocStateId();
      const entryStateId = curId;
      let curLines = [];

      const pickDecoy = () => decoyStateIds[nextRandU32() % decoyStateIds.length];

      const makeUncondJump = (targetId) => {
        const dec = pickDecoy();
        return `_st = (_mz == 0u) ? (${formatHexU32(targetId)} ^ _rz) : ${formatHexU32(dec)}; break;`;
      };

      const makeCondJump = (condCode, trueId, falseId) => {
        const dec = pickDecoy();
        return `_st = (${condCode}) ? ((_mz == 0u) ? (${formatHexU32(trueId)} ^ _rz) : ${formatHexU32(dec)}) : (${formatHexU32(falseId)} ^ _rz); break;`;
      };

      const flushToNextState = () => {
        const nextId = allocStateId();
        states.push({
          id: curId,
          lines: [...curLines, makeUncondJump(nextId)],
        });
        curId = nextId;
        curLines = [];
      };

      const lookupVar = (ident, localScopes) => {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(ident)) return localScopes[i].get(ident);
        }
        if (moduleConstMap.has(ident)) return moduleConstMap.get(ident);
        return null;
      };

      const evalDecomposed = (expr, localScopes) => {
        while (
          ts.isParenthesizedExpression(expr) ||
          ts.isAsExpression(expr) ||
          ts.isTypeAssertionExpression(expr) ||
          ts.isNonNullExpression(expr)
        ) {
          expr = expr.expression;
        }

        if (ts.isNumericLiteral(expr)) {
          const tmp = allocHoistedTemp("number");
          curLines.push(`${tmp} = ${registerEncodedDouble(Number(expr.text), true)}(_h);`);
          flushToNextState();
          return { code: tmp, kind: "number" };
        }

        if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) {
          const tmp = allocHoistedTemp("boolean");
          curLines.push(`${tmp} = ${expr.kind === ts.SyntaxKind.TrueKeyword ? "(_rz == 0u)" : "(_rz != 0u)"};`);
          flushToNextState();
          return { code: tmp, kind: "boolean" };
        }

        if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
          const tmp = allocHoistedTemp("string");
          curLines.push(`${tmp} = ${registerEncryptedCppString(expr.text)}(_h);`);
          flushToNextState();
          return { code: tmp, kind: "string" };
        }

        if (ts.isIdentifier(expr)) {
          if (expr.text === "NaN") {
            const tmp = allocHoistedTemp("number");
            curLines.push(`${tmp} = aot_quiet_nan(_h);`);
            flushToNextState();
            return { code: tmp, kind: "number" };
          }
          if (expr.text === "Infinity") {
            const tmp = allocHoistedTemp("number");
            curLines.push(`${tmp} = aot_pos_inf(_h);`);
            flushToNextState();
            return { code: tmp, kind: "number" };
          }
          const found = lookupVar(expr.text, localScopes);
          if (!found) {
            throw new Error(`AOT 模块 ${fileInfo.relPath} 引用了未声明标识符：${expr.text}`);
          }
          if (found.isModuleConstFn) {
            const tmp = allocHoistedTemp(found.kind);
            curLines.push(`${tmp} = ${found.cppName}(_h);`);
            flushToNextState();
            return { code: tmp, kind: found.kind };
          }
          return { code: found.cppName, kind: found.kind };
        }

        if (ts.isConditionalExpression(expr)) {
          const condV = evalDecomposed(expr.condition, localScopes);
          const resKind = inferAstExprKind(expr, localScopes);
          const resTmp = allocHoistedTemp(resKind);
          const trueEntry = allocStateId();
          const falseEntry = allocStateId();
          const joinState = allocStateId();

          states.push({
            id: curId,
            lines: [...curLines, makeCondJump(toBoolExpr(condV.code, condV.kind), trueEntry, falseEntry)],
          });

          curId = trueEntry;
          curLines = [];
          const tv = evalDecomposed(expr.whenTrue, localScopes);
          curLines.push(`${resTmp} = ${tv.code};`);
          states.push({ id: curId, lines: [...curLines, makeUncondJump(joinState)] });

          curId = falseEntry;
          curLines = [];
          const fv = evalDecomposed(expr.whenFalse, localScopes);
          curLines.push(`${resTmp} = ${fv.code};`);
          states.push({ id: curId, lines: [...curLines, makeUncondJump(joinState)] });

          curId = joinState;
          curLines = [];
          return { code: resTmp, kind: resKind };
        }

        if (ts.isBinaryExpression(expr)) {
          const op = expr.operatorToken.kind;

          // Short-circuit && and || lowered to real CFG diamond branches
          if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
            const lhsV = evalDecomposed(expr.left, localScopes);
            const resTmp = allocHoistedTemp("boolean");
            const rhsEntry = allocStateId();
            const shortEntry = allocStateId();
            const joinState = allocStateId();
            const lhsBool = toBoolExpr(lhsV.code, lhsV.kind);

            states.push({
              id: curId,
              lines: [
                ...curLines,
                op === ts.SyntaxKind.AmpersandAmpersandToken
                  ? makeCondJump(lhsBool, rhsEntry, shortEntry)
                  : makeCondJump(lhsBool, shortEntry, rhsEntry),
              ],
            });

            curId = shortEntry;
            curLines = [
              `${resTmp} = ${op === ts.SyntaxKind.AmpersandAmpersandToken ? "(_rz != 0u)" : "(_rz == 0u)"};`,
            ];
            states.push({ id: curId, lines: [...curLines, makeUncondJump(joinState)] });

            curId = rhsEntry;
            curLines = [];
            const rhsV = evalDecomposed(expr.right, localScopes);
            curLines.push(`${resTmp} = ${toBoolExpr(rhsV.code, rhsV.kind)};`);
            states.push({ id: curId, lines: [...curLines, makeUncondJump(joinState)] });

            curId = joinState;
            curLines = [];
            return { code: resTmp, kind: "boolean" };
          }

          if (ts.isElementAccessExpression(expr.left)) {
            const compoundBinaryMap = {
              [ts.SyntaxKind.PlusEqualsToken]: ts.SyntaxKind.PlusToken,
              [ts.SyntaxKind.MinusEqualsToken]: ts.SyntaxKind.MinusToken,
              [ts.SyntaxKind.AsteriskEqualsToken]: ts.SyntaxKind.AsteriskToken,
              [ts.SyntaxKind.SlashEqualsToken]: ts.SyntaxKind.SlashToken,
              [ts.SyntaxKind.PercentEqualsToken]: ts.SyntaxKind.PercentToken,
              [ts.SyntaxKind.AmpersandEqualsToken]: ts.SyntaxKind.AmpersandToken,
              [ts.SyntaxKind.BarEqualsToken]: ts.SyntaxKind.BarToken,
              [ts.SyntaxKind.CaretEqualsToken]: ts.SyntaxKind.CaretToken,
              [ts.SyntaxKind.LessThanLessThanEqualsToken]: ts.SyntaxKind.LessThanLessThanToken,
              [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanToken,
              [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
            };
            if (op === ts.SyntaxKind.EqualsToken) {
              const arrV = evalDecomposed(expr.left.expression, localScopes);
              const idxV = evalDecomposed(expr.left.argumentExpression, localScopes);
              const rhsV = evalDecomposed(expr.right, localScopes);
              const tmp = allocHoistedTemp("number");
              curLines.push(`${tmp} = aot_vec_set(_h, ${arrV.code}, ${idxV.code}, ${rhsV.code});`);
              flushToNextState();
              return { code: tmp, kind: "number" };
            }
            if (Object.prototype.hasOwnProperty.call(compoundBinaryMap, op)) {
              const arrV = evalDecomposed(expr.left.expression, localScopes);
              const idxV = evalDecomposed(expr.left.argumentExpression, localScopes);
              const rhsV = evalDecomposed(expr.right, localScopes);
              const curTmp = allocHoistedTemp("number");
              const resTmp = allocHoistedTemp("number");
              curLines.push(`${curTmp} = aot_vec_at(_h, ${arrV.code}, ${idxV.code});`);
              const nextValExpr = emitBinaryPureOp(
                compoundBinaryMap[op],
                curTmp,
                "number",
                rhsV.code,
                rhsV.kind,
              );
              curLines.push(`${resTmp} = aot_vec_set(_h, ${arrV.code}, ${idxV.code}, ${nextValExpr});`);
              flushToNextState();
              return { code: resTmp, kind: "number" };
            }
          }

          if (ts.isIdentifier(expr.left)) {
            const targetVar = lookupVar(expr.left.text, localScopes);
            if (targetVar && !targetVar.isModuleConstFn) {
              const tryAssignCheck = emitAssignOp(op, targetVar.cppName, targetVar.kind, "_dummy", "number");
              if (tryAssignCheck !== null) {
                const rhsV = evalDecomposed(expr.right, localScopes);
                const asgnCode = emitAssignOp(op, targetVar.cppName, targetVar.kind, rhsV.code, rhsV.kind);
                curLines.push(`${asgnCode};`);
                flushToNextState();
                return { code: targetVar.cppName, kind: targetVar.kind };
              }
            }
          }

          const lhsV = evalDecomposed(expr.left, localScopes);
          const rhsV = evalDecomposed(expr.right, localScopes);
          const resKind = inferAstExprKind(expr, localScopes);
          const tmp = allocHoistedTemp(resKind);
          curLines.push(`${tmp} = ${emitBinaryPureOp(op, lhsV.code, lhsV.kind, rhsV.code, rhsV.kind)};`);
          flushToNextState();
          return { code: tmp, kind: resKind };
        }

        if (ts.isCallExpression(expr)) {
          const resKind = inferAstExprKind(expr, localScopes);
          if (ts.isPropertyAccessExpression(expr.expression)) {
            const recv = expr.expression.expression;
            const method = expr.expression.name.text;

            if (ts.isIdentifier(recv) && recv.text === "Math") {
              const argVals = expr.arguments.map((a) => evalDecomposed(a, localScopes).code);
              const tmp = allocHoistedTemp("number");
              curLines.push(`${tmp} = ${emitMathCallCode(method, argVals)};`);
              flushToNextState();
              return { code: tmp, kind: "number" };
            }

            if (ts.isIdentifier(recv) && recv.text === "Number") {
              const a0 = expr.arguments[0] ? evalDecomposed(expr.arguments[0], localScopes).code : `${kdZero}(_h)`;
              const tmp = allocHoistedTemp("boolean");
              if (method === "isFinite") curLines.push(`${tmp} = aot_isfinite(${a0});`);
              else if (method === "isNaN") curLines.push(`${tmp} = aot_isnan(${a0});`);
              else if (method === "isInteger") curLines.push(`${tmp} = aot_js_is_integer(_h, ${a0});`);
              else throw new Error(`AOT 不支持 Number.${method}`);
              flushToNextState();
              return { code: tmp, kind: "boolean" };
            }

            if (ts.isIdentifier(recv) && recv.text === "String" && method === "fromCharCode") {
              const a0 = expr.arguments[0] ? evalDecomposed(expr.arguments[0], localScopes).code : `${kdZero}(_h)`;
              const tmp = allocHoistedTemp("string");
              curLines.push(`${tmp} = aot_str_from_char_code(_h, ${a0});`);
              flushToNextState();
              return { code: tmp, kind: "string" };
            }

            if (method === "charCodeAt") {
              const rV = evalDecomposed(recv, localScopes);
              const a0 = expr.arguments[0] ? evalDecomposed(expr.arguments[0], localScopes).code : `${kdZero}(_h)`;
              const tmp = allocHoistedTemp("number");
              curLines.push(`${tmp} = aot_str_char_code_at(_h, ${rV.code}, ${a0});`);
              flushToNextState();
              return { code: tmp, kind: "number" };
            }

            if (method === "push") {
              const rV = evalDecomposed(recv, localScopes);
              const a0 = expr.arguments[0] ? evalDecomposed(expr.arguments[0], localScopes).code : `${kdZero}(_h)`;
              const tmp = allocHoistedTemp("number");
              curLines.push(`${tmp} = aot_vec_push(${rV.code}, ${a0});`);
              flushToNextState();
              return { code: tmp, kind: "number" };
            }
          }

          if (ts.isIdentifier(expr.expression) && moduleFnMap.has(expr.expression.text)) {
            const callee = moduleFnMap.get(expr.expression.text);
            const argCodes = expr.arguments.map((a) => evalDecomposed(a, localScopes).code);
            const callStr = `${callee.cppName}(${["_h", ...argCodes].join(", ")})`;
            if (callee.returnKind === "void") {
              curLines.push(`${callStr};`);
              flushToNextState();
              return { code: "", kind: "void" };
            }
            const tmp = allocHoistedTemp(callee.returnKind);
            curLines.push(`${tmp} = ${callStr};`);
            flushToNextState();
            return { code: tmp, kind: callee.returnKind };
          }
        }

        // Fallback to inline expression lifted into a state step
        const fallbackKind = inferAstExprKind(expr, localScopes);
        const inlineCode = emitInlineExpr(expr, localScopes);
        if (fallbackKind === "void") {
          curLines.push(`${inlineCode};`);
          flushToNextState();
          return { code: "", kind: "void" };
        }
        const tmp = allocHoistedTemp(fallbackKind);
        curLines.push(`${tmp} = ${inlineCode};`);
        flushToNextState();
        return { code: tmp, kind: fallbackKind };
      };

      const emitFlattenedStmt = (stmt, localScopes) => {
        if (ts.isEmptyStatement(stmt)) return;
        if (ts.isBlock(stmt)) {
          const nextScopes = [...localScopes, new Map()];
          for (const s of stmt.statements) {
            emitFlattenedStmt(s, nextScopes);
          }
          return;
        }
        if (ts.isVariableStatement(stmt)) {
          const topScope = localScopes[localScopes.length - 1];
          for (const d of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(d.name)) {
              throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持解构声明：${d.getText(sf)}`);
            }
            const kind = inferCppScalarKind(ts, checker, d.type, d.initializer || d);
            const cppName = allocHoistedTemp(kind, "_l");
            if (d.initializer) {
              const initV = evalDecomposed(d.initializer, localScopes);
              curLines.push(`${cppName} = ${initV.code};`);
              flushToNextState();
            }
            topScope.set(d.name.text, { cppName, kind });
          }
          return;
        }
        if (ts.isExpressionStatement(stmt)) {
          evalDecomposed(stmt.expression, localScopes);
          return;
        }
        if (ts.isReturnStatement(stmt)) {
          if (stmt.expression && retVar !== null) {
            const rv = evalDecomposed(stmt.expression, localScopes);
            curLines.push(`${retVar} = ${rv.code};`);
          }
          states.push({
            id: curId,
            lines: [...curLines, makeUncondJump(exitStateId)],
          });
          curId = allocStateId();
          curLines = [];
          return;
        }
        if (ts.isIfStatement(stmt)) {
          const condV = evalDecomposed(stmt.expression, localScopes);
          const thenEntry = allocStateId();
          const afterIf = allocStateId();
          const elseEntry = stmt.elseStatement ? allocStateId() : afterIf;

          states.push({
            id: curId,
            lines: [...curLines, makeCondJump(toBoolExpr(condV.code, condV.kind), thenEntry, elseEntry)],
          });

          curId = thenEntry;
          curLines = [];
          emitFlattenedStmt(stmt.thenStatement, localScopes);
          states.push({ id: curId, lines: [...curLines, makeUncondJump(afterIf)] });

          if (stmt.elseStatement) {
            curId = elseEntry;
            curLines = [];
            emitFlattenedStmt(stmt.elseStatement, localScopes);
            states.push({ id: curId, lines: [...curLines, makeUncondJump(afterIf)] });
          }

          curId = afterIf;
          curLines = [];
          return;
        }

        // Loop / switch statements emitted cleanly inside current state; returns inside loops route to exit epilogue
        const loopReturnHook = (retExprCode) => {
          if (retExprCode && retVar !== null) {
            return `{ ${retVar} = ${retExprCode}; _st = ${formatHexU32(exitStateId)} ^ _rz; goto _jb_dispatch_end; }`;
          }
          return `{ _st = ${formatHexU32(exitStateId)} ^ _rz; goto _jb_dispatch_end; }`;
        };
        curLines.push(emitInlineStmt(stmt, localScopes, fnMeta.returnKind, loopReturnHook));
        flushToNextState();
      };

      emitFlattenedStmt(fnMeta.decl.body, [rootScope]);

      // Ensure at least 9 real sequential states before adding 6 decoy states (>= 15 total states!)
      const padSink = numericVarsForDecoys[0] || allocHoistedTemp("number", "_pad");
      while (states.length < 9) {
        const cAdd = (nextRandU32() & 0xffff) >>> 0;
        curLines.push(
          `${padSink} = ${padSink} + static_cast<double>((_mz * ${cAdd}u) & 0xffu);`,
        );
        flushToNextState();
      }

      // Close trailing fallthrough state to exitStateId
      states.push({
        id: curId,
        lines: [...curLines, makeUncondJump(exitStateId)],
      });

      // Synthesize 6 distinct, non-mergeable arithmetic decoy states so MSVC /O2 cannot ICF/fold them
      for (let dIdx = 0; dIdx < decoyStateIds.length; dIdx += 1) {
        const dId = decoyStateIds[dIdx];
        const targetState = states[(dIdx * 2 + 1) % states.length].id;
        const targetVar = numericVarsForDecoys[dIdx % numericVarsForDecoys.length] || padSink;
        const fakeConstFn = registerEncodedDouble(((nextRandU32() % 9000) + 101) / 137.0);
        const mathKeys = ["sin", "cos", "sqrt", "exp", "atan", "floor"];
        const fakeMathFn = registerEncodedIndex(MATH1_INDEX[mathKeys[dIdx % mathKeys.length]]);
        const opStr = dIdx % 2 === 0 ? "+" : "-";
        states.push({
          id: dId,
          lines: [
            `${targetVar} = _h->math1[${fakeMathFn}(_h)](${targetVar} ${opStr} ${fakeConstFn}(_h));`,
            `_st = ${formatHexU32(targetState)} ^ _rz; break;`,
          ],
        });
      }

      // Fisher-Yates shuffle of all switch cases to destroy physical address linearity
      for (let i = states.length - 1; i > 0; i -= 1) {
        const j = nextRandU32() % (i + 1);
        const tmp = states[i];
        states[i] = states[j];
        states[j] = tmp;
      }

      const opqSeed = (nextRandU32() | 1) >>> 0;
      const opqMul = ((nextRandU32() << 1) | 1) >>> 0;
      const opqAdd = ((nextRandU32() << 1) | 1) >>> 0;
      const exitDisp = (exitStateId ^ dispatchMask) >>> 0;

      const switchCases = states.map((st) => {
        const caseVal = (st.id ^ dispatchMask) >>> 0;
        return `      case ${formatHexU32(caseVal)}: {\n        ${st.lines.join("\n        ")}\n      }`;
      });

      const allParams = ["const JsBradgeAotHostApi *_h", ...paramDecls].join(", ");
      return [
        `static __declspec(noinline) ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${allParams}) noexcept {`,
        `  const uint32_t _rz = _h->rt_zero;`,
        `  uint32_t _opq = ${formatHexU32(opqSeed)} + _rz;`,
        `  uint32_t _st = ${formatHexU32(entryStateId)} ^ _rz;`,
        ...hoistedDecls.map((d) => `  ${d}`),
        `  while (true) {`,
        `    _opq = _opq * ${formatHexU32(opqMul)} + ${formatHexU32(opqAdd)} + _rz;`,
        `    const uint32_t _mz = ((_opq * (_opq + 1u)) & 1u) | _rz;`,
        `    const uint32_t _disp = (_st + _mz) ^ ${formatHexU32(dispatchMask)};`,
        `    if (_disp == ${formatHexU32(exitDisp)}) break;`,
        `    switch (_disp) {`,
        ...switchCases,
        `      default: goto _jb_dispatch_end;`,
        `    }`,
        `  }`,
        `_jb_dispatch_end:;`,
        fnMeta.returnKind === "void" ? `  return;` : `  return ${retVar};`,
        `}`,
      ].join("\n");
    };

    const stubExportsLines = [
      '"use strict";',
      'Object.defineProperty(exports, "__esModule", { value: true });',
    ];

    for (const fnMeta of moduleFnMap.values()) {
      const fnScope = new Map();
      const paramDecls = fnMeta.decl.parameters.map((p, idx) => {
        if (!ts.isIdentifier(p.name)) {
          throw new Error(`AOT 函数 ${fnMeta.origName} 参数必须为简单标识符。`);
        }
        const pCpp = `_p${idx}`;
        fnScope.set(p.name.text, { cppName: pCpp, kind: fnMeta.paramKinds[idx] });
        return `${cppTypeForKind(fnMeta.paramKinds[idx])} ${pCpp}`;
      });

      if (!fnMeta.decl.body) continue;

      if (fnMeta.isExported) {
        cppModuleSections.push(emitFlattenedExportedFunction(fnMeta, paramDecls, fnScope));

        const wrapperName = nextCppIdent("_wrap");
        const argExtracts = fnMeta.paramKinds.map((pk, idx) => {
          const idxConst = registerEncodedIndex(idx);
          if (pk === "boolean") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) ? (argv[${idx}].num != ${kdZero}(_h)) : false)`;
          }
          if (pk === "string") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 3u && argv[${idx}].str_ptr != nullptr ? AotStr(_h, argv[${idx}].str_ptr, argv[${idx}].str_len) : AotStr(_h))`;
          }
          if (pk === "f32_array") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 4u && argv[${idx}].str_ptr != nullptr ? AotSpan<float>(reinterpret_cast<float *>(const_cast<char *>(argv[${idx}].str_ptr)), argv[${idx}].str_len) : AotSpan<float>())`;
          }
          if (pk === "f64_array") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 5u && argv[${idx}].str_ptr != nullptr ? AotSpan<double>(reinterpret_cast<double *>(const_cast<char *>(argv[${idx}].str_ptr)), argv[${idx}].str_len) : AotSpan<double>())`;
          }
          if (pk === "i32_array") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 6u && argv[${idx}].str_ptr != nullptr ? AotSpan<int32_t>(reinterpret_cast<int32_t *>(const_cast<char *>(argv[${idx}].str_ptr)), argv[${idx}].str_len) : AotSpan<int32_t>())`;
          }
          if (pk === "u32_array") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 7u && argv[${idx}].str_ptr != nullptr ? AotSpan<uint32_t>(reinterpret_cast<uint32_t *>(const_cast<char *>(argv[${idx}].str_ptr)), argv[${idx}].str_len) : AotSpan<uint32_t>())`;
          }
          if (pk === "u8_array") {
            return `(static_cast<size_t>(argc) > ${idxConst}(_h) && argv[${idx}].tag == 8u && argv[${idx}].str_ptr != nullptr ? AotSpan<uint8_t>(reinterpret_cast<uint8_t *>(const_cast<char *>(argv[${idx}].str_ptr)), argv[${idx}].str_len) : AotSpan<uint8_t>())`;
          }
          return `(static_cast<size_t>(argc) > ${idxConst}(_h) ? argv[${idx}].num : ${kdZero}(_h))`;
        });

        const callExpr = `${fnMeta.cppName}(${["_h", ...argExtracts].join(", ")})`;
        if (fnMeta.returnKind === "void") {
          wrapperDefs.push(
            `static int32_t ${wrapperName}(int32_t argc, const JsBradgeAotValue *argv, JsBradgeAotValue *out_res, const JsBradgeAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  ${callExpr};`,
            `  out_res->tag = 0u;`,
            `  return 0;`,
            `}`,
          );
        } else if (fnMeta.returnKind === "boolean") {
          wrapperDefs.push(
            `static int32_t ${wrapperName}(int32_t argc, const JsBradgeAotValue *argv, JsBradgeAotValue *out_res, const JsBradgeAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  const bool r = ${callExpr};`,
            `  out_res->tag = 2u;`,
            `  out_res->num = r ? ${kdOne}(_h) : ${kdZero}(_h);`,
            `  return 0;`,
            `}`,
          );
        } else if (fnMeta.returnKind === "string") {
          wrapperDefs.push(
            `static int32_t ${wrapperName}(int32_t argc, const JsBradgeAotValue *argv, JsBradgeAotValue *out_res, const JsBradgeAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  AotStr s = ${callExpr};`,
            `  const uint32_t slen = static_cast<uint32_t>(s.size());`,
            `  out_res->tag = 3u;`,
            `  out_res->str_ptr = _h->fn_stage_return_str(s.data(), slen);`,
            `  out_res->str_len = slen;`,
            `  return 0;`,
            `}`,
          );
        } else {
          wrapperDefs.push(
            `static int32_t ${wrapperName}(int32_t argc, const JsBradgeAotValue *argv, JsBradgeAotValue *out_res, const JsBradgeAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  out_res->tag = 1u;`,
            `  out_res->num = static_cast<double>(${callExpr});`,
            `  return 0;`,
            `}`,
          );
        }

        const maskedSlot = ((fnMeta.slotId >>> 0) ^ effSlotMask) >>> 0;
        dispatchTableEntries.push({
          maskedSlot,
          wrapperName,
        });

        if (!aotExportRenameMap[fnMeta.origName]) {
          aotExportRenameMap[fnMeta.origName] = `_ax${(aotExportCounter++).toString(36)}`;
        }
        const obfExportName = aotExportRenameMap[fnMeta.origName];
        const jsParamNames = fnMeta.paramKinds.map((_, idx) => `a${idx}`);
        stubExportsLines.push(
          `exports.${obfExportName} = (function(){ const f = function(${jsParamNames.join(", ")}) { return globalThis.__jsb_a(${fnMeta.slotId}${jsParamNames.length ? ", " + jsParamNames.join(", ") : ""}); }; f._s = ${fnMeta.slotId}; return f; })();`,
        );
        exportedManifestEntries.push({
          relPath: fileInfo.relPath,
          exportName: fnMeta.origName,
          cppName: fnMeta.cppName,
          obfuscatedExportName: obfExportName,
          slotId: fnMeta.slotId,
        });
      } else {
        const bodyCode = emitInlineStmt(fnMeta.decl.body, [fnScope], fnMeta.returnKind);
        const allParams = ["const JsBradgeAotHostApi *_h", ...paramDecls].join(", ");
        cppModuleSections.push(
          `static __forceinline ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${allParams}) noexcept ${bodyCode}`,
        );
      }
    }

    const relJs = String(fileInfo.relPath).replace(/\\/g, "/").replace(/\.ts$/, ".js");
    stubSourcesByRelJs[relJs] = stubExportsLines.join("\n") + "\n";
  }

  // Synthesize 4 full-bodied decoy AOT functions + wrappers into kDispatchTable so static analysis
  // cannot even tell how many real business functions exist without .jse's session_slot_mask!
  const decoyFnDefs = [];
  for (let d = 0; d < 4; d += 1) {
    const decoyFnName = nextCppIdent("_dfn");
    const decoyWrapName = nextCppIdent("_dwrap");
    const decoySlot = allocSlotId();
    const maskedDecoySlot = ((decoySlot >>> 0) ^ effSlotMask) >>> 0;
    const dMask = (nextRandU32() | 1) >>> 0;
    const dStates = Array.from({ length: 12 }, () => ((nextRandU32() & 0x7fffefff) | 0x20001) >>> 0);
    const dExit = ((nextRandU32() & 0x7fffefff) | 0x40001) >>> 0;
    const cA = registerEncodedDouble(((nextRandU32() % 5000) + 17) / 100.0);
    const cB = registerEncodedDouble(((nextRandU32() % 7000) + 29) / 1000.0);
    const mA = registerEncodedIndex(d % 10);
    const mB = registerEncodedIndex((d + 3) % 5);

    const caseLines = dStates.map((sid, idx) => {
      const nextSid = idx + 1 < dStates.length ? dStates[idx + 1] : dExit;
      const altSid = dStates[(idx + 5) % dStates.length];
      const cv = (sid ^ dMask) >>> 0;
      const body = idx % 3 === 0
        ? `acc = _h->math1[${mA}(_h)](acc + ${cA}(_h));`
        : idx % 3 === 1
          ? `acc = _h->math2[${mB}(_h)](acc, ${cB}(_h) + b);`
          : `acc = static_cast<double>(aot_mba_xor(aot_to_i32(_h, acc), aot_to_i32(_h, a), _rz));`;
      return `      case ${formatHexU32(cv)}: { ${body} _st = (_mz == 0u) ? (${formatHexU32(nextSid)} ^ _rz) : ${formatHexU32(altSid)}; break; }`;
    });

    decoyFnDefs.push(
      `static __declspec(noinline) double ${decoyFnName}(const JsBradgeAotHostApi *_h, double a, double b) noexcept {`,
      `  const uint32_t _rz = _h->rt_zero;`,
      `  uint32_t _opq = ${formatHexU32((nextRandU32() | 1) >>> 0)} + _rz;`,
      `  uint32_t _st = ${formatHexU32(dStates[0])} ^ _rz;`,
      `  double acc = a + b;`,
      `  while (true) {`,
      `    _opq = _opq * 1664525u + 1013904223u + _rz;`,
      `    const uint32_t _mz = ((_opq * (_opq + 1u)) & 1u) | _rz;`,
      `    const uint32_t _disp = (_st + _mz) ^ ${formatHexU32(dMask)};`,
      `    if (_disp == ${formatHexU32((dExit ^ dMask) >>> 0)}) break;`,
      `    switch (_disp) {`,
      ...caseLines,
      `      default: return acc;`,
      `    }`,
      `  }`,
      `  return acc;`,
      `}`,
      `static int32_t ${decoyWrapName}(int32_t argc, const JsBradgeAotValue *argv, JsBradgeAotValue *out_res, const JsBradgeAotHostApi *_h) noexcept {`,
      `  const double a = argc > 0 ? argv[0].num : ${kdZero}(_h);`,
      `  const double b = argc > 1 ? argv[1].num : ${kdOne}(_h);`,
      `  out_res->tag = 1u;`,
      `  out_res->num = ${decoyFnName}(_h, a, b);`,
      `  return 0;`,
      `}`,
    );
    dispatchTableEntries.push({
      maskedSlot: maskedDecoySlot,
      wrapperName: decoyWrapName,
    });
  }

  // Shuffle dispatch table entries so real and decoy slots are indistinguishable
  for (let i = dispatchTableEntries.length - 1; i > 0; i -= 1) {
    const j = nextRandU32() % (i + 1);
    const tmp = dispatchTableEntries[i];
    dispatchTableEntries[i] = dispatchTableEntries[j];
    dispatchTableEntries[j] = tmp;
  }

  const fullCppSource = [
    "#include <stddef.h>",
    "#include <stdint.h>",
    "",
    '// Required by MSVC x64 when compiling floating-point code under /NODEFAULTLIB',
    'extern "C" int _fltused = 0;',
    "",
    'extern "C" void *memcpy(void *dst, const void *src, size_t n);',
    'extern "C" void *memset(void *dst, int c, size_t n);',
    "#pragma function(memcpy, memset)",
    'extern "C" void *memcpy(void *dst, const void *src, size_t n) {',
    "  auto *d = static_cast<volatile uint8_t *>(dst);",
    "  const auto *s = static_cast<const uint8_t *>(src);",
    "  for (size_t i = 0; i < n; ++i) d[i] = s[i];",
    "  return dst;",
    "}",
    'extern "C" void *memset(void *dst, int c, size_t n) {',
    "  auto *d = static_cast<volatile uint8_t *>(dst);",
    "  const uint8_t b = static_cast<uint8_t>(c);",
    "  for (size_t i = 0; i < n; ++i) d[i] = b;",
    "  return dst;",
    "}",
    "",
    "struct JsBradgeAotValue {",
    "  uint8_t tag;",
    "  uint8_t flags;",
    "  uint16_t reserved16;",
    "  uint32_t str_len;",
    "  double num;",
    "  const char *str_ptr;",
    "};",
    "",
    "struct JsBradgeAotHostApi {",
    "  uint32_t session_slot_mask;",
    "  uint32_t rt_zero;",
    "  uint64_t const_unmask_key;",
    "  double (*math1[15])(double);",
    "  double (*math2[5])(double, double);",
    "  void *(*fn_alloc)(size_t);",
    "  void (*fn_free)(void *);",
    "  const char *(*fn_stage_return_str)(const char *, uint32_t);",
    "  const char *(*fn_f64_to_str)(double, uint32_t *);",
    "};",
    "",
    "namespace {",
    "",
    "__forceinline uint64_t aot_f64_to_bits(double v) noexcept {",
    "  union { double d; uint64_t u; } conv{};",
    "  conv.d = v;",
    "  return conv.u;",
    "}",
    "",
    "__forceinline double aot_bits_to_f64(uint64_t u) noexcept {",
    "  union { uint64_t u; double d; } conv{};",
    "  conv.u = u;",
    "  return conv.d;",
    "}",
    "",
    "__forceinline bool aot_isnan(double v) noexcept {",
    "  return (aot_f64_to_bits(v) & 0x7fffffffffffffffull) > 0x7ff0000000000000ull;",
    "}",
    "",
    "__forceinline bool aot_isfinite(double v) noexcept {",
    "  return (aot_f64_to_bits(v) & 0x7ff0000000000000ull) != 0x7ff0000000000000ull;",
    "}",
    "",
    "__forceinline double aot_quiet_nan(const JsBradgeAotHostApi *_h) noexcept {",
    "  return aot_bits_to_f64(0x7ff8000000000000ull | static_cast<uint64_t>(_h->rt_zero));",
    "}",
    "",
    "__forceinline double aot_pos_inf(const JsBradgeAotHostApi *_h) noexcept {",
    "  return aot_bits_to_f64(0x7ff0000000000000ull | static_cast<uint64_t>(_h->rt_zero));",
    "}",
    "",
    "// Mixed Boolean-Arithmetic (MBA) non-trivial bitwise identities",
    "__forceinline int32_t aot_mba_xor(int32_t a, int32_t b, uint32_t rz) noexcept {",
    "  const uint32_t ua = static_cast<uint32_t>(a);",
    "  const uint32_t ub = static_cast<uint32_t>(b);",
    "  return static_cast<int32_t>(((ua | ub) - (ua & ub)) ^ rz);",
    "}",
    "",
    "__forceinline int32_t aot_mba_and(int32_t a, int32_t b, uint32_t rz) noexcept {",
    "  const uint32_t ua = static_cast<uint32_t>(a);",
    "  const uint32_t ub = static_cast<uint32_t>(b);",
    "  return static_cast<int32_t>(((ua + ub) - (ua | ub)) ^ rz);",
    "}",
    "",
    "__forceinline int32_t aot_mba_or(int32_t a, int32_t b, uint32_t rz) noexcept {",
    "  const uint32_t ua = static_cast<uint32_t>(a);",
    "  const uint32_t ub = static_cast<uint32_t>(b);",
    "  return static_cast<int32_t>(((ua ^ ub) + ((ua & ub) << 1u)) ^ rz);",
    "}",
    "",
    "// CRT-free lightweight UTF-8 string container backed by host allocator",
    "class AotStr {",
    " public:",
    "  explicit AotStr(const JsBradgeAotHostApi *h = nullptr) noexcept : h_(h), data_(nullptr), len_(0) {}",
    "  AotStr(const JsBradgeAotHostApi *h, size_t n) noexcept : h_(h), data_(nullptr), len_(n) {",
    "    if (h_ && n > 0) {",
    "      data_ = static_cast<char *>(h_->fn_alloc(n + 1u));",
    "      if (data_) { memset(data_, 0, n + 1u); } else { len_ = 0; }",
    "    }",
    "  }",
    "  AotStr(const JsBradgeAotHostApi *h, const char *p, size_t n) noexcept : h_(h), data_(nullptr), len_(n) {",
    "    if (h_ && p && n > 0) {",
    "      data_ = static_cast<char *>(h_->fn_alloc(n + 1u));",
    "      if (data_) { memcpy(data_, p, n); data_[n] = '\\0'; } else { len_ = 0; }",
    "    }",
    "  }",
    "  ~AotStr() noexcept { reset(); }",
    "  AotStr(const AotStr &o) noexcept : h_(o.h_), data_(nullptr), len_(o.len_) {",
    "    if (h_ && o.data_ && len_ > 0) {",
    "      data_ = static_cast<char *>(h_->fn_alloc(len_ + 1u));",
    "      if (data_) { memcpy(data_, o.data_, len_); data_[len_] = '\\0'; } else { len_ = 0; }",
    "    }",
    "  }",
    "  AotStr(AotStr &&o) noexcept : h_(o.h_), data_(o.data_), len_(o.len_) {",
    "    o.data_ = nullptr; o.len_ = 0;",
    "  }",
    "  AotStr &operator=(const AotStr &o) noexcept {",
    "    if (this == &o) return *this;",
    "    reset();",
    "    h_ = o.h_;",
    "    len_ = o.len_;",
    "    if (h_ && o.data_ && len_ > 0) {",
    "      data_ = static_cast<char *>(h_->fn_alloc(len_ + 1u));",
    "      if (data_) { memcpy(data_, o.data_, len_); data_[len_] = '\\0'; } else { len_ = 0; }",
    "    }",
    "    return *this;",
    "  }",
    "  AotStr &operator=(AotStr &&o) noexcept {",
    "    if (this == &o) return *this;",
    "    reset();",
    "    h_ = o.h_; data_ = o.data_; len_ = o.len_;",
    "    o.data_ = nullptr; o.len_ = 0;",
    "    return *this;",
    "  }",
    "  void reset() noexcept {",
    "    if (data_ && h_) {",
    "      memset(data_, 0, len_);",
    "      h_->fn_free(data_);",
    "    }",
    "    data_ = nullptr;",
    "    len_ = 0;",
    "  }",
    "  size_t size() const noexcept { return len_; }",
    "  const char *data() const noexcept { return data_ ? data_ : \"\"; }",
    "  char *mut_data() noexcept { return data_; }",
    "  char operator[](size_t i) const noexcept { return (data_ && i < len_) ? data_[i] : '\\0'; }",
    "  bool operator==(const AotStr &o) const noexcept {",
    "    if (len_ != o.len_) return false;",
    "    for (size_t i = 0; i < len_; ++i) if (data_[i] != o.data_[i]) return false;",
    "    return true;",
    "  }",
    "  bool operator!=(const AotStr &o) const noexcept { return !(*this == o); }",
    " private:",
    "  const JsBradgeAotHostApi *h_;",
    "  char *data_;",
    "  size_t len_;",
    "};",
    "",
    "// CRT-free lightweight double array container backed by host allocator",
    "class AotVec {",
    " public:",
    "  explicit AotVec(const JsBradgeAotHostApi *h = nullptr) noexcept : h_(h), data_(nullptr), len_(0), cap_(0) {}",
    "  ~AotVec() noexcept { reset(); }",
    "  AotVec(const AotVec &o) noexcept : h_(o.h_), data_(nullptr), len_(o.len_), cap_(o.len_) {",
    "    if (h_ && o.data_ && len_ > 0) {",
    "      data_ = static_cast<double *>(h_->fn_alloc(len_ * sizeof(double)));",
    "      if (data_) { memcpy(data_, o.data_, len_ * sizeof(double)); } else { len_ = 0; cap_ = 0; }",
    "    }",
    "  }",
    "  AotVec(AotVec &&o) noexcept : h_(o.h_), data_(o.data_), len_(o.len_), cap_(o.cap_) {",
    "    o.data_ = nullptr; o.len_ = 0; o.cap_ = 0;",
    "  }",
    "  AotVec &operator=(const AotVec &o) noexcept {",
    "    if (this == &o) return *this;",
    "    reset();",
    "    h_ = o.h_; len_ = o.len_; cap_ = o.len_;",
    "    if (h_ && o.data_ && len_ > 0) {",
    "      data_ = static_cast<double *>(h_->fn_alloc(len_ * sizeof(double)));",
    "      if (data_) { memcpy(data_, o.data_, len_ * sizeof(double)); } else { len_ = 0; cap_ = 0; }",
    "    }",
    "    return *this;",
    "  }",
    "  AotVec &operator=(AotVec &&o) noexcept {",
    "    if (this == &o) return *this;",
    "    reset();",
    "    h_ = o.h_; data_ = o.data_; len_ = o.len_; cap_ = o.cap_;",
    "    o.data_ = nullptr; o.len_ = 0; o.cap_ = 0;",
    "    return *this;",
    "  }",
    "  void reset() noexcept {",
    "    if (data_ && h_) h_->fn_free(data_);",
    "    data_ = nullptr; len_ = 0; cap_ = 0;",
    "  }",
    "  size_t size() const noexcept { return len_; }",
    "  double operator[](size_t i) const noexcept { return data_[i]; }",
    "  double &operator[](size_t i) noexcept { return data_[i]; }",
    "  void ensure_cap(size_t need) noexcept {",
    "    if (!h_ || need <= cap_) return;",
    "    size_t ncap = cap_ == 0 ? 8u : cap_ * 2u;",
    "    while (ncap < need) ncap *= 2u;",
    "    auto *nbuf = static_cast<double *>(h_->fn_alloc(ncap * sizeof(double)));",
    "    if (!nbuf) return;",
    "    if (data_ && len_ > 0) memcpy(nbuf, data_, len_ * sizeof(double));",
    "    if (data_) h_->fn_free(data_);",
    "    data_ = nbuf; cap_ = ncap;",
    "  }",
    "  AotVec &push(double v) noexcept {",
    "    ensure_cap(len_ + 1u);",
    "    if (len_ < cap_) data_[len_++] = v;",
    "    return *this;",
    "  }",
    "  void resize(size_t n, double fill) noexcept {",
    "    ensure_cap(n);",
    "    if (n > cap_) return;",
    "    for (size_t i = len_; i < n; ++i) data_[i] = fill;",
    "    len_ = n;",
    "  }",
    " private:",
    "  const JsBradgeAotHostApi *h_;",
    "  double *data_;",
    "  size_t len_;",
    "  size_t cap_;",
    "};",
    "",
    ...cppConstHelpers,
    "",
    ...cppStringHelpers,
    "",
    "__forceinline int32_t aot_to_i32(const JsBradgeAotHostApi *_h, double x) noexcept {",
    `  const double z = ${kdZero}(_h);`,
    "  if (!aot_isfinite(x) || x == z) return 0;",
    `  const double two32 = ${kdTwo32}(_h);`,
    `  const double tr = _h->math1[${kxTruncCore}(_h)](x);`,
    `  const double t = _h->math2[${kxFmodCore}(_h)](tr, two32);`,
    "  int64_t i64 = static_cast<int64_t>(t);",
    "  if (i64 < 0) i64 += 4294967296ll;",
    "  return static_cast<int32_t>(static_cast<uint32_t>(i64));",
    "}",
    "",
    "__forceinline uint32_t aot_to_u32(const JsBradgeAotHostApi *_h, double x) noexcept {",
    "  return static_cast<uint32_t>(aot_to_i32(_h, x));",
    "}",
    "",
    "__forceinline double aot_js_imul(const JsBradgeAotHostApi *_h, double a, double b) noexcept {",
    "  return static_cast<double>(static_cast<int32_t>(aot_to_u32(_h, a) * aot_to_u32(_h, b)));",
    "}",
    "",
    "__forceinline double aot_js_round(const JsBradgeAotHostApi *_h, double x) noexcept {",
    "  if (!aot_isfinite(x)) return x;",
    `  return _h->math1[${kxFloorCore}(_h)](x + ${kdHalf}(_h));`,
    "}",
    "",
    "__forceinline double aot_js_sign(const JsBradgeAotHostApi *_h, double x) noexcept {",
    `  const double z = ${kdZero}(_h);`,
    "  if (aot_isnan(x) || x == z) return x;",
    `  return x > z ? ${kdOne}(_h) : ${kdNegOne}(_h);`,
    "}",
    "",
    "__forceinline bool aot_js_is_integer(const JsBradgeAotHostApi *_h, double x) noexcept {",
    `  return aot_isfinite(x) && _h->math1[${kxFloorCore}(_h)](x) == x;`,
    "}",
    "",
    "__forceinline double aot_js_clz32(const JsBradgeAotHostApi *_h, double x) noexcept {",
    "  uint32_t u = aot_to_u32(_h, x);",
    `  if (u == 0u) return ${kdThirtyTwo}(_h);`,
    "  uint32_t n = 0u;",
    "  while ((u & 0x80000000u) == 0u) { ++n; u <<= 1u; }",
    "  return static_cast<double>(n);",
    "}",
    "",
    "template <typename T>",
    "struct AotSpan {",
    "  T *ptr;",
    "  size_t len;",
    "  constexpr AotSpan() noexcept : ptr(nullptr), len(0) {}",
    "  constexpr AotSpan(T *p, size_t n) noexcept : ptr(p), len(n) {}",
    "  size_t size() const noexcept { return len; }",
    "};",
    "",
    "__forceinline bool aot_try_index(const JsBradgeAotHostApi *_h, double idx, size_t limit, size_t &out_i) noexcept {",
    `  const double z = ${kdZero}(_h);`,
    `  const double max_u32 = ${kdTwo32}(_h);`,
    "  if (!aot_isfinite(idx) || idx < z || idx >= max_u32) return false;",
    "  const uint64_t u = static_cast<uint64_t>(idx);",
    "  if (static_cast<double>(u) != idx || u >= limit) return false;",
    "  out_i = static_cast<size_t>(u);",
    "  return true;",
    "}",
    "",
    "__forceinline double aot_vec_at(const JsBradgeAotHostApi *_h, const AotVec &v, double idx) noexcept {",
    "  size_t i = 0u;",
    "  if (!aot_try_index(_h, idx, v.size(), i)) return aot_quiet_nan(_h);",
    "  return v[i];",
    "}",
    "",
    "template <typename T>",
    "__forceinline double aot_vec_at(const JsBradgeAotHostApi *_h, const AotSpan<T> &s, double idx) noexcept {",
    "  size_t i = 0u;",
    `  if (s.ptr == nullptr || !aot_try_index(_h, idx, s.len, i)) return ${kdZero}(_h);`,
    "  return static_cast<double>(s.ptr[i]);",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotVec &v, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (aot_try_index(_h, idx, 67108864u, i)) {",
    `    if (i >= v.size()) v.resize(i + 1u, ${kdZero}(_h));`,
    "    if (i < v.size()) v[i] = val;",
    "  }",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotSpan<float> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = static_cast<float>(val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotSpan<double> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = val;",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotSpan<int32_t> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = aot_to_i32(_h, val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotSpan<uint32_t> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = aot_to_u32(_h, val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const JsBradgeAotHostApi *_h, AotSpan<uint8_t> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = static_cast<uint8_t>(aot_to_u32(_h, val) & 0xffu);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_push(AotVec &v, double val) noexcept {",
    "  v.push(val);",
    "  return static_cast<double>(v.size());",
    "}",
    "",
    "__forceinline double aot_str_char_code_at(const JsBradgeAotHostApi *_h, const AotStr &s, double idx) noexcept {",
    "  size_t i = 0u;",
    "  if (!aot_try_index(_h, idx, s.size(), i)) return aot_quiet_nan(_h);",
    "  return static_cast<double>(static_cast<uint8_t>(s[i]));",
    "}",
    "",
    "__forceinline AotStr aot_str_from_char_code(const JsBradgeAotHostApi *_h, double code) noexcept {",
    "  const char ch = static_cast<char>(aot_to_u32(_h, code) & 0xffu);",
    "  return AotStr(_h, &ch, 1u);",
    "}",
    "",
    "__forceinline const AotStr &aot_as_str(const JsBradgeAotHostApi *, const AotStr &s) noexcept { return s; }",
    "__forceinline AotStr aot_as_str(const JsBradgeAotHostApi *_h, double v) noexcept {",
    "  uint32_t len = 0u;",
    "  const char *p = _h->fn_f64_to_str(v, &len);",
    "  return AotStr(_h, p, len);",
    "}",
    "__forceinline AotStr aot_as_str(const JsBradgeAotHostApi *_h, bool b) noexcept {",
    "  return b ? AotStr(_h, \"true\", 4u) : AotStr(_h, \"false\", 5u);",
    "}",
    "",
    "__forceinline AotStr aot_str_concat(const JsBradgeAotHostApi *_h, const AotStr &a, const AotStr &b) noexcept {",
    "  AotStr out(_h, a.size() + b.size());",
    "  if (out.mut_data()) {",
    "    if (a.size() > 0) memcpy(out.mut_data(), a.data(), a.size());",
    "    if (b.size() > 0) memcpy(out.mut_data() + a.size(), b.data(), b.size());",
    "  }",
    "  return out;",
    "}",
    "",
    ...cppModuleSections,
    "",
    ...wrapperDefs,
    "",
    ...decoyFnDefs,
    "",
    "using AotSlotHandlerFn = int32_t (*)(",
    "    int32_t,",
    "    const JsBradgeAotValue *,",
    "    JsBradgeAotValue *,",
    "    const JsBradgeAotHostApi *) noexcept;",
    "",
    "struct AotMaskedSlotEntry {",
    "  uint32_t masked_slot;",
    "  uint32_t pad_guard;",
    "  AotSlotHandlerFn handler;",
    "};",
    "",
    `static constexpr AotMaskedSlotEntry kDispatchTable[${dispatchTableEntries.length}] = {`,
    ...dispatchTableEntries.map((e, idx) => `  { ${formatHexU32(e.maskedSlot)}, ${formatHexU32((0x9e3779b9 ^ Math.imul(idx + 1, 0x85ebca6b)) >>> 0)}, &${e.wrapperName} },`),
    "};",
    "",
    "} // namespace",
    "",
    'extern "C" int __stdcall jb_dll_entry(void *, uint32_t, void *) {',
    "  return 1;",
    "}",
    "",
    'extern "C" __declspec(dllexport) int32_t jb_k0(',
    "    uint32_t slot_id,",
    "    int32_t argc,",
    "    const JsBradgeAotValue *argv,",
    "    JsBradgeAotValue *out_result,",
    "    const JsBradgeAotHostApi *host) {",
    "  if (out_result == nullptr || host == nullptr) return -1;",
    "  memset(out_result, 0, sizeof(JsBradgeAotValue));",
    "  const uint32_t target = slot_id ^ host->session_slot_mask;",
    "  AotSlotHandlerFn matched = nullptr;",
    `  for (size_t i = 0; i < ${dispatchTableEntries.length}u; ++i) {`,
    "    if (kDispatchTable[i].masked_slot == target) {",
    "      matched = kDispatchTable[i].handler;",
    "    }",
    "  }",
    "  if (matched == nullptr) return -2;",
    "  return matched(argc, argv, out_result, host);",
    "}",
    "",
  ].join("\n");

  return {
    cppSource: fullCppSource,
    stubSourcesByRelJs,
    exportedManifestEntries,
    aotExportRenameMap,
    sessionSlotMask: effSlotMask,
    constUnmaskKeyBigInt: effConstKey64,
    encodedNumericValues: Array.from(sensitiveFloatLiterals),
  };
}

function extractEntryRvaAndStripPeExportsAndMetadata(rawPeBuffer) {
  const pe = Buffer.from(rawPeBuffer);
  if (pe.length < 0x200 || pe.readUInt16LE(0) !== 0x5a4d) {
    throw new Error("AOT 编译器输出不是有效的 PE64 镜像。");
  }
  const peOff = pe.readUInt32LE(0x3c);
  if (peOff + 24 > pe.length || pe.readUInt32LE(peOff) !== 0x00004550) {
    throw new Error("AOT PE NT Header 无效。");
  }
  const numSections = pe.readUInt16LE(peOff + 6);
  const optSize = pe.readUInt16LE(peOff + 20);
  const optOff = peOff + 24;
  if (pe.readUInt16LE(optOff) !== 0x020b) {
    throw new Error("AOT 镜像必须为 x86_64 PE32+ 格式。");
  }

  // Verify zero external DLL imports & zero TLS directory (required for self-contained in-memory mapping)
  const impRva = pe.readUInt32LE(optOff + 120);
  const impSz = pe.readUInt32LE(optOff + 124);
  if (impRva !== 0 || impSz !== 0) {
    throw new Error(`AOT 镜像不应包含任何外部 OS 导入表（impRva=${impRva}, impSz=${impSz}）。`);
  }
  const tlsRva = pe.readUInt32LE(optOff + 184);
  if (tlsRva !== 0) {
    throw new Error("AOT 镜像不应包含 TLS 目录。");
  }

  const sections = [];
  for (let i = 0; i < numSections; i += 1) {
    const so = optOff + optSize + i * 40;
    const rawName = pe.subarray(so, so + 8).toString("ascii").replace(/\0+$/g, "");
    if (rawName.startsWith(".CRT")) {
      throw new Error(`AOT 镜像不应包含动态 C++ 初始化节 (${rawName})。`);
    }
    sections.push({
      name: rawName,
      virtualSize: pe.readUInt32LE(so + 8),
      virtualAddress: pe.readUInt32LE(so + 12),
      sizeOfRawData: pe.readUInt32LE(so + 16),
      pointerToRawData: pe.readUInt32LE(so + 20),
    });
  }

  const rvaToOff = (rva) => {
    const sec = sections.find(
      (s) => rva >= s.virtualAddress && rva < s.virtualAddress + Math.max(s.virtualSize, s.sizeOfRawData),
    );
    return sec ? sec.pointerToRawData + (rva - sec.virtualAddress) : -1;
  };

  const expRva = pe.readUInt32LE(optOff + 112);
  const expSz = pe.readUInt32LE(optOff + 116);
  if (expRva === 0 || expSz < 40) {
    throw new Error("无法在临时 AOT 镜像中定位入口导出目录。");
  }

  const expOff = rvaToOff(expRva);
  const numNames = pe.readUInt32LE(expOff + 24);
  const addrOfFunctions = rvaToOff(pe.readUInt32LE(expOff + 28));
  const addrOfNames = rvaToOff(pe.readUInt32LE(expOff + 32));
  const addrOfOrdinals = rvaToOff(pe.readUInt32LE(expOff + 36));

  let entryRva = 0;
  for (let i = 0; i < numNames; i += 1) {
    const nameOff = rvaToOff(pe.readUInt32LE(addrOfNames + i * 4));
    let end = nameOff;
    while (end < pe.length && pe[end] !== 0) end += 1;
    const sym = pe.subarray(nameOff, end).toString("utf8");
    if (sym === "jb_k0") {
      const ord = pe.readUInt16LE(addrOfOrdinals + i * 2);
      entryRva = pe.readUInt32LE(addrOfFunctions + ord * 4);
      break;
    }
  }
  if (entryRva === 0) {
    throw new Error("无法在 AOT 镜像中解析 jb_k0 入口 RVA。");
  }

  // Physically wipe the entire IMAGE_EXPORT_DIRECTORY + symbol/DLL strings + DataDirectory[0]!
  pe.fill(0, expOff, expOff + expSz);
  pe.writeUInt32LE(0, optOff + 112);
  pe.writeUInt32LE(0, optOff + 116);

  // Wipe DOS stub & MSVC Rich Header [0x40 .. peOff), timestamps, linker version, and checksum
  if (peOff > 0x40) {
    pe.fill(0, 0x40, peOff);
  }
  pe.writeUInt32LE(0, peOff + 8); // TimeDateStamp
  pe.writeUInt8(0, optOff + 2);   // MajorLinkerVersion
  pe.writeUInt8(0, optOff + 3);   // MinorLinkerVersion
  pe.writeUInt32LE(0, optOff + 64); // CheckSum

  const textSec = sections.find((s) => s.name === ".text") || null;
  return {
    strippedPeBuffer: pe,
    entryRva: entryRva >>> 0,
    textSection: textSec,
    sections,
  };
}

function parseMsvcMapFunctionRanges(mapText, textSection, exportedManifestEntries) {
  if (!mapText || !textSection) return [];
  const syms = [];
  for (const line of String(mapText).split(/\r?\n/)) {
    // Format: 0001:000001a0       ?_fn_2@?A0x...@@YANPEBUJsBradgeAotHostApi@@NN@Z 00000001800011a0 f   aot_unit.obj
    const m = line.match(/^\s*0001:([0-9a-fA-F]{8})\s+(\S+)\s+[0-9a-fA-F]{16}\s+f\b/);
    if (m) {
      const textOffset = parseInt(m[1], 16) >>> 0;
      syms.push({
        textOffset,
        rva: (textSection.virtualAddress + textOffset) >>> 0,
        mangled: m[2],
      });
    }
  }
  syms.sort((a, b) => a.textOffset - b.textOffset);
  const textEndOffset = Math.min(textSection.virtualSize, textSection.sizeOfRawData);

  const results = [];
  for (const entry of exportedManifestEntries) {
    const idx = syms.findIndex(
      (s) => s.mangled.includes(`?${entry.cppName}@`) || s.mangled === entry.cppName,
    );
    if (idx < 0) continue;
    const startOff = syms[idx].textOffset;
    const endOff = idx + 1 < syms.length ? syms[idx + 1].textOffset : textEndOffset;
    results.push({
      exportName: entry.exportName,
      cppName: entry.cppName,
      rawFileStart: textSection.pointerToRawData + startOff,
      rawFileEnd: textSection.pointerToRawData + endOff,
      codeByteLength: Math.max(0, endOff - startOff),
    });
  }
  return results;
}

function compileProjectAotNativeDll({
  repoRoot,
  aotFiles,
  masterKey32,
  workParentDir,
  dllFileName = "jsbradge_aot.dll",
}) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
  const vcvars64 = resolveMsvcVcvars64();
  if (!vcvars64) {
    throw new Error(
      "检测到项目包含 *.aot.ts 原生机器码模块，但未找到 Visual Studio C++ 工具链 (vcvars64.bat)；请安装 VS C++ Build Tools 或设置 JSBRADGE_MSVC_VCVARS64。",
    );
  }

  const resolvedWorkParent = path.resolve(String(workParentDir || process.cwd()));
  fs.mkdirSync(resolvedWorkParent, { recursive: true });
  const buildDir = fs.mkdtempSync(path.join(resolvedWorkParent, "aot-cpp-"));
  try {
    const cppPath = path.join(buildDir, "aot_unit.cpp");
    const outDllPath = path.join(buildDir, dllFileName);
    const outMapPath = path.join(buildDir, "aot_unit.map");
    const batPath = path.join(buildDir, "build_aot.bat");

    fs.writeFileSync(
      batPath,
      [
        "@echo off",
        `call "${vcvars64}" >nul`,
        "if errorlevel 1 exit /b %errorlevel%",
        `cl.exe /nologo /O2 /Ob1 /Oi /Ot /GS- /Gs9999999 /EHs-c- /GR- /Zl /std:c++20 /LD "${cppPath}" /Fo"${path.join(buildDir, "aot_unit.obj")}" /Fe"${outDllPath}" /link /NODEFAULTLIB /ENTRY:jb_dll_entry /OPT:REF /OPT:ICF /INCREMENTAL:NO /DEBUG:NONE /NOCOFFGRPINFO /MAP:"${outMapPath}"`,
        "exit /b %errorlevel%",
        "",
      ].join("\r\n"),
      "utf8",
    );

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const slotSeedBuffer = crypto.randomBytes(16);
      const sessionSlotMask = ((crypto.randomBytes(4).readUInt32LE(0) | 0x10204081) >>> 0);
      let constUnmaskKeyBigInt = crypto.randomBytes(8).readBigUInt64LE(0);
      if (constUnmaskKeyBigInt === 0n) constUnmaskKeyBigInt = 0x73a9d15be4c28f11n;

      const generated = compileAotTsFilesToCppSource({
        ts,
        aotFiles,
        slotSeedBuffer,
        sessionSlotMask,
        constUnmaskKeyBigInt,
      });

      if (generated.exportedManifestEntries.length === 0) {
        return { hasAotModules: false };
      }

      fs.rmSync(outDllPath, { force: true });
      fs.writeFileSync(cppPath, generated.cppSource, "utf8");

      const res = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", batPath], {
        cwd: buildDir,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (res.error) throw res.error;
      if (res.status !== 0 || !fs.existsSync(outDllPath)) {
        throw new Error(
          `*.aot.ts 原生机器码编译失败（退出码=${res.status}）：\n${res.stdout || ""}\n${res.stderr || ""}`,
        );
      }

      const rawLinkedPe = fs.readFileSync(outDllPath);
      const mapText = fs.existsSync(outMapPath) ? fs.readFileSync(outMapPath, "utf8") : "";
      const { strippedPeBuffer, entryRva, textSection, sections } =
        extractEntryRvaAndStripPeExportsAndMetadata(rawLinkedPe);

      // Guard against rare accidental 4-byte float pattern collisions across x86_64 instruction or section boundaries
      let hasAccidentalFloatCollision = false;
      if (attempt < 9 && Array.isArray(generated.encodedNumericValues)) {
        const secSlices = [];
        for (const s of sections || []) {
          if (s.name === ".text" || s.name === ".rdata" || s.name === ".data") {
            const len = Math.min(s.virtualSize || s.sizeOfRawData, s.sizeOfRawData);
            secSlices.push(strippedPeBuffer.subarray(s.pointerToRawData, s.pointerToRawData + len));
          }
        }
        const secConcat = secSlices.length > 0 ? Buffer.concat(secSlices) : strippedPeBuffer;
        for (const numVal of generated.encodedNumericValues) {
          const f32 = Buffer.alloc(4);
          f32.writeFloatLE(numVal, 0);
          const f64 = Buffer.alloc(8);
          f64.writeDoubleLE(numVal, 0);
          if (secConcat.includes(f32) || secConcat.includes(f64)) {
            hasAccidentalFloatCollision = true;
            break;
          }
        }
      }
      if (hasAccidentalFloatCollision) {
        continue;
      }

      const functionCodeRanges = parseMsvcMapFunctionRanges(
        mapText,
        textSection,
        generated.exportedManifestEntries,
      );

      const constKeyBuf = Buffer.alloc(8);
      constKeyBuf.writeBigUInt64LE(constUnmaskKeyBigInt, 0);
      const dllHmacHex = masterKey32 ? computeAotDllHmacHex(masterKey32, strippedPeBuffer) : "";
      const dllSha256 = crypto.createHash("sha256").update(strippedPeBuffer).digest("hex");

      return {
        hasAotModules: true,
        rawAotPeBuffer: strippedPeBuffer,
        dllBuffer: strippedPeBuffer,
        dllBytes: strippedPeBuffer.length,
        dllSha256,
        dllHmacHex,
        entryRva,
        sessionSlotMask: generated.sessionSlotMask,
        constUnmaskKeyBuffer: constKeyBuf,
        exportedFunctionCount: generated.exportedManifestEntries.length,
        functionCodeRanges,
        stubSourcesByRelJs: generated.stubSourcesByRelJs,
        aotExportRenameMap: generated.aotExportRenameMap,
      };
    }
    throw new Error("AOT 机器码常量白盒消除重试超出上限。");
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

module.exports = {
  isAotTsFile,
  canAutoCompileNormalTsModuleAsAot,
  computeAotDllHmacHex,
  compileAotTsFilesToCppSource,
  compileProjectAotNativeDll,
};
