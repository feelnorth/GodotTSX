#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { runBundleOnce } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try { resolve({ statusCode: res.statusCode, json: JSON.parse(body) }); }
        catch (err) { reject(err); }
      });
    }).on("error", reject);
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
    srv.on("error", reject);
  });
}

function connectRawWs(wsUrl) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(wsUrl);
    const key = crypto.randomBytes(16).toString("base64");
    const sock = net.createConnection({ host: parsed.hostname, port: Number(parsed.port) }, () => {
      sock.write(
        `GET ${parsed.pathname || "/"} HTTP/1.1\r\n` +
        `Host: ${parsed.host}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let buf = Buffer.alloc(0);
    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf("\r\n\r\n");
      if (idx >= 0) {
        const hdr = buf.slice(0, idx).toString("utf8");
        if (!hdr.includes("101")) reject(new Error(`WS upgrade failed: ${hdr}`));
        else resolve(sock);
      }
    });
    sock.on("error", reject);
  });
}

async function main() {
  const overrideDir = process.env.GODOTTSX_TEST_ARTIFACT_DIR;
  let dllPath;
  if (overrideDir) {
    dllPath = path.join(path.resolve(overrideDir), "compact-release", "godottsx_runtime.dll");
  } else {
    const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: false });
    assertNativeRuntimeArtifactFresh({ root, ...def, artifactLabel: "windows-v8-compact-lifecycle-history", requireProvenance: false });
    dllPath = def.artifactPath;
  }
  const host = inspectCurrentValidationHost().commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const projectDir = path.join(root, `.generated-checks/v8-compact-lifecycle-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });
  let child = null;
  let wsSock = null;

  try {
    const port = await getFreePort();
    const write = (rel, content) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    };
    write(
      "project.godot",
      `config_version=5\n\n[application]\nconfig/name="V8CompactLifecycleHistoryTest"\n\n[godottsx]\ndebugger/auto_start_cdp=false\n`,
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
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension", bindingProfile: "compact" }, null, 2) + "\n",
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(dllPath, stagedDll);

    write(
      "scripts/ts/CompactWorker.ts",
      [
        'import { GodotBehaviour, Node3D, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "CompactWorker", base: "Node3D" })',
        "export class CompactWorker extends GodotBehaviour<Node3D> {",
        "  private steps = 0;",
        "  _process(_delta: number): void {",
        "    this.steps += 1;",
        "    const n = this.getNativeNode<Node3D>();",
        '    n.setMeta("steps", this.steps);',
        '    if (n.hasMeta("throw_once")) {',
        '      n.removeMeta("throw_once");',
        '      throw new Error("COMPACT_PROCESS_THROW_PROBE");',
        "    }",
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    await runBundleOnce(projectDir, { sourcemap: true, profile: "compact", silent: true });

    const attachedFlag = path.join(projectDir, "ws_attached.flag").replace(/\\/g, "/");
    write(
      "run_compact_checks.gd",
      [
        "extends SceneTree",
        "func _counts(rt: Node) -> Dictionary:",
        "\tvar snap: Dictionary = rt.call('get_runtime_snapshot')",
        "\tvar rep: Dictionary = rt.call('get_runtime_stability_report')",
        "\tvar arena: Dictionary = rep.get('health', {}).get('quickjs', {}).get('typedObjectArena', {})",
        "\tvar ps: Dictionary = snap.get('dispatcherStats', {}).get('payloadStore', {})",
        "\treturn {",
        "\t\t'instanceCount': int(snap.get('instanceCount', -1)),",
        "\t\t'scriptRecordCount': Dictionary(snap.get('scriptRecords', {})).size(),",
        "\t\t'payloadStoreTotal': int(ps.get('total', -1)),",
        "\t\t'arenaActive': int(arena.get('activeRecordCount', -1)),",
        "\t\t'recentEventCount': int(rep.get('recentEventCount', -1)),",
        "\t\t'recentDispatchResultCount': int(rep.get('recentDispatchResultCount', -1)),",
        "\t\t'dispatchCount': int(rep.get('dispatchCount', -1)),",
        "\t\t'failedDispatchCount': int(rep.get('failedDispatchCount', -1)),",
        "\t}",
        "func _init() -> void: call_deferred('_run')",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        "\tmain.name = 'Main'",
        "\troot.add_child(main)",
        "\tvar rt: Node = ClassDB.instantiate('GodotTSXRuntime')",
        "\trt.name = 'GodotTSXRuntime'",
        "\tmain.add_child(rt)",
        "\tvar s: Script = ResourceLoader.load('res://scripts/ts/CompactWorker.ts')",
        "\tvar base_nodes: Array[Node3D] = []",
        "\tfor i in range(3):",
        "\t\tvar n := Node3D.new()",
        "\t\tn.set_script(s)",
        "\t\tmain.add_child(n)",
        "\t\tbase_nodes.push_back(n)",
        "\tfor _f in range(6): await process_frame",
        "\trt.call('run_runtime_gc')",
        "\tvar baseline := _counts(rt)",
        "\tvar temp_nodes: Array[Node3D] = []",
        "\tfor i in range(12):",
        "\t\tvar tn := Node3D.new()",
        "\t\ttn.set_script(s)",
        "\t\tmain.add_child(tn)",
        "\t\ttemp_nodes.push_back(tn)",
        "\tfor _f in range(15): await process_frame",
        "\tvar during_churn := _counts(rt)",
        "\tfor tn in temp_nodes:",
        "\t\tmain.remove_child(tn)",
        "\t\ttn.free()",
        "\ttemp_nodes.clear()",
        "\tfor _f in range(6): await process_frame",
        "\trt.call('run_runtime_gc')",
        "\tvar after_churn := _counts(rt)",
        "\tvar steps0 := int(base_nodes[0].get_meta('steps', 0))",
        "\t# Verify unconnected _process exception reporting matches full generic/debug _process exception reporting!",
        "\tbase_nodes[0].set_meta('throw_once', true)",
        "\tawait process_frame",
        "\tvar diags1: Array = rt.call('get_recent_diagnostics')",
        "\tvar frame_throw_diag: Dictionary = diags1.back() if diags1.size() > 0 else {}",
        "\tvar failed_after_frame_throw := int(rt.call('get_runtime_stability_report').get('failedDispatchCount', -1))",
        "\trt.call('set_debug_breakpoint', {'sourcePath': 'res://scripts/ts/NonMatching.ts', 'line': 999, 'enabled': true})",
        "\tbase_nodes[0].set_meta('throw_once', true)",
        "\tawait process_frame",
        "\trt.call('clear_debug_breakpoints')",
        "\tvar diags2: Array = rt.call('get_recent_diagnostics')",
        "\tvar explicit_throw_diag: Dictionary = diags2.back() if diags2.size() > 0 else {}",
        "\tvar failed_after_second_throw := int(rt.call('get_runtime_stability_report').get('failedDispatchCount', -1))",
        `\tvar cdp_start: Dictionary = rt.call('start_cdp_inspector', ${port}, '127.0.0.1', false)`,
        "\tprint('READY_FOR_WS:' + JSON.stringify({'cdp': cdp_start}))",
        `\twhile not FileAccess.file_exists('${attachedFlag}'):`,
        "\t\tawait process_frame",
        "\tfor _f in range(4): await process_frame",
        "\tvar snap_dbg: Dictionary = rt.call('get_runtime_snapshot')",
        "\tvar dbg_events: Array = snap_dbg.get('recentEvents', [])",
        "\tvar dbg_results: Array = snap_dbg.get('recentDispatchResults', [])",
        "\tprint('COMPACT_LIFECYCLE_REPORT:' + JSON.stringify({",
        "\t\t'baseline': baseline,",
        "\t\t'duringChurn': during_churn,",
        "\t\t'afterChurn': after_churn,",
        "\t\t'steps0': steps0,",
        "\t\t'failedAfterFrameThrow': failed_after_frame_throw,",
        "\t\t'failedAfterSecondThrow': failed_after_second_throw,",
        "\t\t'frameThrowDiag': frame_throw_diag,",
        "\t\t'explicitThrowDiag': explicit_throw_diag,",
        "\t\t'dbgEventCount': dbg_events.size(),",
        "\t\t'dbgResultCount': dbg_results.size(),",
        "\t}))",
        "\tfor n in base_nodes:",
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
      args: ["--headless", "--path", projectDir, "--script", "res://run_compact_checks.gd", "--quit-after", "600"],
      cwd: root,
    });
    child = spawn(cmd.executable, cmd.args, {
      cwd: cmd.cwd,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

    let readyWs = false;
    for (let i = 0; i < 150; i += 1) {
      if (stdout.includes("READY_FOR_WS:")) {
        readyWs = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.ok(readyWs, `Timed out waiting for READY_FOR_WS:\n${stdout}\n${stderr}`);

    const listRes = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
    wsSock = await connectRawWs(listRes.json[0].webSocketDebuggerUrl);
    fs.writeFileSync(path.join(projectDir, "ws_attached.flag"), "1", "utf8");

    const exitCode = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Godot exit timed out")), 20000);
      child.on("close", (code) => { clearTimeout(t); resolve(code); });
    });
    assert.equal(exitCode, 0, `Godot exited ${exitCode}:\n${stdout}\n${stderr}`);

    const line = stdout.split(/\r?\n/).find((l) => l.startsWith("COMPACT_LIFECYCLE_REPORT:"));
    assert.ok(line, `Missing COMPACT_LIFECYCLE_REPORT:\n${stdout}`);
    const report = JSON.parse(line.slice("COMPACT_LIFECYCLE_REPORT:".length));

    // 1. Event history NOT recorded during normal unconnected compact frames!
    assert.equal(
      report.baseline.recentEventCount,
      0,
      `compact without debugger must record 0 recentEvents (got ${report.baseline.recentEventCount})`,
    );
    assert.equal(
      report.baseline.recentDispatchResultCount,
      0,
      `compact without debugger must record 0 recentDispatchResults (got ${report.baseline.recentDispatchResultCount})`,
    );
    assert.equal(report.afterChurn.recentEventCount, 0);
    assert.equal(report.afterChurn.recentDispatchResultCount, 0);
    assert.ok(report.steps0 >= 25, `Expected _process to execute >= 25 frames, got ${report.steps0}`);

    // 2. Record counts return to exact baseline after running multiple frames & churning nodes!
    assert.equal(report.duringChurn.instanceCount, 15);
    assert.equal(report.afterChurn.instanceCount, report.baseline.instanceCount, "instanceCount must return to baseline");
    assert.equal(report.afterChurn.scriptRecordCount, report.baseline.scriptRecordCount, "scriptRecordCount must return to baseline");
    assert.equal(report.afterChurn.payloadStoreTotal, report.baseline.payloadStoreTotal, "payloadStoreTotal must return to baseline");
    assert.equal(report.afterChurn.arenaActive, report.baseline.arenaActive, "arenaActiveRecordCount must return to baseline");

    // 3. _process exception report format matches full generic/debug _process exception reporting!
    assert.equal(report.failedAfterFrameThrow, 1);
    assert.equal(report.failedAfterSecondThrow, 2);
    for (const key of ["code", "severity", "phase", "className", "sourcePath", "eventType", "methodId", "diagnosticSchemaVersion"]) {
      assert.equal(
        report.frameThrowDiag[key],
        report.explicitThrowDiag[key],
        `Exception diagnostic field '${key}' mismatch: frame=${JSON.stringify(report.frameThrowDiag)} vs explicit=${JSON.stringify(report.explicitThrowDiag)}`,
      );
    }
    assert.match(String(report.frameThrowDiag.message || ""), /COMPACT_PROCESS_THROW_PROBE/);
    assert.equal(report.frameThrowDiag.message, report.explicitThrowDiag.message);

    // 4. When debugger connects over CDP WS, lifecycle events & results ARE recorded as expected!
    assert.ok(report.dbgEventCount > 0, `Expected recentEvents > 0 after debugger connected, got ${report.dbgEventCount}`);
    assert.ok(report.dbgResultCount > 0, `Expected recentDispatchResults > 0 after debugger connected, got ${report.dbgResultCount}`);

    console.log("[PASS] compact lifecycle skips unconnected event history, preserves _process exception reporting, emits events on debugger attach, and restores baseline record counts");
  } finally {
    if (wsSock) { try { wsSock.destroy(); } catch {} }
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    try { fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
