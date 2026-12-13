#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const { scalarizeTsVectorSource } = require("../tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const { canAutoCompileNormalTsModuleAsAot } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const { buildProjectWebSideModuleWasm } = require("../tools/native-runtime-build-toolchain/build-web-release.cjs");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const { auditSideModuleAbi } = require("../tools/web-wasm-side-module-abi/audit-side-module-abi.cjs");
const {
  scanProjectGodotClassClosure,
  stageTrimmedRuntimeWorkspace,
  buildTrimmedNativeRuntime,
} = require("../tools/native-binding-tree-shaker/build-trimmed-native-runtime.cjs");
const {
  runExportWindows,
  syncBinariesAndEditor,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

function instantiateEmscriptenSideModuleForTest(wasmBytes, sharedMemory) {
  const table = new WebAssembly.Table({ initial: 2048, element: "anyfunc" });
  let bumpHeap = 64 * 1024;
  const allocInSharedHeap = (size) => {
    const aligned = ((Math.max(8, size >>> 0)) + 15) & ~15;
    while (bumpHeap + aligned > sharedMemory.buffer.byteLength) {
      sharedMemory.grow(4);
    }
    const ptr = bumpHeap;
    bumpHeap += aligned;
    return ptr;
  };

  const wasmModule = new WebAssembly.Module(wasmBytes);
  const importDescs = WebAssembly.Module.imports(wasmModule);
  const imports = {};
  for (const imp of importDescs) {
    if (!imports[imp.module]) imports[imp.module] = {};
    if (imp.kind === "memory") {
      imports[imp.module][imp.name] = sharedMemory;
    } else if (imp.kind === "table") {
      imports[imp.module][imp.name] = table;
    } else if (imp.kind === "global") {
      if (imp.name === "__memory_base") {
        imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: false }, 16384);
      } else if (imp.name === "__table_base") {
        imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: false }, 1);
      } else if (imp.name === "__stack_pointer") {
        imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: true }, 64 * 1024);
      } else {
        // GOT.mem / GOT.func mutable i32 globals
        imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: true }, 0);
      }
    } else if (imp.kind === "function") {
      if (imp.name === "malloc" || imp.name === "_malloc") {
        imports[imp.module][imp.name] = (n) => allocInSharedHeap(n);
      } else if (imp.name === "free" || imp.name === "_free") {
        imports[imp.module][imp.name] = () => {};
      } else if (imp.name === "sin") {
        imports[imp.module][imp.name] = Math.sin;
      } else if (imp.name === "cos") {
        imports[imp.module][imp.name] = Math.cos;
      } else if (imp.name === "tan") {
        imports[imp.module][imp.name] = Math.tan;
      } else if (imp.name === "asin") {
        imports[imp.module][imp.name] = Math.asin;
      } else if (imp.name === "acos") {
        imports[imp.module][imp.name] = Math.acos;
      } else if (imp.name === "atan") {
        imports[imp.module][imp.name] = Math.atan;
      } else if (imp.name === "atan2") {
        imports[imp.module][imp.name] = Math.atan2;
      } else if (imp.name === "exp") {
        imports[imp.module][imp.name] = Math.exp;
      } else if (imp.name === "log") {
        imports[imp.module][imp.name] = Math.log;
      } else if (imp.name === "log2") {
        imports[imp.module][imp.name] = Math.log2;
      } else if (imp.name === "log10") {
        imports[imp.module][imp.name] = Math.log10;
      } else if (imp.name === "pow") {
        imports[imp.module][imp.name] = Math.pow;
      } else if (imp.name === "fmod") {
        imports[imp.module][imp.name] = (x, y) => x % y;
      } else {
        imports[imp.module][imp.name] = () => 0;
      }
    }
  }

  // Bump heap well past side module's static data segment
  bumpHeap = 2 * 1024 * 1024;
  while (sharedMemory.buffer.byteLength < 4 * 1024 * 1024) {
    sharedMemory.grow(32);
  }
  const instance = new WebAssembly.Instance(wasmModule, imports);
  return { instance, allocInSharedHeap };
}

async function testZeroGcVectorScalarizerAndStructView() {
  console.log("[1/3] Testing Zero-GC Vector2/Vector3 SROA scalarizer & defineStruct cursor view...");
  const ts = require(path.join(root, "node_modules", "typescript"));
  const sdkUrl = pathToFileURL(path.join(root, "dist/js-core/index.js")).href;
  const sdk = await import(sdkUrl);
  const { Vector2, Vector3, defineStruct } = sdk;

  // Verify static frozen constants & operator methods
  assert.equal(Object.isFrozen(Vector3.ZERO), true);
  assert.equal(Object.isFrozen(Vector2.ONE), true);
  const vCheck = new Vector3(1, 2, 3).add(Vector3.UP.scale(4)).sub(new Vector3(0.5, 1, 0));
  assert.equal(vCheck.x, 0.5);
  assert.equal(vCheck.y, 5);
  assert.equal(vCheck.z, 3);
  const v2Check = new Vector2(3, 4).normalized();
  assert.ok(Math.abs(v2Check.length() - 1.0) < 1e-9);

  // Test AST Vector SROA lowering on a chained spring/steering hot loop
  const hotTsSource = [
    'import { Vector3 } from "godottsx/godot";',
    "export function simulateSpringChain(steps: number, dt: number, sink: { setPosition(v: Vector3): void }): number {",
    "  let pos = new Vector3(0, 10, 0);",
    "  let vel = Vector3.ZERO;",
    "  const target = new Vector3(12, 4, -8);",
    "  for (let i = 0; i < steps; i++) {",
    "    const deltaVec = target.sub(pos);",
    "    const accel = deltaVec.scale(6.5).sub(vel.scale(0.8));",
    "    vel = vel.add(accel.scale(dt));",
    "    pos = pos.add(vel.scale(dt));",
    "  }",
    "  sink.setPosition(pos);",
    "  return pos.lengthSquared() + vel.dot(target);",
    "}",
    "",
  ].join("\n");

  const lowered = scalarizeTsVectorSource({
    ts,
    sourceText: hotTsSource,
    fileName: "spring_sim.ts",
  });
  assert.equal(lowered.transformed, true, "Expected hot Vector3 loop to be scalarized");
  assert.ok(lowered.scalarizedCount >= 4, `Expected >=4 scalarized declarations/chains, got ${lowered.scalarizedCount}`);
  assert.doesNotMatch(
    lowered.code.split("sink.setPosition")[0],
    /new Vector3/,
    "All intermediate new Vector3 allocations inside the loop must be eliminated",
  );

  // Transpile both original & lowered code and count real Vector3 allocations over 10,000 steps!
  let allocCount = 0;
  class CountingVector3 extends Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      super(x, y, z);
      allocCount += 1;
    }
    add(o) { return new CountingVector3(this.x + o.x, this.y + o.y, this.z + o.z); }
    sub(o) { return new CountingVector3(this.x - o.x, this.y - o.y, this.z - o.z); }
    scale(s) { return new CountingVector3(this.x * s, this.y * s, this.z * s); }
  }
  CountingVector3.ZERO = Object.freeze(new Vector3(0, 0, 0));

  const compileFn = (tsSrc) => {
    const cjs = ts.transpileModule(tsSrc, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const mod = { exports: {} };
    const req = (id) => {
      if (id === "godottsx/godot") return { Vector3: CountingVector3 };
      throw new Error(`Unexpected require: ${id}`);
    };
    new Function("exports", "require", "module", cjs)(mod.exports, req, mod);
    return mod.exports.simulateSpringChain;
  };

  const baselineFn = compileFn(hotTsSource);
  const scalarizedFn = compileFn(lowered.code);

  let baselineFinalPos = null;
  allocCount = 0;
  const baselineScore = baselineFn(10000, 0.005, { setPosition: (v) => { baselineFinalPos = v; } });
  const baselineAllocs = allocCount;
  assert.ok(baselineAllocs >= 50000, `Expected >=50,000 baseline Vector3 allocations, got ${baselineAllocs}`);

  let scalarizedFinalPos = null;
  allocCount = 0;
  const scalarizedScore = scalarizedFn(10000, 0.005, { setPosition: (v) => { scalarizedFinalPos = v; } });
  const scalarizedAllocs = allocCount;
  assert.equal(
    scalarizedAllocs,
    1,
    `Expected ZERO loop Vector3 allocations (only 1 boundary allocation for setPosition), got ${scalarizedAllocs}`,
  );
  assert.ok(Math.abs(scalarizedScore - baselineScore) < 1e-7, "Scalarized result must match reference math");
  assert.ok(Math.abs(scalarizedFinalPos.x - baselineFinalPos.x) < 1e-9);
  assert.ok(Math.abs(scalarizedFinalPos.y - baselineFinalPos.y) < 1e-9);
  assert.ok(Math.abs(scalarizedFinalPos.z - baselineFinalPos.z) < 1e-9);

  // Test defineStruct over SharedArrayBuffer & PackedByteArray view
  const BoidEntity = defineStruct({
    px: "f32",
    py: "f32",
    pz: "f32",
    vx: "f32",
    vy: "f32",
    vz: "f32",
    hp: "i32",
    team: "u8",
    flags: "u8",
  });
  assert.equal(BoidEntity.byteStride, 32, "Expected C-aligned 32-byte stride (28 bytes rounded to 4-byte alignment)");
  const structArr = BoidEntity.allocate(4096, { shared: true });
  assert.ok(structArr.buffer instanceof SharedArrayBuffer);
  assert.equal(structArr.byteLength, 4096 * 32);

  const cur = structArr.cursor();
  for (let i = 0; i < structArr.length; i++) {
    cur.bind(i);
    cur.px = i * 1.5;
    cur.py = -2.0;
    cur.pz = i * 0.25;
    cur.vx = 4.0;
    cur.vy = 1.0;
    cur.vz = -0.5;
    cur.hp = 100 + i;
    cur.team = i & 3;
    cur.flags = 1;
  }
  const verifyView = BoidEntity.over(structArr.bytes);
  const readCur = verifyView.cursor(2048);
  assert.equal(readCur.px, 2048 * 1.5);
  assert.equal(readCur.pz, 2048 * 0.25);
  assert.equal(readCur.hp, 2148);
  assert.equal(readCur.team, 0);
  verifyView.copyElement(0, verifyView, 2048);
  readCur.bind(0);
  assert.equal(readCur.hp, 2148);

  console.log(
    `  -> Vector3 hot loop allocations: ${baselineAllocs} -> ${scalarizedAllocs} (loop GC = 0); StructView stride=${BoidEntity.byteStride}B verified.`,
  );
}

async function testAutoAotWebSideModuleAndMiniGame() {
  console.log("[2/3] Testing Zero-Config TS Auto-AOT into Web/Minigame Wasm Side Module...");
  const sdkUrl = pathToFileURL(path.join(root, "dist/js-core/index.js")).href;
  const sdk = await import(sdkUrl);
  const { installWasmAotFromSideModule, parallelFor, runTaskAsync } = sdk;

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-auto-aot-side-"));
  try {
    const srcDir = path.join(tempRoot, "game-src");
    const outResDir = path.join(tempRoot, "minigame-res-side");
    const outStandaloneDir = path.join(tempRoot, "minigame-res-standalone");
    const outSideWasm = path.join(tempRoot, "bin", "godottsx_runtime.wasm");
    fs.mkdirSync(srcDir, { recursive: true });

    fs.writeFileSync(
      path.join(srcDir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2020",
            module: "CommonJS",
            strict: false,
            skipLibCheck: true,
            baseUrl: ".",
            paths: {
              "godottsx/godot": [path.join(root, "dist/js-core/index.d.ts").replace(/\\/g, "/")],
            },
          },
          include: ["./**/*.ts"],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    // 90% UI/state-machine module: uses Godot object classes -> stays lightweight host JS!
    const uiSource = [
      'import { Node3D } from "godottsx/godot";',
      "export class HudStateMachine {",
      "  label = 'ready';",
      "  bindNode(n: Node3D): boolean { return Boolean(n); }",
      "}",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(srcDir, "hud_state.ts"), uiSource, "utf8");

    // 10% Heavy physics/bullet module: plain .ts file (NO .aot.ts suffix!), uses Vector3 math + Float32Array!
    const physicsSource = [
      'import { Vector3 } from "godottsx/godot";',
      "",
      "export function stepBulletSwarm(buf: Float32Array, begin: number, end: number, dt: number): void {",
      "  const gravity = new Vector3(0, -9.8, 0);",
      "  for (let i = begin; i < end; i++) {",
      "    const base = i * 6;",
      "    const pos = new Vector3(buf[base], buf[base + 1], buf[base + 2]);",
      "    const vel = new Vector3(buf[base + 3], buf[base + 4], buf[base + 5]);",
      "    const nextVel = vel.add(gravity.scale(dt)).scale(0.995);",
      "    const nextPos = pos.add(nextVel.scale(dt));",
      "    buf[base] = nextPos.x;",
      "    buf[base + 1] = nextPos.y;",
      "    buf[base + 2] = nextPos.z;",
      "    buf[base + 3] = nextVel.x;",
      "    buf[base + 4] = nextVel.y;",
      "    buf[base + 5] = nextVel.z;",
      "  }",
      "}",
      "",
      "export function computePathHeuristicEnergy(gridSize: number, weight: number): number {",
      "  let acc = 0;",
      "  for (let y = 0; y < gridSize; y++) {",
      "    for (let x = 0; x < gridSize; x++) {",
      "      const p = new Vector3(x * 0.5, 0, y * 0.5);",
      "      const goal = new Vector3(32, 0, 32);",
      "      acc += goal.sub(p).length() * weight;",
      "    }",
      "  }",
      "  return acc;",
      "}",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(srcDir, "bullet_physics.ts"), physicsSource, "utf8");
    fs.writeFileSync(path.join(srcDir, "text.aot.ts"), "export function lt(a: string, b: string) { return a < b ? 1 : 0; }");
    fs.writeFileSync(path.join(srcDir, "array.aot.ts"), "export function local(x: number) { const xs: number[] = [x]; return xs ? x : 0; }");

    assert.equal(
      canAutoCompileNormalTsModuleAsAot(root, { relPath: "hud_state.ts", sourceText: uiSource }),
      false,
      "UI/Godot class module must stay lightweight host JS",
    );
    assert.equal(
      canAutoCompileNormalTsModuleAsAot(root, { relPath: "bullet_physics.ts", sourceText: physicsSource }),
      true,
      "Plain .ts module with Vector3 math must be zero-config Auto-AOT eligible!",
    );

    // Build Emscripten -sSIDE_MODULE=2 godottsx_runtime.wasm with Auto-AOT linked inside!
    const sideBuild = buildProjectWebSideModuleWasm({
      root,
      projectSourceDir: srcDir,
      outWasmPath: outSideWasm,
      quiet: true,
    });
    assert.equal(sideBuild.hasAutoAot, true);
    assert.equal(sideBuild.exportedFunctionCount, 2);
    assert.deepEqual(sideBuild.autoDetectedModules, ["bullet_physics.ts"]);
    function checkFallbackAudit(auditPath) {
      const audit = JSON.parse(fs.readFileSync(auditPath, "utf8"));
      assert.deepEqual(audit.promotedScripts.map(s => s.file), ["bullet_physics.ts"]);
      const reasons = new Map(audit.fallbackScripts.map(s => [s.file, s.diagnostics[0].reason]));
      assert.match(reasons.get("text.aot.ts") || "", /UTF-16/);
      assert.match(reasons.get("array.aot.ts") || "", /AotVec/);
    }
    checkFallbackAudit(sideBuild.auditPath);

    const wasmBytes = fs.readFileSync(outSideWasm);
    const abiReport = auditSideModuleAbi(wasmBytes, "godot/godottsx_runtime.wasm");
    assert.equal(abiReport.hasDylinkFirst, true, "Side module must preserve dylink.0 first section");
    assert.equal(abiReport.typedAbiMemory.wasmMemoryImport, true, "Side module must import shared Wasm memory");
    for (const expectedExport of [
      "godottsx_typed_abi_dispatch_v2",
      "jb_wasm_init",
      "jb_wasm_arena_reset",
      "jb_wasm_arena_alloc",
      "jb_wasm_dispatch",
      "jb_wasm_parallel_range",
    ]) {
      assert.ok(abiReport.exports.includes(expectedExport), `Missing side-module export: ${expectedExport}`);
    }

    // Instantiate side module against shared WebAssembly.Memory & test ZERO-COPY execution
    const sharedMemory = new WebAssembly.Memory({ initial: 128, maximum: 512 });
    const { instance, allocInSharedHeap } = instantiateEmscriptenSideModuleForTest(wasmBytes, sharedMemory);
    installWasmAotFromSideModule(instance.exports, sharedMemory);

    // Build minigame JS resources wired to the side module
    const mgSideSummary = buildMiniGameJsResources({
      root,
      sourceDir: srcDir,
      outputDir: outResDir,
      sideModuleHybridJsByRelJs: sideBuild.sideModuleHybridJsByRelJs,
    });
    assert.equal(mgSideSummary.aotWasm.mode, "side-module");
    assert.equal(fs.existsSync(path.join(outResDir, "godottsx_aot.wasm")), false);

    const compiledBulletMod = require(path.join(outResDir, "bullet_physics.js"));
    assert.equal(typeof compiledBulletMod.stepBulletSwarm._s, "number", "Wrapper must carry integer AOT slot ID");

    // Allocate Float32Array directly inside shared Wasm linear memory (0-copy path!)
    const bulletCount = 512;
    const f32ByteOffset = allocInSharedHeap(bulletCount * 6 * 4);
    const sharedBullets = new Float32Array(sharedMemory.buffer, f32ByteOffset, bulletCount * 6);
    const refBullets = new Float32Array(bulletCount * 6);
    for (let i = 0; i < bulletCount * 6; i++) {
      sharedBullets[i] = (i % 13) * 0.75;
      refBullets[i] = sharedBullets[i];
    }

    // Reference JS calculation for bullet 0
    {
      const dt = 0.02;
      const vx = (refBullets[3] + 0 * dt) * 0.995;
      const vy = (refBullets[4] + -9.8 * dt) * 0.995;
      const vz = (refBullets[5] + 0 * dt) * 0.995;
      refBullets[0] += vx * dt;
      refBullets[1] += vy * dt;
      refBullets[2] += vz * dt;
      refBullets[3] = vx;
      refBullets[4] = vy;
      refBullets[5] = vz;
    }

    parallelFor(compiledBulletMod.stepBulletSwarm, sharedBullets, bulletCount, 0.02);
    for (let k = 0; k < 6; k++) {
      assert.ok(
        Math.abs(sharedBullets[k] - refBullets[k]) < 1e-5,
        `Zero-copy Wasm side-module mismatch at [${k}]: ${sharedBullets[k]} vs ${refBullets[k]}`,
      );
    }

    const energy = await runTaskAsync(compiledBulletMod.computePathHeuristicEnergy, 40, 1.25);
    assert.ok(Number.isFinite(energy) && energy > 1000, `Unexpected heuristic energy: ${energy}`);

    // Also verify default standalone Auto-AOT detection in buildMiniGameJsResources
    const mgStandalone = buildMiniGameJsResources({
      root,
      sourceDir: srcDir,
      outputDir: outStandaloneDir,
    });
    assert.equal(mgStandalone.aotWasm.mode, "standalone-wasm");
    assert.deepEqual(mgStandalone.aotWasm.autoDetectedModules, ["bullet_physics.ts"]);
    assert.equal(fs.existsSync(path.join(outStandaloneDir, "godottsx_aot.wasm")), true);
    checkFallbackAudit(mgStandalone.aotWasm.auditPath);
    for (const output of [outResDir, outStandaloneDir]) {
      const { lt } = require(path.join(output, "text.aot.js"));
      const { local } = require(path.join(output, "array.aot.js"));
      assert.equal(lt("😀", "\uE000"), 1);
      assert.equal(local(7), 7);
      assert.equal(lt._s, undefined);
      assert.equal(local._s, undefined);
    }

    console.log(
      `  -> Side module godottsx_runtime.wasm (${(sideBuild.wasmBytes / 1024).toFixed(1)} KiB) built & executed zero-config plain .ts Auto-AOT + Vector3 SIMD.`,
    );
  } finally {
    delete globalThis.__jsb_wasm_aot;
    delete globalThis.__jsb_a;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

async function testNativeBindingTreeShakingWindowsAndAndroid() {
  console.log("[3/3] Testing Windows (.dll) & Android (.so) C++ Godot Binding Tree-Shaking + Godot 4.6.2 Runtime...");
  const canonicalShard19 = path.join(root, "native/godottsx_runtime/generated/godot_typed_bindings_shard_019.cpp");
  const canonicalShard19Before = fs.readFileSync(canonicalShard19, "utf8");

  const tempProj = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-trim-native-proj-"));
  try {
    fs.mkdirSync(path.join(tempProj, "scenes"), { recursive: true });
    fs.mkdirSync(path.join(tempProj, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(tempProj, ".godot"), { recursive: true });

    const gdextSrc = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension");
    const gdextDst = path.join(tempProj, "addons/godottsx_runtime/godottsx_runtime.gdextension");
    fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
    fs.copyFileSync(gdextSrc, gdextDst);
    fs.writeFileSync(
      path.join(tempProj, "addons/godottsx_runtime/native-runtime-selection.json"),
      JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "compact" }, null, 2) + "\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(tempProj, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(tempProj, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="GodotTSXTrimmedRuntimeTest"',
        'run/main_scene="res://scenes/main.tscn"',
        'config/features=PackedStringArray("4.6")',
        "",
      ].join("\n"),
      "utf8",
    );

    // Pure normal .ts compute file (no .aot.ts!) with Vector3 math
    fs.writeFileSync(
      path.join(tempProj, "scripts/orbit_math.ts"),
      [
        'import { Vector3 } from "godottsx/godot";',
        "export function integrateOrbits(buf: Float32Array, begin: number, end: number, dt: number): void {",
        "  for (let i = begin; i < end; i++) {",
        "    const o = i * 3;",
        "    const p = new Vector3(buf[o], buf[o + 1], buf[o + 2]);",
        "    const next = p.add(new Vector3(1, 2, 3).scale(dt));",
        "    buf[o] = next.x;",
        "    buf[o + 1] = next.y;",
        "    buf[o + 2] = next.z;",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    // Main Node3D behaviour combining @gdclass + Vector3 SROA + defineStruct + parallelFor Auto-AOT!
    fs.writeFileSync(
      path.join(tempProj, "scripts/TrimmedSuiteMain.ts"),
      [
        'import { GodotBehaviour, Node3D, Vector3, defineStruct, parallelFor, gdclass } from "godottsx/godot";',
        'import { integrateOrbits } from "./orbit_math.js";',
        "",
        'const AgentStruct = defineStruct({ x: "f32", y: "f32", z: "f32", score: "i32" });',
        "",
        '@gdclass({ name: "TrimmedSuiteMain", base: "Node3D" })',
        "export class TrimmedSuiteMain extends GodotBehaviour<Node3D> {",
        "  _ready(): void {",
        "    try {",
        "      let pos = new Vector3(2, 3, 4);",
        "      pos = pos.add(Vector3.UP.scale(5)).sub(new Vector3(1, 0, 2));",
        "      this.owner.setPosition(pos);",
        "      const readBack = this.owner.getPosition();",
        "",
        "      const table = AgentStruct.allocate(16, { shared: true });",
        "      const cur = table.cursor(0);",
        "      cur.x = readBack.x;",
        "      cur.y = readBack.y;",
        "      cur.z = readBack.z;",
        "      cur.score = 777;",
        "",
        "      const orbitBuf = new Float32Array([10, 20, 30, 40, 50, 60]);",
        "      parallelFor(integrateOrbits, orbitBuf, 2, 0.5);",
        "",
        "      console.log(",
        '        "TRIMMED_TRIFECTA_OK:" +',
        "          readBack.x.toFixed(1) + ',' +",
        "          readBack.y.toFixed(1) + ',' +",
        "          readBack.z.toFixed(1) + ':' +",
        "          cur.score + ':' +",
        "          orbitBuf[0].toFixed(1) + ',' +",
        "          orbitBuf[1].toFixed(1) + ',' +",
        "          orbitBuf[2].toFixed(1),",
        "      );",
        "      this.owner.getTree()?.quit(0);",
        "    } catch (err) {",
        '      console.error("[TRIMMED_FATAL]", err);',
        "      this.owner.getTree()?.quit(2);",
        "    }",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(tempProj, "scenes/main.tscn"),
      [
        '[gd_scene load_steps=2 format=3]',
        '[ext_resource type="Script" path="res://scripts/TrimmedSuiteMain.ts" id="1_main"]',
        '[node name="Root" type="Node3D"]',
        'script = ExtResource("1_main")',
        "",
      ].join("\n"),
      "utf8",
    );

    syncBinariesAndEditor(tempProj, "compact");

    const closure = scanProjectGodotClassClosure({ root, projectDir: tempProj });
    assert.ok(
      closure.keptClassCount <= 60,
      `Expected <=60 kept classes for minimal 3D project, got ${closure.keptClassCount}`,
    );
    assert.ok(closure.prunedRatio >= 0.92, `Expected >=92% class pruning ratio, got ${closure.prunedRatio}`);

    // 0) Stale pre-P7 trimmed generator cache with identical keptClasses must still regenerate C++ bindings
    const staleStage = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-trim-stale-stage-"));
    try {
      const staleGenDir = path.join(staleStage, "work/godottsx_runtime/generated");
      fs.mkdirSync(staleGenDir, { recursive: true });
      fs.writeFileSync(
        path.join(staleStage, "keep-classes.json"),
        JSON.stringify({ classes: closure.keptClasses }, null, 2) + "\n",
        "utf8",
      );
      fs.writeFileSync(path.join(staleGenDir, "godot_typed_bindings_shard_000.cpp"), "// stale shard\n", "utf8");
      fs.writeFileSync(path.join(staleGenDir, "godot_v8_fast_bindings.cpp"), "// stale fast bindings\n", "utf8");
      const restaged = stageTrimmedRuntimeWorkspace(root, staleStage, closure.keptClasses);
      const refreshedFastCpp = fs.readFileSync(
        path.join(restaged.stagedGenerated, "godot_v8_fast_bindings.cpp"),
        "utf8",
      );
      assert.notEqual(refreshedFastCpp, "// stale fast bindings\n");
      assert.match(
        refreshedFastCpp,
        /\bgenerated_v8_fast_method\s*\(/,
        "Expected stale trimmed workspace to regenerate godot_v8_fast_bindings.cpp when generator fingerprint is missing",
      );
    } finally {
      fs.rmSync(staleStage, { recursive: true, force: true });
    }

    // 1) Build trimmed Android arm64 libgodottsx_runtime.so
    const androidTrimmed = buildTrimmedNativeRuntime({
      root,
      projectDir: tempProj,
      platform: "android",
      arch: "arm64",
      bindingProfile: "compact",
      outBinaryPath: path.join(tempProj, "build/trimmed-android/libgodottsx_runtime.so"),
      quiet: true,
    });
    assert.ok(
      androidTrimmed.trimmedMiB < 33,
      `Expected trimmed Android arm64 .so < 33 MiB, got ${androidTrimmed.trimmedMiB} MiB`,
    );
    assert.ok(
      androidTrimmed.savedPercent > 50,
      `Expected >50% Android .so size reduction, got ${androidTrimmed.savedPercent}%`,
    );

    // 2) Export commercial protected Windows app with `--trim-bindings` + Auto-AOT + Vector SROA!
    const winExportDir = path.join(tempProj, "build/windows-trimmed-shipping");
    const exportSummary = await runExportWindows(tempProj, {
      out: winExportDir,
      name: "TrimmedGame",
      profile: "compact",
      "trim-bindings": true,
      silent: true,
    });
    const winTrimmedMiB = Number((exportSummary.runtimeDllBytes / (1024 * 1024)).toFixed(2));
    const fullWinShippingBytes = fs.statSync(
      path.join(root, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll"),
    ).size;
    const fullWinShippingMiB = Number((fullWinShippingBytes / (1024 * 1024)).toFixed(2));
    const winSavedPct = Number(
      (((fullWinShippingBytes - exportSummary.runtimeDllBytes) / fullWinShippingBytes) * 100).toFixed(2),
    );

    assert.ok(winTrimmedMiB < 33, `Expected trimmed Windows V8 .dll < 33 MiB, got ${winTrimmedMiB} MiB`);
    assert.ok(winSavedPct > 50, `Expected >50% Windows .dll size reduction, got ${winSavedPct}%`);

    // Verify canonical generated files were never modified in-place
    assert.equal(fs.readFileSync(canonicalShard19, "utf8"), canonicalShard19Before);

    // 3) Run the exported standalone Windows .exe + trimmed ~24 MiB .dll + encrypted .jse + x64 Auto-AOT!
    const exePath = path.join(winExportDir, "TrimmedGame.exe");
    const runRes = childProcess.spawnSync(exePath, ["--headless"], {
      cwd: winExportDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    });
    const combinedOut = `${runRes.stdout || ""}\n${runRes.stderr || ""}`;
    assert.equal(runRes.status, 0, `Trimmed Windows executable failed (status=${runRes.status}):\n${combinedOut}`);
    assert.match(
      combinedOut,
      /TRIMMED_TRIFECTA_OK:1\.0,8\.0,2\.0:777:10\.5,21\.0,31\.5/,
      `Expected end-to-end trimmed runtime output marker, got:\n${combinedOut}`,
    );

    console.log(
      `  -> Kept ${closure.keptClassCount}/${closure.totalAvailableClasses} Godot classes (pruned ${(closure.prunedRatio * 100).toFixed(1)}%).`,
    );
    console.log(
      `  -> Windows V8 shipping .dll: ${fullWinShippingMiB} MiB -> ${winTrimmedMiB} MiB (-${winSavedPct}%), Godot 4.6.2 headless run PASSED!`,
    );
    console.log(
      `  -> Android V8 arm64 .so:     ${androidTrimmed.baselineMiB} MiB -> ${androidTrimmed.trimmedMiB} MiB (-${androidTrimmed.savedPercent}%)!`,
    );
  } finally {
    fs.rmSync(tempProj, { recursive: true, force: true });
  }
}

async function main() {
  await testZeroGcVectorScalarizerAndStructView();
  await testAutoAotWebSideModuleAndMiniGame();
  await testNativeBindingTreeShakingWindowsAndAndroid();
  console.log("\nALL 3 ARCHITECTURAL BREAKTHROUGHS VERIFIED END-TO-END!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
