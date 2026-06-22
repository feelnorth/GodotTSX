#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..", "..");
const outputDir = process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR)
  : path.join(root, ".generated-checks", "native-runtime-backend-dependencies");
const jsonPath = path.join(outputDir, "native-runtime-backend-dependencies.json");
const markdownPath = path.join(outputDir, "native-runtime-backend-dependencies.md");
const PUERTS_BACKEND_V8_SOURCE_URL = "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz";

const report = createReport();
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = renderMarkdown(report);

if (process.argv.includes("--check")) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  console.log("Native runtime backend dependency report is up to date.");
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  writeFileAtomic(jsonPath, json);
  writeFileAtomic(markdownPath, markdown);
  console.log(`已生成原生运行时后端依赖报告：${path.relative(root, jsonPath)}`);
  console.log(`已生成原生运行时后端依赖报告：${path.relative(root, markdownPath)}`);
}

function createReport() {
  const engines = {
    "quickjs-ng": inspectQuickJsNg(),
    v8: inspectV8(),
    javascriptcore: inspectJavaScriptCore(),
  };

  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs",
    scanRoots: dependencyScanRoots(),
    finalCommercialDependencyClosed: Object.values(engines).every(engine => engine.commercialDependencyReady),
    blockingMissingEngines: Object.entries(engines)
      .filter(([, engine]) => !engine.commercialDependencyReady)
      .map(([engine]) => engine),
    engines,
  };
}

function inspectQuickJsNg() {
  const base = path.join(root, "native", "jsbradge_runtime", "third_party", "quickjs-ng");
  const headers = [
    relativeIfExists(path.join(base, "quickjs.h")),
    relativeIfExists(path.join(base, "quickjs-libc.h")),
  ].filter(Boolean);
  const sources = [
    relativeIfExists(path.join(base, "quickjs.c")),
    relativeIfExists(path.join(base, "libregexp.c")),
    relativeIfExists(path.join(base, "libunicode.c")),
    relativeIfExists(path.join(base, "dtoa.c")),
  ].filter(Boolean);
  const license = relativeIfExists(path.join(base, "LICENSE"));
  const ready = headers.length >= 1 && sources.length >= 4 && Boolean(license);

  return {
    displayName: "QuickJS-ng",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      headers: ["quickjs.h"],
      sources: ["quickjs.c", "libregexp.c", "libunicode.c", "dtoa.c"],
      licenses: ["LICENSE"],
    },
    evidence: {
      headers,
      sources,
      licenses: license ? [license] : [],
      libraries: [],
      frameworks: [],
    },
    evidenceDetails: createEvidenceDetails({
      header: headers,
      source: sources,
      license: license ? [license] : [],
    }),
    commercialSelectableWhenImplemented: ready,
  };
}

function inspectV8() {
  const headers = dependencyRoots().flatMap(scanRoot => findByBasename(scanRoot, ["v8.h", "libplatform.h", "v8-inspector.h"]));
  const libraries = dependencyRoots().flatMap(scanRoot =>
    findByPattern(scanRoot, /(^|[\\/])libv8(\.|_|$)|v8(\.dll)?\.lib$|v8(_monolith)?\.(lib|a|so|dll|dylib)$|(^|[\\/])wee8\.lib$|(^|[\\/])libwee8\.a$/i)
  );
  const requiredTargets = inspectV8RequiredTargets(libraries);
  const hasHeaders = headers.some(file => /v8\.h$/i.test(file)) &&
    headers.some(file => /libplatform\.h$/i.test(file)) &&
    headers.some(file => /v8-inspector\.h$/i.test(file));
  const finalCommercialRequiredTargets = [
    requiredTargets.windowsX64,
    requiredTargets.androidX64,
  ];
  const ready = hasHeaders && finalCommercialRequiredTargets.every(target => target.dependencyStatus === "present");

  return {
    displayName: "V8",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      headers: ["v8.h", "libplatform.h", "v8-inspector.h"],
      libraries: ["libv8 or wee8"],
      buildSystem: ["SCons/CMake platform link rule"],
    },
    requiredTargets,
    backendPackages: inspectV8BackendPackages(libraries),
    evidence: {
      headers,
      sources: [],
      libraries,
      frameworks: [],
    },
    evidenceDetails: createEvidenceDetails({
      header: headers,
      library: libraries,
    }),
    commercialSelectableWhenImplemented: ready,
  };
}

function inspectV8RequiredTargets(libraries) {
  const windowsX64Libraries = libraries.filter(isWindowsX64V8Library);
  const rejectedWindowsLibraries = libraries
    .map(createRejectedWindowsV8Library)
    .filter(Boolean);
  const androidArm64Libraries = libraries.filter(isAndroidArm64V8Library);
  const rejectedAndroidArm64Libraries = libraries
    .map(createRejectedAndroidArm64V8Library)
    .filter(Boolean);
  const androidX64Libraries = libraries.filter(isAndroidX64V8Library);
  const rejectedAndroidX64Libraries = libraries
    .map(createRejectedAndroidX64V8Library)
    .filter(Boolean);
  return {
    windowsX64: {
      displayName: "Windows x64",
      dependencyStatus: windowsX64Libraries.length > 0 ? "present" : "missing",
      libraries: windowsX64Libraries,
      rejectedLibraries: rejectedWindowsLibraries,
      requiredPathHints: ["win64", "windows/x64", "x64"],
    },
    androidArm64: {
      displayName: "Android arm64-v8a",
      dependencyStatus: androidArm64Libraries.length > 0 ? "present" : "missing",
      libraries: androidArm64Libraries,
      rejectedLibraries: rejectedAndroidArm64Libraries,
      requiredPathHints: ["android/arm64-v8a", "android/arm64", "android/aarch64"],
    },
    androidX64: {
      displayName: "Android x86_64",
      dependencyStatus: androidX64Libraries.length > 0 ? "present" : "missing",
      libraries: androidX64Libraries,
      rejectedLibraries: rejectedAndroidX64Libraries,
      requiredPathHints: ["android/x64", "android/x86_64"],
    },
  };
}

function inspectV8BackendPackages(libraries) {
  const packages = new Map();
  for (const library of libraries) {
    const normalized = normalizePathForMatch(library);
    if (!/(^|\/)(wee8\.lib|libwee8\.a)$/i.test(normalized)) {
      continue;
    }
    const resolved = resolveEvidencePath(library);
    const packageRoot = findPuertsV8PackageRoot(resolved);
    if (!packageRoot) {
      continue;
    }
    const version = parsePuertsV8PackageVersion(packageRoot);
    const key = normalizePathForMatch(packageRoot);
    const existing = packages.get(key) || {
      provider: "puerts-backend-v8",
      version,
      packageName: path.basename(packageRoot),
      sourceUrl: PUERTS_BACKEND_V8_SOURCE_URL,
      temporaryThirdPartyBackend: true,
      root: relative(packageRoot),
      includeDir: relative(path.join(packageRoot, "Inc")),
      libraries: [],
    };
    existing.libraries.push(library);
    packages.set(key, existing);
  }

  return Array.from(packages.values()).map(item => ({
    ...item,
    libraries: item.libraries
      .map(library => relative(resolveEvidencePath(library)))
      .sort(compareV8LibraryForReport),
  }));
}

function findPuertsV8PackageRoot(filePath) {
  let current = path.dirname(path.resolve(filePath));
  while (current && current !== path.dirname(current)) {
    if (/^v8_\d+\.\d+\.\d+\.\d+$/i.test(path.basename(current)) &&
      fs.existsSync(path.join(current, "Inc")) &&
      fs.existsSync(path.join(current, "Lib"))) {
      return current;
    }
    current = path.dirname(current);
  }
  return "";
}

function parsePuertsV8PackageVersion(packageRoot) {
  const match = /^v8_(\d+\.\d+\.\d+\.\d+)$/i.exec(path.basename(packageRoot));
  return match ? match[1] : "";
}

function compareV8LibraryForReport(left, right) {
  const platformWeight = value => {
    if (/(^|\/)(win64|windows\/x64)(\/|$)/i.test(value)) return 0;
    if (/(^|\/)android(\/|$)/i.test(value)) return 1;
    return 2;
  };
  return platformWeight(left) - platformWeight(right) || left.localeCompare(right);
}

function isWindowsX64V8Library(file) {
  const normalized = normalizePathForMatch(file);
  return (isWindowsV8ImportLibrary(normalized) || isWindowsV8RuntimeLibrary(normalized)) &&
    !/(^|\/)(win32|x86)(\/|$)/i.test(normalized) &&
    /(^|\/)(win64|x64)(\/|$)|(^|\/)windows\/x64(\/|$)/i.test(normalized) &&
    readWindowsV8LibraryArchitecture(resolveEvidencePath(file)).architecture === "x64";
}

function createRejectedWindowsV8Library(file) {
  const normalized = normalizePathForMatch(file);
  if (!isWindowsV8ImportLibrary(normalized) && !isWindowsV8RuntimeLibrary(normalized)) {
    return null;
  }
  if (!/(^|\/)(win64|x64|win32|x86)(\/|$)|(^|\/)windows\/x64(\/|$)/i.test(normalized)) {
    return null;
  }
  const architecture = readWindowsV8LibraryArchitecture(resolveEvidencePath(file));
  if (architecture.architecture === "x64") {
    return null;
  }
  return {
    library: normalized,
    architecture: architecture.architecture,
    machine: architecture.machine,
    ...createRejectedLibraryDigest(file),
    reason: "requires-windows-x64-coff-or-pe",
  };
}

function isAndroidArm64V8Library(file) {
  const normalized = normalizePathForMatch(file);
  return /(^|\/)android(\/|$)/i.test(normalized) &&
    /(^|\/)(arm64-v8a|arm64|aarch64)(\/|$)/i.test(normalized) &&
    /(^|\/)(libv8(_monolith)?|libwee8)\.a$/i.test(normalized) &&
    readArElfArchitecture(resolveEvidencePath(file)).architecture === "arm64";
}

function createRejectedAndroidArm64V8Library(file) {
  const normalized = normalizePathForMatch(file);
  if (!/(^|\/)android(\/|$)/i.test(normalized) ||
    !/(^|\/)(arm64-v8a|arm64|aarch64)(\/|$)/i.test(normalized) ||
    !/(^|\/)(libv8(_monolith)?|libwee8)\.a$/i.test(normalized)) {
    return null;
  }
  const architecture = readArElfArchitecture(resolveEvidencePath(file));
  if (architecture.architecture === "arm64") {
    return null;
  }
  return {
    library: normalized,
    architecture: architecture.architecture,
    machine: architecture.machine,
    ...createRejectedLibraryDigest(file),
    reason: "requires-android-arm64-elf-archive",
  };
}

function isAndroidX64V8Library(file) {
  const normalized = normalizePathForMatch(file);
  return /(^|\/)android(\/|$)/i.test(normalized) &&
    /(^|\/)(x64|x86_64)(\/|$)/i.test(normalized) &&
    /(^|\/)(libv8(_monolith)?|libwee8)\.a$/i.test(normalized) &&
    readArElfArchitecture(resolveEvidencePath(file)).architecture === "x64";
}

function createRejectedAndroidX64V8Library(file) {
  const normalized = normalizePathForMatch(file);
  if (!/(^|\/)android(\/|$)/i.test(normalized) ||
    !/(^|\/)(x64|x86_64)(\/|$)/i.test(normalized) ||
    !/(^|\/)(libv8(_monolith)?|libwee8)\.a$/i.test(normalized)) {
    return null;
  }
  const architecture = readArElfArchitecture(resolveEvidencePath(file));
  if (architecture.architecture === "x64") {
    return null;
  }
  return {
    library: normalized,
    architecture: architecture.architecture,
    machine: architecture.machine,
    ...createRejectedLibraryDigest(file),
    reason: "requires-android-x64-elf-archive",
  };
}

function isWindowsV8ImportLibrary(file) {
  return /(^|\/)(libv8(_monolith)?\.lib|v8(\.dll)?\.lib|wee8\.lib)$/i.test(file);
}

function isWindowsV8RuntimeLibrary(file) {
  return /(^|\/)v8\.dll$/i.test(file);
}

function resolveEvidencePath(file) {
  if (path.isAbsolute(file)) {
    return file;
  }
  return path.join(root, file);
}

function readPeArchitecture(file) {
  try {
    const buffer = fs.readFileSync(file);
    return readPeArchitectureFromBuffer(buffer);
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readWindowsV8LibraryArchitecture(file) {
  if (/\.dll$/i.test(file)) {
    return readPeArchitecture(file);
  }
  return readCoffArchiveArchitecture(file);
}

function readPeArchitectureFromBuffer(buffer) {
  if (buffer.length < 0x46 || buffer.toString("ascii", 0, 2) !== "MZ") {
    return { architecture: "unknown", machine: "unknown" };
  }
  const peOffset = buffer.readUInt32LE(0x3c);
  if (peOffset < 0 || peOffset + 6 > buffer.length || buffer.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0") {
    return { architecture: "unknown", machine: "unknown" };
  }
  return machineToArchitecture(buffer.readUInt16LE(peOffset + 4));
}

function readCoffArchiveArchitecture(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length < 8 || buffer.toString("ascii", 0, 8) !== "!<arch>\n") {
      return { architecture: "unknown", machine: "unknown" };
    }
    let offset = 8;
    while (offset + 60 <= buffer.length) {
      const sizeText = buffer.toString("ascii", offset + 48, offset + 58).trim();
      const size = Number.parseInt(sizeText, 10);
      const dataOffset = offset + 60;
      if (!Number.isFinite(size) || size < 0 || dataOffset + size > buffer.length) {
        return { architecture: "unknown", machine: "unknown" };
      }
      const architecture = readCoffArchitectureFromBuffer(buffer.subarray(dataOffset, dataOffset + size));
      if (architecture.architecture !== "unknown") {
        return architecture;
      }
      offset = dataOffset + size + (size % 2);
    }
    return { architecture: "unknown", machine: "unknown" };
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readCoffArchitectureFromBuffer(buffer) {
  if (buffer.length >= 8 && buffer.readUInt16LE(0) === 0 && buffer.readUInt16LE(2) === 0xffff) {
    return machineToArchitecture(buffer.readUInt16LE(6));
  }
  if (buffer.length >= 20) {
    const numberOfSections = buffer.readUInt16LE(2);
    if (numberOfSections > 0 && numberOfSections < 512) {
      return machineToArchitecture(buffer.readUInt16LE(0));
    }
  }
  return { architecture: "unknown", machine: "unknown" };
}

function machineToArchitecture(machine) {
  return {
    architecture: machine === 0x8664 ? "x64" : machine === 0x14c ? "x86" : machine === 0xaa64 ? "arm64" : "unknown",
    machine: `0x${machine.toString(16)}`,
  };
}

function readArElfArchitecture(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length < 8 || buffer.toString("ascii", 0, 8) !== "!<arch>\n") {
      return { architecture: "unknown", machine: "unknown" };
    }
    let offset = 8;
    while (offset + 60 <= buffer.length) {
      const sizeText = buffer.toString("ascii", offset + 48, offset + 58).trim();
      const size = Number.parseInt(sizeText, 10);
      const dataOffset = offset + 60;
      if (!Number.isFinite(size) || size < 0 || dataOffset + size > buffer.length) {
        return { architecture: "unknown", machine: "unknown" };
      }
      const entry = buffer.subarray(dataOffset, dataOffset + size);
      const architecture = readElfArchitectureFromBuffer(entry);
      if (architecture.architecture !== "unknown") {
        return architecture;
      }
      offset = dataOffset + size + (size % 2);
    }
    return { architecture: "unknown", machine: "unknown" };
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readElfArchitectureFromBuffer(buffer) {
  if (buffer.length < 20 ||
    buffer.readUInt8(0) !== 0x7f ||
    buffer.toString("ascii", 1, 4) !== "ELF") {
    return { architecture: "unknown", machine: "unknown" };
  }
  const littleEndian = buffer.readUInt8(5) !== 2;
  const machine = littleEndian ? buffer.readUInt16LE(18) : buffer.readUInt16BE(18);
  return {
    architecture: machine === 0xb7 ? "arm64" : machine === 0x28 ? "arm" : machine === 0x3e ? "x64" : "unknown",
    machine: `0x${machine.toString(16)}`,
  };
}

function normalizePathForMatch(file) {
  return String(file).replace(/\\/g, "/");
}

function inspectJavaScriptCore() {
  const headers = dependencyRoots().flatMap(scanRoot => findByBasename(scanRoot, ["JavaScriptCore.h", "JSContextRef.h"]));
  const frameworks = dependencyRoots().flatMap(scanRoot => findByPattern(scanRoot, /JavaScriptCore\.framework[\\/]JavaScriptCore$/i));
  const systemFrameworkLinkRules = inspectJavaScriptCoreSystemFrameworkLinkRules();
  const systemFrameworkEvidence = systemFrameworkLinkRules.map(rule =>
    `JavaScriptCore 系统 framework 链接规则 (${rule.platform}) via ${rule.path}`
  );
  const validFrameworks = frameworks.filter(file => {
    const architectures = readMachOArchitectures(resolveEvidencePath(file));
    return architectures.has("x64") && architectures.has("arm64");
  });
  const rejectedFrameworks = frameworks
    .map(createRejectedJavaScriptCoreFramework)
    .filter(Boolean);
  const hasHeaders = headers.some(file => /JavaScriptCore\.h$/i.test(file)) &&
    headers.some(file => /JSContextRef\.h$/i.test(file));
  const hasAppleSystemFrameworkLinkRules = ["ios", "macos"].every(platform =>
    systemFrameworkLinkRules.some(rule => rule.platform === platform && rule.framework === "JavaScriptCore")
  );
  const ready = hasAppleSystemFrameworkLinkRules || (hasHeaders && validFrameworks.length > 0);

  return {
    displayName: "JavaScriptCore",
    artifactKind: "system-framework",
    dependencyStatus: ready ? "present" : "missing",
    commercialDependencyReady: ready,
    requiredEvidence: {
      frameworks: ["JavaScriptCore system framework"],
      headers: hasAppleSystemFrameworkLinkRules ? [] : ["JavaScriptCore.h", "JSContextRef.h"],
      buildSystem: ["Apple platform framework link rule"],
    },
    systemFrameworkLinkRules,
    evidence: {
      headers,
      sources: [],
      libraries: [],
      frameworks: [...systemFrameworkEvidence, ...validFrameworks],
    },
    evidenceDetails: createEvidenceDetails({
      header: headers,
      framework: validFrameworks,
    }),
    rejectedFrameworks,
    commercialSelectableWhenImplemented: ready,
  };
}

function inspectJavaScriptCoreSystemFrameworkLinkRules() {
  const sconstructPath = path.join(root, "native", "jsbradge_runtime", "SConstruct");
  if (!fs.existsSync(sconstructPath) || !fs.statSync(sconstructPath).isFile()) {
    return [];
  }
  const source = fs.readFileSync(sconstructPath, "utf8");
  return ["ios", "macos"]
    .filter(platform => hasJavaScriptCoreFrameworkLinkRule(source, platform))
    .map(platform => ({
      platform,
      framework: "JavaScriptCore",
      buildSystem: "SCons",
      path: relative(sconstructPath),
      artifactKind: "system-framework",
    }));
}

function hasJavaScriptCoreFrameworkLinkRule(source, platform) {
  const escapedPlatform = platform.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(if|elif)\\s+str\\(platform_name\\)\\s*==\\s*"${escapedPlatform}"[\\s\\S]*?env\\.Append\\(FRAMEWORKS=\\["JavaScriptCore"\\]\\)`
  );
  return pattern.test(source);
}

function createRejectedJavaScriptCoreFramework(file) {
  const architectures = readMachOArchitectures(resolveEvidencePath(file));
  if (architectures.has("x64") && architectures.has("arm64")) {
    return null;
  }
  return {
    framework: normalizePathForMatch(file),
    architectures: sortMachOArchitectures(architectures),
    ...createRejectedLibraryDigest(file),
    reason: "requires-universal-x64-arm64-macho",
  };
}

function sortMachOArchitectures(architectures) {
  const order = new Map([
    ["x64", 0],
    ["arm64", 1],
  ]);
  return Array.from(architectures).sort((left, right) =>
    (order.get(left) ?? 99) - (order.get(right) ?? 99) || left.localeCompare(right)
  );
}

function readMachOArchitectures(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length < 8) {
      return new Set();
    }

    const thinMagic = buffer.readUInt32LE(0);
    if (thinMagic === 0xfeedfacf || thinMagic === 0xfeedface) {
      const architecture = cpuTypeToMachOArchitecture(buffer.readUInt32LE(4));
      return new Set(architecture ? [architecture] : []);
    }

    const fatMagic = buffer.readUInt32BE(0);
    if (fatMagic === 0xcafebabe || fatMagic === 0xcafebabf) {
      const count = buffer.readUInt32BE(4);
      const architectures = new Set();
      for (let index = 0; index < count; index += 1) {
        const archOffset = 8 + index * 20;
        if (archOffset + 20 > buffer.length) {
          break;
        }
        const architecture = cpuTypeToMachOArchitecture(buffer.readUInt32BE(archOffset));
        if (architecture) {
          architectures.add(architecture);
        }
      }
      return architectures;
    }

    return new Set();
  } catch {
    return new Set();
  }
}

function cpuTypeToMachOArchitecture(cpuType) {
  if (cpuType === 0x0100000c) {
    return "arm64";
  }
  if (cpuType === 0x01000007) {
    return "x64";
  }
  return "";
}

function renderMarkdown(model) {
  return [
    "# 原生 JS Runtime 后端依赖探测报告",
    "",
    "> 本报告由 `tools/native-runtime-backend-dependencies/scan-native-runtime-backend-dependencies.cjs` 扫描当前仓库生成。",
    "> 结论只代表当前工作区能提供的真实依赖证据，不把 Puerts 参考目录中的实现当成本项目后端。",
    "",
    `完整商业依赖闭合：${model.finalCommercialDependencyClosed ? "是" : "否"}`,
    `阻断引擎：${model.blockingMissingEngines.join("、") || "无"}`,
    "",
    "## 配置入口",
    "",
    "- `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS`：可选，使用当前系统路径分隔符分隔的外部 V8/JSC SDK 根目录列表；扫描器会在默认 `native/jsbradge_runtime/third_party` 之外追加这些根目录作为依赖证据来源。",
    "- `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR`：可选，重定向本次扫描报告输出目录；用于 CI 或测试在临时目录生成证据，不污染仓库默认报告。",
    "- 外部依赖只证明依赖可被发现，不等于 V8/JSC 后端已经实装；后端仍必须有真实适配类、构建链接规则、运行门禁和 no-fallback 选择证据。",
    "",
    "| 后端 | 依赖状态 | 商业依赖就绪 | 当前证据 | 缺失要求 |",
    "| --- | --- | --- | --- | --- |",
    ...Object.entries(model.engines).map(([engine, item]) => {
      const evidence = [
        ...item.evidence.headers,
        ...item.evidence.sources,
        ...item.evidence.libraries,
        ...item.evidence.frameworks,
      ].join("<br>") || "无";
      const missing = describeMissing(item.requiredEvidence, item.evidence);
      return `| ${item.displayName} (\`${engine}\`) | ${item.dependencyStatus} | ${item.commercialDependencyReady ? "是" : "否，不是商业可选后端"} | ${evidence} | ${missing} |`;
    }),
    "",
    "## 声明规则",
    "",
    "- QuickJS-ng 具备当前仓库内真实源码依赖，可作为当前已实现原生后端依赖基线。",
    "- V8 缺少本项目可构建头文件、库文件和平台链接规则时，不是商业可选后端。",
    "- JavaScriptCore 缺少目标 Apple 平台 framework/link 证据时，不是商业可选后端。",
    "- 不得因为 Puerts 参考目录存在 V8/QuickJS 实现，就声明 JsBradge 已完成对应后端。",
    "",
    "## 扫描根目录",
    "",
    ...model.scanRoots.map(item => `- ${item.kind}: \`${item.path}\`，存在：${item.exists ? "是" : "否"}`),
    "",
    "## 证据详情",
    "",
    ...Object.entries(model.engines).flatMap(([engine, item]) => renderEvidenceDetailLines(engine, item.evidenceDetails)),
    ...Object.entries(model.engines).flatMap(([engine, item]) => renderRejectedEvidenceDetailLines(engine, item)),
    "",
  ].join("\n");
}

function renderEvidenceDetailLines(engine, details) {
  if (!Array.isArray(details) || details.length === 0) {
    return [`- ${engine}: 无`];
  }
  return details.map(item => `- ${engine} ${item.kind}: \`${item.path}\` sizeBytes=${item.sizeBytes} sha256=${item.sha256}`);
}

function renderRejectedEvidenceDetailLines(engine, item) {
  if (engine === "v8") {
    return Object.entries(item.requiredTargets || {}).flatMap(([target, targetReport]) =>
      (targetReport.rejectedLibraries || []).map(rejected =>
        `- rejected v8 ${target} library: \`${rejected.library}\` architecture=${rejected.architecture} machine=${rejected.machine} sizeBytes=${rejected.sizeBytes ?? "unknown"} sha256=${rejected.sha256 ?? "unknown"} reason=${rejected.reason}`
      )
    );
  }

  if (engine === "javascriptcore") {
    return (item.rejectedFrameworks || []).map(rejected =>
      `- rejected javascriptcore framework: \`${rejected.framework}\` architectures=${rejected.architectures.join(",") || "unknown"} sizeBytes=${rejected.sizeBytes ?? "unknown"} sha256=${rejected.sha256 ?? "unknown"} reason=${rejected.reason}`
    );
  }

  return [];
}

function describeMissing(required, evidence) {
  const missing = [];
  for (const header of required.headers ?? []) {
    if (!evidence.headers.some(file => file.endsWith(header))) missing.push(header);
  }
  for (const source of required.sources ?? []) {
    if (!evidence.sources.some(file => file.endsWith(source))) missing.push(source);
  }
  for (const library of required.libraries ?? []) {
    const alternatives = library.split(/\s+or\s+/i).map(item => item.trim().toLowerCase()).filter(Boolean);
    const found = alternatives.length > 1
      ? evidence.libraries.some(file => alternatives.some(alternative => file.toLowerCase().includes(alternative)))
      : evidence.libraries.some(file => file.toLowerCase().includes(library.toLowerCase()));
    if (!found) missing.push(library);
  }
  for (const framework of required.frameworks ?? []) {
    if (!evidence.frameworks.some(file => file.includes(framework))) missing.push(framework);
  }
  return missing.join("、") || "无";
}

function createEvidenceDetails(groups) {
  return Object.entries(groups).flatMap(([kind, files]) =>
    files.map(file => createEvidenceDetail(kind, file)).filter(Boolean)
  );
}

function createEvidenceDetail(kind, file) {
  const resolved = resolveEvidencePath(file);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  const buffer = fs.readFileSync(resolved);
  return {
    kind,
    path: normalizePathForMatch(file),
    sizeBytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };
}

function createRejectedLibraryDigest(file) {
  const resolved = resolveEvidencePath(file);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return {};
  }
  const buffer = fs.readFileSync(resolved);
  return {
    sizeBytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };
}

function findByBasename(dir, basenames) {
  const wanted = new Set(basenames.map(name => name.toLowerCase()));
  return listFiles(dir)
    .filter(file => wanted.has(path.basename(file).toLowerCase()))
    .map(relative);
}

function findByPattern(dir, pattern) {
  return listFiles(dir).filter(file => pattern.test(file)).map(relative);
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(absolute));
    } else if (entry.isFile()) {
      results.push(absolute);
    }
  }
  return results;
}

function dependencyRoots() {
  return dependencyScanRoots().map(item => item.absolutePath);
}

function dependencyScanRoots() {
  const defaultRoot = path.join(root, "native", "jsbradge_runtime", "third_party");
  const configured = String(process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS || "")
    .split(path.delimiter)
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(entry => ({ kind: "configured", absolutePath: path.resolve(entry) }));
  const puertsBackendRoots = discoverPuertsV8BootstrapRoots();
  const roots = [];
  for (const candidate of [
    { kind: "default-third-party", absolutePath: defaultRoot },
    ...configured,
    ...puertsBackendRoots,
  ]) {
    if (roots.some(item => item.absolutePath === candidate.absolutePath)) {
      continue;
    }
    roots.push({
      kind: candidate.kind,
      path: relative(candidate.absolutePath),
      absolutePath: candidate.absolutePath,
      exists: fs.existsSync(candidate.absolutePath),
    });
  }
  return roots;
}

function discoverPuertsV8BootstrapRoots() {
  const roots = [];
  const reportRoot = readPuertsV8BackendRootFromBootstrapReport();
  if (reportRoot) {
    roots.push({
      kind: "puerts-backend-v8-bootstrap",
      absolutePath: reportRoot,
    });
  }

  return roots;
}

function readPuertsV8BackendRootFromBootstrapReport() {
  const reportPath = path.join(outputDir, "puerts-v8-backend-bootstrap.json");
  if (!fs.existsSync(reportPath) || !fs.statSync(reportPath).isFile()) {
    return "";
  }

  try {
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    const backendRoot = path.resolve(String(report.backendRoot || ""));
    if (report.provider !== "puerts-backend-v8" || report.ready !== true) {
      return "";
    }
    return isPuertsV8BackendRootReady(backendRoot) ? backendRoot : "";
  } catch {
    return "";
  }
}

function isPuertsV8BackendRootReady(backendRoot) {
  return [
    path.join(backendRoot, "Inc", "v8.h"),
    path.join(backendRoot, "Inc", "v8-inspector.h"),
    path.join(backendRoot, "Inc", "libplatform", "libplatform.h"),
    path.join(backendRoot, "Lib", "Win64", "wee8.lib"),
    path.join(backendRoot, "Lib", "Android", "x64", "libwee8.a"),
  ].every(filePath => fs.existsSync(filePath) && fs.statSync(filePath).isFile());
}

function relativeIfExists(filePath) {
  return fs.existsSync(filePath) ? relative(filePath) : "";
}

function relative(filePath) {
  const normalized = path.resolve(filePath);
  const relativePath = path.relative(root, normalized);
  if (!relativePath.startsWith("..") && !path.isAbsolute(relativePath)) {
    return relativePath.replace(/\\/g, "/");
  }
  return normalized.replace(/\\/g, "/");
}

function writeFileAtomic(filePath, content) {
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );
  try {
    fs.writeFileSync(tempPath, content, "utf8");
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Best-effort cleanup only; preserve the original write error.
    }
    throw error;
  }
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime backend dependency report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime backend dependency report is stale: ${relative(filePath)}`);
  }
}
