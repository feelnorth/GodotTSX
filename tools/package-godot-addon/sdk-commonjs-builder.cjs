"use strict";

// 复用现有 SDK 转译逻辑，按 compact / speed 档位生成 CommonJS 运行时 SDK，
// 供源码仓 CLI 与独立发行工具链打包共用，不依赖 tests/ 辅助目录。

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SDK_MODULES = Object.freeze([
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
]);

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function buildCurrentCommonJsSdk(rootDir, outParentDir, bindingProfile = "speed", options = {}) {
  assert.ok(
    bindingProfile === "speed" || bindingProfile === "compact",
    `不支持的 SDK 绑定档位：${bindingProfile}`,
  );
  const modules = Array.isArray(options.modules) && options.modules.length > 0 ? options.modules : SDK_MODULES;
  const tsPath = path.join(rootDir, "node_modules", "typescript");
  if (!fs.existsSync(tsPath)) {
    throw new Error(`未找到打包所需的 TypeScript 编译器：${tsPath}（请先执行 npm ci）。`);
  }
  const ts = require(tsPath);
  const {
    materializeSpeedOnlyGeneratedSource,
    speedDirectNativeConstructorExportsSource,
    speedFlattenIndexReexports,
    transformTranspiledGeneratedClassesToLazy,
  } = require(path.join(rootDir, "tools", "build-minigame-js-resources", "build-minigame-js-resources.cjs"));

  const records = [];
  for (const mod of modules) {
    assert.match(mod, /^godottsx\/[a-zA-Z0-9_./-]+\.js$/u, `非法 SDK 模块路径：${mod}`);
    assert.ok(!mod.split("/").includes(".."), `SDK 模块路径不得包含上层跳转：${mod}`);
    const sourceRelative = "js-core/" + mod.slice("godottsx/".length, -3) + ".ts";
    const sourcePath = path.join(rootDir, sourceRelative);
    const bytes = fs.readFileSync(sourcePath);
    const rawSource = bytes.toString("utf8");
    const input =
      sourceRelative === "js-core/generated/godot.typed.generated.ts"
        ? materializeSpeedOnlyGeneratedSource(rawSource, bindingProfile)
        : rawSource;

    const result = ts.transpileModule(input, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        removeComments: Boolean(options.removeComments),
        sourceMap: false,
        inlineSourceMap: false,
        esModuleInterop: false,
      },
      fileName: sourcePath,
      reportDiagnostics: true,
    });
    const error = result.diagnostics?.find((d) => d.category === ts.DiagnosticCategory.Error);
    assert.ok(!error, error && ts.flattenDiagnosticMessageText(error.messageText, "\n"));

    let output = result.outputText.replace(
      /\bObject\.defineProperty\(exports,/gu,
      "globalThis.Object.defineProperty(exports,",
    );
    if (
      (sourceRelative === "js-core/generated/godot.typed.generated.ts" ||
        sourceRelative === "js-core/generated/godot.full.generated.ts") &&
      typeof transformTranspiledGeneratedClassesToLazy === "function"
    ) {
      output = transformTranspiledGeneratedClassesToLazy(output);
    }
    if (sourceRelative === "js-core/generated/godot.typed.generated.ts" && bindingProfile === "speed") {
      output += `\n${speedDirectNativeConstructorExportsSource(output)}\n`;
    } else if (
      sourceRelative === "js-core/index.ts" &&
      bindingProfile === "speed" &&
      typeof speedFlattenIndexReexports === "function"
    ) {
      output = speedFlattenIndexReexports(output);
    }
    if (mod === "godottsx/godot-typed-api.js" || mod === "godottsx/generated/godot.full.generated.js") {
      assert.ok(
        output.includes("createCallableFromFunction"),
        `SDK 模块缺少原生函数桥接 wiring：${mod}`,
      );
    }

    const dest = path.join(outParentDir, mod);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const outBuf = Buffer.from(output, "utf8");
    fs.writeFileSync(dest, outBuf);
    assert.equal(sha256Buffer(fs.readFileSync(sourcePath)), sha256Buffer(bytes), "转译期间源码不得被修改");
    records.push({
      module: mod,
      source: sourceRelative,
      bytes: outBuf.length,
      sha256: sha256Buffer(outBuf),
    });
  }

  const godotShimBuf = Buffer.from('"use strict";\nmodule.exports = require("./index.js");\n', "utf8");
  const godotShimDest = path.join(outParentDir, "godottsx", "godot.js");
  fs.mkdirSync(path.dirname(godotShimDest), { recursive: true });
  fs.writeFileSync(godotShimDest, godotShimBuf);
  records.push({
    module: "godottsx/godot.js",
    source: "<generated-shim>",
    bytes: godotShimBuf.length,
    sha256: sha256Buffer(godotShimBuf),
  });

  return {
    kind: "current-typescript-sdk-commonjs",
    bindingProfile,
    typescriptVersion: ts.version,
    modules: records,
  };
}

module.exports = {
  SDK_MODULES,
  buildCurrentCommonJsSdk,
};
