"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");
const comparison = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const { buildGodotTSXRunnerCommand } = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const { installWindowsEmbeddedRuntime } = require("./helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..");
const base = path.join(root, ".generated-checks/v8-frame-dispatch");
const xperf = path.join(process.env["ProgramFiles(x86)"], "Windows Kits/10/Windows Performance Toolkit/xperf.exe");
const host = inspectCurrentValidationHost().commonHost;
const healthOnly = process.argv.includes("--health-only");
const output = fs.mkdtempSync(path.join(base, healthOnly ? "dispatch-health-" : "etw-"));
const profileDriver = `extends "res://driver.gd"

func barrier(tag: String) -> void:
	var prefix := OS.get_environment("E7_TRACE_PREFIX")
	var marker := FileAccess.open(prefix + "." + tag, FileAccess.WRITE)
	marker.store_string(str(OS.get_process_id()))
	marker.close()
	while not FileAccess.file_exists(prefix + "." + tag + "-resume"):
		OS.delay_msec(20)

func end_frame() -> void:
	if frame == 60:
		barrier("warm")
	elif frame == 100:
		barrier("done")
		get_tree().quit(0)
`;

async function profileRelease(profile) {
  const stage = path.join(base, "projects", profile + "-release");
  const project = path.join(stage, "project");
  const runtime = path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
  const runtimeSha256 = crypto.createHash("sha256").update(fs.readFileSync(runtime)).digest("hex");
  assert.equal(runtimeSha256, JSON.parse(fs.readFileSync(path.join(stage, "input.json"))).artifact);
  const dir = path.join(output, profile);
  fs.mkdirSync(dir);
  const marker = path.join(dir, "scene");
  const text = fs.readFileSync(path.join(project, "main.tscn"), "utf8");
  assert.ok(text.includes('path="res://driver.gd"'));
  fs.writeFileSync(path.join(project, "profile-frames.gd"), profileDriver);
  fs.writeFileSync(path.join(project, "profile-frames.tscn"), text.replace('path="res://driver.gd"', 'path="res://profile-frames.gd"'));
  const kernel = path.join(dir, "kernel.etl"), etl = path.join(dir, "cpu.etl");
  function trace(args, timeout = 60000) {
    const r = spawnSync(xperf, args, {encoding:"utf8", windowsHide:true, timeout});
    assert.ifError(r.error);
    assert.equal(r.status, 0, args.join(" ") + "\n" + (r.stdout || "") + (r.stderr || ""));
    return r.stdout || "";
  }
  const loggers = trace(["-loggers"]);
  assert.doesNotMatch(loggers, /NT Kernel Logger/i, "An existing kernel trace is active");
  const args = ["--headless", "--path", project, "res://profile-frames.tscn"];
  const child = spawn(host.realPath, args, {cwd:project, windowsHide:true, env:{...process.env,
    GODOTTSX_V8_FAST_API:"0", E7_TRACE_PREFIX:marker, V8_FRAME_NODES:"1000", V8_FRAME_LAYER:"empty", V8_FRAME_PILOT:"0"}});
  let log = "", spawnFailure;
  child.stdout.on("data", chunk => {log += chunk;});
  child.stderr.on("data", chunk => {log += chunk;});
  const closed = new Promise(resolve => {
    child.once("error", error => {spawnFailure = error; resolve(null);});
    child.once("close", resolve);
  });
  async function waitMarker(tag) {
    const file = marker + "." + tag, until = Date.now() + 180000;
    while (!fs.existsSync(file) || !fs.statSync(file).size) {
      assert.ifError(spawnFailure);
      assert.equal(child.exitCode, null, log);
      assert.ok(Date.now() < until, "ETW marker timeout: " + tag);
      await delay(50);
    }
    assert.equal(Number(fs.readFileSync(file, "utf8")), child.pid);
  }
  let ownsLogger = false;
  try {
    await waitMarker("warm");
    trace(["-on", "PROC_THREAD+LOADER+PROFILE", "-stackwalk", "Profile", "-f", kernel,
      "-BufferSize", "1024", "-MaxBuffers", "128", "-MaxFile", "128", "-FileMode", "Circular"]);
    ownsLogger = true;
    fs.writeFileSync(marker + ".warm-resume", "go");
    await waitMarker("done");
    trace(["-stop"]);
    ownsLogger = false;
    fs.writeFileSync(marker + ".done-resume", "end");
    assert.equal(await closed, 0, log);
    assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m);
    trace(["-merge", kernel, etl]);
    const evidence = {profile, mode:"editor-release", layer:"empty", nodes:1000, warmupFrames:60, profileFrames:40,
      pid:child.pid, hostSha256:host.sha256, runtimeSha256, args, etl};
    fs.writeFileSync(path.join(dir, "input.json"), JSON.stringify(evidence, null, 2) + "\n");
    console.log(JSON.stringify(evidence));
  } finally {
    try {
      if (ownsLogger) trace(["-stop"]);
    } finally {
      if (child.exitCode === null) child.kill();
      fs.writeFileSync(path.join(dir, "game.log"), log);
    }
  }
}

function checkDispatchHealth() {
  const stage = path.join(base, "projects/speed-release/project");
  const project = path.join(output, "project");
  fs.mkdirSync(project);
  for (const entry of fs.readdirSync(stage, { withFileTypes: true })) {
    if (entry.isFile()) fs.copyFileSync(path.join(stage, entry.name), path.join(project, entry.name));
    else if ([".godottsx", "addons", "bundle", "libs"].includes(entry.name)) {
      fs.cpSync(path.join(stage, entry.name), path.join(project, entry.name), { recursive: true, filter: file => {
        const relative = path.relative(stage, file).split(path.sep).join("/");
        return !relative.startsWith("addons/godottsx_runtime/bin/") ||
          /^addons\/godottsx_runtime\/bin\/windows(?:$|\/(?:debug|release)(?:\/|$))/.test(relative);
      } });
    }
  }
  fs.mkdirSync(path.join(project, ".godot"));
  for (const name of ["extension_list.cfg", "global_script_class_cache.cfg"]) {
    fs.copyFileSync(path.join(stage, ".godot", name), path.join(project, ".godot", name));
  }
  const gd = fs.readFileSync(path.join(project, "main.tscn"), "utf8");
  fs.writeFileSync(path.join(project, "health.tscn"), gd.replace('path="res://driver.gd"', 'path="res://dispatch-health.gd"'));
  fs.copyFileSync(path.join(__dirname, "fixtures/v8-query-benchmark/dispatch-health.gd"), path.join(project, "dispatch-health.gd"));
  const launch = fs.readFileSync(path.join(__dirname, "fixtures/v8-query-benchmark/launch-frame-scene.gd"), "utf8");
  fs.writeFileSync(path.join(project, "load-health.gd"), launch.replace("res://main.tscn", "res://health.tscn"));
  const config = fs.readFileSync(path.join(project, "project.godot"), "utf8")
    .replace('run/main_scene="res://main.tscn"', 'run/main_scene="res://health.tscn"');
  fs.writeFileSync(path.join(project, "project.godot"), config);
  const officialTemplate = inspectOfficialWindowsTemplate().commonHost;
  const game = path.join(output, "game");
  fs.mkdirSync(game);
  const exported = path.join(game, "Health.exe");
  fs.copyFileSync(path.join(base, "projects/speed-template/project/export_presets.cfg"), path.join(project, "export_presets.cfg"));
  for (const args of [["--editor", "--import"], ["--export-release", "Windows Embedded JS", exported]]) {
    const result = spawnSync(host.realPath, ["--headless", "--path", project, ...args], {
      cwd:project, windowsHide:true, encoding:"utf8", timeout:300000,
    });
    assert.ifError(result.error);
    const log = (result.stdout || "") + (result.stderr || "");
    assert.equal(result.status, 0, log);
    assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m);
  }
  assert.equal(crypto.createHash("sha256").update(fs.readFileSync(exported)).digest("hex"), officialTemplate.sha256);
  const loaded = installWindowsEmbeddedRuntime(project, game);
  assert.equal(loaded.sha256, JSON.parse(fs.readFileSync(path.join(stage, "../input.json"))).artifact);
  const commonSha = JSON.parse(fs.readFileSync(comparison.provenancePath)).artifactSha256;
  assert.equal(crypto.createHash("sha256").update(fs.readFileSync(comparison.artifactPath)).digest("hex"), commonSha);
  const observations = [];
  for (const [label, bin, script, cdp] of [
    ["editor", host.realPath, false, null],
    ["editor-no-auto-cdp", host.realPath, false, false],
    ["editor-canonical-start", host.realPath, true, null],
    ["official-template", exported, false, null],
    ["common", comparison.artifactPath, true, null],
  ]) {
    fs.writeFileSync(path.join(project, "project.godot"), config + (cdp === false ? "\n[godottsx]\ndebugger/auto_start_cdp=false\n" : ""));
    const file = path.join(output, label + ".json");
    const command = buildGodotTSXRunnerCommand({ godotBin:bin, projectDir:project, outputPath:file, typedHostMode:"public-gdextension" });
    const args = script ? [...command.args.slice(0, -1), "res://load-health.gd"] : ["--headless", "--max-fps", "0"];
    const result = spawnSync(bin, args, {cwd:bin === exported ? game : project, windowsHide:true, encoding:"utf8", timeout:60000,
      env:{...process.env, ...(script ? command.env : {}), V8_FRAME_LAYER:"empty", V8_FRAME_NODES:"1000", GODOTTSX_V8_FAST_API:"0", E7_HEALTH_OUTPUT:file}});
    const log = (result.stdout || "") + (result.stderr || "");
    fs.writeFileSync(file + ".log", log);
    assert.ifError(result.error);
    assert.equal(result.status, 0, log);
    assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m);
    const evidence = JSON.parse(fs.readFileSync(file));
    assert.equal(evidence.pid, result.pid);
    assert.equal(evidence.frames, 12);
    assert.equal(evidence.nodeCount, 1000);
    assert.equal(evidence.callbackUsec.length, 8);
    observations.push({ label, ...evidence });
    console.log(JSON.stringify(observations.at(-1)));
  }
  fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(observations, null, 2) + "\n");
}

(async function main() {
  if (healthOnly) {
    console.log("Release dispatch health: " + output);
    return checkDispatchHealth();
  }
  console.log("ETW frames: " + output);
  for (const profile of ["compact", "speed"]) await profileRelease(profile);
})().catch(error => {console.error(error); process.exitCode = 1;});
