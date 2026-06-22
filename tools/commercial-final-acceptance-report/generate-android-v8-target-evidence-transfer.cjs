#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const generatedBy = "tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs";
const defaultOutputDir = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-transfer");
const outputDir = path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_ANDROID_V8_TRANSFER_DIR || defaultOutputDir);
const manifestPath = path.join(outputDir, "android-v8-target-evidence-transfer-manifest.json");
const readmePath = path.join(outputDir, "README.md");

const runnerGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-android-v8-target-evidence-runner.cjs");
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
      console.log("最终商业 Android V8 目标证据交接包已是最新。");
      return;
    }

    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.mkdirSync(outputDir, { recursive: true });
    writeTransfer(outputs);
    console.log(`已生成最终商业 Android V8 目标证据交接包：${relative(manifestPath)}`);
    console.log(`已生成最终商业 Android V8 目标证据交接包：${relative(readmePath)}`);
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
    transferPurpose: "把当前提交绑定的 Android V8 目标证据 runner、环境变量模板、执行手册、最终报告和证据交接包搬到 Android V8 目标环境执行；当前闭合目标必须走 x86_64 目标 ABI 同构。",
    claimBoundary: {
      canNotifyFinalAcceptance: false,
      reason: "该交接包本身不负责通知最终验收；是否进入最终验收必须以当前提交的 validate:commercial-final-closure 和 test:commercial-final-current-state 输出为准。",
    },
    finalFullPlatformCommercialClosed: conclusion.finalFullPlatformCommercialClosed === true,
    finalBlockers: normalizeList(conclusion.finalBlockers),
    finalEvidenceBlockers: normalizeList(conclusion.finalEvidenceBlockers),
    requiredAndroidEvidenceGroups: [
      "native-v8-target-evidence",
    ],
    deviceRequirements: {
      runtimeAbiRequired: "x86_64",
      targetArchitectureRequired: "x86_64",
      apkRuntimeEntryRequired: "lib/x86_64/libjsbradge_runtime.so",
      acceptedTargets: [
        "primaryAbi=x86_64",
      ],
      nativeBridgeAllowed: false,
      rejects: [
        "primaryAbi!=x86_64",
        "targetArchitecture=arm64-v8a",
        "nativeBridge evidence",
      ],
    },
    requiredRuntimeSignals: [
      "runtimeBackend=v8",
      "runtimeKind=embedded-js",
      "dispatcherBackend=native-typed-binding",
      "basketball-shoot",
      "BasketballController.onPointerPressed",
      "typed binding smoke",
      "typedBindingSmoke.dispatcherContract=native-typed-binding",
      "typedBindingSmoke.objectStore=ok",
      "typedBindingSmoke.result=ok",
      "apkRuntimeEntry.matchesRuntimeArtifact=true",
    ],
    targetExecutionCommands: [
      "npm run collect:native-v8-windows-target-evidence",
      "npm run collect:native-v8-android-device-evidence",
      "npm run import:native-v8-android-device-evidence",
      "npm run collect:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence-closed",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
    ],
    runOrder: [
      {
        step: 1,
        command: ". .\\android-v8-target-evidence-runner.env.example.ps1",
        purpose: "加载并按真实 Android V8 目标设备覆盖环境变量，尤其是 JSBRADGE_ANDROID_V8_SERIAL。",
      },
      {
        step: 2,
        command: "powershell -ExecutionPolicy Bypass -File .\\android-v8-target-evidence-runner.ps1 -PreflightOnly",
        purpose: "预检 git、npm、adb、干净工作区、提交绑定、Android primary ABI 和 native bridge。",
      },
      {
        step: 3,
        command: "powershell -ExecutionPolicy Bypass -File .\\android-v8-target-evidence-runner.ps1",
        purpose: "执行 Windows V8 复验、真实 Android V8 设备采集、聚合证据验证和最终证据包门禁。",
      },
      {
        step: 4,
        command: "npm run validate:commercial-final-closure",
        purpose: "验证 finalFullPlatformCommercialClosed=true 且 finalBlockers=[] 后才能进入最终验收通知。",
      },
    ],
    returnInstructions: {
      purpose: "android-v8-target-evidence-return-and-windows-revalidation",
      requiredReturnedDirectories: [
        ".generated-checks/native-v8-target-evidence/input",
      ],
      requiredReturnedFiles: [
        ".generated-checks/native-v8-target-evidence/input/windows.json",
        ".generated-checks/native-v8-target-evidence/input/android.json",
        ".generated-checks/native-v8-target-evidence/input/logs/windows-v8-startup.log",
        ".generated-checks/native-v8-target-evidence/input/logs/windows-v8-godot.log",
        ".generated-checks/native-v8-target-evidence/input/logs/android-v8-startup.log",
      ],
      optionalDiagnosticFiles: [
        ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json",
        ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-v8-device-abi-diagnostics.json",
        ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-storage-diagnostics.json",
      ],
      requiredWindowsRevalidationCommands: [
        "npm run validate:native-v8-target-evidence",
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
      path: "android-v8-target-evidence-runner.json",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.json"),
    },
    {
      path: "android-v8-target-evidence-runner.md",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.md"),
    },
    {
      path: "android-v8-target-evidence-runner.ps1",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.ps1"),
    },
    {
      path: "android-v8-target-evidence-runner.env.example.ps1",
      source: path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.env.example.ps1"),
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

  const generatedFiles = [
    {
      path: "device.example.json",
      content: `${JSON.stringify({
        serial: "manual-target-device-or-emulator",
        primaryAbi: "x86_64",
        abiList: "x86_64,x86",
        nativeBridge: "",
        model: "device-or-emulator-model",
        androidVersion: "android-version",
      }, null, 2)}\n`,
    },
  ];

  const sourceFileEntries = sourceFiles.map(file => ({
    path: file.path,
    source: relative(file.source),
    sha256: sha256(file.source),
    sizeBytes: fs.statSync(file.source).size,
    mode: "644",
  }));
  const generatedFileEntries = generatedFiles.map(file => ({
    path: file.path,
    sha256: sha256Text(file.content),
    sizeBytes: Buffer.byteLength(file.content, "utf8"),
    mode: "644",
  }));
  const fileEntries = [
    ...sourceFileEntries.slice(0, 4),
    ...generatedFileEntries,
    ...sourceFileEntries.slice(4),
  ];
  const completedManifest = {
    ...manifest,
    files: fileEntries.map(({ source, ...entry }) => entry),
  };
  const readme = renderReadme(completedManifest);
  return {
    manifest: completedManifest,
    readme,
    files: sourceFiles,
    generatedFiles,
    manifestJson: `${JSON.stringify(completedManifest, null, 2)}\n`,
    readmeMarkdown: withUtf8Bom(readme),
  };
}

function writeTransfer(outputs) {
  for (const file of outputs.files) {
    const target = path.join(outputDir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file.source, target);
  }
  for (const file of outputs.generatedFiles) {
    const target = path.join(outputDir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content, "utf8");
  }
  fs.writeFileSync(manifestPath, outputs.manifestJson, "utf8");
  fs.writeFileSync(readmePath, outputs.readmeMarkdown, "utf8");
}

function assertTransferFresh(outputs) {
  assertFileContent(manifestPath, outputs.manifestJson, "Android V8 目标证据交接 manifest 不是最新。");
  assertFileContent(readmePath, outputs.readmeMarkdown, "Android V8 目标证据交接 README 不是最新。");
  for (const file of outputs.files) {
    const target = path.join(outputDir, file.path);
    if (!fs.existsSync(target)) {
      throw new Error(`Android V8 目标证据交接包缺少文件：${file.path}`);
    }
    if (sha256(target) !== sha256(file.source)) {
      throw new Error(`Android V8 目标证据交接包文件不是最新：${file.path}`);
    }
  }
  for (const file of outputs.generatedFiles) {
    const target = path.join(outputDir, file.path);
    assertFileContent(target, file.content, `Android V8 目标证据交接包文件不是最新：${file.path}`);
  }
}

function renderReadme(manifest) {
  return [
    "# Android V8 目标证据交接",
    "",
    "> 本目录由 `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs` 生成，用于把当前提交绑定的 Android V8 目标证据采集材料交给 Android V8 目标环境执行；当前闭合目标必须走 x86_64 目标 ABI 同构。",
    "",
    "## 声明边界",
    "",
    `- sourceCommit：\`${manifest.sourceAudit.sourceCommit}\``,
    `- reportCommit：\`${manifest.sourceAudit.reportCommit}\``,
    `- finalFullPlatformCommercialClosed：\`${manifest.finalFullPlatformCommercialClosed}\``,
    `- 交接包通知边界：canNotifyFinalAcceptance=\`${manifest.claimBoundary.canNotifyFinalAcceptance}\`：${manifest.claimBoundary.reason}`,
    `- 最终阻断项：${manifest.finalBlockers.join("、") || "无"}`,
    `- 最终证据阻断项：${manifest.finalEvidenceBlockers.join("、") || "无"}`,
    "",
    "## 目标设备硬要求",
    "",
    "- `ro.product.cpu.abi=x86_64`。",
    "- evidence JSON 必须声明 `targetArchitecture=x86_64`，APK 内必须包含`lib/x86_64/libjsbradge_runtime.so`。",
    "- 离线导入的 `device.json` 中必须保留真实 `primaryAbi`、`abiList` 和 `nativeBridge`，但闭合条件只接受 `primaryAbi=x86_64`；native bridge 不能替代 x86_64 runtime 证据。",
    "- `primaryAbi` 或 `targetArchitecture` 不等于 `x86_64`，或使用 native bridge 代跑，都不能作为 Android V8 商业目标证据。",
    "",
    "## 无 adb 离线导入路线",
    "",
    "- 适用场景：Android V8 目标设备或模拟器已经人工运行 V8 APK，但当前 Windows 工作区不能直接 adb 采集。",
    "- 必须带回 `device.json` 和 `android-v8-startup.log`，并确认 `device.json` 中 `primaryAbi=x86_64`。",
    "- `device.example.json` 是字段模板，不能替代真实设备信息。",
    "- 导入命令。",
    "  - `npm run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log`",
    "  - `npm run validate:native-v8-target-evidence`",
    "  - `npm run validate:native-v8-target-evidence-closed`",
    "",
    "## 仍需闭合的 Android 证据",
    "",
    ...manifest.requiredAndroidEvidenceGroups.map(id => `- \`${id}\``),
    "",
    "## 必须回传的运行信号",
    "",
    ...manifest.requiredRuntimeSignals.map(signal => `- \`${signal}\``),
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
    "- Android V8 目标环境执行完成后，必须把下列目录原样带回 Windows 工作区对应路径：",
    ...manifest.returnInstructions.requiredReturnedDirectories.map(directory => `  - \`${directory}\``),
    "- 必须带回的闭合证据文件：",
    ...manifest.returnInstructions.requiredReturnedFiles.map(file => `  - \`${file}\``),
    "- 可选诊断文件用于解释失败原因，不能替代闭合证据。",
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
    "- 必须在能访问 Android V8 目标设备或模拟器的 Windows/Android 构建环境执行 runner。",
    "- `android-v8-target-evidence-runner.env.example.ps1` 只提供环境变量模板，不能替代真实设备、真实 APK、真实 V8 runtime artifact 或真实启动日志。",
    "- 无 adb 离线导入只能导入真实目标 `device.json` 和 `android-v8-startup.log`，不能使用示例 JSON 或手写 smoke 日志替代。",
    "- `native-v8-target-evidence` 必须证明 `runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 和 APK/runtime artifact 匹配。",
    "- 只有 `npm run validate:commercial-final-closure` 和 Android V8 证据回填后通过，才允许通知最终验收。",
    "",
  ].join("\n");
}

function assertReportMatchesHead(finalReport, currentHead) {
  const reportCommit = finalReport.git && finalReport.git.commit;
  if (reportCommit !== currentHead) {
    throw new Error(`最终商业报告未绑定当前 HEAD：report=${reportCommit || "无"}，HEAD=${currentHead}。请先运行 npm run test:commercial-final-current-state。`);
  }
}

function runNodeScript(scriptPath, args) {
  const result = childProcess.spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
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
    throw new Error(`生成 Android V8 目标证据交接包前缺少源文件：${relative(filePath)}`);
  }
}

function assertFileContent(filePath, expected, message) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Android V8 目标证据交接包缺少文件：${relative(filePath)}`);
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

function sha256Text(content) {
  return crypto.createHash("sha256").update(Buffer.from(content, "utf8")).digest("hex");
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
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
