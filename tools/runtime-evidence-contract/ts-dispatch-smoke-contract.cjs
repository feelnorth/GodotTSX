"use strict";

const EXPECTED_TS_SMOKE_LOG_PREFIX = "[jsbradge-ts-dispatch-smoke]";

function createTsDispatchSmokeContract(commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  const logLine = `${EXPECTED_TS_SMOKE_LOG_PREFIX} ok=true event=${probe.event} handler=${probe.handler}`;
  return Object.freeze({
    probeId: probe.probeId,
    event: probe.event,
    handler: probe.handler,
    logPrefix: EXPECTED_TS_SMOKE_LOG_PREFIX,
    logLine,
    findExpectedLine: logText => findExpectedTsDispatchSmokeLine(logText, probe),
    renderRequirement: () => renderTsDispatchSmokeRequirement(probe),
    validate: (smoke, label) => validateTsDispatchSmoke(smoke, label, probe),
  });
}

function parseTsDispatchSmokeLine(line) {
  if (typeof line !== "string" || !line.includes(EXPECTED_TS_SMOKE_LOG_PREFIX)) return null;
  const handler = extractToken(line, "handler");
  return {
    ok: /(?:^|\s)ok=true(?:\s|$)/.test(line),
    event: extractToken(line, "event"),
    handler,
    observedTsHandler: handler,
    line,
  };
}

function findExpectedTsDispatchSmokeLine(logText, commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  return String(logText || "").split(/\r?\n/).find(candidate => {
    const smoke = parseTsDispatchSmokeLine(candidate);
    return smoke && smoke.ok === true && smoke.event === probe.event && smoke.handler === probe.handler;
  }) || "";
}

function validateTsDispatchSmoke(smoke, label, commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  const fieldPrefix = `${label || "tsDispatchSmoke"}.tsDispatchSmoke`;
  const observedTsHandler = smoke && (smoke.observedTsHandler || smoke.handler);
  if (!smoke || smoke.ok !== true) throw new Error(`${fieldPrefix}.ok 应为 true，实际为 ${JSON.stringify(smoke && smoke.ok)}。`);
  if (smoke.event !== probe.event) throw new Error(`${fieldPrefix}.event 应为 ${JSON.stringify(probe.event)}，实际为 ${JSON.stringify(smoke.event)}。`);
  if (observedTsHandler !== probe.handler) throw new Error(`${fieldPrefix}.observedTsHandler 应为 ${JSON.stringify(probe.handler)}，实际为 ${JSON.stringify(observedTsHandler)}。`);
  return { ok: true, event: probe.event, observedTsHandler: probe.handler };
}

function renderTsDispatchSmokeRequirement(commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  return `TS dispatch smoke 必须证明 ${probe.event} 进入 ${probe.handler}`;
}

function normalizeCommercialProbe(value) {
  if (!value || typeof value !== "object") throw new Error("TS dispatch smoke 合同缺少当前项目 commercialProbe。");
  for (const field of ["probeId", "event", "handler"]) {
    if (typeof value[field] !== "string" || !value[field]) throw new Error(`TS dispatch smoke 合同缺少 commercialProbe.${field}。`);
  }
  return value;
}

function extractToken(line, key) {
  const match = String(line || "").match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

module.exports = {
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  createTsDispatchSmokeContract,
  findExpectedTsDispatchSmokeLine,
  parseTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
};
