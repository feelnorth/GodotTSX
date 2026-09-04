const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const NATIVE_CONTAINER_CONSTRUCTORS = Object.freeze([
  "GodotArray",
  "GodotDictionary",
  "PackedByteArray",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
  "GodotPackedByteArray",
  "GodotPackedInt32Array",
  "GodotPackedInt64Array",
  "GodotPackedFloat32Array",
  "GodotPackedFloat64Array",
  "GodotPackedStringArray",
  "GodotPackedVector2Array",
  "GodotPackedVector3Array",
  "GodotPackedVector4Array",
  "GodotPackedColorArray",
]);

function buildMiniGameJsResources(options = {}) {
  const root = options.root || path.resolve(__dirname, "..", "..");
  const sourceDir = path.resolve(root, options.sourceDir || process.env.JSBRADGE_MINIGAME_RESOURCE_SOURCE_DIR || "sample-game/basketball");
  const outputDir = path.resolve(root, options.outputDir || process.env.JSBRADGE_MINIGAME_RESOURCE_OUTPUT_DIR || "godot-js-bridge-demo/build/wechatgame/jsbradge_minigame_js_resources");
  const logger = typeof options.logger === "function" ? options.logger : () => {};
  const commercial = options.commercial === true;

  if (!fs.existsSync(sourceDir)) {
    const prefix = commercial ? "商业小游戏" : "小游戏";
    throw new Error(`${prefix} JS 资源源目录不存在：${sourceDir}`);
  }
  fs.mkdirSync(outputDir, { recursive: true });

  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-minigame-resources-"));
  try {
    const tsconfigPath = path.join(sourceDir, "tsconfig.json");
    let compiledDir = sourceDir;
    let mode = "copy";
    if (fs.existsSync(tsconfigPath)) {
      runTsc(root, sourceDir, buildDir, tsconfigPath);
      compiledDir = buildDir;
      mode = "tsc";
    }

    const resources = copyJavaScriptResources(compiledDir, outputDir);
    installCommonJsPackageBoundary(outputDir);
    installJsBradgeGodotSdkModules(root, outputDir, resources);
    if (resources.length === 0) {
      const prefix = commercial ? "商业小游戏" : "小游戏";
      throw new Error(`${prefix} JS 资源构建未生成任何 JavaScript 文件：${sourceDir}`);
    }
    ensurePuertsMjsEntryAlias(outputDir, resources);
    writeManifest(outputDir, {
      sourceDir,
      mode,
      commercial,
      defaultResourceGenerated: mode.includes("default"),
      resources: resources.slice().sort(),
    });
    logger(`小游戏 JS 资源已生成：${resources.length} 个文件 -> ${outputDir}`);
    return { sourceDir, outputDir, mode, commercial, defaultResourceGenerated: mode.includes("default"), resources: resources.slice().sort() };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function installCommonJsPackageBoundary(outputDir) {
  fs.writeFileSync(
    path.join(outputDir, "package.json"),
    `${JSON.stringify({ private: true, type: "commonjs" }, null, 2)}\n`,
    "utf8",
  );
}

function runTsc(root, sourceDir, buildDir, tsconfigPath) {
  const result = runFirstAvailableTsc(root, ["-p", tsconfigPath, "--outDir", buildDir, "--rootDir", sourceDir]);
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw new Error(`TypeScript 小游戏资源编译器启动失败：${result.error.message || result.error}`);
  }
  if (result.status !== 0) {
    throw new Error(`TypeScript 小游戏资源构建失败，退出码：${result.status}。`);
  }
}

function runFirstAvailableTsc(root, args) {
  const candidates = createTscCandidates(root);
  let lastError = null;
  for (const candidate of candidates) {
    const result = childProcess.spawnSync(candidate.command, candidate.args.concat(args), {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
    });
    if (result.error && (result.error.code === "ENOENT" || result.error.code === "EINVAL")) {
      lastError = result.error;
      continue;
    }
    if (result.error) {
      throw new Error(`TypeScript 编译器执行失败：${result.error.message || result.error}`);
    }
    return result;
  }
  throw new Error(`找不到可用的 TypeScript 编译器：${lastError && lastError.message ? lastError.message : "未发现可执行文件"}。`);
}

function createTscCandidates(root) {
  const candidates = [];
  const localBin = path.join(root, "node_modules", ".bin");
  const localTypeScriptBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
  if (fs.existsSync(localTypeScriptBin)) {
    candidates.push({ command: process.execPath, args: [localTypeScriptBin] });
  }
  if (process.platform === "win32") {
    pushExistingCommand(candidates, path.join(localBin, "tsc.cmd"));
    candidates.push({ command: "npm.cmd", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "npm", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "tsc.cmd", args: [] });
    candidates.push({ command: "cmd.exe", args: ["/d", "/s", "/c", "tsc"] });
    candidates.push({ command: "tsc", args: [] });
  } else {
    pushExistingCommand(candidates, path.join(localBin, "tsc"));
    candidates.push({ command: "npm", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "tsc", args: [] });
  }
  return candidates;
}

function pushExistingCommand(candidates, command) {
  if (fs.existsSync(command)) {
    candidates.push({ command, args: [] });
  }
}

function copyJavaScriptResources(sourceDir, outputDir) {
  const resources = [];
  for (const filePath of walkFiles(sourceDir)) {
    const ext = path.extname(filePath).toLowerCase();
    if (![".js", ".mjs", ".cjs"].includes(ext)) {
      continue;
    }
    const relative = path.relative(sourceDir, filePath).replace(/\\/g, "/");
    const targetRelative = relative.endsWith(".js") ? relative : `${relative}.js`;
    const target = path.join(outputDir, targetRelative);
    assertInside(target, outputDir);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(filePath, target);
    resources.push(targetRelative);
  }
  return resources;
}

function installJsBradgeGodotSdkModules(root, outputDir, resources) {
  const ts = require(path.join(root, "node_modules", "typescript"));
  const runtimeModules = discoverSdkRuntimeModules(root, ts, "index");
  if (!runtimeModules.includes("godot-native-containers")) {
    throw new Error("小游戏 JsBradge SDK 模块图缺少 godot-native-containers 源模块。");
  }
  for (const relativePath of runtimeModules) {
    transpileSdkResource(root, outputDir, resources, ts, `js-core/${relativePath}.ts`, `${relativePath}.js`);
  }
  assertNativeContainerConstructorsGenerated(outputDir);

  const godotEntry = path.join(outputDir, "jsbradge", "godot.js");
  fs.mkdirSync(path.dirname(godotEntry), { recursive: true });
  fs.writeFileSync(godotEntry, `"use strict";\nmodule.exports = require("./index.js");\n`, "utf8");
  pushUniqueResource(resources, "jsbradge/godot.js");

  const packageGodotEntry = path.join(outputDir, "node_modules", "jsbradge", "godot.js");
  fs.mkdirSync(path.dirname(packageGodotEntry), { recursive: true });
  fs.writeFileSync(packageGodotEntry, `"use strict";\nmodule.exports = require("../../jsbradge/godot.js");\n`, "utf8");
  pushUniqueResource(resources, "node_modules/jsbradge/godot.js");
}

function assertNativeContainerConstructorsGenerated(outputDir) {
  for (const relativePath of [
    "jsbradge/godot-native-containers.js",
    "jsbradge/generated/godot.typed.generated.js",
  ]) {
    const filePath = path.join(outputDir, relativePath);
    if (!fs.existsSync(filePath)) {
      throw new Error(`小游戏 JsBradge SDK 缺少构造器生成产物：${relativePath}`);
    }
    const source = fs.readFileSync(filePath, "utf8");
    for (const constructorName of NATIVE_CONTAINER_CONSTRUCTORS) {
      if (!source.includes(constructorName)) {
        throw new Error(`小游戏 JsBradge SDK 产物 ${relativePath} 缺少构造器 ${constructorName}。`);
      }
    }
  }
}

function discoverSdkRuntimeModules(root, ts, entryModule) {
  const discovered = [];
  const visited = new Set();

  const visit = (relativeModule) => {
    const normalizedModule = normalizeModulePath(relativeModule);
    if (visited.has(normalizedModule)) {
      return;
    }
    visited.add(normalizedModule);

    const sourceRelative = `js-core/${normalizedModule}.ts`;
    const sourcePath = path.join(root, sourceRelative);
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      throw new Error(`缺少 JsBradge Godot SDK 源模块：${sourceRelative}`);
    }

    discovered.push(normalizedModule);
    const sourceText = fs.readFileSync(sourcePath, "utf8");
    const sourceFile = ts.createSourceFile(sourcePath, sourceText, ts.ScriptTarget.Latest, true);
    const sourceDir = path.posix.dirname(normalizedModule);

    for (const specifier of collectRelativeRuntimeSpecifiers(ts, sourceFile)) {
      const dependency = resolveSdkModuleSpecifier(sourceDir, specifier);
      if (dependency) {
        visit(dependency);
      }
    }
  };

  visit(entryModule);
  return discovered;
}

function collectRelativeRuntimeSpecifiers(ts, sourceFile) {
  const specifiers = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier) &&
      !isTypeOnlyModuleDeclaration(ts, node)
    ) {
      const value = node.moduleSpecifier.text;
      if (value.startsWith(".")) {
        specifiers.push(value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

function isTypeOnlyModuleDeclaration(ts, node) {
  if (node.isTypeOnly) {
    return true;
  }
  if (ts.isImportDeclaration(node)) {
    return node.importClause && node.importClause.isTypeOnly === true;
  }
  if (ts.isExportDeclaration(node)) {
    return node.isTypeOnly === true;
  }
  return false;
}

function resolveSdkModuleSpecifier(sourceDir, specifier) {
  const withoutExtension = specifier.replace(/\.(?:mjs|cjs|js|ts)$/, "");
  return normalizeModulePath(path.posix.normalize(path.posix.join(sourceDir, withoutExtension)));
}

function transpileSdkResource(root, outputDir, resources, ts, sourceRelative, outputRelative) {
  const source = path.join(root, sourceRelative);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
    throw new Error(`缺少 JsBradge Godot SDK 源模块：${sourceRelative}`);
  }
  const output = ts.transpileModule(fs.readFileSync(source, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      sourceMap: false,
      inlineSourceMap: false,
      esModuleInterop: false,
    },
    fileName: source,
    reportDiagnostics: true,
  });
  const blockingDiagnostic = (output.diagnostics || []).find((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  if (blockingDiagnostic) {
    const message = ts.flattenDiagnosticMessageText(blockingDiagnostic.messageText, "\n");
    throw new Error(`JsBradge Godot SDK 模块转译失败：${sourceRelative}：${message}`);
  }
  const targetRelative = normalizePath(path.posix.join("jsbradge", outputRelative));
  const target = path.join(outputDir, targetRelative);
  assertInside(target, outputDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const outputText = output.outputText.replace(/\bObject\.defineProperty\(exports,/g, "globalThis.Object.defineProperty(exports,");
  fs.writeFileSync(target, outputText, "utf8");
  pushUniqueResource(resources, targetRelative);
}

function pushUniqueResource(resources, resource) {
  if (!resources.includes(resource)) {
    resources.push(resource);
  }
}

function ensurePuertsMjsEntryAlias(outputDir, resources) {
  if (resources.includes("entry.mjs.js")) {
    return;
  }
  const entryJs = path.join(outputDir, "entry.js");
  if (!fs.existsSync(entryJs)) {
    return;
  }
  fs.copyFileSync(entryJs, path.join(outputDir, "entry.mjs.js"));
  resources.push("entry.mjs.js");
}

function writeManifest(outputDir, manifest) {
  fs.writeFileSync(
    path.join(outputDir, "jsbradge.minigame-resources.json"),
    `${JSON.stringify({
      generatedBy: "JsBradge build-minigame-js-resources",
      generatedAt: new Date().toISOString(),
      ...manifest,
    }, null, 2)}\n`,
    "utf8",
  );
}

function walkFiles(dir) {
  const result = [];
  if (!fs.existsSync(dir)) {
    return result;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function assertInside(target, container) {
  const relative = path.relative(container, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`拒绝写入目标目录之外：目标目录 ${container}；待写入路径 ${target}。`);
  }
}

function normalizePath(value) {
  return String(value).replace(/\\/g, "/");
}

function normalizeModulePath(value) {
  return normalizePath(value).replace(/^\.\//, "");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  buildMiniGameJsResources({
    sourceDir: args.sourceDir,
    outputDir: args.outputDir,
    logger: message => console.log(message),
  });
}

function parseArgs(args) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--src") {
      parsed.sourceDir = args[++index];
    } else if (arg === "--out") {
      parsed.outputDir = args[++index];
    } else if (arg === "--help") {
      console.log("用法：node tools/build-minigame-js-resources/build-minigame-js-resources.cjs [--src DIR] [--out DIR]");
      process.exit(0);
    } else {
      throw new Error(`未知命令行参数：${arg}`);
    }
  }
  return parsed;
}

if (require.main === module) {
  main();
}

module.exports = {
  buildMiniGameJsResources,
};
