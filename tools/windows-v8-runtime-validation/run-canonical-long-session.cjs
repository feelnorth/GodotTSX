#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { readCanonicalContractForMode, LEGACY_TYPED_HOST_MODE, PUBLIC_TYPED_HOST_MODE } =
  require("../windows-v8-canonical-commercial/mechanism-family-contract.cjs");
const { validateCanonicalCommercialReport } = require("../windows-v8-canonical-commercial/report-writer.cjs");
const { resolveValidationInputs } = require("./validation-inputs.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { entrySource, fixtureSource } = require("./canonical-long-session-source.cjs");
const { analyzeCanonicalWorker } = require("./canonical-long-session-evidence.cjs");
const { parseCanonicalLongSessionReport } = require("./canonical-long-session-report.cjs");
const writeCurrentV8Sdk = require("../../tests/helpers/v8-current-sdk.cjs");
const { inspectCurrentValidationHost } = require("../../tests/helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../windows-v8-public-gdextension/verify-official-template.cjs");
const { prepareValidationLaunch } = require("../../tests/helpers/v8-validation-launch.cjs");
const root = path.resolve(__dirname, "../.."), sampler = path.join(__dirname, "run-process-with-memory-sampling.ps1");
const runtimeModule = "addons/runtime/runtime.dll";
const runtimeInput = "benchmark/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll";
const modules = ["godottsx/generated/godot.typed.generated.js", "godottsx/generated/godot.typed.ids.js",
  "godottsx/generated/godot.full.generated.js", "godottsx/generated/godot.full.ids.js", "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js", "godottsx/godot-runtime-context.js", "godottsx/godot-native-containers.js", "godottsx/godot-variant-types.js"];
function sha(p) {
  const fd = fs.openSync(p, "r"), buffer = Buffer.allocUnsafe(1048576), hash = crypto.createHash("sha256");
  try { for (;;) { const count = fs.readSync(fd, buffer, 0, buffer.length, null); if (!count) break; hash.update(buffer.subarray(0, count)); } return hash.digest("hex"); }
  finally { fs.closeSync(fd); }
}
const relative = p => path.relative(root, p).replace(/\\/gu, "/");
const readJson = p => JSON.parse(fs.readFileSync(p, "utf8"));
function write(p, content) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content, { flag: "wx" }); }
const writeJson = (p, value) => write(p, JSON.stringify(value, null, 2) + "\n");
const evidence = p => ({ path: relative(p), bytes: fs.statSync(p).size, sha256: sha(p) });

function ensureRenamedEditorHost(editorInfo) {
  const editorSha256 = editorInfo.commonHost.sha256;
  const editorBlob = path.join(root, ".generated-checks/windows-v8-public-gdextension-hosts/tsx_editor_host_462.exe");
  fs.mkdirSync(path.dirname(editorBlob), { recursive: true });
  if (!fs.existsSync(editorBlob) || sha(editorBlob) !== editorSha256) {
    const tmpEditor = `${editorBlob}.${process.pid}.tmp`;
    fs.copyFileSync(editorInfo.commonHost.realPath, tmpEditor);
    fs.renameSync(tmpEditor, editorBlob);
  }
  assert.equal(sha(editorBlob), editorSha256);
  return { checkPath: editorBlob, checkSha256: editorSha256 };
}

function resolveCurrentPublicInputs(contract) {
  const releaseDefinition = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" });
  const releasePath = releaseDefinition.artifactPath;
  const releaseFresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: releasePath,
    artifactLabel: "windows-v8-canonical-long-session-release",
    requireProvenance: true,
    expectedBuild: releaseDefinition.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  const releaseProvenance = releaseFresh.provenance;
  const releaseProvenancePath = releaseFresh.provenancePath || `${releasePath}.provenance.json`;
  const build = releaseProvenance.build;
  assert.deepEqual(
    [build.platform, build.arch, build.target, build.bindingProfile, build.runtimeVariant, build.lifetimeBackend, build.testProbes],
    ["windows", "x86_64", "template_release", "speed", "v8", contract.contract.runtime.lifetimeBackend, false],
  );
  const version = contract.contract.sampling.commonGodotHostVersion;
  const host = inspectOfficialWindowsTemplate(path.join(process.env.APPDATA,
    `Godot/export_templates/${version}.stable/windows_release_x86_64.exe`));
  const editor = inspectCurrentValidationHost(path.join(root, `.tools/godot-standard-${version}/Godot_v${version}-stable_win64.exe`));
  assert.equal(host.commonHostProvenance.releaseTag, `${version}-stable`);
  assert.equal(editor.commonHostProvenance.releaseTag, `${version}-stable`);
  const { checkPath, checkSha256 } = ensureRenamedEditorHost(editor);
  return {
    releasePath,
    releaseProvenance,
    sdkFiles: null,
    hostPath: host.commonHost.realPath,
    hostProvenancePath: host.provenancePath,
    checkPath,
    checkSha256,
    protectedInputs: [
      evidence(releaseProvenancePath),
      evidence(host.provenancePath),
      evidence(editor.provenancePath),
      evidence(editor.commonHost.realPath),
      evidence(require.resolve("../../tests/helpers/v8-validation-host.cjs")),
      evidence(require.resolve("../../tests/helpers/v8-validation-launch.cjs")),
      evidence(path.join(root, "tools/windows-v8-acceptance-package/kit/pack.gd")),
    ],
  };
}

function resolvePublicInputs(formalRun, contract) {
  const reportPath = path.join(formalRun, "canonical-mechanism-report.json");
  const report = validateCanonicalCommercialReport(readJson(reportPath), { contractEvidence: contract });
  assert.equal(report.comparisonQualification?.passed, true);
  assert.equal(report.processPairCount, contract.contract.sampling.processPairs);
  const artifact = report.artifacts.godottsxRuntime;
  assert.equal(artifact.bindingProfile, "speed");
  assert.equal(artifact.typedHostMode, PUBLIC_TYPED_HOST_MODE);
  const [firstPair] = report.processPairs;
  assert.equal(firstPair.processIndex, 1);
  assert.equal(firstPair.provenanceVerified, true);
  const sampleDirectory = path.join(formalRun, "slot-1/godottsx");
  const sampleProvenancePath = path.join(sampleDirectory, "sample.json.provenance.json");
  const sampleProvenanceEvidence = evidence(sampleProvenancePath);
  assert.equal(sampleProvenanceEvidence.sha256, firstPair.sourceEvidence.godottsx.provenance.sha256);
  const sample = readJson(sampleProvenancePath);
  assert.equal(sample.runtimeArtifact.sha256, artifact.artifactSha256);
  const project = path.join(sampleDirectory, "project");
  const archive = new Map(sample.generatedInputs.files.map(file => [file.path, file]));
  function qualifiedFile(file) {
    const actual = evidence(path.join(project, file));
    assert.equal(actual.sha256, archive.get(file)?.sha256, file);
    assert.equal(actual.bytes, archive.get(file)?.bytes, file);
    return actual;
  }

  const release = qualifiedFile(runtimeInput);
  const provenance = qualifiedFile(runtimeInput + ".provenance.json");
  const releaseProvenance = readJson(path.join(root, provenance.path));
  assert.equal(release.sha256, artifact.artifactSha256);
  assert.equal(releaseProvenance.artifactSha256, artifact.artifactSha256);
  assert.equal(releaseProvenance.sourceFingerprint, artifact.sourceFingerprint);
  const build = releaseProvenance.build;
  assert.deepEqual([build.platform, build.arch, build.target, build.bindingProfile, build.runtimeVariant, build.lifetimeBackend, build.testProbes],
    ["windows", "x86_64", "template_release", "speed", "v8", contract.contract.runtime.lifetimeBackend, false]);

  const sdkFiles = modules.map(module => ({ module, ...qualifiedFile("sample-game/windows-v8-benchmark/" + module) }));
  const version = contract.contract.sampling.commonGodotHostVersion;
  const host = inspectOfficialWindowsTemplate(path.join(process.env.APPDATA,
    `Godot/export_templates/${version}.stable/windows_release_x86_64.exe`));
  const editor = inspectCurrentValidationHost(path.join(root, `.tools/godot-standard-${version}/Godot_v${version}-stable_win64.exe`));
  assert.equal(host.commonHostProvenance.releaseTag, `${version}-stable`);
  assert.equal(editor.commonHostProvenance.releaseTag, `${version}-stable`);
  const { checkPath, checkSha256 } = ensureRenamedEditorHost(editor);
  return {
    releasePath: path.join(root, release.path), releaseProvenance, sdkFiles,
    hostPath: host.commonHost.realPath, hostProvenancePath: host.provenancePath, checkPath, checkSha256,
    protectedInputs: [evidence(reportPath), sampleProvenanceEvidence, provenance, evidence(host.provenancePath), evidence(editor.provenancePath),
      evidence(editor.commonHost.realPath), evidence(require.resolve("../../tests/helpers/v8-validation-host.cjs")),
      evidence(require.resolve("../../tests/helpers/v8-validation-launch.cjs")),
      evidence(path.join(root, "tools/windows-v8-acceptance-package/kit/pack.gd"))],
  };
}

function prepareTemplate(template, selection, spec) {
  write(path.join(template, "project.godot"), 'config_version=5\n[application]\nconfig/name="GodotTSX canonical long session"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
  write(path.join(template, "addons/runtime/runtime.gdextension"), '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.release.x86_64="res://addons/runtime/runtime.dll"\nwindows.debug.x86_64="res://addons/runtime/runtime.dll"\n');
  fs.copyFileSync(selection.releasePath, path.join(template, runtimeModule), fs.constants.COPYFILE_EXCL);
  write(path.join(template, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
  write(path.join(template, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  const sdk = selection.sdkFiles ? {
    kind: "sealed-formal-commonjs-sdk", bindingProfile: "speed",
    modules: selection.sdkFiles.map(file => {
      const target = path.join(template, "bundle", file.module);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(root, file.path), target, fs.constants.COPYFILE_EXCL);
      assert.equal(sha(target), file.sha256, file.module);
      return { module: file.module, source: file.path, sourceSha256: file.sha256, outputSha256: file.sha256 };
    }),
  } : writeCurrentV8Sdk(root, path.join(template, "bundle"), modules, "speed");
  write(path.join(template, "bundle/entry.js"), entrySource(spec));
  writeJson(path.join(template, "bundle/godottsx.bundle.json"), { name: "canonical-long-session", entry: "entry.js",
    healthCheckFunction: "__canonicalLongHealth", modules: ["entry.js", ...modules], runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"] });
  write(path.join(template, "run.gd"), fixtureSource(spec));
  return sdk;
}
function environment(workerRoot, mode) {
  const user = path.join(workerRoot, "user-home"); fs.mkdirSync(path.join(user, "xdg-config"), { recursive: true });
  const env = { ...process.env, APPDATA: user, XDG_CONFIG_HOME: path.join(user, "xdg-config"),
    GODOTTSX_ENGINE_TYPED_HOST_MODE: mode, GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8" };
  if (mode === PUBLIC_TYPED_HOST_MODE) {
    env.LOCALAPPDATA = path.join(user, "local");
    env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS = "0";
  }
  delete env.GODOTTSX_NATIVE_TRACE;
  return env;
}
function runWorker({ workerIndex, runRoot, template, selection, contract, sdk, packedLaunch, cancellationPath }) {
  const spec = contract.longSession;
  const mode = contract.runtime.typedHostMode;
  const workerRoot = path.join(runRoot, `process-${workerIndex}`), project = path.join(workerRoot, "project");
  // 三份项目独立运行；本轮私有模板的只读 DLL 和 SDK 只在磁盘上保存一份。
  const shared = packedLaunch ? [runtimeModule, packedLaunch.exe, packedLaunch.pack, ...modules.map(module => "bundle/" + module)] : [];
  const sharedSources = new Set(shared.map(file => path.join(template, file)));
  fs.cpSync(template, project, { recursive: true, errorOnExist: true, force: false,
    filter: source => !sharedSources.has(source) && path.basename(source) !== ".godottsx-launch" });
  for (const file of shared) fs.linkSync(path.join(template, file), path.join(project, file));
  const stdout = path.join(workerRoot, "godot.stdout.log"), stderr = path.join(workerRoot, "godot.stderr.log");
  const memoryPath = path.join(workerRoot, "os-memory-samples.json"), progressPath = path.join(workerRoot, "progress.jsonl");
  const boundaryPath = path.join(workerRoot, "memory-boundary");
  fs.mkdirSync(boundaryPath);
  const command = { executable: packedLaunch ? path.join(project, packedLaunch.exe) : selection.hostPath,
    args: packedLaunch ? packedLaunch.args : ["--headless", "--path", project, "--script", "res://run.gd"],
    cwd: packedLaunch ? project : root,
    timeoutMs: spec.minimumDurationMinutes * 60000 + 180000 };
  const deployment = packedLaunch ? [evidence(command.executable), evidence(path.join(project, packedLaunch.pack))] : [];
  if (packedLaunch) assert.deepEqual(deployment.map(file => file.sha256), [packedLaunch.exeSha256, packedLaunch.packSha256]);
  const sdkFiles = modules.map(m => evidence(path.join(project, "bundle", m)));
  const staged = evidence(path.join(project, runtimeModule));
  assert.equal(staged.sha256, selection.releaseProvenance.artifactSha256);
  for (const [index, file] of sdkFiles.entries()) assert.equal(file.sha256, sdk.modules[index].outputSha256);
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", sampler, "-Executable", command.executable,
    "-WorkingDirectory", command.cwd, "-ArgumentsBase64", Buffer.from(JSON.stringify(command.args)).toString("base64"),
    "-StdoutPath", stdout, "-StderrPath", stderr, "-SamplesPath", memoryPath,
    "-SampleIntervalMs", "250", "-TimeoutMs", String(command.timeoutMs),
    "-CycleBoundaryPath", boundaryPath, "-CycleBoundaryCount", String(spec.cycleCount),
    "-MaximumWorkingSetBytes", String(spec.maximumWorkingSetPeakBytes),
    "-MaximumPrivateBytes", String(spec.maximumPrivateBytesPeakBytes), "-CancellationPath", cancellationPath];
  const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const env = { ...environment(workerRoot, mode), GODOTTSX_CANONICAL_LONG_PROGRESS: progressPath,
    GODOTTSX_CANONICAL_LONG_MEMORY_BOUNDARY: boundaryPath };
  writeJson(path.join(workerRoot, "command.json"), { command, sampler: evidence(sampler), wrapper: { executable: powershell, args }, staged, sdkFiles, deployment,
    typedHostMode: env.GODOTTSX_ENGINE_TYPED_HOST_MODE, strongNonRefWrappers: env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS });
  return new Promise(resolve => {
    const child = spawn(powershell, args, { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let wrapperOut = "", wrapperErr = "", spawnError = null;
    child.stdout.on("data", b => { wrapperOut += b; }); child.stderr.on("data", b => { wrapperErr += b; });
    child.on("error", error => { spawnError = error; });
    const observer = setInterval(() => {
      try { const records = fs.readFileSync(progressPath, "utf8").trim().split(/\r?\n/u).filter(Boolean); const last = JSON.parse(records.at(-1));
        console.log(JSON.stringify({ workerIndex, phase: last.phase, cycle: last.cycle })); }
      catch (_) { /* 尚未生成完整行；原文件保留，不据此判通过。 */ }
    }, 30000);
    child.on("close", (status, signal) => {
      clearInterval(observer); write(path.join(workerRoot, "sampler.log"), wrapperOut + "\n" + wrapperErr);
      const result = { workerIndex, status, signal, error: spawnError?.message || null, command, staged, passed: false };
      try {
        assert.equal(status, 0, "内存采样子进程失败。"); assert.equal(signal, null); assert.equal(spawnError, null);
        const output = fs.readFileSync(stdout, "utf8") + fs.readFileSync(stderr, "utf8");
        assert.doesNotMatch(output, /(?:\bERROR:|SCRIPT ERROR:|ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:)/u);
        const runtimeReport = parseCanonicalLongSessionReport(output);
        const memory = readJson(memoryPath), progress = fs.readFileSync(progressPath, "utf8").trim().split(/\r?\n/u).map(s => JSON.parse(s));
        assert.equal(path.resolve(memory.executable).toLowerCase(), path.resolve(command.executable).toLowerCase());
        assert.equal(path.resolve(memory.workingDirectory).toLowerCase(), command.cwd.toLowerCase());
        result.analysis = analyzeCanonicalWorker({ workerIndex, spec, memory, progress, runtimeReport });
        if (mode === PUBLIC_TYPED_HOST_MODE) verifyPublicSession(contract, progress, runtimeReport);
        assert.equal(sha(path.join(project, runtimeModule)), staged.sha256);
        for (const file of [...sdkFiles, ...deployment]) assert.equal(sha(path.join(root, file.path)), file.sha256);
        for (const p of [stdout, stderr, memoryPath, progressPath]) (result.rawFiles ||= []).push(evidence(p));
        result.passed = true;
      } catch (error) {
        result.error = error.stack || String(error);
        if (!fs.existsSync(cancellationPath)) writeJson(cancellationPath, { failedWorker: workerIndex, at: new Date().toISOString() });
        for (const p of [stdout, stderr, memoryPath, progressPath]) if (fs.existsSync(p)) (result.rawFiles ||= []).push(evidence(p));
      }
      writeJson(path.join(workerRoot, "worker-result.json"), result); resolve(result);
    });
  });
}

function verifyPublicSession(contract, progress, report) {
  const { typedHostMode, lifetimeBackend } = contract.runtime;
  assert.equal(report.finalHealth.engineTypedHost.mode, typedHostMode);
  for (const cycle of progress.filter(record => record.phase === "cycle")) {
    assert.equal(cycle.arena.lifetimeBackend, lifetimeBackend);
    assert.equal(cycle.arena.strongNonRefWrapperPolicy, false);
  }
}

async function main() {
  assert.equal(process.platform, "win32");
  const args = process.argv.slice(2);
  const isPublicCurrent = args[0] === "--public-gdextension" && (args.length === 1 || (args.length === 2 && args[1] === "--current-speed-release"));
  const isPublicFormal = args.length === 2 && args[0] === "--public-gdextension" && args[1].length > 0 && args[1] !== "--current-speed-release";
  const isPublic = isPublicCurrent || isPublicFormal;
  assert.ok(args.length === 0 || isPublic, "用法：run-canonical-long-session.cjs [--public-gdextension [--current-speed-release | <正式对照目录>]]");
  const mode = isPublic ? PUBLIC_TYPED_HOST_MODE : LEGACY_TYPED_HOST_MODE;
  const contract = readCanonicalContractForMode(mode), spec = contract.contract.longSession;
  const sourceFiles = [__filename, sampler, path.join(__dirname, "canonical-long-session-source.cjs"),
    path.join(__dirname, "canonical-long-session-evidence.cjs"), path.join(__dirname, "canonical-long-session-report.cjs"),
    path.join(__dirname, "validation-inputs.cjs")].map(evidence);
  const runRoot = path.join(root, ".generated-checks/windows-v8-canonical-long-session", `${Date.now()}-${process.pid}`);
  fs.mkdirSync(path.dirname(runRoot), { recursive: true });
  fs.mkdirSync(runRoot, { recursive: false });
  writeJson(path.join(runRoot, "started.json"), { at: new Date().toISOString(), contractSha256: contract.sha256, spec, retries: 0, formalPerformanceSamples: 0 });
  const selection = isPublicCurrent
    ? resolveCurrentPublicInputs(contract)
    : isPublicFormal
      ? resolvePublicInputs(path.resolve(args[1]), contract)
      : resolveValidationInputs(root, { bindingProfile: "speed", commonHost: true });
  if (selection.protectedInputs) sourceFiles.push(...selection.protectedInputs);
  for (const file of sourceFiles) assert.equal(sha(path.join(root, file.path)), file.sha256, "来源检查期间验证源码变化。");
  const runtime = evidence(selection.releasePath), host = evidence(selection.hostPath);
  const template = path.join(runRoot, "template"), sdk = prepareTemplate(template, selection, spec);
  writeJson(path.join(runRoot, "inputs.json"), { runtime, host, runtimeProvenance: selection.releaseProvenance,
    hostProvenanceSha256: sha(selection.hostProvenancePath), sdk, sourceFiles, contractSha256: contract.sha256 });
  const templateArgs = ["--headless", "--path", template, "--script", "res://run.gd"];
  if (selection.checkSha256) assert.equal(sha(selection.checkPath), selection.checkSha256);
  const check = spawnSync(selection.checkPath || selection.hostPath, [...templateArgs, "--check-only"],
    { cwd: root, env: environment(path.join(runRoot, "syntax-check"), mode), windowsHide: true, timeout: 60000, encoding: "utf8", maxBuffer: 8 * 1048576 });
  if (selection.checkSha256) assert.equal(sha(selection.checkPath), selection.checkSha256);
  write(path.join(runRoot, "syntax-check.log"), (check.stdout || "") + "\n" + (check.stderr || ""));
  writeJson(path.join(runRoot, "syntax-check.json"), { status: check.status, signal: check.signal, error: check.error?.message || null });
  assert.equal(check.status, 0, "Godot长期夹具语法预检失败。");
  assert.doesNotMatch((check.stdout || "") + (check.stderr || ""), /(?:ERROR:|SCRIPT ERROR:)/u);
  let packedLaunch;
  if (isPublic) {
    const launch = prepareValidationLaunch({ executable: selection.hostPath, args: templateArgs, cwd: root,
      officialBinary: selection.hostPath });
    assert.equal(launch.packed, true);
    const receipt = readJson(launch.receipt);
    assert.equal(receipt.hostSha256, host.sha256);
    const exe = path.basename(launch.executable), pack = path.parse(exe).name + ".pck";
    assert.ok(!exe.toLowerCase().startsWith("godot"), "长会话打包进程文件名不能以godot开头。");
    packedLaunch = { exe, pack, args: launch.args, exeSha256: receipt.hostSha256, packSha256: receipt.pckSha256 };
    sourceFiles.push(evidence(launch.receipt));
  }
  for (const file of sourceFiles) assert.equal(sha(path.join(root, file.path)), file.sha256, "启动目标前验证源码变化。");
  assert.equal(sha(selection.releasePath), runtime.sha256);
  assert.equal(sha(selection.hostPath), host.sha256);
  const cancellationPath = path.join(runRoot, "cancel.json"), tasks = [];
  console.log("canonical long-session root: " + relative(runRoot));
  for (let workerIndex = 1; workerIndex <= spec.processCount; workerIndex++)
    tasks.push(runWorker({ workerIndex, runRoot, template, selection, contract: contract.contract, sdk, packedLaunch, cancellationPath }));
  const results = await Promise.all(tasks);
  const unique = new Set(results.map(r => r.analysis?.processId).filter(Boolean));
  let sourceUnchanged = sha(selection.releasePath) === runtime.sha256 && sha(selection.hostPath) === host.sha256;
  for (const file of sourceFiles) sourceUnchanged = sourceUnchanged && sha(path.join(root, file.path)) === file.sha256;
  for (const file of sdk.modules) sourceUnchanged = sourceUnchanged && sha(path.join(root, file.source)) === file.sourceSha256;
  const passed = results.every(r => r.passed) && unique.size === spec.processCount && sourceUnchanged;
  const report = { schema: "godottsx-windows-v8-canonical-commercial-long-session-v1", completedAt: new Date().toISOString(),
    contractSha256: contract.sha256, runtimeArtifactSha256: runtime.sha256, hostArtifactSha256: host.sha256,
    sourceFingerprint: selection.releaseProvenance.sourceFingerprint, processCount: spec.processCount, cycleCount: spec.cycleCount, typedHostMode: mode,
    processExecution: "independent-projects-concurrent-absolute-memory-only", performanceComparisonAllowed: false,
    apiTimingCollected: false, originalPerformanceReportsChanged: false, sourceUnchanged, results,
    workers: results.filter(r => r.passed).map(r => ({ ...r.analysis, provenanceVerified: sourceUnchanged })), passed,
    finalCommercialClaimAllowed: false };
  writeJson(path.join(runRoot, "report.json"), report);
  console.log(JSON.stringify({ report: relative(path.join(runRoot, "report.json")), passed, workers: report.workers.length }));
  assert.equal(passed, true, "原canonical长期合同未通过；原失败保留，不自动重试。");
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { prepareTemplate, resolveCurrentPublicInputs };
