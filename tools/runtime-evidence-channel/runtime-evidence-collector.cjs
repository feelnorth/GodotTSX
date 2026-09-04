"use strict";

const {
  MAX_RUNTIME_EVIDENCE_ENTRIES,
  normalizeRuntimeEvidenceEnvelope,
} = require("./runtime-evidence-channel.cjs");

function collectRuntimeEvidenceEntries(entries, logs, seenLogs, transport) {
  const evidenceEntries = Array.isArray(entries) ? entries : [];
  const rejected = [];
  let accepted = 0;
  for (const entry of evidenceEntries) {
    let envelope;
    try {
      envelope = normalizeRuntimeEvidenceEnvelope(entry);
    } catch (error) {
      rejected.push({
        entry,
        error: error && error.message ? error.message : String(error),
      });
      continue;
    }
    const key = `${envelope.channel}|${envelope.source}|${envelope.timestamp}|${JSON.stringify(envelope.detail)}`;
    if (seenLogs.has(key)) {
      continue;
    }
    seenLogs.add(key);
    const evidenceLogIndexes = [];
    for (let index = 0; index < logs.length; index += 1) {
      if (logs[index] && logs[index].runtimeEvidence && logs[index].runtimeEvidence.channel === envelope.channel) {
        evidenceLogIndexes.push(index);
      }
    }
    if (evidenceLogIndexes.length >= MAX_RUNTIME_EVIDENCE_ENTRIES) {
      logs.splice(evidenceLogIndexes[0], 1);
    }
    logs.push({
      level: "info",
      source: envelope.source,
      detail: envelope.detail,
      timestamp: envelope.timestamp,
      transport: transport || "runtime-evidence",
      runtimeEvidence: envelope,
    });
    accepted += 1;
  }
  return { accepted, rejected };
}

module.exports = {
  collectRuntimeEvidenceEntries,
};
