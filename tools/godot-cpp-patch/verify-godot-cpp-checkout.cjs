const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..", "..");
const defaultCheckoutPath = path.join(repoRoot, ".tools", "godot-cpp");
const defaultLockPath = path.join(
  repoRoot,
  "third_party",
  "godot-cpp-patches",
  "godot-cpp-lock.json",
);
const GIT_REPOSITORY_ENVIRONMENT_VARIABLES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
];
const GIT_PATH_POINTER_MAX_BYTES = 4096;

function sanitizedGitEnvironment(sourceEnvironment = process.env) {
  const environment = { ...sourceEnvironment };
  for (const variable of Object.keys(environment)) {
    const normalizedVariable = variable.toUpperCase();
    if (
      normalizedVariable.startsWith("GIT_") ||
      GIT_REPOSITORY_ENVIRONMENT_VARIABLES.includes(normalizedVariable)
    ) {
      delete environment[variable];
    }
  }
  environment.GIT_CONFIG_NOSYSTEM = "1";
  environment.GIT_CONFIG_GLOBAL = process.platform === "win32" ? "NUL" : "/dev/null";
  environment.GIT_OPTIONAL_LOCKS = "0";
  environment.GIT_TERMINAL_PROMPT = "0";
  environment.LC_ALL = "C";
  return environment;
}

function display(value) {
  return JSON.stringify(value, null, 2);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function normalizeLockedPath(value, fieldName) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${fieldName} 无效。期望: 非空相对路径；实际: ${display(value)}`);
  }
  const normalized = value.replaceAll("\\", "/");
  const segments = normalized.split("/");
  if (
    path.posix.isAbsolute(normalized) ||
    /^[A-Za-z]:/u.test(normalized) ||
    segments.some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new Error(`${fieldName} 无效。期望: 仓库内规范相对路径；实际: ${display(value)}`);
  }
  return normalized;
}

function assertSafePath(rootPath, targetPath, fieldName) {
  const absoluteRoot = path.resolve(rootPath);
  const absoluteTarget = path.resolve(targetPath);
  const lexicalRelative = path.relative(absoluteRoot, absoluteTarget);
  if (lexicalRelative.startsWith("..") || path.isAbsolute(lexicalRelative)) {
    throw new Error(
      `${fieldName} 越出允许根目录。期望根目录: ${absoluteRoot}；实际路径: ${absoluteTarget}`,
    );
  }
  const realRoot = fs.realpathSync.native(absoluteRoot);
  const realTarget = fs.realpathSync.native(absoluteTarget);
  const realRelative = path.relative(realRoot, realTarget);
  if (realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
    throw new Error(
      `${fieldName} 的真实路径越出允许根目录。期望根目录: ${realRoot}；实际路径: ${realTarget}`,
    );
  }
  let currentPath = absoluteRoot;
  for (const segment of lexicalRelative ? lexicalRelative.split(path.sep) : []) {
    currentPath = path.join(currentPath, segment);
    if (!fs.existsSync(currentPath)) {
      continue;
    }
    const stats = fs.lstatSync(currentPath);
    if (stats.isSymbolicLink()) {
      throw new Error(
        `${fieldName} 包含 symlink/reparse 路径组件。实际路径: ${currentPath}；期望: 无符号链接或越界 reparse；实际: symlink`,
      );
    }
  }
}

function assertRealDirectory(directoryPath, fieldName) {
  const absolutePath = path.resolve(directoryPath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`${fieldName}不存在。实际路径: ${absolutePath}`);
  }
  const stats = fs.lstatSync(absolutePath);
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new Error(
      `${fieldName}必须是真实目录。实际路径: ${absolutePath}；实际: ${stats.isSymbolicLink() ? "symlink/junction/reparse" : "非目录"}`,
    );
  }
  assertSafePath(path.parse(absolutePath).root, absolutePath, fieldName);
  return absolutePath;
}

function readGitPathPointer(pointerPath, prefix, fieldName) {
  const absolutePointerPath = path.resolve(pointerPath);
  if (!fs.existsSync(absolutePointerPath)) {
    throw new Error(`${fieldName}不存在。实际路径: ${absolutePointerPath}`);
  }
  const stats = fs.lstatSync(absolutePointerPath);
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size < 1 || stats.size > GIT_PATH_POINTER_MAX_BYTES) {
    throw new Error(
      `${fieldName}必须是有界真实文件。实际路径: ${absolutePointerPath}；实际大小: ${stats.size}`,
    );
  }
  const text = fs.readFileSync(absolutePointerPath, "utf8");
  const expression = prefix
    ? new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\r\\n]+)(?:\\r?\\n)?$`, "u")
    : /^([^\r\n]+)(?:\r?\n)?$/u;
  const match = expression.exec(text);
  const value = match?.[1];
  if (!value || value !== value.trim() || value.includes("\0")) {
    throw new Error(`${fieldName}格式无效。实际路径: ${absolutePointerPath}`);
  }
  return path.resolve(path.dirname(absolutePointerPath), value);
}

function assertTrustedGitDirectory(checkoutPath) {
  const absoluteCheckoutPath = path.resolve(checkoutPath);
  assertSafePath(path.parse(absoluteCheckoutPath).root, absoluteCheckoutPath, "checkout 路径祖先");
  const gitEntry = path.join(absoluteCheckoutPath, ".git");
  if (!fs.existsSync(gitEntry)) {
    throw new Error(
      `.git 信任边界校验失败。实际路径: ${gitEntry}；期望: checkout 内真实 .git 目录或合法 linked-worktree 指针；实际: 不存在`,
    );
  }
  const gitEntryStats = fs.lstatSync(gitEntry);
  if (gitEntryStats.isSymbolicLink()) {
    throw new Error(
      `.git 信任边界校验失败。实际路径: ${gitEntry}；期望: 真实目录或真实 linked-worktree 指针文件；实际: symlink/junction/reparse`,
    );
  }
  if (gitEntryStats.isDirectory()) {
    assertSafePath(absoluteCheckoutPath, gitEntry, ".git 信任目录");
    return gitEntry;
  }
  if (!gitEntryStats.isFile()) {
    throw new Error(`.git 信任边界校验失败。实际路径: ${gitEntry}；实际: 非文件或目录`);
  }

  assertSafePath(absoluteCheckoutPath, gitEntry, ".git linked-worktree 指针");
  const gitDirectory = assertRealDirectory(
    readGitPathPointer(gitEntry, "gitdir: ", ".git linked-worktree 指针"),
    "linked-worktree gitdir",
  );
  const commonDirectory = assertRealDirectory(
    readGitPathPointer(path.join(gitDirectory, "commondir"), "", "linked-worktree commondir 指针"),
    "linked-worktree common dir",
  );
  const worktreesDirectory = path.join(commonDirectory, "worktrees");
  const relativeAdminPath = path.relative(worktreesDirectory, gitDirectory);
  if (
    !relativeAdminPath ||
    path.isAbsolute(relativeAdminPath) ||
    relativeAdminPath.startsWith("..") ||
    relativeAdminPath.split(path.sep).length !== 1
  ) {
    throw new Error(
      `.git linked-worktree 管理目录越界。期望根目录: ${worktreesDirectory}；实际路径: ${gitDirectory}`,
    );
  }
  assertRealDirectory(path.join(commonDirectory, "objects"), "linked-worktree object database");
  const checkoutBackPointer = readGitPathPointer(
    path.join(gitDirectory, "gitdir"),
    "",
    "linked-worktree checkout 反向指针",
  );
  if (fs.realpathSync.native(checkoutBackPointer) !== fs.realpathSync.native(gitEntry)) {
    throw new Error(
      `.git linked-worktree 反向指针不匹配。期望: ${gitEntry}；实际: ${checkoutBackPointer}`,
    );
  }
  return gitDirectory;
}

function resolveLockedPath(rootPath, relativePath, fieldName) {
  const normalized = normalizeLockedPath(relativePath, fieldName);
  const absoluteRoot = path.resolve(rootPath);
  const absolutePath = path.resolve(absoluteRoot, ...normalized.split("/"));
  const rootPrefix = `${absoluteRoot}${path.sep}`;
  if (absolutePath !== absoluteRoot && !absolutePath.startsWith(rootPrefix)) {
    throw new Error(`${fieldName} 越出允许目录。期望根目录: ${absoluteRoot}；实际路径: ${absolutePath}`);
  }
  return { normalized, absolutePath };
}

function requireSha256(value, fieldName) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/u.test(value)) {
    throw new Error(`${fieldName} 无效。期望: 64 位小写 SHA256；实际: ${display(value)}`);
  }
}

function assertPlainObject(value, fieldName) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${fieldName} 无效。期望: JSON 对象；实际: ${display(value)}`);
  }
}

function readAndValidateLock(lockPath, capturedBytes) {
  const absoluteLockPath = path.resolve(lockPath);
  if (!fs.existsSync(absoluteLockPath)) {
    throw new Error(`lock 文件不存在。期望路径: ${absoluteLockPath}；实际: 不存在`);
  }
  assertSafePath(path.dirname(absoluteLockPath), absoluteLockPath, "lock 文件");

  let lock;
  try {
    const lockBytes = capturedBytes === undefined ? fs.readFileSync(absoluteLockPath) : capturedBytes;
    lock = JSON.parse(Buffer.from(lockBytes).toString("utf8"));
  } catch (error) {
    throw new Error(`lock 文件无法解析。实际路径: ${absoluteLockPath}；实际错误: ${error.message}`);
  }

  assertPlainObject(lock, "lock");
  if (lock.schemaVersion !== 1) {
    throw new Error(`lock schemaVersion 不支持。期望: 1；实际: ${display(lock.schemaVersion)}`);
  }
  assertPlainObject(lock.upstream, "lock.upstream");
  if (typeof lock.upstream.url !== "string" || lock.upstream.url.length === 0) {
    throw new Error(`lock.upstream.url 无效。期望: 非空 URL；实际: ${display(lock.upstream.url)}`);
  }
  if (typeof lock.upstream.baseSha !== "string" || !/^[0-9a-f]{40}$/u.test(lock.upstream.baseSha)) {
    throw new Error(
      `lock.upstream.baseSha 无效。期望: 40 位小写 Git SHA；实际: ${display(lock.upstream.baseSha)}`,
    );
  }

  if (!Array.isArray(lock.patches) || lock.patches.length === 0) {
    throw new Error(`lock.patches 无效。期望: 至少一个 patch；实际: ${display(lock.patches)}`);
  }
  const lockDir = path.dirname(absoluteLockPath);
  assertSafePath(path.dirname(lockDir), lockDir, "lock 目录");
  const patches = lock.patches.map((entry, index) => {
    assertPlainObject(entry, `lock.patches[${index}]`);
    const expectedOrder = index + 1;
    if (entry.order !== expectedOrder) {
      throw new Error(
        `patch 顺序无效。期望 lock.patches[${index}].order: ${expectedOrder}；实际: ${display(entry.order)}`,
      );
    }
    const resolved = resolveLockedPath(lockDir, entry.file, `lock.patches[${index}].file`);
    requireSha256(entry.sha256, `lock.patches[${index}].sha256`);
    return {
      order: entry.order,
      file: resolved.normalized,
      absolutePath: resolved.absolutePath,
      sha256: entry.sha256,
    };
  });

  assertPlainObject(lock.checkout, "lock.checkout");
  if (!Array.isArray(lock.checkout.allowedDirtyFiles)) {
    throw new Error(
      `lock.checkout.allowedDirtyFiles 无效。期望: 路径数组；实际: ${display(lock.checkout.allowedDirtyFiles)}`,
    );
  }
  const allowedDirtyFiles = lock.checkout.allowedDirtyFiles.map((filePath, index) =>
    normalizeLockedPath(filePath, `lock.checkout.allowedDirtyFiles[${index}]`),
  );
  if (new Set(allowedDirtyFiles).size !== allowedDirtyFiles.length) {
    throw new Error(
      `lock.checkout.allowedDirtyFiles 存在重复项。期望: 唯一路径；实际: ${display(allowedDirtyFiles)}`,
    );
  }

  if (!Array.isArray(lock.checkout.resultFiles)) {
    throw new Error(
      `lock.checkout.resultFiles 无效。期望: 结果文件数组；实际: ${display(lock.checkout.resultFiles)}`,
    );
  }
  const resultFiles = lock.checkout.resultFiles.map((entry, index) => {
    assertPlainObject(entry, `lock.checkout.resultFiles[${index}]`);
    const resultPath = normalizeLockedPath(entry.path, `lock.checkout.resultFiles[${index}].path`);
    requireSha256(entry.sha256, `lock.checkout.resultFiles[${index}].sha256`);
    return { path: resultPath, sha256: entry.sha256 };
  });
  const resultPaths = resultFiles.map((entry) => entry.path);
  if (new Set(resultPaths).size !== resultPaths.length) {
    throw new Error(`lock.checkout.resultFiles 存在重复路径。期望: 唯一路径；实际: ${display(resultPaths)}`);
  }

  const sortedAllowed = [...allowedDirtyFiles].sort();
  const sortedResults = [...resultPaths].sort();
  if (display(sortedAllowed) !== display(sortedResults)) {
    throw new Error(
      `lock 的 dirty 文件与结果文件不一致。期望结果路径: ${display(sortedAllowed)}；实际结果路径: ${display(sortedResults)}`,
    );
  }
  const forbiddenBuildPaths = [...allowedDirtyFiles, ...resultPaths].filter((filePath) =>
    /^(?:bin|gen)(?:\/|$)/u.test(filePath),
  );
  if (forbiddenBuildPaths.length > 0) {
    throw new Error(
      `lock 包含禁止的构建产物。期望: 不记录 bin/ 或 gen/；实际: ${display(forbiddenBuildPaths)}`,
    );
  }

  return {
    schemaVersion: 1,
    upstream: {
      url: lock.upstream.url,
      baseSha: lock.upstream.baseSha,
    },
    patches,
    checkout: {
      allowedDirtyFiles,
      resultFiles,
    },
    lockDirectory: lockDir,
    absolutePath: absoluteLockPath,
  };
}

function readAndVerifyPatchFiles(lock) {
  const capturedPatches = [];
  for (const patch of lock.patches) {
    if (!fs.existsSync(patch.absolutePath)) {
      throw new Error(
        `patch 文件不存在。期望路径: ${patch.absolutePath}；实际: 不存在（order=${patch.order}）`,
      );
    }
    assertSafePath(lock.lockDirectory, patch.absolutePath, `patch 文件 ${patch.absolutePath}`);
    const bytes = fs.readFileSync(patch.absolutePath);
    const actualSha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    if (actualSha256 !== patch.sha256) {
      throw new Error(
        `patch SHA256 不匹配。实际路径: ${patch.absolutePath}；期望: ${patch.sha256}；实际: ${actualSha256}`,
      );
    }
    capturedPatches.push({ patch, bytes, sha256: actualSha256 });
  }
  return capturedPatches;
}

function verifyPatchFiles(lock) {
  readAndVerifyPatchFiles(lock);
}

function runGitCommand(args, options = {}) {
  const result = spawnSync("git", args, {
    cwd: options.cwd,
    encoding: options.binary ? null : "utf8",
    env: sanitizedGitEnvironment(),
    maxBuffer: 16 * 1024 * 1024,
  });
  const allowedExitCodes = options.allowedExitCodes || [0];
  if (result.error || !allowedExitCodes.includes(result.status)) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : result.stderr || result.error?.message || "<空>";
    throw new Error(
      `Git 命令失败。实际路径: ${options.diagnosticPath || options.cwd || process.cwd()}；期望退出码: 0；实际退出码: ${String(result.status)}；实际错误: ${stderr.trim()}`,
    );
  }
  return result.stdout;
}

function readLocalGitConfig(checkoutPath, key, allowedValues, defaultValue) {
  const value = runGit(checkoutPath, ["config", "--local", "--get", key], {
    allowedExitCodes: [0, 1],
  }).trim();
  const normalized = value || defaultValue;
  if (!allowedValues.includes(normalized)) {
    throw new Error(
      `Git local ${key} 配置无效。实际路径: ${checkoutPath}；期望: ${display(allowedValues)}；实际: ${display(normalized)}`,
    );
  }
  return normalized;
}

function readLineEndingConfig(checkoutPath) {
  return {
    autocrlf: readLocalGitConfig(checkoutPath, "core.autocrlf", ["true", "false", "input"], "false"),
    eol: readLocalGitConfig(checkoutPath, "core.eol", ["lf", "crlf", "native"], "native"),
  };
}

function runGit(checkoutPath, args, options = {}) {
  return runGitCommand(["-C", checkoutPath, ...args], {
    ...options,
    diagnosticPath: checkoutPath,
  });
}

function parsePorcelainStatus(statusBuffer) {
  const chunks = statusBuffer.toString("utf8").split("\0");
  const entries = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const record = chunks[index];
    if (!record) {
      continue;
    }
    if (record.length < 4 || record[2] !== " ") {
      entries.push({ status: "??", path: `<无法解析:${record}>` });
      continue;
    }
    const status = record.slice(0, 2);
    const filePath = record.slice(3).replaceAll("\\", "/");
    entries.push({ status, path: filePath });
    if (/[RC]/u.test(status) && index + 1 < chunks.length) {
      index += 1;
    }
  }
  return entries;
}

function parseIndexFlags(indexBuffer) {
  return indexBuffer
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((record) => ({ flag: record[0], path: record.slice(2).replaceAll("\\", "/") }));
}

function readIndexFlags(checkoutPath) {
  return parseIndexFlags(
    runGit(checkoutPath, ["ls-files", "-v", "-z"], { binary: true }),
  );
}

function assertNoHiddenIndexFlags(state) {
  const hiddenFlags = state.indexFlags.filter(
    (entry) => entry.flag === "S" || /^[a-z]$/u.test(entry.flag),
  );
  if (hiddenFlags.length > 0) {
    throw new Error(
      `Git index flags 不允许隐藏 tracked 文件。实际路径: ${state.checkoutPath}；期望: 无 skip-worktree/assume-unchanged 标志；实际: ${display(hiddenFlags)}`,
    );
  }
}

function readCheckoutState(checkoutPath) {
  const absoluteCheckoutPath = path.resolve(checkoutPath);
  assertTrustedGitDirectory(absoluteCheckoutPath);
  if (!fs.existsSync(absoluteCheckoutPath)) {
    throw new Error(`godot-cpp checkout 不存在。期望路径: ${absoluteCheckoutPath}；实际: 不存在`);
  }
  if (!fs.statSync(absoluteCheckoutPath).isDirectory()) {
    throw new Error(`godot-cpp checkout 不是目录。期望路径: ${absoluteCheckoutPath}；实际: 非目录`);
  }
  const head = runGit(absoluteCheckoutPath, ["rev-parse", "HEAD"]).trim();
  const upstreamUrl = runGit(absoluteCheckoutPath, ["remote", "get-url", "origin"]).trim();
  const status = parsePorcelainStatus(
    runGit(
      absoluteCheckoutPath,
      ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
      { binary: true },
    ),
  );
  const indexFlags = readIndexFlags(absoluteCheckoutPath);
  const lineEndingConfig = readLineEndingConfig(absoluteCheckoutPath);
  return { checkoutPath: absoluteCheckoutPath, head, upstreamUrl, status, indexFlags, lineEndingConfig };
}

function assertRepositoryIdentity(lock, state) {
  if (state.upstreamUrl !== lock.upstream.url) {
    throw new Error(
      `godot-cpp upstream URL 不匹配。实际路径: ${state.checkoutPath}；期望: ${lock.upstream.url}；实际: ${state.upstreamUrl}`,
    );
  }
  if (state.head !== lock.upstream.baseSha) {
    throw new Error(
      `godot-cpp HEAD 不匹配。实际路径: ${state.checkoutPath}；期望: ${lock.upstream.baseSha}；实际: ${state.head}`,
    );
  }
}

function assertAppliedState(lock, state) {
  assertNoHiddenIndexFlags(state);
  const expectedDirtyFiles = [...lock.checkout.allowedDirtyFiles].sort();
  const actualDirtyFiles = state.status.map((entry) => entry.path).sort();
  if (display(actualDirtyFiles) !== display(expectedDirtyFiles)) {
    throw new Error(
      `godot-cpp dirty 文件集合不匹配。实际路径: ${state.checkoutPath}；期望: ${display(expectedDirtyFiles)}；实际: ${display(actualDirtyFiles)}；实际状态: ${display(state.status)}`,
    );
  }

  for (const resultFile of lock.checkout.resultFiles) {
    const resolved = resolveLockedPath(
      state.checkoutPath,
      resultFile.path,
      `结果文件 ${resultFile.path}`,
    );
    if (!fs.existsSync(resolved.absolutePath)) {
      throw new Error(
        `结果文件不存在。实际路径: ${resolved.absolutePath}；期望 SHA256: ${resultFile.sha256}；实际: 不存在`,
      );
    }
    assertSafePath(state.checkoutPath, resolved.absolutePath, `结果文件 ${resultFile.path}`);
    const actualSha256 = sha256File(resolved.absolutePath);
    if (actualSha256 !== resultFile.sha256) {
      throw new Error(
        `结果文件 SHA256 不匹配。实际路径: ${resolved.absolutePath}；期望: ${resultFile.sha256}；实际: ${actualSha256}`,
      );
    }
  }
}

function assertCleanBaseState(lock, state) {
  assertRepositoryIdentity(lock, state);
  assertNoHiddenIndexFlags(state);
  if (state.status.length !== 0) {
    throw new Error(
      `godot-cpp 纯净 base 状态不匹配。实际路径: ${state.checkoutPath}；期望: []；实际: ${display(state.status)}`,
    );
  }
}

function withCheckoutContext(checkoutPath, action) {
  const absoluteCheckoutPath = path.resolve(checkoutPath);
  try {
    return action(absoluteCheckoutPath);
  } catch (error) {
    if (error.message.startsWith("godot-cpp checkout 校验失败。")) {
      throw error;
    }
    throw new Error(`godot-cpp checkout 校验失败。实际路径: ${absoluteCheckoutPath}\n${error.message}`);
  }
}

function verifyGodotCppCheckout(options = {}) {
  const checkoutPath = path.resolve(options.checkoutPath || defaultCheckoutPath);
  const lockPath = path.resolve(options.lockPath || defaultLockPath);
  return withCheckoutContext(checkoutPath, () => {
    const lock = readAndValidateLock(lockPath);
    verifyPatchFiles(lock);
    const state = readCheckoutState(checkoutPath);
    assertRepositoryIdentity(lock, state);
    assertAppliedState(lock, state);
    return { lock, state };
  });
}

function parseArguments(argv) {
  const options = {
    checkoutPath: defaultCheckoutPath,
    lockPath: defaultLockPath,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== "--checkout" && argument !== "--lock") {
      throw new Error(
        `命令行参数无效。期望: --checkout <路径> 或 --lock <路径>；实际: ${display(argument)}`,
      );
    }
    const value = argv[index + 1];
    if (!value) {
      throw new Error(`命令行参数缺少值。期望: ${argument} <路径>；实际: 未提供`);
    }
    if (argument === "--checkout") {
      options.checkoutPath = path.resolve(value);
    } else {
      options.lockPath = path.resolve(value);
    }
    index += 1;
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
    const { state } = verifyGodotCppCheckout(options);
    console.log(
      `godot-cpp checkout 校验通过。实际路径: ${state.checkoutPath}；HEAD: ${state.head}`,
    );
  } catch (error) {
    const checkoutPath = path.resolve(options?.checkoutPath || defaultCheckoutPath);
    console.error(
      `[godot-cpp 校验失败] 实际路径: ${checkoutPath}；期望: 完全符合 lock；实际错误: ${error.message}`,
    );
    process.exitCode = 1;
  }
}

module.exports = {
  assertAppliedState,
  assertCleanBaseState,
  assertRepositoryIdentity,
  assertSafePath,
  assertTrustedGitDirectory,
  defaultCheckoutPath,
  defaultLockPath,
  parseArguments,
  readAndValidateLock,
  readAndVerifyPatchFiles,
  assertNoHiddenIndexFlags,
  readCheckoutState,
  readIndexFlags,
  readLineEndingConfig,
  sha256File,
  runGit,
  runGitCommand,
  sanitizedGitEnvironment,
  verifyGodotCppCheckout,
  verifyPatchFiles,
};

if (require.main === module) {
  main();
}
