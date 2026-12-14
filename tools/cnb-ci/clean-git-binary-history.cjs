#!/usr/bin/env node
"use strict";

// 方案 A 安全历史瘦身脚本（基于 git-filter-repo）：
// - 保留全部 commit 提交历史、作者身份与时间线；
// - 仅从历史中剥离大体积编译产物（*.dll / *.so / 运行时 *.wasm / *.provenance.json 与已废弃的 puerts/ 目录）；
// - 自动备份并在重写后恢复本地工作区里的原生二进制（已加入 .gitignore），确保本机 Godot 编辑器与测试零中断；
// - 支持 --dry-run-clone（在隔离临时副本里实测瘦身效果，对当前工作区和 .git 零改动）与 --execute（正式在当前仓库执行）。

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..", "..");

// 精确剥离规则（保留 tools/godottsx-hotupdate/bin/*.wasm 与 godot-js-bridge-demo/export_templates/*.zip）
const STRIP_PATH_GLOBS = [
  "*.dll",
  "*.so",
  "*.dylib",
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/web/release/jsbradge_runtime.wasm",
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/**/*.provenance.json",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/**/*.provenance.json",
  "native/godottsx_benchmark_evidence/bin/**",
];

const STRIP_PATHS = [
  "puerts",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin",
];

// 本地工作区需要备份并原样恢复的目录（重写后由 .gitignore 忽略，保证本地开发无缝继续）
const LOCAL_BACKUP_TARGETS = [
  "godot-js-bridge-demo/addons/godottsx_runtime/bin",
  "projects/basketball-comparison/godottsx/addons/godottsx_runtime/bin",
  "native/godottsx_benchmark_evidence/bin",
];

function runCmd(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    cwd: options.cwd || repoRoot,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    stdio: options.inherit ? "inherit" : "pipe",
  });
  if (res.error) throw res.error;
  if (res.status !== 0 && !options.allowFail) {
    throw new Error(
      `命令失败（exit=${res.status}）：${cmd} ${args.join(" ")}\n${res.stderr || res.stdout || ""}`,
    );
  }
  return res;
}

function getGitSizeSummary(cwd) {
  const out = runCmd("git", ["count-objects", "-vH"], { cwd }).stdout;
  const map = {};
  for (const line of out.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return {
    loose: map["size"] || "0",
    pack: map["size-pack"] || "0",
    inPack: map["in-pack"] || "0",
    raw: out.trim(),
  };
}

function buildFilterRepoArgs() {
  const args = ["-m", "git_filter_repo", "--force", "--invert-paths"];
  for (const glob of STRIP_PATH_GLOBS) {
    args.push("--path-glob", glob);
  }
  for (const exactPath of STRIP_PATHS) {
    args.push("--path", exactPath);
  }
  return args;
}

function verifyPythonFilterRepo() {
  const res = runCmd("python", ["-m", "git_filter_repo", "--version"], { allowFail: true });
  if (res.status !== 0) {
    throw new Error(
      "未检测到 git-filter-repo。请先执行：python -m pip install --user git-filter-repo",
    );
  }
  return res.stdout.trim();
}

function captureRemotes(cwd) {
  const out = runCmd("git", ["remote", "-v"], { cwd }).stdout;
  const remotes = new Map();
  for (const line of out.split(/\r?\n/)) {
    const m = line.trim().match(/^(\S+)\s+(\S+)\s+\(fetch\)$/);
    if (m) remotes.set(m[1], m[2]);
  }
  return remotes;
}

function backupLocalBinaries(backupRoot) {
  fs.rmSync(backupRoot, { recursive: true, force: true });
  fs.mkdirSync(backupRoot, { recursive: true });
  let copiedCount = 0;
  for (const relTarget of LOCAL_BACKUP_TARGETS) {
    const absSrc = path.join(repoRoot, relTarget);
    if (!fs.existsSync(absSrc)) continue;
    const absDst = path.join(backupRoot, relTarget);
    fs.mkdirSync(path.dirname(absDst), { recursive: true });
    fs.cpSync(absSrc, absDst, { recursive: true });
    copiedCount += 1;
  }
  return copiedCount;
}

function restoreLocalBinaries(backupRoot) {
  let restoredCount = 0;
  for (const relTarget of LOCAL_BACKUP_TARGETS) {
    const absSrc = path.join(backupRoot, relTarget);
    if (!fs.existsSync(absSrc)) continue;
    const absDst = path.join(repoRoot, relTarget);
    fs.mkdirSync(path.dirname(absDst), { recursive: true });
    fs.cpSync(absSrc, absDst, { recursive: true, force: true });
    restoredCount += 1;
  }
  return restoredCount;
}

function runDryRunClone() {
  const version = verifyPythonFilterRepo();
  console.log(`[clean-history] git-filter-repo 版本: ${version}`);
  const before = getGitSizeSummary(repoRoot);
  console.log(`[clean-history] 当前仓库 .git 体积: loose=${before.loose}, pack=${before.pack}`);

  const tmpCloneDir = path.join(os.tmpdir(), `godottsx-filter-dryrun-${Date.now()}`);
  try {
    console.log(`[clean-history] 正在创建隔离测试副本（对当前工作区零改动）: ${tmpCloneDir}`);
    runCmd("git", ["clone", "--no-hardlinks", repoRoot, tmpCloneDir]);
    const commitCountBefore = runCmd("git", ["rev-list", "--count", "HEAD"], { cwd: tmpCloneDir }).stdout.trim();

    console.log("[clean-history] 正在隔离副本中执行 git-filter-repo 历史剥离...");
    runCmd("python", buildFilterRepoArgs(), { cwd: tmpCloneDir, inherit: true });

    const after = getGitSizeSummary(tmpCloneDir);
    const commitCountAfter = runCmd("git", ["rev-list", "--count", "HEAD"], { cwd: tmpCloneDir }).stdout.trim();
    const remainingDllSo = runCmd("git", ["ls-files", "*.dll", "*.so"], { cwd: tmpCloneDir }).stdout.trim();
    const keptHotupdateWasm = runCmd("git", ["ls-files", "tools/godottsx-hotupdate/bin/*"], { cwd: tmpCloneDir }).stdout.trim();
    const keptExportTemplates = runCmd("git", ["ls-files", "godot-js-bridge-demo/export_templates/*.zip"], { cwd: tmpCloneDir }).stdout.trim();

    console.log("\n================ 隔离副本实测报告 ================");
    console.log(`清理前 .git 体积: loose=${before.loose}, pack=${before.pack}`);
    console.log(`清理后 .git 体积: loose=${after.loose}, pack=${after.pack} (objects=${after.inPack})`);
    console.log(`主分支 Commit 数量: ${commitCountBefore} -> ${commitCountAfter}`);
    console.log(`残留受跟踪 .dll/.so 数量: ${remainingDllSo ? remainingDllSo.split(/\r?\n/).length : 0}`);
    console.log(`保留热更编译 Wasm:\n  ${keptHotupdateWasm.replace(/\r?\n/g, "\n  ")}`);
    console.log(`保留 Web 小游戏模板:\n  ${keptExportTemplates.replace(/\r?\n/g, "\n  ")}`);
    console.log("==================================================");
  } finally {
    fs.rmSync(tmpCloneDir, { recursive: true, force: true });
  }
}

function runExecuteInPlace() {
  verifyPythonFilterRepo();

  const status = runCmd("git", ["status", "--porcelain"]).stdout.trim();
  if (status) {
    throw new Error(
      "检测到当前工作区存在未提交改动（请先等待并行性能优化任务提交完，并提交所有待留存改动后再执行 --execute）：\n" +
        status,
    );
  }

  const remotes = captureRemotes(repoRoot);
  const currentBranch = runCmd("git", ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
  const before = getGitSizeSummary(repoRoot);
  const backupRoot = path.join(repoRoot, ".generated-checks", "pre-filter-bin-backup");

  console.log(`[clean-history] 1/4 备份本地原生二进制到 ${path.relative(repoRoot, backupRoot)} ...`);
  const backedUp = backupLocalBinaries(backupRoot);
  console.log(`[clean-history] 已备份 ${backedUp} 个本地二进制目录。`);

  console.log("[clean-history] 2/4 执行 git-filter-repo 剥离历史大二进制...");
  runCmd("python", buildFilterRepoArgs(), { cwd: repoRoot, inherit: true });

  console.log("[clean-history] 3/4 恢复远程仓库配置（origin / github）与本地忽略二进制...");
  for (const [name, url] of remotes.entries()) {
    runCmd("git", ["remote", "add", name, url], { allowFail: true });
  }
  if (remotes.has("origin") && currentBranch && currentBranch !== "HEAD") {
    runCmd("git", ["config", `branch.${currentBranch}.remote`, "origin"]);
    runCmd("git", ["config", `branch.${currentBranch}.merge`, `refs/heads/${currentBranch}`]);
  }
  restoreLocalBinaries(backupRoot);

  const after = getGitSizeSummary(repoRoot);
  const postStatus = runCmd("git", ["status", "--short"]).stdout.trim();
  console.log("\n================ 正式清理完成 ================");
  console.log(`清理前 .git 体积: loose=${before.loose}, pack=${before.pack}`);
  console.log(`清理后 .git 体积: loose=${after.loose}, pack=${after.pack}`);
  console.log(`工作区状态: ${postStatus ? "\n" + postStatus : "干净（本地二进制已恢复并由 .gitignore 忽略）"}`);
  console.log("\n下一步强制推送到 CNB（将自动触发 CNB -> GitHub 镜像同步）：");
  console.log("  git push --force origin main");
  console.log("  git push --force origin --tags");
  console.log("\n提示：若推送包含 .github/workflows/release-binaries.yml，请确认 CNB secrets/github.yml 中的 GITHUB_TOKEN 已勾选 workflow 写权限。");
}

function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--dry-run-clone")) {
    runDryRunClone();
  } else if (args.has("--execute")) {
    runExecuteInPlace();
  } else {
    console.log("用法:");
    console.log("  node tools/cnb-ci/clean-git-binary-history.cjs --dry-run-clone   # 在隔离临时副本实测瘦身效果（零风险）");
    console.log("  node tools/cnb-ci/clean-git-binary-history.cjs --execute         # 在工作区干净时正式执行历史瘦身");
  }
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`[clean-history] ERROR: ${err.message}`);
    process.exit(1);
  }
}
