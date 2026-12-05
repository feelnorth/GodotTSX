#!/usr/bin/env node
"use strict";

const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const writeCurrentV8Sdk = require(path.resolve(__dirname, "../../tests/helpers/v8-current-sdk.cjs"));
const { parseTsAuthoringScriptMetadata } = require("../jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs");
const {
  TRIM_PRESETS,
  generateCustomPyFromTrimConfig,
  normalizeTrimConfig,
  scanProjectTrimConflicts,
} = require("../jsbradge-trim/trim-config-and-scanner.cjs");
const {
  PROTECTED_STUB_MAGIC,
  compileBytecodeAndMetadataViaGodot,
  ensureProjectReleaseKey,
  escapeNonAsciiJsSource,
  packProtectedBundleJse,
  resolveGodotEditorExecutable,
  resolveWindowsCompilerDllPath,
  resolveWindowsReleaseTemplateExe,
  resolveWindowsShippingDllPath,
  stampShippingDllKey,
} = require("../jsbradge-bundle-crypto/jsbradge-bundle-crypto.cjs");
const {
  minifySdkModuleSource,
  obfuscateAndAnonymizeSdkModules,
  obfuscateAndMergeBusinessModules,
} = require("../jsbradge-obfuscator/ast-obfuscator.cjs");
const {
  canAutoCompileNormalTsModuleAsAot,
  compileProjectAotNativeDll,
  isAotTsFile,
} = require("../jsbradge-aot/compile-ts-aot.cjs");
const {
  ensureVscodeCodeSnippets,
  generateProjectEnvDts,
} = require("../jsbradge-project-types/generate-project-env-dts.cjs");

const repoRoot = path.resolve(__dirname, "../..");

const SDK_MODULES = Object.freeze([
  "jsbradge/async-module-loader.js",
  "jsbradge/behaviour-runtime.js",
  "jsbradge/generated/godot.full.generated.js",
  "jsbradge/generated/godot.full.ids.js",
  "jsbradge/generated/godot.full.public.js",
  "jsbradge/generated/godot.typed.generated.js",
  "jsbradge/generated/godot.typed.ids.js",
  "jsbradge/godot-native-containers.js",
  "jsbradge/godot-runtime-context.js",
  "jsbradge/godot-typed-api.js",
  "jsbradge/godot-typed-internal.js",
  "jsbradge/godot-variant-types.js",
  "jsbradge/index.js",
  "jsbradge/worker-runtime.js",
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
  const probeFiles = [
    path.join(repoRoot, "dist/js-core/index.js"),
    path.join(repoRoot, "dist/js-core/behaviour-runtime.js"),
    path.join(repoRoot, "tests/helpers/v8-current-sdk.cjs"),
  ];
  const parts = [bindingProfile];
  for (const p of probeFiles) {
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      parts.push(`${path.basename(p)}:${st.size}:${Math.trunc(st.mtimeMs)}`);
    }
  }
  return parts.join("|");
}

function syncCommonJsSdkInto(targetSdkParentDir, bindingProfile, options = {}) {
  const stampPath = options.stampPath || "";
  const fingerprint = getRepoSdkFingerprint(bindingProfile);
  if (stampPath && fs.existsSync(stampPath)) {
    try {
      const stamp = JSON.parse(fs.readFileSync(stampPath, "utf8"));
      const allExist =
        stamp &&
        stamp.fingerprint === fingerprint &&
        fs.existsSync(path.join(targetSdkParentDir, "jsbradge/godot.js")) &&
        SDK_MODULES.every((mod) => fs.existsSync(path.join(targetSdkParentDir, mod)));
      if (allExist) {
        return { skipped: true };
      }
    } catch {
      // rebuild SDK directory if stamp is unreadable
    }
  }

  const id = `cli-sdk-${process.pid}-${Date.now()}`;
  const tmpDir = path.join(repoRoot, ".generated-checks", id);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  try {
    writeCurrentV8Sdk(repoRoot, tmpDir, [...SDK_MODULES], bindingProfile);
    for (const mod of SDK_MODULES) {
      const src = path.join(tmpDir, mod);
      const dst = path.join(targetSdkParentDir, mod);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    const godotShimDst = path.join(targetSdkParentDir, "jsbradge/godot.js");
    writeFileIfChanged(godotShimDst, '"use strict";\nmodule.exports = require("./index.js");\n');
    if (stampPath) {
      writeFileIfChanged(stampPath, JSON.stringify({ version: 1, bindingProfile, fingerprint }, null, 2) + "\n");
    }
    return { skipped: false };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function syncBinariesAndEditor(projectDir, bindingProfile) {
  const updated = [];
  const demoRuntimeBin = path.join(repoRoot, "godot-js-bridge-demo/addons/jsbradge_runtime/bin");
  const targetBinRoot = path.join(projectDir, "addons/jsbradge_runtime/bin");
  const copies = [];

  if (bindingProfile === "speed") {
    copies.push([
      path.join(repoRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/jsbradge_runtime.dll"),
      path.join(targetBinRoot, "windows/release-v8/jsbradge_runtime.dll"),
    ]);
    copies.push([
      path.join(repoRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/jsbradge_runtime.dll.provenance.json"),
      path.join(targetBinRoot, "windows/release-v8/jsbradge_runtime.dll.provenance.json"),
    ]);
    copies.push([
      path.join(repoRoot, ".generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libjsbradge_runtime.so"),
      path.join(targetBinRoot, "android/release-v8/arm64/libjsbradge_runtime.so"),
    ]);
    copies.push([
      path.join(repoRoot, ".generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libjsbradge_runtime.so"),
      path.join(targetBinRoot, "android/release-v8/x86_64/libjsbradge_runtime.so"),
    ]);
  } else {
    copies.push([
      path.join(demoRuntimeBin, "windows/release-v8/jsbradge_runtime.dll"),
      path.join(targetBinRoot, "windows/release-v8/jsbradge_runtime.dll"),
    ]);
    copies.push([
      path.join(demoRuntimeBin, "windows/release-v8/jsbradge_runtime.dll.provenance.json"),
      path.join(targetBinRoot, "windows/release-v8/jsbradge_runtime.dll.provenance.json"),
    ]);
    copies.push([
      path.join(demoRuntimeBin, "android/release-v8/arm64/libjsbradge_runtime.so"),
      path.join(targetBinRoot, "android/release-v8/arm64/libjsbradge_runtime.so"),
    ]);
    copies.push([
      path.join(demoRuntimeBin, "android/release-v8/x86_64/libjsbradge_runtime.so"),
      path.join(targetBinRoot, "android/release-v8/x86_64/libjsbradge_runtime.so"),
    ]);
  }

  copies.push([
    path.join(demoRuntimeBin, "web/release/jsbradge_runtime.wasm"),
    path.join(targetBinRoot, "web/release/jsbradge_runtime.wasm"),
  ]);
  copies.push([
    path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/jsbradge_runtime.dll"),
    path.join(targetBinRoot, "windows/shipping/compact/jsbradge_runtime.dll"),
  ]);
  copies.push([
    path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/jsbradge_runtime.dll"),
    path.join(targetBinRoot, "windows/shipping/speed/jsbradge_runtime.dll"),
  ]);

  for (const [src, dst] of copies) {
    if (!fs.existsSync(src)) continue;
    copyFileSafeOnWindows(src, dst);
    updated.push(path.relative(projectDir, dst).replace(/\\/g, "/"));
  }

  // Keep windows/release and windows/debug DLLs aligned when present so Editor + F5 load identical V8 runtime
  const activeWinDll = path.join(targetBinRoot, "windows/release-v8/jsbradge_runtime.dll");
  if (fs.existsSync(activeWinDll)) {
    for (const legacySub of ["windows/release/jsbradge_runtime.dll", "windows/debug/jsbradge_runtime.dll"]) {
      const legacyDst = path.join(targetBinRoot, legacySub);
      if (path.resolve(activeWinDll) !== path.resolve(legacyDst)) {
        copyFileSafeOnWindows(activeWinDll, legacyDst);
      }
    }
  }

  const gdextTarget = path.join(projectDir, "addons/jsbradge_runtime/jsbradge_runtime.gdextension");
  if (fs.existsSync(gdextTarget)) {
    const rawExt = fs.readFileSync(gdextTarget, "utf8");
    const fixedExt = rawExt.replace(/^\s*reloadable\s*=\s*true\s*$/m, "reloadable = false");
    if (fixedExt !== rawExt) {
      fs.writeFileSync(gdextTarget, fixedExt, "utf8");
    }
  }

  // Sync addons/jsbradge_editor/
  const editorSrc = path.join(repoRoot, "godot-js-bridge-demo/addons/jsbradge_editor");
  const editorDst = path.join(projectDir, "addons/jsbradge_editor");
  if (fs.existsSync(editorSrc)) {
    if (path.resolve(editorSrc) !== path.resolve(editorDst)) {
      copyTree(editorSrc, editorDst);
    }
    if (path.resolve(projectDir) !== path.resolve(repoRoot) && path.resolve(projectDir) !== path.resolve(repoRoot, "godot-js-bridge-demo")) {
      fs.writeFileSync(
        path.join(editorDst, "jsbradge_cli_hint.json"),
        JSON.stringify({ cliPath: path.join(repoRoot, "tools/jsbradge-cli/jsbradge-cli.cjs").replace(/\\/g, "/") }, null, 2) + "\n",
        "utf8",
      );
    }
    updated.push("addons/jsbradge_editor/");
  }

  // Sync libs/jsbradge/ CommonJS SDK & .d.ts
  const libsJsBradgeDir = path.join(projectDir, "libs/jsbradge");
  const sdkParentDir = path.join(libsJsBradgeDir, "sdk");
  syncCommonJsSdkInto(sdkParentDir, bindingProfile);
  copyDtsFiles(path.join(repoRoot, "dist/js-core"), path.join(libsJsBradgeDir, "types"));
  const godotDtsPath = path.join(libsJsBradgeDir, "types/godot.d.ts");
  if (!fs.existsSync(godotDtsPath)) {
    fs.writeFileSync(godotDtsPath, 'export * from "./index.js";\n', "utf8");
  }

  let gitRev = "local";
  try {
    gitRev = cp.execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  } catch {
    // ignore git rev errors
  }

  const pkgPath = path.join(libsJsBradgeDir, "package.json");
  fs.mkdirSync(libsJsBradgeDir, { recursive: true });
  fs.writeFileSync(
    pkgPath,
    JSON.stringify(
      {
        name: "jsbradge",
        version: `0.1.0-${gitRev}`,
        private: true,
        description: `JsBradge CrossPlatform Public GDExtension ${bindingProfile} SDK & Godot 4.6.2 TypeScript declarations (${gitRev})`,
        main: "./sdk/jsbradge/index.js",
        types: "./types/index.d.ts",
        exports: {
          ".": {
            types: "./types/index.d.ts",
            default: "./sdk/jsbradge/index.js",
          },
          "./godot": {
            types: "./types/godot.d.ts",
            default: "./sdk/jsbradge/godot.js",
          },
        },
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  updated.push("libs/jsbradge/");
  return { updated, gitRev };
}

function resolveGodotExecutableForLaunch(repoRoot) {
  const candidates = [
    process.env.JSBRADGE_OFFICIAL_GODOT_BIN,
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
      JSBRADGE_INSPECTOR_PORT: "9229",
      JSBRADGE_INSPECTOR_WAIT: "1",
      JSBRADGE_HOT_RELOAD: "1",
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
    name: "Attach JsBradge V8 (9229)",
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

const IGNORED_SCAN_DIRS = new Set([
  ".godot",
  ".git",
  ".vscode",
  "node_modules",
  "build",
  "addons",
  "libs",
  "bundle",
  "dist",
  "export_templates",
  ".generated-checks",
]);

function scanAllProjectTsFiles(projectDir) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_SCAN_DIRS.has(entry.name)) walk(abs);
        continue;
      }
      if (!entry.name.endsWith(".ts") || entry.name.endsWith(".d.ts")) continue;
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      files.push({ absPath: abs, relPath: rel, resPath: `res://${rel}` });
    }
  }
  walk(projectDir);
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return files;
}

function tryParseBehaviourMetadata(source) {
  try {
    const meta = parseTsAuthoringScriptMetadata(source);
    if (meta && meta.className) {
      return meta;
    }
  } catch {
    // non-behaviour utility/helper .ts module
  }
  return null;
}

function isDefaultProjectBundleTarget(meta) {
  if (!meta) return true;
  const mp = String(meta.bundleManifestPath || "").trim();
  return !mp || mp === "res://bundle/jsbradge.bundle.json";
}

function scanProjectTsBehaviours(projectDir) {
  const results = [];
  for (const file of scanAllProjectTsFiles(projectDir)) {
    const source = fs.readFileSync(file.absPath, "utf8");
    const meta = tryParseBehaviourMetadata(source);
    if (!meta || !isDefaultProjectBundleTarget(meta)) continue;
    results.push({
      absPath: file.absPath,
      relPath: file.relPath,
      resPath: file.resPath,
      className: meta.className,
      baseType: meta.baseType,
      isTool: meta.isTool,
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
            jsbradge: "file:./libs/jsbradge",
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
              jsbradge: ["./libs/jsbradge/types/index.d.ts"],
              "jsbradge/godot": ["./libs/jsbradge/types/godot.d.ts"],
              "jsbradge/*": ["./libs/jsbradge/types/*"],
            },
          },
          include: [
            "scripts/**/*.ts",
            "scenes/**/*.ts",
            "libs/jsbradge/types/project.env.d.ts",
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
        if (!existing.include.includes("libs/jsbradge/types/project.env.d.ts")) {
          existing.include.push("libs/jsbradge/types/project.env.d.ts");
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
    if (fs.existsSync(candidate)) {
      return require(candidate);
    }
  }
  throw new Error("未找到 esbuild 或 typescript 编译器，请先安装其中之一。");
}

function ensureNativeRuntimeSelection(projectDir, bindingProfile) {
  const selDst = path.join(projectDir, "addons/jsbradge_runtime/native-runtime-selection.json");
  if (!fs.existsSync(selDst)) {
    fs.mkdirSync(path.dirname(selDst), { recursive: true });
    fs.writeFileSync(
      selDst,
      JSON.stringify(
        {
          engine: "v8",
          typedHostMode: "public-gdextension",
          bindingProfile,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }
}

function cmdInit(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const bindingProfile = flags.profile === "speed" ? "speed" : "compact";
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }

  const gdextSrc = path.join(repoRoot, "godot-js-bridge-demo/addons/jsbradge_runtime/jsbradge_runtime.gdextension");
  const gdextDst = path.join(projectDir, "addons/jsbradge_runtime/jsbradge_runtime.gdextension");
  if (fs.existsSync(gdextSrc) && !fs.existsSync(gdextDst)) {
    fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
    fs.copyFileSync(gdextSrc, gdextDst);
  }
  ensureNativeRuntimeSelection(projectDir, bindingProfile);

  ensureNativeRuntimeSelection(projectDir, bindingProfile);
  const syncRes = syncBinariesAndEditor(projectDir, bindingProfile);
  const launchPath = writeVscodeDebugLaunchConfig(projectDir);

  const trimPath = path.join(projectDir, "jsbradge.trim.json");
  if (!fs.existsSync(trimPath)) {
    fs.writeFileSync(trimPath, JSON.stringify(normalizeTrimConfig({ preset: "2d-standard", bindingProfile }), null, 2) + "\n", "utf8");
  }

  ensureProjectTsConfig(projectDir);

  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "init",
        projectDir,
        bindingProfile,
        gitRev: syncRes.gitRev,
        launchJson: path.relative(projectDir, launchPath).replace(/\\/g, "/"),
        updated: syncRes.updated,
      },
      null,
      2,
    ),
  );
}

function cmdUpgrade(flags) {
  const projectDir = path.resolve(String(flags.project || process.cwd()));
  const bindingProfile = flags.profile === "speed" ? "speed" : "compact";
  if (!fs.existsSync(projectDir)) {
    throw new Error(`项目目录不存在：${projectDir}`);
  }
  ensureNativeRuntimeSelection(projectDir, bindingProfile);
  const syncRes = syncBinariesAndEditor(projectDir, bindingProfile);
  ensureProjectTsConfig(projectDir);
  let launchPath = "";
  if (flags["vscode-launch"] !== false) {
    launchPath = writeVscodeDebugLaunchConfig(projectDir);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "upgrade",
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

function transpileSingleTsFileToCommonJs(absTsPath, outJsPath, srcText, sourcemap, esbuild, tsCompilerRef) {
  const normalizedSrc = srcText
    .replace(/from\s+["'](?:\.\.?\/)+libs\/jsbradge\/types\/index(?:\.js)?["']/g, 'from "jsbradge/godot"')
    .replace(/from\s+["']jsbradge["']/g, 'from "jsbradge/godot"');
  const mapFileName = path.basename(outJsPath) + ".map";
  const relSourceFromOut = path.relative(path.dirname(outJsPath), absTsPath).replace(/\\/g, "/");

  let jsCode = "";
  let mapObj = null;

  if (esbuild && typeof esbuild.transformSync === "function") {
    const res = esbuild.transformSync(normalizedSrc, {
      loader: "ts",
      format: "cjs",
      target: "es2022",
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
    if (sourcemap && res.map) {
      mapObj = JSON.parse(res.map);
    }
  } else {
    const ts = tsCompilerRef();
    const compiled = ts.transpileModule(normalizedSrc, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        useDefineForClassFields: false,
        sourceMap: sourcemap,
        inlineSources: sourcemap,
      },
      fileName: absTsPath,
    });
    jsCode = compiled.outputText.replace(/\/\/[#@]\s*sourceMappingURL=[^\r\n]+/g, "").trimEnd() + "\n";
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
  const startedAt = Date.now();
  const bindingProfile = flags.profile === "speed" ? "speed" : "compact";
  const isRelease = Boolean(flags.release || flags.minify || flags.mode === "release");
  const sourcemap =
    flags.sourcemap === undefined
      ? !isRelease
      : flags.sourcemap !== "false" && flags.sourcemap !== false;
  const bundleDir = flags.bundleOutDir
    ? path.resolve(projectDir, String(flags.bundleOutDir))
    : path.join(projectDir, "bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  if (fs.existsSync(path.join(projectDir, "libs/jsbradge"))) {
    ensureProjectTsConfig(projectDir);
  }

  const sdkStampPath = path.join(bundleDir, ".sdk-stamp.json");
  syncCommonJsSdkInto(bundleDir, bindingProfile, { stampPath: isRelease ? "" : sdkStampPath });

  const sdkModules = SDK_MODULES.slice();
  if (fs.existsSync(path.join(bundleDir, "jsbradge/godot.js")) && !sdkModules.includes("jsbradge/godot.js")) {
    sdkModules.push("jsbradge/godot.js");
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
  // Mode 1 (Default): Cocos Creator-style Per-File Incremental Dev Build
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
        (prev.externalManifest || outputsPresent)
      ) {
        nextFilesCache[file.relPath] = prev;
        cachedCount += 1;
        continue;
      }

      const srcText = fs.readFileSync(file.absPath, "utf8");
      const meta = tryParseBehaviourMetadata(srcText);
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
          className: "",
          baseType: "Node",
          isTool: false,
        };
        continue;
      }
      transpileSingleTsFileToCommonJs(file.absPath, outJsPath, srcText, sourcemap, esbuild, getTs);
      nextFilesCache[file.relPath] = {
        mtimeMs,
        size,
        sourcemap,
        outRelJs,
        resPath: file.resPath,
        externalManifest: false,
        isBehaviour: Boolean(meta && meta.className),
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
    for (const file of tsFiles) {
      const info = nextFilesCache[file.relPath];
      if (!info || info.externalManifest) continue;
      compiledModules.push(info.outRelJs);
      if (sourcemap && fs.existsSync(path.join(bundleDir, info.outRelJs + ".map"))) {
        sourceMaps.push(info.outRelJs + ".map");
      }
      if (info.isBehaviour && info.className) {
        behavioursByClass.set(info.className, info);
      }
    }
    const behaviours = [...behavioursByClass.values()].sort((a, b) => a.className.localeCompare(b.className));

    const entryLines = [
      '"use strict";',
      'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("jsbradge/godot");',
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
      runtimeContract: "jsbradge-jsenv-v1",
      supportedBackends: ["v8"],
      businessLogicOwner: "typescript",
      moduleFormat: "commonjs",
    };
    writeFileIfChanged(path.join(bundleDir, "jsbradge.bundle.json"), JSON.stringify(manifest, null, 2) + "\n");
    writeFileIfChanged(incCachePath, JSON.stringify({ version: 1, files: nextFilesCache }, null, 2) + "\n");

    const entryHash = crypto.createHash("sha256").update(fs.readFileSync(outEntryPath)).digest("hex").slice(0, 16);
    const elapsedMs = Date.now() - startedAt;
    const summary = {
      ok: true,
      command: "bundle",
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
      'import { GodotBehaviourRegistry, GodotJsBehaviourHost, type GodotBehaviourContext } from "jsbradge/godot";',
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

  const libsTypesDir = path.join(projectDir, "libs/jsbradge/types");
  const sdkLookupDir = path.join(bundleDir, "jsbradge");

  const jsbradgeExternalPlugin = {
    name: "jsbradge-sdk-external",
    setup(build) {
      build.onResolve({ filter: /^jsbradge(\/.*)?$/ }, (args) => ({
        path: args.path === "jsbradge" ? "jsbradge/godot" : args.path,
        external: true,
      }));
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
      legalComments: isRelease ? "none" : "inline",
      platform: "neutral",
      format: "cjs",
      target: "es2022",
      mainFields: ["module", "main"],
      sourcemap: sourcemap ? "linked" : false,
      sourcesContent: sourcemap,
      plugins: [jsbradgeExternalPlugin],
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
      const meta = tryParseBehaviourMetadata(srcText);
      if (meta && !isDefaultProjectBundleTarget(meta)) continue;
      const modRel = file.relPath.replace(/\.ts$/, ".js");
      const outMod = path.join(bundleDir, modRel);
      transpileSingleTsFileToCommonJs(file.absPath, outMod, srcText, sourcemap, null, getTs);
      extraModules.push(modRel);
    }
    const entryLines = [
      '"use strict";',
      'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("jsbradge/godot");',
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
    runtimeContract: "jsbradge-jsenv-v1",
    supportedBackends: ["v8"],
    businessLogicOwner: "typescript",
    moduleFormat: "commonjs",
  };
  fs.writeFileSync(path.join(bundleDir, "jsbradge.bundle.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const entryHash = crypto.createHash("sha256").update(fs.readFileSync(outEntryPath)).digest("hex").slice(0, 16);
  const elapsedMs = Date.now() - startedAt;
  const summary = {
    ok: true,
    command: "bundle",
    mode: "release-single-bundle",
    projectDir,
    bindingProfile,
    sourcemap,
    minify: minifyOut,
    entryHash,
    scriptCount: behaviours.length,
    elapsedMs,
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
    console.log(`[jsbradge-cli] Watching ${watchRoot} for .ts changes...`);
    fs.watch(watchRoot, { recursive: true }, (_event, filename) => {
      if (!filename || !String(filename).endsWith(".ts")) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        runBundleOnce(projectDir, flags).catch((err) => {
          console.error("[jsbradge-cli] Rebuild failed:", err.message || err);
        });
      }, 150);
    });
  }
}

function loadTrimConfigForCli(projectDir, flags) {
  const cfgPath = flags["trim-config"]
    ? path.resolve(projectDir, String(flags["trim-config"]))
    : path.join(projectDir, "jsbradge.trim.json");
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

function resolveProjectBindingProfile(projectDir, explicitProfileFlag) {
  if (explicitProfileFlag === "speed" || explicitProfileFlag === "compact") {
    return explicitProfileFlag;
  }
  const selPath = path.join(projectDir, "addons/jsbradge_runtime/native-runtime-selection.json");
  if (fs.existsSync(selPath)) {
    try {
      const sel = JSON.parse(fs.readFileSync(selPath, "utf8"));
      if (sel && (sel.bindingProfile === "speed" || sel.bindingProfile === "compact")) {
        return sel.bindingProfile;
      }
    } catch {
      // fall back to compact
    }
  }
  return "compact";
}

function sha256FileHex(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sanitizeProjectGodotText(rawIni) {
  const sanitizedLines = [];
  let skipSection = false;
  for (const line of String(rawIni || "").split(/\r?\n/)) {
    const secMatch = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (secMatch) {
      const secName = secMatch[1].trim();
      skipSection = secName === "editor_plugins" || secName === "jsbradge";
    }
    if (!skipSection) {
      sanitizedLines.push(line);
    }
  }
  return sanitizedLines.join("\n") + "\n";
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

function buildPckIntegrityManifestFromEntries(entries, { strictRawFiles = true } = {}) {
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
    if (!res || !src || res === "res://bundle/jsbradge.bundle.jse" || !fs.existsSync(src)) {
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
      res.endsWith(".gdextension")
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
  // Godot's built-in GDScriptExportPlugin compiles addons/jsbradge_editor/*.gd -> *.gdc before
  // GDScript EditorExportPlugin._export_file runs if the user's manual preset omits addons/jsbradge_editor/**
  const editorAddonDir = path.join(projectDir, "addons/jsbradge_editor");
  if (fs.existsSync(editorAddonDir)) {
    for (const entry of fs.readdirSync(editorAddonDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".gd")) {
        validEntries.push({
          source: path.join(editorAddonDir, entry.name),
          resource: `res://addons/jsbradge_editor/${entry.name}`,
        });
      }
    }
  }
  return buildPckIntegrityManifestFromEntries(validEntries, { strictRawFiles: false });
}

async function runProtectBundle(projectDir, flags = {}) {
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const godotBin = resolveGodotEditorExecutable(flags.godot ? String(flags.godot) : "", repoRoot);
  const compilerDllPath = resolveWindowsCompilerDllPath(repoRoot, projectDir, bindingProfile);
  const shippingDllPath = resolveWindowsShippingDllPath(repoRoot, projectDir, bindingProfile);

  const stageDir = path.join(projectDir, ".jsbradge", `protect-stage-${process.pid}-${Date.now()}`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    const keyInfo = ensureProjectReleaseKey(projectDir, flags.key ? String(flags.key) : "");
    const allTsFiles = scanAllProjectTsFiles(projectDir).map((f) => ({
      ...f,
      sourceText: fs.readFileSync(f.absPath, "utf8"),
    }));

    // Zero-config Auto-AOT: automatically promote eligible pure normal .ts modules (plus explicit *.aot.ts) to x64 machine code
    const aotTsFiles = flags["no-aot"] === true || flags["no-aot"] === "true"
      ? []
      : allTsFiles.filter(
          (f) => isAotTsFile(f.relPath, f.sourceText) || canAutoCompileNormalTsModuleAsAot(repoRoot, f),
        );
    const aotRelPathSet = new Set(aotTsFiles.map((f) => f.relPath));
    const aotResult = compileProjectAotNativeDll({
      repoRoot,
      aotFiles: aotTsFiles,
      masterKey32: keyInfo.key,
      workParentDir: path.join(projectDir, ".jsbradge"),
    });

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

    // Replace compiled JS of AOT modules with 1-line integer-slot native bridge stubs (0 AOT logic in JS/bytecode)
    if (aotResult.hasAotModules && aotResult.stubSourcesByRelJs) {
      for (const [relJs, stubCode] of Object.entries(aotResult.stubSourcesByRelJs)) {
        const stagedJsPath = path.join(stageDir, relJs);
        fs.mkdirSync(path.dirname(stagedJsPath), { recursive: true });
        fs.writeFileSync(stagedJsPath, stubCode, "utf8");
      }
    }

    const manifestPath = path.join(stageDir, "jsbradge.bundle.json");
    const parsedManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const rawModulesList = Array.isArray(parsedManifest.modules) ? parsedManifest.modules : ["entry.js"];
    const disableAstObf = flags["no-obfuscate"] === true || flags["no-obfuscate"] === "true";

    const rawBusinessModules = [];
    const rawSdkModules = [];
    for (const modRel of rawModulesList) {
      const normRel = String(modRel).replace(/\\/g, "/");
      const absMod = path.join(stageDir, normRel);
      if (!fs.existsSync(absMod)) {
        throw new Error(`找不到待编译模块文件：${absMod}`);
      }
      const rawSrc = fs.readFileSync(absMod, "utf8");
      if (normRel.startsWith("jsbradge/")) {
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

    // Pre-collect authoring metadata so @gdclass/@gdexport/@gdsignal/customMethods are preserved during AST mangling
    const nonAotTsFiles = allTsFiles.filter((f) => !aotRelPathSet.has(f.relPath));
    const preMetadataMap = {};
    const gdClassTsFiles = [];
    for (const tsFile of nonAotTsFiles) {
      try {
        const meta = parseTsAuthoringScriptMetadata(tsFile.sourceText, tsFile.resPath);
        if (meta && meta.className) {
          preMetadataMap[tsFile.resPath] = meta;
          gdClassTsFiles.push(tsFile);
        }
      } catch {
        // Pure TypeScript helper / worker modules without @gdclass are merged into _0.js and do not register as Godot Script resources.
      }
    }

    // Route 1: Destructive AST Control-Flow Flattening + Polymorphic String/Number Vault + SDK Framework Anonymization
    let modulesToCompile = [];
    let obfStats = null;
    if (!disableAstObf && rawBusinessModules.length > 0) {
      const sdkObf = obfuscateAndAnonymizeSdkModules({
        repoRoot,
        sdkModules: rawSdkModules,
      });
      const obf = obfuscateAndMergeBusinessModules({
        repoRoot,
        businessModules: rawBusinessModules,
        entryModuleId: String(parsedManifest.entry || "entry.js"),
        scriptMetadataMap: preMetadataMap,
        projectTsSources: nonAotTsFiles,
        aotExportRenameMap: aotResult.aotExportRenameMap || {},
        sdkAnonIdMap: sdkObf.sdkAnonIdMap,
      });
      obfStats = {
        ...obf.stats,
        anonymizedSdkModuleCount: sdkObf.anonymizedSdkModules.length,
        encryptedSdkStringCount: sdkObf.encryptedSdkStringCount,
      };
      const compiledSdkList = sdkObf.anonymizedSdkModules.map((m) => ({
        moduleId: m.moduleId,
        source: escapeNonAsciiJsSource(m.source),
      }));
      parsedManifest.entry = obf.mergedModuleId;
      parsedManifest.modules = [obf.mergedModuleId, ...compiledSdkList.map((m) => m.moduleId)];
      modulesToCompile = [
        {
          moduleId: obf.mergedModuleId,
          source: escapeNonAsciiJsSource(obf.mergedSource),
        },
        ...compiledSdkList,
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

    const compiled = compileBytecodeAndMetadataViaGodot({
      godotBin,
      compilerDllPath,
      modulesToCompile,
      tsFilesToInspect: gdClassTsFiles,
      workParentDir: path.join(projectDir, ".jsbradge"),
    });

    const pckIntegrityManifest =
      flags._internalPckIntegrityManifest || buildStandaloneProjectPckIntegrityManifest(projectDir);

    const jseBuffer = packProtectedBundleJse({
      parsedManifest,
      scriptMetadataMap: compiled.scriptMetadataMap,
      bytecodeModules: compiled.bytecodeModules,
      masterKey32: keyInfo.key,
      profile: bindingProfile,
      v8VersionTag: compiled.v8VersionTag,
      astObfuscated: !disableAstObf,
      aotPayload: aotResult.hasAotModules
        ? {
            rawAotPeBuffer: aotResult.rawAotPeBuffer,
            entryRva: aotResult.entryRva,
            sessionSlotMask: aotResult.sessionSlotMask,
            constUnmaskKeyBuffer: aotResult.constUnmaskKeyBuffer,
          }
        : null,
      pckIntegrityManifest,
    });

    const unstampedDll = fs.readFileSync(shippingDllPath);
    const stamped = stampShippingDllKey(unstampedDll, keyInfo.key);
    keyInfo.key.fill(0);

    const outJsePath = flags["out-jse"]
      ? path.resolve(projectDir, String(flags["out-jse"]))
      : path.join(projectDir, ".jsbradge/protected/jsbradge.bundle.jse");
    const outDllPath = flags["out-dll"]
      ? path.resolve(projectDir, String(flags["out-dll"]))
      : path.join(projectDir, ".jsbradge/protected/jsbradge_runtime.dll");
    const legacyAotDllPath = flags["out-aot-dll"]
      ? path.resolve(projectDir, String(flags["out-aot-dll"]))
      : path.join(path.dirname(outDllPath), "jsbradge_aot.dll");

    fs.mkdirSync(path.dirname(outJsePath), { recursive: true });
    fs.mkdirSync(path.dirname(outDllPath), { recursive: true });
    fs.writeFileSync(outJsePath, jseBuffer);
    fs.writeFileSync(outDllPath, stamped.stampedDll);

    // Ensure zero external jsbradge_aot.dll exists on disk (all AOT machine code is sealed inside .jse)
    if (fs.existsSync(legacyAotDllPath)) {
      fs.rmSync(legacyAotDllPath, { force: true });
    }
    const siblingAotPath = path.join(path.dirname(outDllPath), "jsbradge_aot.dll");
    if (fs.existsSync(siblingAotPath)) {
      fs.rmSync(siblingAotPath, { force: true });
    }

    if (aotResult.hasAotModules) {
      if (Buffer.isBuffer(aotResult.rawAotPeBuffer)) aotResult.rawAotPeBuffer.fill(0);
      if (Buffer.isBuffer(aotResult.constUnmaskKeyBuffer)) aotResult.constUnmaskKeyBuffer.fill(0);
    }

    return {
      ok: true,
      command: "protect-bundle",
      projectDir,
      bindingProfile,
      v8VersionTag: compiled.v8VersionTag,
      keySource: keyInfo.source,
      moduleCount: compiled.bytecodeModules.length,
      protectedScriptCount: Object.keys(compiled.scriptMetadataMap).length,
      protectedTsPaths: nonAotTsFiles.map((f) => f.resPath),
      astObfuscation: obfStats,
      aotNative: aotResult.hasAotModules
        ? {
            enabled: true,
            deliveryMode: "in-memory-encrypted-jse-wx",
            externalDllCount: 0,
            peExportsCount: 0,
            peImportsCount: 0,
            embeddedBytes: aotResult.dllBytes,
            embeddedSha256: aotResult.dllSha256,
            exportedFunctionCount: aotResult.exportedFunctionCount,
          }
        : { enabled: false },
      outJsePath,
      jseBytes: jseBuffer.length,
      jseSha256: crypto.createHash("sha256").update(jseBuffer).digest("hex"),
      outDllPath,
      dllBytes: stamped.stampedDll.length,
      dllSha256: stamped.sha256,
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function collectProtectedPckEntries(projectDir, jseFilePath) {
  const excludedTopDirs = new Set([
    ".git",
    ".jsbradge",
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
    "jsbradge.project.json",
    "jsbradge.minigame.json",
    "jsbradge.trim.json",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "export_presets.cfg",
    "extension_api.json",
    "custom.py",
  ]);

  const files = [];
  const stubPaths = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      const first = rel.split("/")[0];

      if (excludedTopDirs.has(first)) continue;
      if (rel === "addons/jsbradge_editor" || rel.startsWith("addons/jsbradge_editor/")) continue;
      if (rel === "addons/jsbradge_runtime/bin" || rel.startsWith("addons/jsbradge_runtime/bin/")) continue;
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
      if (entry.name.endsWith(".js.uid") || entry.name.endsWith(".aot.ts.uid")) continue;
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
            stubPaths.push(`res://${rel}`);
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
  files.push({
    source: jseFilePath,
    resource: "res://bundle/jsbradge.bundle.jse",
  });
  files.sort((a, b) => a.resource.localeCompare(b.resource));
  stubPaths.sort();
  return { files, stubPaths };
}

async function runExportWindows(projectDir, flags = {}) {
  const startedAt = Date.now();
  const bindingProfile = resolveProjectBindingProfile(projectDir, flags.profile);
  const godotBin = resolveGodotEditorExecutable(flags.godot ? String(flags.godot) : "", repoRoot);
  const templateExe = resolveWindowsReleaseTemplateExe(flags.template ? String(flags.template) : "", repoRoot);
  const appName = String(flags.name || path.basename(projectDir)).replace(/[^A-Za-z0-9_-]/g, "") || "Game";
  const outputDir = flags.out
    ? path.resolve(projectDir, String(flags.out))
    : path.join(projectDir, "build/windows-protected");

  fs.mkdirSync(outputDir, { recursive: true });
  const tempWorkDir = path.join(projectDir, ".jsbradge", `export-win-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tempWorkDir, { recursive: true });

  try {
    const tempJse = path.join(tempWorkDir, "jsbradge.bundle.jse");
    const outDll = path.join(outputDir, "jsbradge_runtime.dll");
    const staleAotDll = path.join(outputDir, "jsbradge_aot.dll");
    if (fs.existsSync(staleAotDll)) {
      fs.rmSync(staleAotDll, { force: true });
    }

    const stubFile = path.join(tempWorkDir, "protected_stub.ts");
    fs.writeFileSync(stubFile, PROTECTED_STUB_MAGIC, "utf8");

    // Stage exact PCK files & sanitized project.godot first so their exact SHA-256 digests are sealed inside .jse AEAD
    const { files, stubPaths } = collectProtectedPckEntries(projectDir, tempJse);
    const projGodotEntry = files.find((f) => f.resource === "res://project.godot");
    if (projGodotEntry && fs.existsSync(projGodotEntry.source)) {
      const rawIni = fs.readFileSync(projGodotEntry.source, "utf8");
      const cleanProjGodot = path.join(tempWorkDir, "project.godot");
      fs.writeFileSync(cleanProjGodot, sanitizeProjectGodotText(rawIni), "utf8");
      projGodotEntry.source = cleanProjGodot;
    }
    if (!files.some((f) => f.resource === "res://.godot/extension_list.cfg")) {
      const generatedExtList = path.join(tempWorkDir, "extension_list.cfg");
      fs.writeFileSync(
        generatedExtList,
        "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n",
        "utf8",
      );
      files.push({ source: generatedExtList, resource: "res://.godot/extension_list.cfg" });
    }
    if (!files.some((f) => f.resource === "res://.godot/global_script_class_cache.cfg")) {
      const generatedClassCache = path.join(tempWorkDir, "global_script_class_cache.cfg");
      fs.writeFileSync(generatedClassCache, "list=[]\n", "utf8");
      files.push({ source: generatedClassCache, resource: "res://.godot/global_script_class_cache.cfg" });
    }
    for (const resStub of stubPaths) {
      files.push({ source: stubFile, resource: resStub });
    }
    files.sort((a, b) => a.resource.localeCompare(b.resource));

    const pckIntegrityManifest = buildPckIntegrityManifestFromEntries(files, { strictRawFiles: true });

    const protectSummary = await runProtectBundle(projectDir, {
      ...flags,
      profile: bindingProfile,
      godot: godotBin,
      "out-jse": tempJse,
      "out-dll": outDll,
      _internalPckIntegrityManifest: pckIntegrityManifest,
    });

    const outPck = path.join(outputDir, `${appName}.pck`);
    const outExe = path.join(outputDir, `${appName}.exe`);
    const packSpecPath = path.join(tempWorkDir, "pack-spec.json");
    const packScriptPath = path.join(tempWorkDir, "pack_protected_pck.gd");

    fs.writeFileSync(packSpecPath, JSON.stringify({ output: outPck, files }, null, 2), "utf8");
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
      "; Engine configuration file.\nconfig_version=5\n\n[application]\nconfig/name=\"JsBradgePckPacker\"\n",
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

    fs.copyFileSync(templateExe, outExe);

    const distribution = {
      schema: "jsbradge-windows-protected-distribution-v1",
      platform: "windows-x86_64",
      bindingProfile,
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
        perProjectKeyStamped: true,
        astControlFlowFlattened: Boolean(protectSummary.astObfuscation),
        astObfuscation: protectSummary.astObfuscation || null,
        aotNativeMachineCode: protectSummary.aotNative || { enabled: false },
        plaintextJsCountInPck: 0,
        plaintextTsCountInPck: 0,
        sourceMapCountInPck: 0,
        stubTsCountInPck: stubPaths.length,
        v8VersionTag: protectSummary.v8VersionTag,
      },
      exeFile: path.basename(outExe),
      exeSha256: crypto.createHash("sha256").update(fs.readFileSync(outExe)).digest("hex"),
      pckFile: path.basename(outPck),
      pckBytes: fs.statSync(outPck).size,
      pckSha256: crypto.createHash("sha256").update(fs.readFileSync(outPck)).digest("hex"),
      runtimeDllFile: "jsbradge_runtime.dll",
      runtimeDllBytes: protectSummary.dllBytes,
      runtimeDllSha256: protectSummary.dllSha256,
      jseBytes: protectSummary.jseBytes,
      jseSha256: protectSummary.jseSha256,
      engineRebuilt: false,
      elapsedMs: Date.now() - startedAt,
    };
    if (flags["write-report"] === true || flags["write-report"] === "true") {
      fs.writeFileSync(path.join(outputDir, "distribution.json"), JSON.stringify(distribution, null, 2) + "\n", "utf8");
    }
    return { ok: true, command: "export-windows", outputDir, ...distribution };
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
    'import { GodotBehaviour, gdclass, gdexport, gdnode } from "jsbradge/godot";',
    "",
    `@gdclass({ name: "${rawName}", base: "${baseType}" })`,
    `export class ${rawName} extends GodotBehaviour {`,
    '  @gdexport({ type: "float", min: 0, max: 1000, step: 1 })',
    "  speed = 100;",
    "",
    "  Start(): void {",
    `    console.log("[${rawName}] Start");`,
    "  }",
    "",
    "  Update(delta: number): void {",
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
  } else if (command === "protect-bundle") {
    await cmdProtectBundle(flags);
  } else if (command === "export-windows") {
    await cmdExportWindows(flags);
  } else {
    console.log(
      [
        "Usage: node tools/jsbradge-cli/jsbradge-cli.cjs <command> [options]",
        "Commands:",
        "  init --project <dir> [--profile compact|speed]",
        "  upgrade --project <dir> [--profile compact|speed]",
        "  bundle --project <dir> [--profile compact|speed] [--sourcemap] [--release] [--minify] [--watch] [--entry <rel>]",
        "  codegen --project <dir>",
        "  new-script --project <dir> --name <ClassName> [--base Node3D] [--dir scripts/ts]",
        "  protect-bundle --project <dir> [--profile compact|speed] [--out-jse <path>] [--out-dll <path>] [--key <secret>]",
        "  export-windows --project <dir> [--out <dir>] [--name <ExeName>] [--profile compact|speed] [--key <secret>]",
        "  trim-scan --project <dir> [--trim-config <path>] [--fail-on-error]",
        "  trim-generate-custom-py --project <dir> [--trim-config <path>] [--out custom.py]",
      ].join("\n"),
    );
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  parseCliArgs,
  runBundleOnce,
  runProtectBundle,
  runExportWindows,
  scanProjectTsBehaviours,
  syncBinariesAndEditor,
  writeVscodeDebugLaunchConfig,
};
