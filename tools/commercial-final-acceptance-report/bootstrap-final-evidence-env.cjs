#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { summarizeAdbDeviceState } = require("./adb-device-state.cjs");
const {
  renderMacosJscTargetRunnerRequirement,
  renderMacosNativeTargetRunnerRequirement,
} = require("./macos-target-runner-contract.cjs");
const { renderPapiDispatchSmokeRequirement } = require("./papi-dispatch-smoke-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR)
  : path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "final-evidence-bootstrap.json");
const outputMarkdownPath = path.join(outputDir, "final-evidence-bootstrap.md");
const outputPowerShellPath = path.join(outputDir, "final-evidence-env.ps1");
const outputNextActionsJsonPath = path.join(outputDir, "final-evidence-next-actions.json");
const outputNextActionsMarkdownPath = path.join(outputDir, "final-evidence-next-actions.md");
const outputNextActionsPowerShellPath = path.join(outputDir, "final-evidence-next-actions.ps1");
const defaultDiscoveryMaxDepth = readPositiveInteger(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_DEPTH, 6);
const defaultDiscoveryMaxEntries = readPositiveInteger(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES, 5000);
const papiDispatchSmokeRequirement = renderPapiDispatchSmokeRequirement();
const macosJscTargetRunnerRequirement = renderMacosJscTargetRunnerRequirement();
const macosNativeTargetRunnerRequirement = renderMacosNativeTargetRunnerRequirement();

const skippedDiscoveryDirectories = new Set([
  ".git",
  ".godot",
  ".generated-checks",
  "node_modules",
  "build",
  "dist",
  "Library",
  "Temp",
  "obj",
]);

main();

function main() {
  try {
    const report = createReport();
    const nextActions = createNextActions(report);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = withUtf8Bom(renderMarkdown(report));
    const powershell = renderPowerShell(report);
    const nextActionsJson = `${JSON.stringify(nextActions, null, 2)}\n`;
    const nextActionsMarkdown = withUtf8Bom(renderNextActionsMarkdown(nextActions));
    const nextActionsPowerShell = renderNextActionsPowerShell(nextActions, report);
    const powershellFile = withUtf8Bom(powershell);
    const nextActionsPowerShellFile = withUtf8Bom(nextActionsPowerShell);
    const scaffoldFiles = renderEvidenceIntakeScaffoldFiles(report.evidenceIntakeScaffold);

    if (process.argv.includes("--check")) {
      assertFresh(outputJsonPath, json);
      assertFresh(outputMarkdownPath, markdown);
      assertFresh(outputPowerShellPath, powershellFile);
      assertFresh(outputNextActionsJsonPath, nextActionsJson);
      assertFresh(outputNextActionsMarkdownPath, nextActionsMarkdown);
      assertFresh(outputNextActionsPowerShellPath, nextActionsPowerShellFile);
      assertEvidenceIntakeScaffoldFresh(scaffoldFiles);
      console.log("Commercial final evidence bootstrap is up to date.");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputJsonPath, json, "utf8");
    fs.writeFileSync(outputMarkdownPath, markdown, "utf8");
    fs.writeFileSync(outputPowerShellPath, powershellFile, "utf8");
    fs.writeFileSync(outputNextActionsJsonPath, nextActionsJson, "utf8");
    fs.writeFileSync(outputNextActionsMarkdownPath, nextActionsMarkdown, "utf8");
    fs.writeFileSync(outputNextActionsPowerShellPath, nextActionsPowerShellFile, "utf8");
    writeEvidenceIntakeScaffold(scaffoldFiles);
    console.log(`已生成最终商业证据初始化文件：${relative(outputJsonPath)}`);
    console.log(`已生成最终商业证据初始化文件：${relative(outputMarkdownPath)}`);
    console.log(`已生成最终商业证据初始化文件：${relative(outputPowerShellPath)}`);
    console.log(`已生成最终商业证据初始化文件：${relative(outputNextActionsJsonPath)}`);
    console.log(`已生成最终商业证据初始化文件：${relative(outputNextActionsMarkdownPath)}`);
    console.log(`已生成最终商业证据初始化文件：${relative(outputNextActionsPowerShellPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createReport() {
  const dependencyDiscovery = discoverDependencyRoots();
  const dependencyRoots = dependencyDiscovery.roots;
  const dependencyScan = runDependencyScan(dependencyRoots);
  const targetEvidence = inspectTargetEvidence();
  const suggestedEnvironment = createSuggestedEnvironment(dependencyRoots, dependencyScan);
  const missingExternalEvidence = createMissingEvidence(dependencyScan, targetEvidence);
  const evidenceIntakeScaffold = createEvidenceIntakeScaffold(suggestedEnvironment, gitHead());
  const discoveryGuidance = createDiscoveryGuidance(dependencyDiscovery);

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
    canNotifyFinalAcceptance: false,
    reason: "该报告只准备外部证据输入，不替代真实 SDK、设备、目标机或启动日志证据。",
    dependencyRoots,
    dependencyRootSources: dependencyDiscovery.sources,
    discoveryLimits: dependencyDiscovery.limits,
    discoveryGuidance,
    suggestedEnvironment,
    dependencyScan,
    webWasmPapiRuntimeEvidence: inspectWebWasmPapiRuntimeEvidence(),
    targetEvidence,
    missingExternalEvidence,
    evidenceIntakeScaffold,
    nextCommands: [
      "npm run preflight:commercial-final-evidence-package",
      "npm run generate:native-runtime-backend-dependencies",
      "npm run validate:native-runtime-backend-dependencies-closed",
      "npm run collect:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence-closed",
      "npm run collect:native-jsc-target-evidence",
      "npm run validate:native-jsc-target-evidence-closed",
      "npm run collect:native-target-platform-evidence",
      "npm run validate:native-target-platform-evidence-closed",
      "npm run validate:commercial-final-evidence-package",
      "npm run validate:commercial-final-closure",
    ],
    generatedFiles: {
      json: relative(outputJsonPath),
      markdown: relative(outputMarkdownPath),
      powershell: relative(outputPowerShellPath),
      nextActionsJson: relative(outputNextActionsJsonPath),
      nextActionsMarkdown: relative(outputNextActionsMarkdownPath),
      nextActionsPowerShell: relative(outputNextActionsPowerShellPath),
    },
  };
}

function discoverDependencyRoots() {
  const manualRoots = splitPaths(process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS || "")
    .map(item => path.resolve(item))
    .filter(item => fs.existsSync(item) && fs.statSync(item).isDirectory());
  const explicitSearchRoots = splitPaths(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS || "")
    .map(item => path.resolve(item))
    .filter(item => fs.existsSync(item) && fs.statSync(item).isDirectory());
  const explicitAutoRoots = splitPaths(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_AUTO_ROOTS || "")
    .map(item => path.resolve(item))
    .filter(item => fs.existsSync(item) && fs.statSync(item).isDirectory());
  const searchRootInputs = dedupeSearchRootInputs(explicitSearchRoots.length > 0
    ? explicitSearchRoots.map(item => ({
      root: item,
      source: "explicit-search-root",
      env: "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS",
    }))
    : explicitAutoRoots.length > 0
      ? explicitAutoRoots.map(item => ({
        root: item,
        source: "explicit-auto-root",
        env: "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_AUTO_ROOTS",
      }))
      : defaultDiscoverySearchRoots().map(item => ({
        root: item,
        source: "default-auto-root",
        env: "",
      })));
  const searchRoots = searchRootInputs.map(item => item.root);
  const limits = {
    searchRoots,
    maxDepth: defaultDiscoveryMaxDepth,
    maxEntries: defaultDiscoveryMaxEntries,
    entriesVisited: 0,
    searchRootReports: [],
    truncated: false,
  };
  const rootSources = [];

  for (const item of manualRoots) {
    rootSources.push({
      root: item,
      source: "manual-env",
      env: "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
      marker: detectDependencyRootMarker(item) || "manual-root",
    });
  }

  rootSources.push(...discoverPuertsBackendRootSources());

  for (const searchRootInput of searchRootInputs) {
    rootSources.push(...discoverDependencyRootSources(searchRootInput, limits));
  }

  const sources = dedupeRootSources(rootSources);
  return {
    roots: sources.map(item => item.root),
    sources,
    limits,
  };
}

function createDiscoveryGuidance(discovery) {
  const truncatedSearchRoots = (discovery.limits.searchRootReports || [])
    .filter(item => item.truncated)
    .map(item => item.root);
  const searchComplete = truncatedSearchRoots.length === 0;
  return {
    searchComplete,
    env: "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS",
    truncatedSearchRoots,
    recommendation: searchComplete
      ? "SDK 自动发现未触达目录预算上限；仍建议在最终验收时显式指定真实 SDK 根目录。"
      : "SDK 自动发现触达目录预算上限，不能证明未搜索到的目录没有 SDK；请设置显式搜索根指向真实 V8/JSC SDK 根目录或其直接父目录。",
  };
}

function defaultDiscoverySearchRoots() {
  const candidates = [
    root,
    path.resolve(root, ".."),
    path.resolve(root, "..", ".."),
    path.resolve(root, "..", "..", ".."),
  ];
  return candidates.filter(item => fs.existsSync(item) && fs.statSync(item).isDirectory());
}

function discoverPuertsBackendRootSources() {
  const source = readPuertsBackendBootstrapSource();
  if (!source) {
    return [];
  }
  return [{
    root: source.backendRoot,
    source: "puerts-backend-v8-bootstrap",
    env: source.env,
    reportPath: source.reportPath,
    marker: "puerts-backend-v8",
  }];
}

function readPuertsBackendBootstrapSource() {
  const candidates = [];
  const explicitReport = String(process.env.JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT || "").trim();
  if (explicitReport) {
    candidates.push({
      reportPath: path.resolve(explicitReport),
      env: "JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT",
    });
  }
  candidates.push({
    reportPath: path.join(root, ".generated-checks", "native-runtime-backend-dependencies", "puerts-v8-backend-bootstrap.json"),
    env: "default-puerts-v8-backend-bootstrap",
  });

  for (const candidate of candidates) {
    const source = readPuertsBackendBootstrapReport(candidate);
    if (source) {
      return source;
    }
  }
  return null;
}

function readPuertsBackendBootstrapReport(candidate) {
  if (!fs.existsSync(candidate.reportPath) || !fs.statSync(candidate.reportPath).isFile()) {
    return null;
  }
  try {
    const report = JSON.parse(fs.readFileSync(candidate.reportPath, "utf8"));
    const backendRoot = path.resolve(String(report.backendRoot || ""));
    if (report.provider !== "puerts-backend-v8" || report.ready !== true || !hasPuertsBackendV8Marker(backendRoot)) {
      return null;
    }
    return {
      backendRoot,
      env: candidate.env,
      reportPath: candidate.reportPath,
    };
  } catch {
    return null;
  }
}

function discoverDependencyRootSources(searchRootInput, limits) {
  const searchRoot = searchRootInput.root;
  const results = [];
  const searchRootLimit = {
    maxEntries: limits.maxEntries,
    entriesVisited: 0,
    truncated: false,
  };
  walkDiscoveryRoot(searchRoot, 0, searchRootInput, limits, searchRootLimit, results);
  limits.entriesVisited += searchRootLimit.entriesVisited;
  limits.truncated = limits.truncated || searchRootLimit.truncated;
  limits.searchRootReports.push({
    root: searchRoot,
    entriesVisited: searchRootLimit.entriesVisited,
    truncated: searchRootLimit.truncated,
  });
  return results;
}

function walkDiscoveryRoot(current, depth, searchRootInput, limits, searchRootLimit, results) {
  const searchRoot = searchRootInput.root;
  if (searchRootLimit.entriesVisited >= searchRootLimit.maxEntries) {
    searchRootLimit.truncated = true;
    return;
  }
  searchRootLimit.entriesVisited += 1;

  const marker = detectDependencyRootMarker(current);
  if (marker) {
    results.push({
      root: current,
      source: path.resolve(current) === path.resolve(searchRoot) ? "search-root" : "auto-discovered",
      env: searchRootInput.env,
      searchRoot,
      searchRootSource: searchRootInput.source,
      marker,
    });
    return;
  }

  if (depth >= limits.maxDepth) {
    return;
  }

  let entries = [];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of sortDiscoveryEntries(entries)) {
    if (!entry.isDirectory() || shouldSkipDiscoveryDirectory(entry.name)) {
      continue;
    }
    walkDiscoveryRoot(path.join(current, entry.name), depth + 1, searchRootInput, limits, searchRootLimit, results);
    if (searchRootLimit.truncated) {
      return;
    }
  }
}

function shouldSkipDiscoveryDirectory(name) {
  return skippedDiscoveryDirectories.has(name) || name.startsWith(".");
}

function sortDiscoveryEntries(entries) {
  return [...entries].sort((left, right) => {
    const priorityDelta = discoveryNamePriority(left.name) - discoveryNamePriority(right.name);
    return priorityDelta || left.name.localeCompare(right.name);
  });
}

function discoveryNamePriority(name) {
  const normalized = String(name || "").toLowerCase();
  if (/cocos-enhance-kit|cocos2d-x|javascriptcore|v8|jsc|external/.test(normalized)) {
    return 0;
  }
  if (/cocos|engine|sdk|third[_-]?party|vendor|native/.test(normalized)) {
    return 1;
  }
  return 2;
}

function detectDependencyRootMarker(candidateRoot) {
  if (hasPuertsBackendV8Marker(candidateRoot)) {
    return "puerts-backend-v8";
  }
  if (hasV8AndroidArm64Marker(candidateRoot)) {
    return "v8-android-arm64";
  }
  if (hasV8WindowsX64Marker(candidateRoot)) {
    return "v8-windows-x64";
  }
  if (hasJavaScriptCoreMarker(candidateRoot)) {
    return "javascriptcore-framework";
  }
  return "";
}

function hasPuertsBackendV8Marker(candidateRoot) {
  return /^v8_\d+\.\d+\.\d+\.\d+$/i.test(path.basename(candidateRoot)) &&
    hasFile(candidateRoot, "Inc", "v8.h") &&
    hasFile(candidateRoot, "Inc", "v8-inspector.h") &&
    (
      hasFile(candidateRoot, "Inc", "libplatform.h") ||
      hasFile(candidateRoot, "Inc", "libplatform", "libplatform.h")
    ) &&
    hasFile(candidateRoot, "Lib", "Win64", "wee8.lib") &&
    hasFile(candidateRoot, "Lib", "Android", "arm64-v8a", "libwee8.a");
}

function hasV8AndroidArm64Marker(candidateRoot) {
  return hasFile(candidateRoot, "android", "arm64-v8a", "include", "v8", "v8.h") &&
    hasFile(candidateRoot, "android", "arm64-v8a", "include", "v8", "libplatform", "libplatform.h") &&
    hasFile(candidateRoot, "android", "arm64-v8a", "v8", "libv8_monolith.a");
}

function hasV8WindowsX64Marker(candidateRoot) {
  return (
    hasFile(candidateRoot, "win64", "include", "v8", "v8.h") ||
    hasFile(candidateRoot, "windows", "x64", "include", "v8", "v8.h") ||
    hasFile(candidateRoot, "x64", "include", "v8", "v8.h")
  ) && (
    hasFile(candidateRoot, "win64", "libs", "v8.dll.lib") ||
    hasFile(candidateRoot, "win64", "v8", "v8.dll.lib") ||
    hasFile(candidateRoot, "windows", "x64", "libs", "v8.dll.lib") ||
    hasFile(candidateRoot, "x64", "libs", "v8.dll.lib") ||
    hasFile(candidateRoot, "win64", "libs", "libv8_monolith.lib") ||
    hasFile(candidateRoot, "windows", "x64", "libs", "libv8_monolith.lib") ||
    hasFile(candidateRoot, "x64", "libs", "libv8_monolith.lib")
  );
}

function hasJavaScriptCoreMarker(candidateRoot) {
  return hasFile(candidateRoot, "JavaScriptCore.framework", "JavaScriptCore") &&
    (
      hasFile(candidateRoot, "JavaScriptCore.framework", "Headers", "JavaScriptCore.h") ||
      hasFile(candidateRoot, "Headers", "JavaScriptCore", "JavaScriptCore.h") ||
      hasFile(candidateRoot, "JavaScriptCore.h")
    ) &&
    (
      hasFile(candidateRoot, "JavaScriptCore.framework", "Headers", "JSContextRef.h") ||
      hasFile(candidateRoot, "Headers", "JavaScriptCore", "JSContextRef.h") ||
      hasFile(candidateRoot, "JSContextRef.h")
    );
}

function hasFile(base, ...parts) {
  const candidate = path.join(base, ...parts);
  return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
}

function dedupeRootSources(sources) {
  const byRoot = new Map();
  for (const item of sources) {
    if (!byRoot.has(item.root)) {
      byRoot.set(item.root, item);
    }
  }
  return Array.from(byRoot.values()).sort((left, right) => left.root.localeCompare(right.root));
}

function dedupeSearchRootInputs(inputs) {
  const byRoot = new Map();
  for (const item of inputs) {
    if (!byRoot.has(item.root)) {
      byRoot.set(item.root, item);
    }
  }
  return Array.from(byRoot.values());
}

function runDependencyScan(dependencyRoots) {
  const dependencyReportDir = path.join(outputDir, "bootstrap-native-runtime-backend-dependencies");
  const scanner = path.join(root, "tools", "native-runtime-backend-dependencies", "scan-native-runtime-backend-dependencies.cjs");
  const result = childProcess.spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: dependencyRoots.join(path.delimiter),
      JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: dependencyReportDir,
    },
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`native_runtime_dependency_scan_failed:${result.status}`);
  }
  return readJson(path.join(dependencyReportDir, "native-runtime-backend-dependencies.json"));
}

function inspectTargetEvidence() {
  const adbDeviceState = inspectAdbDeviceState();
  const androidDeviceDiagnostics = inspectAndroidDeviceDiagnostics(adbDeviceState);
  return {
    v8: {
      windowsRuntimeArtifact: inspectFile(".generated-checks/native-runtime-variant/windows-v8-project/build/windows-embedded-js/jsbradge_runtime.dll"),
      androidRuntimeArtifact: inspectFile(".generated-checks/native-runtime-variant/android-v8-project/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so"),
      androidApk: inspectFile(".generated-checks/native-runtime-variant/android-v8-project/build/android-embedded-js/JsBradge.apk"),
      evidenceReport: inspectEvidenceReport(
        ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json",
        "finalV8TargetEvidenceClosed",
      ),
      androidV8Staging: inspectAndroidV8StagingReport(),
      androidDeviceDiagnostics,
      authorizedAndroidDevices: adbDeviceState.authorizedDevices,
      adbDeviceState: createAndroidV8AdbDeviceState(adbDeviceState, androidDeviceDiagnostics),
    },
    javascriptcore: {
      iosArtifact: inspectFile("godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa"),
      macosArtifact: inspectFile("godot-js-bridge-demo/build/macos-jsc/JsBradge.zip"),
      evidenceReport: inspectEvidenceReport(
        ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json",
        "finalJscTargetEvidenceClosed",
      ),
      targetDiagnostics: inspectTargetDiagnostics(createTargetDiagnosticPaths(
        "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
        ".generated-checks/native-jsc-target-evidence/input",
        ["ios-jsc-target-diagnostics.json", "macos-jsc-target-diagnostics.json"],
      )),
    },
    nativeTarget: {
      iosArtifact: inspectFile("godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa"),
      macosArtifact: inspectFile("godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip"),
      evidenceReport: inspectEvidenceReport(
        ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json",
        "finalNativeTargetEvidenceClosed",
      ),
      targetDiagnostics: inspectTargetDiagnostics(createTargetDiagnosticPaths(
        "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
        ".generated-checks/native-target-platform-evidence/input",
        ["ios-target-diagnostics.json", "macos-target-diagnostics.json"],
      )),
    },
  };
}

function createSuggestedEnvironment(dependencyRoots, dependencyScan) {
  const v8 = dependencyScan.engines?.v8 || {};
  const androidLib = first(v8.requiredTargets?.androidArm64?.libraries);
  const windowsLib = first(v8.requiredTargets?.windowsX64?.libraries);
  const puertsBackend = first(v8.backendPackages || []);
  const androidInclude = findExistingSubdir(dependencyRoots, ["android", "arm64-v8a", "include", "v8"]);
  const windowsInclude = findExistingSubdir(dependencyRoots, ["win64", "include", "v8"])
    || findExistingSubdir(dependencyRoots, ["windows", "x64", "include", "v8"])
    || findExistingSubdir(dependencyRoots, ["x64", "include", "v8"]);

  const intakeRoot = evidenceIntakeRoot();
  const env = {
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: dependencyRoots.join(path.delimiter),
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: path.join(intakeRoot, "native-v8-target-evidence", "input"),
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: path.join(intakeRoot, "native-jsc-target-evidence", "input"),
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: path.join(intakeRoot, "native-target-platform-evidence", "input"),
    DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE: path.join(intakeRoot, "manual", "douyin-renderer-runtime-evidence.json"),
    JSBRADGE_MACOS_JSC_TARGET_RUNNER: String(process.env.JSBRADGE_MACOS_JSC_TARGET_RUNNER || ""),
    JSBRADGE_MACOS_TARGET_RUNNER: String(process.env.JSBRADGE_MACOS_TARGET_RUNNER || ""),
  };

  if (androidInclude || windowsInclude) {
    env.JSBRADGE_V8_INCLUDE_DIR = androidInclude || windowsInclude;
  }
  if (puertsBackend && puertsBackend.provider === "puerts-backend-v8") {
    const puertsBackendRoot = resolveEvidencePath(puertsBackend.root);
    env.JSBRADGE_V8_BACKEND_ROOT = puertsBackendRoot;
    env.JSBRADGE_V8_INCLUDE_DIR = path.join(puertsBackendRoot, "Inc");
    env.JSBRADGE_V8_ANDROID_LIB_DIR = path.join(puertsBackendRoot, "Lib", "Android", "arm64-v8a");
    env.JSBRADGE_V8_WINDOWS_LIB_DIR = path.join(puertsBackendRoot, "Lib", "Win64");
    env.JSBRADGE_V8_LIBS = "wee8";
  } else if (androidLib) {
    env.JSBRADGE_V8_ANDROID_LIB_DIR = path.dirname(resolveEvidencePath(androidLib));
  }
  if (!puertsBackend && windowsLib) {
    env.JSBRADGE_V8_WINDOWS_LIB_DIR = path.dirname(resolveEvidencePath(windowsLib));
  }
  if (!env.JSBRADGE_V8_LIBS && (androidLib || windowsLib)) {
    env.JSBRADGE_V8_LIBS = androidLib ? path.basename(androidLib, ".a").replace(/^lib/, "") : path.basename(windowsLib, ".lib");
  }

  return env;
}

function evidenceIntakeRoot() {
  return process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT
    ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT)
    : path.join(root, ".generated-checks");
}

function createEvidenceIntakeScaffold(suggestedEnvironment, sourceCommit) {
  const intakeRoot = evidenceIntakeRoot();
  const groups = [
    {
      id: "native-runtime-backend-dependencies",
      title: "原生 JS Runtime 后端依赖",
      inputEnv: "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
      directory: path.join(intakeRoot, "native-runtime-backend-dependencies"),
      expectedEvidenceFiles: [],
      commands: [
        "npm run generate:native-runtime-backend-dependencies",
        "npm run validate:native-runtime-backend-dependencies-closed",
      ],
      strictClosureCommand: "npm run validate:native-runtime-backend-dependencies-closed",
      requiredSignals: [
        "V8 dependency: Puerts backend-v8 or explicit SDK with v8.h, v8-inspector.h, libplatform.h or libplatform/libplatform.h",
        "V8 Windows x64 dependency: COFF/PE x64 link library",
        "Puerts backend-v8 temporary dependency: wee8 with provider/sourceUrl/temporaryThirdPartyBackend",
        "V8 Android arm64-v8a dependency: libv8_monolith.a or Puerts libwee8.a ar/ELF arm64",
        "JavaScriptCore 依赖：Apple 系统 framework 链接规则或显式 JavaScriptCore.framework/header 证据",
      ],
      notes: [
        "该组不投递证据 JSON；默认可消费 Puerts backend-v8 引导报告和 Apple 系统 framework 链接规则。",
        "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS 仅用于显式覆盖或补充 SDK 根目录，不是默认必填项。",
        "当前 doctor 发现的依赖根只用于提示，最终闭合仍以 strictClosureCommand 为准。",
      ],
      suggestedValue: suggestedEnvironment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS || "",
    },
    {
      id: "web-wasm-papi-runtime-evidence",
      title: "小游戏 Web/WASM PAPI 运行时证据",
      inputEnv: "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE",
      directory: path.dirname(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE),
      expectedEvidenceFiles: [
        "douyin-console.txt",
        "douyin-console-screenshot.json",
        "douyin-renderer-runtime-evidence.json",
      ],
      commands: [
        "npm run test:wechat-devtools-runtime-log",
        `npm run collect:douyin-renderer-runtime-evidence -- --project godot-js-bridge-demo/build/douyingame --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-output ${quoteCommandArg(path.join(path.dirname(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE), "douyin-console.txt"))} --console-screenshot ${quoteCommandArg(path.join(path.dirname(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE), "douyin-console-screenshot.json"))} --output ${quoteCommandArg(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE)} --check-final`,
        `npm run import:douyin-renderer-runtime-evidence -- --input ${quoteCommandArg(path.join(path.dirname(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE), "douyin-console.txt"))} --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-screenshot ${quoteCommandArg(path.join(path.dirname(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE), "douyin-console-screenshot.json"))} --output ${quoteCommandArg(suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE)} --check-final`,
        "npm run test:douyin-renderer-runtime-evidence-final",
        "npm run test:web-wasm-papi-performance-report",
      ],
      strictClosureCommand: "npm run test:douyin-renderer-runtime-evidence-final",
      requiredSignals: [
        "runtime-observed papi-smoke-passed",
        "dispatcherBackend=web-wasm-cpp",
        "papi.node.get",
        "BasketballController",
        "elapsedMs>=0",
      ],
      notes: [
        "抖音证据必须来自抖音开发者工具或真机真实运行日志，不能用静态包检查、截图、fixture 或旧日志替代。",
        "导入后的 douyin-renderer-runtime-evidence.json 仍必须通过 test:douyin-renderer-runtime-evidence-final 严格闭合。",
      ],
      suggestedValue: suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE || "",
    },
    {
      id: "native-v8-target-evidence",
      title: "V8 目标运行证据",
      inputEnv: "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
      directory: suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR,
      expectedEvidenceFiles: ["windows.json", "android.json"],
      sourceCommitMustMatch: sourceCommit,
      sourceCommitEvidenceFiles: ["windows.json", "android.json"],
      commands: [
        "npm run collect:native-v8-windows-target-evidence",
        "npm run collect:native-v8-android-device-evidence",
        "npm run collect:native-v8-target-evidence",
        "npm run validate:native-v8-target-evidence-closed",
      ],
      strictClosureCommand: "npm run validate:native-v8-target-evidence-closed",
      requiredSignals: [
        "runtimeBackend=v8",
        "runtimeKind=embedded-js",
        "dispatcherBackend=native-cpp",
        "basketball-shoot",
        "BasketballController.onPointerPressed",
        "papiDispatchSmoke.dispatcherBackend=native-cpp",
        "papi.node.get",
        "papiDispatchSmoke.result=ok",
        "Windows targetArchitecture=x64",
        "Android targetArchitecture=arm64-v8a",
        "sourceAudit.collectedBy",
        "sourceAudit.collectorCommand",
        "sourceAudit.collectorCommand starts with node tools/native-v8-target-evidence/collect-evidence.cjs",
        "sourceAudit.artifactSha256",
        "sourceAudit.startupLogSha256",
        "sourceAudit.startupLogBytes",
        "sourceAudit.sourceCommit",
      ],
      notes: [
        "input 顶层只放真实 evidence JSON，例如 windows.json 和 android.json。",
        "脚手架 manifest 放在 _intake 子目录，避免被 validate-evidence 当作真实证据读取。",
      ],
      suggestedValue: suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR || "",
    },
    {
      id: "native-jsc-target-evidence",
      title: "JavaScriptCore 目标运行证据",
      inputEnv: "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
      directory: suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR,
      expectedEvidenceFiles: ["ios.json", "macos.json"],
      sourceCommitMustMatch: sourceCommit,
      sourceCommitEvidenceFiles: ["ios.json", "macos.json"],
      commands: [
        "npm run collect:native-jsc-ios-target-evidence",
        "npm run collect:native-jsc-macos-target-evidence",
        "npm run collect:native-jsc-target-evidence",
        "npm run validate:native-jsc-target-evidence-closed",
      ],
      strictClosureCommand: "npm run validate:native-jsc-target-evidence-closed",
      requiredSignals: [
        "runtimeBackend=javascriptcore",
        "runtimeKind=embedded-js",
        "dispatcherBackend=native-cpp",
        "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
        "basketball-shoot",
        "BasketballController.onPointerPressed",
        "PAPI dispatch smoke",
        "papi.node.get",
        "papiDispatchSmoke.dispatcherBackend=native-cpp",
        "iOS targetArchitecture=arm64",
        "macOS targetArchitecture=universal",
        "sourceAudit.collectedBy",
        "sourceAudit.collectorCommand",
        "sourceAudit.collectorCommand starts with node tools/native-jsc-target-evidence/collect-evidence.cjs",
        "sourceAudit.artifactSha256",
        "sourceAudit.startupLogSha256",
        "sourceAudit.startupLogBytes",
        "sourceAudit.sourceCommit",
      ],
      notes: [
        "必须来自真实 iOS 设备和 macOS 目标机启动记录。",
        "不能用 quickjs-ng 或其它后端日志替代 JavaScriptCore 证据。",
      ],
      suggestedValue: suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR || "",
    },
    {
      id: "native-target-platform-evidence",
      title: "iOS/macOS 原生目标平台证据",
      inputEnv: "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
      directory: suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR,
      expectedEvidenceFiles: ["ios.json", "macos.json"],
      sourceCommitMustMatch: sourceCommit,
      sourceCommitEvidenceFiles: ["ios.json", "macos.json"],
      commands: [
        "npm run collect:native-target-ios-evidence",
        "npm run collect:native-target-macos-evidence",
        "npm run collect:native-target-platform-evidence",
        "npm run validate:native-target-platform-evidence-closed",
      ],
      strictClosureCommand: "npm run validate:native-target-platform-evidence-closed",
      requiredSignals: [
        "runtimeBackend=quickjs-ng",
        "runtimeKind=embedded-js",
        "dispatcherBackend=native-cpp",
        "JSBRADGE_MACOS_TARGET_RUNNER",
        "basketball-shoot",
        "BasketballController.onPointerPressed",
        "PAPI dispatch smoke",
        "papi.node.get",
        "papiDispatchSmoke.dispatcherBackend=native-cpp",
        "iOS targetArchitecture=arm64",
        "macOS targetArchitecture=universal",
        "sourceAudit.collectedBy",
        "sourceAudit.collectorCommand",
        "sourceAudit.collectorCommand starts with node tools/native-target-platform-evidence/collect-evidence.cjs",
        "sourceAudit.artifactSha256",
        "sourceAudit.startupLogSha256",
        "sourceAudit.startupLogBytes",
        "sourceAudit.sourceCommit",
      ],
      notes: [
        "必须来自真实 iOS 目标设备或 macOS 目标机启动记录。",
        "不得用 headless、模板导出或静态文件检查替代目标运行证据。",
      ],
      suggestedValue: suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR || "",
    },
  ].map(group => ({
    ...group,
    readmePath: path.join(group.directory, "README.md"),
    manifestPath: path.join(group.directory, "_intake", "evidence-intake-manifest.json"),
  }));

  return {
    root: intakeRoot,
    groups,
  };
}

function createMissingEvidence(dependencyScan, targetEvidence) {
  const missing = [];
  const v8 = dependencyScan.engines?.v8;
  if (v8?.requiredTargets?.windowsX64?.dependencyStatus !== "present") {
    missing.push("V8 Windows x64 SDK：需要 v8.h、libplatform.h 和 Windows x64 COFF/PE 可链接库。");
  }
  if (v8?.requiredTargets?.androidArm64?.dependencyStatus !== "present") {
    missing.push("V8 Android arm64-v8a SDK：需要 arm64-v8a 的 libv8_monolith.a。");
  }
  if (dependencyScan.engines?.javascriptcore?.commercialDependencyReady !== true) {
    missing.push("JavaScriptCore 依赖：需要 Apple 系统 framework 链接规则，或显式 JavaScriptCore.framework、JavaScriptCore.h、JSContextRef.h 和 x64+arm64 Mach-O framework binary。");
  }
  if (targetEvidence.v8.evidenceReport.finalClosed !== true && !targetEvidence.v8.windowsRuntimeArtifact.exists) {
    missing.push(`V8 Windows target evidence：缺少 Windows V8 runtime artifact、runtimeBackend=v8、dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke；${papiDispatchSmokeRequirement}。`);
  }
  const androidV8DeviceBlocker = describeAndroidV8DeviceBlocker(targetEvidence.v8.androidDeviceDiagnostics);
  if (
    targetEvidence.v8.evidenceReport.finalClosed !== true
    && (!targetEvidence.v8.androidRuntimeArtifact.exists || !targetEvidence.v8.androidApk.exists || targetEvidence.v8.authorizedAndroidDevices.length === 0 || androidV8DeviceBlocker)
  ) {
    missing.push(`Android V8 target evidence：需要 Android V8 APK、runtime artifact、授权设备、dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke 日志；${papiDispatchSmokeRequirement}。`);
  }
  if (targetEvidence.v8.evidenceReport.finalClosed !== true && androidV8DeviceBlocker) {
    missing.push(`Android V8 target evidence：当前授权设备不合格：${androidV8DeviceBlocker}。`);
  }
  if (targetEvidence.javascriptcore.evidenceReport.finalClosed !== true && (!targetEvidence.javascriptcore.iosArtifact.exists || !targetEvidence.javascriptcore.macosArtifact.exists)) {
    missing.push(`JavaScriptCore target evidence：需要 iOS/macOS JSC 构建产物、runtimeBackend=javascriptcore、dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke；${papiDispatchSmokeRequirement}。`);
  }
  if (targetEvidence.nativeTarget.evidenceReport.finalClosed !== true && (!targetEvidence.nativeTarget.iosArtifact.exists || !targetEvidence.nativeTarget.macosArtifact.exists)) {
    missing.push(`iOS/macOS native target evidence：需要默认 quickjs-ng 的 iOS/macOS 产物、目标运行日志、TS dispatch smoke 和 PAPI dispatch smoke；${papiDispatchSmokeRequirement}。`);
  }
  return unique(missing);
}

function createNextActions(report) {
  const currentScopeClosed = isCurrentFinalScopeClosed(report);
  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
    canNotifyFinalAcceptance: currentScopeClosed,
    claimBoundary: currentScopeClosed
      ? "当前范围最终商业级证据已闭合，可以通知最终验收；iOS/macOS 与 JavaScriptCore 作为后续扩展证据，不纳入本轮最终商业级验证范围。"
      : "当前范围阻断项闭合前不能通知最终验收；该计划只给出下一步执行路径，不替代真实 SDK、设备、目标机或启动日志证据。",
    suggestedEnvironment: report.suggestedEnvironment,
    generatedFiles: {
      json: relative(outputNextActionsJsonPath),
      markdown: relative(outputNextActionsMarkdownPath),
      powershell: relative(outputNextActionsPowerShellPath),
    },
    groups: [
      createDependencyNextActionGroup(report),
      createWebWasmRuntimeEvidenceNextActionGroup(report),
      createV8NextActionGroup(report),
      createAndroidV8TargetEvidenceRunnerNextActionGroup(report),
      createAppleTargetEvidenceRunnerNextActionGroup(),
      createJscNextActionGroup(report),
      createNativeTargetNextActionGroup(report),
      createFinalClosureNextActionGroup(currentScopeClosed),
    ],
  };
}

function isCurrentFinalScopeClosed(report) {
  return report.dependencyScan.finalCommercialDependencyClosed === true &&
    report.webWasmPapiRuntimeEvidence.runtimeObservationClosed === true &&
    report.targetEvidence.v8.evidenceReport.finalClosed === true;
}

function createDependencyNextActionGroup(report) {
  const group = findScaffoldGroup(report, "native-runtime-backend-dependencies");
  return {
    id: "native-runtime-backend-dependencies",
    title: "原生 JS Runtime 后端依赖",
    status: report.dependencyScan.finalCommercialDependencyClosed ? "closed" : "external-evidence-required",
    missingEvidence: report.missingExternalEvidence.filter(item => /SDK|V8 Windows x64|V8 Android arm64-v8a|JavaScriptCore/.test(item) && !/target evidence/.test(item)),
    requiredSignals: group?.requiredSignals || [],
    steps: [
      ...createDependencyManualEvidenceSteps(report),
      createRunCommandStep("npm run bootstrap:puerts-v8-backend", "按 Puerts backend-v8 固定包路线准备 V8 依赖；业务项目不需要手工传 v8_include_dir/v8_lib_dir。"),
      createSetEnvStep("JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS", report.suggestedEnvironment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS || "", "可选：指向额外 V8/JSC SDK 根目录；默认优先使用 Puerts backend-v8 引导和 Apple 系统 framework 链接规则。"),
      createRunCommandStep("npm run generate:native-runtime-backend-dependencies", "重新扫描 V8/JSC 依赖。"),
      createRunCommandStep("npm run validate:native-runtime-backend-dependencies-closed", "严格验证 V8 Windows x64、V8 Android arm64-v8a 和 JavaScriptCore system framework 依赖均已闭合。"),
    ],
  };
}

function createDependencyManualEvidenceSteps(report) {
  const steps = [];
  const dependencyClosed = report.dependencyScan.finalCommercialDependencyClosed === true;
  if (!dependencyClosed && report.discoveryGuidance && report.discoveryGuidance.searchComplete === false) {
    steps.push(createManualEvidenceStep(
      `${report.discoveryGuidance.recommendation} 环境变量：${report.discoveryGuidance.env}。被截断搜索根：${report.discoveryGuidance.truncatedSearchRoots.join(", ")}。`
    ));
  }
  if (!dependencyClosed && report.dependencyScan.engines?.v8?.requiredTargets?.windowsX64?.dependencyStatus !== "present") {
    steps.push(createManualEvidenceStep("提供 V8 Windows x64 SDK：必须包含 v8.h、libplatform.h 和 Windows x64 COFF/PE 可链接库，不能使用 win32/x86 V8 库替代。"));
  }
  if (!dependencyClosed && report.dependencyScan.engines?.v8?.requiredTargets?.androidArm64?.dependencyStatus !== "present") {
    steps.push(createManualEvidenceStep("提供 V8 Android arm64-v8a SDK：必须包含 arm64-v8a ar/ELF libv8_monolith.a。"));
  }
  if (!dependencyClosed && report.dependencyScan.engines?.javascriptcore?.commercialDependencyReady !== true) {
    steps.push(createManualEvidenceStep("提供 JavaScriptCore 依赖证据：优先使用 Apple 系统 framework 链接规则；若使用显式 SDK，则必须包含 JavaScriptCore.framework、JavaScriptCore.h、JSContextRef.h 和 x64+arm64 Mach-O framework binary。"));
  }
  return steps;
}

function createWebWasmRuntimeEvidenceNextActionGroup(report) {
  const group = findScaffoldGroup(report, "web-wasm-papi-runtime-evidence");
  const evidence = inspectWebWasmPapiRuntimeEvidence();
  const closed = evidence.runtimeObservationClosed === true;
  const evidenceFile = report.suggestedEnvironment.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE || "";
  const evidenceDir = evidenceFile ? path.dirname(evidenceFile) : path.join(evidenceIntakeRoot(), "manual");
  const douyinConsolePath = path.join(evidenceDir, "douyin-console.txt");
  const douyinScreenshotPath = path.join(evidenceDir, "douyin-console-screenshot.json");
  const collectCommand = `npm run collect:douyin-renderer-runtime-evidence -- --project godot-js-bridge-demo/build/douyingame --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-output ${quoteCommandArg(douyinConsolePath)} --console-screenshot ${quoteCommandArg(douyinScreenshotPath)} --output ${quoteCommandArg(evidenceFile)} --check-final`;
  const importCommand = `npm run import:douyin-renderer-runtime-evidence -- --input ${quoteCommandArg(douyinConsolePath)} --manifest godot-js-bridge-demo/build/douyingame/jsbradge.package.json --console-screenshot ${quoteCommandArg(douyinScreenshotPath)} --output ${quoteCommandArg(evidenceFile)} --check-final`;
  return {
    id: "web-wasm-papi-runtime-evidence",
    title: "小游戏 Web/WASM PAPI 运行时证据",
    status: closed ? "closed" : "external-evidence-required",
    missingEvidence: closed ? [] : createWebWasmRuntimeMissingEvidence(evidence),
    requiredSignals: group?.requiredSignals || [],
    steps: closed ? [
      createClosedStep("微信/抖音 Web/WASM PAPI runtime-observed 样本已闭合；后续只需在最终验收前复验严格闭合命令。"),
      createRunCommandStep("npm run test:douyin-renderer-runtime-evidence-final", "复验抖音 renderer runtime evidence。"),
      createRunCommandStep("npm run test:web-wasm-papi-performance-report", "复验微信/抖音 web-wasm-cpp PAPI runtime observation。"),
    ] : [
      createSetEnvStep("DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE", evidenceFile, "指向导入后的抖音 renderer runtime evidence JSON。"),
      createPrepareDirectoryStep(evidenceDir, "准备抖音 runtime evidence 手工投递目录。"),
      createRunCommandStep(collectCommand, "优先通过官方 tt-minigame-ide-cli 打开抖音小游戏包，并通过 DevTools Protocol 采集真实 [JsBradge] console 后导入 evidence。"),
      createManualEvidenceStep("从抖音开发者工具或真机 console 导出 douyin-console.txt；必须包含 runtime-observed papi-smoke-passed、dispatcherBackend=web-wasm-cpp、papi.node.get、BasketballController 和 elapsedMs>=0。"),
      createManualEvidenceStep("保存 douyin-console-screenshot.json；视觉截图只能作为辅助证据，不能替代包含 papi-smoke-passed 的真实 runtime 日志。"),
      createRunCommandStep(importCommand, "导入抖音真实 runtime 日志并启用 --check-final，拒绝静态包检查、截图、fixture 或旧日志冒充。"),
      createRunCommandStep("npm run test:douyin-renderer-runtime-evidence-final", "严格验证抖音 renderer runtime evidence。"),
      createRunCommandStep("npm run test:web-wasm-papi-performance-report", "重新生成并验证微信/抖音 web-wasm-cpp PAPI 性能报告。"),
    ],
  };
}

function createWebWasmRuntimeMissingEvidence(evidence) {
  if (Array.isArray(evidence.missingRuntimeObservationPlatforms) && evidence.missingRuntimeObservationPlatforms.length > 0) {
    return evidence.missingRuntimeObservationPlatforms.map(platform =>
      `${platform} runtime-observed papi-smoke-passed：必须证明 dispatcherBackend=web-wasm-cpp、papi.node.get、BasketballController、elapsedMs>=0。`
    );
  }
  return [
    "抖音 runtime-observed papi-smoke-passed：必须证明 dispatcherBackend=web-wasm-cpp、papi.node.get、BasketballController、elapsedMs>=0。",
  ];
}

function createV8NextActionGroup(report) {
  const group = findScaffoldGroup(report, "native-v8-target-evidence");
  const closed = report.targetEvidence.v8.evidenceReport.finalClosed === true;
  return {
    id: "native-v8-target-evidence",
    title: "V8 目标运行证据",
    status: closed ? "closed" : "external-evidence-required",
    missingEvidence: closed ? [] : report.missingExternalEvidence.filter(item => /V8/.test(item)),
    requiredSignals: group?.requiredSignals || [],
    androidDeviceDiagnostics: closed ? null : report.targetEvidence.v8.androidDeviceDiagnostics || {},
    steps: closed ? [
      createClosedStep("V8 Windows/Android 目标运行证据已由 native-v8-target-evidence-report.json 闭合；后续只需在最终验收前复验严格闭合命令。"),
      createRunCommandStep("npm run validate:native-v8-target-evidence-closed", "复验 Windows/Android V8 target evidence。"),
    ] : [
      createSetEnvStep("JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR", report.suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR || "", "指向 V8 target evidence 投递目录。"),
      createPrepareDirectoryStep(report.suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR || "", "准备 V8 target evidence 投递目录。"),
      createManualEvidenceStep("投递 windows.json：必须来自 Windows x64 V8 target 启动，包含 runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、Windows targetArchitecture=x64。"),
      createManualEvidenceStep("投递 android.json：必须来自授权 Android 设备上的 V8 target 启动，包含 runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、Android targetArchitecture=arm64-v8a。"),
      createManualEvidenceStep(createAndroidV8AdbManualEvidence(report.targetEvidence.v8)),
      createRunCommandStep("npm run collect:native-v8-windows-target-evidence", "采集或整理 Windows V8 target evidence。"),
      createRunCommandStep("npm run collect:native-v8-android-device-evidence", "采集授权 Android 设备上的 V8 target evidence。"),
      createRunCommandStep("npm run collect:native-v8-target-evidence", "合并 V8 target evidence。"),
      createRunCommandStep("npm run validate:native-v8-target-evidence-closed", "严格验证 Windows/Android V8 target evidence。"),
    ],
  };
}

function createAndroidV8AdbManualEvidence(v8Evidence) {
  const adbState = v8Evidence.adbDeviceState || {};
  const diagnostics = v8Evidence.androidDeviceDiagnostics || {};
  if (diagnostics.reason === "android_v8_target_requires_arm64_runtime_abi") {
    const deviceAbi = diagnostics.deviceAbi || {};
    return [
      `Android adb 状态：${adbState.status || "-"}`,
      "当前授权目标环境缺少 Android V8 所需的 arm64-v8a runtime ABI",
      `serial=${diagnostics.serial || "-"}`,
      `required runtime ABI=${diagnostics.requiredPrimaryAbi || "arm64-v8a"}`,
      `primaryAbi=${deviceAbi.primaryAbi || "-"}`,
      `abiList=${deviceAbi.abiList || "-"}`,
      `nativeBridge=${deviceAbi.nativeBridge || ""}`,
      "请换 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a 的设备/模拟器后再运行 collect:native-v8-android-device-evidence",
    ].join("；");
  }
  return `Android adb 状态：${adbState.status || "-"}；${adbState.recommendation || "请连接 Android V8 目标设备或 abiList 包含 arm64-v8a 的模拟器后重新采集。"}`;
}

function createAndroidV8AdbDeviceState(adbDeviceState, diagnostics) {
  if (diagnostics?.reason !== "android_v8_target_requires_arm64_runtime_abi") {
    return adbDeviceState;
  }
  const deviceAbi = diagnostics.deviceAbi || {};
  return {
    ...adbDeviceState,
    recommendation: [
      "当前授权目标环境缺少 Android V8 所需的 arm64-v8a runtime ABI",
      `requiredPrimaryAbi=${diagnostics.requiredPrimaryAbi || "arm64-v8a"}`,
      `primaryAbi=${deviceAbi.primaryAbi || "-"}`,
      `abiList=${deviceAbi.abiList || "-"}`,
      `nativeBridge=${deviceAbi.nativeBridge || ""}`,
      "请换 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a 的设备/模拟器后重新采集",
    ].join("；"),
  };
}

function createAndroidV8TargetEvidenceRunnerNextActionGroup(report) {
  const closed = report.targetEvidence.v8.evidenceReport.finalClosed === true;
  return {
    id: "android-v8-target-evidence-runner",
    title: "Android V8 目标证据执行器",
    status: closed ? "closed" : "external-evidence-required",
    missingEvidence: closed ? [] : [
      "Android V8 目标设备或模拟器上的 V8 target 启动证据",
      "Android V8 目标环境执行 android-v8-target-evidence-runner.ps1 后生成或更新的 android.json",
    ],
    requiredSignals: [
      "JSBRADGE_ANDROID_V8_SERIAL",
      "ro.product.cpu.abi=arm64-v8a",
      "or ro.product.cpu.abilist contains arm64-v8a",
      "runtimeBackend=v8",
      "runtimeKind=embedded-js",
      "dispatcherBackend=native-cpp",
      "basketball-shoot",
      "BasketballController.onPointerPressed",
      "papiDispatchSmoke.dispatcherBackend=native-cpp",
      "papi.node.get",
      "papiDispatchSmoke.result=ok",
      "apkRuntimeEntry.matchesRuntimeArtifact=true",
    ],
    androidDeviceDiagnostics: closed ? null : report.targetEvidence.v8.androidDeviceDiagnostics || {},
    steps: closed ? [
      createClosedStep("Android V8 目标证据已由 native-v8-target-evidence-report.json 闭合；后续只需在最终验收前复验严格闭合命令。"),
      createRunCommandStep("npm run validate:native-v8-target-evidence-closed", "复验 Android V8 target evidence。"),
    ] : [
      createRunCommandStep("npm run generate:commercial-final-android-v8-target-runner", "生成 Android V8 目标证据执行器，产物为 android-v8-target-evidence-runner.json、android-v8-target-evidence-runner.md、android-v8-target-evidence-runner.ps1 和 android-v8-target-evidence-runner.env.example.ps1。"),
      createRunCommandStep("npm run test:commercial-final-android-v8-target-runner", "校验 Android V8 目标证据执行器结构、中文说明、ABI 预检、禁止回退信号和命令顺序。"),
      createRunCommandStep("npm run generate:commercial-final-android-v8-evidence-transfer", "生成 Android V8 目标证据交接包，产物为 android-v8-target-evidence-transfer 目录、manifest、README 和 hash 清单。"),
      createRunCommandStep("npm run test:commercial-final-android-v8-evidence-transfer", "校验 Android V8 目标证据交接包结构、中文说明、真机/模拟器目标边界、证据回传目录和 Windows 复验命令。"),
      createManualEvidenceStep("按 android-v8-target-evidence-runner.env.example.ps1 设置 JSBRADGE_ANDROID_V8_SERIAL；该目标环境必须满足 ro.product.cpu.abi=arm64-v8a，或 ro.product.cpu.abilist 包含 arm64-v8a。"),
      createManualEvidenceStep("先执行 `powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1 -PreflightOnly`；预检模式只检查命令、工作区、环境变量、ADB 设备 ABI 和 native bridge，不执行证据采集。"),
      createManualEvidenceStep("在 Android V8 目标环境执行 `powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1`；目标可以是真机，也可以是 abiList 包含 arm64-v8a 的模拟器。该步骤必须生成或更新 Android V8 evidence JSON，并证明 APK 真实运行、runtimeBackend=v8、dispatcherBackend=native-cpp、TS dispatch smoke 与 PAPI dispatch smoke。"),
      createManualEvidenceStep("如通过 android-v8-target-evidence-transfer 目录在外部机器采集证据，执行完成后必须把 `.generated-checks/native-v8-target-evidence/input` 原样带回 Windows 工作区，并依次运行 `npm run validate:native-v8-target-evidence`、`npm run validate:commercial-final-evidence-package`、`npm run validate:commercial-final-closure` 和 `npm run test:commercial-final-current-state`。"),
    ],
  };
}

function createAppleTargetEvidenceRunnerNextActionGroup() {
  return {
    id: "apple-target-evidence-runner",
    title: "Apple 目标证据执行器",
    status: "external-evidence-required",
    missingEvidence: [
      "iOS/macOS JavaScriptCore 与默认 QuickJS-ng 真实目标启动证据",
      "Apple 目标环境执行 apple-target-evidence-runner.sh 后生成的 evidence JSON",
    ],
    requiredSignals: [
      "JSBRADGE_APPLE_IOS_DEVICE_MODEL",
      "JSBRADGE_APPLE_IOS_OS_VERSION",
      "JSBRADGE_APPLE_MACOS_DEVICE_MODEL",
      "JSBRADGE_APPLE_MACOS_OS_VERSION",
      "JSBRADGE_APPLE_RUNNER",
      "JSBRADGE_IOS_JSC_TARGET_RUNNER",
      "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
      "JSBRADGE_IOS_TARGET_RUNNER",
      "JSBRADGE_MACOS_TARGET_RUNNER",
      "干净工作区",
      "JSBRADGE_SOURCE_COMMIT",
      "dispatcherBackend=native-cpp",
      "papi.node.get",
      "papiDispatchSmoke.result=ok",
    ],
    targetDiagnostics: [],
    steps: [
      createRunCommandStep("npm run generate:commercial-final-apple-target-runner", "生成 Apple 目标证据执行器，产物为 apple-target-evidence-runner.json、apple-target-evidence-runner.md 和 apple-target-evidence-runner.sh。"),
      createRunCommandStep("npm run test:commercial-final-apple-target-runner", "校验 Apple 目标证据执行器结构、中文说明、禁止回退信号和命令顺序。"),
      createRunCommandStep("npm run generate:commercial-final-apple-evidence-transfer", "生成 Apple 目标证据交接包，产物为 apple-target-evidence-transfer 目录、manifest、README 和 hash 清单。"),
      createRunCommandStep("npm run test:commercial-final-apple-evidence-transfer", "校验 Apple 目标证据交接包结构、中文说明、真实 Apple 目标环境边界、证据回传目录和 Windows 复验命令。"),
      createManualEvidenceStep("在真实 Apple 目标环境先执行 `bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh --preflight-only`；预检模式只检查命令、工作区和环境变量，不要求构建产物已存在，不执行导出或证据采集。"),
      createManualEvidenceStep("在真实 Apple 目标环境按 `apple-target-evidence-runner.env.example` 设置 JSBRADGE_APPLE_*、JSBRADGE_IOS_*_TARGET_RUNNER、JSBRADGE_MACOS_*_TARGET_RUNNER 后执行 `bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh`；该步骤必须生成 iOS/macOS JSC 与默认 QuickJS-ng evidence JSON，不能由 Windows 静态扫描或默认 macos-inspect 路径替代。"),
      createManualEvidenceStep("如通过 apple-target-evidence-transfer 目录在外部 Apple 目标机器采集证据，执行完成后必须把 `.generated-checks/native-jsc-target-evidence/input` 和 `.generated-checks/native-target-platform-evidence/input` 原样带回 Windows 工作区，并依次运行 `npm run validate:native-jsc-target-evidence`、`npm run validate:native-target-platform-evidence`、`npm run validate:commercial-final-evidence-package`、`npm run validate:commercial-final-closure` 和 `npm run test:commercial-final-current-state`。"),
    ],
  };
}

function createJscNextActionGroup(report) {
  const group = findScaffoldGroup(report, "native-jsc-target-evidence");
  return {
    id: "native-jsc-target-evidence",
    title: "JavaScriptCore 目标运行证据",
    status: "external-evidence-required",
    missingEvidence: report.missingExternalEvidence.filter(item => /JavaScriptCore|JSC/.test(item)),
    requiredSignals: group?.requiredSignals || [],
    targetDiagnostics: report.targetEvidence.javascriptcore.targetDiagnostics || [],
    steps: [
      createSetEnvStep("JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR", report.suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR || "", "指向 JavaScriptCore target evidence 投递目录。"),
      createSetEnvStep("JSBRADGE_MACOS_JSC_TARGET_RUNNER", report.suggestedEnvironment.JSBRADGE_MACOS_JSC_TARGET_RUNNER || "", macosJscTargetRunnerRequirement),
      createPrepareDirectoryStep(report.suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR || "", "准备 JavaScriptCore target evidence 投递目录。"),
      createManualEvidenceStep("投递 ios.json：必须来自 iOS 真机 JavaScriptCore target 启动，包含 runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、iOS targetArchitecture=arm64。"),
      createManualEvidenceStep(`投递 macos.json：必须来自 macOS 目标机器 JavaScriptCore target 启动，包含 runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、macOS targetArchitecture=universal；${macosJscTargetRunnerRequirement}。`),
      createRunCommandStep("npm run collect:native-jsc-ios-target-evidence", "采集或整理 iOS JavaScriptCore target evidence。"),
      createRunCommandStep("npm run collect:native-jsc-macos-target-evidence", "采集或整理 macOS JavaScriptCore target evidence。"),
      createRunCommandStep("npm run collect:native-jsc-target-evidence", "合并 JavaScriptCore target evidence。"),
      createRunCommandStep("npm run validate:native-jsc-target-evidence-closed", "严格验证 iOS/macOS JavaScriptCore target evidence。"),
    ],
  };
}

function createNativeTargetNextActionGroup(report) {
  const group = findScaffoldGroup(report, "native-target-platform-evidence");
  return {
    id: "native-target-platform-evidence",
    title: "iOS/macOS 原生目标平台证据",
    status: "external-evidence-required",
    missingEvidence: report.missingExternalEvidence.filter(item => /iOS\/macOS native|quickjs-ng/.test(item)),
    requiredSignals: group?.requiredSignals || [],
    targetDiagnostics: report.targetEvidence.nativeTarget.targetDiagnostics || [],
    steps: [
      createSetEnvStep("JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR", report.suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR || "", "指向 iOS/macOS 原生目标平台 evidence 投递目录。"),
      createSetEnvStep("JSBRADGE_MACOS_TARGET_RUNNER", report.suggestedEnvironment.JSBRADGE_MACOS_TARGET_RUNNER || "", macosNativeTargetRunnerRequirement),
      createPrepareDirectoryStep(report.suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR || "", "准备 iOS/macOS 原生目标平台 evidence 投递目录。"),
      createManualEvidenceStep("投递 ios.json：必须来自 iOS 真机 quickjs-ng target 启动，包含 runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、iOS targetArchitecture=arm64。"),
      createManualEvidenceStep(`投递 macos.json：必须来自 macOS 目标机器 quickjs-ng target 启动，包含 runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-cpp、basketball-shoot、BasketballController.onPointerPressed、papiDispatchSmoke.dispatcherBackend=native-cpp、papi.node.get、macOS targetArchitecture=universal；${macosNativeTargetRunnerRequirement}。`),
      createRunCommandStep("npm run collect:native-target-ios-evidence", "采集或整理 iOS 原生目标平台 evidence。"),
      createRunCommandStep("npm run collect:native-target-macos-evidence", "采集或整理 macOS 原生目标平台 evidence。"),
      createRunCommandStep("npm run collect:native-target-platform-evidence", "合并 iOS/macOS 原生目标平台 evidence。"),
      createRunCommandStep("npm run validate:native-target-platform-evidence-closed", "严格验证 iOS/macOS 原生目标平台 evidence。"),
    ],
  };
}

function createFinalClosureNextActionGroup(currentScopeClosed = false) {
  return {
    id: "final-commercial-closure",
    title: "最终商业闭合门禁",
    status: currentScopeClosed ? "closed-current-final-scope" : "blocked-until-current-scope-evidence-closed",
    missingEvidence: [],
    requiredSignals: [
      "npm run validate:commercial-final-evidence-package 通过",
      "npm run validate:commercial-final-closure 通过",
      "npm run test:commercial-final-current-state 绑定当前干净提交",
    ],
    steps: [
      createRunCommandStep("npm run doctor:commercial-final-evidence", "刷新最终证据 doctor、投递脚手架和下一步执行计划。"),
      createRunCommandStep("npm run preflight:commercial-final-evidence-package", "预检最终证据输入路径和投递目录。"),
      createRunCommandStep("npm run validate:commercial-final-evidence-package", "严格验证最终证据包。"),
      createRunCommandStep("npm run validate:commercial-final-closure", "严格验证最终商业闭合声明。"),
      createRunCommandStep("npm run test:commercial-final-current-state", "确认报告与当前干净提交一致。"),
    ],
  };
}

function createSetEnvStep(name, value, description) {
  return {
    kind: "set-env",
    name,
    value,
    description,
  };
}

function createPrepareDirectoryStep(directory, description) {
  return {
    kind: "prepare-directory",
    directory,
    description,
  };
}

function createManualEvidenceStep(description) {
  return {
    kind: "manual-evidence",
    description,
  };
}

function createClosedStep(description) {
  return {
    kind: "closed",
    description,
  };
}

function createRunCommandStep(command, description) {
  return {
    kind: "run-command",
    command,
    description,
  };
}

function findScaffoldGroup(report, id) {
  return report.evidenceIntakeScaffold.groups.find(group => group.id === id);
}

function inspectWebWasmPapiRuntimeEvidence() {
  const relativePath = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json";
  const file = inspectFile(relativePath);
  if (!file.exists) {
    return {
      ...file,
      runtimeObservationClosed: false,
      missingRuntimeObservationPlatforms: ["wechat", "douyin"],
      reason: "missing-report",
    };
  }
  try {
    const report = readJson(resolveInputPath(relativePath));
    const platforms = {
      wechat: report.platforms?.wechat || {},
      douyin: report.platforms?.douyin || {},
    };
    const missingRuntimeObservationPlatforms = Object.entries(platforms)
      .filter(([, platform]) => platform.metrics?.elapsedMsObserved !== true)
      .map(([platform]) => platform);
    return {
      ...file,
      runtimeObservationClosed: missingRuntimeObservationPlatforms.length === 0,
      missingRuntimeObservationPlatforms,
      dispatcherBackend: String(report.dispatcherBackend || ""),
      wechatElapsedMsObserved: platforms.wechat.metrics?.elapsedMsObserved === true,
      douyinElapsedMsObserved: platforms.douyin.metrics?.elapsedMsObserved === true,
    };
  } catch (error) {
    return {
      ...file,
      runtimeObservationClosed: false,
      missingRuntimeObservationPlatforms: ["wechat", "douyin"],
      reason: `invalid-report:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function inspectAdbDeviceState() {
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

function renderMarkdown(report) {
  return [
    "# 最终商业证据准备报告",
    "",
    "> 本报告只负责准备最终证据输入，不会把缺失的 SDK、设备、目标机或启动日志伪造成闭合证据。",
    "",
    `- 能否通知最终验收：${report.canNotifyFinalAcceptance ? "可以" : "不能通知最终验收"}`,
    `- 依赖根目录：${report.dependencyRoots.length > 0 ? report.dependencyRoots.map(item => `\`${item}\``).join("；") : "未发现"}`,
    `- SDK 自动发现边界：深度 ${report.discoveryLimits.maxDepth}，每个搜索根最多 ${report.discoveryLimits.maxEntries} 个目录，本次合计访问 ${report.discoveryLimits.entriesVisited} 个目录${report.discoveryLimits.truncated ? "，至少一个搜索根已达到上限" : ""}`,
    `- SDK 搜索是否完整：${report.discoveryGuidance.searchComplete ? "是" : "否"}`,
    `- SDK 搜索建议：${report.discoveryGuidance.recommendation}`,
    "",
    "## 依赖根来源",
    "",
    ...(report.dependencyRootSources.length > 0
      ? report.dependencyRootSources.map(item => {
        const parts = [
          `- \`${item.root}\``,
          `来源：${item.source}`,
          `标记：${item.marker}`,
        ];
        if (item.searchRoot) parts.push(`搜索根：\`${item.searchRoot}\``);
        if (item.env) parts.push(`环境变量：\`${item.env}\``);
        return parts.join("；");
      })
      : ["- 未发现可用 V8/JSC SDK 根目录。"]),
    "",
    "## 建议环境变量",
    "",
    ...Object.entries(report.suggestedEnvironment).map(([name, value]) => `- \`${name}\` = \`${value}\``),
    "",
    "## 证据投递脚手架",
    "",
    ...report.evidenceIntakeScaffold.groups.map(group =>
      `- \`${group.id}\`：\`${group.readmePath}\`，输入环境变量 \`${group.inputEnv}\`，期望文件 ${group.expectedEvidenceFiles.length > 0 ? group.expectedEvidenceFiles.map(item => `\`${item}\``).join("、") : "无顶层证据 JSON"}`
    ),
    "",
    "## 缺失外部证据",
    "",
    ...(report.missingExternalEvidence.length > 0
      ? report.missingExternalEvidence.map(item => `- ${item}`)
      : ["- 未发现缺失项；仍需运行最终严格闭合命令确认。"]),
    "",
    "## 后续命令",
    "",
    ...report.nextCommands.map(command => `- \`${command}\``),
    "",
  ].join("\n");
}

function renderPowerShell(report) {
  return [
    "# Generated by JsBradge commercial final evidence bootstrap.",
    "# Run this in the same PowerShell session before collecting final external evidence.",
    ...Object.entries(report.suggestedEnvironment).map(([name, value]) => `$env:${name}='${escapePowerShell(value)}'`),
    "",
    ...[
      "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
      "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
      "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    ]
      .filter(name => report.suggestedEnvironment[name])
      .map(name => `New-Item -ItemType Directory -Force $env:${name} | Out-Null`),
    "",
    "npm run preflight:commercial-final-evidence-package",
    "",
  ].join("\n");
}

function renderNextActionsMarkdown(nextActions) {
  return [
    "# 最终商业证据下一步执行计划",
    "",
    "> 本计划由 `doctor:commercial-final-evidence` 生成，只明确下一步执行顺序和外部证据投递要求，不替代真实 SDK、设备、目标机或启动日志。",
    "",
    `- 能否通知最终验收：${nextActions.canNotifyFinalAcceptance ? "是" : "不能通知最终验收"}`,
    `- 声明边界：${nextActions.claimBoundary}`,
    "",
    "## 执行顺序",
    "",
    ...nextActions.groups.flatMap(group => [
      `### ${group.title}`,
      "",
      `- 证据组：\`${group.id}\``,
      `- 状态：${group.status}`,
      `- 缺失证据：${group.missingEvidence.length > 0 ? group.missingEvidence.join("；") : "无"}`,
      ...renderNextActionGroupDiagnosticsMarkdown(group),
      "",
      "必须信号：",
      "",
      ...(group.requiredSignals.length > 0 ? group.requiredSignals.map(signal => `- ${signal}`) : ["- 无"]),
      "",
      "步骤：",
      "",
      ...group.steps.map(renderNextActionStepMarkdown),
      "",
    ]),
  ].join("\n");
}

function renderNextActionGroupDiagnosticsMarkdown(group) {
  if (!group.androidDeviceDiagnostics) {
    return renderTargetDiagnosticsMarkdown(group.targetDiagnostics || []);
  }
  const diagnostics = group.androidDeviceDiagnostics;
  return [
    `- Android 设备诊断：${diagnostics.path ? `\`${diagnostics.path}\`` : "未生成"}`,
    `- Android 诊断状态：${diagnostics.exists ? "已生成" : "未生成"}；reason=${diagnostics.reason || "-"}`,
    ...renderAndroidDeviceAbiDiagnosticsMarkdown(diagnostics),
    `- Android 下一步命令：${diagnostics.nextCommand ? `\`${diagnostics.nextCommand}\`` : "-"}`,
    ...renderTargetDiagnosticsMarkdown(group.targetDiagnostics || []),
  ];
}

function renderAndroidDeviceAbiDiagnosticsMarkdown(diagnostics) {
  const deviceAbi = diagnostics.deviceAbi || {};
  const lines = [];
  if (diagnostics.requiredPrimaryAbi || deviceAbi.primaryAbi || deviceAbi.abiList || deviceAbi.nativeBridge) {
    if (diagnostics.reason === "android_v8_target_requires_arm64_runtime_abi") {
      lines.push("- Android V8 采集状态：当前授权目标环境缺少 arm64-v8a runtime ABI");
    }
    if (diagnostics.serial) {
      lines.push(`- Android 当前设备：serial=${diagnostics.serial}`);
    }
    lines.push(`- Android V8 ABI 要求：ro.product.cpu.abi=arm64-v8a 或 ro.product.cpu.abilist 包含 ${diagnostics.requiredPrimaryAbi || "arm64-v8a"}`);
    lines.push(`- Android 当前 ABI：primaryAbi=${deviceAbi.primaryAbi || "-"}；abiList=${deviceAbi.abiList || "-"}；nativeBridge=${deviceAbi.nativeBridge || ""}`);
    lines.push("- Android native bridge：允许模拟器通过 native bridge 运行 arm64-v8a runtime，但必须保留真实 device 信息并通过 V8 启动日志、TS dispatch smoke 与 PAPI dispatch smoke。");
  }
  return lines;
}

function renderTargetDiagnosticsMarkdown(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  return items.flatMap(item => [
    `- 目标诊断：${item.path ? `\`${item.path}\`` : "未生成"}；platform=${item.platform || "-"}；reason=${item.reason || "-"}`,
    `- 目标下一步命令：${item.nextCommand ? `\`${item.nextCommand}\`` : "-"}`,
  ]);
}

function renderNextActionStepMarkdown(step) {
  if (step.kind === "set-env") {
    return `- 设置环境变量 \`${step.name}\` = \`${step.value}\`：${step.description}`;
  }
  if (step.kind === "prepare-directory") {
    return `- 准备目录 \`${step.directory}\`：${step.description}`;
  }
  if (step.kind === "manual-evidence") {
    return `- 人工证据：${step.description}`;
  }
  if (step.kind === "run-command") {
    return `- 执行命令 \`${step.command}\`：${step.description}`;
  }
  if (step.kind === "closed") {
    return `- 已闭合：${step.description}`;
  }
  return `- ${step.description || step.kind}`;
}

function renderNextActionsPowerShell(nextActions, report) {
  const lines = [
    "# Generated by JsBradge commercial final evidence bootstrap.",
    "# Default mode prints diagnostics and commands only. Pass -RunChecks to execute deterministic checks.",
    "# It does not create or fake SDK, device, target-machine, or launch-log evidence.",
    "param([switch]$RunChecks)",
    "$ErrorActionPreference='Stop'",
    "",
    "function Invoke-CommercialFinalEvidenceNextAction {",
    "  param([Parameter(Mandatory=$true)][string]$Command)",
    "  Write-Host \"[JsBradge] run: $Command\"",
    "  cmd /d /s /c $Command",
    "  if ($LASTEXITCODE -ne 0) { throw \"command_failed:$Command\" }",
    "}",
    "",
    `Write-Host '${escapePowerShell(nextActions.claimBoundary)}'`,
    "",
    ...Object.entries(report.suggestedEnvironment).map(([name, value]) => `$env:${name}='${escapePowerShell(value)}'`),
    "",
    ...[
      "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
      "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
      "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    ]
      .filter(name => report.suggestedEnvironment[name])
      .map(name => `if ($RunChecks) { New-Item -ItemType Directory -Force $env:${name} | Out-Null } else { Write-Host '[dir] ' $env:${name} }`),
    "",
  ];

  for (const group of nextActions.groups) {
    lines.push(`Write-Host '${escapePowerShell(`[${group.id}] ${group.title}`)}'`);
    lines.push(...renderNextActionGroupDiagnosticsPowerShell(group));
    for (const step of group.steps) {
      lines.push(...renderNextActionStepPowerShell(step));
    }
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

function renderNextActionGroupDiagnosticsPowerShell(group) {
  if (!group.androidDeviceDiagnostics) {
    return renderTargetDiagnosticsPowerShell(group.targetDiagnostics || []);
  }
  const diagnostics = group.androidDeviceDiagnostics;
  return [
    `Write-Host '${escapePowerShell(`[diagnostic] Android device diagnostics: ${diagnostics.path || "not-generated"}`)}'`,
    `Write-Host '${escapePowerShell(`[diagnostic] Android reason: ${diagnostics.reason || "-"}`)}'`,
    ...renderAndroidDeviceAbiDiagnosticsPowerShell(diagnostics),
    `Write-Host '${escapePowerShell(`[diagnostic] Android next command: ${diagnostics.nextCommand || "-"}`)}'`,
    ...renderTargetDiagnosticsPowerShell(group.targetDiagnostics || []),
  ];
}

function renderAndroidDeviceAbiDiagnosticsPowerShell(diagnostics) {
  const deviceAbi = diagnostics.deviceAbi || {};
  if (!diagnostics.requiredPrimaryAbi && !deviceAbi.primaryAbi && !deviceAbi.abiList && !deviceAbi.nativeBridge) {
    return [];
  }
  const lines = [];
  if (diagnostics.reason === "android_v8_target_requires_arm64_runtime_abi") {
    lines.push(`Write-Host '${escapePowerShell("[diagnostic] Android V8 collectability: authorized target is missing arm64-v8a runtime ABI.")}'`);
  }
  if (diagnostics.serial) {
    lines.push(`Write-Host '${escapePowerShell(`[diagnostic] Android serial=${diagnostics.serial}`)}'`);
  }
  lines.push(
    `Write-Host '${escapePowerShell(`[diagnostic] Android required runtime ABI=${diagnostics.requiredPrimaryAbi || "arm64-v8a"} via primaryAbi or abiList`)}'`,
    `Write-Host '${escapePowerShell(`[diagnostic] Android device ABI: primaryAbi=${deviceAbi.primaryAbi || "-"}; abiList=${deviceAbi.abiList || "-"}; nativeBridge=${deviceAbi.nativeBridge || ""}`)}'`,
    `Write-Host '${escapePowerShell("[diagnostic] Android native bridge is allowed for emulator evidence when abiList contains arm64-v8a and runtime smoke passes.")}'`,
  );
  return lines;
}

function renderTargetDiagnosticsPowerShell(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  return items.flatMap(item => [
    `Write-Host '${escapePowerShell(`[diagnostic] Target diagnostics: ${item.path || "not-generated"}`)}'`,
    `Write-Host '${escapePowerShell(`[diagnostic] Target reason: ${item.reason || "-"}`)}'`,
    `Write-Host '${escapePowerShell(`[diagnostic] Target next command: ${item.nextCommand || "-"}`)}'`,
  ]);
}

function renderNextActionStepPowerShell(step) {
  if (step.kind === "set-env") {
    return [
      `$env:${step.name}='${escapePowerShell(step.value)}'`,
      `Write-Host '${escapePowerShell(`[env] ${step.name}: ${step.description}`)}'`,
    ];
  }
  if (step.kind === "prepare-directory") {
    return step.directory
      ? [
        `if ($RunChecks) { New-Item -ItemType Directory -Force '${escapePowerShell(step.directory)}' | Out-Null } else { Write-Host '${escapePowerShell(`[dir] ${step.directory}`)}' }`,
        `Write-Host '${escapePowerShell(`[dir] ${step.directory}: ${step.description}`)}'`,
      ]
      : [`Write-Host '${escapePowerShell(`[dir] ${step.description}`)}'`];
  }
  if (step.kind === "manual-evidence") {
    return [`Write-Host '${escapePowerShell(`[manual] ${step.description}`)}'`];
  }
  if (step.kind === "run-command") {
    return [
      `if ($RunChecks) { Invoke-CommercialFinalEvidenceNextAction '${escapePowerShell(step.command)}' } else { Write-Host '${escapePowerShell(`[command] ${step.command}`)}' }`,
    ];
  }
  if (step.kind === "closed") {
    return [`Write-Host '${escapePowerShell(`[closed] ${step.description}`)}'`];
  }
  return [`Write-Host '${escapePowerShell(step.description || step.kind)}'`];
}

function renderEvidenceIntakeScaffoldFiles(scaffold) {
  return scaffold.groups.flatMap(group => [
    {
      path: group.readmePath,
      content: renderEvidenceIntakeReadme(group),
    },
    {
      path: group.manifestPath,
      content: `${JSON.stringify(renderEvidenceIntakeManifest(group), null, 2)}\n`,
    },
  ]);
}

function writeEvidenceIntakeScaffold(files) {
  for (const file of files) {
    fs.mkdirSync(path.dirname(file.path), { recursive: true });
    fs.writeFileSync(file.path, file.content, "utf8");
  }
}

function assertEvidenceIntakeScaffoldFresh(files) {
  for (const file of files) {
    assertFresh(file.path, file.content);
  }
}

function renderEvidenceIntakeReadme(group) {
  return [
    `# ${group.title}投递说明`,
    "",
    `证据组：\`${group.id}\``,
    `输入环境变量：\`${group.inputEnv}\``,
    `建议值：\`${group.suggestedValue || "(empty)"}\``,
    `严格闭合命令：\`${group.strictClosureCommand}\``,
    ...(group.sourceCommitMustMatch
      ? [`回填证据必须绑定 sourceAudit.sourceCommit：\`${group.sourceCommitMustMatch}\``]
      : []),
    "",
    "## 期望投递文件",
    "",
    ...(group.expectedEvidenceFiles.length > 0
      ? group.expectedEvidenceFiles.map(file => `- \`${file}\``)
      : ["- 该组不在本目录投递顶层证据 JSON；请配置真实 SDK 根目录后运行依赖扫描和严格闭合命令。"]),
    "",
    "## 必须出现的信号",
    "",
    ...group.requiredSignals.map(signal => `- ${signal}`),
    "",
    "## 采集与验证命令",
    "",
    ...group.commands.map(command => `- \`${command}\``),
    "",
    "## 说明",
    "",
    ...group.notes.map(note => `- ${note}`),
    "",
    "只有严格闭合命令通过后，该证据组才算闭合；本脚手架只负责明确投递边界，不替代真实 SDK、设备、目标机或启动日志。",
    "",
  ].join("\n");
}

function renderEvidenceIntakeManifest(group) {
  return {
    schemaVersion: 1,
    templateOnly: true,
    generatedBy: "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
    evidenceGroupId: group.id,
    inputEnv: group.inputEnv,
    directory: group.directory,
    expectedEvidenceFiles: group.expectedEvidenceFiles,
    ...(group.sourceCommitMustMatch
      ? {
        sourceCommitMustMatch: group.sourceCommitMustMatch,
        sourceCommitEvidenceFiles: group.sourceCommitEvidenceFiles || group.expectedEvidenceFiles.filter(file => /\.json$/i.test(file)),
      }
      : {}),
    commands: group.commands,
    strictClosureCommand: group.strictClosureCommand,
    requiredSignals: group.requiredSignals,
    notes: group.notes,
  };
}

function inspectFile(filePath) {
  const absolute = resolveInputPath(filePath);
  return {
    path: filePath.replace(/\\/g, "/"),
    exists: fs.existsSync(absolute) && fs.statSync(absolute).isFile(),
    sizeBytes: fs.existsSync(absolute) && fs.statSync(absolute).isFile() ? fs.statSync(absolute).size : 0,
  };
}

function inspectEvidenceReport(filePath, finalClosedField) {
  const file = inspectFile(filePath);
  if (!file.exists) {
    return {
      ...file,
      finalClosed: false,
      reason: "missing-report",
    };
  }
  try {
    const report = readJson(resolveInputPath(filePath));
    return {
      ...file,
      finalClosed: report[finalClosedField] === true,
      templateCheckOnly: report.templateCheckOnly === true,
      platforms: report.platforms || {},
    };
  } catch (error) {
    return {
      ...file,
      finalClosed: false,
      reason: `invalid-report:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function resolveInputPath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.join(root, filePath);
}

function inspectAndroidDeviceDiagnostics(adbDeviceState) {
  const liveDiagnostics = inspectLiveAndroidV8DeviceDiagnostics(adbDeviceState);
  if (liveDiagnostics) {
    return liveDiagnostics;
  }

  const candidates = [
    {
      relativePath: ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-v8-device-abi-diagnostics.json",
      diagnosticKind: "android-v8-device-abi",
    },
    {
      relativePath: ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json",
      diagnosticKind: "android-device-state",
    },
  ];
  for (const candidate of candidates) {
    const file = inspectFile(candidate.relativePath);
    if (file.exists) {
      return readAndroidDeviceDiagnosticsFile(candidate.relativePath, candidate.diagnosticKind, file);
    }
  }
  return {
    ...inspectFile(candidates[0].relativePath),
    diagnosticKind: candidates[0].diagnosticKind,
    fallbackDiagnostics: candidates.slice(1).map(candidate => candidate.relativePath),
  };
}

function inspectLiveAndroidV8DeviceDiagnostics(adbDeviceState) {
  const authorizedDevices = Array.isArray(adbDeviceState?.authorizedDevices) ? adbDeviceState.authorizedDevices : [];
  if (authorizedDevices.length !== 1) {
    return null;
  }

  const serial = authorizedDevices[0];
  const primaryAbi = runAdbGetpropForBootstrap(serial, "ro.product.cpu.abi");
  const abiList = runAdbGetpropForBootstrap(serial, "ro.product.cpu.abilist");
  const nativeBridge = runAdbGetpropForBootstrap(serial, "ro.dalvik.vm.native.bridge");
  const deviceAbi = {
    primaryAbi: primaryAbi.value,
    abiList: abiList.value,
    nativeBridge: nativeBridge.value,
  };
  const probeOk = primaryAbi.ok && abiList.ok && nativeBridge.ok;
  const runtimeAbiList = String(deviceAbi.abiList || "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);
  const deviceReady = probeOk && (deviceAbi.primaryAbi === "arm64-v8a" || runtimeAbiList.includes("arm64-v8a"));

  return {
    path: "live-adb",
    exists: true,
    diagnosticKind: "android-v8-device-abi-live",
    ok: deviceReady,
    reason: deviceReady ? "android_v8_target_device_ready" : (probeOk ? "android_v8_target_requires_arm64_runtime_abi" : "android_v8_device_abi_probe_failed"),
    serial,
    requiredPrimaryAbi: "arm64-v8a",
    deviceAbi,
    adbDeviceState,
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: deviceReady
      ? "当前授权 Android 目标环境满足 Android V8 ABI 前置条件；仍需运行采集命令生成 android.json。"
      : "请换 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a 的设备/模拟器后再运行 collect:native-v8-android-device-evidence。",
    probeErrors: [primaryAbi, abiList, nativeBridge].filter(item => !item.ok).map(item => item.error || `${item.property}:failed`),
  };
}

function runAdbGetpropForBootstrap(serial, property) {
  const adb = process.env.ADB_BIN || "adb";
  const result = childProcess.spawnSync(adb, ["-s", serial, "shell", "getprop", property], {
    cwd: root,
    encoding: "utf8",
    timeout: 10000,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(adb),
    windowsHide: true,
  });
  return {
    property,
    ok: !result.error && result.status === 0,
    value: String(result.stdout || "").trim(),
    error: result.error ? result.error.message || String(result.error) : String(result.stderr || "").trim(),
  };
}

function describeAndroidV8DeviceBlocker(diagnostics) {
  if (!diagnostics || diagnostics.reason !== "android_v8_target_requires_arm64_runtime_abi") {
    return "";
  }
  const deviceAbi = diagnostics.deviceAbi || {};
  return [
    `serial=${diagnostics.serial || "-"}`,
    `requiredPrimaryAbi=${diagnostics.requiredPrimaryAbi || "arm64-v8a"}`,
    `primaryAbi=${deviceAbi.primaryAbi || "-"}`,
    `nativeBridge=${deviceAbi.nativeBridge || ""}`,
  ].join("；");
}

function readAndroidDeviceDiagnosticsFile(relativePath, diagnosticKind, file) {
  try {
    const report = readJson(resolveInputPath(relativePath));
    return {
      ...file,
      diagnosticKind,
      ok: report.ok === true,
      reason: String(report.reason || ""),
      generatedAt: String(report.generatedAt || ""),
      serial: String(report.serial || ""),
      requiredPrimaryAbi: report.requiredPrimaryAbi ? String(report.requiredPrimaryAbi) : undefined,
      deviceAbi: report.deviceAbi || undefined,
      adbDeviceState: report.adbDeviceState || {},
      nextCommand: String(report.nextCommand || ""),
      nextAction: String(report.nextAction || ""),
    };
  } catch (error) {
    return {
      ...file,
      diagnosticKind,
      ok: false,
      reason: `invalid_diagnostics:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function inspectAndroidV8StagingReport() {
  const relativePath = ".generated-checks/native-runtime-variant/native-runtime-variant-staging-report.json";
  const file = inspectFile(relativePath);
  if (!file.exists) {
    return {
      ...file,
      stagingProjectReady: false,
      remainingEvidence: ["target-launch-log", "ts-dispatch-smoke"],
      apkRuntimeEntry: {
        path: "lib/arm64-v8a/libjsbradge_runtime.so",
        exists: false,
        sizeBytes: 0,
        sha256: "",
        matchesRuntimeArtifact: false,
      },
    };
  }
  try {
    const report = readJson(resolveInputPath(relativePath));
    const android = report.platforms?.android || {};
    const apkRuntimeEntry = android.apkRuntimeEntry || {};
    return {
      ...file,
      stagingProjectReady: android.stagingProjectReady === true,
      targetLaunchClosed: android.targetLaunchClosed === true,
      remainingEvidence: Array.isArray(android.remainingEvidence) ? android.remainingEvidence.map(item => String(item)) : [],
      runtimeArtifact: android.runtimeArtifact || {},
      apk: android.apk || {},
      apkRuntimeEntry: {
        path: String(apkRuntimeEntry.path || "lib/arm64-v8a/libjsbradge_runtime.so"),
        exists: apkRuntimeEntry.exists === true,
        sizeBytes: Number(apkRuntimeEntry.sizeBytes || 0),
        sha256: String(apkRuntimeEntry.sha256 || ""),
        matchesRuntimeArtifact: apkRuntimeEntry.matchesRuntimeArtifact === true,
      },
    };
  } catch (error) {
    return {
      ...file,
      stagingProjectReady: false,
      remainingEvidence: ["target-launch-log", "ts-dispatch-smoke"],
      apkRuntimeEntry: {
        path: "lib/arm64-v8a/libjsbradge_runtime.so",
        exists: false,
        sizeBytes: 0,
        sha256: "",
        matchesRuntimeArtifact: false,
      },
      error: `invalid_staging_report:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function inspectTargetDiagnostics(relativePaths) {
  return relativePaths.map(relativePath => inspectTargetDiagnostic(relativePath)).filter(item => item.exists);
}

function createTargetDiagnosticPaths(envName, defaultInputDir, fileNames) {
  const configuredInputDir = String(process.env[envName] || "").trim();
  const inputDir = configuredInputDir || defaultInputDir;
  return fileNames.map(fileName => path.join(inputDir, "_diagnostics", fileName));
}

function inspectTargetDiagnostic(relativePath) {
  const file = inspectFile(relativePath);
  if (!file.exists) {
    return file;
  }
  try {
    const report = readJson(resolveInputPath(relativePath));
    return {
      ...file,
      ok: report.ok === true,
      reason: String(report.reason || ""),
      platform: String(report.platform || ""),
      runtimeBackend: String(report.runtimeBackend || ""),
      runtimeKind: String(report.runtimeKind || ""),
      targetArchitecture: String(report.targetArchitecture || ""),
      nextCommand: String(report.nextCommand || ""),
      nextAction: String(report.nextAction || ""),
    };
  } catch (error) {
    return {
      ...file,
      ok: false,
      reason: `invalid_diagnostics:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function findExistingSubdir(roots, parts) {
  for (const item of roots) {
    const candidate = path.join(item, ...parts);
    if (fs.existsSync(path.join(candidate, "v8.h")) && fs.existsSync(path.join(candidate, "libplatform", "libplatform.h"))) {
      return candidate;
    }
  }
  return "";
}

function splitPaths(value) {
  return String(value || "").split(path.delimiter).map(item => item.trim()).filter(Boolean);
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

function resolveEvidencePath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.join(root, filePath);
}

function first(items) {
  return Array.isArray(items) && items.length > 0 ? items[0] : "";
}

function readPositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value || ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function withUtf8Bom(content) {
  return content.startsWith("\uFEFF") ? content : `\uFEFF${content}`;
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Commercial final evidence bootstrap is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Commercial final evidence bootstrap is stale: ${relative(filePath)}`);
  }
}

function escapePowerShell(value) {
  return String(value).replace(/'/g, "''");
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}

function quoteCommandArg(value) {
  return `"${String(value || "").replace(/"/g, '\\"')}"`;
}
