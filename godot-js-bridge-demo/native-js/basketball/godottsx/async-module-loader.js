"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.createAsyncModuleManifest = createAsyncModuleManifest;
exports.validateAsyncModuleManifest = validateAsyncModuleManifest;
exports.createAsyncModuleLoader = createAsyncModuleLoader;
function createAsyncModuleManifest(input) {
    const diagnostics = validateAsyncModuleManifest(input);
    if (diagnostics.length > 0) {
        throw new Error(`JSB_ASYNC_MODULE_MANIFEST_INVALID: ${diagnostics.map((diagnostic) => diagnostic.message).join("; ")}`);
    }
    return {
        schemaVersion: 1,
        contract: "godottsx-async-module-v1",
        modules: input.modules.map((entry) => ({
            id: entry.id,
            url: entry.url,
            version: entry.version,
            exports: [...entry.exports],
        })),
    };
}
function validateAsyncModuleManifest(value) {
    const diagnostics = [];
    const manifest = value;
    if (!manifest || typeof manifest !== "object") {
        return [{ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: "manifest must be an object" }];
    }
    if (manifest.schemaVersion !== 1) {
        diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: "schemaVersion must be 1" });
    }
    if (manifest.contract !== "godottsx-async-module-v1") {
        diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: "contract must be godottsx-async-module-v1" });
    }
    if (!Array.isArray(manifest.modules)) {
        diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: "modules must be an array" });
        return diagnostics;
    }
    const ids = new Set();
    for (const [index, moduleEntry] of manifest.modules.entries()) {
        const entry = moduleEntry;
        if (typeof entry.id !== "string" || entry.id.length === 0) {
            diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: `modules[${index}].id is required` });
        }
        else if (ids.has(entry.id)) {
            diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: `duplicate async module id ${entry.id}` });
        }
        else {
            ids.add(entry.id);
        }
        if (typeof entry.url !== "string" || entry.url.length === 0) {
            diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: `modules[${index}].url is required` });
        }
        if (typeof entry.version !== "string" || entry.version.length === 0) {
            diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: `modules[${index}].version is required` });
        }
        if (!Array.isArray(entry.exports) || !entry.exports.every((item) => typeof item === "string" && item.length > 0)) {
            diagnostics.push({ code: "JSB_ASYNC_MODULE_MANIFEST_INVALID", message: `modules[${index}].exports must be string[]` });
        }
    }
    return diagnostics;
}
function createAsyncModuleLoader(options) {
    const diagnostics = [];
    const manifestDiagnostics = validateAsyncModuleManifest(options.manifest);
    if (manifestDiagnostics.length > 0) {
        throw new Error(`JSB_ASYNC_MODULE_MANIFEST_INVALID: ${manifestDiagnostics.map((diagnostic) => diagnostic.message).join("; ")}`);
    }
    const entries = new Map(options.manifest.modules.map((entry) => [entry.id, entry]));
    const cache = new Map();
    const loadEntry = async (entry) => {
        try {
            const loaded = await options.importModule(entry.url);
            for (const exportName of entry.exports) {
                if (!(exportName in loaded)) {
                    throw new Error(`missing export ${exportName}`);
                }
            }
            return { entry, module: loaded };
        }
        catch (error) {
            const diagnostic = {
                code: "JSB_ASYNC_MODULE_LOAD_FAILED",
                message: `Failed to load async module ${entry.id}: ${error instanceof Error ? error.message : String(error)}`,
                detail: { id: entry.id, url: entry.url, version: entry.version },
            };
            diagnostics.unshift(diagnostic);
            throw new Error(`${diagnostic.code}: ${diagnostic.message}`);
        }
    };
    return {
        diagnostics,
        async load(id) {
            const entry = entries.get(id);
            if (!entry) {
                const diagnostic = {
                    code: "JSB_ASYNC_MODULE_NOT_FOUND",
                    message: `Async module ${id} is not declared in manifest.`,
                    detail: { id },
                };
                diagnostics.unshift(diagnostic);
                throw new Error(`${diagnostic.code}: ${diagnostic.message}`);
            }
            const cacheKey = `${entry.id}@${entry.version}`;
            if (!cache.has(cacheKey)) {
                cache.set(cacheKey, loadEntry(entry));
            }
            return cache.get(cacheKey);
        },
        async reload(id, version) {
            const entry = entries.get(id);
            if (!entry) {
                const diagnostic = {
                    code: "JSB_ASYNC_MODULE_NOT_FOUND",
                    message: `Async module ${id} is not declared in manifest.`,
                    detail: { id },
                };
                diagnostics.unshift(diagnostic);
                throw new Error(`${diagnostic.code}: ${diagnostic.message}`);
            }
            const nextEntry = { ...entry, version };
            entries.set(id, nextEntry);
            const cacheKey = `${nextEntry.id}@${nextEntry.version}`;
            cache.delete(cacheKey);
            cache.set(cacheKey, loadEntry(nextEntry));
            return cache.get(cacheKey);
        },
    };
}
