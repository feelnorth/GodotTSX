#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeFileStrict(file, content) {
  if (fs.existsSync(file)) throw new Error(`file_exists:${file}`);
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content, "utf8");
}

function main(argv) {
  const className = argv[2];
  const outDir = argv[3] || "sample-game/editor-commercial-flow/generated";
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(className || "")) {
    throw new Error("className must be PascalCase");
  }

  const scriptPath = path.join(outDir, `${className}.ts`);
  const entryPath = path.join(outDir, "entry.js");
  const manifestPath = path.join(outDir, "godottsx.bundle.json");
  const manifestForGodot = `res://../${manifestPath.replace(/\\/g, "/")}`;

  writeFileStrict(scriptPath, `import { GodotBehaviour, InputEvent, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "${className}", base: "Node", manifest: "${manifestForGodot}", runtime: "../GodotTSXRuntime" })
export class ${className} extends GodotBehaviour {
  @gdexport({ type: "float" })
  speed = 4.5;

  @gdexport("bool")
  enabled = true;

  _ready(): void {}
  _process(_delta: number): void {}
  _physics_process(_delta: number): void {}
  _input(_event: InputEvent): void {}
  _exit_tree(): void {}
}
`);

  writeFileStrict(entryPath, `class ${className} {
  _ready() { return { event: "ready" }; }
  _process(delta) { return { event: "process", delta: delta || 0 }; }
  _physics_process(delta) { return { event: "physicsProcess", delta: delta || 0 }; }
  _input(event) { return { event: "input", input: event || null }; }
  _exit_tree() { return { event: "exitTree" }; }
}
globalThis.${className} = ${className};
`);

  writeFileStrict(manifestPath, JSON.stringify({
    name: path.basename(outDir),
    entry: "entry.js",
    factory: "createGodotJsBehaviourHost",
    moduleFormat: "global",
    resources: ["entry.js"],
    sourceMap: false,
    runtimeContract: "godottsx-jsenv-v1",
    supportedBackends: ["v8", "wechat-jsvm", "douyin-jsvm"],
    businessLogicOwner: "typescript",
    scripts: [{ className, source: `${className}.ts` }],
  }, null, 2) + "\n");

  console.log(`created:${scriptPath}`);
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
