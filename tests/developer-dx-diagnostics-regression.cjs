#!/usr/bin/env node
"use strict";

// 开发者体验（DX）与常见新手错误诊断回归测试：
// 1. 脚本元数据报错保留精确错误码（godottsx_*），同时附带文件路径、行号与修复提示；
// 2. godottsx bundle 对普通无装饰器工具 .ts 模块保持正常跳过，但对含 @gdclass / @gdexport 的语法错误、漏写 export、重复 @gdclass 类名立即在打包期拦截；
// 3. godottsx doctor 保持既有 JSON ready / projectChecks 布尔契约不变，同时输出 bundleStatus（未打包 / .ts 晚于 bundle）与 hints 修复指引，并支持 --pretty 终端可读输出；
// 4. GodotBehaviour.listenSignal 在目标节点为 null / undefined 时抛出包含组件类名与信号名的明确 TypeError，避免 @gdnode 路径写错后静默失效。

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const cliPath = path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs");
const { parseGodotTSXScriptMetadata } = require(
  path.join(root, "tools", "godottsx-script-metadata", "parse-godottsx-script-metadata.cjs"),
);

function runCli(args, cwd = root) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    timeout: 60000,
  });
}

async function main() {
  // 1. 元数据错误码 + 文件行号 + 修复指引校验
  assert.throws(
    () =>
      parseGodotTSXScriptMetadata(
        [
          'import { GodotBehaviour, gdclass, gdexport } from "godottsx/godot";',
          '@gdclass("Player")',
          "export class Player extends GodotBehaviour {",
          '  @gdexport("float")',
          "}",
        ].join("\n"),
        { filePath: "scripts/Player.ts" },
      ),
    (err) => {
      assert.match(err.message, /^godottsx_exports_invalid \(scripts\/Player\.ts:4\):/);
      assert.match(err.message, /@gdexport/);
      return true;
    },
  );

  assert.throws(
    () =>
      parseGodotTSXScriptMetadata(
        [
          '@gdclass("Enemy")',
          "class Enemy {",
          "  _ready() {}",
          "}",
        ].join("\n"),
        { filePath: "scripts/Enemy.ts" },
      ),
    (err) => {
      assert.match(err.message, /^godottsx_class_missing \(scripts\/Enemy\.ts:2\):/);
      assert.match(err.message, /export class Enemy/);
      return true;
    },
  );

  // 2. bundle 打包期拦截错误组件、放行工具模块、拦截重复 @gdclass 类名，以及 doctor 陈旧 bundle 诊断
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-dx-diag-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "project.godot"),
      '[gd_resource]\nconfig_version=5\n\n[application]\nconfig/name="DxProbe"\n',
      "utf8",
    );
    fs.mkdirSync(path.join(tmpDir, "scripts"), { recursive: true });
    // 普通工具模块（甚至注释里提到 @gdclass）不应触发报错
    fs.writeFileSync(
      path.join(tmpDir, "scripts", "math-helper.ts"),
      [
        "// 辅助函数模块，不是 @gdclass 组件",
        "export function clampVal(v: number, lo: number, hi: number): number {",
        "  return Math.max(lo, Math.min(hi, v));",
        "}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "scripts", "Hero.ts"),
      [
        'import { GodotBehaviour, gdclass, gdexport } from "godottsx/godot";',
        'import { clampVal } from "./math-helper";',
        '@gdclass("Hero")',
        "export class Hero extends GodotBehaviour {",
        '  @gdexport("float") speed = 120;',
        "  _ready(): void {",
        "    void clampVal(this.speed, 0, 500);",
        "  }",
        "}",
      ].join("\n"),
      "utf8",
    );

    // 未打包前 doctor 应指出 missing_bundle 并给出 bundle 指引
    const preBundleDocRes = runCli(["doctor", "--project", tmpDir]);
    assert.equal(preBundleDocRes.status, 0, preBundleDocRes.stderr);
    const preBundleDoc = JSON.parse(preBundleDocRes.stdout);
    assert.equal(preBundleDoc.bundleStatus.stale, true);
    assert.equal(preBundleDoc.bundleStatus.staleReason, "missing_bundle");
    assert.equal(preBundleDoc.bundleStatus.tsScriptCount, 2);
    assert.ok(
      preBundleDoc.hints.some((h) => h.includes("godottsx bundle")),
      `doctor hints 应提示先执行 godottsx bundle：${JSON.stringify(preBundleDoc.hints)}`,
    );

    // --pretty 可读诊断输出
    const prettyRes = runCli(["doctor", "--project", tmpDir, "--pretty"]);
    assert.equal(prettyRes.status, 0, prettyRes.stderr);
    assert.match(prettyRes.stdout, /GodotTSX Doctor/);
    assert.match(prettyRes.stdout, /\[STALE\] bundleFreshness/);
    assert.match(prettyRes.stdout, /Recommended Actions:/);

    // 正常 bundle 应通过且包含工具模块 + Hero 组件
    const okBundle = runCli(["bundle", "--project", tmpDir]);
    assert.equal(okBundle.status, 0, `正常工程 bundle 失败：\n${okBundle.stdout}\n${okBundle.stderr}`);
    const okBundleJson = JSON.parse(okBundle.stdout);
    assert.deepEqual(okBundleJson.scripts, ["Hero"]);

    // 打包后 doctor 的 bundleStatus.stale 应变为 false
    const freshDoc = JSON.parse(runCli(["doctor", "--project", tmpDir]).stdout);
    assert.equal(freshDoc.bundleStatus.stale, false);
    assert.equal(freshDoc.bundleStatus.manifestExists, true);

    // 修改 .ts 文件时间戳晚于 godottsx.bundle.json 后，doctor 应检出 ts_newer_than_bundle
    const futureTime = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(tmpDir, "scripts", "Hero.ts"), futureTime, futureTime);
    const staleDoc = JSON.parse(runCli(["doctor", "--project", tmpDir]).stdout);
    assert.equal(staleDoc.bundleStatus.stale, true);
    assert.equal(staleDoc.bundleStatus.staleReason, "ts_newer_than_bundle");
    assert.deepEqual(staleDoc.bundleStatus.staleFiles, ["scripts/Hero.ts"]);

    // 2a. 漏写 export 的 @gdclass 组件在 bundle 期必须立即报错而非静默丢失
    const brokenNoExport = path.join(tmpDir, "scripts", "ForgotExport.ts");
    fs.writeFileSync(
      brokenNoExport,
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        '@gdclass("ForgotExport")',
        "class ForgotExport extends GodotBehaviour {}",
      ].join("\n"),
      "utf8",
    );
    const noExportRes = runCli(["bundle", "--project", tmpDir]);
    assert.notEqual(noExportRes.status, 0, "漏写 export 的 @gdclass 组件在 bundle 时应报错拦截");
    assert.match(`${noExportRes.stdout}\n${noExportRes.stderr}`, /godottsx_class_missing.*ForgotExport\.ts/);
    fs.rmSync(brokenNoExport, { force: true });

    // 2b. 重复 @gdclass 类名冲突在 bundle 期（增量与 --release）均必须报错拦截
    const dupPath = path.join(tmpDir, "scripts", "HeroCopy.ts");
    fs.writeFileSync(
      dupPath,
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        '@gdclass("Hero")',
        "export class HeroCopy extends GodotBehaviour {}",
      ].join("\n"),
      "utf8",
    );
    const dupDevRes = runCli(["bundle", "--project", tmpDir]);
    assert.notEqual(dupDevRes.status, 0, "重复 @gdclass 类名在 dev bundle 时应报错拦截");
    assert.match(`${dupDevRes.stdout}\n${dupDevRes.stderr}`, /godottsx_duplicate_class_name.*Hero/);

    const dupRelRes = runCli(["bundle", "--release", "--project", tmpDir]);
    assert.notEqual(dupRelRes.status, 0, "重复 @gdclass 类名在 release bundle 时应报错拦截");
    assert.match(`${dupRelRes.stdout}\n${dupRelRes.stderr}`, /godottsx_duplicate_class_name.*Hero/);
    fs.rmSync(dupPath, { force: true });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. GodotBehaviour.listenSignal(null, ...) 明确报错校验
  const sdk = await import("../dist/js-core/index.js");
  class SampleHud extends sdk.GodotBehaviour {
    bindMissingButton() {
      return this.listenSignal(null, "pressed", () => {});
    }
  }
  const hud = new SampleHud(
    {},
    { now: () => 0, setTimeout: () => 0, clearTimeout: () => {}, recordEvent: () => {} },
  );
  assert.throws(
    () => hud.bindMissingButton(),
    (err) => {
      assert.ok(err instanceof TypeError);
      assert.match(err.message, /SampleHud\.listenSignal\("pressed"\)/);
      assert.match(err.message, /@gdnode/);
      return true;
    },
  );

  console.log("[PASS] Developer DX & beginner error diagnostics regression passed.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
