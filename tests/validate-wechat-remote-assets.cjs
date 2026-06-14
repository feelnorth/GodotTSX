const assert = require("assert");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks");
const resultOutputPath = path.join(outputDir, "wechat-remote-assets.json");
const publishManifestName = "jsbradge.remote-assets.json";

async function main() {
  const remoteAssetBaseUrl = resolveRemoteAssetBaseUrl();
  const remoteAssetOutputDir = resolveRemoteAssetOutputDir();
  const env = {
    ...process.env,
    WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL: remoteAssetBaseUrl,
    WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR: remoteAssetOutputDir,
  };

  runNodeScript("tools/package-wechat-minigame/package-wechat-minigame.cjs", env);
  runNodeScript("tests/validate-wechat-minigame-package.cjs", env);
  runNodeScript("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", env);

  const publishManifestPath = path.join(remoteAssetOutputDir, publishManifestName);
  const publishManifest = readJson(publishManifestPath);
  assert.strictEqual(publishManifest.remoteAssetBaseUrl, remoteAssetBaseUrl);
  assert.strictEqual(publishManifest.releaseProfile, env.WECHAT_MINIGAME_RELEASE_PROFILE || "development");
  assert.ok(Array.isArray(publishManifest.assets) && publishManifest.assets.length > 0);

  const verifiedAssets = [];
  for (const asset of publishManifest.assets) {
    assertPublishedFile(asset, remoteAssetOutputDir);
    assert.ok(asset.contentType, `缺少 contentType：${asset.target}`);
    assert.ok(asset.cacheKey, `缺少 cacheKey：${asset.target}`);
    const download = await downloadAsset(asset.remoteUrl);
    assert.strictEqual(download.statusCode, 200, `HTTP 状态不符合预期：${asset.remoteUrl}`);
    assert.strictEqual(download.body.length, asset.size, `下载大小不一致：${asset.target}`);
    assert.strictEqual(sha256Buffer(download.body), asset.sha256, `下载 sha256 不一致：${asset.target}`);
    verifiedAssets.push({
      target: asset.target,
      remoteUrl: asset.remoteUrl,
      size: asset.size,
      sha256: asset.sha256,
      contentType: download.headers["content-type"] || "",
      cors: download.headers["access-control-allow-origin"] || "",
    });
  }

  const result = {
    status: "passed",
    remoteAssetBaseUrl,
    remoteAssetOutputDir,
    publishManifestPath,
    assets: verifiedAssets,
    boundary:
      "本地 nginx 下载验证用于生成的远程 Godot 资源。该结果只证明当前机器可访问 URL、大小和哈希一致；不证明 HTTPS 域名白名单、上传审核、真机运行或生产 CDN 行为。",
  };
  fs.mkdirSync(outputDir, { recursive: true });
  writeJson(resultOutputPath, result);
  console.log(`微信远程资源下载验证通过：${verifiedAssets.length} 个资源。`);
}

function resolveRemoteAssetBaseUrl(env = process.env) {
  const value = (env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || "").trim();
  if (value) {
    return value.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo";
}

function resolveRemoteAssetOutputDir(env = process.env) {
  const value = (env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "").trim();
  if (value) {
    return path.resolve(value);
  }
  return path.resolve("E:\\work\\hotupdate\\jsbradge\\godot-js-bridge-demo");
}

function assertPublishedFile(asset, remoteAssetOutputDir) {
  const filePath = path.resolve(remoteAssetOutputDir, asset.target);
  assertInside(filePath, remoteAssetOutputDir);
  assert.ok(fs.existsSync(filePath), `缺少已发布远程资源：${filePath}`);
  assert.strictEqual(fs.statSync(filePath).size, asset.size, `已发布资源大小不一致：${asset.target}`);
  assert.strictEqual(sha256File(filePath), asset.sha256, `已发布资源 sha256 不一致：${asset.target}`);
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

function runNodeScript(relativePath, env) {
  const result = childProcess.spawnSync(process.execPath, [path.join(root, relativePath)], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 300000,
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
    throw new Error(`Node 脚本执行失败（${result.status}）：${relativePath}`);
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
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

main().catch(error => {
  const result = {
    status: "failed",
    error: {
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : "",
    },
  };
  fs.mkdirSync(outputDir, { recursive: true });
  writeJson(resultOutputPath, result);
  console.error(error);
  process.exit(1);
});
