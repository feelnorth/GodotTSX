"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { compileProjectTypedTsBytecode } = require("./compile-typed-ts-bytecode.cjs");
const { buildHotUpdateWasmArtifacts } = require("./build-hotupdate-wasm-vm.cjs");
const { scalarizeTsVectorSource } = require("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const { parseTsAuthoringScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");

const defaultRoot = path.resolve(__dirname, "..", "..");

const JSE_FLAG_QJS_BYTECODE = 1 << 5;
const JSE_FLAG_TYPED_VM = 1 << 6;
const JSE_HKDF_INFO_CONTENT = Buffer.from("jb-c2", "utf8");
const JSE_META_MASK_TAG = Buffer.from("jb-m2", "utf8");

function hkdfSha256(ikm32, salt16, infoBuf) {
  const prk = crypto.createHmac("sha256", salt16).update(ikm32).digest();
  const block1 = crypto
    .createHmac("sha256", prk)
    .update(infoBuf)
    .update(Buffer.from([0x01]))
    .digest();
  prk.fill(0);
  return block1;
}

function encodeLenUtf8(str) {
  const utf8 = Buffer.from(String(str || ""), "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(utf8.length >>> 0, 0);
  return Buffer.concat([len, utf8]);
}

function createWasmStandAloneImports(getMemory, hostBridge = {}) {
  return {
    env: {
      emscripten_notify_memory_growth: () => {},
      jb_host_gd_set_pos3d: (handle, x, y, z) => {
        if (typeof hostBridge.onSetNodePosition3D === "function") {
          hostBridge.onSetNodePosition3D(handle | 0, x, y, z);
        }
      },
    },
    wasi_snapshot_preview1: {
      fd_close: () => 0,
      fd_seek: () => 0,
      fd_write: (_fd, _iov, _iovcnt, pnum) => {
        const mem = getMemory();
        if (mem && pnum) new DataView(mem.buffer).setUint32(pnum, 0, true);
        return 0;
      },
      clock_time_get: (_id, _prec, ptime) => {
        const mem = getMemory();
        if (mem && ptime) {
          const ns = BigInt(Math.round(performance.now() * 1e6));
          new DataView(mem.buffer).setBigUint64(ptime, ns, true);
        }
        return 0;
      },
      environ_sizes_get: (pcount, pbufSize) => {
        const mem = getMemory();
        if (mem) {
          const dv = new DataView(mem.buffer);
          if (pcount) dv.setUint32(pcount, 0, true);
          if (pbufSize) dv.setUint32(pbufSize, 0, true);
        }
        return 0;
      },
      environ_get: () => 0,
    },
  };
}

let cachedCompilerInstance = null;

function getOrLoadQjsCompilerWasm(repoRoot) {
  if (cachedCompilerInstance) return cachedCompilerInstance;
  const compilerWasmPath = path.join(repoRoot, "tools", "godottsx-hotupdate", "bin", "qjs_compiler.wasm");
  if (!fs.existsSync(compilerWasmPath)) {
    buildHotUpdateWasmArtifacts({ root: repoRoot });
  }
  const wasmBytes = fs.readFileSync(compilerWasmPath);
  const mod = new WebAssembly.Module(wasmBytes);
  let instRef = null;
  const inst = new WebAssembly.Instance(
    mod,
    createWasmStandAloneImports(() => (instRef ? instRef.exports.memory : null)),
  );
  instRef = inst;
  if (typeof inst.exports._initialize === "function") {
    inst.exports._initialize();
  }
  const rc = inst.exports.jb_hu_init(16);
  if (rc !== 0) {
    throw new Error(`初始化 QuickJS 字节码编译器失败: rc=${rc}`);
  }
  cachedCompilerInstance = inst;
  return inst;
}

function readCStringFromWasm(memory, ptr) {
  if (!ptr) return "";
  const u8 = new Uint8Array(memory.buffer);
  let end = ptr;
  while (end < u8.length && u8[end] !== 0) end++;
  return Buffer.from(u8.subarray(ptr, end)).toString("utf8");
}

function compileCommonJsSourceToQjsBytecode(repoRoot, jsSource, moduleId) {
  const inst = getOrLoadQjsCompilerWasm(repoRoot);
  const ex = inst.exports;
  const srcBuf = Buffer.from(jsSource, "utf8");
  const nameBuf = Buffer.from(`${moduleId}\0`, "utf8");

  const srcPtr = ex.jb_hu_alloc(srcBuf.length + 1);
  const namePtr = ex.jb_hu_alloc(nameBuf.length);
  const outLenPtr = ex.jb_hu_alloc(4);
  if (!srcPtr || !namePtr || !outLenPtr) {
    throw new Error("WASM 编译器内存分配失败");
  }
  try {
    let heap = new Uint8Array(ex.memory.buffer);
    heap.set(srcBuf, srcPtr);
    heap[srcPtr + srcBuf.length] = 0;
    heap.set(nameBuf, namePtr);
    new DataView(ex.memory.buffer).setUint32(outLenPtr, 0, true);

    const bcPtr = ex.jb_qjs_compile_commonjs_bytecode(srcPtr, srcBuf.length, namePtr, outLenPtr);
    if (!bcPtr) {
      const errMsg = readCStringFromWasm(ex.memory, ex.jb_hu_get_last_error());
      throw new Error(`QuickJS 字节码编译失败 (${moduleId}): ${errMsg}`);
    }
    try {
      const bcLen = new DataView(ex.memory.buffer).getUint32(outLenPtr, true);
      heap = new Uint8Array(ex.memory.buffer);
      return Buffer.from(heap.subarray(bcPtr, bcPtr + bcLen));
    } finally {
      ex.jb_hu_free(bcPtr);
    }
  } finally {
    ex.jb_hu_free(srcPtr);
    ex.jb_hu_free(namePtr);
    ex.jb_hu_free(outLenPtr);
  }
}

// Built-in lightweight `godottsx` & `godottsx/godot` runtime shim for inside the Dual-Tier Hot-Update VM
function createEmbeddedGodotTSXSdkShimSource() {
  return `"use strict";
if (!globalThis.__jb_gdclasses) globalThis.__jb_gdclasses = Object.create(null);

class Vector2 {
  constructor(x = 0, y = 0) { this.x = +x; this.y = +y; }
  add(o) { return new Vector2(this.x + o.x, this.y + o.y); }
  sub(o) { return new Vector2(this.x - o.x, this.y - o.y); }
  mul(s) { return typeof s === "number" ? new Vector2(this.x * s, this.y * s) : new Vector2(this.x * s.x, this.y * s.y); }
  dot(o) { return this.x * o.x + this.y * o.y; }
  lengthSquared() { return this.x * this.x + this.y * this.y; }
  length() { return Math.sqrt(this.lengthSquared()); }
  normalized() { const l = this.length(); return l > 1e-12 ? new Vector2(this.x / l, this.y / l) : new Vector2(0, 0); }
}
Vector2.ZERO = Object.freeze(new Vector2(0, 0));
Vector2.ONE = Object.freeze(new Vector2(1, 1));

class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = +x; this.y = +y; this.z = +z; }
  add(o) { return new Vector3(this.x + o.x, this.y + o.y, this.z + o.z); }
  sub(o) { return new Vector3(this.x - o.x, this.y - o.y, this.z - o.z); }
  mul(s) { return typeof s === "number" ? new Vector3(this.x * s, this.y * s, this.z * s) : new Vector3(this.x * s.x, this.y * s.y, this.z * s.z); }
  dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z; }
  lengthSquared() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSquared()); }
  distanceSquaredTo(o) { const dx = this.x - o.x, dy = this.y - o.y, dz = this.z - o.z; return dx * dx + dy * dy + dz * dz; }
  normalized() { const l = this.length(); return l > 1e-12 ? new Vector3(this.x / l, this.y / l, this.z / l) : new Vector3(0, 0, 0); }
}
Vector3.ZERO = Object.freeze(new Vector3(0, 0, 0));
Vector3.ONE = Object.freeze(new Vector3(1, 1, 1));
Vector3.UP = Object.freeze(new Vector3(0, 1, 0));

class Color {
  constructor(r = 1, g = 1, b = 1, a = 1) { this.r = +r; this.g = +g; this.b = +b; this.a = +a; }
}

class GodotBehaviour {
  constructor() {
    this.__nodeHandle = 0;
    this.__signals = Object.create(null);
  }
  setNodePosition3D(x, y, z) {
    if (typeof globalThis.__jb_gd_set_pos3d === "function") {
      globalThis.__jb_gd_set_pos3d(this.__nodeHandle | 0, +x, +y, +z);
    }
  }
  getNodePosition3D() {
    if (typeof globalThis.__jb_gd_get_pos3d === "function") {
      const p = globalThis.__jb_gd_get_pos3d(this.__nodeHandle | 0);
      return new Vector3(p.x, p.y, p.z);
    }
    return new Vector3(0, 0, 0);
  }
  connectSignal(name, fn) {
    if (!this.__signals[name]) this.__signals[name] = [];
    this.__signals[name].push(fn);
  }
  emitSignal(name, ...args) {
    const list = this.__signals[name];
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) list[i](...args);
    }
  }
}

function gdclass(opts) {
  return function(target) {
    const cname = (opts && opts.name) || target.name;
    target.__gdclassMeta = opts || { name: cname };
    globalThis.__jb_gdclasses[cname] = target;
    return target;
  };
}
function gdexport(_spec) { return function() {}; }
function gdsignal(_name, _args) { return function() {}; }
function gdtool() { return function(t) { return t; }; }
function fast(targetOrFn, propKey, desc) {
  if (typeof targetOrFn === "function" && propKey === undefined) return targetOrFn;
  if (targetOrFn && typeof targetOrFn === "object" && (typeof propKey === "string" || typeof propKey === "symbol")) return desc;
  return function(_t, _k, d) { return d; };
}
function assertFast(cond, code) {
  if (!cond) throw new Error("JB_ASSERT_FAST_FAILED:" + (code === undefined ? 1 : code));
}
function defineStruct(schema) {
  const meta = { f64:[8,8], f32:[4,4], i32:[4,4], u32:[4,4], i16:[2,2], u16:[2,2], i8:[1,1], u8:[1,1] };
  let off = 0, maxA = 1;
  const fields = [];
  for (const k of Object.keys(schema)) {
    const [sz, al] = meta[schema[k]];
    off = (off + al - 1) & ~(al - 1);
    if (al > maxA) maxA = al;
    fields.push({ name: k, type: schema[k], byteOffset: off, byteSize: sz });
    off += sz;
  }
  const stride = (off + maxA - 1) & ~(maxA - 1);
  function over(buf, count, bOff = 0) {
    const ab = ArrayBuffer.isView(buf) ? buf.buffer : buf;
    const base = (ArrayBuffer.isView(buf) ? buf.byteOffset : 0) + bOff;
    const n = count !== undefined ? (count | 0) : Math.floor((ab.byteLength - base) / stride);
    const totalBytes = n * stride;
    const bytes = new Uint8Array(ab, base, totalBytes);
    const dv = new DataView(ab, base, totalBytes);
    const jbv = Object.freeze({
      f64: (base & 7) === 0 && (totalBytes & 7) === 0 ? new Float64Array(ab, base, totalBytes >>> 3) : null,
      f32: (base & 3) === 0 && (totalBytes & 3) === 0 ? new Float32Array(ab, base, totalBytes >>> 2) : null,
      i32: (base & 3) === 0 && (totalBytes & 3) === 0 ? new Int32Array(ab, base, totalBytes >>> 2) : null,
      u32: (base & 3) === 0 && (totalBytes & 3) === 0 ? new Uint32Array(ab, base, totalBytes >>> 2) : null,
      i16: (base & 1) === 0 && (totalBytes & 1) === 0 ? new Int16Array(ab, base, totalBytes >>> 1) : null,
      u16: (base & 1) === 0 && (totalBytes & 1) === 0 ? new Uint16Array(ab, base, totalBytes >>> 1) : null,
      i8: new Int8Array(ab, base, totalBytes),
      u8: bytes,
      dv,
      len: n,
      stride,
    });
    const proto = {
      get index() { return (this._bOff / stride) | 0; },
      bind(i) {
        const idx = i | 0;
        if (idx < 0 || idx >= n) throw new RangeError("StructCursor index out of bounds: " + idx);
        this._bOff = idx * stride;
        return this;
      },
    };
    for (const f of fields) {
      Object.defineProperty(proto, f.name, {
        get() {
          const o = this._bOff + f.byteOffset;
          if (f.type === "f32") return dv.getFloat32(o, true);
          if (f.type === "f64") return dv.getFloat64(o, true);
          if (f.type === "i32") return dv.getInt32(o, true);
          if (f.type === "u32") return dv.getUint32(o, true);
          if (f.type === "i16") return dv.getInt16(o, true);
          if (f.type === "u16") return dv.getUint16(o, true);
          if (f.type === "i8") return dv.getInt8(o);
          return bytes[o];
        },
        set(v) {
          const o = this._bOff + f.byteOffset;
          if (f.type === "f32") dv.setFloat32(o, v, true);
          else if (f.type === "f64") dv.setFloat64(o, v, true);
          else if (f.type === "i32") dv.setInt32(o, v, true);
          else if (f.type === "u32") dv.setUint32(o, v, true);
          else if (f.type === "i16") dv.setInt16(o, v, true);
          else if (f.type === "u16") dv.setUint16(o, v, true);
          else if (f.type === "i8") dv.setInt8(o, v);
          else bytes[o] = v & 0xff;
        },
      });
    }
    const viewObj = {
      length: n,
      byteStride: stride,
      bytes,
      buffer: ab,
      cursor(i = 0) {
        const c = Object.create(proto);
        return c.bind(i);
      },
      getField(i, name) { const c = Object.create(proto); c.bind(i); return c[name]; },
      setField(i, name, v) { const c = Object.create(proto); c.bind(i); c[name] = v; },
    };
    Object.defineProperty(viewObj, "_jbv", { value: jbv, enumerable: false, writable: false, configurable: false });
    return viewObj;
  }
  return {
    byteStride: stride,
    allocate(n) { return over(new ArrayBuffer((n | 0) * stride), n | 0, 0); },
    over,
  };
}

exports.Vector2 = Vector2;
exports.Vector3 = Vector3;
exports.Color = Color;
exports.GodotBehaviour = GodotBehaviour;
exports.gdclass = gdclass;
exports.gdexport = gdexport;
exports.gdsignal = gdsignal;
exports.gdtool = gdtool;
exports.fast = fast;
exports.hotpath = fast;
exports.assertFast = assertFast;
exports.defineStruct = defineStruct;
`;
}

function scanProjectTsAndJsModules(projectDir) {
  const tsFiles = [];
  const ignored = new Set([".godot", ".git", ".vscode", ".godottsx", "node_modules", "build", "bundle", "libs", "addons", "dist"]);

  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignored.has(ent.name) || ent.name.startsWith(".")) continue;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(abs);
      } else if (ent.isFile() && ent.name.endsWith(".ts") && !ent.name.endsWith(".d.ts")) {
        const relPath = path.relative(projectDir, abs).replace(/\\/g, "/");
        tsFiles.push({
          absPath: abs,
          relPath,
          resPath: `res://${relPath}`,
          sourceText: fs.readFileSync(abs, "utf8"),
        });
      }
    }
  }
  walk(projectDir);
  tsFiles.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return tsFiles;
}

// Automatically discover and bundle pure-JS/CJS `node_modules` dependencies imported by project scripts!
function collectImportedNpmModules(projectDir, compiledJsSources) {
  const npmModules = new Map(); // moduleId -> jsSource
  const queue = [...compiledJsSources.values()];
  const requireRegex = /\brequire\s*\(\s*["']([^"'.][^"']*)["']\s*\)/g;

  const visitedSpecs = new Set(["godottsx", "godottsx/godot"]);

  function resolveNpmEntry(spec) {
    const nmRoot = path.join(projectDir, "node_modules");
    if (!fs.existsSync(nmRoot)) return null;
    const directCandidates = [
      path.join(nmRoot, spec),
      path.join(nmRoot, `${spec}.js`),
      path.join(nmRoot, `${spec}.cjs`),
      path.join(nmRoot, spec, "index.js"),
    ];
    const pkgJsonPath = path.join(nmRoot, spec, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
        const mainRel = typeof pkg.main === "string" ? pkg.main : "index.js";
        directCandidates.unshift(path.join(nmRoot, spec, mainRel), path.join(nmRoot, spec, `${mainRel}.js`));
      } catch {
        // ignore
      }
    }
    for (const cand of directCandidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return cand;
      }
    }
    return null;
  }

  function scanCodeForRequires(codeText, currentAbsDir) {
    requireRegex.lastIndex = 0;
    let m;
    while ((m = requireRegex.exec(codeText)) !== null) {
      const spec = m[1];
      if (visitedSpecs.has(spec) || spec.startsWith("node:")) continue;
      visitedSpecs.add(spec);
      const resolved = resolveNpmEntry(spec);
      if (resolved) {
        addNpmFile(resolved);
      }
    }
    // Also follow relative requires inside node_modules packages
    if (currentAbsDir) {
      const relRegex = /\brequire\s*\(\s*["'](\.[^"']+)["']\s*\)/g;
      let rm;
      while ((rm = relRegex.exec(codeText)) !== null) {
        const rspec = rm[1];
        const cands = [
          path.resolve(currentAbsDir, rspec),
          path.resolve(currentAbsDir, `${rspec}.js`),
          path.resolve(currentAbsDir, rspec, "index.js"),
        ];
        for (const c of cands) {
          if (fs.existsSync(c) && fs.statSync(c).isFile()) {
            addNpmFile(c);
            break;
          }
        }
      }
    }
  }

  function addNpmFile(absFile) {
    const relFromProj = path.relative(projectDir, absFile).replace(/\\/g, "/");
    if (npmModules.has(relFromProj)) return;
    const src = fs.readFileSync(absFile, "utf8");
    npmModules.set(relFromProj, src);
    scanCodeForRequires(src, path.dirname(absFile));
  }

  for (const src of queue) {
    scanCodeForRequires(src, null);
  }
  return npmModules;
}

function encodeDualTierHotUpdateJse({
  masterKey32,
  manifestObj,
  scriptMetaTable,
  qjsBytecodeModules,
  tvmBinary,
  versionTag = 1,
}) {
  if (!Buffer.isBuffer(masterKey32) || masterKey32.length !== 32) {
    throw new Error("masterKey32 必须为 32 字节密钥 Buffer");
  }
  const bundleSalt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const contentKey = hkdfSha256(masterKey32, bundleSalt, JSE_HKDF_INFO_CONTENT);
  const expectedInnerTag = crypto.createHash("sha256").update(contentKey).digest();

  const chunks = [
    expectedInnerTag.subarray(0, 4),
    encodeLenUtf8(JSON.stringify(manifestObj)),
    encodeLenUtf8(JSON.stringify(scriptMetaTable || {})),
  ];

  const modCountBuf = Buffer.alloc(4);
  modCountBuf.writeUInt32LE(qjsBytecodeModules.length >>> 0, 0);
  chunks.push(modCountBuf);

  for (const mod of qjsBytecodeModules) {
    const meta = Buffer.alloc(8);
    meta.writeUInt32LE(Math.max(1, mod.utf16Length >>> 0), 0);
    meta.writeUInt32LE(mod.bytecode.length >>> 0, 4);
    chunks.push(encodeLenUtf8(mod.moduleId), meta, mod.bytecode);
  }

  const hasTvm = Buffer.isBuffer(tvmBinary) && tvmBinary.length > 0;
  if (hasTvm) {
    const tvmLen = Buffer.alloc(4);
    tvmLen.writeUInt32LE(tvmBinary.length >>> 0, 0);
    chunks.push(tvmLen, tvmBinary);
  }

  const innerPlain = Buffer.concat(chunks);
  let flags = JSE_FLAG_QJS_BYTECODE;
  if (hasTvm) flags |= JSE_FLAG_TYPED_VM;

  const plainMeta = Buffer.alloc(16);
  plainMeta.writeUInt32LE(2, 0);
  plainMeta.writeUInt32LE(flags >>> 0, 4);
  plainMeta.writeUInt32LE(versionTag >>> 0, 8);
  plainMeta.writeUInt32LE(innerPlain.length >>> 0, 12);

  const metaMask = crypto
    .createHash("sha256")
    .update(masterKey32)
    .update(bundleSalt)
    .update(JSE_META_MASK_TAG)
    .digest();

  const header = Buffer.alloc(52);
  bundleSalt.copy(header, 0);
  nonce.copy(header, 16);
  for (let i = 0; i < 16; i++) {
    header[28 + i] = (plainMeta[i] ^ metaMask[i]) & 0xff;
  }
  const headerMac8 = crypto
    .createHmac("sha256", masterKey32)
    .update(header.subarray(0, 44))
    .digest()
    .subarray(0, 8);
  headerMac8.copy(header, 44);

  const cipher = crypto.createCipheriv("chacha20-poly1305", contentKey, nonce, { authTagLength: 16 });
  cipher.setAAD(header, { plaintextLength: innerPlain.length });
  const ciphertext = Buffer.concat([cipher.update(innerPlain), cipher.final()]);
  const authTag = cipher.getAuthTag();

  contentKey.fill(0);
  innerPlain.fill(0);
  plainMeta.fill(0);
  metaMask.fill(0);

  return Buffer.concat([header, ciphertext, authTag]);
}

/**
 * Compiles an entire TypeScript game project (+ any imported `npm` modules) into an encrypted,
 * zero-source Dual-Tier `.jse` hot-update bundle for WeChat / Douyin / Web WASM!
 */
function compileProjectMinigameHotUpdateJse({
  repoRoot = defaultRoot,
  projectDir,
  masterKey32,
  version = "1.0.0",
  enforceFastContract = true,
  splitVendor = true,
}) {
  const ts = require(path.join(repoRoot, "node_modules", "typescript"));
  const tsFiles = scanProjectTsAndJsModules(projectDir);
  if (tsFiles.length === 0) {
    throw new Error(`项目目录未发现任何 .ts 业务脚本：${projectDir}`);
  }

  // 1. Automatically compile hot functions & `@gdclass` methods into Tier-2 Typed-TS SIMD Register Bytecode!
  const tvmResult = compileProjectTypedTsBytecode({ repoRoot, tsFiles, enforceFastContract });

  // 2. Transpile TS modules (with Vector2/Vector3 SROA) + attach automatic Tier-2 trampolines
  const jsSourcesById = new Map();
  const shimSource = createEmbeddedGodotTSXSdkShimSource();
  jsSourcesById.set("node_modules/godottsx/index.js", shimSource);
  jsSourcesById.set("node_modules/godottsx/godot.js", shimSource);

  const scriptMetaTable = {};
  const behaviourEntries = [];

  for (const fileItem of tsFiles) {
    try {
      const meta = parseTsAuthoringScriptMetadata(fileItem.sourceText);
      if (meta && meta.className) {
        scriptMetaTable[fileItem.resPath] = meta;
        behaviourEntries.push({ className: meta.className, relJs: fileItem.relPath.replace(/\.ts$/, ".js") });
      }
    } catch {
      // utility / helper TS module
    }

    const scalarized = scalarizeTsVectorSource({
      ts,
      repoRoot,
      sourceText: fileItem.sourceText,
      fileName: fileItem.relPath,
      allowFastVecIo: false,
    }).code;

    const transpiled = ts.transpileModule(scalarized, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        useDefineForClassFields: false,
        removeComments: true,
        sourceMap: false,
      },
      fileName: fileItem.relPath,
    }).outputText;

    const relJs = fileItem.relPath.replace(/\.ts$/, ".js");
    const aug = tvmResult.moduleAugmentations.get(relJs);
    jsSourcesById.set(relJs, aug ? `${transpiled}\n${aug}\n` : transpiled);
  }

  // 3. Bundle imported `npm` ecosystem packages from `node_modules/`
  const npmModules = collectImportedNpmModules(projectDir, jsSourcesById);
  for (const [npmRel, npmSrc] of npmModules) {
    jsSourcesById.set(npmRel, npmSrc);
  }

  // 4. Generate entry.js that eagerly registers all `@gdclass` behaviours
  const entryLines = ['"use strict";'];
  for (const [modId] of jsSourcesById) {
    if (modId.startsWith("node_modules/")) continue;
    entryLines.push(`require("./${modId}");`);
  }
  jsSourcesById.set("entry.js", entryLines.join("\n"));

  // 5. Precompile EVERY module into stripped zero-source `wasm32` QuickJS binary bytecode!
  const qjsBytecodeModules = [];
  // Put entry.js first so default entry is index 0
  const orderedIds = ["entry.js", ...[...jsSourcesById.keys()].filter((k) => k !== "entry.js")];
  for (const modId of orderedIds) {
    const jsCode = jsSourcesById.get(modId);
    const bc = compileCommonJsSourceToQjsBytecode(repoRoot, jsCode, modId);
    qjsBytecodeModules.push({
      moduleId: modId,
      utf16Length: jsCode.length,
      bytecode: bc,
    });
  }

  const manifestObj = {
    name: path.basename(projectDir),
    version,
    entry: "entry.js",
    runtimeContract: "godottsx-hotupdate-dual-vm-v1",
    moduleCount: qjsBytecodeModules.length,
    typedAcceleratedCount: tvmResult.stats.acceleratedDetails.length,
    behaviours: behaviourEntries,
  };

  const jseBuffer = encodeDualTierHotUpdateJse({
    masterKey32,
    manifestObj,
    scriptMetaTable,
    qjsBytecodeModules,
    tvmBinary: tvmResult.binaryPayload,
  });

  const sha256Hex = crypto.createHash("sha256").update(jseBuffer).digest("hex");

  // Optional Vendor (`node_modules/*`) + Logic (`entry.js` + project TS + TVM SIMD) split `.jse` chunks
  // so routine hot-updates only download the tiny `logic.jse` when npm dependencies are unchanged!
  let vendorSplit = null;
  if (splitVendor) {
    const vendorQjsModules = qjsBytecodeModules
      .filter((m) => m.moduleId.startsWith("node_modules/"))
      .sort((a, b) => a.moduleId.localeCompare(b.moduleId));
    const logicQjsModules = qjsBytecodeModules.filter((m) => !m.moduleId.startsWith("node_modules/"));

    // Deterministic content hash over compiled vendor bytecode so `vendorSha256` stays identical across versions
    // whenever `node_modules` did not change!
    const vendorContentHasher = crypto.createHash("sha256");
    for (const vm of vendorQjsModules) {
      vendorContentHasher.update(vm.moduleId);
      vendorContentHasher.update(vm.bytecode);
    }
    const vendorContentId = vendorContentHasher.digest("hex");

    const vendorJseBuffer = encodeDualTierHotUpdateJse({
      masterKey32,
      manifestObj: {
        name: `${path.basename(projectDir)}-vendor`,
        kind: "vendor",
        vendorContentId,
        moduleCount: vendorQjsModules.length,
      },
      scriptMetaTable: {},
      qjsBytecodeModules: vendorQjsModules,
      tvmBinary: Buffer.alloc(0),
    });

    const logicJseBuffer = encodeDualTierHotUpdateJse({
      masterKey32,
      manifestObj: {
        ...manifestObj,
        kind: "logic",
        moduleCount: logicQjsModules.length,
        requiresVendorContentId: vendorContentId,
      },
      scriptMetaTable,
      qjsBytecodeModules: logicQjsModules,
      tvmBinary: tvmResult.binaryPayload,
    });

    vendorSplit = {
      vendorContentId,
      vendorJseBuffer,
      vendorBytes: vendorJseBuffer.length,
      vendorFileSha256: crypto.createHash("sha256").update(vendorJseBuffer).digest("hex"),
      logicJseBuffer,
      logicBytes: logicJseBuffer.length,
      logicSha256: crypto.createHash("sha256").update(logicJseBuffer).digest("hex"),
    };
  }

  // Offline developer-only `.jse.sym.json` symbol table (NEVER included inside `.jse`!)
  const symbolMap = {
    schemaVersion: 1,
    projectName: path.basename(projectDir),
    version,
    jseSha256: sha256Hex,
    createdAt: new Date().toISOString(),
    atoms: tvmResult.atomList,
    functions: tvmResult.symbolMapFunctions,
    modules: orderedIds.map((id, idx) => ({ index: idx, moduleId: id })),
  };

  return {
    jseBuffer,
    sha256Hex,
    tvmBinary: tvmResult.binaryPayload,
    manifest: manifestObj,
    scriptMetaTable,
    tvmStats: tvmResult.stats,
    hotspotDiagnostics: tvmResult.hotspotDiagnostics,
    vendorSplit,
    symbolMap,
    npmBundledModules: [...npmModules.keys()],
  };
}

module.exports = {
  createWasmStandAloneImports,
  compileProjectMinigameHotUpdateJse,
};
