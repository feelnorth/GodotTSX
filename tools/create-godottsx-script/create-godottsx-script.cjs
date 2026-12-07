#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const args = parseArgs(process.argv.slice(2));
const className = requireValue(args.class, "--class");
const scriptPathValue = requireValue(args.script, "--script");
const manifestResourcePath = requireValue(args.manifest, "--manifest");
const scriptPath = path.resolve(scriptPathValue);
const resourceScriptPath = requireValue(args["resource-script"], "--resource-script");
const manifestFilePath = resolveManifestFilePath(args["manifest-file"], manifestResourcePath);
const runtimePath = args.runtime || "../../GodotTSXRuntime";
const lifecycle = "start,update,physics_update,input,dispose";

if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(className)) {
  throw new Error("godottsx_class_name_invalid");
}

fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
fs.mkdirSync(path.dirname(manifestFilePath), { recursive: true });
fs.writeFileSync(scriptPath, renderScript({ className, manifestResourcePath, runtimePath, lifecycle }), "utf8");
fs.writeFileSync(
  manifestFilePath,
  JSON.stringify(renderManifest({ className, resourceScriptPath }), null, 2) + "\n",
  "utf8",
);

console.log(`Commercial TS script generated: ${scriptPath}`);
console.log(`Commercial bundle manifest generated: ${manifestFilePath}`);

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key || !key.startsWith("--") || value === undefined) {
      throw new Error(`invalid_argument: ${key || ""}`);
    }
    result[key.slice(2)] = value;
  }
  return result;
}

function requireValue(value, name) {
  if (!value) throw new Error(`missing_argument: ${name}`);
  return value;
}

function resolveManifestFilePath(manifestFileArg, manifestResourcePath) {
  if (manifestFileArg) return path.resolve(manifestFileArg);
  if (manifestResourcePath.startsWith("res://")) {
    throw new Error("missing_argument: --manifest-file");
  }
  return path.resolve(manifestResourcePath);
}

function renderScript({ className, manifestResourcePath, runtimePath, lifecycle }) {
  const normalizedManifest = manifestResourcePath.replace(/\\/g, "/");
  const lcList = lifecycle.split(",").map((s) => `"${s.trim()}"`).join(", ");
  return [
    'import { Node3D, gdclass } from "godottsx/godot";',
    "",
    `@gdclass({ name: "${className}", base: "Node3D", manifest: "${normalizedManifest}", runtime: "${runtimePath}", lifecycle: [${lcList}] })`,
    `export class ${className} {`,
    "  runtimeRoot;",
    "",
    "  start(context) {",
    "    const owner = context && (context.owner || context.node || context.root);",
    "    if (!owner || typeof owner.addChild !== \"function\") return;",
    "    const runtimeRoot = new Node3D();",
    `    runtimeRoot.name = "${className}RuntimeRoot";`,
    "    owner.addChild(runtimeRoot);",
    "    this.runtimeRoot = runtimeRoot;",
    "  }",
    "  update(context) {}",
    "  physicsUpdate(context) {}",
    "  input(context) {}",
    "  dispose(context) {}",
    "}",
    "",
  ].join("\n");
}

function renderManifest({ className, resourceScriptPath }) {
  return {
    name: className,
    entry: "entry.js",
    owner: "typescript",
    scripts: [{ className, source: resourceScriptPath.replace(/\\/g, "/") }],
    platforms: ["editor", "windows", "android", "ios", "wechat", "douyin"],
  };
}
