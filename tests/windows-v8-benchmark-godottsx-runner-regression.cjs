#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools/windows-v8-benchmark-core/godottsx-runner.cjs"),
  "utf8",
);
const { CORE_SCENARIOS } = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const { WORKLOAD_SCENARIO_NAMES } = require(
  "../tools/windows-v8-canonical-commercial/workload-runtime-source.cjs",
);
const {
  GODOTTSX_RUNNER_SCENARIOS,
  GODOTTSX_COMMERCIAL_WORKLOAD_SCENARIOS,
  GODOTTSX_BLOCKED_SCENARIOS,
  WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES,
  benchmarkValidationSource,
  executeWithGuaranteedCleanup,
  resolveTypedHostMode,
  windowsBenchmarkRuntimeDescriptorSource,
} = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");

assert.deepEqual(GODOTTSX_RUNNER_SCENARIOS, CORE_SCENARIOS);
assert.deepEqual(GODOTTSX_COMMERCIAL_WORKLOAD_SCENARIOS, WORKLOAD_SCENARIO_NAMES);
assert.deepEqual(GODOTTSX_BLOCKED_SCENARIOS, {});
assert.equal(WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES, 128 * 1024 * 1024);
assert.match(source, /createWorkloadScenarioDefinitionsSource/u);
assert.doesNotMatch(source, /GODOTTSX_WINDOWS_V8_BENCHMARK_SCENARIOS|scenarioFilter|selectedScenarioNames/u);
assert.match(source, /round-robin-rotating-start-v1/u);
assert.match(source, /writeBenchmarkProvenance/u);
assert.match(source, /engine-typed-host-required/u);
assert.equal(
  resolveTypedHostMode({ typedHostMode: "engine-typed-host-required" }),
  "engine-typed-host-required",
);
assert.throws(() => resolveTypedHostMode({ typedHostMode: "typed-host-optional" }), /typed_host_mode_invalid/u);
assert.throws(() => resolveTypedHostMode({ typedHostMode: "legacy" }), /typed_host_mode_invalid/u);
assert.doesNotMatch(source, /require\.main\s*===\s*module|case "--run"/u);

const descriptor = windowsBenchmarkRuntimeDescriptorSource();
assert.match(descriptor, /bin\/windows\/release-v8\/godottsx_runtime\.dll/u);
assert.match(descriptor, /windows\.release\.x86_64/u);
assert.doesNotMatch(descriptor, /android|web|ios|macos/u);

const validation = benchmarkValidationSource();
assert.match(validation, /func _init\(\) -> void:\s*\n\s*call_deferred\("_run"\)/u);
assert.match(validation, /const REGISTRATION_FRAME_LIMIT := 240/u);
assert.match(validation, /await _wait_for_benchmark_registration\(runtime, REGISTRATION_FRAME_LIMIT\)/u);
assert.match(validation, /for frame_index in range\(frame_limit\):[\s\S]*await process_frame/u);
assert.match(validation, /record\.get\("handle", key\)/u);
assert.match(validation, /health\.get\("bundleLoaded", false\)/u);
assert.match(validation, /"engine-typed-host-required": "engine-object-host-v1"/u);
assert.match(validation, /"public-gdextension": "public-gdextension-v1"/u);
assert.match(validation, /String\(typed_object_arena\.get\("lifetimeBackend", ""\)\) != expected_lifetime_backend/u);
assert.match(validation, /typed_host_mode_unknown/u);
assert.match(validation, /runtime\.call\("get_recent_diagnostics"\)/u);
assert.match(validation, /runtime\.call\("get_recent_console_entries"\)/u);
const registrationCheck = validation.indexOf("_validate_benchmark_registration(");
const timedDispatch = validation.indexOf('runtime.call("call_ts_instance"');
const rawPublication = validation.indexOf("evidence.publish_raw_sample");
assert.ok(registrationCheck >= 0 && registrationCheck < timedDispatch);
assert.ok(timedDispatch >= 0 && timedDispatch < rawPublication);
assert.doesNotMatch(
  validation.slice(0, registrationCheck),
  /runBenchmark["']?\s*:\s*true/u,
  "实例注册校验完成前不得进入 benchmark timing。",
);
assert.doesNotMatch(source, /preflight-only|skip-import|import-godot-bin|GODOTTSX_WINDOWS_V8_PREFLIGHT_ONLY/u);
let cleaned = false;
assert.equal(
  executeWithGuaranteedCleanup(
    () => 11,
    () => { cleaned = true; },
    "godottsx-runner-test",
  ),
  11,
);
assert.equal(cleaned, true);

console.log("GodotTSX 共同宿主 runner 核心/组合负载回归通过。");
