#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");
const { artifactPath: comparisonExe, provenancePath: comparisonReceipt } =
  require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const { buildGodotTSXRunnerCommand } = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const { installWindowsEmbeddedRuntime, listPckEntries } = require("./helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..");
const workRoot = path.join(root, ".generated-checks", "e7-layered-20261213");
const dec11Dir = path.join(root, ".generated-checks", "v8-frame-dispatch", "measure-QcKIrB");

function loadCurrentAfterShas() {
  const binDir = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin");
  return {
    revision: "WORKTREE",
    compactRelease: readJson(path.join(binDir, "windows/release-v8/godottsx_runtime.dll.provenance.json")).artifactSha256,
    compactShipping: readJson(path.join(binDir, "windows/shipping/compact/godottsx_runtime.dll.provenance.json")).artifactSha256,
    speedRelease: readJson(path.join(binDir, "windows/release/godottsx_runtime.dll.provenance.json")).artifactSha256,
    speedShipping: readJson(path.join(binDir, "windows/shipping/speed/godottsx_runtime.dll.provenance.json")).artifactSha256,
  };
}

const EXPECTED_SHAS = {
  before: {
    revision: "8d1b2a22",
    compactRelease: "76eaefc095c17d897716672b476808d93af894862d6108a1d716df197b6c9584",
    compactShipping: "5a1e9435a4bcd1505cc4a56af47a54fadd722a967e4b9b6a03ea9d1787944c4a",
    speedRelease: "03039eae6a89f6318a44a5878c632bfe304971f9d6b5a333786bc27e66498672",
    speedShipping: "f7352495df4dc2220569a396892cc2af35abb50079eb1a0def054912b5db7f1e",
  },
  get after() {
    return loadCurrentAfterShas();
  },
};

const PROFILE_MODES = [
  ["compact", "editor"],
  ["compact", "template"],
  ["compact", "shipping"],
  ["speed", "editor"],
  ["speed", "editor-cdp"],
  ["speed", "template"],
  ["speed", "shipping"],
  ["speed", "common"],
];
const LAYERS = ["empty", "increment", "native", "query", "gdscript"];

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const percentile = (sortedArr, p) => sortedArr[Math.ceil(sortedArr.length * p) - 1];
const sortAsc = (arr) => arr.slice().sort((a, b) => a - b);

const editorHost = inspectCurrentValidationHost().commonHost;
const templateHost = inspectOfficialWindowsTemplate().commonHost;

function copyWithProvenance(srcDll, dstDll) {
  fs.mkdirSync(path.dirname(dstDll), { recursive: true });
  fs.copyFileSync(srcDll, dstDll);
  if (fs.existsSync(srcDll + ".provenance.json")) {
    fs.copyFileSync(srcDll + ".provenance.json", dstDll + ".provenance.json");
  }
}

function stageIsolatedRepo(version) {
  const repoDir = path.join(workRoot, "repo-" + version);
  fs.rmSync(repoDir, { recursive: true, force: true });
  fs.mkdirSync(repoDir, { recursive: true });

  const tarFile = path.join(workRoot, `archive-${version}.tar`);
  execFileSync(
    "git",
    [
      "archive",
      "--format=tar",
      "-o",
      tarFile,
      "8d1b2a22",
      "js-core",
      "dist",
      "tools",
      "tests/helpers",
      "mini-game-host",
      "wechat-host",
      "package.json",
      "package-lock.json",
      "godot-js-bridge-demo/export_presets.cfg",
      "godot-js-bridge-demo/addons/godottsx_runtime",
      "godot-js-bridge-demo/addons/godottsx_editor",
    ],
    { cwd: root },
  );
  execFileSync("tar.exe", ["-xf", tarFile, "-C", repoDir]);
  fs.unlinkSync(tarFile);
  if (fs.existsSync(path.join(root, "godot-js-bridge-demo/extension_api.json"))) {
    fs.copyFileSync(
      path.join(root, "godot-js-bridge-demo/extension_api.json"),
      path.join(repoDir, "godot-js-bridge-demo/extension_api.json"),
    );
  }
  if (fs.existsSync(path.join(root, ".generated"))) {
    fs.symlinkSync(path.join(root, ".generated"), path.join(repoDir, ".generated"), "junction");
  }

  fs.symlinkSync(path.join(root, "node_modules"), path.join(repoDir, "node_modules"), "junction");

  const expected = EXPECTED_SHAS[version];
  const demoBin = path.join(repoDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin");

  if (version === "before") {
    assert.equal(sha256(path.join(demoBin, "windows/release-v8/godottsx_runtime.dll")), expected.compactRelease);
    assert.equal(sha256(path.join(demoBin, "windows/release/godottsx_runtime.dll")), expected.speedRelease);
    assert.equal(sha256(path.join(demoBin, "windows/debug/godottsx_runtime.dll")), expected.speedRelease);
    assert.equal(sha256(path.join(demoBin, "windows/shipping/compact/godottsx_runtime.dll")), expected.compactShipping);
    assert.equal(sha256(path.join(demoBin, "windows/shipping/speed/godottsx_runtime.dll")), expected.speedShipping);

    copyWithProvenance(
      path.join(demoBin, "windows/release/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll"),
    );
    copyWithProvenance(
      path.join(demoBin, "windows/shipping/compact/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll"),
    );
    copyWithProvenance(
      path.join(demoBin, "windows/shipping/speed/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll"),
    );
  } else {
    const rootDemoBin = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin");
    fs.rmSync(demoBin, { recursive: true, force: true });
    fs.cpSync(rootDemoBin, demoBin, { recursive: true });

    copyWithProvenance(
      path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll"),
    );
    copyWithProvenance(
      path.join(root, ".generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so"),
      path.join(repoDir, ".generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so"),
    );
    copyWithProvenance(
      path.join(root, ".generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so"),
      path.join(repoDir, ".generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so"),
    );
    copyWithProvenance(
      path.join(root, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll"),
    );
    copyWithProvenance(
      path.join(root, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll"),
      path.join(repoDir, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll"),
    );

    assert.equal(sha256(path.join(demoBin, "windows/release-v8/godottsx_runtime.dll")), expected.compactRelease);
    assert.equal(sha256(path.join(demoBin, "windows/release/godottsx_runtime.dll")), expected.speedRelease);
    assert.equal(sha256(path.join(demoBin, "windows/debug/godottsx_runtime.dll")), expected.speedRelease);
    assert.equal(sha256(path.join(demoBin, "windows/shipping/compact/godottsx_runtime.dll")), expected.compactShipping);
    assert.equal(sha256(path.join(demoBin, "windows/shipping/speed/godottsx_runtime.dll")), expected.speedShipping);
  }
  return repoDir;
}

async function prepareProjectVariant(repoDir, version, profile, flavor) {
  const cli = require(path.join(repoDir, "tools/godottsx-cli/godottsx-cli.cjs"));
  const expected = EXPECTED_SHAS[version];
  const expectedBaseSha =
    flavor === "shipping"
      ? (profile === "speed" ? expected.speedShipping : expected.compactShipping)
      : (profile === "speed" ? expected.speedRelease : expected.compactRelease);

  const folder = path.join(workRoot, "projects", version, `${profile}-${flavor}`);
  fs.rmSync(folder, { recursive: true, force: true });
  const project = path.join(folder, "project");
  fs.cpSync(path.join(root, "tests/fixtures/v8-query-benchmark"), project, { recursive: true });

  if (flavor === "editor-cdp") {
    const rawGodot = fs.readFileSync(path.join(project, "project.godot"), "utf8");
    fs.writeFileSync(
      path.join(project, "project.godot"),
      rawGodot.trimEnd() + "\n[godottsx]\ndebugger/auto_start_cdp=true\ndebugger/cdp_port=0\n",
      "utf8",
    );
  }

  const frameLayers = [
    ["empty", "FrameEmpty", ""],
    ["increment", "FrameIncrement", "this.sum += 1;"],
    ["native", "FrameNative", "this.getNativeNode<Node3D>();"],
    ["gdscript", "FrameReference", null],
  ];
  for (const [layer, className, body] of frameLayers) {
    const file = className + (body === null ? ".gd" : ".ts");
    const script = body === null
      ? [
          "extends Node3D",
          "var sum := 0",
          "func _process(_delta: float) -> void:",
          "\tsum += get_process_priority()",
          "func readSum() -> int:",
          "\treturn sum",
        ]
      : [
          'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
          '@gdclass({ name: "' + className + '", base: "Node3D" })',
          "export class " + className + " extends GodotBehaviour<Node3D> {",
          "  private sum = 0;",
          "  _process(_delta: number): void { " + body + " }",
          "  readSum(): number { return this.sum; }",
          "}",
        ];
    fs.writeFileSync(path.join(project, file), script.join("\n") + "\n", "utf8");
    fs.writeFileSync(
      path.join(project, "frame_" + layer + ".tscn"),
      [
        "[gd_scene load_steps=2 format=3]",
        '[ext_resource type="Script" path="res://' + file + '" id="1"]',
        '[node name="Model" type="Node3D"]',
        "process_priority = 7",
        'script = ExtResource("1")',
        "",
      ].join("\n"),
      "utf8",
    );
  }

  const manifestRel = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(project, manifestRel)), { recursive: true });
  fs.copyFileSync(path.join(repoDir, "godot-js-bridge-demo", manifestRel), path.join(project, manifestRel));
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + manifestRel + "\n", "utf8");
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  cli.syncBinariesAndEditor(project, profile);

  if (flavor === "shipping") {
    const shipDllInProj = path.join(project, "addons/godottsx_runtime/bin/windows/shipping", profile, "godottsx_runtime.dll");
    assert.equal(sha256(shipDllInProj), expectedBaseSha, `Staged shipping DLL mismatch for ${version} ${profile}`);
    await cli.runExportWindows(project, {
      profile,
      out: path.join(folder, "game"),
      name: "Queries",
      "gdclass-aot": false,
      godot: editorHost.realPath,
      template: templateHost.realPath,
      silent: true,
    });
    const audit = readJson(path.join(project, ".godottsx/aot-audit-report.json"));
    assert.equal(audit.summary.promotedGdClassCount, 0);
  } else {
    const exportTemplate = flavor === "template";
    await cli.runBundleOnce(project, { profile, release: exportTemplate, sourcemap: !exportTemplate, silent: true });
    const loadedDebug = path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
    const loadedRel = path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    assert.equal(sha256(loadedDebug), expectedBaseSha);
    assert.equal(sha256(loadedRel), expectedBaseSha);
    if (exportTemplate) {
      const game = path.join(folder, "game");
      fs.mkdirSync(game, { recursive: true });
      const preset = fs.readFileSync(path.join(repoDir, "godot-js-bridge-demo/export_presets.cfg"), "utf8")
        .replace(
          'include_filter="addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
          'include_filter="bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        );
      fs.writeFileSync(path.join(project, "export_presets.cfg"), preset, "utf8");
      for (const args of [["--editor", "--import"], ["--export-release", "Windows Embedded JS", path.join(game, "Queries.exe")]]) {
        const output = execFileSync(editorHost.realPath, ["--headless", "--path", project, ...args], {
          cwd: project,
          encoding: "utf8",
          windowsHide: true,
          timeout: 300000,
        });
        assert.doesNotMatch(output, /SCRIPT ERROR:|ERROR:/);
      }
      assert.equal(sha256(path.join(game, "Queries.exe")), templateHost.sha256);
      const selected = installWindowsEmbeddedRuntime(project, game);
      assert.equal(selected.sha256, expectedBaseSha);
      const packed = listPckEntries(path.join(game, "Queries.pck"));
      assert.ok(packed.some((entry) => entry.path === "bundle/entry.js"), "release bundle absent from PCK");
    }
  }

  fs.writeFileSync(
    path.join(folder, "input.json"),
    JSON.stringify({ version, profile, flavor, artifact: expectedBaseSha }, null, 2) + "\n",
    "utf8",
  );
  console.log(`Prepared [${version}] ${profile}-${flavor} (baseDll=${expectedBaseSha.slice(0, 12)})`);
}

const launchCache = new Map();
function launchInput(version, profile, mode) {
  const key = `${version}:${profile}:${mode}`;
  if (launchCache.has(key)) return launchCache.get(key);
  const flavor = mode === "editor" || mode === "common" ? "release" : mode;
  const folder = path.join(workRoot, "projects", version, `${profile}-${flavor}`);
  const project = path.join(folder, "project");
  const releasePackage = mode === "template" || mode === "shipping";
  const cwd = releasePackage ? path.join(folder, "game") : project;
  const exe = mode === "common" ? comparisonExe : releasePackage ? path.join(cwd, "Queries.exe") : editorHost.realPath;
  const runtime = mode === "shipping"
    ? path.join(cwd, "gd_native_core.dll")
    : path.join(cwd, "addons/godottsx_runtime/bin/windows", (mode === "editor" || mode === "editor-cdp") ? "debug" : "release", "godottsx_runtime.dll");
  const expectedHost = mode === "common" ? readJson(comparisonReceipt).artifactSha256 : releasePackage ? templateHost.sha256 : editorHost.sha256;
  assert.equal(sha256(exe), expectedHost, exe);
  const baseRuntime = readJson(path.join(folder, "input.json")).artifact;
  const runtimeSha256 = sha256(runtime);
  if (mode !== "shipping") assert.equal(runtimeSha256, baseRuntime, runtime);
  let args = ["--headless", "--max-fps", "0"];
  let env = { ...process.env };
  delete env.GODOTTSX_EXPECTED_RUNTIME_ENGINE;
  delete env.GODOTTSX_INSPECTOR_PORT;
  delete env.GODOTTSX_INSPECTOR_WAIT;
  let launchCwd = cwd;
  if (mode === "common") {
    const command = buildGodotTSXRunnerCommand({
      godotBin: exe,
      projectDir: project,
      outputPath: path.join(workRoot, "common-runner-output.json"),
      typedHostMode: "public-gdextension",
    });
    args = [...command.args];
    assert.equal(args.at(-2), "--script");
    args[args.length - 1] = "res://launch-frame-scene.gd";
    env = { ...env, ...command.env };
    launchCwd = command.cwd;
  }
  const info = {
    version,
    profile,
    mode,
    exe,
    args,
    env,
    cwd: launchCwd,
    project,
    hostSha256: expectedHost,
    runtimeSha256,
    baseRuntime,
    packedSha256: releasePackage ? sha256(path.join(cwd, "Queries.pck")) : null,
  };
  launchCache.set(key, info);
  return info;
}

function verifyDispatchHealth() {
  const healthDir = path.join(workRoot, "dispatch-health");
  fs.rmSync(healthDir, { recursive: true, force: true });
  fs.mkdirSync(healthDir, { recursive: true });

  const checks = [
    ["before", "speed", "editor", true, true],
    ["after", "speed", "editor", false, false],
    ["before", "speed", "editor-cdp", true, true],
    ["after", "speed", "editor-cdp", true, false],
  ];
  const results = [];
  for (const [version, profile, mode, expectCdpActive, expectDebugHook] of checks) {
    const input = launchInput(version, profile, mode);
    const mainPath = path.join(input.project, "main.tscn");
    const healthGdPath = path.join(input.project, "dispatch-health.gd");
    const origMain = fs.readFileSync(mainPath, "utf8");
    const origHealthGd = fs.readFileSync(healthGdPath, "utf8");
    const outPath = path.join(healthDir, `${version}-${profile}-${mode}.json`);
    try {
      fs.writeFileSync(
        healthGdPath,
        origHealthGd.replace(
          '\t\t\t"debugHook": vm.v8InspectorDebugHook.enabled,',
          '\t\t\t"debugHook": vm.v8InspectorDebugHook.enabled,\n\t\t\t"cdpStatus": runtime.call("get_cdp_inspector_status"),',
        ),
        "utf8",
      );
      fs.writeFileSync(mainPath, origMain.replace('path="res://driver.gd"', 'path="res://dispatch-health.gd"'), "utf8");
      const run = spawnSync(input.exe, input.args, {
        cwd: input.cwd,
        windowsHide: true,
        encoding: "utf8",
        timeout: 180000,
        env: {
          ...input.env,
          V8_QUERY_FRAME_ONLY: "1",
          V8_FRAME_NODES: "100",
          V8_FRAME_LAYER: "empty",
          E7_HEALTH_OUTPUT: outPath,
        },
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, `${version} ${mode} health check failed:\n${run.stdout}\n${run.stderr}`);
      const h = readJson(outPath);
      const cdpActive = Boolean(h.cdpStatus?.active);
      assert.equal(cdpActive, expectCdpActive, `${version} ${mode} cdpActive mismatch: ${JSON.stringify(h)}`);
      assert.equal(Boolean(h.debugHook), expectDebugHook, `${version} ${mode} debugHook mismatch: ${JSON.stringify(h)}`);
      results.push({ version, profile, mode, cdpActive, cdpStatus: h.cdpStatus, debugHook: h.debugHook, autoStartCdp: h.autoStartCdp, vmCounters: h.vmCounters, callbackUsec: h.callbackUsec });
      console.log(`Health OK [${version}] ${profile}-${mode}: cdpActive=${cdpActive}, port=${h.cdpStatus?.port ?? 0}, debugHook=${h.debugHook}, callbackUsec=${JSON.stringify(h.callbackUsec)}`);
    } finally {
      fs.writeFileSync(healthGdPath, origHealthGd, "utf8");
      fs.writeFileSync(mainPath, origMain, "utf8");
    }
  }
  fs.writeFileSync(path.join(healthDir, "summary.json"), JSON.stringify(results, null, 2) + "\n", "utf8");
}

function cpuTicks() {
  return os.cpus().reduce((total, cpu) => {
    total.idle += cpu.times.idle;
    total.all += Object.values(cpu.times).reduce((a, b) => a + b, 0);
    return total;
  }, { idle: 0, all: 0 });
}

function runOneProcess(job, outDir, pilot) {
  const input = launchInput(job.version, job.profile, job.mode);
  const id = [job.version, job.profile, job.mode, job.layer, job.nodes, job.round].join("_");
  const file = path.join(outDir, id + ".json");
  const startedAt = new Date().toISOString();
  const c0 = cpuTicks();
  const run = spawnSync(input.exe, input.args, {
    cwd: input.cwd,
    windowsHide: true,
    encoding: "utf8",
    timeout: 1800000,
    env: {
      ...input.env,
      V8_QUERY_FRAME_ONLY: "1",
      V8_FRAME_NODES: String(job.nodes),
      V8_FRAME_LAYER: job.layer,
      V8_QUERY_RESULT: file,
      V8_FRAME_PILOT: pilot ? "1" : "0",
    },
  });
  const endedAt = new Date().toISOString();
  const c1 = cpuTicks();
  const busyPct = c1.all > c0.all ? 100 * (1 - (c1.idle - c0.idle) / (c1.all - c0.all)) : 0;
  const log = (run.stdout || "") + (run.stderr || "");
  fs.writeFileSync(file + ".log", log, "utf8");
  const record = {
    ...job,
    startedAt,
    endedAt,
    busyPct: Number(busyPct.toFixed(2)),
    pid: run.pid,
    hostSha256: input.hostSha256,
    runtimeSha256: input.runtimeSha256,
    baseRuntimeSha256: input.baseRuntime,
    packedSha256: input.packedSha256,
  };
  if (run.error || run.status !== 0) {
    const failure = { exitCode: run.status, error: run.error?.message, log: log.slice(-2000) };
    assert.fail(`Process failed [${id}]: ${JSON.stringify(failure)}`);
  }
  assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m, file + ".log");
  const raw = readJson(file);
  assert.equal(raw.nodes, job.nodes, id);
  assert.equal(raw.layer, job.layer, id);
  assert.equal(raw.frames, pilot ? 6 : 240, id);
  assert.equal(raw.headlessSleepUsec, 0, id);
  for (const series of [raw.callbackUsec, raw.intervals]) {
    assert.equal(series.length, pilot ? 4 : 180, id);
    assert.ok(series.every((v) => Number.isSafeInteger(v) && v >= 0), id);
  }
  return { ...record, raw };
}

function loadDec11Records() {
  const mainLines = fs.readFileSync(path.join(dec11Dir, "processes.jsonl"), "utf8").trimEnd().split("\n").map(JSON.parse);
  const supPath = path.join(dec11Dir, "supplementary/processes.jsonl");
  const sups = fs.existsSync(supPath)
    ? fs.readFileSync(supPath, "utf8").trimEnd().split("\n").map(JSON.parse)
    : [];
  const selected = mainLines.slice();
  for (const s of sups) {
    selected[s.supplements - 1] = s;
  }
  const map = new Map();
  for (const [profile, mode] of PROFILE_MODES) {
    if (mode === "editor-cdp") continue;
    for (const layer of LAYERS) {
      for (const nodes of [100, 1000, 4000]) {
        const rows = selected.filter(
          (r) => r.profile === profile && r.mode === mode && r.layer === layer && r.nodes === nodes && r.enabled === 0 && !r.failure,
        );
        assert.equal(rows.length, 3, `Missing 12-11 record for ${profile}-${mode}-${layer}-${nodes}`);
        const cb = sortAsc(rows.flatMap((r) => r.raw.callbackUsec));
        const iv = sortAsc(rows.flatMap((r) => r.raw.intervals));
        map.set(`${profile}:${mode}:${layer}:${nodes}`, {
          callbackP50Usec: percentile(cb, 0.5),
          callbackP95Usec: percentile(cb, 0.95),
          intervalP50Usec: percentile(iv, 0.5),
          intervalP95Usec: percentile(iv, 0.95),
          processCallbackP50Usec: rows.map((r) => percentile(sortAsc(r.raw.callbackUsec), 0.5)),
        });
      }
    }
  }
  return map;
}

async function cmdPrepare() {
  fs.mkdirSync(workRoot, { recursive: true });
  for (const version of ["before", "after"]) {
    const repoDir = stageIsolatedRepo(version);
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(repoDir)) delete require.cache[key];
    }
    for (const profile of ["compact", "speed"]) {
      const flavors = profile === "speed"
        ? ["release", "editor-cdp", "template", "shipping"]
        : ["release", "template", "shipping"];
      for (const flavor of flavors) {
        await prepareProjectVariant(repoDir, version, profile, flavor);
      }
    }
  }
  verifyDispatchHealth();
}

function cmdSmoke() {
  const smokeDir = path.join(workRoot, "smoke");
  fs.rmSync(smokeDir, { recursive: true, force: true });
  fs.mkdirSync(smokeDir, { recursive: true });
  let count = 0;
  for (const [profile, mode] of PROFILE_MODES) {
    for (const layer of LAYERS) {
      for (const version of ["before", "after"]) {
        runOneProcess({ version, profile, mode, layer, nodes: 100, round: 0 }, smokeDir, true);
        count++;
      }
    }
  }
  console.log(`Smoke OK: ${count} pilot processes passed.`);
}

function cmdMeasure() {
  const dec11Map = loadDec11Records();
  const measureDir = path.join(workRoot, "measure");
  fs.rmSync(measureDir, { recursive: true, force: true });
  fs.mkdirSync(measureDir, { recursive: true });
  const manifestPath = path.join(measureDir, "processes.jsonl");
  const allRecords = [];

  const baseCombos = [];
  for (const layer of LAYERS) {
    for (const [profile, mode] of PROFILE_MODES) {
      baseCombos.push({ profile, mode, layer });
    }
  }

  // Phase 1: N = 1000, interleaved before (8d1b2a22) and after (WORKTREE) across 3 rounds
  console.log("=== Phase 1: N=1000 interleaved before & after (240 processes) ===");
  let seq = 0;
  for (let round = 0; round < 3; round++) {
    const ordered = round === 1 ? [...baseCombos].reverse() : baseCombos;
    const versions = round === 1 ? ["after", "before"] : ["before", "after"];
    for (const combo of ordered) {
      for (const version of versions) {
        const job = { version, ...combo, nodes: 1000, round, phase: 1 };
        const rec = runOneProcess(job, measureDir, false);
        allRecords.push(rec);
        fs.appendFileSync(manifestPath, JSON.stringify(rec) + "\n", "utf8");
        const p50Ms = (percentile(sortAsc(rec.raw.callbackUsec), 0.5) / 1000).toFixed(3);
        console.log(`[Phase1 ${++seq}/240] r${round} ${version.padEnd(6)} ${combo.profile}-${combo.mode} ${combo.layer} N=1000 p50=${p50Ms}ms busy=${rec.busyPct}%`);
      }
    }
  }

  // Cross-check before (N=1000) vs 12-11 (N=1000)
  const crossCheck = [];
  const rerunBeforeKeys = new Set();
  for (const [profile, mode] of PROFILE_MODES) {
    if (mode === "editor-cdp") continue;
    for (const layer of LAYERS) {
      const key = `${profile}:${mode}:${layer}`;
      const dec11 = dec11Map.get(`${key}:1000`);
      const beforeRows = allRecords.filter(
        (r) => r.version === "before" && r.profile === profile && r.mode === mode && r.layer === layer && r.nodes === 1000,
      );
      assert.equal(beforeRows.length, 3);
      const beforeCb = sortAsc(beforeRows.flatMap((r) => r.raw.callbackUsec));
      const beforeP50 = percentile(beforeCb, 0.5);
      const relDiff = (beforeP50 - dec11.callbackP50Usec) / dec11.callbackP50Usec;
      const exceeds10Pct = Math.abs(relDiff) > 0.10;
      if (exceeds10Pct) {
        // Notice: for GDScript ~190us, +-20us is 10.5%; work order rule says any combination differing > 10% re-runs before at 100 & 4000!
        // Skip only if before N=4000 would take >1 hour? Wait: let's check how fast before N=4000 is for any flagged item!
        rerunBeforeKeys.add(key);
      }
      crossCheck.push({
        profile,
        mode,
        layer,
        dec11CallbackP50Usec: dec11.callbackP50Usec,
        before8d1b2a22CallbackP50Usec: beforeP50,
        relDiffPct: Number((relDiff * 100).toFixed(2)),
        exceeds10Pct,
      });
    }
  }
  // If speed:editor:<layer> exceeded 10%, also rerun before for speed:editor-cdp:<layer> at 4000; always include before speed:editor-cdp at N=100 (fast!)
  fs.writeFileSync(path.join(measureDir, "cross-check-1000.json"), JSON.stringify({ crossCheck, rerunBeforeKeys: [...rerunBeforeKeys] }, null, 2) + "\n", "utf8");
  console.log(`Cross-check vs 12-11 at N=1000 complete: ${rerunBeforeKeys.size}/35 combinations differed by >10%: ${[...rerunBeforeKeys].join(", ") || "none"}`);

  // Phase 2: N = 100 and N = 4000
  const phase2Combos = [];
  for (const nodes of [100, 4000]) {
    for (const combo of baseCombos) {
      const key = `${combo.profile}:${combo.mode}:${combo.layer}`;
      const includeBefore =
        rerunBeforeKeys.has(key) ||
        (combo.profile === "speed" && combo.mode === "editor-cdp" && nodes === 100);
      phase2Combos.push({ ...combo, nodes, includeBefore });
    }
  }
  const totalPhase2 = phase2Combos.reduce((s, c) => s + (c.includeBefore ? 2 : 1) * 3, 0);
  console.log(`=== Phase 2: N=100 & N=4000 (${totalPhase2} processes) ===`);
  let seq2 = 0;
  for (let round = 0; round < 3; round++) {
    const ordered = round === 1 ? [...phase2Combos].reverse() : phase2Combos;
    for (const item of ordered) {
      const versions = item.includeBefore
        ? (round === 1 ? ["after", "before"] : ["before", "after"])
        : ["after"];
      for (const version of versions) {
        const job = { version, profile: item.profile, mode: item.mode, layer: item.layer, nodes: item.nodes, round, phase: 2 };
        const rec = runOneProcess(job, measureDir, false);
        allRecords.push(rec);
        fs.appendFileSync(manifestPath, JSON.stringify(rec) + "\n", "utf8");
        const p50Ms = (percentile(sortAsc(rec.raw.callbackUsec), 0.5) / 1000).toFixed(3);
        console.log(`[Phase2 ${++seq2}/${totalPhase2}] r${round} ${version.padEnd(6)} ${item.profile}-${item.mode} ${item.layer} N=${item.nodes} p50=${p50Ms}ms busy=${rec.busyPct}%`);
      }
    }
  }

  fs.writeFileSync(
    path.join(measureDir, "completed.json"),
    JSON.stringify({ totalProcesses: allRecords.length, phase1Processes: 240, phase2Processes: totalPhase2, rerunBeforeKeys: [...rerunBeforeKeys] }, null, 2) + "\n",
    "utf8",
  );
  console.log(`=== E7 LAYERED RE-MEASUREMENT COMPLETE (${allRecords.length} processes) ===`);
}

async function main() {
  const action = process.argv[2];
  if (action === "--prepare") await cmdPrepare();
  else if (action === "--health") verifyDispatchHealth();
  else if (action === "--smoke") cmdSmoke();
  else if (action === "--measure") cmdMeasure();
  else throw new Error("Usage: node tests/v8-e7-layered-remeasure.cjs --prepare | --health | --smoke | --measure");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
