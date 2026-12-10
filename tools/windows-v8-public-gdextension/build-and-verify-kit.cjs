#!/usr/bin/env node
"use strict";

// 组装并端到端实机核验官方原版 Godot 4.6.2 公开 GDExtension 独立开发与导出套件。
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const writeCurrentV8Sdk = require(path.join(root, "tests/helpers/v8-current-sdk.cjs"));
const {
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
  "godottsx/worker-runtime.js",
];

function buildKitCliSource() {
  return `#!/usr/bin/env node
"use strict";

// GodotTSX 官方原版 Godot 4.6.2 公开 GDExtension 独立开发工具链（无需全局 npm、无需定制引擎）。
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
        throw new Error("开发套件文件校验失败：" + item.path);
      }
    }
  }
  return manifest;
}

function requireProject(project) {
  const marker = path.join(project, "godottsx.project.json");
  if (!fs.existsSync(marker) || readJson(marker).schema !== "godottsx-windows-v8-project-v1") {
    throw new Error("不是有效的 GodotTSX 工程目录：" + project);
  }
}

function resolveGodotBinary(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.GODOT_BIN,
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  throw new Error("请通过 --godot <Godot_v4.6.2-stable_win64.exe> 或环境变量 GODOT_BIN 指定官方 Godot 4.6.2 可执行文件。");
}

function resolveExportTemplate(explicitTemplate) {
  const candidates = [
    explicitTemplate,
    process.env.GODOT_EXPORT_TEMPLATE,
    process.env.APPDATA
      ? path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe")
      : "",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  throw new Error("未找到官方 Godot 4.6.2 Windows 导出模板（windows_release_x86_64.exe），请在编辑器安装导出模板或传入 --template <路径>。");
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
      // Runtime CommonJS 模块包装器 Function(require, module, exports, source) 在首部增加两行。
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

function create(project) {
  verify(true);
  if (fs.existsSync(project)) throw new Error("拒绝覆盖已有目录：" + project);
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(kit, "starter"), project, { recursive: true });
  const dll = path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(dll), { recursive: true });
  fs.copyFileSync(path.join(kit, "bin/godottsx_runtime.dll"), dll);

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
  build(project);
  console.log("工程已创建并完成初始 TS 构建：" + project);
}

function build(project) {
  requireProject(project);
  verify(false);
  const ts = require(path.join(kit, "compiler/typescript"));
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
  fs.cpSync(path.join(kit, "sdk/runtime"), stage, { recursive: true });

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
  const scripts = [];
  for (const file of roots) {
    const text = fs.readFileSync(file, "utf8");
    const m = text.match(/@gdclass\s*\(\s*\{[^}]*\bname\s*:\s*["']([A-Za-z_$][\w$]*)["']/);
    const cls = m?.[1] || text.match(/export\s+(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/)?.[1];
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
    platforms: ["windows"],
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
    entry: "entry.js",
  });
  console.log("TS 构建通过：" + roots.length + " 个源文件，" + modules.length + " 个运行模块");
}

function parseOption(args, flag) {
  const idx = args.indexOf(flag);
  if (idx < 0) return { value: "", rest: args };
  if (!args[idx + 1]) throw new Error(flag + " 需要参数值");
  const copy = [...args];
  const [ , val ] = copy.splice(idx, 2);
  return { value: val, rest: copy };
}

function launchGodot(project, godotBin, extraArgs = [], sync = true) {
  requireProject(project);
  const manifest = verify(false);
  const dll = path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  if (sha(dll) !== manifest.runtimeSha256) {
    throw new Error("工程内的 godottsx_runtime.dll 与套件版本不一致");
  }
  const binary = resolveGodotBinary(godotBin);
  const args = ["--path", project, ...extraArgs];
  if (!sync) return cp.spawn(binary, args, { cwd: project, windowsHide: false, stdio: "inherit" });
  const res = cp.spawnSync(binary, args, { cwd: project, windowsHide: true, stdio: "inherit", timeout: 180000 });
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
  build(project);
  const watchOnly = parsed.rest.includes("--watch-only");
  const forwardArgs = parsed.rest.filter(a => a !== "--watch-only");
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
  const excluded = new Set([".git", ".godottsx", "node_modules", "build", "dist", ".vscode"]);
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
      if (/\\.(?:dll|lib|pdb|obj|exp|so|dylib)$/i.test(item.name)) continue;
      if (["godottsx.project.json", "package.json", "package-lock.json", "tsconfig.json", "export_presets.cfg"].includes(relative)) continue;
      result.push(file);
    }
  };
  visit(project);
  return result.sort();
}

function exportProject(project, rawArgs) {
  const outOpt = parseOption(rawArgs, "--out");
  if (!outOpt.value) throw new Error("export 需要 --out <新分发目录>");
  const godotOpt = parseOption(outOpt.rest, "--godot");
  const tplOpt = parseOption(godotOpt.rest, "--template");
  const output = path.resolve(outOpt.value);
  if (fs.existsSync(output)) throw new Error("拒绝覆盖已有分发目录：" + output);
  const contains = (parent, child) => {
    const relative = path.relative(parent, child);
    return !relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
  };
  if (contains(output, project) || contains(project, output)) {
    throw new Error("源工程与分发目录不能互相包含");
  }

  build(project);
  const godotBin = resolveGodotBinary(godotOpt.value);
  const templateExe = resolveExportTemplate(tplOpt.value);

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
  fs.copyFileSync(path.join(kit, "bin/godottsx_runtime.dll"), dll);
  fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
  writeJson(path.join(output, "distribution.json"), {
    schema: "godottsx-public-gdextension-distribution-v1",
    platform: "windows-x86_64",
    templateSha256: sha(path.join(output, "Game.exe")),
    runtimePath: "godottsx_runtime.dll",
    runtimeSha256: sha(dll),
    pckSha256: sha(path.join(output, "Game.pck")),
    nodeRequiredAtRuntime: false,
    engineRebuilt: false,
  });
  console.log("Windows 独立分发包已生成：" + output);
}

async function main(args) {
  const command = args.shift() || "help";
  if (command === "verify") {
    const manifest = verify(true);
    console.log("套件完整性 SHA256 核验通过（共 " + manifest.files.length + " 个文件，Runtime=" + manifest.runtimeSha256.slice(0, 8) + "）");
    return;
  }
  const project = path.resolve(args.shift() || ".");
  if (command === "create") return create(project);
  if (command === "build") return build(project);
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
    "  node cli.cjs create <新工程目录>",
    "  node cli.cjs build <工程目录>",
    "  node cli.cjs run <工程目录> [--godot <官方Godot路径>]",
    "  node cli.cjs dev <工程目录> [--godot <官方Godot路径>] [--watch-only]",
    "  node cli.cjs export <工程目录> --out <新分发目录> [--godot <官方Godot路径>] [--template <官方导出模板路径>]",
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

function buildStarterFiles(releaseShortSha) {
  return {
    "godottsx.project.json": `${JSON.stringify({
      schema: "godottsx-windows-v8-project-v1",
      platform: "windows-x86_64",
      bindingProfile: "speed",
      typedHostMode: "public-gdextension",
    }, null, 2)}\n`,
    "project.godot": [
      "config_version=5",
      "",
      "[application]",
      'config/name="GodotTSX TypeScript Game"',
      'run/main_scene="res://main.tscn"',
      "run/flush_stdout_on_print=true",
      'config/features=PackedStringArray("4.6")',
      "",
      "[display]",
      "window/size/viewport_width=960",
      "window/size/viewport_height=540",
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "environment/defaults/default_clear_color=Color(0.06, 0.08, 0.11, 1)",
      "",
    ].join("\n"),
    "export_presets.cfg": [
      "[preset.0]",
      "",
      'name="Windows Desktop"',
      'platform="Windows Desktop"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter=""',
      'exclude_filter="src/*,*.ts,.godottsx/*,.vscode/*"',
      'export_path="export/Game.exe"',
      'encryption_include_filters=""',
      'encryption_exclude_filters=""',
      "encrypt_pck=false",
      "encrypt_directory=false",
      "",
      "[preset.0.options]",
      "",
      'binary_format/architecture="x86_64"',
      "binary_format/embed_pck=false",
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
      "",
    ].join("\n"),
    "addons/godottsx_runtime/native-runtime-selection.json": `${JSON.stringify({
      engine: "v8",
      platform: "windows",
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
      "setGodotRuntimeBridge(createGlobalTypedBindingBridge());",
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

function buildQuickstartMarkdown(releaseSha256) {
  const shortSha = releaseSha256.slice(0, 8);
  return `# GodotTSX Windows V8 (${shortSha}) 官方 Godot 4.6.2 独立开发套件

本套件基于**官方原版 Godot 4.6.2 编辑器与官方导出模板**（公开 \`GDExtension\` 接口，无需自行编译引擎），内置 V8 \`13.6.233.17\` 高性能 Runtime（\`${shortSha}\`）、离线 TypeScript \`5.6.3\` 编译器、完整类型声明（\`.d.ts\`）与热重载/打包 CLI。

## 1. 环境准备

- **操作系统**：Windows 10 / 11 x64
- **开发期工具**：Node.js（仅开发编译期使用；**导出的独立 \`.exe\` 游戏运行无需 Node.js**）
- **引擎**：官方原版 \`Godot_v4.6.2-stable_win64.exe\`（及官方 \`4.6.2.stable\` 导出模板）

可预先设置环境变量省去每次传参：

\`\`\`powershell
$env:GODOT_BIN = "C:\\Path\\To\\Godot_v4.6.2-stable_win64.exe"
\`\`\`

## 2. 三步创建并运行新工程

\`\`\`powershell
# 1) 校验套件完整性
node .\\cli.cjs verify

# 2) 一键生成新工程（自动配置 tsconfig、VSCode 任务/调试配置并完成首次构建）
node .\\cli.cjs create E:\\Games\\MyGodotTSXGame

# 3) 启动官方 Godot 运行
node .\\cli.cjs run E:\\Games\\MyGodotTSXGame
\`\`\`

也可以直接用官方 Godot 4.6.2 编辑器打开 \`E:\\Games\\MyGodotTSXGame\\project.godot\` 点击右上角运行。

## 3. 保存即自动热重载（Watch Dev 模式）

\`\`\`powershell
node .\\cli.cjs dev E:\\Games\\MyGodotTSXGame
\`\`\`

- 在 VSCode 中打开 \`E:\\Games\\MyGodotTSXGame\`，直接修改 \`src/Player.ts\` 并按 \`Ctrl+S\` 保存；
- \`cli.cjs dev\` 会在 ~150ms 内完成严格类型检查、SourceMap 行映射生成与原子替换，运行中的 Godot 窗口自动触发 \`reload_bundle()\` 毫秒级热更新；
- 若代码存在 TypeScript 类型错误，编译器会自动拦截提交，正在运行的游戏保持上一版正常状态不会崩溃。

## 4. VSCode 断点调试与独立导出分发

- **VSCode 快捷键与调试**：生成的工程自带 \`.vscode/tasks.json\`（\`Ctrl+Shift+B\` 一键编译）与 \`.vscode/launch.json\`（支持 SourceMap 行号反向解析 \`res://src/*.ts\`）。
- **一键命令行独立导出**：

\`\`\`powershell
node .\\cli.cjs export E:\\Games\\MyGodotTSXGame --out E:\\Games\\MyGodotTSXGame-Win64
\`\`\`

生成的分发目录包含 \`Game.exe\`、\`Game.pck\`、\`godottsx_runtime.dll\`、\`notices/\` 与 \`distribution.json\`，可在无 Node.js、无开发环境的纯净 Windows 机器上直接双击 \`Game.exe\` 运行。

## 5. 版本身份

- Runtime DLL (\`speed\` \`release\`) SHA256: \`${releaseSha256}\`
- 生命周期后端: \`public-gdextension-v1\`（64 类单态快速派发 + 动态扩容热槽位 + Arena 代际安全校验）
`;
}

function assembleKit(outRoot) {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: false });
  const fresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: artifact.artifactPath,
    artifactLabel: artifact.artifactLabel,
    requireProvenance: true,
    expectedBuild: artifact.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  assert.equal(fresh.fresh, true);
  assert.equal(fresh.provenanceValid, true);

  const releaseSha = fresh.provenance.artifactSha256;
  const shortSha = releaseSha.slice(0, 8);
  const kitDir = path.join(outRoot, `GodotTSX-${shortSha}-GDExtension-Windows-x64`);
  assert.equal(fs.existsSync(kitDir), false, `拒绝覆盖已有套件目录：${kitDir}`);
  fs.mkdirSync(kitDir, { recursive: true });

  // 1. Runtime binary & provenance
  fs.mkdirSync(path.join(kitDir, "bin"), { recursive: true });
  fs.copyFileSync(artifact.artifactPath, path.join(kitDir, "bin/godottsx_runtime.dll"));
  fs.mkdirSync(path.join(kitDir, "provenance"), { recursive: true });
  fs.copyFileSync(`${artifact.artifactPath}.provenance.json`, path.join(kitDir, "provenance/runtime.json"));

  // 2. Qualification reports
  const canonicalDir = path.join(
    root,
    ".generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261128T154225Z-46920",
  );
  const bballReport = path.join(
    root,
    ".generated-checks/basketball-comparison-d6662409-20261128/pair4-qavbzi/report.json",
  );
  fs.mkdirSync(path.join(kitDir, "qualification"), { recursive: true });
  if (fs.existsSync(path.join(canonicalDir, "canonical-mechanism-report.json"))) {
    fs.copyFileSync(
      path.join(canonicalDir, "canonical-mechanism-report.json"),
      path.join(kitDir, "qualification/canonical-mechanism-report.json"),
    );
    fs.copyFileSync(
      path.join(canonicalDir, "godotjs-core-comparison.json"),
      path.join(kitDir, "qualification/godotjs-core-comparison.json"),
    );
  }
  if (fs.existsSync(bballReport)) {
    fs.copyFileSync(bballReport, path.join(kitDir, "qualification/basketball-abba-report.json"));
  }

  // 3. Offline TypeScript 5.6.3 compiler
  fs.cpSync(path.join(root, "node_modules/typescript"), path.join(kitDir, "compiler/typescript"), { recursive: true });

  // 4. Fresh speed runtime SDK + .d.ts declarations
  const runtimeSdkDir = path.join(kitDir, "sdk/runtime");
  writeCurrentV8Sdk(root, runtimeSdkDir, sdkModules, "speed");
  writeText(path.join(runtimeSdkDir, "godottsx/godot.js"), '"use strict";\nmodule.exports = require("./index.js");\n');
  writeText(
    path.join(runtimeSdkDir, "node_modules/godottsx/godot.js"),
    '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n',
  );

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

  // 5. CLI, pack.gd, starter template, notices, quickstart
  fs.copyFileSync(path.join(root, "tools/windows-v8-acceptance-package/kit/pack.gd"), path.join(kitDir, "pack.gd"));
  writeText(path.join(kitDir, "cli.cjs"), buildKitCliSource());
  for (const [relPath, content] of Object.entries(buildStarterFiles(shortSha))) {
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
  writeText(path.join(kitDir, "开始使用.md"), buildQuickstartMarkdown(releaseSha));

  const manifestPath = path.join(kitDir, "kit-manifest.json");
  const allFiles = listFiles(kitDir)
    .map(file => ({
      path: slash(path.relative(kitDir, file)),
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const manifest = {
    schema: "godottsx-public-gdextension-kit-v1",
    release: shortSha,
    platform: "windows-x86_64",
    typedHostMode: "public-gdextension",
    lifetimeBackend: fresh.provenance.build.lifetimeBackend,
    bindingProfile: "speed",
    runtimeSha256: releaseSha,
    sourceFingerprint: fresh.provenance.sourceFingerprint,
    typescriptVersion: ts.version,
    customEngineRequired: false,
    packageWorkflowVerified: false,
    files: allFiles,
  };
  writeJson(manifestPath, manifest);
  return { kitDir, releaseSha, shortSha, manifestPath };
}

async function verifyKitWorkflow(kitDir, outRoot) {
  const manifest = readJson(path.join(kitDir, "kit-manifest.json"));
  const releaseSha = manifest.runtimeSha256;
  const shortSha = manifest.release;

  const stdEditor = inspectCurrentValidationHost(
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  );
  const officialTemplate = inspectOfficialWindowsTemplate(
    path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe"),
  );
  const editorBin = stdEditor.commonHost.realPath;
  const templateBin = officialTemplate.commonHost.realPath;

  const workDir = path.join(outRoot, "workflow-verification");
  fs.mkdirSync(workDir, { recursive: true });
  const cliPath = path.join(kitDir, "cli.cjs");
  const blankProject = path.join(workDir, "MyBlankGame");
  const distDir = path.join(workDir, "MyBlankGame-Win64");
  const userHome = path.join(workDir, "godot-user-home");
  fs.mkdirSync(userHome, { recursive: true });

  const checks = [];
  function runSyncCheck(name, exe, args, cwd, extraEnv = {}, expectZero = true) {
    const res = cp.spawnSync(exe, args, {
      cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        GODOT_BIN: editorBin,
        GODOT_EXPORT_TEMPLATE: templateBin,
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

  // 2. Create blank project + verify VSCode & SourceMap artifacts
  runSyncCheck("02-cli-create", process.execPath, [cliPath, "create", blankProject], kitDir);
  assert.equal(fs.existsSync(path.join(blankProject, "tsconfig.json")), true);
  assert.equal(fs.existsSync(path.join(blankProject, ".vscode/tasks.json")), true);
  assert.equal(fs.existsSync(path.join(blankProject, ".vscode/launch.json")), true);
  const playerMap = readJson(path.join(blankProject, "bundle/Player.js.map"));
  assert.equal(playerMap.file, "Player.js");
  assert.ok(Array.isArray(playerMap.x_godottsxLineMappings) && playerMap.x_godottsxLineMappings.length >= 5);
  assert.ok(playerMap.x_godottsxLineMappings.every(m => m.source === "res://src/Player.ts"));

  // 3. Type-error guard: bad TS must fail build and preserve existing valid bundle
  const playerTsPath = path.join(blankProject, "src/Player.ts");
  const originalPlayerTs = fs.readFileSync(playerTsPath, "utf8");
  const beforeBuiltJson = fs.readFileSync(path.join(blankProject, ".godottsx/built.json"), "utf8");
  fs.writeFileSync(playerTsPath, `${originalPlayerTs}\nconst brokenTypeCheck: number = "not_a_number";\n`, "utf8");
  runSyncCheck("03-type-error-guard", process.execPath, [cliPath, "build", blankProject], kitDir, {}, false);
  assert.equal(
    fs.readFileSync(path.join(blankProject, ".godottsx/built.json"), "utf8"),
    beforeBuiltJson,
    "类型错误构建不得更新 built.json 触发标记",
  );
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
  const smokeLine = smokeOut.match(/^godottsx_smoke:([^\r\n]+)/m)?.[1];
  assert.ok(smokeLine, `缺少 godottsx_smoke 输出:\n${smokeOut}`);
  const smokeData = JSON.parse(smokeLine);
  assert.equal(smokeData.label, `Hello TypeScript ${shortSha}`);
  assert.equal(smokeData.scriptCount, 1);
  assert.deepEqual(smokeData.diagnostics, []);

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

  // Edit src/Player.ts while Godot is running and trigger cli.cjs build!
  const updatedPlayerTs = originalPlayerTs.replace(
    `Hello TypeScript ${shortSha}`,
    `Hot Reloaded TypeScript ${shortSha}`,
  );
  assert.notEqual(updatedPlayerTs, originalPlayerTs);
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
  const wfLine = fullLiveLog.match(/^godottsx_workflow_done:([^\r\n]+)/m)?.[1];
  assert.ok(wfLine, `缺少 godottsx_workflow_done:\n${fullLiveLog}`);
  const wfData = JSON.parse(wfLine);
  assert.equal(wfData.reloadedLabel, `Hot Reloaded TypeScript ${shortSha}`);
  assert.equal(wfData.reloadCount, 1);
  assert.equal(wfData.playerInstanceId, initialLive.playerInstanceId, "热重载后原生 Node3D 实例身份必须保持不变");
  assert.equal(wfData.childCount, 1, "热重载不得重复创建泄漏子 Label");
  assert.deepEqual(wfData.diagnostics, []);
  assert.equal(wfData.debug.breakpointSetOk, true, "SourceMap 源码级断点设置必须成功");
  assert.equal(wfData.debug.generatedSourcePath, "Player.js");
  assert.ok(wfData.debug.generatedLine > 3, "SourceMap 必须反向解析到编译后 Player.js 行号");
  assert.equal(wfData.debug.breakpointCleared, true, "断点清除必须成功");
  checks.push({ name: "06-live-hot-reload-and-sourcemap-breakpoint", status: 0, passed: true, wfData });

  // 6. Export standalone Game.exe + run in clean-room environment without Node.js or repo in PATH!
  runSyncCheck(
    "07-cli-export-standalone",
    process.execPath,
    [cliPath, "export", blankProject, "--out", distDir, "--godot", editorBin, "--template", templateBin],
    kitDir,
  );
  const distManifest = readJson(path.join(distDir, "distribution.json"));
  assert.equal(distManifest.runtimeSha256, releaseSha);
  assert.equal(distManifest.templateSha256, officialTemplate.commonHost.sha256);
  assert.equal(sha256(path.join(distDir, "Game.exe")), distManifest.templateSha256);
  assert.equal(sha256(path.join(distDir, "godottsx_runtime.dll")), releaseSha);
  assert.equal(sha256(path.join(distDir, "Game.pck")), distManifest.pckSha256);

  const cleanRoomCwd = path.join(workDir, "clean-room-cwd");
  const cleanRoomAppData = path.join(workDir, "clean-room-appdata");
  fs.mkdirSync(cleanRoomCwd, { recursive: true });
  fs.mkdirSync(cleanRoomAppData, { recursive: true });
  const cleanEnv = {
    SystemRoot: process.env.SystemRoot || "C:\\Windows",
    WINDIR: process.env.WINDIR || "C:\\Windows",
    PATH: path.join(process.env.SystemRoot || "C:\\Windows", "System32"),
    APPDATA: cleanRoomAppData,
    LOCALAPPDATA: cleanRoomAppData,
    TEMP: cleanRoomAppData,
    TMP: cleanRoomAppData,
  };
  const standaloneRun = cp.spawnSync(
    path.join(distDir, "Game.exe"),
    ["--headless", "--", "--smoke"],
    { cwd: cleanRoomCwd, env: cleanEnv, windowsHide: true, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024 },
  );
  const standaloneLog = `${standaloneRun.stdout || ""}\n${standaloneRun.stderr || ""}`;
  writeText(path.join(workDir, "08-standalone-cleanroom-exe.log"), standaloneLog);
  assert.ifError(standaloneRun.error);
  assert.equal(standaloneRun.status, 0, `独立 Game.exe 退出码 ${standaloneRun.status}:\n${standaloneLog}`);
  assert.doesNotMatch(standaloneLog, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
  const standaloneSmoke = JSON.parse(standaloneLog.match(/^godottsx_smoke:([^\r\n]+)/m)?.[1] || "null");
  assert.equal(standaloneSmoke?.label, `Hot Reloaded TypeScript ${shortSha}`);
  assert.equal(standaloneSmoke?.scriptCount, 1);
  assert.deepEqual(standaloneSmoke?.diagnostics, []);
  checks.push({
    name: "08-standalone-cleanroom-exe",
    status: 0,
    passed: true,
    cwdOutsideDistribution: true,
    nodeAndRepositoryRemovedFromPath: true,
    smoke: standaloneSmoke,
  });

  // Update kit-manifest.json with packageWorkflowVerified = true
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
    runtimeSha256: releaseSha,
    officialEditorSha256: stdEditor.commonHost.sha256,
    officialExportTemplateSha256: officialTemplate.commonHost.sha256,
    checksCount: checks.length,
    checks,
  };
  writeJson(path.join(outRoot, "kit-verification-report.json"), summary);
  return summary;
}

function sealKitZip(kitDir, outRoot, longSessionReportPath, combinedReportPath) {
  const manifestPath = path.join(kitDir, "kit-manifest.json");
  const manifest = readJson(manifestPath);
  if (longSessionReportPath && fs.existsSync(longSessionReportPath)) {
    fs.copyFileSync(longSessionReportPath, path.join(kitDir, "qualification/canonical-long-session-report.json"));
  }
  if (combinedReportPath && fs.existsSync(combinedReportPath)) {
    fs.copyFileSync(combinedReportPath, path.join(kitDir, "qualification/combined-canonical-report.json"));
    const combined = readJson(combinedReportPath);
    manifest.windowsCanonicalCommercialClosed = Boolean(combined.windowsCanonicalCommercialClosed);
    manifest.longSessionAbsoluteMemoryClosed = Boolean(combined.longSessionAbsoluteMemoryClosed);
  }
  manifest.files = listFiles(kitDir)
    .filter(f => f !== manifestPath)
    .map(file => ({
      path: slash(path.relative(kitDir, file)),
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  writeJson(manifestPath, manifest);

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
    windowsCanonicalCommercialClosed: Boolean(manifest.windowsCanonicalCommercialClosed),
  };
  writeJson(path.join(outRoot, "kit-seal-report.json"), sealReceipt);
  return sealReceipt;
}

async function main() {
  const mode = process.argv[2] || "build-and-verify";
  const outRoot = path.resolve(
    process.argv[3] || path.join(root, `artifacts/windows-v8-public-gdextension/20261129-d6662409`),
  );
  if (mode === "build-and-verify") {
    if (fs.existsSync(outRoot)) {
      throw new Error(`输出目录已存在，请传入新目录：${outRoot}`);
    }
    fs.mkdirSync(outRoot, { recursive: true });
    const assembled = assembleKit(outRoot);
    const verified = await verifyKitWorkflow(assembled.kitDir, outRoot);
    console.log(JSON.stringify(verified, null, 2));
    return;
  }
  if (mode === "seal") {
    const shortSha = "d6662409";
    const kitDir = path.join(outRoot, `GodotTSX-${shortSha}-GDExtension-Windows-x64`);
    const sealed = sealKitZip(kitDir, outRoot, process.argv[4], process.argv[5]);
    console.log(JSON.stringify(sealed, null, 2));
    return;
  }
  throw new Error(`未知模式：${mode}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
