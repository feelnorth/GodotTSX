#!/usr/bin/env node
"use strict";

/**
 * Regression test for Node state journal overflow (>64 Controls in one JS turn)
 * and /OPT:ICF function-pointer folding between core Node and core plain Object
 * constructors in `godottsx_public_object_api.cpp`.
 *
 * Mirrors downstream ReverseRaidHudController (`ensurePartyRows` / `syncPartyRows`):
 * - Creates >= 4 rows x >= 22 Controls (> GODOTTSX_NODE_STATE_JOURNAL_MAX = 64)
 *   in a single JS turn.
 * - Intermediate containers (`persTag`, `badgeHost`, `extraHost`) are referenced
 *   ONLY by local variables and attached to `row`; grandchildren (`personalityLabel`,
 *   etc.) are attached to those local-only containers and retained by JS.
 * - Explicitly constructs a local-only `NinePatchRect` + retained grandchild `Label`
 *   right at journal capacity (>= 64), where `may_defer_ancestry == false` passes
 *   `deferred_on_main_thread == nullptr` into `construct_attached_with_state`.
 * - Drives heavy V8 allocation pressure (and `run_runtime_gc()` on non-shipping)
 *   across frames and inside a single turn, then mutates `.text` on every retained
 *   grandchild and verifies zero `JSB_OBJECT_DISPOSED` errors.
 *
 * Usage:
 *   node tests/v8-node-journal-overflow-subtree-lifetime-regression.cjs
 *   node tests/v8-node-journal-overflow-subtree-lifetime-regression.cjs --require-live
 *   node tests/v8-node-journal-overflow-subtree-lifetime-regression.cjs --skip-static --allow-stale
 *   node tests/v8-node-journal-overflow-subtree-lifetime-regression.cjs --variants=speed-release,speed-shipping
 *   node tests/v8-node-journal-overflow-subtree-lifetime-regression.cjs --release-dll=<abs-path>
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r/g, "");
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function verifyStaticNoIcfConstructorTagging(publicApiSrc) {
  // Never distinguish core Node vs core plain Object by comparing identical-body
  // constructor function pointers, because MSVC /OPT:ICF (enabled on shipping &
  // stripped Windows builds) folds identical COMDAT bodies to the same address.
  assert.doesNotMatch(
    publicApiSrc,
    /resolved->constructor\s*==\s*construct_native_core_plain_object/u,
    "construct_attached_with_state must not compare function pointer against construct_native_core_plain_object (unsafe under /OPT:ICF)",
  );
  assert.doesNotMatch(
    publicApiSrc,
    /resolved->constructor\s*==\s*construct_native_core_node/u,
    "construct_attached_with_state must not use function pointer equality to identify core Node (unsafe under /OPT:ICF)",
  );
  assert.match(
    publicApiSrc,
    /enum\s+class\s+CoreConstructKind\s*:\s*uint8_t/u,
    "EngineObjectClassHandle must carry an explicit CoreConstructKind data discriminator",
  );
  assert.match(
    publicApiSrc,
    /resolved->core_kind\s*==\s*CoreConstructKind::CORE_NODE/u,
    "construct_attached_with_state must check resolved->core_kind == CoreConstructKind::CORE_NODE",
  );
  assert.match(
    publicApiSrc,
    /resolved->core_kind\s*==\s*CoreConstructKind::CORE_PLAIN_OBJECT/u,
    "construct_attached_with_state must check resolved->core_kind == CoreConstructKind::CORE_PLAIN_OBJECT",
  );
}

function runStaticContractCheck() {
  const src = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
  verifyStaticNoIcfConstructorTagging(src);
  // Negative control: reverting to function-pointer equality must be rejected.
  const bad1 = src.replace(
    "resolved->core_kind == CoreConstructKind::CORE_PLAIN_OBJECT",
    "resolved->constructor == construct_native_core_plain_object",
  );
  assert.notEqual(bad1, src);
  assert.throws(() => verifyStaticNoIcfConstructorTagging(bad1));
  const bad2 = src.replace(
    "resolved->core_kind == CoreConstructKind::CORE_NODE",
    "resolved->constructor == construct_native_core_node",
  );
  assert.notEqual(bad2, src);
  assert.throws(() => verifyStaticNoIcfConstructorTagging(bad2));
  return { passed: true, negativeControls: 2 };
}

function buildSharedWorkloadBodyJs(forTypeScript) {
  // Produces a JS/TS class body that builds 4 rows x 22+ Controls (> 64) in one turn,
  // with local-only intermediate NinePatchRect/Control containers and JS-retained
  // grandchild Labels, plus an explicit boundary subtree created right at slot >= 64.
  const anyCast = forTypeScript ? " as any" : "";
  const anyType = forTypeScript ? ": any" : "";
  const numType = forTypeScript ? ": number" : "";
  const voidRet = forTypeScript ? ": void" : "";
  return `
function forceHeavyV8GcPressure(rounds${numType})${numType} {
  let sink = 0;
  for (let r = 0; r < rounds; r += 1) {
    const arr = new Array(16384);
    for (let j = 0; j < arr.length; j += 1) {
      arr[j] = { a: r, b: j, s: "v8_gc_pressure_" + r + "_" + j };
    }
    sink += arr.length;
  }
  return sink;
}

function clearChildrenSafe(container${anyType})${voidRet} {
  const count = Number(container.getChildCount());
  for (let i = count - 1; i >= 0; i -= 1) {
    const ch = container.getChild(i);
    if (ch) {
      container.removeChild(ch);
      ch.free();
    }
  }
}

function applyLabelTheme(label${anyType}, fontSize${numType}, color${anyType})${voidRet} {
  label.addThemeFontSizeOverride("font_size", fontSize);
  label.addThemeColorOverride("font_color", color);
  label.addThemeConstantOverride("outline_size", 2);
  label.addThemeColorOverride("font_outline_color", new Color(0, 0, 0, 1));
}

class JournalOverflowHudNode extends GodotBehaviour {
  ${forTypeScript ? "private _root: any = null; private _container: any = null; private _rows: any[] = []; private _boundaryLabels: any[] = []; private _frame = 0; private _checks = 0; private _errors: any[] = []; private _reported = false;" : ""}
  _ready()${voidRet} {
    this._root = this.getNativeNode();
    this._container = new VBoxContainer();
    this._container.name = "PartyRowsContainer";
    this._root.addChild(this._container);
    this._rows = [];
    this._boundaryLabels = [];
    this._frame = 0;
    this._checks = 0;
    this._errors = [];
    this._reported = false;

    // Warm up addChild / removeChild / Label.text so TurboFan Fast API is active.
    const wp = new NinePatchRect();
    const wc = new NinePatchRect();
    const wl = new Label();
    for (let w = 0; w < 2500; w += 1) {
      wp.addChild(wc);
      wc.addChild(wl);
      wl.text = "w";
      wc.removeChild(wl);
      wp.removeChild(wc);
    }
    wl.free();
    wc.free();
    wp.free();
  }

  _buildPartyRowsInSingleTurn(memberCount${numType}, wave${numType})${voidRet} {
    clearChildrenSafe(this._container);
    this._rows.length = 0;
    this._boundaryLabels.length = 0;

    // 1) Build memberCount rows (>= 4) x 24 Controls = 96 Controls in ONE JS turn
    //    so journal slots 1..64 fill up and slots 65..96 take the overflow path
    //    (may_defer_ancestry == false -> deferred_on_main_thread == nullptr).
    for (let i = 0; i < memberCount; i += 1) {
      const row = new NinePatchRect();
      row.name = "RaidPartyRow_" + wave + "_" + i;
      row.customMinimumSize = new Vector2(356, 100);
      row.patchMarginLeft = 12;
      row.patchMarginTop = 10;
      row.patchMarginRight = 12;
      row.patchMarginBottom = 10;
      row.selfModulate = new Color(0.32, 0.25, 0.22, 0.88);
      row.mouseFilter = 2;

      const faceRect = new TextureRect();
      faceRect.position = new Vector2(12, 16);
      faceRect.size = new Vector2(64, 64);
      row.addChild(faceRect);

      const pFrame = new TextureRect();
      pFrame.position = new Vector2(8, 12);
      pFrame.size = new Vector2(72, 72);
      row.addChild(pFrame);

      const jobIcon = new TextureRect();
      jobIcon.position = new Vector2(4, 58);
      jobIcon.size = new Vector2(26, 26);
      row.addChild(jobIcon);

      const nameLabel = new Label();
      nameLabel.position = new Vector2(86, 10);
      nameLabel.size = new Vector2(138, 28);
      applyLabelTheme(nameLabel, 18, new Color(1, 0.95, 0.85, 1));
      nameLabel.text = "Member_" + i;
      row.addChild(nameLabel);

      // Local-only intermediate container -> grandchild held by JS (exact ReverseRaidHudController pattern)
      const persTag = new NinePatchRect();
      persTag.position = new Vector2(226, 11);
      persTag.size = new Vector2(54, 24);
      persTag.patchMarginLeft = 6;
      persTag.patchMarginTop = 4;
      persTag.patchMarginRight = 6;
      persTag.patchMarginBottom = 4;
      persTag.mouseFilter = 2;
      row.addChild(persTag);

      const personalityLabel = new Label();
      personalityLabel.anchorLeft = 0;
      personalityLabel.anchorTop = 0;
      personalityLabel.anchorRight = 1;
      personalityLabel.anchorBottom = 1;
      applyLabelTheme(personalityLabel, 13, new Color(1, 0.9, 0.58, 1));
      personalityLabel.text = "Pers_" + i;
      persTag.addChild(personalityLabel);

      const hpBar = new TextureProgressBar();
      hpBar.position = new Vector2(86, 44);
      hpBar.size = new Vector2(192, 18);
      row.addChild(hpBar);

      const hpValueLabel = new Label();
      hpValueLabel.position = new Vector2(90, 42);
      applyLabelTheme(hpValueLabel, 13, new Color(1, 1, 1, 1));
      row.addChild(hpValueLabel);

      const manaBar = new TextureProgressBar();
      manaBar.position = new Vector2(86, 64);
      row.addChild(manaBar);

      // Local-only skill container with multiple grandchildren
      const skillSlotRoot = new Control();
      skillSlotRoot.position = new Vector2(288, 14);
      skillSlotRoot.size = new Vector2(58, 76);
      row.addChild(skillSlotRoot);

      const skillIcon = new TextureRect();
      skillSlotRoot.addChild(skillIcon);
      const skillCdShade = new TextureRect();
      skillSlotRoot.addChild(skillCdShade);
      const skillFrame = new TextureRect();
      skillSlotRoot.addChild(skillFrame);
      const skillCdLabel = new Label();
      applyLabelTheme(skillCdLabel, 20, new Color(1, 1, 1, 1));
      skillSlotRoot.addChild(skillCdLabel);
      const skillNameLabel = new Label();
      applyLabelTheme(skillNameLabel, 13, new Color(1, 0.85, 0.42, 1));
      skillSlotRoot.addChild(skillNameLabel);

      // Extra local-only intermediate containers -> every single grandchild is tracked & tested!
      const extraLabels${anyType} = [];
      for (let k = 0; k < 4; k += 1) {
        const localMid = new NinePatchRect();
        row.addChild(localMid);
        const grandChild = new Label();
        grandChild.text = "Extra_" + i + "_" + k;
        localMid.addChild(grandChild);
        extraLabels.push(grandChild);
      }

      const interruptGlow = new TextureRect();
      row.addChild(interruptGlow);
      const statusOverlayLabel = new Label();
      row.addChild(statusOverlayLabel);

      this._container.addChild(row);
      this._rows.push({
        root: row,
        nameLabel,
        personalityLabel,
        hpBar,
        hpValueLabel,
        skillCdLabel,
        skillNameLabel,
        extraLabels,
        statusOverlayLabel,
      });
    }

    // 2) Explicitly saturate the 64-entry journal with detached nodes FIRST so
    //    the very next NinePatchRect (boundaryTag) is GUARANTEED to enter
    //    construct_attached_with_state with deferred_on_main_thread == nullptr!
    const detachedFill${anyType} = [];
    for (let d = 0; d < 66; d += 1) {
      detachedFill.push(new Control());
    }
    const boundaryRow = this._rows[2].root;
    for (let b = 0; b < 6; b += 1) {
      const boundaryTag = new NinePatchRect();
      boundaryTag.name = "BoundaryTag_" + wave + "_" + b;
      boundaryRow.addChild(boundaryTag);
      const boundaryLabel = new Label();
      boundaryLabel.text = "Boundary_" + wave + "_" + b;
      boundaryTag.addChild(boundaryLabel);
      this._boundaryLabels.push(boundaryLabel);
    }
    for (let d = 0; d < detachedFill.length; d += 1) {
      detachedFill[d].free();
    }
  }

  _process(_delta${numType})${voidRet} {
    this._frame += 1;
    if (this._frame === 1 || this._frame === 8) {
      this._buildPartyRowsInSingleTurn(4, this._frame);
    }
    // Mirror seasonFastHoldNight: sustain allocation pressure across frames and
    // within a single turn to force V8 full GC while local intermediate containers
    // are completely unreachable from JS.
    if (this._frame === 3 || this._frame === 5 || this._frame === 10 || this._frame === 12) {
      forceHeavyV8GcPressure(80);
    }
    for (let i = 0; i < this._rows.length; i += 1) {
      const ui = this._rows[i];
      try {
        ui.nameLabel.text = "F" + this._frame + "_N" + i;
        ui.personalityLabel.text = "F" + this._frame + "_P" + i;
        ui.skillCdLabel.text = String(this._frame);
        ui.skillNameLabel.text = "Skill_" + i;
        ui.hpBar.value = (this._frame * 7 + i) % 100;
        ui.statusOverlayLabel.text = "OK_" + this._frame;
        for (let k = 0; k < ui.extraLabels.length; k += 1) {
          ui.extraLabels[k].text = "F" + this._frame + "_E" + i + "_" + k;
        }
        this._checks += 1;
      } catch (err) {
        this._errors.push({
          stage: "row_" + i,
          frame: this._frame,
          message: String(err && (err${anyCast}).message ? (err${anyCast}).message : err),
        });
      }
    }
    for (let b = 0; b < this._boundaryLabels.length; b += 1) {
      const lbl = this._boundaryLabels[b];
      try {
        lbl.text = "F" + this._frame + "_B" + b;
        if (!lbl.isInsideTree()) {
          this._errors.push({ stage: "boundary_tree_" + b, frame: this._frame, message: "not inside tree" });
        }
        this._checks += 1;
      } catch (err) {
        this._errors.push({
          stage: "boundary_" + b,
          frame: this._frame,
          message: String(err && (err${anyCast}).message ? (err${anyCast}).message : err),
        });
      }
    }
    const report = {
      frames: this._frame,
      rows: this._rows.length,
      boundaryLabels: this._boundaryLabels.length,
      checks: this._checks,
      errors: this._errors,
    };
    this._root.setMeta("journal_overflow_report", JSON.stringify(report));
    if (this._frame >= 15 && !this._reported) {
      this._reported = true;
      console.log("R7_JOURNAL_OVERFLOW_RESULT:" + JSON.stringify(report));
    }
  }

  _exit_tree()${voidRet} {
    this._rows.length = 0;
    this._boundaryLabels.length = 0;
    this._container = null;
    this._root = null;
  }
}
`;
}

function runReleaseVariant(overrideDllPath, allowStale) {
  const defs = require(path.join(root, "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"));
  let dllPath = overrideDllPath;
  if (!dllPath) {
    const art = defs.windowsV8RuntimeArtifactDefinition(root, {
      bindingProfile: "speed",
      testProbes: false,
      shipping: false,
    });
    if (!fs.existsSync(art.artifactPath)) {
      return { variant: "speed-release", skipped: true, reason: "dll-missing" };
    }
    if (!allowStale) {
      try {
        defs.assertNativeRuntimeArtifactFresh({
          root,
          artifactPath: art.artifactPath,
          artifactLabel: art.artifactLabel,
          requireProvenance: true,
          expectedBuild: art.build,
          buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
        });
      } catch (err) {
        return { variant: "speed-release", skipped: true, reason: `dll-stale:${err.message}` };
      }
    }
    dllPath = art.artifactPath;
  } else if (!fs.existsSync(dllPath)) {
    return { variant: "speed-release", skipped: true, reason: "override-dll-missing" };
  }
  const hostAdmission = require(path.join(root, "tests/helpers/v8-validation-host.cjs")).inspectCurrentValidationHost();
  const hostExe = hostAdmission.commonHost.realPath;

  const runRoot = fs.mkdtempSync(path.join(root, ".generated-checks/v8-r7-journal-overflow-rel-"));
  try {
    const projectDir = path.join(runRoot, "project");
    const write = (rel, data) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data, "utf8");
    };
    const sdkModules = [
      "godottsx/async-module-loader.js",
      "godottsx/behaviour-runtime.js",
      "godottsx/generated/godot.full.generated.js",
      "godottsx/generated/godot.full.ids.js",
      "godottsx/generated/godot.full.public.js",
      "godottsx/generated/godot.typed.generated.js",
      "godottsx/generated/godot.typed.ids.js",
      "godottsx/godot-native-containers.js",
      "godottsx/godot-runtime-context.js",
      "godottsx/godot-typed-api.js",
      "godottsx/godot-typed-internal.js",
      "godottsx/godot-variant-types.js",
      "godottsx/hot-update.js",
  "godottsx/asset-bundle.js",
      "godottsx/index.js",
      "godottsx/struct-view.js",
      "godottsx/worker-runtime.js",
    ];
    require(path.join(root, "tests/helpers/v8-current-sdk.cjs"))(
      root,
      path.join(projectDir, "bundle"),
      sdkModules,
      "speed",
    );
    write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    write("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    write(
      "bundle/entry.js",
      `"use strict";
const {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  Control,
  VBoxContainer,
  NinePatchRect,
  TextureRect,
  Label,
  TextureProgressBar,
  Vector2,
  Color,
} = require("godottsx/godot");
${buildSharedWorkloadBodyJs(false)}
const registry = new GodotBehaviourRegistry().register("JournalOverflowHudNode", JournalOverflowHudNode);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}
module.exports = {
  factories,
  createGodotJsBehaviourHost,
  JournalOverflowHudNode: factories.JournalOverflowHudNode,
};
`,
    );
    write(
      "bundle/godottsx.bundle.json",
      JSON.stringify(
        {
          name: "r7-journal-overflow-rel",
          entry: "entry.js",
          modules: ["entry.js", ...sdkModules, "godottsx/godot.js", "node_modules/godottsx/godot.js"],
          runtimeContract: "godottsx-jsenv-v1",
          supportedBackends: ["v8"],
          businessLogicOwner: "typescript",
          moduleFormat: "commonjs",
        },
        null,
        2,
      ),
    );
    write(
      "scripts/ts/JournalOverflowHudNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { JournalOverflowHudNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "JournalOverflowHudNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class JournalOverflowHudNode extends Base {}",
        "",
      ].join("\n"),
    );
    fs.mkdirSync(path.join(projectDir, "addons/godottsx_runtime/bin/windows/release"), { recursive: true });
    fs.copyFileSync(
      dllPath,
      path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
    );
    write(
      "addons/godottsx_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
    );
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension", bindingProfile: "speed" }, null, 2),
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");
    write("project.godot", 'config_version=5\n[application]\nconfig/name="R7JournalOverflowRel"\nrun/flush_stdout_on_print=true\n');
    write(
      "run.gd",
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _frames(n: int) -> void:",
        "\tfor _i in range(n):",
        "\t\tawait process_frame",
        "func _run() -> void:",
        "\tvar main := Control.new()",
        '\tmain.name = "Main"',
        "\troot.add_child(main)",
        '\tvar runtime: Node = ClassDB.instantiate("GodotTSXRuntime")',
        '\truntime.name = "GodotTSXRuntime"',
        "\tmain.add_child(runtime)",
        "\tawait _frames(2)",
        '\tvar scr: Script = ResourceLoader.load("res://scripts/ts/JournalOverflowHudNode.ts")',
        "\tvar host := Control.new()",
        '\thost.name = "HudHost"',
        "\thost.set_script(scr)",
        "\tmain.add_child(host)",
        "\tfor step in range(16):",
        "\t\tawait process_frame",
        "\t\tif step % 2 == 1:",
        '\t\t\truntime.call("run_runtime_gc")',
        '\tvar rep: String = String(host.get_meta("journal_overflow_report", "{}"))',
        '\tprint("R7_JOURNAL_OVERFLOW_GD_RESULT:" + rep)',
        "\tmain.remove_child(host)",
        "\thost.free()",
        "\tscr = null",
        "\tawait _frames(2)",
        '\truntime.call("run_runtime_gc")',
        "\tawait _frames(1)",
        '\tvar disp: Variant = runtime.call("dispose_runtime")',
        '\tif not bool(disp): print("DISPOSE_DEBUG:" + JSON.stringify(runtime.call("get_runtime_health")))',
        "\tmain.free()",
        "\tawait _frames(1)",
        "\tquit(0)",
        "",
      ].join("\n"),
    );

    const userHome = path.join(runRoot, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const launch = require(path.join(root, "tests/helpers/v8-validation-launch.cjs")).prepareValidationLaunch({
      executable: hostExe,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "600"],
      cwd: root,
    });
    const run = cp.spawnSync(launch.executable, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `[speed-release] Godot exited ${run.status}:\n${out.slice(-2500)}`);
    const m = out.match(/R7_JOURNAL_OVERFLOW_GD_RESULT:([^\r\n]+)/u);
    assert.ok(m, `[speed-release] Missing result:\n${out.slice(-2500)}`);
    const parsed = JSON.parse(m[1]);
    assert.ok(
      parsed.frames >= 15 && parsed.checks === parsed.frames * 10,
      `[speed-release] incomplete run: ${JSON.stringify(parsed)}`,
    );
    assert.deepEqual(parsed.errors, [], `[speed-release] unexpected disposed/tree errors: ${JSON.stringify(parsed.errors.slice(0, 5))}`);
    return {
      variant: "speed-release",
      passed: true,
      dllSha256: sha256(dllPath),
      frames: parsed.frames,
      checks: parsed.checks,
      errors: parsed.errors.length,
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

async function runShippingVariant(allowStale) {
  const defs = require(path.join(root, "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"));
  const art = defs.windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: "speed",
    testProbes: false,
    shipping: true,
  });
  if (!fs.existsSync(art.artifactPath)) {
    return { variant: "speed-shipping", skipped: true, reason: "dll-missing" };
  }
  if (!allowStale) {
    try {
      defs.assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: art.artifactPath,
        artifactLabel: art.artifactLabel,
        requireProvenance: true,
        expectedBuild: art.build,
        buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
      });
    } catch (err) {
      return { variant: "speed-shipping", skipped: true, reason: `dll-stale:${err.message}` };
    }
  }

  const {
    resolveGodotEditorExecutable,
    resolveWindowsReleaseTemplateExe,
  } = require(path.join(root, "tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs"));
  const {
    runExportWindows,
    syncBinariesAndEditor,
  } = require(path.join(root, "tools/godottsx-cli/godottsx-cli.cjs"));

  const godotBin = resolveGodotEditorExecutable("", root);
  const templateExe = resolveWindowsReleaseTemplateExe("", root);
  assert.ok(fs.existsSync(templateExe), `Missing Windows release template: ${templateExe}`);

  const runRoot = fs.mkdtempSync(path.join(root, ".generated-checks/v8-r7-journal-overflow-ship-"));
  try {
    const projDir = path.join(runRoot, "proj");
    const outDir = path.join(runRoot, "dist");
    const write = (rel, data) => {
      const full = path.join(projDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data, "utf8");
    };
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "speed" }, null, 2) + "\n",
    );
    syncBinariesAndEditor(projDir, "speed");
    write(
      "scripts/JournalOverflowHudNode.ts",
      [
        'import { GodotBehaviour, gdclass, Control, VBoxContainer, NinePatchRect, TextureRect, Label, TextureProgressBar, Vector2, Color } from "godottsx/godot";',
        buildSharedWorkloadBodyJs(true).replace(
          "class JournalOverflowHudNode extends GodotBehaviour {",
          '@gdclass({ name: "JournalOverflowHudNode", base: "Control" })\nexport class JournalOverflowHudNode extends GodotBehaviour {',
        ),
        "",
      ].join("\n"),
    );
    write(
      "scenes/ship_driver.gd",
      [
        "extends Control",
        "var _frames := 0",
        "func _process(_delta: float) -> void:",
        "\t_frames += 1",
        "\tif _frames >= 16:",
        '\t\tvar hud := get_node("HudNode")',
        '\t\tvar rep := String(hud.get_meta("journal_overflow_report", "{}"))',
        '\t\tprint("R7_JOURNAL_OVERFLOW_GD_RESULT:" + rep)',
        "\t\tget_tree().quit(0)",
        "",
      ].join("\n"),
    );
    write(
      "scenes/main.tscn",
      [
        "[gd_scene load_steps=3 format=3]",
        '[ext_resource type="Script" path="res://scenes/ship_driver.gd" id="1_drv"]',
        '[ext_resource type="Script" path="res://scripts/JournalOverflowHudNode.ts" id="2_hud"]',
        "",
        '[node name="Main" type="Control"]',
        'script = ExtResource("1_drv")',
        "",
        '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
        "",
        '[node name="HudNode" type="Control" parent="."]',
        'script = ExtResource("2_hud")',
        "",
      ].join("\n"),
    );
    write(
      "project.godot",
      [
        "config_version=5",
        "[application]",
        'config/name="R7JournalOverflowShip"',
        'run/main_scene="res://scenes/main.tscn"',
        "run/flush_stdout_on_print=true",
        "",
      ].join("\n"),
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");

    const exportSummary = await runExportWindows(projDir, {
      "gdclass-aot": false,
      profile: "speed",
      out: outDir,
      name: "JournalOverflowShip",
      godot: godotBin,
      template: templateExe,
    });
    assert.equal(exportSummary.ok, true, `[speed-shipping] export failed: ${JSON.stringify(exportSummary)}`);

    const exePath = path.join(outDir, "JournalOverflowShip.exe");
    assert.ok(fs.existsSync(exePath), `[speed-shipping] Missing exported exe: ${exePath}`);
    const run = cp.spawnSync(exePath, ["--headless", "--quit-after", "600"], {
      cwd: outDir,
      windowsHide: true,
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    const m = out.match(/R7_JOURNAL_OVERFLOW_GD_RESULT:([^\r\n]+)/u);
    assert.ok(m, `[speed-shipping] Missing result (exit=${run.status}):\n${out.slice(-2500)}`);
    const parsed = JSON.parse(m[1]);
    assert.deepEqual(
      parsed.errors,
      [],
      `[speed-shipping] unexpected disposed/tree errors (${parsed.errors.length} total, first 5): ${JSON.stringify(parsed.errors.slice(0, 5))}`,
    );
    assert.equal(run.status, 0, `[speed-shipping] Shipping exe exited ${run.status}:\n${out.slice(-2500)}`);
    assert.ok(
      parsed.frames >= 15 && parsed.checks === parsed.frames * 10,
      `[speed-shipping] incomplete run: ${JSON.stringify(parsed)}`,
    );
    return {
      variant: "speed-shipping",
      passed: true,
      dllSha256: sha256(art.artifactPath),
      frames: parsed.frames,
      checks: parsed.checks,
      errors: parsed.errors.length,
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

async function main() {
  const skipStatic = process.argv.includes("--skip-static");
  const requireLive = process.argv.includes("--require-live");
  const allowStale = process.argv.includes("--allow-stale");
  const variantsArg = process.argv.find((a) => a.startsWith("--variants="));
  const releaseDllArg = process.argv.find((a) => a.startsWith("--release-dll="))?.slice("--release-dll=".length) || null;
  const variants = variantsArg
    ? variantsArg.slice("--variants=".length).split(",").map((s) => s.trim()).filter(Boolean)
    : ["speed-release", "speed-shipping"];

  const staticContract = skipStatic ? { skipped: true } : runStaticContractCheck();
  const runtimeResults = [];
  if (variants.includes("speed-release")) {
    const res = runReleaseVariant(releaseDllArg, allowStale);
    if (res.skipped && requireLive) {
      assert.fail(`[speed-release] required variant unavailable: ${res.reason}`);
    }
    runtimeResults.push(res);
  }
  if (variants.includes("speed-shipping")) {
    const res = await runShippingVariant(allowStale);
    if (res.skipped && requireLive) {
      assert.fail(`[speed-shipping] required variant unavailable: ${res.reason}`);
    }
    runtimeResults.push(res);
  }
  console.log(JSON.stringify({ passed: true, staticContract, runtimeResults }, null, 2));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
