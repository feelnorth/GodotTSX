const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks", "wechat-devtools-runtime-log.json");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: "1",
  WECHAT_DEVTOOLS_VISUAL_MODE: "godot-direct",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
};

run("tests/run-wechat-basketball-runtime-log.cjs", env);
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const renderer = report.rendererRuntimeReport || {};
assertFinal(renderer.renderStrategy === "godot-webgl-direct", "renderStrategy must be godot-webgl-direct");
assertFinal(renderer.profileName === "basketball", "profileName must be basketball");
assertFinal(renderer.godotStarted === true, "Godot must report godot-started");
assertFinal(renderer.godotRenderBlocked === false, "Godot renderer must not be blocked");
assertFinal(renderer.directVisualPresent === true, "direct Godot Basketball visual must be present");
assertFinal((report.fatalCount || 0) === 0, "fatal runtime logs must be absent");
assertFinal((report.abortRejectionCount || 0) === 0, "abort rejections must be absent");
assertFinal((report.papiBasketballSmokePassedCount || 0) > 0, "Basketball PAPI smoke must pass");

console.log("Puerts Basketball final WeChat direct-renderer acceptance passed.");

function run(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "inherit",
    timeout: Number(process.env.JSBRADGE_BASKETBALL_FINAL_TIMEOUT_MS || 900000),
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function assertFinal(condition, message) {
  if (!condition) {
    throw new Error(`Final acceptance failed: ${message}. See ${reportPath}`);
  }
}
