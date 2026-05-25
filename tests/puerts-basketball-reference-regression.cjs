const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "puerts-basketball-reference", "build-reference-manifest.cjs");

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-puerts-reference-"));
const result = childProcess.spawnSync(process.execPath, [script, "--out", outputDir], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
});

assert.strictEqual(result.status, 0, result.stderr || result.stdout);

const manifestPath = path.join(outputDir, "reference-manifest.json");
assert.ok(fs.existsSync(manifestPath), "reference manifest must be written.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.strictEqual(manifest.source.projectName, "Puerts Unity 2_Basketball");
assert.strictEqual(
  manifest.source.scenePath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/BasketballDemo.unity"
);
assert.strictEqual(
  manifest.source.ballPrefabPath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/Prefabs/Ball.prefab"
);
assert.strictEqual(
  manifest.source.gameManagerTsPath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSGameManager.mts"
);
assert.strictEqual(
  manifest.source.ballBehaviourTsPath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSBallBehaviour.mts"
);
assert.strictEqual(
  manifest.wechatReference.packagePath,
  "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame"
);
assert.strictEqual(manifest.wechatReference.files.gameJs, true);
assert.strictEqual(manifest.wechatReference.files.gameJson, true);
assert.strictEqual(manifest.wechatReference.files.puertsRuntime, true);
assert.strictEqual(manifest.wechatReference.files.unityFramework, true);
assert.strictEqual(manifest.wechatReference.files.wasmCodeDir, true);
assert.strictEqual(manifest.wechatReference.files.dataPackageDir, true);

assert.deepStrictEqual(manifest.scene.camera.position, { x: -1.26, y: 10.76, z: -7.29 });
assert.deepStrictEqual(manifest.scene.camera.eulerHint, { x: 45.144, y: 48.361, z: 0 });
assert.strictEqual(manifest.scene.camera.fov, 60);
assert.deepStrictEqual(manifest.scene.ballSpawnPoint.position, { x: 2.95, y: 1.87, z: 0 });
assert.deepStrictEqual(manifest.scene.prescoreTrigger.position, { x: 5.69, y: 3.056, z: 0 });
assert.deepStrictEqual(manifest.scene.prescoreTrigger.size, { x: 0.7, y: 0.1, z: 0.7 });
assert.deepStrictEqual(manifest.scene.scoredTrigger.position, { x: 5.69, y: 2.707, z: 0 });
assert.deepStrictEqual(manifest.scene.scoredTrigger.size, { x: 0.5, y: 0.1, z: 0.5 });

assert.deepStrictEqual(manifest.ball.prefabScale, { x: 0.3, y: 0.3, z: 0.3 });
assert.strictEqual(manifest.ball.colliderRadius, 0.5);
assert.strictEqual(manifest.ball.effectiveRadius, 0.15);
assert.strictEqual(manifest.ball.mass, 1);
assert.strictEqual(manifest.ball.useGravity, true);
assert.strictEqual(manifest.ball.startsKinematicInTs, true);
assert.strictEqual(manifest.ball.collisionDetection, 3);
assert.deepStrictEqual(manifest.ball.physicMaterial, { friction: 0.6, bounce: 0.8 });

assert.strictEqual(manifest.gameplay.maxPressMs, 1000);
assert.strictEqual(manifest.gameplay.velocityFormula.expression, "Vector3(1 + 2 * power, 3 + 6 * power, 0)");
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power0, { x: 1, y: 3, z: 0 });
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power1, { x: 3, y: 9, z: 0 });
assert.strictEqual(manifest.gameplay.respawnDelayMs, 500);
assert.strictEqual(manifest.gameplay.scoreOrder, "PrescoreTrigger -> ScoredTrigger");
assert.strictEqual(manifest.gameplay.scoreLogText, "得分");

const missingOutResult = childProcess.spawnSync(process.execPath, [script, "--out"], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
});
assert.notStrictEqual(missingOutResult.status, 0, "--out without a value must fail.");
assert.match(missingOutResult.stderr, /--out requires a value/);

const unknownArgResult = childProcess.spawnSync(process.execPath, [script, "--wat"], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
});
assert.notStrictEqual(unknownArgResult.status, 0, "unknown arguments must fail.");
assert.match(unknownArgResult.stderr, /Unknown argument: --wat/);

console.log("Puerts Basketball reference manifest regression passed.");
