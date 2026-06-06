const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const output = path.join(projectPath, "build", "ios-embedded-js", "JsBradge.ipa");
const outputDir = path.dirname(output);
const nativeRuntimeDir = path.join(root, "native", "jsbradge_runtime");
const extensionApiPath = path.join(root, "extension_api.json");
const GODOT_CPP_REF = process.env.GODOT_CPP_REF || "6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d";
const iosReleaseDir = path.join(
  projectPath,
  "addons",
  "jsbradge_runtime",
  "bin",
  "ios",
  "release",
);
const iosNativeDeviceLib = path.join(iosReleaseDir, "libjsbradge_runtime.ios.template_release.a");
const iosNativeSimulatorLib = path.join(iosReleaseDir, "libjsbradge_runtime.ios.template_release.simulator.a");
const iosNativeXcframework = path.join(iosReleaseDir, "libjsbradge_runtime.ios.template_release.xcframework");
const iosGodotCppXcframework = path.join(iosReleaseDir, "libgodot-cpp.ios.template_release.xcframework");

if (process.platform !== "darwin") {
  throw new Error("ios_embedded_export_requires_macos_runner");
}

withGodotProjectLock(projectPath, () => {
  const godot = resolveGodotExecutable();
  ensureExtensionApi(godot);
  ensureIosNativeRuntime();
  assert.ok(fs.existsSync(iosNativeXcframework), `ios_native_runtime_missing: ${iosNativeXcframework}`);
  assert.ok(fs.existsSync(iosGodotCppXcframework), `ios_godot_cpp_dependency_missing: ${iosGodotCppXcframework}`);

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const result = spawnSync(godot, [
    "--headless",
    "--path",
    projectPath,
    "--export-release",
    "iOS Embedded JS",
    output,
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 300000,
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

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(output), `Expected ${output}`);
  validateIpa(output, result.stdout + result.stderr);
  console.log("Godot iOS embedded JS export passed.");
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
  assert.ok(found, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");
  return found;
}

function ensureExtensionApi(godot) {
  if (fs.existsSync(extensionApiPath)) {
    return;
  }
  const result = spawnSync(godot, ["--headless", "--dump-extension-api"], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
  });
  writeProcessOutput(result);
  if (result.error) {
    throw result.error;
  }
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

function ensureIosNativeRuntime() {
  if (fs.existsSync(iosNativeXcframework) && fs.existsSync(iosGodotCppXcframework)) {
    return;
  }

  const godotCppDir = ensureGodotCpp();
  runSconsIos(godotCppDir, "arm64", "no");
  runSconsIos(godotCppDir, "universal", "yes");
  assert.ok(fs.existsSync(iosNativeDeviceLib), `ios_device_static_library_missing: ${iosNativeDeviceLib}`);
  assert.ok(fs.existsSync(iosNativeSimulatorLib), `ios_simulator_static_library_missing: ${iosNativeSimulatorLib}`);

  const godotCppDeviceLib = path.join(godotCppDir, "bin", "libgodot-cpp.ios.template_release.arm64.a");
  const godotCppSimulatorLib = path.join(godotCppDir, "bin", "libgodot-cpp.ios.template_release.universal.simulator.a");
  assert.ok(fs.existsSync(godotCppDeviceLib), `ios_godot_cpp_device_static_library_missing: ${godotCppDeviceLib}`);
  assert.ok(fs.existsSync(godotCppSimulatorLib), `ios_godot_cpp_simulator_static_library_missing: ${godotCppSimulatorLib}`);

  createXcframework([iosNativeDeviceLib, iosNativeSimulatorLib], iosNativeXcframework);
  createXcframework([godotCppDeviceLib, godotCppSimulatorLib], iosGodotCppXcframework);
  assert.ok(fs.existsSync(path.join(iosNativeXcframework, "Info.plist")), "ios_native_xcframework_info_plist_missing");
  assert.ok(fs.existsSync(path.join(iosGodotCppXcframework, "Info.plist")), "ios_godot_cpp_xcframework_info_plist_missing");
}

function runSconsIos(godotCppDir, arch, iosSimulator) {
  const sconsArgs = [
    "-m",
    "SCons",
    "-C",
    nativeRuntimeDir,
    "target=template_release",
    "platform=ios",
    `arch=${arch}`,
    `ios_simulator=${iosSimulator}`,
    `custom_api_file=${extensionApiPath}`,
    `godot_cpp_dir=${godotCppDir}`,
  ];
  runPythonChecked(sconsArgs, 600000);
}

function createXcframework(libraries, outputPath) {
  fs.rmSync(outputPath, { recursive: true, force: true });
  const args = ["-create-xcframework"];
  for (const library of libraries) {
    args.push("-library", library);
  }
  args.push("-output", outputPath);
  runChecked("xcodebuild", args, root, 300000);
}

function validateIpa(filePath, exportLog) {
  const entries = listZipEntries(filePath);
  assert.ok(entries.some(entry => /^Payload\/[^/]+\.app\//.test(entry.name)), "ios_payload_app_missing");
  assert.equal(
    entries.some(entry => /assets\/addons\/jsbradge_runtime\/bin\/ios\/.*\.a$/.test(entry.name)),
    false,
    "ios_static_library_must_not_be_duplicated_as_asset",
  );
  assert.equal(
    entries.some(entry => /assets\/addons\/jsbradge_runtime\/bin\/(android|windows)\//.test(entry.name)),
    false,
    "foreign_native_runtime_assets_must_not_be_packaged",
  );
  assert.match(exportLog, /iOS|export/i);

  const inspectDir = path.join(outputDir, "ipa-inspect");
  fs.rmSync(inspectDir, { recursive: true, force: true });
  fs.mkdirSync(inspectDir, { recursive: true });
  runChecked("unzip", ["-q", filePath, "-d", inspectDir], root, 120000);
  const appDir = fs.readdirSync(path.join(inspectDir, "Payload"))
    .filter(name => name.endsWith(".app"))
    .map(name => path.join(inspectDir, "Payload", name))[0];
  assert.ok(appDir, "ios_payload_app_directory_missing");
  const executable = resolveIosExecutable(appDir);
  const strings = runChecked("strings", [executable], root, 120000, { echo: false });
  assert.match(strings.stdout, /jsbradge_runtime_library_init|JsBradgeRuntime/);
}

function resolveIosExecutable(appDir) {
  const plistPath = path.join(appDir, "Info.plist");
  if (fs.existsSync(plistPath)) {
    const plutil = spawnSync("plutil", ["-extract", "CFBundleExecutable", "raw", "-o", "-", plistPath], {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
    });
    if (!plutil.error && plutil.status === 0 && plutil.stdout.trim()) {
      return path.join(appDir, plutil.stdout.trim());
    }
  }

  const appName = path.basename(appDir, ".app");
  const fallback = path.join(appDir, appName);
  if (fs.existsSync(fallback)) {
    return fallback;
  }
  const executable = fs.readdirSync(appDir)
    .map(name => path.join(appDir, name))
    .find(candidate => fs.statSync(candidate).isFile() && (fs.statSync(candidate).mode & 0o111));
  assert.ok(executable, "ios_app_executable_missing");
  return executable;
}

function runPythonChecked(args, timeout) {
  const pythonCandidates = [process.env.PYTHON_BIN, "python3", "python"].filter(Boolean);
  const errors = [];
  for (const python of pythonCandidates) {
    const result = spawnSync(python, args, {
      cwd: root,
      encoding: "utf8",
      timeout,
    });
    writeProcessOutput(result);
    if (!result.error && result.status === 0) {
      return result;
    }
    errors.push(`${python}: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    if (process.env.PYTHON_BIN) break;
  }
  throw new Error(`python_command_failed:\n${errors.join("\n")}`);
}

function runChecked(command, args, cwd, timeout, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout,
  });
  if (options.echo !== false) {
    writeProcessOutput(result);
  }
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function assertPinnedGodotCpp(godotCppDir) {
  assert.ok(
    fs.existsSync(path.join(godotCppDir, ".git")),
    `godot_cpp_checkout_must_be_git_pinned: ${godotCppDir}. Set GODOT_CPP_DIR to a checkout at ${GODOT_CPP_REF} or allow the runner to bootstrap .tools/godot-cpp.`,
  );
  const result = runChecked("git", ["-C", godotCppDir, "rev-parse", "HEAD"], root, 30000, { echo: false });
  assert.equal(result.stdout.trim(), GODOT_CPP_REF, `godot_cpp_ref_mismatch: expected ${GODOT_CPP_REF}`);
}

function listZipEntries(filePath) {
  const buffer = fs.readFileSync(filePath);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  assert.notEqual(eocdOffset, -1, "zip_eocd_not_found");
  assert.equal(buffer.readUInt16LE(eocdOffset + 4), 0, "zip_multidisk_not_supported");
  assert.equal(buffer.readUInt16LE(eocdOffset + 6), 0, "zip_multidisk_not_supported");

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(eocdOffset + 12);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  assert.notEqual(entryCount, 0xffff, "zip64_not_supported");
  assert.notEqual(centralDirectorySize, 0xffffffff, "zip64_not_supported");
  assert.notEqual(cursor, 0xffffffff, "zip64_not_supported");
  assert.ok(cursor + centralDirectorySize <= buffer.length, "zip_central_directory_out_of_bounds");
  const centralDirectoryEnd = cursor + centralDirectorySize;
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    assert.ok(cursor + 46 <= centralDirectoryEnd, `zip_central_directory_entry_truncated:${index}`);
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50, `zip_central_directory_entry_invalid:${index}`);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    assert.ok(next <= centralDirectoryEnd, `zip_central_directory_entry_name_out_of_bounds:${index}`);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    entries.push({ name, compressedSize, uncompressedSize });
    cursor = next;
  }
  assert.equal(cursor, centralDirectoryEnd, "zip_central_directory_size_mismatch");
  return entries;
}

function writeProcessOutput(result) {
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
}
