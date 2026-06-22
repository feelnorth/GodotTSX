#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const VERSION = "13.6.233.17";
const PACKAGE_NAME = `v8_${VERSION}`;
const SOURCE_URL = "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz";
const DEFAULT_CACHE_ROOT = path.join(root, ".third_party_cache", "puerts-backend-v8");
const DEFAULT_REPORT_DIR = path.join(root, ".generated-checks", "native-runtime-backend-dependencies");

main();

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const cacheRoot = path.resolve(options.cacheRoot || DEFAULT_CACHE_ROOT);
    const reportDir = path.resolve(options.reportDir || DEFAULT_REPORT_DIR);
    const backendRoot = path.join(cacheRoot, PACKAGE_NAME);

    if (!options.check) {
      await ensureBackend({ backendRoot, cacheRoot, sourceDir: options.sourceDir, archive: options.archive, downloadUrl: options.downloadUrl || SOURCE_URL });
    }

    const report = createReport(backendRoot);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderMarkdown(report);
    const powershell = renderPowerShell(report);

    const jsonPath = path.join(reportDir, "puerts-v8-backend-bootstrap.json");
    const markdownPath = path.join(reportDir, "puerts-v8-backend-bootstrap.md");
    const powershellPath = path.join(reportDir, "puerts-v8-backend-env.ps1");

    if (options.check) {
      assertFresh(jsonPath, json);
      assertFresh(markdownPath, markdown);
      assertFresh(powershellPath, powershell);
      if (!report.ready) {
        throw new Error(`Puerts backend-v8 is not ready: ${report.requiredFilesMissing.join(", ")}`);
      }
      console.log("Puerts backend-v8 bootstrap report is up to date.");
      return;
    }

    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(jsonPath, json, "utf8");
    fs.writeFileSync(markdownPath, markdown, "utf8");
    fs.writeFileSync(powershellPath, powershell, "utf8");
    console.log(`Puerts backend-v8 ready: ${relative(backendRoot)}`);
    console.log(`Puerts backend-v8 bootstrap generated: ${relative(jsonPath)}`);
    console.log(`Puerts backend-v8 bootstrap generated: ${relative(markdownPath)}`);
    console.log(`Puerts backend-v8 bootstrap generated: ${relative(powershellPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--source-dir":
        options.sourceDir = requireNext(next, arg);
        index += 1;
        break;
      case "--archive":
        options.archive = requireNext(next, arg);
        index += 1;
        break;
      case "--cache-root":
        options.cacheRoot = requireNext(next, arg);
        index += 1;
        break;
      case "--report-dir":
        options.reportDir = requireNext(next, arg);
        index += 1;
        break;
      case "--download-url":
        options.downloadUrl = requireNext(next, arg);
        index += 1;
        break;
      case "--check":
        options.check = true;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function requireNext(value, label) {
  if (!value || value.startsWith("--")) {
    throw new Error(`${label}_requires_value`);
  }
  return value;
}

async function ensureBackend({ backendRoot, cacheRoot, sourceDir, archive, downloadUrl }) {
  if (sourceDir) {
    installFromSourceDir(path.resolve(sourceDir), backendRoot);
    return;
  }
  if (archive) {
    extractArchive(path.resolve(archive), cacheRoot);
    return;
  }
  if (isBackendRootReady(backendRoot)) {
    return;
  }

  fs.mkdirSync(cacheRoot, { recursive: true });
  const tempArchive = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-puerts-v8-")), `${PACKAGE_NAME}.tar.gz`);
  await downloadFile(downloadUrl, tempArchive);
  extractArchive(tempArchive, cacheRoot);
}

function installFromSourceDir(sourceDir, backendRoot) {
  const resolvedSource = resolveBackendRoot(sourceDir);
  if (!isBackendRootReady(resolvedSource)) {
    const report = createReport(resolvedSource);
    throw new Error(`source_dir_is_not_puerts_backend_v8:${sourceDir}:missing=${report.requiredFilesMissing.join(",")}`);
  }
  if (path.resolve(resolvedSource) === path.resolve(backendRoot)) {
    return;
  }
  fs.rmSync(backendRoot, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(backendRoot), { recursive: true });
  fs.cpSync(resolvedSource, backendRoot, { recursive: true });
}

function resolveBackendRoot(candidate) {
  const direct = path.resolve(candidate);
  if (path.basename(direct) === PACKAGE_NAME) {
    return direct;
  }
  const nested = path.join(direct, PACKAGE_NAME);
  return fs.existsSync(nested) ? nested : direct;
}

function extractArchive(archivePath, cacheRoot) {
  if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
    throw new Error(`archive_not_found:${archivePath}`);
  }
  fs.mkdirSync(cacheRoot, { recursive: true });
  const result = childProcess.spawnSync("tar", ["-xzf", archivePath, "-C", cacheRoot], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`tar_extract_failed:${firstLine(result.stderr || result.stdout || result.error || "unknown")}`);
  }
}

function downloadFile(url, outputPath, redirectCount = 0) {
  if (redirectCount > 5) {
    return Promise.reject(new Error(`download_redirect_loop:${url}`));
  }
  return new Promise((resolve, reject) => {
    const request = https.get(url, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        downloadFile(new URL(response.headers.location, url).toString(), outputPath, redirectCount + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`download_failed:${response.statusCode}:${url}`));
        return;
      }
      const file = fs.createWriteStream(outputPath);
      response.pipe(file);
      file.on("finish", () => {
        file.close(resolve);
      });
      file.on("error", reject);
    });
    request.on("error", reject);
  });
}

function createReport(backendRoot) {
  const requiredFiles = [
    { kind: "header", id: "v8.h", path: path.join(backendRoot, "Inc", "v8.h") },
    { kind: "header", id: "v8-inspector.h", path: path.join(backendRoot, "Inc", "v8-inspector.h") },
    { kind: "header", id: "libplatform.h", path: resolveFirstExisting([
      path.join(backendRoot, "Inc", "libplatform", "libplatform.h"),
      path.join(backendRoot, "Inc", "libplatform.h"),
    ]) || path.join(backendRoot, "Inc", "libplatform", "libplatform.h") },
    { kind: "library", id: "wee8.lib", path: path.join(backendRoot, "Lib", "Win64", "wee8.lib") },
    { kind: "library", id: "libwee8.android-arm64.a", path: path.join(backendRoot, "Lib", "Android", "arm64-v8a", "libwee8.a") },
    { kind: "library", id: "libwee8.android-x64.a", path: path.join(backendRoot, "Lib", "Android", "x64", "libwee8.a") },
  ];
  const requiredFilesMissing = requiredFiles
    .filter(item => !fs.existsSync(item.path) || !fs.statSync(item.path).isFile())
    .map(item => normalize(path.relative(backendRoot, item.path)));
  const headers = requiredFiles.filter(item => item.kind === "header" && fs.existsSync(item.path)).map(fileEvidence);
  const libraries = requiredFiles.filter(item => item.kind === "library" && fs.existsSync(item.path)).map(fileEvidence);
  const normalizedBackendRoot = normalize(backendRoot);

  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-backend-dependencies/bootstrap-puerts-v8-backend.cjs",
    provider: "puerts-backend-v8",
    version: VERSION,
    packageName: PACKAGE_NAME,
    sourceUrl: SOURCE_URL,
    backendRoot: normalizedBackendRoot,
    ready: requiredFilesMissing.length === 0,
    requiredFilesMissing,
    noManualIncludeLibRequired: true,
    environment: {
      JSBRADGE_V8_BACKEND_ROOT: normalizedBackendRoot,
      JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: normalizedBackendRoot,
    },
    sconsCommands: {
      windows: `python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root="${normalizedBackendRoot}"`,
      androidArm64: `python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_backend_root="${normalizedBackendRoot}"`,
      androidX64: `python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_backend_root="${normalizedBackendRoot}"`,
    },
    evidence: {
      headers,
      libraries,
    },
  };
}

function isBackendRootReady(backendRoot) {
  return createReport(backendRoot).ready;
}

function resolveFirstExisting(candidates) {
  return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || "";
}

function fileEvidence(item) {
  const stat = fs.statSync(item.path);
  return {
    id: item.id,
    path: normalize(item.path),
    sizeBytes: stat.size,
    sha256: sha256File(item.path),
  };
}

function renderMarkdown(report) {
  const lines = [
    "# Puerts backend-v8 引导报告",
    "",
    "> 该报告固定 JsBradge 当前对标 Puerts 的 V8 依赖输入。Puerts 不是不需要 V8 SDK，而是把 backend-v8 作为包/插件交付；JsBradge 也应使用固定版本和固定入口，不是要求业务项目手工传 `v8_include_dir`、`v8_lib_dir`。",
    "",
    `- provider: ${report.provider}`,
    `- version: ${report.version}`,
    `- ready: ${report.ready}`,
    `- backendRoot: \`${report.backendRoot}\``,
    `- noManualIncludeLibRequired: ${report.noManualIncludeLibRequired}`,
    "",
    "## 环境变量",
    "",
    `- \`JSBRADGE_V8_BACKEND_ROOT=${report.environment.JSBRADGE_V8_BACKEND_ROOT}\``,
    `- \`JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS=${report.environment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS}\``,
    "",
    "## 构建命令",
    "",
    `- Windows: \`${report.sconsCommands.windows}\``,
    `- Android: \`${report.sconsCommands.android}\``,
    "",
    "## 证据",
    "",
    ...report.evidence.headers.map(item => `- header: \`${item.path}\` sha256=${item.sha256}`),
    ...report.evidence.libraries.map(item => `- library: \`${item.path}\` sha256=${item.sha256}`),
  ];
  if (report.requiredFilesMissing.length > 0) {
    lines.push("", "## 缺失文件", "", ...report.requiredFilesMissing.map(item => `- \`${item}\``));
  }
  return `${lines.join("\n")}\n`;
}

function renderPowerShell(report) {
  return [
    "# Generated by npm run bootstrap:puerts-v8-backend",
    `$env:JSBRADGE_V8_BACKEND_ROOT="${escapePowerShell(report.environment.JSBRADGE_V8_BACKEND_ROOT)}"`,
    `$env:JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS="${escapePowerShell(report.environment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS)}"`,
    "",
    "Write-Host \"Puerts backend-v8 environment configured for JsBradge.\"",
    "Write-Host \"Run: npm run generate:native-runtime-backend-dependencies\"",
    "",
  ].join("\n");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`missing_generated_file:${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`stale_generated_file:${relative(filePath)}`);
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function firstLine(value) {
  return String(value || "").split(/\r?\n/).find(Boolean) || "";
}

function relative(filePath) {
  return normalize(path.relative(root, filePath));
}

function normalize(value) {
  return String(value).replace(/\\/g, "/");
}

function escapePowerShell(value) {
  return String(value).replace(/`/g, "``").replace(/"/g, "`\"");
}
