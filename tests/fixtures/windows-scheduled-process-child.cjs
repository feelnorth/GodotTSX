#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const childProcess = require("node:child_process");

const { captureWindowsProcessScheduling } = require(path.resolve(
  __dirname,
  "..",
  "..",
  "tools",
  "windows-v8-benchmark-core",
  "windows-process-scheduling.cjs",
));

const rawSamplePath = process.env.JSBRADGE_TEST_RAW_SAMPLE_PATH;
if (!rawSamplePath) throw new Error("JSBRADGE_TEST_RAW_SAMPLE_PATH missing");
const mode = process.env.JSBRADGE_TEST_SCHEDULING_MODE || "success";
if (mode === "early-exit-no-raw") {
  process.exit(17);
} else if (mode === "nested-launcher" || mode === "nested-forged-pid") {
  const nested = childProcess.spawnSync(process.execPath, [__filename], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      JSBRADGE_TEST_SCHEDULING_MODE:
        mode === "nested-forged-pid" ? "forged-pid-with-marker" : "success",
    },
    encoding: "utf8",
    windowsHide: true,
  });
  if (nested.stdout) process.stdout.write(nested.stdout);
  if (nested.stderr) process.stderr.write(nested.stderr);
  process.exit(nested.status ?? 1);
}
if (mode === "nested-timeout") {
  const nestedPidPath = process.env.JSBRADGE_TEST_NESTED_PID_PATH;
  if (!nestedPidPath) throw new Error("JSBRADGE_TEST_NESTED_PID_PATH missing");
  const nested = childProcess.spawn(process.execPath, [__filename], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      JSBRADGE_TEST_SCHEDULING_MODE: "nested-timeout-child",
    },
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  nested.unref();
  fs.writeFileSync(
    nestedPidPath,
    `${JSON.stringify({ processId: nested.pid })}\n`,
    { encoding: "utf8", flag: "wx" },
  );
  setInterval(() => {}, 1_000);
} else if (mode === "idle-job-member") {
  setTimeout(() => process.exit(0), 5_000);
} else if (mode === "nested-timeout-child") {
  const delayedWriteMs = Number(process.env.JSBRADGE_TEST_NESTED_WRITE_DELAY_MS || 1_800);
  setTimeout(() => {
    fs.writeFileSync(
      rawSamplePath,
      `${JSON.stringify({ delayedNestedTimeoutWrite: true, processId: process.pid })}\n`,
      { encoding: "utf8", flag: "wx" },
    );
    process.exit(0);
  }, delayedWriteMs);
} else {
  const forgedMember = mode === "job-member-forged-pid"
    ? childProcess.spawn(process.execPath, [__filename], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          JSBRADGE_TEST_SCHEDULING_MODE: "idle-job-member",
        },
        stdio: "ignore",
        windowsHide: true,
      })
    : null;
  const schedulingPre = captureWindowsProcessScheduling(process.pid, {
    processorAffinityMask: process.env.JSBRADGE_BENCHMARK_AFFINITY_MASK,
    priorityClass: process.env.JSBRADGE_BENCHMARK_PRIORITY_CLASS,
  }, { includeResources: true });
  const initialDelayMs = mode === "timeout" ? 10_000 : 150;
  setTimeout(() => {
    const schedulingPost = captureWindowsProcessScheduling(process.pid, null, { includeResources: true });
    if (mode === "invalid-json") {
      publishRawSample("{invalid-json\n").then(
        () => process.exit(0),
        error => failFixture(error),
      );
      return;
    }
    const forgedPid = mode === "forged-pid" || mode === "forged-pid-with-marker";
    const reportedProcessId = forgedMember?.pid || (forgedPid ? process.pid + 100_000 : process.pid);
    const reportedScheduling = structuredClone({ pre: schedulingPre, post: schedulingPost });
    if (forgedPid || forgedMember) {
      reportedScheduling.pre.processId = reportedProcessId;
      reportedScheduling.post.processId = reportedProcessId;
    }
    if (forgedMember) {
      reportedScheduling.pre.ancestorProcessIds = [
        process.pid,
        ...reportedScheduling.pre.ancestorProcessIds,
      ];
      reportedScheduling.post.ancestorProcessIds = [
        process.pid,
        ...reportedScheduling.post.ancestorProcessIds,
      ];
    }
    if (mode === "forged-pid-with-marker") {
      process.stderr.write(
        `JSBRADGE_JOB_SUPERVISOR_MEMBER_PIDS:${process.pid},${reportedProcessId}\n`,
      );
    }
    const rawSample = `${JSON.stringify({
        processId: reportedProcessId,
        processScheduling: reportedScheduling,
      })}\n`;
    publishRawSample(rawSample).then(() => {
      if (mode === "post-attestation-tamper") {
        fs.writeFileSync(
          rawSamplePath,
          `${JSON.stringify({ processId: process.pid, tamperedAfterAttestation: true })}\n`,
          { encoding: "utf8", flag: "wx" },
        );
      }
      if (forgedMember) forgedMember.kill();
      console.log("scheduled-child-ok");
      setTimeout(() => process.exit(0), 150);
    }, error => failFixture(error));
  }, initialDelayMs);
}

function publishRawSample(rawText) {
  const pipeName = process.env.JSBRADGE_WINDOWS_RAW_STREAM_PIPE_NAME;
  if (!pipeName) return Promise.reject(new Error("JSBRADGE_WINDOWS_RAW_STREAM_PIPE_NAME missing"));
  const payload = Buffer.from(rawText, "utf8");
  return new Promise((resolve, reject) => {
    const socket = net.connect(`\\\\.\\pipe\\${pipeName}`);
    let received = Buffer.alloc(0);
    let sent = false;
    const fail = error => {
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(15_000, () => fail(new Error("Raw stream protocol timed out")));
    socket.on("error", fail);
    socket.on("data", chunk => {
      received = Buffer.concat([received, chunk]);
      if (!sent && received.length >= 36) {
        const greeting = received.subarray(0, 36);
        received = received.subarray(36);
        if (greeting.subarray(0, 4).toString("ascii") !== "JSB1") {
          fail(new Error("Raw stream server greeting mismatch"));
          return;
        }
        const frame = Buffer.alloc(44 + payload.length);
        frame.write("JRAW", 0, 4, "ascii");
        greeting.copy(frame, 4, 4, 36);
        frame.writeBigUInt64LE(BigInt(payload.length), 36);
        payload.copy(frame, 44);
        sent = true;
        socket.write(frame);
      }
      if (sent && received.length >= 4) {
        if (received.subarray(0, 4).toString("ascii") !== "OKAY") {
          fail(new Error("Raw stream server acknowledgement mismatch"));
          return;
        }
        socket.end();
        resolve();
      }
    });
  });
}

function failFixture(error) {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exit(1);
}
