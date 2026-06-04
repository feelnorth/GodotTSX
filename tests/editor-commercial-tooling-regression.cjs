#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const creator = fs.readFileSync(path.join(root, "tools/jsbradge-editor/create-ts-script.cjs"), "utf8");
const validator = fs.readFileSync(path.join(root, "tools/jsbradge-editor/validate-commercial-authoring.cjs"), "utf8");

assert.match(creator, /@jsbradge class/);
assert.match(creator, /@jsbradge manifest/);
assert.match(creator, /@jsbradge exports/);
assert.match(creator, /jsbradge\.bundle\.json/);
assert.match(validator, /validateManifest/);
assert.match(validator, /validateScriptMetadata/);
assert.match(validator, /businessLogicOwner/);
assert.match(validator, /typescript/);
assert.match(validator, /resolveGodotResourcePath/);
assert.match(validator, /process\.exitCode = 1/);

console.log("Editor commercial tooling regression passed.");
