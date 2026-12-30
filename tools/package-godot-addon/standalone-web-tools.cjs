"use strict";

// 独立发行工具链（godottsx-toolchain.tar.gz）的 Web H5、微信与抖音小游戏打包依赖清单与打包期预处理模块。
// 所有打入 libs/godottsx 的工具、共享 SDK 与宿主适配器均在此显式登记，拒绝整仓/整目录复制或夹带无关文件。

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const { SDK_MODULES } = require("./sdk-commonjs-builder.cjs");

const PACKED_ARRAY_TAG_PATTERN = /^packed-[a-z0-9]+-array$/;

const WEB_EXPORT_TOOL_FILES = Object.freeze([
  "tools/minigame-project-config/minigame-project-config.cjs",
  "tools/minigame-project-config/export-profiles-store.cjs",
  "tools/package-web-h5/package-web-h5.cjs",
  "tools/package-web-h5/web-h5-channels.cjs",
  "tools/package-web-h5/runtime-templates/boot-h5.js",
  "tools/package-web-h5/runtime-templates/h5-shell.css",
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-wechat-minigame/wechat-json-module-wrappers.cjs",
  "tools/package-wechat-minigame/inflate-raw.cjs",
  "tools/package-wechat-minigame/wechat-package-lease.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  "tools/build-minigame-js-resources/build-minigame-js-resources.cjs",
  "tools/build-minigame-js-resources/standalone-sdk.cjs",
  "tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs",
  "tools/godot-web-minigame-template/godot-web-minigame-template.cjs",
  "tools/package-domestic-minigame/rpk-builder.cjs",
  "tools/web-wasm-side-module-abi/audit-side-module-abi.cjs",
  "tools/wechat-render-strategies/wechat-render-strategies.cjs",
  "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",
  "tools/minigame-ts-bundle/minigame-ts-bundle.cjs",
  "tools/runtime-evidence-channel/runtime-evidence-channel.cjs",
]);

const SHARED_SDK_RUNTIME_FILES = Object.freeze([
  "mini-game-host/shared-sdk/package.json",
  "mini-game-host/shared-sdk/canvas-context.js",
  "mini-game-host/shared-sdk/capability-matrix.js",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/godot-typed-abi.js",
  "mini-game-host/shared-sdk/hotupdate-wasm-client.js",
  "mini-game-host/shared-sdk/minigame-binary-io.js",
  "mini-game-host/shared-sdk/platform-contract.js",
  "mini-game-host/shared-sdk/platform-registry.js",
  "mini-game-host/shared-sdk/resource.js",
  "mini-game-host/shared-sdk/response.js",
  "mini-game-host/shared-sdk/runtime-backend.js",
  "mini-game-host/shared-sdk/task.js",
  "mini-game-host/shared-sdk/util.js",
  "mini-game-host/shared-sdk/utils.js",
  "mini-game-host/platforms/minigame-pck-disk-cache.js",
  "mini-game-host/platforms/minigame-bundle-disk-bridge.js",
]);

const WECHAT_HOST_FIXED_FILES = Object.freeze([
  "wechat-host/godottsx-minigame-compat.js",
  "wechat-host/wechat-godot-adapter.js",
]);

const DOUYIN_HOST_FIXED_FILES = Object.freeze([
  "douyin-host/douyin-godot-adapter.js",
]);

const PREPROCESSED_SHARED_SDK_MANIFESTS = Object.freeze([
  "mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json",
  "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json",
]);

const STANDALONE_SDK_INDEX_REL_PATH = "prebuilt/sdk/minigame-sdk-index.json";
const STANDALONE_TVM_MODEL_INDEX_REL_PATH = "prebuilt/sdk/godot-tvm-object-model.index.json.br";

function collectDirectoryJsFiles(repoRoot, relDir, requiredEntries = []) {
  const absDir = path.join(repoRoot, relDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`独立工具链缺少必需宿主目录：${relDir}`);
  }
  const files = [];
  const visit = (currentDir) => {
    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".js")) {
        files.push(path.relative(repoRoot, fullPath).replace(/\\/g, "/"));
      }
    }
  };
  visit(absDir);
  files.sort();
  if (files.length === 0) {
    throw new Error(`独立工具链宿主目录为空：${relDir}`);
  }
  for (const required of requiredEntries) {
    if (!files.includes(required)) {
      throw new Error(`独立工具链宿主目录缺少必需入口文件：${required}`);
    }
  }
  return files;
}

function compactPackedCallableMembers(collection, idField) {
  if (!collection || typeof collection !== "object") {
    return null;
  }
  const result = {};
  let count = 0;
  for (const [memberName, member] of Object.entries(collection)) {
    if (!member || !Array.isArray(member.arguments) || member.arguments.length === 0) {
      continue;
    }
    const tags = member.arguments.map((arg) => {
      const tag = String((arg && (arg.tag || arg.typeTag)) || "");
      return PACKED_ARRAY_TAG_PATTERN.test(tag) ? tag : "";
    });
    if (!tags.some(Boolean)) {
      continue;
    }
    result[memberName] = {
      [idField]: Number(member[idField]) >>> 0,
      arguments: tags.map((tag) => (tag ? { tag } : {})),
    };
    count += 1;
  }
  return count > 0 ? result : null;
}

function compactPackedPropertyMembers(collection) {
  if (!collection || typeof collection !== "object") {
    return null;
  }
  const result = {};
  let count = 0;
  for (const [propName, prop] of Object.entries(collection)) {
    const tag = String((prop && (prop.tag || prop.typeTag)) || "");
    if (!PACKED_ARRAY_TAG_PATTERN.test(tag)) {
      continue;
    }
    result[propName] = {
      propertyId: Number(prop.propertyId) >>> 0,
      tag,
    };
    count += 1;
  }
  return count > 0 ? result : null;
}

function preprocessTypedObjectModelManifest(rawModel) {
  if (!rawModel || typeof rawModel !== "object" || !rawModel.classes || typeof rawModel.classes !== "object") {
    throw new Error("godot-typed-object-model.manifest.json 结构无效，无法执行独立工具链预处理。");
  }
  const classes = {};
  for (const [className, entry] of Object.entries(rawModel.classes)) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const slimEntry = {
      classId: Number(entry.classId) >>> 0,
    };
    if (typeof entry.inherits === "string" && entry.inherits) {
      slimEntry.inherits = entry.inherits;
    }
    if (entry.constructible === true) {
      slimEntry.constructible = true;
    }
    const methods = compactPackedCallableMembers(entry.methods, "methodId");
    const properties = compactPackedPropertyMembers(entry.properties);
    const signals = compactPackedCallableMembers(entry.signals, "signalId");
    if (methods) {
      slimEntry.methods = methods;
    }
    if (properties) {
      slimEntry.properties = properties;
    }
    if (signals) {
      slimEntry.signals = signals;
    }
    classes[className] = slimEntry;
  }
  return {
    schemaVersion: rawModel.schemaVersion || 1,
    classes,
  };
}

function preprocessFullApiAbiManifest(rawFullApi) {
  if (!rawFullApi || typeof rawFullApi !== "object") {
    throw new Error("godot-full-api-abi.manifest.json 结构无效，无法执行独立工具链预处理。");
  }
  return {
    schemaVersion: rawFullApi.schemaVersion || 1,
  };
}

// 为独立工具链 TVM 编译器生成与源码 manifest 同键名投影的无损对象模型索引（不改变运行时 packedArray 清单，也不硬编码任何类或方法）
function buildStandaloneTvmObjectModelIndex(rawModel) {
  if (!rawModel || typeof rawModel !== "object" || !rawModel.classes || typeof rawModel.classes !== "object") {
    throw new Error("godot-typed-object-model.manifest.json 结构无效，无法生成独立 TVM 编译器对象模型索引。");
  }
  const classes = {};
  let propertyCount = 0;
  let methodCount = 0;

  for (const [className, entry] of Object.entries(rawModel.classes)) {
    if (!entry || typeof entry !== "object") continue;
    const projected = {
      classId: typeof entry.classId === "number" ? entry.classId >>> 0 : 0,
    };
    if (typeof entry.inherits === "string" && entry.inherits) {
      projected.inherits = entry.inherits;
    }

    if (entry.properties && typeof entry.properties === "object") {
      const propsOut = {};
      let pCount = 0;
      for (const [snake, prop] of Object.entries(entry.properties)) {
        if (!prop || typeof prop.propertyId !== "number") continue;
        const pEntry = {
          propertyId: prop.propertyId >>> 0,
          tag: String(prop.accessorAbiTag || prop.tag || ""),
        };
        if (prop.writable === false) pEntry.writable = false;
        if (prop.readonly === true) pEntry.readonly = true;
        propsOut[snake] = pEntry;
        pCount += 1;
      }
      if (pCount > 0) {
        projected.properties = propsOut;
        propertyCount += pCount;
      }
    }

    if (entry.methods && typeof entry.methods === "object") {
      const methodsOut = {};
      let mCount = 0;
      for (const [snake, meth] of Object.entries(entry.methods)) {
        if (!meth || typeof meth.methodId !== "number") continue;
        const args = Array.isArray(meth.arguments) ? meth.arguments : [];
        const mEntry = {
          methodId: meth.methodId >>> 0,
          requiredArgumentCount: Number(meth.requiredArgumentCount || 0) >>> 0,
          fixedArgumentCount: Number(meth.fixedArgumentCount || args.length) >>> 0,
          returnTag: String(meth.returnTag || "void"),
          arguments: args.map((arg) => ({ tag: String((arg && (arg.tag || arg.typeTag)) || "") })),
        };
        if (meth.isStatic) mEntry.isStatic = true;
        if (meth.isVararg) mEntry.isVararg = true;
        methodsOut[snake] = mEntry;
        mCount += 1;
      }
      if (mCount > 0) {
        projected.methods = methodsOut;
        methodCount += mCount;
      }
    }

    classes[className] = projected;
  }

  return {
    index: {
      schemaVersion: rawModel.schemaVersion || 1,
      classes,
    },
    classCount: Object.keys(classes).length,
    propertyCount,
    methodCount,
  };
}

function extractIdentifiersAndSignals(sourceText) {
  const identifiers = new Set();
  for (const match of sourceText.matchAll(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g)) {
    identifiers.add(match[0]);
  }
  for (const sigMatch of sourceText.matchAll(/\blistenSignal\s*(?:<[^>]*>)?\s*\([^,]+,\s*["'`]([a-z0-9_]+)["'`]/g)) {
    const pascal = sigMatch[1].replace(/(^|_)([a-z0-9])/g, (_, __, ch) => ch.toUpperCase());
    if (pascal) {
      identifiers.add(`connect${pascal}`);
      identifiers.add(`disconnect${pascal}`);
    }
  }
  return Array.from(identifiers).sort();
}

function buildStandaloneSdkIndex(repoRoot) {
  const typedGeneratedPath = path.join(repoRoot, "js-core", "generated", "godot.typed.generated.ts");
  const typedIdsPath = path.join(repoRoot, "js-core", "generated", "godot.typed.ids.ts");
  const behaviourRuntimePath = path.join(repoRoot, "js-core", "behaviour-runtime.ts");
  for (const [label, absPath] of [
    ["js-core/generated/godot.typed.generated.ts", typedGeneratedPath],
    ["js-core/generated/godot.typed.ids.ts", typedIdsPath],
    ["js-core/behaviour-runtime.ts", behaviourRuntimePath],
  ]) {
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`打包独立 SDK 裁剪索引时缺少源文件：${label}`);
    }
  }

  const typedGeneratedSource = fs.readFileSync(typedGeneratedPath, "utf8");
  const lines = typedGeneratedSource.split(/\r?\n/);
  const classOrder = [];
  const parentByClass = {};
  const constructibleByClass = {};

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
      parentByClass[className] = baseName;
    }
    constructibleByClass[className] = !isProtectedCtor;
    i = endIndex;
  }

  if (classOrder.length === 0) {
    throw new Error("解析 js-core/generated/godot.typed.generated.ts 未发现任何 Godot 类型类定义。");
  }

  const idsRaw = fs
    .readFileSync(typedIdsPath, "utf8")
    .replace(/export const /g, "this.")
    .replace(/ as const;/g, ";");
  const sandbox = {};
  vm.runInNewContext(idsRaw, sandbox, { filename: typedIdsPath });
  const classIds = sandbox.GODOT_TYPED_CLASS_IDS || {};
  if (Object.keys(classIds).length === 0) {
    throw new Error("解析 js-core/generated/godot.typed.ids.ts 未发现 GODOT_TYPED_CLASS_IDS。");
  }

  const runtimeModules = SDK_MODULES.map((mod) => mod.slice("godottsx/".length, -3));
  const behaviourRuntimeIdentifiers = extractIdentifiersAndSignals(fs.readFileSync(behaviourRuntimePath, "utf8"));

  return {
    schemaVersion: 1,
    runtimeModules,
    classOrder,
    parentByClass,
    constructibleByClass,
    classIds,
    behaviourRuntimeIdentifiers,
  };
}

function copyExplicitFileList(repoRoot, dstCliRoot, relFiles, categoryLabel) {
  let rawBytes = 0;
  const copied = [];
  for (const relPath of relFiles) {
    const src = path.join(repoRoot, relPath);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
      throw new Error(`独立工具链 ${categoryLabel} 缺少必需文件：${relPath}`);
    }
    const stat = fs.statSync(src);
    if (stat.size <= 0) {
      throw new Error(`独立工具链 ${categoryLabel} 文件为空：${relPath}`);
    }
    const dst = path.join(dstCliRoot, relPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    rawBytes += stat.size;
    copied.push(relPath);
  }
  return {
    count: copied.length,
    rawBytes,
    files: copied,
  };
}

function stageStandaloneWebExportTools(repoRoot, dstCliRoot) {
  const webExportTools = copyExplicitFileList(repoRoot, dstCliRoot, WEB_EXPORT_TOOL_FILES, "Web/小游戏打包工具");
  const sharedSdkRuntime = copyExplicitFileList(repoRoot, dstCliRoot, SHARED_SDK_RUNTIME_FILES, "共享 SDK 运行时");

  const wechatSdkFiles = collectDirectoryJsFiles(repoRoot, "wechat-host/godot-sdk", [
    "wechat-host/godot-sdk/index.js",
    "wechat-host/godot-sdk/sdk.js",
  ]);
  const wechatHost = copyExplicitFileList(
    repoRoot,
    dstCliRoot,
    [...WECHAT_HOST_FIXED_FILES, ...wechatSdkFiles],
    "微信小游戏宿主与 SDK",
  );

  const douyinSdkFiles = collectDirectoryJsFiles(repoRoot, "douyin-host/godot-sdk", [
    "douyin-host/godot-sdk/index.js",
    "douyin-host/godot-sdk/sdk.js",
  ]);
  const douyinHost = copyExplicitFileList(
    repoRoot,
    dstCliRoot,
    [...DOUYIN_HOST_FIXED_FILES, ...douyinSdkFiles],
    "抖音小游戏宿主与 SDK",
  );

  // 打包期预处理共享 SDK 生成清单：仅保留运行期封装器所需的最小字段，避免将 34 MB 原始清单塞入发行包
  const typedModelSrc = path.join(repoRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[0]);
  const fullApiSrc = path.join(repoRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[1]);
  for (const [relPath, absPath] of [
    [PREPROCESSED_SHARED_SDK_MANIFESTS[0], typedModelSrc],
    [PREPROCESSED_SHARED_SDK_MANIFESTS[1], fullApiSrc],
  ]) {
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`独立工具链缺少共享 SDK 生成清单源文件：${relPath}`);
    }
  }
  const sourceBytesBeforePreprocess = fs.statSync(typedModelSrc).size + fs.statSync(fullApiSrc).size;
  const rawTypedModel = JSON.parse(fs.readFileSync(typedModelSrc, "utf8"));
  const typedModelSlim = preprocessTypedObjectModelManifest(rawTypedModel);
  const fullApiSlim = preprocessFullApiAbiManifest(JSON.parse(fs.readFileSync(fullApiSrc, "utf8")));
  const typedModelOut = Buffer.from(`${JSON.stringify(typedModelSlim)}\n`, "utf8");
  const fullApiOut = Buffer.from(`${JSON.stringify(fullApiSlim)}\n`, "utf8");

  const typedModelDst = path.join(dstCliRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[0]);
  const fullApiDst = path.join(dstCliRoot, PREPROCESSED_SHARED_SDK_MANIFESTS[1]);
  fs.mkdirSync(path.dirname(typedModelDst), { recursive: true });
  fs.writeFileSync(typedModelDst, typedModelOut);
  fs.writeFileSync(fullApiDst, fullApiOut);

  const sharedSdkPreprocessedManifests = {
    count: PREPROCESSED_SHARED_SDK_MANIFESTS.length,
    rawBytes: typedModelOut.length + fullApiOut.length,
    sourceBytesBeforePreprocess,
    files: [...PREPROCESSED_SHARED_SDK_MANIFESTS],
  };

  // 打包期生成专供独立 TVM 编译器消费的同键名投影 Brotli 对象模型索引，避免将 14MB 完整清单写入 Web 运行时目录
  const tvmModelBuilt = buildStandaloneTvmObjectModelIndex(rawTypedModel);
  const tvmModelJsonBuf = Buffer.from(JSON.stringify(tvmModelBuilt.index), "utf8");
  const tvmModelBrBuf = zlib.brotliCompressSync(tvmModelJsonBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
  });
  const tvmModelDst = path.join(dstCliRoot, STANDALONE_TVM_MODEL_INDEX_REL_PATH);
  fs.mkdirSync(path.dirname(tvmModelDst), { recursive: true });
  fs.writeFileSync(tvmModelDst, tvmModelBrBuf);
  const standaloneTvmModelIndex = {
    count: 1,
    rawBytes: tvmModelBrBuf.length,
    sha256: crypto.createHash("sha256").update(tvmModelBrBuf).digest("hex"),
    uncompressedBytes: tvmModelJsonBuf.length,
    uncompressedSha256: crypto.createHash("sha256").update(tvmModelJsonBuf).digest("hex"),
    classCount: tvmModelBuilt.classCount,
    propertyCount: tvmModelBuilt.propertyCount,
    methodCount: tvmModelBuilt.methodCount,
    files: [STANDALONE_TVM_MODEL_INDEX_REL_PATH],
  };

  // 打包期生成轻量独立 SDK 裁剪索引，使消费者无需仓库 js-core 源码即可基于 prebuilt/sdk/<profile> 执行等价按需裁剪
  const sdkIndex = buildStandaloneSdkIndex(repoRoot);
  const sdkIndexBuf = Buffer.from(`${JSON.stringify(sdkIndex)}\n`, "utf8");
  const sdkIndexDst = path.join(dstCliRoot, STANDALONE_SDK_INDEX_REL_PATH);
  fs.mkdirSync(path.dirname(sdkIndexDst), { recursive: true });
  fs.writeFileSync(sdkIndexDst, sdkIndexBuf);
  const standaloneSdkIndex = {
    count: 1,
    rawBytes: sdkIndexBuf.length,
    classCount: sdkIndex.classOrder.length,
    files: [STANDALONE_SDK_INDEX_REL_PATH],
  };

  const categories = {
    webExportTools,
    sharedSdkRuntime,
    sharedSdkPreprocessedManifests,
    wechatHost,
    douyinHost,
    standaloneSdkIndex,
    standaloneTvmModelIndex,
  };
  const totalFileCount = Object.values(categories).reduce((sum, item) => sum + item.count, 0);
  const totalRawBytes = Object.values(categories).reduce((sum, item) => sum + item.rawBytes, 0);

  return {
    schemaVersion: 1,
    totalFileCount,
    totalRawBytes,
    categories,
  };
}

function getRequiredStandaloneWebExportPaths() {
  return [
    ...WEB_EXPORT_TOOL_FILES,
    ...SHARED_SDK_RUNTIME_FILES,
    ...PREPROCESSED_SHARED_SDK_MANIFESTS,
    ...WECHAT_HOST_FIXED_FILES,
    "wechat-host/godot-sdk/index.js",
    "wechat-host/godot-sdk/sdk.js",
    ...DOUYIN_HOST_FIXED_FILES,
    "douyin-host/godot-sdk/index.js",
    "douyin-host/godot-sdk/sdk.js",
    STANDALONE_SDK_INDEX_REL_PATH,
    STANDALONE_TVM_MODEL_INDEX_REL_PATH,
  ];
}

function verifyStandaloneWebExportLayout(toolchainRoot) {
  const resolvedRoot = path.resolve(toolchainRoot);
  const missing = [];
  for (const relPath of getRequiredStandaloneWebExportPaths()) {
    const absPath = path.join(resolvedRoot, relPath);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile() || fs.statSync(absPath).size <= 0) {
      missing.push(relPath);
    }
  }
  return {
    ok: missing.length === 0,
    missing,
  };
}

module.exports = {
  DOUYIN_HOST_FIXED_FILES,
  PREPROCESSED_SHARED_SDK_MANIFESTS,
  SHARED_SDK_RUNTIME_FILES,
  STANDALONE_SDK_INDEX_REL_PATH,
  STANDALONE_TVM_MODEL_INDEX_REL_PATH,
  WEB_EXPORT_TOOL_FILES,
  WECHAT_HOST_FIXED_FILES,
  buildStandaloneSdkIndex,
  buildStandaloneTvmObjectModelIndex,
  getRequiredStandaloneWebExportPaths,
  preprocessFullApiAbiManifest,
  preprocessTypedObjectModelManifest,
  stageStandaloneWebExportTools,
  verifyStandaloneWebExportLayout,
};
