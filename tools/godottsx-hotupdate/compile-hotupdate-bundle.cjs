"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { compileProjectTypedTsBytecode } = require("./compile-typed-ts-bytecode.cjs");
const { scalarizeTsVectorSource } = require("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const { parseTsAuthoringScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");
const { installGodotTSXGodotSdkModules } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");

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

const cachedCompilerInstances = new Map();

function canBuildHotUpdateWasmFromSource(repoRoot) {
  const sourceBuilderPath = path.join(__dirname, "build-hotupdate-wasm-vm.cjs");
  const nativeVmSrcDir = path.join(repoRoot, "native", "godottsx_hotupdate_vm");
  return fs.existsSync(sourceBuilderPath) && fs.existsSync(nativeVmSrcDir);
}

function getOrLoadQjsCompilerWasm(repoRoot) {
  const resolvedRoot = path.resolve(repoRoot || defaultRoot);
  const compilerWasmPath = path.join(resolvedRoot, "tools", "godottsx-hotupdate", "bin", "qjs_compiler.wasm");
  if (!fs.existsSync(compilerWasmPath)) {
    cachedCompilerInstances.delete(compilerWasmPath);
    if (canBuildHotUpdateWasmFromSource(resolvedRoot)) {
      const { buildHotUpdateWasmArtifacts } = require("./build-hotupdate-wasm-vm.cjs");
      buildHotUpdateWasmArtifacts({ root: resolvedRoot });
    }
    if (!fs.existsSync(compilerWasmPath)) {
      throw new Error(
        `当前工具链缺少预编译热更新字节码编译器（tools/godottsx-hotupdate/bin/qjs_compiler.wasm）：${compilerWasmPath}。` +
          "独立工具链不执行源码编译回退，请重新安装或恢复完整 godottsx-toolchain 归档。",
      );
    }
  }
  const stat = fs.statSync(compilerWasmPath);
  if (!stat.isFile() || stat.size <= 0) {
    cachedCompilerInstances.delete(compilerWasmPath);
    throw new Error(
      `预编译热更新字节码编译器文件无效或为空（tools/godottsx-hotupdate/bin/qjs_compiler.wasm）：${compilerWasmPath}。`,
    );
  }
  if (cachedCompilerInstances.has(compilerWasmPath)) {
    return cachedCompilerInstances.get(compilerWasmPath);
  }
  const wasmBytes = fs.readFileSync(compilerWasmPath);
  let mod;
  try {
    mod = new WebAssembly.Module(wasmBytes);
  } catch (error) {
    throw new Error(
      `预编译热更新字节码编译器（tools/godottsx-hotupdate/bin/qjs_compiler.wasm）无法作为 WebAssembly.Module 加载：${error.message}`,
    );
  }
  const exportMap = new Map(WebAssembly.Module.exports(mod).map((e) => [e.name, e.kind]));
  if (
    exportMap.get("memory") !== "memory" ||
    exportMap.get("jb_qjs_compile_commonjs_bytecode") !== "function" ||
    exportMap.get("jb_hu_init") !== "function" ||
    exportMap.get("jb_hu_alloc") !== "function" ||
    exportMap.get("jb_hu_free") !== "function"
  ) {
    throw new Error(
      `预编译热更新字节码编译器（tools/godottsx-hotupdate/bin/qjs_compiler.wasm）缺少必需编译器导出接口。`,
    );
  }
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
  cachedCompilerInstances.set(compilerWasmPath, inst);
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

// Core Godot classes always included with full members inside hot-update `vendor.jse`
// so hot-updated logic can freely call common gameplay/UI/Tween/Resource/Signal APIs
// without breaking `vendorContentId` stability.
const CORE_HOTUPDATE_SDK_CLASSES = Object.freeze([
  "Object",
  "RefCounted",
  "Resource",
  "ResourceLoader",
  "PackedScene",
  "Node",
  "Node3D",
  "CanvasItem",
  "Node2D",
  "Control",
  "ColorRect",
  "Label",
  "Button",
  "Timer",
  "Area3D",
  "Area2D",
  "CharacterBody3D",
  "CharacterBody2D",
  "RigidBody3D",
  "MeshInstance3D",
  "Camera3D",
  "Camera2D",
  "Sprite2D",
  "Tween",
  "Tweener",
  "PropertyTweener",
  "CallbackTweener",
  "MethodTweener",
  "IntervalTweener",
  "SubtweenTweener",
  "SceneTree",
  "Viewport",
  "Input",
  "InputEvent",
  "InputEventKey",
  "Engine",
  "Time",
  "OS",
  "AudioStreamPlayer",
  "AnimationPlayer",
]);

function createColocatedQuickJsSdkBootstrapFooter() {
  return `
// Colocated QuickJS SDK runtime auto-bootstrap (no-op in headless standalone VM without __godottsxTypedGodot)
;(function bootstrapColocatedQuickJsSdk(sdk) {
  const ns = globalThis.__godottsxTypedGodot;
  if (!ns || typeof ns !== "object") return;
  if (typeof sdk.createGlobalTypedBindingBridge !== "function" || typeof sdk.setGodotRuntimeBridge !== "function") {
    return;
  }
  const genTyped = require("./generated/godot.typed.generated.js");
  const classCtorById = new Map();
  const genKeys = globalThis.Object.keys(genTyped);
  for (let i = 0; i < genKeys.length; i += 1) {
    const key = genKeys[i];
    const desc = globalThis.Object.getOwnPropertyDescriptor(genTyped, key);
    if (desc && desc.get) continue;
    const exp = genTyped[key];
    if (typeof exp === "function" && typeof exp.typedClassId === "number" && exp.typedClassId > 0) {
      classCtorById.set(exp.typedClassId >>> 0, exp);
    }
  }
  let lazyIndexed = false;
  function indexLazyClassesOnce() {
    if (lazyIndexed) return;
    lazyIndexed = true;
    for (let i = 0; i < genKeys.length; i += 1) {
      const exp = genTyped[genKeys[i]];
      if (typeof exp === "function" && typeof exp.typedClassId === "number" && exp.typedClassId > 0) {
        const id = exp.typedClassId >>> 0;
        if (!classCtorById.has(id)) classCtorById.set(id, exp);
      }
    }
  }
  function resolveTypedClassCtor(classId, fallbackCtor) {
    const id = Number(classId) >>> 0;
    if (id === 0) return fallbackCtor || null;
    let ctor = classCtorById.get(id);
    if (!ctor && !lazyIndexed) {
      indexLazyClassesOnce();
      ctor = classCtorById.get(id);
    }
    if (ctor) {
      if (!fallbackCtor || ctor === fallbackCtor || ctor.prototype instanceof fallbackCtor) {
        return ctor;
      }
      return fallbackCtor;
    }
    if (typeof ns.getParentClassId === "function") {
      let cursor = Number(ns.getParentClassId(id)) >>> 0;
      for (let depth = 0; depth < 24 && cursor > 0; depth += 1) {
        const cand = classCtorById.get(cursor);
        if (cand) {
          classCtorById.set(id, cand);
          if (!fallbackCtor || cand === fallbackCtor || cand.prototype instanceof fallbackCtor) {
            return cand;
          }
          return fallbackCtor;
        }
        cursor = Number(ns.getParentClassId(cursor)) >>> 0;
      }
    }
    return fallbackCtor || null;
  }
  if (typeof ns.installDirectClassPrototypes === "function" && sdk.TypedGodotObject && sdk.TypedGodotObject.prototype) {
    ns.installDirectClassPrototypes(resolveTypedClassCtor, sdk.TypedGodotObject.prototype);
  }
  let bridge = sdk.activeGodotRuntimeBridge;
  if (!bridge || (ns.directNativeObjectInstances === true && bridge.directNativeObjectInstances !== true)) {
    bridge = sdk.createGlobalTypedBindingBridge();
    sdk.setGodotRuntimeBridge(bridge);
  }
  const typedApi = new sdk.GodotTypedApi(bridge);
  function wrapNativeObject(rawObj, classId) {
    if (!rawObj || typeof rawObj !== "object") return rawObj;
    const cid = (Number(classId) >>> 0) || (Number(rawObj.classId) >>> 0);
    const ctor = resolveTypedClassCtor(cid, sdk.Object || null);
    if (!ctor) return rawObj;
    return typedApi.wrapObject(ctor, rawObj);
  }
  globalThis.__godottsxResolveTypedClassCtor = resolveTypedClassCtor;
  globalThis.__godottsxWrapNativeObject = wrapNativeObject;
  globalThis.__godottsxGetSdkSignalCallback = sdk.getTypedSignalCallback;
  globalThis.__godottsxDispatchSdkSignal0 = sdk.dispatchTypedSignalCallbackDirect0;
  globalThis.__godottsxDispatchSdkSignal1 = sdk.dispatchTypedSignalCallbackDirect1;
  globalThis.__godottsxDispatchSdkSignalN = sdk.dispatchTypedSignalCallbackDirect;
  globalThis.__godottsxCreateColocatedBehaviourContext = function() {
    return sdk.createDefaultGodotBehaviourContext({ typedBridge: bridge });
  };
  if (typeof ns.registerMathPrototypes === "function") {
    ns.registerMathPrototypes(
      sdk.Vector2 ? sdk.Vector2.prototype : undefined,
      sdk.Vector3 ? sdk.Vector3.prototype : undefined,
      sdk.Color ? sdk.Color.prototype : undefined,
      wrapNativeObject
    );
  }
})(exports);
`;
}

function buildRealGodotTSXSdkModulesForHotUpdate(repoRoot, projectDir) {
  const sdkModules = new Map();
  const tmpSdkDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-hu-sdk-"));
  try {
    const resources = [];
    installGodotTSXGodotSdkModules(repoRoot, tmpSdkDir, resources, {
      bindingProfile: "compact",
      slimMiniGameGeneratedSdk: true,
      projectDir,
      keepAllMembersOnKeptClasses: true,
      keepAllBuiltinFacades: true,
      extraIdentifiers: CORE_HOTUPDATE_SDK_CLASSES,
    });
    const sdkRoot = path.join(tmpSdkDir, "godottsx");
    function walkSdk(dir) {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walkSdk(abs);
        } else if (ent.isFile() && ent.name.endsWith(".js")) {
          const rel = path.relative(sdkRoot, abs).replace(/\\/g, "/");
          let src = fs.readFileSync(abs, "utf8");
          if (rel === "godot-typed-api.js") {
            // Isolate QuickJS SDK signal callback IDs from host-JS Path B ("jsb_signal_cb_")
            // so colocated QuickJS and host JS can coexist on the same GodotTSXRuntime without ID collision.
            src = src.replace(/jsb_signal_cb_/g, "jsb_qjs_signal_cb_");
            src =
              "\"use strict\";\n" +
              "const __huTypedApiDesc = Object.getOwnPropertyDescriptor(globalThis, \"__godottsxHotUpdateTypedApiExportsV1\");\n" +
              "if (__huTypedApiDesc && __huTypedApiDesc.writable === false && __huTypedApiDesc.configurable === false && __huTypedApiDesc.enumerable === false && typeof __huTypedApiDesc.value === \"object\" && __huTypedApiDesc.value !== null) {\n" +
              "  module.exports = __huTypedApiDesc.value;\n" +
              "} else {\n" +
              src +
              "\n  Object.defineProperty(globalThis, \"__godottsxHotUpdateTypedApiExportsV1\", { value: module.exports, writable: false, configurable: false, enumerable: false });\n" +
              "}\n";
          } else if (rel === "generated/godot.full.generated.js") {
            src =
              "\"use strict\";\n" +
              "const __huFullGenDesc = Object.getOwnPropertyDescriptor(globalThis, \"__godottsxHotUpdateFullGenExportsV1\");\n" +
              "if (__huFullGenDesc && __huFullGenDesc.writable === false && __huFullGenDesc.configurable === false && __huFullGenDesc.enumerable === false && typeof __huFullGenDesc.value === \"object\" && __huFullGenDesc.value !== null) {\n" +
              "  module.exports = __huFullGenDesc.value;\n" +
              "} else {\n" +
              src +
              "\n  Object.defineProperty(globalThis, \"__godottsxHotUpdateFullGenExportsV1\", { value: module.exports, writable: false, configurable: false, enumerable: false });\n" +
              "}\n";
          } else if (rel === "index.js") {
            src += createColocatedQuickJsSdkBootstrapFooter();
          }
          // Canonicalize intra-package relative `require("./...")` / `require("../...")` to `require("godottsx/...")`
          // so split `vendor.jse` resolves identically across both legacy standalone VM binaries and fixed colocated VMs.
          const relDir = path.posix.dirname(rel);
          src = src.replace(/\brequire\s*\(\s*(["'])(\.\.?\/[^"']+)\1\s*\)/g, (_m, quote, relSpec) => {
            const resolved = path.posix.normalize(relDir === "." ? relSpec : `${relDir}/${relSpec}`);
            return `require(${quote}godottsx/${resolved}${quote})`;
          });
          sdkModules.set(`node_modules/godottsx/${rel}`, src);
        }
      }
    }
    walkSdk(sdkRoot);
  } finally {
    fs.rmSync(tmpSdkDir, { recursive: true, force: true });
  }
  return sdkModules;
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

function injectGuardedTvmBindings(ts, jsText, fileName, bindings) {
  if (!bindings || (bindings.functions.length === 0 && bindings.classMethods.length === 0)) {
    return jsText;
  }
  const sf = ts.createSourceFile(fileName, jsText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const insertions = [];
  const endHooks = [];

  // 1. Insert hoisted free-function original captures right after `"use strict";` (before any require or user code)
  let prologuePos = 0;
  if (
    sf.statements.length > 0 &&
    ts.isExpressionStatement(sf.statements[0]) &&
    ts.isStringLiteral(sf.statements[0].expression) &&
    sf.statements[0].expression.text === "use strict"
  ) {
    prologuePos = sf.statements[0].end;
  }

  const topFuncNames = new Set();
  const topClassStmtByName = new Map();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) {
      topFuncNames.add(st.name.text);
    } else if (ts.isClassDeclaration(st) && st.name) {
      topClassStmtByName.set(st.name.text, st);
    } else if (ts.isVariableStatement(st) && st.declarationList.declarations.length === 1) {
      const d = st.declarationList.declarations[0];
      if (ts.isIdentifier(d.name) && d.initializer && ts.isClassExpression(d.initializer)) {
        topClassStmtByName.set(d.name.text, st);
      }
    }
  }

  const prologueDecls = [];
  for (const fnInfo of bindings.functions) {
    if (!topFuncNames.has(fnInfo.fnName)) continue;
    const origVar = `__jb_orig_fn_${fnInfo.slotId}`;
    const wrapVar = `__jb_w_${fnInfo.slotId}`;
    prologueDecls.push(`const ${origVar} = ${fnInfo.fnName};`);
    const expAssign = fnInfo.isExported
      ? ` if (exports.${fnInfo.fnName} === ${origVar}) exports.${fnInfo.fnName} = ${wrapVar};`
      : "";
    endHooks.push(
      `if (typeof globalThis.__jb_tvm_wrap_guarded === "function" && ${fnInfo.fnName} === ${origVar}) {` +
        ` const ${wrapVar} = globalThis.__jb_tvm_wrap_guarded(${fnInfo.slotId}, ${origVar}, ${JSON.stringify(fnInfo.specs)}, ${fnInfo.vec2CheckFlags | 0}, ${JSON.stringify(fnInfo.arrayBounds || [])});` +
        ` if (typeof ${wrapVar} === "function" && ${wrapVar} !== ${origVar}) { ${fnInfo.fnName} = ${wrapVar};${expAssign} }` +
        ` }`,
    );
  }
  if (prologueDecls.length > 0) {
    insertions.push({ pos: prologuePos, text: `\n${prologueDecls.join("\n")}\n` });
  }

  // 2. Group guarded class methods by className, capture original Ctor/prototype/methods immediately after class definition
  const methodsByClass = new Map();
  for (const mInfo of bindings.classMethods) {
    if (!topClassStmtByName.has(mInfo.className)) continue;
    if (!methodsByClass.has(mInfo.className)) {
      methodsByClass.set(mInfo.className, []);
    }
    methodsByClass.get(mInfo.className).push(mInfo);
  }

  let clsSeq = 0;
  for (const [className, mList] of methodsByClass) {
    const cid = clsSeq++;
    const clsStmt = topClassStmtByName.get(className);
    const origCtorVar = `__jb_orig_ctor_${cid}`;
    const origProtoVar = `__jb_orig_proto_${cid}`;
    const methodVarByName = new Map();
    const captureNames = [];
    for (const mInfo of mList) {
      if (!methodVarByName.has(mInfo.methodName)) {
        const mv = `__jb_orig_m_${cid}_${captureNames.length}`;
        methodVarByName.set(mInfo.methodName, mv);
        captureNames.push(mInfo.methodName);
      }
      for (const hname of mInfo.helperNames || []) {
        if (!methodVarByName.has(hname)) {
          const hv = `__jb_orig_m_${cid}_${captureNames.length}`;
          methodVarByName.set(hname, hv);
          captureNames.push(hname);
        }
      }
    }
    const captureParts = [
      `${origCtorVar} = ${className}`,
      `${origProtoVar} = ${className}.prototype`,
      ...captureNames.map((mn) => `${methodVarByName.get(mn)} = ${origProtoVar}[${JSON.stringify(mn)}]`),
    ];
    insertions.push({ pos: clsStmt.end, text: `\nconst ${captureParts.join(", ")};\n` });

    for (const mInfo of mList) {
      const origMethodVar = methodVarByName.get(mInfo.methodName);
      const origHelperVars = (mInfo.helperNames || []).map((hn) => methodVarByName.get(hn));
      const exportCheck = mInfo.isExported ? ` && exports.${className} === ${origCtorVar}` : "";
      endHooks.push(
        `if (typeof globalThis.__jb_tvm_bind_guarded === "function" && ${className} === ${origCtorVar}${exportCheck}) {` +
          ` globalThis.__jb_tvm_bind_guarded(` +
          `${mInfo.slotId}, ${className}, ${JSON.stringify(mInfo.methodName)}, ` +
          `${JSON.stringify(mInfo.specs)}, ${JSON.stringify(mInfo.helperNames || [])}, ` +
          `${mInfo.isUpdate ? "true" : "false"}, ${mInfo.isPhysics ? "true" : "false"}, ` +
          `${origCtorVar}, ${origProtoVar}, ${origMethodVar}, ` +
          `${mInfo.vec2CheckFlags | 0}, ${JSON.stringify(mInfo.arrayBounds || [])}, ` +
          `[${origHelperVars.join(", ")}], ${mInfo.usesSelfOwner ? "true" : "false"}` +
          `); }`,
      );
    }
  }

  insertions.sort((a, b) => b.pos - a.pos);
  let out = jsText;
  for (const ins of insertions) {
    out = out.slice(0, ins.pos) + ins.text + out.slice(ins.pos);
  }
  if (endHooks.length > 0) {
    out += `\n${endHooks.join("\n")}\n`;
  }
  return out;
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
  enableGuardedClassHelperCalls = false,
}) {
  const ts = require(path.join(repoRoot, "node_modules", "typescript"));
  const tsFiles = scanProjectTsAndJsModules(projectDir);
  if (tsFiles.length === 0) {
    throw new Error(`项目目录未发现任何 .ts 业务脚本：${projectDir}`);
  }

  // 1. Automatically compile hot functions & `@gdclass` methods into Tier-2 Typed-TS SIMD Register Bytecode!
  const tvmResult = compileProjectTypedTsBytecode({
    repoRoot,
    tsFiles,
    enforceFastContract,
    enableGuardedClassHelperCalls,
  });

  // 2. Transpile real GodotTSX SDK into `node_modules/godottsx/*` (splits into `vendor.jse`)
  //    + transpile user TS modules (with Vector2/Vector3 SROA) + attach automatic Tier-2 trampolines
  const jsSourcesById = new Map();
  const realSdkModules = buildRealGodotTSXSdkModulesForHotUpdate(repoRoot, projectDir);
  for (const [sdkModId, sdkSrc] of realSdkModules) {
    jsSourcesById.set(sdkModId, sdkSrc);
  }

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
    const guardedBindings = tvmResult.guardedBindingsByFile ? tvmResult.guardedBindingsByFile.get(relJs) : null;
    let finalJs = guardedBindings ? injectGuardedTvmBindings(ts, transpiled, relJs, guardedBindings) : transpiled;
    const aug = tvmResult.moduleAugmentations.get(relJs);
    if (aug) {
      finalJs = `${finalJs}\n${aug}\n`;
    }
    jsSourcesById.set(relJs, finalJs);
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
