#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const exposurePath = path.join(root, "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json");
const profilePath = path.join(root, "tools/godot-full-api-registry/full-api.profile.json");

const exposure = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));

profile.fastPathProfile.legacyTypedMemberIds = {
  classIds: exposure.classIds,
  methodIds: exposure.methodIds,
  propertyIds: exposure.propertyIds,
  signalIds: exposure.signalIds || {},
};
profile.fastPathProfile.variantSlowPathMembers = exposure.variantSlowPathMembers || [];
profile.packageTrimProfile.legacyCommercialSubset = Object.keys(exposure.classes || {});

fs.writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`, "utf8");
console.log(`Profile migrated from legacy exposure: ${path.relative(root, profilePath)}`);
