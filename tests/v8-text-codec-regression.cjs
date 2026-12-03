#!/usr/bin/env node
"use strict";

// 校验 JsBradge 四端基线 UTF-8 TextEncoder / TextDecoder：
// 1. 原生 Windows V8（compact 与 speed 公开 GDExtension）C++ 实现；
// 2. 小游戏共享兼容层（wechat-host/jsbradge-minigame-compat.js）在缺失宿主全局时的兜底与非覆盖行为。
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");

function buildCodecAssertionScriptSource() {
  return `
function runTextCodecAssertions(expectSha256) {
  if (typeof TextEncoder !== "function") throw new Error("TextEncoder missing");
  if (typeof TextDecoder !== "function") throw new Error("TextDecoder missing");

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  if (enc.encoding !== "utf-8") throw new Error("enc.encoding != utf-8: " + enc.encoding);
  if (dec.encoding !== "utf-8") throw new Error("dec.encoding != utf-8: " + dec.encoding);
  if (dec.fatal !== false || dec.ignoreBOM !== false) throw new Error("default TextDecoder flags mismatch");

  let callWithoutNewThrew = false;
  try { TextEncoder(); } catch (e) { if (e instanceof TypeError) callWithoutNewThrew = true; }
  if (!callWithoutNewThrew) throw new Error("TextEncoder() without new must throw TypeError");

  callWithoutNewThrew = false;
  try { TextDecoder(); } catch (e) { if (e instanceof TypeError) callWithoutNewThrew = true; }
  if (!callWithoutNewThrew) throw new Error("TextDecoder() without new must throw TypeError");

  let badLabelThrew = false;
  try { new TextDecoder("gbk"); } catch (e) { if (e instanceof RangeError) badLabelThrew = true; }
  if (!badLabelThrew) throw new Error("new TextDecoder('gbk') must throw RangeError");

  const aliasDec = new TextDecoder("  UTF8  ");
  if (aliasDec.encoding !== "utf-8") throw new Error("UTF8 alias failed");

  const empty = enc.encode();
  if (!(empty instanceof Uint8Array) || empty.byteLength !== 0) throw new Error("encode() empty failed");
  if (dec.decode() !== "" || dec.decode(null) !== "") throw new Error("decode(empty) failed");

  const samples = ["", "ascii-123", "借长生·青河镇", "🏀🔥JsBradge"];
  for (const s of samples) {
    const encoded = enc.encode(s);
    const decoded = dec.decode(encoded);
    if (decoded !== s) throw new Error("roundtrip mismatch for: " + s + " -> " + decoded);
  }

  // encodeInto: 绝不在多字节汉字中间截断
  const smallBuf = new Uint8Array(4);
  const intoRes = enc.encodeInto("借长生", smallBuf);
  if (intoRes.read !== 1 || intoRes.written !== 3) {
    throw new Error("encodeInto boundary mismatch: " + JSON.stringify(intoRes));
  }
  if (dec.decode(smallBuf.subarray(0, intoRes.written)) !== "借") {
    throw new Error("encodeInto truncated bytes mismatch");
  }

  // ArrayBuffer / ArrayBufferView (byteOffset 子视图) / DataView 支持
  const rawBytes = new Uint8Array([0x00, 0xe5, 0x80, 0x9f, 0xe9, 0x95, 0xbf, 0x00]);
  const subView = new Uint8Array(rawBytes.buffer, 1, 6);
  const dataView = new DataView(rawBytes.buffer, 1, 6);
  if (dec.decode(subView) !== "借长" || dec.decode(dataView) !== "借长") {
    throw new Error("subView / DataView decode failed");
  }
  const exactSlice = rawBytes.slice(1, 7).buffer;
  if (dec.decode(exactSlice) !== "借长") {
    throw new Error("ArrayBuffer decode failed");
  }

  // BOM 默认剥离 vs ignoreBOM: true
  const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x4f, 0x4b]);
  if (dec.decode(bomBytes) !== "OK") throw new Error("default BOM strip failed");
  const bomKeep = new TextDecoder("utf-8", { ignoreBOM: true });
  if (bomKeep.ignoreBOM !== true || bomKeep.decode(bomBytes) !== "\\uFEFFOK") {
    throw new Error("ignoreBOM: true failed");
  }

  // fatal: true 拒绝非法 UTF-8，默认替换为 U+FFFD
  const fatalDec = new TextDecoder("utf-8", { fatal: true });
  if (fatalDec.fatal !== true) throw new Error("fatal getter mismatch");
  const invalidPayloads = [
    [0xff, 0xfe],
    [0x80],
    [0xc0, 0xaf],
    [0xed, 0xa0, 0x80],
    [0xe5, 0x80],
  ];
  for (const bad of invalidPayloads) {
    const arr = new Uint8Array(bad);
    let threw = false;
    try { fatalDec.decode(arr); } catch (e) { if (e instanceof TypeError) threw = true; }
    if (!threw) throw new Error("fatal TextDecoder must reject invalid UTF-8: " + bad.join(","));
    if (dec.decode(arr).indexOf("\\uFFFD") === -1) {
      throw new Error("non-fatal TextDecoder must output replacement char");
    }
  }

  if (typeof expectSha256 === "function") {
    expectSha256(enc.encode("借长生·青河镇"));
  }
  return { ok: true };
}
`;
}

function verifyMiniGameCompatFallback() {
  const compatSource = fs.readFileSync(path.join(root, "wechat-host/jsbradge-minigame-compat.js"), "utf8");
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    GameGlobal: {},
    wx: {},
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(`${compatSource}\n${buildCodecAssertionScriptSource()}\nthis.__codecResult = runTextCodecAssertions(null);`, sandbox);
  assert.equal(Boolean(sandbox.__codecResult && sandbox.__codecResult.ok), true);

  // 确认宿主已存在原生 TextEncoder / TextDecoder 时绝不覆盖
  const sentinelEncoder = function SentinelEncoder() {};
  const sentinelDecoder = function SentinelDecoder() {};
  const preserveSandbox = {
    console,
    setTimeout,
    clearTimeout,
    GameGlobal: {},
    TextEncoder: sentinelEncoder,
    TextDecoder: sentinelDecoder,
  };
  preserveSandbox.globalThis = preserveSandbox;
  preserveSandbox.window = preserveSandbox;
  vm.runInNewContext(compatSource, preserveSandbox);
  assert.equal(preserveSandbox.TextEncoder, sentinelEncoder);
  assert.equal(preserveSandbox.TextDecoder, sentinelDecoder);
}

function verifyNativeV8TextCodec(bindingProfile) {
  const artifact = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile,
    testProbes: false,
  });
  const fresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: artifact.artifactPath,
    artifactLabel: artifact.artifactLabel,
    requireProvenance: true,
    expectedBuild: artifact.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  assert.equal(fresh.fresh, true);
  assert.equal(fresh.provenanceValid, true);

  const defaultOfficialBin = [
    process.env.JSBRADGE_OFFICIAL_GODOT_BIN,
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find(candidate => candidate && fs.existsSync(candidate));
  const hostAdmission = inspectCurrentValidationHost(defaultOfficialBin);
  const host = hostAdmission.commonHost.realPath;
  const expectedDigestHex = crypto.createHash("sha256").update("借长生·青河镇", "utf8").digest("hex");

  const runRoot = path.join(root, ".generated-checks/v8-text-codec", `${bindingProfile}-${Date.now()}-${process.pid}`);
  const projectDir = path.join(runRoot, "project");
  const sdkModules = [
    "jsbradge/async-module-loader.js",
    "jsbradge/behaviour-runtime.js",
    "jsbradge/generated/godot.full.generated.js",
    "jsbradge/generated/godot.full.ids.js",
    "jsbradge/generated/godot.full.public.js",
    "jsbradge/generated/godot.typed.generated.js",
    "jsbradge/generated/godot.typed.ids.js",
    "jsbradge/godot-native-containers.js",
    "jsbradge/godot-runtime-context.js",
    "jsbradge/godot-typed-api.js",
    "jsbradge/godot-typed-internal.js",
    "jsbradge/godot-variant-types.js",
    "jsbradge/index.js",
    "jsbradge/worker-runtime.js",
  ];

  function writeProjectFile(relative, content) {
    const fullPath = path.join(projectDir, relative);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, { encoding: "utf8", flag: "wx" });
  }

  try {
    writeProjectFile("project.godot", `config_version=5\n\n[application]\nconfig/name="v8-text-codec-${bindingProfile}"\n`);
    writeProjectFile(
      "addons/jsbradge_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "jsbradge_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        "",
      ].join("\n"),
    );
    writeProjectFile(".godot/extension_list.cfg", "res://addons/jsbradge_runtime/runtime.gdextension\n");
    writeProjectFile(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(artifact.artifactPath, stagedDll);

    const bundleDir = path.join(projectDir, "bundle");
    writeCurrentV8Sdk(root, bundleDir, sdkModules, bindingProfile);
    writeProjectFile("bundle/jsbradge/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    writeProjectFile("bundle/node_modules/jsbradge/godot.js", '"use strict";\nmodule.exports = require("../../jsbradge/index.js");\n');
    writeProjectFile(
      "bundle/entry.js",
      [
        '"use strict";',
        'const { GodotBehaviour, GodotBehaviourRegistry, GodotJsBehaviourHost } = require("jsbradge/godot");',
        'const godot = require("jsbradge/godot");',
        buildCodecAssertionScriptSource(),
        'class CodecProbeBehaviour extends GodotBehaviour {',
        '  Start() {',
        '    runTextCodecAssertions(bytes => {',
        '      const ctx = new godot.HashingContext();',
        '      ctx.start(2);',
        '      ctx.update(bytes);',
        '      const digest = ctx.finish();',
        '      const snap = digest.snapshot();',
        '      let hex = "";',
        '      for (let i = 0; i < snap.length; i += 1) {',
        '        hex += snap[i].toString(16).padStart(2, "0");',
        '      }',
        '      digest.dispose();',
        '      console.log("v8_text_codec_report:" + JSON.stringify({ ok: true, sha256: hex }));',
        '    });',
        '  }',
        '}',
        'const registry = new GodotBehaviourRegistry().register("CodecProbeBehaviour", CodecProbeBehaviour);',
        'const factories = registry.factories;',
        'function createGodotJsBehaviourHost(context) {',
        '  return new GodotJsBehaviourHost(factories, context);',
        '}',
        'module.exports = { factories, createGodotJsBehaviourHost, CodecProbeBehaviour: factories.CodecProbeBehaviour };',
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "bundle/jsbradge.bundle.json",
      `${JSON.stringify({
        name: `v8-text-codec-${bindingProfile}`,
        entry: "entry.js",
        modules: ["entry.js", ...sdkModules, "jsbradge/godot.js", "node_modules/jsbradge/godot.js"],
        runtimeContract: "jsbradge-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );
    writeProjectFile(
      "scripts/ts/CodecProbeBehaviour.ts",
      [
        "// @jsbradge class CodecProbeBehaviour",
        "// @jsbradge manifest res://bundle/jsbradge.bundle.json",
        "// @jsbradge runtime ../JsBradgeRuntime",
        "// @jsbradge lifecycle start",
        "// @jsbradge autoProcess false",
        "// @jsbradge owner typescript",
        "",
        'export { CodecProbeBehaviour } from "../../bundle/entry";',
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "run.gd",
      [
        "extends SceneTree",
        "",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        '\tmain.name = "Main"',
        "\troot.add_child(main)",
        '\tvar runtime: Node = ClassDB.instantiate("JsBradgeRuntime")',
        '\truntime.name = "JsBradgeRuntime"',
        "\tmain.add_child(runtime)",
        '\tvar s: Script = ResourceLoader.load("res://scripts/ts/CodecProbeBehaviour.ts")',
        "\tvar probe := Node.new()",
        "\tprobe.set_script(s)",
        "\tmain.add_child(probe)",
        "\tfor _i in range(4):",
        "\t\tawait process_frame",
        '\tvar entries: Array = runtime.call("get_recent_console_entries")',
        "\tfor idx in range(entries.size() - 1, -1, -1):",
        "\t\tvar item: Variant = entries[idx]",
        "\t\tif typeof(item) == TYPE_DICTIONARY:",
        '\t\t\tvar msg := String(item.get("message", ""))',
        '\t\t\tif msg.begins_with("v8_text_codec_report:"):',
        "\t\t\t\tprint(msg)",
        "\t\t\t\tbreak",
        "\tmain.remove_child(probe)",
        "\tprobe.free()",
        "\tmain.remove_child(runtime)",
        "\truntime.free()",
        "\troot.remove_child(main)",
        "\tmain.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "120"],
      cwd: root,
    });
    const run = spawnSync(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        JSBRADGE_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        JSBRADGE_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `${bindingProfile} V8 TextCodec smoke failed:\n${output}`);
    assert.doesNotMatch(
      output,
      /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Leaked instance:|Fatal error/u,
      output,
    );
    const markerLine = output.split(/\r?\n/u).find(line => line.startsWith("v8_text_codec_report:"));
    assert.ok(markerLine, `Missing report line:\n${output}`);
    const outer = JSON.parse(markerLine.slice("v8_text_codec_report:".length));
    const parsed = typeof outer === "string" ? JSON.parse(outer) : (outer && typeof outer.result === "string" ? JSON.parse(outer.result) : outer);
    assert.equal(parsed && parsed.ok, true, `V8 TextCodec assertions failed (${bindingProfile}): ${JSON.stringify(outer)}`);
    assert.equal(parsed.sha256, expectedDigestHex, `HashingContext + TextEncoder sha256 mismatch (${bindingProfile})`);
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

verifyMiniGameCompatFallback();
verifyNativeV8TextCodec("compact");
verifyNativeV8TextCodec("speed");
console.log("V8 native & minigame TextEncoder/TextDecoder regression passed.");
