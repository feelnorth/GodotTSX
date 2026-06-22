#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const PUERTS_BACKEND_V8_PROVIDER = "puerts-backend-v8";
const PUERTS_BACKEND_V8_VERSION = "13.6.233.17";
const PUERTS_BACKEND_V8_PACKAGE_NAME = `v8_${PUERTS_BACKEND_V8_VERSION}`;
const PUERTS_BACKEND_V8_SOURCE_URL = "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz";

function resolveConfiguredPuertsV8BackendRoot(options = {}) {
  const rootDir = path.resolve(options.rootDir || path.join(__dirname, "..", ".."));
  const env = options.env || process.env;
  const explicitRoot = firstNonEmpty(options.explicitBackendRoot, env.JSBRADGE_V8_BACKEND_ROOT);
  if (explicitRoot) {
    return path.resolve(rootDir, explicitRoot);
  }
  if (options.allowDiscovery === false) {
    return "";
  }
  return discoverPuertsV8BackendRoot({ rootDir, env, reportDir: options.reportDir, cacheRoot: options.cacheRoot });
}

function discoverPuertsV8BackendRoot(options = {}) {
  const rootDir = path.resolve(options.rootDir || path.join(__dirname, "..", ".."));
  const env = options.env || process.env;
  const candidates = [
    readPuertsV8BackendRootFromBootstrapReport({
      rootDir,
      reportDir: options.reportDir || resolveBootstrapReportDir(rootDir, env),
    }),
    path.join(options.cacheRoot ? path.resolve(rootDir, options.cacheRoot) : path.join(rootDir, ".third_party_cache", "puerts-backend-v8"), PUERTS_BACKEND_V8_PACKAGE_NAME),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const resolved = path.resolve(rootDir, candidate);
    if (isPuertsV8BackendRootReady(resolved)) {
      return resolved;
    }
  }
  return "";
}

function readPuertsV8BackendRootFromBootstrapReport({ rootDir, reportDir }) {
  const reportPath = path.join(path.resolve(rootDir, reportDir), "puerts-v8-backend-bootstrap.json");
  if (!fs.existsSync(reportPath) || !fs.statSync(reportPath).isFile()) {
    return "";
  }
  try {
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    if (report.provider !== PUERTS_BACKEND_V8_PROVIDER || report.ready !== true) {
      return "";
    }
    const backendRoot = String(report.backendRoot || "").trim();
    return backendRoot ? path.resolve(rootDir, backendRoot) : "";
  } catch {
    return "";
  }
}

function resolveBootstrapReportDir(rootDir, env) {
  const configured = String(env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR || "").trim();
  return configured || path.join(rootDir, ".generated-checks", "native-runtime-backend-dependencies");
}

function resolvePuertsV8Backend(backendRoot, platform, targetArchitecture) {
  const resolvedRoot = path.resolve(backendRoot);
  const packageName = path.basename(resolvedRoot);
  const versionMatch = /^v8_(\d+\.\d+\.\d+\.\d+)$/i.exec(packageName);
  const androidLibArch = platform === "windows" ? "" : resolvePuertsAndroidLibArch(targetArchitecture);
  return {
    includeDir: path.join(resolvedRoot, "Inc"),
    libDir: platform === "windows"
      ? path.join(resolvedRoot, "Lib", "Win64")
      : path.join(resolvedRoot, "Lib", "Android", androidLibArch),
    libs: "wee8",
    provenance: {
      provider: PUERTS_BACKEND_V8_PROVIDER,
      version: versionMatch ? versionMatch[1] : "",
      packageName,
      sourceUrl: PUERTS_BACKEND_V8_SOURCE_URL,
      temporaryThirdPartyBackend: true,
    },
  };
}

function resolvePuertsAndroidLibArch(targetArchitecture) {
  const target = String(targetArchitecture || "").trim();
  if (target === "x86_64" || target === "x64") return "x64";
  throw new Error(`Android V8 Puerts backend 只支持 x86_64/x64 目标证据，实际 targetArchitecture=${JSON.stringify(targetArchitecture)}`);
}

function isPuertsV8BackendRootReady(backendRoot) {
  const includeDir = path.join(backendRoot, "Inc");
  return [
    path.join(includeDir, "v8.h"),
    path.join(includeDir, "v8-inspector.h"),
    resolveFirstExisting([
      path.join(includeDir, "libplatform", "libplatform.h"),
      path.join(includeDir, "libplatform.h"),
    ]),
    path.join(backendRoot, "Lib", "Win64", "wee8.lib"),
    path.join(backendRoot, "Lib", "Android", "x64", "libwee8.a"),
  ].every(filePath => filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile());
}

function resolveFirstExisting(candidates) {
  return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || "";
}

function hasExplicitV8SdkInput(values) {
  return values.some(value => typeof value === "string" && value.trim() !== "");
}

function firstNonEmpty(...values) {
  return values.find(value => typeof value === "string" && value.trim() !== "") || "";
}

module.exports = {
  PUERTS_BACKEND_V8_PROVIDER,
  PUERTS_BACKEND_V8_VERSION,
  PUERTS_BACKEND_V8_PACKAGE_NAME,
  PUERTS_BACKEND_V8_SOURCE_URL,
  discoverPuertsV8BackendRoot,
  hasExplicitV8SdkInput,
  isPuertsV8BackendRootReady,
  resolveConfiguredPuertsV8BackendRoot,
  resolvePuertsV8Backend,
};
