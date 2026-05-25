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
  manifest.wechatReference.packagePath,
  "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame"
);
assert.strictEqual(manifest.wechatReference.files.gameJs, true);
assert.strictEqual(manifest.wechatReference.files.puertsRuntime, true);
assert.strictEqual(manifest.wechatReference.files.unityFramework, true);

assert.deepStrictEqual(manifest.scene.camera.position, { x: -1.26, y: 10.76, z: -7.29 });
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
assert.strictEqual(manifest.ball.collisionDetection, 3);

assert.strictEqual(manifest.gameplay.maxPressMs, 1000);
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power0, { x: 1, y: 3, z: 0 });
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power1, { x: 3, y: 9, z: 0 });
assert.strictEqual(manifest.gameplay.respawnDelayMs, 500);
assert.strictEqual(manifest.gameplay.scoreOrder, "PrescoreTrigger -> ScoredTrigger");

console.log("Puerts Basketball reference manifest regression passed.");
