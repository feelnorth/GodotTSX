#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const {
  compileProjectAotAndroidElf,
  compileProjectAotStaticCpp,
  compileProjectAotWasm,
  assertMiniGameWasmValtypesCompatible,
} = require("../tools/jsbradge-aot/compile-ts-aot.cjs");
const {
  buildMiniGameJsResources,
} = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const SAMPLE_AOT_SOURCE = [
  "export function stepParticles(buf: Float32Array, begin: number, end: number, dt: number): void {",
  "  if (begin === 0) {",
  "    buf[-0.5] = 77777.0;",
  "    buf[0.0 / 0.0] = 77777.0;",
  "  }",
  "  for (let i = begin; i < end; i++) {",
  "    const o = i * 4;",
  "    buf[o] += buf[o + 2] * dt;",
  "    buf[o + 1] += buf[o + 3] * dt;",
  "  }",
  "}",
  "",
  "export function fnv1aAndXor(bytes: Uint8Array, mask: number): number {",
  "  let h = 2166136261;",
  "  for (let i = 0; i < bytes.length; i++) {",
  "    bytes[i] ^= mask;",
  "    h = Math.imul(h ^ bytes[i], 16777619);",
  "  }",
  "  return h >>> 0;",
  "}",
  "",
  "export function formatWaveDigest(tag: string, x: number): string {",
  "  const v = Math.round((Math.sin(x) * Math.cos(x) + Math.sqrt(Math.abs(x)) + Math.pow(2, 3)) * 1000);",
  '  return tag + ":" + v;',
  "}",
  "",
].join("\n");

async function verifyWasmSimdAotAndMiniGameHost() {
  const wasmCompiled = compileProjectAotWasm({
    repoRoot: root,
    aotFiles: [{ relPath: "scripts/compute/physics.aot.ts", sourceText: SAMPLE_AOT_SOURCE }],
    enableSimd: true,
  });
  assert.equal(wasmCompiled.hasAotModules, true);
  assert.ok(wasmCompiled.wasmBytes > 200 && wasmCompiled.wasmBytes < 163840, `Unexpected Wasm size: ${wasmCompiled.wasmBytes}`);
  assertMiniGameWasmValtypesCompatible(wasmCompiled.wasmBuffer);

  // Import compiled ESM dist/worker-runtime.js dynamically
  const workerRuntimeMod = await import(
    new URL("../dist/js-core/worker-runtime.js", `file://${__filename.replace(/\\/g, "/")}`).href
  );

  // 1. Standard Web WebAssembly binary instantiation + parallelFor + runTaskAsync + dynamic >2MB arena growth
  delete globalThis.__jsb_wasm_aot;
  delete globalThis.__jsb_a;
  await workerRuntimeMod.loadWasmAotModule(wasmCompiled.wasmBuffer);
  assert.ok(globalThis.__jsb_wasm_aot, "Expected __jsb_wasm_aot dispatcher installed");

  const slotStep = wasmCompiled.exportedManifestEntries.find((e) => e.exportName === "stepParticles").slotId;
  const slotFnv = wasmCompiled.exportedManifestEntries.find((e) => e.exportName === "fnv1aAndXor").slotId;
  const slotFmt = wasmCompiled.exportedManifestEntries.find((e) => e.exportName === "formatWaveDigest").slotId;

  const kernelStep = Object.assign(() => {
    throw new Error("Should execute Wasm SIMD instead of JS fallback");
  }, { _s: slotStep });
  const kernelFnv = Object.assign(() => {
    throw new Error("Should execute Wasm SIMD instead of JS fallback");
  }, { _s: slotFnv });
  const kernelFmt = Object.assign(() => {
    throw new Error("Should execute Wasm SIMD instead of JS fallback");
  }, { _s: slotFmt });

  // Test > 2.4 MB Float32Array (150,000 particles = 600,000 floats = 2.4 MB) to prove dynamic Wasm memory.grow!
  const count = 150000;
  const particles = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    particles[o] = i;
    particles[o + 1] = -i;
    particles[o + 2] = 4.0;
    particles[o + 3] = -6.0;
  }
  workerRuntimeMod.parallelFor(kernelStep, particles, count, 0.25);
  assert.equal(particles[0], 1.0, "particles[0] must equal 1.0 and never be corrupted by buf[-0.5]");
  assert.equal(particles[1], -1.5);
  const lastOff = (count - 1) * 4;
  assert.equal(particles[lastOff], count - 1 + 1.0);
  assert.equal(particles[lastOff + 1], -(count - 1) - 1.5);

  const bytes = new Uint8Array([0x10 ^ 0x5a, 0x20 ^ 0x5a, 0x30 ^ 0x5a, 0x40 ^ 0x5a]);
  const checksum = await workerRuntimeMod.runTaskAsync(kernelFnv, bytes, 0x5a);
  assert.deepEqual(Array.from(bytes), [0x10, 0x20, 0x30, 0x40]);
  let expectedFnv = 2166136261;
  for (const b of [0x10, 0x20, 0x30, 0x40]) {
    expectedFnv = Math.imul(expectedFnv ^ b, 16777619);
  }
  assert.equal(checksum, expectedFnv >>> 0);

  const digestStr = await workerRuntimeMod.runTaskAsync(kernelFmt, "wave", 1.25);
  const expectedVal = Math.round((Math.sin(1.25) * Math.cos(1.25) + Math.sqrt(1.25) + 8) * 1000);
  assert.equal(digestStr, `wave:${expectedVal}`);

  // 2. End-to-end WeChat Minigame (`WXWebAssembly.instantiate(path, imports)`) + buildMiniGameJsResources hybrid pipeline
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsb-mg-aot-wasm-"));
  try {
    const srcDir = path.join(tmpDir, "src");
    const outDir = path.join(tmpDir, "out");
    fs.mkdirSync(path.join(srcDir, "scripts/compute"), { recursive: true });
    fs.writeFileSync(
      path.join(srcDir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "CommonJS",
            moduleResolution: "Node",
            strict: true,
          },
          include: ["**/*.ts"],
        },
        null,
        2,
      ),
      "utf8",
    );
    fs.writeFileSync(path.join(srcDir, "entry.ts"), 'export { stepParticles, fnv1aAndXor } from "./scripts/compute/physics.aot";\n', "utf8");
    fs.writeFileSync(path.join(srcDir, "scripts/compute/physics.aot.ts"), SAMPLE_AOT_SOURCE, "utf8");

    const built = buildMiniGameJsResources({
      root,
      sourceDir: srcDir,
      outputDir: outDir,
      commercial: true,
      slimMiniGameGeneratedSdk: true,
    });
    assert.ok(built.aotWasm, "Expected buildMiniGameJsResources to emit aotWasm metadata");
    const emittedWasmPath = path.join(outDir, "jsbradge_aot.wasm");
    assert.ok(fs.existsSync(emittedWasmPath), "Expected jsbradge_aot.wasm in minigame output directory");

    // Simulate WeChat Minigame JSVM sandbox (no WebAssembly.instantiate buffer API, only WXWebAssembly.instantiate(filePath, imports))
    let wxInstantiateCalls = 0;
    let resolveWxWasm;
    const wxWasmReady = new Promise((r) => {
      resolveWxWasm = r;
    });

    const sandboxGlobal = {
      console,
      Math,
      Number,
      String,
      Boolean,
      Object,
      Array,
      Error,
      TypeError,
      RangeError,
      Promise,
      Map,
      Set,
      WeakMap,
      ArrayBuffer,
      DataView,
      Uint8Array,
      Uint8ClampedArray,
      Int32Array,
      Uint32Array,
      Float32Array,
      Float64Array,
      WXWebAssembly: {
        async instantiate(pkgPath, imports) {
          wxInstantiateCalls += 1;
          assert.equal(pkgPath, "/jsbradge_minigame_js_resources/jsbradge_aot.wasm");
          const wasmBytes = fs.readFileSync(emittedWasmPath);
          const inst = await WebAssembly.instantiate(wasmBytes, imports);
          setImmediate(resolveWxWasm);
          return inst;
        },
      },
    };
    sandboxGlobal.globalThis = sandboxGlobal;
    const ctx = vm.createContext(sandboxGlobal);
    const modCache = new Map();
    const sandboxRequire = (fromDir) => (spec) => {
      const resolved = path.resolve(fromDir, spec.endsWith(".js") ? spec : `${spec}.js`);
      if (modCache.has(resolved)) return modCache.get(resolved).exports;
      const mod = { exports: {} };
      modCache.set(resolved, mod);
      const code = fs.readFileSync(resolved, "utf8");
      const fn = vm.runInContext(`(function(exports, require, module) {\n${code}\n})`, ctx, { filename: resolved });
      fn(mod.exports, sandboxRequire(path.dirname(resolved)), mod);
      return mod.exports;
    };

    const rootReq = sandboxRequire(outDir);
    const workerRtInSandbox = rootReq("./jsbradge/worker-runtime.js");
    const entryExports = rootReq("./entry.js");

    // Frame 0 (before async WXWebAssembly resolves): synchronous fallback works seamlessly!
    const f0 = vm.runInContext("new Float32Array([1, 2, 4, 6])", ctx);
    workerRtInSandbox.parallelFor(entryExports.stepParticles, f0, 1, 0.5);
    assert.equal(f0[0], 3);
    assert.equal(f0[1], 5);

    // Wait for auto-triggered WXWebAssembly.instantiate to settle, then verify Wasm SIMD dispatcher took over!
    await wxWasmReady;
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(wxInstantiateCalls, 1);
    assert.ok(sandboxGlobal.__jsb_wasm_aot, "Expected __jsb_wasm_aot active in WeChat sandbox");

    const f1 = vm.runInContext("new Float32Array([10, 20, 8, -4])", ctx);
    workerRtInSandbox.parallelFor(entryExports.stepParticles, f1, 1, 0.5);
    assert.equal(f1[0], 14);
    assert.equal(f1[1], 18);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log("[PASS] Web & WeChat/Douyin Minigame *.aot.ts -> Wasm SIMD compiler, valtype gate, and WXWebAssembly hybrid bridge");
}

function verifyAndroidElf64AndStaticCppAot() {
  const key = crypto.randomBytes(32);
  for (const arch of ["arm64", "x86_64"]) {
    const elfRes = compileProjectAotAndroidElf({
      repoRoot: root,
      aotFiles: [{ relPath: "scripts/compute/physics.aot.ts", sourceText: SAMPLE_AOT_SOURCE }],
      arch,
      masterKey32: key,
    });
    assert.equal(elfRes.hasAotModules, true);
    assert.equal(elfRes.arch, arch);
    assert.ok(elfRes.entryRva > 0, `Expected non-zero entryVaddr for Android ${arch}`);
    assert.equal(elfRes.elfBuffer.includes(Buffer.from("jb_k0", "utf8")), false, "Stripped ELF must contain zero jb_k0 symbol strings");
    assert.equal(elfRes.elfBuffer.readUInt16LE(60), 0, "Stripped ELF must have e_shnum == 0");
    assert.ok(elfRes.loadSegments.length >= 1);
    for (const seg of elfRes.loadSegments) {
      assert.ok(seg.pAlign >= 16384, `Android ${arch} segment alignment (${seg.pAlign}) must be >= 16384`);
    }
    console.log(`[PASS] Android ${arch} headless ELF64 AOT image (${elfRes.dllBytes} bytes, 16KB-page aligned, zero external imports, zero symbols)`);
  }

  // Static C++20 AOT source for iOS / W^X-locked targets: verify clean Clang C++20 compilation
  const staticRes = compileProjectAotStaticCpp({
    repoRoot: root,
    aotFiles: [{ relPath: "scripts/compute/physics.aot.ts", sourceText: SAMPLE_AOT_SOURCE }],
  });
  assert.equal(staticRes.hasAotModules, true);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsb-static-aot-"));
  try {
    const cppPath = path.join(tmpDir, "jsbradge_aot_static.gen.cpp");
    fs.writeFileSync(cppPath, staticRes.staticCppSource, "utf8");
    const clangExe = path.join(root, ".tools/emsdk/upstream/bin", process.platform === "win32" ? "clang++.exe" : "clang++");
    const check = childProcess.spawnSync(
      clangExe,
      ["-std=c++20", "-fsyntax-only", "-ffreestanding", "-fno-exceptions", "-fno-rtti", cppPath],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(check.status, 0, `Static AOT C++20 syntax check failed:\n${check.stderr || check.stdout}`);
    console.log("[PASS] iOS / Static C++20 AOT translation unit generation and Clang -fsyntax-only verification");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  await verifyWasmSimdAotAndMiniGameHost();
  verifyAndroidElf64AndStaticCppAot();
  console.log("[PASS] All Cross-Platform Multithreading & AOT (Wasm SIMD / Android ELF64 / Static iOS C++) checks passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
