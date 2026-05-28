const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks", "wechat-devtools-runtime-log.json");
const defaultReferenceEvidenceDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-wechat");
const defaultCandidateEvidenceDir = path.join(root, ".generated-checks", "wechat-basketball-candidate");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: "1",
  WECHAT_DEVTOOLS_VISUAL_MODE: "godot-basketball-commercial",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
};

if (require.main === module) {
  main();
}

module.exports = {
  assertCandidateRuntimeReport,
  assertFinalAcceptance,
  readRuntimeReport,
  run,
  writeCandidateEvidence,
};

function main() {
  const childResult = run("tests/run-wechat-basketball-runtime-log.cjs", env);
  const report = readRuntimeReport();
  const candidateDir = writeCandidateEvidence(report);
  assertFinalAcceptance({
    report,
    childResult,
    referenceDir: resolveEvidenceDir("JSBRADGE_WECHAT_REFERENCE_EVIDENCE_DIR", defaultReferenceEvidenceDir),
    candidateDir,
  });
  console.log("Puerts Basketball final WeChat direct-renderer acceptance passed.");
}

function readRuntimeReport(customReportPath = reportPath) {
  try {
    return JSON.parse(fs.readFileSync(customReportPath, "utf8"));
  } catch (error) {
    throw new Error(`Final acceptance failed: runtime report missing/invalid. See ${customReportPath}`);
  }
}

function assertCandidateRuntimeReport(report, childResult = { status: 0 }, customReportPath = reportPath) {
  const renderer = report.rendererRuntimeReport || {};
  assertFinal(renderer.renderStrategy === "godot-webgl-direct", "renderStrategy must be godot-webgl-direct", customReportPath);
  assertFinal(renderer.profileName === "basketball", "profileName must be basketball", customReportPath);
  assertFinal(renderer.godotStarted === true, "Godot must report godot-started", customReportPath);
  assertFinal(renderer.godotRenderBlocked === false, "Godot renderer must not be blocked", customReportPath);
  assertFinal(
    renderer.basketballCommercialScenePresent === true,
    "real Godot Basketball commercial scene must be present; complete the Puerts reference parity baseline before declaring commercial completion",
    customReportPath
  );
  assertFinal(renderer.fallbackRejected === true, "marker/canvas fallback must be rejected", customReportPath);
  assertFinal((report.fatalCount || 0) === 0, "fatal runtime logs must be absent", customReportPath);
  assertFinal((report.abortRejectionCount || 0) === 0, "abort rejections must be absent", customReportPath);
  assertFinal((report.papiBasketballSmokePassedCount || 0) > 0, "Basketball PAPI smoke must pass", customReportPath);
  assertFinal((report.basketballCommercialSmokePassedCount || 0) > 0, "Basketball commercial smoke must pass", customReportPath);
  assertFinal((report.basketballTouchInputObservedCount || 0) > 0, "Basketball touch input must reach Puerts/Godot", customReportPath);
  assertFinal((report.basketballShotStateChangedCount || 0) > 0, "Basketball shot state must change", customReportPath);
  assertFinal((report.basketballScoreChainObservedCount || 0) > 0, "Basketball score chain must be observed", customReportPath);
  assertFinal((report.basketballTsShotCount || 0) > 0, "Basketball shot must be driven by Puerts TS behaviour", customReportPath);
  assertFinal((report.basketballTsPrescoreCount || 0) > 0, "Basketball prescore must be driven by Puerts TS behaviour", customReportPath);
  assertFinal((report.basketballTsScoreCount || 0) > 0, "Basketball score must be driven by Puerts TS behaviour", customReportPath);
  assertFinal((report.basketballCanvasValidationReadyCount || 0) === 0, "Basketball canvas validation fallback must be absent", customReportPath);
  assertFinal((report.papiVisualDemoTickCount || 0) === 0, "PAPI visual demo tick must be absent for basketball", customReportPath);

  if (childResult.error) {
    throw new Error(
      `Final acceptance failed: runtime-log child command failed: ${childResult.error.message}. See ${customReportPath}`
    );
  }
  if (childResult.status !== 0) {
    throw new Error(
      `Final acceptance failed: runtime-log child command failed with status ${childResult.status ?? 1}. See ${customReportPath}`
    );
  }
}

function assertFinalAcceptance({ report, childResult = { status: 0 }, referenceDir, candidateDir, customReportPath = reportPath }) {
  assertCandidateRuntimeReport(report, childResult, customReportPath);
  runParityEvidenceComparison(referenceDir, candidateDir, customReportPath);
}

function runParityEvidenceComparison(referenceDir, candidateDir, customReportPath = reportPath) {
  assertFinal(referenceDir, "Puerts reference parity baseline evidence directory must be provided", customReportPath);
  assertFinal(candidateDir, "Godot candidate parity evidence directory must be provided", customReportPath);
  const result = childProcess.spawnSync(
    process.execPath,
    ["tools/wechat-basketball-parity/compare-evidence.cjs", "--reference", referenceDir, "--candidate", candidateDir],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    }
  );
  if (result.error) {
    throw new Error(
      `Final acceptance failed: Puerts reference parity baseline comparison could not run: ${result.error.message}. See ${customReportPath}`
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `Final acceptance failed: Puerts reference parity baseline comparison failed. ${result.stderr || result.stdout || ""}`.trim()
    );
  }
}

function writeCandidateEvidence(report, candidateDir = resolveEvidenceDir("JSBRADGE_WECHAT_CANDIDATE_EVIDENCE_DIR", defaultCandidateEvidenceDir)) {
  fs.mkdirSync(candidateDir, { recursive: true });
  fs.writeFileSync(path.join(candidateDir, "runtime-log.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const screenshotPath = report && report.consoleScreenshot && report.consoleScreenshot.screenshotPath;
  if (screenshotPath && fs.existsSync(screenshotPath)) {
    fs.copyFileSync(screenshotPath, path.join(candidateDir, "screenshot.png"));
  }
  return candidateDir;
}

function resolveEvidenceDir(envName, defaultDir) {
  const value = (process.env[envName] || "").trim();
  return value ? path.resolve(value) : defaultDir;
}

function run(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "inherit",
    timeout: Number(process.env.JSBRADGE_BASKETBALL_FINAL_TIMEOUT_MS || 900000),
    windowsHide: true,
  });
  return {
    error: result.error,
    status: result.status,
  };
}

function assertFinal(condition, message, customReportPath = reportPath) {
  if (!condition) {
    throw new Error(`Final acceptance failed: ${message}. See ${customReportPath}`);
  }
}
