"use strict";

const EXPECTED_TYPED_BINDING_SMOKE_CONTRACT = "native-typed-binding";
const EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE = "ok";
const EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX = "[jsbradge-typed-binding-smoke]";

function createTypedBindingSmokeContract(commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  const logLine = [
    EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
    "ok=true",
    `dispatcherContract=${EXPECTED_TYPED_BINDING_SMOKE_CONTRACT}`,
    `objectStore=${EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE}`,
    `target=${probe.targetType}`,
    `result=${probe.expectedResult}`,
  ].join(" ");
  return Object.freeze({
    probeId: probe.probeId,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: probe.targetType,
    result: probe.expectedResult,
    logPrefix: EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
    logLine,
    findExpectedLine: logText => findExpectedTypedBindingSmokeLine(logText, probe),
    renderRequirement: () => renderTypedBindingSmokeRequirement(probe),
    validate: (smoke, label) => validateTypedBindingSmoke(smoke, label, probe),
  });
}

function parseTypedBindingSmokeLine(line) {
  if (typeof line !== "string" || !line.includes(EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX)) return null;
  return {
    ok: /(?:^|\s)ok=true(?:\s|$)/.test(line),
    dispatcherContract: extractToken(line, "dispatcherContract"),
    objectStore: extractToken(line, "objectStore"),
    target: extractToken(line, "target"),
    result: extractToken(line, "result"),
    line,
  };
}

function findExpectedTypedBindingSmokeLine(logText, commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  return String(logText || "").split(/\r?\n/).find(candidate => {
    const smoke = parseTypedBindingSmokeLine(candidate);
    return smoke && smoke.ok === true && smoke.dispatcherContract === EXPECTED_TYPED_BINDING_SMOKE_CONTRACT && smoke.objectStore === EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE && smoke.target === probe.targetType && smoke.result === probe.expectedResult;
  }) || "";
}

function validateTypedBindingSmoke(smoke, label, commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  const fieldPrefix = `${label || "typedBindingSmoke"}.typedBindingSmoke`;
  const expected = {
    ok: true,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: probe.targetType,
    result: probe.expectedResult,
  };
  for (const [field, value] of Object.entries(expected)) {
    if (!smoke || smoke[field] !== value) throw new Error(`${fieldPrefix}.${field} 应为 ${JSON.stringify(value)}，实际为 ${JSON.stringify(smoke && smoke[field])}。`);
  }
  return expected;
}

function renderTypedBindingSmokeRequirement(commercialProbe) {
  const probe = normalizeCommercialProbe(commercialProbe);
  return `typed binding smoke 必须证明 ${probe.targetType} 经由 ${EXPECTED_TYPED_BINDING_SMOKE_CONTRACT} 访问 Godot 对象句柄，objectStore=${EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE} 且 result=${probe.expectedResult}`;
}

function normalizeCommercialProbe(value) {
  if (!value || typeof value !== "object") throw new Error("typed binding smoke 合同缺少当前项目 commercialProbe。");
  for (const field of ["probeId", "targetType", "expectedResult"]) {
    if (typeof value[field] !== "string" || !value[field]) throw new Error(`typed binding smoke 合同缺少 commercialProbe.${field}。`);
  }
  return value;
}

function extractToken(line, key) {
  const match = String(line || "").match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

module.exports = {
  EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
  createTypedBindingSmokeContract,
  findExpectedTypedBindingSmokeLine,
  parseTypedBindingSmokeLine,
  renderTypedBindingSmokeRequirement,
  validateTypedBindingSmoke,
};
