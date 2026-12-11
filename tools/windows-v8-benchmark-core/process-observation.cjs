"use strict";

const assert = require("node:assert/strict");
const { AsyncLocalStorage } = require("node:async_hooks");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// A shipping slot can request a witness from the existing Job supervisor without
// changing either benchmark runner, its environment, or the measured workload.
const observedWindowsJob = new AsyncLocalStorage();

// Read the last Windows performance-counter interval outside the child process.
function machineSnapshot() {
  const query = [
    "$ErrorActionPreference='Stop'",
    "$disks=@(Get-CimInstance Win32_PerfFormattedData_PerfDisk_LogicalDisk -Filter \"Name='D:' OR Name='E:'\" | Sort-Object Name | Select-Object Name,PercentIdleTime,CurrentDiskQueueLength,DiskBytesPersec)",
    "[pscustomobject]@{at=[DateTime]::UtcNow.ToString('o');disks=$disks} | ConvertTo-Json -Compress -Depth 3",
  ].join(";");
  const powershell = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const result = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], {
    windowsHide: true, encoding: "utf8", timeout: 20000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const sample = JSON.parse(result.stdout.trim().replace(/^\uFEFF/, ""));
  const disks = { "D:": null, "E:": null };
  for (const disk of sample.disks) {
    assert.ok(Object.hasOwn(disks, disk.Name), disk.Name);
    const values = [disk.PercentIdleTime, disk.CurrentDiskQueueLength, disk.DiskBytesPersec];
    assert.ok(values.every(n => Number.isFinite(n) && n >= 0), disk.Name);
    disks[disk.Name] = { idlePct: values[0], queue: values[1], bytesPerSecond: values[2] };
  }
  return { at: sample.at, availablePhysicalBytes: os.freemem(), disks };
}

// Redirect to files so a long diagnostic cannot hit spawnSync's pipe buffer limit.
function spawnWithLogs(directory, command, args, options) {
  const stdoutPath = path.join(directory, "stdout.log");
  const stderrPath = path.join(directory, "stderr.log");
  const stdout = fs.openSync(stdoutPath, "wx");
  try {
    const stderr = fs.openSync(stderrPath, "wx");
    try {
      const result = spawnSync(command, args, { ...options, stdio: ["ignore", stdout, stderr] });
      result.stdout = fs.readFileSync(stdoutPath, "utf8");
      result.stderr = fs.readFileSync(stderrPath, "utf8");
      return result;
    } finally {
      fs.closeSync(stderr);
    }
  } finally {
    fs.closeSync(stdout);
  }
}

function observeDirectProcess(launch, directory, command, args, options) {
  launch.command = [command, ...args];
  launch.cwd = options.cwd;
  launch.before = machineSnapshot();
  launch.startedAt = new Date().toISOString();
  try {
    const result = spawnWithLogs(directory, command, args, options);
    Object.assign(launch, {
      pid: result.pid > 0 ? result.pid : null, exitCode: result.status, signal: result.signal,
      spawnError: result.error ? { code: result.error.code, message: result.error.message } : null,
      stdout: result.stdout, stderr: result.stderr,
    });
    return result;
  } finally {
    launch.endedAt = new Date().toISOString();
    launch.after = machineSnapshot();
  }
}

function observeScheduledJob(launch, directory, operation) {
  launch.before = machineSnapshot();
  launch.requestedAt = new Date().toISOString();
  try {
    return observedWindowsJob.run({ launch, directory }, operation);
  } finally {
    launch.finishedAt = new Date().toISOString();
    launch.after = machineSnapshot();
  }
}

function recordJobExit(launch, command, result, exitFile, root) {
  // Windows FILETIME counts 100 ns intervals since 1601-01-01 UTC.
  const unixEpochFileTime = 116444736000000000n;
  const startMs = root ? Number((BigInt(root.creationTimeFileTime) - unixEpochFileTime) / 10000n) : null;
  Object.assign(launch, {
    command: [command.command, ...command.args], cwd: command.cwd,
    pid: root?.processId ?? null,
    startedAt: startMs === null ? null : new Date(startMs).toISOString(),
    endedAt: null, exitCode: null,
    supervisorPid: result.pid > 0 ? result.pid : null, supervisorExitCode: result.status,
    spawnError: result.error ? { code: result.error.code, message: result.error.message } : null,
    stdout: result.stdout, stderr: result.stderr,
  });
  if (fs.existsSync(exitFile)) {
    const exit = JSON.parse(fs.readFileSync(exitFile, "utf8"));
    if (root) assert.equal(exit.pid, root.processId, "Job exit witness PID differs from the signed root");
    Object.assign(launch, { pid: exit.pid, startedAt: exit.startedAt, endedAt: exit.endedAt, exitCode: exit.exitCode });
  } else if (root) {
    launch.observationError = "Supervisor did not publish the root process exit observation";
    if (result.status === 0 && !result.error) throw new Error(launch.observationError);
  }
}

module.exports = { observedWindowsJob, observeDirectProcess, observeScheduledJob, recordJobExit, spawnWithLogs };
