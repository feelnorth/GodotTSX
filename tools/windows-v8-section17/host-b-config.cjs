"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const {
  artifactPath: DEFAULT_HOST_A_PATH,
  provenancePath: DEFAULT_HOST_A_PROVENANCE_PATH,
} = require("../windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const {
  windowsV8RuntimeArtifactDefinition,
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const OFFICIAL_RELEASE_TAG = "4.6.2-stable";
const OFFICIAL_RELEASE_BASE_URL =
  "https://github.com/godotengine/godot-builds/releases/download/4.6.2-stable/";
const OFFICIAL_SUMS_URL = `${OFFICIAL_RELEASE_BASE_URL}SHA512-SUMS.txt`;
const OFFICIAL_EDITOR_ZIP_NAME = "Godot_v4.6.2-stable_mono_win64.zip";
const OFFICIAL_EDITOR_SHA512 =
  "4b99c9a34e585c64a3838f34b0e67e4e029c978ff1ac25d357be2449bd5fafafac068f2a37c0c16a00b771683259cf867bfd027cc1d9814dab631f4516382efd";
const OFFICIAL_EDITOR_EXE_SHA256 =
  "9dece0030aca9d4bb0d47f50ae8529cfaec6520eb7b3a7056193fb44e9e2fc27";
const OFFICIAL_TEMPLATES_TPZ_NAME = "Godot_v4.6.2-stable_mono_export_templates.tpz";
const OFFICIAL_TEMPLATES_SHA512 =
  "8a250be6faf45fd3e590d2c5f68c7a77a7b0a6c2c97cd67cf5322ca9cecec66e8b37749e2544dfa3b03bab18d38e58532561b3d8a27e19be2e0097d9977cfeec";
const OFFICIAL_WINDOWS_RELEASE_TEMPLATE_SHA256 =
  "fe1c9fc57e1f97b3b1143a7120cb16e4afaf35655bceaf0e5d7d374c8cfe09fa";
const EXPECTED_DOTNET_TARGET_FRAMEWORK = "net8.0";

function hashFileStream(filePath, algorithm = "sha256") {
  const fd = fs.openSync(filePath, "r");
  const buffer = Buffer.allocUnsafe(4 * 1024 * 1024);
  const hash = crypto.createHash(algorithm);
  try {
    for (;;) {
      const readBytes = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!readBytes) break;
      hash.update(buffer.subarray(0, readBytes));
    }
    return hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

function sha256File(filePath) {
  return hashFileStream(filePath, "sha256");
}

function assertNonGodotExecutableName(executablePath, label = "host executable") {
  const baseName = path.basename(executablePath);
  assert.equal(
    baseName.toLowerCase().startsWith("godot"),
    false,
    `${label} 文件名不得以 godot 开头：${baseName}`,
  );
}

function resolveOutsideRepoHostBRoot(customRoot) {
  const candidate = path.resolve(
    customRoot || process.env.GODOTTSX_HOST_B_ROOT || path.resolve(root, "..", "godot-4.6.2-dotnet"),
  );
  const repoReal = fs.realpathSync.native(root).toLowerCase();
  assert.ok(fs.existsSync(candidate), `宿主 B 目录不存在（须位于仓库外）：${candidate}`);
  const hostReal = fs.realpathSync.native(candidate).toLowerCase();
  assert.equal(
    hostReal === repoReal || hostReal.startsWith(repoReal + path.sep),
    false,
    `宿主 B 必须存放在仓库之外：${candidate}`,
  );
  return candidate;
}

function inspectDotnetToolchain() {
  const versionResult = cp.spawnSync("dotnet", ["--version"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    timeout: 30000,
  });
  assert.ifError(versionResult.error);
  assert.equal(versionResult.status, 0, `dotnet --version 失败：${versionResult.stderr}`);
  const sdkVersion = String(versionResult.stdout || "").trim();
  assert.match(sdkVersion, /^\d+\.\d+\.\d+/, `无法识别 .NET SDK 版本：${sdkVersion}`);
  return {
    sdkVersion,
    targetFramework: EXPECTED_DOTNET_TARGET_FRAMEWORK,
    godotNetSdkVersion: "4.6.2",
    configuration: "ExportRelease",
    runtimeSettings: "default (TieredCompilation default enabled, no custom DOTNET_* / COMPlus_* overrides)",
  };
}

function inspectHostB(options = {}) {
  const hostBRoot = resolveOutsideRepoHostBRoot(options.hostBRoot);
  const sumsPath = path.join(hostBRoot, "SHA512-SUMS.txt");
  const editorZipPath = path.join(hostBRoot, OFFICIAL_EDITOR_ZIP_NAME);
  const tpzPath = path.join(hostBRoot, OFFICIAL_TEMPLATES_TPZ_NAME);
  const editorDir = path.join(hostBRoot, "editor", "Godot_v4.6.2-stable_mono_win64");
  const originalEditorExe = path.join(editorDir, "Godot_v4.6.2-stable_mono_win64.exe");
  const renamedEditorExe = path.join(editorDir, "hostb_mono_editor_win64.exe");
  const nupkgDir = path.join(editorDir, "GodotSharp", "Tools", "nupkgs");
  const templatesDir = path.join(hostBRoot, "export_templates");
  const releaseTemplateExe = path.join(templatesDir, "windows_release_x86_64.exe");
  const icudtPath = path.join(templatesDir, "icudt_godot.dat");

  for (const requiredFile of [sumsPath, editorZipPath, tpzPath, originalEditorExe, releaseTemplateExe, icudtPath]) {
    assert.ok(fs.existsSync(requiredFile), `宿主 B 缺少必需文件：${requiredFile}`);
  }
  assert.ok(fs.existsSync(nupkgDir), `宿主 B 缺少离线 NuGet 目录：${nupkgDir}`);

  const sumsText = fs.readFileSync(sumsPath, "utf8");
  const sumsMap = new Map();
  for (const line of sumsText.split(/\r?\n/u)) {
    const match = line.trim().match(/^([0-9a-f]{128})\s+(\S+)$/u);
    if (match) sumsMap.set(match[2], match[1]);
  }
  assert.equal(sumsMap.get(OFFICIAL_EDITOR_ZIP_NAME), OFFICIAL_EDITOR_SHA512, "SHA512-SUMS.txt 编辑器校验和异常");
  assert.equal(sumsMap.get(OFFICIAL_TEMPLATES_TPZ_NAME), OFFICIAL_TEMPLATES_SHA512, "SHA512-SUMS.txt 导出模板校验和异常");

  if (options.verifyArchivesSha512 === true) {
    assert.equal(hashFileStream(editorZipPath, "sha512"), OFFICIAL_EDITOR_SHA512, "编辑器压缩包 SHA512 不匹配");
    assert.equal(hashFileStream(tpzPath, "sha512"), OFFICIAL_TEMPLATES_SHA512, "导出模板 TPZ SHA512 不匹配");
  }

  const editorSha256 = sha256File(originalEditorExe);
  assert.equal(editorSha256, OFFICIAL_EDITOR_EXE_SHA256, "宿主 B .NET 编辑器 EXE SHA256 不匹配");
  if (!fs.existsSync(renamedEditorExe) || sha256File(renamedEditorExe) !== editorSha256) {
    fs.copyFileSync(originalEditorExe, renamedEditorExe);
  }
  assertNonGodotExecutableName(renamedEditorExe, "宿主 B 改名编辑器");
  assert.equal(sha256File(renamedEditorExe), OFFICIAL_EDITOR_EXE_SHA256);

  const releaseTemplateSha256 = sha256File(releaseTemplateExe);
  assert.equal(
    releaseTemplateSha256,
    OFFICIAL_WINDOWS_RELEASE_TEMPLATE_SHA256,
    "宿主 B Windows release 导出模板 SHA256 不匹配",
  );

  const dotnet = inspectDotnetToolchain();
  return {
    releaseTag: OFFICIAL_RELEASE_TAG,
    outsideRepoRoot: hostBRoot,
    outsideRepoVerified: true,
    checksumsFile: {
      url: OFFICIAL_SUMS_URL,
      path: sumsPath,
      sha256: sha256File(sumsPath),
    },
    editorArchive: {
      url: OFFICIAL_RELEASE_BASE_URL + OFFICIAL_EDITOR_ZIP_NAME,
      fileName: OFFICIAL_EDITOR_ZIP_NAME,
      path: editorZipPath,
      bytes: fs.statSync(editorZipPath).size,
      officialSha512: OFFICIAL_EDITOR_SHA512,
    },
    exportTemplatesArchive: {
      url: OFFICIAL_RELEASE_BASE_URL + OFFICIAL_TEMPLATES_TPZ_NAME,
      fileName: OFFICIAL_TEMPLATES_TPZ_NAME,
      path: tpzPath,
      bytes: fs.statSync(tpzPath).size,
      officialSha512: OFFICIAL_TEMPLATES_SHA512,
    },
    editorExecutable: {
      originalPath: originalEditorExe,
      renamedPath: renamedEditorExe,
      bytes: fs.statSync(renamedEditorExe).size,
      sha256: editorSha256,
    },
    releaseTemplateExecutable: {
      path: releaseTemplateExe,
      bytes: fs.statSync(releaseTemplateExe).size,
      sha256: releaseTemplateSha256,
    },
    nupkgDir,
    dotnet,
  };
}

function stageRenamedHostA(stageDir) {
  const provenance = JSON.parse(fs.readFileSync(DEFAULT_HOST_A_PROVENANCE_PATH, "utf8"));
  const origSha = sha256File(DEFAULT_HOST_A_PATH);
  assert.equal(origSha, provenance.artifactSha256, "宿主 A 原始二进制 SHA256 与 provenance 不符");
  const renamedPath = path.join(stageDir, "hosta_e1_common_v8136.exe");
  assertNonGodotExecutableName(renamedPath, "宿主 A 改名副本");
  fs.mkdirSync(path.dirname(renamedPath), { recursive: true });
  if (!fs.existsSync(renamedPath) || sha256File(renamedPath) !== origSha) {
    fs.copyFileSync(DEFAULT_HOST_A_PATH, renamedPath);
  }
  const stagedSha = sha256File(renamedPath);
  assert.equal(stagedSha, origSha, "宿主 A 改名副本 SHA256 不匹配");
  return {
    originalPath: DEFAULT_HOST_A_PATH,
    renamedPath,
    sha256: stagedSha,
    provenancePath: DEFAULT_HOST_A_PROVENANCE_PATH,
    godotJsSourceCommit: provenance.godotJsSourceCommit,
    v8Version: provenance.v8Dependency?.version,
  };
}

function inspectSpeedReleaseRuntime() {
  const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", directEngineCalls: false });
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: def.artifactPath,
    artifactLabel: def.artifactLabel,
    requireProvenance: true,
    expectedBuild: def.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  const sha256 = sha256File(def.artifactPath);
  const provenance = JSON.parse(fs.readFileSync(`${def.artifactPath}.provenance.json`, "utf8"));
  assert.equal(provenance.artifactSha256, sha256);
  return {
    artifactPath: def.artifactPath,
    provenancePath: `${def.artifactPath}.provenance.json`,
    sha256,
    sourceFingerprint: provenance.sourceFingerprint,
    build: provenance.build,
  };
}

function verifyExecutableShaBeforeAndAfter(executablePath, expectedSha256, runCallback) {
  assertNonGodotExecutableName(executablePath);
  const beforeSha256 = sha256File(executablePath);
  assert.equal(beforeSha256, expectedSha256, `运行前宿主 SHA256 不匹配：${executablePath}`);
  const outcome = runCallback();
  const afterSha256 = sha256File(executablePath);
  assert.equal(afterSha256, expectedSha256, `运行后宿主 SHA256 发生变化：${executablePath}`);
  return {
    outcome,
    hostIntegrity: {
      executablePath,
      executableName: path.basename(executablePath),
      startsWithGodot: false,
      expectedSha256,
      beforeSha256,
      afterSha256,
      matched: beforeSha256 === expectedSha256 && afterSha256 === expectedSha256,
    },
  };
}

function createWindowsExportPresetsCfg({
  presetName = "Windows Desktop",
  releaseTemplatePath,
  exportExePath,
  includeFilter = "",
  excludeFilter = "",
}) {
  const normTemplate = releaseTemplatePath.replace(/\\/gu, "/");
  const normExport = exportExePath.replace(/\\/gu, "/");
  return [
    "[preset.0]",
    "",
    `name="${presetName}"`,
    'platform="Windows Desktop"',
    "runnable=true",
    "dedicated_server=false",
    'custom_features=""',
    'export_filter="all_resources"',
    `include_filter="${includeFilter}"`,
    `exclude_filter="${excludeFilter}"`,
    `export_path="${normExport}"`,
    'encryption_include_filters=""',
    'encryption_exclude_filters=""',
    "encrypt_pck=false",
    "encrypt_directory=false",
    "",
    "[preset.0.options]",
    "",
    'custom_template/debug=""',
    `custom_template/release="${normTemplate}"`,
    "debug/export_console_wrapper=0",
    "binary_format/embed_pck=false",
    'binary_format/architecture="x86_64"',
    "texture_format/s3tc_bptc=true",
    "texture_format/etc2_astc=false",
    "codesign/enable=false",
    "application/modify_resources=false",
    'application/icon=""',
    'application/file_version=""',
    'application/product_version=""',
    'application/company_name=""',
    'application/product_name="Section17HostB"',
    'application/file_description="Section17HostB"',
    'application/copyright=""',
    'application/trademarks=""',
    "",
  ].join("\n");
}

function writeCSharpProjectScaffolding(projectDir, assemblyName, nupkgDir) {
  fs.mkdirSync(projectDir, { recursive: true });
  const escapedNupkg = nupkgDir.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;");
  fs.writeFileSync(
    path.join(projectDir, "nuget.config"),
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<configuration>",
      "  <packageSources>",
      `    <add key="godot-local" value="${escapedNupkg}" />`,
      "  </packageSources>",
      "</configuration>",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, `${assemblyName}.csproj`),
    [
      '<Project Sdk="Godot.NET.Sdk/4.6.2">',
      "  <PropertyGroup>",
      `    <TargetFramework>${EXPECTED_DOTNET_TARGET_FRAMEWORK}</TargetFramework>`,
      "    <EnableDynamicLoading>true</EnableDynamicLoading>",
      "    <Nullable>disable</Nullable>",
      "  </PropertyGroup>",
      "</Project>",
      "",
    ].join("\n"),
    "utf8",
  );
  const slnNewRes = cp.spawnSync(
    "dotnet",
    ["new", "sln", "-n", assemblyName, "--format", "sln", "--force"],
    { cwd: projectDir, encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  assert.ifError(slnNewRes.error);
  assert.equal(slnNewRes.status, 0, `dotnet new sln 失败:\n${slnNewRes.stdout}\n${slnNewRes.stderr}`);
  const slnAddRes = cp.spawnSync(
    "dotnet",
    ["sln", `${assemblyName}.sln`, "add", `${assemblyName}.csproj`],
    { cwd: projectDir, encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  assert.ifError(slnAddRes.error);
  assert.equal(slnAddRes.status, 0, `dotnet sln add 失败:\n${slnAddRes.stdout}\n${slnAddRes.stderr}`);
}

function exportHostBPackage({
  hostB,
  projectDir,
  exportDir,
  exeBaseName,
  presetName = "Windows Desktop",
  includeFilter = "",
  excludeFilter = "",
  isCSharp = false,
  assemblyName = "",
}) {
  assert.ok(!exeBaseName.toLowerCase().startsWith("godot"), `导出文件名不得以 godot 开头：${exeBaseName}`);
  fs.rmSync(exportDir, { recursive: true, force: true });
  fs.mkdirSync(exportDir, { recursive: true });
  const exportExePath = path.join(exportDir, `${exeBaseName}.exe`);
  const exportPckPath = path.join(exportDir, `${exeBaseName}.pck`);

  fs.writeFileSync(
    path.join(projectDir, "export_presets.cfg"),
    createWindowsExportPresetsCfg({
      presetName,
      releaseTemplatePath: hostB.releaseTemplateExecutable.path,
      exportExePath,
      includeFilter,
      excludeFilter,
    }),
    "utf8",
  );

  // Bare Host B test projects export without enabling GodotTSXUniversalExporter;
  // remove bundle/.gdignore so Godot's native PCK exporter packs bundle/** per includeFilter.
  const bundleGdIgnorePath = path.join(projectDir, "bundle", ".gdignore");
  if (fs.existsSync(bundleGdIgnorePath)) {
    fs.rmSync(bundleGdIgnorePath, { force: true });
  }

  if (isCSharp) {
    assert.ok(assemblyName, "C# 导出必须指定 assemblyName");
    const buildRes = cp.spawnSync(
      "dotnet",
      ["build", `${assemblyName}.csproj`, "-c", "ExportRelease", "--nologo"],
      {
        cwd: projectDir,
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
      },
    );
    assert.ifError(buildRes.error);
    assert.equal(
      buildRes.status,
      0,
      `C# ExportRelease 预编译失败:\n${buildRes.stdout}\n${buildRes.stderr}`,
    );
  }

  const editorIntegrityPre = sha256File(hostB.editorExecutable.renamedPath);
  assert.equal(editorIntegrityPre, hostB.editorExecutable.sha256);

  const importRes = cp.spawnSync(
    hostB.editorExecutable.renamedPath,
    ["--headless", "--path", projectDir, "--editor", "--quit-after", "2"],
    {
      cwd: projectDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 180000,
    },
  );
  assert.ifError(importRes.error);
  assert.equal(importRes.status, 0, `宿主 B 导入工程失败:\n${importRes.stdout}\n${importRes.stderr}`);

  const exportRes = cp.spawnSync(
    hostB.editorExecutable.renamedPath,
    ["--headless", "--path", projectDir, "--export-release", presetName, exportExePath],
    {
      cwd: projectDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 300000,
    },
  );
  assert.ifError(exportRes.error);
  assert.equal(exportRes.status, 0, `宿主 B 导出工程失败:\n${exportRes.stdout}\n${exportRes.stderr}`);
  assert.equal(sha256File(hostB.editorExecutable.renamedPath), hostB.editorExecutable.sha256);

  assert.ok(fs.existsSync(exportExePath), `导出后缺少 EXE：${exportExePath}`);
  assert.ok(fs.existsSync(exportPckPath), `导出后缺少 PCK：${exportPckPath}`);
  const exportCombinedLog = `${exportRes.stdout || ""}\n${exportRes.stderr || ""}`;
  assert.doesNotMatch(
    exportCombinedLog,
    /ERROR: Export \.NET Project|Failed to build project/u,
    `宿主 B 导出日志包含 .NET 构建错误:\n${exportCombinedLog}`,
  );
  if (isCSharp) {
    const dataDir = path.join(exportDir, `data_${assemblyName}_windows_x86_64`);
    assert.ok(fs.existsSync(dataDir), `C# 导出缺少 .NET 数据目录：${dataDir}`);
  }
  const exportedExeSha256 = sha256File(exportExePath);
  assert.equal(
    exportedExeSha256,
    hostB.releaseTemplateExecutable.sha256,
    `导出的宿主 B EXE SHA256 (${exportedExeSha256}) 与官方 windows_release_x86_64.exe 不一致`,
  );

  return {
    exportDir,
    exportExePath,
    exportPckPath,
    exportExeSha256: exportedExeSha256,
    exportPckSha256: sha256File(exportPckPath),
    importLog: `${importRes.stdout || ""}\n${importRes.stderr || ""}`,
    exportLog: `${exportRes.stdout || ""}\n${exportRes.stderr || ""}`,
  };
}

module.exports = {
  EXPECTED_DOTNET_TARGET_FRAMEWORK,
  OFFICIAL_EDITOR_EXE_SHA256,
  OFFICIAL_EDITOR_SHA512,
  OFFICIAL_EDITOR_ZIP_NAME,
  OFFICIAL_RELEASE_BASE_URL,
  OFFICIAL_RELEASE_TAG,
  OFFICIAL_SUMS_URL,
  OFFICIAL_TEMPLATES_SHA512,
  OFFICIAL_TEMPLATES_TPZ_NAME,
  OFFICIAL_WINDOWS_RELEASE_TEMPLATE_SHA256,
  assertNonGodotExecutableName,
  createWindowsExportPresetsCfg,
  exportHostBPackage,
  hashFileStream,
  inspectDotnetToolchain,
  inspectHostB,
  inspectSpeedReleaseRuntime,
  resolveOutsideRepoHostBRoot,
  sha256File,
  stageRenamedHostA,
  verifyExecutableShaBeforeAndAfter,
  writeCSharpProjectScaffolding,
};
