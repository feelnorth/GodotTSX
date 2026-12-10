#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  resolveGodotEditorExecutable,
  resolveWindowsReleaseTemplateExe,
} = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const {
  runBundleOnce,
  runExportWindows,
  syncRuntimeBinaries,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

function createMultithreadFixtureProject(projDir, profile) {
  fs.mkdirSync(path.join(projDir, "scenes"), { recursive: true });
  fs.mkdirSync(path.join(projDir, "scripts/workers"), { recursive: true });
  fs.mkdirSync(path.join(projDir, "scripts/compute"), { recursive: true });
  fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });

  const gdextSrc = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension");
  const gdextDst = path.join(projDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
  fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
  fs.copyFileSync(gdextSrc, gdextDst);

  fs.writeFileSync(
    path.join(projDir, "addons/godottsx_runtime/native-runtime-selection.json"),
    JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "speed" }, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(projDir, ".godot/extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    [
      "; Engine configuration file.",
      "config_version=5",
      "",
      "[application]",
      'config/name="GodotTSXMultithreadSuite"',
      'run/main_scene="res://scenes/main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "CommonJS",
          moduleResolution: "Node",
          strict: true,
          experimentalDecorators: true,
          useDefineForClassFields: false,
          skipLibCheck: true,
          baseUrl: ".",
          paths: {
            godottsx: ["./libs/godottsx/index.d.ts"],
            "godottsx/godot": ["./libs/godottsx/index.d.ts"],
          },
        },
        include: ["scripts/**/*.ts", "libs/godottsx/types/**/*.d.ts"],
      },
      null,
      2,
    ),
    "utf8",
  );

  // Tier 1: 100% ordinary TypeScript worker module (classes, Map, JSON.parse, TextEncoder/TextDecoder, defineWorkerTask)
  fs.writeFileSync(
    path.join(projDir, "scripts/workers/patch_worker.ts"),
    [
      'import { currentOsThreadId, defineWorkerTask, isWorkerThread } from "godottsx/godot";',
      "",
      "class PatchHeaderDecoder {",
      "  private readonly table = new Map<string, number>();",
      "  constructor(metaJson: string) {",
      "    const parsed = JSON.parse(metaJson) as Record<string, number>;",
      "    for (const [k, v] of Object.entries(parsed)) {",
      "      this.table.set(k, Number(v));",
      "    }",
      "  }",
      "  maskByte(index: number): number {",
      '    const base = this.table.get("xorKey") ?? 0;',
      '    const step = this.table.get("step") ?? 1;',
      "    return (base + Math.imul(index, step)) & 0xff;",
      "  }",
      "}",
      "",
      "// Direct exported TS function (zero wrapper ceremony!)",
      "export function unpackPatchData(",
      "  rawBytes: Uint8Array,",
      "  metaJson: string,",
      "  sabView: Int32Array,",
      "): Uint8Array {",
      "  if (!isWorkerThread()) {",
      '    throw new Error("Expected unpackPatchData to execute inside a background Worker Isolate");',
      "  }",
      "  const decoder = new PatchHeaderDecoder(metaJson);",
      "  const headerTag = new TextEncoder().encode(\"JB_UNPACKED:\");",
      "  const out = new Uint8Array(headerTag.length + rawBytes.length);",
      "  out.set(headerTag, 0);",
      "  let rolling = 0;",
      "  for (let i = 0; i < rawBytes.length; i++) {",
      "    const b = (rawBytes[i] ^ decoder.maskByte(i)) & 0xff;",
      "    out[headerTag.length + i] = b;",
      "    rolling = (rolling + b) | 0;",
      "  }",
      "  // Zero-copy SharedArrayBuffer atomic write visible on Main Isolate without copying!",
      "  Atomics.add(sabView, 0, rolling);",
      "  Atomics.store(sabView, 1, currentOsThreadId() | 0);",
      "  return out;",
      "}",
      "",
      "// Reusable registered task handle via defineWorkerTask",
      'export const fanoutBatchCompute = defineWorkerTask("fanoutBatchCompute", (seed: number, iterations: number) => {',
      "  let acc = seed >>> 0;",
      "  for (let i = 0; i < iterations; i++) {",
      "    acc = (Math.imul(acc ^ i, 2654435761) + 1013904223) >>> 0;",
      "  }",
      "  return {",
      "    hash: acc >>> 0,",
      "    workerThreadId: currentOsThreadId(),",
      "    inWorker: isWorkerThread(),",
      "  };",
      "});",
      "",
      "// Module-level small constant (< 1 KB) must NEVER be detached when returned repeatedly across WorkerPool runs",
      "const WORKER_MAGIC_CONST = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);",
      "export function readWorkerSmallConst(): Uint8Array {",
      "  return WORKER_MAGIC_CONST;",
      "}",
      "",
      "// Rogue infinite-loop worker task to prove deterministic TerminateExecution() on exit",
      'export const infiniteSpinTask = defineWorkerTask("infiniteSpinTask", (sabFlag: Int32Array) => {',
      "  Atomics.store(sabFlag, 0, 1);",
      "  // eslint-disable-next-line no-constant-condition",
      "  while (true) {",
      "    // Intentionally spin forever until C++ V8Runtime::dispose() calls TerminateExecution()",
      "  }",
      "});",
      "",
    ].join("\n"),
    "utf8",
  );

  // Tier 2: *.aot.ts native x64 machine-code parallel & async compute kernels (exact screenshot signature!)
  fs.writeFileSync(
    path.join(projDir, "scripts/compute/particle_kernel.aot.ts"),
    [
      "export function updateParticles(buf: Float32Array, begin: number, end: number, dt: number): void {",
      "  // Adversarial negative/fractional/NaN index writes must be no-ops (never corrupting buf[0]!)",
      "  if (begin === 0) {",
      "    buf[-0.5] = 99999.0;",
      "    buf[0.0 / 0.0] = 99999.0;",
      "  }",
      "  for (let i = begin; i < end; i++) {",
      "    const o = i * 4;",
      "    buf[o] += buf[o + 2] * dt;",
      "    buf[o + 1] += buf[o + 3] * dt;",
      "  }",
      "}",
      "",
      "export function checksumAndXorChunk(bytes: Uint8Array, xorMask: number): number {",
      "  let hash = 2166136261;",
      "  const n = bytes.length;",
      "  for (let i = 0; i < n; i++) {",
      "    bytes[i] ^= xorMask;",
      "    hash = Math.imul(hash ^ bytes[i], 16777619);",
      "  }",
      "  return hash >>> 0;",
      "}",
      "",
      "export function markRanges(buf: Int32Array, begin: number, end: number): void {",
      "  for (let i = begin; i < end; ++i) buf[i] += begin + 1;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Main scene controller testing Tier 1 + Tier 2 + safety boundaries + deterministic teardown
  fs.writeFileSync(
    path.join(projDir, "scripts/MultithreadController.ts"),
    [
      'import { GodotBehaviour, Node, PackedByteArray, WorkerAbortController, WorkerPool, currentOsThreadId, gdclass, isWorkerThread, parallelFor, runTaskAsync } from "godottsx/godot";',
      'import { fanoutBatchCompute, infiniteSpinTask, readWorkerSmallConst, unpackPatchData } from "./workers/patch_worker";',
      'import { checksumAndXorChunk, markRanges, updateParticles } from "./compute/particle_kernel.aot";',
      "",
      "// Adversarial top-level Godot native container allocation inside a @gdclass file:",
      "// Succeeds on Main Isolate, and proves Worker Isolates lazily load ONLY worker modules instead of scene files!",
      "const TOP_LEVEL_PACKED = new PackedByteArray([7, 8, 9]);",
      "const TOP_LEVEL_PACKED_LEN = TOP_LEVEL_PACKED.length;",
      "TOP_LEVEL_PACKED.dispose();",
      "",
      '@gdclass({ name: "MultithreadController", base: "Node" })',
      "export class MultithreadController extends GodotBehaviour<Node> {",
      "  _ready(): void {",
      "    void this.runAllVerificationPhases();",
      "  }",
      "",
      "  private async runAllVerificationPhases(): Promise<void> {",
      "    try {",
      "      if (TOP_LEVEL_PACKED_LEN !== 3) throw new Error('Expected top-level PackedByteArray length 3');",
      "      const mainTid = currentOsThreadId();",
      "      if (isWorkerThread() || !WorkerPool.isMultiThreaded()) {",
      '        throw new Error(`Invalid main thread state: isWorker=${isWorkerThread()} mt=${WorkerPool.isMultiThreaded()}`);',
      "      }",
      "      WorkerPool.configure({ maxWorkers: 3 });",
      "",
      "      // 1. Tier 1: Zero-copy input transfer + SharedArrayBuffer + zero-copy output Uint8Array",
      "      const payloadLen = 65536;",
      "      const rawInput = new Uint8Array(payloadLen);",
      "      let expectedRolling = 0;",
      "      for (let i = 0; i < payloadLen; i++) {",
      "        const plain = (i * 13 + 7) & 0xff;",
      "        const mask = (0x5a + Math.imul(i, 3)) & 0xff;",
      "        rawInput[i] = plain ^ mask;",
      "        expectedRolling = (expectedRolling + plain) | 0;",
      "      }",
      "      const sab = new SharedArrayBuffer(16);",
      "      const sabView = new Int32Array(sab);",
      '      const metaJson = JSON.stringify({ xorKey: 0x5a, step: 3 });',
      "",
      "      const unpacked = await WorkerPool.run(",
      "        unpackPatchData,",
      "        WorkerPool.transfer(rawInput),",
      "        metaJson,",
      "        sabView,",
      "      );",
      "",
      "      // Verify sender ArrayBuffer was detached (0-copy transfer, NOT cloned!)",
      "      const inputDetached = rawInput.byteLength === 0;",
      '      const prefix = new TextDecoder().decode(unpacked.subarray(0, 12));',
      "      const bodyOk =",
      '        prefix === "JB_UNPACKED:" &&',
      "        unpacked.length === payloadLen + 12 &&",
      "        unpacked[12] === 7 &&",
      "        unpacked[12 + 100] === ((100 * 13 + 7) & 0xff);",
      "      const sabRollingMatches = Atomics.load(sabView, 0) === expectedRolling;",
      "      const workerTid = Atomics.load(sabView, 1) >>> 0;",
      "      const ranOffMainThread = workerTid !== 0 && workerTid !== (mainTid >>> 0);",
      "",
      "      // 2. Tier 1: Concurrent multi-worker fan-out via defineWorkerTask",
      "      const fanoutResults = await Promise.all([",
      "        WorkerPool.run(fanoutBatchCompute, 11, 150000),",
      "        WorkerPool.run(fanoutBatchCompute, 22, 150000),",
      "        WorkerPool.run(fanoutBatchCompute, 33, 150000),",
      "      ]);",
      "      const fanoutOk = fanoutResults.every(",
      "        (r) => r.inWorker === true && r.workerThreadId !== mainTid && r.hash > 0,",
      "      );",
      "",
      "      // 3. Safety boundary: passing live Godot Node handle must reject cleanly",
      "      let godotHandleRejected = false;",
      "      try {",
      "        await WorkerPool.run(fanoutBatchCompute as unknown as (n: unknown) => unknown, this.owner);",
      "      } catch (err) {",
      '        godotHandleRejected = String(err).includes("JSB_WORKER_GODOT_HANDLE_FORBIDDEN");',
      "      }",
      "",
      "      // 4. Tier 2: synchronous zero-copy particle update",
      "      const particleCount = 20000;",
      "      const particles = new Float32Array(particleCount * 4);",
      "      for (let i = 0; i < particleCount; i++) {",
      "        const o = i * 4;",
      "        particles[o] = i;",
      "        particles[o + 1] = -i;",
      "        particles[o + 2] = 2.0;",
      "        particles[o + 3] = -4.0;",
      "      }",
      "      parallelFor(updateParticles, particles, particleCount, 0.5);",
      "      const p0Ok = particles[0] === 1.0 && particles[1] === -2.0;",
      "      const pLast = (particleCount - 1) * 4;",
      "      const pLastOk =",
      "        particles[pLast] === particleCount - 1 + 1.0 &&",
      "        particles[pLast + 1] === -(particleCount - 1) - 2.0;",
      "      const parallelForOk = p0Ok && pLastOk;",
      "      const nativeRanges = typeof (markRanges as unknown as { _s?: number })._s === 'number';",
      "      for (const count of [0, 65, 32767, 32768, 32769, 65536]) {",
      "        const marks = new Int32Array(count + 1);",
      "        parallelFor(markRanges, marks, count);",
      "        const grain = nativeRanges ? Math.max(64, Math.ceil(count / 16)) : count;",
      "        for (let i = 0; i < count; ++i) {",
      "          if (marks[i] !== 1 + Math.floor(i / grain) * grain) throw Error('Incorrect parallelFor range at ' + i);",
      "        }",
      "        if (marks[count] !== 0) throw Error('parallelFor wrote past the end');",
      "      }",
      "",
      "      // 5. Tier 2: runTaskAsync zero-copy background binary XOR + FNV-1a checksum on WorkerThreadPool",
      "      const chunkLen = 131072;",
      "      const chunkBytes = new Uint8Array(chunkLen);",
      "      let expectedFnv = 2166136261;",
      "      for (let i = 0; i < chunkLen; i++) {",
      "        const raw = (i * 31 + 19) & 0xff;",
      "        chunkBytes[i] = raw ^ 0x3c;",
      "        expectedFnv = Math.imul(expectedFnv ^ raw, 16777619);",
      "      }",
      "      const expectedChecksum = expectedFnv >>> 0;",
      "      const actualChecksum = await runTaskAsync(checksumAndXorChunk, chunkBytes, 0x3c);",
      "      // chunkBytes must NOT be detached and must be mutated in-place in 0 copies!",
      "      const asyncAotOk =",
      "        actualChecksum === expectedChecksum &&",
      "        chunkBytes.byteLength === chunkLen &&",
      "        chunkBytes[0] === 19 &&",
      "        chunkBytes[1024] === ((1024 * 31 + 19) & 0xff);",
      "",
      "      // 5b. Small worker constant Uint8Array (< 1 KB) must stay intact across repeated WorkerPool calls!",
      "      const smallConst1 = await WorkerPool.run(readWorkerSmallConst);",
      "      const smallConst2 = await WorkerPool.run(readWorkerSmallConst);",
      "      const smallConstOk =",
      "        smallConst1.length === 4 &&",
      "        smallConst2.length === 4 &&",
      "        smallConst1[0] === 0xde &&",
      "        smallConst2[3] === 0xef;",
      "",
      "      // 5c. Resizable ArrayBuffer must be rejected in shipping native async AOT (no race with main-thread resize!)",
      "      let rabGuardOk = true;",
      '      if (typeof (checksumAndXorChunk as unknown as { _s?: unknown })._s === "number") {',
      "        rabGuardOk = false;",
      "        const rab = new ArrayBuffer(64, { maxByteLength: 256 } as unknown as undefined);",
      "        const rabView = new Uint8Array(rab);",
      "        try {",
      "          await runTaskAsync(checksumAndXorChunk, rabView, 0x11);",
      "        } catch (err) {",
      '          rabGuardOk = String(err).includes("JSB_AOT_RESIZABLE_ARRAYBUFFER_FORBIDDEN");',
      "        }",
      "      }",
      "",
      "      // 5d. Single-task preemptive cancellation (AbortController / AbortSignal) & native C++ timeoutMs watchdog + Isolate recovery!",
      "      const GlobalAbortCtor = (globalThis as unknown as { AbortController?: typeof WorkerAbortController }).AbortController ?? WorkerAbortController;",
      "      const preAc = new GlobalAbortCtor();",
      '      preAc.abort("user-cancelled-early");',
      "      const untouchedBuf = new Uint8Array(2048);",
      "      let preAbortOk = false;",
      "      try {",
      "        await WorkerPool.run({ signal: preAc.signal }, unpackPatchData, WorkerPool.transfer(untouchedBuf), metaJson, sabView);",
      "      } catch (err) {",
      "        const msg = String(err);",
      '        preAbortOk = msg.includes("JSB_WORKER_TASK_ABORTED") && msg.includes("user-cancelled-early") && untouchedBuf.byteLength === 2048;',
      "      }",
      "",
      "      const midSab = new Int32Array(new SharedArrayBuffer(4));",
      "      const midAc = new GlobalAbortCtor();",
      "      const midSpinPromise = WorkerPool.run({ signal: midAc.signal }, infiniteSpinTask, midSab);",
      "      const midWaitStart = Date.now();",
      "      while (Atomics.load(midSab, 0) === 0 && Date.now() - midWaitStart < 2000) {",
      "        // wait until worker isolate enters while(true)",
      "      }",
      '      midAc.abort("user-clicked-cancel");',
      "      let midAbortOk = false;",
      "      try {",
      "        await midSpinPromise;",
      "      } catch (err) {",
      "        const msg = String(err);",
      '        midAbortOk = msg.includes("JSB_WORKER_TASK_ABORTED") && msg.includes("user-clicked-cancel");',
      "      }",
      "",
      "      const timeoutSab = new Int32Array(new SharedArrayBuffer(4));",
      "      let timeoutWatchdogOk = false;",
      "      try {",
      "        await WorkerPool.run({ timeoutMs: 45 }, infiniteSpinTask, timeoutSab);",
      "      } catch (err) {",
      '        timeoutWatchdogOk = String(err).includes("JSB_WORKER_TASK_TIMEOUT");',
      "      }",
      "",
      "      const postCancelFanout = await Promise.all([",
      "        WorkerPool.run(fanoutBatchCompute, 77, 40000),",
      "        WorkerPool.run(fanoutBatchCompute, 88, 40000),",
      "        WorkerPool.run(fanoutBatchCompute, 99, 40000),",
      "      ]);",
      "      const isolateRecoveredOk = postCancelFanout.every((r) => r.inWorker && r.hash > 0);",
      "      const cancelAndTimeoutOk = preAbortOk && midAbortOk && timeoutWatchdogOk && isolateRecoveredOk;",
      "",
      "      // Verify callback resumed safely on Godot's main thread so Node mutations are 100% legal",
      "      const resumedOnMainThread = currentOsThreadId() === mainTid && !isWorkerThread();",
      '      this.owner.setName("VerifiedMainThreadNode");',
      '      const nodeUpdatedOk = String(this.owner.getName()) === "VerifiedMainThreadNode";',
      "",
      "      const g = globalThis as Record<string, unknown>;",
      "      const facKey = ['__godottsx', 'NativeModuleFactories'].join('');",
      "      const cacKey = ['__godottsx', 'NativeModuleCache'].join('');",
      "      const isShippingClean = !(facKey in g) && !(cacKey in g);",
      "",
      "      const stats = WorkerPool.stats();",
      "      console.log(",
      "        `[MT_SUITE_RESULT] profile=" + profile + "` +",
      "          ` detached=${inputDetached}` +",
      "          ` bodyOk=${bodyOk}` +",
      "          ` sabOk=${sabRollingMatches}` +",
      "          ` offMain=${ranOffMainThread}` +",
      "          ` fanoutOk=${fanoutOk}` +",
      "          ` handleGuard=${godotHandleRejected}` +",
      "          ` parallelForOk=${parallelForOk}` +",
      "          ` asyncAotOk=${asyncAotOk && smallConstOk && rabGuardOk && cancelAndTimeoutOk}` +",
      "          ` mainResumeOk=${resumedOnMainThread && nodeUpdatedOk}` +",
      "          ` activeWorkers=${stats.activeWorkers}` +",
      "          ` shippingClean=${isShippingClean}`,",
      "      );",
      "",
      "      // 6. Launch a rogue infinite-loop worker right before quitting to verify TerminateExecution() teardown!",
      "      const spinSab = new Int32Array(new SharedArrayBuffer(4));",
      "      void WorkerPool.run(infiniteSpinTask, spinSab);",
      "      const spinStart = Date.now();",
      "      while (Atomics.load(spinSab, 0) === 0 && Date.now() - spinStart < 2000) {",
      "        // wait briefly until background isolate enters while(true) spin",
      "      }",
      "",
      "      const tree = this.owner.getTree();",
      "      if (tree) tree.quit(0);",
      "    } catch (err) {",
      '      console.error("[MT_SUITE_FATAL]", err instanceof Error ? err.stack || err.message : String(err));',
      "      const tree = this.owner.getTree();",
      "      if (tree) tree.quit(2);",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "scenes/main.tscn"),
    [
      '[gd_scene load_steps=2 format=3]',
      "",
      '[ext_resource type="Script" path="res://scripts/MultithreadController.ts" id="1_mt"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("1_mt")',
      "",
    ].join("\n"),
    "utf8",
  );
}

function verifyDemoProfileSwitch(tempBase) {
  const demo = path.join(tempBase, "godot-js-bridge-demo");
  const bin = path.join(demo, "addons/godottsx_runtime/bin");
  const speed = path.join(tempBase, ".generated-checks/native-runtime-speed");
  const files = [["windows", "godottsx_runtime.dll"], ["android", "arm64/libgodottsx_runtime.so"],
    ["android", "x86_64/libgodottsx_runtime.so"]];
  for (const [platform, name] of files) {
    for (const [rootDir, variant, profile] of [[bin, "release-v8", "compact"], [speed, "release-v8-speed", "speed"]]) {
      const source = path.join(rootDir, platform, variant, name);
      fs.mkdirSync(path.dirname(source), { recursive: true });
      fs.writeFileSync(source, profile + name);
      fs.writeFileSync(source + ".provenance.json", JSON.stringify({
        build: { bindingProfile: profile },
        artifactPath: path.relative(tempBase, source).split(path.sep).join("/"),
        artifactSha256: crypto.createHash("sha256").update(profile + name).digest("hex"),
      }));
    }
  }
  const shippingDir = path.join(tempBase, ".generated-checks/native-runtime-shipping/windows");
  for (const [profile, variant] of [["compact", "release-v8-shipping"], ["speed", "release-v8-speed-shipping"]]) {
    const source = path.join(shippingDir, variant, "godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.writeFileSync(source, profile);
    fs.writeFileSync(source + ".provenance.json", JSON.stringify({
      artifactSha256: crypto.createHash("sha256").update(profile).digest("hex"),
    }));
  }
  for (const profile of ["speed", "compact"]) {
    syncRuntimeBinaries(tempBase, demo, profile);
    const shippingDll = path.join(bin, "windows/shipping", profile, "godottsx_runtime.dll");
    const shippingHash = crypto.createHash("sha256").update(fs.readFileSync(shippingDll)).digest("hex");
    assert.equal(JSON.parse(fs.readFileSync(shippingDll + ".provenance.json")).artifactSha256, shippingHash);
    for (const [platform, name] of files) {
      const canonical = path.join(bin, platform, "release-v8", name);
      assert.equal(fs.readFileSync(canonical, "utf8"), "compact" + name);
      assert.equal(JSON.parse(fs.readFileSync(canonical + ".provenance.json", "utf8")).build.bindingProfile, "compact");
      for (const dir of platform === "windows" ? ["release", "debug"] : ["release"]) {
        assert.equal(fs.readFileSync(path.join(bin, platform, dir, name), "utf8"), profile + name);
      }
    }
  }
  syncRuntimeBinaries(tempBase, demo, "speed");
  // 新克隆只有版本库里随演示分发的活动副本。
  fs.renameSync(speed, path.join(tempBase, "saved-speed-build"));
  syncRuntimeBinaries(tempBase, demo, "speed");
  const fresh = path.join(tempBase, "fresh-project");
  fs.mkdirSync(fresh);
  syncRuntimeBinaries(tempBase, fresh, "speed");
  for (const [platform, name] of files) {
    const installed = path.join(fresh, "addons/godottsx_runtime/bin", platform, "release", name);
    const digest = crypto.createHash("sha256").update(fs.readFileSync(installed)).digest("hex");
    const provenance = JSON.parse(fs.readFileSync(installed + ".provenance.json"));
    assert.equal(provenance.build.bindingProfile, "speed");
    assert.equal(provenance.artifactSha256, digest);
  }
  fs.writeFileSync(path.join(bin, "android/release/x86_64/libgodottsx_runtime.so"), "stale");
  assert.throws(() => syncRuntimeBinaries(tempBase, fresh, "speed"), /Missing speed runtime/);
}

async function main() {
  const godotEditorExe = resolveGodotEditorExecutable();
  const templateExe = resolveWindowsReleaseTemplateExe();
  assert.ok(godotEditorExe && fs.existsSync(godotEditorExe), `Missing Godot editor executable: ${godotEditorExe}`);
  assert.ok(templateExe && fs.existsSync(templateExe), `Missing official Windows release template: ${templateExe}`);

  const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-mt-suite-"));
  try {
    verifyDemoProfileSwitch(tempBase);
    for (const profile of ["compact", "speed"]) {
      const projDir = path.join(tempBase, `proj-${profile}`);
      createMultithreadFixtureProject(projDir, profile);
      const cli = path.join(root, "tools/godottsx-cli/godottsx-cli.cjs");
      const syncArgs = profile === "compact" ? ["init", "--profile", "compact"] : ["upgrade"];
      childProcess.execFileSync(process.execPath, [cli, ...syncArgs, "--project", projDir], { windowsHide: true });
      const addon = "addons/godottsx_runtime";
      const selected = JSON.parse(fs.readFileSync(path.join(projDir, addon, "native-runtime-selection.json"), "utf8"));
      assert.equal(selected.bindingProfile, profile);
      const manifest = fs.readFileSync(path.join(projDir, addon, "godottsx_runtime.gdextension"), "utf8");
      const libs = new Map([...manifest.matchAll(/^((?:windows|android)\.[\w.]+)\s*=\s*"res:\/\/([^"]+)"/gm)]
        .map(([, key, rel]) => [key, rel]));
      for (const platformAbi of ["windows.x86_64", "android.arm64", "android.x86_64"]) {
        const [platform, abi] = platformAbi.split(".");
        for (const mode of ["debug", "release"]) assert.ok(libs.has(`${platform}.${mode}.${abi}`), `${platform} ${mode} ${abi}`);
      }
      const sourceRoot = profile === "speed"
        ? path.join(root, ".generated-checks/native-runtime-speed")
        : path.join(root, "godot-js-bridge-demo", addon, "bin");
      const variant = profile === "speed" ? "release-v8-speed" : "release-v8";
      for (const [key, rel] of libs) {
        const tags = key.split(".");
        const file = tags[0] === "windows" ? "godottsx_runtime.dll" : path.join(tags.at(-1), "libgodottsx_runtime.so");
        const source = path.join(sourceRoot, tags[0], variant, file);
        const provenance = JSON.parse(fs.readFileSync(source + ".provenance.json", "utf8"));
        assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(projDir, rel))).digest("hex"),
          provenance.artifactSha256, `${profile} ${key} ${rel}`);
      }
      await runBundleOnce(projDir, {
        profile,
        release: false,
        sourcemap: true,
        silent: true,
      });

      // 1. Verify Dev Mode (plain TS CommonJS + dev fallback for .aot.ts + multi-Isolate WorkerPool)
      const devRun = childProcess.spawnSync(
        godotEditorExe,
        ["--headless", "--path", projDir],
        {
          cwd: projDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30000,
        },
      );
      const devOut = `${devRun.stdout || ""}\n${devRun.stderr || ""}`;
      assert.equal(devRun.status, 0, `[${profile}][dev] Godot exited non-zero (${devRun.status}):\n${devOut}`);
      assert.match(
        devOut,
        new RegExp(
          `\\[MT_SUITE_RESULT\\] profile=${profile} detached=true bodyOk=true sabOk=true offMain=true fanoutOk=true handleGuard=true parallelForOk=true asyncAotOk=true mainResumeOk=true activeWorkers=([2-9]|\\d{2,}) `,
        ),
        `[${profile}][dev] Multithread assertions failed:\n${devOut}`,
      );
      console.log(`[PASS] [${profile}][dev] Multi-Isolate WorkerPool + zero-copy SAB/Transfer + TerminateExecution teardown`);

      // 2. Verify Shipping Protected Mode (.jse sourceless bytecode + AST obfuscator + headless native x64 AOT on WorkerThreadPool)
      const exportOutDir = path.join(tempBase, `dist-${profile}`);
      const hexKey = crypto.randomBytes(32).toString("hex");
      const exportSummary = await runExportWindows(projDir, {
        out: exportOutDir,
        name: "MtGame",
        profile,
        key: hexKey,
        godot: godotEditorExe,
        template: templateExe,
      });
      assert.equal(exportSummary.ok, true, `[${profile}][shipping] Export failed`);
      assert.equal(exportSummary.protection.aotNativeMachineCode.enabled, true);

      const shipRun = childProcess.spawnSync(
        path.join(exportOutDir, "MtGame.exe"),
        ["--headless"],
        {
          cwd: exportOutDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30000,
        },
      );
      const shipOut = `${shipRun.stdout || ""}\n${shipRun.stderr || ""}`;
      assert.equal(shipRun.status, 0, `[${profile}][shipping] MtGame.exe exited non-zero (${shipRun.status}):\n${shipOut}`);
      assert.match(
        shipOut,
        new RegExp(
          `\\[MT_SUITE_RESULT\\] profile=${profile} detached=true bodyOk=true sabOk=true offMain=true fanoutOk=true handleGuard=true parallelForOk=true asyncAotOk=true mainResumeOk=true activeWorkers=([2-9]|\\d{2,}) shippingClean=true`,
        ),
        `[${profile}][shipping] Protected .jse + native x64 WorkerThreadPool AOT assertions failed:\n${shipOut}`,
      );
      console.log(`[PASS] [${profile}][shipping] Protected .jse WorkerPool + native x64 AOT parallelFor & runTaskAsync on WorkerThreadPool`);
    }
    console.log("[PASS] All Two-Tier Zero-Copy Multithreading & Commercial Encryption Compatibility checks passed!");
  } finally {
    try {
      fs.rmSync(tempBase, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // Windows AV/handle release lag on transient temp directory
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
