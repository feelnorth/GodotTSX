"use strict";

const assert = require("node:assert/strict");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertStaticMethodBindBinding(generatedCpp, className, memberName, message) {
  assert.match(
    generatedCpp,
    new RegExp(`\\{\\s+"${escapeRegExp(className)}",\\s+"${escapeRegExp(memberName)}",`, "m"),
    message || `${className}.${memberName} must be registered as MethodBind binding metadata.`,
  );
}

function countStaticMethodBindBindings(generatedCpp) {
  const start = generatedCpp.indexOf("static constexpr JsBradgeMethodBindPtrcallBinding kGeneratedMethodBindPtrcallBindings[] = {");
  if (start < 0) {
    return 0;
  }
  const end = generatedCpp.indexOf("\n};", start);
  if (end < 0) {
    return 0;
  }
  return (generatedCpp.slice(start, end).match(/^  \{$/gm) || []).length;
}

module.exports = {
  assertStaticMethodBindBinding,
  countStaticMethodBindBindings,
};
