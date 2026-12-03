#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tsconfigPath = path.join(root, "tsconfig.json");
const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, "utf8"));
const outDir = tsconfig.compilerOptions?.outDir;

if (typeof outDir !== "string" || outDir.length === 0) {
  throw new Error("tsconfig.compilerOptions.outDir must be configured before cleaning TypeScript output.");
}

const resolvedOutDir = path.resolve(root, outDir);
const relativeOutDir = path.relative(root, resolvedOutDir);

if (
  relativeOutDir.length === 0 ||
  relativeOutDir.startsWith("..") ||
  path.isAbsolute(relativeOutDir)
) {
  throw new Error(`Refusing to clean TypeScript outDir outside the repository: ${resolvedOutDir}`);
}

fs.rmSync(resolvedOutDir, {
  recursive: true,
  force: true,
  maxRetries: 30,
  retryDelay: 100,
});
