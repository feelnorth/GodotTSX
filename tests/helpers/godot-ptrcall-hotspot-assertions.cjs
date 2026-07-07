"use strict";

const assert = require("node:assert/strict");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertStaticMethodBindHotspot(generatedCpp, className, memberName, message) {
  assert.match(
    generatedCpp,
    new RegExp(`\\{\\s+"${escapeRegExp(className)}",\\s+"${escapeRegExp(memberName)}",`, "m"),
    message || `${className}.${memberName} must be registered as MethodBind hotspot metadata.`,
  );
}

function countStaticMethodBindHotspots(generatedCpp) {
  const start = generatedCpp.indexOf("static constexpr JsBradgeMethodBindPtrcallHotspot kGeneratedMethodBindPtrcallHotspots[] = {");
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
  assertStaticMethodBindHotspot,
  countStaticMethodBindHotspots,
};
