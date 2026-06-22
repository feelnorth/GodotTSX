#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const generatedBy = "tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs";
const defaultOutputDir = path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-transfer");
const outputDir = path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_APPLE_TRANSFER_DIR || defaultOutputDir);
const manifestPath = path.join(outputDir, "apple-target-evidence-transfer-manifest.json");
const readmePath = path.join(outputDir, "README.md");

const runnerGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-apple-target-evidence-runner.cjs");
const handoffGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-evidence-handoff.cjs");
const finalReportPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

main();

function main() {
  try {
    const checkMode = process.argv.includes("--check");
    refreshSourceArtifacts({ checkMode });
    const currentHead = gitHead();
    const finalReport = readJson(finalReportPath);
    assertReportMatchesHead(finalReport, currentHead);

    const generatedAt = checkMode ? readExistingGeneratedAt(manifestPath) : new Date().toISOString();
    const manifest = createManifest(finalReport, currentHead, generatedAt);
    const outputs = createOutputs(manifest);

    if (checkMode) {
      assertTransferFresh(outputs);
      console.log("最终商业 Apple 目标证据交接包已是最新。");
      return;
    }

    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.mkdirSync(outputDir, { recursive: true });
    writeTransfer(outputs);
    console.log(`已生成最终商业 Apple 目标证据交接包：${relative(manifestPath)}`);
    console.log(`已生成最终商业 Apple 目标证据交接包：${relative(readmePath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function refreshSourceArtifacts(options = {}) {
  const args = options.checkMode ? ["--check"] : [];
  runNodeScript(runnerGenerator, args);
  runNodeScript(handoffGenerator, args);
}

function createManifest(finalReport, currentHead, generatedAt) {
  const conclusion = finalReport.conclusion || {};
  return {
    schemaVersion: 1,
    generatedBy,
    sourceAudit: {
      sourceCommit: currentHead,
      reportCommit: finalReport.git && finalReport.git.commit,
      generatedAt,
    },
    transferPurpose: "把当前提交绑定的 Apple 目标证据 runner、环境模板、执行手册、最终报告和证据交接包搬到真实 Apple 目标环境执行。",
    claimBoundary: {
      canNotifyFinalAcceptance: false,
      reason: "Apple 目标证据交接包不能单独通知 Apple 目标验收；当前范围闭合状态以最终商业验收报告为准。",
    },
    finalFullPlatformCommercialClosed: conclusion.finalFullPlatformCommercialClosed === true,
    finalBlockers: normalizeList(conclusion.finalBlockers),
    finalEvidenceBlockers: normalizeList(conclusion.finalEvidenceBlockers),
    requiredAppleEvidenceGroups: [
      "native-jsc-target-evidence",
      "native-target-platform-evidence",
    ],
    closedBaselinePlatforms: normalizeList(conclusion.closedBaselinePlatforms),
    targetExecutionCommands: [
      "npm run test:godot-ios-jsc-export",
      "npm run test:godot-macos-jsc-export",
      "npm run collect:native-jsc-ios-target-evidence",
      "npm run collect:native-jsc-macos-target-evidence",
      "npm run collect:native-jsc-target-evidence",
      "npm run validate:native-jsc-target-evidence-closed",
      "npm run test:godot-ios-embedded-export",
      "npm run test:godot-macos-embedded-export",
      "npm run collect:native-target-ios-evidence",
      "npm run collect:native-target-macos-evidence",
      "npm run collect:native-target-platform-evidence",
      "npm run validate:native-target-platform-evidence-closed",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
    ],
    runOrder: [
      {
        step: 1,
        command: "bash apple-target-evidence-runner.sh --preflight-only",
        purpose: "在 Apple 目标环境预检 git、npm、xcodebuild、plutil、runner 环境变量和干净工作区。",
      },
      {
        step: 2,
        command: "bash apple-target-evidence-runner.sh",
        purpose: "导出 iOS/macOS 的 JSC 与默认 QuickJS-ng 产物，并采集真实目标启动证据。",
      },
      {
        step: 3,
        command: "npm run validate:commercial-final-evidence-package",
        purpose: "验证所有最终证据包均闭合。",
      },
      {
        step: 4,
        command: "npm run validate:commercial-final-closure",
        purpose: "验证 finalFullPlatformCommercialClosed=true 且 finalBlockers=[] 后才能进入最终验收通知。",
      },
    ],
    returnInstructions: {
      purpose: "apple-target-evidence-return-and-windows-revalidation",
      requiredReturnedDirectories: [
        ".generated-checks/native-jsc-target-evidence/input",
        ".generated-checks/native-target-platform-evidence/input",
      ],
      requiredReturnedFiles: [
        ".generated-checks/native-jsc-target-evidence/input/ios.json",
        ".generated-checks/native-jsc-target-evidence/input/macos.json",
        ".generated-checks/native-jsc-target-evidence/input/logs/ios-jsc-startup.log",
        ".generated-checks/native-jsc-target-evidence/input/logs/macos-jsc-startup.log",
        ".generated-checks/native-target-platform-evidence/input/ios.json",
        ".generated-checks/native-target-platform-evidence/input/macos.json",
        ".generated-checks/native-target-platform-evidence/input/logs/ios-startup.log",
        ".generated-checks/native-target-platform-evidence/input/logs/macos-startup.log",
      ],
      optionalDiagnosticFiles: [
        ".generated-checks/native-jsc-target-evidence/input/_diagnostics/ios-jsc-target-diagnostics.json",
        ".generated-checks/native-jsc-target-evidence/input/_diagnostics/macos-jsc-target-diagnostics.json",
        ".generated-checks/native-target-platform-evidence/input/_diagnostics/ios-target-diagnostics.json",
        ".generated-checks/native-target-platform-evidence/input/_diagnostics/macos-target-diagnostics.json",
      ],
      requiredWindowsRevalidationCommands: [
        "npm run validate:native-jsc-target-evidence",
        "npm run validate:native-target-platform-evidence",
        "npm run validate:commercial-final-evidence-package",
        "npm run validate:commercial-final-closure",
        "npm run test:commercial-final-current-state",
      ],
      sourceCommitMustMatch: currentHead,
      finalClaimAllowedOnlyAfterClosureGate: true,
    },
    files: [],
  };
}

function createOutputs(manifest) {
  const sourceFiles = [
    {
      path: "apple-target-evidence-runner.json",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-runner.json"),
    },
    {
      path: "apple-target-evidence-runner.md",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-runner.md"),
    },
    {
      path: "apple-target-evidence-runner.sh",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-runner.sh"),
      mode: "755",
    },
    {
      path: "apple-target-evidence-runner.env.example",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-runner.env.example"),
    },
    {
      path: "commercial-final-evidence-runbook.md",
      source: path.join(root, "docs", "project", "commercial-final-evidence-runbook.md"),
    },
    {
      path: "final-commercial-goal.md",
      source: path.join(root, "docs", "project", "final-commercial-goal.md"),
    },
    {
      path: "commercial-final-acceptance-report.json",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json"),
    },
    {
      path: "commercial-final-acceptance-report.md",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.md"),
    },
    {
      path: "final-evidence-handoff.json",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "final-evidence-handoff.json"),
    },
    {
      path: "final-evidence-handoff.md",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "final-evidence-handoff.md"),
    },
  ];

  for (const file of sourceFiles) {
    assertSourceFile(file.source);
  }

  const fileEntries = sourceFiles.map(file => ({
    path: file.path,
    source: relative(file.source),
    sha256: sha256(file.source),
    sizeBytes: fs.statSync(file.source).size,
    mode: file.mode || "644",
  }));
  const completedManifest = {
    ...manifest,
    files: fileEntries.map(({ source, ...entry }) => entry),
  };
  const readme = renderReadme(completedManifest);
  return {
    manifest: completedManifest,
    readme,
    files: sourceFiles,
    manifestJson: `${JSON.stringify(completedManifest, null, 2)}\n`,
    readmeMarkdown: withUtf8Bom(readme),
  };
}

function writeTransfer(outputs) {
  for (const file of outputs.files) {
    const target = path.join(outputDir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file.source, target);
    if (file.mode === "755") {
      fs.chmodSync(target, 0o755);
    }
  }
  fs.writeFileSync(manifestPath, outputs.manifestJson, "utf8");
  fs.writeFileSync(readmePath, outputs.readmeMarkdown, "utf8");
}

function assertTransferFresh(outputs) {
  assertFileContent(manifestPath, outputs.manifestJson, "Apple 目标证据交接包 manifest 不是最新。");
  assertFileContent(readmePath, outputs.readmeMarkdown, "Apple 目标证据交接包 README 不是最新。");
  for (const file of outputs.files) {
    const target = path.join(outputDir, file.path);
    if (!fs.existsSync(target)) {
      throw new Error(`Apple 目标证据交接包缺少文件：${file.path}`);
    }
    if (sha256(target) !== sha256(file.source)) {
      throw new Error(`Apple 目标证据交接包文件不是最新：${file.path}`);
    }
  }
}

function renderReadme(manifest) {
  return [
    "# Apple 目标证据交接包",
    "",
    "> 本目录由 `tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs` 生成，用于把当前提交绑定的 Apple 目标证据采集材料交给真实 iOS/macOS 环境执行。",
    "",
    "## 声明边界",
    "",
    `- sourceCommit：\`${manifest.sourceAudit.sourceCommit}\``,
    `- reportCommit：\`${manifest.sourceAudit.reportCommit}\``,
    `- 当前范围闭合状态：\`finalFullPlatformCommercialClosed=${manifest.finalFullPlatformCommercialClosed}\``,
    `- Apple 目标证据交接包不能单独通知 Apple 目标验收：${manifest.claimBoundary.reason}`,
    `- 最终阻断项：${manifest.finalBlockers.join("、") || "无"}`,
    `- 最终证据阻断项：${manifest.finalEvidenceBlockers.join("、") || "无"}`,
    `- 当前已闭合基线平台：${manifest.closedBaselinePlatforms.join("、") || "无"}`,
    "",
    "## 仍需闭合的 Apple 证据组",
    "",
    ...manifest.requiredAppleEvidenceGroups.map(id => `- \`${id}\``),
    "",
    "## 执行顺序",
    "",
    ...manifest.runOrder.map(item => `${item.step}. \`${item.command}\`：${item.purpose}`),
    "",
    "## 目标环境内部命令",
    "",
    ...manifest.targetExecutionCommands.map(command => `- \`${command}\``),
    "",
    "## 证据回传与 Windows 复验",
    "",
    `- 回传证据必须绑定 sourceCommit：\`${manifest.returnInstructions.sourceCommitMustMatch}\``,
    "- Apple 目标环境执行完成后，必须把下列目录原样带回 Windows 工作区对应路径：",
    ...manifest.returnInstructions.requiredReturnedDirectories.map(directory => `  - \`${directory}\``),
    "- 必须带回的闭合证据文件：",
    ...manifest.returnInstructions.requiredReturnedFiles.map(file => `  - \`${file}\``),
    "- 可选诊断文件用于解释失败原因，不能替代闭合证据：",
    ...manifest.returnInstructions.optionalDiagnosticFiles.map(file => `  - \`${file}\``),
    "- 回填后必须在 Windows 工作区按顺序执行：",
    ...manifest.returnInstructions.requiredWindowsRevalidationCommands.map(command => `  - \`${command}\``),
    "- 只有最终闭合门禁通过且最终报告显示 `finalFullPlatformCommercialClosed=true`、`finalBlockers=[]` 后，才允许通知最终验收。",
    "",
    "## 文件清单",
    "",
    "| 文件 | SHA256 | 字节数 | 权限 |",
    "| --- | --- | --- | --- |",
    ...manifest.files.map(file => `| \`${file.path}\` | \`${file.sha256}\` | ${file.sizeBytes} | ${file.mode} |`),
    "",
    "## 使用规则",
    "",
    "- 必须在真实 Apple 目标环境执行 `bash apple-target-evidence-runner.sh --preflight-only` 和 `bash apple-target-evidence-runner.sh`。",
    "- `apple-target-evidence-runner.env.example` 只提供环境变量模板，不能替代真实设备、真实目标机、真实启动日志或真实构建产物。",
    "- `native-jsc-target-evidence` 必须证明 `runtimeBackend=javascriptcore`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。",
    "- `native-target-platform-evidence` 必须证明 `runtimeBackend=quickjs-ng`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。",
    "- 只有 `npm run validate:commercial-final-closure` 在 Apple 证据回填后通过，才能通知最终验收。",
    "",
  ].join("\n");
}

function assertReportMatchesHead(finalReport, currentHead) {
  const reportCommit = finalReport.git && finalReport.git.commit;
  if (reportCommit !== currentHead) {
    throw new Error(`最终商业报告未绑定当前 HEAD：report=${reportCommit || "空"}，HEAD=${currentHead}。请先运行 npm run test:commercial-final-current-state。`);
  }
}

function runNodeScript(scriptPath, args) {
  const result = childProcess.spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`执行失败：${relative(scriptPath)}`);
  }
}

function assertSourceFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`生成 Apple 目标证据交接包前缺少源文件：${relative(filePath)}`);
  }
}

function assertFileContent(filePath, expected, message) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Apple 目标证据交接包缺少文件：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(message);
  }
}

function readExistingGeneratedAt(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }
  try {
    const existing = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return existing.sourceAudit && typeof existing.sourceAudit.generatedAt === "string"
      ? existing.sourceAudit.generatedAt
      : "";
  } catch {
    return "";
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "git rev-parse HEAD failed.");
  }
  return result.stdout.trim();
}

function normalizeList(value) {
  return Array.isArray(value) ? value.map(item => String(item)).filter(Boolean) : [];
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
