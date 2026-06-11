export type JsRuntimeBackendKind = "native-embedded" | "minigame-host" | "node-dev";

export type JsRuntimeEngine =
  | "quickjs"
  | "quickjs-ng"
  | "v8"
  | "javascriptcore"
  | "wechat-jsvm"
  | "douyin-jsvm"
  | "nodejs";

export type JsBundleModuleFormat = "commonjs" | "esm";

const jsRuntimeBackendKinds = ["native-embedded", "minigame-host", "node-dev"] as const;
const jsRuntimeEngines = [
  "quickjs",
  "quickjs-ng",
  "v8",
  "javascriptcore",
  "wechat-jsvm",
  "douyin-jsvm",
  "nodejs",
] as const;
const jsBundleModuleFormats = ["commonjs", "esm"] as const;

const jsRuntimeBackendKindSet = new Set<string>(jsRuntimeBackendKinds);
const jsRuntimeEngineSet = new Set<string>(jsRuntimeEngines);
const jsBundleModuleFormatSet = new Set<string>(jsBundleModuleFormats);

export interface JsRuntimeBackendDescriptor {
  readonly id: string;
  readonly kind: JsRuntimeBackendKind;
  readonly engine: JsRuntimeEngine;
}

export interface JsRuntimeBackendCapabilityDescriptor {
  readonly engine: JsRuntimeEngine;
  readonly implemented: boolean;
  readonly commercialSelectable: boolean;
  readonly selectionPolicy: "default-native-commercial" | "no-fallback";
  readonly fallbackAllowed: boolean;
  readonly dependencyProbe: "native-runtime-backend-dependencies";
  readonly dependencyGate: "test:native-runtime-backend-dependencies";
  readonly dependencyStatus: "present" | "missing";
  readonly defaultEngine?: boolean;
  readonly reason?: string;
}

export interface JsBundleManifest {
  readonly name: string;
  readonly entry: string;
  readonly factory: "createGodotJsBehaviourHost";
  readonly moduleFormat: JsBundleModuleFormat;
  readonly resources: readonly string[];
  readonly sourceMap: boolean;
  readonly runtimeContract: "jsbradge-jsenv-v1";
  readonly supportedBackends: readonly JsRuntimeEngine[];
  readonly businessLogicOwner: "typescript";
}

export interface RuntimeLogEntry {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly event: string;
  readonly detail?: unknown;
  readonly timestamp?: number;
}

export interface JsRuntimeSnapshot {
  readonly backend: JsRuntimeBackendDescriptor;
  readonly initialized: boolean;
  readonly bundleName: string;
  readonly instanceCount: number;
  readonly recentLogs: readonly RuntimeLogEntry[];
}

export interface CreateJsBundleManifestInput {
  readonly name: string;
  readonly entry: string;
  readonly factory: string;
  readonly moduleFormat: JsBundleModuleFormat;
  readonly resources: readonly string[];
  readonly sourceMap: boolean;
  readonly runtimeContract: string;
  readonly supportedBackends: readonly JsRuntimeEngine[];
  readonly businessLogicOwner: string;
}

export function createJsBundleManifest(input: CreateJsBundleManifestInput): JsBundleManifest {
  const manifest = input as Partial<JsBundleManifest>;
  const errors = validateJsBundleManifest(manifest);
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
  return {
    name: input.name,
    entry: input.entry,
    factory: input.factory as "createGodotJsBehaviourHost",
    moduleFormat: input.moduleFormat,
    resources: [...input.resources],
    sourceMap: input.sourceMap,
    runtimeContract: input.runtimeContract as "jsbradge-jsenv-v1",
    supportedBackends: [...input.supportedBackends],
    businessLogicOwner: input.businessLogicOwner as "typescript",
  };
}

export function validateJsBundleManifest(value: unknown): string[] {
  const errors: string[] = [];
  const manifest = value as Partial<JsBundleManifest>;
  if (!manifest || typeof manifest !== "object") return ["manifest must be an object"];
  if (typeof manifest.name !== "string" || manifest.name.length === 0) errors.push("name is required");
  if (typeof manifest.entry !== "string" || manifest.entry.length === 0) errors.push("entry is required");
  if (manifest.factory !== "createGodotJsBehaviourHost") errors.push("factory must be createGodotJsBehaviourHost");
  if (typeof manifest.moduleFormat !== "string" || !jsBundleModuleFormatSet.has(manifest.moduleFormat)) errors.push("moduleFormat is invalid");
  if (!Array.isArray(manifest.resources) || !manifest.resources.every((resource) => typeof resource === "string")) {
    errors.push("resources must be a string array");
  }
  if (typeof manifest.sourceMap !== "boolean") errors.push("sourceMap must be boolean");
  if (manifest.runtimeContract !== "jsbradge-jsenv-v1") errors.push("runtimeContract must be jsbradge-jsenv-v1");
  if (!Array.isArray(manifest.supportedBackends) || manifest.supportedBackends.length === 0) {
    errors.push("supportedBackends must be a non-empty array");
  } else {
    for (const engine of manifest.supportedBackends) {
      if (typeof engine !== "string" || !jsRuntimeEngineSet.has(engine)) {
        errors.push(`supportedBackends contains invalid engine ${String(engine)}`);
      }
    }
  }
  if (manifest.businessLogicOwner !== "typescript") errors.push("businessLogicOwner must be typescript");
  return errors;
}

export function createRuntimeSnapshot(snapshot: JsRuntimeSnapshot): JsRuntimeSnapshot {
  const errors = validateRuntimeBackendDescriptor(snapshot.backend);
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
  return {
    backend: snapshot.backend,
    initialized: snapshot.initialized,
    bundleName: snapshot.bundleName,
    instanceCount: snapshot.instanceCount,
    recentLogs: snapshot.recentLogs.slice(-100),
  };
}

export function validateRuntimeBackendDescriptor(value: unknown): string[] {
  const errors: string[] = [];
  const backend = value as Partial<JsRuntimeBackendDescriptor>;
  if (!backend || typeof backend !== "object") return ["backend must be an object"];
  if (typeof backend.id !== "string" || backend.id.length === 0) errors.push("backend.id is required");
  const hasValidKind = typeof backend.kind === "string" && jsRuntimeBackendKindSet.has(backend.kind);
  const hasValidEngine = typeof backend.engine === "string" && jsRuntimeEngineSet.has(backend.engine);
  if (!hasValidKind) errors.push("backend.kind is invalid");
  if (!backend.engine) {
    errors.push("backend.engine is required");
  } else if (!hasValidEngine) {
    errors.push("backend.engine is invalid");
  }
  if (hasValidKind && hasValidEngine && backend.kind === "minigame-host" && backend.engine !== "wechat-jsvm" && backend.engine !== "douyin-jsvm") {
    errors.push(`engine ${backend.engine} is not valid for minigame-host`);
  }
  if (hasValidKind && hasValidEngine && backend.kind === "native-embedded" && (backend.engine === "wechat-jsvm" || backend.engine === "douyin-jsvm" || backend.engine === "nodejs")) {
    errors.push(`engine ${backend.engine} is only valid for ${backend.engine === "nodejs" ? "node-dev" : "minigame-host"}`);
  }
  if (hasValidKind && hasValidEngine && backend.kind === "node-dev" && backend.engine !== "nodejs") errors.push(`engine ${backend.engine} is not valid for node-dev`);
  return errors;
}

export function getNativeRuntimeBackendCapabilities(): readonly JsRuntimeBackendCapabilityDescriptor[] {
  return [
    {
      engine: "quickjs-ng",
      implemented: true,
      commercialSelectable: true,
      selectionPolicy: "default-native-commercial",
      fallbackAllowed: false,
      dependencyProbe: "native-runtime-backend-dependencies",
      dependencyGate: "test:native-runtime-backend-dependencies",
      dependencyStatus: "present",
      defaultEngine: true,
    },
    {
      engine: "v8",
      implemented: true,
      commercialSelectable: false,
      selectionPolicy: "no-fallback",
      fallbackAllowed: false,
      dependencyProbe: "native-runtime-backend-dependencies",
      dependencyGate: "test:native-runtime-backend-dependencies",
      dependencyStatus: "missing",
      reason: "V8 native runtime backend implementation exists behind JSBRADGE_WITH_V8; Puerts backend-v8 can satisfy dependency evidence, while commercial selection still requires Windows/Android target evidence.",
    },
    {
      engine: "javascriptcore",
      implemented: true,
      commercialSelectable: false,
      selectionPolicy: "no-fallback",
      fallbackAllowed: false,
      dependencyProbe: "native-runtime-backend-dependencies",
      dependencyGate: "test:native-runtime-backend-dependencies",
      dependencyStatus: "missing",
      reason: "JavaScriptCore native runtime backend is implemented for Apple target platforms with the system JavaScriptCore framework link rule; commercial selection still requires iOS/macOS target evidence.",
    },
  ];
}

export function assertNativeRuntimeEngineImplemented(engine: JsRuntimeEngine): {
  readonly ok: boolean;
  readonly engine: JsRuntimeEngine;
  readonly selectionPolicy: "default-native-commercial" | "no-fallback";
  readonly errorCode?: "native_engine_not_implemented";
  readonly fallbackAllowed?: boolean;
  readonly commercialSelectable?: boolean;
} {
  const capability = getNativeRuntimeBackendCapabilities().find((item) => item.engine === engine);
  if (capability?.implemented) {
    return {
      ok: true,
      engine,
      selectionPolicy: capability.selectionPolicy,
    };
  }
  return {
    ok: false,
    engine,
    errorCode: "native_engine_not_implemented",
    selectionPolicy: "no-fallback",
    fallbackAllowed: false,
    commercialSelectable: false,
  };
}
