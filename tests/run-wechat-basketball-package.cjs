const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");

const root = path.resolve(__dirname, "..");
const remoteAssetOutputDir =
  process.env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR ||
  "E:\\work\\hotupdate\\jsbradge\\godot-js-bridge-demo";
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

main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main() {
  assertRemoteAssetOutputDirWritable();
  runNode("tests/run-godot-web-export.cjs", env);
  runNode("tools/package-wechat-minigame/package-wechat-minigame.cjs", env);
  runNode("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", env);
  runNode("tests/validate-wechat-minigame-package.cjs", env);
  assertPublishedRemoteAssetsMatchPackage();
  await assertDownloadedRemoteAssetsMatchPackage();

  console.log("Puerts Basketball 参考微信篮球包 profile 验证通过。");
}

function runNode(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: Number(process.env.JSBRADGE_WECHAT_PACKAGE_STEP_TIMEOUT_MS || 600000),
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

function assertRemoteAssetOutputDirWritable() {
  const resolvedDir = path.resolve(remoteAssetOutputDir);
  const probePath = path.join(resolvedDir, `.jsbradge-write-probe-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.mkdirSync(resolvedDir, { recursive: true });
    fs.writeFileSync(probePath, "jsbradge-wechat-remote-asset-write-probe\n", "utf8");
    const probeContent = fs.readFileSync(probePath, "utf8");
    if (!probeContent.includes("jsbradge-wechat-remote-asset-write-probe")) {
      throw new Error("写入探针内容读回不一致");
    }
  } catch (error) {
    throw new Error(
      `微信远程资源发布目录不可写：${resolvedDir}。` +
        `请确认该目录未被权限或文件占用阻止写入，否则微信开发工具会继续加载旧 PCK。` +
        `原始错误：${error && error.message ? error.message : String(error)}`,
    );
  } finally {
    try {
      fs.rmSync(probePath, { force: true });
    } catch {
      // 探针清理失败不影响后续发布，真正的发布会继续做 hash 校验。
    }
  }
}

async function assertDownloadedRemoteAssetsMatchPackage() {
  const packageManifestPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "jsbradge.package.json");
  const packageManifest = readJson(packageManifestPath);
  const remoteAssets = (packageManifest.assets || []).filter(asset => asset && asset.packaging === "remote");
  for (const asset of remoteAssets) {
    if (!asset.remoteUrl) {
      throw new Error(`远程资源缺少 remoteUrl：${asset.target}`);
    }
    const download = await downloadAsset(asset.remoteUrl);
    if (download.statusCode !== 200) {
      throw new Error(`远程资源 HTTP 状态不正确：${asset.remoteUrl} -> ${download.statusCode}`);
    }
    const size = download.body.length;
    const sha256 = sha256Buffer(download.body);
    if (Number(asset.size) !== size) {
      throw new Error(`远程资源实际下载大小不一致：${asset.target}，manifest=${asset.size}，download=${size}`);
    }
    if (asset.sha256 !== sha256) {
      throw new Error(`远程资源实际下载 sha256 不一致：${asset.target}，manifest=${asset.sha256}，download=${sha256}`);
    }
  }
}

function downloadAsset(url) {
  const client = url.startsWith("https:") ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.get(url, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        downloadAsset(new URL(response.headers.location, url).toString()).then(resolve, reject);
        return;
      }
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () =>
        resolve({
          statusCode: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    request.setTimeout(Number(process.env.WECHAT_REMOTE_ASSET_DOWNLOAD_TIMEOUT_MS || 30000), () => {
      request.destroy(new Error(`下载远程资源超时：${url}`));
    });
    request.on("error", reject);
  });
}

function assertPublishedRemoteAssetsMatchPackage() {
  const packageManifestPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "jsbradge.package.json");
  const publishManifestPath = path.join(remoteAssetOutputDir, "jsbradge.remote-assets.json");
  const packageManifest = readJson(packageManifestPath);
  const publishManifest = readJson(publishManifestPath);
  const remoteAssets = (packageManifest.assets || []).filter(asset => asset && asset.packaging === "remote");
  if (remoteAssets.length === 0) {
    throw new Error("篮球微信包必须包含至少一个远程 Godot 资源。");
  }
  if (!Array.isArray(publishManifest.assets) || publishManifest.assets.length !== remoteAssets.length) {
    throw new Error("已发布远程资源 manifest 与包内远程资源数量不一致。");
  }
  for (const asset of remoteAssets) {
    const published = publishManifest.assets.find(entry => entry.target === asset.target);
    if (!published) {
      throw new Error(`缺少已发布远程资源 manifest 条目：${asset.target}`);
    }
    const outputPath = path.resolve(remoteAssetOutputDir, asset.target);
    assertInside(outputPath, remoteAssetOutputDir);
    if (!fs.existsSync(outputPath)) {
      throw new Error(`缺少已发布远程资源文件：${outputPath}`);
    }
    const size = fs.statSync(outputPath).size;
    const sha256 = sha256File(outputPath);
    if (Number(asset.size) !== size || Number(published.size) !== size) {
      throw new Error(`已发布远程资源大小不一致：${asset.target}`);
    }
    if (asset.sha256 !== sha256 || published.sha256 !== sha256) {
      throw new Error(`已发布远程资源 sha256 不一致：${asset.target}`);
    }
    if (asset.remoteUrl !== published.remoteUrl) {
      throw new Error(`已发布远程资源 URL 不一致：${asset.target}`);
    }
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function sha256Buffer(buffer) {
  const hash = crypto.createHash("sha256");
  hash.update(buffer);
  return hash.digest("hex");
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`拒绝访问期望目录外路径：${resolvedChild}`);
  }
}
