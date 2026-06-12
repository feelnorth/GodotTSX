#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const packageJson = readJson("package.json");
const exportPresets = fs.readFileSync(path.join(projectPath, "export_presets.cfg"), "utf8");
const stageTool = path.join(root, "tools", "native-runtime-variant", "stage-native-runtime-variant.cjs");
const iosJscRunnerPath = path.join(root, "tests", "run-godot-ios-jsc-export.cjs");
const macosJscRunnerPath = path.join(root, "tests", "run-godot-macos-jsc-export.cjs");

assert.equal(packageJson.scripts["test:godot-ios-jsc-export"], "node tests/run-godot-ios-jsc-export.cjs");
assert.equal(packageJson.scripts["test:godot-macos-jsc-export"], "node tests/run-godot-macos-jsc-export.cjs");
assert.equal(
  packageJson.scripts["test:native-jsc-apple-export-toolchain"],
  "node tests/native-jsc-apple-export-toolchain-regression.cjs",
);
assert.match(
  packageJson.scripts["test:native-jsc-target-evidence"],
  /npm run test:native-jsc-apple-export-toolchain/,
  "JavaScriptCore 目标证据门禁必须覆盖 Apple JSC 导出工具链。",
);

assert.ok(fs.existsSync(iosJscRunnerPath), "iOS JavaScriptCore 导出 runner 必须存在。");
assert.ok(fs.existsSync(macosJscRunnerPath), "macOS JavaScriptCore 导出 runner 必须存在。");

const iosJscPreset = findPresetByName(exportPresets, "iOS JavaScriptCore");
assert.ok(iosJscPreset, "必须提供 iOS JavaScriptCore 导出预设。");
assert.equal(iosJscPreset.platform, "\"iOS\"");
assert.equal(iosJscPreset.export_path, "\"build/ios-jsc/JsBradge.ipa\"");
assert.match(iosJscPreset.custom_features || "\"\"", /javascriptcore/);

const macosJscPreset = findPresetByName(exportPresets, "macOS JavaScriptCore");
assert.ok(macosJscPreset, "必须提供 macOS JavaScriptCore 导出预设。");
assert.equal(macosJscPreset.platform, "\"macOS\"");
assert.equal(macosJscPreset.include_filter, "\"addons/jsbradge_runtime/bin/macos/release/libjsbradge_runtime.dylib\"");
assert.equal(macosJscPreset.export_path, "\"build/macos-jsc/JsBradge.zip\"");
assert.match(macosJscPreset.custom_features || "\"\"", /javascriptcore/);

const iosJscRunner = fs.readFileSync(iosJscRunnerPath, "utf8");
const macosJscRunner = fs.readFileSync(macosJscRunnerPath, "utf8");
const stageToolSource = fs.readFileSync(stageTool, "utf8");
for (const [label, source] of Object.entries({ iosJscRunner, macosJscRunner })) {
  assert.match(source, /runtime_variant=javascriptcore/, `${label} 必须构建 JavaScriptCore 变体。`);
  assert.match(source, /stage-native-runtime-variant\.cjs/, `${label} 必须 stage 到 GDExtension 可加载路径。`);
  assert.match(source, /runtimeBackend=javascriptcore/, `${label} 必须为 JSC 证据链输出启动诊断目标。`);
  assert.match(source, /release-javascriptcore/, `${label} 必须使用隔离的 JSC 构建产物目录。`);
  assert.match(source, /导出通过/, `${label} 的成功提示必须使用中文。`);
  assert.match(source, /缺少 Godot 可执行文件/, `${label} 的 Godot 缺失提示必须使用中文。`);
  assert.match(source, /需要在 macOS/, `${label} 的平台缺失提示必须使用中文。`);
  assert.doesNotMatch(source, /export passed|Expected \$\{output\}|Godot executable not found|requires macOS runner|allow the runner to bootstrap/i, `${label} 不能保留英文用户可见提示。`);
}
assert.match(iosJscRunner, /iOS JavaScriptCore/);
assert.match(iosJscRunner, /"build", "ios-jsc", "JsBradge\.ipa"/);
assert.match(macosJscRunner, /macOS JavaScriptCore/);
assert.match(macosJscRunner, /"build", "macos-jsc", "JsBradge\.zip"/);
assert.match(stageToolSource, /原生运行时变体已装配/, "stage 工具成功提示必须使用中文。");
assert.doesNotMatch(stageToolSource, /Native runtime variant staged/i, "stage 工具不能保留英文用户可见成功提示。");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-apple-jsc-stage-"));
assertStagesMacosJscVariant(tmpRoot);
assertStagesIosJscVariant(tmpRoot);

console.log("原生 JSC Apple 导出工具链回归门禁通过。");

function assertStagesMacosJscVariant(tmpRoot) {
  const project = path.join(tmpRoot, "macos-project");
  const outputDir = path.join(tmpRoot, "macos-staged");
  const quickjsArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "macos", "release", "libjsbradge_runtime.dylib");
  const jscArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "macos", "release-javascriptcore", "libjsbradge_runtime.dylib");
  writeProjectScaffold(project);
  fs.mkdirSync(path.dirname(quickjsArtifact), { recursive: true });
  fs.mkdirSync(path.dirname(jscArtifact), { recursive: true });
  fs.writeFileSync(quickjsArtifact, "quickjs macos dylib\n");
  fs.writeFileSync(jscArtifact, "javascriptcore macos dylib\n");

  const result = childProcess.spawnSync(process.execPath, [
    stageTool,
    "--project", project,
    "--output-dir", outputDir,
    "--platform", "macos",
    "--engine", "javascriptcore",
    "--configuration", "release",
    "--arch", "universal",
  ], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const stagedArtifact = path.join(outputDir, "addons", "jsbradge_runtime", "bin", "macos", "release", "libjsbradge_runtime.dylib");
  assert.equal(fs.readFileSync(quickjsArtifact, "utf8"), "quickjs macos dylib\n");
  assert.equal(fs.readFileSync(stagedArtifact, "utf8"), "javascriptcore macos dylib\n");
  const manifest = readJsonFrom(path.join(outputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"));
  assert.equal(manifest.platform, "macos");
  assert.equal(manifest.engine, "javascriptcore");
  assert.equal(manifest.arch, "universal");
  assert.equal(manifest.selectionPolicy, "no-fallback");
  assert.equal(manifest.sourceArtifact.endsWith("release-javascriptcore/libjsbradge_runtime.dylib"), true);
  assert.equal(manifest.activeArtifact.endsWith("release/libjsbradge_runtime.dylib"), true);
  assert.equal(manifest.sha256, sha256File(jscArtifact));
}

function assertStagesIosJscVariant(tmpRoot) {
  const project = path.join(tmpRoot, "ios-project");
  const outputDir = path.join(tmpRoot, "ios-staged");
  const quickjsArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "ios", "release", "libjsbradge_runtime.ios.template_release.xcframework");
  const jscArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "ios", "release-javascriptcore", "libjsbradge_runtime.ios.template_release.xcframework");
  writeProjectScaffold(project);
  fs.mkdirSync(quickjsArtifact, { recursive: true });
  fs.mkdirSync(jscArtifact, { recursive: true });
  fs.writeFileSync(path.join(quickjsArtifact, "Info.plist"), "quickjs ios xcframework\n");
  fs.writeFileSync(path.join(jscArtifact, "Info.plist"), "javascriptcore ios xcframework\n");

  const result = childProcess.spawnSync(process.execPath, [
    stageTool,
    "--project", project,
    "--output-dir", outputDir,
    "--platform", "ios",
    "--engine", "javascriptcore",
    "--configuration", "release",
    "--arch", "arm64",
  ], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const stagedArtifact = path.join(outputDir, "addons", "jsbradge_runtime", "bin", "ios", "release", "libjsbradge_runtime.ios.template_release.xcframework");
  assert.equal(fs.readFileSync(path.join(quickjsArtifact, "Info.plist"), "utf8"), "quickjs ios xcframework\n");
  assert.equal(fs.readFileSync(path.join(stagedArtifact, "Info.plist"), "utf8"), "javascriptcore ios xcframework\n");
  const manifest = readJsonFrom(path.join(outputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"));
  assert.equal(manifest.platform, "ios");
  assert.equal(manifest.engine, "javascriptcore");
  assert.equal(manifest.arch, "arm64");
  assert.equal(manifest.selectionPolicy, "no-fallback");
  assert.equal(manifest.sourceArtifact.endsWith("release-javascriptcore/libjsbradge_runtime.ios.template_release.xcframework"), true);
  assert.equal(manifest.activeArtifact.endsWith("release/libjsbradge_runtime.ios.template_release.xcframework"), true);
  assert.equal(manifest.sha256, sha256Path(jscArtifact));
}

function writeProjectScaffold(project) {
  fs.mkdirSync(path.join(project, "addons", "jsbradge_runtime"), { recursive: true });
  fs.mkdirSync(path.join(project, "scenes", "basketball"), { recursive: true });
  fs.writeFileSync(path.join(project, "project.godot"), "[application]\nconfig/name=\"Fixture\"\n");
  fs.writeFileSync(path.join(project, "scenes", "basketball", "basketball_demo.tscn"), "[gd_scene format=3]\n");
  fs.writeFileSync(
    path.join(project, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
    [
      "[configuration]",
      "entry_symbol = \"jsbradge_runtime_library_init\"",
      "",
      "[libraries]",
      "ios.release = \"res://addons/jsbradge_runtime/bin/ios/release/libjsbradge_runtime.ios.template_release.xcframework\"",
      "macos.release = \"res://addons/jsbradge_runtime/bin/macos/release/libjsbradge_runtime.dylib\"",
      "",
    ].join("\n"),
  );
}

function findPresetByName(contents, name) {
  let current = null;
  const presets = [];
  for (const line of contents.split(/\r?\n/)) {
    const presetMatch = line.match(/^\[preset\.(\d+)\]$/);
    if (presetMatch) {
      current = {};
      presets.push(current);
      continue;
    }
    if (/^\[preset\.\d+\.options\]$/.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    const keyValueMatch = line.match(/^([^=]+)=(.*)$/);
    if (keyValueMatch) current[keyValueMatch[1]] = keyValueMatch[2];
  }
  return presets.find(preset => preset.name === `"${name}"`) ?? null;
}

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Path(filePath) {
  const hash = crypto.createHash("sha256");
  const stat = fs.statSync(filePath);
  if (stat.isFile()) {
    hash.update(fs.readFileSync(filePath));
    return hash.digest("hex");
  }
  for (const child of listFiles(filePath)) {
    hash.update(path.relative(filePath, child).replace(/\\/g, "/"));
    hash.update("\0");
    hash.update(fs.readFileSync(child));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function listFiles(startDir) {
  const result = [];
  const stack = [startDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (stat.isFile()) {
      result.push(current);
      continue;
    }
    for (const entry of fs.readdirSync(current)) {
      stack.push(path.join(current, entry));
    }
  }
  return result.sort();
}
