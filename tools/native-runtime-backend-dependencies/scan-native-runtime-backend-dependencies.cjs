#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "native-runtime-backend-dependencies");
const jsonPath = path.join(outputDir, "native-runtime-backend-dependencies.json");
const markdownPath = path.join(outputDir, "native-runtime-backend-dependencies.md");

const report = createReport();
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = renderMarkdown(report);

if (process.argv.includes("--check")) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  console.log("Native runtime backend dependency report is up to date.");
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(markdownPath, markdown, "utf8");
  console.log(`Native runtime backend dependency report generated: ${path.relative(root, jsonPath)}`);
  console.log(`Native runtime backend dependency report generated: ${path.relative(root, markdownPath)}`);
}

function createReport() {
  const engines = {
    "quickjs-ng": inspectQuickJsNg(),
    v8: inspectV8(),
    javascriptcore: inspectJavaScriptCore(),
  };

  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs",
    finalCommercialDependencyClosed: Object.values(engines).every(engine => engine.commercialDependencyReady),
    blockingMissingEngines: Object.entries(engines)
      .filter(([, engine]) => !engine.commercialDependencyReady)
      .map(([engine]) => engine),
    engines,
  };
}

function inspectQuickJsNg() {
  const base = path.join(root, "native", "jsbradge_runtime", "third_party", "quickjs-ng");
  const headers = [
    relativeIfExists(path.join(base, "quickjs.h")),
    relativeIfExists(path.join(base, "quickjs-libc.h")),
  ].filter(Boolean);
  const sources = [
    relativeIfExists(path.join(base, "quickjs.c")),
    relativeIfExists(path.join(base, "libregexp.c")),
    relativeIfExists(path.join(base, "libunicode.c")),
    relativeIfExists(path.join(base, "dtoa.c")),
  ].filter(Boolean);
  const license = relativeIfExists(path.join(base, "LICENSE"));
  const ready = headers.length >= 1 && sources.length >= 4 && Boolean(license);

  return {
    displayName: "QuickJS-ng",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      headers: ["quickjs.h"],
      sources: ["quickjs.c", "libregexp.c", "libunicode.c", "dtoa.c"],
      licenses: ["LICENSE"],
    },
    evidence: {
      headers,
      sources,
      licenses: license ? [license] : [],
      libraries: [],
      frameworks: [],
    },
    commercialSelectableWhenImplemented: ready,
  };
}

function inspectV8() {
  const thirdPartyRoot = path.join(root, "native", "jsbradge_runtime", "third_party");
  const headers = findByBasename(thirdPartyRoot, ["v8.h", "libplatform.h"]);
  const libraries = findByPattern(thirdPartyRoot, /(^|[\\/])libv8(\.|_|$)|v8(_monolith)?\.(lib|a|so|dll|dylib)$/i);
  const ready = headers.some(file => /v8\.h$/i.test(file)) && libraries.length > 0;

  return {
    displayName: "V8",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      headers: ["v8.h", "libplatform.h"],
      libraries: ["libv8"],
      buildSystem: ["SCons/CMake platform link rule"],
    },
    evidence: {
      headers,
      sources: [],
      libraries,
      frameworks: [],
    },
    commercialSelectableWhenImplemented: ready,
  };
}

function inspectJavaScriptCore() {
  const thirdPartyRoot = path.join(root, "native", "jsbradge_runtime", "third_party");
  const headers = findByBasename(thirdPartyRoot, ["JavaScriptCore.h", "JSContextRef.h"]);
  const frameworks = findByPattern(thirdPartyRoot, /JavaScriptCore\.framework/i);
  const ready = frameworks.length > 0 || (headers.length > 0 && process.platform === "darwin");

  return {
    displayName: "JavaScriptCore",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      frameworks: ["JavaScriptCore.framework"],
      headers: ["JavaScriptCore.h", "JSContextRef.h"],
      buildSystem: ["Apple platform framework link rule"],
    },
    evidence: {
      headers,
      sources: [],
      libraries: [],
      frameworks,
    },
    commercialSelectableWhenImplemented: ready,
  };
}

function renderMarkdown(model) {
  return [
    "# 原生 JS Runtime 后端依赖探测报告",
    "",
    "> 本报告由 `tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs` 扫描当前仓库生成。",
    "> 结论只代表当前工作区能提供的真实依赖证据，不把 Puerts 参考目录中的实现当成本项目后端。",
    "",
    `完整商业依赖闭合：${model.finalCommercialDependencyClosed ? "是" : "否"}`,
    `阻断引擎：${model.blockingMissingEngines.join("、") || "无"}`,
    "",
    "| 后端 | 依赖状态 | 商业依赖就绪 | 当前证据 | 缺失要求 |",
    "| --- | --- | --- | --- | --- |",
    ...Object.entries(model.engines).map(([engine, item]) => {
      const evidence = [
        ...item.evidence.headers,
        ...item.evidence.sources,
        ...item.evidence.libraries,
        ...item.evidence.frameworks,
      ].join("<br>") || "无";
      const missing = describeMissing(item.requiredEvidence, item.evidence);
      return `| ${item.displayName} (\`${engine}\`) | ${item.dependencyStatus} | ${item.commercialDependencyReady ? "是" : "否，不是商业可选后端"} | ${evidence} | ${missing} |`;
    }),
    "",
    "## 声明规则",
    "",
    "- QuickJS-ng 具备当前仓库内真实源码依赖，可作为当前已实现原生后端依赖基线。",
    "- V8 缺少本项目可构建头文件、库文件和平台链接规则时，不是商业可选后端。",
    "- JavaScriptCore 缺少目标 Apple 平台 framework/link 证据时，不是商业可选后端。",
    "- 不得因为 Puerts 参考目录存在 V8/QuickJS 实现，就声明 JsBradge 已完成对应后端。",
    "",
  ].join("\n");
}

function describeMissing(required, evidence) {
  const missing = [];
  for (const header of required.headers ?? []) {
    if (!evidence.headers.some(file => file.endsWith(header))) missing.push(header);
  }
  for (const source of required.sources ?? []) {
    if (!evidence.sources.some(file => file.endsWith(source))) missing.push(source);
  }
  for (const library of required.libraries ?? []) {
    if (!evidence.libraries.some(file => file.toLowerCase().includes(library.toLowerCase()))) missing.push(library);
  }
  for (const framework of required.frameworks ?? []) {
    if (!evidence.frameworks.some(file => file.includes(framework))) missing.push(framework);
  }
  return missing.join("、") || "无";
}

function findByBasename(dir, basenames) {
  const wanted = new Set(basenames.map(name => name.toLowerCase()));
  return listFiles(dir)
    .filter(file => wanted.has(path.basename(file).toLowerCase()))
    .map(relative);
}

function findByPattern(dir, pattern) {
  return listFiles(dir).filter(file => pattern.test(file)).map(relative);
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(absolute));
    } else if (entry.isFile()) {
      results.push(absolute);
    }
  }
  return results;
}

function relativeIfExists(filePath) {
  return fs.existsSync(filePath) ? relative(filePath) : "";
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime backend dependency report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime backend dependency report is stale: ${relative(filePath)}`);
  }
}
