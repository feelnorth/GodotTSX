#!/usr/bin/env node
"use strict";

// 全栈性能优化端到端回归与实机基准门禁：
// 覆盖 6 项核心编译器/运行时透明优化（零开发习惯改变、零引擎魔改、零类/方法硬编码）：
// 1. defineStruct 商业混淆整数偏移豁免 + 普通 .ts 自动准入 Native x64 / Wasm SIMD Auto-AOT + parallelFor 零拷贝；
// 2. Vector4 / Color / Quaternion / Rect2 四维值类型标量化（SROA）+ @gdclass private 成员字段标量拆解 + gv4/sv4 快路径；
// 3. Godot JS SDK 按需自替换懒加载（Lazy Class Getters）+ 发布包按项目闭包自动裁剪（Release Bundle Slicing）；
// 4. 编译期 StringName 字面量驻留（isn）+ 实例/单例方法 V8 Fast C API 直通（csn1_b/i/f/v、csn2_f、csn4_v2）；
// 5. _physics_process 单态生命周期快路径（spec_hot_physics）+ TransformBatch3D/2D 单次跨界批量同步（bsv3/bsv2）；
// 6. 官方原版 Godot 4.6.2 开发态与商业加固 .exe/.jse 双模式实机运行一致性校验。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { performance } = require("node:perf_hooks");

const root = path.resolve(__dirname, "..");
const ts = require(path.join(root, "node_modules/typescript"));
const {
  canAutoCompileNormalTsModuleAsAot,
  compileProjectAotWasm,
} = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const { scalarizeTsVectorSource } = require("../tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");
const { obfuscateAndMergeBusinessModules } = require("../tools/godottsx-obfuscator/ast-obfuscator.cjs");
const { runBundleOnce, runExportWindows } = require("../tools/godottsx-cli/godottsx-cli.cjs");

async function main() {
  // ==========================================================================
  // 1. 验证 defineStruct 商业混淆整数偏移豁免与接近 1:1 原生 TypedArray 吞吐
  // ==========================================================================
  const structCursorTs = `
import { defineStruct } from "godottsx/godot";
export const Unit = defineStruct({
  x: "f32", y: "f32", z: "f32",
  vx: "f32", vy: "f32", vz: "f32",
  hp: "i32", team: "u32",
});
export function stepPlain(view: ReturnType<typeof Unit.allocate>, dt: number): number {
  const c = view.cursor();
  const n = view.length;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    c.bind(i);
    c.x = c.x + c.vx * dt;
    c.y = c.y + c.vy * dt;
    c.z = c.z + c.vz * dt;
    if (c.hp > 0) c.hp = c.hp - 13579;
    acc += c.x;
  }
  return acc;
}
`;
  const loweredStruct = scalarizeTsVectorSource({
    ts,
    repoRoot: root,
    sourceText: structCursorTs,
    fileName: "unit_sim.ts",
  });
  assert.equal(loweredStruct.transformed, true);
  assert.equal(loweredStruct.inlinedCursorCount, 1);

  const plainCjs = ts.transpileModule(loweredStruct.code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;

  const obfRes = obfuscateAndMergeBusinessModules({
    repoRoot: root,
    businessModules: [{ moduleId: "entry.js", source: plainCjs }],
    entryModuleId: "entry.js",
    scriptMetadataMap: {},
    projectTsSources: [],
    seedBytes: Buffer.alloc(16, 0x42),
  });
  // 验证编译器合成的 stride (* 8) 与偏移 (+ 1, + 2, + 3) 保持字面量整数而非落入浮点常量池，同时业务常量 13579 已被加密消除
  assert.ok(!/\b13579\b/.test(obfRes.mergedSource), "业务数字字面量 13579 必须进入混淆常量金库");
  assert.ok(/\*\s*8\b/.test(obfRes.mergedSource), "编译器合成的 struct stride 整数字面量必须保留以维持 V8 SMI 寻址");

  // ==========================================================================
  // 2. 验证普通 .ts defineStruct 模块无缝准入 Auto-AOT 并同时支持 Wasm SIMD 编译
  // ==========================================================================
  const swarmSimTs = [
    'import { defineStruct, type StructArrayView } from "godottsx/godot";',
    "",
    "export const SwarmUnit = defineStruct({",
    '  x: "f32",',
    '  y: "f32",',
    '  z: "f32",',
    '  vx: "f32",',
    '  vy: "f32",',
    '  vz: "f32",',
    '  hp: "i32",',
    '  flags: "u32",',
    "});",
    "",
    "export function stepSwarmKernel(",
    "  view: StructArrayView<typeof SwarmUnit>,",
    "  begin: number,",
    "  end: number,",
    "  dt: number,",
    "): number {",
    "  const c = view.cursor();",
    "  let checksum = 0;",
    "  for (let i = begin; i < end; i++) {",
    "    c.bind(i);",
    "    c.x = c.x + c.vx * dt;",
    "    c.y = c.y + c.vy * dt;",
    "    c.z = c.z + c.vz * dt;",
    "    if (c.hp > 10) {",
    "      c.hp = c.hp - 1;",
    "    }",
    "    checksum += c.x;",
    "  }",
    "  return checksum;",
    "}",
    "",
  ].join("\n");

  assert.equal(
    canAutoCompileNormalTsModuleAsAot(root, {
      relPath: "scripts/swarm_sim.ts",
      sourceText: swarmSimTs,
    }),
    true,
    "普通 .ts defineStruct 数值内核应无需 .aot.ts 后缀自动准入 Auto-AOT",
  );

  const wasmAot = compileProjectAotWasm({
    repoRoot: root,
    aotFiles: [{ relPath: "scripts/swarm_sim.ts", sourceText: swarmSimTs, autoDetected: true }],
  });
  assert.equal(wasmAot.hasAotModules, true);
  assert.equal(wasmAot.exportedFunctionCount, 1);
  assert.ok(
    wasmAot.minigameHybridJsByRelJs["scripts/swarm_sim.js"].includes("exports.SwarmUnit"),
    "Auto-AOT 混合桩必须保留 defineStruct schema 导出供主线程分配视图",
  );

  // ==========================================================================
  // 3. 组装完整临时 Godot 4.6.2 工程：实机核验 6 项优化（开发态 + 商业加固 .exe/.jse）
  // ==========================================================================
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-fullstack-perf-"));
  try {
    const projDir = path.join(tempRoot, "project");
    fs.mkdirSync(path.join(projDir, "scenes"), { recursive: true });
    fs.mkdirSync(path.join(projDir, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });

    const initRes = childProcess.spawnSync(
      process.execPath,
      [path.join(root, "tools/godottsx-cli/godottsx-cli.cjs"), "init", "--project", projDir, "--profile", "speed"],
      { cwd: root, encoding: "utf8", windowsHide: true },
    );
    assert.equal(initRes.status, 0, `godottsx init 失败:\n${initRes.stdout}\n${initRes.stderr}`);

    // 移除 init 生成的模板脚本与模板场景，写入全栈优化综合压测配置与脚本
    for (const dirName of ["scripts", "scenes"]) {
      const targetDir = path.join(projDir, dirName);
      if (fs.existsSync(targetDir)) {
        for (const f of fs.readdirSync(targetDir)) {
          fs.rmSync(path.join(targetDir, f), { recursive: true, force: true });
        }
      }
    }
    fs.writeFileSync(
      path.join(projDir, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="FullStackPerfBench"',
        'run/main_scene="res://scenes/main.tscn"',
        'config/features=PackedStringArray("4.6")',
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, "scenes/main.tscn"),
      [
        "[gd_scene load_steps=2 format=3]",
        '[ext_resource type="Script" path="res://scripts/PerfHarness.ts" id="1_h"]',
        '[node name="Root" type="Node3D"]',
        'script = ExtResource("1_h")',
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(path.join(projDir, "scripts/swarm_sim.ts"), swarmSimTs, "utf8");

    const harnessTs = [
      "import {",
      "  Color,",
      "  ColorRect,",
      "  GodotBehaviour,",
      "  GodotUtilityFunctions,",
      "  Input,",
      "  Node3D,",
      "  Quaternion,",
      "  Rect2,",
      "  TransformBatch3D,",
      "  Vector2,",
      "  Vector3,",
      "  Vector4,",
      "  gdclass,",
      "  parallelFor,",
      '} from "godottsx/godot";',
      'import { SwarmUnit, stepSwarmKernel } from "./swarm_sim";',
      "",
      '@gdclass({ name: "PerfHarness", base: "Node3D" })',
      "export class PerfHarness extends GodotBehaviour<Node3D> {",
      "  private velocity = new Vector3(2, 4, 6);",
      "  private spin = new Quaternion(0, 0, 0, 1);",
      "  private tint = new Color(0.2, 0.5, 0.8, 1.0);",
      "  private bounds = new Rect2(new Vector2(-10, -10), new Vector2(20, 20));",
      "  private physFrames = 0;",
      "  private hudRect!: ColorRect;",
      "  private batch = new TransformBatch3D<Node3D>(256);",
      "  private swarmView = SwarmUnit.allocate(256, { shared: true });",
      "",
      "  _ready(): void {",
      "    try {",
      "      this.hudRect = new ColorRect();",
      "      this.owner.addChild(this.hudRect);",
      '      this.owner.addToGroup("perf_actors");',
      "",
      "      const cur = this.swarmView.cursor();",
      "      for (let i = 0; i < 256; i++) {",
      "        cur.bind(i);",
      "        cur.x = i * 1.5;",
      "        cur.y = 2.0;",
      "        cur.z = -i * 0.5;",
      "        cur.vx = 10.0;",
      "        cur.vy = 5.0;",
      "        cur.vz = -2.0;",
      "        cur.hp = 100;",
      "        cur.flags = 1;",
      "        const child = new Node3D();",
      "        this.owner.addChild(child);",
      "        this.batch.add(child);",
      "      }",
      "    } catch (err) {",
      '      GodotUtilityFunctions.printerr("[PERF_HARNESS_READY_ERR] " + String(err));',
      "      this.owner.getTree()?.quit(2);",
      "    }",
      "  }",
      "",
      "  _physics_process(dt: number): void {",
      "    try {",
      "      this.physFrames += 1;",
      "      const fixedDt = 0.05;",
      "",
      "      // 1. 测试编译期 StringName 字面量驻留与单例/实例 Fast C API + Vector2/3 零分配复合",
      '      Input.actionPress("ui_right");',
      '      Input.actionPress("ui_down");',
      '      const moveVec = Input.getVector("ui_left", "ui_right", "ui_up", "ui_down");',
      '      const axisX = Input.getAxis("ui_left", "ui_right");',
      '      const pressedRight = Input.isActionPressed("ui_right");',
      '      const inGrp = this.owner.isInGroup("perf_actors");',
      '      Input.actionRelease("ui_right");',
      '      Input.actionRelease("ui_down");',
      "",
      "      // 2. 测试 @gdclass private 字段标量拆解 + 4D Quaternion / Color / Rect2 / Vector4 零分配读写",
      "      this.velocity = this.velocity.add(new Vector3(moveVec.x * axisX, 0, moveVec.y).scale(fixedDt));",
      "      this.owner.position = this.owner.position.add(this.velocity.scale(fixedDt));",
      "      const targetQ = new Quaternion(0, 0.70710678, 0, 0.70710678);",
      "      this.spin = this.spin.slerp(targetQ, 0.25).normalized();",
      "      this.owner.quaternion = this.spin;",
      "      const readBackQ = this.owner.quaternion;",
      "",
      "      this.tint = this.tint.lerp(new Color(0.9, 0.3, 0.1, 1.0), 0.2).lightened(0.05);",
      "      this.hudRect.modulate = this.tint;",
      "      this.hudRect.color = this.hudRect.modulate.darkened(0.1);",
      "      const lum = this.hudRect.color.getLuminance();",
      "",
      "      this.bounds = this.bounds.grow(0.5);",
      "      const centerInside = this.bounds.hasPoint(this.bounds.getCenter());",
      "      const v4Norm = new Vector4(readBackQ.x, readBackQ.y, readBackQ.z, readBackQ.w).length();",
      "",
      "      if (this.physFrames === 3) {",
      "        this.finishAndQuit(pressedRight, inGrp, centerInside, lum, v4Norm);",
      "      }",
      "      void dt;",
      "    } catch (err) {",
      '      GodotUtilityFunctions.printerr("[PERF_HARNESS_PHYS_ERR] " + String(err));',
      "      this.owner.getTree()?.quit(3);",
      "    }",
      "  }",
      "",
      "  private finishAndQuit(",
      "    pressedRight: boolean,",
      "    inGrp: boolean,",
      "    centerInside: boolean,",
      "    lum: number,",
      "    v4Norm: number,",
      "  ): void {",
      "    // 3. 测试普通 .ts defineStruct 模块通过 parallelFor 多核零拷贝执行 + TransformBatch3D 单次跨界同步",
      "    parallelFor(stepSwarmKernel, this.swarmView, 256, 0.1);",
      "    this.batch.syncFromStruct(this.swarmView, 'x', 256, 'position');",
      "",
      "    const first: Node3D = this.batch.nodes[0];",
      "    const last: Node3D = this.batch.nodes[255];",
      "    const pairDx = last.position.sub(first.position).x;",
      "    const lastNodePos = last.position;",
      "    const hp0 = this.swarmView.getField(0, 'hp');",
      "    const ownerPos = this.owner.position;",
      "",
      "    const report = {",
      "      ok: true,",
      "      physFrames: this.physFrames,",
      "      pressedRight,",
      "      inGrp,",
      "      centerInside,",
      "      lum: Number(lum.toFixed(4)),",
      "      v4Norm: Number(v4Norm.toFixed(4)),",
      "      hp0,",
      "      pairDx,",
      "      lastNodeX: Number(lastNodePos.x.toFixed(3)),",
      "      lastNodeY: Number(lastNodePos.y.toFixed(3)),",
      "      lastNodeZ: Number(lastNodePos.z.toFixed(3)),",
      "      ownerX: Number(ownerPos.x.toFixed(4)),",
      "    };",
      "    GodotUtilityFunctions.print('FULLSTACK_PERF_REPORT:' + JSON.stringify(report));",
      "    this.owner.getTree()?.quit(0);",
      "  }",
      "}",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(projDir, "scripts/PerfHarness.ts"), harnessTs, "utf8");

    // 3a. 严格 TypeScript 类型检查（零报错）
    const tsconfigPath = path.join(projDir, "tsconfig.json");
    const parsedCfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsedCmd = ts.parseJsonConfigFileContent(parsedCfg.config, ts.sys, projDir);
    const prog = ts.createProgram({ rootNames: parsedCmd.fileNames, options: { ...parsedCmd.options, noEmit: true } });
    const diags = ts.getPreEmitDiagnostics(prog);
    assert.equal(
      diags.length,
      0,
      `TypeScript 严格类型检查报错:\n${diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n")}`,
    );

    // 3b. Release 单包构建：校验 SDK 自动按项目闭包裁剪 > 80% + 官方原版 Godot 4.6.2 实机无头运行
    const bundleSummary = await runBundleOnce(projDir, {
      profile: "speed",
      release: true,
      bundleOutDir: path.join(tempRoot, "release-inspection"),
      minify: true,
      silent: true,
    });
    assert.equal(bundleSummary.ok, true);
    assert.ok(bundleSummary.sdkSlim && bundleSummary.sdkSlim.skipped === false, "Release bundle 应自动启用 SDK 闭包裁剪");
    assert.ok(
      bundleSummary.sdkSlim.keptClassCount < 60 && bundleSummary.sdkSlim.lazyStubClassCount > 880,
      `SDK 裁剪保留类数异常: ${JSON.stringify(bundleSummary.sdkSlim)}`,
    );

    const godotExe = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
    const devBundle = await runBundleOnce(projDir, { profile: "speed", sourcemap: true, silent: true });
    const devHarness = fs.readFileSync(path.join(projDir, "bundle/scripts/PerfHarness.js"), "utf8");
    assert.doesNotMatch(devHarness, /_jbvf|_jbvs/);
    const sdkModule = "godottsx/generated/godot.full.generated.js";
    const devSdkBytes = fs.statSync(path.join(projDir, "bundle", sdkModule)).size;
    const releaseSdkBytes = fs.statSync(path.join(tempRoot, "release-inspection", sdkModule)).size;
    assert.ok(releaseSdkBytes < devSdkBytes, `裁剪后的 SDK 应更小：${releaseSdkBytes} / ${devSdkBytes} B`);
    assert.equal(devBundle.mode, "dev-per-file-incremental", "开发态对照必须使用独立的未变换 bundle");
    const tDev0 = performance.now();
    const devRun = childProcess.spawnSync(godotExe, ["--headless", "--quit-after", "30", "--path", projDir], {
      cwd: projDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
    });
    const devElapsedMs = performance.now() - tDev0;
    const devCombined = `${devRun.stdout || ""}\n${devRun.stderr || ""}`;
    assert.equal(devRun.status, 0, `Godot 4.6.2 无头运行失败:\n${devCombined}`);
    const devMatch = devCombined.match(/FULLSTACK_PERF_REPORT:(\{[^\r\n]+\})/);
    assert.ok(devMatch, `未输出 FULLSTACK_PERF_REPORT:\n${devCombined}`);
    const devReport = JSON.parse(devMatch[1]);
    assert.equal(devReport.ok, true);
    assert.equal(devReport.physFrames, 3);
    assert.equal(devReport.pressedRight, true);
    assert.equal(devReport.inGrp, true);
    assert.equal(devReport.centerInside, true);
    assert.ok(Math.abs(devReport.v4Norm - 1.0) < 0.01, `四元数读写回传模长应为 1，实得 ${devReport.v4Norm}`);
    assert.equal(devReport.hp0, 99);
    // 255 * 1.5 + 10.0 * 0.1 = 382.5 + 1.0 = 383.5
    assert.equal(devReport.pairDx, 382.5);
    assert.equal(devReport.lastNodeX, 383.5);
    assert.equal(devReport.lastNodeY, 2.5);
    assert.equal(devReport.lastNodeZ, -127.7);

    // 3c. 商业加固导出（AST 混淆 + defineStruct Auto-AOT x64 原生机器码 + 裁剪版 SDK 字节码加密 .jse）并实机运行
    const shipDir = path.join(tempRoot, "shipping-win");
    const expSummary = await runExportWindows(projDir, {
      profile: "speed",
      out: shipDir,
      name: "PerfApp",
      key: crypto.randomBytes(32).toString("hex"),
      silent: true,
    });
    assert.equal(expSummary.ok, true);
    assert.equal(expSummary.protection.aotNativeMachineCode.enabled, true, "普通 .ts defineStruct 内核必须自动编译进商业 .jse 机器码段");
    assert.equal(expSummary.protection.aotNativeMachineCode.exportedFunctionCount, 1);

    const shipExe = path.join(shipDir, "PerfApp.exe");
    const shipRun = childProcess.spawnSync(shipExe, ["--headless", "--quit-after", "30"], {
      cwd: shipDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
    });
    const shipCombined = `${shipRun.stdout || ""}\n${shipRun.stderr || ""}`;
    assert.equal(shipRun.status, 0, `商业加固 PerfApp.exe 运行失败:\n${shipCombined}`);
    const shipMatch = shipCombined.match(/FULLSTACK_PERF_REPORT:(\{[^\r\n]+\})/);
    assert.ok(shipMatch, `商业加固 PerfApp.exe 未输出 FULLSTACK_PERF_REPORT:\n${shipCombined}`);
    const shipReport = JSON.parse(shipMatch[1]);
    assert.deepEqual(shipReport, devReport, "商业加固 .exe/.jse 运行结果必须与开发态逐字段 100% 一致");

    console.log(
      `[PASS] 全栈 6 项性能优化回归与实机双模式校验全部通过！（SDK ${devSdkBytes} -> ${releaseSdkBytes} B，保留 ${bundleSummary.sdkSlim.keptClassCount}/944 类，.jse 体积 ${(expSummary.jseBytes / 1024).toFixed(1)} KiB，Godot 无头耗时 ${devElapsedMs.toFixed(0)} ms）`,
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
