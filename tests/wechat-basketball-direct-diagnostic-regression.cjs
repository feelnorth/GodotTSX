const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const diagnosticScript = path.join(root, "tests", "run-wechat-basketball-direct-diagnostic.cjs");
const source = fs.readFileSync(diagnosticScript, "utf8");

const sandboxModule = { exports: {} };
const sandbox = {
  __dirname: path.dirname(diagnosticScript),
  module: sandboxModule,
  exports: sandboxModule.exports,
  process: {
    env: {
      WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: "0",
      JSBRADGE_WECHAT_PROFILE: "default",
      WECHAT_MINIGAME_RENDER_STRATEGY: "headless-canvas-validation",
      WECHAT_DEVTOOLS_VISUAL_MODE: "markers",
      WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "1",
    },
    execPath: process.execPath,
    exit() {},
  },
  require(id) {
    if (id === "child_process") {
      return {
        spawnSync() {
          return { status: 0 };
        },
      };
    }
    return require(id);
  },
};
sandbox.require.main = null;

vm.runInNewContext(source, sandbox, { filename: diagnosticScript });

assert.strictEqual(typeof sandboxModule.exports.createDirectDiagnosticEnv, "function");

const env = sandboxModule.exports.createDirectDiagnosticEnv({
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: "0",
  JSBRADGE_WECHAT_PROFILE: "default",
  WECHAT_MINIGAME_RENDER_STRATEGY: "headless-canvas-validation",
  WECHAT_DEVTOOLS_VISUAL_MODE: "markers",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "1",
});

assert.strictEqual(env.WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT, "1");
assert.strictEqual(env.JSBRADGE_WECHAT_PROFILE, "basketball");
assert.strictEqual(env.WECHAT_MINIGAME_RENDER_STRATEGY, "godot-webgl-direct");
assert.strictEqual(env.WECHAT_DEVTOOLS_VISUAL_MODE, "godot-basketball-commercial");
assert.strictEqual(env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS, "0");
assert.strictEqual(env.WECHAT_DEVTOOLS_DISABLE_GPU, "0");
assert.strictEqual(env.WECHAT_DEVTOOLS_ENABLE_GPU, "1");

console.log("WeChat basketball direct diagnostic regression passed.");
