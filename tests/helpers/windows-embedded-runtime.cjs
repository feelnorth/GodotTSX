"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Godot 将 DLL 复制到 EXE 旁。自定义模板还会在 .gdextension 声明的相对路径加载它。
function installWindowsEmbeddedRuntime(project, exportDir) {
  const rel = "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll";
  const target = path.join(exportDir, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(project, rel), target);
}

module.exports = { installWindowsEmbeddedRuntime };
