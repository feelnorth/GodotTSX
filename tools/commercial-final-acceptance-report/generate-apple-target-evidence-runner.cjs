#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const generatedBy = "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs";
const defaultOutputDir = path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputDir = path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_APPLE_TARGET_RUNNER_DIR || defaultOutputDir);

main();

function main() {
  try {
    const files = {
      json: path.join(outputDir, "apple-target-evidence-runner.json"),
      markdown: path.join(outputDir, "apple-target-evidence-runner.md"),
      shell: path.join(outputDir, "apple-target-evidence-runner.sh"),
      envExample: path.join(outputDir, "apple-target-evidence-runner.env.example"),
    };
    const checkMode = process.argv.includes("--check");
    const model = createModel({
      generatedAt: checkMode ? readExistingGeneratedAt(files.json) : "",
    });
    model.generatedFiles = files;

    const outputs = {
      [files.json]: `${JSON.stringify(model, null, 2)}\n`,
      [files.markdown]: withUtf8Bom(renderMarkdown(model)),
      [files.shell]: renderShell(model),
      [files.envExample]: renderEnvExample(model),
    };

    if (checkMode) {
      for (const [filePath, expected] of Object.entries(outputs)) {
        assertFresh(filePath, expected);
      }
      console.log("最终商业 Apple 目标证据执行器已是最新。");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    for (const [filePath, content] of Object.entries(outputs)) {
      fs.writeFileSync(filePath, content, "utf8");
    }
    fs.chmodSync(files.shell, 0o755);
    console.log(`已生成最终商业 Apple 目标证据执行器：${relative(files.json)}`);
    console.log(`已生成最终商业 Apple 目标证据执行器：${relative(files.markdown)}`);
    console.log(`已生成最终商业 Apple 目标证据执行器：${relative(files.shell)}`);
    console.log(`已生成最终商业 Apple 目标证据执行器：${relative(files.envExample)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createModel(options = {}) {
  return {
    schemaVersion: 1,
    generatedBy,
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
      generatedAt: options.generatedAt || new Date().toISOString(),
    },
    canNotifyFinalAcceptance: false,
    claimBoundary: "当前仍不能通知最终验收。该执行器只负责采集 Apple 目标证据；只有 validate:commercial-final-closure 通过且 finalFullPlatformCommercialClosed=true 后，才允许进入最终验收通知。",
    preflightCommand: "bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh --preflight-only",
    requiredEnvironment: [
      "JSBRADGE_APPLE_IOS_DEVICE_MODEL",
      "JSBRADGE_APPLE_IOS_OS_VERSION",
      "JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
      "JSBRADGE_APPLE_MACOS_OS_VERSION",
      "JSBRADGE_APPLE_RUNNER",
      "JSBRADGE_IOS_JSC_TARGET_RUNNER",
      "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
      "JSBRADGE_IOS_TARGET_RUNNER",
      "JSBRADGE_MACOS_TARGET_RUNNER",
    ],
    artifactEnvironment: [
      "JSBRADGE_IOS_JSC_ARTIFACT",
      "JSBRADGE_MACOS_JSC_ARTIFACT",
      "JSBRADGE_IOS_ARTIFACT",
      "JSBRADGE_MACOS_ARTIFACT",
    ],
    optionalEnvironment: [
      "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
      "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    ],
    requiredSmokeSignals: [
      "runtimeBackend=javascriptcore",
      "runtimeBackend=quickjs-ng",
      "runtimeKind=embedded-js",
      "dispatcherBackend=native-typed-binding",
      "basketball-shoot",
      "BasketballController.onPointerPressed",
      "typedBindingSmoke.dispatcherContract=native-typed-binding",
      "typedBindingSmoke.objectStore=ok",
      "typedBindingSmoke.result=ok",
    ],
    forbiddenFallbackSignals: [
      "dispatcherBackend=gd-reference",
      "fallbackApplied=true",
      "selectionPolicy=fallback",
      "headless/static-only evidence",
    ],
    evidenceGroups: [
      {
        id: "native-jsc-target-evidence",
        title: "JavaScriptCore iOS/macOS 目标运行证据",
        commands: [
          "npm run test:godot-ios-jsc-export",
          "npm run test:godot-macos-jsc-export",
          "npm run collect:native-jsc-ios-target-evidence",
          "npm run collect:native-jsc-macos-target-evidence",
          "npm run collect:native-jsc-target-evidence",
          "npm run validate:native-jsc-target-evidence-closed",
        ],
      },
      {
        id: "native-target-platform-evidence",
        title: "QuickJS-ng iOS/macOS 默认原生目标证据",
        commands: [
          "npm run test:godot-ios-embedded-export",
          "npm run test:godot-macos-embedded-export",
          "npm run collect:native-target-ios-evidence",
          "npm run collect:native-target-macos-evidence",
          "npm run collect:native-target-platform-evidence",
          "npm run validate:native-target-platform-evidence-closed",
        ],
      },
    ],
    finalCommands: [
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
    ],
  };
}

function renderMarkdown(model) {
  return [
    "# Apple 目标证据执行器",
    "",
    "> 本文件由 `tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs` 生成，用于在 Apple 目标环境统一采集 iOS/macOS 的 JSC 与默认 QuickJS-ng 证据。",
    "",
    "## 声明边界",
    "",
    `- ${model.claimBoundary}`,
    "- 本执行器不替代真实设备、真实目标机、真实构建产物和真实启动日志。",
    "- 生成的 shell 脚本可以从任意工作目录执行；脚本会根据自身路径切回仓库根目录后再运行 `git`、`npm` 和证据采集命令。",
    "- 执行前必须是干净工作区；脚本会导出 `JSBRADGE_SOURCE_COMMIT`，用于把目标证据与当前提交绑定。",
    "- 执行前会预检 `git`、`npm`、`xcodebuild`、`unzip`、`strings` 和 `plutil`，缺失任一命令都不能进入最终证据采集。",
    "- 每组证据必须包含启动摘要、`dispatcherBackend=native-typed-binding`、构建产物 SHA256、目标架构、runner 信息和 TS dispatch smoke。",
    "- macOS `artifact` 必须始终显式提供对应 runner，避免 zip 产物与默认 `macos-inspect` 启动路径不一致或被误判为真实目标机启动证据。",
    "- `apple-target-evidence-runner.env.example` 是 Apple runner 环境变量模板；按真实设备、真实目标机、真实启动 runner 和必要的产物路径覆盖填写后，再执行 shell runner。",
    "- `--preflight-only` 预检模式只检查命令、工作区和环境变量，不要求构建产物已存在，也不执行导出或证据采集命令。",
    "- 完整执行模式会先导出四组 Apple 目标产物，再检查 `JSBRADGE_*_ARTIFACT` 指向的文件是否真实存在，避免旧产物或缺失产物提前混入证据链。",
    "",
    "## 必填环境变量",
    "",
    ...model.requiredEnvironment.map(name => `- \`${name}\``),
    "",
    "## 构建产物环境变量",
    "",
    ...model.artifactEnvironment.map(name => `- \`${name}\``),
    "",
    "## 可选环境变量",
    "",
    ...model.optionalEnvironment.map(name => `- \`${name}\``),
    "",
    "## 必须出现的运行信号",
    "",
    ...model.requiredSmokeSignals.map(signal => `- \`${signal}\``),
    "",
    "## 禁止作为闭合证据的回退信号",
    "",
    ...model.forbiddenFallbackSignals.map(signal => `- \`${signal}\``),
    "",
    "## 执行命令",
    "",
    ...model.evidenceGroups.flatMap(group => [
      `### ${group.title}`,
      "",
      ...group.commands.map(command => `- \`${command}\``),
      "",
    ]),
    "### 最终门禁",
    "",
    ...model.finalCommands.map(command => `- \`${command}\``),
    "",
    "## 执行方式",
    "",
    "```bash",
    "# 预检模式只检查命令、工作区和环境变量，不要求构建产物已存在",
    "bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh --preflight-only",
    "",
    "# 按 apple-target-evidence-runner.env.example 设置当前 shell 环境后执行",
    "bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh",
    "```",
    "",
  ].join("\n");
}

function renderEnvExample(model) {
  const artifactDefaults = {
    JSBRADGE_IOS_JSC_ARTIFACT: "godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa",
    JSBRADGE_MACOS_JSC_ARTIFACT: "godot-js-bridge-demo/build/macos-jsc/JsBradge.zip",
    JSBRADGE_IOS_ARTIFACT: "godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa",
    JSBRADGE_MACOS_ARTIFACT: "godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip",
  };
  const optionalDefaults = {
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: ".generated-checks/native-jsc-target-evidence/input",
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: ".generated-checks/native-target-platform-evidence/input",
  };
  return [
    "# JsBradge Apple 目标证据执行器环境变量模板",
    "# 该模板只用于准备真实 Apple 目标证据，不代表最终商业闭合。",
    "# macOS runner 必须绑定对应 zip 解包后的实际可执行程序或等价目标 runner，不能依赖默认 macos-inspect 路径。",
    "",
    "# 必填：Apple 目标设备、runner 与启动命令",
    ...model.requiredEnvironment.map(name => `export ${name}=""`),
    "",
    "# 可选：覆盖构建产物路径",
    ...model.artifactEnvironment.map(name => `export ${name}="${artifactDefaults[name] || ""}"`),
    "",
    "# 可选：覆盖证据投递目录",
    ...model.optionalEnvironment.map(name => `export ${name}="${optionalDefaults[name] || ""}"`),
    "",
  ].join("\n");
}

function renderShell(model) {
  const requiredArtifactFiles = model.artifactEnvironment.map(name => `require_file "$${name}"`);
  return [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "SCRIPT_DIR=\"$(cd \"$(dirname \"${BASH_SOURCE[0]}\")\" && pwd)\"",
    "REPO_ROOT=\"$(cd \"$SCRIPT_DIR/../..\" && pwd)\"",
    "cd \"$REPO_ROOT\"",
    "",
    "PREFLIGHT_ONLY=0",
    "if [[ \"${1:-}\" == \"--preflight-only\" ]]; then",
    "  PREFLIGHT_ONLY=1",
    "  shift",
    "fi",
    "if [[ $# -ne 0 ]]; then",
    "  echo \"未知参数: $*\" >&2",
    "  exit 1",
    "fi",
    "",
    "require_env() {",
    "  local name=\"$1\"",
    "  if [[ -z \"${!name:-}\" ]]; then",
    "    echo \"缺少必填环境变量: ${name}\" >&2",
    "    exit 1",
    "  fi",
    "}",
    "",
    "require_file() {",
    "  local file_path=\"$1\"",
    "  if [[ ! -f \"$file_path\" ]]; then",
    "    echo \"缺少构建产物文件: ${file_path}\" >&2",
    "    exit 1",
    "  fi",
    "}",
    "",
    "require_command() {",
    "  local command_name=\"$1\"",
    "  if ! command -v \"$command_name\" >/dev/null 2>&1; then",
    "    echo \"缺少 Apple 目标证据采集所需命令: ${command_name}\" >&2",
    "    exit 1",
    "  fi",
    "}",
    "",
    "require_clean_git_worktree() {",
    "  local status_output",
    "  status_output=\"$(git status --short)\"",
    "  if [[ -n \"$status_output\" ]]; then",
    "    echo \"Apple 目标证据采集要求干净工作区，当前存在未提交变更:\" >&2",
    "    echo \"$status_output\" >&2",
    "    exit 1",
    "  fi",
    "}",
    "",
    "require_command git",
    "require_command npm",
    "require_command xcodebuild",
    "require_command unzip",
    "require_command strings",
    "require_command plutil",
    "",
    "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR=\"${JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR:-.generated-checks/native-jsc-target-evidence/input}\"",
    "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR=\"${JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR:-.generated-checks/native-target-platform-evidence/input}\"",
    "JSBRADGE_IOS_JSC_ARTIFACT=\"${JSBRADGE_IOS_JSC_ARTIFACT:-godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa}\"",
    "JSBRADGE_MACOS_JSC_ARTIFACT=\"${JSBRADGE_MACOS_JSC_ARTIFACT:-godot-js-bridge-demo/build/macos-jsc/JsBradge.zip}\"",
    "JSBRADGE_IOS_ARTIFACT=\"${JSBRADGE_IOS_ARTIFACT:-godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa}\"",
    "JSBRADGE_MACOS_ARTIFACT=\"${JSBRADGE_MACOS_ARTIFACT:-godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip}\"",
    `JSBRADGE_RUNNER_SOURCE_COMMIT="${model.sourceAudit.sourceCommit}"`,
    "CURRENT_SOURCE_COMMIT=\"$(git rev-parse HEAD)\"",
    "if [[ \"$CURRENT_SOURCE_COMMIT\" != \"$JSBRADGE_RUNNER_SOURCE_COMMIT\" ]]; then",
    "  echo \"Apple 目标证据执行器绑定的提交与当前工作区 HEAD 不一致\" >&2",
    "  echo \"runner sourceCommit=$JSBRADGE_RUNNER_SOURCE_COMMIT\" >&2",
    "  echo \"current HEAD=$CURRENT_SOURCE_COMMIT\" >&2",
    "  exit 1",
    "fi",
    "JSBRADGE_SOURCE_COMMIT=\"$(git rev-parse HEAD)\"",
    "export JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
    "export JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    "export JSBRADGE_IOS_JSC_ARTIFACT",
    "export JSBRADGE_MACOS_JSC_ARTIFACT",
    "export JSBRADGE_IOS_ARTIFACT",
    "export JSBRADGE_MACOS_ARTIFACT",
    "export JSBRADGE_SOURCE_COMMIT",
    "",
    "require_clean_git_worktree",
    ...model.requiredEnvironment.map(name => `require_env ${name}`),
    "",
    "if [[ \"$PREFLIGHT_ONLY\" == \"1\" ]]; then",
    "  echo \"Apple 目标证据预检通过，未执行导出或证据采集。\"",
    "  exit 0",
    "fi",
    "",
    "echo \"开始导出 Apple JavaScriptCore 目标产物: ios-jsc / macos-jsc\"",
    "npm run test:godot-ios-jsc-export",
    "npm run test:godot-macos-jsc-export",
    "",
    "echo \"开始导出 Apple 默认原生目标产物: ios-embedded-js / macos-embedded-js\"",
    "npm run test:godot-ios-embedded-export",
    "npm run test:godot-macos-embedded-export",
    "",
    "echo \"检查 Apple 目标构建产物文件是否存在\"",
    ...requiredArtifactFiles,
    "",
    "echo \"Apple 目标证据必须包含下列 PAPI 与 TS smoke 信号：\"",
    ...model.requiredSmokeSignals.map(signal => `echo \"- ${signal}\"`),
    "",
    "echo \"Apple 目标证据禁止出现下列回退或替代证据信号：\"",
    ...model.forbiddenFallbackSignals.map(signal => `echo \"- ${signal}\"`),
    "",
    "echo \"开始采集 Apple JavaScriptCore 目标证据: runtimeBackend=javascriptcore dispatcherBackend=native-typed-binding\"",
    "npm run collect:native-jsc-ios-target-evidence -- \\",
    "  --artifact \"$JSBRADGE_IOS_JSC_ARTIFACT\" \\",
    "  --launch-command \"$JSBRADGE_IOS_JSC_TARGET_RUNNER\" \\",
    "  --device-model \"$JSBRADGE_APPLE_IOS_DEVICE_MODEL\" \\",
    "  --os-version \"$JSBRADGE_APPLE_IOS_OS_VERSION\" \\",
    "  --runner \"$JSBRADGE_APPLE_RUNNER\" \\",
    "  --output-dir \"$JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR\"",
    "",
    "npm run collect:native-jsc-macos-target-evidence -- \\",
    "  --artifact \"$JSBRADGE_MACOS_JSC_ARTIFACT\" \\",
    "  --launch-command \"$JSBRADGE_MACOS_JSC_TARGET_RUNNER\" \\",
    "  --device-model \"$JSBRADGE_APPLE_MACOS_DEVICE_MODEL\" \\",
    "  --os-version \"$JSBRADGE_APPLE_MACOS_OS_VERSION\" \\",
    "  --runner \"$JSBRADGE_APPLE_RUNNER\" \\",
    "  --output-dir \"$JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR\"",
    "",
    "npm run collect:native-jsc-target-evidence",
    "npm run validate:native-jsc-target-evidence-closed",
    "",
    "echo \"开始采集 Apple 默认原生目标证据: runtimeBackend=quickjs-ng dispatcherBackend=native-typed-binding\"",
    "npm run collect:native-target-ios-evidence -- \\",
    "  --artifact \"$JSBRADGE_IOS_ARTIFACT\" \\",
    "  --launch-command \"$JSBRADGE_IOS_TARGET_RUNNER\" \\",
    "  --device-model \"$JSBRADGE_APPLE_IOS_DEVICE_MODEL\" \\",
    "  --os-version \"$JSBRADGE_APPLE_IOS_OS_VERSION\" \\",
    "  --runner \"$JSBRADGE_APPLE_RUNNER\" \\",
    "  --output-dir \"$JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR\"",
    "",
    "npm run collect:native-target-macos-evidence -- \\",
    "  --artifact \"$JSBRADGE_MACOS_ARTIFACT\" \\",
    "  --launch-command \"$JSBRADGE_MACOS_TARGET_RUNNER\" \\",
    "  --device-model \"$JSBRADGE_APPLE_MACOS_DEVICE_MODEL\" \\",
    "  --os-version \"$JSBRADGE_APPLE_MACOS_OS_VERSION\" \\",
    "  --runner \"$JSBRADGE_APPLE_RUNNER\" \\",
    "  --output-dir \"$JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR\"",
    "",
    "npm run collect:native-target-platform-evidence",
    "npm run validate:native-target-platform-evidence-closed",
    "",
    "echo \"校验最终证据包与最终闭合门禁，要求 BasketballController.onPointerPressed 的 TS dispatch smoke 已被真实启动日志证明\"",
    "npm run validate:commercial-final-evidence-package",
    "npm run validate:commercial-final-closure",
    "",
  ].join("\n");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少 Apple 目标证据执行器：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Apple 目标证据执行器不是最新：${relative(filePath)}`);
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

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
