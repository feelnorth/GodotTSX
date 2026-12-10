"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { runBundleOnce, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { installWindowsEmbeddedRuntime, listPckEntries, validatePackedRuntime } = require("./helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..");
const demo = path.join(root, "godot-js-bridge-demo");
const scene = "scenes/basketball/basketball_demo.tscn";
const extension = "addons/godottsx_runtime/godottsx_runtime.gdextension";

// 旁观真实场景的物理信号，出手始终调用游戏处理鼠标松开时使用的 shootBall(power)。
function prepareProject(source, project) {
  for (const file of ["project.godot", "icon.svg", "icon.svg.import", "assets/basketball",
    "scenes/basketball", "scripts/ts/BasketballGameManager.ts", "scripts/ts/BasketballBall.ts", extension]) {
    const target = path.join(project, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(path.join(source, file), target, { recursive: true });
  }
  const config = path.join(project, "project.godot");
  assert.ok(fs.readFileSync(config, "utf8").includes("res://" + scene));
  fs.appendFileSync(config, '\n[autoload]\nScoreObserver="*res://score_observer.gd"\n');
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + extension + "\n");
  if (fs.existsSync(path.join(demo, ".godot/imported"))) {
    fs.cpSync(path.join(demo, ".godot/imported"), path.join(project, ".godot/imported"), { recursive: true });
  }
  fs.copyFileSync(path.join(__dirname, "helpers/basketball-score-observer.gd"), path.join(project, "score_observer.gd"));
}

function launch(exe, cwd, args) {
  const result = spawnSync(exe, args, { cwd, windowsHide: true, timeout: 150000, encoding: "utf8" });
  if (result.error) throw result.error;
  const log = result.stdout + "\n" + result.stderr;
  assert.equal(result.status, 0, log);
  return log;
}

function play(exe, cwd, fps) {
  return launch(exe, cwd, ["--headless", "--fixed-fps", String(fps), "--quit-after", String(fps * 50)]);
}

async function verify() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "gdtsx-court-"));
  const project = path.join(folder, "project");
  const editor = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost().commonHost.realPath;
  const template = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs").inspectOfficialWindowsTemplate();
  try {
    prepareProject(demo, project);
    fs.copyFileSync(path.join(demo, "export_presets.cfg"), path.join(project, "export_presets.cfg"));
    execFileSync(process.execPath, [path.join(root, "tools/godot-native-js-resources/build-godot-native-js-resources.cjs"),
      "--out", path.join(project, "native-js/basketball")], { cwd: root, stdio: "pipe" });
    syncBinariesAndEditor(project, "compact");
    launch(editor, project, ["--headless", "--editor", "--import"]);
    await runBundleOnce(project, { profile: "compact", sourcemap: true, silent: true });
    for (const mode of ["dev", "Windows Embedded JS"]) {
      let cwd = project, exe = editor;
      if (mode === "Windows Embedded JS") {
        cwd = path.join(project, "build/windows-embedded-js");
        fs.mkdirSync(cwd, { recursive: true });
        exe = path.join(cwd, "GodotTSX.exe");
        const exportLog = launch(editor, project, ["--headless", "--path", project, "--export-release", mode, exe]);
        assert.doesNotMatch(exportLog, /SCRIPT ERROR|ERROR:/, exportLog);
        const selected = installWindowsEmbeddedRuntime(project, cwd);
        validatePackedRuntime(listPckEntries(path.join(cwd, "GodotTSX.pck")), selected);
        console.log("Official Windows export template SHA256:", template.commonHost.sha256);
      }
      for (const fps of [30, 120]) {
        const log = play(exe, cwd, fps);
        assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/, log);
        assert.deepEqual([...log.matchAll(/^THROW=(\d+)/gm)].map(m => Number(m[1])), [1, 2, 3, 4], log);
        const entries = [...log.matchAll(/^ENTER=(\w+)\/basketball_ball_(\d+)/gm)].map(m => [m[1], Number(m[2])]);
        assert.deepEqual([...new Set(entries.map(([, shot]) => shot))], [1, 2, 3], log);
        for (const shot of [1, 2, 3]) {
          const areas = entries.filter(([, ball]) => ball === shot).map(([area]) => area);
          // 已结算的球仍可再次进入碰撞区域。验收每球首次穿越顺序，并在下面核对全部计分事件。
          assert.deepEqual([...new Set(areas)], ["PrescoreTrigger", "ScoredTrigger"], log);
        }
        const scores = [...log.matchAll(/^\[TS\] basketball-ts-score-recorded (.+)$/gm)]
          .map(m => JSON.parse(m[1])).map(({ ball, score }) => [ball.name, score]);
        assert.deepEqual(scores, [["basketball_ball_1", 1], ["basketball_ball_2", 2], ["basketball_ball_3", 3]], log);
        assert.match(log, /^SETTLED=4/m, log);
        assert.ok(log.lastIndexOf("[TS] basketball-ts-score-recorded ") < log.indexOf("THROW=4"), log);
        console.log("[PASS]", mode, fps, "fps, scores 1, 2, 3");
      }
    }
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

module.exports = { prepareProject, play };
if (require.main === module) verify().catch(error => { console.error(error); process.exitCode = 1; });
