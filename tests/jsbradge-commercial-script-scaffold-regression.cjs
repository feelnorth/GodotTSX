#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-authoring-"));
const scriptPath = path.join(tmp, "PlayerController.ts");
const manifestPath = path.join(tmp, "jsbradge.bundle.json");

const result = childProcess.spawnSync(
  process.execPath,
  [
    path.join(root, "tools/create-jsbradge-script/create-jsbradge-script.cjs"),
    "--class",
    "PlayerController",
    "--script",
    scriptPath,
    "--manifest",
    manifestPath,
    "--runtime",
    "../../JsBradgeRuntime",
  ],
  { cwd: root, encoding: "utf8" },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0);

const source = fs.readFileSync(scriptPath, "utf8");
assert.match(source, /@jsbradge class PlayerController/);
assert.match(source, /@jsbradge owner typescript/);
assert.match(source, /@jsbradge lifecycle start,update,physics_update,input,dispose/);
assert.match(source, /export class PlayerController/);
assert.match(source, /physicsUpdate\(context\)/);

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.owner, "typescript");
assert.equal(manifest.scripts[0].className, "PlayerController");
assert.equal(manifest.scripts[0].source, scriptPath.replace(/\\/g, "/"));
assert.deepEqual(manifest.platforms, ["editor", "windows", "android", "ios", "wechat", "douyin"]);

const guide = fs.readFileSync(path.join(root, "docs/project/commercial-ts-authoring-guide.md"), "utf8");
assert.match(guide, /^# 商业 TS Authoring 指南/m);
assert.match(guide, /@jsbradge owner typescript/);
assert.match(guide, /jsbradge_manifest_missing/);
assert.doesNotMatch(guide, /TBD|TODO|待定/);

console.log("Commercial TS script scaffold regression passed.");
