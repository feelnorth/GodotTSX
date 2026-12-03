const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { loadMiniGameProjectConfig } = require("../minigame-project-config/minigame-project-config.cjs");

const root = path.resolve(__dirname, "..", "..");
const publishManifestName = "jsbradge.remote-assets.json";

function main() {
  const projectConfig = loadMiniGameProjectConfig({ frameworkRoot: root, platform: "wechat" });
  const packageManifestPath = resolvePackageManifestPath(projectConfig);
  const packageManifest = readJson(packageManifestPath);
  assertPackageProjectIdentity(packageManifest, projectConfig);
  const outputDir = resolveRequiredOutputDir();
  const sourceRoot = resolveSourceRoot(projectConfig);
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
    sourceRoot: projectConfig.webBuildLabel,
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

function resolvePackageManifestPath(projectConfig, env = process.env) {
  const value = (env.WECHAT_MINIGAME_PACKAGE_MANIFEST || "").trim();
  const manifestPath = value ? path.resolve(value) : path.join(projectConfig.outputDir, "jsbradge.package.json");
  assertFile(manifestPath, `缺少微信小游戏包清单：${manifestPath}`);
  return manifestPath;
}

function resolveRequiredOutputDir(env = process.env) {
  const value = (env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "").trim();
  if (!value) {
    throw new Error("缺少必填环境变量 WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR。");
  }
  return path.resolve(value);
}

function resolveSourceRoot(projectConfig) {
  const sourceRoot = projectConfig.webBuildDir;
  assertDirectory(sourceRoot, `缺少当前项目的 Godot Web 导出目录：${sourceRoot}`);
  return sourceRoot;
}

function assertPackageProjectIdentity(packageManifest, projectConfig) {
  const project = packageManifest && packageManifest.project;
  if (!project || typeof project !== "object" || Array.isArray(project)) {
    throw new Error("微信小游戏包清单缺少 project 身份信息，拒绝发布远程资源。");
  }
  if (project.id !== projectConfig.projectId) {
    throw new Error(
      `微信小游戏包项目 ID 不匹配：清单为 ${project.id || "未提供"}，当前配置为 ${projectConfig.projectId}。拒绝发布。`,
    );
  }
  if (project.configSha256 !== projectConfig.projectConfigSha256) {
    throw new Error(
      `微信小游戏包配置 SHA-256 不匹配：清单为 ${project.configSha256 || "未提供"}，当前配置为 ${projectConfig.projectConfigSha256}。拒绝发布。`,
    );
  }
  if (project.mainScene !== projectConfig.mainScene) {
    throw new Error(
      `微信小游戏包主场景不匹配：清单为 ${project.mainScene || "未提供"}，当前配置为 ${projectConfig.mainScene}。拒绝发布。`,
    );
  }
}

function resolveRemoteAssetBaseUrl(packageManifest) {
  const remoteAssetBaseUrl = String(
    packageManifest.wechat && packageManifest.wechat.remoteAssetBaseUrl
      ? packageManifest.wechat.remoteAssetBaseUrl
      : "",
  ).replace(/\/+$/, "");
  if (!remoteAssetBaseUrl) {
    throw new Error(
      "微信小游戏包缺少远程资源基础 URL。请先设置 WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL 并重新打包。",
    );
  }
  return remoteAssetBaseUrl;
}

function resolveRemoteAssets(packageManifest) {
  const assets = Array.isArray(packageManifest.assets) ? packageManifest.assets : [];
  const remoteAssets = assets.filter(asset => asset && asset.packaging === "remote");
  if (remoteAssets.length === 0) {
    throw new Error("微信小游戏包清单中没有可发布的远程资源。");
  }
  return remoteAssets;
}

function publishRemoteAsset(asset, options) {
  const sourcePath = path.resolve(options.sourceRoot, asset.source || asset.target.replace(/^godot\//, ""));
  const targetPath = path.resolve(options.outputDir, asset.target);
  assertInside(sourcePath, options.sourceRoot);
  assertInside(targetPath, options.outputDir);
  assertFile(sourcePath, `缺少远程资源源文件：${sourcePath}`);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const sourceSize = fs.statSync(sourcePath).size;
  const sourceSha256 = sha256File(sourcePath);
  const expectedSha256 = String(asset.sha256 || "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new Error(`远程资源清单 SHA-256 无效：${asset.target}`);
  }
  if (Number(asset.size) > 0 && Number(asset.size) !== sourceSize) {
    throw new Error(`远程资源发布前大小不匹配：${asset.target}`);
  }
  if (sourceSha256 !== expectedSha256) {
    throw new Error(`远程资源发布前 SHA-256 不匹配：${asset.target}`);
  }
  if (!isPublishedAssetCurrent(targetPath, sourceSize, sourceSha256)) {
    publishFileAtomically(sourcePath, targetPath);
  }

  const size = fs.statSync(targetPath).size;
  const sha256 = sha256File(targetPath);
  const remoteUrl = asset.remoteUrl || joinRemoteUrl(options.remoteAssetBaseUrl, asset.target);
  if (Number(asset.size) > 0 && Number(asset.size) !== size) {
    throw new Error(`远程资源发布后大小不匹配：${asset.target}`);
  }
  if (sha256 !== expectedSha256) {
    throw new Error(`远程资源发布后 SHA-256 不匹配：${asset.target}`);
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
    throw new Error(message || `缺少文件：${filePath}`);
  }
}

function assertDirectory(dir, message) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(message || `缺少目录：${dir}`);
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
