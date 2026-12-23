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
const {
  STATIC_WEB_TEMPLATE_REL_PATH,
  checkTargetWebTemplateWriteSafety,
  inspectProjectWebStaticTemplate,
  inspectWebTemplateOwnership,
  validateProjectWebStaticTemplateZip,
  writeManagedWebTemplateRecord,
} = require("../godottsx-cli/web-export-preset.cjs");

const repoRoot = path.resolve(__dirname, "..", "..");
const DEFAULT_GITHUB_REPO = process.env.GODOTTSX_RELEASE_REPO || "feelnorth/GodotTSX";

const PLATFORM_ARCHIVES = {
  windows: "godottsx-runtime-windows-x86_64.tar.gz",
  macos: "godottsx-runtime-macos-universal.tar.gz",
  linux: "godottsx-runtime-linux-x86_64.tar.gz",
  android: "godottsx-runtime-android.tar.gz",
  ios: "godottsx-runtime-ios.tar.gz",
  web: "godottsx-runtime-web-wasm.tar.gz",
  all: "godottsx-runtime-all-platforms.tar.gz",
};

const ALL_DOWNLOADABLE_PLATFORMS = ["windows", "macos", "linux", "android", "ios", "web"];

const PLATFORM_SENTINEL_FILES = {
  windows: "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
  macos: "godot-js-bridge-demo/addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
  linux: "godot-js-bridge-demo/addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  android: "godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
  ios: "godot-js-bridge-demo/addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist",
  web: "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
};

const PROJECT_PLATFORM_SENTINEL_FILES = {
  windows: "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
  macos: "addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
  linux: "addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  android: "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
  ios: "addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist",
  web: "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
};

const PROJECT_PLATFORM_REQUIRED_FILES = {
  windows: [
    "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll",
  ],
  macos: [
    "addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
    "addons/godottsx_runtime/bin/macos/debug/libgodottsx_runtime.dylib",
  ],
  linux: [
    "addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
    "addons/godottsx_runtime/bin/linux/debug/libgodottsx_runtime.so",
  ],
  android: [
    "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
  ],
  ios: [
    "addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist",
    "addons/godottsx_runtime/bin/ios/release/libgodot-cpp.ios.template_release.xcframework/Info.plist",
    "addons/godottsx_runtime/bin/ios/debug/libgodottsx_runtime.ios.template_debug.xcframework/Info.plist",
    "addons/godottsx_runtime/bin/ios/debug/libgodot-cpp.ios.template_debug.xcframework/Info.plist",
  ],
  web: [
    "addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
  ],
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
      throw new Error(`不支持的平台标识：${p}（可选：host, windows, macos, linux, android, ios, web, all）`);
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
    "  --platforms=host|windows,macos,linux,android,ios,web|all  指定需拉取的平台（默认当前桌面系统 + android + web）",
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

function isLoopbackBaseUrl(urlText) {
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(urlText || "").trim());
}

function resolveDownloadCandidateUrls(options, filename) {
  const urls = [];
  if (options.baseUrl) {
    urls.push(`${options.baseUrl}/${filename}`);
    if (isLoopbackBaseUrl(options.baseUrl)) {
      return urls;
    }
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
    cwd: destDir,
    encoding: "utf8",
  });
  if (res.error || res.status !== 0) {
    throw new Error(`解压 ${path.basename(archivePath)} 失败：${res.stderr || res.error?.message || "unknown"}`);
  }
}

function isNonEmptyFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

function filesByteIdentical(src, dst) {
  if (!fs.existsSync(src) || !fs.existsSync(dst)) return false;
  try {
    const sStat = fs.statSync(src);
    const dStat = fs.statSync(dst);
    if (!sStat.isFile() || !dStat.isFile() || sStat.size !== dStat.size) return false;
    return sha256File(src) === sha256File(dst);
  } catch {
    return false;
  }
}

function copyFileSafeOnWindows(src, dst) {
  if (path.resolve(src) === path.resolve(dst)) return false;
  if (filesByteIdentical(src, dst)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.copyFileSync(src, dst);
    return true;
  } catch (err) {
    if (process.platform === "win32" && fs.existsSync(dst) && (err.code === "EBUSY" || err.code === "EPERM")) {
      const dir = path.dirname(dst);
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(".jsb-locked-")) {
          try { fs.unlinkSync(path.join(dir, f)); } catch {}
        }
      }
      const parked = path.join(dir, `.jsb-locked-${process.pid}-${Date.now()}-${path.basename(dst)}`);
      fs.renameSync(dst, parked);
      fs.copyFileSync(src, dst);
      return true;
    }
    throw err;
  }
}

function copyDirectoryRecursive(srcDir, dstDir, options = {}) {
  if (!fs.existsSync(srcDir)) return;
  const skipRelSet = options.skipRelSet || null;
  const relPrefix = options.relPrefix || "";
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (skipRelSet && skipRelSet.has(rel)) {
      continue;
    }
    if (entry.isDirectory()) {
      copyDirectoryRecursive(src, dst, { skipRelSet, relPrefix: rel });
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
        copyFileSafeOnWindows(src, dst);
      }
    }
  }
}

function isSourceRepoRoot() {
  return (
    fs.existsSync(path.join(repoRoot, "js-core", "index.ts")) &&
    fs.existsSync(path.join(repoRoot, "godot-js-bridge-demo", "project.godot"))
  );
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

function getPlatformRequiredFiles(targetDir, platform) {
  if (!isStandaloneGodotProjectTarget(targetDir)) {
    return [path.join(targetDir, PLATFORM_SENTINEL_FILES[platform])];
  }
  const relList = PROJECT_PLATFORM_REQUIRED_FILES[platform] || [PROJECT_PLATFORM_SENTINEL_FILES[platform]];
  return relList.map((rel) => path.join(targetDir, rel));
}

function isPlatformRuntimeInstalled(targetDir, platform) {
  const reqFiles = getPlatformRequiredFiles(targetDir, platform);
  return reqFiles.length > 0 && reqFiles.every((f) => isNonEmptyFile(f));
}

function readProvenanceBindingProfile(binaryPath) {
  const provPath = binaryPath + ".provenance.json";
  if (!isNonEmptyFile(provPath)) return "";
  try {
    const parsed = JSON.parse(fs.readFileSync(provPath, "utf8"));
    const profile = parsed && parsed.build && parsed.build.bindingProfile;
    return profile === "speed" || profile === "compact" ? profile : "";
  } catch {
    return "";
  }
}

function detectInstalledHostBindingProfile(targetDir, hostPlatform = detectHostDesktopPlatform(process.platform)) {
  if (!targetDir || !hostPlatform) return "";
  const binBase = isStandaloneGodotProjectTarget(targetDir)
    ? path.join(targetDir, "addons", "godottsx_runtime", "bin")
    : path.join(targetDir, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin");

  if (hostPlatform === "windows") {
    const winRoot = path.join(binBase, "windows");
    const speedSrc = path.join(winRoot, "release-v8-speed", "godottsx_runtime.dll");
    const compactSrc = path.join(winRoot, "release-v8", "godottsx_runtime.dll");
    const releaseActive = path.join(winRoot, "release", "godottsx_runtime.dll");
    const debugActive = path.join(winRoot, "debug", "godottsx_runtime.dll");

    const hasSpeedVariant = isNonEmptyFile(speedSrc);
    const hasCompactVariant = isNonEmptyFile(compactSrc);
    const hasReleaseActive = isNonEmptyFile(releaseActive);
    const hasDebugActive = isNonEmptyFile(debugActive);
    if (!hasReleaseActive && !hasDebugActive) return "";

    // 优先比对活动 release/debug DLL 与已知双档变体的字节一致性（最可靠真值）
    if (hasSpeedVariant && hasCompactVariant && !filesByteIdentical(speedSrc, compactSrc)) {
      const relCompact = hasReleaseActive && filesByteIdentical(releaseActive, compactSrc);
      const dbgCompact = hasDebugActive && filesByteIdentical(debugActive, compactSrc);
      const relSpeed = hasReleaseActive && filesByteIdentical(releaseActive, speedSrc);
      const dbgSpeed = hasDebugActive && filesByteIdentical(debugActive, speedSrc);
      if (relCompact && dbgCompact) return "compact";
      if (relSpeed && dbgSpeed) return "speed";
      if (hasReleaseActive && !hasDebugActive) {
        if (relCompact) return "compact";
        if (relSpeed) return "speed";
      }
      if (hasDebugActive && !hasReleaseActive) {
        if (dbgCompact) return "compact";
        if (dbgSpeed) return "speed";
      }
    } else if (hasCompactVariant && !hasSpeedVariant) {
      const relOk = !hasReleaseActive || filesByteIdentical(releaseActive, compactSrc);
      const dbgOk = !hasDebugActive || filesByteIdentical(debugActive, compactSrc);
      if (relOk && dbgOk) return "compact";
    } else if (hasSpeedVariant && !hasCompactVariant) {
      const relOk = !hasReleaseActive || filesByteIdentical(releaseActive, speedSrc);
      const dbgOk = !hasDebugActive || filesByteIdentical(debugActive, speedSrc);
      if (relOk && dbgOk) return "speed";
    }

    // 其次回退至活动 DLL 对应的 .provenance.json
    const relProv = hasReleaseActive ? readProvenanceBindingProfile(releaseActive) : "";
    const dbgProv = hasDebugActive ? readProvenanceBindingProfile(debugActive) : "";
    if (relProv && dbgProv) {
      return relProv === dbgProv ? relProv : "";
    }
    if (relProv && (!hasDebugActive || filesByteIdentical(releaseActive, debugActive))) {
      return relProv;
    }
    if (dbgProv && (!hasReleaseActive || filesByteIdentical(releaseActive, debugActive))) {
      return dbgProv;
    }
    return "";
  }

  if (hostPlatform === "macos" || hostPlatform === "linux") {
    const libName = hostPlatform === "macos" ? "libgodottsx_runtime.dylib" : "libgodottsx_runtime.so";
    const releaseActive = path.join(binBase, hostPlatform, "release", libName);
    const debugActive = path.join(binBase, hostPlatform, "debug", libName);
    const hasReleaseActive = isNonEmptyFile(releaseActive);
    const hasDebugActive = isNonEmptyFile(debugActive);
    if (!hasReleaseActive && !hasDebugActive) return "";
    const relProv = hasReleaseActive ? readProvenanceBindingProfile(releaseActive) : "";
    const dbgProv = hasDebugActive ? readProvenanceBindingProfile(debugActive) : "";
    if (relProv && dbgProv) {
      return relProv === dbgProv ? relProv : "";
    }
    return relProv || dbgProv || "";
  }

  return "";
}

function inspectStandaloneWindowsProfileState(targetDir, bindingProfile = "speed") {
  const winRoot = path.join(targetDir, "addons", "godottsx_runtime", "bin", "windows");
  const speedSrc = path.join(winRoot, "release-v8-speed", "godottsx_runtime.dll");
  const compactSrc = path.join(winRoot, "release-v8", "godottsx_runtime.dll");
  const releaseActive = path.join(winRoot, "release", "godottsx_runtime.dll");
  const debugActive = path.join(winRoot, "debug", "godottsx_runtime.dll");

  const hasSpeedVariant = isNonEmptyFile(speedSrc);
  const hasCompactVariant = isNonEmptyFile(compactSrc);
  const hasReleaseActive = isNonEmptyFile(releaseActive);
  const hasDebugActive = isNonEmptyFile(debugActive);
  const releaseProfile = hasReleaseActive ? readProvenanceBindingProfile(releaseActive) : "";
  const debugProfile = hasDebugActive ? readProvenanceBindingProfile(debugActive) : "";

  const isDualProfileLayout =
    hasSpeedVariant ||
    hasCompactVariant ||
    releaseProfile === "speed" ||
    releaseProfile === "compact" ||
    debugProfile === "speed" ||
    debugProfile === "compact";

  const requestedVariantSrc = bindingProfile === "speed" ? speedSrc : compactSrc;
  const hasRequestedVariant = bindingProfile === "speed" ? hasSpeedVariant : hasCompactVariant;
  const oppositeProfile = bindingProfile === "speed" ? "compact" : "speed";

  let status = "missing";
  let sourcePath = "";
  if (hasRequestedVariant) {
    sourcePath = requestedVariantSrc;
    const releaseMatches = hasReleaseActive && filesByteIdentical(requestedVariantSrc, releaseActive);
    const debugMatches = hasDebugActive && filesByteIdentical(requestedVariantSrc, debugActive);
    const provSrc = requestedVariantSrc + ".provenance.json";
    const provOk = !isNonEmptyFile(provSrc) || (
      filesByteIdentical(provSrc, releaseActive + ".provenance.json") &&
      filesByteIdentical(provSrc, debugActive + ".provenance.json")
    );
    status = releaseMatches && debugMatches && provOk ? "active" : "can-activate";
  } else if (isDualProfileLayout) {
    // 已知双档布局中目标变体缺失：只有当前活动库明确带有相符 provenance 且 release/debug 均有效时才视作已就绪，否则绝不把另一档 DLL 当目标档位
    if (
      hasReleaseActive &&
      hasDebugActive &&
      releaseProfile === bindingProfile &&
      debugProfile === bindingProfile &&
      filesByteIdentical(releaseActive, debugActive)
    ) {
      status = "active";
      sourcePath = releaseActive;
    } else if (hasReleaseActive && releaseProfile === bindingProfile && !hasDebugActive) {
      status = "can-activate";
      sourcePath = releaseActive;
    } else if (hasDebugActive && debugProfile === bindingProfile && !hasReleaseActive) {
      status = "can-activate";
      sourcePath = debugActive;
    } else {
      status = "missing-variant";
    }
  } else if (hasReleaseActive && hasDebugActive) {
    status = "active";
    sourcePath = releaseActive;
  } else if (hasReleaseActive) {
    status = "can-activate";
    sourcePath = releaseActive;
  } else if (hasDebugActive) {
    status = "can-activate";
    sourcePath = debugActive;
  } else {
    status = "missing";
  }

  return {
    status,
    sourcePath,
    isDualProfileLayout,
    hasRequestedVariant,
    oppositeProfile,
    hasAnyBinary: hasSpeedVariant || hasCompactVariant || hasReleaseActive || hasDebugActive,
    releaseActive,
    debugActive,
  };
}

function inspectStandaloneAndroidProfileState(targetDir, bindingProfile = "speed") {
  const androidRoot = path.join(targetDir, "addons", "godottsx_runtime", "bin", "android");
  const archs = ["arm64", "x86_64"];
  let anyDual = false;
  let allActive = true;
  let canActivateAll = true;
  const perArch = [];

  for (const arch of archs) {
    const speedSrc = path.join(androidRoot, "release-v8-speed", arch, "libgodottsx_runtime.so");
    const compactSrc = path.join(androidRoot, "release-v8", arch, "libgodottsx_runtime.so");
    const active = path.join(androidRoot, "release", arch, "libgodottsx_runtime.so");
    const hasSpeed = isNonEmptyFile(speedSrc);
    const hasCompact = isNonEmptyFile(compactSrc);
    const hasActive = isNonEmptyFile(active);
    const activeProf = hasActive ? readProvenanceBindingProfile(active) : "";
    const dual = hasSpeed || hasCompact || activeProf === "speed" || activeProf === "compact";
    if (dual) anyDual = true;
    const reqSrc = bindingProfile === "speed" ? speedSrc : compactSrc;
    const hasReq = bindingProfile === "speed" ? hasSpeed : hasCompact;
    perArch.push({ arch, reqSrc, hasReq, active, hasActive, activeProf, dual });
  }

  // arm64 为哨兵必需，x86_64 若存在变体则一并同步
  const arm64 = perArch[0];
  if (!arm64.hasReq) {
    if (anyDual) {
      if (arm64.hasActive && arm64.activeProf === bindingProfile) {
        return { status: "active", isDualProfileLayout: true, perArch };
      }
      return { status: "missing-variant", isDualProfileLayout: true, perArch };
    }
    return { status: arm64.hasActive ? "active" : "missing", isDualProfileLayout: false, perArch };
  }

  for (const entry of perArch) {
    if (!entry.hasReq) continue;
    const provSrc = entry.reqSrc + ".provenance.json";
    const provOk = !isNonEmptyFile(provSrc) || filesByteIdentical(provSrc, entry.active + ".provenance.json");
    if (!entry.hasActive || !filesByteIdentical(entry.reqSrc, entry.active) || !provOk) {
      allActive = false;
    }
  }
  return {
    status: allActive ? "active" : (canActivateAll ? "can-activate" : "missing-variant"),
    isDualProfileLayout: anyDual,
    perArch,
  };
}

function activateStandaloneRuntimeProfile(targetDir, platform, bindingProfile = "speed", options = {}) {
  const strictDualProfile = Boolean(options.strictDualProfile);
  const binRoot = path.join(targetDir, "addons", "godottsx_runtime", "bin");
  const updatedFiles = [];
  let binaryChanged = false;

  if (platform === "windows") {
    const state = inspectStandaloneWindowsProfileState(targetDir, bindingProfile);
    if (state.status === "missing-variant") {
      if (strictDualProfile) {
        throw new Error(
          `项目当前仅包含非 ${bindingProfile} 档位 Windows 运行库，缺少可激活的 ${bindingProfile} 变体（未修改现有运行库或配置）。`,
        );
      }
      return { activated: false, binaryChanged: false, missingVariant: true, updatedFiles };
    }
    if (state.status === "missing") {
      return { activated: false, binaryChanged: false, missingVariant: false, updatedFiles };
    }
    if (state.status === "active") {
      return { activated: true, binaryChanged: false, missingVariant: false, updatedFiles };
    }
    const chosen = state.sourcePath;
    for (const dst of [state.releaseActive, state.debugActive]) {
      if (copyFileSafeOnWindows(chosen, dst)) {
        binaryChanged = true;
        updatedFiles.push(path.relative(targetDir, dst).replace(/\\/g, "/"));
      }
      const provSrc = chosen + ".provenance.json";
      if (isNonEmptyFile(provSrc)) {
        const dstProv = dst + ".provenance.json";
        if (copyFileSafeOnWindows(provSrc, dstProv)) {
          updatedFiles.push(path.relative(targetDir, dstProv).replace(/\\/g, "/"));
        }
      }
    }
    return {
      activated: isPlatformRuntimeInstalled(targetDir, "windows"),
      binaryChanged,
      missingVariant: false,
      updatedFiles,
    };
  }

  if (platform === "android") {
    const state = inspectStandaloneAndroidProfileState(targetDir, bindingProfile);
    if (state.status === "missing-variant") {
      if (strictDualProfile) {
        throw new Error(`项目缺少可激活的 ${bindingProfile} 档位 Android 运行库变体。`);
      }
      return { activated: false, binaryChanged: false, missingVariant: true, updatedFiles };
    }
    if (state.status === "missing") {
      return { activated: false, binaryChanged: false, missingVariant: false, updatedFiles };
    }
    if (state.status === "active") {
      return { activated: true, binaryChanged: false, missingVariant: false, updatedFiles };
    }
    for (const entry of state.perArch) {
      if (!entry.hasReq) continue;
      if (copyFileSafeOnWindows(entry.reqSrc, entry.active)) {
        binaryChanged = true;
        updatedFiles.push(path.relative(targetDir, entry.active).replace(/\\/g, "/"));
      }
      const provSrc = entry.reqSrc + ".provenance.json";
      if (isNonEmptyFile(provSrc)) {
        const dstProv = entry.active + ".provenance.json";
        if (copyFileSafeOnWindows(provSrc, dstProv)) {
          updatedFiles.push(path.relative(targetDir, dstProv).replace(/\\/g, "/"));
        }
      }
    }
    return {
      activated: isPlatformRuntimeInstalled(targetDir, "android"),
      binaryChanged,
      missingVariant: false,
      updatedFiles,
    };
  }

  if (platform === "macos" || platform === "linux") {
    const libName = platform === "macos" ? "libgodottsx_runtime.dylib" : "libgodottsx_runtime.so";
    const relSrc = path.join(binRoot, platform, "release", libName);
    const dbgDst = path.join(binRoot, platform, "debug", libName);
    if (isNonEmptyFile(relSrc) && !isNonEmptyFile(dbgDst)) {
      if (copyFileSafeOnWindows(relSrc, dbgDst)) {
        binaryChanged = true;
        updatedFiles.push(path.relative(targetDir, dbgDst).replace(/\\/g, "/"));
      }
      if (isNonEmptyFile(relSrc + ".provenance.json")) {
        if (copyFileSafeOnWindows(relSrc + ".provenance.json", dbgDst + ".provenance.json")) {
          updatedFiles.push(path.relative(targetDir, dbgDst + ".provenance.json").replace(/\\/g, "/"));
        }
      }
    } else if (isNonEmptyFile(dbgDst) && !isNonEmptyFile(relSrc)) {
      if (copyFileSafeOnWindows(dbgDst, relSrc)) {
        binaryChanged = true;
        updatedFiles.push(path.relative(targetDir, relSrc).replace(/\\/g, "/"));
      }
      if (isNonEmptyFile(dbgDst + ".provenance.json")) {
        if (copyFileSafeOnWindows(dbgDst + ".provenance.json", relSrc + ".provenance.json")) {
          updatedFiles.push(path.relative(targetDir, relSrc + ".provenance.json").replace(/\\/g, "/"));
        }
      }
    }
    return {
      activated: isPlatformRuntimeInstalled(targetDir, platform),
      binaryChanged,
      missingVariant: false,
      updatedFiles,
    };
  }

  return {
    activated: isPlatformRuntimeInstalled(targetDir, platform),
    binaryChanged: false,
    missingVariant: false,
    updatedFiles,
  };
}

function getWebStaticTemplateTargetPath(targetDir) {
  return isStandaloneGodotProjectTarget(targetDir)
    ? path.join(targetDir, STATIC_WEB_TEMPLATE_REL_PATH)
    : path.join(targetDir, "godot-js-bridge-demo", STATIC_WEB_TEMPLATE_REL_PATH);
}

function findStagedWebTemplatePaths(stageDir) {
  const candidates = [
    path.join(stageDir, "godot-js-bridge-demo", STATIC_WEB_TEMPLATE_REL_PATH),
    path.join(stageDir, STATIC_WEB_TEMPLATE_REL_PATH),
  ];
  const found = [];
  const seen = new Set();
  const addIfExists = (p) => {
    const resolved = path.resolve(p);
    if (!seen.has(resolved) && fs.existsSync(resolved)) {
      seen.add(resolved);
      found.push(resolved);
    }
  };
  for (const p of candidates) {
    addIfExists(p);
  }
  // 额外扫描解包树内其他 export_templates/**/web_nothreads_release.zip 防止重复同名候选绕过
  const scanDir = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDir(full);
      } else if (entry.name.toLowerCase() === "web_nothreads_release.zip") {
        addIfExists(full);
      }
    }
  };
  scanDir(path.join(stageDir, "godot-js-bridge-demo", "export_templates"));
  scanDir(path.join(stageDir, "export_templates"));
  return found;
}

function hasValidWasmMagic(filePath) {
  if (!isNonEmptyFile(filePath)) return false;
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const header = Buffer.alloc(4);
      const bytesRead = fs.readSync(fd, header, 0, 4, 0);
      return bytesRead === 4 && header[0] === 0x00 && header[1] === 0x61 && header[2] === 0x73 && header[3] === 0x6d;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function validateStagedArchivePayload(stageDir, archivePath, platform, bindingProfile = "speed") {
  const demoAddons = path.join(stageDir, "godot-js-bridge-demo", "addons", "godottsx_runtime");
  const directAddons = path.join(stageDir, "addons", "godottsx_runtime");
  const rtStageRoot = fs.existsSync(demoAddons) ? demoAddons : (fs.existsSync(directAddons) ? directAddons : "");
  const stageSpeedRoot = path.join(stageDir, ".generated-checks", "native-runtime-speed");
  const stagedWebTemplates = findStagedWebTemplatePaths(stageDir);
  const archiveName = path.basename(archivePath);

  const validateOptionalStagedWebTemplate = () => {
    if (stagedWebTemplates.length > 1) {
      throw new Error(
        `归档 ${archiveName} 包含多份重复静态 Web 模板（已拒绝写入项目）：${stagedWebTemplates.map((p) => path.relative(stageDir, p)).join(", ")}`,
      );
    }
    if (stagedWebTemplates.length === 1) {
      validateProjectWebStaticTemplateZip(stagedWebTemplates[0], {
        requireColocated: true,
        forbidDiagnostics: true,
        label: `归档 ${archiveName} 内静态 Web 模板`,
      });
      return stagedWebTemplates[0];
    }
    return "";
  };

  if (!platform) {
    const hasStageSpeedWin = isNonEmptyFile(
      path.join(stageSpeedRoot, "windows", "release-v8-speed", "godottsx_runtime.dll"),
    );
    const hasStageCompactWin = Boolean(
      rtStageRoot && isNonEmptyFile(path.join(rtStageRoot, "bin", "windows", "release-v8", "godottsx_runtime.dll")),
    );
    const stagedWebTemplatePath = validateOptionalStagedWebTemplate();
    return {
      rtStageRoot,
      hasStageSpeedWin,
      hasStageCompactWin,
      stagedWebTemplatePath,
      hasStaticWebTemplate: Boolean(stagedWebTemplatePath),
    };
  }

  if (platform === "windows") {
    const stageSpeedDll = path.join(stageSpeedRoot, "windows", "release-v8-speed", "godottsx_runtime.dll");
    const rtSpeedDll = rtStageRoot ? path.join(rtStageRoot, "bin", "windows", "release-v8-speed", "godottsx_runtime.dll") : "";
    const rtCompactDll = rtStageRoot ? path.join(rtStageRoot, "bin", "windows", "release-v8", "godottsx_runtime.dll") : "";
    const rtReleaseDll = rtStageRoot ? path.join(rtStageRoot, "bin", "windows", "release", "godottsx_runtime.dll") : "";
    const rtDebugDll = rtStageRoot ? path.join(rtStageRoot, "bin", "windows", "debug", "godottsx_runtime.dll") : "";

    const hasSpeed = isNonEmptyFile(stageSpeedDll) || Boolean(rtSpeedDll && isNonEmptyFile(rtSpeedDll));
    const hasCompact = Boolean(rtCompactDll && isNonEmptyFile(rtCompactDll));
    const hasRelease = Boolean(rtReleaseDll && isNonEmptyFile(rtReleaseDll));
    const hasDebug = Boolean(rtDebugDll && isNonEmptyFile(rtDebugDll));

    if (!hasSpeed && !hasCompact && !hasRelease && !hasDebug) {
      throw new Error(
        `归档 ${archiveName} 与请求平台 windows 不符：本次解包内容中未找到有效的 windows 运行时二进制（已拒绝写入项目）。`,
      );
    }

    const relProv = hasRelease ? readProvenanceBindingProfile(rtReleaseDll) : "";
    const dbgProv = hasDebug ? readProvenanceBindingProfile(rtDebugDll) : "";
    const isDualInStage =
      hasSpeed ||
      hasCompact ||
      relProv === "speed" ||
      relProv === "compact" ||
      dbgProv === "speed" ||
      dbgProv === "compact";

    if (isDualInStage) {
      const hasRequested =
        bindingProfile === "speed"
          ? hasSpeed || (hasRelease && relProv === "speed") || (hasDebug && dbgProv === "speed")
          : hasCompact || (hasRelease && relProv === "compact") || (hasDebug && dbgProv === "compact");
      if (!hasRequested) {
        throw new Error(
          `归档 ${archiveName} 缺少请求档位 ${bindingProfile} 的 windows 运行时二进制（已拒绝写入项目）。`,
        );
      }
    }
    return { rtStageRoot, hasStageSpeedWin: hasSpeed, hasStageCompactWin: hasCompact };
  }

  if (platform === "android") {
    const stageSpeedArm64 = path.join(stageSpeedRoot, "android", "release-v8-speed", "arm64", "libgodottsx_runtime.so");
    const rtSpeedArm64 = rtStageRoot
      ? path.join(rtStageRoot, "bin", "android", "release-v8-speed", "arm64", "libgodottsx_runtime.so")
      : "";
    const rtCompactArm64 = rtStageRoot
      ? path.join(rtStageRoot, "bin", "android", "release-v8", "arm64", "libgodottsx_runtime.so")
      : "";
    const rtReleaseArm64 = rtStageRoot
      ? path.join(rtStageRoot, "bin", "android", "release", "arm64", "libgodottsx_runtime.so")
      : "";

    const hasSpeed = isNonEmptyFile(stageSpeedArm64) || Boolean(rtSpeedArm64 && isNonEmptyFile(rtSpeedArm64));
    const hasCompact = Boolean(rtCompactArm64 && isNonEmptyFile(rtCompactArm64));
    const hasRelease = Boolean(rtReleaseArm64 && isNonEmptyFile(rtReleaseArm64));

    if (!hasSpeed && !hasCompact && !hasRelease) {
      throw new Error(
        `归档 ${archiveName} 与请求平台 android 不符：本次解包内容中未找到有效的 android (arm64) 运行时二进制（已拒绝写入项目）。`,
      );
    }

    const relProv = hasRelease ? readProvenanceBindingProfile(rtReleaseArm64) : "";
    const isDualInStage = hasSpeed || hasCompact || relProv === "speed" || relProv === "compact";
    if (isDualInStage) {
      const hasRequested =
        bindingProfile === "speed"
          ? hasSpeed || (hasRelease && relProv === "speed")
          : hasCompact || (hasRelease && relProv === "compact");
      if (!hasRequested) {
        throw new Error(
          `归档 ${archiveName} 缺少请求档位 ${bindingProfile} 的 android 运行时二进制（已拒绝写入项目）。`,
        );
      }
    }
    return { rtStageRoot, hasStageSpeedWin: false, hasStageCompactWin: false };
  }

  if (platform === "macos" || platform === "linux") {
    const libName = platform === "macos" ? "libgodottsx_runtime.dylib" : "libgodottsx_runtime.so";
    const relFile = rtStageRoot ? path.join(rtStageRoot, "bin", platform, "release", libName) : "";
    const dbgFile = rtStageRoot ? path.join(rtStageRoot, "bin", platform, "debug", libName) : "";
    if (!(relFile && isNonEmptyFile(relFile)) && !(dbgFile && isNonEmptyFile(dbgFile))) {
      throw new Error(
        `归档 ${archiveName} 与请求平台 ${platform} 不符：本次解包内容中未找到有效的 ${platform} 运行时二进制（已拒绝写入项目）。`,
      );
    }
    return { rtStageRoot, hasStageSpeedWin: false, hasStageCompactWin: false };
  }

  if (platform === "ios") {
    const relRtPlist = rtStageRoot
      ? path.join(rtStageRoot, "bin", "ios", "release", "libgodottsx_runtime.ios.template_release.xcframework", "Info.plist")
      : "";
    const relCppPlist = rtStageRoot
      ? path.join(rtStageRoot, "bin", "ios", "release", "libgodot-cpp.ios.template_release.xcframework", "Info.plist")
      : "";
    const dbgRtPlist = rtStageRoot
      ? path.join(rtStageRoot, "bin", "ios", "debug", "libgodottsx_runtime.ios.template_debug.xcframework", "Info.plist")
      : "";
    const dbgCppPlist = rtStageRoot
      ? path.join(rtStageRoot, "bin", "ios", "debug", "libgodot-cpp.ios.template_debug.xcframework", "Info.plist")
      : "";
    if (
      !(relRtPlist && isNonEmptyFile(relRtPlist)) ||
      !(relCppPlist && isNonEmptyFile(relCppPlist)) ||
      !(dbgRtPlist && isNonEmptyFile(dbgRtPlist)) ||
      !(dbgCppPlist && isNonEmptyFile(dbgCppPlist))
    ) {
      throw new Error(
        `归档 ${archiveName} 与请求平台 ios 不符：本次解包内容中缺少完整的 ios release/debug xcframework 运行时（已拒绝写入项目）。`,
      );
    }
    return { rtStageRoot, hasStageSpeedWin: false, hasStageCompactWin: false };
  }

  if (platform === "web") {
    const wasmFile = rtStageRoot ? path.join(rtStageRoot, "bin", "web", "release", "godottsx_runtime.wasm") : "";
    if (!(wasmFile && hasValidWasmMagic(wasmFile))) {
      throw new Error(
        `归档 ${archiveName} 与请求平台 web 不符：本次解包内容中未找到有效的 web 运行时文件（已拒绝写入项目）。`,
      );
    }
    const stagedWebTemplatePath = validateOptionalStagedWebTemplate();
    return {
      rtStageRoot,
      hasStageSpeedWin: false,
      hasStageCompactWin: false,
      stagedWebTemplatePath,
      hasStaticWebTemplate: Boolean(stagedWebTemplatePath),
    };
  }

  throw new Error(`不支持的归档平台校验：${platform}`);
}

function extractArchiveToTarget(archivePath, targetDir, options = {}) {
  const platform = options.platform || "";
  const bindingProfile = options.profile === "compact" ? "compact" : "speed";
  if (!isNonEmptyFile(archivePath)) {
    throw new Error(`归档文件不存在或为空：${path.basename(archivePath)}`);
  }
  if (!isStandaloneGodotProjectTarget(targetDir)) {
    const repoStageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-repo-bin-stage-"));
    try {
      extractTarGz(archivePath, repoStageDir);
      const staged = validateStagedArchivePayload(repoStageDir, archivePath, platform, bindingProfile);
      let webTemplateChanged = false;
      if (platform === "web") {
        let repoWebSafety = null;
        if (staged.stagedWebTemplatePath) {
          const dstRepoTpl = path.join(targetDir, "godot-js-bridge-demo", STATIC_WEB_TEMPLATE_REL_PATH);
          repoWebSafety = checkTargetWebTemplateWriteSafety(
            path.join(targetDir, "godot-js-bridge-demo"),
            staged.stagedWebTemplatePath,
            dstRepoTpl,
          );
          if (repoWebSafety.conflict) {
            throw new Error(repoWebSafety.message);
          }
        }
        if (staged.rtStageRoot) {
          copyDirectoryRecursive(
            path.join(staged.rtStageRoot, "bin", "web"),
            path.join(targetDir, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web"),
          );
        }
        if (staged.stagedWebTemplatePath && repoWebSafety && repoWebSafety.action !== "reuse-identical") {
          webTemplateChanged = copyFileSafeOnWindows(
            staged.stagedWebTemplatePath,
            repoWebSafety.targetPath,
          );
          writeManagedWebTemplateRecord(
            path.join(targetDir, "godot-js-bridge-demo"),
            repoWebSafety.targetPath,
            "cli-repo",
          );
        }
      } else {
        extractTarGz(archivePath, targetDir);
      }
      if (platform && !isPlatformRuntimeInstalled(targetDir, platform)) {
        throw new Error(`解压 ${path.basename(archivePath)} 后未找到有效运行时文件：${getPlatformSentinelPath(targetDir, platform)}`);
      }
      return {
        binaryChanged: true,
        hasStaticWebTemplate: Boolean(staged.hasStaticWebTemplate),
        webTemplateChanged,
      };
    } finally {
      fs.rmSync(repoStageDir, { recursive: true, force: true });
    }
  }
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-bin-stage-"));
  try {
    extractTarGz(archivePath, stageDir);
    // 在复制任何运行库、变体或模板到目标项目前，先严格校验本次临时解包内容与请求平台/档位及静态 Web 模板契约一致
    const {
      rtStageRoot,
      hasStageSpeedWin,
      hasStageCompactWin,
      stagedWebTemplatePath,
      hasStaticWebTemplate,
    } = validateStagedArchivePayload(
      stageDir,
      archivePath,
      platform,
      bindingProfile,
    );
    // 在写入任何项目载荷（侧模块或模板）前，检查默认目标模板归属；非受管或已被用户改写的不同同名模板必须拒绝覆盖
    let webWriteSafety = null;
    if ((!platform || platform === "web") && stagedWebTemplatePath) {
      webWriteSafety = checkTargetWebTemplateWriteSafety(targetDir, stagedWebTemplatePath);
      if (webWriteSafety.conflict) {
        throw new Error(webWriteSafety.message);
      }
    }
    const skipRelSet = new Set();
    if (platform) {
      for (const otherPlat of ALL_DOWNLOADABLE_PLATFORMS) {
        if (otherPlat !== platform) {
          skipRelSet.add(`bin/${otherPlat}`);
        }
      }
    }
    if (platform === "windows" && (hasStageSpeedWin || hasStageCompactWin)) {
      // 双档归档先拷贝变体目录，再由 activateStandaloneRuntimeProfile 按目标档位安全写入 release/debug，避免不必要的覆盖或占用冲突
      skipRelSet.add("bin/windows/release");
      skipRelSet.add("bin/windows/debug");
    }
    if (rtStageRoot) {
      copyDirectoryRecursive(rtStageRoot, path.join(targetDir, "addons", "godottsx_runtime"), {
        skipRelSet: skipRelSet.size > 0 ? skipRelSet : null,
      });
    }
    for (const speedPlat of ["windows", "android"]) {
      if (platform && platform !== speedPlat) continue;
      const speedSrcDir = path.join(
        stageDir,
        ".generated-checks",
        "native-runtime-speed",
        speedPlat,
        "release-v8-speed",
      );
      if (fs.existsSync(speedSrcDir)) {
        copyDirectoryRecursive(
          speedSrcDir,
          path.join(targetDir, "addons", "godottsx_runtime", "bin", speedPlat, "release-v8-speed"),
        );
      }
    }
    // 仅按单文件复制经校验的默认静态 Web 模板，并登记受管归属；相同内容直接复用不覆写
    let webTemplateChanged = false;
    if ((!platform || platform === "web") && stagedWebTemplatePath && webWriteSafety) {
      if (webWriteSafety.action !== "reuse-identical") {
        webTemplateChanged = copyFileSafeOnWindows(stagedWebTemplatePath, webWriteSafety.targetPath);
        writeManagedWebTemplateRecord(targetDir, webWriteSafety.targetPath, "cli");
      }
    }
    let activation = { activated: true, binaryChanged: true };
    if (platform) {
      activation = activateStandaloneRuntimeProfile(targetDir, platform, bindingProfile, {
        strictDualProfile: true,
      });
      if (!isPlatformRuntimeInstalled(targetDir, platform)) {
        throw new Error(`解压 ${path.basename(archivePath)} 后未找到完整且非空的 ${platform} 运行时文件。`);
      }
    }
    return {
      binaryChanged: Boolean(activation.binaryChanged || webTemplateChanged),
      hasStaticWebTemplate: Boolean(hasStaticWebTemplate),
      webTemplateChanged,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function readCachedExpectedSha256(versionCacheDir, archiveName) {
  const sidecarPath = path.join(versionCacheDir, `${archiveName}.sha256`);
  if (fs.existsSync(sidecarPath)) {
    const m = fs.readFileSync(sidecarPath, "utf8").trim().match(/^([a-fA-F0-9]{64})\b/);
    if (m) return m[1].toLowerCase();
    throw new Error(`缓存校验文件格式损坏：${sidecarPath}`);
  }
  const sumsPath = path.join(versionCacheDir, "SHA256SUMS.txt");
  if (fs.existsSync(sumsPath)) {
    const map = parseSha256Sums(fs.readFileSync(sumsPath, "utf8"));
    if (map.has(archiveName)) {
      return map.get(archiveName);
    }
  }
  return "";
}

function writeCachedSha256Sidecar(versionCacheDir, archiveName, shaHex) {
  fs.writeFileSync(path.join(versionCacheDir, `${archiveName}.sha256`), `${shaHex}  ${archiveName}\n`, "utf8");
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
  if (!isStandaloneGodotProjectTarget(targetDir) || !isSourceRepoRoot()) {
    return { installed: false, binaryChanged: false };
  }
  const repoSentinel = path.join(repoRoot, PLATFORM_SENTINEL_FILES[platform]);
  if (!isNonEmptyFile(repoSentinel)) {
    return { installed: false, binaryChanged: false };
  }
  const dstBinDir = path.join(targetDir, "addons", "godottsx_runtime", "bin", platform);
  let binaryChanged = false;
  if (platform === "windows") {
    const speedSrc = path.join(
      repoRoot,
      ".generated-checks",
      "native-runtime-speed",
      "windows",
      "release-v8-speed",
      "godottsx_runtime.dll",
    );
    const compactSrc = path.join(
      repoRoot,
      "godot-js-bridge-demo",
      "addons",
      "godottsx_runtime",
      "bin",
      "windows",
      "release-v8",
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
    const chosenSrc =
      bindingProfile === "speed" && isNonEmptyFile(speedSrc)
        ? speedSrc
        : bindingProfile === "compact" && isNonEmptyFile(compactSrc)
          ? compactSrc
          : defaultSrc;
    for (const sub of ["release", "debug"]) {
      const dstDll = path.join(dstBinDir, sub, "godottsx_runtime.dll");
      if (copyFileSafeOnWindows(chosenSrc, dstDll)) {
        binaryChanged = true;
      }
      if (isNonEmptyFile(chosenSrc + ".provenance.json")) {
        copyFileSafeOnWindows(chosenSrc + ".provenance.json", dstDll + ".provenance.json");
      }
    }
    return { installed: isPlatformRuntimeInstalled(targetDir, platform), binaryChanged };
  }
  let localWebSafety = null;
  let localWebTpl = "";
  if (platform === "web") {
    localWebTpl = path.join(repoRoot, "godot-js-bridge-demo", STATIC_WEB_TEMPLATE_REL_PATH);
    const tplCheck = inspectProjectWebStaticTemplate(localWebTpl);
    if (tplCheck.valid) {
      localWebSafety = checkTargetWebTemplateWriteSafety(targetDir, localWebTpl);
      if (localWebSafety.conflict) {
        throw new Error(localWebSafety.message);
      }
    } else {
      localWebTpl = "";
    }
  }
  const srcBinDir = path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", platform);
  if (fs.existsSync(srcBinDir)) {
    copyDirectoryRecursive(srcBinDir, dstBinDir);
    binaryChanged = true;
  }
  if (platform === "web" && localWebTpl && localWebSafety && localWebSafety.action !== "reuse-identical") {
    if (copyFileSafeOnWindows(localWebTpl, localWebSafety.targetPath)) {
      binaryChanged = true;
    }
    writeManagedWebTemplateRecord(targetDir, localWebSafety.targetPath, "local-repo");
  }
  const act = activateStandaloneRuntimeProfile(targetDir, platform, bindingProfile);
  return { installed: isPlatformRuntimeInstalled(targetDir, platform), binaryChanged: binaryChanged || act.binaryChanged };
}

function checkProjectPlatformBinaries(targetDir, platforms = ALL_DOWNLOADABLE_PLATFORMS) {
  const status = {};
  for (const p of platforms) {
    const sentinel = getPlatformSentinelPath(targetDir, p);
    const requiredFiles = getPlatformRequiredFiles(targetDir, p);
    const missingOrEmptyFiles = requiredFiles.filter((f) => !isNonEmptyFile(f));
    const installed = requiredFiles.length > 0 && missingOrEmptyFiles.length === 0;
    const entry = {
      installed,
      sentinelPath: sentinel,
      requiredFiles,
      missingOrEmptyFiles,
    };
    if (p === "web") {
      const tplPath = getWebStaticTemplateTargetPath(targetDir);
      const tplInfo = inspectProjectWebStaticTemplate(tplPath);
      const ownershipRoot = isStandaloneGodotProjectTarget(targetDir)
        ? targetDir
        : path.join(targetDir, "godot-js-bridge-demo");
      const ownership = inspectWebTemplateOwnership(ownershipRoot, tplPath);
      entry.staticTemplatePath = tplPath;
      entry.staticTemplateInstalled = tplInfo.valid === true;
      entry.staticTemplateStatus = tplInfo.status;
      entry.staticTemplateError = tplInfo.error;
      entry.staticTemplateOwnership = ownership.status;
      entry.staticTemplateManaged = ownership.managed && ownership.matchesDisk;
      entry.webRuntimeMode = tplInfo.valid
        ? "static-single-wasm"
        : (installed ? "legacy-dlink" : "missing");
    }
    status[p] = entry;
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
  const standaloneTarget = isStandaloneGodotProjectTarget(options.targetDir);

  if (options.checkOnly) {
    const platformsStatus = checkProjectPlatformBinaries(options.targetDir, options.platforms);
    const missingPlatforms = options.platforms.filter((p) => !platformsStatus[p].installed);
    const result = {
      ok: missingPlatforms.length === 0,
      targetDir: options.targetDir,
      cacheDir: resolveVersionCacheDir(options.version, options.cacheDir),
      missingPlatforms,
      platforms: platformsStatus,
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

  const activatedFromProject = [];
  const changedPlatforms = [];
  const missingPlatforms = [];
  const webUpgradeCandidates = new Set();
  const notices = [];

  for (const p of options.platforms) {
    if (options.force) {
      missingPlatforms.push(p);
      continue;
    }
    if (standaloneTarget) {
      if (p === "windows") {
        const winState = inspectStandaloneWindowsProfileState(options.targetDir, options.profile);
        if (winState.status === "active") {
          continue;
        }
        if (winState.status === "can-activate") {
          const act = activateStandaloneRuntimeProfile(options.targetDir, "windows", options.profile, {
            strictDualProfile: true,
          });
          if (act.activated) {
            activatedFromProject.push("windows");
            if (act.binaryChanged) changedPlatforms.push("windows");
            logFn(`[godottsx] 已从项目内本地变体激活 windows (${options.profile}) 运行库。`);
            continue;
          }
        }
        missingPlatforms.push(p);
        continue;
      }
      if (p === "android") {
        const andState = inspectStandaloneAndroidProfileState(options.targetDir, options.profile);
        if (andState.status === "active") {
          continue;
        }
        if (andState.status === "can-activate") {
          const act = activateStandaloneRuntimeProfile(options.targetDir, "android", options.profile, {
            strictDualProfile: true,
          });
          if (act.activated) {
            activatedFromProject.push("android");
            if (act.binaryChanged) changedPlatforms.push("android");
            logFn(`[godottsx] 已从项目内本地变体激活 android (${options.profile}) 运行库。`);
            continue;
          }
        }
        missingPlatforms.push(p);
        continue;
      }
      if (p === "web") {
        const webSideInstalled = isPlatformRuntimeInstalled(options.targetDir, "web");
        const webTplPath = getWebStaticTemplateTargetPath(options.targetDir);
        const webTplInfo = inspectProjectWebStaticTemplate(webTplPath);
        if (webSideInstalled && webTplInfo.valid) {
          const ownership = inspectWebTemplateOwnership(options.targetDir, webTplPath);
          if (!(ownership.managed && ownership.matchesDisk)) {
            const msg =
              "检测到项目已存在非受管或已修改的同名 export_templates/web_nothreads_release.zip，已保留现有文件与配置（未覆盖，也未将其视作本次新安装的官方模板）；如需改用官方静态模板请先备份并移除该同名文件后再安装。";
            notices.push(msg);
            warnFn(`[godottsx] ${msg}`);
          }
          continue;
        }
        if (webSideInstalled && !webTplInfo.valid) {
          // 旧版侧模块已存在但尚未安装有效静态单 Wasm 模板：尝试从本地仓/缓存/镜像安全升级，绝不误报已安装静态模板
          webUpgradeCandidates.add("web");
          missingPlatforms.push("web");
          continue;
        }
        missingPlatforms.push("web");
        continue;
      }
      if (isPlatformRuntimeInstalled(options.targetDir, p)) {
        continue;
      }
      // 桌面平台若仅缺 debug 或仅缺 release，可先从另一有效副本修复
      if (p === "macos" || p === "linux") {
        const act = activateStandaloneRuntimeProfile(options.targetDir, p, options.profile);
        if (act.activated) {
          activatedFromProject.push(p);
          if (act.binaryChanged) changedPlatforms.push(p);
          continue;
        }
      }
      missingPlatforms.push(p);
      continue;
    }

    if (p === "web") {
      const webSideInstalled = isPlatformRuntimeInstalled(options.targetDir, "web");
      const webTplInfo = inspectProjectWebStaticTemplate(getWebStaticTemplateTargetPath(options.targetDir));
      if (webSideInstalled && webTplInfo.valid) {
        continue;
      }
      if (webSideInstalled && !webTplInfo.valid) {
        webUpgradeCandidates.add("web");
        missingPlatforms.push("web");
        continue;
      }
    }

    if (!isPlatformRuntimeInstalled(options.targetDir, p)) {
      missingPlatforms.push(p);
    }
  }

  if (missingPlatforms.length === 0) {
    const skipped = activatedFromProject.length === 0;
    const webFinalTpl = options.platforms.includes("web")
      ? inspectProjectWebStaticTemplate(getWebStaticTemplateTargetPath(options.targetDir))
      : null;
    const result = {
      ok: true,
      skipped,
      targetDir: options.targetDir,
      cacheDir: resolveVersionCacheDir(options.version, options.cacheDir),
      installedFromLocalRepo: [],
      installedFromCache: [],
      downloaded: [],
      activatedFromProject,
      changedPlatforms,
      notices,
      ...(webFinalTpl ? { webStaticTemplateInstalled: webFinalTpl.valid === true, webStaticTemplateStatus: webFinalTpl.status } : {}),
    };
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (skipped) {
      logFn("[godottsx] 本地已存在所需原生运行时二进制（跳过下载；如需覆盖请传 --force）。");
    } else {
      logFn(`[godottsx] 已切换/激活本地运行库：${activatedFromProject.join(", ")}。`);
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
    if (!options.force) {
      const repoInstall = tryInstallFromLocalRepoBinaries(options.targetDir, platform, options.profile);
      if (repoInstall.installed) {
        logFn(`[godottsx] 已从本地 GodotTSX 运行时直接安装 ${platform} 二进制。`);
        installedFromLocalRepo.push(platform);
        if (repoInstall.binaryChanged && !changedPlatforms.includes(platform)) {
          changedPlatforms.push(platform);
        }
        continue;
      }
    }
    const archiveName = PLATFORM_ARCHIVES[platform];
    const cachedArchive = path.join(versionCacheDir, archiveName);
    if (!options.force && fs.existsSync(cachedArchive)) {
      const expectedCachedSha = readCachedExpectedSha256(versionCacheDir, archiveName);
      if (expectedCachedSha) {
        const actualCachedSha = sha256File(cachedArchive);
        if (actualCachedSha !== expectedCachedSha) {
          throw new Error(
            `缓存归档 ${archiveName} SHA-256 校验失败（缓存已损坏）：期望 ${expectedCachedSha}，实际 ${actualCachedSha}。请删除损坏缓存或使用 --force 重新下载。`,
          );
        }
      }
      logFn(`[godottsx] 命中本机全局缓存（${cachedArchive}），正在解压安装 ${platform}...`);
      const extRes = extractArchiveToTarget(cachedArchive, options.targetDir, { platform, profile: options.profile });
      installedFromCache.push(platform);
      if (extRes.binaryChanged && !changedPlatforms.includes(platform)) {
        changedPlatforms.push(platform);
      }
      if (platform === "web" && !extRes.hasStaticWebTemplate) {
        const msg =
          "当前 Web 归档未包含静态单 Wasm 导出模板，已保持旧版侧模块（dlink 兼容模式）；如需升级至静态单 Wasm 模板，请更新归档源后使用 --force 刷新 Web 运行库。";
        notices.push(msg);
        warnFn(`[godottsx] ${msg}`);
      }
      continue;
    }
    remainingToDownload.push(platform);
  }

  if (remainingToDownload.length > 0) {
    let checksums = new Map();
    let checksumsRawText = "";
    for (const sumsUrl of resolveDownloadCandidateUrls(options, "SHA256SUMS.txt")) {
      try {
        const buf = await httpGetBuffer(sumsUrl);
        checksumsRawText = buf.toString("utf8");
        checksums = parseSha256Sums(checksumsRawText);
        logFn(`[godottsx] 已获取 SHA256SUMS.txt 校验清单（共 ${checksums.size} 项）。`);
        break;
      } catch (err) {
        warnFn(`[godottsx] 未获取到 SHA256SUMS.txt（${sumsUrl}）：${err.message}`);
      }
    }
    if (checksumsRawText && checksums.size > 0) {
      fs.writeFileSync(path.join(versionCacheDir, "SHA256SUMS.txt"), checksumsRawText, "utf8");
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-bin-dl-"));
    try {
      for (const platform of remainingToDownload) {
        const archiveName = PLATFORM_ARCHIVES[platform];
        const urls = resolveDownloadCandidateUrls(options, archiveName);
        const tmpArchive = path.join(tmpDir, archiveName);
        try {
          await downloadWithFallback(urls, tmpArchive, logFn);
        } catch (downloadErr) {
          if (platform === "web" && !options.force && webUpgradeCandidates.has("web")) {
            const msg =
              "当前项目已安装旧版 Web 侧模块（dlink 兼容模式），未连接到归档源以获取静态单 Wasm 导出模板；如需升级至静态单 Wasm 模板，请在镜像或网络就绪后执行 --force 刷新。";
            notices.push(msg);
            warnFn(`[godottsx] ${msg}`);
            continue;
          }
          throw downloadErr;
        }

        const actualSha = sha256File(tmpArchive);
        const expectedSha = checksums.get(archiveName);
        if (expectedSha) {
          if (actualSha !== expectedSha) {
            throw new Error(
              `${archiveName} SHA-256 校验失败！期望 ${expectedSha}，实际 ${actualSha}`,
            );
          }
          logFn(`  SHA-256 校验通过：${actualSha.slice(0, 16)}...`);
        }

        // 先从临时下载归档校验并安装，确认归档平台与内容合法后再写入全局缓存，避免错包或坏模板污染项目或缓存
        const extRes = extractArchiveToTarget(tmpArchive, options.targetDir, { platform, profile: options.profile });
        const cachedArchive = path.join(versionCacheDir, archiveName);
        fs.copyFileSync(tmpArchive, cachedArchive);
        writeCachedSha256Sidecar(versionCacheDir, archiveName, actualSha);
        logFn(`[godottsx] 已下载、缓存并安装 ${platform} 原生运行时二进制。`);
        downloaded.push(platform);
        if (extRes.binaryChanged && !changedPlatforms.includes(platform)) {
          changedPlatforms.push(platform);
        }
        if (platform === "web" && !extRes.hasStaticWebTemplate) {
          const msg =
            "下载的 Web 归档未包含静态单 Wasm 导出模板，已按旧版侧模块（dlink 兼容模式）安装；如需静态单 Wasm 模板，请确认归档版本后使用 --force 刷新。";
          notices.push(msg);
          warnFn(`[godottsx] ${msg}`);
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const webFinalTpl = options.platforms.includes("web")
    ? inspectProjectWebStaticTemplate(getWebStaticTemplateTargetPath(options.targetDir))
    : null;
  const didAnyInstall =
    installedFromLocalRepo.length > 0 ||
    installedFromCache.length > 0 ||
    downloaded.length > 0 ||
    activatedFromProject.length > 0;
  const result = {
    ok: true,
    skipped: !didAnyInstall,
    targetDir: options.targetDir,
    cacheDir: versionCacheDir,
    installedFromLocalRepo,
    installedFromCache,
    downloaded,
    activatedFromProject,
    changedPlatforms,
    notices,
    ...(webFinalTpl ? { webStaticTemplateInstalled: webFinalTpl.valid === true, webStaticTemplateStatus: webFinalTpl.status } : {}),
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
  PROJECT_PLATFORM_REQUIRED_FILES,
  PROJECT_PLATFORM_SENTINEL_FILES,
  activateStandaloneRuntimeProfile,
  checkProjectPlatformBinaries,
  detectHostDesktopPlatform,
  detectInstalledHostBindingProfile,
  downloadRuntimeBinaries,
  getPlatformRequiredFiles,
  getPlatformSentinelPath,
  isNonEmptyFile,
  isPlatformRuntimeInstalled,
  parseArgs,
  parseSha256Sums,
  resolveCacheRoot,
  resolveDownloadCandidateUrls,
  resolveDownloadUrl,
  resolveVersionCacheDir,
};
