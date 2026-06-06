"use strict";

const fs = require("node:fs");
const path = require("node:path");

function withGodotProjectLock(projectPath, action) {
  const lockPath = path.join(projectPath, ".jsbradge-godot-export.lock");
  const timeoutMs = Number(process.env.JSBRADGE_GODOT_PROJECT_LOCK_TIMEOUT_MS || 120000);
  const startedAt = Date.now();
  let acquired = false;
  while (!acquired) {
    try {
      fs.mkdirSync(lockPath);
      fs.writeFileSync(path.join(lockPath, "owner.json"), `${JSON.stringify({
        pid: process.pid,
        startedAt: new Date().toISOString(),
        projectPath,
      }, null, 2)}\n`, "utf8");
      acquired = true;
    } catch (error) {
      if (error && error.code !== "EEXIST") {
        throw error;
      }
      if (Date.now() - startedAt > timeoutMs) {
        throw new Error(`godot_project_lock_timeout:${lockPath}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }

  try {
    return action();
  } finally {
    fs.rmSync(lockPath, { recursive: true, force: true });
  }
}

module.exports = { withGodotProjectLock };
