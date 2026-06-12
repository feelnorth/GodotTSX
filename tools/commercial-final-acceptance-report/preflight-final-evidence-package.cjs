#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const { renderTsDispatchSmokeRequirement } = require("./ts-dispatch-smoke-contract.cjs");
const { renderPapiDispatchSmokeRequirement } = require("./papi-dispatch-smoke-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR)
  : path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "final-evidence-preflight.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-preflight.md");
const bootstrapJsonPath = path.join(outputDir, "final-evidence-bootstrap.json");
const bootstrapReport = readBootstrapReport();
const bootstrapSuggestedEnvironment = bootstrapReport && typeof bootstrapReport.suggestedEnvironment === "object" && bootstrapReport.suggestedEnvironment
  ? bootstrapReport.suggestedEnvironment
  : {};
const tsDispatchSmokeRequirement = renderTsDispatchSmokeRequirement();
const papiDispatchSmokeRequirement = renderPapiDispatchSmokeRequirement();
const currentBaselineManualRecheck = {
  id: "current-baseline-manual-recheck",
  script: path.join(root, "tools", "commercial-final-acceptance-report", "assert-current-baseline-manual-recheck.cjs"),
  commands: [
    "npm run test:commercial-final-acceptance-report",
    "npm run test:commercial-final-current-state",
  ],
  acceptanceCriterion: "微信、抖音、Windows、Android 人工复核清单已生成且当前基线可复核。",
};
const nativeRuntimeBackendImplementation = {
  id: "native-runtime-backend-implementation",
  script: path.join(root, "tools", "native-runtime-backend-implementation", "assert-implementation-closed.cjs"),
  commands: [
    "npm run test:native-runtime-backend-implementation",
    "npm run validate:native-runtime-backend-implementation-closed",
  ],
  acceptanceCriterion: "QuickJS-ng、V8、JavaScriptCore 均具备真实 NativeJsRuntimeBackend 适配类、selector 接入、构建链路、运行门禁和 no-fallback 选择证据。",
};

const requirements = [
  {
    id: "native-runtime-backend-dependencies",
    inputs: [],
    optionalInputs: [
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR",
    ],
    commands: [
      "npm run generate:native-runtime-backend-dependencies",
      "npm run validate:native-runtime-backend-dependencies-closed",
    ],
    acceptanceCriterion: "V8/JSC 依赖可被扫描器发现；V8 可由 Puerts backend-v8 固定包或显式 SDK 提供 v8.h、v8-inspector.h、libplatform.h、Windows x64 可链接库和 Android arm64-v8a 可链接库；JSC 可由 Apple 系统 JavaScriptCore framework 链接规则或显式 framework/header 证据提供。",
  },
  {
    id: "native-v8-target-evidence",
    inputs: [
      "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
    ],
    commands: [
      "npm run collect:native-v8-target-evidence",
      "npm run collect:native-v8-windows-target-evidence",
      "npm run collect:native-v8-android-device-evidence",
      "npm run validate:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence-closed",
    ],
    acceptanceCriterion: `Windows/Android 均有 V8 构建产物、artifact SHA256、runtimeBackend=v8 启动日志和 TS dispatch smoke；${tsDispatchSmokeRequirement}；Windows 证据必须为 targetArchitecture=x64，Android 证据必须为 targetArchitecture=arm64-v8a。`,
  },
  {
    id: "native-jsc-target-evidence",
    inputs: [
      "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
    ],
    commands: [
      "npm run collect:native-jsc-target-evidence",
      "npm run collect:native-jsc-ios-target-evidence",
      "npm run collect:native-jsc-macos-target-evidence",
      "npm run validate:native-jsc-target-evidence",
      "npm run validate:native-jsc-target-evidence-closed",
    ],
    acceptanceCriterion: `iOS/macOS 均有 JavaScriptCore 目标启动记录、artifact SHA256、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；${tsDispatchSmokeRequirement}；${papiDispatchSmokeRequirement}；iOS 证据必须为 targetArchitecture=arm64，macOS 证据必须为 targetArchitecture=universal。`,
  },
  {
    id: "native-target-platform-evidence",
    inputs: [
      "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    ],
    commands: [
      "npm run collect:native-target-platform-evidence",
      "npm run collect:native-target-ios-evidence",
      "npm run collect:native-target-macos-evidence",
      "npm run validate:native-target-platform-evidence",
      "npm run validate:native-target-platform-evidence-closed",
    ],
    acceptanceCriterion: `iOS/macOS 均有真实目标设备或目标机启动记录、artifact SHA256、runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；${tsDispatchSmokeRequirement}；${papiDispatchSmokeRequirement}；iOS 证据必须为 targetArchitecture=arm64，macOS 证据必须为 targetArchitecture=universal。`,
  },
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
  if (!suggestedIntake || !Array.isArray(suggestedIntake.missingEvidenceFiles) || suggestedIntake.missingEvidenceFiles.length !== 0) {
    return false;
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
  return {
    kind,
    targetEvidence,
    missingExternalEvidence: filterMissingExternalEvidence(missingPattern),
  };
}

function filterMissingExternalEvidence(pattern) {
  return normalizeList(bootstrapReport.missingExternalEvidence).filter(item => pattern.test(item));
}

function inspectSuggestedIntake(suggestedPaths) {
  for (const suggestedPath of suggestedPaths) {
    const directory = resolveMaybeRelative(suggestedPath);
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
  fs.writeFileSync(outputMarkdownPath, renderMarkdown(report), "utf8");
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
  if (doctor.kind === "v8-target-evidence") {
    const evidence = doctor.targetEvidence || {};
    return [
      `Windows runtime=${formatExists(evidence.windowsRuntimeArtifact)}`,
      `Android runtime=${formatExists(evidence.androidRuntimeArtifact)}`,
      `Android APK=${formatExists(evidence.androidApk)}`,
      `授权 Android 设备=${formatList(evidence.authorizedAndroidDevices)}`,
      `ADB 状态=${evidence.adbDeviceState?.status || "-"}`,
      `ADB 建议=${evidence.adbDeviceState?.recommendation || "-"}`,
    ].join("；");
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
