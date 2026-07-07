#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { runJsBradgeBenchmark } = require("../godotjs-direct-benchmark/jsbradge-runner.cjs");
const { writeFixtureSample } = require("./write-comparison-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated/godot-commercial-benchmark/jsbradge-sample.json");

function runCommercialJsBradgeBenchmark(options = {}) {
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  if (options.fixture) {
    return { outputPath: writeFixtureSample("jsbradge", { ...options, outputPath }), fixture: true };
  }
  const directRunner = options.directRunner || runJsBradgeBenchmark;
  return directRunner({
    ...options,
    outputPath,
  });
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--fixture") {
      options.fixture = true;
    } else if (arg === "--output") {
      options.outputPath = next;
      index += 1;
    } else if (arg === "--godot-bin") {
      options.godotBin = next;
      index += 1;
    } else if (arg === "--project-dir") {
      options.projectDir = next;
      index += 1;
    } else if (arg === "--timeout-ms") {
      options.timeoutMs = Number(next);
      index += 1;
    } else {
      throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

if (require.main === module) {
  const result = runCommercialJsBradgeBenchmark(parseArgs(process.argv.slice(2)));
  console.log(`JsBradge benchmark sample written: ${path.relative(root, result.outputPath)}`);
}

module.exports = {
  parseArgs,
  runCommercialJsBradgeBenchmark,
};
