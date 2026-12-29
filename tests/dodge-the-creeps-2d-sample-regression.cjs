#!/usr/bin/env node
"use strict";

// 2D 示例《Dodge the Creeps (2D)》端到端回归测试：
// 1. 静态纯净度与 strict TypeScript 类型检查（跨平台 Linux / Docker CI 均执行）：校验零外部二进制、零 .gd 脚本、strict tsc 通过；
// 2. 官方 Godot 4.6.2 headless 玩法闭环验证（本地存在 Godot 与运行时 DLL 时执行）：
//    godottsx init -> bundle -> 启动 Main.tscn -> 校验 HUD 开局信号、Player 键盘移动与边界限制、计分递增、刷怪与压测波次、受击结束与重新开局。

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");

const root = path.resolve(__dirname, "..");
const sampleDir = path.join(root, "sample-game", "dodge-the-creeps-2d");
const cliPath = path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs");

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if ([".godot", "addons", "libs", "bundle", "build", "node_modules"].includes(ent.name)) continue;
      walkFiles(full, out);
    } else if (ent.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function runCommand(cmd, args, cwd) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function main() {
  // 1. 静态纯净度校验：零 .gd 脚本、零外部二进制图片/音频/字体
  assert.ok(fs.existsSync(sampleDir), `缺少 2D 示例目录：${sampleDir}`);
  const allowedExts = new Set([".godot", ".tscn", ".ts", ".md"]);
  const allFiles = walkFiles(sampleDir);
  assert.ok(allFiles.length >= 10, `2D 示例文件数量异常：${allFiles.length}`);
  for (const abs of allFiles) {
    const rel = path.relative(sampleDir, abs).replace(/\\/g, "/");
    const ext = path.extname(rel).toLowerCase();
    assert.equal(rel.endsWith(".gd"), false, `2D TS 示例不得包含 .gd 脚本：${rel}`);
    assert.ok(allowedExts.has(ext), `2D 示例应保持纯文本零外部二进制资产，发现非预期文件：${rel}`);
  }

  for (const [tscnName, expectedTs] of [
    ["Main.tscn", "res://scripts/Main.ts"],
    ["Player.tscn", "res://scripts/Player.ts"],
    ["Mob.tscn", "res://scripts/Mob.ts"],
    ["Hud.tscn", "res://scripts/Hud.ts"],
  ]) {
    const text = fs.readFileSync(path.join(sampleDir, tscnName), "utf8");
    assert.ok(text.includes(expectedTs), `${tscnName} 应挂载 ${expectedTs}`);
    assert.equal(/\.gd"/.test(text), false, `${tscnName} 不得引用 .gd 脚本`);
  }

  // 2. 严格 TypeScript 类型检查（跨平台 CI 均执行）
  const sdkEntry = fs.existsSync(path.join(root, "dist", "js-core", "index.d.ts"))
    ? path.join(root, "dist", "js-core", "index.d.ts")
    : path.join(root, "js-core", "index.ts");

  const tscTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-dodge2d-tsc-"));
  try {
    const tscConfigPath = path.join(tscTmpDir, "tsconfig.json");
    const relScripts = path.relative(tscTmpDir, path.join(sampleDir, "scripts")).replace(/\\/g, "/");
    const relSdk = path.relative(tscTmpDir, sdkEntry).replace(/\\/g, "/");
    fs.writeFileSync(
      tscConfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2020",
            module: "CommonJS",
            moduleResolution: "Node",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            experimentalDecorators: true,
            baseUrl: ".",
            paths: {
              "godottsx/godot": [relSdk],
            },
          },
          include: [`${relScripts}/**/*.ts`],
        },
        null,
        2,
      ),
      "utf8",
    );
    const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
    const tscRes = runCommand(process.execPath, [tscBin, "-p", tscConfigPath], tscTmpDir);
    assert.equal(tscRes.status, 0, `Dodge the Creeps (2D) TS 严格类型检查失败：\n${tscRes.stdout}\n${tscRes.stderr}`);
  } finally {
    fs.rmSync(tscTmpDir, { recursive: true, force: true });
  }

  // 3. 官方 Godot 4.6.2 headless 完整 2D 玩法闭环验证
  let host = null;
  try {
    host = inspectCurrentValidationHost().commonHost.realPath;
  } catch {
    host = null;
  }
  const hasWinDll = fs.existsSync(
    path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll"),
  );
  if (!host || !fs.existsSync(host) || !hasWinDll) {
    console.log("[SKIP] Godot 4.6.2 headless live 2D gameplay probe (Godot or runtime DLL not present on this CI runner).");
    console.log("[PASS] Dodge the Creeps (2D) 静态纯净度与严格 TypeScript 类型门禁通过。");
    return;
  }

  const runStageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-dodge2d-e2e-"));
  fs.cpSync(sampleDir, runStageDir, {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      return ![".godot", "addons", "libs", "bundle", "build", "node_modules"].includes(base);
    },
  });

  try {
    const initRes = runCommand(process.execPath, [cliPath, "init", "--project", runStageDir, "--profile", "compact"], root);
    assert.equal(initRes.status, 0, `godottsx init 失败：\n${initRes.stdout}\n${initRes.stderr}`);

    const bundleRes = runCommand(process.execPath, [cliPath, "bundle", "--project", runStageDir], root);
    assert.equal(bundleRes.status, 0, `godottsx bundle 失败：\n${bundleRes.stdout}\n${bundleRes.stderr}`);

    fs.mkdirSync(path.join(runStageDir, ".godot"), { recursive: true });
    fs.writeFileSync(
      path.join(runStageDir, ".godot", "extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );

    const importLaunch = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--editor", "--import", "--path", runStageDir],
      cwd: runStageDir,
    });
    const importRes = spawnSync(importLaunch.executable, importLaunch.args, {
      cwd: importLaunch.cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout: 120000,
    });
    const importOut = `${importRes.stdout || ""}\n${importRes.stderr || ""}`;
    assert.equal(importRes.status, 0, `Godot --import 失败：\n${importOut}`);
    assert.doesNotMatch(importOut, /godottsx_class_missing|Bug in ResourceLoader/i, `Godot --import 不得出现脚本扫描错误：\n${importOut}`);

    const probeScript = path.join(runStageDir, "_e2e_verify_dodge2d.gd");
    fs.writeFileSync(
      probeScript,
      [
        "extends SceneTree",
        "var _phase := 0",
        "var _ticks := 0",
        "var _main: Node = null",
        "func _init() -> void:",
        '\tvar packed: PackedScene = load("res://Main.tscn")',
        '\tassert(packed != null, "Failed to load Main.tscn")',
        "\t_main = packed.instantiate()",
        "\troot.add_child(_main)",
        "\tcurrent_scene = _main",
        "func _process(_delta: float) -> bool:",
        "\t_ticks += 1",
        "\tif _phase == 0 and _ticks >= 3:",
        '\t\tvar hud: CanvasLayer = _main.get_node("HUD")',
        '\t\tvar start_btn: Button = hud.get_node("StartButton")',
        '\t\tvar player: Area2D = _main.get_node("Player")',
        '\t\tassert(start_btn.visible == true, "StartButton should be visible before game starts")',
        '\t\tassert(player.visible == false, "Player should start hidden before Start")',
        '\t\thud.call("triggerStart")',
        '\t\tassert(start_btn.visible == false, "StartButton should hide after triggerStart")',
        '\t\tassert(player.visible == true, "Player should become visible on newGame")',
        '\t\tvar start_timer: Timer = _main.get_node("StartTimer")',
        "\t\tstart_timer.stop()",
        '\t\t_main.call("onStartTimerTimeout")',
        '\t\tvar mob_timer: Timer = _main.get_node("MobTimer")',
        "\t\tmob_timer.stop()",
        '\t\tvar score_timer: Timer = _main.get_node("ScoreTimer")',
        "\t\tscore_timer.stop()",
        '\t\tInput.action_press("move_right")',
        '\t\tInput.action_press("move_up")',
        "\t\t_phase = 1",
        "\t\treturn false",
        "\tif _phase == 1 and _ticks >= 9:",
        '\t\tInput.action_release("move_right")',
        '\t\tInput.action_release("move_up")',
        '\t\tvar player: Area2D = _main.get_node("Player")',
        '\t\tassert(player.position.x > 245.0, "Player should move right on move_right input, got x=" + str(player.position.x))',
        '\t\tassert(player.position.y < 445.0, "Player should move up on move_up input, got y=" + str(player.position.y))',
        '\t\t_main.call("onScoreTimerTimeout")',
        '\t\t_main.call("onScoreTimerTimeout")',
        '\t\tvar score_lbl: Label = _main.get_node("HUD/ScoreLabel")',
        '\t\tassert(score_lbl.text == "2", "ScoreLabel should update to 2, got " + String(score_lbl.text))',
        '\t\tassert(int(_main.call("getScore")) == 2, "Main.getScore() should be 2")',
        '\t\tvar spawned := int(_main.call("spawnStressWave", 6))',
        '\t\tassert(spawned == 6, "spawnStressWave(6) should spawn 6 mobs")',
        '\t\tvar mobs := get_nodes_in_group("mobs")',
        '\t\tassert(mobs.size() == 6, "Expected 6 live mobs in group mobs, got " + str(mobs.size()))',
        '\t\tvar first_mob := mobs[0] as RigidBody2D',
        '\t\tassert(first_mob.linear_velocity.length() >= 145.0, "Mob velocity should be >= 150, got " + str(first_mob.linear_velocity.length()))',
        '\t\tplayer.call("triggerHit")',
        '\t\tassert(player.visible == false, "Player should hide after hit")',
        '\t\tvar msg_lbl: Label = _main.get_node("HUD/Message")',
        '\t\tassert(msg_lbl.text == "Game Over", "HUD Message should show Game Over after hit, got " + String(msg_lbl.text))',
        '\t\tvar hud: CanvasLayer = _main.get_node("HUD")',
        '\t\thud.call("showGameOverImmediate")',
        '\t\thud.call("triggerStart")',
        "\t\t_phase = 2",
        "\t\treturn false",
        "\tif _phase == 2 and _ticks >= 12:",
        '\t\tvar score_lbl2: Label = _main.get_node("HUD/ScoreLabel")',
        '\t\tassert(score_lbl2.text == "0", "Restarting game should reset score to 0")',
        '\t\tvar mobs_after := get_nodes_in_group("mobs")',
        '\t\tassert(mobs_after.size() == 0, "Restarting game should free previous mobs, remaining=" + str(mobs_after.size()))',
        '\t\tprint("DODGE_2D_E2E_ALL_PASSED")',
        "\t\tquit(0)",
        "\t\treturn true",
        "\tif _ticks > 180:",
        '\t\tpush_error("DODGE_2D_E2E_TIMEOUT phase=" + str(_phase))',
        "\t\tquit(2)",
        "\t\treturn true",
        "\treturn false",
        "",
      ].join("\n"),
      "utf8",
    );

    const runLaunch = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", runStageDir, "--script", "res://_e2e_verify_dodge2d.gd"],
      cwd: runStageDir,
    });
    const runRes = spawnSync(runLaunch.executable, runLaunch.args, {
      cwd: runLaunch.cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout: 120000,
    });
    const runOut = `${runRes.stdout || ""}\n${runRes.stderr || ""}`;
    assert.equal(runRes.status, 0, `Dodge the Creeps (2D) 无头玩法验证失败（exit=${runRes.status}）：\n${runOut}`);
    assert.match(runOut, /DODGE_2D_E2E_ALL_PASSED/, `未观察到完整 2D 闭环通过标记：\n${runOut}`);
    assert.doesNotMatch(runOut, /SCRIPT ERROR:|USER SCRIPT ERROR:/i, `运行日志不得出现脚本错误：\n${runOut}`);

    console.log("[PASS] Dodge the Creeps (2D) 无头真机玩法闭环验证通过。");
  } finally {
    fs.rmSync(runStageDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
