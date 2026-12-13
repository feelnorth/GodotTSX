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
        try {
          resolve({ statusCode: res.statusCode, json: JSON.parse(body) });
        } catch (err) {
          reject(new Error(`Invalid JSON from ${url}: ${err.message}\n${body}`));
        }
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

class MinimalCdpWsClient {
  constructor() {
    this.socket = null;
    this.recvBuf = Buffer.alloc(0);
    this.nextId = 1;
    this.pendingResponses = new Map();
    this.waiters = [];
    this.events = [];
  }

  connect(wsUrl) {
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
      this.socket = sock;
      let upgraded = false;
      sock.on("data", (chunk) => {
        this.recvBuf = Buffer.concat([this.recvBuf, chunk]);
        if (!upgraded) {
          const endIdx = this.recvBuf.indexOf("\r\n\r\n");
          if (endIdx < 0) return;
          const headers = this.recvBuf.slice(0, endIdx).toString("utf8");
          if (!headers.includes("101")) {
            reject(new Error(`WebSocket upgrade failed:\n${headers}`));
            return;
          }
          this.recvBuf = this.recvBuf.slice(endIdx + 4);
          upgraded = true;
          resolve();
        }
        this._drainFrames();
      });
      sock.on("error", reject);
    });
  }

  _drainFrames() {
    while (this.recvBuf.length >= 2) {
      const b0 = this.recvBuf[0];
      const b1 = this.recvBuf[1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.recvBuf.length < 4) return;
        len = this.recvBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.recvBuf.length < 10) return;
        len = Number(this.recvBuf.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.recvBuf.length < offset + len) return;
      const payload = this.recvBuf.slice(offset, offset + len);
      this.recvBuf = this.recvBuf.slice(offset + len);
      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString("utf8"));
        if (typeof msg.id === "number" && this.pendingResponses.has(msg.id)) {
          const p = this.pendingResponses.get(msg.id);
          this.pendingResponses.delete(msg.id);
          if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
          else p.resolve(msg.result || {});
        } else {
          this.events.push(msg);
          for (let i = 0; i < this.waiters.length; i += 1) {
            if (this.waiters[i].pred(msg)) {
              const w = this.waiters.splice(i, 1)[0];
              w.resolve(msg);
              break;
            }
          }
        }
      }
    }
  }

  sendCommand(method, params = {}) {
    const id = this.nextId++;
    const json = JSON.stringify({ id, method, params });
    const data = Buffer.from(json, "utf8");
    const mask = crypto.randomBytes(4);
    let header;
    if (data.length <= 125) {
      header = Buffer.from([0x81, 0x80 | data.length]);
    } else if (data.length <= 65535) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(data.length, 2);
    } else {
      throw new Error("Frame too large");
    }
    const masked = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
    return new Promise((resolve, reject) => {
      this.pendingResponses.set(id, { resolve, reject });
    });
  }

  waitForEvent(predOrMethod, timeoutMs = 15000) {
    const pred = typeof predOrMethod === "function"
      ? predOrMethod
      : (m) => m.method === predOrMethod;
    for (let i = 0; i < this.events.length; i += 1) {
      if (pred(this.events[i])) {
        return Promise.resolve(this.events[i]);
      }
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for CDP event`)), timeoutMs);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  }

  close() {
    if (this.socket) {
      const closeFrame = Buffer.from([0x88, 0x80, 0, 0, 0, 0]);
      try { this.socket.write(closeFrame); } catch {}
      try { this.socket.end(); } catch {}
      try { this.socket.destroy(); } catch {}
      this.socket = null;
    }
  }
}

async function prepareFixture(projectDir, profile, dllPath, projectGodotExtra = "") {
  const write = (rel, content) => {
    const full = path.join(projectDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  };
  write(
    "project.godot",
    `config_version=5\n\n[application]\nconfig/name="V8CdpHeadlessLazyTest"\n${projectGodotExtra}\n`,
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
    JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension", bindingProfile: profile }, null, 2) + "\n",
  );
  write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
  write(".godot/global_script_class_cache.cfg", "list=[]\n");

  const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
  fs.copyFileSync(dllPath, stagedDll);

  write(
    "scripts/ts/LazyCdpProbe.ts",
    [
      'import { GodotBehaviour, gdclass } from "godottsx/godot";',
      "",
      '@gdclass("LazyCdpProbe")',
      "export class LazyCdpProbe extends GodotBehaviour {",
      "  private tick = 0;",
      "  private checkedOnce = false;",
      "  _process(_delta: number): void {",
      "    this.tick += 1;",
      "    const nativeNode = this.getNativeNode();",
      '    if (!this.checkedOnce && nativeNode.hasMeta("run_cdp_check")) {',
      "      this.checkedOnce = true;",
      "      this.triggerDebuggerChecks();",
      "    }",
      "  }",
      "  triggerDebuggerChecks(): number {",
      "    const localBase = 21 * 2;",
      "    const afterStep = localBase + 8;",
      "    try {",
      '      throw new Error("LAZY_CDP_CAUGHT_EXCEPTION");',
      "    } catch (_err) {",
      '      console.log("lazy_cdp_console_ok:" + String(afterStep));',
      "    }",
      "    return afterStep;",
      "  }",
      "}",
      "",
    ].join("\n"),
  );

  await runBundleOnce(projectDir, { sourcemap: true, profile, silent: true });
}

async function runForProfile(profile) {
  const overrideDir = process.env.GODOTTSX_TEST_ARTIFACT_DIR;
  let dllPath;
  if (overrideDir) {
    dllPath = path.join(path.resolve(overrideDir), `${profile}-release`, "godottsx_runtime.dll");
  } else {
    const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, testProbes: false });
    assertNativeRuntimeArtifactFresh({ root, ...artifact, artifactLabel: `windows-v8-${profile}-cdp-lazy`, requireProvenance: false });
    dllPath = artifact.artifactPath;
  }
  const host = inspectCurrentValidationHost().commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  // 1. Headless without explicit auto_start_cdp must NOT auto-start CDP (even when GODOTTSX_EXPECTED_RUNTIME_ENGINE is unset)
  const dirNoAuto = path.join(root, `.generated-checks/v8-cdp-noauto-${profile}-${process.pid}-${Date.now()}`);
  try {
    const fallbackPort = await getFreePort();
    await prepareFixture(
      dirNoAuto,
      profile,
      dllPath,
      `[godottsx]\ndebugger/cdp_port=${fallbackPort}\n`,
    );
    fs.writeFileSync(
      path.join(dirNoAuto, "check_headless_noauto.gd"),
      [
        "extends SceneTree",
        "func _init() -> void: call_deferred('_run')",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        "\tmain.name = 'Main'",
        "\troot.add_child(main)",
        "\tvar rt: Node = ClassDB.instantiate('GodotTSXRuntime')",
        "\trt.name = 'GodotTSXRuntime'",
        "\tmain.add_child(rt)",
        "\tvar s: Script = ResourceLoader.load('res://scripts/ts/LazyCdpProbe.ts')",
        "\tvar n := Node.new()",
        "\tn.set_script(s)",
        "\tmain.add_child(n)",
        "\tawait process_frame",
        "\tawait process_frame",
        "\tvar cdp: Dictionary = rt.call('get_cdp_inspector_status')",
        "\tvar health: Dictionary = rt.call('get_runtime_health')",
        "\tvar hook: Dictionary = health.get('quickjs', {}).get('v8InspectorDebugHook', {})",
        "\tprint('HEADLESS_NOAUTO_REPORT:' + JSON.stringify({'displayServer': DisplayServer.get_name(), 'cdp': cdp, 'hookEnabled': bool(hook.get('enabled', false))}))",
        "\tmain.remove_child(n)",
        "\tn.free()",
        "\tmain.remove_child(rt)",
        "\trt.free()",
        "\troot.remove_child(main)",
        "\tmain.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );
    const userHome = path.join(dirNoAuto, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const cleanEnv = { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") };
    delete cleanEnv.GODOTTSX_INSPECTOR_PORT;
    delete cleanEnv.GODOTTSX_INSPECTOR_HOST;
    delete cleanEnv.GODOTTSX_INSPECTOR_WAIT;
    delete cleanEnv.GODOTTSX_EXPECTED_RUNTIME_ENGINE;
    const cmd = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", dirNoAuto, "--script", "res://check_headless_noauto.gd"],
      cwd: root,
    });
    const res = spawnSync(cmd.executable, cmd.args, {
      cwd: cmd.cwd,
      env: cleanEnv,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    const out = `${res.stdout || ""}\n${res.stderr || ""}`;
    assert.equal(res.status, 0, `[${profile}] Headless check exited ${res.status}:\n${out}`);
    const markerLine = out.split(/\r?\n/).find((l) => l.startsWith("HEADLESS_NOAUTO_REPORT:"));
    assert.ok(markerLine, `[${profile}] Missing HEADLESS_NOAUTO_REPORT:\n${out}`);
    const report = JSON.parse(markerLine.slice("HEADLESS_NOAUTO_REPORT:".length));
    assert.equal(String(report.displayServer).toLowerCase(), "headless");
    assert.equal(
      report.cdp.active,
      false,
      `[${profile}] Headless DisplayServer without explicit auto_start_cdp must NOT auto-start CDP: ${JSON.stringify(report)}`,
    );
    assert.equal(report.hookEnabled, false);
  } finally {
    try { fs.rmSync(dirNoAuto, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }

  // 2. Explicit auto_start_cdp=true in headless starts TCP listener with debug_hook_enabled=false until WS client connects,
  //    then supports breakpoint, stepOver, setPauseOnExceptions, and Runtime.consoleAPICalled after connecting!
  const dirLazy = path.join(root, `.generated-checks/v8-cdp-lazy-${profile}-${process.pid}-${Date.now()}`);
  let child = null;
  try {
    const port = await getFreePort();
    await prepareFixture(
      dirLazy,
      profile,
      dllPath,
      `[godottsx]\ndebugger/auto_start_cdp=true\ndebugger/cdp_port=${port}\n`,
    );
    const outMod = path.join(dirLazy, "bundle/scripts/ts/LazyCdpProbe.js");
    const modLines = fs.readFileSync(outMod, "utf8").split(/\r?\n/);
    const bpLine0 = modLines.findIndex((l) => l.includes("const localBase = 21 * 2;"));
    assert.ok(bpLine0 >= 0, "Could not locate localBase line in compiled LazyCdpProbe.js");

    const triggerFlag = path.join(dirLazy, "run_trigger.flag").replace(/\\/g, "/");
    const finishFlag = path.join(dirLazy, "finish.flag").replace(/\\/g, "/");
    fs.writeFileSync(
      path.join(dirLazy, "run_lazy_cdp.gd"),
      [
        "extends SceneTree",
        "func _init() -> void: call_deferred('_run')",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        "\tmain.name = 'Main'",
        "\troot.add_child(main)",
        "\tvar rt: Node = ClassDB.instantiate('GodotTSXRuntime')",
        "\trt.name = 'GodotTSXRuntime'",
        "\tmain.add_child(rt)",
        "\tvar s: Script = ResourceLoader.load('res://scripts/ts/LazyCdpProbe.ts')",
        "\tvar n := Node.new()",
        "\tn.set_script(s)",
        "\tmain.add_child(n)",
        "\tfor _i in range(5): await process_frame",
        "\tvar cdp0: Dictionary = rt.call('get_cdp_inspector_status')",
        "\tvar hook0: Dictionary = rt.call('get_runtime_health').get('quickjs', {}).get('v8InspectorDebugHook', {})",
        "\tprint('PRE_CONNECT_STATE:' + JSON.stringify({'cdp': cdp0, 'hookEnabled': bool(hook0.get('enabled', false))}))",
        `\twhile not FileAccess.file_exists('${triggerFlag}'):`,
        "\t\tawait process_frame",
        "\tn.set_meta('run_cdp_check', true)",
        "\tawait process_frame",
        "\tawait process_frame",
        "\tvar hook1: Dictionary = rt.call('get_runtime_health').get('quickjs', {}).get('v8InspectorDebugHook', {})",
        "\tvar entries: Array = rt.call('get_recent_console_entries')",
        "\tvar saw_console := false",
        "\tfor item in entries:",
        "\t\tif item is Dictionary and String(item.get('message', '')).contains('lazy_cdp_console_ok:50'):",
        "\t\t\tsaw_console = true",
        "\tprint('TRIGGER_DONE:' + JSON.stringify({'sawConsole': saw_console, 'hookEnabled': bool(hook1.get('enabled', false))}))",
        `\twhile not FileAccess.file_exists('${finishFlag}'):`,
        "\t\tawait process_frame",
        "\tfor _i in range(4): await process_frame",
        "\tvar cdp2: Dictionary = rt.call('get_cdp_inspector_status')",
        "\tvar hook2: Dictionary = rt.call('get_runtime_health').get('quickjs', {}).get('v8InspectorDebugHook', {})",
        "\tprint('POST_DISCONNECT_STATE:' + JSON.stringify({'cdp': cdp2, 'hookEnabled': bool(hook2.get('enabled', false))}))",
        "\tmain.remove_child(n)",
        "\tn.free()",
        "\tmain.remove_child(rt)",
        "\trt.free()",
        "\troot.remove_child(main)",
        "\tmain.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );

    const userHome = path.join(dirLazy, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const cleanEnv = { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") };
    delete cleanEnv.GODOTTSX_INSPECTOR_PORT;
    delete cleanEnv.GODOTTSX_INSPECTOR_WAIT;
    delete cleanEnv.GODOTTSX_EXPECTED_RUNTIME_ENGINE;
    const cmd = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", dirLazy, "--script", "res://run_lazy_cdp.gd", "--quit-after", "600"],
      cwd: root,
    });
    child = spawn(cmd.executable, cmd.args, { cwd: cmd.cwd, env: cleanEnv, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

    // Wait for PRE_CONNECT_STATE line
    let preState = null;
    for (let i = 0; i < 150; i += 1) {
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith("PRE_CONNECT_STATE:"));
      if (line) {
        preState = JSON.parse(line.slice("PRE_CONNECT_STATE:".length));
        break;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.ok(preState, `[${profile}] Timed out waiting for PRE_CONNECT_STATE:\n${stdout}\n${stderr}`);
    assert.equal(preState.cdp.active, true, `[${profile}] Explicit auto_start_cdp=true must start CDP even in headless`);
    assert.equal(preState.cdp.listening, true);
    assert.equal(preState.cdp.connected, false);
    assert.equal(
      preState.hookEnabled,
      false,
      `[${profile}] Lazy CDP must keep debug_hook_enabled=false before a WebSocket debugger connects!`,
    );

    const listRes = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
    assert.equal(listRes.statusCode, 200);
    const wsUrl = listRes.json[0].webSocketDebuggerUrl;

    // Connect live WebSocket debugger mid-session!
    const ws = new MinimalCdpWsClient();
    await ws.connect(wsUrl);
    await ws.sendCommand("Runtime.enable");
    await ws.sendCommand("Debugger.enable");
    await ws.sendCommand("Debugger.setPauseOnExceptions", { state: "all" });

    const fileUrl = "file:///" + outMod.replace(/\\/g, "/");
    const bp = await ws.sendCommand("Debugger.setBreakpointByUrl", {
      url: fileUrl,
      lineNumber: bpLine0,
      columnNumber: 0,
    });
    assert.ok(bp.breakpointId, `[${profile}] Expected valid breakpointId after lazy attach`);

    const pausedBpPromise = ws.waitForEvent((m) => m.method === "Debugger.paused", 15000);
    fs.writeFileSync(path.join(dirLazy, "run_trigger.flag"), "1", "utf8");

    // 2a. Breakpoint hit
    const paused1 = await pausedBpPromise;
    assert.equal(paused1.params.callFrames[0].location.lineNumber, bpLine0, `[${profile}] Breakpoint line mismatch`);
    ws.events.length = 0;

    // 2b. Single-step + local variable inspection
    const pausedStepPromise = ws.waitForEvent((m) => m.method === "Debugger.paused", 15000);
    await ws.sendCommand("Debugger.stepOver");
    const paused2 = await pausedStepPromise;
    const evalLocal = await ws.sendCommand("Debugger.evaluateOnCallFrame", {
      callFrameId: paused2.params.callFrames[0].callFrameId,
      expression: "localBase",
    });
    assert.equal(evalLocal.result && evalLocal.result.value, 42, `[${profile}] Expected localBase === 42 after stepOver`);
    ws.events.length = 0;

    // 2c. Exception pause + console forwarding
    const pausedExcPromise = ws.waitForEvent((m) => m.method === "Debugger.paused" && m.params && m.params.reason === "exception", 15000);
    const consolePromise = ws.waitForEvent((m) => m.method === "Runtime.consoleAPICalled", 15000);
    await ws.sendCommand("Debugger.resume");

    const pausedExc = await pausedExcPromise;
    assert.equal(pausedExc.params.reason, "exception", `[${profile}] Expected pause on thrown exception`);
    await ws.sendCommand("Debugger.setPauseOnExceptions", { state: "none" });
    await ws.sendCommand("Debugger.resume");

    const consoleEvt = await consolePromise;
    const joinedArgs = ((consoleEvt.params && consoleEvt.params.args) || [])
      .map((a) => String(a.value ?? a.description ?? ""))
      .join(" ");
    assert.match(joinedArgs, /lazy_cdp_console_ok:50/, `[${profile}] Expected Runtime.consoleAPICalled over CDP WS`);

    // Wait for TRIGGER_DONE
    let triggerDone = null;
    for (let i = 0; i < 150; i += 1) {
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith("TRIGGER_DONE:"));
      if (line) {
        triggerDone = JSON.parse(line.slice("TRIGGER_DONE:".length));
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(triggerDone, `[${profile}] Missing TRIGGER_DONE:\n${stdout}\n${stderr}`);
    assert.equal(triggerDone.sawConsole, true);
    assert.equal(triggerDone.hookEnabled, true);

    // Disconnect debugger and verify hook disables cleanly
    ws.close();
    await new Promise((r) => setTimeout(r, 120));
    fs.writeFileSync(path.join(dirLazy, "finish.flag"), "1", "utf8");

    const exitCode = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`[${profile}] Godot exit timed out`)), 15000);
      child.on("close", (code) => { clearTimeout(t); resolve(code); });
    });
    assert.equal(exitCode, 0, `[${profile}] Exited ${exitCode}:\n${stdout}\n${stderr}`);
    const postLine = stdout.split(/\r?\n/).find((l) => l.startsWith("POST_DISCONNECT_STATE:"));
    assert.ok(postLine, `[${profile}] Missing POST_DISCONNECT_STATE:\n${stdout}`);
    const postState = JSON.parse(postLine.slice("POST_DISCONNECT_STATE:".length));
    assert.equal(postState.cdp.connected, false);
    assert.equal(postState.hookEnabled, false, `[${profile}] Disconnecting WS debugger should restore debug_hook_enabled=false`);
  } finally {
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    try { fs.rmSync(dirLazy, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
  }
}

async function main() {
  for (const profile of ["compact", "speed"]) {
    await runForProfile(profile);
    console.log(`[PASS] ${profile}: headless auto-CDP suppression + explicit auto_start_cdp lazy hook + full WS debugger checks`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
