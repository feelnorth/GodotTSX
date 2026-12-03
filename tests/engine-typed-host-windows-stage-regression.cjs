#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  createWindowsV8BuildDescriptor,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  ensureRegisteredGodotPatch,
} = require("../tools/engine-typed-host-build/registered-godot-patch.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const validatorPath = path.join(
  root,
  "tools/engine-typed-host-build/validate-windows-stage.cjs",
);
const templateBuilderPath = path.join(
  root,
  "tools/engine-typed-host-build/build-windows-template-release.cjs",
);
const editorBuilderPath = path.join(
  root,
  "tools/engine-typed-host-build/build-windows-editor.cjs",
);
const msgfmtScriptPath = path.join(
  root,
  "tools/engine-typed-host-build/gettext/msgfmt.cjs",
);
const msgfmtCommandPath = path.join(
  root,
  "tools/engine-typed-host-build/gettext/msgfmt.cmd",
);
const godotPatchRegistryPath = path.join(
  root,
  "third_party/godot-engine-patches/registry.json",
);
const editorTranslationPatchPath = path.join(
  root,
  "third_party/godot-engine-patches/0001-split-editor-translation-sources.patch",
);
const registeredGodotPatchHelperPath = path.join(
  root,
  "tools/engine-typed-host-build/registered-godot-patch.cjs",
);

assert.ok(fs.existsSync(validatorPath), "缺少 Windows V8 阶段产物校验器");
assert.ok(fs.existsSync(templateBuilderPath), "缺少 Windows Engine Typed Host release template 构建器");
assert.ok(fs.existsSync(msgfmtScriptPath), "缺少 clean checkout 使用的 msgfmt 实现");
assert.ok(fs.existsSync(msgfmtCommandPath), "缺少 Windows msgfmt 命令入口");
assert.ok(fs.existsSync(godotPatchRegistryPath), "缺少 Godot Engine patch registry");
assert.ok(fs.existsSync(editorTranslationPatchPath), "缺少 Windows Editor 翻译拆分 patch");
assert.ok(fs.existsSync(registeredGodotPatchHelperPath), "缺少 fail-closed Godot patch 应用器");
const editorBuilderSource = fs.readFileSync(editorBuilderPath, "utf8");
assert.match(editorBuilderSource, /msgfmtDirectory/u);
assert.match(editorBuilderSource, /translationCompiler/u);
assert.match(editorBuilderSource, /buildEnvironment\.PATH = `\$\{msgfmtDirectory\}/u);
assert.match(editorBuilderSource, /prepareTranslationCompilerInputs\(\);[\s\S]*spawnSync/u);
assert.match(editorBuilderSource, /windows-editor-msgfmt-input\.json/u);
assert.match(editorBuilderSource, /doc", "editor", "extractable", "property/u);
assert.match(editorBuilderSource, /ensureRegisteredGodotPatch/u);
assert.match(editorBuilderSource, /GODOT_EDITOR_TRANSLATION_PATCH_ID/u);
assert.match(editorBuilderSource, /apply: !checkOnly/u);
assert.match(editorBuilderSource, /godotEnginePatch: editorTranslationPatch/u);
assert.match(editorBuilderSource, /editor\/SCsub/u);
assert.match(editorBuilderSource, /editor\/editor_builders\.py/u);
assert.match(editorBuilderSource, /COMPILER_RESOURCE_OPTIONS/u);
assert.match(editorBuilderSource, /buildEnvironment\.CL/u);
assert.match(editorBuilderSource, /compilerEnvironment/u);
assert.match(editorBuilderSource, /\/cgthreads1/u);
assert.doesNotMatch(
  editorBuilderSource,
  /\/Zm\d+/u,
  "Windows editor 构建器不得重新引入会放大虚拟内存压力的 /Zm 预留。",
);
validateGodotEditorTranslationPatchRegistry();
validateRegisteredGodotPatchFailClosed();
validateMsgfmtCompiler();
const templateBuilderSource = fs.readFileSync(templateBuilderPath, "utf8");
for (const marker of [
  "target=template_release",
  "custom_modules=",
  "module_GodotJS_enabled=no",
  "engineTypedHostAbiSha256",
  "windows_engine_typed_host_release.exe",
  "windows-template-release.provenance.json",
  "COMPILER_RESOURCE_OPTIONS",
  "buildEnvironment.CL",
  "compilerEnvironment",
  "/cgthreads1",
]) {
  assert.match(templateBuilderSource, new RegExp(marker, "u"), `Windows release template 构建器缺少 ${marker}`);
}
assert.doesNotMatch(
  templateBuilderSource,
  /\/Zm\d+/u,
  "Windows release template 构建器不得重新引入会放大虚拟内存压力的 /Zm 预留。",
);
const validatorSource = fs.readFileSync(validatorPath, "utf8");
for (const marker of [
  "windowsV8RuntimeArtifactDefinition",
  "bindingProfile",
  "requireProvenance: true",
  "createWindowsV8BuildDescriptor",
  "windowsV8RuntimeBuildInputPaths",
  "windows-editor.provenance.json",
  "windows-template-release.provenance.json",
  "engineObjectHostAbiSha256",
  "compilerEnvironment",
]) {
  assert.match(validatorSource, new RegExp(marker, "u"), `Windows V8 校验器缺少 ${marker}`);
}
assert.deepEqual(createWindowsV8BuildDescriptor(), {
  platform: "windows",
  arch: "x86_64",
  target: "template_release",
  runtimeVariant: "v8",
  lifetimeBackend: "public-gdextension-v1",
  testProbes: false,
  bindingProfile: "compact",
  directEngineCalls: false,
  valueFast: false,
});
assert.equal(createWindowsV8BuildDescriptor({ testProbes: true }).testProbes, true);
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
assert.equal(windowsV8RuntimeArtifactDefinition(root).artifactLabel, "windows-release-v8");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { testProbes: true }).artifactLabel, "windows-release-v8-test-probes");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" }).artifactLabel, "windows-release-v8-speed");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", valueFast: true }).artifactLabel, "windows-release-v8-speed-value-fast");

assert.equal(
  packageJson.scripts["validate:engine-typed-host-windows-stage-artifacts"],
  "node tools/engine-typed-host-build/validate-windows-stage.cjs",
);
assert.equal(
  packageJson.scripts["build:engine-typed-host-windows-template-release"],
  "node tools/engine-typed-host-build/build-windows-template-release.cjs",
);
assert.equal(
  packageJson.scripts["validate:engine-typed-host-windows-template-release"],
  "node tools/engine-typed-host-build/build-windows-template-release.cjs --check",
);
const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo/export_presets.cfg"), "utf8");
assert.match(exportPresets, /name="Windows Embedded JS"[\s\S]*?custom_template\/release="res:\/\/export_templates\/windows_engine_typed_host_release\.exe"/u);
assert.match(exportPresets, /exclude_filter="[^"]*export_templates\/\*\*/u);
const stageGate = packageJson.scripts["test:engine-typed-host-windows-stage"] || "";
for (const required of [
  "engine-typed-host-windows-stage-regression.cjs",
  "validate:engine-typed-host-windows-stage-artifacts",
  "generate:godot-full-api-registry",
  "generate:godot-typed-bindings:windows",
  "generate:engine-typed-host-signature-analysis",
  "engine-typed-host-signature-analysis-regression.cjs",
  "engine-typed-host-regression.cjs",
  "engine-object-host-regression.cjs",
  "engine-typed-host-two-scalar-regression.cjs",
  "engine-typed-host-two-scalar-return-regression.cjs",
  "engine-typed-host-multi-scalar-regression.cjs",
  "engine-typed-host-object-singleton-regression.cjs",
  "engine-typed-host-basic-value-regression.cjs",
  "engine-typed-host-complex-container-regression.cjs",
  "engine-typed-host-full-closed-method-regression.cjs",
  "engine-typed-host-static-method-regression.cjs",
  "validate:engine-typed-host-windows-editor",
  "validate:engine-typed-host-windows-template-release",
  "test:engine-typed-host-runtime",
  "test:engine-object-host-runtime",
  "test:engine-object-host-arena",
]) {
  assert.match(stageGate, new RegExp(required, "u"), `Windows 阶段聚合门禁缺少 ${required}`);
}
assert.ok(
  stageGate.indexOf("generate:godot-typed-bindings") <
    stageGate.indexOf("validate:engine-typed-host-windows-stage-artifacts"),
  "Windows V8 产物新鲜度必须在 binding 生成步骤之后校验",
);
assert.equal(
  (stageGate.match(/generate:godot-typed-bindings/g) || []).length,
  1,
  "Windows 阶段聚合门禁只能生成一次 typed binding。",
);
assert.doesNotMatch(stageGate, /build:|android|wechat|douyin|web|native-runtime-build-toolchain/u);

console.log("Engine Typed Host Windows V8 阶段聚合门禁契约通过。");

function validateMsgfmtCompiler() {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-msgfmt-"));
  try {
    const poPath = path.join(temporaryDirectory, "fixture.po");
    const moPath = path.join(temporaryDirectory, "fixture.mo");
    fs.writeFileSync(poPath, [
      'msgid ""',
      'msgstr ""',
      '"Content-Type: text/plain; charset=UTF-8\\n"',
      "",
      '#, fuzzy',
      'msgid "discarded"',
      'msgstr "不应写入"',
      "",
      'msgctxt "menu"',
      'msgid "Open"',
      'msgstr "打开"',
      "",
      'msgid "File"',
      'msgid_plural "Files"',
      'msgstr[0] "文件"',
      'msgstr[1] "多个文件"',
      "",
      'msgid "Multi"',
      '"line"',
      'msgstr "多"',
      '"行"',
      "",
    ].join("\n"), "utf8");
    const result = childProcess.spawnSync(
      process.execPath,
      [msgfmtScriptPath, poPath, "--no-hash", "-o", moPath],
      { cwd: root, encoding: "utf8", windowsHide: true },
    );
    assert.equal(result.status, 0, `msgfmt fixture 失败：${result.stderr || result.stdout || ""}`);
    const catalog = readMoCatalog(fs.readFileSync(moPath));
    assert.match(catalog.get(""), /charset=UTF-8/u);
    assert.equal(catalog.has("discarded"), false);
    assert.equal(catalog.get("menu\u0004Open"), "打开");
    assert.equal(catalog.get("File\u0000Files"), "文件\u0000多个文件");
    assert.equal(catalog.get("Multiline"), "多行");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

function validateGodotEditorTranslationPatchRegistry() {
  const registry = JSON.parse(fs.readFileSync(godotPatchRegistryPath, "utf8"));
  assert.equal(registry.schemaVersion, 1);
  assert.equal(registry.godotBaseCommit, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
  for (const candidate of registry.patches) {
    const registeredPath = path.join(root, candidate.file);
    assert.ok(fs.existsSync(registeredPath), `registry patch 不存在：${candidate.file}`);
    assert.equal(candidate.lfSha256, lfSha256(registeredPath), `registry patch 哈希不匹配：${candidate.id}`);
  }
  const entry = registry.patches.find((candidate) => candidate.id === "split-editor-translation-sources");
  assert.ok(entry, "registry 缺少 Windows Editor 翻译拆分 patch");
  assert.equal(entry.file, "third_party/godot-engine-patches/0001-split-editor-translation-sources.patch");
  assert.equal(entry.lfSha256, lfSha256(editorTranslationPatchPath));
  assert.deepEqual(entry.files, [
    {
      path: "editor/SCsub",
      baseLfSha256: "29c358e114b87ecc43d401b3522f294a56b645b66d3360234578b1fc96a801a3",
      patchedLfSha256: "a83c9b277e5d3fe79ae09f1e20bbf5ecb325ec99a801f9ba7d774ef091cfe812",
    },
    {
      path: "editor/editor_builders.py",
      baseLfSha256: "4549dbc1f4ac245ff8d4124d3a81c8d7b38e308d98c99008a976d114fac0f026",
      patchedLfSha256: "25f04be91a5167b2d8ca248e096f656ea459c71de96dddbe7548fbecd3bafee9",
    },
  ]);
  const helperSource = fs.readFileSync(registeredGodotPatchHelperPath, "utf8");
  for (const marker of [
    "godot_engine_patch_source_state_unknown",
    "godot_engine_patch_forward_check_failed",
    "godot_engine_patch_reverse_check_failed",
    "godot_engine_patch_post_apply_hash_mismatch",
  ]) {
    assert.match(helperSource, new RegExp(marker, "u"), `Godot patch 应用器缺少 ${marker}`);
  }
}

function validateRegisteredGodotPatchFailClosed() {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-godot-patch-"));
  const fixtureRoot = path.join(temporaryDirectory, "project");
  const checkoutPath = path.join(temporaryDirectory, "godot");
  const sourceRelativePath = "editor/fixture.py";
  const sourcePath = path.join(checkoutPath, sourceRelativePath);
  const patchRelativePath = "third_party/godot-engine-patches/fixture.patch";
  const patchPath = path.join(fixtureRoot, patchRelativePath);
  const registryPath = path.join(fixtureRoot, "third_party/godot-engine-patches/registry.json");
  const baseSource = "first\nbase\nlast\n";
  const patchedSource = "first\npatched\nlast\n";
  try {
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.mkdirSync(path.dirname(patchPath), { recursive: true });
    fs.writeFileSync(sourcePath, baseSource, "utf8");
    runGit(checkoutPath, ["init", "-q"]);
    runGit(checkoutPath, ["config", "user.email", "fixture@jsbradge.invalid"]);
    runGit(checkoutPath, ["config", "user.name", "JsBradge Fixture"]);
    runGit(checkoutPath, ["add", sourceRelativePath]);
    runGit(checkoutPath, ["commit", "-q", "-m", "fixture base"]);
    const baseCommit = runGit(checkoutPath, ["rev-parse", "HEAD"]).trim();

    fs.writeFileSync(sourcePath, patchedSource, "utf8");
    const patchSource = runGit(checkoutPath, ["diff", "--no-ext-diff", "--", sourceRelativePath]);
    fs.writeFileSync(patchPath, patchSource, "utf8");
    fs.writeFileSync(sourcePath, baseSource, "utf8");
    fs.writeFileSync(registryPath, `${JSON.stringify({
      schemaVersion: 1,
      godotBaseCommit: baseCommit,
      patches: [{
        id: "fixture",
        file: patchRelativePath,
        lfSha256: lfSha256Text(patchSource),
        files: [{
          path: sourceRelativePath,
          baseLfSha256: lfSha256Text(baseSource),
          patchedLfSha256: lfSha256Text(patchedSource),
        }],
      }],
    }, null, 2)}\n`, "utf8");

    const options = {
      root: fixtureRoot,
      godotSourceDir: checkoutPath,
      registryPath,
      patchId: "fixture",
    };
    assert.throws(
      () => ensureRegisteredGodotPatch({ ...options, apply: false }),
      /godot_engine_patch_not_applied/u,
    );
    const applied = ensureRegisteredGodotPatch({ ...options, apply: true });
    assert.equal(applied.sourceState, "patched");
    assert.equal(applied.reverseCheckPassed, true);
    assert.equal(lfSha256(sourcePath), lfSha256Text(patchedSource));
    assert.equal(ensureRegisteredGodotPatch({ ...options, apply: false }).sourceState, "patched");

    fs.appendFileSync(sourcePath, "unknown\n", "utf8");
    assert.throws(
      () => ensureRegisteredGodotPatch({ ...options, apply: false }),
      /godot_engine_patch_source_state_unknown/u,
    );
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

function runGit(cwd, arguments_) {
  const result = childProcess.spawnSync("git", arguments_, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, `git ${arguments_.join(" ")} 失败：${result.stderr || result.stdout || ""}`);
  return String(result.stdout || "");
}

function lfSha256(filePath) {
  const normalized = fs.readFileSync(filePath, "utf8").replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
  return lfSha256Text(normalized);
}

function lfSha256Text(value) {
  const normalized = String(value).replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function readMoCatalog(buffer) {
  assert.equal(buffer.readUInt32LE(0), 0x950412de, "MO magic 不正确");
  assert.equal(buffer.readUInt32LE(4), 0, "MO revision 必须为 0");
  const count = buffer.readUInt32LE(8);
  const originalTable = buffer.readUInt32LE(12);
  const translationTable = buffer.readUInt32LE(16);
  const catalog = new Map();
  for (let index = 0; index < count; index += 1) {
    const originalLength = buffer.readUInt32LE(originalTable + index * 8);
    const originalOffset = buffer.readUInt32LE(originalTable + index * 8 + 4);
    const translationLength = buffer.readUInt32LE(translationTable + index * 8);
    const translationOffset = buffer.readUInt32LE(translationTable + index * 8 + 4);
    catalog.set(
      buffer.subarray(originalOffset, originalOffset + originalLength).toString("utf8"),
      buffer.subarray(translationOffset, translationOffset + translationLength).toString("utf8"),
    );
  }
  return catalog;
}
