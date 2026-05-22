const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks");
const outputPath = path.join(outputDir, "wechat-wasm-compatibility.json");
const defaultTemplateDir = path.join(process.env.APPDATA || "", "Godot", "export_templates", "4.6.2.stable");
const selectedTemplateNames = new Set(["web_nothreads_release.zip"]);
const strict = process.argv.includes("--strict");

function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  const wasmFiles = collectWasmFiles();
  const templateFiles = collectTemplateFiles();
  const inspectedWasm = wasmFiles.map(candidate => inspectWasmFile(candidate.filePath, candidate.role));
  const inspectedTemplates = templateFiles.map(candidate => inspectTemplateZip(candidate.filePath, candidate.role));
  const bridgeCallbackReturn = inspectJavaScriptBridgeCallbackReturn();
  const incompatible = [
    ...inspectedWasm.filter(item => item.status === "inspected" && item.hasExceptionSection),
    ...inspectedTemplates.filter(item => item.status === "inspected" && item.hasExceptionSection),
  ];
  const blockingIncompatible = incompatible.filter(item => item.blocking);
  const blockingSourceIssues = bridgeCallbackReturn.blocking && bridgeCallbackReturn.status !== "passed" ? [bridgeCallbackReturn] : [];

  const report = {
    status: blockingIncompatible.length > 0 || blockingSourceIssues.length > 0 ? "blocked" : "passed",
    boundary:
      "Static WeChat WASM compatibility diagnosis. It detects WebAssembly exception handling section 13, which current WeChat DevTools WXWebAssembly rejects in simulator logs. Only exported wasm, selected Godot templates, and custom build candidates are strict blockers; other installed templates are advisory.",
    checkedAt: new Date().toISOString(),
    selectedTemplateNames: Array.from(selectedTemplateNames),
    wasmFiles: inspectedWasm,
    installedTemplates: inspectedTemplates,
    bridgeCallbackReturn,
    incompatibleArtifacts: incompatible,
    blockingIncompatibleArtifacts: blockingIncompatible,
    blockingSourceIssues,
    recommendation:
      blockingIncompatible.length > 0
        ? "Build or install a Godot Web export template without Wasm EH. For Godot 4.6.2, inspect platform/web/detect.py and replace SUPPORT_LONGJMP='wasm' with a WeChat-compatible longjmp mode before compiling custom web_nothreads_release.zip."
        : "No Wasm EH section was detected in inspected files.",
  };

  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
  console.log(`WeChat WASM compatibility report: ${outputPath}`);
  console.log(`Status: ${report.status}`);
  if (incompatible.length > 0) {
    console.log(
      `Wasm EH section detected in ${incompatible.length} inspected artifact(s); ${blockingIncompatible.length} strict blocker(s).`,
    );
  }
  if (strict && (blockingIncompatible.length > 0 || blockingSourceIssues.length > 0)) {
    process.exit(1);
  }
}

function inspectJavaScriptBridgeCallbackReturn() {
  const sourcePath = path.join(
    root,
    ".tools",
    "godot-4.6.2-src",
    "platform",
    "web",
    "javascript_bridge_singleton.cpp",
  );
  if (!fs.existsSync(sourcePath)) {
    return {
      status: "missing-source",
      blocking: false,
      artifact: sourcePath,
      recommendation:
        "Godot source tree is not present, so callback return forwarding can only be proven by DevTools runtime smoke.",
    };
  }
  const source = fs.readFileSync(sourcePath, "utf8");
  const capturesReturn = /Variant\s+ret\s*=\s*obj->_callable\.call\(arg\)\s*;/.test(source);
  const discardsReturn = /obj->_callable\.call\(arg\)\s*;[\s\S]{0,220}Variant\s+ret\s*;/.test(source);
  return {
    status: capturesReturn && !discardsReturn ? "passed" : "blocked",
    blocking: true,
    artifact: sourcePath,
    capturesReturn,
    discardsReturn,
    recommendation:
      "Patch JavaScriptObjectImpl::_callback to assign `Variant ret = obj->_callable.call(arg);` before calling godot_js_wrapper_object_set_cb_ret. Without this, JS receives null from Godot callbacks and PAPI sync dispatch fails.",
  };
}

function collectWasmFiles() {
  const candidates = [
    {
      filePath: path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.wasm"),
      role: "exported-wechat-wasm",
      blocking: true,
    },
    {
      filePath: path.join(root, "godot-js-bridge-demo", "build", "web", "index.wasm"),
      role: "exported-web-wasm",
      blocking: true,
    },
    {
      filePath: path.join(
        root,
        ".tools",
        "godot-4.6.2-src",
        "bin",
        "godot.web.template_release.wasm32.nothreads.wasm",
      ),
      role: "custom-built-template-wasm",
      blocking: true,
    },
  ];
  return uniqueCandidates(candidates).filter(
    candidate => fs.existsSync(candidate.filePath) && fs.statSync(candidate.filePath).isFile(),
  );
}

function collectTemplateFiles() {
  const customBuiltTemplate = {
    filePath: path.join(
      root,
      ".tools",
      "godot-4.6.2-src",
      "bin",
      "godot.web.template_release.wasm32.nothreads.zip",
    ),
    role: "custom-built-template-zip",
    blocking: true,
  };
  const candidates = fs.existsSync(customBuiltTemplate.filePath) ? [customBuiltTemplate] : [];
  if (!defaultTemplateDir || !fs.existsSync(defaultTemplateDir)) {
    return candidates;
  }
  candidates.push(
    ...fs
    .readdirSync(defaultTemplateDir)
    .filter(name => /^web.*\.zip$/i.test(name))
      .map(name => ({
        filePath: path.join(defaultTemplateDir, name),
        role: selectedTemplateNames.has(name) ? "installed-selected-template" : "installed-advisory-template",
        blocking: selectedTemplateNames.has(name),
      })),
  );
  return uniqueCandidates(candidates);
}

function inspectWasmFile(filePath, candidateRole) {
  try {
    const bytes = fs.readFileSync(filePath);
    const sections = inspectWasmSections(bytes);
    return createInspectionResult({
      artifact: filePath,
      kind: "wasm-file",
      role: candidateRole,
      size: bytes.length,
      sections,
    });
  } catch (error) {
    return {
      status: "failed",
      kind: "wasm-file",
      role: candidateRole,
      artifact: filePath,
      error: error && error.message ? error.message : String(error),
    };
  }
}

function inspectTemplateZip(filePath, candidateRole) {
  try {
    const entries = readZipEntries(filePath).filter(entry => /\.wasm$/i.test(entry.name));
    if (entries.length === 0) {
      return {
        status: "missing-wasm",
        kind: "template-zip",
        role: candidateRole,
        artifact: filePath,
      };
    }
    const inspectedEntries = entries.map(entry => {
      const bytes = readZipEntryBytes(filePath, entry);
      const sections = inspectWasmSections(bytes);
      return createInspectionResult({
        artifact: filePath,
        kind: "template-zip-entry",
        role: candidateRole,
        entry: entry.name,
        size: bytes.length,
        sections,
      });
    });
    return {
      status: "inspected",
      kind: "template-zip",
      role: candidateRole,
      artifact: filePath,
      blocking: isBlockingRole(candidateRole),
      hasExceptionSection: inspectedEntries.some(entry => entry.hasExceptionSection),
      entries: inspectedEntries,
    };
  } catch (error) {
    return {
      status: "failed",
      kind: "template-zip",
      role: candidateRole,
      artifact: filePath,
      error: error && error.message ? error.message : String(error),
    };
  }
}

function createInspectionResult({ artifact, kind, role, entry, size, sections }) {
  const sectionIds = sections.map(section => section.id);
  return {
    status: "inspected",
    kind,
    role,
    blocking: isBlockingRole(role),
    artifact,
    entry,
    size,
    hasExceptionSection: sectionIds.includes(13),
    sectionIds,
    sections,
  };
}

function inspectWasmSections(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error("Invalid wasm magic header.");
  }
  const sections = [];
  let offset = 8;
  while (offset < bytes.length) {
    const id = bytes[offset];
    offset += 1;
    const sizeInfo = readUnsignedLeb128(bytes, offset);
    offset = sizeInfo.offset;
    sections.push({
      id,
      name: sectionName(id),
      offset,
      size: sizeInfo.value,
    });
    offset += sizeInfo.value;
  }
  return sections;
}

function readZipEntries(filePath) {
  const bytes = fs.readFileSync(filePath);
  const eocdOffset = findEndOfCentralDirectory(bytes);
  const entryCount = bytes.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = bytes.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let offset = centralDirectoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory header at ${offset}.`);
    }
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const fileNameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localHeaderOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.slice(offset + 46, offset + 46 + fileNameLength).toString("utf8");
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset += 46 + fileNameLength + extraLength + commentLength;
  }
  return entries;
}

function readZipEntryBytes(filePath, entry) {
  const bytes = fs.readFileSync(filePath);
  const offset = entry.localHeaderOffset;
  if (bytes.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error(`Invalid ZIP local file header for ${entry.name}.`);
  }
  const fileNameLength = bytes.readUInt16LE(offset + 26);
  const extraLength = bytes.readUInt16LE(offset + 28);
  const dataOffset = offset + 30 + fileNameLength + extraLength;
  const compressed = bytes.slice(dataOffset, dataOffset + entry.compressedSize);
  if (entry.method === 0) {
    return compressed;
  }
  if (entry.method === 8) {
    return zlib.inflateRawSync(compressed);
  }
  throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}.`);
}

function findEndOfCentralDirectory(bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let offset = bytes.length - 22; offset >= minOffset; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      return offset;
    }
  }
  throw new Error("Unable to locate ZIP end of central directory.");
}

function readUnsignedLeb128(bytes, startOffset) {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, offset };
    }
    shift += 7;
  }
  throw new Error("Unexpected end of unsigned LEB128.");
}

function sectionName(id) {
  return (
    {
      0: "custom",
      1: "type",
      2: "import",
      3: "function",
      4: "table",
      5: "memory",
      6: "global",
      7: "export",
      8: "start",
      9: "element",
      10: "code",
      11: "data",
      12: "data-count",
      13: "exception",
    }[id] || `unknown-${id}`
  );
}

function isBlockingRole(role) {
  return role !== "installed-advisory-template";
}

function uniqueCandidates(values) {
  const seen = new Set();
  return values.filter(candidate => {
    const key = path.resolve(candidate.filePath).toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

main();
