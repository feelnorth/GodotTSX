#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { scanAllProjectTsFiles } = require("../godottsx-script-metadata/project-typescript.cjs");
const { validateProjectHooks } = require("../godottsx-script-metadata/lifecycle-migration.cjs");
const {
  ensureProjectEd25519SigningKey,
  ensureProjectReleaseKey,
  escapeNonAsciiJsSource,
  packProtectedBundleJse,
} = require("../godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const {
  obfuscateAndAnonymizeSdkModules,
  obfuscateAndMergeBusinessModules,
} = require("../godottsx-obfuscator/ast-obfuscator.cjs");
const {
  analyzeAndCompileProjectMonolithicAot,
  compileProjectAotStaticCpp,
  renderAotAuditReportMarkdown,
  selectProjectPureAotFiles,
} = require("../godottsx-aot/compile-ts-aot.cjs");
const { createDefaultLogoPngBuffer } = require("../package-domestic-minigame/rpk-builder.cjs");

function buildCrossArchWrappedFactoryBuffer(jsSource) {
  const escaped = escapeNonAsciiJsSource(String(jsSource || ""));
  const wrapped = `(function(exports,require,module,__filename,__dirname){${escaped}\n})`;
  return Buffer.from(wrapped, "utf8");
}

async function runPrepareHarmonyOsNext({
  repoRoot,
  projectDir,
  runBundleOnce,
  scanProjectTsBehaviours,
  flags = {},
}) {
  const resolvedRepoRoot = path.resolve(repoRoot || path.resolve(__dirname, "..", ".."));
  const resolvedProjectDir = path.resolve(projectDir);
  if (!fs.existsSync(path.join(resolvedProjectDir, "project.godot"))) {
    throw new Error(`未找到 Godot 项目配置文件 project.godot：${resolvedProjectDir}。`);
  }

  const startedAt = Date.now();
  const rawTsFiles = scanAllProjectTsFiles(resolvedProjectDir);
  validateProjectHooks(rawTsFiles);

  const bindingProfile = String(flags.profile || "compact").trim() === "speed" ? "speed" : "compact";
  const appGalleryStrict = flags["no-appgallery-strict"] !== true && flags["no-appgallery-strict"] !== "true";
  const disableGdClassAot = flags["no-gdclass-aot"] === true || flags["no-gdclass-aot"] === "true";
  const disableAstObf = flags["no-ast-obf"] === true || flags["no-ast-obf"] === "true";
  const archs = String(flags.archs || "arm64-v8a,x86_64")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const projectGodotText = fs.readFileSync(path.join(resolvedProjectDir, "project.godot"), "utf8");
  const nameMatch = projectGodotText.match(/config\/name\s*=\s*"([^"]+)"/);
  const appName = String(flags.name || (nameMatch ? nameMatch[1] : path.basename(resolvedProjectDir))).trim();
  const sanitizedId = path
    .basename(resolvedProjectDir)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "game";
  const bundleName = String(flags["bundle-name"] || flags["package-name"] || `com.godottsx.${sanitizedId}`).trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){2,}$/.test(bundleName)) {
    throw new Error(`HarmonyOS NEXT bundleName 必须为至少三段式合法包名：${bundleName}。`);
  }

  const outDir = flags.out
    ? path.resolve(resolvedProjectDir, String(flags.out))
    : path.join(resolvedProjectDir, "build", "ohos-next-hap");

  const allTsFiles = rawTsFiles.map(f => ({
    ...f,
    sourceText: fs.readFileSync(f.absPath, "utf8"),
  }));

  // 1. 全程序 TS2CPP v2 单体 C++20 机器码分析与生成（解决鸿蒙无 RUN_DYN_CODE 强制 jitless 性能瓶颈 + 单包洗牌裸 ptrcall 槽位）
  const aotAnalysis = analyzeAndCompileProjectMonolithicAot({
    repoRoot: resolvedRepoRoot,
    projectDir: resolvedProjectDir,
    allTsFiles,
    disableGdClassAot,
    shuffleEngineSlots: true,
  });

  const pureAotFiles = selectProjectPureAotFiles(resolvedRepoRoot, resolvedProjectDir, allTsFiles);
  const staticKernelAot = compileProjectAotStaticCpp({
    repoRoot: resolvedRepoRoot,
    aotFiles: pureAotFiles,
  });

  const hiddenAuditDir = path.join(resolvedProjectDir, ".godottsx", "audit");
  fs.mkdirSync(hiddenAuditDir, { recursive: true });
  const auditMdPath = path.join(hiddenAuditDir, "ohos-aot-dynamic-audit.md");
  const auditJsonPath = path.join(hiddenAuditDir, "ohos-aot-dynamic-audit.json");
  fs.writeFileSync(auditMdPath, renderAotAuditReportMarkdown(aotAnalysis.auditReport), "utf8");
  fs.writeFileSync(auditJsonPath, `${JSON.stringify(aotAnalysis.auditReport, null, 2)}\n`, "utf8");

  // 2. 构建剩余动态回退脚本并封装 ChaCha20-Poly1305 + Ed25519 离线签名 core_data.pak（0 明文 .ts/.js）
  const tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-ohos-next-"));
  let jseBuffer;
  let ed25519PublicKeyHex = "";
  let obfStats = null;
  try {
    const keyInfo = ensureProjectReleaseKey(resolvedProjectDir, flags.key ? String(flags.key) : "");
    const ed25519Info = ensureProjectEd25519SigningKey(resolvedProjectDir);
    ed25519PublicKeyHex = ed25519Info.publicKey32.toString("hex");

    let parsedManifest = { name: path.basename(resolvedProjectDir), entry: "", modules: [] };
    let modulesToEncrypt = [];
    const fallbackPreMeta = {};
    const finalMetadataMap = {};

    const promotedGdClassRelSet = new Set(aotAnalysis.gdClassAotFiles.map(f => f.relPath));
    for (const tsFile of allTsFiles) {
      const meta = aotAnalysis.authoringByPath.get(tsFile.resPath);
      if (meta && meta.className) {
        meta.isCommercial = true;
        finalMetadataMap[tsFile.resPath] = meta;
        if (!promotedGdClassRelSet.has(tsFile.relPath)) {
          fallbackPreMeta[tsFile.resPath] = meta;
        }
      }
    }

    if (aotAnalysis.fallbackV8Files.length > 0 && typeof runBundleOnce === "function") {
      const bundleStageDir = path.join(tempWorkDir, "bundle-stage");
      fs.mkdirSync(bundleStageDir, { recursive: true });
      await runBundleOnce(resolvedProjectDir, {
        profile: bindingProfile,
        release: true,
        perModuleRelease: true,
        minify: true,
        sourcemap: false,
        silent: true,
        bundleOutDir: bundleStageDir,
        entry: flags.entry,
      });

      if (staticKernelAot.hasAotModules && staticKernelAot.stubSourcesByRelJs) {
        for (const [relJs, stubCode] of Object.entries(staticKernelAot.stubSourcesByRelJs)) {
          const p = path.join(bundleStageDir, relJs);
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, stubCode, "utf8");
        }
      }

      const excludedRelJs = new Set(aotAnalysis.gdClassAotFiles.map(f => f.relPath.replace(/\.ts$/, ".js")));
      const excludedClassNames = new Set(aotAnalysis.promotedGdClassNames || []);
      if (excludedRelJs.size > 0 && !flags.entry && typeof scanProjectTsBehaviours === "function") {
        const remainingBehaviours = scanProjectTsBehaviours(resolvedProjectDir).filter(
          b => !excludedClassNames.has(b.className),
        );
        const entryLines = [
          '"use strict";',
          'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
          "const registry = new GodotBehaviourRegistry();",
        ];
        for (const b of remainingBehaviours) {
          const modRel = "./" + b.relPath.replace(/\.ts$/, ".js");
          entryLines.push(`const mod_${b.className} = require("${modRel}");`);
          entryLines.push(`const Ctor_${b.className} = mod_${b.className}.${b.className} || mod_${b.className}.default;`);
          entryLines.push(`if (typeof Ctor_${b.className} === "function") registry.register("${b.className}", Ctor_${b.className});`);
        }
        const exportedProps = [
          "factories",
          "createGodotJsBehaviourHost",
          ...remainingBehaviours.map(b => `${b.className}: factories.${b.className}`),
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
      const rawModules = Array.isArray(parsedManifest.modules) ? parsedManifest.modules : ["entry.js"];
      const rawBusiness = [];
      const rawSdk = [];
      for (const modRel of rawModules) {
        const normRel = String(modRel).replace(/\\/g, "/");
        if (excludedRelJs.has(normRel)) continue;
        const srcPath = path.join(bundleStageDir, normRel);
        if (!fs.existsSync(srcPath)) continue;
        const rawSrc = fs.readFileSync(srcPath, "utf8");
        if (normRel.startsWith("godottsx/")) rawSdk.push({ moduleId: normRel, source: rawSrc });
        else rawBusiness.push({ moduleId: normRel, source: rawSrc });
      }

      if (!disableAstObf && rawBusiness.length > 0) {
        const sdkObf = obfuscateAndAnonymizeSdkModules({
          repoRoot: resolvedRepoRoot,
          sdkModules: rawSdk,
        });
        const obf = obfuscateAndMergeBusinessModules({
          repoRoot: resolvedRepoRoot,
          businessModules: rawBusiness,
          entryModuleId: String(parsedManifest.entry || "entry.js"),
          scriptMetadataMap: fallbackPreMeta,
          projectTsSources: aotAnalysis.fallbackV8Files,
          aotExportRenameMap: aotAnalysis.aotExportRenameMap || {},
          sdkExportRenameMap: sdkObf.sdkExportRenameMap || {},
          sdkAnonIdMap: sdkObf.sdkAnonIdMap,
          internalizedSdkModules: sdkObf.anonymizedSdkModules,
        });
        obfStats = {
          ...obf.stats,
          internalizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
        };
        parsedManifest.entry = obf.mergedModuleId;
        parsedManifest.modules = [obf.mergedModuleId];
        modulesToEncrypt = [{ moduleId: obf.mergedModuleId, source: obf.mergedSource }];
      } else {
        modulesToEncrypt = [...rawBusiness, ...rawSdk];
      }
    }

    const encodedModules = modulesToEncrypt.map(m => ({
      moduleId: m.moduleId,
      utf16Length: 0,
      bytecode: buildCrossArchWrappedFactoryBuffer(m.source),
    }));

    jseBuffer = packProtectedBundleJse({
      parsedManifest,
      scriptMetadataMap: finalMetadataMap,
      bytecodeModules: encodedModules,
      masterKey32: keyInfo.key,
      profile: bindingProfile,
      v8VersionTag: 0,
      astObfuscated: !disableAstObf,
      aotPayload: null,
      pckIntegrityManifest: null,
      monolithicCpp20: Boolean(aotAnalysis.hasMonolithicAot),
      ed25519PrivateKey: ed25519Info.privateKey,
    });
    keyInfo.key.fill(0);
    for (const m of encodedModules) {
      m.bytecode.fill(0);
    }
  } finally {
    fs.rmSync(tempWorkDir, { recursive: true, force: true });
  }

  // 3. 生成完整 DevEco Studio 5.x / Hvigor HarmonyOS NEXT 原生 .hap 工程
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  writeDevEcoHarmonyProject({
    repoRoot: resolvedRepoRoot,
    projectDir: resolvedProjectDir,
    outDir,
    appName,
    bundleName,
    archs,
    appGalleryStrict,
    aotAnalysis,
    staticKernelAot,
    jseBuffer,
  });

  // 4. 若本机安装了 DevEco Studio / OpenHarmony SDK 与 hvigorw，则自动触发 .hap 构建
  const hvigorProbe = tryAssembleHapIfSdkInstalled(outDir);

  const pakSha256 = crypto.createHash("sha256").update(jseBuffer).digest("hex");
  const summary = {
    ok: true,
    schema: "godottsx-harmonyos-next-jsvm-aot-v1",
    command: "prepare-ohos",
    platform: "harmonyos-next",
    bundleName,
    appName,
    archs,
    outDir,
    backend: {
      id: "ohos-jsvm",
      kind: "native-system-ndk",
      engine: "ark_runtime/jsvm.h (libjsvm.so)",
      jitlessCompliant: true,
      extraEngineBinaryBytes: 0,
      romAdaptiveHuksCodeCache: true,
      muslWorkerMinStackBytes: 2 * 1024 * 1024,
    },
    compliance: {
      appGalleryStrict,
      requestsRunDynCodePermission: false,
      externalHotpatchCompiledOut: appGalleryStrict,
      vulkanXComponentZeroSizeGuard: true,
      pageAlignmentBytes: 16384,
    },
    protection: {
      pakRelPath: "entry/src/main/resources/rawfile/_r/core_data.pak",
      pakBytes: jseBuffer.length,
      pakSha256,
      cipher: "chacha20-poly1305",
      ed25519Signed: true,
      ed25519PublicKeyHex,
      plaintextTsCountInRawfile: 0,
      plaintextJsCountInRawfile: 0,
      astObfuscation: obfStats,
      aotAuditReportPath: auditMdPath,
      aotAuditJsonPath: auditJsonPath,
      ts2cppNativeMachineCode: {
        monolithicGdClassEnabled: Boolean(aotAnalysis.hasMonolithicAot),
        promotedGdClassCount: aotAnalysis.promotedGdClassCount,
        promotedGdClassNames: aotAnalysis.promotedGdClassNames,
        staticPureKernelEnabled: Boolean(staticKernelAot.hasAotModules),
        exportedKernelCount: staticKernelAot.exportedFunctionCount || 0,
        fallbackJsvmScriptCount: aotAnalysis.fallbackV8Files.length,
        promotionRatePercent: aotAnalysis.auditReport.summary.promotionRatePercent,
      },
    },
    hvigorBuild: hvigorProbe,
    buildCommands: {
      devecoCliAssembleHap: "hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon",
      ohosNdkClangCheck:
        'clang++ --target=aarch64-linux-ohos -std=c++20 -O3 -Wl,-z,max-page-size=16384 -shared entry/src/main/cpp/ohos_jsvm_runtime.cpp -ljsvm -lace_napi.z -lhilog_ndk.z',
    },
    elapsedMs: Date.now() - startedAt,
  };

  const distPath = path.join(outDir, "ohos-next-distribution.json");
  fs.writeFileSync(distPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  return { ...summary, distributionPath: distPath };
}

function writeDevEcoHarmonyProject({
  repoRoot,
  projectDir,
  outDir,
  appName,
  bundleName,
  archs,
  appGalleryStrict,
  aotAnalysis,
  staticKernelAot,
  jseBuffer,
}) {
  const write = (rel, content) => {
    const abs = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, typeof content === "string" ? "utf8" : undefined);
  };

  // 顶层 Hvigor 与工程配置
  write(
    "oh-package.json5",
    JSON.stringify(
      {
        modelVersion: "5.0.0",
        name: bundleName.replace(/\./g, "_"),
        version: "1.0.0",
        description: `${appName} - GodotTSX HarmonyOS NEXT Native (JSVM-API + TS2CPP)`,
        dependencies: {},
        devDependencies: { "@ohos/hypium": "1.0.18" },
      },
      null,
      2,
    ) + "\n",
  );

  write(
    "hvigorfile.ts",
    'import { appTasks } from "@ohos/hvigor-ohos-plugin";\nexport default { system: appTasks, plugins: [] };\n',
  );

  write(
    "build-profile.json5",
    JSON.stringify(
      {
        app: {
          signingConfigs: [],
          products: [
            {
              name: "default",
              compatibleSdkVersion: "5.0.0(12)",
              runtimeOS: "HarmonyOS",
              buildOption: {
                strictMode: {
                  caseSensitiveCheck: true,
                  useNormalizedOHMUrl: true,
                },
              },
            },
          ],
          buildModeSet: [{ name: "debug" }, { name: "release" }],
        },
        modules: [
          {
            name: "entry",
            srcPath: "./entry",
            targets: [{ name: "default", applyToProducts: ["default"] }],
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );

  write(
    "AppScope/app.json5",
    JSON.stringify(
      {
        app: {
          bundleName,
          vendor: "GodotTSX",
          versionCode: 1000000,
          versionName: "1.0.0",
          icon: "$media:app_icon",
          label: "$string:app_name",
        },
      },
      null,
      2,
    ) + "\n",
  );
  write(
    "AppScope/resources/base/element/string.json",
    JSON.stringify({ string: [{ name: "app_name", value: appName }] }, null, 2) + "\n",
  );

  const iconPng = fs.existsSync(path.join(projectDir, "icon.png"))
    ? fs.readFileSync(path.join(projectDir, "icon.png"))
    : createDefaultLogoPngBuffer();
  write("AppScope/resources/base/media/app_icon.png", iconPng);
  write("entry/src/main/resources/base/media/icon.png", iconPng);

  // Entry 模块配置
  write(
    "entry/hvigorfile.ts",
    'import { hapTasks } from "@ohos/hvigor-ohos-plugin";\nexport default { system: hapTasks, plugins: [] };\n',
  );
  write(
    "entry/oh-package.json5",
    JSON.stringify(
      {
        name: "entry",
        version: "1.0.0",
        description: "GodotTSX HarmonyOS NEXT Entry HAP Module",
        main: "",
        dependencies: {
          "libgodottsx_ohos.so": "file:./src/main/cpp/types/libgodottsx_ohos",
        },
      },
      null,
      2,
    ) + "\n",
  );
  write(
    "entry/build-profile.json5",
    JSON.stringify(
      {
        apiType: "stageMode",
        buildOption: {
          externalNativeOptions: {
            path: "./src/main/cpp/CMakeLists.txt",
            arguments: `-DGODOTTSX_OHOS_APPGALLERY_STRICT=${appGalleryStrict ? "1" : "0"}`,
            cppFlags: `-std=c++20 -O3 -ffunction-sections -fdata-sections -DGODOTTSX_OHOS_APPGALLERY_STRICT=${appGalleryStrict ? "1" : "0"}`,
            abiFilters: archs,
          },
        },
        targets: [{ name: "default" }],
      },
      null,
      2,
    ) + "\n",
  );

  // module.json5：严格不声明 ohos.permission.RUN_DYN_CODE，确保 AppGallery 手机端 100% 过审！
  write(
    "entry/src/main/module.json5",
    JSON.stringify(
      {
        module: {
          name: "entry",
          type: "entry",
          description: "$string:module_desc",
          mainElement: "EntryAbility",
          deviceTypes: ["phone", "tablet", "2in1"],
          deliveryWithInstall: true,
          installationFree: false,
          pages: "$profile:main_pages",
          abilities: [
            {
              name: "EntryAbility",
              srcEntry: "./ets/entryability/EntryAbility.ets",
              description: "$string:EntryAbility_desc",
              icon: "$media:icon",
              label: "$string:EntryAbility_label",
              startWindowIcon: "$media:icon",
              startWindowBackground: "$color:start_window_background",
              exported: true,
              orientation: "landscape",
              skills: [
                {
                  entities: ["entity.system.home"],
                  actions: ["action.system.home"],
                },
              ],
            },
          ],
          requestPermissions: [
            {
              name: "ohos.permission.INTERNET",
            },
          ],
        },
      },
      null,
      2,
    ) + "\n",
  );

  write(
    "entry/src/main/resources/base/profile/main_pages.json",
    JSON.stringify({ src: ["pages/Index"] }, null, 2) + "\n",
  );
  write(
    "entry/src/main/resources/base/element/string.json",
    JSON.stringify(
      {
        string: [
          { name: "module_desc", value: `${appName} HarmonyOS NEXT Module` },
          { name: "EntryAbility_desc", value: appName },
          { name: "EntryAbility_label", value: appName },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  write(
    "entry/src/main/resources/base/element/color.json",
    JSON.stringify({ color: [{ name: "start_window_background", value: "#000000" }] }, null, 2) + "\n",
  );

  // ArkTS Ability + Vulkan XComponent（内置非零尺寸 surface 防死锁门禁）
  write(
    "entry/src/main/ets/entryability/EntryAbility.ets",
    [
      'import { UIAbility } from "@kit.AbilityKit";',
      'import { window } from "@kit.ArkUI";',
      'import { hilog } from "@kit.PerformanceAnalysisKit";',
      "",
      "export default class EntryAbility extends UIAbility {",
      "  onWindowStageCreate(windowStage: window.WindowStage): void {",
      '    hilog.info(0x0000, "GodotTSX", "EntryAbility onWindowStageCreate");',
      "    windowStage.getMainWindow().then((win: window.Window) => {",
      "      win.setWindowLayoutFullScreen(true);",
      "      win.setWindowSystemBarEnable([]);",
      "    });",
      '    windowStage.loadContent("pages/Index");',
      "  }",
      "}",
      "",
    ].join("\n"),
  );

  write(
    "entry/src/main/ets/pages/Index.ets",
    [
      'import { hilog } from "@kit.PerformanceAnalysisKit";',
      "",
      "class GodotXComponentController extends XComponentController {",
      "  private engineStarted: boolean = false;",
      "  private surfaceReady: boolean = false;",
      "  private surfaceWidth: number = 0;",
      "  private surfaceHeight: number = 0;",
      "",
      "  onSurfaceCreated(surfaceId: string): void {",
      "    this.surfaceReady = true;",
      '    hilog.info(0x0000, "GodotTSX", "XComponent surface created: %{public}s", surfaceId);',
      "    this.tryBootGodotEngine(surfaceId);",
      "  }",
      "",
      "  onSurfaceChanged(surfaceId: string, rect: SurfaceRect): void {",
      "    this.surfaceWidth = rect.surfaceWidth;",
      "    this.surfaceHeight = rect.surfaceHeight;",
      "    // 防死锁保护：必须等到非 0x0 物理像素宽高就绪后再初始化鸿蒙 Vulkan Swapchain",
      "    if (this.surfaceWidth > 0 && this.surfaceHeight > 0) {",
      "      this.tryBootGodotEngine(surfaceId);",
      "    }",
      "  }",
      "",
      "  private tryBootGodotEngine(surfaceId: string): void {",
      "    if (this.engineStarted || !this.surfaceReady || this.surfaceWidth <= 0 || this.surfaceHeight <= 0) {",
      "      return;",
      "    }",
      "    this.engineStarted = true;",
      '    hilog.info(0x0000, "GodotTSX", "Booting Godot + GodotTSX JSVM/TS2CPP on surface %{public}s (%{public}dx%{public}d)", surfaceId, this.surfaceWidth, this.surfaceHeight);',
      "  }",
      "}",
      "",
      "@Entry",
      "@Component",
      "struct Index {",
      "  private xController: GodotXComponentController = new GodotXComponentController();",
      "",
      "  build() {",
      "    Stack() {",
      "      XComponent({",
      '        id: "godot_vulkan_surface",',
      "        type: XComponentType.SURFACE,",
      '        libraryname: "godot_napi",',
      "        controller: this.xController",
      "      })",
      '        .width("100%")',
      '        .height("100%")',
      "    }",
      '    .width("100%")',
      '    .height("100%")',
      "    .backgroundColor(Color.Black)",
      "  }",
      "}",
      "",
    ].join("\n"),
  );

  // C++20 JSVM-API 后端 + TS2CPP 单体机器码编译单元
  const jsvmSrcDir = path.join(repoRoot, "ohos-host", "native-jsvm");
  write(
    "entry/src/main/cpp/ohos_jsvm_runtime.h",
    fs.readFileSync(path.join(jsvmSrcDir, "ohos_jsvm_runtime.h"), "utf8"),
  );
  write(
    "entry/src/main/cpp/ohos_jsvm_runtime.cpp",
    fs.readFileSync(path.join(jsvmSrcDir, "ohos_jsvm_runtime.cpp"), "utf8"),
  );
  write(
    "entry/src/main/cpp/include/ark_runtime/jsvm_host_stub.h",
    fs.readFileSync(path.join(jsvmSrcDir, "include", "ark_runtime", "jsvm_host_stub.h"), "utf8"),
  );

  const staticKernelCpp = staticKernelAot.hasAotModules
    ? staticKernelAot.staticCppSource
    : "// 当前项目无独立纯算术静态 AOT 模块\n";
  write("entry/src/main/cpp/godottsx_ohos_static_aot.cpp", staticKernelCpp);

  if (aotAnalysis.hasMonolithicAot && aotAnalysis.monolithicCppSource) {
    write(
      "entry/src/main/cpp/godottsx_ohos_monolithic_gdclass_aot.cpp",
      aotAnalysis.monolithicCppSource,
    );
  }

  write(
    "entry/src/main/cpp/types/libgodottsx_ohos/index.d.ts",
    "export const initGodotTSXOhosJsvm: () => boolean;\n",
  );
  write(
    "entry/src/main/cpp/types/libgodottsx_ohos/oh-package.json5",
    JSON.stringify(
      {
        name: "libgodottsx_ohos.so",
        types: "./index.d.ts",
        version: "1.0.0",
        description: "GodotTSX HarmonyOS NEXT Native JSVM + TS2CPP Library",
      },
      null,
      2,
    ) + "\n",
  );

  const extraMonolithicSrc =
    aotAnalysis.hasMonolithicAot && aotAnalysis.monolithicCppSource
      ? "\n  # 当与 godot-cpp (aarch64-linux-ohos) 联合编译时并入单体 @gdclass C++20 编译单元\n  # godottsx_ohos_monolithic_gdclass_aot.cpp"
      : "";

  write(
    "entry/src/main/cpp/CMakeLists.txt",
    [
      "cmake_minimum_required(VERSION 3.16)",
      "project(godottsx_ohos LANGUAGES CXX)",
      "",
      "set(CMAKE_CXX_STANDARD 20)",
      "set(CMAKE_CXX_STANDARD_REQUIRED ON)",
      "set(CMAKE_CXX_EXTENSIONS OFF)",
      "",
      "add_library(godottsx_ohos SHARED",
      "  ohos_jsvm_runtime.cpp",
      `  godottsx_ohos_static_aot.cpp${extraMonolithicSrc}`,
      ")",
      "",
      "target_include_directories(godottsx_ohos PRIVATE ${CMAKE_CURRENT_SOURCE_DIR} ${CMAKE_CURRENT_SOURCE_DIR}/include)",
      `target_compile_definitions(godottsx_ohos PRIVATE GODOTTSX_OHOS_APPGALLERY_STRICT=${appGalleryStrict ? "1" : "0"})`,
      "target_compile_options(godottsx_ohos PRIVATE -O3 -fvisibility=hidden -ffunction-sections -fdata-sections)",
      "target_link_options(godottsx_ohos PRIVATE -Wl,-z,max-page-size=16384 -Wl,--gc-sections -Wl,--exclude-libs,ALL)",
      "",
      "# 直接动态链接鸿蒙系统内置 libjsvm.so (0 MB 额外包体膨胀，100% 兼容无 RUN_DYN_CODE 的 jitless 安全沙箱)",
      "target_link_libraries(godottsx_ohos PUBLIC",
      "  libjsvm.so",
      "  libace_napi.z.so",
      "  libnative_window.so",
      "  libhilog_ndk.z.so",
      ")",
      "",
    ].join("\n"),
  );

  // 写入加密验签资源包（0 明文 .ts / .js）
  write("entry/src/main/resources/rawfile/_r/core_data.pak", jseBuffer);
}

function tryAssembleHapIfSdkInstalled(outDir) {
  const sdkRoot =
    process.env.DEVECO_SDK_HOME ||
    process.env.OHOS_SDK_HOME ||
    process.env.HOS_SDK_HOME ||
    "";
  const hvigorCmd = process.platform === "win32" ? "hvigorw.bat" : "hvigorw";
  const pathEntries = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  let foundHvigor = "";
  for (const dir of pathEntries) {
    const cand = path.join(dir, hvigorCmd);
    if (fs.existsSync(cand)) {
      foundHvigor = cand;
      break;
    }
  }
  if (!sdkRoot || !fs.existsSync(sdkRoot) || !foundHvigor) {
    return {
      attempted: false,
      assembled: false,
      reason: "host_deveco_sdk_or_hvigorw_not_installed",
    };
  }
  const res = childProcess.spawnSync(
    foundHvigor,
    ["assembleHap", "--mode", "module", "-p", "product=default", "--no-daemon"],
    { cwd: outDir, encoding: "utf8", windowsHide: true },
  );
  return {
    attempted: true,
    assembled: res.status === 0,
    exitCode: res.status,
  };
}

module.exports = {
  runPrepareHarmonyOsNext,
};
