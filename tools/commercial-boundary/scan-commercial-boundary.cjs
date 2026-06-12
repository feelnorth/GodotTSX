#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const RULES = [
  {
    code: "DIRECT_PLATFORM_INPUT_TO_TS",
    pattern: /dispatchGodotJsBehaviourTouchEvent|dispatchGodotJsBehaviourEvent\s*\(\s*\{[\s\S]*?type\s*:\s*["'](?:wechat|douyin)\.touch_|runtime\.host\.receiveEvent\s*\(\s*createBridgeEvent\s*\(\s*["'](?:wechat|douyin)\.touch_|(?:(?:this\.)?context|__jsbradgeGodotJsBehaviourContext)\.input(?:\.[A-Za-z_$][\w$]*)*\s*=|(?:BehaviourHost|TS[-_]?host|dispatch)[\s\S]{0,160}(?:wechat|douyin)\.touch_|(?:wechat|douyin)\.touch_[\s\S]{0,160}(?:BehaviourHost|TS[-_]?host|dispatch)/i,
    message: "Commercial packages must not route direct platform input into TS."
  },
  {
    code: "VISUAL_FALLBACK_PATH",
    pattern: /startPapiVisualDemo|startBasketballCanvasValidationDemo|DirectVisual|marker fallback|visualSpec|fallbackSpec/i,
    message: "Commercial packages must not include visual fallback paths."
  },
  {
    code: "HEADLESS_AS_RESULT",
    pattern: /headless-canvas-validation|--headless/,
    message: "Commercial packages must not treat headless validation as a result."
  },
  {
    code: "NATIVE_JS_ENGINE_IN_MINIGAME",
    pattern: /quickjs|quickjs-ng|v8_context|javascriptcore|jsbradge_runtime\.(dll|so|dylib|framework)/i,
    message: "Commercial mini-game packages must not include native JS engine artifacts."
  },
  {
    code: "BUSINESS_CANVAS_REDRAW",
    pattern: /drawBasketball|businessCanvas|canvasBusiness|gameplayCanvas/i,
    message: "Commercial packages must not include business canvas redraw paths."
  }
];

const SCANNED_EXTENSIONS = new Set([".js", ".cjs", ".mjs", ".json", ".md", ".ts"]);
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git"]);
const BUSINESS_REDRAW_POLICY_FILES = new Set([
  "godot-sdk/texture.js",
  "mini-game-host/shared-sdk/canvas-context.js",
]);
const NATIVE_ARTIFACT_EXTENSIONS = new Set([".dll", ".so", ".dylib", ".framework", ".wasm"]);
const WEB_WASM_CPP_DISPATCHER_ARTIFACTS = new Set([
  "godot/jsbradge_runtime.wasm",
  "godot/jsbradge_runtime.wasm.br",
]);
const NATIVE_JS_ENGINE_ARTIFACT_BASENAME_PATTERN = /^jsbradge_runtime\.(?:dll|so|dylib|framework)$/i;
const NATIVE_JS_ENGINE_ARTIFACT_KEYWORD_PATTERN = /quickjs|quickjs-ng|v8_context|javascriptcore|jsbradge_runtime|native-runtime/i;

function walkFiles(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        files.push(...walkFiles(path.join(rootDir, entry.name)));
      }
      continue;
    }

    if (entry.isFile()) {
      files.push(path.join(rootDir, entry.name));
    }
  }

  return files;
}

function addViolation(violations, seenViolations, code, file, message) {
  const key = `${code}:${file}`;
  if (seenViolations.has(key)) {
    return;
  }

  seenViolations.add(key);
  violations.push({ code, file, message });
}

function isNativeJsEnginePath(relativeFile, basename) {
  if (WEB_WASM_CPP_DISPATCHER_ARTIFACTS.has(relativeFile)) {
    return false;
  }

  if (NATIVE_JS_ENGINE_ARTIFACT_BASENAME_PATTERN.test(basename)) {
    return true;
  }

  const extension = path.extname(basename).toLowerCase();
  if (!NATIVE_ARTIFACT_EXTENSIONS.has(extension)) {
    return false;
  }

  return NATIVE_JS_ENGINE_ARTIFACT_KEYWORD_PATTERN.test(relativeFile)
    || NATIVE_JS_ENGINE_ARTIFACT_KEYWORD_PATTERN.test(basename);
}

function createRuleScanText(relativeFile, text, code) {
  if (code === "BUSINESS_CANVAS_REDRAW" && BUSINESS_REDRAW_POLICY_FILES.has(relativeFile)) {
    return text
      .replace(/\bassertNoBusinessRedraw\b/g, "assertCommercialCanvasPolicy")
      .replace(/\bnoCanvasBusinessRedraw\b/g, "commercialCanvasPolicyClean")
      .replace(/(["'])businessCanvas\1/g, "$1commercialCanvasPolicyKey$1")
      .replace(/(["'])canvasBusiness\1/g, "$1commercialCanvasPolicyKey$1")
      .replace(/(["'])gameplayCanvas\1/g, "$1commercialCanvasPolicyKey$1")
      .replace(/(["'])drawBasketball\1/g, "$1commercialCanvasPolicyKey$1");
  }

  if (relativeFile === "jsbradge.package.json") {
    return text
      .replace(/"noCanvasBusinessRedraw"\s*:\s*true/g, '"commercialCanvasPolicyClean": true')
      .replace(/"directVisualOverlayAllowed"\s*:\s*false/g, '"commercialVisualOverlayDisabled": true');
  }

  return text;
}

function scanCommercialBoundary({ rootDir, commercial = true } = {}) {
  const resolvedRoot = path.resolve(rootDir || process.cwd());

  if (!commercial) {
    return { ok: true, violations: [] };
  }

  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Commercial boundary scan failed: root does not exist: ${resolvedRoot}`);
  }

  const rootStat = fs.statSync(resolvedRoot);
  if (!rootStat.isDirectory()) {
    throw new Error(`Commercial boundary scan failed: root is not a directory: ${resolvedRoot}`);
  }

  const violations = [];
  const seenViolations = new Set();

  for (const file of walkFiles(resolvedRoot)) {
    const relativeFile = path.relative(resolvedRoot, file).replace(/\\/g, "/");
    const basename = path.basename(file);

    if (isNativeJsEnginePath(relativeFile, basename)) {
      addViolation(
        violations,
        seenViolations,
        "NATIVE_JS_ENGINE_IN_MINIGAME",
        relativeFile,
        "Commercial mini-game packages must not include native JS engine artifacts."
      );
    }

    if (!SCANNED_EXTENSIONS.has(path.extname(file))) {
      continue;
    }

    const text = fs.readFileSync(file, "utf8");

    for (const rule of RULES) {
      if (rule.code === "NATIVE_JS_ENGINE_IN_MINIGAME") {
        continue;
      }

      if (rule.pattern.test(createRuleScanText(relativeFile, text, rule.code))) {
        addViolation(violations, seenViolations, rule.code, relativeFile, rule.message);
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations
  };
}

if (require.main === module) {
  let result;

  try {
    result = scanCommercialBoundary({ rootDir: process.argv[2] || process.cwd(), commercial: true });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  if (!result.ok) {
    console.log(JSON.stringify(result, null, 2));
    process.exit(1);
  }

  console.log("Commercial boundary scan passed.");
}

module.exports = { RULES, scanCommercialBoundary };
