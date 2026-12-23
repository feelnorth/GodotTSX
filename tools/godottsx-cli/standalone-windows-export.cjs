"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  createTsProgramForProject,
  projectAuthoringMetadata,
} = require("../godottsx-script-metadata/project-typescript.cjs");

const STANDALONE_WINDOWS_EXPORT_MODE = "standalone-v8-signed-bytecode";
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const LEGACY_WINDOWS_EXPORT_CONFLICT_NAMES = Object.freeze([
  "godottsx_aot.dll",
  "godottsx_runtime.dll",
]);

function sha256BufferHex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256FileHex(filePath) {
  return sha256BufferHex(fs.readFileSync(filePath));
}

function loadTypeScriptCompiler(rootDir) {
  const candidates = [
    rootDir ? path.join(rootDir, "node_modules", "typescript") : "",
    "typescript",
  ].filter(Boolean);
  for (const cand of candidates) {
    try {
      return require(cand);
    } catch {
      // try next candidate
    }
  }
  throw new Error("当前独立工具链缺少 TypeScript 编译器依赖（node_modules/typescript）。");
}

function isSourceRepoRoot(rootDir) {
  return (
    fs.existsSync(path.join(rootDir, "js-core", "index.ts")) &&
    fs.existsSync(path.join(rootDir, "godot-js-bridge-demo", "project.godot"))
  );
}

function readVerifiedStandaloneToolchainManifest(rootDir) {
  const manifestPath = path.join(rootDir, "prebuilt", "toolchain-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(`独立工具链清单 prebuilt/toolchain-manifest.json 已损坏，无法解析：${error.message}`);
  }
  if (!parsed || parsed.schema !== "godottsx-standalone-toolchain-v1") {
    throw new Error(
      `独立工具链清单 schema 无效（期望 godottsx-standalone-toolchain-v1，实际 ${String(parsed && parsed.schema)}）。`,
    );
  }
  return parsed;
}

function isExplicitNativeAotSource(relPath, sourceText = "") {
  const norm = String(relPath || "").replace(/\\/g, "/");
  if (norm.endsWith(".d.ts")) return false;
  if (norm.endsWith(".aot.ts")) return true;
  const head = String(sourceText || "").slice(0, 512);
  return /^\s*\/\/\s*@godottsx-aot\b/m.test(head);
}

function isDefaultBundleGdClassMetadata(meta) {
  if (!meta || !meta.className) return false;
  const mp = String(meta.bundleManifestPath || "").trim();
  return !mp || mp === "res://bundle/godottsx.bundle.json" || mp === "res://_r/core_data.pak";
}

function countSourceLines(sourceText) {
  const text = String(sourceText || "");
  if (!text.trim()) return 0;
  return text.split(/\r?\n/).length;
}

function assertStandaloneWindowsCapabilities({
  allTsFiles,
  enableGdClassAot = false,
  useTrimmedBindings = false,
}) {
  if (enableGdClassAot) {
    throw new Error(
      "独立发行工具链不包含本机 C++20 编译器与原生链接输入，不支持 --gdclass-aot。" +
        "如需在无编译器环境导出正式 Windows V8 游戏，请移除 --gdclass-aot 参数；" +
        "如需启用 C++20 类级原生 AOT，请在完整 GodotTSX 源码仓库且配置 MSVC/SCons 的环境中构建。",
    );
  }
  if (useTrimmedBindings) {
    throw new Error(
      "独立发行工具链不包含原生引擎绑定重编链，不支持 --trim-bindings。" +
        "如需在无编译器环境导出正式 Windows V8 游戏，请移除 --trim-bindings 参数；" +
        "如需按项目裁剪 C++ 原生绑定，请在完整 GodotTSX 源码仓库且配置 MSVC/SCons 的环境中构建。",
    );
  }
  const explicitAotFiles = (allTsFiles || [])
    .filter((f) => isExplicitNativeAotSource(f.relPath, f.sourceText))
    .map((f) => String(f.relPath || "").replace(/\\/g, "/"))
    .sort();
  if (explicitAotFiles.length > 0) {
    throw new Error(
      `独立发行工具链不包含本机 C++20 原生 AOT 编译器与链接器，无法编译显式原生 AOT 源：${explicitAotFiles.join(", ")}。` +
        "请改在完整 GodotTSX 源码仓库（需本机 MSVC/原生对象输入）中导出，或将上述模块改为普通 .ts 业务模块（移除 .aot.ts 后缀与 // @godottsx-aot 标记）后再使用独立工具链导出。",
    );
  }
}

function renderStandaloneAotAuditMarkdown(report) {
  const summary = report.summary || {};
  const lines = [
    "# GodotTSX Windows 独立导出保护审计报告",
    "",
    `- **执行模式**：\`${report.executionMode}\``,
    `- **最终运行档位**：\`${summary.runtimeDeliveryTier}\``,
    `- **活跃脚本总数**：${summary.activeScriptCount}（C++20 晋升：${summary.promotedCpp20Count}，签名混淆 V8 字节码：${summary.fallbackV8Count}）`,
    `- **晋升占比**：${summary.promotionRatePercent}%`,
    "",
    "## 一、已晋升 C++20 机器码的脚本",
    "",
    "当前使用独立发行工具链（不含本机 C++20 链接器），无 C++20 机器码晋升项（0 项）。",
    "",
    "## 二、签名混淆 V8 字节码交付脚本",
    "",
  ];
  if (!report.fallbackScripts || report.fallbackScripts.length === 0) {
    lines.push("无活跃 V8 字节码脚本。");
  } else {
    for (const item of report.fallbackScripts) {
      const clsPart = item.className ? `（\`@gdclass ${item.className}\`）` : "（业务辅助模块）";
      const reason = item.diagnostics && item.diagnostics[0] ? item.diagnostics[0].reason : "";
      lines.push(`- \`${item.file}\`${clsPart} · ${item.loc} 行：${reason}`);
    }
  }
  if (report.skippedExternalScripts && report.skippedExternalScripts.length > 0) {
    lines.push("", "## 三、跳过的外部或不可达脚本", "");
    for (const sk of report.skippedExternalScripts) {
      lines.push(`- \`${sk.file}\`（${sk.className || "unknown"}）：${sk.reason}`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

function analyzeStandaloneWindowsProjectV8({
  repoRoot,
  projectDir,
  allTsFiles,
  allowedGdClassResSet = null,
  disableAot = false,
}) {
  const ts = loadTypeScriptCompiler(repoRoot);
  const project = { ts, repoRoot, projectDir, allTsFiles };
  const { program, checker } = createTsProgramForProject(project);
  const authoringByPath = projectAuthoringMetadata(project, { program, checker });

  const fallbackV8Files = [];
  const fallbackScripts = [];
  const skippedExternalScripts = [];
  let totalActiveLoc = 0;

  for (const f of allTsFiles) {
    const normRel = String(f.relPath || "").replace(/\\/g, "/");
    const resPath = f.resPath || `res://${normRel}`;
    const meta = authoringByPath.get(resPath);
    const absNormForCheck = path.resolve(f.absPath || path.join(projectDir, normRel)).replace(/\\/g, "/");
    const sfForCheck = program.getSourceFile(absNormForCheck) ||
      ts.createSourceFile(absNormForCheck, String(f.sourceText || ""), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const hasAstGdClassOrBehaviour = sfForCheck.statements.some((stmt) => {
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
    const isExplicitGdClass = Boolean(meta && meta.className && hasAstGdClassOrBehaviour);
    if (isExplicitGdClass) {
      if (!isDefaultBundleGdClassMetadata(meta)) {
        skippedExternalScripts.push({
          file: normRel,
          className: meta.className,
          reason: "external_bundle_manifest",
        });
        continue;
      }
      if (allowedGdClassResSet instanceof Set && !allowedGdClassResSet.has(resPath)) {
        skippedExternalScripts.push({
          file: normRel,
          className: meta.className,
          reason: "unreachable_from_exported_scenes",
        });
        continue;
      }
    }

    const loc = countSourceLines(f.sourceText);
    totalActiveLoc += loc;
    const isGdClass = Boolean(meta && meta.className);
    fallbackV8Files.push({ ...f, relPath: normRel, resPath });
    fallbackScripts.push({
      file: normRel,
      className: isGdClass ? meta.className : null,
      kind: isGdClass ? "gdclass" : "helper-module",
      loc,
      diagnostics: [
        disableAot
          ? {
              file: normRel,
              line: 1,
              column: 1,
              code: "AOT_DISABLED_BY_FLAG",
              reason: "已通过 --no-aot 显式关闭原生 C++20 AOT，以签名混淆 V8 字节码交付",
            }
          : {
              file: normRel,
              line: 1,
              column: 1,
              code: "STANDALONE_TOOLCHAIN_V8_ONLY",
              reason: isGdClass
                ? "独立发行工具链以签名混淆 V8 字节码交付 @gdclass 脚本，不触发本机原生重链"
                : "独立发行工具链将业务辅助模块保留在签名混淆 V8 字节码流水线执行，不触发本机原生重链",
            },
      ],
    });
  }

  const activeScriptCount = fallbackScripts.length;
  const runtimeDeliveryTier = disableAot ? "v8-only-aot-disabled" : "standalone-signed-v8bc";
  const auditReport = {
    schema: "godottsx-aot-eligibility-audit-v1",
    executionMode: STANDALONE_WINDOWS_EXPORT_MODE,
    projectDir,
    generatedAt: new Date().toISOString(),
    summary: {
      activeScriptCount,
      promotedCpp20Count: 0,
      promotedFunctionModuleCount: 0,
      promotedHelperModuleCount: 0,
      promotedGdClassCount: 0,
      fallbackV8Count: activeScriptCount,
      promotionRatePercent: 0,
      totalActiveLoc,
      promotedCpp20Loc: 0,
      locCoveragePercent: 0,
      shuffledEngineMethodSlotCount: 0,
      shuffledEngineClassSlotCount: 0,
      cppShardCount: 0,
      runtimeDeliveryTier,
    },
    promotedScripts: [],
    quickWinCandidates: [],
    fallbackScripts,
    skippedExternalScripts,
  };

  return {
    hasMonolithicAot: false,
    executionMode: STANDALONE_WINDOWS_EXPORT_MODE,
    authoringByPath,
    pureFunctionAotFiles: [],
    helperModuleFiles: [],
    gdClassAotFiles: [],
    fallbackV8Files,
    monolithicCppSource: "",
    monolithicCppShards: [],
    shuffledEngineSlots: null,
    stubSourcesByRelJs: {},
    aotExportRenameMap: {},
    exportedFunctionCount: 0,
    promotedHelperModuleCount: 0,
    promotedGdClassCount: 0,
    promotedGdClassNames: [],
    promotedGdClassResPaths: new Set(),
    auditReport,
    auditMarkdown: renderStandaloneAotAuditMarkdown(auditReport),
  };
}

function readAndVerifyWindowsDllProvenance(dllPath, expectedProfile, expectedShipping, roleLabel) {
  if (!fs.existsSync(dllPath) || !fs.statSync(dllPath).isFile() || fs.statSync(dllPath).size <= 0) {
    throw new Error(`缺少有效的${roleLabel}（档位 ${expectedProfile}）：${dllPath}`);
  }
  const actualSha256 = sha256FileHex(dllPath);
  const provPath = `${dllPath}.provenance.json`;
  const provKind = inspectPathKindSafe(provPath);
  if (!provKind.exists || !provKind.isFile || fs.statSync(provPath).size <= 0) {
    throw new Error(
      `缺少${roleLabel}的来源校验记录（${provPath}）。独立正式导出禁止仅按目录名放行未核验的 DLL；请重新执行 install-runtime --platforms windows --profile ${expectedProfile} --force 安装完整的四变体 Windows 运行库。`,
    );
  }
  let prov;
  try {
    prov = JSON.parse(fs.readFileSync(provPath, "utf8"));
  } catch (error) {
    throw new Error(`${roleLabel}的来源清单已损坏，无法解析：${provPath}（${error.message}）`);
  }
  if (!prov || typeof prov !== "object" || Array.isArray(prov)) {
    throw new Error(`${roleLabel}的来源清单格式无效（必须为 JSON 对象）：${provPath}`);
  }
  if (typeof prov.artifactSha256 !== "string" || !SHA256_HEX_RE.test(prov.artifactSha256.trim())) {
    throw new Error(
      `${roleLabel}的来源清单缺少有效的 artifactSha256 字段：${provPath}。请重新执行 install-runtime --platforms windows --profile ${expectedProfile} --force。`,
    );
  }
  const declaredArtifactSha = prov.artifactSha256.trim().toLowerCase();
  if (declaredArtifactSha !== actualSha256) {
    throw new Error(
      `${roleLabel}字节摘要与来源清单不匹配（文件可能已被篡改或损坏）：${dllPath}（清单=${declaredArtifactSha}，实际=${actualSha256}）。`,
    );
  }
  if (typeof prov.sourceFingerprint !== "string" || !SHA256_HEX_RE.test(prov.sourceFingerprint.trim())) {
    throw new Error(
      `${roleLabel}的来源清单缺少有效的 sourceFingerprint 字段，无法核验同批构建来源：${provPath}。请重新执行 install-runtime --platforms windows --profile ${expectedProfile} --force。`,
    );
  }
  const sourceFingerprint = prov.sourceFingerprint.trim().toLowerCase();
  const build = prov.build;
  if (!build || typeof build !== "object" || Array.isArray(build)) {
    throw new Error(
      `${roleLabel}的来源清单缺少有效的 build 构建描述对象：${provPath}。请重新执行 install-runtime --platforms windows --profile ${expectedProfile} --force。`,
    );
  }
  if (typeof build.platform !== "string" || !build.platform.trim()) {
    throw new Error(`${roleLabel}的来源清单缺少关键字段 build.platform：${provPath}`);
  }
  if (build.platform !== "windows") {
    throw new Error(`${roleLabel}平台不匹配（期望 windows，实际 ${build.platform}）：${dllPath}`);
  }
  if (typeof build.arch !== "string" || !build.arch.trim()) {
    throw new Error(`${roleLabel}的来源清单缺少关键字段 build.arch：${provPath}`);
  }
  if (build.arch !== "x86_64") {
    throw new Error(`${roleLabel}架构不匹配（期望 x86_64，实际 ${build.arch}）：${dllPath}`);
  }
  if (typeof build.runtimeVariant !== "string" || !build.runtimeVariant.trim()) {
    throw new Error(`${roleLabel}的来源清单缺少关键字段 build.runtimeVariant：${provPath}`);
  }
  if (build.runtimeVariant !== "v8") {
    throw new Error(`${roleLabel}运行时变体不匹配（期望 v8，实际 ${build.runtimeVariant}）：${dllPath}`);
  }
  if (typeof build.bindingProfile !== "string" || !build.bindingProfile.trim()) {
    throw new Error(`${roleLabel}的来源清单缺少关键字段 build.bindingProfile：${provPath}`);
  }
  if (build.bindingProfile !== expectedProfile) {
    throw new Error(
      `${roleLabel}档位不匹配（请求 --profile ${expectedProfile}，但实际文件为 ${build.bindingProfile}）：${dllPath}。请先为项目安装对应档位的 Windows 运行库，严禁混用另一档位 DLL。`,
    );
  }
  if (expectedShipping) {
    if (build.shipping !== true) {
      throw new Error(
        `${roleLabel}不是受控 shipping 变体（实际 shipping=${String(build.shipping)}）：${dllPath}。严禁使用普通开发态 DLL 充当 shipping 交付库。`,
      );
    }
  } else {
    if (build.shipping === true) {
      throw new Error(
        `${roleLabel}不能使用 shipping 变体（shipping 变体已物理销毁字节码序列化器）：${dllPath}。`,
      );
    }
    if (build.shipping !== undefined && build.shipping !== false) {
      throw new Error(
        `${roleLabel}的来源清单 build.shipping 字段无效（开发态应省略或为 false，实际 ${String(build.shipping)}）：${provPath}`,
      );
    }
  }
  return {
    dllPath,
    provenancePath: provPath,
    sha256: actualSha256,
    bytes: fs.statSync(dllPath).size,
    sourceFingerprint,
    hasProvenance: true,
    provenance: prov,
  };
}

function resolveStandaloneWindowsDllPair(projectDir, bindingProfile) {
  if (bindingProfile !== "compact" && bindingProfile !== "speed") {
    throw new Error(`不支持的 Windows 导出档位：${bindingProfile}（支持：compact | speed）。`);
  }
  const winBinRoot = path.join(projectDir, "addons", "godottsx_runtime", "bin", "windows");
  const variantSubdir = bindingProfile === "speed" ? "release-v8-speed" : "release-v8";
  const dedicatedDevPath = path.join(winBinRoot, variantSubdir, "godottsx_runtime.dll");
  const activeDevPath = path.join(winBinRoot, "release", "godottsx_runtime.dll");
  const shippingPath = path.join(winBinRoot, "shipping", bindingProfile, "godottsx_runtime.dll");

  // 先严格核验所选档位的 shipping 交付 DLL（无备选路径，禁止缺失来源或错档回退）
  if (!fs.existsSync(shippingPath) || !fs.statSync(shippingPath).isFile() || fs.statSync(shippingPath).size <= 0) {
    throw new Error(
      `未找到所选档位（${bindingProfile}）的 Windows shipping 交付运行库：addons/godottsx_runtime/bin/windows/shipping/${bindingProfile}/godottsx_runtime.dll。请使用包含四变体的正式 Windows 运行库归档重新执行 install-runtime --platforms windows --profile ${bindingProfile}（严禁回退到其他档位或普通开发态 DLL）。`,
    );
  }
  const shippingInfo = readAndVerifyWindowsDllProvenance(
    shippingPath,
    bindingProfile,
    true,
    `Windows ${bindingProfile} shipping 交付 DLL`,
  );

  // 依次核验专用开发库与活动开发库备选：任一候选被采用前均必须完整通过来源、摘要、档位、角色与同批核验
  const devCandidates = [
    { path: dedicatedDevPath, label: `Windows ${bindingProfile} 字节码编译用专用开发态 DLL` },
    { path: activeDevPath, label: `Windows ${bindingProfile} 活动开发态 DLL 备选` },
  ];
  let compilerInfo = null;
  const devFailures = [];
  for (const cand of devCandidates) {
    try {
      const info = readAndVerifyWindowsDllProvenance(cand.path, bindingProfile, false, cand.label);
      if (info.sourceFingerprint !== shippingInfo.sourceFingerprint) {
        throw new Error(
          `${cand.label}与 shipping DLL 来源批次不一致（开发态=${info.sourceFingerprint}，shipping=${shippingInfo.sourceFingerprint}）：${cand.path}。请从同一发行归档重新执行 install-runtime --platforms windows --profile ${bindingProfile} --force。`,
        );
      }
      if (info.sha256 === shippingInfo.sha256) {
        throw new Error(
          `${cand.label}与 shipping DLL 摘要完全相同，无法确认开发态字节码编译角色：${cand.path}。`,
        );
      }
      compilerInfo = info;
      break;
    } catch (error) {
      devFailures.push(`${cand.path}：${error.message}`);
    }
  }

  if (!compilerInfo) {
    throw new Error(
      `无法核实用于编译 Windows ${bindingProfile} V8 字节码的开发态运行库（所有候选均未通过完整来源校验）：\n` +
        devFailures.map((line) => `  - ${line}`).join("\n") +
        `\n请重新执行 install-runtime --platforms windows --profile ${bindingProfile} --force 安装完整的同批四变体 Windows 运行库。`,
    );
  }

  return {
    compilerDllPath: compilerInfo.dllPath,
    compilerDllSha256: compilerInfo.sha256,
    compilerDllBytes: compilerInfo.bytes,
    shippingDllPath: shippingInfo.dllPath,
    shippingDllSha256: shippingInfo.sha256,
    shippingDllBytes: shippingInfo.bytes,
  };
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
        return { exists: true, isDirectory: stat.isDirectory(), isFile: stat.isFile(), isSymlink: true };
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

function assertNoLegacyWindowsExportConflicts(outDir, stealthRuntimeDllName = "gd_native_core.dll") {
  const absOut = path.resolve(outDir);
  const outKind = inspectPathKindSafe(absOut);
  if (!outKind.exists || !outKind.isDirectory) {
    return;
  }
  const conflicts = [];
  for (const legacyName of LEGACY_WINDOWS_EXPORT_CONFLICT_NAMES) {
    if (legacyName === stealthRuntimeDllName) continue;
    const candidatePath = path.join(absOut, legacyName);
    const kind = inspectPathKindSafe(candidatePath);
    if (!kind.exists) continue;
    const kindLabel = kind.isDirectory ? "目录" : kind.isSymlink ? "符号链接" : "文件";
    conflicts.push(`${legacyName}（${kindLabel}）`);
  }
  if (conflicts.length > 0) {
    throw new Error(
      `Windows 保护导出目录（${absOut}）中存在冲突的遗留名称项：${conflicts.join("、")}。` +
        "为避免误删无法确认归属的用户文件或目录，导出已中止且保留原有输出目录未改动。" +
        "请确认并手工移除或移走上述冲突项，或通过 --out 指定全新的导出目录后重试。",
    );
  }
}

function assertValidOutputDirectoryTarget(outDir, label) {
  const absOut = path.resolve(outDir);
  const selfKind = inspectPathKindSafe(absOut);
  if (selfKind.exists && !selfKind.isDirectory) {
    throw new Error(`${label}目标已是文件而非目录：${absOut}。请通过 --out 指定合法目录路径。`);
  }
  let cur = path.dirname(absOut);
  while (true) {
    const kind = inspectPathKindSafe(cur);
    if (kind.exists) {
      if (!kind.isDirectory) {
        throw new Error(`${label}的父路径不是目录：${cur}（目标：${absOut}）。请通过 --out 指定合法目录路径。`);
      }
      return;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return;
    cur = parent;
  }
}

function ensureDirTrackingCreated(dirPath, createdDirs) {
  const abs = path.resolve(dirPath);
  const missing = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    missing.unshift(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const dir of missing) {
    fs.mkdirSync(dir);
    createdDirs.push(dir);
  }
}

// 通用同目录暂存 + 备份 + 顺序替换 + 失败逆序恢复（清单最后提交，绝不清空用户目录或删除无关文件）
function commitOutputFilesAtomic(outDir, items, operationLabel) {
  assertValidOutputDirectoryTarget(outDir, operationLabel);
  const runTag = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const createdDirs = [];
  const stageDir = path.join(outDir, `.godottsx-win-stage-${runTag}`);
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-win-backup-"));
  const commitPlan = [];
  const committedEntries = [];
  let failingEntry = null;

  try {
    for (const item of items) {
      const targetPath = path.join(outDir, item.fileName);
      const kind = inspectPathKindSafe(targetPath);
      if (kind.exists && kind.isDirectory) {
        throw new Error(`目标路径已是目录而非文件，无法写入 ${item.fileName}：${targetPath}`);
      }
    }

    ensureDirTrackingCreated(outDir, createdDirs);
    fs.mkdirSync(stageDir);

    for (const item of items) {
      const stagePath = path.join(stageDir, item.fileName);
      let expectedBytes = 0;
      if (Buffer.isBuffer(item.buffer)) {
        fs.writeFileSync(stagePath, item.buffer);
        expectedBytes = item.buffer.length;
      } else if (item.sourcePath) {
        fs.copyFileSync(item.sourcePath, stagePath);
        expectedBytes = fs.statSync(item.sourcePath).size;
      } else {
        throw new Error(`暂存项缺少 buffer 或 sourcePath：${item.fileName}`);
      }
      if (fs.statSync(stagePath).size !== expectedBytes) {
        throw new Error(`暂存文件字节不完整：${item.fileName}`);
      }
      commitPlan.push({
        fileName: item.fileName,
        stagePath,
        targetPath: path.join(outDir, item.fileName),
        existedBefore: false,
        backupPath: "",
        backupSha256: "",
      });
    }

    for (let idx = 0; idx < commitPlan.length; idx += 1) {
      const entry = commitPlan[idx];
      const kind = inspectPathKindSafe(entry.targetPath);
      if (kind.exists) {
        if (kind.isDirectory) {
          throw new Error(`目标路径已是目录而非文件，无法替换 ${entry.fileName}：${entry.targetPath}`);
        }
        const origBytes = fs.readFileSync(entry.targetPath);
        const backupPath = path.join(backupDir, `bak-${idx}-${entry.fileName}`);
        fs.writeFileSync(backupPath, origBytes);
        entry.existedBefore = true;
        entry.backupPath = backupPath;
        entry.backupSha256 = sha256BufferHex(origBytes);
      }
    }

    for (const entry of commitPlan) {
      failingEntry = entry;
      fs.renameSync(entry.stagePath, entry.targetPath);
      committedEntries.push(entry);
      failingEntry = null;
    }
  } catch (writeError) {
    const rollbackErrors = [];
    const restoreSingle = (entry) => {
      try {
        if (entry.existedBefore) {
          let alreadyMatches = false;
          try {
            if (fs.existsSync(entry.targetPath) && fs.statSync(entry.targetPath).isFile()) {
              alreadyMatches = sha256FileHex(entry.targetPath) === entry.backupSha256;
            }
          } catch {
            alreadyMatches = false;
          }
          if (!alreadyMatches) {
            const restoreTmp = path.join(
              path.dirname(entry.targetPath),
              `.godottsx-win-restore-${runTag}-${entry.fileName}`,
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
      restoreSingle(failingEntry);
    }
    for (let i = committedEntries.length - 1; i >= 0; i -= 1) {
      restoreSingle(committedEntries[i]);
    }

    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    for (let i = createdDirs.length - 1; i >= 0; i -= 1) {
      try {
        fs.rmdirSync(createdDirs[i]);
      } catch {
        // 仅清理本次新建且为空的目录，绝不删除非空目录或无关文件
      }
    }
    try {
      fs.rmSync(backupDir, { recursive: true, force: true });
    } catch {
      // ignore
    }

    const suffix =
      rollbackErrors.length > 0
        ? `（回滚时出现异常：${rollbackErrors.join("; ")}）`
        : "（已恢复既有版本文件并清理本次临时文件）";
    throw new Error(`${operationLabel}写入失败${suffix}：${writeError.message}`);
  }

  try {
    fs.rmSync(stageDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  try {
    fs.rmSync(backupDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

module.exports = {
  LEGACY_WINDOWS_EXPORT_CONFLICT_NAMES,
  STANDALONE_WINDOWS_EXPORT_MODE,
  analyzeStandaloneWindowsProjectV8,
  assertNoLegacyWindowsExportConflicts,
  assertStandaloneWindowsCapabilities,
  assertValidOutputDirectoryTarget,
  commitOutputFilesAtomic,
  isExplicitNativeAotSource,
  isSourceRepoRoot,
  readAndVerifyWindowsDllProvenance,
  readVerifiedStandaloneToolchainManifest,
  resolveStandaloneWindowsDllPair,
};
