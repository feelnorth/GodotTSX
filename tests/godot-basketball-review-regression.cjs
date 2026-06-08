#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const validationSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "tests", "headless_basketball_validation.gd"),
  "utf8",
);
const managerSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scripts", "basketball", "basketball_game_manager.gd"),
  "utf8",
);
const parityRunnerSource = fs.readFileSync(
  path.join(root, "tests", "run-godot-basketball-parity.cjs"),
  "utf8",
);
const courtTextureImportSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "assets", "basketball", "models", "12_unity_runtime.png.import"),
  "utf8",
);
const behaviourHostSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scripts", "bridge", "js_behaviour_host.gd"),
  "utf8",
);

assert(
  !validationSource.includes('camera_snapshot.get("fov", reference_camera.get("fov", 0.0))'),
  "camera fov comparison must not default actual snapshot fov from the reference manifest",
);
assert(
  validationSource.includes('camera_snapshot.has("fov")'),
  "camera fov comparison must explicitly require snapshot fov to exist",
);
assert(
  validationSource.includes("is_visible_in_tree()"),
  "visible mesh checks must respect parent visibility",
);
assert(
  validationSource.includes("basketball_reference_manifest_file_exists") &&
    validationSource.includes("basketball_reference_manifest_json_parses") &&
    validationSource.includes("basketball_reference_manifest_has_required_fields"),
  "required manifest failures must report precise check names",
);
assert(
  validationSource.includes("EditorTsHostClient"),
  "headless basketball validation must check that EditorTsHostClient exists.",
);
assert(
  validationSource.includes("get_snapshot()"),
  "headless basketball validation must inspect the EditorTsHostClient snapshot.",
);
assert(
  validationSource.includes('editor_host_snapshot.has("connected")') ||
    validationSource.includes("basketball_editor_ts_host_snapshot_has_connected"),
  "headless basketball validation must assert the editor TS host snapshot exposes connected.",
);
assert(
  validationSource.includes("basketball_editor_ts_host_disconnected_not_required"),
  "headless basketball validation must prove the default disconnected EditorTsHostClient is not required mode.",
);
assert(
  parityRunnerSource.includes("cwd:") &&
    parityRunnerSource.includes("status:") &&
    parityRunnerSource.includes("signal:"),
  "parity runner child process failures must include cwd, status, and signal",
);
assert.match(
  courtTextureImportSource,
  /^mipmaps\/generate=true$/m,
  "Godot basketball court texture import must preserve Unity enableMipMap: 1.",
);
assert.match(
  managerSource,
  /func _should_use_local_gdscript_gameplay\(\)[\s\S]*not OS\.has_feature\("web"\)/,
  "Basketball commercial Web runtime must reserve gameplay input/spawn ownership for TS, not local GDScript.",
);
assert.match(
  managerSource,
  /@export var editor_ts_first_enabled := false/,
  "Basketball manager must expose an explicit local TS-first flag.",
);
assert.match(
  managerSource,
  /not OS\.has_feature\("web"\) and not editor_ts_first_enabled/,
  "Local GDScript gameplay must be disabled in Web and explicit editor TS-first mode.",
);
assert.match(
  managerSource,
  /func _input\(event: InputEvent\)[\s\S]*if not _should_use_local_gdscript_gameplay\(\):[\s\S]*return/,
  "Basketball Web input must not double-dispatch through the legacy GDScript gameplay path.",
);
assert.match(
  managerSource,
  /if _should_use_local_gdscript_gameplay\(\):\s*[\r\n]+\s*spawn_ball\(\)/,
  "Basketball Web runtime must not pre-spawn a GDScript-owned ball before TS Start spawns the commercial ball.",
);
assert.doesNotMatch(
  managerSource,
  /DirectVisual|diagnostics_visual_enabled|wechat_canvas_fallback_allowed|_ensure_direct_visual/,
  "Basketball commercial manager must not keep DirectVisual/canvas fallback implementation paths.",
);
assert.match(
  behaviourHostSource,
  /editor_ts_host_client_path/,
  "JsBehaviourHost must expose an editor TS host client path.",
);
assert.match(
  behaviourHostSource,
  /send_behaviour_event/,
  "JsBehaviourHost must send behaviour events to EditorTsHostClient in local TS-first mode.",
);
assert.match(
  behaviourHostSource,
  /editor_ts_host_required/,
  "JsBehaviourHost must fail explicitly when editor TS host is required but unavailable.",
);
assert.match(
  behaviourHostSource,
  /func _editor_ts_host_is_available\(\) -> bool:[\s\S]*(is_connected_to_host|get_snapshot\(\)[\s\S]*connected)/,
  "JsBehaviourHost must only treat EditorTsHostClient as available when it is connected.",
);
assert.match(
  behaviourHostSource,
  /if editor_ts_host_required:[\s\S]*_fail_editor_ts_host_required\(\)[\s\S]*return[\s\S]*if _bridge != null and _bridge\.has_method\("emit_web_event"\):[\s\S]*_bridge\.emit_web_event\(event_type, payload\)/,
  "JsBehaviourHost must fail required editor TS host mode before the web fallback.",
);
assert.match(
  behaviourHostSource,
  /if _bridge != null and _bridge\.has_method\("emit_web_event"\):[\s\S]*_bridge\.emit_web_event\(event_type, payload\)/,
  "JsBehaviourHost must preserve web event fallback when editor TS host is not required or connected.",
);

console.log("Godot basketball review regression checks passed.");
