const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertFile(relativePath) {
  const fullPath = path.join(root, relativePath);
  assert.ok(fs.existsSync(fullPath), `Missing file: ${relativePath}`);
  return fullPath;
}

function walkFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".godot" || entry.name === "build") {
        continue;
      }
      files.push(...walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

assertFile("godot-js-bridge-demo/project.godot");
assertFile("godot-js-bridge-demo/scenes/main.tscn");
assertFile("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
assertFile("godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn");
assertFile("godot-js-bridge-demo/scripts/main_scene.gd");
assertFile("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd");
assertFile("godot-js-bridge-demo/README.md");
assertFile("sample-game/puerts-basketball/jsbradge.bundle.json");
assertFile("sample-game/puerts-basketball/JSGameManager.ts");
assertFile("godot-js-bridge-demo/native-js/puerts-basketball/jsbradge.bundle.json");
assertFile("godot-js-bridge-demo/native-js/puerts-basketball/entry.js");
assertFile("godot-js-bridge-demo/native-js/puerts-basketball/JSGameManager.js");
assertFile("godot-js-bridge-demo/native-js/puerts-basketball/JSBallBehaviour.js");

const projectConfig = read("godot-js-bridge-demo/project.godot");
assert.match(projectConfig, /run\/main_scene="res:\/\/scenes\/basketball\/basketball_demo\.tscn"/);
assert.match(projectConfig, /renderer\/rendering_method="gl_compatibility"/);

const mainScene = read("godot-js-bridge-demo/scenes/main.tscn");
assert.match(mainScene, /res:\/\/scripts\/main_scene\.gd/);
assert.match(mainScene, /res:\/\/scripts\/bridge\/bridge_runtime\.gd/);
assert.match(mainScene, /name="BridgeRuntime"/);

const basketballScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
assert.match(basketballScene, /res:\/\/scripts\/ts\/BasketballGameManager\.ts/);
assert.match(basketballScene, /type="JsBradgeBasketballRuntimeService"/);
assert.match(basketballScene, /script = ExtResource\("1_ts_game"\)/);
assert.doesNotMatch(basketballScene, /basketball_game_manager\.gd|js_behaviour_host\.gd|js_script_component\.gd/);

const basketballWebScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn");
assert.match(basketballWebScene, /type="JsBradgeBasketballRuntimeService"/);
assert.match(basketballWebScene, /ball_spawn_point_path = NodePath\("\.\.\/BallSpawnPoint"\)/);
assert.doesNotMatch(basketballWebScene, /\.gd"|JSGameManagerHost|WebPapiDispatcher/);

const bridgeRuntime = read("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd");
assert.match(bridgeRuntime, /class_name BridgeRuntime/);
assert.match(bridgeRuntime, /func dispatch\(command: Dictionary\)/);
assert.match(bridgeRuntime, /func dispatch_json\(json_text: String\)/);
assert.match(bridgeRuntime, /func get_state_snapshot\(\)/);

const readme = read("godot-js-bridge-demo/README.md");
assert.match(readme, /TS-first 商业验证工程/);
assert.match(readme, /Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏/);
assert.match(readme, /小游戏平台使用平台自带 JS 引擎/);
assert.doesNotMatch(readme, /原版 Godot \/ GDScript 示例工程|窄桥验证|最小主场景|不使用 Godot 的 JS 脚本语言插件|业务代码会运行在小游戏宿主 JS VM/);

const bannedPatterns = [
  /GodotJS/i,
  /@godot-js/i,
  /godot-ts/i,
  /import\s+["']godot["']/,
  /from\s+["']godot["']/,
];
const textExtensions = new Set([".cfg", ".gd", ".godot", ".import", ".md", ".tscn", ".txt"]);

for (const file of walkFiles(demoRoot)) {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  if (!textExtensions.has(path.extname(file).toLowerCase())) {
    continue;
  }
  const text = fs.readFileSync(file, "utf8");
  for (const pattern of bannedPatterns) {
    assert.ok(!pattern.test(text), `Banned runtime dependency ${pattern} found in ${relative}`);
  }
}

console.log("Godot scaffold validation passed.");
