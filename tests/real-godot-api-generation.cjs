const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  listGeneratedTypedBindingCppFiles,
} = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const dumpDir = path.join(root, ".godot-api-dumps", "4.6.2");
const dumpPath = path.join(dumpDir, "extension_api.json");
const tempRoot = path.join(root, ".generated-checks", "real-godot-api");
const tempJsCore = path.join(tempRoot, "js-core");
const generatedDir = path.join(tempJsCore, "generated");
const generatedPath = path.join(generatedDir, "godot.typed.generated.ts");
const typedApiPath = path.join(tempRoot, "extension_api.with-godottsx-extensions.json");
const generatorPath = path.join(root, "tools", "generate-godot-typed-bindings", "generate-godot-typed-bindings.cjs");
const exposurePath = path.join(root, "api-fixtures", "godot-typed-binding-exposure.sample.json");
const apiFixturePath = path.join(root, "api-fixtures", "godot-extension-api.sample.json");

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
  fs.mkdirSync(generatedDir, { recursive: true });
  fs.writeFileSync(
    path.join(tempJsCore, "godot-typed-api.ts"),
    'export * from "../../../js-core/godot-typed-api.js";\n',
  );
  fs.writeFileSync(
    path.join(tempJsCore, "godot-runtime-context.ts"),
    'export * from "../../../js-core/godot-runtime-context.js";\n',
  );
  fs.writeFileSync(
    path.join(tempJsCore, "godot-variant-types.ts"),
    'export * from "../../../js-core/godot-variant-types.js";\n',
  );
}

function addGodotTSXExtensionMembers(api) {
  const extendedApi = JSON.parse(JSON.stringify(api));
  const exposure = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
  const sampleApi = JSON.parse(fs.readFileSync(apiFixturePath, "utf8"));
  const realInputClass = (extendedApi.classes || []).find((cls) => cls.name === "Input");
  const sampleInputClass = (sampleApi.classes || []).find((cls) => cls.name === "Input");
  if (!realInputClass || !sampleInputClass) {
    throw new Error("Input class must exist in both real API dump and GodotTSX sample API fixture.");
  }

  const exposedInputMethods = new Set(exposure.classes?.Input?.methods || []);
  const realInputMethodNames = new Set((realInputClass.methods || []).map((method) => method.name));
  const sampleInputMethods = new Map((sampleInputClass.methods || []).map((method) => [method.name, method]));
  for (const methodName of exposedInputMethods) {
    if (realInputMethodNames.has(methodName)) {
      continue;
    }
    const extensionMethod = sampleInputMethods.get(methodName);
    if (!extensionMethod) {
      throw new Error(`GodotTSX Input extension method is missing from sample API fixture: ${methodName}`);
    }
    realInputClass.methods = realInputClass.methods || [];
    realInputClass.methods.push({
      ...extensionMethod,
      godottsxExtension: true,
      extensionOwner: "GodotTSXRuntime.typed.input",
    });
    realInputMethodNames.add(methodName);
  }
  return extendedApi;
}

ensureRealApiDump();

const api = JSON.parse(fs.readFileSync(dumpPath, "utf8"));
const version = api.header ?? api.version ?? {};
console.log(
  `Validating Godot API ${version.version_full_name ?? `${version.version_major}.${version.version_minor}.${version.version_patch}`} ` +
    `classes=${api.classes?.length ?? 0} singletons=${api.singletons?.length ?? 0}`,
);

prepareTempTree();
fs.writeFileSync(typedApiPath, `${JSON.stringify(addGodotTSXExtensionMembers(api), null, 2)}\n`, "utf8");
run(process.execPath, [generatorPath, typedApiPath, generatedDir, exposurePath]);

for (const fileName of [
  "godot.typed.ids.ts",
  "godot.typed.generated.ts",
  "godot_typed_binding_ids.h",
  "godot_typed_bindings.h",
  "godot_typed_bindings.cpp",
  "godot-typed-abi.manifest.json",
  "godot-typed-binding-report.json",
]) {
  const generatedFile = path.join(generatedDir, fileName);
  if (!fs.existsSync(generatedFile)) {
    throw new Error(`Typed generator did not produce ${generatedFile}`);
  }
}
listGeneratedTypedBindingCppFiles(generatedDir);

const report = JSON.parse(fs.readFileSync(path.join(generatedDir, "godot-typed-binding-report.json"), "utf8"));
if (report.failClosed !== true) {
  throw new Error("Real Godot typed API generation must remain fail-closed.");
}
if ((report.generatedClasses ?? 0) < 28 || (report.generatedMethods ?? 0) < 35) {
  throw new Error(`Real Godot typed API generation coverage is below commercial baseline: ${JSON.stringify(report)}`);
}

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

console.log("Real Godot typed API generation validation passed.");
