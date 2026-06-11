"use strict";

const EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND = "native-cpp";
const EXPECTED_PAPI_DISPATCH_SMOKE_OP = "papi.node.get";
const EXPECTED_PAPI_DISPATCH_SMOKE_TARGET = "BasketballController";
const EXPECTED_PAPI_DISPATCH_SMOKE_RESULT = "ok";
const EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX = "[jsbradge-papi-dispatch-smoke]";
const EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE = [
  EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX,
  "ok=true",
  `dispatcherBackend=${EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND}`,
  `op=${EXPECTED_PAPI_DISPATCH_SMOKE_OP}`,
  `target=${EXPECTED_PAPI_DISPATCH_SMOKE_TARGET}`,
  `result=${EXPECTED_PAPI_DISPATCH_SMOKE_RESULT}`,
].join(" ");

function parsePapiDispatchSmokeLine(line) {
  if (typeof line !== "string" || !line.includes(EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX)) {
    return null;
  }
  return {
    ok: /(?:^|\s)ok=true(?:\s|$)/.test(line),
    dispatcherBackend: extractToken(line, "dispatcherBackend"),
    op: extractToken(line, "op"),
    target: extractToken(line, "target"),
    result: extractToken(line, "result"),
    line,
  };
}

function findExpectedPapiDispatchSmokeLine(logText) {
  const line = String(logText || "")
    .split(/\r?\n/)
    .find(candidate => {
      const smoke = parsePapiDispatchSmokeLine(candidate);
      return smoke &&
        smoke.ok === true &&
        smoke.dispatcherBackend === EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND &&
        smoke.op === EXPECTED_PAPI_DISPATCH_SMOKE_OP &&
        smoke.target === EXPECTED_PAPI_DISPATCH_SMOKE_TARGET &&
        smoke.result === EXPECTED_PAPI_DISPATCH_SMOKE_RESULT;
    });
  return line || "";
}

function validatePapiDispatchSmoke(smoke, label) {
  const fieldPrefix = `${label || "papiDispatchSmoke"}.papiDispatchSmoke`;
  if (!smoke || smoke.ok !== true) {
    throw new Error(`${fieldPrefix}.ok expected true, got ${JSON.stringify(smoke && smoke.ok)}`);
  }
  if (smoke.dispatcherBackend !== EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND) {
    throw new Error(`${fieldPrefix}.dispatcherBackend expected ${JSON.stringify(EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND)}, got ${JSON.stringify(smoke.dispatcherBackend)}`);
  }
  if (smoke.op !== EXPECTED_PAPI_DISPATCH_SMOKE_OP) {
    throw new Error(`${fieldPrefix}.op expected ${JSON.stringify(EXPECTED_PAPI_DISPATCH_SMOKE_OP)}, got ${JSON.stringify(smoke.op)}`);
  }
  if (smoke.target !== EXPECTED_PAPI_DISPATCH_SMOKE_TARGET) {
    throw new Error(`${fieldPrefix}.target expected ${JSON.stringify(EXPECTED_PAPI_DISPATCH_SMOKE_TARGET)}, got ${JSON.stringify(smoke.target)}`);
  }
  if (smoke.result !== EXPECTED_PAPI_DISPATCH_SMOKE_RESULT) {
    throw new Error(`${fieldPrefix}.result expected ${JSON.stringify(EXPECTED_PAPI_DISPATCH_SMOKE_RESULT)}, got ${JSON.stringify(smoke.result)}`);
  }
  return {
    ok: true,
    dispatcherBackend: EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
    op: EXPECTED_PAPI_DISPATCH_SMOKE_OP,
    target: EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
    result: EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
  };
}

function renderPapiDispatchSmokeRequirement() {
  return `PAPI dispatch smoke 必须证明 ${EXPECTED_PAPI_DISPATCH_SMOKE_OP} 经由 ${EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND} 访问 ${EXPECTED_PAPI_DISPATCH_SMOKE_TARGET} 且 result=${EXPECTED_PAPI_DISPATCH_SMOKE_RESULT}`;
}

function extractToken(line, key) {
  const match = String(line || "").match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

module.exports = {
  EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
  EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE,
  EXPECTED_PAPI_DISPATCH_SMOKE_LOG_PREFIX,
  EXPECTED_PAPI_DISPATCH_SMOKE_OP,
  EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
  EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
  findExpectedPapiDispatchSmokeLine,
  parsePapiDispatchSmokeLine,
  renderPapiDispatchSmokeRequirement,
  validatePapiDispatchSmoke,
};
