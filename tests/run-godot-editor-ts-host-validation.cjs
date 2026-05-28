#!/usr/bin/env node
"use strict";

const childProcess = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "godot-editor-ts-host", "bundle");
const port = 19082;
let host = null;

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  fs.rmSync(path.dirname(outputDir), { recursive: true, force: true });
  buildMiniGameJsResources({ root, sourceDir: "sample-game/puerts-basketball", outputDir });
  fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

  host = childProcess.spawn(process.execPath, [
    "tools/editor-ts-host/editor-ts-host.cjs",
    "--bundle",
    path.join(outputDir, "entry.js"),
    "--port",
    String(port),
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });

  let stdout = "";
  let stderr = "";
  host.stdout.on("data", chunk => { stdout += chunk; });
  host.stderr.on("data", chunk => { stderr += chunk; });

  try {
    for (let i = 0; i < 60 && !stdout.includes("editor-ts-host-listening"); i += 1) {
      if (host.exitCode !== null) {
        break;
      }
      await wait(100);
    }
    if (!stdout.includes("editor-ts-host-listening")) {
      throw new Error(`Editor TS Host did not start.\nstdout=${stdout}\nstderr=${stderr}`);
    }

    const env = {
      ...process.env,
      JSBRADGE_EDITOR_TS_HOST_ENABLED: "1",
      JSBRADGE_EDITOR_TS_HOST_PORT: String(port),
      JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION: "1",
    };
    const result = childProcess.spawnSync("node", ["tests/run-godot-basketball-validation.cjs"], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: "pipe",
      timeout: 180000,
      windowsHide: true,
    });

    if (result.stdout) {
      process.stdout.write(result.stdout);
    }
    if (result.stderr) {
      process.stderr.write(result.stderr);
    }
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`Godot editor TS Host validation failed with exit code ${result.status}.`);
    }
    if (!result.stdout.includes("basketball_editor_ts_host_connected")) {
      throw new Error("Godot validation did not prove editor TS Host connection.");
    }
    if (!result.stdout.includes("basketball_editor_ts_host_no_gdscript_ball_before_ts_start")) {
      throw new Error("Godot validation did not prove TS Host mode starts without a GDScript-owned ball.");
    }
    if (!result.stdout.includes("basketball_editor_ts_host_ts_ball_spawned_event")) {
      throw new Error("Godot validation did not prove TS runtime logged the Basketball spawn.");
    }
    if (!result.stdout.includes("basketball_editor_ts_host_ts_spawned_ball")) {
      throw new Error("Godot validation did not prove TS spawned Basketball ball.");
    }
    console.log("Godot editor TS Host validation passed.");
  } finally {
    await stopHostAndVerifyPortReleased(port);
  }
}

async function stopHostAndVerifyPortReleased(portToCheck) {
  await stopHost();
  await assertPortCanListen(portToCheck);
}

function stopHost() {
  if (!host) {
    return Promise.resolve();
  }
  if (host.exitCode !== null || host.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const timeout = setTimeout(() => {
      if (host && !host.killed) {
        host.kill("SIGKILL");
      }
      resolve();
    }, 5000);
    host.once("close", () => {
      clearTimeout(timeout);
      resolve();
    });
    host.kill();
  });
}

function assertPortCanListen(portToCheck) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", error => {
      reject(new Error(`Editor TS Host port ${portToCheck} was not released: ${error.message}`));
    });
    probe.listen(portToCheck, "127.0.0.1", () => {
      probe.close(error => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  });
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
