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

export interface JsRuntimeBackendDescriptor {
  readonly id: string;
  readonly kind: JsRuntimeBackendKind;
  readonly engine: JsRuntimeEngine;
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
  const manifest = {
    name: input.name,
    entry: input.entry,
    factory: input.factory,
    moduleFormat: input.moduleFormat,
    resources: [...input.resources],
    sourceMap: input.sourceMap,
    runtimeContract: input.runtimeContract,
    supportedBackends: [...input.supportedBackends],
    businessLogicOwner: input.businessLogicOwner,
  } as JsBundleManifest;
  const errors = validateJsBundleManifest(manifest);
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
  return manifest;
}

export function validateJsBundleManifest(value: unknown): string[] {
  const errors: string[] = [];
  const manifest = value as Partial<JsBundleManifest>;
  if (!manifest || typeof manifest !== "object") return ["manifest must be an object"];
  if (!manifest.name) errors.push("name is required");
  if (!manifest.entry) errors.push("entry is required");
  if (manifest.factory !== "createGodotJsBehaviourHost") errors.push("factory must be createGodotJsBehaviourHost");
  if (manifest.moduleFormat !== "commonjs" && manifest.moduleFormat !== "esm") errors.push("moduleFormat is invalid");
  if (!Array.isArray(manifest.resources)) errors.push("resources must be an array");
  if (manifest.runtimeContract !== "jsbradge-jsenv-v1") errors.push("runtimeContract must be jsbradge-jsenv-v1");
  if (!Array.isArray(manifest.supportedBackends) || manifest.supportedBackends.length === 0) {
    errors.push("supportedBackends must be a non-empty array");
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
  if (!backend.id) errors.push("backend.id is required");
  if (!["native-embedded", "minigame-host", "node-dev"].includes(String(backend.kind))) errors.push("backend.kind is invalid");
  if (!backend.engine) errors.push("backend.engine is required");
  if (backend.kind === "minigame-host" && backend.engine !== "wechat-jsvm" && backend.engine !== "douyin-jsvm") {
    errors.push(`engine ${backend.engine} is not valid for minigame-host`);
  }
  if (backend.kind === "native-embedded" && (backend.engine === "wechat-jsvm" || backend.engine === "douyin-jsvm" || backend.engine === "nodejs")) {
    errors.push(`engine ${backend.engine} is only valid for ${backend.engine === "nodejs" ? "node-dev" : "minigame-host"}`);
  }
  if (backend.kind === "node-dev" && backend.engine !== "nodejs") errors.push(`engine ${backend.engine} is not valid for node-dev`);
  return errors;
}
