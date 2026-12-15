"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const net = require("node:net");
const os = require("node:os");
const { setTimeout: delay } = require("node:timers/promises");

const INTERLEAVE_PROTOCOL_VERSION = "godottsx-interleaved-tcp-lockstep-v1";
const TOKEN_HELLO_MASK = 0x10;
const TOKEN_INIT_GO = 0x53; // 'S'
const TOKEN_INIT_DONE = 0x49; // 'I'
const TOKEN_STEP_GO = 0x47; // 'G'
const TOKEN_STEP_DONE = 0x44; // 'D' followed by uint16BE itemIndex
const TOKEN_CLEANUP_GO = 0x43; // 'C'
const TOKEN_FINISH = 0x46; // 'F'
const TOKEN_QUIT_ACK = 0x51; // 'Q'

function cpuTicks() {
  return os.cpus().reduce(
    (tot, cpu) => {
      tot.idle += cpu.times.idle;
      tot.all += Object.values(cpu.times).reduce((a, b) => a + b, 0);
      return tot;
    },
    { idle: 0, all: 0 },
  );
}

function calcBusyPercent(t0, t1) {
  const dAll = t1.all - t0.all;
  const dIdle = t1.idle - t0.idle;
  return dAll > 0 ? Number((100 * (1 - dIdle / dAll)).toFixed(2)) : 0;
}

function computeBaseOrder(groupIndex, processCount) {
  assert.ok(Number.isInteger(groupIndex) && groupIndex >= 0, "groupIndex must be >= 0");
  assert.ok(Number.isInteger(processCount) && processCount >= 1 && processCount <= 16, "processCount must be 1..16");
  return Array.from({ length: processCount }, (_, offset) => (groupIndex + offset) % processCount);
}

function computeRoundOrder(baseOrder, roundOrdinal) {
  const count = baseOrder.length;
  return Array.from({ length: count }, (_, offset) => baseOrder[(roundOrdinal + offset) % count]);
}

function defaultExpectedItemIndex(_phase, roundInPhase, offset, itemsPerRound) {
  return (roundInPhase + offset) % itemsPerRound;
}

/**
 * Runs a single group of N worker processes in strict lockstep round-robin interleaving.
 * - At most 1 worker process holds an active token at any instant (verified via activeSlot invariant).
 * - Order rotates on every round (computeRoundOrder(baseOrder, roundOrdinal)).
 * - Immediately stops & terminates all remaining workers in the group if:
 *   (a) a worker reports a mismatched item/scenario index,
 *   (b) any worker exits non-zero or exits prematurely before FINISH,
 *   (c) any worker's TCP socket disconnects/errors prematurely, or
 *   (d) group timeout expires.
 */
async function runInterleavedGroup(options) {
  const {
    groupIndex = 0,
    workers,
    warmupRounds,
    measuredRounds,
    itemsPerRound,
    expectedItemIndex = defaultExpectedItemIndex,
    timeoutMs = 1800000,
    holdBeforeStepMs = 0,
    recordStepTrace = false,
    spawnProcess = cp.spawn,
  } = options;

  assert.ok(Array.isArray(workers) && workers.length >= 1 && workers.length <= 16, "workers must have 1..16 entries");
  assert.ok(Number.isInteger(warmupRounds) && warmupRounds >= 0, "warmupRounds must be >= 0");
  assert.ok(Number.isInteger(measuredRounds) && measuredRounds >= 0, "measuredRounds must be >= 0");
  assert.ok(Number.isInteger(itemsPerRound) && itemsPerRound >= 1 && itemsPerRound <= 65535, "itemsPerRound must be 1..65535");

  const processCount = workers.length;
  const baseOrder = options.baseOrder ? [...options.baseOrder] : computeBaseOrder(groupIndex, processCount);
  assert.equal(baseOrder.length, processCount, "baseOrder length mismatch");

  const sockets = new Array(processCount).fill(null);
  const byteQueues = Array.from({ length: processCount }, () => ({
    chunks: [],
    totalBytes: 0,
    waiter: null,
  }));
  const children = new Array(processCount).fill(null);
  const stdoutBuffers = new Array(processCount).fill("");
  const stderrBuffers = new Array(processCount).fill("");
  const exitStates = Array.from({ length: processCount }, () => ({
    exited: false,
    code: null,
    signal: null,
    finishReceived: false,
  }));

  let abortedError = null;
  let allFinishedCleanly = false;
  let activeSlot = null;
  let concurrentActiveSlots = 0;
  let maxConcurrentActiveSlots = 0;
  let totalStepGrants = 0;
  let holdCount = 0;
  let totalObservedHoldMs = 0;
  let maxObservedHoldMs = 0;
  const roundOrders = [];
  const stepTrace = [];

  const abortWaiters = new Set();

  function terminateRemainingProcesses() {
    for (let slot = 0; slot < processCount; slot += 1) {
      const sock = sockets[slot];
      if (sock && !sock.destroyed) {
        try {
          sock.destroy();
        } catch (_err) {
          // ignore
        }
      }
      const child = children[slot];
      if (child && !exitStates[slot].exited) {
        try {
          child.kill();
        } catch (_err) {
          // ignore
        }
      }
    }
  }

  function abortGroup(reason, details = {}) {
    if (abortedError) return abortedError;
    const err = new Error(`interleaved_group_aborted:${reason}`);
    err.code = "INTERLEAVED_GROUP_ABORTED";
    err.reason = reason;
    err.groupIndex = groupIndex;
    err.details = details;
    err.workerLogs = workers.map((w, slot) => ({
      slot,
      id: w.id || `slot-${slot}`,
      exited: exitStates[slot].exited,
      exitCode: exitStates[slot].code,
      signal: exitStates[slot].signal,
      stdoutTail: stdoutBuffers[slot].slice(-2000),
      stderrTail: stderrBuffers[slot].slice(-2000),
    }));
    abortedError = err;
    terminateRemainingProcesses();
    for (const waiter of abortWaiters) {
      waiter(err);
    }
    abortWaiters.clear();
    for (let slot = 0; slot < processCount; slot += 1) {
      const q = byteQueues[slot];
      if (q.waiter) {
        const w = q.waiter;
        q.waiter = null;
        w.reject(err);
      }
    }
    return err;
  }

  function pushBytes(slot, buf) {
    if (abortedError || buf.length === 0) return;
    const q = byteQueues[slot];
    q.chunks.push(buf);
    q.totalBytes += buf.length;
    if (q.waiter && q.totalBytes >= q.waiter.count) {
      const w = q.waiter;
      q.waiter = null;
      w.resolve(consumeBytes(q, w.count));
    }
  }

  function consumeBytes(q, count) {
    const out = Buffer.allocUnsafe(count);
    let offset = 0;
    while (offset < count) {
      const head = q.chunks[0];
      const take = Math.min(head.length, count - offset);
      head.copy(out, offset, 0, take);
      offset += take;
      q.totalBytes -= take;
      if (take === head.length) {
        q.chunks.shift();
      } else {
        q.chunks[0] = head.subarray(take);
      }
    }
    return out;
  }

  function readExactBytes(slot, count, contextLabel) {
    if (abortedError) return Promise.reject(abortedError);
    const q = byteQueues[slot];
    if (q.totalBytes >= count) {
      return Promise.resolve(consumeBytes(q, count));
    }
    if (exitStates[slot].exited) {
      return Promise.reject(
        abortGroup("worker_exited_while_waiting_for_bytes", { slot, count, contextLabel }),
      );
    }
    return new Promise((resolve, reject) => {
      assert.equal(q.waiter, null, `Concurrent read on slot ${slot}`);
      q.waiter = { count, resolve, reject, contextLabel };
    });
  }

  function acquireExclusiveSlot(slot, phaseLabel) {
    if (activeSlot !== null || concurrentActiveSlots !== 0) {
      throw abortGroup("mutual_exclusion_violation", {
        requestedSlot: slot,
        existingActiveSlot: activeSlot,
        concurrentActiveSlots,
        phaseLabel,
      });
    }
    activeSlot = slot;
    concurrentActiveSlots += 1;
    if (concurrentActiveSlots > maxConcurrentActiveSlots) {
      maxConcurrentActiveSlots = concurrentActiveSlots;
    }
  }

  function releaseExclusiveSlot(slot, phaseLabel) {
    if (activeSlot !== slot || concurrentActiveSlots !== 1) {
      throw abortGroup("mutual_exclusion_release_mismatch", {
        releasingSlot: slot,
        activeSlot,
        concurrentActiveSlots,
        phaseLabel,
      });
    }
    concurrentActiveSlots -= 1;
    activeSlot = null;
  }

  function writeByteToSlot(slot, byteValue, contextLabel) {
    if (abortedError) throw abortedError;
    const sock = sockets[slot];
    if (!sock || sock.destroyed || !sock.writable) {
      throw abortGroup("socket_not_writable", { slot, byteValue, contextLabel });
    }
    sock.write(Buffer.from([byteValue & 0xff]));
  }

  let helloConnectedCount = 0;
  let resolveAllHellos = null;
  let rejectAllHellos = null;
  const allHellosPromise = new Promise((resolve, reject) => {
    resolveAllHellos = resolve;
    rejectAllHellos = reject;
  });
  abortWaiters.add(rejectAllHellos);

  const server = net.createServer((sock) => {
    sock.setNoDelay(true);
    let assignedSlot = null;
    sock.on("data", (chunk) => {
      if (abortedError) return;
      if (assignedSlot === null) {
        const firstByte = chunk[0];
        const candidateSlot = firstByte & 0x0f;
        if ((firstByte & 0xf0) !== TOKEN_HELLO_MASK || candidateSlot < 0 || candidateSlot >= processCount) {
          abortGroup("invalid_hello_token", { firstByte });
          return;
        }
        if (sockets[candidateSlot] !== null) {
          abortGroup("duplicate_hello_slot", { slot: candidateSlot });
          return;
        }
        assignedSlot = candidateSlot;
        sockets[assignedSlot] = sock;
        if (chunk.length > 1) {
          pushBytes(assignedSlot, chunk.subarray(1));
        }
        helloConnectedCount += 1;
        if (helloConnectedCount === processCount) {
          abortWaiters.delete(rejectAllHellos);
          resolveAllHellos();
        }
      } else {
        pushBytes(assignedSlot, chunk);
      }
    });
    sock.on("error", (err) => {
      if (!allFinishedCleanly && (assignedSlot === null || !exitStates[assignedSlot].finishReceived)) {
        abortGroup("worker_socket_error", {
          slot: assignedSlot,
          message: err && err.message ? err.message : String(err),
        });
      }
    });
    sock.on("close", () => {
      if (!allFinishedCleanly && assignedSlot !== null && !exitStates[assignedSlot].finishReceived) {
        abortGroup("worker_socket_disconnected_prematurely", {
          slot: assignedSlot,
        });
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;

  const startedAt = new Date().toISOString();
  const startedPerfMs = performance.now();
  const cpuStart = cpuTicks();
  const timeoutHandle = setTimeout(() => {
    abortGroup("group_timeout", { timeoutMs });
  }, timeoutMs);

  const exitPromises = [];

  try {
    for (let slot = 0; slot < processCount; slot += 1) {
      const spec = workers[slot];
      const workerEnv = {
        ...(spec.env || process.env),
        GODOTTSX_INTERLEAVE_PORT: String(port),
        GODOTTSX_INTERLEAVE_SLOT: String(slot),
      };
      if (typeof spec.beforeSpawn === "function") {
        spec.beforeSpawn({ slot, port, env: workerEnv });
      }
      const child = spawnProcess(spec.command, spec.args || [], {
        cwd: spec.cwd || process.cwd(),
        env: workerEnv,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      children[slot] = child;
      if (child.stdout) {
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
          stdoutBuffers[slot] += chunk;
        });
      }
      if (child.stderr) {
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk) => {
          stderrBuffers[slot] += chunk;
        });
      }
      exitPromises.push(
        new Promise((resolve) => {
          child.on("error", (err) => {
            exitStates[slot].exited = true;
            abortGroup("worker_spawn_error", {
              slot,
              message: err && err.message ? err.message : String(err),
            });
            resolve();
          });
          child.on("close", (code, signal) => {
            exitStates[slot].exited = true;
            exitStates[slot].code = code;
            exitStates[slot].signal = signal;
            if (!exitStates[slot].finishReceived) {
              abortGroup("worker_exited_before_finish", {
                slot,
                exitCode: code,
                signal,
              });
            } else if (code !== 0) {
              abortGroup("worker_nonzero_exit", {
                slot,
                exitCode: code,
                signal,
              });
            }
            resolve();
          });
        }),
      );
    }

    // 1. Wait for all workers to connect & send HELLO
    await allHellosPromise;

    // 2. Serialize untimed worker initialization
    for (const slot of baseOrder) {
      acquireExclusiveSlot(slot, "init");
      writeByteToSlot(slot, TOKEN_INIT_GO, "init-go");
      const ack = await readExactBytes(slot, 1, "init-done");
      releaseExclusiveSlot(slot, "init");
      if (ack[0] !== TOKEN_INIT_DONE) {
        throw abortGroup("invalid_init_done_token", { slot, got: ack[0] });
      }
    }

    // 3. Interleaved warmup + measured rounds
    let roundOrdinal = 0;
    const phases = [
      { name: "warmup", rounds: warmupRounds },
      { name: "measure", rounds: measuredRounds },
    ];
    for (const phase of phases) {
      for (let r = 0; r < phase.rounds; r += 1) {
        const order = computeRoundOrder(baseOrder, roundOrdinal);
        roundOrders.push({
          phase: phase.name,
          roundInPhase: r,
          roundOrdinal,
          order,
        });
        for (let offset = 0; offset < itemsPerRound; offset += 1) {
          const wantedItem = expectedItemIndex(phase.name, r, offset, itemsPerRound);
          for (const slot of order) {
            const requestedHoldMs =
              typeof holdBeforeStepMs === "function"
                ? Number(
                    holdBeforeStepMs({
                      phase: phase.name,
                      roundInPhase: r,
                      roundOrdinal,
                      offset,
                      slot,
                      stepIndex: totalStepGrants,
                    }),
                  )
                : Number(holdBeforeStepMs || 0);
            if (requestedHoldMs > 0) {
              const h0 = performance.now();
              await delay(requestedHoldMs);
              if (abortedError) throw abortedError;
              const held = performance.now() - h0;
              holdCount += 1;
              totalObservedHoldMs += held;
              if (held > maxObservedHoldMs) maxObservedHoldMs = held;
            }
            const grantNs = process.hrtime.bigint();
            acquireExclusiveSlot(slot, `${phase.name}:r${r}:o${offset}`);
            writeByteToSlot(slot, TOKEN_STEP_GO, `${phase.name}-step-go`);
            const donePacket = await readExactBytes(slot, 3, `${phase.name}-step-done`);
            releaseExclusiveSlot(slot, `${phase.name}:r${r}:o${offset}`);
            const doneNs = process.hrtime.bigint();
            totalStepGrants += 1;

            if (donePacket[0] !== TOKEN_STEP_DONE) {
              throw abortGroup("invalid_step_done_header", {
                slot,
                phase: phase.name,
                round: r,
                offset,
                gotHeader: donePacket[0],
              });
            }
            const reportedItem = (donePacket[1] << 8) | donePacket[2];
            if (reportedItem !== wantedItem) {
              throw abortGroup("step_item_index_mismatch", {
                slot,
                phase: phase.name,
                round: r,
                offset,
                expectedItemIndex: wantedItem,
                reportedItemIndex: reportedItem,
              });
            }
            if (recordStepTrace) {
              stepTrace.push({
                phase: phase.name,
                round: r,
                roundOrdinal,
                offset,
                itemIndex: wantedItem,
                slot,
                grantHrNs: grantNs.toString(),
                doneHrNs: doneNs.toString(),
              });
            }
          }
        }
        roundOrdinal += 1;
      }
    }

    // 4. Serialize cleanup & graceful close
    for (const slot of baseOrder) {
      acquireExclusiveSlot(slot, "cleanup");
      writeByteToSlot(slot, TOKEN_CLEANUP_GO, "cleanup-go");
      const fin = await readExactBytes(slot, 1, "finish");
      releaseExclusiveSlot(slot, "cleanup");
      if (fin[0] !== TOKEN_FINISH) {
        throw abortGroup("invalid_finish_token", { slot, got: fin[0] });
      }
      exitStates[slot].finishReceived = true;
      writeByteToSlot(slot, TOKEN_QUIT_ACK, "quit-ack");
    }

    allFinishedCleanly = true;
    await Promise.all(exitPromises);
    if (abortedError) throw abortedError;

    for (let slot = 0; slot < processCount; slot += 1) {
      if (typeof workers[slot].afterExit === "function") {
        workers[slot].afterExit({
          slot,
          pid: children[slot]?.pid ?? null,
          exitCode: exitStates[slot].code,
          stdout: stdoutBuffers[slot],
          stderr: stderrBuffers[slot],
        });
      }
    }

    const cpuEnd = cpuTicks();
    const elapsedMs = Number((performance.now() - startedPerfMs).toFixed(2));
    return {
      protocol: INTERLEAVE_PROTOCOL_VERSION,
      groupIndex,
      port,
      startedAt,
      finishedAt: new Date().toISOString(),
      elapsedMs,
      cpuBusyPercent: calcBusyPercent(cpuStart, cpuEnd),
      baseOrder,
      warmupRounds,
      measuredRounds,
      itemsPerRound,
      totalStepGrants,
      maxConcurrentActiveSlots,
      holdCount,
      totalObservedHoldMs: Number(totalObservedHoldMs.toFixed(2)),
      maxObservedHoldMs: Number(maxObservedHoldMs.toFixed(2)),
      roundOrders,
      ...(recordStepTrace ? { stepTrace } : {}),
      workers: workers.map((w, slot) => ({
        slot,
        id: w.id || `slot-${slot}`,
        pid: children[slot]?.pid ?? null,
        exitCode: exitStates[slot].code,
        stdout: stdoutBuffers[slot],
        stderr: stderrBuffers[slot],
      })),
    };
  } finally {
    clearTimeout(timeoutHandle);
    if (!allFinishedCleanly) {
      terminateRemainingProcesses();
      await Promise.allSettled(exitPromises);
    }
    await new Promise((resolve) => {
      try {
        server.close(() => resolve());
      } catch (_err) {
        resolve();
      }
    });
  }
}

function createJsInterleaveClientSource(style = "godottsx") {
  assert.ok(style === "godottsx" || style === "godotjs", `Unsupported JS interleave style: ${style}`);
  const m =
    style === "godottsx"
      ? {
          getEnv: "getEnvironment",
          connectToHost: "connectToHost",
          getStatus: "getStatus",
          delayUsec: "delayUsec",
          setNoDelay: "setNoDelay",
          putU8: "putU8",
          getU8: "getU8",
          disconnectFromHost: "disconnectFromHost",
        }
      : {
          getEnv: "get_environment",
          connectToHost: "connect_to_host",
          getStatus: "get_status",
          delayUsec: "delay_usec",
          setNoDelay: "set_no_delay",
          putU8: "put_u8",
          getU8: "get_u8",
          disconnectFromHost: "disconnect_from_host",
        };
  return [
    "function openInterleaveClient() {",
    `  const portStr = String(OS.${m.getEnv}("GODOTTSX_INTERLEAVE_PORT") || "");`,
    "  const port = Number(portStr);",
    "  if (!Number.isFinite(port) || port <= 0) return null;",
    `  const slot = Number(OS.${m.getEnv}("GODOTTSX_INTERLEAVE_SLOT") || "0");`,
    "  const tcp = new StreamPeerTCP();",
    `  const err = tcp.${m.connectToHost}("127.0.0.1", port);`,
    '  if (err !== 0) throw new Error("Interleave TCP connect failed: " + err);',
    "  let waitLoops = 0;",
    `  while (tcp.${m.getStatus}() === 1) {`,
    `    OS.${m.delayUsec}(500);`,
    "    tcp.poll();",
    "    waitLoops += 1;",
    '    if (waitLoops > 20000) throw new Error("Interleave TCP connect timeout");',
    "  }",
    `  if (tcp.${m.getStatus}() !== 2) {`,
    `    throw new Error("Interleave TCP not connected, status=" + tcp.${m.getStatus}());`,
    "  }",
    `  tcp.${m.setNoDelay}(true);`,
    `  tcp.${m.putU8}((0x10 | (slot & 0x0f)) & 0xff);`,
    "  return {",
    "    waitToken(expected, label) {",
    `      const tok = Number(tcp.${m.getU8}());`,
    "      if (tok !== expected) {",
    '        throw new Error("Interleave token mismatch at " + label + ": expected " + expected + ", got " + tok);',
    "      }",
    "    },",
    "    sendByte(b) {",
    `      tcp.${m.putU8}(b & 0xff);`,
    "    },",
    "    sendStepDone(itemIdx) {",
    `      tcp.${m.putU8}(0x44);`,
    `      tcp.${m.putU8}((itemIdx >> 8) & 0xff);`,
    `      tcp.${m.putU8}(itemIdx & 0xff);`,
    "    },",
    "    finishAndClose() {",
    `      tcp.${m.putU8}(0x46);`,
    `      const q = Number(tcp.${m.getU8}());`,
    "      if (q !== 0x51) {",
    '        throw new Error("Interleave close ACK mismatch: " + q);',
    "      }",
    `      tcp.${m.disconnectFromHost}();`,
    '      if (typeof tcp.dispose === "function") tcp.dispose();',
    "    },",
    "    abortClose() {",
    "      try {",
    `        tcp.${m.disconnectFromHost}();`,
    '        if (typeof tcp.dispose === "function") tcp.dispose();',
    "      } catch (_err) {}",
    "    }",
    "  };",
    "}",
  ].join("\n");
}

function createGdscriptInterleaveClientSource() {
  return [
    "class InterleaveClient extends RefCounted:",
    "\tvar tcp: StreamPeerTCP = null",
    "",
    "\tstatic func open_from_env() -> InterleaveClient:",
    '\t\tvar port_str: String = OS.get_environment("GODOTTSX_INTERLEAVE_PORT")',
    "\t\tif port_str.is_empty():",
    "\t\t\treturn null",
    "\t\tvar port: int = int(port_str)",
    "\t\tif port <= 0:",
    "\t\t\treturn null",
    '\t\tvar slot: int = int(OS.get_environment("GODOTTSX_INTERLEAVE_SLOT"))',
    "\t\tvar peer := StreamPeerTCP.new()",
    '\t\tvar err: Error = peer.connect_to_host("127.0.0.1", port)',
    "\t\tif err != OK:",
    '\t\t\tpush_error("Interleave TCP connect_to_host failed: %d" % err)',
    "\t\t\treturn null",
    "\t\tvar loops: int = 0",
    "\t\twhile peer.get_status() == StreamPeerTCP.STATUS_CONNECTING:",
    "\t\t\tOS.delay_usec(500)",
    "\t\t\tpeer.poll()",
    "\t\t\tloops += 1",
    "\t\t\tif loops > 20000:",
    '\t\t\t\tpush_error("Interleave TCP connect timeout")',
    "\t\t\t\treturn null",
    "\t\tif peer.get_status() != StreamPeerTCP.STATUS_CONNECTED:",
    '\t\t\tpush_error("Interleave TCP failed status=%d" % peer.get_status())',
    "\t\t\treturn null",
    "\t\tpeer.set_no_delay(true)",
    "\t\tpeer.put_u8((0x10 | (slot & 0x0f)) & 0xff)",
    "\t\tvar client := InterleaveClient.new()",
    "\t\tclient.tcp = peer",
    "\t\treturn client",
    "",
    "\tfunc wait_token(expected: int, label: String) -> bool:",
    "\t\tvar tok: int = tcp.get_u8()",
    "\t\tif tok != expected:",
    '\t\t\tpush_error("Interleave token mismatch at %s: expected %d, got %d" % [label, expected, tok])',
    "\t\t\treturn false",
    "\t\treturn true",
    "",
    "\tfunc send_byte(b: int) -> void:",
    "\t\ttcp.put_u8(b & 0xff)",
    "",
    "\tfunc send_step_done(item_idx: int) -> void:",
    "\t\ttcp.put_u8(0x44)",
    "\t\ttcp.put_u8((item_idx >> 8) & 0xff)",
    "\t\ttcp.put_u8(item_idx & 0xff)",
    "",
    "\tfunc finish_and_close() -> bool:",
    "\t\ttcp.put_u8(0x46)",
    "\t\tvar q: int = tcp.get_u8()",
    "\t\tif q != 0x51:",
    '\t\t\tpush_error("Interleave close ACK mismatch: %d" % q)',
    "\t\t\treturn false",
    "\t\ttcp.disconnect_from_host()",
    "\t\treturn true",
  ].join("\n");
}

function createCSharpInterleaveClientSource() {
  return [
    "internal sealed class InterleaveClient",
    "{",
    "    private readonly StreamPeerTcp _tcp;",
    "",
    "    private InterleaveClient(StreamPeerTcp tcp)",
    "    {",
    "        _tcp = tcp;",
    "    }",
    "",
    "    public static InterleaveClient OpenFromEnv()",
    "    {",
    '        string portStr = OS.GetEnvironment("GODOTTSX_INTERLEAVE_PORT");',
    "        if (string.IsNullOrEmpty(portStr) || !int.TryParse(portStr, out int port) || port <= 0)",
    "        {",
    "            return null;",
    "        }",
    '        string slotStr = OS.GetEnvironment("GODOTTSX_INTERLEAVE_SLOT");',
    "        int slot = int.TryParse(slotStr, out int parsedSlot) ? parsedSlot : 0;",
    "        var tcp = new StreamPeerTcp();",
    '        Error err = tcp.ConnectToHost("127.0.0.1", port);',
    "        if (err != Error.Ok)",
    "        {",
    '            throw new InvalidOperationException($"Interleave TCP ConnectToHost failed: {err}");',
    "        }",
    "        int loops = 0;",
    "        while (tcp.GetStatus() == StreamPeerSocket.Status.Connecting)",
    "        {",
    "            OS.DelayUsec(500);",
    "            tcp.Poll();",
    "            loops += 1;",
    "            if (loops > 20000)",
    "            {",
    '                throw new TimeoutException("Interleave TCP connect timeout");',
    "            }",
    "        }",
    "        if (tcp.GetStatus() != StreamPeerSocket.Status.Connected)",
    "        {",
    '            throw new InvalidOperationException($"Interleave TCP failed status={tcp.GetStatus()}");',
    "        }",
    "        tcp.SetNoDelay(true);",
    "        tcp.PutU8((byte)(0x10 | (slot & 0x0f)));",
    "        return new InterleaveClient(tcp);",
    "    }",
    "",
    "    public void WaitToken(byte expected, string label)",
    "    {",
    "        byte tok = _tcp.GetU8();",
    "        if (tok != expected)",
    "        {",
    '            throw new InvalidOperationException($"Interleave token mismatch at {label}: expected {expected}, got {tok}");',
    "        }",
    "    }",
    "",
    "    public void SendByte(byte b)",
    "    {",
    "        _tcp.PutU8(b);",
    "    }",
    "",
    "    public void SendStepDone(int itemIdx)",
    "    {",
    "        _tcp.PutU8(0x44);",
    "        _tcp.PutU8((byte)((itemIdx >> 8) & 0xff));",
    "        _tcp.PutU8((byte)(itemIdx & 0xff));",
    "    }",
    "",
    "    public void FinishAndClose()",
    "    {",
    "        _tcp.PutU8(0x46);",
    "        byte q = _tcp.GetU8();",
    "        if (q != 0x51)",
    "        {",
    '            throw new InvalidOperationException($"Interleave close ACK mismatch: {q}");',
    "        }",
    "        _tcp.DisconnectFromHost();",
    "    }",
    "}",
  ].join("\n");
}

module.exports = {
  INTERLEAVE_PROTOCOL_VERSION,
  TOKEN_CLEANUP_GO,
  TOKEN_FINISH,
  TOKEN_HELLO_MASK,
  TOKEN_INIT_DONE,
  TOKEN_INIT_GO,
  TOKEN_QUIT_ACK,
  TOKEN_STEP_DONE,
  TOKEN_STEP_GO,
  calcBusyPercent,
  computeBaseOrder,
  computeRoundOrder,
  cpuTicks,
  createCSharpInterleaveClientSource,
  createGdscriptInterleaveClientSource,
  createJsInterleaveClientSource,
  defaultExpectedItemIndex,
  runInterleavedGroup,
};
