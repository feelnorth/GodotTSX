const childProcess = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: process.env.WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT || "1",
  WECHAT_DEVTOOLS_VISUAL_MODE: "godot-direct",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
};

const result = childProcess.spawnSync(process.execPath, ["tests/run-wechat-basketball-runtime-log.cjs"], {
  cwd: root,
  env,
  encoding: "utf8",
  stdio: "inherit",
  timeout: Number(process.env.JSBRADGE_BASKETBALL_DIRECT_TIMEOUT_MS || 900000),
  windowsHide: true,
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
