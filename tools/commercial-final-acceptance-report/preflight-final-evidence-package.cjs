#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const evidenceChecklistPath = path.join(root, "docs", "project", "commercial-final-evidence-package-checklist.json");
const outputDir = process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR)
  : path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "final-evidence-preflight.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-preflight.md");
const bootstrapJsonPath = path.join(outputDir, "final-evidence-bootstrap.json");
const evidenceChecklist = readEvidenceChecklist();
const bootstrapReport = readBootstrapReport();
const bootstrapSuggestedEnvironment = bootstrapReport && typeof bootstrapReport.suggestedEnvironment === "object" && bootstrapReport.suggestedEnvironment
  ? bootstrapReport.suggestedEnvironment
  : {};
const currentBaselineManualRecheck = withChecklistContract({
  id: "current-baseline-manual-recheck",
  script: path.join(root, "tools", "commercial-final-acceptance-report", "assert-current-baseline-manual-recheck.cjs"),
  inputs: [],
  optionalInputs: [],
});
const nativeRuntimeBackendImplementation = withChecklistContract({
  id: "native-runtime-backend-implementation",
  script: path.join(root, "tools", "native-runtime-backend-implementation", "assert-implementation-closed.cjs"),
  inputs: [],
  optionalInputs: [],
});

const requirements = [
  withChecklistContract({
    id: "native-runtime-backend-dependencies",
    inputs: [],
  }),
  withChecklistContract({
    id: "web-wasm-papi-runtime-evidence",
  }),
  withChecklistContract({
    id: "native-v8-target-evidence",
  }),
  withChecklistContract({
    id: "native-jsc-target-evidence",
  }),
  withChecklistContract({
    id: "native-target-platform-evidence",
  }),
];

const result = {
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
  ok: true,
  nextActionPlan: createNextActionPlanSummary(),
  groups: [
    inspectClosedGate(currentBaselineManualRecheck),
    inspectRequirement(requirements[0]),
    inspectClosedGate(nativeRuntimeBackendImplementation),
    ...requirements.slice(1).map(inspectRequirement),
  ],
};
result.ok = result.groups.every(group => group.ok);
writeReport(result);

if (result.ok) {
  console.log("最终商业证据输入预检已通过。");
  for (const group of result.groups) {
    console.log(`- ${group.id}=${group.status}`);
    console.log(`  - 验收标准：${group.acceptanceCriterion}`);
  }
  console.log("- 下一步：npm run validate:commercial-final-evidence-package");
  console.log(`- 下一步执行计划：${result.nextActionPlan.files.powershell}`);
  process.exit(0);
}

console.error("最终商业证据预检未通过。");
for (const group of result.groups) {
  console.error(`- ${group.id}=${group.status}`);
  for (const input of group.inputs || []) {
    const resolvedIntake = getResolvedInputIntake(input);
    if (input.ok && resolvedIntake) {
      console.error(`  - 输入投递目录：${input.name}`);
      if (input.resolution === "closed-suggested-evidence") {
        console.error(`    使用建议值：${input.suggestedValue}`);
      }
      console.error(`    投递目录状态：期望 ${formatList(resolvedIntake.expectedEvidenceFiles)}；已有 ${formatList(resolvedIntake.presentEvidenceFiles)}；缺少 ${formatList(resolvedIntake.missingEvidenceFiles)}`);
      for (const line of formatSourceCommitMismatchLines(resolvedIntake)) {
        console.error(`    ${line}`);
      }
      if (resolvedIntake.strictClosureCommand) {
        console.error(`    严格闭合命令：${resolvedIntake.strictClosureCommand}`);
      }
    }
  }
  for (const missing of group.missingInputs) {
    console.error(`  - 缺少或路径不可用：${missing.name}`);
    console.error(`    当前值：${missing.value || "(empty)"}`);
    if (missing.suggestedValue) {
      console.error(`    建议值：${missing.suggestedValue}`);
      console.error(`    建议来源：${missing.suggestionSource}`);
      console.error(`    建议路径可用：${missing.suggestedValueExists ? "是" : "否"}`);
      if (missing.suggestedIntake) {
        console.error(`    投递目录状态：期望 ${formatList(missing.suggestedIntake.expectedEvidenceFiles)}；已有 ${formatList(missing.suggestedIntake.presentEvidenceFiles)}；缺少 ${formatList(missing.suggestedIntake.missingEvidenceFiles)}`);
        for (const line of formatSourceCommitMismatchLines(missing.suggestedIntake)) {
          console.error(`    ${line}`);
        }
        if (missing.suggestedIntake.strictClosureCommand) {
          console.error(`    严格闭合命令：${missing.suggestedIntake.strictClosureCommand}`);
        }
      }
      if (missing.suggestedDoctor) {
        console.error(`    doctor 摘要：${formatSuggestedDoctor(missing.suggestedDoctor)}`);
      }
    }
  }
  console.error(`  - 验收标准：${group.acceptanceCriterion}`);
  console.error(`  - 采集/验证命令：${group.commands.join(" ; ")}`);
}
console.error("- 最终证据包验证：npm run validate:commercial-final-evidence-package");
console.error(`- 下一步执行计划：${result.nextActionPlan.files.powershell}`);
process.exit(1);

function createNextActionPlanSummary() {
  const generatedFiles = bootstrapReport && typeof bootstrapReport.generatedFiles === "object" && bootstrapReport.generatedFiles
    ? bootstrapReport.generatedFiles
    : {};
  return {
    files: {
      json: generatedFiles.nextActionsJson || normalizeOutputPath(path.join(outputDir, "final-evidence-next-actions.json")),
      markdown: generatedFiles.nextActionsMarkdown || normalizeOutputPath(path.join(outputDir, "final-evidence-next-actions.md")),
      powershell: generatedFiles.nextActionsPowerShell || normalizeOutputPath(path.join(outputDir, "final-evidence-next-actions.ps1")),
    },
  };
}

function withChecklistContract(requirement) {
  const checklistGroup = getChecklistGroup(requirement.id);
  return {
    ...requirement,
    inputs: Array.isArray(requirement.inputs)
      ? requirement.inputs
      : normalizeList(checklistGroup.requiredInputs),
    optionalInputs: Array.isArray(requirement.optionalInputs)
      ? requirement.optionalInputs
      : normalizeList(checklistGroup.optionalInputs),
    commands: normalizeList(checklistGroup.requiredCommands),
    acceptanceCriterion: checklistGroup.acceptanceCriterion || "",
  };
}

function getChecklistGroup(id) {
  const group = (evidenceChecklist.requiredEvidenceGroups || []).find(item => item.id === id);
  if (!group) {
    throw new Error(`最终商业证据包清单缺少证据组：${id}`);
  }
  return group;
}

function inspectRequirement(requirement) {
  const inputStates = requirement.inputs.map(name => inspectInput(name, true));
  const optionalInputStates = (requirement.optionalInputs || []).map(name => inspectInput(name, false));
  const missingInputs = inputStates.filter(input => !input.ok);
  const closedFromSuggestedEvidence = missingInputs.length === 0
    && inputStates.some(input => input.resolution === "closed-suggested-evidence");
  return {
    id: requirement.id,
    ok: missingInputs.length === 0,
    status: missingInputs.length === 0
      ? (closedFromSuggestedEvidence ? "closed" : "inputs-configured")
      : "missing-inputs",
    inputs: inputStates,
    optionalInputs: optionalInputStates,
    missingInputs,
    commands: requirement.commands,
    acceptanceCriterion: requirement.acceptanceCriterion,
  };
}

function inspectClosedGate(requirement) {
  const check = childProcess.spawnSync(process.execPath, [requirement.script], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (check.error) throw check.error;
  const ok = check.status === 0;
  return {
    id: requirement.id,
    ok,
    status: ok ? "closed" : "not-closed",
    inputs: [],
    optionalInputs: [],
    missingInputs: [],
    commands: requirement.commands,
    acceptanceCriterion: requirement.acceptanceCriterion,
  };
}

function inspectInput(name, required) {
  const value = process.env[name] ?? "";
  const parts = splitInputPaths(value);
  const existingParts = parts.filter(item => fs.existsSync(resolveMaybeRelative(item)));
  const suggestedValue = bootstrapSuggestedEnvironment[name] || "";
  const suggestedPaths = splitInputPaths(suggestedValue);
  const suggestedExistingPaths = suggestedPaths.filter(item => fs.existsSync(resolveMaybeRelative(item)));
  const inputIntake = inspectSuggestedIntake(parts);
  const suggestedIntake = inspectSuggestedIntake(suggestedPaths);
  const suggestedDoctor = inspectSuggestedDoctor(name);
  const configured = parts.length > 0 && existingParts.length === parts.length;
  const closedSuggestedEvidence = !configured && required && isClosedSuggestedEvidenceInput(name, suggestedIntake, suggestedDoctor);
  return {
    name,
    value,
    required,
    ok: configured || closedSuggestedEvidence,
    resolution: configured ? "configured" : (closedSuggestedEvidence ? "closed-suggested-evidence" : "missing"),
    paths: parts,
    existingPaths: existingParts,
    suggestedValue,
    suggestionSource: suggestedValue ? "doctor:commercial-final-evidence" : "",
    suggestedValueExists: suggestedPaths.length > 0 && suggestedExistingPaths.length === suggestedPaths.length,
    suggestedPaths,
    suggestedExistingPaths,
    inputIntake,
    suggestedIntake,
    suggestedDoctor,
  };
}

function isClosedSuggestedEvidenceInput(name, suggestedIntake, suggestedDoctor) {
  if (!isIntakeEvidenceComplete(suggestedIntake)) {
    return false;
  }
  if (name === "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE") {
    return suggestedDoctor?.kind === "douyin-runtime-evidence"
      && suggestedDoctor.status === "evidence-file-present"
      && suggestedDoctor.webWasmPapiRuntimeEvidence?.runtimeObservationClosed === true;
  }
  const report = suggestedDoctor?.targetEvidence?.evidenceReport;
  if (!report || report.finalClosed !== true || report.templateCheckOnly === true) {
    return false;
  }
  switch (name) {
    case "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR":
      return suggestedDoctor.kind === "v8-target-evidence";
    case "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR":
      return suggestedDoctor.kind === "jsc-target-evidence";
    case "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR":
      return suggestedDoctor.kind === "native-target-evidence";
    default:
      return false;
  }
}

function inspectSuggestedDoctor(name) {
  switch (name) {
    case "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE":
      return createDouyinRuntimeDoctorSummary();
    case "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS":
      return createDependencyDoctorSummary();
    case "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR":
      return createTargetDoctorSummary("v8-target-evidence", bootstrapReport.targetEvidence?.v8, /V8/);
    case "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR":
      return createTargetDoctorSummary("jsc-target-evidence", bootstrapReport.targetEvidence?.javascriptcore, /JavaScriptCore|JSC/);
    case "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR":
      return createTargetDoctorSummary("native-target-evidence", bootstrapReport.targetEvidence?.nativeTarget, /iOS\/macOS native|quickjs-ng/);
    default:
      return null;
  }
}

function createDouyinRuntimeDoctorSummary() {
  const evidencePath = process.env.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE || bootstrapSuggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE || "";
  if (!evidencePath) {
    return null;
  }
  const resolvedEvidencePath = resolveMaybeRelative(evidencePath);
  const evidenceDirectory = path.dirname(resolvedEvidencePath);
  const consoleLogPath = path.join(evidenceDirectory, "douyin-console.txt");
  const consoleScreenshotPath = path.join(evidenceDirectory, "douyin-console-screenshot.json");
  const packageManifestPath = path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json");
  const gameJsPath = path.join(root, "godot-js-bridge-demo", "build", "douyingame", "game.js");
  const gameJsText = readTextFileIfSmall(gameJsPath, 10 * 1024 * 1024);
  return {
    kind: "douyin-runtime-evidence",
    status: fs.existsSync(resolvedEvidencePath) ? "evidence-file-present" : "missing-douyin-runtime-evidence",
    webWasmPapiRuntimeEvidence: createWebWasmPapiRuntimeEvidenceSummary(),
    requiredFinalLog: "papi-smoke-passed",
    requiredRuntimeSignals: [
      "dispatcherBackend=web-wasm-cpp",
      "papi.node.get",
      "BasketballController",
      "elapsedMs>=0",
    ],
    evidenceFile: createFileInfo(resolvedEvidencePath),
    consoleLog: createFileInfo(consoleLogPath),
    consoleScreenshot: createFileInfo(consoleScreenshotPath),
    packageManifest: createFileInfo(packageManifestPath),
    staticInstrumentation: {
      gameJs: createFileInfo(gameJsPath),
      containsPapiSmokeCode: typeof gameJsText === "string" && gameJsText.includes("papi-smoke-passed"),
      note: "静态包 instrumentation 不能替代 runtime observation",
    },
    collectCommand: `npm run collect:douyin-renderer-runtime-evidence -- --project godot-js-bridge-demo/build/douyingame --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-output ${quoteCommandArg(consoleLogPath)} --console-screenshot ${quoteCommandArg(consoleScreenshotPath)} --output ${quoteCommandArg(resolvedEvidencePath)} --check-final`,
    importCommand: `npm run import:douyin-renderer-runtime-evidence -- --input ${quoteCommandArg(consoleLogPath)} --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-screenshot ${quoteCommandArg(consoleScreenshotPath)} --output ${quoteCommandArg(resolvedEvidencePath)} --check-final`,
    nextAction: "优先使用 collect:douyin-renderer-runtime-evidence 通过官方 tt-minigame-ide-cli + CDP 采集真实运行日志；若 IDE 环境无法自动采集，再从抖音开发者工具或真机 console 导出 douyin-console.txt 后导入。",
  };
}

function createWebWasmPapiRuntimeEvidenceSummary() {
  const evidence = bootstrapReport.webWasmPapiRuntimeEvidence;
  if (!evidence || typeof evidence !== "object") {
    return {
      runtimeObservationClosed: false,
      reason: "missing-bootstrap-web-wasm-papi-runtime-evidence",
    };
  }
  return {
    runtimeObservationClosed: evidence.runtimeObservationClosed === true,
    dispatcherBackend: evidence.dispatcherBackend || "",
    wechatElapsedMsObserved: evidence.wechatElapsedMsObserved === true,
    douyinElapsedMsObserved: evidence.douyinElapsedMsObserved === true,
    missingRuntimeObservationPlatforms: normalizeList(evidence.missingRuntimeObservationPlatforms),
    reason: evidence.reason || "",
  };
}

function createDependencyDoctorSummary() {
  const scan = bootstrapReport.dependencyScan;
  if (!scan || !scan.engines) {
    return null;
  }
  const v8 = scan.engines.v8 || {};
  const javascriptcore = scan.engines.javascriptcore || {};
  return {
    kind: "dependency-scan",
    finalCommercialDependencyClosed: scan.finalCommercialDependencyClosed === true,
    v8WindowsX64: createDependencyTargetSummary(v8.requiredTargets?.windowsX64),
    v8AndroidArm64: createDependencyTargetSummary(v8.requiredTargets?.androidArm64),
    javascriptcore: {
      dependencyStatus: javascriptcore.dependencyStatus || "",
      commercialDependencyReady: javascriptcore.commercialDependencyReady === true,
    },
    rejectedWindowsLibraries: Array.isArray(v8.requiredTargets?.windowsX64?.rejectedLibraries)
      ? v8.requiredTargets.windowsX64.rejectedLibraries.map(item => ({
        library: item.library || "",
        architecture: item.architecture || "",
        machine: item.machine || "",
        reason: item.reason || "",
      }))
      : [],
    missingExternalEvidence: filterMissingExternalEvidence(/SDK|V8 Windows x64|V8 Android arm64-v8a|JavaScriptCore/)
      .filter(item => !/target evidence/.test(item)),
  };
}

function createDependencyTargetSummary(target) {
  return {
    dependencyStatus: target?.dependencyStatus || "",
    libraries: normalizeList(target?.libraries),
  };
}

function createTargetDoctorSummary(kind, targetEvidence, missingPattern) {
  if (!targetEvidence) {
    return null;
  }
  const summarizedTargetEvidence = kind === "v8-target-evidence"
    ? {
      ...targetEvidence,
      liveAdbDeviceState: inspectLiveAdbDeviceState(),
    }
    : targetEvidence;
  return {
    kind,
    targetEvidence: summarizedTargetEvidence,
    missingExternalEvidence: filterMissingExternalEvidence(missingPattern),
  };
}

function filterMissingExternalEvidence(pattern) {
  return normalizeList(bootstrapReport.missingExternalEvidence).filter(item => pattern.test(item));
}

function createFileInfo(filePath) {
  const exists = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  return {
    path: normalizeOutputPath(filePath),
    exists,
    sizeBytes: exists ? fs.statSync(filePath).size : 0,
  };
}

function readTextFileIfSmall(filePath, maxBytes) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  const stat = fs.statSync(filePath);
  if (stat.size > maxBytes) {
    return null;
  }
  return fs.readFileSync(filePath, "utf8");
}

function inspectLiveAdbDeviceState() {
  const adb = process.env.ADB_BIN || "adb";
  const result = childProcess.spawnSync(adb, ["devices"], {
    cwd: root,
    encoding: "utf8",
    timeout: 10000,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(adb),
    windowsHide: true,
  });
  return summarizeAdbDeviceState({
    ok: !result.error && result.status === 0,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? result.error.message || String(result.error) : "",
    command: adb,
  });
}

function summarizeAdbDeviceState({ ok, stdout, stderr, error, command }) {
  if (!ok) {
    return {
      adbAvailable: false,
      command,
      status: "adb-unavailable",
      authorizedDevices: [],
      unauthorizedDevices: [],
      offlineDevices: [],
      otherDevices: [],
      rawOutput: stdout,
      error: error || stderr,
      recommendation: "未能执行 adb devices；请确认 ADB 已安装并可通过 ADB_BIN 指定。",
    };
  }
  const devices = parseAdbDevices(stdout);
  const authorizedDevices = devices.filter(device => device.state === "device").map(device => device.serial);
  const unauthorizedDevices = devices.filter(device => device.state === "unauthorized").map(device => device.serial);
  const offlineDevices = devices.filter(device => device.state === "offline").map(device => device.serial);
  const otherDevices = devices.filter(device => !["device", "unauthorized", "offline"].includes(device.state)).map(device => `${device.serial}:${device.state}`);
  let status = "no-devices";
  if (authorizedDevices.length > 0) {
    status = "authorized";
  } else if (unauthorizedDevices.length > 0) {
    status = "unauthorized";
  } else if (offlineDevices.length > 0) {
    status = "offline";
  } else if (otherDevices.length > 0) {
    status = "other-state";
  }
  return {
    adbAvailable: true,
    command,
    status,
    authorizedDevices,
    unauthorizedDevices,
    offlineDevices,
    otherDevices,
    rawOutput: stdout,
    error: stderr,
    recommendation: createAdbRecommendation(status),
  };
}

function parseAdbDevices(stdout) {
  return String(stdout || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^List of devices attached/i.test(line))
    .map(line => {
      const parts = line.split(/\s+/);
      return {
        serial: parts[0] || "",
        state: parts[1] || "",
      };
    })
    .filter(device => device.serial && device.state);
}

function createAdbRecommendation(status) {
  switch (status) {
    case "authorized":
      return "已检测到授权 Android 设备；仍需满足 ro.product.cpu.abi=arm64-v8a，或 ro.product.cpu.abilist 包含 arm64-v8a。";
    case "unauthorized":
      return "Android 设备未授权；请在设备上允许 USB 调试后重新采集。";
    case "offline":
      return "Android 设备处于 offline；请重新插拔设备、重启 adb server 或确认设备调试状态后重新采集。";
    case "other-state":
      return "Android 设备处于非标准状态；请确认 ADB 状态后重新采集。";
    default:
      return "连接 Android V8 目标设备或 abiList 包含 arm64-v8a 的模拟器，开启 USB 调试并授权后重新采集。";
  }
}

function quoteCommandArg(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

function inspectSuggestedIntake(suggestedPaths) {
  for (const suggestedPath of suggestedPaths) {
    const resolvedPath = resolveMaybeRelative(suggestedPath);
    const directory = fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()
      ? path.dirname(resolvedPath)
      : resolvedPath;
    const manifestPath = path.join(directory, "_intake", "evidence-intake-manifest.json");
    if (!fs.existsSync(manifestPath) || !fs.statSync(manifestPath).isFile()) {
      continue;
    }
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const expectedEvidenceFiles = Array.isArray(manifest.expectedEvidenceFiles)
        ? manifest.expectedEvidenceFiles.map(item => String(item)).filter(Boolean)
        : [];
      const presentEvidenceFiles = expectedEvidenceFiles.filter(file => {
        const filePath = path.join(directory, file);
        return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
      });
      const missingEvidenceFiles = expectedEvidenceFiles.filter(file => !presentEvidenceFiles.includes(file));
      const sourceCommitMustMatch = typeof manifest.sourceCommitMustMatch === "string"
        ? manifest.sourceCommitMustMatch
        : "";
      const sourceCommitEvidenceFiles = Array.isArray(manifest.sourceCommitEvidenceFiles)
        ? manifest.sourceCommitEvidenceFiles.map(item => String(item)).filter(Boolean)
        : expectedEvidenceFiles.filter(file => /\.json$/i.test(file));
      const sourceCommitMismatches = sourceCommitMustMatch
        ? inspectSourceCommitMismatches(directory, sourceCommitEvidenceFiles, sourceCommitMustMatch)
        : [];
      const topLevelJsonFiles = fs.existsSync(directory) && fs.statSync(directory).isDirectory()
        ? fs.readdirSync(directory).filter(entry => entry.endsWith(".json")).sort()
        : [];
      return {
        manifestPath,
        directory,
        evidenceGroupId: manifest.evidenceGroupId || "",
        inputEnv: manifest.inputEnv || "",
        expectedEvidenceFiles,
        presentEvidenceFiles,
        missingEvidenceFiles,
        sourceCommitMustMatch,
        sourceCommitEvidenceFiles,
        sourceCommitMismatches,
        topLevelJsonFiles,
        strictClosureCommand: manifest.strictClosureCommand || "",
        requiredSignals: Array.isArray(manifest.requiredSignals) ? manifest.requiredSignals : [],
      };
    } catch {
      return {
        manifestPath,
        directory,
        evidenceGroupId: "",
        inputEnv: "",
        expectedEvidenceFiles: [],
        presentEvidenceFiles: [],
        missingEvidenceFiles: [],
        sourceCommitMustMatch: "",
        sourceCommitEvidenceFiles: [],
        sourceCommitMismatches: [],
        topLevelJsonFiles: [],
        strictClosureCommand: "",
        requiredSignals: [],
        error: "intake-manifest-unreadable",
      };
    }
  }
  return null;
}

function readBootstrapReport() {
  if (!fs.existsSync(bootstrapJsonPath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(bootstrapJsonPath, "utf8"));
  } catch {
    return {};
  }
}

function readEvidenceChecklist() {
  if (!fs.existsSync(evidenceChecklistPath)) {
    throw new Error(`缺少最终商业证据包清单：${normalizeOutputPath(evidenceChecklistPath)}`);
  }
  return JSON.parse(fs.readFileSync(evidenceChecklistPath, "utf8"));
}

function splitInputPaths(value) {
  return value.split(path.delimiter).map(item => item.trim()).filter(Boolean);
}

function normalizeOutputPath(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}

function resolveMaybeRelative(inputPath) {
  return path.isAbsolute(inputPath) ? inputPath : path.join(root, inputPath);
}

function writeReport(report) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputJsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(outputMarkdownPath, withUtf8Bom(renderMarkdown(report)), "utf8");
}

function renderMarkdown(report) {
  return [
    "# 最终商业证据预检报告",
    "",
    "> 本报告由 `tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs` 生成，用于在进入最终商业验收前检查证据目录和环境变量是否齐备。",
    "> `inputs-configured` 只表示必填输入路径已配置，不表示证据内容已经闭合；最终闭合仍以各严格闭合命令和 `validate:commercial-final-closure` 为准。",
    "",
    `预检通过：${report.ok ? "是" : "否"}`,
    "",
    "| 证据组 | 状态 | 缺失必填输入 | 建议值 | 投递目录状态 | 可选输入 | 验收标准 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...report.groups.map(group => {
      const missing = group.missingInputs.map(input => input.name).join("<br>") || "无";
      const suggestions = group.missingInputs
        .map(input => input.suggestedValue
          ? renderSuggestionMarkdown(input)
          : "")
        .filter(Boolean)
        .join("<br><br>") || "无";
      const intakeStatus = group.inputs
        .map(renderInputIntakeMarkdown)
        .filter(Boolean)
        .join("<br><br>") || "无";
      const optional = (group.optionalInputs || []).map(input => input.name).join("<br>") || "无";
      return `| \`${group.id}\` | ${group.status} | ${missing} | ${suggestions} | ${intakeStatus} | ${optional} | ${group.acceptanceCriterion} |`;
    }),
    "",
    "## 下一步命令",
    "",
    ...report.groups.flatMap(group => [
      `### ${group.id}`,
      "",
      ...group.commands.map(command => `- \`${command}\``),
      "",
    ]),
    "- `npm run validate:commercial-final-evidence-package`",
    "",
    "## 下一步执行计划",
    "",
    `- 结构化计划：\`${report.nextActionPlan.files.json}\``,
    `- 中文计划：\`${report.nextActionPlan.files.markdown}\``,
    `- PowerShell 脚本：\`${report.nextActionPlan.files.powershell}\``,
    "",
  ].join("\n");
}

function renderInputIntakeMarkdown(input) {
  const resolvedIntake = getResolvedInputIntake(input);
  if (!input || !resolvedIntake) {
    return "";
  }
  const lines = [
    `${input.name}`,
    ...(input.resolution === "closed-suggested-evidence" ? [`使用建议值：\`${input.suggestedValue}\``] : []),
    `投递目录状态：期望 ${formatList(resolvedIntake.expectedEvidenceFiles)}；已有 ${formatList(resolvedIntake.presentEvidenceFiles)}；缺少 ${formatList(resolvedIntake.missingEvidenceFiles)}`,
    ...formatSourceCommitMismatchLines(resolvedIntake),
  ];
  if (resolvedIntake.strictClosureCommand) {
    lines.push(`严格闭合命令：\`${resolvedIntake.strictClosureCommand}\``);
  }
  return lines.join("<br>");
}

function getResolvedInputIntake(input) {
  if (!input) {
    return null;
  }
  if (input.inputIntake) {
    return input.inputIntake;
  }
  if (input.resolution === "closed-suggested-evidence") {
    return input.suggestedIntake;
  }
  return null;
}

function renderSuggestionMarkdown(input) {
  const lines = [
    `${input.name}`,
    `建议值：\`${input.suggestedValue}\``,
    `建议来源：${input.suggestionSource}`,
    `建议路径可用：${input.suggestedValueExists ? "是" : "否"}`,
  ];
  if (input.suggestedIntake) {
    lines.push(`投递目录状态：期望 ${formatList(input.suggestedIntake.expectedEvidenceFiles)}；已有 ${formatList(input.suggestedIntake.presentEvidenceFiles)}；缺少 ${formatList(input.suggestedIntake.missingEvidenceFiles)}`);
    lines.push(...formatSourceCommitMismatchLines(input.suggestedIntake));
    if (input.suggestedIntake.strictClosureCommand) {
      lines.push(`严格闭合命令：\`${input.suggestedIntake.strictClosureCommand}\``);
    }
  }
  if (input.suggestedDoctor) {
    lines.push(`doctor 摘要：${formatSuggestedDoctor(input.suggestedDoctor)}`);
  }
  return lines.join("<br>");
}

function formatSuggestedDoctor(doctor) {
  if (!doctor) {
    return "无";
  }
  if (doctor.kind === "dependency-scan") {
    const parts = [
      `V8 Windows x64=${doctor.v8WindowsX64.dependencyStatus || "unknown"}`,
      `V8 Android arm64-v8a=${doctor.v8AndroidArm64.dependencyStatus || "unknown"}`,
      `JavaScriptCore=${doctor.javascriptcore.dependencyStatus || "unknown"}`,
    ];
    if (Array.isArray(doctor.rejectedWindowsLibraries) && doctor.rejectedWindowsLibraries.length > 0) {
      parts.push(`已拒绝 Windows 库=${doctor.rejectedWindowsLibraries.map(item => `${item.architecture || "unknown"}:${item.reason || "unknown"}`).join(", ")}`);
    }
    return parts.join("；");
  }
  if (doctor.kind === "douyin-runtime-evidence") {
    return [
      `抖音 runtime 证据=${doctor.status || "unknown"}`,
      `证据文件=${formatExists(doctor.evidenceFile)}`,
      `真实 console=douyin-console.txt ${doctor.consoleLog?.exists ? "存在" : "缺失"}`,
      `requiredFinalLog=${doctor.requiredFinalLog || "papi-smoke-passed"}`,
      `静态包 instrumentation=${doctor.staticInstrumentation?.containsPapiSmokeCode ? "存在" : "未确认"}`,
      doctor.staticInstrumentation?.note || "静态包 instrumentation 不能替代 runtime observation",
      `采集命令=${doctor.collectCommand || "-"}`,
      `导入命令=${doctor.importCommand || "-"}`,
    ].join("；");
  }
  if (doctor.kind === "v8-target-evidence") {
    const evidence = doctor.targetEvidence || {};
    const androidDeviceDiagnostics = evidence.androidDeviceDiagnostics || null;
    const androidDeviceAbi = androidDeviceDiagnostics?.deviceAbi || {};
    const liveAdbDeviceState = evidence.liveAdbDeviceState || null;
    const parts = [
      `Windows runtime=${formatExists(evidence.windowsRuntimeArtifact)}`,
      `Android runtime=${formatExists(evidence.androidRuntimeArtifact)}`,
      `Android APK=${formatExists(evidence.androidApk)}`,
      `授权 Android 设备=${formatList(evidence.authorizedAndroidDevices)}`,
      `ADB 缓存状态=${evidence.adbDeviceState?.status || "-"}`,
      `ADB 建议=${formatAndroidV8AdbRecommendation(evidence.adbDeviceState?.recommendation, androidDeviceDiagnostics)}`,
    ];
    if (liveAdbDeviceState) {
      parts.push(`当前 ADB 状态=${liveAdbDeviceState.status || "-"}`);
      parts.push(`当前授权 Android 设备=${formatList(liveAdbDeviceState.authorizedDevices)}`);
      parts.push(`当前 ADB 建议=${formatAndroidV8AdbRecommendation(liveAdbDeviceState.recommendation, androidDeviceDiagnostics)}`);
    }
    if (androidDeviceDiagnostics) {
      const collectability = formatAndroidV8Collectability(androidDeviceDiagnostics);
      if (collectability) {
        parts.push(`Android V8 采集状态=${collectability}`);
      }
      parts.push(`Android V8 ABI=${androidDeviceDiagnostics.reason || (androidDeviceDiagnostics.ok === false ? "blocked" : "ok")}`);
      parts.push(`requiredPrimaryAbi=${androidDeviceDiagnostics.requiredPrimaryAbi || "arm64-v8a"}`);
      parts.push(`primaryAbi=${androidDeviceAbi.primaryAbi || "-"}`);
      parts.push(`nativeBridge=${androidDeviceAbi.nativeBridge || "-"}`);
      parts.push(`ABI 建议=${androidDeviceDiagnostics.nextAction || "请使用 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a 的设备/模拟器重新采集。"}`);
    }
    return parts.join("；");
  }
  if (doctor.kind === "jsc-target-evidence" || doctor.kind === "native-target-evidence") {
    const evidence = doctor.targetEvidence || {};
    return [
      `iOS 产物=${formatExists(evidence.iosArtifact)}`,
      `macOS 产物=${formatExists(evidence.macosArtifact)}`,
    ].join("；");
  }
  return doctor.kind || "无";
}

function formatAndroidV8Collectability(androidDeviceDiagnostics) {
  if (androidDeviceDiagnostics?.reason === "android_v8_target_requires_arm64_runtime_abi") {
    return "当前授权目标环境缺少 arm64-v8a runtime ABI";
  }
  return "";
}

function formatAndroidV8AdbRecommendation(recommendation, androidDeviceDiagnostics) {
  if (androidDeviceDiagnostics?.reason === "android_v8_target_requires_arm64_runtime_abi") {
    return "当前授权目标环境缺少 Android V8 所需的 arm64-v8a runtime ABI；请换 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a 的设备/模拟器后重新采集";
  }
  return recommendation || "-";
}

function isIntakeEvidenceComplete(intake) {
  return intake &&
    Array.isArray(intake.missingEvidenceFiles) &&
    intake.missingEvidenceFiles.length === 0 &&
    Array.isArray(intake.sourceCommitMismatches) &&
    intake.sourceCommitMismatches.length === 0;
}

function inspectSourceCommitMismatches(directory, files, expectedCommit) {
  return files
    .map(file => inspectEvidenceSourceCommit(directory, file, expectedCommit))
    .filter(item => item && item.actual !== item.expected)
    .map(item => ({
      file: item.file,
      actual: item.actual,
      expected: item.expected,
    }));
}

function inspectEvidenceSourceCommit(directory, file, expectedCommit) {
  const filePath = path.join(directory, file);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  try {
    const json = JSON.parse(stripBom(fs.readFileSync(filePath, "utf8")));
    return {
      file,
      actual: String(json.sourceAudit?.sourceCommit || ""),
      expected: expectedCommit,
    };
  } catch {
    return {
      file,
      actual: "invalid-json",
      expected: expectedCommit,
    };
  }
}

function stripBom(value) {
  return String(value || "").replace(/^\uFEFF/, "");
}

function formatSourceCommitMismatchLines(intake) {
  if (!intake || !Array.isArray(intake.sourceCommitMismatches) || intake.sourceCommitMismatches.length === 0) {
    return [];
  }
  return [
    `sourceAudit.sourceCommit 不匹配：${intake.sourceCommitMismatches
      .map(item => `${item.file} actual=${item.actual || "(empty)"} expected=${item.expected}`)
      .join("；")}`,
  ];
}

function formatExists(fileInfo) {
  if (!fileInfo || typeof fileInfo.exists !== "boolean") {
    return "未知";
  }
  return fileInfo.exists ? `存在 ${fileInfo.path || ""}`.trim() : `缺失 ${fileInfo.path || ""}`.trim();
}

function normalizeList(items) {
  return Array.isArray(items) ? items.map(item => String(item)).filter(Boolean) : [];
}

function formatList(items) {
  return Array.isArray(items) && items.length > 0 ? items.join(", ") : "无";
}
