const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const remoteAssetOutputDir =
  process.env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR ||
  path.join(root, ".generated-checks", "wechat-remote-assets", "godot-js-bridge-demo");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_APPID: process.env.WECHAT_MINIGAME_APPID || "wxddc7f3a7f1c5a60e",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL ||
    "http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo",
  WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR: remoteAssetOutputDir,
};

runNode("tests/run-godot-web-export.cjs", env);
runNode("tools/package-wechat-minigame/package-wechat-minigame.cjs", env);
runNode("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", env);
runNode("tests/validate-wechat-minigame-package.cjs", env);
assertPublishedRemoteAssetsMatchPackage();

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

function assertPublishedRemoteAssetsMatchPackage() {
  const packageManifestPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "jsbradge.package.json");
  const publishManifestPath = path.join(remoteAssetOutputDir, "jsbradge.remote-assets.json");
  const packageManifest = readJson(packageManifestPath);
  const publishManifest = readJson(publishManifestPath);
  const remoteAssets = (packageManifest.assets || []).filter(asset => asset && asset.packaging === "remote");
  if (remoteAssets.length === 0) {
    throw new Error("Basketball WeChat package must contain at least one remote Godot asset.");
  }
  if (!Array.isArray(publishManifest.assets) || publishManifest.assets.length !== remoteAssets.length) {
    throw new Error("Published remote asset manifest does not match package remote asset count.");
  }
  for (const asset of remoteAssets) {
    const published = publishManifest.assets.find(entry => entry.target === asset.target);
    if (!published) {
      throw new Error(`Missing published remote asset manifest entry: ${asset.target}`);
    }
    const outputPath = path.resolve(remoteAssetOutputDir, asset.target);
    assertInside(outputPath, remoteAssetOutputDir);
    if (!fs.existsSync(outputPath)) {
      throw new Error(`Missing published remote asset file: ${outputPath}`);
    }
    const size = fs.statSync(outputPath).size;
    const sha256 = sha256File(outputPath);
    if (Number(asset.size) !== size || Number(published.size) !== size) {
      throw new Error(`Published remote asset size mismatch: ${asset.target}`);
    }
    if (asset.sha256 !== sha256 || published.sha256 !== sha256) {
      throw new Error(`Published remote asset sha256 mismatch: ${asset.target}`);
    }
    if (asset.remoteUrl !== published.remoteUrl) {
      throw new Error(`Published remote asset URL mismatch: ${asset.target}`);
    }
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`Refusing to access path outside expected directory: ${resolvedChild}`);
  }
}
