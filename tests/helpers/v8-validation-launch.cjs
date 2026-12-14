"use strict";

// Official release templates ignore script/path overrides. Package the same
// fixture as a project MainLoop instead; never add a scene or change the fixture.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const {inspectOfficialWindowsTemplate, officialWindowsTemplateSha256: templateSha256} = require("../../tools/windows-v8-public-gdextension/verify-official-template.cjs");
const {inspectCurrentValidationHost} = require("./v8-validation-host.cjs");
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write = (file, text) => fs.writeFileSync(file, text, {flag: "wx"});

function prepareValidationLaunch({executable, args, cwd, officialBinary = process.env.GODOTTSX_OFFICIAL_GODOT_BIN}) {
  if (!officialBinary || sha(executable) !== templateSha256) {
    return {executable, args, cwd, packed: false};
  }
  const host = inspectOfficialWindowsTemplate(executable);
  assert.equal(host.commonHost.sha256, templateSha256);
  assert.deepEqual([args[0], args[1], args[3]], ["--headless", "--path", "--script"]);
  const tail = args.slice(5);
  if (tail.length > 0) assert.deepEqual(tail, ["--quit-after", "600"]);
  const project = fs.realpathSync(args[2]), script = args[4];
  assert.match(script, /^res:\/\/[A-Za-z0-9_./-]+\.gd$/);
  const fixture = path.resolve(project, script.slice(6));
  assert.ok(fixture.startsWith(project + path.sep));
  const fixtureSha256 = sha(fixture);
  const projectFile = path.join(project, "project.godot");
  const originalProject = fs.readFileSync(projectFile, "utf8");
  assert.equal(originalProject.split("[application]").length, 2);
  assert.doesNotMatch(originalProject, /^run\/main_loop_type=/m);
  const stage = path.join(project, ".godottsx-launch");
  assert.ok(!fs.existsSync(stage), "拒绝覆盖已有的打包启动证据。");
  fs.mkdirSync(stage);
  const wrapper = 'class_name GodotTSXValidationMainLoop\nextends "' + script + '"\n';
  const packedProject = originalProject.replace("[application]",
    '[application]\nrun/main_loop_type="GodotTSXValidationMainLoop"');
  const cache = 'list=[{\n"base": &"SceneTree",\n"class": &"GodotTSXValidationMainLoop",\n' +
    '"icon": "",\n"is_abstract": false,\n"is_tool": false,\n"language": &"GDScript",\n' +
    '"path": "res://__godottsx_validation_main.gd"\n}]\n';
  write(path.join(stage, "project.godot"), packedProject);
  write(path.join(stage, "main.gd"), wrapper);
  write(path.join(stage, "global_script_class_cache.cfg"), cache);
  const overrides = new Map([
    ["project.godot", "project.godot"],
    ["__godottsx_validation_main.gd", "main.gd"],
    [".godot/global_script_class_cache.cfg", "global_script_class_cache.cfg"],
  ]);
  function list(directory, relative = "") {
    return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
      const resource = relative + entry.name;
      if (entry.isSymbolicLink()) throw new Error("Unexpected resource symlink: " + resource);
      if (entry.isDirectory()) {
        if ([".godottsx-launch", "user-home", ".git"].includes(entry.name)) return [];
        return list(path.join(directory, entry.name), resource + "/");
      }
      if (overrides.has(resource) || /\.(exe|dll|pck|pdb|obj|lib)$/i.test(entry.name)) return [];
      return [{source: path.join(directory, entry.name), resource: "res://" + resource}];
    });
  }
  const files = list(project);
  for (const [resource, source] of overrides) files.push({source: path.join(stage, source), resource: "res://" + resource});
  files.sort((a, b) => a.resource.localeCompare(b.resource));
  const pck = path.join(project, "tsx_validation_host.pck");
  const metadata = path.join(stage, "pack.json");
  write(metadata, JSON.stringify({output: pck, files}, null, 2) + "\n");
  const editor = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
  const editorInfo = inspectCurrentValidationHost(editor);
  const editorSha256 = editorInfo.commonHost.sha256;
  const editorBlob = path.join(root, ".generated-checks/windows-v8-public-gdextension-hosts/tsx_editor_host_462.exe");
  fs.mkdirSync(path.dirname(editorBlob), {recursive: true});
  if (!fs.existsSync(editorBlob) || sha(editorBlob) !== editorSha256) {
    const tmpEditor = `${editorBlob}.${process.pid}.tmp`;
    fs.copyFileSync(editorInfo.commonHost.realPath, tmpEditor);
    fs.renameSync(tmpEditor, editorBlob);
  }
  assert.equal(sha(editorBlob), editorSha256);
  const packer = path.join(root, "tools/windows-v8-acceptance-package/kit/pack.gd");
  const packArgs = ["--headless", "--path", project, "--script", packer, "--", metadata];
  const packed = cp.spawnSync(editorBlob, packArgs, {cwd: project, windowsHide: true,
    encoding: "utf8", timeout: 60000, maxBuffer: 16 * 1024 * 1024});
  assert.equal(sha(editorBlob), editorSha256);
  const packLog = (packed.stdout || "") + (packed.stderr || "");
  write(path.join(stage, "pack.log"), packLog);
  write(path.join(stage, "pack-result.json"), JSON.stringify({status: packed.status,
    signal: packed.signal, error: packed.error?.message || null, editorSha256,
    packerSha256: sha(packer), args: packArgs, fixtureExecuted: false}, null, 2) + "\n");
  assert.ifError(packed.error);
  assert.equal(packed.status, 0, packLog.slice(-4000));
  assert.ok(packLog.includes("godottsx_pck_export_passed:" + files.length));
  assert.equal(sha(fixture), fixtureSha256);
  assert.equal(fs.readFileSync(projectFile, "utf8"), originalProject);
  const blob = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-02/official-template.exe");
  fs.mkdirSync(path.dirname(blob), {recursive: true});
  if (!fs.existsSync(blob)) fs.copyFileSync(executable, blob, fs.constants.COPYFILE_EXCL);
  assert.equal(sha(blob), templateSha256);
  const localExe = path.join(project, "tsx_validation_host.exe");
  try {
    fs.linkSync(blob, localExe);
  } catch (error) {
    if (error && error.code === "EXDEV") {
      fs.copyFileSync(blob, localExe, fs.constants.COPYFILE_EXCL);
    } else {
      throw error;
    }
  }
  assert.ok(!path.basename(localExe).toLowerCase().startsWith("godot"));
  assert.equal(sha(localExe), templateSha256);
  // main.cpp's early no-main-scene gate requires a MainLoop argument. Release
  // templates then discard that override and use the identical project setting.
  const launch = {executable: localExe, args: ["--headless", "--main-loop", "GodotTSXValidationMainLoop", ...tail], cwd: project, packed: true};
  const receipt = path.join(stage, "launch.json");
  write(receipt, JSON.stringify({originalCommand: {executable, args, cwd}, launch,
    hostSha256: sha(localExe), pckSha256: sha(pck), fixtureSha256,
    projectSourceUnchanged: true, fixtureSourceUnchanged: true,
    addedSceneNodes: 0, engineBuilt: false, formalBenchmark: false,
    files: files.map(file => ({...file, sha256: sha(file.source)}))}, null, 2) + "\n");
  return {...launch, receipt};
}

module.exports = {prepareValidationLaunch};
