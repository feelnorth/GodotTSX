"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createTsDispatchSmokeContract } = require("../../tools/runtime-evidence-contract/ts-dispatch-smoke-contract.cjs");
const { createTypedBindingSmokeContract } = require("../../tools/runtime-evidence-contract/typed-binding-smoke-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const sampleConfigPath = path.join(root, "godot-js-bridge-demo", "jsbradge.minigame.json");
const sampleProjectConfig = Object.freeze(JSON.parse(fs.readFileSync(sampleConfigPath, "utf8")));
const sampleCommercialProbe = Object.freeze(sampleProjectConfig.commercialProbe);
const sampleProject = Object.freeze({
  id: sampleProjectConfig.projectId,
  configSha256: crypto.createHash("sha256").update(fs.readFileSync(sampleConfigPath)).digest("hex"),
  mainScene: sampleProjectConfig.mainScene,
});
const sampleTsSmokeContract = createTsDispatchSmokeContract(sampleCommercialProbe);
const sampleTypedSmokeContract = createTypedBindingSmokeContract(sampleCommercialProbe);

function explicitSampleProjectEnv(baseEnv = process.env) {
  return {
    ...baseEnv,
    JSBRADGE_MINIGAME_CONFIG: sampleConfigPath,
  };
}

function writeExplicitProjectConfig(projectRoot, overrides = {}) {
  const configPath = path.join(projectRoot, "jsbradge.minigame.json");
  fs.mkdirSync(projectRoot, { recursive: true });
  const config = {
    ...sampleProjectConfig,
    projectId: overrides.projectId || "native-evidence-fixture-project",
    projectName: overrides.projectName || "native-evidence-fixture-project",
    displayName: overrides.displayName || "Native evidence fixture project",
    mainScene: overrides.mainScene || sampleProjectConfig.mainScene,
    commercialProbe: {
      ...sampleCommercialProbe,
      ...(overrides.commercialProbe || {}),
    },
  };
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}

function explicitProjectEnv(projectRoot, baseEnv = process.env, overrides = {}) {
  const env = explicitSampleProjectEnv(baseEnv);
  env.JSBRADGE_MINIGAME_CONFIG = writeExplicitProjectConfig(projectRoot, overrides);
  delete env.JSBRADGE_GODOT_PROJECT_PATH;
  return env;
}

function createExplicitProjectFixture(projectRoot, baseEnv = process.env, overrides = {}) {
  const env = explicitProjectEnv(projectRoot, baseEnv, overrides);
  const configPath = env.JSBRADGE_MINIGAME_CONFIG;
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  return Object.freeze({
    env,
    configPath,
    projectRoot: path.resolve(projectRoot),
    project: Object.freeze({
      id: config.projectId,
      configSha256: crypto.createHash("sha256").update(fs.readFileSync(configPath)).digest("hex"),
      mainScene: config.mainScene,
    }),
    commercialProbe: Object.freeze({ ...config.commercialProbe }),
  });
}

module.exports = {
  createExplicitProjectFixture,
  explicitSampleProjectEnv,
  explicitProjectEnv,
  sampleCommercialProbe,
  sampleConfigPath,
  sampleProject,
  sampleTsSmokeContract,
  sampleTypedSmokeContract,
  writeExplicitProjectConfig,
};
