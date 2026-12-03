const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..");
const attributesPath = path.join(repoRoot, ".gitattributes");
const lockPath = path.join(
  repoRoot,
  "third_party",
  "godot-cpp-patches",
  "godot-cpp-lock.json",
);
const applyScript = path.join(
  repoRoot,
  "tools",
  "godot-cpp-patch",
  "apply-godot-cpp-patches.cjs",
);
const nodeVerifier = path.join(
  repoRoot,
  "tools",
  "godot-cpp-patch",
  "verify-godot-cpp-checkout.cjs",
);
const pythonVerifier = path.join(
  repoRoot,
  "native",
  "jsbradge_runtime",
  "build",
  "scons",
  "verify_godot_cpp_checkout.py",
);

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      LC_ALL: "C",
      ...(options.envOverrides || {}),
    },
  });
}

function formatResult(result) {
  return [
    `退出码: ${String(result.status)}`,
    `标准输出:\n${result.stdout || "<空>"}`,
    `标准错误:\n${result.stderr || "<空>"}`,
  ].join("\n");
}

function collectChildResult(child) {
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function expectSuccess(label, command, args, options = {}) {
  const result = run(command, args, options);
  assert.equal(result.status, 0, `${label} 应成功。\n${formatResult(result)}`);
  return result;
}

function expectChineseFailure(label, command, args, checkoutPath, options = {}) {
  const result = run(command, args, options);
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  assert.notEqual(result.status, 0, `${label} 应失败，但退出码为 0。`);
  assert.match(output, /[\u4e00-\u9fff]/u, `${label} 必须输出中文错误。\n${formatResult(result)}`);
  assert.ok(
    output.includes(path.resolve(checkoutPath)),
    `${label} 必须包含实际 checkout 路径 ${path.resolve(checkoutPath)}。\n${formatResult(result)}`,
  );
  assert.match(
    output,
    /期望|预期/u,
    `${label} 必须包含期望值。\n${formatResult(result)}`,
  );
  assert.match(output, /实际/u, `${label} 必须包含实际值。\n${formatResult(result)}`);
  return result;
}

function git(checkoutPath, args) {
  return expectSuccess(
    `git ${args.join(" ")}`,
    "git",
    ["-C", checkoutPath, ...args],
    { cwd: checkoutPath },
  ).stdout.trim();
}

function writeFile(filePath, contents) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents, "utf8");
}

function tryCreateLinkWithSourceGate(targetPath, linkPath, type, label) {
  try {
    fs.symlinkSync(targetPath, linkPath, type);
    return true;
  } catch (error) {
    if (!["EACCES", "EPERM", "UNKNOWN"].includes(error.code)) {
      throw error;
    }
    const nodeSource = fs.readFileSync(nodeVerifier, "utf8");
    const pythonSource = fs.readFileSync(pythonVerifier, "utf8");
    assert.match(nodeSource, /realpathSync\.native[\s\S]*lstatSync[\s\S]*isSymbolicLink/u);
    assert.match(pythonSource, /realpath[\s\S]*lstat[\s\S]*st_file_attributes/u);
    console.log(`${label} 因 Windows 权限无法创建，已执行并通过 source-level reparse 门禁。`);
    return false;
  }
}

function removeCreatedLink(linkPath, type) {
  if (!fs.existsSync(linkPath)) {
    return;
  }
  if (type === "junction") {
    fs.rmdirSync(linkPath);
  } else {
    fs.unlinkSync(linkPath);
  }
}

function configureGit(checkoutPath) {
  git(checkoutPath, ["config", "user.name", "JsBradge 回归测试"]);
  git(checkoutPath, ["config", "user.email", "jsbradge-regression@example.invalid"]);
  git(checkoutPath, ["config", "core.autocrlf", "false"]);
}

function cloneFixture(baseCheckout, targetPath, upstreamUrl) {
  expectSuccess(
    `克隆临时 fixture ${targetPath}`,
    "git",
    ["-c", "core.autocrlf=false", "clone", "--quiet", "--no-hardlinks", baseCheckout, targetPath],
    { cwd: path.dirname(targetPath) },
  );
  configureGit(targetPath);
  git(targetPath, ["remote", "set-url", "origin", upstreamUrl]);
  return targetPath;
}

function cloneCrlfFixture(baseCheckout, targetPath, upstreamUrl) {
  expectSuccess(
    `克隆 CRLF fixture ${targetPath}`,
    "git",
    [
      "-c",
      "core.autocrlf=true",
      "-c",
      "core.eol=crlf",
      "clone",
      "--quiet",
      "--no-hardlinks",
      baseCheckout,
      targetPath,
    ],
    { cwd: path.dirname(targetPath) },
  );
  git(targetPath, ["config", "--local", "user.name", "JsBradge CRLF 回归测试"]);
  git(targetPath, ["config", "--local", "user.email", "jsbradge-crlf@example.invalid"]);
  git(targetPath, ["config", "--local", "core.autocrlf", "true"]);
  git(targetPath, ["config", "--local", "core.eol", "crlf"]);
  git(targetPath, ["remote", "set-url", "origin", upstreamUrl]);
  return targetPath;
}

function verifierCommands(checkoutPath, fixtureLockPath) {
  return [
    {
      label: "Node verifier",
      command: process.execPath,
      args: [nodeVerifier, "--checkout", checkoutPath, "--lock", fixtureLockPath],
    },
    {
      label: "Python verifier",
      command: "python",
      args: [pythonVerifier, "--checkout", checkoutPath, "--lock", fixtureLockPath],
    },
  ];
}

function expectBothVerifiersPass(checkoutPath, fixtureLockPath, envOverrides) {
  for (const verifier of verifierCommands(checkoutPath, fixtureLockPath)) {
    expectSuccess(verifier.label, verifier.command, verifier.args, { cwd: repoRoot, envOverrides });
  }
}

function expectBothVerifiersFail(checkoutPath, fixtureLockPath, label, envOverrides, failurePattern) {
  for (const verifier of verifierCommands(checkoutPath, fixtureLockPath)) {
    const result = expectChineseFailure(
      `${label} / ${verifier.label}`,
      verifier.command,
      verifier.args,
      checkoutPath,
      { cwd: repoRoot, envOverrides },
    );
    if (failurePattern) {
      assert.match(
        `${result.stdout || ""}\n${result.stderr || ""}`,
        failurePattern,
        `${label} / ${verifier.label} 必须报告指定原因。\n${formatResult(result)}`,
      );
    }
  }
}

function applyFixture(checkoutPath, fixtureLockPath, envOverrides) {
  return expectSuccess(
    "apply 脚本",
    process.execPath,
    [applyScript, "--checkout", checkoutPath, "--lock", fixtureLockPath],
    { cwd: repoRoot, envOverrides },
  );
}

function expectApplyFails(checkoutPath, fixtureLockPath, label, envOverrides, failurePattern) {
  const result = expectChineseFailure(
    `${label} / apply 脚本`,
    process.execPath,
    [applyScript, "--checkout", checkoutPath, "--lock", fixtureLockPath],
    checkoutPath,
    { cwd: repoRoot, envOverrides },
  );
  if (failurePattern) {
    assert.match(
      `${result.stdout || ""}\n${result.stderr || ""}`,
      failurePattern,
      `${label} / apply 脚本必须报告指定原因。\n${formatResult(result)}`,
    );
  }
  return result;
}

function assertTaskFilesExist() {
  const requiredFiles = [attributesPath, lockPath, applyScript, nodeVerifier, pythonVerifier];
  const missingFiles = requiredFiles.filter((filePath) => !fs.existsSync(filePath));
  assert.deepEqual(
    missingFiles,
    [],
    `godot-cpp patch 链产物缺失:\n${missingFiles.map((filePath) => `- ${filePath}`).join("\n")}`,
  );
}

function assertRepositoryContract() {
  const attributes = fs.readFileSync(attributesPath, "utf8");
  assert.match(attributes, /^third_party\/godot-cpp-patches\/\*\.patch text eol=lf$/mu);
  assert.match(attributes, /^third_party\/godot-cpp-patches\/\*\.json text eol=lf$/mu);
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  assert.equal(lock.schemaVersion, 1, "lock schemaVersion 必须为 1。");
  assert.equal(
    lock.upstream.url,
    "https://github.com/godotengine/godot-cpp.git",
    "lock 必须固定 godot-cpp upstream URL。",
  );
  assert.equal(
    lock.upstream.baseSha,
    "6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d",
    "lock 必须固定 Task 1 base SHA。",
  );
  assert.deepEqual(lock.patches.map((entry) => entry.order), [1, 2], "godot-cpp patch 链仅含原工具修复与Dictionary移动赋值释放修复。");
  assert.deepEqual(
    lock.checkout.allowedDirtyFiles,
    ["tools/android.py", "binding_generator.py"],
    "godot-cpp checkout 只允许原工具修复及锁定生成器为 dirty。",
  );
  assert.deepEqual(
    lock.checkout.resultFiles.map((entry) => entry.path),
    ["tools/android.py", "binding_generator.py"],
    "godot-cpp lock 必须完整记录两个允许补丁的结果摘要。",
  );

  for (const patch of lock.patches) {
    const patchPath = path.join(path.dirname(lockPath), patch.file);
    assert.ok(fs.existsSync(patchPath), `lock 引用的 patch 不存在: ${patchPath}`);
    assert.equal(sha256File(patchPath), patch.sha256, `patch SHA256 不匹配: ${patchPath}`);
  }
  for (const resultFile of lock.checkout.resultFiles) {
    const checkoutFile = path.join(repoRoot, ".tools", "godot-cpp", resultFile.path);
    assert.equal(
      sha256File(checkoutFile),
      resultFile.sha256,
      `结果文件 SHA256 不匹配: ${checkoutFile}`,
    );
  }

  const lockedCheckoutPaths = [
    ...lock.checkout.allowedDirtyFiles,
    ...lock.checkout.resultFiles.map((entry) => entry.path),
  ];
  assert.equal(
    lockedCheckoutPaths.some((filePath) => /^(?:bin|gen)(?:\/|$)/u.test(filePath.replaceAll("\\", "/"))),
    false,
    "lock 不得记录 godot-cpp bin 或 gen 构建产物。",
  );

  const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  assert.equal(
    packageJson.scripts["verify:godot-cpp-patch"],
    "node tools/godot-cpp-patch/verify-godot-cpp-checkout.cjs",
    "package.json 缺少只读校验脚本。",
  );
  assert.equal(
    packageJson.scripts["apply:godot-cpp-patches"],
    "node tools/godot-cpp-patch/apply-godot-cpp-patches.cjs",
    "package.json 缺少 patch 应用脚本。",
  );

  const sconstructPath = path.join(repoRoot, "native", "jsbradge_runtime", "SConstruct");
  const sconstruct = fs.readFileSync(sconstructPath, "utf8");
  const verifyCall = sconstruct.indexOf("verify_godot_cpp_checkout(");
  const loadGodotCpp = sconstruct.indexOf('SConscript(os.path.join(godot_cpp_dir, "SConstruct"))');
  assert.ok(verifyCall >= 0, `SConstruct 未调用 Python verifier: ${sconstructPath}`);
  assert.ok(
    loadGodotCpp >= 0 && verifyCall < loadGodotCpp,
    `SConstruct 必须先校验 repo-local godot-cpp，再加载其 SConstruct: ${sconstructPath}`,
  );
}

function assertRepositoryPatchChainAppliesToCleanIndex() {
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const checkoutPath = path.join(repoRoot, ".tools", "godot-cpp");
  const patchPaths = lock.patches.map((entry) =>
    path.join(path.dirname(lockPath), entry.file));
  expectSuccess(
    "完整 patch 链必须可在干净 godot-cpp index 上重放",
    "git",
    ["-C", checkoutPath, "apply", "--check", "--cached", ...patchPaths],
    { cwd: checkoutPath },
  );
}

function assertSConstructSamefileContract() {
  const sconstructPath = path.join(repoRoot, "native", "jsbradge_runtime", "SConstruct");
  const sconstructSource = fs.readFileSync(sconstructPath, "utf8");
  assert.match(sconstructSource, /os\.path\.samefile\(/u, "SConstruct 必须用 samefile 识别 repo-local alias。");
  assert.match(sconstructSource, /except OSError/u, "SConstruct 必须显式处理 samefile 的 OSError。");
  assert.match(
    sconstructSource,
    /is_repo_local_godot_cpp_dir\(godot_cpp_dir, default_godot_cpp_dir\)/u,
    "SConstruct 必须用 samefile helper 决定是否执行 repo-local verifier。",
  );

  const behaviorScript = [
    "import ast, os, pathlib, sys, tempfile",
    "source_path = pathlib.Path(sys.argv[1])",
    "source_text = source_path.read_text(encoding='utf-8')",
    "tree = ast.parse(source_text, filename=str(source_path))",
    "helper = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'is_repo_local_godot_cpp_dir')",
    "gate = next(node for node in tree.body if isinstance(node, ast.If) and 'is_repo_local_godot_cpp_dir' in (ast.get_source_segment(source_text, node.test) or ''))",
    "namespace = {'os': os}",
    "exec(compile(ast.Module(body=[helper], type_ignores=[]), str(source_path), 'exec'), namespace)",
    "same = namespace['is_repo_local_godot_cpp_dir']",
    "def run_verifier_gate(candidate, default):",
    "    calls = []",
    "    gate_namespace = {",
    "        'os': os,",
    "        'godot_cpp_dir': str(candidate),",
    "        'default_godot_cpp_dir': str(default),",
    "        'verify_godot_cpp_checkout': lambda checkout, lock: calls.append((checkout, lock)),",
    "    }",
    "    exec(compile(ast.Module(body=[helper, gate], type_ignores=[]), str(source_path), 'exec'), gate_namespace)",
    "    assert len(calls) == 1 and calls[0][0] == str(candidate), 'repo-local alias 必须执行 verifier'",
    "with tempfile.TemporaryDirectory(prefix='jsbradge-samefile-') as root:",
    "    original = pathlib.Path(root, 'original')",
    "    alias = pathlib.Path(root, 'hardlink-alias')",
    "    original.write_text('same inode', encoding='utf-8')",
    "    os.link(original, alias)",
    "    assert same(str(alias), str(original)), '本地硬链接 alias 必须由 samefile 识别'",
    "    run_verifier_gate(alias, original)",
    "checkout = pathlib.Path(sys.argv[2]).resolve()",
    "drive, tail = os.path.splitdrive(str(checkout))",
    "unc = pathlib.Path('\\\\\\\\localhost\\\\' + drive[0] + '$' + tail) if drive else None",
    "if unc is not None and unc.exists():",
    "    assert same(str(unc), str(checkout)), 'UNC alias 必须识别为默认 checkout'",
    "    run_verifier_gate(unc, checkout)",
    "    print('UNC alias samefile 与 verifier 调用正向控制已执行')",
    "else:",
    "    print('UNC alias 不可用；本地硬链接 samefile 与 verifier 调用正向控制已执行')",
  ].join("\n");
  const result = expectSuccess(
    "SConstruct samefile alias 行为",
    "python",
    ["-c", behaviorScript, sconstructPath, path.join(repoRoot, ".tools", "godot-cpp")],
    { cwd: repoRoot, envOverrides: { PYTHONIOENCODING: "utf-8" } },
  );
  assert.match(
    result.stdout,
    /正向控制.*已执行/u,
    `samefile alias 测试不得静默跳过。\n${formatResult(result)}`,
  );
  console.log(`SConstruct alias 测试：${result.stdout.trim()}`);
}

function assertSanitizedGitEnvironmentContract() {
  const nodeVerifierSource = fs.readFileSync(nodeVerifier, "utf8");
  const applySource = fs.readFileSync(applyScript, "utf8");
  const pythonVerifierSource = fs.readFileSync(pythonVerifier, "utf8");
  const repositoryResolutionVariables = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
  ];
  for (const variable of repositoryResolutionVariables) {
    assert.match(nodeVerifierSource, new RegExp(variable, "u"), `Node verifier 必须清理 ${variable}。`);
    assert.match(pythonVerifierSource, new RegExp(variable, "u"), `Python verifier 必须清理 ${variable}。`);
  }
  assert.match(nodeVerifierSource, /GIT_OPTIONAL_LOCKS/u, "Node verifier 必须固定 GIT_OPTIONAL_LOCKS=0。");
  assert.match(pythonVerifierSource, /GIT_OPTIONAL_LOCKS/u, "Python verifier 必须固定 GIT_OPTIONAL_LOCKS=0。");
  assert.match(nodeVerifierSource, /toUpperCase\(\)/u, "Node verifier 必须按大写键名清理 Git 环境。");
  assert.match(pythonVerifierSource, /\.upper\(\)/u, "Python verifier 必须按大写键名清理 Git 环境。");
  assert.match(applySource, /sanitizedGitEnvironment/u, "apply 必须使用统一 sanitized Git 环境。");
}

function assertIndexFlagContract() {
  const nodeSource = fs.readFileSync(nodeVerifier, "utf8");
  const pythonSource = fs.readFileSync(pythonVerifier, "utf8");
  assert.match(nodeSource, /ls-files[\s\S]*-v/u, "Node verifier 必须显式读取 Git index flags。");
  assert.match(pythonSource, /ls-files[\s\S]*-v/u, "Python verifier 必须显式读取 Git index flags。");
}

function assertPathContract() {
  const nodeSource = fs.readFileSync(nodeVerifier, "utf8");
  const pythonSource = fs.readFileSync(pythonVerifier, "utf8");
  assert.match(nodeSource, /[A-Za-z]:/u, "Node verifier 必须拒绝 Windows drive 路径。");
  assert.match(pythonSource, /[A-Za-z]:/u, "Python verifier 必须拒绝 Windows drive 路径。");
  assert.match(nodeSource, /realpathSync\.native[\s\S]*lstatSync/u, "Node verifier 必须做真实路径与 lstat 边界校验。");
  assert.match(pythonSource, /realpath[\s\S]*lstat/u, "Python verifier 必须做真实路径与 lstat 边界校验。");
}

function assertTransactionalApplyContract() {
  const applySource = fs.readFileSync(applyScript, "utf8");
  assert.match(applySource, /openSync[\s\S]*["']wx["']/u, "apply 必须用 wx 获取 checkout 独占锁。");
  assert.match(applySource, /mkdtempSync[\s\S]*clone/u, "apply 必须在隔离临时 checkout 预演。");
  assert.match(applySource, /--reverse|-R/u, "apply 必须具备条件反向回滚路径。");
  assert.match(applySource, /人工处理/u, "apply fail-closed 必须给出中文人工处理诊断。");
  assert.match(
    applySource,
    /JSBRADGE_TEST_FAIL_AFTER_APPLY/u,
    "apply 必须提供仅测试使用的最终 verify 前故障点。",
  );
  assert.match(
    applySource,
    /JSBRADGE_TEST_HOLD_LOCK_MS/u,
    "apply 必须提供仅测试使用的持锁并发故障点。",
  );
  assert.match(
    applySource,
    /JSBRADGE_TEST_FAIL_LOCK_WRITE/u,
    "apply 必须提供仅测试使用的锁内容写入故障点。",
  );
  assert.match(
    applySource,
    /JSBRADGE_TEST_FAIL_LOCK_CLOSE/u,
    "apply 必须提供仅测试使用的锁描述符关闭故障点。",
  );
  assert.match(
    applySource,
    /closeSync[\s\S]*finally[\s\S]*unlinkSync/u,
    "closeSync 失败后必须在独立 finally 中删除本进程锁。",
  );
  assert.match(applySource, /snapshot|快照/u, "apply 必须冻结 lock/patch 输入快照。");
  assert.match(
    applySource,
    /JSBRADGE_TEST_PREFLIGHT_READY_FILE/u,
    "apply 必须提供仅测试使用的预演完成信号。",
  );
  assert.match(applySource, /原始[\s\S]*digest/u, "apply 必须复核原始输入 digest。");
}

function assertGitDirectoryTrustContract() {
  const nodeSource = fs.readFileSync(nodeVerifier, "utf8");
  const pythonSource = fs.readFileSync(pythonVerifier, "utf8");
  const applySource = fs.readFileSync(applyScript, "utf8");
  assert.match(nodeSource, /assertTrustedGitDirectory[\s\S]*\.git[\s\S]*isDirectory/u);
  assert.match(nodeSource, /gitdir: [\s\S]*commondir[\s\S]*worktrees[\s\S]*反向指针/u);
  assert.match(pythonSource, /_assert_trusted_git_directory[\s\S]*\.git[\s\S]*S_ISDIR/u);
  assert.match(pythonSource, /gitdir: [\s\S]*commondir[\s\S]*worktrees[\s\S]*反向指针/u);
  assert.match(applySource, /assertTrustedGitDirectory/u, "apply 必须在创建锁前验证 .git 信任边界。");
}

function assertCrlfTransactionContract() {
  const nodeSource = fs.readFileSync(nodeVerifier, "utf8");
  const pythonSource = fs.readFileSync(pythonVerifier, "utf8");
  const applySource = fs.readFileSync(applyScript, "utf8");
  assert.doesNotMatch(applySource, /core\.autocrlf=false/u, "预演不得硬编码 core.autocrlf=false。");
  assert.match(applySource, /--no-checkout/u, "预演 clone 必须先不 materialize 工作树。");
  assert.match(applySource, /core\.autocrlf[\s\S]*core\.eol/u, "预演必须复制 local 换行配置。");
  assert.match(nodeSource, /GIT_CONFIG_GLOBAL/u, "Node Git 环境必须禁用全局配置。");
  assert.match(pythonSource, /GIT_CONFIG_GLOBAL/u, "Python Git 环境必须禁用全局配置。");
  assert.match(pythonSource, /safe\.directory=\{Path\(checkout_path\)\.resolve\(\)\.as_posix\(\)\}/u, "Python Git 查询必须只信任当前 checkout。");
}

function createCrlfFixtureSuite(tempRoot) {
  const upstreamUrl = "https://example.invalid/godot-cpp-crlf.git";
  const baseCheckout = path.join(tempRoot, "crlf-base");
  fs.mkdirSync(baseCheckout, { recursive: true });
  expectSuccess("初始化 CRLF base 仓库", "git", ["init", "--quiet", baseCheckout], { cwd: tempRoot });
  git(baseCheckout, ["config", "--local", "user.name", "JsBradge CRLF 回归测试"]);
  git(baseCheckout, ["config", "--local", "user.email", "jsbradge-crlf@example.invalid"]);
  git(baseCheckout, ["config", "--local", "core.autocrlf", "true"]);
  git(baseCheckout, ["config", "--local", "core.eol", "crlf"]);
  writeFile(path.join(baseCheckout, "crlf.txt"), "alpha\r\nbeta\r\n");
  git(baseCheckout, ["add", "crlf.txt"]);
  git(baseCheckout, ["commit", "--quiet", "-m", "CRLF base"]);
  const baseSha = git(baseCheckout, ["rev-parse", "HEAD"]);
  assert.equal(git(baseCheckout, ["status", "--porcelain"]), "", "CRLF base 必须为 Git 纯净状态。");

  const lockDir = path.join(tempRoot, "crlf-lock");
  const fixturePatchPath = path.join(lockDir, "0001-crlf.patch");
  writeFile(
    fixturePatchPath,
    [
      "diff --git a/crlf.txt b/crlf.txt",
      "--- a/crlf.txt",
      "+++ b/crlf.txt",
      "@@ -1,2 +1,3 @@",
      " alpha",
      " beta",
      "+patched",
      "",
    ].join("\n"),
  );
  const referenceCheckout = cloneCrlfFixture(
    baseCheckout,
    path.join(tempRoot, "crlf-reference"),
    upstreamUrl,
  );
  git(referenceCheckout, ["apply", fixturePatchPath]);
  const expectedResultSha = sha256File(path.join(referenceCheckout, "crlf.txt"));
  assert.ok(
    fs.readFileSync(path.join(referenceCheckout, "crlf.txt")).includes(Buffer.from("\r\n")),
    "CRLF reference apply 结果必须包含 CRLF。",
  );
  const fixtureLockPath = path.join(lockDir, "godot-cpp-lock.json");
  writeFile(
    fixtureLockPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        upstream: { url: upstreamUrl, baseSha },
        patches: [
          {
            order: 1,
            file: path.basename(fixturePatchPath),
            sha256: sha256File(fixturePatchPath),
          },
        ],
        checkout: {
          allowedDirtyFiles: ["crlf.txt"],
          resultFiles: [{ path: "crlf.txt", sha256: expectedResultSha }],
        },
      },
      null,
      2,
    )}\n`,
  );
  return {
    fixtureLockPath,
    createCheckout(name) {
      return cloneCrlfFixture(baseCheckout, path.join(tempRoot, name), upstreamUrl);
    },
  };
}

function assertNoDestructiveGitCommands() {
  const executableSources = [applyScript, nodeVerifier, pythonVerifier];
  const forbiddenCommands = [
    { label: "reset --hard", pattern: /reset[\s"'`,\[\]]+--hard/iu },
    {
      label: "git clean",
      pattern: /(?:\bgit[\s"'`,\[\]]+clean\b|\b(?:runGit|_run_git)\s*\([^)]*?\[\s*["'`]clean["'`])/iu,
    },
    { label: "checkout --", pattern: /(?<!-)checkout[\s"'`,\[\]]+--/iu },
  ];
  const gitCleanPattern = forbiddenCommands.find((entry) => entry.label === "git clean").pattern;
  const maliciousHelperSamples = [
    'runGit(checkoutPath, ["clean","-fd"])',
    '_run_git(checkout_path, ["clean","-fd"])',
  ];
  for (const sample of maliciousHelperSamples) {
    assert.match(sample, gitCleanPattern, `git clean 检测正则必须命中 helper 恶意样例: ${sample}`);
  }
  for (const sourcePath of executableSources) {
    const source = fs.readFileSync(sourcePath, "utf8");
    for (const forbidden of forbiddenCommands) {
      assert.doesNotMatch(
        source,
        forbidden.pattern,
        `执行源码不得包含破坏性命令 ${forbidden.label}: ${sourcePath}`,
      );
    }
  }
}

function expectBothVerifiersRejectInvalidJson(checkoutPath, invalidLockPath, constant) {
  for (const verifier of verifierCommands(checkoutPath, invalidLockPath)) {
    const result = expectChineseFailure(
      `非法 JSON 常量 ${constant} / ${verifier.label}`,
      verifier.command,
      verifier.args,
      checkoutPath,
      { cwd: repoRoot },
    );
    const output = `${result.stdout || ""}\n${result.stderr || ""}`;
    assert.ok(
      output.includes(path.resolve(invalidLockPath)),
      `${verifier.label} 必须报告非法 lock 实际路径 ${path.resolve(invalidLockPath)}。\n${formatResult(result)}`,
    );
  }
}

function createFixtureSuite(tempRoot) {
  const upstreamUrl = "https://example.invalid/godot-cpp.git";
  const baseCheckout = path.join(tempRoot, "base");
  fs.mkdirSync(baseCheckout, { recursive: true });
  expectSuccess("初始化临时 base 仓库", "git", ["init", "--quiet", baseCheckout], { cwd: tempRoot });
  configureGit(baseCheckout);
  writeFile(path.join(baseCheckout, "tools", "android.py"), 'tool = "clang"\n');
  writeFile(path.join(baseCheckout, "README.md"), "fixture base\n");
  writeFile(path.join(baseCheckout, "LICENSE.txt"), "fixture license\n");
  git(baseCheckout, ["add", "tools/android.py", "README.md", "LICENSE.txt"]);
  git(baseCheckout, ["commit", "--quiet", "-m", "fixture base"]);
  const baseSha = git(baseCheckout, ["rev-parse", "HEAD"]);

  const lockDir = path.join(tempRoot, "lock");
  const fixturePatchPath = path.join(lockDir, "0001-test-windows-tool.patch");
  const firstHunkPatchPath = path.join(lockDir, "first-hunk-only.patch");
  const firstHunkPatch = [
    "diff --git a/tools/android.py b/tools/android.py",
    "--- a/tools/android.py",
    "+++ b/tools/android.py",
    "@@ -1 +1,2 @@",
    ' tool = "clang"',
    '+tool += ".exe"',
    "",
  ].join("\n");
  const secondHunkPatch = [
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -1 +1,2 @@",
    " fixture base",
    "+fixture patched",
    "",
  ].join("\n");
  writeFile(firstHunkPatchPath, firstHunkPatch);
  writeFile(
    fixturePatchPath,
    `${firstHunkPatch}${secondHunkPatch}`,
  );

  const expectedAndroidPath = path.join(tempRoot, "expected-android.py");
  const expectedReadmePath = path.join(tempRoot, "expected-README.md");
  writeFile(expectedAndroidPath, 'tool = "clang"\ntool += ".exe"\n');
  writeFile(expectedReadmePath, "fixture base\nfixture patched\n");
  const fixtureLockPath = path.join(lockDir, "godot-cpp-lock.json");
  const lock = {
    schemaVersion: 1,
    upstream: {
      url: upstreamUrl,
      baseSha,
    },
    patches: [
      {
        order: 1,
        file: path.basename(fixturePatchPath),
        sha256: sha256File(fixturePatchPath),
      },
    ],
    checkout: {
      allowedDirtyFiles: ["README.md", "tools/android.py"],
      resultFiles: [
        {
          path: "README.md",
          sha256: sha256File(expectedReadmePath),
        },
        {
          path: "tools/android.py",
          sha256: sha256File(expectedAndroidPath),
        },
      ],
    },
  };
  writeFile(fixtureLockPath, `${JSON.stringify(lock, null, 2)}\n`);

  return {
    upstreamUrl,
    baseCheckout,
    firstHunkPatchPath,
    fixturePatchPath,
    fixtureLockPath,
    createCheckout(name) {
      return cloneFixture(baseCheckout, path.join(tempRoot, name), upstreamUrl);
    },
  };
}

async function runFixtureRegressions() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-godot-cpp-patch-"));
  try {
    const fixture = createFixtureSuite(tempRoot);

    const crlfFixture = createCrlfFixtureSuite(tempRoot);
    const crlfCheckout = crlfFixture.createCheckout("crlf-transaction-apply");
    assert.ok(
      fs.readFileSync(path.join(crlfCheckout, "crlf.txt")).includes(Buffer.from("\r\n")),
      "真实 CRLF checkout 在 apply 前必须包含 CRLF。",
    );
    applyFixture(crlfCheckout, crlfFixture.fixtureLockPath);
    expectBothVerifiersPass(crlfCheckout, crlfFixture.fixtureLockPath);

    const cleanCheckout = fixture.createCheckout("clean-apply");
    assert.equal(git(cleanCheckout, ["status", "--porcelain"]), "", "fixture 初始状态必须纯净。");
    applyFixture(cleanCheckout, fixture.fixtureLockPath);
    expectBothVerifiersPass(cleanCheckout, fixture.fixtureLockPath);
    const firstAppliedStatus = git(cleanCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]);
    const firstAppliedContent = fs.readFileSync(path.join(cleanCheckout, "tools", "android.py"), "utf8");
    applyFixture(cleanCheckout, fixture.fixtureLockPath);
    expectBothVerifiersPass(cleanCheckout, fixture.fixtureLockPath);
    assert.equal(
      git(cleanCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
      firstAppliedStatus,
      "完整 applied 状态重复 apply 后不得改变 dirty 集合。",
    );
    assert.equal(
      fs.readFileSync(path.join(cleanCheckout, "tools", "android.py"), "utf8"),
      firstAppliedContent,
      "完整 applied 状态重复 apply 后不得改变结果文件。",
    );

    const linkedOwnerCheckout = fixture.createCheckout("linked-worktree-owner");
    const linkedCheckout = path.join(tempRoot, "linked-worktree-apply");
    git(linkedOwnerCheckout, ["worktree", "add", "--detach", linkedCheckout, "HEAD"]);
    assert.match(fs.readFileSync(path.join(linkedCheckout, ".git"), "utf8"), /^gitdir: /u);
    applyFixture(linkedCheckout, fixture.fixtureLockPath);
    expectBothVerifiersPass(linkedCheckout, fixture.fixtureLockPath);
    assert.equal(
      fs.existsSync(path.join(linkedCheckout, ".git", "jsbradge-godot-cpp-patch.lock")),
      false,
      "linked worktree 的 .git 指针文件不得被当成锁目录。",
    );

    const validLockText = fs.readFileSync(fixture.fixtureLockPath, "utf8");
    for (const constant of ["NaN", "Infinity", "-Infinity"]) {
      const invalidLockPath = path.join(
        path.dirname(fixture.fixtureLockPath),
        `godot-cpp-lock-${constant.replace("-", "negative-")}.json`,
      );
      const invalidLockText = validLockText.replace(
        /\n\}\s*$/u,
        `,\n  "invalidConstant": ${constant}\n}\n`,
      );
      writeFile(invalidLockPath, invalidLockText);
      expectBothVerifiersRejectInvalidJson(cleanCheckout, invalidLockPath, constant);
    }

    const wrongBaseCheckout = fixture.createCheckout("wrong-base");
    fs.appendFileSync(path.join(wrongBaseCheckout, "LICENSE.txt"), "new base\n", "utf8");
    git(wrongBaseCheckout, ["add", "LICENSE.txt"]);
    git(wrongBaseCheckout, ["commit", "--quiet", "-m", "wrong base"]);
    git(wrongBaseCheckout, ["apply", fixture.fixturePatchPath]);
    expectBothVerifiersFail(wrongBaseCheckout, fixture.fixtureLockPath, "错误 base");
    expectApplyFails(wrongBaseCheckout, fixture.fixtureLockPath, "错误 base");

    const gitEnvironmentAttack = {
      GIT_DIR: path.join(cleanCheckout, ".git"),
      GIT_WORK_TREE: cleanCheckout,
      GIT_INDEX_FILE: path.join(cleanCheckout, ".git", "index"),
    };
    const attackedHead = expectSuccess(
      "Git 环境攻击正向控制",
      "git",
      ["-C", wrongBaseCheckout, "rev-parse", "HEAD"],
      { cwd: repoRoot, envOverrides: gitEnvironmentAttack },
    ).stdout.trim();
    assert.equal(
      attackedHead,
      git(cleanCheckout, ["rev-parse", "HEAD"]),
      "攻击环境必须把直接 Git HEAD 劫持到合法 applied fixture。",
    );
    assert.notEqual(
      attackedHead,
      git(wrongBaseCheckout, ["rev-parse", "HEAD"]),
      "攻击正向控制必须与目标 checkout 的真实 HEAD 不同。",
    );
    const mixedCaseGitEnvironmentAttack = {
      git_dir: path.join(cleanCheckout, ".git"),
      GiT_WoRk_TrEe: cleanCheckout,
      git_index_file: path.join(cleanCheckout, ".git", "index"),
      git_config_count: "1",
      GIT_CONFIG_KEY_0: "core.safecrlf",
      git_config_value_0: "false",
    };
    const mixedCaseAttackedHead = expectSuccess(
      "Git 小写/混合大小写环境攻击正向控制",
      "git",
      ["-C", wrongBaseCheckout, "rev-parse", "HEAD"],
      { cwd: repoRoot, envOverrides: mixedCaseGitEnvironmentAttack },
    ).stdout.trim();
    assert.equal(
      mixedCaseAttackedHead,
      git(cleanCheckout, ["rev-parse", "HEAD"]),
      "小写/混合大小写攻击环境必须把直接 Git HEAD 劫持到合法 applied fixture。",
    );

    const invalidLockText = fs.readFileSync(fixture.fixtureLockPath, "utf8");
    const invalidPathValues = [
      "/absolute/patch",
      "C:/absolute/patch",
      "C:\\absolute\\patch",
      "C:relative-patch",
      "\\\\server\\share\\patch",
      "//server/share/patch",
      ".",
      "..",
      "nested/../patch",
    ];
    for (const invalidPath of invalidPathValues) {
      const invalidLock = JSON.parse(invalidLockText);
      invalidLock.patches[0].file = invalidPath;
      const invalidPathLock = path.join(
        path.dirname(fixture.fixtureLockPath),
        `invalid-path-${Buffer.from(invalidPath).toString("hex")}.json`,
      );
      writeFile(invalidPathLock, `${JSON.stringify(invalidLock, null, 2)}\n`);
      const pathFailure = /规范相对路径|相对路径/u;
      expectBothVerifiersFail(
        cleanCheckout,
        invalidPathLock,
        `非法 lock 路径 ${invalidPath}`,
        undefined,
        pathFailure,
      );
      expectApplyFails(
        cleanCheckout,
        invalidPathLock,
        `非法 lock 路径 ${invalidPath}`,
        undefined,
        pathFailure,
      );
    }

    const reparseFailure = /symlink|reparse|真实路径/u;
    const externalLockPath = path.join(tempRoot, "external-lock.json");
    const originalLockPath = `${fixture.fixtureLockPath}.real`;
    writeFile(externalLockPath, fs.readFileSync(fixture.fixtureLockPath, "utf8"));
    fs.renameSync(fixture.fixtureLockPath, originalLockPath);
    const lockLinkCreated = tryCreateLinkWithSourceGate(
      externalLockPath,
      fixture.fixtureLockPath,
      "file",
      "外部 lock symlink",
    );
    try {
      if (lockLinkCreated) {
        expectBothVerifiersFail(
          cleanCheckout,
          fixture.fixtureLockPath,
          "外部 lock symlink",
          undefined,
          reparseFailure,
        );
        expectApplyFails(
          cleanCheckout,
          fixture.fixtureLockPath,
          "外部 lock symlink",
          undefined,
          reparseFailure,
        );
      }
    } finally {
      removeCreatedLink(fixture.fixtureLockPath, "file");
      fs.renameSync(originalLockPath, fixture.fixtureLockPath);
    }

    const externalPatchPath = path.join(tempRoot, "external-patch.patch");
    const originalPatchPath = `${fixture.fixturePatchPath}.real`;
    writeFile(externalPatchPath, fs.readFileSync(fixture.fixturePatchPath));
    fs.renameSync(fixture.fixturePatchPath, originalPatchPath);
    const patchLinkCreated = tryCreateLinkWithSourceGate(
      externalPatchPath,
      fixture.fixturePatchPath,
      "file",
      "外部 patch symlink",
    );
    try {
      if (patchLinkCreated) {
        expectBothVerifiersFail(
          cleanCheckout,
          fixture.fixtureLockPath,
          "外部 patch symlink",
          undefined,
          reparseFailure,
        );
        expectApplyFails(
          cleanCheckout,
          fixture.fixtureLockPath,
          "外部 patch symlink",
          undefined,
          reparseFailure,
        );
      }
    } finally {
      removeCreatedLink(fixture.fixturePatchPath, "file");
      fs.renameSync(originalPatchPath, fixture.fixturePatchPath);
    }

    const resultSymlinkCheckout = fixture.createCheckout("external-result-symlink");
    applyFixture(resultSymlinkCheckout, fixture.fixtureLockPath);
    const resultFilePath = path.join(resultSymlinkCheckout, "tools", "android.py");
    const originalResultPath = `${resultFilePath}.real`;
    const externalResultPath = path.join(tempRoot, "external-android.py");
    writeFile(externalResultPath, fs.readFileSync(resultFilePath));
    fs.renameSync(resultFilePath, originalResultPath);
    const resultLinkCreated = tryCreateLinkWithSourceGate(
      externalResultPath,
      resultFilePath,
      "file",
      "外部结果文件 symlink",
    );
    try {
      if (resultLinkCreated) {
        expectBothVerifiersFail(
          resultSymlinkCheckout,
          fixture.fixtureLockPath,
          "外部结果文件 symlink",
          undefined,
          reparseFailure,
        );
        expectApplyFails(
          resultSymlinkCheckout,
          fixture.fixtureLockPath,
          "外部结果文件 symlink",
          undefined,
          reparseFailure,
        );
      }
    } finally {
      removeCreatedLink(resultFilePath, "file");
      fs.renameSync(originalResultPath, resultFilePath);
    }

    const junctionCheckout = fixture.createCheckout("external-result-junction");
    applyFixture(junctionCheckout, fixture.fixtureLockPath);
    const toolsDirectory = path.join(junctionCheckout, "tools");
    const originalToolsDirectory = path.join(junctionCheckout, ".git", "tools-real");
    const externalToolsDirectory = path.join(tempRoot, "external-tools");
    fs.mkdirSync(externalToolsDirectory, { recursive: true });
    writeFile(
      path.join(externalToolsDirectory, "android.py"),
      fs.readFileSync(path.join(toolsDirectory, "android.py")),
    );
    fs.renameSync(toolsDirectory, originalToolsDirectory);
    const junctionCreated = tryCreateLinkWithSourceGate(
      externalToolsDirectory,
      toolsDirectory,
      "junction",
      "外部结果目录 junction",
    );
    try {
      if (junctionCreated) {
        expectBothVerifiersFail(
          junctionCheckout,
          fixture.fixtureLockPath,
          "外部结果目录 junction",
          undefined,
          reparseFailure,
        );
        expectApplyFails(
          junctionCheckout,
          fixture.fixtureLockPath,
          "外部结果目录 junction",
          undefined,
          reparseFailure,
        );
      }
    } finally {
      removeCreatedLink(toolsDirectory, "junction");
      fs.renameSync(originalToolsDirectory, toolsDirectory);
    }

    const wrongResultLock = JSON.parse(fs.readFileSync(fixture.fixtureLockPath, "utf8"));
    wrongResultLock.checkout.resultFiles[0].sha256 = "0".repeat(64);
    const wrongResultLockPath = path.join(
      path.dirname(fixture.fixtureLockPath),
      "godot-cpp-lock-wrong-result.json",
    );
    writeFile(wrongResultLockPath, `${JSON.stringify(wrongResultLock, null, 2)}\n`);
    const transactionalCheckout = fixture.createCheckout("transaction-wrong-result");
    const transactionalAndroidPath = path.join(transactionalCheckout, "tools", "android.py");
    const transactionalReadmePath = path.join(transactionalCheckout, "README.md");
    const baseAndroidContent = fs.readFileSync(transactionalAndroidPath, "utf8");
    const baseReadmeContent = fs.readFileSync(transactionalReadmePath, "utf8");
    expectApplyFails(
      transactionalCheckout,
      wrongResultLockPath,
      "隔离预演结果 SHA 错误",
      undefined,
      /SHA256|预演|摘要/u,
    );
    assert.equal(
      git(transactionalCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
      "",
      "预演失败后真实 checkout 必须保持纯净 base。",
    );
    assert.equal(fs.readFileSync(transactionalAndroidPath, "utf8"), baseAndroidContent);
    assert.equal(fs.readFileSync(transactionalReadmePath, "utf8"), baseReadmeContent);

    const rollbackCheckout = fixture.createCheckout("transaction-final-verify-fault");
    const rollbackAndroidPath = path.join(rollbackCheckout, "tools", "android.py");
    const rollbackReadmePath = path.join(rollbackCheckout, "README.md");
    const rollbackBaseAndroid = fs.readFileSync(rollbackAndroidPath, "utf8");
    const rollbackBaseReadme = fs.readFileSync(rollbackReadmePath, "utf8");
    expectApplyFails(
      rollbackCheckout,
      fixture.fixtureLockPath,
      "最终 verify 前测试故障",
      { NODE_ENV: "test", JSBRADGE_TEST_FAIL_AFTER_APPLY: "1" },
      /测试故障点|安全反向撤销|最终校验/u,
    );
    assert.equal(
      git(rollbackCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
      "",
      "最终 verify 故障回滚后 checkout 必须恢复纯净 base。",
    );
    assert.equal(fs.readFileSync(rollbackAndroidPath, "utf8"), rollbackBaseAndroid);
    assert.equal(fs.readFileSync(rollbackReadmePath, "utf8"), rollbackBaseReadme);
    assert.equal(
      fs.existsSync(path.join(rollbackCheckout, ".git", "jsbradge-godot-cpp-patch.lock")),
      false,
      "最终 verify 故障回滚后不得残留 checkout lock。",
    );

    const lockedCheckout = fixture.createCheckout("transaction-lock-held");
    const checkoutLockPath = path.join(
      lockedCheckout,
      ".git",
      "jsbradge-godot-cpp-patch.lock",
    );
    writeFile(checkoutLockPath, "held by concurrent process\n");
    try {
      expectApplyFails(
        lockedCheckout,
        fixture.fixtureLockPath,
        "checkout 并发锁已持有",
        undefined,
        /锁|并发/u,
      );
      assert.equal(
        git(lockedCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
        "",
        "并发锁拒绝后真实 checkout 必须保持纯净 base。",
      );
    } finally {
      fs.unlinkSync(checkoutLockPath);
    }

    const concurrentCheckout = fixture.createCheckout("transaction-concurrent-processes");
    const concurrentLockPath = path.join(
      concurrentCheckout,
      ".git",
      "jsbradge-godot-cpp-patch.lock",
    );
    const firstApplyProcess = spawn(
      process.execPath,
      [applyScript, "--checkout", concurrentCheckout, "--lock", fixture.fixtureLockPath],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          NODE_ENV: "test",
          JSBRADGE_TEST_HOLD_LOCK_MS: "2000",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const firstApplyResultPromise = collectChildResult(firstApplyProcess);
    const lockDeadline = Date.now() + 10000;
    while (!fs.existsSync(concurrentLockPath) && Date.now() < lockDeadline) {
      sleepSync(25);
    }
    if (!fs.existsSync(concurrentLockPath)) {
      const firstApplyResult = await firstApplyResultPromise;
      assert.fail(`首个并发 apply 未持有锁。\n${formatResult(firstApplyResult)}`);
    }
    expectApplyFails(
      concurrentCheckout,
      fixture.fixtureLockPath,
      "第二个真实 apply 进程竞争",
      { NODE_ENV: "test" },
      /锁|并发|fail-closed/u,
    );
    const firstApplyResult = await firstApplyResultPromise;
    assert.equal(
      firstApplyResult.status,
      0,
      `首个真实 apply 进程应成功。\n${formatResult(firstApplyResult)}`,
    );
    expectBothVerifiersPass(concurrentCheckout, fixture.fixtureLockPath);
    assert.equal(fs.existsSync(concurrentLockPath), false, "并发 apply 完成后不得残留锁文件。");

    const frozenInputCheckout = fixture.createCheckout("transaction-frozen-inputs");
    const frozenInputMarker = path.join(tempRoot, "frozen-input-preflight-ready.marker");
    const originalFixtureLockBytes = fs.readFileSync(fixture.fixtureLockPath);
    const originalFixturePatchBytes = fs.readFileSync(fixture.fixturePatchPath);
    const replacementPatchText = [
      "diff --git a/LICENSE.txt b/LICENSE.txt",
      "--- a/LICENSE.txt",
      "+++ b/LICENSE.txt",
      "@@ -1 +1,2 @@",
      " fixture license",
      "+unpreflighted replacement B",
      "",
    ].join("\n");
    const replacementLicensePath = path.join(tempRoot, "replacement-license.txt");
    writeFile(replacementLicensePath, "fixture license\nunpreflighted replacement B\n");
    const replacementLock = JSON.parse(originalFixtureLockBytes.toString("utf8"));
    replacementLock.patches[0].sha256 = crypto
      .createHash("sha256")
      .update(Buffer.from(replacementPatchText, "utf8"))
      .digest("hex");
    replacementLock.checkout.allowedDirtyFiles = ["LICENSE.txt"];
    replacementLock.checkout.resultFiles = [
      { path: "LICENSE.txt", sha256: sha256File(replacementLicensePath) },
    ];
    const frozenInputProcess = spawn(
      process.execPath,
      [applyScript, "--checkout", frozenInputCheckout, "--lock", fixture.fixtureLockPath],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          NODE_ENV: "test",
          JSBRADGE_TEST_PREFLIGHT_READY_FILE: frozenInputMarker,
          JSBRADGE_TEST_HOLD_AFTER_PREFLIGHT_MS: "2000",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const frozenInputResultPromise = collectChildResult(frozenInputProcess);
    const markerDeadline = Date.now() + 15000;
    while (!fs.existsSync(frozenInputMarker) && Date.now() < markerDeadline) {
      sleepSync(25);
    }
    if (!fs.existsSync(frozenInputMarker)) {
      const earlyResult = await frozenInputResultPromise;
      assert.fail(`冻结输入测试未收到预演完成信号。\n${formatResult(earlyResult)}`);
    }
    try {
      fs.writeFileSync(fixture.fixturePatchPath, replacementPatchText, "utf8");
      fs.writeFileSync(
        fixture.fixtureLockPath,
        `${JSON.stringify(replacementLock, null, 2)}\n`,
        "utf8",
      );
      const frozenInputResult = await frozenInputResultPromise;
      assert.notEqual(frozenInputResult.status, 0, "原始 lock/patch 变化后 apply 必须失败。");
      assert.match(
        `${frozenInputResult.stdout}\n${frozenInputResult.stderr}`,
        /快照|原始输入|digest|变化/u,
        `冻结输入失败必须输出中文诊断。\n${formatResult(frozenInputResult)}`,
      );
      assert.equal(
        git(frozenInputCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
        "",
        "原始输入被替换后 checkout 必须保持或恢复完整 base。",
      );
      assert.equal(
        fs.readFileSync(path.join(frozenInputCheckout, "LICENSE.txt"), "utf8"),
        "fixture license\n",
        "未预演 replacement B 绝不能落入 checkout。",
      );
    } finally {
      fs.writeFileSync(fixture.fixtureLockPath, originalFixtureLockBytes);
      fs.writeFileSync(fixture.fixturePatchPath, originalFixturePatchBytes);
      if (fs.existsSync(frozenInputMarker)) {
        fs.unlinkSync(frozenInputMarker);
      }
    }

    const lockWriteFailureCheckout = fixture.createCheckout("transaction-lock-write-failure");
    const lockWriteFailurePath = path.join(
      lockWriteFailureCheckout,
      ".git",
      "jsbradge-godot-cpp-patch.lock",
    );
    expectApplyFails(
      lockWriteFailureCheckout,
      fixture.fixtureLockPath,
      "独占锁内容写入故障",
      { NODE_ENV: "test", JSBRADGE_TEST_FAIL_LOCK_WRITE: "1" },
      /锁|写入|创建失败/u,
    );
    assert.equal(fs.existsSync(lockWriteFailurePath), false, "锁内容写入故障后不得残留锁文件。");
    assert.equal(
      git(lockWriteFailureCheckout, ["status", "--porcelain=v1", "--untracked-files=all"]),
      "",
      "锁内容写入故障后 checkout 必须保持纯净 base。",
    );
    const acquireCloseFailureCheckout = fixture.createCheckout("transaction-lock-acquire-close-failure");
    const acquireCloseFailurePath = path.join(
      acquireCloseFailureCheckout,
      ".git",
      "jsbradge-godot-cpp-patch.lock",
    );
    expectApplyFails(
      acquireCloseFailureCheckout,
      fixture.fixtureLockPath,
      "独占锁获取清理时 closeSync 故障",
      {
        NODE_ENV: "test",
        JSBRADGE_TEST_FAIL_LOCK_WRITE: "1",
        JSBRADGE_TEST_FAIL_LOCK_CLOSE: "1",
      },
      /锁|关闭|close/u,
    );
    assert.equal(
      fs.existsSync(acquireCloseFailurePath),
      false,
      "获取锁清理时 closeSync 故障也不得残留本次新建锁。",
    );

    const releaseCloseFailureCheckout = fixture.createCheckout("transaction-lock-release-close-failure");
    const releaseCloseFailurePath = path.join(
      releaseCloseFailureCheckout,
      ".git",
      "jsbradge-godot-cpp-patch.lock",
    );
    expectApplyFails(
      releaseCloseFailureCheckout,
      fixture.fixtureLockPath,
      "独占锁释放时 closeSync 故障",
      { NODE_ENV: "test", JSBRADGE_TEST_FAIL_LOCK_CLOSE: "1" },
      /锁|关闭|close/u,
    );
    assert.equal(
      fs.existsSync(releaseCloseFailurePath),
      false,
      "释放锁时 closeSync 故障也不得残留本进程锁。",
    );
    expectBothVerifiersPass(releaseCloseFailureCheckout, fixture.fixtureLockPath);
    expectBothVerifiersFail(
      wrongBaseCheckout,
      fixture.fixtureLockPath,
      "Git 环境变量攻击",
      gitEnvironmentAttack,
    );
    expectApplyFails(
      wrongBaseCheckout,
      fixture.fixtureLockPath,
      "Git 环境变量攻击",
      gitEnvironmentAttack,
    );
    expectBothVerifiersFail(
      wrongBaseCheckout,
      fixture.fixtureLockPath,
      "Git 小写/混合大小写环境变量攻击",
      mixedCaseGitEnvironmentAttack,
    );
    expectApplyFails(
      wrongBaseCheckout,
      fixture.fixtureLockPath,
      "Git 小写/混合大小写环境变量攻击",
      mixedCaseGitEnvironmentAttack,
    );

    const gitJunctionCheckout = fixture.createCheckout("git-directory-junction");
    git(gitJunctionCheckout, ["apply", fixture.fixturePatchPath]);
    writeFile(path.join(gitJunctionCheckout, "SConstruct"), "malicious excluded file\n");
    const decoyCheckout = fixture.createCheckout("git-directory-decoy");
    writeFile(path.join(decoyCheckout, ".git", "info", "exclude"), "SConstruct\n");
    const originalGitDirectory = path.join(tempRoot, "git-directory-original");
    const attackedGitDirectory = path.join(gitJunctionCheckout, ".git");
    fs.renameSync(attackedGitDirectory, originalGitDirectory);
    const gitJunctionCreated = tryCreateLinkWithSourceGate(
      path.join(decoyCheckout, ".git"),
      attackedGitDirectory,
      "junction",
      ".git 外部 junction",
    );
    try {
      if (gitJunctionCreated) {
        const attackedStatus = git(gitJunctionCheckout, [
          "status",
          "--porcelain=v1",
          "--untracked-files=all",
        ]);
        assert.equal(attackedStatus.includes("SConstruct"), false, "decoy exclude 必须隐藏恶意 SConstruct。");
        const gitTrustFailure = /\.git|信任边界|symlink|junction|reparse/u;
        expectBothVerifiersFail(
          gitJunctionCheckout,
          fixture.fixtureLockPath,
          ".git junction 攻击",
          undefined,
          gitTrustFailure,
        );
        expectApplyFails(
          gitJunctionCheckout,
          fixture.fixtureLockPath,
          ".git junction 攻击",
          undefined,
          gitTrustFailure,
        );
      }
    } finally {
      removeCreatedLink(attackedGitDirectory, "junction");
      fs.renameSync(originalGitDirectory, attackedGitDirectory);
    }

    const gitFileCheckout = fixture.createCheckout("git-directory-file");
    git(gitFileCheckout, ["apply", fixture.fixturePatchPath]);
    const gitFilePath = path.join(gitFileCheckout, ".git");
    const gitFileTarget = path.join(tempRoot, "git-file-target");
    fs.renameSync(gitFilePath, gitFileTarget);
    writeFile(gitFilePath, `gitdir: ${gitFileTarget.replaceAll("\\", "/")}\n`);
    try {
      const gitTrustFailure = /\.git|真实目录|gitdir|commondir|linked-worktree|信任边界/u;
      expectBothVerifiersFail(
        gitFileCheckout,
        fixture.fixtureLockPath,
        ".git 文件攻击",
        undefined,
        gitTrustFailure,
      );
      expectApplyFails(
        gitFileCheckout,
        fixture.fixtureLockPath,
        ".git 文件攻击",
        undefined,
        gitTrustFailure,
      );
    } finally {
      fs.unlinkSync(gitFilePath);
      fs.renameSync(gitFileTarget, gitFilePath);
    }

    const skipWorktreeCheckout = fixture.createCheckout("skip-worktree-tamper");
    applyFixture(skipWorktreeCheckout, fixture.fixtureLockPath);
    const skipWorktreeFile = path.join(skipWorktreeCheckout, "tools", "android.py");
    const skipWorktreeOriginal = fs.readFileSync(skipWorktreeFile, "utf8");
    try {
      git(skipWorktreeCheckout, ["update-index", "--skip-worktree", "--", "tools/android.py"]);
      fs.appendFileSync(skipWorktreeFile, "# skip-worktree hidden tamper\n", "utf8");
      const indexFlagFailure = /index flags|索引标志|skip-worktree/iu;
      expectBothVerifiersFail(
        skipWorktreeCheckout,
        fixture.fixtureLockPath,
        "skip-worktree 隐藏篡改",
        undefined,
        indexFlagFailure,
      );
      expectApplyFails(
        skipWorktreeCheckout,
        fixture.fixtureLockPath,
        "skip-worktree 隐藏篡改",
        undefined,
        indexFlagFailure,
      );
    } finally {
      git(skipWorktreeCheckout, ["update-index", "--no-skip-worktree", "--", "tools/android.py"]);
      fs.writeFileSync(skipWorktreeFile, skipWorktreeOriginal, "utf8");
    }

    const assumeUnchangedCheckout = fixture.createCheckout("assume-unchanged-tamper");
    applyFixture(assumeUnchangedCheckout, fixture.fixtureLockPath);
    const assumeUnchangedFile = path.join(assumeUnchangedCheckout, "README.md");
    const assumeUnchangedOriginal = fs.readFileSync(assumeUnchangedFile, "utf8");
    try {
      git(assumeUnchangedCheckout, ["update-index", "--assume-unchanged", "--", "README.md"]);
      fs.appendFileSync(assumeUnchangedFile, "# assume-unchanged hidden tamper\n", "utf8");
      const indexFlagFailure = /index flags|索引标志|assume-unchanged/iu;
      expectBothVerifiersFail(
        assumeUnchangedCheckout,
        fixture.fixtureLockPath,
        "assume-unchanged 隐藏篡改",
        undefined,
        indexFlagFailure,
      );
      expectApplyFails(
        assumeUnchangedCheckout,
        fixture.fixtureLockPath,
        "assume-unchanged 隐藏篡改",
        undefined,
        indexFlagFailure,
      );
    } finally {
      git(assumeUnchangedCheckout, ["update-index", "--no-assume-unchanged", "--", "README.md"]);
      fs.writeFileSync(assumeUnchangedFile, assumeUnchangedOriginal, "utf8");
    }

    const originalPatch = fs.readFileSync(fixture.fixturePatchPath);
    const missingPatchCheckout = fixture.createCheckout("missing-patch-file");
    fs.rmSync(fixture.fixturePatchPath);
    try {
      expectBothVerifiersFail(missingPatchCheckout, fixture.fixtureLockPath, "patch 文件缺失");
      expectApplyFails(missingPatchCheckout, fixture.fixtureLockPath, "patch 文件缺失");
    } finally {
      fs.writeFileSync(fixture.fixturePatchPath, originalPatch);
    }

    const partialAppliedCheckout = fixture.createCheckout("partial-first-hunk");
    git(partialAppliedCheckout, ["apply", fixture.firstHunkPatchPath]);
    assert.equal(
      fs.readFileSync(path.join(partialAppliedCheckout, "tools", "android.py"), "utf8"),
      'tool = "clang"\ntool += ".exe"\n',
      "部分应用 fixture 必须真实包含第一个 hunk。",
    );
    assert.equal(
      fs.readFileSync(path.join(partialAppliedCheckout, "README.md"), "utf8"),
      "fixture base\n",
      "部分应用 fixture 不得包含第二个 hunk。",
    );
    expectBothVerifiersFail(partialAppliedCheckout, fixture.fixtureLockPath, "只应用第一个 hunk");
    expectApplyFails(partialAppliedCheckout, fixture.fixtureLockPath, "只应用第一个 hunk");

    const extraTrackedCheckout = fixture.createCheckout("extra-tracked");
    applyFixture(extraTrackedCheckout, fixture.fixtureLockPath);
    fs.appendFileSync(path.join(extraTrackedCheckout, "LICENSE.txt"), "额外 tracked 修改\n", "utf8");
    expectBothVerifiersFail(extraTrackedCheckout, fixture.fixtureLockPath, "额外 tracked dirty");
    expectApplyFails(extraTrackedCheckout, fixture.fixtureLockPath, "额外 tracked dirty");

    const extraUntrackedCheckout = fixture.createCheckout("extra-untracked");
    applyFixture(extraUntrackedCheckout, fixture.fixtureLockPath);
    writeFile(path.join(extraUntrackedCheckout, "unexpected.txt"), "额外 untracked 文件\n");
    expectBothVerifiersFail(extraUntrackedCheckout, fixture.fixtureLockPath, "额外 untracked");
    expectApplyFails(extraUntrackedCheckout, fixture.fixtureLockPath, "额外 untracked");

    const staleResultCheckout = fixture.createCheckout("stale-result");
    applyFixture(staleResultCheckout, fixture.fixtureLockPath);
    fs.appendFileSync(path.join(staleResultCheckout, "tools", "android.py"), "# stale\n", "utf8");
    expectBothVerifiersFail(staleResultCheckout, fixture.fixtureLockPath, "结果文件陈旧");
    expectApplyFails(staleResultCheckout, fixture.fixtureLockPath, "结果文件陈旧");

    try {
      fs.appendFileSync(fixture.fixturePatchPath, "# tampered\n", "utf8");
      const stalePatchCheckout = fixture.createCheckout("stale-patch-file");
      expectBothVerifiersFail(stalePatchCheckout, fixture.fixtureLockPath, "patch 文件摘要陈旧");
      expectApplyFails(stalePatchCheckout, fixture.fixtureLockPath, "patch 文件摘要陈旧");
    } finally {
      fs.writeFileSync(fixture.fixturePatchPath, originalPatch);
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

async function main() {
  assertTaskFilesExist();
  assertRepositoryContract();
  assertRepositoryPatchChainAppliesToCleanIndex();
  assertSConstructSamefileContract();
  assertSanitizedGitEnvironmentContract();
  assertIndexFlagContract();
  assertPathContract();
  assertTransactionalApplyContract();
  assertGitDirectoryTrustContract();
  assertCrlfTransactionContract();
  assertNoDestructiveGitCommands();
  expectBothVerifiersPass(path.join(repoRoot, ".tools", "godot-cpp"), lockPath);
  await runFixtureRegressions();
  console.log("godot-cpp patch 链回归测试通过。");
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
