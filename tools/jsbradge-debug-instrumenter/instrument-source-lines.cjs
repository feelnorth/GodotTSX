#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function usage() {
  console.error("Usage: node tools/jsbradge-debug-instrumenter/instrument-source-lines.cjs <manifestPath> --write");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function normalizeSlash(value) {
  return String(value || "").replace(/\\/g, "/");
}

function resolveManifestFile(manifestDir, relativePath) {
  return path.resolve(manifestDir, String(relativePath || ""));
}

function collectProbeMappings(manifest, manifestDir) {
  const sourceMaps = Array.isArray(manifest.sourceMaps) ? manifest.sourceMaps : [];
  const requestedProbes = Array.isArray(manifest.debugInstrumentation && manifest.debugInstrumentation.probes)
    ? manifest.debugInstrumentation.probes.map((probe) => ({
      source: normalizeSlash(probe.source || probe.sourcePath || ""),
      line: Number(probe.line || probe.sourceLine || 0),
    }))
    : [];
  const mappings = [];

  for (const sourceMapPath of sourceMaps) {
    const absoluteMapPath = resolveManifestFile(manifestDir, sourceMapPath);
    const sourceMap = readJson(absoluteMapPath);
    const explicitMappings = Array.isArray(sourceMap.x_jsbradgeLineMappings)
      ? sourceMap.x_jsbradgeLineMappings
      : [];

    for (const mapping of explicitMappings) {
      if (!Number.isInteger(mapping.generatedLine) || !Number.isInteger(mapping.sourceLine)) {
        continue;
      }

      const sourcePath = normalizeSlash(mapping.source || (Array.isArray(sourceMap.sources) ? sourceMap.sources[0] : ""));
      const sourceLine = mapping.sourceLine;
      if (requestedProbes.length > 0) {
        const requested = requestedProbes.some((probe) => probe.source === sourcePath && probe.line === sourceLine);
        if (!requested) {
          continue;
        }
      }

      mappings.push({
        generatedLine: mapping.generatedLine,
        generatedColumn: Number.isInteger(mapping.generatedColumn) ? mapping.generatedColumn : 0,
        sourcePath,
        sourceLine,
        sourceColumn: Number.isInteger(mapping.sourceColumn) ? mapping.sourceColumn : 0,
        functionName: String(mapping.name || ""),
      });
    }
  }

  const bySourceLine = new Map();
  for (const mapping of mappings) {
    if (!mapping.sourcePath || mapping.sourceLine < 1 || mapping.generatedLine < 1) {
      continue;
    }

    const key = `${mapping.sourcePath}:${mapping.sourceLine}:${mapping.sourceColumn}:${mapping.functionName}`;
    if (!bySourceLine.has(key)) {
      bySourceLine.set(key, mapping);
    }
  }

  return Array.from(bySourceLine.values()).sort((left, right) => right.generatedLine - left.generatedLine);
}

function inferFunctionName(lines, generatedLine, fallback) {
  if (fallback) {
    return fallback;
  }

  for (let index = Math.min(generatedLine - 1, lines.length - 1); index >= 0; index -= 1) {
    const line = lines[index];
    const methodMatch = line.match(/^\s*([A-Za-z_$][\w$]*)\s*\(/);
    if (methodMatch) {
      return methodMatch[1];
    }
    const functionMatch = line.match(/function\s+([A-Za-z_$][\w$]*)\s*\(/);
    if (functionMatch) {
      return functionMatch[1];
    }
  }

  return "";
}

function lineIndent(line) {
  const match = String(line || "").match(/^\s*/);
  return match ? match[0] : "";
}

function hasProbeFor(source, mapping) {
  return source.includes("__jsbradgeNativeDebugProbe")
    && source.includes(`sourcePath: "${mapping.sourcePath}"`)
    && source.includes(`line: ${mapping.sourceLine}`);
}

function buildProbe(mapping, functionName, indent) {
  const probeIndent = indent || "";
  const bodyIndent = `${probeIndent}  `;
  const escapedSource = JSON.stringify(mapping.sourcePath);
  const escapedFunctionName = JSON.stringify(functionName);

  return [
    `${probeIndent}if (typeof root.__jsbradgeNativeDebugProbe === "function") {`,
    `${bodyIndent}root.__jsbradgeNativeDebugProbe({`,
    `${bodyIndent}  instrumentation: "source-line-probe",`,
    `${bodyIndent}  sourcePath: ${escapedSource},`,
    `${bodyIndent}  sourceMapIdentity: ${escapedSource},`,
    `${bodyIndent}  line: ${mapping.sourceLine},`,
    `${bodyIndent}  column: ${mapping.sourceColumn + 1},`,
    `${bodyIndent}  functionName: ${escapedFunctionName}`,
    `${bodyIndent}});`,
    `${probeIndent}}`,
  ];
}

function instrumentEntry(entryPath, mappings) {
  let source = fs.readFileSync(entryPath, "utf8");
  let inserted = 0;

  for (const mapping of mappings) {
    if (hasProbeFor(source, mapping)) {
      continue;
    }

    const lines = source.split(/\r?\n/);
    const insertIndex = Math.max(0, Math.min(lines.length, mapping.generatedLine - 1));
    const functionName = inferFunctionName(lines, mapping.generatedLine, mapping.functionName);
    const indent = lineIndent(lines[insertIndex] || lines[insertIndex - 1] || "");
    lines.splice(insertIndex, 0, ...buildProbe(mapping, functionName, indent));
    source = lines.join("\n");
    inserted += 1;
  }

  fs.writeFileSync(entryPath, source, "utf8");
  return inserted;
}

function main(argv) {
  const manifestPath = argv[2] ? path.resolve(argv[2]) : "";
  const write = argv.includes("--write");
  if (!manifestPath || !write) {
    usage();
    return 2;
  }

  const manifestDir = path.dirname(manifestPath);
  const manifest = readJson(manifestPath);
  const entryPath = resolveManifestFile(manifestDir, manifest.entry);
  const mappings = collectProbeMappings(manifest, manifestDir);

  if (!mappings.length) {
    throw new Error("No x_jsbradgeLineMappings entries found for debug source-line instrumentation.");
  }

  instrumentEntry(entryPath, mappings);

  manifest.debugInstrumentation = {
    schemaVersion: "jsbradge-debug-instrumentation-v1",
    mode: "source-line-probe",
    ...(manifest.debugInstrumentation || {}),
    instrumented: true,
    probeCount: mappings.length,
  };
  writeJson(manifestPath, manifest);

  console.log(`Debug source-line instrumentation complete: ${mappings.length} probe(s).`);
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv);
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  }
}
