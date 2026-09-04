#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const packagerPath = path.join(root, "tools", "package-wechat-minigame", "package-wechat-minigame.cjs");
const packagerSource = fs.readFileSync(packagerPath, "utf8");
const jsonWrapperModulePath = path.join(
  root,
  "tools",
  "package-wechat-minigame",
  "wechat-json-module-wrappers.cjs",
);
assert.ok(fs.existsSync(jsonWrapperModulePath), "缺少微信 JSVM 通用 JSON module wrapper 生成器。");
const { installJsonModuleWrappers } = require(jsonWrapperModulePath);
const resolveMainModuleSource = extractFunction(packagerSource, "resolveGodotMainModule", true);
const resolveBridgeSource = extractFunction(packagerSource, "resolveGodotTypedAbiBridge");
const describeBridgeSource = extractFunction(packagerSource, "describeGodotTypedAbiBridgeState");
const generatedSnippet = [resolveMainModuleSource, resolveBridgeSource, describeBridgeSource].filter(Boolean).join("\n");

assert.doesNotMatch(
  generatedSnippet,
  /\bwindow\b/,
  "微信 JSVM Typed ABI resolver 不得依赖 Webview window。",
);

for (const moduleOwner of ["globalThis", "GameGlobal", "wx"]) {
  const sideExports = {
    jsbradge_typed_abi_version: () => 2,
    jsbradge_typed_abi_capabilities: () => 0xff,
    jsbradge_typed_abi_runtime_id: () => 17,
    jsbradge_typed_abi_alloc() {},
    jsbradge_typed_abi_free() {},
  };
  const mainModule = {
    HEAPU8: new Uint8Array(16),
    __jsbradgeDynamicLibraryExports: {
      "godot/jsbradge_runtime.wasm": sideExports,
    },
  };
  const sandbox = {
    GameGlobal: {},
    wx: {},
    require(request) {
      assert.equal(request, "./mini-game-host/shared-sdk/godot-typed-abi.js");
      return {
        createTypedAbiBridge({ module }) {
          return {
            abiVersion: module.jsbradge_typed_abi_version(),
            capabilities: module.jsbradge_typed_abi_capabilities(),
            runtimeId: module.runtimeId,
          };
        },
      };
    },
  };
  sandbox.globalThis = sandbox;
  sandbox[moduleOwner].__jsbradgeGodotModule = mainModule;
  const context = vm.createContext(sandbox);
  const result = vm.runInContext(
    `(function executeGeneratedWechatResolver() {
      "use strict";
      const root = globalThis;
      ${generatedSnippet}
      const bridge = resolveGodotTypedAbiBridge();
      const state = describeGodotTypedAbiBridgeState();
      return {
        abiVersion: bridge && bridge.abiVersion,
        capabilities: bridge && bridge.capabilities,
        runtimeId: bridge && bridge.runtimeId,
        moduleAvailable: state.moduleAvailable,
        sideModuleAvailable: state.sideModuleAvailable
      };
    })();`,
    context,
    { filename: `wechat-jsvm-${moduleOwner}-resolver.js` },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    abiVersion: 2,
    capabilities: 0xff,
    runtimeId: 17,
    moduleAvailable: true,
    sideModuleAvailable: true,
  }, `微信 JSVM resolver 必须从 ${moduleOwner} 解析 Godot module。`);
}

const wrapperRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-json-wrapper-"));
process.on("exit", () => fs.rmSync(wrapperRoot, { recursive: true, force: true }));
const nestedJsonPath = path.join(wrapperRoot, "generated", "contract.manifest.json");
fs.mkdirSync(path.dirname(nestedJsonPath), { recursive: true });
fs.writeFileSync(nestedJsonPath, `${JSON.stringify({ schemaVersion: 2, values: [1, 2, 3] })}\n`, "utf8");
const wrappers = installJsonModuleWrappers(wrapperRoot);
assert.deepEqual(wrappers, ["generated/contract.manifest.json.js"]);
const wrapperModule = { exports: {} };
vm.runInNewContext(fs.readFileSync(`${nestedJsonPath}.js`, "utf8"), {
  module: wrapperModule,
  exports: wrapperModule.exports,
});
assert.deepEqual(JSON.parse(JSON.stringify(wrapperModule.exports)), {
  schemaVersion: 2,
  values: [1, 2, 3],
});

console.log("微信 JSVM Typed ABI 全局解析与 JSON module wrapper 回归通过。");

function extractFunction(source, name, optional = false) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  if (start < 0) {
    if (optional) return "";
    throw new Error(`缺少生成函数片段：${name}`);
  }
  const bodyStart = source.indexOf("{", start);
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = "";
      }
      continue;
    }
    if (character === '"' || character === "'" || character === "`") {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`生成函数片段未闭合：${name}`);
}
