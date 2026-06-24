const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const defaultPackageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const defaultManifestPath = path.join(defaultPackageDir, "jsbradge.package.json");
const publishManifestName = "jsbradge.remote-assets.json";

function main() {
  const packageManifestPath = resolvePackageManifestPath();
  const packageManifest = readJson(packageManifestPath);
  const outputDir = resolveRequiredOutputDir();
  const sourceRoot = resolveSourceRoot(packageManifest);
  const remoteAssetBaseUrl = resolveRemoteAssetBaseUrl(packageManifest);
  const remoteAssets = resolveRemoteAssets(packageManifest);

  fs.mkdirSync(outputDir, { recursive: true });
  const publishedAssets = remoteAssets.map(asset =>
    publishRemoteAsset(asset, {
      outputDir,
      sourceRoot,
      remoteAssetBaseUrl,
    }),
  );

  const publishManifest = {
    generatedBy: "JsBradge publish-wechat-remote-assets",
    generatedAt: new Date().toISOString(),
    releaseProfile: packageManifest.releaseProfile || process.env.WECHAT_MINIGAME_RELEASE_PROFILE || "development",
    renderStrategy: packageManifest.renderStrategy || null,
    godot: packageManifest.godot
      ? {
          renderStrategy: packageManifest.godot.renderStrategy || null,
        }
      : null,
    sourcePackageManifest: path.relative(root, packageManifestPath).replace(/\\/g, "/"),
    sourceRoot: path.relative(root, sourceRoot).replace(/\\/g, "/"),
    outputDir,
    remoteAssetBaseUrl,
    assets: publishedAssets,
  };
  const publishManifestPath = path.join(outputDir, publishManifestName);
  writeJson(publishManifestPath, publishManifest);

  console.log(
    `微信远程资源已发布：${publishedAssets.length} 个文件 -> ${outputDir}`,
  );
  console.log(`远程资源 manifest：${publishManifestPath}`);
}

function resolvePackageManifestPath(env = process.env) {
  const value = (env.WECHAT_MINIGAME_PACKAGE_MANIFEST || "").trim();
  const manifestPath = value ? path.resolve(value) : defaultManifestPath;
  assertFile(manifestPath, `Missing WeChat mini-game package manifest: ${manifestPath}`);
  return manifestPath;
}

function resolveRequiredOutputDir(env = process.env) {
  const value = (env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "").trim();
  if (!value) {
    throw new Error("WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR is required.");
  }
  return path.resolve(value);
}

function resolveSourceRoot(packageManifest) {
  const source = String(packageManifest.source || "godot-js-bridge-demo/build/web");
  const sourceRoot = path.resolve(root, source);
  assertDirectory(sourceRoot, `Missing Godot Web export source directory: ${sourceRoot}`);
  return sourceRoot;
}

function resolveRemoteAssetBaseUrl(packageManifest) {
  const remoteAssetBaseUrl = String(
    packageManifest.wechat && packageManifest.wechat.remoteAssetBaseUrl
      ? packageManifest.wechat.remoteAssetBaseUrl
      : "",
  ).replace(/\/+$/, "");
  if (!remoteAssetBaseUrl) {
    throw new Error(
      "The WeChat mini-game package has no remote asset base URL. Run package:wechat-minigame with WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL first.",
    );
  }
  return remoteAssetBaseUrl;
}

function resolveRemoteAssets(packageManifest) {
  const assets = Array.isArray(packageManifest.assets) ? packageManifest.assets : [];
  const remoteAssets = assets.filter(asset => asset && asset.packaging === "remote");
  if (remoteAssets.length === 0) {
    throw new Error("The WeChat mini-game package manifest does not contain remote assets.");
  }
  return remoteAssets;
}

function publishRemoteAsset(asset, options) {
  const sourcePath = path.resolve(options.sourceRoot, asset.source || asset.target.replace(/^godot\//, ""));
  const targetPath = path.resolve(options.outputDir, asset.target);
  assertInside(sourcePath, options.sourceRoot);
  assertInside(targetPath, options.outputDir);
  assertFile(sourcePath, `Missing remote asset source file: ${sourcePath}`);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const sourceSize = fs.statSync(sourcePath).size;
  const sourceSha256 = sha256File(sourcePath);
  if (Number(asset.size) > 0 && Number(asset.size) !== sourceSize) {
    throw new Error(`Remote asset source size mismatch before publish: ${asset.target}`);
  }
  if (!isPublishedAssetCurrent(targetPath, sourceSize, sourceSha256)) {
    publishFileAtomically(sourcePath, targetPath);
  }

  const size = fs.statSync(targetPath).size;
  const sha256 = sha256File(targetPath);
  const remoteUrl = asset.remoteUrl || joinRemoteUrl(options.remoteAssetBaseUrl, asset.target);
  if (Number(asset.size) > 0 && Number(asset.size) !== size) {
    throw new Error(`Remote asset size mismatch after publish: ${asset.target}`);
  }

  return {
    source: asset.source,
    target: asset.target,
    outputPath: targetPath,
    remoteUrl,
    size,
    sha256,
    contentType: asset.contentType || contentTypeForPath(asset.target),
    cacheKey: asset.cacheKey || `${path.basename(asset.target)}:${sha256.slice(0, 16)}`,
  };
}

function isPublishedAssetCurrent(targetPath, expectedSize, expectedSha256) {
  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    return false;
  }
  return fs.statSync(targetPath).size === expectedSize && sha256File(targetPath) === expectedSha256;
}

function publishFileAtomically(sourcePath, targetPath) {
  const tempPath = createAtomicTempPath(targetPath);
  try {
    fs.copyFileSync(sourcePath, tempPath);
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // 清理失败不覆盖真实发布错误。
    }
    throw new Error(
      `微信远程资源原子发布失败：${sourcePath} -> ${targetPath}。` +
        `请确认静态服务器或开发工具没有以独占方式占用目标文件。原始错误：${error && error.message ? error.message : String(error)}`,
    );
  }
}

function createAtomicTempPath(targetPath) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const nonce = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  return path.join(dir, `.${base}.${nonce}.tmp`);
}

function joinRemoteUrl(baseUrl, assetTarget) {
  return `${baseUrl.replace(/\/+$/, "")}/${String(assetTarget).replace(/\\/g, "/").replace(/^\/+/, "")}`;
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function contentTypeForPath(filePath) {
  const normalized = String(filePath || "").toLowerCase();
  if (normalized.endsWith(".wasm") || normalized.endsWith(".wasm.br")) return "application/wasm";
  if (normalized.endsWith(".pck")) return "application/octet-stream";
  if (normalized.endsWith(".js")) return "application/javascript";
  if (normalized.endsWith(".json")) return "application/json";
  return "application/octet-stream";
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function assertFile(filePath, message) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(message || `Missing file: ${filePath}`);
  }
}

function assertDirectory(dir, message) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(message || `Missing directory: ${dir}`);
  }
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + path.sep)) {
    throw new Error(`拒绝访问期望目录外路径：${resolvedChild}`);
  }
}

main();
