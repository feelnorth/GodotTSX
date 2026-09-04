"use strict";

const RUNTIME_EVIDENCE_CHANNEL = "jsbradge-runtime-evidence";
const RUNTIME_EVIDENCE_SCHEMA_VERSION = 1;
const RUNTIME_EVIDENCE_KIND = "runtime-evidence-envelope";
const MAX_RUNTIME_EVIDENCE_ENTRIES = 8;
const MAX_RUNTIME_EVIDENCE_BYTES = 2 * 1024 * 1024;
const MAX_RUNTIME_EVIDENCE_DEPTH = 16;
const MAX_RUNTIME_EVIDENCE_NODES = 50000;

function runtimeEvidenceUtf8ByteLength(value) {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function cloneRuntimeEvidenceJsonValue(value, depth, stack, state) {
  state.nodes += 1;
  if (state.nodes > MAX_RUNTIME_EVIDENCE_NODES) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_LIMIT：证据节点数超过上限。");
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("JSB_RUNTIME_EVIDENCE_TYPE：证据数值必须有限。");
    }
    return value;
  }
  if (depth >= MAX_RUNTIME_EVIDENCE_DEPTH) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_LIMIT：证据嵌套深度超过上限。");
  }
  if (typeof value !== "object") {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_TYPE：证据必须是可序列化 JSON 值。");
  }
  if (stack.indexOf(value) !== -1) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_TYPE：证据不允许循环引用。");
  }
  stack.push(value);
  let result;
  if (Array.isArray(value)) {
    result = new Array(value.length);
    for (let index = 0; index < value.length; index += 1) {
      result[index] = cloneRuntimeEvidenceJsonValue(value[index], depth + 1, stack, state);
    }
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      stack.pop();
      throw new TypeError("JSB_RUNTIME_EVIDENCE_TYPE：证据对象必须是普通对象。");
    }
    result = {};
    const keys = Object.keys(value);
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      result[key] = cloneRuntimeEvidenceJsonValue(value[key], depth + 1, stack, state);
    }
  }
  stack.pop();
  return result;
}

function equalRuntimeEvidenceRecord(actual, expected, fields) {
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object") {
    return false;
  }
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (typeof actual[field] !== "string" || actual[field] !== expected[field]) {
      return false;
    }
  }
  return true;
}

function normalizeRuntimeEvidenceEnvelope(envelope) {
  const normalized = cloneRuntimeEvidenceJsonValue(envelope, 0, [], { nodes: 0 });
  if (
    normalized.channel !== RUNTIME_EVIDENCE_CHANNEL ||
    normalized.schemaVersion !== RUNTIME_EVIDENCE_SCHEMA_VERSION ||
    normalized.kind !== RUNTIME_EVIDENCE_KIND
  ) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_SCHEMA：正式证据 envelope 协议不匹配。");
  }
  if (
    typeof normalized.source !== "string" ||
    normalized.source.length === 0 ||
    typeof normalized.platform !== "string" ||
    normalized.platform.length === 0 ||
    typeof normalized.runtimeBackend !== "string" ||
    normalized.runtimeBackend.length === 0 ||
    typeof normalized.sourceCommit !== "string" ||
    !/^[0-9a-f]{40}$/i.test(normalized.sourceCommit) ||
    !Number.isFinite(normalized.timestamp)
  ) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_PROVENANCE：正式证据缺少运行时来源字段。");
  }
  const projectFields = ["id", "configSha256", "mainScene"];
  const probeFields = ["probeId", "event", "handler", "targetType", "expectedResult"];
  if (
    !equalRuntimeEvidenceRecord(normalized.project, normalized.project, projectFields) ||
    !equalRuntimeEvidenceRecord(normalized.commercialProbe, normalized.commercialProbe, probeFields) ||
    !normalized.detail ||
    typeof normalized.detail !== "object" ||
    Array.isArray(normalized.detail) ||
    normalized.detail.platform !== normalized.platform ||
    normalized.detail.runtimeBackend !== normalized.runtimeBackend ||
    normalized.detail.sourceCommit !== normalized.sourceCommit ||
    !equalRuntimeEvidenceRecord(normalized.detail.project, normalized.project, projectFields) ||
    !equalRuntimeEvidenceRecord(normalized.detail.commercialProbe, normalized.commercialProbe, probeFields)
  ) {
    throw new TypeError("JSB_RUNTIME_EVIDENCE_PROVENANCE：envelope 与 payload 的项目来源不一致。");
  }
  const serialized = JSON.stringify(normalized);
  if (runtimeEvidenceUtf8ByteLength(serialized) > MAX_RUNTIME_EVIDENCE_BYTES) {
    throw new RangeError("JSB_RUNTIME_EVIDENCE_LIMIT：单条正式证据超过字节上限。");
  }
  return normalized;
}

function createRuntimeEvidenceChannelSource() {
  return `
  const RUNTIME_EVIDENCE_CHANNEL = ${JSON.stringify(RUNTIME_EVIDENCE_CHANNEL)};
  const RUNTIME_EVIDENCE_SCHEMA_VERSION = ${RUNTIME_EVIDENCE_SCHEMA_VERSION};
  const RUNTIME_EVIDENCE_KIND = ${JSON.stringify(RUNTIME_EVIDENCE_KIND)};
  const MAX_RUNTIME_EVIDENCE_ENTRIES = ${MAX_RUNTIME_EVIDENCE_ENTRIES};
  const MAX_RUNTIME_EVIDENCE_BYTES = ${MAX_RUNTIME_EVIDENCE_BYTES};
  const MAX_RUNTIME_EVIDENCE_DEPTH = ${MAX_RUNTIME_EVIDENCE_DEPTH};
  const MAX_RUNTIME_EVIDENCE_NODES = ${MAX_RUNTIME_EVIDENCE_NODES};
  ${runtimeEvidenceUtf8ByteLength.toString()}
  ${cloneRuntimeEvidenceJsonValue.toString()}
  ${equalRuntimeEvidenceRecord.toString()}
  ${normalizeRuntimeEvidenceEnvelope.toString()}

  root.__jsbradgeRuntimeEvidence = Array.isArray(root.__jsbradgeRuntimeEvidence)
    ? root.__jsbradgeRuntimeEvidence.slice(-MAX_RUNTIME_EVIDENCE_ENTRIES)
    : [];
  root.__jsbradgeRecordRuntimeEvidence = recordRuntimeEvidence;

  function recordRuntimeEvidence(source, detail) {
    const profile = root.__jsbradgeMiniGameProfile || {};
    const envelope = normalizeRuntimeEvidenceEnvelope({
      channel: RUNTIME_EVIDENCE_CHANNEL,
      schemaVersion: RUNTIME_EVIDENCE_SCHEMA_VERSION,
      kind: RUNTIME_EVIDENCE_KIND,
      source: String(source || ""),
      platform: String(detail && detail.platform || ""),
      runtimeBackend: String(detail && detail.runtimeBackend || ""),
      sourceCommit: String(profile.sourceCommit || ""),
      project: profile.project,
      commercialProbe: profile.commercialProbe,
      timestamp: Date.now(),
      detail: detail
    });
    const evidence = Array.isArray(root.__jsbradgeRuntimeEvidence)
      ? root.__jsbradgeRuntimeEvidence
      : [];
    evidence.push(envelope);
    if (evidence.length > MAX_RUNTIME_EVIDENCE_ENTRIES) {
      evidence.splice(0, evidence.length - MAX_RUNTIME_EVIDENCE_ENTRIES);
    }
    root.__jsbradgeRuntimeEvidence = evidence;
    if (typeof persistRuntimeLogSnapshot === "function") {
      persistRuntimeLogSnapshot();
    }

    const endpoint = String(root.__jsbradgeRuntimeLogEndpoint || "");
    const hostRequest = root.wx && typeof root.wx.request === "function"
      ? root.wx.request.bind(root.wx)
      : root.tt && typeof root.tt.request === "function"
        ? root.tt.request.bind(root.tt)
        : null;
    if (endpoint && hostRequest) {
      try {
        if (typeof root.__jsbradgeRecordHostActivity === "function") {
          root.__jsbradgeRecordHostActivity("game-runtime-evidence.request", {
            endpoint: endpoint,
            source: envelope.source,
            schemaVersion: envelope.schemaVersion
          });
        }
        hostRequest({
          url: endpoint,
          method: "POST",
          header: { "content-type": "application/json" },
          data: {
            level: "evidence",
            source: "runtime-evidence-envelope",
            runtimeEvidence: envelope,
            session: String(root.__jsbradgeRuntimeLogSession || ""),
            timestamp: envelope.timestamp
          },
          fail: function ignoreRuntimeEvidenceRequestFailure() {},
          complete: function completeRuntimeEvidenceRequest() {}
        });
      } catch (error) {
        // 正式证据会保留在内存和持久化快照中，HTTP 传输保持 best-effort。
      }
    }
    return envelope;
  }
  `;
}

module.exports = {
  MAX_RUNTIME_EVIDENCE_BYTES,
  MAX_RUNTIME_EVIDENCE_ENTRIES,
  RUNTIME_EVIDENCE_CHANNEL,
  RUNTIME_EVIDENCE_KIND,
  RUNTIME_EVIDENCE_SCHEMA_VERSION,
  createRuntimeEvidenceChannelSource,
  normalizeRuntimeEvidenceEnvelope,
};
