const jsRuntimeBackendKinds = ["native-embedded", "minigame-host", "node-dev"];
const jsRuntimeEngines = [
    "quickjs",
    "quickjs-ng",
    "v8",
    "javascriptcore",
    "wechat-jsvm",
    "douyin-jsvm",
    "nodejs",
];
const jsBundleModuleFormats = ["commonjs", "esm"];
const jsRuntimeBackendKindSet = new Set(jsRuntimeBackendKinds);
const jsRuntimeEngineSet = new Set(jsRuntimeEngines);
const jsBundleModuleFormatSet = new Set(jsBundleModuleFormats);
export function createJsBundleManifest(input) {
    const manifest = input;
    const errors = validateJsBundleManifest(manifest);
    if (errors.length > 0) {
        throw new Error(errors.join("; "));
    }
    return {
        name: input.name,
        entry: input.entry,
        factory: input.factory,
        moduleFormat: input.moduleFormat,
        resources: [...input.resources],
        sourceMap: input.sourceMap,
        runtimeContract: input.runtimeContract,
        supportedBackends: [...input.supportedBackends],
        businessLogicOwner: input.businessLogicOwner,
    };
}
export function validateJsBundleManifest(value) {
    const errors = [];
    const manifest = value;
    if (!manifest || typeof manifest !== "object")
        return ["manifest must be an object"];
    if (typeof manifest.name !== "string" || manifest.name.length === 0)
        errors.push("name is required");
    if (typeof manifest.entry !== "string" || manifest.entry.length === 0)
        errors.push("entry is required");
    if (manifest.factory !== "createGodotJsBehaviourHost")
        errors.push("factory must be createGodotJsBehaviourHost");
    if (typeof manifest.moduleFormat !== "string" || !jsBundleModuleFormatSet.has(manifest.moduleFormat))
        errors.push("moduleFormat is invalid");
    if (!Array.isArray(manifest.resources) || !manifest.resources.every((resource) => typeof resource === "string")) {
        errors.push("resources must be a string array");
    }
    if (typeof manifest.sourceMap !== "boolean")
        errors.push("sourceMap must be boolean");
    if (manifest.runtimeContract !== "godottsx-jsenv-v1")
        errors.push("runtimeContract must be godottsx-jsenv-v1");
    if (!Array.isArray(manifest.supportedBackends) || manifest.supportedBackends.length === 0) {
        errors.push("supportedBackends must be a non-empty array");
    }
    else {
        for (const engine of manifest.supportedBackends) {
            if (typeof engine !== "string" || !jsRuntimeEngineSet.has(engine)) {
                errors.push(`supportedBackends contains invalid engine ${String(engine)}`);
            }
        }
    }
    if (manifest.businessLogicOwner !== "typescript")
        errors.push("businessLogicOwner must be typescript");
    return errors;
}
export function createRuntimeSnapshot(snapshot) {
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
export function validateRuntimeBackendDescriptor(value) {
    const errors = [];
    const backend = value;
    if (!backend || typeof backend !== "object")
        return ["backend must be an object"];
    if (typeof backend.id !== "string" || backend.id.length === 0)
        errors.push("backend.id is required");
    const hasValidKind = typeof backend.kind === "string" && jsRuntimeBackendKindSet.has(backend.kind);
    const hasValidEngine = typeof backend.engine === "string" && jsRuntimeEngineSet.has(backend.engine);
    if (!hasValidKind)
        errors.push("backend.kind is invalid");
    if (!backend.engine) {
        errors.push("backend.engine is required");
    }
    else if (!hasValidEngine) {
        errors.push("backend.engine is invalid");
    }
    if (hasValidKind && hasValidEngine && backend.kind === "minigame-host" && backend.engine !== "wechat-jsvm" && backend.engine !== "douyin-jsvm") {
        errors.push(`engine ${backend.engine} is not valid for minigame-host`);
    }
    if (hasValidKind && hasValidEngine && backend.kind === "native-embedded" && (backend.engine === "wechat-jsvm" || backend.engine === "douyin-jsvm" || backend.engine === "nodejs")) {
        errors.push(`engine ${backend.engine} is only valid for ${backend.engine === "nodejs" ? "node-dev" : "minigame-host"}`);
    }
    if (hasValidKind && hasValidEngine && backend.kind === "node-dev" && backend.engine !== "nodejs")
        errors.push(`engine ${backend.engine} is not valid for node-dev`);
    return errors;
}
export function getNativeRuntimeBackendCapabilities() {
    return [
        {
            engine: "v8",
            implemented: true,
            commercialSelectable: false,
            selectionPolicy: "no-fallback",
            fallbackAllowed: false,
            dependencyProbe: "native-runtime-backend-dependencies",
            dependencyGate: "test:windows-v8-development-stage",
            dependencyStatus: "present",
            defaultEngine: true,
            reason: "Windows V8 是当前唯一正式主线；正确性与正式性能门禁闭合前不得标记为商业可选。",
        },
        {
            engine: "quickjs-ng",
            implemented: true,
            commercialSelectable: false,
            selectionPolicy: "no-fallback",
            fallbackAllowed: false,
            dependencyProbe: "native-runtime-backend-dependencies",
            dependencyGate: "",
            dependencyStatus: "present",
            reason: "QuickJS 实现保留但不属于当前 Windows V8 冻结阶段，也不是正式 fallback。",
        },
        {
            engine: "javascriptcore",
            implemented: true,
            commercialSelectable: false,
            selectionPolicy: "no-fallback",
            fallbackAllowed: false,
            dependencyProbe: "native-runtime-backend-dependencies",
            dependencyGate: "",
            dependencyStatus: "missing",
            reason: "JavaScriptCore 实现保留，但 iOS 与 macOS 不属于当前阶段。",
        },
    ];
}
export function assertNativeRuntimeEngineImplemented(engine) {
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
