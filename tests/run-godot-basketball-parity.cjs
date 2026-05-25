#!/usr/bin/env node
"use strict";

const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const generatedDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-unity");
const manifestPath = path.join(generatedDir, "reference-manifest.json");

fs.mkdirSync(generatedDir, { recursive: true });

run(process.execPath, ["tools/puerts-basketball-reference/build-reference-manifest.cjs", "--out", generatedDir], {
  cwd: root,
  env: process.env,
});

if (!fs.existsSync(manifestPath)) {
  throw new Error(`Reference manifest missing: ${manifestPath}`);
}

run(process.execPath, ["tests/run-godot-basketball-validation.cjs"], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_BASKETBALL_REFERENCE_MANIFEST: manifestPath,
  },
});

console.log("Godot Basketball parity validation passed.");

function run(command, args, options) {
  const result = childProcess.spawnSync(command, args, {
    ...options,
    encoding: "utf8",
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with cwd: ${options.cwd}, status: ${result.status}, signal: ${result.signal}`,
    );
  }
}
