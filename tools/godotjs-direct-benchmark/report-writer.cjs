#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const OUTPUT_DIR = path.join(root, ".generated-checks", "godotjs-direct-benchmark");
const OUTPUT_JSON = path.join(OUTPUT_DIR, "godotjs-direct-comparison.json");
const OUTPUT_MARKDOWN = path.join(OUTPUT_DIR, "godotjs-direct-comparison.md");
const DEFAULT_JSBRADGE_SAMPLE = path.join(OUTPUT_DIR, "jsbradge-sample.json");
const DEFAULT_GODOTJS_SAMPLE = path.join(OUTPUT_DIR, "godotjs-sample.json");
const utf8Bom = "\ufeff";

const CORE_SCENARIOS = Object.freeze([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);

function createGodotJsDirectComparison(options = {}) {
  const jsbradgeSample = resolveSample(options.jsbradgeSample, options.jsbradgeSamplePath, "jsbradge");
  const godotjsSample = resolveSample(options.godotjsSample, options.godotjsSamplePath, "godotjs");
  const blockers = [];

  if (!jsbradgeSample.sample) blockers.push("jsbradge-measured-sample-missing");
  if (!godotjsSample.sample) blockers.push("godotjs-measured-sample-missing");

  if (jsbradgeSample.sample) validateSample(jsbradgeSample.sample, "jsbradge");
  if (godotjsSample.sample) validateSample(godotjsSample.sample, "godotjs");

  const inputs = {
    jsbradge: sampleInputSummary(jsbradgeSample),
    godotjs: sampleInputSummary(godotjsSample),
  };

  const environment = compareEnvironment(jsbradgeSample.sample, godotjsSample.sample);
  blockers.push(...environment.blockers);

  const missingCoreScenarios = collectMissingCoreScenarios(jsbradgeSample.sample, godotjsSample.sample);
  blockers.push(...missingCoreScenarios.map(item => `missing-core-scenario:${item}`));
  const nonEquivalentCoreScenarios = collectNonEquivalentCoreScenarios(jsbradgeSample.sample, godotjsSample.sample);
  blockers.push(...nonEquivalentCoreScenarios.map(item => `non-equivalent-core-scenario:${item}`));

  const scenarios = CORE_SCENARIOS.map(name =>
    compareScenario(name, jsbradgeSample.sample, godotjsSample.sample),
  );
  for (const scenario of scenarios) {
    if (scenario.comparable === true && scenario.jsbradgeNotSlower === false) {
      blockers.push(`slower-than-godotjs:${scenario.name}`);
    }
  }

  const missingRealSamples = !jsbradgeSample.sample || !godotjsSample.sample;
  const comparableEvidenceReady =
    Boolean(jsbradgeSample.sample) &&
    Boolean(godotjsSample.sample) &&
    environment.comparable === true &&
    missingCoreScenarios.length === 0 &&
    nonEquivalentCoreScenarios.length === 0;
  const finalClaimAllowed =
    comparableEvidenceReady &&
    scenarios.every(item => item.comparable === true && item.jsbradgeNotSlower === true);

  const report = {
    schemaVersion: 1,
    kind: "godotjs-direct-benchmark",
    generatedBy: "tools/godotjs-direct-benchmark/report-writer.cjs",
    generatedAt: options.generatedAt || new Date().toISOString(),
    sourceCommit: options.sourceCommit || gitHead(),
    claimBoundary: {
      comparator: "GodotJS",
      puertsExcluded: true,
      reason: "GodotJS 与 JsBradge 同属 Godot 原生 JS 绑定问题域，Puerts/Unity 跨引擎变量不进入本报告性能判定。",
      measuredSameDeviceRequired: true,
      fixtureClaimAllowed: false,
    },
    coreScenarios: [...CORE_SCENARIOS],
    inputs,
    environment,
    scenarios,
    summary: {
      totalCoreScenarios: CORE_SCENARIOS.length,
      comparableScenarios: scenarios.filter(item => item.comparable === true).length,
      jsbradgeNotSlowerScenarios: scenarios.filter(item => item.jsbradgeNotSlower === true).length,
      slowerScenarios: scenarios
        .filter(item => item.comparable === true && item.jsbradgeNotSlower === false)
        .map(item => item.name),
    },
    finalGodotJsDirectComparisonClosed: comparableEvidenceReady,
    finalGodotJsPerformanceClaimAllowed: finalClaimAllowed,
    allowedClaim: finalClaimAllowed
      ? "JsBradge 在 GodotJS 同机核心桥接热路径对比中不慢于 GodotJS。"
      : "当前不得声明 JsBradge 性能不慢于或超过 GodotJS；请查看 blockers 和 scenarios。",
    warnings: Array.from(new Set(environment.warnings || [])),
    blockers: Array.from(new Set(blockers)),
    requiresRealSamples: true,
    reason: missingRealSamples ? "missing-real-samples" : (finalClaimAllowed ? "" : (blockers[0] || "comparison-not-closed")),
  };

  validateGodotJsDirectComparison(report);
  return report;
}

function writeGodotJsDirectComparison(options = {}) {
  const outputPath = path.resolve(root, options.output || OUTPUT_JSON);
  const report = createGodotJsDirectComparison(options);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const markdownPath = outputPath === OUTPUT_JSON
    ? OUTPUT_MARKDOWN
    : outputPath.replace(/\.json$/i, ".md");
  fs.writeFileSync(markdownPath, `${utf8Bom}${renderMarkdown(report)}\n`, "utf8");
  return { report, outputPath, markdownPath };
}

function validateGodotJsDirectComparison(report) {
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "godotjs-direct-benchmark");
  assert.deepEqual(report.coreScenarios, [...CORE_SCENARIOS]);
  assert.equal(typeof report.finalGodotJsDirectComparisonClosed, "boolean");
  assert.equal(typeof report.finalGodotJsPerformanceClaimAllowed, "boolean");
  assert.ok(Array.isArray(report.warnings));
  assert.ok(Array.isArray(report.blockers));
  assert.ok(Array.isArray(report.scenarios));
  assert.equal(report.scenarios.length, CORE_SCENARIOS.length);
  for (const scenario of report.scenarios) {
    assert.ok(CORE_SCENARIOS.includes(scenario.name), `unknown scenario: ${scenario.name}`);
    assert.equal(typeof scenario.comparable, "boolean");
    if (scenario.comparable) {
      assert.ok(Number.isFinite(scenario.jsbradge.avgNs), `${scenario.name} jsbradge avgNs missing`);
      assert.ok(Number.isFinite(scenario.godotjs.avgNs), `${scenario.name} godotjs avgNs missing`);
      assert.ok(Number.isFinite(scenario.ratio.jsbradgeToGodotJsAvg), `${scenario.name} ratio missing`);
    }
  }
  if (report.finalGodotJsPerformanceClaimAllowed) {
    assert.equal(report.finalGodotJsDirectComparisonClosed, true);
    assert.equal(report.summary.slowerScenarios.length, 0);
    assert.equal(report.summary.jsbradgeNotSlowerScenarios, CORE_SCENARIOS.length);
  }
  return true;
}

function resolveSample(sample, samplePath, expectedEngine) {
  if (sample) {
    return { sample, source: "inline" };
  }
  if (!samplePath) {
    return { sample: null, source: "" };
  }
  const resolved = path.resolve(root, samplePath);
  const parsed = readJson(resolved);
  validateSample(parsed, expectedEngine);
  return {
    sample: parsed,
    source: path.relative(root, resolved).replace(/\\/g, "/"),
  };
}

function validateSample(sample, expectedEngine) {
  assert.equal(sample.schemaVersion, 1);
  assert.equal(sample.engine, expectedEngine);
  assert.equal(sample.sampleSource, "measured-same-device-benchmark");
  assert.ok(typeof sample.buildType === "string" && sample.buildType.length > 0, "buildType missing");
  assert.ok(typeof sample.platform === "string" && sample.platform.length > 0);
  assert.ok(typeof sample.godotVersion === "string" && sample.godotVersion.length > 0);
  assert.ok(typeof sample.jsEngine === "string" && sample.jsEngine.length > 0);
  assert.ok(sample.device && typeof sample.device === "object");
  for (const key of ["os", "cpu", "gpu", "runtimeClass"]) {
    assert.ok(typeof sample.device[key] === "string" && sample.device[key].length > 0, `device.${key} missing`);
  }
  assert.ok(Array.isArray(sample.scenarios), "scenarios missing");
  for (const scenario of sample.scenarios) {
    assert.ok(typeof scenario.name === "string" && scenario.name.length > 0);
    assert.ok(Number(scenario.iterations) >= 10000, `${scenario.name} iterations must be >= 10000`);
    for (const key of ["avgNs", "p50Ns", "p95Ns", "p99Ns", "maxNs"]) {
      assert.ok(Number.isFinite(Number(scenario[key])), `${scenario.name}.${key} must be numeric`);
    }
  }
}

function sampleInputSummary(resolvedSample) {
  const sample = resolvedSample.sample;
  if (!sample) {
    return {
      present: false,
      source: "",
    };
  }
  return {
    present: true,
    source: resolvedSample.source,
    engine: sample.engine,
    sampleSource: sample.sampleSource,
    platform: sample.platform,
    godotVersion: sample.godotVersion,
    jsEngine: sample.jsEngine,
    buildType: sample.buildType,
    device: sample.device,
  };
}

function compareEnvironment(jsbradge, godotjs) {
  const blockers = [];
  const warnings = [];
  if (!jsbradge || !godotjs) {
    return {
      comparable: false,
      sameDevice: false,
      samePlatform: false,
      sameGodotVersion: false,
      sameGodotMajorMinor: false,
      godotVersionCompatibility: "missing",
      sameJsEngine: false,
      sameBuildType: false,
      blockers,
      warnings,
    };
  }
  const sameDevice = ["os", "cpu", "gpu", "runtimeClass"]
    .every(key => String(jsbradge.device?.[key] || "") === String(godotjs.device?.[key] || ""));
  const samePlatform = jsbradge.platform === godotjs.platform;
  const sameGodotVersion = jsbradge.godotVersion === godotjs.godotVersion;
  const sameGodotMajorMinor = godotMajorMinor(jsbradge.godotVersion) === godotMajorMinor(godotjs.godotVersion);
  const godotVersionCompatibility = sameGodotVersion
    ? "exact"
    : (sameGodotMajorMinor ? "same-major-minor" : "mismatch");
  const sameJsEngine = jsbradge.jsEngine === godotjs.jsEngine;
  const sameBuildType = jsbradge.buildType === godotjs.buildType;
  if (!sameDevice) blockers.push("device-mismatch");
  if (!samePlatform) blockers.push("platform-mismatch");
  if (godotVersionCompatibility === "mismatch") {
    blockers.push("godot-version-mismatch");
  } else if (godotVersionCompatibility === "same-major-minor") {
    warnings.push("godot-patch-version-mismatch");
  }
  if (!sameJsEngine) blockers.push("js-engine-mismatch");
  if (!sameBuildType) blockers.push("build-type-mismatch");
  return {
    comparable: sameDevice && samePlatform && godotVersionCompatibility !== "mismatch" && sameJsEngine && sameBuildType,
    sameDevice,
    samePlatform,
    sameGodotVersion,
    sameGodotMajorMinor,
    godotVersionCompatibility,
    sameJsEngine,
    sameBuildType,
    jsbradge: {
      platform: jsbradge.platform,
      godotVersion: jsbradge.godotVersion,
      jsEngine: jsbradge.jsEngine,
      buildType: jsbradge.buildType,
      device: jsbradge.device,
    },
    godotjs: {
      platform: godotjs.platform,
      godotVersion: godotjs.godotVersion,
      jsEngine: godotjs.jsEngine,
      buildType: godotjs.buildType,
      device: godotjs.device,
    },
    blockers,
    warnings,
  };
}

function godotMajorMinor(version) {
  const match = String(version || "").match(/(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}` : "";
}

function collectMissingCoreScenarios(jsbradge, godotjs) {
  const missing = [];
  for (const name of CORE_SCENARIOS) {
    if (jsbradge && !findScenario(jsbradge, name)) {
      missing.push(`jsbradge:${name}`);
    }
    if (godotjs && !findScenario(godotjs, name)) {
      missing.push(`godotjs:${name}`);
    }
  }
  return missing;
}

function collectNonEquivalentCoreScenarios(jsbradge, godotjs) {
  const nonEquivalent = [];
  if (!jsbradge || !godotjs) {
    return nonEquivalent;
  }
  for (const name of CORE_SCENARIOS) {
    const jsbradgeScenario = findScenario(jsbradge, name);
    const godotjsScenario = findScenario(godotjs, name);
    if (!jsbradgeScenario || !godotjsScenario) {
      continue;
    }
    if (jsbradgeScenario.comparableWithGodotJS === false || godotjsScenario.comparableWithJsBradge === false) {
      nonEquivalent.push(name);
    }
  }
  return nonEquivalent;
}

function compareScenario(name, jsbradge, godotjs) {
  const jsbradgeScenario = jsbradge ? findScenario(jsbradge, name) : null;
  const godotjsScenario = godotjs ? findScenario(godotjs, name) : null;
  const equivalent = Boolean(
    jsbradgeScenario &&
    godotjsScenario &&
    jsbradgeScenario.comparableWithGodotJS !== false &&
    godotjsScenario.comparableWithJsBradge !== false,
  );
  const comparable = Boolean(jsbradgeScenario && godotjsScenario && equivalent);
  const jsbradgeMetric = metric(jsbradgeScenario);
  const godotjsMetric = metric(godotjsScenario);
  const ratio = comparable
    ? round(Number(jsbradgeMetric.avgNs) / Number(godotjsMetric.avgNs))
    : null;
  return {
    name,
    comparable,
    iterations: comparable
      ? Math.min(Number(jsbradgeScenario.iterations), Number(godotjsScenario.iterations))
      : 0,
    jsbradge: jsbradgeMetric,
    godotjs: godotjsMetric,
    ratio: {
      jsbradgeToGodotJsAvg: ratio,
    },
    comparabilityNote: comparable ? "" : String(
      jsbradgeScenario?.comparabilityNote ||
      godotjsScenario?.comparabilityNote ||
      (jsbradgeScenario && godotjsScenario ? "scenario-marked-non-equivalent" : ""),
    ),
    jsbradgeNotSlower: comparable ? ratio <= 1 : false,
  };
}

function findScenario(sample, name) {
  return sample.scenarios.find(item => item.name === name) || null;
}

function metric(scenario) {
  if (!scenario) {
    return {
      present: false,
    };
  }
  return {
    present: true,
    avgNs: Number(scenario.avgNs),
    p50Ns: Number(scenario.p50Ns),
    p95Ns: Number(scenario.p95Ns),
    p99Ns: Number(scenario.p99Ns),
    maxNs: Number(scenario.maxNs),
    allocBytesPerOp: Number(scenario.allocBytesPerOp || 0),
    peakMemoryBytes: Number(scenario.peakMemoryBytes || 0),
  };
}

function renderMarkdown(report) {
  return [
    "# GodotJS 直连性能对比报告",
    "",
    `- 生成时间：${report.generatedAt}`,
    `- 提交：${report.sourceCommit}`,
    `- 对照对象：${report.claimBoundary.comparator}`,
    `- 当前闭合：${report.finalGodotJsDirectComparisonClosed ? "是" : "否"}`,
    `- 性能声明允许：${report.finalGodotJsPerformanceClaimAllowed ? "是" : "否"}`,
    `- 阻断项：${report.blockers.length > 0 ? report.blockers.join("；") : "无"}`,
    `- 警告项：${report.warnings.length > 0 ? report.warnings.join("；") : "无"}`,
    "",
    "## 环境",
    "",
    `- sameDevice=${report.environment.sameDevice}`,
    `- samePlatform=${report.environment.samePlatform}`,
    `- sameGodotVersion=${report.environment.sameGodotVersion}`,
    `- sameGodotMajorMinor=${report.environment.sameGodotMajorMinor}`,
    `- godotVersionCompatibility=${report.environment.godotVersionCompatibility}`,
    `- sameJsEngine=${report.environment.sameJsEngine}`,
    `- sameBuildType=${report.environment.sameBuildType}`,
    "",
    "## Case 对比",
    "",
    "| case | comparable | JsBradge avgNs | GodotJS avgNs | ratio | JsBradge 不慢于 GodotJS |",
    "| --- | --- | ---: | ---: | ---: | --- |",
    ...report.scenarios.map(item => [
      `| \`${item.name}\``,
      item.comparable,
      item.jsbradge.avgNs || "",
      item.godotjs.avgNs || "",
      item.ratio.jsbradgeToGodotJsAvg || "",
      item.jsbradgeNotSlower,
      "|",
    ].join(" | ")),
    "",
    "## 声明边界",
    "",
    "- 没有 `measured-same-device-benchmark` GodotJS 输入时，不允许声明超过或不慢于 GodotJS。",
    "- Puerts/Unity 不参与本报告性能判定。",
    "- 只有所有核心 case 均不慢于 GodotJS，才允许当前报告输出性能声明。",
  ].join("\n");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function round(value) {
  return Number(Number(value).toFixed(6));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    switch (arg) {
      case "--jsbradge":
        options.jsbradgeSamplePath = next;
        index += 1;
        break;
      case "--godotjs":
        options.godotjsSamplePath = next;
        index += 1;
        break;
      case "--output":
        options.output = next;
        index += 1;
        break;
      case "--validate":
        options.validate = true;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (!options.validate) {
      if (!options.jsbradgeSamplePath && fs.existsSync(DEFAULT_JSBRADGE_SAMPLE)) {
        options.jsbradgeSamplePath = path.relative(root, DEFAULT_JSBRADGE_SAMPLE);
      }
      if (!options.godotjsSamplePath && fs.existsSync(DEFAULT_GODOTJS_SAMPLE)) {
        options.godotjsSamplePath = path.relative(root, DEFAULT_GODOTJS_SAMPLE);
      }
    }
    const output = path.resolve(root, options.output || OUTPUT_JSON);
    if (options.validate) {
      validateGodotJsDirectComparison(readJson(output));
      console.log(`GodotJS 直连性能对比报告校验通过：${path.relative(root, output)}`);
    } else {
      const result = writeGodotJsDirectComparison(options);
      console.log(`GodotJS 直连性能对比报告已生成：${path.relative(root, result.outputPath)}`);
      if (!result.report.finalGodotJsPerformanceClaimAllowed) {
        console.log(`当前不得声明性能不慢于 GodotJS；阻断项：${result.report.blockers.join("；") || "无"}`);
      }
    }
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
}

module.exports = {
  CORE_SCENARIOS,
  createGodotJsDirectComparison,
  writeGodotJsDirectComparison,
  validateGodotJsDirectComparison,
};
