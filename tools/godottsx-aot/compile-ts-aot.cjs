"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  scalarizeTsVectorSource,
} = require("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const {
  lowerStructViewsForAot,
} = require("../godottsx-vector-scalarizer/inline-struct-cursors.cjs");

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
  return /^\s*\/\/\s*@godottsx-aot\b/m.test(head);
}

// 编译器零配置自动判定：普通 .ts 纯计算模块无需任何特殊后缀或注释即可静默提升为原生机器码
function canAutoCompileNormalTsModuleAsAot(repoRoot, fileInfo, options = {}) {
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

  const structLowered = lowerStructViewsForAot({
    ts,
    sourceText: src,
    fileName: fileInfo.absPath || norm,
    relPath: norm,
  });
  if (structLowered.hasUnsupportedStructEscape) {
    return false;
  }

  const scalarizedSrc = scalarizeTsVectorSource({
    ts,
    sourceText: structLowered.code,
    fileName: norm,
    isJavaScript: false,
    pureMathOnly: true,
  }).code;

  const sf = ts.createSourceFile(norm, scalarizedSrc, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  function containsLoop(node) {
    if (ts.isFunctionLike(node)) return false;
    return ts.isIterationStatement(node, false) || Boolean(ts.forEachChild(node, child => containsLoop(child) || undefined));
  }
  let exportedFnCount = 0;
  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isEmptyStatement(stmt)) {
      continue;
    }
    if (ts.isFunctionDeclaration(stmt)) {
      if (!stmt.name || !stmt.body) return false;
      const mods = ts.getCombinedModifierFlags(stmt);
      if ((mods & ts.ModifierFlags.Async) !== 0 || stmt.asteriskToken) return false;
      if ((mods & ts.ModifierFlags.Export) !== 0) {
        if (!containsLoop(stmt.body) && !options.kernels?.has(stmt.name.text)) {
          options.onReject?.(`普通模块导出 ${stmt.name.text} 无循环，也未用作 SDK 并行内核`);
          return false;
        }
        exportedFnCount += 1;
      }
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

  return canCompilePureModule(ts, fileInfo, options.onReject);
}

function isRelationalOperator(ts, op) {
  return [ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
    ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken].includes(op);
}

function canCompilePureModule(ts, fileInfo, onReject) {
  try {
    const probe = compileAotTsFilesToCppSource({
      ts,
      aotFiles: [fileInfo],
      slotSeedBuffer: Buffer.alloc(16, 7),
      sessionSlotMask: 0x13579bdf,
      constUnmaskKeyBigInt: 0x2468ace13579bdf1n,
    });
    return probe.exportedManifestEntries.length > 0;
  } catch (error) {
    if (onReject) onReject(error.message);
    return false;
  }
}

function resolveMsvcVcvars64() {
  if (process.env.GODOTTSX_MSVC_VCVARS64 && fs.existsSync(process.env.GODOTTSX_MSVC_VCVARS64)) {
    return process.env.GODOTTSX_MSVC_VCVARS64;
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
    case "int_index":
    case "int64_32":
      return "int64_t";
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
  const virtualDir = path.resolve(process.cwd(), ".godottsx-aot-virtual");
  const fileMap = new Map();
  const rootNames = [];
  const inMemoryFilesByRelPath = new Map();
  aotFiles.forEach((f, idx) => {
    const relName = String(f.relPath || `aot_${idx}.aot.ts`).replace(/\\/g, "/");
    inMemoryFilesByRelPath.set(relName, String(f.sourceText || ""));
  });

  aotFiles.forEach((f, idx) => {
    const relName = f.relPath || `aot_${idx}.aot.ts`;
    const vPath = path.join(virtualDir, relName).replace(/\\/g, "/");
    const structLowered = lowerStructViewsForAot({
      ts,
      sourceText: f.sourceText || "",
      fileName: f.absPath || relName,
      relPath: relName,
      inMemoryFilesByRelPath,
    });
    const preScalarized = scalarizeTsVectorSource({
      ts,
      sourceText: structLowered.code,
      fileName: relName,
      isJavaScript: false,
      pureMathOnly: true,
    }).code;
    fileMap.set(vPath, {
      ...f,
      sourceText: preScalarized,
      exportedStructStubLines: structLowered.exportedStructStubLines || [],
    });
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

  const slotSalt32 = ((nextRandU32() | 0x01010101) ^ 0x45d9f3b1) >>> 0;
  const avalancheSlotTagJs = (slotId) => {
    let m = (((slotId >>> 0) ^ (effSlotMask >>> 0)) + 0x9e3779b9) >>> 0;
    m = Math.imul((m ^ (m >>> 16)) >>> 0, 0x85ebca6b) >>> 0;
    m = Math.imul((m ^ (m >>> 13)) >>> 0, 0xc2b2ae35) >>> 0;
    return ((m ^ (m >>> 16)) ^ slotSalt32) >>> 0;
  };

  const usedSlots = new Set();
  const usedAvalancheTags = new Set([0]);
  const allocSlotId = () => {
    let slot = 0;
    let tag = 0;
    do {
      slot = (nextRandU32() % 60000) + 1000;
      tag = avalancheSlotTagJs(slot);
    } while (usedSlots.has(slot) || usedAvalancheTags.has(tag));
    usedSlots.add(slot);
    usedAvalancheTags.add(tag);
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
    const variant = nextRandU32() % 4;
    const shiftA = Number((nextRandU32() % 19) + 9);
    const oddMask = BigInt(((nextRandU32() << 1) | 1) >>> 0);

    let x = s0;
    if (variant === 0) {
      x = (x ^ (((x * (x | oddMask)) & MASK64) >> BigInt(shiftA))) & MASK64;
      x = ((((x << BigInt(rot)) | (x >> BigInt(64 - rot))) & MASK64) ^ k0) & MASK64;
      x = (x * m0) & MASK64;
    } else if (variant === 1) {
      x = ((x + k0) & MASK64);
      x = (((x ^ (x >> BigInt(shiftA))) * m0) & MASK64);
      x = (((x << BigInt(rot)) | (x >> BigInt(64 - rot))) & MASK64);
      x = ((x - (k0 ^ s0)) & MASK64);
    } else if (variant === 2) {
      for (let r = 0; r < 2; r += 1) {
        x = (((x & k0) + (x | k0)) & MASK64);
        x = ((x ^ (x >> BigInt(shiftA))) & MASK64);
        x = ((x * m0) & MASK64);
      }
    } else {
      const lo = x & 0xffffffffn;
      const hi = (x >> 32n) & 0xffffffffn;
      const mixed = (((lo + (k0 & 0xffffffffn)) * (m0 | 1n)) & MASK64) ^ (hi << BigInt(shiftA));
      x = ((((mixed << BigInt(rot)) | (mixed >> BigInt(64 - rot))) & MASK64) + k0) & MASK64;
    }
    const encBits = (rawBits ^ x ^ effConstKey64) & MASK64;
    const decoyBits = nextRandU64();

    const bodyLines = [
      `static __forceinline double ${fnName}(const GodotTSXAotHostApi *_h) noexcept {`,
      `  static volatile const uint64_t _vs = ${formatHexU64(s0)};`,
      `  static volatile const uint64_t _ve = ${formatHexU64(encBits)};`,
      `  uint64_t x = _vs + static_cast<uint64_t>(_h->rt_zero);`,
    ];
    if (variant === 0) {
      bodyLines.push(
        `  if ((_h->rt_zero & 3u) == 0u) {`,
        `    x ^= (x * (x | ${formatHexU64(oddMask)})) >> ${shiftA}u;`,
        `    x = ((x << ${rot}u) | (x >> ${64 - rot}u)) ^ ${formatHexU64(k0)};`,
        `    x *= ${formatHexU64(m0)};`,
        `  } else {`,
        `    x = (x - ${formatHexU64(decoyBits)}) ^ (x >> 7u);`,
        `  }`,
      );
    } else if (variant === 1) {
      bodyLines.push(
        `  x += ${formatHexU64(k0)};`,
        `  x = (x ^ (x >> ${shiftA}u)) * ${formatHexU64(m0)};`,
        `  if (_h->rt_zero != 0u) { x ^= ${formatHexU64(decoyBits)}; }`,
        `  x = (x << ${rot}u) | (x >> ${64 - rot}u);`,
        `  x -= ${formatHexU64((k0 ^ s0) & MASK64)};`,
      );
    } else if (variant === 2) {
      bodyLines.push(
        `  for (uint32_t _r = 0u; _r < 2u + (_h->rt_zero & 1u); ++_r) {`,
        `    x = (x & ${formatHexU64(k0)}) + (x | ${formatHexU64(k0)});`,
        `    x ^= (x >> ${shiftA}u);`,
        `    x *= ${formatHexU64(m0)};`,
        `  }`,
      );
    } else {
      bodyLines.push(
        `  const uint64_t _lo = x & 0xffffffffull;`,
        `  const uint64_t _hi = (x >> 32u) & 0xffffffffull;`,
        `  uint64_t _mx = ((_lo + ${formatHexU64(k0 & 0xffffffffn)}) * ${formatHexU64(m0 | 1n)}) ^ (_hi << ${shiftA}u);`,
        `  if ((_h->rt_zero & 2u) != 0u) { _mx += ${formatHexU64(decoyBits)}; }`,
        `  x = ((_mx << ${rot}u) | (_mx >> ${64 - rot}u)) + ${formatHexU64(k0)};`,
      );
    }
    bodyLines.push(
      `  return aot_bits_to_f64(_ve ^ x ^ _h->const_unmask_key);`,
      `}`,
    );
    cppConstHelpers.push(...bodyLines);
    return fnName;
  };

  // Whitebox small index encoder for indirect math1/math2 host dispatch tables
  const registerEncodedIndex = (idxVal) => {
    const fnName = `_kx_${obfConstCounter++}`;
    const s0 = (nextRandU32() | 1) >>> 0;
    const m0 = (nextRandU32() | 1) >>> 0;
    const add0 = nextRandU32() >>> 0;
    const shift = (nextRandU32() % 25) >>> 0;
    const shMix = ((nextRandU32() % 13) + 5) >>> 0;
    const variant = nextRandU32() % 3;
    const keySlice = Number((effConstKey64 >> BigInt(shift)) & 0xffffffffn) >>> 0;

    let x = s0;
    if (variant === 0) {
      x = (x ^ (Math.imul(x, (x | 3) >>> 0) >>> shMix)) >>> 0;
      x = Math.imul(x, m0) >>> 0;
    } else if (variant === 1) {
      x = (Math.imul((x + add0) >>> 0, m0) ^ (x >>> shMix)) >>> 0;
    } else {
      x = (((x << shMix) | (x >>> (32 - shMix))) >>> 0);
      x = (Math.imul(x ^ add0, m0) - add0) >>> 0;
    }
    const enc32 = ((idxVal >>> 0) ^ x ^ keySlice) >>> 0;

    const lines = [
      `static __forceinline size_t ${fnName}(const GodotTSXAotHostApi *_h) noexcept {`,
      `  static volatile const uint32_t _vs = ${formatHexU32(s0)};`,
      `  uint32_t x = _vs + _h->rt_zero;`,
    ];
    if (variant === 0) {
      lines.push(
        `  x ^= (x * (x | 3u)) >> ${shMix}u;`,
        `  x *= ${formatHexU32(m0)};`,
      );
    } else if (variant === 1) {
      lines.push(
        `  x = ((x + ${formatHexU32(add0)}) * ${formatHexU32(m0)}) ^ (x >> ${shMix}u);`,
      );
    } else {
      lines.push(
        `  x = (x << ${shMix}u) | (x >> ${32 - shMix}u);`,
        `  x = ((x ^ ${formatHexU32(add0)}) * ${formatHexU32(m0)}) - ${formatHexU32(add0)};`,
      );
    }
    lines.push(
      `  const uint32_t ks = static_cast<uint32_t>((_h->const_unmask_key >> ${shift}u) & 0xffffffffu);`,
      `  return static_cast<size_t>(x ^ ks ^ ${formatHexU32(enc32)});`,
      `}`,
    );
    cppConstHelpers.push(...lines);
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
      `static __forceinline AotStr ${fnName}(const GodotTSXAotHostApi *_h) noexcept {`,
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

  let cppIdentCounter = 0;
  const nextCppIdent = (prefix = "_v") => `${prefix}_${cppIdentCounter++}`;

  const cppForwardDecls = [];
  const cppInlineSections = [];
  const shuffleableTopLevelUnits = [];
  const dispatchTableEntries = [];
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

    // ABI 以 UTF-8 字节传递字符串。仅在能证明按字节读取等价时使用该路径。
    function isAsciiLiteralOrConst(expr, seen = new Set()) {
      if (ts.isStringLiteralLike(expr)) return /^[\x00-\x7f]*$/.test(expr.text);
      if (ts.isParenthesizedExpression(expr)) return isAsciiLiteralOrConst(expr.expression, seen);
      if (!ts.isIdentifier(expr)) return false;
      const decl = checker.getSymbolAtLocation(expr)?.valueDeclaration;
      if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer ||
          !(decl.parent.flags & ts.NodeFlags.Const) || seen.has(decl)) return false;
      seen.add(decl);
      return isAsciiLiteralOrConst(decl.initializer, seen);
    }
    function validateStringOperation(node) {
      if (ts.isStringLiteralLike(node) && /[\uD800-\uDFFF]/u.test(node.text)) {
        throw new Error(`AOT 模块 ${fileInfo.relPath} 的孤立代理项需要 UTF-16 字符串语义`);
      }
      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        const equality = [ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(op);
        if ((isRelationalOperator(ts, op) || equality) &&
            ((checker.getTypeAtLocation(node.left).flags | checker.getTypeAtLocation(node.right).flags) & ts.TypeFlags.StringLike) &&
            (!equality || (!isAsciiLiteralOrConst(node.left) && !isAsciiLiteralOrConst(node.right)))) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 的字符串比较需要 UTF-16 语义：${node.getText(sf)}`);
        }
      }
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const receiver = node.expression;
        if (checker.getTypeAtLocation(receiver).flags & ts.TypeFlags.StringLike) {
          if (ts.isElementAccessExpression(node) ||
              (["length", "charCodeAt"].includes(node.name.text) && !isAsciiLiteralOrConst(receiver))) {
            throw new Error(`AOT 模块 ${fileInfo.relPath} 需要 UTF-16 字符串语义：${node.getText(sf)}`);
          }
        }
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          node.expression.expression.getText(sf) === "String" && node.expression.name.text === "fromCharCode") {
        const arg = node.arguments[0];
        if (node.arguments.length !== 1 || !ts.isNumericLiteral(arg) || Number(arg.text) > 127) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 需要 UTF-16 String.fromCharCode 语义`);
        }
      }
      ts.forEachChild(node, validateStringOperation);
    }
    validateStringOperation(sf);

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
        if (isExported) {
          for (const p of stmt.parameters) {
            const type = checker.getTypeAtLocation(p);
            const scalar = type.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.StringLike);
            const typeName = p.type && ts.isTypeReferenceNode(p.type) ? p.type.typeName.getText(sf) : type.symbol?.name;
            const typedArray = ["Float32Array", "Float64Array", "Int32Array", "Uint32Array", "Uint8Array"].includes(typeName);
            if (!scalar && !typedArray) throw new Error(`AOT ABI 不支持参数 ${origName}.${p.name.getText(sf)}: ${checker.typeToString(type)}`);
          }
        }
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
      } else if (
        !ts.isTypeAliasDeclaration(stmt) &&
        !ts.isInterfaceDeclaration(stmt) &&
        !ts.isEmptyStatement(stmt)
      ) {
        throw new Error(
          `AOT 模块 ${fileInfo.relPath} 顶层仅允许函数（function / export function）、常量或类型声明，不支持 class 或其它顶层语句（请改为顶层 export function 配合 import * as 调用）。`,
        );
      }
    }

    // Forward declarations for module functions
    for (const fnMeta of moduleFnMap.values()) {
      const paramsSig = [
        "const GodotTSXAotHostApi *_h",
        ...fnMeta.paramKinds.map((pk, idx) => `${cppTypeForKind(pk)} _p${idx}`),
      ].join(", ");
      cppForwardDecls.push(`static ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${paramsSig}) noexcept;`);
    }

    const unwrapAstExpr = (e) => {
      while (
        e &&
        (ts.isParenthesizedExpression(e) ||
          ts.isAsExpression(e) ||
          ts.isTypeAssertionExpression(e) ||
          ts.isNonNullExpression(e))
      ) {
        e = e.expression;
      }
      return e;
    };

    const parseSafe32BitIntLiteral = (rawNode) => {
      const e = unwrapAstExpr(rawNode);
      if (!e) return null;
      if (ts.isNumericLiteral(e)) {
        const v = Number(e.text);
        if (Number.isInteger(v) && v >= -2147483648 && v <= 4294967295 && !Object.is(v, -0)) {
          return v;
        }
      }
      if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken) {
        const inner = unwrapAstExpr(e.operand);
        if (inner && ts.isNumericLiteral(inner)) {
          const v = -Number(inner.text);
          if (Number.isInteger(v) && v >= -2147483648 && v <= 4294967295 && !Object.is(v, -0)) {
            return v;
          }
        }
      }
      return null;
    };

    const isExact32BitIntAst = (rawExpr, localScopes = []) => {
      const e = unwrapAstExpr(rawExpr);
      if (!e) return false;
      if (parseSafe32BitIntLiteral(e) !== null) return true;
      if (ts.isIdentifier(e)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(e.text)) {
            const k = localScopes[i].get(e.text).kind;
            return k === "int64_32";
          }
        }
        return false;
      }
      if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.TildeToken) {
        return true;
      }
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind;
        if (
          op === ts.SyntaxKind.AmpersandToken ||
          op === ts.SyntaxKind.BarToken ||
          op === ts.SyntaxKind.CaretToken ||
          op === ts.SyntaxKind.LessThanLessThanToken ||
          op === ts.SyntaxKind.GreaterThanGreaterThanToken ||
          op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken
        ) {
          return true;
        }
      }
      if (ts.isCallExpression(e)) {
        if (
          ts.isPropertyAccessExpression(e.expression) &&
          ts.isIdentifier(e.expression.expression) &&
          e.expression.expression.text === "Math" &&
          e.expression.name.text === "imul"
        ) {
          return true;
        }
        if (ts.isIdentifier(e.expression) && moduleFnMap.has(e.expression.text)) {
          return Boolean(moduleFnMap.get(e.expression.text).returnsExact32BitInt);
        }
      }
      if (ts.isElementAccessExpression(e)) {
        const tk = inferAstExprKind(e.expression, localScopes);
        if (tk === "i32_array" || tk === "u32_array" || tk === "u8_array") return true;
      }
      return false;
    };

    // Analyze which module functions strictly return exact 32-bit integers (enables zero-float int64_32 chains)
    for (let pass = 0; pass < 2; pass += 1) {
      for (const fnMeta of moduleFnMap.values()) {
        if (fnMeta.returnKind !== "number" || !fnMeta.decl.body) continue;
        let sawReturn = false;
        let allExact32 = true;
        const scanRet = (node) => {
          if (!allExact32) return;
          if (ts.isFunctionLike(node) && node !== fnMeta.decl) return;
          if (ts.isReturnStatement(node)) {
            sawReturn = true;
            if (!node.expression || !isExact32BitIntAst(node.expression, [])) {
              allExact32 = false;
            }
            return;
          }
          ts.forEachChild(node, scanRet);
        };
        scanRet(fnMeta.decl.body);
        if (sawReturn && allExact32) {
          fnMeta.returnsExact32BitInt = true;
        }
      }
    }

    const canPromoteVarDeclToInt64_32 = (decl, containerStmt, localScopes) => {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) return false;
      if (decl.type && inferCppScalarKind(ts, checker, decl.type, decl) !== "number") return false;
      if (!isExact32BitIntAst(decl.initializer, localScopes)) return false;
      const varName = decl.name.text;
      let ok = true;
      const walk = (node) => {
        if (!ok || !node) return;
        if (node !== containerStmt && ts.isBlock(node)) {
          for (const st of node.statements) {
            if (ts.isVariableStatement(st)) {
              for (const d of st.declarationList.declarations) {
                if (ts.isIdentifier(d.name) && d.name.text === varName) return;
              }
            }
          }
        }
        if (ts.isForStatement(node) && node.initializer && ts.isVariableDeclarationList(node.initializer)) {
          for (const d of node.initializer.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === varName) return;
          }
        }
        if (
          (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
        ) {
          const opnd = unwrapAstExpr(node.operand);
          if (opnd && ts.isIdentifier(opnd) && opnd.text === varName) {
            ok = false;
            return;
          }
        }
        if (ts.isBinaryExpression(node)) {
          const op = node.operatorToken.kind;
          if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) {
            const lhs = unwrapAstExpr(node.left);
            if (lhs && ts.isIdentifier(lhs) && lhs.text === varName) {
              if (op === ts.SyntaxKind.EqualsToken) {
                // Temporarily treat varName itself as int64_32 while checking self-referential RHS like `h = mix32(h, x)`
                const checkScope = new Map([[varName, { cppName: "_tmp", kind: "int64_32" }]]);
                if (!isExact32BitIntAst(node.right, [...localScopes, checkScope])) {
                  ok = false;
                  return;
                }
              } else if (
                op !== ts.SyntaxKind.AmpersandEqualsToken &&
                op !== ts.SyntaxKind.BarEqualsToken &&
                op !== ts.SyntaxKind.CaretEqualsToken &&
                op !== ts.SyntaxKind.LessThanLessThanEqualsToken &&
                op !== ts.SyntaxKind.GreaterThanGreaterThanEqualsToken &&
                op !== ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken
              ) {
                ok = false;
                return;
              }
            }
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(containerStmt);
      return ok;
    };

    const isIdentMutatedInAst = (varName, rootNode) => {
      let mutated = false;
      const walk = (node) => {
        if (mutated || !node) return;
        if (
          (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
        ) {
          const opnd = unwrapAstExpr(node.operand);
          if (opnd && ts.isIdentifier(opnd) && opnd.text === varName) {
            mutated = true;
            return;
          }
        }
        if (ts.isBinaryExpression(node)) {
          const op = node.operatorToken.kind;
          if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) {
            const lhs = unwrapAstExpr(node.left);
            if (lhs && ts.isIdentifier(lhs) && lhs.text === varName) {
              mutated = true;
              return;
            }
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(rootNode);
      return mutated;
    };

    const createFunctionHoistContext = () => {
      const declLines = [];
      const numMap = new Map();
      const i32Map = new Map();
      const u32Map = new Map();
      const math1Map = new Map();
      const math2Map = new Map();
      const modConstMap = new Map();
      let zeroIdent = null;
      let oneIdent = null;
      let halfIdent = null;

      const getZero = () => {
        if (!zeroIdent) {
          zeroIdent = nextCppIdent("_hz");
          declLines.push(`const double ${zeroIdent} = ${kdZero}(_h);`);
        }
        return zeroIdent;
      };
      const getOne = () => {
        if (!oneIdent) {
          oneIdent = nextCppIdent("_ho");
          declLines.push(`const double ${oneIdent} = ${kdOne}(_h);`);
        }
        return oneIdent;
      };
      const getHalf = () => {
        if (!halfIdent) {
          halfIdent = nextCppIdent("_hh");
          declLines.push(`const double ${halfIdent} = ${kdHalf}(_h);`);
        }
        return halfIdent;
      };
      const hoistNum = (numVal, trackSensitive = true) => {
        const n = Number(numVal);
        const key = Object.is(n, -0) ? "-0" : String(n);
        if (numMap.has(key)) return numMap.get(key);
        const kdFn = registerEncodedDouble(n, trackSensitive);
        const cname = nextCppIdent("_hc");
        declLines.push(`const double ${cname} = ${kdFn}(_h);`);
        numMap.set(key, cname);
        return cname;
      };
      const hoistI32 = (numVal) => {
        const n = Number(numVal);
        const key = String(n | 0);
        if (i32Map.has(key)) return i32Map.get(key);
        const hc = hoistNum(n | 0, false);
        const iname = nextCppIdent("_hi");
        declLines.push(`const int32_t ${iname} = aot_to_i32_fast(${hc});`);
        i32Map.set(key, iname);
        return iname;
      };
      const hoistU32 = (numVal) => {
        const n = Number(numVal) >>> 0;
        const key = String(n);
        if (u32Map.has(key)) return u32Map.get(key);
        const hc = hoistNum(n, false);
        const uname = nextCppIdent("_hu");
        declLines.push(`const uint32_t ${uname} = aot_to_u32_fast(${hc});`);
        u32Map.set(key, uname);
        return uname;
      };
      const hoistMath1 = (method) => {
        if (math1Map.has(method)) return math1Map.get(method);
        const idxFn = registerEncodedIndex(MATH1_INDEX[method]);
        const mname = nextCppIdent("_hm");
        declLines.push(`double (*const ${mname})(double) = _h->math1[${idxFn}(_h)];`);
        math1Map.set(method, mname);
        return mname;
      };
      const hoistMath2 = (method) => {
        if (math2Map.has(method)) return math2Map.get(method);
        const idxFn = registerEncodedIndex(MATH2_INDEX[method]);
        const mname = nextCppIdent("_hm2");
        declLines.push(`double (*const ${mname})(double, double) = _h->math2[${idxFn}(_h)];`);
        math2Map.set(method, mname);
        return mname;
      };
      const hoistModConst = (cMeta) => {
        if (modConstMap.has(cMeta.cppName)) return modConstMap.get(cMeta.cppName);
        const kname = nextCppIdent("_hk");
        declLines.push(`const ${cppTypeForKind(cMeta.kind)} ${kname} = ${cMeta.cppName}(_h);`);
        modConstMap.set(cMeta.cppName, kname);
        return kname;
      };

      return {
        declLines,
        loopDepth: 0,
        inlineStack: new Set(),
        provenInBoundsSpans: new Map(),
        getZero,
        getOne,
        getHalf,
        hoistNum,
        hoistI32,
        hoistU32,
        hoistMath1,
        hoistMath2,
        hoistModConst,
      };
    };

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
          if (localScopes[i].has(expr.text)) {
            const k = localScopes[i].get(expr.text).kind;
            return k === "int_index" || k === "int64_32" ? "number" : k;
          }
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
      if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
        const fnText = expr.expression.text;
        if (fnText === "__jb_aot_sguard") return "boolean";
        if (
          fnText === "__jb_aot_slen" ||
          /^__jb_aot_(?:s|u)(?:load|store)_(?:f64|f32|i32|u32|i16|u16|i8|u8)$/.test(fnText)
        ) {
          return "number";
        }
        if (moduleFnMap.has(fnText)) {
          return moduleFnMap.get(fnText).returnKind;
        }
      }
      if (ts.isElementAccessExpression(expr)) {
        const targetKind = inferAstExprKind(expr.expression, localScopes);
        if (targetKind === "str_array" || targetKind === "string") return "string";
        return "number";
      }
      if (ts.isPropertyAccessExpression(expr) && expr.name.text === "length") {
        return "number";
      }
      return inferCppScalarKind(ts, checker, null, expr);
    };

    const toBoolExpr = (code, kind, hctx = null) => {
      if (kind === "boolean") return `(${code})`;
      if (kind === "string") return `((${code}).size() != 0u)`;
      const zExpr = hctx && hctx.loopDepth > 0 ? hctx.getZero() : `${kdZero}(_h)`;
      return `aot_truthy_num(${code}, ${zExpr})`;
    };

    const emitMathCallCode = (method, argCodes, hctx = null) => {
      const inLoop = Boolean(hctx && hctx.loopDepth > 0);
      const zExpr = inLoop ? hctx.getZero() : `${kdZero}(_h)`;
      if (inLoop && method === "abs") {
        const a0 = argCodes[0] || zExpr;
        return `aot_bits_to_f64(aot_f64_to_bits(${a0}) & 0x7fffffffffffffffull)`;
      }
      if (Object.prototype.hasOwnProperty.call(MATH1_INDEX, method)) {
        const a0 = argCodes[0] || zExpr;
        if (inLoop) {
          return `${hctx.hoistMath1(method)}(${a0})`;
        }
        const idxFn = registerEncodedIndex(MATH1_INDEX[method]);
        return `_h->math1[${idxFn}(_h)](${a0})`;
      }
      if (method === "round") {
        if (inLoop) {
          return `aot_js_round_fast(${hctx.hoistMath1("floor")}, ${argCodes[0] || zExpr}, ${hctx.getHalf()})`;
        }
        return `aot_js_round(_h, ${argCodes[0] || zExpr})`;
      }
      if (method === "fround") {
        return `static_cast<double>(static_cast<float>(${argCodes[0] || zExpr}))`;
      }
      if (method === "imul") {
        return `aot_js_imul_fast(${argCodes[0] || zExpr}, ${argCodes[1] || zExpr})`;
      }
      if (method === "clz32") {
        return `aot_js_clz32(_h, ${argCodes[0] || zExpr})`;
      }
      if (method === "sign") {
        return `aot_js_sign(_h, ${argCodes[0] || zExpr})`;
      }
      if (method === "pow" || method === "atan2") {
        const a0 = argCodes[0] || zExpr;
        const a1 = argCodes[1] || zExpr;
        if (inLoop) {
          return `${hctx.hoistMath2(method)}(${a0}, ${a1})`;
        }
        const idxFn = registerEncodedIndex(MATH2_INDEX[method]);
        return `_h->math2[${idxFn}(_h)](${a0}, ${a1})`;
      }
      if (method === "min") {
        if (argCodes.length === 0) return "aot_pos_inf(_h)";
        return argCodes.reduce((acc, cur) => {
          if (inLoop) return `${hctx.hoistMath2("min")}(${acc}, ${cur})`;
          const idxFn = registerEncodedIndex(MATH2_INDEX.min);
          return `_h->math2[${idxFn}(_h)](${acc}, ${cur})`;
        });
      }
      if (method === "max") {
        if (argCodes.length === 0) return "(-aot_pos_inf(_h))";
        return argCodes.reduce((acc, cur) => {
          if (inLoop) return `${hctx.hoistMath2("max")}(${acc}, ${cur})`;
          const idxFn = registerEncodedIndex(MATH2_INDEX.max);
          return `_h->math2[${idxFn}(_h)](${acc}, ${cur})`;
        });
      }
      throw new Error(`AOT 不支持的 Math 方法：Math.${method}`);
    };

    const emitBinaryPureOp = (op, lhsCode, lhsKind, rhsCode, rhsKind, hctx = null) => {
      const inLoop = Boolean(hctx && hctx.loopDepth > 0);
      if ((lhsKind === "string" || rhsKind === "string") && isRelationalOperator(ts, op)) {
        throw new Error(`AOT 模块 ${fileInfo.relPath} 的字符串关系运算需要 UTF-16 比较`);
      }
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
          if (inLoop) return `${hctx.hoistMath2("fmod")}(${lhsCode}, ${rhsCode})`;
          const idxFn = registerEncodedIndex(MATH2_INDEX.fmod);
          return `_h->math2[${idxFn}(_h)](${lhsCode}, ${rhsCode})`;
        }
        case ts.SyntaxKind.AsteriskAsteriskToken: {
          if (inLoop) return `${hctx.hoistMath2("pow")}(${lhsCode}, ${rhsCode})`;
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
        // Direct hardware bitwise ops inside loops (zero MBA _h->rt_zero overhead); MBA preserved on outer flattened CFG
        case ts.SyntaxKind.AmpersandToken:
          if (inLoop) return `static_cast<double>(aot_to_i32_fast(${lhsCode}) & aot_to_i32_fast(${rhsCode}))`;
          return `static_cast<double>(aot_mba_and(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.BarToken:
          if (inLoop) return `static_cast<double>(aot_to_i32_fast(${lhsCode}) | aot_to_i32_fast(${rhsCode}))`;
          return `static_cast<double>(aot_mba_or(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.CaretToken:
          if (inLoop) return `static_cast<double>(aot_to_i32_fast(${lhsCode}) ^ aot_to_i32_fast(${rhsCode}))`;
          return `static_cast<double>(aot_mba_xor(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero))`;
        case ts.SyntaxKind.LessThanLessThanToken:
          return `static_cast<double>(aot_to_i32_fast(${lhsCode}) << (aot_to_u32_fast(${rhsCode}) & 31u))`;
        case ts.SyntaxKind.GreaterThanGreaterThanToken:
          return `static_cast<double>(aot_to_i32_fast(${lhsCode}) >> (aot_to_u32_fast(${rhsCode}) & 31u))`;
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
          return `static_cast<double>(aot_to_u32_fast(${lhsCode}) >> (aot_to_u32_fast(${rhsCode}) & 31u))`;
        default:
          throw new Error(`AOT 不支持二元运算符：${op}`);
      }
    };

    const emitAssignOp = (op, lhsCode, lhsKind, rhsCode, rhsKind, hctx = null) => {
      const inLoop = Boolean(hctx && hctx.loopDepth > 0);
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
          if (inLoop) return `(${lhsCode} = ${hctx.hoistMath2("fmod")}(${lhsCode}, ${rhsCode}))`;
          const idxFn = registerEncodedIndex(MATH2_INDEX.fmod);
          return `(${lhsCode} = _h->math2[${idxFn}(_h)](${lhsCode}, ${rhsCode}))`;
        }
        case ts.SyntaxKind.AmpersandEqualsToken:
          if (inLoop) return `(${lhsCode} = static_cast<double>(aot_to_i32_fast(${lhsCode}) & aot_to_i32_fast(${rhsCode})))`;
          return `(${lhsCode} = static_cast<double>(aot_mba_and(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.BarEqualsToken:
          if (inLoop) return `(${lhsCode} = static_cast<double>(aot_to_i32_fast(${lhsCode}) | aot_to_i32_fast(${rhsCode})))`;
          return `(${lhsCode} = static_cast<double>(aot_mba_or(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.CaretEqualsToken:
          if (inLoop) return `(${lhsCode} = static_cast<double>(aot_to_i32_fast(${lhsCode}) ^ aot_to_i32_fast(${rhsCode})))`;
          return `(${lhsCode} = static_cast<double>(aot_mba_xor(aot_to_i32(_h, ${lhsCode}), aot_to_i32(_h, ${rhsCode}), _h->rt_zero)))`;
        case ts.SyntaxKind.LessThanLessThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_i32_fast(${lhsCode}) << (aot_to_u32_fast(${rhsCode}) & 31u)))`;
        case ts.SyntaxKind.GreaterThanGreaterThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_i32_fast(${lhsCode}) >> (aot_to_u32_fast(${rhsCode}) & 31u)))`;
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken:
          return `(${lhsCode} = static_cast<double>(aot_to_u32_fast(${lhsCode}) >> (aot_to_u32_fast(${rhsCode}) & 31u)))`;
        default:
          return null;
      }
    };

    const isBoundedExactIntAddSubTree = (rawExpr, localScopes, depth = 0) => {
      if (depth > 8) return false;
      const e = unwrapAstExpr(rawExpr);
      if (!e) return false;
      if (isExact32BitIntAst(e, localScopes)) return true;
      if (ts.isIdentifier(e)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(e.text)) {
            const k = localScopes[i].get(e.text).kind;
            return k === "int64_32";
          }
        }
        return false;
      }
      if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken) {
        return isBoundedExactIntAddSubTree(e.operand, localScopes, depth + 1);
      }
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind;
        if (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.MinusToken) {
          return (
            isBoundedExactIntAddSubTree(e.left, localScopes, depth + 1) &&
            isBoundedExactIntAddSubTree(e.right, localScopes, depth + 1)
          );
        }
      }
      return false;
    };

    // Pure 32-bit integer expression emitter inside hot loops (collapses chained bitwise/imul/rotate into CPU registers)
    const emitFastI32Expr = (rawExpr, localScopes, hctx) => {
      const e = unwrapAstExpr(rawExpr);
      const lit = parseSafe32BitIntLiteral(e);
      if (lit !== null) {
        if (lit >= -16 && lit <= 16) return `${lit | 0}`;
        return hctx ? hctx.hoistI32(lit) : `aot_to_i32_fast(${registerEncodedDouble(lit | 0)}(_h))`;
      }
      if (ts.isIdentifier(e)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(e.text)) {
            const v = localScopes[i].get(e.text);
            if (v.kind === "int64_32" || v.kind === "int_index") {
              return `static_cast<int32_t>(static_cast<uint64_t>(${v.cppName}))`;
            }
            return `aot_to_i32_fast(${v.cppName})`;
          }
        }
      }
      if (ts.isPrefixUnaryExpression(e)) {
        if (e.operator === ts.SyntaxKind.TildeToken) {
          return `(~(${emitFastI32Expr(e.operand, localScopes, hctx)}))`;
        }
        if (e.operator === ts.SyntaxKind.MinusToken && isBoundedExactIntAddSubTree(e.operand, localScopes)) {
          return `static_cast<int32_t>(0u - static_cast<uint32_t>(${emitFastI32Expr(e.operand, localScopes, hctx)}))`;
        }
      }
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind;
        if (op === ts.SyntaxKind.BarToken) {
          const rLit = parseSafe32BitIntLiteral(e.right);
          if (rLit === 0 && isBoundedExactIntAddSubTree(e.left, localScopes)) {
            return emitFastI32Expr(e.left, localScopes, hctx);
          }
          return `((${emitFastI32Expr(e.left, localScopes, hctx)}) | (${emitFastI32Expr(e.right, localScopes, hctx)}))`;
        }
        if (op === ts.SyntaxKind.AmpersandToken) {
          return `((${emitFastI32Expr(e.left, localScopes, hctx)}) & (${emitFastI32Expr(e.right, localScopes, hctx)}))`;
        }
        if (op === ts.SyntaxKind.CaretToken) {
          return `((${emitFastI32Expr(e.left, localScopes, hctx)}) ^ (${emitFastI32Expr(e.right, localScopes, hctx)}))`;
        }
        if (op === ts.SyntaxKind.LessThanLessThanToken) {
          return `((${emitFastI32Expr(e.left, localScopes, hctx)}) << (static_cast<uint32_t>(${emitFastI32Expr(e.right, localScopes, hctx)}) & 31u))`;
        }
        if (op === ts.SyntaxKind.GreaterThanGreaterThanToken) {
          return `((${emitFastI32Expr(e.left, localScopes, hctx)}) >> (static_cast<uint32_t>(${emitFastI32Expr(e.right, localScopes, hctx)}) & 31u))`;
        }
        if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
          return `static_cast<int32_t>(static_cast<uint32_t>(${emitFastI32Expr(e.left, localScopes, hctx)}) >> (static_cast<uint32_t>(${emitFastI32Expr(e.right, localScopes, hctx)}) & 31u))`;
        }
        if (
          (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.MinusToken) &&
          isBoundedExactIntAddSubTree(e, localScopes)
        ) {
          const lu = `static_cast<uint32_t>(${emitFastI32Expr(e.left, localScopes, hctx)})`;
          const ru = `static_cast<uint32_t>(${emitFastI32Expr(e.right, localScopes, hctx)})`;
          return `static_cast<int32_t>(${op === ts.SyntaxKind.PlusToken ? `${lu} + ${ru}` : `${lu} - ${ru}`})`;
        }
      }
      if (ts.isCallExpression(e)) {
        if (
          ts.isPropertyAccessExpression(e.expression) &&
          ts.isIdentifier(e.expression.expression) &&
          e.expression.expression.text === "Math" &&
          e.expression.name.text === "imul"
        ) {
          const a0 = e.arguments[0] ? emitFastI32Expr(e.arguments[0], localScopes, hctx) : "0";
          const a1 = e.arguments[1] ? emitFastI32Expr(e.arguments[1], localScopes, hctx) : "0";
          return `static_cast<int32_t>(static_cast<uint32_t>(${a0}) * static_cast<uint32_t>(${a1}))`;
        }
      }
      if (ts.isElementAccessExpression(e)) {
        const tk = inferAstExprKind(e.expression, localScopes);
        if (tk === "i32_array" || tk === "u32_array" || tk === "u8_array") {
          const idxI64 = tryEmitInt64IndexExpr(e.argumentExpression, localScopes, hctx);
          if (idxI64 !== null) {
            const arrC = emitRawContainerExpr(e.expression, localScopes, hctx);
            if (hctx && hctx.provenInBoundsSpans.get(arrC) === idxI64) {
              return `static_cast<int32_t>(${arrC}.ptr[${idxI64}])`;
            }
            return `aot_span_i32_at_i64(${arrC}, ${idxI64})`;
          }
        }
      }
      return `aot_to_i32_fast(${emitInlineExpr(e, localScopes, hctx)})`;
    };

    const emitExact32AsInt64Expr = (rawExpr, localScopes, hctx) => {
      const e = unwrapAstExpr(rawExpr);
      const lit = parseSafe32BitIntLiteral(e);
      if (lit !== null) {
        if (lit >= -16 && lit <= 16) return `${lit}ll`;
        if (lit >= 0 && lit <= 2147483647) {
          return `static_cast<int64_t>(${hctx ? hctx.hoistI32(lit) : emitFastI32Expr(e, localScopes, hctx)})`;
        }
        if (lit > 2147483647) {
          return `static_cast<int64_t>(${hctx ? hctx.hoistU32(lit) : `static_cast<uint32_t>(${emitFastI32Expr(e, localScopes, hctx)})`})`;
        }
        return `static_cast<int64_t>(${hctx ? hctx.hoistI32(lit) : emitFastI32Expr(e, localScopes, hctx)})`;
      }
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
        const lu = `static_cast<uint32_t>(${emitFastI32Expr(e.left, localScopes, hctx)})`;
        const ru = `(static_cast<uint32_t>(${emitFastI32Expr(e.right, localScopes, hctx)}) & 31u)`;
        return `static_cast<int64_t>(${lu} >> ${ru})`;
      }
      if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && moduleFnMap.has(e.expression.text)) {
        const callee = moduleFnMap.get(e.expression.text);
        if (callee.returnsExact32BitInt) {
          if (
            hctx &&
            hctx.loopDepth > 0 &&
            !callee.isExported &&
            callee.decl.body &&
            !hctx.inlineStack.has(callee.origName)
          ) {
            return emitInlinedHelperCallExpr(callee, e.arguments, localScopes, hctx, true);
          }
          return `static_cast<int64_t>(${emitInlineExpr(e, localScopes, hctx)})`;
        }
      }
      if (ts.isElementAccessExpression(e)) {
        const tk = inferAstExprKind(e.expression, localScopes);
        if (tk === "u32_array" || tk === "u8_array") {
          const idxI64 = tryEmitInt64IndexExpr(e.argumentExpression, localScopes, hctx);
          if (idxI64 !== null) {
            const arrC = emitRawContainerExpr(e.expression, localScopes, hctx);
            if (hctx && hctx.provenInBoundsSpans.get(arrC) === idxI64) {
              return `static_cast<int64_t>(${arrC}.ptr[${idxI64}])`;
            }
            return `static_cast<int64_t>(static_cast<uint32_t>(aot_span_i32_at_i64(${arrC}, ${idxI64})))`;
          }
        }
      }
      return `static_cast<int64_t>(${emitFastI32Expr(e, localScopes, hctx)})`;
    };

    const tryEmitInt64IndexExpr = (rawExpr, localScopes, hctx) => {
      const e = unwrapAstExpr(rawExpr);
      if (!e) return null;
      const lit = parseSafe32BitIntLiteral(e);
      if (lit !== null && lit <= 2147483647) {
        if (lit >= -16 && lit <= 16) return `${lit}ll`;
        return hctx ? `static_cast<int64_t>(${hctx.hoistI32(lit)})` : `${lit}ll`;
      }
      if (ts.isIdentifier(e)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(e.text)) {
            const v = localScopes[i].get(e.text);
            if (v.kind === "int_index" || v.kind === "int64_32") return v.cppName;
            return null;
          }
        }
        return null;
      }
      if (isExact32BitIntAst(e, localScopes)) {
        return emitExact32AsInt64Expr(e, localScopes, hctx);
      }
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind;
        if (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.MinusToken) {
          const la = tryEmitInt64IndexExpr(e.left, localScopes, hctx);
          const ra = tryEmitInt64IndexExpr(e.right, localScopes, hctx);
          if (la !== null && ra !== null) {
            return op === ts.SyntaxKind.PlusToken ? `(${la} + ${ra})` : `(${la} - ${ra})`;
          }
        }
        if (op === ts.SyntaxKind.AsteriskToken) {
          const lLit = parseSafe32BitIntLiteral(e.left);
          const rLit = parseSafe32BitIntLiteral(e.right);
          if (rLit !== null && Math.abs(rLit) <= 1024) {
            const la = tryEmitInt64IndexExpr(e.left, localScopes, hctx);
            if (la !== null) {
              const rc = Math.abs(rLit) <= 16 ? `${rLit}ll` : `static_cast<int64_t>(${hctx ? hctx.hoistI32(rLit) : rLit})`;
              return `(${la} * ${rc})`;
            }
          }
          if (lLit !== null && Math.abs(lLit) <= 1024) {
            const ra = tryEmitInt64IndexExpr(e.right, localScopes, hctx);
            if (ra !== null) {
              const lc = Math.abs(lLit) <= 16 ? `${lLit}ll` : `static_cast<int64_t>(${hctx ? hctx.hoistI32(lLit) : lLit})`;
              return `(${lc} * ${ra})`;
            }
          }
        }
      }
      return null;
    };

    const emitRawContainerExpr = (rawExpr, localScopes, hctx) => {
      const e = unwrapAstExpr(rawExpr);
      if (ts.isIdentifier(e)) {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(e.text)) {
            return localScopes[i].get(e.text).cppName;
          }
        }
      }
      return emitInlineExpr(rawExpr, localScopes, hctx);
    };

    const emitInlinedHelperCallExpr = (callee, callArgs, localScopes, hctx, returnAsInt64 = false) => {
      hctx.inlineStack.add(callee.origName);
      try {
        const callScope = new Map();
        const argInitLines = callee.paramKinds.map((pk, idx) => {
          const pRawName = callee.decl.parameters[idx].name.text;
          const argAst = callArgs[idx];
          if (
            pk === "number" &&
            argAst &&
            canPromoteVarDeclToInt64_32(
              { name: callee.decl.parameters[idx].name, initializer: argAst },
              callee.decl.body,
              localScopes,
            )
          ) {
            const pCpp = nextCppIdent("_ip");
            callScope.set(pRawName, { cppName: pCpp, kind: "int64_32" });
            return `int64_t ${pCpp} = ${emitExact32AsInt64Expr(argAst, localScopes, hctx)};`;
          }
          const pCpp = nextCppIdent("_ip");
          callScope.set(pRawName, { cppName: pCpp, kind: pk });
          const argC = argAst ? emitInlineExpr(argAst, localScopes, hctx) : defaultCppInitExpr(pk);
          return `${cppTypeForKind(pk)} ${pCpp} = ${argC};`;
        });
        const savedBounds = hctx.provenInBoundsSpans;
        hctx.provenInBoundsSpans = new Map();
        const retHook = returnAsInt64
          ? (_unusedDoubleCode, rawRetAst, retScopes) =>
              `return ${rawRetAst ? emitExact32AsInt64Expr(rawRetAst, retScopes, hctx) : "0ll"};`
          : null;
        const bodyInline = emitInlineStmt(callee.decl.body, [callScope], callee.returnKind, retHook, hctx);
        hctx.provenInBoundsSpans = savedBounds;
        const retCppType = returnAsInt64 ? "int64_t" : cppTypeForKind(callee.returnKind);
        return `([&]() noexcept -> ${retCppType} {\n${argInitLines.join("\n")}\n${bodyInline}\n}())`;
      } finally {
        hctx.inlineStack.delete(callee.origName);
      }
    };

    // Inline expression emitter (with Loop-Invariant Whitebox Hoisting & integer/SIMD fast-paths)
    const emitInlineExpr = (expr, localScopes, hctx = null) => {
      const inLoop = Boolean(hctx && hctx.loopDepth > 0);
      const zExpr = inLoop ? hctx.getZero() : `${kdZero}(_h)`;
      const lookupVar = (ident) => {
        for (let i = localScopes.length - 1; i >= 0; i -= 1) {
          if (localScopes[i].has(ident)) return localScopes[i].get(ident);
        }
        if (moduleConstMap.has(ident)) return moduleConstMap.get(ident);
        return null;
      };

      if (ts.isParenthesizedExpression(expr)) {
        return `(${emitInlineExpr(expr.expression, localScopes, hctx)})`;
      }
      if (ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr)) {
        return emitInlineExpr(expr.expression, localScopes, hctx);
      }
      if (ts.isNumericLiteral(expr)) {
        const val = Number(expr.text);
        if (inLoop) {
          if (val === 0 && !Object.is(val, -0)) return hctx.getZero();
          if (val === 1) return hctx.getOne();
          return hctx.hoistNum(val, true);
        }
        return `${registerEncodedDouble(val)}(_h)`;
      }
      if (expr.kind === ts.SyntaxKind.TrueKeyword) return inLoop ? "true" : "(_h->rt_zero == 0u)";
      if (expr.kind === ts.SyntaxKind.FalseKeyword) return inLoop ? "false" : "(_h->rt_zero != 0u)";
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        return `${registerEncryptedCppString(expr.text)}(_h)`;
      }
      if (ts.isArrayLiteralExpression(expr)) {
        const elems = expr.elements.map((e) => `.push(static_cast<double>(${emitInlineExpr(e, localScopes, hctx)}))`);
        return `AotVec(_h)${elems.join("")}`;
      }
      if (ts.isIdentifier(expr)) {
        if (expr.text === "NaN") return "aot_quiet_nan(_h)";
        if (expr.text === "Infinity") return "aot_pos_inf(_h)";
        const found = lookupVar(expr.text);
        if (!found) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 引用了未声明或不支持的动态标识符：${expr.text}`);
        }
        if (found.isModuleConstFn) {
          return inLoop ? hctx.hoistModConst(found) : `${found.cppName}(_h)`;
        }
        if (found.kind === "int_index" || found.kind === "int64_32") {
          return `static_cast<double>(${found.cppName})`;
        }
        return found.cppName;
      }
      if (ts.isElementAccessExpression(expr)) {
        const idxI64 = tryEmitInt64IndexExpr(expr.argumentExpression, localScopes, hctx);
        if (idxI64 !== null) {
          const targetKind = inferAstExprKind(expr.expression, localScopes);
          const targetCode = emitRawContainerExpr(expr.expression, localScopes, hctx);
          if (
            (targetKind === "f32_array" ||
              targetKind === "f64_array" ||
              targetKind === "i32_array" ||
              targetKind === "u32_array" ||
              targetKind === "u8_array") &&
            hctx &&
            hctx.provenInBoundsSpans.get(targetCode) === idxI64
          ) {
            return `static_cast<double>(${targetCode}.ptr[${idxI64}])`;
          }
          if (targetKind === "num_array") {
            return `aot_vec_at_i64(_h, ${targetCode}, ${idxI64})`;
          }
          if (
            targetKind === "f32_array" ||
            targetKind === "f64_array" ||
            targetKind === "i32_array" ||
            targetKind === "u32_array" ||
            targetKind === "u8_array"
          ) {
            return `aot_vec_at_i64(_h, ${targetCode}, ${idxI64}, ${zExpr})`;
          }
        }
        const target = emitInlineExpr(expr.expression, localScopes, hctx);
        const idx = emitInlineExpr(expr.argumentExpression, localScopes, hctx);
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
            if (inLoop) return hctx.hoistNum(mathConsts[prop], true);
            return `${registerEncodedDouble(mathConsts[prop])}(_h)`;
          }
        }
        if (prop === "length") {
          return `static_cast<double>((${emitRawContainerExpr(expr.expression, localScopes, hctx)}).size())`;
        }
        throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持属性访问：${expr.getText(sf)}`);
      }
      if (ts.isCallExpression(expr)) {
        if (ts.isPropertyAccessExpression(expr.expression)) {
          const recv = expr.expression.expression;
          const method = expr.expression.name.text;

          if (ts.isIdentifier(recv) && recv.text === "Math") {
            if (inLoop && method === "imul") {
              return `static_cast<double>(${emitFastI32Expr(expr, localScopes, hctx)})`;
            }
            const args = expr.arguments.map((a) => emitInlineExpr(a, localScopes, hctx));
            return emitMathCallCode(method, args, hctx);
          }
          const args = expr.arguments.map((a) => emitInlineExpr(a, localScopes, hctx));
          if (ts.isIdentifier(recv) && recv.text === "Number") {
            if (method === "isFinite") return `aot_isfinite(${args[0] || zExpr})`;
            if (method === "isNaN") return `aot_isnan(${args[0] || zExpr})`;
            if (method === "isInteger") return `aot_js_is_integer(_h, ${args[0] || zExpr})`;
          }
          if (ts.isIdentifier(recv) && recv.text === "String" && method === "fromCharCode") {
            return `aot_str_from_char_code(_h, ${args[0] || zExpr})`;
          }
          if (method === "charCodeAt") {
            const idxI64 = expr.arguments[0] ? tryEmitInt64IndexExpr(expr.arguments[0], localScopes, hctx) : null;
            if (idxI64 !== null) {
              return `aot_str_char_code_at_i64(_h, ${emitRawContainerExpr(recv, localScopes, hctx)}, ${idxI64})`;
            }
            return `aot_str_char_code_at(_h, ${emitInlineExpr(recv, localScopes, hctx)}, ${args[0] || zExpr})`;
          }
          if (method === "push") {
            const rCode = emitRawContainerExpr(recv, localScopes, hctx);
            return `aot_vec_push(${rCode}, ${args[0] || zExpr})`;
          }
        }
        if (ts.isIdentifier(expr.expression)) {
          const fnText = expr.expression.text;
          if (fnText === "__jb_aot_slen" && expr.arguments.length === 2) {
            const vCpp = emitRawContainerExpr(expr.arguments[0], localScopes, hctx);
            const strideVal = parseSafe32BitIntLiteral(expr.arguments[1]) || 1;
            const strideCode = inLoop
              ? `static_cast<size_t>(${hctx.hoistU32(strideVal)})`
              : `${registerEncodedIndex(strideVal)}(_h)`;
            return `aot_slen(${vCpp}, ${strideCode})`;
          }
          if (fnText === "__jb_aot_sguard" && expr.arguments.length === 4) {
            const vCpp = emitRawContainerExpr(expr.arguments[0], localScopes, hctx);
            const iniC = emitInlineExpr(expr.arguments[1], localScopes, hctx);
            const limC = emitInlineExpr(expr.arguments[2], localScopes, hctx);
            const strideVal = parseSafe32BitIntLiteral(expr.arguments[3]) || 1;
            const strideCode = inLoop
              ? `static_cast<size_t>(${hctx.hoistU32(strideVal)})`
              : `${registerEncodedIndex(strideVal)}(_h)`;
            return `aot_sguard(${vCpp}, ${iniC}, ${limC}, ${strideCode})`;
          }
          const loadMatch = /^__jb_aot_(s|u)load_(f64|f32|i32|u32|i16|u16|i8|u8)$/.exec(fnText);
          if (loadMatch && expr.arguments.length === 2) {
            const isUnchecked = loadMatch[1] === "u";
            const stype = loadMatch[2];
            const vCpp = emitRawContainerExpr(expr.arguments[0], localScopes, hctx);
            const boffI64 = tryEmitInt64IndexExpr(expr.arguments[1], localScopes, hctx);
            const boffCode =
              boffI64 !== null
                ? boffI64
                : `static_cast<int64_t>(aot_to_i32_fast(${emitInlineExpr(expr.arguments[1], localScopes, hctx)}))`;
            return isUnchecked
              ? `aot_uload_${stype}(${vCpp}, ${boffCode})`
              : `aot_sload_${stype}(${vCpp}, ${boffCode}, ${zExpr})`;
          }
          const storeMatch = /^__jb_aot_(s|u)store_(f64|f32|i32|u32|i16|u16|i8|u8)$/.exec(fnText);
          if (storeMatch && expr.arguments.length === 3) {
            const isUnchecked = storeMatch[1] === "u";
            const stype = storeMatch[2];
            const vCpp = emitRawContainerExpr(expr.arguments[0], localScopes, hctx);
            const boffI64 = tryEmitInt64IndexExpr(expr.arguments[1], localScopes, hctx);
            const boffCode =
              boffI64 !== null
                ? boffI64
                : `static_cast<int64_t>(aot_to_i32_fast(${emitInlineExpr(expr.arguments[1], localScopes, hctx)}))`;
            const valCode = emitInlineExpr(expr.arguments[2], localScopes, hctx);
            return isUnchecked
              ? `aot_ustore_${stype}(${vCpp}, ${boffCode}, ${valCode})`
              : `aot_sstore_${stype}(${vCpp}, ${boffCode}, ${valCode})`;
          }
        }
        if (ts.isIdentifier(expr.expression) && moduleFnMap.has(expr.expression.text)) {
          const callee = moduleFnMap.get(expr.expression.text);
          // AST-inline non-exported pure helpers inside hot loops so their whitebox constants hoist to outer function entry!
          if (
            inLoop &&
            !callee.isExported &&
            callee.decl.body &&
            !hctx.inlineStack.has(callee.origName)
          ) {
            return emitInlinedHelperCallExpr(callee, expr.arguments, localScopes, hctx, false);
          }
          const args = ["_h", ...expr.arguments.map((a) => emitInlineExpr(a, localScopes, hctx))];
          return `${callee.cppName}(${args.join(", ")})`;
        }
        throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持调用表达式：${expr.getText(sf)}`);
      }
      if (ts.isPrefixUnaryExpression(expr)) {
        if (inLoop && expr.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(unwrapAstExpr(expr.operand))) {
          return hctx.hoistNum(-Number(unwrapAstExpr(expr.operand).text), true);
        }
        if (inLoop && expr.operator === ts.SyntaxKind.TildeToken) {
          return `static_cast<double>(${emitFastI32Expr(expr, localScopes, hctx)})`;
        }
        const inner = emitInlineExpr(expr.operand, localScopes, hctx);
        switch (expr.operator) {
          case ts.SyntaxKind.PlusToken: return `(+${inner})`;
          case ts.SyntaxKind.MinusToken: return `(-${inner})`;
          case ts.SyntaxKind.ExclamationToken: return `(!${toBoolExpr(inner, inferAstExprKind(expr.operand, localScopes), hctx)})`;
          case ts.SyntaxKind.TildeToken: return `static_cast<double>(~aot_to_i32_fast(${inner}))`;
          case ts.SyntaxKind.PlusPlusToken: return `(++${inner})`;
          case ts.SyntaxKind.MinusMinusToken: return `(--${inner})`;
          default:
            throw new Error(`AOT 不支持前缀运算符：${expr.getText(sf)}`);
        }
      }
      if (ts.isPostfixUnaryExpression(expr)) {
        const inner = emitInlineExpr(expr.operand, localScopes, hctx);
        if (expr.operator === ts.SyntaxKind.PlusPlusToken) return `(${inner}++)`;
        if (expr.operator === ts.SyntaxKind.MinusMinusToken) return `(${inner}--)`;
      }
      if (ts.isConditionalExpression(expr)) {
        const condK = inferAstExprKind(expr.condition, localScopes);
        const condC = toBoolExpr(emitInlineExpr(expr.condition, localScopes, hctx), condK, hctx);
        return `(${condC} ? (${emitInlineExpr(expr.whenTrue, localScopes, hctx)}) : (${emitInlineExpr(expr.whenFalse, localScopes, hctx)}))`;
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
          const idxI64 = tryEmitInt64IndexExpr(expr.left.argumentExpression, localScopes, hctx);
          const arrKind = inferAstExprKind(expr.left.expression, localScopes);
          const isTypedSpan =
            arrKind === "f32_array" ||
            arrKind === "f64_array" ||
            arrKind === "i32_array" ||
            arrKind === "u32_array" ||
            arrKind === "u8_array";
          if (idxI64 !== null && (isTypedSpan || arrKind === "num_array")) {
            const arrC = emitRawContainerExpr(expr.left.expression, localScopes, hctx);
            const rhsExpr = emitInlineExpr(expr.right, localScopes, hctx);
            const provenInBounds = Boolean(isTypedSpan && hctx && hctx.provenInBoundsSpans.get(arrC) === idxI64);
            if (op === ts.SyntaxKind.EqualsToken) {
              if (provenInBounds && arrKind === "f32_array") {
                return `([&]() noexcept -> double { const double _rv = ${rhsExpr}; ${arrC}.ptr[${idxI64}] = static_cast<float>(_rv); return _rv; }())`;
              }
              if (provenInBounds && arrKind === "f64_array") {
                return `(${arrC}.ptr[${idxI64}] = ${rhsExpr})`;
              }
              return `aot_vec_set_i64(_h, ${arrC}, ${idxI64}, ${rhsExpr}, ${zExpr})`;
            }
            if (Object.prototype.hasOwnProperty.call(compoundBinaryMap, op)) {
              const rhsK = inferAstExprKind(expr.right, localScopes);
              if (provenInBounds && (arrKind === "f32_array" || arrKind === "f64_array")) {
                const curRead = `static_cast<double>(${arrC}.ptr[${idxI64}])`;
                const comb = emitBinaryPureOp(compoundBinaryMap[op], curRead, "number", rhsExpr, rhsK, hctx);
                const castBack = arrKind === "f32_array" ? `static_cast<float>(_nv)` : `_nv`;
                return `([&]() noexcept -> double { const double _nv = ${comb}; ${arrC}.ptr[${idxI64}] = ${castBack}; return _nv; }())`;
              }
              const combExpr = emitBinaryPureOp(
                compoundBinaryMap[op],
                isTypedSpan ? `aot_vec_at_i64(_h, _ar, _ix, ${zExpr})` : "aot_vec_at_i64(_h, _ar, _ix)",
                "number",
                rhsExpr,
                rhsK,
                hctx,
              );
              return `([&]() noexcept -> double { auto &&_ar = ${arrC}; const int64_t _ix = ${idxI64}; return aot_vec_set_i64(_h, _ar, _ix, ${combExpr}, ${zExpr}); }())`;
            }
          }
          if (op === ts.SyntaxKind.EqualsToken) {
            const arrExpr = emitInlineExpr(expr.left.expression, localScopes, hctx);
            const idxExpr = emitInlineExpr(expr.left.argumentExpression, localScopes, hctx);
            const rhsExpr = emitInlineExpr(expr.right, localScopes, hctx);
            return `aot_vec_set(_h, ${arrExpr}, ${idxExpr}, ${rhsExpr})`;
          }
          if (Object.prototype.hasOwnProperty.call(compoundBinaryMap, op)) {
            const arrExpr = emitInlineExpr(expr.left.expression, localScopes, hctx);
            const idxExpr = emitInlineExpr(expr.left.argumentExpression, localScopes, hctx);
            const rhsExpr = emitInlineExpr(expr.right, localScopes, hctx);
            const rhsK = inferAstExprKind(expr.right, localScopes);
            const combExpr = emitBinaryPureOp(
              compoundBinaryMap[op],
              "aot_vec_at(_h, _ar, _ix)",
              "number",
              rhsExpr,
              rhsK,
              hctx,
            );
            return `([&]() noexcept -> double { auto &&_ar = ${arrExpr}; const double _ix = ${idxExpr}; return aot_vec_set(_h, _ar, _ix, ${combExpr}); }())`;
          }
        }

        // Direct int64_32 assignment fast-path (zero double conversion across hash/bitwise state variables!)
        const lhsUnwrapped = unwrapAstExpr(expr.left);
        if (ts.isIdentifier(lhsUnwrapped)) {
          const lhsVar = lookupVar(lhsUnwrapped.text);
          if (lhsVar && lhsVar.kind === "int64_32") {
            if (op === ts.SyntaxKind.EqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = ${emitExact32AsInt64Expr(expr.right, localScopes, hctx)})`;
            }
            if (op === ts.SyntaxKind.AmpersandEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<int32_t>(static_cast<uint64_t>(${lhsVar.cppName})) & (${emitFastI32Expr(expr.right, localScopes, hctx)})))`;
            }
            if (op === ts.SyntaxKind.BarEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<int32_t>(static_cast<uint64_t>(${lhsVar.cppName})) | (${emitFastI32Expr(expr.right, localScopes, hctx)})))`;
            }
            if (op === ts.SyntaxKind.CaretEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<int32_t>(static_cast<uint64_t>(${lhsVar.cppName})) ^ (${emitFastI32Expr(expr.right, localScopes, hctx)})))`;
            }
            if (op === ts.SyntaxKind.LessThanLessThanEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<int32_t>(static_cast<uint64_t>(${lhsVar.cppName})) << (static_cast<uint32_t>(${emitFastI32Expr(expr.right, localScopes, hctx)}) & 31u)))`;
            }
            if (op === ts.SyntaxKind.GreaterThanGreaterThanEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<int32_t>(static_cast<uint64_t>(${lhsVar.cppName})) >> (static_cast<uint32_t>(${emitFastI32Expr(expr.right, localScopes, hctx)}) & 31u)))`;
            }
            if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken) {
              return `static_cast<double>(${lhsVar.cppName} = static_cast<int64_t>(static_cast<uint32_t>(static_cast<uint64_t>(${lhsVar.cppName})) >> (static_cast<uint32_t>(${emitFastI32Expr(expr.right, localScopes, hctx)}) & 31u)))`;
            }
          }
        }

        if (inLoop) {
          if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
            return `static_cast<double>(${emitExact32AsInt64Expr(expr, localScopes, hctx)})`;
          }
          if (
            op === ts.SyntaxKind.AmpersandToken ||
            op === ts.SyntaxKind.BarToken ||
            op === ts.SyntaxKind.CaretToken ||
            op === ts.SyntaxKind.LessThanLessThanToken ||
            op === ts.SyntaxKind.GreaterThanGreaterThanToken
          ) {
            return `static_cast<double>(${emitFastI32Expr(expr, localScopes, hctx)})`;
          }
        }

        const lhsK = inferAstExprKind(expr.left, localScopes);
        const rhsK = inferAstExprKind(expr.right, localScopes);
        const lhs = emitInlineExpr(expr.left, localScopes, hctx);
        const rhs = emitInlineExpr(expr.right, localScopes, hctx);

        if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
          return `(${toBoolExpr(lhs, lhsK, hctx)} && ${toBoolExpr(rhs, rhsK, hctx)})`;
        }
        if (op === ts.SyntaxKind.BarBarToken) {
          return `(${toBoolExpr(lhs, lhsK, hctx)} || ${toBoolExpr(rhs, rhsK, hctx)})`;
        }
        const asgn = emitAssignOp(op, lhs, lhsK, rhs, rhsK, hctx);
        if (asgn !== null) return asgn;
        return emitBinaryPureOp(op, lhs, lhsK, rhs, rhsK, hctx);
      }

      throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持的表达式语法：${expr.getText(sf)}`);
    };

    const defaultCppInitExpr = (kind) => {
      if (kind === "boolean") return "false";
      if (kind === "int_index" || kind === "int64_32") return "0ll";
      if (kind === "string") return "AotStr(_h)";
      if (kind === "num_array") return "AotVec(_h)";
      if (kind === "f32_array") return "AotSpan<float>()";
      if (kind === "f64_array") return "AotSpan<double>()";
      if (kind === "i32_array") return "AotSpan<int32_t>()";
      if (kind === "u32_array") return "AotSpan<uint32_t>()";
      if (kind === "u8_array") return "AotSpan<uint8_t>()";
      return "aot_bits_to_f64(static_cast<uint64_t>(_h->rt_zero))";
    };

    const emitInlineVarDeclList = (declList, localScopes, hctx = null, containerBlock = null) => {
      const topScope = localScopes[localScopes.length - 1];
      const parts = [];
      const isConstDecl = (declList.flags & ts.NodeFlags.Const) !== 0;
      for (const d of declList.declarations) {
        if (!ts.isIdentifier(d.name)) {
          throw new Error(`AOT 模块 ${fileInfo.relPath} 不支持解构变量声明：${d.getText(sf)}`);
        }
        let kind = d.type
          ? inferCppScalarKind(ts, checker, d.type, d)
          : d.initializer
            ? inferAstExprKind(d.initializer, localScopes)
            : inferCppScalarKind(ts, checker, null, d);
        const cppName = nextCppIdent("_l");

        // Promote `const o = i * 4` stride index calculations inside loops to native int64_t!
        if (hctx && hctx.loopDepth > 0 && isConstDecl && kind === "number" && d.initializer) {
          const i64Code = tryEmitInt64IndexExpr(d.initializer, localScopes, hctx);
          if (i64Code !== null) {
            topScope.set(d.name.text, { cppName, kind: "int_index" });
            parts.push(`const int64_t ${cppName} = ${i64Code}`);
            continue;
          }
        }
        // Promote pure 32-bit integer state variables (`let k = ...; let h = ...`) to lossless int64_t!
        if (
          kind === "number" &&
          d.initializer &&
          containerBlock &&
          canPromoteVarDeclToInt64_32(d, containerBlock, localScopes)
        ) {
          const initI64 = emitExact32AsInt64Expr(d.initializer, localScopes, hctx);
          topScope.set(d.name.text, { cppName, kind: "int64_32" });
          parts.push(`int64_t ${cppName} = ${initI64}`);
          continue;
        }

        const initCode = d.initializer ? emitInlineExpr(d.initializer, localScopes, hctx) : defaultCppInitExpr(kind);
        topScope.set(d.name.text, { cppName, kind });
        parts.push(`${cppTypeForKind(kind)} ${cppName} = ${initCode}`);
      }
      return parts;
    };

    const tryAnalyzeCanonicalIntForLoop = (stmt, localScopes) => {
      if (!stmt.initializer || !ts.isVariableDeclarationList(stmt.initializer)) return null;
      if ((stmt.initializer.flags & ts.NodeFlags.Const) !== 0) return null;
      if (stmt.initializer.declarations.length !== 1) return null;
      const decl = stmt.initializer.declarations[0];
      if (!ts.isIdentifier(decl.name) || !decl.initializer) return null;
      if (decl.type && inferCppScalarKind(ts, checker, decl.type, decl) !== "number") return null;
      const varName = decl.name.text;
      if (isIdentMutatedInAst(varName, stmt.statement)) return null;
      if (stmt.condition && isIdentMutatedInAst(varName, stmt.condition)) return null;

      if (!stmt.condition || !ts.isBinaryExpression(stmt.condition)) return null;
      const condLhs = unwrapAstExpr(stmt.condition.left);
      if (!ts.isIdentifier(condLhs) || condLhs.text !== varName) return null;
      const condOp = stmt.condition.operatorToken.kind;
      const cppCmpMap = {
        [ts.SyntaxKind.LessThanToken]: "<",
        [ts.SyntaxKind.LessThanEqualsToken]: "<=",
        [ts.SyntaxKind.GreaterThanToken]: ">",
        [ts.SyntaxKind.GreaterThanEqualsToken]: ">=",
        [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "!=",
        [ts.SyntaxKind.EqualsEqualsToken]: "==",
      };
      if (!Object.prototype.hasOwnProperty.call(cppCmpMap, condOp)) return null;

      if (!stmt.incrementor) return null;
      const inc = unwrapAstExpr(stmt.incrementor);
      let stepInt = null;
      if ((ts.isPrefixUnaryExpression(inc) || ts.isPostfixUnaryExpression(inc)) && ts.isIdentifier(unwrapAstExpr(inc.operand)) && unwrapAstExpr(inc.operand).text === varName) {
        if (inc.operator === ts.SyntaxKind.PlusPlusToken) stepInt = 1;
        else if (inc.operator === ts.SyntaxKind.MinusMinusToken) stepInt = -1;
      } else if (ts.isBinaryExpression(inc) && ts.isIdentifier(unwrapAstExpr(inc.left)) && unwrapAstExpr(inc.left).text === varName) {
        const sLit = parseSafe32BitIntLiteral(inc.right);
        if (sLit !== null && Math.abs(sLit) >= 1 && Math.abs(sLit) <= 65536) {
          if (inc.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) stepInt = sLit;
          else if (inc.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken) stepInt = -sLit;
        } else if (inc.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isBinaryExpression(unwrapAstExpr(inc.right))) {
          const rhsB = unwrapAstExpr(inc.right);
          if (ts.isIdentifier(unwrapAstExpr(rhsB.left)) && unwrapAstExpr(rhsB.left).text === varName) {
            const rLit = parseSafe32BitIntLiteral(rhsB.right);
            if (rLit !== null && Math.abs(rLit) >= 1 && Math.abs(rLit) <= 65536) {
              if (rhsB.operatorToken.kind === ts.SyntaxKind.PlusToken) stepInt = rLit;
              else if (rhsB.operatorToken.kind === ts.SyntaxKind.MinusToken) stepInt = -rLit;
            }
          }
        }
      }
      if (stepInt === null) return null;

      if (inferAstExprKind(stmt.condition.right, localScopes) !== "number") return null;

      return {
        varName,
        initAst: decl.initializer,
        boundAst: stmt.condition.right,
        condOp,
        cppCmp: cppCmpMap[condOp],
        stepInt,
      };
    };

    const emitWithLoopRegisterShadows = (loopAst, localScopes, returnKind, onReturnHook, hctx, emitCoreFn) => {
      if (!hctx || hctx.loopDepth > 0) {
        if (hctx) hctx.loopDepth += 1;
        try {
          return emitCoreFn(localScopes, onReturnHook);
        } finally {
          if (hctx) hctx.loopDepth -= 1;
        }
      }

      // Outer loop entry (loopDepth: 0 -> 1): shadow outer hoisted variables into pure stack/register locals
      // so C++ compilers prove zero cross-state aliasing and auto-vectorize (SSE2/AVX2/NEON/Wasm-SIMD)!
      const referencedOuter = new Map();
      const collectOuter = (node) => {
        if (!node) return;
        if (ts.isIdentifier(node)) {
          for (let i = localScopes.length - 1; i >= 0; i -= 1) {
            if (localScopes[i].has(node.text)) {
              const info = localScopes[i].get(node.text);
              if (
                !info.isModuleConstFn &&
                (info.kind === "number" ||
                  info.kind === "int64_32" ||
                  info.kind === "boolean" ||
                  info.kind === "f32_array" ||
                  info.kind === "f64_array" ||
                  info.kind === "i32_array" ||
                  info.kind === "u32_array" ||
                  info.kind === "u8_array")
              ) {
                if (!referencedOuter.has(node.text)) {
                  referencedOuter.set(node.text, info);
                }
              }
              break;
            }
          }
        }
        ts.forEachChild(node, collectOuter);
      };
      collectOuter(loopAst);

      const shadowScope = new Map();
      const copyInLines = [];
      const copyOutLines = [];
      for (const [identName, origInfo] of referencedOuter.entries()) {
        // Skip shadowing the loop's own `for (let i = ...)` induction variable name unless used in initializer
        if (
          ts.isForStatement(loopAst) &&
          loopAst.initializer &&
          ts.isVariableDeclarationList(loopAst.initializer) &&
          loopAst.initializer.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === identName)
        ) {
          continue;
        }
        const shName = nextCppIdent("_lv");
        const isSpan =
          origInfo.kind === "f32_array" ||
          origInfo.kind === "f64_array" ||
          origInfo.kind === "i32_array" ||
          origInfo.kind === "u32_array" ||
          origInfo.kind === "u8_array";
        const mutated = !isSpan && isIdentMutatedInAst(identName, loopAst);
        copyInLines.push(`${mutated ? "" : "const "}${cppTypeForKind(origInfo.kind)} ${shName} = ${origInfo.cppName};`);
        if (mutated) {
          copyOutLines.push(`${origInfo.cppName} = ${shName};`);
        }
        shadowScope.set(identName, { cppName: shName, kind: origInfo.kind });
      }

      const wrappedReturnHook = onReturnHook
        ? onReturnHook.length >= 2
          ? (retExprCode, rawRetAst, retScopes) =>
              `{ ${copyOutLines.join(" ")} ${onReturnHook(retExprCode, rawRetAst, retScopes)} }`
          : (retExprCode) => `{ ${copyOutLines.join(" ")} ${onReturnHook(retExprCode)} }`
        : copyOutLines.length > 0
          ? (retExprCode) => {
              if (!retExprCode || returnKind === "void") return `{ ${copyOutLines.join(" ")} return; }`;
              const rvTmp = nextCppIdent("_lrv");
              return `{ const ${cppTypeForKind(returnKind)} ${rvTmp} = ${retExprCode}; ${copyOutLines.join(" ")} return ${rvTmp}; }`;
            }
          : null;

      hctx.loopDepth += 1;
      try {
        const coreCode = emitCoreFn([...localScopes, shadowScope], wrappedReturnHook);
        if (copyInLines.length === 0 && copyOutLines.length === 0) return coreCode;
        return `{\n${copyInLines.join("\n")}\n${coreCode}\n${copyOutLines.join("\n")}\n}`;
      } finally {
        hctx.loopDepth -= 1;
      }
    };

    const emitInlineStmt = (stmt, localScopes, returnKind, onReturnHook = null, hctx = null) => {
      if (ts.isEmptyStatement(stmt)) return ";";
      if (ts.isBlock(stmt)) {
        const nextScopes = [...localScopes, new Map()];
        const lines = stmt.statements.map((s) => emitInlineStmt(s, nextScopes, returnKind, onReturnHook, hctx));
        return `{\n${lines.join("\n")}\n}`;
      }
      if (ts.isVariableStatement(stmt)) {
        return emitInlineVarDeclList(stmt.declarationList, localScopes, hctx, stmt.parent).map((p) => `${p};`).join("\n");
      }
      if (ts.isExpressionStatement(stmt)) {
        return `${emitInlineExpr(stmt.expression, localScopes, hctx)};`;
      }
      if (ts.isReturnStatement(stmt)) {
        if (onReturnHook) {
          return onReturnHook(
            onReturnHook.length >= 2
              ? null
              : stmt.expression
                ? emitInlineExpr(stmt.expression, localScopes, hctx)
                : null,
            stmt.expression || null,
            localScopes,
          );
        }
        if (!stmt.expression || returnKind === "void") return "return;";
        return `return ${emitInlineExpr(stmt.expression, localScopes, hctx)};`;
      }
      if (ts.isIfStatement(stmt)) {
        const condK = inferAstExprKind(stmt.expression, localScopes);
        const cond = toBoolExpr(emitInlineExpr(stmt.expression, localScopes, hctx), condK, hctx);
        const thenCode = emitInlineStmt(stmt.thenStatement, localScopes, returnKind, onReturnHook, hctx);
        if (stmt.elseStatement) {
          return `if (${cond}) ${thenCode} else ${emitInlineStmt(stmt.elseStatement, localScopes, returnKind, onReturnHook, hctx)}`;
        }
        return `if (${cond}) ${thenCode}`;
      }
      if (ts.isWhileStatement(stmt)) {
        return emitWithLoopRegisterShadows(stmt, localScopes, returnKind, onReturnHook, hctx, (sc, rh) => {
          const condK = inferAstExprKind(stmt.expression, sc);
          const cond = toBoolExpr(emitInlineExpr(stmt.expression, sc, hctx), condK, hctx);
          return `while (${cond}) ${emitInlineStmt(stmt.statement, sc, returnKind, rh, hctx)}`;
        });
      }
      if (ts.isDoStatement(stmt)) {
        return emitWithLoopRegisterShadows(stmt, localScopes, returnKind, onReturnHook, hctx, (sc, rh) => {
          const condK = inferAstExprKind(stmt.expression, sc);
          const cond = toBoolExpr(emitInlineExpr(stmt.expression, sc, hctx), condK, hctx);
          return `do ${emitInlineStmt(stmt.statement, sc, returnKind, rh, hctx)} while (${cond});`;
        });
      }
      if (ts.isForStatement(stmt)) {
        return emitWithLoopRegisterShadows(stmt, localScopes, returnKind, onReturnHook, hctx, (sc, rh) => {
          const canon = hctx ? tryAnalyzeCanonicalIntForLoop(stmt, sc) : null;
          if (canon) {
            const initStaticI64 = tryEmitInt64IndexExpr(canon.initAst, sc, hctx);
            const initLit = parseSafe32BitIntLiteral(canon.initAst);
            const boundUnwrapped = unwrapAstExpr(canon.boundAst);

            // Check if bound is `spanIdent.length` where spanIdent is a non-mutated TypedArray span
            let provenSpanCpp = null;
            let staticBoundI64 = null;
            if (
              ts.isPropertyAccessExpression(boundUnwrapped) &&
              boundUnwrapped.name.text === "length" &&
              ts.isIdentifier(unwrapAstExpr(boundUnwrapped.expression))
            ) {
              const arrIdent = unwrapAstExpr(boundUnwrapped.expression).text;
              if (!isIdentMutatedInAst(arrIdent, stmt.statement)) {
                const arrKind = inferAstExprKind(boundUnwrapped.expression, sc);
                const arrCpp = emitRawContainerExpr(boundUnwrapped.expression, sc, hctx);
                const isTypedSpan =
                  arrKind === "f32_array" ||
                  arrKind === "f64_array" ||
                  arrKind === "i32_array" ||
                  arrKind === "u32_array" ||
                  arrKind === "u8_array";
                if (isTypedSpan) {
                  staticBoundI64 = `(${arrCpp}.ptr != nullptr ? static_cast<int64_t>(${arrCpp}.len) : 0ll)`;
                  if (initLit !== null && initLit >= 0 && canon.stepInt > 0 && canon.condOp === ts.SyntaxKind.LessThanToken) {
                    provenSpanCpp = arrCpp;
                  }
                } else if (arrKind === "num_array" || arrKind === "string") {
                  staticBoundI64 = `static_cast<int64_t>(${arrCpp}.size())`;
                }
              }
            } else if (!stmtContainsAnyMutationToExpr(canon.boundAst, stmt.statement)) {
              const bI64 = tryEmitInt64IndexExpr(canon.boundAst, sc, hctx);
              if (bI64 !== null) {
                staticBoundI64 = bI64;
              }
            }

            const stepCode = (liName) =>
              canon.stepInt === 1
                ? `++${liName}`
                : canon.stepInt === -1
                  ? `--${liName}`
                  : canon.stepInt > 0
                    ? `${liName} += ${canon.stepInt}ll`
                    : `${liName} -= ${Math.abs(canon.stepInt)}ll`;

            // Case 1: Both init and bound are statically guaranteed integers -> emit pure int64_t SIMD loop (with multi-span loop versioning)!
            if (initStaticI64 !== null && staticBoundI64 !== null) {
              const liName = nextCppIdent("_li");
              const lbndName = nextCppIdent("_lbnd");
              const fastScope = new Map([[canon.varName, { cppName: liName, kind: "int_index" }]]);

              // Discover any sibling non-mutated TypedArray spans indexed directly by canon.varName (e.g. `vel[i]` alongside `pos[i]`)
              const extraGuardSpans = [];
              if (initLit !== null && initLit >= 0 && canon.stepInt > 0 && canon.condOp === ts.SyntaxKind.LessThanToken) {
                const seenSpanCpp = new Set(provenSpanCpp ? [provenSpanCpp] : []);
                const scanSpans = (node) => {
                  if (!node) return;
                  if (
                    ts.isElementAccessExpression(node) &&
                    ts.isIdentifier(unwrapAstExpr(node.argumentExpression)) &&
                    unwrapAstExpr(node.argumentExpression).text === canon.varName &&
                    ts.isIdentifier(unwrapAstExpr(node.expression))
                  ) {
                    const sIdent = unwrapAstExpr(node.expression).text;
                    if (!isIdentMutatedInAst(sIdent, stmt.statement)) {
                      const sKind = inferAstExprKind(node.expression, sc);
                      if (
                        sKind === "f32_array" ||
                        sKind === "f64_array" ||
                        sKind === "i32_array" ||
                        sKind === "u32_array" ||
                        sKind === "u8_array"
                      ) {
                        const sCpp = emitRawContainerExpr(node.expression, sc, hctx);
                        if (!seenSpanCpp.has(sCpp)) {
                          seenSpanCpp.add(sCpp);
                          extraGuardSpans.push(sCpp);
                        }
                      }
                    }
                  }
                  ts.forEachChild(node, scanSpans);
                };
                scanSpans(stmt.statement);
              }

              const prevProven = provenSpanCpp ? hctx.provenInBoundsSpans.get(provenSpanCpp) : undefined;
              if (provenSpanCpp) hctx.provenInBoundsSpans.set(provenSpanCpp, liName);
              try {
                if (extraGuardSpans.length > 0 && extraGuardSpans.length <= 6) {
                  const prevExtra = extraGuardSpans.map((sp) => [sp, hctx.provenInBoundsSpans.get(sp)]);
                  for (const sp of extraGuardSpans) hctx.provenInBoundsSpans.set(sp, liName);
                  let bodyAllUnchecked = "";
                  try {
                    bodyAllUnchecked = emitInlineStmt(stmt.statement, [...sc, fastScope], returnKind, rh, hctx);
                  } finally {
                    for (const [sp, oldV] of prevExtra) {
                      if (oldV === undefined) hctx.provenInBoundsSpans.delete(sp);
                      else hctx.provenInBoundsSpans.set(sp, oldV);
                    }
                  }
                  const liSlow = nextCppIdent("_li");
                  const slowFastScope = new Map([[canon.varName, { cppName: liSlow, kind: "int_index" }]]);
                  if (provenSpanCpp) hctx.provenInBoundsSpans.set(provenSpanCpp, liSlow);
                  const bodyCheckedFallback = emitInlineStmt(stmt.statement, [...sc, slowFastScope], returnKind, rh, hctx);
                  const guardCond = extraGuardSpans
                    .map((sp) => `(${sp}.ptr != nullptr && static_cast<int64_t>(${sp}.len) >= ${lbndName})`)
                    .join(" && ");
                  return [
                    `{`,
                    `  const int64_t ${lbndName} = ${staticBoundI64};`,
                    `  if (${guardCond}) {`,
                    `    for (int64_t ${liName} = ${initStaticI64}; ${liName} ${canon.cppCmp} ${lbndName}; ${stepCode(liName)}) ${bodyAllUnchecked}`,
                    `  } else {`,
                    `    for (int64_t ${liSlow} = ${initStaticI64}; ${liSlow} ${canon.cppCmp} ${lbndName}; ${stepCode(liSlow)}) ${bodyCheckedFallback}`,
                    `  }`,
                    `}`,
                  ].join("\n");
                }

                const bodyFast = emitInlineStmt(stmt.statement, [...sc, fastScope], returnKind, rh, hctx);
                return `{\nconst int64_t ${lbndName} = ${staticBoundI64};\nfor (int64_t ${liName} = ${initStaticI64}; ${liName} ${canon.cppCmp} ${lbndName}; ${stepCode(liName)}) ${bodyFast}\n}`;
              } finally {
                if (provenSpanCpp) {
                  if (prevProven === undefined) hctx.provenInBoundsSpans.delete(provenSpanCpp);
                  else hctx.provenInBoundsSpans.set(provenSpanCpp, prevProven);
                }
              }
            }

            // Case 2: Runtime integer-specialized fast-path when bound is loop-invariant (e.g. `for (let i = begin; i < end; i++)` or `i < steps`)
            if (!stmtContainsAnyMutationToExpr(canon.boundAst, stmt.statement)) {
              const initDName = nextCppIdent("_lini");
              const bndDName = nextCppIdent("_lbnd_d");
              const initIName = nextCppIdent("_lini_i");
              const bndIName = nextCppIdent("_lbnd_i");
              const liName = nextCppIdent("_li");
              const ldName = nextCppIdent("_ld");
              const initDCode = emitInlineExpr(canon.initAst, sc, hctx);
              const bndDCode = emitInlineExpr(canon.boundAst, sc, hctx);

              const fastScope = new Map([[canon.varName, { cppName: liName, kind: "int_index" }]]);
              const bodyFast = emitInlineStmt(stmt.statement, [...sc, fastScope], returnKind, rh, hctx);

              const slowScope = new Map([[canon.varName, { cppName: ldName, kind: "number" }]]);
              const slowStep = canon.stepInt === 1
                ? `++${ldName}`
                : canon.stepInt === -1
                  ? `--${ldName}`
                  : `${ldName} += ${hctx.hoistNum(canon.stepInt, false)}`;
              const bodySlow = emitInlineStmt(stmt.statement, [...sc, slowScope], returnKind, rh, hctx);

              return [
                `{`,
                `  const double ${initDName} = ${initDCode};`,
                `  const double ${bndDName} = ${bndDCode};`,
                `  const int64_t ${initIName} = static_cast<int64_t>(${initDName});`,
                `  const int64_t ${bndIName} = static_cast<int64_t>(${bndDName});`,
                `  if ((aot_f64_to_bits(${initDName}) & 0x7ff0000000000000ull) < 0x4340000000000000ull &&`,
                `      (aot_f64_to_bits(${bndDName}) & 0x7ff0000000000000ull) < 0x4340000000000000ull &&`,
                `      static_cast<double>(${initIName}) == ${initDName} &&`,
                `      static_cast<double>(${bndIName}) == ${bndDName}) {`,
                `    for (int64_t ${liName} = ${initIName}; ${liName} ${canon.cppCmp} ${bndIName}; ${stepCode(liName)}) ${bodyFast}`,
                `  } else {`,
                `    for (double ${ldName} = ${initDName}; ${ldName} ${canon.cppCmp} ${bndDName}; ${slowStep}) ${bodySlow}`,
                `  }`,
                `}`,
              ].join("\n");
            }
          }

          const forScope = new Map();
          const nextScopes = [...sc, forScope];
          let initStr = "";
          if (stmt.initializer) {
            if (ts.isVariableDeclarationList(stmt.initializer)) {
              initStr = emitInlineVarDeclList(stmt.initializer, nextScopes, hctx, stmt).join("; ");
            } else {
              initStr = emitInlineExpr(stmt.initializer, nextScopes, hctx);
            }
          }
          const condStr = stmt.condition
            ? toBoolExpr(emitInlineExpr(stmt.condition, nextScopes, hctx), inferAstExprKind(stmt.condition, nextScopes), hctx)
            : "";
          const incStr = stmt.incrementor ? emitInlineExpr(stmt.incrementor, nextScopes, hctx) : "";
          const bodyStr = emitInlineStmt(stmt.statement, nextScopes, returnKind, rh, hctx);
          return `for (${initStr}; ${condStr}; ${incStr}) ${bodyStr}`;
        });
      }
      if (ts.isBreakStatement(stmt)) return "break;";
      if (ts.isContinueStatement(stmt)) return "continue;";
      if (ts.isSwitchStatement(stmt)) {
        const swVal = `aot_to_i32_fast(${emitInlineExpr(stmt.expression, localScopes, hctx)})`;
        const clauses = stmt.caseBlock.clauses.map((cl) => {
          const nextScopes = [...localScopes, new Map()];
          const body = cl.statements.map((s) => emitInlineStmt(s, nextScopes, returnKind, onReturnHook, hctx)).join("\n");
          if (ts.isCaseClause(cl)) {
            return `case aot_to_i32_fast(${emitInlineExpr(cl.expression, localScopes, hctx)}): {\n${body}\n}`;
          }
          return `default: {\n${body}\n}`;
        });
        return `switch (${swVal}) {\n${clauses.join("\n")}\n}`;
      }
      throw new Error(`AOT 模块 ${fileInfo.relPath} 包含不支持的语句：${stmt.getText(sf)}`);
    };

    function stmtContainsAnyMutationToExpr(exprAst, bodyAst) {
      let mutated = false;
      const idents = new Set();
      const collect = (n) => {
        if (!n) return;
        if (ts.isIdentifier(n)) idents.add(n.text);
        if (ts.isCallExpression(n)) mutated = true;
        ts.forEachChild(n, collect);
      };
      collect(exprAst);
      if (mutated) return true;
      for (const id of idents) {
        if (isIdentMutatedInAst(id, bodyAst)) return true;
      }
      return false;
    }

    // Emit module-level constants as CRT-free inline functions (zero .CRT$XCU dynamic init)
    for (const cMeta of moduleConstMap.values()) {
      const initExpr = emitInlineExpr(cMeta.decl.initializer, []);
      cppInlineSections.push(
        `static __forceinline ${cppTypeForKind(cMeta.kind)} ${cMeta.cppName}(const GodotTSXAotHostApi *_h) noexcept { return ${initExpr}; }`,
      );
    }

    // TAC Expression Decomposer + Polymorphic C++ State-Machine Control-Flow Flattener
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

      const dispArch = nextRandU32() % 4;
      const decoyCount = 5 + (nextRandU32() % 7);
      const minRealStates = 9 + (nextRandU32() % 5);
      const dispatchMask = ((nextRandU32() & 0x7ffffffe) | 0x01000001) >>> 0;
      const exitStateId = allocStateId();
      const decoyStateIds = Array.from({ length: decoyCount }, () => allocStateId());
      const states = [];
      const hoistedDecls = [];
      const fnHoistCtx = createFunctionHoistContext();

      const allocHoistedTemp = (kind, prefix = "_t") => {
        const name = nextCppIdent(prefix);
        hoistedDecls.push(`${cppTypeForKind(kind)} ${name} = ${defaultCppInitExpr(kind)};`);
        return name;
      };
      const decoyPad0 = allocHoistedTemp("number", "_dpad");
      const decoyPad1 = allocHoistedTemp("number", "_dpad");
      const numericVarsForDecoys = [decoyPad0, decoyPad1];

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
          if (found.kind === "int64_32" || found.kind === "int_index") {
            return { code: `static_cast<double>(${found.cppName})`, kind: "number" };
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
              if (targetVar.kind === "int64_32") {
                const rhsV = evalDecomposed(expr.right, localScopes);
                if (op === ts.SyntaxKind.EqualsToken) {
                  curLines.push(`${targetVar.cppName} = static_cast<int64_t>(${rhsV.code});`);
                  flushToNextState();
                  return { code: `static_cast<double>(${targetVar.cppName})`, kind: "number" };
                }
                const lhsD = `static_cast<double>(${targetVar.cppName})`;
                const binMap = {
                  [ts.SyntaxKind.AmpersandEqualsToken]: ts.SyntaxKind.AmpersandToken,
                  [ts.SyntaxKind.BarEqualsToken]: ts.SyntaxKind.BarToken,
                  [ts.SyntaxKind.CaretEqualsToken]: ts.SyntaxKind.CaretToken,
                  [ts.SyntaxKind.LessThanLessThanEqualsToken]: ts.SyntaxKind.LessThanLessThanToken,
                  [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanToken,
                  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
                };
                if (Object.prototype.hasOwnProperty.call(binMap, op)) {
                  const nextD = emitBinaryPureOp(binMap[op], lhsD, "number", rhsV.code, rhsV.kind);
                  curLines.push(`${targetVar.cppName} = static_cast<int64_t>(${nextD});`);
                  flushToNextState();
                  return { code: `static_cast<double>(${targetVar.cppName})`, kind: "number" };
                }
              }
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
        const inlineCode = emitInlineExpr(expr, localScopes, fnHoistCtx);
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
            let kind = d.type
              ? inferCppScalarKind(ts, checker, d.type, d)
              : d.initializer
                ? inferAstExprKind(d.initializer, localScopes)
                : inferCppScalarKind(ts, checker, null, d);
            if (
              kind === "number" &&
              d.initializer &&
              stmt.parent &&
              canPromoteVarDeclToInt64_32(d, stmt.parent, localScopes)
            ) {
              kind = "int64_32";
            }
            const cppName = allocHoistedTemp(kind, "_l");
            if (d.initializer) {
              const initV = evalDecomposed(d.initializer, localScopes);
              curLines.push(
                kind === "int64_32"
                  ? `${cppName} = static_cast<int64_t>(${initV.code});`
                  : `${cppName} = ${initV.code};`,
              );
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
        curLines.push(emitInlineStmt(stmt, localScopes, fnMeta.returnKind, loopReturnHook, fnHoistCtx));
        flushToNextState();
      };

      emitFlattenedStmt(fnMeta.decl.body, [rootScope]);

      // Ensure at least minRealStates real sequential states before adding variable decoy states
      const padSink = numericVarsForDecoys[0] || allocHoistedTemp("number", "_pad");
      while (states.length < minRealStates) {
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

      // Synthesize distinct, non-mergeable arithmetic decoy states so /O2 cannot ICF/fold them
      for (let dIdx = 0; dIdx < decoyStateIds.length; dIdx += 1) {
        const dId = decoyStateIds[dIdx];
        const targetState = states[(dIdx * 2 + 1) % states.length].id;
        const targetVar = numericVarsForDecoys[dIdx % numericVarsForDecoys.length] || padSink;
        const fakeConstFn = registerEncodedDouble(((nextRandU32() % 9000) + 101) / 137.0);
        const mathKeys = ["sin", "cos", "sqrt", "exp", "atan", "floor", "cos", "trunc"];
        const fakeMathFn = registerEncodedIndex(MATH1_INDEX[mathKeys[(dIdx + dispArch) % mathKeys.length]]);
        const opStr = (dIdx + dispArch) % 2 === 0 ? "+" : "-";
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

      const computeCaseVal = (rawId) => {
        if (dispArch === 1) return ((rawId >>> 0) - (dispatchMask >>> 0)) >>> 0;
        if (dispArch === 3) return ((rawId >>> 0) + (dispatchMask >>> 0)) >>> 0;
        return ((rawId >>> 0) ^ (dispatchMask >>> 0)) >>> 0;
      };
      const exitDisp = computeCaseVal(exitStateId);

      let dispatchLoopBodyLines = [];
      if (dispArch === 0) {
        const switchCases = states.map((st) => {
          const caseVal = computeCaseVal(st.id);
          return `      case ${formatHexU32(caseVal)}: {\n        ${st.lines.join("\n        ")}\n      }`;
        });
        dispatchLoopBodyLines = [
          `    _opq = _opq * ${formatHexU32(opqMul)} + ${formatHexU32(opqAdd)} + _rz;`,
          `    const uint32_t _mz = ((_opq * (_opq + 1u)) & 1u) | _rz;`,
          `    const uint32_t _disp = (_st + _mz) ^ ${formatHexU32(dispatchMask)};`,
          `    if (_disp == ${formatHexU32(exitDisp)}) break;`,
          `    switch (_disp) {`,
          ...switchCases,
          `      default: goto _jb_dispatch_end;`,
          `    }`,
        ];
      } else if (dispArch === 1) {
        const switchCases = states.map((st) => {
          const caseVal = computeCaseVal(st.id);
          return `      case ${formatHexU32(caseVal)}: {\n        ${st.lines.join("\n        ")}\n      }`;
        });
        dispatchLoopBodyLines = [
          `    _opq ^= (_opq << 13u);`,
          `    _opq ^= (_opq >> 17u);`,
          `    _opq ^= (_opq << 5u);`,
          `    _opq += _rz;`,
          `    const uint32_t _od = _opq | 1u;`,
          `    const uint32_t _mz = ((_od * _od) & 6u) | _rz;`,
          `    const uint32_t _disp = (_st - ${formatHexU32(dispatchMask)}) + _mz;`,
          `    if (_disp == ${formatHexU32(exitDisp)}) break;`,
          `    switch (_disp) {`,
          ...switchCases,
          `      default: goto _jb_dispatch_end;`,
          `    }`,
        ];
      } else if (dispArch === 2) {
        const lowBankCases = [];
        const highBankCases = [];
        for (const st of states) {
          const caseVal = computeCaseVal(st.id);
          const rendered = `        case ${formatHexU32(caseVal)}: {\n          ${st.lines.join("\n          ")}\n        }`;
          if ((caseVal & 0x10) === 0) lowBankCases.push(rendered);
          else highBankCases.push(rendered);
        }
        dispatchLoopBodyLines = [
          `    const uint32_t _ow = _opq + ${formatHexU32(opqAdd)} + _rz;`,
          `    _opq = (_ow << 7u) | (_ow >> 25u);`,
          `    const uint32_t _mz = (((_opq + 1u) * _opq) & 1u) | _rz;`,
          `    const uint32_t _disp = (_st ^ ${formatHexU32(dispatchMask)}) + _mz;`,
          `    if (_disp == ${formatHexU32(exitDisp)}) break;`,
          `    if ((_disp & 0x10u) == 0u) {`,
          `      switch (_disp) {`,
          ...lowBankCases,
          `        default: goto _jb_dispatch_end;`,
          `      }`,
          `    } else {`,
          `      switch (_disp) {`,
          ...highBankCases,
          `        default: goto _jb_dispatch_end;`,
          `      }`,
          `    }`,
        ];
      } else {
        const switchCases = states.map((st) => {
          const caseVal = computeCaseVal(st.id);
          return `      case ${formatHexU32(caseVal)}: {\n        ${st.lines.join("\n        ")}\n      }`;
        });
        dispatchLoopBodyLines = [
          `    _opq = ((_opq << 11u) | (_opq >> 21u)) ^ (${formatHexU32(opqAdd)} + _rz);`,
          `    const uint32_t _ev = _opq & ~1u;`,
          `    const uint32_t _mz = ((_ev * (_ev + 1u)) & 1u) | _rz;`,
          `    double _fmix = static_cast<double>(_rz);`,
          `    if (_mz != 0u) { _fmix = _fmix + ${kdOne}(_h); }`,
          `    (void)_fmix;`,
          `    const uint32_t _disp = (_st + ${formatHexU32(dispatchMask)}) ^ _mz;`,
          `    if (_disp == ${formatHexU32(exitDisp)}) break;`,
          `    switch (_disp) {`,
          ...switchCases,
          `      default: goto _jb_dispatch_end;`,
          `    }`,
        ];
      }

      const allParams = ["const GodotTSXAotHostApi *_h", ...paramDecls].join(", ");
      return [
        `static JB_AOT_NOINLINE ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${allParams}) noexcept {`,
        `  const uint32_t _rz = _h->rt_zero;`,
        `  uint32_t _opq = ${formatHexU32(opqSeed)} + _rz;`,
        `  uint32_t _st = ${formatHexU32(entryStateId)} ^ _rz;`,
        ...fnHoistCtx.declLines.map((d) => `  ${d}`),
        ...hoistedDecls.map((d) => `  ${d}`),
        `  for (;;) {`,
        ...dispatchLoopBodyLines,
        `  }`,
        `_jb_dispatch_end:;`,
        fnMeta.returnKind === "void" ? `  return;` : `  return ${retVar};`,
        `}`,
      ].join("\n");
    };

    const stubExportsLines = [
      '"use strict";',
      'Object.defineProperty(exports, "__esModule", { value: true });',
      ...(fileInfo.exportedStructStubLines || []),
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
        shuffleableTopLevelUnits.push(emitFlattenedExportedFunction(fnMeta, paramDecls, fnScope));

        const wrapperName = nextCppIdent("_wrap");
        cppForwardDecls.push(
          `static int32_t ${wrapperName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept;`,
        );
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
          shuffleableTopLevelUnits.push([
            `static JB_AOT_NOINLINE int32_t ${wrapperName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  ${callExpr};`,
            `  out_res->tag = 0u;`,
            `  return 0;`,
            `}`,
          ].join("\n"));
        } else if (fnMeta.returnKind === "boolean") {
          shuffleableTopLevelUnits.push([
            `static JB_AOT_NOINLINE int32_t ${wrapperName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  const bool r = ${callExpr};`,
            `  out_res->tag = 2u;`,
            `  out_res->num = r ? ${kdOne}(_h) : ${kdZero}(_h);`,
            `  return 0;`,
            `}`,
          ].join("\n"));
        } else if (fnMeta.returnKind === "string") {
          shuffleableTopLevelUnits.push([
            `static JB_AOT_NOINLINE int32_t ${wrapperName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  AotStr s = ${callExpr};`,
            `  const uint32_t slen = static_cast<uint32_t>(s.size());`,
            `  out_res->tag = 3u;`,
            `  out_res->str_ptr = _h->fn_stage_return_str(s.data(), slen);`,
            `  out_res->str_len = slen;`,
            `  return 0;`,
            `}`,
          ].join("\n"));
        } else {
          shuffleableTopLevelUnits.push([
            `static JB_AOT_NOINLINE int32_t ${wrapperName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept {`,
            `  (void)argc; (void)argv;`,
            `  out_res->tag = 1u;`,
            `  out_res->num = static_cast<double>(${callExpr});`,
            `  return 0;`,
            `}`,
          ].join("\n"));
        }

        dispatchTableEntries.push({
          slotTag: avalancheSlotTagJs(fnMeta.slotId),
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
          returnKind: fnMeta.returnKind,
          paramKinds: fnMeta.paramKinds,
          cppName: fnMeta.cppName,
          obfuscatedExportName: obfExportName,
          slotId: fnMeta.slotId,
        });
      } else {
        const helperHoistCtx = createFunctionHoistContext();
        const bodyCode = emitInlineStmt(fnMeta.decl.body, [fnScope], fnMeta.returnKind, null, helperHoistCtx);
        const allParams = ["const GodotTSXAotHostApi *_h", ...paramDecls].join(", ");
        const wrappedBody = helperHoistCtx.declLines.length > 0
          ? `{\n${helperHoistCtx.declLines.join("\n")}\n${bodyCode}\n}`
          : bodyCode;
        cppInlineSections.push(
          `static __forceinline ${cppTypeForKind(fnMeta.returnKind)} ${fnMeta.cppName}(${allParams}) noexcept ${wrappedBody}`,
        );
      }
    }

    const relJs = String(fileInfo.relPath).replace(/\\/g, "/").replace(/\.ts$/, ".js");
    stubSourcesByRelJs[relJs] = stubExportsLines.join("\n") + "\n";
  }

  // Synthesize a randomized count (5..11) of polymorphic decoy AOT functions + wrappers
  const decoyFnCount = 5 + (nextRandU32() % 7);
  for (let d = 0; d < decoyFnCount; d += 1) {
    const decoyFnName = nextCppIdent("_dfn");
    const decoyWrapName = nextCppIdent("_dwrap");
    const decoySlot = allocSlotId();
    const dMask = (nextRandU32() | 1) >>> 0;
    const dStateCount = 8 + (nextRandU32() % 7);
    const dUsed = new Set();
    const allocDecoyState = (flagBit) => {
      let sid = 0;
      do {
        sid = ((nextRandU32() & 0x7fffefff) | flagBit) >>> 0;
      } while (dUsed.has(sid));
      dUsed.add(sid);
      return sid;
    };
    const dStates = Array.from({ length: dStateCount }, () => allocDecoyState(0x20001));
    const dExit = allocDecoyState(0x40001);
    const cA = registerEncodedDouble(((nextRandU32() % 5000) + 17) / 100.0);
    const cB = registerEncodedDouble(((nextRandU32() % 7000) + 29) / 1000.0);
    const mA = registerEncodedIndex((d + (nextRandU32() % 7)) % 10);
    const mB = registerEncodedIndex((d + (nextRandU32() % 5)) % 5);
    const dArch = nextRandU32() % 3;
    const dMul = ((nextRandU32() << 1) | 1) >>> 0;
    const dAdd = ((nextRandU32() << 1) | 1) >>> 0;

    cppForwardDecls.push(
      `static double ${decoyFnName}(const GodotTSXAotHostApi *_h, double a, double b) noexcept;`,
      `static int32_t ${decoyWrapName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept;`,
    );

    const caseLines = dStates.map((sid, idx) => {
      const nextSid = idx + 1 < dStates.length ? dStates[idx + 1] : dExit;
      const altSid = dStates[(idx + 3) % dStates.length];
      const cv = dArch === 1 ? ((sid - dMask) >>> 0) : ((sid ^ dMask) >>> 0);
      const body = (idx + d) % 3 === 0
        ? `acc = _h->math1[${mA}(_h)](acc + ${cA}(_h));`
        : (idx + d) % 3 === 1
          ? `acc = _h->math2[${mB}(_h)](acc, ${cB}(_h) + b);`
          : `acc = static_cast<double>(aot_mba_xor(aot_to_i32(_h, acc), aot_to_i32(_h, a), _rz));`;
      return `      case ${formatHexU32(cv)}: { ${body} _st = (_mz == 0u) ? (${formatHexU32(nextSid)} ^ _rz) : ${formatHexU32(altSid)}; break; }`;
    });

    const dExitVal = dArch === 1 ? ((dExit - dMask) >>> 0) : ((dExit ^ dMask) >>> 0);
    const dHeadLines = dArch === 0
      ? [
          `    _opq = _opq * ${formatHexU32(dMul)} + ${formatHexU32(dAdd)} + _rz;`,
          `    const uint32_t _mz = ((_opq * (_opq + 1u)) & 1u) | _rz;`,
          `    const uint32_t _disp = (_st + _mz) ^ ${formatHexU32(dMask)};`,
        ]
      : dArch === 1
        ? [
            `    _opq ^= (_opq << 13u); _opq ^= (_opq >> 17u); _opq ^= (_opq << 5u); _opq += _rz;`,
            `    const uint32_t _od = _opq | 1u;`,
            `    const uint32_t _mz = ((_od * _od) & 6u) | _rz;`,
            `    const uint32_t _disp = (_st - ${formatHexU32(dMask)}) + _mz;`,
          ]
        : [
            `    const uint32_t _ow = _opq + ${formatHexU32(dAdd)} + _rz;`,
            `    _opq = (_ow << 9u) | (_ow >> 23u);`,
            `    const uint32_t _mz = (((_opq + 1u) * _opq) & 1u) | _rz;`,
            `    const uint32_t _disp = (_st ^ ${formatHexU32(dMask)}) + _mz;`,
          ];

    shuffleableTopLevelUnits.push([
      `static JB_AOT_NOINLINE double ${decoyFnName}(const GodotTSXAotHostApi *_h, double a, double b) noexcept {`,
      `  const uint32_t _rz = _h->rt_zero;`,
      `  uint32_t _opq = ${formatHexU32((nextRandU32() | 1) >>> 0)} + _rz;`,
      `  uint32_t _st = ${formatHexU32(dStates[0])} ^ _rz;`,
      `  double acc = a + b;`,
      `  for (;;) {`,
      ...dHeadLines,
      `    if (_disp == ${formatHexU32(dExitVal)}) break;`,
      `    switch (_disp) {`,
      ...caseLines,
      `      default: return acc;`,
      `    }`,
      `  }`,
      `  return acc;`,
      `}`,
    ].join("\n"));

    shuffleableTopLevelUnits.push([
      `static JB_AOT_NOINLINE int32_t ${decoyWrapName}(int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res, const GodotTSXAotHostApi *_h) noexcept {`,
      `  const double a = argc > 0 ? argv[0].num : ${kdZero}(_h);`,
      `  const double b = argc > 1 ? argv[1].num : ${kdOne}(_h);`,
      `  out_res->tag = 1u;`,
      `  out_res->num = ${decoyFnName}(_h, a, b);`,
      `  return 0;`,
      `}`,
    ].join("\n"));

    dispatchTableEntries.push({
      slotTag: avalancheSlotTagJs(decoySlot),
      wrapperName: decoyWrapName,
    });
  }

  // Shuffle top-level functions/wrappers and dispatch branches so physical order & Bindiff alignment collapse across builds
  for (let i = shuffleableTopLevelUnits.length - 1; i > 0; i -= 1) {
    const j = nextRandU32() % (i + 1);
    const tmp = shuffleableTopLevelUnits[i];
    shuffleableTopLevelUnits[i] = shuffleableTopLevelUnits[j];
    shuffleableTopLevelUnits[j] = tmp;
  }
  for (let i = dispatchTableEntries.length - 1; i > 0; i -= 1) {
    const j = nextRandU32() % (i + 1);
    const tmp = dispatchTableEntries[i];
    dispatchTableEntries[i] = dispatchTableEntries[j];
    dispatchTableEntries[j] = tmp;
  }

  const fullCppSource = [
    "#include <stddef.h>",
    "#include <stdint.h>",
    "#if defined(__EMSCRIPTEN__)",
    "#include <cmath>",
    "#include <cstdio>",
    "#include <cstdlib>",
    "#include <cstring>",
    "#endif",
    "",
    "#ifdef _MSC_VER",
    "#define JB_AOT_NOINLINE __declspec(noinline)",
    "#define JB_AOT_EXPORT __declspec(dllexport)",
    "#define JB_AOT_USED",
    "#ifndef JB_AOT_STATIC_LINK",
    '// Required by MSVC x64 when compiling floating-point code under /NODEFAULTLIB',
    'extern "C" int _fltused = 0;',
    "#endif",
    "#else",
    "#ifndef __forceinline",
    "#define __forceinline inline __attribute__((always_inline, unused))",
    "#endif",
    "#define JB_AOT_NOINLINE __attribute__((noinline))",
    "#define JB_AOT_USED __attribute__((used))",
    "#if defined(__wasm__) && !defined(__EMSCRIPTEN__)",
    '#define JB_AOT_EXPORT __attribute__((visibility("default"), export_name("jb_k0")))',
    "#else",
    '#define JB_AOT_EXPORT __attribute__((visibility("default")))',
    "#endif",
    "#endif",
    "",
    "#if !defined(__EMSCRIPTEN__) && !defined(JB_AOT_STATIC_LINK)",
    'extern "C" void *memcpy(void *dst, const void *src, size_t n);',
    'extern "C" void *memset(void *dst, int c, size_t n);',
    "#ifdef _MSC_VER",
    "#pragma function(memcpy, memset)",
    "#endif",
    'extern "C" JB_AOT_USED void *memcpy(void *dst, const void *src, size_t n) {',
    "  auto *d = static_cast<volatile uint8_t *>(dst);",
    "  const auto *s = static_cast<const uint8_t *>(src);",
    "  for (size_t i = 0; i < n; ++i) d[i] = s[i];",
    "  return dst;",
    "}",
    'extern "C" JB_AOT_USED void *memset(void *dst, int c, size_t n) {',
    "  auto *d = static_cast<volatile uint8_t *>(dst);",
    "  const uint8_t b = static_cast<uint8_t>(c);",
    "  for (size_t i = 0; i < n; ++i) d[i] = b;",
    "  return dst;",
    "}",
    "#elif defined(JB_AOT_STATIC_LINK) && !defined(JB_AOT_MONOLITHIC_CRT)",
    'extern "C" void *memcpy(void *dst, const void *src, size_t n);',
    'extern "C" void *memset(void *dst, int c, size_t n);',
    "#endif",
    "",
    "struct GodotTSXAotValue {",
    "  uint8_t tag;",
    "  uint8_t flags;",
    "  uint16_t reserved16;",
    "  uint32_t str_len;",
    "  double num;",
    "  const char *str_ptr;",
    "};",
    "",
    "struct GodotTSXAotHostApi {",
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
    "__forceinline double aot_quiet_nan(const GodotTSXAotHostApi *_h) noexcept {",
    "  return aot_bits_to_f64(0x7ff8000000000000ull | static_cast<uint64_t>(_h->rt_zero));",
    "}",
    "",
    "__forceinline double aot_pos_inf(const GodotTSXAotHostApi *_h) noexcept {",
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
    "  explicit AotStr(const GodotTSXAotHostApi *h = nullptr) noexcept : h_(h), data_(nullptr), len_(0) {}",
    "  AotStr(const GodotTSXAotHostApi *h, size_t n) noexcept : h_(h), data_(nullptr), len_(n) {",
    "    if (h_ && n > 0) {",
    "      data_ = static_cast<char *>(h_->fn_alloc(n + 1u));",
    "      if (data_) { memset(data_, 0, n + 1u); } else { len_ = 0; }",
    "    }",
    "  }",
    "  AotStr(const GodotTSXAotHostApi *h, const char *p, size_t n) noexcept : h_(h), data_(nullptr), len_(n) {",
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
    "  const GodotTSXAotHostApi *h_;",
    "  char *data_;",
    "  size_t len_;",
    "};",
    "",
    "// CRT-free lightweight double array container backed by host allocator",
    "class AotVec {",
    " public:",
    "  explicit AotVec(const GodotTSXAotHostApi *h = nullptr) noexcept : h_(h), data_(nullptr), len_(0), cap_(0) {}",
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
    "  const GodotTSXAotHostApi *h_;",
    "  double *data_;",
    "  size_t len_;",
    "  size_t cap_;",
    "};",
    "",
    ...cppConstHelpers,
    "",
    ...cppStringHelpers,
    "",
    "__forceinline int32_t aot_to_i32_slow(uint64_t bits) noexcept {",
    "  const uint32_t exp_raw = static_cast<uint32_t>((bits >> 52u) & 0x7ffu);",
    "  if (exp_raw >= 1107u) return 0;",
    "  const uint32_t shift = exp_raw - 1075u;",
    "  const uint64_t mant = (bits & 0x000fffffffffffffull) | 0x0010000000000000ull;",
    "  const uint32_t mag32 = static_cast<uint32_t>(mant << shift);",
    "  return static_cast<int32_t>((bits >> 63u) != 0u ? (0u - mag32) : mag32);",
    "}",
    "",
    "__forceinline int32_t aot_to_i32_fast(double x) noexcept {",
    "  const uint64_t bits = aot_f64_to_bits(x);",
    "  if ((bits & 0x7ff0000000000000ull) < 0x43d0000000000000ull) {",
    "    return static_cast<int32_t>(static_cast<uint32_t>(static_cast<uint64_t>(static_cast<int64_t>(x))));",
    "  }",
    "  return aot_to_i32_slow(bits);",
    "}",
    "",
    "__forceinline uint32_t aot_to_u32_fast(double x) noexcept {",
    "  return static_cast<uint32_t>(aot_to_i32_fast(x));",
    "}",
    "",
    "__forceinline int32_t aot_to_i32(const GodotTSXAotHostApi *, double x) noexcept {",
    "  return aot_to_i32_fast(x);",
    "}",
    "",
    "__forceinline uint32_t aot_to_u32(const GodotTSXAotHostApi *, double x) noexcept {",
    "  return aot_to_u32_fast(x);",
    "}",
    "",
    "__forceinline double aot_js_imul_fast(double a, double b) noexcept {",
    "  return static_cast<double>(static_cast<int32_t>(aot_to_u32_fast(a) * aot_to_u32_fast(b)));",
    "}",
    "",
    "__forceinline double aot_js_imul(const GodotTSXAotHostApi *, double a, double b) noexcept {",
    "  return aot_js_imul_fast(a, b);",
    "}",
    "",
    "__forceinline bool aot_truthy_num(double x, double zero) noexcept { return !aot_isnan(x) && x != zero; }",
    "",
    "__forceinline double aot_js_round_fast(double (*fn_floor)(double), double x, double half_val) noexcept {",
    "  if (!aot_isfinite(x) || x == 0.0) return x;",
    "  const double lower = fn_floor(x);",
    "  if (lower == x) return x;",
    "  const double result = x - lower < half_val ? lower : lower + 1.0;",
    "  return result == 0.0 && x < 0.0 ? aot_bits_to_f64(0x8000000000000000ull) : result;",
    "}",
    "",
    "__forceinline double aot_js_round(const GodotTSXAotHostApi *_h, double x) noexcept {",
    `  return aot_js_round_fast(_h->math1[${kxFloorCore}(_h)], x, ${kdHalf}(_h));`,
    "}",
    "",
    "__forceinline double aot_js_sign(const GodotTSXAotHostApi *_h, double x) noexcept {",
    `  const double z = ${kdZero}(_h);`,
    "  if (aot_isnan(x) || x == z) return x;",
    `  return x > z ? ${kdOne}(_h) : ${kdNegOne}(_h);`,
    "}",
    "",
    "__forceinline bool aot_js_is_integer(const GodotTSXAotHostApi *_h, double x) noexcept {",
    `  return aot_isfinite(x) && _h->math1[${kxFloorCore}(_h)](x) == x;`,
    "}",
    "",
    "__forceinline double aot_js_clz32(const GodotTSXAotHostApi *_h, double x) noexcept {",
    "  uint32_t u = aot_to_u32_fast(x);",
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
    "template <typename T>",
    "__forceinline int32_t aot_span_i32_at_i64(const AotSpan<T> &s, int64_t idx) noexcept {",
    "  if (s.ptr == nullptr || static_cast<uint64_t>(idx) >= s.len) return 0;",
    "  return static_cast<int32_t>(s.ptr[static_cast<size_t>(idx)]);",
    "}",
    "",
    "__forceinline double aot_vec_at_i64(const GodotTSXAotHostApi *_h, const AotVec &v, int64_t idx) noexcept {",
    "  if (static_cast<uint64_t>(idx) >= v.size()) return aot_quiet_nan(_h);",
    "  return v[static_cast<size_t>(idx)];",
    "}",
    "",
    "template <typename T>",
    "__forceinline double aot_vec_at_i64(const GodotTSXAotHostApi *, const AotSpan<T> &s, int64_t idx, double zero_val) noexcept {",
    "  if (s.ptr == nullptr || static_cast<uint64_t>(idx) >= s.len) return zero_val;",
    "  return static_cast<double>(s.ptr[static_cast<size_t>(idx)]);",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotVec &v, int64_t idx, double val, double zero_val) noexcept {",
    "  if (static_cast<uint64_t>(idx) < 67108864ull) {",
    "    const size_t u = static_cast<size_t>(idx);",
    "    if (u >= v.size()) v.resize(u + 1u, zero_val);",
    "    if (u < v.size()) v[u] = val;",
    "  }",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotSpan<float> s, int64_t idx, double val, double) noexcept {",
    "  if (s.ptr != nullptr && static_cast<uint64_t>(idx) < s.len) s.ptr[static_cast<size_t>(idx)] = static_cast<float>(val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotSpan<double> s, int64_t idx, double val, double) noexcept {",
    "  if (s.ptr != nullptr && static_cast<uint64_t>(idx) < s.len) s.ptr[static_cast<size_t>(idx)] = val;",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotSpan<int32_t> s, int64_t idx, double val, double) noexcept {",
    "  if (s.ptr != nullptr && static_cast<uint64_t>(idx) < s.len) s.ptr[static_cast<size_t>(idx)] = aot_to_i32_fast(val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotSpan<uint32_t> s, int64_t idx, double val, double) noexcept {",
    "  if (s.ptr != nullptr && static_cast<uint64_t>(idx) < s.len) s.ptr[static_cast<size_t>(idx)] = aot_to_u32_fast(val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set_i64(const GodotTSXAotHostApi *, AotSpan<uint8_t> s, int64_t idx, double val, double) noexcept {",
    "  if (s.ptr != nullptr && static_cast<uint64_t>(idx) < s.len) s.ptr[static_cast<size_t>(idx)] = static_cast<uint8_t>(aot_to_u32_fast(val) & 0xffu);",
    "  return val;",
    "}",
    "",
    "#ifdef _MSC_VER",
    "template <typename T>",
    "__forceinline T aot_unaligned_read(const uint8_t *p) noexcept {",
    "  return *reinterpret_cast<const T __unaligned *>(p);",
    "}",
    "template <typename T>",
    "__forceinline void aot_unaligned_write(uint8_t *p, T v) noexcept {",
    "  *reinterpret_cast<T __unaligned *>(p) = v;",
    "}",
    "#else",
    "template <typename T>",
    "struct __attribute__((packed)) AotPackedCell { T v; };",
    "template <typename T>",
    "__forceinline T aot_unaligned_read(const uint8_t *p) noexcept {",
    "  return reinterpret_cast<const AotPackedCell<T> *>(p)->v;",
    "}",
    "template <typename T>",
    "__forceinline void aot_unaligned_write(uint8_t *p, T v) noexcept {",
    "  reinterpret_cast<AotPackedCell<T> *>(p)->v = v;",
    "}",
    "#endif",
    "",
    "__forceinline double aot_slen(const AotSpan<uint8_t> &s, size_t stride) noexcept {",
    "  return static_cast<double>((s.ptr != nullptr && stride > 0u) ? (s.len / stride) : size_t(0u));",
    "}",
    "",
    "__forceinline bool aot_sguard(const AotSpan<uint8_t> &s, double init_d, double limit_d, size_t stride) noexcept {",
    "  if (s.ptr == nullptr || stride == 0u) return false;",
    "  const uint64_t ib = aot_f64_to_bits(init_d);",
    "  const uint64_t lb = aot_f64_to_bits(limit_d);",
    "  if ((ib & 0x7ff0000000000000ull) >= 0x41e0000000000000ull || (lb & 0x7ff0000000000000ull) >= 0x41e0000000000000ull) return false;",
    "  const int64_t ii = static_cast<int64_t>(init_d);",
    "  const int64_t li = static_cast<int64_t>(limit_d);",
    "  if (ii < 0 || li < 0 || static_cast<double>(ii) != init_d || static_cast<double>(li) != limit_d) return false;",
    "  return static_cast<uint64_t>(li) <= (s.len / stride);",
    "}",
    "",
    "template <typename T>",
    "__forceinline bool aot_sbounds_ok(const AotSpan<uint8_t> &s, int64_t boff) noexcept {",
    "  return s.ptr != nullptr && boff >= 0 && s.len >= sizeof(T) && static_cast<uint64_t>(boff) <= (s.len - sizeof(T));",
    "}",
    "",
    "#define JB_DEF_STRUCT_ACCESSORS(SUFFIX, CTYPE, WRITE_CONV) \\",
    "  __forceinline double aot_sload_##SUFFIX(const AotSpan<uint8_t> &s, int64_t boff, double z) noexcept { \\",
    "    return aot_sbounds_ok<CTYPE>(s, boff) ? static_cast<double>(aot_unaligned_read<CTYPE>(s.ptr + static_cast<size_t>(boff))) : z; \\",
    "  } \\",
    "  __forceinline double aot_uload_##SUFFIX(const AotSpan<uint8_t> &s, int64_t boff) noexcept { \\",
    "    return static_cast<double>(aot_unaligned_read<CTYPE>(s.ptr + static_cast<size_t>(boff))); \\",
    "  } \\",
    "  __forceinline double aot_sstore_##SUFFIX(AotSpan<uint8_t> s, int64_t boff, double val) noexcept { \\",
    "    if (aot_sbounds_ok<CTYPE>(s, boff)) aot_unaligned_write<CTYPE>(s.ptr + static_cast<size_t>(boff), WRITE_CONV); \\",
    "    return val; \\",
    "  } \\",
    "  __forceinline double aot_ustore_##SUFFIX(AotSpan<uint8_t> s, int64_t boff, double val) noexcept { \\",
    "    aot_unaligned_write<CTYPE>(s.ptr + static_cast<size_t>(boff), WRITE_CONV); \\",
    "    return val; \\",
    "  }",
    "",
    "JB_DEF_STRUCT_ACCESSORS(f64, double, val)",
    "JB_DEF_STRUCT_ACCESSORS(f32, float, static_cast<float>(val))",
    "JB_DEF_STRUCT_ACCESSORS(i32, int32_t, aot_to_i32_fast(val))",
    "JB_DEF_STRUCT_ACCESSORS(u32, uint32_t, aot_to_u32_fast(val))",
    "JB_DEF_STRUCT_ACCESSORS(i16, int16_t, static_cast<int16_t>(aot_to_i32_fast(val)))",
    "JB_DEF_STRUCT_ACCESSORS(u16, uint16_t, static_cast<uint16_t>(aot_to_u32_fast(val)))",
    "JB_DEF_STRUCT_ACCESSORS(i8, int8_t, static_cast<int8_t>(aot_to_i32_fast(val)))",
    "JB_DEF_STRUCT_ACCESSORS(u8, uint8_t, static_cast<uint8_t>(aot_to_u32_fast(val) & 0xffu))",
    "#undef JB_DEF_STRUCT_ACCESSORS",
    "",
    "__forceinline double aot_str_char_code_at_i64(const GodotTSXAotHostApi *_h, const AotStr &s, int64_t idx) noexcept {",
    "  if (static_cast<uint64_t>(idx) >= s.size()) return aot_quiet_nan(_h);",
    "  return static_cast<double>(static_cast<uint8_t>(s[static_cast<size_t>(idx)]));",
    "}",
    "",
    "__forceinline bool aot_try_index(const GodotTSXAotHostApi *_h, double idx, size_t limit, size_t &out_i) noexcept {",
    `  const double z = ${kdZero}(_h);`,
    `  const double max_u32 = ${kdTwo32}(_h);`,
    "  if (!aot_isfinite(idx) || idx < z || idx >= max_u32) return false;",
    "  const uint64_t u = static_cast<uint64_t>(idx);",
    "  if (static_cast<double>(u) != idx || u >= limit) return false;",
    "  out_i = static_cast<size_t>(u);",
    "  return true;",
    "}",
    "",
    "__forceinline double aot_vec_at(const GodotTSXAotHostApi *_h, const AotVec &v, double idx) noexcept {",
    "  size_t i = 0u;",
    "  if (!aot_try_index(_h, idx, v.size(), i)) return aot_quiet_nan(_h);",
    "  return v[i];",
    "}",
    "",
    "template <typename T>",
    "__forceinline double aot_vec_at(const GodotTSXAotHostApi *_h, const AotSpan<T> &s, double idx) noexcept {",
    "  size_t i = 0u;",
    `  if (s.ptr == nullptr || !aot_try_index(_h, idx, s.len, i)) return ${kdZero}(_h);`,
    "  return static_cast<double>(s.ptr[i]);",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotVec &v, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (aot_try_index(_h, idx, 67108864u, i)) {",
    `    if (i >= v.size()) v.resize(i + 1u, ${kdZero}(_h));`,
    "    if (i < v.size()) v[i] = val;",
    "  }",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotSpan<float> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = static_cast<float>(val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotSpan<double> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = val;",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotSpan<int32_t> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = aot_to_i32(_h, val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotSpan<uint32_t> s, double idx, double val) noexcept {",
    "  size_t i = 0u;",
    "  if (s.ptr != nullptr && aot_try_index(_h, idx, s.len, i)) s.ptr[i] = aot_to_u32(_h, val);",
    "  return val;",
    "}",
    "",
    "__forceinline double aot_vec_set(const GodotTSXAotHostApi *_h, AotSpan<uint8_t> s, double idx, double val) noexcept {",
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
    "__forceinline double aot_str_char_code_at(const GodotTSXAotHostApi *_h, const AotStr &s, double idx) noexcept {",
    "  if (aot_isnan(idx)) idx = 0.0;",
    "  if (idx <= -1.0 || idx >= static_cast<double>(s.size()) || s.size() == 0) return aot_quiet_nan(_h);",
    "  return static_cast<double>(static_cast<uint8_t>(s[static_cast<size_t>(idx)]));",
    "}",
    "",
    "__forceinline AotStr aot_str_from_char_code(const GodotTSXAotHostApi *_h, double code) noexcept {",
    "  const char ch = static_cast<char>(aot_to_u32(_h, code) & 0xffu);",
    "  return AotStr(_h, &ch, 1u);",
    "}",
    "",
    "__forceinline const AotStr &aot_as_str(const GodotTSXAotHostApi *, const AotStr &s) noexcept { return s; }",
    "__forceinline AotStr aot_as_str(const GodotTSXAotHostApi *_h, double v) noexcept {",
    "  uint32_t len = 0u;",
    "  const char *p = _h->fn_f64_to_str(v, &len);",
    "  return AotStr(_h, p, len);",
    "}",
    "__forceinline AotStr aot_as_str(const GodotTSXAotHostApi *_h, bool b) noexcept {",
    "  return b ? AotStr(_h, \"true\", 4u) : AotStr(_h, \"false\", 5u);",
    "}",
    "",
    "__forceinline AotStr aot_str_concat(const GodotTSXAotHostApi *_h, const AotStr &a, const AotStr &b) noexcept {",
    "  AotStr out(_h, a.size() + b.size());",
    "  if (out.mut_data()) {",
    "    if (a.size() > 0) memcpy(out.mut_data(), a.data(), a.size());",
    "    if (b.size() > 0) memcpy(out.mut_data() + a.size(), b.data(), b.size());",
    "  }",
    "  return out;",
    "}",
    "",
    ...cppForwardDecls,
    "",
    ...cppInlineSections,
    "",
    ...shuffleableTopLevelUnits,
    "",
    "} // namespace",
    "",
    "#if defined(_WIN32) && !defined(JB_AOT_STATIC_LINK)",
    'extern "C" int __stdcall jb_dll_entry(void *, uint32_t, void *) {',
    "  return 1;",
    "}",
    "#endif",
    "",
    "#ifdef JB_AOT_STATIC_LINK",
    "static int32_t jb_k0(",
    "#else",
    'extern "C" JB_AOT_EXPORT int32_t jb_k0(',
    "#endif",
    "    uint32_t slot_id,",
    "    int32_t argc,",
    "    const GodotTSXAotValue *argv,",
    "    GodotTSXAotValue *out_result,",
    "    const GodotTSXAotHostApi *host) {",
    "  if (out_result == nullptr || host == nullptr) return -1;",
    "  memset(out_result, 0, sizeof(GodotTSXAotValue));",
    "  uint32_t mix = (slot_id ^ host->session_slot_mask) + 0x9e3779b9u;",
    "  mix = (mix ^ (mix >> 16u)) * 0x85ebca6bu;",
    "  mix = (mix ^ (mix >> 13u)) * 0xc2b2ae35u;",
    `  const uint32_t target = ((mix ^ (mix >> 16u)) ^ ${formatHexU32(slotSalt32)}) + host->rt_zero;`,
    "  switch (target) {",
    ...dispatchTableEntries.map(
      (e) => `    case ${formatHexU32(e.slotTag)}: return ${e.wrapperName}(argc, argv, out_result, host);`,
    ),
    "    default: return -2;",
    "  }",
    "}",
    "",
    "#if defined(__EMSCRIPTEN__)",
    "static_assert(sizeof(GodotTSXAotValue) == 24, \"wasm32 GodotTSXAotValue layout must be 24 bytes\");",
    "namespace {",
    "static uint8_t *g_em_arena_base = nullptr;",
    "static size_t g_em_arena_cap = 0u;",
    "static size_t g_em_arena_off = 0u;",
    "static char g_em_num_str[64] = {};",
    "",
    "static double em_fabs(double x) { return std::fabs(x); }",
    "static double em_floor(double x) { return std::floor(x); }",
    "static double em_ceil(double x) { return std::ceil(x); }",
    "static double em_trunc(double x) { return std::trunc(x); }",
    "static double em_sqrt(double x) { return std::sqrt(x); }",
    "static double em_sin(double x) { return std::sin(x); }",
    "static double em_cos(double x) { return std::cos(x); }",
    "static double em_tan(double x) { return std::tan(x); }",
    "static double em_asin(double x) { return std::asin(x); }",
    "static double em_acos(double x) { return std::acos(x); }",
    "static double em_atan(double x) { return std::atan(x); }",
    "static double em_exp(double x) { return std::exp(x); }",
    "static double em_log(double x) { return std::log(x); }",
    "static double em_log2(double x) { return std::log2(x); }",
    "static double em_log10(double x) { return std::log10(x); }",
    "static double em_fmod(double x, double y) { return std::fmod(x, y); }",
    "static double em_pow(double x, double y) { return std::pow(x, y); }",
    "static double em_atan2(double x, double y) { return std::atan2(x, y); }",
    "static double em_fmin(double x, double y) {",
    "  if (aot_isnan(x) || aot_isnan(y)) return __builtin_nan(\"\");",
    "  if (x < y) return x;",
    "  if (y < x) return y;",
    "  return ((aot_f64_to_bits(x) | aot_f64_to_bits(y)) & 0x8000000000000000ull) ? -0.0 : 0.0;",
    "}",
    "static double em_fmax(double x, double y) {",
    "  if (aot_isnan(x) || aot_isnan(y)) return __builtin_nan(\"\");",
    "  if (x > y) return x;",
    "  if (y > x) return y;",
    "  return ((aot_f64_to_bits(x) & aot_f64_to_bits(y)) & 0x8000000000000000ull) ? -0.0 : 0.0;",
    "}",
    "static void *em_alloc(size_t n) {",
    "  const size_t aligned = ((n == 0u ? 8u : n) + 7u) & ~size_t(7u);",
    "  if (g_em_arena_base == nullptr || g_em_arena_off + aligned > g_em_arena_cap) {",
    "    size_t next_cap = g_em_arena_cap == 0u ? 65536u : g_em_arena_cap * 2u;",
    "    while (next_cap < g_em_arena_off + aligned) next_cap *= 2u;",
    "    auto *next_buf = static_cast<uint8_t *>(std::malloc(next_cap));",
    "    if (!next_buf) return nullptr;",
    "    if (g_em_arena_base && g_em_arena_off > 0u) std::memcpy(next_buf, g_em_arena_base, g_em_arena_off);",
    "    if (g_em_arena_base) std::free(g_em_arena_base);",
    "    g_em_arena_base = next_buf;",
    "    g_em_arena_cap = next_cap;",
    "  }",
    "  void *p = g_em_arena_base + g_em_arena_off;",
    "  g_em_arena_off += aligned;",
    "  return p;",
    "}",
    "static void em_free(void *) {}",
    "static const char *em_stage_return_str(const char *p, uint32_t len) {",
    "  char *dst = static_cast<char *>(em_alloc(static_cast<size_t>(len) + 1u));",
    "  if (!dst) return \"\";",
    "  if (p && len > 0u) std::memcpy(dst, p, len);",
    "  dst[len] = '\\0';",
    "  return dst;",
    "}",
    "static const char *em_f64_to_str(double v, uint32_t *out_len) {",
    "  const int n = std::snprintf(g_em_num_str, sizeof(g_em_num_str), \"%.15g\", v);",
    "  const uint32_t u = (n > 0 && static_cast<size_t>(n) < sizeof(g_em_num_str)) ? static_cast<uint32_t>(n) : 0u;",
    "  if (out_len) *out_len = u;",
    "  return g_em_num_str;",
    "}",
    "static GodotTSXAotHostApi g_em_host_api = {};",
    "static bool g_em_host_ready = false;",
    "static void ensure_em_host_api() {",
    "  if (g_em_host_ready) return;",
    "  g_em_host_ready = true;",
    `  if (g_em_host_api.session_slot_mask == 0u) g_em_host_api.session_slot_mask = ${formatHexU32(effSlotMask)};`,
    "  g_em_host_api.rt_zero = 0u;",
    `  if (g_em_host_api.const_unmask_key == 0ull) g_em_host_api.const_unmask_key = ${formatHexU64(effConstKey64)};`,
    "  g_em_host_api.math1[0] = &em_fabs; g_em_host_api.math1[1] = &em_floor; g_em_host_api.math1[2] = &em_ceil;",
    "  g_em_host_api.math1[3] = &em_trunc; g_em_host_api.math1[4] = &em_sqrt; g_em_host_api.math1[5] = &em_sin;",
    "  g_em_host_api.math1[6] = &em_cos; g_em_host_api.math1[7] = &em_tan; g_em_host_api.math1[8] = &em_asin;",
    "  g_em_host_api.math1[9] = &em_acos; g_em_host_api.math1[10] = &em_atan; g_em_host_api.math1[11] = &em_exp;",
    "  g_em_host_api.math1[12] = &em_log; g_em_host_api.math1[13] = &em_log2; g_em_host_api.math1[14] = &em_log10;",
    "  g_em_host_api.math2[0] = &em_fmod; g_em_host_api.math2[1] = &em_pow; g_em_host_api.math2[2] = &em_atan2;",
    "  g_em_host_api.math2[3] = &em_fmin; g_em_host_api.math2[4] = &em_fmax;",
    "  g_em_host_api.fn_alloc = &em_alloc;",
    "  g_em_host_api.fn_free = &em_free;",
    "  g_em_host_api.fn_stage_return_str = &em_stage_return_str;",
    "  g_em_host_api.fn_f64_to_str = &em_f64_to_str;",
    "}",
    "} // namespace",
    'extern "C" __attribute__((visibility("default"))) void jb_wasm_init(uint32_t slot_mask, uint32_t key_lo, uint32_t key_hi) {',
    "  ensure_em_host_api();",
    "  if (slot_mask != 0u) g_em_host_api.session_slot_mask = slot_mask;",
    "  const uint64_t k = (static_cast<uint64_t>(key_hi) << 32u) | static_cast<uint64_t>(key_lo);",
    "  if (k != 0ull) g_em_host_api.const_unmask_key = k;",
    "}",
    'extern "C" __attribute__((visibility("default"))) void jb_wasm_arena_reset() {',
    "  g_em_arena_off = 0u;",
    "  if (g_em_arena_cap > (4u * 1024u * 1024u) && g_em_arena_base != nullptr) {",
    "    std::free(g_em_arena_base);",
    "    g_em_arena_base = nullptr;",
    "    g_em_arena_cap = 0u;",
    "  }",
    "}",
    'extern "C" __attribute__((visibility("default"))) uint32_t jb_wasm_arena_alloc(uint32_t byte_len) {',
    "  void *p = em_alloc(static_cast<size_t>(byte_len == 0u ? 8u : byte_len));",
    "  return static_cast<uint32_t>(reinterpret_cast<uintptr_t>(p));",
    "}",
    'extern "C" __attribute__((visibility("default"))) int32_t jb_wasm_dispatch(uint32_t slot_id, int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res) {',
    "  ensure_em_host_api();",
    "  return jb_k0(slot_id, argc, argv, out_res, &g_em_host_api);",
    "}",
    'extern "C" __attribute__((visibility("default"))) int32_t jb_wasm_parallel_range(uint32_t slot_id, int32_t range_offset, int32_t begin, int32_t end, int32_t base_argc, const GodotTSXAotValue *base_argv) {',
    "  ensure_em_host_api();",
    "  if (end <= begin || base_argc < 0 || base_argc > 32) return 0;",
    "  GodotTSXAotValue full_argv[34];",
    "  const int32_t ro = range_offset < 0 ? 0 : (range_offset > base_argc ? base_argc : range_offset);",
    "  for (int32_t i = 0; i < ro; ++i) full_argv[i] = base_argv[i];",
    "  full_argv[ro] = GodotTSXAotValue{1u, 0u, 0u, 0u, static_cast<double>(begin), nullptr};",
    "  full_argv[ro + 1] = GodotTSXAotValue{1u, 0u, 0u, 0u, static_cast<double>(end), nullptr};",
    "  for (int32_t i = ro; i < base_argc; ++i) full_argv[i + 2] = base_argv[i];",
    "  GodotTSXAotValue out_res{};",
    "  return jb_k0(slot_id, base_argc + 2, full_argv, &out_res, &g_em_host_api);",
    "}",
    "#elif defined(__wasm__)",
    "static_assert(sizeof(GodotTSXAotValue) == 24, \"wasm32 GodotTSXAotValue layout must be 24 bytes\");",
    "extern unsigned char __heap_base;",
    'extern "C" __attribute__((import_module("env"), import_name("jb_m1"))) double jb_wasm_imp_m1(int32_t op, double x);',
    'extern "C" __attribute__((import_module("env"), import_name("jb_m2"))) double jb_wasm_imp_m2(int32_t op, double x, double y);',
    'extern "C" __attribute__((import_module("env"), import_name("jb_f2s"))) uint32_t jb_wasm_imp_f2s(double val, char *dst, uint32_t cap);',
    "",
    "namespace {",
    "static size_t g_wasm_arena_head = 0u;",
    "static char g_wasm_num_str[64] = {};",
    "",
    "static double wm_fabs(double x) { return __builtin_fabs(x); }",
    "static double wm_floor(double x) { return __builtin_floor(x); }",
    "static double wm_ceil(double x) { return __builtin_ceil(x); }",
    "static double wm_trunc(double x) { return __builtin_trunc(x); }",
    "static double wm_sqrt(double x) { return __builtin_sqrt(x); }",
    "static double wm_sin(double x) { return jb_wasm_imp_m1(5, x); }",
    "static double wm_cos(double x) { return jb_wasm_imp_m1(6, x); }",
    "static double wm_tan(double x) { return jb_wasm_imp_m1(7, x); }",
    "static double wm_asin(double x) { return jb_wasm_imp_m1(8, x); }",
    "static double wm_acos(double x) { return jb_wasm_imp_m1(9, x); }",
    "static double wm_atan(double x) { return jb_wasm_imp_m1(10, x); }",
    "static double wm_exp(double x) { return jb_wasm_imp_m1(11, x); }",
    "static double wm_log(double x) { return jb_wasm_imp_m1(12, x); }",
    "static double wm_log2(double x) { return jb_wasm_imp_m1(13, x); }",
    "static double wm_log10(double x) { return jb_wasm_imp_m1(14, x); }",
    "static double wm_fmod(double x, double y) { return jb_wasm_imp_m2(0, x, y); }",
    "static double wm_pow(double x, double y) { return jb_wasm_imp_m2(1, x, y); }",
    "static double wm_atan2(double x, double y) { return jb_wasm_imp_m2(2, x, y); }",
    "static double wm_fmin(double x, double y) {",
    "  if (aot_isnan(x) || aot_isnan(y)) return __builtin_nan(\"\");",
    "  if (x < y) return x;",
    "  if (y < x) return y;",
    "  return ((aot_f64_to_bits(x) | aot_f64_to_bits(y)) & 0x8000000000000000ull) ? -0.0 : 0.0;",
    "}",
    "static double wm_fmax(double x, double y) {",
    "  if (aot_isnan(x) || aot_isnan(y)) return __builtin_nan(\"\");",
    "  if (x > y) return x;",
    "  if (y > x) return y;",
    "  return ((aot_f64_to_bits(x) & aot_f64_to_bits(y)) & 0x8000000000000000ull) ? -0.0 : 0.0;",
    "}",
    "",
    "static void *wm_alloc(size_t n) {",
    "  if (g_wasm_arena_head == 0u) {",
    "    g_wasm_arena_head = (reinterpret_cast<size_t>(&__heap_base) + 15u) & ~size_t(15u);",
    "  }",
    "  const size_t aligned = ((n == 0u ? 8u : n) + 7u) & ~size_t(7u);",
    "  const size_t limit = static_cast<size_t>(__builtin_wasm_memory_size(0)) * 65536u;",
    "  if (aligned > limit || g_wasm_arena_head > limit - aligned) {",
    "    const size_t need_pages = ((g_wasm_arena_head + aligned - limit) + 65535u) / 65536u;",
    "    if (__builtin_wasm_memory_grow(0, need_pages < 2u ? 2u : need_pages) == static_cast<size_t>(-1)) {",
    "      return nullptr;",
    "    }",
    "  }",
    "  void *p = reinterpret_cast<void *>(g_wasm_arena_head);",
    "  g_wasm_arena_head += aligned;",
    "  return p;",
    "}",
    "static void wm_free(void *) {}",
    "static const char *wm_stage_return_str(const char *p, uint32_t len) {",
    "  char *dst = static_cast<char *>(wm_alloc(static_cast<size_t>(len) + 1u));",
    "  if (!dst) return \"\";",
    "  if (p && len > 0u) memcpy(dst, p, len);",
    "  dst[len] = '\\0';",
    "  return dst;",
    "}",
    "static const char *wm_f64_to_str(double v, uint32_t *out_len) {",
    "  const uint32_t n = jb_wasm_imp_f2s(v, g_wasm_num_str, 64u);",
    "  if (out_len) *out_len = n;",
    "  return g_wasm_num_str;",
    "}",
    "",
    "static GodotTSXAotHostApi g_wasm_host_api = {",
    `  ${formatHexU32(effSlotMask)},`,
    "  0u,",
    `  ${formatHexU64(effConstKey64)},`,
    "  { &wm_fabs, &wm_floor, &wm_ceil, &wm_trunc, &wm_sqrt, &wm_sin, &wm_cos, &wm_tan, &wm_asin, &wm_acos, &wm_atan, &wm_exp, &wm_log, &wm_log2, &wm_log10 },",
    "  { &wm_fmod, &wm_pow, &wm_atan2, &wm_fmin, &wm_fmax },",
    "  &wm_alloc,",
    "  &wm_free,",
    "  &wm_stage_return_str,",
    "  &wm_f64_to_str,",
    "};",
    "} // namespace",
    "",
    'extern "C" __attribute__((visibility("default"), export_name("jb_wasm_init"))) void jb_wasm_init(uint32_t slot_mask, uint32_t key_lo, uint32_t key_hi) {',
    "  if (slot_mask != 0u) g_wasm_host_api.session_slot_mask = slot_mask;",
    "  const uint64_t k = (static_cast<uint64_t>(key_hi) << 32u) | static_cast<uint64_t>(key_lo);",
    "  if (k != 0ull) g_wasm_host_api.const_unmask_key = k;",
    "}",
    "",
    'extern "C" __attribute__((visibility("default"), export_name("jb_wasm_arena_reset"))) void jb_wasm_arena_reset() {',
    "  g_wasm_arena_head = (reinterpret_cast<size_t>(&__heap_base) + 15u) & ~size_t(15u);",
    "}",
    "",
    'extern "C" __attribute__((visibility("default"), export_name("jb_wasm_arena_alloc"))) uint32_t jb_wasm_arena_alloc(uint32_t byte_len) {',
    "  if (g_wasm_arena_head == 0u) jb_wasm_arena_reset();",
    "  const size_t aligned = ((static_cast<size_t>(byte_len == 0u ? 8u : byte_len)) + 7u) & ~size_t(7u);",
    "  const size_t limit = static_cast<size_t>(__builtin_wasm_memory_size(0)) * 65536u;",
    "  if (aligned > limit || g_wasm_arena_head > limit - aligned) return 0u;",
    "  const uint32_t out = static_cast<uint32_t>(g_wasm_arena_head);",
    "  g_wasm_arena_head += aligned;",
    "  return out;",
    "}",
    "",
    'extern "C" __attribute__((visibility("default"), export_name("jb_wasm_dispatch"))) int32_t jb_wasm_dispatch(uint32_t slot_id, int32_t argc, const GodotTSXAotValue *argv, GodotTSXAotValue *out_res) {',
    "  return jb_k0(slot_id, argc, argv, out_res, &g_wasm_host_api);",
    "}",
    "",
    'extern "C" __attribute__((visibility("default"), export_name("jb_wasm_parallel_range"))) int32_t jb_wasm_parallel_range(uint32_t slot_id, int32_t range_offset, int32_t begin, int32_t end, int32_t base_argc, const GodotTSXAotValue *base_argv) {',
    "  if (end <= begin || base_argc < 0 || base_argc > 32) return 0;",
    "  GodotTSXAotValue full_argv[34];",
    "  const int32_t ro = range_offset < 0 ? 0 : (range_offset > base_argc ? base_argc : range_offset);",
    "  for (int32_t i = 0; i < ro; ++i) full_argv[i] = base_argv[i];",
    "  full_argv[ro] = GodotTSXAotValue{1u, 0u, 0u, 0u, static_cast<double>(begin), nullptr};",
    "  full_argv[ro + 1] = GodotTSXAotValue{1u, 0u, 0u, 0u, static_cast<double>(end), nullptr};",
    "  for (int32_t i = ro; i < base_argc; ++i) full_argv[i + 2] = base_argv[i];",
    "  GodotTSXAotValue out_res{};",
    "  return jb_k0(slot_id, base_argc + 2, full_argv, &out_res, &g_wasm_host_api);",
    "}",
    "#endif",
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

  const textSec = sections.find((s) => s.name === ".text") || null;

  // Record relocated byte offsets inside .text before stripping metadata
  const relocTextByteSet = new Set();
  const relocRva = pe.readUInt32LE(optOff + 152);
  const relocSz = pe.readUInt32LE(optOff + 156);
  if (textSec && relocRva > 0 && relocSz >= 8) {
    const relocStartOff = rvaToOff(relocRva);
    if (relocStartOff >= 0 && relocStartOff + relocSz <= pe.length) {
      let cur = relocStartOff;
      const relocEnd = relocStartOff + relocSz;
      while (cur + 8 <= relocEnd) {
        const pageRva = pe.readUInt32LE(cur);
        const blkSize = pe.readUInt32LE(cur + 4);
        if (blkSize < 8 || cur + blkSize > relocEnd) break;
        const entryCount = (blkSize - 8) >>> 1;
        for (let i = 0; i < entryCount; i += 1) {
          const entry = pe.readUInt16LE(cur + 8 + i * 2);
          const rType = entry >>> 12;
          if (rType === 10) {
            const targetRva = pageRva + (entry & 0x0fff);
            if (
              targetRva >= textSec.virtualAddress &&
              targetRva < textSec.virtualAddress + Math.max(textSec.virtualSize, textSec.sizeOfRawData)
            ) {
              const baseTextOff = targetRva - textSec.virtualAddress;
              for (let b = 0; b < 8; b += 1) relocTextByteSet.add(baseTextOff + b);
            }
          }
        }
        cur += blkSize;
      }
    }
  }

  // Extract exact function [BeginAddress, EndAddress) ranges from .pdata before physically wiping it
  const pdataFunctionBounds = [];
  const pdataRva = pe.readUInt32LE(optOff + 136);
  const pdataSz = pe.readUInt32LE(optOff + 140);
  if (textSec && pdataRva > 0 && pdataSz >= 12) {
    const pdataOff = rvaToOff(pdataRva);
    if (pdataOff >= 0 && pdataOff + pdataSz <= pe.length) {
      const textMaxRva =
        textSec.virtualAddress + Math.max(textSec.virtualSize, textSec.sizeOfRawData);
      for (let off = pdataOff; off + 12 <= pdataOff + pdataSz; off += 12) {
        const beginRva = pe.readUInt32LE(off);
        const endRva = pe.readUInt32LE(off + 4);
        if (beginRva >= textSec.virtualAddress && endRva > beginRva && endRva <= textMaxRva) {
          pdataFunctionBounds.push({
            startOff: (beginRva - textSec.virtualAddress) >>> 0,
            endOff: (endRva - textSec.virtualAddress) >>> 0,
          });
        }
      }
      pe.fill(0, pdataOff, pdataOff + pdataSz);
    }
  }

  // Physically wipe IMAGE_EXPORT_DIRECTORY + DataDirectory[0], DataDirectory[3] (.pdata), DataDirectory[6] (Debug), and .pdata/.xdata sections
  pe.fill(0, expOff, expOff + expSz);
  pe.writeUInt32LE(0, optOff + 112);
  pe.writeUInt32LE(0, optOff + 116);
  pe.writeUInt32LE(0, optOff + 136);
  pe.writeUInt32LE(0, optOff + 140);
  pe.writeUInt32LE(0, optOff + 160);
  pe.writeUInt32LE(0, optOff + 164);
  for (const s of sections) {
    if (
      (s.name === ".pdata" || s.name === ".xdata") &&
      s.pointerToRawData > 0 &&
      s.sizeOfRawData > 0 &&
      s.pointerToRawData + s.sizeOfRawData <= pe.length
    ) {
      pe.fill(0, s.pointerToRawData, s.pointerToRawData + s.sizeOfRawData);
    }
  }

  // Wipe DOS stub & MSVC Rich Header [0x40 .. peOff), timestamps, linker version, and checksum
  if (peOff > 0x40) {
    pe.fill(0, 0x40, peOff);
  }
  pe.writeUInt32LE(0, peOff + 8); // TimeDateStamp
  pe.writeUInt8(0, optOff + 2);   // MajorLinkerVersion
  pe.writeUInt8(0, optOff + 3);   // MinorLinkerVersion
  pe.writeUInt32LE(0, optOff + 64); // CheckSum

  return {
    strippedPeBuffer: pe,
    entryRva: entryRva >>> 0,
    textSection: textSec,
    sections,
    relocTextByteSet,
    pdataFunctionBounds,
  };
}

function desynchronizePeTextInterFunctionPadding(
  pe,
  textSection,
  mapText,
  relocTextByteSet,
  pdataFunctionBounds,
  seedBuffer,
) {
  if (
    !textSection ||
    textSection.pointerToRawData <= 0 ||
    textSection.sizeOfRawData <= 0 ||
    textSection.pointerToRawData + textSection.sizeOfRawData > pe.length
  ) {
    return;
  }

  let rngState =
    ((seedBuffer && seedBuffer.length >= 4 ? seedBuffer.readUInt32LE(0) : 0x9e3779b9) | 1) >>> 0;
  const nextU32 = () => {
    rngState ^= (rngState << 13) >>> 0;
    rngState ^= rngState >>> 17;
    rngState ^= (rngState << 5) >>> 0;
    return rngState >>> 0;
  };

  const rawStart = textSection.pointerToRawData;
  const textEndOffset = Math.min(
    textSection.virtualSize || textSection.sizeOfRawData,
    textSection.sizeOfRawData,
  );
  if (textEndOffset <= 0) return;

  const pdataRanges = Array.isArray(pdataFunctionBounds) ? pdataFunctionBounds : [];
  const isInsidePdataFunction = (off) => {
    for (let i = 0; i < pdataRanges.length; i += 1) {
      if (off >= pdataRanges[i].startOff && off < pdataRanges[i].endOff) return true;
    }
    return false;
  };

  const targetSet = new Set([textEndOffset]);
  for (const r of pdataRanges) {
    if (r.startOff > 0 && r.startOff <= textEndOffset) targetSet.add(r.startOff);
  }
  if (mapText) {
    for (const line of String(mapText).split(/\r?\n/)) {
      const m = line.match(/^\s*0001:([0-9a-fA-F]{8})\s+\S+/);
      if (m) {
        const off = parseInt(m[1], 16) >>> 0;
        if (off > 0 && off <= textEndOffset) targetSet.add(off);
      }
    }
  }
  const gapTargets = Array.from(targetSet).sort((a, b) => a - b);

  const ALU3 = [
    [0x48, 0x31, 0xc0], // xor rax, rax
    [0x48, 0x89, 0xc8], // mov rax, rcx
    [0x48, 0x01, 0xd0], // add rax, rdx
    [0x48, 0x29, 0xc8], // sub rax, rcx
    [0x4d, 0x31, 0xc0], // xor r8, r8
    [0x4c, 0x89, 0xc8], // mov rax, r9
  ];
  const ALU2 = [
    [0x31, 0xc0], // xor eax, eax
    [0x31, 0xd2], // xor edx, edx
    [0x89, 0xc8], // mov eax, ecx
    [0x01, 0xd0], // add eax, edx
    [0x29, 0xd0], // sub eax, edx
    [0x85, 0xc0], // test eax, eax
  ];
  const TAIL1 = [0x3d, 0x05, 0x35, 0xa8, 0x3c]; // cmp/add/xor eax, imm32 | test/cmp al, imm8
  const TAIL2 = [
    [0x48, 0xb8], // movabs rax, imm64 (consumes 8 bytes of next prologue)
    [0x48, 0xba], // movabs rdx, imm64 (consumes 8 bytes of next prologue)
    [0x49, 0xb8], // movabs r8, imm64  (consumes 8 bytes of next prologue)
    [0x49, 0xbb], // movabs r11, imm64 (consumes 8 bytes of next prologue)
    [0x81, 0xf1], // xor ecx, imm32    (consumes 4 bytes of next prologue)
    [0x81, 0xc2], // add edx, imm32    (consumes 4 bytes of next prologue)
    [0x69, 0xc0], // imul eax, eax, imm32 (consumes 4 bytes of next prologue)
  ];
  const TAIL3 = [
    [0x48, 0x81, 0xf0], // xor rax, imm32 (consumes 4 bytes of next prologue)
    [0x48, 0x81, 0xc2], // add rdx, imm32 (consumes 4 bytes of next prologue)
    [0x49, 0x81, 0xf0], // xor r8, imm32  (consumes 4 bytes of next prologue)
    [0x48, 0x69, 0xc0], // imul rax, rax, imm32 (consumes 4 bytes of next prologue)
  ];

  const writeBytes = (dstOff, arr) => {
    for (let i = 0; i < arr.length; i += 1) {
      pe[dstOff + i] = arr[i];
    }
  };

  // Fill an exact length (0 or >= 2) with valid x86-64 ALU instructions so linear sweep stays aligned up to tail stub
  const fillExactAluPrefix = (dstOff, len) => {
    let cur = dstOff;
    let rem = len;
    if (rem <= 0) return;
    if ((rem & 1) === 1) {
      const ins = ALU3[nextU32() % ALU3.length];
      writeBytes(cur, ins);
      cur += 3;
      rem -= 3;
    }
    while (rem >= 6 && (nextU32() & 1) === 0) {
      writeBytes(cur, ALU3[nextU32() % ALU3.length]);
      writeBytes(cur + 3, ALU3[nextU32() % ALU3.length]);
      cur += 6;
      rem -= 6;
    }
    while (rem >= 2) {
      writeBytes(cur, ALU2[nextU32() % ALU2.length]);
      cur += 2;
      rem -= 2;
    }
  };

  let prevEnd = 0;
  for (const endOff of gapTargets) {
    let p = endOff;
    while (
      p > prevEnd &&
      pe[rawStart + p - 1] === 0xcc &&
      !(relocTextByteSet && relocTextByteSet.has(p - 1)) &&
      !isInsidePdataFunction(p - 1)
    ) {
      p -= 1;
    }
    const gapLen = endOff - p;
    prevEnd = endOff;
    if (gapLen <= 0) continue;

    if (endOff < textEndOffset) {
      if (gapLen === 1) {
        pe[rawStart + p] = TAIL1[nextU32() % TAIL1.length];
      } else if (gapLen === 3) {
        writeBytes(rawStart + p, TAIL3[nextU32() % TAIL3.length]);
      } else if (gapLen >= 5 && (nextU32() & 3) === 0) {
        fillExactAluPrefix(rawStart + p, gapLen - 3);
        writeBytes(rawStart + endOff - 3, TAIL3[nextU32() % TAIL3.length]);
      } else {
        fillExactAluPrefix(rawStart + p, gapLen - 2);
        writeBytes(rawStart + endOff - 2, TAIL2[nextU32() % TAIL2.length]);
      }
    } else if (gapLen === 1) {
      pe[rawStart + p] = 0xc3;
    } else if (gapLen === 2) {
      pe[rawStart + p] = 0xf8;
      pe[rawStart + p + 1] = 0xc3;
    } else {
      fillExactAluPrefix(rawStart + p, gapLen - 1);
      pe[rawStart + endOff - 1] = 0xc3;
    }
  }
}

function parseMsvcMapFunctionRanges(mapText, textSection, exportedManifestEntries) {
  if (!mapText || !textSection) return [];
  const syms = [];
  for (const line of String(mapText).split(/\r?\n/)) {
    // Format: 0001:000001a0       ?_fn_2@?A0x...@@YANPEBUGodotTSXAotHostApi@@NN@Z 00000001800011a0 f   aot_unit.obj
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
  dllFileName = "godottsx_aot.dll",
}) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
  const vcvars64 = resolveMsvcVcvars64();
  if (!vcvars64) {
    throw new Error(
      "检测到项目包含 *.aot.ts 原生机器码模块，但未找到 Visual Studio C++ 工具链 (vcvars64.bat)；请安装 VS C++ Build Tools 或设置 GODOTTSX_MSVC_VCVARS64。",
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
      const {
        strippedPeBuffer,
        entryRva,
        textSection,
        sections,
        relocTextByteSet,
        pdataFunctionBounds,
      } = extractEntryRvaAndStripPeExportsAndMetadata(rawLinkedPe);

      desynchronizePeTextInterFunctionPadding(
        strippedPeBuffer,
        textSection,
        mapText,
        relocTextByteSet,
        pdataFunctionBounds,
        slotSeedBuffer,
      );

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

function resolveAndroidNdkClang(repoRoot) {
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:/soft/androidSDK",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android/Sdk") : "",
    repoRoot ? path.join(repoRoot, ".tools/android-sdk") : "",
  ].filter(Boolean);

  const hostTriples = process.platform === "win32"
    ? ["windows-x86_64"]
    : process.platform === "darwin"
      ? ["darwin-x86_64", "darwin-aarch64"]
      : ["linux-x86_64"];
  const exeSuffix = process.platform === "win32" ? ".exe" : "";

  for (const sdkRoot of sdkCandidates) {
    const ndkParent = path.join(sdkRoot, "ndk");
    if (!fs.existsSync(ndkParent)) continue;
    const preferredVer = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
    const versions = [preferredVer, ...fs.readdirSync(ndkParent).sort().reverse()];
    for (const ver of versions) {
      for (const host of hostTriples) {
        const clangBin = path.join(ndkParent, ver, "toolchains/llvm/prebuilt", host, "bin", `clang++${exeSuffix}`);
        if (fs.existsSync(clangBin)) {
          return clangBin;
        }
      }
    }
  }
  return null;
}

function extractEntryVaddrAndStripElfSymbols(rawElfBuffer, expectedMachine) {
  const elf = Buffer.from(rawElfBuffer);
  if (
    elf.length < 64 ||
    elf[0] !== 0x7f ||
    elf[1] !== 0x45 ||
    elf[2] !== 0x4c ||
    elf[3] !== 0x46 ||
    elf[4] !== 2 ||
    elf[5] !== 1
  ) {
    throw new Error("AOT 编译器输出不是有效的 64-bit Little-Endian ELF 镜像。");
  }
  const eType = elf.readUInt16LE(16);
  const eMachine = elf.readUInt16LE(18);
  if (eType !== 3 || eMachine !== expectedMachine) {
    throw new Error(`ELF 头类型不匹配（e_type=${eType}, e_machine=${eMachine}, expected=${expectedMachine}）。`);
  }

  const phOff = Number(elf.readBigUInt64LE(32));
  const shOff = Number(elf.readBigUInt64LE(40));
  const phEntSize = elf.readUInt16LE(54);
  const phNum = elf.readUInt16LE(56);
  const shEntSize = elf.readUInt16LE(58);
  const shNum = elf.readUInt16LE(60);

  let maxLoadFileEnd = 64 + phNum * phEntSize;
  let dynOffset = 0;
  let dynSize = 0;
  const loadSegments = [];

  for (let i = 0; i < phNum; i += 1) {
    const po = phOff + i * phEntSize;
    const pType = elf.readUInt32LE(po);
    const pFlags = elf.readUInt32LE(po + 4);
    const pOffset = Number(elf.readBigUInt64LE(po + 8));
    const pVaddr = Number(elf.readBigUInt64LE(po + 16));
    const pFilesz = Number(elf.readBigUInt64LE(po + 32));
    const pMemsz = Number(elf.readBigUInt64LE(po + 40));
    const pAlign = Number(elf.readBigUInt64LE(po + 48));

    if (pType === 2) {
      dynOffset = pOffset;
      dynSize = pFilesz;
    } else if (pType === 1 && pMemsz > 0) {
      if ((pFlags & 1) !== 0 && (pFlags & 2) !== 0) {
        throw new Error("ELF AOT 镜像严禁包含 RWX 段。");
      }
      if (pAlign < 16384) {
        throw new Error(`ELF AOT PT_LOAD 对齐 (${pAlign}) 低于 Android 15+ 16KB 页标准。`);
      }
      loadSegments.push({ pOffset, pVaddr, pFilesz, pMemsz, pFlags, pAlign });
      if (pOffset + pFilesz > maxLoadFileEnd) {
        maxLoadFileEnd = pOffset + pFilesz;
      }
    }
  }

  if (dynOffset > 0 && dynSize >= 16) {
    for (let off = dynOffset; off + 16 <= dynOffset + dynSize && off + 16 <= elf.length; off += 16) {
      const dTag = Number(elf.readBigInt64LE(off));
      if (dTag === 0) break;
      if (dTag === 1) {
        throw new Error("ELF AOT 镜像严禁包含任何外部 DT_NEEDED 动态库依赖。");
      }
    }
  }

  let entryVaddr = 0;
  if (shOff > 0 && shNum > 0 && shEntSize >= 64) {
    const shdrs = [];
    for (let i = 0; i < shNum; i += 1) {
      const so = shOff + i * shEntSize;
      if (so + 64 > elf.length) break;
      shdrs.push({
        shType: elf.readUInt32LE(so + 4),
        shOffset: Number(elf.readBigUInt64LE(so + 24)),
        shSize: Number(elf.readBigUInt64LE(so + 32)),
        shLink: elf.readUInt32LE(so + 40),
        shEntSize: Number(elf.readBigUInt64LE(so + 56)),
      });
    }

    for (const sh of shdrs) {
      // SHT_SYMTAB (2) or SHT_DYNSYM (11)
      if ((sh.shType === 2 || sh.shType === 11) && sh.shEntSize >= 24 && sh.shLink < shdrs.length) {
        const strSh = shdrs[sh.shLink];
        const symCount = Math.floor(sh.shSize / sh.shEntSize);
        for (let s = 0; s < symCount; s += 1) {
          const symOff = sh.shOffset + s * sh.shEntSize;
          const stName = elf.readUInt32LE(symOff);
          const stValue = Number(elf.readBigUInt64LE(symOff + 8));
          const stSize = Number(elf.readBigUInt64LE(symOff + 16));
          if (stName === 0 || strSh.shOffset + stName >= elf.length) continue;
          let end = strSh.shOffset + stName;
          while (end < elf.length && elf[end] !== 0) end += 1;
          const symName = elf.subarray(strSh.shOffset + stName, end).toString("utf8");
          if (symName === "jb_k0") {
            if (stValue > 0 && entryVaddr === 0) {
              entryVaddr = stValue >>> 0;
            }
            // Wipe symbol name string & dynsym entry metadata in-place
            elf.fill(0, strSh.shOffset + stName, end);
            elf.writeUInt32LE(0, symOff);
            elf.writeBigUInt64LE(0n, symOff + 8);
            if (stSize > 0) elf.writeBigUInt64LE(0n, symOff + 16);
          }
        }
      }
    }
  }

  if (entryVaddr === 0) {
    const headerEntry = Number(elf.readBigUInt64LE(24)) >>> 0;
    if (headerEntry > 0) entryVaddr = headerEntry;
  }
  if (entryVaddr === 0) {
    throw new Error("无法在 ELF64 AOT 镜像中解析 jb_k0 入口虚拟偏移。");
  }

  // Strip section header table completely & clear e_entry so only headless PT_LOAD segments remain
  elf.writeBigUInt64LE(0n, 24); // e_entry = 0
  elf.writeBigUInt64LE(0n, 40); // e_shoff = 0
  elf.writeUInt16LE(0, 58);     // e_shentsize = 0
  elf.writeUInt16LE(0, 60);     // e_shnum = 0
  elf.writeUInt16LE(0, 62);     // e_shstrndx = 0

  const trimmedLen = Math.min(elf.length, Math.max(maxLoadFileEnd, 64));
  const strippedElfBuffer = Buffer.from(elf.subarray(0, trimmedLen));

  return {
    strippedElfBuffer,
    entryVaddr: entryVaddr >>> 0,
    loadSegments,
  };
}

function compileProjectAotAndroidElf({
  repoRoot,
  aotFiles,
  arch = "arm64",
  masterKey32,
  workParentDir,
}) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
  const ndkClang = resolveAndroidNdkClang(repoRoot);
  if (!ndkClang) {
    throw new Error("未找到 Android NDK clang++ 工具链；请检查 ANDROID_HOME/ndk。");
  }

  const normArch = arch === "x86_64" ? "x86_64" : "arm64";
  const targetTriple = normArch === "x86_64" ? "x86_64-linux-android24" : "aarch64-linux-android24";
  const expectedMachine = normArch === "x86_64" ? 62 : 183;

  const resolvedWorkParent = path.resolve(String(workParentDir || require("node:os").tmpdir()));
  fs.mkdirSync(resolvedWorkParent, { recursive: true });
  const buildDir = fs.mkdtempSync(path.join(resolvedWorkParent, `aot-elf-${normArch}-`));
  try {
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

    const cppPath = path.join(buildDir, "aot_unit.cpp");
    const outSoPath = path.join(buildDir, "godottsx_aot.so");
    fs.writeFileSync(cppPath, generated.cppSource, "utf8");

    const res = childProcess.spawnSync(
      ndkClang,
      [
        `--target=${targetTriple}`,
        "-std=c++20",
        "-O3",
        "-fPIC",
        "-ffreestanding",
        "-fno-builtin",
        "-fno-exceptions",
        "-fno-rtti",
        "-fno-unwind-tables",
        "-fno-asynchronous-unwind-tables",
        "-fno-stack-protector",
        "-fno-ident",
        "-fvisibility=hidden",
        "-nostdlib",
        "-shared",
        "-Wl,-Bsymbolic",
        "-Wl,--no-undefined",
        "-Wl,-z,max-page-size=16384",
        "-Wl,--build-id=none",
        cppPath,
        "-o",
        outSoPath,
      ],
      { cwd: buildDir, encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    );
    if (res.error) throw res.error;
    if (res.status !== 0 || !fs.existsSync(outSoPath)) {
      throw new Error(
        `Android ${normArch} ELF64 AOT 编译失败（退出码=${res.status}）：\n${res.stdout || ""}\n${res.stderr || ""}`,
      );
    }

    const rawElf = fs.readFileSync(outSoPath);
    const { strippedElfBuffer, entryVaddr, loadSegments } = extractEntryVaddrAndStripElfSymbols(
      rawElf,
      expectedMachine,
    );

    const constKeyBuf = Buffer.alloc(8);
    constKeyBuf.writeBigUInt64LE(constUnmaskKeyBigInt, 0);
    const dllHmacHex = masterKey32 ? computeAotDllHmacHex(masterKey32, strippedElfBuffer) : "";
    const dllSha256 = crypto.createHash("sha256").update(strippedElfBuffer).digest("hex");

    return {
      hasAotModules: true,
      arch: normArch,
      elfBuffer: strippedElfBuffer,
      dllBuffer: strippedElfBuffer,
      dllBytes: strippedElfBuffer.length,
      dllSha256,
      dllHmacHex,
      entryRva: entryVaddr,
      sessionSlotMask: generated.sessionSlotMask,
      constUnmaskKeyBuffer: constKeyBuf,
      exportedFunctionCount: generated.exportedManifestEntries.length,
      loadSegments,
      stubSourcesByRelJs: generated.stubSourcesByRelJs,
      aotExportRenameMap: generated.aotExportRenameMap,
    };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function compileProjectAotStaticCpp({ repoRoot, aotFiles }) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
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

  const slotMaskHex = `0x${(generated.sessionSlotMask >>> 0).toString(16)}u`;
  const constKeyHex = `0x${BigInt.asUintN(64, generated.constUnmaskKeyBigInt).toString(16)}ull`;
  const staticCppSource = [
    "// Auto-generated static AOT translation unit for iOS / macOS W^X-locked native builds",
    "#define JB_AOT_STATIC_LINK 1",
    generated.cppSource,
    'extern "C" void godottsx_register_static_aot_module_c(void *dispatch_fn, uint32_t slot_mask, uint64_t const_key) noexcept;',
    "",
    'extern "C" int32_t godottsx_static_aot_entry(uint32_t slot_id, int32_t argc, const void *argv, void *out_res, const void *host) {',
    "  return jb_k0(slot_id, argc, static_cast<const GodotTSXAotValue *>(argv), static_cast<GodotTSXAotValue *>(out_res), static_cast<const GodotTSXAotHostApi *>(host));",
    "}",
    "",
    "namespace {",
    "struct GodotTSXAutoRegisterStaticAot final {",
    "  GodotTSXAutoRegisterStaticAot() noexcept {",
    `    godottsx_register_static_aot_module_c(reinterpret_cast<void *>(&godottsx_static_aot_entry), ${slotMaskHex}, ${constKeyHex});`,
    "  }",
    "} g_godottsx_auto_register_static_aot;",
    "} // namespace",
    "",
  ].join("\n");

  return {
    hasAotModules: true,
    staticCppSource,
    sessionSlotMask: generated.sessionSlotMask,
    constUnmaskKeyBigInt: generated.constUnmaskKeyBigInt,
    exportedFunctionCount: generated.exportedManifestEntries.length,
    exportedManifestEntries: generated.exportedManifestEntries,
    stubSourcesByRelJs: generated.stubSourcesByRelJs,
  };
}

function resolveWasmClangExecutable(repoRoot) {
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  const candidates = [
    process.env.GODOTTSX_WASM_CLANG,
    process.env.EMSDK ? path.join(process.env.EMSDK, "upstream/bin", `clang++${exeSuffix}`) : "",
    repoRoot ? path.join(repoRoot, ".tools/emsdk/upstream/bin", `clang++${exeSuffix}`) : "",
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

const ALLOWED_MINIGAME_WASM_VALTYPES = new Set([0x7f, 0x7e, 0x7d, 0x7c, 0x7b]);

function assertMiniGameWasmValtypesCompatible(wasmBuf) {
  if (
    wasmBuf.length < 8 ||
    wasmBuf[0] !== 0x00 ||
    wasmBuf[1] !== 0x61 ||
    wasmBuf[2] !== 0x73 ||
    wasmBuf[3] !== 0x6d
  ) {
    throw new Error("生成的 AOT Wasm 文件头无效。");
  }
  const readUleb = (buf, posObj) => {
    let result = 0;
    let shift = 0;
    while (posObj.p < buf.length) {
      const b = buf[posObj.p++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result >>> 0;
      shift += 7;
    }
    return result >>> 0;
  };
  const cursor = { p: 8 };
  while (cursor.p < wasmBuf.length) {
    const secId = wasmBuf[cursor.p++];
    const secLen = readUleb(wasmBuf, cursor);
    const secEnd = cursor.p + secLen;
    if (secId === 1) {
      // Type section
      const numTypes = readUleb(wasmBuf, cursor);
      for (let t = 0; t < numTypes; t += 1) {
        const form = wasmBuf[cursor.p++];
        if (form !== 0x60) {
          throw new Error(`Wasm AOT 包含小游戏不兼容的非函数复合类型 (0x${form.toString(16)})。`);
        }
        const paramCount = readUleb(wasmBuf, cursor);
        for (let p = 0; p < paramCount; p += 1) {
          const vt = wasmBuf[cursor.p++];
          if (!ALLOWED_MINIGAME_WASM_VALTYPES.has(vt)) {
            throw new Error(`Wasm AOT 包含小游戏不兼容的参数值类型 (0x${vt.toString(16)})。`);
          }
        }
        const retCount = readUleb(wasmBuf, cursor);
        for (let r = 0; r < retCount; r += 1) {
          const vt = wasmBuf[cursor.p++];
          if (!ALLOWED_MINIGAME_WASM_VALTYPES.has(vt)) {
            throw new Error(`Wasm AOT 包含小游戏不兼容的返回值类型 (0x${vt.toString(16)})。`);
          }
        }
      }
    }
    cursor.p = secEnd;
  }
}

function compileProjectAotWasm({
  repoRoot,
  aotFiles,
  workParentDir,
  enableSimd = true,
  wasmBootstrapPath = "/godottsx_minigame_js_resources/godottsx_aot.wasm",
}) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
  const wasmClang = resolveWasmClangExecutable(repoRoot);
  if (!wasmClang) {
    throw new Error("未找到 Wasm32 Clang 编译器（.tools/emsdk/upstream/bin/clang++）。");
  }

  const resolvedWorkParent = path.resolve(String(workParentDir || require("node:os").tmpdir()));
  fs.mkdirSync(resolvedWorkParent, { recursive: true });
  const buildDir = fs.mkdtempSync(path.join(resolvedWorkParent, "aot-wasm-"));
  try {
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

    const cppPath = path.join(buildDir, "aot_unit.cpp");
    const outWasmPath = path.join(buildDir, "godottsx_aot.wasm");
    fs.writeFileSync(cppPath, generated.cppSource, "utf8");

    const clangArgs = [
      "--target=wasm32-unknown-unknown",
      "-std=c++20",
      "-O3",
      "-ffreestanding",
      "-fno-builtin",
      "-fno-exceptions",
      "-fno-rtti",
      "-fno-ident",
      "-nostdlib",
      ...(enableSimd ? ["-msimd128"] : []),
      "-mbulk-memory",
      "-mmutable-globals",
      "-mnontrapping-fptoint",
      "-msign-ext",
      "-mno-reference-types",
      "-Wl,--no-entry",
      "-Wl,--strip-all",
      cppPath,
      "-o",
      outWasmPath,
    ];

    const res = childProcess.spawnSync(wasmClang, clangArgs, {
      cwd: buildDir,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (res.error) throw res.error;
    if (res.status !== 0 || !fs.existsSync(outWasmPath)) {
      const error = new Error(
        `*.aot.ts -> Wasm SIMD 编译失败（退出码=${res.status}）：\n${res.stdout || ""}\n${res.stderr || ""}`,
      );
      if (/aot_unit\.cpp:\d+(?::\d+)?: (?:fatal )?error:/.test(res.stderr || "")) error.code = "AOT_BUILD_FAILED";
      throw error;
    }

    const wasmBuffer = fs.readFileSync(outWasmPath);
    assertMiniGameWasmValtypesCompatible(wasmBuffer);

    // Build hybrid JS stubs: immediate JS fallback before async WXWebAssembly/TTWebAssembly resolves,
    // then zero-overhead Wasm SIMD execution via globalThis.__jsb_a / __jsb_wasm_aot!
    const minigameHybridJsByRelJs = {};
    for (const fileInfo of aotFiles) {
      const relJs = String(fileInfo.relPath).replace(/\\/g, "/").replace(/\.ts$/, ".js");
      const relDir = path.posix.dirname(relJs);
      const rawRelRuntime = path.posix.relative(relDir === "." ? "" : relDir, "godottsx/worker-runtime.js");
      const runtimeRequireSpec = rawRelRuntime.startsWith(".") ? rawRelRuntime : `./${rawRelRuntime}`;
      const scalarizedTs = scalarizeTsVectorSource({
        ts,
        sourceText: fileInfo.sourceText,
        fileName: fileInfo.relPath,
        isJavaScript: false,
      }).code;
      const transpiledJs = ts.transpileModule(scalarizedTs, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
        },
        fileName: fileInfo.relPath,
      }).outputText;

      const entriesForFile = generated.exportedManifestEntries.filter((e) => e.relPath === fileInfo.relPath);
      const wrapLines = [
        transpiledJs,
        "",
        "// Auto-wired GodotTSX Wasm SIMD AOT hybrid accelerator (Web / WeChat / Douyin Minigame)",
        "(function() {",
        '  if (!globalThis.__jsb_wasm_aot_booting && (typeof WXWebAssembly === "object" || typeof TTWebAssembly === "object")) {',
        "    globalThis.__jsb_wasm_aot_booting = true;",
        "    try {",
        `      const rt = require(${JSON.stringify(runtimeRequireSpec)});`,
        `      if (rt && typeof rt.loadWasmAotModule === "function") { rt.loadWasmAotModule(${JSON.stringify(wasmBootstrapPath)}).catch(function(){}); }`,
        "    } catch (_e) {}",
        "  }",
      ];
      for (const ent of entriesForFile) {
        wrapLines.push(
          `  if (typeof exports.${ent.exportName} === "function") {`,
          `    const _fb = exports.${ent.exportName};`,
          `    const _wf = function(..._args) { return typeof globalThis.__jsb_a === "function" ? globalThis.__jsb_a(${ent.slotId}, ..._args) : _fb(..._args); };`,
          `    _wf._s = ${ent.slotId};`,
          `    exports.${ent.exportName} = _wf;`,
          `  }`,
        );
      }
      wrapLines.push("})();", "");
      minigameHybridJsByRelJs[relJs] = wrapLines.join("\n");
    }

    return {
      hasAotModules: true,
      wasmBuffer,
      wasmBytes: wasmBuffer.length,
      wasmSha256: crypto.createHash("sha256").update(wasmBuffer).digest("hex"),
      sessionSlotMask: generated.sessionSlotMask,
      constUnmaskKeyBigInt: generated.constUnmaskKeyBigInt,
      exportedFunctionCount: generated.exportedManifestEntries.length,
      exportedManifestEntries: generated.exportedManifestEntries,
      stubSourcesByRelJs: generated.stubSourcesByRelJs,
      minigameHybridJsByRelJs,
    };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function compileProjectAotWebSideCpp({ repoRoot, aotFiles }) {
  if (!Array.isArray(aotFiles) || aotFiles.length === 0) {
    return { hasAotModules: false };
  }
  const ts = loadTypeScriptCompiler(repoRoot);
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

  return {
    hasAotModules: true,
    cppSource: generated.cppSource,
    sessionSlotMask: generated.sessionSlotMask,
    constUnmaskKeyBigInt: generated.constUnmaskKeyBigInt,
    exportedFunctionCount: generated.exportedManifestEntries.length,
    exportedManifestEntries: generated.exportedManifestEntries,
    stubSourcesByRelJs: generated.stubSourcesByRelJs,
  };
}

const {
  collectAotKernelUses,
  fnv1a64BigInt,
  renderAotAuditReportMarkdown,
  analyzeAndCompileProjectMonolithicAot: rawAnalyzeAndCompileProjectMonolithicAot,
} = require("./aot-eligibility-and-gdclass-compiler.cjs");

function analyzeAndCompileProjectMonolithicAot(options = {}) {
  return rawAnalyzeAndCompileProjectMonolithicAot({
    ...options,
    pureAotHelpers: {
      isAotTsFile,
      canAutoCompileNormalTsModuleAsAot,
      canCompilePureModule,
      compileAotTsFilesToCppSource,
    },
  });
}

function selectProjectPureAotFiles(repoRoot, projectDir, allTsFiles, autoAot = true, onFallback) {
  const ts = loadTypeScriptCompiler(repoRoot);
  const kernels = autoAot ? collectAotKernelUses({ ts, repoRoot, projectDir, allTsFiles }) : new Map();
  const selected = [];
  for (const file of allTsFiles) {
    const explicit = isAotTsFile(file.relPath, file.sourceText);
    const onReject = onFallback && (reason => onFallback(file, reason));
    const eligible = explicit ? (!onFallback || canCompilePureModule(ts, file, onReject))
      : autoAot && canAutoCompileNormalTsModuleAsAot(repoRoot, file, { kernels: kernels.get(file.relPath), onReject });
    if (eligible) {
      selected.push({ ...file, autoDetected: !explicit });
    }
  }
  return selected;
}

module.exports = {
  selectProjectPureAotFiles,
  isAotTsFile,
  canAutoCompileNormalTsModuleAsAot,
  computeAotDllHmacHex,
  compileAotTsFilesToCppSource,
  compileProjectAotNativeDll,
  compileProjectAotAndroidElf,
  compileProjectAotStaticCpp,
  compileProjectAotWebSideCpp,
  compileProjectAotWasm,
  assertMiniGameWasmValtypesCompatible,
  fnv1a64BigInt,
  renderAotAuditReportMarkdown,
  analyzeAndCompileProjectMonolithicAot,
};
