#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const diagnosticsGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-blocker-diagnostics.cjs");
const diagnosticsPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-blocker-diagnostics.json");
const checklistPath = path.join(root, "docs", "project", "commercial-final-evidence-package-checklist.json");
const outputDir = path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "final-evidence-handoff.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-handoff.md");

main();

function main() {
  try {
    refreshDiagnostics();
    const diagnostics = readJson(diagnosticsPath);
    const checklist = readJson(checklistPath);
    const handoff = createHandoff(diagnostics, checklist);
    const json = `${JSON.stringify(handoff, null, 2)}\n`;
    const markdown = renderMarkdown(handoff);

    if (process.argv.includes("--check")) {
      assertFresh(outputJsonPath, json);
      assertFresh(outputMarkdownPath, markdown);
      console.log("Commercial final evidence handoff is up to date.");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputJsonPath, json, "utf8");
    fs.writeFileSync(outputMarkdownPath, markdown, "utf8");
    console.log(`Commercial final evidence handoff generated: ${relative(outputJsonPath)}`);
    console.log(`Commercial final evidence handoff generated: ${relative(outputMarkdownPath)}`);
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
    throw new Error("Commercial final blocker diagnostics generation failed.");
  }
}

function createHandoff(diagnostics, checklist) {
  const checklistById = new Map((checklist.requiredEvidenceGroups || []).map(group => [group.id, group]));
  const manualEvidenceBoundaries = (diagnostics.blockers || []).map(blocker => {
    const checklistGroup = checklistById.get(blocker.id) || {};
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
    };
  });

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
    sourceReports: {
      blockerDiagnostics: ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.json",
      evidenceChecklist: "docs/project/commercial-final-evidence-package-checklist.json",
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
        ? "所有最终商业级证据已闭合，可以进入最终验收通知。"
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
    manualEvidenceBoundaries,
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
    "## 人工/外部证据边界",
    "",
    "| 证据组 | 平台 | 必填输入 | 可选输入 | 缺失证据 | 采集/验证命令 | 严格闭合命令 | 验收标准 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...handoff.manualEvidenceBoundaries.map(boundary => [
      `| \`${boundary.id}\``,
      boundary.requiredPlatforms.join(", ") || "-",
      boundary.requiredInputs.map(item => `\`${item}\``).join("<br>") || "-",
      boundary.optionalInputs.map(item => `\`${item}\``).join("<br>") || "-",
      boundary.missingEvidence.join("<br>") || "-",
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
    "- 所有阻断项闭合前，不得通知最终验收。",
    "- 自动门禁只能证明本地规则和报告一致，不能替代真实 SDK、真机或目标机器运行证据。",
    "",
  ].join("\n");
}

function unique(items) {
  return [...new Set(items.filter(item => typeof item === "string" && item.trim() !== ""))];
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Commercial final evidence handoff is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Commercial final evidence handoff is stale: ${relative(filePath)}`);
  }
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
