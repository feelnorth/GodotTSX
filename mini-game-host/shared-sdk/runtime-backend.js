"use strict";

const FORBIDDEN_NATIVE_ENGINE_PATTERNS = [
  /quickjs/i,
  /quickjs-ng/i,
  /libqjs/i,
  /v8_context_snapshot/i,
  /libv8/i,
  /javascriptcore/i,
  /jsbradge_runtime\.(dll|so|dylib|a)$/i,
];

function createMiniGameRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const bundleName = String(options && options.bundleName ? options.bundleName : "");
  if (platform !== "wechat" && platform !== "douyin") {
    throw new Error(`unsupported_minigame_platform:${platform}`);
  }
  if (!bundleName) {
    throw new Error("bundleName is required");
  }
  return {
    id: platform === "wechat" ? "wechat-minigame" : "douyin-minigame",
    kind: "minigame-host",
    engine: platform === "wechat" ? "wechat-jsvm" : "douyin-jsvm",
    backend: {
      id: platform === "wechat" ? "wechat-minigame" : "douyin-minigame",
      kind: "minigame-host",
      engine: platform === "wechat" ? "wechat-jsvm" : "douyin-jsvm",
    },
    bundleName,
    embeddedJsEngineIncluded: false,
    runtimeContract: "jsbradge-jsenv-v1",
  };
}

function createNativeRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const requestedEngine = String(options && options.engine ? options.engine : "quickjs-ng");
  if (!/^(editor|windows|android|ios|macos)$/.test(platform)) {
    throw new Error(`unsupported_native_platform:${platform}`);
  }
  const matrix = createNativeRuntimeCapabilityMatrix();
  const availableByPlatform = {
    editor: Object.values(matrix.editor).map(entry => entry.engine),
    windows: Object.values(matrix.windows).map(entry => entry.engine),
    android: Object.values(matrix.android).map(entry => entry.engine),
    ios: Object.values(matrix.ios).map(entry => entry.engine),
    macos: Object.values(matrix.macos).map(entry => entry.engine),
  };
  const availableEngines = availableByPlatform[platform];
  if (!availableEngines.includes(requestedEngine)) {
    throw new Error(`unsupported_native_engine:${platform}:${requestedEngine}`);
  }
  const capability = Object.values(matrix[platform]).find(entry => entry.engine === requestedEngine);
  if (!capability || capability.implemented !== true) {
    throw createNativeBackendSelectionError("native_engine_not_implemented", platform, requestedEngine, availableEngines, capability);
  }
  return {
    id: `${platform}-${requestedEngine}`,
    platform,
    kind: "native-embedded",
    engine: requestedEngine,
    requestedEngine,
    availableEngines,
    embeddedJsEngineIncluded: requestedEngine !== "nodejs",
    runtimeContract: "jsbradge-jsenv-v1",
    commercialSelectable: capability.commercialSelectable,
    artifactKind: capability.artifactKind,
    buildGate: capability.buildGate,
    dependencyStatus: capability.dependencyStatus,
    targetEvidenceRequired: capability.targetEvidenceRequired,
    targetEvidenceClosed: capability.targetEvidenceClosed,
    targetEvidenceGate: capability.targetEvidenceGate,
    targetEvidenceStatus: capability.targetEvidenceStatus,
    selectionPolicy: capability.selectionPolicy,
    fallbackAllowed: capability.fallbackAllowed,
    fallbackApplied: false,
  };
}

function createNativeRuntimeCapabilityMatrix() {
  const dependencyStatuses = readNativeRuntimeDependencyStatuses();
  const targetEvidenceStatuses = readNativeRuntimeTargetEvidenceStatuses();
  return {
    editor: {
      quickjsNg: nativeCapability("editor", "quickjs-ng", true, "gdextension-dynamic-library", "test:godot-editor-commercial-runtime", "", dependencyStatuses, targetEvidenceStatuses),
      nodejs: nativeCapability("editor", "nodejs", false, "external-dev-process", "test:node-dev-backend-contract", "planned-dev-only", dependencyStatuses, targetEvidenceStatuses),
    },
    windows: {
      quickjsNg: nativeCapability("windows", "quickjs-ng", true, "gdextension-dynamic-library", "test:godot-windows-embedded-export", "", dependencyStatuses, targetEvidenceStatuses),
      v8: nativeCapability("windows", "v8", true, "gdextension-dynamic-library", "test:native-v8-runtime", "", dependencyStatuses, targetEvidenceStatuses),
    },
    android: {
      quickjsNg: nativeCapability("android", "quickjs-ng", true, "gdextension-shared-object", "test:godot-android-embedded-export", "", dependencyStatuses, targetEvidenceStatuses),
      v8: nativeCapability("android", "v8", true, "gdextension-shared-object", "test:native-v8-runtime", "", dependencyStatuses, targetEvidenceStatuses),
    },
    ios: {
      quickjsNg: nativeCapability("ios", "quickjs-ng", true, "gdextension-static-or-framework-library", "test:godot-ios-embedded-export", "", dependencyStatuses, targetEvidenceStatuses),
      javascriptCore: nativeCapability("ios", "javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime", "", dependencyStatuses, targetEvidenceStatuses),
    },
    macos: {
      quickjsNg: nativeCapability("macos", "quickjs-ng", true, "gdextension-dynamic-library", "test:godot-macos-embedded-export", "", dependencyStatuses, targetEvidenceStatuses),
      javascriptCore: nativeCapability("macos", "javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime", "", dependencyStatuses, targetEvidenceStatuses),
    },
  };
}

function nativeCapability(platform, engine, implemented, artifactKind, buildGate, status, dependencyStatuses, targetEvidenceStatuses) {
  const dependencyStatus = dependencyStatuses[engine] || "missing";
  const targetEvidence = targetEvidenceFor(platform, engine, targetEvidenceStatuses);
  const targetEvidenceReady = targetEvidence.required !== true || targetEvidence.closed === true;
  return {
    engine,
    implemented,
    status: status || (implemented ? "implemented" : "not-implemented"),
    commercialSelectable: implemented === true && dependencyStatus === "present" && targetEvidenceReady,
    artifactKind,
    buildGate,
    dependencyProbe: "native-runtime-backend-dependencies",
    dependencyGate: "test:native-runtime-backend-dependencies",
    dependencyStatus,
    targetEvidenceRequired: targetEvidence.required,
    targetEvidenceClosed: targetEvidence.closed,
    targetEvidenceGate: targetEvidence.gate,
    targetEvidenceStatus: targetEvidence.status,
    selectionPolicy: "no-fallback",
    fallbackAllowed: false,
  };
}

function targetEvidenceFor(platform, engine, targetEvidenceStatuses) {
  if ((platform === "windows" || platform === "android") && engine === "v8") {
    return targetEvidenceStatus("test:native-v8-target-evidence", targetEvidenceStatuses.v8 && targetEvidenceStatuses.v8[platform]);
  }
  if ((platform === "ios" || platform === "macos") && engine === "javascriptcore") {
    return targetEvidenceStatus("test:native-jsc-target-evidence", targetEvidenceStatuses.javascriptcore && targetEvidenceStatuses.javascriptcore[platform]);
  }
  if ((platform === "ios" || platform === "macos") && engine === "quickjs-ng") {
    return targetEvidenceStatus("test:native-target-platform-evidence", targetEvidenceStatuses.nativeTarget && targetEvidenceStatuses.nativeTarget[platform]);
  }
  return {
    required: false,
    closed: true,
    gate: "",
    status: "not-required",
  };
}

function targetEvidenceStatus(gate, closed) {
  return {
    required: true,
    closed: closed === true,
    gate,
    status: closed === true ? "closed" : "pending-target-evidence",
  };
}

function readNativeRuntimeDependencyStatuses() {
  const fallback = {
    "quickjs-ng": "present",
    v8: "missing",
    javascriptcore: "missing",
    nodejs: "missing",
  };
  if (!isNodeCommonJsRuntime()) {
    return fallback;
  }
  try {
    const fs = requireNodeBuiltin("fs");
    const path = requireNodeBuiltin("path");
    const reportPath = path.resolve(
      __dirname,
      "..",
      "..",
      ".generated-checks",
      "native-runtime-backend-dependencies",
      "native-runtime-backend-dependencies.json",
    );
    if (!fs.existsSync(reportPath)) {
      return fallback;
    }
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    return {
      ...fallback,
      "quickjs-ng": dependencyStatusFromReport(report, "quickjs-ng", fallback["quickjs-ng"]),
      v8: dependencyStatusFromReport(report, "v8", fallback.v8),
      javascriptcore: dependencyStatusFromReport(report, "javascriptcore", fallback.javascriptcore),
    };
  } catch {
    return fallback;
  }
}

function readNativeRuntimeTargetEvidenceStatuses() {
  const fallback = {
    v8: {
      windows: false,
      android: false,
    },
    javascriptcore: {
      ios: false,
      macos: false,
    },
    nativeTarget: {
      ios: false,
      macos: false,
    },
  };
  if (!isNodeCommonJsRuntime()) {
    return fallback;
  }
  try {
    const fs = requireNodeBuiltin("fs");
    const path = requireNodeBuiltin("path");
    const checksRoot = path.resolve(__dirname, "..", "..", ".generated-checks");
    const v8Report = readJsonIfExists(fs, path.join(checksRoot, "native-v8-target-evidence", "native-v8-target-evidence-report.json"));
    const jscReport = readJsonIfExists(fs, path.join(checksRoot, "native-jsc-target-evidence", "native-jsc-target-evidence-report.json"));
    const nativeTargetReport = readJsonIfExists(fs, path.join(checksRoot, "native-target-platform-evidence", "native-target-platform-evidence-report.json"));
    return {
      v8: {
        windows: platformEvidenceClosed(v8Report, "windows"),
        android: platformEvidenceClosed(v8Report, "android"),
      },
      javascriptcore: {
        ios: platformEvidenceClosed(jscReport, "ios"),
        macos: platformEvidenceClosed(jscReport, "macos"),
      },
      nativeTarget: {
        ios: platformEvidenceClosed(nativeTargetReport, "ios"),
        macos: platformEvidenceClosed(nativeTargetReport, "macos"),
      },
    };
  } catch {
    return fallback;
  }
}

function readJsonIfExists(fs, filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function platformEvidenceClosed(report, platform) {
  return report && report.platforms && report.platforms[platform] && report.platforms[platform].closed === true;
}

function isNodeCommonJsRuntime() {
  return (
    typeof process === "object" &&
    process !== null &&
    process.versions &&
    typeof process.versions.node === "string" &&
    typeof module === "object" &&
    module !== null &&
    typeof module.require === "function" &&
    typeof __dirname === "string"
  );
}

function requireNodeBuiltin(name) {
  const protocol = "node" + ":";
  return module.require(protocol + name);
}

function dependencyStatusFromReport(report, engine, fallback) {
  const status = report && report.engines && report.engines[engine] && report.engines[engine].dependencyStatus;
  return status === "present" ? "present" : fallback;
}

function createNativeBackendSelectionError(code, platform, engine, availableEngines, capability) {
  const error = new Error(`${code}:${platform}:${engine}`);
  error.code = code;
  error.platform = platform;
  error.engine = engine;
  error.availableEngines = availableEngines.slice();
  error.selectionPolicy = "no-fallback";
  error.fallbackAllowed = false;
  error.fallbackApplied = false;
  if (capability) {
    error.status = capability.status;
    error.commercialSelectable = capability.commercialSelectable;
    error.artifactKind = capability.artifactKind;
    error.buildGate = capability.buildGate;
    error.dependencyProbe = capability.dependencyProbe;
    error.dependencyGate = capability.dependencyGate;
    error.dependencyStatus = capability.dependencyStatus;
  }
  return error;
}

function assertNoEmbeddedJsEngineArtifacts(files) {
  for (const file of files) {
    for (const pattern of FORBIDDEN_NATIVE_ENGINE_PATTERNS) {
      if (pattern.test(file)) {
        throw new Error(`embedded_js_engine_artifact_forbidden:${file}`);
      }
    }
  }
}

module.exports = {
  createMiniGameRuntimeBackendManifest,
  createNativeRuntimeBackendManifest,
  createNativeRuntimeCapabilityMatrix,
  assertNoEmbeddedJsEngineArtifacts,
};
