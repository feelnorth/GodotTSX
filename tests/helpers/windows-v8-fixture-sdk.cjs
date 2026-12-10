"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {windowsV8RuntimeBuildInputPaths} = require("../../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

// 让实际 SCons 配置解析 includes、宏和链接库，无需导入会直接发起构建的入口。
function windowsV8FixtureSdk(root) {
  const library = windowsV8RuntimeBuildInputPaths(root).find(file => path.basename(file) === "wee8.lib");
  const sdkRoot = path.resolve(path.dirname(library), "../..");
  const header = path.join(sdkRoot, "Inc/v8.h");
  for (const file of [header, library]) assert.ok(fs.existsSync(file), "缺少项目 Windows V8 SDK：" + file);
  const script = [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    "from v8_backend import configure_v8",
    "class Flags(dict):",
    "    def Append(self, **items):",
    "        for name, values in items.items(): self.setdefault(name, []).extend(values)",
    "flags = Flags()",
    "configure_v8(flags, {'v8_backend_root': sys.argv[2]}, 'windows', 'x86_64')",
    "print(json.dumps(flags))",
  ].join("\n");
  const configDir = path.join(root, "native/godottsx_runtime/build/scons");
  const flags = JSON.parse(execFileSync("python", ["-B", "-c", script, configDir, sdkRoot], {
    encoding: "utf8", windowsHide: true,
  }));
  const includeDir = flags.CPPPATH[0];
  return {includeDir, library, compileFlags: [...flags.CXXFLAGS, ...flags.CPPDEFINES.map(flag => "/D" + flag), "/I" + includeDir],
    linkFlags: flags.LIBS.map(name => name === "wee8" ? library : name + ".lib")};
}

module.exports = {windowsV8FixtureSdk};
