"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");
const { runBundleOnce, runExportWindows, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { windowsV8RuntimeArtifactDefinition, windowsV8RuntimeBuildInputPaths, assertNativeRuntimeArtifactProvenance } =
  require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { installWindowsEmbeddedRuntime, listPckEntries } = require("./helpers/windows-embedded-runtime.cjs");
const root = path.resolve(__dirname, "..");
const [profile, flavor] = process.argv.slice(2);
const frameProject = process.argv.includes("--frame-project");
assert.ok(["compact", "speed"].includes(profile) && (["release", "shipping", "probes"].includes(flavor) ||
  (flavor === "template" && frameProject && process.argv.includes("--prepare-only"))),
  "Usage: node tests/v8-query-benchmark.cjs compact|speed release|shipping|probes [--prepare-only|--measure-only]");
const base = path.join(root, ".generated-checks", frameProject ? "v8-frame-dispatch/projects" : "v8-query-benchmark", profile + "-" + flavor);
const project = path.join(base, "project"), shipping = flavor === "shipping";
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
// The SDK also provides same-spelling property helper functions. For these
// two engine methods the generator publishes the declared binding with a 2.
const queries = ["isFloorStopOnSlopeEnabled", "getProcessPriority2", "getPlatformFloorLayers2", "getFloorMaxAngle"];
const editor = inspectCurrentValidationHost().commonHost;
const template = inspectOfficialWindowsTemplate().commonHost;
const probes = flavor === "probes";
const dll = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, shipping, testProbes: probes });
const proof = assertNativeRuntimeArtifactProvenance({ root, ...dll, expectedBuild: dll.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root, dll.build) });

function probeSource() {
  const reader = name => "() => Number(node." + name + "())";
  // Each first-100 sample gets its own unexecuted source call site.
  const coldSites = Array.from({length: 12}, () => queries.map(reader).join(", ")).join(",\n");
  return [
    'import { CharacterBody3D, gdclass, GodotBehaviour, Time } from "godottsx/godot";',
    '@gdclass({ name: "QueryBench", base: "CharacterBody3D" })',
    'export class QueryBench extends GodotBehaviour<CharacterBody3D> {',
    '  sample(): string {',
    '    const node = this.getNativeNode<CharacterBody3D>();',
    '    node.setPlatformFloorLayers(4294967295);',
    '    const expected = [1, -9, 4294967295, Number(node.getFloorMaxAngle())];',
    '    const cold = [' + coldSites + '];',
    '    const hot = [' + queries.map(reader).join(", ") + '];',
    '    const first: number[] = [], rounds: number[][] = [];',
    '    function timed(read: () => number, count: number, expectedValue: number): number {',
    '      let sum = 0; const start = Number(Time.getTicksUsec());',
    '      for (let i = 0; i < count; ++i) sum += read();',
    '      const elapsed = Number(Time.getTicksUsec()) - start;',
    '      if (Math.abs(sum - count * expectedValue) > 0.0005) throw new Error("scalar checksum " + sum);',
    '      return elapsed;',
    '    }',
    '    for (let i = 0; i < cold.length; ++i) first.push(timed(cold[i], 100, expected[i % hot.length]));',
    '    for (let i = 0; i < hot.length; ++i) timed(hot[i], 30000, expected[i]);',
    '    for (let round = 0; round < 9; ++round) rounds.push(hot.map((read,i) => timed(read, 100000, expected[i])));',
    '    const native = node as any;',
    '    if (native.processPriority !== -9 || native.getProcessPriority() !== -9 ||',
    '        native.getPlatformFloorLayers() !== 4294967295) throw Error("getter control");',
    '    function caught(f: () => unknown): any { try { f(); return null; } catch(e) {',
    '      const err = e as Error; return [err.name, err.message, String(err.stack).split("\\n")[1]]; } }',
    '    const traits = ["isOnFloor", "getProcessPriority2", "getPlatformFloorLayers2",',
    '      "getProcessPriority", "getPlatformFloorLayers"].map(key => {',
    '      const fn = native[key]; let p = native; while (p && !Object.hasOwn(p, key)) p = Object.getPrototypeOf(p);',
    '      const d = Object.getOwnPropertyDescriptor(p, key)!;',
    '      return { name: fn.name, length: fn.length, str: fn.toString(), intrinsic: Function.prototype.toString.call(fn),',
    '        keys: Object.getOwnPropertyNames(fn), own: Object.getOwnPropertyDescriptors(fn), prototype: Object.hasOwn(fn, "prototype"),',
    '        flags: [d.enumerable, d.writable, d.configurable], construct: caught(() => new fn()),',
    '        extra: caught(() => fn.call(native, 1)), wrong: caught(() => fn.call({})) };',
    '    });',
    '    const gone = new CharacterBody3D();',
    '    const sameSite = () => gone.isOnFloor();',
    '    for (let i=0; i<120000; ++i) if (sameSite()) throw Error("Unexpected floor");',
    '    gone.free(); const disposed = caught(sameSite);',
    '    return JSON.stringify({ expected, first, rounds, traits, disposed });',
    '  }',
    '}',
  ].join("\n");
}

async function prepare() {
  fs.cpSync(path.join(__dirname, "fixtures/v8-query-benchmark"), project, { recursive: true });
  fs.writeFileSync(path.join(project, "QueryBench.ts"), probeSource());
  const frameLayers = [
    ["empty", "FrameEmpty", ""],
    ["increment", "FrameIncrement", "this.sum += 1;"],
    ["native", "FrameNative", "this.getNativeNode<Node3D>();"],
    ["gdscript", "FrameReference", null],
  ];
  for (const [layer, className, body] of frameLayers) {
    const file = className + (body === null ? ".gd" : ".ts");
    const script = body === null ? [
      "extends Node3D", "var sum := 0", "func _process(_delta: float) -> void:", "\tsum += get_process_priority()",
      "func readSum() -> int:", "\treturn sum",
    ] : [
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      '@gdclass({ name: "' + className + '", base: "Node3D" })',
      "export class " + className + " extends GodotBehaviour<Node3D> {", "  private sum = 0;",
      "  _process(_delta: number): void { " + body + " }", "  readSum(): number { return this.sum; }", "}",
    ];
    fs.writeFileSync(path.join(project, file), script.join("\n") + "\n");
    fs.writeFileSync(path.join(project, "frame_" + layer + ".tscn"), [
      "[gd_scene load_steps=2 format=3]", '[ext_resource type="Script" path="res://' + file + '" id="1"]',
      '[node name="Model" type="Node3D"]', "process_priority = 7", 'script = ExtResource("1")', "",
    ].join("\n"));
  }
  const manifest = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(project, manifest)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifest), path.join(project, manifest));
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + manifest + "\n");
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  syncBinariesAndEditor(project, profile);
  if (shipping) {
    await runExportWindows(project, { profile, out: path.join(base, "game"), name: "Queries", "gdclass-aot": false,
      godot: editor.realPath, template: template.realPath });
    const audit = JSON.parse(fs.readFileSync(path.join(project, ".godottsx/aot-audit-report.json"), "utf8"));
    assert.equal(audit.summary.promotedGdClassCount, 0);
  } else {
    const exportTemplate = flavor === "template";
    await runBundleOnce(project, { profile, release: exportTemplate, sourcemap: !exportTemplate, silent: true });
    const loaded = path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
    if (probes) for (const suffix of ["", ".provenance.json"]) fs.copyFileSync(dll.artifactPath + suffix, loaded + suffix);
    assert.equal(hash(loaded), proof.artifactSha256);
    if (exportTemplate) {
      const game = path.join(base, "game");
      fs.mkdirSync(game, { recursive: true });
      const preset = fs.readFileSync(path.join(root, "godot-js-bridge-demo/export_presets.cfg"), "utf8")
        .replace('include_filter="addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
          'include_filter="bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"');
      fs.writeFileSync(path.join(project, "export_presets.cfg"), preset);
      for (const args of [["--editor", "--import"], ["--export-release", "Windows Embedded JS", path.join(game, "Queries.exe")]]) {
        const output = execFileSync(editor.realPath, ["--headless", "--path", project, ...args], {
          cwd: project, encoding: "utf8", windowsHide: true, timeout: 300000,
        });
        assert.doesNotMatch(output, /SCRIPT ERROR:|ERROR:/);
      }
      assert.equal(hash(path.join(game, "Queries.exe")), template.sha256);
      const selected = installWindowsEmbeddedRuntime(project, game);
      assert.equal(selected.sha256, proof.artifactSha256);
      const packed = listPckEntries(path.join(game, "Queries.pck"));
      assert.ok(packed.some(entry => entry.path === "bundle/entry.js"), "release bundle absent from PCK");
    }
  }
  fs.writeFileSync(path.join(base, "input.json"), JSON.stringify({ artifact: proof.artifactSha256, code: probeSource() }));
}

async function main() {
  if (!process.argv.includes("--measure-only")) await prepare();
  if (process.argv.includes("--prepare-only")) return;
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, "input.json"))), { artifact: proof.artifactSha256, code: probeSource() });
  const exe = shipping ? path.join(base, "game/Queries.exe") : editor.realPath;
  const cwd = shipping ? path.join(base, "game") : project;
  const samples = [];
  let traits, disposed;
  for (const [i, enabled] of (probes ? ["0", "1"] : ["0", "1", "1", "0", "0", "1"]).entries()) {
    const file = path.join(base, "sample-" + i + ".json");
    fs.rmSync(file, {force: true});
    const run = spawnSync(exe, ["--headless", "--max-fps", "0"], { cwd, encoding: "utf8", timeout: 240000, windowsHide: true,
      env: { ...process.env, GODOTTSX_V8_FAST_API: enabled, GODOTTSX_TEST_QUERY_COUNTS: probes ? "1" : "0", V8_QUERY_RESULT: file } });
    const log = file + ".log";
    fs.writeFileSync(log, (run.stdout || "") + (run.stderr || ""));
    assert.ifError(run.error);
    assert.equal(run.status, 0, log);
    assert.ok(fs.existsSync(file), log);
    const sample = JSON.parse(fs.readFileSync(file));
    assert.equal(sample.nodes, 1000);
    assert.deepEqual(sample.expected.slice(0,3), [1, -9, 4294967295]);
    assert.equal(sample.first.length, 48);
    assert.ok(sample.rounds.length === 9 && sample.rounds.every(row => row.length === 4));
    assert.ok(sample.intervals.length === 180 && sample.intervals.every(n => n > 0));
    assert.equal(sample.headlessSleepUsec, 0);
    assert.equal(sample.callbackUsec.length, 180);
    for (const trait of sample.traits) {
      assert.equal(trait.length, 0);
      assert.equal(trait.prototype, false);
      assert.deepEqual(trait.keys.sort(), ["length", "name"]);
      assert.equal(trait.construct[0], "TypeError");
      assert.equal(trait.str, trait.intrinsic);
      assert.match(trait.str, /\[native code\]/);
      assert.ok(trait.extra && trait.wrong);
    }
    assert.match(sample.disposed[1], /JSB_OBJECT_DISPOSED/);
    if (probes) {
      const meta = require("../.generated/godot-typed-bindings/godot-typed-abi.manifest.json").classes;
      for (const [cls, name] of [["Node", "get_process_priority"], ["CharacterBody3D", "is_floor_stop_on_slope_enabled"],
        ["CharacterBody3D", "get_platform_floor_layers"]]) {
        const id = meta[cls].methods[name].methodId;
        const [fast, ordinary, properties] = sample.counts[id];
        assert.ok(fast + ordinary >= 930000, cls + "." + name);
        if (enabled === "1") assert.ok(fast > 0, cls + "." + name + " must hit CFunction");
        else assert.equal(fast, 0);
        if (name === "get_process_priority") assert.ok(properties > 0);
      }
    }
    if (traits) {
      assert.deepEqual(sample.traits, traits, "native method reflection and errors");
      assert.deepEqual(sample.disposed, disposed, "disposed receiver and first JS frame");
    }
    traits = sample.traits;
    disposed = sample.disposed;
    samples.push({ enabled, sample });
    console.log(profile, flavor, i, enabled, file);
  }
  const result = { profile, flavor, officialHostSha256: (shipping ? template : editor).sha256,
    artifactSha256: proof.artifactSha256, executedRuntimeSha256: hash(shipping ? path.join(cwd, "gd_native_core.dll") :
      path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll")), queries, samples };
  fs.writeFileSync(path.join(base, "measurement.json"), JSON.stringify(result, null, 2) + "\n");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
