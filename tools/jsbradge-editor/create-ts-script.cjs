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
  const manifestPath = path.join(outDir, "jsbradge.bundle.json");
  const manifestForGodot = `res://../${manifestPath.replace(/\\/g, "/")}`;

  writeFileStrict(scriptPath, `// @jsbradge class ${className}
// @jsbradge manifest ${manifestForGodot}
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number=4.5,enabled:boolean=true

export class ${className} {
  start(context) {}
  update(context) {}
  physicsUpdate(context) {}
  input(context) {}
  dispose() {}
}
`);

  writeFileStrict(entryPath, `class ${className} {
  start(context) { return { event: "start", nodePath: context.nodePath || "" }; }
  update(context) { return { event: "update", delta: context.delta || 0 }; }
  physicsUpdate(context) { return { event: "physicsUpdate", delta: context.delta || 0 }; }
  input(context) { return { event: "input", input: context.input || null }; }
  dispose() { return { event: "dispose" }; }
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
    runtimeContract: "jsbradge-jsenv-v1",
    supportedBackends: ["quickjs-ng", "wechat-jsvm", "douyin-jsvm", "nodejs"],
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
