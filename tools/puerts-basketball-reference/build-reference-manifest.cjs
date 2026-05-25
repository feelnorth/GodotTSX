#!/usr/bin/env node
"use strict";

const fs = require("fs");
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
  wechatReferenceDir,
]) {
  if (!fs.existsSync(requiredPath)) {
    throw new Error(`Puerts reference source missing: ${requiredPath}`);
  }
}

assertSourceEvidence();
fs.mkdirSync(outDir, { recursive: true });

const manifest = {
  generatedAt: new Date().toISOString(),
  source: {
    projectName: "Puerts Unity 2_Basketball",
    scenePath: slash(path.relative(root, scenePath)),
    ballPrefabPath: slash(path.relative(root, ballPrefabPath)),
    gameManagerTsPath: slash(path.relative(root, gameManagerTsPath)),
    ballBehaviourTsPath: slash(path.relative(root, ballBehaviourTsPath)),
  },
  scene: {
    camera: {
      name: "Main Camera",
      position: { x: -1.26, y: 10.76, z: -7.29 },
      eulerHint: { x: 45.144, y: 48.361, z: 0 },
      fov: 60,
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
    prefabScale: { x: 0.3, y: 0.3, z: 0.3 },
    colliderRadius: 0.5,
    effectiveRadius: 0.15,
    mass: 1,
    useGravity: true,
    startsKinematicInTs: true,
    collisionDetection: 3,
    physicMaterial: {
      friction: 0.6,
      bounce: 0.8,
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
    scoreOrder: "PrescoreTrigger -> ScoredTrigger",
    scoreLogText: "\u5f97\u5206",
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
  assertSourceContains(scenePath, "field of view: 60");
  assertSourceContains(scenePath, "m_LocalPosition: {x: -1.26, y: 10.76, z: -7.29}");
  assertSourceContains(scenePath, "m_LocalEulerAnglesHint: {x: 45.144, y: 48.361, z: 0}");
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

function slash(value) {
  return String(value).replace(/\\/g, "/");
}
