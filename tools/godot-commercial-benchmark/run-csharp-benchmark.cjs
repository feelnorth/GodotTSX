#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writeFixtureSample } = require("./write-comparison-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_ROOT_DIR = path.join(root, ".generated", "godot-commercial-benchmark", "csharp");
const DEFAULT_PROJECT_DIR = path.join(DEFAULT_ROOT_DIR, "godot-csharp-project");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated", "godot-commercial-benchmark", "csharp-sample.json");
const DEFAULT_GODOT_DOTNET_BIN = "D:\\soft\\Godot_v4.6.2-stable_mono_win64\\Godot_v4.6.2-stable_mono_win64_console.exe";
const CSHARP_RUNNER_SCENARIOS = Object.freeze([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);

function runCommercialCSharpBenchmark(options = {}) {
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  if (options.fixture) {
    return { outputPath: writeFixtureSample("csharp", { ...options, outputPath }), fixture: true };
  }
  const directRunner = options.directRunner || runCSharpBenchmark;
  return directRunner({
    ...options,
    outputPath,
  });
}

function createCSharpBenchmarkProject(options = {}) {
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  fs.mkdirSync(projectDir, { recursive: true });
  writeFile(path.join(projectDir, "project.godot"), projectGodotSource());
  writeFile(path.join(projectDir, "main.tscn"), mainSceneSource());
  writeFile(path.join(projectDir, "BenchmarkRunner.cs"), benchmarkRunnerSource());
  writeFile(path.join(projectDir, "GodotCSharpCommercialBenchmark.csproj"), csharpProjectSource(options));
  return {
    projectDir,
    projectFile: path.join(projectDir, "GodotCSharpCommercialBenchmark.csproj"),
    mainScene: path.join(projectDir, "main.tscn"),
  };
}

function createCSharpSampleFromRaw(raw) {
  assert.equal(raw.engine, "csharp");
  assert.ok(Array.isArray(raw.scenarios), "csharp raw scenarios missing");
  const scenarios = raw.scenarios.map((scenario) => {
    if (Number.isFinite(Number(scenario.avgNs))) {
      return {
        name: scenario.name,
        iterations: Number(scenario.iterations),
        avgNs: round(Number(scenario.avgNs)),
        p50Ns: round(Number(scenario.p50Ns)),
        p95Ns: round(Number(scenario.p95Ns)),
        p99Ns: round(Number(scenario.p99Ns)),
        maxNs: round(Number(scenario.maxNs)),
        allocBytesPerOp: Number(scenario.allocBytesPerOp || 0),
        peakMemoryBytes: Number(scenario.peakMemoryBytes || 0),
      };
    }
    const samples = normalizeSamples(scenario.samplesNs, scenario.name);
    return {
      name: scenario.name,
      iterations: Number(scenario.iterations),
      avgNs: round(avg(samples)),
      p50Ns: round(percentile(samples, 0.5)),
      p95Ns: round(percentile(samples, 0.95)),
      p99Ns: round(percentile(samples, 0.99)),
      maxNs: round(Math.max(...samples)),
      allocBytesPerOp: Number(scenario.allocBytesPerOp || 0),
      peakMemoryBytes: Number(scenario.peakMemoryBytes || 0),
    };
  });
  for (const name of CSHARP_RUNNER_SCENARIOS) {
    assert.ok(scenarios.some((item) => item.name === name), `csharp scenario missing: ${name}`);
  }
  return {
    schemaVersion: 1,
    engine: "csharp",
    sampleSource: "measured-same-device-benchmark",
    platform: raw.platform || "windows-x64",
    godotVersion: raw.godotVersion,
    jsEngine: raw.jsEngine || "mono",
    buildType: raw.buildType || "release",
    device: {
      os: raw.device?.os || os.type(),
      cpu: raw.device?.cpu || os.cpus()[0]?.model || "unknown-cpu",
      gpu: raw.device?.gpu || "headless-or-unreported-gpu",
      runtimeClass: raw.device?.runtimeClass || "godot-dotnet-csharp",
    },
    scenarios,
  };
}

function resolveCSharpGodotExecutable(options = {}) {
  const env = options.env || process.env;
  const fileExists = options.fileExists || fs.existsSync;
  const candidates = [
    options.godotBin,
    env.GODOT_CSHARP_BIN,
    env.GODOT_DOTNET_BIN,
    env.GODOT_MONO_BIN,
    env.GODOT_NET_BIN,
    DEFAULT_GODOT_DOTNET_BIN,
    "D:\\soft\\Godot_v4.6.2-stable_mono_win64\\Godot_v4.6.2-stable_mono_win64.exe",
    "D:\\soft\\Godot_v4.6.2_mono\\Godot_v4.6.2-stable_mono_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2_mono\\Godot_v4.6.2-stable_mono_win64.exe",
    path.join(root, ".tools", "godot-dotnet", "Godot_v4.6.2-stable_mono_win64_console.exe"),
    path.join(root, ".tools", "godot-dotnet", "Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools", "godot-dotnet", "Godot_v4.6.2-stable_mono_win64", "Godot_v4.6.2-stable_mono_win64_console.exe"),
    path.join(root, ".tools", "godot-dotnet", "Godot_v4.6.2-stable_mono_win64", "Godot_v4.6.2-stable_mono_win64.exe"),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fileExists(candidate));
  if (!found) {
    throw new Error([
      "未找到 Godot .NET/C# 可执行文件，不能生成真实 C# benchmark 样本。",
      "请设置 GODOT_CSHARP_BIN 或 GODOT_DOTNET_BIN 指向 Godot .NET console exe。",
      `默认查找路径：${DEFAULT_GODOT_DOTNET_BIN}`,
      "如只需要确定性门禁样本，请显式传入 --fixture；默认路径不会伪造 C# 性能数据。",
    ].join("\n"));
  }
  return found;
}

function resolveDotnetExecutable(options = {}) {
  return options.dotnetBin || (options.env || process.env).DOTNET_BIN || "dotnet";
}

function buildCSharpRunnerCommand(options = {}) {
  const godotBin = path.resolve(options.godotBin || resolveCSharpGodotExecutable(options));
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  return {
    command: godotBin,
    args: [
      "--headless",
      "--path",
      projectDir,
      "--quit-after",
      "120",
    ],
    env: {
      ...process.env,
      ...(options.env || {}),
      JSBRADGE_CSHARP_BENCHMARK_OUTPUT: outputPath,
      JSBRADGE_CSHARP_BENCHMARK_BUILD_TYPE: options.buildType || "editor-headless",
    },
  };
}

function runCSharpBenchmark(options = {}) {
  const project = createCSharpBenchmarkProject(options);
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  const godotBin = resolveCSharpGodotExecutable(options);
  runDotnetBuild(project.projectFile, options);
  const command = buildCSharpRunnerCommand({
    ...options,
    godotBin,
    projectDir: project.projectDir,
    outputPath,
  });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  if (fs.existsSync(outputPath)) {
    fs.rmSync(outputPath, { force: true });
  }
  const result = childProcess.spawnSync(command.command, command.args, {
    cwd: root,
    env: command.env,
    encoding: "utf8",
    timeout: Number(options.timeoutMs || 180000),
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      [
        `C# benchmark runner failed with code ${result.status}.`,
        result.stdout || "",
        result.stderr || "",
      ].join("\n"),
    );
  }
  assert.ok(fs.existsSync(outputPath), `C# benchmark sample missing: ${outputPath}`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8").replace(/^\uFEFF/, ""));
  const normalized = createCSharpSampleFromRaw(sample);
  fs.writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return {
    project,
    outputPath,
    sample: normalized,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function runDotnetBuild(projectFile, options = {}) {
  const dotnetBin = resolveDotnetExecutable(options);
  const configuration = options.dotnetConfiguration || "Debug";
  const result = childProcess.spawnSync(dotnetBin, ["build", projectFile, "-c", configuration, "-v", "minimal"], {
    cwd: path.dirname(projectFile),
    env: {
      ...process.env,
      ...(options.env || {}),
    },
    encoding: "utf8",
    timeout: Number(options.buildTimeoutMs || 180000),
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      [
        `C# benchmark dotnet build failed with code ${result.status}.`,
        result.stdout || "",
        result.stderr || "",
      ].join("\n"),
    );
  }
}

function projectGodotSource() {
  return [
    "config_version=5",
    "",
    "[application]",
    "",
    'config/name="JsBradge CSharp Commercial Benchmark"',
    'run/main_scene="res://main.tscn"',
    'config/features=PackedStringArray("4.6", "C#")',
    "",
    "[dotnet]",
    "",
    'project/assembly_name="GodotCSharpCommercialBenchmark"',
    "",
    "[display]",
    "",
    "window/size/viewport_width=320",
    "window/size/viewport_height=180",
    "",
    "[rendering]",
    "",
    'renderer/rendering_method="gl_compatibility"',
    "",
  ].join("\n");
}

function csharpProjectSource(options = {}) {
  const sdkVersion = options.godotNetSdkVersion || "4.6.2";
  return [
    `<Project Sdk="Godot.NET.Sdk/${sdkVersion}">`,
    "  <PropertyGroup>",
    "    <TargetFramework>net8.0</TargetFramework>",
    "    <EnableDynamicLoading>true</EnableDynamicLoading>",
    "    <Nullable>enable</Nullable>",
    "    <Optimize>true</Optimize>",
    "  </PropertyGroup>",
    "</Project>",
    "",
  ].join("\n");
}

function mainSceneSource() {
  return [
    '[gd_scene load_steps=2 format=3]',
    "",
    '[ext_resource type="Script" path="res://BenchmarkRunner.cs" id="1_bench"]',
    "",
    '[node name="CSharpCommercialBenchmarkRunner" type="Node"]',
    'script = ExtResource("1_bench")',
    "",
  ].join("\n");
}

function benchmarkRunnerSource() {
  return String.raw`using Godot;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json;

public partial class BenchmarkRunner : Node
{
    private static readonly BenchmarkScenario[] Scenarios = new BenchmarkScenario[]
    {
        new BenchmarkScenario("object_create_free", 10000, RunObjectCreateFree),
        new BenchmarkScenario("method_call", 100000, RunMethodCall),
        new BenchmarkScenario("property_get_set", 100000, RunPropertyGetSet),
        new BenchmarkScenario("vector3_write", 100000, RunVector3Write),
        new BenchmarkScenario("builtin_vector_method", 100000, RunBuiltinVectorMethod),
        new BenchmarkScenario("signal_callback", 10000, RunSignalCallback),
    };

    private void OnTreeExited()
    {
    }

    public override void _Ready()
    {
        try
        {
            var output = OS.GetEnvironment("JSBRADGE_CSHARP_BENCHMARK_OUTPUT");
            if (string.IsNullOrWhiteSpace(output))
            {
                throw new InvalidOperationException("JSBRADGE_CSHARP_BENCHMARK_OUTPUT is missing.");
            }

            var rootNode = new Node3D();
            AddChild(rootNode);
            var state = new BenchmarkState(rootNode, Callable.From(OnTreeExited));
            var scenarios = Scenarios.Select(scenario => MeasureScenario(state, scenario)).ToArray();
            RemoveChild(rootNode);
            rootNode.Free();

            var sample = new
            {
                schemaVersion = 1,
                engine = "csharp",
                sampleSource = "measured-same-device-benchmark",
                platform = PlatformName(),
                godotVersion = GodotVersion(),
                jsEngine = "mono",
                buildType = OS.GetEnvironment("JSBRADGE_CSHARP_BENCHMARK_BUILD_TYPE") == "" ? "release" : OS.GetEnvironment("JSBRADGE_CSHARP_BENCHMARK_BUILD_TYPE"),
                device = new
                {
                    os = OS.GetName(),
                    cpu = OS.GetProcessorName() == "" ? "unknown-cpu" : OS.GetProcessorName(),
                    gpu = VideoAdapter(),
                    runtimeClass = "godot-dotnet-csharp",
                },
                scenarios,
            };

            using var file = FileAccess.Open(output, FileAccess.ModeFlags.Write);
            if (file == null)
            {
                throw new InvalidOperationException("Unable to open C# benchmark output: " + output);
            }
            file.StoreString(JsonSerializer.Serialize(sample, new JsonSerializerOptions { WriteIndented = true }));
            GD.Print("[JsBradge][CSharpBenchmark] sample written: " + output);
            GetTree().Quit(0);
        }
        catch (Exception error)
        {
            GD.PrintErr("[JsBradge][CSharpBenchmark] failed: " + error);
            GetTree().Quit(1);
        }
    }

    private static object MeasureScenario(BenchmarkState state, BenchmarkScenario scenario)
    {
        scenario.Run(state, Math.Min(1000, scenario.Iterations));
        var samplesNs = new List<double>();
        for (var round = 0; round < 9; round += 1)
        {
            var started = Stopwatch.GetTimestamp();
            scenario.Run(state, scenario.Iterations);
            var elapsedTicks = Math.Max(1, Stopwatch.GetTimestamp() - started);
            var elapsedNs = (elapsedTicks * 1000000000.0) / Stopwatch.Frequency;
            samplesNs.Add(elapsedNs / scenario.Iterations);
        }
        var sorted = samplesNs.OrderBy(value => value).ToArray();
        return new
        {
            name = scenario.Name,
            iterations = scenario.Iterations,
            avgNs = Round(samplesNs.Average()),
            p50Ns = Round(PercentileSorted(sorted, 0.5)),
            p95Ns = Round(PercentileSorted(sorted, 0.95)),
            p99Ns = Round(PercentileSorted(sorted, 0.99)),
            maxNs = Round(sorted[^1]),
            allocBytesPerOp = 0,
            peakMemoryBytes = 0,
            samplesNs = samplesNs.Select(Round).ToArray(),
        };
    }

    private static long RunMethodCall(BenchmarkState state, int iterations)
    {
        long sink = 0;
        for (var index = 0; index < iterations; index += 1)
        {
            sink += (long)(state.RootNode.GetInstanceId() & 1);
        }
        return sink;
    }

    private static long RunPropertyGetSet(BenchmarkState state, int iterations)
    {
        long sink = 0;
        for (var index = 0; index < iterations; index += 1)
        {
            state.RootNode.Name = "JsBradgeBenchmark" + (index & 255);
            sink += state.RootNode.Name.ToString().Length;
        }
        return sink;
    }

    private static long RunVector3Write(BenchmarkState state, int iterations)
    {
        for (var index = 0; index < iterations; index += 1)
        {
            state.RootNode.Position = new Vector3(index & 255, (index + 1) & 255, (index + 2) & 255);
        }
        return iterations;
    }

    private static long RunBuiltinVectorMethod(BenchmarkState state, int iterations)
    {
        long sink = 0;
        var vector = new Vector3(3, 0, 4);
        for (var index = 0; index < iterations; index += 1)
        {
            var normalized = vector.Normalized();
            sink += (long)vector.Dot(normalized);
        }
        return sink;
    }

    private static long RunObjectCreateFree(BenchmarkState state, int iterations)
    {
        for (var index = 0; index < iterations; index += 1)
        {
            var node = new Node3D();
            state.RootNode.AddChild(node);
            state.RootNode.RemoveChild(node);
            node.Free();
        }
        return iterations;
    }

    private static long RunSignalCallback(BenchmarkState state, int iterations)
    {
        long sink = 0;
        for (var index = 0; index < iterations; index += 1)
        {
            if (!state.RootNode.IsConnected(Node.SignalName.TreeExited, state.SignalCallable))
            {
                state.RootNode.Connect(Node.SignalName.TreeExited, state.SignalCallable);
            }
            sink += 1;
        }
        return sink;
    }

    private static string PlatformName()
    {
        var name = OS.GetName().ToLowerInvariant();
        if (name.Contains("windows")) return "windows-x64";
        if (name.Contains("android")) return "android";
        if (name.Contains("mac")) return "macos";
        if (name.Contains("linux")) return "linux";
        return name;
    }

    private static string GodotVersion()
    {
        var info = Engine.GetVersionInfo();
        return info.TryGetValue("string", out var version) ? version.ToString() : "unknown";
    }

    private static string VideoAdapter()
    {
        try
        {
            var info = OS.GetVideoAdapterDriverInfo();
            return info.Length > 0 ? string.Join(" ", info) : "headless-or-unreported-gpu";
        }
        catch
        {
            return "headless-or-unreported-gpu";
        }
    }

    private static double PercentileSorted(double[] sorted, double ratio)
    {
        return sorted[Math.Min(sorted.Length - 1, (int)Math.Floor((sorted.Length - 1) * ratio))];
    }

    private static double Round(double value)
    {
        return Math.Round(value, 3);
    }

    private sealed record BenchmarkState(Node3D RootNode, Callable SignalCallable);

    private sealed record BenchmarkScenario(string Name, int Iterations, Func<BenchmarkState, int, long> Run);
}
`;
}

function normalizeSamples(values, scenarioName) {
  assert.ok(Array.isArray(values), `${scenarioName}.samplesNs missing`);
  const samples = values.map(Number).filter(Number.isFinite);
  assert.ok(samples.length > 0, `${scenarioName}.samplesNs empty`);
  return samples;
}

function avg(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function round(value) {
  return Number(Number(value).toFixed(3));
}

function writeFile(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text.endsWith("\n") ? text : `${text}\n`, "utf8");
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    switch (arg) {
      case "--fixture":
        options.fixture = true;
        break;
      case "--output":
        options.outputPath = next;
        index += 1;
        break;
      case "--godot-bin":
        options.godotBin = next;
        index += 1;
        break;
      case "--project-dir":
        options.projectDir = next;
        index += 1;
        break;
      case "--build-type":
        options.buildType = next;
        index += 1;
        break;
      case "--timeout-ms":
        options.timeoutMs = Number(next);
        index += 1;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

if (require.main === module) {
  const result = runCommercialCSharpBenchmark(parseArgs(process.argv.slice(2)));
  console.log(`C# benchmark sample written: ${path.relative(root, result.outputPath)}`);
}

module.exports = {
  CSHARP_RUNNER_SCENARIOS,
  createCSharpBenchmarkProject,
  createCSharpSampleFromRaw,
  resolveCSharpGodotExecutable,
  buildCSharpRunnerCommand,
  runCSharpBenchmark,
  runCommercialCSharpBenchmark,
  parseArgs,
};
