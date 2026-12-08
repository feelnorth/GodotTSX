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
  syncBinariesAndEditor,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

function createPackedBridgeFixtureProject(projDir, profile) {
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
    JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: profile }, null, 2) + "\n",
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
      'config/name="GodotTSXPackedTypedArrayBridgeSuite"',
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

  // Background Worker Isolate module consuming SharedArrayBuffer-backed Uint8Array directly from PackedByteArray.toSharedTypedArray()
  fs.writeFileSync(
    path.join(projDir, "scripts/workers/binary_inspector.ts"),
    [
      'import { isWorkerThread } from "godottsx/godot";',
      "",
      "export function verifySharedBinaryAndMutateTail(sharedBytes: Uint8Array): number {",
      "  if (!isWorkerThread()) {",
      '    throw new Error("Expected background Worker Isolate");',
      "  }",
      "  if (!(sharedBytes.buffer instanceof SharedArrayBuffer)) {",
      '    throw new Error("Expected SharedArrayBuffer-backed Uint8Array in worker");',
      "  }",
      "  let sum = 0;",
      "  for (let i = 0; i < 4096; i++) {",
      "    sum = (sum + sharedBytes[i]) >>> 0;",
      "  }",
      "  // Mutate tail in shared memory so main thread observes it with 0 copies!",
      "  sharedBytes[sharedBytes.length - 1] = 0xa5;",
      "  sharedBytes[sharedBytes.length - 2] = 0x5a;",
      "  return sum;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Tier 2 Native AOT kernels operating on SharedArrayBuffer views in-place
  fs.writeFileSync(
    path.join(projDir, "scripts/compute/bridge_kernels.aot.ts"),
    [
      "export function stepMultiMesh2D(",
      "  buf: Float32Array,",
      "  begin: number,",
      "  end: number,",
      "  dt: number,",
      "): void {",
      "  for (let i = begin; i < end; i++) {",
      "    const o = i * 8;",
      "    buf[o] = 1.0;",
      "    buf[o + 1] = 0.0;",
      "    buf[o + 2] = 0.0;",
      "    buf[o + 3] = 1.0;",
      "    buf[o + 4] += dt * 10.0;",
      "    buf[o + 5] -= dt * 4.0;",
      "    buf[o + 6] = 0.0;",
      "    buf[o + 7] = 0.0;",
      "  }",
      "}",
      "",
      "export function xorDecodeSharedBytes(bytes: Uint8Array, mask: number): number {",
      "  const n = bytes.length;",
      "  const m = mask & 0xff;",
      "  let acc = 0;",
      "  for (let i = 0; i < n; i++) {",
      "    const dec = (bytes[i] ^ m) & 0xff;",
      "    bytes[i] = dec;",
      "    acc = (acc + dec) | 0;",
      "  }",
      "  return acc >>> 0;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Main scene GodotBehaviour exercising full Godot IO/Image/MultiMesh <-> Packed*Array <-> TypedArray/SAB pipeline
  fs.writeFileSync(
    path.join(projDir, "scripts/PackedBridgeController.ts"),
    [
      "import {",
      "  Color,",
      "  FileAccess,",
      "  GodotBehaviour,",
      "  Image,",
      "  MultiMesh,",
      "  Node,",
      "  PackedByteArray,",
      "  PackedColorArray,",
      "  PackedFloat32Array,",
      "  PackedFloat64Array,",
      "  PackedInt32Array,",
      "  PackedInt64Array,",
      "  PackedVector2Array,",
      "  PackedVector3Array,",
      "  PackedVector4Array,",
      "  Vector2,",
      "  Vector3,",
      "  Vector4,",
      "  WorkerPool,",
      "  gdclass,",
      "  parallelFor,",
      "  runTaskAsync,",
      '} from "godottsx/godot";',
      'import { verifySharedBinaryAndMutateTail } from "./workers/binary_inspector";',
      'import { stepMultiMesh2D, xorDecodeSharedBytes } from "./compute/bridge_kernels.aot";',
      "",
      "@gdclass()",
      "export default class PackedBridgeController extends GodotBehaviour<Node> {",
      "  _ready(): void {",
      "    void this.runAllChecks();",
      "  }",
      "",
      "  private async runAllChecks(): Promise<void> {",
      "    try {",
      "      // -------------------------------------------------------------------",
      "      // 1. Godot FileAccess <-> SharedArrayBuffer Uint8Array <-> AOT & WorkerPool",
      "      // -------------------------------------------------------------------",
      "      const payloadLen = 1048576; // 1 MB binary asset",
      "      const writeSab = new SharedArrayBuffer(payloadLen);",
      "      const writeU8 = new Uint8Array(writeSab);",
      "      let expectedDecodedSum = 0;",
      "      for (let i = 0; i < payloadLen; i++) {",
      "        const plain = (i * 17 + 43) & 0xff;",
      "        writeU8[i] = plain ^ 0x5c;",
      "        expectedDecodedSum = (expectedDecodedSum + plain) | 0;",
      "      }",
      "      expectedDecodedSum = expectedDecodedSum >>> 0;",
      "",
      '      const testBinPath = "user://packed_typedarray_bridge_1mb.bin";',
      "      // FileAccess.ModeFlags.WRITE === 2: pass SharedArrayBuffer-backed Uint8Array directly to Godot C++!",
      "      const wf = FileAccess.open(testBinPath, 2);",
      "      const storedOk = wf.storeBuffer(writeU8);",
      "      wf.close();",
      "",
      "      // Read back as Godot PackedByteArray -> export directly to SharedArrayBuffer Uint8Array in 1 memcpy!",
      "      const diskPacked = FileAccess.getFileAsBytes(testBinPath);",
      "      const sharedReadU8 = diskPacked.toSharedTypedArray();",
      "      const sharedTypeOk =",
      "        storedOk &&",
      "        diskPacked.length === payloadLen &&",
      "        sharedReadU8.length === payloadLen &&",
      "        sharedReadU8.buffer instanceof SharedArrayBuffer;",
      "      diskPacked.dispose();",
      "",
      "      // Background WorkerThreadPool AOT decodes sharedReadU8 in-place (0 copies)",
      "      const decodedSum = await runTaskAsync(xorDecodeSharedBytes, sharedReadU8, 0x5c);",
      "      let prefix4096Expected = 0;",
      "      for (let i = 0; i < 4096; i++) {",
      "        prefix4096Expected = (prefix4096Expected + ((i * 17 + 43) & 0xff)) >>> 0;",
      "      }",
      "      // Background Worker Isolate inspects sharedReadU8 and mutates tail in shared memory (0 copies!)",
      "      const workerPrefixSum = await WorkerPool.run(verifySharedBinaryAndMutateTail, sharedReadU8);",
      "      const fileAndWorkerPipelineOk =",
      "        sharedTypeOk &&",
      "        decodedSum === expectedDecodedSum &&",
      "        workerPrefixSum === prefix4096Expected &&",
      "        sharedReadU8[payloadLen - 1] === 0xa5 &&",
      "        sharedReadU8[payloadLen - 2] === 0x5a;",
      "",
      "      // -------------------------------------------------------------------",
      "      // 2. Godot Image.createFromData directly from SharedArrayBuffer RGBA8 + PackedByteArray.copyTo",
      "      // -------------------------------------------------------------------",
      "      const imgW = 64;",
      "      const imgH = 64;",
      "      const rgbaSabU8 = new Uint8Array(new SharedArrayBuffer(imgW * imgH * 4));",
      "      for (let p = 0; p < imgW * imgH; p++) {",
      "        const o = p * 4;",
      "        rgbaSabU8[o] = 200;",
      "        rgbaSabU8[o + 1] = 100;",
      "        rgbaSabU8[o + 2] = 50;",
      "        rgbaSabU8[o + 3] = 255;",
      "      }",
      "      // Image.Format.FORMAT_RGBA8 === 5",
      "      const img = Image.createFromData(imgW, imgH, false, 5, rgbaSabU8);",
      "      const imgDataPacked = img.getData2();",
      "      const reuseReadbackU8 = new Uint8Array(imgW * imgH * 4 + 8);",
      "      const copiedBytes = imgDataPacked.copyTo(reuseReadbackU8, 4);",
      "      imgDataPacked.dispose();",
      "      const imageBridgeOk =",
      "        Number(img.getWidth()) === imgW &&",
      "        Number(img.getHeight()) === imgH &&",
      "        copiedBytes === imgW * imgH * 4 &&",
      "        reuseReadbackU8[4] === 200 &&",
      "        reuseReadbackU8[5] === 100 &&",
      "        reuseReadbackU8[6] === 50 &&",
      "        reuseReadbackU8[7] === 255;",
      "",
      "      // -------------------------------------------------------------------",
      "      // 3. Multi-Core parallelFor -> PackedFloat32Array.copyFrom -> Godot MultiMesh (0 wrapper churn)",
      "      // -------------------------------------------------------------------",
      "      const instanceCount = 10000;",
      "      const sabTransforms = new Float32Array(new SharedArrayBuffer(instanceCount * 8 * 4));",
      "      for (let i = 0; i < instanceCount; i++) {",
      "        sabTransforms[i * 8 + 4] = i;",
      "        sabTransforms[i * 8 + 5] = -i;",
      "      }",
      "      const reusableMmBuffer = new PackedFloat32Array();",
      "      const mm = new MultiMesh();",
      "      mm.transformFormat = 0; // TRANSFORM_2D",
      "      mm.instanceCount = instanceCount;",
      "",
      "      parallelFor(stepMultiMesh2D, sabTransforms, instanceCount, 0.5);",
      "      const chained1 = reusableMmBuffer.copyFrom(sabTransforms);",
      "      mm.buffer = chained1;",
      "      parallelFor(stepMultiMesh2D, sabTransforms, instanceCount, 0.5);",
      "      const chained2 = reusableMmBuffer.copyFrom(sabTransforms);",
      "      mm.buffer = chained2;",
      "",
      "      const verifyF32 = reusableMmBuffer.toTypedArray();",
      "      const lastBase = (instanceCount - 1) * 8;",
      "      const multiMeshPipelineOk =",
      "        chained1 === reusableMmBuffer &&",
      "        chained2 === reusableMmBuffer &&",
      "        reusableMmBuffer.length === instanceCount * 8 &&",
      "        verifyF32.buffer instanceof ArrayBuffer &&",
      "        verifyF32[4] === 10.0 &&",
      "        verifyF32[5] === -4.0 &&",
      "        verifyF32[lastBase + 4] === instanceCount - 1 + 10.0 &&",
      "        verifyF32[lastBase + 5] === -(instanceCount - 1) - 4.0;",
      "      reusableMmBuffer.dispose();",
      "",
      "      // -------------------------------------------------------------------",
      "      // 4. All 9 Binary Packed*Array Types: Fast Constructor, toTypedArray, toSharedTypedArray, copyTo, copyFrom",
      "      // -------------------------------------------------------------------",
      "      const pByte = new PackedByteArray(new Uint8Array([9, 128, 255]));",
      "      const pI32 = new PackedInt32Array(new Int32Array([-2147483648, 0, 2147483647]));",
      "      const pI64 = new PackedInt64Array(new BigInt64Array([-9223372036854775808n, 42n, 9223372036854775807n]));",
      "      const pF32 = new PackedFloat32Array(new Float32Array([1.25, -2.5, 3.75]));",
      "      const pF64 = new PackedFloat64Array(new Float64Array([Math.PI, -1e100, 0.5]));",
      "      const pV2 = new PackedVector2Array(new Float32Array([1, 2, 3, 4]));",
      "      const pV3 = new PackedVector3Array(new Float32Array([1, 2, 3, 4, 5, 6]));",
      "      const pV4 = new PackedVector4Array(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]));",
      "      const pCol = new PackedColorArray(new Float32Array([0.25, 0.5, 0.75, 1.0, 1.0, 0.0, 0.5, 0.25]));",
      "",
      "      // Small on-heap TypedArray (<= 64B) copyTo & SharedArrayBuffer subarray copyFrom check",
      "      const smallF32Target = new Float32Array(8);",
      "      const v3CopiedFloats = pV3.copyTo(smallF32Target, 2);",
      "      const sabSubBuf = new Float32Array(new SharedArrayBuffer(10 * 4));",
      "      sabSubBuf.set([10, 20, 30, 40, 50, 60], 2);",
      "      pV3.copyFrom(sabSubBuf.subarray(2, 8));",
      "",
      "      const v2Elem = pV2.get(1);",
      "      const v3Elem = pV3.get(1);",
      "      const v4Elem = pV4.get(1);",
      "      const colElem = pCol.get(0);",
      "      const snapByte = pByte.snapshot();",
      "      const sabI64 = pI64.toSharedTypedArray();",
      "      const f64View = pF64.toTypedArray();",
      "",
      "      const allNineTypesOk =",
      "        snapByte instanceof Uint8Array &&",
      "        snapByte[0] === 9 &&",
      "        snapByte[2] === 255 &&",
      "        pI32.toTypedArray()[0] === -2147483648 &&",
      "        pI32.toTypedArray()[2] === 2147483647 &&",
      "        sabI64.buffer instanceof SharedArrayBuffer &&",
      "        sabI64[0] === -9223372036854775808n &&",
      "        sabI64[2] === 9223372036854775807n &&",
      "        pF32.toSharedTypedArray()[1] === -2.5 &&",
      "        f64View[0] === Math.PI &&",
      "        v2Elem.x === 3 && v2Elem.y === 4 &&",
      "        v3CopiedFloats === 6 &&",
      "        smallF32Target[2] === 1 && smallF32Target[7] === 6 &&",
      "        v3Elem.x === 40 && v3Elem.y === 50 && v3Elem.z === 60 &&",
      "        v4Elem.x === 5 && v4Elem.w === 8 &&",
      "        colElem.r === 0.25 && colElem.a === 1.0 &&",
      "        pCol.toTypedArray().length === 8;",
      "",
      "      // -------------------------------------------------------------------",
      "      // 5. Boundary & Detached Buffer Safety Guards",
      "      // -------------------------------------------------------------------",
      "      const detachAb = new ArrayBuffer(16);",
      "      const detachedU8 = new Uint8Array(detachAb);",
      "      const transferAb = detachAb as unknown as { transfer?: () => ArrayBuffer };",
      "      if (typeof transferAb.transfer === 'function') {",
      "        transferAb.transfer();",
      "      }",
      "      const expectErr = (fn: () => unknown, code: string): boolean => {",
      "        try {",
      "          fn();",
      "          return false;",
      "        } catch (e) {",
      "          return String(e).includes(code);",
      "        }",
      "      };",
      "      const safetyGuardsOk =",
      '        expectErr(() => new PackedByteArray(detachedU8), "JSB_TYPE_MISMATCH") &&',
      '        expectErr(() => pByte.copyFrom(detachedU8), "JSB_TYPE_MISMATCH") &&',
      '        expectErr(() => pByte.copyTo(detachedU8), "JSB_TYPE_MISMATCH") &&',
      '        expectErr(() => pV3.copyFrom(new Float32Array(5)), "JSB_OUT_OF_RANGE") &&',
      '        expectErr(() => new PackedVector3Array(new Float32Array(5)), "JSB_OUT_OF_RANGE") &&',
      '        expectErr(() => pByte.copyTo(new Uint8Array(2)), "JSB_OUT_OF_RANGE") &&',
      '        expectErr(() => pByte.copyTo(new Uint8Array(4), -1), "JSB_OUT_OF_RANGE") &&',
      '        expectErr(() => pF32.copyFrom(new Int32Array(3) as unknown as Float32Array), "JSB_TYPE_MISMATCH");',
      "",
      "      pByte.dispose();",
      "      pI32.dispose();",
      "      pI64.dispose();",
      "      pF32.dispose();",
      "      pF64.dispose();",
      "      pV2.dispose();",
      "      pV3.dispose();",
      "      pV4.dispose();",
      "      pCol.dispose();",
      "",
      "      // Keep standard Vector2/Vector3/Vector4/Color imports live under strict TS",
      "      const _keep = [new Vector2(0, 0), new Vector3(0, 0, 0), new Vector4(0, 0, 0, 0), new Color(0, 0, 0, 1)];",
      "      void _keep;",
      "",
      "      console.log(",
      "        `[PACKED_BRIDGE_RESULT] profile=" + profile + "` +",
      "          ` fileWorkerOk=${fileAndWorkerPipelineOk}` +",
      "          ` imageOk=${imageBridgeOk}` +",
      "          ` multiMeshOk=${multiMeshPipelineOk}` +",
      "          ` nineTypesOk=${allNineTypesOk}` +",
      "          ` guardsOk=${safetyGuardsOk}`,",
      "      );",
      "      const tree = this.owner.getTree();",
      "      if (tree) tree.quit(0);",
      "    } catch (err) {",
      '      console.error("[PACKED_BRIDGE_FATAL]", err instanceof Error ? err.stack || err.message : String(err));',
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
      "[gd_scene load_steps=2 format=3]",
      "",
      '[ext_resource type="Script" path="res://scripts/PackedBridgeController.ts" id="1_pb"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("1_pb")',
      "",
    ].join("\n"),
    "utf8",
  );
}

async function main() {
  const godotEditorExe = resolveGodotEditorExecutable();
  const templateExe = resolveWindowsReleaseTemplateExe();
  assert.ok(godotEditorExe && fs.existsSync(godotEditorExe), `Missing Godot editor executable: ${godotEditorExe}`);
  assert.ok(templateExe && fs.existsSync(templateExe), `Missing official Windows release template: ${templateExe}`);

  const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-packed-bridge-"));
  try {
    for (const profile of ["compact", "speed"]) {
      const projDir = path.join(tempBase, `proj-${profile}`);
      createPackedBridgeFixtureProject(projDir, profile);

      syncBinariesAndEditor(projDir, profile);
      await runBundleOnce(projDir, {
        profile,
        release: false,
        sourcemap: true,
        silent: true,
      });

      // 1. Dev Mode on stock Godot 4.6.2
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
          `\\[PACKED_BRIDGE_RESULT\\] profile=${profile} fileWorkerOk=true imageOk=true multiMeshOk=true nineTypesOk=true guardsOk=true`,
        ),
        `[${profile}][dev] Packed*Array <-> TypedArray bridge assertions failed:\n${devOut}`,
      );
      console.log(`[PASS] [${profile}][dev] High-speed Packed*Array <-> TypedArray/SharedArrayBuffer full engine & worker pipeline`);

      // 2. Shipping Protected Mode (.jse sourceless bytecode + AST obfuscation + native x64 AOT)
      const exportOutDir = path.join(tempBase, `dist-${profile}`);
      const hexKey = crypto.randomBytes(32).toString("hex");
      const exportSummary = await runExportWindows(projDir, {
        out: exportOutDir,
        name: "PackedBridgeGame",
        profile,
        key: hexKey,
        godot: godotEditorExe,
        template: templateExe,
      });
      assert.equal(exportSummary.ok, true, `[${profile}][shipping] Export failed`);
      assert.equal(exportSummary.protection.aotNativeMachineCode.enabled, true);

      const shipRun = childProcess.spawnSync(
        path.join(exportOutDir, "PackedBridgeGame.exe"),
        ["--headless"],
        {
          cwd: exportOutDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30000,
        },
      );
      const shipOut = `${shipRun.stdout || ""}\n${shipRun.stderr || ""}`;
      assert.equal(shipRun.status, 0, `[${profile}][shipping] PackedBridgeGame.exe exited non-zero (${shipRun.status}):\n${shipOut}`);
      assert.match(
        shipOut,
        new RegExp(
          `\\[PACKED_BRIDGE_RESULT\\] profile=${profile} fileWorkerOk=true imageOk=true multiMeshOk=true nineTypesOk=true guardsOk=true`,
        ),
        `[${profile}][shipping] Protected .jse + native x64 AOT Packed*Array bridge assertions failed:\n${shipOut}`,
      );
      console.log(`[PASS] [${profile}][shipping] Protected .jse + native x64 AOT Packed*Array <-> TypedArray/SharedArrayBuffer pipeline`);
    }
    console.log("[PASS] All Packed*Array <-> TypedArray/SharedArrayBuffer bulk & zero-copy bridge checks passed!");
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
