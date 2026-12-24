#!/usr/bin/env node
"use strict";

// 正式导出（web-clean / native-clean）TS 声明占位与未引用 .ts 剔除回归测试：
// 1. 验收 godot-js-bridge-demo 的 Web 正式导出（web-clean）index.pck 与编辑器 Android 正式导出（native-clean）APK：
//    - 仅场景引用的脚本以声明占位形式存在（无 import、无注释、无方法体）；
//    - 未被场景/autoload/load() 引用的 .ts（如 PlayerController.ts、probe_ballistics.ts）完全不存在。
// 2. 验收隔离工程的编辑器 Linux 正式导出（native-clean）与 Linux Debug 导出（is_debug=true）：
//    - 正式导出保留场景脚本、autoload 脚本及运行时 ResourceLoader.load("res://...ts") 目标脚本的声明占位，剔除未引用逻辑模块；
//    - Debug 导出保持完整 TS 源码（含 import、注释与方法体）不变。
// 3. 在官方 Godot 4.6.2 headless 中用真实 C++ GodotTSXScript 逐字段比对原文与声明占位的元数据与成员行集合。
// 4. 确认已接入保护的 windows-hardened 路径未被改动。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const ts = require("typescript");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");

const root = path.resolve(__dirname, "..");
const demoProject = path.join(root, "godot-js-bridge-demo");

function resolveGodotConsole() {
  const envGodot = String(process.env.GODOT_BIN || process.env.GODOT4_BIN || "").trim();
  if (envGodot) {
    assert.ok(fs.existsSync(envGodot), `环境变量 GODOT_BIN/GODOT4_BIN 指定的 Godot 4.6.2 可执行文件不存在：${envGodot}`);
    return envGodot;
  }
  const candidates = [
    path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64.exe"),
    path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_linux.x86_64"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_linux.x86_64"),
  ];
  const found = candidates.find((c) => fs.existsSync(c));
  assert.ok(found, "未找到 Godot 4.6.2 可执行文件（请设置 GODOT_BIN 或在仓库 .tools/ 下准备 Godot 4.6.2）。");
  return found;
}

function resolveAndroidSdkPath() {
  const candidates = [
    process.env.ANDROID_SDK_ROOT,
    process.env.ANDROID_HOME,
    path.join(root, ".tools", "android-sdk"),
    path.join(root, ".tools", "androidSDK"),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(path.join(c, "build-tools"))) || "";
}

function resolveJavaSdkPath() {
  const candidates = [
    process.env.JAVA_HOME,
    path.join(root, ".tools", "java17"),
    path.join(root, ".tools", "jdk-17"),
    path.join(root, ".tools", "jdk"),
  ].filter(Boolean);
  const exe = process.platform === "win32" ? "bin\\java.exe" : "bin/java";
  return candidates.find((c) => fs.existsSync(path.join(c, exe))) || "";
}

function resolveAndroidKeystore() {
  const candidates = [
    process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PATH,
    process.env.APPDATA && path.join(process.env.APPDATA, "Godot", "keystores", "debug.keystore"),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, ".android", "debug.keystore"),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || "";
}

function resolveTemplatesDir() {
  const candidates = [
    process.env.GODOT_EXPORT_TEMPLATES_DIR,
    process.env.APPDATA && path.join(process.env.APPDATA, "Godot", "export_templates"),
    path.join(root, ".tools", "godot", "export_templates"),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(path.join(c, "4.6.2.stable"))) || "";
}

function prepareIsolatedGodotUserDir(appDataRoot, { androidSdkPath = "", javaSdkPath = "", keystore = "" } = {}) {
  const godotUserDir = path.join(appDataRoot, "Godot");
  const xdgConfigHome = path.join(appDataRoot, "xdg-config");
  fs.rmSync(appDataRoot, { recursive: true, force: true });
  fs.mkdirSync(godotUserDir, { recursive: true });
  fs.mkdirSync(xdgConfigHome, { recursive: true });
  const srcTemplates = resolveTemplatesDir();
  assert.ok(srcTemplates, "未找到 Godot 4.6.2 导出模板目录。");
  const dstTemplates = path.join(godotUserDir, "export_templates");
  try {
    fs.symlinkSync(srcTemplates, dstTemplates, process.platform === "win32" ? "junction" : "dir");
  } catch {
    fs.cpSync(srcTemplates, dstTemplates, { recursive: true });
  }
  const esc = (v) => JSON.stringify(path.resolve(v));
  const lines = [
    '[gd_resource type="EditorSettings" format=3]',
    "",
    "[resource]",
    `_export_template_download_directory = ${esc(godotUserDir)}`,
  ];
  if (keystore) {
    lines.push(`export/android/debug_keystore = ${esc(keystore)}`);
    lines.push('export/android/debug_keystore_pass = "android"');
  }
  if (javaSdkPath) lines.push(`export/android/java_sdk_path = ${esc(javaSdkPath)}`);
  if (androidSdkPath) lines.push(`export/android/android_sdk_path = ${esc(androidSdkPath)}`);
  lines.push("");
  fs.writeFileSync(path.join(godotUserDir, "editor_settings-4.6.tres"), lines.join("\n"), "utf8");
  return { appDataRoot, xdgConfigHome, godotUserDir };
}

function readPckEntries(pckPath) {
  const buf = fs.readFileSync(pckPath);
  assert.equal(buf.toString("ascii", 0, 4), "GDPC", `不是合法的 Godot PCK 文件：${pckPath}`);
  const packVersion = buf.readUInt32LE(4);
  const fileBase = Number(buf.readBigUInt64LE(24));
  let pos = packVersion >= 3 ? Number(buf.readBigUInt64LE(32)) : 96;
  const count = buf.readUInt32LE(pos);
  pos += 4;
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    const pathLen = buf.readUInt32LE(pos);
    pos += 4;
    const rel = buf.subarray(pos, pos + pathLen).toString("utf8").replace(/\0+$/, "");
    pos += pathLen;
    const offset = Number(buf.readBigUInt64LE(pos));
    pos += 8;
    const size = Number(buf.readBigUInt64LE(pos));
    pos += 8;
    pos += 16; // md5
    if (packVersion >= 2) pos += 4; // flags
    entries.set(rel, buf.subarray(fileBase + offset, fileBase + offset + size));
  }
  return entries;
}

function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, `ZIP EOCD 未找到：${zipPath}`);
  const total = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const index = new Map();
  for (let i = 0; i < total; i += 1) {
    assert.equal(buf.readUInt32LE(ptr), 0x02014b50, `ZIP Central Directory 条目损坏：${i}`);
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;
    index.set(name, { method, compSize, uncompSize, localOffset });
  }
  return {
    names() {
      return [...index.keys()];
    },
    read(name) {
      const entry = index.get(name);
      if (!entry) return null;
      const localNameLen = buf.readUInt16LE(entry.localOffset + 26);
      const localExtraLen = buf.readUInt16LE(entry.localOffset + 28);
      const start = entry.localOffset + 30 + localNameLen + localExtraLen;
      const raw = buf.subarray(start, start + entry.compSize);
      return entry.method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    },
  };
}

function extractTsCommentsAst(sourceText, fileName = "stub.ts") {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const seen = new Set();
  const comments = [];
  const collect = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      const key = `${r.pos}:${r.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      comments.push(sourceText.slice(r.pos, r.end));
    }
  };
  const visit = (node) => {
    collect(ts.getLeadingCommentRanges(sourceText, node.pos));
    collect(ts.getTrailingCommentRanges(sourceText, node.end));
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return comments;
}

function validateDeclarationOnlyStub(text, label, forbiddenTokens = []) {
  const issues = [];
  if (/(?:^|\n)\s*import\b/.test(text)) {
    issues.push(`${label}: 包含 import 语句`);
  }
  const comments = extractTsCommentsAst(text, label);
  if (comments.length > 0) {
    issues.push(`${label}: 残留注释 (${comments.length} 条: ${JSON.stringify(comments[0].slice(0, 60))})`);
  }
  if (/\bsuper\s*\./.test(text) || /\breturn\b/.test(text) || /\bconsole\./.test(text) || /\bextends\b/.test(text)) {
    issues.push(`${label}: 残留方法体或基类实现语句`);
  }
  for (const token of forbiddenTokens) {
    if (text.includes(token)) {
      issues.push(`${label}: 残留禁止源码片段 ${JSON.stringify(token)}`);
    }
  }
  // 验证 AST 中每个方法体都为空块 `{}`
  const sf = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && node.body && node.body.statements.length > 0) {
      issues.push(`${label}: 方法 ${node.name.getText(sf)} 含有非空方法体 (${node.body.statements.length} 条语句)`);
    }
    if (ts.isFunctionDeclaration(node) || ts.isImportDeclaration(node)) {
      issues.push(`${label}: 包含不允许的顶层声明 ${ts.SyntaxKind[node.kind]}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return issues;
}

function inspectDemoPackTsEntries(entriesMap, prefix, label, failures) {
  const tsPaths = [...entriesMap.keys()].filter((p) => p.endsWith(".ts")).sort();
  const expectedKept = [
    `${prefix}scripts/ts/ProbeBody.ts`,
    `${prefix}scripts/ts/ProbeController.ts`,
  ];
  const forbiddenOmitted = [
    `${prefix}scripts/ts/PlayerController.ts`,
    `${prefix}scripts/ts/probe_ballistics.ts`,
  ];

  for (const omitted of forbiddenOmitted) {
    if (entriesMap.has(omitted)) {
      failures.push(`[${label}] 未被场景引用的 .ts 仍留在包内: ${omitted} (${entriesMap.get(omitted).length} B)`);
    }
  }
  for (const kept of expectedKept) {
    if (!entriesMap.has(kept)) {
      failures.push(`[${label}] 场景引用的脚本占位缺失: ${kept}`);
      continue;
    }
    const text = entriesMap.get(kept).toString("utf8");
    const stubIssues = validateDeclarationOnlyStub(text, `${label}:${kept}`, [
      "sample-game/runtime-probe",
      "BaseController",
      "BaseBody",
      "super._notification",
    ]);
    failures.push(...stubIssues);
    if (!text.includes("@gdclass")) {
      failures.push(`[${label}] 声明占位缺少 @gdclass: ${kept}`);
    }
  }
  const unexpectedTs = tsPaths.filter((p) => !expectedKept.includes(p));
  if (unexpectedTs.length > 0) {
    failures.push(`[${label}] 存在预期外的 .ts 条目: ${unexpectedTs.join(", ")}`);
  }
  return {
    tsPaths,
    sizes: Object.fromEntries(tsPaths.map((p) => [p, entriesMap.get(p).length])),
  };
}

function createIsolatedLinuxFixtureProject(fixtureRoot) {
  fs.mkdirSync(fixtureRoot, { recursive: true });
  // 复制编辑器插件脚本（保证与当前工作区 godottsx_export_plugin.gd 一致）
  const dstEditorAddon = path.join(fixtureRoot, "addons", "godottsx_editor");
  fs.cpSync(path.join(demoProject, "addons", "godottsx_editor"), dstEditorAddon, { recursive: true });
  fs.writeFileSync(
    path.join(dstEditorAddon, "godottsx_cli_hint.json"),
    JSON.stringify({ cliPath: path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs") }, null, 2) + "\n",
    "utf8",
  );

  // 复制 Windows GDExtension 使 Godot 4.6.2 headless 识别 .ts 为 Script 资源
  const winDllSrc = path.join(demoProject, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll");
  const winDllDst = path.join(fixtureRoot, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(winDllDst), { recursive: true });
  fs.copyFileSync(winDllSrc, winDllDst);
  fs.writeFileSync(
    path.join(fixtureRoot, "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
    [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.6"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.mkdirSync(path.join(fixtureRoot, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(fixtureRoot, ".godot", "extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );

  // 写入场景、脚本（场景脚本、autoload 脚本、运行时 load() 目标脚本、未引用纯逻辑模块）
  fs.mkdirSync(path.join(fixtureRoot, "scenes"), { recursive: true });
  fs.mkdirSync(path.join(fixtureRoot, "scripts", "ts"), { recursive: true });

  fs.writeFileSync(
    path.join(fixtureRoot, "scripts", "ts", "Hero.ts"),
    [
      'import { GodotBehaviour, gdclass, gdexport, gdsignal, ResourceLoader, Vector2 } from "godottsx/godot";',
      'import { computeSecretDamage } from "./SecretMath";',
      "// 英雄控制器源码注释：正式导出不应保留",
      "@gdclass({ name: \"Hero\", base: \"Node2D\", autoProcess: true })",
      '@gdsignal("damage_dealt", ["amount:int", "crit:bool"])',
      "export class Hero extends GodotBehaviour {",
      '  // 移动速度注释',
      '  @gdexport({ type: "float", min: 10, max: 500, step: 5 })',
      "  moveSpeed: number = 220; // 行尾注释",
      "",
      '  @gdexport("Vector2")',
      "  spawnOffset = new Vector2(3, 4);",
      "",
      "  @gdsignal()",
      "  onDied!: unknown;",
      "",
      "  private internalCharge = 42;",
      "",
      "  _ready(): void {",
      '    const dyn = ResourceLoader.load("res://scripts/ts/DynamicSkill.ts");',
      '    console.log("HERO_SECRET_BODY_TOKEN", dyn, computeSecretDamage(5));',
      "  }",
      "",
      "  _process(delta: number): void {",
      "    this.internalCharge += delta;",
      "  }",
      "",
      "  public dealDamage(targetName: string, amount: number): number {",
      "    /* 块注释不应出现在正式包中 */",
      "    return computeSecretDamage(amount + targetName.length);",
      "  }",
      "",
      "  private privateHelperOnly(): number {",
      "    return 9527;",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "scripts", "ts", "DynamicSkill.ts"),
    [
      'import { GodotBehaviour, gdclass, gdexport } from "godottsx/godot";',
      "// 运行时通过 ResourceLoader.load() 动态加载的脚本",
      '@gdclass({ name: "DynamicSkill", base: "Node" })',
      "export class DynamicSkill extends GodotBehaviour {",
      '  @gdexport("int")',
      "  cooldownSec = 8;",
      "",
      "  _ready(): void {",
      '    console.log("DYNAMIC_SKILL_SECRET_BODY");',
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "scripts", "ts", "GlobalState.ts"),
    [
      'import { GodotBehaviour, gdclass, gdexport } from "godottsx/godot";',
      "// autoload 单例脚本注释",
      '@gdclass({ name: "GlobalState", base: "Node" })',
      "export class GlobalState extends GodotBehaviour {",
      '  @gdexport("string")',
      '  endpoint = "https://example.com/api//v1";',
      "",
      "  _ready(): void {",
      '    console.log("AUTOLOAD_SECRET_BODY");',
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "scripts", "ts", "SecretMath.ts"),
    [
      "// 纯逻辑辅助模块，未挂在任何场景上",
      'const SECRET_KERNEL_SALT = "DO_NOT_LEAK_SECRET_MATH_9527";',
      "export function computeSecretDamage(base: number): number {",
      "  return base * 3 + SECRET_KERNEL_SALT.length;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "scenes", "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      "",
      '[ext_resource type="Script" path="res://scripts/ts/Hero.ts" id="1_hero"]',
      "",
      '[node name="Main" type="Node2D"]',
      'script = ExtResource("1_hero")',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="GodotTSXStripFixture"',
      'run/main_scene="res://scenes/main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[autoload]",
      'GlobalState="*res://scripts/ts/GlobalState.ts"',
      "",
      "[editor_plugins]",
      'enabled=PackedStringArray("res://addons/godottsx_editor/plugin.cfg")',
      "",
      "[godottsx]",
      "export/auto_bundle_on_export=false",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(fixtureRoot, "export_presets.cfg"),
    [
      "[preset.0]",
      'name="Linux"',
      'platform="Linux"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter=""',
      'exclude_filter="addons/godottsx_editor/**,addons/godottsx_runtime/bin/**"',
      'export_path="out/game.x86_64"',
      'encryption_include_filters=""',
      'encryption_exclude_filters=""',
      "encrypt_pck=false",
      "encrypt_directory=false",
      "",
      "[preset.0.options]",
      'custom_template/debug=""',
      'custom_template/release=""',
      "binary_format/embed_pck=false",
      'binary_format/architecture="x86_64"',
      "",
    ].join("\n"),
    "utf8",
  );
}

function runMetadataEquivalenceProbe(godotBin, tmpDir, failures) {
  const probeScript = path.join(tmpDir, "check_stub_metadata_equivalence.gd");
  const fullFeatureTs = [
    'import { GodotBehaviour, gdclass, gdexport, gdsignal, gdtool, Vector2, Vector3, Color } from "godottsx/godot";',
    "/* 顶部块注释",
    " * 说明文档 FakeInComment 不应出现在声明占位中",
    " */",
    "// 单行注释",
    "@gdclass({",
    '  name: "FullFeatureFixture",',
    '  base: "CharacterBody3D",',
    "  tool: true,",
    "  autoProcess: true,",
    "})",
    "@gdtool",
    '@gdsignal("score_changed", ["score:int", "combo:float"])',
    "export class FullFeatureFixture extends GodotBehaviour {",
    "  // 浮点范围导出属性",
    '  @gdexport({ type: "float", min: 0, max: 100, step: 0.5 })',
    "  speed: number = 12.5; // 行尾注释",
    "",
    '  @gdexport({ type: "int", hint: "enum", hintString: "Idle,Walk,Run" })',
    "  stateMode = 1;",
    "",
    '  @gdexport({ type: "string", hint: "file", hintString: "*.png,*.jpg" })',
    '  iconPath = "res://icon.svg";',
    "",
    '  @gdexport({ type: "string", hint: "multiline" })',
    '  bio = "hello // not a comment";',
    "",
    '  @gdexport({ nodeTypes: "MeshInstance3D" })',
    '  meshPath = "Mesh";',
    "",
    '  @gdexport("range(0, 10, 0.25)")',
    "  accel = 2.5;",
    "",
    '  @gdexport("Texture2D")',
    "  albedoTex: unknown = null;",
    "",
    "  @gdexport()",
    '  label: string | null = "https://example.com/a//b";',
    "",
    "  @gdexport()",
    "  enabledFlag = true;",
    "",
    "  @gdexport()",
    "  spawnPos = new Vector3(1, 2, 3);",
    "",
    "  @gdexport()",
    "  tintColor = new Color(0.2, 0.4, 0.6, 1);",
    "",
    '  @gdexport("int") public readonly sameLineCount = 7;',
    "",
    "  @gdsignal()",
    "  onDamaged!: unknown;",
    "",
    '  @gdsignal("hit") readonly hitSignal!: unknown;',
    "",
    "  private secretCounter = 0;",
    "",
    "  _ready(): void {",
    '    const regexWithBraces = /\\{foo\\}\\/\\//g;',
    "    if (regexWithBraces.test('{foo}//')) {",
    '      console.log("SECRET_READY_BODY");',
    "    }",
    "  }",
    "",
    "  _process(delta: number): void {",
    "    this.secretCounter += delta;",
    "  }",
    "",
    "  _physics_process(delta: number): void {",
    "    this.secretCounter += delta * 2;",
    "  }",
    "",
    "  _input(event: unknown): void {",
    "    void event;",
    "  }",
    "",
    "  _exit_tree(): void {",
    "    this.secretCounter = 0;",
    "  }",
    "",
    "  override _notification(what: number): void {",
    "    void what;",
    "  }",
    "",
    "  public async fireWeapon<T>(target: T, damage: number = 10, flags?: string): Promise<void> {",
    "    /* 方法体块注释 */",
    "    console.log(target, damage, flags);",
    "  }",
    "",
    "  reset(): void {",
    "    this.secretCounter = 0;",
    "  }",
    "",
    "  applyBuff(",
    "    buffId: string,",
    "    durationSec: number",
    "  ): boolean {",
    "    return buffId.length > 0 && durationSec > 0;",
    "  }",
    "",
    "  private hiddenHelper(x: number): number { return x * 2; }",
    "  protected protectedHelper(): void {}",
    "  static staticHelper(): void {}",
    "  get currentHp(): number { return 100; }",
    "  set currentHp(_v: number) {}",
    "}",
    "",
  ].join("\n");

  const legacyManifestTs = [
    'import { GodotBehaviour, gdclass } from "godottsx/godot";',
    "// 旧版显式 manifest 脚本",
    '@gdclass({ name: "LegacyController", base: "Node3D", manifest: "res://native-js/legacy/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true })',
    "export class LegacyController extends GodotBehaviour {",
    "  start(): void { console.log('LEGACY_START_SECRET'); }",
    "  update(dt: number): void { void dt; }",
    "  physicsUpdate(dt: number): void { void dt; }",
    "  input(ev: unknown): void { void ev; }",
    "  dispose(): void {}",
    "  _notification(what: number): void { void what; }",
    "  triggerCombo(level: number): void { console.log(level); }",
    "}",
    "",
  ].join("\n");

  const fixtureJsonPath = path.join(tmpDir, "fixtures.json");
  const fixtures = [
    { name: "ProbeController.ts", source: fs.readFileSync(path.join(demoProject, "scripts/ts/ProbeController.ts"), "utf8") },
    { name: "ProbeBody.ts", source: fs.readFileSync(path.join(demoProject, "scripts/ts/ProbeBody.ts"), "utf8") },
    { name: "PlayerController.ts", source: fs.readFileSync(path.join(demoProject, "scripts/ts/PlayerController.ts"), "utf8") },
    { name: "FullFeatureFixture.ts", source: fullFeatureTs },
    { name: "LegacyManifestFixture.ts", source: legacyManifestTs },
  ];
  fs.writeFileSync(fixtureJsonPath, JSON.stringify(fixtures), "utf8");

  const outJsonPath = path.join(tmpDir, "equivalence_result.json");
  fs.writeFileSync(
    probeScript,
    [
      "extends SceneTree",
      "func _normalize_meta(d: Dictionary) -> Dictionary:",
      "\tvar out := d.duplicate(true)",
      "\tvar sigs: Array = []",
      "\tfor s in out.get(\"signals\", []):",
      "\t\tvar sd: Dictionary = (s as Dictionary).duplicate(true)",
      "\t\tsd.erase(\"line\")",
      "\t\tsigs.append(sd)",
      "\tout[\"signals\"] = sigs",
      "\tvar methods: Array = []",
      "\tfor m in out.get(\"customMethods\", []):",
      "\t\tvar md: Dictionary = (m as Dictionary).duplicate(true)",
      "\t\tmd.erase(\"line\")",
      "\t\tmethods.append(md)",
      "\tout[\"customMethods\"] = methods",
      "\treturn out",
      "func _sorted_keys(d: Dictionary) -> Array:",
      "\tvar ks: Array = []",
      "\tfor k in d.keys():",
      "\t\tks.append(String(k))",
      "\tks.sort()",
      "\treturn ks",
      "func _init() -> void:",
      '\tvar exp_script: Script = load("res://addons/godottsx_editor/godottsx_export_plugin.gd")',
      "\tif exp_script == null:",
      '\t\tprint("EQUIV_ERROR:missing_export_plugin")',
      "\t\tquit(2)",
      "\t\treturn",
      '\tif not exp_script.has_method("build_declaration_only_ts_stub"):',
      '\t\tprint("EQUIV_ERROR:missing_build_declaration_only_ts_stub")',
      "\t\tquit(3)",
      "\t\treturn",
      `\tvar fixtures_raw := FileAccess.get_file_as_string(${JSON.stringify(fixtureJsonPath)})`,
      "\tvar fixtures: Array = JSON.parse_string(fixtures_raw)",
      "\tvar results: Array = []",
      "\tfor item in fixtures:",
      '\t\tvar fname: String = item["name"]',
      '\t\tvar src: String = item["source"]',
      '\t\tvar stub: String = String(exp_script.call("build_declaration_only_ts_stub", src))',
      '\t\tvar s_orig: Object = ClassDB.instantiate("GodotTSXScript")',
      '\t\tvar s_stub: Object = ClassDB.instantiate("GodotTSXScript")',
      '\t\ts_orig.call("set_source_path", "res://scripts/ts/" + fname)',
      '\t\ts_stub.call("set_source_path", "res://scripts/ts/" + fname)',
      '\t\ts_orig.set("source_code", src)',
      '\t\ts_stub.set("source_code", stub)',
      '\t\tvar m_orig: Dictionary = _normalize_meta(s_orig.call("export_protected_metadata_dictionary"))',
      '\t\tvar m_stub: Dictionary = _normalize_meta(s_stub.call("export_protected_metadata_dictionary"))',
      '\t\tvar k_orig: Array = _sorted_keys(s_orig.call("get_source_member_lines"))',
      '\t\tvar k_stub: Array = _sorted_keys(s_stub.call("get_source_member_lines"))',
      '\t\tresults.append({"name": fname, "origLen": src.length(), "stubLen": stub.length(), "stub": stub, "origMeta": JSON.stringify(m_orig), "stubMeta": JSON.stringify(m_stub), "metaEqual": JSON.stringify(m_orig) == JSON.stringify(m_stub), "origMemberKeys": k_orig, "stubMemberKeys": k_stub, "memberKeysEqual": k_orig == k_stub})',
      `\tvar f := FileAccess.open(${JSON.stringify(outJsonPath)}, FileAccess.WRITE)`,
      "\tf.store_string(JSON.stringify(results, \"  \"))",
      "\tf.close()",
      '\tprint("EQUIV_PROBE_DONE")',
      "\tquit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  const res = childProcess.spawnSync(godotBin, ["--headless", "--path", demoProject, "--script", probeScript], {
    cwd: demoProject,
    encoding: "utf8",
    windowsHide: true,
    timeout: 90000,
  });
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  if (res.status !== 0 || !fs.existsSync(outJsonPath)) {
    failures.push(`[MetadataEquivalence] Godot headless 探测失败 (exit=${res.status}): ${combined.trim().slice(0, 600)}`);
    return null;
  }
  const results = JSON.parse(fs.readFileSync(outJsonPath, "utf8"));
  for (const item of results) {
    if (!item.metaEqual) {
      failures.push(`[MetadataEquivalence] ${item.name} 元数据不一致!\n  ORIG: ${item.origMeta}\n  STUB: ${item.stubMeta}`);
    }
    if (!item.memberKeysEqual) {
      failures.push(`[MetadataEquivalence] ${item.name} 成员行键集合不一致: orig=${JSON.stringify(item.origMemberKeys)} vs stub=${JSON.stringify(item.stubMemberKeys)}`);
    }
    const stubIssues = validateDeclarationOnlyStub(item.stub, `stub:${item.name}`, [
      "FakeInComment",
      "SECRET_READY_BODY",
      "LEGACY_START_SECRET",
      "hiddenHelper",
      "protectedHelper",
      "staticHelper",
      "currentHp",
      "secretCounter",
      "regexWithBraces",
    ]);
    failures.push(...stubIssues);
  }
  return results;
}

function main() {
  const godotBin = resolveGodotConsole();
  const androidSdkPath = resolveAndroidSdkPath();
  const javaSdkPath = resolveJavaSdkPath();
  const keystore = resolveAndroidKeystore();

  const keepIdx = process.argv.indexOf("--keep-artifacts");
  const keepDir = keepIdx >= 0 ? path.resolve(process.argv[keepIdx + 1]) : "";
  const workRoot = keepDir || path.join(root, ".generated-checks", `ts-strip-reg-${process.pid}-${Date.now()}`);
  fs.rmSync(workRoot, { recursive: true, force: true });
  fs.mkdirSync(workRoot, { recursive: true });

  const failures = [];
  const summary = { web: null, android: null, linuxRelease: null, linuxDebug: null, metadataEquivalence: null };

  try {
    // 1. 检查 windows-hardened 保护路径定义未被修改
    const exportPluginSrc = fs.readFileSync(
      path.join(demoProject, "addons/godottsx_editor/godottsx_export_plugin.gd"),
      "utf8",
    );
    assert.match(exportPluginSrc, /const STUB_BYTES_UTF8 := "GDR_SC01\\n"/);
    assert.match(exportPluginSrc, /if _export_mode == "windows-hardened":[\s\S]*add_file\(path, STUB_BYTES_UTF8\.to_utf8_buffer\(\), false\)/);

    withGodotProjectLock(demoProject, () => {
      // 2. 元数据等价性探针（真实 C++ GodotTSXScript）
      summary.metadataEquivalence = runMetadataEquivalenceProbe(godotBin, workRoot, failures);

      // 3. 真实 Web 正式导出（web-clean）
      const webOutDir = path.join(workRoot, "web");
      fs.mkdirSync(webOutDir, { recursive: true });
      const webHtml = path.join(webOutDir, "index.html");
      const rWeb = childProcess.spawnSync(godotBin, ["--headless", "--path", demoProject, "--export-release", "Web", webHtml], {
        cwd: demoProject,
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
      });
      if (rWeb.status !== 0 || !fs.existsSync(path.join(webOutDir, "index.pck"))) {
        failures.push(`[WebRelease] 导出失败 (exit=${rWeb.status}): ${(rWeb.stderr || rWeb.stdout || "").slice(0, 600)}`);
      } else {
        const webPckPath = path.join(webOutDir, "index.pck");
        const webEntries = readPckEntries(webPckPath);
        const webAudit = inspectDemoPackTsEntries(webEntries, "", "WebRelease", failures);
        summary.web = { pckBytes: fs.statSync(webPckPath).size, entryCount: webEntries.size, ...webAudit };
      }

      // 4. 真实编辑器 Android 正式导出（native-clean：输出路径不含 android-embedded-js/）
      const missingAndroidEnv = [];
      if (!androidSdkPath) missingAndroidEnv.push("Android SDK (ANDROID_SDK_ROOT/ANDROID_HOME 或 .tools/android-sdk)");
      if (!javaSdkPath) missingAndroidEnv.push("Java JDK (JAVA_HOME 或 .tools/java17)");
      if (!keystore) missingAndroidEnv.push("Android keystore (GODOT_ANDROID_KEYSTORE_RELEASE_PATH 或 debug.keystore)");
      if (missingAndroidEnv.length === 0) {
        const androidOutDir = path.join(workRoot, "android-editor-release");
        fs.mkdirSync(androidOutDir, { recursive: true });
        const apkPath = path.join(androidOutDir, "GodotTSX.apk");
        const isoEnv = prepareIsolatedGodotUserDir(path.join(workRoot, "appdata-android"), {
          androidSdkPath,
          javaSdkPath,
          keystore,
        });
        const rAnd = childProcess.spawnSync(
          godotBin,
          ["--headless", "--path", demoProject, "--export-release", "Android Embedded JS", apkPath],
          {
            cwd: demoProject,
            encoding: "utf8",
            windowsHide: true,
            timeout: 240000,
            env: {
              ...process.env,
              APPDATA: isoEnv.appDataRoot,
              XDG_CONFIG_HOME: isoEnv.xdgConfigHome,
              JAVA_HOME: javaSdkPath,
              ANDROID_HOME: androidSdkPath,
              ANDROID_SDK_ROOT: androidSdkPath,
              GODOT_ANDROID_KEYSTORE_RELEASE_PATH: keystore,
              GODOT_ANDROID_KEYSTORE_RELEASE_USER: process.env.GODOT_ANDROID_KEYSTORE_RELEASE_USER || "androiddebugkey",
              GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD || "android",
            },
          },
        );
        if (rAnd.status !== 0 || !fs.existsSync(apkPath)) {
          failures.push(`[AndroidRelease] 导出失败 (exit=${rAnd.status}): ${(rAnd.stderr || rAnd.stdout || "").slice(0, 600)}`);
        } else {
          const apk = readZipEntries(apkPath);
          const apkTsMap = new Map();
          for (const name of apk.names()) {
            if (name.startsWith("assets/") && name.endsWith(".ts")) {
              apkTsMap.set(name, apk.read(name));
            }
          }
          const andAudit = inspectDemoPackTsEntries(apkTsMap, "assets/", "AndroidEditorRelease", failures);
          summary.android = { apkBytes: fs.statSync(apkPath).size, ...andAudit };
        }
      } else {
        const skipReason = `缺少 ${missingAndroidEnv.join("、")}`;
        console.log(`[SKIPPED] [AndroidRelease] 跳过编辑器 Android 正式导出校验：${skipReason}。`);
        summary.android = { skipped: true, reason: skipReason };
      }
    });

    // 5. 隔离工程 Linux 正式导出（native-clean）+ Linux Debug 导出（is_debug=true 负向对照）
    const templatesDir = resolveTemplatesDir();
    if (templatesDir && fs.existsSync(path.join(templatesDir, "4.6.2.stable", "linux_release.x86_64"))) {
      const fixtureDir = path.join(workRoot, "linux-fixture");
      createIsolatedLinuxFixtureProject(fixtureDir);
      const isoLinuxEnv = prepareIsolatedGodotUserDir(path.join(workRoot, "appdata-linux"));

      const relOutDir = path.join(workRoot, "linux-release-out");
      const dbgOutDir = path.join(workRoot, "linux-debug-out");
      fs.mkdirSync(relOutDir, { recursive: true });
      fs.mkdirSync(dbgOutDir, { recursive: true });
      const relBin = path.join(relOutDir, "game.x86_64");
      const dbgBin = path.join(dbgOutDir, "game.x86_64");

      const runEnv = { ...process.env, APPDATA: isoLinuxEnv.appDataRoot, XDG_CONFIG_HOME: isoLinuxEnv.xdgConfigHome };
      const rLinRel = childProcess.spawnSync(godotBin, ["--headless", "--path", fixtureDir, "--export-release", "Linux", relBin], {
        cwd: fixtureDir,
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
        env: runEnv,
      });
      const relPck = path.join(relOutDir, "game.pck");
      if (rLinRel.status !== 0 || !fs.existsSync(relPck)) {
        failures.push(`[LinuxRelease] 导出失败 (exit=${rLinRel.status}): ${(rLinRel.stderr || rLinRel.stdout || "").slice(0, 600)}`);
      } else {
        const relEntries = readPckEntries(relPck);
        const relTsPaths = [...relEntries.keys()].filter((p) => p.endsWith(".ts")).sort();
        const expectedRel = [
          "scripts/ts/DynamicSkill.ts",
          "scripts/ts/GlobalState.ts",
          "scripts/ts/Hero.ts",
        ];
        if (relEntries.has("scripts/ts/SecretMath.ts")) {
          failures.push(`[LinuxRelease] 未引用的纯逻辑模块 SecretMath.ts 仍留在包内 (${relEntries.get("scripts/ts/SecretMath.ts").length} B)`);
        }
        for (const p of expectedRel) {
          if (!relEntries.has(p)) {
            failures.push(`[LinuxRelease] 必需脚本声明占位缺失: ${p}`);
            continue;
          }
          const txt = relEntries.get(p).toString("utf8");
          failures.push(
            ...validateDeclarationOnlyStub(txt, `LinuxRelease:${p}`, [
              "HERO_SECRET_BODY_TOKEN",
              "DYNAMIC_SKILL_SECRET_BODY",
              "AUTOLOAD_SECRET_BODY",
              "SECRET_KERNEL_SALT",
              "computeSecretDamage",
              "privateHelperOnly",
              "internalCharge",
            ]),
          );
        }
        if (relEntries.has("scripts/ts/Hero.ts")) {
          const heroStub = relEntries.get("scripts/ts/Hero.ts").toString("utf8");
          if (!heroStub.includes("moveSpeed") || !heroStub.includes("damage_dealt") || !heroStub.includes("dealDamage(a0, a1)")) {
            failures.push(`[LinuxRelease] Hero.ts 声明占位缺少预期声明:\n${heroStub}`);
          }
        }
        if (relEntries.has("scripts/ts/GlobalState.ts")) {
          const gsStub = relEntries.get("scripts/ts/GlobalState.ts").toString("utf8");
          if (!gsStub.includes("https://example.com/api//v1")) {
            failures.push(`[LinuxRelease] GlobalState.ts URL 字符串默认值得被误删:\n${gsStub}`);
          }
        }
        summary.linuxRelease = {
          pckBytes: fs.statSync(relPck).size,
          tsPaths: relTsPaths,
          sizes: Object.fromEntries(relTsPaths.map((p) => [p, relEntries.get(p).length])),
        };
      }

      // Debug 导出负向对照：必须保持完整 TS 源码不变
      if (fs.existsSync(path.join(templatesDir, "4.6.2.stable", "linux_debug.x86_64"))) {
        const rLinDbg = childProcess.spawnSync(godotBin, ["--headless", "--path", fixtureDir, "--export-debug", "Linux", dbgBin], {
          cwd: fixtureDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 180000,
          env: runEnv,
        });
        const dbgPck = path.join(dbgOutDir, "game.pck");
        if (rLinDbg.status !== 0 || !fs.existsSync(dbgPck)) {
          failures.push(`[LinuxDebug] Debug 导出失败 (exit=${rLinDbg.status}): ${(rLinDbg.stderr || rLinDbg.stdout || "").slice(0, 600)}`);
        } else {
          const dbgEntries = readPckEntries(dbgPck);
          const dbgHero = dbgEntries.has("scripts/ts/Hero.ts") ? dbgEntries.get("scripts/ts/Hero.ts").toString("utf8") : "";
          const dbgSecret = dbgEntries.has("scripts/ts/SecretMath.ts") ? dbgEntries.get("scripts/ts/SecretMath.ts").toString("utf8") : "";
          if (!dbgHero.includes("HERO_SECRET_BODY_TOKEN") || !dbgHero.includes("// 英雄控制器源码注释")) {
            failures.push("[LinuxDebug] Debug 导出不应剥离 Hero.ts 完整源码和注释");
          }
          if (!dbgSecret.includes("DO_NOT_LEAK_SECRET_MATH_9527")) {
            failures.push("[LinuxDebug] Debug 导出不应剔除 SecretMath.ts");
          }
          summary.linuxDebug = {
            pckBytes: fs.statSync(dbgPck).size,
            tsPaths: [...dbgEntries.keys()].filter((p) => p.endsWith(".ts")).sort(),
            preservedFullSource: true,
          };
        }
      }
    }

    if (failures.length > 0) {
      console.error("[FAIL] 正式导出 TS 源码剥离回归发现以下问题：");
      for (const f of failures) {
        console.error(`  - ${f}`);
      }
      console.error(JSON.stringify(summary, null, 2));
      process.exitCode = 1;
      return;
    }

    console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
    const androidStatus = summary.android && summary.android.skipped ? "编辑器 Android[SKIPPED]" : "编辑器 Android";
    console.log(`[PASS] 正式导出（Web / ${androidStatus} / Linux）TS 声明占位、未引用 .ts 剔除、Debug 保持不变与 C++ 元数据等价性全部通过！`);
  } finally {
    if (!keepDir) {
      fs.rmSync(workRoot, { recursive: true, force: true });
    }
  }
}

main();
