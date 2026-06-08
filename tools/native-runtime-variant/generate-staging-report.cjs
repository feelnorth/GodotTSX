#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const defaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "android-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-runtime-variant");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = path.resolve(options.project || defaultProject);
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const report = createReport(project);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderMarkdown(report);
    const jsonPath = path.join(outputDir, "native-runtime-variant-staging-report.json");
    const markdownPath = path.join(outputDir, "native-runtime-variant-staging-report.md");

    if (options.check) {
      assertFresh(jsonPath, json);
      assertFresh(markdownPath, markdown);
      console.log("Native runtime variant staging report is up to date.");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(jsonPath, json, "utf8");
    fs.writeFileSync(markdownPath, markdown, "utf8");
    console.log(`Native runtime variant staging report generated: ${relative(jsonPath)}`);
    console.log(`Native runtime variant staging report generated: ${relative(markdownPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createReport(project) {
  const android = inspectAndroidV8Staging(project);
  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-variant/generate-staging-report.cjs",
    finalTargetLaunchClosed: false,
    blockingEvidence: ["target-launch-log", "ts-dispatch-smoke"],
    platforms: {
      android,
    },
  };
}

function inspectAndroidV8Staging(project) {
  const manifestPath = path.join(project, "addons", "jsbradge_runtime", "native-runtime-selection.json");
  const runtimeArtifactPath = path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
  const apkPath = path.join(project, "build", "android-embedded-js", "JsBradge.apk");
  const selectionManifest = readJsonIfExists(manifestPath);
  const runtimeArtifact = inspectFile(runtimeArtifactPath);
  const apk = inspectFile(apkPath);
  const manifestMatchesRuntime = selectionManifest &&
    selectionManifest.platform === "android" &&
    selectionManifest.engine === "v8" &&
    selectionManifest.selectionPolicy === "no-fallback" &&
    selectionManifest.fallbackAllowed === false &&
    selectionManifest.fallbackApplied === false &&
    selectionManifest.sha256 === runtimeArtifact.sha256;

  return {
    label: "Android V8 staging",
    platform: "android",
    engine: "v8",
    project: relative(project),
    stagingProjectReady: Boolean(selectionManifest && manifestMatchesRuntime && runtimeArtifact.exists && apk.exists),
    targetLaunchClosed: false,
    remainingEvidence: ["target-launch-log", "ts-dispatch-smoke"],
    selectionManifest: selectionManifest ? {
      path: relative(manifestPath),
      selectionPolicy: selectionManifest.selectionPolicy,
      fallbackAllowed: selectionManifest.fallbackAllowed,
      fallbackApplied: selectionManifest.fallbackApplied,
      sourceArtifact: selectionManifest.sourceArtifact,
      activeArtifact: selectionManifest.activeArtifact,
      sha256: selectionManifest.sha256,
    } : {
      path: relative(manifestPath),
      missing: true,
    },
    runtimeArtifact,
    apk,
  };
}

function inspectFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return {
      path: relative(filePath),
      exists: false,
      sizeBytes: 0,
      sha256: "",
    };
  }
  const stat = fs.statSync(filePath);
  return {
    path: relative(filePath),
    exists: true,
    sizeBytes: stat.size,
    sha256: sha256File(filePath),
  };
}

function renderMarkdown(report) {
  const android = report.platforms.android;
  return [
    "# Native Runtime Variant Staging 证据报告",
    "",
    "> 该报告只证明 runtime variant staging 项目与导出 artifact 是否存在，不替代目标设备启动日志和 TS dispatch smoke。",
    "",
    `- 最终目标启动闭合：${report.finalTargetLaunchClosed ? "是" : "否"}`,
    `- 阻断证据：${report.blockingEvidence.join("、")}`,
    "",
    "## Android V8 staging",
    "",
    `- staging 项目：\`${android.project}\``,
    `- staging 项目就绪：${android.stagingProjectReady ? "是" : "否"}`,
    `- runtime artifact：\`${android.runtimeArtifact.path}\`，exists=${android.runtimeArtifact.exists}，sha256=${android.runtimeArtifact.sha256 || "-"}`,
    `- APK：\`${android.apk.path}\`，exists=${android.apk.exists}，sha256=${android.apk.sha256 || "-"}`,
    `- no-fallback：selectionPolicy=${android.selectionManifest.selectionPolicy || "-"}，fallbackAllowed=${android.selectionManifest.fallbackAllowed === false ? "false" : "-"}，fallbackApplied=${android.selectionManifest.fallbackApplied === false ? "false" : "-"}`,
    `- 仍缺：${android.remainingEvidence.join("、")}`,
    "",
  ].join("\n");
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--project":
        options.project = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--check":
        options.check = true;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function relative(filePath) {
  const resolved = path.resolve(filePath);
  const relativePath = path.relative(root, resolved);
  return (!relativePath.startsWith("..") && !path.isAbsolute(relativePath) ? relativePath : resolved).replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime variant staging report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime variant staging report is stale: ${relative(filePath)}`);
  }
}
