"use strict";

const fs = require("node:fs");

function emptyReason(cls) {
  const hasNoMembers = cls.methods.length === 0 && cls.properties.length === 0 && cls.signals.length === 0;
  if (!hasNoMembers) {
    return null;
  }
  if (cls.isAbstract) {
    return "abstract-or-marker-class";
  }
  return "godot-api-dump-has-no-public-members";
}

function writeCoverageReport(registry, coveragePath) {
  const emptyMemberClasses = registry.classes
    .map((cls) => ({ className: cls.name, reason: emptyReason(cls) }))
    .filter((item) => item.reason);

  const report = {
    schemaVersion: 1,
    generatedFromRegistry: true,
    apiSource: registry.apiSource,
    totalClasses: registry.classes.length,
    totalMethods: registry.classes.reduce((sum, cls) => sum + cls.methods.length, 0),
    totalProperties: registry.classes.reduce((sum, cls) => sum + cls.properties.length, 0),
    totalSignals: registry.classes.reduce((sum, cls) => sum + cls.signals.length, 0),
    totalGlobalEnums: (registry.globalEnums || []).length,
    totalGlobalConstants: (registry.globalConstants || []).length,
    totalUtilityFunctions: (registry.utilityFunctions || []).length,
    totalBuiltinClasses: (registry.builtinClasses || []).length,
    totalBuiltinMethods: (registry.builtinClasses || []).reduce((sum, cls) => sum + (cls.methods || []).length, 0),
    totalBuiltinMembers: (registry.builtinClasses || []).reduce((sum, cls) => sum + (cls.members || []).length, 0),
    emptyMemberClasses,
  };

  fs.writeFileSync(coveragePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

module.exports = { writeCoverageReport };
