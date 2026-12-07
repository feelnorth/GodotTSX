const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  isAotTsFile,
  canAutoCompileNormalTsModuleAsAot,
  compileProjectAotWasm,
} = require("../jsbradge-aot/compile-ts-aot.cjs");
const { scalarizeTsVectorSource } = require("../jsbradge-vector-scalarizer/scalarize-ts-vectors.cjs");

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
const SPEED_ZERO_ARG_DEFAULT_BEGIN = "/* JSBRADGE_SPEED_ZERO_ARG_DEFAULT_BEGIN */";
const SPEED_ZERO_ARG_DEFAULT_END = "/* JSBRADGE_SPEED_ZERO_ARG_DEFAULT_END */";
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
  const sourceDir = path.resolve(root, options.sourceDir || process.env.JSBRADGE_MINIGAME_RESOURCE_SOURCE_DIR || "sample-game/basketball");
  const outputDir = path.resolve(root, options.outputDir || process.env.JSBRADGE_MINIGAME_RESOURCE_OUTPUT_DIR || "godot-js-bridge-demo/build/wechatgame/jsbradge_minigame_js_resources");
  const logger = typeof options.logger === "function" ? options.logger : () => {};
  const commercial = options.commercial === true;
  const bindingProfile = resolveBindingProfile(options.bindingProfile);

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

    const resources = copyJavaScriptResources(root, compiledDir, outputDir, options);
    const aotWasmSummary = maybeCompileMiniGameAotWasmModules(root, sourceDir, outputDir, options);
    installCommonJsPackageBoundary(outputDir);
    const slimContext = installJsBradgeGodotSdkModules(root, outputDir, resources, {
      bindingProfile,
      slimMiniGameGeneratedSdk: options.slimMiniGameGeneratedSdk === true,
    });
    if (resources.length === 0) {
      const prefix = commercial ? "商业小游戏" : "小游戏";
      throw new Error(`${prefix} JS 资源构建未生成任何 JavaScript 文件：${sourceDir}`);
    }
    ensurePuertsMjsEntryAlias(outputDir, resources);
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

function collectSourceAotTsFiles(root, sourceDir, options = {}) {
  const autoAotEnabled = options.autoAot !== false;
  const results = [];
  const walk = (dir) => {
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
        const explicitAot = isAotTsFile(relPath, sourceText);
        if (
          explicitAot ||
          (autoAotEnabled && canAutoCompileNormalTsModuleAsAot(root, { relPath, sourceText }))
        ) {
          results.push({
            relPath,
            sourceText,
            autoDetected: !explicitAot,
          });
        }
      }
    }
  };
  walk(sourceDir);
  return results;
}

function maybeCompileMiniGameAotWasmModules(root, sourceDir, outputDir, options) {
  if (options && options.disableAotWasm === true) {
    return null;
  }
  if (options && options.sideModuleHybridJsByRelJs && typeof options.sideModuleHybridJsByRelJs === "object") {
    const entries = Object.entries(options.sideModuleHybridJsByRelJs);
    for (const [relJs, hybridSource] of entries) {
      const outJsPath = path.join(outputDir, relJs);
      fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
      fs.writeFileSync(outJsPath, hybridSource, "utf8");
    }
    return {
      mode: "side-module",
      wasmFile: "jsbradge_runtime.wasm",
      rewrittenModules: entries.map(([relJs]) => relJs),
    };
  }
  const aotFiles = collectSourceAotTsFiles(root, sourceDir, options || {});
  if (aotFiles.length === 0) {
    return null;
  }
  const wasmRes = compileProjectAotWasm({
    repoRoot: root,
    aotFiles,
    wasmBootstrapPath: options?.wasmBootstrapPath || "/jsbradge_minigame_js_resources/jsbradge_aot.wasm",
  });
  if (!wasmRes.hasAotModules) {
    return null;
  }
  const outWasmPath = path.join(outputDir, "jsbradge_aot.wasm");
  fs.writeFileSync(outWasmPath, wasmRes.wasmBuffer);
  for (const [relJs, hybridSource] of Object.entries(wasmRes.minigameHybridJsByRelJs)) {
    const outJsPath = path.join(outputDir, relJs);
    fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
    fs.writeFileSync(outJsPath, hybridSource, "utf8");
  }
  return {
    mode: "standalone-wasm",
    wasmFile: "jsbradge_aot.wasm",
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

function copyJavaScriptResources(root, sourceDir, outputDir, options = {}) {
  const resources = [];
  const ts = options && options.scalarizeVectors === true
    ? require(path.join(root, "node_modules", "typescript"))
    : null;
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
    if (ts) {
      const rawJs = fs.readFileSync(filePath, "utf8");
      const lowered = scalarizeTsVectorSource({
        ts,
        sourceText: rawJs,
        fileName: targetRelative,
        isJavaScript: true,
      });
      fs.writeFileSync(target, lowered.transformed ? lowered.code : rawJs, "utf8");
    } else {
      fs.copyFileSync(filePath, target);
    }
    resources.push(targetRelative);
  }
  return resources;
}

function installJsBradgeGodotSdkModules(root, outputDir, resources, options = {}) {
  const bindingProfile = resolveBindingProfile(options.bindingProfile);
  const slimContext = options.slimMiniGameGeneratedSdk === true
    ? createMiniGameGeneratedSdkSlimContext(root, outputDir, resources)
    : null;
  const ts = require(path.join(root, "node_modules", "typescript"));
  const runtimeModules = discoverSdkRuntimeModules(root, ts, "index");
  if (!runtimeModules.includes("godot-native-containers")) {
    throw new Error("小游戏 JsBradge SDK 模块图缺少 godot-native-containers 源模块。");
  }
  for (const relativePath of runtimeModules) {
    transpileSdkResource(root, outputDir, resources, ts, `js-core/${relativePath}.ts`, `${relativePath}.js`, {
      bindingProfile,
      slimContext,
    });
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
  return slimContext;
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

function transpileSdkResource(root, outputDir, resources, ts, sourceRelative, outputRelative, options = {}) {
  const source = path.join(root, sourceRelative);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
    throw new Error(`缺少 JsBradge Godot SDK 源模块：${sourceRelative}`);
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
      removeComments: Boolean(options.slimContext),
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
      `    o[k2] = m[k];\n` +
      `};\n`,
  );
  out = out.replace(
    /globalThis\.Object\.defineProperty\(exports,\s*"([A-Za-z0-9_]+)",\s*\{\s*enumerable:\s*true,\s*get:\s*function\s*\(\)\s*\{\s*return\s+([A-Za-z0-9_.]+);\s*\}\s*\}\);/g,
    (match, propName, targetExpr) =>
      propName === "activeGodotRuntimeBridge" ? match : `exports.${propName} = ${targetExpr};`,
  );
  return `${out}\nglobalThis.Object.freeze(exports);\n`;
}

function speedDirectNativeConstructorExportsSource(transpiledSource) {
  const constructibleClasses = [];
  const seen = new Set();
  const pattern = /bridge\.constructObject\(classId,\s*"([A-Za-z_][A-Za-z0-9_]*)"\)/g;
  let match;
  while ((match = pattern.exec(transpiledSource)) !== null) {
    const className = match[1];
    if (!seen.has(className)) {
      seen.add(className);
      constructibleClasses.push(className);
    }
  }
  const lines = [
    "(function bindSpeedDirectNativeTypedConstructors(moduleExports) {",
    "  const ns = globalThis.__jsbradgeTypedGodot;",
    "  if (!ns || ns.directNativeObjectInstances !== true) {",
    "    globalThis.Object.freeze(moduleExports);",
    "    return;",
    "  }",
    "  function copyStaticProps(jsClass, fastCtor, className) {",
    "    const props = globalThis.Object.getOwnPropertyNames(jsClass);",
    "    for (let i = 0; i < props.length; i += 1) {",
    "      const prop = props[i];",
    "      if (prop === \"length\" || prop === \"name\" || prop === \"prototype\") continue;",
    "      const desc = globalThis.Object.getOwnPropertyDescriptor(jsClass, prop);",
    "      if (desc) globalThis.Object.defineProperty(fastCtor, prop, desc);",
    "    }",
    "    globalThis.Object.defineProperty(fastCtor, \"name\", { value: className, configurable: true });",
    "    return fastCtor;",
    "  }",
  ];
  const hasInstanceSym = "globalThis.Symbol && globalThis.Symbol.hasInstance";
  const fnHasInstance = "globalThis.Function.prototype[globalThis.Symbol.hasInstance]";
  for (const className of constructibleClasses) {
    lines.push(
      `  const __orig_${className} = moduleExports.${className};`,
      `  let __c_${className} = null;`,
      `  function __r_${className}() {`,
      `    let c = __c_${className};`,
      `    if (c === null) {`,
      `      const n = ns.${className};`,
      `      c = typeof n === "function" ? n : __orig_${className};`,
      `      __c_${className} = c;`,
      `      __s_${className}.prototype = c.prototype;`,
      `    }`,
      `    return c;`,
      `  }`,
      `  function __s_${className}() {`,
      `    if (!new.target) throw new TypeError("Typed Godot constructors require new.");`,
      `    const c = __r_${className}();`,
      `    return new c();`,
      `  }`,
      `  if (${hasInstanceSym}) {`,
      `    globalThis.Object.defineProperty(__s_${className}, globalThis.Symbol.hasInstance, {`,
      `      value: function(inst) { return ${fnHasInstance}.call(__r_${className}(), inst); },`,
      `      configurable: true`,
      `    });`,
      `  }`,
      `  moduleExports.${className} = copyStaticProps(__orig_${className}, __s_${className}, ${JSON.stringify(className)});`,
    );
  }
  lines.push("  globalThis.Object.freeze(moduleExports);", "})(exports);");
  return lines.join("\n");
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
  const profile = value === undefined || value === null || value === "" ? "compact" : String(value);
  if (!VALID_BINDING_PROFILES.has(profile)) {
    throw new Error(`小游戏 JS 资源 binding profile 无效：${profile}；只允许 compact 或 speed。`);
  }
  return profile;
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

const CORE_MINIGAME_KEPT_GODOT_CLASSES = Object.freeze([
  "Object",
  "RefCounted",
  "Resource",
  "Node",
  "Input",
]);

function createMiniGameGeneratedSdkSlimContext(root, outputDir, userResources) {
  const referencedIdentifiers = new Set(CORE_MINIGAME_KEPT_GODOT_CLASSES);
  const scanContentIdentifiers = (content) => {
    for (const match of content.matchAll(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g)) {
      referencedIdentifiers.add(match[0]);
    }
  };

  const behaviourRuntimePath = path.join(root, "js-core", "behaviour-runtime.ts");
  if (fs.existsSync(behaviourRuntimePath)) {
    scanContentIdentifiers(fs.readFileSync(behaviourRuntimePath, "utf8"));
  }
  for (const relativePath of userResources) {
    const filePath = path.join(outputDir, relativePath);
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

  // Pull in any return-type classes wrapped inside kept members of kept classes.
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
  );

  return {
    ids,
    keptClasses,
    keptFullExports,
    lazyClassSpecs,
    referencedIdentifiers,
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
      const pruned = pruneTypedClassMemberLines(block, slimContext.referencedIdentifiers);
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
    const existingDesc = JSObject.getOwnPropertyDescriptor(exportsObj, name);
    if (existingDesc && JSObject.prototype.hasOwnProperty.call(existingDesc, "value") && typeof existingDesc.value === "function") {
      cache[name] = existingDesc.value;
      return existingDesc.value;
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
        if (bridge.directNativeObjectInstances === true) {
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

function collectKeptFullGeneratedExports(sourceText, referencedIdentifiers) {
  const firstClassMatch = /^export class [A-Za-z0-9_]+ extends TypedGodotObject \{/m.exec(sourceText);
  const prefix = firstClassMatch ? sourceText.slice(0, firstClassMatch.index) : sourceText;
  const kept = new Set(["GODOT_FULL_BUILTIN_CLASS_METADATA"]);
  for (const match of prefix.matchAll(/^export (?:const|class) ([A-Za-z0-9_]+)\b/gm)) {
    if (referencedIdentifiers.has(match[1])) {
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
      const keepFacade = nameMatch && slimContext.referencedIdentifiers.has(nameMatch[1]);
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
      if (
        (activeTable === "GODOT_FULL_BUILTIN_METHOD_IDS" || slimContext.keptClasses.has(entryMatch[1])) &&
        (slimContext.referencedIdentifiers.has(memberSnake) || slimContext.referencedIdentifiers.has(memberCamel))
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

module.exports = {
  buildMiniGameJsResources,
  materializeSpeedOnlyGeneratedSource,
  resolveBindingProfile,
  speedDirectNativeConstructorExportsSource,
  speedFlattenIndexReexports,
};
