#!/usr/bin/env node
"use strict";

// 组装并端到端实机核验官方原版 Godot 4.6.2 公开 GDExtension 全平台（Windows / Android / Web / 微信小游戏 / 抖音小游戏）独立开发与一键导出套件。
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const writeCurrentV8Sdk = require(path.join(root, "tests/helpers/v8-current-sdk.cjs"));
const {
  androidV8RuntimeArtifactDefinition,
  androidV8RuntimeBuildInputPaths,
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require(path.join(root, "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"));
const { inspectCurrentValidationHost } = require(path.join(root, "tests/helpers/v8-validation-host.cjs"));
const { inspectOfficialWindowsTemplate } = require("../windows-v8-public-gdextension/verify-official-template.cjs");

const slash = value => value.replace(/\\/g, "/");
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
const writeText = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
};
const writeJson = (file, value) => writeText(file, `${JSON.stringify(value, null, 2)}\n`);

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    assert.equal(entry.isSymbolicLink(), false, `套件目录不允许符号链接：${full}`);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

const sdkModules = [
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
];

function buildKitLocalFreshnessShimSource() {
  return `"use strict";
// 独立套件内预编译原生产物 SHA256 与来源元数据核验器（无需仓库 C++ 源码目录）。
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertNativeRuntimeArtifactFresh({ root, artifactPath, artifactLabel, requireProvenance = true }) {
  const base = root ? path.resolve(root) : process.cwd();
  const resolved = path.resolve(base, artifactPath);
  const label = String(artifactLabel || path.basename(resolved));
  if (!fs.existsSync(resolved)) {
    throw new Error("缺少预编译原生运行时产物：" + label + " (" + resolved + ")");
  }
  const actualSha = sha256File(resolved);
  const provPath = resolved + ".provenance.json";
  let provenance = null;
  if (requireProvenance || fs.existsSync(provPath)) {
    if (!fs.existsSync(provPath)) {
      throw new Error("缺少预编译产物来源证明文件：" + provPath);
    }
    provenance = JSON.parse(fs.readFileSync(provPath, "utf8"));
    if (provenance.artifactSha256 !== actualSha) {
      throw new Error("预编译产物哈希与来源证明不匹配：" + label);
    }
  }
  return {
    fresh: true,
    provenanceValid: Boolean(provenance),
    artifactPath: resolved,
    artifactSha256: actualSha,
    provenance,
  };
}

function assertArtifactsIdentical({ sourcePath, artifactPath, artifactLabel }) {
  const src = path.resolve(sourcePath);
  const dst = path.resolve(artifactPath);
  const label = String(artifactLabel || path.basename(dst));
  if (!fs.existsSync(src)) throw new Error("缺少源运行时产物：" + src);
  if (!fs.existsSync(dst)) throw new Error("缺少导出运行时产物：" + dst);
  if (sha256File(src) !== sha256File(dst)) {
    throw new Error("导出产物与套件源产物字节哈希不一致：" + label);
  }
}

module.exports = {
  assertArtifactsIdentical,
  assertNativeRuntimeArtifactFresh,
  sha256File,
};
`;
}

function buildCrossPlatformCliSource() {
  return `#!/usr/bin/env node
"use strict";

// GodotTSX 官方原版 Godot 4.6.2 公开 GDExtension 全平台独立开发与一键多端导出 CLI
// 支持目标：windows | android | web | wechat | douyin | all
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");

const kit = __dirname;
const slash = value => value.replace(/\\\\/g, "/");
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const writeText = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
};
const writeJson = (file, value) => writeText(file, JSON.stringify(value, null, 2) + "\\n");

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const file = path.join(dir, item.name);
    if (item.isSymbolicLink()) throw new Error("不接受符号链接：" + file);
    return item.isDirectory() ? files(file) : [file];
  });
}

function inside(parent, target) {
  const relative = path.relative(parent, target);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("目标必须在受控目录内：" + target);
  }
  return target;
}

function verify(all = false) {
  const manifest = readJson(path.join(kit, "kit-manifest.json"));
  for (const item of manifest.files) {
    if (all || item.path.startsWith("bin/") || item.path.startsWith("sdk/runtime/")) {
      const file = inside(kit, path.resolve(kit, item.path));
      if (sha(file) !== item.sha256) {
        throw new Error("开发套件文件完整性校验失败：" + item.path);
      }
    }
  }
  return manifest;
}

function requireProject(project) {
  const marker = path.join(project, "godottsx.project.json");
  if (!fs.existsSync(marker)) {
    throw new Error("不是有效的 GodotTSX 工程目录（缺少 godottsx.project.json）：" + project);
  }
  const meta = readJson(marker);
  if (meta.schema !== "godottsx-cross-platform-project-v1" && meta.schema !== "godottsx-windows-v8-project-v1") {
    throw new Error("不支持的工程配置 schema：" + meta.schema);
  }
  return meta;
}

function normalizeProfile(rawProfile, fallback = "speed") {
  const profile = String(rawProfile || fallback).trim().toLowerCase();
  if (profile !== "speed" && profile !== "compact") {
    throw new Error("无效的绑定模式：" + profile + "（仅支持 speed 或 compact）");
  }
  return profile;
}

function parseOption(args, flag) {
  const eqPrefix = flag + "=";
  const copy = [...args];
  for (let i = 0; i < copy.length; i += 1) {
    if (copy[i] === flag) {
      if (!copy[i + 1]) throw new Error(flag + " 需要参数值");
      const val = copy[i + 1];
      copy.splice(i, 2);
      return { value: val, rest: copy };
    }
    if (copy[i].startsWith(eqPrefix)) {
      const val = copy[i].slice(eqPrefix.length);
      copy.splice(i, 1);
      return { value: val, rest: copy };
    }
  }
  return { value: "", rest: copy };
}

function resolveGodotBinary(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.GODOT_BIN,
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    "D:\\\\soft\\\\Godot_v4.6.2\\\\Godot_v4.6.2-stable_win64.exe",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  throw new Error("请通过 --godot <Godot_v4.6.2-stable_win64.exe> 或环境变量 GODOT_BIN 指定官方 Godot 4.6.2 可执行文件。");
}

function resolveTemplatesRoot(explicitDir) {
  const candidates = [
    explicitDir,
    process.env.GODOT_EXPORT_TEMPLATES_DIR,
    process.env.APPDATA ? path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable") : "",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  throw new Error("未找到官方 Godot 4.6.2.stable 导出模板目录，请在编辑器安装导出模板或设置 GODOT_EXPORT_TEMPLATES_DIR。");
}

function resolveWindowsExportTemplate(explicitTemplate) {
  if (explicitTemplate && fs.existsSync(explicitTemplate)) return path.resolve(explicitTemplate);
  if (process.env.GODOT_EXPORT_TEMPLATE && fs.existsSync(process.env.GODOT_EXPORT_TEMPLATE)) {
    return path.resolve(process.env.GODOT_EXPORT_TEMPLATE);
  }
  const tplDir = resolveTemplatesRoot("");
  const exe = path.join(tplDir, "windows_release_x86_64.exe");
  if (!fs.existsSync(exe)) throw new Error("导出模板目录缺少 windows_release_x86_64.exe：" + exe);
  return exe;
}

function resolveAndroidSdk(explicitSdk) {
  const candidates = [
    explicitSdk,
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\\\soft\\\\androidSDK",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android/Sdk") : "",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "platform-tools"))) return path.resolve(candidate);
  }
  throw new Error("未找到 Android SDK，请通过 --android-sdk 或环境变量 ANDROID_HOME 指定。");
}

function resolveJavaHome(explicitJava) {
  const candidates = [
    explicitJava,
    process.env.JAVA_HOME,
    process.env.JAVA17_HOME,
    "D:\\\\soft\\\\java17",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "bin/java.exe")) || fs.existsSync(path.join(candidate, "bin/java"))) {
      return path.resolve(candidate);
    }
  }
  throw new Error("未找到 JDK 17，请通过 --java-home 或环境变量 JAVA_HOME 指定。");
}

function resolveDebugKeystore(explicitKeystore) {
  const candidates = [
    explicitKeystore,
    process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PATH,
    process.env.APPDATA ? path.join(process.env.APPDATA, "Godot/keystores/debug.keystore") : "",
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, ".android/debug.keystore") : "",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  throw new Error("未找到 Android 签名 keystore，请通过 --keystore 指定。");
}

function stageProjectBinaries(project, profile) {
  const winDst = path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  const arm64Dst = path.join(project, "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so");
  const x64Dst = path.join(project, "addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so");
  const webDst = path.join(project, "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm");
  for (const dst of [winDst, arm64Dst, x64Dst, webDst]) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
  }
  fs.copyFileSync(path.join(kit, "bin/windows", profile, "godottsx_runtime.dll"), winDst);
  fs.copyFileSync(path.join(kit, "provenance/windows-" + profile + ".json"), winDst + ".provenance.json");
  fs.copyFileSync(path.join(kit, "bin/android", profile, "arm64/libgodottsx_runtime.so"), arm64Dst);
  fs.copyFileSync(path.join(kit, "provenance/android-" + profile + "-arm64.json"), arm64Dst + ".provenance.json");
  fs.copyFileSync(path.join(kit, "bin/android", profile, "x86_64/libgodottsx_runtime.so"), x64Dst);
  fs.copyFileSync(path.join(kit, "provenance/android-" + profile + "-x86_64.json"), x64Dst + ".provenance.json");
  fs.copyFileSync(path.join(kit, "bin/web/release/godottsx_runtime.wasm"), webDst);
  fs.copyFileSync(path.join(kit, "provenance/web-release.json"), webDst + ".provenance.json");

  const webTplDst = path.join(project, "export_templates/web_dlink_nothreads_release.zip");
  fs.mkdirSync(path.dirname(webTplDst), { recursive: true });
  fs.copyFileSync(path.join(kit, "bin/templates/web_dlink_nothreads_release.zip"), webTplDst);
  const webStaticTplSrc = path.join(kit, "bin/templates/web_nothreads_release.zip");
  if (fs.existsSync(webStaticTplSrc)) {
    fs.copyFileSync(webStaticTplSrc, path.join(project, "export_templates/web_nothreads_release.zip"));
  }
  writeText(path.join(project, "export_templates/.gdignore"), "\\n");
}

function explicitMappings(map, moduleName, sourceRelative) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let source = 0, originalLine = 0, originalColumn = 0;
  const result = [];
  for (const [line, text] of String(map.mappings || "").split(";").entries()) {
    let generatedColumn = 0;
    for (const segment of text.split(",").filter(Boolean)) {
      const values = [];
      let value = 0, shift = 0;
      for (const char of segment) {
        const digit = alphabet.indexOf(char);
        if (digit < 0 || shift > 30) throw new Error("非法 source map VLQ");
        value += (digit & 31) * (2 ** shift);
        if (digit & 32) shift += 5;
        else {
          values.push(value & 1 ? -Math.floor(value / 2) : Math.floor(value / 2));
          value = 0;
          shift = 0;
        }
      }
      if (shift || !values.length) throw new Error("截断的 source map VLQ");
      generatedColumn += values[0];
      if (values.length < 4) continue;
      source += values[1];
      originalLine += values[2];
      originalColumn += values[3];
      if (source !== 0) throw new Error("每个业务模块必须映射到自身的 TS 源文件");
      result.push({
        generatedLine: line + 3,
        generatedColumn: generatedColumn + 1,
        source: "res://" + sourceRelative,
        sourceLine: originalLine + 1,
        sourceColumn: originalColumn + 1,
      });
    }
  }
  return { ...map, file: moduleName, x_godottsxLineMappings: result };
}

function create(project, rawArgs = []) {
  verify(true);
  const profOpt = parseOption(rawArgs, "--profile");
  const profile = normalizeProfile(profOpt.value, "speed");
  if (fs.existsSync(project)) throw new Error("拒绝覆盖已有目录：" + project);
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(kit, "starter"), project, { recursive: true });
  stageProjectBinaries(project, profile);

  const projectSlug = path.basename(project).replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "godottsx-game";
  const projectId = projectSlug.length >= 3 ? projectSlug : (projectSlug + "-app");
  writeJson(path.join(project, "godottsx.project.json"), {
    schema: "godottsx-cross-platform-project-v1",
    projectId,
    bindingProfile: profile,
    typedHostMode: "public-gdextension",
    targets: ["windows", "android", "web", "wechat", "douyin"],
  });
  writeJson(path.join(project, "godottsx.minigame.json"), {
    schemaVersion: 1,
    projectId,
    projectName: projectId,
    profileName: "default",
    displayName: projectId,
    mainScene: "res://main.tscn",
    commercialProbe: {
      probeId: projectId + "-primary-action",
      event: "player-ready",
      handler: "Player.start",
      targetType: "Player",
      expectedResult: "ok",
    },
    resourceSourceDir: "bundle",
    webBuildDir: "build/web",
    scriptSlotScenes: ["res://main.tscn"],
    commercialRequiredScripts: [],
    platforms: {
      wechat: {
        appId: "touristappid",
        outputDir: "build/wechatgame",
        orientation: "landscape",
      },
      douyin: {
        appId: "tt0000000000000000",
        outputDir: "build/douyingame",
        orientation: "landscape",
      },
    },
  });

  const relTypes = slash(path.relative(project, path.join(kit, "sdk/types/index.d.ts")));
  const relCli = slash(path.relative(project, path.join(kit, "cli.cjs")));
  writeJson(path.join(project, "tsconfig.json"), {
    compilerOptions: {
      target: "ES2020",
      module: "CommonJS",
      moduleResolution: "Node",
      strict: true,
      skipLibCheck: true,
      sourceMap: true,
      inlineSources: true,
      rootDir: "./src",
      outDir: "./bundle",
      baseUrl: ".",
      paths: {
        "godottsx/godot": [relTypes],
      },
    },
    include: ["src/**/*.ts"],
  });

  writeJson(path.join(project, ".vscode/tasks.json"), {
    version: "2.0.0",
    tasks: [
      {
        label: "GodotTSX: Build TypeScript Bundle",
        type: "shell",
        command: "node",
        args: [relCli, "build", "."],
        group: { kind: "build", isDefault: true },
        problemMatcher: "$tsc",
      },
      {
        label: "GodotTSX: Watch & Auto Hot-Reload (Dev)",
        type: "shell",
        command: "node",
        args: [relCli, "dev", "."],
        isBackground: true,
        problemMatcher: [],
      },
      {
        label: "GodotTSX: Export All Platforms (Win/Android/Web/WeChat/Douyin)",
        type: "shell",
        command: "node",
        args: [relCli, "export", ".", "--target", "all", "--out", "./dist"],
        problemMatcher: [],
      },
    ],
  });

  writeJson(path.join(project, ".vscode/launch.json"), {
    version: "0.2.0",
    configurations: [
      {
        name: "Attach GodotTSX V8 Inspector",
        type: "node",
        request: "attach",
        port: 9229,
        address: "127.0.0.1",
        localRoot: "\${workspaceFolder}/src",
        remoteRoot: "res://src",
        sourceMaps: true,
      },
    ],
  });

  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  writeText(path.join(project, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/runtime.gdextension\\n");
  writeText(path.join(project, ".godot/.gdignore"), "");
  writeText(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\\n");
  build(project, ["--profile", profile]);
  console.log("跨端工程已创建并完成初始 TS 构建：" + project + " (profile=" + profile + ")");
}

function build(project, rawArgs = []) {
  const projMeta = requireProject(project);
  verify(false);
  const profOpt = parseOption(rawArgs, "--profile");
  const profile = normalizeProfile(profOpt.value, projMeta.bindingProfile || "speed");
  const ts = require(path.join(kit, "node_modules/typescript"));
  const sourceRoot = path.join(project, "src");
  const roots = files(sourceRoot).filter(file => file.endsWith(".ts")).sort();
  const options = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    strict: true,
    skipLibCheck: true,
    noEmitOnError: true,
    sourceMap: true,
    inlineSources: true,
    rootDir: sourceRoot,
    outDir: path.join(project, "bundle"),
    lib: ["lib.es2020.d.ts"],
    baseUrl: kit,
    paths: { "godottsx/godot": ["sdk/types/index.d.ts"] },
  };
  const program = ts.createProgram(roots, options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.some(item => item.category === ts.DiagnosticCategory.Error)) {
    const format = { getCurrentDirectory: () => project, getCanonicalFileName: file => file, getNewLine: () => "\\n" };
    throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, format));
  }
  const emitted = new Map();
  const emit = program.emit(undefined, (file, content) => emitted.set(file, content));
  if (emit.emitSkipped) throw new Error("TS 编译被拒绝，已保留原 bundle");

  const stage = path.join(project, ".godottsx", "stage-" + process.pid + "-" + crypto.randomUUID());
  fs.mkdirSync(stage, { recursive: true });
  fs.cpSync(path.join(kit, "sdk/runtime", profile), stage, { recursive: true });

  const sourceMaps = [];
  for (const [file, text] of emitted) {
    const relative = slash(path.relative(options.outDir, file));
    const target = inside(stage, path.resolve(stage, relative));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (relative.endsWith(".js.map")) {
      const js = relative.slice(0, -4);
      const source = "src/" + js.slice(0, -3) + ".ts";
      writeJson(target, explicitMappings(JSON.parse(text), js, source));
      sourceMaps.push(relative);
    } else {
      fs.writeFileSync(target, text, "utf8");
    }
  }

  const modules = files(stage).filter(file => file.endsWith(".js")).map(file => slash(path.relative(stage, file))).sort();
  if (!modules.includes("entry.js")) throw new Error("src/entry.ts 未生成 entry.js");
  if (!fs.existsSync(path.join(stage, "entry.mjs.js"))) {
    fs.copyFileSync(path.join(stage, "entry.js"), path.join(stage, "entry.mjs.js"));
    modules.push("entry.mjs.js");
    modules.sort();
  }
  const scripts = [];
  for (const file of roots) {
    const text = fs.readFileSync(file, "utf8");
    const m = text.match(/@gdclass\\s*\\(\\s*\\{[^}]*\\bname\\s*:\\s*["']([A-Za-z_$][\\w$]*)["']/);
    const cls = m?.[1] || text.match(/export\\s+(?:default\\s+)?class\\s+([A-Za-z_$][\\w$]*)/)?.[1];
    if (cls) scripts.push({ className: cls, source: "res://" + slash(path.relative(project, file)) });
  }
  writeJson(path.join(stage, "godottsx.bundle.json"), {
    name: path.basename(project),
    entry: "entry.js",
    moduleFormat: "commonjs",
    modules,
    sourceMaps: sourceMaps.sort(),
    scripts,
    runtimeContract: "godottsx-jsenv-v1",
    supportedBackends: ["v8"],
    businessLogicOwner: "typescript",
    platforms: ["windows", "android", "web", "wechat", "douyin"],
  });

  const bundle = path.join(project, "bundle");
  const old = path.join(project, ".godottsx", "previous-" + crypto.randomUUID());
  if (fs.existsSync(bundle)) fs.renameSync(bundle, old);
  try {
    fs.renameSync(stage, bundle);
  } catch (error) {
    if (fs.existsSync(old)) fs.renameSync(old, bundle);
    throw error;
  }
  if (fs.existsSync(old)) {
    inside(path.join(project, ".godottsx"), old);
    fs.rmSync(old, { recursive: true, force: true });
  }
  writeJson(path.join(project, ".godottsx/built.json"), {
    buildId: crypto.randomUUID(),
    builtAt: new Date().toISOString(),
    bindingProfile: profile,
    entry: "entry.js",
  });
  console.log("TS 构建通过：" + roots.length + " 个源文件，" + modules.length + " 个运行模块 (profile=" + profile + ")");
}

function launchGodot(project, godotBin, extraArgs = [], sync = true, customEnv = {}) {
  requireProject(project);
  verify(false);
  const binary = resolveGodotBinary(godotBin);
  const args = ["--path", project, ...extraArgs];
  const mergedEnv = { ...process.env, ...customEnv };
  if (!sync) return cp.spawn(binary, args, { cwd: project, env: mergedEnv, windowsHide: false, stdio: "inherit" });
  const res = cp.spawnSync(binary, args, { cwd: project, env: mergedEnv, windowsHide: true, stdio: "inherit", timeout: 240000 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error("Godot 退出码：" + res.status);
}

function sourceDigest(project) {
  const hash = crypto.createHash("sha256");
  for (const file of files(path.join(project, "src")).filter(f => f.endsWith(".ts")).sort()) {
    hash.update(file).update(fs.readFileSync(file));
  }
  return hash.digest("hex");
}

function dev(project, rawArgs) {
  const parsed = parseOption(rawArgs, "--godot");
  build(project, parsed.rest);
  const watchOnly = parsed.rest.includes("--watch-only");
  const forwardArgs = parsed.rest.filter(a => a !== "--watch-only" && a !== "--profile" && a !== "speed" && a !== "compact");
  const child = watchOnly ? null : launchGodot(project, parsed.value, forwardArgs, false);
  let previous = sourceDigest(project);
  let building = false;
  console.log("已启动 TS 增量监听（修改 src/**/*.ts 保存后自动构建并触发运行期 reload_bundle）...");
  const timer = setInterval(() => {
    const current = sourceDigest(project);
    if (building || current === previous) return;
    building = true;
    previous = current;
    try {
      build(project);
    } catch (error) {
      console.error("[GodotTSX Watch] TS 编译错误（已拦截提交，运行中游戏不受影响）：\\n" + String(error.message || error));
    } finally {
      building = false;
    }
  }, 350);
  if (child) {
    child.on("exit", code => { clearInterval(timer); process.exitCode = code || 0; });
    process.on("SIGINT", () => child.kill());
  } else {
    process.on("SIGINT", () => { clearInterval(timer); process.exit(0); });
  }
}

function projectResources(project) {
  const excluded = new Set([".git", ".godottsx", "node_modules", "build", "dist", ".vscode", "export_templates"]);
  const result = [];
  const visit = directory => {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name);
      const relative = slash(path.relative(project, file));
      const first = relative.split("/")[0];
      if (excluded.has(first)) continue;
      if (first === ".godot" && relative !== ".godot" && relative !== ".godot/imported" &&
          !relative.startsWith(".godot/imported/") &&
          ![".godot/extension_list.cfg", ".godot/global_script_class_cache.cfg", ".godot/uid_cache.bin"].includes(relative)) {
        continue;
      }
      if (item.isSymbolicLink()) throw new Error("导出资源不能包含符号链接：" + file);
      if (item.isDirectory()) { visit(file); continue; }
      if (/\\.(?:dll|lib|pdb|obj|exp|so|dylib|wasm)$/i.test(item.name)) continue;
      if (item.name.endsWith(".provenance.json")) continue;
      if (["godottsx.project.json", "godottsx.minigame.json", "package.json", "package-lock.json", "tsconfig.json", "export_presets.cfg"].includes(relative)) continue;
      result.push(file);
    }
  };
  visit(project);
  return result.sort();
}

function ensureIsolatedGodotUserHome(project, options = {}) {
  const appDataRoot = path.join(project, ".godottsx", "godot-export-appdata");
  const godotDir = path.join(appDataRoot, "Godot");
  fs.rmSync(appDataRoot, { recursive: true, force: true });
  fs.mkdirSync(godotDir, { recursive: true });
  const srcTemplatesRoot = path.dirname(resolveTemplatesRoot(""));
  fs.symlinkSync(srcTemplatesRoot, path.join(godotDir, "export_templates"), "junction");

  const lines = [
    '[gd_resource type="EditorSettings" format=3]',
    "",
    "[resource]",
    "_export_template_download_directory = " + JSON.stringify(godotDir),
  ];
  if (options.keystore) {
    lines.push("export/android/debug_keystore = " + JSON.stringify(options.keystore));
    lines.push('export/android/debug_keystore_pass = "android"');
  }
  if (options.javaHome) {
    lines.push("export/android/java_sdk_path = " + JSON.stringify(options.javaHome));
  }
  if (options.androidSdk) {
    lines.push("export/android/android_sdk_path = " + JSON.stringify(options.androidSdk));
  }
  lines.push("");
  writeText(path.join(godotDir, "editor_settings-4.6.tres"), lines.join("\\n"));
  return appDataRoot;
}

function exportWindowsTarget({ project, output, profile, godotBin, templateExe }) {
  fs.mkdirSync(output, { recursive: true });
  const included = projectResources(project).map(file => ({
    source: file,
    resource: "res://" + slash(path.relative(project, file)),
  }));
  const metadata = path.join(project, ".godottsx/export-files.json");
  writeJson(metadata, { output: path.join(output, "Game.pck"), files: included });
  launchGodot(project, godotBin, ["--headless", "--script", path.join(kit, "pack.gd"), "--", metadata], true);

  fs.copyFileSync(templateExe, path.join(output, "Game.exe"));
  const dll = path.join(output, "godottsx_runtime.dll");
  fs.copyFileSync(path.join(kit, "bin/windows", profile, "godottsx_runtime.dll"), dll);
  fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
  writeJson(path.join(output, "distribution.json"), {
    schema: "godottsx-public-gdextension-distribution-v2",
    platform: "windows-x86_64",
    bindingProfile: profile,
    templateSha256: sha(path.join(output, "Game.exe")),
    runtimePath: "godottsx_runtime.dll",
    runtimeSha256: sha(dll),
    pckSha256: sha(path.join(output, "Game.pck")),
    nodeRequiredAtRuntime: false,
    engineRebuilt: false,
  });
  console.log("Windows 独立分发包已生成：" + output);
}

function exportAndroidTarget({ project, output, profile, godotBin, androidSdk, javaHome, keystore, packageName }) {
  fs.mkdirSync(output, { recursive: true });
  const appName = path.basename(project).replace(/[^A-Za-z0-9_-]/g, "") || "GodotTSXGame";
  const pkgId = packageName || ("org.godotengine.godottsx." + appName.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const apkPath = path.join(output, appName + ".apk");
  const appDataRoot = ensureIsolatedGodotUserHome(project, { androidSdk, javaHome, keystore });
  const presetPath = path.join(project, "export_presets.cfg");
  const originalPresets = fs.existsSync(presetPath) ? fs.readFileSync(presetPath, "utf8") : null;

  try {
    writeText(presetPath, [
      "[preset.0]",
      'name="Android V8 Universal"',
      'platform="Android"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter="*.js, *.json, *.mjs, *.ts, *.gd"',
      'exclude_filter="addons/godottsx_runtime/bin/**,build/**,.godottsx/**,.vscode/**,export_templates/**"',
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
      "architectures/arm64-v8a=true",
      "architectures/x86=false",
      "architectures/x86_64=true",
      "keystore/debug=" + JSON.stringify(keystore),
      'keystore/debug_user="androiddebugkey"',
      'keystore/debug_password="android"',
      "keystore/release=" + JSON.stringify(keystore),
      'keystore/release_user="androiddebugkey"',
      'keystore/release_password="android"',
      "version/code=1",
      'version/name="1.0.0"',
      "package/unique_name=" + JSON.stringify(pkgId),
      "package/name=" + JSON.stringify(appName),
      "package/signed=true",
      "package/show_in_app_library=true",
      "",
    ].join("\\n"));

    launchGodot(
      project,
      godotBin,
      ["--headless", "--export-release", "Android V8 Universal", apkPath],
      true,
      {
        APPDATA: appDataRoot,
        JAVA_HOME: javaHome,
        ANDROID_HOME: androidSdk,
        ANDROID_SDK_ROOT: androidSdk,
        GODOT_ANDROID_KEYSTORE_RELEASE_PATH: keystore,
        GODOT_ANDROID_KEYSTORE_RELEASE_USER: "androiddebugkey",
        GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: "android",
      },
    );
    fs.rmSync(apkPath + ".idsig", { force: true });
    fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
    writeJson(path.join(output, "distribution.json"), {
      schema: "godottsx-public-gdextension-distribution-v2",
      platform: "android-universal",
      architectures: ["arm64-v8a", "x86_64"],
      bindingProfile: profile,
      packageName: pkgId,
      apkFile: path.basename(apkPath),
      apkBytes: fs.statSync(apkPath).size,
      apkSha256: sha(apkPath),
      arm64RuntimeSha256: sha(path.join(kit, "bin/android", profile, "arm64/libgodottsx_runtime.so")),
      x86_64RuntimeSha256: sha(path.join(kit, "bin/android", profile, "x86_64/libgodottsx_runtime.so")),
      pageAlignmentMinimumBytes: 16384,
      engineRebuilt: false,
    });
    console.log("Android 双架构签名 APK 已生成：" + apkPath);
  } finally {
    if (originalPresets === null) fs.rmSync(presetPath, { force: true });
    else writeText(presetPath, originalPresets);
    fs.rmSync(appDataRoot, { recursive: true, force: true });
  }
}

function buildProjectWebStage({ project, godotBin }) {
  const buildRoot = path.join(project, "build");
  const webBuildDir = path.join(buildRoot, "web");
  fs.mkdirSync(buildRoot, { recursive: true });
  writeText(path.join(buildRoot, ".gdignore"), "\\n");
  fs.rmSync(webBuildDir, { recursive: true, force: true });
  fs.mkdirSync(webBuildDir, { recursive: true });

  const appDataRoot = ensureIsolatedGodotUserHome(project, {});
  const presetPath = path.join(project, "export_presets.cfg");
  const originalPresets = fs.existsSync(presetPath) ? fs.readFileSync(presetPath, "utf8") : null;
  const miniGameConfigPath = path.join(project, "godottsx.minigame.json");
  const miniGameConfig = readJson(miniGameConfigPath);

  try {
    writeText(presetPath, [
      "[preset.0]",
      'name="Web"',
      'platform="Web"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter=""',
      'exclude_filter="build/**,.godottsx/**,.vscode/**,export_templates/**,addons/godottsx_runtime/bin/**,bundle/**/*.js,bundle/**/*.map"',
      'export_path="build/web/index.html"',
      'encryption_include_filters=""',
      'encryption_exclude_filters=""',
      "encrypt_pck=false",
      "encrypt_directory=false",
      "",
      "[preset.0.options]",
      'custom_template/debug=""',
      'custom_template/release="res://export_templates/web_nothreads_release.zip"',
      "variant/extensions_support=false",
      "variant/thread_support=false",
      "vram_texture_compression/for_desktop=true",
      "vram_texture_compression/for_mobile=false",
      "html/export_icon=true",
      'html/custom_html_shell=""',
      'html/head_include=""',
      "html/canvas_resize_policy=2",
      "html/focus_canvas_on_start=true",
      "html/experimental_virtual_keyboard=false",
      "progressive_web_app/enabled=false",
      "",
    ].join("\\n"));

    launchGodot(
      project,
      godotBin,
      ["--headless", "--export-release", "Web", path.join(webBuildDir, "index.html")],
      true,
      { APPDATA: appDataRoot },
    );

    for (const reqFile of ["index.html", "index.js", "index.wasm", "index.pck"]) {
      const full = path.join(webBuildDir, reqFile);
      if (!fs.existsSync(full) || fs.statSync(full).size <= 0) {
        throw new Error("Godot Web 导出缺少必需文件：" + full);
      }
    }
    writeJson(path.join(webBuildDir, "godottsx.web-export.json"), {
      generatedBy: "godottsx-cross-platform-kit/cli.cjs",
      exportedAt: new Date().toISOString(),
      projectId: miniGameConfig.projectId,
      projectConfigSha256: sha(miniGameConfigPath),
      profile: miniGameConfig.profileName || "default",
      mainScene: miniGameConfig.mainScene || "res://main.tscn",
      godot: String(resolveGodotBinary(godotBin)),
      wasmMode: "static-single-wasm",
      template: {
        kind: "web_minigame",
        godotVersion: "4.6.2",
        rendererProfile: "gl_compatibility_minigame",
      },
    });
    return webBuildDir;
  } finally {
    if (originalPresets === null) fs.rmSync(presetPath, { force: true });
    else writeText(presetPath, originalPresets);
    fs.rmSync(appDataRoot, { recursive: true, force: true });
  }
}

function exportWebTarget({ project, output, godotBin }) {
  const webBuildDir = buildProjectWebStage({ project, godotBin });
  fs.mkdirSync(output, { recursive: true });
  fs.cpSync(webBuildDir, output, { recursive: true });
  fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
  const isStaticSingleWasm = !fs.existsSync(path.join(output, "godottsx_runtime.wasm"));
  writeJson(path.join(output, "distribution.json"), {
    schema: "godottsx-public-gdextension-distribution-v2",
    platform: "web-wasm32",
    wasmMode: isStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
    runtimePath: isStaticSingleWasm ? "index.wasm" : "godottsx_runtime.wasm",
    runtimeSha256: sha(path.join(output, isStaticSingleWasm ? "index.wasm" : "godottsx_runtime.wasm")),
    pckSha256: sha(path.join(output, "index.pck")),
    engineRebuilt: isStaticSingleWasm,
  });
  console.log("Web WASM 独立分发包已生成：" + output);
}

function exportMiniGameTarget({ project, platform, output, godotBin, appIdOverride, remoteAssetBaseUrl }) {
  const kitManifest = readJson(path.join(kit, "kit-manifest.json"));
  const webBuildDir = path.join(project, "build/web");
  const miniGameConfigPath = path.join(project, "godottsx.minigame.json");
  const needWebStage =
    !fs.existsSync(path.join(webBuildDir, "godottsx.web-export.json")) ||
    readJson(path.join(webBuildDir, "godottsx.web-export.json")).projectConfigSha256 !== sha(miniGameConfigPath);
  if (needWebStage) {
    buildProjectWebStage({ project, godotBin });
  }

  const stageOutRel = "build/.kit-export-" + platform + "-" + process.pid;
  const stageOutAbs = path.join(project, stageOutRel);
  fs.rmSync(stageOutAbs, { recursive: true, force: true });

  const scriptRel = platform === "wechat"
    ? "tools/package-wechat-minigame/package-wechat-minigame.cjs"
    : "tools/package-douyin-minigame/package-douyin-minigame.cjs";
  const env = {
    ...process.env,
    GODOTTSX_SOURCE_COMMIT: kitManifest.sourceCommit,
    GODOTTSX_GODOT_PROJECT_PATH: project,
    GODOTTSX_MINIGAME_CONFIG: miniGameConfigPath,
    GODOTTSX_MINIGAME_OUTPUT_DIR: stageOutRel,
  };
  if (platform === "wechat") {
    if (appIdOverride) env.WECHAT_MINIGAME_APPID = appIdOverride;
    if (remoteAssetBaseUrl) {
      env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL = remoteAssetBaseUrl;
      env.WECHAT_MINIGAME_REMOTE_WASM = "1";
    } else {
      delete env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL;
      delete env.WECHAT_MINIGAME_REMOTE_WASM;
    }
  } else if (appIdOverride) {
    env.DOUYIN_MINIGAME_APPID = appIdOverride;
  }

  try {
    const res = cp.spawnSync(process.execPath, [path.join(kit, scriptRel)], {
      cwd: kit,
      env,
      windowsHide: true,
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error((platform === "wechat" ? "微信" : "抖音") + "小游戏打包失败（退出码 " + res.status + "）");
    }
    fs.mkdirSync(output, { recursive: true });
    fs.cpSync(stageOutAbs, output, { recursive: true });
    fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
    console.log((platform === "wechat" ? "微信小游戏" : "抖音小游戏") + "独立分发包已生成：" + output);
  } finally {
    fs.rmSync(stageOutAbs, { recursive: true, force: true });
  }
}

function exportProject(project, rawArgs) {
  const projMeta = requireProject(project);
  let rest = rawArgs;
  const targetOpt = parseOption(rest, "--target"); rest = targetOpt.rest;
  const outOpt = parseOption(rest, "--out"); rest = outOpt.rest;
  const profOpt = parseOption(rest, "--profile"); rest = profOpt.rest;
  const godotOpt = parseOption(rest, "--godot"); rest = godotOpt.rest;
  const tplOpt = parseOption(rest, "--template"); rest = tplOpt.rest;
  const sdkOpt = parseOption(rest, "--android-sdk"); rest = sdkOpt.rest;
  const javaOpt = parseOption(rest, "--java-home"); rest = javaOpt.rest;
  const ksOpt = parseOption(rest, "--keystore"); rest = ksOpt.rest;
  const pkgOpt = parseOption(rest, "--package-name"); rest = pkgOpt.rest;
  const wxAppOpt = parseOption(rest, "--wechat-appid"); rest = wxAppOpt.rest;
  const dyAppOpt = parseOption(rest, "--douyin-appid"); rest = dyAppOpt.rest;
  const remoteOpt = parseOption(rest, "--remote-asset-base-url"); rest = remoteOpt.rest;

  if (!outOpt.value) throw new Error("export 需要 --out <新分发目录>");
  const target = String(targetOpt.value || "windows").trim().toLowerCase();
  const validTargets = new Set(["windows", "android", "web", "wechat", "douyin", "all"]);
  if (!validTargets.has(target)) {
    throw new Error("不支持的导出目标：" + target + "（可选：windows | android | web | wechat | douyin | all）");
  }

  const profile = normalizeProfile(profOpt.value, projMeta.bindingProfile || "speed");
  const output = path.resolve(outOpt.value);
  if (fs.existsSync(output)) throw new Error("拒绝覆盖已有分发目录：" + output);
  const contains = (parent, child) => {
    const relative = path.relative(parent, child);
    return !relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
  };
  if (contains(output, project) || contains(project, output)) {
    throw new Error("源工程与分发目录不能互相包含");
  }

  stageProjectBinaries(project, profile);
  build(project, ["--profile", profile]);
  const godotBin = resolveGodotBinary(godotOpt.value);

  const runOne = (singleTarget, targetOut) => {
    if (singleTarget === "windows") {
      exportWindowsTarget({
        project,
        output: targetOut,
        profile,
        godotBin,
        templateExe: resolveWindowsExportTemplate(tplOpt.value),
      });
    } else if (singleTarget === "android") {
      exportAndroidTarget({
        project,
        output: targetOut,
        profile,
        godotBin,
        androidSdk: resolveAndroidSdk(sdkOpt.value),
        javaHome: resolveJavaHome(javaOpt.value),
        keystore: resolveDebugKeystore(ksOpt.value),
        packageName: pkgOpt.value,
      });
    } else if (singleTarget === "web") {
      exportWebTarget({ project, output: targetOut, godotBin });
    } else if (singleTarget === "wechat") {
      exportMiniGameTarget({
        project,
        platform: "wechat",
        output: targetOut,
        godotBin,
        appIdOverride: wxAppOpt.value,
        remoteAssetBaseUrl: remoteOpt.value,
      });
    } else if (singleTarget === "douyin") {
      exportMiniGameTarget({
        project,
        platform: "douyin",
        output: targetOut,
        godotBin,
        appIdOverride: dyAppOpt.value,
        remoteAssetBaseUrl: remoteOpt.value,
      });
    }
  };

  if (target === "all") {
    fs.mkdirSync(output, { recursive: true });
    for (const sub of ["windows", "android", "web", "wechat", "douyin"]) {
      runOne(sub, path.join(output, sub));
    }
  } else {
    runOne(target, output);
  }
}

async function main(args) {
  const command = args.shift() || "help";
  if (command === "verify") {
    const manifest = verify(true);
    console.log(
      "全平台套件完整性 SHA256 核验通过（共 " +
        manifest.files.length +
        " 个文件，sourceFingerprint=" +
        manifest.sourceFingerprint.slice(0, 8) +
        "，支持导出目标=" +
        manifest.supportedExportTargets.join("/") +
        "）",
    );
    return;
  }
  const project = path.resolve(args.shift() || ".");
  if (command === "create") return create(project, args);
  if (command === "build") return build(project, args);
  if (command === "run") {
    const parsed = parseOption(args, "--godot");
    build(project);
    const child = launchGodot(project, parsed.value, parsed.rest, false);
    child.on("error", error => { console.error(error.message); process.exitCode = 1; });
    child.on("exit", code => { process.exitCode = code || 0; });
    process.on("SIGINT", () => child.kill());
    return;
  }
  if (command === "dev") return dev(project, args);
  if (command === "export") return exportProject(project, args);
  if (command !== "help") throw new Error("未知命令：" + command);
  console.log([
    "用法：",
    "  node cli.cjs verify",
    "  node cli.cjs create <新工程目录> [--profile speed|compact]",
    "  node cli.cjs build <工程目录> [--profile speed|compact]",
    "  node cli.cjs run <工程目录> [--godot <官方Godot路径>]",
    "  node cli.cjs dev <工程目录> [--godot <官方Godot路径>] [--watch-only]",
    "  node cli.cjs export <工程目录> --target windows|android|web|wechat|douyin|all --out <新分发目录> [--profile speed|compact]",
  ].join("\\n"));
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { explicitMappings, files, inside, projectResources };
`;
}

function buildStarterFiles(releaseShortSha, iconSvgText) {
  return {
    "icon.svg": iconSvgText,
    "project.godot": [
      "config_version=5",
      "",
      "[application]",
      'config/name="GodotTSX Cross-Platform Game"',
      'run/main_scene="res://main.tscn"',
      "run/flush_stdout_on_print=true",
      'config/features=PackedStringArray("4.6")',
      'config/icon="res://icon.svg"',
      "",
      "[display]",
      "window/size/viewport_width=960",
      "window/size/viewport_height=540",
      'window/stretch/mode="canvas_items"',
      'window/stretch/aspect="expand"',
      "",
      "[audio]",
      "general/default_playback_type.web=1",
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      'renderer/rendering_method.mobile="gl_compatibility"',
      "textures/vram_compression/import_etc2_astc=true",
      "lights_and_shadows/directional_shadow/size=1024",
      "anti_aliasing/quality/msaa_3d.web=0",
      "anti_aliasing/quality/msaa_3d.mobile=0",
      "limits/opengl/max_renderable_elements=256",
      "limits/opengl/max_renderable_lights=1",
      "limits/opengl/max_lights_per_object=1",
      "environment/defaults/default_clear_color=Color(0.06, 0.08, 0.11, 1)",
      "",
    ].join("\n"),
    "addons/godottsx_runtime/runtime.gdextension": [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.4"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'android.debug.arm64 = "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"',
      'android.release.arm64 = "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"',
      'android.debug.x86_64 = "res://addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so"',
      'android.release.x86_64 = "res://addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so"',
      'web.debug.wasm32.web_extensions = "res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm"',
      'web.release.wasm32.web_extensions = "res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm"',
      "",
    ].join("\n"),
    "addons/godottsx_runtime/native-runtime-selection.json": `${JSON.stringify({
      engine: "v8",
      typedHostMode: "public-gdextension",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    }, null, 2)}\n`,
    "main.tscn": [
      "[gd_scene load_steps=3 format=3]",
      "",
      '[ext_resource type="Script" path="res://src/Player.ts" id="1"]',
      '[ext_resource type="Script" path="res://shell/main.gd" id="2"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("2")',
      "",
      '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
      "",
      '[node name="Player" type="Node3D" parent="."]',
      'script = ExtResource("1")',
      "",
    ].join("\n"),
    "src/bootstrap.ts": [
      'import { createGlobalTypedBindingBridge, setGodotRuntimeBridge } from "godottsx/godot";',
      "",
      'if (typeof (globalThis as { __godottsxTypedGodot?: unknown }).__godottsxTypedGodot === "object") {',
      "  setGodotRuntimeBridge(createGlobalTypedBindingBridge());",
      "}",
      "",
    ].join("\n"),
    "src/Player.ts": [
      'import { Label, Node3D, Vector2, gdclass } from "godottsx/godot";',
      "",
      "interface Context {",
      "  object: Node3D;",
      "  delta?: number;",
      "}",
      "",
      '@gdclass({ name: "Player", base: "Node3D", runtime: "../GodotTSXRuntime" })',
      "export class Player {",
      "  private elapsed = 0;",
      `  private readonly message = "Hello TypeScript ${releaseShortSha}";`,
      "",
      "  start(context: Context) {",
      "    const label = new Label();",
      "    label.text = this.message;",
      "    label.position = new Vector2(24, 24);",
      "    context.object.addChild(label);",
      '    return { message: this.message, event: "start" };',
      "  }",
      "",
      "  update(context: Context) {",
      "    this.elapsed += context.delta || 0;",
      "    const label = context.object.getChild(0) as Label;",
      "    label.text = this.message;",
      "    label.position = new Vector2(24 + Math.sin(this.elapsed * 3.0) * 16, 24);",
      '    return { message: this.message, event: "update" };',
      "  }",
      "",
      "  dispose() {",
      "    // 子节点生命周期遵循 Godot 场景树所有权与 Arena 代际回收契约。",
      "  }",
      "}",
      "",
    ].join("\n"),
    "src/entry.ts": [
      'import "./bootstrap";',
      'import { Player } from "./Player";',
      "",
      "export { Player };",
      "(globalThis as unknown as { Player: typeof Player }).Player = Player;",
      "",
    ].join("\n"),
    "shell/main.gd": [
      "extends Node",
      "",
      'var _last_build := ""',
      "var _elapsed := 0.0",
      "var _frames := 0",
      "var _reload_count := 0",
      "var _workflow_ready_written := false",
      "var _debug_result: Dictionary = {}",
      "",
      "func _ready() -> void:",
      "\t_last_build = _build_record()",
      "\tvar health: Dictionary = $GodotTSXRuntime.get_runtime_health()",
      '\tprint("godottsx_ready:" + JSON.stringify({"initialized": health.get("initialized", false), "mode": health.get("engineTypedHost", {}).get("mode", "")}))',
      '\tif not health.get("initialized", false):',
      "\t\tget_tree().quit(1)",
      "\t\treturn",
      '\tif "--workflow-test" in OS.get_cmdline_user_args():',
      '\t\tvar bp_req := {"sourcePath": "res://src/Player.ts", "line": 27, "vmHookRequired": true}',
      "\t\tvar bp_set: Dictionary = $GodotTSXRuntime.set_debug_breakpoint(bp_req)",
      "\t\tvar bp_clear: Dictionary = $GodotTSXRuntime.clear_debug_breakpoint(bp_req)",
      "\t\t$GodotTSXRuntime.clear_debug_breakpoints()",
      '\t\t_debug_result = {"breakpointSetOk": bp_set.get("ok", false), "sourceMapReverseResolved": bp_set.get("breakpoint", {}).get("sourceMapReverseResolved", false), "generatedSourcePath": bp_set.get("breakpoint", {}).get("generatedSourcePath", ""), "generatedLine": bp_set.get("breakpoint", {}).get("generatedLine", 0), "breakpointCleared": bp_clear.get("existed", false)}',
      "",
      "func _build_record() -> String:",
      '\tif FileAccess.file_exists("res://.godottsx/built.json"):',
      '\t\treturn FileAccess.get_file_as_string("res://.godottsx/built.json")',
      '\treturn ""',
      "",
      "func _current_label_text() -> String:",
      "\tif $Player.get_child_count() >= 1:",
      "\t\treturn String(($Player.get_child(0) as Label).text)",
      '\treturn ""',
      "",
      "func _process(delta: float) -> void:",
      "\t_frames += 1",
      "\t_elapsed += delta",
      "\tif _elapsed >= 0.15:",
      "\t\t_elapsed = 0.0",
      "\t\tvar next := _build_record()",
      '\t\tif next != "" and next != _last_build:',
      "\t\t\t_last_build = next",
      "\t\t\tvar result: Dictionary = $GodotTSXRuntime.reload_bundle()",
      '\t\t\tif result.get("ok", false):',
      "\t\t\t\t_reload_count += 1",
      '\t\t\tprint("godottsx_reload:" + JSON.stringify({"ok": result.get("ok", false), "reloadCount": _reload_count}))',
      "",
      "\tvar user_args := OS.get_cmdline_user_args()",
      '\tif "--smoke" in user_args and _frames >= 10:',
      "\t\tvar snapshot: Dictionary = $GodotTSXRuntime.get_runtime_snapshot()",
      '\t\tprint("godottsx_smoke:" + JSON.stringify({"label": _current_label_text(), "scriptCount": snapshot.get("scriptRecords", {}).size(), "instanceCount": snapshot.get("instanceCount", 0), "diagnostics": $GodotTSXRuntime.get_recent_diagnostics()}))',
      "\t\tget_tree().quit(0)",
      "\t\treturn",
      "",
      '\tif "--workflow-test" in user_args:',
      "\t\tif _frames == 6 and not _workflow_ready_written:",
      "\t\t\t_workflow_ready_written = true",
      '\t\t\tvar ready_file := OS.get_environment("GODOTTSX_WORKFLOW_READY_FILE")',
      '\t\t\tif ready_file != "":',
      "\t\t\t\tvar f := FileAccess.open(ready_file, FileAccess.WRITE)",
      '\t\t\t\tf.store_string(JSON.stringify({"initialLabel": _current_label_text(), "playerInstanceId": $Player.get_instance_id()}))',
      "\t\t\t\tf.close()",
      "\t\tif _reload_count >= 1 and _frames >= 12:",
      "\t\t\tawait get_tree().process_frame",
      "\t\t\tawait get_tree().process_frame",
      "\t\t\tvar snap: Dictionary = $GodotTSXRuntime.get_runtime_snapshot()",
      '\t\t\tprint("godottsx_workflow_done:" + JSON.stringify({"reloadedLabel": _current_label_text(), "reloadCount": _reload_count, "playerInstanceId": $Player.get_instance_id(), "childCount": $Player.get_child_count(), "scriptCount": snap.get("scriptRecords", {}).size(), "diagnostics": $GodotTSXRuntime.get_recent_diagnostics(), "debug": _debug_result}))',
      "\t\t\tget_tree().quit(0)",
      "",
    ].join("\n"),
  };
}

function buildQuickstartMarkdown({ releaseSha256, sourceFingerprint }) {
  const shortSha = releaseSha256.slice(0, 8);
  return `# GodotTSX 全平台公开 GDExtension 独立开发套件 (${shortSha})

本套件基于**官方原版 Godot 4.6.2 编辑器与官方导出模板**（公开 \`GDExtension\` 接口，无需自行编译引擎），同源内置：

- **Windows x64 V8 \`13.6.233.17\`**（\`speed\` 与 \`compact\` 双模式 \`.dll\`）
- **Android V8 \`13.6.233.17\`**（\`arm64-v8a\` + \`x86_64\` 双架构 × \`speed\` / \`compact\` 双模式，16KB 页对齐 \`.so\`）
- **Web \`wasm32\` 侧模块**（\`godottsx_runtime.wasm\` \`SIDE_MODULE=2\` 及其 Web 小游戏导出模板）
- **微信小游戏 / 抖音小游戏项目无关打包工具链**（宿主 JSVM + Typed ABI v2）
- **离线 TypeScript \`5.6.3\` 编译器、完整 \`.d.ts\` 类型声明与热重载 CLI**

## 1. 快速上手

\`\`\`powershell
# 1) 校验全平台套件完整性
node .\\cli.cjs verify

# 2) 创建跨端新工程（默认 speed 模式，可传 --profile compact）
node .\\cli.cjs create E:\\Games\\MyCrossGame

# 3) 启动热重载监听开发模式（修改 src/*.ts 保存即毫秒级 reload_bundle）
node .\\cli.cjs dev E:\\Games\\MyCrossGame
\`\`\`

## 2. 一键导出五大目标平台

\`\`\`powershell
# 单独导出任一平台
node .\\cli.cjs export E:\\Games\\MyCrossGame --target windows --out E:\\Dist\\Win64
node .\\cli.cjs export E:\\Games\\MyCrossGame --target android --out E:\\Dist\\Android
node .\\cli.cjs export E:\\Games\\MyCrossGame --target web     --out E:\\Dist\\Web
node .\\cli.cjs export E:\\Games\\MyCrossGame --target wechat  --out E:\\Dist\\WeChat
node .\\cli.cjs export E:\\Games\\MyCrossGame --target douyin  --out E:\\Dist\\Douyin

# 或一次命令同时导出全部五端
node .\\cli.cjs export E:\\Games\\MyCrossGame --target all     --out E:\\Dist\\AllPlatforms
\`\`\`

## 3. 同源版本身份

- Windows V8 \`speed\` \`release\` SHA256: \`${releaseSha256}\`
- 跨端共享 \`sourceFingerprint\`: \`${sourceFingerprint}\`
`;
}

function copyDirectoryClean(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcFull = path.join(src, entry.name);
    const dstFull = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryClean(srcFull, dstFull);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcFull, dstFull);
    }
  }
}

function assembleCrossPlatformKit(outRoot) {
  const winSpeed = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: false });
  const winCompact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: false });
  const winSpeedFresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: winSpeed.artifactPath,
    artifactLabel: winSpeed.artifactLabel,
    requireProvenance: true,
    expectedBuild: winSpeed.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  const winCompactFresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: winCompact.artifactPath,
    artifactLabel: winCompact.artifactLabel,
    requireProvenance: true,
    expectedBuild: winCompact.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });

  const androidArtifacts = {};
  for (const bindingProfile of ["speed", "compact"]) {
    androidArtifacts[bindingProfile] = {};
    for (const arch of ["arm64", "x86_64"]) {
      const def = androidV8RuntimeArtifactDefinition(root, { arch, bindingProfile });
      const fresh = assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: def.artifactPath,
        artifactLabel: def.artifactLabel,
        requireProvenance: true,
        expectedBuild: def.build,
        buildInputPaths: androidV8RuntimeBuildInputPaths(root, { arch, target: "template_release" }),
      });
      assert.equal(fresh.provenance.sourceFingerprint, winSpeedFresh.provenance.sourceFingerprint);
      androidArtifacts[bindingProfile][arch] = { ...def, fresh };
    }
  }

  const webWasmPath = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm");
  const webFresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: webWasmPath,
    artifactLabel: "web-release-wasm",
    requireProvenance: true,
  });

  const sourceCommit = cp.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const releaseSha = winSpeedFresh.provenance.artifactSha256;
  const shortSha = releaseSha.slice(0, 8);
  const kitDir = path.join(outRoot, `GodotTSX-${shortSha}-GDExtension-CrossPlatform`);
  assert.equal(fs.existsSync(kitDir), false, `拒绝覆盖已有套件目录：${kitDir}`);
  fs.mkdirSync(kitDir, { recursive: true });

  // 1. Copy 7 prebuilt native binaries + Web dlink template + provenances
  const copyBin = (src, binRel, provRel) => {
    const dst = path.join(kitDir, binRel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    const pDst = path.join(kitDir, provRel);
    fs.mkdirSync(path.dirname(pDst), { recursive: true });
    fs.copyFileSync(`${src}.provenance.json`, pDst);
  };
  copyBin(winSpeed.artifactPath, "bin/windows/speed/godottsx_runtime.dll", "provenance/windows-speed.json");
  copyBin(winCompact.artifactPath, "bin/windows/compact/godottsx_runtime.dll", "provenance/windows-compact.json");
  copyBin(androidArtifacts.speed.arm64.artifactPath, "bin/android/speed/arm64/libgodottsx_runtime.so", "provenance/android-speed-arm64.json");
  copyBin(androidArtifacts.speed.x86_64.artifactPath, "bin/android/speed/x86_64/libgodottsx_runtime.so", "provenance/android-speed-x86_64.json");
  copyBin(androidArtifacts.compact.arm64.artifactPath, "bin/android/compact/arm64/libgodottsx_runtime.so", "provenance/android-compact-arm64.json");
  copyBin(androidArtifacts.compact.x86_64.artifactPath, "bin/android/compact/x86_64/libgodottsx_runtime.so", "provenance/android-compact-x86_64.json");
  copyBin(webWasmPath, "bin/web/release/godottsx_runtime.wasm", "provenance/web-release.json");

  const webTplSrc = path.join(root, "godot-js-bridge-demo/export_templates/web_dlink_nothreads_release.zip");
  const webTplDst = path.join(kitDir, "bin/templates/web_dlink_nothreads_release.zip");
  fs.mkdirSync(path.dirname(webTplDst), { recursive: true });
  fs.copyFileSync(webTplSrc, webTplDst);
  const webStaticTplSrc = path.join(root, "godot-js-bridge-demo/export_templates/web_nothreads_release.zip");
  const webStaticTplDst = path.join(kitDir, "bin/templates/web_nothreads_release.zip");
  fs.copyFileSync(webStaticTplSrc, webStaticTplDst);

  // 2. Offline TypeScript 5.6.3 compiler + js-core sources + embedded mini-game packager toolchain
  copyDirectoryClean(path.join(root, "node_modules/typescript"), path.join(kitDir, "node_modules/typescript"));
  copyDirectoryClean(path.join(root, "js-core"), path.join(kitDir, "js-core"));
  copyDirectoryClean(path.join(root, "mini-game-host/shared-sdk"), path.join(kitDir, "mini-game-host/shared-sdk"));
  copyDirectoryClean(path.join(root, "wechat-host"), path.join(kitDir, "wechat-host"));
  copyDirectoryClean(path.join(root, "douyin-host"), path.join(kitDir, "douyin-host"));

  const toolchainDirs = [
    "tools/build-minigame-js-resources",
    "tools/collect-godot-script-slot-resources",
    "tools/godot-web-minigame-template",
    "tools/godottsx-script-metadata",
    "tools/minigame-project-config",
    "tools/minigame-ts-bundle",
    "tools/package-douyin-minigame",
    "tools/package-wechat-minigame",
    "tools/runtime-evidence-channel",
    "tools/web-wasm-side-module-abi",
    "tools/wechat-render-strategies",
  ];
  for (const rel of toolchainDirs) {
    copyDirectoryClean(path.join(root, rel), path.join(kitDir, rel));
  }
  writeText(
    path.join(kitDir, "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"),
    buildKitLocalFreshnessShimSource(),
  );

  // 3. Pre-transpiled speed & compact runtime SDKs + .d.ts declarations
  for (const profile of ["speed", "compact"]) {
    const runtimeSdkDir = path.join(kitDir, "sdk/runtime", profile);
    writeCurrentV8Sdk(root, runtimeSdkDir, sdkModules, profile);
    writeText(path.join(runtimeSdkDir, "godottsx/godot.js"), '"use strict";\nmodule.exports = require("./index.js");\n');
    writeText(
      path.join(runtimeSdkDir, "node_modules/godottsx/godot.js"),
      '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n',
    );
  }

  const ts = require(path.join(root, "node_modules/typescript"));
  const program = ts.createProgram([path.join(root, "js-core/index.ts")], {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ES2020,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    strict: true,
    skipLibCheck: true,
    lib: ["lib.es2020.d.ts"],
    declaration: true,
    emitDeclarationOnly: true,
    noEmitOnError: true,
    rootDir: path.join(root, "js-core"),
    outDir: path.join(kitDir, "sdk/types"),
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.some(d => d.category === ts.DiagnosticCategory.Error)) {
    throw new Error(
      ts.formatDiagnostics(diagnostics, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: f => f,
        getNewLine: () => "\n",
      }),
    );
  }
  const emit = program.emit();
  assert.equal(emit.emitSkipped, false, "SDK .d.ts 声明生成失败");

  // 4. Qualification reports (Windows canonical + Android MuMu 12 live report)
  fs.mkdirSync(path.join(kitDir, "qualification"), { recursive: true });
  const androidValRoot = path.join(root, ".generated-checks/android-v8-emulator-validation");
  if (fs.existsSync(androidValRoot)) {
    const latestDir = fs.readdirSync(androidValRoot).sort().at(-1);
    const androidLiveReport = latestDir ? path.join(androidValRoot, latestDir, "report.json") : "";
    if (androidLiveReport && fs.existsSync(androidLiveReport)) {
      fs.copyFileSync(androidLiveReport, path.join(kitDir, "qualification/android-mumu12-live-report.json"));
    }
  }
  const combinedD666 = path.join(
    root,
    ".generated-checks/windows-v8-canonical-commercial/combined-d6662409-20261129/combined-canonical-report.json",
  );
  if (fs.existsSync(combinedD666)) {
    fs.copyFileSync(combinedD666, path.join(kitDir, "qualification/windows-d6662409-combined-canonical-report.json"));
  }

  // 5. CLI, pack.gd, starter template, notices, quickstart
  fs.copyFileSync(path.join(root, "tools/windows-v8-acceptance-package/kit/pack.gd"), path.join(kitDir, "pack.gd"));
  writeText(path.join(kitDir, "cli.cjs"), buildCrossPlatformCliSource());
  const iconSvgText = fs.readFileSync(path.join(root, "godot-js-bridge-demo/icon.svg"), "utf8");
  for (const [relPath, content] of Object.entries(buildStarterFiles(shortSha, iconSvgText))) {
    writeText(path.join(kitDir, "starter", relPath), content);
  }

  const noticePairs = [
    [".tools/godot-4.6.2-src/LICENSE.txt", "Godot-LICENSE.txt"],
    [".tools/godot-4.6.2-src/COPYRIGHT.txt", "Godot-COPYRIGHT.txt"],
    [".tools/godot-cpp/LICENSE.md", "godot-cpp-LICENSE.txt"],
    ["node_modules/typescript/LICENSE.txt", "TypeScript-LICENSE.txt"],
    ["node_modules/typescript/ThirdPartyNoticeText.txt", "TypeScript-ThirdPartyNotice.txt"],
    [".tools/puerts/LICENSE", "Puerts-LICENSE.txt"],
  ];
  fs.mkdirSync(path.join(kitDir, "notices"), { recursive: true });
  for (const [srcRel, dstName] of noticePairs) {
    fs.copyFileSync(path.join(root, srcRel), path.join(kitDir, "notices", dstName));
  }
  writeText(
    path.join(kitDir, "notices/V8-BSD3-NOTICE.txt"),
    [
      "V8 JavaScript Engine (13.6.233.17)",
      "Copyright 2014, the V8 project authors. All rights reserved.",
      "Licensed under the BSD 3-Clause License (https://chromium.googlesource.com/v8/v8/+/refs/tags/13.6.233.17/LICENSE).",
      "",
    ].join("\n"),
  );
  writeText(
    path.join(kitDir, "开始使用.md"),
    buildQuickstartMarkdown({
      releaseSha256: releaseSha,
      sourceFingerprint: winSpeedFresh.provenance.sourceFingerprint,
    }),
  );

  const manifestPath = path.join(kitDir, "kit-manifest.json");
  const allFiles = listFiles(kitDir)
    .map(file => ({
      path: slash(path.relative(kitDir, file)),
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const manifest = {
    schema: "godottsx-cross-platform-public-gdextension-kit-v1",
    release: shortSha,
    sourceCommit,
    supportedExportTargets: ["windows", "android", "web", "wechat", "douyin"],
    typedHostMode: "public-gdextension",
    lifetimeBackend: winSpeedFresh.provenance.build.lifetimeBackend,
    sourceFingerprint: winSpeedFresh.provenance.sourceFingerprint,
    webSourceFingerprint: webFresh.provenance.sourceFingerprint,
    binaries: {
      windowsSpeedSha256: releaseSha,
      windowsCompactSha256: winCompactFresh.provenance.artifactSha256,
      androidSpeedArm64Sha256: androidArtifacts.speed.arm64.fresh.provenance.artifactSha256,
      androidSpeedX86_64Sha256: androidArtifacts.speed.x86_64.fresh.provenance.artifactSha256,
      androidCompactArm64Sha256: androidArtifacts.compact.arm64.fresh.provenance.artifactSha256,
      androidCompactX86_64Sha256: androidArtifacts.compact.x86_64.fresh.provenance.artifactSha256,
      webReleaseWasmSha256: webFresh.provenance.artifactSha256,
    },
    typescriptVersion: ts.version,
    customEngineRequired: false,
    packageWorkflowVerified: false,
    files: allFiles,
  };
  writeJson(manifestPath, manifest);
  return { kitDir, releaseSha, shortSha, manifestPath };
}

function verifyApkNativeEntriesWithPython(apkPath, expectedArm64Sha, expectedX64Sha) {
  const pyScript = [
    "import hashlib, json, sys, zipfile",
    "apk, exp_arm, exp_x64 = sys.argv[1], sys.argv[2], sys.argv[3]",
    "with zipfile.ZipFile(apk, 'r') as zf:",
    "    names = set(zf.namelist())",
    "    arm_key = 'lib/arm64-v8a/libgodottsx_runtime.so'",
    "    x64_key = 'lib/x86_64/libgodottsx_runtime.so'",
    "    assert arm_key in names, f'missing {arm_key}'",
    "    assert x64_key in names, f'missing {x64_key}'",
    "    arm_sha = hashlib.sha256(zf.read(arm_key)).hexdigest()",
    "    x64_sha = hashlib.sha256(zf.read(x64_key)).hexdigest()",
    "    assert arm_sha == exp_arm, f'arm64 sha mismatch: {arm_sha} != {exp_arm}'",
    "    assert x64_sha == exp_x64, f'x86_64 sha mismatch: {x64_sha} != {exp_x64}'",
    "    leaked = [n for n in names if n.startswith('assets/') and (n.endswith('.so') or n.endswith('.dll') or n.endswith('.wasm'))]",
    "    assert not leaked, f'leaked native assets: {leaked}'",
    "print(json.dumps({'arm64Sha256': arm_sha, 'x86_64Sha256': x64_sha, 'leakedCount': 0}))",
  ].join("\n");
  const res = cp.spawnSync("python", ["-c", pyScript, apkPath, expectedArm64Sha, expectedX64Sha], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.ifError(res.error);
  assert.equal(res.status, 0, `APK 内容校验失败:\n${res.stdout}\n${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

async function verifyCrossPlatformWorkflow(kitDir, outRoot) {
  const manifest = readJson(path.join(kitDir, "kit-manifest.json"));
  const releaseSha = manifest.binaries.windowsSpeedSha256;
  const shortSha = manifest.release;

  const stdEditor = inspectCurrentValidationHost(
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  );
  const officialTemplate = inspectOfficialWindowsTemplate(
    path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe"),
  );
  const editorBin = stdEditor.commonHost.realPath;
  const templateBin = officialTemplate.commonHost.realPath;
  const templatesDir = path.dirname(templateBin);

  const workDir = path.join(outRoot, "workflow-verification");
  fs.mkdirSync(workDir, { recursive: true });
  const cliPath = path.join(kitDir, "cli.cjs");
  const blankProject = path.join(workDir, "MyCrossPlatformGame");
  const allDistDir = path.join(workDir, "MyCrossPlatformGame-AllPlatforms");
  const userHome = path.join(workDir, "godot-user-home");
  fs.mkdirSync(path.join(userHome, "Godot"), { recursive: true });
  fs.symlinkSync(
    path.join(process.env.APPDATA, "Godot/export_templates"),
    path.join(userHome, "Godot/export_templates"),
    "junction",
  );
  if (fs.existsSync(path.join(process.env.APPDATA, "Godot/keystores"))) {
    fs.symlinkSync(
      path.join(process.env.APPDATA, "Godot/keystores"),
      path.join(userHome, "Godot/keystores"),
      "junction",
    );
  }

  const checks = [];
  function runSyncCheck(name, exe, args, cwd, extraEnv = {}, expectZero = true) {
    const res = cp.spawnSync(exe, args, {
      cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 360000,
      maxBuffer: 32 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        GODOT_BIN: editorBin,
        GODOT_EXPORT_TEMPLATE: templateBin,
        GODOT_EXPORT_TEMPLATES_DIR: templatesDir,
        ...extraEnv,
      },
    });
    const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
    writeText(path.join(workDir, `${name}.log`), combined);
    assert.ifError(res.error);
    if (expectZero) {
      assert.equal(res.status, 0, `${name} 退出码异常 (${res.status}):\n${combined.slice(-3000)}`);
    } else {
      assert.notEqual(res.status, 0, `${name} 预期拒绝但返回了 0`);
    }
    checks.push({ name, status: res.status, passed: true });
    return combined;
  }

  // 1. Kit SHA verification
  runSyncCheck("01-cli-verify", process.execPath, [cliPath, "verify"], kitDir);

  // 2. Create cross-platform blank project + verify config & SourceMap artifacts
  runSyncCheck("02-cli-create", process.execPath, [cliPath, "create", blankProject], kitDir);
  assert.equal(fs.existsSync(path.join(blankProject, "tsconfig.json")), true);
  assert.equal(fs.existsSync(path.join(blankProject, "godottsx.minigame.json")), true);
  assert.equal(fs.existsSync(path.join(blankProject, ".vscode/tasks.json")), true);
  assert.equal(fs.existsSync(path.join(blankProject, ".vscode/launch.json")), true);
  const playerMap = readJson(path.join(blankProject, "bundle/Player.js.map"));
  assert.equal(playerMap.file, "Player.js");
  assert.ok(Array.isArray(playerMap.x_godottsxLineMappings) && playerMap.x_godottsxLineMappings.length >= 5);
  assert.ok(playerMap.x_godottsxLineMappings.every(m => m.source === "res://src/Player.ts"));

  // 3. Type-error guard
  const playerTsPath = path.join(blankProject, "src/Player.ts");
  const originalPlayerTs = fs.readFileSync(playerTsPath, "utf8");
  const beforeBuiltJson = fs.readFileSync(path.join(blankProject, ".godottsx/built.json"), "utf8");
  fs.writeFileSync(playerTsPath, `${originalPlayerTs}\nconst brokenTypeCheck: number = "not_a_number";\n`, "utf8");
  runSyncCheck("03-type-error-guard", process.execPath, [cliPath, "build", blankProject], kitDir, {}, false);
  assert.equal(fs.readFileSync(path.join(blankProject, ".godottsx/built.json"), "utf8"), beforeBuiltJson);
  fs.writeFileSync(playerTsPath, originalPlayerTs, "utf8");

  // 4. Official Godot 4.6.2 --editor --import + --smoke
  const importOut = runSyncCheck(
    "04-official-editor-import",
    editorBin,
    ["--headless", "--editor", "--path", blankProject, "--import"],
    blankProject,
  );
  assert.doesNotMatch(importOut, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked/u);

  const smokeOut = runSyncCheck(
    "05-official-godot-smoke",
    editorBin,
    ["--headless", "--path", blankProject, "--", "--smoke"],
    blankProject,
  );
  assert.doesNotMatch(smokeOut, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
  const smokeData = JSON.parse(smokeOut.match(/^godottsx_smoke:([^\r\n]+)/m)?.[1] || "null");
  assert.equal(smokeData?.label, `Hello TypeScript ${shortSha}`);
  assert.equal(smokeData?.scriptCount, 1);
  assert.deepEqual(smokeData?.diagnostics, []);

  // 5. Live watch rebuild + automatic in-process reload_bundle + SourceMap breakpoint resolution
  const readyFile = path.join(workDir, "workflow-ready.json");
  const godotChild = cp.spawn(
    editorBin,
    ["--headless", "--path", blankProject, "--", "--workflow-test"],
    {
      cwd: blankProject,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        APPDATA: userHome,
        GODOTTSX_WORKFLOW_READY_FILE: readyFile,
      },
    },
  );
  let liveOut = "";
  let liveErr = "";
  godotChild.stdout.on("data", chunk => { liveOut += chunk.toString("utf8"); });
  godotChild.stderr.on("data", chunk => { liveErr += chunk.toString("utf8"); });

  const waitDeadline = Date.now() + 30000;
  while (!fs.existsSync(readyFile)) {
    if (Date.now() > waitDeadline) {
      godotChild.kill();
      throw new Error(`等待运行中工程就绪超时:\n${liveOut}\n${liveErr}`);
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const initialLive = readJson(readyFile);
  assert.equal(initialLive.initialLabel, `Hello TypeScript ${shortSha}`);

  const updatedPlayerTs = originalPlayerTs.replace(
    `Hello TypeScript ${shortSha}`,
    `Hot Reloaded TypeScript ${shortSha}`,
  );
  fs.writeFileSync(playerTsPath, updatedPlayerTs, "utf8");
  runSyncCheck("06-live-rebuild-for-hot-reload", process.execPath, [cliPath, "build", blankProject], kitDir);

  const liveExitCode = await new Promise((resolve, reject) => {
    const killTimer = setTimeout(() => {
      godotChild.kill();
      reject(new Error(`运行期热重载超时:\n${liveOut}\n${liveErr}`));
    }, 30000);
    godotChild.on("error", err => { clearTimeout(killTimer); reject(err); });
    godotChild.on("close", code => { clearTimeout(killTimer); resolve(code); });
  });
  const fullLiveLog = `${liveOut}\n${liveErr}`;
  writeText(path.join(workDir, "06-live-hot-reload-and-debug.log"), fullLiveLog);
  assert.equal(liveExitCode, 0, `运行期热重载退出码 ${liveExitCode}:\n${fullLiveLog}`);
  assert.doesNotMatch(fullLiveLog, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
  const wfData = JSON.parse(fullLiveLog.match(/^godottsx_workflow_done:([^\r\n]+)/m)?.[1] || "null");
  assert.equal(wfData?.reloadedLabel, `Hot Reloaded TypeScript ${shortSha}`);
  assert.equal(wfData?.reloadCount, 1);
  assert.equal(wfData?.playerInstanceId, initialLive.playerInstanceId);
  assert.equal(wfData?.childCount, 1);
  assert.equal(wfData?.debug?.breakpointSetOk, true);
  assert.equal(wfData?.debug?.generatedSourcePath, "Player.js");
  assert.equal(wfData?.debug?.breakpointCleared, true);
  checks.push({ name: "06-live-hot-reload-and-sourcemap-breakpoint", status: 0, passed: true, wfData });

  // 6. One-shot export --target all (Windows + Android + Web + WeChat + Douyin) from external blank project!
  runSyncCheck(
    "07-cli-export-all-five-platforms",
    process.execPath,
    [cliPath, "export", blankProject, "--target", "all", "--out", allDistDir, "--godot", editorBin, "--template", templateBin],
    kitDir,
  );

  // 7A. Verify Windows standalone clean-room execution (without Node.js or repo in PATH)
  const winDist = path.join(allDistDir, "windows");
  const winManifest = readJson(path.join(winDist, "distribution.json"));
  assert.equal(winManifest.runtimeSha256, releaseSha);
  assert.equal(sha256(path.join(winDist, "godottsx_runtime.dll")), releaseSha);
  const cleanRoomCwd = path.join(workDir, "clean-room-cwd");
  const cleanRoomAppData = path.join(workDir, "clean-room-appdata");
  fs.mkdirSync(cleanRoomCwd, { recursive: true });
  fs.mkdirSync(cleanRoomAppData, { recursive: true });
  const standaloneRun = cp.spawnSync(
    path.join(winDist, "Game.exe"),
    ["--headless", "--", "--smoke"],
    {
      cwd: cleanRoomCwd,
      env: {
        SystemRoot: process.env.SystemRoot || "C:\\Windows",
        WINDIR: process.env.WINDIR || "C:\\Windows",
        PATH: path.join(process.env.SystemRoot || "C:\\Windows", "System32"),
        APPDATA: cleanRoomAppData,
        LOCALAPPDATA: cleanRoomAppData,
        TEMP: cleanRoomAppData,
        TMP: cleanRoomAppData,
      },
      windowsHide: true,
      encoding: "utf8",
      timeout: 120000,
    },
  );
  const standaloneLog = `${standaloneRun.stdout || ""}\n${standaloneRun.stderr || ""}`;
  writeText(path.join(workDir, "08-standalone-cleanroom-windows-exe.log"), standaloneLog);
  assert.ifError(standaloneRun.error);
  assert.equal(standaloneRun.status, 0, standaloneLog);
  const standaloneSmoke = JSON.parse(standaloneLog.match(/^godottsx_smoke:([^\r\n]+)/m)?.[1] || "null");
  assert.equal(standaloneSmoke?.label, `Hot Reloaded TypeScript ${shortSha}`);
  checks.push({ name: "08-cleanroom-windows-exe", status: 0, passed: true, smoke: standaloneSmoke });

  // 7B. Verify Android universal signed APK
  const androidDist = path.join(allDistDir, "android");
  const androidManifest = readJson(path.join(androidDist, "distribution.json"));
  const apkPath = path.join(androidDist, androidManifest.apkFile);
  assert.equal(sha256(apkPath), androidManifest.apkSha256);
  const apkCheck = verifyApkNativeEntriesWithPython(
    apkPath,
    manifest.binaries.androidSpeedArm64Sha256,
    manifest.binaries.androidSpeedX86_64Sha256,
  );
  checks.push({ name: "09-standalone-android-universal-apk", status: 0, passed: true, apkBytes: androidManifest.apkBytes, ...apkCheck });

  // 7C. Verify Web WASM distribution
  const webDist = path.join(allDistDir, "web");
  const webDistManifest = readJson(path.join(webDist, "distribution.json"));
  assert.equal(webDistManifest.wasmMode, "static-single-wasm");
  assert.equal(webDistManifest.runtimePath, "index.wasm");
  assert.equal(sha256(path.join(webDist, "index.wasm")), webDistManifest.runtimeSha256);
  assert.equal(fs.existsSync(path.join(webDist, "index.html")), true);
  assert.equal(fs.existsSync(path.join(webDist, "index.wasm")), true);
  assert.equal(fs.existsSync(path.join(webDist, "index.side.wasm")), false);
  assert.equal(fs.existsSync(path.join(webDist, "godottsx_runtime.wasm")), false);
  assert.equal(fs.existsSync(path.join(webDist, "index.pck")), true);
  checks.push({ name: "10-standalone-web-wasm-distribution", status: 0, passed: true, wasmMode: webDistManifest.wasmMode, runtimeSha256: webDistManifest.runtimeSha256 });

  // 7D. Verify WeChat & Douyin Mini-Game standalone distributions
  for (const [idx, platform] of [[11, "wechat"], [12, "douyin"]]) {
    const mgDist = path.join(allDistDir, platform);
    const pkgManifest = readJson(path.join(mgDist, "godottsx.package.json"));
    assert.equal(pkgManifest.profile.projectId, "MyCrossPlatformGame");
    assert.equal(pkgManifest.profile.godotMainScene, "res://main.tscn");
    assert.equal(pkgManifest.runtimeBackend.embeddedJsEngineIncluded, false);
    assert.equal(fs.existsSync(path.join(mgDist, "game.js")), true);
    assert.equal(fs.existsSync(path.join(mgDist, "project.config.json")), true);
    const entryProbe = cp.spawnSync(
      process.execPath,
      [
        "-e",
        "const m = require(process.argv[1]); if (typeof m.Player !== 'function') process.exit(3);",
        path.join(mgDist, "godottsx_minigame_js_resources/entry.js"),
      ],
      { cwd: workDir, windowsHide: true, encoding: "utf8" },
    );
    assert.equal(entryProbe.status, 0, `${platform} entry.js CommonJS 加载校验失败:\n${entryProbe.stderr}`);
    checks.push({
      name: `${idx}-standalone-${platform}-minigame-package`,
      status: 0,
      passed: true,
      projectId: pkgManifest.profile.projectId,
      mainScene: pkgManifest.profile.godotMainScene,
    });
  }

  // Reclaim temporary >500MB exported binaries inside workflow-verification after SHA verification, keeping all logs & manifests
  fs.rmSync(allDistDir, { recursive: true, force: true });
  fs.rmSync(blankProject, { recursive: true, force: true });
  fs.rmSync(userHome, { recursive: true, force: true });

  const manifestPath = path.join(kitDir, "kit-manifest.json");
  manifest.packageWorkflowVerified = true;
  manifest.files = listFiles(kitDir)
    .filter(f => f !== manifestPath)
    .map(file => ({
      path: slash(path.relative(kitDir, file)),
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  writeJson(manifestPath, manifest);

  const summary = {
    passed: true,
    kitDir: slash(path.relative(root, kitDir)),
    kitManifestSha256: sha256(manifestPath),
    sourceFingerprint: manifest.sourceFingerprint,
    binaries: manifest.binaries,
    officialEditorSha256: stdEditor.commonHost.sha256,
    officialExportTemplateSha256: officialTemplate.commonHost.sha256,
    checksCount: checks.length,
    checks,
  };
  writeJson(path.join(outRoot, "kit-verification-report.json"), summary);
  return summary;
}

function sealCrossPlatformKitZip(kitDir, outRoot) {
  const manifestPath = path.join(kitDir, "kit-manifest.json");
  const manifest = readJson(manifestPath);
  const zipPath = `${kitDir}.zip`;
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const res = cp.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:JSB_KIT_SRC, $env:JSB_KIT_ZIP, [IO.Compression.CompressionLevel]::Optimal, $true)",
    ],
    {
      windowsHide: true,
      encoding: "utf8",
      timeout: 300000,
      env: { ...process.env, JSB_KIT_SRC: kitDir, JSB_KIT_ZIP: zipPath },
    },
  );
  assert.ifError(res.error);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const sealReceipt = {
    passed: true,
    kitDir: slash(path.relative(root, kitDir)),
    zipPath: slash(path.relative(root, zipPath)),
    zipBytes: fs.statSync(zipPath).size,
    zipSha256: sha256(zipPath),
    kitManifestSha256: sha256(manifestPath),
    fileCount: manifest.files.length,
    supportedExportTargets: manifest.supportedExportTargets,
  };
  writeJson(path.join(outRoot, "kit-seal-report.json"), sealReceipt);
  return sealReceipt;
}

async function main() {
  const outRoot = path.resolve(
    process.argv[2] || path.join(root, "artifacts/cross-platform-public-gdextension/20261201-d7f9d5e7"),
  );
  if (fs.existsSync(outRoot)) {
    throw new Error(`输出目录已存在，请传入新目录：${outRoot}`);
  }
  fs.mkdirSync(outRoot, { recursive: true });
  const assembled = assembleCrossPlatformKit(outRoot);
  const verified = await verifyCrossPlatformWorkflow(assembled.kitDir, outRoot);
  const sealed = sealCrossPlatformKitZip(assembled.kitDir, outRoot);
  console.log(JSON.stringify({ verified, sealed }, null, 2));
}

if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
