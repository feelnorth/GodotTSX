const childProcess = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL ||
    "http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo",
};

runNode("tests/run-godot-web-export.cjs", env);
runNode("tools/package-wechat-minigame/package-wechat-minigame.cjs", env);
runNode("tests/validate-wechat-minigame-package.cjs", env);

console.log("Puerts Basketball WeChat package profile validation passed.");

function runNode(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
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
