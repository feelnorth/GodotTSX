"use strict";

const EXPECTED_TYPED_BINDING_SMOKE_CONTRACT = "native-typed-binding";
const EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE = "ok";
const EXPECTED_TYPED_BINDING_SMOKE_TARGET = "BasketballController";
const EXPECTED_TYPED_BINDING_SMOKE_RESULT = "ok";
const EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX = "[jsbradge-typed-binding-smoke]";
const EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE = [
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  "ok=true",
  `dispatcherContract=${EXPECTED_TYPED_BINDING_SMOKE_CONTRACT}`,
  `objectStore=${EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE}`,
  `target=${EXPECTED_TYPED_BINDING_SMOKE_TARGET}`,
  `result=${EXPECTED_TYPED_BINDING_SMOKE_RESULT}`,
].join(" ");

function parseTypedBindingSmokeLine(line) {
  if (typeof line !== "string" || !line.includes(EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX)) {
    return null;
  }
  return {
    ok: /(?:^|\s)ok=true(?:\s|$)/.test(line),
    dispatcherContract: extractToken(line, "dispatcherContract"),
    objectStore: extractToken(line, "objectStore"),
    target: extractToken(line, "target"),
    result: extractToken(line, "result"),
    line,
  };
}

function findExpectedTypedBindingSmokeLine(logText) {
  const line = String(logText || "")
    .split(/\r?\n/)
    .find(candidate => {
      const smoke = parseTypedBindingSmokeLine(candidate);
      return smoke &&
        smoke.ok === true &&
        smoke.dispatcherContract === EXPECTED_TYPED_BINDING_SMOKE_CONTRACT &&
        smoke.objectStore === EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE &&
        smoke.target === EXPECTED_TYPED_BINDING_SMOKE_TARGET &&
        smoke.result === EXPECTED_TYPED_BINDING_SMOKE_RESULT;
    });
  return line || "";
}

function validateTypedBindingSmoke(smoke, label) {
  const fieldPrefix = `${label || "typedBindingSmoke"}.typedBindingSmoke`;
  if (!smoke || smoke.ok !== true) {
    throw new Error(`${fieldPrefix}.ok expected true, got ${JSON.stringify(smoke && smoke.ok)}`);
  }
  if (smoke.dispatcherContract !== EXPECTED_TYPED_BINDING_SMOKE_CONTRACT) {
    throw new Error(`${fieldPrefix}.dispatcherContract expected ${JSON.stringify(EXPECTED_TYPED_BINDING_SMOKE_CONTRACT)}, got ${JSON.stringify(smoke.dispatcherContract)}`);
  }
  if (smoke.objectStore !== EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE) {
    throw new Error(`${fieldPrefix}.objectStore expected ${JSON.stringify(EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE)}, got ${JSON.stringify(smoke.objectStore)}`);
  }
  if (smoke.target !== EXPECTED_TYPED_BINDING_SMOKE_TARGET) {
    throw new Error(`${fieldPrefix}.target expected ${JSON.stringify(EXPECTED_TYPED_BINDING_SMOKE_TARGET)}, got ${JSON.stringify(smoke.target)}`);
  }
  if (smoke.result !== EXPECTED_TYPED_BINDING_SMOKE_RESULT) {
    throw new Error(`${fieldPrefix}.result expected ${JSON.stringify(EXPECTED_TYPED_BINDING_SMOKE_RESULT)}, got ${JSON.stringify(smoke.result)}`);
  }
  return {
    ok: true,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: EXPECTED_TYPED_BINDING_SMOKE_TARGET,
    result: EXPECTED_TYPED_BINDING_SMOKE_RESULT,
  };
}

function renderTypedBindingSmokeRequirement() {
  return `typed binding smoke 必须证明 ${EXPECTED_TYPED_BINDING_SMOKE_TARGET} 经由 ${EXPECTED_TYPED_BINDING_SMOKE_CONTRACT} 访问 Godot 对象句柄，objectStore=${EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE} 且 result=${EXPECTED_TYPED_BINDING_SMOKE_RESULT}`;
}

function extractToken(line, key) {
  const match = String(line || "").match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

module.exports = {
  EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
  EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE,
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
  EXPECTED_TYPED_BINDING_SMOKE_RESULT,
  EXPECTED_TYPED_BINDING_SMOKE_TARGET,
  findExpectedTypedBindingSmokeLine,
  parseTypedBindingSmokeLine,
  renderTypedBindingSmokeRequirement,
  validateTypedBindingSmoke,
};
