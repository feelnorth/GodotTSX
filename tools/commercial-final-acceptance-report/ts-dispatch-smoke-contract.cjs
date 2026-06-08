"use strict";

const EXPECTED_TS_SMOKE_EVENT = "basketball-shoot";
const EXPECTED_TS_SMOKE_HANDLER = "BasketballController.onPointerPressed";
const EXPECTED_TS_SMOKE_LOG_PREFIX = "[jsbradge-ts-dispatch-smoke]";
const EXPECTED_TS_SMOKE_LOG_LINE = `${EXPECTED_TS_SMOKE_LOG_PREFIX} ok=true event=${EXPECTED_TS_SMOKE_EVENT} handler=${EXPECTED_TS_SMOKE_HANDLER}`;

function parseTsDispatchSmokeLine(line) {
  if (typeof line !== "string" || !line.includes(EXPECTED_TS_SMOKE_LOG_PREFIX)) {
    return null;
  }
  const handler = extractToken(line, "handler");
  return {
    ok: /(?:^|\s)ok=true(?:\s|$)/.test(line),
    event: extractToken(line, "event"),
    handler,
    observedTsHandler: handler,
    line,
  };
}

function findExpectedTsDispatchSmokeLine(logText) {
  const line = String(logText || "")
    .split(/\r?\n/)
    .find(candidate => {
      const smoke = parseTsDispatchSmokeLine(candidate);
      return smoke &&
        smoke.ok === true &&
        smoke.event === EXPECTED_TS_SMOKE_EVENT &&
        smoke.handler === EXPECTED_TS_SMOKE_HANDLER;
    });
  return line || "";
}

function validateTsDispatchSmoke(smoke, label) {
  const fieldPrefix = `${label || "tsDispatchSmoke"}.tsDispatchSmoke`;
  const observedTsHandler = smoke && (smoke.observedTsHandler || smoke.handler);
  if (!smoke || smoke.ok !== true) {
    throw new Error(`${fieldPrefix}.ok expected true, got ${JSON.stringify(smoke && smoke.ok)}`);
  }
  if (smoke.event !== EXPECTED_TS_SMOKE_EVENT) {
    throw new Error(`${fieldPrefix}.event expected ${JSON.stringify(EXPECTED_TS_SMOKE_EVENT)}, got ${JSON.stringify(smoke.event)}`);
  }
  if (observedTsHandler !== EXPECTED_TS_SMOKE_HANDLER) {
    throw new Error(`${fieldPrefix}.observedTsHandler expected ${JSON.stringify(EXPECTED_TS_SMOKE_HANDLER)}, got ${JSON.stringify(observedTsHandler)}`);
  }
  return {
    ok: true,
    event: EXPECTED_TS_SMOKE_EVENT,
    observedTsHandler: EXPECTED_TS_SMOKE_HANDLER,
  };
}

function renderTsDispatchSmokeRequirement() {
  return `TS dispatch smoke 必须证明 ${EXPECTED_TS_SMOKE_EVENT} 进入 ${EXPECTED_TS_SMOKE_HANDLER}`;
}

function extractToken(line, key) {
  const match = String(line || "").match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

module.exports = {
  EXPECTED_TS_SMOKE_EVENT,
  EXPECTED_TS_SMOKE_HANDLER,
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  EXPECTED_TS_SMOKE_LOG_LINE,
  findExpectedTsDispatchSmokeLine,
  parseTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
};
