"use strict";

const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");

module.exports = function msvcFixtureEnvironment() {
  const where = path.join(process.env["ProgramFiles(x86)"], "Microsoft Visual Studio/Installer/vswhere.exe");
  const install = execFileSync(where, [
    "-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
    "-property", "installationPath",
  ], { encoding: "utf8", windowsHide: true }).trim();
  assert.ok(install, "MSVC x64 compiler is required");
  const setupScript = path.join(install, "Common7/Tools/VsDevCmd.bat");
  const result = spawnSync(process.env.ComSpec || "cmd.exe", [
    "/d", "/c", 'call "' + setupScript + '" -no_logo -arch=x64 -host_arch=x64 >nul && set',
  ], { windowsHide: true, windowsVerbatimArguments: true, encoding: "utf8", timeout: 60000 });
  assert.equal(result.status, 0, String(result.error || result.stderr));
  const env = { ...process.env };
  for (const line of result.stdout.split(/\r?\n/u)) {
    const separator = line.indexOf("=");
    if (separator > 0) env[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return env;
};
