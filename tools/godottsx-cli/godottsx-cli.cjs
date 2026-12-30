#!/usr/bin/env node
"use strict";

const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const repoRoot = path.resolve(__dirname, "../..");

const _lazyModuleCache = new Map();
function loadToolModule(relPath, featureHint = "") {
  if (_lazyModuleCache.has(relPath)) {
    return _lazyModuleCache.get(relPath);
  }
  const absPath = path.resolve(__dirname, relPath);
  if (!fs.existsSync(absPath)) {
    const suffix = featureHint ? `（${featureHint} 需要完整 GodotTSX 源码仓库或对应扩展模块）` : "";
    throw new Error(`当前工具链缺少模块 ${relPath}${suffix}：${absPath}`);
  }
  const mod = require(absPath);
  _lazyModuleCache.set(relPath, mod);
  return mod;
}

function getDownloadRuntimeBinariesMod() {
  return loadToolModule("../native-runtime-build-toolchain/download-runtime-binaries.cjs", "运行时安装与检查");
}
function getWebExportPresetMod() {
  return loadToolModule("./web-export-preset.cjs", "Web 导出预设与静态模板校验");
}
function getStandaloneWindowsExportMod() {
  return loadToolModule("./standalone-windows-export.cjs", "独立 Windows 导出与补丁");
}
function getProjectTypeScriptMod() {
  return loadToolModule("../godottsx-script-metadata/project-typescript.cjs", "TypeScript 工程扫描");
}
function getLifecycleMigrationMod() {
  return loadToolModule("../godottsx-script-metadata/lifecycle-migration.cjs", "生命周期校验与迁移");
}
function getScriptMetadataMod() {
  return loadToolModule("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs", "TS 脚本元数据解析");
}
function getTrimMod() {
  return loadToolModule("../godottsx-trim/trim-config-and-scanner.cjs", "引擎裁剪配置与扫描");
}
function getProjectTypesMod() {
  return loadToolModule("../godottsx-project-types/generate-project-env-dts.cjs", "工程类型提示生成");
}
function getVectorScalarizerMod() {
  return loadToolModule("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs", "向量标量化优化");
}
function getBundleCryptoMod() {
  return loadToolModule("../godottsx-bundle-crypto/godottsx-bundle-crypto.cjs", "商业保护与导出");
}
function getObfuscatorMod() {
  return loadToolModule("../godottsx-obfuscator/ast-obfuscator.cjs", "商业代码混淆");
}
function getAotCompilerMod() {
  return loadToolModule("../godottsx-aot/compile-ts-aot.cjs", "原生 AOT 编译");
}
function getAotLinkerMod() {
  return loadToolModule("../godottsx-aot/link-monolithic-native-runtime.cjs", "原生 AOT 链接");
}
function getMiniGameSdkSlimMod() {
  return loadToolModule("../build-minigame-js-resources/build-minigame-js-resources.cjs", "Release SDK 源码裁剪");
}
function getTrimmedNativeMod() {
  return loadToolModule("../native-binding-tree-shaker/build-trimmed-native-runtime.cjs", "原生绑定裁剪");
}
function getHotUpdateCompilerMod() {
  return loadToolModule("../godottsx-hotupdate/compile-hotupdate-bundle.cjs", "热更新包构建");
}
function getHotUpdateSymbolicateMod() {
  return loadToolModule("../godottsx-hotupdate/symbolicate-hotupdate-error.cjs", "热更新符号化");
}
function getMiniGamePlatformRegistryMod() {
  return loadToolModule("../../mini-game-host/shared-sdk/platform-registry.js", "小游戏平台导出");
}
function getHarmonyOsMod() {
  return loadToolModule("../package-harmonyos-next/prepare-harmonyos-next.cjs", "HarmonyOS NEXT 导出");
}
function getRpkBuilderMod() {
  return loadToolModule("../package-domestic-minigame/rpk-builder.cjs", "快游戏证书与构建");
}
function getOpenDevToolsMod() {
  return loadToolModule("../package-domestic-minigame/open-platform-devtools.cjs", "打开平台开发者工具");
}
function getMiniGameAuditorMod() {
  return loadToolModule("../package-domestic-minigame/minigame-package-auditor.cjs", "小游戏包体审计");
}
function getExportProfilesStoreMod() {
  return loadToolModule("../minigame-project-config/export-profiles-store.cjs", "多平台导出配置");
}
function getWebH5PackagerMod() {
  return loadToolModule("../package-web-h5/package-web-h5.cjs", "Web H5 打包");
}
function getAssetBundleConfigMod() {
  return loadToolModule("../godottsx-asset-bundle/bundle-config.cjs", "跨平台资源分包配置");
}
function getAssetBundleCompilerMod() {
  return loadToolModule("../godottsx-asset-bundle/compile-asset-bundles.cjs", "跨平台资源分包编译与审计");
}

const scanAllProjectTsFiles = (...args) => getProjectTypeScriptMod().scanAllProjectTsFiles(...args);
const validateProjectHooks = (...args) => getLifecycleMigrationMod().validateProjectHooks(...args);
const migrateProjectHooks = (...args) => getLifecycleMigrationMod().migrateProjectHooks(...args);
const parseTsAuthoringScriptMetadata = (...args) => getScriptMetadataMod().parseTsAuthoringScriptMetadata(...args);
const generateCustomPyFromTrimConfig = (...args) => getTrimMod().generateCustomPyFromTrimConfig(...args);
const normalizeTrimConfig = (...args) => getTrimMod().normalizeTrimConfig(...args);
const scanProjectTrimConflicts = (...args) => getTrimMod().scanProjectTrimConflicts(...args);
const ensureVscodeCodeSnippets = (...args) => getProjectTypesMod().ensureVscodeCodeSnippets(...args);
const generateProjectEnvDts = (...args) => getProjectTypesMod().generateProjectEnvDts(...args);
const scalarizeTsVectorSource = (...args) => getVectorScalarizerMod().scalarizeTsVectorSource(...args);
const slimTranspiledSdkDirectoryForProject = (...args) => getMiniGameSdkSlimMod().slimTranspiledSdkDirectoryForProject(...args);
const buildTrimmedNativeRuntime = (...args) => getTrimmedNativeMod().buildTrimmedNativeRuntime(...args);
const scanProjectGodotClassClosure = (...args) => getTrimmedNativeMod().scanProjectGodotClassClosure(...args);
const compileProjectMinigameHotUpdateJse = (...args) => getHotUpdateCompilerMod().compileProjectMinigameHotUpdateJse(...args);
const symbolicateHotUpdateCrash = (...args) => getHotUpdateSymbolicateMod().symbolicateHotUpdateCrash(...args);
const runPrepareHarmonyOsNext = (...args) => getHarmonyOsMod().runPrepareHarmonyOsNext(...args);
const generateQuickGameReleaseSigningFiles = (...args) => getRpkBuilderMod().generateQuickGameReleaseSigningFiles(...args);
const openPlatformDevTools = (...args) => getOpenDevToolsMod().openPlatformDevTools(...args);
const auditMiniGamePackageAndAssets = (...args) => getMiniGameAuditorMod().auditMiniGamePackageAndAssets(...args);
const loadProjectExportProfiles = (...args) => getExportProfilesStoreMod().loadProjectExportProfiles(...args);
const packageWebH5 = (...args) => getWebH5PackagerMod().packageWebH5(...args);
const compileBytecodeAndMetadataViaGodot = (...args) => getBundleCryptoMod().compileBytecodeAndMetadataViaGodot(...args);
const computePeTextSectionInfo = (...args) => getBundleCryptoMod().computePeTextSectionInfo(...args);
const ensureProjectEd25519SigningKey = (...args) => getBundleCryptoMod().ensureProjectEd25519SigningKey(...args);
const ensureProjectReleaseKey = (...args) => getBundleCryptoMod().ensureProjectReleaseKey(...args);
const escapeNonAsciiJsSource = (...args) => getBundleCryptoMod().escapeNonAsciiJsSource(...args);
const packProtectedBundleJse = (...args) => getBundleCryptoMod().packProtectedBundleJse(...args);
const resolveGodotEditorExecutable = (...args) => getBundleCryptoMod().resolveGodotEditorExecutable(...args);
const resolveWindowsCompilerDllPath = (...args) => getBundleCryptoMod().resolveWindowsCompilerDllPath(...args);
const resolveWindowsReleaseTemplateExe = (...args) => getBundleCryptoMod().resolveWindowsReleaseTemplateExe(...args);
const resolveWindowsShippingDllPath = (...args) => getBundleCryptoMod().resolveWindowsShippingDllPath(...args);
const stampShippingDllKey = (...args) => getBundleCryptoMod().stampShippingDllKey(...args);
const stampShippingElfKey = (...args) => getBundleCryptoMod().stampShippingElfKey(...args);
const obfuscateAndAnonymizeSdkModules = (...args) => getObfuscatorMod().obfuscateAndAnonymizeSdkModules(...args);
const obfuscateAndMergeBusinessModules = (...args) => getObfuscatorMod().obfuscateAndMergeBusinessModules(...args);
const analyzeAndCompileProjectMonolithicAot = (...args) => getAotCompilerMod().analyzeAndCompileProjectMonolithicAot(...args);
const selectProjectPureAotFiles = (...args) => getAotCompilerMod().selectProjectPureAotFiles(...args);
const compileProjectAotStaticCpp = (...args) => getAotCompilerMod().compileProjectAotStaticCpp(...args);
const linkMonolithicNativeRuntime = (...args) => getAotLinkerMod().linkMonolithicNativeRuntime(...args);
const writeStampedLinkProvenance = (...args) => getAotLinkerMod().writeStampedLinkProvenance(...args);
const activateStandaloneRuntimeProfile = (...args) => getDownloadRuntimeBinariesMod().activateStandaloneRuntimeProfile(...args);
const checkProjectPlatformBinaries = (...args) => getDownloadRuntimeBinariesMod().checkProjectPlatformBinaries(...args);
const detectHostDesktopPlatform = (...args) => getDownloadRuntimeBinariesMod().detectHostDesktopPlatform(...args);
const detectInstalledHostBindingProfile = (...args) => getDownloadRuntimeBinariesMod().detectInstalledHostBindingProfile(...args);
const downloadRuntimeBinaries = (...args) => getDownloadRuntimeBinariesMod().downloadRuntimeBinaries(...args);
const getPlatformSentinelPath = (...args) => getDownloadRuntimeBinariesMod().getPlatformSentinelPath(...args);
const isNonEmptyFile = (...args) => getDownloadRuntimeBinariesMod().isNonEmptyFile(...args);
const isPlatformRuntimeInstalled = (...args) => getDownloadRuntimeBinariesMod().isPlatformRuntimeInstalled(...args);
const resolveCacheRoot = (...args) => getDownloadRuntimeBinariesMod().resolveCacheRoot(...args);
const resolveVersionCacheDir = (...args) => getDownloadRuntimeBinariesMod().resolveVersionCacheDir(...args);

function isSourceRepoRoot(rootDir = repoRoot) {
  return (
    fs.existsSync(path.join(rootDir, "js-core", "index.ts")) &&
    fs.existsSync(path.join(rootDir, "godot-js-bridge-demo", "project.godot"))
  );
}

function readStandaloneToolchainManifest(rootDir = repoRoot) {
  const manifestPath = path.join(rootDir, "prebuilt", "toolchain-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function sameResolvedPath(a, b) {
  const absA = path.resolve(a);
  const absB = path.resolve(b);
  if (fs.existsSync(absA) && fs.existsSync(absB)) {
    try {
      const realA = fs.realpathSync(absA);
      const realB = fs.realpathSync(absB);
      return process.platform === "win32"
        ? realA.toLowerCase() === realB.toLowerCase()
        : realA === realB;
    } catch {
      // fall back to normalized path comparison
    }
  }
  return process.platform === "win32"
    ? absA.toLowerCase() === absB.toLowerCase()
    : absA === absB;
}

const SDK_MODULES = Object.freeze([
  "godottsx/async-module-loader.js",
  "godottsx/behaviour-runtime.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/generated/godot.full.public.js",
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-variant-types.js",
  "godottsx/index.js",
  "godottsx/struct-view.js",
  "godottsx/hot-update.js",
  "godottsx/asset-bundle.js",
  "godottsx/worker-runtime.js",
]);

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 2) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0] || "help", positionals: positionals.slice(1), flags };
}

function copyTree(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(s, d);
    } else {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(s, d);
    }
  }
}

function copyDtsFiles(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  if (sameResolvedPath(srcDir, dstDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDtsFiles(s, d);
    } else if (entry.name.endsWith(".d.ts")) {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(s, d);
    }
  }
}

function copyFileSafeOnWindows(src, dst) {
  if (path.resolve(src) === path.resolve(dst)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.copyFileSync(src, dst);
  } catch (err) {
    if (process.platform === "win32" && fs.existsSync(dst) && (err.code === "EBUSY" || err.code === "EPERM")) {
      const dir = path.dirname(dst);
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(".jsb-locked-")) {
          try { fs.unlinkSync(path.join(dir, f)); } catch {}
        }
      }
      const parked = path.join(dir, `.jsb-locked-${process.pid}-${Date.now()}-${path.basename(dst)}`);
      fs.renameSync(dst, parked);
      fs.copyFileSync(src, dst);
      return;
    }
    throw err;
  }
}

function writeFileIfChanged(filePath, content) {
  if (fs.existsSync(filePath)) {
    const prev = fs.readFileSync(filePath, "utf8");
    if (prev === content) {
      return false;
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

function getRepoSdkFingerprint(bindingProfile) {
  const probeFiles = isSourceRepoRoot(repoRoot)
    ? [
        path.join(repoRoot, "js-core/index.ts"),
        path.join(repoRoot, "js-core/behaviour-runtime.ts"),
        path.join(repoRoot, "js-core/generated/godot.typed.generated.ts"),
        path.join(repoRoot, "tools/package-godot-addon/sdk-commonjs-builder.cjs"),
      ]
    : [
        path.join(repoRoot, "prebuilt/toolchain-manifest.json"),
        path.join(repoRoot, "prebuilt/sdk", bindingProfile, "godottsx/index.js"),
        path.join(repoRoot, "prebuilt/sdk", bindingProfile, "godottsx/generated/godot.typed.generated.js"),
      ];
  const parts = [isSourceRepoRoot(repoRoot) ? "source" : "prebuilt", bindingProfile];
  for (const p of probeFiles) {
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      parts.push(`${path.basename(p)}:${st.size}:${Math.trunc(st.mtimeMs)}`);
    }
  }
  return parts.join("|");
}

function isPreservedLegalBlockComment(commentText) {
  if (typeof commentText !== "string" || !commentText.startsWith("/*") || !commentText.endsWith("*/")) {
    return false;
  }
  if (commentText.startsWith("/*!")) {
    return true;
  }
  return /@(?:license|preserve)\b/i.test(commentText);
}

function collectPreservedLegalBlockCommentsFromSourceFile(ts, sourceFile, sourceText) {
  if (
    typeof sourceText !== "string" ||
    !sourceText.includes("/*") ||
    (!sourceText.includes("/*!") && !/@(?:license|preserve)\b/i.test(sourceText))
  ) {
    return [];
  }
  const rangesByStart = new Map();
  const addRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      if (r.kind !== ts.SyntaxKind.MultiLineCommentTrivia) continue;
      if (!rangesByStart.has(r.pos)) {
        rangesByStart.set(r.pos, r.end);
      }
    }
  };
  const visit = (node) => {
    addRanges(ts.getLeadingCommentRanges(sourceText, node.pos));
    addRanges(ts.getTrailingCommentRanges(sourceText, node.end));
    const children = node.getChildren(sourceFile);
    for (let i = 0; i < children.length; i += 1) {
      visit(children[i]);
    }
  };
  visit(sourceFile);
  const sortedStarts = Array.from(rangesByStart.keys()).sort((a, b) => a - b);
  const preserved = [];
  const seen = new Set();
  for (const start of sortedStarts) {
    const text = sourceText.slice(start, rangesByStart.get(start));
    if (!isPreservedLegalBlockComment(text) || seen.has(text)) continue;
    seen.add(text);
    preserved.push(text);
  }
  return preserved;
}

function collectPreservedLegalBlockComments(ts, sourceText, fileName, scriptKind = ts.ScriptKind.JS) {
  if (
    typeof sourceText !== "string" ||
    !sourceText.includes("/*") ||
    (!sourceText.includes("/*!") && !/@(?:license|preserve)\b/i.test(sourceText))
  ) {
    return [];
  }
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  return collectPreservedLegalBlockCommentsFromSourceFile(ts, sf, sourceText);
}

function appendPreservedLegalBlockComments(codeText, preservedComments) {
  if (!Array.isArray(preservedComments) || preservedComments.length === 0) {
    return codeText;
  }
  const body = codeText.endsWith("\n") ? codeText : `${codeText}\n`;
  return `${body}${preservedComments.join("\n")}\n`;
}

function stripJsCommentsWithTs(ts, sourceText, fileName) {
  if (typeof sourceText !== "string" || (!sourceText.includes("//") && !sourceText.includes("/*"))) {
    return sourceText;
  }
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const preserved = collectPreservedLegalBlockCommentsFromSourceFile(ts, sf, sourceText);
  const printed = ts.createPrinter({ removeComments: true }).printFile(sf);
  return appendPreservedLegalBlockComments(printed, preserved);
}

function syncCommonJsSdkInto(targetSdkParentDir, bindingProfile, options = {}) {
  if (bindingProfile !== "compact" && bindingProfile !== "speed") {
    throw new Error(`不支持的 SDK 绑定档位：${bindingProfile}`);
  }
  const removeComments = Boolean(options.removeComments);
  const stampPath = options.stampPath || "";
  const fingerprint = `${getRepoSdkFingerprint(bindingProfile)}|rc=${removeComments ? 1 : 0}`;
  if (stampPath && fs.existsSync(stampPath)) {
    try {
      const stamp = JSON.parse(fs.readFileSync(stampPath, "utf8"));
      const allExist =
        stamp &&
        stamp.fingerprint === fingerprint &&
        fs.existsSync(path.join(targetSdkParentDir, "godottsx/godot.js")) &&
        SDK_MODULES.every((mod) => fs.existsSync(path.join(targetSdkParentDir, mod)));
      if (allExist) {
        return { skipped: true };
      }
    } catch {
      // rebuild SDK directory if stamp is unreadable
    }
  }

  if (!isSourceRepoRoot(repoRoot)) {
    const prebuiltSdkRoot = path.join(repoRoot, "prebuilt", "sdk", bindingProfile);
    if (!fs.existsSync(prebuiltSdkRoot)) {
      throw new Error(`独立工具链缺少预编译 ${bindingProfile} SDK 目录：${prebuiltSdkRoot}`);
    }
    const requiredModules = [...SDK_MODULES, "godottsx/godot.js"];
    for (const mod of requiredModules) {
      const src = path.join(prebuiltSdkRoot, mod);
      if (!fs.existsSync(src) || fs.statSync(src).size === 0) {
        throw new Error(`独立工具链缺少预编译 ${bindingProfile} SDK 模块：${mod}（预期路径：${src}）`);
      }
    }
    const tsForStrip = removeComments ? resolveTypeScriptCompiler(repoRoot) : null;
    if (!sameResolvedPath(prebuiltSdkRoot, targetSdkParentDir)) {
      for (const mod of requiredModules) {
        const src = path.join(prebuiltSdkRoot, mod);
        const dst = path.join(targetSdkParentDir, mod);
        if (sameResolvedPath(src, dst)) continue;
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        if (tsForStrip && mod.endsWith(".js")) {
          const raw = fs.readFileSync(src, "utf8");
          if (raw.includes("//") || raw.includes("/*")) {
            fs.writeFileSync(dst, stripJsCommentsWithTs(tsForStrip, raw, mod), "utf8");
            continue;
          }
        }
        fs.copyFileSync(src, dst);
      }
    }
    if (stampPath) {
      writeFileIfChanged(
        stampPath,
        JSON.stringify({ version: 1, source: "standalone-prebuilt", bindingProfile, fingerprint }, null, 2) + "\n",
      );
    }
    return { skipped: false, source: "standalone-prebuilt" };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-cli-sdk-"));
  try {
    const { buildCurrentCommonJsSdk } = loadToolModule("../package-godot-addon/sdk-commonjs-builder.cjs", "源码 SDK 转译");
    buildCurrentCommonJsSdk(repoRoot, tmpDir, bindingProfile, { modules: [...SDK_MODULES], removeComments });
    for (const mod of [...SDK_MODULES, "godottsx/godot.js"]) {
      const src = path.join(tmpDir, mod);
      const dst = path.join(targetSdkParentDir, mod);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    if (stampPath) {
      writeFileIfChanged(
        stampPath,
        JSON.stringify({ version: 1, source: "source-repo", bindingProfile, fingerprint }, null, 2) + "\n",
      );
    }
    return { skipped: false, source: "source-repo" };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function syncProjectLocalRuntimeProfile(projectDir, bindingProfile) {
  const hostDesktop = detectHostDesktopPlatform(process.platform);
  const res = activateStandaloneRuntimeProfile(projectDir, hostDesktop, bindingProfile, {
    strictDualProfile: true,
  });
  return Array.isArray(res.updatedFiles) ? res.updatedFiles : [];
}

function syncRuntimeBinaries(sourceRepo, projectDir, bindingProfile) {
  const updated = [];
  const demoProject = path.join(sourceRepo, "godot-js-bridge-demo");
  const demoRuntimeBin = path.join(demoProject, "addons/godottsx_runtime/bin");
  const targetBinRoot = path.join(projectDir, "addons/godottsx_runtime/bin");
  const copies = [];

  const isDemo = fs.existsSync(demoProject) && sameResolvedPath(demoProject, projectDir);
  const speed = bindingProfile === "speed";
  const sourceRoot = speed ? path.join(sourceRepo, ".generated-checks/native-runtime-speed") : demoRuntimeBin;
  const variantDir = speed ? "release-v8-speed" : "release-v8";
  const runtimeFiles = [
    ["windows", "godottsx_runtime.dll", ["release", "debug"]],
    ["android", "arm64/libgodottsx_runtime.so", ["release"]],
    ["android", "x86_64/libgodottsx_runtime.so", ["release"]],
  ];
  const hostDesktop = process.platform === "darwin" ? "macos" : process.platform === "linux" ? "linux" : "windows";
  for (const [platform, name, activeDirs] of runtimeFiles) {
    const built = path.join(sourceRoot, platform, variantDir, name);
    let source = built;
    if (speed && !fs.existsSync(built) && !fs.existsSync(built + ".provenance.json")) {
      // 干净检出的仓库保留演示工程实际加载的 speed 副本。
      const shipped = path.join(demoRuntimeBin, platform, "release", name);
      if (fs.existsSync(shipped) && fs.existsSync(shipped + ".provenance.json")) {
        const provenance = JSON.parse(fs.readFileSync(shipped + ".provenance.json", "utf8"));
        if (provenance.build?.bindingProfile === "speed" &&
            provenance.artifactPath === path.relative(sourceRepo, built).split(path.sep).join("/") &&
            provenance.artifactSha256 === sha256FileHex(shipped)) source = shipped;
      }
    }
    const missingRequired = ["", ".provenance.json"].find((suffix) => !fs.existsSync(source + suffix));
    if (missingRequired !== undefined) {
      if (platform === "windows" && hostDesktop !== "windows") {
        // macOS / Linux 开发机按需跳过未下载的 Windows V8 DLL，避免阻断本机 init/upgrade。
        continue;
      }
      throw new Error(
        `Missing ${bindingProfile} runtime file: ${source}${missingRequired}\n` +
          `Hint: Prebuilt native runtime binaries are distributed via GitHub Releases (not committed to git).\n` +
          `Run "npm run download:runtime-binaries" first (or set GODOTTSX_BINARY_MIRROR_URL for a mirror), ` +
          `or build locally via "npm run build:native-runtime-windows-release-v8".`,
      );
    }
    // 仓库演示工程的 release-v8 同时是所有 compact 工程的安装来源。
    if (!isDemo) {
      const installedVariant = path.join(targetBinRoot, platform, "release-v8", name);
      copies.push([source, installedVariant], [source + ".provenance.json", installedVariant + ".provenance.json"]);
    }
    for (const dir of activeDirs) {
      const active = path.join(targetBinRoot, platform, dir, name);
      copies.push([source, active], [source + ".provenance.json", active + ".provenance.json"]);
    }
  }

  // 同步已安装的 macOS Universal (.dylib / JSC) 与 Linux x86_64 (.so) 桌面原生运行时（按需存在即拷贝）
  for (const [deskPlat, libName] of [
    ["macos", "libgodottsx_runtime.dylib"],
    ["linux", "libgodottsx_runtime.so"],
  ]) {
    const srcLib = path.join(demoRuntimeBin, deskPlat, "release", libName);
    if (!fs.existsSync(srcLib)) {
      if (hostDesktop === deskPlat) {
        throw new Error(
          `Missing ${deskPlat} native runtime file: ${srcLib}\n` +
            `Hint: Run "npm run download:runtime-binaries -- --platforms=${deskPlat}" or build locally via ` +
            `"npm run build:native-runtime-${deskPlat}-release".`,
        );
      }
      continue;
    }
    for (const dir of ["release", "debug"]) {
      const dstLib = path.join(targetBinRoot, deskPlat, dir, libName);
      copies.push([srcLib, dstLib]);
      if (fs.existsSync(srcLib + ".provenance.json")) {
        copies.push([srcLib + ".provenance.json", dstLib + ".provenance.json"]);
      }
    }
  }

  copies.push([
    path.join(demoRuntimeBin, "web/release/godottsx_runtime.wasm"),
    path.join(targetBinRoot, "web/release/godottsx_runtime.wasm"),
  ]);
  const shippingRoot = path.join(sourceRepo, ".generated-checks/native-runtime-shipping/windows");
  for (const [profile, variant] of [["compact", "release-v8-shipping"], ["speed", "release-v8-speed-shipping"]]) {
    const source = path.join(shippingRoot, variant, "godottsx_runtime.dll");
    if (!fs.existsSync(source)) continue;
    const installed = path.join(targetBinRoot, "windows/shipping", profile, "godottsx_runtime.dll");
    copies.push([source, installed]);
    if (fs.existsSync(source + ".provenance.json")) {
      copies.push([source + ".provenance.json", installed + ".provenance.json"]);
    } else if (fs.existsSync(installed + ".provenance.json") || isDemo) {
      throw new Error(`Missing ${profile} shipping provenance: ${source}.provenance.json`);
    }
  }

  for (const [src, dst] of copies) {
    if (!fs.existsSync(src)) continue;
    copyFileSafeOnWindows(src, dst);
    updated.push(path.relative(projectDir, dst).replace(/\\/g, "/"));
  }
  return updated;
}

function syncBinariesAndEditor(projectDir, bindingProfile, options = {}) {
  const sourceRepoMode = isSourceRepoRoot(repoRoot);
  const selectionPath = path.join(projectDir, "addons/godottsx_runtime/native-runtime-selection.json");
  const selection = fs.existsSync(selectionPath)
    ? JSON.parse(fs.readFileSync(selectionPath, "utf8"))
    : { engine: "v8", typedHostMode: "public-gdextension" };
  const updated = options.skipRuntimeBinarySync
    ? []
    : sourceRepoMode
      ? syncRuntimeBinaries(repoRoot, projectDir, bindingProfile)
      : syncProjectLocalRuntimeProfile(projectDir, bindingProfile);
  const demoProject = path.join(repoRoot, "godot-js-bridge-demo");
  const isDemo = fs.existsSync(demoProject) && sameResolvedPath(demoProject, projectDir);
  const gdextTarget = path.join(projectDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
  if (fs.existsSync(gdextTarget)) {
    const rawExt = fs.readFileSync(gdextTarget, "utf8");
    const fixedExt = rawExt.replace(/^\s*reloadable\s*=\s*true\s*$/m, "reloadable = false");
    if (fixedExt !== rawExt) {
      fs.writeFileSync(gdextTarget, fixedExt, "utf8");
    }
  }

  // Sync addons/godottsx_editor/（仅源码仓模式同步；从正在运行的编辑器内触发时跳过覆盖，防止 Godot 热重载脚本中断异步回调）
  const editorSrc = path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_editor");
  const editorDst = path.join(projectDir, "addons/godottsx_editor");
  if (sourceRepoMode && fs.existsSync(editorSrc) && !options.skipEditorPluginOverwrite) {
    if (!isDemo) {
      copyTree(editorSrc, editorDst);
    }
    if (!isDemo && !sameResolvedPath(projectDir, repoRoot)) {
      fs.writeFileSync(
        path.join(editorDst, "godottsx_cli_hint.json"),
        JSON.stringify({ cliPath: path.join(repoRoot, "tools/godottsx-cli/godottsx-cli.cjs").replace(/\\/g, "/") }, null, 2) + "\n",
        "utf8",
      );
    }
    updated.push("addons/godottsx_editor/");
  }

  // Sync libs/godottsx/ CommonJS SDK & .d.ts（工具链根可能就是项目 libs/godottsx，通过 prebuilt/ 与路径防重叠保护避免原地覆盖自身）
  const libsGodotTSXDir = path.join(projectDir, "libs/godottsx");
  const sdkParentDir = path.join(libsGodotTSXDir, "sdk");
  syncCommonJsSdkInto(sdkParentDir, bindingProfile);

  const typesDstDir = path.join(libsGodotTSXDir, "types");
  if (sourceRepoMode) {
    copyDtsFiles(path.join(repoRoot, "dist/js-core"), typesDstDir);
  } else {
    const prebuiltTypesDir = path.join(repoRoot, "prebuilt", "types");
    if (
      !fs.existsSync(path.join(prebuiltTypesDir, "index.d.ts")) ||
      !fs.existsSync(path.join(prebuiltTypesDir, "generated", "godot.typed.generated.d.ts"))
    ) {
      throw new Error(`独立工具链缺少预编译 TypeScript 类型声明目录：${prebuiltTypesDir}`);
    }
    copyDtsFiles(prebuiltTypesDir, typesDstDir);
  }
  const godotDtsPath = path.join(typesDstDir, "godot.d.ts");
  if (!fs.existsSync(godotDtsPath)) {
    fs.writeFileSync(godotDtsPath, 'export * from "./index.js";\n', "utf8");
  }

  const SEMVER_TAG_RE =
    /^[vV]?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/;
  const parseSemVerTag = (raw) => {
    const s = String(raw || "").trim();
    const m = s.match(SEMVER_TAG_RE);
    return m ? m[1] : "";
  };
  const extractSemVerCore = (semverStr) => {
    const m = String(semverStr || "").match(/^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))/);
    return m ? m[1] : "";
  };
  const sanitizePrereleaseIdent = (raw) => {
    const cleaned = String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^0-9a-z-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!cleaned) return "";
    // SemVer 2.0.0 禁止纯数字预发布标识出现前导零（如短提交号 0123456）
    if (/^0\d+$/.test(cleaned)) {
      return `g${cleaned}`;
    }
    return cleaned;
  };
  const readPluginCfgBaseVersion = (dir) => {
    const cfgPath = path.join(dir, "addons", "godottsx_editor", "plugin.cfg");
    if (!fs.existsSync(cfgPath)) return "";
    try {
      const m = fs.readFileSync(cfgPath, "utf8").match(/^\s*version\s*=\s*"([^"]+)"/m);
      return m ? extractSemVerCore(parseSemVerTag(m[1])) : "";
    } catch {
      return "";
    }
  };
  const readRootPackageVersion = (rootDir) => {
    const rootPkgPath = path.join(rootDir, "package.json");
    if (!fs.existsSync(rootPkgPath)) return "";
    try {
      const parsed = JSON.parse(fs.readFileSync(rootPkgPath, "utf8"));
      return parseSemVerTag(parsed && parsed.version);
    } catch {
      return "";
    }
  };

  let gitRev = "local";
  let gitCommit = "";
  const standaloneManifest = readStandaloneToolchainManifest(repoRoot);
  if (!sourceRepoMode && standaloneManifest) {
    gitCommit = String(standaloneManifest.gitCommit || "").trim();
    const manifestRev = String(standaloneManifest.gitRev || "").trim();
    gitRev = manifestRev || (gitCommit ? gitCommit.slice(0, 8) : "standalone");
  } else if (sourceRepoMode) {
    const envCommit = String(process.env.GODOTTSX_SOURCE_COMMIT || "").trim();
    try {
      gitRev = cp.execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      gitCommit = cp.execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    } catch {
      if (/^[0-9a-f]{40}$/i.test(envCommit)) {
        gitCommit = envCommit.toLowerCase();
        gitRev = gitCommit.slice(0, 8);
      } else {
        gitRev = "local";
      }
    }
  }

  let sdkVersion = "";
  let sdkVersionSource = "";
  let sdkBaseVersion = "";
  let sdkReleaseTag = "";
  if (sourceRepoMode) {
    const rootVer = readRootPackageVersion(repoRoot);
    if (rootVer) {
      sdkVersion = rootVer;
      sdkBaseVersion = extractSemVerCore(rootVer);
      sdkVersionSource = "source-root-package-json";
    } else {
      const fallbackBase = readPluginCfgBaseVersion(projectDir) || "0.1.0";
      const safeRev = sanitizePrereleaseIdent(gitRev);
      sdkBaseVersion = fallbackBase;
      sdkVersion =
        safeRev && safeRev !== "local" ? `${fallbackBase}-source.${safeRev}` : `${fallbackBase}-source`;
      sdkVersionSource = "source-fallback";
    }
  } else {
    const rawManifestVersion = String((standaloneManifest && standaloneManifest.version) || "").trim();
    const parsedTagVer = parseSemVerTag(rawManifestVersion);
    const parsedBaseVer = extractSemVerCore(
      parseSemVerTag(standaloneManifest && standaloneManifest.baseVersion),
    );
    const pluginBaseVer = readPluginCfgBaseVersion(projectDir);
    sdkReleaseTag = rawManifestVersion;
    if (parsedTagVer) {
      sdkVersion = parsedTagVer;
      sdkBaseVersion = parsedBaseVer || extractSemVerCore(parsedTagVer);
      sdkVersionSource = "toolchain-manifest-version";
    } else {
      // 面对 latest 等通道标识或无 baseVersion 的旧清单，回退为可追溯的合法 SemVer（绝不用通道名、缓存键或裸提交号作 npm 版本）
      const fallbackBase = parsedBaseVer || pluginBaseVer || "0.1.0";
      sdkBaseVersion = fallbackBase;
      const safeRev = sanitizePrereleaseIdent(gitRev);
      const genericRevs = new Set(["", "release", "standalone", "local", "latest"]);
      sdkVersion =
        safeRev && !genericRevs.has(safeRev)
          ? `${fallbackBase}-standalone.${safeRev}`
          : `${fallbackBase}-standalone`;
      sdkVersionSource = parsedBaseVer
        ? "toolchain-manifest-baseVersion-fallback"
        : pluginBaseVer
          ? "addon-plugin-cfg-fallback"
          : "standalone-default-fallback";
    }
  }

  const pkgPath = path.join(libsGodotTSXDir, "package.json");
  fs.mkdirSync(libsGodotTSXDir, { recursive: true });
  // Prevent Godot Editor from scanning TypeScript .d.ts / CommonJS SDK .js files as @gdclass scripts
  writeFileIfChanged(path.join(libsGodotTSXDir, ".gdignore"), "");
  fs.writeFileSync(
    pkgPath,
    JSON.stringify(
      {
        name: "godottsx",
        version: sdkVersion,
        private: true,
        description: `GodotTSX CrossPlatform Public GDExtension ${bindingProfile} SDK & Godot 4.6.2 TypeScript declarations (${gitRev})`,
        godottsx: {
          mode: sourceRepoMode ? "source" : "standalone",
          versionSource: sdkVersionSource,
          ...(sdkReleaseTag ? { releaseVersion: sdkReleaseTag } : {}),
          ...(sdkBaseVersion ? { baseVersion: sdkBaseVersion } : {}),
          gitRev,
          ...(gitCommit ? { gitCommit } : {}),
        },
        main: "./sdk/godottsx/index.js",
        types: "./types/index.d.ts",
        exports: {
          ".": {
            types: "./types/index.d.ts",
            default: "./sdk/godottsx/index.js",
          },
          "./godot": {
            types: "./types/godot.d.ts",
            default: "./sdk/godottsx/godot.js",
          },
        },
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  updated.push("libs/godottsx/");
  if (selection.bindingProfile !== bindingProfile) {
    selection.bindingProfile = bindingProfile;
    writeFileIfChanged(selectionPath, JSON.stringify(selection, null, 2) + "\n");
    updated.push("addons/godottsx_runtime/native-runtime-selection.json");
  }
  return { updated, gitRev, sdkVersion, sdkVersionSource };
}

function resolveGodotExecutableForLaunch(repoRoot) {
  const candidates = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64.exe",
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
    path.join(repoRoot, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
  ].filter(Boolean);
  const found = candidates.find((c) => fs.existsSync(c));
  return found ? found.replace(/\\/g, "/") : "godot";
}

function writeVscodeDebugLaunchConfig(projectDir) {
  const repoRoot = path.resolve(__dirname, "../..");
  const vscodeDir = path.join(projectDir, ".vscode");
  const launchPath = path.join(vscodeDir, "launch.json");
  const godotExe = resolveGodotExecutableForLaunch(repoRoot);
  const launchConfig = {
    name: "Launch Godot & Debug TS (F5)",
    type: "pwa-node",
    request: "launch",
    runtimeExecutable: godotExe,
    runtimeArgs: ["--path", "${workspaceFolder}"],
    cwd: "${workspaceFolder}",
    env: {
      GODOTTSX_INSPECTOR_PORT: "9229",
      GODOTTSX_INSPECTOR_WAIT: "1",
      GODOTTSX_HOT_RELOAD: "1",
    },
    attachSimplePort: 9229,
    continueOnAttach: true,
    localRoot: "${workspaceFolder}",
    remoteRoot: "${workspaceFolder}",
    sourceMaps: true,
    outFiles: ["${workspaceFolder}/bundle/**/*.js"],
    skipFiles: ["<node_internals>/**"],
  };
  const attachConfig = {
    name: "Attach GodotTSX V8 (9229)",
    type: "node",
    request: "attach",
    address: "127.0.0.1",
    port: 9229,
    restart: true,
    localRoot: "${workspaceFolder}",
    remoteRoot: "${workspaceFolder}",
    sourceMaps: true,
    outFiles: ["${workspaceFolder}/bundle/**/*.js"],
    skipFiles: ["<node_internals>/**"],
  };

  let launchJson = { version: "0.2.0", configurations: [] };
  if (fs.existsSync(launchPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(launchPath, "utf8"));
      if (existing && typeof existing === "object") {
        launchJson = existing;
      }
    } catch {
      // replace malformed launch.json cleanly
    }
  }
  const configs = Array.isArray(launchJson.configurations) ? [...launchJson.configurations] : [];
  for (const desired of [launchConfig, attachConfig]) {
    const existingIdx = configs.findIndex((c) => c && c.name === desired.name);
    if (existingIdx >= 0) {
      configs[existingIdx] = desired;
    } else {
      configs.push(desired);
    }
  }
  launchJson.configurations = configs;
  fs.mkdirSync(vscodeDir, { recursive: true });
  fs.writeFileSync(launchPath, JSON.stringify(launchJson, null, 2) + "\n", "utf8");
  return launchPath;
}

function hasAstGdDecorator(source, filePath = "component.ts") {
  try {
    const ts = require("typescript");
    const sf = ts.createSourceFile(filePath || "component.ts", String(source || ""), ts.ScriptTarget.Latest, true);
    const getDecName = (dec) => {
      const expr = dec.expression;
      const target = ts.isCallExpression(expr) ? expr.expression : expr;
      if (ts.isIdentifier(target)) return target.text;
      if (ts.isPropertyAccessExpression(target)) return target.name.text;
      return "";
    };
    const gdNames = new Set(["gdclass", "gdexport", "gdtool"]);
    for (const stmt of sf.statements) {
      if (ts.isClassDeclaration(stmt)) {
        const clsDecs = ts.canHaveDecorators(stmt) ? (ts.getDecorators(stmt) || []) : [];
        if (clsDecs.some((d) => gdNames.has(getDecName(d)))) return true;
        for (const mem of stmt.members || []) {
          const memDecs = ts.canHaveDecorators(mem) ? (ts.getDecorators(mem) || []) : [];
          if (memDecs.some((d) => gdNames.has(getDecName(d)))) return true;
        }
      }
    }
  } catch {
    // ignore AST fallback errors
  }
  const { hasExplicitGdDecoratorInSource } = getScriptMetadataMod();
  return typeof hasExplicitGdDecoratorInSource === "function"
    ? hasExplicitGdDecoratorInSource(source)
    : false;
}

function tryParseBehaviourMetadata(source, filePath = "") {
  try {
    const meta = parseTsAuthoringScriptMetadata(source, { filePath });
    if (meta && meta.className) {
      return meta;
    }
  } catch (err) {
    const msg = String((err && err.message) || err || "");
    const isExplicitMetadataFault =
      msg.includes("godottsx_exports_invalid") ||
      msg.includes("godottsx_auto_process_invalid") ||
      msg.includes("godottsx_lifecycle_invalid") ||
      msg.includes("godottsx_manifest_missing");
    if (isExplicitMetadataFault || hasAstGdDecorator(source, filePath)) {
      throw err;
    }
    // non-behaviour utility/helper .ts module
  }
  return null;
}

// 导出库提供属性、信号和可调用方法；类的生命周期由同一份 TypeChecker 结果决定。
function mergeAuthoringLifecycle(extracted, authored) {
  if (!authored || authored.bundleManifestPath) return extracted;
  const { lifecycle, hasProcessHook, hasPhysicsProcessHook, hasInputHook } = authored;
  return { ...extracted, lifecycle, hasProcessHook, hasPhysicsProcessHook, hasInputHook };
}

function isDefaultProjectBundleTarget(meta) {
  if (!meta) return true;
  const mp = String(meta.bundleManifestPath || "").trim();
  return !mp || mp === "res://bundle/godottsx.bundle.json";
}

function scanProjectTsBehaviours(projectDir) {
  const results = [];
  const explicitClassOwners = new Map();
  for (const file of scanAllProjectTsFiles(projectDir)) {
    const source = fs.readFileSync(file.absPath, "utf8");
    const meta = tryParseBehaviourMetadata(source, file.relPath);
    if (!meta || !isDefaultProjectBundleTarget(meta)) continue;
    if (meta.hasGdClassDecorator) {
      const prevRel = explicitClassOwners.get(meta.className);
      if (prevRel && prevRel !== file.relPath) {
        throw new Error(
          `godottsx_duplicate_class_name: 组件类名 "${meta.className}" 在 "${prevRel}" 与 "${file.relPath}" 中重复声明 @gdclass，请重命名其中一个类或调整 @gdclass({ name: "..." })，避免打包注册时互相覆盖。`,
        );
      }
      explicitClassOwners.set(meta.className, file.relPath);
    }
    results.push({
      absPath: file.absPath,
      relPath: file.relPath,
      resPath: file.resPath,
      className: meta.className,
      baseType: meta.baseType,
      isTool: meta.isTool,
      hasGdClassDecorator: Boolean(meta.hasGdClassDecorator),
      exports: meta.exports,
    });
  }
  results.sort((a, b) => a.className.localeCompare(b.className));
  return results;
}

function ensureProjectTsConfig(projectDir) {
  const pkgPath = path.join(projectDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          private: true,
          dependencies: {
            godottsx: "file:./libs/godottsx",
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }
  const tsconfigPath = path.join(projectDir, "tsconfig.json");
  if (!fs.existsSync(tsconfigPath)) {
    fs.writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "bundler",
            experimentalDecorators: true,
            useDefineForClassFields: false,
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            baseUrl: ".",
            paths: {
              godottsx: ["./libs/godottsx/types/index.d.ts"],
              "godottsx/godot": ["./libs/godottsx/types/godot.d.ts"],
              "godottsx/*": ["./libs/godottsx/types/*"],
            },
          },
          include: [
            "scripts/**/*.ts",
            "scenes/**/*.ts",
            "libs/godottsx/types/project.env.d.ts",
          ],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  } else {
    try {
      const existing = JSON.parse(fs.readFileSync(tsconfigPath, "utf8"));
      if (existing && typeof existing === "object" && Array.isArray(existing.include)) {
        if (!existing.include.includes("libs/godottsx/types/project.env.d.ts")) {
          existing.include.push("libs/godottsx/types/project.env.d.ts");
          fs.writeFileSync(tsconfigPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
        }
      }
    } catch {
      // leave user-customized JSONC tsconfig untouched
    }
  }
  generateProjectEnvDts(projectDir);
  ensureVscodeCodeSnippets(projectDir);
  return tsconfigPath;
}

function tryResolveEsbuild(projectDir) {
  const candidates = [
    path.join(projectDir, "node_modules/esbuild"),
    path.join(repoRoot, "node_modules/esbuild"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return require(candidate);
    }
  }
  return null;
}

function resolveTypeScriptCompiler(projectDir) {
  const candidates = [
    path.join(projectDir, "node_modules/typescript"),
    path.join(repoRoot, "node_modules/typescript"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "package.json")) || fs.existsSync(path.join(candidate, "lib/typescript.js"))) {
      return require(candidate);
    }
  }
  throw new Error("未找到 esbuild 或 typescript 编译器，请先安装其中之一。");
}

const REQUIRED_WEB_EXPORT_EXCLUDES = Object.freeze([
  "build/**",
  "export_templates/**",
  "libs/godottsx/**",
  "bundle/**",
  "*.d.ts",
  "*.map",
  ".godottsx/**",
  "node_modules/**",
  "addons/godottsx_editor/**",
  "addons/godottsx_runtime/bin/**",
]);

function ensureCleanWebExportPresetExcludeFilters(projectDir, options = {}) {
  const { ensureProjectWebExportPreset } = getWebExportPresetMod();
  return ensureProjectWebExportPreset(projectDir, {
    sourceRepoRoot: isSourceRepoRoot(repoRoot) ? repoRoot : "",
    allowAppendManagedWebPreset: Boolean(options.allowAppendManagedWebPreset),
  });
}

function ensureProjectGitignoreSecurityEntries(projectDir) {
  const gitignorePath = path.join(projectDir, ".gitignore");
  const requiredEntries = [
    ".godot/",
    "build/",
    "node_modules/",
    ".godottsx/release.key*",
    ".godottsx/ed25519*",
    ".godottsx/quickgame-sign/release/private.pem",
  ];
  const existing = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, "utf8") : "";
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  const missing = requiredEntries.filter((entry) => !lines.includes(entry));
  if (missing.length === 0) return false;
  const prefix = existing && !existing.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(
    gitignorePath,
    `${existing}${prefix}# GodotTSX build artifacts & offline signing private keys\n${missing.join("\n")}\n`,
    "utf8",
  );
  return true;
}

function ensureStarterMiniGameProjectConfig(projectDir) {
  const mgConfigPath = path.join(projectDir, "godottsx.minigame.json");
  const projectGodotPath = path.join(projectDir, "project.godot");
  if (fs.existsSync(mgConfigPath) || !fs.existsSync(projectGodotPath)) {
    return false;
  }
  const pgText = fs.readFileSync(projectGodotPath, "utf8");
  const nameMatch = pgText.match(/^\s*config\/name\s*=\s*"([^"]+)"/m);
  const sceneMatch = pgText.match(/^\s*run\/main_scene\s*=\s*"(res:\/\/[^"]+\.(?:tscn|scn))"/m);
  const rawName = (nameMatch ? nameMatch[1] : path.basename(projectDir)).trim() || "GodotTSXGame";
  const slug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "godottsx-game";
  const projectId = slug.length >= 3 ? slug : `${slug}-game`;
  const mainScene = sceneMatch ? sceneMatch[1] : "res://scenes/main.tscn";

  const doc = {
    schemaVersion: 1,
    projectId,
    projectName: projectId,
    profileName: "default",
    displayName: rawName,
    mainScene,
    commercialProbe: {
      probeId: `${projectId}-boot`,
      event: "game-ready",
      handler: "Main.onReady",
      targetType: "Main",
      expectedResult: "ok",
    },
    resourceSourceDir: "bundle",
    webBuildDir: "build/web",
    orientation: "landscape",
    platforms: {
      wechat: {
        appId: "touristappid",
        outputDir: "build/wechatgame",
        orientation: "landscape",
      },
      douyin: {
        appId: "tt0000000000000001",
        outputDir: "build/douyingame",
        orientation: "landscape",
      },
    },
  };
  fs.writeFileSync(mgConfigPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
  return true;
}

const STUDIO_PLUGIN_CFG_RES_PATH = "res://addons/godottsx_editor/plugin.cfg";

function isEditorPluginEnabledInProjectGodot(projectDir) {
  const projectGodotPath = path.join(projectDir, "project.godot");
  if (!fs.existsSync(projectGodotPath)) return false;
  const text = fs.readFileSync(projectGodotPath, "utf8");
  const sectionMatch = text.match(/\[editor_plugins\]([\s\S]*?)(?:\r?\n\[[^\]]+\]|$)/);
  if (!sectionMatch) return false;
  const enabledMatch = sectionMatch[1].match(/^\s*enabled\s*=\s*PackedStringArray\(([^)]*)\)/m);
  if (!enabledMatch) return false;
  return enabledMatch[1].includes(`"${STUDIO_PLUGIN_CFG_RES_PATH}"`);
}

function ensureEditorPluginEnabledInProjectGodot(projectDir) {
  const projectGodotPath = path.join(projectDir, "project.godot");
  if (!fs.existsSync(projectGodotPath)) {
    return false;
  }
  const text = fs.readFileSync(projectGodotPath, "utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const sectionRegex = /(\[editor_plugins\])([\s\S]*?)(?=(\r?\n\[[^\]]+\])|$)/;
  const match = text.match(sectionRegex);
  let nextText = text;
  if (!match) {
    const trimmed = text.replace(/[\r\n]+$/, "");
    nextText = `${trimmed}${eol}${eol}[editor_plugins]${eol}${eol}enabled=PackedStringArray("${STUDIO_PLUGIN_CFG_RES_PATH}")${eol}`;
  } else {
    const body = match[2];
    const enabledRegex = /(^\s*enabled\s*=\s*PackedStringArray\()([^)]*)(\))/m;
    const enabledMatch = body.match(enabledRegex);
    if (enabledMatch) {
      const rawItems = enabledMatch[2]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const quotedTarget = `"${STUDIO_PLUGIN_CFG_RES_PATH}"`;
      if (rawItems.includes(quotedTarget)) {
        return false;
      }
      rawItems.push(quotedTarget);
      const updatedBody = body.replace(enabledRegex, `$1${rawItems.join(", ")}$3`);
      nextText = text.replace(sectionRegex, `${match[1]}${updatedBody}`);
    } else {
      const updatedBody = `${body.replace(/[\r\n]+$/, "")}${eol}enabled=PackedStringArray("${STUDIO_PLUGIN_CFG_RES_PATH}")${eol}`;
      nextText = text.replace(sectionRegex, `${match[1]}${updatedBody}`);
    }
  }
  if (nextText !== text) {
    fs.writeFileSync(projectGodotPath, nextText, "utf8");
    return true;
  }
  return false;
}

function ensureStarterHelloScript(projectDir) {
  const existingTs = scanAllProjectTsFiles(projectDir);
  if (existingTs.length > 0) {
    return { created: false, scriptPath: "" };
  }
  const relPath = "scripts/HelloGodotTSX.ts";
  const absPath = path.join(projectDir, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const source = [
    'import { GodotBehaviour, Node, gdclass, gdexport } from "godottsx/godot";',
    "",
    '@gdclass({ name: "HelloGodotTSX", base: "Node" })',
    "export class HelloGodotTSX extends GodotBehaviour<Node> {",
    '  @gdexport("string")',
    '  greeting = "Hello from GodotTSX!";',
    "",
    "  _ready(): void {",
    "    console.log(this.greeting);",
    "  }",
    "}",
    "",
  ].join("\n");
  fs.writeFileSync(absPath, source, "utf8");
  return { created: true, scriptPath: relPath };
}

function collectProjectDoctorReport(projectDir, flags = {}) {
  const { ALL_DOWNLOADABLE_PLATFORMS, PLATFORM_ARCHIVES } = getDownloadRuntimeBinariesMod();
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const version = String(flags.version || process.env.GODOTTSX_RELEASE_TAG || "latest").trim() || "latest";
  const cacheDir = resolveVersionCacheDir(version, flags["cache-dir"] ? String(flags["cache-dir"]) : "");
  const installedRuntimes = checkProjectPlatformBinaries(projectDir, ALL_DOWNLOADABLE_PLATFORMS);
  const sourceRepoMode = isSourceRepoRoot(repoRoot);
  const repoRuntimes = sourceRepoMode ? checkProjectPlatformBinaries(repoRoot, ALL_DOWNLOADABLE_PLATFORMS) : {};
  for (const p of ALL_DOWNLOADABLE_PLATFORMS) {
    installedRuntimes[p].availableInLocalRepo = Boolean(sourceRepoMode && repoRuntimes[p] && repoRuntimes[p].installed);
    installedRuntimes[p].cachedArchiveExists = Boolean(
      PLATFORM_ARCHIVES[p] && fs.existsSync(path.join(cacheDir, PLATFORM_ARCHIVES[p])),
    );
  }
  const sdkRuntimeComplete =
    fs.existsSync(path.join(projectDir, "libs/godottsx/sdk/godottsx/godot.js")) &&
    SDK_MODULES.every((mod) => fs.existsSync(path.join(projectDir, "libs/godottsx/sdk", mod)));
  const sdkTypesComplete =
    fs.existsSync(path.join(projectDir, "libs/godottsx/types/godot.d.ts")) &&
    fs.existsSync(path.join(projectDir, "libs/godottsx/types/index.d.ts"));
  const projectChecks = {
    projectGodot: isNonEmptyFile(path.join(projectDir, "project.godot")),
    gdextension: isNonEmptyFile(path.join(projectDir, "addons/godottsx_runtime/godottsx_runtime.gdextension")),
    hostRuntimeBinary: Boolean(installedRuntimes[hostPlatform] && installedRuntimes[hostPlatform].installed),
    editorPlugin: isNonEmptyFile(path.join(projectDir, "addons/godottsx_editor/plugin.cfg")),
    editorPluginEnabled: isEditorPluginEnabledInProjectGodot(projectDir),
    tsconfig: isNonEmptyFile(path.join(projectDir, "tsconfig.json")),
    sdkTypes: sdkTypesComplete,
    sdkRuntime: sdkRuntimeComplete,
    vscodeLaunch: isNonEmptyFile(path.join(projectDir, ".vscode/launch.json")),
    bundleManifest: isNonEmptyFile(path.join(projectDir, "bundle/godottsx.bundle.json")),
  };
  const issues = [];
  if (!projectChecks.projectGodot) issues.push("未检测到 project.godot（请确认项目根目录）。");
  if (!projectChecks.gdextension) issues.push("缺少 addons/godottsx_runtime/godottsx_runtime.gdextension。");
  if (!projectChecks.hostRuntimeBinary) issues.push(`缺少当前桌面平台（${hostPlatform}）原生运行时二进制。`);
  if (!projectChecks.tsconfig) issues.push("缺少 tsconfig.json。");
  if (!projectChecks.sdkTypes || !projectChecks.sdkRuntime) issues.push("缺少 libs/godottsx TypeScript 类型声明或运行时 SDK。");
  if (!projectChecks.editorPluginEnabled) issues.push("project.godot 尚未启用 GodotTSX Studio 插件。");
  const webRuntimeInfo = installedRuntimes.web || {};
  if (webRuntimeInfo.staticTemplateStatus === "invalid") {
    issues.push(`Web 静态导出模板校验失败：${webRuntimeInfo.staticTemplateError || "文件无效或损坏"}`);
  }
  let webPresetSummary = null;
  const presetsCfgPath = path.join(projectDir, "export_presets.cfg");
  if (fs.existsSync(presetsCfgPath)) {
    try {
      webPresetSummary = getWebExportPresetMod().resolveSingleWebExportPreset(
        fs.readFileSync(presetsCfgPath, "utf8"),
        { requireStaticTemplatePath: false },
      );
    } catch (err) {
      webPresetSummary = { error: err.message };
    }
  }
  const webExportTemplate = {
    templatePath: webRuntimeInfo.staticTemplatePath || path.join(projectDir, "export_templates/web_nothreads_release.zip"),
    installed: Boolean(webRuntimeInfo.staticTemplateInstalled),
    status: webRuntimeInfo.staticTemplateStatus || "missing",
    ownership: webRuntimeInfo.staticTemplateOwnership || "missing",
    managed: Boolean(webRuntimeInfo.staticTemplateManaged),
    mode: webRuntimeInfo.webRuntimeMode || "missing",
    error: webRuntimeInfo.staticTemplateError || "",
    preset: webPresetSummary,
  };
  const nodeMajor = Number(String(process.versions.node || "0").split(".")[0]) || 0;
  if (nodeMajor < 20) issues.push(`Node.js 版本过低（当前 v${process.versions.node}，需要 >= v20.0.0）。`);
  const ready =
    projectChecks.projectGodot &&
    projectChecks.gdextension &&
    projectChecks.hostRuntimeBinary &&
    projectChecks.tsconfig &&
    projectChecks.sdkTypes &&
    projectChecks.sdkRuntime &&
    nodeMajor >= 20;

  // 额外检测 TypeScript 源码与 bundle/godottsx.bundle.json 的同步状态（不改变既有 ready / projectChecks 布尔契约）
  const bundleManifestPath = path.join(projectDir, "bundle/godottsx.bundle.json");
  let tsFiles = [];
  if (projectChecks.projectGodot) {
    try {
      tsFiles = scanAllProjectTsFiles(projectDir);
    } catch {
      tsFiles = [];
    }
  }
  let bundleStale = false;
  let bundleStaleReason = "";
  let bundleStaleFiles = [];
  let bundleStaleTotalCount = 0;
  if (tsFiles.length > 0 && !projectChecks.bundleManifest) {
    bundleStale = true;
    bundleStaleReason = "missing_bundle";
    bundleStaleTotalCount = tsFiles.length;
    bundleStaleFiles = tsFiles.slice(0, 10).map((f) => f.relPath);
  } else if (tsFiles.length > 0 && projectChecks.bundleManifest) {
    try {
      const manifestMtimeMs = Math.trunc(fs.statSync(bundleManifestPath).mtimeMs);
      const newerFiles = [];
      for (const f of tsFiles) {
        try {
          const tsMtimeMs = Math.trunc(fs.statSync(f.absPath).mtimeMs);
          if (tsMtimeMs > manifestMtimeMs + 50) {
            newerFiles.push(f.relPath);
          }
        } catch {
          // ignore racing temp file
        }
      }
      if (newerFiles.length > 0) {
        bundleStale = true;
        bundleStaleReason = "ts_newer_than_bundle";
        bundleStaleTotalCount = newerFiles.length;
        bundleStaleFiles = newerFiles.slice(0, 10);
      }
    } catch {
      // ignore stat race
    }
  }
  const bundleStatus = {
    manifestExists: projectChecks.bundleManifest,
    tsScriptCount: tsFiles.length,
    stale: bundleStale,
    staleReason: bundleStaleReason,
    staleFileCount: bundleStaleTotalCount,
    staleFiles: bundleStaleFiles,
  };

  const hints = [];
  if (!projectChecks.projectGodot) {
    hints.push(`请通过 --project 指定包含 project.godot 的 Godot 4.6+ 工程根目录（当前路径：${projectDir}）。`);
  } else {
    const hostAvailableLocally = Boolean(
      installedRuntimes[hostPlatform] && installedRuntimes[hostPlatform].availableInLocalRepo,
    );
    if (!projectChecks.hostRuntimeBinary) {
      if (sourceRepoMode && hostAvailableLocally) {
        hints.push(`同步本地仓库运行时与 SDK：node "${__filename}" init --project "${projectDir}"`);
      } else {
        hints.push(`自动下载并初始化当前平台运行时与 SDK：npx godottsx install-runtime --project "${projectDir}"`);
      }
    } else if (!projectChecks.gdextension || !projectChecks.tsconfig || !projectChecks.sdkTypes || !projectChecks.sdkRuntime) {
      hints.push(`补全工程配置与 TypeScript SDK 声明：npx godottsx init --project "${projectDir}"`);
    }
    if (!projectChecks.editorPluginEnabled && projectChecks.editorPlugin) {
      hints.push("可在 Godot 编辑器「项目 -> 项目设置 -> 插件」中启用 GodotTSX Studio，或重新执行 godottsx init 自动开启。");
    }
    if (bundleStaleReason === "missing_bundle") {
      hints.push(
        `检测到 ${tsFiles.length} 个 TypeScript 脚本尚未编译打包，在 Godot 中运行场景前请先执行：npx godottsx bundle --project "${projectDir}"（开发期可开启 npx godottsx watch --project "${projectDir}"）。`,
      );
    } else if (bundleStaleReason === "ts_newer_than_bundle") {
      hints.push(
        `检测到 ${bundleStaleTotalCount} 个 TypeScript 脚本修改时间晚于 bundle/godottsx.bundle.json（${bundleStaleFiles.slice(0, 3).join(", ")}${bundleStaleTotalCount > 3 ? " 等" : ""}），请执行 npx godottsx bundle --project "${projectDir}" 更新打包产物。`,
      );
    }
  }

  return {
    ok: true,
    command: "doctor",
    toolchainMode: sourceRepoMode ? "source-repo" : "standalone",
    cliEntryPath: __filename,
    projectDir,
    nodeVersion: `v${process.versions.node}`,
    nodeOk: nodeMajor >= 20,
    hostPlatform,
    bindingProfile,
    releaseVersion: version,
    cacheRoot: resolveCacheRoot(flags["cache-dir"] ? String(flags["cache-dir"]) : ""),
    cacheDir,
    installedRuntimes,
    webExportTemplate,
    projectChecks,
    bundleStatus,
    issues,
    hints,
    ready,
  };
}

function formatPrettyDoctorReport(report) {
  const lines = [
    `GodotTSX Doctor (${report.ready ? "READY" : "NOT READY"})`,
    `  Project:  ${report.projectDir}`,
    `  Platform: ${report.hostPlatform} (${report.bindingProfile} profile, Node ${report.nodeVersion})`,
    "",
    "Checks:",
  ];
  for (const [key, passed] of Object.entries(report.projectChecks || {})) {
    lines.push(`  [${passed ? "OK" : "MISSING"}] ${key}`);
  }
  if (report.bundleStatus && report.bundleStatus.tsScriptCount > 0) {
    lines.push(
      `  [${report.bundleStatus.stale ? "STALE" : "OK"}] bundleFreshness (${report.bundleStatus.tsScriptCount} .ts files${report.bundleStatus.stale ? `, reason=${report.bundleStatus.staleReason}` : ""})`,
    );
  }
  if (Array.isArray(report.issues) && report.issues.length > 0) {
    lines.push("", "Issues:");
    for (const item of report.issues) lines.push(`  - ${item}`);
  }
  if (Array.isArray(report.hints) && report.hints.length > 0) {
    lines.push("", "Recommended Actions:");
    for (const item of report.hints) lines.push(`  -> ${item}`);
  }
  return lines.join("\n");
}

function cmdDoctor(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }
  const report = collectProjectDoctorReport(projectDir, flags);
  if (flags.pretty === true || flags.pretty === "true" || flags.human === true || flags.human === "true") {
    console.log(formatPrettyDoctorReport(report));
    return;
  }
  console.log(JSON.stringify(report, null, 2));
}

async function cmdInstallRuntime(flags) {
  const { ALL_DOWNLOADABLE_PLATFORMS } = getDownloadRuntimeBinariesMod();
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const explicitProfile = flags.profile === "speed" || flags.profile === "compact" ? flags.profile : "";
  const rawPlatforms = String(flags.platforms || flags.platform || "host").trim().toLowerCase();
  const requestedPlatforms =
    rawPlatforms === "all"
      ? [...ALL_DOWNLOADABLE_PLATFORMS]
      : Array.from(
          new Set(
            rawPlatforms
              .split(",")
              .map((s) => (s.trim() === "host" ? hostPlatform : s.trim()))
              .filter(Boolean),
          ),
        );
  const requestsHost = requestedPlatforms.includes(hostPlatform);
  const downloadProfile = resolveProjectBindingProfile(projectDir, explicitProfile || undefined);
  const hostInstalledBefore = isPlatformRuntimeInstalled(projectDir, hostPlatform);

  const dlArgv = [
    `--platforms=${requestedPlatforms.join(",")}`,
    `--target-dir=${projectDir}`,
    `--profile=${downloadProfile}`,
    "--quiet",
  ];
  if (flags.version) dlArgv.push(`--version=${String(flags.version).trim()}`);
  if (flags["base-url"]) dlArgv.push(`--base-url=${String(flags["base-url"]).trim()}`);
  if (flags.repo) dlArgv.push(`--repo=${String(flags.repo).trim()}`);
  if (flags["cache-dir"]) dlArgv.push(`--cache-dir=${String(flags["cache-dir"]).trim()}`);
  if (flags.force) dlArgv.push("--force");

  const binaryResult = await downloadRuntimeBinaries(dlArgv);
  // 若本次仅请求非宿主平台（如 web）：
  // 1) 已有有效选择配置时，保留项目既有宿主档位，不因安装其他平台而切档；
  // 2) 未初始化工程（如前置步仅用 --binaries-only 安装宿主）时，以磁盘真实宿主运行库档位为准，避免无选择时盲目回退 speed；
  // 3) 既无选择又无法从宿主二进制识别（如非双档平台或尚未装宿主）时，再遵循本次显式 --profile 或默认 speed。
  const effectiveHostProfile = requestsHost
    ? downloadProfile
    : resolveNonHostInstallBindingProfile(projectDir, hostPlatform, explicitProfile);
  let initResult = null;
  let bundleResult = null;
  if (flags["binaries-only"] !== true) {
    initResult = runProjectInitInternal(projectDir, {
      ...flags,
      profile: effectiveHostProfile,
      skipRuntimeBinarySync: true,
      skipEditorPluginOverwrite: Boolean(flags["from-editor"]),
      allowAppendManagedWebPreset: requestedPlatforms.includes("web"),
    });
    const tsFiles = scanAllProjectTsFiles(projectDir);
    if (tsFiles.length > 0 && flags["skip-bundle"] !== true) {
      bundleResult = await runBundleOnce(projectDir, { profile: effectiveHostProfile, sourcemap: true, silent: true });
    }
  }
  const hostInstalledAfter = isPlatformRuntimeInstalled(projectDir, hostPlatform);
  const hostBinaryChanged =
    Array.isArray(binaryResult.changedPlatforms) && binaryResult.changedPlatforms.includes(hostPlatform);
  const needsEditorRestart =
    requestsHost &&
    hostInstalledAfter &&
    (!hostInstalledBefore || hostBinaryChanged);

  const doctor = collectProjectDoctorReport(projectDir, { ...flags, profile: effectiveHostProfile });
  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "install-runtime",
        toolchainMode: isSourceRepoRoot(repoRoot) ? "source-repo" : "standalone",
        cliEntryPath: __filename,
        projectDir,
        hostPlatform,
        requestedPlatforms,
        bindingProfile: effectiveHostProfile,
        needsEditorRestart,
        binaries: binaryResult,
        init: initResult,
        bundle: bundleResult,
        doctor,
      },
      null,
      2,
    ),
  );
}

function ensureGdExtensionRegisteredInCache(projectDir) {
  const extRes = "res://addons/godottsx_runtime/godottsx_runtime.gdextension";
  const cfgPath = path.join(projectDir, ".godot", "extension_list.cfg");
  const lines = fs.existsSync(cfgPath)
    ? fs.readFileSync(cfgPath, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    : [];
  if (lines.includes(extRes)) return false;
  lines.push(extRes);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, lines.join("\n") + "\n", "utf8");
  return true;
}

function runProjectInitInternal(projectDir, flags = {}) {
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const sourceRepoMode = isSourceRepoRoot(repoRoot);
  const hostPlatform = detectHostDesktopPlatform(process.platform);
  const syncRes = syncBinariesAndEditor(projectDir, bindingProfile, {
    skipRuntimeBinarySync: Boolean(flags.skipRuntimeBinarySync),
    skipEditorPluginOverwrite: Boolean(flags.skipEditorPluginOverwrite || flags["from-editor"]),
  });
  const hostRuntimePresent = isPlatformRuntimeInstalled(projectDir, hostPlatform);
  const gdextCandidates = [
    path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension"),
    path.join(repoRoot, "templates/godottsx_runtime.gdextension.template"),
    path.join(projectDir, "addons/godottsx_editor/templates/godottsx_runtime.gdextension.template"),
  ];
  const chosenGdextSrc = gdextCandidates.find((p) => fs.existsSync(p)) || "";
  const gdextDst = path.join(projectDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
  if (chosenGdextSrc && !fs.existsSync(gdextDst) && (sourceRepoMode || hostRuntimePresent)) {
    fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
    const rawExt = fs.readFileSync(chosenGdextSrc, "utf8");
    const fixedExt = rawExt.replace(/^\s*reloadable\s*=\s*true\s*$/m, "reloadable = false");
    fs.writeFileSync(gdextDst, fixedExt, "utf8");
    syncRes.updated.push("addons/godottsx_runtime/godottsx_runtime.gdextension");
  }
  if ((sourceRepoMode || hostRuntimePresent) && isNonEmptyFile(gdextDst)) {
    ensureGdExtensionRegisteredInCache(projectDir);
  }
  const launchPath = writeVscodeDebugLaunchConfig(projectDir);

  const trimPath = path.join(projectDir, "godottsx.trim.json");
  if (!fs.existsSync(trimPath)) {
    fs.writeFileSync(trimPath, JSON.stringify(normalizeTrimConfig({ preset: "2d-standard", bindingProfile }), null, 2) + "\n", "utf8");
  }

  ensureProjectTsConfig(projectDir);
  const webPresetRes = ensureCleanWebExportPresetExcludeFilters(projectDir, {
    allowAppendManagedWebPreset: Boolean(flags.allowAppendManagedWebPreset || isPlatformRuntimeInstalled(projectDir, "web")),
  });
  if (webPresetRes.updated) {
    syncRes.updated.push("export_presets.cfg");
  }
  if (ensureStarterMiniGameProjectConfig(projectDir)) {
    syncRes.updated.push("godottsx.minigame.json");
  }
  if (ensureProjectGitignoreSecurityEntries(projectDir)) {
    syncRes.updated.push(".gitignore");
  }
  if (flags["no-enable-plugin"] !== true && ensureEditorPluginEnabledInProjectGodot(projectDir)) {
    syncRes.updated.push("project.godot (editor_plugins)");
  }
  let starterScript = "";
  if (flags["with-starter"] === true) {
    const starter = ensureStarterHelloScript(projectDir);
    if (starter.created) {
      starterScript = starter.scriptPath;
      syncRes.updated.push(starter.scriptPath);
    }
  }
  return {
    bindingProfile,
    gitRev: syncRes.gitRev,
    launchJson: path.relative(projectDir, launchPath).replace(/\\/g, "/"),
    starterScript,
    webExportPreset: webPresetRes,
    updated: syncRes.updated,
  };
}

function cmdInit(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }
  const initRes = runProjectInitInternal(projectDir, flags);

  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "init",
        toolchainMode: isSourceRepoRoot(repoRoot) ? "source-repo" : "standalone",
        cliEntryPath: __filename,
        projectDir,
        ...initRes,
      },
      null,
      2,
    ),
  );
}

function cmdUpgrade(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }
  const { changes, manual } = migrateProjectHooks(scanAllProjectTsFiles(projectDir), projectDir);
  const preview = flags["dry-run"] === true || flags.preview === true;
  const migration = { preview, files: changes.map(change => change.relPath), manual };
  if (preview) {
    console.log(JSON.stringify({ command: "upgrade", projectDir, migration }, null, 2));
    return;
  }
  for (const change of changes) fs.writeFileSync(change.absPath, change.sourceText, "utf8");
  const syncRes = syncBinariesAndEditor(projectDir, bindingProfile, {
    skipRuntimeBinarySync: Boolean(flags.skipRuntimeBinarySync),
    skipEditorPluginOverwrite: Boolean(flags.skipEditorPluginOverwrite),
  });
  ensureProjectTsConfig(projectDir);
  const webPresetRes = ensureCleanWebExportPresetExcludeFilters(projectDir, {
    allowAppendManagedWebPreset: Boolean(flags.allowAppendManagedWebPreset || isPlatformRuntimeInstalled(projectDir, "web")),
  });
  if (webPresetRes.updated) {
    syncRes.updated.push("export_presets.cfg");
  }
  let launchPath = "";
  if (flags["vscode-launch"] !== false) {
    launchPath = writeVscodeDebugLaunchConfig(projectDir);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "upgrade",
        migration,
        projectDir,
        bindingProfile,
        gitRev: syncRes.gitRev,
        launchJson: launchPath ? path.relative(projectDir, launchPath).replace(/\\/g, "/") : "",
        updated: syncRes.updated,
      },
      null,
      2,
    ),
  );
}

function transpileSingleTsFileToCommonJs(absTsPath, outJsPath, srcText, sourcemap, esbuild, tsCompilerRef, extraOptions = {}) {
  let normalizedSrc = srcText
    .replace(/from\s+["'](?:\.\.?\/)+libs\/godottsx\/types\/index(?:\.js)?["']/g, 'from "godottsx/godot"')
    .replace(/from\s+["']godottsx["']/g, 'from "godottsx/godot"');
  const enableScalarize =
    extraOptions.scalarizeVectors !== undefined ? Boolean(extraOptions.scalarizeVectors) : !sourcemap;
  if (
    enableScalarize &&
    /\b(?:Vector[234]|Color|Quaternion|Rect2|defineStruct|cursor|Input)\b|(?:get|set)(?:Global)?(?:Position|Rotation|Scale|Quaternion|Modulate|SelfModulate)\b|\.(?:globalPosition|position|rotation|scale|quaternion|modulate|selfModulate|color)\b|["'][A-Za-z0-9_.:/-]+["']/.test(
      normalizedSrc,
    )
  ) {
    const ts = tsCompilerRef();
    const lowered = scalarizeTsVectorSource({
      ts,
      sourceText: normalizedSrc,
      fileName: absTsPath,
    });
    if (lowered.transformed) {
      normalizedSrc = lowered.code;
    }
  }
  const mapFileName = path.basename(outJsPath) + ".map";
  const relSourceFromOut = path.relative(path.dirname(outJsPath), absTsPath).replace(/\\/g, "/");

  const removeComments =
    extraOptions.removeComments !== undefined ? Boolean(extraOptions.removeComments) : !sourcemap;
  let jsCode = "";
  let mapObj = null;

  if (esbuild && typeof esbuild.transformSync === "function") {
    const res = esbuild.transformSync(normalizedSrc, {
      loader: "ts",
      format: "cjs",
      target: "es2022",
      legalComments: removeComments ? "eof" : "inline",
      sourcemap: sourcemap ? "external" : false,
      sourcesContent: sourcemap,
      sourcefile: relSourceFromOut,
      tsconfigRaw: {
        compilerOptions: {
          experimentalDecorators: true,
          useDefineForClassFields: false,
        },
      },
    });
    jsCode = res.code;
    if (removeComments && (jsCode.includes("//") || jsCode.includes("/*"))) {
      jsCode = stripJsCommentsWithTs(tsCompilerRef(), jsCode, path.basename(outJsPath));
    }
    if (sourcemap && res.map) {
      mapObj = JSON.parse(res.map);
    }
  } else {
    const ts = tsCompilerRef();
    const preservedLegalComments = removeComments
      ? collectPreservedLegalBlockComments(ts, normalizedSrc, path.basename(absTsPath), ts.ScriptKind.TS)
      : [];
    const compiled = ts.transpileModule(normalizedSrc, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        useDefineForClassFields: false,
        removeComments,
        sourceMap: sourcemap,
        inlineSources: sourcemap,
      },
      fileName: absTsPath,
    });
    jsCode = compiled.outputText.replace(/\/\/[#@]\s*sourceMappingURL=[^\r\n]+/g, "").trimEnd() + "\n";
    if (preservedLegalComments.length > 0) {
      jsCode = appendPreservedLegalBlockComments(jsCode, preservedLegalComments);
    }
    if (sourcemap && compiled.sourceMapText) {
      mapObj = JSON.parse(compiled.sourceMapText);
    }
  }

  if (sourcemap) {
    jsCode = jsCode.replace(/\/\/[#@]\s*sourceMappingURL=[^\r\n]+/g, "").trimEnd() + `\n//# sourceMappingURL=${mapFileName}\n`;
    if (mapObj) {
      mapObj.file = path.basename(outJsPath);
      mapObj.sources = [relSourceFromOut];
      mapObj.sourcesContent = [srcText];
    }
  }

  fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
  const prevMtimeSec = fs.existsSync(outJsPath) ? Math.floor(fs.statSync(outJsPath).mtimeMs / 1000) : 0;
  fs.writeFileSync(outJsPath, jsCode, "utf8");
  const curMtimeSec = Math.floor(fs.statSync(outJsPath).mtimeMs / 1000);
  if (prevMtimeSec > 0 && curMtimeSec <= prevMtimeSec) {
    const bumped = new Date((prevMtimeSec + 1) * 1000);
    fs.utimesSync(outJsPath, bumped, bumped);
  }
  if (sourcemap && mapObj) {
    fs.writeFileSync(outJsPath + ".map", JSON.stringify(mapObj) + "\n", "utf8");
  } else if (!sourcemap && fs.existsSync(outJsPath + ".map")) {
    fs.rmSync(outJsPath + ".map", { force: true });
  }
}

async function runBundleOnce(projectDir, flags) {
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const isRelease = Boolean(flags.release || flags.minify || flags.mode === "release");
  const sourcemap =
    flags.sourcemap === undefined
      ? !isRelease
      : flags.sourcemap !== "false" && flags.sourcemap !== false;
  const bundleDir = flags.bundleOutDir
    ? path.resolve(projectDir, String(flags.bundleOutDir))
    : path.join(projectDir, "bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  // Hide compiled CommonJS bundle/*.js from Godot EditorFileSystem script scanner
  // (prevents godottsx_class_missing errors & ResourceLoader race on 12MB generated SDK files;
  // runtime loads res://bundle/ directly via FileAccess, and GodotTSXUniversalExporter packs it on export)
  writeFileIfChanged(path.join(bundleDir, ".gdignore"), "");
  if (fs.existsSync(path.join(projectDir, "libs/godottsx"))) {
    ensureProjectTsConfig(projectDir);
  }

  const sdkStampPath = path.join(bundleDir, ".sdk-stamp.json");
  syncCommonJsSdkInto(bundleDir, bindingProfile, {
    stampPath: isRelease ? "" : sdkStampPath,
    removeComments: isRelease,
  });

  const sdkModules = SDK_MODULES.slice();
  if (fs.existsSync(path.join(bundleDir, "godottsx/godot.js")) && !sdkModules.includes("godottsx/godot.js")) {
    sdkModules.push("godottsx/godot.js");
  }

  const outEntryPath = path.join(bundleDir, "entry.js");
  const incCachePath = path.join(bundleDir, ".incremental-cache.json");
  const esbuild = tryResolveEsbuild(projectDir);
  let lazyTs = null;
  const getTs = () => {
    if (!lazyTs) lazyTs = resolveTypeScriptCompiler(projectDir);
    return lazyTs;
  };

  // ---------------------------------------------------------------------------
  // Mode 1 (Default): Per-File Incremental Dev Build
  // Only modified .ts files are transpiled 1-to-1 to bundle/<rel>.js + .js.map.
  // ---------------------------------------------------------------------------
  if (!isRelease && !flags.entry) {
    let prevFilesCache = {};
    if (fs.existsSync(incCachePath)) {
      try {
        const rawCache = JSON.parse(fs.readFileSync(incCachePath, "utf8"));
        if (rawCache && rawCache.version === 1 && rawCache.files && typeof rawCache.files === "object") {
          prevFilesCache = rawCache.files;
        }
      } catch {
        prevFilesCache = {};
      }
    }

    const tsFiles = scanAllProjectTsFiles(projectDir);
    const nextFilesCache = {};
    const rebuiltFiles = [];
    let cachedCount = 0;

    for (const file of tsFiles) {
      const st = fs.statSync(file.absPath);
      const mtimeMs = Math.trunc(st.mtimeMs);
      const size = st.size;
      const outRelJs = file.relPath.replace(/\.ts$/, ".js");
      const outJsPath = path.join(bundleDir, outRelJs);
      const prev = prevFilesCache[file.relPath];
      const outputsPresent =
        fs.existsSync(outJsPath) && (!sourcemap || fs.existsSync(outJsPath + ".map"));

      if (
        prev &&
        prev.mtimeMs === mtimeMs &&
        prev.size === size &&
        prev.sourcemap === sourcemap &&
        prev.outRelJs === outRelJs &&
        prev.externalManifest !== undefined &&
        prev.hasGdClassDecorator !== undefined &&
        (prev.externalManifest || outputsPresent)
      ) {
        nextFilesCache[file.relPath] = prev;
        cachedCount += 1;
        continue;
      }

      const srcText = fs.readFileSync(file.absPath, "utf8");
      const meta = tryParseBehaviourMetadata(srcText, file.relPath);
      const externalManifest = Boolean(meta && !isDefaultProjectBundleTarget(meta));
      if (externalManifest) {
        if (fs.existsSync(outJsPath)) fs.rmSync(outJsPath, { force: true });
        if (fs.existsSync(outJsPath + ".map")) fs.rmSync(outJsPath + ".map", { force: true });
        nextFilesCache[file.relPath] = {
          mtimeMs,
          size,
          sourcemap,
          outRelJs,
          resPath: file.resPath,
          externalManifest: true,
          isBehaviour: false,
          hasGdClassDecorator: false,
          className: "",
          baseType: "Node",
          isTool: false,
        };
        continue;
      }
      transpileSingleTsFileToCommonJs(file.absPath, outJsPath, srcText, sourcemap, esbuild, getTs, {
        scalarizeVectors: Boolean(flags["scalarize-vectors"] || flags.scalarizeVectors),
      });
      nextFilesCache[file.relPath] = {
        mtimeMs,
        size,
        sourcemap,
        outRelJs,
        resPath: file.resPath,
        externalManifest: false,
        isBehaviour: Boolean(meta && meta.className),
        hasGdClassDecorator: Boolean(meta && meta.hasGdClassDecorator),
        className: meta ? meta.className : "",
        baseType: meta ? meta.baseType : "Node",
        isTool: Boolean(meta && meta.isTool),
      };
      rebuiltFiles.push(file.relPath);
    }

    // Remove stale compiled .js / .js.map for deleted .ts files
    let prunedCount = 0;
    for (const [oldRel, oldEntry] of Object.entries(prevFilesCache)) {
      if (!nextFilesCache[oldRel] && oldEntry && oldEntry.outRelJs) {
        const staleJs = path.join(bundleDir, oldEntry.outRelJs);
        if (fs.existsSync(staleJs)) fs.rmSync(staleJs, { force: true });
        if (fs.existsSync(staleJs + ".map")) fs.rmSync(staleJs + ".map", { force: true });
        prunedCount += 1;
      }
    }

    const compiledModules = [];
    const sourceMaps = [];
    const behavioursByClass = new Map();
    const explicitClassOwners = new Map();
    for (const file of tsFiles) {
      const info = nextFilesCache[file.relPath];
      if (!info || info.externalManifest) continue;
      compiledModules.push(info.outRelJs);
      if (sourcemap && fs.existsSync(path.join(bundleDir, info.outRelJs + ".map"))) {
        sourceMaps.push(info.outRelJs + ".map");
      }
      if (info.isBehaviour && info.className) {
        if (info.hasGdClassDecorator) {
          const prevRel = explicitClassOwners.get(info.className);
          if (prevRel && prevRel !== file.relPath) {
            throw new Error(
              `godottsx_duplicate_class_name: 组件类名 "${info.className}" 在 "${prevRel}" 与 "${file.relPath}" 中重复声明 @gdclass，请重命名其中一个类或调整 @gdclass({ name: "..." })，避免打包注册时互相覆盖。`,
            );
          }
          explicitClassOwners.set(info.className, file.relPath);
        }
        behavioursByClass.set(info.className, info);
      }
    }
    const behaviours = [...behavioursByClass.values()].sort((a, b) => a.className.localeCompare(b.className));
    // 基类变更也会影响未改动的派生组件。所有继承关系用同一个 Program 解析。
    const lifecyclePath = b => path.join(projectDir, ".godottsx/dev-lifecycle", b.resPath.slice("res://".length) + ".json");
    if (rebuiltFiles.length || prunedCount || behaviours.some(b => !fs.existsSync(lifecyclePath(b)))) {
      const { projectAuthoringMetadata } = require("../godottsx-script-metadata/project-typescript.cjs");
      const table = projectAuthoringMetadata({ ts: getTs(), repoRoot, projectDir, allTsFiles: tsFiles, lifecycleOnly: true }, undefined, true);
      const hashes = new Map();
      for (const b of behaviours) {
        const meta = table.get(b.resPath);
        if (!meta || meta.bundleManifestPath) continue;
        const inputs = {};
        for (const file of meta.lifecycleSources) {
          const rel = path.relative(projectDir, file).replace(/\\/g, "/");
          if (rel.startsWith("../") || path.isAbsolute(rel)) continue;
          if (!hashes.has(file)) hashes.set(file, sha256FileHex(file));
          inputs["res://" + rel] = hashes.get(file);
        }
        writeFileIfChanged(lifecyclePath(b),
          JSON.stringify({ className: meta.className, lifecycle: meta.lifecycle, inputs }) + "\n");
      }
    }

    const entryLines = [
      '"use strict";',
      'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
      "const registry = new GodotBehaviourRegistry();",
    ];
    behaviours.forEach((b, idx) => {
      entryLines.push(`const mod_${idx} = require("./${b.outRelJs}");`);
      entryLines.push(`const Ctor_${idx} = mod_${idx}.${b.className} || mod_${idx}.default;`);
      entryLines.push(`if (typeof Ctor_${idx} === "function") registry.register("${b.className}", Ctor_${idx});`);
    });
    const exportedProps = ["factories", "createGodotJsBehaviourHost", ...behaviours.map((b) => `${b.className}: factories.${b.className}`)];
    entryLines.push(
      "const factories = registry.factories;",
      "function createGodotJsBehaviourHost(context) { return new GodotJsBehaviourHost(factories, context); }",
      `module.exports = { ${exportedProps.join(", ")} };`,
    );
    if (sourcemap) {
      entryLines.push("//# sourceMappingURL=entry.js.map");
      sourceMaps.unshift("entry.js.map");
    }
    writeFileIfChanged(outEntryPath, entryLines.join("\n") + "\n");
    if (sourcemap) {
      writeFileIfChanged(
        outEntryPath + ".map",
        JSON.stringify({ version: 3, file: "entry.js", sources: ["entry.js"], names: [], mappings: "AAAA" }) + "\n",
      );
    }

    const manifest = {
      name: path.basename(projectDir),
      entry: "entry.js",
      buildMode: "dev-per-file",
      modules: ["entry.js", ...compiledModules, ...sdkModules],
      sourceMaps,
      scripts: behaviours.map((b) => ({
        className: b.className,
        baseType: b.baseType,
        isTool: b.isTool,
        source: b.resPath,
        module: b.outRelJs,
      })),
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
      businessLogicOwner: "typescript",
      moduleFormat: "commonjs",
    };
    writeFileIfChanged(path.join(bundleDir, "godottsx.bundle.json"), JSON.stringify(manifest, null, 2) + "\n");
    writeFileIfChanged(incCachePath, JSON.stringify({ version: 1, files: nextFilesCache }, null, 2) + "\n");

    const entryHash = crypto.createHash("sha256").update(fs.readFileSync(outEntryPath)).digest("hex").slice(0, 16);
    const elapsedMs = Date.now() - startedAt;
    const summary = {
      ok: true,
      command: "bundle",
      toolchainMode: isSourceRepoRoot(repoRoot) ? "source-repo" : "standalone",
      cliEntryPath: __filename,
      mode: "dev-per-file-incremental",
      projectDir,
      bindingProfile,
      sourcemap,
      entryHash,
      scriptCount: behaviours.length,
      moduleFileCount: tsFiles.length,
      rebuiltCount: rebuiltFiles.length,
      rebuiltFiles,
      cachedCount,
      prunedCount,
      elapsedMs,
      scripts: behaviours.map((b) => b.className),
    };
    if (!flags.silent) {
      console.log(JSON.stringify(summary, null, 2));
    }
    return summary;
  }

  // ---------------------------------------------------------------------------
  // Mode 2 (--release / --minify / --entry): Production Single-File Bundle
  // Bundles all scripts into a single optimized bundle/entry.js for export.
  // ---------------------------------------------------------------------------
  if (fs.existsSync(incCachePath)) {
    fs.rmSync(incCachePath, { force: true });
  }
  const behaviours = scanProjectTsBehaviours(projectDir);
  const entryTsPath = flags.entry
    ? path.resolve(projectDir, String(flags.entry))
    : path.join(bundleDir, ".generated-entry.ts");

  if (!flags.entry) {
    const lines = [
      'import { GodotBehaviourRegistry, GodotJsBehaviourHost, type GodotBehaviourContext } from "godottsx/godot";',
    ];
    behaviours.forEach((b, idx) => {
      const importRel = path.relative(bundleDir, b.absPath).replace(/\\/g, "/").replace(/\.ts$/, ".js");
      lines.push(`import * as M${idx} from "${importRel.startsWith(".") ? importRel : "./" + importRel}";`);
    });
    lines.push("", "const registry = new GodotBehaviourRegistry();");
    behaviours.forEach((b, idx) => {
      lines.push(
        `const Ctor_${b.className} = (M${idx} as Record<string, any>).${b.className} ?? (M${idx} as Record<string, any>).default;`,
        `if (typeof Ctor_${b.className} === "function") registry.register("${b.className}", Ctor_${b.className});`,
      );
    });
    lines.push(
      "",
      "export const factories = registry.factories;",
      "export function createGodotJsBehaviourHost(context: GodotBehaviourContext): GodotJsBehaviourHost {",
      "  return new GodotJsBehaviourHost(factories, context);",
      "}",
      ...behaviours.map((b) => `export const ${b.className} = factories.${b.className};`),
      "",
    );
    fs.writeFileSync(entryTsPath, lines.join("\n"), "utf8");
  }

  const libsTypesDir = path.join(projectDir, "libs/godottsx/types");
  const sdkLookupDir = path.join(bundleDir, "godottsx");

  const enableReleaseVectorScalarize =
    flags["no-scalarize-vectors"] !== true && flags["no-scalarize-vectors"] !== "true" &&
    (isRelease || !sourcemap || Boolean(flags["scalarize-vectors"] || flags.scalarizeVectors));

  const godottsxExternalPlugin = {
    name: "godottsx-sdk-external",
    setup(build) {
      build.onResolve({ filter: /^godottsx(\/.*)?$/ }, (args) => ({
        path: args.path === "godottsx" ? "godottsx/godot" : args.path,
        external: true,
      }));
      if (enableReleaseVectorScalarize) {
        build.onLoad({ filter: /\.ts$/ }, (args) => {
          if (args.path.endsWith(".d.ts")) return null;
          const raw = fs.readFileSync(args.path, "utf8");
          if (
            !/\b(?:Vector[234]|Color|Quaternion|Rect2|defineStruct|cursor|Input)\b|(?:get|set)(?:Global)?(?:Position|Rotation|Scale|Quaternion|Modulate|SelfModulate)\b|\.(?:globalPosition|position|rotation|scale|quaternion|modulate|selfModulate|color)\b|["'][A-Za-z0-9_.:/-]+["']/.test(
              raw,
            )
          ) {
            return null;
          }
          const lowered = scalarizeTsVectorSource({
            ts: getTs(),
            sourceText: raw,
            fileName: args.path,
          });
          if (!lowered.transformed) return null;
          return { contents: lowered.code, loader: "ts" };
        });
      }
    },
  };

  const extraModules = [];
  const minifyOut = flags.minify === undefined ? isRelease : (flags.minify !== "false" && flags.minify !== false);
  if (esbuild && !flags.perModuleRelease) {
    await esbuild.build({
      entryPoints: [entryTsPath],
      outfile: outEntryPath,
      bundle: true,
      minify: minifyOut,
      charset: isRelease ? "ascii" : "utf8",
      legalComments: isRelease ? "eof" : "inline",
      platform: "neutral",
      format: "cjs",
      target: "es2022",
      mainFields: ["module", "main"],
      sourcemap: sourcemap ? "linked" : false,
      sourcesContent: sourcemap,
      plugins: [godottsxExternalPlugin],
      logLevel: "silent",
      nodePaths: [path.dirname(sdkLookupDir), libsTypesDir],
      tsconfigRaw: {
        compilerOptions: {
          experimentalDecorators: true,
          useDefineForClassFields: false,
        },
      },
    });
  } else {
    for (const file of scanAllProjectTsFiles(projectDir)) {
      const srcText = fs.readFileSync(file.absPath, "utf8");
      const meta = tryParseBehaviourMetadata(srcText, file.relPath);
      if (meta && !isDefaultProjectBundleTarget(meta)) continue;
      const modRel = file.relPath.replace(/\.ts$/, ".js");
      const outMod = path.join(bundleDir, modRel);
      transpileSingleTsFileToCommonJs(file.absPath, outMod, srcText, sourcemap, null, getTs, {
        scalarizeVectors: enableReleaseVectorScalarize,
        removeComments: isRelease || !sourcemap,
      });
      extraModules.push(modRel);
    }
    const entryLines = [
      '"use strict";',
      'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
      "const registry = new GodotBehaviourRegistry();",
    ];
    for (const b of behaviours) {
      const modRel = "./" + b.relPath.replace(/\.ts$/, ".js");
      entryLines.push(`const mod_${b.className} = require("${modRel}");`);
      entryLines.push(`const Ctor_${b.className} = mod_${b.className}.${b.className} || mod_${b.className}.default;`);
      entryLines.push(`if (typeof Ctor_${b.className} === "function") registry.register("${b.className}", Ctor_${b.className});`);
    }
    entryLines.push(
      "const factories = registry.factories;",
      "function createGodotJsBehaviourHost(context) { return new GodotJsBehaviourHost(factories, context); }",
      `module.exports = { factories, createGodotJsBehaviourHost, ${behaviours.map((b) => `${b.className}: factories.${b.className}`).join(", ")} };`,
      sourcemap ? "//# sourceMappingURL=entry.js.map" : "",
    );
    fs.writeFileSync(outEntryPath, entryLines.join("\n") + "\n", "utf8");
    if (sourcemap) {
      fs.writeFileSync(
        outEntryPath + ".map",
        JSON.stringify({ version: 3, file: "entry.js", sources: ["entry.ts"], names: [], mappings: "AAAA" }) + "\n",
        "utf8",
      );
    }
  }

  if (!flags.entry && fs.existsSync(entryTsPath)) {
    fs.rmSync(entryTsPath, { force: true });
  }

  // Carry over pre-linked external CommonJS vendor modules (e.g., fl-framework) from projectDir/bundle
  // into staged perModuleRelease bundles so protected exports resolve bare vendor requires & slim SDK accurately.
  const defaultProjectBundleDir = path.join(projectDir, "bundle");
  if (flags.perModuleRelease && path.resolve(bundleDir) !== path.resolve(defaultProjectBundleDir)) {
    const projectManifestPath = path.join(defaultProjectBundleDir, "godottsx.bundle.json");
    if (fs.existsSync(projectManifestPath)) {
      try {
        const projManifest = JSON.parse(fs.readFileSync(projectManifestPath, "utf8"));
        const knownSet = new Set(["entry.js", ...extraModules, ...sdkModules]);
        for (const rawMod of Array.isArray(projManifest.modules) ? projManifest.modules : []) {
          const normMod = String(rawMod || "").replace(/\\/g, "/");
          if (!normMod || !normMod.endsWith(".js") || knownSet.has(normMod) || normMod.startsWith("godottsx/")) {
            continue;
          }
          const srcAbs = path.join(defaultProjectBundleDir, normMod);
          if (!fs.existsSync(srcAbs)) continue;
          const dstAbs = path.join(bundleDir, normMod);
          fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
          fs.copyFileSync(srcAbs, dstAbs);
          extraModules.push(normMod);
          knownSet.add(normMod);
        }
      } catch {
        // ignore unreadable dev bundle manifest
      }
    }
  }

  let sdkSlimSummary = null;
  if (isRelease && flags["full-sdk"] !== true && flags["full-sdk"] !== "true") {
    if (isSourceRepoRoot(repoRoot)) {
      sdkSlimSummary = slimTranspiledSdkDirectoryForProject(repoRoot, projectDir, bundleDir, {
        bindingProfile,
        userSourceFiles: [outEntryPath, ...extraModules.map((m) => path.join(bundleDir, m))],
      });
    } else {
      sdkSlimSummary = { skipped: true, reason: "standalone-prebuilt-sdk" };
    }
  }

  const releaseSourceMaps = sourcemap && fs.existsSync(outEntryPath + ".map") ? ["entry.js.map"] : [];
  const manifest = {
    name: path.basename(projectDir),
    entry: "entry.js",
    buildMode: "release-single-bundle",
    modules: ["entry.js", ...extraModules, ...sdkModules],
    sourceMaps: releaseSourceMaps,
    scripts: behaviours.map((b) => ({
      className: b.className,
      baseType: b.baseType,
      isTool: b.isTool,
      source: b.resPath,
    })),
    runtimeContract: "godottsx-jsenv-v1",
    supportedBackends: ["v8"],
    businessLogicOwner: "typescript",
    moduleFormat: "commonjs",
  };
  fs.writeFileSync(path.join(bundleDir, "godottsx.bundle.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const entryHash = crypto.createHash("sha256").update(fs.readFileSync(outEntryPath)).digest("hex").slice(0, 16);
  const elapsedMs = Date.now() - startedAt;
  const summary = {
    ok: true,
    command: "bundle",
    toolchainMode: isSourceRepoRoot(repoRoot) ? "source-repo" : "standalone",
    cliEntryPath: __filename,
    mode: "release-single-bundle",
    projectDir,
    bindingProfile,
    sourcemap,
    minify: minifyOut,
    entryHash,
    scriptCount: behaviours.length,
    elapsedMs,
    ...(sdkSlimSummary ? { sdkSlim: sdkSlimSummary } : {}),
    scripts: behaviours.map((b) => b.className),
  };
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

async function cmdBundle(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  await runBundleOnce(projectDir, flags);
  if (flags.watch) {
    const watchRoot = fs.existsSync(path.join(projectDir, "scripts"))
      ? path.join(projectDir, "scripts")
      : projectDir;
    let timer = null;
    console.log(`[godottsx-cli] Watching ${watchRoot} for .ts changes...`);
    fs.watch(watchRoot, { recursive: true }, (_event, filename) => {
      if (!filename || !String(filename).endsWith(".ts")) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        runBundleOnce(projectDir, flags).catch((err) => {
          console.error("[godottsx-cli] Rebuild failed:", err.message || err);
        });
      }, 150);
    });
  }
}

function loadTrimConfigForCli(projectDir, flags) {
  const { TRIM_PRESETS } = getTrimMod();
  const cfgPath = flags["trim-config"]
    ? path.resolve(projectDir, String(flags["trim-config"]))
    : path.join(projectDir, "godottsx.trim.json");
  const raw = fs.existsSync(cfgPath)
    ? JSON.parse(fs.readFileSync(cfgPath, "utf8"))
    : { preset: typeof flags.preset === "string" && TRIM_PRESETS[flags.preset] ? flags.preset : "2d-ultra" };
  return { cfgPath, trimConfig: normalizeTrimConfig(raw) };
}

function cmdTrimScan(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const { trimConfig } = loadTrimConfigForCli(projectDir, flags);
  const report = scanProjectTrimConflicts(projectDir, trimConfig);
  console.log(JSON.stringify(report, null, 2));
  if (flags["fail-on-error"] && !report.ok) {
    process.exitCode = 2;
  }
}

function cmdTrimGenerateCustomPy(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const { trimConfig } = loadTrimConfigForCli(projectDir, flags);
  const outPath = flags.out
    ? path.resolve(projectDir, String(flags.out))
    : path.join(projectDir, "custom.py");
  const pySource = generateCustomPyFromTrimConfig(trimConfig);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, pySource, "utf8");
  console.log(JSON.stringify({ ok: true, outPath: path.relative(projectDir, outPath).replace(/\\/g, "/"), preset: trimConfig.preset }, null, 2));
}

function readProjectSelectionBindingProfile(projectDir) {
  const selPath = path.join(projectDir, "addons/godottsx_runtime/native-runtime-selection.json");
  if (fs.existsSync(selPath)) {
    try {
      const sel = JSON.parse(fs.readFileSync(selPath, "utf8"));
      if (sel && (sel.bindingProfile === "speed" || sel.bindingProfile === "compact")) {
        return sel.bindingProfile;
      }
    } catch {
      // 旧的工程配置损坏时交由后续真实宿主识别或默认值处理。
    }
  }
  return "";
}

function resolveNonHostInstallBindingProfile(projectDir, hostPlatform, explicitProfileFlag, defaultProfile = "speed") {
  const selectedProfile = readProjectSelectionBindingProfile(projectDir);
  if (selectedProfile) {
    return selectedProfile;
  }
  const installedHostProfile = detectInstalledHostBindingProfile(projectDir, hostPlatform);
  if (installedHostProfile) {
    return installedHostProfile;
  }
  if (explicitProfileFlag === "speed" || explicitProfileFlag === "compact") {
    return explicitProfileFlag;
  }
  return defaultProfile;
}

function resolveProjectBindingProfile(projectDir, explicitProfileFlag, defaultProfile = "speed") {
  if (explicitProfileFlag === "speed" || explicitProfileFlag === "compact") {
    return explicitProfileFlag;
  }
  const selectedProfile = readProjectSelectionBindingProfile(projectDir);
  if (selectedProfile) {
    return selectedProfile;
  }
  const installedHostProfile = detectInstalledHostBindingProfile(projectDir, detectHostDesktopPlatform(process.platform));
  if (installedHostProfile) {
    return installedHostProfile;
  }
  return defaultProfile;
}

function sha256FileHex(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sanitizeProjectGodotText(rawIni, options = {}) {
  const appName = options && options.appName ? String(options.appName).trim() : "";
  const sanitizedLines = [];
  let skipSection = false;
  let currentSection = "";
  for (const line of String(rawIni || "").split(/\r?\n/)) {
    const secMatch = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (secMatch) {
      const secName = secMatch[1].trim();
      currentSection = secName;
      skipSection = secName === "editor_plugins" || secName === "godottsx";
    }
    if (!skipSection) {
      if (
        appName &&
        currentSection === "application" &&
        /^\s*config\/name\s*=/.test(line) &&
        /godottsx/i.test(line)
      ) {
        sanitizedLines.push(`config/name=${JSON.stringify(appName)}`);
      } else {
        sanitizedLines.push(line);
      }
    }
  }
  return sanitizedLines.join("\n") + "\n";
}

function parseGodotUidCacheBin(rawBuf) {
  if (!Buffer.isBuffer(rawBuf) || rawBuf.length < 4) {
    return null;
  }
  const entryCount = rawBuf.readUInt32LE(0);
  if (entryCount > 262144) {
    return null;
  }
  const entries = [];
  let off = 4;
  for (let i = 0; i < entryCount; i += 1) {
    if (off + 12 > rawBuf.length) {
      return null;
    }
    const uidBigInt = rawBuf.readBigInt64LE(off);
    off += 8;
    const pathLen = rawBuf.readUInt32LE(off);
    off += 4;
    if (pathLen > 4096 || off + pathLen > rawBuf.length) {
      return null;
    }
    const resPath = rawBuf.subarray(off, off + pathLen).toString("utf8");
    off += pathLen;
    entries.push({ uidBigInt, resPath });
  }
  if (off !== rawBuf.length) {
    return null;
  }
  return entries;
}

function sanitizeGodotUidCacheBin(rawBuf, allowedResPathsSet, pathRemapMap = null) {
  const parsed = parseGodotUidCacheBin(rawBuf);
  if (!parsed) {
    const empty = Buffer.alloc(4);
    empty.writeUInt32LE(0, 0);
    return empty;
  }
  const kept = [];
  for (const item of parsed) {
    const mappedPath = (pathRemapMap && pathRemapMap.get(item.resPath)) || item.resPath;
    if (!mappedPath || /godottsx/i.test(mappedPath)) {
      continue;
    }
    if (
      allowedResPathsSet.has(mappedPath) ||
      allowedResPathsSet.has(`${mappedPath}.import`) ||
      allowedResPathsSet.has(`${mappedPath}.remap`)
    ) {
      kept.push({ uidBigInt: item.uidBigInt, resPath: mappedPath });
    }
  }
  const chunks = [Buffer.alloc(4)];
  chunks[0].writeUInt32LE(kept.length >>> 0, 0);
  for (const item of kept) {
    const pathBytes = Buffer.from(item.resPath, "utf8");
    const recHdr = Buffer.alloc(12);
    recHdr.writeBigInt64LE(item.uidBigInt, 0);
    recHdr.writeUInt32LE(pathBytes.length >>> 0, 8);
    chunks.push(recHdr, pathBytes);
  }
  return Buffer.concat(chunks);
}

function anonymizeStubResPath(resPath, masterKey32) {
  const digestHex = crypto
    .createHmac("sha256", masterKey32)
    .update(`jb-stealth-stub-v1:${resPath}`, "utf8")
    .digest("hex")
    .slice(0, 12);
  return `res://_r/s_${digestHex}.gdr`;
}

function rewriteTscnTextForShipping(rawText, stubPathRemap = null) {
  const { STEALTH_RUNTIME_NODE_CLASS } = getBundleCryptoMod();
  let out = String(rawText || "");
  out = out.replace(/\btype="GodotTSXRuntime"/g, `type="${STEALTH_RUNTIME_NODE_CLASS}"`);
  out = out.replace(/\bname="GodotTSXRuntime"/g, `name="${STEALTH_RUNTIME_NODE_CLASS}"`);
  out = out.replace(/\bparent="GodotTSXRuntime"/g, `parent="${STEALTH_RUNTIME_NODE_CLASS}"`);
  out = out.replace(/\bparent="GodotTSXRuntime\//g, `parent="${STEALTH_RUNTIME_NODE_CLASS}/`);
  out = out.replace(/\buid="uid:\/\/([^"]*godottsx[^"]*)"/gi, (_m, inner) => {
    const h = crypto.createHash("sha256").update(String(inner), "utf8").digest("hex").slice(0, 10);
    return `uid="uid://gdr${h}"`;
  });
  if (stubPathRemap && stubPathRemap.size > 0) {
    for (const [origPath, anonPath] of stubPathRemap.entries()) {
      out = out.split(`path="${origPath}"`).join(`path="${anonPath}"`);
    }
    const extIdRemap = new Map();
    out = out.replace(/\[ext_resource\b[^\r\n]*\bpath="res:\/\/_r\/s_([0-9a-f]{6})[0-9a-f]*\.gdr"[^\r\n]*\]/g, (line, hex6) => {
      const idMatch = line.match(/\bid="([^"]+)"/);
      if (!idMatch) return line;
      const oldId = idMatch[1];
      const numPrefixMatch = oldId.match(/^(\d+)_/);
      const newId = numPrefixMatch ? `${numPrefixMatch[1]}_${hex6}` : `s_${hex6}`;
      if (newId !== oldId) {
        extIdRemap.set(oldId, newId);
        return line.replace(`id="${oldId}"`, `id="${newId}"`);
      }
      return line;
    });
    for (const [oldId, newId] of extIdRemap.entries()) {
      out = out.split(`ExtResource("${oldId}")`).join(`ExtResource("${newId}")`);
      out = out.split(`ExtResource( "${oldId}" )`).join(`ExtResource( "${newId}" )`);
    }
  }
  return out;
}

function externalResourcePaths(resource, source) {
  return [...source.matchAll(/^\s*\[ext_resource\b[^\r\n]*?\bpath\s*=\s*"([^"]+)"/gm)].map(match => {
    const dep = match[1];
    return dep.includes("://") ? dep : "res://" + path.posix.join(path.posix.dirname(resource.slice(6)), dep);
  });
}

function computeReachableSceneAndStubClosure(projectDir, candidateFiles, candidateStubPaths) {
  const projGodotPath = path.join(projectDir, "project.godot");
  if (!fs.existsSync(projGodotPath)) {
    return {
      files: candidateFiles,
      stubPaths: candidateStubPaths,
      dynamicReferencedRes: new Set(),
    };
  }
  const { mainScene, autoloads } = parseProjectGodotSecuritySettings(fs.readFileSync(projGodotPath, "utf8"));
  const sceneFileMap = new Map();
  for (const item of candidateFiles) {
    if (item.resource.endsWith(".tscn") && item.source && fs.existsSync(item.source)) {
      sceneFileMap.set(item.resource, item.source);
    }
  }
  if (!mainScene || !sceneFileMap.has(mainScene)) {
    return {
      files: candidateFiles,
      stubPaths: candidateStubPaths,
      dynamicReferencedRes: new Set(),
    };
  }

  const dynamicReferencedRes = new Set();
  for (const tsItem of scanAllProjectTsFiles(projectDir)) {
    try {
      const txt = fs.readFileSync(tsItem.absPath, "utf8");
      const re = /["'`](res:\/\/[^"'`\r\n]+)["'`]/g;
      let m;
      while ((m = re.exec(txt)) !== null) {
        dynamicReferencedRes.add(m[1].trim());
      }
    } catch {
      // ignore unreadable file
    }
  }
  for (const item of candidateFiles) {
    if (item.resource.endsWith(".gd") && item.source && fs.existsSync(item.source)) {
      try {
        const txt = fs.readFileSync(item.source, "utf8");
        const re = /["'](res:\/\/[^"'\r\n]+)["']/g;
        let m;
        while ((m = re.exec(txt)) !== null) {
          dynamicReferencedRes.add(m[1].trim());
        }
      } catch {
        // ignore
      }
    }
  }

  const reachableRes = new Set([mainScene]);
  for (const rawTarget of Object.values(autoloads)) {
    const clean = String(rawTarget || "").replace(/^\*/, "").trim();
    if (clean.startsWith("res://")) {
      reachableRes.add(clean);
    }
  }
  for (const dynPath of dynamicReferencedRes) {
    reachableRes.add(dynPath);
  }

  const queue = [...reachableRes];
  const visitedTextResources = new Set();
  while (queue.length > 0) {
    const curRes = queue.pop();
    if (visitedTextResources.has(curRes)) continue;
    visitedTextResources.add(curRes);

    let absPath = sceneFileMap.get(curRes);
    if (!absPath && (curRes.endsWith(".tres") || curRes.endsWith(".tscn"))) {
      const cand = path.join(projectDir, curRes.replace(/^res:\/\//, ""));
      if (fs.existsSync(cand)) {
        absPath = cand;
      }
    }
    if (!absPath || !fs.existsSync(absPath)) continue;
    try {
      const txt = fs.readFileSync(absPath, "utf8");
      const references = new Set([...txt.matchAll(/\bpath="(res:\/\/[^"]+)"/g)].map(match => match[1]));
      for (const dependency of externalResourcePaths(curRes, txt)) references.add(dependency);
      for (const refRes of references) {
        if (!reachableRes.has(refRes)) {
          reachableRes.add(refRes);
          queue.push(refRes);
        }
      }
    } catch {
      // ignore binary resource
    }
  }

  const filteredFiles = candidateFiles.filter((item) => {
    if (item.resource.endsWith(".tscn")) {
      return reachableRes.has(item.resource);
    }
    return true;
  });
  const filteredStubs = candidateStubPaths.filter((stubRes) => reachableRes.has(stubRes));
  return {
    files: filteredFiles,
    stubPaths: filteredStubs,
    dynamicReferencedRes,
  };
}

function parseProjectGodotSecuritySettings(rawIni) {
  let currentSection = "";
  let mainScene = "";
  const autoloads = {};

  for (const rawLine of String(rawIni || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";")) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    }
    if (currentSection === "application" && key === "run/main_scene") {
      mainScene = val;
    } else if (currentSection === "autoload" && key) {
      autoloads[`autoload/${key}`] = val;
    }
  }
  return { mainScene, autoloads };
}

function buildPckIntegrityManifestFromEntries(
  entries,
  { strictRawFiles = true, skipGdextensionHash = false } = {},
) {
  const { STEALTH_ARCHIVE_RES_PATH } = getBundleCryptoMod();
  let mainScene = "";
  let autoloads = {};
  const allowedGd = {};
  const allowedScenes = {};
  const requiredFiles = {};
  const fileHashes = {};

  const projEntry = entries.find((e) => e.resource === "res://project.godot");
  if (projEntry && fs.existsSync(projEntry.source)) {
    const parsed = parseProjectGodotSecuritySettings(fs.readFileSync(projEntry.source, "utf8"));
    mainScene = parsed.mainScene;
    autoloads = parsed.autoloads;
  }

  for (const item of entries) {
    const res = String(item.resource || "");
    const src = item.source;
    if (
      !res ||
      !src ||
      res === "res://bundle/godottsx.bundle.jse" ||
      res === STEALTH_ARCHIVE_RES_PATH ||
      !fs.existsSync(src)
    ) {
      continue;
    }
    if (res.endsWith(".gd")) {
      allowedGd[res] = 1;
      fileHashes[res] = sha256FileHex(src);
      if (strictRawFiles) requiredFiles[res] = 1;
    } else if (
      res.endsWith(".tscn") ||
      (res.endsWith(".scn") && !res.startsWith("res://.godot/imported/"))
    ) {
      allowedScenes[res] = 1;
      fileHashes[res] = sha256FileHex(src);
      if (strictRawFiles) requiredFiles[res] = 1;
    } else if (
      res === "res://project.godot" ||
      res === "res://.godot/extension_list.cfg" ||
      (strictRawFiles && (res === "res://.godot/uid_cache.bin" || res.endsWith(".gdr"))) ||
      (!skipGdextensionHash && res.endsWith(".gdextension"))
    ) {
      fileHashes[res] = sha256FileHex(src);
      if (strictRawFiles) requiredFiles[res] = 1;
    }
  }

  return {
    v: 1,
    strict: Boolean(strictRawFiles),
    ms: mainScene,
    al: autoloads,
    gd: allowedGd,
    sc: allowedScenes,
    rf: requiredFiles,
    fh: fileHashes,
  };
}

function buildStandaloneProjectPckIntegrityManifest(projectDir) {
  const { files } = collectProtectedPckEntries(projectDir, "");
  const validEntries = files.filter((f) => f.source && fs.existsSync(f.source));
  // Godot's built-in GDScriptExportPlugin compiles addons/godottsx_editor/*.gd -> *.gdc before
  // GDScript EditorExportPlugin._export_file runs if the user's manual preset omits addons/godottsx_editor/**
  const editorAddonDir = path.join(projectDir, "addons/godottsx_editor");
  if (fs.existsSync(editorAddonDir)) {
    for (const entry of fs.readdirSync(editorAddonDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".gd")) {
        validEntries.push({
          source: path.join(editorAddonDir, entry.name),
          resource: `res://addons/godottsx_editor/${entry.name}`,
        });
      }
    }
  }
  const { STEALTH_RUNTIME_NODE_CLASS } = getBundleCryptoMod();
  const manifest = buildPckIntegrityManifestFromEntries(validEntries, { strictRawFiles: false });
  for (const item of validEntries) {
    if (item.resource.endsWith(".tscn") && manifest.fh[item.resource]) {
      let rawText = fs.readFileSync(item.source, "utf8");
      rawText = rawText.split('type="GodotTSXRuntime"').join(`type="${STEALTH_RUNTIME_NODE_CLASS}"`);
      rawText = rawText.split('name="GodotTSXRuntime"').join(`name="${STEALTH_RUNTIME_NODE_CLASS}"`);
      rawText = rawText.split('parent="GodotTSXRuntime"').join(`parent="${STEALTH_RUNTIME_NODE_CLASS}"`);
      rawText = rawText.split('parent="GodotTSXRuntime/').join(`parent="${STEALTH_RUNTIME_NODE_CLASS}/`);
      manifest.fh[item.resource] = crypto.createHash("sha256").update(Buffer.from(rawText, "utf8")).digest("hex");
    }
  }
  return manifest;
}

function isGdClassAotEnabled(flags) {
  return String(flags["gdclass-aot"]) === "true" && String(flags["no-gdclass-aot"]) !== "true";
}

function prepareExportAot(options, { platform, archs, bindingProfile, useTrimmedBindings, workParentDir, quiet, releaseSeed }) {
  const analyze = excludedModules =>
    analyzeAndCompileProjectMonolithicAot({
      shuffleEngineSlots: true,
      slotShuffleSeed: releaseSeed || null,
      ...options,
      excludedModules,
    });
  function link(analysis) {
    const targets = new Map();
    if (!analysis.hasMonolithicAot) return targets;
    for (const arch of archs) {
      if (useTrimmedBindings) {
        const projectAotCppPath = path.join(workParentDir, "project_aot_bundle.cpp");
        fs.writeFileSync(projectAotCppPath, analysis.monolithicCppSource);
        const trimmed = buildTrimmedNativeRuntime({
          root: repoRoot, projectDir: options.projectDir, platform, arch, bindingProfile,
          shipping: true, projectAotCppPath, quiet,
        });
        targets.set(arch, { ...trimmed, binaryBuffer: fs.readFileSync(trimmed.binaryPath) });
      } else {
        targets.set(arch, linkMonolithicNativeRuntime({
          repoRoot, platform, arch, bindingProfile, workParentDir, quiet,
          monolithicCppSource: analysis.monolithicCppSource,
          monolithicCppShards: analysis.monolithicCppShards,
          symbolShuffleSeed: releaseSeed || null,
        }));
      }
    }
    return targets;
  }
  const initial = analyze();
  try {
    return { analysis: initial, binaries: link(initial) };
  } catch (error) {
    if (error.code !== "AOT_BUILD_FAILED") throw error;
    // 仅在原生编译失败后逐个恢复候选模块。先恢复纯函数，供类级晋升解析其依赖。
    const candidates = [...initial.pureFunctionAotFiles, ...initial.gdClassAotFiles];
    const excluded = new Map(candidates.map(f => [f.relPath, "正在定位编译失败的模块"]));
    if (candidates.length === 1) {
      excluded.set(candidates[0].relPath, error.message);
    } else {
      for (const f of candidates) {
        excluded.delete(f.relPath);
        try {
          link(analyze(excluded));
        } catch (failure) {
          if (failure.code !== "AOT_BUILD_FAILED") throw failure;
          excluded.set(f.relPath, failure.message);
        }
      }
    }
    // 同一轮分析生成的 slot 和代码必须与最终打包的二进制一一对应。
    const analysis = analyze(excluded);
    return { analysis, binaries: link(analysis) };
  }
}

async function runProtectBundle(projectDir, flags = {}) {
  collectExportSceneInputs(projectDir);
  return buildProtectedBundle(projectDir, flags);
}

async function buildProtectedBundle(projectDir, flags) {
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const godotBin = resolveGodotEditorExecutable(flags.godot ? String(flags.godot) : "", repoRoot);
  const useTrimmedBindings = flags["trim-bindings"] === true || flags["trim-bindings"] === "true";
  const disableAstObf = flags["no-obfuscate"] === true || flags["no-obfuscate"] === "true";
  const disableAot = flags["no-aot"] === true || flags["no-aot"] === "true";
  const enableGdClassAot = isGdClassAotEnabled(flags);
  const disableGdClassAot = disableAot || !enableGdClassAot;
  const sourceRepoMode = isSourceRepoRoot(repoRoot);

  const standaloneWinMod = getStandaloneWindowsExportMod();
  let compilerDllPath = "";
  let standaloneDllPair = null;
  if (sourceRepoMode) {
    compilerDllPath = resolveWindowsCompilerDllPath(repoRoot, projectDir, bindingProfile);
  } else {
    const manifest = standaloneWinMod.readVerifiedStandaloneToolchainManifest(repoRoot);
    if (
      !manifest ||
      !manifest.windowsProtectedExport ||
      manifest.windowsProtectedExport.mode !== standaloneWinMod.STANDALONE_WINDOWS_EXPORT_MODE
    ) {
      throw new Error(
        "当前工具链不是完整源码仓库，也未包含有效的独立 Windows 导出声明（prebuilt/toolchain-manifest.json 缺失或损坏）。请重新安装正式 godottsx-toolchain.tar.gz，切勿在缺件或损坏环境下降级导出。",
      );
    }
    if (!disableAstObf) {
      // 独立模式下必须在编译前核验混淆模块存在，严禁因缺件自动关闭保护
      getObfuscatorMod();
    }
    standaloneDllPair = standaloneWinMod.resolveStandaloneWindowsDllPair(projectDir, bindingProfile);
    compilerDllPath = standaloneDllPair.compilerDllPath;
  }

  const stageDir = path.join(projectDir, ".godottsx", `protect-stage-${process.pid}-${Date.now()}`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    const keyInfo = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    const ed25519Info = ensureProjectEd25519SigningKey(
      projectDir,
      flags["signing-key"] ? String(flags["signing-key"]) : "",
    );
    const allTsFiles = scanAllProjectTsFiles(projectDir).map((f) => ({
      ...f,
      sourceText: fs.readFileSync(f.absPath, "utf8"),
    }));
    const allowedGdClassResSet = flags._internalAllowedGdClassResSet instanceof Set
      ? flags._internalAllowedGdClassResSet
      : null;

    let aotAnalysis;
    let binaries;
    if (sourceRepoMode) {
      // 源码仓库模式保留既有渐进式 C++20 Auto-AOT 与原生链接能力
      ({ analysis: aotAnalysis, binaries } = prepareExportAot({
        repoRoot,
        projectDir,
        allTsFiles,
        allowedGdClassResSet,
        disableAot,
        disableGdClassAot,
      }, { platform: "windows", archs: ["x86_64"], bindingProfile, useTrimmedBindings, workParentDir: stageDir, quiet: Boolean(flags.silent) }));
    } else {
      // 独立发行工具链模式：严格拒绝缺失的原生重链能力，对普通 V8 工程（含业务辅助模块）执行真实 TS 元数据与可达闭包分析
      standaloneWinMod.assertStandaloneWindowsCapabilities({
        allTsFiles,
        enableGdClassAot,
        useTrimmedBindings,
      });
      aotAnalysis = standaloneWinMod.analyzeStandaloneWindowsProjectV8({
        repoRoot,
        projectDir,
        allTsFiles,
        allowedGdClassResSet,
        disableAot,
      });
      binaries = new Map();
    }

    const hiddenAuditJsonPath = path.join(projectDir, ".godottsx", "aot-audit-report.json");
    const hiddenAuditMdPath = path.join(projectDir, ".godottsx", "aot-audit-report.md");
    fs.mkdirSync(path.dirname(hiddenAuditJsonPath), { recursive: true });
    fs.writeFileSync(hiddenAuditJsonPath, JSON.stringify(aotAnalysis.auditReport, null, 2) + "\n", "utf8");
    fs.writeFileSync(hiddenAuditMdPath, aotAnalysis.auditMarkdown, "utf8");
    if (typeof flags["aot-report"] === "string" && flags["aot-report"].trim()) {
      const explicitMdPath = path.resolve(projectDir, flags["aot-report"].trim());
      fs.mkdirSync(path.dirname(explicitMdPath), { recursive: true });
      fs.writeFileSync(explicitMdPath, aotAnalysis.auditMarkdown, "utf8");
      const explicitJsonPath = explicitMdPath.replace(/\.md$/i, "") + ".json";
      fs.writeFileSync(explicitJsonPath, JSON.stringify(aotAnalysis.auditReport, null, 2) + "\n", "utf8");
    }

    // Collect authoring metadata for ALL active @gdclass scripts (both C++20 promoted & V8 fallback)
    // so Godot ResourceLoader binds .gdr stubs to their className/@gdexport/@gdsignal contracts
    const allActiveGdClassTsFiles = [];
    const fallbackV8PreMetadataMap = {};
    const promotedPureRelSet = new Set(aotAnalysis.pureFunctionAotFiles.map((f) => f.relPath));
    const promotedGdClassRelSet = new Set(aotAnalysis.gdClassAotFiles.map((f) => f.relPath));
    const skippedRelSet = new Set(
      (aotAnalysis.auditReport.skippedExternalScripts || []).map((s) => String(s.file).replace(/\\/g, "/")),
    );

    for (const tsFile of allTsFiles) {
      if (promotedPureRelSet.has(tsFile.relPath) || skippedRelSet.has(tsFile.relPath)) {
        continue;
      }
      try {
        const meta = aotAnalysis.authoringByPath.get(tsFile.resPath);
        if (meta && meta.className && isDefaultProjectBundleTarget(meta)) {
          if (allowedGdClassResSet && !allowedGdClassResSet.has(tsFile.resPath)) {
            continue;
          }
          meta.isCommercial = true;
          allActiveGdClassTsFiles.push(tsFile);
          if (!promotedGdClassRelSet.has(tsFile.relPath)) {
            fallbackV8PreMetadataMap[tsFile.resPath] = meta;
          }
        }
      } catch {
        // Pure TypeScript helper / worker modules without @gdclass
      }
    }

    const isCrossArchJse = flags["cross-arch-jse"] === true || flags["cross-arch-jse"] === "true";
    const hasFallbackV8Scripts = aotAnalysis.fallbackV8Files.length > 0;

    let parsedManifest = {
      name: path.basename(projectDir),
      entry: "",
      modules: [],
    };
    let modulesToCompile = [];
    let obfStats = null;

    if (hasFallbackV8Scripts) {
      await runBundleOnce(projectDir, {
        profile: bindingProfile,
        release: true,
        perModuleRelease: true,
        minify: true,
        sourcemap: false,
        silent: true,
        bundleOutDir: stageDir,
        entry: flags.entry,
      });

      // Replace pure-function C++20 AOT modules with 1-line integer-slot native bridge stubs (__jsb_a)
      if (aotAnalysis.hasMonolithicAot && aotAnalysis.stubSourcesByRelJs) {
        for (const [relJs, stubCode] of Object.entries(aotAnalysis.stubSourcesByRelJs)) {
          const stagedJsPath = path.join(stageDir, relJs);
          fs.mkdirSync(path.dirname(stagedJsPath), { recursive: true });
          fs.writeFileSync(stagedJsPath, stubCode, "utf8");
        }
      }

      // Erase promoted C++20 @gdclass modules & unreachable @gdclass modules from V8 bundle completely
      const excludedV8GdClassRelJs = new Set();
      const excludedV8ClassNames = new Set();
      for (const f of aotAnalysis.gdClassAotFiles) {
        excludedV8GdClassRelJs.add(f.relPath.replace(/\.ts$/, ".js"));
      }
      for (const cname of aotAnalysis.promotedGdClassNames || []) {
        excludedV8ClassNames.add(cname);
      }
      for (const sk of aotAnalysis.auditReport.skippedExternalScripts || []) {
        excludedV8GdClassRelJs.add(String(sk.file).replace(/\\/g, "/").replace(/\.ts$/, ".js"));
        if (sk.className) excludedV8ClassNames.add(sk.className);
      }

      if (excludedV8GdClassRelJs.size > 0 && !flags.entry) {
        const v8Behaviours = scanProjectTsBehaviours(projectDir).filter(
          (b) =>
            !excludedV8ClassNames.has(b.className) &&
            (!allowedGdClassResSet || allowedGdClassResSet.has(b.resPath)),
        );
        const entryLines = [
          '"use strict";',
          'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
          "const registry = new GodotBehaviourRegistry();",
        ];
        for (const b of v8Behaviours) {
          const modRel = "./" + b.relPath.replace(/\.ts$/, ".js");
          entryLines.push(`const mod_${b.className} = require("${modRel}");`);
          entryLines.push(`const Ctor_${b.className} = mod_${b.className}.${b.className} || mod_${b.className}.default;`);
          entryLines.push(`if (typeof Ctor_${b.className} === "function") registry.register("${b.className}", Ctor_${b.className});`);
        }
        const exportedProps = [
          "factories",
          "createGodotJsBehaviourHost",
          ...v8Behaviours.map((b) => `${b.className}: factories.${b.className}`),
        ];
        entryLines.push(
          "const factories = registry.factories;",
          "function createGodotJsBehaviourHost(context) { return new GodotJsBehaviourHost(factories, context); }",
          `module.exports = { ${exportedProps.join(", ")} };`,
          "",
        );
        fs.writeFileSync(path.join(stageDir, "entry.js"), entryLines.join("\n"), "utf8");
      }

      const manifestPath = path.join(stageDir, "godottsx.bundle.json");
      parsedManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const rawModulesList = Array.isArray(parsedManifest.modules) ? parsedManifest.modules : ["entry.js"];

      const rawBusinessModules = [];
      const rawSdkModules = [];
      for (const modRel of rawModulesList) {
        const normRel = String(modRel).replace(/\\/g, "/");
        if (excludedV8GdClassRelJs.has(normRel)) {
          continue;
        }
        const absMod = path.join(stageDir, normRel);
        if (!fs.existsSync(absMod)) {
          throw new Error(`找不到待编译模块文件：${absMod}`);
        }
        const rawSrc = fs.readFileSync(absMod, "utf8");
        if (normRel.startsWith("godottsx/")) {
          rawSdkModules.push({
            moduleId: normRel,
            source: rawSrc,
          });
        } else {
          rawBusinessModules.push({
            moduleId: normRel,
            source: rawSrc,
          });
        }
      }

      // Destructive AST Control-Flow Flattening + Polymorphic Vault + Internalized SDK Glue (zero _1.js.._17.js in .pak!)
      if (!disableAstObf && rawBusinessModules.length > 0) {
        const sdkObf = obfuscateAndAnonymizeSdkModules({
          repoRoot,
          sdkModules: rawSdkModules,
        });
        const obf = obfuscateAndMergeBusinessModules({
          repoRoot,
          businessModules: rawBusinessModules,
          entryModuleId: String(parsedManifest.entry || "entry.js"),
          scriptMetadataMap: fallbackV8PreMetadataMap,
          projectTsSources: aotAnalysis.fallbackV8Files,
          aotExportRenameMap: aotAnalysis.aotExportRenameMap || {},
          sdkExportRenameMap: sdkObf.sdkExportRenameMap || {},
          sdkAnonIdMap: sdkObf.sdkAnonIdMap,
          internalizedSdkModules: sdkObf.anonymizedSdkModules,
        });
        obfStats = {
          ...obf.stats,
          anonymizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
          internalizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
          encryptedSdkStringCount: sdkObf.encryptedSdkStringCount,
          encryptedSdkNumberCount: sdkObf.encryptedSdkNumberCount,
          flattenedSdkFunctionCount: sdkObf.flattenedSdkFunctionCount,
          mangledSdkExportCount: Object.keys(sdkObf.sdkExportRenameMap || {}).length,
        };
        parsedManifest.entry = obf.mergedModuleId;
        parsedManifest.modules = [obf.mergedModuleId];
        modulesToCompile = [
          {
            moduleId: obf.mergedModuleId,
            source: escapeNonAsciiJsSource(obf.mergedSource),
          },
        ];
      } else {
        const fallbackSdkList = rawSdkModules.map((m) => ({
          moduleId: m.moduleId,
          source: escapeNonAsciiJsSource(m.source),
        }));
        modulesToCompile = [
          ...rawBusinessModules.map((m) => ({
            moduleId: m.moduleId,
            source: escapeNonAsciiJsSource(m.source),
          })),
          ...fallbackSdkList,
        ];
      }
    }

    const compiled = (modulesToCompile.length > 0 || allActiveGdClassTsFiles.length > 0)
      ? compileBytecodeAndMetadataViaGodot({
          godotBin,
          compilerDllPath,
          modulesToCompile: isCrossArchJse ? [] : modulesToCompile,
          tsFilesToInspect: allActiveGdClassTsFiles,
          workParentDir: path.join(projectDir, ".godottsx"),
        })
      : { v8VersionTag: 0, bytecodeModules: [], scriptMetadataMap: {} };

    const finalBytecodeModules = isCrossArchJse
      ? modulesToCompile.map((m) => ({
          moduleId: m.moduleId,
          utf16Length: 0,
          bytecode: buildCrossArchWrappedFactoryAsciiBuffer(m.source),
        }))
      : compiled.bytecodeModules;
    const finalV8VersionTag = (isCrossArchJse || finalBytecodeModules.length === 0) ? 0 : compiled.v8VersionTag;

    const pckIntegrityManifest =
      flags._internalPckIntegrityManifest || buildStandaloneProjectPckIntegrityManifest(projectDir);

    const stubPathRemap = flags._internalStubPathRemap instanceof Map
      ? flags._internalStubPathRemap
      : null;
    const remappedScriptMetadataMap = {};
    for (const [origResPath, metaVal] of Object.entries(compiled.scriptMetadataMap || {})) {
      const targetKey = (stubPathRemap && stubPathRemap.get(origResPath)) || origResPath;
      remappedScriptMetadataMap[targetKey] = mergeAuthoringLifecycle(metaVal, aotAnalysis.authoringByPath.get(origResPath));
    }

    const jseBuffer = packProtectedBundleJse({
      parsedManifest,
      scriptMetadataMap: remappedScriptMetadataMap,
      bytecodeModules: finalBytecodeModules,
      masterKey32: keyInfo.key,
      profile: bindingProfile,
      v8VersionTag: finalV8VersionTag,
      astObfuscated: !disableAstObf,
      aotPayload: null,
      pckIntegrityManifest,
      monolithicCpp20: Boolean(aotAnalysis.hasMonolithicAot),
      ed25519PrivateKey: ed25519Info.privateKey,
    });

    const monolithicLinkSummary = binaries.get("x86_64");
    let unstampedDll;
    let resolvedShippingDllPath = "";
    if (monolithicLinkSummary) {
      unstampedDll = monolithicLinkSummary.binaryBuffer;
      resolvedShippingDllPath = monolithicLinkSummary.binaryPath || "";
    } else if (!sourceRepoMode && standaloneDllPair) {
      resolvedShippingDllPath = standaloneDllPair.shippingDllPath;
      unstampedDll = fs.readFileSync(resolvedShippingDllPath);
    } else {
      const trimmedShippingSummary = useTrimmedBindings
        ? buildTrimmedNativeRuntime({
            root: repoRoot,
            projectDir,
            platform: "windows",
            arch: "x86_64",
            bindingProfile,
            shipping: true,
            quiet: Boolean(flags.silent),
          })
        : null;
      const shippingDllPath = trimmedShippingSummary
        ? trimmedShippingSummary.binaryPath
        : resolveWindowsShippingDllPath(repoRoot, projectDir, bindingProfile);
      resolvedShippingDllPath = shippingDllPath;
      unstampedDll = fs.readFileSync(shippingDllPath);
    }

    const preserveLegacyExport =
      flags["legacy-gdext-export"] === true || flags["legacy-gdext-export"] === "true";
    let hostExeTextSha256 =
      Buffer.isBuffer(flags._internalHostExeTextSha256) && flags._internalHostExeTextSha256.length === 32
        ? flags._internalHostExeTextSha256
        : null;
    if (!hostExeTextSha256) {
      let candidateExe = flags.template
        ? resolveWindowsReleaseTemplateExe(String(flags.template), repoRoot)
        : "";
      if (!candidateExe) {
        const presetsCfgPath = path.join(projectDir, "export_presets.cfg");
        if (fs.existsSync(presetsCfgPath)) {
          const presetsText = fs.readFileSync(presetsCfgPath, "utf8");
          const mTpl = presetsText.match(/^\s*custom_template\/release\s*=\s*"([^"]+)"/m);
          if (mTpl && mTpl[1]) {
            const resolvedCustom = path.isAbsolute(mTpl[1]) ? mTpl[1] : path.resolve(projectDir, mTpl[1]);
            if (fs.existsSync(resolvedCustom)) {
              candidateExe = resolvedCustom;
            }
          }
        }
      }
      if (!candidateExe) {
        candidateExe = resolveWindowsReleaseTemplateExe("", repoRoot);
      }
      hostExeTextSha256 = computePeTextSectionInfo(fs.readFileSync(candidateExe)).sha256;
    }
    const {
      JSE_FLAG_V8_BYTECODE,
      JSE_FLAG_MONOLITHIC_CPP20,
      JSE_FLAG_ED25519_SIGNED,
      JSE_FLAG_PCK_INTEGRITY,
    } = getBundleCryptoMod();
    const requiredBundleFlags =
      (((!isCrossArchJse && finalBytecodeModules.length > 0) ? JSE_FLAG_V8_BYTECODE : 0) |
        (aotAnalysis.hasMonolithicAot ? JSE_FLAG_MONOLITHIC_CPP20 : 0) |
        JSE_FLAG_ED25519_SIGNED |
        JSE_FLAG_PCK_INTEGRITY) >>> 0;
    const stamped = stampShippingDllKey(unstampedDll, keyInfo.key, {
      preserveLegacyExport,
      hostExeTextSha256,
      requiredBundleFlags,
      ed25519PublicKey32: ed25519Info.publicKey32,
      repoRoot,
    });
    keyInfo.key.fill(0);

    const outJsePath = flags["out-jse"]
      ? path.resolve(projectDir, String(flags["out-jse"]))
      : path.join(projectDir, ".godottsx/protected/godottsx.bundle.jse");
    const outDllPath = flags["out-dll"]
      ? path.resolve(projectDir, String(flags["out-dll"]))
      : path.join(projectDir, ".godottsx/protected/godottsx_runtime.dll");
    const legacyAotDllPath = flags["out-aot-dll"]
      ? path.resolve(projectDir, String(flags["out-aot-dll"]))
      : path.join(path.dirname(outDllPath), "godottsx_aot.dll");

    fs.mkdirSync(path.dirname(outJsePath), { recursive: true });
    fs.mkdirSync(path.dirname(outDllPath), { recursive: true });
    fs.writeFileSync(outJsePath, jseBuffer);
    fs.writeFileSync(outDllPath, stamped.stampedDll);
    // 仅在存在真实原生链接记录时加载链接器写入 provenance，避免独立普通 V8 导出无条件依赖链接器
    const linkProvenancePath =
      monolithicLinkSummary && monolithicLinkSummary.provenance
        ? writeStampedLinkProvenance(projectDir, monolithicLinkSummary, stamped.sha256)
        : null;

    // Ensure zero external godottsx_aot.dll exists on disk (all AOT machine code is monolithically fused into gd_native_core.dll)
    if (fs.existsSync(legacyAotDllPath)) {
      fs.rmSync(legacyAotDllPath, { force: true });
    }
    const siblingAotPath = path.join(path.dirname(outDllPath), "godottsx_aot.dll");
    if (fs.existsSync(siblingAotPath)) {
      fs.rmSync(siblingAotPath, { force: true });
    }

    const runtimeInputs = standaloneDllPair
      ? { ...standaloneDllPair }
      : {
          compilerDllPath,
          compilerDllSha256: fs.existsSync(compilerDllPath)
            ? crypto.createHash("sha256").update(fs.readFileSync(compilerDllPath)).digest("hex")
            : null,
          compilerDllBytes: fs.existsSync(compilerDllPath) ? fs.statSync(compilerDllPath).size : null,
          shippingDllPath: resolvedShippingDllPath || null,
          shippingDllSha256:
            resolvedShippingDllPath && fs.existsSync(resolvedShippingDllPath)
              ? crypto.createHash("sha256").update(fs.readFileSync(resolvedShippingDllPath)).digest("hex")
              : null,
          shippingDllBytes:
            resolvedShippingDllPath && fs.existsSync(resolvedShippingDllPath)
              ? fs.statSync(resolvedShippingDllPath).size
              : null,
        };

    return {
      ok: true,
      command: "protect-bundle",
      projectDir,
      bindingProfile,
      executionMode: aotAnalysis.executionMode || "source-repo-auto-aot",
      runtimeInputs,
      v8VersionTag: finalV8VersionTag,
      keySource: keyInfo.source,
      ed25519KeySource: ed25519Info.source,
      ed25519PublicKeyHex: ed25519Info.publicKey32.toString("hex"),
      moduleCount: finalBytecodeModules.length,
      protectedScriptCount: Object.keys(compiled.scriptMetadataMap || {}).length,
      protectedTsPaths: allActiveGdClassTsFiles.map((f) => f.resPath),
      fallbackV8TsPaths: aotAnalysis.fallbackV8Files.map((f) => f.resPath),
      astObfuscation: obfStats,
      aotAuditReportPath: hiddenAuditMdPath,
      aotAuditJsonPath: hiddenAuditJsonPath,
      aotAuditSummary: aotAnalysis.auditReport.summary,
      aotNative: aotAnalysis.hasMonolithicAot
        ? {
            enabled: true,
            deliveryMode: "monolithic-gd-native-core-cpp20",
            runtimeDeliveryTier: aotAnalysis.auditReport.summary.runtimeDeliveryTier,
            externalDllCount: 0,
            embeddedJsePeCount: 0,
            peExportsCount: 1,
            exportedFunctionCount: aotAnalysis.exportedFunctionCount,
            promotedGdClassCount: aotAnalysis.promotedGdClassCount,
            promotedGdClassNames: aotAnalysis.promotedGdClassNames,
            fallbackV8ScriptCount: aotAnalysis.fallbackV8Files.length,
            promotionRatePercent: aotAnalysis.auditReport.summary.promotionRatePercent,
            monolithicCppBytes: Buffer.byteLength(aotAnalysis.monolithicCppSource, "utf8"),
            linkElapsedMs: monolithicLinkSummary ? monolithicLinkSummary.elapsedMs : undefined,
          }
        : {
            enabled: false,
            runtimeDeliveryTier: aotAnalysis.auditReport.summary.runtimeDeliveryTier,
            fallbackV8ScriptCount: aotAnalysis.fallbackV8Files.length,
          },
      outJsePath,
      jseBytes: jseBuffer.length,
      jseSha256: crypto.createHash("sha256").update(jseBuffer).digest("hex"),
      outDllPath,
      linkProvenancePath,
      dllBytes: stamped.stampedDll.length,
      dllSha256: stamped.sha256,
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

let _cachedTsCompilerForCli = null;
function loadTsCompilerForCli() {
  if (_cachedTsCompilerForCli !== null) return _cachedTsCompilerForCli;
  const candidates = [
    path.join(repoRoot, "node_modules/typescript"),
    "typescript",
  ];
  for (const cand of candidates) {
    try {
      _cachedTsCompilerForCli = require(cand);
      return _cachedTsCompilerForCli;
    } catch {
      // try next
    }
  }
  _cachedTsCompilerForCli = false;
  return false;
}

function hasAstGdClassOrBehaviourDeclaration(sourceText, fileName = "script.ts") {
  const src = String(sourceText || "");
  if (!/@gdclass\b/.test(src) && !/\bGodotBehaviour\b/.test(src)) {
    return false;
  }
  const ts = loadTsCompilerForCli();
  if (!ts) {
    return /^\s*@gdclass\b/m.test(src) || /\bclass\s+[A-Za-z_][A-Za-z0-9_]*\s+extends\s+GodotBehaviour\b/.test(src);
  }
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  return sf.statements.some((stmt) => {
    if (!ts.isClassDeclaration(stmt)) return false;
    const mods = typeof ts.canHaveDecorators === "function" && ts.canHaveDecorators(stmt)
      ? (ts.getDecorators(stmt) || [])
      : (stmt.decorators || []);
    for (const dec of mods) {
      const expr = dec.expression;
      const name = ts.isCallExpression(expr)
        ? (ts.isIdentifier(expr.expression) ? expr.expression.text : "")
        : (ts.isIdentifier(expr) ? expr.text : "");
      if (name === "gdclass") return true;
    }
    for (const hc of stmt.heritageClauses || []) {
      if (hc.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const t of hc.types || []) {
        if (ts.isIdentifier(t.expression) && t.expression.text === "GodotBehaviour") return true;
      }
    }
    return false;
  });
}

function collectProtectedPckEntries(projectDir, jseFilePath, options = {}) {
  const stealthWindows = Boolean(options && options.stealthWindows);
  const excludedTopDirs = new Set([
    ".git",
    ".godottsx",
    ".vscode",
    "node_modules",
    "build",
    "dist",
    "bundle",
    "libs",
    "native-js",
    "tests",
    "tools",
    "export_templates",
    ".generated-checks",
  ]);
  const excludedExactFiles = new Set([
    "README.md",
    "godottsx.project.json",
    "godottsx.minigame.json",
    "godottsx.trim.json",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "export_presets.cfg",
    "extension_api.json",
    "custom.py",
    "addons/godottsx_runtime/native-runtime-selection.json",
  ]);

  const files = [];
  const stubPaths = [];
  const externalScripts = new Set();
  const deferredPlainTsMeta = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      const first = rel.split("/")[0];

      if (excludedTopDirs.has(first)) continue;
      if (rel === "addons/godottsx_editor" || rel.startsWith("addons/godottsx_editor/")) continue;
      if (rel === "addons/godottsx_runtime/bin" || rel.startsWith("addons/godottsx_runtime/bin/")) continue;
      if (stealthWindows && (rel === "addons/godottsx_runtime" || rel.startsWith("addons/godottsx_runtime/"))) {
        continue;
      }
      if (
        first === ".godot" &&
        rel !== ".godot" &&
        rel !== ".godot/imported" &&
        !rel.startsWith(".godot/imported/") &&
        ![
          ".godot/extension_list.cfg",
          ".godot/global_script_class_cache.cfg",
          ".godot/uid_cache.bin",
        ].includes(rel)
      ) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (excludedExactFiles.has(rel)) continue;
      if (/\.(?:dll|lib|pdb|obj|exp|so|dylib|wasm|map|key)$/i.test(entry.name)) continue;
      if (entry.name.endsWith(".d.ts") || entry.name.endsWith(".provenance.json")) continue;
      if (
        entry.name.endsWith(".js.uid") ||
        entry.name.endsWith(".ts.uid") ||
        entry.name.endsWith(".aot.ts.uid")
      ) {
        continue;
      }
      if (entry.name.endsWith(".gd.uid") && !fs.existsSync(abs.slice(0, -4))) {
        continue;
      }
      if (rel === "scripts/bridge/native_target_smoke.gd" || rel === "scripts/bridge/native_target_smoke.gd.uid") {
        continue;
      }

      if (entry.name.endsWith(".aot.ts")) {
        // Pure native AOT modules are compiled to x86_64 machine code; leave zero trace in PCK
        continue;
      }
      if (entry.name.endsWith(".ts")) {
        try {
          const rawTs = fs.readFileSync(abs, "utf8");
          const meta = parseTsAuthoringScriptMetadata(rawTs, `res://${rel}`);
          if (meta && meta.className) {
            if (hasAstGdClassOrBehaviourDeclaration(rawTs, rel)) {
              if (isDefaultProjectBundleTarget(meta)) {
                stubPaths.push(`res://${rel}`);
              } else {
                externalScripts.add(`res://${rel}`);
              }
            } else {
              deferredPlainTsMeta.push({
                resPath: `res://${rel}`,
                isDefaultTarget: isDefaultProjectBundleTarget(meta),
              });
            }
          }
        } catch {
          // Pure TS helper/worker modules without @gdclass leave zero trace in PCK
        }
        continue;
      }
      if (entry.name.endsWith(".js")) {
        // Never pack loose .js files into protected PCK
        continue;
      }

      files.push({
        source: abs,
        resource: `res://${rel}`,
      });
    }
  }

  walk(projectDir);
  if (deferredPlainTsMeta.length > 0) {
    // Preserve backward compatibility for legacy non-decorated .ts scripts explicitly attached in .tscn scenes,
    // while leaving plain TS helper/business classes out of stubPaths (zero redundant 9B stubs in APK/PCK).
    const sceneAttachedTsRes = new Set();
    for (const item of files) {
      if (!item.resource.endsWith(".tscn") || !item.source || !fs.existsSync(item.source)) continue;
      try {
        for (const dep of externalResourcePaths(item.resource, fs.readFileSync(item.source, "utf8"))) {
          if (dep.endsWith(".ts")) sceneAttachedTsRes.add(dep);
        }
      } catch {
        // ignore unreadable scene
      }
    }
    for (const cand of deferredPlainTsMeta) {
      if (!sceneAttachedTsRes.has(cand.resPath)) continue;
      if (cand.isDefaultTarget) {
        stubPaths.push(cand.resPath);
      } else {
        externalScripts.add(cand.resPath);
      }
    }
  }
  if (jseFilePath) {
    const { STEALTH_ARCHIVE_RES_PATH } = getBundleCryptoMod();
    files.push({
      source: jseFilePath,
      resource: stealthWindows ? STEALTH_ARCHIVE_RES_PATH : "res://bundle/godottsx.bundle.jse",
    });
  }
  files.sort((a, b) => a.resource.localeCompare(b.resource));
  stubPaths.sort();
  return { files, stubPaths, externalScripts };
}

function collectExportSceneInputs(projectDir, jsePath = "", options = {}) {
  const candidates = collectProtectedPckEntries(projectDir, jsePath, options);
  const selected = options.stealthWindows
    ? computeReachableSceneAndStubClosure(projectDir, candidates.files, candidates.stubPaths)
    : candidates;
  if (!candidates.externalScripts.size) return selected;
  const resources = new Map(selected.files.map(item => [item.resource, item.source]));
  for (const scene of resources.keys()) {
    if (!scene.endsWith(".tscn")) continue;
    const pending = [scene], visited = new Set();
    while (pending.length) {
      const res = pending.pop();
      if (visited.has(res)) continue;
      visited.add(res);
      for (const dep of externalResourcePaths(res, fs.readFileSync(resources.get(res), "utf8"))) {
        if (candidates.externalScripts.has(dep)) {
          throw new Error(`场景 ${scene} 引用了会被跳过的脚本 ${dep}（external_bundle_manifest）。请使用 Godot 自带的导出，或把该脚本改为不带 manifest 的 @gdclass。`);
        }
        if (dep.endsWith(".tres") && resources.has(dep)) pending.push(dep);
      }
    }
  }
  return selected;
}

async function runExportWindows(projectDir, flags = {}) {
  const standaloneWinMod = getStandaloneWindowsExportMod();
  const tempWorkDir = path.join(projectDir, ".godottsx", `export-win-${process.pid}-${Date.now()}`);
  const tempJse = path.join(tempWorkDir, "core_data.pak");
  const closure = collectExportSceneInputs(projectDir, tempJse, { stealthWindows: true });
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const godotBin = resolveGodotEditorExecutable(flags.godot ? String(flags.godot) : "", repoRoot);
  const templateExe = resolveWindowsReleaseTemplateExe(flags.template ? String(flags.template) : "", repoRoot);
  const appName = String(flags.name || path.basename(projectDir)).replace(/[^A-Za-z0-9_-]/g, "") || "Game";
  const outputDir = flags.out
    ? path.resolve(projectDir, String(flags.out))
    : path.join(projectDir, "build/windows-protected");

  const {
    PROTECTED_STUB_MAGIC,
    STEALTH_GDEXT_ENTRY_SYMBOL,
    STEALTH_GDEXT_RES_PATH,
    STEALTH_RUNTIME_DLL_NAME,
  } = getBundleCryptoMod();

  standaloneWinMod.assertValidOutputDirectoryTarget(outputDir, "Windows 保护导出目录（--out）");
  standaloneWinMod.assertNoLegacyWindowsExportConflicts(outputDir, STEALTH_RUNTIME_DLL_NAME);
  fs.mkdirSync(tempWorkDir, { recursive: true });

  try {
    const stagedDll = path.join(tempWorkDir, STEALTH_RUNTIME_DLL_NAME);
    const stagedPck = path.join(tempWorkDir, `${appName}.pck`);
    const stagedExe = path.join(tempWorkDir, `${appName}.exe`);
    const outDll = path.join(outputDir, STEALTH_RUNTIME_DLL_NAME);
    const outPck = path.join(outputDir, `${appName}.pck`);
    const outExe = path.join(outputDir, `${appName}.exe`);

    const stubFile = path.join(tempWorkDir, "protected_stub.gdr");
    fs.writeFileSync(stubFile, PROTECTED_STUB_MAGIC, "utf8");

    // Stage exact PCK files, reachable scene/script closure, anonymized script paths & sanitized metadata
    const files = closure.files;
    const stubPaths = closure.stubPaths;
    const allowedGdClassResSet = new Set(stubPaths);

    const previewKeyInfo = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    const stubPathRemap = new Map();
    for (const origStubRes of stubPaths) {
      if (closure.dynamicReferencedRes.has(origStubRes)) {
        stubPathRemap.set(origStubRes, origStubRes);
      } else {
        stubPathRemap.set(origStubRes, anonymizeStubResPath(origStubRes, previewKeyInfo.key));
      }
    }
    previewKeyInfo.key.fill(0);

    const projGodotEntry = files.find((f) => f.resource === "res://project.godot");
    if (projGodotEntry && fs.existsSync(projGodotEntry.source)) {
      const rawIni = fs.readFileSync(projGodotEntry.source, "utf8");
      const cleanProjGodot = path.join(tempWorkDir, "project.godot");
      fs.writeFileSync(cleanProjGodot, sanitizeProjectGodotText(rawIni, { appName }), "utf8");
      projGodotEntry.source = cleanProjGodot;
    }

    // Generate neutral stealth .gdextension and extension_list.cfg (zero godottsx branding or cross-OS paths)
    const stealthGdextFile = path.join(tempWorkDir, "gd_native_core.gdextension");
    fs.writeFileSync(
      stealthGdextFile,
      [
        "[configuration]",
        `entry_symbol = "${STEALTH_GDEXT_ENTRY_SYMBOL}"`,
        'compatibility_minimum = "4.3"',
        "reloadable = false",
        "",
        "[libraries]",
        `windows.debug.x86_64 = "res://${STEALTH_RUNTIME_DLL_NAME}"`,
        `windows.release.x86_64 = "res://${STEALTH_RUNTIME_DLL_NAME}"`,
        `windows.x86_64 = "res://${STEALTH_RUNTIME_DLL_NAME}"`,
        "",
      ].join("\n"),
      "utf8",
    );
    files.push({ source: stealthGdextFile, resource: STEALTH_GDEXT_RES_PATH });

    const generatedExtList = path.join(tempWorkDir, "extension_list.cfg");
    fs.writeFileSync(generatedExtList, `${STEALTH_GDEXT_RES_PATH}\n`, "utf8");
    const existingExtListIdx = files.findIndex((f) => f.resource === "res://.godot/extension_list.cfg");
    if (existingExtListIdx >= 0) {
      files[existingExtListIdx].source = generatedExtList;
    } else {
      files.push({ source: generatedExtList, resource: "res://.godot/extension_list.cfg" });
    }

    const generatedClassCache = path.join(tempWorkDir, "global_script_class_cache.cfg");
    fs.writeFileSync(generatedClassCache, "list=[]\n", "utf8");
    const existingClassCacheIdx = files.findIndex(
      (f) => f.resource === "res://.godot/global_script_class_cache.cfg",
    );
    if (existingClassCacheIdx >= 0) {
      files[existingClassCacheIdx].source = generatedClassCache;
    } else {
      files.push({ source: generatedClassCache, resource: "res://.godot/global_script_class_cache.cfg" });
    }

    // Rewrite kept .tscn files with anonymized .gdr script paths & stealth runtime node class
    let tscnStageIdx = 0;
    for (const item of files) {
      if (item.resource.endsWith(".tscn") && item.source && fs.existsSync(item.source)) {
        const rawTscn = fs.readFileSync(item.source, "utf8");
        const rewrittenTscn = rewriteTscnTextForShipping(rawTscn, stubPathRemap);
        const stagedTscnPath = path.join(tempWorkDir, `scene_${tscnStageIdx++}.tscn`);
        fs.writeFileSync(stagedTscnPath, rewrittenTscn, "utf8");
        item.source = stagedTscnPath;
      }
    }

    for (const origStubRes of stubPaths) {
      const finalStubRes = stubPathRemap.get(origStubRes) || origStubRes;
      files.push({ source: stubFile, resource: finalStubRes });
    }

    // Sanitize binary .godot/uid_cache.bin so zero SDK/editor/.ts paths leak inside the PCK
    const finalResSet = new Set(files.map((f) => f.resource));
    const uidCacheEntry = files.find((f) => f.resource === "res://.godot/uid_cache.bin");
    if (uidCacheEntry && uidCacheEntry.source && fs.existsSync(uidCacheEntry.source)) {
      const cleanUidBuf = sanitizeGodotUidCacheBin(
        fs.readFileSync(uidCacheEntry.source),
        finalResSet,
        stubPathRemap,
      );
      const stagedUidPath = path.join(tempWorkDir, "uid_cache.bin");
      fs.writeFileSync(stagedUidPath, cleanUidBuf);
      uidCacheEntry.source = stagedUidPath;
    }

    files.sort((a, b) => a.resource.localeCompare(b.resource));

    const pckIntegrityManifest = buildPckIntegrityManifestFromEntries(files, { strictRawFiles: true });
    const hostExeTextShaBuf = computePeTextSectionInfo(fs.readFileSync(templateExe)).sha256;
    pckIntegrityManifest.eh = hostExeTextShaBuf.toString("hex");

    const protectSummary = await buildProtectedBundle(projectDir, {
      ...flags,
      profile: bindingProfile,
      godot: godotBin,
      "out-jse": tempJse,
      "out-dll": stagedDll,
      _internalPckIntegrityManifest: pckIntegrityManifest,
      _internalHostExeTextSha256: hostExeTextShaBuf,
      _internalAllowedGdClassResSet: allowedGdClassResSet,
      _internalStubPathRemap: stubPathRemap,
    });

    const packSpecPath = path.join(tempWorkDir, "pack-spec.json");
    const packScriptPath = path.join(tempWorkDir, "pack_protected_pck.gd");

    fs.writeFileSync(packSpecPath, JSON.stringify({ output: stagedPck, files }, null, 2), "utf8");
    fs.writeFileSync(
      packScriptPath,
      [
        "extends SceneTree",
        "",
        "func _init() -> void:",
        "\tvar args := OS.get_cmdline_user_args()",
        "\tif args.is_empty():",
        '\t\tprinterr("missing_pack_spec_arg")',
        "\t\tquit(2)",
        "\t\treturn",
        "\tvar sf := FileAccess.open(args[0], FileAccess.READ)",
        "\tif sf == null:",
        '\t\tprinterr("cannot_open_pack_spec")',
        "\t\tquit(3)",
        "\t\treturn",
        "\tvar spec: Dictionary = JSON.parse_string(sf.get_as_text())",
        "\tvar packer := PCKPacker.new()",
        '\tvar err := packer.pck_start(String(spec["output"]))',
        "\tif err != OK:",
        '\t\tprinterr("pck_start_failed:" + str(err))',
        "\t\tquit(4)",
        "\t\treturn",
        '\tfor item in spec.get("files", []):',
        '\t\tvar add_err := packer.add_file(String(item["resource"]), String(item["source"]))',
        "\t\tif add_err != OK:",
        '\t\t\tprinterr("pck_add_file_failed:" + String(item["resource"]) + ":" + str(add_err))',
        "\t\t\tquit(5)",
        "\t\t\treturn",
        "\tvar flush_err := packer.flush(false)",
        "\tif flush_err != OK:",
        '\t\tprinterr("pck_flush_failed:" + str(flush_err))',
        "\t\tquit(6)",
        "\t\treturn",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );

    // Pack PCK using an isolated empty project dir so open Godot Editor on projectDir never contends
    const packHostDir = path.join(tempWorkDir, "packer-host");
    fs.mkdirSync(packHostDir, { recursive: true });
    fs.writeFileSync(
      path.join(packHostDir, "project.godot"),
      "; Engine configuration file.\nconfig_version=5\n\n[application]\nconfig/name=\"GodotTSXPckPacker\"\n",
      "utf8",
    );

    const packRes = cp.spawnSync(
      godotBin,
      ["--headless", "--path", packHostDir, "--script", packScriptPath, "--", packSpecPath],
      {
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    if (packRes.error) throw packRes.error;
    if (packRes.status !== 0) {
      throw new Error(
        `PCK 打包失败（退出码=${packRes.status}）\n${packRes.stdout || ""}\n${packRes.stderr || ""}`,
      );
    }
    if (!fs.existsSync(stagedPck) || fs.statSync(stagedPck).size <= 0) {
      throw new Error(`PCK 打包完成后未生成有效的非空 PCK 文件：${stagedPck}`);
    }

    fs.copyFileSync(templateExe, stagedExe);
    const stagedExeBytes = fs.statSync(stagedExe).size;
    const stagedExeSha256 = crypto.createHash("sha256").update(fs.readFileSync(stagedExe)).digest("hex");
    const stagedPckBytes = fs.statSync(stagedPck).size;
    const stagedPckSha256 = crypto.createHash("sha256").update(fs.readFileSync(stagedPck)).digest("hex");

    const distribution = {
      schema: "godottsx-windows-protected-distribution-v1",
      platform: "windows-x86_64",
      bindingProfile,
      executionMode: protectSummary.executionMode || "source-repo-auto-aot",
      runtimeInputs: protectSummary.runtimeInputs || null,
      protection: {
        mode: "v8-bytecode-aead-jse-v3-wb-pckguard-aot",
        cipher: "chacha20-poly1305",
        kdf: "hkdf-sha256",
        headerlessHighEntropyJse: true,
        whiteboxShardsAndTextDigestBound: true,
        pckResourceIntegritySealed: true,
        classDbShippingSurfaceMinimized: true,
        shippingDllHardened: true,
        antiDebugAndHookGuard: true,
        cdpPhysicallyStripped: true,
        v8CodeSerializerPhysicallyDestroyed: true,
        ed25519OfflineAsymmetricSigned: true,
        ed25519PublicKeyHex: protectSummary.ed25519PublicKeyHex || null,
        perProjectKeyStamped: true,
        sdkGlueInternalizedInBundle: true,
        astControlFlowFlattened: Boolean(protectSummary.astObfuscation),
        astObfuscation: protectSummary.astObfuscation || null,
        aotNativeMachineCode: protectSummary.aotNative || { enabled: false },
        aotAuditReportPath: protectSummary.aotAuditReportPath || null,
        aotAuditJsonPath: protectSummary.aotAuditJsonPath || null,
        aotAuditSummary: protectSummary.aotAuditSummary || null,
        v8BytecodeModuleCountInPak: protectSummary.moduleCount,
        plaintextJsCountInPck: 0,
        plaintextTsCountInPck: 0,
        sourceMapCountInPck: 0,
        stubTsCountInPck: stubPaths.length,
        v8VersionTag: protectSummary.v8VersionTag,
      },
      exeFile: path.basename(outExe),
      exeBytes: stagedExeBytes,
      exeSha256: stagedExeSha256,
      pckFile: path.basename(outPck),
      pckBytes: stagedPckBytes,
      pckSha256: stagedPckSha256,
      runtimeDllFile: STEALTH_RUNTIME_DLL_NAME,
      runtimeDllBytes: protectSummary.dllBytes,
      runtimeDllSha256: protectSummary.dllSha256,
      jseBytes: protectSummary.jseBytes,
      jseSha256: protectSummary.jseSha256,
      engineRebuilt: false,
      elapsedMs: Date.now() - startedAt,
    };

    // 全部产物准备完毕后再原子提交到目标输出目录，任何失败均完整回滚保旧且不清理无关文件
    const deliveryItems = [
      { fileName: STEALTH_RUNTIME_DLL_NAME, sourcePath: stagedDll },
      { fileName: path.basename(outPck), sourcePath: stagedPck },
      { fileName: path.basename(outExe), sourcePath: stagedExe },
    ];
    if (flags["write-report"] === true || flags["write-report"] === "true") {
      deliveryItems.push({
        fileName: "distribution.json",
        buffer: Buffer.from(JSON.stringify(distribution, null, 2) + "\n", "utf8"),
      });
      if (protectSummary.aotAuditReportPath && fs.existsSync(protectSummary.aotAuditReportPath)) {
        deliveryItems.push({
          fileName: "aot-audit-report.md",
          sourcePath: protectSummary.aotAuditReportPath,
        });
      }
      if (protectSummary.aotAuditJsonPath && fs.existsSync(protectSummary.aotAuditJsonPath)) {
        deliveryItems.push({
          fileName: "aot-audit-report.json",
          sourcePath: protectSummary.aotAuditJsonPath,
        });
      }
    }

    // 提交前再次核对遗留名称冲突并原子提交全部交付件，彻底消除提交后无回滚删除窗口
    standaloneWinMod.assertNoLegacyWindowsExportConflicts(outputDir, STEALTH_RUNTIME_DLL_NAME);
    standaloneWinMod.commitOutputFilesAtomic(outputDir, deliveryItems, "Windows 保护导出");

    return {
      ok: true,
      command: "export-windows",
      outputDir,
      exePath: outExe,
      pckPath: outPck,
      runtimeDllPath: outDll,
      ...distribution,
    };
  } finally {
    fs.rmSync(tempWorkDir, { recursive: true, force: true });
  }
}

async function cmdProtectBundle(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runProtectBundle(projectDir, flags);
  console.log(JSON.stringify(summary, null, 2));
}

async function cmdExportWindows(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runExportWindows(projectDir, flags);
  console.log(JSON.stringify(summary, null, 2));
}

function resolveAndroidSdkForCli(explicitPath) {
  const candidates = [
    explicitPath ? String(explicitPath) : "",
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(path.join(cand, "ndk"))) {
      return path.resolve(cand);
    }
  }
  throw new Error("未找到包含 NDK 的 Android SDK，请通过 --android-sdk 或 ANDROID_HOME 指定。");
}

function resolveJavaHomeForCli(explicitPath) {
  const exe = process.platform === "win32" ? "java.exe" : "java";
  const candidates = [
    explicitPath ? String(explicitPath) : "",
    process.env.JAVA_HOME,
    process.env.JAVA17_HOME,
    "D:\\soft\\java17",
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(path.join(cand, "bin", exe))) {
      return path.resolve(cand);
    }
  }
  throw new Error("未找到 JDK 17，请通过 --java-home 或 JAVA_HOME 指定。");
}

function resolveAndroidKeystoreForCli(explicitPath) {
  const candidates = [
    explicitPath ? String(explicitPath) : "",
    process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PATH,
    path.join(process.env.APPDATA || "", "Godot", "keystores", "debug.keystore"),
    path.join(process.env.USERPROFILE || process.env.HOME || "", ".android", "debug.keystore"),
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      return path.resolve(cand);
    }
  }
  throw new Error("未找到 Android 签名 Keystore，请通过 --keystore 指定。");
}

function ensureAndroidShippingSoPath(arch, bindingProfile, quiet = false) {
  const sub = bindingProfile === "speed" ? "release-v8-speed-shipping" : "release-v8-shipping";
  const soPath = path.join(
    repoRoot,
    ".generated-checks/native-runtime-shipping/android",
    sub,
    arch,
    "libgodottsx_runtime.so",
  );
  if (fs.existsSync(soPath)) {
    return soPath;
  }
  const buildScript = path.join(repoRoot, "tools/native-runtime-build-toolchain/build-android-v8.cjs");
  const buildArgs = [
    buildScript,
    `--arch=${arch}`,
    `--binding-profile=${bindingProfile}`,
    "--shipping",
  ];
  const res = cp.spawnSync(process.execPath, buildArgs, {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (!quiet) {
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
  }
  if (res.error) throw res.error;
  if (res.status !== 0 || !fs.existsSync(soPath)) {
    throw new Error(`Android ${arch} shipping .so 构建失败（退出码=${res.status}）\n${res.stderr || res.stdout || ""}`);
  }
  return soPath;
}

function ensureAndroidProjectGodotSettings(rawIni, options = {}) {
  let clean = sanitizeProjectGodotText(rawIni, options);
  if (!/textures\/vram_compression\/import_etc2_astc\s*=\s*true/i.test(clean)) {
    if (/^\s*\[rendering\]\s*$/m.test(clean)) {
      clean = clean.replace(
        /^(\s*\[rendering\]\s*)$/m,
        "$1\ntextures/vram_compression/import_etc2_astc=true",
      );
    } else {
      clean = `${clean.trimEnd()}\n\n[rendering]\ntextures/vram_compression/import_etc2_astc=true\n`;
    }
  }
  // 商业加密导出阶段 scripts/*.ts 已替换为 GDR_SC01 占位存根且 bundle.jse 绑定目标端白盒密钥，
  // 若宿主编辑器开启 convert_text_resources_to_binary=true，会在重序列化 .tscn -> .scn 时因无法解密目标端 .jse 而丢弃脚本与 @gdexport 属性，
  // 同时生成的 .godot/exported/*.scn 也会破坏 PCK 场景白名单完整性校验；因此 Android 导出必须保留原样 .tscn/.tres。
  if (/^\s*export\/convert_text_resources_to_binary\s*=/m.test(clean)) {
    clean = clean.replace(
      /^\s*export\/convert_text_resources_to_binary\s*=.*$/m,
      "export/convert_text_resources_to_binary=false",
    );
  } else if (/^\s*\[editor\]\s*$/m.test(clean)) {
    clean = clean.replace(
      /^(\s*\[editor\]\s*)$/m,
      "$1\nexport/convert_text_resources_to_binary=false",
    );
  } else {
    clean = `${clean.trimEnd()}\n\n[editor]\nexport/convert_text_resources_to_binary=false\n`;
  }
  return clean;
}

function buildCrossArchWrappedFactoryAsciiBuffer(jsSource) {
  const clean = String(jsSource || "")
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//# sourceMappingURL=") && !t.startsWith("//@ sourceMappingURL=");
    })
    .join("\n");
  const wrapped = `(function(require, module, exports) {${clean}\n});`;
  return Buffer.from(escapeNonAsciiJsSource(wrapped), "ascii");
}

async function runExportAndroid(projectDir, flags = {}) {
  const sceneInputs = collectExportSceneInputs(projectDir);
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const godotBin = resolveGodotEditorExecutable(flags.godot ? String(flags.godot) : "", repoRoot);
  const androidSdk = resolveAndroidSdkForCli(flags["android-sdk"]);
  const javaHome = resolveJavaHomeForCli(flags["java-home"]);
  const keystorePath = resolveAndroidKeystoreForCli(flags.keystore);
  const keystoreUser = String(flags["keystore-user"] || "androiddebugkey");
  const keystorePassword = String(flags["keystore-password"] || "android");

  const rawArchs = String(flags.archs || flags.arch || "arm64")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const archs = [...new Set(rawArchs)];
  for (const a of archs) {
    if (a !== "arm64" && a !== "x86_64") {
      throw new Error(`不支持的 Android 目标架构：${a}（仅支持 arm64 或 x86_64）`);
    }
  }
  if (archs.length === 0) {
    archs.push("arm64");
  }

  const appName = String(flags.name || path.basename(projectDir)).replace(/[^A-Za-z0-9_-]/g, "") || "Game";
  const packageName = String(
    flags["package-name"] || `org.godottsx.${appName.toLowerCase().replace(/[^a-z0-9_]/g, "_")}`,
  );
  const rawOut = flags.out ? path.resolve(projectDir, String(flags.out)) : path.join(projectDir, "build/android-protected");
  const outApkPath = rawOut.toLowerCase().endsWith(".apk") ? rawOut : path.join(rawOut, `${appName}.apk`);
  const outputDir = path.dirname(outApkPath);
  fs.mkdirSync(outputDir, { recursive: true });

  const useTrimmedBindings = flags["trim-bindings"] === true || flags["trim-bindings"] === "true";
  const disableAstObf = flags["no-obfuscate"] === true || flags["no-obfuscate"] === "true";
  const disableAot = flags["no-aot"] === true || flags["no-aot"] === "true";
  const disableGdClassAot = disableAot || !isGdClassAotEnabled(flags);

  const tempWorkDir = path.join(projectDir, ".godottsx", `export-apk-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tempWorkDir, { recursive: true });

  try {
    const keyInfo = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    const ed25519Info = ensureProjectEd25519SigningKey(
      projectDir,
      flags["signing-key"] ? String(flags["signing-key"]) : "",
    );
    const allTsFiles = scanAllProjectTsFiles(projectDir).map((f) => ({
      ...f,
      sourceText: fs.readFileSync(f.absPath, "utf8"),
    }));

    const androidStubSet = new Set(sceneInputs.stubPaths);
    const { analysis: aotAnalysis, binaries } = prepareExportAot({
      repoRoot,
      projectDir,
      allTsFiles,
      allowedGdClassResSet: androidStubSet,
      disableAot,
      disableGdClassAot,
    }, { platform: "android", archs, bindingProfile, useTrimmedBindings, workParentDir: tempWorkDir, quiet: Boolean(flags.silent) });
    const hiddenAuditJsonPath = path.join(projectDir, ".godottsx", "aot-audit-report.json");
    const hiddenAuditMdPath = path.join(projectDir, ".godottsx", "aot-audit-report.md");
    fs.mkdirSync(path.dirname(hiddenAuditJsonPath), { recursive: true });
    fs.writeFileSync(hiddenAuditJsonPath, JSON.stringify(aotAnalysis.auditReport, null, 2) + "\n", "utf8");
    fs.writeFileSync(hiddenAuditMdPath, aotAnalysis.auditMarkdown, "utf8");

    const allActiveGdClassTsFiles = [];
    const fallbackV8PreMetadataMap = {};
    const promotedPureRelSet = new Set(aotAnalysis.pureFunctionAotFiles.map((f) => f.relPath));
    const promotedGdClassRelSet = new Set(aotAnalysis.gdClassAotFiles.map((f) => f.relPath));
    const skippedRelSet = new Set(
      (aotAnalysis.auditReport.skippedExternalScripts || []).map((s) => String(s.file).replace(/\\/g, "/")),
    );
    for (const tsFile of allTsFiles) {
      if (promotedPureRelSet.has(tsFile.relPath) || skippedRelSet.has(tsFile.relPath)) continue;
      try {
        const meta = aotAnalysis.authoringByPath.get(tsFile.resPath);
        if (meta && meta.className && isDefaultProjectBundleTarget(meta) && androidStubSet.has(tsFile.resPath)) {
          meta.isCommercial = true;
          allActiveGdClassTsFiles.push(tsFile);
          if (!promotedGdClassRelSet.has(tsFile.relPath)) {
            fallbackV8PreMetadataMap[tsFile.resPath] = meta;
          }
        }
      } catch {
        // Pure TypeScript helper / worker modules without @gdclass
      }
    }

    let parsedManifest = { name: path.basename(projectDir), entry: "", modules: [] };
    let modulesToEncrypt = [];
    let obfStats = null;

    if (aotAnalysis.fallbackV8Files.length > 0) {
      const bundleStageDir = path.join(tempWorkDir, "bundle-stage");
      fs.mkdirSync(bundleStageDir, { recursive: true });
      await runBundleOnce(projectDir, {
        profile: bindingProfile,
        release: true,
        perModuleRelease: true,
        minify: true,
        sourcemap: false,
        silent: true,
        bundleOutDir: bundleStageDir,
        entry: flags.entry,
      });

      if (aotAnalysis.hasMonolithicAot && aotAnalysis.stubSourcesByRelJs) {
        for (const [relJs, stubCode] of Object.entries(aotAnalysis.stubSourcesByRelJs)) {
          const stagedJsPath = path.join(bundleStageDir, relJs);
          fs.mkdirSync(path.dirname(stagedJsPath), { recursive: true });
          fs.writeFileSync(stagedJsPath, stubCode, "utf8");
        }
      }

      const excludedV8GdClassRelJs = new Set(
        aotAnalysis.gdClassAotFiles.map((f) => f.relPath.replace(/\.ts$/, ".js")),
      );
      const excludedV8ClassNames = new Set(aotAnalysis.promotedGdClassNames || []);
      for (const sk of aotAnalysis.auditReport.skippedExternalScripts || []) {
        excludedV8GdClassRelJs.add(String(sk.file).replace(/\\/g, "/").replace(/\.ts$/, ".js"));
        if (sk.className) excludedV8ClassNames.add(sk.className);
      }

      if (excludedV8GdClassRelJs.size > 0 && !flags.entry) {
        const v8Behaviours = scanProjectTsBehaviours(projectDir).filter(
          (b) => !excludedV8ClassNames.has(b.className),
        );
        const entryLines = [
          '"use strict";',
          'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
          "const registry = new GodotBehaviourRegistry();",
        ];
        for (const b of v8Behaviours) {
          const modRel = "./" + b.relPath.replace(/\.ts$/, ".js");
          entryLines.push(`const mod_${b.className} = require("${modRel}");`);
          entryLines.push(`const Ctor_${b.className} = mod_${b.className}.${b.className} || mod_${b.className}.default;`);
          entryLines.push(`if (typeof Ctor_${b.className} === "function") registry.register("${b.className}", Ctor_${b.className});`);
        }
        const exportedProps = [
          "factories",
          "createGodotJsBehaviourHost",
          ...v8Behaviours.map((b) => `${b.className}: factories.${b.className}`),
        ];
        entryLines.push(
          "const factories = registry.factories;",
          "function createGodotJsBehaviourHost(context) { return new GodotJsBehaviourHost(factories, context); }",
          `module.exports = { ${exportedProps.join(", ")} };`,
          "",
        );
        fs.writeFileSync(path.join(bundleStageDir, "entry.js"), entryLines.join("\n"), "utf8");
      }

      parsedManifest = JSON.parse(fs.readFileSync(path.join(bundleStageDir, "godottsx.bundle.json"), "utf8"));
      const rawModulesList = Array.isArray(parsedManifest.modules) ? parsedManifest.modules : ["entry.js"];
      const rawBusinessModules = [];
      const rawSdkModules = [];
      for (const modRel of rawModulesList) {
        const normRel = String(modRel).replace(/\\/g, "/");
        if (excludedV8GdClassRelJs.has(normRel)) continue;
        const rawSrc = fs.readFileSync(path.join(bundleStageDir, normRel), "utf8");
        if (normRel.startsWith("godottsx/")) {
          rawSdkModules.push({ moduleId: normRel, source: rawSrc });
        } else {
          rawBusinessModules.push({ moduleId: normRel, source: rawSrc });
        }
      }

      if (!disableAstObf && rawBusinessModules.length > 0) {
        const sdkObf = obfuscateAndAnonymizeSdkModules({
          repoRoot,
          sdkModules: rawSdkModules,
        });
        const obf = obfuscateAndMergeBusinessModules({
          repoRoot,
          businessModules: rawBusinessModules,
          entryModuleId: String(parsedManifest.entry || "entry.js"),
          scriptMetadataMap: fallbackV8PreMetadataMap,
          projectTsSources: aotAnalysis.fallbackV8Files,
          aotExportRenameMap: aotAnalysis.aotExportRenameMap || {},
          sdkExportRenameMap: sdkObf.sdkExportRenameMap || {},
          sdkAnonIdMap: sdkObf.sdkAnonIdMap,
          internalizedSdkModules: sdkObf.anonymizedSdkModules,
        });
        obfStats = {
          ...obf.stats,
          anonymizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
          internalizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
          encryptedSdkStringCount: sdkObf.encryptedSdkStringCount,
          encryptedSdkNumberCount: sdkObf.encryptedSdkNumberCount,
          flattenedSdkFunctionCount: sdkObf.flattenedSdkFunctionCount,
          mangledSdkExportCount: Object.keys(sdkObf.sdkExportRenameMap || {}).length,
        };
        parsedManifest.entry = obf.mergedModuleId;
        parsedManifest.modules = [obf.mergedModuleId];
        modulesToEncrypt = [{ moduleId: obf.mergedModuleId, source: obf.mergedSource }];
      } else {
        modulesToEncrypt = [...rawBusinessModules, ...rawSdkModules];
      }
    }

    let finalMetadataMap = {};
    for (const tsFile of allActiveGdClassTsFiles) {
      try {
        const m = aotAnalysis.authoringByPath.get(tsFile.resPath);
        if (m && m.className) {
          m.isCommercial = true;
          finalMetadataMap[tsFile.resPath] = m;
        }
      } catch {
        // ignore
      }
    }
    if (allActiveGdClassTsFiles.length > 0 && process.platform === "win32") {
      try {
        const compilerDllPath = resolveWindowsCompilerDllPath(repoRoot, projectDir, bindingProfile);
        const metaExtracted = compileBytecodeAndMetadataViaGodot({
          godotBin,
          compilerDllPath,
          modulesToCompile: [],
          tsFilesToInspect: allActiveGdClassTsFiles,
          workParentDir: tempWorkDir,
        });
        if (metaExtracted && metaExtracted.scriptMetadataMap && Object.keys(metaExtracted.scriptMetadataMap).length > 0) {
          for (const [resPath, extracted] of Object.entries(metaExtracted.scriptMetadataMap)) {
            finalMetadataMap[resPath] = mergeAuthoringLifecycle(extracted, aotAnalysis.authoringByPath.get(resPath));
          }
        }
      } catch {
        // Fallback to finalMetadataMap if host editor DLL is unavailable
      }
    }

    const crossArchEncryptedModules = modulesToEncrypt.map((m) => ({
      moduleId: m.moduleId,
      utf16Length: 0,
      bytecode: buildCrossArchWrappedFactoryAsciiBuffer(m.source),
    }));

    // Stage isolated clean Android export project (zero plaintext .ts/.js, exact stamped .so)
    const stageProjDir = path.join(tempWorkDir, "stage-proj");
    fs.mkdirSync(stageProjDir, { recursive: true });

    const stagedJsePath = path.join(stageProjDir, "bundle/godottsx.bundle.jse");
    fs.mkdirSync(path.dirname(stagedJsePath), { recursive: true });
    fs.writeFileSync(stagedJsePath, Buffer.alloc(16, 0));

    const { files: baseEntries, stubPaths } = sceneInputs;
    for (const item of baseEntries) {
      if (item.resource === "res://bundle/godottsx.bundle.jse") continue;
      if (item.resource.endsWith(".gdextension")) continue;
      const rel = item.resource.replace(/^res:\/\//, "");
      const dst = path.join(stageProjDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (rel === "project.godot") {
        fs.writeFileSync(
          dst,
          ensureAndroidProjectGodotSettings(fs.readFileSync(item.source, "utf8"), { appName }),
          "utf8",
        );
      } else if (rel.endsWith(".tscn")) {
        fs.writeFileSync(dst, rewriteTscnTextForShipping(fs.readFileSync(item.source, "utf8"), null), "utf8");
      } else {
        fs.copyFileSync(item.source, dst);
      }
    }

    const {
      PROTECTED_STUB_MAGIC,
      JSE_FLAG_MONOLITHIC_CPP20,
      JSE_FLAG_ED25519_SIGNED,
      JSE_FLAG_PCK_INTEGRITY,
    } = getBundleCryptoMod();
    for (const resStub of stubPaths) {
      const rel = resStub.replace(/^res:\/\//, "");
      const dst = path.join(stageProjDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, PROTECTED_STUB_MAGIC, "utf8");
    }

    const stagedUidCachePath = path.join(stageProjDir, ".godot/uid_cache.bin");
    if (fs.existsSync(stagedUidCachePath)) {
      const androidResSet = new Set([
        "res://bundle/godottsx.bundle.jse",
        ...baseEntries.map((e) => e.resource),
        ...stubPaths,
        "res://addons/godottsx_runtime/godottsx_runtime.gdextension",
      ]);
      fs.writeFileSync(
        stagedUidCachePath,
        sanitizeGodotUidCacheBin(fs.readFileSync(stagedUidCachePath), androidResSet, null),
      );
    }

    // Build / trim and stamp per-project whitebox key into each requested Android ABI .so
    const stampedAbiSummaries = {};
    const gdextLibLines = [];
    if (process.platform === "win32") {
      try {
        const winHostDll = resolveWindowsCompilerDllPath(repoRoot, projectDir, bindingProfile);
        const winDst = path.join(stageProjDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
        fs.mkdirSync(path.dirname(winDst), { recursive: true });
        fs.copyFileSync(winHostDll, winDst);
        gdextLibLines.push('windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"');
      } catch {
        // Non-Windows or missing host DLL
      }
    }

    const androidRequiredFlags =
      (((aotAnalysis.hasMonolithicAot ? JSE_FLAG_MONOLITHIC_CPP20 : 0) |
        JSE_FLAG_ED25519_SIGNED |
        JSE_FLAG_PCK_INTEGRITY) >>> 0);
    for (const arch of archs) {
      const compiled = binaries.get(arch);
      let rawSo;
      let trimSummary;
      if (compiled) {
        rawSo = compiled.binaryBuffer;
        if (useTrimmedBindings) trimSummary = compiled;
      } else if (useTrimmedBindings) {
        trimSummary = buildTrimmedNativeRuntime({
          root: repoRoot, projectDir, platform: "android", arch, bindingProfile,
          shipping: true, quiet: Boolean(flags.silent),
        });
        rawSo = fs.readFileSync(trimSummary.binaryPath);
      } else {
        const srcSoPath = ensureAndroidShippingSoPath(arch, bindingProfile, Boolean(flags.silent));
        rawSo = fs.readFileSync(srcSoPath);
      }

      const stampedSo = stampShippingElfKey(rawSo, keyInfo.key, {
        requiredBundleFlags: androidRequiredFlags,
        ed25519PublicKey32: ed25519Info.publicKey32,
      });
      const soDst = path.join(
        stageProjDir,
        "addons/godottsx_runtime/bin/android/release",
        arch,
        "libgodottsx_runtime.so",
      );
      fs.mkdirSync(path.dirname(soDst), { recursive: true });
      fs.writeFileSync(soDst, stampedSo.stampedSo);

      gdextLibLines.push(
        `android.debug.${arch} = "res://addons/godottsx_runtime/bin/android/release/${arch}/libgodottsx_runtime.so"`,
        `android.release.${arch} = "res://addons/godottsx_runtime/bin/android/release/${arch}/libgodottsx_runtime.so"`,
      );

      stampedAbiSummaries[arch] = {
        soBytes: stampedSo.stampedSo.length,
        soMiB: +(stampedSo.stampedSo.length / 1048576).toFixed(2),
        soSha256: stampedSo.sha256,
        linkProvenancePath: writeStampedLinkProvenance(projectDir, compiled, stampedSo.sha256),
        rxSegmentSha256: stampedSo.rxSegmentSha256,
        trimmedBindings: useTrimmedBindings,
        keptClassCount: trimSummary ? trimSummary.keptClassCount : undefined,
        savedPercent: trimSummary ? trimSummary.savedPercent : undefined,
      };
    }

    const gdextPath = path.join(stageProjDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
    fs.mkdirSync(path.dirname(gdextPath), { recursive: true });
    fs.writeFileSync(
      gdextPath,
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.3"',
        "reloadable = false",
        "",
        "[libraries]",
        ...gdextLibLines,
        "",
      ].join("\n"),
      "utf8",
    );

    fs.mkdirSync(path.join(stageProjDir, ".godot"), { recursive: true });
    fs.writeFileSync(
      path.join(stageProjDir, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );
    if (!fs.existsSync(path.join(stageProjDir, ".godot/global_script_class_cache.cfg"))) {
      fs.writeFileSync(path.join(stageProjDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
    }

    // Compute Android APK PCK resource integrity manifest (strictRawFiles=false & skipGdextensionHash=true for Godot export remaps)
    const stagedIntegrityEntries = collectProtectedPckEntries(stageProjDir, stagedJsePath).files;
    const pckIntegrityManifest = buildPckIntegrityManifestFromEntries(stagedIntegrityEntries, {
      strictRawFiles: false,
      skipGdextensionHash: true,
    });

    const jseBuffer = packProtectedBundleJse({
      parsedManifest,
      scriptMetadataMap: finalMetadataMap,
      bytecodeModules: crossArchEncryptedModules,
      masterKey32: keyInfo.key,
      profile: bindingProfile,
      v8VersionTag: 0,
      astObfuscated: !disableAstObf,
      aotPayload: null,
      pckIntegrityManifest,
      monolithicCpp20: Boolean(aotAnalysis.hasMonolithicAot),
      ed25519PrivateKey: ed25519Info.privateKey,
    });
    fs.writeFileSync(stagedJsePath, jseBuffer);
    keyInfo.key.fill(0);
    for (const m of crossArchEncryptedModules) {
      m.bytecode.fill(0);
    }

    // Prepare isolated Godot APPDATA with Android SDK, JDK 17, keystore, and export_templates junction
    const appDataRoot = path.join(tempWorkDir, "appdata");
    const godotUserDir = path.join(appDataRoot, "Godot");
    fs.mkdirSync(godotUserDir, { recursive: true });
    const srcTemplates = path.join(process.env.APPDATA || "", "Godot", "export_templates");
    if (!fs.existsSync(path.join(srcTemplates, "4.6.2.stable", "android_release.apk"))) {
      throw new Error(`未找到 Godot 4.6.2 Android 导出模板：${path.join(srcTemplates, "4.6.2.stable", "android_release.apk")}`);
    }
    fs.symlinkSync(srcTemplates, path.join(godotUserDir, "export_templates"), "junction");

    const esc = (s) => JSON.stringify(path.resolve(s));
    fs.writeFileSync(
      path.join(godotUserDir, "editor_settings-4.6.tres"),
      [
        '[gd_resource type="EditorSettings" format=3]',
        "",
        "[resource]",
        `export/android/debug_keystore = ${esc(keystorePath)}`,
        `export/android/debug_keystore_user = ${JSON.stringify(keystoreUser)}`,
        `export/android/debug_keystore_pass = ${JSON.stringify(keystorePassword)}`,
        `export/android/java_sdk_path = ${esc(javaHome)}`,
        `export/android/android_sdk_path = ${esc(androidSdk)}`,
        `_export_template_download_directory = ${esc(godotUserDir)}`,
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(stageProjDir, "export_presets.cfg"),
      [
        "[preset.0]",
        'name="Android Commercial Protected"',
        'platform="Android"',
        "runnable=true",
        "dedicated_server=false",
        'custom_features=""',
        'export_filter="all_resources"',
        'include_filter="*.jse, bundle/*.jse"',
        'exclude_filter="addons/godottsx_runtime/bin/**, addons/godottsx_editor/**"',
        'export_path="out.apk"',
        'encryption_include_filters=""',
        'encryption_exclude_filters=""',
        "encrypt_pck=false",
        "encrypt_directory=false",
        "",
        "[preset.0.options]",
        'custom_template/debug=""',
        'custom_template/release=""',
        "gradle_build/use_gradle_build=false",
        "gradle_build/export_format=0",
        "architectures/armeabi-v7a=false",
        `architectures/arm64-v8a=${archs.includes("arm64") ? "true" : "false"}`,
        "architectures/x86=false",
        `architectures/x86_64=${archs.includes("x86_64") ? "true" : "false"}`,
        `keystore/debug=${esc(keystorePath)}`,
        `keystore/debug_user=${JSON.stringify(keystoreUser)}`,
        `keystore/debug_password=${JSON.stringify(keystorePassword)}`,
        `keystore/release=${esc(keystorePath)}`,
        `keystore/release_user=${JSON.stringify(keystoreUser)}`,
        `keystore/release_password=${JSON.stringify(keystorePassword)}`,
        `version/code=${Number(flags["version-code"] || 1)}`,
        `version/name=${JSON.stringify(String(flags["version-name"] || "1.0.0"))}`,
        `package/unique_name=${JSON.stringify(packageName)}`,
        `package/name=${JSON.stringify(appName)}`,
        "package/signed=true",
        "",
      ].join("\n"),
      "utf8",
    );

    if (fs.existsSync(outApkPath)) {
      fs.rmSync(outApkPath, { force: true });
    }
    const exportRes = cp.spawnSync(
      godotBin,
      ["--headless", "--path", stageProjDir, "--export-release", "Android Commercial Protected", outApkPath],
      {
        cwd: stageProjDir,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300000,
        env: {
          ...process.env,
          APPDATA: appDataRoot,
          JAVA_HOME: javaHome,
          ANDROID_HOME: androidSdk,
          ANDROID_SDK_ROOT: androidSdk,
          GODOT_ANDROID_KEYSTORE_RELEASE_PATH: keystorePath,
          GODOT_ANDROID_KEYSTORE_RELEASE_USER: keystoreUser,
          GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: keystorePassword,
        },
      },
    );
    if (exportRes.error) throw exportRes.error;
    if (exportRes.status !== 0 || !fs.existsSync(outApkPath)) {
      throw new Error(
        `Android APK 导出失败（退出码=${exportRes.status}）\n${exportRes.stdout || ""}\n${exportRes.stderr || ""}`,
      );
    }

    const apkBuf = fs.readFileSync(outApkPath);
    const apkSha256 = crypto.createHash("sha256").update(apkBuf).digest("hex");

    const distribution = {
      schema: "godottsx-android-protected-distribution-v1",
      platform: `android-${archs.join("+")}`,
      archs,
      packageName,
      bindingProfile,
      trimmedBindings: useTrimmedBindings,
      apkPath: outApkPath,
      apkFile: path.basename(outApkPath),
      apkBytes: apkBuf.length,
      apkMiB: +(apkBuf.length / 1048576).toFixed(2),
      apkSha256,
      jseBytes: jseBuffer.length,
      jseSha256: crypto.createHash("sha256").update(jseBuffer).digest("hex"),
      abis: stampedAbiSummaries,
      protection: {
        mode: "cross-arch-aead-jse-v3-wb-elfguard-aot",
        cipher: "chacha20-poly1305",
        kdf: "hkdf-sha256",
        whiteboxShardsAndElfRxDigestBound: true,
        pckResourceIntegritySealed: true,
        shippingSoHardened: true,
        antiDebugTracerPidGuard: true,
        cdpPhysicallyStripped: true,
        ed25519OfflineAsymmetricSigned: true,
        ed25519PublicKeyHex: ed25519Info.publicKey32.toString("hex"),
        sdkGlueInternalizedInBundle: true,
        perProjectKeyStamped: true,
        astControlFlowFlattened: !disableAstObf,
        astObfuscation: obfStats,
        aotAuditReportPath: hiddenAuditMdPath,
        aotAuditJsonPath: hiddenAuditJsonPath,
        aotAuditSummary: aotAnalysis.auditReport.summary,
        aotNativeMachineCode: aotAnalysis.hasMonolithicAot
          ? {
              enabled: true,
              arch: archs[0],
              archs,
              deliveryMode: "monolithic-libgodottsx-runtime-elf64-cpp20-16kb",
              runtimeDeliveryTier: aotAnalysis.auditReport.summary.runtimeDeliveryTier,
              exportedFunctionCount: aotAnalysis.exportedFunctionCount,
              promotedGdClassCount: aotAnalysis.promotedGdClassCount,
              promotedGdClassNames: aotAnalysis.promotedGdClassNames,
              fallbackV8ScriptCount: aotAnalysis.fallbackV8Files.length,
              promotionRatePercent: aotAnalysis.auditReport.summary.promotionRatePercent,
            }
          : { enabled: false },
        plaintextJsCountInApk: 0,
        plaintextTsCountInApk: 0,
        stubTsCountInApk: stubPaths.length,
      },
      engineRebuilt: false,
      elapsedMs: Date.now() - startedAt,
    };

    if (flags["write-report"] === true || flags["write-report"] === "true") {
      fs.writeFileSync(
        path.join(outputDir, "distribution.android.json"),
        JSON.stringify(distribution, null, 2) + "\n",
        "utf8",
      );
    }
    return { ok: true, command: "export-android", outputDir, ...distribution };
  } finally {
    fs.rmSync(tempWorkDir, { recursive: true, force: true });
  }
}

async function cmdExportAndroid(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runExportAndroid(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

async function runPrepareIos(projectDir, flags = {}) {
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile, "compact");
  const outDir = flags.out
    ? path.resolve(projectDir, String(flags.out))
    : path.join(projectDir, "build/ios-jsc-aot");
  fs.mkdirSync(outDir, { recursive: true });

  const allTsFiles = scanAllProjectTsFiles(projectDir).map((f) => ({
    ...f,
    sourceText: fs.readFileSync(f.absPath, "utf8"),
  }));
  const aotTsFiles = flags["no-aot"] === true || flags["no-aot"] === "true"
    ? []
    : selectProjectPureAotFiles(repoRoot, projectDir, allTsFiles);

  const staticAot = compileProjectAotStaticCpp({
    repoRoot,
    aotFiles: aotTsFiles,
  });

  const bundleOutDir = path.join(outDir, "bundle");
  fs.mkdirSync(bundleOutDir, { recursive: true });
  await runBundleOnce(projectDir, {
    profile: bindingProfile,
    release: true,
    perModuleRelease: false,
    minify: true,
    sourcemap: false,
    silent: true,
    bundleOutDir,
    entry: flags.entry,
  });

  let staticCppPath = "";
  if (staticAot.hasAotModules) {
    staticCppPath = path.join(outDir, "godottsx_ios_static_aot.cpp");
    fs.writeFileSync(staticCppPath, staticAot.staticCppSource, "utf8");

    if (staticAot.stubSourcesByRelJs) {
      // Re-bundle with AOT integer-slot stubs wired into entry.js so JSC calls __jsb_a / __jsb_ap / __jsb_aa directly
      const hybridStage = path.join(outDir, ".stage-hybrid");
      fs.mkdirSync(hybridStage, { recursive: true });
      try {
        await runBundleOnce(projectDir, {
          profile: bindingProfile,
          release: true,
          perModuleRelease: true,
          minify: true,
          sourcemap: false,
          silent: true,
          bundleOutDir: hybridStage,
          entry: flags.entry,
        });
        for (const [relJs, stubCode] of Object.entries(staticAot.stubSourcesByRelJs)) {
          const p = path.join(hybridStage, relJs);
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, stubCode, "utf8");
        }
        fs.rmSync(bundleOutDir, { recursive: true, force: true });
        copyTree(hybridStage, bundleOutDir);
      } finally {
        fs.rmSync(hybridStage, { recursive: true, force: true });
      }
    }
  }

  const buildSpec = {
    schema: "godottsx-ios-jsc-static-aot-v1",
    backend: "javascriptcore",
    multiThreading: "JSC-Multi-ContextGroup-WorkerPool + Godot-WorkerThreadPool-Static-AOT",
    wxCompliantNoDynamicJit: true,
    hasStaticAot: Boolean(staticAot.hasAotModules),
    staticAotCppPath: staticCppPath || null,
    exportedAotFunctionCount: staticAot.exportedFunctionCount || 0,
    aotSourceFiles: aotTsFiles.map((f) => f.relPath),
    bundleDir: bundleOutDir,
    sconsIosArm64Command: staticCppPath
      ? `scons -C native/godottsx_runtime platform=ios arch=arm64 target=template_release runtime_variant=default project_aot_cpp="${staticCppPath.replace(/\\/g, "/")}"`
      : "scons -C native/godottsx_runtime platform=ios arch=arm64 target=template_release runtime_variant=default",
    sconsMacosArm64Command: staticCppPath
      ? `scons -C native/godottsx_runtime platform=macos arch=arm64 target=template_release runtime_variant=default project_aot_cpp="${staticCppPath.replace(/\\/g, "/")}"`
      : "scons -C native/godottsx_runtime platform=macos arch=arm64 target=template_release runtime_variant=default",
    elapsedMs: Date.now() - startedAt,
  };
  const specPath = path.join(outDir, "ios-aot-build.json");
  fs.writeFileSync(specPath, JSON.stringify(buildSpec, null, 2) + "\n", "utf8");
  return { ok: true, command: "prepare-ios", outDir, specPath, ...buildSpec };
}

async function cmdPrepareIos(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runPrepareIos(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function cmdCodegen(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  ensureProjectTsConfig(projectDir);
  const envRes = generateProjectEnvDts(projectDir);
  const snippetsPath = ensureVscodeCodeSnippets(projectDir);
  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "codegen",
        projectDir,
        envDts: envRes,
        snippetsPath: path.relative(projectDir, snippetsPath).replace(/\\/g, "/"),
      },
      null,
      2,
    ),
  );
}

function cmdNewScript(flags, positionals) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const rawName = String(flags.name || positionals[0] || "").trim().replace(/\.ts$/i, "");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(rawName)) {
    throw new Error("请通过 --name <ClassName> 指定合法的 TypeScript 脚本类名。");
  }
  const baseType = String(flags.base || "Node3D").trim() || "Node3D";
  const relDir = String(flags.dir || "scripts/ts").replace(/\\/g, "/");
  const outPath = path.join(projectDir, relDir, `${rawName}.ts`);
  if (fs.existsSync(outPath) && !flags.force) {
    throw new Error(`脚本文件已存在：${outPath}`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const source = [
    'import { GodotBehaviour, gdclass, gdexport, gdnode } from "godottsx/godot";',
    "",
    `@gdclass({ name: "${rawName}", base: "${baseType}" })`,
    `export class ${rawName} extends GodotBehaviour {`,
    '  @gdexport({ type: "float", min: 0, max: 1000, step: 1 })',
    "  speed = 100;",
    "",
    "  _ready(): void {",
    `    console.log("[${rawName}] _ready");`,
    "  }",
    "",
    "  _process(delta: number): void {",
    "    void delta;",
    "  }",
    "}",
    "",
  ].join("\n");
  fs.writeFileSync(outPath, source, "utf8");
  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "new-script",
        className: rawName,
        baseType,
        scriptPath: path.relative(projectDir, outPath).replace(/\\/g, "/"),
      },
      null,
      2,
    ),
  );
}

async function main() {
  const { command, flags, positionals } = parseCliArgs(process.argv.slice(2));
  if (command === "init") {
    cmdInit(flags);
  } else if (command === "doctor") {
    cmdDoctor(flags);
  } else if (command === "install-runtime") {
    await cmdInstallRuntime(flags);
  } else if (command === "upgrade") {
    cmdUpgrade(flags);
  } else if (command === "bundle") {
    await cmdBundle(flags);
  } else if (command === "codegen") {
    cmdCodegen(flags);
  } else if (command === "new-script") {
    cmdNewScript(flags, positionals || []);
  } else if (command === "trim-scan") {
    cmdTrimScan(flags);
  } else if (command === "trim-generate-custom-py") {
    cmdTrimGenerateCustomPy(flags);
  } else if (command === "trim-native") {
    const projectDir = path.resolve(String(flags.project || process.cwd()));
    const platform = flags.platform === "android" ? "android" : "windows";
    const arch = flags.arch ? String(flags.arch) : (platform === "android" ? "arm64" : "x86_64");
    const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
    const summary = flags["scan-only"]
      ? { ok: true, command: "trim-native", mode: "scan-only", ...scanProjectGodotClassClosure({ root: repoRoot, projectDir }) }
      : {
          ...buildTrimmedNativeRuntime({
            root: repoRoot,
            projectDir,
            platform,
            arch,
            bindingProfile,
            shipping: Boolean(flags.shipping),
            outBinaryPath: flags.out ? path.resolve(projectDir, String(flags.out)) : undefined,
          }),
          command: "trim-native",
        };
    console.log(JSON.stringify(summary, null, 2));
  } else if (command === "protect-bundle") {
    await cmdProtectBundle(flags);
  } else if (command === "export-windows") {
    await cmdExportWindows(flags);
  } else if (command === "export-macos") {
    await cmdExportDesktopPortable("macos", flags);
  } else if (command === "export-linux") {
    await cmdExportDesktopPortable("linux", flags);
  } else if (command === "export-android") {
    await cmdExportAndroid(flags);
  } else if (command === "prepare-ios") {
    await cmdPrepareIos(flags);
  } else if (command === "prepare-ohos" || command === "export-ohos") {
    await cmdPrepareOhos(flags);
  } else if (command === "export-minigame") {
    cmdExportMiniGame(flags, positionals || []);
  } else if (command === "export-web-h5") {
    cmdExportWebH5(flags);
  } else if (command === "quickgame-cert") {
    cmdQuickGameCert(flags);
  } else if (command === "open-devtools") {
    cmdOpenDevTools(flags, positionals || []);
  } else if (command === "audit-minigame") {
    cmdAuditMiniGame(flags, positionals || []);
  } else if (command === "bundles-init") {
    cmdBundlesInit(flags);
  } else if (command === "bundles-build") {
    cmdBundlesBuild(flags);
  } else if (command === "bundles-audit") {
    cmdBundlesAudit(flags);
  } else if (command === "hotupdate-build") {
    await cmdHotUpdateBuild(flags);
  } else if (command === "symbolicate") {
    const symPath = path.resolve(String(flags.sym || ""));
    const crashText = String(flags.error || (positionals && positionals[0]) || "");
    if (!flags.sym || !fs.existsSync(symPath)) {
      throw new Error("请通过 --sym <path/to/hotupdate.jse.sym.json> 指定离线符号表文件。");
    }
    const resolved = symbolicateHotUpdateCrash({ symMapOrPath: symPath, crashText });
    console.log(JSON.stringify(resolved, null, 2));
  } else {
    console.log(
      [
        "Usage: node tools/godottsx-cli/godottsx-cli.cjs <command> [options]",
        "Commands:",
        "  init --project <dir> [--profile compact|speed] [--with-starter] [--no-enable-plugin]",
        "  doctor --project <dir> [--profile compact|speed]",
        "  install-runtime --project <dir> [--platforms host|windows,android,web|all] [--profile compact|speed] [--version latest] [--base-url <url>] [--with-starter] [--binaries-only] [--force]",
        "  upgrade --project <dir> [--dry-run] [--profile compact|speed]",
        "  bundle --project <dir> [--profile compact|speed] [--sourcemap] [--release] [--minify] [--watch] [--entry <rel>]",
        "  codegen --project <dir>",
        "  new-script --project <dir> --name <ClassName> [--base Node3D] [--dir scripts/ts]",
        "  protect-bundle --project <dir> [--profile compact|speed] [--trim-bindings] [--gdclass-aot] [--out-jse <path>] [--out-dll <path>] [--key <secret>]",
        "  export-windows --project <dir> [--out <dir>] [--name <ExeName>] [--profile compact|speed] [--trim-bindings] [--gdclass-aot] [--key <secret>]",
        "  export-android --project <dir> [--out <apkOrDir>] [--name <AppName>] [--package-name <id>] [--archs arm64] [--profile compact|speed] [--trim-bindings] [--gdclass-aot] [--key <secret>]",
        "  prepare-ios --project <dir> [--out <dir>] [--profile compact|speed]",
        "  prepare-ohos --project <dir> [--out <dir>] [--bundle-name <com.xxx.game>] [--archs arm64-v8a,x86_64] [--no-appgallery-strict]",
        "  export-minigame --project <dir> --platform <wechat|...|honor|all> [--app-id <id>] [--package-name <pkg>] [--orientation landscape|portrait] [--version-name 1.0.0] [--version-code 1] [--rpk-sign debug|release] [--rpk-cert <pem>] [--rpk-key <pem>] [--remote-url <https://cdn.example.com/v1>] [--use-saved-profile] [--out <dir>]",
        "  export-web-h5 --project <dir> [--channel standard|itch|poki|discord|telegram] [--compression br-gz|br|gz|none] [--scale-mode responsive|fit-landscape|fit-portrait] [--orientation auto|landscape|portrait] [--max-dpr 2] [--title <Title>] [--zip|--no-zip] [--use-saved-profile] [--out <dir>]",
        "  quickgame-cert --project <dir> [--cn <CommonName>] [--org <Studio>] [--country CN] [--years 25] [--overwrite]",
        "  open-devtools --project <dir> --platform <wechat|...|honor|ohos> [--target-dir <dir>] [--ide <exePath>] [--dry-run]",
        "  audit-minigame --project <dir> [--platform wechat] [--out <exportDir>] [--fail-on-error]",
        "  bundles-init --project <dir> [--out godottsx.bundles.json] [--force]",
        "  bundles-build --project <dir> [--config godottsx.bundles.json] [--out build/asset-bundles] [--platform all|minigame|web-h5|android|ios|windows] [--version 1.0.0] [--compression none|br|gz|br-gz] [--sign] [--key-file <path>]",
        "  bundles-audit --project <dir> [--catalog build/asset-bundles/asset-bundles.catalog.json] [--public-key <hex>] [--fail-on-error]",
        "  hotupdate-build --project <dir> [--version 1.1.0] [--target minigame|windows|all] [--out <dir>] [--out-sym <file>] [--bundle-catalog <path>] [--key <secret>]",
        "  symbolicate --sym <hotupdate.jse.sym.json> --error <JB_TVM_TRAP:...>",
        "  trim-native --project <dir> [--platform windows|android] [--arch x86_64|arm64] [--profile compact|speed] [--shipping] [--out <file>]",
        "  trim-scan --project <dir> [--trim-config <path>] [--fail-on-error]",
        "  trim-generate-custom-py --project <dir> [--trim-config <path>] [--out custom.py]",
      ].join("\n"),
    );
  }
}

function readAndValidateMiniGameHotUpdateVmBrotli() {
  const vmBrotliSrc = path.join(repoRoot, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm.br");
  if (!fs.existsSync(vmBrotliSrc)) {
    throw new Error(
      `当前工具链缺少小游戏热更新运行 VM 压缩包（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）：${vmBrotliSrc}。` +
        "缺失运行 VM 时禁止发布不完整的热更新清单，请重新安装或恢复完整 godottsx-toolchain 归档。",
    );
  }
  const stat = fs.statSync(vmBrotliSrc);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(
      `小游戏热更新运行 VM 压缩包无效或为空（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）：${vmBrotliSrc}。`,
    );
  }
  const vmBrotliBytes = fs.readFileSync(vmBrotliSrc);
  let decompressed;
  try {
    decompressed = zlib.brotliDecompressSync(vmBrotliBytes);
  } catch (error) {
    throw new Error(
      `小游戏热更新运行 VM 压缩包（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）Brotli 解压失败：${error.message}`,
    );
  }
  if (!Buffer.isBuffer(decompressed) || decompressed.length < 8) {
    throw new Error("小游戏热更新运行 VM 解压结果无效或为空（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）。");
  }
  let wasmMod;
  try {
    wasmMod = new WebAssembly.Module(decompressed);
  } catch (error) {
    throw new Error(
      `小游戏热更新运行 VM（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）无法作为 WebAssembly.Module 加载：${error.message}`,
    );
  }
  const exportMap = new Map(WebAssembly.Module.exports(wasmMod).map((e) => [e.name, e.kind]));
  for (const fnName of [
    "jb_hu_init",
    "jb_hu_set_master_key",
    "jb_hu_load_vendor_jse",
    "jb_hu_load_jse",
    "jb_hu_instantiate_gdclass",
    "jb_hu_call_instance_json",
  ]) {
    if (exportMap.get(fnName) !== "function") {
      throw new Error(
        `小游戏热更新运行 VM（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）缺少必需导出函数：${fnName}。`,
      );
    }
  }
  if (exportMap.has("jb_qjs_compile_commonjs_bytecode")) {
    throw new Error(
      "小游戏热更新运行 VM（tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br）不得为编译器副本（检测到 jb_qjs_compile_commonjs_bytecode 导出）。",
    );
  }
  return { vmBrotliSrc, vmBrotliBytes };
}

function normalizePathForBoundaryCompare(targetPath) {
  const resolved = path.resolve(targetPath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function resolveCanonicalPathWithExistingAncestor(targetPath) {
  const abs = path.resolve(targetPath);
  const trailing = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) {
      break;
    }
    trailing.unshift(path.basename(cur));
    cur = parent;
  }
  let resolvedBase = cur;
  if (fs.existsSync(cur)) {
    try {
      resolvedBase =
        typeof fs.realpathSync.native === "function"
          ? fs.realpathSync.native(cur)
          : fs.realpathSync(cur);
    } catch {
      resolvedBase = cur;
    }
  }
  return trailing.length > 0 ? path.join(resolvedBase, ...trailing) : resolvedBase;
}

function isSameOrInsideDir(candidatePath, baseDir) {
  const normBase = normalizePathForBoundaryCompare(baseDir);
  const normCandidate = normalizePathForBoundaryCompare(candidatePath);
  const rel = path.relative(normBase, normCandidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function inspectPathKindSafe(targetPath) {
  try {
    const lstat = fs.lstatSync(targetPath);
    if (lstat.isDirectory()) {
      return { exists: true, isDirectory: true, isFile: false, isSymlink: false };
    }
    if (lstat.isSymbolicLink()) {
      try {
        const stat = fs.statSync(targetPath);
        return {
          exists: true,
          isDirectory: stat.isDirectory(),
          isFile: stat.isFile(),
          isSymlink: true,
        };
      } catch {
        return { exists: true, isDirectory: false, isFile: false, isSymlink: true };
      }
    }
    return { exists: true, isDirectory: false, isFile: lstat.isFile(), isSymlink: false };
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) {
      return { exists: false, isDirectory: false, isFile: false, isSymlink: false };
    }
    throw error;
  }
}

function assertExistingAncestorsAreDirectories(targetPath, label, flagHint) {
  let cur = path.dirname(path.resolve(targetPath));
  while (true) {
    const kind = inspectPathKindSafe(cur);
    if (kind.exists) {
      if (!kind.isDirectory) {
        throw new Error(
          `${label}的父路径不是目录（已是文件或非目录对象）：${cur}（目标：${targetPath}）。请通过 ${flagHint} 指定位于合法目录内的路径。`,
        );
      }
      return;
    }
    const parent = path.dirname(cur);
    if (parent === cur) {
      return;
    }
    cur = parent;
  }
}

function validateMiniGameHotUpdateOutputPaths(outDir, symPath, rawOutFlag, rawOutSymFlag) {
  if (rawOutFlag !== undefined && !String(rawOutFlag).trim()) {
    throw new Error("小游戏热更新发布目录参数 --out 不能为空，请指定合法的输出目录路径。");
  }
  if (rawOutSymFlag !== undefined) {
    const rawSymText = String(rawOutSymFlag);
    if (!rawSymText.trim()) {
      throw new Error("小游戏热更新离线符号路径参数 --out-sym 不能为空，请指定发布目录外的独立文件路径。");
    }
    if (/[\\/]+$/.test(rawSymText.trim())) {
      throw new Error(
        `离线符号路径 --out-sym 必须指向具体文件而非目录：${rawSymText}。请指定发布目录外的独立符号文件路径（例如 .godottsx/symbols/hotupdate.jse.sym.json）。`,
      );
    }
  }

  const outKind = inspectPathKindSafe(outDir);
  if (outKind.exists && !outKind.isDirectory) {
    throw new Error(
      `小游戏热更新发布目录 --out 目标已是文件而非目录：${outDir}。请通过 --out 指定合法的发布目录。`,
    );
  }
  assertExistingAncestorsAreDirectories(outDir, "小游戏热更新发布目录（--out）", "--out");

  const symKind = inspectPathKindSafe(symPath);
  if (symKind.exists && symKind.isDirectory) {
    throw new Error(
      `小游戏热更新离线符号目标（--out-sym）已是目录而非文件：${symPath}。请通过 --out-sym 指定发布目录外的具体符号文件路径（例如 .godottsx/symbols/hotupdate.jse.sym.json）。`,
    );
  }
  assertExistingAncestorsAreDirectories(symPath, "小游戏热更新离线符号路径（--out-sym）", "--out-sym");

  const canonicalOutDir = resolveCanonicalPathWithExistingAncestor(outDir);
  const canonicalSymPath = resolveCanonicalPathWithExistingAncestor(symPath);

  const symInsideOut =
    isSameOrInsideDir(symPath, outDir) ||
    isSameOrInsideDir(canonicalSymPath, canonicalOutDir);
  if (symInsideOut) {
    const usingDefaultSym = rawOutSymFlag === undefined;
    const fixHint = usingDefaultSym
      ? "当前 --out 覆盖了默认符号路径（.godottsx/symbols/...），请更换 --out 目录，或通过 --out-sym 显式指定位于发布目录外的独立符号文件路径。"
      : "请将 --out-sym 指向发布目录（--out）之外的独立路径，切勿落入待上传 CDN 目录或覆盖热更新包文件。";
    throw new Error(
      `拒绝写入：小游戏热更新离线符号路径（${symPath}）与发布输出目录（${outDir}）相同或位于其内部，会导致离线符号泄漏到 CDN 输出或覆盖逻辑包。${fixHint}`,
    );
  }

  const outInsideSym =
    isSameOrInsideDir(outDir, symPath) ||
    isSameOrInsideDir(canonicalOutDir, canonicalSymPath);
  if (outInsideSym) {
    throw new Error(
      `拒绝写入：小游戏热更新发布目录（${outDir}）位于离线符号路径（${symPath}）之下，会导致符号路径成为目录冲突。请通过 --out 与 --out-sym 指定彼此隔离的路径。`,
    );
  }
}

function ensureDirTrackingCreated(dirPath, createdDirs) {
  const abs = path.resolve(dirPath);
  const missing = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    missing.unshift(cur);
    const parent = path.dirname(cur);
    if (parent === cur) {
      break;
    }
    cur = parent;
  }
  for (const dir of missing) {
    fs.mkdirSync(dir);
    createdDirs.push(dir);
  }
}

function sha256BufferHex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function commitMiniGameHotUpdateOutputsAtomic(outDir, symPath, deliveryItems, symBuffer) {
  const runTag = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const createdDirs = [];
  const symDir = path.dirname(symPath);
  const symStagePath = path.join(symDir, `.godottsx-hu-stage-${runTag}-sym.tmp`);
  const outStageDir = path.join(outDir, `.godottsx-hu-stage-${runTag}`);
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-hu-backup-"));

  const commitPlan = [];
  const committedEntries = [];
  let failingEntry = null;

  try {
    // 预检：所有待写入目标若已存在，均必须是常规文件（不得为目录）
    for (const item of [
      { targetPath: symPath, label: "离线符号文件（--out-sym）" },
      ...deliveryItems.map((d) => ({
        targetPath: path.join(outDir, d.fileName),
        label: `热更新交付文件（${d.fileName}）`,
      })),
    ]) {
      const kind = inspectPathKindSafe(item.targetPath);
      if (kind.exists && kind.isDirectory) {
        throw new Error(
          `目标路径已是目录而非文件，无法写入${item.label}：${item.targetPath}。请清理冲突目录或更换 --out / --out-sym 路径。`,
        );
      }
    }

    // 阶段 1：在临时位置完整准备符号与所有交付件（不触碰任何既有正式文件）
    ensureDirTrackingCreated(symDir, createdDirs);
    fs.writeFileSync(symStagePath, symBuffer);
    if (fs.statSync(symStagePath).size !== symBuffer.length) {
      throw new Error(`临时离线符号文件写入字节数不完整：${symStagePath}`);
    }

    ensureDirTrackingCreated(outDir, createdDirs);
    fs.mkdirSync(outStageDir);
    commitPlan.push({
      label: "离线符号文件",
      stagePath: symStagePath,
      targetPath: symPath,
      expectedBytes: symBuffer.length,
      existedBefore: false,
      backupPath: "",
      backupSha256: "",
    });

    for (const item of deliveryItems) {
      const stagePath = path.join(outStageDir, item.fileName);
      fs.writeFileSync(stagePath, item.buffer);
      if (fs.statSync(stagePath).size !== item.buffer.length) {
        throw new Error(`临时交付文件写入字节数不完整：${item.fileName}`);
      }
      commitPlan.push({
        label: item.fileName,
        stagePath,
        targetPath: path.join(outDir, item.fileName),
        expectedBytes: item.buffer.length,
        existedBefore: false,
        backupPath: "",
        backupSha256: "",
      });
    }

    // 阶段 2a：在替换任何目标文件之前，完整备份所有既有旧版本文件以便失败时精确恢复
    for (let idx = 0; idx < commitPlan.length; idx += 1) {
      const entry = commitPlan[idx];
      const kind = inspectPathKindSafe(entry.targetPath);
      if (kind.exists) {
        if (kind.isDirectory) {
          throw new Error(`目标路径已是目录而非文件，无法替换 ${entry.label}：${entry.targetPath}`);
        }
        const origBytes = fs.readFileSync(entry.targetPath);
        const backupPath = path.join(backupDir, `bak-${idx}-${path.basename(entry.targetPath)}`);
        fs.writeFileSync(backupPath, origBytes);
        entry.existedBefore = true;
        entry.backupPath = backupPath;
        entry.backupSha256 = sha256BufferHex(origBytes);
      }
    }

    // 阶段 2b：顺序替换（离线符号 -> JSE/VM 产物 -> 发布清单最后写入）
    for (const entry of commitPlan) {
      failingEntry = entry;
      fs.renameSync(entry.stagePath, entry.targetPath);
      committedEntries.push(entry);
      failingEntry = null;
    }
  } catch (writeError) {
    const rollbackErrors = [];
    const restoreSingleEntry = (entry) => {
      try {
        if (entry.existedBefore) {
          let alreadyMatches = false;
          try {
            if (fs.existsSync(entry.targetPath) && fs.statSync(entry.targetPath).isFile()) {
              alreadyMatches = sha256BufferHex(fs.readFileSync(entry.targetPath)) === entry.backupSha256;
            }
          } catch {
            alreadyMatches = false;
          }
          if (!alreadyMatches) {
            const restoreTmp = path.join(
              path.dirname(entry.targetPath),
              `.godottsx-hu-restore-${runTag}-${path.basename(entry.targetPath)}`,
            );
            try {
              fs.copyFileSync(entry.backupPath, restoreTmp);
              fs.renameSync(restoreTmp, entry.targetPath);
            } catch (restoreErr) {
              fs.rmSync(restoreTmp, { force: true });
              throw restoreErr;
            }
          }
        } else if (fs.existsSync(entry.targetPath)) {
          fs.rmSync(entry.targetPath, { force: true });
        }
      } catch (err) {
        rollbackErrors.push(`${entry.targetPath}: ${err.message}`);
      }
    };

    if (failingEntry) {
      restoreSingleEntry(failingEntry);
    }
    for (let i = committedEntries.length - 1; i >= 0; i -= 1) {
      restoreSingleEntry(committedEntries[i]);
    }

    try {
      fs.rmSync(symStagePath, { force: true });
    } catch {
      // ignore cleanup error
    }
    try {
      fs.rmSync(outStageDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    for (let i = createdDirs.length - 1; i >= 0; i -= 1) {
      try {
        fs.rmdirSync(createdDirs[i]);
      } catch {
        // 仅清理本次新建且为空的目录，绝不删除非空目录或无关用户文件
      }
    }
    try {
      fs.rmSync(backupDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }

    const rollbackSuffix =
      rollbackErrors.length > 0
        ? `（回滚时出现异常：${rollbackErrors.join("; ")}）`
        : "（已恢复既有版本文件并清理本次临时文件）";
    throw new Error(`小游戏热更新交付写入失败${rollbackSuffix}：${writeError.message}`);
  }

  // 成功提交后清理临时暂存目录与备份目录
  try {
    fs.rmSync(symStagePath, { force: true });
  } catch {
    // already moved
  }
  try {
    fs.rmSync(outStageDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
  try {
    fs.rmSync(backupDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
}

async function runHotUpdateBuild(projectDir, flags = {}) {
  validateProjectHooks(scanAllProjectTsFiles(projectDir));
  const startedAt = Date.now();
  const version = String(flags.version || "1.0.1").trim();
  const target = String(flags.target || "minigame").trim().toLowerCase();
  if (!version) {
    throw new Error("热更新版本号不能为空（请通过 --version 指定）。");
  }
  if (!["minigame", "windows", "all"].includes(target)) {
    throw new Error(`不支持的热更新目标：${target}（支持：minigame | windows | all）。`);
  }
  const outDir = flags.out !== undefined
    ? path.resolve(projectDir, String(flags.out))
    : path.join(projectDir, "build", "hotupdate", version);

  let bundleCatalogFields = {};
  if (flags["bundle-catalog"] !== undefined && String(flags["bundle-catalog"]).trim()) {
    const catalogAbsPath = path.resolve(projectDir, String(flags["bundle-catalog"]).trim());
    if (!fs.existsSync(catalogAbsPath) || !fs.statSync(catalogAbsPath).isFile()) {
      throw new Error(`指定的资源分包目录不存在：${catalogAbsPath}`);
    }
    const catalogBytes = fs.readFileSync(catalogAbsPath);
    const catalogParsed = JSON.parse(catalogBytes.toString("utf8"));
    if (!catalogParsed || !Array.isArray(catalogParsed.bundles)) {
      throw new Error(`资源分包目录格式无效：${catalogAbsPath}`);
    }
    const totalBundleBytes = catalogParsed.bundles.reduce((acc, b) => acc + Number((b && b.bytes) || 0), 0);
    bundleCatalogFields = {
      assetBundleCatalogUrl: flags["bundle-catalog-url"]
        ? String(flags["bundle-catalog-url"]).trim()
        : "asset-bundles.catalog.json",
      assetBundleCatalogSha256: crypto.createHash("sha256").update(catalogBytes).digest("hex"),
      assetBundleCount: catalogParsed.bundles.length,
      assetBundleTotalBytes: totalBundleBytes,
    };
  }

  const outputs = {};

  if (target === "minigame" || target === "all") {
    // 先解析最终符号路径并在写入任何文件/目录前完成路径隔离与目标合法性校验（同时保护 minigame 与 all）
    const symPath = flags["out-sym"] !== undefined
      ? path.resolve(projectDir, String(flags["out-sym"]))
      : path.join(projectDir, ".godottsx", "symbols", `hotupdate-${version}.jse.sym.json`);
    validateMiniGameHotUpdateOutputPaths(outDir, symPath, flags.out, flags["out-sym"]);

    // 校验运行 VM、依赖模块与编译结果，确保缺失编译器或 VM 时绝不写入不完整清单或破坏已有输出目录
    const { vmBrotliBytes } = readAndValidateMiniGameHotUpdateVmBrotli();
    const keyInfo = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    const enforceFast = flags["no-fast-gate"] !== true && flags["no-fast-gate"] !== "true";
    const mg = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir,
      masterKey32: keyInfo.key,
      version,
      enforceFastContract: enforceFast,
      splitVendor: true,
    });

    const mgJsePath = path.join(outDir, "godottsx.minigame.jse");
    const vendorJsePath = mg.vendorSplit ? path.join(outDir, "godottsx.vendor.jse") : "";
    const logicJsePath = mg.vendorSplit ? path.join(outDir, "godottsx.logic.jse") : "";
    const mgManifestPath = path.join(outDir, "hotupdate.minigame.manifest.json");

    const mgManifest = {
      version,
      target: "minigame",
      jseUrl: "godottsx.minigame.jse",
      jseSha256: mg.sha256Hex,
      jseBytes: mg.jseBuffer.length,
      ...(mg.vendorSplit
        ? {
            vendorUrl: "godottsx.vendor.jse",
            vendorContentId: mg.vendorSplit.vendorContentId,
            vendorBytes: mg.vendorSplit.vendorBytes,
            logicUrl: "godottsx.logic.jse",
            logicSha256: mg.vendorSplit.logicSha256,
            logicBytes: mg.vendorSplit.logicBytes,
          }
        : {}),
      typedAcceleratedCount: mg.tvmStats.acceleratedDetails.length,
      typedAcceleratedSymbols: mg.tvmStats.acceleratedDetails,
      hotspotDiagnostics: mg.hotspotDiagnostics,
      npmBundledModules: mg.npmBundledModules,
      ...bundleCatalogFields,
    };

    const symBuffer = Buffer.from(JSON.stringify(mg.symbolMap, null, 2) + "\n", "utf8");
    const manifestBuffer = Buffer.from(JSON.stringify(mgManifest, null, 2) + "\n", "utf8");
    const deliveryItems = [
      { fileName: "godottsx.minigame.jse", buffer: mg.jseBuffer },
      ...(mg.vendorSplit
        ? [
            { fileName: "godottsx.vendor.jse", buffer: mg.vendorSplit.vendorJseBuffer },
            { fileName: "godottsx.logic.jse", buffer: mg.vendorSplit.logicJseBuffer },
          ]
        : []),
      { fileName: "godottsx_hotupdate_vm.wasm.br", buffer: vmBrotliBytes },
      // 发布清单严格放在最后替换，避免出现新清单指向旧包或残包
      { fileName: "hotupdate.minigame.manifest.json", buffer: manifestBuffer },
    ];

    commitMiniGameHotUpdateOutputsAtomic(outDir, symPath, deliveryItems, symBuffer);

    outputs.minigame = {
      jsePath: mgJsePath,
      jseBytes: mg.jseBuffer.length,
      jseSha256: mg.sha256Hex,
      vendorJsePath: vendorJsePath || undefined,
      vendorBytes: mg.vendorSplit ? mg.vendorSplit.vendorBytes : undefined,
      vendorContentId: mg.vendorSplit ? mg.vendorSplit.vendorContentId : undefined,
      logicJsePath: logicJsePath || undefined,
      logicBytes: mg.vendorSplit ? mg.vendorSplit.logicBytes : undefined,
      symPath,
      manifestPath: mgManifestPath,
      typedAcceleratedCount: mg.tvmStats.acceleratedDetails.length,
      hotspotDiagnostics: mg.hotspotDiagnostics,
      npmBundledModules: mg.npmBundledModules,
      ...bundleCatalogFields,
    };
  }

  if (target === "windows" || target === "all") {
    const standaloneWinMod = getStandaloneWindowsExportMod();
    if (flags.out !== undefined && !String(flags.out).trim()) {
      throw new Error("Windows 热更新补丁输出目录参数 --out 不能为空，请指定合法的输出目录路径。");
    }
    standaloneWinMod.assertValidOutputDirectoryTarget(outDir, "Windows 热更新补丁输出目录（--out）");
    const winKeyCheck = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    winKeyCheck.key.fill(0);

    // 使用位于 .godottsx 下的独占临时工作区，绝不占用或清空用户的 <out>/windows 目录
    const dotGodotTsxDir = path.join(projectDir, ".godottsx");
    fs.mkdirSync(dotGodotTsxDir, { recursive: true });
    const winPatchTempDir = fs.mkdtempSync(path.join(dotGodotTsxDir, "win-patch-stage-"));
    try {
      const expSummary = await runExportWindows(projectDir, {
        ...flags,
        out: winPatchTempDir,
        name: "HotPatch",
        silent: true,
        "write-report": false,
      });
      const exportedPckPath =
        expSummary && expSummary.pckPath
          ? expSummary.pckPath
          : expSummary && expSummary.outputDir && expSummary.pckFile
            ? path.join(expSummary.outputDir, expSummary.pckFile)
            : "";
      if (!exportedPckPath || !fs.existsSync(exportedPckPath) || !fs.statSync(exportedPckPath).isFile()) {
        throw new Error(`Windows 补丁导出未产生有效的 PCK 文件：${exportedPckPath || "<empty>"}`);
      }
      const pckBuf = fs.readFileSync(exportedPckPath);
      if (pckBuf.length <= 0) {
        throw new Error(`Windows 补丁导出的 PCK 文件为空（0 字节）：${exportedPckPath}`);
      }
      const pckSha256 = crypto.createHash("sha256").update(pckBuf).digest("hex");
      if (expSummary.pckBytes && expSummary.pckBytes !== pckBuf.length) {
        throw new Error(
          `Windows 补丁 PCK 长度不一致（导出声明=${expSummary.pckBytes}，实际=${pckBuf.length}）。`,
        );
      }
      if (expSummary.pckSha256 && expSummary.pckSha256 !== pckSha256) {
        throw new Error(
          `Windows 补丁 PCK 摘要不一致（导出声明=${expSummary.pckSha256}，实际=${pckSha256}）。`,
        );
      }

      const winManifest = {
        version,
        target: "windows",
        pckUrl: "patch.windows.pck",
        pckSha256,
        pckBytes: pckBuf.length,
        ...bundleCatalogFields,
      };
      const manifestBuf = Buffer.from(JSON.stringify(winManifest, null, 2) + "\n", "utf8");
      const patchPckPath = path.join(outDir, "patch.windows.pck");
      const winManifestPath = path.join(outDir, "hotupdate.windows.manifest.json");

      // 先完整准备补丁 PCK，再于最后替换清单；任何替换失败回滚既有旧版，绝不清空用户目录或无关文件
      standaloneWinMod.commitOutputFilesAtomic(
        outDir,
        [
          { fileName: "patch.windows.pck", buffer: pckBuf },
          { fileName: "hotupdate.windows.manifest.json", buffer: manifestBuf },
        ],
        "Windows 热更新补丁",
      );

      outputs.windows = {
        patchPckPath,
        patchPckBytes: pckBuf.length,
        patchPckSha256: pckSha256,
        manifestPath: winManifestPath,
      };
    } finally {
      fs.rmSync(winPatchTempDir, { recursive: true, force: true });
    }
  }

  return {
    ok: true,
    command: "hotupdate-build",
    version,
    target,
    outDir,
    elapsedMs: Date.now() - startedAt,
    outputs,
  };
}

async function cmdHotUpdateBuild(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runHotUpdateBuild(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

async function runPrepareOhos(projectDir, flags = {}) {
  return runPrepareHarmonyOsNext({
    repoRoot,
    projectDir,
    runBundleOnce,
    scanProjectTsBehaviours,
    flags,
  });
}

async function cmdPrepareOhos(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runPrepareOhos(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function runExportMiniGame(projectDir, flags = {}, positionals = []) {
  const {
    ALL_MINIGAME_PLATFORMS,
    DOMESTIC_EXTENDED_PLATFORMS,
    isSupportedMiniGamePlatform,
  } = getMiniGamePlatformRegistryMod();
  const requested = String(flags.platform || positionals[0] || "").trim().toLowerCase();
  if (!requested) {
    throw new Error(`请通过 --platform 指定小游戏平台（${ALL_MINIGAME_PLATFORMS.join(" | ")} | domestic-extended | all）。`);
  }
  const targets =
    requested === "all"
      ? ALL_MINIGAME_PLATFORMS
      : requested === "domestic-extended"
        ? DOMESTIC_EXTENDED_PLATFORMS
        : [requested];
  for (const t of targets) {
    if (!isSupportedMiniGamePlatform(t)) {
      throw new Error(`不支持的小游戏导出平台：${t}（支持：${ALL_MINIGAME_PLATFORMS.join(", ")}）。`);
    }
  }
  const resolvedProjectDir = path.resolve(projectDir);
  const remoteUrlFlag =
    typeof flags["remote-url"] === "string" && flags["remote-url"].trim()
      ? flags["remote-url"].trim()
      : "";
  if (remoteUrlFlag) {
    let parsedUrl;
    try {
      parsedUrl = new URL(remoteUrlFlag);
    } catch (_err) {
      throw new Error(`--remote-url 远程资源 CDN 基址格式无效：${remoteUrlFlag}`);
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error(`--remote-url 协议无效（仅支持 https:// 或 http://）：${remoteUrlFlag}`);
    }
  }
  const useSavedProfile = flags["use-saved-profile"] === true || flags["use-saved-profile"] === "true";
  const savedProfilesDoc = useSavedProfile ? loadProjectExportProfiles(resolvedProjectDir).profiles : null;
  const bindingProfile = resolveProjectBindingProfile(resolvedProjectDir, flags.profile);

  // 若用户通过 Godot 编辑器或命令行直接导出了 build/web/{index.js,index.wasm,index.pck}，
  // 且尚未生成 godottsx.web-export.json，则按当前工程的 godottsx.minigame.json 自动补齐同工程导出元数据（已存在则保留原文件，确保跨工程防混用校验不退化）。
  try {
    const { loadMiniGameProjectConfig } = require("../minigame-project-config/minigame-project-config.cjs");
    const probeEnv = { ...process.env, GODOTTSX_GODOT_PROJECT_PATH: resolvedProjectDir };
    delete probeEnv.GODOTTSX_MINIGAME_CONFIG;
    if (flags.out && targets.length === 1 && String(flags.out).trim()) {
      probeEnv.GODOTTSX_MINIGAME_OUTPUT_DIR = path.resolve(resolvedProjectDir, String(flags.out).trim());
    }
    const probeCfg = loadMiniGameProjectConfig({
      frameworkRoot: repoRoot,
      platform: targets[0] || "wechat",
      env: probeEnv,
    });
    const metaPath = path.join(probeCfg.webBuildDir, "godottsx.web-export.json");
    if (
      !fs.existsSync(metaPath) &&
      fs.existsSync(path.join(probeCfg.webBuildDir, "index.js")) &&
      fs.existsSync(path.join(probeCfg.webBuildDir, "index.wasm")) &&
      fs.existsSync(path.join(probeCfg.webBuildDir, "index.pck"))
    ) {
      fs.writeFileSync(
        metaPath,
        JSON.stringify(
          {
            generatedBy: "godottsx-cli:export-minigame",
            exportedAt: new Date().toISOString(),
            projectId: probeCfg.projectId,
            projectConfigSha256: probeCfg.projectConfigSha256,
            profile: probeCfg.profileName,
            mainScene: probeCfg.mainScene,
            template: {
              kind: "web_minigame",
              godotVersion: "4.6.2",
              rendererProfile: "gl_compatibility_minigame",
            },
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );
    }
  } catch {
    // 交给下游小游戏打包器按原有严格校验报错
  }

  const results = [];
  for (const target of targets) {
    const upper = target.toUpperCase();
    const savedMg =
      savedProfilesDoc && savedProfilesDoc.minigames && savedProfilesDoc.minigames[target]
        ? savedProfilesDoc.minigames[target]
        : null;
    const scriptPath = path.join(repoRoot, "tools", `package-${target}-minigame`, `package-${target}-minigame.cjs`);
    const env = {
      ...process.env,
      GODOTTSX_GODOT_PROJECT_PATH: resolvedProjectDir,
      GODOTTSX_BINDING_PROFILE: bindingProfile,
    };
    delete env.GODOTTSX_MINIGAME_CONFIG;

    const effectiveOut =
      flags.out && targets.length === 1
        ? String(flags.out).trim()
        : savedMg && savedMg.outDir
          ? String(savedMg.outDir).trim()
          : "";
    if (effectiveOut) {
      env.GODOTTSX_MINIGAME_OUTPUT_DIR = path.resolve(resolvedProjectDir, effectiveOut);
    }

    const effectiveAppId =
      typeof flags["app-id"] === "string" && targets.length === 1
        ? flags["app-id"].trim()
        : savedMg && savedMg.appId
          ? String(savedMg.appId).trim()
          : "";
    if (effectiveAppId) {
      env[`${upper}_MINIGAME_APPID`] = effectiveAppId;
    }

    const effectivePkgName =
      typeof flags["package-name"] === "string" && targets.length === 1
        ? flags["package-name"].trim()
        : savedMg && savedMg.packageName
          ? String(savedMg.packageName).trim()
          : "";
    if (effectivePkgName) {
      env[`${upper}_MINIGAME_PACKAGE`] = effectivePkgName;
    }

    const effectiveOrientation =
      typeof flags.orientation === "string"
        ? flags.orientation.trim()
        : savedMg && savedMg.orientation
          ? String(savedMg.orientation).trim()
          : "";
    if (effectiveOrientation) {
      env[`${upper}_MINIGAME_ORIENTATION`] = effectiveOrientation;
      env.GODOTTSX_MINIGAME_ORIENTATION = effectiveOrientation;
    }

    const effectiveVerName =
      typeof flags["version-name"] === "string"
        ? flags["version-name"].trim()
        : savedMg && savedMg.versionName
          ? String(savedMg.versionName).trim()
          : "";
    if (effectiveVerName) {
      env[`${upper}_MINIGAME_VERSION_NAME`] = effectiveVerName;
      env.GODOTTSX_MINIGAME_VERSION_NAME = effectiveVerName;
    }

    const effectiveVerCode =
      flags["version-code"] !== undefined && flags["version-code"] !== true
        ? String(flags["version-code"]).trim()
        : savedMg && savedMg.versionCode
          ? String(savedMg.versionCode).trim()
          : "";
    if (effectiveVerCode) {
      env[`${upper}_MINIGAME_VERSION_CODE`] = effectiveVerCode;
      env.GODOTTSX_MINIGAME_VERSION_CODE = effectiveVerCode;
    }

    const effectiveSignMode =
      typeof flags["rpk-sign"] === "string"
        ? flags["rpk-sign"].trim()
        : savedMg && savedMg.signingMode
          ? String(savedMg.signingMode).trim()
          : "";
    if (effectiveSignMode) {
      env[`${upper}_MINIGAME_SIGNING_MODE`] = effectiveSignMode;
      env.GODOTTSX_MINIGAME_SIGNING_MODE = effectiveSignMode;
    }

    const effectiveCert =
      typeof flags["rpk-cert"] === "string"
        ? flags["rpk-cert"].trim()
        : savedMg && savedMg.releaseCertPath
          ? String(savedMg.releaseCertPath).trim()
          : "";
    if (effectiveCert) {
      env[`${upper}_MINIGAME_RELEASE_CERT`] = effectiveCert;
      env.GODOTTSX_MINIGAME_RELEASE_CERT = effectiveCert;
    }

    const effectiveKey =
      typeof flags["rpk-key"] === "string"
        ? flags["rpk-key"].trim()
        : savedMg && savedMg.releaseKeyPath
          ? String(savedMg.releaseKeyPath).trim()
          : "";
    if (effectiveKey) {
      env[`${upper}_MINIGAME_RELEASE_KEY`] = effectiveKey;
      env.GODOTTSX_MINIGAME_RELEASE_KEY = effectiveKey;
    }

    const effectiveRemoteUrl =
      remoteUrlFlag ||
      (savedMg && savedMg.pckMode === "remote" && savedMg.remoteUrl ? String(savedMg.remoteUrl).trim() : "");
    if (effectiveRemoteUrl) {
      const cleanRemoteUrl = effectiveRemoteUrl.replace(/\/+$/, "");
      env.GODOTTSX_MINIGAME_REMOTE_ASSET_BASE_URL = cleanRemoteUrl;
      env[`${upper}_MINIGAME_REMOTE_ASSET_BASE_URL`] = cleanRemoteUrl;
    }
    const res = cp.spawnSync(process.execPath, [scriptPath], {
      cwd: repoRoot,
      env,
      encoding: "utf8",
      windowsHide: true,
    });
    if (res.stdout && !flags.silent) process.stdout.write(res.stdout);
    if (res.stderr && !flags.silent) process.stderr.write(res.stderr);
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`${target} 小游戏打包失败（退出码=${res.status}）。`);
    }
    results.push({ platform: target, status: "ok" });
  }
  return {
    ok: true,
    command: "export-minigame",
    projectDir: resolvedProjectDir,
    remoteAssetBaseUrl: remoteUrlFlag ? remoteUrlFlag.replace(/\/+$/, "") : null,
    targets: results,
  };
}

function cmdExportMiniGame(flags, positionals) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = runExportMiniGame(projectDir, flags, positionals);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function runExportWebH5(projectDir, flags = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const saved = loadProjectExportProfiles(resolvedProjectDir).profiles.webH5 || {};
  const useSaved = flags["use-saved-profile"] === true || flags["use-saved-profile"] === "true";
  const channel = String(flags.channel || (useSaved ? saved.channel : "") || "standard").trim().toLowerCase();
  const compression =
    typeof flags.compression === "string" && flags.compression.trim()
      ? flags.compression.trim()
      : useSaved && saved.compression
        ? String(saved.compression)
        : undefined;
  const scaleMode = String(flags["scale-mode"] || (useSaved ? saved.scaleMode : "") || "responsive").trim();
  const orientation = String(flags.orientation || (useSaved ? saved.orientation : "") || "auto").trim();
  const maxDpr =
    flags["max-dpr"] !== undefined
      ? Number(flags["max-dpr"])
      : useSaved && saved.maxDpr !== undefined
        ? Number(saved.maxDpr)
        : 2.0;
  const outputDir =
    typeof flags.out === "string" && flags.out.trim()
      ? flags.out.trim()
      : useSaved && saved.outDir
        ? String(saved.outDir)
        : "";
  const title =
    typeof flags.title === "string" && flags.title.trim()
      ? flags.title.trim()
      : useSaved && saved.title
        ? String(saved.title)
        : "";
  const zip =
    flags["no-zip"] === true || flags["no-zip"] === "true"
      ? false
      : flags.zip === true || flags.zip === "true"
        ? true
        : useSaved && saved.buildZip !== undefined
          ? Boolean(saved.buildZip)
          : undefined;
  const brotliQuality = flags["brotli-quality"] !== undefined ? Number(flags["brotli-quality"]) : undefined;
  const bindingProfile = resolveProjectBindingProfile(resolvedProjectDir, flags.profile);

  const result = packageWebH5({
    root: repoRoot,
    projectDir: resolvedProjectDir,
    bindingProfile,
    channel,
    compression,
    scaleMode,
    orientation,
    maxDpr,
    outputDir: outputDir || undefined,
    title: title || undefined,
    zip,
    includeUncompressed: flags["include-uncompressed"] === true || flags["include-uncompressed"] === "true",
    brotliQuality,
  });
  return {
    ...result,
    command: "export-web-h5",
  };
}

function resolveDesktopPortableRuntimePath(projectDir, platform) {
  const libName = platform === "macos" ? "libgodottsx_runtime.dylib" : "libgodottsx_runtime.so";
  const candidates = [
    path.join(projectDir, "addons/godottsx_runtime/bin", platform, "release", libName),
    path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin", platform, "release", libName),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function runExportDesktopPortable(platform, projectDir, flags = {}) {
  if (platform !== "macos" && platform !== "linux") {
    throw new Error(`不支持的便携桌面导出平台：${platform}`);
  }
  const resolvedProjectDir = path.resolve(projectDir);
  const useSaved = flags["use-saved-profile"] === true || flags["use-saved-profile"] === "true";
  const savedProfiles = useSaved ? loadProjectExportProfiles(resolvedProjectDir).profiles : null;
  const saved = (savedProfiles && savedProfiles[platform]) || {};

  const defaultArch = platform === "macos" ? "universal" : "x86_64";
  const arch =
    typeof flags.arch === "string" && flags.arch.trim()
      ? flags.arch.trim().toLowerCase()
      : saved.arch
        ? String(saved.arch)
        : defaultArch;
  const appName =
    typeof flags.name === "string" && flags.name.trim()
      ? flags.name.trim()
      : saved.appName
        ? String(saved.appName)
        : path.basename(resolvedProjectDir);
  const defaultOutRel = `build/${platform}`;
  const outRel =
    typeof flags.out === "string" && flags.out.trim()
      ? flags.out.trim()
      : saved.outDir
        ? String(saved.outDir)
        : defaultOutRel;
  const outputDir = path.resolve(resolvedProjectDir, outRel);
  const dryRun = flags["dry-run"] === true || flags["dry-run"] === "true";

  const runtimeLibPath = resolveDesktopPortableRuntimePath(resolvedProjectDir, platform);
  const backend = platform === "macos" ? "javascriptcore" : "quickjs-ng";
  const libFileName = platform === "macos" ? "libgodottsx_runtime.dylib" : "libgodottsx_runtime.so";
  const exportPresetName = platform === "macos" ? "macOS" : "Linux/X11";

  const plan = {
    ok: true,
    command: `export-${platform}`,
    platform,
    backend,
    arch,
    appName,
    projectDir: resolvedProjectDir,
    outputDir,
    exportPresetName,
    runtimeLibFound: Boolean(runtimeLibPath),
    runtimeLibPath: runtimeLibPath || null,
    downloadHint: `npm run download:runtime-binaries -- --platforms=${platform}`,
    localBuildHint: `npm run build:native-runtime-${platform}-release`,
  };
  if (dryRun) {
    return { ...plan, dryRun: true };
  }

  // 1. 编译最新生产 TS 脚本包
  const bundleResult = await runBundleOnce(resolvedProjectDir, {
    release: true,
    minify: true,
    sourcemap: false,
    silent: true,
  });

  // 2. 落盘纯净桌面发行目录与元数据清单（绝不携带 .d.ts / .key / addons/godottsx_editor）
  fs.mkdirSync(outputDir, { recursive: true });
  let stagedRuntimePath = null;
  if (runtimeLibPath) {
    stagedRuntimePath = path.join(outputDir, libFileName);
    fs.copyFileSync(runtimeLibPath, stagedRuntimePath);
  }
  const bundleSrcDir = path.join(resolvedProjectDir, "bundle");
  const stagedBundleDir = path.join(outputDir, "bundle");
  if (fs.existsSync(bundleSrcDir)) {
    fs.rmSync(stagedBundleDir, { recursive: true, force: true });
    fs.cpSync(bundleSrcDir, stagedBundleDir, {
      recursive: true,
      filter: (src) => !src.endsWith(".map") && !src.endsWith(".d.ts"),
    });
  }

  const manifestPath = path.join(outputDir, `godottsx.${platform}-export.json`);
  const manifest = {
    schema: "godottsx-desktop-portable-export-v1",
    generatedAt: new Date().toISOString(),
    platform,
    backend,
    arch,
    appName,
    exportPresetName,
    runtimeLibName: libFileName,
    runtimeLibStaged: Boolean(stagedRuntimePath),
    bundleEntries: bundleResult && bundleResult.entryCount ? bundleResult.entryCount : 0,
    gdextensionLibraryEntry:
      platform === "macos"
        ? "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib"
        : "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  return {
    ...plan,
    dryRun: false,
    manifestPath,
    stagedRuntimePath,
    stagedBundleDir: fs.existsSync(stagedBundleDir) ? stagedBundleDir : null,
  };
}

async function cmdExportDesktopPortable(platform, flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = await runExportDesktopPortable(platform, projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function cmdExportWebH5(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = runExportWebH5(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function cmdQuickGameCert(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const res = generateQuickGameReleaseSigningFiles({
    projectRoot: projectDir,
    certDir: typeof flags["cert-dir"] === "string" ? flags["cert-dir"] : "",
    commonName: typeof flags.cn === "string" ? flags.cn : "GodotTSX QuickGame Release",
    organization: typeof flags.org === "string" ? flags.org : "GodotTSX Studio",
    country: typeof flags.country === "string" ? flags.country : "CN",
    validityYears: flags.years ? Number(flags.years) : 25,
    overwrite: flags.overwrite === true || flags.overwrite === "true",
  });
  const summary = {
    ok: true,
    command: "quickgame-cert",
    projectDir,
    ...res,
  };
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function cmdOpenDevTools(flags, positionals) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const platform = String(flags.platform || positionals[0] || "wechat").trim().toLowerCase();
  const res = openPlatformDevTools({
    projectDir,
    platform,
    targetExportDir: typeof flags["target-dir"] === "string" ? flags["target-dir"] : "",
    idePathOverride: typeof flags.ide === "string" ? flags.ide : "",
    dryRun: flags["dry-run"] === true || flags["dry-run"] === "true",
  });
  const summary = {
    command: "open-devtools",
    ...res,
  };
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function runBundlesInit(projectDir, flags = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const { createStarterBundleConfig, DEFAULT_BUNDLE_CONFIG_FILENAME } = getAssetBundleConfigMod();
  const targetPath = path.resolve(resolvedProjectDir, String(flags.out || DEFAULT_BUNDLE_CONFIG_FILENAME));
  const force = flags.force === true || flags.force === "true";
  if (fs.existsSync(targetPath) && !force) {
    throw new Error(`资源分包配置已存在：${targetPath}（如需覆盖请传入 --force）。`);
  }
  const starter = createStarterBundleConfig();
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, JSON.stringify(starter, null, 2) + "\n", "utf8");
  return {
    ok: true,
    command: "bundles-init",
    projectDir: resolvedProjectDir,
    configPath: targetPath,
    schema: starter.schema,
    ruleCount: starter.bundles.length,
  };
}

function cmdBundlesInit(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = runBundlesInit(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function runBundlesBuild(projectDir, flags = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const { compileProjectAssetBundles } = getAssetBundleCompilerMod();
  const overrides = {};
  if (typeof flags.platform === "string" && flags.platform.trim()) {
    overrides.targetPlatform = flags.platform.trim();
  }
  if (typeof flags.version === "string" && flags.version.trim()) {
    overrides.version = flags.version.trim();
  }
  if (typeof flags.compression === "string" && flags.compression.trim()) {
    overrides.compression = flags.compression.trim();
  }
  if (flags.sign === true || flags.sign === "true") {
    overrides.signCatalog = true;
  }
  const result = compileProjectAssetBundles({
    projectDir: resolvedProjectDir,
    configPath: typeof flags.config === "string" ? flags.config : "",
    outDir: typeof flags.out === "string" ? flags.out : "",
    overrides,
    ed25519SigningKey: typeof flags["key-file"] === "string" ? flags["key-file"] : "",
  });
  return {
    ...result,
    command: "bundles-build",
    bundleCount: result.catalog.bundles.length,
    signed: Boolean(result.catalog.signature),
  };
}

function cmdBundlesBuild(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const summary = runBundlesBuild(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

function runBundlesAudit(projectDir, flags = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const { auditAssetBundleCatalog } = getAssetBundleCompilerMod();
  const report = auditAssetBundleCatalog({
    projectDir: resolvedProjectDir,
    catalogPath: typeof flags.catalog === "string" ? flags.catalog : "",
    expectedPublicKeyHex: typeof flags["public-key"] === "string" ? flags["public-key"] : "",
  });
  return {
    ...report,
    command: "bundles-audit",
  };
}

function cmdBundlesAudit(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const report = runBundlesAudit(projectDir, flags);
  if (!flags.silent) {
    console.log(JSON.stringify(report, null, 2));
  }
  if ((flags["fail-on-error"] === true || flags["fail-on-error"] === "true") && !report.ok) {
    process.exitCode = 1;
  }
  return report;
}

function cmdAuditMiniGame(flags, positionals) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const platform = String(flags.platform || positionals[0] || "wechat").trim().toLowerCase();
  const report = auditMiniGamePackageAndAssets({
    projectDir,
    platform,
    outputDir: typeof flags.out === "string" ? flags.out : "",
  });
  if (!flags.silent) {
    console.log(JSON.stringify(report, null, 2));
  }
  if ((flags["fail-on-error"] === true || flags["fail-on-error"] === "true") && !report.ok) {
    process.exitCode = 1;
  }
  return report;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  syncRuntimeBinaries,
  parseCliArgs,
  runBundleOnce,
  runProtectBundle,
  runExportWindows,
  runExportDesktopPortable,
  runExportAndroid,
  runPrepareIos,
  runPrepareOhos,
  runExportMiniGame,
  runExportWebH5,
  cmdQuickGameCert,
  cmdOpenDevTools,
  cmdAuditMiniGame,
  runBundlesInit,
  runBundlesBuild,
  runBundlesAudit,
  cmdBundlesInit,
  cmdBundlesBuild,
  cmdBundlesAudit,
  runHotUpdateBuild,
  scanProjectTsBehaviours,
  syncBinariesAndEditor,
  writeVscodeDebugLaunchConfig,
};
