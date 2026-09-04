const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks", "wechat-devtools-runtime-log.json");
const renderStrategy = (process.env.WECHAT_MINIGAME_RENDER_STRATEGY || "").trim().toLowerCase();
const directRenderer = renderStrategy === "godot-webgl-direct";

const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_APPID: process.env.WECHAT_MINIGAME_APPID || "wxddc7f3a7f1c5a60e",
  WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL ||
    "http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo",
  WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR ||
    "E:\\work\\hotupdate\\jsbradge\\godot-js-bridge-demo",
  WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS: process.env.WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS || "1",
  WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS: process.env.WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS || "20000",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: process.env.WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT || "1",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS || (directRenderer ? "0" : "1"),
  WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE: process.env.WECHAT_RUNTIME_VERIFY_STANDALONE_PACKAGE || "0",
  WECHAT_DEVTOOLS_PRUNE_PROJECT_CACHE: process.env.WECHAT_DEVTOOLS_PRUNE_PROJECT_CACHE || "1",
  WECHAT_DEVTOOLS_RUNTIME_RESTARTS: process.env.WECHAT_DEVTOOLS_RUNTIME_RESTARTS || "2",
  WECHAT_DEVTOOLS_RESTART_ON_PROJECT_WINDOW_MS: process.env.WECHAT_DEVTOOLS_RESTART_ON_PROJECT_WINDOW_MS || "30000",
  WECHAT_AUTOMATOR_LAUNCH_ATTEMPTS: process.env.WECHAT_AUTOMATOR_LAUNCH_ATTEMPTS || "3",
  WECHAT_DEVTOOLS_PRE_PACKAGE_WAIT_MS: process.env.WECHAT_DEVTOOLS_PRE_PACKAGE_WAIT_MS || "5000",
  WECHAT_RUNTIME_LOG_WAIT_MS: process.env.WECHAT_RUNTIME_LOG_WAIT_MS || "240000",
};

runNode("tests/run-godot-web-export.cjs", env);
runNode("tests/run-wechat-devtools-runtime-log.cjs", env);

const report = readReport();
console.log(
  [
    "Puerts Basketball WeChat runtime gate passed:",
    `${report.received || 0} log(s)`,
    `profile=${report.packageSnapshot?.manifest?.profile?.name || "unknown"}`,
    `typedAbiSmoke=${report.typedAbiBasketballSmokePassedCount || 0}`,
    `commercialSmoke=${report.basketballCommercialSmokePassedCount || 0}`,
    `touch=${report.basketballTouchInputObservedCount || 0}`,
    `shot=${report.basketballShotStateChangedCount || 0}`,
    `visual=${report.consoleScreenshot?.report?.orangeMarkerPixels || 0}/` +
      `${report.consoleScreenshot?.report?.cyanMarkerPixels || 0}/` +
      `${report.consoleScreenshot?.report?.yellowMarkerPixels || 0}`,
  ].join(" "),
);

function runNode(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: Number(process.env.JSBRADGE_BASKETBALL_RUNTIME_STEP_TIMEOUT_MS || 600000),
    windowsHide: true,
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function readReport() {
  if (!fs.existsSync(reportPath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch {
    return {};
  }
}
