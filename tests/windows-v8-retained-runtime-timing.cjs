"use strict";

// R17 diagnostics. Only the private projects below .generated-checks are writable.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { artifactPath: host } = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const { observeDirectProcess } = require("../tools/windows-v8-benchmark-core/process-observation.cjs");
const { resolveWindowsSchedulingPolicy } = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs");

const root = path.resolve(__dirname, "..");
const workspace = process.env.GODOTTSX_R17_DIRECTORY || "r17-version-attribution";
assert.match(workspace, /^r17-[a-z0-9][a-z0-9-]*$/, "R17 measurements require a private output directory");
const bindingProfile = process.env.GODOTTSX_R17_PROFILE || "speed";
assert.ok(["speed", "compact"].includes(bindingProfile), "Unsupported GODOTTSX_R17_PROFILE: " + bindingProfile);
const base = path.join(root, ".generated-checks", workspace);
const official = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs");
const oldRun = "windows-v8-canonical-mechanisms-20261128T154225Z-46920";
const newRun = "d-20261211-speed-release";
const versions = ["nov28", "98910bff", "e29590f1", "62ddc24b", "957d49c7", "4112da01", "a4716d13", "ac00c3b7", "7fe40b33", "c1294cdd", "67ad5a24", "8d1b2a22", "HEAD", "WORKTREE"];
const isolatedBuilds = { "c1294cdd": "p11", "7fe40b33": "p11-p9" };
const retained = {
  "98910bff": "a9ad4648671c2def0e3c62a276921c291195fcf525c350c842b571e68198d4fc",
  "e29590f1": "cae51daf5b8d1a52f77b305897d2f32205801ee56546e1b64704f9cd9dfae349",
};
const runtimeInGit = bindingProfile === "compact"
  ? "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"
  : "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll";
const builder = "tools/build-minigame-js-resources/build-minigame-js-resources.cjs";
const bytesHash = data => crypto.createHash("sha256").update(data).digest("hex");
const sha = file => bytesHash(fs.readFileSync(file));
const read = file => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/u, ""));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 40 * 1024 * 1024 }).trim();

function exportBlob(revision, file, destination) {
  const fd = fs.openSync(destination, "wx");
  try {
    execFileSync("git", ["cat-file", "blob", revision + ":" + file], { cwd: root, stdio: ["ignore", fd, "pipe"] });
  } finally {
    fs.closeSync(fd);
  }
}

function sdkFiles(bundle, manifest) {
  return Object.fromEntries(manifest.modules.filter(name => name !== "entry.js" && name !== "entry.mjs.js")
    .sort().map(name => [name, sha(path.join(bundle, name))]));
}

function stageGitSdk(revision, dir, seedBundle, bundle) {
  const sdkRevision = revision === "WORKTREE" ? "HEAD" : revision;
  const source = path.join(dir, "git-inputs");
  fs.mkdirSync(source);
  const tar = path.join(dir, "git-inputs.tar");
  execFileSync("git", ["archive", "--format=tar", "-o", tar, sdkRevision, "js-core", "tools", "package.json", "package-lock.json"], { cwd: root });
  execFileSync("tar.exe", ["-xf", tar, "-C", source]);
  fs.unlinkSync(tar);
  if (revision === "WORKTREE") {
    fs.copyFileSync(path.join(root, "js-core/godot-typed-api.ts"), path.join(source, "js-core/godot-typed-api.ts"));
  }
  assert.equal(read(path.join(source, "package-lock.json")).packages["node_modules/typescript"].version, require("typescript").version);
  fs.mkdirSync(path.join(source, "node_modules"));
  fs.symlinkSync(path.join(root, "node_modules/typescript"), path.join(source, "node_modules/typescript"), "junction");
  const placeholder = path.join(dir, "sdk-entry");
  fs.mkdirSync(placeholder);
  fs.writeFileSync(path.join(placeholder, "entry.js"), "module.exports = {};\n");
  const result = require(path.join(source, builder)).buildMiniGameJsResources({
    root: source, sourceDir: placeholder, outputDir: bundle,
    commercial: true, bindingProfile, disableAotWasm: true, logger() {},
  });
  assert.equal(result.bindingProfile, bindingProfile);
  assert.equal(result.mode, "copy");
  for (const entry of ["entry.js", "entry.mjs.js"]) fs.copyFileSync(path.join(seedBundle, entry), path.join(bundle, entry));
  const manifest = { ...read(path.join(seedBundle, "godottsx.bundle.json")), modules: result.resources };
  save(path.join(bundle, "godottsx.bundle.json"), manifest);
  return manifest;
}

function projectFiles(dir) {
  const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
  return Object.fromEntries(files.map(entry => path.join(entry.parentPath, entry.name)).sort()
    .map(file => [path.relative(dir, file).split(path.sep).join("/"), sha(file)]));
}

function prepare(version, localDll, whole = false) {
  assert.ok(versions.includes(version), "Unknown R17 version");
  const old = version === "nov28";
  const brand = old ? "jsbradge" : "godottsx";
  const slot = path.join(official, old ? oldRun : newRun, "slot-1", brand);
  const sample = read(path.join(slot, "sample.json.raw.json"));
  const proof = read(path.join(slot, "sample.json.provenance.json"));
  const seed = path.join(slot, "project");
  const dir = path.join(base, whole ? "whole" : "projects", version);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir);
  const project = path.join(dir, "benchmark");
  const dllRelative = "addons/" + brand + "_runtime/bin/windows/release-v8/" + brand + "_runtime.dll";
  const dll = path.join(project, dllRelative);
  const seedProject = path.join(seed, "benchmark");
  let sourceFiles;
  if (old) {
    fs.cpSync(seed, dir, { recursive: true, errorOnExist: true, force: false });
    sourceFiles = projectFiles(seed);
    assert.deepEqual(projectFiles(dir), sourceFiles, "Incomplete historic slot copy");
  } else {
    fs.cpSync(seedProject, project, { recursive: true, filter: file => {
      const relative = path.relative(seedProject, file).split(path.sep).join("/");
      return !relative.endsWith("-windows-benchmark-staging.json") && !relative.startsWith(dllRelative);
    } });
  }
  let expected, origin, revision;
  if (old) {
    expected = proof.runtimeArtifact.sha256;
    assert.equal(expected, "d66624095e9658fb9c3be03ac05081ea2d62076fe0a0390b85b371e0d216ee1a");
    assert.equal(fs.statSync(dll).size, 71425024);
    assert.equal(read(dll + ".provenance.json").artifactSha256, expected);
    origin = path.join(seedProject, dllRelative);
    revision = proof.worktree;
  } else if (version === "WORKTREE") {
    revision = "WORKTREE";
    const freshness = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
    const def = freshness.windowsV8RuntimeArtifactDefinition(root, { target: "template_release", bindingProfile });
    const receipt = freshness.assertNativeRuntimeArtifactProvenance({
      root, artifactPath: def.artifactPath, artifactLabel: def.artifactLabel, expectedBuild: def.build,
      buildInputPaths: freshness.windowsV8RuntimeBuildInputPaths(root, { target: "template_release" }),
    });
    origin = def.artifactPath;
    expected = receipt.artifactSha256;
    fs.copyFileSync(origin, dll, fs.constants.COPYFILE_EXCL);
    fs.copyFileSync(origin + ".provenance.json", dll + ".provenance.json", fs.constants.COPYFILE_EXCL);
  } else {
    revision = git("rev-parse", version + "^{commit}");
    if (Object.hasOwn(isolatedBuilds, version)) {
      const isolated = path.join(root, ".generated-checks", isolatedBuilds[version]);
      const sourceRoot = path.join(isolated, "src");
      assert.equal(fs.readFileSync(path.join(isolated, "source-revision.txt"), "utf8").trim(), revision);
      const freshness = require(path.join(sourceRoot, "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"));
      const def = freshness.windowsV8RuntimeArtifactDefinition(sourceRoot, { target: "template_release", bindingProfile });
      const receipt = freshness.assertNativeRuntimeArtifactProvenance({
        root: sourceRoot, artifactPath: def.artifactPath, artifactLabel: def.artifactLabel, expectedBuild: def.build,
        buildInputPaths: freshness.windowsV8RuntimeBuildInputPaths(sourceRoot, { target: "template_release" }),
      });
      origin = def.artifactPath;
      expected = receipt.artifactSha256;
      fs.copyFileSync(origin, dll, fs.constants.COPYFILE_EXCL);
      fs.copyFileSync(origin + ".provenance.json", dll + ".provenance.json", fs.constants.COPYFILE_EXCL);
    } else if (Object.hasOwn(retained, version)) {
      assert.ok(localDll, "Historical speed release DLL required for " + version);
      origin = path.resolve(localDll);
      expected = retained[version];
      assert.equal(sha(origin), expected, origin);
      fs.copyFileSync(origin, dll, fs.constants.COPYFILE_EXCL);
    } else {
      origin = revision + ":" + runtimeInGit;
      exportBlob(revision, runtimeInGit, dll);
      exportBlob(revision, runtimeInGit + ".provenance.json", dll + ".provenance.json");
      const receipt = read(dll + ".provenance.json");
      assert.equal(receipt.build.bindingProfile, bindingProfile);
      assert.equal(receipt.build.target, "template_release");
      assert.ok(!receipt.build.shipping && !receipt.build.testProbes);
      expected = receipt.artifactSha256;
    }
  }
  assert.equal(sha(dll), expected, dll);
  const bundleRelative = "sample-game/windows-v8-benchmark";
  const seedBundle = path.join(seed, bundleRelative), bundle = path.join(dir, bundleRelative);
  let manifest;
  if (old) {
    manifest = read(path.join(bundle, brand + ".bundle.json"));
  } else {
    manifest = stageGitSdk(revision, dir, seedBundle, bundle);
  }
  const modules = sdkFiles(bundle, manifest);
  if (version === "67ad5a24") {
    const originals = sdkFiles(seedBundle, read(path.join(seedBundle, "godottsx.bundle.json")));
    assert.deepEqual(Object.keys(modules), Object.keys(originals));
    for (const name of Object.keys(modules)) {
      const text = location => fs.readFileSync(path.join(location, name), "utf8").replaceAll("\r\n", "\n");
      assert.equal(bytesHash(text(bundle)), bytesHash(text(seedBundle)), "SDK differs from the E1 release slot: " + name);
    }
  }
  const driverPath = old ? "tests/r17_informal_capture.gd" : "tests/headless_windows_v8_benchmark_validation.gd";
  const driver = path.join(project, driverPath);
  const originalDriver = fs.readFileSync(path.join(seedProject, "tests/headless_windows_v8_benchmark_validation.gd"), "utf8").replaceAll("\r\n", "\n");
  const publish = /\tif not evidence\.publish_raw_sample\(JSON\.stringify\(sample, "\\t"\)\):\n\t\tprinterr\([^\n]+\)\n\t\tquit\(1\)\n\t\treturn/g;
  assert.equal([...originalDriver.matchAll(publish)].length, 1);
  fs.writeFileSync(driver, originalDriver.replace(publish, [
    '\tsample["sampleSource"] = "r17-informal-retained-runtime"',
    '\tvar destination := FileAccess.open(OS.get_environment("R17_RESULT"), FileAccess.WRITE)',
    '\tif destination == null:', '\t\tquit(1)', '\t\treturn',
    '\tdestination.store_string(JSON.stringify(sample))', '\tdestination.close()',
  ].join("\n")));
  save(path.join(dir, "inputs.json"), {
    version, revision, bindingProfile, brand, origin, dllSha256: expected, dllRelative, entrySha256: sha(path.join(bundle, "entry.js")),
    driverPath, driverSha256: sha(driver), sourceFiles, modules,
    sdkTree: old ? null : (revision === "WORKTREE" ? git("rev-parse", "HEAD:js-core") : git("rev-parse", revision + ":js-core")),
    sdkBuilder: old ? null : (revision === "WORKTREE" ? git("rev-parse", "HEAD:" + builder) : git("rev-parse", revision + ":" + builder)),
    referenceBusiness: sample.scenarios.map(s => [s.name, s.iterations, s.observableResult]),
  });
  console.log("Prepared", version, expected, Object.keys(modules).length, "SDK modules");
}

function cpuTicks() {
  return os.cpus().reduce((total, cpu) => {
    total.idle += cpu.times.idle;
    total.all += Object.values(cpu.times).reduce((a, b) => a + b, 0);
    return total;
  }, { idle: 0, all: 0 });
}

function inputDir(version, mode) {
  if (version === "nov28" && mode === "whole") return path.join(base, "whole", version);
  return path.join(base, isSectionMode(mode) ? mode : "projects", version);
}

function isSectionMode(mode) {
  return ["sections", "independent", "identity", "controls"].includes(mode);
}

function prepareSections(version, mode) {
  assert.ok(versions.includes(version));
  const from = path.join(base, "projects", version), to = path.join(base, mode, version);
  const input = read(path.join(from, "inputs.json"));
  const bundle = "sample-game/windows-v8-benchmark";
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.mkdirSync(to);
  fs.cpSync(path.join(from, "benchmark"), path.join(to, "benchmark"), { recursive: true });
  fs.cpSync(path.join(from, bundle), path.join(to, bundle), { recursive: true });
  const { makeSectionEntry } = require("./helpers/v8-retained-runtime-sections.cjs");
  for (const file of ["entry.js", "entry.mjs.js"]) {
    const src = fs.readFileSync(path.join(from, bundle, file), "utf8");
    fs.writeFileSync(path.join(to, bundle, file), makeSectionEntry(src, mode));
  }
  const manifest = read(path.join(to, bundle, input.brand + ".bundle.json"));
  assert.deepEqual(sdkFiles(path.join(to, bundle), manifest), input.modules);
  save(path.join(to, "inputs.json"), { ...input, originalEntry: input.entrySha256,
    entrySha256: sha(path.join(to, bundle, "entry.js")) });
}

function runOne(version, number, block, out, policy, mode, projectParent = inputDir(version, mode)) {
  const sections = isSectionMode(mode);
  const project = path.join(projectParent, "benchmark");
  const input = read(path.join(projectParent, "inputs.json"));
  const prefix = input.brand.toUpperCase();
  const directory = path.join(out, String(number).padStart(2, "0") + "-" + version);
  fs.mkdirSync(directory);
  const file = path.join(directory, "sample.json");
  const env = buildStartupEnvironment("godottsx", file, process.env, {
    R17_RESULT: file, [prefix + "_BENCHMARK_AFFINITY_MASK"]: policy.processorAffinityMask,
    [prefix + "_BENCHMARK_PRIORITY_CLASS"]: policy.priorityClass, [prefix + "_ENGINE_TYPED_HOST_MODE"]: "public-gdextension",
    [prefix + "_BENCHMARK_BUILD_TYPE"]: "r17-informal-speed-release", [prefix + "_V8_STRONG_NON_REF_WRAPPERS"]: "0",
  });
  prepareStartupEnvironment(env, "godottsx");
  const launch = {}, cpu = cpuTicks();
  const run = observeDirectProcess(launch, directory, host,
    ["--headless", "--path", project, "--script", "res://" + (input.driverPath || "tests/headless_windows_v8_benchmark_validation.gd")],
    { cwd: root, env, encoding: "utf8", windowsHide: true, timeout: 360000 });
  const endCpu = cpuTicks();
  const busyPct = 100 * (1 - (endCpu.idle - cpu.idle) / (endCpu.all - cpu.all));
  save(path.join(directory, "launch.json"), { version, block, number, busyPct, launch });
  assert.ifError(run.error);
  assert.equal(run.status, 0, (run.stdout + run.stderr).slice(-2200));
  assert.doesNotMatch(run.stdout + run.stderr, /^(?:SCRIPT ERROR:|ERROR:|Fatal error)/m);
  const s = read(file);
  assert.equal(s.sampleSource, "r17-informal-retained-runtime");
  assert.equal(s.processId, run.pid);
  assert.equal(s.jsEngineVersion, "v8 13.6.233.17");
  assert.equal(s.runtimeMetrics.engineTypedHostMode, "public-gdextension");
  assert.equal(s.runtimeMetrics.engineTypedHostCapabilities, 131071);
  if (!sections && bindingProfile === "speed" && ["nov28", "ac00c3b7", "7fe40b33", "c1294cdd", "67ad5a24", "8d1b2a22", "HEAD", "WORKTREE"].includes(version)) {
    assert.equal(s.runtimeMetrics.generatedMethodDispatchCount, 64119452);
    assert.equal(s.runtimeMetrics.generatedPropertyDispatchCount, 42720007);
  }
  for (const p of [s.processScheduling.pre, s.processScheduling.post]) {
    assert.equal(p.processId, run.pid);
    assert.equal(p.processorAffinityMask, policy.processorAffinityMask);
    assert.equal(p.priorityClass, policy.priorityClass);
  }
  const business = s.scenarios.map(row => [row.name, row.iterations, row.observableResult]);
  if (!sections) assert.deepEqual(business, input.referenceBusiness);
  const warmupRounds = sections ? 8 : 20;
  const sampleRounds = sections ? 12 : 20;
  assert.deepEqual(s.measurementProtocol, {
    name: "round-robin-rotating-start-v1", cleanupBoundary: "outside-timed-scenario-run",
    iterationMultiplier: 1, warmupRounds, sampleRounds,
  });
  for (const row of s.scenarios) {
    assert.equal(row.samplesNs.length, sampleRounds);
    assert.ok(row.samplesNs.every(n => Number.isFinite(n) && n > 0), row.name);
    if (version !== "nov28") {
      assert.deepEqual(row.measuredResults, Array(sampleRounds).fill(row.observableResult));
      assert.deepEqual(row.warmupResults, Array(warmupRounds).fill(row.observableResult));
    }
  }
  console.log("R17", number, "block", block, version, "PID", run.pid, s.scenarios.length, "scenarios");
  return business;
}

function measure(name, selected, mode = "main") {
  assert.match(name, /^[a-z0-9-]+$/);
  assert.ok(selected.length > 0 && selected.every(v => versions.includes(v)) && new Set(selected).size === selected.length);
  if (mode === "whole") assert.ok(selected.includes("nov28"), "The whole-project check requires the November 28 slot");
  const report = read(path.join(official, newRun, "canonical-mechanism-report.json"));
  const exeSha256 = sha(host);
  assert.equal(exeSha256, report.artifacts.commonHost.artifactSha256);
  const sections = isSectionMode(mode);
  const inputs = selected.map(v => read(path.join(inputDir(v, mode), "inputs.json")));
  for (const input of inputs) {
    assert.deepEqual(input.referenceBusiness, inputs[0].referenceBusiness);
    assert.equal(sha(path.join(inputDir(input.version, mode), "benchmark", input.dllRelative)), input.dllSha256);
  }
  const policy = resolveWindowsSchedulingPolicy();
  const first = selected.filter((_, i) => i % 2 === 0).concat(selected.filter((_, i) => i % 2));
  const second = selected.slice(Math.floor(selected.length / 2)).concat(selected.slice(0, Math.floor(selected.length / 2)));
  let blocks = [first, [...first].reverse(), second, [...second].reverse()];
  if (selected.length === 3 && (selected.includes("HEAD") || selected.includes("WORKTREE") ||
      ((sections || name === "main-repeat") && selected.includes("c1294cdd")))) {
    // Give each P11 revision each starting position, including the newly built runtime.
    const [a, b, c] = selected;
    blocks = [[a, b, c], [b, c, a], [c, a, b], [a, c, b]];
  }
  if (selected.length === 4 && ["ac00c3b7", "7fe40b33", "c1294cdd", "67ad5a24"].every(v => selected.includes(v))) {
    // Each revision occupies each position once and follows each other revision once.
    const [a, b, c, d] = selected;
    blocks = [[a, b, d, c], [b, c, a, d], [c, d, b, a], [d, a, c, b]];
  }
  if (mode === "verify") blocks = [selected];
  if (mode === "whole") blocks = [selected, [...selected].reverse(), selected];
  const out = path.join(base, name);
  fs.mkdirSync(out);
  save(path.join(out, "plan.json"), { type: mode === "verify" ? "staging-verification" : "informal-speed-release-only", mode, host, exeSha256, policy, inputs, blocks });
  let number = 0;
  let reference;
  for (const [index, block] of blocks.entries()) {
    for (const version of block) {
      const result = runOne(version, ++number, index + 1, out, policy, mode);
      if (reference) assert.deepEqual(result, reference);
      else reference = result;
    }
  }
  assert.equal(sha(host), exeSha256);
  if (mode === "whole") {
    const input = inputs.find(item => item.version === "nov28");
    for (const [file, expected] of Object.entries(input.sourceFiles)) {
      assert.equal(sha(path.join(inputDir("nov28", mode), file)), expected, file);
    }
  }
  save(path.join(out, "complete.json"), { processes: number, scenariosPerProcess: reference.length, measuredRounds: sections ? 12 : 20, formalSamples: 0 });
}

if (require.main === module) {
  const [action, ...args] = process.argv.slice(2);
  if (action === "--prepare") prepare(...args);
  else if (action === "--prepare-whole") prepare("nov28", undefined, true);
  else if (action === "--prepare-sections") prepareSections(args[0], "sections");
  else if (action === "--prepare-independent") prepareSections(args[0], "independent");
  else if (action === "--prepare-identity") prepareSections(args[0], "identity");
  else if (action === "--prepare-controls") prepareSections(args[0], "controls");
  else if (action === "--measure") measure(args[0], args.slice(1));
  else if (action === "--whole") measure(args[0], args.slice(1), "whole");
  else if (action === "--verify-project") measure(args[0], args.slice(1), "verify");
  else if (action === "--sections") measure(args[0], args.slice(1), "sections");
  else if (action === "--independent") measure(args[0], args.slice(1), "independent");
  else if (action === "--identity") measure(args[0], args.slice(1), "identity");
  else if (action === "--controls") measure(args[0], args.slice(1), "controls");
  else throw new Error("Use --prepare, --prepare-whole, --prepare-sections, --prepare-independent, --prepare-identity, --prepare-controls, --verify-project, --measure, --whole, --sections, --independent, --identity or --controls.");
}

module.exports = { base, runOne };
