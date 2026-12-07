#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
process.env.GODOTTSX_WINDOWS_V8_BENCHMARK_TEST_PROBES = "1";
process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE = "engine-typed-host-required";
const { createGodotTSXBenchmarkProject } = require(
  "../tools/windows-v8-benchmark-core/godottsx-runner.cjs"
);

const generatedRoot = path.join(root, ".generated-checks", "engine-typed-host-runtime");
const projectDir = path.join(generatedRoot, "project");
const validationPath = path.join(projectDir, "tests", "headless_engine_typed_host_runtime_validation.gd");
fs.rmSync(validationPath, { force: true });
const project = createGodotTSXBenchmarkProject({ projectDir });
fs.writeFileSync(validationPath, validationSource(), "utf8");

const officialGodot = resolveExisting([
  process.env.GODOTTSX_STOCK_GODOT_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
]);
const hostGodot = resolveExisting([
  process.env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN,
  path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
]);

const stockResult = runGodot(officialGodot, "stock-reject");
assert.match(stockResult.output, /engine_typed_host_runtime_validation_passed:stock-reject/u);
assert.match(stockResult.output, /JSB_ENGINE_TYPED_HOST_REQUIRED/u);

const hostResult = runGodot(hostGodot, "host-success");
assert.match(hostResult.output, /engine_typed_host_runtime_validation_passed:host-success/u);
assert.doesNotMatch(hostResult.output, /JSB_ENGINE_TYPED_HOST_(?:REQUIRED|ABI_INVALID|MODE_INVALID)/u);

console.log("Godot engine typed host runtime validation passed.");

function runGodot(executable, expectation) {
  const userHome = path.join(generatedRoot, "godot-user-home", expectation);
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const result = childProcess.spawnSync(executable, [
    "--headless",
    "--path", project.projectDir,
    "--script", "res://tests/headless_engine_typed_host_runtime_validation.gd",
    "--quit-after", "300",
    "--", expectation,
  ], {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 300000,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  assert.equal(result.status, 0, `${expectation} failed:\n${output}`);
  return { output };
}

function resolveExisting(candidates) {
  const value = candidates.filter(Boolean).map(item => path.resolve(item)).find(item => fs.existsSync(item));
  assert.ok(value, `Required Godot executable is missing: ${candidates.filter(Boolean).join(", ")}`);
  return value;
}

function validationSource() {
  return `extends SceneTree

func _init() -> void:
\tcall_deferred("_run")

func _run() -> void:
\tvar args := OS.get_cmdline_user_args()
\tif args.size() != 1:
\t\t_fail("expectation_missing", args)
\t\treturn
\tvar expectation := String(args[0])
\tvar runtime := GodotTSXRuntime.new()
\truntime.name = "EngineTypedHostRuntimeValidation"
\troot.add_child(runtime)
\truntime.initialize_runtime({
\t\t"requestedEngine": "v8",
\t\t"runtimePlatform": "windows",
\t\t"dispatcherBackend": "native-typed-binding",
\t\t"typedHostMode": "engine-typed-host-required",
\t})
\tvar health: Dictionary = runtime.get_runtime_health()
\tvar host: Dictionary = health.get("engineTypedHost", {})
\tif String(host.get("mode", "")) != "engine-typed-host-required" \\
\t\t\tor bool(host.get("required", false)) != true \\
\t\t\tor bool(host.get("probeEnabled", false)) != true:
\t\t_fail("host_policy_health_invalid", health)
\t\treturn
\tif expectation == "stock-reject":
\t\tif bool(health.get("initialized", true)) \\
\t\t\t\tor String(health.get("backendSelectionError", "")) != "JSB_ENGINE_TYPED_HOST_REQUIRED" \\
\t\t\t\tor bool(host.get("hostAvailable", true)) \\
\t\t\t\tor bool(host.get("abiValid", true)) \\
\t\t\t\tor bool(host.get("satisfied", true)):
\t\t\t_fail("stock_runtime_did_not_fail_closed", health)
\t\t\treturn
\telif expectation == "host-success":
\t\tif not bool(health.get("initialized", false)) \\
\t\t\t\tor not String(health.get("backendSelectionError", "")).is_empty() \\
\t\t\t\tor not bool(host.get("hostAvailable", false)) \\
\t\t\t\tor not bool(host.get("abiValid", false)) \\
\t\t\t\tor not bool(host.get("satisfied", false)) \\
\t\t\t\tor (int(host.get("capabilities", 0)) & 511) != 511:
\t\t\t_fail("engine_host_runtime_not_satisfied", health)
\t\t\treturn
\telse:
\t\t_fail("expectation_invalid", expectation)
\t\treturn
\tprint("engine_typed_host_runtime_validation_passed:%s:%s" % [expectation, JSON.stringify(health)])
\truntime.dispose_runtime()
\tquit(0)

func _fail(code: String, detail: Variant) -> void:
\tprinterr("%s:%s" % [code, JSON.stringify(detail)])
\tquit(1)
`;
}
