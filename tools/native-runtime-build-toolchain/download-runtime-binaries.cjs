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
    force: false,
    checkOnly: false,
  };
  for (const arg of argv) {
    if (arg === "--force") {
      options.force = true;
    } else if (arg === "--check") {
      options.checkOnly = true;
    } else if (arg.startsWith("--version=")) {
      options.version = arg.slice("--version=".length).trim() || "latest";
    } else if (arg.startsWith("--platforms=")) {
      const raw = arg.slice("--platforms=".length).trim().toLowerCase();
      if (raw === "all") {
        options.platforms = [...ALL_DOWNLOADABLE_PLATFORMS];
      } else {
        options.platforms = raw.split(",").map((s) => s.trim()).filter(Boolean);
      }
    } else if (arg.startsWith("--base-url=")) {
      options.baseUrl = arg.slice("--base-url=".length).trim().replace(/\/+$/, "");
    } else if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}（使用 --help 查看用法）`);
    }
  }
  for (const p of options.platforms) {
    if (!PLATFORM_ARCHIVES[p] || p === "all") {
      throw new Error(`不支持的平台标识：${p}（可选：windows, macos, linux, android, web, all）`);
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
    "  --platforms=windows,macos,linux,android,web  指定需拉取的平台（默认当前桌面系统 + android + web；传 all 下载全部 5 平台）",
    "  --base-url=<url>                             自定义镜像根地址（也可通过环境变量 GODOTTSX_BINARY_MIRROR_URL 指定）",
    "  --repo=<owner/repo>                          GitHub 仓库（默认 feelnorth/GodotTSX）",
    "  --force                                      即使本地已存在二进制文件也强制重新下载覆盖",
    "  --check                                      仅检查本地二进制是否齐备，不发起网络下载",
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

function downloadToFile(url, outputPath, redirectCount = 0) {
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
          downloadToFile(nextUrl, outputPath, redirectCount + 1).then(resolve, reject);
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
              console.log(`  进度: ${pct}% (${(downloaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)`);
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

async function downloadRuntimeBinaries(rawArgv = process.argv.slice(2)) {
  const options = parseArgs(rawArgv);
  const missingPlatforms = options.platforms.filter((p) => {
    const sentinel = path.join(repoRoot, PLATFORM_SENTINEL_FILES[p]);
    return options.force || !fs.existsSync(sentinel);
  });

  if (options.checkOnly) {
    if (missingPlatforms.length === 0) {
      console.log("[godottsx] 本地原生运行时二进制齐全。");
      return { ok: true, missingPlatforms: [] };
    }
    console.log(`[godottsx] 缺少本地预编译二进制平台：${missingPlatforms.join(", ")}`);
    return { ok: false, missingPlatforms };
  }

  if (missingPlatforms.length === 0) {
    console.log("[godottsx] 本地已存在所需原生运行时二进制（跳过下载；如需覆盖请传 --force）。");
    return { ok: true, skipped: true };
  }

  let checksums = new Map();
  try {
    const sumsUrl = resolveDownloadUrl(options, "SHA256SUMS.txt");
    const buf = await httpGetBuffer(sumsUrl);
    checksums = parseSha256Sums(buf.toString("utf8"));
    console.log(`[godottsx] 已获取 SHA256SUMS.txt 校验清单（共 ${checksums.size} 项）。`);
  } catch (err) {
    console.warn(`[godottsx] 未获取到 SHA256SUMS.txt（将跳过校验）：${err.message}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-bin-dl-"));
  try {
    for (const platform of missingPlatforms) {
      const archiveName = PLATFORM_ARCHIVES[platform];
      const url = resolveDownloadUrl(options, archiveName);
      const localArchive = path.join(tmpDir, archiveName);
      console.log(`[godottsx] 正在下载 ${platform} 预编译运行时：${url}`);
      await downloadToFile(url, localArchive);

      const expectedSha = checksums.get(archiveName);
      if (expectedSha) {
        const actualSha = sha256File(localArchive);
        if (actualSha !== expectedSha) {
          throw new Error(
            `${archiveName} SHA-256 校验失败！期望 ${expectedSha}，实际 ${actualSha}`,
          );
        }
        console.log(`  SHA-256 校验通过：${actualSha.slice(0, 16)}...`);
      }

      extractTarGz(localArchive, repoRoot);
      console.log(`[godottsx] 已解压安装 ${platform} 原生运行时二进制。`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return { ok: true, downloaded: missingPlatforms };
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
  detectHostDesktopPlatform,
  downloadRuntimeBinaries,
  parseArgs,
  parseSha256Sums,
  resolveDownloadUrl,
};
