"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const nativeRuntimeRelativeDir = path.join("native", "godottsx_runtime");
const sourceExtensions = new Set([".c", ".cc", ".cpp", ".cxx", ".h", ".hpp", ".hh", ".inc", ".py", ".ts"]);
const sourceFileNames = new Set(["SConstruct", "SConscript"]);

function createWindowsV8BuildDescriptor({
  target = "template_release",
  testProbes = false,
  bindingProfile = "compact",
  directEngineCalls = false,
  valueFast = false,
  shipping = false,
  ...unsupported
} = {}) {
  if (target !== "template_release" && target !== "template_debug") {
    throw new Error(`Unsupported Windows V8 provenance target: ${target}`);
  }
  if (Object.keys(unsupported).length > 0) {
    throw new Error(
      `Unsupported Windows V8 provenance field: ${Object.keys(unsupported).join(", ")}`,
    );
  }
  if (typeof testProbes !== "boolean") {
    throw new TypeError("Windows V8 testProbes provenance flag must be boolean.");
  }
  if (typeof shipping !== "boolean") {
    throw new TypeError("Windows V8 shipping provenance flag must be boolean.");
  }
  if (bindingProfile !== "compact" && bindingProfile !== "speed") {
    throw new Error(`Unsupported Windows V8 binding profile: ${bindingProfile}`);
  }
  if (typeof directEngineCalls !== "boolean") {
    throw new TypeError("Windows V8 directEngineCalls provenance flag must be boolean.");
  }
  if (directEngineCalls && bindingProfile !== "speed") {
    throw new Error("Windows V8 directEngineCalls requires bindingProfile=speed.");
  }
  if (typeof valueFast !== "boolean") {
    throw new TypeError("Windows V8 valueFast provenance flag must be boolean.");
  }
  if (valueFast && (bindingProfile !== "speed" || target !== "template_release" || testProbes)) {
    throw new Error("Windows V8 valueFast requires the non-probe template_release speed profile.");
  }
  if (shipping && (target !== "template_release" || testProbes)) {
    throw new Error("Windows V8 shipping requires non-probe template_release.");
  }
  if (target === "template_debug" && testProbes) {
    throw new Error("Windows V8 debug and test-probe provenance modes are separate.");
  }
  return {
    platform: "windows",
    arch: "x86_64",
    target,
    runtimeVariant: "v8",
    lifetimeBackend: "public-gdextension-v1",
    testProbes,
    bindingProfile,
    directEngineCalls,
    valueFast,
    ...(shipping ? { shipping: true } : {}),
  };
}

function windowsV8RuntimeArtifactDefinition(root, options = {}) {
  const build = createWindowsV8BuildDescriptor(options);
  const configuration = build.target === "template_debug" ? "debug" : "release";
  const suffix = `v8${build.bindingProfile === "speed" ? "-speed" : ""}${build.shipping ? "-shipping" : ""}${build.valueFast ? "-value-fast" : ""}${build.directEngineCalls ? "-direct" : ""}${build.testProbes ? "-test-probes" : ""}`;
  const parent = build.shipping
    ? path.join(root, ".generated-checks", "native-runtime-shipping", "windows")
    : build.bindingProfile === "speed"
      ? path.join(root, ".generated-checks", "native-runtime-speed", "windows")
      : build.testProbes
        ? path.join(root, ".generated-checks", "native-runtime-test-probes", "windows")
        : path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows");
  return {
    artifactPath: path.join(parent, `${configuration}-${suffix}`, "godottsx_runtime.dll"),
    artifactLabel: `windows-${configuration}-${suffix}`,
    build,
  };
}

function assertNativeRuntimeArtifactFresh({
  root,
  artifactPath,
  artifactLabel,
  requireProvenance = false,
  expectedBuild,
  buildInputPaths,
}) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const resolvedArtifactPath = path.resolve(repoRoot, artifactPath);
  const label = String(artifactLabel || path.basename(resolvedArtifactPath) || "native-runtime-artifact");
  if (!fs.existsSync(resolvedArtifactPath)) {
    throw new Error(`native_runtime_artifact_missing:${label}:artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`);
  }

  const provenance = requireProvenance
    ? assertNativeRuntimeArtifactProvenance({
        root: repoRoot,
        artifactPath: resolvedArtifactPath,
        artifactLabel: label,
        expectedBuild,
        buildInputPaths,
      })
    : null;

  const sourceFiles = collectNativeRuntimeSourceFilesForBuild(
    repoRoot,
    expectedBuild || provenance?.build || {},
  );
  if (sourceFiles.length === 0) {
    throw new Error(`native_runtime_sources_missing:${normalizePath(nativeRuntimeRelativeDir)}`);
  }

  const sourceNewest = newestMtime(sourceFiles);
  const artifactNewest = newestMtime([resolvedArtifactPath]);
  if (artifactNewest < sourceNewest && !provenance) {
    throw new Error([
      `native_runtime_artifact_stale:${label}`,
      `artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`,
      `artifactMtime=${new Date(artifactNewest).toISOString()}`,
      `sourceNewestMtime=${new Date(sourceNewest).toISOString()}`,
      "rebuild=native/godottsx_runtime",
    ].join(";"));
  }

  return {
    fresh: true,
    freshnessBasis: provenance ? "content-provenance" : "mtime",
    provenanceValid: provenance ? true : undefined,
    provenance,
    artifactPath: resolvedArtifactPath,
    artifactNewestMtimeMs: artifactNewest,
    sourceNewestMtimeMs: sourceNewest,
    sourceCount: sourceFiles.length,
  };
}

function assertArtifactsIdentical({ root, sourcePath, artifactPath, artifactLabel }) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const resolvedSourcePath = path.resolve(repoRoot, sourcePath);
  const resolvedArtifactPath = path.resolve(repoRoot, artifactPath);
  const label = String(artifactLabel || path.basename(resolvedArtifactPath) || "native-runtime-artifact-copy");
  if (!fs.existsSync(resolvedSourcePath)) {
    throw new Error(`native_runtime_artifact_source_missing:${label}:source=${normalizePath(path.relative(repoRoot, resolvedSourcePath))}`);
  }
  if (!fs.existsSync(resolvedArtifactPath)) {
    throw new Error(`native_runtime_artifact_copy_missing:${label}:artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`);
  }

  const sourceSha256 = sha256File(resolvedSourcePath);
  const artifactSha256 = sha256File(resolvedArtifactPath);
  if (sourceSha256 !== artifactSha256) {
    throw new Error([
      `native_runtime_artifact_content_mismatch:${label}`,
      `source=${normalizePath(path.relative(repoRoot, resolvedSourcePath))}`,
      `sourceSha256=${sourceSha256}`,
      `artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`,
      `artifactSha256=${artifactSha256}`,
    ].join(";"));
  }

  return {
    identical: true,
    sourcePath: resolvedSourcePath,
    artifactPath: resolvedArtifactPath,
    sha256: sourceSha256,
  };
}

function writeNativeRuntimeArtifactProvenance({
  root,
  artifactPath,
  artifactLabel,
  build = {},
  buildInputPaths = [],
  engineTypedHostAbiPath = null,
  engineObjectHostAbiPath = null,
}) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const resolvedArtifactPath = path.resolve(repoRoot, artifactPath);
  const label = String(artifactLabel || path.basename(resolvedArtifactPath) || "native-runtime-artifact");
  if (!fs.existsSync(resolvedArtifactPath)) {
    throw new Error(`native_runtime_artifact_missing:${label}:artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`);
  }
  const sourceFiles = collectNativeRuntimeSourceFilesForBuild(repoRoot, build);
  if (sourceFiles.length === 0) {
    throw new Error(`native_runtime_sources_missing:${normalizePath(nativeRuntimeRelativeDir)}`);
  }
  const sourceNewestMtimeMs = newestMtime(sourceFiles);
  const artifactMtimeMs = fs.statSync(resolvedArtifactPath).mtimeMs;
  if (artifactMtimeMs < sourceNewestMtimeMs) {
    throw new Error([
      `native_runtime_artifact_not_rebuilt:${label}`,
      `artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`,
      `artifactMtime=${new Date(artifactMtimeMs).toISOString()}`,
      `sourceNewestMtime=${new Date(sourceNewestMtimeMs).toISOString()}`,
    ].join(";"));
  }
  const sourceSnapshot = createNativeRuntimeSourceSnapshot(repoRoot, build);
  const buildInputSnapshot = createBuildInputSnapshot(repoRoot, buildInputPaths);
  const inputFingerprint = aggregateInputFingerprint(
    sourceSnapshot.fingerprint,
    buildInputSnapshot.fingerprint,
    build,
  );
  const resolvedEngineTypedHostAbiPath = engineTypedHostAbiPath === null
    ? null
    : path.resolve(repoRoot, engineTypedHostAbiPath);
  if (resolvedEngineTypedHostAbiPath !== null && !fs.existsSync(resolvedEngineTypedHostAbiPath)) {
    throw new Error(
      `native_runtime_engine_typed_host_abi_missing:${normalizePath(path.relative(repoRoot, resolvedEngineTypedHostAbiPath))}`,
    );
  }
  const resolvedEngineObjectHostAbiPath = engineObjectHostAbiPath === null
    ? null
    : path.resolve(repoRoot, engineObjectHostAbiPath);
  if (resolvedEngineObjectHostAbiPath !== null && !fs.existsSync(resolvedEngineObjectHostAbiPath)) {
    throw new Error(
      `native_runtime_engine_object_host_abi_missing:${normalizePath(path.relative(repoRoot, resolvedEngineObjectHostAbiPath))}`,
    );
  }
  const provenance = {
    schemaVersion: 2,
    generatedBy: "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",
    generatedAt: new Date().toISOString(),
    artifactLabel: label,
    artifactPath: normalizePath(path.relative(repoRoot, resolvedArtifactPath)),
    artifactSha256: sha256File(resolvedArtifactPath),
    sourceFingerprint: sourceSnapshot.fingerprint,
    sourceCount: sourceSnapshot.sources.length,
    sources: sourceSnapshot.sources,
    sourceSelection: isWindowsV8Build(build)
      ? "windows-v8-compiled-source-graph-v1"
      : isV8OnlyBuild(build)
        ? "android-v8-compiled-source-graph-v1"
        : "all-native-runtime-sources-v1",
    buildInputFingerprint: buildInputSnapshot.fingerprint,
    buildInputCount: buildInputSnapshot.inputs.length,
    buildInputRoots: buildInputSnapshot.roots,
    buildInputs: buildInputSnapshot.inputs,
    inputFingerprint,
    ...(resolvedEngineTypedHostAbiPath === null
      ? {}
      : { engineTypedHostAbiSha256: sha256File(resolvedEngineTypedHostAbiPath) }),
    ...(resolvedEngineObjectHostAbiPath === null
      ? {}
      : { engineObjectHostAbiSha256: sha256File(resolvedEngineObjectHostAbiPath) }),
    build,
  };
  const provenancePath = nativeRuntimeArtifactProvenancePath(resolvedArtifactPath);
  fs.writeFileSync(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
  return { provenancePath, provenance };
}

function assertNativeRuntimeArtifactProvenance({
  root,
  artifactPath,
  artifactLabel,
  expectedBuild,
  buildInputPaths,
}) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const resolvedArtifactPath = path.resolve(repoRoot, artifactPath);
  const label = String(artifactLabel || path.basename(resolvedArtifactPath) || "native-runtime-artifact");
  const provenancePath = nativeRuntimeArtifactProvenancePath(resolvedArtifactPath);
  if (!fs.existsSync(provenancePath)) {
    throw new Error(`native_runtime_artifact_provenance_missing:${label}:provenance=${normalizePath(path.relative(repoRoot, provenancePath))}`);
  }
  let provenance;
  try {
    provenance = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
  } catch (error) {
    throw new Error(`native_runtime_artifact_provenance_invalid:${label}:${error.message}`);
  }
  const artifactSha256 = sha256File(resolvedArtifactPath);
  if (provenance.artifactSha256 !== artifactSha256) {
    throw new Error(`native_runtime_artifact_provenance_artifact_mismatch:${label}:expected=${provenance.artifactSha256 || "missing"};actual=${artifactSha256}`);
  }
  const actualBuild = provenance.build || {};
  const sourceSnapshot = createNativeRuntimeSourceSnapshot(repoRoot, actualBuild);
  if (provenance.sourceFingerprint !== sourceSnapshot.fingerprint) {
    throw new Error(`native_runtime_artifact_provenance_source_mismatch:${label}:expected=${provenance.sourceFingerprint || "missing"};actual=${sourceSnapshot.fingerprint}`);
  }
  if (expectedBuild !== undefined && stableJson(actualBuild) !== stableJson(expectedBuild)) {
    throw new Error(`native_runtime_artifact_provenance_build_mismatch:${label}:expected=${stableJson(expectedBuild)};actual=${stableJson(actualBuild)}`);
  }
  const requestedBuildInputPaths = buildInputPaths !== undefined
    ? buildInputPaths
    : Array.isArray(provenance.buildInputRoots)
      ? provenance.buildInputRoots.map(relativePath => path.resolve(repoRoot, relativePath))
      : [];
  if (provenance.schemaVersion >= 2 || requestedBuildInputPaths.length > 0) {
    const buildInputSnapshot = createBuildInputSnapshot(repoRoot, requestedBuildInputPaths);
    if (provenance.buildInputFingerprint !== buildInputSnapshot.fingerprint) {
      throw new Error(`native_runtime_artifact_provenance_build_input_mismatch:${label}:expected=${provenance.buildInputFingerprint || "missing"};actual=${buildInputSnapshot.fingerprint}`);
    }
    const inputFingerprint = aggregateInputFingerprint(
      sourceSnapshot.fingerprint,
      buildInputSnapshot.fingerprint,
      actualBuild,
    );
    if (provenance.inputFingerprint !== inputFingerprint) {
      throw new Error(`native_runtime_artifact_provenance_input_mismatch:${label}:expected=${provenance.inputFingerprint || "missing"};actual=${inputFingerprint}`);
    }
  }
  return {
    provenancePath,
    artifactSha256,
    sourceFingerprint: sourceSnapshot.fingerprint,
    sourceCount: sourceSnapshot.sources.length,
    build: actualBuild,
    buildInputFingerprint: provenance.buildInputFingerprint,
    inputFingerprint: provenance.inputFingerprint,
  };
}

function createBuildInputSnapshot(root, inputPaths = []) {
  const repoRoot = path.resolve(root);
  const roots = [...new Set(inputPaths.map(inputPath =>
    normalizePath(path.relative(repoRoot, path.resolve(repoRoot, inputPath))),
  ))].sort();
  const files = [];
  for (const relativeRoot of roots) {
    const absoluteRoot = path.resolve(repoRoot, relativeRoot);
    if (!fs.existsSync(absoluteRoot)) {
      throw new Error(`native_runtime_build_input_missing:${relativeRoot}`);
    }
    collectFilesRecursively(absoluteRoot, files);
  }
  const inputs = [...new Set(files.map(filePath => path.resolve(filePath)))]
    .sort()
    .map(filePath => ({
      path: normalizePath(path.relative(repoRoot, filePath)),
      sha256: sha256File(filePath),
    }));
  return {
    fingerprint: crypto.createHash("sha256").update(JSON.stringify(inputs)).digest("hex"),
    roots,
    inputs,
  };
}

function collectFilesRecursively(entryPath, files) {
  const stat = fs.statSync(entryPath);
  if (stat.isFile()) {
    files.push(entryPath);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const entry of fs.readdirSync(entryPath).sort()) {
    collectFilesRecursively(path.join(entryPath, entry), files);
  }
}

function aggregateInputFingerprint(sourceFingerprint, buildInputFingerprint, build) {
  return crypto.createHash("sha256").update(stableJson({
    sourceFingerprint,
    buildInputFingerprint,
    build,
  })).digest("hex");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function createNativeRuntimeSourceSnapshot(root, build = {}) {
  const repoRoot = path.resolve(root);
  const sources = collectNativeRuntimeSourceFilesForBuild(repoRoot, build).map(filePath => ({
    path: normalizePath(path.relative(repoRoot, filePath)),
    sha256: sha256File(filePath),
  }));
  return {
    fingerprint: crypto.createHash("sha256").update(JSON.stringify(sources)).digest("hex"),
    sources,
  };
}

function collectNativeRuntimeSourceFilesForBuild(root, build = {}) {
  const repoRoot = path.resolve(root);
  const sources = collectNativeRuntimeSourceFiles(repoRoot);
  if (!isV8OnlyBuild(build)) {
    return sources;
  }
  return sources.filter(filePath => {
    const relativePath = normalizePath(path.relative(repoRoot, filePath));
    return !(
      /^(?:native\/godottsx_runtime\/)?(?:backends\/(?:quickjs|javascriptcore)|third_party\/quickjs-ng|web)\//u.test(
        relativePath.replace(/^native\/godottsx_runtime\//u, ""),
      ) ||
      relativePath ===
        "native/godottsx_runtime/core/unsupported_native_runtime_backend.cpp"
    );
  });
}

function isWindowsV8Build(build) {
  return String(build?.platform || "") === "windows" &&
    String(build?.runtimeVariant || "") === "v8";
}

function isV8OnlyBuild(build) {
  const platform = String(build?.platform || "");
  return (platform === "windows" || platform === "android") &&
    String(build?.runtimeVariant || "") === "v8";
}

function createAndroidV8BuildDescriptor({
  arch = "arm64",
  target = "template_release",
  bindingProfile = "compact",
  shipping = false,
  ...unsupported
} = {}) {
  if (arch !== "arm64" && arch !== "x86_64") {
    throw new Error(`Unsupported Android V8 provenance arch: ${arch}`);
  }
  if (target !== "template_release" && target !== "template_debug") {
    throw new Error(`Unsupported Android V8 provenance target: ${target}`);
  }
  if (typeof shipping !== "boolean") {
    throw new TypeError("Android V8 shipping provenance flag must be boolean.");
  }
  if (shipping && target !== "template_release") {
    throw new Error("Android V8 shipping requires template_release.");
  }
  if (Object.keys(unsupported).length > 0) {
    throw new Error(
      `Unsupported Android V8 provenance field: ${Object.keys(unsupported).join(", ")}`,
    );
  }
  if (bindingProfile !== "compact" && bindingProfile !== "speed") {
    throw new Error(`Unsupported Android V8 binding profile: ${bindingProfile}`);
  }
  return {
    platform: "android",
    arch,
    target,
    runtimeVariant: "v8",
    lifetimeBackend: "public-gdextension-v1",
    bindingProfile,
    ...(shipping ? { shipping: true } : {}),
  };
}

function androidV8RuntimeArtifactDefinition(root, options = {}) {
  const build = createAndroidV8BuildDescriptor(options);
  const configuration = build.target === "template_debug" ? "debug" : "release";
  if (build.shipping) {
    const shipSub = `${configuration}-v8${build.bindingProfile === "speed" ? "-speed" : ""}-shipping`;
    return {
      artifactPath: path.join(
        root,
        ".generated-checks",
        "native-runtime-shipping",
        "android",
        shipSub,
        build.arch,
        "libgodottsx_runtime.so",
      ),
      artifactLabel: `android-${shipSub}-${build.arch}`,
      build,
    };
  }
  if (build.bindingProfile === "speed") {
    return {
      artifactPath: path.join(
        root,
        ".generated-checks",
        "native-runtime-speed",
        "android",
        `${configuration}-v8-speed`,
        build.arch,
        "libgodottsx_runtime.so",
      ),
      artifactLabel: `android-${configuration}-v8-speed-${build.arch}`,
      build,
    };
  }
  return {
    artifactPath: path.join(
      root,
      "godot-js-bridge-demo",
      "addons",
      "godottsx_runtime",
      "bin",
      "android",
      `${configuration}-v8`,
      build.arch,
      "libgodottsx_runtime.so",
    ),
    artifactLabel: `android-${configuration}-v8-${build.arch}`,
    build,
  };
}

function androidV8RuntimeBuildInputPaths(
  root,
  {
    arch = "arm64",
    target = "template_release",
    includeGodotCppArchive = true,
    includeGodotCppGenerated = true,
  } = {},
) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const v8Root = path.join(repoRoot, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17");
  const godotCppRoot = path.join(repoRoot, ".tools", "godot-cpp");
  if (arch !== "arm64" && arch !== "x86_64") {
    throw new Error(`Unsupported Android V8 provenance arch: ${arch}`);
  }
  if (target !== "template_release" && target !== "template_debug") {
    throw new Error(`Unsupported Android V8 provenance target: ${target}`);
  }
  const androidAbi = arch === "x86_64" ? "x64" : "arm64-v8a";
  const inputs = [
    path.join(repoRoot, "tools", "native-runtime-build-toolchain", "build-android-v8.cjs"),
    path.join(repoRoot, "tools", "native-runtime-build-toolchain", "native-runtime-artifact-freshness.cjs"),
    path.join(repoRoot, "tools", "engine-typed-host-signature-analysis"),
    path.join(repoRoot, "tools", "generate-godot-typed-bindings"),
    path.join(repoRoot, "tools", "godot-full-api-registry"),
    path.join(repoRoot, "tools", "godot-ptrcall-bindings"),
    path.join(repoRoot, "tools", "godot-structured-dictionary-schema"),
    path.join(repoRoot, "tools", "godot-typed-fast-path"),
    path.join(repoRoot, "tools", "v8-kernel-bootstrap"),
    path.join(godotCppRoot, "include"),
    ...(includeGodotCppGenerated ? [path.join(godotCppRoot, "gen", "include")] : []),
    path.join(godotCppRoot, "gdextension", "extension_api.json"),
    path.join(v8Root, "Inc"),
    path.join(v8Root, "Lib", "Android", androidAbi, "libwee8.a"),
  ];
  const godotCppArchive = path.join(godotCppRoot, "bin", `libgodot-cpp.android.${target}.${arch}.a`);
  if (includeGodotCppArchive && fs.existsSync(godotCppArchive)) {
    inputs.push(godotCppArchive);
  }
  return inputs;
}

function nativeRuntimeArtifactProvenancePath(artifactPath) {
  return `${path.resolve(artifactPath)}.provenance.json`;
}

function windowsV8RuntimeBuildInputPaths(
  root,
  {
    target = "template_release",
    includeGodotCppArchive = true,
    includeGodotCppGenerated = true,
  } = {},
) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const v8Root = path.join(repoRoot, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17");
  const godotCppRoot = path.join(repoRoot, ".tools", "godot-cpp");
  if (target !== "template_release" && target !== "template_debug") {
    throw new Error(`Unsupported Windows V8 provenance target: ${target}`);
  }
  return [
    path.join(repoRoot, "native", "godottsx_runtime", "build", "scons", "windows_v8_speed_hot_order.txt"),
    path.join(repoRoot, "tools", "native-runtime-build-toolchain", "build-windows-v8.cjs"),
    path.join(repoRoot, "tools", "native-runtime-build-toolchain", "native-runtime-artifact-freshness.cjs"),
    path.join(repoRoot, "tools", "engine-typed-host-signature-analysis"),
    path.join(repoRoot, "tools", "generate-godot-typed-bindings"),
    path.join(repoRoot, "tools", "godot-full-api-registry"),
    path.join(repoRoot, "tools", "godot-ptrcall-bindings"),
    path.join(repoRoot, "tools", "godot-structured-dictionary-schema"),
    path.join(repoRoot, "tools", "godot-typed-fast-path"),
    path.join(repoRoot, "tools", "v8-kernel-bootstrap"),
    path.join(godotCppRoot, "include"),
    ...(includeGodotCppGenerated ? [path.join(godotCppRoot, "gen", "include")] : []),
    path.join(godotCppRoot, "gdextension", "extension_api.json"),
    ...(includeGodotCppArchive
      ? [path.join(godotCppRoot, "bin", `libgodot-cpp.windows.${target}.x86_64.lib`)]
      : []),
    path.join(v8Root, "Inc"),
    path.join(v8Root, "Lib", "Win64", "wee8.lib"),
  ];
}

function collectNativeRuntimeSourceFiles(root) {
  const repoRoot = path.resolve(root);
  const nativeRuntimeDir = path.join(repoRoot, nativeRuntimeRelativeDir);
  if (!fs.existsSync(nativeRuntimeDir)) {
    return [];
  }
  const files = [];
  const stack = [nativeRuntimeDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current)) {
        stack.push(path.join(current, entry));
      }
      continue;
    }
    if (!stat.isFile()) {
      continue;
    }
    const name = path.basename(current);
    const extension = path.extname(current).toLowerCase();
    if (sourceFileNames.has(name) || sourceExtensions.has(extension)) {
      files.push(current);
    }
  }
  return files.sort();
}

function newestMtime(paths) {
  let newest = 0;
  for (const item of paths) {
    const stat = fs.statSync(item);
    if (stat.isDirectory()) {
      newest = Math.max(newest, newestMtime(fs.readdirSync(item).map(entry => path.join(item, entry))));
    } else {
      newest = Math.max(newest, stat.mtimeMs);
    }
  }
  return newest;
}

function normalizePath(value) {
  return String(value || "").replace(/\\/g, "/");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

module.exports = {
  androidV8RuntimeArtifactDefinition,
  androidV8RuntimeBuildInputPaths,
  assertArtifactsIdentical,
  assertNativeRuntimeArtifactFresh,
  assertNativeRuntimeArtifactProvenance,
  collectNativeRuntimeSourceFiles,
  collectNativeRuntimeSourceFilesForBuild,
  createAndroidV8BuildDescriptor,
  createBuildInputSnapshot,
  createNativeRuntimeSourceSnapshot,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  nativeRuntimeArtifactProvenancePath,
  windowsV8RuntimeBuildInputPaths,
  writeNativeRuntimeArtifactProvenance,
};
