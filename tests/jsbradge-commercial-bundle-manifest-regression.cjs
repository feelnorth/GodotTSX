#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  resolveManifestPath,
  validateJsBradgeBundleManifest,
} = require("../tools/jsbradge-bundle-manifest/validate-jsbradge-bundle-manifest.cjs");

const root = path.resolve(__dirname, "..");
const projectRoot = path.join(root, "godot-js-bridge-demo");
const sampleManifestPath = path.join(root, "sample-game/commercial-ts-authoring/jsbradge.bundle.json");
const sampleScriptPath = path.join(projectRoot, "scripts/ts/CommercialAuthoringDemo.ts");

assert.equal(
  resolveManifestPath({
    root,
    projectPath: projectRoot,
    manifestPath: sampleManifestPath,
    value: "res://scripts/ts/CommercialAuthoringDemo.ts",
  }),
  sampleScriptPath,
);

const sampleManifest = validateJsBradgeBundleManifest({
  root,
  projectPath: projectRoot,
  manifestPath: sampleManifestPath,
});
const sampleEntryPath = path.join(path.dirname(sampleManifestPath), sampleManifest.entry);
assert.equal(sampleManifest.name, "commercial-ts-authoring");
assert.equal(sampleManifest.entry, "entry.js");
assert.ok(fs.existsSync(sampleEntryPath), "Commercial TS bundle entry must exist on disk.");
assert.equal(sampleManifest.owner, "typescript");
assert.equal(sampleManifest.scripts[0].className, "CommercialAuthoringDemo");
assert.equal(sampleManifest.scripts[0].source, "res://scripts/ts/CommercialAuthoringDemo.ts");
assert.ok(sampleManifest.platforms.includes("wechat"));
assert.ok(sampleManifest.platforms.includes("douyin"));

const sampleSource = fs.readFileSync(sampleScriptPath, "utf8");
assert.match(sampleSource, /@jsbradge class CommercialAuthoringDemo/);
assert.match(
  sampleSource,
  /@jsbradge manifest res:\/\/\.\.\/sample-game\/commercial-ts-authoring\/jsbradge\.bundle\.json/,
);
assert.match(sampleSource, /@jsbradge owner typescript/);
assert.match(sampleSource, /@jsbradge exports speed:number,enabled:boolean/);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_name_missing/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-entry",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_entry_missing/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-entry-file",
      entry: "missing-entry.js",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_entry_not_found/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "bad-owner",
      entry: "entry.js",
      owner: "gdscript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_owner_invalid/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "empty-scripts",
      entry: "entry.js",
      owner: "typescript",
      scripts: [],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_scripts_empty/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-platforms",
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
    },
  }),
  /jsbradge_bundle_platforms_invalid/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-platform",
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo", source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat"],
    },
  }),
  /jsbradge_bundle_platforms_invalid/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-class-name",
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ source: "res://scripts/ts/CommercialAuthoringDemo.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_script_class_name_missing/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-script-source",
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ className: "CommercialAuthoringDemo" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_script_source_missing/,
);

assert.throws(
  () => validateJsBradgeBundleManifest({
    root,
    manifestPath: sampleManifestPath,
    manifest: {
      name: "missing-source",
      entry: "entry.js",
      owner: "typescript",
      scripts: [{ className: "MissingScript", source: "res://scripts/ts/MissingScript.ts" }],
      platforms: ["wechat", "douyin"],
    },
  }),
  /jsbradge_bundle_script_not_found/,
);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-bundle-manifest-"));
const relativeScriptPath = path.join(tmp, "RelativeScript.ts");
fs.writeFileSync(relativeScriptPath, "export class RelativeScript {}\n", "utf8");
fs.writeFileSync(path.join(tmp, "entry.js"), "globalThis.RelativeScript = class RelativeScript {};\n", "utf8");
const relativeManifestPath = path.join(tmp, "jsbradge.bundle.json");
assert.equal(
  resolveManifestPath({
    root,
    manifestPath: relativeManifestPath,
    value: "RelativeScript.ts",
  }),
  relativeScriptPath,
);
validateJsBradgeBundleManifest({
  root,
  manifestPath: relativeManifestPath,
  manifest: {
    name: "relative-script",
    entry: "entry.js",
    owner: "typescript",
    scripts: [{ className: "RelativeScript", source: "RelativeScript.ts" }],
    platforms: ["wechat", "douyin"],
  },
});

console.log("Commercial TS bundle manifest regression passed.");
