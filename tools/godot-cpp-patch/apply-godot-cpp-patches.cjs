const fs = require("node:fs");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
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
  readCheckoutState,
  runGit,
  runGitCommand,
  sanitizedGitEnvironment,
  verifyGodotCppCheckout,
} = require("./verify-godot-cpp-checkout.cjs");

function display(value) {
  return JSON.stringify(value, null, 2);
}

const CHECKOUT_LOCK_NAME = "godottsx-godot-cpp-patch.lock";

function runGitApply(checkoutPath, patchPaths, options = {}) {
  const action = options.reverse ? "反向撤销" : options.checkOnly ? "预检" : "应用";
  const args = ["-C", checkoutPath, "apply"];
  if (options.reverse) {
    args.push("--reverse");
  }
  if (options.checkOnly) {
    args.push("--check");
  }
  args.push(...patchPaths);
  const result = spawnSync("git", args, {
    encoding: "utf8",
    env: sanitizedGitEnvironment(),
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const stderr = result.stderr || result.error?.message || "<空>";
    throw new Error(
      `git apply ${action}失败。实际路径: ${checkoutPath}；期望退出码: 0；实际退出码: ${String(result.status)}；实际错误: ${stderr.trim()}`,
    );
  }
}

function checkoutLockPath(checkoutPath) {
  const gitDirectory = assertTrustedGitDirectory(checkoutPath);
  return path.join(gitDirectory, CHECKOUT_LOCK_NAME);
}

function closeCheckoutLockDescriptor(descriptor) {
  if (
    process.env.NODE_ENV === "test" &&
    process.env.GODOTTSX_TEST_FAIL_LOCK_CLOSE === "1"
  ) {
    throw new Error("仅测试使用的独占锁描述符 closeSync 故障点已触发。");
  }
  fs.closeSync(descriptor);
}

function closeAndUnlinkOwnedLock(descriptor, lockPath) {
  let closeError;
  let unlinkError;
  try {
    closeCheckoutLockDescriptor(descriptor);
  } catch (error) {
    closeError = error;
  } finally {
    try {
      fs.unlinkSync(lockPath);
    } catch (error) {
      unlinkError = error;
    }
  }
  if (closeError || unlinkError) {
    throw new Error(
      `checkout 独占锁关闭或删除失败。实际路径: ${lockPath}；期望: 关闭描述符并删除本进程锁；关闭错误: ${closeError?.message || "<无>"}；删除错误: ${unlinkError?.message || "<无>"}`,
    );
  }
}

function acquireCheckoutLock(checkoutPath) {
  const lockPath = checkoutLockPath(checkoutPath);
  let descriptor;
  let createdLockFile = false;
  try {
    descriptor = fs.openSync(lockPath, "wx");
    createdLockFile = true;
    if (
      process.env.NODE_ENV === "test" &&
      process.env.GODOTTSX_TEST_FAIL_LOCK_WRITE === "1"
    ) {
      throw new Error("仅测试使用的独占锁内容写入故障点已触发。");
    }
    fs.writeFileSync(
      descriptor,
      `${JSON.stringify({ pid: process.pid, checkoutPath, createdAt: new Date().toISOString() })}\n`,
      "utf8",
    );
  } catch (error) {
    let cleanupError;
    if (createdLockFile) {
      try {
        closeAndUnlinkOwnedLock(descriptor, lockPath);
      } catch (caughtCleanupError) {
        cleanupError = caughtCleanupError;
      }
    }
    if (cleanupError) {
      throw new Error(
        `checkout 独占锁写入失败且清理过程报告错误。实际路径: ${lockPath}；期望: 删除本次新建锁；实际错误: ${error.message}；清理错误: ${cleanupError.message}`,
      );
    }
    if (error.code === "EEXIST") {
      throw new Error(
        `checkout 独占锁已被持有。实际路径: ${lockPath}；期望: 无并发 patch 操作；实际: 锁文件已存在，请人工确认持有者`,
      );
    }
    throw new Error(
      `checkout 独占锁创建失败。实际路径: ${lockPath}；期望: 可创建 wx 锁；实际错误: ${error.message}`,
    );
  }
  return {
    path: lockPath,
    release() {
      closeAndUnlinkOwnedLock(descriptor, lockPath);
    },
  };
}

function resolveCanonicalTmpDir() {
  return fs.realpathSync.native(path.resolve(os.tmpdir()));
}

function removeTemporaryCheckout(temporaryRoot) {
  const resolvedRoot = path.resolve(temporaryRoot);
  const temporaryBase = resolveCanonicalTmpDir();
  const relative = path.relative(temporaryBase, resolvedRoot);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(
      `临时 checkout 清理被拒绝。期望根目录: ${temporaryBase}；实际路径: ${resolvedRoot}`,
    );
  }
  fs.rmSync(resolvedRoot, { recursive: true, force: true });
}

function sha256Bytes(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function createFrozenInputSnapshot(lockPath) {
  const absoluteLockPath = path.resolve(lockPath);
  assertSafePath(path.parse(absoluteLockPath).root, absoluteLockPath, "原始 lock 文件");
  const lockBytes = fs.readFileSync(absoluteLockPath);
  const originalLock = readAndValidateLock(absoluteLockPath, lockBytes);
  const capturedPatches = readAndVerifyPatchFiles(originalLock);
  const snapshotRoot = fs.mkdtempSync(
    path.join(resolveCanonicalTmpDir(), "godottsx-godot-cpp-input-snapshot-"),
  );
  const snapshotLockPath = path.join(snapshotRoot, "inputs", path.basename(absoluteLockPath));
  try {
    fs.mkdirSync(path.dirname(snapshotLockPath), { recursive: true });
    fs.writeFileSync(snapshotLockPath, lockBytes);
    for (const captured of capturedPatches) {
      const snapshotPatchPath = path.resolve(
        path.dirname(snapshotLockPath),
        ...captured.patch.file.split("/"),
      );
      fs.mkdirSync(path.dirname(snapshotPatchPath), { recursive: true });
      fs.writeFileSync(snapshotPatchPath, captured.bytes);
    }
    const snapshotLock = readAndValidateLock(snapshotLockPath);
    readAndVerifyPatchFiles(snapshotLock);
    return {
      rootPath: snapshotRoot,
      lockPath: snapshotLockPath,
      lock: snapshotLock,
      patchPaths: snapshotLock.patches.map((entry) => entry.absolutePath),
      originalInputs: [
        {
          label: "lock",
          path: absoluteLockPath,
          allowedRoot: path.parse(absoluteLockPath).root,
          sha256: sha256Bytes(lockBytes),
        },
        ...capturedPatches.map((captured) => ({
          label: `patch order=${captured.patch.order}`,
          path: captured.patch.absolutePath,
          allowedRoot: originalLock.lockDirectory,
          sha256: captured.sha256,
        })),
      ],
    };
  } catch (error) {
    removeTemporaryCheckout(snapshotRoot);
    throw error;
  }
}

function assertOriginalInputsUnchanged(snapshot, phase) {
  for (const input of snapshot.originalInputs) {
    assertSafePath(input.allowedRoot, input.path, `原始输入 ${input.label}`);
    const actualDigest = sha256Bytes(fs.readFileSync(input.path));
    if (actualDigest !== input.sha256) {
      throw new Error(
        `原始 lock/patch 输入在${phase}发生变化。实际路径: ${input.path}；期望 digest: ${input.sha256}；实际 digest: ${actualDigest}；本次操作只使用冻结快照`,
      );
    }
  }
}

function rehearsePatchChain(checkoutPath, lockPath, lock, lineEndingConfig) {
  const temporaryRoot = fs.mkdtempSync(
    path.join(resolveCanonicalTmpDir(), "godottsx-godot-cpp-preflight-"),
  );
  const temporaryCheckout = path.join(temporaryRoot, "checkout");
  try {
    runGitCommand(
      ["clone", "--quiet", "--no-hardlinks", "--no-checkout", checkoutPath, temporaryCheckout],
      { cwd: temporaryRoot, diagnosticPath: checkoutPath },
    );
    runGit(temporaryCheckout, ["config", "--local", "core.autocrlf", lineEndingConfig.autocrlf]);
    runGit(temporaryCheckout, ["config", "--local", "core.eol", lineEndingConfig.eol]);
    runGit(temporaryCheckout, ["read-tree", "HEAD"]);
    runGit(temporaryCheckout, ["checkout-index", "--all", "--force"]);
    runGit(temporaryCheckout, ["remote", "set-url", "origin", lock.upstream.url]);
    assertCleanBaseState(lock, readCheckoutState(temporaryCheckout));
    const patchPaths = lock.patches.map((entry) => entry.absolutePath);
    runGitApply(temporaryCheckout, patchPaths, { checkOnly: true });
    runGitApply(temporaryCheckout, patchPaths);
    verifyGodotCppCheckout({ checkoutPath: temporaryCheckout, lockPath });
  } catch (error) {
    throw new Error(
      `隔离临时 checkout 预演失败。实际路径: ${temporaryCheckout}；期望: 完整 patch 链与 lock 摘要一致；实际错误: ${error.message}`,
    );
  } finally {
    removeTemporaryCheckout(temporaryRoot);
  }
}

function rollbackAppliedPatchIfExact(checkoutPath, lock, patchPaths, finalError) {
  try {
    const currentState = readCheckoutState(checkoutPath);
    assertRepositoryIdentity(lock, currentState);
    assertAppliedState(lock, currentState);
    runGitApply(checkoutPath, patchPaths, { checkOnly: true, reverse: true });
    runGitApply(checkoutPath, patchPaths, { reverse: true });
    assertCleanBaseState(lock, readCheckoutState(checkoutPath));
  } catch (rollbackError) {
    throw new Error(
      `最终校验失败且无法证明工作树精确等于本次完整 applied digest，已 fail-closed 保留现场。请人工处理。最终错误: ${finalError.message}；回滚判断错误: ${rollbackError.message}`,
    );
  }
  throw new Error(
    `最终校验失败，确认工作树精确等于本次完整 applied digest 后已安全反向撤销。实际路径: ${checkoutPath}；实际错误: ${finalError.message}`,
  );
}

function signalPreflightCompleteForTest() {
  if (process.env.NODE_ENV !== "test" || !process.env.GODOTTSX_TEST_PREFLIGHT_READY_FILE) {
    return;
  }
  const markerPath = path.resolve(process.env.GODOTTSX_TEST_PREFLIGHT_READY_FILE);
  fs.writeFileSync(markerPath, `${process.pid}\n`, "utf8");
  const milliseconds = Number(process.env.GODOTTSX_TEST_HOLD_AFTER_PREFLIGHT_MS || "0");
  if (!Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 10000) {
    throw new Error(
      `仅测试使用的预演后等待时长无效。期望: 0..10000 毫秒整数；实际: ${process.env.GODOTTSX_TEST_HOLD_AFTER_PREFLIGHT_MS}`,
    );
  }
  if (milliseconds > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
  }
}

function triggerTestFailureAfterApply() {
  if (
    process.env.NODE_ENV === "test" &&
    process.env.GODOTTSX_TEST_FAIL_AFTER_APPLY === "1"
  ) {
    throw new Error("仅测试使用的最终 verify 前故障点已触发。");
  }
}

function holdCheckoutLockForTest() {
  if (process.env.NODE_ENV !== "test" || !process.env.GODOTTSX_TEST_HOLD_LOCK_MS) {
    return;
  }
  const milliseconds = Number(process.env.GODOTTSX_TEST_HOLD_LOCK_MS);
  if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 10000) {
    throw new Error(
      `仅测试使用的持锁时长无效。期望: 1..10000 毫秒整数；实际: ${process.env.GODOTTSX_TEST_HOLD_LOCK_MS}`,
    );
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function applyGodotCppPatches(options = {}) {
  const checkoutPath = path.resolve(options.checkoutPath || defaultCheckoutPath);
  const lockPath = path.resolve(options.lockPath || defaultLockPath);
  let checkoutLock;
  let frozenInputs;
  try {
    checkoutLock = acquireCheckoutLock(checkoutPath);
    holdCheckoutLockForTest();
    try {
      frozenInputs = createFrozenInputSnapshot(lockPath);
      const { lock, patchPaths } = frozenInputs;
      let appliedStateError;
      try {
        const verified = verifyGodotCppCheckout({ checkoutPath, lockPath: frozenInputs.lockPath });
        assertOriginalInputsUnchanged(frozenInputs, "成功返回前");
        return { action: "already-applied", ...verified };
      } catch (error) {
        appliedStateError = error;
      }
      const state = readCheckoutState(checkoutPath);
      try {
        assertCleanBaseState(lock, state);
      } catch (baseStateError) {
        throw new Error(
          `checkout 既不是纯净 base，也不是完整 applied 状态。完整 applied 校验错误: ${appliedStateError.message}；纯净 base 校验错误: ${baseStateError.message}`,
        );
      }
      rehearsePatchChain(checkoutPath, frozenInputs.lockPath, lock, state.lineEndingConfig);
      signalPreflightCompleteForTest();
      assertOriginalInputsUnchanged(frozenInputs, "真实 apply 前");
      const stateBeforeApply = readCheckoutState(checkoutPath);
      assertCleanBaseState(lock, stateBeforeApply);
      if (display(stateBeforeApply.lineEndingConfig) !== display(state.lineEndingConfig)) {
        throw new Error(
          `Git local 换行配置在预演期间发生变化。期望: ${display(state.lineEndingConfig)}；实际: ${display(stateBeforeApply.lineEndingConfig)}`,
        );
      }
      runGitApply(checkoutPath, patchPaths, { checkOnly: true });
      let realApplyCompleted = false;
      try {
        runGitApply(checkoutPath, patchPaths);
        realApplyCompleted = true;
        assertOriginalInputsUnchanged(frozenInputs, "真实 apply 后");
        triggerTestFailureAfterApply();
        const verified = verifyGodotCppCheckout({
          checkoutPath,
          lockPath: frozenInputs.lockPath,
        });
        assertOriginalInputsUnchanged(frozenInputs, "成功返回前");
        return { action: "applied", ...verified };
      } catch (finalError) {
        if (realApplyCompleted) {
          rollbackAppliedPatchIfExact(checkoutPath, lock, patchPaths, finalError);
        }
        throw finalError;
      }
    } finally {
      if (frozenInputs) {
        removeTemporaryCheckout(frozenInputs.rootPath);
        frozenInputs = undefined;
      }
      const heldLock = checkoutLock;
      checkoutLock = undefined;
      heldLock.release();
    }
  } catch (error) {
    throw new Error(
      `godot-cpp patch 应用被拒绝。实际路径: ${checkoutPath}；期望: 纯净 base 或完全符合 lock 的 applied 状态；实际错误: ${error.message}`,
    );
  } finally {
    if (checkoutLock) {
      checkoutLock.release();
    }
  }
}

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
    const result = applyGodotCppPatches(options);
    const action = result.action === "already-applied" ? "已处于完整应用态" : "已按 lock 顺序应用";
    console.log(
      `godot-cpp patch 链处理完成：${action}。实际路径: ${result.state.checkoutPath}；HEAD: ${result.state.head}`,
    );
  } catch (error) {
    const checkoutPath = path.resolve(options?.checkoutPath || defaultCheckoutPath);
    console.error(
      `[godot-cpp patch 应用失败] 实际路径: ${checkoutPath}；期望: 纯净 base 或完整 applied；实际错误: ${error.message}`,
    );
    process.exitCode = 1;
  }
}

module.exports = { applyGodotCppPatches };

if (require.main === module) {
  main();
}
