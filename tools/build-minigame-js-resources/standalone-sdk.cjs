"use strict";

// 独立发行工具链（不含仓库 js-core 源码）专用的小游戏 / H5 SDK 装载与按需裁剪适配器。
// 直接消费 libs/godottsx/prebuilt/sdk/<bindingProfile>/godottsx/ 与 prebuilt/sdk/minigame-sdk-index.json，
// 保持 compact/speed 真实差异、引用类与成员裁剪、懒加载桩、ES2019 降级以及防遮蔽全局内建类约束。

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const STANDALONE_SDK_INDEX_REL = path.join("prebuilt", "sdk", "minigame-sdk-index.json");

function loadStandaloneSdkIndex(root) {
  const indexPath = path.join(root, STANDALONE_SDK_INDEX_REL);
  if (!fs.existsSync(indexPath) || !fs.statSync(indexPath).isFile()) {
    throw new Error(`独立工具链缺少预编译 SDK 裁剪索引：${indexPath}（请重新安装完整的 godottsx-toolchain 发行包）。`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  } catch (error) {
    throw new Error(`独立工具链 SDK 裁剪索引格式无效：${indexPath}：${error.message}`);
  }
  if (
    !parsed ||
    parsed.schemaVersion !== 1 ||
    !Array.isArray(parsed.classOrder) ||
    parsed.classOrder.length === 0 ||
    !Array.isArray(parsed.runtimeModules) ||
    !parsed.classIds
  ) {
    throw new Error(`独立工具链 SDK 裁剪索引字段不完整：${indexPath}。`);
  }
  return parsed;
}

function loadPrebuiltTypedIds(prebuiltSdkDir) {
  const idsPath = path.join(prebuiltSdkDir, "generated", "godot.typed.ids.js");
  if (!fs.existsSync(idsPath) || !fs.statSync(idsPath).isFile()) {
    throw new Error(`独立工具链缺少预编译类型 ID 表：${idsPath}。`);
  }
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const sandbox = {
    exports: exportsObj,
    module: moduleObj,
    globalThis: { Object },
    Object,
  };
  vm.runInNewContext(fs.readFileSync(idsPath, "utf8"), sandbox, { filename: idsPath });
  const loaded = moduleObj.exports;
  return {
    classIds: loaded.GODOT_TYPED_CLASS_IDS || {},
    methodIds: loaded.GODOT_TYPED_METHOD_IDS || {},
    propertyIds: loaded.GODOT_TYPED_PROPERTY_IDS || {},
    signalIds: loaded.GODOT_TYPED_SIGNAL_IDS || {},
  };
}

function parsePrebuiltLazyTypedModule(sourceText) {
  const lines = sourceText.split(/\r?\n/);
  const helperStart = lines.findIndex((line) => line.startsWith("const _gdDefLazy ="));
  if (helperStart < 0) {
    throw new Error("预编译 godot.typed.generated.js 缺少懒加载类定义边界，无法执行独立裁剪。");
  }

  const headerLines = [];
  for (let i = 0; i < helperStart; i += 1) {
    const line = lines[i];
    // 跳过全量 944 个类名的 `exports.X = exports.Y = ... = void 0;` 预置行，避免把已裁剪类重新暴露为 undefined
    if (/^exports\.[A-Za-z0-9_]+\s*=\s*(?:exports\.[A-Za-z0-9_]+\s*=\s*)+void 0;$/.test(line)) {
      continue;
    }
    headerLines.push(line);
  }

  const classBlocks = new Map();
  let index = helperStart;
  while (index < lines.length) {
    const fnMatch = /^function _lc_([A-Za-z0-9_]+)\(\) \{$/.exec(lines[index]);
    if (!fnMatch) {
      index += 1;
      continue;
    }
    const className = fnMatch[1];
    const classLineIndex = index + 2;
    const classHeader = lines[classLineIndex] || "";
    const clsMatch = /^  class ([A-Za-z0-9_]+) extends ([A-Za-z0-9_.()]+) \{$/.exec(classHeader);
    if (!clsMatch) {
      throw new Error(`预编译 godot.typed.generated.js 类块头格式异常：${className}`);
    }
    const baseExpr = clsMatch[2];
    const baseLazyMatch = /^_lc_([A-Za-z0-9_]+)\(\)$/.exec(baseExpr);
    const baseClassName = baseLazyMatch ? baseLazyMatch[1] : "";

    let bodyEnd = classLineIndex + 1;
    while (bodyEnd < lines.length && lines[bodyEnd] !== "  }") {
      bodyEnd += 1;
    }
    if (bodyEnd >= lines.length) {
      throw new Error(`预编译 godot.typed.generated.js 类块未闭合：${className}`);
    }

    const memberLines = lines.slice(classLineIndex + 1, bodyEnd);
    const staticLines = [];
    let tail = bodyEnd + 1;
    while (tail < lines.length && lines[tail] !== "}") {
      const tl = lines[tail];
      if (!tl.startsWith("  return (_lv_")) {
        staticLines.push(tl.replace(/^  /, ""));
      }
      tail += 1;
    }

    classBlocks.set(className, {
      className,
      baseExpr,
      baseClassName,
      memberLines,
      staticLines,
    });
    index = tail + 1;
  }

  if (classBlocks.size === 0) {
    throw new Error("预编译 godot.typed.generated.js 未解析到任何 Godot 类型类块。");
  }

  return { headerLines, classBlocks };
}

function prunePrebuiltClassMemberLines(memberLines, referencedIdentifiers) {
  const out = [];
  let i = 0;
  while (i < memberLines.length) {
    const line = memberLines[i];
    const headerMatch = /^    (?:static\s+)?(?:(?:get|set)\s+)?([A-Za-z0-9_]+)\(/.exec(line);
    if (!headerMatch) {
      if (line.trim()) {
        out.push(line);
      }
      i += 1;
      continue;
    }
    const memberName = headerMatch[1];
    const keep =
      memberName === "constructor" ||
      memberName === "connectTypedSignal" ||
      memberName === "isTypedSignalConnected" ||
      referencedIdentifiers.has(memberName);
    let end = i + 1;
    while (end < memberLines.length && memberLines[end] !== "    }") {
      end += 1;
    }
    if (keep) {
      for (let k = i; k <= Math.min(end, memberLines.length - 1); k += 1) {
        out.push(memberLines[k]);
      }
    }
    i = end + 1;
  }
  return out;
}

function inlinePrebuiltTypedIds(sourceText, ids) {
  let result = sourceText.replace(
    /\bgodot_typed_ids_js_1\.GODOT_TYPED_CLASS_IDS\.([A-Za-z0-9_]+)\b/g,
    (match, key) => {
      const value = ids.classIds[key];
      return typeof value === "number" ? String(value) : match;
    },
  );
  result = result.replace(
    /\bgodot_typed_ids_js_1\.GODOT_TYPED_(METHOD|PROPERTY|SIGNAL)_IDS\["([^"]+)"\]/g,
    (match, kind, key) => {
      const table =
        kind === "METHOD"
          ? ids.methodIds
          : kind === "PROPERTY"
            ? ids.propertyIds
            : ids.signalIds;
      const value = table[key];
      return typeof value === "number" ? String(value) : match;
    },
  );
  return result;
}

function buildSlimmedTypedGeneratedJs(parsedModule, slimContext, helpers) {
  const { headerLines, classBlocks } = parsedModule;
  const { keptClasses, lazyClassSpecs, referencedIdentifiers, keepAllMembersOnKeptClasses, ids, classOrder } = slimContext;
  const { SHADOWED_JS_GLOBAL_CLASS_SET } = helpers;

  const renameMap = new Map();
  for (const className of classOrder) {
    if (keptClasses.has(className) && SHADOWED_JS_GLOBAL_CLASS_SET.has(className)) {
      renameMap.set(className, `__Godot${className}`);
    }
  }

  const out = [...headerLines];

  const rewriteClassRefsInLine = (line, currentClassName, currentLocalName) => {
    let next = line.replace(/_lc_([A-Za-z0-9_]+)\(\)/g, (_m, target) => {
      if (keptClasses.has(target)) {
        return renameMap.get(target) || target;
      }
      return `exports.${target}`;
    });
    if (currentLocalName !== currentClassName) {
      const selfPattern = new RegExp(`(\\bnew\\.target\\s*===\\s*)${currentClassName}\\b`, "g");
      next = next.replace(selfPattern, `$1${currentLocalName}`);
      const wrapSelfPattern = new RegExp(
        `((?:wrapTypedGodotObject\\)\\(|wrapTypedObject\\)\\(|this\\.wrapTypedObject\\(|wrapTypedGodotObject\\())(${currentClassName})(\\s*,)`,
        "g",
      );
      next = next.replace(wrapSelfPattern, `$1${currentLocalName}$3`);
    }
    next = next.replace(
      /((?:wrapTypedGodotObject\)\(|wrapTypedObject\)\(|this\.wrapTypedObject\(|wrapTypedGodotObject\())([A-Za-z0-9_]+)(\s*,)/g,
      (full, prefix, target, comma) => {
        if (renameMap.has(target)) {
          return `${prefix}${renameMap.get(target)}${comma}`;
        }
        if (!keptClasses.has(target) && lazyClassSpecs[target]) {
          return `${prefix}(exports.${target})${comma}`;
        }
        return full;
      },
    );
    return next;
  };

  for (const className of classOrder) {
    if (!keptClasses.has(className)) {
      continue;
    }
    const block = classBlocks.get(className);
    if (!block) {
      throw new Error(`预编译 godot.typed.generated.js 缺少必需类块：${className}`);
    }
    const localName = renameMap.get(className) || className;
    const localBase = block.baseClassName
      ? renameMap.get(block.baseClassName) || block.baseClassName
      : block.baseExpr;

    const keptMembers = keepAllMembersOnKeptClasses
      ? block.memberLines
      : prunePrebuiltClassMemberLines(block.memberLines, referencedIdentifiers);

    out.push(`class ${localName} extends ${localBase} {`);
    for (const memberLine of keptMembers) {
      out.push(rewriteClassRefsInLine(memberLine, className, localName));
    }
    out.push("}");

    for (const staticLine of block.staticLines) {
      if (localName !== className && staticLine.startsWith(`${className}.`)) {
        out.push(`${localName}${staticLine.slice(className.length)}`);
      } else {
        out.push(staticLine);
      }
    }
    if (localName !== className) {
      out.push(
        `globalThis.Object.defineProperty(${localName}, "name", { value: ${JSON.stringify(className)}, configurable: true });`,
      );
    }
    out.push(`exports.${className} = ${localName};`);
  }

  return inlinePrebuiltTypedIds(out.join("\n"), ids);
}

function readPrebuiltFullPublicExportNames(prebuiltSdkDir) {
  const fullPublicPath = path.join(prebuiltSdkDir, "generated", "godot.full.public.js");
  if (!fs.existsSync(fullPublicPath) || !fs.statSync(fullPublicPath).isFile()) {
    throw new Error(`独立工具链缺少预编译全量公共导出模块：${fullPublicPath}。`);
  }
  const allowed = new Set(["GODOT_FULL_BUILTIN_CLASS_METADATA"]);
  const text = fs.readFileSync(fullPublicPath, "utf8");
  for (const match of text.matchAll(/Object\.defineProperty\(exports,\s*"([A-Za-z0-9_]+)"/g)) {
    allowed.add(match[1]);
  }
  return allowed;
}

function collectKeptPrebuiltFullExports(prefixLines, allowedPublicExports, referencedIdentifiers, keepGlobalEnums = false) {
  const kept = new Set(["GODOT_FULL_BUILTIN_CLASS_METADATA"]);
  for (const line of prefixLines) {
    if (/\bvoid 0;\s*$/.test(line)) {
      continue;
    }
    const expMatch = /^exports\.([A-Za-z0-9_]+)\s*=\s*(?!exports\.[A-Za-z0-9_]+\s*=)/.exec(line);
    if (expMatch) {
      const name = expMatch[1];
      if (
        allowedPublicExports.has(name) &&
        (referencedIdentifiers.has(name) || (keepGlobalEnums && name.startsWith("GodotGlobal")))
      ) {
        kept.add(name);
      }
    }
  }
  return kept;
}

function buildSlimmedFullGeneratedJs(sourceText, allowedPublicExports, slimContext) {
  const lines = sourceText.split(/\r?\n/);
  const lazyIdx = lines.findIndex((line) => line.startsWith("const _gdDefLazy ="));
  const prefixLines = lazyIdx >= 0 ? lines.slice(0, lazyIdx) : lines;
  const keptFullExports = collectKeptPrebuiltFullExports(
    prefixLines,
    allowedPublicExports,
    slimContext.referencedIdentifiers,
    slimContext.keepAllBuiltinFacades,
  );

  const out = [];
  let index = 0;
  while (index < prefixLines.length) {
    const line = prefixLines[index];
    if (/^exports\.[A-Za-z0-9_]+\s*=\s*(?:exports\.[A-Za-z0-9_]+\s*=\s*)*void 0;$/.test(line)) {
      index += 1;
      continue;
    }
    if (line.startsWith("    // @generated-builtin-facade ")) {
      index += 1;
      continue;
    }
    const facadeMatch = /^    installGodotBuiltinMethodFacade\([^,]+,\s*"([A-Za-z0-9_]+)",/.exec(line);
    if (facadeMatch) {
      let end = index + 1;
      while (end < prefixLines.length && prefixLines[end] !== "    });") {
        end += 1;
      }
      const keepFacade =
        slimContext.keepAllBuiltinFacades || slimContext.referencedIdentifiers.has(facadeMatch[1]);
      if (keepFacade) {
        for (let k = index; k <= Math.min(end, prefixLines.length - 1); k += 1) {
          out.push(prefixLines[k]);
        }
      }
      index = end + 1;
      continue;
    }
    const constObjMatch = /^exports\.([A-Za-z0-9_]+) = \{$/.exec(line);
    if (constObjMatch) {
      const name = constObjMatch[1];
      let end = index + 1;
      while (end < prefixLines.length && prefixLines[end] !== "};") {
        end += 1;
      }
      if (name === "GODOT_FULL_BUILTIN_CLASS_METADATA" && !slimContext.referencedIdentifiers.has(name)) {
        out.push("exports.GODOT_FULL_BUILTIN_CLASS_METADATA = {};");
      } else if (keptFullExports.has(name)) {
        for (let k = index; k <= Math.min(end, prefixLines.length - 1); k += 1) {
          out.push(prefixLines[k]);
        }
      }
      index = end + 1;
      continue;
    }
    const constScalarMatch = /^exports\.([A-Za-z0-9_]+) = .+;$/.exec(line);
    if (constScalarMatch) {
      const name = constScalarMatch[1];
      if (keptFullExports.has(name)) {
        out.push(line);
      }
      index += 1;
      continue;
    }
    const helperClassMatch = /^class ([A-Za-z0-9_]+) \{$/.exec(line);
    if (helperClassMatch) {
      const name = helperClassMatch[1];
      let end = index + 1;
      while (end < prefixLines.length && prefixLines[end] !== "}") {
        end += 1;
      }
      let nextIdx = end + 1;
      const exportLine = prefixLines[nextIdx] === `exports.${name} = ${name};` ? prefixLines[nextIdx] : "";
      if (exportLine) {
        nextIdx += 1;
      }
      if (keptFullExports.has(name)) {
        for (let k = index; k <= Math.min(end, prefixLines.length - 1); k += 1) {
          out.push(prefixLines[k]);
        }
        if (exportLine) {
          out.push(exportLine);
        }
      }
      index = nextIdx;
      continue;
    }
    out.push(line);
    index += 1;
  }

  return {
    sourceText: out.join("\n"),
    keptFullExports,
  };
}

function buildSlimmedFullPublicJs(keptFullExports) {
  const names = Array.from(keptFullExports).sort();
  const lines = [
    '"use strict";',
    'globalThis.Object.defineProperty(exports, "__esModule", { value: true });',
    'var godot_full_generated_js_1 = require("./godot.full.generated.js");',
  ];
  for (const name of names) {
    lines.push(
      `globalThis.Object.defineProperty(exports, ${JSON.stringify(name)}, { enumerable: true, get: function () { return godot_full_generated_js_1.${name}; } });`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function buildSlimmedPrebuiltIdsJs(sourceText, slimContext) {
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
  const classTables = new Set(["GODOT_TYPED_CLASS_IDS", "GODOT_FULL_CLASS_IDS"]);
  const keepAllTables = new Set(["GODOT_FULL_BUILTIN_CLASS_IDS"]);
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
      const startMatch = /^exports\.(GODOT_(?:TYPED|FULL)_[A-Z_]+) = \{$/.exec(line);
      if (startMatch) {
        activeTable = startMatch[1];
      }
      out.push(line);
      continue;
    }
    if (line.startsWith("};")) {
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
  return out.join("\n").replace(/,\s*\n(\};)/g, "\n$1");
}

function lowerJsToEs2019Compact(ts, sourceText, fileName) {
  const transpiled = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2019,
      module: ts.ModuleKind.CommonJS,
      allowJs: true,
      removeComments: true,
      sourceMap: false,
      inlineSourceMap: false,
      esModuleInterop: false,
    },
    fileName,
    reportDiagnostics: true,
  });
  const blocking = (transpiled.diagnostics || []).find(
    (diag) => diag.category === ts.DiagnosticCategory.Error,
  );
  if (blocking) {
    const message = ts.flattenDiagnosticMessageText(blocking.messageText, "\n");
    throw new Error(`独立 SDK 模块 ES2019 降级失败：${fileName}：${message}`);
  }
  return transpiled.outputText.replace(
    /(?<!globalThis\.)\bObject\.defineProperty\(exports,/g,
    "globalThis.Object.defineProperty(exports,",
  );
}

function compactLines(sourceText) {
  return (
    sourceText
      .split(/\r?\n/)
      .map((line) => line.replace(/^[ \t]+/, ""))
      .filter(Boolean)
      .join("\n") + "\n"
  );
}

function createStandaloneSlimContext(root, prebuiltSdkDir, sdkIndex, outputDir, userResources, options, helpers) {
  const keepAllMembersOnKeptClasses = Boolean(options && options.keepAllMembersOnKeptClasses);
  const keepAllBuiltinFacades = Boolean(options && options.keepAllBuiltinFacades);
  const referencedIdentifiers = new Set(helpers.CORE_MINIGAME_KEPT_GODOT_CLASSES);
  for (const id of sdkIndex.behaviourRuntimeIdentifiers || []) {
    referencedIdentifiers.add(id);
  }
  if (options && options.extraIdentifiers) {
    for (const id of options.extraIdentifiers) {
      referencedIdentifiers.add(id);
    }
  }

  const scanContentIdentifiers = (content) => {
    for (const match of content.matchAll(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g)) {
      referencedIdentifiers.add(match[0]);
    }
    for (const sigMatch of content.matchAll(/\blistenSignal\s*(?:<[^>]*>)?\s*\([^,]+,\s*["'`]([a-z0-9_]+)["'`]/g)) {
      const pascal = sigMatch[1].replace(/(^|_)([a-z0-9])/g, (_, __, ch) => ch.toUpperCase());
      if (pascal) {
        referencedIdentifiers.add(`connect${pascal}`);
        referencedIdentifiers.add(`disconnect${pascal}`);
      }
    }
  };

  const tsScanRoot =
    options && options.projectDir && fs.existsSync(options.projectDir)
      ? options.projectDir
      : options && options.sourceDir && fs.existsSync(options.sourceDir)
        ? options.sourceDir
        : "";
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
    if (fs.existsSync(filePath)) {
      scanContentIdentifiers(fs.readFileSync(filePath, "utf8"));
    }
  }

  const ids = loadPrebuiltTypedIds(prebuiltSdkDir);
  const typedGeneratedPath = path.join(prebuiltSdkDir, "generated", "godot.typed.generated.js");
  if (!fs.existsSync(typedGeneratedPath) || !fs.statSync(typedGeneratedPath).isFile()) {
    throw new Error(`独立工具链缺少预编译 SDK 模块：${typedGeneratedPath}。`);
  }
  const parsedTypedModule = parsePrebuiltLazyTypedModule(fs.readFileSync(typedGeneratedPath, "utf8"));

  const classOrder = sdkIndex.classOrder;
  const knownClasses = new Set(classOrder);
  const parentByClass = sdkIndex.parentByClass || {};
  const constructibleByClass = sdkIndex.constructibleByClass || {};
  const keptClasses = new Set();

  const visitClass = (className) => {
    if (!className || !knownClasses.has(className) || keptClasses.has(className)) {
      return;
    }
    keptClasses.add(className);
    const parent = parentByClass[className];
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

  if (!keepAllMembersOnKeptClasses) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const className of Array.from(keptClasses)) {
        const block = parsedTypedModule.classBlocks.get(className);
        if (!block) continue;
        const prunedSource = prunePrebuiltClassMemberLines(block.memberLines, referencedIdentifiers).join("\n");
        for (const wrapMatch of prunedSource.matchAll(
          /(?:wrapTypedGodotObject\)\(|wrapTypedObject\)\(|this\.wrapTypedObject\(|wrapTypedGodotObject\()(?:_lc_)?([A-Za-z0-9_]+)(?:\(\))?\s*,/g,
        )) {
          const retClass = wrapMatch[1];
          if (knownClasses.has(retClass) && !keptClasses.has(retClass)) {
            visitClass(retClass);
            changed = true;
          }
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
      parentByClass[className] || "",
      constructibleByClass[className] ? 1 : 0,
    ];
  }

  return {
    ids,
    classOrder,
    keptClasses,
    lazyClassSpecs,
    referencedIdentifiers,
    keepAllMembersOnKeptClasses,
    keepAllBuiltinFacades,
    parsedTypedModule,
  };
}

function installStandalonePrebuiltSdkModules(root, outputDir, resources, options, helpers) {
  const bindingProfile = helpers.resolveBindingProfile(options.bindingProfile);
  const prebuiltSdkDir = path.join(root, "prebuilt", "sdk", bindingProfile, "godottsx");
  if (!fs.existsSync(prebuiltSdkDir) || !fs.statSync(prebuiltSdkDir).isDirectory()) {
    throw new Error(`独立工具链缺少预编译 ${bindingProfile} 档位 SDK 目录：${prebuiltSdkDir}。`);
  }
  const sdkIndex = loadStandaloneSdkIndex(root);
  if (!sdkIndex.runtimeModules.includes("godot-native-containers")) {
    throw new Error("独立工具链 SDK 索引缺少 godot-native-containers 模块。");
  }
  const tsPath = path.join(root, "node_modules", "typescript");
  if (!fs.existsSync(tsPath)) {
    throw new Error(`独立工具链缺少内建 TypeScript 编译器依赖：${tsPath}。`);
  }
  const ts = require(tsPath);

  const slimEnabled = options.slimMiniGameGeneratedSdk === true;
  const slimContext = slimEnabled
    ? createStandaloneSlimContext(root, prebuiltSdkDir, sdkIndex, outputDir, resources, options, helpers)
    : null;

  const allowedPublicExports = slimEnabled ? readPrebuiltFullPublicExportNames(prebuiltSdkDir) : null;
  let computedKeptFullExports = null;
  for (const relativeModule of sdkIndex.runtimeModules) {
    const srcPath = path.join(prebuiltSdkDir, `${relativeModule}.js`);
    if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
      throw new Error(`独立工具链缺少预编译 ${bindingProfile} SDK 模块：godottsx/${relativeModule}.js`);
    }
    const targetRelative = helpers.normalizePath(path.posix.join("godottsx", `${relativeModule}.js`));
    const targetPath = path.join(outputDir, targetRelative);
    helpers.assertInside(targetPath, outputDir);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });

    let outputText;
    if (!slimEnabled) {
      outputText = fs.readFileSync(srcPath, "utf8");
    } else if (relativeModule === "generated/godot.typed.generated") {
      const slimmed = buildSlimmedTypedGeneratedJs(slimContext.parsedTypedModule, slimContext, helpers);
      outputText = lowerJsToEs2019Compact(ts, slimmed, srcPath);
      outputText += `\n${helpers.createLazyMiniGameGodotClassesSource(slimContext.lazyClassSpecs)}\n`;
      if (bindingProfile === "speed") {
        outputText += `\n${helpers.speedDirectNativeConstructorExportsSource(outputText)}\n`;
      }
      outputText = compactLines(outputText);
    } else if (relativeModule === "generated/godot.full.generated") {
      const fullRes = buildSlimmedFullGeneratedJs(
        fs.readFileSync(srcPath, "utf8"),
        allowedPublicExports,
        slimContext,
      );
      computedKeptFullExports = fullRes.keptFullExports;
      outputText = compactLines(lowerJsToEs2019Compact(ts, fullRes.sourceText, srcPath));
    } else if (relativeModule === "generated/godot.full.public") {
      if (!computedKeptFullExports) {
        const fullSrcPath = path.join(prebuiltSdkDir, "generated", "godot.full.generated.js");
        const fullRes = buildSlimmedFullGeneratedJs(
          fs.readFileSync(fullSrcPath, "utf8"),
          allowedPublicExports,
          slimContext,
        );
        computedKeptFullExports = fullRes.keptFullExports;
      }
      outputText = compactLines(buildSlimmedFullPublicJs(computedKeptFullExports));
    } else if (relativeModule === "generated/godot.typed.ids" || relativeModule === "generated/godot.full.ids") {
      const slimIds = buildSlimmedPrebuiltIdsJs(fs.readFileSync(srcPath, "utf8"), slimContext);
      outputText = compactLines(lowerJsToEs2019Compact(ts, slimIds, srcPath));
    } else {
      outputText = compactLines(lowerJsToEs2019Compact(ts, fs.readFileSync(srcPath, "utf8"), srcPath));
    }

    fs.writeFileSync(targetPath, outputText, "utf8");
    helpers.pushUniqueResource(resources, targetRelative);
  }

  helpers.assertNativeContainerConstructorsGenerated(outputDir);

  const godotEntry = path.join(outputDir, "godottsx", "godot.js");
  fs.mkdirSync(path.dirname(godotEntry), { recursive: true });
  fs.writeFileSync(godotEntry, '"use strict";\nmodule.exports = require("./index.js");\n', "utf8");
  helpers.pushUniqueResource(resources, "godottsx/godot.js");

  const packageGodotEntry = path.join(outputDir, "node_modules", "godottsx", "godot.js");
  fs.mkdirSync(path.dirname(packageGodotEntry), { recursive: true });
  fs.writeFileSync(packageGodotEntry, '"use strict";\nmodule.exports = require("../../godottsx/godot.js");\n', "utf8");
  helpers.pushUniqueResource(resources, "node_modules/godottsx/godot.js");

  return slimContext;
}

module.exports = {
  installStandalonePrebuiltSdkModules,
  loadStandaloneSdkIndex,
};
