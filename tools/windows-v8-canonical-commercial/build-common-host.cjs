#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const GODOT_BASE_SHA = "001aa128b1cd80dc4e47e823c360bccf45ed6bad";
const GODOTJS_SHA = "b1d8b3f4d4688d216657364ddc53db0813444411";
const GODOTJS_ORIGIN = "https://github.com/godotjs/GodotJS.git";
const godotSourceDir = path.join(root, ".tools", "godot-4.6.2-src");
const godotJsSourceDir = path.join(root, ".tools", "godotjs-source");
const godotJsModuleDir = path.join(godotSourceDir, "modules", "GodotJS");
const isolatedGodotJsModuleDir = path.join(
  root,
  ".generated-checks",
  "godotjs-reference-module",
  "GodotJS",
);
const gdextensionMethodBindPatchPath = path.join(
  root,
  "third_party",
  "godot-engine-patches",
  "0002-gdextension-methodbind-release-argument-types.patch",
);
const gdextensionMethodBindSourceRelativePath = "core/extension/gdextension.cpp";
const gdextensionMethodBindSourcePath = path.join(godotSourceDir, gdextensionMethodBindSourceRelativePath);
const pinnedPnpmPath = path.join(
  root,
  ".tools",
  "pnpm-10.11.0",
  "node_modules",
  "pnpm",
  "bin",
  "pnpm.cjs",
);
const pinnedPnpmBinDir = path.join(
  root,
  ".tools",
  "pnpm-10.11.0",
  "node_modules",
  ".bin",
);
function retainBuildFailure(result, buildStartedAt, executable, args, baselines) {
  const generatedAt = new Date().toISOString();
  const runId = `${generatedAt.replace(/[-:.]/gu, "").replace("Z", "Z")}-${process.pid}`;
  const failureDir = path.join(
    root,
    ".generated-checks",
    "windows-v8-canonical-commercial",
    "common-host-build-failures",
    runId,
  );
  fs.mkdirSync(failureDir, { recursive: true });
  const stdoutPath = path.join(failureDir, "stdout.log");
  const stderrPath = path.join(failureDir, "stderr.log");
  const stdout = String(result.stdout || "");
  const stderr = String(result.stderr || "");
  fs.writeFileSync(stdoutPath, stdout, "utf8");
  fs.writeFileSync(stderrPath, stderr, "utf8");
  const manifestPath = path.join(failureDir, "failure.json");
  const manifest = {
    schema: "godottsx-windows-v8-canonical-common-host-build-failure-v1",
    generatedAt,
    exitCode: result.status,
    signal: result.signal || null,
    durationMs: Date.now() - buildStartedAt,
    command: [relative(executable), ...args.map(normalizePath)],
    stdout: {
      path: relative(stdoutPath),
      bytes: Buffer.byteLength(stdout, "utf8"),
      sha256: sha256Text(stdout),
    },
    stderr: {
      path: relative(stderrPath),
      bytes: Buffer.byteLength(stderr, "utf8"),
      sha256: sha256Text(stderr),
    },
    diagnostics: {
      msvcC1002: /fatal error C1002/u.test(`${stdout}\n${stderr}`),
      msvcC1060: /fatal error C1060/u.test(`${stdout}\n${stderr}`),
      linkerLnk1102: /fatal error LNK1102/u.test(`${stdout}\n${stderr}`),
    },
    systemMemory: {
      totalPhysicalBytes: os.totalmem(),
      freePhysicalBytes: os.freemem(),
    },
    sourceBaselines: baselines,
    retained: true,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { manifestPath, manifest };
}

// Prepare and verify inputs independently of every older comparison executable.
function prepareReferenceSources({ checkOnly }) {
  ensureToolDependencies(checkOnly);
  ensureIsolatedGodotJsModule(checkOnly);
  ensureGodotJsModuleJunction(checkOnly);
  ensureGodotJsRuntimeBundles(checkOnly);
  const baselines = verifySourceBaselines();
  const patch = ensureGdextensionMethodBindReleaseArgumentTypesPatch({ apply: !checkOnly });
  // This checkout also carries local platform fixes. Include their real bytes in
  // qualification so an unrelated change cannot reuse a previous host receipt.
  const changed = git(godotSourceDir, ["diff", "HEAD", "--name-only", "-z"]).split("\0").filter(Boolean);
  const sourceFiles = [
    "version.py", "SConstruct", "core/object/object.h", "core/object/object.cpp",
    "core/object/method_bind.h", "core/extension/gdextension.h", gdextensionMethodBindSourceRelativePath,
    ...changed,
  ].map(name => path.join(godotSourceDir, name));
  const pinnedFiles = git(godotJsSourceDir, ["ls-files", "--stage", "-z"]).split("\0").filter(Boolean);
  for (const record of pinnedFiles) {
    const [mode, name] = [record.slice(0, 6), record.slice(record.indexOf("\t") + 1)];
    if (mode === "160000" || name.split("/").includes("node_modules")) continue;
    assert.equal(sha256(path.join(isolatedGodotJsModuleDir, name)), sha256(path.join(godotJsSourceDir, name)),
      "Staged GodotJS source differs from its pinned checkout: " + name);
  }
  const files = [...new Set([__filename, gdextensionMethodBindPatchPath, ...sourceFiles,
    ...collectRegularFiles(isolatedGodotJsModuleDir).filter(file => !inputRelative(file).startsWith("godotjs-module/v8/"))])];
  return {
    godotSourceHead: baselines.godotHead, godotJsSourceCommit: baselines.godotJsHead,
    godotJsOrigin: baselines.godotJsOrigin, godotJsModuleEnabled: true, godotJsUseTypescript: false,
    godotJsSkipJsRuntime: true, pathOverridesEnabled: true, engineTypedHostModuleEnabled: false,
    compatibilityPatches: { gdextensionMethodBindReleaseArgumentTypes: patch },
    modifiedGodotSources: changed.sort(),
    godotJsModule: { junctionPath: relative(godotJsModuleDir) },
    godotJsRuntimeBuild: { packageManager: "pnpm@10.11.0", executable: relative(pinnedPnpmPath),
      generatedBeforeScons: true, requiredOutputs: godotJsRuntimeBundlePaths().map(relative) },
    inputs: files.map(file => ({ path: inputRelative(file), sha256: sha256(file), bytes: fs.statSync(file).size }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

function collectRegularFiles(directory) {
  const results = [];
  const pending = [path.resolve(directory)];
  const excludedDirectories = new Set([
    ".git",
    ".cache",
    "__pycache__",
    "bin",
    "obj",
    "node_modules",
  ]);
  const excludedExtensions = new Set([".obj", ".pdb", ".ilk", ".exp", ".pyc"]);
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!excludedDirectories.has(entry.name)) pending.push(filePath);
      } else if (entry.isFile() && !excludedExtensions.has(path.extname(entry.name).toLowerCase())) {
        results.push(filePath);
      }
    }
  }
  return results;
}

function ensureToolDependencies(checkOnly) {
  if (!fs.existsSync(godotJsSourceDir)) {
    assert.equal(checkOnly, false, "GodotJS 锁定源码缺失；check 模式禁止联网或创建依赖");
    fs.mkdirSync(path.dirname(godotJsSourceDir), { recursive: true });
    runExternal("git", ["clone", "--no-checkout", GODOTJS_ORIGIN, godotJsSourceDir], root, "GodotJS 锁定源码克隆");
    runExternal("git", ["-C", godotJsSourceDir, "config", "core.autocrlf", "false"], root, "GodotJS 行尾配置");
    runExternal("git", ["-C", godotJsSourceDir, "checkout", "--detach", GODOTJS_SHA], root, "GodotJS 锁定提交 checkout");
  }
  assert.equal(git(godotJsSourceDir, ["rev-parse", "HEAD"]), GODOTJS_SHA, "GodotJS source HEAD");
  assert.equal(git(godotJsSourceDir, ["remote", "get-url", "origin"]), GODOTJS_ORIGIN, "GodotJS source origin");

  if (!fs.existsSync(pinnedPnpmPath)) {
    assert.equal(checkOnly, false, "pnpm@10.11.0 缺失；check 模式禁止联网或创建依赖");
    fs.mkdirSync(path.dirname(path.dirname(path.dirname(pinnedPnpmPath))), { recursive: true });
    const npmExecPath = process.env.npm_execpath;
    assert.ok(
      npmExecPath && fs.existsSync(npmExecPath) && fs.statSync(npmExecPath).isFile(),
      "缺少 npm_execpath；请通过 npm run build:windows-v8-canonical-common-host 执行首次依赖准备",
    );
    runExternal(
      process.execPath,
      [
        npmExecPath,
        "install",
        "--prefix",
        path.join(root, ".tools", "pnpm-10.11.0"),
        "--no-save",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "pnpm@10.11.0",
      ],
      root,
      "pnpm@10.11.0 安装",
    );
  }
  const pinnedPnpmPackage = readJson(
    path.join(root, ".tools", "pnpm-10.11.0", "node_modules", "pnpm", "package.json"),
    "锁定 pnpm package.json",
  );
  assert.equal(pinnedPnpmPackage.version, "10.11.0", "锁定 pnpm 版本");
}

function ensureGodotJsModuleJunction(checkOnly) {
  if (fs.existsSync(godotJsModuleDir)) return;
  assert.equal(checkOnly, false, "Godot modules/GodotJS junction 缺失；check 模式禁止创建");
  fs.symlinkSync(isolatedGodotJsModuleDir, godotJsModuleDir, "junction");
}

function runExternal(executable, args, cwd, label) {
  const result = childProcess.spawnSync(executable, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${label}失败：${result.stderr || result.stdout}`);
}

// GodotJS 原始 checkout 必须保持 clean。共同宿主编译使用生成型隔离副本，
// 让 SCons 缓存和中间文件不污染锁定源码。这里只在目标完全缺失时创建；
// 已存在的隔离副本不自动删除或覆盖，避免隐藏本地构建输入变化。
function ensureIsolatedGodotJsModule(checkOnly) {
  if (fs.existsSync(isolatedGodotJsModuleDir)) return;
  assert.equal(checkOnly, false, "GodotJS 隔离源码副本缺失；check 模式禁止创建");
  const godotJsHead = git(godotJsSourceDir, ["rev-parse", "HEAD"]);
  assert.equal(godotJsHead, GODOTJS_SHA, "GodotJS source HEAD before isolated copy");
  assert.equal(
    git(godotJsSourceDir, ["status", "--porcelain", "--untracked-files=all"]),
    "",
    "GodotJS source checkout must remain clean before isolated copy",
  );
  const parentDir = path.dirname(isolatedGodotJsModuleDir);
  fs.mkdirSync(parentDir, { recursive: true });
  fs.cpSync(godotJsSourceDir, isolatedGodotJsModuleDir, {
    recursive: true,
    filter(sourcePath) {
      const relativePath = normalizePath(path.relative(godotJsSourceDir, sourcePath));
      if (!relativePath) return true;
      const segments = relativePath.split("/");
      return !segments.some(segment =>
        [".git", ".cache", "__pycache__", "bin", "node_modules", "obj"].includes(segment));
    },
  });
  const manifestPath = path.join(parentDir, "source-manifest.json");
  const manifest = {
    schemaVersion: 1,
    kind: "godottsx-generated-isolated-godotjs-module-v1",
    generatedAt: new Date().toISOString(),
    sourcePath: relative(godotJsSourceDir),
    sourceCommit: godotJsHead,
    sourceOrigin: git(godotJsSourceDir, ["remote", "get-url", "origin"]),
    targetPath: relative(isolatedGodotJsModuleDir),
    sourceCheckoutPreserved: true,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
}

function godotJsRuntimeBundlePaths() {
  return [
    "jsb.runtime.bundle.js",
    "jsb.runtime.bundle.d.ts",
    "jsb.runtime.bundle.js.map",
    "jsb.editor.bundle.js",
    "jsb.editor.bundle.d.ts",
    "jsb.editor.bundle.js.map",
  ].map(name => path.join(isolatedGodotJsModuleDir, "scripts", "out", name));
}

function ensureGodotJsRuntimeBundles(checkOnly) {
  const outputs = godotJsRuntimeBundlePaths();
  if (outputs.every(filePath => fs.existsSync(filePath) && fs.statSync(filePath).isFile())) return;
  assert.equal(
    checkOnly,
    false,
    "GodotJS scripts/out 缺失；check 模式禁止生成，请先执行共同宿主正向构建",
  );
  assert.ok(
    fs.existsSync(pinnedPnpmPath) && fs.statSync(pinnedPnpmPath).isFile(),
    `缺少锁定 pnpm@10.11.0：${pinnedPnpmPath}`,
  );
  runPinnedPnpm(["install", "--frozen-lockfile"]);
  runPinnedPnpm(["build"]);
  for (const filePath of outputs) {
    assert.ok(
      fs.existsSync(filePath) && fs.statSync(filePath).isFile(),
      `GodotJS runtime bundle 生成失败：${filePath}`,
    );
  }
}

function runPinnedPnpm(args) {
  const inheritedPath = process.env.Path || process.env.PATH || "";
  const result = childProcess.spawnSync(process.execPath, [pinnedPnpmPath, ...args], {
    cwd: isolatedGodotJsModuleDir,
    env: {
      ...process.env,
      Path: `${pinnedPnpmBinDir};${inheritedPath}`,
      PATH: `${pinnedPnpmBinDir};${inheritedPath}`,
    },
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `pnpm@10.11.0 ${args.join(" ")} 失败：${result.stderr || result.stdout}`,
  );
}

function verifySourceBaselines() {
  const godotHead = git(godotSourceDir, ["rev-parse", "HEAD"]);
  assert.equal(godotHead, GODOT_BASE_SHA, "Godot 4.6.2 source HEAD");
  const godotJsHead = git(godotJsSourceDir, ["rev-parse", "HEAD"]);
  assert.equal(godotJsHead, GODOTJS_SHA, "GodotJS source HEAD");
  assert.equal(git(godotJsSourceDir, ["status", "--porcelain", "--untracked-files=all"]), "", "GodotJS source checkout must remain clean");
  const godotJsOrigin = git(godotJsSourceDir, ["remote", "get-url", "origin"]);
  assert.equal(godotJsOrigin, GODOTJS_ORIGIN);
  assert.ok(fs.existsSync(godotJsModuleDir), "Godot modules/GodotJS junction missing");
  assert.equal(
    normalizeComparable(fs.realpathSync(godotJsModuleDir)),
    normalizeComparable(fs.realpathSync(isolatedGodotJsModuleDir)),
    "GodotJS module junction target mismatch",
  );
  for (const relativePath of ["core/object/object.h", "core/object/object.cpp"]) {
    const diff = childProcess.spawnSync(
      "git",
      ["-C", godotSourceDir, "diff", "--quiet", "--", relativePath],
      { cwd: root, encoding: "utf8", windowsHide: true },
    );
    if (diff.error) throw diff.error;
    assert.equal(diff.status, 0, `Godot core file modified: ${relativePath}`);
  }
  return { godotHead, godotJsHead, godotJsOrigin };
}

function ensureGdextensionMethodBindReleaseArgumentTypesPatch({ apply }) {
  assert.ok(
    fs.existsSync(gdextensionMethodBindPatchPath) && fs.statSync(gdextensionMethodBindPatchPath).isFile(),
    `GDExtension MethodBind release 参数类型 patch 不存在：${gdextensionMethodBindPatchPath}`,
  );
  assert.ok(
    fs.existsSync(gdextensionMethodBindSourcePath) && fs.statSync(gdextensionMethodBindSourcePath).isFile(),
    `Godot GDExtension MethodBind 源码不存在：${gdextensionMethodBindSourcePath}`,
  );
  if (!gitApplyCheck(["apply", "--reverse", "--check", gdextensionMethodBindPatchPath])) {
    assert.equal(apply, true, "GDExtension MethodBind release 参数类型 patch 未应用；请先执行共同宿主正向构建");
    assert.equal(
      gitApplyCheck(["apply", "--check", gdextensionMethodBindPatchPath]),
      true,
      "GDExtension MethodBind release 参数类型 patch 既不能前向应用，也不能反向校验",
    );
    runGodotGit(["apply", gdextensionMethodBindPatchPath]);
  }
  assert.equal(
    gitApplyCheck(["apply", "--reverse", "--check", gdextensionMethodBindPatchPath]),
    true,
    "GDExtension MethodBind release 参数类型 patch 应用后无法反向校验",
  );
  const source = fs.readFileSync(gdextensionMethodBindSourcePath, "utf8");
  assert.match(source, /GodotJS require the cached argument types in release templates too/u);
  return {
    patchPath: relative(gdextensionMethodBindPatchPath),
    patchSha256: sha256(gdextensionMethodBindPatchPath),
    sourcePath: relative(gdextensionMethodBindSourcePath),
    sourceSha256: sha256(gdextensionMethodBindSourcePath),
    reverseCheckPassed: true,
  };
}

function gitApplyCheck(args) {
  const result = childProcess.spawnSync("git", ["-C", godotSourceDir, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

function runGodotGit(args) {
  const result = childProcess.spawnSync("git", ["-C", godotSourceDir, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function git(worktree, args) {
  const result = childProcess.spawnSync("git", ["-C", worktree, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return String(result.stdout || "").trim();
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`无法读取${label}“${filePath}”：${error instanceof Error ? error.message : String(error)}`);
  }
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Text(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function inputRelative(filePath) {
  const absolute = path.resolve(filePath);
  if (normalizeComparable(absolute).startsWith(`${normalizeComparable(isolatedGodotJsModuleDir)}/`)) {
    return `godotjs-module/${normalizePath(path.relative(isolatedGodotJsModuleDir, absolute))}`;
  }
  return relative(absolute);
}

function relative(filePath) {
  const absolute = path.resolve(filePath);
  const value = path.relative(root, absolute);
  return value.startsWith("..") ? normalizePath(absolute) : normalizePath(value);
}

function normalizePath(value) {
  return String(value).replace(/\\/gu, "/");
}

function normalizeComparable(value) {
  return normalizePath(path.resolve(value)).toLowerCase();
}

module.exports = { prepareReferenceSources, retainBuildFailure };

// The two public entry points select the same GodotJS-only build.
if (require.main === module) {
  const builder = require("./build-common-host-shared-v8.cjs");
  try { builder.main(builder.parseArgs(process.argv.slice(2))); }
  catch (error) { console.error(error.stack || String(error)); process.exitCode = 1; }
}
