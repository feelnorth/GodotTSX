#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const bootstrapGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "bootstrap-final-evidence-env.cjs");
const preflightGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "preflight-final-evidence-package.cjs");
const diagnosticsGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-blocker-diagnostics.cjs");
const diagnosticsPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-blocker-diagnostics.json");
const checklistPath = path.join(root, "docs", "project", "commercial-final-evidence-package-checklist.json");
const outputDir = path.join(root, ".generated-checks", "commercial-final-acceptance");
const bootstrapPath = path.join(outputDir, "final-evidence-bootstrap.json");
const preflightPath = path.join(outputDir, "final-evidence-preflight.json");
const nextActionsPath = path.join(outputDir, "final-evidence-next-actions.json");
const outputJsonPath = path.join(outputDir, "final-evidence-handoff.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-handoff.md");

main();

function main() {
  try {
    refreshDiagnostics();
    refreshBootstrapEnvironment();
    refreshPreflightReport();
    const diagnostics = readJson(diagnosticsPath);
    const checklist = readJson(checklistPath);
    const bootstrap = readJson(bootstrapPath);
    const preflight = readJson(preflightPath);
    const nextActions = readJson(nextActionsPath);
    const handoff = createHandoff(diagnostics, checklist, bootstrap, preflight, nextActions);
    const json = `${JSON.stringify(handoff, null, 2)}\n`;
    const markdown = withUtf8Bom(renderMarkdown(handoff));

    if (process.argv.includes("--check")) {
      assertFresh(outputJsonPath, json);
      assertFresh(outputMarkdownPath, markdown);
      console.log("最终商业证据交接包已是最新。");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputJsonPath, json, "utf8");
    fs.writeFileSync(outputMarkdownPath, markdown, "utf8");
    console.log(`已生成最终商业证据交接包：${relative(outputJsonPath)}`);
    console.log(`已生成最终商业证据交接包：${relative(outputMarkdownPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function refreshDiagnostics() {
  const result = childProcess.spawnSync(process.execPath, [diagnosticsGenerator], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("最终商业阻断诊断生成失败。");
  }
}

function refreshBootstrapEnvironment() {
  const result = childProcess.spawnSync(process.execPath, [bootstrapGenerator], {
    cwd: root,
    encoding: "utf8",
    env: createBootstrapRefreshEnv(),
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("最终商业证据启动环境生成失败。");
  }
}

function createBootstrapRefreshEnv() {
  const env = { ...process.env };
  if (!env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS &&
      !env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_AUTO_ROOTS) {
    env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_AUTO_ROOTS = root;
  }
  if (!env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES) {
    env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES = "1200";
  }
  if (!env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_DEPTH) {
    env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_DEPTH = "4";
  }
  return env;
}

function refreshPreflightReport() {
  const result = childProcess.spawnSync(process.execPath, [preflightGenerator], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== 1) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error("最终商业证据预检生成失败。");
  }
  if (!fs.existsSync(preflightPath)) {
    throw new Error(`缺少最终商业证据预检报告：${relative(preflightPath)}`);
  }
}

function createHandoff(diagnostics, checklist, bootstrap, preflight, nextActions) {
  const checklistById = new Map((checklist.requiredEvidenceGroups || []).map(group => [group.id, group]));
  const preflightById = new Map((preflight.groups || []).map(group => [group.id, group]));
  const manualEvidenceBoundaries = (diagnostics.blockers || []).map(blocker => {
    const checklistGroup = checklistById.get(blocker.id) || {};
    const preflightGroup = preflightById.get(blocker.id);
    return {
      id: blocker.id,
      title: checklistGroup.title || blocker.id,
      status: blocker.closed ? "closed" : "external-evidence-required",
      requiresExternalEvidence: blocker.closed !== true,
      requiredPlatforms: checklistGroup.requiredPlatforms || [],
      requiredInputs: checklistGroup.requiredInputs || [],
      optionalInputs: checklistGroup.optionalInputs || [],
      missingEvidence: blocker.missingEvidence || [],
      commands: unique([...(checklistGroup.requiredCommands || []), ...(blocker.nextCommands || [])]),
      strictClosureCommand: checklistGroup.strictClosureCommand || "",
      acceptanceCriterion: checklistGroup.acceptanceCriterion || "",
      reason: blocker.reason || "",
      preflight: createPreflightBoundary(preflightGroup),
      bootstrap: createBootstrapBoundary(blocker.id, bootstrap),
    };
  });

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
    sourceReports: {
      blockerDiagnostics: ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.json",
      evidenceChecklist: "docs/project/commercial-final-evidence-package-checklist.json",
      evidenceBootstrap: ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.json",
      evidencePreflight: ".generated-checks/commercial-final-acceptance/final-evidence-preflight.json",
      evidenceNextActions: ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
    },
    git: diagnostics.git,
    finalFullPlatformCommercialClosed: diagnostics.finalFullPlatformCommercialClosed === true,
    finalCommercialEvidenceReady: diagnostics.finalCommercialEvidenceReady === true,
    canNotifyFinalAcceptance: diagnostics.canNotifyFinalAcceptance === true,
    blockerIds: diagnostics.blockerIds || [],
    currentBaselineClosedPlatforms: diagnostics.currentBaselineClosedPlatforms || [],
    claimBoundary: {
      finalClaimAllowed: diagnostics.canNotifyFinalAcceptance === true,
      reason: diagnostics.canNotifyFinalAcceptance === true
        ? "当前范围最终商业级证据已闭合，可以进入最终验收通知；iOS/macOS 与 JavaScriptCore 作为后续扩展证据，不纳入本轮最终商业级验证范围。"
        : `仍存在阻断项：${(diagnostics.blockerIds || []).join(", ")}。所有阻断项闭合前不能通知最终验收。`,
    },
    automaticGates: [
      {
        id: "commercial-local-gate",
        command: "npm run test:commercial",
        scope: "本地商业门禁，覆盖当前自动化回归、报告生成和证据边界一致性。",
        coveredCommands: [
          "npm run test:scaffold",
          "npm run test:godot-ts-commercial-dev-workflow",
          "npm run test:commercial-final-evidence-handoff",
        ],
      },
      {
        id: "commercial-current-state",
        command: "npm run test:commercial-final-current-state",
        scope: "干净工作区下的当前状态门禁，确认最终报告、阻断诊断和证据交接包对应当前提交。",
      },
      {
        id: "commercial-final-preflight",
        command: "npm run preflight:commercial-final-evidence-package",
        scope: "最终证据目录和环境变量预检。",
      },
      {
        id: "commercial-final-evidence-package",
        command: "npm run validate:commercial-final-evidence-package",
        scope: "所有最终证据包严格闭合检查。",
      },
      {
        id: "commercial-final-closure",
        command: "npm run validate:commercial-final-closure",
        scope: "最终商业级闭合声明门禁，只有全部证据闭合后才允许通过。",
      },
    ],
    nextActionPlan: createNextActionPlanSummary(nextActions),
    manualEvidenceBoundaries,
  };
}

function createNextActionPlanSummary(nextActions) {
  return {
    canNotifyFinalAcceptance: nextActions.canNotifyFinalAcceptance === true,
    claimBoundary: nextActions.claimBoundary || "",
    files: {
      json: nextActions.generatedFiles?.json || ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
      markdown: nextActions.generatedFiles?.markdown || ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.md",
      powershell: nextActions.generatedFiles?.powershell || ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
    },
    groups: (nextActions.groups || []).map(group => ({
      id: group.id || "",
      title: group.title || group.id || "",
      status: group.status || "",
      missingEvidence: normalizeList(group.missingEvidence),
      requiredSignals: normalizeList(group.requiredSignals),
      targetDiagnostics: Array.isArray(group.targetDiagnostics) ? group.targetDiagnostics : [],
      steps: [
        ...(group.steps || []).map(step => ({
          kind: step.kind || "",
          name: step.name || "",
          value: step.value || "",
          directory: step.directory || "",
          command: step.command || "",
          description: step.description || "",
        })),
        ...(Array.isArray(group.targetDiagnostics) ? group.targetDiagnostics : []).map(item => ({
          kind: "diagnostic",
          name: item.path || "",
          value: item.reason || "",
          directory: "",
          command: "",
          description: `${item.path || ""}：${item.reason || ""}`,
        })),
      ],
    })),
  };
}

function createPreflightBoundary(group) {
  if (!group) {
    return {
      ok: false,
      status: "not-run",
      inputs: [],
      missingInputs: [],
    };
  }
  return {
    ok: group.ok === true,
    status: group.status || "",
    inputs: (group.inputs || []).map(createPreflightInputSummary),
    missingInputs: (group.missingInputs || []).map(createPreflightInputSummary),
  };
}

function createPreflightInputSummary(input) {
  return {
    name: input.name || "",
    value: input.value || "",
    suggestedValue: input.suggestedValue || "",
    suggestionSource: input.suggestionSource || "",
    suggestedValueExists: input.suggestedValueExists === true,
    inputIntake: createSuggestedIntakeSummary(input.inputIntake),
    suggestedIntake: createSuggestedIntakeSummary(input.suggestedIntake),
  };
}

function createSuggestedIntakeSummary(intake) {
  if (!intake) {
    return null;
  }
  return {
    expectedEvidenceFiles: normalizeList(intake.expectedEvidenceFiles),
    presentEvidenceFiles: normalizeList(intake.presentEvidenceFiles),
    missingEvidenceFiles: normalizeList(intake.missingEvidenceFiles),
    sourceCommitMustMatch: intake.sourceCommitMustMatch || "",
    sourceCommitEvidenceFiles: normalizeList(intake.sourceCommitEvidenceFiles),
    sourceCommitMismatches: Array.isArray(intake.sourceCommitMismatches)
      ? intake.sourceCommitMismatches.map(item => ({
        file: item.file || "",
        actual: item.actual || "",
        expected: item.expected || "",
      }))
      : [],
    strictClosureCommand: intake.strictClosureCommand || "",
    requiredSignals: normalizeList(intake.requiredSignals),
  };
}

function createBootstrapBoundary(id, bootstrap) {
  switch (id) {
    case "native-runtime-backend-dependencies":
      return {
        dependencyRoots: normalizeList(bootstrap.dependencyRoots),
        discoveryGuidance: createDiscoveryGuidanceSummary(bootstrap.discoveryGuidance),
        dependencyScan: createDependencyScanSummary(bootstrap.dependencyScan),
        missingExternalEvidence: normalizeList(bootstrap.missingExternalEvidence)
          .filter(item => /SDK|V8 Windows x64|V8 Android x86_64|JavaScriptCore/.test(item) && !/target evidence/.test(item)),
      };
    case "native-v8-target-evidence":
      return {
        targetEvidence: {
          ...(bootstrap.targetEvidence?.v8 || {}),
          puertsBackend: createPuertsBackendSummary(bootstrap),
        },
        missingExternalEvidence: normalizeList(bootstrap.missingExternalEvidence)
          .filter(item => /V8/.test(item)),
      };
    case "native-jsc-target-evidence":
      return {
        targetEvidence: bootstrap.targetEvidence?.javascriptcore || {},
        missingExternalEvidence: normalizeList(bootstrap.missingExternalEvidence)
          .filter(item => /JavaScriptCore|JSC/.test(item)),
      };
    case "native-target-platform-evidence":
      return {
        targetEvidence: bootstrap.targetEvidence?.nativeTarget || {},
        missingExternalEvidence: normalizeList(bootstrap.missingExternalEvidence)
          .filter(item => /iOS\/macOS native|quickjs-ng/.test(item)),
      };
    default:
      return {};
  }
}

function createDependencyScanSummary(scan) {
  const v8 = scan?.engines?.v8 || {};
  const javascriptcore = scan?.engines?.javascriptcore || {};
  return {
    finalCommercialDependencyClosed: scan?.finalCommercialDependencyClosed === true,
    v8: {
      dependencyStatus: v8.dependencyStatus || "",
      commercialDependencyReady: v8.commercialDependencyReady === true,
      requiredTargets: {
        windowsX64: createDependencyTargetSummary(v8.requiredTargets?.windowsX64),
        androidX64: createDependencyTargetSummary(v8.requiredTargets?.androidX64),
      },
    },
    javascriptcore: {
      dependencyStatus: javascriptcore.dependencyStatus || "",
      commercialDependencyReady: javascriptcore.commercialDependencyReady === true,
    },
  };
}

function createDiscoveryGuidanceSummary(guidance) {
  return {
    searchComplete: guidance?.searchComplete === true,
    env: guidance?.env || "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS",
    truncatedSearchRoots: normalizeList(guidance?.truncatedSearchRoots),
    recommendation: guidance?.recommendation || "",
  };
}

function createPuertsBackendSummary(bootstrap) {
  const backend = (bootstrap.dependencyScan?.engines?.v8?.backendPackages || [])
    .find(item => item.provider === "puerts-backend-v8");
  if (!backend) {
    return {
      ready: false,
      provider: "puerts-backend-v8",
      reason: "依赖扫描中未找到 Puerts backend-v8 依赖包。",
    };
  }
  const libraries = normalizeList(backend.libraries);
  const hasWindowsLib = libraries.some(item => /(^|\/)Lib\/Win64\/wee8\.lib$/i.test(normalizePath(item)));
  const hasAndroidLib = libraries.some(item => /(^|\/)Lib\/Android\/x64\/libwee8\.a$/i.test(normalizePath(item)));
  return {
    ready: Boolean(backend.root && backend.includeDir && hasWindowsLib && hasAndroidLib),
    provider: backend.provider || "puerts-backend-v8",
    version: backend.version || "",
    packageName: backend.packageName || "",
    sourceUrl: backend.sourceUrl || "",
    temporaryThirdPartyBackend: backend.temporaryThirdPartyBackend === true,
    backendRoot: backend.root || "",
    includeDir: backend.includeDir || "",
    windowsLibReady: hasWindowsLib,
    androidX64LibReady: hasAndroidLib,
    noManualIncludeLibRequired: Boolean(backend.root && backend.includeDir && hasWindowsLib && hasAndroidLib),
  };
}

function createDependencyTargetSummary(target) {
  return {
    dependencyStatus: target?.dependencyStatus || "",
    libraries: normalizeList(target?.libraries),
    rejectedLibraries: Array.isArray(target?.rejectedLibraries) ? target.rejectedLibraries.map(item => ({
      library: item.library || "",
      architecture: item.architecture || "",
      machine: item.machine || "",
      reason: item.reason || "",
    })) : [],
  };
}

function renderMarkdown(handoff) {
  return [
    "# 最终商业证据交接包",
    "",
    "> 本文档由 `tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs` 生成，用于区分自动门禁与必须由人工、设备或外部 SDK 提供的最终证据。",
    "",
    handoff.canNotifyFinalAcceptance ? "- 当前可以通知最终验收。" : "- 当前不能通知最终验收。",
    `- finalFullPlatformCommercialClosed=${handoff.finalFullPlatformCommercialClosed}`,
    `- finalCommercialEvidenceReady=${handoff.finalCommercialEvidenceReady}`,
    `- 阻断项：${handoff.blockerIds.join("、") || "无"}`,
    `- 当前可复核基线：${handoff.currentBaselineClosedPlatforms.join("、") || "无"}`,
    `- 声明边界：${handoff.claimBoundary.reason}`,
    "",
    "## 自动门禁",
    "",
    "| 门禁 | 命令 | 证明范围 | 覆盖子命令 |",
    "| --- | --- | --- | --- |",
    ...handoff.automaticGates.map(gate => {
      const coveredCommands = Array.isArray(gate.coveredCommands) && gate.coveredCommands.length > 0
        ? gate.coveredCommands.map(command => `\`${command}\``).join("<br>")
        : "-";
      return `| \`${gate.id}\` | \`${gate.command}\` | ${gate.scope} | ${coveredCommands} |`;
    }),
    "",
    "## 下一步执行计划",
    "",
    `- 结构化计划：\`${handoff.nextActionPlan.files.json}\``,
    `- 中文计划：\`${handoff.nextActionPlan.files.markdown}\``,
    `- PowerShell 脚本：\`${handoff.nextActionPlan.files.powershell}\``,
    `- 声明边界：${handoff.nextActionPlan.claimBoundary}`,
    "",
    "| 证据组 | 状态 | 下一步步骤 |",
    "| --- | --- | --- |",
    ...handoff.nextActionPlan.groups.map(group =>
      `| \`${group.id}\` | ${group.status || "-"} | ${renderNextActionPlanSteps(group)} |`
    ),
    "",
    "## 人工/外部证据边界",
    "",
    "| 证据组 | 平台 | 必填输入 | 可选输入 | 缺失证据 | 预检状态 | 投递目录状态 | doctor 摘要 | 采集/验证命令 | 严格闭合命令 | 验收标准 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...handoff.manualEvidenceBoundaries.map(boundary => [
      `| \`${boundary.id}\``,
      boundary.requiredPlatforms.join(", ") || "-",
      boundary.requiredInputs.map(item => `\`${item}\``).join("<br>") || "-",
      boundary.optionalInputs.map(item => `\`${item}\``).join("<br>") || "-",
      boundary.missingEvidence.join("<br>") || "-",
      boundary.preflight?.status || "-",
      renderPreflightIntakeSummary(boundary.preflight),
      renderBootstrapSummary(boundary),
      boundary.commands.map(command => `\`${command}\``).join("<br>") || "-",
      boundary.strictClosureCommand ? `\`${boundary.strictClosureCommand}\`` : "-",
      boundary.acceptanceCriterion || "-",
    ].join(" | ") + " |"),
    "",
    "## 使用顺序",
    "",
    "1. 先运行 `npm run test:commercial`，确认本地自动门禁没有退化。",
    "2. 准备上表所列 SDK、设备、构建产物和目标启动日志。",
    "3. 按各证据组的采集命令生成证据包，再运行对应严格闭合命令。",
    "4. 最后运行 `npm run validate:commercial-final-evidence-package` 和 `npm run validate:commercial-final-closure`。",
    "",
    "## 声明规则",
    "",
    handoff.canNotifyFinalAcceptance
      ? "- 当前范围最终商业级证据闭合后，可以通知最终验收；iOS/macOS 与 JavaScriptCore 作为后续扩展证据另行闭合。"
      : "- 当前范围阻断项闭合前，不得通知最终验收。",
    "- 自动门禁只能证明本地规则和报告一致，不能替代真实 SDK、真机或目标机器运行证据。",
    "",
  ].join("\n");
}

function renderNextActionPlanSteps(group) {
  const requiredSignalLines = Array.isArray(group.requiredSignals) && group.requiredSignals.length > 0
    ? [`${group.id} -> required-signals: ${group.requiredSignals.join(", ")}`]
    : [];
  if ((!Array.isArray(group.steps) || group.steps.length === 0) && requiredSignalLines.length === 0) {
    return "-";
  }
  const stepLines = (group.steps || [])
    .map(step => {
      const label = `${group.id} -> ${step.kind}`;
      if (step.command) {
        return `${label}: \`${step.command}\``;
      }
      if (step.name) {
        return `${label}: \`${step.name}\``;
      }
      if (step.directory) {
        return `${label}: \`${step.directory}\``;
      }
      return `${label}: ${step.description || "-"}`;
    });
  return [...requiredSignalLines, ...stepLines].join("<br>");
}

function renderPreflightSuggestion(preflight) {
  if (!preflight || !Array.isArray(preflight.missingInputs) || preflight.missingInputs.length === 0) {
    return "-";
  }
  return preflight.missingInputs.map(input => {
    const lines = [
      `缺少输入：\`${input.name}\``,
    ];
    if (input.suggestedValue) {
      lines.push(`建议值：\`${input.suggestedValue}\``);
      lines.push(`建议来源：${input.suggestionSource || "-"}`);
      lines.push(`建议路径可用：${input.suggestedValueExists ? "是" : "否"}`);
    }
    if (input.suggestedIntake) {
      lines.push(`投递目录状态：期望 ${formatList(input.suggestedIntake.expectedEvidenceFiles)}；已有 ${formatList(input.suggestedIntake.presentEvidenceFiles)}；缺少 ${formatList(input.suggestedIntake.missingEvidenceFiles)}`);
      if (input.suggestedIntake.strictClosureCommand) {
        lines.push(`严格闭合命令：\`${input.suggestedIntake.strictClosureCommand}\``);
      }
    }
    return lines.join("<br>");
  }).join("<br><br>");
}

function renderPreflightIntakeSummary(preflight) {
  if (!preflight) {
    return "-";
  }
  const inputs = Array.isArray(preflight.missingInputs) && preflight.missingInputs.length > 0
    ? preflight.missingInputs
    : (Array.isArray(preflight.inputs) ? preflight.inputs : []);
  if (inputs.length === 0) {
    return "-";
  }
  return inputs.map(input => {
    const lines = [
      preflight.status === "missing-inputs"
        ? `缺少输入：\`${input.name}\``
        : `输入：\`${input.name}\``,
    ];
    if (input.suggestedValue) {
      lines.push(`建议值：\`${input.suggestedValue}\``);
      lines.push(`建议来源：${input.suggestionSource || "-"}`);
      lines.push(`建议路径可用：${input.suggestedValueExists ? "是" : "否"}`);
    }
    const intake = input.suggestedIntake || input.inputIntake;
    if (intake) {
      lines.push(...renderIntakeSummaryLines(intake));
    }
    return lines.join("<br>");
  }).join("<br><br>");
}

function renderIntakeSummaryLines(intake) {
  const lines = [
    `投递目录状态：期望 ${formatList(intake.expectedEvidenceFiles)}；已有 ${formatList(intake.presentEvidenceFiles)}；缺少 ${formatList(intake.missingEvidenceFiles)}`,
  ];
  if (intake.sourceCommitMustMatch) {
    lines.push(`sourceCommitMustMatch：\`${intake.sourceCommitMustMatch}\``);
    lines.push(`sourceCommitEvidenceFiles：${formatList(intake.sourceCommitEvidenceFiles)}`);
  }
  if (Array.isArray(intake.sourceCommitMismatches) && intake.sourceCommitMismatches.length > 0) {
    lines.push(`sourceAudit.sourceCommit 不匹配：${intake.sourceCommitMismatches
      .map(item => `${item.file} actual=${item.actual || "(empty)"} expected=${item.expected}`)
      .join("；")}`);
  }
  if (intake.strictClosureCommand) {
    lines.push(`严格闭合命令：\`${intake.strictClosureCommand}\``);
  }
  return lines;
}

function renderBootstrapSummary(boundary) {
  const bootstrap = boundary.bootstrap || {};
  if (boundary.id === "native-runtime-backend-dependencies" && bootstrap.dependencyScan) {
    const v8 = bootstrap.dependencyScan.v8;
    const jsc = bootstrap.dependencyScan.javascriptcore;
    return [
      `依赖根：${formatList((bootstrap.dependencyRoots || []).map(item => `\`${item}\``))}`,
      `SDK 搜索完整：${bootstrap.discoveryGuidance?.searchComplete ? "是" : "否"}`,
      `SDK 搜索建议：${bootstrap.discoveryGuidance?.recommendation || "-"}`,
      `V8 Windows x64：${v8.requiredTargets.windowsX64.dependencyStatus}`,
      `V8 Android x86_64：${v8.requiredTargets.androidX64.dependencyStatus}`,
      `JavaScriptCore：${jsc.dependencyStatus}`,
      ...formatRejectedLibraries(v8.requiredTargets.windowsX64.rejectedLibraries),
    ].join("<br>");
  }
  if (boundary.id === "native-v8-target-evidence" && bootstrap.targetEvidence) {
    const evidence = bootstrap.targetEvidence;
    return [
      formatPuertsBackendSummary(evidence.puertsBackend),
      ...formatAndroidV8Staging(evidence.androidV8Staging),
      `Windows runtime：${formatExists(evidence.windowsRuntimeArtifact)}`,
      `Android runtime：${formatExists(evidence.androidRuntimeArtifact)}`,
      `Android APK：${formatExists(evidence.androidApk)}`,
      `授权 Android 设备：${formatList(evidence.authorizedAndroidDevices)}`,
      `ADB 状态：${evidence.adbDeviceState?.status || "-"}`,
      `ADB 建议：${formatAndroidV8AdbRecommendation(evidence.adbDeviceState?.recommendation, evidence.androidDeviceDiagnostics)}`,
      `Android 设备诊断：${formatAndroidDeviceDiagnostics(evidence.androidDeviceDiagnostics)}`,
    ].join("<br>");
  }
  if (boundary.id === "native-jsc-target-evidence" && bootstrap.targetEvidence) {
    const evidence = bootstrap.targetEvidence;
    return [
      `iOS JSC 产物：${formatExists(evidence.iosArtifact)}`,
      `macOS JSC 产物：${formatExists(evidence.macosArtifact)}`,
      ...formatTargetDiagnostics(evidence.targetDiagnostics),
    ].join("<br>");
  }
  if (boundary.id === "native-target-platform-evidence" && bootstrap.targetEvidence) {
    const evidence = bootstrap.targetEvidence;
    return [
      `iOS quickjs-ng 产物：${formatExists(evidence.iosArtifact)}`,
      `macOS quickjs-ng 产物：${formatExists(evidence.macosArtifact)}`,
      ...formatTargetDiagnostics(evidence.targetDiagnostics),
    ].join("<br>");
  }
  return "-";
}

function formatAndroidV8Staging(staging) {
  if (!staging) {
    return [
      "Android V8 装配项目就绪=false",
      "APK 运行时入口：不可用",
      "Android V8 装配剩余证据=target-launch-log, ts-dispatch-smoke",
    ];
  }
  const entry = staging.apkRuntimeEntry || {};
  return [
    `Android V8 装配项目就绪=${staging.stagingProjectReady === true}`,
    `APK 运行时入口：${entry.path || "lib/x86_64/libjsbradge_runtime.so"}，exists=${entry.exists === true}，sha256=${entry.sha256 || "-"}，matchesRuntimeArtifact=${entry.matchesRuntimeArtifact === true}`,
    `Android V8 装配剩余证据=${formatList(staging.remainingEvidence)}`,
  ];
}

function formatPuertsBackendSummary(backend) {
  if (!backend) {
    return "Puerts backend-v8：就绪=false";
  }
  return [
    `Puerts backend-v8：就绪=${backend.ready === true}`,
    `provider=${backend.provider || "-"}`,
    `version=${backend.version || "-"}`,
    `backendRoot=${backend.backendRoot || "-"}`,
    `noManualIncludeLibRequired=${backend.noManualIncludeLibRequired === true}`,
  ].join("; ");
}

function formatRejectedLibraries(rejectedLibraries) {
  if (!Array.isArray(rejectedLibraries) || rejectedLibraries.length === 0) {
    return [];
  }
  return rejectedLibraries.map(item =>
    `已拒绝库：${item.architecture || "unknown"} ${item.reason || "unknown"} ${item.library || ""}`.trim()
  );
}

function formatExists(fileInfo) {
  if (!fileInfo || typeof fileInfo.exists !== "boolean") {
    return "未知";
  }
  return fileInfo.exists ? `存在 ${fileInfo.path || ""}`.trim() : `缺失 ${fileInfo.path || ""}`.trim();
}

function formatAndroidV8AdbRecommendation(recommendation, androidDeviceDiagnostics) {
  if (androidDeviceDiagnostics?.reason === "android_v8_target_requires_x86_64_runtime_abi") {
    return "当前授权目标环境缺少 Android V8 所需的 x86_64 runtime ABI；请换 primaryAbi=x86_64 的设备/模拟器后重新采集；native bridge 不能替代 x86_64 runtime 证据";
  }
  return recommendation || "-";
}

function formatAndroidDeviceDiagnostics(diagnostics) {
  if (!diagnostics || diagnostics.exists !== true) {
    return "无";
  }
  const deviceAbi = diagnostics.deviceAbi || {};
  const parts = [
    diagnostics.path || "",
    diagnostics.diagnosticKind ? `kind=${diagnostics.diagnosticKind}` : "",
    diagnostics.reason ? `reason=${diagnostics.reason}` : "",
    diagnostics.reason === "android_v8_target_requires_x86_64_runtime_abi"
      ? "Android V8 采集状态=当前授权目标环境缺少 x86_64 runtime ABI"
      : "",
    diagnostics.requiredPrimaryAbi ? `requiredPrimaryAbi=${diagnostics.requiredPrimaryAbi}` : "",
    deviceAbi.primaryAbi ? `primaryAbi=${deviceAbi.primaryAbi}` : "",
    deviceAbi.abiList ? `abiList=${deviceAbi.abiList}` : "",
    deviceAbi.nativeBridge !== undefined ? `nativeBridge=${deviceAbi.nativeBridge}` : "",
    diagnostics.adbDeviceState?.status ? `ADB=${diagnostics.adbDeviceState.status}` : "",
  ].filter(Boolean);
  return parts.join("；");
}

function formatTargetDiagnostics(diagnostics) {
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) {
    return ["目标诊断：无"];
  }
  return diagnostics.map(item => {
    const parts = [
      item.path || "",
      item.platform ? `platform=${item.platform}` : "",
      item.reason ? `reason=${item.reason}` : "",
      item.nextCommand ? `next=${item.nextCommand}` : "",
    ].filter(Boolean);
    return `目标诊断：${parts.join("；")}`;
  });
}

function normalizePath(value) {
  return String(value || "").replace(/\\/g, "/");
}

function unique(items) {
  return [...new Set(items.filter(item => typeof item === "string" && item.trim() !== ""))];
}

function normalizeList(items) {
  return Array.isArray(items) ? items.map(item => String(item)).filter(Boolean) : [];
}

function formatList(items) {
  return Array.isArray(items) && items.length > 0 ? items.join(", ") : "无";
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少最终商业证据交接包：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`最终商业证据交接包不是最新：${relative(filePath)}`);
  }
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
