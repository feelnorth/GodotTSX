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

const LIVE_NODES = 100;
const CHURN_BATCHES = 100;
const CHURN_PER_BATCH = 1000;
const TOTAL_CHURN = CHURN_BATCHES * CHURN_PER_BATCH; // 100,000 create/destroy cycles
const MAX_ALLOWED_BUCKETS = 2048;

async function runFastSlotChurnProbe(dllPath, host) {
  const projectDir = path.join(root, `.generated-checks/v8-fast-slot-churn-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });
  try {
    const write = (rel, content) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    };
    write(
      "project.godot",
      'config_version=5\n\n[application]\nconfig/name="V8FastSlotIndexChurnTest"\n\n[godottsx]\ndebugger/auto_start_cdp=false\n',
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
      "scripts/ts/ChurnNode.ts",
      [
        'import { GodotBehaviour, Node3D, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "ChurnNode", base: "Node3D" })',
        "export class ChurnNode extends GodotBehaviour<Node3D> {",
        "  private ticks = 0;",
        "  _process(_delta: number): void {",
        "    this.ticks += 1;",
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    await runBundleOnce(projectDir, { sourcemap: false, profile: "speed", silent: true });

    write(
      "run_churn_probe.gd",
      [
        "extends SceneTree",
        "func _bucket_count(rt: Node) -> int:",
        "\tvar h: Dictionary = rt.call('get_runtime_health')",
        "\treturn int(h.get('fastSlotIndexBucketCount', -1))",
        "func _mat_count(rt: Node) -> int:",
        "\tvar h: Dictionary = rt.call('get_runtime_health')",
        "\treturn int(h.get('materializedFastScriptRecordCount', -1))",
        "func _failed_count(rt: Node) -> int:",
        "\tvar h: Dictionary = rt.call('get_runtime_health')",
        "\treturn int(h.get('failedDispatchCount', -1))",
        "func _init() -> void: call_deferred('_run')",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        "\tmain.name = 'Main'",
        "\troot.add_child(main)",
        "\tvar rt: Node = ClassDB.instantiate('GodotTSXRuntime')",
        "\trt.name = 'GodotTSXRuntime'",
        "\tmain.add_child(rt)",
        "\tvar s: Script = ResourceLoader.load('res://scripts/ts/ChurnNode.ts')",
        "\tvar alive: Array[Node3D] = []",
        `\tfor i in range(${LIVE_NODES}):`,
        "\t\tvar n := Node3D.new()",
        "\t\tn.set_script(s)",
        "\t\tmain.add_child(n)",
        "\t\talive.push_back(n)",
        "\tawait process_frame",
        "\tawait process_frame",
        "\tvar initial_buckets := _bucket_count(rt)",
        "\tvar churn_done := 0",
        `\tfor b in range(${CHURN_BATCHES}):`,
        `\t\tfor k in range(${CHURN_PER_BATCH}):`,
        "\t\t\tvar idx := 50 + (churn_done % 50)",
        "\t\t\tvar old_node: Node3D = alive[idx]",
        "\t\t\tmain.remove_child(old_node)",
        "\t\t\told_node.free()",
        "\t\t\tvar fresh := Node3D.new()",
        "\t\t\tfresh.set_script(s)",
        "\t\t\tmain.add_child(fresh)",
        "\t\t\talive[idx] = fresh",
        "\t\t\tchurn_done += 1",
        "\t\tawait process_frame",
        "\tvar post_churn_buckets := _bucket_count(rt)",
        "\tvar m_before := _mat_count(rt)",
        "\t# Verify O(1) index lookup still finds both an original permanent node (alive[0]) and a freshly churned node (alive[99]).",
        "\trt.call('set_debug_breakpoint', {'sourcePath': 'res://scripts/ts/NonMatching.ts', 'line': 999, 'enabled': true})",
        "\talive[0].notification(Node.NOTIFICATION_PROCESS)",
        "\tvar m_after_first := _mat_count(rt)",
        "\talive[alive.size() - 1].notification(Node.NOTIFICATION_PROCESS)",
        "\tvar m_after_second := _mat_count(rt)",
        "\trt.call('clear_debug_breakpoints')",
        "\tvar snap: Dictionary = rt.call('get_runtime_snapshot')",
        "\tvar snap_records: int = snap.get('scriptRecords', {}).size()",
        "\tvar failed := _failed_count(rt)",
        "\tfor n in alive:",
        "\t\tmain.remove_child(n)",
        "\t\tn.free()",
        "\tvar post_clear_buckets := _bucket_count(rt)",
        "\tprint('FAST_SLOT_CHURN_REPORT:' + JSON.stringify({",
        `\t\t'liveNodes': ${LIVE_NODES},`,
        "\t\t'churnCycles': churn_done,",
        "\t\t'initialBuckets': initial_buckets,",
        "\t\t'postChurnBuckets': post_churn_buckets,",
        "\t\t'postClearBuckets': post_clear_buckets,",
        "\t\t'matBefore': m_before,",
        "\t\t'firstLookupMatDelta': m_after_first - m_before,",
        "\t\t'secondLookupMatDelta': m_after_second - m_after_first,",
        "\t\t'snapshotRecordCount': snap_records,",
        "\t\t'failedDispatchCount': failed,",
        "\t}))",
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
      args: ["--headless", "--path", projectDir, "--script", "res://run_churn_probe.gd"],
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
      timeout: 180000,
    });
    const out = `${res.stdout || ""}\n${res.stderr || ""}`;
    assert.equal(res.status, 0, `Godot exited ${res.status}:\n${out}`);
    const line = out.split(/\r?\n/).find((l) => l.startsWith("FAST_SLOT_CHURN_REPORT:"));
    assert.ok(line, `Missing FAST_SLOT_CHURN_REPORT:\n${out}`);
    return JSON.parse(line.slice("FAST_SLOT_CHURN_REPORT:".length));
  } finally {
    try {
      fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {}
  }
}

async function main() {
  const overrideDir = process.env.GODOTTSX_TEST_ARTIFACT_DIR;
  let dllPath;
  if (overrideDir) {
    dllPath = path.join(path.resolve(overrideDir), "speed-test-probes", "godottsx_runtime.dll");
  } else {
    const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: true });
    assertNativeRuntimeArtifactFresh({
      root,
      ...def,
      artifactLabel: "windows-v8-speed-test-probes-slot-churn",
      requireProvenance: false,
    });
    dllPath = def.artifactPath;
  }
  const host = inspectCurrentValidationHost().commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const report = await runFastSlotChurnProbe(dllPath, host);
  console.log("FAST_SLOT_CHURN_REPORT:", JSON.stringify(report));

  assert.equal(report.churnCycles, TOTAL_CHURN, `Expected ${TOTAL_CHURN} churn cycles`);
  assert.equal(report.failedDispatchCount, 0, `Expected 0 failed dispatches, got ${report.failedDispatchCount}`);
  assert.ok(
    report.initialBuckets > 0,
    `Expected test-probes health counter fastSlotIndexBucketCount > 0, got ${report.initialBuckets}`,
  );
  assert.ok(
    report.postChurnBuckets > 0 && report.postChurnBuckets <= MAX_ALLOWED_BUCKETS,
    `Expected fastSlotIndexBucketCount <= ${MAX_ALLOWED_BUCKETS} after ${TOTAL_CHURN} create/destroy cycles with ${LIVE_NODES} live scripted nodes, got ${report.postChurnBuckets}`,
  );
  assert.equal(
    report.firstLookupMatDelta,
    1,
    `Expected O(1) lookup & materialization of original live node (alive[0]), got delta=${report.firstLookupMatDelta}`,
  );
  assert.equal(
    report.secondLookupMatDelta,
    1,
    `Expected O(1) lookup & materialization of freshly churned live node (alive[99]), got delta=${report.secondLookupMatDelta}`,
  );
  assert.equal(
    report.snapshotRecordCount,
    LIVE_NODES,
    `Expected ${LIVE_NODES} live script records in runtime snapshot after churn, got ${report.snapshotRecordCount}`,
  );
  console.log(
    `[PASS] speed test-probes RuntimeFastSlotTable kept fastSlotIndexBucketCount=${report.postChurnBuckets} (<= ${MAX_ALLOWED_BUCKETS}) across ${TOTAL_CHURN} create/destroy cycles with ${LIVE_NODES} live scripted nodes`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
