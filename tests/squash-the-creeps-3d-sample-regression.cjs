#!/usr/bin/env node
"use strict";

// 官方 MIT 示例《Squash the Creeps (3D)》GodotTSX 1:1 移植端到端回归测试：
// 1. 静态合规门禁（跨平台 CI 均执行）：校验 MIT 许可证署名、零 .gd 胶水、零第三方遗留路径、strict TypeScript 类型检查；
// 2. 官方 Godot 4.6.2 headless 真机验收（本地已装运行时与 Godot 时执行）：
//    godottsx init -> bundle -> 启动 Main.tscn -> 校验 4 个 @gdclass 组件挂载、刷怪、踩怪得分信号闭环、压测波次与死亡重试界面。

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");

const root = path.resolve(__dirname, "..");
const sampleDir = path.join(root, "sample-game", "squash-the-creeps-3d");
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
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return res;
}

async function main() {
  // 1. 静态合规、MIT 署名与零 .gd / 零遗留路径校验
  assert.ok(fs.existsSync(sampleDir), `缺少示例目录：${sampleDir}`);
  const licPath = path.join(sampleDir, "THIRD_PARTY_GODOT_DEMO_LICENSE.md");
  assert.ok(fs.existsSync(licPath), "缺少官方 MIT 资产许可证声明文件");
  assert.match(fs.readFileSync(licPath, "utf8"), /Permission is hereby granted, free of charge/i);

  const allFiles = walkFiles(sampleDir);
  for (const abs of allFiles) {
    const rel = path.relative(sampleDir, abs).replace(/\\/g, "/");
    assert.equal(rel.endsWith(".gd"), false, `TS 旗舰示例不得残留 .gd 脚本：${rel}`);
    assert.equal(/zombieyang|puerts|basketball_court/i.test(rel), false, `示例路径不得包含第三方遗留词：${rel}`);
  }

  for (const [tscnName, expectedTs] of [
    ["Main.tscn", "res://scripts/Main.ts"],
    ["Player.tscn", "res://scripts/Player.ts"],
    ["Mob.tscn", "res://scripts/Mob.ts"],
  ]) {
    const text = fs.readFileSync(path.join(sampleDir, tscnName), "utf8");
    assert.ok(text.includes(expectedTs), `${tscnName} 应挂载 ${expectedTs}`);
    assert.equal(/\.gd"/.test(text), false, `${tscnName} 不得仍引用 .gd 脚本`);
  }

  // 2. 严格 TypeScript 类型检查（不依赖 Godot 二进制，在 GitHub Actions Linux CI 也可执行）
  const sdkEntry = fs.existsSync(path.join(root, "dist", "js-core", "index.d.ts"))
    ? path.join(root, "dist", "js-core", "index.d.ts")
    : path.join(root, "js-core", "index.ts");

  const tscTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-squash-tsc-"));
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
    assert.equal(tscRes.status, 0, `Squash the Creeps TS 严格类型检查失败：\n${tscRes.stdout}\n${tscRes.stderr}`);
  } finally {
    fs.rmSync(tscTmpDir, { recursive: true, force: true });
  }

  // 3. 官方 Godot 4.6.2 headless 完整真机玩法闭环验证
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
    console.log("[SKIP] Godot 4.6.2 headless live gameplay probe (Godot or runtime DLL not present on this CI runner).");
    console.log("[PASS] Squash the Creeps (3D) 静态 MIT 合规与严格 TypeScript 类型门禁通过！");
    return;
  }

  const runStageDir = path.join(root, `.generated-checks/squash-3d-e2e-${process.pid}-${Date.now()}`);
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
    assert.ok(fs.existsSync(path.join(runStageDir, "libs", "godottsx", ".gdignore")), "godottsx init 应生成 libs/godottsx/.gdignore 防止编辑器误扫 .d.ts/.js");

    const bundleRes = runCommand(process.execPath, [cliPath, "bundle", "--project", runStageDir], root);
    assert.equal(bundleRes.status, 0, `godottsx bundle 失败：\n${bundleRes.stdout}\n${bundleRes.stderr}`);
    assert.ok(fs.existsSync(path.join(runStageDir, "bundle", ".gdignore")), "godottsx bundle 应生成 bundle/.gdignore 防止编辑器后台误扫编译产物");

    // 注册 GDExtension 并执行 Godot 4.6.2 无头资源导入（导入 player.glb / mob.glb / 音频 / 字体与 UID 缓存）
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
    assert.doesNotMatch(importOut, /godottsx_class_missing|Bug in ResourceLoader/i, `Godot --import 不得出现脚本误扫错误：\n${importOut}`);

    // 写入无头验收脚本：真正加载 res://Main.tscn 并驱动完整玩法闭环
    const probeScript = path.join(runStageDir, "_e2e_verify_squash.gd");
    fs.writeFileSync(
      probeScript,
      [
        "extends SceneTree",
        "var _phase := 0",
        "var _ticks := 0",
        "var _main: Node = null",
        "var _mob: CharacterBody3D = null",
        "var _reloaded_checked := false",
        "func _init() -> void:",
        '\tvar packed: PackedScene = load("res://Main.tscn")',
        '\tassert(packed != null, "Failed to load Main.tscn")',
        "\t_main = packed.instantiate()",
        "\troot.add_child(_main)",
        "\tcurrent_scene = _main",
        "func _process(_delta: float) -> bool:",
        "\t_ticks += 1",
        "\tif _phase == 0 and _ticks >= 3:",
        '\t\tvar timer: Timer = _main.get_node("MobTimer")',
        "\t\ttimer.stop()",
        '\t\tvar retry: Control = _main.get_node("UserInterface/Retry")',
        '\t\tvar score_lbl: Label = _main.get_node("UserInterface/ScoreLabel")',
        '\t\tassert(retry != null and retry.visible == false, "Retry overlay should start hidden")',
        '\t\tassert(score_lbl != null and score_lbl.text == "Score: 0", "Initial score label mismatch: " + String(score_lbl.text))',
        '\t\t# 验证真实玩家移动 (WASD) 与跳跃 (Space) 及 Basis.lookingAt 转向',
        '\t\tInput.action_press("move_right")',
        '\t\tInput.action_press("jump")',
        '\t\t_main.call("spawnMob")',
        '\t\tvar mobs := get_nodes_in_group("mob")',
        '\t\tassert(mobs.size() >= 1, "spawnMob should create a Mob in group mob")',
        "\t\t_mob = mobs[mobs.size() - 1] as CharacterBody3D",
        '\t\tprint("PROBE_MOB pos=", _mob.position, " vel=", _mob.velocity, " len=", _mob.velocity.length())',
        '\t\tassert(_mob.position.length() >= 8.0, "Spawned mob should spawn on SpawnPath perimeter, got " + str(_mob.position))',
        '\t\tassert(_mob.velocity.length() >= 9.5, "Spawned mob should have forward speed >= 10, got " + str(_mob.velocity.length()))',
        "\t\t_phase = 1",
        "\t\treturn false",
        "\tif _phase == 1 and _ticks >= 8:",
        '\t\tInput.action_release("move_right")',
        '\t\tInput.action_release("jump")',
        '\t\tvar p_moved: CharacterBody3D = _main.get_node("Player")',
        '\t\tassert(p_moved.position.x > 0.2, "Player should move right on move_right input, got x=" + str(p_moved.position.x))',
        '\t\tassert(p_moved.position.y > 0.1, "Player should jump on jump input, got y=" + str(p_moved.position.y))',
        '\t\tassert(is_instance_valid(_mob), "Spawned mob should still be alive before squash")',
        '\t\t_mob.call("squash")',
        '\t\tvar score_lbl2: Label = _main.get_node("UserInterface/ScoreLabel")',
        '\t\tassert(score_lbl2.text == "Score: 1", "Squashing mob should emit squashed and update score to 1, got: " + String(score_lbl2.text))',
        '\t\tvar burst_created := int(_main.call("spawnStressWave", 5))',
        '\t\tassert(burst_created == 5, "spawnStressWave(5) should spawn 5 mobs")',
        '\t\tassert(int(_main.call("getSpawnedMobCount")) >= 6, "getSpawnedMobCount should be >= 6")',
        "\t\t_phase = 2",
        "\t\treturn false",
        "\tif _phase == 2 and _ticks >= 11:",
        '\t\tvar player: Node = _main.get_node("Player")',
        '\t\tassert(player != null, "Player node missing")',
        '\t\tvar timer_before: Timer = _main.get_node("MobTimer")',
        "\t\ttimer_before.start()",
        '\t\tplayer.call("die")',
        '\t\tvar retry2: Control = _main.get_node("UserInterface/Retry")',
        '\t\tvar timer_after: Timer = _main.get_node("MobTimer")',
        '\t\tassert(retry2.visible == true, "Player hit should reveal Retry overlay")',
        '\t\tassert(timer_after.is_stopped() == true, "Player hit should stop MobTimer")',
        "\t\t# 验证点击屏幕（InputEventMouseButton）能够通过 Main._input 真正重开场景",
        "\t\tvar click := InputEventMouseButton.new()",
        "\t\tclick.button_index = MOUSE_BUTTON_LEFT",
        "\t\tclick.pressed = true",
        "\t\tInput.parse_input_event(click)",
        "\t\t_phase = 3",
        "\t\treturn false",
        "\tif _phase == 3 and _ticks >= 16 and not _reloaded_checked:",
        "\t\t_reloaded_checked = true",
        '\t\tassert(current_scene != null and current_scene != _main, "Click on Retry screen should reload Main.tscn via Main._input")',
        '\t\tvar retry3: Control = current_scene.get_node("UserInterface/Retry")',
        '\t\tvar score3: Label = current_scene.get_node("UserInterface/ScoreLabel")',
        '\t\tassert(retry3.visible == false, "Reloaded scene should hide Retry overlay")',
        '\t\tassert(score3.text == "Score: 0", "Reloaded scene should reset ScoreLabel to Score: 0")',
        '\t\tprint("SQUASH_3D_GODOTTSX_E2E_OK")',
        "\t\tquit(0)",
        "\t\treturn true",
        "\treturn false",
        "",
      ].join("\n"),
      "utf8",
    );

    const launch = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--fixed-fps", "60", "--path", runStageDir, "--script", probeScript, "--quit-after", "120"],
      cwd: root,
    });
    const gdRes = spawnSync(launch.executable, launch.args, {
      cwd: launch.cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    const out = `${gdRes.stdout || ""}${gdRes.stderr || ""}`;
    assert.equal(gdRes.status, 0, out);
    assert.match(out, /SQUASH_3D_GODOTTSX_E2E_OK/, out);
    assert.doesNotMatch(out, /(?:^|\n)(?:SCRIPT ERROR:)|Leaked instance:/u, out);
  } finally {
    fs.rmSync(runStageDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  console.log("[PASS] Squash the Creeps (3D) 官方 MIT 示例 1:1 移植在 Godot 4.6.2 真机玩法闭环全量通过！");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
