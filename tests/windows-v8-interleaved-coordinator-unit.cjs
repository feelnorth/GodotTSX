#!/usr/bin/env node
"use strict";

/**
 * Mock-process unit tests for tools/windows-v8-benchmark-core/interleaved-coordinator.cjs
 * (.generated-checks/work-orders/fix-work-order-2026-12-08.md §17 "协调程序的测试用模拟进程，不启动 Godot，覆盖：
 *  每次只有一个进程运行；顺序轮换；回报的场景编号不符时停止；有进程退出或断开时停止整组。")
 * Not added to default npm test gates per §17原则.
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  evaluateE1InterleavedControl,
  stageNonGodotHostExecutable,
  verifyHostExecutableUnchanged,
} = require("../tools/windows-v8-benchmark-core/interleaved-e1-group-runner.cjs");
const { ALLOWED_SAMPLE_SCENARIOS } = require("../tools/windows-v8-benchmark-core/scenario-contract.cjs");
const {
  TOKEN_CLEANUP_GO,
  TOKEN_FINISH,
  TOKEN_INIT_DONE,
  TOKEN_INIT_GO,
  TOKEN_QUIT_ACK,
  TOKEN_STEP_DONE,
  TOKEN_STEP_GO,
  runInterleavedGroup,
} = require("../tools/windows-v8-benchmark-core/interleaved-coordinator.cjs");

function createMockWorkerScriptSource() {
  return `"use strict";
const fs = require("node:fs");
const net = require("node:net");

const port = Number(process.env.GODOTTSX_INTERLEAVE_PORT);
const slot = Number(process.env.GODOTTSX_INTERLEAVE_SLOT);
const warmupRounds = Number(process.env.MOCK_WARMUP_ROUNDS || "2");
const measuredRounds = Number(process.env.MOCK_MEASURED_ROUNDS || "3");
const itemsPerRound = Number(process.env.MOCK_ITEMS_PER_ROUND || "4");
const behavior = process.env.MOCK_BEHAVIOR || "normal";
const targetStep = Number(process.env.MOCK_FAULT_STEP || "3");
const activeLockFile = process.env.MOCK_ACTIVE_LOCK_FILE || "";
const pidRecordFile = process.env.MOCK_PID_FILE || "";

if (pidRecordFile) {
  fs.writeFileSync(pidRecordFile, String(process.pid), "utf8");
}

const chunks = [];
let total = 0;
let waiter = null;

function consume(n) {
  const out = Buffer.allocUnsafe(n);
  let off = 0;
  while (off < n) {
    const h = chunks[0];
    const take = Math.min(h.length, n - off);
    h.copy(out, off, 0, take);
    off += take;
    total -= take;
    if (take === h.length) chunks.shift();
    else chunks[0] = h.subarray(take);
  }
  return out;
}

function readByte(sock) {
  if (total >= 1) return Promise.resolve(consume(1)[0]);
  return new Promise((resolve, reject) => {
    waiter = { resolve: (b) => resolve(b[0]), reject };
  });
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enterCriticalSection(tag) {
  if (!activeLockFile) return;
  // flag 'wx' fails immediately if ANY sibling mock worker is concurrently inside a step!
  fs.writeFileSync(activeLockFile, JSON.stringify({ slot, pid: process.pid, tag }), { flag: "wx" });
}

function leaveCriticalSection() {
  if (!activeLockFile) return;
  fs.unlinkSync(activeLockFile);
}

async function main() {
  const sock = net.createConnection({ host: "127.0.0.1", port });
  await new Promise((resolve, reject) => {
    sock.once("connect", resolve);
    sock.once("error", reject);
  });
  sock.setNoDelay(true);
  sock.on("data", (buf) => {
    chunks.push(buf);
    total += buf.length;
    if (waiter && total >= 1) {
      const w = waiter;
      waiter = null;
      w.resolve(consume(1));
    }
  });
  sock.on("error", () => {});

  // 1. HELLO
  sock.write(Buffer.from([(0x10 | (slot & 0x0f)) & 0xff]));

  // 2. INIT
  const initTok = await readByte(sock);
  if (initTok !== ${TOKEN_INIT_GO}) process.exit(21);
  enterCriticalSection("init");
  await sleepMs(2);
  leaveCriticalSection();
  sock.write(Buffer.from([${TOKEN_INIT_DONE}]));

  // 3. WARMUP + MEASURE
  let stepCount = 0;
  const phases = [warmupRounds, measuredRounds];
  for (let p = 0; p < phases.length; p += 1) {
    const rounds = phases[p];
    for (let r = 0; r < rounds; r += 1) {
      for (let off = 0; off < itemsPerRound; off += 1) {
        const itemIdx = (r + off) % itemsPerRound;
        const go = await readByte(sock);
        if (go !== ${TOKEN_STEP_GO}) process.exit(22);

        if (behavior === "crash_exit" && stepCount === targetStep) {
          process.exit(77);
        }
        if (behavior === "disconnect" && stepCount === targetStep) {
          sock.destroy();
          await sleepMs(30000);
          process.exit(0);
        }

        enterCriticalSection("step-" + stepCount);
        await sleepMs(2);
        leaveCriticalSection();

        const reportedIdx = (behavior === "wrong_item" && stepCount === targetStep)
          ? ((itemIdx + 1) % itemsPerRound)
          : itemIdx;
        sock.write(Buffer.from([
          ${TOKEN_STEP_DONE},
          (reportedIdx >> 8) & 0xff,
          reportedIdx & 0xff,
        ]));
        stepCount += 1;
      }
    }
  }

  // 4. CLEANUP
  const cleanTok = await readByte(sock);
  if (cleanTok !== ${TOKEN_CLEANUP_GO}) process.exit(23);
  enterCriticalSection("cleanup");
  await sleepMs(1);
  leaveCriticalSection();
  sock.write(Buffer.from([${TOKEN_FINISH}]));
  const ack = await readByte(sock);
  if (ack !== ${TOKEN_QUIT_ACK}) process.exit(24);
  sock.end();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (_err) {
    return false;
  }
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-interleave-mock-unit-"));
  const workerScript = path.join(tmpDir, "mock-worker.cjs");
  fs.writeFileSync(workerScript, createMockWorkerScriptSource(), "utf8");

  try {
    // Test 1: Mutual exclusion (single active process at any instant via exclusive OS file lock 'wx' + hrtime non-overlap)
    //         AND round-by-round process order rotation across warmup + measured rounds.
    const lockFile1 = path.join(tmpDir, "exclusive-active.lock");
    const res1 = await runInterleavedGroup({
      groupIndex: 1,
      warmupRounds: 2,
      measuredRounds: 3,
      itemsPerRound: 4,
      recordStepTrace: true,
      workers: [0, 1, 2, 3].map((slot) => ({
        id: `mock-${slot}`,
        command: process.execPath,
        args: [workerScript],
        env: {
          ...process.env,
          MOCK_WARMUP_ROUNDS: "2",
          MOCK_MEASURED_ROUNDS: "3",
          MOCK_ITEMS_PER_ROUND: "4",
          MOCK_ACTIVE_LOCK_FILE: lockFile1,
        },
      })),
    });

    assert.equal(res1.maxConcurrentActiveSlots, 1, "At most 1 process may run at any instant");
    assert.equal(res1.totalStepGrants, (2 + 3) * 4 * 4, "Total step grants mismatch");
    assert.deepEqual(res1.baseOrder, [1, 2, 3, 0], "Group 1 baseOrder must rotate by groupIndex");
    assert.deepEqual(
      res1.roundOrders.map((r) => r.order),
      [
        [1, 2, 3, 0],
        [2, 3, 0, 1],
        [3, 0, 1, 2],
        [0, 1, 2, 3],
        [1, 2, 3, 0],
      ],
      "Round orders must rotate every single round",
    );
    // Verify hrtime intervals never overlap and every item sees all 4 processes consecutively before moving to next item
    for (let i = 1; i < res1.stepTrace.length; i += 1) {
      const prevDone = BigInt(res1.stepTrace[i - 1].doneHrNs);
      const currGrant = BigInt(res1.stepTrace[i].grantHrNs);
      assert.ok(currGrant >= prevDone, `Step ${i} granted before step ${i - 1} completed`);
    }
    for (let block = 0; block < res1.stepTrace.length; block += 4) {
      const slice = res1.stepTrace.slice(block, block + 4);
      const itemSet = new Set(slice.map((s) => s.itemIndex));
      const slotSet = new Set(slice.map((s) => s.slot));
      assert.equal(itemSet.size, 1, "All 4 processes must run the same scenario in lockstep before advancing");
      assert.equal(slotSet.size, 4, "All 4 distinct processes must run once per scenario step");
    }

    // Test 2: Mismatched returned scenario index immediately aborts the group and kills sibling processes.
    const pidFiles2 = [0, 1, 2].map((i) => path.join(tmpDir, `t2-pid-${i}.txt`));
    let err2 = null;
    try {
      await runInterleavedGroup({
        groupIndex: 0,
        warmupRounds: 2,
        measuredRounds: 2,
        itemsPerRound: 4,
        workers: [0, 1, 2].map((slot) => ({
          id: `mock-${slot}`,
          command: process.execPath,
          args: [workerScript],
          env: {
            ...process.env,
            MOCK_WARMUP_ROUNDS: "2",
            MOCK_MEASURED_ROUNDS: "2",
            MOCK_ITEMS_PER_ROUND: "4",
            MOCK_BEHAVIOR: slot === 1 ? "wrong_item" : "normal",
            MOCK_FAULT_STEP: "2",
            MOCK_PID_FILE: pidFiles2[slot],
          },
        })),
      });
    } catch (err) {
      err2 = err;
    }
    assert.ok(err2, "Expected group abort on mismatched scenario index");
    assert.equal(err2.reason, "step_item_index_mismatch");
    assert.equal(err2.details.slot, 1);
    for (const pf of pidFiles2) {
      const pid = Number(fs.readFileSync(pf, "utf8"));
      assert.equal(isProcessAlive(pid), false, `Sibling process ${pid} must be terminated after scenario mismatch`);
    }

    // Test 3: Worker non-zero exit mid-run immediately stops the entire group and terminates remaining workers.
    const pidFiles3 = [0, 1, 2].map((i) => path.join(tmpDir, `t3-pid-${i}.txt`));
    let err3 = null;
    try {
      await runInterleavedGroup({
        groupIndex: 0,
        warmupRounds: 2,
        measuredRounds: 2,
        itemsPerRound: 4,
        workers: [0, 1, 2].map((slot) => ({
          id: `mock-${slot}`,
          command: process.execPath,
          args: [workerScript],
          env: {
            ...process.env,
            MOCK_WARMUP_ROUNDS: "2",
            MOCK_MEASURED_ROUNDS: "2",
            MOCK_ITEMS_PER_ROUND: "4",
            MOCK_BEHAVIOR: slot === 2 ? "crash_exit" : "normal",
            MOCK_FAULT_STEP: "1",
            MOCK_PID_FILE: pidFiles3[slot],
          },
        })),
      });
    } catch (err) {
      err3 = err;
    }
    assert.ok(err3, "Expected group abort when a worker exits mid-run");
    assert.ok(
      ["worker_exited_before_finish", "worker_socket_disconnected_prematurely", "worker_socket_error"].includes(
        err3.reason,
      ),
      `Unexpected abort reason on worker crash: ${err3.reason}`,
    );
    for (const pf of pidFiles3) {
      const pid = Number(fs.readFileSync(pf, "utf8"));
      assert.equal(isProcessAlive(pid), false, `Sibling process ${pid} must be terminated after worker crash`);
    }

    // Test 4: Worker TCP disconnect (while process stays alive sleeping) immediately stops the entire group and kills all workers.
    const pidFiles4 = [0, 1, 2].map((i) => path.join(tmpDir, `t4-pid-${i}.txt`));
    let err4 = null;
    try {
      await runInterleavedGroup({
        groupIndex: 0,
        warmupRounds: 2,
        measuredRounds: 2,
        itemsPerRound: 4,
        workers: [0, 1, 2].map((slot) => ({
          id: `mock-${slot}`,
          command: process.execPath,
          args: [workerScript],
          env: {
            ...process.env,
            MOCK_WARMUP_ROUNDS: "2",
            MOCK_MEASURED_ROUNDS: "2",
            MOCK_ITEMS_PER_ROUND: "4",
            MOCK_BEHAVIOR: slot === 0 ? "disconnect" : "normal",
            MOCK_FAULT_STEP: "3",
            MOCK_PID_FILE: pidFiles4[slot],
          },
        })),
      });
    } catch (err) {
      err4 = err;
    }
    assert.ok(err4, "Expected group abort when a worker disconnects socket while still alive");
    assert.ok(
      ["worker_socket_disconnected_prematurely", "worker_socket_error"].includes(err4.reason),
      `Unexpected abort reason on socket disconnect: ${err4.reason}`,
    );
    for (const pf of pidFiles4) {
      const pid = Number(fs.readFileSync(pf, "utf8"));
      assert.equal(isProcessAlive(pid), false, `Hung/sibling process ${pid} must be killed after socket disconnect`);
    }

    // Test 5: Non-godot host staging & pre/post SHA256 check, E1 duplicate-baseline validity & outlier flagging,
    //         and byte-for-byte identity of runScenarioMeasurementRound in both JS runners.
    const fakeGodotExe = path.join(tmpDir, "godot.windows.template_release.x86_64.exe");
    fs.writeFileSync(fakeGodotExe, "synthetic-host-binary-payload", "utf8");
    const fakeSha = crypto.createHash("sha256").update(fs.readFileSync(fakeGodotExe)).digest("hex");
    const staged = stageNonGodotHostExecutable(fakeGodotExe, fakeSha, path.join(tmpDir, "staged-hosts"));
    assert.equal(staged.renamedCopy, true);
    assert.equal(path.basename(staged.executablePath).toLowerCase().startsWith("godot"), false);
    assert.equal(verifyHostExecutableUnchanged(staged), fakeSha);
    fs.writeFileSync(staged.executablePath, "tampered-host", "utf8");
    assert.throws(() => verifyHostExecutableUnchanged(staged), /SHA-256 changed/);

    const makeControlSample = (pid, factorByScenario = {}) => ({
      processId: pid,
      scenarios: ALLOWED_SAMPLE_SCENARIOS.map((name) => {
        const v = 100 * (factorByScenario[name] ?? 1);
        return {
          name,
          iterations: 10000,
          observableResult: 42,
          avgNs: v,
          samplesNs: Array(20).fill(v),
        };
      }),
    });
    const validCtrl = evaluateE1InterleavedControl([
      { processIndex: 1, aSample: makeControlSample(101), bSample: makeControlSample(102, { method_call: 1.06 }) },
    ]);
    assert.equal(validCtrl.valid, true);
    assert.equal(validCtrl.flaggedScenarioCount, 1);
    assert.equal(validCtrl.flaggedScenariosOutside095To105[0].name, "method_call");

    const invalidCtrl = evaluateE1InterleavedControl([
      {
        processIndex: 1,
        aSample: makeControlSample(201),
        bSample: makeControlSample(
          202,
          Object.fromEntries(ALLOWED_SAMPLE_SCENARIOS.map((n) => [n, 1.03])),
        ),
      },
    ]);
    assert.equal(invalidCtrl.valid, false);

    // 7. Simulated valid & invalid interleaved control results in canonical-mechanism-report.json and shipping rejection (no Godot)
    const {
      createCanonicalCommercialReport,
      validateCanonicalCommercialReport,
    } = require("../tools/windows-v8-canonical-commercial/report-writer.cjs");
    const {
      readCanonicalContractForMode,
    } = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");
    const {
      loadReleaseReferences,
    } = require("../tools/windows-v8-canonical-commercial/shipping-comparison.cjs");
    const pubContractEv = readCanonicalContractForMode("public-gdextension");
    const pubContract = pubContractEv.contract;
    const ratioByScenario = new Map();
    for (const fam of pubContract.mechanismFamilies) {
      const r = { objectDomainParity: 0.8, structuralAdvantage: 0.75, containerAdvantage: 0.9 }[fam.budget] ?? 0.85;
      for (const s of fam.coreScenarios) ratioByScenario.set(s, r);
    }
    const mkTool = (c) => ({ path: `tools/${c}.cjs`, sha256: c.repeat(64) });
    const mkSrcEv = (idx) =>
      Object.fromEntries(
        ["godotjs", "godottsx"].map((eng) => [
          eng,
          Object.fromEntries(
            ["sample", "rawSample", "log", "provenance"].map((k, ki) => [
              k,
              { path: `C:/sim/slot-${idx}/${eng}/${k}.json`, bytes: 200 + ki, sha256: String(ki + 1).repeat(64) },
            ]),
          ),
        ]),
      );
    const mkMeas = (name, isWl) => {
      const baseNs = isWl && name === "frame_mixed" ? 500000 : 100;
      const tsxNs = isWl ? baseNs * 0.85 : baseNs * (ratioByScenario.get(name) ?? 0.85);
      return {
        name,
        iterations: 1000,
        observableMatched: true,
        ...(isWl ? { contractStaticConstantsVerified: true } : {}),
        godottsx: { avgNs: tsxNs, p50Ns: tsxNs, p95Ns: isWl && name === "frame_mixed" ? 700000 : tsxNs },
        godotjs: { avgNs: baseNs, p50Ns: baseNs, p95Ns: isWl && name === "frame_mixed" ? 700000 : baseNs },
      };
    };
    const baseCanonicalInput = {
      schema: "godottsx-windows-v8-canonical-commercial-input-v1",
      contractSha256: pubContractEv.sha256,
      evidenceTooling: {
        canonicalRunner: mkTool("1"),
        canonicalReportWriter: mkTool("2"),
        canonicalContractValidator: mkTool("3"),
        workloadSourceGenerator: mkTool("4"),
        benchmarkOrchestrator: mkTool("5"),
        benchmarkReportWriter: mkTool("6"),
        benchmarkScenarioContract: mkTool("7"),
        godotJsRunner: mkTool("8"),
        godottsxRunner: mkTool("9"),
        statistics: mkTool("a"),
      },
      samplingProtocol: {
        schema: "godottsx-windows-v8-canonical-independent-process-sampling-v1",
        contractSha256: pubContractEv.sha256,
        commonHostArtifactSha256: "d".repeat(64),
        runtimeArtifactSha256: "a".repeat(64),
        bindingProfile: "speed",
        sameV8VersionRequired: true,
        independentProcessPerSample: true,
        equivalentScenarioContract: true,
        formalArtifactsRequired: true,
        perProcessProvenanceRequired: true,
        singleFormalProcessPerEngine: true,
        rawTimingRequired: true,
      },
      artifacts: {
        godottsxRuntime: {
          artifactSha256: "a".repeat(64),
          sourceFingerprint: "b".repeat(64),
          platform: "windows",
          arch: "x86_64",
          target: "template_release",
          runtimeVariant: "v8",
          lifetimeBackend: "public-gdextension-v1",
          testProbes: false,
          bindingProfile: "speed",
          v8BuildVersion: "13.6.233.17",
          v8VersionHeaderSha256: "e".repeat(64),
          typedHostMode: "public-gdextension",
          provenanceVerified: true,
        },
        godotjs: {
          sourceCommit: pubContract.comparator.sourceCommit,
          v8BuildVersion: "13.6.233.17",
          v8VersionHeaderSha256: "f".repeat(64),
          runtimeArtifactSha256: "d".repeat(64),
          provenanceVerified: true,
        },
        commonHost: {
          godotVersion: "4.6.2",
          target: "template_release",
          artifactSha256: "d".repeat(64),
          usedByBothEngines: true,
          provenanceVerified: true,
        },
      },
      processPairs: Array.from({ length: 5 }, (_, idx) => ({
        processIndex: idx + 1,
        schedulingVerified: true,
        singleFormalProcessPerEngine: true,
        processLineageVerified: true,
        provenanceVerified: true,
        commonHostVerified: true,
        bindingProfile: "speed",
        runtimeArtifactSha256: "a".repeat(64),
        jsEngineVersions: { godotjs: "v8-13.6.233.17", godottsx: "v8 13.6.233.17" },
        sourceEvidence: mkSrcEv(idx + 1),
        scenarios: pubContract.mechanismFamilies.flatMap((f) => f.coreScenarios).map((n) => mkMeas(n, false)),
        workloads: pubContract.commercialWorkloads.map((w) => mkMeas(w.id, true)),
      })),
      longSession: null,
    };

    const repoRootPath = path.resolve(__dirname, "..");
    const simRunsRoot = path.join(repoRootPath, `.generated-checks/_sim-unit-ctrl-${process.pid}-${Date.now()}`);
    try {
      const validRelDir = path.join(simRunsRoot, "valid-run");
      fs.mkdirSync(validRelDir, { recursive: true });
      const validCtrlFile = path.join(validRelDir, "interleaved-control-report.json");
      fs.writeFileSync(validCtrlFile, JSON.stringify(validCtrl, null, 2) + "\n", "utf8");
      const validIn = structuredClone(baseCanonicalInput);
      validIn.interleavedControl = {
        overallGeomeanBOverA: validCtrl.overallGeomeanBOverA,
        valid: validCtrl.valid,
        flaggedScenarioCount: validCtrl.flaggedScenarioCount,
        reportPath: path.relative(repoRootPath, validCtrlFile).replace(/\\/gu, "/"),
      };
      const validRep = createCanonicalCommercialReport(validIn, { contractEvidence: pubContractEv });
      validateCanonicalCommercialReport(validRep, { contractEvidence: pubContractEv });
      assert.equal(validRep.measurementValid, true);
      assert.equal(validRep.interleavedControl.valid, true);
      assert.equal(validRep.interleavedControl.flaggedScenarioCount, 1);
      assert.equal(validRep.windowsCanonicalPerformanceClosed, true);
      fs.writeFileSync(path.join(validRelDir, "canonical-mechanism-report.json"), JSON.stringify(validRep, null, 2) + "\n", "utf8");
      assert.deepEqual(
        loadReleaseReferences(validRelDir, { slots: [] }, { runtime: { sha256: "a".repeat(64) } }, "d".repeat(64)),
        [],
      );

      const invalidRelDir = path.join(simRunsRoot, "invalid-run");
      fs.mkdirSync(invalidRelDir, { recursive: true });
      const invalidCtrlFile = path.join(invalidRelDir, "interleaved-control-report.json");
      fs.writeFileSync(invalidCtrlFile, JSON.stringify(invalidCtrl, null, 2) + "\n", "utf8");
      const invalidIn = structuredClone(baseCanonicalInput);
      invalidIn.interleavedControl = {
        overallGeomeanBOverA: invalidCtrl.overallGeomeanBOverA,
        valid: invalidCtrl.valid,
        flaggedScenarioCount: invalidCtrl.flaggedScenarioCount,
        reportPath: path.relative(repoRootPath, invalidCtrlFile).replace(/\\/gu, "/"),
      };
      const invalidRep = createCanonicalCommercialReport(invalidIn, { contractEvidence: pubContractEv });
      validateCanonicalCommercialReport(invalidRep, { contractEvidence: pubContractEv });
      assert.equal(invalidRep.measurementValid, false);
      assert.equal(invalidRep.interleavedControl.valid, false);
      assert.ok(invalidRep.blockers.some((b) => b.startsWith("interleaved-control:invalid:b_over_a=")));
      assert.equal(invalidRep.canonicalMechanismMatrixClosed, false);
      assert.equal(invalidRep.commercialWorkloadsClosed, false);
      assert.equal(invalidRep.windowsCanonicalPerformanceClosed, false);
      assert.equal(invalidRep.windowsCanonicalCommercialClosed, false);
      fs.writeFileSync(path.join(invalidRelDir, "canonical-mechanism-report.json"), JSON.stringify(invalidRep, null, 2) + "\n", "utf8");
      assert.throws(
        () => loadReleaseReferences(invalidRelDir, { slots: [] }, { runtime: { sha256: "a".repeat(64) } }, "d".repeat(64)),
        /release run interleaved control is invalid/u,
      );
    } finally {
      fs.rmSync(simRunsRoot, { recursive: true, force: true });
    }

    const extractNamedFunctionSource = (src, name) => {
      const marker = `function ${name}(`;
      const idx = src.indexOf(marker);
      assert.ok(idx >= 0, `Missing ${marker}`);
      let lineStart = idx;
      while (lineStart > 0 && (src[lineStart - 1] === " " || src[lineStart - 1] === "\t")) {
        lineStart -= 1;
      }
      const braceStart = src.indexOf("{", idx);
      let depth = 0;
      for (let i = braceStart; i < src.length; i += 1) {
        if (src[i] === "{") depth += 1;
        else if (src[i] === "}") {
          depth -= 1;
          if (depth === 0) return src.slice(lineStart, i + 1);
        }
      }
      throw new Error(`Unbalanced braces in ${name}`);
    };
    const expectedLfSha = {
      "tools/windows-v8-benchmark-core/godottsx-runner.cjs":
        "c1ee30f2c7ff89580612857a8a8d03a221286d0659482963090f3632f54d1117",
      "tools/windows-v8-benchmark-core/godotjs-runner.cjs":
        "7e6f2cc7a28226fa46ec1c18b65615b1ec0d617954414d597988a162e00a8cd1",
    };
    const repoRoot = path.resolve(__dirname, "..");
    for (const [relPath, shaHex] of Object.entries(expectedLfSha)) {
      const worktreeText = fs.readFileSync(path.join(repoRoot, relPath), "utf8").replace(/\r\n/gu, "\n");
      const currFn = extractNamedFunctionSource(worktreeText, "runScenarioMeasurementRound");
      const actualSha = crypto.createHash("sha256").update(Buffer.from(currFn, "utf8")).digest("hex");
      assert.equal(actualSha, shaHex, `${relPath} runScenarioMeasurementRound changed`);
    }

    // 8. Simulated two-snapshot worktree check (*.md, doc/**, .github/** allowed & listed vs js-core/**, tools/** stopped) + Run 1 compatibility
    const {
      collectWorktreeEvidence,
      compareBenchmarkWorktreeSnapshots,
      finalizeBenchmarkRunEvidence,
      isAllowedConcurrentWorktreePath,
      prepareBenchmarkRunEvidence,
      validateBenchmarkProvenanceArtifact,
    } = require("../tools/windows-v8-benchmark-core/report-writer.cjs");

    assert.equal(isAllowedConcurrentWorktreePath("fix-work-order-2026-12-08.md"), true);
    assert.equal(isAllowedConcurrentWorktreePath("README.zh-CN.md"), true);
    assert.equal(isAllowedConcurrentWorktreePath("docs/project/windows-v8-runtime-status.md"), true);
    assert.equal(isAllowedConcurrentWorktreePath("doc/assets/diagram.png"), true);
    assert.equal(isAllowedConcurrentWorktreePath(".github/workflows/release-binaries.yml"), true);
    assert.equal(isAllowedConcurrentWorktreePath("js-core/godot-typed-api.ts"), false);
    assert.equal(isAllowedConcurrentWorktreePath("tools/windows-v8-benchmark-core/godotjs-runner.cjs"), false);
    assert.equal(isAllowedConcurrentWorktreePath("package.json"), false);

    const gitRepoDir = path.join(tmpDir, "sim-worktree-repo");
    fs.mkdirSync(gitRepoDir, { recursive: true });
    const runGitSim = (gitArgs) => {
      const r = cp.spawnSync("git", gitArgs, { cwd: gitRepoDir, encoding: "utf8", windowsHide: true });
      assert.equal(r.status, 0, r.stderr || r.stdout);
    };
    runGitSim(["init", "--quiet"]);
    runGitSim(["config", "user.email", "test@example.invalid"]);
    runGitSim(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(gitRepoDir, "js-core"), { recursive: true });
    fs.mkdirSync(path.join(gitRepoDir, "tools"), { recursive: true });
    fs.mkdirSync(path.join(gitRepoDir, "project", "addons", "godottsx_benchmark_evidence", "bin", "windows", "release"), { recursive: true });
    fs.writeFileSync(path.join(gitRepoDir, "README.md"), "# initial\n", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "js-core", "core.ts"), "export const v = 1;\n", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "tools", "runner.cjs"), "module.exports = {};\n", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "host_sim.exe"), "sim-exe", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "project", "project.godot"), "config_version=5\n", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "project", "entry.js"), "console.log(1);\n", "utf8");
    fs.writeFileSync(
      path.join(gitRepoDir, "project", "addons", "godottsx_benchmark_evidence", "godottsx_benchmark_evidence.gdextension"),
      "[configuration]\nentry_symbol=\"init\"\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(gitRepoDir, "project", "addons", "godottsx_benchmark_evidence", "bin", "windows", "release", "godottsx_benchmark_evidence.dll"),
      "sim-dll",
      "utf8",
    );
    runGitSim(["add", "."]);
    runGitSim(["commit", "--quiet", "-m", "init"]);

    const simOutDir = path.join(tmpDir, "sim-out");
    fs.mkdirSync(simOutDir, { recursive: true });
    const simEvidenceOpts = {
      engine: "godotjs",
      worktreeRoot: gitRepoDir,
      projectDir: path.join(gitRepoDir, "project"),
      projectSourceRoot: path.join(gitRepoDir, "project"),
      sourcePath: path.join(gitRepoDir, "project", "entry.js"),
      runnerTrustedRoot: gitRepoDir,
      runnerPath: path.join(gitRepoDir, "tools", "runner.cjs"),
      outputPath: path.join(simOutDir, "sample.json"),
      rawSamplePath: path.join(simOutDir, "sample.json.raw.json"),
      logPath: path.join(simOutDir, "sample.json.log"),
      provenancePath: path.join(simOutDir, "sample.json.provenance.json"),
      command: {
        command: path.join(gitRepoDir, "host_sim.exe"),
        args: ["--headless", "--path", path.join(gitRepoDir, "project")],
        cwd: gitRepoDir,
      },
    };

    // Case 8a: .md, doc/** and .github/** modified/created during run -> allowed & listed
    const preEvDoc = prepareBenchmarkRunEvidence(simEvidenceOpts);
    fs.writeFileSync(path.join(gitRepoDir, "README.md"), "# updated during run\n", "utf8");
    fs.mkdirSync(path.join(gitRepoDir, "doc", "assets"), { recursive: true });
    fs.writeFileSync(path.join(gitRepoDir, "doc", "assets", "chart.bin"), Buffer.from([1, 2, 3]));
    fs.mkdirSync(path.join(gitRepoDir, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(path.join(gitRepoDir, ".github", "workflows", "ci.yml"), "name: CI\n", "utf8");
    const docBoundary = finalizeBenchmarkRunEvidence(simEvidenceOpts, preEvDoc);
    assert.deepEqual(docBoundary.allowedWorktreeChanges, [
      ".github/workflows/ci.yml",
      "README.md",
      "doc/assets/chart.bin",
    ]);
    const snapCmpAllowed = compareBenchmarkWorktreeSnapshots(preEvDoc.worktree, docBoundary.post.worktree);
    assert.equal(snapCmpAllowed.compatible, true);
    assert.deepEqual(snapCmpAllowed.allowedChangedPaths, [
      ".github/workflows/ci.yml",
      "README.md",
      "doc/assets/chart.bin",
    ]);

    // Case 8b: js-core/** modified during run -> rejected / stops as before
    const preEvJsCore = prepareBenchmarkRunEvidence(simEvidenceOpts);
    fs.writeFileSync(path.join(gitRepoDir, "js-core", "core.ts"), "export const v = 2;\n", "utf8");
    assert.throws(
      () => finalizeBenchmarkRunEvidence(simEvidenceOpts, preEvJsCore),
      /Immutable benchmark evidence changed during benchmark process: disallowed worktree paths changed: js-core\/core\.ts/u,
    );

    // Case 8c: tools/** modified (even alongside .md change) -> rejected / stops as before
    const preEvTools = collectWorktreeEvidence(gitRepoDir);
    fs.writeFileSync(path.join(gitRepoDir, "README.md"), "# updated again\n", "utf8");
    fs.writeFileSync(path.join(gitRepoDir, "tools", "helper.cjs"), "module.exports = 1;\n", "utf8");
    const postEvTools = collectWorktreeEvidence(gitRepoDir);
    const snapCmpTools = compareBenchmarkWorktreeSnapshots(preEvTools, postEvTools);
    assert.equal(snapCmpTools.compatible, false);
    assert.deepEqual(snapCmpTools.disallowedChangedPaths, ["tools/helper.cjs"]);
    assert.deepEqual(snapCmpTools.allowedChangedPaths, ["README.md"]);

    // Case 8d: Retained Formal Run #1 (windows-v8-canonical-mechanisms-20261214T141402Z-21512) records pass validation
    const retainedRun1Dir = path.join(
      repoRoot,
      ".generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261214T141402Z-21512",
    );
    if (fs.existsSync(retainedRun1Dir)) {
      const retainedReport = JSON.parse(
        fs.readFileSync(path.join(retainedRun1Dir, "canonical-mechanism-report.json"), "utf8"),
      );
      validateCanonicalCommercialReport(retainedReport);
      for (let slotIdx = 1; slotIdx <= 5; slotIdx += 1) {
        for (const eng of ["godotjs", "godottsx"]) {
          const samplePath = path.join(retainedRun1Dir, `slot-${slotIdx}`, eng, "sample.json");
          const verified = validateBenchmarkProvenanceArtifact(samplePath, eng, slotIdx, {
            requireCurrentWorktree: false,
          });
          assert.equal(verified.verified, true);
        }
      }
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          godotLaunched: false,
          testsPassed: [
            "single_active_process_mutual_exclusion",
            "per_round_order_rotation_and_lockstep_items",
            "scenario_index_mismatch_group_abort",
            "worker_exit_group_abort_and_cleanup",
            "worker_socket_disconnect_group_abort_and_kill",
            "non_godot_host_staging_control_validity_and_timing_fn_byte_identity",
            "canonical_report_interleaved_control_blocker_and_shipping_rejection",
            "worktree_exempt_markdown_doc_github_vs_disallowed_paths_and_run1_compat",
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
