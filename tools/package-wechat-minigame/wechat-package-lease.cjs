"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function resolveWechatPackageLeasePath(packageDir) {
  return `${path.resolve(packageDir)}.runtime-collection-lease.json`;
}

function acquireWechatPackageLease(options) {
  const packageDir = path.resolve(options && options.packageDir || "");
  const token = String(options && options.token || "").trim();
  const session = String(options && options.session || "").trim();
  const ownerPid = Number(options && options.ownerPid || process.pid);
  if (!packageDir || !token || !session || !Number.isInteger(ownerPid) || ownerPid <= 0) {
    throw new Error("微信运行时采集包租约参数不完整。");
  }

  const leasePath = resolveWechatPackageLeasePath(packageDir);
  fs.mkdirSync(path.dirname(leasePath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(leasePath, "wx");
      const lease = {
        schemaVersion: 1,
        token,
        session,
        ownerPid,
        packageDir,
        createdAt: new Date().toISOString(),
      };
      try {
        fs.writeFileSync(fd, `${JSON.stringify(lease, null, 2)}\n`, "utf8");
      } finally {
        fs.closeSync(fd);
      }
      return { ...lease, leasePath };
    } catch (error) {
      if (!error || error.code !== "EEXIST") throw error;
      const existing = readWechatPackageLease(leasePath);
      if (existing && existing.token === token) return { ...existing, leasePath };
      if (existing && isProcessAlive(existing.ownerPid)) {
        throw new Error(
          `微信运行时采集包租约已被进程 ${existing.ownerPid} 占用，session=${existing.session || "unknown"}。`,
        );
      }
      fs.rmSync(leasePath, { force: true });
    }
  }
  throw new Error(`无法创建微信运行时采集包租约：${leasePath}`);
}

function assertWechatPackageLeaseAccess(options) {
  const packageDir = path.resolve(options && options.packageDir || "");
  const token = String(options && options.token || "").trim();
  const leasePath = resolveWechatPackageLeasePath(packageDir);
  if (!fs.existsSync(leasePath)) return null;
  const lease = readWechatPackageLease(leasePath);
  if (!lease) {
    throw new Error(`微信运行时采集包租约损坏：${leasePath}`);
  }
  if (lease.token === token) return { ...lease, leasePath };
  if (!isProcessAlive(lease.ownerPid)) {
    fs.rmSync(leasePath, { force: true });
    return null;
  }
  throw new Error(
    `微信运行时采集包租约拒绝并发覆盖：ownerPid=${lease.ownerPid} session=${lease.session || "unknown"}。`,
  );
}

function releaseWechatPackageLease(options) {
  const packageDir = path.resolve(options && options.packageDir || "");
  const token = String(options && options.token || "").trim();
  const leasePath = resolveWechatPackageLeasePath(packageDir);
  if (!fs.existsSync(leasePath)) return false;
  const lease = readWechatPackageLease(leasePath);
  if (!lease || lease.token !== token) {
    throw new Error(`拒绝释放不属于当前采集进程的微信包租约：${leasePath}`);
  }
  fs.rmSync(leasePath, { force: true });
  return true;
}

function inspectWechatCollectionPackage(options) {
  const packageDir = path.resolve(options && options.packageDir || "");
  const expectedManifestSha256 = String(options && options.expectedManifestSha256 || "").trim().toLowerCase();
  const expectedSession = String(options && options.expectedSession || "");
  const expectedEndpoint = String(options && options.expectedEndpoint || "");
  const stage = String(options && options.stage || "unknown");
  const manifestPath = path.join(packageDir, "godottsx.package.json");
  const gameJsPath = path.join(packageDir, "game.js");
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifestSha256 = sha256Buffer(manifestBytes);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const session = String(manifest.runtimeEvidence && manifest.runtimeEvidence.session || "");
  const endpoint = String(manifest.wechat && manifest.wechat.runtimeLogEndpoint || "");
  const endpointConfigured = manifest.runtimeEvidence && manifest.runtimeEvidence.endpointConfigured === true;
  if (expectedManifestSha256 && manifestSha256 !== expectedManifestSha256) {
    throw new Error(
      `微信采集包在 ${stage} 阶段被覆盖：manifest SHA expected=${expectedManifestSha256} actual=${manifestSha256}。`,
    );
  }
  if (session !== expectedSession || endpoint !== expectedEndpoint || endpointConfigured !== Boolean(expectedEndpoint)) {
    throw new Error(
      `微信采集包在 ${stage} 阶段身份不匹配：session expected=${expectedSession || "<empty>"} actual=${session || "<empty>"}，` +
        `endpoint expected=${expectedEndpoint || "<empty>"} actual=${endpoint || "<empty>"}。`,
    );
  }

  const gameJs = fs.readFileSync(gameJsPath, "utf8");
  const gameJsSessionInjected = gameJs.includes(
    `root.__godottsxRuntimeLogSession = ${JSON.stringify(expectedSession)};`,
  );
  const gameJsEndpointInjected = gameJs.includes(
    `root.__godottsxRuntimeLogEndpoint = ${JSON.stringify(expectedEndpoint)};`,
  );
  if (!gameJsSessionInjected) {
    throw new Error(`微信采集包 ${stage} 的 game.js 未注入当前 session：${expectedSession || "<empty>"}。`);
  }
  if (!gameJsEndpointInjected) {
    throw new Error(`微信采集包 ${stage} 的 game.js 未注入当前 endpoint：${expectedEndpoint || "<empty>"}。`);
  }
  return {
    stage,
    manifestPath,
    gameJsPath,
    manifestSha256,
    session,
    endpoint,
    endpointConfigured,
    gameJsSessionInjected,
    gameJsEndpointInjected,
  };
}

function readWechatPackageLease(leasePath) {
  try {
    return JSON.parse(fs.readFileSync(leasePath, "utf8"));
  } catch {
    return null;
  }
}

function isProcessAlive(pid) {
  const value = Number(pid);
  if (!Number.isInteger(value) || value <= 0) return false;
  try {
    process.kill(value, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === "EPERM");
  }
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

module.exports = {
  acquireWechatPackageLease,
  assertWechatPackageLeaseAccess,
  inspectWechatCollectionPackage,
  releaseWechatPackageLease,
  resolveWechatPackageLeasePath,
};
