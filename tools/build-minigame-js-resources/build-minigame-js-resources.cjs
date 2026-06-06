const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

function buildMiniGameJsResources(options = {}) {
  const root = options.root || path.resolve(__dirname, "..", "..");
  const sourceDir = path.resolve(root, options.sourceDir || process.env.JSBRADGE_MINIGAME_RESOURCE_SOURCE_DIR || "sample-game/minigame");
  const outputDir = path.resolve(root, options.outputDir || process.env.JSBRADGE_MINIGAME_RESOURCE_OUTPUT_DIR || "godot-js-bridge-demo/build/wechatgame/puerts_minigame_js_resources");
  const logger = typeof options.logger === "function" ? options.logger : () => {};
  const commercial = options.commercial === true;

  fs.mkdirSync(outputDir, { recursive: true });
  if (!fs.existsSync(sourceDir)) {
    if (commercial) {
      throw new Error(`Commercial mini-game JS resources source directory is missing: ${sourceDir}`);
    }
    writeDefaultResource(outputDir);
    writeManifest(outputDir, {
      sourceDir,
      mode: "default",
      commercial,
      defaultResourceGenerated: true,
      resources: ["entry.mjs.js"],
    });
    logger(`Mini-game JS resources generated from default entry: ${outputDir}`);
    return { sourceDir, outputDir, mode: "default", commercial, defaultResourceGenerated: true, resources: ["entry.mjs.js"] };
  }

  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-minigame-resources-"));
  try {
    const tsconfigPath = path.join(sourceDir, "tsconfig.json");
    let compiledDir = sourceDir;
    let mode = "copy";
    if (fs.existsSync(tsconfigPath)) {
      runTsc(root, sourceDir, buildDir, tsconfigPath);
      compiledDir = buildDir;
      mode = "tsc";
    }

    const resources = copyJavaScriptResources(compiledDir, outputDir);
    if (resources.length === 0) {
      if (commercial) {
        throw new Error(`Commercial mini-game JS resources build produced no JavaScript files: ${sourceDir}`);
      }
      writeDefaultResource(outputDir);
      resources.push("entry.mjs.js");
      mode = `${mode}+default`;
    }
    ensurePuertsMjsEntryAlias(outputDir, resources);
    writeManifest(outputDir, {
      sourceDir,
      mode,
      commercial,
      defaultResourceGenerated: mode.includes("default"),
      resources: resources.slice().sort(),
    });
    logger(`Mini-game JS resources generated: ${resources.length} file(s) -> ${outputDir}`);
    return { sourceDir, outputDir, mode, commercial, defaultResourceGenerated: mode.includes("default"), resources: resources.slice().sort() };
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function runTsc(root, sourceDir, buildDir, tsconfigPath) {
  const result = runFirstAvailableTsc(root, ["-p", tsconfigPath, "--outDir", buildDir, "--rootDir", sourceDir]);
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`TypeScript mini-game resource build failed with exit code ${result.status}.`);
  }
}

function runFirstAvailableTsc(root, args) {
  const candidates = createTscCandidates(root);
  let lastError = null;
  for (const candidate of candidates) {
    const result = childProcess.spawnSync(candidate.command, candidate.args.concat(args), {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
    });
    if (result.error && (result.error.code === "ENOENT" || result.error.code === "EINVAL")) {
      lastError = result.error;
      continue;
    }
    if (result.error) {
      throw result.error;
    }
    return result;
  }
  throw lastError || new Error("Unable to find a TypeScript compiler executable.");
}

function createTscCandidates(root) {
  const candidates = [];
  const localBin = path.join(root, "node_modules", ".bin");
  if (process.platform === "win32") {
    pushExistingCommand(candidates, path.join(localBin, "tsc.cmd"));
    candidates.push({ command: "npm.cmd", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "npm", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "tsc.cmd", args: [] });
    candidates.push({ command: "cmd.exe", args: ["/d", "/s", "/c", "tsc"] });
    candidates.push({ command: "tsc", args: [] });
  } else {
    pushExistingCommand(candidates, path.join(localBin, "tsc"));
    candidates.push({ command: "npm", args: ["exec", "--", "tsc"] });
    candidates.push({ command: "tsc", args: [] });
  }
  return candidates;
}

function pushExistingCommand(candidates, command) {
  if (fs.existsSync(command)) {
    candidates.push({ command, args: [] });
  }
}

function copyJavaScriptResources(sourceDir, outputDir) {
  const resources = [];
  for (const filePath of walkFiles(sourceDir)) {
    const ext = path.extname(filePath).toLowerCase();
    if (![".js", ".mjs", ".cjs"].includes(ext)) {
      continue;
    }
    const relative = path.relative(sourceDir, filePath).replace(/\\/g, "/");
    const targetRelative = relative.endsWith(".js") ? relative : `${relative}.js`;
    const target = path.join(outputDir, targetRelative);
    assertInside(target, outputDir);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(filePath, target);
    resources.push(targetRelative);
  }
  return resources;
}

function ensurePuertsMjsEntryAlias(outputDir, resources) {
  if (resources.includes("entry.mjs.js")) {
    return;
  }
  const entryJs = path.join(outputDir, "entry.js");
  if (!fs.existsSync(entryJs)) {
    return;
  }
  fs.copyFileSync(entryJs, path.join(outputDir, "entry.mjs.js"));
  resources.push("entry.mjs.js");
}

function writeDefaultResource(outputDir) {
  fs.writeFileSync(path.join(outputDir, "entry.mjs.js"), createDefaultMiniGameEntrySource(), "utf8");
}

function createDefaultMiniGameEntrySource() {
  return `"use strict";

function createGodotBasketballVisualSpec() {
  return {
    name: "godot-basketball-visual-demo",
    source: "puerts-basketball-style-godot-visual",
    title: "Puerts-style Godot WX visual bridge",
    courtColor: { r: 0.06, g: 0.37, b: 0.32, a: 1.0 },
    hoopColor: { r: 0.18, g: 0.77, b: 0.71, a: 1.0 },
    ballColor: { r: 1.0, g: 0.55, b: 0.08, a: 1.0 },
    powerColor: { r: 0.98, g: 0.86, b: 0.24, a: 1.0 }
  };
}

module.exports = {
  createGodotBasketballVisualSpec
};
`;
}

function writeManifest(outputDir, manifest) {
  fs.writeFileSync(
    path.join(outputDir, "jsbradge.minigame-resources.json"),
    `${JSON.stringify({
      generatedBy: "JsBradge build-minigame-js-resources",
      generatedAt: new Date().toISOString(),
      ...manifest,
    }, null, 2)}\n`,
    "utf8",
  );
}

function walkFiles(dir) {
  const result = [];
  if (!fs.existsSync(dir)) {
    return result;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function assertInside(target, container) {
  const relative = path.relative(container, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside ${container}: ${target}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  buildMiniGameJsResources({
    sourceDir: args.sourceDir,
    outputDir: args.outputDir,
    logger: message => console.log(message),
  });
}

function parseArgs(args) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--src") {
      parsed.sourceDir = args[++index];
    } else if (arg === "--out") {
      parsed.outputDir = args[++index];
    } else if (arg === "--help") {
      console.log("Usage: node tools/build-minigame-js-resources/build-minigame-js-resources.cjs [--src DIR] [--out DIR]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}

if (require.main === module) {
  main();
}

module.exports = {
  buildMiniGameJsResources,
  createDefaultMiniGameEntrySource,
};
