const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { scalarizeTsVectorSource } = require("../godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");

function loadOptionalAotCompilerModules(root) {
  const compilePath = path.join(root, "tools", "godottsx-aot", "compile-ts-aot.cjs");
  const fallbackPath = path.join(root, "tools", "godottsx-aot", "wasm-module-fallback.cjs");
  if (!fs.existsSync(compilePath) || !fs.existsSync(fallbackPath)) {
    return null;
  }
  const { selectProjectPureAotFiles, compileProjectAotWasm } = require(compilePath);
  const { buildWasmModules, writeWasmAudit } = require(fallbackPath);
  return {
    selectProjectPureAotFiles,
    compileProjectAotWasm,
    buildWasmModules,
    writeWasmAudit,
  };
}

function collectRawSourceTsFiles(sourceDir) {
  const results = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === "dist" || ent.name === "build" || ent.name.startsWith(".")) {
        continue;
      }
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && ent.name.endsWith(".ts") && !ent.name.endsWith(".d.ts")) {
        const relPath = path.relative(sourceDir, full).replace(/\\/g, "/");
        const sourceText = fs.readFileSync(full, "utf8");
        results.push({ relPath, absPath: full, sourceText });
      }
    }
  };
  walk(sourceDir);
  return results;
}

function isExplicitAotSourceFile(fileInfo) {
  const norm = String(fileInfo && fileInfo.relPath || "").replace(/\\/g, "/");
  if (norm.endsWith(".d.ts")) return false;
  if (norm.endsWith(".aot.ts")) return true;
  const head = String(fileInfo && fileInfo.sourceText || "").slice(0, 512);
  return /^\s*\/\/\s*@godottsx-aot\b/m.test(head);
}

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

const VALID_BINDING_PROFILES = new Set(["compact", "speed"]);
const SPEED_ZERO_ARG_DEFAULT_BEGIN = "/* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_BEGIN */";
const SPEED_ZERO_ARG_DEFAULT_END = "/* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_END */";
const SHADOWED_JS_GLOBAL_CLASS_NAMES = Object.freeze([
  "Object",
  "Array",
  "Function",
  "Symbol",
  "Reflect",
  "Proxy",
  "Error",
  "TypeError",
  "ReferenceError",
  "RangeError",
  "SyntaxError",
  "JSON",
  "RegExp",
  "WeakRef",
  "Crypto",
  "CryptoKey",
  "Performance",
  "Promise",
  "Map",
  "Set",
  "Math",
  "Date",
  "String",
  "Number",
  "Boolean",
]);
const SHADOWED_JS_GLOBAL_CLASS_SET = new Set(SHADOWED_JS_GLOBAL_CLASS_NAMES);

function buildMiniGameJsResources(options = {}) {
  const root = options.root || path.resolve(__dirname, "..", "..");
  const sourceDir = path.resolve(root, options.sourceDir || process.env.GODOTTSX_MINIGAME_RESOURCE_SOURCE_DIR || "sample-game/runtime-probe");
  const outputDir = path.resolve(root, options.outputDir || process.env.GODOTTSX_MINIGAME_RESOURCE_OUTPUT_DIR || "godot-js-bridge-demo/build/wechatgame/godottsx_minigame_js_resources");
  const logger = typeof options.logger === "function" ? options.logger : () => {};
  const commercial = options.commercial === true;
  const bindingProfile = resolveBindingProfile(options.bindingProfile);

  if (!fs.existsSync(sourceDir)) {
    const prefix = commercial ? "商业小游戏" : "小游戏";
    throw new Error(`${prefix} JS 资源源目录不存在：${sourceDir}`);
  }
  const { validateProjectHooks } = require("../godottsx-script-metadata/lifecycle-migration.cjs");
  const { scanAllProjectTsFiles } = require("../godottsx-script-metadata/project-typescript.cjs");
  validateProjectHooks(scanAllProjectTsFiles(sourceDir));
  assertCompiledBundleResourcesComplete(sourceDir, { root });
  fs.mkdirSync(outputDir, { recursive: true });

  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-minigame-resources-"));
  try {
    const tsconfigPath = path.join(sourceDir, "tsconfig.json");
    let compiledDir = sourceDir;
    let mode = "copy";
    if (fs.existsSync(tsconfigPath)) {
      runTsc(root, sourceDir, buildDir, tsconfigPath);
      compiledDir = buildDir;
      mode = "tsc";
    }

    const resources = copyJavaScriptResources(root, compiledDir, outputDir, {
      ...options,
      sourceMode: mode,
      sourceRootDir: sourceDir,
    });
    const aotWasmSummary = maybeCompileMiniGameAotWasmModules(root, sourceDir, outputDir, options);
    installCommonJsPackageBoundary(outputDir);
    const slimContext = installGodotTSXGodotSdkModules(root, outputDir, resources, {
      bindingProfile,
      slimMiniGameGeneratedSdk: options.slimMiniGameGeneratedSdk === true,
      sourceDir,
      projectDir: options.projectDir || (path.basename(sourceDir) === "bundle" ? path.dirname(sourceDir) : ""),
    });
    if (resources.length === 0) {
      const prefix = commercial ? "商业小游戏" : "小游戏";
      throw new Error(`${prefix} JS 资源构建未生成任何 JavaScript 文件：${sourceDir}`);
    }
    ensureMiniGameMjsEntryAlias(outputDir, resources);
    writeManifest(outputDir, {
      sourceDir,
      mode,
      commercial,
      bindingProfile,
      defaultResourceGenerated: mode.includes("default"),
      resources: resources.slice().sort(),
    });
    logger(`小游戏 JS 资源已生成：${resources.length} 个文件 -> ${outputDir}`);
    return {
      sourceDir,
      outputDir,
      mode,
      commercial,
      bindingProfile,
      defaultResourceGenerated: mode.includes("default"),
      resources: resources.slice().sort(),
      referencedClasses: slimContext ? Array.from(slimContext.keptClasses).sort() : null,
      ...(aotWasmSummary ? { aotWasm: aotWasmSummary } : {}),
    };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function collectSourceAotTsFiles(root, sourceDir, options = {}, onFallback, aotModules = null) {
  const autoAotEnabled = options.autoAot !== false;
  const results = collectRawSourceTsFiles(sourceDir);
  const resolvedAot = aotModules || loadOptionalAotCompilerModules(root);
  if (!resolvedAot) {
    throw new Error("当前工具链未包含可选 AOT 编译器模块（tools/godottsx-aot）。");
  }
  return resolvedAot.selectProjectPureAotFiles(root, sourceDir, results, autoAotEnabled, onFallback);
}

function maybeCompileMiniGameAotWasmModules(root, sourceDir, outputDir, options) {
  const outWasmPath = path.join(outputDir, "godottsx_aot.wasm");
  if (options && options.disableAotWasm === true) {
    fs.rmSync(outWasmPath, { force: true });
    return null;
  }
  if (options && options.sideModuleHybridJsByRelJs && typeof options.sideModuleHybridJsByRelJs === "object") {
    fs.rmSync(outWasmPath, { force: true });
    const ts = require(path.join(root, "node_modules", "typescript"));
    const entries = Object.entries(options.sideModuleHybridJsByRelJs);
    for (const [relJs, hybridSource] of entries) {
      const outJsPath = path.join(outputDir, relJs);
      fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
      const normalizedHybrid = rewriteMiniGameGodotTsxSpecifiers(ts, hybridSource, relJs);
      fs.writeFileSync(outJsPath, normalizedHybrid, "utf8");
    }
    return {
      mode: "side-module",
      wasmFile: "godottsx_runtime.wasm",
      rewrittenModules: entries.map(([relJs]) => relJs),
    };
  }
  const aotModules = loadOptionalAotCompilerModules(root);
  if (!aotModules) {
    const rawTsFiles = collectRawSourceTsFiles(sourceDir);
    const explicitAotFiles = rawTsFiles.filter(isExplicitAotSourceFile).map((file) => file.relPath);
    if (explicitAotFiles.length > 0 || (options && options.requireAot === true)) {
      const detail = explicitAotFiles.length > 0 ? explicitAotFiles.join(", ") : sourceDir;
      throw new Error(
        `当前独立工具链未包含可选 AOT Wasm 编译器（tools/godottsx-aot），无法编译 AOT 模块：${detail}。` +
          "请改用预编译 JS bundle，或在完整源码仓库工具链中启用 AOT 编译。",
      );
    }
    fs.rmSync(outWasmPath, { force: true });
    return null;
  }
  const fallbackScripts = [];
  const onFallback = (file, reason) => fallbackScripts.push({ file: file.relPath, diagnostics: [{ reason }] });
  const candidates = collectSourceAotTsFiles(root, sourceDir, options, onFallback, aotModules);
  const { files: aotFiles, result: wasmRes } = aotModules.buildWasmModules(candidates, files => aotModules.compileProjectAotWasm({
    repoRoot: root,
    aotFiles: files,
    wasmBootstrapPath: options?.wasmBootstrapPath || "/godottsx_minigame_js_resources/godottsx_aot.wasm",
  }), onFallback);
  const auditPath = aotModules.writeWasmAudit(sourceDir, "minigame", aotFiles, fallbackScripts);
  if (!wasmRes.hasAotModules) {
    fs.rmSync(outWasmPath, { force: true });
    return null;
  }
  fs.writeFileSync(outWasmPath, wasmRes.wasmBuffer);
  const ts = require(path.join(root, "node_modules", "typescript"));
  for (const [relJs, hybridSource] of Object.entries(wasmRes.minigameHybridJsByRelJs)) {
    const outJsPath = path.join(outputDir, relJs);
    fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
    const normalizedHybrid = rewriteMiniGameGodotTsxSpecifiers(ts, hybridSource, relJs);
    fs.writeFileSync(outJsPath, normalizedHybrid, "utf8");
  }
  return {
    mode: "standalone-wasm",
    auditPath,
    wasmFile: "godottsx_aot.wasm",
    wasmBytes: wasmRes.wasmBytes,
    wasmSha256: wasmRes.wasmSha256,
    exportedFunctionCount: wasmRes.exportedFunctionCount,
    autoDetectedModules: aotFiles.filter((f) => f.autoDetected).map((f) => f.relPath),
  };
}

function installCommonJsPackageBoundary(outputDir) {
  fs.writeFileSync(
    path.join(outputDir, "package.json"),
    `${JSON.stringify({ private: true, type: "commonjs" }, null, 2)}\n`,
    "utf8",
  );
}

function runInProcessTypeScriptCompile(root, sourceDir, buildDir, tsconfigPath) {
  const tsLibPath = path.join(root, "node_modules", "typescript");
  if (!fs.existsSync(tsLibPath)) {
    throw new Error(`独立工具链缺少内建 TypeScript 编译器依赖：${tsLibPath}。`);
  }
  const ts = require(tsLibPath);
  const configRead = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (configRead.error) {
    const message = ts.flattenDiagnosticMessageText(configRead.error.messageText, "\n");
    throw new Error(`TypeScript 小游戏项目配置读取失败：${tsconfigPath}：${message}`);
  }
  const parsed = ts.parseJsonConfigFileContent(
    configRead.config,
    ts.sys,
    path.dirname(tsconfigPath),
    {
      outDir: buildDir,
      rootDir: sourceDir,
      noEmit: false,
      removeComments: true,
    },
    tsconfigPath,
  );
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
  });
  const emitResult = program.emit();
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics)
    .filter((diag) => diag.category === ts.DiagnosticCategory.Error);
  if (diagnostics.length > 0 || emitResult.emitSkipped) {
    const summary = diagnostics
      .slice(0, 8)
      .map((diag) => ts.flattenDiagnosticMessageText(diag.messageText, "\n"))
      .join("\n");
    throw new Error(`TypeScript 小游戏资源构建失败：${summary || "编译未生成输出"}。`);
  }
}

function runTsc(root, sourceDir, buildDir, tsconfigPath) {
  const localTypeScriptBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
  const localTypeScriptLib = path.join(root, "node_modules", "typescript", "lib", "typescript.js");
  if (!fs.existsSync(localTypeScriptBin) && fs.existsSync(localTypeScriptLib)) {
    runInProcessTypeScriptCompile(root, sourceDir, buildDir, tsconfigPath);
    return;
  }
  const result = runFirstAvailableTsc(root, ["-p", tsconfigPath, "--outDir", buildDir, "--rootDir", sourceDir, "--removeComments"]);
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

function resolveRewrittenMiniGameGodotTsxSpecifier(specifier, targetRelative) {
  if (typeof specifier !== "string" || specifier.length === 0) {
    return null;
  }
  const normalizedTarget = normalizeModulePath(targetRelative);
  const callerDir = path.posix.dirname(normalizedTarget);
  let sdkTarget = null;
  if (specifier === "godottsx") {
    sdkTarget = "godottsx/godot.js";
  } else if (specifier.startsWith("godottsx/") && callerDir !== ".") {
    const subpath = specifier.slice("godottsx/".length).replace(/^\/+/, "");
    if (!subpath || subpath.includes("..")) {
      return null;
    }
    const withExt = /\.(?:js|mjs|cjs|json)$/i.test(subpath) ? subpath : `${subpath}.js`;
    sdkTarget = `godottsx/${withExt}`;
  } else {
    return null;
  }
  let relativeSpecifier = path.posix.relative(callerDir, sdkTarget);
  if (!relativeSpecifier.startsWith(".")) {
    relativeSpecifier = `./${relativeSpecifier}`;
  }
  return relativeSpecifier;
}

function rewriteMiniGameGodotTsxSpecifiers(ts, sourceText, targetRelative) {
  if (typeof sourceText !== "string" || !sourceText.includes("godottsx")) {
    return sourceText;
  }
  const sourceFile = ts.createSourceFile(
    targetRelative,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const replacements = [];
  const collectLiteral = (literalNode) => {
    if (!literalNode || !ts.isStringLiteralLike(literalNode)) {
      return;
    }
    const rewritten = resolveRewrittenMiniGameGodotTsxSpecifier(literalNode.text, targetRelative);
    if (!rewritten || rewritten === literalNode.text) {
      return;
    }
    const start = literalNode.getStart(sourceFile);
    const end = literalNode.getEnd();
    const raw = sourceText.slice(start, end);
    const quote = raw.startsWith("'") ? "'" : raw.startsWith("`") ? "`" : '"';
    replacements.push({ start, end, text: `${quote}${rewritten}${quote}` });
  };
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const expr = node.expression;
      if (
        (ts.isIdentifier(expr) && expr.text === "require") ||
        expr.kind === ts.SyntaxKind.ImportKeyword
      ) {
        collectLiteral(node.arguments[0]);
      }
    } else if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      collectLiteral(node.moduleSpecifier);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (replacements.length === 0) {
    return sourceText;
  }
  replacements.sort((a, b) => b.start - a.start);
  let output = sourceText;
  for (const item of replacements) {
    output = output.slice(0, item.start) + item.text + output.slice(item.end);
  }
  return output;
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

function collectPreservedLegalBlockComments(ts, sourceText, fileName = "module.js", scriptKind = ts.ScriptKind.JS) {
  if (
    typeof sourceText !== "string" ||
    !sourceText.includes("/*") ||
    (!sourceText.includes("/*!") && !/@(?:license|preserve)\b/i.test(sourceText))
  ) {
    return [];
  }
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  return collectPreservedLegalBlockCommentsFromSourceFile(ts, sourceFile, sourceText);
}

function appendPreservedLegalBlockComments(codeText, preservedComments) {
  if (!Array.isArray(preservedComments) || preservedComments.length === 0) {
    return codeText;
  }
  const body = codeText.endsWith("\n") ? codeText : `${codeText}\n`;
  return `${body}${preservedComments.join("\n")}\n`;
}

function findMatchingSourceFileForCompiledJs(ts, sourceRootDir, relativeJsPath) {
  if (!sourceRootDir) return null;
  const stem = relativeJsPath.replace(/\.(?:js|mjs|cjs)$/i, "");
  const candidates = [
    { ext: ".ts", scriptKind: ts.ScriptKind.TS },
    { ext: ".tsx", scriptKind: ts.ScriptKind.TSX },
    { ext: ".mts", scriptKind: ts.ScriptKind.TS },
    { ext: ".cts", scriptKind: ts.ScriptKind.TS },
    { ext: ".js", scriptKind: ts.ScriptKind.JS },
    { ext: ".mjs", scriptKind: ts.ScriptKind.JS },
    { ext: ".cjs", scriptKind: ts.ScriptKind.JS },
  ];
  for (const cand of candidates) {
    const relPath = `${stem}${cand.ext}`;
    const absPath = path.join(sourceRootDir, relPath);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      return { absPath, relPath, scriptKind: cand.scriptKind };
    }
  }
  return null;
}

function stripJavaScriptComments(ts, sourceText, fileName = "module.js") {
  if (typeof sourceText !== "string" || (!sourceText.includes("//") && !sourceText.includes("/*"))) {
    return sourceText;
  }
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const preserved = collectPreservedLegalBlockCommentsFromSourceFile(ts, sourceFile, sourceText);
  const printer = ts.createPrinter({ removeComments: true });
  const printed = printer.printFile(sourceFile);
  return appendPreservedLegalBlockComments(printed, preserved);
}

function copyJavaScriptResources(root, sourceDir, outputDir, options = {}) {
  const resources = [];
  let cachedTs = null;
  const loadTs = () => {
    if (!cachedTs) {
      cachedTs = require(path.join(root, "node_modules", "typescript"));
    }
    return cachedTs;
  };
  const scalarizeVectors = Boolean(options && options.scalarizeVectors === true);
  const stripCopiedComments = options && options.sourceMode === "copy" && options.removeComments !== false;
  const preserveTscLegalComments =
    options && options.sourceMode === "tsc" && options.removeComments !== false && Boolean(options.sourceRootDir);
  for (const filePath of walkFiles(sourceDir)) {
    const ext = path.extname(filePath).toLowerCase();
    if (![".js", ".mjs", ".cjs"].includes(ext)) {
      continue;
    }
    const relative = path.relative(sourceDir, filePath).replace(/\\/g, "/");
    // 跳过源 bundle 目录中已预拷贝的 GodotTSX SDK 副本，避免 12MB godot.full.generated.js 破坏下游按需裁剪
    if (relative.startsWith("godottsx/") || relative.startsWith("node_modules/godottsx/")) {
      continue;
    }
    const targetRelative = relative.endsWith(".js") ? relative : `${relative}.js`;
    const target = path.join(outputDir, targetRelative);
    assertInside(target, outputDir);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    let rawJs = null;
    if (scalarizeVectors) {
      const ts = loadTs();
      rawJs = fs.readFileSync(filePath, "utf8");
      const lowered = scalarizeTsVectorSource({
        ts,
        sourceText: rawJs,
        fileName: targetRelative,
        isJavaScript: true,
      });
      rawJs = lowered.transformed ? lowered.code : rawJs;
    }
    if (stripCopiedComments) {
      const textBeforeStrip = rawJs !== null ? rawJs : fs.readFileSync(filePath, "utf8");
      if (textBeforeStrip.includes("//") || textBeforeStrip.includes("/*")) {
        rawJs = stripJavaScriptComments(loadTs(), textBeforeStrip, targetRelative);
      }
    } else if (preserveTscLegalComments) {
      const ts = loadTs();
      const matched = findMatchingSourceFileForCompiledJs(ts, options.sourceRootDir, relative);
      if (matched) {
        const origSrc = fs.readFileSync(matched.absPath, "utf8");
        const preserved = collectPreservedLegalBlockComments(ts, origSrc, matched.relPath, matched.scriptKind);
        if (preserved.length > 0) {
          const textBeforeAppend = rawJs !== null ? rawJs : fs.readFileSync(filePath, "utf8");
          rawJs = appendPreservedLegalBlockComments(textBeforeAppend, preserved);
        }
      }
    }
    if (rawJs !== null) {
      const finalText = rawJs.includes("godottsx")
        ? rewriteMiniGameGodotTsxSpecifiers(loadTs(), rawJs, targetRelative)
        : rawJs;
      fs.writeFileSync(target, finalText, "utf8");
    } else {
      const sourceText = fs.readFileSync(filePath, "utf8");
      const rewritten = sourceText.includes("godottsx")
        ? rewriteMiniGameGodotTsxSpecifiers(loadTs(), sourceText, targetRelative)
        : sourceText;
      if (rewritten !== sourceText) {
        fs.writeFileSync(target, rewritten, "utf8");
      } else {
        fs.copyFileSync(filePath, target);
      }
    }
    resources.push(targetRelative);
  }
  return resources;
}

function installGodotTSXGodotSdkModules(root, outputDir, resources, options = {}) {
  const bindingProfile = resolveBindingProfile(options.bindingProfile);
  const sourceSdkEntry = path.join(root, "js-core", "index.ts");
  if (!fs.existsSync(sourceSdkEntry)) {
    const { installStandalonePrebuiltSdkModules } = require("./standalone-sdk.cjs");
    return installStandalonePrebuiltSdkModules(
      root,
      outputDir,
      resources,
      {
        ...options,
        bindingProfile,
      },
      {
        CORE_MINIGAME_KEPT_GODOT_CLASSES,
        SHADOWED_JS_GLOBAL_CLASS_SET,
        assertInside,
        assertNativeContainerConstructorsGenerated,
        createLazyMiniGameGodotClassesSource,
        normalizePath,
        pushUniqueResource,
        resolveBindingProfile,
        speedDirectNativeConstructorExportsSource,
      },
    );
  }
  const slimContext = options.slimMiniGameGeneratedSdk === true
    ? createMiniGameGeneratedSdkSlimContext(root, outputDir, resources, {
      sourceDir: options.sourceDir,
      projectDir: options.projectDir,
      extraIdentifiers: options.extraIdentifiers,
      keepAllMembersOnKeptClasses: options.keepAllMembersOnKeptClasses,
      keepAllBuiltinFacades: options.keepAllBuiltinFacades,
    })
    : null;
  const ts = require(path.join(root, "node_modules", "typescript"));
  const runtimeModules = discoverSdkRuntimeModules(root, ts, "index");
  if (!runtimeModules.includes("godot-native-containers")) {
    throw new Error("小游戏 GodotTSX SDK 模块图缺少 godot-native-containers 源模块。");
  }
  for (const relativePath of runtimeModules) {
    transpileSdkResource(root, outputDir, resources, ts, `js-core/${relativePath}.ts`, `${relativePath}.js`, {
      bindingProfile,
      slimContext,
    });
  }
  assertNativeContainerConstructorsGenerated(outputDir);

  const godotEntry = path.join(outputDir, "godottsx", "godot.js");
  fs.mkdirSync(path.dirname(godotEntry), { recursive: true });
  fs.writeFileSync(godotEntry, `"use strict";\nmodule.exports = require("./index.js");\n`, "utf8");
  pushUniqueResource(resources, "godottsx/godot.js");

  const packageGodotEntry = path.join(outputDir, "node_modules", "godottsx", "godot.js");
  fs.mkdirSync(path.dirname(packageGodotEntry), { recursive: true });
  fs.writeFileSync(packageGodotEntry, `"use strict";\nmodule.exports = require("../../godottsx/godot.js");\n`, "utf8");
  pushUniqueResource(resources, "node_modules/godottsx/godot.js");
  return slimContext;
}

function assertNativeContainerConstructorsGenerated(outputDir) {
  for (const relativePath of [
    "godottsx/godot-native-containers.js",
    "godottsx/generated/godot.typed.generated.js",
  ]) {
    const filePath = path.join(outputDir, relativePath);
    if (!fs.existsSync(filePath)) {
      throw new Error(`小游戏 GodotTSX SDK 缺少构造器生成产物：${relativePath}`);
    }
    const source = fs.readFileSync(filePath, "utf8");
    for (const constructorName of NATIVE_CONTAINER_CONSTRUCTORS) {
      if (!source.includes(constructorName)) {
        throw new Error(`小游戏 GodotTSX SDK 产物 ${relativePath} 缺少构造器 ${constructorName}。`);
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
      throw new Error(`缺少 GodotTSX Godot SDK 源模块：${sourceRelative}`);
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

function transpileSdkResource(root, outputDir, resources, ts, sourceRelative, outputRelative, options = {}) {
  const source = path.join(root, sourceRelative);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
    throw new Error(`缺少 GodotTSX Godot SDK 源模块：${sourceRelative}`);
  }
  const bindingProfile = resolveBindingProfile(options.bindingProfile);
  let sourceText = fs.readFileSync(source, "utf8");
  if (sourceRelative === "js-core/generated/godot.typed.generated.ts") {
    sourceText = materializeSpeedOnlyGeneratedSource(sourceText, bindingProfile);
  }
  if (options.slimContext) {
    sourceText = slimGeneratedSdkSourceForMiniGame(sourceRelative, sourceText, options.slimContext);
  }
  const shadowedGlobalRenames =
    sourceRelative === "js-core/generated/godot.typed.generated.ts" ||
    sourceRelative === "js-core/generated/godot.full.generated.ts"
      ? avoidShadowingJsGlobalClassesInGeneratedTs(sourceText)
      : { sourceText, renamedClasses: [] };
  sourceText = shadowedGlobalRenames.sourceText;
  const output = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: options.slimContext ? ts.ScriptTarget.ES2019 : ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      removeComments: true,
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
    throw new Error(`GodotTSX Godot SDK 模块转译失败：${sourceRelative}：${message}`);
  }
  const targetRelative = normalizePath(path.posix.join("godottsx", outputRelative));
  const target = path.join(outputDir, targetRelative);
  assertInside(target, outputDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let outputText = output.outputText.replace(/\bObject\.defineProperty\(exports,/g, "globalThis.Object.defineProperty(exports,");
  if (shadowedGlobalRenames.renamedClasses.length > 0) {
    outputText += `\n${createShadowedGlobalClassExportsSource(shadowedGlobalRenames.renamedClasses)}\n`;
  }
  if (sourceRelative === "js-core/generated/godot.typed.generated.ts" && options.slimContext) {
    outputText += `\n${createLazyMiniGameGodotClassesSource(options.slimContext.lazyClassSpecs)}\n`;
  }
  if (sourceRelative === "js-core/generated/godot.typed.generated.ts" && bindingProfile === "speed") {
    outputText += `\n${speedDirectNativeConstructorExportsSource(outputText)}\n`;
  } else if (sourceRelative === "js-core/index.ts" && bindingProfile === "speed") {
    outputText = speedFlattenIndexReexports(outputText);
  }
  if (options.slimContext) {
    outputText = outputText
      .split(/\r?\n/)
      .map(line => line.replace(/^[ \t]+/, ""))
      .filter(Boolean)
      .join("\n") + "\n";
  }
  fs.writeFileSync(target, outputText, "utf8");
  pushUniqueResource(resources, targetRelative);
}

function avoidShadowingJsGlobalClassesInGeneratedTs(sourceText) {
  const renameMap = new Map();
  const lines = sourceText.split(/\r?\n/);
  for (const line of lines) {
    const headerMatch = /^export class ([A-Za-z0-9_]+)(?: extends ([A-Za-z0-9_]+))? \{$/.exec(line);
    if (!headerMatch) continue;
    const className = headerMatch[1];
    if (SHADOWED_JS_GLOBAL_CLASS_SET.has(className) && !renameMap.has(className)) {
      renameMap.set(className, `__Godot${className}`);
    }
  }
  if (renameMap.size === 0) {
    return { sourceText, renamedClasses: [] };
  }
  const renamedClasses = Array.from(renameMap.entries()).map(([exportName, localName]) => ({
    exportName,
    localName,
  }));
  const rewrittenLines = lines.map((line) => {
    const headerMatch = /^(export )?class ([A-Za-z0-9_]+)(?: extends ([A-Za-z0-9_]+))? \{$/.exec(line);
    if (headerMatch) {
      const exportPrefix = headerMatch[1] || "";
      const className = headerMatch[2];
      const baseName = headerMatch[3];
      const renamedClass = renameMap.get(className);
      const nextName = renamedClass || className;
      const nextExportPrefix = renamedClass ? "" : exportPrefix;
      const nextBase = baseName ? renameMap.get(baseName) || baseName : "";
      const extendsClause = baseName ? ` extends ${nextBase}` : "";
      return `${nextExportPrefix}class ${nextName}${extendsClause} {`;
    }
    return line;
  });
  let rewritten = rewrittenLines.join("\n");
  const escapedNames = renamedClasses.map((entry) => entry.exportName).join("|");
  const wrapPattern = new RegExp(`(\\b(?:wrapTypedGodotObject|wrapTypedObject)\\s*\\(\\s*)(${escapedNames})(\\s*,)`, "g");
  rewritten = rewritten.replace(wrapPattern, (match, prefix, name, suffix) => `${prefix}${renameMap.get(name)}${suffix}`);
  return { sourceText: rewritten, renamedClasses };
}

function createShadowedGlobalClassExportsSource(renamedClasses) {
  const lines = [];
  for (const { exportName, localName } of renamedClasses) {
    lines.push(
      `globalThis.Object.defineProperty(${localName}, "name", { value: ${JSON.stringify(exportName)}, configurable: true });`,
      `exports.${exportName} = ${localName};`,
    );
  }
  return lines.join("\n");
}

function transformTranspiledGeneratedClassesToLazy(transpiledSource) {
  const lines = transpiledSource.split(/\r?\n/);
  const lazyClassSet = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^class ([A-Za-z0-9_]+) extends ([A-Za-z0-9_.]+) \{$/.exec(lines[i]);
    if (m) {
      lazyClassSet.add(m[1]);
    }
  }
  if (lazyClassSet.size === 0) {
    return transpiledSource;
  }

  const wrapRe = /(wrapTypedGodotObject\)\(|this\.wrapTypedObject\()([A-Za-z0-9_]+)(,)/g;
  const out = [];
  let emittedHelper = false;
  let i = 0;
  while (i < lines.length) {
    const m = /^class ([A-Za-z0-9_]+) extends ([A-Za-z0-9_.]+) \{$/.exec(lines[i]);
    if (!m) {
      out.push(lines[i]);
      i += 1;
      continue;
    }
    const className = m[1];
    const baseExpr = m[2];
    let end = i + 1;
    while (end < lines.length && lines[end] !== "}") {
      end += 1;
    }
    if (end >= lines.length) {
      out.push(lines[i]);
      i += 1;
      continue;
    }
    const staticLines = [];
    let tail = end + 1;
    const exportAssignLine = `exports.${className} = ${className};`;
    const staticPrefix = `${className}.`;
    while (tail < lines.length) {
      const tl = lines[tail];
      if (tl === exportAssignLine) {
        tail += 1;
        continue;
      }
      if (tl.startsWith(staticPrefix)) {
        staticLines.push(tl);
        tail += 1;
        continue;
      }
      break;
    }

    if (!emittedHelper) {
      emittedHelper = true;
      out.push(
        "const _gdDefLazy = function(name, getter) {",
        "  globalThis.Object.defineProperty(exports, name, {",
        "    enumerable: true,",
        "    configurable: true,",
        "    get: function() {",
        "      const v = getter();",
        "      globalThis.Object.defineProperty(this, name, { value: v, enumerable: true, configurable: true, writable: true });",
        "      if (this !== exports) {",
        "        globalThis.Object.defineProperty(exports, name, { value: v, enumerable: true, configurable: true, writable: true });",
        "      }",
        "      return v;",
        "    },",
        "    set: function(v) {",
        "      globalThis.Object.defineProperty(this, name, { value: v, enumerable: true, configurable: true, writable: true });",
        "    }",
        "  });",
        "};",
      );
    }

    const nextBaseExpr = lazyClassSet.has(baseExpr) ? `_lc_${baseExpr}()` : baseExpr;
    out.push(`let _lv_${className};`);
    out.push(`function _lc_${className}() {`);
    out.push(`  if (_lv_${className} !== undefined) return _lv_${className};`);
    out.push(`  class ${className} extends ${nextBaseExpr} {`);
    for (let k = i + 1; k < end; k += 1) {
      const bodyLine = lines[k].replace(wrapRe, (full, prefix, targetName, comma) =>
        targetName !== className && lazyClassSet.has(targetName)
          ? `${prefix}_lc_${targetName}()${comma}`
          : full,
      );
      out.push(bodyLine);
    }
    out.push("  }");
    for (const sl of staticLines) {
      out.push(`  ${sl}`);
    }
    out.push(`  return (_lv_${className} = ${className});`);
    out.push("}");
    out.push(`_gdDefLazy(${JSON.stringify(className)}, _lc_${className});`);
    i = tail;
  }

  return out.join("\n");
}

function speedFlattenIndexReexports(transpiledSource) {
  let out = transpiledSource.replace(
    /^"use strict";\r?\n/,
    `"use strict";\nexports.__jsbDictA = 0; exports.__jsbDictB = 0; delete exports.__jsbDictA; delete exports.__jsbDictB;\n`,
  );
  out = out.replace(
    /var __createBinding =[\s\S]*?\}\)\);\r?\n/,
    `var __createBinding = function(o, m, k, k2) {\n` +
      `    if (k2 === undefined) k2 = k;\n` +
      `    if (k2 === "activeGodotRuntimeBridge") {\n` +
      `      globalThis.Object.defineProperty(o, k2, { enumerable: true, configurable: true, get: function() { return m[k]; } });\n` +
      `      return;\n` +
      `    }\n` +
      `    var d = globalThis.Object.getOwnPropertyDescriptor(m, k);\n` +
      `    if (d && d.get) {\n` +
      `      globalThis.Object.defineProperty(o, k2, d.configurable ? d : { enumerable: true, configurable: true, get: d.get });\n` +
      `      return;\n` +
      `    }\n` +
      `    o[k2] = m[k];\n` +
      `};\n`,
  );
  out = out.replace(
    /globalThis\.Object\.defineProperty\(exports,\s*"([A-Za-z0-9_]+)",\s*\{\s*enumerable:\s*true,\s*get:\s*function\s*\(\)\s*\{\s*return\s+([A-Za-z0-9_.]+);\s*\}\s*\}\);/g,
    (match, propName, targetExpr) =>
      propName === "activeGodotRuntimeBridge" ? match : `exports.${propName} = ${targetExpr};`,
  );
  return `${out}\n`;
}

function speedDirectNativeConstructorExportsSource(transpiledSource) {
  const constructibleClasses = [];
  const seen = new Set();
  const pattern = /bridge\.constructObject\([^,]+,\s*"([A-Za-z_][A-Za-z0-9_]*)"\)/g;
  let match;
  while ((match = pattern.exec(transpiledSource)) !== null) {
    const className = match[1];
    if (!seen.has(className)) {
      seen.add(className);
      constructibleClasses.push(className);
    }
  }
  const specsMatch = /const specs = (\{[^\r\n]+\});/.exec(transpiledSource);
  if (specsMatch) {
    try {
      const specs = JSON.parse(specsMatch[1]);
      for (const [className, spec] of Object.entries(specs)) {
        if (Array.isArray(spec) && spec[2] === 1 && !seen.has(className)) {
          seen.add(className);
          constructibleClasses.push(className);
        }
      }
    } catch {
      // ignore non-JSON specs expressions
    }
  }
  return [
    "(function bindSpeedDirectNativeTypedConstructors(moduleExports, names) {",
    "  const ns = globalThis.__godottsxTypedGodot;",
    "  if (!ns || ns.directNativeObjectInstances !== true) return;",
    "  const JSObject = globalThis.Object;",
    "  const hasInstSym = globalThis.Symbol && globalThis.Symbol.hasInstance;",
    "  const fnHasInst = hasInstSym ? globalThis.Function.prototype[hasInstSym] : null;",
    "  function copyStaticProps(jsClass, fastCtor, className) {",
    "    const props = JSObject.getOwnPropertyNames(jsClass);",
    "    for (let i = 0; i < props.length; i += 1) {",
    "      const prop = props[i];",
    "      if (prop === \"length\" || prop === \"name\" || prop === \"prototype\") continue;",
    "      const desc = JSObject.getOwnPropertyDescriptor(jsClass, prop);",
    "      if (desc) JSObject.defineProperty(fastCtor, prop, desc);",
    "    }",
    "    JSObject.defineProperty(fastCtor, \"name\", { value: className, configurable: true });",
    "    return fastCtor;",
    "  }",
    "  function wrapOne(className) {",
    "    const origDesc = JSObject.getOwnPropertyDescriptor(moduleExports, className);",
    "    if (!origDesc) return;",
    "    let fastCtor = null;",
    "    function buildFastCtor() {",
    "      if (fastCtor !== null) return fastCtor;",
    "      const origClass = origDesc.get ? origDesc.get.call(moduleExports) : origDesc.value;",
    "      let resolved = null;",
    "      function resolveTarget() {",
    "        if (resolved === null) {",
    "          const n = ns[className];",
    "          resolved = typeof n === \"function\" ? n : origClass;",
    "          ctor.prototype = resolved.prototype;",
    "        }",
    "        return resolved;",
    "      }",
    "      function ctor() {",
    "        if (!new.target) throw new TypeError(\"Typed Godot constructors require new.\");",
    "        const c = resolveTarget();",
    "        return new c();",
    "      }",
    "      if (hasInstSym && fnHasInst) {",
    "        JSObject.defineProperty(ctor, hasInstSym, {",
    "          value: function(inst) { return fnHasInst.call(resolveTarget(), inst); },",
    "          configurable: true",
    "        });",
    "      }",
    "      fastCtor = copyStaticProps(origClass, ctor, className);",
    "      return fastCtor;",
    "    }",
    "    JSObject.defineProperty(moduleExports, className, {",
    "      enumerable: true,",
    "      configurable: true,",
    "      get: function() {",
    "        const v = buildFastCtor();",
    "        JSObject.defineProperty(this, className, { value: v, enumerable: true, configurable: true, writable: true });",
    "        if (this !== moduleExports) {",
    "          JSObject.defineProperty(moduleExports, className, { value: v, enumerable: true, configurable: true, writable: true });",
    "        }",
    "        return v;",
    "      },",
    "      set: function(v) {",
    "        fastCtor = v;",
    "        JSObject.defineProperty(this, className, { value: v, enumerable: true, configurable: true, writable: true });",
    "      }",
    "    });",
    "  }",
    "  for (let i = 0; i < names.length; i += 1) wrapOne(names[i]);",
    `})(exports, ${JSON.stringify(constructibleClasses)});`,
  ].join("\n");
}

let cachedSpeedTypedIds = null;
function loadSpeedTypedIds() {
  if (cachedSpeedTypedIds !== null) {
    return cachedSpeedTypedIds;
  }
  const vm = require("node:vm");
  const idsFile = path.resolve(__dirname, "..", "..", "js-core", "generated", "godot.typed.ids.ts");
  const raw = fs.readFileSync(idsFile, "utf8")
    .replace(/export const /g, "this.")
    .replace(/ as const;/g, ";");
  const sandbox = {};
  vm.runInNewContext(raw, sandbox, { filename: idsFile });
  cachedSpeedTypedIds = {
    classIds: sandbox.GODOT_TYPED_CLASS_IDS || {},
    methodIds: sandbox.GODOT_TYPED_METHOD_IDS || {},
    propertyIds: sandbox.GODOT_TYPED_PROPERTY_IDS || {},
    signalIds: sandbox.GODOT_TYPED_SIGNAL_IDS || {},
  };
  return cachedSpeedTypedIds;
}

function resolveBindingProfile(value) {
  const raw =
    value === undefined || value === null || value === ""
      ? String(process.env.GODOTTSX_BINDING_PROFILE || "").trim() || "compact"
      : String(value);
  if (!VALID_BINDING_PROFILES.has(raw)) {
    throw new Error(`小游戏 JS 资源 binding profile 无效：${raw}；只允许 compact 或 speed。`);
  }
  return raw;
}

function materializeSpeedOnlyGeneratedSource(sourceText, bindingProfile) {
  const includeSpeed = resolveBindingProfile(bindingProfile) === "speed";
  let cursor = 0;
  let blockCount = 0;
  let result = "";
  while (true) {
    const beginIndex = sourceText.indexOf(SPEED_ZERO_ARG_DEFAULT_BEGIN, cursor);
    if (beginIndex < 0) {
      result += sourceText.slice(cursor);
      break;
    }
    const beginLineStart = sourceText.lastIndexOf("\n", beginIndex) + 1;
    const beginLineEnd = sourceText.indexOf("\n", beginIndex);
    if (beginLineEnd < 0) {
      throw new Error("生成的 typed facade speed marker 缺少换行结束符。");
    }
    const endIndex = sourceText.indexOf(SPEED_ZERO_ARG_DEFAULT_END, beginLineEnd + 1);
    if (endIndex < 0) {
      throw new Error("生成的 typed facade speed marker 缺少结束标记。");
    }
    const endLineStart = sourceText.lastIndexOf("\n", endIndex) + 1;
    const endLineEnd = sourceText.indexOf("\n", endIndex);
    const endBoundary = endLineEnd < 0 ? sourceText.length : endLineEnd + 1;
    result += sourceText.slice(cursor, beginLineStart);
    if (includeSpeed) {
      result += sourceText.slice(beginLineEnd + 1, endLineStart);
    }
    cursor = endBoundary;
    blockCount += 1;
  }
  if (blockCount === 0) {
    throw new Error("typed facade 未找到 speed-only zero-arg marker；拒绝生成未分 profile 的 SDK 资源。");
  }
  if (includeSpeed && result.includes('import { TypedGodotObject, wrapTypedGodotObject,') && !result.includes('callSpeedSingleton0')) {
    result = result.replace(
      'import { TypedGodotObject, wrapTypedGodotObject,',
      'import { TypedGodotObject, wrapTypedGodotObject, callSpeedSingleton0, callSpeedSingleton1, callSpeedSingleton2, callSpeedSingleton3, callSpeedSingleton4, callSpeedSingletonOpt1, callSpeedSingletonOpt2, callSpeedSingletonOpt3, callSpeedSingletonOpt4, callSpeedSingletonVarargs,',
    );
    result = result.replace(
      /getGodotRuntimeBridge\(\)\.callSingletonTypedMethod\((GODOT_TYPED_CLASS_IDS\.[A-Za-z0-9_]+),\s*(GODOT_TYPED_METHOD_IDS\[[^\]]+\]),\s*\[([A-Za-z0-9_,\s]*)\]\.slice\(0,\s*arguments\.length\)\)/g,
      (_match, classExpr, methodExpr, argList) => {
        const trimmed = String(argList || "").trim();
        if (!trimmed) {
          return `callSpeedSingleton0(${classExpr}, ${methodExpr})`;
        }
        const count = trimmed.split(",").length;
        if (count >= 1 && count <= 4) {
          return `callSpeedSingletonOpt${count}(${classExpr}, ${methodExpr}, arguments.length, ${trimmed})`;
        }
        return `callSpeedSingletonVarargs(${classExpr}, ${methodExpr}, arguments)`;
      },
    );
    result = result.replace(
      /getGodotRuntimeBridge\(\)\.callSingletonTypedMethod\((GODOT_TYPED_CLASS_IDS\.[A-Za-z0-9_]+),\s*(GODOT_TYPED_METHOD_IDS\[[^\]]+\]),\s*\[([A-Za-z0-9_,\s]*)\]\)/g,
      (_match, classExpr, methodExpr, argList) => {
        const trimmed = String(argList || "").trim();
        if (!trimmed) {
          return `callSpeedSingleton0(${classExpr}, ${methodExpr})`;
        }
        const count = trimmed.split(",").length;
        if (count <= 4) {
          return `callSpeedSingleton${count}(${classExpr}, ${methodExpr}, ${trimmed})`;
        }
        return _match;
      },
    );
    const ids = loadSpeedTypedIds();
    result = result.replace(/\bGODOT_TYPED_CLASS_IDS\.([A-Za-z0-9_]+)\b/g, (m, key) => {
      const v = ids.classIds[key];
      return typeof v === "number" ? String(v) : m;
    });
    result = result.replace(/\bGODOT_TYPED_(METHOD|PROPERTY|SIGNAL)_IDS\["([^"]+)"\]/g, (m, kind, key) => {
      const table = kind === "METHOD" ? ids.methodIds : (kind === "PROPERTY" ? ids.propertyIds : ids.signalIds);
      const v = table[key];
      return typeof v === "number" ? String(v) : m;
    });
  }
  return result;
}

function pushUniqueResource(resources, resource) {
  if (!resources.includes(resource)) {
    resources.push(resource);
  }
}

function ensureMiniGameMjsEntryAlias(outputDir, resources) {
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
    path.join(outputDir, "godottsx.minigame-resources.json"),
    `${JSON.stringify({
      generatedBy: "GodotTSX build-minigame-js-resources",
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

const CORE_MINIGAME_KEPT_GODOT_CLASSES = Object.freeze([
  "Object",
  "RefCounted",
  "Resource",
  "Node",
  "Input",
]);

function createMiniGameGeneratedSdkSlimContext(root, outputDir, userResources, extraOptions = {}) {
  const keepAllMembersOnKeptClasses = Boolean(extraOptions && extraOptions.keepAllMembersOnKeptClasses);
  const keepAllBuiltinFacades = Boolean(extraOptions && extraOptions.keepAllBuiltinFacades);
  const referencedIdentifiers = new Set(CORE_MINIGAME_KEPT_GODOT_CLASSES);
  if (extraOptions && extraOptions.extraIdentifiers) {
    for (const id of extraOptions.extraIdentifiers) {
      referencedIdentifiers.add(id);
    }
  }
  const scanContentIdentifiers = (content) => {
    for (const match of content.matchAll(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g)) {
      referencedIdentifiers.add(match[0]);
    }
    // 识别 listenSignal(target, "signal_name", ...) 字符串信号名，保留对应的 Typed ABI v2 connect<Pascal>/disconnect<Pascal>
    for (const sigMatch of content.matchAll(/\blistenSignal\s*(?:<[^>]*>)?\s*\([^,]+,\s*["'`]([a-z0-9_]+)["'`]/g)) {
      const pascal = sigMatch[1].replace(/(^|_)([a-z0-9])/g, (_, __, ch) => ch.toUpperCase());
      if (pascal) {
        referencedIdentifiers.add(`connect${pascal}`);
        referencedIdentifiers.add(`disconnect${pascal}`);
      }
    }
  };

  const behaviourRuntimePath = path.join(root, "js-core", "behaviour-runtime.ts");
  if (fs.existsSync(behaviourRuntimePath)) {
    scanContentIdentifiers(fs.readFileSync(behaviourRuntimePath, "utf8"));
  }
  // 同步扫描工程原始 .ts 源码，避免 TypeScript 编译擦除纯类型导入（如 @gdnode 标注的 Timer / Area3D / PathFollow3D）被误裁剪
  const tsScanRoot =
    (extraOptions && extraOptions.projectDir && fs.existsSync(extraOptions.projectDir)
      ? extraOptions.projectDir
      : extraOptions && extraOptions.sourceDir && fs.existsSync(extraOptions.sourceDir)
        ? extraOptions.sourceDir
        : "");
  if (tsScanRoot) {
    const { scanAllProjectTsFiles } = require("../godottsx-script-metadata/project-typescript.cjs");
    for (const tsFile of scanAllProjectTsFiles(tsScanRoot)) {
      if (tsFile && tsFile.absPath && fs.existsSync(tsFile.absPath)) {
        scanContentIdentifiers(fs.readFileSync(tsFile.absPath, "utf8"));
      }
    }
  }
  for (const relativePath of userResources) {
    const filePath = path.isAbsolute(relativePath) ? relativePath : path.join(outputDir, relativePath);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    scanContentIdentifiers(fs.readFileSync(filePath, "utf8"));
  }

  const ids = loadSpeedTypedIds();
  const typedGeneratedPath = path.join(root, "js-core", "generated", "godot.typed.generated.ts");
  const typedGeneratedSource = fs.readFileSync(typedGeneratedPath, "utf8");
  const lines = typedGeneratedSource.split(/\r?\n/);
  const classBlocks = new Map();
  const parentByClass = new Map();
  const constructibleByClass = new Map();
  const classOrder = [];

  for (let i = 0; i < lines.length; i += 1) {
    const headerMatch = /^export class ([A-Za-z0-9_]+)(?: extends ([A-Za-z0-9_]+))? \{$/.exec(lines[i]);
    if (!headerMatch) {
      continue;
    }
    const className = headerMatch[1];
    const baseName = headerMatch[2] || "";
    let endIndex = i + 1;
    let isProtectedCtor = false;
    while (endIndex < lines.length && lines[endIndex] !== "}") {
      if (lines[endIndex].startsWith("  protected constructor(")) {
        isProtectedCtor = true;
      }
      endIndex += 1;
    }
    classOrder.push(className);
    if (baseName && baseName !== "TypedGodotObject") {
      parentByClass.set(className, baseName);
    }
    constructibleByClass.set(className, !isProtectedCtor);
    classBlocks.set(className, lines.slice(i, Math.min(endIndex + 1, lines.length)));
    i = endIndex;
  }

  const knownClasses = new Set(classOrder);
  const keptClasses = new Set();
  const visitClass = (className) => {
    if (!className || !knownClasses.has(className) || keptClasses.has(className)) {
      return;
    }
    keptClasses.add(className);
    const parent = parentByClass.get(className);
    if (parent) {
      visitClass(parent);
    }
  };
  for (const identifier of referencedIdentifiers) {
    if (knownClasses.has(identifier)) {
      visitClass(identifier);
    }
  }
  if (referencedIdentifiers.has("TransformBatch3D")) {
    visitClass("Node3D");
  }
  if (referencedIdentifiers.has("TransformBatch2D")) {
    visitClass("Node2D");
  }

  // Pull in any return-type classes wrapped inside kept members of kept classes.
  if (!keepAllMembersOnKeptClasses) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const className of Array.from(keptClasses)) {
        const block = classBlocks.get(className);
        if (!block) continue;
        const prunedBlock = pruneTypedClassMemberLines(block, referencedIdentifiers).join("\n");
        for (const wrapMatch of prunedBlock.matchAll(/wrapTyped(?:Godot)?Object\(([A-Za-z0-9_]+)\s*,/g)) {
          const retClass = wrapMatch[1];
          if (knownClasses.has(retClass) && !keptClasses.has(retClass)) {
            visitClass(retClass);
            changed = true;
          }
        }
      }
    }
  } else {
    // When keeping all members on kept classes, any non-kept return-type class wrapped via
    // wrapTypedGodotObject(RetClass, ...) is automatically served by lazyClassSpecs dynamic stubs
    // (and in speed mode by native __godottsxTypedGodot), avoiding transitive explosion from Node.getWindow() -> Window -> Theme -> etc.!
  }

  const lazyClassSpecs = {};
  for (const className of classOrder) {
    if (keptClasses.has(className)) {
      continue;
    }
    const classId = ids.classIds[className];
    if (typeof classId !== "number") {
      continue;
    }
    lazyClassSpecs[className] = [
      classId,
      parentByClass.get(className) || "",
      constructibleByClass.get(className) ? 1 : 0,
    ];
  }

  // Compute kept exports from godot.full.generated.ts for godot.full.public.ts synchronization.
  const fullGeneratedPath = path.join(root, "js-core", "generated", "godot.full.generated.ts");
  const keptFullExports = collectKeptFullGeneratedExports(
    fs.readFileSync(fullGeneratedPath, "utf8"),
    referencedIdentifiers,
    keepAllBuiltinFacades,
  );

  return {
    ids,
    keptClasses,
    keptFullExports,
    lazyClassSpecs,
    referencedIdentifiers,
    keepAllMembersOnKeptClasses,
    keepAllBuiltinFacades,
  };
}

function slimGeneratedSdkSourceForMiniGame(sourceRelative, sourceText, slimContext) {
  if (sourceRelative === "js-core/generated/godot.typed.generated.ts") {
    return slimTypedGeneratedClasses(sourceText, slimContext);
  }
  if (sourceRelative === "js-core/generated/godot.full.generated.ts") {
    return slimFullGeneratedClasses(sourceText, slimContext);
  }
  if (sourceRelative === "js-core/generated/godot.full.public.ts") {
    return slimFullPublicReexports(sourceText, slimContext.keptFullExports);
  }
  if (
    sourceRelative === "js-core/generated/godot.typed.ids.ts" ||
    sourceRelative === "js-core/generated/godot.full.ids.ts"
  ) {
    return slimGeneratedMemberIds(sourceText, slimContext);
  }
  return sourceText;
}

function pruneTypedClassMemberLines(classLines, referencedIdentifiers) {
  if (classLines.length <= 2) {
    return classLines;
  }
  const out = [classLines[0]];
  let i = 1;
  const last = classLines.length - 1;
  while (i < last) {
    const line = classLines[i];
    if (line.startsWith("  static readonly typedClassId:")) {
      out.push(line);
      i += 1;
      continue;
    }
    if (line.startsWith("  constructor(") || line.startsWith("  protected constructor(")) {
      while (i < last && classLines[i] !== "  }") {
        out.push(classLines[i]);
        i += 1;
      }
      if (i < last) {
        out.push(classLines[i]);
        i += 1;
      }
      continue;
    }
    // Single-line TypeScript overload signature
    const sigMatch = /^  (?:static\s+)?([A-Za-z0-9_]+)(?:<[^>]+>)?\([^;]*\):\s*[^;{]+;$/.exec(line);
    if (sigMatch) {
      const name = sigMatch[1];
      if (
        name === "connectTypedSignal" ||
        name === "isTypedSignalConnected" ||
        referencedIdentifiers.has(name)
      ) {
        out.push(line);
      }
      i += 1;
      continue;
    }
    // Method / getter / setter body
    const bodyMatch = /^  (?:static\s+)?(?:(?:get|set)\s+)?([A-Za-z0-9_]+)(?:<[^>]+>)?\(.*\{\s*$/.exec(line);
    if (bodyMatch) {
      const name = bodyMatch[1];
      const keep =
        name === "connectTypedSignal" ||
        name === "isTypedSignalConnected" ||
        referencedIdentifiers.has(name);
      while (i < last && classLines[i] !== "  }") {
        if (keep) out.push(classLines[i]);
        i += 1;
      }
      if (i < last) {
        if (keep) out.push(classLines[i]);
        i += 1;
      }
      continue;
    }
    out.push(line);
    i += 1;
  }
  out.push(classLines[last]);
  return out;
}

function inlineNumericTypedIds(sourceText, ids) {
  let result = sourceText.replace(/\bGODOT_TYPED_CLASS_IDS\.([A-Za-z0-9_]+)\b/g, (m, key) => {
    const v = ids.classIds[key];
    return typeof v === "number" ? String(v) : m;
  });
  result = result.replace(/\bGODOT_TYPED_(METHOD|PROPERTY|SIGNAL)_IDS\["([^"]+)"\]/g, (m, kind, key) => {
    const table = kind === "METHOD" ? ids.methodIds : (kind === "PROPERTY" ? ids.propertyIds : ids.signalIds);
    const v = table[key];
    return typeof v === "number" ? String(v) : m;
  });
  return result;
}

function slimTypedGeneratedClasses(sourceText, slimContext) {
  const lines = sourceText.split(/\r?\n/);
  const out = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const headerMatch = /^export class ([A-Za-z0-9_]+)(?: extends ([A-Za-z0-9_]+))? \{$/.exec(line);
    if (!headerMatch) {
      out.push(line);
      index += 1;
      continue;
    }
    const className = headerMatch[1];
    let endIndex = index + 1;
    while (endIndex < lines.length && lines[endIndex] !== "}") {
      endIndex += 1;
    }
    if (slimContext.keptClasses.has(className)) {
      const block = lines.slice(index, Math.min(endIndex + 1, lines.length));
      const pruned = slimContext.keepAllMembersOnKeptClasses
        ? block.map((bLine) =>
            bLine.replace(
              /(wrapTyped(?:Godot)?Object\()([A-Za-z0-9_]+)(\s*,)/g,
              (full, prefix, retClass, comma) =>
                !slimContext.keptClasses.has(retClass) && slimContext.lazyClassSpecs[retClass]
                  ? `${prefix}((exports as any).${retClass})${comma}`
                  : full,
            ),
          )
        : pruneTypedClassMemberLines(block, slimContext.referencedIdentifiers);
      for (const keptLine of pruned) {
        out.push(keptLine);
      }
    }
    index = endIndex + 1;
  }
  return inlineNumericTypedIds(out.join("\n"), slimContext.ids);
}

function createLazyMiniGameGodotClassesSource(lazyClassSpecs) {
  const specsJson = JSON.stringify(lazyClassSpecs || {});
  return `(function installLazyMiniGameGodotClasses(exportsObj, TypedGodotObjectCtor, getBridge, peekMat, finishMat, beginInh) {
  const JSObject = globalThis.Object;
  const specs = ${specsJson};
  const cache = JSObject.create(null);
  function resolveClass(name) {
    if (JSObject.prototype.hasOwnProperty.call(cache, name)) return cache[name];
    if (!JSObject.prototype.hasOwnProperty.call(specs, name)) {
      const keptCtor = exportsObj[name];
      if (typeof keptCtor === "function") {
        cache[name] = keptCtor;
        return keptCtor;
      }
      return undefined;
    }
    const spec = specs[name];
    if (!spec) return undefined;
    const classId = spec[0];
    const parentName = spec[1];
    const constructible = spec[2] === 1;
    const BaseCtor = parentName ? (resolveClass(parentName) || TypedGodotObjectCtor) : TypedGodotObjectCtor;
    const Ctor = class extends BaseCtor {
      constructor() {
        const bridge = getBridge();
        const mat = peekMat(new.target);
        const cid = mat && mat.classId !== undefined ? mat.classId : classId;
        let resolved = mat ? mat.nativeObject : undefined;
        if (resolved === undefined || resolved === null) {
          if (!constructible) {
            throw new Error("Godot 类不可直接构造（is not constructible）：" + name + "；请使用引擎返回的对象实例。");
          }
          resolved = bridge.constructObject(cid, name);
        }
        if (bridge.directNativeObjectInstances === true && new.target === Ctor) {
          finishMat(new.target);
          return resolved;
        }
        if (BaseCtor === TypedGodotObjectCtor) {
          super(bridge, cid, resolved);
          finishMat(new.target);
        } else {
          if (mat === undefined) {
            beginInh(new.target, resolved, cid);
          }
          super();
        }
      }
    };
    JSObject.defineProperty(Ctor, "name", { value: name, configurable: true });
    Ctor.typedClassId = classId;
    cache[name] = Ctor;
    return Ctor;
  }
  const names = JSObject.keys(specs);
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    if (JSObject.prototype.hasOwnProperty.call(exportsObj, name)) continue;
    JSObject.defineProperty(exportsObj, name, {
      enumerable: true,
      configurable: true,
      get: function () { return resolveClass(name); }
    });
  }
})(exports, godot_typed_api_js_1.TypedGodotObject, godot_runtime_context_js_1.getGodotRuntimeBridge, godot_typed_internal_js_1.peekTypedObjectMaterialization, godot_typed_internal_js_1.finishTypedObjectMaterialization, godot_typed_internal_js_1.beginTypedObjectInheritanceMaterialization);`;
}

function collectKeptFullGeneratedExports(sourceText, referencedIdentifiers, keepGlobalEnums = false) {
  const firstClassMatch = /^export class [A-Za-z0-9_]+ extends TypedGodotObject \{/m.exec(sourceText);
  const prefix = firstClassMatch ? sourceText.slice(0, firstClassMatch.index) : sourceText;
  const kept = new Set(["GODOT_FULL_BUILTIN_CLASS_METADATA"]);
  for (const match of prefix.matchAll(/^export (?:const|class) ([A-Za-z0-9_]+)\b/gm)) {
    if (referencedIdentifiers.has(match[1]) || (keepGlobalEnums && match[1].startsWith("GodotGlobal"))) {
      kept.add(match[1]);
    }
  }
  return kept;
}

function slimFullGeneratedClasses(sourceText, slimContext) {
  const firstClassMatch = /^export class [A-Za-z0-9_]+ extends TypedGodotObject \{/m.exec(sourceText);
  const prefix = firstClassMatch ? sourceText.slice(0, firstClassMatch.index) : sourceText;
  const lines = prefix.split(/\r?\n/);
  const out = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.startsWith("export type ")) {
      index += 1;
      continue;
    }
    if (line.startsWith("  // @generated-builtin-facade ")) {
      index += 1;
      continue;
    }
    if (line === "  installGodotBuiltinMethodFacade(") {
      let end = index + 1;
      while (end < lines.length && lines[end] !== "  );") {
        end += 1;
      }
      const nameMatch = /^\s*"([A-Za-z0-9_]+)",\s*$/.exec(lines[index + 2] || "");
      const keepFacade =
        slimContext.keepAllBuiltinFacades ||
        (nameMatch && slimContext.referencedIdentifiers.has(nameMatch[1]));
      if (keepFacade) {
        for (let k = index; k <= Math.min(end, lines.length - 1); k += 1) {
          out.push(lines[k]);
        }
      }
      index = end + 1;
      continue;
    }
    const constObjMatch = /^export const ([A-Za-z0-9_]+) = \{$/.exec(line);
    if (constObjMatch) {
      const name = constObjMatch[1];
      let end = index + 1;
      while (end < lines.length && !lines[end].startsWith("}")) {
        end += 1;
      }
      if (name === "GODOT_FULL_BUILTIN_CLASS_METADATA" && !slimContext.referencedIdentifiers.has(name)) {
        out.push("export const GODOT_FULL_BUILTIN_CLASS_METADATA = {};");
      } else if (slimContext.keptFullExports.has(name)) {
        for (let k = index; k <= Math.min(end, lines.length - 1); k += 1) {
          out.push(lines[k]);
        }
      }
      index = end + 1;
      continue;
    }
    const constScalarMatch = /^export const ([A-Za-z0-9_]+) = .*;$/.exec(line);
    if (constScalarMatch) {
      if (slimContext.keptFullExports.has(constScalarMatch[1])) {
        out.push(line);
      }
      index += 1;
      continue;
    }
    const helperClassMatch = /^export class ([A-Za-z0-9_]+) \{$/.exec(line);
    if (helperClassMatch) {
      const name = helperClassMatch[1];
      let end = index + 1;
      while (end < lines.length && lines[end] !== "}") {
        end += 1;
      }
      if (slimContext.keptFullExports.has(name)) {
        for (let k = index; k <= Math.min(end, lines.length - 1); k += 1) {
          out.push(lines[k]);
        }
      }
      index = end + 1;
      continue;
    }
    out.push(line);
    index += 1;
  }
  return out.join("\n");
}

function slimFullPublicReexports(sourceText, keptFullExports) {
  const names = Array.from(keptFullExports).sort();
  return `export {\n  ${names.join(",\n  ")}\n} from "./godot.full.generated.js";\n`;
}

function slimGeneratedMemberIds(sourceText, slimContext) {
  const memberTables = new Set([
    "GODOT_TYPED_METHOD_IDS",
    "GODOT_TYPED_PROPERTY_IDS",
    "GODOT_TYPED_SIGNAL_IDS",
    "GODOT_FULL_METHOD_IDS",
    "GODOT_FULL_PROPERTY_IDS",
    "GODOT_FULL_SIGNAL_IDS",
    "GODOT_FULL_ENUM_IDS",
    "GODOT_FULL_CONSTANT_IDS",
    "GODOT_FULL_ENUM_BITFIELD_FLAGS",
    "GODOT_FULL_BUILTIN_METHOD_IDS",
  ]);
  const classTables = new Set([
    "GODOT_TYPED_CLASS_IDS",
    "GODOT_FULL_CLASS_IDS",
  ]);
  const keepAllTables = new Set([
    "GODOT_FULL_BUILTIN_CLASS_IDS",
  ]);
  const emptyTables = new Set([
    "GODOT_FULL_GLOBAL_ENUM_IDS",
    "GODOT_FULL_GLOBAL_CONSTANT_IDS",
    "GODOT_FULL_UTILITY_FUNCTION_IDS",
  ]);
  const lines = sourceText.split(/\r?\n/);
  const out = [];
  let activeTable = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!activeTable) {
      const startMatch = /^export const (GODOT_(?:TYPED|FULL)_[A-Z_]+) = \{$/.exec(line);
      if (startMatch) {
        activeTable = startMatch[1];
      }
      out.push(line);
      continue;
    }
    if (line.startsWith("}")) {
      activeTable = "";
      out.push(line);
      continue;
    }
    if (keepAllTables.has(activeTable)) {
      out.push(line);
      continue;
    }
    if (activeTable === "GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS") {
      const idMatch = /^\s*"(\d+)"\s*:\s*(\d+)/.exec(line);
      if (idMatch && idMatch[1] !== idMatch[2]) {
        out.push(line);
      }
      continue;
    }
    if (emptyTables.has(activeTable)) {
      if (
        activeTable === "GODOT_FULL_UTILITY_FUNCTION_IDS" &&
        slimContext.referencedIdentifiers.has("GodotUtilityFunctions")
      ) {
        out.push(line);
      }
      continue;
    }
    if (classTables.has(activeTable)) {
      const clsMatch = /^\s*"?([A-Za-z0-9_]+)"?\s*:/.exec(line);
      if (!clsMatch || slimContext.keptClasses.has(clsMatch[1])) {
        out.push(line);
      }
      continue;
    }
    if (memberTables.has(activeTable)) {
      const entryMatch = /^\s*"([A-Za-z0-9_]+)\.([^"]+)"\s*:/.exec(line);
      if (!entryMatch) {
        out.push(line);
        continue;
      }
      const memberSnake = entryMatch[2];
      const memberCamel = memberSnake.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
      const keepAllMembers =
        slimContext.keepAllMembersOnKeptClasses ||
        (activeTable === "GODOT_FULL_BUILTIN_METHOD_IDS" && slimContext.keepAllBuiltinFacades);
      if (
        (activeTable === "GODOT_FULL_BUILTIN_METHOD_IDS" || slimContext.keptClasses.has(entryMatch[1])) &&
        (keepAllMembers ||
          slimContext.referencedIdentifiers.has(memberSnake) ||
          slimContext.referencedIdentifiers.has(memberCamel))
      ) {
        out.push(line);
      }
      continue;
    }
    out.push(line);
  }
  return out.join("\n").replace(/,\s*\n(\}(?:\s*as const)?;)/g, "\n$1");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  buildMiniGameJsResources({
    sourceDir: args.sourceDir,
    outputDir: args.outputDir,
    bindingProfile: args.bindingProfile,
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
    } else if (arg === "--binding-profile") {
      parsed.bindingProfile = args[++index];
    } else if (arg === "--help") {
      console.log("用法：node tools/build-minigame-js-resources/build-minigame-js-resources.cjs [--src DIR] [--out DIR] [--binding-profile compact|speed]");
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

function slimTranspiledSdkDirectoryForProject(root, projectDir, sdkParentDir, options = {}) {
  const bindingProfile = resolveBindingProfile(options.bindingProfile);
  const scanFiles = [];
  if (Array.isArray(options.userSourceFiles)) {
    for (const f of options.userSourceFiles) {
      scanFiles.push(path.isAbsolute(f) ? f : path.join(sdkParentDir, f));
    }
  }
  const extraIdentifiers = new Set();
  const excludedTopDirs = new Set([
    ".git",
    ".godot",
    ".godottsx",
    ".vscode",
    "node_modules",
    "build",
    "dist",
    "bundle",
    "libs",
    "addons",
    "export_templates",
    ".generated-checks",
  ]);
  const walkProject = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      const first = rel.split("/")[0];
      if (excludedTopDirs.has(first)) continue;
      if (ent.isDirectory()) {
        walkProject(abs);
      } else if (ent.isFile()) {
        if (ent.name.endsWith(".ts") && !ent.name.endsWith(".d.ts")) {
          scanFiles.push(abs);
        } else if (ent.name.endsWith(".tscn") || ent.name.endsWith(".tres")) {
          const rawScene = fs.readFileSync(abs, "utf8");
          for (const tm of rawScene.matchAll(/\btype="([A-Za-z0-9_]+)"/g)) {
            extraIdentifiers.add(tm[1]);
          }
        }
      }
    }
  };
  if (projectDir && fs.existsSync(projectDir)) {
    walkProject(projectDir);
  }

  const slimContext = createMiniGameGeneratedSdkSlimContext(root, sdkParentDir, scanFiles, {
    keepAllMembersOnKeptClasses: true,
    keepAllBuiltinFacades: true,
    extraIdentifiers,
  });

  if (
    slimContext.referencedIdentifiers.has("loadHotUpdateBundle") ||
    slimContext.referencedIdentifiers.has("applyHotUpdateBundle") ||
    slimContext.referencedIdentifiers.has("HotUpdateHost") ||
    (projectDir && fs.existsSync(path.join(projectDir, "godottsx.hotupdate.json")))
  ) {
    return { skipped: true, reason: "hot-update-host" };
  }

  const ts = require(path.join(root, "node_modules", "typescript"));
  const generatedRelatives = [
    "generated/godot.typed.ids",
    "generated/godot.typed.generated",
    "generated/godot.full.ids",
    "generated/godot.full.generated",
    "generated/godot.full.public",
  ];

  for (const rel of generatedRelatives) {
    const sourceRelative = `js-core/${rel}.ts`;
    const sourcePath = path.join(root, sourceRelative);
    let sourceText = fs.readFileSync(sourcePath, "utf8");
    if (sourceRelative === "js-core/generated/godot.typed.generated.ts") {
      sourceText = materializeSpeedOnlyGeneratedSource(sourceText, bindingProfile);
    }
    sourceText = slimGeneratedSdkSourceForMiniGame(sourceRelative, sourceText, slimContext);
    const transpiled = ts.transpileModule(sourceText, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        removeComments: true,
        sourceMap: false,
        inlineSourceMap: false,
        esModuleInterop: false,
      },
      fileName: sourcePath,
      reportDiagnostics: true,
    });
    const blockingDiagnostic = (transpiled.diagnostics || []).find(
      (d) => d.category === ts.DiagnosticCategory.Error,
    );
    if (blockingDiagnostic) {
      const msg = ts.flattenDiagnosticMessageText(blockingDiagnostic.messageText, "\n");
      throw new Error(`Release SDK 裁剪转译失败：${sourceRelative}：${msg}`);
    }
    let outputText = transpiled.outputText.replace(
      /\bObject\.defineProperty\(exports,/g,
      "globalThis.Object.defineProperty(exports,",
    );
    if (
      sourceRelative === "js-core/generated/godot.typed.generated.ts" ||
      sourceRelative === "js-core/generated/godot.full.generated.ts"
    ) {
      outputText = transformTranspiledGeneratedClassesToLazy(outputText);
    }
    if (sourceRelative === "js-core/generated/godot.typed.generated.ts") {
      outputText += `\n${createLazyMiniGameGodotClassesSource(slimContext.lazyClassSpecs)}\n`;
      if (bindingProfile === "speed") {
        outputText += `\n${speedDirectNativeConstructorExportsSource(outputText)}\n`;
      }
    }
    const targetPath = path.join(sdkParentDir, "godottsx", `${rel}.js`);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, outputText, "utf8");
  }

  return {
    skipped: false,
    keptClassCount: slimContext.keptClasses.size,
    lazyStubClassCount: Object.keys(slimContext.lazyClassSpecs).length,
  };
}

function isManagedGodotTsxSdkModule(relPath) {
  const normalized = String(relPath || "").replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
  return (
    normalized === "godottsx" ||
    normalized.startsWith("godottsx/") ||
    normalized === "node_modules/godottsx" ||
    normalized.startsWith("node_modules/godottsx/")
  );
}

function normalizeBundleManifestRelativePath(rawPath, fieldLabel) {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new Error(`项目业务包清单字段 ${fieldLabel} 无效（必须为非空相对路径）。请重新构建项目 bundle（例如执行 godottsx bundle --release）。`);
  }
  const slashNorm = rawPath.trim().replace(/\\/g, "/");
  if (slashNorm.startsWith("/") || /^[A-Za-z]:\//.test(slashNorm) || path.isAbsolute(rawPath.trim())) {
    throw new Error(`项目业务包清单字段 ${fieldLabel} 不得使用绝对路径：${rawPath}。请重新构建项目 bundle（例如执行 godottsx bundle --release）。`);
  }
  const stripped = slashNorm.replace(/^(?:\.\/)+/, "");
  const normalized = path.posix.normalize(stripped);
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`项目业务包清单字段 ${fieldLabel} 包含越界路径：${rawPath}。请重新构建项目 bundle（例如执行 godottsx bundle --release）。`);
  }
  return normalized;
}

function collectStaticRelativeModuleSpecifiers(ts, sourceText, relPath) {
  const specifiers = [];
  const sourceFile = ts.createSourceFile(
    relPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const record = (literalNode) => {
    if (!literalNode || !ts.isStringLiteralLike(literalNode)) {
      return;
    }
    const text = String(literalNode.text || "").trim();
    if (text === "." || text === ".." || text.startsWith("./") || text.startsWith("../")) {
      specifiers.push(text);
    }
  };
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const expr = node.expression;
      if (
        (ts.isIdentifier(expr) && expr.text === "require") ||
        expr.kind === ts.SyntaxKind.ImportKeyword
      ) {
        record(node.arguments[0]);
      }
    } else if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      record(node.moduleSpecifier);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

function resolveStaticRelativeBundleTarget(resolvedSourceDir, callerRel, specifier) {
  const callerDir = path.posix.dirname(callerRel);
  const joined = path.posix.normalize(path.posix.join(callerDir === "." ? "" : callerDir, specifier));
  if (joined === ".." || joined.startsWith("../")) {
    throw new Error(
      `项目业务包模块 ${callerRel} 引用了超出 bundle 目录的相对路径：${specifier}。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }
  const cleanJoined = joined === "." ? "" : joined.replace(/^(?:\.\/)+/, "");
  if (cleanJoined && isManagedGodotTsxSdkModule(cleanJoined)) {
    return { skippedManagedSdk: true, relPath: cleanJoined, absPath: "" };
  }
  const hasExplicitExt = /\.(?:js|cjs|mjs|json)$/i.test(cleanJoined);
  const candidates = hasExplicitExt
    ? [cleanJoined]
    : cleanJoined
      ? [
          cleanJoined,
          `${cleanJoined}.js`,
          `${cleanJoined}.cjs`,
          `${cleanJoined}.json`,
          `${cleanJoined}/index.js`,
          `${cleanJoined}/index.cjs`,
          `${cleanJoined}/index.json`,
        ]
      : ["index.js", "index.cjs", "index.json"];

  for (const candidateRel of candidates) {
    const absPath = path.resolve(resolvedSourceDir, candidateRel);
    const relCheck = path.relative(resolvedSourceDir, absPath);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
      continue;
    }
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      if (isManagedGodotTsxSdkModule(candidateRel)) {
        return { skippedManagedSdk: true, relPath: candidateRel, absPath };
      }
      return { skippedManagedSdk: false, found: true, relPath: candidateRel, absPath };
    }
  }
  const displayRel = hasExplicitExt ? cleanJoined : cleanJoined ? `${cleanJoined}.js` : "index.js";
  return { skippedManagedSdk: false, found: false, relPath: displayRel, absPath: path.resolve(resolvedSourceDir, displayRel) };
}

function assertCompiledBundleResourcesComplete(sourceDir, options = {}) {
  const resolvedSourceDir = path.resolve(sourceDir);
  if (!fs.existsSync(resolvedSourceDir) || !fs.statSync(resolvedSourceDir).isDirectory()) {
    throw new Error(`小游戏 JS 资源源目录不存在：${resolvedSourceDir}`);
  }
  if (fs.existsSync(path.join(resolvedSourceDir, "tsconfig.json"))) {
    return { checked: false, reason: "typescript-source" };
  }
  const manifestPath = path.join(resolvedSourceDir, "godottsx.bundle.json");
  if (!fs.existsSync(manifestPath)) {
    return { checked: false, reason: "no-bundle-manifest" };
  }
  if (!fs.statSync(manifestPath).isFile() || fs.statSync(manifestPath).size <= 0) {
    throw new Error(
      `项目业务包清单无效或为空：godottsx.bundle.json（目录：${resolvedSourceDir}）。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(
      `项目业务包清单 JSON 解析失败（godottsx.bundle.json）：${error.message}。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error(
      `项目业务包清单格式无效（godottsx.bundle.json 必须为 JSON 对象，目录：${resolvedSourceDir}）。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }

  const entryRel = normalizeBundleManifestRelativePath(manifest.entry, "entry");
  if (isManagedGodotTsxSdkModule(entryRel)) {
    throw new Error(
      `项目业务包清单入口不得指向受管 SDK 路径：${entryRel}。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }
  const entryAbs = path.resolve(resolvedSourceDir, entryRel);
  assertInside(entryAbs, resolvedSourceDir);
  if (!fs.existsSync(entryAbs) || !fs.statSync(entryAbs).isFile()) {
    throw new Error(
      `项目业务包缺少入口文件：${entryRel}（清单：godottsx.bundle.json，目录：${resolvedSourceDir}）。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }
  if (fs.statSync(entryAbs).size <= 0) {
    throw new Error(
      `项目业务包入口文件为空（0 字节）：${entryRel}（清单：godottsx.bundle.json，目录：${resolvedSourceDir}）。` +
        "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
    );
  }

  const declaredModules = [];
  const seenDeclared = new Set();
  const addDeclared = (rawRel, fieldLabel) => {
    const normRel = normalizeBundleManifestRelativePath(rawRel, fieldLabel);
    if (isManagedGodotTsxSdkModule(normRel) || seenDeclared.has(normRel)) {
      return;
    }
    seenDeclared.add(normRel);
    declaredModules.push(normRel);
  };

  addDeclared(entryRel, "entry");

  if (manifest.modules !== undefined) {
    if (!Array.isArray(manifest.modules)) {
      throw new Error(
        `项目业务包清单 modules 字段必须为数组（godottsx.bundle.json）。` +
          "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
      );
    }
    for (let i = 0; i < manifest.modules.length; i += 1) {
      addDeclared(manifest.modules[i], `modules[${i}]`);
    }
  }

  if (manifest.scripts !== undefined) {
    if (!Array.isArray(manifest.scripts)) {
      throw new Error(
        `项目业务包清单 scripts 字段必须为数组（godottsx.bundle.json）。` +
          "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
      );
    }
    for (let i = 0; i < manifest.scripts.length; i += 1) {
      const scriptEntry = manifest.scripts[i];
      if (scriptEntry && typeof scriptEntry.module === "string" && scriptEntry.module.trim()) {
        addDeclared(scriptEntry.module, `scripts[${i}].module`);
      }
    }
  }

  const verifiedModules = [];
  for (const relPath of declaredModules) {
    const absPath = path.resolve(resolvedSourceDir, relPath);
    assertInside(absPath, resolvedSourceDir);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(
        `项目业务包缺少已声明的编译后业务模块：${relPath}（清单：godottsx.bundle.json，目录：${resolvedSourceDir}）。` +
          "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
      );
    }
    if (fs.statSync(absPath).size <= 0) {
      throw new Error(
        `项目业务包中已声明的编译后业务模块为空（0 字节）：${relPath}（清单：godottsx.bundle.json，目录：${resolvedSourceDir}）。` +
          "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
      );
    }
    verifiedModules.push(relPath);
  }

  const root = path.resolve((options && options.root) || path.resolve(__dirname, "..", ".."));
  const tsLibPath = path.join(root, "node_modules", "typescript");
  if (fs.existsSync(tsLibPath)) {
    const ts = require(tsLibPath);
    const queue = verifiedModules.filter((relPath) => /\.(?:js|cjs|mjs)$/i.test(relPath));
    const scanned = new Set();
    while (queue.length > 0) {
      const callerRel = queue.shift();
      if (scanned.has(callerRel)) {
        continue;
      }
      scanned.add(callerRel);
      const callerAbs = path.resolve(resolvedSourceDir, callerRel);
      const sourceText = fs.readFileSync(callerAbs, "utf8");
      const relativeSpecifiers = collectStaticRelativeModuleSpecifiers(ts, sourceText, callerRel);
      for (const spec of relativeSpecifiers) {
        const resolved = resolveStaticRelativeBundleTarget(resolvedSourceDir, callerRel, spec);
        if (resolved.skippedManagedSdk) {
          continue;
        }
        if (!resolved.found) {
          throw new Error(
            `项目业务包模块 ${callerRel} 引用的编译后业务模块缺失：${resolved.relPath}（引用：${spec}，目录：${resolvedSourceDir}）。` +
              "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
          );
        }
        if (fs.statSync(resolved.absPath).size <= 0) {
          throw new Error(
            `项目业务包模块 ${callerRel} 引用的编译后业务模块为空（0 字节）：${resolved.relPath}（引用：${spec}，目录：${resolvedSourceDir}）。` +
              "请重新构建项目 bundle（例如执行 godottsx bundle --release）。",
          );
        }
        if (/\.(?:js|cjs|mjs)$/i.test(resolved.relPath) && !scanned.has(resolved.relPath)) {
          queue.push(resolved.relPath);
        }
      }
    }
  }

  return {
    checked: true,
    entry: entryRel,
    modules: verifiedModules,
  };
}

module.exports = {
  assertCompiledBundleResourcesComplete,
  buildMiniGameJsResources,
  installGodotTSXGodotSdkModules,
  materializeSpeedOnlyGeneratedSource,
  resolveBindingProfile,
  rewriteMiniGameGodotTsxSpecifiers,
  slimTranspiledSdkDirectoryForProject,
  speedDirectNativeConstructorExportsSource,
  speedFlattenIndexReexports,
  transformTranspiledGeneratedClassesToLazy,
};
