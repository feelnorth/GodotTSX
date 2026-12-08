"use strict";

const fs = require("node:fs");
const path = require("node:path");

// 常规路径只构建一次。恢复时每次加入一个模块，保留能一起构建的集合。
function buildWasmModules(files, build, onFallback) {
  try {
    return { files, result: build(files) };
  } catch (error) {
    if (!files.length || error.code !== "AOT_BUILD_FAILED") throw error;
    if (files.length === 1) {
      onFallback(files[0], error.message);
      return { files: [], result: build([]) };
    }
  }
  const accepted = [];
  let result;
  for (const file of files) {
    try {
      result = build([...accepted, file]);
      accepted.push(file);
    } catch (error) {
      if (error.code !== "AOT_BUILD_FAILED") throw error;
      onFallback(file, error.message);
    }
  }
  return { files: accepted, result: result ?? build([]) };
}

function writeWasmAudit(projectDir, platform, files, fallbackScripts) {
  const auditPath = path.join(projectDir, ".godottsx", `aot-audit-${platform}.json`);
  fs.mkdirSync(path.dirname(auditPath), { recursive: true });
  fs.writeFileSync(auditPath, JSON.stringify({
    platform,
    promotedScripts: files.map(file => ({ file: file.relPath })),
    fallbackScripts,
  }, null, 2) + "\n");
  return auditPath;
}

module.exports = { buildWasmModules, writeWasmAudit };
