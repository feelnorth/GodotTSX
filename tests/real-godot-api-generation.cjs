const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dumpDir = path.join(root, ".godot-api-dumps", "4.6.2");
const dumpPath = path.join(dumpDir, "extension_api.json");
const tempRoot = path.join(root, ".generated-checks", "real-godot-api");
const tempJsCore = path.join(tempRoot, "js-core");
const generatedPath = path.join(tempJsCore, "generated", "godot.full.generated.ts");
const generatorPath = path.join(root, "tools", "generate-godot-api", "generate-godot-api.cjs");

const godotCandidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

function existsOrCommand(candidate) {
  return candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: "pipe",
    ...options,
  });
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
    throw new Error(`${command} ${args.join(" ")} exited with ${result.status}`);
  }
}

function ensureRealApiDump() {
  if (fs.existsSync(dumpPath)) {
    return;
  }

  const godot = godotCandidates.find(existsOrCommand);
  if (!godot) {
    throw new Error("Godot 4.6.2 executable not found. Set GODOT_BIN or keep a dumped .godot-api-dumps/4.6.2/extension_api.json.");
  }

  fs.mkdirSync(dumpDir, { recursive: true });
  run(godot, ["--headless", "--dump-extension-api"], { cwd: dumpDir });
  if (!fs.existsSync(dumpPath)) {
    throw new Error(`Godot did not produce ${dumpPath}`);
  }
}

function prepareTempTree() {
  const resolvedTempRoot = path.resolve(tempRoot);
  if (!resolvedTempRoot.startsWith(root)) {
    throw new Error(`Refusing to clean outside project: ${resolvedTempRoot}`);
  }

  fs.rmSync(resolvedTempRoot, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(generatedPath), { recursive: true });
  fs.writeFileSync(
    path.join(tempJsCore, "godot-api.ts"),
    'export * from "../../../js-core/godot-api.js";\n',
  );
  fs.writeFileSync(
    path.join(tempJsCore, "puerts-style-runtime.ts"),
    'export * from "../../../js-core/puerts-style-runtime.js";\n',
  );
}

ensureRealApiDump();

const api = JSON.parse(fs.readFileSync(dumpPath, "utf8"));
const version = api.header ?? api.version ?? {};
console.log(
  `Validating Godot API ${version.version_full_name ?? `${version.version_major}.${version.version_minor}.${version.version_patch}`} ` +
    `classes=${api.classes?.length ?? 0} singletons=${api.singletons?.length ?? 0}`,
);

prepareTempTree();
run(process.execPath, [generatorPath, dumpPath, generatedPath]);

const tsc = process.platform === "win32" ? "tsc.cmd" : "tsc";
run(
  tsc,
  [
    "--noEmit",
    "--target",
    "ES2020",
    "--module",
    "ES2020",
    "--moduleResolution",
    "node",
    "--strict",
    "--skipLibCheck",
    generatedPath,
  ],
  {
    env: {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=4096`.trim(),
    },
    shell: process.platform === "win32",
  },
);

console.log("Real Godot API generation validation passed.");
