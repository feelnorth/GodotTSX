#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeScene = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");
const tsSlot = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts"), "utf8");
const headlessValidation = fs.readFileSync(path.join(root, "godot-js-bridge-demo/tests/headless_basketball_validation.gd"), "utf8");
const basketballBase = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/Base/godot.ts"), "utf8");
const nativeBasketballBase = fs.readFileSync(path.join(root, "godot-js-bridge-demo/native-js/puerts-basketball/Base/godot.js"), "utf8");

assert.match(nativeScene, /type="JsBradgeBasketballRuntimeService"/);
assert.match(nativeScene, /path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"/);
assert.doesNotMatch(nativeScene, /basketball_game_manager\.gd|bridge_runtime\.gd|js_behaviour_host\.gd|js_script_component\.gd/);
assert.match(tsSlot, /@jsbradge manifest res:\/\/native-js\/puerts-basketball\/jsbradge\.bundle\.json/);
assert.doesNotMatch(tsSlot, /@jsbradge manifest res:\/\/\.\.\//);
assert.match(headlessValidation, /BasketballRuntimeService/, "headless validation must validate the native basketball service");
assert.doesNotMatch(headlessValidation, /basketball_bridge_runtime_exists|basketball_js_behaviour_host_exists|basketball_editor_ts_host_client_exists/);
assert.doesNotMatch(headlessValidation, /papi\.node\.get|papi\.object\.call/);
assert.match(basketballBase, /dispatchTypedLifecycle/, "basketball TS runtime facade must support native ScriptLanguage typed lifecycle");
assert.match(nativeBasketballBase, /dispatchTypedLifecycle/, "Godot native JS basketball bundle must be rebuilt from the typed lifecycle facade");

console.log("Commercial release scenes regression passed.");
