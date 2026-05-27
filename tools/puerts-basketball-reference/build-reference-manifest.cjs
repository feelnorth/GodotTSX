#!/usr/bin/env node
"use strict";

const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const scenePath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Scenes",
  "BasketballDemo.unity"
);
const ballPrefabPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Scenes",
  "Prefabs",
  "Ball.prefab"
);
const gameManagerTsPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Typescripts",
  "JSGameManager.mts"
);
const ballBehaviourTsPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Typescripts",
  "JSBallBehaviour.mts"
);
const ballPhysicMaterialPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Art",
  "Models",
  "Ball.physicMaterial"
);
const courtPrefabPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Scenes",
  "Prefabs",
  "Basketball_Court Variant.prefab"
);
const courtMaterialPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Art",
  "Models",
  "Basketball_court.mat"
);
const courtMaterialMetaPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Art",
  "Models",
  "Basketball_court.mat.meta"
);
const courtTexturePath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Art",
  "Models",
  "12.jpeg"
);
const courtTextureMetaPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Art",
  "Models",
  "12.jpeg.meta"
);
const qualitySettingsPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "ProjectSettings",
  "QualitySettings.asset"
);
const graphicsSettingsPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "ProjectSettings",
  "GraphicsSettings.asset"
);
const playerSettingsPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "ProjectSettings",
  "ProjectSettings.asset"
);
const timeManagerPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "ProjectSettings",
  "TimeManager.asset"
);
const dynamicsManagerPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "ProjectSettings",
  "DynamicsManager.asset"
);
const wechatReferenceDir = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "build-minigame",
  "2_Basketball",
  "minigame"
);

const outDir = parseOutDir(process.argv.slice(2));

for (const requiredPath of [
  scenePath,
  ballPrefabPath,
  gameManagerTsPath,
  ballBehaviourTsPath,
  ballPhysicMaterialPath,
  courtPrefabPath,
  courtMaterialPath,
  courtMaterialMetaPath,
  courtTexturePath,
  courtTextureMetaPath,
  qualitySettingsPath,
  graphicsSettingsPath,
  playerSettingsPath,
  timeManagerPath,
  dynamicsManagerPath,
  wechatReferenceDir,
]) {
  if (!fs.existsSync(requiredPath)) {
    throw new Error(`Puerts reference source missing: ${requiredPath}`);
  }
}

assertSourceEvidence();
fs.mkdirSync(outDir, { recursive: true });

const sceneSource = fs.readFileSync(scenePath, "utf8");
const ballPrefabSource = fs.readFileSync(ballPrefabPath, "utf8");
const gameManagerSource = fs.readFileSync(gameManagerTsPath, "utf8");
const ballPhysicMaterialSource = fs.readFileSync(ballPhysicMaterialPath, "utf8");
const courtPrefabSource = fs.readFileSync(courtPrefabPath, "utf8");
const courtMaterialSource = fs.readFileSync(courtMaterialPath, "utf8");
const courtMaterialMetaSource = fs.readFileSync(courtMaterialMetaPath, "utf8");
const courtTextureMetaSource = fs.readFileSync(courtTextureMetaPath, "utf8");
const qualitySettingsSource = fs.readFileSync(qualitySettingsPath, "utf8");
const graphicsSettingsSource = fs.readFileSync(graphicsSettingsPath, "utf8");
const playerSettingsSource = fs.readFileSync(playerSettingsPath, "utf8");
const timeManagerSource = fs.readFileSync(timeManagerPath, "utf8");
const dynamicsManagerSource = fs.readFileSync(dynamicsManagerPath, "utf8");

const manifest = {
  generatedAt: new Date().toISOString(),
  source: {
    projectName: "Puerts Unity 2_Basketball",
    scenePath: slash(path.relative(root, scenePath)),
    ballPrefabPath: slash(path.relative(root, ballPrefabPath)),
    courtPrefabPath: slash(path.relative(root, courtPrefabPath)),
    courtMaterialPath: slash(path.relative(root, courtMaterialPath)),
    courtTexturePath: slash(path.relative(root, courtTexturePath)),
    gameManagerTsPath: slash(path.relative(root, gameManagerTsPath)),
    ballBehaviourTsPath: slash(path.relative(root, ballBehaviourTsPath)),
  },
  scene: {
    renderSettings: {
      ambientSkyColor: extractColor(sceneSource, "m_AmbientSkyColor"),
      ambientEquatorColor: extractColor(sceneSource, "m_AmbientEquatorColor"),
      ambientGroundColor: extractColor(sceneSource, "m_AmbientGroundColor"),
      ambientIntensity: extractNumber(sceneSource, "m_AmbientIntensity"),
      ambientMode: extractInteger(sceneSource, "m_AmbientMode"),
      skyboxMaterial: createSkyboxMaterialReference(sceneSource),
      sunFileId: extractInlineFileId(sceneSource, "m_Sun"),
    },
    camera: {
      name: "Main Camera",
      position: extractObjectVector(sceneSource, "m_Name: Main Camera", "m_LocalPosition"),
      rotation: extractObjectQuaternion(sceneSource, "m_Name: Main Camera", "m_LocalRotation"),
      eulerHint: extractObjectVector(sceneSource, "m_Name: Main Camera", "m_LocalEulerAnglesHint"),
      clearFlags: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_ClearFlags"),
      clearFlagsName: unityCameraClearFlagsName(extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_ClearFlags")),
      backgroundColor: extractObjectColor(sceneSource, "m_Name: Main Camera", "m_BackGroundColor"),
      projectionMatrixMode: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_projectionMatrixMode"),
      gateFitMode: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_GateFitMode"),
      fovAxisMode: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_FOVAxisMode"),
      sensorSize: extractObjectVector2(sceneSource, "m_Name: Main Camera", "m_SensorSize"),
      lensShift: extractObjectVector2(sceneSource, "m_Name: Main Camera", "m_LensShift"),
      normalizedViewportRect: extractObjectRect(sceneSource, "m_Name: Main Camera", "m_NormalizedViewPortRect"),
      fov: extractObjectNumber(sceneSource, "m_Name: Main Camera", "field of view"),
      nearClipPlane: extractObjectNumber(sceneSource, "m_Name: Main Camera", "near clip plane"),
      farClipPlane: extractObjectNumber(sceneSource, "m_Name: Main Camera", "far clip plane"),
      depth: extractObjectNumber(sceneSource, "m_Name: Main Camera", "m_Depth"),
      renderingPath: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_RenderingPath"),
      targetDisplay: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_TargetDisplay"),
      hdr: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_HDR") === 1,
      allowMsaa: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_AllowMSAA") === 1,
      allowDynamicResolution:
        extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_AllowDynamicResolution") === 1,
      occlusionCulling: extractObjectInteger(sceneSource, "m_Name: Main Camera", "m_OcclusionCulling") === 1,
    },
    directionalLight: {
      name: "Directional Light",
      enabled: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_Enabled") === 1,
      position: extractObjectVector(sceneSource, "m_Name: Directional Light", "m_LocalPosition"),
      rotation: extractObjectQuaternion(sceneSource, "m_Name: Directional Light", "m_LocalRotation"),
      eulerHint: extractObjectVector(sceneSource, "m_Name: Directional Light", "m_LocalEulerAnglesHint"),
      color: extractObjectColor(sceneSource, "m_Name: Directional Light", "m_Color"),
      intensity: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_Intensity"),
      shadowType: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_Type", { after: "m_Shadows:" }),
      shadowResolution: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_Resolution", {
        after: "m_Shadows:",
      }),
      shadowCustomResolution: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_CustomResolution", {
        after: "m_Shadows:",
      }),
      shadowStrength: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_Strength", { after: "m_Shadows:" }),
      shadowBias: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_Bias", { after: "m_Shadows:" }),
      shadowNormalBias: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_NormalBias", {
        after: "m_Shadows:",
      }),
      shadowNearPlane: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_NearPlane", {
        after: "m_Shadows:",
      }),
      cookieSize: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_CookieSize"),
      renderMode: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_RenderMode"),
      lightmapping: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_Lightmapping"),
      areaSize: extractObjectVector2(sceneSource, "m_Name: Directional Light", "m_AreaSize"),
      bounceIntensity: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_BounceIntensity"),
      colorTemperature: extractObjectNumber(sceneSource, "m_Name: Directional Light", "m_ColorTemperature"),
      useColorTemperature: extractObjectInteger(sceneSource, "m_Name: Directional Light", "m_UseColorTemperature") === 1,
    },
    content: {
      name: "Content",
      scale: extractObjectVector(sceneSource, "m_Name: Content", "m_LocalScale"),
    },
    courtAsset: {
      prefabMaterialOverride: extractPrefabMaterialOverride(courtPrefabSource),
      material: extractCourtMaterial(courtMaterialSource, courtMaterialMetaSource),
      textureImporter: extractCourtTextureImporter(courtTextureMetaSource),
      textureFile: {
        path: slash(path.relative(root, courtTexturePath)),
        sha256: sha256(courtTexturePath),
        size: readJpegSize(courtTexturePath),
        unityRuntimeSize: unityNpotRuntimeSize(readJpegSize(courtTexturePath), extractInteger(courtTextureMetaSource, "nPOTScale")),
      },
    },
    ballSpawnPoint: {
      name: "BallSpawnPoint",
      position: { x: 2.95, y: 1.87, z: 0 },
    },
    prescoreTrigger: {
      name: "PrescoreTrigger",
      position: { x: 5.69, y: 3.056, z: 0 },
      size: { x: 0.7, y: 0.1, z: 0.7 },
    },
    scoredTrigger: {
      name: "ScoredTrigger",
      position: { x: 5.69, y: 2.707, z: 0 },
      size: { x: 0.5, y: 0.1, z: 0.5 },
    },
  },
  ball: {
    prefabScale: extractObjectVector(ballPrefabSource, "m_Name: Ball", "m_LocalScale"),
    colliderRadius: extractObjectNumber(ballPrefabSource, "m_Name: Ball", "m_Radius"),
    effectiveRadius: extractObjectNumber(ballPrefabSource, "m_Name: Ball", "m_Radius") * extractObjectVector(ballPrefabSource, "m_Name: Ball", "m_LocalScale").x,
    mass: extractObjectNumber(ballPrefabSource, "m_Name: Ball", "m_Mass"),
    useGravity: extractObjectInteger(ballPrefabSource, "m_Name: Ball", "m_UseGravity") === 1,
    startsKinematicInTs: true,
    startsKinematicInPrefab: extractObjectInteger(ballPrefabSource, "m_Name: Ball", "m_IsKinematic") === 1,
    collisionDetection: extractObjectInteger(ballPrefabSource, "m_Name: Ball", "m_CollisionDetection"),
    meshMaterial: {
      unityDefaultMaterialFileId: extractObjectInlineFileId(ballPrefabSource, "m_Name: Ball", "m_Materials"),
      defaultColor: { r: 1, g: 1, b: 1, a: 1 },
    },
    physicMaterial: {
      friction: extractNumber(ballPhysicMaterialSource, "dynamicFriction"),
      staticFriction: extractNumber(ballPhysicMaterialSource, "staticFriction"),
      bounce: extractNumber(ballPhysicMaterialSource, "bounciness"),
    },
  },
  gameplay: {
    maxPressMs: 1000,
    velocityFormula: {
      expression: "Vector3(1 + 2 * power, 3 + 6 * power, 0)",
      power0: { x: 1, y: 3, z: 0 },
      power1: { x: 3, y: 9, z: 0 },
    },
    respawnDelayMs: 500,
    keepsPreviousShotBalls: !/currentBall[\s\S]*?Destroy|Destroy[\s\S]*?currentBall/.test(gameManagerSource),
    scoreOrder: "PrescoreTrigger -> ScoredTrigger",
    scoreLogText: "\u5f97\u5206",
  },
  projectSettings: {
    quality: extractQualitySettings(qualitySettingsSource),
    graphics: {
      defaultRenderingPath: extractInteger(graphicsSettingsSource, "m_DefaultRenderingPath"),
      defaultMobileRenderingPath: extractInteger(graphicsSettingsSource, "m_DefaultMobileRenderingPath"),
      lightsUseLinearIntensity: extractInteger(graphicsSettingsSource, "m_LightsUseLinearIntensity") === 1,
      lightsUseColorTemperature: extractInteger(graphicsSettingsSource, "m_LightsUseColorTemperature") === 1,
    },
    player: {
      defaultScreenOrientation: extractInteger(playerSettingsSource, "defaultScreenOrientation"),
      defaultScreenWidthWeb: extractInteger(playerSettingsSource, "defaultScreenWidthWeb"),
      defaultScreenHeightWeb: extractInteger(playerSettingsSource, "defaultScreenHeightWeb"),
      activeColorSpace: extractInteger(playerSettingsSource, "m_ActiveColorSpace"),
      webGLPowerPreference: extractInteger(playerSettingsSource, "webGLPowerPreference"),
      webGLMemorySize: extractInteger(playerSettingsSource, "webGLMemorySize"),
      webGLInitialMemorySize: extractInteger(playerSettingsSource, "webGLInitialMemorySize"),
      webGLMaximumMemorySize: extractInteger(playerSettingsSource, "webGLMaximumMemorySize"),
      webGLCompressionFormat: extractInteger(playerSettingsSource, "webGLCompressionFormat"),
    },
    time: {
      fixedTimestep: extractNumber(timeManagerSource, "Fixed Timestep"),
      maximumAllowedTimestep: extractNumber(timeManagerSource, "Maximum Allowed Timestep"),
      timeScale: extractNumber(timeManagerSource, "m_TimeScale"),
    },
    physics: {
      gravity: extractVector(dynamicsManagerSource, "m_Gravity"),
      bounceThreshold: extractNumber(dynamicsManagerSource, "m_BounceThreshold"),
      defaultSolverIterations: extractInteger(dynamicsManagerSource, "m_DefaultSolverIterations"),
      defaultSolverVelocityIterations: extractInteger(dynamicsManagerSource, "m_DefaultSolverVelocityIterations"),
      defaultContactOffset: extractNumber(dynamicsManagerSource, "m_DefaultContactOffset"),
      simulationMode: extractInteger(dynamicsManagerSource, "m_SimulationMode"),
    },
  },
  wechatReference: {
    packagePath: slash(path.relative(root, wechatReferenceDir)),
    files: {
      gameJs: fs.existsSync(path.join(wechatReferenceDir, "game.js")),
      gameJson: fs.existsSync(path.join(wechatReferenceDir, "game.json")),
      puertsRuntime: fs.existsSync(path.join(wechatReferenceDir, "puerts-runtime.js")),
      unityFramework: fs.existsSync(path.join(wechatReferenceDir, "webgl.wasm.framework.unityweb.js")),
      wasmCodeDir: fs.existsSync(path.join(wechatReferenceDir, "wasmcode")),
      dataPackageDir: fs.existsSync(path.join(wechatReferenceDir, "data-package")),
    },
  },
};

const outPath = path.join(outDir, "reference-manifest.json");
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Puerts Basketball reference manifest written: ${outPath}`);

function parseOutDir(args) {
  let out = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--out") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--out requires a value.");
      }
      out = path.resolve(value);
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (out) {
    return out;
  }
  return path.join(root, ".generated-checks", "puerts-reference", "basketball-unity");
}

function assertSourceEvidence() {
  assertSourceContains(scenePath, "m_Name: Main Camera");
  assertSourceContains(scenePath, "m_ClearFlags: 1");
  assertSourceContains(scenePath, "m_SkyboxMaterial: {fileID: 10304, guid: 0000000000000000f000000000000000, type: 0}");
  assertSourceContains(scenePath, "field of view: 60");
  assertSourceContains(scenePath, "m_NormalizedViewPortRect:");
  assertSourceContains(scenePath, "m_HDR: 1");
  assertSourceContains(scenePath, "m_AllowMSAA: 1");
  assertSourceContains(scenePath, "m_OcclusionCulling: 1");
  assertSourceContains(scenePath, "m_LocalPosition: {x: -1.26, y: 10.76, z: -7.29}");
  assertSourceContains(scenePath, "m_LocalEulerAnglesHint: {x: 45.144, y: 48.361, z: 0}");
  assertSourceContains(scenePath, "m_Resolution: -1");
  assertSourceContains(scenePath, "m_Bias: 0.05");
  assertSourceContains(scenePath, "m_NormalBias: 0.4");
  assertSourceContains(scenePath, "m_Name: BallSpawnPoint");
  assertSourceContains(scenePath, "m_LocalPosition: {x: 2.95, y: 1.87, z: 0}");
  assertSourceContains(scenePath, "m_Name: PrescoreTrigger");
  assertSourceContains(scenePath, "m_LocalPosition: {x: 5.69, y: 3.056, z: 0}");
  assertSourceContains(scenePath, "m_Size: {x: 0.7, y: 0.1, z: 0.7}");
  assertSourceContains(scenePath, "m_Name: ScoredTrigger");
  assertSourceContains(scenePath, "m_LocalPosition: {x: 5.69, y: 2.707, z: 0}");
  assertSourceContains(scenePath, "m_Size: {x: 0.5, y: 0.1, z: 0.5}");
  assertEffectiveRadiusEvidence();
  assertSourceContains(ballPrefabPath, "m_Mass: 1");
  assertSourceContains(ballPrefabPath, "m_UseGravity: 1");
  assertSourceContains(ballPrefabPath, "m_CollisionDetection: 3");
  assertSourceContains(ballPhysicMaterialPath, "dynamicFriction: 0.6");
  assertSourceContains(ballPhysicMaterialPath, "staticFriction: 0.6");
  assertSourceContains(ballPhysicMaterialPath, "bounciness: 0.8");
  assertSourceContains(courtPrefabPath, "propertyPath: m_Materials.Array.data[0]");
  assertSourceContains(courtPrefabPath, "objectReference: {fileID: 2100000, guid: a1942fea5ec074c95aaa6bc64d99f7f3, type: 2}");
  assertSourceContains(courtMaterialMetaPath, "guid: a1942fea5ec074c95aaa6bc64d99f7f3");
  assertSourceContains(courtMaterialPath, "m_Name: Basketball_court");
  assertSourceContains(courtMaterialPath, "m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}");
  assertSourceContains(courtMaterialPath, "- _MainTex:");
  assertSourceContains(courtMaterialPath, "m_Texture: {fileID: 2800000, guid: c2946c8be69834d67a595998edaa095c, type: 3}");
  assertSourceContains(courtMaterialPath, "- _Glossiness: 0.5");
  assertSourceContains(courtMaterialPath, "- _Metallic: 0");
  assertSourceContains(courtMaterialPath, "- _Color: {r: 1, g: 1, b: 1, a: 1}");
  assertSourceContains(courtTextureMetaPath, "guid: c2946c8be69834d67a595998edaa095c");
  assertSourceContains(courtTextureMetaPath, "sRGBTexture: 1");
  assertSourceContains(courtTextureMetaPath, "enableMipMap: 1");
  assertSourceContains(gameManagerTsPath, "const expectPressTimeMax = 1000");
  assertSourceContains(
    gameManagerTsPath,
    "rigidbody.velocity = new CS.UnityEngine.Vector3(1 + 2 * power, 3 + 6 * power, 0)"
  );
  assertSourceContains(gameManagerTsPath, "rigidbody.isKinematic = true");
  assertSourceContains(gameManagerTsPath, "setTimeout(()=>");
  assertSourceContains(gameManagerTsPath, "}, 500)");
  assertSourceContains(ballBehaviourTsPath, "PrescoreTrigger");
  assertSourceContains(ballBehaviourTsPath, "ScoredTrigger");
  assertSourceContains(ballBehaviourTsPath, 'console.log("得分")');
  assertSourceContains(qualitySettingsPath, "WebGL: 3");
  assertSourceContains(qualitySettingsPath, "name: High");
  assertSourceContains(graphicsSettingsPath, "m_DefaultRenderingPath: 1");
  assertSourceContains(graphicsSettingsPath, "m_LightsUseLinearIntensity: 0");
  assertSourceContains(graphicsSettingsPath, "m_LightsUseColorTemperature: 0");
  assertSourceContains(playerSettingsPath, "defaultScreenWidthWeb: 960");
  assertSourceContains(timeManagerPath, "Fixed Timestep: 0.02");
  assertSourceContains(dynamicsManagerPath, "m_Gravity: {x: 0, y: -9.81, z: 0}");
}

function assertEffectiveRadiusEvidence() {
  assertSourceContains(
    ballPrefabPath,
    "m_LocalScale: {x: 0.3, y: 0.3, z: 0.3}",
    "effectiveRadius evidence requires Ball prefab scale 0.3"
  );
  assertSourceContains(
    ballPrefabPath,
    "m_Radius: 0.5",
    "effectiveRadius evidence requires sphere collider radius 0.5; 0.3 * 0.5 = 0.15"
  );
}

function assertSourceContains(filePath, expected, context) {
  const source = fs.readFileSync(filePath, "utf8");
  if (!source.includes(expected)) {
    const prefix = context ? `${context}: ` : "";
    throw new Error(`${prefix}Expected ${slash(path.relative(root, filePath))} to contain ${JSON.stringify(expected)}`);
  }
}

function createSkyboxMaterialReference(source) {
  const value = extractProperty(source, "m_SkyboxMaterial");
  const parsed = parseUnityObjectReference(value);
  return {
    ...parsed,
    kind: parsed.guid === "0000000000000000f000000000000000" ? "builtin" : "asset",
    name: parsed.fileId === 10304 && parsed.guid === "0000000000000000f000000000000000" ? "Default-Skybox" : "",
  };
}

function extractPrefabMaterialOverride(source) {
  const match = source.match(/propertyPath:\s*m_Materials\.Array\.data\[0\][\s\S]*?objectReference:\s*([^\n]+)/);
  if (!match) {
    throw new Error("Could not extract Basketball_Court material override.");
  }
  return {
    propertyPath: "m_Materials.Array.data[0]",
    objectReference: parseUnityObjectReference(match[1].trim()),
  };
}

function extractCourtMaterial(materialSource, materialMetaSource) {
  const glossiness = extractMaterialFloat(materialSource, "_Glossiness");
  return {
    name: extractProperty(materialSource, "m_Name"),
    guid: extractProperty(materialMetaSource, "guid"),
    shader: {
      ...parseUnityObjectReference(extractProperty(materialSource, "m_Shader")),
      name: "Standard",
    },
    mainTexture: extractMaterialTexEnv(materialSource, "_MainTex"),
    color: extractMaterialColor(materialSource, "_Color"),
    emissionColor: extractMaterialColor(materialSource, "_EmissionColor"),
    floats: {
      glossiness,
      godotRoughness: 1 - glossiness,
      metallic: extractMaterialFloat(materialSource, "_Metallic"),
      bumpScale: extractMaterialFloat(materialSource, "_BumpScale"),
      cutoff: extractMaterialFloat(materialSource, "_Cutoff"),
      glossMapScale: extractMaterialFloat(materialSource, "_GlossMapScale"),
      glossyReflections: extractMaterialFloat(materialSource, "_GlossyReflections"),
      occlusionStrength: extractMaterialFloat(materialSource, "_OcclusionStrength"),
      smoothnessTextureChannel: extractMaterialFloat(materialSource, "_SmoothnessTextureChannel"),
      specularHighlights: extractMaterialFloat(materialSource, "_SpecularHighlights"),
      mode: extractMaterialFloat(materialSource, "_Mode"),
      zWrite: extractMaterialFloat(materialSource, "_ZWrite"),
    },
  };
}

function extractMaterialTexEnv(source, property) {
  const block = extractListItemBlock(source, property);
  return {
    texture: parseUnityObjectReference(extractProperty(block, "m_Texture")),
    scale: extractVector2(block, "m_Scale"),
    offset: extractVector2(block, "m_Offset"),
  };
}

function extractMaterialFloat(source, property) {
  const escaped = escapeRegExp(property);
  const match = source.match(new RegExp(`(?:^|\\n)\\s*-\\s*${escaped}:\\s*([^\\n]+)`));
  if (!match) {
    throw new Error(`Could not extract material float ${property}.`);
  }
  return Number(match[1].trim());
}

function extractMaterialColor(source, property) {
  const escaped = escapeRegExp(property);
  const match = source.match(new RegExp(`(?:^|\\n)\\s*-\\s*${escaped}:\\s*(\\{[^\\n]+\\})`));
  if (!match) {
    throw new Error(`Could not extract material color ${property}.`);
  }
  return parseColor(match[1].trim());
}

function extractListItemBlock(source, property) {
  const escaped = escapeRegExp(property);
  const match = source.match(new RegExp(`(?:^|\\n)(\\s*)-\\s*${escaped}:\\s*\\n([\\s\\S]*?)(?=\\n\\1-\\s*\\S|\\n--- !u!|$)`));
  if (!match) {
    throw new Error(`Could not extract list item ${property}.`);
  }
  return match[2];
}

function extractCourtTextureImporter(source) {
  const textureSettings = extractObjectNestedBlock(source, "textureSettings");
  const platformSettings = extractObjectNestedBlock(source, "platformSettings");
  return {
    guid: extractProperty(source, "guid"),
    enableMipMap: extractInteger(source, "enableMipMap") === 1,
    sRgbTexture: extractInteger(source, "sRGBTexture") === 1,
    linearTexture: extractInteger(source, "linearTexture") === 1,
    textureType: extractInteger(source, "textureType"),
    textureShape: extractInteger(source, "textureShape"),
    textureFormat: extractInteger(source, "textureFormat"),
    maxTextureSize: extractInteger(source, "maxTextureSize"),
    nPotScale: extractInteger(source, "nPOTScale"),
    compressionQuality: extractInteger(source, "compressionQuality"),
    alphaUsage: extractInteger(source, "alphaUsage"),
    alphaIsTransparency: extractInteger(source, "alphaIsTransparency") === 1,
    applyGammaDecoding: extractInteger(source, "applyGammaDecoding") === 1,
    textureSettings: {
      filterMode: extractInteger(textureSettings, "filterMode"),
      aniso: extractInteger(textureSettings, "aniso"),
      mipBias: extractNumber(textureSettings, "mipBias"),
      wrapU: extractInteger(textureSettings, "wrapU"),
      wrapV: extractInteger(textureSettings, "wrapV"),
      wrapW: extractInteger(textureSettings, "wrapW"),
    },
    defaultPlatform: {
      buildTarget: extractNumberOrString(platformSettings, "buildTarget"),
      maxTextureSize: extractInteger(platformSettings, "maxTextureSize"),
      textureFormat: extractInteger(platformSettings, "textureFormat"),
      textureCompression: extractInteger(platformSettings, "textureCompression"),
      compressionQuality: extractInteger(platformSettings, "compressionQuality"),
      crunchedCompression: extractInteger(platformSettings, "crunchedCompression") === 1,
      overridden: extractInteger(platformSettings, "overridden") === 1,
    },
  };
}

function unityCameraClearFlagsName(value) {
  const names = {
    1: "Skybox",
    2: "SolidColor",
    3: "DepthOnly",
    4: "Nothing",
  };
  return names[value] || `Unknown(${value})`;
}

function extractObjectVector(source, marker, property) {
  return parseVector(extractObjectProperty(source, marker, property));
}

function extractObjectVector2(source, marker, property) {
  return parseVector2(extractObjectProperty(source, marker, property));
}

function extractObjectQuaternion(source, marker, property) {
  return parseQuaternion(extractObjectProperty(source, marker, property));
}

function extractObjectColor(source, marker, property) {
  return parseColor(extractObjectProperty(source, marker, property));
}

function extractObjectNumber(source, marker, property, options = {}) {
  return Number(extractObjectProperty(source, marker, property, options));
}

function extractObjectInteger(source, marker, property, options = {}) {
  return Number.parseInt(extractObjectProperty(source, marker, property, options), 10);
}

function extractObjectInlineFileId(source, marker, property) {
  return extractInlineFileId(extractObjectSection(source, marker), property);
}

function extractObjectRect(source, marker, property) {
  const block = extractObjectNestedBlock(extractObjectSection(source, marker), property);
  return {
    x: extractNumber(block, "x"),
    y: extractNumber(block, "y"),
    width: extractNumber(block, "width"),
    height: extractNumber(block, "height"),
  };
}

function extractObjectProperty(source, marker, property, options = {}) {
  let section = extractObjectSection(source, marker);
  if (options.after) {
    const index = section.indexOf(options.after);
    if (index < 0) {
      throw new Error(`Could not find nested marker ${JSON.stringify(options.after)} after ${JSON.stringify(marker)}.`);
    }
    section = section.slice(index);
  }
  const escaped = escapeRegExp(property);
  const match = section.match(new RegExp(`(?:^|\\n)\\s*${escaped}:\\s*([^\\n]+)`));
  if (!match) {
    throw new Error(`Could not extract ${property} from object marked by ${marker}.`);
  }
  return match[1].trim();
}

function extractObjectNestedBlock(section, property) {
  const escaped = escapeRegExp(property);
  const match = section.match(new RegExp(`(?:^|\\n)(\\s*)${escaped}:\\s*\\n([\\s\\S]*?)(?=\\n\\1\\S[^\\n]*:|\\n--- !u!|$)`));
  if (!match) {
    throw new Error(`Could not extract nested block ${property}.`);
  }
  return match[2];
}

function extractObjectSection(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) {
    throw new Error(`Could not find marker ${JSON.stringify(marker)}.`);
  }
  const objectStart = source.lastIndexOf("--- !u!", markerIndex);
  const nextGameObject = source.indexOf("\n--- !u!1 &", markerIndex + marker.length);
  return source.slice(objectStart < 0 ? markerIndex : objectStart, nextGameObject < 0 ? source.length : nextGameObject);
}

function extractColor(source, property) {
  return parseColor(extractProperty(source, property));
}

function extractVector(source, property) {
  return parseVector(extractProperty(source, property));
}

function extractVector2(source, property) {
  return parseVector2(extractProperty(source, property));
}

function extractNumber(source, property) {
  return Number(extractProperty(source, property));
}

function extractInteger(source, property) {
  return Number.parseInt(extractProperty(source, property), 10);
}

function extractInlineFileId(source, property) {
  const value = extractProperty(source, property);
  return parseUnityObjectReference(value).fileId;
}

function extractProperty(source, property) {
  const escaped = escapeRegExp(property);
  const match = source.match(new RegExp(`(?:^|\\n)\\s*${escaped}:\\s*([^\\n]+)`));
  if (!match) {
    throw new Error(`Could not extract ${property}.`);
  }
  return match[1].trim();
}

function parseVector(value) {
  const parsed = parseInlineObject(value);
  return { x: parsed.x, y: parsed.y, z: parsed.z };
}

function parseVector2(value) {
  const parsed = parseInlineObject(value);
  return { x: parsed.x, y: parsed.y };
}

function parseQuaternion(value) {
  const parsed = parseInlineObject(value);
  return { x: parsed.x, y: parsed.y, z: parsed.z, w: parsed.w };
}

function parseColor(value) {
  const parsed = parseInlineObject(value);
  return { r: parsed.r, g: parsed.g, b: parsed.b, a: parsed.a };
}

function parseInlineObject(value) {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    throw new Error(`Expected inline object, got ${JSON.stringify(value)}.`);
  }
  const result = {};
  for (const part of trimmed.slice(1, -1).split(",")) {
    const [rawKey, rawValue] = part.split(":").map(item => item.trim());
    result[rawKey] = Number(rawValue);
  }
  return result;
}

function parseUnityObjectReference(value) {
  const parsed = parseInlineObjectFields(value);
  if (parsed.fileID === undefined) {
    throw new Error(`Could not parse Unity object reference: ${value}`);
  }
  return {
    fileId: Number.parseInt(parsed.fileID, 10),
    guid: parsed.guid,
    type: parsed.type === undefined ? undefined : Number.parseInt(parsed.type, 10),
  };
}

function parseInlineObjectFields(value) {
  const trimmed = value.trim().replace(/^-\s*/, "");
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    throw new Error(`Expected inline object, got ${JSON.stringify(value)}.`);
  }
  const result = {};
  for (const part of trimmed.slice(1, -1).split(",")) {
    const [rawKey, ...rawValueParts] = part.split(":");
    if (!rawKey || rawValueParts.length === 0) {
      throw new Error(`Could not parse inline object field: ${part}`);
    }
    result[rawKey.trim()] = rawValueParts.join(":").trim();
  }
  return result;
}

function extractQualitySettings(source) {
  return {
    currentQuality: extractInteger(source, "m_CurrentQuality"),
    profiles: extractQualityProfiles(source),
    perPlatformDefaultQuality: extractPerPlatformDefaultQuality(source),
  };
}

function extractQualityProfiles(source) {
  const listStart = source.indexOf("m_QualitySettings:");
  const platformStart = source.indexOf("m_PerPlatformDefaultQuality:");
  if (listStart < 0 || platformStart < 0 || platformStart <= listStart) {
    throw new Error("Could not find QualitySettings profile list.");
  }
  const list = source.slice(listStart, platformStart);
  return list.split(/\n\s*-\s+serializedVersion:\s+\d+/).slice(1).map(chunk => ({
    name: extractNumberOrString(chunk, "name"),
    pixelLightCount: extractInteger(chunk, "pixelLightCount"),
    shadows: extractInteger(chunk, "shadows"),
    shadowResolution: extractInteger(chunk, "shadowResolution"),
    shadowProjection: extractInteger(chunk, "shadowProjection"),
    shadowCascades: extractInteger(chunk, "shadowCascades"),
    shadowDistance: extractNumber(chunk, "shadowDistance"),
    antiAliasing: extractInteger(chunk, "antiAliasing"),
  }));
}

function extractPerPlatformDefaultQuality(source) {
  const block = extractObjectNestedBlock(source, "m_PerPlatformDefaultQuality");
  const result = {};
  for (const line of block.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:]+):\s*(-?\d+)\s*$/);
    if (match) {
      result[match[1].trim()] = Number.parseInt(match[2], 10);
    }
  }
  return result;
}

function extractNumberOrString(source, property) {
  const value = extractProperty(source, property);
  const numberValue = Number(value);
  return Number.isNaN(numberValue) ? value : numberValue;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function readJpegSize(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error(`Expected JPEG file: ${filePath}`);
  }
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        width: buffer.readUInt16BE(offset + 7),
        height: buffer.readUInt16BE(offset + 5),
      };
    }
    offset += 2 + length;
  }
  throw new Error(`Could not read JPEG dimensions: ${filePath}`);
}

function unityNpotRuntimeSize(size, nPotScale) {
  if (nPotScale === 0) {
    return size;
  }
  return {
    width: unityNpotDimension(size.width, nPotScale),
    height: unityNpotDimension(size.height, nPotScale),
  };
}

function unityNpotDimension(value, nPotScale) {
  const lower = 2 ** Math.floor(Math.log2(value));
  const upper = 2 ** Math.ceil(Math.log2(value));
  if (nPotScale === 2) {
    return upper;
  }
  if (nPotScale === 3) {
    return lower;
  }
  return Math.abs(value - lower) <= Math.abs(upper - value) ? lower : upper;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slash(value) {
  return String(value).replace(/\\/g, "/");
}
