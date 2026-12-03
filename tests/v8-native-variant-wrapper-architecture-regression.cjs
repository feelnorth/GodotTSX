#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(read("package.json"));
const arenaHeaderPath = "native/jsbradge_runtime/core/jsbradge_native_variant_arena.h";
const arenaSourcePath = "native/jsbradge_runtime/core/jsbradge_native_variant_arena.cpp";
const runtimeSourcesPath = "native/jsbradge_runtime/build/scons/runtime_sources.py";
const v8WrapperHeaderPath = "native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.h";
const v8WrapperSourcePath = "native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp";
const v8BackendPath = "native/jsbradge_runtime/backends/v8";
const publicContainerTypesPath = "js-core/godot-native-containers.ts";
const windowsV8BuildHelperPath = "tools/native-runtime-build-toolchain/build-windows-v8.cjs";
const runtimeSources = read(runtimeSourcesPath);
const v8ProductionFiles = readSourceFiles(v8BackendPath, /\.(?:cpp|h)$/);
const publicContainerTypes = read(publicContainerTypesPath);

const expectedWindowsReleaseBuild = "node tools/native-runtime-build-toolchain/build-windows-v8.cjs";
const windowsReleaseBuild = packageJson.scripts["build:native-runtime-windows-release-v8"] || "";
const failures = [];

check("core 必须声明原生 Variant arena/record", () => {
  const arenaHeader = stripCppComments(read(arenaHeaderPath));
  assert.match(
    arenaHeader,
    /^\s*class\s+JsBradgeNativeVariantArena\b/m,
    `${arenaHeaderPath} 缺少 class JsBradgeNativeVariantArena 声明`,
  );
  assert.match(
    arenaHeader,
    /^\s*struct\s+JsBradgeNativeVariantRecord\b/m,
    `${arenaHeaderPath} 缺少 struct JsBradgeNativeVariantRecord 声明`,
  );
});

check("runtime_sources.py 必须编译原生 Variant arena", () => {
  assert.match(
    stripPythonComments(runtimeSources),
    /["']core\/jsbradge_native_variant_arena\.cpp["']/,
    `${runtimeSourcesPath} 缺少 core/jsbradge_native_variant_arena.cpp`,
  );
  read(arenaSourcePath);
});

check("V8 backend 必须实现原生 Variant wrapper 与弱句柄生命周期", () => {
  read(v8WrapperHeaderPath);
  const wrapperSource = stripCppComments(read(v8WrapperSourcePath));
  assert.match(wrapperSource, /struct\s+V8NativeVariantLifetimeToken\b/);
  assert.match(wrapperSource, /v8::Global\s*<\s*v8::Object\s*>\s+wrapper/);
  assert.match(wrapperSource, /\.SetWeak\s*\(/);
  assert.match(wrapperSource, /v8_native_variant_weak_callback/);
  assert.match(wrapperSource, /#if\s+JSBRADGE_NATIVE_VARIANT_VALUE_FAST/);
  assert.match(wrapperSource, /NewBackingStore\s*\(/);
  assert.match(wrapperSource, /#else[\s\S]*watch_v8_native_variant_wrapper\s*\(/);
});

check("V8 生产 backend 不得依赖旧 Variant cell 架构", () => {
  for (const productionFile of v8ProductionFiles) {
    assert.doesNotMatch(
      stripCppComments(productionFile.source),
      /\bVariantCellHandle\b|\bVariantCellReleaseQueue\b|\bvariant_cells\s*\(\s*\)/,
      `${productionFile.relativePath} 不得包含 VariantCellHandle、VariantCellReleaseQueue 或 variant_cells()`,
    );
  }
});

check("公开容器 API 不得暴露 VariantHandle", () => {
  assert.doesNotMatch(
    publicContainerTypes,
    /\bVariantHandle\b/,
    `${publicContainerTypesPath} 不得出现或导出 VariantHandle`,
  );
});

check("Windows V8 Release 构建命令必须满足商业构建约束", () => {
  assert.equal(windowsReleaseBuild, expectedWindowsReleaseBuild);
  const helper = read(windowsV8BuildHelperPath);
  assert.match(helper, /const\s+cliArguments\s*=\s*process\.argv\.slice\(2\)\s*;/);
  assert.match(helper, /const\s+testProbes\s*=\s*cliArguments\.includes\(["']--test-probes["']\)\s*;/);
  assert.match(helper, /const\s+unknownArguments\s*=\s*cliArguments\.filter\s*\(/);
  assert.match(helper, /if\s*\(\s*unknownArguments\.length\s*>\s*0\s*\)\s*\{[\s\S]*?throw\s+new\s+Error\s*\(/);
  assert.match(helper, /if\s*\(\s*debug\s*&&\s*testProbes\s*\)\s*\{[\s\S]*?throw\s+new\s+Error\s*\(/);
  assert.match(helper, /windowsV8RuntimeArtifactDefinition\(root,\s*\{/);
  const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const production = windowsV8RuntimeArtifactDefinition(root);
  const probes = windowsV8RuntimeArtifactDefinition(root, { testProbes: true });
  const speed = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" });
  const fast = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", valueFast: true });
  assert.match(production.artifactPath.replaceAll("\\", "/"), /bin\/windows\/release-v8\/jsbradge_runtime\.dll$/);
  assert.match(probes.artifactPath.replaceAll("\\", "/"), /release-v8-test-probes\/jsbradge_runtime\.dll$/);
  assert.equal(new Set([production, probes, speed, fast].map(item => item.artifactPath)).size, 4,
    "compatibility, probes, speed and value-fast artifacts must never share an output path");
  assert.match(helper, /enable_test_probes=\$\{testProbes\s*\?\s*["']yes["']\s*:\s*["']no["']\}/);
  assert.match(helper, /writeNativeRuntimeArtifactProvenance\s*\(/);
  assert.match(helper, /windowsV8RuntimeBuildInputPaths\s*\(/);
});

assert.equal(
  failures.length,
  0,
  `V8 原生 Variant wrapper 架构门禁未通过：\n- ${failures.join("\n- ")}`,
);

console.log("V8 原生 Variant wrapper 架构门禁通过。");

function check(label, assertion) {
  try {
    assertion();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${label}: ${message}`);
  }
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `缺少文件：${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function readSourceFiles(relativeDirectory, filePattern) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  assert.ok(fs.existsSync(absoluteDirectory), `缺少目录：${relativeDirectory}`);
  const sourceFiles = fs.readdirSync(absoluteDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && filePattern.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((entry) => ({
      relativePath: path.posix.join(relativeDirectory.replaceAll("\\", "/"), entry.name),
      source: fs.readFileSync(path.join(absoluteDirectory, entry.name), "utf8"),
    }));
  assert.ok(sourceFiles.length > 0, `${relativeDirectory} 缺少匹配的生产源码文件`);
  return sourceFiles;
}

function stripCppComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

function stripPythonComments(source) {
  return source.replace(/#.*$/gm, "");
}
