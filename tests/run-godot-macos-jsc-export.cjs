const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const stagedProjectPath = path.join(root, ".generated-checks", "native-runtime-variant", "macos-jsc-project");
const output = path.join(projectPath, "build", "macos-jsc", "JsBradge.zip");
const outputDir = path.dirname(output);
const nativeRuntimeDir = path.join(root, "native", "jsbradge_runtime");
const extensionApiPath = path.join(root, "extension_api.json");
const stageTool = path.join(root, "tools", "native-runtime-variant", "stage-native-runtime-variant.cjs");
const GODOT_CPP_REF = process.env.GODOT_CPP_REF || "6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d";
const macosJscReleaseDir = path.join(projectPath, "addons", "jsbradge_runtime", "bin", "macos", "release-javascriptcore");
const macosJscNativeDylib = path.join(macosJscReleaseDir, "libjsbradge_runtime.dylib");

if (process.platform !== "darwin") {
  throw new Error("macOS JavaScriptCore 导出需要在 macOS runner 上执行。code=macos_jsc_export_requires_macos_runner");
}

withGodotProjectLock(projectPath, () => {
  const godot = resolveGodotExecutable();
  ensureExtensionApi(godot);
  ensureMacosJscNativeRuntime();
  assert.ok(fs.existsSync(macosJscNativeDylib), `macos_jsc_native_runtime_missing: ${macosJscNativeDylib}`);

  stageMacosJscProject();
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const result = spawnSync(godot, [
    "--headless",
    "--path",
    stagedProjectPath,
    "--export-release",
    "macOS JavaScriptCore",
    output,
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 300000,
  });

  writeProcessOutput(result);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(output), `缺少 macOS JavaScriptCore 导出产物：${output}`);
  validateMacosExport(output, result.stdout + result.stderr);
  console.log("Godot macOS JavaScriptCore 导出通过。runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
});

function resolveGodotExecutable() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    path.join(root, ".tools", "godot", "Godot.app", "Contents", "MacOS", "Godot"),
    "godot",
    "godot4",
  ].filter(Boolean);
  const found = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
  assert.ok(found, "缺少 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");
  return found;
}

function ensureExtensionApi(godot) {
  if (fs.existsSync(extensionApiPath)) return;
  const result = spawnSync(godot, ["--headless", "--dump-extension-api"], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
  });
  writeProcessOutput(result);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(extensionApiPath), `extension_api_dump_missing: ${extensionApiPath}`);
}

function ensureGodotCpp() {
  const candidates = [
    process.env.GODOT_CPP_DIR,
    path.join(nativeRuntimeDir, "godot-cpp"),
    path.join(root, ".tools", "godot-cpp"),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "SConstruct"))) {
      assertPinnedGodotCpp(candidate);
      return candidate;
    }
  }

  const bootstrapDir = path.join(root, ".tools", "godot-cpp");
  if (fs.existsSync(bootstrapDir)) {
    throw new Error(`godot_cpp_invalid_checkout: ${bootstrapDir}`);
  }

  fs.mkdirSync(path.dirname(bootstrapDir), { recursive: true });
  runChecked("git", ["init", bootstrapDir], root, 120000);
  runChecked("git", ["-C", bootstrapDir, "remote", "add", "origin", "https://github.com/godotengine/godot-cpp.git"], root, 120000);
  runChecked("git", ["-C", bootstrapDir, "fetch", "--depth", "1", "origin", GODOT_CPP_REF], root, 240000);
  runChecked("git", ["-C", bootstrapDir, "checkout", "--detach", "FETCH_HEAD"], root, 120000);
  assertPinnedGodotCpp(bootstrapDir);
  assert.ok(fs.existsSync(path.join(bootstrapDir, "SConstruct")), `godot_cpp_bootstrap_failed: ${bootstrapDir}`);
  return bootstrapDir;
}

function ensureMacosJscNativeRuntime() {
  if (fs.existsSync(macosJscNativeDylib)) return;
  const godotCppDir = ensureGodotCpp();
  runPythonChecked([
    "-m",
    "SCons",
    "-C",
    nativeRuntimeDir,
    "target=template_release",
    "platform=macos",
    "runtime_variant=javascriptcore",
    `custom_api_file=${extensionApiPath}`,
    `godot_cpp_dir=${godotCppDir}`,
  ], 600000);
}

function stageMacosJscProject() {
  runChecked(process.execPath, [
    stageTool,
    "--project", projectPath,
    "--output-dir", stagedProjectPath,
    "--platform", "macos",
    "--engine", "javascriptcore",
    "--configuration", "release",
    "--arch", "universal",
    "--native-target-smoke",
  ], root, 300000);
}

function validateMacosExport(filePath, exportLog) {
  const inspectDir = path.join(outputDir, "macos-inspect");
  fs.rmSync(inspectDir, { recursive: true, force: true });
  fs.mkdirSync(inspectDir, { recursive: true });
  runChecked("unzip", ["-q", filePath, "-d", inspectDir], root, 120000);
  const appDir = findFile(inspectDir, filePath => filePath.endsWith(".app"));
  assert.ok(appDir, "macos_app_bundle_missing");
  const dylib = findFile(appDir, filePath => path.basename(filePath) === "libjsbradge_runtime.dylib");
  assert.ok(dylib, "macos_jsbradge_runtime_dylib_missing");
  const strings = runChecked("strings", [dylib], root, 120000, { echo: false });
  assert.match(strings.stdout, /jsbradge_runtime_library_init|JsBradgeRuntime|JavaScriptCore|javascriptcore/);
  assert.match(exportLog, /macOS|export/i);
}

function findFile(startDir, predicate) {
  const stack = [startDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (predicate(current, stat)) return current;
    if (!stat.isDirectory()) continue;
    for (const entry of fs.readdirSync(current)) {
      stack.push(path.join(current, entry));
    }
  }
  return null;
}

function runPythonChecked(args, timeout) {
  const pythonCandidates = [process.env.PYTHON_BIN, "python3", "python"].filter(Boolean);
  const errors = [];
  for (const python of pythonCandidates) {
    const result = spawnSync(python, args, { cwd: root, encoding: "utf8", timeout });
    writeProcessOutput(result);
    if (!result.error && result.status === 0) return result;
    errors.push(`${python}: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    if (process.env.PYTHON_BIN) break;
  }
  throw new Error(`python_command_failed:\n${errors.join("\n")}`);
}

function runChecked(command, args, cwd, timeout, options = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout });
  if (options.echo !== false) writeProcessOutput(result);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function assertPinnedGodotCpp(godotCppDir) {
  assert.ok(
    fs.existsSync(path.join(godotCppDir, ".git")),
    `godot_cpp_checkout_must_be_git_pinned: ${godotCppDir}. 请将 GODOT_CPP_DIR 指向提交 ${GODOT_CPP_REF} 的 godot-cpp checkout，或让 runner 初始化 .tools/godot-cpp。`,
  );
  const result = runChecked("git", ["-C", godotCppDir, "rev-parse", "HEAD"], root, 30000, { echo: false });
  assert.equal(result.stdout.trim(), GODOT_CPP_REF, `godot_cpp_ref_mismatch: expected ${GODOT_CPP_REF}`);
}

function writeProcessOutput(result) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
}
