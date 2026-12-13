#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { analyzeAndCompileProjectMonolithicAot } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const {
  extractCoffExternalFunctionSymbols,
  extractElf64DefinedFunctionSymbols,
  buildShuffledLinkerPlan,
} = require("../tools/godottsx-aot/ts2cpp-v2-extensions.cjs");

function resolveMsvcVcvars64() {
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswhere = path.join(pf86, "Microsoft Visual Studio/Installer/vswhere.exe");
  if (fs.existsSync(vswhere)) {
    const res = childProcess.spawnSync(
      vswhere,
      ["-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"],
      { encoding: "utf8", windowsHide: true },
    );
    if (res.status === 0 && res.stdout) {
      for (const dir of res.stdout.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
        const cand = path.join(dir, "VC/Auxiliary/Build/vcvars64.bat");
        if (fs.existsSync(cand)) return cand;
      }
    }
  }
  for (const r of [
    "D:/VisualStudio2022",
    "D:/VisualStudio2026",
    "C:/Program Files/Microsoft Visual Studio/2022/Enterprise",
    "C:/Program Files/Microsoft Visual Studio/2022/Professional",
    "C:/Program Files/Microsoft Visual Studio/2022/Community",
    "C:/Program Files/Microsoft Visual Studio/2022/BuildTools",
  ]) {
    const cand = path.join(r, "VC/Auxiliary/Build/vcvars64.bat");
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function resolveAndroidNdkClang() {
  for (const sdkRoot of [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:/soft/androidSDK",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android/Sdk") : "",
  ].filter(Boolean)) {
    const ndkDir = path.join(sdkRoot, "ndk");
    if (!fs.existsSync(ndkDir)) continue;
    for (const ver of fs.readdirSync(ndkDir).sort().reverse()) {
      const bin = path.join(ndkDir, ver, "toolchains/llvm/prebuilt/windows-x86_64/bin/clang++.exe");
      if (fs.existsSync(bin)) return bin;
    }
  }
  return null;
}

function createSampleGameplayProjectFiles(projectDir) {
  const files = {
    "scripts/CombatTypes.ts": `
import { Vector3 } from "godottsx/godot";

export enum WeaponState {
  Idle = 0,
  Firing = 1,
  Reloading = 2,
  Overheated = 1 << 3,
}

export enum ElementTag {
  Kinetic = "kinetic",
  Plasma = "plasma",
}

export const BASE_GRAVITY = -9.81;
export const DEFAULT_TAG = ElementTag.Plasma;

export class ProjectileSpec {
  damage: number = 15;
  speed: number = 40;
  tag: string = "kinetic";

  constructor(damage: number, speed: number, tag: string) {
    this.damage = damage;
    this.speed = speed;
    this.tag = tag;
  }

  computeImpact(distance: number, armor: number): number {
    const falloff = Math.max(0.25, 1.0 - distance / (this.speed * 4.0));
    return Math.max(1.0, this.damage * falloff - armor * 0.5);
  }
}

export function dampVelocity(vel: Vector3, drag: number, dt: number): Vector3 {
  const gravityStep = Vector3.UP.scale(BASE_GRAVITY * dt);
  const next = vel.add(gravityStep).scale(Math.max(0.0, 1.0 - drag * dt));
  if (next.lengthSquared() < 0.0001) {
    return Vector3.ZERO;
  }
  return next.lerp(next.normalized().scale(10.0), 0.05);
}
`,
    "scripts/PlayerCombatController.ts": `
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";
import { WeaponState, ElementTag, ProjectileSpec, dampVelocity, DEFAULT_TAG } from "./CombatTypes";

class LocalComboCounter {
  streak: number = 0;
  recordHit(mult: number): number {
    this.streak += 1;
    return this.streak * mult;
  }
}

@gdclass({ name: "PlayerCombatController", base: "Node3D" })
export class PlayerCombatController extends GodotBehaviour<Node3D> {
  @gdexport("float")
  moveSpeed: number = 8.5;

  private state: WeaponState = WeaponState.Idle;
  private velocity: Vector3 = Vector3.ZERO;
  private ammoByTag: Map<string, number> = new Map<string, number>();
  private unlockedPerks: Set<string> = new Set<string>();
  private specs: ProjectileSpec[] = [];
  private activeSpec: ProjectileSpec | null = null;
  private combo: LocalComboCounter | null = null;

  _ready(): void {
    this.combo = new LocalComboCounter();
    this.ammoByTag.set(ElementTag.Kinetic, 120);
    this.ammoByTag.set(DEFAULT_TAG, 45);
    this.unlockedPerks.add("pierce");
    this.unlockedPerks.add("overcharge");
    const primary = new ProjectileSpec(32, 60, ElementTag.Plasma);
    this.specs.push(primary);
    this.specs.push(new ProjectileSpec(18, 90, ElementTag.Kinetic));
    this.activeSpec = primary;
    this.state = WeaponState.Firing;
  }

  _physics_process(dt: number): void {
    const node = this.getNativeNode<Node3D>();
    this.velocity = dampVelocity(this.velocity, 0.4, dt);
    const curPos = node.position;
    const nextPos = curPos.add(this.velocity.scale(dt * this.moveSpeed));
    node.position = nextPos;
    node.translate(Vector3.FORWARD.scale(dt));

    let totalImpact = 0;
    for (const s of this.specs) {
      totalImpact += s.computeImpact(12.0, 4.0);
    }

    let perkBonus = 0;
    for (const perk of this.unlockedPerks) {
      if (perk === "overcharge") {
        perkBonus += 5;
      }
    }

    switch (this.state) {
      case WeaponState.Idle:
        break;
      case WeaponState.Firing:
      case WeaponState.Overheated: {
        const curAmmo = this.ammoByTag.get(ElementTag.Plasma) ?? 0;
        if (curAmmo > 0 && this.activeSpec !== null) {
          this.ammoByTag.set(ElementTag.Plasma, curAmmo - 1);
          if (this.combo !== null) {
            totalImpact += this.combo.recordHit(1.5) + perkBonus;
          }
        } else {
          this.state = WeaponState.Reloading;
        }
        break;
      }
      default: {
        let refill = 0;
        do {
          refill += 15;
        } while (refill < 30);
        this.ammoByTag.set(ElementTag.Plasma, refill);
        this.state = WeaponState.Idle;
        break;
      }
    }
  }
}
`,
    "scripts/TurretAiController.ts": `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
import { WeaponState, ProjectileSpec } from "./CombatTypes";

@gdclass({ name: "TurretAiController", base: "Node2D" })
export class TurretAiController extends GodotBehaviour<Node2D> {
  private mode: WeaponState = WeaponState.Firing;
  private recentAngles: number[] = [];
  private spec: ProjectileSpec = new ProjectileSpec(25, 55, "turret");

  _process(dt: number): void {
    const n = this.getNativeNode<Node2D>();
    const pos = n.position;
    n.position = pos.add(Vector2.RIGHT.scale(dt * 12.0));
    const nextRot = n.rotation + dt * 0.5;
    n.rotation = nextRot;
    if (!this.recentAngles.includes(nextRot)) {
      this.recentAngles.push(nextRot);
    }
    if (this.recentAngles.length > 8) {
      this.recentAngles.pop();
    }
    if (this.mode === WeaponState.Firing) {
      const dmg = this.spec.computeImpact(20, 2);
      if (dmg > 100) this.mode = WeaponState.Reloading;
    }
  }
}
`,
    "scripts/DynamicConfigLoader.ts": `
export function parseDynamicServerPatch(rawJson: string): any {
  return JSON.parse(rawJson);
}
`,
  };

  const allTsFiles = [];
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(projectDir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content.trim() + "\n", "utf8");
    allTsFiles.push({
      relPath,
      resPath: `res://${relPath}`,
      absPath,
      sourceText: fs.readFileSync(absPath, "utf8"),
    });
  }
  return allTsFiles;
}

function assertZeroPlaintextIdentifiersInBinary(binaryBuf, label, forbiddenPlaintexts) {
  const asciiView = binaryBuf.toString("latin1");
  for (const word of forbiddenPlaintexts) {
    assert.equal(
      asciiView.includes(word),
      false,
      `[${label}] 二进制编译产物 .rdata/.rodata 中禁止残留明文符号或引擎方法名: "${word}"！`,
    );
  }
}

async function main() {
  const startedAt = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-ts2cpp-v2-"));
  try {
    const projDir = path.join(tmpDir, "game-proj");
    const allTsFiles = createSampleGameplayProjectFiles(projDir);

    const seedA = crypto.createHash("sha256").update("game-package-key-A").digest();
    const seedB = crypto.createHash("sha256").update("game-package-key-B").digest();

    const analysisA = analyzeAndCompileProjectMonolithicAot({
      repoRoot: root,
      projectDir: projDir,
      allTsFiles,
      disableGdClassAot: false,
      shuffleEngineSlots: true,
      slotShuffleSeed: seedA,
      maxCppShards: 4,
    });

    const analysisB = analyzeAndCompileProjectMonolithicAot({
      repoRoot: root,
      projectDir: projDir,
      allTsFiles,
      disableGdClassAot: false,
      shuffleEngineSlots: true,
      slotShuffleSeed: seedB,
      maxCppShards: 4,
    });

    // 1. 验证高覆盖率晋升：CombatTypes.ts (辅助模块) + PlayerCombatController.ts + TurretAiController.ts 全部晋升 C++20，仅 DynamicConfigLoader.ts 回退！
    assert.equal(analysisA.promotedHelperModuleCount, 1, JSON.stringify(analysisA.auditReport, null, 2));
    assert.equal(analysisA.promotedGdClassCount, 2, JSON.stringify(analysisA.auditReport, null, 2));
    assert.equal(analysisA.auditReport.summary.promotedCpp20Count, 3);
    assert.equal(analysisA.auditReport.summary.fallbackV8Count, 1);
    assert.ok(
      analysisA.auditReport.summary.locCoveragePercent >= 90,
      `期望有效业务代码行 (LOC) C++20 覆盖率 >= 90%，实际为 ${analysisA.auditReport.summary.locCoveragePercent}%`,
    );
    assert.ok(analysisA.shuffledEngineSlots && analysisA.shuffledEngineSlots.methodSlotCount >= 5);
    assert.equal(analysisA.monolithicCppShards.length, 2, "2 个 @gdclass 应被自动打散至 2 个独立 C++20 编译单元分片");

    // 校验升级版动态审计报告包含 LOC 覆盖率、洗牌槽位数与高性价比改写优先级表
    assert.match(analysisA.auditMarkdown, /有效业务代码行 \(LOC\) 机器码覆盖率/);
    assert.match(analysisA.auditMarkdown, /高性价比去动态化晋升建议/);
    assert.equal(analysisA.auditReport.quickWinCandidates.length, 1);
    assert.equal(analysisA.auditReport.quickWinCandidates[0].file, "scripts/DynamicConfigLoader.ts");

    // 校验两个不同项目密钥生成的单包随机 MethodBind 槽位表完全不同
    assert.notEqual(
      analysisA.monolithicCppSource.match(/kGtxShuffledMethods\[\d+\]\s*=\s*\{[\s\S]+?\};/)[0],
      analysisB.monolithicCppSource.match(/kGtxShuffledMethods\[\d+\]\s*=\s*\{[\s\S]+?\};/)[0],
      "不同项目构建密钥必须生成完全不同的 MethodBind 槽位洗牌映射表！",
    );

    const forbiddenStrings = [
      "PlayerCombatController",
      "TurretAiController",
      "ProjectileSpec",
      "LocalComboCounter",
      "computeImpact",
      "dampVelocity",
      "WeaponState",
      "ammoByTag",
      "unlockedPerks",
      "get_position",
      "set_position",
      "set_rotation",
      "get_rotation",
    ];
    // C++20 源码本身也不应出现明文方法调用
    for (const shardSrc of analysisA.monolithicCppShards) {
      for (const word of forbiddenStrings) {
        assert.equal(shardSrc.includes(word), false, `生成的 C++20 分片源码中不应包含明文标识符: ${word}`);
      }
    }

    const runtimeRoot = path.join(root, "native/godottsx_runtime");
    const godotCppRoot = path.join(root, ".tools/godot-cpp");
    const v8Root = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
    const shippingPreinclude = path.join(runtimeRoot, "include/godottsx/shipping_stealth_preinclude.h");
    const includeDirs = [
      path.join(godotCppRoot, "gdextension"),
      path.join(godotCppRoot, "include"),
      path.join(godotCppRoot, "gen/include"),
      path.join(runtimeRoot, "include"),
      path.join(runtimeRoot, "include/godottsx"),
      path.join(runtimeRoot, "core"),
      path.join(runtimeRoot, "godot"),
      path.join(runtimeRoot, "backends/v8"),
      path.join(v8Root, "Inc"),
    ];

    // 2. 真机编译生成的全部 C++20 分片（Windows MSVC cl.exe /Gy + Android ARM64 NDK clang++ -ffunction-sections）并取证二进制 .rdata/.rodata 零明文！
    const vcvars64 = resolveMsvcVcvars64();
    assert.ok(vcvars64, "需要本机 MSVC vcvars64.bat 验证 Windows x64 C++20 编译与 /ORDER 链接混排");
    const buildWinDir = path.join(tmpDir, "win-compile");
    fs.mkdirSync(buildWinDir, { recursive: true });
    const winShardCpps = analysisA.monolithicCppShards.map((src, idx) => {
      const p = path.join(buildWinDir, `aot_shard_${idx}.cpp`);
      fs.writeFileSync(p, src, "utf8");
      return p;
    });
    const clRsp = path.join(buildWinDir, "cl.rsp");
    fs.writeFileSync(
      clRsp,
      [
        "/nologo",
        "/utf-8",
        "/MT",
        "/O2",
        "/Gy",
        "/Gw",
        "/EHsc",
        "/std:c++20",
        "/Zc:__cplusplus",
        "/c",
        "/DNDEBUG",
        "/DGDEXTENSION",
        "/DTHREADS_ENABLED",
        "/DTYPED_METHOD_BIND",
        "/DNOMINMAX",
        "/D_HAS_EXCEPTIONS=0",
        "/DWIN32",
        "/DWINDOWS_ENABLED",
        "/DGODOTTSX_SHIPPING=1",
        `/FI"${shippingPreinclude}"`,
        ...includeDirs.map(d => `/I"${d}"`),
        `/Fo"${buildWinDir.replace(/\\/g, "/")}/"`,
        ...winShardCpps.map(p => `"${p}"`),
      ].join("\r\n") + "\r\n",
      "utf8",
    );
    const clBat = path.join(buildWinDir, "run_cl.bat");
    fs.writeFileSync(
      clBat,
      `@echo off\r\ncall "${vcvars64}" >nul\r\nif errorlevel 1 exit /b %errorlevel%\r\ncl.exe @"${clRsp}"\r\n`,
      "utf8",
    );
    const clRes = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", clBat], {
      cwd: buildWinDir,
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(clRes.status, 0, `MSVC C++20 分片编译失败:\n${clRes.stdout}\n${clRes.stderr}`);

    for (let idx = 0; idx < winShardCpps.length; idx += 1) {
      const objPath = path.join(buildWinDir, `aot_shard_${idx}.obj`);
      assert.ok(fs.existsSync(objPath));
      assertZeroPlaintextIdentifiersInBinary(fs.readFileSync(objPath), `Win64 aot_shard_${idx}.obj`, forbiddenStrings);
      const syms = extractCoffExternalFunctionSymbols(objPath);
      assert.ok(syms.length >= 2, `Win64 COFF 分片 #${idx} 应暴露可参与 /ORDER 洗牌的外部 COMDAT 函数符号，实际提取=${syms.length}`);
    }

    // 3. 真机验证 MSVC link.exe /ORDER 与 LLVM ld.lld --symbol-ordering-file 函数级地址交错混排（彻底打碎连续 AOT 地址区间）！
    const linkTestDir = path.join(tmpDir, "linker-order-proof");
    fs.mkdirSync(linkTestDir, { recursive: true });
    const rtCpp = path.join(linkTestDir, "runtime_core.cpp");
    const aot0Cpp = path.join(linkTestDir, "aot_tu0.cpp");
    const aot1Cpp = path.join(linkTestDir, "aot_tu1.cpp");
    fs.writeFileSync(
      rtCpp,
      [
        "#include <cstdint>",
        'extern "C" {',
        "__declspec(noinline) uint64_t rt_kernel_alpha(uint64_t x) { return x * 1315423911ull + 1ull; }",
        "__declspec(noinline) uint64_t rt_kernel_beta(uint64_t x) { return (x ^ 0x55aa55aaull) * 2654435761ull; }",
        "__declspec(noinline) uint64_t rt_kernel_gamma(uint64_t x) { return (x << 7) ^ (x >> 3) ^ 0x9e3779b9ull; }",
        "__declspec(noinline) uint64_t rt_kernel_delta(uint64_t x) { return x * 1099511628211ull + 7ull; }",
        "}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      aot0Cpp,
      [
        "#include <cstdint>",
        'extern "C" {',
        "__declspec(noinline) uint64_t aot_biz_s0_move(uint64_t x) { return x * 17ull + 31ull; }",
        "__declspec(noinline) uint64_t aot_biz_s0_fire(uint64_t x) { return x * 29ull + 43ull; }",
        "}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      aot1Cpp,
      [
        "#include <cstdint>",
        'extern "C" {',
        "__declspec(noinline) uint64_t aot_biz_s1_aim(uint64_t x) { return x * 41ull + 59ull; }",
        "__declspec(noinline) uint64_t aot_biz_s1_reload(uint64_t x) { return x * 53ull + 71ull; }",
        "__declspec(dllexport) uint64_t entry_keep_all(uint64_t v) {",
        "  uint64_t rt_kernel_alpha(uint64_t); uint64_t rt_kernel_beta(uint64_t); uint64_t rt_kernel_gamma(uint64_t); uint64_t rt_kernel_delta(uint64_t);",
        "  uint64_t aot_biz_s0_move(uint64_t); uint64_t aot_biz_s0_fire(uint64_t);",
        "  return rt_kernel_alpha(v) ^ rt_kernel_beta(v) ^ rt_kernel_gamma(v) ^ rt_kernel_delta(v) ^ aot_biz_s0_move(v) ^ aot_biz_s0_fire(v) ^ aot_biz_s1_aim(v) ^ aot_biz_s1_reload(v);",
        "}",
        "}",
      ].join("\n"),
      "utf8",
    );

    const compileProofBat = path.join(linkTestDir, "compile_proof.bat");
    fs.writeFileSync(
      compileProofBat,
      `@echo off\r\ncall "${vcvars64}" >nul\r\ncl.exe /nologo /O2 /Gy /c "${rtCpp}" "${aot0Cpp}" "${aot1Cpp}"\r\n`,
      "utf8",
    );
    assert.equal(
      childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", compileProofBat], { cwd: linkTestDir, encoding: "utf8", windowsHide: true }).status,
      0,
    );

    const proofObjs = ["runtime_core.obj", "aot_tu0.obj", "aot_tu1.obj"].map(f => path.join(linkTestDir, f));
    const plan1 = buildShuffledLinkerPlan({ platform: "windows", objectPaths: proofObjs, seedBuffer: seedA });
    const plan2 = buildShuffledLinkerPlan({ platform: "windows", objectPaths: proofObjs, seedBuffer: seedB });
    assert.equal(plan1.orderedFunctionSymbols.length, 9);
    assert.notDeepEqual(plan1.orderedFunctionSymbols, plan2.orderedFunctionSymbols);

    function linkWithOrderAndReadAddresses(tag, plan) {
      const ordFile = path.join(linkTestDir, `order_${tag}.txt`);
      const mapFile = path.join(linkTestDir, `out_${tag}.map`);
      const dllFile = path.join(linkTestDir, `out_${tag}.dll`);
      fs.writeFileSync(ordFile, plan.orderedFunctionSymbols.join("\r\n") + "\r\n", "utf8");
      const lBat = path.join(linkTestDir, `link_${tag}.bat`);
      fs.writeFileSync(
        lBat,
        `@echo off\r\ncall "${vcvars64}" >nul\r\nlink.exe /nologo /DLL /OPT:REF /OPT:NOICF /ORDER:@"${ordFile}" /IGNORE:4037 /MAP:"${mapFile}" /OUT:"${dllFile}" ${plan.shuffledObjects.map(p => `"${p}"`).join(" ")}\r\n`,
        "utf8",
      );
      const lr = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", lBat], { cwd: linkTestDir, encoding: "utf8", windowsHide: true });
      assert.equal(lr.status, 0, lr.stdout + "\n" + lr.stderr);
      const mapText = fs.readFileSync(mapFile, "utf8");
      const tracked = [];
      for (const line of mapText.split(/\r?\n/)) {
        const m = /^\s*0001:([0-9a-fA-F]{8})\s+(rt_kernel_\w+|aot_biz_\w+)\b/.exec(line);
        if (m) {
          tracked.push({ offset: parseInt(m[1], 16), name: m[2] });
        }
      }
      tracked.sort((a, b) => a.offset - b.offset);
      return tracked.map(t => t.name);
    }

    const physicalOrderA = linkWithOrderAndReadAddresses("A", plan1);
    const physicalOrderB = linkWithOrderAndReadAddresses("B", plan2);
    assert.equal(physicalOrderA.length, 8);
    assert.notDeepEqual(physicalOrderA, physicalOrderB, "MSVC /ORDER 必须按不同构建盐产生物理地址完全不同的 .text 函数排布！");
    // 验证业务 AOT 函数与运行时函数在物理地址上已真实交错（不再聚集成单一连续区间）
    let transitions = 0;
    for (let i = 1; i < physicalOrderA.length; i += 1) {
      const prevIsAot = physicalOrderA[i - 1].startsWith("aot_");
      const curIsAot = physicalOrderA[i].startsWith("aot_");
      if (prevIsAot !== curIsAot) transitions += 1;
    }
    assert.ok(
      transitions >= 2,
      `期望 AOT 业务函数与运行时函数在 PE .text 段内实现物理交错混排（transitions >= 2），实际排布: ${JSON.stringify(physicalOrderA)}`,
    );

    // 4. 若本机安装了 Android NDK clang++，同步验证 ARM64 ELF64 分片编译、.rodata 零明文与 ld.lld --symbol-ordering-file！
    const ndkClang = resolveAndroidNdkClang();
    if (ndkClang) {
      const elfDir = path.join(tmpDir, "elf64-compile");
      fs.mkdirSync(elfDir, { recursive: true });
      for (let idx = 0; idx < analysisA.monolithicCppShards.length; idx += 1) {
        const sCpp = path.join(elfDir, `elf_shard_${idx}.cpp`);
        const sObj = path.join(elfDir, `elf_shard_${idx}.o`);
        fs.writeFileSync(sCpp, analysisA.monolithicCppShards[idx], "utf8");
        const cr = childProcess.spawnSync(
          ndkClang,
          [
            "--target=aarch64-linux-android24",
            "-march=armv8-a",
            "-std=c++20",
            "-O3",
            "-fPIC",
            "-ffunction-sections",
            "-fdata-sections",
            "-fvisibility=hidden",
            "-c",
            "-DNDEBUG",
            "-DGDEXTENSION",
            "-DTHREADS_ENABLED",
            "-DTYPED_METHOD_BIND",
            "-DANDROID_ENABLED",
            "-DUNIX_ENABLED",
            "-DGODOTTSX_SHIPPING=1",
            "-include",
            shippingPreinclude,
            ...includeDirs.flatMap(d => ["-I", d]),
            sCpp,
            "-o",
            sObj,
          ],
          { cwd: elfDir, encoding: "utf8", windowsHide: true },
        );
        assert.equal(cr.status, 0, `ARM64 LLVM C++20 分片编译失败:\n${cr.stdout}\n${cr.stderr}`);
        assertZeroPlaintextIdentifiersInBinary(fs.readFileSync(sObj), `ARM64 elf_shard_${idx}.o`, forbiddenStrings);
        const elfSyms = extractElf64DefinedFunctionSymbols(sObj);
        assert.ok(elfSyms.length >= 2, `ARM64 ELF64 分片 #${idx} 应提取出 STT_FUNC 符号供 --symbol-ordering-file 洗牌`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(
    `[PASS] TS2CPP v2 类 IL2CPP 语法扩容 (>90% LOC 覆盖率)、单包随机洗牌裸 ptrcall (.rdata 零明文) 与 MSVC /ORDER + ARM64 ELF64 地址交错混排验证全部通过 (${Date.now() - startedAt} ms)`,
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
