#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const args = parseArgs(process.argv.slice(2));
const referencePath = args.reference || path.join(
  root,
  ".generated-checks",
  "puerts-reference",
  "basketball-unity",
  "reference-manifest.json",
);
const outPath = args.out || path.join(
  root,
  "godot-js-bridge-demo",
  "assets",
  "basketball",
  "render_profiles",
  "unity_basketball_render_profile.json",
);

if (!fs.existsSync(referencePath)) {
  throw new Error(`Unity reference manifest does not exist: ${referencePath}`);
}

const reference = JSON.parse(fs.readFileSync(referencePath, "utf8"));
const scene = requiredDictionary(reference.scene, "scene");
const source = requiredDictionary(reference.source, "source");
const camera = requiredDictionary(scene.camera, "scene.camera");
const directionalLight = requiredDictionary(scene.directionalLight, "scene.directionalLight");
const renderSettings = requiredDictionary(scene.renderSettings, "scene.renderSettings");
const courtAsset = requiredDictionary(scene.courtAsset, "scene.courtAsset");
const courtMaterial = requiredDictionary(courtAsset.material, "scene.courtAsset.material");
const textureFile = requiredDictionary(courtAsset.textureFile, "scene.courtAsset.textureFile");
const playerSettings = requiredDictionary(
  requiredDictionary(reference.projectSettings, "projectSettings").player,
  "projectSettings.player",
);

const profile = {
  kind: "unity-to-godot-render-profile",
  source: {
    referenceProject: source.projectName,
    scene: source.projectName,
    scenePath: source.scenePath,
    materialPath: source.courtMaterialPath,
    texturePath: source.courtTexturePath,
    engine: "Unity Built-in",
    colorSpace: unityColorSpaceName(playerSettings.activeColorSpace),
  },
  target: {
    projectPath: "godot-js-bridge-demo",
    engine: "Godot 4 GL Compatibility",
  },
  project: {
    rendering: {
      msaa3d: {
        godotSetting: "rendering/anti_aliasing/quality/msaa_3d",
        value: 3,
        reason: "Unity editor reference uses MSAA and the Godot frame probe is closest with Viewport.MSAA_8X.",
      },
    },
  },
  camera: {
    position: vector3Array(camera.position, "scene.camera.position"),
    rotation: quaternionArray(camera.rotation, "scene.camera.rotation"),
    eulerHint: vector3Array(camera.eulerHint, "scene.camera.eulerHint"),
    clearFlags: camera.clearFlagsName,
    backgroundColor: colorArray(camera.backgroundColor, "scene.camera.backgroundColor"),
    fov: requiredNumber(camera.fov, "scene.camera.fov"),
    nearClipPlane: requiredNumber(camera.nearClipPlane, "scene.camera.nearClipPlane"),
    farClipPlane: requiredNumber(camera.farClipPlane, "scene.camera.farClipPlane"),
    allowMsaa: camera.allowMsaa === true,
  },
  environment: {
    skyboxMaterial: renderSettings.skyboxMaterial,
    ambientMode: requiredNumber(renderSettings.ambientMode, "scene.renderSettings.ambientMode"),
    ambientIntensity: requiredNumber(renderSettings.ambientIntensity, "scene.renderSettings.ambientIntensity"),
    ambientSkyColor: colorArray(renderSettings.ambientSkyColor, "scene.renderSettings.ambientSkyColor"),
    ambientEquatorColor: colorArray(renderSettings.ambientEquatorColor, "scene.renderSettings.ambientEquatorColor"),
    ambientGroundColor: colorArray(renderSettings.ambientGroundColor, "scene.renderSettings.ambientGroundColor"),
    backgroundColor: [0.411765, 0.384314, 0.360784, 1],
    ambientProbeFloorColor: [0.118220739, 0.190076739, 0.340963334, 1],
    ambientSource: "UnityAmbientProbeFloorApproximation",
  },
  court: {
    material: {
      name: courtMaterial.name,
      guid: courtMaterial.guid,
      sourceUnityShader: courtMaterial.shader,
      sourceUnityColor: colorArray(courtMaterial.color, "scene.courtAsset.material.color"),
      sourceTextureGuid: requiredDictionary(courtMaterial.mainTexture, "scene.courtAsset.material.mainTexture").texture.guid,
      sourceTextureSha256: textureFile.sha256,
      sourceTextureSize: textureFile.size,
      sourceUnityRuntimeTextureSize: textureFile.unityRuntimeSize,
      texture: "res://assets/basketball/models/12_unity_runtime.png",
      godotAlbedoColor: [1.045, 1.205, 1.43, 1],
      sourceUnityRoughness: requiredNumber(courtMaterial.floats.godotRoughness, "scene.courtAsset.material.floats.godotRoughness"),
      sourceUnityMetallic: requiredNumber(courtMaterial.floats.metallic, "scene.courtAsset.material.floats.metallic"),
      diffuseMode: 1,
      roughness: 0.65,
      metallic: 0.025,
      metallicSpecular: 0.7,
      compensationRule: "unity-built-in-gamma-standard-texture-v1",
    },
  },
  importedMaterials: {
    untexturedGodotAlbedoScale: [0.8645, 0.8645, 0.836, 1],
    compensationRule: "unity-built-in-gamma-standard-untextured-material-v1",
  },
  directionalLight: {
    enabled: directionalLight.enabled === true,
    position: vector3Array(directionalLight.position, "scene.directionalLight.position"),
    sourceUnityQuaternion: quaternionArray(directionalLight.rotation, "scene.directionalLight.rotation"),
    eulerHint: vector3Array(directionalLight.eulerHint, "scene.directionalLight.eulerHint"),
    color: colorArray(directionalLight.color, "scene.directionalLight.color"),
    energy: requiredNumber(directionalLight.intensity, "scene.directionalLight.intensity"),
    shadowType: requiredNumber(directionalLight.shadowType, "scene.directionalLight.shadowType"),
    shadowBias: requiredNumber(directionalLight.shadowBias, "scene.directionalLight.shadowBias"),
    shadowNormalBias: requiredNumber(directionalLight.shadowNormalBias, "scene.directionalLight.shadowNormalBias"),
    shadowNearPlane: requiredNumber(directionalLight.shadowNearPlane, "scene.directionalLight.shadowNearPlane"),
    shadowBlur: 0.25,
    shadowOpacity: 0.83,
    lightAngularDistance: 0.8,
    directionalShadowMaxDistance: 65,
    compensationRule: "unity-soft-shadow-probe-v1",
  },
  calibration: {
    rules: [
      {
        id: "unity-built-in-gamma-standard-texture-v1",
        source: "Unity .mat uses Built-in Standard shader in Gamma color space; Godot StandardMaterial3D is calibrated from the current editor-frame probe.",
      },
      {
        id: "unity-built-in-gamma-standard-untextured-material-v1",
        source: "Unity FBX Standard materials render less blue in the current Built-in/Gamma reference frame than Godot imported StandardMaterial3D.",
      },
      {
        id: "unity-soft-shadow-probe-v1",
        source: "Directional shadow softness is calibrated from the Unity reference frame and Godot shadow sweep.",
      },
      {
        id: "unity-editor-msaa-probe-v1",
        source: "Godot Viewport.MSAA_8X is the closest current match for the Unity editor reference frame.",
      },
    ],
  },
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(profile, null, 2)}\n`, "utf8");
console.log(`Unity-to-Godot render profile written: ${outPath}`);

function parseArgs(rawArgs) {
  const parsed = {};
  for (let index = 0; index < rawArgs.length; index += 1) {
    const arg = rawArgs[index];
    if (arg === "--reference" || arg === "--out") {
      const value = rawArgs[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      parsed[arg.slice(2)] = path.resolve(value);
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}

function unityColorSpaceName(value) {
  return Number(value) === 0 ? "Gamma" : "Linear";
}

function requiredDictionary(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Expected ${name} to be an object.`);
  }
  return value;
}

function requiredNumber(value, name) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error(`Expected ${name} to be a number.`);
  }
  return value;
}

function vector3Array(value, name) {
  const vector = requiredDictionary(value, name);
  return [
    requiredNumber(vector.x, `${name}.x`),
    requiredNumber(vector.y, `${name}.y`),
    requiredNumber(vector.z, `${name}.z`),
  ];
}

function quaternionArray(value, name) {
  const quaternion = requiredDictionary(value, name);
  return [
    requiredNumber(quaternion.x, `${name}.x`),
    requiredNumber(quaternion.y, `${name}.y`),
    requiredNumber(quaternion.z, `${name}.z`),
    requiredNumber(quaternion.w, `${name}.w`),
  ];
}

function colorArray(value, name) {
  const color = requiredDictionary(value, name);
  return [
    requiredNumber(color.r, `${name}.r`),
    requiredNumber(color.g, `${name}.g`),
    requiredNumber(color.b, `${name}.b`),
    requiredNumber(color.a, `${name}.a`),
  ];
}
