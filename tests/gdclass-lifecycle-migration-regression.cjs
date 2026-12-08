"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");
const { migrateProjectHooks, validateProjectHooks } = require("../tools/godottsx-script-metadata/lifecycle-migration.cjs");
const root = path.resolve(__dirname, "..");
const files = [
  { relPath: "ok.ts", sourceText: `import { gdclass } from "godottsx/godot";
@gdclass("Player")
export class Player {
  Awake() { const x = 1; this.log(x); }
  Start() { const x = 2; this.log(x); }
  Update(dt: number) { this.log(dt); }
  PhysicsUpdate() {}
  OnInput(event: unknown) { this.log(event); }
  OnExitTree() {}
  OnDestroy() { this.log("free"); }
  tick() { this.Update(1); }
  log(x: unknown) {}
}` },
  { relPath: "conflict.ts", sourceText: '@gdclass("Conflict")\nclass Conflict { Update() {} _process() {} }' },
  { relPath: "legacy.ts", sourceText: '@gdclass({manifest: "res://bundle.json"})\nclass Legacy { Update() {} update() {} }' },
  { relPath: "outside.ts", sourceText: '@gdclass("External") class External { Start() {} }\nnew External().Start();' },
];
assert.throws(() => validateProjectHooks(files), /ok\.ts:4.*Awake.*_ready/);
const result = migrateProjectHooks(files);
assert.deepEqual(result.changes.map(c => c.relPath), ["ok.ts"]);
const source = result.changes[0].sourceText;
assert.match(source, /_notification\(what: number\)/);
assert.match(source, /what === NOTIFICATION_PREDELETE/);
assert.match(source, /this\._process\(1\)/);
assert.equal((source.match(/_ready\(/g) || []).length, 1);
assert.ok(source.indexOf("const x = 1") < source.indexOf("const x = 2"));
assert.ok(result.manual.some(m => m.file === "conflict.ts" && m.line === 2));
assert.ok(result.manual.some(m => m.file === "outside.ts" && m.line === 2));
validateProjectHooks([{ relPath: "ok.ts", sourceText: source }, files[2]]);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-upgrade-"));
try {
  const cli = path.join(root, "tools/godottsx-cli/godottsx-cli.cjs");
  const run = (...args) => spawnSync(process.execPath, [cli, ...args, "--project", folder], { encoding: "utf8", windowsHide: true });
  fs.writeFileSync(path.join(folder, "project.godot"), "config_version=5\n");
  const script = path.join(folder, "ok.ts");
  fs.writeFileSync(script, files[0].sourceText);
  for (const command of ["bundle", "export-windows", "export-android"]) {
    const result = run(command);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /ok\.ts:5.*Start.*_ready/);
  }
  const before = fs.readdirSync(folder, { recursive: true });
  const preview = run("upgrade", "--dry-run");
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(JSON.parse(preview.stdout).migration.files, ["ok.ts"]);
  assert.deepEqual(fs.readdirSync(folder, { recursive: true }), before);
  assert.equal(fs.readFileSync(script, "utf8"), files[0].sourceText);
  const apply = run("upgrade");
  assert.equal(apply.status, 0, apply.stderr);
  assert.equal(fs.readFileSync(script, "utf8"), source);
  const bundle = run("bundle");
  assert.equal(bundle.status, 0, bundle.stderr);
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}

// 只匹配调用、声明、接口名和字符串形式的方法表，避开同形的普通英文和平台 API。
const scopes = ["js-core", "native/godottsx_runtime", "native/godottsx_hotupdate_vm", "tools", "wechat-host", "douyin-host",
  "mini-game-host", "godot-js-bridge-demo/addons", "README.md", "doc", "docs/project/editor-workflow-and-plugin-guide.md"];
const paths = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z", "--", ...scopes], { cwd: root, encoding: "utf8", maxBuffer: 16 << 20 }).split("\0");
const removed = /\b(?:Awake|PhysicsUpdate|OnExitTree|OnDestroy|OnInput|GodotComponentConstructor|getComponent(?:InParent|sInChildren)?|scheduleOnce)\b|\b(?:Start|Update|schedule)(?=\s*\??\s*\()|["'`](?:Start|Update|schedule)["'`]/;
for (const file of paths) {
  if (!/\.(?:ts|js|cjs|mjs|cpp|h|inc|gd|md)$/.test(file) || /\/(?:generated|thirdparty|third_party|bin)\//.test(file) ||
      ["tools/godottsx-script-metadata/lifecycle-migration.cjs", "native/godottsx_runtime/godot/godottsx_removed_hook_diagnostics.inc"].includes(file)) continue;
  if (!fs.existsSync(path.join(root, file))) continue;
  const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  const i = lines.findIndex(line => removed.test(line));
  assert.equal(i, -1, file + ":" + (i + 1) + " " + (lines[i] || "").slice(0, 160));
}
console.log("Godot lifecycle migration regression passed.");
