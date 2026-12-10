"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { syncBinariesAndEditor, runBundleOnce } = require("../godottsx-cli/godottsx-cli.cjs");
const { windowsV8RuntimeArtifactDefinition, windowsV8RuntimeBuildInputPaths, assertNativeRuntimeArtifactProvenance } =
  require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { defaultEditor, inspect } = require("../windows-v8-public-gdextension/official-godot-receipts.cjs");
const root = path.resolve(__dirname, "../..");
const demo = path.join(root, "godot-js-bridge-demo");
const archived = path.join(root, "projects/basketball-comparison/godottsx");
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

async function prepare() {
  const parent = path.join(root, ".generated-checks/windows-v8-canonical-commercial");
  fs.mkdirSync(parent, { recursive: true });
  const stage = fs.mkdtempSync(path.join(parent, "basketball-current-"));
  const project = path.join(stage, "godottsx");
  const scene = "scenes/basketball/basketball_demo.tscn";
  const scripts = ["scripts/ts/BasketballGameManager.ts", "scripts/ts/BasketballBall.ts"];
  const descriptor = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  // pair.gd installs one shared runtime before mounting the archived scenes.
  // Keep the comparison's input driver, camera, lighting, physics and assets.
  const sceneInputs = ["project.godot", "icon.svg", "icon.svg.import", "assets/basketball", "scenes/basketball", "__pair"];
  for (const relative of [...sceneInputs, ...scripts, descriptor]) {
    const source = sceneInputs.includes(relative) ? archived : demo;
    fs.mkdirSync(path.dirname(path.join(project, relative)), { recursive: true });
    fs.cpSync(path.join(source, relative), path.join(project, relative), { recursive: true });
  }
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + descriptor + "\n");
  const bundle = path.join(project, "native-js/basketball");
  const generator = path.join(root, "tools/godot-native-js-resources/build-godot-native-js-resources.cjs");
  const args = [generator, "--out", bundle, "--binding-profile", "speed"];
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit", windowsHide: true });
  execFileSync(process.execPath, [...args, "--check"], { cwd: root, stdio: "inherit", windowsHide: true });
  syncBinariesAndEditor(project, "speed");
  const host = inspect("editor", defaultEditor()).commonHost;
  execFileSync(host.realPath, ["--headless", "--editor", "--import", "--path", project],
    { cwd: project, windowsHide: true, timeout: 180000 });
  await runBundleOnce(project, { profile: "speed", sourcemap: true, silent: true });
  const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" });
  const receipt = assertNativeRuntimeArtifactProvenance({ root, ...def, expectedBuild: def.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
  const comparisonInputs = [scene, "scenes/basketball/basketball_ball.tscn", "project.godot",
    "__pair/court_base.gd", "__pair/pair.gd"];
  for (const file of comparisonInputs) assert.equal(hash(path.join(project, file)), hash(path.join(archived, file)), file);
  for (const flavor of ["debug", "release"]) {
    assert.equal(hash(path.join(project, "addons/godottsx_runtime/bin/windows", flavor, "godottsx_runtime.dll")), receipt.artifactSha256);
  }
  const evidence = {
    project, projectHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    archivedReference: "projects/basketball-comparison/godotjs",
    nativeSource: "sample-game/basketball", bindingProfile: "speed", runtimeSha256: receipt.artifactSha256,
    importHostSha256: host.sha256, nativeBundleSha256: hash(path.join(bundle, "godottsx.bundle.json")),
    sources: Object.fromEntries([...comparisonInputs, ...scripts].map(file => [file, hash(path.join(project, file))])),
    archivedSceneSha256: hash(path.join(archived, scene)),
    formalProcessCount: 0, rawTimingSampleCount: 0,
  };
  fs.writeFileSync(path.join(stage, "preparation.json"), JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(evidence, null, 2));
}
if (require.main === module) prepare().catch(error => { console.error(error); process.exitCode = 1; });
