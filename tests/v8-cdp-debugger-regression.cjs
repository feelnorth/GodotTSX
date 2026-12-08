#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");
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

  waitForEvent(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for CDP event ${method}`)), timeoutMs);
      this.waiters.push({
        pred: (m) => m.method === method,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  }

  close() {
    if (this.socket) {
      try { this.socket.destroy(); } catch {}
      this.socket = null;
    }
  }
}

async function runCdpBreakpointTest() {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: false });
  assertNativeRuntimeArtifactFresh({ root, ...artifact, artifactLabel: "windows-v8-compact-cdp", requireProvenance: false });
  const defaultOfficialBin = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find((c) => c && fs.existsSync(c));
  const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const port = await getFreePort();
  const projectDir = path.join(root, `.generated-checks/v8-cdp-debugger-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });
  const ts = require(path.join(root, "node_modules/typescript"));
  let child = null;

  try {
    const write = (rel, content) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    };
    write("project.godot", 'config_version=5\n\n[application]\nconfig/name="V8CdpDebuggerTest"\n');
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
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension" }, null, 2) + "\n",
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(artifact.artifactPath, stagedDll);

    write(
      "scripts/ts/HelperMath.ts",
      [
        "export function computeBonus(base: number): number {",
        "  return base * 2;",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "scripts/ts/CdpProbeBehaviour.ts",
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        'import { computeBonus } from "./HelperMath.js";',
        "",
        '@gdclass("CdpProbeBehaviour")',
        "export class CdpProbeBehaviour extends GodotBehaviour {",
        "  _ready(): void {",
        "    const heroPower = 42 + 8;",
        "    const nextStepVal = computeBonus(heroPower);",
        '    console.log("cdp_probe_done:" + String(nextStepVal));',
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    // Verify Cocos-style per-file incremental dev compilation:
    // 1) Initial build compiles both .ts files
    const b1 = await runBundleOnce(projectDir, { sourcemap: true, profile: "compact" });
    assert.equal(b1.mode, "dev-per-file-incremental");
    assert.equal(b1.rebuiltCount, 2);
    assert.equal(b1.cachedCount, 0);

    // 2) No-op build hits cache on all .ts files (0 transpiles)
    const b2 = await runBundleOnce(projectDir, { sourcemap: true, profile: "compact" });
    assert.equal(b2.rebuiltCount, 0);
    assert.equal(b2.cachedCount, 2);

    // 3) Modifying ONLY CdpProbeBehaviour.ts recompiles ONLY that 1 file (HelperMath.ts cached)
    const probeTsPath = path.join(projectDir, "scripts/ts/CdpProbeBehaviour.ts");
    const bumpedTime = new Date(Date.now() + 5000);
    fs.utimesSync(probeTsPath, bumpedTime, bumpedTime);
    const b3 = await runBundleOnce(projectDir, { sourcemap: true, profile: "compact" });
    assert.equal(b3.rebuiltCount, 1);
    assert.equal(b3.cachedCount, 1);
    assert.deepEqual(b3.rebuiltFiles, ["scripts/ts/CdpProbeBehaviour.ts"]);

    const outProbeMod = path.join(projectDir, "bundle/scripts/ts/CdpProbeBehaviour.js");
    assert.ok(fs.existsSync(outProbeMod), "Per-file CdpProbeBehaviour.js must exist");
    assert.ok(fs.existsSync(outProbeMod + ".map"), "Per-file CdpProbeBehaviour.js.map must exist");
    const probeLines = fs.readFileSync(outProbeMod, "utf8").split(/\r?\n/);
    const targetLine0Based = probeLines.findIndex((l) => l.includes("const heroPower = 42 + 8;"));
    assert.ok(targetLine0Based >= 0, "Could not locate heroPower line inside per-file CdpProbeBehaviour.js");

    write(
      "run.gd",
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _run() -> void:",
        "\tvar main := Node.new()",
        '\tmain.name = "Main"',
        "\troot.add_child(main)",
        '\tvar rt: Node = ClassDB.instantiate("GodotTSXRuntime")',
        '\trt.name = "GodotTSXRuntime"',
        "\tmain.add_child(rt)",
        '\tvar res_as_resource: Resource = ResourceLoader.load("res://scripts/ts/CdpProbeBehaviour.ts", "Resource")',
        '\tassert(res_as_resource != null, "ResourceLoader.load with Resource hint must succeed for .ts")',
        '\tvar s: Script = ResourceLoader.load("res://scripts/ts/CdpProbeBehaviour.ts")',
        "\tvar probe := Node.new()",
        "\tprobe.set_script(s)",
        "\tmain.add_child(probe)",
        "\tfor _i in range(4):",
        "\t\tawait process_frame",
        '\tvar entries: Array = rt.call("get_recent_console_entries")',
        "\tfor item in entries:",
        "\t\tif item is Dictionary:",
        '\t\t\tprint(String(item.get("message", "")))',
        "\tmain.remove_child(probe)",
        "\tprobe.free()",
        "\tmain.remove_child(rt)",
        "\trt.free()",
        "\troot.remove_child(main)",
        "\tmain.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "300"],
      cwd: root,
    });

    child = spawn(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_INSPECTOR_PORT: String(port),
        GODOTTSX_INSPECTOR_HOST: "127.0.0.1",
        GODOTTSX_INSPECTOR_WAIT: "1",
        GODOTTSX_INSPECTOR_WAIT_TIMEOUT_MS: "15000",
        GODOTTSX_ECHO_CONSOLE: "1",
      },
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

    // Poll /json/list until Godot CDP server is listening
    let targets = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const listRes = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
        if (listRes.statusCode === 200 && Array.isArray(listRes.json) && listRes.json.length > 0) {
          targets = listRes.json;
          break;
        }
      } catch {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
    assert.ok(targets, `CDP HTTP /json/list did not respond on port ${port}.\n${stdout}\n${stderr}`);
    const versionRes = await httpGetJson(`http://127.0.0.1:${port}/json/version`);
    assert.equal(versionRes.json["Protocol-Version"], "1.3");
    const wsUrl = targets[0].webSocketDebuggerUrl;
    assert.match(wsUrl, new RegExp(`ws://127\\.0\\.0\\.1:${port}/godottsx`));

    const ws = new MinimalCdpWsClient();
    await ws.connect(wsUrl);
    await ws.sendCommand("Runtime.enable");
    await ws.sendCommand("Debugger.enable");

    const fileUrlPrefix = "file:///" + outProbeMod.replace(/\\/g, "/");
    const bp = await ws.sendCommand("Debugger.setBreakpointByUrl", {
      url: fileUrlPrefix,
      lineNumber: targetLine0Based,
      columnNumber: 0,
    });
    assert.ok(bp.breakpointId, "Expected valid V8 breakpointId");

    const consoleApiPromise = ws.waitForEvent("Runtime.consoleAPICalled", 15000);
    const pausedPromise = ws.waitForEvent("Debugger.paused", 15000);
    await ws.sendCommand("Runtime.runIfWaitingForDebugger");

    const paused1 = await pausedPromise;
    const callFrames = paused1.params && paused1.params.callFrames;
    assert.ok(Array.isArray(callFrames) && callFrames.length > 0, "Expected non-empty callFrames on breakpoint pause");
    const topFrame = callFrames[0];
    assert.equal(topFrame.location.lineNumber, targetLine0Based, "Breakpoint lineNumber must match 1:1 (no +2 Function offset!)");

    // Verify V8 Debugger.scriptParsed emitted sourceMapURL for per-file module!
    const parsedProbeScript = ws.events.find(
      (e) =>
        e.method === "Debugger.scriptParsed" &&
        e.params &&
        String(e.params.url || "").endsWith("bundle/scripts/ts/CdpProbeBehaviour.js"),
    );
    assert.ok(parsedProbeScript, "Expected Debugger.scriptParsed for per-file CdpProbeBehaviour.js");
    assert.match(
      String(parsedProbeScript.params.sourceMapURL || ""),
      /file:\/\/\/.*bundle\/scripts\/ts\/CdpProbeBehaviour\.js\.map$/,
      `Expected full file:/// sourceMapURL on Debugger.scriptParsed, got: ${JSON.stringify(parsedProbeScript.params)}`,
    );

    // Step over `const heroPower = 42 + 8;` then evaluate `heroPower` in paused scope
    const stepPausedPromise = ws.waitForEvent("Debugger.paused", 15000);
    await ws.sendCommand("Debugger.stepOver");
    const paused2 = await stepPausedPromise;
    const stepFrame = paused2.params.callFrames[0];
    const evalRes = await ws.sendCommand("Debugger.evaluateOnCallFrame", {
      callFrameId: stepFrame.callFrameId,
      expression: "heroPower",
    });
    assert.equal(evalRes.result && evalRes.result.value, 50, "Expected evaluated local variable heroPower === 50");

    await ws.sendCommand("Debugger.resume");

    const consoleEvt = await consoleApiPromise;
    const consoleArgs = (consoleEvt.params && consoleEvt.params.args) || [];
    const joinedConsole = consoleArgs.map((a) => String(a.value ?? a.description ?? "")).join(" ");
    assert.match(joinedConsole, /cdp_probe_done:100/, `Expected Runtime.consoleAPICalled over CDP WS, got: ${joinedConsole}`);

    const exitCode = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Godot child exit timed out")), 15000);
      child.on("close", (code) => {
        clearTimeout(t);
        resolve(code);
      });
    });
    ws.close();
    assert.equal(exitCode, 0, `Godot exited non-zero (${exitCode}):\n${stdout}\n${stderr}`);
    assert.match(stdout, /\[TS\] cdp_probe_done:100/, `Expected Godot stdout [TS] console echo:\n${stdout}\n${stderr}`);
    assert.doesNotMatch(`${stdout}\n${stderr}`, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|Leaked instance:/u);
    console.log(`V8 CDP 9229 debugger regression passed (port=${port}, breakpointLine=${targetLine0Based}, heroPower=50, sourceMapURL+consoleAPI verified).`);
  } finally {
    if (child && child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // ignore kill error
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    try {
      fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // ignore transient Windows DLL unlock latency on temp cleanup
    }
  }
}

runCdpBreakpointTest().catch((err) => {
  console.error(err);
  process.exit(1);
});
