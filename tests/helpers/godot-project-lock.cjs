"use strict";

const fs = require("node:fs");
const path = require("node:path");

function withGodotProjectLock(projectPath, action) {
  const lockPath = path.join(projectPath, ".godottsx-godot-export.lock");
  const timeoutMs = Number(process.env.GODOTTSX_GODOT_PROJECT_LOCK_TIMEOUT_MS || 120000);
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
      if (removeStaleGodotProjectLock(lockPath)) {
        continue;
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
    removeLockDir(lockPath, { throwOnFailure: false });
  }
}

function removeStaleGodotProjectLock(lockPath) {
  const ownerPath = path.join(lockPath, "owner.json");
  if (!fs.existsSync(ownerPath)) {
    return removeInvalidGodotProjectLockIfStale(lockPath);
  }

  let owner;
  try {
    owner = JSON.parse(fs.readFileSync(ownerPath, "utf8"));
  } catch {
    return removeInvalidGodotProjectLockIfStale(lockPath);
  }

  const pid = Number(owner && owner.pid);
  if (!Number.isInteger(pid) || pid <= 0) {
    return removeInvalidGodotProjectLockIfStale(lockPath);
  }
  if (processExists(pid)) {
    return false;
  }

  return removeLockDir(lockPath, { throwOnFailure: false });
}

function removeInvalidGodotProjectLockIfStale(lockPath) {
  if (!isInvalidGodotProjectLockStaleEnough(lockPath)) {
    return false;
  }
  return removeLockDir(lockPath, { throwOnFailure: false });
}

function isInvalidGodotProjectLockStaleEnough(lockPath) {
  const staleMs = Number(process.env.GODOTTSX_GODOT_PROJECT_INVALID_LOCK_STALE_MS || 5000);
  if (!Number.isFinite(staleMs) || staleMs < 0) {
    return false;
  }
  try {
    const stat = fs.statSync(lockPath);
    return Date.now() - stat.mtimeMs >= staleMs;
  } catch {
    return false;
  }
}

function removeLockDir(lockPath, { throwOnFailure }) {
  let lastError = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      fs.rmSync(lockPath, { recursive: true, force: true });
      return true;
    } catch (error) {
      lastError = error;
      if (!isRetryableRemoveError(error)) {
        if (throwOnFailure) {
          throw error;
        }
        return false;
      }
      sleep(100 + attempt * 25);
    }
  }
  if (throwOnFailure && lastError) {
    throw lastError;
  }
  return false;
}

function isRetryableRemoveError(error) {
  return error && ["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code);
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error && error.code === "ESRCH") {
      return false;
    }
    return true;
  }
}

module.exports = { withGodotProjectLock };
