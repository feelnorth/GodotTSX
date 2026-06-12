#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function createEvidenceSourceAudit(options) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const artifactPath = path.resolve(rootDir, requireString(options.artifactPath, "artifactPath"));
  const startupLogPath = path.resolve(rootDir, requireString(options.startupLogPath, "startupLogPath"));
  return {
    schemaVersion: 1,
    collectedBy: normalizeCollector(options.collector, rootDir),
    collectedAt: new Date().toISOString(),
    collectorCommand: renderCollectorCommand(options.collector, options.commandArgs || [], rootDir),
    artifactSha256: sha256File(artifactPath),
    startupLogSha256: sha256File(startupLogPath),
    startupLogBytes: fs.statSync(startupLogPath).size,
    sourceCommit: resolveSourceCommit(rootDir, options.sourceCommit),
  };
}

function validateEvidenceSourceAudit(evidence, evidencePath, options) {
  const platform = evidence && evidence.platform ? evidence.platform : "unknown";
  const audit = evidence && evidence.sourceAudit;
  if (!audit || typeof audit !== "object") {
    throw new Error(`${platform}.sourceAudit is required.`);
  }
  if (audit.schemaVersion !== 1) {
    throw new Error(`${platform}.sourceAudit.schemaVersion expected 1.`);
  }
  const expectedCollector = normalizeCollector(options.expectedCollector, options.rootDir || process.cwd());
  if (audit.collectedBy !== expectedCollector) {
    throw new Error(`${platform}.sourceAudit.collectedBy expected ${expectedCollector}.`);
  }
  assertRequiredString(audit.collectorCommand, `${platform}.sourceAudit.collectorCommand`);
  if (!collectorCommandStartsWith(audit.collectorCommand, expectedCollector)) {
    throw new Error(`${platform}.sourceAudit.collectorCommand must start with node ${expectedCollector}.`);
  }
  assertIsoTimestamp(audit.collectedAt, `${platform}.sourceAudit.collectedAt`);
  assertSha256(audit.artifactSha256, `${platform}.sourceAudit.artifactSha256`);
  assertSha256(audit.startupLogSha256, `${platform}.sourceAudit.startupLogSha256`);
  assertGitCommit(audit.sourceCommit, `${platform}.sourceAudit.sourceCommit`);
  const expectedSourceCommit = resolveExpectedSourceCommit(options.rootDir || process.cwd(), options.expectedSourceCommit);
  if (audit.sourceCommit !== expectedSourceCommit) {
    throw new Error(`${platform}.sourceAudit.sourceCommit expected ${expectedSourceCommit}.`);
  }
  if (!Number.isInteger(audit.startupLogBytes) || audit.startupLogBytes <= 0) {
    throw new Error(`${platform}.sourceAudit.startupLogBytes must be a positive integer.`);
  }

  const artifactPath = resolveEvidencePath(evidence.artifact && evidence.artifact.path, evidencePath);
  const startupLogPath = resolveEvidencePath(evidence.logEvidence && evidence.logEvidence.startupLogPath, evidencePath);
  const artifactSha256 = sha256File(artifactPath);
  const startupLogSha256 = sha256File(startupLogPath);
  const startupLogBytes = fs.statSync(startupLogPath).size;

  if (audit.artifactSha256 !== artifactSha256 || audit.artifactSha256 !== evidence.artifact.sha256) {
    throw new Error(`${platform}.sourceAudit.artifactSha256 does not match artifact.sha256 and artifact file.`);
  }
  if (audit.startupLogSha256 !== startupLogSha256) {
    throw new Error(`${platform}.sourceAudit.startupLogSha256 does not match startup log file.`);
  }
  if (audit.startupLogBytes !== startupLogBytes) {
    throw new Error(`${platform}.sourceAudit.startupLogBytes does not match startup log file.`);
  }

  return audit;
}

function normalizeCollector(collector, rootDir) {
  const value = requireString(collector, "collector").replace(/\\/g, "/");
  const resolvedRoot = path.resolve(rootDir || process.cwd()).replace(/\\/g, "/");
  const resolvedCollector = path.resolve(rootDir || process.cwd(), collector).replace(/\\/g, "/");
  return resolvedCollector.startsWith(`${resolvedRoot}/`)
    ? resolvedCollector.slice(resolvedRoot.length + 1)
    : value;
}

function renderCollectorCommand(collector, args, rootDir) {
  return ["node", normalizeCollector(collector, rootDir), ...args.map(String)].join(" ");
}

function collectorCommandStartsWith(command, expectedCollector) {
  const normalized = String(command).trim().replace(/\\/g, "/");
  return normalized === `node ${expectedCollector}` ||
    normalized.startsWith(`node ${expectedCollector} `) ||
    normalized === `node.exe ${expectedCollector}` ||
    normalized.startsWith(`node.exe ${expectedCollector} `);
}

function resolveEvidencePath(value, evidencePath) {
  const text = requireString(value, "evidence path");
  return path.isAbsolute(text) ? text : path.resolve(path.dirname(evidencePath), text);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertIsoTimestamp(value, label) {
  assertRequiredString(value, label);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} must be an ISO-8601 UTC timestamp.`);
  }
}

function assertSha256(value, label) {
  if (!/^[0-9a-f]{64}$/i.test(value || "")) {
    throw new Error(`${label} must be a 64-character SHA256 hex digest.`);
  }
}

function assertGitCommit(value, label) {
  if (!/^[0-9a-f]{7,40}$/i.test(value || "")) {
    throw new Error(`${label} must be a 7-40 character git commit hash.`);
  }
}

function assertRequiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string.`);
  }
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be provided.`);
  }
  return value;
}

function resolveSourceCommit(rootDir, explicitSourceCommit) {
  return String(explicitSourceCommit || process.env.JSBRADGE_SOURCE_COMMIT || currentGitCommit(rootDir)).trim();
}

function resolveExpectedSourceCommit(rootDir, explicitExpectedSourceCommit) {
  return String(explicitExpectedSourceCommit || process.env.JSBRADGE_SOURCE_COMMIT || currentGitCommit(rootDir)).trim();
}

function currentGitCommit(rootDir) {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: rootDir,
    encoding: "utf8",
  }).trim();
}

module.exports = {
  createEvidenceSourceAudit,
  validateEvidenceSourceAudit,
};
