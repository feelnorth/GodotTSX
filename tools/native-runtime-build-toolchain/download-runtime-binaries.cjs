#!/usr/bin/env node
"use strict";

// 从 GitHub Releases（或自定义国内镜像 / CNB Release 源）自动下载并校验 GodotTSX 预编译原生运行时二进制。
// 遵循 PuerTS / GodotJS 等带 V8 开源框架的标准做法：Git 仓库仅存放纯源码，大体积 .dll/.so/.wasm 按版本按需拉取。

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..", "..");
const DEFAULT_GITHUB_REPO = process.env.GODOTTSX_RELEASE_REPO || "feelnorth/GodotTSX";

const PLATFORM_ARCHIVES = {
  windows: "godottsx-runtime-windows-x86_64.tar.gz",
  macos: "godottsx-runtime-macos-universal.tar.gz",
  linux: "godottsx-runtime-linux-x86_64.tar.gz",
  android: "godottsx-runtime-android.tar.gz",
  web: "godottsx-runtime-web-wasm.tar.gz",
  all: "godottsx-runtime-all-platforms.tar.gz",
};

const ALL_DOWNLOADABLE_PLATFORMS = ["windows", "macos", "linux", "android", "web"];

const PLATFORM_SENTINEL_FILES = {
  windows: "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
  macos: "godot-js-bridge-demo/addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
  linux: "godot-js-bridge-demo/addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  android: "godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
  web: "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
};

const PROJECT_PLATFORM_SENTINEL_FILES = {
  windows: "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
  macos: "addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
  linux: "addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  android: "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
  web: "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
};

function resolveCacheRoot(customCacheDir = "") {
  const raw = String(customCacheDir || process.env.GODOTTSX_CACHE_DIR || "").trim();
  if (raw) {
    return path.resolve(raw);
  }
  return path.join(os.homedir(), ".godottsx", "cache");
}

function resolveVersionCacheDir(version = "latest", customCacheDir = "") {
  const safeVersion = String(version || "latest").replace(/[^a-zA-Z0-9._-]/g, "_") || "latest";
  return path.join(resolveCacheRoot(customCacheDir), safeVersion);
}

function detectHostDesktopPlatform(platform = process.platform) {
  if (platform === "darwin") return "macos";
  if (platform === "linux") return "linux";
  return "windows";
}

function parseArgs(argv, hostPlatform = process.platform) {
  const defaultDesktop = detectHostDesktopPlatform(hostPlatform);
  const options = {
    version: process.env.GODOTTSX_RELEASE_TAG || "latest",
    platforms: [defaultDesktop, "android", "web"],
    baseUrl: process.env.GODOTTSX_BINARY_MIRROR_URL || "",
    repo: DEFAULT_GITHUB_REPO,
    targetDir: repoRoot,
    cacheDir: resolveCacheRoot(),
    profile: "speed",
    force: false,
    checkOnly: false,
    json: false,
    quiet: false,
  };
  for (const arg of argv) {
    if (arg === "--force") {
      options.force = true;
    } else if (arg === "--check") {
      options.checkOnly = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--quiet") {
      options.quiet = true;
    } else if (arg.startsWith("--profile=")) {
      options.profile = arg.slice("--profile=".length).trim().toLowerCase() === "compact" ? "compact" : "speed";
    } else if (arg.startsWith("--version=")) {
      options.version = arg.slice("--version=".length).trim() || "latest";
    } else if (arg.startsWith("--platforms=")) {
      const raw = arg.slice("--platforms=".length).trim().toLowerCase();
      if (raw === "all") {
        options.platforms = [...ALL_DOWNLOADABLE_PLATFORMS];
      } else if (raw === "host") {
        options.platforms = [defaultDesktop];
      } else {
        options.platforms = raw
          .split(",")
          .map((s) => (s.trim() === "host" ? defaultDesktop : s.trim()))
          .filter(Boolean);
      }
    } else if (arg.startsWith("--base-url=")) {
      options.baseUrl = arg.slice("--base-url=".length).trim().replace(/\/+$/, "");
    } else if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
    } else if (arg.startsWith("--target-dir=")) {
      options.targetDir = path.resolve(arg.slice("--target-dir=".length).trim());
    } else if (arg.startsWith("--cache-dir=")) {
      options.cacheDir = path.resolve(arg.slice("--cache-dir=".length).trim());
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}（使用 --help 查看用法）`);
    }
  }
  options.platforms = Array.from(new Set(options.platforms));
  for (const p of options.platforms) {
    if (!PLATFORM_ARCHIVES[p] || p === "all") {
      throw new Error(`不支持的平台标识：${p}（可选：host, windows, macos, linux, android, web, all）`);
    }
  }
  return options;
}

function printUsage() {
  console.log([
    "用法: npm run download:runtime-binaries -- [选项]",
    "",
    "选项:",
    "  --version=<tag|latest>                       指定 GitHub Release 版本标签（默认 latest）",
    "  --platforms=host|windows,macos,linux,android,web|all  指定需拉取的平台（默认当前桌面系统 + android + web）",
    "  --base-url=<url>                             自定义镜像根地址（也可通过环境变量 GODOTTSX_BINARY_MIRROR_URL 指定）",
    "  --repo=<owner/repo>                          GitHub 仓库（默认 feelnorth/GodotTSX）",
    "  --target-dir=<dir>                           解压目标目录（默认框架仓库根目录，也可直接指向用户 Godot 项目目录）",
    "  --cache-dir=<dir>                            本地缓存根目录（默认 ~/.godottsx/cache）",
    "  --force                                      即使本地已存在二进制文件也强制重新下载覆盖",
    "  --check                                      仅检查本地二进制是否齐备，不发起网络下载",
    "  --json                                       输出结构化 JSON 结果",
  ].join("\n"));
}

function resolveDownloadUrl(options, filename) {
  if (options.baseUrl) {
    return `${options.baseUrl}/${filename}`;
  }
  if (options.version === "latest") {
    return `https://github.com/${options.repo}/releases/latest/download/${filename}`;
  }
  return `https://github.com/${options.repo}/releases/download/${encodeURIComponent(options.version)}/${filename}`;
}

function resolveDownloadCandidateUrls(options, filename) {
  const urls = [];
  if (options.baseUrl) {
    urls.push(`${options.baseUrl}/${filename}`);
  }
  const ghUrl =
    options.version === "latest"
      ? `https://github.com/${options.repo}/releases/latest/download/${filename}`
      : `https://github.com/${options.repo}/releases/download/${encodeURIComponent(options.version)}/${filename}`;
  if (!urls.includes(ghUrl)) {
    urls.push(ghUrl);
  }
  return urls;
}

function httpGetBuffer(url, redirectCount = 0) {
  if (redirectCount > 8) {
    return Promise.reject(new Error(`下载重定向次数过多：${url}`));
  }
  const client = url.startsWith("http://") ? http : https;
  return new Promise((resolve, reject) => {
    const req = client.get(
      url,
      { headers: { "User-Agent": "godottsx-runtime-downloader" }, timeout: 30000 },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          httpGetBuffer(nextUrl, redirectCount + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}: ${url}`));
          return;
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`请求超时：${url}`)));
    req.on("error", reject);
  });
}

function downloadToFile(url, outputPath, redirectCount = 0, logFn = (msg) => console.log(msg)) {
  if (redirectCount > 8) {
    return Promise.reject(new Error(`下载重定向次数过多：${url}`));
  }
  const client = url.startsWith("http://") ? http : https;
  return new Promise((resolve, reject) => {
    const req = client.get(
      url,
      { headers: { "User-Agent": "godottsx-runtime-downloader" }, timeout: 120000 },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadToFile(nextUrl, outputPath, redirectCount + 1, logFn).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`下载失败 HTTP ${res.statusCode}: ${url}`));
          return;
        }
        const total = Number(res.headers["content-length"] || 0);
        let downloaded = 0;
        let lastPct = -1;
        const out = fs.createWriteStream(outputPath);
        res.on("data", (chunk) => {
          downloaded += chunk.length;
          if (total > 0) {
            const pct = Math.floor((downloaded / total) * 100);
            if (pct >= lastPct + 20) {
              lastPct = pct;
              logFn(`  进度: ${pct}% (${(downloaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)`);
            }
          }
        });
        res.pipe(out);
        out.on("finish", () => out.close(() => resolve({ bytes: downloaded })));
        out.on("error", (err) => {
          fs.rmSync(outputPath, { force: true });
          reject(err);
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`下载超时：${url}`)));
    req.on("error", reject);
  });
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m) {
      map.set(m[2].trim(), m[1].toLowerCase());
    }
  }
  return map;
}

function extractTarGz(archivePath, destDir) {
  const res = childProcess.spawnSync("tar", ["-xzf", archivePath, "-C", destDir], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (res.error || res.status !== 0) {
    throw new Error(`解压 ${path.basename(archivePath)} 失败：${res.stderr || res.error?.message || "unknown"}`);
  }
}

function copyDirectoryRecursive(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(src, dst);
    } else {
      let skipCopy = false;
      if (fs.existsSync(dst)) {
        const sStat = fs.statSync(src);
        const dStat = fs.statSync(dst);
        if (sStat.size === dStat.size && Math.abs(sStat.mtimeMs - dStat.mtimeMs) < 1000) {
          skipCopy = true;
        }
      }
      if (!skipCopy) {
        fs.copyFileSync(src, dst);
      }
    }
  }
}

function isStandaloneGodotProjectTarget(targetDir) {
  return path.resolve(targetDir) !== path.resolve(repoRoot);
}

function getPlatformSentinelPath(targetDir, platform) {
  const rel = isStandaloneGodotProjectTarget(targetDir)
    ? PROJECT_PLATFORM_SENTINEL_FILES[platform]
    : PLATFORM_SENTINEL_FILES[platform];
  return path.join(targetDir, rel);
}

function extractArchiveToTarget(archivePath, targetDir) {
  if (!isStandaloneGodotProjectTarget(targetDir)) {
    extractTarGz(archivePath, targetDir);
    return;
  }
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-bin-stage-"));
  try {
    extractTarGz(archivePath, stageDir);
    const demoAddons = path.join(stageDir, "godot-js-bridge-demo", "addons", "godottsx_runtime");
    const directAddons = path.join(stageDir, "addons", "godottsx_runtime");
    if (fs.existsSync(demoAddons)) {
      copyDirectoryRecursive(demoAddons, path.join(targetDir, "addons", "godottsx_runtime"));
    } else if (fs.existsSync(directAddons)) {
      copyDirectoryRecursive(directAddons, path.join(targetDir, "addons", "godottsx_runtime"));
    }
    const demoExportTemplates = path.join(stageDir, "godot-js-bridge-demo", "export_templates");
    const directExportTemplates = path.join(stageDir, "export_templates");
    if (fs.existsSync(demoExportTemplates)) {
      copyDirectoryRecursive(demoExportTemplates, path.join(targetDir, "export_templates"));
    } else if (fs.existsSync(directExportTemplates)) {
      copyDirectoryRecursive(directExportTemplates, path.join(targetDir, "export_templates"));
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function copyFileIfDifferent(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) {
    const sStat = fs.statSync(src);
    const dStat = fs.statSync(dst);
    if (sStat.size === dStat.size && Math.abs(sStat.mtimeMs - dStat.mtimeMs) < 1000) {
      return;
    }
  }
  fs.copyFileSync(src, dst);
}

function tryInstallFromLocalRepoBinaries(targetDir, platform, bindingProfile = "speed") {
  if (!isStandaloneGodotProjectTarget(targetDir)) {
    return false;
  }
  const repoSentinel = path.join(repoRoot, PLATFORM_SENTINEL_FILES[platform]);
  if (!fs.existsSync(repoSentinel)) {
    return false;
  }
  const dstBinDir = path.join(targetDir, "addons", "godottsx_runtime", "bin", platform);
  if (platform === "windows") {
    const speedSrc = path.join(
      repoRoot,
      ".generated-checks",
      "native-runtime-speed",
      "windows",
      "release-v8-speed",
      "godottsx_runtime.dll",
    );
    const defaultSrc = path.join(
      repoRoot,
      "godot-js-bridge-demo",
      "addons",
      "godottsx_runtime",
      "bin",
      "windows",
      "release",
      "godottsx_runtime.dll",
    );
    const chosenSrc = bindingProfile === "speed" && fs.existsSync(speedSrc) ? speedSrc : defaultSrc;
    for (const sub of ["release", "debug"]) {
      const dstDll = path.join(dstBinDir, sub, "godottsx_runtime.dll");
      copyFileIfDifferent(chosenSrc, dstDll);
      if (fs.existsSync(chosenSrc + ".provenance.json")) {
        copyFileIfDifferent(chosenSrc + ".provenance.json", dstDll + ".provenance.json");
      }
    }
    return fs.existsSync(getPlatformSentinelPath(targetDir, platform));
  }
  const srcBinDir = path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", platform);
  if (fs.existsSync(srcBinDir)) {
    copyDirectoryRecursive(srcBinDir, dstBinDir);
  }
  if (platform === "web") {
    const webTpl = path.join(repoRoot, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
    if (fs.existsSync(webTpl)) {
      copyFileIfDifferent(webTpl, path.join(targetDir, "export_templates", "web_nothreads_release.zip"));
    }
  }
  return fs.existsSync(getPlatformSentinelPath(targetDir, platform));
}

function checkProjectPlatformBinaries(targetDir, platforms = ALL_DOWNLOADABLE_PLATFORMS) {
  const status = {};
  for (const p of platforms) {
    const sentinel = getPlatformSentinelPath(targetDir, p);
    status[p] = {
      installed: fs.existsSync(sentinel),
      sentinelPath: sentinel,
    };
  }
  return status;
}

async function downloadWithFallback(urls, outputPath, logFn) {
  let lastError = null;
  for (const url of urls) {
    try {
      logFn(`[godottsx] 正在下载：${url}`);
      await downloadToFile(url, outputPath, 0, logFn);
      return url;
    } catch (err) {
      lastError = err;
      logFn(`[godottsx] 源不可用（${url}）：${err.message}`);
    }
  }
  throw lastError || new Error("所有下载源均不可用");
}

async function downloadRuntimeBinaries(rawArgv = process.argv.slice(2)) {
  const options = parseArgs(rawArgv);
  const logFn = options.json || options.quiet ? () => {} : (msg) => console.log(msg);
  const warnFn = options.json || options.quiet ? () => {} : (msg) => console.warn(msg);
  const missingPlatforms = options.platforms.filter((p) => {
    const sentinel = getPlatformSentinelPath(options.targetDir, p);
    return options.force || !fs.existsSync(sentinel);
  });

  if (options.checkOnly) {
    const result = {
      ok: missingPlatforms.length === 0,
      targetDir: options.targetDir,
      cacheDir: resolveVersionCacheDir(options.version, options.cacheDir),
      missingPlatforms,
      platforms: checkProjectPlatformBinaries(options.targetDir, options.platforms),
    };
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (missingPlatforms.length === 0) {
      logFn("[godottsx] 本地原生运行时二进制齐全。");
    } else {
      logFn(`[godottsx] 缺少本地预编译二进制平台：${missingPlatforms.join(", ")}`);
    }
    return result;
  }

  if (missingPlatforms.length === 0) {
    const result = {
      ok: true,
      skipped: true,
      targetDir: options.targetDir,
      cacheDir: resolveVersionCacheDir(options.version, options.cacheDir),
      installedFromLocalRepo: [],
      installedFromCache: [],
      downloaded: [],
    };
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      logFn("[godottsx] 本地已存在所需原生运行时二进制（跳过下载；如需覆盖请传 --force）。");
    }
    return result;
  }

  const versionCacheDir = resolveVersionCacheDir(options.version, options.cacheDir);
  fs.mkdirSync(versionCacheDir, { recursive: true });

  const installedFromLocalRepo = [];
  const installedFromCache = [];
  const downloaded = [];
  const remainingToDownload = [];

  for (const platform of missingPlatforms) {
    if (!options.force && tryInstallFromLocalRepoBinaries(options.targetDir, platform, options.profile)) {
      logFn(`[godottsx] 已从本地 GodotTSX 运行时直接安装 ${platform} 二进制。`);
      installedFromLocalRepo.push(platform);
      continue;
    }
    const cachedArchive = path.join(versionCacheDir, PLATFORM_ARCHIVES[platform]);
    if (!options.force && fs.existsSync(cachedArchive)) {
      logFn(`[godottsx] 命中本机全局缓存（${cachedArchive}），正在解压安装 ${platform}...`);
      extractArchiveToTarget(cachedArchive, options.targetDir);
      installedFromCache.push(platform);
      continue;
    }
    remainingToDownload.push(platform);
  }

  if (remainingToDownload.length > 0) {
    let checksums = new Map();
    for (const sumsUrl of resolveDownloadCandidateUrls(options, "SHA256SUMS.txt")) {
      try {
        const buf = await httpGetBuffer(sumsUrl);
        checksums = parseSha256Sums(buf.toString("utf8"));
        logFn(`[godottsx] 已获取 SHA256SUMS.txt 校验清单（共 ${checksums.size} 项）。`);
        break;
      } catch (err) {
        warnFn(`[godottsx] 未获取到 SHA256SUMS.txt（${sumsUrl}）：${err.message}`);
      }
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-bin-dl-"));
    try {
      for (const platform of remainingToDownload) {
        const archiveName = PLATFORM_ARCHIVES[platform];
        const urls = resolveDownloadCandidateUrls(options, archiveName);
        const tmpArchive = path.join(tmpDir, archiveName);
        await downloadWithFallback(urls, tmpArchive, logFn);

        const expectedSha = checksums.get(archiveName);
        if (expectedSha) {
          const actualSha = sha256File(tmpArchive);
          if (actualSha !== expectedSha) {
            throw new Error(
              `${archiveName} SHA-256 校验失败！期望 ${expectedSha}，实际 ${actualSha}`,
            );
          }
          logFn(`  SHA-256 校验通过：${actualSha.slice(0, 16)}...`);
        }

        const cachedArchive = path.join(versionCacheDir, archiveName);
        fs.copyFileSync(tmpArchive, cachedArchive);
        extractArchiveToTarget(cachedArchive, options.targetDir);
        logFn(`[godottsx] 已下载、缓存并安装 ${platform} 原生运行时二进制。`);
        downloaded.push(platform);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const result = {
    ok: true,
    targetDir: options.targetDir,
    cacheDir: versionCacheDir,
    installedFromLocalRepo,
    installedFromCache,
    downloaded,
  };
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  }
  return result;
}

if (require.main === module) {
  downloadRuntimeBinaries().catch((err) => {
    console.error(`[godottsx] 原生运行时二进制下载失败：${err.message}`);
    console.error(
      "提示：若网络访问 GitHub Releases 较慢，可配置镜像源环境变量 GODOTTSX_BINARY_MIRROR_URL，或执行本地编译命令（npm run build:native-runtime-windows-release-v8）。",
    );
    process.exit(1);
  });
}

module.exports = {
  ALL_DOWNLOADABLE_PLATFORMS,
  PLATFORM_ARCHIVES,
  PLATFORM_SENTINEL_FILES,
  PROJECT_PLATFORM_SENTINEL_FILES,
  checkProjectPlatformBinaries,
  detectHostDesktopPlatform,
  downloadRuntimeBinaries,
  getPlatformSentinelPath,
  parseArgs,
  parseSha256Sums,
  resolveCacheRoot,
  resolveDownloadCandidateUrls,
  resolveDownloadUrl,
  resolveVersionCacheDir,
};
