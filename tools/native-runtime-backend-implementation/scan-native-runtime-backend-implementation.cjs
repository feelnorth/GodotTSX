#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const implementationRoot = process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT
  ? path.resolve(process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_ROOT)
  : root;
const outputDir = process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR)
  : path.join(root, ".generated-checks", "native-runtime-backend-implementation");
const jsonPath = path.join(outputDir, "native-runtime-backend-implementation.json");
const markdownPath = path.join(outputDir, "native-runtime-backend-implementation.md");
const packageJson = readPackageJsonFromRoot(implementationRoot);

const report = createReport();
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = renderMarkdown(report);

if (process.argv.includes("--check")) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  console.log("Native runtime backend implementation report is up to date.");
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(markdownPath, markdown, "utf8");
  console.log(`已生成原生运行时后端实现报告：${relative(jsonPath)}`);
  console.log(`已生成原生运行时后端实现报告：${relative(markdownPath)}`);
}

function createReport() {
  const engines = {
    "quickjs-ng": inspectBackend({
      engine: "quickjs-ng",
      displayName: "QuickJS-ng",
      adapterClass: "QuickJsRuntime",
      header: "backends/quickjs/quickjs_runtime.h",
      source: "backends/quickjs/quickjs_runtime.cpp",
      buildGate: "test:native-quickjs-runtime",
      expectedGateScript: "test:native-quickjs-runtime",
    }),
    v8: inspectBackend({
      engine: "v8",
      displayName: "V8",
      adapterClass: "V8Runtime",
      header: "backends/v8/v8_runtime.h",
      source: "backends/v8/v8_runtime.cpp",
      buildGate: "test:native-v8-runtime",
      expectedGateScript: "test:native-v8-runtime",
    }),
    javascriptcore: inspectBackend({
      engine: "javascriptcore",
      displayName: "JavaScriptCore",
      adapterClass: "JavaScriptCoreRuntime",
      header: "backends/javascriptcore/javascriptcore_runtime.h",
      source: "backends/javascriptcore/javascriptcore_runtime.cpp",
      buildGate: "manual:jsc-backend-implementation",
      expectedGateScript: "test:native-javascriptcore-runtime",
    }),
  };
  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs",
    finalCommercialImplementationClosed: Object.values(engines).every(engine => engine.commercialImplementationReady),
    blockingMissingEngines: Object.entries(engines)
      .filter(([, engine]) => !engine.commercialImplementationReady)
      .map(([engine]) => engine),
    engines,
  };
}

function inspectBackend(options) {
  const headerPath = path.join(implementationRoot, "native", "jsbradge_runtime", options.header);
  const sourcePath = path.join(implementationRoot, "native", "jsbradge_runtime", options.source);
  const runtimeHeaderPath = path.join(implementationRoot, "native", "jsbradge_runtime", "core", "jsbradge_runtime.h");
  const runtimeSourcePath = path.join(implementationRoot, "native", "jsbradge_runtime", "core", "jsbradge_runtime.cpp");
  const sconstructPath = path.join(implementationRoot, "native", "jsbradge_runtime", "SConstruct");
  const runtimeSourcesPath = path.join(implementationRoot, "native", "jsbradge_runtime", "build", "scons", "runtime_sources.py");
  const headerText = readIfExists(headerPath);
  const sourceText = readIfExists(sourcePath);
  const runtimeHeaderText = readIfExists(runtimeHeaderPath);
  const runtimeSourceText = readIfExists(runtimeSourcePath);
  const sconstructText = readIfExists(sconstructPath);
  const runtimeSourcesText = readIfExists(runtimeSourcesPath);
  const combined = `${headerText}\n${sourceText}`;
  const runtimeCombined = `${runtimeHeaderText}\n${runtimeSourceText}`;
  const nativeInterface = /NativeJsRuntimeBackend/.test(combined) ? ["NativeJsRuntimeBackend"] : [];
  const runtimeMethods = [
    "initialize",
    "get_backend_descriptor",
    "evaluate",
    "call_function",
    "set_global_json",
    "get_last_error",
    "register_source_map",
    "inject_console_capture",
    "enable_debug_hook",
    "run_gc",
    "get_runtime_stats",
    "dispose",
  ].filter(method => combined.includes(method));
  const hasAdapterClass = combined.includes(options.adapterClass);
  const hasRequiredMethods = ["get_backend_descriptor", "evaluate", "call_function", "set_global_json"].every(method =>
    runtimeMethods.includes(method),
  );
  const hasGate = Boolean(packageJson.scripts[options.expectedGateScript]);
  const selectorIntegration = inspectSelectorIntegration(options, runtimeHeaderText, runtimeSourceText, runtimeCombined);
  const buildIntegration = inspectBuildIntegration(options, sconstructText, runtimeSourcesText);
  const unsupportedCapabilities = inspectUnsupportedCapabilities(sourceText);
  const hasSelectorIntegration = selectorIntegration.length >= 2;
  const hasBuildIntegration = buildIntegration.length > 0;
  const coreImplemented = Boolean(headerText) &&
    Boolean(sourceText) &&
    hasAdapterClass &&
    nativeInterface.length > 0 &&
    hasRequiredMethods &&
    hasSelectorIntegration &&
    hasBuildIntegration &&
    hasGate;
  const ready = coreImplemented && unsupportedCapabilities.length === 0;
  const missingEvidence = [];

  if (!headerText) missingEvidence.push(options.header);
  if (!sourceText) missingEvidence.push(options.source);
  if (!hasAdapterClass) missingEvidence.push(`${options.adapterClass} adapter class`);
  if (nativeInterface.length === 0) missingEvidence.push("NativeJsRuntimeBackend implementation");
  if (!hasRequiredMethods) missingEvidence.push("jsbradge-jsenv-v1 runtime method implementation");
  if (!hasSelectorIntegration) missingEvidence.push("runtime selector registration");
  if (!hasBuildIntegration) missingEvidence.push("SConstruct build integration");
  if (!hasGate) missingEvidence.push(options.expectedGateScript);
  const existingMissingEvidence = new Set(missingEvidence);
  for (const capability of unsupportedCapabilities) {
    if (!existingMissingEvidence.has(capability.missingEvidence)) {
      existingMissingEvidence.add(capability.missingEvidence);
      missingEvidence.push(capability.missingEvidence);
    }
  }

  return {
    displayName: options.displayName,
    implementationStatus: ready ? "implemented" : (coreImplemented ? "partial" : "missing"),
    commercialImplementationReady: ready,
    adapterClass: options.adapterClass,
    buildGate: hasGate ? options.expectedGateScript : options.buildGate,
    expectedRunGate: options.expectedGateScript,
    evidence: {
      headers: headerText ? [options.header] : [],
      sources: sourceText ? [options.source] : [],
      nativeInterface,
      runtimeMethods,
      selectorIntegration,
      buildIntegration,
      unsupportedCapabilities: unsupportedCapabilities.map(item => item.marker),
    },
    missingEvidence,
  };
}

function inspectUnsupportedCapabilities(sourceText) {
  const checks = [
    {
      marker: "debug hook is not wired",
      pattern: /debug hook is not wired/i,
      missingEvidence: "debug hook wiring",
    },
    {
      marker: "v8_debug_hook_unavailable",
      pattern: /v8_debug_hook_unavailable/,
      missingEvidence: "debug hook wiring",
    },
    {
      marker: "javascriptcore_debug_hook_unavailable",
      pattern: /javascriptcore_debug_hook_unavailable/,
      missingEvidence: "debug hook wiring",
    },
  ];
  const found = [];
  const seenMissingEvidence = new Set();
  for (const check of checks) {
    if (!check.pattern.test(sourceText)) {
      continue;
    }
    if (seenMissingEvidence.has(check.missingEvidence)) {
      found.push({
        marker: check.marker,
        missingEvidence: check.missingEvidence,
      });
      continue;
    }
    seenMissingEvidence.add(check.missingEvidence);
    found.push({
      marker: check.marker,
      missingEvidence: check.missingEvidence,
    });
  }
  return found;
}

function inspectSelectorIntegration(options, runtimeHeaderText, runtimeSourceText, runtimeCombined) {
  const evidence = [];
  const referencesAdapter = runtimeCombined.includes(options.adapterClass);
  if (!referencesAdapter) {
    return evidence;
  }
  if (runtimeHeaderText) {
    evidence.push("core/jsbradge_runtime.h");
  }
  if (runtimeSourceText && runtimeCombined.includes(options.engine) && /return\s+&/.test(runtimeSourceText)) {
    evidence.push("core/jsbradge_runtime.cpp");
  }
  return evidence;
}

function inspectBuildIntegration(options, sconstructText, runtimeSourcesText) {
  if (!sconstructText) return [];
  const evidence = [];
  if (/Glob\(["']src\/\*\.cpp["']\)/.test(sconstructText) || sconstructText.includes(options.source)) {
    evidence.push("SConstruct");
  }
  if (sconstructText.includes("runtime_sources") && runtimeSourcesText.includes(options.source)) {
    evidence.push("SConstruct");
    evidence.push("build/scons/runtime_sources.py");
  }
  return Array.from(new Set(evidence));
}

function renderMarkdown(model) {
  return [
    "# 原生 JS Runtime 后端实现证据报告",
    "",
    "> 本报告只证明 JsBradge 仓库内是否存在真实后端适配类、统一 NativeJsRuntimeBackend 接口实现和运行门禁。依赖 SDK 是否存在由 native-runtime-backend-dependencies 报告证明。",
    "",
    `完整商业实现闭合：${model.finalCommercialImplementationClosed ? "是" : "否"}`,
    `阻断后端：${model.blockingMissingEngines.join("、") || "无"}`,
    "",
    "| 后端 | 实现状态 | 商业实现就绪 | 适配类 | 构建/验收门禁 | 当前证据 | 缺失证据 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...Object.entries(model.engines).map(([engine, item]) => {
      const evidence = [
        ...item.evidence.headers,
        ...item.evidence.sources,
        ...item.evidence.nativeInterface,
        ...item.evidence.runtimeMethods,
        ...item.evidence.selectorIntegration,
        ...item.evidence.buildIntegration,
      ].join("<br>") || "无";
      const missing = item.missingEvidence.join("<br>") || "无";
      return `| ${item.displayName} (\`${engine}\`) | ${item.implementationStatus} | ${item.commercialImplementationReady ? "是" : "否"} | \`${item.adapterClass}\` | \`${item.buildGate}\` / \`${item.expectedRunGate}\` | ${evidence} | ${missing} |`;
    }),
    "",
    "## 声明规则",
    "",
    "- QuickJS-ng 当前具备真实 NativeJsRuntimeBackend 实现和运行门禁。",
    "- V8/JavaScriptCore 只有依赖 SDK 不足以闭合商业实现，必须同时具备真实适配类、构建链路、运行门禁和 no-fallback 选择证据。",
    "- V8 由 `test:native-v8-runtime` 证明适配类、selector 和 no-fallback 运行边界；V8 SDK 依赖是否存在由 native-runtime-backend-dependencies 报告继续闭合。",
    "- JavaScriptCore 由 `test:native-javascriptcore-runtime` 证明适配类、selector 和 no-fallback 运行边界；Apple runner 目标证据仍需单独闭合。",
    "",
  ].join("\n");
}

function readJsonFromRoot(baseDir, relativePath) {
  return JSON.parse(fs.readFileSync(path.join(baseDir, relativePath), "utf8"));
}

function readPackageJsonFromRoot(baseDir) {
  try {
    return readJsonFromRoot(baseDir, "package.json");
  } catch (error) {
    return {
      scripts: {},
      readError: error && error.message ? error.message : String(error),
    };
  }
}

function readIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime backend implementation report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime backend implementation report is stale: ${relative(filePath)}`);
  }
}
