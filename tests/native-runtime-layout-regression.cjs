#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeRoot = path.join(root, "native", "jsbradge_runtime");
const sconstructPath = path.join(runtimeRoot, "SConstruct");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
    packageJson.scripts["test:native-runtime-layout"],
    "node tests/native-runtime-layout-regression.cjs",
    "package.json must expose the native runtime layout regression gate.",
);

for (const relativePath of [
    "build/scons/runtime_sources.py",
    "build/scons/output_paths.py",
    "build/scons/v8_backend.py",
    "include/jsbradge/native_js_runtime_backend.h",
    "core/jsbradge_runtime.cpp",
    "core/jsbradge_runtime.h",
    "core/unsupported_native_runtime_backend.cpp",
    "core/unsupported_native_runtime_backend.h",
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "third_party/quickjs-ng/quickjs.c",
]) {
    assert.ok(fs.existsSync(path.join(runtimeRoot, relativePath)), `missing native runtime layout file: ${relativePath}`);
}

const sconstruct = fs.readFileSync(sconstructPath, "utf8");
assert.doesNotMatch(sconstruct, /Glob\("src\/\*\.cpp"\)/, "SConstruct must not compile all native sources with src/*.cpp globbing.");
assert.match(sconstruct, /runtime_sources\.py/, "SConstruct must delegate source grouping to build/scons/runtime_sources.py.");
assert.match(sconstruct, /v8_backend\.py/, "SConstruct must delegate V8 backend discovery to build/scons/v8_backend.py.");
assert.match(sconstruct, /output_paths\.py/, "SConstruct must delegate output path construction to build/scons/output_paths.py.");

const runtimeSources = fs.readFileSync(path.join(runtimeRoot, "build", "scons", "runtime_sources.py"), "utf8");
for (const symbol of [
    "CORE_SOURCES",
    "GODOT_SOURCES",
    "BACKEND_SOURCES",
    "QUICKJS_THIRD_PARTY_SOURCES",
    "get_runtime_sources",
]) {
    assert.match(runtimeSources, new RegExp(symbol), `runtime_sources.py must define ${symbol}.`);
}

const godotFiles = listCppFiles(path.join(runtimeRoot, "godot"));
const coreFiles = [
    ...listCppFiles(path.join(runtimeRoot, "core")),
    ...listHeaderFiles(path.join(runtimeRoot, "core")),
];
const backendFiles = [
    ...listCppFiles(path.join(runtimeRoot, "backends", "quickjs")),
    ...listHeaderFiles(path.join(runtimeRoot, "backends", "quickjs")),
    ...listCppFiles(path.join(runtimeRoot, "backends", "v8")),
    ...listHeaderFiles(path.join(runtimeRoot, "backends", "v8")),
    ...listCppFiles(path.join(runtimeRoot, "backends", "javascriptcore")),
    ...listHeaderFiles(path.join(runtimeRoot, "backends", "javascriptcore")),
];
const finalLayoutReady = fs.existsSync(path.join(runtimeRoot, "backends"));

if (finalLayoutReady) {
    for (const filePath of coreFiles) {
        const source = fs.readFileSync(filePath, "utf8");
        assert.doesNotMatch(source, /#include\s+[<"]jsbradge_script/i, `${relative(filePath)} must not include Godot script binding headers.`);
        assert.doesNotMatch(source, /#include\s+[<"]register_types/i, `${relative(filePath)} must not include Godot registration headers.`);
    }

    for (const filePath of godotFiles) {
        const source = fs.readFileSync(filePath, "utf8");
        assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers directly.`);
        assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers directly.`);
        assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers directly.`);
    }

    for (const filePath of backendFiles) {
        const source = fs.readFileSync(filePath, "utf8");
        if (filePath.includes(`${path.sep}quickjs${path.sep}`)) {
            assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers.`);
            assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers.`);
        }
        if (filePath.includes(`${path.sep}v8${path.sep}`)) {
            assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers.`);
            assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers.`);
        }
        if (filePath.includes(`${path.sep}javascriptcore${path.sep}`)) {
            assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers.`);
            assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers.`);
        }
    }
}

console.log("Native runtime layout regression passed.");

function listCppFiles(dir) {
    if (!fs.existsSync(dir)) {
        return [];
    }
    return fs.readdirSync(dir)
        .filter(entry => entry.endsWith(".cpp"))
        .map(entry => path.join(dir, entry));
}

function listHeaderFiles(dir) {
    if (!fs.existsSync(dir)) {
        return [];
    }
    return fs.readdirSync(dir)
        .filter(entry => entry.endsWith(".h"))
        .map(entry => path.join(dir, entry));
}

function relative(filePath) {
    return path.relative(root, filePath).replace(/\\/g, "/");
}
