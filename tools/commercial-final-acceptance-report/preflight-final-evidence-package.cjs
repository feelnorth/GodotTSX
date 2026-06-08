#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");

const root = path.resolve(__dirname, "..", "..");
const outputDir = process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_PREFLIGHT_REPORT_DIR)
  : path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "final-evidence-preflight.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-preflight.md");
const bootstrapJsonPath = path.join(outputDir, "final-evidence-bootstrap.json");
const bootstrapSuggestedEnvironment = readBootstrapSuggestedEnvironment();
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
    inputs: [
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
    ],
    optionalInputs: [
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR",
    ],
    commands: [
      "npm run generate:native-runtime-backend-dependencies",
      "npm run validate:native-runtime-backend-dependencies-closed",
    ],
    acceptanceCriterion: "V8/JSC 依赖可被扫描器发现；V8 必须包含 v8.h、libplatform.h、Windows x64 可链接库和 Android arm64-v8a 可链接库；JSC 包含 JavaScriptCore framework/header 证据。",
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
    acceptanceCriterion: "Windows/Android 均有 V8 构建产物、artifact SHA256、runtimeBackend=v8 启动日志和 TS dispatch smoke；Windows 证据必须为 targetArchitecture=x64，Android 证据必须为 targetArchitecture=arm64-v8a。",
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
    acceptanceCriterion: "iOS/macOS 均有 JavaScriptCore 目标启动记录、artifact SHA256、runtimeBackend=javascriptcore 启动日志和 TS dispatch smoke；iOS 证据必须为 targetArchitecture=arm64，macOS 证据必须为 targetArchitecture=universal。",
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
    acceptanceCriterion: "iOS/macOS 均有真实目标设备或目标机启动记录、artifact SHA256、runtimeBackend=quickjs-ng 启动日志和 TS dispatch smoke；iOS 证据必须为 targetArchitecture=arm64，macOS 证据必须为 targetArchitecture=universal。",
  },
];

const result = {
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
  ok: true,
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
  process.exit(0);
}

console.error("最终商业证据预检未通过。");
for (const group of result.groups) {
  console.error(`- ${group.id}=${group.status}`);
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
    }
  }
  console.error(`  - 验收标准：${group.acceptanceCriterion}`);
  console.error(`  - 采集/验证命令：${group.commands.join(" ; ")}`);
}
console.error("- 最终证据包验证：npm run validate:commercial-final-evidence-package");
process.exit(1);

function inspectRequirement(requirement) {
  const inputStates = requirement.inputs.map(name => inspectInput(name, true));
  const optionalInputStates = (requirement.optionalInputs || []).map(name => inspectInput(name, false));
  const missingInputs = inputStates.filter(input => !input.ok);
  return {
    id: requirement.id,
    ok: missingInputs.length === 0,
    status: missingInputs.length === 0 ? "inputs-configured" : "missing-inputs",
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
  const suggestedIntake = inspectSuggestedIntake(suggestedPaths);
  return {
    name,
    value,
    required,
    ok: parts.length > 0 && existingParts.length === parts.length,
    paths: parts,
    existingPaths: existingParts,
    suggestedValue,
    suggestionSource: suggestedValue ? "doctor:commercial-final-evidence" : "",
    suggestedValueExists: suggestedPaths.length > 0 && suggestedExistingPaths.length === suggestedPaths.length,
    suggestedPaths,
    suggestedExistingPaths,
    suggestedIntake,
  };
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

function readBootstrapSuggestedEnvironment() {
  if (!fs.existsSync(bootstrapJsonPath)) {
    return {};
  }
  try {
    const report = JSON.parse(fs.readFileSync(bootstrapJsonPath, "utf8"));
    return report && typeof report.suggestedEnvironment === "object" && report.suggestedEnvironment
      ? report.suggestedEnvironment
      : {};
  } catch {
    return {};
  }
}

function splitInputPaths(value) {
  return value.split(path.delimiter).map(item => item.trim()).filter(Boolean);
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
    "| 证据组 | 状态 | 缺失必填输入 | 建议值 | 可选输入 | 验收标准 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...report.groups.map(group => {
      const missing = group.missingInputs.map(input => input.name).join("<br>") || "无";
      const suggestions = group.missingInputs
        .map(input => input.suggestedValue
          ? renderSuggestionMarkdown(input)
          : "")
        .filter(Boolean)
        .join("<br><br>") || "无";
      const optional = (group.optionalInputs || []).map(input => input.name).join("<br>") || "无";
      return `| \`${group.id}\` | ${group.status} | ${missing} | ${suggestions} | ${optional} | ${group.acceptanceCriterion} |`;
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
  ].join("\n");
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
  return lines.join("<br>");
}

function formatList(items) {
  return Array.isArray(items) && items.length > 0 ? items.join(", ") : "无";
}
