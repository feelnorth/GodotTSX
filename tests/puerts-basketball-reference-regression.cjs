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
  manifest.source.courtPrefabPath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/Prefabs/Basketball_Court Variant.prefab"
);
assert.strictEqual(
  manifest.source.courtMaterialPath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Art/Models/Basketball_court.mat"
);
assert.strictEqual(
  manifest.source.courtTexturePath,
  "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Art/Models/12.jpeg"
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
assert.deepStrictEqual(manifest.scene.camera.rotation, { x: 0.3501655, y: 0.3782354, z: -0.15722738, w: 0.8423786 });
assert.deepStrictEqual(manifest.scene.camera.eulerHint, { x: 45.144, y: 48.361, z: 0 });
assert.strictEqual(manifest.scene.camera.clearFlags, 1);
assert.strictEqual(manifest.scene.camera.clearFlagsName, "Skybox");
assert.deepStrictEqual(manifest.scene.camera.backgroundColor, { r: 0.19215687, g: 0.3019608, b: 0.4745098, a: 0 });
assert.strictEqual(manifest.scene.camera.fov, 60);
assert.strictEqual(manifest.scene.camera.nearClipPlane, 0.3);
assert.strictEqual(manifest.scene.camera.farClipPlane, 1000);
assert.strictEqual(manifest.scene.camera.projectionMatrixMode, 1);
assert.strictEqual(manifest.scene.camera.gateFitMode, 2);
assert.strictEqual(manifest.scene.camera.fovAxisMode, 0);
assert.deepStrictEqual(manifest.scene.camera.sensorSize, { x: 36, y: 24 });
assert.deepStrictEqual(manifest.scene.camera.lensShift, { x: 0, y: 0 });
assert.deepStrictEqual(manifest.scene.camera.normalizedViewportRect, { x: 0, y: 0, width: 1, height: 1 });
assert.strictEqual(manifest.scene.camera.depth, -1);
assert.strictEqual(manifest.scene.camera.renderingPath, -1);
assert.strictEqual(manifest.scene.camera.targetDisplay, 0);
assert.strictEqual(manifest.scene.camera.hdr, true);
assert.strictEqual(manifest.scene.camera.allowMsaa, true);
assert.strictEqual(manifest.scene.camera.allowDynamicResolution, false);
assert.strictEqual(manifest.scene.camera.occlusionCulling, true);
assert.strictEqual(manifest.scene.renderSettings.skyboxMaterial.fileId, 10304);
assert.strictEqual(manifest.scene.renderSettings.skyboxMaterial.name, "Default-Skybox");
assert.strictEqual(manifest.scene.renderSettings.skyboxMaterial.kind, "builtin");
assert.deepStrictEqual(manifest.scene.directionalLight.position, { x: 0, y: 3, z: 0 });
assert.deepStrictEqual(manifest.scene.directionalLight.rotation, { x: 0.40821788, y: -0.23456968, z: 0.10938163, w: 0.8754261 });
assert.deepStrictEqual(manifest.scene.directionalLight.eulerHint, { x: 50, y: -30, z: 0 });
assert.deepStrictEqual(manifest.scene.directionalLight.color, { r: 1, g: 0.95686275, b: 0.8392157, a: 1 });
assert.strictEqual(manifest.scene.directionalLight.enabled, true);
assert.strictEqual(manifest.scene.directionalLight.intensity, 1);
assert.strictEqual(manifest.scene.directionalLight.shadowType, 2);
assert.strictEqual(manifest.scene.directionalLight.shadowResolution, -1);
assert.strictEqual(manifest.scene.directionalLight.shadowCustomResolution, -1);
assert.strictEqual(manifest.scene.directionalLight.shadowStrength, 1);
assert.strictEqual(manifest.scene.directionalLight.shadowBias, 0.05);
assert.strictEqual(manifest.scene.directionalLight.shadowNormalBias, 0.4);
assert.strictEqual(manifest.scene.directionalLight.shadowNearPlane, 0.2);
assert.strictEqual(manifest.scene.directionalLight.cookieSize, 10);
assert.strictEqual(manifest.scene.directionalLight.renderMode, 0);
assert.strictEqual(manifest.scene.directionalLight.lightmapping, 1);
assert.deepStrictEqual(manifest.scene.directionalLight.areaSize, { x: 1, y: 1 });
assert.strictEqual(manifest.scene.directionalLight.bounceIntensity, 1);
assert.strictEqual(manifest.scene.directionalLight.colorTemperature, 6570);
assert.strictEqual(manifest.scene.directionalLight.useColorTemperature, false);
assert.deepStrictEqual(manifest.scene.content.scale, { x: 3, y: 3, z: 3 });
assert.deepStrictEqual(manifest.scene.courtAsset.prefabMaterialOverride, {
  propertyPath: "m_Materials.Array.data[0]",
  objectReference: { fileId: 2100000, guid: "a1942fea5ec074c95aaa6bc64d99f7f3", type: 2 },
});
assert.strictEqual(manifest.scene.courtAsset.material.name, "Basketball_court");
assert.strictEqual(manifest.scene.courtAsset.material.guid, "a1942fea5ec074c95aaa6bc64d99f7f3");
assert.deepStrictEqual(manifest.scene.courtAsset.material.shader, {
  fileId: 46,
  guid: "0000000000000000f000000000000000",
  type: 0,
  name: "Standard",
});
assert.deepStrictEqual(manifest.scene.courtAsset.material.mainTexture.texture, {
  fileId: 2800000,
  guid: "c2946c8be69834d67a595998edaa095c",
  type: 3,
});
assert.deepStrictEqual(manifest.scene.courtAsset.material.mainTexture.scale, { x: 1, y: 1 });
assert.deepStrictEqual(manifest.scene.courtAsset.material.mainTexture.offset, { x: 0, y: 0 });
assert.deepStrictEqual(manifest.scene.courtAsset.material.color, { r: 1, g: 1, b: 1, a: 1 });
assert.deepStrictEqual(manifest.scene.courtAsset.material.emissionColor, { r: 0, g: 0, b: 0, a: 1 });
assert.deepStrictEqual(manifest.scene.courtAsset.material.floats, {
  glossiness: 0.5,
  godotRoughness: 0.5,
  metallic: 0,
  bumpScale: 1,
  cutoff: 0.5,
  glossMapScale: 1,
  glossyReflections: 1,
  occlusionStrength: 1,
  smoothnessTextureChannel: 0,
  specularHighlights: 1,
  mode: 0,
  zWrite: 1,
});
assert.strictEqual(manifest.scene.courtAsset.textureImporter.guid, "c2946c8be69834d67a595998edaa095c");
assert.strictEqual(manifest.scene.courtAsset.textureImporter.enableMipMap, true);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.sRgbTexture, true);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.linearTexture, false);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.textureType, 0);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.textureShape, 1);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.textureFormat, 1);
assert.strictEqual(manifest.scene.courtAsset.textureImporter.maxTextureSize, 2048);
assert.deepStrictEqual(manifest.scene.courtAsset.textureImporter.textureSettings, {
  filterMode: 1,
  aniso: 1,
  mipBias: 0,
  wrapU: 0,
  wrapV: 0,
  wrapW: 0,
});
assert.deepStrictEqual(manifest.scene.courtAsset.textureImporter.defaultPlatform, {
  buildTarget: "DefaultTexturePlatform",
  maxTextureSize: 2048,
  textureFormat: -1,
  textureCompression: 1,
  compressionQuality: 50,
  crunchedCompression: false,
  overridden: false,
});
assert.deepStrictEqual(manifest.scene.courtAsset.textureFile, {
  path: "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Art/Models/12.jpeg",
  sha256: "6b29edd663ebb43b5d6dffd0043351a66ca46055c7b20e6ef47bce8cbf9029aa",
  size: { width: 361, height: 240 },
  unityRuntimeSize: { width: 256, height: 256 },
});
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
assert.strictEqual(manifest.ball.startsKinematicInPrefab, false);
assert.strictEqual(manifest.ball.collisionDetection, 3);
assert.deepStrictEqual(manifest.ball.meshMaterial.defaultColor, { r: 1, g: 1, b: 1, a: 1 });
assert.deepStrictEqual(manifest.ball.physicMaterial, { friction: 0.6, staticFriction: 0.6, bounce: 0.8 });

assert.strictEqual(manifest.gameplay.maxPressMs, 1000);
assert.strictEqual(manifest.gameplay.velocityFormula.expression, "Vector3(1 + 2 * power, 3 + 6 * power, 0)");
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power0, { x: 1, y: 3, z: 0 });
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power1, { x: 3, y: 9, z: 0 });
assert.strictEqual(manifest.gameplay.respawnDelayMs, 500);
assert.strictEqual(manifest.gameplay.keepsPreviousShotBalls, true);
assert.strictEqual(manifest.gameplay.scoreOrder, "PrescoreTrigger -> ScoredTrigger");
assert.strictEqual(manifest.gameplay.scoreLogText, "得分");

assert.strictEqual(manifest.projectSettings.quality.currentQuality, 5);
assert.strictEqual(manifest.projectSettings.quality.perPlatformDefaultQuality.WebGL, 3);
assert.strictEqual(manifest.projectSettings.quality.perPlatformDefaultQuality.iPhone, 2);
assert.deepStrictEqual(manifest.projectSettings.quality.profiles[3], {
  name: "High",
  pixelLightCount: 2,
  shadows: 2,
  shadowResolution: 1,
  shadowProjection: 1,
  shadowCascades: 2,
  shadowDistance: 40,
  antiAliasing: 0,
});
assert.deepStrictEqual(manifest.projectSettings.quality.profiles[2], {
  name: "Medium",
  pixelLightCount: 1,
  shadows: 1,
  shadowResolution: 0,
  shadowProjection: 1,
  shadowCascades: 1,
  shadowDistance: 20,
  antiAliasing: 0,
});
assert.deepStrictEqual(manifest.projectSettings.graphics, {
  defaultRenderingPath: 1,
  defaultMobileRenderingPath: 1,
  lightsUseLinearIntensity: false,
  lightsUseColorTemperature: false,
});
assert.deepStrictEqual(manifest.projectSettings.player, {
  defaultScreenOrientation: 4,
  defaultScreenWidthWeb: 960,
  defaultScreenHeightWeb: 600,
  activeColorSpace: 0,
  webGLPowerPreference: 2,
  webGLMemorySize: 32,
  webGLInitialMemorySize: 32,
  webGLMaximumMemorySize: 2048,
  webGLCompressionFormat: 1,
});
assert.deepStrictEqual(manifest.projectSettings.time, {
  fixedTimestep: 0.02,
  maximumAllowedTimestep: 0.33333334,
  timeScale: 1,
});
assert.deepStrictEqual(manifest.projectSettings.physics, {
  gravity: { x: 0, y: -9.81, z: 0 },
  bounceThreshold: 2,
  defaultSolverIterations: 6,
  defaultSolverVelocityIterations: 1,
  defaultContactOffset: 0.01,
  simulationMode: 0,
});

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
