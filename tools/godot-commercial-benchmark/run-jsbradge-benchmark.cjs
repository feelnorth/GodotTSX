#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { writeFixtureSample } = require("./write-comparison-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const options = parseArgs(process.argv.slice(2));
if (!options.fixture) {
  console.error("JsBradge benchmark runner requires a real runner integration or --fixture for deterministic gate data.");
  process.exit(2);
}

const outputPath = writeFixtureSample("jsbradge", options);
console.log(`JsBradge benchmark sample written: ${path.relative(root, outputPath)}`);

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
    } else {
      throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}
