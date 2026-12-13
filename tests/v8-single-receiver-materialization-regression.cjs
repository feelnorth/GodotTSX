#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runBundleOnce } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");

async function measureMaterializedForNodeCount(nodeCount, dllPath, host) {
  const projectDir = path.join(root, `.generated-checks/v8-single-mat-${nodeCount}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });
  try {
    const write = (rel, content) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    };
    write(
      "project.godot",
      'config_version=5\n\n[application]\nconfig/name="V8SingleReceiverMatTest"\n\n[godottsx]\ndebugger/auto_start_cdp=false\n',
    );
    write(
      "addons/godottsx_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
    );
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension", bindingProfile: "speed" }, null, 2) + "\n",
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(dllPath, stagedDll);

    write(
      "scripts/ts/MatNode.ts",
      [
        'import { GodotBehaviour, Node3D, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "MatNode", base: "Node3D" })',
        "export class MatNode extends GodotBehaviour<Node3D> {",
        "  private acc = 0;",
        "  _process(_delta: number): void {",
        "    this.acc += 1;",
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    await runBundleOnce(projectDir, { sourcemap: false, profile: "speed", silent: true });

    write(
      "run_mat_probe.gd",
      [
        "extends SceneTree",
        "func _payload_total(rt: Node) -> int:",
        "\tvar h: Dictionary = rt.call('get_runtime_health')",
        "\treturn int(h.get('dispatcherStats', {}).get('payloadStore', {}).get('total', -1))",
        "func _mat_probe(rt: Node) -> int:",
        "\tvar h: Dictionary = rt.call('get_runtime_health')",
        "\treturn int(h.get('materializedFastScriptRecordCount', -1))",
        "func _init() -> void: call_deferred('_run')",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        "\tmain.name = 'Main'",
        "\troot.add_child(main)",
        "\tvar rt: Node = ClassDB.instantiate('GodotTSXRuntime')",
        "\trt.name = 'GodotTSXRuntime'",
        "\tmain.add_child(rt)",
        "\tvar s: Script = ResourceLoader.load('res://scripts/ts/MatNode.ts')",
        "\tvar nodes: Array[Node3D] = []",
        `\tfor i in range(${nodeCount}):`,
        "\t\tvar n := Node3D.new()",
        "\t\tn.set_script(s)",
        "\t\tmain.add_child(n)",
        "\t\tnodes.push_back(n)",
        "\tawait process_frame",
        "\tawait process_frame",
        "\tvar snap0: Dictionary = rt.call('get_runtime_snapshot')",
        "\tvar handles: Array = snap0.get('scriptRecords', {}).keys()",
        `\tassert(handles.size() == ${nodeCount}, 'expected handles')`,
        "\tvar p0 := _payload_total(rt)",
        "\tvar m0 := _mat_probe(rt)",
        "\t# Enable a non-matching breakpoint so generic dispatch (call_typed_lifecycle_internal) runs for a single node notification.",
        "\trt.call('set_debug_breakpoint', {'sourcePath': 'res://scripts/ts/NonMatching.ts', 'line': 999, 'enabled': true})",
        "\tnodes[0].notification(Node.NOTIFICATION_PROCESS)",
        "\tvar p1 := _payload_total(rt)",
        "\tvar m1 := _mat_probe(rt)",
        "\tnodes[0].notification(Node.NOTIFICATION_PROCESS)",
        "\tvar p2 := _payload_total(rt)",
        "\tvar m2 := _mat_probe(rt)",
        "\tnodes[nodes.size() - 1].notification(Node.NOTIFICATION_PROCESS)",
        "\tvar p3 := _payload_total(rt)",
        "\tvar m3 := _mat_probe(rt)",
        "\trt.call('clear_debug_breakpoints')",
        "\tprint('SINGLE_MAT_REPORT:' + JSON.stringify({",
        `\t\t'nodes': ${nodeCount},`,
        "\t\t'p0': p0, 'p1': p1, 'p2': p2, 'p3': p3,",
        "\t\t'm0': m0, 'm1': m1, 'm2': m2, 'm3': m3,",
        "\t\t'firstCallPayloadDelta': p1 - p0,",
        "\t\t'repeatCallPayloadDelta': p2 - p1,",
        "\t\t'secondReceiverPayloadDelta': p3 - p2,",
        "\t\t'firstCallProbeDelta': m1 - m0 if m0 >= 0 else -1,",
        "\t\t'repeatCallProbeDelta': m2 - m1 if m0 >= 0 else -1,",
        "\t\t'secondReceiverProbeDelta': m3 - m2 if m0 >= 0 else -1,",
        "\t}))",
        "\tfor n in nodes:",
        "\t\tmain.remove_child(n)",
        "\t\tn.free()",
        "\tmain.remove_child(rt)",
        "\trt.free()",
        "\troot.remove_child(main)",
        "\tmain.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const cmd = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run_mat_probe.gd"],
      cwd: root,
    });
    const res = spawnSync(cmd.executable, cmd.args, {
      cwd: cmd.cwd,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
      encoding: "utf8",
      windowsHide: true,
      timeout: 90000,
    });
    const out = `${res.stdout || ""}\n${res.stderr || ""}`;
    assert.equal(res.status, 0, `Godot exited ${res.status} for N=${nodeCount}:\n${out}`);
    const line = out.split(/\r?\n/).find((l) => l.startsWith("SINGLE_MAT_REPORT:"));
    assert.ok(line, `Missing SINGLE_MAT_REPORT:\n${out}`);
    return JSON.parse(line.slice("SINGLE_MAT_REPORT:".length));
  } finally {
    try { fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }
}

async function main() {
  const overrideDir = process.env.GODOTTSX_TEST_ARTIFACT_DIR;
  let dllPath;
  if (overrideDir) {
    dllPath = path.join(path.resolve(overrideDir), "speed-test-probes", "godottsx_runtime.dll");
  } else {
    const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: true });
    assertNativeRuntimeArtifactFresh({ root, ...def, artifactLabel: "windows-v8-speed-test-probes-mat", requireProvenance: false });
    dllPath = def.artifactPath;
  }
  const host = inspectCurrentValidationHost().commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const r20 = await measureMaterializedForNodeCount(20, dllPath, host);
  const r200 = await measureMaterializedForNodeCount(200, dllPath, host);
  console.log("N=20:", JSON.stringify(r20));
  console.log("N=200:", JSON.stringify(r200));

  for (const r of [r20, r200]) {
    assert.ok(r.m0 >= 0, `Expected test-probes counter materializedFastScriptRecordCount >= 0, got ${JSON.stringify(r)}`);
    assert.equal(r.m0, 0, `Fast _ready + _process must materialize 0 records before generic dispatch: ${JSON.stringify(r)}`);
    assert.equal(r.firstCallProbeDelta, 1, `First generic call must materialize ONLY 1 receiver record (got ${r.firstCallProbeDelta} for N=${r.nodes})`);
    assert.equal(r.repeatCallProbeDelta, 0, `Repeat generic call on same receiver must materialize 0 records (got ${r.repeatCallProbeDelta})`);
    assert.equal(r.secondReceiverProbeDelta, 1, `Second receiver call must materialize ONLY 1 record (got ${r.secondReceiverProbeDelta})`);
    assert.equal(r.firstCallPayloadDelta, 0, `Logical payloadStore total must stay invariant across materialization`);
    assert.equal(r.secondReceiverPayloadDelta, 0, `Logical payloadStore total must stay invariant across materialization`);
  }
  assert.equal(r20.firstCallProbeDelta, r200.firstCallProbeDelta, "Materialized record count per generic call must be O(1) independent of node count");
  console.log("[PASS] speed test-probes generic dispatch materializes O(1) = 1 record per receiver independent of node count (N=20 vs N=200)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
