#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const args = parseArgs(process.argv.slice(2));
const className = requireValue(args.class, "--class");
const scriptPath = path.resolve(requireValue(args.script, "--script"));
const manifestPath = path.resolve(requireValue(args.manifest, "--manifest"));
const runtimePath = args.runtime || "../../JsBradgeRuntime";
const lifecycle = "start,update,physics_update,input,dispose";

if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(className)) {
  throw new Error("jsbradge_class_name_invalid");
}

fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(scriptPath, renderScript({ className, manifestPath, runtimePath, lifecycle }), "utf8");
fs.writeFileSync(manifestPath, JSON.stringify(renderManifest({ className, scriptPath }), null, 2) + "\n", "utf8");

console.log(`Commercial TS script generated: ${scriptPath}`);
console.log(`Commercial bundle manifest generated: ${manifestPath}`);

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

function renderScript({ className, manifestPath, runtimePath, lifecycle }) {
  const normalizedManifest = manifestPath.replace(/\\/g, "/");
  return [
    `// @jsbradge class ${className}`,
    `// @jsbradge manifest ${normalizedManifest}`,
    `// @jsbradge runtime ${runtimePath}`,
    `// @jsbradge lifecycle ${lifecycle}`,
    "// @jsbradge owner typescript",
    "",
    `export class ${className} {`,
    "  start(context) {}",
    "  update(context) {}",
    "  physicsUpdate(context) {}",
    "  input(context) {}",
    "  dispose(context) {}",
    "}",
    "",
  ].join("\n");
}

function renderManifest({ className, scriptPath }) {
  return {
    name: className,
    entry: "entry.js",
    owner: "typescript",
    scripts: [{ className, source: scriptPath.replace(/\\/g, "/") }],
    platforms: ["editor", "windows", "android", "ios", "wechat", "douyin"],
  };
}
