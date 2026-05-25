const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const packagePath = "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame";
const referenceDir =
  process.env.JSBRADGE_ALLOW_REFERENCE_DIR_OVERRIDE === "1" && process.env.JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR
    ? path.resolve(process.env.JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR)
    : path.join(root, ...packagePath.split("/"));
const defaultOutDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-wechat");

const requiredFiles = {
  gameJs: "game.js",
  gameJson: "game.json",
  puertsRuntime: "puerts-runtime.js",
  unityFramework: "webgl.wasm.framework.unityweb.js",
  projectConfig: "project.config.json",
  wasmCodeDir: "wasmcode",
  dataPackageDir: "data-package",
};

function parseArgs(argv) {
  const options = {
    outDir: defaultOutDir,
    noDevtools: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--out") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--out requires a directory argument.");
      }
      options.outDir = path.resolve(root, value);
      index += 1;
      continue;
    }

    if (arg === "--no-devtools") {
      options.noDevtools = true;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function collectRequiredFileStatus() {
  return Object.fromEntries(
    Object.entries(requiredFiles).map(([key, fileName]) => [
      key,
      fs.existsSync(path.join(referenceDir, fileName)),
    ]),
  );
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  if (!fs.existsSync(referenceDir) || !fs.statSync(referenceDir).isDirectory()) {
    console.error(`Puerts Unity WeChat reference package was not found: ${packagePath} (${referenceDir})`);
    process.exitCode = 1;
    return;
  }

  const files = collectRequiredFileStatus();
  const missingFiles = Object.entries(files)
    .filter(([, exists]) => !exists)
    .map(([key]) => requiredFiles[key]);

  if (missingFiles.length > 0) {
    console.error(`Puerts Unity WeChat reference package is missing required files: ${missingFiles.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const manifest = {
    kind: "puerts-unity-wechat-reference",
    generatedAt: new Date().toISOString(),
    packagePath,
    files,
    status: options.noDevtools ? "environment-blocked" : "pending-devtools-capture",
    blockedReason: options.noDevtools
      ? "Reference package exists, but WeChat DevTools capture was skipped by --no-devtools; no screenshot or runtime log was generated."
      : "Reference package exists. DevTools screenshot/runtime capture is still pending and was not attempted by this script.",
    expectedEvidenceFiles: ["reference-evidence.json", "screenshot.png", "runtime-log.json"],
  };

  fs.mkdirSync(options.outDir, { recursive: true });
  fs.writeFileSync(path.join(options.outDir, "reference-evidence.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

main();
